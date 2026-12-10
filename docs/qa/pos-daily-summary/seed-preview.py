"""Create explicitly synthetic Daily Summary preview data on a fresh disposable POS fixture.
Never use with an existing tenant or production runtime.
"""
import os
from urllib.parse import urlparse
import base64,json,re
from pathlib import Path
from urllib.request import Request,build_opener,HTTPCookieProcessor
from urllib.parse import urlencode
from http.cookiejar import CookieJar
BASE=os.environ.get('DAILY_QA_BASE','http://127.0.0.1:18185').rstrip('/')
assert os.environ.get('DAILY_QA_DISPOSABLE')=='true', 'Opt in to the disposable fixture'
assert urlparse(BASE).hostname in {'127.0.0.1','localhost'}, 'Loopback only'
class Actor:
 def __init__(self,user):
  self.http=build_opener(HTTPCookieProcessor(CookieJar()))
  with self.http.open(Request(BASE+'/apps/zenith/pos/PosQaAcceptance',headers={'Authorization':'Basic '+base64.b64encode((user+':moqui').encode()).decode()}),timeout=90) as r:
   body=r.read().decode();self.token=r.headers.get('moquiSessionToken') or re.search(r'name="moquiSessionToken"[^>]*value="([^"]+)"',body)[1]
 def post(self,path,params):
  with self.http.open(Request(BASE+path,data=urlencode({'moquiSessionToken':self.token,**params}).encode()),timeout=90) as r:return json.load(r)
 def invoke(self,op,**params):
  b=self.post('/apps/zenith/pos/PosQaAcceptance/invoke',{'op':op,**params});assert not b.get('errors'),b;return b['result']
 def report(self,date=None,terminal='all',shell='apps'):
  date=date or os.environ.get('DAILY_QA_DATE','2026-12-10')
  with self.http.open(BASE+'/'+shell+'/zenith/pos/DailySummary/reportData?'+urlencode({'filterDate':date,**({'terminalId':terminal} if terminal!='all' else {})}),timeout=90) as r:
   b=json.load(r);assert b.get('success'),b;return b['report']
if __name__=='__main__':
 a=Actor('pos.qa')
 with a.http.open(BASE+'/apps/zenith/pos/DailySummary/reportData',timeout=90) as response: current=json.load(response)['report']
 sample_day=current['filterDate']
 assert current['organizationName'].startswith('Disposable POS QA'), 'Synthetic fixture required'
 assert not current['records'], 'Use a fresh disposable preview; sample bills already exist'
 assert not os.environ.get('DAILY_QA_DATE') or os.environ['DAILY_QA_DATE']==sample_day, 'Checkout seeds the current business day; use the emitted date for verification'
 products=[]
 for i,(name,price) in enumerate([('Sample Paper Cups',35),('Sample Packing Bags',90),('Sample Tea Pack',130),('Sample Rice Pack',110),('Sample Lentils Pack',95),('Sample Oil Bottle',160)]):
  products.append(a.invoke('importProduct',sku='DAILY-SAMPLE-'+str(i+1),productName=name,listPrice=str(price),mrp=str(price),unit='PCS')['productId'])
 sessions=[a.invoke('open',terminalId='POS_QA_A_TERM1',openingCash='2000')['sessionId'],a.invoke('open',terminalId='POS_QA_A_TERM2',openingCash='1000')['sessionId']]
 created=[]
 for i in range(13):
  sid=sessions[i%2];tx=a.invoke('cart',sessionId=sid,reuseOpenCart='false',customerName='Sample customer '+str(i+1))['transactionId']
  for j in [i%6,(i+1)%6]:a.invoke('add',transactionId=tx,productId=products[j],quantity=str(i%3+1),taxOn='N',discountPercent='5' if i==2 else '0')
  due=a.invoke('receipt',transactionId=tx)['receipt']
  # Read the bill's saved payable amount, rather than synthesizing a UI total.
  total=due['summary']['total']
  if total is None:raise AssertionError('No payable total in receipt: '+str(list(due)))
  if i==3:a.invoke('credit',transactionId=tx,customerName='Sample credit customer',customerPhone='2025550101',upfrontAmount='20',upfrontMethod='Cash',creditDays='7')
  elif i==4:
   a.invoke('pay',transactionId=tx,paymentMethod='Cash',amount='20');a.invoke('pay',transactionId=tx,paymentMethod='UPI',amount=str(float(total)-20));a.invoke('complete',transactionId=tx)
  else:
   method=['Cash','UPI','Card'][i%3]
   a.invoke('pay',transactionId=tx,paymentMethod=method,amount=str(float(total)+(10 if method=='Cash' else 0)))
   a.invoke('complete',transactionId=tx)
  created.append(tx)
 # A real completed refund and a cancelled cart remain distinct from sales.
 ret=a.invoke('returnCreate',sessionId=sessions[0],originalTransactionId=created[0],refundMethod='Cash',items=json.dumps([{'productId':products[0],'quantity':1,'unitPrice':35}]))
 a.invoke('returnComplete',returnId=ret['returnId'])
 void=a.invoke('cart',sessionId=sessions[0],reuseOpenCart='false')['transactionId'];a.invoke('add',transactionId=void,productId=products[0],quantity='1',taxOn='N');a.invoke('void',transactionId=void)
 a.invoke('cashEntry',sessionId=sessions[0],entryType='CashIn',amount='200',reason='CeDeposit',description='Synthetic daily summary preview cash in')
 a.invoke('cashEntry',sessionId=sessions[0],entryType='CashOut',amount='100',reason='CePettyCash',description='Synthetic daily summary preview cash out')
 a.invoke('settle',transactionId='DAILY_QA_PRIOR_BILL',paymentMethod='Cash',amount='50',collectionSessionId=sessions[0],referenceNumber='SYNTHETIC-DAILY-COLLECTION')
 a.invoke('close',sessionId=sessions[1],closingCash='1220')
 for name,pid,rate,tax in [('Sample rounded receipt',products[0],'35.25','N'),('Sample taxable receipt','POS_QA_A_P18','100','Y')]:
  tx=a.invoke('cart',sessionId=sessions[0],reuseOpenCart='false',customerName=name)['transactionId']
  a.invoke('add',transactionId=tx,productId=pid,quantity='1',unitPrice=rate,taxOn=tax)
  total=a.invoke('receipt',transactionId=tx)['receipt']['summary']['total']
  a.invoke('pay',transactionId=tx,paymentMethod='Cash',amount=str(float(total)+10));a.invoke('complete',transactionId=tx);created.append(tx)
 report=a.report(sample_day)
 output=Path(os.environ.get('DAILY_QA_OUT','tmp/daily-summary'));output.mkdir(parents=True,exist_ok=True)
 (output/'samples.json').write_text(json.dumps({'date':sample_day,'products':products,'sessions':sessions,'transactions':created,'returnId':ret['returnId'],'void':void,'report':report},indent=2),encoding='utf-8')
 print(json.dumps({'date':sample_day,'sampleBills':len(created),'sessions':len(sessions),'records':len(report['records']),'summary':report['summary']}))
