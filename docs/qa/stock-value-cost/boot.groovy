import org.moqui.Moqui
import groovy.xml.XmlSlurper

assert System.getProperty('stock.value.qa.disposable') == 'true'
def runtime = new File(System.getProperty('moqui.runtime')).canonicalFile
def config = new File(runtime,System.getProperty('moqui.conf'))
def url = new XmlSlurper().parseText(config.text).'default-property'.find { it.@name.text() == 'entity_ds_url' }.@value.text()
def mode = System.getProperty('stock.value.qa.mode','verify')
assert mode in ['verify','seed','cleanup']
def filePrefix = 'jdbc:h2:'+new File(runtime,'db/stock-value-qa').canonicalPath.replace(File.separatorChar, '/' as char)+';'
assert url.startsWith('jdbc:h2:mem:stock-value-qa;') || url.startsWith(filePrefix): 'Only the isolated stock-value QA database is allowed.'
assert mode == 'verify' || url.startsWith(filePrefix)
if (mode == 'seed') assert !new File(runtime,'db/stock-value-qa.mv.db').exists(): 'Do not overwrite an existing database.'
System.setProperty('entity_ds_db_conf','h2'); System.setProperty('entity_ds_url',url)
System.setProperty('entity_ds_user','sa'); System.setProperty('entity_ds_password','')
def factory = Moqui.dynamicInit(org.moqui.impl.context.ExecutionContextFactoryImpl,null)
int status = 0
def fixture
// Public disposable QA credential, never a tenant/user password.
def qaPassword='StockValue-QA-2026!'
def enableQaUser = { ec, String id ->
    assert id in ['PP_QA_USER','POS_QA_MANAGER_B']
    def user=ec.entity.find('moqui.security.UserAccount').condition('userId',id).one()
    assert user: 'Required disposable QA user did not load.'
    ec.service.sync().name('org.moqui.impl.UserServices.update#PasswordInternal')
        .parameters([userId:id,newPassword:qaPassword,newPasswordVerify:qaPassword,disabled:'N',requirePasswordChange:'N']).call()
    assert !ec.message.hasError():ec.message.errorsString
    assert ec.entity.find('moqui.security.UserAccount').condition('userId',id).useCache(false).one()?.currentPassword
}
try {
    def ec = factory.executionContext
    ec.artifactExecution.disableAuthz()
    def connection = ec.entity.getConnection('transactional')
    try { assert connection.metaData.URL.startsWith(url.split(';')[0]) } finally { connection.close() }
    if (mode != 'cleanup') {
        ec.entity.makeDataLoader().dataTypes(['seed','seed-initial'] as Set).load()
        ec.entity.makeDataLoader().location(new File('docs/qa/purchase-vendor-bills/fixture.xml').toURI().toString()).disableEntityEca(true).load()
        enableQaUser(ec,'PP_QA_USER')
        if (mode == 'seed') {
            ec.entity.makeDataLoader().location(new File('docs/qa/pos-runtime/fixture-types.xml').toURI().toString()).disableEntityEca(true).load()
            ec.entity.makeDataLoader().location(new File('docs/qa/pos-runtime/fixture.xml').toURI().toString()).disableEntityEca(true).load()
            enableQaUser(ec,'POS_QA_MANAGER_B')
        }
    }
    assert ec.user.loginUser('purchase.pricing.qa',qaPassword):ec.message.errorsString
    fixture = new GroovyShell(new Binding([ec:ec])).evaluate(new File('docs/qa/stock-value-cost/fixture.groovy'))
    if (mode == 'cleanup') {
        assert ec.entity.find('zenith.erp.base.CompanySettings').condition([organizationPartyId:fixture.org,settingKey:'STOCK_VALUE_QA_MARKER']).one()?.settingValue == fixture.prefix
        boolean began = ec.transaction.begin()
        try {
            fixture.cleanup()
            ec.transaction.commit(began)
        } catch (Throwable failure) {
            ec.transaction.rollback(began,'Disposable stock-value cleanup failed',failure)
            throw failure
        }
        println 'PASS exact stock-value fixture cleanup'
    } else {
        fixture.setup()
        if (mode == 'verify') new GroovyShell(new Binding([ec:ec, fixture:fixture])).evaluate(new File('docs/qa/stock-value-cost/verify.groovy'))
        else println 'PASS disposable stock-value browser fixture seeded'
    }
} catch (Throwable failure) { failure.printStackTrace(); status = 1 }
finally {
    if (mode == 'verify' && fixture) {
        try { fixture.cleanup(); println 'PASS exact stock-value fixture cleanup' } catch (Throwable failure) { failure.printStackTrace(); status = 1 }
    }
    try { assert factory.waitWorkerPoolEmpty(300) } catch (Throwable failure) { failure.printStackTrace(); status = 1 }
    Moqui.destroyActiveExecutionContext()
    factory.destroy()
}
System.exit(status)
