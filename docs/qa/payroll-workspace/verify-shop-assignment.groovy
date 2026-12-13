// Exercises the actual employee-save script with in-memory entity/service test doubles.
// No runtime, database, tenant data or business fixtures are created.
import groovy.xml.XmlSlurper

class TestRow extends LinkedHashMap {
    TestRow setAll(Map values) { putAll(values); this }
    TestRow set(String key, Object value) { put(key,value); this }
    TestRow update() { this }
    TestRow createOrUpdate() { this }
    TestRow setSequencedIdPrimary() { this }
    TestRow create() { this }
}
class TestFind {
    List values; Map filters=[:]
    TestFind condition(String field,Object value) { filters[field]=value; this }
    TestFind forUpdate(boolean enabled) { this }
    TestFind limit(int count) { this }
    List list() { values.findAll { row -> filters.every { key,value -> row[key]==value } } }
    Object one() { def found=list(); found ? found[0] : null }
}
class TestCall {
    String serviceName
    TestCall name(String value) { serviceName=value; this }
    TestCall parameters(Map values) { this }
    Map call() {
        if (serviceName.endsWith('get#Scope')) return [organizationPartyId:'TEST_ORG',canWrite:true,permissions:[runs:true],shopScope:[shopList:[[id:'AVAILABLE_SHOP',name:'Available shop']]]]
        if (serviceName.endsWith('assert#PayrollRecordAccess')) return [allowed:true]
        assert serviceName=='zenith.base.ShopServices.get#ActiveShopScope'
        [shopList:[[id:'AVAILABLE_SHOP',name:'Available shop']]]
    }
}
def source=new File(args ? args[0] : 'component/zenith-erp-payroll/service/zenith/payroll/PayrollWorkspaceServices.xml')
def service=new XmlSlurper(false,false).parse(source).service.find { it.@verb=='update' && it.@noun=='Workspace' }
assert service, 'Employee action must be tested from its actual source'
def script=service.actions.script.text()
def verify = { Map changes, String expectedShop, boolean rejected=false ->
    def employee=new TestRow().setAll([employeeId:'TEST_EMPLOYEE',organizationPartyId:'TEST_ORG',partyId:'TEST_PERSON',
        workShopId:'LEGACY_SHOP',departmentId:'TEST_DEPT',agreedSalaryType:'monthly',ctcAnnual:12000G])
    def person=new TestRow().setAll([partyId:'TEST_PERSON',firstName:'Synthetic',lastName:'Employee'])
    def entities=[
        'mantle.party.Organization':[new TestRow().setAll([partyId:'TEST_ORG'])],
        'zenith.erp.hr.Employee':[employee],
        'zenith.erp.payroll.SalaryStructure':[new TestRow().setAll([salaryStructureId:'TEST_STRUCTURE',organizationPartyId:'TEST_ORG',isActive:'Y'])],
        'zenith.erp.hr.Department':[new TestRow().setAll([departmentId:'TEST_DEPT',departmentName:'Synthetic department',organizationPartyId:'TEST_ORG'])],
        'mantle.party.Person':[person],
        'zenith.erp.india.EmployeeStatutoryDetail':[new TestRow().setAll([employeeId:'TEST_EMPLOYEE'])]]
    def errors=[]
    def ec=[entity:new Expando(find:{String name -> new TestFind(values:entities[name] ?: [])},makeValue:{String name -> new TestRow()}),
        service:new Expando(sync:{ -> new TestCall()}),user:[userId:'TEST_USER',nowTimestamp:new java.sql.Timestamp(0)],
        message:new Expando(hasError:{ -> !errors.empty},addError:{String text -> errors.add(text)})]
    def payload=[expectedOrg:'TEST_ORG',expectedShop:'_ALL_',id:'TEST_EMPLOYEE',name:'Synthetic Employee',dept:'Synthetic department',gross:'1000',
        structure:'TEST_STRUCTURE',bank:true,pf:false,esi:false]+changes
    new GroovyShell(new Binding([ec:ec,operation:'employee',payload:payload])).evaluate(script)
    assert errors.empty != rejected : errors
    assert employee.workShopId==expectedShop
    assert employee.ctcAnnual==12000G && person.lastName=='Employee'
}
verify([:],'LEGACY_SHOP')
verify([shopId:''],'LEGACY_SHOP')
verify([shopId:'   '],'LEGACY_SHOP')
verify([shopId:'LEGACY_SHOP'],'LEGACY_SHOP')
verify([shopId:'AVAILABLE_SHOP'],'AVAILABLE_SHOP')
verify([shopId:'FOREIGN_SHOP'],'LEGACY_SHOP',true)
println 'PASS actual payroll employee action: omitted/blank/unchanged legacy shop preserved, allowed reassignment saved, invalid reassignment rejected, HR name and annual CTC retained'
