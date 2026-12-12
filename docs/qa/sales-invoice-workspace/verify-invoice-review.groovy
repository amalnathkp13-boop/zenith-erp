// Invoked only by the guarded, transaction-free disposable Sales acceptance transition.
import groovy.json.JsonOutput
assert System.getProperty('sales.qa.disposable')=='true'
assert ec.user.username=='sales.qa' && ec.user.getPreference('ACTIVE_ORGANIZATION')=='SALES_QA_A'
def org='SALES_QA_A',customer='SALES_QA_CUST_A'
def runCase={String name, Closure test ->
    assert !ec.transaction.isTransactionInPlace()
    boolean began=ec.transaction.begin()
    try {test();assert !ec.message.hasError():ec.message.errorsString;println 'PASS '+name}
    finally {ec.message.clearErrors();ec.transaction.rollback(began,'Disposable invoice review fixture',null)}
}
def write={action,data -> ec.service.sync().name('zenith.sales.InvoiceWorkspaceServices.update#Workspace')
    .parameters([workspaceAction:action,payloadJson:JsonOutput.toJson(data)]).call()}
def draft={ -> [customer:customer,customerSnapshot:[name:'Synthetic review customer'],date:'2026-12-12',valid:'2026-12-12',
    docType:'Tax Invoice',lines:[[description:'Synthetic review line',qty:1,rate:100,discount:0,tax:0]],meta:[:]] }
def invoice={ -> ec.entity.makeValue('mantle.account.invoice.Invoice').setAll([fromPartyId:org,toPartyId:customer,
    invoiceTypeEnumId:'InvoiceSales',statusId:'InvoiceInProcess',invoiceDate:java.sql.Timestamp.valueOf('2026-12-12 00:00:00'),currencyUomId:'INR']).setSequencedIdPrimary().create() }
def request={inv -> draft()+[id:inv.invoiceId,version:inv.lastUpdatedStamp.time.toString()]}
def reject={result,String reason='' -> assert ec.message.hasError() && !result?.result?.record;assert !reason || ec.message.errorsString.contains(reason);ec.message.clearErrors()}
runCase('stored PAN-like seller registration does not block save/finalize') {
    def reg=ec.entity.find('zenith.erp.tax.TaxRegistration').condition('partyId',org).condition('isActive','Y').orderBy('-isDefault,-isPrimary,-effectiveFrom,registrationId').list().find()
    if(!reg)reg=ec.entity.makeValue('zenith.erp.tax.TaxRegistration').setAll([partyId:org,organizationPartyId:org,countryGeoId:'IND',isActive:'Y',isDefault:'Y']).setSequencedIdPrimary().create()
    reg.set('registrationNumber','SYNTHETIC-PAN').set('regionGeoId',null).update()
    def saved=write('save',draft()).result.record
    assert saved.id && !saved.meta['supplier-gstin']
    def issued=write('finalize',saved).result.record
    assert issued.actualStatus=='InvoiceFinalized' && issued.ref
}
runCase('typed invalid supplier GSTIN is rejected') {
    def inv=invoice();inv.set('supplierGstin','INVALID').update()
    // Even matching old bad stored text is explicitly invalid when entered into the current editor.
    reject(write('save',request(inv)+[meta:['supplier-gstin':'INVALID']]))
}
runCase('existing numberless draft gets a number and FY before finalization') {
    def inv=invoice()
    def viewed=ec.service.sync().name('zenith.sales.InvoiceWorkspaceServices.get#Workspace').parameters([invoiceId:inv.invoiceId]).call().result.record
    assert viewed.ref==''
    def issued=write('finalize',viewed+[lines:draft().lines]).result.record
    def fy=ec.service.sync().name('zenith.base.LocalizationServices.get#FinancialYearDates').parameters([organizationPartyId:org,referenceDate:java.sql.Timestamp.valueOf('2026-12-12 00:00:00')]).call()
    def start=ec.l10n.format(fy.fyStartDate,'yy'),end=ec.l10n.format(fy.fyEndDate,'yy'),prefix=start+(start!=end ? '-'+end : '')
    assert issued.actualStatus=='InvoiceFinalized' && issued.ref.startsWith('INV/'+prefix+'/')
    assert ec.entity.find('mantle.account.invoice.Invoice').condition('invoiceId',inv.invoiceId).one().financialYearPrefix==prefix
}
runCase('owned party without Customer role is rejected') {
    def party=ec.entity.makeValue('mantle.party.Party').setAll([partyTypeEnumId:'PtyPerson',ownerPartyId:org]).setSequencedIdPrimary().create()
    assert party.ownerPartyId==org
    assert !ec.entity.find('mantle.party.PartyRole').condition('partyId',party.partyId).condition('roleTypeId','Customer').count()
    reject(write('save',draft()+[customer:party.partyId]),'Choose a customer')
}
runCase('OrderItemBilling survives a rejected workspace save') {
    def order=ec.entity.makeValue('mantle.order.OrderHeader').setAll([statusId:'OrderProposed',currencyUomId:'INR']).setSequencedIdPrimary().create()
    ec.entity.makeValue('mantle.order.OrderPart').setAll([orderId:order.orderId,orderPartSeqId:'01',vendorPartyId:org,customerPartyId:customer,statusId:'OrderProposed']).create()
    ec.entity.makeValue('mantle.order.OrderItem').setAll([orderId:order.orderId,orderPartSeqId:'01',orderItemSeqId:'00001',itemTypeEnumId:'ItemProduct',quantity:1,unitAmount:100]).create()
    def inv=invoice()
    ec.entity.makeValue('mantle.account.invoice.InvoiceItem').setAll([invoiceId:inv.invoiceId,invoiceItemSeqId:'00001',itemTypeEnumId:'ItemProduct',quantity:1,amount:100]).create()
    ec.entity.makeValue('mantle.order.OrderItemBilling').setAll([orderId:order.orderId,orderItemSeqId:'00001',invoiceId:inv.invoiceId,invoiceItemSeqId:'00001',quantity:1,amount:100]).setSequencedIdPrimary().create()
    reject(write('save',request(inv)),'linked to an order')
}
runCase('adjustment/parent-linked lines are retained on rejection') {
    def inv=invoice()
    ec.entity.makeValue('mantle.account.invoice.InvoiceItem').setAll([invoiceId:inv.invoiceId,invoiceItemSeqId:'00001',itemTypeEnumId:'ItemProduct',quantity:1,amount:100]).create()
    ec.entity.makeValue('mantle.account.invoice.InvoiceItem').setAll([invoiceId:inv.invoiceId,invoiceItemSeqId:'00002',parentItemSeqId:'00001',itemTypeEnumId:'ItemProduct',quantity:1,amount:10]).create()
    reject(write('save',request(inv)),'linked or adjustment lines')
}
runCase('unpaid finalized invoice uses the supported cancellation transition') {
    def saved=write('finalize',draft()).result.record
    def cancelled=write('cancel',[id:saved.id,version:saved.version,reason:'Synthetic review cancellation']).result.record
    assert cancelled.actualStatus=='InvoiceCancelled'
}

runCase('manual numbers cannot duplicate a legacy custom invoice number') {
    def inv=invoice();inv.set('customInvoiceNumber','QA-REVIEW-LEGACY-NUMBER').update()
    reject(write('save',draft()+[ref:'QA-REVIEW-LEGACY-NUMBER']),'Invoice number already exists')
}
runCase('cancellation respects the receivable flow rather than Default') {
    def saved=write('finalize',draft()).result.record
    def transition=ec.entity.find('moqui.basic.StatusFlowTransition').condition('statusFlowId','InvoiceReceivable')
        .condition('statusId','InvoiceFinalized').condition('toStatusId','InvoiceCancelled').useCache(false).one()
    assert transition
    // Fixture setup only: hide this one global transition inside the rollback-only case.
    boolean wasDisabled=ec.artifactExecution.disableAuthz()
    try {transition.delete()} finally {if(!wasDisabled)ec.artifactExecution.enableAuthz()}
    reject(write('cancel',[id:saved.id,version:saved.version,reason:'Synthetic flow regression']),'status flow')
}
