"""Exercise Contacts on the disposable localhost POS QA profile; retain synthetic preview contacts.

Run: python docs/qa/contacts-directory/verify-runtime.py [http://127.0.0.1:18131] [zenith-contacts-preview-db-1]
Requires docs/qa/pos-runtime's initialized fixture and contacts-walkin helper.
"""
import csv
import importlib.util
import io
import json
import re
from pathlib import Path
import zipfile
from urllib.error import HTTPError
from urllib.parse import urlencode

spec = importlib.util.spec_from_file_location('walkin', Path(__file__).parents[1] / 'contacts-walkin' / 'verify-runtime.py')
qa = importlib.util.module_from_spec(spec)
spec.loader.exec_module(qa)
ROOT = '/apps/zenith/Contacts/'


def main():
    assert qa.db("select organization_name from organization where party_id='POS_QA_A'").startswith('Disposable')
    a, b = qa.Actor('pos.qa'), qa.Actor('pos.b.qa')

    def data(screen='FindContact', **filters):
        return json.loads(a.request(ROOT + screen + '/directoryData?' + urlencode(filters)))

    def create(name, entity, role, status='Active', **extra):
        existing = data(quickSearch=name, showDisabled='true')['rows']
        if existing:
            return next(r['id'] for r in existing if r['name'] == name)
        values = dict(contactName=name, profileType=entity, contactType=role,contactStatus=status, email='', phone='', gstin='', pan='', cin='')
        values.update(extra)
        result = a.post(ROOT + 'FindContact/directoryCreate', values)
        assert result['success'], result
        return result['partyId']

    company = create('Synthetic Cedar Supplies', 'Organization', 'Supplier', email='cedar@example.com')
    person = create('Synthetic Nina Rao', 'Person', 'Customer', email='nina@example.com')
    neutral = create('Synthetic Workshop Contact', 'Person', 'Contact')
    nameprobe = create('QAPreviewFirstname CaseProbe', 'Person', 'Contact')
    assert qa.db('select first_name from person where party_id=' + qa.quote(nameprobe)) == 'QAPreviewFirstname'
    assert qa.db('select last_name from person where party_id=' + qa.quote(nameprobe)) == 'CaseProbe'
    both = create('Synthetic Horizon Trading', 'Organization', 'Both')
    archived = create('Synthetic Archived Partner', 'Organization', 'Supplier', 'Disabled')
    for number in range(1, 8):
        create('Synthetic Preview Partner ' + str(number), 'Organization', 'Supplier' if number % 2 else 'Customer')
    print('PASS: person/company creation, Contact/Customer/Supplier/Both roles and disabled contacts', flush=True)
    # The screenshot's complete Add Person/Company form posts separate names and tax/contact options.
    form_people = [
        ('Synthetic Add Form Person', dict(profileType='Person', firstName='Synthetic', lastName='Add Form Person', contactType='Both', email='forms.person@example.com', countryCode='+91', phone='90000 00831', gstRegistrationType='Unregistered', tdsApplicable='Y', regionGeoId='29')),
        ('Synthetic Add Form Company', dict(profileType='Organization', organizationName='Synthetic Add Form Company', businessStructureEnumId='LLP', contactType='Supplier', email='forms.company@example.com', countryCode='1', phone='2025550188', gstRegistrationType='Unregistered', tdsApplicable='N', regionGeoId='32')),
        ('SyntheticSurnameOnly', dict(profileType='Person', firstName='', lastName='SyntheticSurnameOnly', contactType='Customer', countryCode='91'))
    ]
    form_ids = []
    for name, values in form_people:
        saved = data(quickSearch=name)['rows']
        if saved:
            pid = next(r['id'] for r in saved if r['name']==name)
        else:
            result = a.post(ROOT+'FindContact/directoryCreate', values)
            assert result['success'], result
            pid = result['partyId']
        form_ids.append(pid)
    person_fields = qa.rows('select first_name,last_name from person where party_id='+qa.quote(form_ids[0]))[0]
    assert person_fields == dict(first_name='Synthetic',last_name='Add Form Person'), person_fields
    for pid, state, tds in [(form_ids[0],'29','Y'),(form_ids[1],'32','N')]:
        party = qa.rows('select tds_applicable,gst_registration_type from party where party_id='+qa.quote(pid))[0]
        assert party == dict(tds_applicable=tds,gst_registration_type='Unregistered'), party
        assert qa.db('select region_geo_id from tax_registration where registration_number is null and party_id='+qa.quote(pid)) == state
    assert qa.db('select business_structure_enum_id from party where party_id='+qa.quote(form_ids[1])) == 'LLP'
    assert qa.db('select country_code from telecom_number t join party_contact_mech m using(contact_mech_id) where m.thru_date is null and m.party_id='+qa.quote(form_ids[1])) == '1'
    assert qa.db('select last_name from person where party_id='+qa.quote(form_ids[2])) == 'SyntheticSurnameOnly'
    for invalid in [dict(firstName='',lastName=''),dict(firstName='Walk-in',lastName='Customer'),dict(firstName='x'*61),dict(regionGeoId='INVALID'),dict(gstRegistrationType='Other'),dict(tdsApplicable='Other'),dict(businessStructureEnumId='Other')]:
        values=dict(profileType='Person',firstName='Synthetic Invalid Form',lastName='',contactType='Customer')
        values.update(invalid)
        result=a.post(ROOT+'FindContact/directoryCreate',values)
        assert not result['success'], result
    assert not qa.db("select party_id from person where first_name='Synthetic Invalid Form'")
    print('PASS: original person/company fields, separate names, country code, GST registration, TDS, state, role and business structure persist; invalid options roll back', flush=True)

    assert qa.db('select count(*) from party_role where party_id=' + qa.quote(neutral)) == '0'
    assert qa.db('select count(*) from party_role where party_id=' + qa.quote(both) + " and role_type_id in ('Customer','Supplier')") == '2'
    assert qa.db('select owner_party_id from party where party_id=' + qa.quote(company)) == 'POS_QA_A'

    allrows = data(pageSize='50')['rows']
    assert len(data()['rows']) == 10
    assert data(page=2)['page'] == 2
    assert not {r['id'] for r in data()['rows']} & {r['id'] for r in data(page=2)['rows']}
    assert data(page=999)['page'] == data()['pages']
    assert data(pageSize=999)['pageSize'] == 10
    for screen, role in [('Customers','Customer'), ('Vendors','Supplier')]:
        assert all(role in r['types'] for r in data(screen, pageSize=50)['rows'])
        assert both in {r['id'] for r in data(screen, pageSize=50)['rows']}
    for order in ['','orgDesc','nameAsc','nameDesc','firstAsc','lastAsc','idAsc']:
        rows = data(order=order, pageSize=50)['rows']
        assert len(rows) == len(allrows)
        if order in ['nameAsc','nameDesc']:
            assert [r['name'].lower() for r in rows] == sorted([r['name'].lower() for r in rows], reverse=order=='nameDesc')
    assert data(quickSearch='cedar@example.com')['rows'][0]['id'] == company
    assert data(quickSearch=company)['rows'][0]['id'] == company
    assert all(r['entity']=='Organization' for r in data(entity='Organization')['rows'])
    assert all(r['types']==['Contact'] for r in data(type='Contact')['rows'])
    assert data(email='nina@')['rows'][0]['id'] == person
    assert data(phone='9000000813')['rows'][0]['id'] == 'POSCUST_POS_QA_A_9000000813'
    assert archived not in {r['id'] for r in allrows}
    assert archived in {r['id'] for r in data(status='Disabled')['rows']}
    assert data(status='All')['filters']['showDisabled'] is True
    for key, value in [('org','Synthetic Cedar Supplies'), ('first','QAPreviewFirstname')]:
        for match in ['Contains','Equals','Starts with','Ends with']:
            args = {key:value, key+'Match':match}
            assert data(**args)['total'] == 1, args
            assert data(**{**args,key:value.lower(),key+'Case':'false'})['total'] == 0
            assert data(**{**args,key:value.lower(),key+'Case':'true'})['total'] == 1
            assert data(**{**args,key+'Not':'true'})['total'] == len(allrows)-1
    for key in ['gstin','pan','cin','email','phone','last']:
        assert data(**{key:'NO_SUCH_VALUE'})['total'] == 0
    print('PASS: all filters/match modes, ordering, page sizes, page boundaries and scoped list membership', flush=True)

    # Existing legacy roles still display as exactly one Supplier.
    qa.db('insert into party_role(party_id,role_type_id) values (' + qa.quote(company) + ",'Vendor') on conflict do nothing")
    row = data(quickSearch=company)['rows'][0]
    assert row['types'].count('Supplier') == 1
    edit = a.request(ROOT + 'EditContact?' + urlencode(dict(partyId=company)))
    assert 'cpe-role-section' in edit and 'Supplier Bills' in edit
    assert '<option value="Supplier">' not in edit
    # Role changes round-trip through the original Edit Contact endpoints.
    def role(op, value, who=a, pid=company):
        return who.request(ROOT + 'EditContact/' + op, dict(partyId=pid,roleTypeId=value))
    role('addContactRole','Customer')
    assert 'Customer' in data(quickSearch=company)['rows'][0]['types']
    role('removeContactRole','Supplier')
    assert qa.db('select count(*) from party_role where party_id=' + qa.quote(company) + " and role_type_id in ('Supplier','Vendor')") == '0'
    role('addContactRole','Supplier')
    before = qa.db('select count(*) from party_role where party_id=' + qa.quote(company))
    role('addContactRole','InternalOrganization')
    assert qa.db('select count(*) from party_role where party_id=' + qa.quote(company)) == before
    try:
        role('removeContactRole','Supplier', who=b)
    except HTTPError as e:
        assert e.code in [401,403]
    assert 'Supplier' in data(quickSearch=company)['rows'][0]['types']
    print('PASS: existing editor, canonical Supplier role, add/remove and forbidden-role/foreign-organization guards', flush=True)

    # Status writes must preserve all unrelated credit, bank and tax fields.
    qa.db('update party set credit_limit=4321,credit_days=12,bank_account_name=\'Synthetic Preview Bank\' where party_id=' + qa.quote(company))
    snapshot = qa.db('select row_to_json(p) from party p where party_id=' + qa.quote(company))
    for disabled in ['Y','N']:
        result = a.post(ROOT+'FindContact/directoryStatus', dict(partyIds=json.dumps([company,neutral]),disabled=disabled))
        assert result['success'], result
        assert qa.db('select disabled from party where party_id=' + qa.quote(company)) == disabled
    after = qa.db('select row_to_json(p) from party p where party_id=' + qa.quote(company))
    first, second = json.loads(snapshot), json.loads(after)
    for key in ['credit_limit','credit_days','bank_account_name','pan_number','cin_number']:
        assert first[key] == second[key]
    for ids in [[company,'POS_QA_B_CUST_SAME'], ['WALKIN_POS_QA_A'], ['POSWALK_POS_QA_A_9000000811']]:
        result = a.post(ROOT+'FindContact/directoryStatus',dict(partyIds=json.dumps(ids),disabled='Y'))
        assert not result['success'], result
        assert qa.db('select disabled from party where party_id=' + qa.quote(company)) == 'N'
    print('PASS: single/bulk enable-disable, preservation of credit/bank data and atomic rejection of invalid contacts', flush=True)

    # CSV escaping must neutralize formulas; XLSX already stores cells as literal inline strings.
    dangerous=a.post(ROOT+'FindContact/directoryCreate',dict(profileType='Person',contactName='=1+1',contactType='Customer'))
    assert dangerous.get('success'), dangerous
    formula_id=dangerous['partyId']
    formula_csv=a.request(ROOT+'FindContact/export',dict(format='csv',selectedIds=json.dumps([formula_id])))
    assert "'=1+1" in formula_csv, formula_csv
    formula_xlsx=a.request(ROOT+'FindContact/export',dict(format='xlsx',selectedIds=json.dumps([formula_id])),binary=True)
    with zipfile.ZipFile(io.BytesIO(formula_xlsx)) as book:
        sheet=book.read('xl/worksheets/sheet1.xml').decode()
        assert '=1+1' in sheet and '<f>' not in sheet and 'inlineStr' in sheet
    before_reserved=qa.db('select count(*) from party')
    for screen in ['FindContact','Customers','Vendors']:
        for action,params in [('createPerson',dict(firstName='Walk-in',lastName='Customer')),('createOrganization',dict(organizationName='Walk-in Customer'))]:
            a.request(ROOT+screen+'/'+action,params)
    assert qa.db('select count(*) from party')==before_reserved
    print('PASS: formula-safe exports and legacy creation routes reject reserved billing names',flush=True)

    for screen in ['FindContact','Customers','Vendors']:
        for fmt in ['csv','xlsx']:
            raw = a.request(ROOT+screen+'/export',dict(format=fmt,quickSearch='Synthetic',moquiSessionToken=a.token),binary=True)
            if fmt=='csv':
                assert len(list(csv.reader(io.StringIO(raw.decode('utf-8-sig'))))) > 1
            else:
                assert zipfile.is_zipfile(io.BytesIO(raw))
        csvtext = a.request(ROOT+screen+'/export',dict(format='csv',selectedIds=json.dumps([both,'POS_QA_B_CUST_SAME'])))
        records = list(csv.reader(io.StringIO(csvtext)))
        assert len(records)==2 and records[1][0]==both, records
        for surface in ['apps','qapps']:
            html = a.request('/'+surface+'/zenith/Contacts/'+screen)
            assert 'Error rendering' not in html and '<title>Contacts</title>' in html
            if surface=='apps': assert 'zenithContactsDirectory' in html
        foreign = json.loads(b.request(ROOT+screen+'/directoryData?showDisabled=true&pageSize=50'))
        assert not {r['id'] for r in foreign['rows']} & {company,person,neutral,both,archived}
    print('PASS: CSV/Excel and selected exports, both shells and organization isolation', flush=True)

    for values in [dict(contactName='Walk-in Customer'), dict(email='invalid-email'), dict(gstin='invalid-gstin'),dict(profileType='Invalid'),dict(contactType='InternalOrganization')]:
        payload=dict(contactName='Synthetic Invalid Preview',profileType='Person',contactType='Contact',contactStatus='Active',email='',phone='',gstin='',pan='',cin='')
        payload.update(values)
        result=a.post(ROOT+'FindContact/directoryCreate',payload)
        assert not result['success'], result
    assert not qa.db("select party_id from person where first_name='Synthetic Invalid Preview'")
    print('PASS: invalid creation rejected and rolled back; no mock/localStorage persistence', flush=True)
    dashboard = a.request(ROOT+'ContactsDashboard')
    stats = re.findall(r'class="zc-stat-value">([^<]*)', dashboard)
    assert int(stats[0]) == data()['total'], stats
    assert int(stats[2]) == data('Vendors')['total'], stats
    print('PASS: dashboard counts include neutral contacts, exclude disabled suppliers, and match the directories', flush=True)



if __name__ == '__main__':
    main()
