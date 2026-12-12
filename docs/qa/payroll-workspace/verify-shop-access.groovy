// Run after the synthetic fixture is loaded, in a disposable Moqui runtime only.
// Uses actual services and database transactions, not entity mocks.
import org.moqui.Moqui
import groovy.json.JsonOutput
import groovy.xml.XmlSlurper

assert System.getProperty('payroll.qa.disposable') == 'true'
def factory = Moqui.getExecutionContextFactory()
def ec = factory.getExecutionContext()
['PayrollServices','PayrollWorkspaceServices'].each { file ->
    new XmlSlurper(false,false).parse(new File('component/zenith-erp-payroll/service/zenith/payroll/' + file + '.xml')).service.each { service ->
        def definition = factory.serviceFacade.getServiceDefinition('zenith.payroll.' + file + '.' + service.@verb + '#' + service.@noun)
        assert definition.xmlAction.groovyClass
    }
}
def call = { name, values=[:] -> ec.service.sync().name(name).parameters(values).disableAuthz().call() }
def signIn = { name ->
    Moqui.destroyActiveExecutionContext()
    ec = factory.getExecutionContext()
    assert ec.user.loginUser(name,'moqui'):ec.message.errorsString
}
def good = { name, values=[:] ->
    def result=call(name,values)
    assert !ec.message.hasError():ec.message.errorsString
    result
}
def rejected = { name, values ->
    call(name,values)
    assert ec.message.hasError():"Expected denial: ${name}"
    ec.message.clearErrors()
}
def data = { period='2088-02' -> good('zenith.payroll.PayrollWorkspaceServices.get#Workspace',[period:period]).workspace }
def action = { operation, values=[:] -> good('zenith.payroll.PayrollWorkspaceServices.update#Workspace',
    [operation:operation,payload:[expectedOrg:'PAY_QA_A',expectedShop:ec.user.getPreference('ACTIVE_SHOP') ?: 'PAY_QA_SHOP_HQ']+values]) }
def allocate = { shops ->
    signIn('john.doe')
    ec.user.setPreference('ACTIVE_ORGANIZATION','PAY_QA_A')
    ['PAY_QA_APPROVER'].each { id -> good('zenith.base.RoleAccessServices.save#UserRoles',[
        userId:id,selectedRoles:['ZENITH_FINANCE_MGR','ZENITH_MULTI_SHOP_MANAGER'],saveShopAccess:'Y',selectedShopIds:shops]) }
}
// The original review regression: a saved HR assignment may no longer appear in the shop picker.
signIn('payroll.workspace.qa')
def profile = [id:'PAY_QA_E1',name:'Sample Ananya Rao',dept:'Engineering',gross:62000,structure:'PAY_QA_S1',bank:true,pf:true,esi:false]
// Persisted assignment is retained for omitted/blank fields; the script-level regression also covers a missing picker option.
[[:],[shopId:''],[shopId:'PAY_QA_SHOP_HQ']].each { fields ->
    good('zenith.payroll.PayrollWorkspaceServices.update#Workspace',[operation:'employee',payload:[expectedOrg:'PAY_QA_A',expectedShop:'_ALL_']+profile+fields])
    assert data().employees.find { it.id == 'PAY_QA_E1' }.shopId == 'PAY_QA_SHOP_HQ'
}
allocate(['PAY_QA_SHOP_HQ'])
signIn('payroll.approver.qa')
def state = data()
assert state.scopeKey == 'PAY_QA_SHOP_HQ'
assert state.shops*.id == ['PAY_QA_SHOP_HQ']
assert state.employees && state.employees.every { it.shopId == 'PAY_QA_SHOP_HQ' }
assert !state.employees*.id.contains('PAY_QA_E2')
assert !data('2026-12').loans*.emp.contains('PAY_QA_E3')
assert !good('zenith.payroll.PayrollWorkspaceServices.assert#PayrollRecordAccess',[recordType:'advance',recordId:'PAY_QA_ADV1']).allowed
assert !state.canManageOrganizationRules
assert !good('zenith.payroll.PayrollWorkspaceServices.assert#PayrollRecordAccess',[recordType:'employee',recordId:'PAY_QA_E2']).allowed
rejected('zenith.payroll.PayrollWorkspaceServices.update#Workspace',[operation:'input',payload:[expectedOrg:'PAY_QA_A',expectedShop:state.scopeKey,id:'PAY_QA_E2',period:'2088-02']])
rejected('zenith.payroll.PayrollWorkspaceServices.update#Workspace',[operation:'check',payload:[expectedOrg:'PAY_QA_A',expectedShop:'PAY_QA_SHOP_CBE',period:'2088-02',index:0,value:true]])
// Forging or clearing the selection cannot broaden a restricted account to All shops.
['PAY_QA_SHOP_CBE','PAY_QA_SHOP_FOREIGN',''].each { shop -> ec.user.setPreference('ACTIVE_SHOP',shop); assert data().scopeKey == 'PAY_QA_SHOP_HQ' }
ec.user.setPreference('ACTIVE_SHOP','PAY_QA_SHOP_HQ')
def run = action('newRun',[month:'2088-02',type:'Regular',days:26,paydate:'2088-02-28']).runId
(0..3).each { action('check',[period:'2088-02',index:it,value:true]) }
action('advanceRun',[id:run,expectedStatus:'PrDraft'])
def calculated = data().runs.find { it.id == run }
assert calculated.rows && calculated.rows.every { it.id in state.employees*.id }
assert calculated.shopId == 'PAY_QA_SHOP_HQ'
action('advanceRun',[id:run,expectedStatus:'PrProcessed'])
signIn('payroll.workspace.qa')
ec.user.setPreference('ACTIVE_SHOP','PAY_QA_SHOP_HQ')
action('advanceRun',[id:run,expectedStatus:'PrReview'])
action('returnDraft',[id:run,expectedStatus:'PrFinalized'])
assert data().runs.find { it.id == run }.status == 'Draft'

allocate(['PAY_QA_SHOP_HQ','PAY_QA_SHOP_CBE'])
signIn('payroll.approver.qa')
ec.user.setPreference('ACTIVE_SHOP','PAY_QA_SHOP_CBE')
state=data()
assert state.scopeKey == 'PAY_QA_SHOP_CBE'
assert (state.shops*.id as Set) == (['PAY_QA_SHOP_HQ','PAY_QA_SHOP_CBE'] as Set)
assert state.employees*.id.contains('PAY_QA_E2') && !state.employees*.id.contains('PAY_QA_E1')
assert !state.runs*.id.contains(run)
assert !good('zenith.payroll.PayrollWorkspaceServices.assert#PayrollRecordAccess',[recordType:'declaration',recordId:'PAY_QA_TAX1']).allowed
assert !good('zenith.payroll.PayrollWorkspaceServices.assert#PayrollRecordAccess',[recordType:'run',recordId:run]).allowed
def second = action('newRun',[month:'2088-02',type:'Regular',days:26,paydate:'2088-02-28']).runId
(0..3).each { action('check',[period:'2088-02',index:it,value:true]) }
action('advanceRun',[id:second,expectedStatus:'PrDraft'])
assert data().runs.find { it.id == second }.rows.every { it.id in state.employees*.id }
ec.user.setPreference('ACTIVE_SHOP','PAY_QA_SHOP_HQ')
assert data().runs*.id.contains(run) && !data().runs*.id.contains(second)

// Existing admin callers retain their old predicate behavior, while payroll opts into strict ownership.
signIn('john.doe')
ec.user.setPreference('ACTIVE_ORGANIZATION','PAY_QA_A')
assert good('zenith.base.SecurityServices.assert#RecordOrgAccess',[entityName:'zenith.erp.hr.Employee',idField:'employeeId',idValue:'PAY_QA_E_B',orgField:'organizationPartyId']).allowed
assert !good('zenith.base.SecurityServices.assert#RecordOrgAccess',[entityName:'zenith.erp.hr.Employee',idField:'employeeId',idValue:'PAY_QA_E_B',orgField:'organizationPartyId',enforceActiveOrganization:true,shopField:'workShopId']).allowed
// A company-wide run must not repeat a shop run's employee/month reservation.
ec.user.setPreference('ACTIVE_SHOP','')
rejected('zenith.payroll.PayrollServices.assert#NoDuplicatePay',[employeeIds:['PAY_QA_E2'],periodYear:2088,periodMonth:2,runType:'Regular'])
println 'PASS: one-shop and two-shop admin allocations, switching, read/write/record guards, stale shop rejection, scoped calculations and approval recovery, cross-run reservation and legacy admin predicate compatibility.'
