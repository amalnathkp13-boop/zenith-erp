import groovy.json.JsonSlurper
import java.sql.Timestamp
import java.time.LocalDate
import java.time.LocalDateTime

if (ec.message.hasError()) return

def call = { String name, Map fields -> ec.service.sync().name(name).parameters(fields).call() }
def find = { String entity -> ec.entity.find(entity) }
def reject = { String message -> ec.message.addError(message) }

Map draft
try {
    if (workspaceJson.length() > 240000) throw new IllegalArgumentException()
    draft = (Map) new JsonSlurper().parseText(workspaceJson)
    if (!(draft.lines instanceof List) || draft.lines.size() > 200 ||
            !draft.lines.every { it instanceof Map } || !(draft.details instanceof Map)) throw new IllegalArgumentException()
} catch (Exception ignored) {
    reject('The document has invalid fields or more than 200 lines.')
    return
}

def header = find('mantle.order.OrderHeader').condition('orderId', orderId).one()
def parts = find('mantle.order.OrderPart').condition('orderId', orderId).list()
if (parts.size() != 1 || !header || !(header.documentType in [null, 'QUOTATION', 'SALES_ORDER'])) {
    reject('This document cannot be edited from the sales workspace.')
    return
}
def part = parts.first()
boolean quotation = header.documentType == 'QUOTATION' || (!header.documentType && header.statusId == 'OrderProposed')
if (!quotation && header.originatingQuoteNumber) {
    reject('This sales order is a snapshot of its converted quotation.')
    return
}
if (draft.kind != (quotation ? 'quote' : 'order')) {
    reject('This document has changed type. Reopen it from the register.')
    return
}
if (existingDocument && draft.stamp != header.lastUpdatedStamp?.time?.toString()) {
    reject('This document changed since it was opened. Reopen it and apply your changes again.')
    return
}
def details = draft.details
def text = { value, int length -> (value ?: '').toString().trim().take(length) }
Map attributes = [
    notes: text(details.notes, 4000),
    terms: text(details.terms, 4000),
    walkInName: text(details.walkInName, 150),
    phone: text(details.phone, 50),
    email: text(details.email, 150),
    address: text(details.address, 500),
    gstin: text(details.gstin, 30),
    customerState: text(details.customerState, 10),
    customerStateIsSupply: details.customerStateIsSupply == true,
    gstOff: quotation && details.gstOff == true
]
Map partFields = [orderId:orderId, orderPartSeqId:part.orderPartSeqId]
try {
    if (quotation) {
        def validFrom = details.validFrom ? LocalDate.parse(details.validFrom.toString()) : null
        def validUntil = details.validUntil ? LocalDate.parse(details.validUntil.toString()) : null
        if (validFrom && validUntil && validUntil < validFrom) throw new IllegalArgumentException()
        partFields.validFromDate = validFrom ? Timestamp.valueOf(validFrom.atStartOfDay()) : null
        partFields.validThruDate = validUntil ? Timestamp.valueOf(validUntil.atTime(23, 59, 59)) : null
    }
    partFields.shipBeforeDate = details.requiredBy ? Timestamp.valueOf(LocalDateTime.parse(details.requiredBy.toString())) : null
} catch (Exception ignored) {
    reject('Check the dates. Valid until must be on or after Valid from.')
    return
}

def existing = find('mantle.order.OrderItem').condition('orderId', orderId)
        .condition('orderPartSeqId', part.orderPartSeqId).condition('itemTypeEnumId', 'ItemProduct')
        .condition('parentItemSeqId', null).list().collectEntries { [(it.orderItemSeqId):it] }
def submittedIds = draft.lines.collect { it.id }.findAll { it }
if (submittedIds.size() != submittedIds.toSet().size() || !existing.keySet().containsAll(submittedIds)) {
    reject('The document lines changed. Reopen it before saving.')
    return
}

def removed = existing.keySet() - submittedIds
if (removed && find('mantle.product.issuance.AssetIssuance').condition('orderId', orderId)
        .condition('orderItemSeqId', 'in', removed).count()) {
    reject('A line with shipped quantity cannot be removed.')
    return
}
// Older clients used customerState only as a reference; never promote that value silently.
def selectedSupplyState=attributes.customerStateIsSupply ? attributes.customerState : null
def supply=call('zenith.sales.SalesLineServices.get#OrderSupplyStates',
        [orderId:orderId,orderPartSeqId:part.orderPartSeqId,customerState:selectedSupplyState])
if(ec.message.hasError()) return
boolean interstate = supply.sellerState && supply.buyerState && supply.sellerState != supply.buyerState

def amount = { BigDecimal value -> value.setScale(2, java.math.RoundingMode.HALF_UP) }

int position = 0
List<Map> changes = []
for (Map line in draft.lines) {
    def saved = existing[line.id]
    String productId = saved ? saved.productId : text(line.productId, 40)
    def product = productId ? find('mantle.product.Product').condition('productId', productId)
            .condition('ownerPartyId', part.vendorPartyId).one() : null
    if (productId && (!product || product.ownerPartyId != part.vendorPartyId)) {
        reject('Choose a product from this document’s organization.')
        return
    }
    String description = text(line.description, 255) ?: product?.productName
    if (!description) {
        reject('Enter a description for each custom item.')
        return
    }
    def validated = call('zenith.sales.SalesLineServices.validate#LineInput', [
        quantity:line.quantity?.toString(), unitAmount:line.rate?.toString(),
        discountPercent:line.discount?.toString(), taxPercentage:line.gst?.toString()
    ])
    if (!validated.valid || ec.message.hasError()) return
    BigDecimal quantity = validated.quantityValue
    BigDecimal rate = validated.unitAmountValue
    BigDecimal discountRate = validated.discountPercentValue
    BigDecimal gst = validated.taxPercentageValue
    if (quantity > 100000000 || rate > 100000000 || gst > 100) {
        reject('Check the quantity, rate and GST percentage.')
        return
    }
    BigDecimal discount = amount(quantity * rate * discountRate / 100)
    String code = (quotation ? text(line.hsn, 30) : null) ?: product?.hsnCode ?: product?.sacCode ?: saved?.productTaxCode
    String mode = line.mode in ['Retail', 'Wholesale', 'Employee'] ? line.mode : 'Retail'
    Map key = [orderId:orderId, orderItemSeqId:saved?.orderItemSeqId]
    Map fields = [productId:productId ?: null, itemDescription:description, quantity:quantity, unitAmount:rate,
                  quantityUomId:saved?.quantityUomId ?: product?.amountUomId,
                  discountPercent:discountRate, hsnSacCode:code, productTaxCode:code, workspaceItemMode:mode,
                  workspaceItemPosition:++position]

    if (quotation) {
        boolean zeroTax = attributes.gstOff || header.isReverseCharge == 'Y' || header.isExport == 'Y'
        BigDecimal applicable = zeroTax ? 0G : gst
        BigDecimal taxable = amount(quantity * rate - discount)
        BigDecimal tax = amount(taxable * applicable / 100)
        BigDecimal localTax = interstate ? 0G : amount(tax / 2)
        fields.putAll([discountAmount:discount, taxableAmount:taxable, totalTaxAmount:tax,
            igstRate:interstate ? applicable : 0G, igstAmount:interstate ? tax : 0G,
            cgstRate:interstate ? 0G : applicable / 2, cgstAmount:localTax,
            sgstRate:interstate ? 0G : applicable / 2, sgstAmount:interstate ? 0G : tax - localTax,
            workspaceQuoteGstRate:gst])
    } else {
        def tax = call('zenith.sales.SalesLineServices.get#CatalogOrderLineTax', [
            orderId:orderId, orderPartSeqId:part.orderPartSeqId, productId:productId ?: null, customerState:selectedSupplyState,
            productTaxCode:code, quantity:quantity, unitAmount:rate, discountAmount:discount,
            isTaxInclusive:saved?.isTaxInclusive ?: 'N'
        ])
        if (ec.message.hasError()) return
        fields.putAll(tax.lineFields)
    }
    if (saved && fields.every { field, value -> saved[field] == value }) continue
    changes.add(saved ? [action:'update', fields:key + fields] :
            [action:'create', fields:fields + partFields.subMap(['orderId','orderPartSeqId']) + [itemTypeEnumId:'ItemProduct']])
}

for (String lineId in removed) {
    call('mantle.order.OrderServices.delete#OrderItem', [orderId:orderId, orderItemSeqId:lineId])
    if (ec.message.hasError()) return
}
for (Map change in changes) {
    // Descriptions are bounded plain text, not HTML. Keep Mantle's validation and inventory
    // processing for the operational fields; persist text without its HTML-parameter filter.
    Map operationalFields = new LinkedHashMap(change.fields)
    String description = operationalFields.remove('itemDescription')
    def written = call("mantle.order.OrderServices.${change.action}#OrderItem", operationalFields)
    if (ec.message.hasError()) return
    def item = find('mantle.order.OrderItem').condition('orderId', orderId)
            .condition('orderPartSeqId', part.orderPartSeqId)
            .condition('orderItemSeqId', change.fields.orderItemSeqId ?: written.orderItemSeqId).one()
    if (item.itemDescription != description) item.set('itemDescription', description).update()
}
if (partFields.any { key, value -> part[key] != value }) call('update#mantle.order.OrderPart', partFields)
call('update#mantle.order.OrderHeader', [orderId:orderId, placeOfSupplyStateCode:supply.buyerState, workspaceDetailsJson:groovy.json.JsonOutput.toJson(attributes)])
if (!ec.message.hasError()) call('zenith.sales.SalesLineServices.reconcile#OpenSalesOrder',
    [orderId:orderId, legacyDocumentType:quotation ? 'QUOTATION' : 'SALES_ORDER'])
