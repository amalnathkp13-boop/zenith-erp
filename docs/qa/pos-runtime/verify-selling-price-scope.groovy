// Installed only in the guarded disposable runtime; never accepts a real tenant or user.
assert System.getProperty('pos.qa.disposable')=='true' && ec.user.username=='pos.cashier.qa'
def prefix='SP_SC_'+UUID.randomUUID().toString().substring(0,8)
def productId=prefix+'_P',unpricedId=prefix+'_EMPTY',sessionId=prefix+'_S',assetId=prefix+'_A'
def checks=[],transactionIds=[]
def verify={name,ok->assert ok:name;checks.add(name)}
def call={name,params->def value=ec.service.sync().name(name).parameters(params).call();assert !ec.message.hasError():name+': '+ec.message.errorsString;value}
def preference=ec.user.getPreference('ACTIVE_ORGANIZATION')
def began=ec.transaction.begin(null);assert began
def result
try {
    def disabled=ec.artifactExecution.disableAuthz()
    try {
        ec.entity.makeValue('mantle.product.Product').setAll([productId:productId,pseudoId:productId,productName:'Synthetic cashier scope stock',
            ownerPartyId:'POS_QA_A',productTypeEnumId:'PtAsset',mrpAmount:100G,amountUomId:'OTH_ea',gstSlabId:'GST_0',inventoryTracked:'Y']).create()
        ec.entity.makeValue('mantle.product.ProductPrice').setAll([productPriceId:prefix+'_PRICE',productId:productId,vendorPartyId:'POS_QA_A',
            priceTypeEnumId:'PptList',price:85G,priceUomId:'INR',sellingPriceReady:'Y',fromDate:new java.sql.Timestamp(ec.user.nowTimestamp.time-60000L)]).create()
        ec.entity.makeValue('mantle.product.Product').setAll([productId:unpricedId,pseudoId:unpricedId,
            productName:'Synthetic selection-only parent',ownerPartyId:'POS_QA_A',productTypeEnumId:'PtAsset',inventoryTracked:'N']).create()
        // The same pack link distinguishes an explicitly priced single from a selection-only parent.
        [productId,unpricedId].each { id ->
            ec.entity.makeValue('zenith.erp.inventory.VariantGroup').setAll([variantGroupId:id+'_GROUP',
                baseProductId:id,groupName:'Synthetic single eligibility',variantTypeEnumId:'VtCustom']).create()
            ec.entity.makeValue('zenith.erp.inventory.ProductVariant').setAll([variantId:id+'_LINK',variantGroupId:id+'_GROUP',
                productId:'POS_QA_A_P18',attributeName:'Pack',attributeValue:'Separate pack',sortOrder:0]).create()
        }
        ec.entity.makeValue('mantle.product.asset.Asset').setAll([assetId:assetId,productId:productId,ownerPartyId:'POS_QA_A',facilityId:'POS_QA_A_FAC',
            assetTypeEnumId:'AstTpInventory',statusId:'AstAvailable',hasQuantity:'Y',quantityOnHandTotal:1000G,availableToPromiseTotal:1000G]).create()
        ec.entity.makeValue('mantle.product.asset.AssetDetail').setAll([assetDetailId:prefix+'_OPEN',assetId:assetId,productId:productId,
            effectiveDate:ec.user.nowTimestamp,quantityOnHandDiff:1000G,availableToPromiseDiff:1000G]).create()
        ec.entity.makeValue('zenith.erp.pos.PosSession').setAll([sessionId:sessionId,terminalId:'POS_QA_A_TERM1',organizationPartyId:'POS_QA_A',
            operatorPartyId:ec.user.userAccount.partyId,openDate:ec.user.nowTimestamp,statusId:'PsOpen',openingCash:0G,totalSales:0G,totalReturns:0G,totalTransactions:0L]).create()
        assert ec.entity.find('zenith.erp.pos.PosTerminalAssignment').condition([organizationPartyId:'POS_QA_A',userId:ec.user.userId]).one()?.terminalId=='POS_QA_A_TERM1':
            'Initialize the disposable cashier terminal assignment first'
    } finally {if(!disabled)ec.artifactExecution.enableAuthz()}
    ec.user.setPreference('ACTIVE_ORGANIZATION','')
    verify('Cashier really has no active-organization preference',!ec.user.getPreference('ACTIVE_ORGANIZATION'))
    def access=call('zenith.pos.PosAccessServices.assert#PosAccess',[sessionId:sessionId])
    verify('Persisted session and membership establish the cashier organization',access.allowed && access.organizationPartyId=='POS_QA_A')
    def prices=call('zenith.pricing.ProductPriceServices.get#SellingPrices',[organizationPartyId:'POS_QA_A',productIds:[productId],sessionId:sessionId])
    verify('Cashier reads saved Selling Price85 independently of MRP100',prices.prices[productId]==85G)
    ['RETAIL','WHOLESALE'].each {mode->
        def resolved=call('zenith.pos.PosServices.resolve#PosModePrice',[productId:productId,salesModeId:mode,sessionId:sessionId])
        verify(mode+' resolves without an active-org preference',resolved.unitPrice==85G && !resolved.blocked)
    }
    def options=call('zenith.pos.PosVariantServices.get#PosVariantOptions',[sessionId:sessionId,baseProductId:productId,salesModeId:'RETAIL'])
    verify('Single SKU is selectable at its saved Selling85 beside the pack',options.rows.find { it.id==productId }?.price==85G && options.rows.any { it.id=='POS_QA_A_P18' })
    def blocked=ec.resource.script('component://zenith-erp-pos/script/PosVariantParentLines.groovy',null,
        [items:[[productId:productId]],organizationPartyId:'POS_QA_A',pricingContext:[sessionId:sessionId]])
    verify('Recovery guard accepts explicitly priced single SKU without active-org preference',!blocked)
    def menu=call('zenith.pos.ProductModePricingServices.get#ModePriceOverrides',
        [productIds:[productId,unpricedId],salesModeId:'RETAIL',sessionId:sessionId])
    verify('KOT menu eligibility permits the priced single and blocks the selection-only parent',
        menu.singleSkuIds.contains(productId) && !menu.singleSkuIds.contains(unpricedId))
    // The existing catalogue tax exporter requires an explicit organization preference.
    // Keep the missing-preference checks around pricing, billing and stock independent.
    def catalog
    ec.user.setPreference('ACTIVE_ORGANIZATION','POS_QA_A')
    try { catalog=call('zenith.pos.PosServices.export#PosCatalog',[terminalId:'POS_QA_A_TERM1',includeCustomers:false]) }
    finally { ec.user.setPreference('ACTIVE_ORGANIZATION','') }
    def cachedSingle=catalog.products.find { it.productId==productId }
    verify('Offline catalogue retains single Selling85 without requiring a variant',cachedSingle?.listPrice==85G && cachedSingle.requiresVariant==false)
    verify('Offline catalogue keeps the unpriced parent blocked',catalog.products.find { it.productId==unpricedId }?.requiresVariant==true)
    def unpricedOptions=call('zenith.pos.PosVariantServices.get#PosVariantOptions',[sessionId:sessionId,baseProductId:unpricedId,salesModeId:'RETAIL'])
    verify('Online picker excludes the selection-only parent',!unpricedOptions.rows.any { it.id==unpricedId })
    def tx=call('zenith.pos.PosServices.create#PosTransaction',[sessionId:sessionId,reuseOpenCart:false]).transactionId
    transactionIds.add(tx)
    call('zenith.pos.PosServices.add#PosTransactionItem',[transactionId:tx,productId:productId,quantity:20G,taxOn:'N'])
    def line=ec.entity.find('zenith.erp.pos.PosTransactionItem').condition('transactionId',tx).one()
    verify('Native cashier add uses Selling Price for20 units',line.unitPrice==85G && line.quantity==20G && line.priceRequiresEntry=='N')
    def receipt=call('zenith.pos.KitchenPrintServices.get#CartReceipt',[sessionId:sessionId,itemsJson:groovy.json.JsonOutput.toJson([[productId:productId,quantity:1]]),taxOn:'N']).receipt
    verify('Kitchen receipt uses the same authorized billing session and price',receipt?.items?.getAt(0)?.rate==85G)
    call('zenith.pos.PosServices.process#PosPayment',[transactionId:tx,paymentMethod:'Cash',amount:1700G])
    call('zenith.pos.PosServices.complete#PosTransaction',[transactionId:tx])
    def bill=ec.entity.find('zenith.erp.pos.PosTransaction').condition('transactionId',tx).one()
    def asset=ec.entity.find('mantle.product.asset.Asset').condition('assetId',assetId).one()
    verify('Cashier completes a native1700 bill without the preference',bill.statusId=='PtCompleted' && bill.subtotal==1700G && bill.paidAmount==1700G)
    verify('Stock reduces1000 to980 after billing',asset.quantityOnHandTotal==980G && asset.availableToPromiseTotal==980G)
    def movements=ec.entity.find('mantle.product.asset.AssetDetail').condition('assetId',assetId).condition('quantityOnHandDiff','less-than',0).list()
    verify('Exactly one stock movement records the20 billed units',movements.size()==1 && movements[0].quantityOnHandDiff==-20G)
    def unpricedBlocked=ec.resource.script('component://zenith-erp-pos/script/PosVariantParentLines.groovy',null,
        [items:[[productId:unpricedId]],organizationPartyId:'POS_QA_A',pricingContext:[sessionId:sessionId]])
    verify('Shared billing/recovery guard refuses the unpriced parent',unpricedBlocked*.productId==[unpricedId])
    def foreign=ec.service.sync().name('zenith.pricing.ProductPriceServices.get#SellingPrices')
        .parameters([organizationPartyId:'POS_QA_B',productIds:['POS_QA_B_P18'],terminalId:'POS_QA_B_TERM1']).call()
    verify('A missing preference cannot grant access to another organization',ec.message.hasError() && !foreign.prices)
    ec.message.clearAll()
    result=[passed:true,checks:checks,stockBefore:1000,stockAfter:980,price:85,mrp:100]
} finally {
    ec.transaction.rollback(began,'Discard exact cashier scope and stock fixtures',null)
    ec.message.clearAll()
    def restore=ec.transaction.begin(null)
    try {ec.user.setPreference('ACTIVE_ORGANIZATION',preference ?: '');ec.transaction.commit(restore)}
    catch(Throwable error){ec.transaction.rollback(restore,'Restore disposable cashier preference',error);throw error}
    ec.web?.request?.removeAttribute('zenith.pos.authorizedOrganization')
}
def disabled=ec.artifactExecution.disableAuthz()
try {
    verify('No temporary cashier products remain',!ec.entity.find('mantle.product.Product').condition('productId','in',[productId,unpricedId]).count())
    verify('No temporary cashier bill or payment remains',!ec.entity.find('zenith.erp.pos.PosTransaction').condition('transactionId','in',transactionIds).count() &&
        !ec.entity.find('zenith.erp.pos.PosPayment').condition('transactionId','in',transactionIds).count())
    verify('No temporary single/pack relationship remains',!ec.entity.find('zenith.erp.inventory.VariantGroup').condition('variantGroupId','in',[productId+'_GROUP',unpricedId+'_GROUP']).count() &&
        !ec.entity.find('zenith.erp.inventory.ProductVariant').condition('variantId','in',[productId+'_LINK',unpricedId+'_LINK']).count())
    verify('No temporary cashier stock or session remains',!ec.entity.find('mantle.product.asset.Asset').condition('assetId',assetId).count() &&
        !ec.entity.find('zenith.erp.pos.PosSession').condition('sessionId',sessionId).count())
} finally {if(!disabled)ec.artifactExecution.enableAuthz()}
result.noFixturesPersisted=true
ec.context.sellingPriceScopeResult=result
return result
