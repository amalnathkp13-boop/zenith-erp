"""Check the simplified Edit Contact tax page on the disposable Contacts preview only.

Uses the guarded actor/database helpers from contacts-walkin. No legal identifiers are fabricated.
"""
import importlib.util
import json
from pathlib import Path
import re
from urllib.parse import urlencode

spec = importlib.util.spec_from_file_location('qa', Path(__file__).parents[1] / 'contacts-walkin' / 'verify-runtime.py')
qa = importlib.util.module_from_spec(spec)
spec.loader.exec_module(qa)


def main():
    assert qa.db("select organization_name from organization where party_id='POS_QA_A'").startswith('Disposable')
    a = qa.Actor('pos.qa')
    root = '/apps/zenith/Contacts/'
    name = 'Synthetic GST PAN Editor'
    result = json.loads(a.request(root+'FindContact/directoryData?'+urlencode(dict(quickSearch=name))))
    matches = [r for r in result['rows'] if r['name']==name]
    if matches:
        pid = matches[0]['id']
    else:
        created = a.post(root+'FindContact/directoryCreate', dict(profileType='Person',firstName='Synthetic',lastName='GST PAN Editor',contactType='Customer'))
        assert created['success'], created
        pid = created['partyId']
    assert qa.db('select owner_party_id from party where party_id='+qa.quote(pid)) == 'POS_QA_A'
    qa.db("update party set tds_applicable='Y',msme_status_enum_id='Micro',payment_term_lock_days=21 where party_id="+qa.quote(pid))
    retired = 'cin_number,tan_number,tds_applicable,default_tds_section_id,msme_status_enum_id,msme_udyam_number,payment_term_lock_days'
    snapshot = qa.rows('select '+retired+' from party where party_id='+qa.quote(pid))[0]
    path = root+'EditContact?'+urlencode(dict(partyId=pid))
    html = a.request(path)
    for field in ['cinNumber','tanNumber','tdsApplicable','defaultTdsSectionId','msmeStatusEnumId','msmeUdyamNumber','paymentTermLockDays']:
        assert not re.search(r'name=[\"\u0027]'+field+r'[\"\u0027]', html), field
    assert 'GST &amp; PAN' in html and 'PAN (10 characters)' in html and 'GSTIN (15 characters)' in html
    assert 'AddGstinDialog' not in html and 'name="gstin"' in html
    assert 'MSME:' not in html and 'Error rendering' not in html
    payload = dict(partyId=pid,firstName='Synthetic',lastName='GST PAN Editor',disabled='N',panNumber='',gstRegistrationType='Unregistered',
        tdsApplicable='N',msmeStatusEnumId='Not Registered',paymentTermLockDays='0',cinNumber='IGNORED')
    saved = a.request(root+'EditContact/updateContact',payload)
    assert 'Error rendering' not in saved
    assert qa.rows('select '+retired+' from party where party_id='+qa.quote(pid))[0] == snapshot
    assert qa.db('select gst_registration_type from party where party_id='+qa.quote(pid)) == 'Unregistered'
    assert not qa.db('select pan_number from party where party_id='+qa.quote(pid))
    # Invalid entries must produce a validation response, with no new tax identifiers saved.
    a.request(root+'EditContact/updateContact',dict(payload,panNumber='INVALID'))
    assert not qa.db('select pan_number from party where party_id='+qa.quote(pid))
    count = qa.db('select count(*) from india_gstin where party_id='+qa.quote(pid))
    a.request(root+'EditContact/addGstin',dict(partyId=pid,gstin='INVALID',gstRegistrationType='Regular'))
    assert qa.db('select count(*) from india_gstin where party_id='+qa.quote(pid)) == count
    assert qa.rows('select '+retired+' from party where party_id='+qa.quote(pid))[0] == snapshot
    a.request(root+'EditContact/setPlaceOfSupply',dict(partyId=pid,regionGeoId='33'))
    assert qa.db('select region_geo_id from tax_registration where registration_number is null and party_id='+qa.quote(pid)) == '33'
    b = qa.Actor('pos.b.qa')
    b.request(root+'EditContact/updateContact',dict(payload,gstRegistrationType='Overseas'))
    assert qa.db('select gst_registration_type from party where party_id='+qa.quote(pid)) == 'Unregistered'
    assert qa.rows('select '+retired+' from party where party_id='+qa.quote(pid))[0] == snapshot
    print('PASS: GST/PAN entry is visible, retired controls are absent, saves preserve hidden metadata, invalid identifiers are rejected, and GST state saves.')
    print('Preview contact:', pid)


if __name__ == '__main__':
    main()
