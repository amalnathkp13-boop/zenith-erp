def find = { name, org -> ec.entity.find('zenith.erp.crm.' + name).condition('organizationPartyId',org).disableAuthz() }
def tx = { block -> ec.transaction.runUseOrBegin(30,'WhatsApp AI transaction failed',block) }
ec.entity.find('zenith.erp.crm.WaAiTurn').condition('statusId','Ready').orderBy('createdAt,waMessageId').limit(10).disableAuthz().list().each { item ->
    def org = item.organizationPartyId
    def lockedTurn = { find('WaAiTurn',org).condition('waMessageId',item.waMessageId).forUpdate(true).limit(1).list().find() }
    def lockedThread = { find('WaConversation',org).condition('conversationId',item.conversationId).forUpdate(true).limit(1).list().find() }
    def state = { find('WaAiThread',org).condition('conversationId',item.conversationId).forUpdate(true).limit(1).list().find() }
    def claim = tx {
        def turn = lockedTurn()
        if (turn?.statusId != 'Ready') return null
        def thread = lockedThread()
        def config = find('WaAiConfig',org).limit(1).list().find()
        def counter = state()
        def message = find('WaMessage',org).condition('waMessageId',item.waMessageId).condition('conversationId',item.conversationId).condition('direction','Inbound').limit(1).list().find()
        if (!thread || thread.botPaused == 'Y' || thread.assignedToUserId || config?.botEnabled != 'Y' || counter?.handedOff == 'Y' || !message?.bodyText) {
            turn.statusId = 'Skipped'; turn.update(); return null
        }
        if (!counter) {
            counter = ec.entity.makeValue('zenith.erp.crm.WaAiThread').setAll([organizationPartyId:org,conversationId:item.conversationId,reservedCount:0,handedOff:'N'])
            counter.create()
        }
        if (counter.reservedCount >= config.maxReplies || message.bodyText =~ /(?i)\b(human|agent|representative)\b/) {
            thread.botPaused = 'Y'; thread.update()
            counter.handedOff = 'Y'; counter.update(); turn.statusId = 'Handoff'; turn.update(); return null
        }
        counter.reservedCount++; counter.update()
        turn.statusId = 'NeedsReview'; turn.update()
        return [config:config,question:message.bodyText,articles:find('WaKnowledge',org).orderBy('knowledgeId').limit(100).list()]
    }
    if (!claim) return
    def reply
    try { reply = ec.resource.script('component://zenith-erp-crm/script/WaAiGenerate.groovy',null,claim) }
    catch (Exception ignored) { reply = 'HUMAN_HANDOFF' }
    def outbound = tx {
        def turn = lockedTurn()
        def thread = lockedThread()
        def counter = state()
        if (turn?.statusId != 'NeedsReview' || !thread || !counter) return null
        def account = find('WaAccount',org).limit(1).list().find()
        def contact = find('WaContact',org).condition('waContactId',thread.waContactId).limit(1).list().find()
        if (reply == 'HUMAN_HANDOFF' || counter.handedOff == 'Y' || thread.botPaused == 'Y' || thread.assignedToUserId) {
            thread.botPaused = 'Y'; thread.update()
            counter.handedOff = 'Y'; counter.update(); turn.statusId = 'Handoff'; turn.update(); return null
        }
        if (thread.statusId != 'Open' || find('WaAiConfig',org).limit(1).list().find()?.botEnabled != 'Y' ||
                account?.isActive != 'Y' || !contact?.lastInboundAt ||
                contact.lastInboundAt.time <= ec.user.nowTimestamp.time - 86400000L) {
            turn.statusId = 'Skipped'; turn.update(); return null
        }
        return [org:org,conversationId:thread.conversationId,origin:'ai',actionId:item.waMessageId,nodeId:'reply',
                bodyText:reply,templateId:null,templateValuesJson:null]
    }
    if (!outbound) return
    def outcome = ec.resource.script('component://zenith-erp-crm/script/WaAutomatedSend.groovy',null,outbound)
    tx {
        def turn = lockedTurn()
        if (turn?.statusId != 'NeedsReview') return
        turn.statusId = outcome.status; turn.update()
    }
}
