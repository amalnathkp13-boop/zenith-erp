import org.moqui.Moqui
import groovy.xml.XmlSlurper

assert System.getProperty('purchase.workspace.qa.disposable')=='true'
def config=new File(System.getProperty('moqui.runtime'),System.getProperty('moqui.conf'))
def qaUrl=new XmlSlurper().parseText(config.text).'default-property'.find{it.@name.text()=='entity_ds_url'}.@value.text()
assert qaUrl.startsWith('jdbc:h2:mem:purchase-workspace'): 'Use a separate disposable Purchase workspace memory database.'
System.setProperty('entity_ds_db_conf','h2');System.setProperty('entity_ds_url',qaUrl)
System.setProperty('entity_ds_user','sa');System.setProperty('entity_ds_password','')
def factory=Moqui.dynamicInit(org.moqui.impl.context.ExecutionContextFactoryImpl,null)
int status=0
try {
    def ec=factory.getExecutionContext()
    ec.artifactExecution.disableAuthz()
    def connection=ec.entity.getConnection('transactional')
    try {assert connection.metaData.URL.startsWith('jdbc:h2:mem:purchase-workspace')} finally {connection.close()}
    ec.entity.makeDataLoader().dataTypes(['seed','seed-initial','demo'] as Set).load()
    ec.entity.makeDataLoader().location(new File('docs/qa/purchase-vendor-bills/fixture.xml').toURI().toString()).disableEntityEca(true).load()
    assert ec.entity.find('mantle.party.Organization').condition('partyId','PP_QA_A').count()==1
    assert ec.entity.find('mantle.product.Product').condition('productId','PP_QA_PRODUCT_A').count()==1
    assert !ec.message.hasError():ec.message.errorsString
    def demo=ec.entity.find('moqui.security.UserAccount').condition('userId','EX_JOHN_DOE').one()
    def user=ec.entity.find('moqui.security.UserAccount').condition('userId','PP_QA_USER').one()
    ['currentPassword','passwordSalt','passwordHashType','passwordBase64'].each{user.set(it,demo.get(it))}
    user.setAll([disabled:'N',requirePasswordChange:'N']).update()
    assert ec.user.loginUser('purchase.pricing.qa','moqui'):ec.message.errorsString
    new GroovyShell().evaluate(new File('docs/qa/purchase-invoice-workspace/verify.groovy'))
} catch(Throwable failure){failure.printStackTrace();status=1}
finally {
    factory.workerPool.shutdown()
    factory.workerPool.awaitTermination(30,java.util.concurrent.TimeUnit.SECONDS)
    Moqui.destroyActiveExecutionContext()
    factory.destroy()
}
System.exit(status)
