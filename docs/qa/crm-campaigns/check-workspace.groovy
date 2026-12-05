import org.moqui.Moqui
import org.moqui.impl.context.ExecutionContextFactoryImpl
assert System.getProperty('crm.qa.disposable')=='true'
System.setProperty('moqui.runtime',new File('runtime').absolutePath);System.setProperty('moqui.conf','conf/MoquiDevConf.xml')
def ecf=new ExecutionContextFactoryImpl();Moqui.dynamicInit(ecf);def ec=ecf.executionContext
def org='QA_CAMPAIGN_WORKSPACE',prior,began
try{
 assert ec.user.loginUser('john.doe',System.getenv('CRM_QA_PASSWORD'))
 ec.artifactExecution.disableAuthz();prior=ec.user.getPreference('ACTIVE_ORGANIZATION');began=ec.transaction.begin(null)
 ec.entity.makeValue('mantle.party.Party').setAll([partyId:org,partyTypeEnumId:'PtyOrganization']).create();ec.user.setPreference('ACTIVE_ORGANIZATION',org)
 def call={name,values -> ec.message.clearAll();ec.service.sync().name('zenith.crm.CampaignWorkspaceServices.save#'+name).parameters(values).call()}
 def source=call('WorkspaceSource',[description:'QA workspace source',defaultMedium:'email']);assert !ec.message.hasError():ec.message.errorsString
 def id=source.savedSourceId;assert id
 def campaign=call('WorkspaceCampaign',[campaignName:'QA workspace campaign',leadSourceId:id,medium:'email',budgetAmount:10G,isActive:'Y']);assert !ec.message.hasError():ec.message.errorsString
 def cid=campaign.savedCampaignId;assert cid
 def params=[trackingCampaignId:cid,destinationUrl:'https://example.invalid/page?keep=1&utm_term=old#section',utmContent:'தமிழ் offer']
 def link=call('TrackingLink',params);assert !ec.message.hasError():ec.message.errorsString
 assert link.generatedUrl.contains('keep=1') && link.generatedUrl.endsWith('#section') && !link.generatedUrl.contains('utm_term=')
 def again=call('TrackingLink',params);assert !ec.message.hasError():ec.message.errorsString;assert again.trackingLinkId==link.trackingLinkId
 def oldKey=ec.entity.find('zenith.erp.crm.CrmCampaign').condition('campaignId',cid).one().campaignKey
 call('WorkspaceCampaign',[campaignId:cid,campaignName:'QA renamed campaign',leadSourceId:id,medium:'social',budgetAmount:15G,isActive:'N']);assert !ec.message.hasError():ec.message.errorsString
 assert ec.entity.find('zenith.erp.crm.CrmCampaign').condition('campaignId',cid).one().campaignKey==oldKey
 assert ec.entity.find('zenith.erp.crm.CampaignTrackingLink').condition('trackingLinkId',link.trackingLinkId).one().generatedUrl==link.generatedUrl
 call('WorkspaceSource',[description:'QA WORKSPACE SOURCE',defaultMedium:'email']);assert ec.message.hasError();ec.message.clearAll()
 call('WorkspaceCampaign',[campaignName:'QA invalid campaign',leadSourceId:id,medium:'email',budgetAmount:-1G,isActive:'Y']);assert ec.message.hasError();ec.message.clearAll()
 call('TrackingLink',params+[destinationUrl:'javascript:alert(1)']);assert ec.message.hasError();ec.message.clearAll()
 call('TrackingLink',params+[trackingCampaignId:'__FOREIGN_CAMPAIGN__']);assert ec.message.hasError();ec.message.clearAll()
 println 'PASS campaign workspace: source/campaign creation, duplicate rejection, budget validation, scoped links, deduplication and saved URL/key stability'
}finally{
 ec.message.clearAll();if(began!=null)ec.transaction.rollback(began,'Disposable campaign fixture rollback',null)
 if(prior)ec.user.setPreference('ACTIVE_ORGANIZATION',prior)
 assert ec.entity.find('mantle.party.Party').condition('partyId',org).count()==0;ecf.destroy()
}

System.exit(0)
