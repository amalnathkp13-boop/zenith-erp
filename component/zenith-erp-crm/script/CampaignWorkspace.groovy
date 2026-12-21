import java.net.URLEncoder
import org.moqui.entity.EntityCondition as EC

def org=crmOrganization.activeOrgId ?: '__NO_ORGANIZATION__'
def raw=ec.web.requestParameters
swQuery=(raw.searchText ?: '').toString().trim().take(120)
swStatus=raw.campaignStatus in ['Y','N'] ? raw.campaignStatus : ''
swSource=(raw.sourceFilter ?: '').toString()
// The Quasar app loads this screen from an /apps URL, so the render mode decides.
def shell=(context.sri?.renderMode=='qvt' || ec.web.request.requestURI.startsWith('/qapps/')) ? '/qapps' : '/apps'
swBase=shell+'/zenith/Crm/SourcesCampaigns';swRoot=shell+'/zenith/Crm/'
def url={Map params -> swBase+'?'+params.findAll {k,v -> v!=null && v.toString()}.collect {k,v -> k+'='+URLEncoder.encode(v.toString(),'UTF-8')}.join('&')}
swFilters=[searchText:swQuery,campaignStatus:swStatus,sourceFilter:swSource]
swClose=url(swFilters)
sources=ec.entity.find('zenith.erp.crm.LeadSource').condition(ec.entity.conditionFactory.makeCondition([ec.entity.conditionFactory.makeCondition('organizationPartyId',EC.EQUALS,org),ec.entity.conditionFactory.makeCondition('organizationPartyId',EC.EQUALS,null)],EC.OR)).orderBy('description').list()
def all=ec.entity.find('zenith.erp.crm.CrmCampaign').condition('organizationPartyId',org).orderBy('-startDate,campaignName,campaignId').list()
def links=ec.entity.find('zenith.erp.crm.CampaignTrackingLink').condition('organizationPartyId',org).orderBy('-createdDate').list()
def role=ec.service.sync().name('zenith.base.RoleAccessServices.get#AssignedRoleScope').call()
swMayReadLeads=!role.restricted || role.legacyModules?.contains('crm') || role.selections.crm?.contains('/Crm/Leads')
swMayReadPipeline=!role.restricted || role.legacyModules?.contains('crm') || role.selections.crm?.contains('/Crm/Pipeline')
def leads=swMayReadLeads ? ec.entity.find('zenith.erp.crm.Lead').condition('organizationPartyId',org).list() : []
def opportunities=swMayReadPipeline ? ec.entity.find('mantle.sales.opportunity.SalesOpportunity').condition('organizationPartyId',org).list() : []
swLeadCounts=leads.countBy {it.campaignId};swSourceLeads=leads.countBy {it.firstTouchSourceId ?: it.leadSourceId}
swSourceCampaigns=all.countBy {it.leadSourceId}
swCounts=[leads:swMayReadLeads ? leads.count {it.campaignId} : null,active:all.count {it.isActive=='Y'},links:links.size(),sources:sources.size()]
swAdmin=modCanWrite && ['ADMIN','ZENITH_ADMIN'].any {ec.user.isInGroup(it)}
swCanWrite=modCanWrite
swSourceNames=sources.collectEntries {[(it.leadSourceId):it.description]}
campaigns=all.findAll {item -> (!swStatus || item.isActive==swStatus) && (!swSource || item.leadSourceId==swSource) && swQuery.toLowerCase(Locale.ROOT).tokenize().every {word -> [item.campaignName,item.medium,swSourceNames[item.leadSourceId] ?: ''].any {it?.toLowerCase(Locale.ROOT)?.contains(word)}}}
swCampaignOptions=all
swTotal=all.size();swCount=campaigns.size()
swSelected=all.find {it.campaignId==raw.selectedCampaignId}
swSelectedSource=sources.find {it.leadSourceId==raw.editSourceId && it.organizationPartyId==org}
// Only the Edit links prefill the dialogs. An open campaign must not turn "New Campaign" into an update of it.
swSourceEditor=raw._openDialog=='NewSourceDialog' && swSelectedSource!=null
swEditor=raw._openDialog=='NewCampaignDialog' && swSelected!=null
swSourceForm=swSourceEditor ? swSelectedSource.getMap() : [:]
swCampaignForm=swEditor ? swSelected.getMap() : [:]
swSelectedLinks=swSelected ? links.findAll {it.campaignId==swSelected.campaignId} : []
swOpportunities=swSelected && swMayReadPipeline ? opportunities.findAll {it.campaignId==swSelected.campaignId} : []
swCurrency=ec.entity.find('zenith.erp.base.CompanySettings').condition([organizationPartyId:org,settingKey:'CURRENCY_UOM_ID']).one()?.settingValue ?: 'Currency not configured'
swError=((ec.web?.savedErrors ?: [])+(ec.web?.savedValidationErrors ?: [])).collect {it instanceof CharSequence ? it.toString() : (it.message ?: it.toString())}.join(' ')
crmExportFilters.putAll(swFilters)

trackingUrl=null;trackingError=null
if(context.trackingCampaignId && context.destinationUrl){
 def chosen=all.find {it.campaignId==context.trackingCampaignId}
 try{if(!chosen)throw new IllegalArgumentException();trackingUrl=ec.resource.script('component://zenith-erp-crm/script/BuildCampaignUrl.groovy',null)(chosen,context.destinationUrl,context.utmContent,context.utmTerm)}catch(Exception e){trackingError='Choose a campaign and a valid HTTP(S) destination.'}
}
