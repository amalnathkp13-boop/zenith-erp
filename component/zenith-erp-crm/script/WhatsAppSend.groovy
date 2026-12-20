// Call only after authorizing the organization. Both the web UI and scoped API use this sender.
def bodyText = getBinding().variables.bodyText
def templateId = getBinding().variables.templateId
def templateValuesJson = getBinding().variables.templateValuesJson
def quickReplyId = getBinding().variables.quickReplyId
def mediaFile = getBinding().variables.mediaFile
if (!org || org == '_NA_' || !conversationId) return [error:'Conversation is unavailable.']
if (!(sendRequestId ==~ /[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}/)) {
    return [error:'Refresh the conversation and try again.']
}
def conversation = ec.entity.find('zenith.erp.crm.WaConversation').condition('conversationId',conversationId)
        .condition('organizationPartyId',org).disableAuthz().limit(1).list().find()
def contact = conversation ? ec.entity.find('zenith.erp.crm.WaContact')
        .condition('waContactId',conversation.waContactId).condition('organizationPartyId',org).disableAuthz().limit(1).list().find() : null
def account = ec.entity.find('zenith.erp.crm.WaAccount').condition('organizationPartyId',org).disableAuthz().limit(1).list().find()
def waha = account?.provider == 'WAHA'
if (!conversation || !contact || account?.isActive != 'Y' || !(waha || account.accessToken)) {
    return [error:'An active WhatsApp connection and conversation are required.']
}
def previous = ec.entity.find('zenith.erp.crm.WaMessage').condition('organizationPartyId',org)
        .condition('sendRequestId',sendRequestId).disableAuthz().limit(1).list().find()
if (previous) return previous.conversationId == conversationId ?
        [waMessageId:previous.waMessageId] : [error:'Refresh the conversation and try again.']
if (getBinding().variables.requireAttachment && !mediaFile)
    return [error:'Choose a WhatsApp attachment.']
def attachment
if ((templateId ? 1 : 0) + (quickReplyId ? 1 : 0) + (mediaFile ? 1 : 0) > 1)
    return [error:'Choose one of a template, quick reply or attachment.']
def payload = [messaging_product:'whatsapp',to:contact.phoneNumber]
def kind
def configuredMediaId
if (templateId) {
    if (waha) return [error:'Templates need the official WhatsApp (Meta) connection. Send a normal message instead.']
    if (contact.marketingOptIn != 'Y') {
        return [error:'Record WhatsApp consent before sending an outbound template.']
    }
    def template = ec.entity.find('zenith.erp.crm.WaTemplate').condition('templateId',templateId)
            .condition('organizationPartyId',org).disableAuthz().limit(1).list().find()
    if (template?.approvalStatus != 'APPROVED' || template.isSendable != 'Y') {
        return [error:'Choose a supported Meta-approved template.']
    }
    payload.type = 'template'
    try {
        payload.template = ec.resource.script('component://zenith-erp-crm/script/WhatsAppTemplate.groovy', null,
                [operation:'render',template:template,valuesJson:templateValuesJson,contact:contact,
                 account:account,at:ec.user.nowTimestamp])
    } catch (IllegalArgumentException invalid) { return [error:invalid.message] }
    bodyText = template.bodyPreview ?: template.templateName
    configuredMediaId = template.headerMediaType ? template.headerMediaId : null
    kind = 'template'
} else {
    def windowStart = new java.sql.Timestamp(ec.user.nowTimestamp.time - 24L * 60 * 60 * 1000)
    if (!contact.lastInboundAt || contact.lastInboundAt.before(windowStart)) {
        // WAHA has no template mechanism: outside the window, a STAFF member (not a bot, workflow or API key) may
        // message only customers whose consent is recorded, so an unofficial number isn't used for bulk sends.
        if (!waha || getBinding().variables.automatedReply || getBinding().variables.apiRequest)
            return [error:'The 24-hour reply window has closed. Send an approved template instead.']
        if (contact.marketingOptIn != 'Y')
            return [error:'The 24-hour reply window has closed. Record this customer\'s WhatsApp consent before messaging them again.']
    }
    if (mediaFile) {
        try {
            attachment = ec.resource.script('component://zenith-erp-crm/script/WhatsAppGraphMedia.groovy', null,
                    [operation:'validateUpload',file:mediaFile])
        } catch (IllegalArgumentException invalid) { return [error:invalid.message] }
        if (bodyText?.trim() && (!(attachment.kind in ['image','video','document']) || bodyText.size() > 1024))
            return [error:'Image, video and PDF captions may contain up to 1,024 characters.']
        kind = attachment.kind
        payload.type = kind
    } else {
        if (quickReplyId) {
            def quick = ec.entity.find('zenith.erp.crm.WaQuickReply').condition('organizationPartyId',org)
                    .condition('quickReplyId',quickReplyId).condition('isActive','Y').disableAuthz().limit(1).list().find()
            if (!quick) return [error:'Choose an active quick reply.']
            bodyText = quick.bodyText
        }
        if (!bodyText?.trim() || bodyText.size() > 4096)
            return [error:'Enter a reply of up to 4,096 characters.']
        payload.type = 'text'
        payload.text = [preview_url:false,body:bodyText.trim()]
        kind = 'text'
    }
}
def claim = ec.transaction.runUseOrBegin(30, 'WhatsApp send claim failed', {
    def locked = ec.entity.find('zenith.erp.crm.WaConversation').condition('conversationId',conversationId)
            .condition('organizationPartyId',org).forUpdate(true).disableAuthz().limit(1).list().find()
    if (!locked) return null
    def priorMessage = ec.entity.find('zenith.erp.crm.WaMessage').condition('organizationPartyId',org)
            .condition('sendRequestId',sendRequestId).disableAuthz().limit(1).list().find()
    if (priorMessage) return priorMessage.conversationId == conversationId ?
            [waMessageId:priorMessage.waMessageId,prior:true] : null
    if (getBinding().variables.automatedReply) {
        def handoff = ec.entity.find('zenith.erp.crm.WaAiThread').condition('organizationPartyId',org)
                .condition('conversationId',conversationId).disableAuthz().limit(1).list().find()
        if (locked.botPaused == 'Y' || locked.assignedToUserId || locked.statusId != 'Open' || handoff?.handedOff == 'Y')
            return [blocked:true]
    }
    def created = ec.service.sync().name('create#zenith.erp.crm.WaMessage').disableAuthz().parameters([
            organizationPartyId:org,conversationId:conversationId,sendRequestId:sendRequestId,
            direction:'Outbound',messageType:kind,bodyText:bodyText?.trim(),
            deliveryStatus:'Sending',createdAt:ec.user.nowTimestamp,senderUserId:ec.user.userId]).call()
    return [waMessageId:created.waMessageId,prior:false]
})
if (claim?.blocked) return [error:'Human handoff paused automated replies.']
if (!claim?.waMessageId) return [error:'Conversation is unavailable.']
def waMessageId = claim.waMessageId
if (claim.prior) return [waMessageId:waMessageId]
def result
def mediaId = configuredMediaId
if (attachment && waha) {
    // WAHA takes the file inline (base64); there is no separate upload step or media id.
    // validateUpload above already capped the size at 16 MB; the read stays bounded anyway.
    byte[] fileBytes = mediaFile.inputStream.withCloseable { it.readNBytes((16 * 1024 * 1024) as int) }
    payload[kind] = [wahaFile:[mimetype:attachment.mime, filename:attachment.filename, data:fileBytes.encodeBase64().toString()]]
    if (bodyText?.trim()) payload[kind].caption = bodyText.trim()
} else if (attachment) {
    try {
        mediaId = ec.resource.script('component://zenith-erp-crm/script/WhatsAppGraphMedia.groovy', null,
                [operation:'upload',account:account,file:mediaFile,attachment:attachment])
        payload[kind] = [id:mediaId]
        if (bodyText?.trim()) payload[kind].caption = bodyText.trim()
        if (kind == 'document') payload[kind].filename = attachment.filename
    } catch (Exception failure) {
        // A failed upload cannot deliver a message. The send endpoint has yet to be called.
        ec.transaction.runUseOrBegin(30, 'WhatsApp attachment outcome failed', {
            def message = ec.entity.find('zenith.erp.crm.WaMessage').condition('waMessageId',waMessageId)
                    .condition('organizationPartyId',org).forUpdate(true).disableAuthz().limit(1).list().find()
            if (!message || message.deliveryStatus != 'Sending') return
            message.deliveryStatus = 'Rejected'
            message.failureReason = 'Media upload failed before sending'
            message.update()
        })
        return [waMessageId:waMessageId,notice:'The attachment upload failed.']
    }
}
try {
    result = ec.resource.script('component://zenith-erp-crm/script/WhatsAppGraphSend.groovy', null,
            [account:account, payload:payload])
} catch (Exception failure) {
    ec.logger.warn("WhatsApp message ${waMessageId} needs delivery review")
}
ec.transaction.runUseOrBegin(30, 'WhatsApp send outcome failed', {
    def message = ec.entity.find('zenith.erp.crm.WaMessage').condition('waMessageId',waMessageId)
            .condition('organizationPartyId',org).forUpdate(true).disableAuthz().limit(1).list().find()
    if (!message || message.deliveryStatus != 'Sending') return
    message.metaMessageId = result?.messageId
    if (mediaId) {
        message.mediaId = mediaId
        message.mediaPhoneNumberId = account.phoneNumberId
    }
    message.deliveryStatus = result?.messageId ? 'Accepted' :
            (result?.status in 400..499 && result.status != 408 ? 'Rejected' : 'NeedsReview')
    if (message.deliveryStatus != 'Accepted')
        message.failureReason = message.deliveryStatus == 'Rejected' ?
                'Meta rejected the request' : 'Provider response is uncertain; review before another send'
    message.update()
    if (result?.messageId) {
        def thread = ec.entity.find('zenith.erp.crm.WaConversation').condition('conversationId',conversationId)
                .condition('organizationPartyId',org).forUpdate(true).disableAuthz().limit(1).list().find()
        thread.lastMessageAt = ec.user.nowTimestamp
        thread.update()
    }
})
return [waMessageId:waMessageId,notice:result?.messageId ? null :
        'Delivery is unconfirmed. Review this conversation before sending again.']
