import groovy.json.JsonOutput
import groovy.json.JsonSlurper
import java.net.CookieManager
import java.net.CookiePolicy

// Native adaptation of shubham-dube/GST-Verification-API, MIT. No paid API or CAPTCHA bypass.
lookupResult=[code:'UNAVAILABLE',message:'GST portal lookup is unavailable. Enter the company details manually or try the official portal.']
if (!ec.user.userId) { lookupResult=[code:'FORBIDDEN',message:'Sign in to look up company details.'];return }
def access=ec.service.sync().name('zenith.base.SecurityServices.check#ModuleWriteAccess').parameters([moduleId:'contacts']).call()
def scope=ec.service.sync().name('zenith.contacts.ContactServices.get#AuthorizedActiveOrganization').call()
String orgId=scope?.activeOrgId, userId=ec.user.userId
if (access?.canWrite != true || !orgId || orgId=='_NA_') {
    lookupResult=[code:'FORBIDDEN',message:'Company lookup requires permission to add contacts in the active organisation.'];return
}
if (System.getenv('ZENITH_GSTIN_LOOKUP_ENABLED')=='false') {
    lookupResult=[code:'DISABLED',message:'GST lookup is disabled. Enter the company details manually.'];return
}
String number=gstin?.toString()?.trim()?.toUpperCase(Locale.ROOT) ?: ''
if (number.length()!=15) { lookupResult=[code:'INVALID',message:'Enter a complete 15-character GSTIN.'];return }
def validation=ec.service.sync().name('zenith.india.GstServices.validate#Gstin').parameters([gstin:number]).call()
if (validation?.isValid != true) { lookupResult=[code:'INVALID',message:'Check the GSTIN, including its state code and check digit.'];return }
String base='https://services.gst.gov.in'
String testBase=System.getProperty('zenith.gstin.testBase')
if (System.getProperty('gstin.qa.disposable')=='true' && testBase) {
    def uri=new URI(testBase)
    if (uri.scheme=='http' && uri.host=='127.0.0.1' && uri.port>0 && !uri.userInfo && !uri.query && !uri.fragment && uri.path in ['', '/']) base=testBase.replaceAll('/$', '')
    else throw new IllegalArgumentException('GSTIN QA endpoint must be an explicit loopback port')
}
// A separate CookieManager for every human challenge prevents mixing GST portal sessions.
def request={CookieManager cookies,String path,Map payload=null,boolean readBody=true ->
    HttpURLConnection connection
    try {
        def uri=new URI(base+path)
        connection=(HttpURLConnection)uri.toURL().openConnection()
        connection.requestMethod=payload==null?'GET':'POST'
        connection.instanceFollowRedirects=false;connection.useCaches=false
        connection.connectTimeout=2500;connection.readTimeout=4000
        connection.setRequestProperty('Accept',path.endsWith('/captcha')?'image/png,image/jpeg,image/gif':'application/json,text/html')
        connection.setRequestProperty('Referer',base+'/services/searchtp')
        cookies.get(uri,[:]).each {key,values->if(values)connection.setRequestProperty(key,values.join('; '))}
        if (payload!=null) {
            connection.doOutput=true;connection.setRequestProperty('Content-Type','application/json')
            connection.outputStream.withCloseable{it.write(JsonOutput.toJson(payload).getBytes('UTF-8'))}
        }
        int status=connection.responseCode
        cookies.put(uri,connection.headerFields)
        if (status!=200) throw new IOException('GST portal unavailable')
        def bytes=new ByteArrayOutputStream()
        if (readBody) connection.inputStream.withCloseable {stream->
            byte[] buffer=new byte[4096];int size;long deadline=System.nanoTime()+4000000000L
            while ((size=stream.read(buffer))!=-1) {
                if (bytes.size()+size>65536 || System.nanoTime()>deadline) throw new IOException('Invalid portal response')
                bytes.write(buffer,0,size)
            }
        }
        [bytes:bytes.toByteArray(),contentType:connection.contentType]
    } finally {if(connection!=null)connection.disconnect()}
}
def cache=ec.cache.getCache('zenith.contacts.gstinPortal')
def state
synchronized(cache) {
    state=cache.get(orgId)
    if (!(state instanceof Map)) {state=[records:new LinkedHashMap(),challenges:new LinkedHashMap(),windowStart:System.currentTimeMillis(),calls:0];cache.put(orgId,state)}
}
long now=System.currentTimeMillis()
def challenge
// Only state reservation is locked. Portal latency must not block other tenants or cached lookups.
synchronized(state) {
    state.challenges.entrySet().removeIf{(it.value.expiresAt as long)<=now}
    state.records.entrySet().removeIf{(it.value.expiresAt as long)<=now}
    def cached=state.records[number]
    if (lookupMode=='start' && cached) {lookupResult=new LinkedHashMap(cached.result);lookupResult.cached=true;return}
    if (now-(state.windowStart as long)>=60000L) {state.windowStart=now;state.calls=0}
    if ((state.calls as int)>=20) {lookupResult=[code:'RATE_LIMIT',message:'Too many lookups. Wait a minute or enter the details manually.'];return}
    if (lookupMode!='start') {
        String id=challengeId?.toString() ?: ''
        challenge=state.challenges[id]
        if (!challenge || challenge.userId!=userId || challenge.gstin!=number) {
            lookupResult=[code:'EXPIRED',message:'This CAPTCHA expired or belongs to another lookup. Load a new image.'];return
        }
        String answer=captcha?.toString()?.trim() ?: ''
        if (!(answer==~ /[A-Za-z0-9]{4,10}/)) {lookupResult=[code:'CAPTCHA_REQUIRED',message:'Enter the CAPTCHA characters shown in the image.'];return}
        // Atomically consume before transport, including wrong answers and uncertain failures.
        state.challenges.remove(id)
    }
    state.calls=(state.calls as int)+1
}
try {
    if (lookupMode=='start') {
        def cookies=new CookieManager(null,CookiePolicy.ACCEPT_ORIGINAL_SERVER)
        request(cookies,'/services/searchtp',null,false)
        byte[] bytes=request(cookies,'/services/captcha').bytes
        String mime
        if(bytes.length>=8 && (bytes[0]&255)==137 && (bytes[1]&255)==80 && (bytes[2]&255)==78 && (bytes[3]&255)==71)mime='image/png'
        else if(bytes.length>=3 && (bytes[0]&255)==255 && (bytes[1]&255)==216 && (bytes[2]&255)==255)mime='image/jpeg'
        else if(bytes.length>=6 && new String(bytes,0,6,'US-ASCII') in ['GIF87a','GIF89a'])mime='image/gif'
        if(!mime)throw new IOException('Portal did not return a CAPTCHA image')
        String id=UUID.randomUUID().toString()
        synchronized(state) {
            def owned=state.challenges.findAll{it.value.userId==userId}.keySet() as List
            while(owned.size()>=5)state.challenges.remove(owned.remove(0))
            while(state.challenges.size()>=100)state.challenges.remove(state.challenges.keySet().iterator().next())
            state.challenges[id]=[userId:userId,gstin:number,cookies:cookies,expiresAt:System.currentTimeMillis()+120000L]
        }
        lookupResult=[code:'CAPTCHA',gstin:number,challengeId:id,image:'data:'+mime+';base64,'+bytes.encodeBase64().toString(),
                      expiresIn:120,message:'Enter the characters in the GST portal image, then choose Fill company details.']
        return
    }
    byte[] bytes=request(challenge.cookies,'/services/api/search/taxpayerDetails',[gstin:number,captcha:captcha.toString().trim()]).bytes
    def data=new JsonSlurper().parseText(new String(bytes,'UTF-8'))
    if (!(data instanceof Map))return
    if (data.error || data.errorCode || data.error_cd) {
        lookupResult=[code:'CAPTCHA_REJECTED',message:'The GST portal rejected this lookup. Load a new CAPTCHA and check the GSTIN.'];return
    }
    def clean={value,int max->
        if (!(value instanceof String))return ''
        String text=value.trim()
        text.length()<=max && !text.find(/[\u0000-\u001F\u007F]/)?text:''
    }
    if (data.gstin!=number)return
    String legal=clean(data.lgnm,500),status=clean(data.sts,60)
    if (!legal || !status)return
    now=System.currentTimeMillis()
    lookupResult=[code:'FOUND',gstin:number,legalName:legal,tradeName:clean(data.tradeNam,500),
                  gstStatus:status,active:status.equalsIgnoreCase('Active'),registrationType:clean(data.dty,80),
                  address:clean(data.pradr instanceof Map ? data.pradr.adr : '',4000),stateCode:validation.stateCode,
                  panNumber:validation.panNumber,source:'GST portal',checkedAt:java.time.Instant.ofEpochMilli(now).toString(),
                  cached:false,message:'Review the company details before saving.']
    synchronized(state) {
        state.records.entrySet().removeIf{(it.value.expiresAt as long)<=now}
        while(state.records.size()>=500)state.records.remove(state.records.keySet().iterator().next())
        state.records[number]=[expiresAt:now+86400000L,result:new LinkedHashMap(lookupResult)]
    }
} catch(Exception ignored) {
    // Keep portal cookies, challenge answers and upstream error bodies out of logs and responses.
}
