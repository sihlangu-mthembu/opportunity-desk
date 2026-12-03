"""Print what the demo site contains: projects, service desks, request types, Confluence spaces."""
import os, json, requests
SITE = os.environ.get("SITE", "https://one-atlas-andf.atlassian.net")
AUTH = (os.environ["FORGE_EMAIL"], os.environ["FORGE_API_TOKEN"])
H = {"Accept": "application/json"}

def get(path, **params):
    r = requests.get(SITE + path, auth=AUTH, headers=H, params=params, timeout=60)
    print(f"GET {path} -> {r.status_code}")
    return r.json() if r.ok else {"error": r.text[:300]}

me = get("/rest/api/3/myself"); print("me:", me.get("displayName"), me.get("accountId"))
for p in get("/rest/api/3/project/search", maxResults=50).get("values", []):
    cnt = get("/rest/api/3/search/approximate-count", ) if False else None
    print("project", p["key"], p["name"], p.get("projectTypeKey"), p.get("style"))
for sd in get("/rest/servicedeskapi/servicedesk").get("values", []):
    print("servicedesk", sd["id"], sd["projectKey"], sd["projectName"])
    for rt in get(f"/rest/servicedeskapi/servicedesk/{sd['id']}/requesttype", limit=50).get("values", []):
        print("   requesttype", rt["id"], rt["name"], "| issueType", rt.get("issueTypeId"))
r = requests.post(SITE + "/rest/api/3/search/jql", auth=AUTH, headers={**H, "Content-Type": "application/json"},
                  json={"jql": "created >= -3650d ORDER BY created DESC", "maxResults": 5, "fields": ["summary", "created", "project", "status"]}, timeout=60)
print("search", r.status_code)
if r.ok:
    for i in r.json().get("issues", []):
        f = i["fields"]; print("  issue", i["key"], f["project"]["key"], f["created"][:10], f["status"]["name"], f["summary"][:60])
for s in get("/wiki/api/v2/spaces", limit=25).get("results", []):
    print("space", s["id"], s["key"], s["name"])
