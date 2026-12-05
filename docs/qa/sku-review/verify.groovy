// Offline existing-service check; stop localhost before running. Uses only existing disposable QA identities.
def org='POS_QA_A', foreign='POS_QA_B', prefix='SKU_REVIEW_QA_'
def ids=[]
def call={String name, Map params, boolean internal=false ->
    boolean tx=ec.transaction.begin(null)
    try {
        def request=ec.service.sync().name(name).parameters(params)
        def out=internal ? request.disableAuthz().call() : request.call()
        if(ec.message.hasError()) ec.transaction.rollback(tx,'Expected validation rejection',null)
        else ec.transaction.commit(tx)
        out
    } catch(Throwable error) {ec.transaction.rollback(tx,'Service check failed',error);throw error}
}
def check={boolean ok,String message -> assert ok:message; println 'PASS '+message}
def product={String id -> ec.entity.find('mantle.product.Product').condition('productId',id).disableAuthz().useCache(false).one()}
def create={String suffix,String code,String owner=org ->
    def out=call('create#mantle.product.Product',[ownerPartyId:owner,productTypeEnumId:'PtAsset',productName:prefix+suffix,pseudoId:code],true)
    if(out?.productId) ids.add(out.productId)
    check(!ec.message.hasError() && out?.productId!=null,'create '+suffix+' succeeds')
    out.productId
}
try {
    check(ec.entity.find('mantle.party.Organization').condition('partyId',org).disableAuthz().one()!=null,'disposable QA organization exists')
    check(ec.entity.find('mantle.product.Product').condition('productName','like',prefix+'%').disableAuthz().count()==0,'no prior review fixtures')
    // A pre-authorized system writer has no interactive user; the internal validator must not require one.
    def systemId=create('SYSTEM','SKU-REVIEW-SYSTEM')
    check(product(systemId).pseudoId=='SKU-REVIEW-SYSTEM','no-user product writer retains SKU')
    check(ec.user.loginUser(System.getenv('REVIEW_QA_CASHIER'),System.getenv('REVIEW_QA_PASSWORD')),'existing QA cashier signed in')
    check(ec.user.isInGroup('ZENITH_CASHIER') && !ec.user.isInGroup('ZENITH_ADMIN'),'cashier has no admin role')
    ec.user.setPreference('ACTIVE_ORGANIZATION',org)
    def pos=call('zenith.pos.PosServices.upsert#PosProduct',[sku:'SKU REVIEW +#',productName:prefix+'POS'])
    if(pos?.productId) ids.add(pos.productId)
    check(!ec.message.hasError() && pos?.created==true,'cashier POS item create accepts printable spaces and symbols')
    def updated=call('zenith.pos.PosServices.upsert#PosProduct',[sku:'SKU REVIEW +#',productName:prefix+'POS_UPDATED'])
    check(!ec.message.hasError() && updated?.productId==pos.productId && updated?.created==false,'cashier POS update preserves the same product')
    // The CSV import calls this same upsert once per parsed row.
    def imported=call('zenith.pos.PosServices.upsert#PosProduct',[sku:'SKU REVIEW 10 MM',productName:prefix+'CSV'])
    if(imported?.productId) ids.add(imported.productId)
    check(!ec.message.hasError() && imported?.created==true,'CSV row service accepts a spaced SKU')
    def barcodeId=create('BARCODE',null)
    try {
        call('zenith.barcode.BarcodeServices.add#ProductBarcode',[productId:barcodeId,barcodeTypeEnumId:'BctCode128',barcodeValue:'SKU REVIEW B +#',isPrimary:'Y'])
        assert false:'cashier must retain existing barcode-management restriction'
    } catch(org.moqui.context.ArtifactAuthorizationException expected) {
        check(true,'cashier barcode-management authorization remains enforced')
        ec.message.clearErrors()
    }
    ec.user.logoutUser()
    check(ec.user.loginUser(System.getenv('REVIEW_QA_USER'),System.getenv('REVIEW_QA_PASSWORD')),'existing authorized QA barcode writer signed in')
    def barcode=call('zenith.barcode.BarcodeServices.add#ProductBarcode',[productId:barcodeId,barcodeTypeEnumId:'BctCode128',barcodeValue:'SKU REVIEW B +#',isPrimary:'Y'])
    check(!ec.message.hasError() && barcode?.barcodeId!=null && product(barcodeId).pseudoId=='SKU REVIEW B +#','authorized primary Code128 assignment updates SKU')
    call('update#mantle.product.Product',[productId:pos.productId,pseudoId:'SKU REVIEW +#',description:'Review check'])
    check(!ec.message.hasError() && product(pos.productId).description=='Review check','unchanged printable legacy code permits unrelated edits')
    ['BOURNVITA 500G','#A1','A+B/#'].each { code ->
        call('zenith.inventory.InventoryServices.validate#ProductSku',[ownerPartyId:org,pseudoId:code,strictFormat:true],true)
        check(!ec.message.hasError(),'editor accepts printable code '+code)
    }
    def legacy=create('PADDED_LEGACY','SKU LEGACY,')
    boolean legacyTx=ec.transaction.begin(null)
    try {
        def row=product(legacy); row.pseudoId='  SKU LEGACY,  '; row.update()
        ec.transaction.commit(legacyTx)
    } catch(Throwable error) {ec.transaction.rollback(legacyTx,'Legacy fixture failed',error);throw error}
    call('zenith.inventory.InventoryServices.validate#ProductSku',[productId:legacy,pseudoId:'SKU LEGACY,',strictFormat:true],true)
    check(!ec.message.hasError(),'trimmed unchanged legacy code permits unrelated editor saves')
    ['SKU-REVIEW-BAD,','X'*101].each { code ->
        call('zenith.inventory.InventoryServices.validate#ProductSku',[ownerPartyId:org,pseudoId:code,strictFormat:true],true)
        check(ec.message.hasError(),'editor rejects malformed or overlong new item code')
        ec.message.clearErrors()
    }
    ['SKU\nREVIEW','X'*101].each { code ->
        call('create#mantle.product.Product',[ownerPartyId:org,productTypeEnumId:'PtAsset',productName:prefix+'REJECTED',pseudoId:code],true)
        check(ec.message.hasError(),'shared writer rejects control characters or overlong code')
        ec.message.clearErrors()
    }
    int messageCount=ec.message.messages.size()
    def duplicate=create('CASE_DUPLICATE','sku review +#')
    check(ec.message.messages.size()>messageCount && product(duplicate).pseudoId=='sku review +#','case-insensitive duplicate warns and saves through shared create')
    messageCount=ec.message.messages.size()
    call('update#mantle.product.Product',[productId:duplicate,pseudoId:'Sku Review +#'],true)
    check(!ec.message.hasError() && ec.message.messages.size()>messageCount && product(duplicate).pseudoId=='Sku Review +#','shared update warns without blocking a case-only duplicate')
    create('FOREIGN','SKU REVIEW +#',foreign)
    check(ec.entity.find('mantle.product.Product').condition('productName',prefix+'REJECTED').disableAuthz().count()==0,'rejected products were not stored')
} finally {
    ec.message.clearErrors()
    boolean disabled=ec.artifactExecution.disableAuthz()
    boolean tx=ec.transaction.begin(null)
    try {
        ids.each { id ->
            def row=product(id)
            assert row && row.ownerPartyId in [org,foreign] && row.productName.startsWith(prefix)
            ec.entity.find('zenith.erp.barcode.ProductBarcode').condition('productId',id).deleteAll()
            row.delete()
        }
        ec.transaction.commit(tx)
        check(ec.entity.find('mantle.product.Product').condition('productName','like',prefix+'%').count()==0,'exact-ID cleanup left no review products')
    } catch(Throwable error) {ec.transaction.rollback(tx,'Review cleanup failed',error);throw error}
    finally {if(!disabled)ec.artifactExecution.enableAuthz()}
}
