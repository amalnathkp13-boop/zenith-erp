import org.moqui.entity.EntityCondition as EC
import java.net.URLEncoder
// Resolve identity once per party; expired or multiple contact methods must never duplicate directory rows.
def org=crmOrganization.activeOrgId ?: '__NO_ORGANIZATION__'
def raw=ec.web.requestParameters
searchText=(raw.searchText ?: '').toString().trim().take(120)
contactTab=raw.contactTab in ['people','companies'] ? raw.contactTab : 'all'
contactKind=raw.contactKind in ['Customer','Prospect','Partner','Unclassified'] ? raw.contactKind : ''
contactSort=raw.contactSort=='recent' ? 'recent' : 'az'
def parties=ec.entity.find('mantle.party.PartyDetail').condition('ownerPartyId',org).condition('partyTypeEnumId','in',['PtyPerson','PtyOrganization']).list()
def partyRows=parties ? ec.entity.find('mantle.party.Party').condition('partyId','in',parties*.partyId).selectFields(['partyId','disabled','lastUpdatedStamp']).list() : []
// A merged duplicate is disabled, not deleted.
def hidden=partyRows.findAll {it.disabled=='Y'}*.partyId as Set
parties=parties.findAll {!hidden.contains(it.partyId)}
def partyIds=parties*.partyId
def partyDates=partyRows.collectEntries {[(it.partyId):it.lastUpdatedStamp]}
def profiles=ec.entity.find('zenith.erp.crm.ContactWorkspaceProfile').condition('organizationPartyId',org).list().collectEntries {[(it.partyId):it]}
def customers=partyIds ? ec.entity.find('mantle.party.PartyRole').condition('partyId','in',partyIds).condition('roleTypeId','Customer').list()*.partyId as Set : [] as Set
def methods={ entity,purpose,field -> partyIds ? ec.entity.find(entity).condition('partyId','in',partyIds).condition('contactMechPurposeId',purpose).conditionDate('fromDate','thruDate',ec.user.nowTimestamp).orderBy('fromDate,contactMechId').list().collectEntries {[(it.partyId):it.get(field)]} : [:] }
def emails=methods('mantle.party.contact.PartyContactMechInfo','EmailPrimary','infoString')
def phones=methods('mantle.party.contact.PartyContactMechTelecomNumber','PhonePrimary','contactNumber')
// The Quasar app loads this screen from an /apps URL, so the render mode decides.
def shell=(context.sri?.renderMode=='qvt' || ec.web.request.requestURI.startsWith('/qapps/')) ? '/qapps' : '/apps'
cwBase=shell+'/zenith/Crm/Contacts';cwRoot=shell+'/zenith/Crm/'
cwFilters=[searchText:searchText,contactTab:contactTab,contactKind:contactKind,contactSort:contactSort]
def href={ Map change -> cwBase+'?'+(cwFilters+change).findAll {k,v -> v!=null && v.toString()}.collect {k,v -> k+'='+URLEncoder.encode(v.toString(),'UTF-8')}.join('&') }
def names=parties.collectEntries {[(it.partyId):it.organizationName ?: [it.firstName,it.lastName].findAll().join(' ')]}
def all=parties.collect { p ->
 def profile=profiles[p.partyId];def name=names[p.partyId] ?: p.partyId
 [partyId:p.partyId,name:name,firstName:p.firstName ?: '',lastName:p.lastName ?: '',organizationName:p.organizationName ?: '',partyTypeEnumId:p.partyTypeEnumId,
  companyPartyId:profile?.companyPartyId ?: '',company:profile?.companyPartyId ? (names[profile.companyPartyId] ?: '') : '',
  kind:profile?.contactKind ?: (customers.contains(p.partyId) ? 'Customer' : 'Unclassified'),email:emails[p.partyId] ?: '',phone:phones[p.partyId] ?: '',
  initials:name.tokenize().take(2).collect {it.take(1)}.join('').toUpperCase(Locale.ROOT),changed:profile?.lastUpdatedStamp ?: partyDates[p.partyId],
  url:href([selectedContactId:p.partyId])]
}
cwCounts=[people:all.count {it.partyTypeEnumId=='PtyPerson'},companies:all.count {it.partyTypeEnumId=='PtyOrganization'},customers:all.count {it.kind=='Customer'},prospects:all.count {it.kind=='Prospect'}]
cwTotal=all.size()
def matches=all.findAll { row ->
 (contactTab=='all' || row.partyTypeEnumId==(contactTab=='people' ? 'PtyPerson' : 'PtyOrganization')) && (!contactKind || row.kind==contactKind) && searchText.toLowerCase(Locale.ROOT).tokenize().every { word -> [row.name,row.company,row.email,row.phone].any {it.toLowerCase(Locale.ROOT).contains(word)} }
}.sort {a,b -> contactSort=='recent' ? ((b.changed ?: new Date(0)) <=> (a.changed ?: new Date(0))) ?: (a.partyId <=> b.partyId) : (a.name.toLowerCase(Locale.ROOT) <=> b.name.toLowerCase(Locale.ROOT)) ?: (a.partyId <=> b.partyId)}
cwCount=matches.size();cwPage=raw.pageIndex?.toString()?.isInteger() ? Math.max(0,raw.pageIndex.toString().toInteger()) : 0
cwLast=Math.max(0,((cwCount+24)/25).intValue()-1);cwPage=Math.min(cwPage,cwLast)
cwRows=matches.drop(cwPage*25).take(25)
// Keep the current directory page when opening a profile and returning from it.
cwRows.each { row -> row.url=href([selectedContactId:row.partyId,pageIndex:cwPage]) }
cwPrevious=href([pageIndex:cwPage-1]);cwNext=href([pageIndex:cwPage+1]);cwClose=href([pageIndex:cwPage])
cwSelected=all.find {it.partyId==raw.selectedContactId}
cwSelectedPhoneTel=cwSelected ? crmTel.call(cwSelected.phone) : null
cwCompanies=all.findAll {it.partyTypeEnumId=='PtyOrganization'}.sort {it.name}
cwCanWrite=modCanWrite
cwError=((ec.web?.savedErrors ?: [])+(ec.web?.savedValidationErrors ?: [])).collect {it instanceof CharSequence ? it.toString() : (it.message ?: it.toString())}.join(' ')
// Related collections are only read when the user's assigned role includes their route.
def role=ec.service.sync().name('zenith.base.RoleAccessServices.get#AssignedRoleScope').call()
def mayRead={route -> !role.restricted || role.legacyModules?.contains('crm') || role.selections.crm?.contains(route)}
cwRelatedAllowed=[leads:mayRead('/Crm/Leads'),opportunities:mayRead('/Crm/Pipeline'),activities:mayRead('/Crm/Activities')]
cwRelated=[leads:[],opportunities:[],activities:[]]
if(cwSelected) {
 if(mayRead('/Crm/Leads'))cwRelated.leads=ec.entity.find('zenith.erp.crm.Lead').condition('organizationPartyId',org).condition('convertedPartyId',cwSelected.partyId).orderBy('-createdDate').list()
 if(mayRead('/Crm/Pipeline'))cwRelated.opportunities=ec.entity.find('mantle.sales.opportunity.SalesOpportunity').condition('organizationPartyId',org).condition('accountPartyId',cwSelected.partyId).list()
 if(mayRead('/Crm/Activities'))cwRelated.activities=ec.entity.find('zenith.erp.crm.CrmActivity').condition('organizationPartyId',org).condition('contactPartyId',cwSelected.partyId).orderBy('-activityDate').list()
}
cwCreate=raw.contactDrawer=='create';cwEdit=raw.contactDrawer=='edit' && cwSelected!=null
cwImport=raw.contactDrawer=='import' || context.csvPreview!=null

cwForm=cwEdit ? [partyTypeEnumId:cwSelected.partyTypeEnumId,firstName:cwSelected.firstName,lastName:cwSelected.lastName,organizationName:cwSelected.organizationName,emailAddress:cwSelected.email,contactNumber:cwSelected.phone,contactKind:cwSelected.kind,companyPartyId:cwSelected.companyPartyId] : [:]
cwMappingDefault='{"name":"name","company":"company","email":"email","phone":"phone","recordType":"recordtype","kind":"type"}'
crmExportFilters.putAll(cwFilters)
contacts=(context.pageNoLimit==true ? matches : cwRows).collect {it+[emailAddress:it.email,phoneNumber:it.phone]}
cwExport=cwBase+'/exportList?'+(cwFilters+[dataset:'contacts',format:'csv']).findAll {k,v -> v}.collect {k,v -> k+'='+URLEncoder.encode(v.toString(),'UTF-8')}.join('&')
