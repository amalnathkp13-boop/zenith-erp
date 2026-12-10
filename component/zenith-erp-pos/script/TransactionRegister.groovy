import java.time.Instant

ec.web.response.setHeader('Cache-Control', 'private, no-store')
def access = ec.service.sync().name('zenith.pos.PosAccessServices.assert#PosAccess').call()
if (!access.allowed || !access.organizationPartyId) {
    ec.web.response.setStatus(403)
    ec.web.sendJsonResponse([error:'Select an authorized POS organization.'])
    return
}
def org = access.organizationPartyId
def scope = ec.service.sync().name('zenith.base.ShopServices.get#ActiveShopScope').call()
def finder = ec.entity.find('zenith.erp.pos.PosTransactionView')
        .condition('organizationPartyId',org).condition('ztfSessionOrg',org).condition('ztfTerminalOrg',org)
def ownHistory = !ec.user.isInGroup('ADMIN') && !ec.user.isInGroup('ZENITH_ADMIN') && !ec.user.isInGroup('ZENITH_STORE_MGR')
if (scope.activeShopId) finder.condition('facilityId',scope.activeShopId)
else if (scope.shopAccessRestricted) finder.condition('facilityId','in',scope.shopList*.id ?: ['__NONE__'])
if (access.terminalRestricted) finder.condition('terminalId','in',access.allowedTerminalIds ?: ['__NONE__'])
if (ownHistory || access.terminalRestricted) finder.condition('operatorPartyId',ec.user.userAccount?.partyId ?: '__NONE__')
def records = finder.orderBy('-entryDate,-transactionId').list()
def ids = records*.transactionId
def kotIds = ids.collate(500).collectMany { batch ->
    ec.entity.find('zenith.erp.pos.KitchenOrderTicket').condition('organizationPartyId',org)
        .condition('transactionId','in',batch).condition('orderReceiptJson','is-not-null',null)
        .selectField('transactionId').distinct(true).list()*.transactionId
} as Set
if (kitchenModuleId == 'kot') records = records.findAll { kotIds.contains(it.transactionId) }
def number = { value -> value == null ? 0.0G : value as BigDecimal }
def day = { value -> value ? Instant.ofEpochMilli(value.time).atZone(ec.user.timeZone.toZoneId()).toLocalDate().toString() : '' }
def time = { value -> value ? ec.l10n.format(value,'HH:mm') : '' }
def labels = [PtCompleted:'Completed',PtHeld:'Held',PtCreated:'Incomplete',PtDraft:'Draft',PtInProgress:'In progress',
              PtVoided:'Voided',PtCancelled:'Cancelled',PtReturned:'Returned',PtReversed:'Reversed']
def tx = records.collect { row ->
    def total = row.payableAmount == null ? number(row.grandTotal) + number(row.roundOff) : number(row.payableAmount)
    def due = row.statusId == 'PtCompleted' && row.isCredit == 'Y' ? (total - number(row.paidAmount)).max(0.0G) : 0.0G
    def match = (row.transactionNumber ?: '') =~ /^(POS\/.*)\/(\d+)$/
    def prefix = '', ordinal = null
    if (match.matches()) { prefix = match.group(1); ordinal = new BigInteger(match.group(2)) }
    [key:row.transactionId,id:row.transactionId,bill:row.transactionNumber ?: '',n:ordinal,sequence:prefix,
     date:day(row.entryDate),time:time(row.entryDate),terminal:row.terminalName ?: row.terminalId,
     terminalId:row.terminalId,customer:row.customerName ?: '—',type:row.transactionType ?: 'Sale',
     source:kotIds.contains(row.transactionId) ? 'KOT' : 'POS',tax:number(row.totalTaxAmount),total:total,
     paid:number(row.paidAmount),due:due,status:due > 0 ? 'Credit' : (labels[row.statusId] ?: row.statusId),
     auditStatus:row.statusId == 'PtCompleted' ? 'Issued' : (labels[row.statusId] ?: row.statusId)]
}
// Keep the existing sequence audit semantics. Missing records have no issuance date or terminal.
// A gap cannot be attributed to one shop or cashier, so only the complete company scope can infer it.
def completeScope = kitchenModuleId != 'kot' && !scope.activeShopId && !scope.shopAccessRestricted && !access.terminalRestricted && !ownHistory
def reg = tx.findAll { it.n != null }.collect { row ->
    row + [key:'bill:' + row.key,status:row.auditStatus,ref:row.id,
           reason:row.auditStatus == 'Issued' ? 'Bill issued; linked transaction available.' : 'Recorded transaction status: ' + row.auditStatus]
}
def groups = tx.findAll { it.n != null }.groupBy { it.sequence }
def gaps = []
if (completeScope) {
    groups.each { prefix, rows ->
        def ordinals = rows*.n.unique().sort()
        for (int i = 1; i < ordinals.size(); i++) {
            if (ordinals[i] > ordinals[i-1] + 1) {
                gaps.add([prefix:prefix,first:(ordinals[i-1]+1).toString(),last:(ordinals[i]-1).toString()])
            }
        }
    }
}
def company = ec.entity.find('mantle.party.Organization').condition('partyId',org).one()?.organizationName ?: org
def currency = ec.entity.find('zenith.erp.base.CompanySettings').condition([organizationPartyId:org,settingKey:'CURRENCY_UOM_ID']).one()?.settingValue ?: 'INR'
ec.web.sendJsonResponse([tx:tx,reg:reg,gaps:gaps,scope:company,shop:scope.activeShopName ?: 'All Shops',completeScope:completeScope,
    currency:currency,storageKey:'ideaerp-pos-register:' + org + ':' + ec.user.userId,
    terminals:tx.collect { [id:it.terminalId,name:it.terminal] }.unique { it.id }.sort { it.name },
    sequences:groups.keySet().sort()])
