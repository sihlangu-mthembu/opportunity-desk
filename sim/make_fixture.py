"""Build an offline test fixture in Jira's API shape from the simulation profiles.

The fixture lets the engine be tested without a Jira site. It mimics what the
live simulation produces: same profiles, same handling plans, with the status
changes and comments written into a changelog.
"""
import datetime as dt
import json
import os
import random
import sys

sys.path.insert(0, os.path.dirname(__file__))
os.environ.setdefault("SIM_DRY", "1")
import simulate as s  # noqa: E402

REQUEST_TYPE_NAMES = {1: "Get IT help", 8: "Request system access & software", 4: "Request Office Wi-Fi & VPN",
                      13: "Report broken asset", 15: "Investigate a problem", 42: "Questions for HR",
                      95: "Request for Leave", 41: "Change request", 39: "Employee onboarding",
                      56: "Request Access Badge", 44: "Report a maintenance issue"}
PROJECT = {1: "ITS", 4: "HR", 5: "FAC"}


def build(days=14, seed=7):
    rng = random.Random(seed)
    start = dt.datetime(2026, 11, 16, 0, 0, tzinfo=dt.timezone.utc)
    issues, n = [], 0
    t = start
    while t < start + dt.timedelta(days=days):
        f = s.busy_factor(t)
        for p in s.PROFILES:
            lam = p["rate"] * s.SCALE * f
            k = sum(1 for _ in range(20) if rng.random() < lam / 20)
            for _ in range(k):
                n += 1
                created = t + dt.timedelta(minutes=rng.randint(0, 59))
                ctx = s.make_context(p, rng)
                steps = s.make_plan(p, created, rng)
                hist, comments, status, resolved = [], [], "Waiting for support", None
                for st in steps:
                    at = st["at"]
                    if dt.datetime.fromisoformat(at) > start + dt.timedelta(days=days):
                        break
                    def change(to):
                        nonlocal status
                        hist.append({"created": at, "items": [{"field": "status", "fromString": status, "toString": to}]})
                        status = to
                    d = st["do"]
                    if d == "start":
                        change("In Progress"); comments.append({"created": at, "body": "Picked up.", "jsdPublic": False})
                    elif d == "work":
                        comments.append({"created": at, "body": "Checked the record.", "jsdPublic": False})
                    elif d == "ask":
                        comments.append({"created": at, "body": "Could you send more information?", "jsdPublic": True})
                        change("Waiting for customer")
                    elif d == "reply":
                        comments.append({"created": at, "body": "Here are the details.", "jsdPublic": True}); change("In Progress")
                    elif d == "escalate":
                        comments.append({"created": at, "body": "Escalating to second line.", "jsdPublic": False}); change("Escalated")
                    elif d == "resolve":
                        comments.append({"created": at, "body": s.fill(rng.choice(p["resolutions"]), ctx), "jsdPublic": True})
                        change("Resolved"); resolved = at
                    elif d == "reopen":
                        comments.append({"created": at, "body": "Still not working.", "jsdPublic": True})
                        change("In Progress"); resolved = None
                issues.append({
                    "key": f"{PROJECT[p['desk']]}-{n}",
                    "fields": {
                        "summary": s.fill(rng.choice(p["summaries"]), ctx),
                        "description": s.fill(p["description"], ctx),
                        "created": created.isoformat(),
                        "resolutiondate": resolved,
                        "status": {"name": status, "statusCategory": {"key": "done" if resolved else "indeterminate"}},
                        "issuetype": {"name": "Service request"},
                        "project": {"key": PROJECT[p["desk"]]},
                        "customfield_10010": {"requestType": {"name": REQUEST_TYPE_NAMES[p["rt"]]}},
                        "comment": {"comments": comments},
                        "resolution": {"name": "Done"} if resolved else None,
                    },
                    "changelog": {"histories": hist},
                    "_profile": p["key"],
                })
        t += dt.timedelta(hours=1)
    return issues


if __name__ == "__main__":
    out = sys.argv[1] if len(sys.argv) > 1 else "test/fixtures/issues.json"
    os.makedirs(os.path.dirname(out), exist_ok=True)
    data = build()
    json.dump(data, open(out, "w"), indent=0)
    print(len(data), "issues ->", out)
