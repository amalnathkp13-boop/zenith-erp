// Run from the repo root with the runtime's Groovy and groovy-xml jars. No database writes.
def screen = new groovy.xml.XmlSlurper().parse(new File(
    'component/zenith-erp-inventory/screen/zenith/inventory/FindProduct.xml'))
def actions = screen.transition.find { it.@name == 'createProduct' }.actions
def validation = actions.script[0].text()
def guards = actions.'if'.findAll {
    it.'return'.size() && (it.@condition.text() == '_createError' || it.@condition.text().contains('openingStock'))
}
def check = { Map values, String expected ->
    def data = [productName:'Synthetic guard check', printName:'', pseudoId:'', productTypeEnumId:'PtAsset',
        uqcEnumId:'NOS', description:null, hsnSacCode:null, enableBatchTracking:'N', enableSerialTracking:'N',
        isGstExempt:'N', gstSlabId:null, productCategoryId:null, openingStock:null, mrpAmount:null, reorderPoint:null]
    data.putAll(values)
    data._createScope = [activeOrgId:'synthetic-org']
    data.context = data
    def shell = new GroovyShell(new Binding(data))
    shell.evaluate(validation)
    def error = guards.find { shell.evaluate(it.@condition.text()) }?.'return'?.@message?.text()
    if (error == '${_createError}') error = data._createError
    assert expected ? error?.contains(expected) : !error : "${values}: ${error}"
}
['1','5','0.000001'].each { check([enableSerialTracking:'Y', openingStock:it], 'cannot have opening stock') }
['PtAsset','PtDigitalAsset'].each { type ->
    [null,'','0'].each { check([enableSerialTracking:'Y', productTypeEnumId:type, openingStock:it], null) }
}
check([enableSerialTracking:'Y', productTypeEnumId:'PtService'], 'physical or digital')
check([enableSerialTracking:'invalid'], 'Yes or No')
check([enableSerialTracking:'Y', openingStock:'invalid'], 'positive number')
check([openingStock:'5'], null)
check([enableSerialTracking:null], null)
check([productTypeEnumId:'PtService'], null)
println 'PASS: serial opening-stock/type guards, zero/blank defaults and ordinary product creation'
