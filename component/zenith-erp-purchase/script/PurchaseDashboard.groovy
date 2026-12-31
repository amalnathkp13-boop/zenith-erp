import java.time.Instant
import java.time.temporal.TemporalAdjusters

def org = purchaseScope.organizationPartyId
if (!org) {
    ec.web.sendJsonResponse([available:false])
    return
}

def zone = ec.user.timeZone.toZoneId()
def today = Instant.ofEpochMilli(ec.user.nowTimestamp.time).atZone(zone).toLocalDate()
def date = { value -> value ? Instant.ofEpochMilli(value.time).atZone(zone).toLocalDate().toString() : null }
// Last year comes too: each period is compared with the one before it, and This Year needs all of last year.
def firstDay = today.minusYears(1).with(TemporalAdjusters.firstDayOfYear())
// The page asks for older activity only when All Time or an earlier Custom date is chosen.
def since = ec.web.parameters.since?.toString()
if (since ==~ /\d{4}-\d{2}-\d{2}/) {
    try { firstDay = [firstDay,java.time.LocalDate.parse(since)].min() } catch (java.time.DateTimeException ignored) { }
}
def yearStart = java.sql.Timestamp.from(firstDay.atStartOfDay(zone).toInstant())
def tomorrow = java.sql.Timestamp.from(today.plusDays(1).atStartOfDay(zone).toInstant())
def find = { entity -> ec.entity.find(entity).disableAuthz() }
def byIds = { entity, field, ids, configure ->
    ids.findAll().unique().collate(500).collectMany { batch -> configure(find(entity).condition(field, 'in', batch)).list() }
}
def number = { value -> value as BigDecimal ?: 0.0G }
def currency = find('zenith.erp.base.CompanySettings')
        .condition([organizationPartyId:org, settingKey:'CURRENCY_UOM_ID']).one()?.settingValue ?: 'INR'
def shops = purchaseShopScope.shopList ?: []
boolean restricted = purchaseShopScope.shopAccessRestricted as boolean
def allowedShops = shops*.id as Set
def facilities = find('mantle.facility.Facility').condition('ownerPartyId',org)
        .selectFields(['facilityId','facilityName']).list().collectEntries { [(it.facilityId):it.facilityName ?: it.facilityId] }
def shopAllowed = { facility -> !restricted || allowedShops.contains(facility) }

// Purchase Orders and GRNs use the same tenant and vendor relationship as their native registers.
def orderIds = ec.service.sync().name('zenith.purchase.OperationsServices.get#PurchaseOrderIds').call().orderIds ?: []
def parts = byIds('mantle.order.OrderPart','orderId',orderIds) { it.condition('customerPartyId',org)
        .selectFields(['orderId','vendorPartyId','facilityId','estimatedDeliveryDate']) }.collectEntries { [(it.orderId):it] }
def grns = byIds('zenith.erp.purchase.GoodsReceiptNoteView','purchaseOrderId',parts.keySet().toList()) {
    it.condition('customerPartyId',org).selectFields(['grnId','purchaseOrderId','vendorPartyId','facilityId','invoiceId','receiptDate','statusId'])
}
def grnsByOrder = grns.groupBy { it.purchaseOrderId }
def orderFacility = { id ->
    def destinations = (grnsByOrder[id] ?: []).findAll { it.statusId != 'GrnCancelled' }*.facilityId.findAll().unique()
    destinations.size() == 1 ? destinations[0] : destinations ? null : parts[id]?.facilityId
}
def grnsByInvoice = grns.findAll { it.invoiceId && it.statusId != 'GrnCancelled' }.groupBy { it.invoiceId }
def billFacility = { bill ->
    def destinations = (grnsByInvoice[bill.invoiceId] ?: [])*.facilityId.findAll().unique()
    bill.facilityId ?: (destinations.size() == 1 ? destinations[0] : destinations ? null : orderFacility(bill.purchaseOrderNumber))
}

def postedBillStatuses = ['InvoiceReceived','InvoiceApproved','InvoiceReady','InvoiceFinalized',
                          'InvoiceSent','InvoiceAcked','InvoicePmtSent','InvoicePmtRecvd','InvoiceBilledThrough','InvoiceWriteOff']
def billRecords = find('mantle.account.invoice.Invoice').condition([toPartyId:org,invoiceTypeEnumId:'InvoicePurchase'])
        .condition('statusId','in',postedBillStatuses)
        .selectFields(['invoiceId','fromPartyId','statusId','currencyUomId','facilityId','purchaseOrderNumber','vendorInvoiceNumber',
                        'invoiceDate','vendorInvoiceDate','dueDate','invoiceTotal','roundOffAmount','appliedPaymentsTotal',
                        'totalTaxableAmount','totalTaxAmount']).list()
def billById = billRecords.findAll { shopAllowed(billFacility(it)) }.collectEntries { [(it.invoiceId):it] }
def billDate = { it.vendorInvoiceDate?.toString() ?: date(it.invoiceDate) }
def billTotal = { it.invoiceTotal == null ? number(it.totalTaxableAmount) + number(it.totalTaxAmount) + number(it.roundOffAmount) :
        number(it.invoiceTotal) + number(it.roundOffAmount) }
def paid = { it.statusId == 'InvoiceWriteOff' ? number(it.appliedPaymentsTotal) : number(it.appliedPaymentsTotal).max(0.0G) }
def returnBalances = billById ? ec.service.sync().name('zenith.purchase.LinkedReturnServices.get#Reconciliations')
        .parameters([invoiceIds:billById.keySet().toList()]).call().reconciliations : [:]

def remaining = { number(returnBalances[it.invoiceId]?.netPayable) }
def inYear = { day -> day && day >= firstDay.toString() && day <= today.toString() }
def currentBills = billById.values().findAll { inYear(billDate(it)) }
def visibleBills = billById.values().findAll { remaining(it) > 0.0G || inYear(billDate(it)) }
def matches = byIds('zenith.erp.purchase.ThreeWayMatch','invoiceId',visibleBills*.invoiceId.toList()) {
    it.orderBy('-matchDate,-matchId').selectFields(['invoiceId','matchStatus','matchDate','matchId'])
}.groupBy { it.invoiceId }
def billLines = byIds('mantle.account.invoice.InvoiceItem','invoiceId',currentBills*.invoiceId.toList()) {
    it.selectFields(['invoiceId','productId','quantity','amount','taxableAmount','totalTaxAmount'])
}.groupBy { it.invoiceId }
def categories = find('mantle.product.category.ProductCategory').condition('ownerPartyId',org)
        .selectFields(['productCategoryId','categoryName']).list().collectEntries { [(it.productCategoryId):it.categoryName ?: it.productCategoryId] }
def itemCategory = categories ? byIds('mantle.product.category.ProductCategoryMember','productId',billLines.values().flatten()*.productId) {
    it.condition('productCategoryId','in',categories.keySet()).conditionDate('fromDate','thruDate',ec.user.nowTimestamp)
        .selectFields(['productId','productCategoryId']).orderBy('productCategoryId')
}.groupBy { it.productId }.collectEntries { id, memberships -> [(id):categories[memberships[0].productCategoryId]] } : [:]
def categoryAmounts = { bill ->
    def lines = billLines[bill.invoiceId] ?: []
    def amounts = [:].withDefault { 0.0G }
    for (def item in lines.findAll { it.productId }) {
        def base = item.taxableAmount != null ? number(item.taxableAmount) : number(item.quantity) * number(item.amount)
        amounts[itemCategory[item.productId] ?: 'Unclassified'] += base + number(item.totalTaxAmount)
    }
    def allocated = amounts.values().sum(0.0G)
    if (allocated != billTotal(bill)) amounts['Unclassified'] += billTotal(bill) - allocated
    amounts.findAll { key, amount -> amount != 0.0G }
}

// Count confirmed money movement. A payment promise from an invoice is not a payment made.
def payments = find('mantle.account.payment.Payment').condition('fromPartyId',org)
        .condition('statusId','in',['PmntDelivered','PmntConfirmed']).condition('amount','>',0.0G)
        .condition('effectiveDate','>=',yearStart).condition('effectiveDate','<',tomorrow)
        .selectFields(['paymentId','toPartyId','amount','amountUomId','effectiveDate','forInvoiceId','paymentTypeEnumId']).list()
def allocations = byIds('mantle.account.payment.PaymentApplication','paymentId',payments*.paymentId) {
    it.condition('invoiceId','is-not-null',null).condition('amountApplied','>',0.0G).selectFields(['paymentId','invoiceId','amountApplied'])
}.groupBy { it.paymentId }
def paymentRows = payments.collectMany { payment ->
    def applications = allocations[payment.paymentId]
    def amountCurrency = payment.amountUomId ?: currency
    def amounts = applications ? applications.groupBy { it.invoiceId }.collectEntries { id, rows ->
        [(id):rows.sum(0.0G) { number(it.amountApplied) }]
    } : (payment.forInvoiceId ? [(payment.forInvoiceId):number(payment.amount)] : [:])
    amounts.collect { id, amount ->
        def bill = billById[id]
        if (!bill || bill.fromPartyId != payment.toPartyId || (bill.currencyUomId ?: currency) != amountCurrency) return null
        [id:payment.paymentId,bill:id,reference:bill.vendorInvoiceNumber ?: id,vendor:bill.fromPartyId,shop:billFacility(bill),
         date:date(payment.effectiveDate),currency:amountCurrency,amount:amount]
    }.findAll()
}

def orderHeaders = byIds('mantle.order.OrderHeader','orderId',parts.keySet().findAll { shopAllowed(orderFacility(it)) }.toList()) {
    // Orders saved before the type was recorded have none; these parts already belong to this buyer.
    it.condition(ec.entity.conditionFactory.makeCondition(['PURCHASE_ORDER',null].collect { type -> ec.entity.conditionFactory.makeCondition('documentType',org.moqui.entity.EntityCondition.EQUALS,type) },org.moqui.entity.EntityCondition.OR))
        .condition('statusId','in',['OrderProposed','OrderPlaced','OrderProcessing','OrderApproved','OrderCompleted'])
        .selectFields(['orderId','orderName','zenithDocNumber','statusId','entryDate','currencyUomId','estimatedDeliveryDate','grandTotal'])
}
def orderLines = byIds('mantle.order.OrderItem','orderId',orderHeaders*.orderId) {
    it.condition('productId','is-not-null',null).selectFields(['orderId','orderItemSeqId','productId','quantity','quantityCancelled','quantityUomId','requiredByDate'])
}.groupBy { it.orderId }
def assetReceipts = byIds('mantle.product.receipt.AssetReceipt','orderId',orderHeaders*.orderId) {
    it.condition('quantityAccepted','>',0.0G).selectFields(['orderId','orderItemSeqId','quantityAccepted','receivedDate'])
}
// Match Inventory Receiving's fallback for stock receipts recorded without an AssetReceipt link.
def receiptAssets = byIds('mantle.product.asset.Asset','acquireOrderId',orderHeaders*.orderId) {
    it.condition('ownerPartyId',org).selectFields(['assetId','acquireOrderId','acquireOrderItemSeqId','receivedDate'])
}.collectEntries { [(it.assetId):it] }
def unlinkedReceipts = byIds('mantle.product.asset.AssetDetail','assetId',receiptAssets.keySet().toList()) {
    it.condition('quantityOnHandDiff','>',0.0G).condition('description','like','Goods received %')
        .selectFields(['assetId','assetReceiptId','description','quantityOnHandDiff','effectiveDate'])
}.findResults { detail ->
    def asset = receiptAssets[detail.assetId]
    if (detail.assetReceiptId || detail.description != 'Goods received ' + asset.acquireOrderId) return null
    [orderId:asset.acquireOrderId,orderItemSeqId:asset.acquireOrderItemSeqId,
     quantityAccepted:detail.quantityOnHandDiff,receivedDate:detail.effectiveDate ?: asset.receivedDate]
}
def receipts = (assetReceipts + unlinkedReceipts).groupBy { it.orderId }
def billLinks = byIds('mantle.order.OrderItemBilling','orderId',orderHeaders*.orderId) {
    it.selectFields(['orderId','orderItemSeqId','invoiceId','quantity'])
}.findAll { billById.containsKey(it.invoiceId) }.groupBy { it.orderId }
def linkedBillsByOrder = billById.values().findAll { it.purchaseOrderNumber || grnsByInvoice[it.invoiceId] }
        .groupBy { bill -> bill.purchaseOrderNumber ?: grnsByInvoice[bill.invoiceId].first().purchaseOrderId }
def linkedBillLines = byIds('mantle.account.invoice.InvoiceItem','invoiceId',linkedBillsByOrder.values().flatten()*.invoiceId) {
    it.condition('productId','is-not-null',null).selectFields(['invoiceId','productId','quantity','quantityUomId'])
}.groupBy { it.invoiceId }

def orderRows = orderHeaders.collect { order ->
    def lines = (orderLines[order.orderId] ?: []).findAll { number(it.quantity) > number(it.quantityCancelled) }
    def byLine = (receipts[order.orderId] ?: []).groupBy { it.orderItemSeqId }
    def links = billLinks[order.orderId] ?: []
    def directQuantities = [:].withDefault { 0.0G }
    for (def bill in (linkedBillsByOrder[order.orderId] ?: []).findAll { !(it.invoiceId in links*.invoiceId) }) {
        for (def item in (linkedBillLines[bill.invoiceId] ?: [])) {
            directQuantities[[item.productId,item.quantityUomId]] += number(item.quantity)
        }
    }
    BigDecimal ordered = 0.0G, received = 0.0G
    int completeLines = 0
    boolean unbilled = false
    lines.each { line ->
        def need = number(line.quantity) - number(line.quantityCancelled)
        def accepted = (byLine[line.orderItemSeqId]?.sum(0.0G) { number(it.quantityAccepted) } ?: 0.0G).min(need)
        def billed = links.findAll { it.orderItemSeqId == line.orderItemSeqId }.sum(0.0G) { number(it.quantity) }
        def key = [line.productId,line.quantityUomId]
        def allocated = directQuantities[key].max(0.0G).min((accepted - billed).max(0.0G))
        directQuantities[key] -= allocated
        if (accepted > billed + allocated) unbilled = true
        ordered += need
        received += accepted
        if (accepted >= need) completeLines++
    }
    boolean complete = lines && completeLines == lines.size()
    def hasMixedUnits = lines*.quantityUomId.unique().size() > 1
    [id:order.orderId,reference:order.zenithDocNumber ?: order.orderId,vendor:parts[order.orderId].vendorPartyId,shop:orderFacility(order.orderId),
     status:order.statusId,created:date(order.entryDate),expected:(date(parts[order.orderId].estimatedDeliveryDate ?: order.estimatedDeliveryDate) ?:
             lines.collect { date(it.requiredByDate) }.findAll().max()),completed:complete ? (receipts[order.orderId]*.receivedDate.findAll().max()?.with { date(it) }) : null,
     pending:order.statusId == 'OrderApproved' && ordered > received, unbilled:unbilled,
     qty:hasMixedUnits ? lines.size() : ordered,received:hasMixedUnits ? completeLines : received,mixedUnits:hasMixedUnits,
     currency:order.currencyUomId ?: currency,amount:number(order.grandTotal)]
}
def billRows = visibleBills.collect { bill ->
    [id:bill.invoiceId,reference:bill.vendorInvoiceNumber ?: bill.invoiceId,vendor:bill.fromPartyId,shop:billFacility(bill),
     issued:billDate(bill),due:date(bill.dueDate),currency:bill.currencyUomId ?: currency,amount:billTotal(bill),
     paid:paid(bill),balance:remaining(bill),match:matches[bill.invoiceId]?.first()?.matchStatus,
     categories:inYear(billDate(bill)) ? categoryAmounts(bill) : [:]]
}
def pendingRfqs = restricted ? [] : find('zenith.erp.purchase.PurchaseRfq').condition([organizationPartyId:org,statusId:'RfqSent'])
        .selectFields(['rfqId','rfqNumber','description','closingDate']).list()
def responses = byIds('zenith.erp.purchase.RfqVendorResponse','rfqId',pendingRfqs*.rfqId) {
    it.selectField('rfqId').distinct(true)
}*.rfqId as Set
def vendorIds = (billRows*.vendor + orderRows*.vendor + paymentRows*.vendor).findAll().unique()
def vendors = byIds('mantle.party.PartyDetail','partyId',vendorIds) {
    it.selectFields(['partyId','organizationName','firstName','lastName'])
}.collectEntries { [(it.partyId):it.organizationName ?: [it.firstName,it.lastName].findAll().join(' ') ?: it.partyId] }

ec.web.sendJsonResponse([available:true,today:today.toString(),since:firstDay.toString(),currency:currency,shops:shops,restricted:restricted,
    activeShop:purchaseShopScope.activeShopId ?: '', facilities:restricted ? facilities.findAll { id,name -> allowedShops.contains(id) } : facilities,
    bills:billRows,payments:paymentRows,orders:orderRows,vendors:vendors,
    rfqs:pendingRfqs.findAll { !responses.contains(it.rfqId) }.collect {
        [id:it.rfqId,reference:it.rfqNumber ?: it.rfqId,description:it.description,closing:date(it.closingDate)]
    }])
