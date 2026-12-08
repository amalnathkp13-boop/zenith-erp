"""Check plan capacity and legacy tenants on a disposable My Subscription fixture."""
import base64
import http.cookiejar
import json
import re
import secrets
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

def submit(shell, screen, transition, fields):
    headers = {"Accept": "application/json"} if shell == "qapps" else None
    return request(f"/{shell}/zenith/{screen}/{transition}", dict(fields, moquiSessionToken=token), headers)


shells = ("apps", "qapps")
for shell in shells:
    for screen, transition, fields, limit in cases:
        warning = "Plan limit reached. " + plan_name + " allows " + limit
        response = submit(shell, screen, transition, fields)
        assert warning in response, (shell, transition, "Missing limit warning")
        print(f"PASS {shell} {transition} shows the {plan_name} limit")

assert sql("select count(*) from user_account where username='plan.capacity.blocked'") == "0"
assert sql("select count(*) from pos_terminal where terminal_id='QA_PLAN_CAP_BLOCK'") == "0"
print("PASS rejected requests did not create records")


run_id = secrets.token_hex(4)
terminal_scope = f"organization_party_id='{tenant_id}'"

if len(cases) > 1:
    screen, transition, fields, _ = cases[1]
    inactive_id = sql(f"select min(terminal_id) from pos_terminal where {terminal_scope} and is_active='Y'")
    assert re.fullmatch(r"[A-Za-z0-9_-]+", inactive_id)
    inactive_scope = f"{terminal_scope} and terminal_id='{inactive_id}'"
    sql(f"update pos_terminal set is_active='N' where {inactive_scope}")
    try:
        for shell in shells:
            terminal_id = f"QA_BELOW_CAP_{run_id}_{shell}"
            created_scope = f"{terminal_scope} and terminal_id='{terminal_id}'"
            try:
                submit(shell, screen, transition, dict(fields, terminalId=terminal_id, terminalName="Sample Below Cap"))
                assert sql(f"select is_active from pos_terminal where {created_scope}") == "Y", (
                    shell, "An inactive terminal must not occupy an active slot"
                )
                print(f"PASS {shell} creates an active terminal when a disabled terminal occupies the old slot")
            finally:
                sql(f"delete from pos_terminal where {created_scope}")
    finally:
        sql(f"update pos_terminal set is_active='Y' where {inactive_scope}")

assert re.fullmatch(r"[A-Za-z0-9_-]+", plan_id)
tenant_scope = f"tenant_id='{tenant_id}'"
sql(f"update saas_tenant set plan_id=null where {tenant_scope}")
try:
    for shell in shells:
        for screen, transition, fields, _ in cases:
            if transition == "createUser":
                username = f"plan.unassigned.{run_id}.{shell}"
                created_scope = f"username='{username}'"
                try:
                    submit(shell, screen, transition, dict(fields, username=username, userFullName="Sample Legacy User"))
                    assert sql(f"select count(*) from user_account where {created_scope}") == "1", (
                        shell, "A missing plan must not block user creation"
                    )
                finally:
                    sql(f"update user_account set disabled='Y' where {created_scope}")
            else:
                terminal_id = f"QA_NO_PLAN_{run_id}_{shell}"
                created_scope = f"{terminal_scope} and terminal_id='{terminal_id}'"
                try:
                    submit(shell, screen, transition, dict(fields, terminalId=terminal_id, terminalName="Sample Legacy Terminal"))
                    assert sql(f"select is_active from pos_terminal where {created_scope}") == "Y", (
                        shell, "A missing plan must not block terminal creation"
                    )
                finally:
                    sql(f"delete from pos_terminal where {created_scope}")
            print(f"PASS {shell} {transition} works with an unassigned plan")
finally:
    sql(f"update saas_tenant set plan_id='{plan_id}' where {tenant_scope}")
