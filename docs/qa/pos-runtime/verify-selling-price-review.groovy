// Disposable review regression. Two temporary owners contain approved existing QA amounts only.
assert System.getProperty('pos.qa.disposable')=='true' && ec.user.isInGroup('ADMIN')
def prefix='SP_RD_'+UUID.randomUUID().toString().substring(0,8)
def orgs=[prefix+'_A',prefix+'_B'], ids=[prefix+'_A_P',prefix+'_B_P']
def checks=[]
def verify={name,ok->assert ok:name;checks.add(name)}
def transaction={body->
    def began=ec.transaction.begin(null);assert began
    try { def value=body();ec.transaction.commit(began);return value }
    catch(Throwable error) {ec.transaction.rollback(began,'Discard failed review fixture operation',error);throw error}
}
def invoke={name,params->
    def result=ec.service.sync().name('zenith.pricing.SellingPriceMigrationServices.'+name).parameters(params).call()
    assert !ec.message.hasError():ec.message.errorsString
    result
}
def readPrices={org,product-> ec.service.sync().name('zenith.pricing.ProductPriceServices.get#SellingPrices')
    .parameters([organizationPartyId:org,productIds:[product],useRequestCache:false]).call().prices[product] }
def originalOrg=ec.user.getPreference('ACTIVE_ORGANIZATION')
def result
try {
    transaction {
        orgs.eachWithIndex {org,index->
            ec.entity.makeValue('mantle.party.Party').setAll([partyId:org,partyTypeEnumId:'PtyOrganization']).create()
            ec.entity.makeValue('mantle.party.Organization').setAll([partyId:org,organizationName:'Synthetic reviewed price owner']).create()
            ec.entity.makeValue('mantle.party.PartyRole').setAll([partyId:org,roleTypeId:'OrgInternal']).create()
            ec.entity.makeValue('mantle.product.Product').setAll([productId:ids[index],ownerPartyId:org,productTypeEnumId:'PtAsset',
                pseudoId:ids[index],productName:'Synthetic reviewed price',mrpAmount:index==0 ? 100G : 0G]).create()
            ec.entity.makeValue('mantle.product.ProductPrice').setAll([productPriceId:ids[index]+'_PRICE',productId:ids[index],vendorPartyId:org,
                priceTypeEnumId:'PptList',price:85G,priceUomId:'INR',fromDate:new java.sql.Timestamp(ec.user.nowTimestamp.time-60000L)]).create()
        }
    }
    def before=orgs.withIndex().collect {org,index->readPrices(org,ids[index])}
    verify('Unmigrated organizations retain MRP100 and zero-MRP general85',before==[100G,85G])
    def plan=invoke('run#SellingPriceCutover',[runId:prefix,organizationPartyIds:orgs,dryRun:true])
    def manifest=new groovy.json.JsonSlurper().parseText(plan.manifestJson)
    verify('Single driver plans both owners in bounded product pages',manifest.pages.size()==2 && manifest.pages*.productIds.flatten().sort()==ids.sort(false))
    verify('Every planned product includes old and new effective-price equality',manifest.pages*.comparison.flatten().every {it.oldEffectivePrice==it.newSellingPrice})
    verify('Dry run does not opt in or journal any product',!ec.entity.find('zenith.erp.pricing.SellingPriceMigrationBackup').condition('productId','in',ids).count() &&
        ec.entity.find('mantle.product.ProductPrice').condition('productId','in',ids).list().every {it.sellingPriceReady==null})
    transaction {ec.entity.find('mantle.product.ProductPrice').condition('productPriceId',ids[1]+'_PRICE').one().set('price',90G).update()}
    ec.service.sync().name('zenith.pricing.SellingPriceMigrationServices.run#SellingPriceCutover')
        .parameters([runId:prefix,dryRun:false,backupConfirmed:true,manifestJson:plan.manifestJson]).call()
    verify('A stale page rejects the entire manifest before the first mutation',ec.message.hasError() &&
        !ec.entity.find('zenith.erp.pricing.SellingPriceMigrationBackup').condition('productId','in',ids).count())
    ec.message.clearAll()
    transaction {ec.entity.find('mantle.product.ProductPrice').condition('productPriceId',ids[1]+'_PRICE').one().set('price',85G).update()}
    plan=invoke('run#SellingPriceCutover',[runId:prefix,organizationPartyIds:orgs,dryRun:true])
    def applied=invoke('run#SellingPriceCutover',[runId:prefix,dryRun:false,backupConfirmed:true,manifestJson:plan.manifestJson])
    verify('Reviewed driver applies both owners without changing effective billing prices',applied.pageResults.size()==2 &&
        orgs.withIndex().collect {org,index->readPrices(org,ids[index])}==before)
    verify('Every applied row opts in explicitly',ec.entity.find('mantle.product.ProductPrice').condition('productId','in',ids).list().every {it.sellingPriceReady=='Y'})
    def count=ec.entity.find('zenith.erp.pricing.SellingPriceMigrationBackup').condition('productId','in',ids).count()
    invoke('run#SellingPriceCutover',[runId:prefix,dryRun:false,backupConfirmed:true,manifestJson:plan.manifestJson])
    verify('A repeated reviewed manifest is harmless',count==2 && ec.entity.find('zenith.erp.pricing.SellingPriceMigrationBackup').condition('productId','in',ids).count()==count)
    transaction {
        ec.service.sync().name('zenith.pricing.ProductPriceServices.set#SellingPrice')
            .parameters([organizationPartyId:orgs[0],productId:ids[0],sellingPrice:90G]).call()
        assert !ec.message.hasError():ec.message.errorsString
    }
    invoke('run#SellingPriceCutover',[runId:prefix,dryRun:false,backupConfirmed:true,manifestJson:plan.manifestJson])
    verify('Replay cannot overwrite a later Selling Price edit',readPrices(orgs[0],ids[0])==90G)
    verify('MRP remains independent after cutover and edits',ec.entity.find('mantle.product.Product').condition('productId',ids[0]).one().mrpAmount==100G &&
        ec.entity.find('mantle.product.Product').condition('productId',ids[1]).one().mrpAmount==0G)
    transaction { ec.user.setPreference('ACTIVE_ORGANIZATION','') }
    verify('Administrator rollout uses reviewed owner without an active-org preference',readPrices(orgs[0],ids[0])==90G)
    result=[passed:true,checks:checks,owners:orgs.size(),products:ids.size()]
} finally {
    ec.message.clearAll()
    transaction {
        ec.user.setPreference('ACTIVE_ORGANIZATION',originalOrg ?: '')
        ['zenith.erp.pricing.SellingPriceMigrationBackup','zenith.erp.pricing.PriceChangeLog','mantle.product.ProductPrice'].each {entity->
            ec.entity.find(entity).condition('productId','in',ids).list().each {it.delete()}
        }
        ec.entity.find('mantle.product.Product').condition('productId','in',ids).list().each {it.delete()}
        ['zenith.erp.base.CompanySettings','mantle.party.PartyRole'].each {entity->
            ec.entity.find(entity).condition(entity=='mantle.party.PartyRole' ? 'partyId' : 'organizationPartyId','in',orgs).list().each {it.delete()}
        }
        ec.entity.find('mantle.party.Organization').condition('partyId','in',orgs).list().each {it.delete()}
        ec.entity.find('mantle.party.Party').condition('partyId','in',orgs).list().each {it.delete()}
    }
}
['zenith.erp.pricing.SellingPriceMigrationBackup','zenith.erp.pricing.PriceChangeLog','mantle.product.ProductPrice','mantle.product.Product'].each {entity->
    verify('No temporary review rows remain: '+entity,!ec.entity.find(entity).condition('productId','in',ids).count())
}
verify('No temporary review owners remain',!ec.entity.find('mantle.party.Party').condition('partyId','in',orgs).count())
// Non-positive list results retain the saved default. An explicitly saved zero still requires approval.
def freeProduct=prefix+'_FREE',freeSession=prefix+'_SESSION',listId='0_'+prefix+'_LIST'
def freeTx=null
def began=ec.transaction.begin(null);assert began
try {
    ec.entity.makeValue('mantle.product.Product').setAll([productId:freeProduct,pseudoId:freeProduct,productName:'Synthetic zero-list review',
        ownerPartyId:'POS_QA_A',productTypeEnumId:'PtAsset',inventoryTracked:'N',mrpAmount:100G,amountUomId:'OTH_ea',gstSlabId:'GST_0']).create()
    ec.entity.makeValue('mantle.product.ProductPrice').setAll([productPriceId:freeProduct+'_PRICE',productId:freeProduct,vendorPartyId:'POS_QA_A',
        priceTypeEnumId:'PptList',price:85G,priceUomId:'INR',sellingPriceReady:'Y',fromDate:ec.user.nowTimestamp]).create()
    ec.entity.makeValue('zenith.erp.pricing.PriceList').setAll([priceListId:listId,organizationPartyId:'POS_QA_A',priceListName:'Synthetic zero-list review',
        priceListTypeEnumId:'PltSelling',isDefault:'Y',isActive:'Y',currencyUomId:'INR']).create()
    ec.entity.makeValue('zenith.erp.pricing.PriceListItem').setAll([priceListItemId:prefix+'_ITEM',organizationPartyId:'POS_QA_A',priceListId:listId,
        productId:freeProduct,unitPrice:0G,minQuantity:1G,priceTypeEnumId:'PtpFixed']).create()
    ec.entity.makeValue('zenith.erp.pos.PosSession').setAll([sessionId:freeSession,terminalId:'POS_QA_A_TERM1',organizationPartyId:'POS_QA_A',
        operatorPartyId:ec.user.userAccount.partyId,openDate:ec.user.nowTimestamp,statusId:'PsOpen',openingCash:0G,totalSales:0G,totalReturns:0G,totalTransactions:0L]).create()
    def call={name,params->def value=ec.service.sync().name(name).parameters(params).call();assert !ec.message.hasError():ec.message.errorsString;value}
    def calculated=call('zenith.pricing.PricingServices.calculate#Price',[productId:freeProduct,organizationPartyId:'POS_QA_A',sessionId:freeSession])
    verify('A configured zero price-list rule resolves exactly zero',calculated.unitPrice==0G)
    freeTx=call('zenith.pos.PosServices.create#PosTransaction',[sessionId:freeSession,reuseOpenCart:false]).transactionId
    call('zenith.pos.PosServices.add#PosTransactionItem',[transactionId:freeTx,productId:freeProduct,quantity:1G,taxOn:'N'])
    verify('Native add falls back from a zero rule to saved Selling Price',ec.entity.find('zenith.erp.pos.PosTransactionItem').condition('transactionId',freeTx).one().unitPrice==85G)
    def grid=call('zenith.pos.ProductModePricingServices.get#ModePriceOverrides',[salesModeId:'RETAIL',productIds:[freeProduct],sessionId:freeSession])
    verify('Grid and native add agree on the non-positive rule fallback',grid.overrides[freeProduct]==85G)
    call('zenith.pricing.ProductPriceServices.set#SellingPrice',[organizationPartyId:'POS_QA_A',productId:freeProduct,sellingPrice:0G])
    freeTx=call('zenith.pos.PosServices.create#PosTransaction',[sessionId:freeSession,reuseOpenCart:false]).transactionId
    call('zenith.pos.PosServices.add#PosTransactionItem',[transactionId:freeTx,productId:freeProduct,quantity:1G,taxOn:'N'])
    verify('An explicitly saved zero Selling Price remains a free item',ec.entity.find('zenith.erp.pos.PosTransactionItem').condition('transactionId',freeTx).one().unitPrice==0G)
    def state=call('zenith.pos.PosFreeItemServices.get#FreeItemApprovalState',[transactionId:freeTx])
    verify('Explicit zero prices require the existing manager approval',state.required && state.freeItemCount==1)
    ec.service.sync().name('zenith.pos.PosServices.process#PosPayment').parameters([transactionId:freeTx,paymentMethod:'Cash',amount:0G]).call()
    verify('Payment refuses an explicit zero without approval',ec.message.hasError() && ec.message.errorsString.contains('Manager approval'))
} finally {
    ec.transaction.rollback(began,'Discard exact zero-price-list review fixtures',null)
    ec.message.clearAll()
}
verify('No zero-list fixture or payment remains',!ec.entity.find('mantle.product.Product').condition('productId',freeProduct).count() &&
    !ec.entity.find('zenith.erp.pricing.PriceList').condition('priceListId',listId).count() &&
    !ec.entity.find('zenith.erp.pos.PosSession').condition('sessionId',freeSession).count() &&
    !ec.entity.find('zenith.erp.pos.PosTransaction').condition('transactionId',freeTx).count() &&
    !ec.entity.find('zenith.erp.pos.PosPayment').condition('transactionId',freeTx).count())
result.noFixturesPersisted=true
ec.context.sellingPriceReviewResult=result
return result
