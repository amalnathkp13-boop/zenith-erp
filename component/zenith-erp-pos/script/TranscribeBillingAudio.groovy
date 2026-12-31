import groovy.json.JsonOutput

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
if (!sessionId || !ec.resource.script('component://zenith-erp-base/script/GetVoiceBillingPolicy.groovy', null,
        [voiceOrganizationPartyId:organizationId]).enabled) {
    fail(403, 'Voice search is unavailable for this counter.')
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
ec.resource.script('component://zenith-erp-base/script/TranscribeVoiceAudio.groovy', null, [:])
