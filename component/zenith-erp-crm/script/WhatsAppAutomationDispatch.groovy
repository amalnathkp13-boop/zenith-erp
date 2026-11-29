// A claimed automation run is never retried automatically after an ambiguous API result.
sentCount = 0
reviewCount = 0
def queued = ec.entity.find('zenith.erp.crm.WaAutomationRun').condition('statusId','Pending')
        .orderBy('createdAt,waMessageId').limit(25).disableAuthz().list()
queued.each { candidate ->
    def claim
    try {
        claim = ec.transaction.runUseOrBegin(30, 'WhatsApp automation claim failed', {
            def row = ec.entity.find('zenith.erp.crm.WaAutomationRun')
                    .condition('automationId',candidate.automationId).condition('waMessageId',candidate.waMessageId)
                    .condition('organizationPartyId',candidate.organizationPartyId).forUpdate(true).disableAuthz().limit(1).list().find()
            if (row?.statusId != 'Pending') return null
            def orgId = row.organizationPartyId
            def rule = ec.entity.find('zenith.erp.crm.WaAutomation').condition('automationId',row.automationId)
                    .condition('organizationPartyId',orgId).disableAuthz().limit(1).list().find()
            def conversation = ec.entity.find('zenith.erp.crm.WaConversation').condition('conversationId',row.conversationId)
                    .condition('organizationPartyId',orgId).forUpdate(true).disableAuthz().limit(1).list().find()
            def contact = conversation ? ec.entity.find('zenith.erp.crm.WaContact')
                    .condition('waContactId',conversation.waContactId).condition('organizationPartyId',orgId).disableAuthz().limit(1).list().find() : null
            def account = ec.entity.find('zenith.erp.crm.WaAccount').condition('organizationPartyId',orgId).disableAuthz().limit(1).list().find()
            def claimedBefore = ec.entity.find('zenith.erp.crm.WaAutomationRun').condition('organizationPartyId',orgId)
                    .condition('automationId',row.automationId).condition('conversationId',row.conversationId)
                    .condition('statusId','in',['Sent','Sending','NeedsReview']).disableAuthz().count()
            if (rule?.isActive != 'Y' || !conversation || !contact || conversation.botPaused == 'Y' || account?.isActive != 'Y' || !(account.provider == 'WAHA' || account.accessToken) ||
                    (rule.onlyWhenUnassigned == 'Y' && conversation.assignedToUserId) ||
                    claimedBefore >= (rule.maxRepliesPerConversation ?: 3)) {
                row.statusId = 'Skipped'; row.errorText = 'Rule disabled, unavailable, assigned, or reply limit reached'
                row.update(); return null
            }
            def payload = [messaging_product:'whatsapp',to:contact.phoneNumber]
            if (rule.responseType == 'Text') {
                def windowStart = new java.sql.Timestamp(ec.user.nowTimestamp.time - 24L * 60 * 60 * 1000)
                if (!contact.lastInboundAt || contact.lastInboundAt.before(windowStart)) {
                    row.statusId = 'Skipped'; row.errorText = 'Customer service window closed'; row.update(); return null
                }
                payload.type = 'text'; payload.text = [preview_url:false,body:rule.responseText]
            } else {
                if (account.provider == 'WAHA') {
                    row.statusId = 'Skipped'; row.errorText = 'Template replies need the official WhatsApp (Meta) connection'
                    row.update(); return null
                }
                def template = ec.entity.find('zenith.erp.crm.WaTemplate').condition('templateId',rule.templateId)
                        .condition('organizationPartyId',orgId).disableAuthz().limit(1).list().find()
                if (template?.approvalStatus != 'APPROVED' || template.isSendable != 'Y' || template.variableFields || template.headerMediaType || contact.marketingOptIn != 'Y') {
                    row.statusId = 'Skipped'; row.errorText = 'Template unavailable or marketing consent absent'; row.update(); return null
                }
                payload.type = 'template'
                payload.template = [name:template.templateName,language:[code:template.languageCode]]
            }
            row.statusId = 'Sending'; row.claimedAt = ec.user.nowTimestamp; row.update()
            return [orgId:orgId,conversationId:conversation.conversationId,claimedAt:row.claimedAt,
                    account:account,payload:payload]
        })
    } catch (Exception failure) {
        reviewCount++
        ec.logger.error("Could not claim WhatsApp automation ${candidate.automationId}",failure)
        return
    }
    if (!claim) return
    def result
    try {
        result = ec.resource.script('component://zenith-erp-crm/script/WhatsAppGraphSend.groovy',null,
                [account:claim.account,payload:claim.payload])
    } catch (Exception failure) {
        ec.logger.warn("WhatsApp automation delivery needs review for run ${candidate.automationId}")
    }
    try {
        ec.transaction.runUseOrBegin(30, 'WhatsApp automation outcome failed', {
            def row = ec.entity.find('zenith.erp.crm.WaAutomationRun')
                    .condition('automationId',candidate.automationId).condition('waMessageId',candidate.waMessageId)
                    .condition('organizationPartyId',claim.orgId).forUpdate(true).disableAuthz().limit(1).list().find()
            if (row?.statusId != 'Sending' || row.claimedAt != claim.claimedAt) return
            if (result?.messageId) {
                def message = ec.entity.makeValue('zenith.erp.crm.WaMessage').setAll([
                        organizationPartyId:claim.orgId,conversationId:claim.conversationId,
                        metaMessageId:result.messageId,direction:'Outbound',messageType:claim.payload.type,
                        bodyText:claim.payload.type == 'text' ? claim.payload.text.body : null,
                        deliveryStatus:'Accepted',createdAt:ec.user.nowTimestamp])
                message.setSequencedIdPrimary(); message.create()
                row.waReplyMessageId = message.waMessageId; row.statusId = 'Sent'
                def conversation = ec.entity.find('zenith.erp.crm.WaConversation')
                        .condition('conversationId',claim.conversationId).condition('organizationPartyId',claim.orgId)
                        .disableAuthz().limit(1).list().find()
                conversation.lastMessageAt = ec.user.nowTimestamp; conversation.update()
            } else {
                row.statusId = result?.status in 400..499 && result.status != 408 ? 'Rejected' : 'NeedsReview'
                row.errorText = row.statusId == 'Rejected' ?
                        'Meta rejected the request' : 'Meta response was unavailable or did not include a message ID'
            }
            row.update()
        })
        if (result?.messageId) sentCount++ else reviewCount++
    } catch (Exception failure) {
        reviewCount++
        ec.logger.error("Could not record WhatsApp automation result for run ${candidate.automationId}",failure)
    }
}
