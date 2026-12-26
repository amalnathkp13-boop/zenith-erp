"""GRN/stock regression against a fresh disposable loopback Moqui + H2 runtime.

Install qa-screen.xml as Pricing/GrnQa.xml and the existing purchase-remaining
fixture as PurchaseRemainingQaFixture.xml in that runtime. Set PURCHASE_QA_RUNTIME,
PURCHASE_QA_JAVA and PURCHASE_QA_OUT. Start with purchase.pricing.qa.disposable=true.
The database must be destroyed after the run, including on failure.
"""
import base64
import hashlib
import http.cookiejar
import json
import os
from decimal import Decimal
from html.parser import HTMLParser
from pathlib import Path
import subprocess
import urllib.parse
import urllib.request

BASE = "http://127.0.0.1:18085"
HERE = Path(__file__).resolve().parent
JAVA = Path(os.environ["PURCHASE_QA_JAVA"])
RUNTIME = Path(os.environ["PURCHASE_QA_RUNTIME"])
OUT = Path(os.environ["PURCHASE_QA_OUT"])
OUT.mkdir(parents=True, exist_ok=True)
subprocess.run([str(JAVA.with_name("javac.exe")), "-d", str(OUT),
                str(HERE.parent / "purchase-remaining/PurchaseRemainingDbProbe.java")], check=True)


class Tokens(HTMLParser):
    def __init__(self):
        super().__init__()
        self.token = None

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if tag == "input" and attrs.get("name") == "moquiSessionToken":
            self.token = attrs.get("value")


def session(user):
    opener = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()))
    auth = base64.b64encode((user + ":moqui").encode()).decode()
    request = urllib.request.Request(BASE + "/apps/zenith/Purchase/FindPurchaseOrder",
                                     headers={"Authorization": "Basic " + auth})
    with opener.open(request, timeout=120) as response:
        parser = Tokens()
        parser.feed(response.read().decode())
    assert parser.token, "Expected an authenticated disposable runtime"
    return opener, parser.token


def post(client, path, data):
    opener, token = client
    body = urllib.parse.urlencode({"moquiSessionToken": token, **data}).encode()
    with opener.open(BASE + path, data=body, timeout=120) as response:
        opener.last_response_url = response.geturl()
        return response.read().decode()


def invoke(op, *, client=None, denied=False, **data):
    raw = post(client or user, "/apps/zenith/pricing/GrnQa/invoke", {"op": op, **data})
    try:
        result = json.loads(raw)
    except json.JSONDecodeError:
        assert denied and client is viewer and client[0].last_response_url.endswith("/Dashboard"), raw[:500]
        return {}
    assert bool(result.get("errors")) == denied, (op, result)
    return result.get("result", {})


def query(sql):
    cp = str(next((RUNTIME / "WEB-INF/lib").glob("h2-*.jar"))) + os.pathsep + str(OUT)
    result = subprocess.run([str(JAVA), "-cp", cp, "PurchaseRemainingDbProbe"],
                            input=sql, text=True, encoding="utf-8", capture_output=True, check=True)
    return json.loads(result.stdout)


def row(table, key, value):
    assert value.replace("_", "").replace("-", "").isalnum()
    return query(f"SELECT * FROM {table} WHERE {key}='{value}'")[0]


def quantity():
    rows = query("SELECT SUM(QUANTITY_ON_HAND_TOTAL) AS QTY FROM ASSET WHERE OWNER_PARTY_ID='PP_QA_A'")
    return Decimal(rows[0]["qty"] or "0")


def fingerprint():
    return hashlib.sha256(json.dumps({table: query("SELECT * FROM " + table + " ORDER BY 1")
                                      for table in ("invoice", "invoice_item", "payment", "payment_application")},
                                     sort_keys=True).encode()).hexdigest()


class FormInputs(HTMLParser):
    def __init__(self, action):
        super().__init__()
        self.action = action
        self.in_form = False
        self.values = {}

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if tag == "form":
            self.in_form = urllib.parse.urlsplit(attrs.get("action", "")).path.endswith("/" + self.action)
        elif self.in_form and tag == "input" and attrs.get("name"):
            self.values[attrs["name"]] = attrs.get("value", "")

    def handle_endtag(self, tag):
        if tag == "form":
            self.in_form = False


def form_inputs(path, action):
    parser = FormInputs(action)
    with user[0].open(BASE + path, timeout=120) as response:
        parser.feed(response.read().decode())
    assert parser.values, f"Missing {action} form"
    return parser.values


class ReceivingTables(HTMLParser):
    """Read table cell text from Bootstrap tables and Quasar's nested divs."""
    def __init__(self):
        super().__init__()
        self.cells = {"FindPendingReceiptsList_table": [], "IncomingGrnList_table": []}
        self.draft_review_ids = set()
        self.active = None
        self.tag = None
        self.depth = 0

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        table_id = attrs.get("id")
        if table_id in self.cells:
            self.active, self.tag, self.depth = table_id, tag, 1
        elif self.active and tag == self.tag:
            self.depth += 1
        if self.active == "IncomingGrnList_table" and tag in ("a", "m-link"):
            target = urllib.parse.urlsplit(attrs.get("href", ""))
            if target.path.endswith("/Purchase/GoodsReceiptDetail"):
                self.draft_review_ids.update(urllib.parse.parse_qs(target.query).get("grnId", []))

    def handle_endtag(self, tag):
        if self.active and tag == self.tag:
            self.depth -= 1
            if not self.depth:
                self.active = None

    def handle_data(self, data):
        if self.active and data.strip():
            self.cells[self.active].append(data.strip())


def receiving_tables(order_id, draft_review_id=None):
    for shell, suffix in (("apps", ""), ("qapps", ".qvt")):
        args = urllib.parse.urlencode({"orderId": order_id, "orderId_op": "equals"})
        path = f"/{shell}/zenith/Inventory/FindReceipt{suffix}?{args}"
        parser = ReceivingTables()
        with user[0].open(BASE + path, timeout=120) as response:
            parser.feed(response.read().decode())
        if draft_review_id:
            assert draft_review_id in parser.draft_review_ids, f"Missing review link to GRN {draft_review_id} on {shell}"
        yield parser.cells["FindPendingReceiptsList_table"], parser.cells["IncomingGrnList_table"]


def verify_draft_editor():
    initial_stock = quantity()
    po = invoke("createPo", vendorPartyId="PP_QA_SUPPLIER_A")["orderId"]
    assert row("order_header", "order_id", po)["currency_uom_id"] == "INR"
    order_page = "/apps/zenith/Purchase/EditPurchaseOrder"
    default_qty = form_inputs(order_page + "?orderId=" + po, "addItem")["quantity"]
    assert Decimal(default_qty) == 1
    for shell, qty, amount in [("apps", "1", "12.5"), ("qapps", "5", "10.25")]:
        quote_url = f"{BASE}/{shell}/zenith/Purchase/EditPurchaseOrder/quoteLinePrice?" + urllib.parse.urlencode(
            dict(orderId=po, productId="PP_QA_PRODUCT_A", quantity=qty))
        with user[0].open(quote_url, timeout=120) as response:
            quote = json.load(response)
        assert quote == {"unitAmount": amount, "currency": "INR", "source": "Buying price list"}, quote
    post(user, order_page + "/addItem", dict(orderId=po, productId="PP_QA_PRODUCT_A",
         quantity=default_qty, useCatalogPrice="true"))
    # Seed a second line through the service because the editor merges duplicate catalog items.
    invoke("addPoLine", orderId=po, productId="PP_QA_PRODUCT_A", itemDescription="Custom packing line",
           quantity="2", unitAmount="12.50")
    items = query(f"SELECT ORDER_ITEM_SEQ_ID,ITEM_DESCRIPTION FROM ORDER_ITEM WHERE ORDER_ID='{po}' ORDER BY ORDER_ITEM_SEQ_ID")
    catalog_name = row("product", "product_id", "PP_QA_PRODUCT_A")["product_name"]
    assert [item["item_description"] for item in items] == [catalog_name, "Custom packing line"]
    first, second = [item["order_item_seq_id"] for item in items]
    grn = invoke("create", purchaseOrderId=po, receiptDate="2026-02-03")["grnId"]
    assert invoke("get", grnId=grn)["order"]["currencyUomId"] == "INR"
    path = "/apps/zenith/Purchase/GoodsReceiptDetail"
    url = path + "?grnId=" + grn
    draft = form_inputs(url, "saveDraft")
    assert [Decimal(draft["qty_" + seq]) for seq in (first, second)] == [1, 2]
    draft.update(facilityId="PP_QA_A_STORE", vendorInvoiceNumber="QA-BULK-SAVE", draftAction="save")
    draft["qty_" + second] = "1"
    post(user, path + "/saveDraft", draft)

    def saved_state():
        header = row("goods_receipt_note", "grn_id", grn)
        lines = query(f"SELECT PLANNED_QUANTITY,UNIT_AMOUNT FROM GOODS_RECEIPT_NOTE_ITEM WHERE GRN_ID='{grn}' ORDER BY ORDER_ITEM_SEQ_ID")
        return (header["status_id"], header["facility_id"], header["vendor_invoice_number"],
                [(Decimal(line["planned_quantity"]), Decimal(line["unit_amount"])) for line in lines])

    saved = ("GrnDraft", "PP_QA_A_STORE", "QA-BULK-SAVE", [(1, Decimal("12.50")), (1, Decimal("12.50"))])
    assert saved_state() == saved
    current = form_inputs(url, "saveDraft")
    assert all(current["version_" + seq] for seq in (first, second))
    assert [Decimal(current["qty_" + seq]) for seq in (first, second)] == [1, 1]
    current.update(facilityId="PP_QA_A_STORE", draftAction="save")
    post(user, path + "/saveDraft", {**draft, "vendorInvoiceNumber":"STALE"})
    assert saved_state() == saved, "An older draft overwrote saved values"
    post(user, path + "/saveDraft", {**current, "cost_" + first:"22", "qty_" + second:"3",
                                     "vendorInvoiceNumber":"INVALID"})
    assert saved_state() == saved, "A bad second line committed part of the draft"
    post(user, path + "/saveDraft", {**current, "draftAction":"approvePo"})
    assert row("order_header", "order_id", po)["status_id"] == "OrderOpen"
    post(user, path + "/saveDraft", {**current, "draftAction":"placePo"})
    status = row("order_header", "order_id", po)["status_id"]
    assert status in ("OrderPlaced", "OrderApproved"), status
    if status == "OrderPlaced":
        post(user, path + "/saveDraft", {**form_inputs(url, "saveDraft"), "facilityId":"PP_QA_A_STORE",
                                        "draftAction":"approvePo"})
    assert row("order_header", "order_id", po)["status_id"] == "OrderApproved"
    current = form_inputs(url, "saveDraft")
    current["facilityId"] = "PP_QA_A_STORE"
    post(user, path + "/saveDraft", {**current, "draftAction":"send"})
    assert saved_state() == saved, "A short delivery was submitted without a reason"
    current["reason_" + second] = "partial"
    post(user, path + "/saveDraft", {**current, "draftAction":"send"})
    assert saved_state() == ("GrnPending", *saved[1:])
    assert quantity() == initial_stock
    invoke("receive", orderId=po, orderItemSeqId=first, grnId=grn, grnReceivedBefore="0",
           facilityId="PP_QA_A_STORE", quantityAccepted="1")
    assert quantity() == initial_stock + 1
    assert row("goods_receipt_note", "grn_id", grn)["status_id"] == "GrnPartial"
    invoke("cancel", grnId=grn)
    print("PASS PO entry defaults, bulk draft save, stale rejection, rollback, send and stock confirmation", flush=True)


admin = session("john.doe")
assert json.loads(post(admin, "/apps/zenith/pricing/GrnQa/initialize", {}))["initialized"]
user = session("purchase.pricing.qa")
viewer = session("purchase.pricing.viewer")
before_billing = fingerprint()
before_stock = quantity()
for _, deliveries in receiving_tables("PP_QA_PO_A", draft_review_id="PP_QA_GRN_A"):
    assert "PP_QA_GRN_A" in deliveries and "Needs review" in deliveries
    assert "Review GRN" in deliveries and "Review delivery" not in deliveries
for orders, deliveries in receiving_tables("PP_QA_PO_B"):
    assert "PP_QA_PO_B" not in orders and "PP_QA_GRN_B" not in deliveries
primary_po = invoke("createPo", vendorPartyId="PP_QA_SUPPLIER_A")["orderId"]
for orders, _ in receiving_tables(primary_po):
    assert primary_po in orders and "Awaiting products" in orders and "Receive Stock" not in orders
invoke("addPoLine", orderId=primary_po, productId="PP_QA_PRODUCT_A",
       quantity="2", unitAmount="100", itemDescription="Disposable receipt arithmetic control")
item = query(f"SELECT ORDER_ITEM_SEQ_ID FROM ORDER_ITEM WHERE ORDER_ID='{primary_po}'")[0]["order_item_seq_id"]
grn = invoke("create", purchaseOrderId=primary_po, receiptDate="2026-01-02")["grnId"]
for orders, deliveries in receiving_tables(primary_po, draft_review_id=grn):
    assert primary_po in orders and "Open" in orders and "Awaiting approval" in orders and "Receive Stock" not in orders
    assert grn in deliveries and "Draft" in deliveries and "Review GRN" in deliveries and "Review delivery" not in deliveries
invoke("receive", orderId=primary_po, orderItemSeqId=item, facilityId="PP_QA_A_STORE", quantityAccepted="1", denied=True)
invoke("details", grnId=grn, facilityId="PP_QA_A_STORE", vendorInvoiceNumber="QA-INVOICE")
invoke("line", grnId=grn, orderItemSeqId=item, plannedQuantity="2", unitAmount="100")
assert quantity() == before_stock
invoke("submit", grnId=grn, denied=True)
assert row("goods_receipt_note", "grn_id", grn)["status_id"] == "GrnDraft"
invoke("updatePo", orderId=primary_po, statusId="OrderPlaced")
assert row("order_header", "order_id", primary_po)["status_id"] in ("OrderApproved", "OrderPlaced")
if row("order_header", "order_id", primary_po)["status_id"] == "OrderPlaced":
    invoke("updatePo", orderId=primary_po, statusId="OrderApproved")
for orders, deliveries in receiving_tables(primary_po, draft_review_id=grn):
    assert primary_po in orders and "Receive Stock" in orders
    assert grn in deliveries and "Review GRN" in deliveries and "Review delivery" not in deliveries
invoke("submit", grnId=grn)
invoke("submit", grnId=grn)
assert quantity() == before_stock
assert Decimal(invoke("reserved", orderId=primary_po)["reservedByItem"][item]) == 2
assert row("goods_receipt_note", "grn_id", grn)["status_id"] == "GrnPending"
for orders, deliveries in receiving_tables(primary_po):
    assert primary_po not in orders and grn in deliveries and "Review delivery" in deliveries and "Review GRN" not in deliveries
print("PASS draft/approval/submit creates incoming quantities without changing stock", flush=True)

invoke("details", grnId=grn, facilityId="PP_QA_B_STORE", denied=True)
invoke("details", grnId=grn, facilityId="PP_QA_A_STORE", invoiceId="PP_QA_PAY_A", denied=True)
# Use a fresh order so these checks exercise invoice validation, not the remaining-quantity guard.
control_po = invoke("createPo", vendorPartyId="PP_QA_SUPPLIER_A")["orderId"]
invoke("addPoLine", orderId=control_po, productId="PP_QA_PRODUCT_A", quantity="1", unitAmount="100")
invoice_control = invoke("create", purchaseOrderId=control_po, receiptDate="2026-01-02")["grnId"]
for invoice_id in ("PP_QA_PAY_B", "PP_QA_PAY_CANCELLED", "PP_QA_WRONG_TYPE"):
    invoke("details", grnId=invoice_control, facilityId="PP_QA_A_STORE", invoiceId=invoice_id, denied=True)
invoke("cancel", grnId=invoice_control)
invoke("line", grnId=grn, orderItemSeqId=item, plannedQuantity="1", unitAmount="1", denied=True)
invoke("submit", client=viewer, grnId=grn, denied=True)
assert invoke("get", grnId="PP_QA_GRN_B")["allowed"] is False
assert quantity() == before_stock
print("PASS location, invoice, submitted-line and viewer boundaries", flush=True)

invoke("create", purchaseOrderId=primary_po, receiptDate="2026-01-02", denied=True)
receipt = dict(orderId=primary_po, orderItemSeqId=item, grnId=grn,
               facilityId="PP_QA_A_STORE", quantityAccepted="1", grnReceivedBefore="0")
invoke("receive", **{**receipt, "quantityAccepted": "3"}, denied=True)
invoke("receive", **{**receipt, "facilityId": "PP_QA_B_STORE"}, denied=True)
invoke("receive", orderId=primary_po, orderItemSeqId=item,
       facilityId="PP_QA_A_STORE", quantityAccepted="1", denied=True)
assert quantity() == before_stock
print("PASS overallocated and invalid deliveries create no stock", flush=True)

received = invoke("receive", **receipt)
assert quantity() == before_stock + 1
assert row("goods_receipt_note", "grn_id", grn)["status_id"] == "GrnPartial"
assert Decimal(invoke("reserved", orderId=primary_po)["reservedByItem"][item]) == 1
invoke("receive", **receipt, denied=True)
assert quantity() == before_stock + 1
asset = row("asset", "asset_id", received["assetId"])
assert Decimal(asset["valuation_rate"]) == 100 and asset["acquire_cost_uom_id"] == "INR"
review_path = "/zenith/Inventory/ReceiveInventory"
review_query = "?" + urllib.parse.urlencode({"orderId": primary_po, "grnId": grn})
for shell, suffix in (("apps", ""), ("qapps", ".qvt")):
    with user[0].open(f"{BASE}/{shell}{review_path}{suffix}{review_query}", timeout=120) as response:
        review_page = response.read().decode()
    assert "Review goods" in review_page and "Confirm receiving" in review_page
    assert f"/{shell}{review_path}/confirmDelivery" in review_page
verification = form_inputs("/apps" + review_path + review_query, "confirmDelivery")
assert verification["grnId"] == grn and verification["orderId"] == primary_po
verification["reviewJson"] = json.dumps({item: {"actual":"1","before":"1"}})
post(user, "/apps" + review_path + "/confirmDelivery", verification)
post(user, "/apps" + review_path + "/confirmDelivery", verification)
assert quantity() == before_stock + 2
assert row("goods_receipt_note", "grn_id", grn)["status_id"] == "GrnReceived"
invoke("receive", **{**receipt, "grnReceivedBefore": "2"}, denied=True)
assert quantity() == before_stock + 2
assert Decimal(invoke("received", orderId=primary_po)["receivedByItem"][item]) == 2
print("PASS partial/final receipts update stock once and preserve recorded cost", flush=True)

invoke("details", grnId=grn, facilityId="PP_QA_A_STORE", invoiceId="PP_QA_GRN_BILL_INR", vendorInvoiceNumber="QA-INVOICE")
assert fingerprint() == before_billing
for orders, deliveries in receiving_tables(primary_po):
    assert primary_po not in orders and grn in deliveries
    assert "Received" in deliveries and "Review delivery" not in deliveries
assert quantity() == before_stock + 2
assert invoke("reserved", orderId=primary_po)["reservedByItem"] == {}
po = invoke("createPo", vendorPartyId="PP_QA_SUPPLIER_A")["orderId"]
invoke("addPoLine", orderId=po, productId="PP_QA_PRODUCT_A", quantity="2", unitAmount="100")
seq = query(f"SELECT ORDER_ITEM_SEQ_ID FROM ORDER_ITEM WHERE ORDER_ID='{po}'")[0]["order_item_seq_id"]
invoke("updatePo", orderId=po, statusId="OrderPlaced")
if row("order_header", "order_id", po)["status_id"] == "OrderPlaced":
    invoke("updatePo", orderId=po, statusId="OrderApproved")
partial = invoke("create", purchaseOrderId=po, receiptDate="2026-01-02")["grnId"]
invoke("details", grnId=partial, facilityId="PP_QA_A_STORE")
invoke("line", grnId=partial, orderItemSeqId=seq, plannedQuantity="2", unitAmount="100")
invoke("submit", grnId=partial)
invoke("receive", orderId=po, orderItemSeqId=seq, grnId=partial, grnReceivedBefore="0",
       facilityId="PP_QA_A_STORE", quantityAccepted="1")
partial_page = "/apps/zenith/Purchase/GoodsReceiptDetail"
cancel = form_inputs(partial_page + "?grnId=" + partial, "cancelGrn")
assert cancel["grnId"] == partial
post(user, partial_page + "/cancelGrn", cancel)
assert row("goods_receipt_note", "grn_id", partial)["status_id"] == "GrnCancelled"
assert quantity() == before_stock + 3
assert Decimal(invoke("received", orderId=po)["receivedByItem"][seq]) == 1
replacement = invoke("create", purchaseOrderId=po, receiptDate="2026-01-03")["grnId"]
assert replacement != partial
invoke("details", grnId=replacement, facilityId="PP_QA_A_STORE")
invoke("line", grnId=replacement, orderItemSeqId=seq, plannedQuantity="1", unitAmount="100")
assert not invoke("reserved", orderId=po).get("reservedByItem")
invoke("submit", grnId=replacement)
assert Decimal(invoke("reserved", orderId=po)["reservedByItem"][seq]) == 1
invoke("cancel", grnId=replacement)
assert invoke("reserved", orderId=po)["reservedByItem"] == {}
invoke("receive", orderId=po, orderItemSeqId=seq, facilityId="PP_QA_A_STORE", quantityAccepted="1")
assert quantity() == before_stock + 4
assert fingerprint() == before_billing
print("PASS cancellation releases pending quantities and direct PO receipts remain usable", flush=True)

(OUT / "preview.json").write_text(json.dumps({"grnId": grn, "draftGrnId": invoice_control,
                                            "orderId": primary_po, "item": item,
                                            "currencyUomId": invoke("get", grnId=grn)["order"]["currencyUomId"]}), encoding="utf-8")
print("PASS invoice linking and cancellation preserve stock and billing records", flush=True)
verify_draft_editor()
# The second line must use the same validation and stock service as direct serial receiving.
for shell, suffix in (("apps", ""), ("qapps", ".qvt")):
    start_stock = quantity()
    serial_po = invoke("createPo", vendorPartyId="PP_QA_SUPPLIER_A")["orderId"]
    invoke("updatePo", orderId=serial_po, statusId="OrderCompleted", denied=True)
    invoke("addPoLine", orderId=serial_po, productId="PP_QA_PRODUCT_A", quantity="1", unitAmount="7.25")
    invoke("addPoLine", orderId=serial_po, productId="PP_QA_GRN_SERIAL", quantity="3", unitAmount="33.24")
    first, tracked = [item["order_item_seq_id"] for item in query(
        f"SELECT ORDER_ITEM_SEQ_ID FROM ORDER_ITEM WHERE ORDER_ID='{serial_po}' ORDER BY ORDER_ITEM_SEQ_ID")]
    invoke("updatePo", orderId=serial_po, statusId="OrderPlaced")
    if row("order_header", "order_id", serial_po)["status_id"] == "OrderPlaced":
        invoke("updatePo", orderId=serial_po, statusId="OrderApproved")
    tracked_grn = invoke("create", purchaseOrderId=serial_po, receiptDate="2026-02-03")["grnId"]
    invoke("details", grnId=tracked_grn, facilityId="PP_QA_A_STORE")
    invoke("line", grnId=tracked_grn, orderItemSeqId=first, plannedQuantity="1", unitAmount="7.25")
    invoke("line", grnId=tracked_grn, orderItemSeqId=tracked, plannedQuantity="3", unitAmount="33.24")
    invoke("submit", grnId=tracked_grn)
    invoke("updatePo", orderId=serial_po, statusId="OrderCompleted", denied=True)
    review = f"/{shell}/zenith/Inventory/ReceiveInventory"
    path = review + suffix + "?" + urllib.parse.urlencode({"orderId": serial_po, "grnId": tracked_grn})
    with user[0].open(BASE + path, timeout=120) as response:
        assert "data-serial-numbers" in response.read().decode()
    form = form_inputs(path, "confirmDelivery")
    serial_prefix = "QA-GRN-" + shell.upper()

    def confirm_text(numbers):
        post(user, review + "/confirmDelivery", {**form, "reviewJson": json.dumps({
            first: {"actual": "1", "before": "0"},
            tracked: {"actual": "2", "before": "0", "reason": "partial", "serialNumbersText": numbers},
        })})

    for invalid in ("", serial_prefix + "-A", serial_prefix + "-A\n" + serial_prefix.lower() + "-a"):
        confirm_text(invalid)
        assert quantity() == start_stock
        assert row("goods_receipt_note", "grn_id", tracked_grn)["status_id"] == "GrnPending"
    confirm_text(serial_prefix + "-A\r\n" + serial_prefix + "-B")
    confirm_text(serial_prefix + "-A\r\n" + serial_prefix + "-B")
    assert quantity() == start_stock + 3
    assert row("goods_receipt_note", "grn_id", tracked_grn)["status_id"] == "GrnPartial"
    numbered = query(f"SELECT * FROM PRODUCT_SERIAL_NUMBER WHERE PURCHASE_ORDER_ID='{serial_po}'")
    assert {entry["serial_number"] for entry in numbered} == {serial_prefix + "-A", serial_prefix + "-B"}
    assert len({entry["asset_id"] for entry in numbered}) == 1
    assert all(entry["status_id"] == "SnInStock" and entry["facility_id"] == "PP_QA_A_STORE" for entry in numbered)
    lot = row("asset", "asset_id", numbered[0]["asset_id"])
    assert Decimal(lot["valuation_rate"]) == Decimal("33.24") and lot["acquire_cost_uom_id"] == "INR"
    invoke("cancel", grnId=tracked_grn)
    po_page = f"/{shell}/zenith/Purchase/EditPurchaseOrder"
    with user[0].open(BASE + po_page + suffix + "?orderId=" + serial_po, timeout=120) as response:
        assert "Mark completed" in response.read().decode()
    post(user, po_page + "/updateOrder", {"orderId": serial_po, "statusId": "OrderCompleted"})
    header = row("order_header", "order_id", serial_po)
    assert header["status_id"] == "OrderCompleted" and header["completed_date"]
    assert row("order_part", "order_id", serial_po)["status_id"] == "OrderCompleted"
    assert Decimal(invoke("received", orderId=serial_po)["receivedByItem"][tracked]) == 2
    assert all(serial_po not in orders for orders, _ in receiving_tables(serial_po))
    invoke("create", purchaseOrderId=serial_po, receiptDate="2026-02-04", denied=True)
    invoke("receive", orderId=serial_po, orderItemSeqId=tracked, facilityId="PP_QA_A_STORE",
           quantityAccepted="1", denied=True)
    assert quantity() == start_stock + 3
    print(f"PASS {shell} GRN serial validation, atomic stock posting and order completion after cancelling the remainder", flush=True)

direct_stock_before = quantity()
direct = invoke("receive", productId="PP_QA_PRODUCT_A", facilityId="PP_QA_A_STORE",
                quantityAccepted="1", valuationRate="7.25")
direct_asset = row("asset", "asset_id", direct["assetId"])
assert Decimal(direct_asset["acquire_cost"]) == Decimal("7.25")
assert direct_asset["acquire_cost_uom_id"] == "INR"
assert quantity() == direct_stock_before + 1
print("PASS direct receipt retains its unit cost in INR", flush=True)
print("PASS GRN regression checks completed", flush=True)
