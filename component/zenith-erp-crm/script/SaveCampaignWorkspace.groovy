import org.moqui.entity.EntityCondition as EC

def access=ec.service.sync().name('zenith.crm.CrmServices.assert#CrmWrite').call()
if(!access.allowed){ec.message.addError('CRM write access is required.');return}
def org=access.activeOrg
// Per-organization lock serializes duplicate name/link checks without rewriting existing identities.
ec.entity.find('mantle.party.Party').condition('partyId',org).forUpdate(true).one()
if(campaignWorkspaceAction=='source'){
 if(!['ADMIN','ZENITH_ADMIN'].any {ec.user.isInGroup(it)}){ec.message.addError('CRM administrator access is required to manage sources.');return}
 def name=description?.trim(),medium=defaultMedium?.trim()?.toLowerCase(Locale.ROOT)
 if(!name || name.length()>100 || !medium || medium.length()>60){ec.message.addError('Enter a source name up to 100 characters and a medium up to 60.');return}
 def existing=leadSourceId ? ec.entity.find('zenith.erp.crm.LeadSource').condition('leadSourceId',leadSourceId).condition('organizationPartyId',org).one() : null
 if(leadSourceId && existing?.organizationPartyId!=org){ec.message.addError('Only this organization’s sources can be edited; default sources are shared and read-only.');return}
 def duplicates=ec.entity.find('zenith.erp.crm.LeadSource').condition(ec.entity.conditionFactory.makeCondition('description',EC.EQUALS,name).ignoreCase()).list().findAll {(!it.organizationPartyId || it.organizationPartyId==org) && it.leadSourceId!=leadSourceId}
 if(duplicates){ec.message.addError('A source with this name already exists.');return}
 def data=[description:name,defaultMedium:medium,organizationPartyId:org]
 def made=ec.service.sync().name(existing ? 'update#zenith.erp.crm.LeadSource' : 'create#zenith.erp.crm.LeadSource').parameters(existing ? data+[leadSourceId:existing.leadSourceId] : data+[isActive:'Y']).call()
 savedSourceId=existing?.leadSourceId ?: made.leadSourceId
}else if(campaignWorkspaceAction=='campaign'){
 def existing=campaignId ? ec.entity.find('zenith.erp.crm.CrmCampaign').condition('campaignId',campaignId).condition('organizationPartyId',org).one() : null
 if(campaignId && existing?.organizationPartyId!=org){ec.message.addError('Campaign not found in your organization.');return}
 def source=ec.entity.find('zenith.erp.crm.LeadSource').condition('leadSourceId',leadSourceId).one()
 def name=campaignName?.trim(),normalizedMedium=medium?.trim()?.toLowerCase(Locale.ROOT)
 if(!source || (source.organizationPartyId && source.organizationPartyId!=org) || source.isActive!='Y'){ec.message.addError('Choose an active source available to this organization.');return}
 if(!name || name.length()>100 || !normalizedMedium || normalizedMedium.length()>60 || !(isActive in ['Y','N']) || (budgetAmount!=null && budgetAmount<0) || (startDate && endDate && endDate<startDate)){ec.message.addError('Enter a name and medium, valid status, ordered dates and a non-negative budget.');return}
 def duplicate=ec.entity.find('zenith.erp.crm.CrmCampaign').condition('organizationPartyId',org).condition(ec.entity.conditionFactory.makeCondition('campaignName',EC.EQUALS,name).ignoreCase()).list().any {it.campaignId!=campaignId}
 if(duplicate){ec.message.addError('A campaign with this name already exists.');return}
 def landing=landingPageUrl?.trim()
 if(landing && (landing.length()>255 || !(landing ==~ /(?i)https?:\/\/.+/))){ec.message.addError('Landing URL must start with http:// or https:// and stay under 255 characters.');return}
 def data=[landingPageUrl:landing,campaignName:name,leadSourceId:leadSourceId,medium:normalizedMedium,startDate:startDate,endDate:endDate,budgetAmount:budgetAmount,isActive:isActive]
 // campaignKey is immutable on edit; historical UTMs and saved URLs retain their identifiers.
 if(existing){ec.service.sync().name('update#zenith.erp.crm.CrmCampaign').parameters(data+[campaignId:existing.campaignId]).call();savedCampaignId=existing.campaignId}
 else{def made=ec.service.sync().name('create#zenith.erp.crm.CrmCampaign').parameters(data+[organizationPartyId:org,ownerUserId:ec.user.userId,campaignKey:'campaign-'+UUID.randomUUID().toString().take(16)]).call();savedCampaignId=made.campaignId}
}else{
 def campaign=ec.entity.find('zenith.erp.crm.CrmCampaign').condition('campaignId',trackingCampaignId).condition('organizationPartyId',org).forUpdate(true).one()
 if(campaign?.organizationPartyId!=org){ec.message.addError('Choose a campaign from this organization.');return}
 try{def build=ec.resource.script('component://zenith-erp-crm/script/BuildCampaignUrl.groovy',null);generatedUrl=build(campaign,destinationUrl,utmContent,utmTerm)}catch(Exception e){ec.message.addError('Enter a valid HTTP(S) destination URL without embedded credentials.');return}
 def hash=java.security.MessageDigest.getInstance('SHA-256').digest(generatedUrl.getBytes('UTF-8')).encodeHex().toString()
 def existing=ec.entity.find('zenith.erp.crm.CampaignTrackingLink').condition([organizationPartyId:org,campaignId:campaign.campaignId,urlHash:hash]).one()
 if(existing){trackingLinkId=existing.trackingLinkId;return}
 def made=ec.service.sync().name('create#zenith.erp.crm.CampaignTrackingLink').parameters([organizationPartyId:org,campaignId:campaign.campaignId,urlHash:hash,generatedUrl:generatedUrl,createdByUserId:ec.user.userId,createdDate:ec.user.nowTimestamp]).call();trackingLinkId=made.trackingLinkId
}
