import groovy.json.JsonOutput

// Ownership checks with two made-up organizations. Disposable database only; see README.md.
// EntityFind.one() keeps only the key when the full primary key is given, so every caller below must compare the owner itself.
// Each case first uses a record of the other organization, which must be refused, then one of its own, which must still work.
assert System.getProperty('purchase.workspace.qa.disposable')=='true'
def ec=binding.hasVariable('ec') ? binding.getVariable('ec') : org.moqui.Moqui.executionContext
assert ec.user.username=='purchase.pricing.qa'
String A='PP_QA_A'
boolean authzOff=ec.artifactExecution.disableAuthz()
ec.entity.makeDataLoader().location(new File('docs/qa/owner-checks/fixture.xml').toURI().toString()).disableEntityEca(true).load()
assert !ec.message.hasError() : ec.message.errorsString
ec.cache.clearAllCaches()
// The cases run with normal authorization, as a shop user would.
ec.artifactExecution.enableAuthz()
def failures=[], passed=0
def errors={ -> def text=ec.message.errorsString ?: '';ec.message.clearErrors();text }
def call={ String name,Map args=[:] -> ec.service.sync().name(name).parameters(args).call() }
def row={ String entity,Map key -> ec.entity.find(entity).condition(key).useCache(false).disableAuthz().one() }
def count={ String entity,Map key -> ec.entity.find(entity).condition(key).useCache(false).disableAuthz().count() }
// The test request has no address, and some screens read it to tell the two surfaces apart.
def address=''
org.moqui.impl.screen.WebFacadeStub.HttpServletRequestStub.metaClass.getRequestURI={ -> address }
def screen={ String path,Map args=[:],String method='get' ->
    address='/apps/zenith/'+path
    def result=ec.screen.makeTest().baseScreenPath('apps').render('zenith/'+path,[moquiSessionToken:'TestSessionToken']+args,method)
    if(System.getProperty('owner.checks.show')=='true') println 'SHOW '+path+' '+args+' => '+(result.output ?: '').replaceAll(/\s+/,' ').take(400)+' | '+result.errorMessages.collect{it.toString().take(300)}
    result
}
def only=System.getProperty('owner.checks.case')
def test={ String name,Closure body ->
    if(only && !name.contains(only)) return
    ec.message.clearAll()
    try { body();passed++ }
    catch(Throwable t) { failures.add(name+' :: '+t.toString().readLines().findAll{it.trim()}.take(2).join(' ').take(300));if(System.getProperty('owner.checks.show')=='true') println 'WHY '+name+'\n'+t.toString().take(2500) }
    finally { ec.message.clearAll();ec.cache.clearAllCaches() }
}
// Requests commit, so names made here are new in every run.
String run=Long.toString(System.currentTimeMillis(),36)

test('hr document') {
    assert (screen('Hr/Directory/viewDocument',[documentId:'OC_DOC_B']).output ?: '').contains('Document unavailable')
    assert !(screen('Hr/Directory/viewDocument',[documentId:'OC_DOC_A']).output ?: '').contains('Document unavailable')
}
test('receipt template view') {
    assert !(screen('pos/ReceiptConfig/EditTemplate',[templateId:'OC_TPL_B']).output ?: '').contains('Synthetic company B')
    assert (screen('pos/ReceiptConfig/EditTemplate',[templateId:'OC_TPL_A']).output ?: '').contains('Synthetic company A')
}
test('receipt template save') {
    def name={ id -> row('zenith.erp.pos.PosReceiptTemplate',[templateId:id]).templateName }
    screen('pos/ReceiptConfig/EditTemplate/updateTemplate',[templateId:'OC_TPL_B',templateName:'Changed B'],'post')
    assert name('OC_TPL_B')=='Synthetic template B'
    screen('pos/ReceiptConfig/EditTemplate/updateTemplate',[templateId:'OC_TPL_A',templateName:'Changed A'],'post')
    assert name('OC_TPL_A')=='Changed A'
}
test('receipt template shop') {
    def shop={ -> row('zenith.erp.pos.PosReceiptTemplate',[templateId:'OC_TPL_A']).facilityId }
    screen('pos/ReceiptConfig/EditTemplate/updateTemplate',[templateId:'OC_TPL_A',facilityId:'OC_SHOP_B'],'post')
    assert shop()==null
    screen('pos/ReceiptConfig/EditTemplate/updateTemplate',[templateId:'OC_TPL_A',facilityId:'OC_SHOP_A'],'post')
    assert shop()=='OC_SHOP_A'
}
test('new receipt template shop') {
    def made={ shop -> count('zenith.erp.pos.PosReceiptTemplate',[templateName:run+shop,facilityId:shop]) }
    ['OC_SHOP_B','OC_SHOP_A'].each { screen('pos/ReceiptConfig/Templates/createTemplate',[templateName:run+it,companyName:'Synthetic',facilityId:it],'post') }
    assert made('OC_SHOP_B')==0
    assert made('OC_SHOP_A')==1
}
test('kot discount mode') {
    def saved={ mode -> count('zenith.erp.base.CompanySettings',[organizationPartyId:A,settingKey:'KOT_MODE_DISCOUNT_'+mode]) }
    ['OC_MODE_B','OC_MODE_A'].each { screen('kot/DiscountSettings/saveKotDiscount',[salesModeId:it,discountPercent:'5'],'post') }
    assert saved('OC_MODE_B')==0
    assert saved('OC_MODE_A')==1
}
test('counter assignment') {
    def assigned={ -> row('zenith.erp.pos.PosTerminalAssignment',[organizationPartyId:A,userId:'OC_CASHIER'])?.terminalId }
    ['OC_TERM_B','OC_TERM_MIXED_B','OC_TERM_MIXED'].each {
        call('zenith.pos.PosAccessServices.save#TerminalAssignment',[userId:'OC_CASHIER',terminalId:it])
        assert errors() && assigned()==null : it
    }
    call('zenith.pos.PosAccessServices.save#TerminalAssignment',[userId:'OC_CASHIER',terminalId:'OC_TERM_A'])
    assert !errors() && assigned()=='OC_TERM_A'
}
test('kot waiter') {
    def receipt={ waiter -> call('zenith.pos.KitchenPrintServices.get#CartReceipt',[waiterId:waiter,orderType:'Take Away',taxOn:'N',
        itemsJson:JsonOutput.toJson([[productId:'PP_QA_PRODUCT_A',quantity:1,unitPrice:10,manualPrice:'Y']])])?.receipt }
    def other=receipt('OC_WAITER_B'), otherErrors=errors()
    assert !other && otherErrors.contains('waiter')
    def own=receipt('OC_WAITER_A'), ownErrors=errors()
    assert own && !ownErrors : ownErrors
}
test('offline kitchen order') {
    def sync={ kot -> (screen('kot/KotBilling/syncOfflineSale',[sessionId:'OC_SES_A',saleJson:JsonOutput.toJson([version:2,operation:'checkout',offlineId:run+'-'+kot,
        organizationPartyId:A,terminalId:'OC_TERM_A',sessionId:'OC_SES_A',userId:ec.user.userId,kotId:kot,ts:System.currentTimeMillis(),
        items:[[productId:'PP_QA_PRODUCT_A',qty:1,price:10]],orderType:'Take Away',taxOn:'N',total:10,taxAmount:0,paymentMethod:'Cash',payments:[[method:'Cash',amount:10]]])],'post').errorMessages.join(' ')) }
    assert sync('OC_KOT_B').contains('no longer available')
    // The saved quote of the made-up ticket is empty, so its own order gets past the ownership check and stops at the next one.
    assert sync('OC_KOT_A').contains('original kitchen ticket changed')
}
test('released offline payment') {
    def release={ bill,attempt ->
        call('zenith.pos.PosOfflineServices.import#WorkspaceSale',[terminalId:'OC_TERM_A',sale:[version:2,offlineId:run+bill,terminalId:'OC_TERM_A',sessionId:'OC_SES_A',
            organizationPartyId:A,userId:ec.user.userId,items:[[productId:'PP_QA_PRODUCT_A',quantity:1]],taxOn:'N',ts:java.time.Instant.now().toString(),
            paymentMethod:'Cash',sourceTransactionId:bill,checkoutAttemptId:attempt,checkoutStockChecked:true]])
        [row('zenith.erp.pos.PosTransaction',[transactionId:bill]).releasedAttemptId,errors()]
    }
    assert release('OC_TX_B','OC-ATTEMPT-B-'+run)[0]==null
    def own=release('OC_TX_A','OC-ATTEMPT-A-'+run)
    assert own[0]=='OC-ATTEMPT-A-'+run : own
}
test('older offline reference') {
    def sync={ id -> call('zenith.pos.PosServices.import#OfflinePosSale',[terminalId:'OC_TERM_A',saleJson:JsonOutput.toJson([offlineId:id,terminalId:'OC_TERM_A',
        organizationPartyId:A,items:[[productId:'PP_QA_PRODUCT_A']],paymentMethod:'Cash'])])?.offlineId }
    def other=sync('OC-OFFLINE-B'), otherErrors=errors()
    assert !other && otherErrors.contains('original session')
    assert sync('OC-OFFLINE-A')=='OC-OFFLINE-A'
}
test('lead source') {
    def save={ id -> call('zenith.crm.CampaignWorkspaceServices.save#WorkspaceSource',[leadSourceId:id,description:'Renamed '+id+run,defaultMedium:'x']);errors() }
    ['OC_SRC_B','OC_SRC_SHARED'].each { assert save(it) && !row('zenith.erp.crm.LeadSource',[leadSourceId:it]).description.startsWith('Renamed') : it }
    assert !save('OC_SRC_A') && row('zenith.erp.crm.LeadSource',[leadSourceId:'OC_SRC_A']).description=='Renamed OC_SRC_A'+run
}
test('campaign save') {
    def save={ id -> call('zenith.crm.CampaignWorkspaceServices.save#WorkspaceCampaign',[campaignId:id,campaignName:'Renamed '+id+run,leadSourceId:'OC_SRC_A',medium:'x',isActive:'Y']);errors() }
    assert save('OC_CMP_B') && row('zenith.erp.crm.CrmCampaign',[campaignId:'OC_CMP_B']).campaignName=='Synthetic campaign B'
    assert !save('OC_CMP_A') && row('zenith.erp.crm.CrmCampaign',[campaignId:'OC_CMP_A']).campaignName=='Renamed OC_CMP_A'+run
}
test('campaign link') {
    def link={ id -> call('zenith.crm.CampaignWorkspaceServices.save#TrackingLink',[trackingCampaignId:id,destinationUrl:'https://example.com/'+run]);errors() }
    assert link('OC_CMP_B') && !count('zenith.erp.crm.CampaignTrackingLink',[campaignId:'OC_CMP_B'])
    assert !link('OC_CMP_A') && count('zenith.erp.crm.CampaignTrackingLink',[campaignId:'OC_CMP_A'])>0
}
test('activity view') {
    assert !(screen('Crm/Activities',[selectedActivityId:'OC_ACT_B']).output ?: '').contains('Synthetic call B')
    assert (screen('Crm/Activities',[selectedActivityId:'OC_ACT_A']).output ?: '').contains('Synthetic call A')
}
test('purchase line price') {
    def price={ id -> def out=call('zenith.purchase.OperationsServices.get#PurchaseOrderLinePrice',[productId:id,quantity:1G]);[out?.unitAmount,errors()] }
    def other=price('OC_ITEM_B')
    assert other[0]==null && other[1]
    def own=price('OC_ITEM_A')
    assert own[0]==41 && !own[1] : own
}
test('mode prices') {
    def modes={ id -> call('zenith.pos.ProductModePricingServices.get#ProductModePrices',[productId:id]).modes }
    assert !modes('OC_ITEM_B')
    assert modes('OC_ITEM_A')
}
test('mode price save') {
    def save={ id -> call('zenith.pos.ProductModePricingServices.save#ProductModePrices',[productId:id,modePricesJson:'{"OC_MODE_A":"12"}']);errors() }
    assert save('OC_ITEM_B') && !count('zenith.erp.pos.PosProductModePrice',[productId:'OC_ITEM_B'])
    def own=save('OC_ITEM_A')
    assert !own && count('zenith.erp.pos.PosProductModePrice',[productId:'OC_ITEM_A'])==1 : own
}
test('item code review') {
    def review={ id -> ec.service.sync().name('zenith.barcode.BarcodeServices.check#ProductCodeConflict').disableAuthz()
        .parameters([organizationPartyId:A,productId:id,code:'OC-OLD-CODE',reviewTransfer:true]).call().transferReview }
    assert !review('OC_ITEM_B')
    assert review('OC_ITEM_A')
}
test('item code screen') {
    def shown={ id -> screen('Inventory/EditProduct/reviewBarcodeConflict',[productId:id,pseudoId:'OC-OLD-CODE']).output ?: '' }
    def other=shown('OC_ITEM_B')
    assert other.contains('owning organization')
    def own=shown('OC_ITEM_A')
    assert own.contains('"token"')
}
test('item code transfer') {
    def move={ id -> screen('Inventory/EditProduct/transferBarcodeConflict',[productId:id,pseudoId:'OC-OLD-CODE',barcodeReviewToken:'0'*64],'post').errorMessages.join(' ') }
    def other=move('OC_ITEM_B')
    assert other.contains('Select a current product')
    // Its own item gets past the ownership check and stops at the made-up token.
    def own=move('OC_ITEM_A')
    assert own.contains('conflict changed')
}
test('variant delete') {
    call('zenith.inventory.ProductVariantServices.delete#ProductVariant',[productId:'OC_ITEM_B',variantId:'OC_VAR_B'])
    assert errors() && count('zenith.erp.inventory.ProductVariant',[variantId:'OC_VAR_B'])==1
    call('zenith.inventory.ProductVariantServices.delete#ProductVariant',[productId:'OC_ITEM_A',variantId:'OC_VAR_B'])
    assert errors() && count('zenith.erp.inventory.ProductVariant',[variantId:'OC_VAR_B'])==1
}
test('variant save') {
    def save={ id -> call('zenith.inventory.ProductVariantServices.save#ProductVariants',[productId:id,variantsJson:JsonOutput.toJson([type:'VtSize',rows:[[label:run,price:'5']]])]);errors() }
    assert save('OC_PLAIN_B') && !count('zenith.erp.inventory.VariantGroup',[baseProductId:'OC_PLAIN_B'])
    def own=save('OC_PLAIN_A')
    assert !own && count('zenith.erp.inventory.VariantGroup',[baseProductId:'OC_PLAIN_A'])==1 : own
}
// The supplier rule must hold with authorization on and off.
[on:'shop user',off:'called by other services'].each { mode,label ->
    test('serial supplier, '+label) {
        def register={ supplier,number ->
            def service=ec.service.sync().name('zenith.inventory.SerialTrackingServices.register#TrackedSerials')
                .parameters([productId:'OC_ITEM_A',facilityId:'OC_SHOP_A',serialNumbers:[number],supplierPartyId:supplier])
            if(mode=='off') service.disableAuthz()
            service.call();errors()
        }
        assert register('PP_QA_VENDOR_B','OC-SN-B'+run+mode).contains('supplier')
        def own=register('PP_QA_VENDOR_A','OC-SN-A'+run+mode)
        assert !own && count('zenith.erp.inventory.ProductSerialNumber',[serialNumber:'OC-SN-A'+run+mode])==1 : own
    }
}
test('sales customer') {
    assert !(screen('sales/CreateOrder',[customerPartyId:'PP_QA_VENDOR_B']).output ?: '').contains('Disposable Vendor B')
    assert (screen('sales/CreateOrder',[customerPartyId:'PP_QA_VENDOR_A']).output ?: '').contains('Disposable Vendor A')
}
test('purchase supplier') {
    def supplier={ id -> def out=call('zenith.purchase.InvoiceWorkspaceServices.get#Workspace',[queryJson:JsonOutput.toJson([mode:'supplier',supplierId:id])]);[out?.result?.supplier,errors()] }
    def other=supplier('PP_QA_VENDOR_B')
    assert !other[0] && other[1]
    def own=supplier('PP_QA_VENDOR_A')
    assert own[0]?.id=='PP_QA_VENDOR_A' && !own[1] : own
}

if(authzOff) ec.artifactExecution.disableAuthz()
println 'OWNER_CHECKS '+(failures ? 'FAIL ' : 'PASS ')+passed+' passed, '+failures.size()+' failed'
failures.each { println '  FAIL '+it }
assert !failures : failures.size()+' ownership checks failed'
