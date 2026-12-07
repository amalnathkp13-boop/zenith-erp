import com.sun.net.httpserver.HttpServer
import groovy.json.JsonOutput
import java.util.concurrent.ConcurrentHashMap

// Run only against the loopback mock below. No production services or credentials.
assert System.getProperty('gstin.qa.disposable') == 'true'
def script = new File(args ? args[0] : 'component/zenith-erp-contacts/script/GstinLookup.groovy')
assert script.isFile(): 'GSTIN lookup implementation missing'
def calls=0, responseCode=200, body, server=HttpServer.create(new InetSocketAddress('127.0.0.1',0),0)
def gstin='33AAACC1206D1ZN' // Public provider example identifier. Company fields are synthetic and served only by the loopback mock.
def record={ [success:true,gstin:gstin,data:[gstin:gstin,legal_name:'QA GST COMPANY',trade_name:'QA GST STORE',status:'Active',taxpayer_type:'Regular',address:'QA registered address']] }
body=record()
server.createContext('/v1/gstin/') { exchange ->
 calls++
 assert exchange.requestHeaders.getFirst('x-api-key') == 'qa-not-a-real-key'
 byte[] bytes=(body instanceof String ? body : JsonOutput.toJson(body)).getBytes('UTF-8')
 exchange.sendResponseHeaders(responseCode,bytes.length)
 exchange.responseBody.withCloseable { it.write(bytes) }
}
server.start()
System.setProperty('zenith.gstin.testBase','http://127.0.0.1:'+server.address.port)
def store=new ConcurrentHashMap(), allowed=true, org='QA_GSTIN', valid=true
def ec=[user:[userId:'qa-user'],cache:[getCache:{String name -> store}],service:[sync:{ ->
 def serviceName
 def call=[:]
 call.name={String n -> serviceName=n; call}
 call.parameters={Map p -> call}
 call.call={ ->
  if(serviceName.endsWith('get#AuthorizedActiveOrganization'))return [activeOrgId:org]
  if(serviceName.endsWith('check#ModuleWriteAccess'))return [canWrite:allowed]
  if(serviceName.endsWith('validate#Gstin'))return [isValid:valid,stateCode:'33',panNumber:'AAACC1206D',errorMessage:'Invalid GSTIN']
  assert false:serviceName
 }
 call
}]]
def run={String number=gstin ->
 def binding=new Binding([ec:ec,gstin:number])
 new GroovyShell(this.class.classLoader,binding).evaluate(script)
 binding.getVariable('lookupResult')
}
def count=0
def check={String name,Closure test -> test();count++;println 'PASS '+name }
try {
 check('anonymous, view-only and foreign org fail before transport') {
  ec.user.userId=null;assert run().code=='FORBIDDEN';ec.user.userId='qa-user'
  allowed=false;assert run().code=='FORBIDDEN';allowed=true
  org=null;assert run().code=='FORBIDDEN';org='QA_OTHER';assert run().code=='NOT_CONFIGURED';org='QA_GSTIN'
  assert calls==0
 }
 check('invalid input never calls provider') { valid=false;assert run().code=='INVALID';valid=true;assert calls==0 }
 check('successful normalized lookup exposes only approved fields') {
  def result=run('  '+gstin.toLowerCase()+'  ')
  assert result.code=='FOUND' && result.gstin==gstin && result.legalName=='QA GST COMPANY'
  assert result.active && result.panNumber=='AAACC1206D' && result.address=='QA registered address'
  assert result.checkedAt && result.source=='gstinapi.in' && !result.cached && !result.containsKey('rawResponse')
  assert calls==1
 }
 check('repeated lookup uses cache; foreign org cannot read it') {
  assert run().cached && calls==1
  org='QA_OTHER';assert run().code=='NOT_CONFIGURED';org='QA_GSTIN';assert calls==1
 }
 check('expired cache is refetched') {
  def state=store.get('QA_GSTIN');state.records[gstin].expiresAt=0L
  assert !run().cached && calls==2
 }
 check('inactive taxpayer displayed but not eligible for automatic application') {
  store.clear();body=record();body.data.status='Cancelled'
  def result=run();assert result.code=='FOUND' && !result.active && result.gstStatus=='Cancelled'
 }
 check('provider HTTP failures do not claim invalid GSTIN or leak provider errors') {
  [401:'CONFIG_ERROR',402:'NO_CREDITS',404:'NOT_FOUND',429:'RATE_LIMIT',500:'UNAVAILABLE',302:'UNAVAILABLE'].each {code,expected ->
   store.clear();responseCode=code;body=[error:'sensitive upstream text',api_key:'do-not-expose']
   def result=run();assert result.code==expected && !result.toString().contains('sensitive') && !result.toString().contains('do-not-expose')
  }
  responseCode=200
 }
 check('invalid JSON, missing legal name and identity mismatch are rejected') {
  ['not json',[success:true,gstin:'mismatch',data:[legal_name:'WRONG']], [success:true,gstin:gstin,data:[status:'Active']]].each {value ->
   store.clear();body=value;assert run().code=='UNAVAILABLE'
  }
 }
 check('oversized response is rejected') { store.clear();body='x'*70000;assert run().code=='UNAVAILABLE' }
 check('cache misses are rate limited; successful cache remains usable') {
  store.clear();body=record();assert run().code=='FOUND'
  def state=store.get('QA_GSTIN');state.calls=20
  assert run().cached
  state.records.clear();def before=calls;assert run().code=='RATE_LIMIT';assert calls==before
 }
 check('cache has a finite maximum and does not return stale results after removal') {
  store.clear();body=record();run();def state=store.get('QA_GSTIN')
  500.times {state.records['QA'+it]=[expiresAt:System.currentTimeMillis()+100000,result:[:]]}
  state.records.remove(gstin);run();assert state.records.size()<=500
 }
 println "GSTIN lookup regression passed ${count} cases"
} finally { server.stop(0);System.clearProperty('zenith.gstin.testBase') }
