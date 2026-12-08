import org.moqui.entity.EntityCondition

boolean quote = registerKind == 'quote'
def servletPath = ec.web.request.servletPath
registerRoot = (servletPath == '/qapps' || ec.web.request.requestURI.startsWith('/qapps/')) ?
        '/qapps/zenith/sales/' : '/apps/zenith/sales/'
registerStatus = quote ? (quoteStatus ?: '') : (statusId ?: '')
def customerIds = salesRows*.customerPartyId.findAll().unique()
def customers = customerIds ? ec.entity.find('mantle.party.PartyDetail').condition('partyId', EntityCondition.IN, customerIds)
        .selectFields(['partyId','organizationName','firstName','lastName']).list().collectEntries {
            [(it.partyId):it.organizationName ?: [it.firstName,it.lastName].findAll().join(' ')]
        } : [:]
def statuses = ec.entity.find('moqui.basic.StatusItem').condition('statusTypeId','OrderHeader').orderBy('sequenceNum')
        .useCache(true).list().collectEntries { [(it.statusId):it.description] }
def filterStatuses = quote ? [OrderProposed:'Open', OrderRejected:'Rejected', OrderCancelled:'Cancelled', Converted:'Converted'] :
        statuses.findAll { id, label -> !(id in ['OrderProposed','OrderRejected']) }
registerStatuses = filterStatuses.collect { id, label -> [id:id, text:label] }
registerRows = salesRows.collect { row ->
    boolean converted = row.documentType == 'SALES_ORDER' && row.originatingQuoteNumber
    def status = quote && converted ? 'Converted' : (row.statusId == 'OrderProposed' ? 'Open' : statuses[row.statusId] ?: row.statusId)
    def tone = converted ? 'green' : (row.statusId in ['OrderRejected','OrderCancelled'] ? 'red' :
            (row.statusId in ['OrderApproved','OrderCompleted'] ? 'green' : 'violet'))
    def reference = row.displayId ?: row.orderId
    def name = customers[row.customerPartyId]
    if (!name && !row.customerPartyId && row.workspaceDetailsJson) {
        name = new groovy.json.JsonSlurper().parseText(row.workspaceDetailsJson)?.walkInName
    }
    [id:row.orderId, reference:quote && converted ? row.originatingQuoteNumber : reference,
     revision:row.orderRevision ?: 1, related:converted ? (quote ? reference : row.originatingQuoteNumber) : null,
     order:!quote || converted, customer:name ?: 'Walk-in Customer',
     customerTone:row.customerPartyId ? ['blue','teal','amber','purple','rose'][Math.floorMod(row.customerPartyId.toString().hashCode(),5)] : 'slate',
     date:row.entryDate ? ec.l10n.format(row.entryDate, 'dd MMM yyyy') : '', status:status ?: '', tone:tone,
     total:'₹' + zinr.inr(ec.l10n.format(displayTotals.getOrDefault(row.orderId, row.grandTotal ?: 0), '#,##0.00'))]
}
registerPage = (quote ? quoteListPageIndex : orderListPageIndex) ?: 0
registerLastPage = (quote ? quoteListPageMaxIndex : orderListPageMaxIndex) ?: 0
registerCount = (quote ? quoteListCount : orderListCount) ?: registerRows.size()
