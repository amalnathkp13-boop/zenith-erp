// Run with an initialized Moqui execution context against the disposable product-preview database only.
assert System.getProperty('product.price.qa.disposable') == 'true'
assert new File(System.getProperty('moqui.runtime'),System.getProperty('moqui.conf')).text.contains('product-native/runtime/db/product-preview')
assert ec.entity.find('mantle.product.Product').condition('productId','PROD_QA_SAMPLE').one()?.ownerPartyId == 'PROD_QA_A'
assert !ec.transaction.isTransactionInPlace()
int checks = 0
def ids = []
def read = { id -> ec.entity.find('mantle.product.Product').condition('productId',id).useCache(false).one() }
// Permit rerunning after an interrupted disposable test, using only the exact captured fixture IDs.
def residueIds = ['PROD_QA_SECA_LEGACY','PROD_QA_SECA_VALID'] + (1..7).collect { 'PROD_QA_SECA_BAD_'+it }
def residueStarted = ec.transaction.begin(null)
for (id in residueIds) {
    def row = read(id)
    assert !row || row.ownerPartyId == 'PROD_QA_A'
    row?.delete()
}
ec.transaction.commit(residueStarted)
def invoke = { name, values ->
    ec.message.clearErrors()
    assert !ec.transaction.isTransactionInPlace()
    def started = ec.transaction.begin(null)
    try {
        def result = ec.service.sync().name(name).parameters(values).disableAuthz().call()
        def failed = ec.message.hasError()
        if (failed) ec.transaction.rollback(started,'Expected synthetic validation rejection',null)
        else ec.transaction.commit(started)
        ec.message.clearErrors()
        [failed:failed,result:result]
    } finally {
        if (ec.transaction.isTransactionInPlace()) ec.transaction.rollback(true,'End synthetic guard check',null)
    }
}
def create = { id, price, includePrice ->
    ids.add(id)
    def values = [productId:id,ownerPartyId:'PROD_QA_A',productTypeEnumId:'PtAsset',productName:'Synthetic service guard control',mrpAmount:150G]
    if (includePrice) values.purchasePrice = price
    invoke('create#mantle.product.Product',values)
}
try {
    def legacy = 'PROD_QA_SECA_LEGACY'
    assert !create(legacy,null,false).failed && read(legacy).purchasePrice == null; checks++
    assert !invoke('update#mantle.product.Product',[productId:legacy,productName:'Synthetic unrelated update']).failed
    assert read(legacy).purchasePrice == null; checks++
    def id = 'PROD_QA_SECA_VALID'
    assert !create(id,95.50G,true).failed && read(id).purchasePrice == 95.50G; checks++
    for (value in [0G,86.75G,new BigDecimal('95.5000'),999999999999.99G]) {
        assert !invoke('update#mantle.product.Product',[productId:id,purchasePrice:value]).failed
        assert read(id).purchasePrice == value && read(id).mrpAmount == 150G; checks++
    }
    assert !invoke('update#mantle.product.Product',[productId:id,inventoryTracked:'N']).failed
    assert read(id).purchasePrice == 999999999999.99G; checks++
    assert !invoke('update#mantle.product.Product',[productId:id,purchasePrice:null]).failed
    assert read(id).purchasePrice == null; checks++
    assert !invoke('update#mantle.product.Product',[productId:id,purchasePrice:95.50G]).failed
    assert !invoke('update#mantle.product.Product',read(id).getPlainValueMap(0)).failed
    assert read(id).purchasePrice == 95.50G && read(id).mrpAmount == 150G; checks++
    def foreignBefore = read('PROD_QA_FOREIGN').getPlainValueMap(0)
    int i = 0
    for (value in [-1G,0.001G,1.234G,new BigDecimal('95.501'),1000000000000G,new BigDecimal('1e1000000'),'not-a-price']) {
        def badId = 'PROD_QA_SECA_BAD_'+(++i)
        assert create(badId,value,true).failed && read(badId) == null; checks++
        assert invoke('update#mantle.product.Product',[productId:id,purchasePrice:value,productName:'Must not be stored']).failed
        assert read(id).purchasePrice == 95.50G && read(id).productName == 'Synthetic service guard control' && read(id).mrpAmount == 150G; checks++
    }
    assert read('PROD_QA_FOREIGN').getPlainValueMap(0) == foreignBefore; checks++
    println('PRODUCT_PURCHASE_PRICE_SERVICE_CHECKS_PASSED='+checks)
} finally {
    ec.message.clearErrors()
    def cleanupStarted = ec.transaction.begin(null)
    for (id in ids) read(id)?.delete()
    ec.transaction.commit(cleanupStarted)
    assert ids.every { read(it) == null }
    println('PRODUCT_PURCHASE_PRICE_SERVICE_RESIDUE=0')
}
