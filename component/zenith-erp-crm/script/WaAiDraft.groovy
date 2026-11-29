def rows = { name -> ec.entity.find('zenith.erp.crm.' + name).condition('organizationPartyId',waWrite.activeOrg) }
if (!rows('WaConversation').condition('conversationId',conversationId).limit(1).list().find()) { ec.message.addError('Conversation unavailable.'); return }
def message = rows('WaMessage').condition('conversationId',conversationId).condition('direction','Inbound').orderBy('-createdAt,-waMessageId').limit(1).list().find()
def config = rows('WaAiConfig').limit(1).list().find()
if (!config?.apiKey || !message?.bodyText) { ec.message.addError('Configure an AI provider and select a conversation with an inbound text message.'); return }
try {
    draftText = ec.resource.script('component://zenith-erp-crm/script/WaAiGenerate.groovy',null,
            [config:config,question:message.bodyText,articles:rows('WaKnowledge').orderBy('knowledgeId').limit(100).list()])
    if (draftText == 'HUMAN_HANDOFF') { draftText = null; ec.message.addMessage('Human assistance is needed for this question.') }
} catch (Exception ignored) { ec.message.addError('AI provider unavailable. Check the model, credentials and provider connection.') }
