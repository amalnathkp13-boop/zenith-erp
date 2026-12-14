import groovy.xml.XmlSlurper

// Exercise the actual editor validation script without a database or web server.
def screen=new XmlSlurper().parse(new File('component/zenith-erp-inventory/screen/zenith/inventory/EditProduct.xml'))
def script=screen.transition.find{it.@name.text()=='updateProduct'}.actions.script.find{it.text().contains('Only editor fields')}.text()
assert script
int checks=0
def validate={Map parameters ->
    def errors=[]
    def binding=new Binding([productId:'PROD_QA_SAMPLE',curProd:[ownerPartyId:'PROD_QA_A',productName:'Sample Product'],
        ec:[web:[parameters:parameters],message:[addError:{String message -> errors.add(message)}]]])
    new GroovyShell(binding).evaluate(script)
    [errors:errors,changes:binding.getVariable('productChanges')]
}
for(def value:['0','95.50','999999999999.99',' 95.50 ']){
    def result=validate([purchasePrice:value])
    assert !result.errors && result.changes.purchasePrice==new BigDecimal(value.trim())
    checks++
}
for(def value:['-1','NaN','1e3','1e1000000','1.123','1.1234','1.123456','9999999999999']){
    def result=validate([purchasePrice:value])
    assert result.errors && result.errors.every{it.contains('2 decimal places')}
    assert !result.changes.containsKey('purchasePrice')
    checks++
}
assert validate([purchasePrice:'']).changes.purchasePrice==null;checks++
assert !validate([:]).changes.containsKey('purchasePrice');checks++
println('PURCHASE_PRICE_VALIDATION_CHECKS_PASSED='+checks)
