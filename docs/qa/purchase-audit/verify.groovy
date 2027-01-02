import groovy.json.JsonOutput
import java.sql.Timestamp

// Regression checks for the Purchase audit. Disposable database only; see README.md.
// Every case runs in its own transaction and is rolled back. All failures are listed before the run fails.
assert System.getProperty('purchase.workspace.qa.disposable')=='true'
def ec=binding.hasVariable('ec') ? binding.getVariable('ec') : org.moqui.Moqui.executionContext
assert ec.user.username=='purchase.pricing.qa'
String ORG='PP_QA_A', VENDOR='PP_QA_VENDOR_A', PRODUCT='PP_QA_PRODUCT_A', FAC='PA_QA_WH'
String P='zenith.purchase.'
def failures=[], passed=0
def errors={ -> def text=ec.message.errorsString ?: '';ec.message.clearErrors();text }
def call={ String name,Map args=[:] -> ec.service.sync().name(name).parameters(args).disableAuthz().call() }
def ok={ String name,Map args=[:] -> def out=call(name,args);def e=errors();assert !e : name+': '+e;out }
def row={ String entity,Map key -> ec.entity.find(entity).condition(key).useCache(false).disableAuthz().one() }
def rows={ String entity,Map key -> ec.entity.find(entity).condition(key).useCache(false).disableAuthz().list() }
def make={ String entity,Map values -> ec.entity.makeValue(entity).setAll(values).create() }
def day={ String value -> Timestamp.valueOf(value+' 00:00:00') }
def product={ String id,Map extra=[:] ->
    make('mantle.product.Product',[productId:id,pseudoId:id,productName:'Synthetic '+id,ownerPartyId:ORG,productTypeEnumId:'PtAsset',inventoryTracked:'Y',amountUomId:'OTH_ea']+extra);id }
def only=System.getProperty('purchase.audit.case')
def test={ String name,Closure body ->
    if(only && !name.contains(only)) return
    ec.message.clearAll();ec.transaction.begin(300)
    try {
        make('mantle.facility.Facility',[facilityId:FAC,ownerPartyId:ORG,facilityName:'Synthetic audit store'])
        row('mantle.product.Product',[productId:PRODUCT]).set('inventoryTracked','Y').update()
        body();passed++
    } catch(Throwable t) { failures.add(name+' :: '+t.toString().readLines()[0].take(300)) }
    finally {
        ec.message.clearAll();ec.transaction.rollback(null,null)
        // A rolled-back setting can stay in the entity cache and change the next case.
        ec.cache.clearAllCaches()
    }
}
def bill={ List lines,Map header=[:] ->
    ok(P+'InvoiceWorkspaceServices.update#Workspace',[workspaceAction:'save',payloadJson:JsonOutput.toJson([
        header:[vendorPartyId:VENDOR,vendorInvoiceNumber:'PA-1',invoiceDate:'2026-12-12',currencyUomId:'INR',supplyNature:'REGULAR',itcEligible:'Y']+header,
        lines:lines])]).result.invoiceId
}
def item={ amount,tax=18,Map extra=[:] -> [productId:PRODUCT,description:'Synthetic item',quantity:1,amount:amount,taxPercentage:tax,discountPercent:0]+extra }
def approved={ String id -> row('mantle.account.invoice.Invoice',[invoiceId:id]).set('statusId','InvoiceApproved').update();id }
def order={ List lines ->
    def id=ok(P+'OperationsServices.create#PurchaseOrder',[vendorPartyId:VENDOR]).orderId
    lines.each { ok(P+'OperationsServices.add#PurchaseOrderLine',[orderId:id]+it) }
    id
}
def approveOrder={ String id -> ['OrderPlaced','OrderApproved'].each { ok(P+'OperationsServices.update#PurchaseOrder',[orderId:id,updates:[statusId:it]]) };id }
def money={ Map payload -> call('zenith.accounting.OwnerServices.save#Money',[payloadJson:JsonOutput.toJson(payload+[requestId:UUID.randomUUID().toString()])]) }
def cashAccount={ ->
    make('zenith.erp.base.CompanySettings',[organizationPartyId:ORG,settingKey:'OWNER_CASHBOOK_ENABLED',settingValue:'Y'])
    money([kind:'ACCOUNT',name:'Synthetic cash',accountType:'CASH',amount:'100000',date:'2026-12-01'])
    def e=errors();assert !e:e
    // By name: the payment case at the end leaves its own account behind.
    rows('mantle.account.financial.FinancialAccount',[organizationPartyId:ORG,finAccountName:'Synthetic cash'])[-1].finAccountId
}
def pay={ String account,String id,String amount ->
    money([kind:'PAY',accountId:account,partyId:VENDOR,amount:amount,method:'CASH',date:'2026-12-20',description:'Synthetic payment',allocations:[[invoiceId:id,amount:amount]]])
    errors()
}

test('01 a GST supplier bill can be paid in parts and in full') {
    def account=cashAccount(), id=approved(bill([item(100)]))
    def e=pay(account,id,'50');assert !e:e
    def part=row('mantle.account.invoice.Invoice',[invoiceId:id])
    assert [part.invoiceTotal,part.appliedPaymentsTotal,part.unpaidTotal,part.statusId]==[118G,50G,68G,'InvoiceApproved']
    e=pay(account,id,'68');assert !e:e
    def paid=row('mantle.account.invoice.Invoice',[invoiceId:id])
    assert [paid.invoiceTotal,paid.appliedPaymentsTotal,paid.unpaidTotal,paid.statusId]==[118G,118G,0G,'InvoicePmtSent']
}
test('01 a payment above the bill balance is still refused') {
    def account=cashAccount(), id=approved(bill([item(100)]))
    assert pay(account,id,'119')
}
for(price in [250,100]) test('01 a bill entered at '+price+' including GST is settled by paying '+price) {
    def account=cashAccount(), id=approved(bill([item(0,price==250 ? 5:18,[amountWithTax:price,priceBasis:'inclusive'])]))
    def due=ok('zenith.accounting.OwnerServices.get#Workspace',[queryJson:'{"view":"suppliers"}']).workspace.invoices.find{it.id==id}.due
    assert due==price
    def e=pay(account,id,price.toString());assert !e:e
    def paid=row('mantle.account.invoice.Invoice',[invoiceId:id])
    assert [paid.unpaidTotal,paid.statusId]==[0G,'InvoicePmtSent']
}
test('01 a bill settled before the fix stays settled') {
    cashAccount();def id=bill([item(99.61,0)])
    row('mantle.account.invoice.Invoice',[invoiceId:id]).setAll([statusId:'InvoicePmtSent',appliedPaymentsTotal:99.61G,unpaidTotal:0G]).update()
    def listed=ok('zenith.accounting.OwnerServices.get#Workspace',[queryJson:'{"view":"suppliers"}']).workspace.invoices.find{it.id==id}
    assert !listed?.due
}
test('01 a bill without saved totals does not stop the lists') {
    make('mantle.account.invoice.Invoice',[invoiceId:'PA_QA_EMPTY',invoiceTypeEnumId:'InvoicePurchase',fromPartyId:VENDOR,toPartyId:ORG,statusId:'InvoiceReceived',invoiceDate:day('2026-12-12'),currencyUomId:'INR'])
    assert ok(P+'LinkedReturnServices.get#Reconciliations',[invoiceIds:['PA_QA_EMPTY']]).reconciliations.PA_QA_EMPTY.netPayable==0G
}
test('01 a full return is compared with the bill in whole paise') {
    // Reaches the balance check only; the accounting treatment of returns is still an owner decision.
    row('mantle.product.Product',[productId:PRODUCT]).set('inventoryTracked','N').update()
    def id=bill([item(0,18,[amountWithTax:3,priceBasis:'inclusive'])],[currencyUomId:'USD'])
    row('mantle.account.invoice.Invoice',[invoiceId:id]).setAll([statusId:'InvoiceApproved',currencyUomId:'USD',roundOffAmount:0G]).update()
    if(!row('mantle.party.PartyRole',[partyId:ORG,roleTypeId:'OrgInternal'])) make('mantle.party.PartyRole',[partyId:ORG,roleTypeId:'OrgInternal'])
    if(!row('mantle.ledger.config.PartyAcctgPreference',[organizationPartyId:ORG])) make('mantle.ledger.config.PartyAcctgPreference',[organizationPartyId:ORG,baseCurrencyUomId:'INR'])
    make('mantle.ledger.config.InvoiceTypeTransType',[organizationPartyId:ORG,invoiceTypeEnumId:'InvoiceDebitNote',isPayable:'Y',acctgTransTypeEnumId:'AttPurchaseInvoice'])
    def note=ok(P+'ReturnServices.create#PurchaseReturn',[originalInvoiceId:id,vendorPartyId:VENDOR,organizationPartyId:ORG,invoiceDate:'2026-12-13']).invoiceId
    ok(P+'ReturnServices.add#PurchaseReturnLine',[invoiceId:note,sourceItemSeqId:rows('mantle.account.invoice.InvoiceItem',[invoiceId:id])[0].invoiceItemSeqId,quantity:1G])
    assert row('mantle.account.invoice.Invoice',[invoiceId:note]).invoiceTotal>3G
    call(P+'LinkedReturnServices.post#Return',[invoiceId:note]);def e=errors()
    assert !e.contains('exceeds the unpaid balance') && !e.contains('Configure') : e
}
test('02 shop owners hold the bill approval permission') {
    assert rows('moqui.security.UserGroupPermission',[userGroupId:'ZENITH_ADMIN',userPermissionId:'INVOICE_APPROVE']).size()==1
}
test('04 a supplier added in Contacts works on bills') {
    rows('mantle.party.PartyRole',[partyId:VENDOR])*.delete()
    make('mantle.party.PartyRole',[partyId:VENDOR,roleTypeId:'Vendor'])
    def found=ok(P+'InvoiceWorkspaceServices.get#Workspace',[queryJson:'{"mode":"suppliers"}']).result.options
    assert found*.id.contains(VENDOR)
    bill([item(100)])
}
test('04 a supplier with both roles is listed once') {
    make('mantle.party.PartyRole',[partyId:VENDOR,roleTypeId:'Vendor'])
    def found=ok(P+'InvoiceWorkspaceServices.get#Workspace',[queryJson:'{"mode":"suppliers"}']).result.options
    assert found.count{it.id==VENDOR}==1
}
test('05 a bill can be raised against an approved purchase order') {
    def id=approveOrder(order([[productId:PRODUCT,quantity:2G,unitAmount:100G]]))
    assert row('mantle.order.OrderHeader',[orderId:id]).documentType=='PURCHASE_ORDER'
    bill([item(100)],[purchaseOrderNumber:id])
}
test('05 a purchase order saved before the fix can also be billed') {
    def id=approveOrder(order([[productId:PRODUCT,quantity:2G,unitAmount:100G]]))
    row('mantle.order.OrderHeader',[orderId:id]).set('documentType',null).update()
    bill([item(100)],[purchaseOrderNumber:id])
}
def direct={ String reference,Map extra=[:] -> call(P+'DirectPurchaseServices.receive#DirectPurchase',[vendorPartyId:VENDOR,facilityId:FAC,
    requestId:UUID.randomUUID().toString(),vendorInvoiceNumber:reference,invoiceDate:'2026-12-12',deliveryDate:'2026-12-12',pricesIncludeGst:'X',
    linesJson:JsonOutput.toJson([[productId:PRODUCT,quantity:1,unitCost:100]])]+extra) }
def workspaceBill={ String reference,String action -> call(P+'InvoiceWorkspaceServices.update#Workspace',[workspaceAction:action,payloadJson:JsonOutput.toJson([
    header:[vendorPartyId:VENDOR,vendorInvoiceNumber:reference,invoiceDate:'2026-12-12',currencyUomId:'INR',supplyNature:'REGULAR',itcEligible:'Y'],lines:[item(100)],facilityId:FAC])]) }
test('09 goods received on a supplier bill cannot be received again in Direct Purchase') {
    workspaceBill('PA-DUP','create');def e=errors();assert !e:e
    direct('pa-dup');assert errors().contains('already in stock')
}
test('09 goods received in Direct Purchase cannot be received again on a supplier bill') {
    direct('PA-DUP');def e=errors();assert !e:e
    workspaceBill('pa-dup','create');assert errors().contains('already in stock')
}
test('09 the payable for a Direct Purchase can still be saved as a bill') {
    direct('PA-DUP');def e=errors();assert !e:e
    workspaceBill('pa-dup','save');e=errors();assert !e:e
}
test('11 the round-off is part of what Accounting shows as due') {
    def id=approved(bill([item(85.08)]))
    assert row('mantle.account.invoice.Invoice',[invoiceId:id]).unpaidTotal==100G
    cashAccount()
    def due=ok('zenith.accounting.OwnerServices.get#Workspace',[queryJson:'{"view":"suppliers"}'])
    due=due.workspace.invoices.find{it.id==id}
    assert due.due==100G
}
test('11 a bill saved before the fix shows and takes the rounded amount') {
    def account=cashAccount(), id=approved(bill([item(85.08)]))
    row('mantle.account.invoice.Invoice',[invoiceId:id]).set('unpaidTotal',100.39G).update()
    def e=pay(account,id,'100');assert !e:e
    def paid=row('mantle.account.invoice.Invoice',[invoiceId:id])
    assert [paid.unpaidTotal,paid.statusId]==[0G,'InvoicePmtSent']
}
def low={ String id,Map extra=[:] -> product(id,[reorderPoint:10G]+extra) }
def suggestions={ -> ok(P+'ReorderServices.get#ReorderSuggestions').items }
test('12 reorder leaves out removed and untracked products') {
    low('PA_QA_LOW',[purchasePrice:50G]);low('PA_QA_GONE',[purchasePrice:50G,salesDiscontinuationDate:day('2026-01-01')]);low('PA_QA_UNTRACKED',[purchasePrice:50G,inventoryTracked:'N'])
    def ids=suggestions()*.productId
    assert ids.contains('PA_QA_LOW') && !ids.contains('PA_QA_GONE') && !ids.contains('PA_QA_UNTRACKED')
}
test('12 reorder never uses the selling price as the buying price') {
    low('PA_QA_LOW',[purchasePrice:50G]);low('PA_QA_MRP',[mrpAmount:100G])
    def out=ok(P+'ReorderServices.create#ReorderPurchaseOrder',[vendorPartyId:VENDOR,unassigned:true])
    def lines=rows('mantle.order.OrderItem',[orderId:out.orderId])
    assert lines.find{it.productId=='PA_QA_LOW'}?.unitAmount==50G
    assert !lines.any{it.productId=='PA_QA_MRP'} && out.skippedCount>=1
}
test('13 a bill accepts every GST rate in the approved slab table') {
    def id=bill([item(1000,3)])
    assert row('mantle.account.invoice.Invoice',[invoiceId:id]).totalTaxAmount==30G
}
test('13 a rate outside the slab table is still refused') {
    call(P+'InvoiceWorkspaceServices.update#Workspace',[workspaceAction:'save',payloadJson:JsonOutput.toJson([
        header:[vendorPartyId:VENDOR,vendorInvoiceNumber:'PA-1',invoiceDate:'2026-12-12',currencyUomId:'INR',supplyNature:'REGULAR',itcEligible:'Y'],lines:[item(100,17)]])])
    assert errors()
}
test('18 a fully received order no longer blocks reordering') {
    low('PA_QA_LOW',[purchasePrice:50G])
    def id=approveOrder(order([[productId:'PA_QA_LOW',quantity:4G,unitAmount:50G]]))
    assert suggestions().find{it.productId=='PA_QA_LOW'}.onOrder
    make('mantle.product.receipt.AssetReceipt',[assetReceiptId:'PA_QA_RECEIPT',productId:'PA_QA_LOW',orderId:id,orderItemSeqId:rows('mantle.order.OrderItem',[orderId:id])[0].orderItemSeqId,receivedDate:ec.user.nowTimestamp,quantityAccepted:3G])
    assert suggestions().find{it.productId=='PA_QA_LOW'}.onOrder
    row('mantle.product.receipt.AssetReceipt',[assetReceiptId:'PA_QA_RECEIPT']).set('quantityAccepted',4G).update()
    assert !suggestions().find{it.productId=='PA_QA_LOW'}.onOrder
}
test('19 a sent RFQ can be cancelled') {
    make('zenith.erp.purchase.PurchaseRfq',[rfqId:'PA_QA_RFQ',organizationPartyId:ORG,statusId:'RfqDraft'])
    ['RfqSent','RfqCancelled'].each { ok(P+'RfqServices.update#Rfq',[rfqId:'PA_QA_RFQ',statusId:it]) }
    assert row('zenith.erp.purchase.PurchaseRfq',[rfqId:'PA_QA_RFQ']).statusId=='RfqCancelled'
}
def challan={ returned ->
    make('zenith.erp.india.JobWorkChallan',[challanId:'PA_QA_JW',organizationPartyId:ORG,jobWorkerPartyId:VENDOR,issueDate:day('2026-12-01'),isDeemedSale:'N'])
    make('zenith.erp.india.JobWorkChallanItem',[challanId:'PA_QA_JW',itemSeqId:'01',productId:PRODUCT,issuedQuantity:10G,returnedQuantity:returned,scrapQuantity:0G])
}
def close={ Map args -> call(P+'JobWorkServices.update#ChallanStatus',[challanId:'PA_QA_JW']+args);errors() }
test('20 job work with goods still outside cannot be marked returned') { challan(0G);assert close([actualReturnDate:day('2026-12-20')]) }
test('20 job work cannot be returned on a future date') { challan(10G);assert close([actualReturnDate:new Timestamp(ec.user.nowTimestamp.time+5*86400000L)]) }
test('20 fully returned job work closes') { challan(10G);def e=close([actualReturnDate:day('2026-12-20')]);assert !e:e }
test('20 goods never returned can still be a deemed sale') { challan(0G);def e=close([actualReturnDate:day('2026-12-20'),isDeemedSale:'Y']);assert !e:e }
test('21 a bill can be due on its own date') {
    def id=bill([item(100)])
    row('mantle.account.invoice.Invoice',[invoiceId:id]).set('invoiceDate',Timestamp.valueOf('2026-12-12 15:30:00')).update()
    call(P+'PurchaseInvoiceServices.update#VendorBill',[invoiceId:id,updates:[dueDate:day('2026-12-12')]]);def e=errors();assert !e:e
}
test('21 a due date before the bill date is still refused') {
    def id=bill([item(100)])
    call(P+'PurchaseInvoiceServices.update#VendorBill',[invoiceId:id,updates:[dueDate:day('2026-12-11')]]);assert errors()
}
test('22 a large low-price delivery with a discount is accepted') {
    direct('PA-BIG',[linesJson:JsonOutput.toJson([[productId:PRODUCT,quantity:50000,unitCost:'0.37']]),discountAmount:'33.33']);def e=errors();assert !e:e
}
test('23 the 2B import matches bill numbers in any letter case') {
    def id=approved(bill([item(1000)],[vendorInvoiceNumber:'PA-2B-a']))
    // Mechanical identifiers for matching only; neither is a registered GSTIN.
    row('mantle.account.invoice.Invoice',[invoiceId:id]).set('supplierGstin','SYNTHETIC-SUPPLIER').update()
    row('zenith.erp.india.IndiaGstConfig',[organizationPartyId:ORG]).set('gstin','SYNTHETIC-BUYER').update()
    def body=JsonOutput.toJson([gstin:'SYNTHETIC-BUYER',rtnprd:'122026',b2b:[[ctin:'SYNTHETIC-SUPPLIER',inv:[[inum:'pa-2b-A',val:1180,items:[[txval:1000,iamt:0,camt:90,samt:90,csamt:0]]]]]]]).getBytes('UTF-8')
    def file=[get:{->body},getSize:{->(long)body.length},getName:{->'synthetic.json'},isFormField:{->false}] as org.apache.commons.fileupload2.core.FileItem
    assert ok('zenith.india.Gstr2Services.importAndReconcile#Gstr2b',[organizationPartyId:ORG,returnPeriod:'122026',gstr2bJsonFile:file]).matchedCount==1
}
def supplierAddress={ ->
    if(!row('moqui.basic.Geo',[geoId:'33'])) make('moqui.basic.Geo',[geoId:'33',geoTypeEnumId:'GEOT_STATE',geoName:'Tamil Nadu'])
    make('mantle.party.contact.ContactMech',[contactMechId:'PA_QA_ADDRESS',contactMechTypeEnumId:'CmtPostalAddress'])
    make('mantle.party.contact.PostalAddress',[contactMechId:'PA_QA_ADDRESS',stateProvinceGeoId:'33'])
}
test('24 an expired supplier address does not decide the tax state') {
    rows('zenith.erp.tax.TaxRegistration',[partyId:VENDOR])*.delete()
    def id=bill([item(100,0)])
    supplierAddress()
    def link=make('mantle.party.contact.PartyContactMech',[partyId:VENDOR,contactMechId:'PA_QA_ADDRESS',contactMechPurposeId:'PostalPrimary',fromDate:day('2020-01-01')])
    assert ok(P+'VendorBillValidationServices.resolve#SupplyStates',[invoiceId:id]).supplierState=='33'
    link.set('thruDate',day('2021-01-01')).update()
    call(P+'VendorBillValidationServices.resolve#SupplyStates',[invoiceId:id]);assert errors()
}
def returnLine={ rate ->
    if(!row('mantle.account.invoice.Invoice',[invoiceId:'PA_QA_RETURN'])) make('mantle.account.invoice.Invoice',[invoiceId:'PA_QA_RETURN',
        invoiceTypeEnumId:'InvoiceDebitNote',fromPartyId:VENDOR,toPartyId:ORG,statusId:'InvoiceInProcess',invoiceDate:day('2026-12-12'),currencyUomId:'INR'])
    // 9999 is a format-valid placeholder, not a classification.
    call(P+'ReturnServices.add#PurchaseReturnLine',[invoiceId:'PA_QA_RETURN',description:'Synthetic service',hsnSacCode:'9999',quantity:1G,amount:100G,taxPercentage:rate])
    errors()
}
test('13 a purchase return accepts every GST rate in the approved slab table') { def e=returnLine(3G);assert !e:e }
test('24 an expired supplier address does not decide the tax state of a return') {
    rows('zenith.erp.tax.TaxRegistration',[partyId:VENDOR])*.delete()
    rows('mantle.party.contact.PartyContactMech',[partyId:VENDOR])*.delete()
    supplierAddress()
    def link=make('mantle.party.contact.PartyContactMech',[partyId:VENDOR,contactMechId:'PA_QA_ADDRESS',contactMechPurposeId:'PostalPrimary',fromDate:day('2020-01-01')])
    def e=returnLine(18G);assert !e:e
    link.set('thruDate',day('2021-01-01')).update()
    assert returnLine(18G).contains('supply states')
}
// Real, committed requests at the same time, each in its own thread. Their products are retired afterwards.
def together={ List<Closure> requests ->
    def loader=Thread.currentThread().contextClassLoader, results=Collections.synchronizedMap([:])
    def threads=requests.withIndex().collect { Closure request,int index -> Thread.start {
        Thread.currentThread().contextClassLoader=loader
        def own=ec.factory.getExecutionContext()
        try {
            own.artifactExecution.disableAuthz();assert own.user.loginUser('purchase.pricing.qa','moqui')
            own.user.setPreference('ACTIVE_ORGANIZATION',ORG);results[index]=request(own)
        } catch(Throwable t) { results[index]='failed: '+t } finally { own.destroy() }
    } }
    threads*.join();results
}
def committed={ Closure work -> def out;ec.transaction.runRequireNew(60,null,{ out=work() });out }
def retire={ String id -> committed { row('mantle.product.Product',[productId:id]).set('salesDiscontinuationDate',day('2026-01-01')).update() } }
if(!only || '09'==only) {
    String hot='PA_QA_DUP_'+System.currentTimeMillis(), reference=hot[-15..-1]
    def store=rows('mantle.facility.Facility',[ownerPartyId:ORG])[0]?.facilityId ?:
        committed { make('mantle.facility.Facility',[facilityId:'PA_QA_HOT_WH',ownerPartyId:ORG,facilityName:'Synthetic audit store']);'PA_QA_HOT_WH' }
    String saved=committed { product(hot);bill([item(100,18,[productId:hot])],[vendorInvoiceNumber:reference]) }
    def received=new java.util.concurrent.CountDownLatch(1)
    def results=together([{ own ->
        own.transaction.begin(60)
        try {
            own.service.sync().name(P+'PurchaseInvoiceServices.receive#DirectPurchaseInvoice').parameters([invoiceId:saved,facilityId:store]).call()
            received.countDown();Thread.sleep(3000)
        } finally { received.countDown();own.transaction.commit() }
        own.message.errorsString ?: 'received'
    },{ own ->
        received.await()
        own.service.sync().name(P+'DirectPurchaseServices.receive#DirectPurchase').parameters([vendorPartyId:VENDOR,facilityId:store,requestId:UUID.randomUUID().toString(),
            vendorInvoiceNumber:reference,invoiceDate:'2026-12-12',deliveryDate:'2026-12-12',pricesIncludeGst:'X',linesJson:JsonOutput.toJson([[productId:hot,quantity:1,unitCost:100]])]).call()
        own.message.errorsString ?: 'received'
    }])
    def lots=rows('mantle.product.asset.Asset',[productId:hot]).size()
    if(lots==1 && results[0]=='received' && results[1].contains('already in stock')) passed++
    else failures.add('09 one bill received on both screens at once adds its goods once :: lots '+lots+', '+results.toString().take(250))
    retire(hot)
}
if(!only || '09'==only) {
    // The vendor id comes from the browser. Another company's vendor must stay free.
    def held=new java.util.concurrent.CountDownLatch(1), free=new java.util.concurrent.CountDownLatch(1)
    def results=together([{ own ->
        own.transaction.begin(60)
        try {
            own.service.sync().name(P+'OperationsServices.lock#PurchaseOrganization').parameters([organizationPartyId:ORG,vendorPartyId:'PP_QA_VENDOR_B']).call()
            assert !own.message.hasError()
            held.countDown();free.await(4,java.util.concurrent.TimeUnit.SECONDS)
        } finally { held.countDown();own.transaction.commit() }
    },{ own ->
        held.await()
        own.transaction.runRequireNew(60,null,{ own.entity.find('mantle.party.Party').condition('partyId','PP_QA_VENDOR_B').forUpdate(true).useCache(false).disableAuthz().one() })
        free.countDown()
    }])
    if(results[0]==true) passed++ else failures.add("09 a request never locks another company's vendor :: "+results.toString().take(250))
}
if(!only || '10'==only) {
    String hot='PA_QA_HOT_'+System.currentTimeMillis()
    committed { low(hot,[purchasePrice:50G]) }
    def start=new java.util.concurrent.CyclicBarrier(2)
    def click={ own -> start.await();own.service.sync().name(P+'ReorderServices.create#ReorderPurchaseOrder').parameters([vendorPartyId:VENDOR,unassigned:true]).call()?.orderId }
    together([click,click])
    def saved=rows('mantle.order.OrderItem',[productId:hot])
    if(saved.size()==1) passed++ else failures.add('10 two reorder clicks at once make one order :: made '+saved.size())
    retire(hot)
}
// How one supplier bill shows its GST. X: no GST. N: added on top. Y: inside the price. Empty: saved before the choice existed.
def choiceBill={ String choice,List lines,Map header=[:] -> bill(lines,(choice ? [pricesIncludeGst:choice] : [:])+header) }
def typed={ price,tax,Map extra=[:] -> item(0,tax,[amountWithTax:price,priceBasis:'inclusive']+extra) }
def billRow={ String id -> row('mantle.account.invoice.Invoice',[invoiceId:id]) }
def payable={ String id -> def b=billRow(id);b.invoiceTotal+(b.roundOffAmount ?: 0G) }
def settles={ String id,amount ->
    assert payable(id)==amount
    def account=cashAccount();approved(id)
    def e=pay(account,id,amount.toString());assert !e:e
    assert [billRow(id).unpaidTotal,billRow(id).statusId]==[0G,'InvoicePmtSent']
}
// Starts from no saved setting, whatever the shop had before; every case is rolled back.
def salesGst={ String value ->
    rows('zenith.erp.base.CompanySettings',[organizationPartyId:ORG,settingKey:'SALES_WITH_GST'])*.delete()
    if(value) make('zenith.erp.base.CompanySettings',[organizationPartyId:ORG,settingKey:'SALES_WITH_GST',settingValue:value])
}
def stockCost={ String choice,List lines ->
    call(P+'InvoiceWorkspaceServices.update#Workspace',[workspaceAction:'create',payloadJson:JsonOutput.toJson([header:[vendorPartyId:VENDOR,vendorInvoiceNumber:'PA-COST',
        invoiceDate:'2026-12-12',currencyUomId:'INR',supplyNature:'REGULAR',itcEligible:'Y',pricesIncludeGst:choice ?: ''],lines:lines,facilityId:FAC])])
    def e=errors();assert !e:e
    rows('mantle.product.asset.Asset',[facilityId:FAC,productId:PRODUCT])*.acquireCost
}
test('bill choice: GST inside the price') { def id=choiceBill('Y',[typed(100,18)]);def b=billRow(id);assert [b.pricesIncludeGst,b.invoiceTotal,b.totalTaxAmount]==['Y',100G,15.26G];settles(id,100) }
test('bill choice: GST added on top') { def id=choiceBill('N',[item(100)]);def b=billRow(id);assert [b.pricesIncludeGst,b.totalTaxableAmount,b.invoiceTotal]==['N',100G,118G];settles(id,118) }
test('bill choice: no GST on the bill') { def id=choiceBill('X',[item(100,0)]);def b=billRow(id);assert [b.pricesIncludeGst,b.totalTaxAmount,b.invoiceTotal]==['X',0G,100G];settles(id,100) }
test('bill choice: a no-GST bill cannot hold a GST line') {
    call(P+'InvoiceWorkspaceServices.update#Workspace',[workspaceAction:'save',payloadJson:JsonOutput.toJson([header:[vendorPartyId:VENDOR,vendorInvoiceNumber:'PA-X',
        invoiceDate:'2026-12-12',currencyUomId:'INR',supplyNature:'REGULAR',itcEligible:'Y',pricesIncludeGst:'X'],lines:[item(100,18)]])])
    assert errors().contains('no GST')
}
test('bill choice: mixed rates inside the price') { def id=choiceBill('Y',[typed(100,18,[quantity:3]),typed(250,5),typed(40,0)]);assert billRow(id).invoiceTotal==590G;settles(id,590) }
test('bill choice: mixed rates added on top') { def id=choiceBill('N',[item(100,18,[quantity:3]),item(200,5),item(40,0)]);assert billRow(id).invoiceTotal==604G;settles(id,604) }
test('bill choice: discount with GST inside the price') { def id=choiceBill('Y',[typed(100,18,[quantity:3,discountPercent:10])]);assert billRow(id).invoiceTotal==270G;settles(id,270) }
test('bill choice: discount with GST added on top') { def id=choiceBill('N',[item(100,18,[quantity:3,discountPercent:10])]);assert payable(id)==319G;settles(id,319) }
test('bill choice: a half rupee inside the price rounds like the printed bill') { def id=choiceBill('Y',[typed(100.5,18)]);assert billRow(id).invoiceTotal==100.5G;settles(id,101) }
test('bill choice: odd paise inside the price add up to the printed bill') { def id=choiceBill('Y',[typed(33.33,12,[quantity:7]),typed(9.99,5,[quantity:3])]);assert billRow(id).invoiceTotal==263.28G;settles(id,263) }
test('bill choice: a draft can be changed from inside the price to added on top') {
    def id=choiceBill('Y',[typed(100,18)]), b=billRow(id), line=rows('mantle.account.invoice.InvoiceItem',[invoiceId:id])[0]
    ok(P+'InvoiceWorkspaceServices.update#Workspace',[workspaceAction:'save',payloadJson:JsonOutput.toJson([invoiceId:id,version:b.lastUpdatedStamp.time.toString(),
        header:[vendorInvoiceNumber:'PA-1',itcEligible:'Y',pricesIncludeGst:'N'],lines:[item(100,18,[invoiceItemSeqId:line.invoiceItemSeqId])]])])
    assert [billRow(id).pricesIncludeGst,billRow(id).invoiceTotal]==['N',118G]
}
test('bill choice: an old bill keeps its amounts and stays without a choice') {
    def id=choiceBill(null,[typed(100,18,[quantity:3])]), before=billRow(id)
    def amounts={ b -> [b.pricesIncludeGst,b.totalTaxableAmount,b.totalTaxAmount,b.invoiceTotal,b.roundOffAmount,b.unpaidTotal] }
    assert amounts(before)==[null,254.23729G,45.76G,299.9973G,0.00271G,300G] : amounts(before)
    def view=ok(P+'InvoiceWorkspaceServices.get#Workspace',[invoiceId:id,queryJson:'{"mode":"invoice"}']).result.invoice
    assert view.pricesIncludeGst==''
    ok(P+'InvoiceWorkspaceServices.update#Workspace',[workspaceAction:'save',payloadJson:JsonOutput.toJson([invoiceId:id,version:view.version,
        header:[vendorInvoiceNumber:'PA-1',itcEligible:'Y',pricesIncludeGst:'',notes:'Synthetic note'],lines:view.lines])])
    assert amounts(billRow(id))==amounts(before)
}
test('bill choice: an unknown answer is refused') {
    call(P+'InvoiceWorkspaceServices.update#Workspace',[workspaceAction:'save',payloadJson:JsonOutput.toJson([header:[vendorPartyId:VENDOR,vendorInvoiceNumber:'PA-Q',
        invoiceDate:'2026-12-12',currencyUomId:'INR',supplyNature:'REGULAR',itcEligible:'Y',pricesIncludeGst:'Q'],lines:[item(100)]])])
    assert errors().contains('GST')
}
test('bill choice: reverse charge bills keep no choice') { assert billRow(choiceBill('Y',[item(100)],[supplyNature:'RCM'])).pricesIncludeGst==null }
[[null,118,100],['N',118,100],['Y',100,84.7458]].each { setting,added,inside ->
    test('bill choice: stock cost when sales with GST is '+(setting ?: 'not set')) {
        salesGst(setting);assert stockCost('N',[item(100)])==[added as BigDecimal]
    }
    test('bill choice: stock cost of a price with GST when sales with GST is '+(setting ?: 'not set')) {
        salesGst(setting);def cost=stockCost('Y',[typed(100,18)])[0];assert cost==inside as BigDecimal : cost
    }
    test('bill choice: stock cost without GST when sales with GST is '+(setting ?: 'not set')) {
        // Ten pieces at 100 each from a home maker who gives no GST bill.
        salesGst(setting);assert stockCost('X',[item(100,0,[quantity:10])])==[100G]
        def b=rows('mantle.account.invoice.Invoice',[vendorInvoiceNumber:'PA-COST'])[0]
        assert [b.invoiceTotal,b.roundOffAmount ?: 0G,row('mantle.product.Product',[productId:PRODUCT]).purchasePrice]==[1000G,0G,100G]
    }
    test('bill choice: an old draft keeps its stock cost when sales with GST is '+(setting ?: 'not set')) { salesGst(setting);assert stockCost(null,[item(100)])==[100G] }
}
test('bill choice: discount and quantity in a stock cost with GST') { salesGst(null);assert stockCost('N',[item(100,18,[quantity:3,discountPercent:10])])==[106.2G] }
def suggestion={ -> def p=ok(P+'InvoiceWorkspaceServices.get#Workspace',[queryJson:JsonOutput.toJson([mode:'product',productId:PRODUCT])]).result.options[0];[p.amount,p.buyingRate] }
test('bill choice: a price with GST comes back exactly for the next bill') { stockCost('Y',[typed(100,18)]);def s=suggestion();assert [s[0],(s[1]*1.18G).setScale(2,java.math.RoundingMode.HALF_UP)]==[84.75G,100G] }
[[null,100],['N',100],['X',100]].each { choice,rate -> test('bill choice: the saved purchase price keeps its rule, answer '+(choice ?: 'missing')) {
    stockCost(choice,[item(100,choice=='X' ? 0:18)]);assert suggestion()==[rate as BigDecimal,rate as BigDecimal]
    assert ok(P+'OperationsServices.get#PurchaseOrderLinePrice',[productId:PRODUCT,quantity:1G]).unitAmount==rate
} }
test('bill choice: a reverse charge bill may carry a GST rate after No') {
    def id=choiceBill('X',[item(100,0)])
    rows('mantle.account.invoice.InvoiceItem',[invoiceId:id]).each { ok(P+'PurchaseInvoiceServices.delete#VendorBillLine',[invoiceId:id,invoiceItemSeqId:it.invoiceItemSeqId]) }
    ok(P+'PurchaseInvoiceServices.update#VendorBill',[invoiceId:id,updates:[isReverseCharge:'Y']])
    ok(P+'PurchaseInvoiceServices.add#VendorBillLine',[invoiceId:id,productId:PRODUCT,description:'Synthetic item',quantity:1G,amount:100G,discountPercent:0G,taxPercentage:18G])
}
// A payment in Accounting stops on its cash account, after it locked the company and before it saves. Then a bill is saved.
if(!only || 'payment'==only) {
    String FA='mantle.account.financial.FinancialAccount', setting='zenith.erp.base.CompanySettings'
    def saveMoney={ own,Map data -> own.service.sync().name('zenith.accounting.OwnerServices.save#Money').parameters([payloadJson:JsonOutput.toJson([requestId:UUID.randomUUID().toString(),date:'2026-12-01']+data)]).call();own.message.errorsString ?: 'saved' }
    def before=row(setting,[organizationPartyId:ORG,settingKey:'OWNER_CASHBOOK_ENABLED'])?.settingValue
    def cashbook={ value -> committed { ec.entity.makeValue(setting).setAll([organizationPartyId:ORG,settingKey:'OWNER_CASHBOOK_ENABLED',settingValue:value]).createOrUpdate() } }
    cashbook('Y')
    String name='Synthetic cash '+System.currentTimeMillis();committed { assert saveMoney(ec,[kind:'ACCOUNT',name:name,accountType:'CASH',amount:'100'])=='saved' : errors() }
    def account=rows(FA,[organizationPartyId:ORG,finAccountName:name])[0].finAccountId, stopped=new java.util.concurrent.CountDownLatch(1)
    def results=together([{ own ->
        own.transaction.begin(60)
        try { own.entity.find(FA).condition('finAccountId',account).forUpdate(true).one();stopped.countDown();Thread.sleep(3000) }
        finally { stopped.countDown();own.transaction.commit() }
        'saved'
    },{ own -> stopped.await();saveMoney(own,[kind:'PAY',accountId:account,partyId:VENDOR,amount:'10',method:'CASH',description:'Synthetic payment',advance:true,allocations:[]])
    },{ own -> stopped.await();Thread.sleep(1200)
        own.service.sync().name(P+'InvoiceWorkspaceServices.update#Workspace').parameters([workspaceAction:'save',payloadJson:JsonOutput.toJson([header:[vendorPartyId:VENDOR,
            vendorInvoiceNumber:name[-13..-1],invoiceDate:'2026-12-12',currencyUomId:'INR',supplyNature:'REGULAR',itcEligible:'Y'],lines:[item(100)]])]).call();own.message.errorsString ?: 'saved'
    }])
    if((0..2).every { results[it]=='saved' }) passed++ else failures.add('a payment and a supplier bill at the same moment are both saved :: '+results.toString().take(250))
    // Leave the setting as it was. A row left behind makes cashAccount() fail in the next run on this database.
    if(before) cashbook(before) else committed { ec.entity.find(setting).condition([organizationPartyId:ORG,settingKey:'OWNER_CASHBOOK_ENABLED']).deleteAll() }
}
String report='PURCHASE_AUDIT passed='+passed+' failed='+failures.size()+failures.collect{'\n  FAIL '+it}.join('')
println report
assert !failures : failures.size()+' of '+(passed+failures.size())+' cases failed'
return 'PURCHASE_AUDIT '+passed+' passed'
