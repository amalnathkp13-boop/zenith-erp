// Callers supply bill IDs that have already been scoped to their organization and allowed counters.
def namesByBill = [:]
transactionIds.unique().collate(250).each { ids ->
    ec.entity.find('zenith.erp.pos.KitchenOrderTicket').condition('transactionId','in',ids)
        .condition('organizationPartyId',organizationPartyId).condition('orderReceiptJson','is-not-null',null)
        .selectFields(['transactionId','waiterName']).distinct(true).list().each { ticket ->
            def name = ticket.waiterName?.trim()
            if (name) namesByBill.computeIfAbsent(ticket.transactionId) { [:] }
                .put(name.toLowerCase(java.util.Locale.ROOT),name)
        }
}
// Repeated tickets with the same waiter identify one bill. Conflicting names leave it unassigned.
return namesByBill.findAll { id, names -> names.size() == 1 }.collectEntries { id, names ->
    [(id):names.values().first()]
}
