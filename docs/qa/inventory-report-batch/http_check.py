"""Exercise real screen transitions after verify.groovy, using an existing local QA login."""
import ast
import json
import os
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

import requests
from bs4 import BeautifulSoup

base = os.environ.get('INVENTORY_BATCH_URL', 'http://127.0.0.1:18085').rstrip('/')
assert urlsplit(base).hostname in ('127.0.0.1', 'localhost', '::1'), 'Local QA runtime required'
state = json.loads(Path(os.environ['INVENTORY_BATCH_FIXTURE']).read_text())
assert state['org'] == 'POS_QA_A' and state['prefix'] == 'IBATCH_QA_'
session = requests.Session()
session.get(base + '/Login', timeout=60)
login = session.post(base + '/Login/login', data={'organizationId': state['org'],
    'username': os.environ['REVIEW_QA_USER'], 'password': os.environ['REVIEW_QA_PASSWORD']}, timeout=90)
assert login.status_code == 200 and '/Login' not in login.url, 'Local QA cookie login failed'


def request(path, data=None, expect_error=False, **params):
    response = session.request('GET' if data is None else 'POST', base + path,
                               params=params, data=data, timeout=90,
                               headers={'Accept':'application/json', 'X-Requested-With':'XMLHttpRequest'}
                               if data is not None and path.startswith('/qapps/') else {})
    response.encoding = 'utf-8'
    assert response.status_code < 500 or (expect_error and response.status_code == 500), (path, response.status_code)
    return response


def page(shell, screen, **params):
    path = f'/{shell}/zenith/Inventory/{screen}' + ('.qvt' if shell == 'qapps' else '')
    response = request(path, **params)
    assert response.status_code == 200
    return BeautifulSoup(response.text, 'html.parser')


def selected_days():
    # An AJAX error preserves submitted form input for one render. Then reload saved state.
    page('apps', 'ExpiryDashboard')
    field = page('apps', 'ExpiryDashboard').select_one('select[name="alertDays"]')
    assert field
    return field.select_one('option[selected]')['value']


for shell in ('apps', 'qapps'):
    root = f'/{shell}/zenith/Inventory/'
    for term in ('IBATCH_QA_F01', 'ibatch_qa_f01', '  IBATCH_QA_F01  '):
        options = request(root + 'DemandForecast/getProductOptions', term=term).json()
        assert options[0]['value'] == 'p:' + state['product'], (shell, term, options[:1])
        assert len(options) <= 50 and len({o['value'] for o in options}) == len(options)
        assert all(o['value'] != 'p:' + state['foreignProduct'] for o in options)
    assert request(root + 'DemandForecast/getProductOptions', term='I').json()
    assert request(root + 'DemandForecast/getProductOptions', term='p:' + state['foreignProduct']).json() == []
    assert request(root + 'DemandForecast/getProductOptions', term='%').json() == []
    assert request(root + 'DemandForecast/getProductOptions', term='g:' + state['group']).json()[0]['value'] == 'g:' + state['group']
    result = request(root + 'DemandForecast/checkProduct', checkProductName='p:' + state['product'], dfMode='group', dfSpan='month')
    assert parse_qs(urlsplit(result.url).query).get('dfSpan') == ['month']
    rendered = page(shell, 'DemandForecast', checkProductName='p:' + state['product'], dfMode='group', dfSpan='month')
    form = rendered.select_one('#CheckProductForm')
    initial = ast.literal_eval(form[':fields-initial']) if shell == 'qapps' else {
        field['name']:field.get('value') for field in form.select('input[name]')}
    assert initial['dfSpan'] == 'month' and initial['dfMode'] == 'group'
    assert 'IBATCH_QA_Z_TARGET' in rendered.get_text() and 'No sales history' in rendered.get_text()
    print('PASS', shell, 'exact SKU priority, bounded literal search, tenant isolation, group and no-history lookup, period retention', flush=True)

    settings = page('apps', 'ExpiryDashboard').select_one('#ExpiryAlertSettingsForm')
    token = settings.select_one('[name="moquiSessionToken"]')['value']
    common = {'moquiSessionToken': token, 'moquiFormName': 'ExpiryAlertSettingsForm', 'alertEnabled': 'Y', 'alertEmail': 'N'}
    for days in ('12', '7'):
        response = request(root + 'ExpiryDashboard/saveAlertSettings', data={**common, 'alertDays': days})
        assert 'Expiry alert settings saved.' in response.text and selected_days() == days
        assert page('apps', 'ExpiryDashboard').select_one(f'select[name="alertDays"] option[value="{days}"]')
    rejected = request(root + 'ExpiryDashboard/saveAlertSettings', data={**common, 'alertDays': '366'}, expect_error=True)
    saved_after_rejection = selected_days()
    assert 'Choose valid alert settings' in rejected.text and 'Expiry alert settings saved.' not in rejected.text and saved_after_rejection == '7', (shell, saved_after_rejection, 'Expiry alert settings saved.' in rejected.text)
    rejected = request(root + 'ExpiryDashboard/saveAlertSettings', data={**common, 'moquiSessionToken': 'invalid', 'alertDays': '30'}, expect_error=True)
    assert 'Expiry alert settings saved.' not in rejected.text and selected_days() == '7'
    # Moqui may reject an unsafe GET before screen actions, using its own error response.
    rejected = session.get(base + root + 'ExpiryDashboard/saveAlertSettings',
                           params={'alertDays':'30', 'alertEnabled':'Y', 'alertEmail':'N'}, timeout=30)
    assert 'Expiry alert settings saved.' not in rejected.text and selected_days() == '7'
    print('PASS', shell, 'expiry saves/reloads custom and seven-day settings; invalid, CSRF and GET writes rejected', flush=True)

    token = page('apps', 'GatePasses').select_one('[name="moquiSessionToken"]')['value']
    for status in ('GpReturned', 'GpOverdue'):
        rejected = request(root + 'GatePasses/updateGatePass', data={'moquiSessionToken': token, 'gatePassKey': state['nrgp'], 'statusId': status}, expect_error=True)
        assert 'That status change is not valid for this gate pass.' in rejected.text
    print('PASS', shell, 'forged non-returnable status updates rejected by the actual transition', flush=True)

print('PASS HTTP checks completed; email delivery was not invoked')
