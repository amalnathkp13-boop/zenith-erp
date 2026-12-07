"""Verify creation at capacity on an initialized disposable My Subscription fixture."""
import base64
import http.cookiejar
import json
import re
import subprocess
import sys
import urllib.parse
import urllib.request


def docker(*args):
    return subprocess.check_output(["docker", *args], text=True).strip()


project = sys.argv[1] if len(sys.argv) > 1 else "zenith-mysub-qa"
assert project in ("zenith-mysub-qa", "zenith-starter-limits")
profile = sys.argv[2] if len(sys.argv) > 2 else "starter"
tenant_id, user = {"starter": ("MYSUB_QA_A", "mysub.owner"), "demo": ("MYSUB_QA_B", "mysub.view")}[profile]
web, db = (project + suffix for suffix in ("-moqui-1", "-db-1"))
for container in (web, db):
    assert docker("inspect", "--format", '{{ index .Config.Labels "com.docker.compose.project" }}', container) == project
address = docker("port", web, "8080/tcp")
assert re.fullmatch(r"127\.0\.0\.1:\d+", address)
base = "http://" + address
client = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()))


def sql(query):
    return docker("exec", db, "psql", "-v", "ON_ERROR_STOP=1", "-U", "moqui", "-d", "moqui", "-Atc", query)


def request(path, data=None, headers=None):
    payload = None if data is None else urllib.parse.urlencode(data).encode()
    with client.open(urllib.request.Request(base + path, data=payload, headers=headers or {}), timeout=45) as response:
        return response.read().decode()


plan_id, plan_name, user_limit, terminal_limit = sql(
    "select p.plan_id,p.plan_name,p.max_users,p.max_pos_terminals from saas_tenant t "
    "join saas_plan p on p.plan_id=t.plan_id "
    f"where t.tenant_id='{tenant_id}'"
).split("|")
assert int(user_limit) > 0, "Use a capped plan for the at-capacity regression"
auth = "Basic " + base64.b64encode(f"{user}:moqui".encode()).decode()
token = json.loads(request("/apps/zenith/my-subscription/MySubscriptionQa/token", headers={"Authorization": auth}))["token"]

cases = [
    ("Settings/Users", "createUser",
     dict(username="plan.capacity.blocked", userFullName="Sample Blocked User",
          newPassword="PreviewAccount17!", newPasswordVerify="PreviewAccount17!"),
     user_limit + (" active user" if user_limit == "1" else " active users")),
]
if int(terminal_limit) > 0 and plan_id != "CRM_ONLY":
    assert sql(
        f"select count(*) from pos_terminal where organization_party_id='{tenant_id}' and is_active='Y'"
    ) == terminal_limit
    module = "kot" if plan_id == "KOT" else "pos"
    cases.append(
        (f"{module}/PosTerminals", "createTerminal",
         dict(terminalId="QA_PLAN_CAP_BLOCK", terminalName="Sample Blocked Terminal",
              organizationPartyId=tenant_id, stateCode="33", isActive="Y"),
         terminal_limit + (" billing terminal" if terminal_limit == "1" else " billing terminals"))
    )

for shell in ("apps", "qapps"):
    for screen, transition, fields, limit in cases:
        path = f"/{shell}/zenith/{screen}"
        warning = "Plan limit reached. " + plan_name + " allows " + limit
        headers = {"Accept": "application/json"} if shell == "qapps" else None
        response = request(path + "/" + transition, dict(fields, moquiSessionToken=token), headers)
        assert warning in response, (shell, transition, "Missing limit warning")
        print(f"PASS {shell} {transition} shows the {plan_name} limit")

assert sql("select count(*) from user_account where username='plan.capacity.blocked'") == "0"
assert sql("select count(*) from pos_terminal where terminal_id='QA_PLAN_CAP_BLOCK'") == "0"
print("PASS rejected requests did not create records")
