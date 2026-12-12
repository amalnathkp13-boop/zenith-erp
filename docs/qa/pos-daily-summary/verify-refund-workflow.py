"""Create one synthetic refund/closed-drawer case through the disposable POS workflow."""
import importlib.util
import json
from decimal import Decimal as D
from pathlib import Path

spec = importlib.util.spec_from_file_location('daily_preview', Path(__file__).with_name('seed-preview.py'))
qa = importlib.util.module_from_spec(spec)
spec.loader.exec_module(qa)
a = qa.Actor('pos.b.qa')
with a.http.open(qa.BASE + '/apps/zenith/pos/DailySummary/reportData', timeout=90) as response:
    report = json.load(response)['report']
assert report['organizationName'].startswith('Disposable POS QA')
day = report['filterDate']
sale = next((r for r in report['records'] if r['customer'] == 'Synthetic canonical cash return' and r['type'] == 'Sale'), None)
if sale is None:
    session = a.invoke('open', terminalId='POS_QA_B_TERM1', openingCash='100')['sessionId']
    bill = a.invoke('cart', sessionId=session, reuseOpenCart='false', customerName='Synthetic canonical cash return')['transactionId']
    a.invoke('add', transactionId=bill, productId='POS_QA_B_P18', quantity='1', unitPrice='10', taxOn='N')
    a.invoke('pay', transactionId=bill, paymentMethod='Cash', amount='10')
    a.invoke('complete', transactionId=bill)
    returned = a.invoke('returnCreate', sessionId=session, originalTransactionId=bill, refundMethod='Cash',
                        items=json.dumps([dict(productId='POS_QA_B_P18', quantity='0.2', unitPrice='10')]))
    a.invoke('returnComplete', returnId=returned['returnId'])
    a.invoke('close', sessionId=session, closingCash='108')
else:
    session, bill = sale['sessionId'], sale['transactionId']

canonical = a.invoke('dailyCashSummary', sessionId=session)
assert D(str(canonical['expectedCash'])) == D('110')
for shell in ['apps', 'qapps']:
    report = a.report(day, terminal='POS_QA_B_TERM1', shell=shell)
    drawer = next(s for s in report['sessions'] if s['id'] == session)
    assert drawer['ledgerExpected'] == 110 and drawer['unledgeredRefunds'] == 2 and drawer['expected'] == 108 and drawer['counted'] == 108
    assert drawer['counted'] - drawer['expected'] == 0
    records = [r for r in report['records'] if r['transactionId'] == bill]
    assert sum(D(str(r['total'])) for r in records) == D('8')
    assert sum(D(str(r['paid'])) for r in records) == D('8')
    assert sum(D(str(i['sold'])) - D(str(i['returned'])) for r in records for i in r['items']) == D('0.8')
    print('PASS', shell, 'real cash refund, preserved ledger and adjusted closing variance, net collection and net quantity')

Path('tmp/daily-summary/canonical-refund-case.json').write_text(json.dumps(dict(date=day, session=session, bill=bill)), encoding='utf-8')
report = a.report(day)
zero = next((r for r in report['records'] if r['customer'] == 'Synthetic zero-total report' and r['type'] == 'Sale'), None)
if zero is None:
    zero_session = a.invoke('open', terminalId='POS_QA_B_TERM1', openingCash='0')['sessionId']
    zero_bill = a.invoke('cart', sessionId=zero_session, reuseOpenCart='false', customerName='Synthetic zero-total report')['transactionId']
    a.invoke('add', transactionId=zero_bill, productId='POS_QA_B_P18', quantity='1', unitPrice='10', discountPercent='100', taxOn='N')
    a.invoke('approveFree', transactionId=zero_bill, reason='Synthetic zero-total report')
    a.invoke('complete', transactionId=zero_bill)
    a.invoke('close', sessionId=zero_session, closingCash='0')
for shell in ['apps', 'qapps']:
    zero = next(r for r in a.report(day, shell=shell)['records'] if r['customer'] == 'Synthetic zero-total report' and r['type'] == 'Sale')
    assert zero['total'] == 0 and zero['paid'] == 0
    assert len(zero['items']) == 1 and zero['items'][0]['total'] == 0 and zero['items'][0]['collected'] == 0
    print('PASS', shell, 'approved zero-total sale allocates safely without a tender')
    own = qa.Actor('pos.qa').report(day, shell=shell)
    own_ids = {r['transactionId'] for r in own['records'] if r.get('transactionId')}
    assert all(r.get('transactionId') not in own_ids for r in a.report(day, shell=shell)['records'])
    print('PASS', shell, 'positive reports from both organizations stay isolated')
print(json.dumps(dict(passed=True, date=day, productionAccess=False)))
