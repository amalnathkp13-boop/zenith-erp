// Exercise the directory screen script with a deterministic page of synthetic people.
import java.net.URI
import java.net.URLDecoder

def people = (1..26).collect { [partyId:"QA_PAGE_${it}", firstName:"Paging ${it}", partyTypeEnumId:'PtyPerson'] }
class DirectoryFind {
    List rows
    DirectoryFind condition(Object... args) { this }
    DirectoryFind conditionDate(Object... args) { this }
    DirectoryFind selectFields(Object... args) { this }
    DirectoryFind orderBy(Object... args) { this }
    List list() { rows }
}
def query = { String url ->
    new URI(url).rawQuery.split('&').collectEntries { pair ->
        def parts = pair.split('=', 2)
        [(parts[0]):URLDecoder.decode(parts[1], 'UTF-8')]
    }
}
['apps','qapps'].each { shell ->
    def fields = [crmOrganization:[activeOrgId:'QA_DIRECTORY'], modCanWrite:true,
        context:[:], crmExportFilters:[:], crmTel:{ value -> value }]
    fields.ec = [web:[requestParameters:[pageIndex:'1'], request:[requestURI:"/${shell}/zenith/Crm/Contacts"],
        savedErrors:[], savedValidationErrors:[]], user:[nowTimestamp:new Date()],
        entity:[find:{ String name -> new DirectoryFind(rows:name=='mantle.party.PartyDetail' ? people : []) }],
        service:[sync:{ -> [name:{ String name -> [call:{ -> [restricted:false,selections:[:]] }] }] }]]
    def binding = new Binding(fields)
    new GroovyShell(binding).evaluate(new File(args[0]))
    assert binding.getVariable('cwPage') == 1
    def row = binding.getVariable('cwRows')[0]
    assert query(row.url).pageIndex == '1' : 'Opening a contact must retain page 2'
    assert query(row.url).selectedContactId == row.partyId
    assert query(binding.getVariable('cwClose')).pageIndex == '1'
    assert row.url.startsWith("/${shell}/")
    // The Quasar app asks for the screen through /apps, so only the render mode tells them apart.
    def quasar = new Binding(fields + [context:[sri:[renderMode:'qvt']]])
    new GroovyShell(quasar).evaluate(new File(args[0]))
    assert quasar.getVariable('cwBase') == '/qapps/zenith/Crm/Contacts'
    println "PASS ${shell} directory profile and close URLs retain page 2"
}
