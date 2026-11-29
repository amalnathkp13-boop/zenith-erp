def rank={ Map values -> new GroovyShell(this.class.classLoader,new Binding(values)).evaluate(new File('component/zenith-erp-crm/script/WaKnowledgeRank.groovy')) }
def articles=[
 [title:'Returns',content:'Return purchases within fourteen days',embeddingJson:'[1,0]'],
 [title:'Delivery',content:'Shipping within two days',embeddingJson:'[0,1]']]
assert rank([queryText:'refund eligibility',articles:articles,queryVector:[1,0]])*.title==['Returns']
assert rank([queryText:'shipping',articles:articles,queryVector:null])*.title==['Delivery']
assert rank([queryText:'shipping',articles:[[title:'Delivery',content:'Shipping policy',embeddingJson:'broken']],queryVector:[1,0]])*.title==['Delivery']
assert rank([queryText:'unknown',articles:articles,queryVector:[0,0]]).empty
assert rank([queryText:'unknown',articles:articles,queryVector:[1,0,0]]).empty
assert rank([queryText:'unknown',articles:[],queryVector:[1,0]]).empty
println 'Semantic knowledge ranking: cosine retrieval, lexical fallback, malformed/mismatched vectors and empty results passed'
