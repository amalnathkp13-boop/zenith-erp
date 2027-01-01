import org.moqui.entity.EntityCondition
import groovy.json.JsonOutput
import groovy.json.JsonSlurper
import java.math.RoundingMode
import java.sql.Timestamp

// All reads and writes stay in the authorized organization, including administrator previews.
def call = { String name, Map args -> ec.service.sync().name(name).parameters(args).call() }
def scope = call('zenith.sales.SalesAccessServices.get#AuthorizedActiveOrganization', [:])
def orgId = scope.activeOrgId
if (!orgId) { ec.message.addError('Select an organization before opening Sales invoices.'); return }
def permission = call('zenith.base.SecurityServices.check#ModuleWriteAccess', [moduleId:'sales'])
def readJson = { String value -> value ? new JsonSlurper().parseText(value) : [:] }
def r = { value -> ((value ?: 0) as BigDecimal).setScale(2, RoundingMode.HALF_UP) }
def date = { value -> value ? ec.l10n.format(value, 'yyyy-MM-dd') : '' }
def partyName = { p -> p?.organizationName ?: ([p?.firstName,p?.lastName].findAll { it }.join(' ') ?: p?.partyId ?: '') }
def contactDetails = { ids ->
    def rows=[:]
    if(!ids)return rows
    def emails=ec.entity.find('mantle.party.contact.PartyContactMechInfo').condition('partyId','in',ids).condition('contactMechTypeEnumId','CmtEmailAddress').conditionDate('fromDate','thruDate',ec.user.nowTimestamp).orderBy('-fromDate').limit(1000).list().groupBy { it.partyId }
    def phones=ec.entity.find('mantle.party.contact.PartyContactMechTelecomNumber').condition('partyId','in',ids).conditionDate('fromDate','thruDate',ec.user.nowTimestamp).orderBy('-fromDate').limit(1000).list().groupBy { it.partyId }
    def addresses=ec.entity.find('mantle.party.contact.PartyContactMechPostalAddress').condition('partyId','in',ids).conditionDate('fromDate','thruDate',ec.user.nowTimestamp).orderBy('-fromDate').limit(1000).list().groupBy { it.partyId }
    ids.each { id ->
        def address=addresses[id]?.first()
        rows[id]=[email:emails[id]?.first()?.infoString ?: '',phone:phones[id]?.first()?.contactNumber ?: '',address:address ? [address.address1,address.address2,address.city,address.postalCode].findAll { it }.join(', ') : '']
    }
    rows
}

def org = ec.entity.find('mantle.party.PartyDetail').condition('partyId',orgId).one()
def taxReg = call('zenith.tax.TaxServices.get#PartyTaxRegistration',[partyId:orgId])
def gstin = { v -> def text=v?.toString()?.trim(); text ==~ /[0-9]{2}[A-Z0-9]{13}/ ? text : '' }
def stateCode = { v -> def text=v?.toString()?.trim(); text ==~ /[0-9]{2}/ ? text : '' }
def supplierGstin = gstin(taxReg?.registrationNumber)
def supplierState = supplierGstin?.take(2) ?: stateCode(taxReg?.regionGeoId)
// Lookup failure must not disable the editor or turn an unknown price into a free item.
// Isolate optional read errors from the caller's transaction; writes always fail normally.
def optionalLookup = { String name, Map args ->
    ec.message.pushErrors()
    try {
        def value=ec.service.sync().name(name).parameters(args).requireNewTransaction(true).call()
        ec.message.hasError() ? [:] : value
    } catch (org.moqui.service.ServiceException ignored) { [:] }
    finally { ec.message.clearErrors();ec.message.popErrors() }
}
def lineEditReason = { invoice ->
    if(ec.entity.find('mantle.order.OrderItemBilling').condition('invoiceId',invoice.invoiceId).limit(1).count())
        return 'This invoice is linked to an order. Continue in its original Sales order invoice workflow to preserve billing links.'
    def items=ec.entity.find('mantle.account.invoice.InvoiceItem').condition('invoiceId',invoice.invoiceId).limit(5001).list()
    if(items.any { it.itemTypeEnumId!='ItemProduct' || it.parentItemSeqId || it.parentInvoiceId || it.parentInvoiceItemSeqId })
        return 'This invoice contains linked or adjustment lines. Continue in its original invoice workflow.'
    ''
}
def paymentsFor = { inv, notes=[] -> ec.entity.find('mantle.account.payment.Payment').condition('forInvoiceId','in',[inv.invoiceId]+notes.collect { it.invoiceId }).condition('toPartyId',orgId).condition('statusId','not-in',['PmntCancelled','PmntVoid','PmntDeclined']).orderBy('effectiveDate,paymentId').limit(500).list() }
// A changed bill keeps its issued invoice and gets linked credit or debit notes; what it is "now" is derived from them.
def issuedStatuses=['InvoiceFinalized','InvoiceSent','InvoiceAcked','InvoiceApproved','InvoicePmtRecvd']
def docTotal = { v -> r((v.invoiceTotal ?: 0)+(v.roundOffAmount ?: 0)) }
def openAmount = { v -> v.statusId in ['InvoicePmtRecvd','InvoiceCancelled','InvoiceWriteOff'] ? r(0) : r(docTotal(v)-(v.appliedPaymentsTotal ?: 0)).max(r(0)) }
def isCredit = { note -> note.invoiceTypeEnumId=='InvoiceSalesReturn' }
def changeOf = { note -> readJson(note.salesWorkspaceJson).change }
def notesFor = { ids -> ids ? ec.entity.find('mantle.account.invoice.Invoice').condition('fromPartyId',orgId).condition('originalInvoiceId','in',ids)
    .condition('invoiceTypeEnumId','in',['InvoiceSalesReturn','InvoiceSalesDebit']).condition('statusId','not-in',['InvoiceInProcess','InvoiceCancelled','InvoiceWriteOff'])
    .orderBy('invoiceDate,invoiceId').limit(5000).list() : [] }
def itemsFor = { id -> ec.entity.find('mantle.account.invoice.InvoiceItem').condition('invoiceId',id).orderBy('invoiceItemSeqId').limit(5000).list() }
def taxRate = { item -> (item.cgstRate ?: 0)+(item.sgstRate ?: 0)+(item.igstRate ?: 0) }
def lineTaxable = { quantity,rate,discount -> def gross=r(quantity*rate);r(gross-r(gross*(discount ?: 0)/100)) }
def orderLinked = { inv -> ec.entity.find('mantle.order.OrderItemBilling').condition('invoiceId',inv.invoiceId).limit(1).count()>0 }
def dueNow = { inv,notes ->
    // A credit made by hand is not applied yet: take it off everything still owed, as applyCredit does on payment.
    def byHand=notes.findAll { isCredit(it) && !changeOf(it) }.sum { openAmount(it) } ?: 0
    r(openAmount(inv)+(notes.findAll { !isCredit(it) }.sum { openAmount(it) } ?: 0)-byHand).max(r(0))
}
// A change can leave the invoice row alone and only add or pay a note, so the notes are part of the version.
def versionOf = { inv,notes -> ([inv.lastUpdatedStamp?.time]+(inv.statusId!='InvoiceInProcess' && notes ? [notes.size(),notes.collect { it.lastUpdatedStamp?.time ?: 0 }.max()] : [])).join('-') }
// Payments made by Accounting or a payment link have their own books; only plain bill payments can be corrected here.
def lockedPayment = { payments -> payments.any { it.statusId!='PmntPromised' || it.paymentInstrumentEnumId=='PiWireTransfer' || ec.entity.find('mantle.account.payment.PaymentApplication').condition('paymentId',it.paymentId).limit(1).count() ||
    ec.entity.find('zenith.erp.accounting.OwnerMoneyRecord').condition('organizationPartyId',orgId).condition('paymentId',it.paymentId).limit(1).disableAuthz().count() } }
def changeBlock = { inv,items,notes ->
    boolean gstFree=inv.isReverseCharge=='Y' || ((inv.isExport=='Y' || inv.isSezSupply=='Y') && inv.isWithPayment!='Y')
    if(notes.any { !changeOf(it) }) return 'This bill has a credit or debit note made by hand. Open the note from History to change it.'
    if(items.any { it.itemTypeEnumId!='ItemProduct' || it.parentItemSeqId || it.parentInvoiceId || it.isTaxInclusive=='Y' ||
        (it.taxableAmount!=null && (it.taxableAmount-lineTaxable(it.quantity ?: 1,it.amount ?: 0,it.discountPercent)).abs()>0.01) || // The note repeats the line's GST, so what was billed must be what its rate gives.
        ((it.totalTaxAmount ?: 0)-((gstFree || (it.gstSupplyType ?: 'Taxable')!='Taxable') ? 0 : lineTaxable(it.quantity ?: 1,it.amount ?: 0,it.discountPercent)*taxRate(it)/100)).abs()>0.02 })
        return 'The items of this older bill cannot be changed here. Make a credit or debit note from More.'
    ''
}
def customerMap=[:],posMap=[:],shopMap=[:],noteMap=[:]
def prepareRecords = { invoices ->
    def ids=invoices.collect { it.invoiceId },buyers=invoices.collect { it.toPartyId }.findAll { it } as Set,shops=invoices.collect { it.facilityId }.findAll { it } as Set
    customerMap=buyers ? ec.entity.find('mantle.party.PartyDetail').condition('partyId','in',buyers).limit(buyers.size()).list().collectEntries { [(it.partyId):it] } : [:]
    posMap=ids ? ec.entity.find('zenith.erp.pos.PosTransaction').condition('organizationPartyId',orgId).condition('linkedInvoiceId','in',ids).limit(ids.size()).list().collectEntries { [(it.linkedInvoiceId):it] } : [:]
    shopMap=shops ? ec.entity.find('mantle.facility.Facility').condition('ownerPartyId',orgId).condition('facilityId','in',shops).limit(shops.size()).list().collectEntries { [(it.facilityId):it] } : [:]
    noteMap=notesFor(invoices.findAll { it.statusId!='InvoiceInProcess' }.collect { it.invoiceId }).groupBy { it.originalInvoiceId }
}

def posFor = { inv -> ec.entity.find('zenith.erp.pos.PosTransaction').condition('organizationPartyId',orgId).condition('linkedInvoiceId',inv.invoiceId).one() }
def record = { invoiceValue, boolean detail ->
    def inv=invoiceValue.getMap()
    def meta = readJson(inv.salesWorkspaceJson)
    def customer = customerMap[inv.toPartyId]
    def pos = posMap[inv.invoiceId]
    def total = r((inv.invoiceTotal ?: 0)+(inv.roundOffAmount ?: 0))
    def applied = r(inv.appliedPaymentsTotal)
    def eventRows = detail ? ec.entity.find('zenith.erp.sales.InvoiceWorkspaceEvent').condition('organizationPartyId',orgId).condition('invoiceId',inv.invoiceId).orderBy('-eventDate,-eventId').limit(500).list() : []
    def lineMetadata=(meta.lines ?: []).collectEntries { [(it.key):it] }
    def paymentMethods=eventRows.findAll { it.paymentId != null }.collectEntries { [(it.paymentId):it.paymentMethod] }
    def notes=noteMap[inv.invoiceId] ?: [],changes=notes.collectMany { note -> (changeOf(note)?.lines ?: []) }.groupBy { it.key }
    def noteItems=detail && notes ? ec.entity.find('mantle.account.invoice.InvoiceItem').condition('invoiceId','in',notes.collect { it.invoiceId }).limit(5000).list().groupBy { it.parentInvoiceItemSeqId } : [:]
    def creditIds=notes.findAll { isCredit(it) }.collect { it.invoiceId } as Set
    def items=detail ? itemsFor(inv.invoiceId) : []
    def lines = items.collect { itemValue ->
        def item=itemValue.getMap()
        def extra = lineMetadata[item.invoiceItemSeqId] ?: [:]
        extra + [key:item.invoiceItemSeqId,product:item.productId ?: '',description:item.description ?: '',hsn:item.hsnSacCode ?: item.productTaxCode ?: '',uqc:item.uqcCode ?: '',
            qty:item.quantity ?: 1,rate:item.amount ?: 0,discount:item.discountPercent ?: 0,tax:(item.cgstRate ?: 0)+(item.sgstRate ?: 0)+(item.igstRate ?: 0),gstSupplyType:item.gstSupplyType ?: 'Taxable',
            manualRate:true,manualBaseRate:((item.amount ?: 0)/(extra.unitFactor ?: 1)),unitId:extra.unitId ?: 'base',unitFactor:extra.unitFactor ?: 1,unitLabel:extra.unitLabel ?: 'Unit',salesMode:extra.salesMode ?: 'RETAIL',appliedMode:extra.salesMode ?: 'RETAIL',autoWholesale:false,
            savedTotal:r((item.taxableAmount != null ? item.taxableAmount : (item.quantity ?: 1)*(item.amount ?: 0))+(item.totalTaxAmount ?: 0))]
    }
    lines.each { line ->
        line.nowQty=line.qty+(changes[line.key]?.sum { it.qtyDelta as BigDecimal } ?: 0)
        line.nowRate=line.rate+(changes[line.key]?.sum { it.rateDelta as BigDecimal } ?: 0)
        line.nowTotal=line.nowQty ? line.savedTotal+(noteItems[line.key]?.sum { r((it.taxableAmount ?: 0)+(it.totalTaxAmount ?: 0))*(it.invoiceId in creditIds ? -1 : 1) } ?: 0) : r(0)
    }
    def debits=notes.findAll { !isCredit(it) }
    applied=r(applied+(debits.sum { it.appliedPaymentsTotal ?: 0 } ?: 0)-(notes.findAll { isCredit(it) }.sum { it.appliedPaymentsTotal ?: 0 } ?: 0))
    def payRows=detail && !pos ? paymentsFor(inv,debits) : []
    def ps = detail ? payRows.collect { payment -> [amount:payment.amount,method:paymentMethods[payment.paymentId] ?: [PiCash:'Cash',PiCreditCard:'Card',PiBankAccount:'Bank transfer',PiOther:'Other'][payment.paymentInstrumentEnumId] ?: 'Other',reference:payment.paymentRefNum ?: '',date:date(payment.effectiveDate)] } : []
    if (pos && detail) {
        def posPayments=ec.entity.find('zenith.erp.pos.PosPayment').condition('transactionId',pos.transactionId).limit(500).list()
        ps=posPayments.collect { [amount:it.amount,method:it.paymentMethod ?: '',reference:it.referenceNumber ?: it.digitalTransactionId ?: '',date:date(it.paymentDate)] }
        if (!applied) applied=r(posPayments.sum { it.amount ?: 0 } ?: 0)
    }
    def status = inv.statusId == 'InvoiceInProcess' ? 'OrderProposed' : inv.statusId == 'InvoiceCancelled' ? 'OrderCancelled' : 'OrderPlaced'
    def shop = shopMap[inv.facilityId]
    boolean issued=inv.statusId in issuedStatuses
    def history=[]
    if(detail) {
        def userIds=eventRows.collect { it.operatorUserId }.findAll { it } as Set
        def users=userIds ? ec.entity.find('moqui.security.UserAccount').condition('userId','in',userIds).limit(500).disableAuthz().list().collectEntries { [(it.userId):it.userFullName ?: it.username] } : [:]
        def noteInfo={ note -> [id:note.invoiceId,ref:note.gstInvoiceNumber ?: note.invoiceId,kind:isCredit(note) ? 'credit' : 'debit',total:docTotal(note)] }
        def signed={ rows -> rows.sum { docTotal(it)*(isCredit(it) ? -1 : 1) } }
        history=eventRows.findAll { it.eventType!='save' }.collect { row ->
            def made=row.requestId ? notes.findAll { changeOf(it)?.requestId==row.requestId } : [],change=made ? changeOf(made.first()) : null
            [type:row.eventType,text:row.detail,reason:change?.reason ?: '',amount:made ? signed(made) : null,notes:made.collect(noteInfo),link:change?.link ?: (row.eventType=='moved' ? meta.movedFrom : null),
                time:row.eventDate?.toInstant()?.toString(),user:users[row.operatorUserId] ?: '']
        }
        notes.findAll { !changeOf(it) }.each { note -> history.add([type:'note',text:(isCredit(note) ? 'Credit note ' : 'Debit note ')+(note.gstInvoiceNumber ?: note.invoiceId),reason:note.invoiceMessage ?: '',amount:signed([note]),notes:[noteInfo(note)],time:note.invoiceDate?.toInstant()?.toString(),user:'']) }
        // Payments recorded before this history existed, and notes someone started by hand but did not finish.
        payRows.findAll { !(it.paymentId in paymentMethods.keySet()) }.each { row -> history.add([type:'payment',text:'Payment recorded: '+([PiCash:'Cash',PiCreditCard:'Card',PiBankAccount:'Bank transfer'][row.paymentInstrumentEnumId] ?: 'Other')+' '+row.amount,reason:'',notes:[],time:row.effectiveDate?.toInstant()?.toString(),user:'']) }
        if(issued) ec.entity.find('mantle.account.invoice.Invoice').condition('fromPartyId',orgId).condition('originalInvoiceId',inv.invoiceId).condition('invoiceTypeEnumId','in',['InvoiceSalesReturn','InvoiceSalesDebit']).condition('statusId','InvoiceInProcess').limit(100).list()
            .each { note -> history.add([type:'draftNote',text:(isCredit(note) ? 'Credit note ' : 'Debit note ')+(note.gstInvoiceNumber ?: note.invoiceId),reason:'',notes:[noteInfo(note)],time:note.invoiceDate?.toInstant()?.toString(),user:'']) }
        history=history.sort { a,b -> (b.time ?: '') <=> (a.time ?: '') }
    }
    [id:inv.invoiceId,version:versionOf(inv,notes),ref:inv.gstInvoiceNumber ?: inv.customInvoiceNumber ?: (detail && inv.statusId=='InvoiceInProcess' ? '' : inv.invoiceId),type:'INVOICE',status:status,actualStatus:inv.statusId,
        source:pos ? 'POS' : 'Sales',lineEditReason:detail ? lineEditReason(inv) : '',revision:1,customer:inv.toPartyId,customerSnapshot:(meta.customerSnapshot ?: [name:partyName(customer)]) + [gstin:gstin(inv.buyerGstin),state:stateCode(inv.placeOfSupplyStateCode) ?: gstin(inv.buyerGstin)?.take(2) ?: supplierState],
        currencyUomId:inv.currencyUomId,date:date(inv.invoiceDate),valid:date(inv.dueDate),docType:inv.documentType ?: 'Tax Invoice',facilityId:inv.facilityId ?: '',shop:shop?.facilityName ?: partyName(org),
        payment:meta.payment ?: '',freight:meta.freight ?: '',note:inv.invoiceMessage ?: '',meta:['supplier-gstin':gstin(inv.supplierGstin), 'place-supply':inv.placeOfSupplyStateCode ?: '', 'sez-supply':inv.isSezSupply=='Y','export-paid':inv.isWithPayment=='Y','lut-no':inv.lutBondNumber ?: '', 'shipping-no':inv.shippingBillNumber ?: '',irn:inv.einvoiceId ?: '',eway:inv.ewayBillId ?: '',transporter:inv.transporterId ?: '',vehicle:inv.vehicleNumber ?: '',docket:inv.lrNumber ?: ''],
        taxEnabled:meta.taxEnabled != false,rcm:inv.isReverseCharge=='Y',export:inv.isExport=='Y',printFormat:meta.printFormat ?: 'pdf',lines:lines,payments:ps,paidAmount:applied,
        cancellation:meta.cancellation,activity:eventRows.collect { [text:it.detail,time:it.eventDate?.toInstant()?.toString()] },loaded:detail,
        nowTotal:r(total+(notes.sum { docTotal(it)*(isCredit(it) ? -1 : 1) } ?: 0)),due:pos ? r(total-applied).max(r(0)) : inv.statusId=='InvoiceCancelled' ? r(0) : dueNow(inv,notes),history:history,
        changeBlock:detail && issued ? (pos ? 'Change this bill in POS.' : changeBlock(inv,items,notes)) : '',moveBlock:!(detail && issued && !pos) ? '' : orderLinked(inv) ? 'This bill came from a sales order, so its customer cannot be changed here.' : inv.isSezSupply=='Y' ? 'This is an SEZ bill, so its customer cannot be changed here.' : '',
        serverTotals:[gross:r((inv.totalTaxableAmount ?: total-(inv.totalTaxAmount ?: 0))+(detail ? lines.sum { r(it.qty*it.rate*it.discount/100) } ?: 0 : 0)),discount:detail ? lines.sum { r(it.qty*it.rate*it.discount/100) } ?: 0 : 0,taxable:r(inv.totalTaxableAmount ?: total-(inv.totalTaxAmount ?: 0)),cgst:r(inv.totalCgst),sgst:r(inv.totalSgst),igst:r(inv.totalIgst),total:total,units:detail ? lines.sum { it.qty } ?: 0 : 0,zero:!(inv.totalTaxAmount ?: 0),interstate:(inv.totalIgst ?: 0)>0,lines:lines.collect { [total:it.savedTotal] }]]
}
def ownedInvoice = { id, boolean lock ->
    def access=call('zenith.sales.SalesAccessServices.assert#RecordOrgAccess',[entityName:'mantle.account.invoice.Invoice',idField:'invoiceId',idValue:id ?: '__NONE__',orgField:'fromPartyId'])
    if (!access.allowed) return null
    def find=ec.entity.find('mantle.account.invoice.Invoice').condition('invoiceId',id ?: '__NONE__').condition('fromPartyId',orgId).condition('invoiceTypeEnumId','InvoiceSales')
    if (lock) find.forUpdate(true)
    // PK lookups may use a cached record: verify the returned owner and type as well.
    def value=find.one()
    value?.fromPartyId==orgId && value.invoiceTypeEnumId=='InvoiceSales' ? value : null
}
// Bill change helpers. Applied and unpaid totals are set directly for the reason given in record#InvoicePayment.
def lockedDoc = { id -> ec.entity.find('mantle.account.invoice.Invoice').condition('invoiceId',id).condition('fromPartyId',orgId).forUpdate(true).one() }
def settle = { id,amount ->
    def doc=lockedDoc(id),applied=r((doc.appliedPaymentsTotal ?: 0)+amount),left=r(docTotal(doc)-applied)
    doc.appliedPaymentsTotal=applied;doc.unpaidTotal=left
    if(left<=0)doc.statusId='InvoicePmtRecvd' else if(doc.statusId=='InvoicePmtRecvd')doc.statusId='InvoiceFinalized'
    doc.update()
}
// Credit first lowers what the bill still owes, then what its debit notes owe. The rest was given back in cash.
def applyCredit = { invId,noteIds ->
    def targets=[invId]+notesFor([invId]).findAll { !isCredit(it) }.collect { it.invoiceId }
    noteIds.each { noteId -> targets.each { target ->
        def amount=openAmount(lockedDoc(noteId)).min(openAmount(lockedDoc(target)))
        if(amount>0){settle(target,amount);settle(noteId,amount)}
    } }
}
def reversePayment = { payment -> call('update#mantle.account.payment.Payment',[paymentId:payment.paymentId,statusId:'PmntCancelled']);if(!ec.message.hasError())settle(payment.forInvoiceId,-payment.amount) }
def makeNote = { inv,boolean credit,rows,Map change,exactTotal,most=null ->
    def now=ec.user.nowTimestamp,docType=credit ? 'Credit Note' : 'Debit Note'
    def copied=['toPartyId','facilityId','buyerGstin','supplierGstin','supplierStateCode','placeOfSupplyStateCode','isExport','isSezSupply','isWithPayment','isReverseCharge','lutBondNumber'].collectEntries { [(it):inv.get(it)] }
    def noteId=call('create#mantle.account.invoice.Invoice',copied+[invoiceTypeEnumId:credit ? 'InvoiceSalesReturn' : 'InvoiceSalesDebit',statusId:'InvoiceInProcess',fromPartyId:orgId,originalInvoiceId:inv.invoiceId,documentType:docType,
        invoiceMessage:change.legalReason,invoiceDate:now,currencyUomId:inv.currencyUomId ?: 'INR'])?.invoiceId
    // Same number series as CreateCreditNote.
    def fy=call('zenith.base.LocalizationServices.get#FinancialYearDates',[organizationPartyId:orgId,referenceDate:java.sql.Date.valueOf(ec.l10n.format(now,'yyyy-MM-dd'))])
    if(ec.message.hasError())return null
    def start=ec.l10n.format(fy.fyStartDate,'yy'),end=ec.l10n.format(fy.fyEndDate,'yy'),prefix=start+(start!=end ? '-'+end : '')
    call('update#mantle.account.invoice.Invoice',[invoiceId:noteId,gstInvoiceNumber:(credit ? 'CN' : 'DN')+'/'+prefix+'/'+noteId,financialYearPrefix:prefix,
        salesWorkspaceJson:JsonOutput.toJson([change:change.findAll { it.key!='legalReason' }+[lines:rows.collect { [key:it.item.invoiceItemSeqId,qtyDelta:it.qtyDelta,rateDelta:it.rateDelta] }]])])
    rows.eachWithIndex { row,index ->
        def item=row.item,taxable=lineTaxable(row.qty,row.rate,item.discountPercent)
        call('create#mantle.account.invoice.InvoiceItem',[invoiceId:noteId,invoiceItemSeqId:String.format('%05d',index+1),parentInvoiceId:inv.invoiceId,parentInvoiceItemSeqId:item.invoiceItemSeqId,itemTypeEnumId:'ItemSales',productId:item.productId,
            description:item.description,quantity:row.qty,amount:row.rate,productTaxCode:item.productTaxCode,hsnSacCode:item.hsnSacCode,uqcCode:item.uqcCode,gstSupplyType:item.gstSupplyType ?: 'Taxable',discountPercent:item.discountPercent ?: 0,
            discountAmount:r(r(row.qty*row.rate)-taxable),taxableAmount:taxable,totalTaxAmount:0,cgstRate:0,sgstRate:0,igstRate:taxRate(item),cgstAmount:0,sgstAmount:0,igstAmount:0])
    }
    if(ec.message.hasError())return null
    call('zenith.sales.SalesLineServices.refresh#DraftInvoiceTaxes',[invoiceId:noteId])
    if(ec.message.hasError())return null
    def note=lockedDoc(noteId)
    if((note.totalTaxAmount ?: 0)>0 && ((note.totalIgst ?: 0)>0)!=((inv.totalIgst ?: 0)>0)){ec.message.addError('The GST type of this bill no longer matches your company details. Make the note by hand from More.');return null}
    // Bills in whole rupees get notes in whole rupees; returning everything ends at exactly zero.
    def grand=r(note.invoiceTotal),target=exactTotal!=null ? exactTotal : docTotal(inv).stripTrailingZeros().scale()<=0 ? grand.setScale(0,RoundingMode.HALF_UP) : grand
    if(most!=null)target=target.min(most) // rounding must not take the bill below zero
    if(docTotal(note)!=target)call('update#mantle.account.invoice.Invoice',[invoiceId:noteId,roundOffAmount:target-grand,unpaidTotal:target,
        amountInWords:call('zenith.base.LocalizationServices.convert#AmountToWords',[amount:target,currencyUomId:note.currencyUomId,organizationPartyId:orgId])?.amountInWords])
    call('update#mantle.account.invoice.Invoice',[invoiceId:noteId,statusId:'InvoiceFinalized'])
    ec.message.hasError() ? null : noteId
}
def event = { inv, String type, String text, String requestId, Map receipt=[:] ->
    call('create#zenith.erp.sales.InvoiceWorkspaceEvent',[organizationPartyId:orgId,invoiceId:inv.invoiceId,eventType:type,detail:text,eventDate:ec.user.nowTimestamp,operatorUserId:ec.user.userId,requestId:requestId]+receipt)
}
if (workspaceAction == 'read') {
    if (invoiceId) {
        def inv=ownedInvoice(invoiceId,false)
        if (!inv) { ec.message.addError('Invoice not found for your organization.'); return }
        prepareRecords([inv]);result=[record:record(inv,true)]; return
    }
    Map query=[:]
    try { query=queryJson ? readJson(queryJson) as Map : [:] } catch(Exception ignored) { query=[:] }
    def resource=query.resource ?: 'boot'
    if(!(resource in ['boot','register','products','customer','price'])){ec.message.addError('Unknown invoice lookup.');return}
    if(resource=='price') {
        // Prices load lazily for the one product being added, instead of calculate#Price per catalog row.
        def owned=ec.entity.find('mantle.product.Product').condition('productId',query.productId?.toString() ?: '__NONE__').condition('ownerPartyId',orgId).one()
        if(!owned || owned.ownerPartyId!=orgId){ec.message.addError('Choose products from your organization.');return}
        result=[productId:owned.productId,unitPrice:optionalLookup('zenith.pricing.PricingServices.calculate#Price',[organizationPartyId:orgId,productId:owned.productId,quantity:1,currencyUomId:'INR']).unitPrice]
        return
    }
    if(resource=='register' || resource=='boot') {
        def find=ec.entity.find('mantle.account.invoice.Invoice')
        find.makeEntityDynamicView().addMemberEntity('INV','mantle.account.invoice.Invoice',null,null,null).addAliasAll('INV',null).addAlias('INV','lastUpdatedStamp')
            .addMemberEntity('BUY','mantle.party.Organization','INV',true,[toPartyId:'partyId'])
            .addAlias('BUY','buyerOrgName','organizationName',null)
            .addMemberEntity('PERSON','mantle.party.Person','INV',true,[toPartyId:'partyId']).addAlias('PERSON','buyerFirstName','firstName',null).addAlias('PERSON','buyerLastName','lastName',null)
            .addMemberEntity('POS','zenith.erp.pos.PosTransaction','INV',true,[invoiceId:'linkedInvoiceId',fromPartyId:'organizationPartyId'])
            .addAlias('POS','posTransactionId','transactionId',null)
        find.condition('fromPartyId',orgId).condition('invoiceTypeEnumId','InvoiceSales')
        def cf=ec.entity.conditionFactory
        def like={field,value -> cf.makeCondition(field,EntityCondition.LIKE,'%'+value+'%').ignoreCase()}
        if(query.search) find.condition(cf.makeCondition(['gstInvoiceNumber','customInvoiceNumber','buyerOrgName','buyerFirstName','buyerLastName','buyerGstin'].collect { like(it,query.search.toString().take(100)) },EntityCondition.OR))
        if(query.ref)find.condition(like('gstInvoiceNumber',query.ref.toString().take(100)))
        if(query.customer)find.condition('toPartyId',query.customer)
        if(query.status=='OrderProposed')find.condition('statusId','InvoiceInProcess')
        if(query.status=='OrderCancelled')find.condition('statusId','InvoiceCancelled')
        if(query.status=='OrderPlaced')find.condition('statusId','not-in',['InvoiceInProcess','InvoiceCancelled'])
        if(query.source=='POS')find.condition('posTransactionId','not-equals',null)
        if(query.source=='Sales')find.condition('posTransactionId',null)
        ['from','to'].each { key ->
            if(query[key]) {
                def day
                try {day=java.time.LocalDate.parse(query[key].toString())}catch(Exception ignored){day=java.time.LocalDate.now()}
                find.condition('invoiceDate',key=='from' ? 'greater-equals':'less',Timestamp.valueOf((key=='to' ? day.plusDays(1):day).toString()+' 00:00:00'))
            }
        }
        def count=find.count()
        def requestedLimit
        try{requestedLimit=query.pageSize as Integer}catch(Exception ignored){requestedLimit=10}
        def limit=[10,20,50,100].contains(requestedLimit) ? requestedLimit : 10
        def page
        try {page=Math.max(1,Math.min((query.page ?: 1) as int,Math.max(1,Math.ceil(count/(double)limit) as int)))}catch(Exception ignored){page=1}
        def sort=[ref:'gstInvoiceNumber',date:'invoiceDate',total:'invoiceTotal'][query.sort] ?: 'invoiceDate'
        def rows=find.orderBy((query.direction==1 ? '':'-')+sort+',-lastUpdatedStamp,-invoiceId').offset((page-1)*limit).limit(limit).list()
        prepareRecords(rows)
        result=[records:rows.collect {record(it,false)},recordCount:count,page:page,pageSize:limit]
        if(resource=='register')return
    }
    def customerFind=ec.entity.find('mantle.party.PartyDetailAndRole').condition('ownerPartyId',orgId).condition('roleTypeId','Customer').distinct(true)
    if(query.customerId)customerFind.condition('partyId',query.customerId)
    def customerRows=resource in ['boot','customer'] ? customerFind.orderBy('organizationName,firstName,partyId').limit(100).list() : []
    def contacts=contactDetails(customerRows.collect {it.partyId})
    // One batched read of what get#PartyTaxRegistration returns for an Indian GSTIN: the first active, effective
    // TaxRegistration in its order, else the party's active IndiaGstin (the state then comes from the GSTIN prefix).
    def customerIds=customerRows.collect {it.partyId},regs=[:]
    if(customerIds) {
        ec.entity.find('zenith.erp.tax.TaxRegistration').condition('partyId','in',customerIds).condition('registrationTypeEnumId','TrtGstin').condition('isActive','Y')
            .conditionDate('effectiveFrom','effectiveThru',ec.user.nowTimestamp).orderBy('-isDefault,-isPrimary,-effectiveFrom,registrationId').limit(1000).list()
            .findAll { !it.countryGeoId || it.countryGeoId=='IND' }.each { if(!regs.containsKey(it.partyId)) regs[it.partyId]=[registrationNumber:it.registrationNumber,regionGeoId:it.regionGeoId] }
        def unregistered=customerIds.findAll { !regs[it]?.registrationNumber }
        if(unregistered) ec.entity.find('zenith.erp.india.IndiaGstin').condition('partyId','in',unregistered).condition('isActive','Y').orderBy('-lastUpdatedStamp').limit(1000).disableAuthz().list()
            .groupBy { it.partyId }.each { id, rows -> regs[id]=[registrationNumber:rows[0].gstin,regionGeoId:regs[id]?.regionGeoId ?: rows[0].stateCode] }
    }
    def customers=customerRows.collectEntries { p ->
        def reg=regs[p.partyId]
        [(p.partyId):([name:partyName(p),gstin:gstin(reg?.registrationNumber),state:gstin(reg?.registrationNumber)?.take(2) ?: stateCode(reg?.regionGeoId) ?: supplierState]+(contacts[p.partyId] ?: [:]))]
    }
    if(resource=='customer'){result=[customers:customers];return}
    def products=ec.entity.find('mantle.product.Product').condition('ownerPartyId',orgId)
    if(query.productIds instanceof List)products.condition('productId','in',query.productIds.take(500) ?: ['__NONE__'])
    if(query.term){def cf=ec.entity.conditionFactory;products.condition(cf.makeCondition(['productName','pseudoId','barcode'].collect {cf.makeCondition(it,EntityCondition.LIKE,'%'+query.term.toString().take(100)+'%').ignoreCase()},EntityCondition.OR))}
    def productRows=products.orderBy('productName,productId').limit(query.productIds instanceof List ? 500 : 25).list().collect { it.getMap() }
    def ids=productRows.collect {it.productId},slabIds=productRows.collect {it.gstSlabId}.findAll {it} as Set,uomIds=productRows.collect {it.amountUomId}.findAll {it} as Set
    def slabs=slabIds ? ec.entity.find('zenith.erp.india.IndiaGstSlab').condition('gstSlabId','in',slabIds).limit(slabIds.size()).list().collectEntries {[(it.gstSlabId):it]} : [:]
    def uoms=uomIds ? ec.entity.find('moqui.basic.Uom').condition('uomId','in',uomIds).limit(uomIds.size()).list().collectEntries {[(it.uomId):it]} : [:]
    def modeRows=ec.entity.find('zenith.erp.pos.PosSalesMode').condition('organizationPartyId',orgId).condition('isActive','Y').limit(100).list()
    def modeIds=modeRows.collectEntries {[(it.salesModeId):((it.modeCode ?: it.modeName ?: '').toUpperCase())]}
    def priceRows=ids ? ec.entity.find('zenith.erp.pos.PosProductModePrice').condition('organizationPartyId',orgId).condition('productId','in',ids).limit(2500).list().groupBy {it.productId} : [:]
    def memberships=ids ? ec.entity.find('mantle.product.category.ProductCategoryMember').condition('productId','in',ids).conditionDate('fromDate','thruDate',ec.user.nowTimestamp).orderBy('productCategoryId').limit(2500).list().groupBy {it.productId} : [:]
    def categoryIds=memberships.values().flatten().collect {it.productCategoryId} as Set
    def categories=categoryIds ? ec.entity.find('mantle.product.category.ProductCategory').condition('productCategoryId','in',categoryIds).limit(categoryIds.size()).list().collectEntries {[(it.productCategoryId):it]} : [:]
    def assets=ids ? ec.entity.find('mantle.product.asset.Asset').condition('ownerPartyId',orgId).condition('productId','in',ids).limit(10001).list() : []
    boolean stockComplete=assets.size()<=10000
    def assetsByProduct=stockComplete ? assets.groupBy {it.productId} : [:]
    def lotIds=assets.collect {it.lotId}.findAll {it} as Set
    def lots=lotIds ? ec.entity.find('mantle.product.asset.Lot').condition('lotId','in',lotIds).limit(lotIds.size()).list().collectEntries {[(it.lotId):it]} : [:]
    def groups=[['all','All products']]+categories.values().collect { [it.productCategoryId,it.categoryName ?: it.productCategoryId] }
    def catalog=productRows.collect { p ->
        def uom=uoms[p.amountUomId],slab=slabs[p.gstSlabId],stocks=[:],serials=[],batches=[:]
        (assetsByProduct[p.productId] ?: []).each { asset ->
            def id=asset.facilityId ?: 'unassigned',values=stocks[id] ?: [free:0,onHand:0,reserved:0]
            values.free+=(asset.availableToPromiseTotal ?: 0);values.onHand+=(asset.quantityOnHandTotal ?: 0);stocks[id]=values
            if(asset.serialNumber)serials.add([number:asset.serialNumber,location:id,status:(asset.availableToPromiseTotal ?: 0)>0 ? 'Available':'Unavailable'])
            if(asset.lotId){def lot=lots[asset.lotId],batch=batches[asset.lotId] ?: [id:asset.lotId,code:lot?.getMap()?.lotNumber ?: asset.lotId,location:id,qty:0,expiry:date(lot?.getMap()?.expireDate)];batch.qty+=(asset.availableToPromiseTotal ?: 0);batches[asset.lotId]=batch}
        }
        def modePrices=(priceRows[p.productId] ?: []).collectEntries {[(modeIds[it.salesModeId]):it]}
        def retail=modePrices.RETAIL ?: modePrices.RTL,wholesale=modePrices.WHOLESALE ?: modePrices.WSL,custom=modePrices.CUSTOM ?: modePrices.EMPLOYEE
        def membership=memberships[p.productId]?.first(),category=membership ? categories[membership.productCategoryId] : null
        [id:p.productId,name:p.productName ?: p.productId,description:p.description ?: '',code:p.pseudoId ?: p.productId,barcode:p.barcode ?: '',group:category?.productCategoryId ?: 'all',type:p.productTypeEnumId ?: '',brand:'',mrp:retail?.price,wholesale:wholesale?.price,custom:custom?.price,threshold:wholesale?.thresholdQty ?: 0,tax:slab?.gstRate ?: 0,gstSupplyType:p.isGstExempt=='Y' ? 'Exempt':'Taxable',hsn:p.hsnCode ?: p.sacCode ?: '',uqc:p.uqcEnumId ?: '',baseUnit:uom?.abbreviation ?: 'Unit',units:[[id:'base',label:uom?.abbreviation ?: 'Unit',factor:1]],reorder:p.minimumStockLevel ?: 0,stock:stocks ?: null,batches:batches.values().toList(),serials:serials,stockComplete:stockComplete]
    }
    if(resource=='products'){result=[catalog:catalog,groups:groups];return}
    def shops=ec.entity.find('mantle.facility.Facility').condition('ownerPartyId',orgId).condition('facilityTypeEnumId','FcTpRetailStore').orderBy('facilityName,facilityId').limit(500).list().collect { [id:it.facilityId,name:it.facilityName] }
    def gstRates=ec.entity.find('zenith.erp.india.IndiaGstSlab').condition('isActive','Y').orderBy('gstRate').limit(100).list().collect { it.gstRate }.findAll { it != null }.unique { it.stripTrailingZeros() }
    result+=( [organizationId:orgId,gstRates:gstRates,userId:ec.user.userId,companyName:partyName(org),supplierState:supplierState,supplierGstin:supplierGstin,canWrite:permission.canWrite==true,customers:customers,catalog:catalog,groups:groups,shops:shops,activeShopId:ec.user.getPreference('ACTIVE_SHOP') ?: ''] )
    return
}
if (!permission.canWrite) { ec.message.addError('You have read-only access to Sales invoices.'); return }
if (!(workspaceAction in ['save','finalize','cancel','payment','amend','changePayment','changeCustomer'])) { ec.message.addError('Unknown invoice action.'); return }
Map data
try { data=readJson(payloadJson) as Map } catch (Exception ignored) { ec.message.addError('Invalid invoice request.'); return }
def inv=data.id ? ownedInvoice(data.id,true) : null
if (data.id && !inv) { ec.message.addError('Invoice not found for your organization.'); return }
if (workspaceAction in ['amend','changePayment','changeCustomer']) {
    if (!inv) { ec.message.addError('Invoice not found for your organization.'); return }
    if (!(data.requestId?.toString() ==~ /[A-Za-z0-9-]{8,64}/)) { ec.message.addError('Reload this bill and try again.'); return }
    // A repeated click or retry returns the saved result instead of changing the bill twice.
    if (ec.entity.find('zenith.erp.sales.InvoiceWorkspaceEvent').condition('organizationPartyId',orgId).condition('invoiceId',inv.invoiceId).condition('requestId',data.requestId).limit(1).count()) {
        def moved=notesFor([inv.invoiceId]).collect { changeOf(it) }.find { it?.requestId==data.requestId }?.link
        def done=moved ? ownedInvoice(moved.id,false) : inv
        prepareRecords([done]);result=[record:record(done,true)];return
    }
}
if (inv && data.version != versionOf(inv,notesFor([inv.invoiceId]))) { ec.message.addError('This invoice changed in another window. Reload it before continuing.'); return }
if (inv && posFor(inv)) { ec.message.addError('Use the original POS void, return or payment workflow for this invoice.'); return }
if (workspaceAction in ['save','finalize']) {
    if (inv && inv.statusId!='InvoiceInProcess') { ec.message.addError('Issued or cancelled invoices are read-only. Use a credit or debit note.'); return }
    if(inv) {def reason=lineEditReason(inv);if(reason){ec.message.addError(reason);return}}
    // Ownership is checked by assign#DraftInvoiceNumber below; the workspace also requires the Customer role.
    if (!data.customer || !ec.entity.find('mantle.party.PartyRole').condition('partyId',data.customer).condition('roleTypeId','Customer').one()) { ec.message.addError('Choose a customer from your organization.'); return }
    if (!(data.docType in ['Tax Invoice','Bill of Supply','Export Invoice'])) { ec.message.addError('Choose a valid invoice type.'); return }
    Timestamp invoiceDate, dueDate
    try { invoiceDate=Timestamp.valueOf(data.date+' 00:00:00');dueDate=data.valid ? Timestamp.valueOf(data.valid+' 00:00:00') : null } catch (Exception ignored) { ec.message.addError('Choose valid invoice and due dates.'); return }
    if (dueDate && dueDate.before(invoiceDate)) { ec.message.addError('Due date must be on or after the invoice date.'); return }
    def shop=data.facilityId ? ec.entity.find('mantle.facility.Facility').condition('facilityId',data.facilityId).condition('ownerPartyId',orgId).condition('facilityTypeEnumId','FcTpRetailStore').one() : null
    if (data.facilityId && (!shop || shop.ownerPartyId!=orgId || shop.facilityTypeEnumId!='FcTpRetailStore')) { ec.message.addError('Choose a shop from your organization.'); return }
    if (!(data.lines instanceof List) || data.lines.size()>500) { ec.message.addError('An invoice supports up to 500 lines.'); return }
    if (workspaceAction=='finalize' && !data.lines) { ec.message.addError('Add an item before finalizing.'); return }
    def productIds=data.lines.collect {it.product}.findAll {it} as Set
    def productsById=productIds ? ec.entity.find('mantle.product.Product').condition('ownerPartyId',orgId).condition('productId','in',productIds).limit(productIds.size()).list().collectEntries {[(it.productId):it]} : [:]
    def checked=[]
    for (line in data.lines) {
        def p=productsById[line.product]
        if (line.product && !p) { ec.message.addError('Choose products from your organization.'); return }
        if (!line.product && !line.description?.trim()) { ec.message.addError('Enter a description for custom items.'); return }
        if (line.gstSupplyType && !(line.gstSupplyType in ['Taxable','NilRated','Exempt','NonGst'])) { ec.message.addError('Choose a valid GST supply classification.'); return }
        def values=call('zenith.sales.SalesLineServices.validate#LineInput',[quantity:line.qty,unitAmount:line.rate,discountPercent:line.discount,taxPercentage:line.tax])
        if (!values.valid || ec.message.hasError()) return
        checked.add([input:line,values:values,product:p])
    }
    // Shared with CreateInvoice: org lock, customer ownership, duplicate check, creation and INV/<FY>/<id> numbering.
    def numbered=call('zenith.sales.SalesInvoiceServices.assign#DraftInvoiceNumber',[invoiceId:inv?.invoiceId,customerPartyId:data.customer,invoiceDate:invoiceDate,documentDate:java.sql.Date.valueOf(data.date),invoiceNumber:data.ref,documentType:data.docType])
    if (ec.message.hasError()) return
    inv=ownedInvoice(numbered.invoiceId,true)
    def meta=data.meta instanceof Map ? data.meta : [:]
    def buyerGstin=data.customerSnapshot?.gstin?.trim() ?: ''
    def typedSeller=meta['supplier-gstin']?.toString()?.trim() ?: ''
    if(typedSeller && !gstin(typedSeller)){ec.message.addError('Enter a valid supplier GSTIN or leave it blank.');return}
    def sellerGstin=typedSeller ? gstin(typedSeller) : supplierGstin
    if(buyerGstin && !gstin(buyerGstin)){ec.message.addError('Enter a valid customer GSTIN or leave it blank.');return}
    if (meta['sez-supply']==true && (!buyerGstin || data.export==true || data.docType=='Export Invoice')) { ec.message.addError('SEZ supplies require a registered customer and cannot also be exports.'); return }
    if (meta['sez-supply']==true && meta['export-paid']==true && (data.docType=='Bill of Supply' || data.taxEnabled==false || data.rcm==true)) { ec.message.addError('Enable GST on a tax invoice for SEZ supplies with payment.'); return }
    if ((meta['sez-supply']==true || data.export==true || data.docType=='Export Invoice') && checked.any { it.input.gstSupplyType && it.input.gstSupplyType!='Taxable' }) { ec.message.addError('Export/SEZ zero-rated supplies use the taxable classification with their GST rate, rather than Table 8 categories.'); return }
    def typedState=meta['place-supply']?.toString()?.trim()
    if(typedState && !stateCode(typedState)){ec.message.addError('Choose a valid place of supply state.');return}
    // Same GST state precedence as refresh#DraftInvoiceTaxes (buyer GSTIN prefix first); the typed place of
    // supply is still stored as entered.
    def gstStates=call('zenith.sales.SalesLineServices.resolve#InvoiceGstStates',[fromPartyId:orgId,toPartyId:data.customer,supplierGstin:sellerGstin,buyerGstin:buyerGstin,placeOfSupplyStateCode:typedState ?: stateCode(data.customerSnapshot?.state)])
    if (ec.message.hasError()) return
    def state=typedState ?: gstStates.buyerState ?: supplierState
    def origin=gstStates.sellerState ?: supplierState
    boolean taxOff=data.taxEnabled==false || data.docType=='Bill of Supply'
    def updates=[invoiceId:inv.invoiceId,toPartyId:data.customer,invoiceDate:invoiceDate,dueDate:dueDate,documentType:data.docType,facilityId:data.facilityId ?: null,invoiceMessage:data.note ?: '',buyerGstin:buyerGstin,supplierGstin:sellerGstin,supplierStateCode:origin,placeOfSupplyStateCode:state,isReverseCharge:data.rcm ? 'Y':'N',isExport:(data.export || data.docType=='Export Invoice') ? 'Y':'N',isSezSupply:meta['sez-supply'] ? 'Y':'N',isWithPayment:meta['export-paid'] ? 'Y':'N',lutBondNumber:meta['lut-no'],shippingBillNumber:meta['shipping-no'],einvoiceId:meta.irn,ewayBillId:meta.eway,transporterId:meta.transporter,vehicleNumber:meta.vehicle,lrNumber:meta.docket]
    call('update#mantle.account.invoice.Invoice',updates)
    ec.entity.find('zenith.erp.tax.TaxLineDetail').condition('referenceType','InvoiceItem').condition('referenceId',inv.invoiceId).list().each { it.delete() }
    ec.entity.find('mantle.account.invoice.InvoiceItem').condition('invoiceId',inv.invoiceId).list().each { it.delete() }
    def savedLines=[]
    checked.eachWithIndex { row, index ->
        def l=row.input,v=row.values
        def gross=r(v.quantityValue*v.unitAmountValue),discount=r(gross*v.discountPercentValue/100),taxable=r(gross-discount),gst=taxOff || (l.gstSupplyType && l.gstSupplyType!='Taxable') ? 0 : v.taxPercentageValue
        // Supply the selected rate; refresh#DraftInvoiceTaxes calculates the stored split below.
        def id=String.format('%05d',index+1)
        call('create#mantle.account.invoice.InvoiceItem',[invoiceId:inv.invoiceId,invoiceItemSeqId:id,itemTypeEnumId:'ItemProduct',productId:l.product ?: null,description:l.description ?: row.product?.productName,quantity:v.quantityValue,amount:v.unitAmountValue,productTaxCode:l.hsn ?: '',hsnSacCode:l.hsn ?: '',uqcCode:l.uqc ?: '',gstSupplyType:l.gstSupplyType ?: 'Taxable',discountPercent:v.discountPercentValue,discountAmount:discount,taxableAmount:taxable,totalTaxAmount:0,cgstRate:0,sgstRate:0,igstRate:gst,cgstAmount:0,sgstAmount:0,igstAmount:0])
        savedLines.add([key:id,unitId:l.unitId ?: 'base',unitLabel:l.unitLabel ?: 'Unit',unitFactor:l.unitFactor ?: 1,salesMode:l.salesMode ?: 'RETAIL',tax:l.tax])
    }
    def stored=[payment:data.payment ?: '',freight:data.freight ?: '',taxEnabled:data.taxEnabled!=false,printFormat:data.printFormat=='thermal' ? 'thermal':'pdf',customerSnapshot:data.customerSnapshot,lines:savedLines]
    call('update#mantle.account.invoice.Invoice',[invoiceId:inv.invoiceId,salesWorkspaceJson:JsonOutput.toJson(stored)])
    call('zenith.sales.SalesLineServices.refresh#DraftInvoiceTaxes',[invoiceId:inv.invoiceId])
    if (ec.message.hasError()) return
    inv=ownedInvoice(inv.invoiceId,true)
    if (workspaceAction=='finalize') {
        if (r(inv.invoiceTotal)<=0) { ec.message.addError('Invoice total must be greater than zero before finalizing.'); return }
        call('update#mantle.account.invoice.Invoice',[invoiceId:inv.invoiceId,statusId:'InvoiceFinalized'])
    }
    event(inv,workspaceAction,workspaceAction=='finalize' ? 'Invoice finalized' : 'Invoice draft saved',null)
} else if (workspaceAction in ['amend','changePayment','changeCustomer']) {
    if (!(inv.statusId in issuedStatuses)) { ec.message.addError('Only an issued bill can be changed this way.'); return }
    // Same lock as every Sales document number.
    ec.entity.find('mantle.party.Party').condition('partyId',orgId).forUpdate(true).one()
    prepareRecords([inv])
    def notes=notesFor([inv.invoiceId]),now=record(inv,true),items=itemsFor(inv.invoiceId).collectEntries { [(it.invoiceItemSeqId):it] }
    def debits=notes.findAll { !isCredit(it) },payments=paymentsFor(inv,debits)
    def methods=[Cash:'PiCash',Card:'PiCreditCard',UPI:'PiOther','Bank transfer':'PiBankAccount',Other:'PiOther']
    def methodOf=now.payments.withIndex().collectEntries { row,index -> [(payments[index].paymentId):row.method] }
    if (workspaceAction!='changePayment' && now.changeBlock) { ec.message.addError(now.changeBlock); return }
    if (workspaceAction=='amend') {
        def legal=['Goods returned':'Sales Return','Bill was wrong':'Correction in Invoice','Discount after sale':'Post Sale Discount','Service problem':'Deficiency in Services',Other:'Other'][data.reason]
        if (!legal) { ec.message.addError('Choose why this bill is changed.'); return }
        if (!(data.lines instanceof List) || !data.lines || data.lines.size()>500 || data.lines.any { !(it instanceof Map) }) { ec.message.addError('Change an item first.'); return }
        def down=[],up=[],texts=[],left=now.lines.collectEntries { [(it.key):it.nowQty] },seen=[] as Set
        for (line in data.lines) {
            def current=now.lines.find { it.key==line.key },item=items[line.key]
            if (!current || !seen.add(line.key)) { ec.message.addError('Choose items from this bill.'); return }
            boolean removed=line.qty?.toString()?.trim() ==~ /0+(\.0+)?/
            def values=call('zenith.sales.SalesLineServices.validate#LineInput',[quantity:removed ? 1 : line.qty,unitAmount:line.rate,discountPercent:0,taxPercentage:0])
            if (!values.valid || ec.message.hasError()) return
            def newQty=removed ? BigDecimal.ZERO : values.quantityValue,newRate=removed ? current.nowRate : values.unitAmountValue
            if (newQty.stripTrailingZeros().scale()>6 || newRate.stripTrailingZeros().scale()>4) { ec.message.addError('Use fewer decimals in the quantity or rate.'); return }
            def qtyDelta=newQty-current.nowQty,rateDelta=newRate-current.nowRate,name=item.description ?: 'Item '+line.key
            if (qtyDelta) { (qtyDelta<0 ? down : up).add([item:item,qty:qtyDelta.abs(),rate:current.nowRate,qtyDelta:qtyDelta,rateDelta:0]);texts.add(name+': '+current.nowQty.stripTrailingZeros().toPlainString()+' to '+newQty.stripTrailingZeros().toPlainString()) }
            if (rateDelta && newQty) { (rateDelta<0 ? down : up).add([item:item,qty:newQty,rate:rateDelta.abs(),qtyDelta:0,rateDelta:rateDelta]);texts.add(name+': rate '+r(current.nowRate)+' to '+r(newRate)) }
            left[line.key]=newQty
        }
        if (!down && !up) { ec.message.addError('Nothing is changed in this bill.'); return }
        def change=[requestId:data.requestId,reason:data.reason,legalReason:legal]
        def debitId=up ? makeNote(inv,false,up,change,null) : null
        if (ec.message.hasError()) return
        def most=now.nowTotal+(debitId ? docTotal(lockedDoc(debitId)) : 0)
        def creditId=down ? makeNote(inv,true,down,change,left.values().every { !it } ? now.nowTotal : null,most) : null
        if (ec.message.hasError()) return
        // Both notes exist first, so a price cut also pays for items added in the same change.
        if (creditId) applyCredit(inv.invoiceId,[creditId])
        event(inv,'change',texts.join(', '),data.requestId)
    } else {
        if (lockedPayment(payments) || r(payments.sum { it.amount } ?: 0)!=now.paidAmount) { ec.message.addError('This payment was recorded in Accounting. Change it there first.'); return }
        if (workspaceAction=='changePayment') {
            if (data.method!='Pay later' && !methods.containsKey(data.method)) { ec.message.addError('Choose a payment method.'); return }
            if (payments.size()!=1) { ec.message.addError(payments ? 'This bill was paid in parts, so its payment cannot be changed here.' : 'This bill has no payment yet.'); return }
            def payment=payments.first(),from=methodOf[payment.paymentId]
            if (from==data.method) { ec.message.addError('This bill is already paid by '+from+'.'); return }
            reversePayment(payment)
            if (ec.message.hasError()) return
            def receipt=[:]
            if (data.method=='Pay later') applyCredit(inv.invoiceId,notes.findAll { isCredit(it) }.collect { it.invoiceId })
            else receipt=[paymentId:call('zenith.sales.SalesLineServices.record#InvoicePayment',[invoiceId:payment.forInvoiceId,amount:payment.amount,paymentInstrumentEnumId:methods[data.method],effectiveDate:payment.effectiveDate,allowDebitNote:true]).paymentId,paymentMethod:data.method]
            if (ec.message.hasError()) return
            event(inv,'changePayment','Payment changed: '+from+' to '+data.method+' '+payment.amount,data.requestId,receipt)
        } else {
            if (now.moveBlock) { ec.message.addError(now.moveBlock); return }
            if (!now.nowTotal) { ec.message.addError('Everything on this bill is already returned.'); return }
            def buyer=data.customer ? ec.entity.find('mantle.party.PartyDetailAndRole').condition('ownerPartyId',orgId).condition('roleTypeId','Customer').condition('partyId',data.customer).limit(1).list().find() : null
            if (!buyer || buyer.partyId==inv.toPartyId) { ec.message.addError(buyer ? 'This bill is already for '+partyName(buyer)+'.' : 'Choose a customer from your organization.'); return }
            payments.each { if(!ec.message.hasError())reversePayment(it) }
            if (ec.message.hasError()) return
            def change=[requestId:data.requestId,reason:'Customer changed to '+partyName(buyer),legalReason:'Correction in Invoice']
            def kept=now.lines.findAll { it.nowQty }
            def noteId=makeNote(inv,true,kept.collect { [item:items[it.key],qty:it.nowQty,rate:it.nowRate,qtyDelta:-it.nowQty,rateDelta:0] },change,now.nowTotal)
            if (!noteId) return
            applyCredit(inv.invoiceId,notes.findAll { isCredit(it) }.collect { it.invoiceId }+[noteId])
            // The new bill goes through the normal finalize path: numbering, GST for the new customer and stock rules are the same.
            def today=ec.l10n.format(ec.user.nowTimestamp,'yyyy-MM-dd'),reg=call('zenith.tax.TaxServices.get#PartyTaxRegistration',[partyId:buyer.partyId]),buyerGstin=gstin(reg?.registrationNumber)
            def fresh=call('zenith.sales.InvoiceWorkspaceServices.update#Workspace',[workspaceAction:'finalize',payloadJson:JsonOutput.toJson([customer:buyer.partyId,
                customerSnapshot:[name:partyName(buyer),gstin:buyerGstin,state:buyerGstin?.take(2) ?: stateCode(reg?.regionGeoId)]+(contactDetails([buyer.partyId])[buyer.partyId] ?: [:]),date:today,valid:now.valid && now.valid>today ? now.valid : today,
                docType:now.docType,facilityId:now.facilityId,payment:now.payment,freight:now.freight,note:now.note,taxEnabled:now.taxEnabled,rcm:now.rcm,export:now.export,printFormat:now.printFormat,
                meta:['supplier-gstin':now.meta['supplier-gstin'],'export-paid':now.export && now.meta['export-paid'],'lut-no':now.meta['lut-no']],lines:kept.collect { it+[qty:it.nowQty,rate:it.nowRate] }])])?.result?.record
            if (ec.message.hasError() || !fresh) return
            def freshInv=ownedInvoice(fresh.id,true),freshJson=readJson(freshInv.salesWorkspaceJson),oldRef=now.ref
            freshJson.movedFrom=[id:inv.invoiceId,ref:oldRef]
            call('update#mantle.account.invoice.Invoice',[invoiceId:freshInv.invoiceId,salesWorkspaceJson:JsonOutput.toJson(freshJson)])
            def note=lockedDoc(noteId),noteJson=readJson(note.salesWorkspaceJson)
            noteJson.change.link=[id:freshInv.invoiceId,ref:fresh.ref]
            note.salesWorkspaceJson=JsonOutput.toJson(noteJson);note.update()
            event(freshInv,'moved','Made from bill '+oldRef,null)
            // Money already given back stays given back: move only what the shop still holds for this bill.
            def need=docTotal(freshInv).min(r(now.nowTotal-now.due))
            payments.each { payment ->
                def amount=r(payment.amount).min(need)
                if (amount<=0 || ec.message.hasError()) return
                def receipt=call('zenith.sales.SalesLineServices.record#InvoicePayment',[invoiceId:freshInv.invoiceId,amount:amount,paymentInstrumentEnumId:payment.paymentInstrumentEnumId,paymentRefNum:payment.paymentRefNum,effectiveDate:payment.effectiveDate])
                need-=amount
                if (!ec.message.hasError()) event(freshInv,'payment','Payment moved: '+methodOf[payment.paymentId]+' '+amount,null,[paymentId:receipt.paymentId,paymentMethod:methodOf[payment.paymentId]])
            }
            if (ec.message.hasError()) return
            event(inv,'customer','Customer changed to '+partyName(buyer),data.requestId)
            inv=freshInv
        }
    }
} else {
    if (!inv || inv.statusId=='InvoiceCancelled') { ec.message.addError('This invoice is already cancelled or unavailable.'); return }
    if (workspaceAction=='cancel') {
        if (notesFor([inv.invoiceId]).any { changeOf(it) }) { ec.message.addError('This bill was changed. Remove its items to close it.'); return }
        if ((inv.appliedPaymentsTotal ?: 0)>0 || paymentsFor(inv)) { ec.message.addError('Payment recorded: use the credit note/refund workflow.'); return }
        if (!(inv.statusId in ['InvoiceInProcess','InvoiceFinalized'])) { ec.message.addError('This invoice cannot be cancelled in its current state.'); return }
        def reason=data.reason?.trim()
        if (!reason || reason.length()>500) { ec.message.addError('Enter a cancellation reason of up to 500 characters.'); return }
        def meta=readJson(inv.salesWorkspaceJson)
        meta.cancellation=[reason:reason,time:ec.user.nowTimestamp.toInstant().toString()]
        // Preserve the numbered financial record and original totals for audit.
        def statusInfo=call('mantle.account.InvoiceServices.get#InvoiceBasicInfo',[invoiceId:inv.invoiceId,activeOrgId:orgId])
        if(ec.message.hasError())return
        def flow=statusInfo.statusFlowId ?: 'Default'
        if(!ec.entity.find('moqui.basic.StatusFlowTransition').condition('statusFlowId',flow).condition('statusId',inv.statusId).condition('toStatusId','InvoiceCancelled').useCache(false).one()) {
            ec.message.addError('Cancellation is unavailable in this invoice status flow.');return
        }
        call('update#mantle.account.invoice.Invoice',[invoiceId:inv.invoiceId,statusId:'InvoiceCancelled',salesWorkspaceJson:JsonOutput.toJson(meta)])
        if(ec.message.hasError())return
        event(inv,'cancel','Invoice cancelled: '+reason,null)
    } else {
        def notes=notesFor([inv.invoiceId]),debits=notes.findAll { !isCredit(it) }
        if (!(inv.statusId in issuedStatuses) || (inv.statusId=='InvoicePmtRecvd' && !dueNow(inv,notes))) { ec.message.addError('Finalize this invoice before recording payment.'); return }
        def methods=[Cash:'PiCash',Card:'PiCreditCard',UPI:'PiOther','Bank transfer':'PiBankAccount',Other:'PiOther']
        if (!methods.containsKey(data.method) || !data.requestId) { ec.message.addError('Choose a payment method and retry from the payment dialog.'); return }
        if (ec.entity.find('zenith.erp.sales.InvoiceWorkspaceEvent').condition('organizationPartyId',orgId).condition('invoiceId',inv.invoiceId).condition('requestId',data.requestId).one()) { prepareRecords([inv]);result=[record:record(inv,true)];return }
        BigDecimal payment
        try { payment=r(new BigDecimal(data.amount.toString())) } catch (Exception ignored) { ec.message.addError('Enter a valid payment amount.'); return }
        if (payment<=0 || payment>dueNow(inv,notes)) { ec.message.addError('Payment must be positive and no greater than the outstanding balance.'); return }
        applyCredit(inv.invoiceId,notes.findAll { isCredit(it) && !changeOf(it) }.collect { it.invoiceId })
        // Shared with markPaidCash: validates against the payable balance and settles the invoice, then its debit notes.
        def requestId=data.requestId
        ([inv]+debits).each { doc ->
            def amount=openAmount(lockedDoc(doc.invoiceId)).min(payment)
            if (amount<=0 || ec.message.hasError()) return
            def receipt=call('zenith.sales.SalesLineServices.record#InvoicePayment',[invoiceId:doc.invoiceId,amount:amount,paymentInstrumentEnumId:methods[data.method],paymentRefNum:data.reference ?: null,allowDebitNote:true])
            if (ec.message.hasError()) return
            event(inv,'payment','Payment recorded: '+data.method+' '+amount,requestId,[paymentId:receipt.paymentId,paymentMethod:data.method])
            payment-=amount;requestId=null
        }
        if (payment>0 && !ec.message.hasError()) ec.message.addError('This payment could not be recorded in full. Reload the bill and try again.')
        if (ec.message.hasError()) return
    }
}
if (!ec.message.hasError()) {def saved=ownedInvoice(inv.invoiceId,false);prepareRecords([saved]);result=[record:record(saved,true)]}
