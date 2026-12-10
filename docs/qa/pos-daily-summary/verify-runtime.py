"""Read-only assertions against seed-preview.py's isolated, synthetic localhost data."""
import importlib.util
import json
from decimal import Decimal as D
from pathlib import Path
from urllib.error import HTTPError

spec = importlib.util.spec_from_file_location('daily_preview', Path(__file__).with_name('seed-preview.py'))
qa = importlib.util.module_from_spec(spec)
spec.loader.exec_module(qa)
a, foreign = qa.Actor('pos.qa'), qa.Actor('pos.b.qa')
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
    prior = a.report('2026-12-09', shell=shell)
    check(shell + ' later settlement never rewrites earlier-day credit totals',
          prior['summary']['total'] == 120 and prior['summary']['credit'] == 120 and prior['summary']['collected'] == 0)
    check(shell + ' empty day returns a complete zero report',
          not a.report('2026-12-08', shell=shell)['records'] and a.report('2026-12-08', shell=shell)['summary']['total'] == 0)
    other = foreign.report(shell=shell)
    check(shell + ' foreign organization cannot see sample bills or terminal options',
          not other['records'] and all(not t['id'].startswith('POS_QA_A') for t in other['terminals']))
    try:
        foreign.report(terminal='POS_QA_A_TERM1', shell=shell)
        denied = False
    except HTTPError as error:
        denied = error.code in [401, 403]
    check(shell + ' direct foreign terminal request is denied', denied)
    try:
        a.report('2026-02-30', shell=shell)
        denied = False
    except HTTPError as error:
        denied = error.code == 400
    check(shell + ' invalid date cannot broaden the report', denied)

print(json.dumps({'passed': True, 'checks': checks, 'productionAccess': False}))
