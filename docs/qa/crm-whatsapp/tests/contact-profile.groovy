// Run with Groovy plus groovy-json on the classpath, from the repository root.
def scripts=new File('component/zenith-erp-crm/script')
def evaluate
 evaluate={ String file, Map values ->
 def resource=[script:{ location, method, params -> evaluate(new File(location).name,params) }]
 def b=new Binding(values+[ec:[resource:resource]])
 new GroovyShell(this.class.classLoader,b).evaluate(new File(scripts,file))
}
def good=evaluate('WhatsAppContactProfile.groovy',[displayName:' Customer ',phoneNumber:'+91 (90000) 00001',tags:'VIP, retail,VIP',customFieldsJson:'{"city":"Madurai","visits":2}'])
assert good.displayName=='Customer'
assert good.phoneNumber=='919000000001'
assert new groovy.json.JsonSlurper().parseText(good.tagsJson)==['VIP','retail']
assert evaluate('WhatsAppContactProfile.groovy',[displayName:'A',phoneNumber:'+65 9000 0001',tags:'',customFieldsJson:'{}']).phoneNumber=='6590000001'
assert evaluate('WhatsAppContactProfile.groovy',[displayName:'A',phoneNumber:'6590000001',savedContact:true,tags:'',customFieldsJson:'{}']).phoneNumber=='6590000001'
def invalid=[
 [displayName:'A',phoneNumber:'abc'],
 [displayName:'A',phoneNumber:'0123456789'],
 [displayName:'A',phoneNumber:'90000 00001'],
 [displayName:'',phoneNumber:'919000000001'],
 [displayName:'A',phoneNumber:'919000000001',customFieldsJson:'[]'],
 [displayName:'A',phoneNumber:'919000000001',customFieldsJson:'{"nested":{"x":1}}'],
 [displayName:'A',phoneNumber:'919000000001',customFieldsJson:'{"__bad":"value"}']
]
invalid.each { input ->
 boolean rejected=false
 try { evaluate('WhatsAppContactProfile.groovy',[tags:'',customFieldsJson:'{}']+input) }
 catch(IllegalArgumentException expected) { rejected=true }
 assert rejected: input
}
def rows=evaluate('WhatsAppContactCsv.groovy',[csvText:'displayName,phoneNumber,tags\r\n"Customer, One",919000000001,"VIP, retail"\r\nCustomer Two,919000000002,new'])
assert rows.size()==2 && rows[0].displayName=='Customer, One'
assert new groovy.json.JsonSlurper().parseText(rows[0].tagsJson)==['VIP','retail']
['displayName,phoneNumber\nA,919000000001\nB,919000000001','displayName,phoneNumber\n"Unclosed,919000000001','phone\n919000000001','displayName,phoneNumber\nA,abc'].each { csv ->
 boolean rejected=false
 try { evaluate('WhatsAppContactCsv.groovy',[csvText:csv]) } catch(IllegalArgumentException expected) { rejected=true }
 assert rejected
}
println 'Contact profile and CSV: 16 validation, normalization and deduplication checks passed'
