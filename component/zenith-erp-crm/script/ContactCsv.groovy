import groovy.json.JsonSlurper
import org.apache.commons.validator.routines.EmailValidator
import org.moqui.entity.EntityCondition as EC

def access=ec.service.sync().name('zenith.crm.CrmServices.assert#CrmWrite').call()
if(!access.allowed){ec.message.addError('CRM write access is required.');return}
def text=(csvContent ?: '').toString().replaceFirst(/^\uFEFF/,'')
if(text.length()>100000){ec.message.addError('Import at most 100 KB and 100 rows at a time.');return}
// RFC-style quoted cells: commas, embedded line breaks and escaped quotes are preserved.
def rows=[],row=[],cell=new StringBuilder();boolean quoted=false
for(int i=0;i<text.length();i++){
 char c=text.charAt(i)
 if(c=='"'){
  if(quoted && i+1<text.length() && text.charAt(i+1)=='"'){cell.append('"');i++}
  else if(quoted || cell.length()==0)quoted=!quoted
  else {ec.message.addError('Unexpected quote in CSV cell.');return}
 } else if(!quoted && (c==',' || c=='\n' || c=='\r')){
  row<<cell.toString();cell.setLength(0)
  if(c!=','){if(row.any {it.trim()})rows<<row;row=[];if(c=='\r' && i+1<text.length() && text.charAt(i+1)=='\n')i++}
 }else cell.append(c)
}
if(quoted){ec.message.addError('CSV contains an unclosed quoted cell.');return}
row<<cell.toString();if(row.any {it.trim()})rows<<row
if(rows.size()<2 || rows.size()>101){ec.message.addError('CSV needs a header and 1–100 data rows.');return}
def headers=rows.remove(0).collect {it.trim().toLowerCase(Locale.ROOT)}
def mapping=[name:'name',company:'company',email:'email',phone:'phone',recordType:'recordtype',kind:'type']
try{if(csvMapping){def parsed=new JsonSlurper().parseText(csvMapping.toString());if(!(parsed instanceof Map))throw new IllegalArgumentException();mapping.keySet().each {if(parsed[it])mapping[it]=parsed[it].toString().trim().toLowerCase(Locale.ROOT)}}}catch(Exception e){ec.message.addError('Column mapping must be a JSON object of field names to CSV headers.');return}
if(!headers.contains(mapping.name)){ec.message.addError('Map the name column to an existing CSV header.');return}
def org=access.activeOrg
// Preview is read-only. Each save locks this organization in its own transaction.
// Holding the organization lock here would block the independent row transactions.
def parties=ec.entity.find('mantle.party.PartyDetail').condition('ownerPartyId',org).list()
def ids=parties*.partyId
Set emails=[],phones=[]
if(ids){
 emails.addAll(ec.entity.find('mantle.party.contact.PartyContactMechInfo').condition('partyId','in',ids).condition('contactMechPurposeId','EmailPrimary').conditionDate('fromDate','thruDate',ec.user.nowTimestamp).list().collect {(it.infoString ?: '').trim().toLowerCase(Locale.ROOT)})
 phones.addAll(ec.entity.find('mantle.party.contact.PartyContactMechTelecomNumber').condition('partyId','in',ids).condition('contactMechPurposeId','PhonePrimary').conditionDate('fromDate','thruDate',ec.user.nowTimestamp).list().collect {(it.contactNumber ?: '').replaceAll(/[\s\-().]/,'')})
}
def plan=[]
rows.eachWithIndex { values,index ->
 def get={key -> def i=headers.indexOf(mapping[key]);i>=0 && i<values.size() ? values[i].trim() : ''}
 def name=get('name'),email=get('email').toLowerCase(Locale.ROOT),phone=get('phone').replaceAll(/[\s\-().]/,'')
 def type=get('recordType') ?: 'Person';def kind=get('kind') ?: 'Unclassified';def company=get('company')
 def errors=[]
 if(values.size()!=headers.size())errors<<'Column count differs from header'
 if(!name || name.length()>120)errors<<'Name is required and must fit 120 characters'
 if(!(type in ['Person','Company']))errors<<'Record type must be Person or Company'
 if(type=='Person' && name.length()>60)errors<<'Person name must fit 60 characters'
 if(!(kind in ['Customer','Prospect','Partner','Unclassified']))errors<<'Invalid contact type'
 if(email && !EmailValidator.getInstance().isValid(email))errors<<'Invalid email'
 if(phone && !(phone ==~ /\+?[0-9]{6,15}/))errors<<'Invalid phone'
 if(company && type=='Company')errors<<'Only a person can have a linked company'
 def companies=company && type=='Person' ? parties.findAll {it.partyTypeEnumId=='PtyOrganization' && it.organizationName?.equalsIgnoreCase(company)} : []
 if(company && type=='Person' && companies.size()!=1)errors<<'Company must match exactly one existing company'
 def duplicate=(email && emails.contains(email)) || (phone && phones.contains(phone))
 def state=errors ? 'Failed' : duplicate ? 'Skipped' : 'Ready'
 if(state=='Ready'){if(email)emails<<email;if(phone)phones<<phone}
 plan<<[row:index+2,name:name,state:state,message:errors ? errors.join('; ') : duplicate ? 'Existing or repeated email/phone' : 'Ready to import',
  data:[partyTypeEnumId:type=='Company' ? 'PtyOrganization' : 'PtyPerson',organizationName:type=='Company' ? name : '',firstName:type=='Person' ? name : '',lastName:'',emailAddress:email,contactNumber:phone,contactKind:kind,companyPartyId:companies ? companies[0].partyId : null]]
}
def imported=0
if(commitImport){
 for(item in plan.findAll {it.state=='Ready'}){
  // A rejected row must roll back its own identity/methods, without losing successful rows.
  def made=ec.service.sync().name('zenith.crm.ContactWorkspaceServices.save#WorkspaceContact')
   .parameters(item.data).requireNewTransaction(true).call()
  if(ec.message.hasError() || !made?.savedPartyId){
   item.state='Failed';item.message=ec.message.errorsString ?: 'Contact could not be saved'
   ec.message.clearErrors()
  }else{item.state='Imported';item.message='Imported';imported++}
 }
}
csvPreview=[rows:plan.collect {it.findAll {k,v -> k!='data'}},ready:plan.count {it.state=='Ready'},imported:imported,skipped:plan.count {it.state=='Skipped'},failed:plan.count {it.state=='Failed'},committed:commitImport]
