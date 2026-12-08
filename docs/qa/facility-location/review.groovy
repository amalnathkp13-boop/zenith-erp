// Existing-service regression check on the disposable local POS_QA_A organization only.
def org='POS_QA_A', prefix='FAC_REVIEW_QA_', ids=[]
def check={boolean ok,String message -> assert ok:message;println 'PASS '+message}
def find={id -> ec.entity.find('mantle.facility.Facility').condition('facilityId',id).disableAuthz().useCache(false).one()}
def call={String verb,Map input ->
    boolean tx=ec.transaction.begin(null)
    try {
        def out=ec.service.sync().name(verb+'#mantle.facility.Facility').parameters(input).call()
        if(ec.message.hasError())ec.transaction.rollback(tx,'Expected validation rejection',null)
        else ec.transaction.commit(tx)
        out
    } catch(Throwable error){ec.transaction.rollback(tx,'Facility check failed',error);throw error}
}
def create={suffix,Map fields ->
    def out=call('create',[ownerPartyId:org,facilityTypeEnumId:'FcTpWarehouse',facilityName:prefix+suffix]+fields)
    if(out?.facilityId)ids.add(out.facilityId)
    check(!ec.message.hasError() && out?.facilityId!=null,'create '+suffix)
    out.facilityId
}
def reject={String verb,Map fields,String field ->
    call(verb,fields)
    check(ec.message.validationErrors.any {it.field==field},'reject invalid '+field)
    ec.message.clearErrors()
}
// The PAN-shaped payload is the existing disposable tax QA vector, never a business registration.
def gstin={String state ->
    def base=state+'ABCDE1234F1Z', alphabet='0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ'
    int sum=0,factor=2
    for(int i=13;i>=0;i--){int n=alphabet.indexOf(base[i])*factor;sum+=n.intdiv(36)+n%36;factor=factor==2?1:2}
    base+alphabet[(36-sum%36)%36]
}
try {
    check(ec.user.loginUser(System.getenv('REVIEW_QA_USER'),System.getenv('REVIEW_QA_PASSWORD')),'QA facility writer signed in')
    check(ec.user.getPreference('ACTIVE_ORGANIZATION')==org,'disposable organization selected')
    check(ec.entity.find('mantle.facility.Facility').condition('facilityName','like',prefix+'%').disableAuthz().count()==0,'no previous review facilities')
    def legacy=create('LEGACY',[:])
    boolean tx=ec.transaction.begin(null)
    try {find(legacy).setAll([facilityGstin:'123',gstStateCode:'XX',postalCode:'old pin',countryGeoId:'IND']).update();ec.transaction.commit(tx)}
    catch(Throwable error){ec.transaction.rollback(tx,'Legacy fixture seed failed',error);throw error}
    ['update','store'].each { verb ->
        call(verb,[facilityId:legacy,facilityName:prefix+'LEGACY_RENAMED',facilityGstin:'123',gstStateCode:'XX',postalCode:'old pin',countryGeoId:'IND'])
        check(!ec.message.hasError() && find(legacy).facilityGstin=='123' && find(legacy).postalCode=='old pin',verb+' full-form unrelated edit preserves invalid legacy fields')
    }
    call('update',[facilityId:legacy,gstStateCode:'33'])
    check(!ec.message.hasError() && find(legacy).gstStateCode=='33','correcting state does not force replacement of an unchanged legacy GSTIN')
    reject('update',[facilityId:legacy,facilityGstin:'456'],'facilityGstin')
    reject('update',[facilityId:legacy,postalCode:'123'],'postalCode')
    check(find(legacy).facilityGstin=='123' && find(legacy).postalCode=='old pin','rejections preserve original legacy values')
    ['97','99','29'].each { state ->
        def id=create('STATE_'+state,[facilityGstin:gstin(state).toLowerCase(),gstStateCode:'',countryGeoId:'IND',postalCode:'638001'])
        check(find(id).gstStateCode==state && find(id).facilityGstin==gstin(state),'GSTIN normalizes and supplies blank state '+state)
        reject('update',[facilityId:id,gstStateCode:'27'],'facilityGstin')
        check(find(id).gstStateCode==state,'mismatch rejection retains saved state '+state)
    }
    reject('create',[ownerPartyId:org,facilityName:prefix+'REJECTED',facilityGstin:'123'],'facilityGstin')
    reject('create',[ownerPartyId:org,facilityName:prefix+'REJECTED',gstStateCode:'98'],'gstStateCode')
    ['123','012345','12A456','1234567'].each { pin ->
        reject('create',[ownerPartyId:org,facilityName:prefix+'REJECTED',countryGeoId:'IND',postalCode:pin],'postalCode')
    }
    def free=create('UNSPECIFIED',[postalCode:'free text'])
    check(find(free).postalCode=='free text' && !find(free).countryGeoId,'unspecified-country writer keeps its postal format')
    call('store',[facilityId:free,postalCode:'other text'])
    check(!ec.message.hasError() && find(free).postalCode=='other text','country-less store writer remains compatible')
    def international=create('INTERNATIONAL',[countryGeoId:'GBR',postalCode:'SW1A 1AA'])
    reject('update',[facilityId:international,countryGeoId:'IND'],'postalCode')
    check(find(international).countryGeoId=='GBR' && find(international).postalCode=='SW1A 1AA','country switch rejection preserves international address')
    def onboarding=create('ONBOARDING',[:])
    call('update',[facilityId:onboarding,facilityName:prefix+'ONBOARDING_RENAMED'])
    check(!ec.message.hasError(),'onboarding/store name-only CRUD remains compatible')
    check(ec.entity.find('mantle.facility.Facility').condition('facilityName',prefix+'REJECTED').disableAuthz().count()==0,'rejected creates add no rows')
} finally {
    ec.message.clearErrors()
    boolean disabled=ec.artifactExecution.disableAuthz(), tx=ec.transaction.begin(null)
    try {
        ids.each { id ->def row=find(id);assert row.ownerPartyId==org && row.facilityName.startsWith(prefix);row.delete()}
        ec.transaction.commit(tx)
        check(ec.entity.find('mantle.facility.Facility').condition('facilityName','like',prefix+'%').count()==0,'exact-ID cleanup leaves zero review facilities')
    } catch(Throwable error){ec.transaction.rollback(tx,'Review cleanup failed',error);throw error}
    finally {if(!disabled)ec.artifactExecution.enableAuthz()}
}
