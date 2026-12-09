import jakarta.mail.internet.InternetAddress

def params = ec.web.parameters
def reply = { String message -> ec.web.sendJsonResponse([ok:false, message:message]) }
if (!rfqOrgId || rfqOrgId == '_NA_' || params.organizationPartyId != rfqOrgId || !params.rfqId) {
    reply('Open a saved RFQ in your active organization before sending.')
    return
}

def find = { String name -> ec.entity.find(name) }
def rfq = find('zenith.erp.purchase.PurchaseRfq').condition([rfqId:params.rfqId,organizationPartyId:rfqOrgId]).forUpdate(true).one()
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
def pending = recipients.findAll { it.sentDate == null }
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
def unitIds = items*.uomId.findAll().unique()
def units = unitIds ? find('moqui.basic.Uom').condition('uomId','in',unitIds).list()
        .collectEntries { [(it.uomId):it.abbreviation == 'ea' ? 'Each' : (it.abbreviation ?: it.description)] } : [:]
def rows = items.collect { [description:it.description ?: '', quantity:it.quantity?.stripTrailingZeros()?.toPlainString(),
    unit:units[it.uomId] ?: (it.uomId in ['ea','OTH_ea'] ? 'Each' : it.uomId ?: ''), code:it.productTaxCode ?: '',
    required:it.requiredByDate ? ec.l10n.format(it.requiredByDate,'dd MMM yyyy') : ''] }

for (def recipient in pending) {
    def vendor = contacts[recipient.vendorPartyId]
    ec.message.pushErrors()
    try {
        def mail = ec.service.sync().name('org.moqui.impl.EmailServices.send#EmailTemplate').disableAuthz().parameters([
            emailTemplateId:'PURCHASE_RFQ', toAddresses:vendor.email,
            bodyParameters:[reference:rfq.rfqNumber, organization:organization, vendor:vendor.name, replyContact:replyContact ?: '',
                closing:rfq.closingDate ? ec.l10n.format(rfq.closingDate,'dd MMM yyyy') : '',
                requiredBy:rfq.requiredByDate ? rfq.requiredByDate.toLocalDate().format(java.time.format.DateTimeFormatter.ofPattern('dd MMM yyyy', ec.user.locale)) : '',
                description:rfq.description ?: '', remarks:rfq.remarks ?: '', items:rows,
                paymentTerms:rfq.paymentTerms ?: '', freightTerms:rfq.freightTerms ?: '',
                reverseCharge:rfq.reverseCharge == 'Y', quoteBeforeGst:rfq.quoteBeforeGst == 'Y']
        ]).call()
        if (mail.messageId) recipient.set('sentDate',ec.user.nowTimestamp).update()
    } finally {
        ec.message.popErrors()
    }
}
def sent = recipients.findAll { it.sentDate != null }*.vendorPartyId
boolean complete = sent.size() == recipients.size()
if (complete) rfq.set('statusId','RfqSent').update()
String message = complete ? 'RFQ sent to the selected vendors.' : sent ?
        "RFQ sent to ${sent.size()} of ${recipients.size()} vendors. Retry to send to the remaining vendors." :
        'Email delivery failed. Check the email settings and try again.'
ec.message.clearAll()
ec.web.sendJsonResponse([ok:complete, sentIds:sent, message:message])
