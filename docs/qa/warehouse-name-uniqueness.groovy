// Run only on a disposable local database with the existing POS_QA_A/B fixtures.
assert System.getProperty('pos.qa.disposable') == 'true'
ec.artifactExecution.disableAuthz()
ec.user.internalLoginUser('john.doe')
def checks = 0
def expect = { boolean result, String label -> assert result:label; checks++; println 'PASS '+label }
def ids = []
def create = { name, owner='POS_QA_A' ->
    ec.message.clearAll()
    def result=ec.service.sync().name('create#mantle.facility.Facility').parameters([
        facilityName:name,ownerPartyId:owner,facilityTypeEnumId:'FcTpWarehouse']).call()
    if (result?.facilityId) ids.add(result.facilityId)
    result
}
try {
    def a=create('QA unique warehouse '+UUID.randomUUID())
    expect(!ec.message.hasError() && a.facilityId,'create original')
    def name=ec.entity.find('mantle.facility.Facility').condition('facilityId',a.facilityId).one().facilityName
    [''+name,name.toUpperCase(),'  '+name+'  '].each { duplicate ->
        def rejected=create(duplicate)
        expect(ec.message.hasError() && !rejected?.facilityId,'reject duplicate '+duplicate.take(25))
    }
    def b=create(name,'POS_QA_B')
    expect(!ec.message.hasError() && b.facilityId,'same name allowed in another organization')
    def c=create(name+' different')
    expect(!ec.message.hasError() && c.facilityId,'different name allowed')
    ['update#mantle.facility.Facility','store#mantle.facility.Facility'].each { service ->
        ec.message.clearAll()
        ec.service.sync().name(service).parameters([facilityId:c.facilityId,facilityName:name.toUpperCase()]).call()
        expect(ec.message.hasError(),'reject duplicate through '+service)
        expect(ec.entity.find('mantle.facility.Facility').condition('facilityId',c.facilityId).useCache(false).one().facilityName==name+' different','rejected rename preserves saved name')
    }
    ec.message.clearAll()
    ec.service.sync().name('update#mantle.facility.Facility').parameters([facilityId:a.facilityId,facilityName:name,description:'QA unchanged name']).call()
    expect(!ec.message.hasError(),'unchanged name permits unrelated edits')
    def began=ec.transaction.begin(null)
    try {
        ec.entity.find('mantle.facility.Facility').condition('facilityId',c.facilityId).one().set('facilityName','  '+name+' legacy  ').update()
        ec.transaction.commit(began)
    } catch (Throwable error) { ec.transaction.rollback(began,'Legacy fixture failed',error); throw error }
    create(name+' legacy')
    expect(ec.message.hasError(),'trim existing legacy names when checking duplicates')
} finally {
    ec.message.clearAll()
    ids.each { id -> ec.service.sync().name('delete#mantle.facility.Facility').parameter('facilityId',id).call() }
    expect(ec.entity.find('mantle.facility.Facility').condition('facilityId','in',ids).count()==0,'captured facilities cleaned')
}
println 'WAREHOUSE_NAME_CHECKS_PASS '+checks
