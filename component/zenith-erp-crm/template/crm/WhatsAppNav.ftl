<#-- Title, one-line help and tabs shared by every WhatsApp screen. The open tab comes from the screen being shown. -->
<#assign waRoot=(sri.getRenderMode()=='qvt' || ec.web.request.requestURI?starts_with('/qapps/'))?then('/qapps','/apps')+'/zenith/Crm/'>
<#assign waScreen=sri.getActiveScreenDef().getScreenName()>
<#assign waTabs=[
 {'screen':'WhatsApp','label':'Inbox','also':['WhatsAppConversation'],'help':'Chats with your customers, linked to their contact and lead.'},
 {'screen':'WhatsAppBroadcasts','label':'Broadcasts','also':['WhatsAppBroadcastDetail'],'help':'Send one message to many customers who agreed to hear from you.'},
 {'screen':'WhatsAppContacts','label':'Contacts','also':[],'help':'Names, tags and extra details of people who chat with you. Marketing consent is set in the conversation.'},
 {'screen':'WhatsAppAutomations','label':'Quick automations','also':['WhatsAppAutomationDetail'],'help':'Send an automatic answer when any message, a first message or a keyword comes in.'},
 {'screen':'WhatsAppWorkflows','label':'Workflows','also':[],'help':'Build a chat step by step, with questions and replies.'},
 {'screen':'WhatsAppKnowledge','label':'AI & knowledge','also':[],'help':'Articles the AI can use when it answers customers.'},
 {'screen':'WhatsAppInsights','label':'Insights','also':[],'help':'The last seven days, based on up to the latest 10,000 messages. Response time counts the first staff reply.'},
 {'screen':'WhatsAppSettings','label':'Settings','also':[],'help':'Connect your WhatsApp number and manage quick replies.'},
 {'screen':'WaApiKeys','label':'API keys','also':[],'help':'Let other software use your WhatsApp inbox.'}]?filter(tab -> tab.screen!='WaApiKeys' || ec.user.isInGroup('ADMIN') || ec.user.isInGroup('ZENITH_ADMIN'))>
<#assign waTab=waTabs?filter(tab -> tab.screen==waScreen || tab.also?seq_contains(waScreen))?first!waTabs[0]>
<div v-pre><header class="zcrm-head"><div class="zcrm-head-copy"><h3>WhatsApp</h3><p>${waTab.help}</p></div></header>
<nav class="zcrm-tabs" aria-label="WhatsApp"><#list waTabs as tab><a href="${waRoot}${tab.screen}"<#if tab.screen==waTab.screen> aria-current="page"</#if>>${tab.label?html}</a></#list></nav></div>
