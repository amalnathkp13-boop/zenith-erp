// Actual native writers on existing synthetic controls. Default: roll back everything.
// Optional tax.qa.native.commit=true requires a separate disposable database clone, destroyed after the run.
assert System.getProperty('tax.qa.disposable') == 'true'
assert ec.user.username == 'tax.qa' && ec.user.getPreference('ACTIVE_ORGANIZATION') == 'TAX_QA_A'
def nativeCommit=System.getProperty('tax.qa.native.commit')=='true'
assert !nativeCommit || System.getProperty('moqui.conf') == 'conf/HsnNativeCommitQaConf.xml'
def committed=false
def orderBegan=false
def checks=[]
def check={label,ok -> assert ok:label; checks << label}
def call={name,args ->
    def out
    if (!nativeCommit && name == 'zenith.pos.PosSyncServices.sync#PosTransactionInvoice') {
        // Execute the unchanged native action in our rollback, rather than force-new on uncommitted fixtures.
        // This verifies its entity/EECA behavior, not asynchronous commit timing.
        ec.context.push([transactionId:args.transactionId])
        try {
            ec.service.getServiceDefinition(name).xmlAction.run(ec)
            out=[invoiceId:ec.context.invoiceId,skipped:ec.context.skipped]
        } finally {ec.context.pop()}
    } else out=ec.service.sync().name(name).parameters(args).call()
    assert !ec.message.hasError():ec.message.errorsString
    out
}
def read={entity,idField,id -> ec.entity.find(entity).condition(idField,id).useCache(false).one()}
def began=ec.transaction.begin(300);assert began
try {
    // The public Mantle QA seed uses ItemServiceProduct; these existing POS fee writers use ItemService.
    // Install its structural enum alias inside this disposable rollback only, never on a live runtime.
    if (!read('moqui.basic.Enumeration','enumId','ItemService')) ec.entity.makeValue('moqui.basic.Enumeration')
        .setAll([enumId:'ItemService',enumTypeId:'ItemType',parentEnumId:'ItemSales',description:'Service Product']).create()
    def legacySale=ec.web.parameters.hsnBillingLegacy == 'true'
    def missingHsn=ec.web.parameters.hsnBillingMissingHsn == 'true'
    def fixtureSuffix=nativeCommit && legacySale ? '_LEGACY' : ''
    def fixtureFacility='TAX_QA_HSN_F'+fixtureSuffix, fixtureTerminal='TAX_QA_HSN_T'+fixtureSuffix
    def product=read('mantle.product.Product','productId','TAX_QA_P18')
    product.setAll([productTaxCode:'1001',hsnCode:'1001',uqcEnumId:'NOS',inventoryTracked:'Y',mrpAmount:100G]).update()
    ec.entity.makeValue('mantle.facility.Facility').setAll([facilityId:fixtureFacility,ownerPartyId:'TAX_QA_A',facilityName:'Disposable HSN billing',facilityTypeEnumId:'FcTpRetailStore']).create()
    ec.entity.makeValue('zenith.erp.pos.PosTerminal').setAll([terminalId:fixtureTerminal,organizationPartyId:'TAX_QA_A',terminalName:'Disposable HSN billing',facilityId:fixtureFacility,countryGeoId:'IND',regionGeoId:'29',stateCode:'29',isActive:'Y']).create()
    def stock=call('zenith.inventory.InventoryStockServices.adjust#AssetOnHand',[organizationPartyId:'TAX_QA_A',productId:product.productId,facilityId:fixtureFacility,quantityDiff:100G,reason:'Disposable existing QA control'])
    def sid=call('zenith.pos.PosServices.open#PosSession',[terminalId:fixtureTerminal,openingCash:0G]).sessionId
    def tid=call('zenith.pos.PosServices.create#PosTransaction',[sessionId:sid,reuseOpenCart:false]).transactionId
    call('zenith.pos.PosServices.add#PosTransactionItem',[transactionId:tid,productId:product.productId,quantity:2G,unitPrice:100G,taxOn:'N'])
    if (ec.web.parameters.hsnBillingFee == 'true') {
        call('update#zenith.erp.pos.PosTransaction',[transactionId:tid,additionalFee:100G])
        call('zenith.pos.PosServices.recalculate#TransactionTotals',[transactionId:tid])
    }
    def draft=read('zenith.erp.pos.PosTransaction','transactionId',tid)
    def amount=draft.payableAmount
    call('zenith.pos.PosServices.process#PosPayment',[transactionId:tid,paymentMethod:'Cash',amount:amount])
    def missingUnit=ec.web.parameters.hsnBillingReject == 'true'
    def hasFee=ec.web.parameters.hsnBillingFee == 'true'
    if (missingUnit) {product.uqcEnumId=null;product.update()}
    if (missingHsn) {product.setAll([hsnCode:null,sacCode:null,productTaxCode:null]).update();ec.entity.find('zenith.erp.pos.PosTransactionItem').condition('transactionId',tid).one().set('productTaxCode',null).update()}
    call('zenith.pos.PosServices.complete#PosTransaction',[transactionId:tid])
    if (nativeCommit && legacySale) {
        ec.entity.find('zenith.erp.pos.PosTransactionItem').condition('transactionId',tid).one().set('uqcCode',null).update()
        product.setAll([hsnCode:'0101',uqcEnumId:'KGS']).update()
    }
    if (nativeCommit) {ec.transaction.commit(began);committed=true}
    def completed=read('zenith.erp.pos.PosTransaction','transactionId',tid)
    check('Native POS completes and retains paid total',completed.statusId=='PtCompleted' && completed.paidAmount==amount && completed.grandTotal==(hasFee ? 300G : 200G))
    check('Native POS reduces stock once by sold quantity',read('mantle.product.asset.Asset','assetId',stock.assetId).quantityOnHandTotal==98G)
    if ((ec.web.parameters.hsnBillingMasterEdit == 'true')) {
        def editBegan=nativeCommit ? ec.transaction.begin(300) : false
        product.setAll([hsnCode:'0101',uqcEnumId:'KGS']).update()
        if (nativeCommit) ec.transaction.commit(editBegan)
    }
    if (legacySale && !nativeCommit) {
        ec.entity.find('zenith.erp.pos.PosTransactionItem').condition('transactionId',tid).one().set('uqcCode',null).update()
        product.setAll([hsnCode:'0101',uqcEnumId:'KGS']).update()
    }
    def mirrored=call('zenith.pos.PosSyncServices.sync#PosTransactionInvoice',[transactionId:tid])
    assert mirrored.invoiceId : mirrored
    def inv=read('mantle.account.invoice.Invoice','invoiceId',mirrored.invoiceId)
    def line=ec.entity.find('mantle.account.invoice.InvoiceItem').condition('invoiceId',inv.invoiceId).condition('itemTypeEnumId','ItemProduct').one()
    check('POS mirror preserves bill amount and number',inv.invoiceTotal==completed.grandTotal && inv.customInvoiceNumber==completed.transactionNumber)
    check('POS mirror captures code and reporting unit',(missingHsn ? !line.hsnSacCode : line.hsnSacCode=='1001') && ((missingUnit || legacySale || missingHsn) ? !line.uqcCode : line.uqcCode=='NOS') && line.quantity==2G && line.amount==100G)
    def replay=call('zenith.pos.PosSyncServices.sync#PosTransactionInvoice',[transactionId:tid])
    check('POS mirror replay reuses invoice without stock deduction',replay.invoiceId==inv.invoiceId && replay.skipped=='already_synced' && read('mantle.product.asset.Asset','assetId',stock.assetId).quantityOnHandTotal==98G)

    if (hasFee && !nativeCommit) {
        def saleLine=ec.entity.find('zenith.erp.pos.PosTransactionItem').condition('transactionId',tid).one()
        def revision=call('zenith.pos.PosBillRevisionServices.save#BillRevision',[moduleId:'pos',transactionId:tid,sessionId:sid,
            editReason:'Disposable fee revision regression',editType:'PRICE_CHANGE',editItemSeqId:saleLine.itemSeqId,newPrice:'110']).revision
        check('Fee bill revision succeeds',revision?.success)
        def revised=read('mantle.account.invoice.Invoice','invoiceId',inv.invoiceId)
        check('Fee revision retains invoice identity and issues successfully',revised.statusId=='InvoiceFinalized' && revised.customInvoiceNumber==inv.customInvoiceNumber)
        check('Price-only revision does not change physical stock',read('mantle.product.asset.Asset','assetId',stock.assetId).quantityOnHandTotal==98G)
    }
    if (nativeCommit) {orderBegan=ec.transaction.begin(300);assert orderBegan}
    product.setAll([hsnCode:'1001',uqcEnumId:'NOS']).update()
    if (!read('mantle.product.store.ProductStore','productStoreId','DEFAULT_STORE')) ec.entity.makeValue('mantle.product.store.ProductStore').setAll([productStoreId:'DEFAULT_STORE',storeName:'Disposable native order default']).create()
    def oid=call('zenith.sales.SalesInvoiceServices.create#SalesOrder',[organizationPartyId:'TAX_QA_A',customerPartyId:'TAX_QA_CUST',currencyUomId:'INR']).orderId
    call('update#mantle.order.OrderHeader',[orderId:oid,documentType:'SALES_ORDER']) // Same initialization as EditOrder.convertToInvoice.
    def part=ec.entity.find('mantle.order.OrderPart').condition('orderId',oid).one()
    call('mantle.order.OrderServices.create#OrderItem',[orderId:oid,orderPartSeqId:part.orderPartSeqId,productId:product.productId,itemTypeEnumId:'ItemProduct',quantity:2G,unitAmount:100G,productTaxCode:'1001'])
    call('zenith.sales.SalesLineServices.reconcile#OpenSalesOrder',[orderId:oid])
    def orderLine=ec.entity.find('mantle.order.OrderItem').condition('orderId',oid).one()
    def inputs=[[orderItemSeqId:orderLine.orderItemSeqId,productId:product.productId,quantity:orderLine.quantity,unitAmount:orderLine.unitAmount,productTaxCode:orderLine.productTaxCode,isTaxInclusive:orderLine.isTaxInclusive,discountPercent:orderLine.discountPercent,discountAmount:orderLine.discountAmount]]
    def result=call('zenith.sales.SalesInvoiceServices.create#SalesInvoice',[organizationPartyId:'TAX_QA_A',customerPartyId:'TAX_QA_CUST',sourceOrderId:oid,sourceOrderPartSeqId:part.orderPartSeqId,currencyUomId:'INR',items:inputs])
    def converted=read('mantle.account.invoice.Invoice','invoiceId',result.invoiceId)
    def total=converted.invoiceTotal
    call('update#mantle.account.invoice.Invoice',[invoiceId:converted.invoiceId,statusId:'InvoiceFinalized'])
    def convertedLine=ec.entity.find('mantle.account.invoice.InvoiceItem').condition('invoiceId',converted.invoiceId).condition('itemTypeEnumId','ItemProduct').one()
    check('Native order conversion preserves accepted quantity and unit amount',convertedLine.quantity==orderLine.quantity && convertedLine.amount==orderLine.unitAmount)
    check('Native order conversion snapshots HSN and UQC',convertedLine.hsnSacCode=='1001' && convertedLine.uqcCode=='NOS')
    check('Issue leaves invoice total and POS stock unchanged',read('mantle.account.invoice.Invoice','invoiceId',converted.invoiceId).invoiceTotal==total && read('mantle.product.asset.Asset','assetId',stock.assetId).quantityOnHandTotal==98G)
    hsnBillingResult=[passed:checks.size(),checks:checks,nativeCommit:nativeCommit,posTotal:completed.grandTotal,posStock:98G,orderInvoiceTotal:total]
} finally {
    if (orderBegan) ec.transaction.rollback(orderBegan,'Disposable order controls removed',null)
    if (!committed) ec.transaction.rollback(began,'Disposable native HSN billing checks removed',null)
    ec.message.clearErrors()
}
