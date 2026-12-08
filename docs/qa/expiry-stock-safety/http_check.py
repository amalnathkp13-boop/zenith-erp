import ast
from datetime import date, timedelta
import json
import os
from pathlib import Path
from urllib.parse import parse_qs, urlsplit
from uuid import uuid4

import requests
from bs4 import BeautifulSoup

base='http://127.0.0.1:18085'
file=Path(os.environ['EXPIRY_SAFETY_FIXTURE'])
state=json.loads(file.read_text())
assert state['org']=='POS_QA_A' and state['prefix']=='EXPSAFE_QA_'
selected_date=(date.fromisoformat(state['dateBase'])+timedelta(days=1)).isoformat()
s=requests.Session()
s.get(base+'/Login',timeout=90)
r=s.post(base+'/Login/login',data={'organizationId':state['org'],'username':os.environ['REVIEW_QA_USER'],'password':os.environ['REVIEW_QA_PASSWORD']},timeout=90)
assert '/Login' not in r.url

def page(shell,screen,**params):
    r=s.get(base+f'/{shell}/zenith/Inventory/{screen}'+('.qvt' if shell=='qapps' else ''),params=params,timeout=90)
    assert r.status_code==200
    return BeautifulSoup(r.content,'html.parser')

def fields(form):
    assert form,'Expected real screen form'
    if form.has_attr(':fields-initial'):
        class Constants(ast.NodeTransformer):
            def visit_Name(self,node):
                assert node.id in ('null','true','false'), 'Unexpected form expression'
                return ast.Constant({'null':None,'true':True,'false':False}[node.id])
        return ast.literal_eval(Constants().visit(ast.parse(form[':fields-initial'],mode='eval')))
    return {e['name']:e.get('value','') for e in form.select('input[name]')}

def token():
    return page('apps','StockAdjustments').select_one('[name="moquiSessionToken"]')['value']

def post(shell,screen,transition,values):
    r=s.post(base+f'/{shell}/zenith/Inventory/{screen}/{transition}',data={'moquiSessionToken':token(),**values},timeout=90,
             headers={'Accept':'application/json','X-Requested-With':'XMLHttpRequest'} if shell=='qapps' else {})
    r.encoding='utf8'
    return r

def create():
    r=post('apps','StockAdjustments','createAdjustment',{'newFacilityId':state['facilityId'],'newAdjustmentType':'PhysicalCount','newRemarks':state['prefix']+'HTTP verified count'})
    id=parse_qs(urlsplit(r.url).query)['stockAdjustmentId'][0]
    state['adjustments'].append(id);file.write_text(json.dumps(state,indent=2))
    return id

def count_fields(shell,id):
    f=fields(page(shell,'EditStockAdjustment',stockAdjustmentId=id).select_one('#AddItemForm'))
    assert 'countStockSnapshot' in f,'Both renderers must submit loaded stock versions'
    return f

for shell in ('apps','qapps'):
    report=page(shell,'ExpiryDashboard',searchText=state['prefix'],withinDays='all',daysBucket='all')
    edit=fields(report.select_one('#EditExpiryForm_'+state['dateAsset']))
    edit.update(assetId=state['dateAsset'],expiryDate=selected_date,quantity='5',unitValue='10',batchNumber=state['prefix']+'DATE',adjustReason='PhysicalCount')
    r=post(shell,'ExpiryDashboard','updateExpiryStock',edit)
    assert r.status_code==200 and 'Expiry lot updated' in r.text
    after=page(shell,'ExpiryDashboard',searchText=state['prefix']+'DATE',withinDays='all',daysBucket='all')
    saved_edit=fields(after.select_one('#EditExpiryForm_'+state['dateAsset']))
    assert str(saved_edit['expiryDate']).startswith(selected_date) and float(saved_edit['quantity'])==5
    print('PASS',shell,'unique edit form saves exact date and survives a fresh read',flush=True)
    request_id=str(uuid4());state['requests'].append('EXPIRY_RECEIPT_'+state['org']+'_'+request_id);file.write_text(json.dumps(state,indent=2))
    r=post(shell,'ExpiryDashboard','createExpiryStock',{'productId':state['product'],'facilityId':state['facilityId'],'quantity':'5','unitValue':'10','batchNumber':state['prefix']+'HTTP_PAST','expiryDate':(date.today()-timedelta(days=2)).isoformat(),'receiptRequestId':request_id})
    assert 'New stock cannot have a past expiry date' in r.text and 'Expiring stock added.' not in r.text
    print('PASS',shell,'actual receipt transition rejects past dates without a success banner',flush=True)
    first,second=create(),create()
    f1,f2=count_fields(shell,first),count_fields(shell,second)
    snapshot=json.loads(f1['countStockSnapshot'])
    old=int(snapshot[state['product']][state['countAsset']].split(':')[1])
    actual=104 if old==103 else 103
    f1.update(stockAdjustmentId=first,productId=state['product'],assetId=state['countAsset'],actualQuantity=str(actual),countedSerialNumbers='',remarks=state['prefix']+'HTTP count')
    r=post(shell,'EditStockAdjustment','addItem',f1)
    assert r.status_code==200 and 'Stock changed since' not in r.text
    r=post(shell,'EditStockAdjustment','approveAdjustment',{'stockAdjustmentId':first,'shortageReasonCode':'CountDiscrepancy'})
    assert r.status_code==200 and 'Counts approved' in r.text
    r=post(shell,'EditStockAdjustment','applyAdjustment',{'stockAdjustmentId':first})
    assert r.status_code==200 and 'Stock adjustment applied' in r.text
    saved=count_fields(shell,second)['countStockSnapshot']
    assert json.loads(saved)[state['product']][state['countAsset']].endswith(f':{actual}:{actual}')
    f2.update(stockAdjustmentId=second,productId=state['product'],assetId=state['countAsset'],actualQuantity=str(old),countedSerialNumbers='',remarks=state['prefix']+'stale HTTP count')
    r=post(shell,'EditStockAdjustment','addItem',f2)
    assert 'Stock changed since you opened this count page' in r.text
    # Consume the rejected form's retained input, then inspect freshly loaded stock versions.
    count_fields(shell,second)
    assert count_fields(shell,second)['countStockSnapshot']==saved
    print('PASS',shell,'loaded version accepted; stale page rejected after another count applies',flush=True)

print('PASS native and Quasar real screen transitions verified; fixture IDs captured for exact cleanup')
