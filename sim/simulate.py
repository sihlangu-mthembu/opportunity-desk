"""A simulated service-desk team for the Opportunity Desk demo site.

Runs every 20 minutes from GitHub Actions. Each run:
1. raises new requests in IT Support, HR and Facilities at realistic rates
   (busier in South African working hours, quiet at night and weekends);
2. works the open ones: picks them up, asks requesters for information,
   escalates, resolves, and sometimes gets them reopened.

Every action happens through the normal Jira Service Management APIs at the
moment the run executes, so the history the app analyses has real timestamps.
Each simulated request carries the label `odsim` and an issue property `odsim`
holding its plan, so the simulation is fully visible and can be cleaned up.
"""
import datetime as dt
import json
import math
import os
import random
import sys
import time

import requests

sys.path.insert(0, os.path.dirname(__file__))
from profiles import FIRST, LAST, SYSTEMS, SITES, LAPTOPS, PROFILES  # noqa: E402

SITE = os.environ.get("SITE", "https://one-atlas-andf.atlassian.net")
AUTH = (os.environ.get("FORGE_EMAIL", ""), os.environ.get("FORGE_API_TOKEN", ""))
SCALE = float(os.environ.get("SIM_SCALE", "0.6"))      # overall volume multiplier
RUN_MINUTES = float(os.environ.get("SIM_RUN_MINUTES", "20"))
DRY = os.environ.get("SIM_DRY") == "1"
SAST = dt.timezone(dt.timedelta(hours=2))
LABEL, DONE_LABEL, PROP = "odsim", "odsim-done", "odsim"

S = requests.Session()
S.auth = AUTH
S.headers.update({"Accept": "application/json", "Content-Type": "application/json"})


def api(method, path, ok=(200, 201, 204), **kw):
    """Call the site and return (status, json or text). Never raises on HTTP errors."""
    if DRY:
        print("DRY", method, path, json.dumps(kw.get("json", ""))[:200])
        return 200, {}
    for attempt in range(4):
        r = S.request(method, SITE + path, timeout=60, **kw)
        if r.status_code == 429:
            time.sleep(int(r.headers.get("Retry-After", "5")))
            continue
        break
    time.sleep(0.15)
    try:
        body = r.json() if r.text else {}
    except ValueError:
        body = r.text
    if r.status_code not in ok:
        print(f"  ! {method} {path} -> {r.status_code}: {str(body)[:300]}")
    return r.status_code, body


# ---------------------------------------------------------------- time helpers
def now():
    return dt.datetime.now(dt.timezone.utc)


def busy_factor(t):
    """Share of the working-hour rate that applies at time t (SAST)."""
    l = t.astimezone(SAST)
    if l.weekday() >= 5:
        return 0.05
    if 8 <= l.hour < 17:
        return 1.0
    if l.hour in (7, 17):
        return 0.5
    return 0.04


def add_working_hours(t, hours):
    """Move forward `hours` of SAST working time (Mon-Fri 07:30-17:30)."""
    remaining = hours * 60
    cur = t
    while remaining > 0:
        l = cur.astimezone(SAST)
        start = l.replace(hour=7, minute=30, second=0, microsecond=0)
        end = l.replace(hour=17, minute=30, second=0, microsecond=0)
        if l.weekday() >= 5 or l >= end:
            nxt = (l + dt.timedelta(days=1)).replace(hour=7, minute=30, second=0, microsecond=0)
            cur = nxt.astimezone(dt.timezone.utc)
            continue
        if l < start:
            cur = start.astimezone(dt.timezone.utc)
            continue
        avail = (end - l).total_seconds() / 60
        step = min(avail, remaining)
        cur = cur + dt.timedelta(minutes=step)
        remaining -= step
    return cur


def lognorm(rng, median, sigma=0.6):
    return median * math.exp(rng.gauss(0, sigma))


# ---------------------------------------------------------------- text
def fill(text, ctx):
    try:
        return text.format(**ctx)
    except (KeyError, IndexError):
        return text


def make_context(p, rng):
    name = f"{rng.choice(FIRST)} {rng.choice(LAST)}"
    start = (now() + dt.timedelta(days=rng.randint(7, 30))).astimezone(SAST)
    d1 = (now() + dt.timedelta(days=rng.randint(3, 40))).astimezone(SAST)
    d2 = d1 + dt.timedelta(days=rng.randint(1, 10))
    ctx = dict(
        name=name, user=name.lower().replace(" ", ".").replace("-", ""),
        manager=f"{rng.choice(FIRST)} {rng.choice(LAST)}",
        system=rng.choice(SYSTEMS), site=rng.choice(SITES), laptop=rng.choice(LAPTOPS),
        empno=f"E{rng.randint(10000, 99999)}", period=rng.choice(["October 2026", "November 2026"]),
        start=start.strftime("%d %b %Y"), dates=f"{d1:%d %b} to {d2:%d %b %Y}",
        inc=rng.choice(["yes", "no"]),
    )
    for field, src in [("err", "errs"), ("role", "roles"), ("reason", "reasons"), ("q", "qs"),
                       ("free", "frees"), ("addressee", "addressees"), ("leavetype", "leavetypes"),
                       ("bank", "banks"), ("jobrole", "jobroles")]:
        if src in p:
            ctx[field] = rng.choice(p[src])
    ctx["free"] = fill(ctx.get("free", ""), ctx)
    return ctx


# ---------------------------------------------------------------- plan
def make_plan(p, created, rng):
    """Decide, at creation time, how this request will be handled."""
    steps = []
    t = add_working_hours(created, lognorm(rng, p["first_response_h"]))
    steps.append({"at": t, "do": "start"})
    n_touch = rng.randint(*p["touches"])
    work_total = lognorm(rng, p["work_h"])
    for i in range(max(0, n_touch - 1)):
        t = add_working_hours(t, work_total / max(1, n_touch))
        steps.append({"at": t, "do": "work", "n": i + 1})
        if i == 0 and rng.random() < p["p_wait"]:
            steps.append({"at": t, "do": "ask"})
            t = t + dt.timedelta(hours=lognorm(rng, 3.0, 0.9))
            steps.append({"at": t, "do": "reply"})
        if i == 0 and rng.random() < p["p_escalate"]:
            t = add_working_hours(t, lognorm(rng, 2.0))
            steps.append({"at": t, "do": "escalate"})
    t = add_working_hours(t, lognorm(rng, max(0.2, work_total / max(1, n_touch))))
    steps.append({"at": t, "do": "resolve"})
    if rng.random() < p["p_reopen"]:
        t = t + dt.timedelta(hours=lognorm(rng, 20, 0.5))
        steps.append({"at": t, "do": "reopen"})
        t = add_working_hours(t, lognorm(rng, 2.0))
        steps.append({"at": t, "do": "resolve"})
    for s in steps:
        s["at"] = s["at"].isoformat()
    return steps


# ---------------------------------------------------------------- Jira calls
_field_cache = {}


def required_fields(desk, rt):
    key = (desk, rt)
    if key not in _field_cache:
        code, body = api("GET", f"/rest/servicedeskapi/servicedesk/{desk}/requesttype/{rt}/field")
        _field_cache[key] = body.get("requestTypeFields", []) if code == 200 and isinstance(body, dict) else []
    return _field_cache[key]


def default_value(f, ctx):
    schema = f.get("jiraSchema", {})
    typ, items = schema.get("type"), schema.get("items")
    valid = f.get("validValues") or []
    if valid:
        v = valid[0]["value"]
        return [{"id": v}] if typ == "array" else {"id": v}
    if typ == "date":
        return (now() + dt.timedelta(days=14)).strftime("%Y-%m-%d")
    if typ == "datetime":
        return (now() + dt.timedelta(days=14)).strftime("%Y-%m-%dT09:00:00.000+0200")
    if typ == "number":
        return 1
    if typ == "user":
        return {"accountId": ME}
    if typ == "array" and items == "user":
        return [{"accountId": ME}]
    if typ == "array":
        return []
    return ctx.get("name", "n/a")


def create_request(p, rng):
    ctx = make_context(p, rng)
    summary = fill(rng.choice(p["summaries"]), ctx)
    description = fill(p["description"], ctx)
    form = required_fields(p["desk"], p["rt"])
    on_form = {f.get("fieldId") for f in form}
    values = {}
    if "summary" in on_form:
        values["summary"] = summary
    if "description" in on_form:
        values["description"] = description
    for f in form:
        fid = f.get("fieldId")
        if f.get("required") and fid not in values and fid not in ("attachment",):
            values[fid] = default_value(f, ctx)
    code, body = api("POST", "/rest/servicedeskapi/request",
                     json={"serviceDeskId": str(p["desk"]), "requestTypeId": str(p["rt"]),
                           "requestFieldValues": values})
    if code not in (200, 201):
        return None
    key = body.get("issueKey")
    created = now()
    plan = {"profile": p["key"], "ctx": ctx, "created": created.isoformat(),
            "steps": make_plan(p, created, rng), "done": []}
    # Text the form had no field for goes straight onto the ticket.
    extra = {k: v for k, v in (("summary", summary), ("description", description)) if k not in values}
    api("PUT", f"/rest/api/2/issue/{key}", json={"fields": extra, "update": {"labels": [{"add": LABEL}]}})
    api("PUT", f"/rest/api/3/issue/{key}/properties/{PROP}", json=plan)
    print(f"  + {key} [{p['key']}] {summary}")
    return key


def comment(key, text, public):
    api("POST", f"/rest/servicedeskapi/request/{key}/comment", json={"body": text, "public": public})


def transitions(key):
    code, body = api("GET", f"/rest/api/3/issue/{key}/transitions")
    return body.get("transitions", []) if code == 200 and isinstance(body, dict) else []


BAD = ("cancel", "declin", "reject", "won't", "duplicate")
WAITING = ("waiting for customer", "pending", "waiting for")
ESCALATED = ("escalat", "sme", "second line", "support required")


def _to(t):
    return t.get("to", {}).get("name", "").lower()


def _cat(t):
    return t.get("to", {}).get("statusCategory", {}).get("key")


def reaches(t, want):
    """Does transition t land in a status that satisfies `want`?"""
    to, cat, name = _to(t), _cat(t), t.get("name", "").lower()
    if any(b in to or b in name for b in BAD):
        return False
    if want == "progress":
        return cat == "indeterminate" and not any(w in to for w in WAITING + ESCALATED + ("approval", "review"))
    if want == "wait":
        return "customer" in to or to == "pending"
    if want == "escalate":
        return any(e in to for e in ESCALATED)
    if want == "done":
        return cat == "done"
    if want == "reopen":
        return cat in ("indeterminate", "new")
    return False


def pick(trs, want):
    c = [t for t in trs if reaches(t, want)]
    c.sort(key=lambda t: 0 if any(x in (t["name"] + _to(t)).lower() for x in ("progress", "resolve", "done", "reopen", "start")) else 1)
    return c[0] if c else None


def bridge(trs, want):
    """A step towards the goal when no direct transition exists."""
    if want in ("done", "wait", "escalate"):
        c = [t for t in trs if reaches(t, "progress")]
        if c:
            return c[0]
        c = [t for t in trs if _cat(t) in ("indeterminate", "done") and not any(b in _to(t) for b in BAD)
             and "rework" not in t["name"].lower()]
        return c[0] if c else None
    return None


def approve_if_needed(key):
    code, body = api("GET", f"/rest/servicedeskapi/request/{key}/approval")
    if code != 200 or not isinstance(body, dict):
        return
    for a in body.get("values", []):
        if a.get("finalDecision") == "pending" and a.get("canAnswerApproval"):
            api("POST", f"/rest/servicedeskapi/request/{key}/approval/{a['id']}", json={"decision": "approve"})


def move(key, want):
    """Transition towards `want`, passing through up to two intermediate statuses."""
    for hop in range(3):
        if want in ("progress", "done"):
            approve_if_needed(key)
        trs = transitions(key)
        t = pick(trs, want)
        final = t is not None
        if not t:
            if want in ("wait", "escalate"):
                return False      # optional steps: skip if this workflow has no such status
            t = bridge(trs, want)
        if not t:
            return False
        payload = {"transition": {"id": t["id"]}}
        code, _ = api("POST", f"/rest/api/3/issue/{key}/transitions", ok=(204, 400), json=payload)
        if code != 204:
            payload["fields"] = {"resolution": {"name": "Done"}}
            code, _ = api("POST", f"/rest/api/3/issue/{key}/transitions", ok=(204,), json=payload)
        if code != 204:
            return False
        if final:
            return True
    return False


ACCEPT = {"pwd": 0.92, "access": 0.8, "vpn": 0.75, "hr-leave-balance": 0.9, "hr-letter": 0.85,
          "hr-payslip": 0.55, "hr-leave-request": 0.85, "badge": 0.85, "hr-onboarding": 0.6, "hr-bank-change": 0.5}
REJECT_NOTES = ["Right kind of fix, but this user needed a different system.", "Needed manager approval first.",
                "Suggestion was for a different problem.", "Requester had already tried this."]


def review_pilot_suggestion(key, p, rng):
    """The simulated agent reviews an Opportunity Desk suggestion, as a person would in the issue panel.
    Returns True if the request was resolved with the suggestion."""
    code, body = api("GET", f"/rest/api/3/issue/{key}/properties/opportunity-desk", ok=(200, 404))
    if code != 200 or not isinstance(body, dict):
        return False
    prop = body.get("value") or {}
    if prop.get("status") != "pending":
        return False
    approve = rng.random() < ACCEPT.get(p["key"], 0.6)
    prop.update(status="approved" if approve else "rejected", decidedAt=now().isoformat(),
                decidedBy="simulated agent")
    if not approve:
        prop["note"] = rng.choice(REJECT_NOTES)
    else:
        prop["sent"] = True
        comment(key, prop.get("suggestion", ""), public=True)
    api("PUT", f"/rest/api/3/issue/{key}/properties/opportunity-desk", json=prop)
    if approve:
        move(key, "done")
    print(f"    pilot suggestion on {key}: {prop['status']}")
    return approve


def do_step(key, step, p, ctx, rng):
    d = step["do"]
    if d == "start":
        if review_pilot_suggestion(key, p, rng):
            return "finished"
        api("PUT", f"/rest/api/3/issue/{key}/assignee", json={"accountId": ME})
        move(key, "progress")
        comment(key, "Picked up. Checking the details now.", public=False)
    elif d == "work":
        notes = ["Checked the request against policy.", "Looked up the record in the source system.",
                 "Waiting on the system to sync, will verify.", "Prepared the change, verifying before closing."]
        comment(key, rng.choice(notes), public=False)
    elif d == "ask":
        comment(key, "Hi, could you please send us a bit more information so we can complete this?", public=True)
        move(key, "wait")
    elif d == "reply":
        comment(key, "Sure, here are the details you asked for.", public=True)
        move(key, "progress")
    elif d == "escalate":
        comment(key, "Escalating to second line: needs a specialist to complete.", public=False)
        if not move(key, "escalate"):
            move(key, "progress")
    elif d == "resolve":
        comment(key, fill(rng.choice(p["resolutions"]), ctx), public=True)
        move(key, "done")
    elif d == "reopen":
        comment(key, "This is still not working for me, please have another look.", public=True)
        move(key, "reopen")


def work_open_requests(rng):
    by_key = {p["key"]: p for p in PROFILES}
    start_at, done_count = None, 0
    while True:
        body = {"jql": f"labels = {LABEL} AND labels != {DONE_LABEL} ORDER BY created ASC",
                "maxResults": 100, "fields": ["summary"], "properties": [PROP]}
        if start_at:
            body["nextPageToken"] = start_at
        code, res = api("POST", "/rest/api/3/search/jql", json=body)
        if code != 200 or not isinstance(res, dict):
            break
        for issue in res.get("issues", []):
            key = issue["key"]
            plan = (issue.get("properties") or {}).get(PROP)
            if not plan:
                continue
            p = by_key.get(plan["profile"])
            changed = False
            for i, step in enumerate(plan["steps"]):
                if i in plan["done"]:
                    continue
                if dt.datetime.fromisoformat(step["at"]) > now():
                    break
                outcome = do_step(key, step, p, plan["ctx"], rng)
                plan["done"].append(i)
                changed = True
                done_count += 1
                if outcome == "finished":
                    plan["done"] = list(range(len(plan["steps"])))
                    break
            if changed:
                api("PUT", f"/rest/api/3/issue/{key}/properties/{PROP}", json=plan)
            if len(plan["done"]) == len(plan["steps"]):
                api("PUT", f"/rest/api/3/issue/{key}", json={"update": {"labels": [{"add": DONE_LABEL}]}})
        start_at = res.get("nextPageToken")
        if not start_at:
            break
    print(f"steps executed: {done_count}")


def raise_new_requests(rng):
    t = now()
    f = busy_factor(t)
    made = 0
    for p in PROFILES:
        lam = p["rate"] * SCALE * f * RUN_MINUTES / 60
        # Poisson draw
        k, L, prod = 0, math.exp(-lam), rng.random()
        while prod > L:
            k += 1
            prod *= rng.random()
        for _ in range(k):
            if create_request(p, rng):
                made += 1
    print(f"new requests: {made} (busy factor {f})")


if __name__ == "__main__":
    rng = random.Random()
    if DRY:
        ME = "dry"
    else:
        code, me = api("GET", "/rest/api/3/myself")
        ME = me.get("accountId")
    if len(sys.argv) > 1 and sys.argv[1] == "probe":
        # create one request of each profile once, to check every request type works
        only = set(sys.argv[2:])
        for p in PROFILES:
            if not only or p["key"] in only:
                create_request(p, rng)
        sys.exit(0)
    if len(sys.argv) > 1 and sys.argv[1] == "goto":
        key, want = sys.argv[2], sys.argv[3]
        print(key, want, move(key, want))
        code, st = api("GET", f"/rest/api/3/issue/{key}?fields=status")
        print(key, "status now:", st["fields"]["status"]["name"])
        sys.exit(0)
    if len(sys.argv) > 1 and sys.argv[1] == "fields":
        for pair in sys.argv[2:]:
            desk, rt = pair.split(":")
            for f in required_fields(desk, rt):
                print(pair, f.get("fieldId"), "|", f.get("name"), "| required", f.get("required"),
                      "|", f.get("jiraSchema", {}).get("type"), f.get("jiraSchema", {}).get("custom", ""))
        sys.exit(0)
    if len(sys.argv) > 1 and sys.argv[1] == "inspect":
        for key in sys.argv[2:]:
            code, st = api("GET", f"/rest/api/3/issue/{key}?fields=status,issuetype")
            print(key, st["fields"]["issuetype"]["name"], "| status:", st["fields"]["status"]["name"])
            for t in transitions(key):
                print("   ->", t["id"], t["name"], "=>", t["to"]["name"], t["to"]["statusCategory"]["key"])
            code, ap = api("GET", f"/rest/servicedeskapi/request/{key}/approval")
            for a in (ap.get("values", []) if isinstance(ap, dict) else []):
                print("   approval", a["id"], a.get("name"), a.get("finalDecision"), "canAnswer=", a.get("canAnswerApproval"),
                      [x.get("approver", {}).get("displayName") for x in a.get("approvers", [])])
        sys.exit(0)
    if len(sys.argv) > 1 and sys.argv[1] == "force":
        # run every remaining step of the named tickets now (for testing transitions)
        by_key = {p["key"]: p for p in PROFILES}
        for key in sys.argv[2:]:
            code, issue = api("GET", f"/rest/api/3/issue/{key}?fields=status&properties={PROP}")
            plan = issue["properties"][PROP]
            for i, step in enumerate(plan["steps"]):
                if i not in plan["done"]:
                    print(f"  {key} step {step['do']}")
                    do_step(key, step, by_key[plan["profile"]], plan["ctx"], rng)
                    plan["done"].append(i)
                    code, st = api("GET", f"/rest/api/3/issue/{key}?fields=status")
                    print(f"     status now: {st['fields']['status']['name']}")
            api("PUT", f"/rest/api/3/issue/{key}/properties/{PROP}", json=plan)
            api("PUT", f"/rest/api/3/issue/{key}", json={"update": {"labels": [{"add": DONE_LABEL}]}})
        sys.exit(0)
    raise_new_requests(rng)
    work_open_requests(rng)
