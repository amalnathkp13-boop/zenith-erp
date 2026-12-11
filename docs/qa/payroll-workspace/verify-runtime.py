"""Exercise the real payroll services in the guarded, disposable localhost fixture.

Install qa-screen.xml and fixture.xml as described in README.md first. The public
Moqui demo password is used only for synthetic accounts in this throwaway stack.
"""
import base64
import json
import os
import re
import sys
from decimal import Decimal
from http.cookiejar import CookieJar
from urllib.error import HTTPError
from urllib.parse import urlencode, urlparse
from urllib.request import HTTPCookieProcessor, Request, build_opener

BASE = sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:18130"
assert urlparse(BASE).hostname in {"127.0.0.1", "localhost"}, "Disposable localhost only"


class Actor:
    def __init__(self, username, screen='PayrollRuns', login_path=None):
        self.http = build_opener(HTTPCookieProcessor(CookieJar()))
        self.shop_scope = "_ALL_"
        self.path = '/apps/zenith/payroll/' + screen
        auth = base64.b64encode((username + ":" + os.environ.get("PAYROLL_QA_PASSWORD", "moqui")).encode()).decode()
        request = Request(BASE + (login_path or self.path), headers={"Authorization": "Basic " + auth})
        with self.http.open(request, timeout=90) as response:
            body = response.read().decode()
            self.token = response.headers.get("moquiSessionToken") or re.search(r'name="moquiSessionToken"[^>]*value="([^"]+)"', body).group(1)

    def call(self, path, values=None, fail=False):
        request = Request(BASE + path, data=urlencode({**(values or {}), "moquiSessionToken": self.token}).encode() if values is not None else None,
                          headers={"Accept": "application/json"})
        try:
            with self.http.open(request, timeout=90) as response:
                if fail and response.url.endswith(('/apps/zenith/Dashboard', '/apps/zenith/AccessDenied')):
                    return 'Rejected by the central module permission gate'
                result = json.load(response)
            assert not fail, ("Expected a rejected request", result)
            return result
        except HTTPError as error:
            raw = error.read().decode()
            assert fail, (error.code, raw[:1000])
            assert error.code in {400, 403}, (error.code, raw[:1000])
            return raw

    def state(self, period="2026-12"):
        state = self.call(self.path + "/workspaceData?period=" + period)
        self.shop_scope = state.get("scopeKey", "_ALL_")
        return state

    def action(self, operation, values, fail=False):
        return self.call(self.path + "/workspaceAction", {
            "operation": operation, "payload": json.dumps({"expectedOrg": "PAY_QA_A", "expectedShop": self.shop_scope, **values})}, fail)


def advance(actor, run_id, status, fail=False):
    return actor.action("advanceRun", {"id": run_id, "expectedStatus": status}, fail)


def main():
    admin = Actor("john.doe")
    control = "/apps/zenith/payroll/PayrollWorkspaceQa/"
    admin.call(control + "inspect")  # Proves the disposable-only helper is installed and enabled.
    admin.call(control + "cleanupRegression", {})
    admin.call(control + "initializeRoles", {})
    actor = Actor("payroll.workspace.qa")
    viewer = Actor("payroll.read.qa")
    approver = Actor("payroll.approver.qa")
    cashier = Actor("payroll.cashier.qa", login_path="/apps/zenith/Dashboard")
    cashier.call(cashier.path + "/workspaceData", fail=True)
    cashier.call("/qapps/zenith/payroll/PayrollRuns/workspaceData", fail=True)
    cashier.call("/apps/zenith/payroll/CtcCalculator/calculateCtc", {"payload": "{}"}, fail=True)
    state = actor.state()
    assert state["organizationPartyId"] == "PAY_QA_A" and state["canWrite"]
    assert not viewer.state()["canWrite"]
    roster = {e["id"]: e for e in state["employees"]}
    assert roster["PAY_QA_E1"]["gross"] == 62000 and roster["PAY_QA_E1"]["shopId"] == "PAY_QA_SHOP_HQ"
    assert roster["PAY_QA_E6"]["salaryType"] == "daily" and roster["PAY_QA_E6"]["gross"] == 750
    assert next(row for row in state["preview"] if row["id"] == "PAY_QA_E6")["gross"] == 19500
    assert roster["PAY_QA_E8"]["gross"] == 18000  # legacy CTC fallback, no payroll re-entry

    calculator = Actor('payroll.ctc.qa', 'CtcCalculator')
    limited = calculator.state()
    assert limited['permissions']['ctc'] and not limited['permissions']['runs']
    assert not any(limited[k] for k in ['employees', 'loans', 'runs', 'audit', 'declarations'])
    calculator.action('check', {'period':'2088-01', 'index':0, 'value':True}, fail=True)
    register = Actor('payroll.epf.qa', 'EpfRegister').state()
    assert register['preview'] and not register['structures']
    assert not any(key in register['preview'][0] for key in ['gross','net','loan','cost','tds'])
    viewer.action("check", {"period": "2088-01", "index": 0, "value": True}, fail=True)
    assert not actor.state('2088-01')['checks']['2088-01']
    actor.action("input", {"id": "PAY_QA_E1", "period": "2088-01", "bonus": -1}, fail=True)
    actor.action("input", {"id": "PAY_QA_E1", "period": "2088-01", "lop": 32}, fail=True)
    actor.action("employee", {"id": "PAY_QA_E1", "name": "Sample employee", "dept": "Engineering", "shopId": "PAY_QA_SHOP_HQ",
                             "gross": 62000, "structure": "PAY_QA_S_B"}, fail=True)
    actor.action("employee", {"id": "PAY_QA_E1", "name": "Sample Ananya Rao", "dept": "Engineering", "shopId": "PAY_QA_SHOP_HQ",
                             "gross": 62000, "structure": "PAY_QA_S1", "bank": True, "pf": True})
    assert admin.call(control + "inspect")["employeeName"] == {"firstName": "Sample Ananya", "lastName": "Rao"}
    stored = admin.call(control + "inspect")["agreement"]
    assert stored["agreedSalary"] == 62000 and stored["agreedSalaryType"] == "monthly" and stored["workShopId"] == "PAY_QA_SHOP_HQ"
    actor.action("employee", {"id": "PAY_QA_E1", "name": "Sample Ananya Rao", "dept": "Engineering",
                              "shopId": "PAY_QA_SHOP_FOREIGN", "gross": 62000, "structure": "PAY_QA_S1"}, fail=True)
    assert admin.call(control + "inspect")["agreement"] == stored

    actor.action("employee", {"name": "Ambiguous Department", "joined": "2088-01-01", "dept": "Engineering",
                              "shopId": "PAY_QA_SHOP_REG", "gross": 25000, "structure": "PAY_QA_S1"}, fail=True)
    actor.action("check", {"expectedOrg": "PAY_QA_B", "period": "2088-01", "index": 0, "value": True}, fail=True)
    ctc = {"ctc": "600000", "structure": "PAY_QA_S1", "metro": "0", "pf": "1", "esi": "0", "tax": "0"}
    result = actor.call("/apps/zenith/payroll/CtcCalculator/calculateCtc", {"payload": json.dumps(ctc)})["breakdown"]
    assert result["annualCtc"] == 600000 and result["net"] > 0
    lines = {name: Decimal(str(monthly)) for name, monthly, _ in result["lines"]}
    assert abs(lines["HRA"] - lines["Basic"] * Decimal("0.37")) <= Decimal("0.01")
    assert "Gratuity estimate" not in lines
    assert actor.call("/apps/zenith/payroll/CtcCalculator/calculateCtc", {"payload": json.dumps({**ctc, "metro": "1"})})["breakdown"] == result
    actor.call("/apps/zenith/payroll/CtcCalculator/calculateCtc", {"payload": json.dumps({**ctc, "structure": "PAY_QA_S_B"})}, fail=True)
    actor.action("structure", {"name": "Invalid components", "basic": 90, "da": 20, "hra": 40, "active": True}, fail=True)
    structure_count = len(actor.state()["structures"])
    actor.action("structure", {"name": "Sample flexible structure", "basic": 50, "hra": 40, "da": 0, "conv": 0,
                               "med": 0, "epf": True, "gratuity": False, "active": True})
    assert len(actor.state()["structures"]) == structure_count + 1
    actor.action("rules", {**state["rules"], "eps": 90}, fail=True)
    actor.action("rules", state["rules"])
    actor.action("employee", {"name": "Sample Future Joiner", "joined": "2088-01-01", "dept": "Operations",
                              "shopId": "PAY_QA_SHOP_REG", "gross": 25000, "structure": "PAY_QA_S1", "bank": True, "pf": True})
    actor.action("declaration", {"emp": "PAY_QA_E2", "fy": "2088-89", "regime": "New", "c80": 5000, "d80": 0, "hra": 0, "home": 0, "nps": 0})
    declaration = next(d for d in actor.state('2088-04')["declarations"] if d["fy"] == "2088-89")
    actor.action("verifyDeclaration", {"id": declaration["id"]})
    assert next(d for d in actor.state('2088-04')["declarations"] if d["id"] == declaration["id"])["status"] == "Verified"
    actor.action("verifyDeclaration", {"id": declaration["id"]}, fail=True)
    actor.action("loan", {"emp": "PAY_QA_E1", "date": "2088-01-01", "amount": 1250, "emi": 2000, "reason": "Synthetic invalid"}, fail=True)
    actor.action("loan", {"emp": "PAY_QA_E1", "date": "2088-01-01", "amount": 1250, "emi": 1000, "reason": "Synthetic regression advance"})
    loan = next(l for l in actor.state('2088-01')["loans"] if l["reason"] == "Synthetic regression advance")
    actor.action("approveLoan", {"id": loan["id"]}, fail=True)
    approver.action("approveLoan", {"id": loan["id"]})
    actor.action("approveLoan", {"id": loan["id"]}, fail=True)
    run_id = actor.action("newRun", {"month": "2088-01", "type": "Regular", "days": 26, "paydate": "2088-01-28"})["runId"]
    actor.action("newRun", {"month": "2088-01", "type": "Regular", "days": 26, "paydate": "2088-01-28"}, fail=True)
    advance(actor, run_id, "PrDraft", fail=True)
    for index in range(4):
        actor.action("check", {"period": "2088-01", "index": index, "value": True})
    for employee in actor.state()["employees"]:
        if not employee["bank"]:
            actor.action("input", {"id": employee["id"], "period": "2088-01", "hold": True})
    # One held salary: its loan must never be recovered by the payout recorder.
    actor.action("input", {"id": "PAY_QA_E3", "period": "2088-01", "hold": True, "reimb": 25})
    advance(actor, run_id, "PrDraft")
    advance(actor, run_id, "PrProcessed")
    actor.action("input", {"id": "PAY_QA_E2", "period": "2088-01", "bonus": 150, "reimb": 50})
    changed = advance(actor, run_id, "PrReview")
    assert "changed" in changed["note"]
    assert next(r for r in actor.state("2088-01")["runs"] if r["id"] == run_id)["status"] == "Calculated"
    advance(actor, run_id, "PrProcessed")
    advance(actor, run_id, "PrReview", fail=True)
    advance(approver, run_id, "PrReview")
    snapshot = next(r for r in actor.state("2088-01")["runs"] if r["id"] == run_id)["rows"]
    # Approval may be withdrawn while nothing has been paid, recovered or published.
    actor.action("returnDraft", {"id": run_id, "expectedStatus": "PrFinalized"})
    reset = next(r for r in actor.state("2088-01")["runs"] if r["id"] == run_id)
    assert reset["status"] == "Draft" and not reset["rows"]
    advance(actor, run_id, "PrDraft")
    advance(actor, run_id, "PrProcessed")
    advance(approver, run_id, "PrReview")
    snapshot = next(r for r in actor.state("2088-01")["runs"] if r["id"] == run_id)["rows"]
    actor.action("input", {"id": "PAY_QA_E2", "period": "2088-01", "bonus": 999, "reimb": 70})
    assert snapshot == next(r for r in actor.state("2088-01")["runs"] if r["id"] == run_id)["rows"]
    advance(actor, run_id, "PrFinalized")
    first = admin.call(control + "inspect")
    advance(actor, run_id, "PrFinalized", fail=True)
    advance(actor, run_id, "PrPaid", fail=True)
    actor.action("returnDraft", {"id": run_id, "expectedStatus": "PrPaid"}, fail=True)
    second = admin.call(control + "inspect")
    assert first["recoveries"] == second["recoveries"] and first["loans"] == second["loans"]
    assert next(l for l in second["loans"] if l["id"] == "PAY_QA_ADV1")["recovered"] == 0
    assert next(l for l in second["loans"] if l["id"] == loan["id"])["recovered"] == 1000
    actor.action("publish", {"id": run_id, "expectedStatus": "PrPaid"})
    actor.action("publish", {"id": run_id, "expectedStatus": "PrPaid"}, fail=True)
    for row in snapshot:
        number = lambda k: Decimal(str(row[k]))
        assert number("gross") - number("ded") + number("reimb") == number("net")
        assert number("gross") + number("reimb") + sum(number(k) for k in ["erpf", "pension", "eresi", "admin", "edli"]) == number("cost")
    # Off-cycle run uses distinct inputs and never repeats regular salary or advance deductions.
    actor.action("input", {"id": "PAY_QA_E2", "period": "2088-01", "offbonus": 1000, "offtds": 100, "offpt": 20})
    off_id = actor.action("newRun", {"month": "2088-01", "type": "Off-cycle bonus", "days": 26, "paydate": "2088-01-29"})["runId"]
    advance(actor, off_id, "PrDraft")
    off = next(r for r in actor.state("2088-01")["runs"] if r["id"] == off_id)["rows"]
    assert len(off) == 1 and off[0]["gross"] == 1000 and off[0]["net"] == 880 and off[0]["loan"] == 0
    actor.action("returnDraft", {"id": off_id, "expectedStatus": "PrProcessed"})
    admin.call(control + "cleanupRegression", {})
    print("PASS: persisted forms, CTC, declarations, advances, validation, read-only access, cross-org IDs, stale-org rejection, complete run workflow, stale review, immutable approval, held recovery, repeated payout/publish, off-cycle withholding, draft reset and balanced totals.")


if __name__ == "__main__":
    main()
