"""Read-only assertions against seed-preview.py's isolated, synthetic localhost data."""
import importlib.util
import json
from decimal import Decimal as D
from datetime import date as LocalDate, timedelta
from pathlib import Path
from urllib.error import HTTPError

spec = importlib.util.spec_from_file_location('daily_preview', Path(__file__).with_name('seed-preview.py'))
qa = importlib.util.module_from_spec(spec)
spec.loader.exec_module(qa)
a, foreign, cashier = qa.Actor('pos.qa'), qa.Actor('pos.b.qa'), qa.Actor('pos.cashier.qa')
checks = 0


def check(name, condition):
    global checks
    assert condition, name
    checks += 1
    print('PASS', name, flush=True)


def amount(value):
    return D(str(value))


expected = dict(gross='5430.25', discount='36', returns='35', net='5359.25', tax='18',
                total='5377', adjustment='-0.25', collected='5242', credit='185', prior='50',
                salesCount='15', returnCount='1', cancelledCount='1')
for shell in ['apps', 'qapps']:
    report = a.report(shell=shell)
    for key, value in expected.items():
        check(shell + ' independently seeded ' + key, amount(report['summary'][key]) == D(value))
    records = report['records']
    check(shell + ' completed sales, refund, collection and cancellation are distinct',
          len(records) == 18 and {r['type'] for r in records} == {'Sale', 'Return', 'Credit collection', 'Cancelled'})
    check(shell + ' tender summary nets cash change and the real refund',
          sum(amount(p['amount']) for p in report['payments']) == D('5242'))
    check(shell + ' item allocations reconcile to saved payable amounts exactly',
          all(sum(amount(i['total']) for i in r['items']) == amount(r['total']) for r in records if r['items']))
    check(shell + ' item allocations reconcile to collected cents exactly',
          all(sum(amount(i['collected']) for i in r['items']) == amount(r['paid']) for r in records if r['items']))
    check(shell + ' earlier credit collections are excluded from item sales',
          sum(amount(i['collected']) for r in records for i in r['items']) == D('5192'))
    check(shell + ' cancelled carts do not affect sales or item totals',
          all(not r['items'] and r['total'] == 0 and r['paid'] == 0 for r in records if r['type'] == 'Cancelled'))
    for terminal in ['POS_QA_A_TERM1', 'POS_QA_A_TERM2']:
        filtered = a.report(terminal=terminal, shell=shell)
        name = next(t['name'] for t in report['terminals'] if t['id'] == terminal)
        check(shell + ' terminal filter scopes every receipt and drawer ' + terminal,
              all(r['terminal'] == name for r in filtered['records']) and all(s['terminal'] == name for s in filtered['sessions']))
    closed = a.report(terminal='POS_QA_A_TERM2', shell=shell)['sessions'][0]
    check(shell + ' closed drawer preserves the actual cash variance',
          closed['state'] == 'Closed' and amount(closed['counted']) - amount(closed['expected']) == D('-5'))
    for drawer in report['sessions']:
        cutoff = str(LocalDate.fromisoformat(report['filterDate']) + timedelta(days=1)) + ' 00:00:00.000'
        canonical = a.invoke('dailyCashSummary', sessionId=drawer['id'], snapshotThruDate=cutoff)
        check(shell + ' drawer matches canonical POS cash service ' + drawer['id'],
              amount(drawer['ledgerExpected']) == amount(canonical['expectedCash']) and amount(drawer['expected']) == amount(drawer['ledgerExpected']) - amount(drawer['unledgeredRefunds']))
    legacy_payment_report = a.invoke('dailyPaymentBreakdown', fromDate=report['filterDate']+' 00:00:00.000', thruDate=report['filterDate']+' 23:59:59.999')
    check(shell + ' existing payment-report contract is preserved', amount(legacy_payment_report['totalAmount']) == D('5227'))
    cross_sale = a.report('2026-12-06', terminal='POS_QA_A_TERM1', shell=shell)
    check(shell + ' later out-of-drawer tender never becomes a legacy receipt',
          cross_sale['summary']['total'] == 40 and cross_sale['summary']['credit'] == 40 and cross_sale['summary']['collected'] == 0)
    cross_collection = a.report('2026-12-07', terminal='POS_QA_A_TERM2', shell=shell)
    check(shell + ' later collection belongs only to the receiving drawer and day',
          cross_collection['summary']['total'] == 0 and cross_collection['summary']['prior'] == 10 and cross_collection['summary']['collected'] == 10)
    own_sale = cashier.report('2026-12-01', shell=shell)
    check(shell + ' restricted cashier never receives a phantom legacy tender',
          own_sale['summary']['total'] == 25 and own_sale['summary']['credit'] == 25 and own_sale['summary']['collected'] == 0)
    check(shell + ' restricted cashier cannot read another operator collection',
          not cashier.report('2026-12-02', shell=shell)['records'])
    manager_collection = a.report('2026-12-02', terminal='POS_QA_A_TERM2', shell=shell)
    check(shell + ' manager sees the actual authorized collection', manager_collection['summary']['prior'] == 5 and manager_collection['summary']['collected'] == 5)
    for date, opening, cash, expected_cash in [('2026-12-03', 100, 10, 110), ('2026-12-04', 110, 20, 130), ('2026-12-05', 130, 0, 130)]:
        drawer = a.report(date, terminal='POS_QA_A_TERM1', shell=shell)['sessions'][0]
        check(shell + ' multi-day cash is bounded at selected-day end ' + date,
              drawer['opening'] == opening and drawer['cash'] == cash and drawer['expected'] == expected_cash)
    prior = a.report('2026-12-09', shell=shell)
    check(shell + ' later settlement never rewrites earlier-day credit totals',
          prior['summary']['total'] == 120 and prior['summary']['credit'] == 120 and prior['summary']['collected'] == 0)
    check(shell + ' empty day returns a complete zero report',
          not a.report('2026-12-08', shell=shell)['records'] and a.report('2026-12-08', shell=shell)['summary']['total'] == 0)
    other = foreign.report(shell=shell)
    own_ids = {r['transactionId'] for r in records if r.get('transactionId')}
    check(shell + ' foreign organization cannot see sample bills or terminal options',
          all(r.get('transactionId') not in own_ids for r in other['records']) and all(not t['id'].startswith('POS_QA_A') for t in other['terminals']))
    try:
        foreign.report(terminal='POS_QA_A_TERM1', shell=shell)
        denied = False
    except HTTPError as error:
        denied = error.code in [401, 403]
    check(shell + ' direct foreign terminal request is denied', denied)
    fallback = a.report('2026-02-30', shell=shell)
    check(shell + ' invalid date falls back to a single valid day', fallback['filterDate'] != '2026-02-30' and LocalDate.fromisoformat(fallback['filterDate']))

print(json.dumps({'passed': True, 'checks': checks, 'productionAccess': False}))
