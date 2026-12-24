// Executes the actual service scripts. No database, network, framework service or business write occurs.
import groovy.json.JsonOutput
import groovy.xml.XmlParser
def xml=new XmlParser().parse(new File('component/zenith-erp-app/service/zenith/app/HomeDashboardServices.xml'))
def script={noun -> xml.service.find { it.@noun==noun }.actions.script.text()}
def catalogue=new Binding();new GroovyShell(catalogue).evaluate(script('QuickActionCatalogue'))
class Call {
 String serviceName; Map result
 Call name(String n){serviceName=n;this}
 Call parameter(String n,Object v){this}
 Call disableAuthz(){this}
 Map call(){result[serviceName] ?: [:]}
}
int checks=0
def config={nav,writes=[:],stored=null,org="QUICK_QA_A" ->
 def user=[getPreference:{key -> key=='ACTIVE_ORGANIZATION'?org:stored}]
 def answers=['zenith.saas.SaasAccessServices.get#TenantAccess':[:],
  'zenith.base.SecurityServices.get#ModuleNavigation':nav,
  'zenith.base.SecurityServices.check#ModuleWriteAccess':[canWrite:writes.allowed!=false]]
 def b=new Binding([ec:[user:user,service:[sync:{new Call(result:answers)}]],catalogue:[options:catalogue.options]])
 new GroovyShell(b).evaluate(script('QuickActionConfiguration'));b
}
def admin=config([moduleIds:null]);assert admin.options.size()==21;checks++
def expense=admin.options.find { it.id=='add-expense' }
assert expense.url=='/apps/zenith/pos/Expenses/ExpenseEntry?_openDialog=NewExpenseDialog' && expense.write;checks++
assert admin.selected==['sales-order','purchase-order','sales-invoice','purchase-bill','bank-recon','add-contact'];checks++
def viewer=config([moduleIds:null],[allowed:false]);assert !viewer.options.any { it.write };checks++
def pos=config([moduleIds:['pos','inventory']]);assert pos.options.every { it.module in ['pos','inventory'] };checks++
assert pos.options*.id.contains('wastage') && pos.selected.every { !it };checks++
def custom=config([moduleIds:['pos'],roleScope:[restricted:true,legacyModules:[],legacyWriteModules:[],selections:[pos:['/pos/Wastage']]]])
assert custom.options*.id==['wastage'];checks++
def purchase=config([moduleIds:['purchase']]);assert purchase.options.every { it.module=='purchase' };checks++
assert !purchase.options.any { it.id=='add-expense' };checks++
def chosen=['sales-order','purchase-order','sales-invoice','purchase-bill','wastage','add-contact']
assert config([moduleIds:null],[:],JsonOutput.toJson(chosen)).tiles*.id==chosen;checks++
assert config([moduleIds:['pos']],[:],JsonOutput.toJson(chosen)).selected==['','','','','wastage',''];checks++
assert config([moduleIds:null],[:],'malformed').selected==admin.selected;checks++
assert config([moduleIds:null],[:],JsonOutput.toJson(['wastage']*6)).selected==admin.selected;checks++
def saved=[:]
def save={payload,reset=null,cfg=admin ->
 def b=new Binding([payload:payload,reset:reset,config:cfg.variables,
  ec:[user:[setPreference:{key,value -> saved[key]=value}]]])
 def saveScript=xml.service.find { it.@verb=='save' }.actions.script.text()
 new GroovyShell(b).evaluate(saveScript);b
}
assert save(JsonOutput.toJson(chosen)).saved;assert saved[admin.preferenceKey]==JsonOutput.toJson(chosen);checks++
def before=saved.clone()
for(def invalid in ['malformed','x'*513,JsonOutput.toJson([:]),JsonOutput.toJson(['wastage']),JsonOutput.toJson(['wastage']*6),JsonOutput.toJson(['https://example.invalid','','','','',''])]) {
 def result=save(invalid);assert !result.saved && result.error;assert saved==before;checks++
}
assert !save(JsonOutput.toJson(chosen),null,pos).saved;assert saved==before;checks++
def withExpense=chosen.collect { it=='wastage' ? 'add-expense' : it }
assert save(JsonOutput.toJson(withExpense)).tiles*.id==withExpense;checks++
assert config([moduleIds:null],[:],saved[admin.preferenceKey]).tiles*.id==withExpense;checks++
assert !save(JsonOutput.toJson(withExpense),null,viewer).saved;checks++
assert save(JsonOutput.toJson(['']*6)).saved;checks++
def reset=save(null,'Y');assert reset.saved && reset.selected==admin.selected && saved[admin.preferenceKey]==null;checks++
assert config([moduleIds:null],[:],null,'QUICK_QA_B').preferenceKey!=admin.preferenceKey;checks++
assert config([moduleIds:null],[:],null,null).preferenceKey.endsWith('NO_ORG');checks++
def exact=config([moduleIds:['sales'],roleScope:[restricted:true,legacyModules:[],legacyWriteModules:[],selections:[sales:['/sales/CreateInvoice']]]])
assert exact.options*.id==['sales-invoice'];checks++
for(def invalid in [JsonOutput.toJson([null,'','','','','']),JsonOutput.toJson([42,'','','','',''])]) {
 assert !save(invalid).saved;checks++
}
assert catalogue.options.every { it.url.startsWith('/apps/zenith/') && it.id && it.icon && it.tone };checks++
println('QUICK_ACTION_SERVICE_CHECKS_PASSED='+checks)
