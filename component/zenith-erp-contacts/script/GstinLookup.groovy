import groovy.json.JsonSlurper

// Adapted from gstinapi/gst-verification-api's MIT Java example. See docs/infra/gstin-autofill.md.
// All provider calls are optional and read-only. Never use the legacy global verification table.
lookupResult = [code:'UNAVAILABLE', message:'Company lookup is unavailable. You can enter the details manually.']
if (!ec.user.userId) { lookupResult=[code:'FORBIDDEN',message:'Sign in to look up company details.']; return }
def access = ec.service.sync().name('zenith.base.SecurityServices.check#ModuleWriteAccess')
        .parameters([moduleId:'contacts']).call()
def scope = ec.service.sync().name('zenith.contacts.ContactServices.get#AuthorizedActiveOrganization').call()
String orgId = scope?.activeOrgId
if (access?.canWrite != true || !orgId || orgId == '_NA_') {
    lookupResult=[code:'FORBIDDEN',message:'Company lookup requires permission to add contacts in the active organisation.']; return
}
String configuredOrg = System.getenv('ZENITH_GSTINAPI_ORG')?.trim()
String apiKey = System.getenv('ZENITH_GSTINAPI_KEY')?.trim()
if (!apiKey || !configuredOrg || configuredOrg != orgId) {
    lookupResult=[code:'NOT_CONFIGURED',message:'GST lookup is not enabled for this organisation. Enter the company details manually.']; return
}
String number = gstin?.toString()?.trim()?.toUpperCase(Locale.ROOT) ?: ''
if (number.length() != 15) { lookupResult=[code:'INVALID',message:'Enter a complete 15-character GSTIN.']; return }
def validation = ec.service.sync().name('zenith.india.GstServices.validate#Gstin').parameters([gstin:number]).call()
if (validation?.isValid != true) {
    lookupResult=[code:'INVALID',message:'Check the GSTIN, including its state code and check digit.']; return
}

String base = 'https://www.gstinapi.in'
// A JVM launch switch is required for the local mock. Requests and environment URLs cannot redirect keys.
String testBase = System.getProperty('zenith.gstin.testBase')
if (System.getProperty('gstin.qa.disposable') == 'true' && testBase) {
    def testUri = new URI(testBase)
    if (testUri.scheme == 'http' && testUri.host == '127.0.0.1' && testUri.port > 0 &&
            !testUri.userInfo && !testUri.query && !testUri.fragment && testUri.path in ['', '/']) base=testBase.replaceAll('/$', '')
    else throw new IllegalArgumentException('GSTIN QA endpoint must be an explicit loopback port')
}

def cache = ec.cache.getCache('zenith.contacts.gstinLookup')
// One lock per JVM collapses simultaneous identical requests. Only this optional lookup waits on it.
synchronized (cache) {
    long now=System.currentTimeMillis()
    def state=cache.get(orgId)
    if (!(state instanceof Map)) { state=[records:new LinkedHashMap(),windowStart:now,calls:0]; cache.put(orgId,state) }
    def cached=state.records[number]
    if (cached && (cached.expiresAt as long) > now) {
        lookupResult=new LinkedHashMap(cached.result);lookupResult.cached=true;return
    }
    state.records.remove(number)
    if (now-(state.windowStart as long) >= 60000L) { state.windowStart=now;state.calls=0 }
    if ((state.calls as int) >= 20) {
        lookupResult=[code:'RATE_LIMIT',message:'Too many company lookups. Wait a minute or enter the details manually.'];return
    }
    state.calls=(state.calls as int)+1
    HttpURLConnection connection
    try {
        connection=(HttpURLConnection)new URL(base+'/v1/gstin/'+number).openConnection()
        connection.requestMethod='GET'
        connection.instanceFollowRedirects=false
        connection.connectTimeout=2500
        connection.readTimeout=4000
        connection.setRequestProperty('Accept','application/json')
        connection.setRequestProperty('x-api-key',apiKey)
        int status=connection.responseCode
        if (status != 200) {
            def errors=[401:['CONFIG_ERROR','GST lookup needs administrator attention. Enter the details manually.'],
                        403:['CONFIG_ERROR','GST lookup needs administrator attention. Enter the details manually.'],
                        402:['NO_CREDITS','GST lookup credits are unavailable. Enter the details manually.'],
                        404:['NOT_FOUND','No registration was found. Check the GSTIN or enter the details manually.'],
                        429:['RATE_LIMIT','GST lookup is busy. Try later or enter the details manually.']]
            def error=errors[status]
            if (error) lookupResult=[code:error[0],message:error[1]]
            return
        }
        // Bound size and elapsed reading time, including servers trickling a response.
        def output=new ByteArrayOutputStream()
        connection.inputStream.withCloseable { stream ->
            byte[] buffer=new byte[4096]
            int size
            long deadline=System.nanoTime()+4000000000L
            while ((size=stream.read(buffer)) != -1) {
                if (output.size()+size > 65536 || System.nanoTime() > deadline) throw new IOException('Invalid lookup response')
                output.write(buffer,0,size)
            }
        }
        def response=new JsonSlurper().parseText(output.toString('UTF-8'))
        def data=response instanceof Map ? response.data : null
        // Never trust a successful HTTP code alone, or apply a response for a different GSTIN.
        if (!(data instanceof Map) || response.success != true || response.gstin != number ||
                (data.gstin && data.gstin != number)) return
        def clean={ value, int max ->
            if (!(value instanceof String)) return ''
            String text=value.trim()
            if (text.length() > max || text.find(/[\u0000-\u001F\u007F]/)) return ''
            text
        }
        String legal=clean(data.legal_name,500), trade=clean(data.trade_name,500)
        String statusText=clean(data.status,60)
        if (!legal || !statusText) return
        lookupResult=[code:'FOUND',gstin:number,legalName:legal,tradeName:trade,
                      gstStatus:statusText,active:statusText.equalsIgnoreCase('Active'),
                      registrationType:clean(data.taxpayer_type,80),address:clean(data.address,4000),
                      stateCode:validation.stateCode,panNumber:validation.panNumber,
                      source:'gstinapi.in',checkedAt:java.time.Instant.ofEpochMilli(now).toString(),cached:false,
                      message:'Review the company details before saving.']
        state.records.entrySet().removeIf { (it.value.expiresAt as long) <= now }
        while (state.records.size() >= 500) state.records.remove(state.records.keySet().iterator().next())
        state.records[number]=[expiresAt:now+86400000L,result:new LinkedHashMap(lookupResult)]
    } catch (Exception ignored) {
        // No key, URL, raw response or provider exception text reaches logs or the browser.
    } finally { if (connection != null) connection.disconnect() }
}
