import os, sys, requests, json
SITE="https://one-atlas-andf.atlassian.net"; A=(os.environ["FORGE_EMAIL"],os.environ["FORGE_API_TOKEN"])
for key in sys.argv[1:]:
    r=requests.get(f"{SITE}/rest/api/3/issue/{key}/properties/opportunity-desk",auth=A)
    print(key, r.status_code, json.dumps(r.json().get("value") if r.ok else r.text)[:500])
    c=requests.get(f"{SITE}/rest/api/2/issue/{key}/comment",auth=A).json()
    for x in c.get("comments",[]): print("  comment:", x["body"][:200])
