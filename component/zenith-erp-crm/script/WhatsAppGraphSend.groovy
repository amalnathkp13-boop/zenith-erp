// WAHA-connected businesses send through their own number instead (no per-message fee); see WhatsAppWahaSend.groovy.
if (account?.provider == 'WAHA')
    return ec.resource.script('component://zenith-erp-crm/script/WhatsAppWahaSend.groovy', null, [account:account, payload:payload])
// The outbound Meta message transport. The endpoint is constructed from validated numeric IDs;
// customer data and access tokens are never appended to a URL or written to a log.
if (!(account.apiVersion ==~ /v[0-9]{1,2}\.[0-9]{1,2}/) || !(account.phoneNumberId ==~ /[0-9]{5,30}/))
    throw new IOException('Invalid Meta account.')
def url = new java.net.URL("https://graph.facebook.com/${account.apiVersion}/${account.phoneNumberId}/messages")
def connection = (java.net.HttpURLConnection) url.openConnection()
connection.instanceFollowRedirects = false
connection.requestMethod = 'POST'
connection.connectTimeout = 5000
connection.readTimeout = 15000
connection.doOutput = true
connection.setRequestProperty('Authorization', "Bearer ${account.accessToken}")
connection.setRequestProperty('Content-Type', 'application/json; charset=UTF-8')
try {
    connection.outputStream.withCloseable { out -> out.write(groovy.json.JsonOutput.toJson(payload).getBytes('UTF-8')) }
    def status = connection.responseCode
    if (status < 200 || status >= 300) return [status:status]
    def response = connection.inputStream.withCloseable { input ->
        byte[] data = input.readNBytes(32769)
        if (data.length > 32768) throw new IOException('Meta message response is too large.')
        new groovy.json.JsonSlurper().parseText(new String(data, 'UTF-8'))
    }
    return [status:status,messageId:response?.messages?.first()?.id?.toString()]
} finally {
    connection.disconnect()
}
