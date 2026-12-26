import groovy.json.JsonSlurper
import java.sql.Timestamp
import java.time.LocalDate

def call = { name, fields = [:] -> ec.service.sync().name(name).parameters(fields).call() }
def operations = 'zenith.purchase.OperationsServices.'
call(operations + 'assert#PurchaseWrite')
if (ec.message.hasError()) return
def org = call(operations + 'get#PurchaseOrganization').organizationPartyId
if (!org) { ec.message.addError('Select an authorized buying organization.'); return }

def date = { value -> Timestamp.from(LocalDate.parse(value).atStartOfDay(ec.user.timeZone.toZoneId()).toInstant()) }
def decimal = { value ->
    def text = value?.toString() ?: ''
    if (!(text ==~ /[0-9]{1,12}(?:\.[0-9]{1,6})?/)) throw new IllegalArgumentException()
    new BigDecimal(text)
}
def draft, orderDate, deliveryDate, lines
try {
    if (payloadJson.length() > 80000) throw new IllegalArgumentException()
    draft = new JsonSlurper().parseText(payloadJson)
    if (!(draft instanceof Map) || !(draft.requestId instanceof String) ||
        !(draft.requestId ==~ /[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}/) ||
        !(draft.vendorPartyId instanceof String) || !draft.vendorPartyId || draft.vendorPartyId.length() > 60 ||
        !(draft.orderName instanceof String) || draft.orderName.length() > 200 ||
        !(draft.lines instanceof List) || !draft.lines || draft.lines.size() > 100) throw new IllegalArgumentException()
    orderDate = date(draft.orderDate)
    deliveryDate = draft.deliveryDate ? date(draft.deliveryDate) : null
    if (deliveryDate && deliveryDate < orderDate) throw new IllegalArgumentException()
    lines = draft.lines.collect { line ->
        if (!(line instanceof Map) || !(line.productId instanceof String) || line.productId.length() > 60 ||
            !(line.description instanceof String) || line.description.length() > 255 || (!line.productId && !line.description.trim())) {
            throw new IllegalArgumentException()
        }
        def qty = decimal(line.quantity)
        if (qty <= 0G) throw new IllegalArgumentException()
        [productId:line.productId ?: null, itemDescription:line.productId ? null : line.description.trim(),
            quantity:qty, unitAmount:line.productId && line.useCatalogPrice == true ? null : decimal(line.unitAmount),
            requiredByDate:deliveryDate]
    }
} catch (Exception ignored) {
    ec.message.addError('Check the supplier, dates, quantities and prices. Add between 1 and 100 items.')
    return
}

// Serialize saves and retries for the same buying organization.
call(operations + 'lock#PurchaseOrganization', [organizationPartyId:org])
if (ec.message.hasError()) return
def submissionRef = 'PODRAFT-' + draft.requestId
def prior = ec.entity.find('mantle.order.OrderHeader').condition([externalId:submissionRef,enteredByPartyId:ec.user.userAccount?.partyId])
    .useCache(false).list().find { header ->
        ec.entity.find('mantle.order.OrderPart').condition([orderId:header.orderId,orderPartSeqId:'01',customerPartyId:org,
            vendorPartyId:draft.vendorPartyId]).useCache(false).count() == 1
    }
if (prior) { orderId = prior.orderId; return }

def ids = lines*.productId.findAll().unique()
def parentVariants = call('zenith.purchase.OrderWorkspaceServices.get#OrderWorkspaceVariants',[baseIds:ids]).variants
if (ec.message.hasError()) return
if (parentVariants) { ec.message.addError('Choose the specific variant for each product with variants.'); return }
def available = ids ? ec.entity.find('mantle.product.Product').condition('ownerPartyId',org).condition('productId','in',ids)
    .conditionDate('salesIntroductionDate','salesDiscontinuationDate',ec.user.nowTimestamp).selectField('productId').list()*.productId : []
if (available.size() != ids.size()) { ec.message.addError('One of the selected products is unavailable. Find it again before saving.'); return }

for (def line in lines) {
    if (line.unitAmount == null) {
        def quote = call(operations + 'get#PurchaseOrderLinePrice',[productId:line.productId,quantity:line.quantity])
        if (ec.message.hasError()) return
        if (quote.unitAmount == null) { ec.message.addError('Enter a unit price for every item without a buying price.'); return }
        line.unitAmount = quote.unitAmount.setScale(6, java.math.RoundingMode.HALF_UP)
    }
}
def header = call(operations + 'create#PurchaseOrder', [vendorPartyId:draft.vendorPartyId,organizationPartyId:org,
    orderName:draft.orderName.trim(),entryDate:orderDate,externalId:submissionRef])
if (ec.message.hasError() || !header.orderId) return
for (def line in lines) {
    call(operations + 'add#PurchaseOrderLine', line + [orderId:header.orderId])
    if (ec.message.hasError()) return
}
orderId = header.orderId
