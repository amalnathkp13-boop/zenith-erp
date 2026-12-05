import org.moqui.Moqui
import org.moqui.impl.context.ExecutionContextFactoryImpl
assert System.getProperty('crm.qa.disposable')=='true'
System.setProperty('moqui.runtime',new File('runtime').absolutePath);System.setProperty('moqui.conf','conf/MoquiDevConf.xml')
def ecf=new ExecutionContextFactoryImpl();Moqui.dynamicInit(ecf);def ec=ecf.executionContext
def org='QA_CONTACTS_WORKSPACE',prior,began
try {
 assert ec.user.loginUser('john.doe',System.getenv('CRM_QA_PASSWORD'))
 ec.artifactExecution.disableAuthz();prior=ec.user.getPreference('ACTIVE_ORGANIZATION')
 began=ec.transaction.begin(null)
 ec.entity.makeValue('mantle.party.Party').setAll([partyId:org,partyTypeEnumId:'PtyOrganization']).create()
 ec.user.setPreference('ACTIVE_ORGANIZATION',org)
 def call={verb,values -> ec.message.clearAll();ec.service.sync().name('zenith.crm.ContactWorkspaceServices.'+verb).parameters(values).call()}
 def company=call('save#WorkspaceContact',[partyTypeEnumId:'PtyOrganization',organizationName:'QA Contacts Company',emailAddress:'qa-company@example.invalid',contactKind:'Prospect'])
 assert !ec.message.hasError():ec.message.errorsString
 assert company.savedPartyId
 def person=call('save#WorkspaceContact',[partyTypeEnumId:'PtyPerson',firstName:'QA Person',emailAddress:'qa-person@example.invalid',contactKind:'Partner',companyPartyId:company.savedPartyId])
 assert !ec.message.hasError():ec.message.errorsString
 def id=person.savedPartyId
 assert ec.entity.find('zenith.erp.crm.ContactWorkspaceProfile').condition('partyId',id).one().companyPartyId==company.savedPartyId
 def edit=call('save#WorkspaceContact',[partyId:id,firstName:'QA Updated',emailAddress:'qa-person@example.invalid',contactKind:'Partner',companyPartyId:company.savedPartyId])
 assert !ec.message.hasError():ec.message.errorsString;assert edit.savedPartyId==id
 assert ec.entity.find('mantle.party.Person').condition('partyId',id).one().firstName=='QA Updated'
 def before=ec.entity.find('mantle.party.Party').condition('ownerPartyId',org).count()
 call('save#WorkspaceContact',[partyTypeEnumId:'PtyPerson',firstName:'QA Duplicate',emailAddress:'QA-PERSON@EXAMPLE.INVALID',contactKind:'Partner'])
 assert ec.message.hasError();ec.message.clearAll()
 assert ec.entity.find('mantle.party.Party').condition('ownerPartyId',org).count()==before
 call('save#WorkspaceContact',[partyId:'ORG_ZIZI',firstName:'Must not change',contactKind:'Partner']);assert ec.message.hasError();ec.message.clearAll()
 def csv='name,email,type,recordtype\n"QA, CSV",qa-csv@example.invalid,Prospect,Person\nRepeat,qa-person@example.invalid,Customer,Person\nBad,not-an-email,Partner,Person\n'
 def preview=call('preview#ContactCsv',[csvContent:csv]);assert !ec.message.hasError():ec.message.errorsString
 assert preview.csvPreview.ready==1 && preview.csvPreview.skipped==1 && preview.csvPreview.failed==1
 assert ec.entity.find('mantle.party.Party').condition('ownerPartyId',org).count()==before
 def imported=call('import#ContactCsv',[csvContent:csv]);assert !ec.message.hasError():ec.message.errorsString
 assert imported.csvPreview.imported==1 && imported.csvPreview.skipped==1 && imported.csvPreview.failed==1
 assert ec.entity.find('mantle.party.Party').condition('ownerPartyId',org).count()==before+1
 println 'PASS contacts workspace: create, company link, stable edit, normalized duplicates, foreign identity guard, quoted CSV, preview no-op and import counts'
} finally {
 ec.message.clearAll()
 if(began!=null)ec.transaction.rollback(began,'Disposable contact workspace fixture rollback',null)
 if(prior)ec.user.setPreference('ACTIVE_ORGANIZATION',prior)
 assert ec.entity.find('mantle.party.Party').condition('partyId',org).count()==0
 ecf.destroy()
}

System.exit(0)
