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
 def campaign=call('WorkspaceCampaign',[campaignName:'QA workspace campaign',leadSourceId:id,medium:'email',budgetAmount:10G,landingPageUrl:'https://example.invalid/offer',isActive:'Y']);assert !ec.message.hasError():ec.message.errorsString
 def cid=campaign.savedCampaignId;assert cid
 assert ec.entity.find('zenith.erp.crm.CrmCampaign').condition('campaignId',cid).one().landingPageUrl=='https://example.invalid/offer'
 def params=[trackingCampaignId:cid,destinationUrl:'https://example.invalid/page?keep=1&utm_term=old#section',utmContent:'தமிழ் offer']
 def link=call('TrackingLink',params);assert !ec.message.hasError():ec.message.errorsString
 assert link.generatedUrl.contains('keep=1') && link.generatedUrl.endsWith('#section') && !link.generatedUrl.contains('utm_term=')
 def again=call('TrackingLink',params);assert !ec.message.hasError():ec.message.errorsString;assert again.trackingLinkId==link.trackingLinkId
 def oldKey=ec.entity.find('zenith.erp.crm.CrmCampaign').condition('campaignId',cid).one().campaignKey
 call('WorkspaceCampaign',[campaignId:cid,campaignName:'QA renamed campaign',leadSourceId:id,medium:'social',budgetAmount:15G,isActive:'N']);assert !ec.message.hasError():ec.message.errorsString
 assert ec.entity.find('zenith.erp.crm.CrmCampaign').condition('campaignId',cid).one().campaignKey==oldKey
 assert ec.entity.find('zenith.erp.crm.CampaignTrackingLink').condition('trackingLinkId',link.trackingLinkId).one().generatedUrl==link.generatedUrl
 // Execute the actual screen data script with real entity/service facades. This catches
 // condition-factory API errors that service-only and template-parse tests cannot see.
 ec.message.addValidationError(null,null,null,'QA validation feedback',null)
 def validation=ec.message.validationErrors[0];ec.message.clearAll()
 def request=[selectedCampaignId:cid,editSourceId:id]
 def context=[trackingCampaignId:cid,destinationUrl:params.destinationUrl,utmContent:params.utmContent]
 def facade=[entity:ec.entity,service:ec.service,user:ec.user,resource:ec.resource,l10n:ec.l10n,context:context,
  web:[requestParameters:request,request:[requestURI:'/apps/zenith/Crm/SourcesCampaigns'],
   savedErrors:['QA saved <feedback>',[message:'QA mapped feedback']],savedValidationErrors:[validation],sessionToken:'qa-token']]
 def binding=new Binding([ec:facade,crmOrganization:[activeOrgId:org],modCanWrite:true,crmExportFilters:[:],context:context])
 new GroovyShell(this.class.classLoader,binding).evaluate(new File('runtime/component/zenith-erp-crm/script/CampaignWorkspace.groovy'))
 // A selected campaign or source fills the dialogs only from its own Edit link.
 assert !binding.getVariable('swSourceForm') && !binding.getVariable('swCampaignForm')
 [NewSourceDialog:['swSourceForm','leadSourceId',id],NewCampaignDialog:['swCampaignForm','campaignId',cid]].each {dialog,want ->
  request._openDialog=dialog
  def edit=new Binding([ec:facade,crmOrganization:[activeOrgId:org],modCanWrite:true,crmExportFilters:[:],context:context])
  new GroovyShell(this.class.classLoader,edit).evaluate(new File('runtime/component/zenith-erp-crm/script/CampaignWorkspace.groovy'))
  assert edit.getVariable(want[0])[want[1]]==want[2]
 }
 assert binding.getVariable('swSourceNames')[id]=='QA workspace source'
 assert binding.getVariable('swError').contains('QA saved <feedback>') && binding.getVariable('swError').contains('QA validation feedback')
 def output=new StringWriter()
 ec.context.push()
 try{ec.context.putAll(binding.variables.findAll {k,v -> k!='context'});ec.resource.template('component://zenith-erp-crm/template/crm/CampaignWorkspace.ftl',output)}finally{ec.context.pop()}
 def html=output.toString()
 assert html.contains('QA saved &lt;feedback&gt;') && html.contains('QA mapped feedback') && html.contains('QA validation feedback')
 assert !html.contains('QA saved <feedback>')
 assert html.contains('QA renamed campaign') && html.contains('data-zsw-copy')
 assert !html.contains('Template Error') && !html.contains('FTL stack trace')
 println 'PASS campaign actual screen script and runtime template: source visibility, edit forms, saved feedback and tracking builder'
 call('WorkspaceSource',[description:'QA WORKSPACE SOURCE',defaultMedium:'email']);assert ec.message.hasError();ec.message.clearAll()
 call('WorkspaceCampaign',[campaignName:'QA invalid campaign',leadSourceId:id,medium:'email',budgetAmount:-1G,isActive:'Y']);assert ec.message.hasError();ec.message.clearAll()
 call('WorkspaceCampaign',[campaignName:'QA bad landing',leadSourceId:id,medium:'email',landingPageUrl:'javascript:alert(1)',isActive:'Y']);assert ec.message.hasError();ec.message.clearAll()
 call('TrackingLink',params+[destinationUrl:'javascript:alert(1)']);assert ec.message.hasError();ec.message.clearAll()
 call('TrackingLink',params+[trackingCampaignId:'__FOREIGN_CAMPAIGN__']);assert ec.message.hasError();ec.message.clearAll()
 println 'PASS campaign workspace: source/campaign creation, duplicate rejection, budget validation, scoped links, deduplication and saved URL/key stability'
}finally{
 ec.message.clearAll();if(began!=null)ec.transaction.rollback(began,'Disposable campaign fixture rollback',null)
 if(prior)ec.user.setPreference('ACTIVE_ORGANIZATION',prior)
 // Moqui fills this HashMap from several threads without a lock, so destroy() can crash on it (#667). Its hit counts are disposable here.
 assert ec.entity.find('mantle.party.Party').condition('partyId',org).count()==0;ecf.@artifactStatsInfoByType.clear();ecf.destroy()
}

System.exit(0)
