// Run with the Moqui Groovy classpath; no database or external calls.
def common = new File('component/zenith-erp-sales/script/SalesWorkspaceCommon.groovy')
['/apps/zenith/sales/CreateOrder':'/apps/zenith/sales/',
 '/qapps/zenith/sales/FindQuotation':'/qapps/zenith/sales/'].each { uri, expected ->
    def binding = new Binding([_salesOrgId:'QA_SALES_ORG', ec:[
        entity:[find:{ String entity -> assert entity == 'mantle.party.PartyDetailAndRole'; new CustomerQueryProbe() }],
        web:[request:[servletPath:uri.startsWith('/qapps') ? '/qapps' : '/apps',requestURI:uri]]]])
    new GroovyShell(binding).evaluate(common)
    assert binding.salesWorkspaceRoot == expected
    def query = binding.getVariable('salesCustomerQuery').call().limit(25)
    assert query.calls.contains(['limit',[100]]) // bounded initial choices; lookup may request a smaller limit
    assert query.calls.contains(['condition',['ownerPartyId','QA_SALES_ORG']])
    assert query.calls.contains(['condition',['roleTypeId','Customer']])
    assert query.calls.contains(['limit',[25]])
    binding.setVariable('_salesOrgId',null)
    assert binding.getVariable('salesCustomerQuery').call().calls.contains(['condition',['ownerPartyId','__NO_SALES_ORG__']])
}
println 'PASS shared customer query retains tenant/role scope, caller limit and both app roots'

class CustomerQueryProbe {
    List calls = []
    def methodMissing(String name, args) { calls << [name,args.toList()]; this }
}

def template=new File('component/zenith-erp-sales/template/sales/SalesWorkspace.ftl').text
def version=(template =~ /sales-document-workspace.css\?v=(\d+)/)[0][1]
assert new File('component/zenith-erp-app/screen/zenithstatic/js/sales-document-workspace.js').text.contains('sales-document-workspace.css?v='+version)
println 'PASS print stylesheet fallback matches the workspace stylesheet version'
