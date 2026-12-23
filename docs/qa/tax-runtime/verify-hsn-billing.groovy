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
    def product=read('mantle.product.Product','productId','TAX_QA_P18')
    product.setAll([productTaxCode:'1001',hsnCode:'1001',uqcEnumId:'NOS',inventoryTracked:'Y',mrpAmount:100G]).update()
    ec.entity.makeValue('mantle.facility.Facility').setAll([facilityId:'TAX_QA_HSN_F',ownerPartyId:'TAX_QA_A',facilityName:'Disposable HSN billing',facilityTypeEnumId:'FcTpRetailStore']).create()
    ec.entity.makeValue('zenith.erp.pos.PosTerminal').setAll([terminalId:'TAX_QA_HSN_T',organizationPartyId:'TAX_QA_A',terminalName:'Disposable HSN billing',facilityId:'TAX_QA_HSN_F',countryGeoId:'IND',regionGeoId:'29',stateCode:'29',isActive:'Y']).create()
    def stock=call('zenith.inventory.InventoryStockServices.adjust#AssetOnHand',[organizationPartyId:'TAX_QA_A',productId:product.productId,facilityId:'TAX_QA_HSN_F',quantityDiff:100G,reason:'Disposable existing QA control'])
    def sid=call('zenith.pos.PosServices.open#PosSession',[terminalId:'TAX_QA_HSN_T',openingCash:0G]).sessionId
    def tid=call('zenith.pos.PosServices.create#PosTransaction',[sessionId:sid,reuseOpenCart:false]).transactionId
    call('zenith.pos.PosServices.add#PosTransactionItem',[transactionId:tid,productId:product.productId,quantity:2G,unitPrice:100G,taxOn:'N'])
    if (ec.web.parameters.hsnBillingFee == 'true') call('update#zenith.erp.pos.PosTransaction',[transactionId:tid,additionalFee:100G])
    def draft=read('zenith.erp.pos.PosTransaction','transactionId',tid)
    def amount=draft.payableAmount
    call('zenith.pos.PosServices.process#PosPayment',[transactionId:tid,paymentMethod:'Cash',amount:amount])
    if ((ec.web.parameters.hsnBillingReject == 'true') || ec.web.parameters.hsnBillingFee == 'true') {
        if (ec.web.parameters.hsnBillingFee != 'true') {product.uqcEnumId=null;product.update()}
        ec.service.sync().name('zenith.pos.PosServices.complete#PosTransaction').parameters([transactionId:tid]).call()
        if (ec.web.parameters.hsnBillingFee == 'true') check('Unclassified fee is rejected before GST bill issue',ec.message.hasError() && ec.message.errorsString.contains('additional fee needs a saved SAC'))
        else check('Native checkout rejects missing goods unit before bill issue',ec.message.hasError() && ec.message.errorsString.contains('Cannot complete bill, line') && ec.message.errorsString.contains('quantity unit'))
        hsnBillingResult=[passed:checks.size(),checks:checks]
        return
    }
    call('zenith.pos.PosServices.complete#PosTransaction',[transactionId:tid])
    if (nativeCommit) {ec.transaction.commit(began);committed=true}
    def completed=read('zenith.erp.pos.PosTransaction','transactionId',tid)
    check('Native POS completes and retains paid total',completed.statusId=='PtCompleted' && completed.paidAmount==amount && completed.grandTotal==200G)
    check('Native POS reduces stock once by sold quantity',read('mantle.product.asset.Asset','assetId',stock.assetId).quantityOnHandTotal==98G)
    if ((ec.web.parameters.hsnBillingMasterEdit == 'true')) {
        def editBegan=nativeCommit ? ec.transaction.begin(300) : false
        product.setAll([hsnCode:'0101',uqcEnumId:'KGS']).update()
        if (nativeCommit) ec.transaction.commit(editBegan)
    }
    def mirrored=call('zenith.pos.PosSyncServices.sync#PosTransactionInvoice',[transactionId:tid])
    assert mirrored.invoiceId : mirrored
    def inv=read('mantle.account.invoice.Invoice','invoiceId',mirrored.invoiceId)
    def line=ec.entity.find('mantle.account.invoice.InvoiceItem').condition('invoiceId',inv.invoiceId).condition('itemTypeEnumId','ItemProduct').one()
    check('POS mirror preserves bill amount and number',inv.invoiceTotal==completed.grandTotal && inv.customInvoiceNumber==completed.transactionNumber)
    check('POS mirror captures code and reporting unit',line.hsnSacCode=='1001' && line.uqcCode=='NOS' && line.quantity==2G && line.amount==100G)
    def replay=call('zenith.pos.PosSyncServices.sync#PosTransactionInvoice',[transactionId:tid])
    check('POS mirror replay reuses invoice without stock deduction',replay.invoiceId==inv.invoiceId && replay.skipped=='already_synced' && read('mantle.product.asset.Asset','assetId',stock.assetId).quantityOnHandTotal==98G)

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
