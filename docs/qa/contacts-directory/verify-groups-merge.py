"""Customer Groups / Merge Contacts acceptance on the isolated localhost fixture.
Run: python docs/qa/contacts-directory/verify-groups-merge.py [http://127.0.0.1:18131] [zenith-contacts-preview-db-1]
Uses real screen transitions. Retains synthetic preview groups/contacts; never run against live data.
"""
import csv
import importlib.util
import io
import json
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from urllib.parse import urlencode
import zipfile

spec=importlib.util.spec_from_file_location('qa',Path(__file__).parents[1]/'contacts-walkin'/'verify-runtime.py')
qa=importlib.util.module_from_spec(spec);spec.loader.exec_module(qa)
ROOT='/apps/zenith/Contacts/'


def main():
    assert qa.db("select organization_name from organization where party_id='POS_QA_A'").startswith('Disposable')
    a,b=qa.Actor('pos.qa'),qa.Actor('pos.b.qa')
    # Only synthetic fixtures in the guarded disposable database; price-list selection uses actual stored lists.
    qa.db("insert into price_list(price_list_id,price_list_name,organization_party_id,is_active) values ('CONTACT_QA_A_TRADE','Synthetic Trade Price List','POS_QA_A','Y'),('CONTACT_QA_B_TRADE','Foreign Synthetic Price List','POS_QA_B','Y') on conflict (price_list_id) do nothing")
    def data(screen='CustomerGroups',actor=a,**p):
        return json.loads(actor.request(ROOT+screen+'/toolData?'+urlencode(p)))
    def apply(action,actor=a,screen='CustomerGroups',ok=True,**p):
        r=actor.post(ROOT+screen+'/apply',dict(action=action,**p))
        assert r['success']==ok,r
        return r
    def group(name,actor=a,**p):
        defaults=dict(groupName=name,groupTypeEnumId='CgtWholesale',defaultDiscountPercent='5',creditTermDays='30',creditLimitDefault='10000',paymentTerms='Net 30',description='Synthetic localhost preview group')
        defaults.update(p)
        found=next((g for g in data(actor=actor,search=name,pageSize=50)['groups'] if g['name']==name),None)
        if found:defaults['customerGroupId']=found['id']
        r=apply('saveGroup',actor=actor,**defaults)
        return r['customerGroupId']
    def person(name,role='Customer',actor=a,**p):
        found=json.loads(actor.request(ROOT+'FindContact/directoryData?'+urlencode(dict(quickSearch=name,showDisabled='true',pageSize=50))))['rows']
        found=next((c for c in found if c['name']==name and c['status']=='Active'),None)
        if found:return found['id']
        r=actor.post(ROOT+'FindContact/directoryCreate',dict(dict(contactName=name,profileType='Person',contactType=role,email='',phone='',gstin='',pan='',cin=''),**p))
        assert r['success'],r
        return r['partyId']
    def detail(gid):return data('EditCustomerGroup',customerGroupId=gid)['group']
    wholesale=group('Preview Wholesale Buyers')
    retail=group('Preview Retail Members',groupTypeEnumId='CgtRetail',defaultDiscountPercent='0',creditTermDays='0',creditLimitDefault='0',paymentTerms='Immediate')
    vip=group('Preview VIP Customers',groupTypeEnumId='CgtVip',defaultDiscountPercent='10',creditTermDays='15',creditLimitDefault='25000')
    other=group('Preview Other Partners',groupTypeEnumId='CgtOther')
    foreign=group('Foreign QA Customer Group',actor=b)
    initial=detail(wholesale)
    assert initial['name']=='Preview Wholesale Buyers' and initial['days']==30 and float(initial['discount'])==5
    assert {x['id'] for x in data()['types']} >= {'CgtRetail','CgtWholesale','CgtDistributor','CgtVip','CgtOther'}
    changed=dict(customerGroupId=wholesale,groupName=initial['name'],groupTypeEnumId='CgtDistributor',defaultDiscountPercent='7.50',creditTermDays='21',creditLimitDefault='12345.67',paymentTerms='Net 21',description='Saved backend preview',isActive='N')
    apply('saveGroup',**changed)
    g=detail(wholesale)
    assert not g['active'] and g['typeName']=='Distributor' and g['days']==21 and float(g['limit'])==12345.67
    apply('saveGroup',**dict(changed,isActive='Y',groupTypeEnumId='CgtWholesale'))
    apply('saveGroup',ok=False,**dict(changed,customerGroupId=foreign))
    for overrides in [dict(defaultDiscountPercent='101'),dict(creditLimitDefault='-1'),dict(creditTermDays='-2'),dict(creditTermDays='1.5'),dict(groupTypeEnumId='USD'),dict(priceListId='NOT_OWNED'),dict(groupName='  preview wholesale buyers  ',customerGroupId=''),dict(defaultDiscountPercent='1.001')]:
        apply('saveGroup',ok=False,**dict(changed,**overrides))
    assert detail(wholesale)['active'] and float(detail(wholesale)['discount'])==7.5
    # Save unchanged DB-scaled decimals, then clear optional fields.
    g=detail(wholesale)
    apply('saveGroup',**dict(changed,defaultDiscountPercent=str(g['discount']),creditLimitDefault=str(g['limit']),isActive='Y'))
    apply('saveGroup',**dict(changed,priceListId='CONTACT_QA_A_TRADE',isActive='Y'))
    assert detail(wholesale)['price']=='CONTACT_QA_A_TRADE' and data(price='CONTACT_QA_A_TRADE')['total']>=1
    apply('saveGroup',ok=False,**dict(changed,priceListId='CONTACT_QA_B_TRADE'))
    assert 'CONTACT_QA_B_TRADE' not in {p['id'] for p in data()['prices']}
    apply('saveGroup',**dict(changed,priceListId='',paymentTerms='',description='',isActive='Y',groupTypeEnumId='CgtWholesale'))
    assert detail(wholesale)['terms']==''
    apply('saveGroup',**dict(changed,isActive='Y',groupTypeEnumId='CgtWholesale'))
    print('PASS: real create/update/status; duplicate, numeric, enum and organization validation',flush=True)
    for i in range(1,9):group('Preview Paging Group %02d'%i,groupTypeEnumId='CgtRetail')
    first=data(search='Preview ',pageSize=10);second=data(search='Preview ',pageSize=10,page=2)
    assert first['pages']>=2 and not {g['id'] for g in first['groups']} & {g['id'] for g in second['groups']}
    assert all(g['type']=='CgtVip' for g in data(type='CgtVip')['groups'])
    assert foreign not in {g['id'] for g in data(pageSize=50)['groups']}
    assert data(search='Preview ',order='desc',pageSize=50)['groups'][0]['name']>=data(search='Preview ',order='asc',pageSize=50)['groups'][0]['name']
    for fmt in ['csv','xlsx']:
        blob=a.request(ROOT+'CustomerGroups/export',dict(format=fmt,search='Preview VIP',type='CgtVip'),binary=True)
        if fmt=='csv':
            rows=list(csv.reader(io.StringIO(blob.decode('utf-8-sig'))));assert len(rows)==2 and rows[1][0]=='Preview VIP Customers'
        else:
            with zipfile.ZipFile(io.BytesIO(blob)) as z:
                xml=''.join(z.read(n).decode() for n in z.namelist() if n.endswith('.xml'))
                assert 'Preview VIP Customers' in xml and 'Preview Wholesale Buyers' not in xml
    apply('saveColumns',columns='["type","active"]');assert data()['columns']==['type','active']
    apply('saveColumns',columns='[]');assert data()['columns']==[]
    apply('saveColumns',ok=False,columns='["ownerPartyId"]')
    apply('saveColumns',columns='["type","discount","days","limit","terms","active"]')
    print('PASS: search/filter/sort/paging; filtered CSV/XLSX; saved column preferences',flush=True)
    customer=person('Synthetic Group Member')
    supplier=person('Synthetic Supplier Only','Supplier')
    foreign_person=person('Foreign QA Group Member',actor=b)
    apply('addMember',customerGroupId=wholesale,partyId=customer)
    apply('addMember',customerGroupId=wholesale,partyId=customer)
    assert sum(m['id']==customer for m in detail(wholesale)['members'])==1
    for gid,pid in [(foreign,customer),(wholesale,foreign_person),(wholesale,supplier),(wholesale,'WALKIN_POS_QA_A')]:apply('addMember',ok=False,customerGroupId=gid,partyId=pid)
    apply('removeMember',customerGroupId=wholesale,partyId=customer)
    assert customer not in {m['id'] for m in detail(wholesale)['members']}
    assert qa.db('select disabled from party where party_id='+qa.quote(customer))!='Y'
    apply('addMember',customerGroupId=wholesale,partyId=customer)
    # No sleeps: a successful JSON acknowledgement must expose its committed write immediately.
    for _ in range(20):
        apply('removeMember',customerGroupId=wholesale,partyId=customer)
        assert customer not in {m['id'] for m in detail(wholesale)['members']}
        apply('addMember',customerGroupId=wholesale,partyId=customer)
        assert sum(m['id']==customer for m in detail(wholesale)['members'])==1
    print('PASS: member addition/deduplication/removal; 20 immediate write/reload cycles; supplier, walk-in and foreign member rejection',flush=True)
    # Unique names on repeated runs keep earlier audited merges intact.
    suffix=str(__import__('time').time_ns())[-10:]
    keep=person('Synthetic Merge Kept '+suffix,email='kept@example.com')
    used={r['contact_number'] for r in qa.rows("select contact_number from telecom_number where contact_number like '20255501%'")}
    phone=next('20255501%02d'%n for n in range(100) if '20255501%02d'%n not in used)
    duplicate=person('Synthetic Merge Duplicate '+suffix,role='Supplier',email='duplicate@example.com',phone=phone,countryCode='1')
    apply('addMember',customerGroupId=vip,partyId=keep)
    # Role is Customer+Supplier so it is eligible for member selection.
    qa.db('insert into party_role(party_id,role_type_id) values ('+qa.quote(duplicate)+",'Customer') on conflict do nothing")
    apply('addMember',customerGroupId=wholesale,partyId=duplicate)
    apply('addMember',customerGroupId=vip,partyId=duplicate)
    for pid1,pid2 in [(keep,keep),(keep,foreign_person),(keep,'WALKIN_POS_QA_A')]:apply('mergeContacts',screen='MergeContacts',ok=False,survivingPartyId=pid1,mergedPartyId=pid2)
    apply('mergeContacts',screen='MergeContacts',survivingPartyId=keep,mergedPartyId=duplicate)
    assert qa.db('select disabled from party where party_id='+qa.quote(duplicate))=='Y'
    assert keep in {m['id'] for m in detail(wholesale)['members']} and duplicate not in {m['id'] for m in detail(wholesale)['members']}
    assert sum(m['id']==keep for m in detail(vip)['members'])==1
    merge=data('MergeContacts');assert any(h['keep']==keep and h['duplicate']==duplicate for h in merge['history'])
    assert duplicate not in {c['id'] for c in merge['contacts']} and keep in {c['id'] for c in merge['contacts']}
    assert not data('MergeContacts',actor=b)['history']
    keeper=next(c for c in merge['contacts'] if c['id']==keep)
    assert keeper['email']=='kept@example.com' and keeper['phone']==phone and 'Supplier' in keeper['types'],keeper
    apply('mergeContacts',screen='MergeContacts',ok=False,survivingPartyId=keep,mergedPartyId=duplicate)
    assert qa.db('select count(*) from party_merge_history where merged_party_id='+qa.quote(duplicate))=='1'
    print('PASS: merge transfers missing details/roles/members; preserves keeper email; disables duplicate; audit and repeat guards',flush=True)
    racekeep=person('Synthetic Concurrent Kept '+suffix)
    racedup=person('Synthetic Concurrent Duplicate '+suffix)
    actors=[qa.Actor('pos.qa'),qa.Actor('pos.qa')]
    def concurrent(actor):return actor.post(ROOT+'MergeContacts/apply',dict(action='mergeContacts',survivingPartyId=racekeep,mergedPartyId=racedup))
    with ThreadPoolExecutor(max_workers=2) as pool:results=list(pool.map(concurrent,actors))
    assert sum(r['success'] for r in results)==1,results
    assert qa.db('select count(*) from party_merge_history where merged_party_id='+qa.quote(racedup))=='1'
    print('PASS: simultaneous merge attempts commit one merge and one audit record',flush=True)
    for screen in ['CustomerGroups','MergeContacts']:
        html=a.request(ROOT+screen);assert 'zenithContactTools' in html and 'contacts-tools.css?v=2' in html
    html=a.request(ROOT+'EditCustomerGroup?customerGroupId='+wholesale);assert 'zenithContactTools' in html
    print('ALL GROUP / MERGE CHECKS PASSED. Preview group:',wholesale,flush=True)


if __name__=='__main__':main()
