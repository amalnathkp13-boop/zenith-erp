import groovy.json.JsonSlurper
import java.sql.Date
import java.time.LocalDate
import java.time.format.DateTimeParseException

def params = ec.web.parameters
Date requiredByDate
if (params.requiredByDate) {
    try {
        String value = params.requiredByDate.toString()
        if (!(value ==~ /[0-9]{4}-[0-9]{2}-[0-9]{2}/)) throw new IllegalArgumentException()
        LocalDate day = LocalDate.parse(value)
        if (day.year < 1) throw new IllegalArgumentException()
        requiredByDate = Date.valueOf(day)
    } catch (DateTimeParseException | IllegalArgumentException ignored) {
        ec.message.addError('Enter a valid Required by date.')
        return
    }
}
List<Map> items
List<String> vendorIds
try {
    String json = (params.itemsJson ?: '[]').toString()
    if (json.length() > 120000) throw new IllegalArgumentException()
    def parsed = new JsonSlurper().parseText(json)
    if (!(parsed instanceof List) || parsed.size() > 200 || !parsed.every { it instanceof Map }) {
        throw new IllegalArgumentException()
    }
    items = parsed
    def selected = new JsonSlurper().parseText((params.vendorsJson ?: '[]').toString().take(4000))
    if (!(selected instanceof List) || selected.size() > 25 || !selected.every { it instanceof String && it.size() <= 40 }) {
        throw new IllegalArgumentException()
    }
    vendorIds = selected.unique()
} catch (Exception ignored) {
    ec.message.addError('Check the requested items and vendors. An RFQ can contain up to 200 lines and 25 vendors.')
    return
}

def estimateNumber = { value, BigDecimal max ->
    if (value == null || value == '') return null
    String amount = value.toString()
    if (amount.length() > 30) throw new IllegalArgumentException()
    BigDecimal number = new BigDecimal(amount)
    if (number < 0G || number > max || number.stripTrailingZeros().scale() > 2) throw new IllegalArgumentException()
    return number
}
def estimates
try {
    estimates = items.collect { item ->
        def amount = estimateNumber(item.estimatedUnitAmount, 99999999.99G)
        def source = item.estimatePriceSource in ['catalog','buying'] && item.productId ? item.estimatePriceSource : 'manual'
        [estimatedUnitAmount:amount, estimatePriceSource:amount != null ? source : null,
         estimatedDiscountPercent:estimateNumber(item.estimatedDiscountPercent, 100G),
         estimatedGstRate:estimateNumber(item.estimatedGstRate, 100G)]
    }
} catch (IllegalArgumentException ignored) {
    ec.message.addError('Use valid estimated rates and percentages with up to two decimal places. Discount and GST must be between 0 and 100.')
    return
}

def call = { String service, Map fields -> ec.service.sync().name(service).parameters(fields).call() }
if (vendorIds && (call('zenith.purchase.RfqServices.get#VendorContacts', [vendorIds:vendorIds]).vendors ?: [])*.id.toSet() != vendorIds.toSet()) {
    ec.message.addError('Choose vendors from your active organization.')
    return
}

def text = { value, int limit -> (value ?: '').toString().trim().take(limit) }
def productIds = items.collect { text(it.productId, 40) }.findAll().toSet()
if (productIds) {
    def ownProductIds = ec.entity.find('mantle.product.Product').condition('ownerPartyId',rfqOrgId)
            .condition('productId','in',productIds).selectField('productId').list()*.productId.toSet()
    if (ownProductIds != productIds) {
        ec.message.addError('Choose products from your active organization.')
        return
    }
}
def fields = [description:text(params.description, 255),
    closingDate:params.closingDate ? params.closingDate + ' 00:00:00' : null,
    remarks:text(params.remarks, 4000)]
String id = params.rfqId ?: ''
def find = { String name -> ec.entity.find('zenith.erp.purchase.' + name) }
def header
def existingItems = []
def existingRecipients = []
if (id) {
    header = find('PurchaseRfq').condition([rfqId:id, organizationPartyId:rfqOrgId]).forUpdate(true).one()
    if (!header || header.organizationPartyId != rfqOrgId || header.statusId != 'RfqDraft') {
        ec.message.addError('Only drafts in your active organization can be changed.')
        return
    }
    existingRecipients = find('PurchaseRfqRecipient').condition('rfqId',id).list()
    if (existingRecipients.any { it.sentDate != null || it.attemptedDate != null } || params.stamp != header.lastUpdatedStamp?.time?.toString()) {
        ec.message.addError('This RFQ has changed or delivery has started. Reopen it before saving.')
        return
    }
    existingItems = find('PurchaseRfqItem').condition('rfqId',id).list()
    def submittedIds = items*.id.findAll()
    if (submittedIds.size() != submittedIds.toSet().size() || !(existingItems*.rfqItemSeqId).containsAll(submittedIds)) {
        ec.message.addError('The requested items changed. Reopen the RFQ and try again.')
        return
    }
    call('zenith.purchase.RfqServices.update#Rfq', fields + [rfqId:id,statusId:'RfqDraft'])
    if (ec.message.hasError()) return
    header = find('PurchaseRfq').condition([rfqId:id, organizationPartyId:rfqOrgId]).one()
    // A line or vendor change must also advance the version of the draft.
    header.set('lastUpdatedStamp',ec.user.nowTimestamp)
    for (def removed in existingItems.findAll { !(it.rfqItemSeqId in submittedIds) }) {
        call('zenith.purchase.RfqServices.delete#RfqItem', [rfqId:id,rfqItemSeqId:removed.rfqItemSeqId])
        if (ec.message.hasError()) return
    }
} else {
    if (items.any { it.id }) {
        ec.message.addError('Existing items cannot be used to create a new RFQ.')
        return
    }
    id = call('zenith.purchase.PurchaseServices.create#PurchaseRfq', fields + [organizationPartyId:rfqOrgId]).rfqId
}
if (ec.message.hasError()) return
if (!header) header = find('PurchaseRfq').condition([rfqId:id, organizationPartyId:rfqOrgId]).one()
if (params.containsKey('requiredByDate')) header.set('requiredByDate',requiredByDate)
for (String name in ['paymentTerms','freightTerms']) {
    if (params.containsKey(name)) header.set(name,text(params[name],255) ?: null)
}
for (String name in ['includeEstimateGst','reverseCharge','quoteBeforeGst']) {
    if (params.containsKey(name)) header.set(name,params[name] == 'Y' ? 'Y' : 'N')
}
if (!header.estimateCurrencyUomId && estimates.any { it.estimatedUnitAmount != null }) {
    def currency = ec.entity.find('zenith.erp.base.CompanySettings')
            .condition([organizationPartyId:rfqOrgId, settingKey:'CURRENCY_UOM_ID']).one()?.settingValue ?: 'INR'
    header.set('estimateCurrencyUomId',currency)
}
header.update()

for (int index = 0; index < items.size(); index++) {
    Map item = items[index]
    String description = text(item.description, 255)
    if (!description) {
        ec.message.addError('Enter a description for every requested item.')
        return
    }
    def result = call('zenith.purchase.RfqServices.set#RfqItem', [
        rfqId:id, rfqItemSeqId:item.id ?: null, productId:text(item.productId, 40) ?: null, description:description,
        quantity:item.quantity?.toString(), uomId:text(item.uomId, 40) ?: null,
        productTaxCode:text(item.productTaxCode, 30) ?: null,
        requiredByDate:item.requiredByDate ?: null
    ])
    if (ec.message.hasError()) return
    find('PurchaseRfqItem').condition([rfqId:id, rfqItemSeqId:item.id ?: result.rfqItemSeqId])
            .one().setAll(estimates[index]).update()
}
for (def recipient in existingRecipients.findAll { !(it.vendorPartyId in vendorIds) }) recipient.delete()
for (String vendorId in vendorIds - existingRecipients*.vendorPartyId) {
    ec.entity.makeValue('zenith.erp.purchase.PurchaseRfqRecipient').setAll([rfqId:id,vendorPartyId:vendorId]).create()
}
savedRfqId = id
