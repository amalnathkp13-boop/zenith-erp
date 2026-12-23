// Disposable regression only; never install this helper in production.
assert System.getProperty('pos.qa.disposable')=='true' && ec.user.isInGroup('ADMIN')
def exercise={ ->
    assert ec.user.isInGroup('ADMIN')
    assert ec.user.getPreference('ACTIVE_ORGANIZATION')=='POS_QA_A':'Initialize the disposable POS organization first'
    def call={n,p->def r=ec.service.sync().name(n).parameters(p).call();assert !ec.message.hasError():ec.message.errorsString;r}
    def checks=[]
    def verify={n,v->assert v:n;checks.add(n)}
    def key='SP_LC_'+java.util.UUID.randomUUID().toString().substring(0,8)+'_'
    def id={suffix->key+suffix}
    def prices={ids->call('zenith.pricing.ProductPriceServices.get#SellingPrices',[organizationPartyId:'POS_QA_A',productIds:ids,configuredOnly:true]).prices}
     def snapshot=ec.entity.find('zenith.erp.pos.PosTransaction').condition([organizationPartyId:'POS_QA_A',statusId:'PtCompleted']).orderBy('transactionId').limit(100).list().collect{new LinkedHashMap(it)}
     ['BLANK','DIFFERENT','OLD_ZERO','FREE','SAME','NO_MRP','INVALID_MRP','NEW'].each{suffix->
      def mrp=suffix=='NO_MRP'?null:suffix=='INVALID_MRP'?-1G:suffix=='FREE'?0G:100G
      call('store#mantle.product.Product',[productId:id(suffix),pseudoId:id(suffix),productName:'Synthetic legacy cutover '+suffix,ownerPartyId:'POS_QA_A',productTypeEnumId:'PtAsset',uqcEnumId:'NOS',amountUomId:'OTH_ea',gstSlabId:'GST_18',mrpAmount:mrp,purchasePrice:100G,inventoryTracked:'N'])
     }
     ['DIFFERENT':85G,'OLD_ZERO':0G,'FREE':85G,'SAME':100G].each{suffix,value->call('zenith.pricing.ProductPriceServices.set#SellingPrice',[productId:id(suffix),sellingPrice:value])}
     ec.entity.find('mantle.product.ProductPrice').condition('productId','in',['DIFFERENT','OLD_ZERO','FREE','SAME'].collect{id(it)}).list().each{it.set('sellingPriceReady',null).update()}
     ec.web?.request?.removeAttribute('zenith.sellingPrices.POS_QA_A.INR.configured')
     def legacyBefore=call('zenith.pricing.ProductPriceServices.get#SellingPrices',[organizationPartyId:'POS_QA_A',productIds:['BLANK','DIFFERENT','OLD_ZERO','FREE','SAME'].collect{id(it)}]).prices
     verify('Deploying alone preserves legacy MRP and zero-MRP general fallback',legacyBefore[id('BLANK')]==100G && legacyBefore[id('DIFFERENT')]==100G && legacyBefore[id('OLD_ZERO')]==100G && legacyBefore[id('FREE')]==85G)
     call('zenith.pos.ProductModePricingServices.save#ProductModePrices',[productId:id('DIFFERENT'),modePricesJson:'{"WHOLESALE":"85"}'])
     def ids=['BLANK','DIFFERENT','OLD_ZERO','FREE','SAME','NO_MRP','INVALID_MRP'].collect{id(it)}
     def args=[organizationPartyId:'POS_QA_A',productIds:ids,runId:key+'FIRST',legacyMrpCutover:true]
     def beforeCount=ec.entity.find('zenith.erp.pricing.SellingPriceMigrationBackup').condition('organizationPartyId','POS_QA_A').count()
     def plan=call('zenith.pricing.SellingPriceMigrationServices.migrate#MissingSellingPrices',args+[dryRun:true])
     verify('Legacy dry run writes no journal or prices',beforeCount==ec.entity.find('zenith.erp.pricing.SellingPriceMigrationBackup').condition('organizationPartyId','POS_QA_A').count() && prices([id('DIFFERENT')])[id('DIFFERENT')]==85G)
     verify('Dry run identifies the different stored price for explicit MRP cutover',plan.report.find{it.productId==id('DIFFERENT')}.willChange)
     def applied=call('zenith.pricing.SellingPriceMigrationServices.migrate#MissingSellingPrices',args+[dryRun:false,backupConfirmed:true,reviewDigest:plan.planDigest])
     def values=prices(ids+[id('NEW')])
     verify('Old blank Selling Price receives saved MRP',values[id('BLANK')]==100G)
     verify('Old differing separate price receives saved MRP',values[id('DIFFERENT')]==100G)
     verify('Old zero separate price receives saved MRP',values[id('OLD_ZERO')]==100G)
     verify('Zero MRP cannot overwrite an existing nonzero effective price',values[id('FREE')]==85G)
     verify('Old equal price remains unchanged and journaled',values[id('SAME')]==100G && applied.report.find{it.productId==id('SAME')}.backupId)
     verify('Missing MRP requires owner correction',values[id('NO_MRP')]==null && applied.report.find{it.productId==id('NO_MRP')}.status=='needs-price')
     verify('Invalid negative MRP is reported without creating a Selling Price',values[id('INVALID_MRP')]==null && applied.report.find{it.productId==id('INVALID_MRP')}.status=='invalid-mrp')
     verify('New product outside reviewed manifest does not copy MRP',values[id('NEW')]==null)
     def legacyAfter=call('zenith.pricing.ProductPriceServices.get#SellingPrices',[organizationPartyId:'POS_QA_A',productIds:legacyBefore.keySet().toList()]).prices
     verify('Every reviewed fixture keeps exactly its old effective billing price',legacyBefore==legacyAfter)
     def wholesale=call('zenith.pos.PosServices.resolve#PosModePrice',[productId:id('DIFFERENT'),salesModeId:'WHOLESALE'])
     verify('Explicit Wholesale override preserved',wholesale.unitPrice==85G)
     call('zenith.pricing.ProductPriceServices.set#SellingPrice',[productId:id('DIFFERENT'),sellingPrice:90G])
     call('zenith.pricing.ProductPriceServices.set#SellingPrice',[productId:id('SAME'),sellingPrice:85G])
     def countAfter=ec.entity.find('zenith.erp.pricing.SellingPriceMigrationBackup').condition('organizationPartyId','POS_QA_A').count()
     call('zenith.pricing.SellingPriceMigrationServices.migrate#MissingSellingPrices',args+[runId:key+'RERUN',dryRun:false,backupConfirmed:true])
     values=prices(ids)
     verify('Rerun with another run ID preserves a later Selling Price edit',values[id('DIFFERENT')]==90G)
     verify('Equal-price confirmations protect later Selling Price edits',values[id('SAME')]==85G)
     verify('Legacy rerun is idempotent',countAfter==ec.entity.find('zenith.erp.pricing.SellingPriceMigrationBackup').condition('organizationPartyId','POS_QA_A').count())
     def priorZero=applied.report.find{it.productId==id('OLD_ZERO')}.backupId
     call('zenith.pricing.SellingPriceMigrationServices.restore#MigratedSellingPrice',[backupId:priorZero])
     verify('Recovery restores exact prior configured zero',prices([id('OLD_ZERO')])[id('OLD_ZERO')]==0G)
     def priorDifferent=applied.report.find{it.productId==id('FREE')}.backupId
     call('zenith.pricing.SellingPriceMigrationServices.restore#MigratedSellingPrice',[backupId:priorDifferent])
     verify('Recovery restores exact prior nonzero Selling Price',prices([id('FREE')])[id('FREE')]==85G)
     def priorMissing=applied.report.find{it.productId==id('BLANK')}.backupId
     call('zenith.pricing.SellingPriceMigrationServices.restore#MigratedSellingPrice',[backupId:priorMissing])
     verify('Recovery removes newly created Selling Price',prices([id('BLANK')])[id('BLANK')]==null)
     call('zenith.pricing.SellingPriceMigrationServices.migrate#MissingSellingPrices',args+[dryRun:false,backupConfirmed:true])
     verify('Restored rows cannot be silently recut over',prices([id('FREE')])[id('FREE')]==85G && prices([id('BLANK')])[id('BLANK')]==null)
     call('zenith.pricing.ProductPriceServices.set#SellingPrice',[productId:id('NEW'),sellingPrice:85G])
     verify('New product uses entered Selling Price independently',prices([id('NEW')])[id('NEW')]==85G && ec.entity.find('mantle.product.Product').condition('productId',id('NEW')).one().mrpAmount==100G)
     verify('MRP and purchase price never changed',ec.entity.find('mantle.product.Product').condition('productId','in',ids.findAll{!it.endsWith('NO_MRP') && !it.endsWith('FREE') && !it.endsWith('INVALID_MRP')}).list().every{it.mrpAmount==100G && it.purchasePrice==100G})
     verify(snapshot?'Completed bills remain unchanged':'Empty completed-bill controls remain unchanged',snapshot==ec.entity.find('zenith.erp.pos.PosTransaction').condition([organizationPartyId:'POS_QA_A',statusId:'PtCompleted']).orderBy('transactionId').limit(100).list().collect{new LinkedHashMap(it)})
    def sessionId=key+'SESSION'
    ec.entity.makeValue('zenith.erp.pos.PosSession').setAll([sessionId:sessionId,terminalId:'POS_QA_A_TERM1',organizationPartyId:'POS_QA_A',operatorPartyId:ec.user.userAccount.partyId,openDate:ec.user.nowTimestamp,statusId:'PsOpen',openingCash:0G,totalSales:0G,totalReturns:0G,totalTransactions:0L]).create()
    def transactionIds=[]
    def addLine={parameters->
        def tx=call('zenith.pos.PosServices.create#PosTransaction',[sessionId:sessionId,reuseOpenCart:false]).transactionId
        transactionIds.add(tx)
        call('zenith.pos.PosServices.add#PosTransactionItem',[transactionId:tx,productId:id('DIFFERENT'),quantity:1G,taxOn:'N']+parameters)
        ec.entity.find('zenith.erp.pos.PosTransactionItem').condition('transactionId',tx).one()
    }
    def defaultLine=addLine([:])
    verify('Omitted rate defaults to Selling Price independently of MRP',defaultLine.unitPrice==90G && defaultLine.manualPrice=='N')
    def manualLine=addLine([unitPrice:75.50G,quantity:2G,taxOn:'Y'])
    verify('An explicit non-default service rate stays a decimal manual price',manualLine.unitPrice==75.50G && manualLine.manualPrice=='Y')
    call('update#zenith.erp.pos.PosTransactionItem',[transactionId:manualLine.transactionId,itemSeqId:manualLine.itemSeqId,discountPercent:10G*100G/151G,discountAmount:10G,manualDiscount:'Y'])
    call('zenith.pos.PosServices.refresh#PosTransactionTax',[transactionId:manualLine.transactionId,taxOn:'Y'])
    def discounted=ec.entity.find('zenith.erp.pos.PosTransaction').condition('transactionId',manualLine.transactionId).one()
    def taxRows=ec.entity.find('zenith.erp.tax.TaxLineDetail').condition([referenceType:'PosTransactionItem',referenceId:manualLine.transactionId]).list()
    verify('Fixed discount retains manual rate and authoritative GST',discounted.subtotal==141G && discounted.totalTaxAmount==25.38G && taxRows.sum{it.taxAmount}==25.38G)
    def equalLine=addLine([unitPrice:90G])
    verify('A supplied unchanged default remains eligible for normal pricing',equalLine.unitPrice==90G && equalLine.manualPrice=='N')
    def capturedLine=addLine([unitPrice:90G,manualUnitPrice:true])
    verify('An explicit captured-rate flag remains locked even at the current default',capturedLine.unitPrice==90G && capturedLine.manualPrice=='Y')
     return [passed:true,checks:checks,sessionId:sessionId,transactionIds:transactionIds,products:ids,newProductId:id('NEW'),runId:args.runId,report:applied.report.collect{[productId:it.productId,status:it.status,backupId:it.backupId]}]

}
def started=ec.transaction.begin(null)
assert started:'The disposable cutover probe must own its transaction'
def result
try { result=exercise() } finally { ec.transaction.rollback(started,'Discard exact legacy cutover fixtures',null) }
def ids=result.products+[result.newProductId]
assert ids.size()==8 && ids.every { it.startsWith('SP_LC_') }
[['mantle.product.Product','ownerPartyId','No fixture products persist'],['mantle.product.ProductPrice',null,'No fixture prices persist'],['zenith.erp.pos.PosProductModePrice','organizationPartyId','No fixture mode prices persist'],['zenith.erp.pricing.SellingPriceMigrationBackup','organizationPartyId','No fixture cutover journals persist'],['zenith.erp.pricing.PriceChangeLog','organizationPartyId','No fixture price-history rows persist']].each { test ->
    def query=ec.entity.find(test[0]).condition('productId','in',ids)
    if (test[1]) query.condition(test[1],'POS_QA_A')
    assert query.count()==0:test[2]
    result.checks.add(test[2])
}
[['zenith.erp.pos.PosSession','sessionId',[result.sessionId],'No fixture session persists'],['zenith.erp.pos.PosTransaction','transactionId',result.transactionIds,'No fixture carts persist'],['zenith.erp.pos.PosTransactionItem','transactionId',result.transactionIds,'No fixture cart lines persist'],['zenith.erp.tax.TaxLineDetail','referenceId',result.transactionIds,'No fixture tax rows persist']].each { test ->
    def query=ec.entity.find(test[0]).condition(test[1],'in',test[2])
    if(test[0]=='zenith.erp.tax.TaxLineDetail')query.condition('referenceType','PosTransactionItem')
    assert query.count()==0:test[3]
    result.checks.add(test[3])
}
result.noFixturesPersisted=true
ec.context.sellingPriceCutoverResult=result
return result
