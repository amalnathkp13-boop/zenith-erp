import jakarta.mail.internet.InternetAddress

def params = ec.web.parameters
def reply = { String message -> ec.web.sendJsonResponse([ok:false, message:message]) }
if (!rfqOrgId || rfqOrgId == '_NA_' || params.organizationPartyId != rfqOrgId || !params.rfqId) {
    reply('Open a saved RFQ in your active organization before sending.')
    return
}

def find = { String name -> ec.entity.find(name) }
def rfq = find('zenith.erp.purchase.PurchaseRfq').condition([rfqId:params.rfqId,organizationPartyId:rfqOrgId]).one()
if (!rfq || rfq.organizationPartyId != rfqOrgId || rfq.statusId != 'RfqDraft') {
    reply('Only an RFQ draft from your active organization can be sent.')
    return
}
if (params.stamp != rfq.lastUpdatedStamp?.time?.toString()) {
    reply('This RFQ changed. Reopen it before sending.')
    return
}
def items = find('zenith.erp.purchase.PurchaseRfqItem').condition('rfqId',rfq.rfqId).orderBy('rfqItemSeqId').list()
def recipients = find('zenith.erp.purchase.PurchaseRfqRecipient').condition('rfqId',rfq.rfqId).orderBy('vendorPartyId').list()
if (!items || !recipients) {
    reply('Add at least one requested item and one vendor before sending.')
    return
}
def pending = recipients.findAll { it.sentDate == null && it.attemptedDate == null }
def getContacts = ec.service.sync().name('zenith.purchase.RfqServices.get#VendorContacts')
def contacts = pending ? getContacts.parameters([vendorIds:pending*.vendorPartyId]).call().vendors.collectEntries { [(it.id):it] } : [:]
def singleAddress = { String value ->
    try {
        def addresses = InternetAddress.parse(value ?: '', true)
        return addresses.length == 1 && !addresses[0].isGroup() && addresses[0].address == value && value.contains('@')
    } catch (Exception ignored) { return false }
}
if (pending.any { !singleAddress(contacts[it.vendorPartyId]?.email) }) {
    reply('Each selected vendor needs a valid email address in Contacts before you can send this RFQ.')
    return
}

def template = find('moqui.basic.email.EmailTemplate').condition('emailTemplateId','PURCHASE_RFQ').disableAuthz().one()
def server = template ? find('moqui.basic.email.EmailServer').condition('emailServerId',template.emailServerId).disableAuthz().one() : null
if (pending && !server?.smtpHost) {
    reply('Outgoing email is unavailable. Configure email before sending this RFQ.')
    return
}
def organization = find('mantle.party.Organization').condition('partyId',rfqOrgId).one()?.organizationName ?: rfqOrgId
def replyContact = find('mantle.party.contact.PartyContactMechInfo').condition('partyId',rfqOrgId)
        .condition('contactMechTypeEnumId','CmtEmailAddress').condition('contactMechPurposeId','EmailPrimary')
        .conditionDate('fromDate','thruDate',ec.user.nowTimestamp).orderBy('-fromDate').list()
        .findResult { singleAddress(it.infoString) ? it.infoString : null }
if (pending && !replyContact) {
    reply('Add a valid primary email to your organization before sending RFQs. Vendor replies will go to that address.')
    return
}
def failures=[]
for (def recipient in pending) {
    ec.message.pushErrors()
    try {
        def claim=ec.service.sync().name('zenith.purchase.RfqServices.claim#RfqDelivery').parameters([
            rfqId:rfq.rfqId,vendorPartyId:recipient.vendorPartyId,stamp:params.stamp,replyContact:replyContact]).call()
        if (claim.claimed && !ec.message.hasError()) ec.service.sync().name('zenith.purchase.RfqServices.send#RfqDelivery')
            .parameters([rfqId:rfq.rfqId,vendorPartyId:recipient.vendorPartyId,replyContact:replyContact]).call()
    } catch (Exception failure) {
        ec.logger.error('RFQ recipient delivery did not complete; retained its committed attempt.',failure)
    } finally {
        if (ec.message.hasError()) failures.add(ec.message.errorsString)
        ec.message.popErrors()
    }
}
recipients=find('zenith.erp.purchase.PurchaseRfqRecipient').condition('rfqId',rfq.rfqId).list()
def sent=recipients.findAll { it.sentDate != null }*.vendorPartyId
boolean complete=sent.size()==recipients.size()
if (complete) ec.service.sync().name('zenith.purchase.RfqServices.finish#RfqDelivery').parameter('rfqId',rfq.rfqId).call()
String message=complete ? 'RFQ sent to the selected vendors.' : failures ? failures.unique().join(' ') :
    'Delivery is incomplete. Check outgoing mail for attempted recipients before retrying; sent recipients will not be sent twice.'
ec.message.clearErrors()
ec.web.sendJsonResponse([ok:complete,sentIds:sent,attemptedIds:recipients.findAll { it.attemptedDate != null }*.vendorPartyId,message:message])
