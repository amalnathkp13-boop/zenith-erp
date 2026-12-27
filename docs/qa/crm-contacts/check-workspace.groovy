// Run only before HTTP starts on the disposable PostgreSQL CI database.
import org.moqui.Moqui
import org.moqui.impl.context.ExecutionContextFactoryImpl
import org.apache.commons.validator.routines.EmailValidator
import java.sql.DriverManager
assert System.getProperty('crm.qa.disposable')=='true'
System.setProperty('moqui.runtime',new File('runtime').absolutePath);System.setProperty('moqui.conf','conf/MoquiDevConf.xml')
def ecf=new ExecutionContextFactoryImpl();Moqui.dynamicInit(ecf);def ec=ecf.executionContext
def org='QA_CONTACTS_WORKSPACE',otherOrg='QA_CONTACTS_OTHER',prior,db
// A separate connection sees committed rows, rather than the import transaction's cache.
def scalar={sql,values=[] ->
 def statement=db.prepareStatement(sql)
 try {values.eachWithIndex {value,i -> statement.setString(i+1,value)};def rs=statement.executeQuery();try{assert rs.next();rs.getLong(1)}finally{rs.close()}}
 finally{statement.close()}
}
def ddl={sql -> def statement=db.createStatement();try{statement.execute(sql)}finally{statement.close()}}
def call={verb,values -> ec.message.clearAll();ec.service.sync().name('zenith.crm.ContactWorkspaceServices.'+verb).parameters(values).requireNewTransaction(true).call()}
def owned={tenant -> scalar('SELECT COUNT(*) FROM party WHERE owner_party_id = ?',[tenant])}
try {
 assert ec.user.loginUser('john.doe',System.getenv('CRM_QA_PASSWORD'))
 ec.artifactExecution.disableAuthz();prior=ec.user.getPreference('ACTIVE_ORGANIZATION')
 assert System.getenv('entity_ds_db_conf')=='postgres'
 Class.forName('org.postgresql.Driver')
 db=DriverManager.getConnection('jdbc:postgresql://'+System.getenv('entity_ds_host')+':'+System.getenv('entity_ds_port')+'/'+System.getenv('entity_ds_database'),System.getenv('entity_ds_user'),System.getenv('entity_ds_password'))
 [org,otherOrg].each {tenant ->
  assert ec.entity.find('mantle.party.Party').condition('partyId',tenant).count()==0
  ec.service.sync().name('create#mantle.party.Party').parameters([partyId:tenant,partyTypeEnumId:'PtyOrganization']).call();assert !ec.message.hasError():ec.message.errorsString
 }
 ec.user.setPreference('ACTIVE_ORGANIZATION',otherOrg)
 def foreign=call('save#WorkspaceContact',[partyTypeEnumId:'PtyOrganization',organizationName:'QA Foreign Company',emailAddress:'qa-foreign@example.com',contactKind:'Prospect'])
 assert !ec.message.hasError():ec.message.errorsString
 assert foreign.savedPartyId && owned(otherOrg)==1
 ec.user.setPreference('ACTIVE_ORGANIZATION',org)
 def company=call('save#WorkspaceContact',[partyTypeEnumId:'PtyOrganization',organizationName:'QA Contacts Company',emailAddress:'qa-company@example.com',contactKind:'Prospect'])
 assert !ec.message.hasError():ec.message.errorsString;assert company.savedPartyId
 def person=call('save#WorkspaceContact',[partyTypeEnumId:'PtyPerson',firstName:'QA Person',emailAddress:'qa-person@example.com',contactKind:'Partner',companyPartyId:company.savedPartyId])
 assert !ec.message.hasError():ec.message.errorsString
 def id=person.savedPartyId
 assert ec.entity.find('zenith.erp.crm.ContactWorkspaceProfile').condition('partyId',id).one().companyPartyId==company.savedPartyId
 def edit=call('save#WorkspaceContact',[partyId:id,firstName:'QA Updated',emailAddress:'qa-person@example.com',contactKind:'Partner',companyPartyId:company.savedPartyId])
 assert !ec.message.hasError():ec.message.errorsString;assert edit.savedPartyId==id
 assert scalar('SELECT COUNT(*) FROM person WHERE party_id = ? AND first_name = ?',[id,'QA Updated'])==1
 // An unchanged save keeps one email row, and a retired email never adds a directory row.
 def emailRows={ scalar("SELECT COUNT(*) FROM party_contact_mech WHERE party_id = ? AND contact_mech_purpose_id = 'EmailPrimary'",[id]) }
 def listed={ ec.entity.find('zenith.erp.contacts.ContactListView').condition('partyId',id).useCache(false).list() }
 assert emailRows()==1 && listed().size()==1
 call('save#WorkspaceContact',[partyId:id,firstName:'QA Updated',emailAddress:'qa-person-new@example.com',contactKind:'Customer',companyPartyId:company.savedPartyId])
 assert !ec.message.hasError():ec.message.errorsString;assert emailRows()==2 && listed()*.emailAddress==['qa-person-new@example.com']
 assert scalar("SELECT COUNT(*) FROM party_role WHERE party_id = ? AND role_type_id = 'Customer'",[id])==1
 call('save#WorkspaceContact',[partyId:id,firstName:'QA Updated',emailAddress:'qa-person@example.com',contactKind:'Partner',companyPartyId:company.savedPartyId])
 assert !ec.message.hasError():ec.message.errorsString;assert listed()*.emailAddress==['qa-person@example.com']
 def before=owned(org)
 call('save#WorkspaceContact',[partyTypeEnumId:'PtyPerson',firstName:'QA Duplicate',emailAddress:'QA-PERSON@EXAMPLE.COM',contactKind:'Partner'])
 assert ec.message.hasError();ec.message.clearErrors();assert owned(org)==before
 assert ec.service.sync().name('zenith.crm.CrmServices.assert#CrmWrite').call().activeOrg==org
 assert ec.entity.find('mantle.party.Party').condition('partyId',foreign.savedPartyId).one().ownerPartyId==otherOrg
 call('save#WorkspaceContact',[partyId:foreign.savedPartyId,organizationName:'Must not change',contactKind:'Partner'])
 assert ec.message.hasError();ec.message.clearErrors();assert owned(otherOrg)==1
 call('save#WorkspaceContact',[partyTypeEnumId:'PtyPerson',firstName:'QA Invalid Link',companyPartyId:foreign.savedPartyId])
 assert ec.message.hasError();ec.message.clearErrors();assert owned(org)==before
 // .invalid is an intentional rejected case: preview, editor and Mantle must agree.
 ['qa-rejected@example.invalid','not-an-email','a..b@example.com'].each {email ->
  assert !EmailValidator.getInstance().isValid(email)
  call('save#WorkspaceContact',[partyTypeEnumId:'PtyPerson',firstName:'QA Invalid Email',emailAddress:email])
  assert ec.message.hasError();ec.message.clearErrors();assert owned(org)==before
 }
 def csv='name,email,type,recordtype,company\n"QA, CSV",qa-csv@example.com,Prospect,Person,\nRepeat,qa-person@example.com,Customer,Person,\nBad,not-an-email,Partner,Person,\nInvalid TLD,qa-rejected@example.invalid,Partner,Person,\nForeign company,qa-unlinked@example.com,Partner,Person,QA Foreign Company\n'
 def preview=call('preview#ContactCsv',[csvContent:csv]);assert !ec.message.hasError():ec.message.errorsString
 assert preview.csvPreview.ready==1 && preview.csvPreview.skipped==1 && preview.csvPreview.failed==3
 assert owned(org)==before
 def imported=call('import#ContactCsv',[csvContent:csv]);assert !ec.message.hasError():ec.message.errorsString
 assert imported.csvPreview.imported==1 && imported.csvPreview.skipped==1 && imported.csvPreview.failed==3
 assert owned(org)==before+1
 println 'PASS contact editor identity/link/duplicate/org guards and shared email validation; quoted CSV preview is read-only'
 // Fail after Party, Person and email methods have been written. This tests a real row
 // rollback, not just preview validation. Existing Partner profiles are left untouched.
 ddl("ALTER TABLE contact_workspace_profile ADD CONSTRAINT qa_contact_csv_late_failure CHECK (organization_party_id <> 'QA_CONTACTS_WORKSPACE' OR contact_kind <> 'Partner') NOT VALID")
 def mixed='name,email,type,recordtype\nBefore failure,qa-before@example.com,Prospect,Person\nLate failure,qa-late@example.com,Partner,Person\nAfter failure,qa-after@example.com,Prospect,Person\nOther org email,qa-foreign@example.com,Prospect,Person\nInvalid TLD,qa-mixed@example.invalid,Prospect,Person\n'
 def planned=call('preview#ContactCsv',[csvContent:mixed]);assert !ec.message.hasError():ec.message.errorsString
 assert planned.csvPreview.ready==4 && planned.csvPreview.failed==1
 assert owned(org)==before+1
 def batch=call('import#ContactCsv',[csvContent:mixed]);assert !ec.message.hasError():ec.message.errorsString
 assert batch.csvPreview.imported==3 && batch.csvPreview.failed==2 && batch.csvPreview.ready==0
 assert batch.csvPreview.rows*.state==['Imported','Failed','Imported','Imported','Failed']
 assert batch.csvPreview.rows[1].message
 assert owned(org)==before+4 && owned(otherOrg)==1
 assert scalar('SELECT COUNT(*) FROM person s JOIN party p ON p.party_id = s.party_id WHERE p.owner_party_id = ? AND s.first_name IN (\'Before failure\',\'After failure\',\'Other org email\')',[org])==3
 assert scalar('SELECT COUNT(*) FROM person s JOIN party p ON p.party_id = s.party_id WHERE p.owner_party_id = ? AND s.first_name = ?',[org,'Late failure'])==0
 assert scalar('SELECT COUNT(*) FROM contact_mech WHERE info_string = ?',['qa-late@example.com'])==0
 // Failed row retries safely while previously committed identities are skipped.
 def retry=call('import#ContactCsv',[csvContent:mixed]);assert !ec.message.hasError():ec.message.errorsString
 assert retry.csvPreview.imported==0 && retry.csvPreview.skipped==3 && retry.csvPreview.failed==2
 assert owned(org)==before+4 && owned(otherOrg)==1
 ddl('ALTER TABLE contact_workspace_profile DROP CONSTRAINT qa_contact_csv_late_failure')
 def corrected=call('import#ContactCsv',[csvContent:mixed]);assert !ec.message.hasError():ec.message.errorsString
 assert corrected.csvPreview.imported==1 && corrected.csvPreview.skipped==3 && corrected.csvPreview.failed==1
 assert owned(org)==before+5 && owned(otherOrg)==1
 assert scalar('SELECT COUNT(*) FROM contact_mech WHERE info_string = ?',['qa-late@example.com'])==1
 println 'PASS durable rows before/after late DB failure; failed row has no partial identity/methods; safe retry and corrected retry; tenant isolation'

 def companyCsv = '''name,recordtype,company
QA Child Of Known Company,Company,QA Contacts Company
QA Child Of Unknown Company,Company,QA Missing Company
QA Independent Company,Company,
QA Linked Person,Person,QA Contacts Company
'''
 def beforeCompanyCsv = owned(org)
 def companyPreview = call('preview#ContactCsv', [csvContent:companyCsv]).csvPreview
 assert !ec.message.hasError():ec.message.errorsString
 assert companyPreview.rows*.state == ['Failed','Failed','Ready','Ready']
 assert companyPreview.rows.take(2).every { it.message.contains('Only a person') }
 assert owned(org) == beforeCompanyCsv
 def companyImport = call('import#ContactCsv', [csvContent:companyCsv]).csvPreview
 assert !ec.message.hasError():ec.message.errorsString
 assert companyImport.rows*.state == ['Failed','Failed','Imported','Imported']
 assert owned(org) == beforeCompanyCsv + 2
 assert scalar('SELECT COUNT(*) FROM person s JOIN contact_workspace_profile p ON p.party_id = s.party_id WHERE p.organization_party_id = ? AND s.first_name = ? AND p.company_party_id = ?', [org,'QA Linked Person',company.savedPartyId]) == 1
 println 'PASS CSV company links are accepted only on people in both preview and import'

 def made={String entity,Map values -> ec.service.sync().name('create#'+entity).parameters(values).requireNewTransaction(true).call();assert !ec.message.hasError():ec.message.errorsString}
 def mergeIds=['Kept','Duplicate'].collect {name -> def saved=call('save#WorkspaceContact',[partyTypeEnumId:'PtyOrganization',organizationName:'QA Merge '+name,contactKind:'Customer']);assert !ec.message.hasError():ec.message.errorsString;saved.savedPartyId}
 def (kept,duplicate)=mergeIds
 def segments=['QA_MERGE_BOTH','QA_MERGE_ONE']
 try {
  segments.each {made('zenith.erp.crm.CustomerSegment',[segmentId:it,organizationPartyId:org,segmentName:it,isAutoEvaluate:'N'])}
  made('zenith.erp.crm.SegmentMember',[segmentId:segments[0],partyId:kept,addedMethod:'Manual'])
  segments.each {made('zenith.erp.crm.SegmentMember',[segmentId:it,partyId:duplicate,addedMethod:'Auto'])}
  made('zenith.erp.crm.CrmActivity',[activityId:'QA_MERGE_CALL',organizationPartyId:org,activityType:'Call',subject:'QA merge call',contactPartyId:duplicate])
  ec.service.sync().name('zenith.contacts.ContactServices.merge#Contacts').parameters([survivingPartyId:kept,mergedPartyId:duplicate]).requireNewTransaction(true).call()
  assert !ec.message.hasError():ec.message.errorsString
  def members=ec.entity.find('zenith.erp.crm.SegmentMember').condition('segmentId','in',segments).orderBy('segmentId').useCache(false).list()
  assert members.collect {[it.segmentId,it.partyId,it.addedMethod]}==[[segments[0],kept,'Manual'],[segments[1],kept,'Auto']]
  assert ec.entity.find('zenith.erp.crm.CustomerSegment').condition('segmentId','in',segments).useCache(false).list()*.memberCount.every {it==1}
  assert ec.entity.find('zenith.erp.crm.CrmActivity').condition('activityId','QA_MERGE_CALL').one().contactPartyId==kept
  println 'PASS contact merge moves activities and leaves one segment member row'
 } finally {
  ec.message.clearAll()
  def begun=ec.transaction.begin(null)
  try {
   ec.entity.find('zenith.erp.crm.CrmActivity').condition('activityId','QA_MERGE_CALL').deleteAll()
   ec.entity.find('zenith.erp.crm.SegmentMember').condition('segmentId','in',segments).deleteAll()
   ec.entity.find('zenith.erp.crm.CustomerSegment').condition('segmentId','in',segments).deleteAll()
   ec.entity.find('zenith.erp.contacts.PartyMergeHistory').condition('survivingPartyId',kept).deleteAll()
   ec.transaction.commit(begun)
  }catch(Throwable error){ec.transaction.rollback(begun,'Merge fixture cleanup failed',error);throw error}
 }
} finally {
 ec.message.clearAll()
 if(db)ddl('ALTER TABLE IF EXISTS contact_workspace_profile DROP CONSTRAINT IF EXISTS qa_contact_csv_late_failure')
 if(prior)ec.user.setPreference('ACTIVE_ORGANIZATION',prior)
 def began=ec.transaction.begin(null)
 try {
  [org,otherOrg].each {tenant ->
   def ids=ec.entity.find('mantle.party.Party').condition('ownerPartyId',tenant).list()*.partyId
   ids.each {partyId ->
    ec.entity.find('zenith.erp.crm.CrmAuditEvent').condition([organizationPartyId:tenant,recordType:'Contact',recordId:partyId]).list().each {it.delete()}
    ec.entity.find('zenith.erp.crm.ContactWorkspaceProfile').condition('partyId',partyId).list().each {it.delete()}
    def methods=ec.entity.find('mantle.party.contact.PartyContactMech').condition('partyId',partyId).list()
    def methodIds=methods*.contactMechId.unique();methods.each {it.delete()}
    methodIds.each {methodId ->
     ec.entity.find('mantle.party.contact.TelecomNumber').condition('contactMechId',methodId).one()?.delete()
     ec.entity.find('mantle.party.contact.ContactMech').condition('contactMechId',methodId).one()?.delete()
    }
    ['mantle.party.PartyRole','mantle.party.Person','mantle.party.Organization'].each {entity -> ec.entity.find(entity).condition('partyId',partyId).list().each {it.delete()}}
    ec.entity.find('mantle.party.Party').condition('partyId',partyId).one()?.delete()
   }
   ec.entity.find('mantle.party.Party').condition('partyId',tenant).one()?.delete()
  }
  ec.transaction.commit(began)
 }catch(Throwable error){ec.transaction.rollback(began,'Exact contact fixture cleanup failed',error);throw error}
 [org,otherOrg].each {tenant -> assert ec.entity.find('mantle.party.Party').condition('partyId',tenant).count()==0;assert ec.entity.find('mantle.party.Party').condition('ownerPartyId',tenant).count()==0}
 // destroy() snapshots artifact statistics before stopping workers; finish queued work first.
 assert ecf.waitWorkerPoolEmpty(300):'Contact QA background work did not finish within 30 seconds.'
 // Moqui fills this HashMap from several threads without a lock, so destroy() can crash on it (#667). Its hit counts are disposable here.
 db?.close();ecf.@artifactStatsInfoByType.clear();ecf.destroy()
}
System.exit(0)
