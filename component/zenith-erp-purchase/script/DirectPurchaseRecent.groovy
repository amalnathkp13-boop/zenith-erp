// The 20 latest entries of the selected company, for the page and for refreshing the list after a receipt.
directRecent = ec.entity.find('zenith.erp.purchase.DirectPurchase').condition('organizationPartyId',directOrg ?: '__NO_ORGANIZATION__')
    .orderBy('-receivedDate,-directPurchaseId').limit(20).list()
def vendorIds = directRecent*.vendorPartyId.unique(), entryIds = directRecent*.directPurchaseId
directVendorNames = vendorIds ? ec.entity.find('mantle.party.PartyDetail').condition('ownerPartyId',directOrg).condition('partyId','in',vendorIds).list()
    .collectEntries { [(it.partyId):(it.organizationName ?: [it.firstName,it.lastName].findAll().join(' '))] } : [:]
directItems = entryIds ? ec.entity.find('zenith.erp.purchase.DirectPurchaseItem').condition('directPurchaseId','in',entryIds)
    .orderBy('directPurchaseId,itemSeqId').limit(2000).list().groupBy { it.directPurchaseId } : [:]
// What is still owed on the bill of each entry, after payments and returns.
def billIds = directRecent*.invoiceId.findAll()
directDue = billIds ? (ec.service.sync().name('zenith.purchase.LinkedReturnServices.get#Reconciliations').parameters([invoiceIds:billIds]).call()?.reconciliations ?: [:]).collectEntries { id, balance -> [(id):balance.netPayable] } : [:]
directBillPath = ((ec.web?.request?.requestURI ?: '').startsWith('/qapps') ? '/qapps' : '/apps')+'/zenith/Purchase/EditPurchaseInvoice?invoiceId='
// What the supplier's bill came to. Stock cost leaves GST out, so the two differ on a GST bill.
directTotals = directRecent.collectEntries { r -> def lines = directItems[r.directPurchaseId] ?: []
    [(r.directPurchaseId): r.pricesIncludeGst=='Y' && lines.every { it.enteredPrice!=null } ?
        (lines.sum(0G) { it.quantity*it.enteredPrice })+(r.freightAmount ?: 0G)+(r.otherChargesAmount ?: 0G)-(r.discountAmount ?: 0G) :
        r.pricesIncludeGst=='N' && r.subtotal ? r.totalCost+(lines.sum(0G) { it.quantity*it.unitPrice*(it.gstRate ?: 0G)/100G })*(r.subtotal-(r.discountAmount ?: 0G))/r.subtotal : r.totalCost] }
