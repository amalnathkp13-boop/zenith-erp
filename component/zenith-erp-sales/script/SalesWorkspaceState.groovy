ec.resource.script('component://zenith-erp-sales/script/SalesWorkspaceCommon.groovy', null)
import groovy.json.JsonOutput
import groovy.json.JsonSlurper

def details = [:]
if (order?.workspaceDetailsJson) details = (Map) new JsonSlurper().parseText(order.workspaceDetailsJson)
def find = { String entity -> ec.entity.find(entity) }
def party = customer
if (!order && customerPartyId && _salesOrgId) {
    party = find('mantle.party.PartyDetail').condition('partyId', customerPartyId)
            .condition('ownerPartyId', _salesOrgId).one()
    if (party?.ownerPartyId != _salesOrgId) party = null
}
workspaceStates = ec.entity.isEntityDefined('zenith.erp.india.IndiaState') ?
        find('zenith.erp.india.IndiaState').orderBy('stateName').useCache(true).list()
                .collect { [code:it.stateCode, name:it.stateName] } : []
def today = ec.l10n.format(ec.user.nowTimestamp, 'yyyy-MM-dd')
def quote = workspaceKind == 'quote'
def part = orderPart
// Display the actual document jurisdiction, not a legacy reference-only state.
if (order && part) {
    def supply=ec.service.sync().name('zenith.sales.SalesLineServices.get#OrderSupplyStates')
        .parameters([orderId:order.orderId,orderPartSeqId:part.orderPartSeqId]).call()
    details.customerState=supply.buyerState ?: supply.sellerState ?: ''
}
details.customerStateIsSupply=true

def valid = part?.validThruDate ? ec.l10n.format(part.validThruDate, 'yyyy-MM-dd') :
        (order ? '' : java.time.LocalDate.parse(today).plusDays(1).toString())
def owner = vendor?.organizationName ?: activeOrgName ?: _salesOrgId ?: 'Zenith'
def rows = (orderItems ?: []).findAll { it.itemTypeEnumId == 'ItemProduct' && !it.parentItemSeqId }
        .sort { it.workspaceItemPosition ?: Integer.MAX_VALUE }.collect {
    def unit = it.quantityUomId ? find('moqui.basic.Uom').condition('uomId', it.quantityUomId).useCache(true).one() : null
    [id:it.orderItemSeqId, productId:it.productId, description:it.itemDescription ?: it.productId ?: '',
     quantity:it.quantity ?: 1, rate:it.unitAmount ?: 0, discount:it.discountPercent ?: 0,
     gst:it.workspaceQuoteGstRate != null && quote ? it.workspaceQuoteGstRate : (it.igstRate ?: 0) + (it.cgstRate ?: 0) + (it.sgstRate ?: 0),
     tax:it.totalTaxAmount ?: 0, cgst:it.cgstAmount ?: 0, sgst:it.sgstAmount ?: 0, igst:it.igstAmount ?: 0, taxable:it.taxableAmount, hsn:it.hsnSacCode ?: it.productTaxCode ?: '',
     mode:it.workspaceItemMode ?: 'Retail', unitId:it.quantityUomId, unit:unit?.abbreviation ?: 'Nos']
}
def facilities = !_salesOrgId ? [] : salesReferenceRows(find('mantle.facility.Facility')
        .condition('ownerPartyId', _salesOrgId).orderBy('facilityName')).collect {
            [id:it.facilityId, name:it.facilityName ?: it.facilityId]
        }
def groups = _salesOrgId ? salesReferenceRows(find('mantle.product.category.ProductCategory').condition('ownerPartyId',_salesOrgId)
        .orderBy('categoryName')).collect { [id:it.productCategoryId, name:it.categoryName ?: it.productCategoryId] } : []
def settlementTerms = !quote && !order && _salesOrgId ? salesReferenceRows(find('mantle.account.invoice.SettlementTerm')
        .orderBy('description')).collect { [id:it.settlementTermId, name:it.description ?: it.settlementTermId] } : []
def customerOptions = !order && _salesOrgId ? salesCustomerQuery().list() : []

if (party && customerOptions && !customerOptions.any { it.partyId == party.partyId }) customerOptions.add(party)
def customers = salesCustomerOptions(customerOptions,true)

def status = order?.statusId ? find('moqui.basic.StatusItem').condition('statusId', order.statusId).useCache(true).one() : null
def date = order?.entryDate ? ec.l10n.format(order.entryDate, 'yyyy-MM-dd') : today
def settled = order && find('mantle.order.OrderItemBilling').condition('orderId', order.orderId).count()
def editable = modCanWrite && _salesOrgId && (!order || (
        !settled && orderParts?.size() == 1 && !(order.statusId in ['OrderCancelled','OrderRejected','OrderCompleted']) &&
        (quote ? order.documentType in [null, 'QUOTATION'] : order.documentType in [null, 'SALES_ORDER']) &&
        (quote || !order.originatingQuoteNumber)))
workspaceState = JsonOutput.toJson([
    kind:workspaceKind, customers:customers, owner:owner, date:date, timeZone:ec.user.timeZone.ID, reference:order?.zenithDocNumber ?: order?.displayId ?: order?.orderId,
    revision:order?.orderRevision ?: 1, status:quote && order?.statusId == 'OrderProposed' ? 'Open' : status?.description,
    orderId:order?.orderId, origin:order?.originatingQuoteNumber, stamp:order?.lastUpdatedStamp?.time?.toString(),
    opportunity:salesOpportunityId, canEdit:!!editable, canWrite:!!modCanWrite,
    canRelease:_dq?.allowed != false, approval:dqStatusText, lines:rows, facilities:facilities, groups:groups, settlementTerms:settlementTerms,
    activeFacility:part?.facilityId ?: ec.user.getPreference('ACTIVE_SHOP'),
    customer:party ? [id:party.partyId, name:party.organizationName ?: [party.firstName,party.lastName].findAll().join(' ') ?: party.partyId] : null,
    savedTotal:displayOrderTotal ?: order?.grandTotal ?: 0,
    details:[validFrom:part?.validFromDate ? ec.l10n.format(part.validFromDate, 'yyyy-MM-dd') : date, validUntil:valid,
        requiredBy:part?.shipBeforeDate ? ec.l10n.format(part.shipBeforeDate, "yyyy-MM-dd'T'HH:mm") : '', notes:'', terms:'', walkInName:'', phone:waPhone ?: '',
        email:'', address:'', gstin:'', customerState:'', gstOff:false, isReverseCharge:order?.isReverseCharge ?: 'N', isExport:order?.isExport ?: 'N',
        isSezSupply:order?.isSezSupply ?: 'N', lutBondNumber:order?.lutBondNumber ?: ''] + details
])
workspaceRoot = salesWorkspaceRoot
