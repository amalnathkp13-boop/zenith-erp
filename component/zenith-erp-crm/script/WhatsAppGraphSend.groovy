// The only outbound Meta transport. The endpoint is constructed from validated numeric IDs;
// customer data and access tokens are never appended to a URL or written to a log.
def url = new java.net.URL("https://graph.facebook.com/${account.apiVersion}/${account.phoneNumberId}/messages")
def connection = (java.net.HttpURLConnection) url.openConnection()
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
    def response = new groovy.json.JsonSlurper().parseText(connection.inputStream.getText('UTF-8'))
    return [status:status,messageId:response?.messages?.first()?.id?.toString()]
} finally {
    connection.disconnect()
}
