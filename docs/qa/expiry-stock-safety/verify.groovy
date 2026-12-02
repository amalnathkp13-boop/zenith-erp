import groovy.json.JsonOutput
import groovy.json.JsonSlurper
def file=new File(System.getenv('EXPIRY_SAFETY_FIXTURE'))
def mode=System.getenv('EXPIRY_SAFETY_MODE')
assert mode in ['setup','verify','final','cleanup'] : 'Choose setup, verify, final or cleanup'
def org='POS_QA_A', prefix='EXPSAFE_QA_'
assert ec.user.loginUser(System.getenv('REVIEW_QA_USER'),System.getenv('REVIEW_QA_PASSWORD'))
assert ec.user.getPreference('ACTIVE_ORGANIZATION')==org
def call={name,Map parameters ->
    boolean tx=ec.transaction.begin(null)
    try {
        def out=ec.service.sync().name(name).parameters(parameters).disableAuthz().call()
        if(ec.message.hasError())ec.transaction.rollback(tx,'Expected local validation rejection',null)
        else ec.transaction.commit(tx)
        out
    }catch(Throwable error){ec.transaction.rollback(tx,'Verification failed',error);throw error}
}
def get={entity,Map key->ec.entity.find(entity).condition(key).disableAuthz().useCache(false).one()}
def state=file.exists()?new JsonSlurper().parse(file):[org:org,prefix:prefix,products:[],assets:[],adjustments:[],requests:[]]
def zone=java.time.ZoneId.of(ec.user.userAccount?.timeZone ?: java.util.TimeZone.getDefault().ID)
def today=ec.user.nowTimestamp.toInstant().atZone(zone).toLocalDate()
if(mode=='setup')state.dateBase=today.plusDays(57).toString()
def dates=(0..3).collect{java.time.LocalDate.parse(state.dateBase).plusDays(it).toString()}
def persist={->file.parentFile.mkdirs();file.text=JsonOutput.prettyPrint(JsonOutput.toJson(state))}
def assetState={id->def a=get('mantle.product.asset.Asset',[assetId:id]);[date:a.expiryDate.toString(),qoh:a.quantityOnHandTotal.toString(),atp:a.availableToPromiseTotal.toString(),value:a.valuationRate.toString(),movements:ec.entity.find('mantle.product.asset.AssetDetail').condition('assetId',id).disableAuthz().count()]}
def version={id->get('mantle.product.asset.Asset',[assetId:id]).lastUpdatedStamp.time.toString()}
def observed={id->def a=get('mantle.product.asset.Asset',[assetId:id]);JsonOutput.toJson([(a.productId):[(a.assetId):a.lastUpdatedStamp.time+':'+a.quantityOnHandTotal.stripTrailingZeros().toPlainString()+':'+a.availableToPromiseTotal.stripTrailingZeros().toPlainString()]])}
if(mode=='final') {
    def saved=state.assets.collectEntries{[(it):assetState(it)]}
    def lineCount=ec.entity.find('zenith.erp.inventory.StockAdjustmentItem').condition('stockAdjustmentId',state.adjustments.last()).disableAuthz().count()
    [null,'{invalid'].each{snapshot->
        call('zenith.inventory.InventoryServices.add#StockAdjustmentItem',[stockAdjustmentId:state.adjustments.last(),productId:state.product,assetId:state.countAsset,actualQuantity:104G,countStockSnapshot:snapshot])
        assert ec.message.hasError() && ec.message.errorsString.contains('Refresh the count page')
        ec.message.clearErrors()
        assert ec.entity.find('zenith.erp.inventory.StockAdjustmentItem').condition('stockAdjustmentId',state.adjustments.last()).disableAuthz().count()==lineCount
        assert state.assets.collectEntries{[(it):assetState(it)]}==saved
        println 'PASS missing or malformed page version gives a refresh warning without mutation'
    }
    ec.user.logoutUser();assert ec.user.internalLoginUser('saasadmin.view')
    call('zenith.inventory.ExpiryRiskServices.update#ExpiryStock',[assetId:state.dateAsset,stockVersion:version(state.dateAsset),quantity:5G,unitValue:10G,batchNumber:prefix+'DATE',expiryDate:dates[1]])
    assert ec.message.hasError() && ec.message.errorsString.contains('view-only');ec.message.clearErrors()
    call('zenith.inventory.StockAdjustmentServices.add#StockAdjustmentItem',[stockAdjustmentId:state.adjustments.last(),productId:state.product,assetId:state.countAsset,actualQuantity:104G,countStockSnapshot:observed(state.countAsset)])
    assert ec.message.hasError() && ec.message.errorsString.contains('view-only');ec.message.clearErrors()
    assert state.assets.collectEntries{[(it):assetState(it)]}==saved
    println 'PASS existing viewer cannot change expiry stock or add count lines'
    ec.user.logoutUser();assert ec.user.loginUser(System.getenv('REVIEW_QA_USER'),System.getenv('REVIEW_QA_PASSWORD'))
    mode='cleanup'
}
if(mode=='cleanup') {
    assert file.exists() && state.org==org && state.prefix==prefix
    boolean tx=ec.transaction.begin(null),disabled=ec.artifactExecution.disableAuthz()
    try {
        state.adjustments.each{id->def a=get('zenith.erp.inventory.StockAdjustment',[stockAdjustmentId:id]);assert a.organizationPartyId==org && a.remarks.startsWith(prefix);ec.entity.find('zenith.erp.inventory.StockAdjustmentItem').condition('stockAdjustmentId',id).deleteAll();a.delete()}
        state.assets.each{id->
            def a=get('mantle.product.asset.Asset',[assetId:id]);assert a.ownerPartyId==org && a.batchNumber.startsWith(prefix)
            // Ledger rows are immutable through the application. Only captured local QA rows are purged.
            def connection=ec.entity.getConnection('transactional')
            try {
                assert connection.metaData.URL.replace('\\','/').contains('/runtime/db/h2/saas-local')
                def details=ec.entity.find('mantle.product.asset.AssetDetail').condition('assetId',id).disableAuthz().useCache(false).list()
                details.each{detail->
                    def statement=connection.prepareStatement('DELETE FROM ASSET_DETAIL WHERE ASSET_DETAIL_ID = ? AND ASSET_ID = ?')
                    try {statement.setString(1,detail.assetDetailId);statement.setString(2,id);assert statement.executeUpdate()==1}
                    finally {statement.close()}
                }
            }finally{connection.close()}
            a.delete()
        }
        state.products.each{id->def p=get('mantle.product.Product',[productId:id]);assert p.ownerPartyId==org && p.productName.startsWith(prefix);ec.entity.find('zenith.erp.barcode.ProductBarcode').condition('productId',id).deleteAll();p.delete()}
        state.requests.each{key->def p=get('moqui.security.UserPreference',[userId:ec.user.userId,preferenceKey:key]);if(p)p.delete()}
        ec.transaction.commit(tx)
    }catch(Throwable error){ec.transaction.rollback(tx,'Exact cleanup failed',error);throw error}
    finally{if(!disabled)ec.artifactExecution.enableAuthz()}
    assert ec.entity.find('mantle.product.asset.Asset').condition('assetId','in',state.assets).disableAuthz().count()==0
    assert ec.entity.find('mantle.product.Product').condition('productId','in',state.products).disableAuthz().count()==0
    println 'PASS exact fixture cleanup; original stock and invoices untouched'
    assert file.delete();return
}
if(mode=='verify') {
    assert file.exists() && state.org==org && state.prefix==prefix
    def check={ok,message->assert ok:message;println 'PASS '+message}
    def start=assetState(state.dateAsset)
    call('zenith.inventory.ExpiryRiskServices.update#ExpiryStock',[assetId:state.dateAsset,stockVersion:version(state.dateAsset),quantity:5G,unitValue:10G,batchNumber:prefix+'DATE',expiryDate:dates[1]])
    def changed=assetState(state.dateAsset)
    check(!ec.message.hasError() && changed.date==dates[1],'selected calendar expiry date persists exactly')
    check(changed.findAll{k,v->k!='date'}==start.findAll{k,v->k!='date'},'date-only edit leaves QOH, ATP, value and movement count unchanged')
    def oldVersion=version(state.dateAsset)
    call('zenith.inventory.ExpiryRiskServices.update#ExpiryStock',[assetId:state.dateAsset,stockVersion:oldVersion,quantity:5G,unitValue:10G,batchNumber:prefix+'DATE',expiryDate:dates[2]])
    check(!ec.message.hasError() && assetState(state.dateAsset).date==dates[2],'second date update persists exactly')
    def saved=assetState(state.dateAsset)
    call('zenith.inventory.ExpiryRiskServices.update#ExpiryStock',[assetId:state.dateAsset,stockVersion:oldVersion,quantity:5G,unitValue:10G,batchNumber:prefix+'DATE',expiryDate:dates[3]])
    check(ec.message.hasError() && assetState(state.dateAsset)==saved,'stale expiry edit rejected without partial date or stock changes');ec.message.clearErrors()
    def receipt={Map values->
        def id=UUID.randomUUID().toString();state.requests.add('EXPIRY_RECEIPT_'+org+'_'+id);persist()
        def out=call('zenith.inventory.ExpiryRiskServices.create#ExpiryStock',[productId:state.product,facilityId:state.facilityId,batchNumber:prefix+'VALID',quantity:5G,unitValue:10G,expiryDate:today.toString(),receiptRequestId:id]+values)
        if(out?.assetId){state.assets.add(out.assetId);persist()}
        [result:out,request:id]
    }
    def balance={->ec.entity.find('mantle.product.asset.Asset').condition('productId',state.product).disableAuthz().useCache(false).list().collect{[id:it.assetId,qoh:it.quantityOnHandTotal,atp:it.availableToPromiseTotal,date:it.expiryDate?.toString(),value:it.valuationRate]}.sort{it.id}}
    [[quantity:0G],[quantity:-1G],[expiryDate:today.minusDays(1).toString()],[expiryDate:'2027-02-30'],[batchNumber:''],[unitValue:-1G]].each{invalid->
        def before=balance();def out=receipt(invalid)
        check(ec.message.hasError() && balance()==before && !out.result?.assetId,'invalid receipt creates no lot or stock: '+invalid.keySet().join(','))
        check(!get('moqui.security.UserPreference',[userId:ec.user.userId,preferenceKey:'EXPIRY_RECEIPT_'+org+'_'+out.request]),'rejected receipt leaves no idempotency marker')
        ec.message.clearErrors()
    }
    def valid=receipt([batchNumber:prefix+'TODAY'])
    check(!ec.message.hasError() && assetState(valid.result.assetId).date==today.toString(),'today is accepted and stored as the same calendar day')
    def validState=assetState(valid.result.assetId)
    def retry=call('zenith.inventory.ExpiryRiskServices.create#ExpiryStock',[productId:state.product,facilityId:state.facilityId,batchNumber:prefix+'TODAY',quantity:5G,unitValue:10G,expiryDate:today.toString(),receiptRequestId:valid.request])
    check(!ec.message.hasError() && retry.assetId==valid.result.assetId && assetState(retry.assetId)==validState,'receipt retry is idempotent')
    def reservedBefore=assetState(state.reservedAsset)
    [[quantity:6G,unitValue:10G],[quantity:10G,unitValue:-1G]].each{invalid->
        call('zenith.inventory.ExpiryRiskServices.update#ExpiryStock',[assetId:state.reservedAsset,stockVersion:version(state.reservedAsset),batchNumber:prefix+'RESERVED',expiryDate:dates[3]]+invalid)
        check(ec.message.hasError() && assetState(state.reservedAsset)==reservedBefore,'reserved or negative-value correction rejects atomically');ec.message.clearErrors()
    }
    call('zenith.inventory.ExpiryRiskServices.update#ExpiryStock',[assetId:state.reservedAsset,stockVersion:version(state.reservedAsset),quantity:10G,unitValue:10G,batchNumber:prefix+'RESERVED',expiryDate:dates[1]])
    check(!ec.message.hasError() && assetState(state.reservedAsset).date==dates[1] && assetState(state.reservedAsset).qoh=='10' && assetState(state.reservedAsset).atp=='3','date-only edit preserves seven reserved units')
    def count=get('mantle.product.asset.Asset',[assetId:state.countAsset])
    call('create#mantle.product.asset.AssetDetail',[assetId:count.assetId,productId:state.product,quantityOnHandDiff:54G-count.quantityOnHandTotal,availableToPromiseDiff:54G-count.availableToPromiseTotal,effectiveDate:ec.user.nowTimestamp,description:prefix+'reset report fixture'])
    def stale=observed(state.countAsset)
    def make={->def out=call('zenith.inventory.StockAdjustmentServices.create#StockAdjustment',[facilityId:state.facilityId,adjustmentType:'PhysicalCount',remarks:prefix+'verified counts']);assert !ec.message.hasError();state.adjustments.add(out.stockAdjustmentId);persist();out.stockAdjustmentId}
    def add={id,qty,snapshot->call('zenith.inventory.InventoryServices.add#StockAdjustmentItem',[stockAdjustmentId:id,productId:state.product,assetId:state.countAsset,actualQuantity:qty,countStockSnapshot:snapshot])}
    state.newFirst=make();state.newSecond=make();persist()
    add(state.newFirst,104G,stale);check(!ec.message.hasError(),'fresh count page adds its line')
    call('zenith.inventory.StockAdjustmentServices.approve#StockAdjustment',[stockAdjustmentId:state.newFirst]);check(!ec.message.hasError(),'fresh count approves')
    call('zenith.inventory.StockAdjustmentServices.apply#StockAdjustment',[stockAdjustmentId:state.newFirst]);check(!ec.message.hasError() && assetState(state.countAsset).qoh=='104','fresh count applies 104 once')
    saved=assetState(state.countAsset)
    add(state.newSecond,103G,stale)
    check(ec.message.hasError() && assetState(state.countAsset)==saved && ec.entity.find('zenith.erp.inventory.StockAdjustmentItem').condition('stockAdjustmentId',state.newSecond).disableAuthz().count()==0,'stale count page cannot rebaseline or overwrite 104');ec.message.clearErrors()
    add(state.newSecond,103G,observed(state.countAsset));check(!ec.message.hasError(),'refresh and recount can add a current line')
    state.pendingStale=make();persist();add(state.pendingStale,104G,observed(state.countAsset));check(!ec.message.hasError(),'parallel draft captures the same current stock')
    call('zenith.inventory.StockAdjustmentServices.approve#StockAdjustment',[stockAdjustmentId:state.pendingStale]);check(!ec.message.hasError(),'parallel draft is approved before the stock changes')
    call('zenith.inventory.StockAdjustmentServices.approve#StockAdjustment',[stockAdjustmentId:state.newSecond,shortageReasonCode:'CountDiscrepancy']);check(!ec.message.hasError(),'refreshed count approves with shortage reason')
    call('zenith.inventory.StockAdjustmentServices.apply#StockAdjustment',[stockAdjustmentId:state.newSecond]);check(!ec.message.hasError() && assetState(state.countAsset).qoh=='103','explicit refreshed count applies its reviewed value')
    saved=assetState(state.countAsset)
    call('zenith.inventory.StockAdjustmentServices.apply#StockAdjustment',[stockAdjustmentId:state.pendingStale])
    check(ec.message.hasError() && assetState(state.countAsset)==saved && get('zenith.erp.inventory.StockAdjustment',[stockAdjustmentId:state.pendingStale]).statusId=='AdjApproved','stale approved adjustment is rejected without a duplicate stock movement');ec.message.clearErrors()
    check(call('zenith.inventory.StockAdjustmentServices.get#CountStockSnapshot',[assets:[]]).snapshot==[:],'empty warehouses have a valid empty snapshot')
    state.after=[date:assetState(state.dateAsset),reserved:assetState(state.reservedAsset),count:assetState(state.countAsset)];persist()
    println 'PASS fixed report batch completed; fixture retained only for UI verification'
    return
}
assert mode=='setup' && !file.exists()
def facility=ec.entity.find('mantle.facility.Facility').condition('ownerPartyId',org).disableAuthz().limit(1).list().first()
state.facilityId=facility.facilityId;persist()
def product=call('create#mantle.product.Product',[productTypeEnumId:'PtAsset',ownerPartyId:org,pseudoId:prefix+'F03',productName:prefix+'F03 report fixture',enableBatchTracking:'Y',enableSerialTracking:'N'])
assert !ec.message.hasError():ec.message.errorsString
state.product=product.productId;state.products.add(product.productId);persist()
def receive={batch,qty,date->
    def request=UUID.randomUUID().toString();state.requests.add('EXPIRY_RECEIPT_'+org+'_'+request);persist()
    def out=call('zenith.inventory.ExpiryRiskServices.create#ExpiryStock',[productId:state.product,facilityId:state.facilityId,batchNumber:prefix+batch,quantity:qty,unitValue:10G,expiryDate:date,receiptRequestId:request])
    if(out?.assetId){state.assets.add(out.assetId);persist()}
    assert !ec.message.hasError() && out?.assetId:ec.message.errorsString
    out.assetId
}
state.dateAsset=receive('DATE',5G,dates[0]);persist()
state.reservedAsset=receive('RESERVED',10G,dates[0]);persist()
call('create#mantle.product.asset.AssetDetail',[assetId:state.reservedAsset,productId:state.product,quantityOnHandDiff:0G,availableToPromiseDiff:-7G,effectiveDate:ec.user.nowTimestamp,description:prefix+'report reservation fixture'])
def before=assetState(state.reservedAsset)
call('zenith.inventory.ExpiryRiskServices.update#ExpiryStock',[assetId:state.reservedAsset,stockVersion:version(state.reservedAsset),quantity:6G,unitValue:10G,batchNumber:prefix+'RESERVED',expiryDate:dates[2]])
assert ec.message.hasError() && assetState(state.reservedAsset)==before
println 'PASS reserved-7 rejection is atomic: '+JsonOutput.toJson(before)
ec.message.clearErrors()
state.countAsset=receive('COUNT',54G,dates[0]);persist()
println 'PASS report-provided disposable stock fixtures prepared'
