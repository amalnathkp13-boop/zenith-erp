import org.moqui.entity.EntityCondition as EC
import org.apache.commons.validator.routines.EmailValidator
def access=ec.service.sync().name('zenith.crm.CrmServices.assert#CrmWrite').call()
if(!access.allowed) {ec.message.addError('CRM write access and an active organization are required.');return}
def org=access.activeOrg
ec.entity.find('mantle.party.Party').condition('partyId',org).forUpdate(true).one()
def input=ec.context
def existing=input.partyId ? ec.entity.find('mantle.party.Party').condition('partyId',input.partyId).condition('ownerPartyId',org).forUpdate(true).one() : null
if(input.partyId && (!existing || existing.ownerPartyId!=org)) {ec.message.addError('Contact not found in your organization.');return}
def type=existing?.partyTypeEnumId ?: input.partyTypeEnumId
def first=(input.firstName ?: '').toString().trim(),last=(input.lastName ?: '').toString().trim(),company=(input.organizationName ?: '').toString().trim()
def email=(input.emailAddress ?: '').toString().trim().toLowerCase(Locale.ROOT)
def phone=(input.contactNumber ?: '').toString().replaceAll(/[\s\-().]/,'')
def kind=(input.contactKind ?: 'Unclassified').toString()
if(!(type in ['PtyPerson','PtyOrganization']) || (type=='PtyPerson' ? !(first || last) : !company)) ec.message.addError('Choose Person or Company and enter a name.')
if(first.length()>60 || last.length()>60 || company.length()>120) ec.message.addError('Names exceed the supported length.')
if(email && !EmailValidator.getInstance().isValid(email)) ec.message.addError('Enter a valid email address.')
if(phone && !(phone ==~ /\+?[0-9]{6,15}/)) ec.message.addError('Enter a phone number with 6 to 15 digits.')
if(!(kind in ['Customer','Prospect','Partner','Unclassified'])) ec.message.addError('Choose a valid contact type.')
def linkedCompany=input.companyPartyId ? ec.entity.find('mantle.party.Party').condition('partyId',input.companyPartyId).condition('ownerPartyId',org).condition('partyTypeEnumId','PtyOrganization').one() : null
if(input.companyPartyId && (!linkedCompany || linkedCompany.ownerPartyId!=org || linkedCompany.partyTypeEnumId!='PtyOrganization' || type!='PtyPerson')) ec.message.addError('Choose a company in your organization for this person.')
if(ec.message.hasError()) return
// Inspect current methods only, and resolve their tenant before considering them duplicates.
for(spec in [[entity:'mantle.party.contact.PartyContactMechInfo',purpose:'EmailPrimary',field:'infoString',value:email],[entity:'mantle.party.contact.PartyContactMechTelecomNumber',purpose:'PhonePrimary',field:'contactNumber',value:phone]]) {
 if(!spec.value) continue
 def q=ec.entity.find(spec.entity).condition('contactMechPurposeId',spec.purpose).conditionDate('fromDate','thruDate',ec.user.nowTimestamp)
 if(spec.field=='infoString') q.condition(ec.entity.conditionFactory.makeCondition(spec.field,EC.EQUALS,spec.value).ignoreCase())
 else q.condition(spec.field,spec.value)
 def duplicate=q.list().any { row -> row.partyId!=input.partyId && ec.entity.find('mantle.party.Party').condition('partyId',row.partyId).condition('ownerPartyId',org).one()?.ownerPartyId==org }
 if(duplicate)ec.message.addError('A contact with that '+(spec.field=='infoString' ? 'email' : 'phone')+' already exists. Open the existing contact instead.')
}
if(ec.message.hasError())return
if(existing) {
 // Update the existing identity. Links and financial data are not recreated, and no role is removed.
 ec.service.sync().name('update#mantle.party.'+(type=='PtyPerson' ? 'Person' : 'Organization')).parameters([partyId:existing.partyId]+(type=='PtyPerson' ? [firstName:first,lastName:last] : [organizationName:company])).call()
 savedPartyId=existing.partyId
 // Sales pickers and segments list parties by role, so a contact marked Customer needs that role.
 if(kind=='Customer')ec.service.sync().name('mantle.party.PartyServices.ensure#PartyRole').parameters([partyId:savedPartyId,roleTypeId:'Customer']).call()
} else {
 def params=type=='PtyPerson' ? [firstName:first ?: '-',lastName:last ?: '-'] : [organizationName:company]
 params.ownerPartyId=org
 if(kind=='Customer')params.roleTypeId='Customer'
 def made=ec.service.sync().name('mantle.party.PartyServices.create#'+(type=='PtyPerson' ? 'Person' : 'Organization')).parameters(params).call()
 savedPartyId=made.partyId
 if(type=='PtyPerson' && savedPartyId && (!first || !last))ec.service.sync().name('update#mantle.party.Person').parameters([partyId:savedPartyId,firstName:first,lastName:last]).call()
}
if(ec.message.hasError() || !savedPartyId)return
// Retire changed primary methods rather than erasing their history. An unchanged value keeps its row.
for(spec in [[purpose:'EmailPrimary',value:email,service:'EmailAddress',key:'emailAddress',entity:'mantle.party.contact.ContactMech',field:'infoString'],[purpose:'PhonePrimary',value:phone,service:'TelecomNumber',key:'contactNumber',entity:'mantle.party.contact.TelecomNumber',field:'contactNumber']]) {
 def current=ec.entity.find('mantle.party.contact.PartyContactMech').condition('partyId',savedPartyId).condition('contactMechPurposeId',spec.purpose).conditionDate('fromDate','thruDate',ec.user.nowTimestamp).list()
 if(spec.value && current.size()==1) {
  def saved=ec.entity.find(spec.entity).condition('contactMechId',current[0].contactMechId).one()?.get(spec.field)?.toString() ?: ''
  if((spec.field=='infoString' ? saved.trim().toLowerCase(Locale.ROOT) : saved.replaceAll(/[\s\-().]/,''))==spec.value) continue
 }
 current.each { row -> ec.service.sync().name('update#mantle.party.contact.PartyContactMech').parameters(row.getPrimaryKeys()+[thruDate:ec.user.nowTimestamp]).call() }
 if(spec.value)ec.service.sync().name('mantle.party.ContactServices.create#'+spec.service).parameters([partyId:savedPartyId,contactMechPurposeId:spec.purpose]+[(spec.key):spec.value]).call()
}
ec.service.sync().name('store#zenith.erp.crm.ContactWorkspaceProfile').parameters([partyId:savedPartyId,organizationPartyId:org,contactKind:kind,companyPartyId:linkedCompany?.partyId]).call()
ec.service.sync().name('create#zenith.erp.crm.CrmAuditEvent').parameters([organizationPartyId:org,recordType:'Contact',recordId:savedPartyId,action:existing ? 'Updated' : 'Created',newValue:kind,note:'CRM contact identity saved',actorUserId:ec.user.userId,eventDate:ec.user.nowTimestamp]).call()
