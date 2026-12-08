import groovy.xml.XmlParser
def screen=new XmlParser().parse(new File(args ? args[0] : 'component/zenith-erp-integrations/screen/zenith/integrations/Integrations/GstinLookup.xml'))
def script=screen.actions.script.text()
def sessionValues=[:]
def user='qa-user',org='QA_ORG'
def ec=[user:[getPreference:{String key->org},getUserId:{->user}],web:[session:[getAttribute:{String key->sessionValues[key]},removeAttribute:{String key->sessionValues.remove(key)}]]]
// Map property access below mirrors the WebFacade/UserFacade properties used by the screen.
ec.user.userId=user
def render={ ->
 def binding=new Binding([ec:ec])
 new GroovyShell(this.class.classLoader,binding).evaluate(script)
 binding.getVariable('lookupResult')
}
sessionValues.zenithGstinLookup=[org:org,user:user,expires:System.currentTimeMillis()+120000,result:[code:'FOUND',legalName:'QA Company']]
assert render()?.code=='FOUND'
assert render()?.code=='FOUND':'Quasar shell/template renders must not consume the result before the final render'
println 'PASS repeated renderer phases retain the last lookup result'
org='QA_OTHER';assert render()==null;assert !sessionValues.zenithGstinLookup
println 'PASS switching organization discards the displayed result'
org='QA_ORG';sessionValues.zenithGstinLookup=[org:org,user:'another-user',expires:System.currentTimeMillis()+120000,result:[code:'FOUND']]
assert render()==null
sessionValues.zenithGstinLookup=[org:org,user:user,expires:0L,result:[code:'FOUND']]
assert render()==null
println 'PASS another user and expired session result cannot be displayed'
