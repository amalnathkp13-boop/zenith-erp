// The claim was committed before SMTP. A crash can never make this recipient eligible for blind resend.
def rfq=ec.entity.find('zenith.erp.purchase.PurchaseRfq').condition('rfqId',rfqId).forUpdate(true).one()
def recipient=ec.entity.find('zenith.erp.purchase.PurchaseRfqRecipient').condition([rfqId:rfqId,vendorPartyId:vendorPartyId]).forUpdate(true).one()
sent=false
if (!rfq || !recipient?.attemptedDate || recipient.sentDate) return
def access=ec.service.sync().name('zenith.purchase.RfqServices.assert#RfqAccess').parameter('rfqId',rfqId).call()
if (!access.allowed) { ec.message.addError('RFQ not found for your account.'); return }
def find={ String entity -> ec.entity.find(entity) }
def rfqOrgId=rfq.organizationPartyId
def items=find('zenith.erp.purchase.PurchaseRfqItem').condition('rfqId',rfqId).orderBy('rfqItemSeqId').list()
def vendor=ec.service.sync().name('zenith.purchase.RfqServices.get#VendorContacts').parameter('vendorIds',[vendorPartyId]).call()?.vendors?.find()
if (!vendor?.email) { ec.message.addError('Vendor email is unavailable.'); return }
def organization=find('mantle.party.Organization').condition('partyId',rfqOrgId).one()?.organizationName ?: rfqOrgId
def template=find('moqui.basic.email.EmailTemplate').condition('emailTemplateId','PURCHASE_RFQ').disableAuthz().one()
// Reply-To is a template field in the existing mail service. Keep it organization-specific.
def orgTemplateId='RFQ_'+java.security.MessageDigest.getInstance('SHA-256').digest(rfqOrgId.getBytes('UTF-8')).encodeHex().toString().take(24)
def values=template.getMap().findAll { key,value -> key!='lastUpdatedStamp' }
values.emailTemplateId=orgTemplateId
values.replyToAddresses=replyContact
ec.service.sync().name('store#moqui.basic.email.EmailTemplate').disableAuthz().parameters(values).call()
def unitIds = items*.uomId.findAll().unique()
def units = unitIds ? find('moqui.basic.Uom').condition('uomId','in',unitIds).list()
        .collectEntries { [(it.uomId):it.abbreviation == 'ea' ? 'Each' : (it.abbreviation ?: it.description)] } : [:]
def rows = items.collect { [description:it.description ?: '', quantity:it.quantity?.stripTrailingZeros()?.toPlainString(),
    unit:units[it.uomId] ?: (it.uomId in ['ea','OTH_ea'] ? 'Each' : it.uomId ?: ''), code:it.productTaxCode ?: '',
    required:it.requiredByDate ? ec.l10n.format(it.requiredByDate,'dd MMM yyyy') : ''] }

        def mail = ec.service.sync().name('org.moqui.impl.EmailServices.send#EmailTemplate').disableAuthz().parameters([
            emailTemplateId:orgTemplateId, toAddresses:vendor.email,
            bodyParameters:[reference:rfq.rfqNumber, organization:organization, vendor:vendor.name, replyContact:replyContact ?: '',
                closing:rfq.closingDate ? ec.l10n.format(rfq.closingDate,'dd MMM yyyy') : '',
                requiredBy:rfq.requiredByDate ? rfq.requiredByDate.toLocalDate().format(java.time.format.DateTimeFormatter.ofPattern('dd MMM yyyy', ec.user.locale)) : '',
                description:rfq.description ?: '', remarks:rfq.remarks ?: '', items:rows,
                paymentTerms:rfq.paymentTerms ?: '', freightTerms:rfq.freightTerms ?: '',
                reverseCharge:rfq.reverseCharge == 'Y', quoteBeforeGst:rfq.quoteBeforeGst == 'Y']
        ]).call()
        if (mail.messageId) { recipient.set('sentDate',ec.user.nowTimestamp).update(); sent=true }
