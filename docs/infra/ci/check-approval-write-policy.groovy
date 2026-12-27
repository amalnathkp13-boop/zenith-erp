// Check authorization metadata without submitting entity mutations. Run before the staging HTTP JVM.
import org.moqui.Moqui
import org.moqui.context.ArtifactAuthorizationException
import org.moqui.context.ArtifactExecutionInfo.ArtifactType
import org.moqui.context.ArtifactExecutionInfo.AuthzAction
import org.moqui.impl.context.ExecutionContextFactoryImpl

assert System.getProperty('approvals.qa.disposable') == 'true'
System.setProperty('moqui.runtime', new File('runtime').absolutePath)
System.setProperty('moqui.conf', 'conf/MoquiDevConf.xml')
def factory = new ExecutionContextFactoryImpl()
Moqui.dynamicInit(factory)
def ec = factory.executionContext
Throwable failure = null
try {
    assert ec.user.internalLoginUser('sales.mgr')
    assert ec.user.isInGroup('ZENITH_ALL') && !ec.user.isInGroup('ADMIN')
    def artifacts = ec.artifactExecution
    def permitted = { String name, AuthzAction action ->
        try {
            artifacts.push(name, ArtifactType.AT_ENTITY, action, true)
            artifacts.pop()
            return true
        } catch (ArtifactAuthorizationException denied) {
            return false
        }
    }
    ['ApprovalRequest', 'ApprovalWorkflow', 'ApprovalStep', 'ApprovalDecision', 'ApprovalDelegation', 'ApprovalNotification'].each { entity ->
        def name = 'zenith.erp.approvals.' + entity
        assert permitted(name, AuthzAction.AUTHZA_VIEW): "Read authorization missing for ${entity}"
        [AuthzAction.AUTHZA_CREATE, AuthzAction.AUTHZA_UPDATE, AuthzAction.AUTHZA_DELETE].each { action ->
            assert !permitted(name, action): "Direct approval mutation must be denied: ${entity} ${action}"
        }
    }
    println 'Approval entity policy permits normal reads and denies direct create, update and delete'
} catch (Throwable error) {
    failure = error
} finally {
    ec.destroy()
    // Moqui fills this HashMap from several threads without a lock, so destroy() can crash on it (#667). Its hit counts are disposable here.
    factory.@artifactStatsInfoByType.clear();factory.destroy()
}
if (failure != null) failure.printStackTrace()
System.exit(failure == null ? 0 : 1)
