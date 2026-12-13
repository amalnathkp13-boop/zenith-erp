import java.time.LocalDate
import java.time.ZoneId
import java.sql.Timestamp
import org.moqui.entity.EntityCondition as EC

registerList=[];seqList=[];grandSalesValue=0G;workspace=[:]
def access=ec.service.sync().name('zenith.pos.PosAccessServices.assert#PosAccess').call()
if (!access?.allowed || !access.organizationPartyId) return
if (organizationPartyId && organizationPartyId!=access.organizationPartyId) {
    ec.message.addError('The bill register is limited to the active organization.');return
}
organizationPartyId=access.organizationPartyId
def org=organizationPartyId,zone=ZoneId.of('Asia/Kolkata'),today=ec.user.nowTimestamp.toInstant().atZone(zone).toLocalDate()
LocalDate first,last
try {
    if (period in ['thisMonth','lastMonth']) {
        first=today.withDayOfMonth(1).minusMonths(period=='lastMonth' ? 1 : 0);last=first.plusMonths(1).minusDays(1)
    } else {
        first=fromDate ? LocalDate.parse(fromDate.toString()) : null
        last=thruDate ? LocalDate.parse(thruDate.toString()) : null
        if (!first && !last) {last=today;first=last.minusDays(89)}
        else if (!first) first=last.minusDays(89)
        else if (!last) last=first.plusDays(89)
    }
    if (first.year<2000 || last.year>2100 || last<first || java.time.temporal.ChronoUnit.DAYS.between(first,last)>365) throw new IllegalArgumentException()
} catch (Exception ignored) {
    ec.message.addError('Choose valid dates from 2000 to 2100, with a range of at most 366 days.');return
}
periodLabel=first.toString()+' to '+last.toString()+' (India business time)'
def from=Timestamp.from(first.atStartOfDay(zone).toInstant()),until=Timestamp.from(last.plusDays(1).atStartOfDay(zone).toInstant())
def cf=ec.entity.conditionFactory
def finder=ec.entity.find('zenith.erp.pos.PosTransactionView').condition('organizationPartyId',org)
    .condition('ztfSessionOrg',org).condition('ztfTerminalOrg',org)
    .condition(cf.makeCondition([
        cf.makeCondition([cf.makeCondition('completedDate',EC.GREATER_THAN_EQUAL_TO,from),cf.makeCondition('completedDate',EC.LESS_THAN,until)],EC.AND),
        cf.makeCondition([cf.makeCondition('completedDate',EC.EQUALS,null),cf.makeCondition('entryDate',EC.GREATER_THAN_EQUAL_TO,from),cf.makeCondition('entryDate',EC.LESS_THAN,until)],EC.AND)
    ],EC.OR))
def scope=ec.service.sync().name('zenith.base.ShopServices.get#ActiveShopScope').call()
def ownHistory=!ec.user.isInGroup('ADMIN') && !ec.user.isInGroup('ZENITH_ADMIN') && !ec.user.isInGroup('ZENITH_STORE_MGR')
if (scope.activeShopId) finder.condition('facilityId',scope.activeShopId)
else if (scope.shopAccessRestricted) finder.condition('facilityId','in',scope.shopList*.id ?: ['__NONE__'])
if (access.terminalRestricted) finder.condition('terminalId','in',access.allowedTerminalIds ?: ['__NONE__'])
if (ownHistory || access.terminalRestricted) finder.condition('operatorPartyId',ec.user.userAccount?.partyId ?: '__NONE__')
def records=finder.orderBy('-completedDate,-entryDate,-transactionId').limit(10001).list()
if (records.size()>10000) {ec.message.addError('More than 10,000 transactions match. Choose a shorter date range; partial financial totals are not shown.');return}
def kotIds=new HashSet()
records*.transactionId.collate(400).each { ids ->
    kotIds.addAll(ec.entity.find('zenith.erp.pos.KitchenOrderTicket').condition('organizationPartyId',org)
        .condition('transactionId','in',ids).condition('orderReceiptJson','is-not-null',null)
        .selectField('transactionId').distinct(true).list()*.transactionId)
}
if (kotOnly) records=records.findAll { kotIds.contains(it.transactionId) }
def number={value -> value==null ? 0G : value as BigDecimal}
def local={value -> value?.toInstant()?.atZone(zone)}
def labels=[PtCompleted:'Completed',PtHeld:'Held',PtCreated:'Incomplete',PtDraft:'Draft',PtInProgress:'In progress',
    PtVoided:'Voided',PtCancelled:'Cancelled',PtReturned:'Returned',PtReversed:'Reversed']
def tx=records.collect { row ->
    def total=row.payableAmount==null ? number(row.grandTotal)+number(row.roundOff) : number(row.payableAmount)
    def due=row.statusId=='PtCompleted' && row.isCredit=='Y' ? (total-number(row.paidAmount)).max(0G) : 0G
    def match=(row.transactionNumber ?: '') =~ /^(POS\/.*)\/(\d{1,30})$/
    def prefix='',ordinal=null
    if (match.matches()) {prefix=match.group(1);ordinal=new BigInteger(match.group(2))}
    def stamp=row.completedDate ?: row.entryDate,at=local(stamp)
    [key:row.transactionId,id:row.transactionId,bill:row.transactionNumber ?: '',n:ordinal?.toString(),sequence:prefix,
     date:at?.toLocalDate()?.toString() ?: '',time:at?.toLocalTime()?.format(java.time.format.DateTimeFormatter.ofPattern('HH:mm')) ?: '',
     terminal:row.terminalName ?: row.terminalId,terminalId:row.terminalId,customer:row.customerName ?: '—',type:row.transactionType ?: 'Sale',
     source:kotIds.contains(row.transactionId) ? 'KOT' : 'POS',tax:number(row.totalTaxAmount),total:total,grandTotal:number(row.grandTotal),
     paid:number(row.paidAmount),due:due,status:due>0 ? 'Credit' : (labels[row.statusId] ?: row.statusId),
     auditStatus:row.statusId=='PtCompleted' ? 'Issued' : (labels[row.statusId] ?: row.statusId),stamp:stamp]
}
def reg=tx.findAll { it.n!=null }.collect { row -> row+[key:'bill:'+row.key,status:row.auditStatus,ref:row.id,
    total:row.auditStatus=='Issued' && row.type=='Sale' ? row.grandTotal : null,
    reason:'Recorded transaction status: '+row.auditStatus] }
def groups=tx.findAll { it.n!=null }.groupBy { it.sequence }
def canAudit=!ownHistory
def auditComplete=canAudit,gaps=[]
def occupiedByPrefix=[:],occupiedCount=0
if (canAudit) {
    for (batch in new ArrayList(groups.keySet()).collate(400)) {
        // Organization-wide occupancy is metadata only. Bound the entire audit, not each sequence independently.
        def occupiedRows=ec.entity.find('zenith.erp.pos.PosTransaction').condition('organizationPartyId',org)
            .condition(cf.makeCondition(batch.collect { cf.makeCondition('transactionNumber',EC.LIKE,it+'/%') },EC.OR))
            .selectField('transactionNumber').limit(10001-occupiedCount).list()
        occupiedCount+=occupiedRows.size()
        if (occupiedCount>10000) {auditComplete=false;occupiedByPrefix.clear();break}
        occupiedRows.each { value ->
            def match=value.transactionNumber =~ /^(POS\/.*)\/(\d{1,30})$/
            if (match.matches() && groups.containsKey(match.group(1))) {
                def prefix=match.group(1)
                if (!occupiedByPrefix.containsKey(prefix)) occupiedByPrefix[prefix]=new TreeSet<BigInteger>()
                occupiedByPrefix[prefix].add(new BigInteger(match.group(2)))
            }
        }
    }
}
def company=ec.entity.find('mantle.party.Organization').condition('partyId',org).one()?.organizationName ?: org
def formatNumber={BigInteger n -> n.toString().padLeft(5,'0')}
def legacyLabels=[Issued:'Sale issued',Held:'Held (parked)',Incomplete:'Incomplete cart',Voided:'Voided']
groups.keySet().sort().each { prefix ->
    def rows=groups[prefix],ordinals=rows.collect { new BigInteger(it.n) },mn=ordinals.min(),mx=ordinals.max()
    def sequenceGaps=[]
    if (auditComplete && mx>mn) {
            def occupied=(occupiedByPrefix[prefix] ?: []).findAll { it>=mn && it<=mx }
            BigInteger previous=null
            occupied.each { n ->
                if (previous!=null && n>previous+1) sequenceGaps.add([prefix:prefix,first:(previous+1).toString(),last:(n-1).toString(),count:(n-previous-1).toString()])
                previous=n
            }
    }
    gaps.addAll(sequenceGaps)
    def gapCount=sequenceGaps.inject(0G) { sum,g ->sum+new BigDecimal(g.count) }
    def sales=rows.findAll { it.auditStatus=='Issued' && it.type=='Sale' }.sum { it.grandTotal } ?: 0G
    grandSalesValue+=sales
    seqList.add([orgName:company,prefix:prefix,rangeText:formatNumber(mn)+' to '+formatNumber(mx),total:rows.size()+gapCount,
        sale:rows.count { it.auditStatus=='Issued' },held:rows.count { it.auditStatus=='Held' },inc:rows.count { it.auditStatus=='Incomplete' },
        voided:rows.count { it.auditStatus=='Voided' },gap:auditComplete ? gapCount : null,salesValue:sales,note:auditComplete ? 'Unused numbers verified across the company; ranges are summarized.' : 'Unused-number audit unavailable; see scope/limit note.'])
}
gaps.each { gap ->
    def range=gap.first==gap.last ? formatNumber(new BigInteger(gap.first)) : formatNumber(new BigInteger(gap.first))+'–'+formatNumber(new BigInteger(gap.last))
    reg.add([key:'gap:'+gap.prefix+'/'+gap.first,bill:gap.prefix+'/'+range,sequence:gap.prefix,date:'',time:'',status:'Unused',
        count:gap.count,total:null,ref:null,reason:'No transaction is recorded for these '+gap.count+' numbers in this company. Range between bills in the selected date window; no issue date or shop is attributed.'])
}
registerList=reg.findAll { viewMode!='gaps' || it.status=='Unused' }.collect { row ->
    [orgName:company,fullNumber:row.bill,statusLabel:row.status=='Unused' ? 'UNUSED - '+row.count+' number(s)' : (legacyLabels[row.status] ?: row.status),
     entryDate:row.stamp,amount:row.total]
}
def currency=ec.entity.find('zenith.erp.base.CompanySettings').condition([organizationPartyId:org,settingKey:'CURRENCY_UOM_ID']).one()?.settingValue ?: 'INR'
workspace=[tx:tx.collect { row ->row.findAll { key,value ->key!='stamp' } },reg:reg.collect { row ->row.findAll { key,value ->key!='stamp' } },gaps:gaps,
    scope:company,shop:scope.activeShopName ?: 'All permitted shops',completeScope:auditComplete,
    auditNote:!canAudit ? 'Unused-number audit requires full operator history; transaction access remains scoped.' : !auditComplete ? 'Sequence occupancy exceeds 10,000 records. Unused-number audit is unavailable; no unused numbers are inferred.' : 'Unused ranges are checked against every shop in this company; no shop or date is assigned to a gap.',
    fromDate:first.toString(),thruDate:last.toString(),periodLabel:periodLabel,currency:currency,
    storageKey:'ideaerp-pos-register:'+org+':'+ec.user.userId,
    terminals:tx.collectEntries { [(it.terminalId):[id:it.terminalId,name:it.terminal]] }.values().sort { it.name },sequences:groups.keySet().sort()]
