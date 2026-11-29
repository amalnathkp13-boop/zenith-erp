def org = waWrite.activeOrg
def thread = ec.entity.find('zenith.erp.crm.WaConversation').condition('conversationId',conversationId).condition('organizationPartyId',org).forUpdate(true).limit(1).list().find()
if (!thread) { ec.message.addError('Conversation unavailable.'); return }
thread.botPaused = 'N'; thread.update()
def counter = ec.entity.find('zenith.erp.crm.WaAiThread').condition('conversationId',conversationId).condition('organizationPartyId',org).forUpdate(true).limit(1).list().find()
if (counter) { counter.handedOff = 'N'; counter.reservedCount = 0; counter.update() }
else ec.entity.makeValue('zenith.erp.crm.WaAiThread').setAll([organizationPartyId:org,conversationId:conversationId,handedOff:'N',reservedCount:0]).create()
