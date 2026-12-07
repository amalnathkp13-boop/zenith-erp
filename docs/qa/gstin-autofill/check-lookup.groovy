import com.sun.net.httpserver.HttpServer
import groovy.json.JsonOutput
import groovy.json.JsonSlurper
import java.util.concurrent.ConcurrentHashMap
assert System.getProperty('gstin.qa.disposable')=='true'
def script=new File(args ? args[0] : 'component/zenith-erp-contacts/script/GstinLookup.groovy')
def number='33AAACC1206D1ZN' // Public documentation example. All responses below are synthetic QA data.
def image='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jY1sAAAAASUVORK5CYII='.decodeBase64()
def requests=0,code=200,response,session=0
def hold=false,entered=new java.util.concurrent.CountDownLatch(1),release=new java.util.concurrent.CountDownLatch(1),lookupCookies=[]
response=[gstin:number,lgnm:'QA GST COMPANY',tradeNam:'QA GST STORE',sts:'Active',dty:'Regular',pradr:[adr:'QA registered address']]
def server=HttpServer.create(new InetSocketAddress('127.0.0.1',0),0)
server.createContext('/services/') { ex ->
 requests++
 byte[] bytes
 if(ex.requestURI.path=='/services/searchtp') {if(hold){entered.countDown();release.await(3,java.util.concurrent.TimeUnit.SECONDS)};session++;ex.responseHeaders.add('Set-Cookie','GSTSESSION=qa'+session+'; Path=/; HttpOnly');bytes='<html>QA portal</html>'.bytes}
 else if(ex.requestURI.path=='/services/captcha') {assert ex.requestHeaders.getFirst('Cookie')?.contains('GSTSESSION=qa');ex.responseHeaders.set('Content-Type','image/png');bytes=image}
 else {
  lookupCookies.add(ex.requestHeaders.getFirst('Cookie'));assert ex.requestURI.path=='/services/api/search/taxpayerDetails'
  assert ex.requestHeaders.getFirst('Cookie')?.contains('GSTSESSION=qa')
  def input=new JsonSlurper().parseText(ex.requestBody.getText('UTF-8'));assert input.gstin==number
  def result=input.captcha=='ABC123' ? response : [error:[message:'QA wrong CAPTCHA']]
  bytes=(result instanceof String ? result : JsonOutput.toJson(result)).getBytes('UTF-8')
 }
 ex.sendResponseHeaders(code,bytes.length);ex.responseBody.withCloseable{it.write(bytes)}
}
server.start();System.setProperty('zenith.gstin.testBase','http://127.0.0.1:'+server.address.port)
def cache=new ConcurrentHashMap(),org='QA_ORG',user='QA_USER',allowed=true,valid=true
// Deliberately mock only authorization/format boundaries; execute the actual network/cookie/cache script.
def ec=[user:[userId:user],cache:[getCache:{String n->cache}],service:[sync:{->
 def name,call=[:];call.name={String n->name=n;call};call.parameters={Map p->call};call.call={->
  if(name.endsWith('get#AuthorizedActiveOrganization'))return [activeOrgId:org]
  if(name.endsWith('check#ModuleWriteAccess'))return [canWrite:allowed]
  if(name.endsWith('validate#Gstin'))return [isValid:valid,stateCode:'33',panNumber:'AAACC1206D']
  assert false:name
 };call
}]]
def run={String mode='start',Map input=[:] ->
 ec.user.userId=user;def binding=new Binding([ec:ec,gstin:number,lookupMode:mode,challengeId:null,captcha:null]+input)
 new GroovyShell(this.class.classLoader,binding).evaluate(script);binding.getVariable('lookupResult')
}
def count=0,check={String label,Closure test->test();count++;println 'PASS '+label}
def start={->def r=run();assert r.code=='CAPTCHA':r;r.challengeId}
try {
 check('anonymous, view-only and missing membership deny before portal access') {
  user=null;assert run().code=='FORBIDDEN';user='QA_USER';allowed=false;assert run().code=='FORBIDDEN';allowed=true
  org=null;assert run().code=='FORBIDDEN';org='QA_ORG';assert requests==0
 }
 check('invalid GSTIN never opens a portal session') {valid=false;assert run().code=='INVALID';valid=true;assert requests==0}
 check('start returns a real-format CAPTCHA image and opaque challenge, without cookies') {
  def result=run();assert result.code=='CAPTCHA' && result.image.startsWith('data:image/png;base64,') && result.challengeId
  assert !result.toString().contains('GSTSESSION') && requests==2
 }
 check('challenge is bound to the requesting user and organization') {
  cache.clear();def id=start();def before=requests
  user='QA_OTHER';assert run('verify',[challengeId:id,captcha:'ABC123']).code=='EXPIRED';user='QA_USER'
  org='QA_OTHER';assert run('verify',[challengeId:id,captcha:'ABC123']).code=='EXPIRED';org='QA_ORG';assert requests==before
  assert run('verify',[challengeId:id,captcha:'ABC123']).code=='FOUND'
 }
 check('successful human CAPTCHA verification normalizes details and caches within the org') {
  cache.clear();def id=start();def result=run('verify',[challengeId:id,captcha:'ABC123'])
  assert result.code=='FOUND' && result.gstin==number && result.legalName=='QA GST COMPANY' && result.active
  assert result.panNumber=='AAACC1206D' && result.address=='QA registered address' && result.checkedAt && result.source=='GST portal'
  def before=requests;assert run().cached && requests==before
  org='QA_OTHER';assert run().code=='CAPTCHA';org='QA_ORG'
 }
 check('expired challenge and changed GSTIN cannot be used') {
  cache.clear();def id=start();cache.get('QA_ORG').challenges[id].expiresAt=0L
  assert run('verify',[challengeId:id,captcha:'ABC123']).code=='EXPIRED'
  id=start();assert run('verify',[gstin:'27AAACC1206D1ZN',challengeId:id,captcha:'ABC123']).code=='EXPIRED'
 }
 check('wrong CAPTCHA consumes its challenge and does not cache a success') {
  cache.clear();def id=start();assert run('verify',[challengeId:id,captcha:'WRONG1']).code=='CAPTCHA_REJECTED'
  assert run('verify',[challengeId:id,captcha:'ABC123']).code=='EXPIRED';assert run().code=='CAPTCHA'
 }
 check('inactive registration is shown without automatic application') {
  cache.clear();def id=start();response.sts='Cancelled';def result=run('verify',[challengeId:id,captcha:'ABC123'])
  assert result.code=='FOUND' && !result.active;response.sts='Active'
 }
 check('portal errors, redirects and broken JSON never expose raw errors') {
  [503,302].each {status->cache.clear();code=status;assert run().code=='UNAVAILABLE'};code=200
  cache.clear();def id=start();def old=response;response='not JSON';assert run('verify',[challengeId:id,captcha:'ABC123']).code=='UNAVAILABLE';response=old
 }
 check('identity mismatch and oversized response cannot become verified company data') {
  cache.clear();def id=start();response.gstin='MISMATCH';assert run('verify',[challengeId:id,captcha:'ABC123']).code=='UNAVAILABLE';response.gstin=number
  cache.clear();id=start();def old=response;response='X'*70000;assert run('verify',[challengeId:id,captcha:'ABC123']).code=='UNAVAILABLE';response=old
 }
 check('challenge and rate limits bound repeated refreshes') {
  cache.clear();8.times{start()};assert cache.get('QA_ORG').challenges.size()<=5
  cache.get('QA_ORG').calls=20;def before=requests;assert run().code=='RATE_LIMIT' && requests==before
 }
 check('expired cached registrations require a new human CAPTCHA') {
  cache.clear();def id=start();run('verify',[challengeId:id,captcha:'ABC123']);cache.get('QA_ORG').records[number].expiresAt=0L
  assert run().code=='CAPTCHA'
 }
 check('two outstanding challenges retain different exact portal cookies') {
  cache.clear();def first=start(),second=start()
  def one=cache.get('QA_ORG').challenges[first].cookies.cookieStore.cookies[0].value
  def two=cache.get('QA_ORG').challenges[second].cookies.cookieStore.cookies[0].value
  assert one!=two;lookupCookies.clear()
  assert run('verify',[challengeId:first,captcha:'ABC123']).code=='FOUND'
  assert lookupCookies.last().contains('GSTSESSION='+one) && !lookupCookies.last().contains('GSTSESSION='+two)
  assert run('verify',[challengeId:second,captcha:'ABC123']).code=='FOUND'
  assert lookupCookies.last().contains('GSTSESSION='+two) && !lookupCookies.last().contains('GSTSESSION='+one)
 }
 check('slow portal request never blocks another organization cached lookup') {
  cache.clear();org='QA_SLOW';hold=true
  def slow=Thread.start{run()};assert entered.await(2,java.util.concurrent.TimeUnit.SECONDS)
  cache.put('QA_FAST',[records:[(number):[expiresAt:System.currentTimeMillis()+100000,result:[code:'FOUND',gstin:number]]],challenges:[:],windowStart:System.currentTimeMillis(),calls:0])
  org='QA_FAST';def result;def fast=Thread.start{result=run()};fast.join(1500);def independent=!fast.alive
  release.countDown();slow.join(5000);fast.join(5000);hold=false;org='QA_ORG'
  assert independent:'A slow portal request blocked another organization cache hit'
  assert result.code=='FOUND' && result.cached
 }
 println "Free GST portal regression passed ${count} cases"
}finally{server.stop(0);System.clearProperty('zenith.gstin.testBase')}
