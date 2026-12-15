// Only ephemeral loopback QA; this script creates no invoices, payments, stock or legal identifiers.
import org.moqui.Moqui
assert System.getProperty('quick.actions.qa.disposable') == 'true'
assert new File(System.getProperty('moqui.runtime'),System.getProperty('moqui.conf')).text.contains('jdbc:h2:mem:quick-actions-qa;')
assert System.getenv('QUICK_QA_PASSWORD')
def ec=Moqui.getExecutionContext()
try {
 ec.artifactExecution.disableAuthz()
 ec.entity.makeDataLoader().dataTypes(['seed','seed-initial'] as Set).load()
 def began=ec.transaction.begin(120)
 def create={name,fields -> ec.entity.makeValue(name).setAll(fields).store()}
 ['A','B'].each { suffix ->
  create('mantle.party.Party',[partyId:'QUICK_QA_'+suffix,partyTypeEnumId:'PtyOrganization'])
  create('mantle.party.Organization',[partyId:'QUICK_QA_'+suffix,organizationName:'Sample Shortcuts Company '+suffix])
  create('mantle.party.PartyRole',[partyId:'QUICK_QA_'+suffix,roleTypeId:'OrgInternal'])
 }
 def auth=[currentPassword:Moqui.getExecutionContextFactory().getSimpleHash(System.getenv('QUICK_QA_PASSWORD'),'quick-qa-only'),passwordSalt:'quick-qa-only',passwordHashType:Moqui.getExecutionContextFactory().getPasswordHashType(),passwordBase64:'N']
 ['USER','OTHER'].each { suffix ->
  def id='QUICK_QA_'+suffix
  create('mantle.party.Party',[partyId:id,partyTypeEnumId:'PtyPerson'])
  create('mantle.party.Person',[partyId:id,firstName:'Shortcuts',lastName:'Preview '+suffix])
  create('moqui.security.UserAccount',[userId:id,username:'shortcuts.preview.'+suffix.toLowerCase(),partyId:id,timeZone:'Asia/Kolkata',userFullName:'Shortcuts Preview '+suffix,disabled:'N',requirePasswordChange:'N']+auth)
  ['ZENITH_ADMIN','ZENITH_ALL'].each {create('moqui.security.UserGroupMember',[userId:id,userGroupId:it,fromDate:java.sql.Timestamp.valueOf('2024-01-01 00:00:00')])}
  ['ACTIVE_ORGANIZATION':'QUICK_QA_A','UI_THEME':'zenith','DEFAULT_DASHBOARD':'home'].each{k,v->create('moqui.security.UserPreference',[userId:id,preferenceKey:k,preferenceValue:v])}
  ['A','B'].each { org -> create('mantle.party.PartyRelationship',[partyRelationshipId:id+'_'+org,fromPartyId:id,toPartyId:'QUICK_QA_'+org,relationshipTypeEnumId:'PrtAgent',toRoleTypeId:'OrgInternal']) }
 }
 ec.transaction.commit(began)
 ec.user.logoutUser()
} finally { Moqui.destroyActiveExecutionContext() }
