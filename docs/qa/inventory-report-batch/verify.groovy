import groovy.json.JsonOutput
import groovy.json.JsonSlurper

// Existing disposable localhost runtime only. Cleanup removes captured fixtures after verification.
def org='POS_QA_A', other='POS_QA_B', prefix='IBATCH_QA_'
def file=new File(System.getenv('INVENTORY_BATCH_FIXTURE'))
def mode=System.getenv('INVENTORY_BATCH_MODE') ?: 'verify'
def keys=['EXPIRY_ALERT_DAYS','EXPIRY_ALERT_ENABLED','EXPIRY_ALERT_EMAIL','EXPIRY_ALERT_SIG']
def check={boolean ok,String message -> assert ok:message;println 'PASS '+message}
def find={String entity,Map key -> ec.entity.find(entity).condition(key).disableAuthz().useCache(false).one()}
def call={String name,Map parameters,boolean internal=false ->
    boolean tx=ec.transaction.begin(null)
    try {
        def request=ec.service.sync().name(name).parameters(parameters)
        def out=internal ? request.disableAuthz().call() : request.call()
        if(ec.message.hasError())ec.transaction.rollback(tx,'Validation rejected',null)
        else ec.transaction.commit(tx)
        out
    } catch(Throwable error){ec.transaction.rollback(tx,'Local verification failed',error);throw error}
}
def configRows={String owner -> ec.entity.find('zenith.erp.base.CompanySettings').condition('organizationPartyId',owner)
        .condition('settingKey','in',keys).disableAuthz().useCache(false).orderBy('settingKey').list().collect{[settingKey:it.settingKey,settingValue:it.settingValue]}}
def stock={ -> ec.entity.find('mantle.product.asset.Asset').condition('ownerPartyId','in',[org,other]).disableAuthz().useCache(false)
        .orderBy('assetId').list().collect{[id:it.assetId,product:it.productId,facility:it.facilityId,qoh:it.quantityOnHandTotal,atp:it.availableToPromiseTotal]} }
def history={ -> def ids=stock()*.id; ec.entity.find('mantle.product.asset.AssetDetail').condition('assetId','in',ids ?: ['__none__']).disableAuthz().count() }
def cfg={ -> call('zenith.inventory.InventoryAlertServices.get#ExpiryAlertConfig',[organizationPartyId:org]) }
def save={days,enabled='Y',email='N' -> call('zenith.inventory.InventoryAlertServices.set#ExpiryAlertConfig',[organizationPartyId:org,alertDays:days,alertEnabled:enabled,alertEmail:email]) }
check(ec.user.loginUser(System.getenv('REVIEW_QA_USER'),System.getenv('REVIEW_QA_PASSWORD')),'local QA writer signs in')
check(ec.user.getPreference('ACTIVE_ORGANIZATION')==org,'disposable organization is selected')
def state
if(mode=='cleanup') {
    assert file.isFile()
    state=new JsonSlurper().parse(file)
    assert state.org==org && state.prefix==prefix
    boolean disabled=ec.artifactExecution.disableAuthz(), tx=ec.transaction.begin(null)
    try {
        state.passes.each { id ->
            def pass=find('zenith.erp.inventory.GatePass',[gatePassId:id])
            assert pass && pass.organizationPartyId==org && pass.remarks?.startsWith(prefix)
            ec.entity.find('zenith.erp.inventory.GatePassItem').condition('gatePassId',id).deleteAll(); pass.delete()
        }
        state.products.each { id ->
            def row=find('mantle.product.Product',[productId:id])
            assert row && row.ownerPartyId in [org,other] && row.productName.startsWith(prefix)
            ec.entity.find('zenith.erp.barcode.ProductBarcode').condition('productId',id).deleteAll();row.delete()
        }
        def group=find('mantle.product.category.ProductCategory',[productCategoryId:state.group])
        if(group){assert group.ownerPartyId==org && group.categoryName.startsWith(prefix);group.delete()}
        keys.each { key -> def row=find('zenith.erp.base.CompanySettings',[organizationPartyId:org,settingKey:key]);if(row)row.delete() }
        ec.transaction.commit(tx)
    } catch(Throwable error){ec.transaction.rollback(tx,'Exact cleanup failed',error);throw error}
    finally {if(!disabled)ec.artifactExecution.enableAuthz()}
    check(configRows(org).isEmpty(),'original empty expiry settings restored')
    check(ec.entity.find('mantle.product.Product').condition('productId','in',state.products).disableAuthz().count()==0,'captured preview products removed')
    check(ec.entity.find('zenith.erp.inventory.GatePass').condition('gatePassId','in',state.passes).disableAuthz().count()==0,'captured preview passes removed')
    assert file.delete()
    return
}
assert !file.exists():'Use the captured fixture for cleanup before another setup'
check(ec.entity.find('mantle.product.Product').condition('productName','like',prefix+'%').disableAuthz().count()==0,'no older batch product fixtures')
// The baseline check retained 7/Y/N for browser inspection; its captured initial snapshot was empty.
check(configRows(org).isEmpty() || configRows(org).collectEntries{[(it.settingKey):it.settingValue]}==[EXPIRY_ALERT_DAYS:'7',EXPIRY_ALERT_ENABLED:'Y',EXPIRY_ALERT_EMAIL:'N'],'baseline configuration matches original or captured temporary values')
def foreignConfig=configRows(other)
['7','12','30','365'].each { days ->
    save(days);check(!ec.message.hasError() && cfg().alertDays==days.toInteger(),'expiry threshold '+days+' saves and reloads')
}
save('7','N');check(!ec.message.hasError() && cfg().alertEnabled=='N','expiry alerts can be disabled')
save('7')
def saved=configRows(org)
['-1','0','366','text','1.5',''].each { days ->
    save(days);check(ec.message.hasError(),'invalid expiry threshold is rejected: '+days)
    ec.message.clearErrors();check(configRows(org)==saved,'invalid save leaves stored settings unchanged')
}
save('7','wrong');check(ec.message.hasError(),'invalid on/off choice is rejected');ec.message.clearErrors()
call('zenith.inventory.InventoryAlertServices.set#ExpiryAlertConfig',[organizationPartyId:other,alertDays:'7',alertEnabled:'Y',alertEmail:'N'])
check(ec.message.hasError(),'foreign organization alert write is rejected');ec.message.clearErrors()
check(configRows(other)==foreignConfig,'foreign organization settings are unchanged')
ec.user.logoutUser();check(ec.user.internalLoginUser('saasadmin.view'),'existing disposable viewer context loaded')
check(call('zenith.base.SecurityServices.check#ModuleWriteAccess',[moduleId:'inventory'],true).canWrite==false,'viewer has no inventory write role')
def viewerOrg=call('zenith.inventory.ExpiryRiskServices.get#ExpiryScope',[:],true).organizationPartyId
check(viewerOrg=='SAASADMIN_QA_A','viewer scope resolves its own disposable organization')
def viewerConfig=configRows(viewerOrg)
call('zenith.inventory.InventoryAlertServices.set#ExpiryAlertConfig',[organizationPartyId:viewerOrg,alertDays:'7',alertEnabled:'Y',alertEmail:'N'],true)
check(ec.message.hasError(),'viewer service guard rejects alert writes');ec.message.clearErrors()
check(configRows(viewerOrg)==viewerConfig,'viewer rejection leaves all saved settings unchanged')
ec.user.logoutUser();assert ec.user.loginUser(System.getenv('REVIEW_QA_USER'),System.getenv('REVIEW_QA_PASSWORD'))
def policy={type,status -> call('zenith.inventory.GatePassServices.get#GatePassStatusOptions',[passTypeEnumId:type,statusId:status])}
check(policy('GptNrgp','GpIssued').statusOptions*.id==['GpIssued','GpClosed'],'non-returnable picker offers only Issued and Closed')
check(policy('GptRgp','GpIssued').statusOptions*.id==['GpIssued','GpReturned','GpOverdue'],'returnable picker follows issued workflow')
check(policy('GptRgp','GpReturned').statusOptions*.id==['GpReturned','GpClosed'],'returned pass can close')
check(policy('GptNrgp','GpClosed').allowedTransitions.isEmpty(),'closed pass has no outgoing transitions')
def facility=ec.entity.find('mantle.facility.Facility').condition('ownerPartyId',org).disableAuthz().orderBy('facilityId').one()
check(facility!=null,'existing disposable facility selected')
def asset=ec.entity.find('mantle.product.asset.Asset').condition('ownerPartyId',org).condition('facilityId',facility.facilityId)
        .condition('quantityOnHandTotal','greater',0).disableAuthz().useCache(false).limit(1).list().first()
check(asset!=null,'existing QA stock selected for documented gate pass items')
state=[org:org,prefix:prefix,products:[],passes:[],group:prefix+'GROUP',facilityId:facility.facilityId,originalSettings:[]]
file.parentFile.mkdirs()
def persist={ -> file.text=JsonOutput.prettyPrint(JsonOutput.toJson(state)) }
def createPass={type ->
    def result=call('zenith.inventory.GatePassServices.create#GatePass',[passTypeEnumId:type,facilityId:facility.facilityId,
            issueDate:ec.l10n.format(new java.sql.Timestamp(ec.user.nowTimestamp.time-86400000L),'yyyy-MM-dd HH:mm'),
            expectedReturnDate:type=='GptRgp'?ec.l10n.format(new java.sql.Timestamp(ec.user.nowTimestamp.time+86400000L),'yyyy-MM-dd'):null,remarks:prefix+type])
    if(result?.gatePassId){state.passes.add(result.gatePassId);persist()}
    check(!ec.message.hasError() && result?.gatePassId!=null,'issue '+type+' pass')
    call('create#zenith.erp.inventory.GatePassItem',[gatePassId:result.gatePassId,gatePassItemSeqId:'00001',
            productId:asset.productId,assetId:asset.assetId,quantity:1G,returnedQuantity:0G,description:prefix+'existing QA item'],true)
    check(!ec.message.hasError(),'document existing QA asset on pass without moving stock')
    result.gatePassId
}
def initialStock=stock(), initialHistory=history()
def stable={step ->check(stock()==initialStock && history()==initialHistory,'QOH, ATP and movement history unchanged after '+step)}
def nrgp=createPass('GptNrgp');stable('NRGP issue')
check(!find('zenith.erp.inventory.GatePass',[gatePassId:nrgp]).expectedReturnDate,'non-returnable pass stores no return obligation')
['GpReturned','GpOverdue'].each { status ->
    call('zenith.inventory.GatePassServices.update#GatePass',[gatePassId:nrgp,statusId:status])
    check(ec.message.hasError(),'non-returnable write rejects '+status);ec.message.clearErrors()
    check(find('zenith.erp.inventory.GatePass',[gatePassId:nrgp]).statusId=='GpIssued','invalid status leaves pass issued');stable(status+' rejection')
}
call('zenith.inventory.GatePassServices.update#GatePass',[gatePassId:nrgp,statusId:'GpClosed'])
check(!ec.message.hasError(),'non-returnable pass closes');stable('NRGP close')
def rgp=createPass('GptRgp');stable('RGP issue')
call('zenith.inventory.GatePassServices.update#GatePass',[gatePassId:rgp,statusId:'GpReturned'])
check(!ec.message.hasError() && find('zenith.erp.inventory.GatePass',[gatePassId:rgp]).actualReturnDate!=null,'returnable pass records actual return');stable('RGP return')
check(find('zenith.erp.inventory.GatePassItem',[gatePassId:rgp,gatePassItemSeqId:'00001']).returnedQuantity==1G,'return records the documented item quantity only')
call('zenith.inventory.GatePassServices.update#GatePass',[gatePassId:rgp,statusId:'GpClosed'])
check(!ec.message.hasError(),'returnable pass closes');stable('RGP close')
state.nrgp=createPass('GptNrgp');state.rgp=createPass('GptRgp');stable('preview pass issue')
def product={code,name,owner=org ->
    def result=call('create#mantle.product.Product',[productTypeEnumId:'PtAsset',ownerPartyId:owner,pseudoId:code,productName:name],true)
    if(result?.productId){state.products.add(result.productId);persist()}
    assert !ec.message.hasError() && result?.productId:ec.message.errorsString
    result.productId
}
(0..<40).each {n ->product(prefix+'NEAR_'+n,prefix+String.format('%02d',n)+' match '+prefix+'F01')}
state.product=product(prefix+'F01',prefix+'Z_TARGET')
state.foreignProduct=product(prefix+'F01',prefix+'Z_FOREIGN',other)
boolean tx=ec.transaction.begin(null)
try {ec.entity.makeValue('mantle.product.category.ProductCategory').setAll([productCategoryId:state.group,ownerPartyId:org,categoryName:prefix+'Group']).create();ec.transaction.commit(tx)}
catch(Throwable error){ec.transaction.rollback(tx,'Group fixture failed',error);throw error}
persist()
def forecast=call('zenith.inventory.AdvancedForecastServices.forecast#ProductDemand',[organizationPartyId:org,productId:state.product])
check(!ec.message.hasError() && forecast.summary.contains('No sales history'),'new owned product resolves without fabricating a forecast')
stable('forecast read')
println 'PASS local fixture IDs captured for actual UI/API checks; no real stock or issued invoice changed'
