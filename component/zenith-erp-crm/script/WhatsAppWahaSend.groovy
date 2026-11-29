// WAHA transport for the CRM sender: same contract as WhatsAppGraphSend.groovy (returns [status, messageId]).
// Sends through the business's own WAHA session (zenith.integrations.WhatsAppServices); the session is derived
// from the account's organization, never from the payload. Text and inline attachments only: templates (and the
// broadcasts built on them) are a Meta Cloud API feature and are refused with 422.
def org = account.organizationPartyId
def session = ec.service.sync().name('zenith.integrations.WhatsAppServices.get#WhatsAppSessionName')
        .parameters([organizationPartyId:org]).call().sessionName
if (!session) return [status:409]
def to = payload.to?.toString()?.replaceAll(/\D/, '')
if (!(to ==~ /[1-9][0-9]{7,14}/)) return [status:400]
def chatId = to + '@c.us'
def type = payload.type?.toString()
def path
def body
if (type == 'text') {
    def text = payload.text?.body?.toString()
    if (!text) return [status:400]
    path = '/api/sendText'
    body = [session:session, chatId:chatId, text:text]
} else if (type in ['image', 'video', 'document', 'audio'] && payload[type]?.wahaFile instanceof Map) {
    def part = payload[type]
    path = type == 'image' ? '/api/sendImage' : (type == 'video' ? '/api/sendVideo' : '/api/sendFile')
    body = [session:session, chatId:chatId, file:part.wahaFile]
    if (part.caption) body.caption = part.caption.toString()
} else {
    return [status:422]
}
def res = ec.service.sync().name('zenith.integrations.WhatsAppServices.call#WahaApi')
        .parameters([method:'POST', path:path, body:body]).call()
if (res.error) return [status:(res.statusCode ?: 0)]
def id = res.json instanceof Map ? res.json.id : null
def messageId = (id instanceof Map ? (id._serialized ?: id.id) : id)?.toString()
// WAHA accepted the message; keep an id even if its response shape changes, so it isn't sent again.
return [status:res.statusCode, messageId:(messageId ?: 'waha-' + UUID.randomUUID().toString())]
