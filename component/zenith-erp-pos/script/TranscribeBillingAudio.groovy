import groovy.json.JsonOutput
import groovy.json.JsonSlurper
import java.nio.charset.StandardCharsets

// Both billing screens authorize the counter in their parent screen before this transition.
def web = ec.web
web.response.setHeader('Cache-Control', 'no-store')
def fail = { int status, String message ->
    web.response.setStatus(status)
    web.response.setContentType('application/json;charset=UTF-8')
    web.response.writer.write(JsonOutput.toJson([success:false, error:message]))
}
if (!ec.user.userId || web.request.method != 'POST' ||
        !web.parameters.moquiSessionToken || web.parameters.moquiSessionToken != web.sessionToken) {
    fail(403, 'Reload billing and try again.')
    return
}
def organizationId = posOrganizationPartyId
def sessionId = web.parameters.sessionId?.toString()
def port = System.getenv('ZENITH_VOICE_BILLING_PORT')?.trim() ?: '18081'
if (!sessionId || !ec.resource.script('component://zenith-erp-base/script/GetVoiceBillingPolicy.groovy', null,
        [voiceOrganizationPartyId:organizationId]).enabled) {
    fail(403, 'Voice search is unavailable for this counter.')
    return
}
if (!port.isInteger() || !(port.toInteger() in 1..65535)) {
    fail(503, 'Voice search is unavailable. Type or scan the product instead.')
    return
}
def session = ec.entity.find('zenith.erp.pos.PosSession')
    .condition([sessionId:sessionId, organizationPartyId:organizationId, statusId:'PsOpen']).one()
if (!session || (posTerminalRestricted && !(session.terminalId in (posAllowedTerminalIds ?: [])))) {
    fail(403, 'Voice search requires an open billing session.')
    return
}
if (voiceKot) {
    def billing = ec.service.sync().name('zenith.pos.KotServices.get#BillingSession')
        .parameter('sessionId', sessionId).call()
    if (!billing?.session || billing.sessionClosed || ec.message.hasError()) {
        ec.message.clearErrors()
        fail(403, 'Voice search requires an open KOT billing session.')
        return
    }
}
def encoded = web.parameters.voiceAudio
if (!(encoded instanceof String) || encoded.length() > 853392) {
    fail(400, 'Record up to 20 seconds of speech.')
    return
}
byte[] audio
try { audio = Base64.decoder.decode(encoded) }
catch (IllegalArgumentException ignored) {
    fail(400, 'Could not read the recording. Try recording again.')
    return
}
if (audio.length < 44 || audio.length > 640044 ||
        new String(audio, 0, 4, StandardCharsets.US_ASCII) != 'RIFF' ||
        new String(audio, 8, 4, StandardCharsets.US_ASCII) != 'WAVE') {
    fail(400, 'Could not read the recording. Try recording again.')
    return
}

HttpURLConnection connection = null
try {
    connection = (HttpURLConnection) new URI("http://127.0.0.1:${port}/transcribe").toURL()
        .openConnection(Proxy.NO_PROXY)
    connection.instanceFollowRedirects = false
    connection.connectTimeout = 1500
    connection.readTimeout = 25000
    connection.requestMethod = 'POST'
    connection.doOutput = true
    connection.setRequestProperty('Content-Type', 'audio/wav')
    connection.setFixedLengthStreamingMode(audio.length)
    connection.outputStream.withCloseable { it.write(audio) }
    if (connection.responseCode != 200) throw new IOException('Voice worker unavailable')
    def bytes = connection.inputStream.withCloseable { it.readNBytes(4097) }
    if (bytes.length > 4096) throw new IOException('Voice worker response too large')
    def transcript = new JsonSlurper().parseText(new String(bytes, StandardCharsets.UTF_8))?.text
    if (!(transcript instanceof String)) throw new IOException('Missing transcript')
    web.sendJsonResponse([success:true, text:transcript.trim().take(900)])
} catch (Exception ignored) {
    fail(503, 'Voice search is unavailable. Type or scan the product instead.')
} finally {
    connection?.disconnect()
}
