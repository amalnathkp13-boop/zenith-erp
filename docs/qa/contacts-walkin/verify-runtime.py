"""Verify walk-in billing/contact separation on the disposable POS QA profile only.

Usage: python verify-runtime.py http://127.0.0.1:18131 zenith-contacts-preview-db-1
Install/initialize docs/qa/pos-runtime's guarded helper and fixture first.
This creates synthetic preview bills; never point it at a live database.
"""
import base64
import uuid
from datetime import datetime, timezone
import json
import io
import zipfile
import re
import subprocess
import sys
from http.cookiejar import CookieJar
from urllib.parse import urlencode, urlparse
from urllib.request import HTTPCookieProcessor, Request, build_opener

BASE = (sys.argv[1] if len(sys.argv) > 1 else 'http://127.0.0.1:18131').rstrip('/')
DB = sys.argv[2] if len(sys.argv) > 2 else 'zenith-contacts-preview-db-1'
assert urlparse(BASE).hostname in {'127.0.0.1', 'localhost'}, 'Disposable localhost only'
assert DB.startswith('zenith-contacts-preview-'), 'Dedicated contacts preview database only'
QA = '/apps/zenith/pos/PosQaAcceptance/'
KOT = '/apps/zenith/kot/KotBilling/'
CONTACTS = '/apps/zenith/Contacts/'


def quote(value):
    return "'" + str(value).replace("'", "''") + "'"


def db(query):
    raw = subprocess.check_output(['docker', 'exec', DB, 'psql', '-U', 'moqui', '-d', 'moqui', '-At', '-v', 'ON_ERROR_STOP=1', '-c', query], text=True)
    return raw.strip()


def rows(query):
    return json.loads(db("select coalesce(json_agg(row_to_json(q)), '[]') from (" + query + ') q'))


class Actor:
    def __init__(self, user):
        self.http = build_opener(HTTPCookieProcessor(CookieJar()))
        auth = base64.b64encode((user + ':moqui').encode()).decode()  # Public framework demo credential.
        r = self.http.open(Request(BASE + QA, headers={'Authorization': 'Basic ' + auth}), timeout=90)
        body = r.read().decode()
        token = re.search(r'name="moquiSessionToken"[^>]*value="([^"]+)"', body)
        self.token = r.headers.get('moquiSessionToken') or (token and token.group(1))
        assert self.token, body[:300]

    def request(self, path, data=None, binary=False):
        payload = urlencode({**data, 'moquiSessionToken': self.token}).encode() if data is not None else None
        with self.http.open(Request(BASE + path, data=payload), timeout=90) as r:
            content = r.read()
            return content if binary else content.decode()

    def post(self, path, data):
        return json.loads(self.request(path, data))

    def invoke(self, op, **data):
        result = self.post(QA + 'invoke', dict(op=op, **data))
        assert not result.get('errors'), result
        return result['result']


def queued_credit(actor, sid, txid, name, phone):
    snapshot=actor.post('/apps/zenith/pos/Terminal/ajaxCart',dict(action='refresh',sessionId=sid,transactionId=txid,taxOn='N'))
    terminal=rows('select terminal_id from pos_session where session_id='+quote(sid))[0]['terminal_id']
    user='POS_QA_CASHIER' if terminal=='POS_QA_A_TERM2' else 'POS_QA_MANAGER'
    sale=dict(version=2,offlineId='OFL-'+str(uuid.uuid4()),checkoutAttemptId=str(uuid.uuid4()),terminalId=terminal,
        sessionId=sid,organizationPartyId='POS_QA_A',userId=user,ts=datetime.now(timezone.utc).isoformat(),mode='RETAIL',
        taxOn='N',taxAmount=0,total=100,items=[dict(productId='POS_QA_A_P18',qty=1,price=100,mode='RETAIL')],
        paymentMethod='Credit',payments=[],change=0,sourceTransactionId=txid,sourceRevision=snapshot['sourceRevision'],
        customer=dict(name=name,phone=phone,creditDays=7))
    result=actor.post('/apps/zenith/pos/Terminal/syncOfflineTransactions',dict(terminalId=terminal,transactions=json.dumps(sale)))
    assert sale['offlineId'] in result.get('syncedIds',[]), result


def main():
    assert rows("select organization_name from organization where party_id='POS_QA_A'")[0]['organization_name'].startswith('Disposable'), 'Initialize the synthetic POS fixture first'
    a = Actor('pos.qa')
    b = Actor('pos.b.qa')
    existing = rows("select session_id from pos_session where terminal_id='POS_QA_A_TERM1' and status_id='PsOpen' and operator_party_id='POS_QA_MANAGER'")
    sid = existing[0]['session_id'] if existing else a.invoke('open', terminalId='POS_QA_A_TERM1', openingCash='0')['sessionId']
    print('Using disposable billing session', sid, flush=True)
    created = []
    for label, phone, name in [('pos-walkin','9000000811','Walk-in Customer'), ('kot-walkin','9000000812','  WALK\u2013IN Customer  '), ('named','9000000813','Synthetic Named Billing Customer'), ('named-same-phone','9000000811','Synthetic Named Same Phone')]:
        if label == 'kot-walkin':
            order = a.post(KOT + 'createKot', dict(sessionId=sid, itemsJson=json.dumps([dict(productId='POS_QA_A_P18',quantity=1)]), orderType='Take Away', taxOn='N', wantJson='Y'))
            assert order.get('success'), order
            result = a.post(KOT + 'checkoutKot', dict(sessionId=sid, kotId=order['kotId'], paymentMethod='Credit', customerName=name, customerPhone=phone, creditDays='7'))
            assert result.get('success'), result
            txid = rows('select transaction_id from kitchen_order_ticket where kot_id=' + quote(order['kotId']))[0]['transaction_id']
        else:
            txid = a.invoke('cart', sessionId=sid, reuseOpenCart='false')['transactionId']
            a.invoke('add', transactionId=txid, productId='POS_QA_A_P18', quantity='1', taxOn='N')
            queued_credit(a,sid,txid,name,phone)
        bill = rows('select status_id,customer_party_id,customer_name,customer_phone,credit_days,payable_amount from pos_transaction where transaction_id=' + quote(txid))[0]
        expected = 'POSCUST_POS_QA_A_' + phone
        assert bill['status_id']=='PtCompleted' and bill['customer_party_id']==expected and bill['customer_phone']==phone and bill['credit_days']==7 and float(bill['payable_amount'])==100, bill
        role_count = int(db('select count(*) from party_role where party_id=' + quote(expected) + " and role_type_id='Customer'"))
        phone_count = int(db('select count(*) from party_contact_mech where party_id=' + quote(expected)))
        assert (role_count, phone_count) == (1,1), (label,role_count,phone_count)
        a.invoke('sync', transactionId=txid)
        assert rows('select linked_invoice_id from pos_transaction where transaction_id=' + quote(txid))[0]['linked_invoice_id'], bill
        created.append(txid)
        print('PASS:', label, 'bill persists; directory role/phone policy verified', flush=True)

    # The accounting role remains intact; directory exclusion hides the generic billing party.
    cash = a.invoke('cart', sessionId=sid, reuseOpenCart='false')['transactionId']
    a.invoke('add', transactionId=cash, productId='POS_QA_A_P18', quantity='1', taxOn='N')
    paid = a.post('/apps/zenith/pos/Terminal/payAndComplete', dict(sessionId=sid,transactionId=cash,paymentMethod='Cash',amount='100',customerPhone='9000000814',wantJson='Y',taxOn='N'))
    assert paid.get('success'), paid
    a.invoke('sync',transactionId=cash)
    assert db('select customer_phone from pos_transaction where transaction_id='+quote(cash))=='9000000814'
    assert db("select count(*) from party_role where party_id='WALKIN_POS_QA_A' and role_type_id='Customer'")=='1'
    assert db("select count(*) from party_contact_mech where party_id='WALKIN_POS_QA_A'")=='0'
    a.invoke('assignTerminal',userId='POS_QA_CASHIER',terminalId='POS_QA_A_TERM2')
    cashier = Actor('pos.cashier.qa')
    cs = rows("select session_id from pos_session where terminal_id='POS_QA_A_TERM2' and status_id='PsOpen' and operator_party_id='POS_QA_CASHIER'")
    csid = cs[0]['session_id'] if cs else cashier.invoke('open',terminalId='POS_QA_A_TERM2',openingCash='0')['sessionId']
    ct = cashier.invoke('cart',sessionId=csid,reuseOpenCart='false')['transactionId']
    cashier.invoke('add',transactionId=ct,productId='POS_QA_A_P18',quantity='1',taxOn='N')
    queued_credit(cashier,csid,ct,'Walk In','9000000815')
    assert db("select count(*) from party_role where party_id='POSCUST_POS_QA_A_9000000815'")=='1'
    assert db("select count(*) from party_contact_mech where party_id='POSCUST_POS_QA_A_9000000815'")=='1'
    print('PASS: cash receipt phone, generic invoice sync and cashier walk-in credit',flush=True)

    # A pre-fix placeholder must disappear even when someone previously assigned Supplier as well.
    legacy = 'POSCUST_POS_QA_A_9000000810'
    db("insert into party(party_id,party_type_enum_id,owner_party_id) values(" + quote(legacy) + ",'PtyPerson','POS_QA_A') on conflict do nothing; "
       "insert into person(party_id,first_name) values(" + quote(legacy) + ",'Walk-in Customer') on conflict do nothing; "
       "insert into party_role(party_id,role_type_id) values(" + quote(legacy) + ",'Customer'),(" + quote(legacy) + ",'Supplier') on conflict do nothing;")
    # Include the pre-fix phone in the test, not merely the placeholder name.
    cm='WALKIN_QA_LEGACY_PHONE'
    db("insert into contact_mech(contact_mech_id,contact_mech_type_enum_id) values('"+cm+"','CmtTelecomNumber') on conflict do nothing; "
       "insert into telecom_number(contact_mech_id,contact_number) values('"+cm+"','9000000810') on conflict do nothing; "
       "insert into party_contact_mech(party_id,contact_mech_id,contact_mech_purpose_id,from_date) values("+quote(legacy)+",'"+cm+"','PhonePrimary','2020-01-01') on conflict do nothing;")
    hidden = [legacy, 'WALKIN_POS_QA_A', 'POSCUST_POS_QA_A_9000000812', 'POSCUST_POS_QA_A_9000000815']
    assert db("select count(*) from party where party_id like 'POSWALK_POS_QA_A_%'")=='0'
    assert len({rows('select customer_party_id from pos_transaction where transaction_id='+quote(tx))[0]['customer_party_id'] for tx in [created[0],created[3]]})==1
    for pid in hidden:
        profile=a.request(CONTACTS+'EditContact?partyId='+pid)
        assert 'Contact profile' not in profile, pid
        a.request(CONTACTS+'EditContact/updateContact',dict(partyId=pid,contactName='Changed billing identity'))
        assert not db('select party_id from person where party_id='+quote(pid)+" and first_name='Changed billing identity'"), pid
        assert not db('select party_id from organization where party_id='+quote(pid)+" and organization_name='Changed billing identity'"), pid
    for screen in ['FindContact','Customers','Vendors']:
        for path in [CONTACTS+screen+'?pageSize=50', CONTACTS+screen+'?showDisabled=Y&pageSize=50', CONTACTS+screen+'/export?format=csv']:
            body = a.request(path)
            assert all(pid not in body for pid in hidden), path
            if screen != 'Vendors':
                assert 'Synthetic Named Billing Customer' in body and 'Synthetic Named Same Phone' in body, path
        with zipfile.ZipFile(io.BytesIO(a.request(CONTACTS+screen+'/export?format=xlsx',binary=True))) as workbook:
            xml = ''.join(workbook.read(name).decode() for name in workbook.namelist() if name.endswith('.xml'))
            assert all(pid not in xml for pid in hidden), screen
            if screen != 'Vendors': assert 'Synthetic Named Billing Customer' in xml and 'Synthetic Named Same Phone' in xml, screen
        print('PASS:',screen,'list, disabled toggle, CSV and XLSX exclude walk-ins; named customers retained',flush=True)
    for screen in ['MergeContacts','ContactsDashboard']:
        body=a.request(CONTACTS+screen)
        assert all(pid not in body for pid in hidden), screen
    pos = a.post('/apps/zenith/pos/Terminal/searchCustomers', dict(sessionId=sid,term='900000081'))
    kot = a.post(KOT+'searchKotCustomers', dict(sessionId=sid,term='900000081'))
    for result in [pos,kot]:
        assert result.get('success') and all((c.get('partyId') or c['id']) not in hidden for c in result['customers']), result
        assert any((c.get('partyId') or c['id'])=='POSCUST_POS_QA_A_9000000813' for c in result['customers']), result
    cashier_search=cashier.post('/apps/zenith/pos/Terminal/searchCustomers', dict(sessionId=csid,term='900000081'))
    assert cashier_search.get('success') and all(c['partyId'] not in hidden for c in cashier_search['customers']), cashier_search
    foreign=b.request(CONTACTS+'FindContact?quickSearch=9000000813')
    assert 'Synthetic Named Billing Customer' not in foreign
    receipt=a.invoke('receipt',transactionId=created[0])
    assert '9000000811' in json.dumps(receipt), receipt
    print('PASS: POS/KOT pickers, cross-org isolation and bill receipt phone; synthetic sample bills retained for preview.')


if __name__=='__main__':
    main()
