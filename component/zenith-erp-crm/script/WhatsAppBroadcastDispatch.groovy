// A claimed recipient is never retried automatically after an ambiguous Meta response.
// Each claim commits before the network call, so a worker crash leaves a visible Sending
// row for human review instead of silently duplicating a paid/customer-facing message.
sentCount = 0
reviewCount = 0
def processedCount = 0
// A delivery webhook can reach us before its send result commits. Reconcile those
// signed status events on the next scheduler pass rather than discarding them.
def pendingStatuses = ec.entity.find('zenith.erp.crm.WaPendingStatus').orderBy('lastCheckedAt,receivedAt')
        .limit(250).disableAuthz().list()
pendingStatuses.each { candidate ->
    ec.transaction.runUseOrBegin(30, 'WhatsApp status reconciliation failed', {
        def pending = ec.entity.find('zenith.erp.crm.WaPendingStatus').condition('pendingStatusId',candidate.pendingStatusId)
                .forUpdate(true).disableAuthz().limit(1).list().find()
        if (!pending) return
        def message = ec.entity.find('zenith.erp.crm.WaMessage').condition('organizationPartyId',pending.organizationPartyId)
                .condition('metaMessageId',pending.metaMessageId).forUpdate(true).disableAuthz().limit(1).list().find()
        if (!message) {
            if (pending.receivedAt?.time < ec.user.nowTimestamp.time - 7L * 24 * 60 * 60 * 1000)
                pending.delete()
            else { pending.lastCheckedAt = ec.user.nowTimestamp; pending.update() }
            return
        }
        def rank = [Sending:-1,Accepted:0,Sent:1,Delivered:2,Read:3,Failed:4]
        if ((rank[pending.deliveryStatus] ?: 0) >= (rank[message.deliveryStatus] ?: 0)) {
            message.deliveryStatus = pending.deliveryStatus
            if (pending.deliveryStatus == 'Delivered') message.deliveredAt = pending.receivedAt
            if (pending.deliveryStatus == 'Read') message.readAt = pending.receivedAt
            if (pending.deliveryStatus == 'Failed') message.failureReason = pending.failureReason
            message.update()
        }
        pending.delete()
    })
}
def now = ec.user.nowTimestamp
def due = ec.entity.find('zenith.erp.crm.WaBroadcast').condition('statusId','in',['Sending','Scheduled'])
        .orderBy('scheduledAt,createdAt').limit(100).disableAuthz().list()
due.each { candidate ->
    if (processedCount >= 25) return
    if (candidate.scheduledAt?.after(now)) return
    def rows = ec.entity.find('zenith.erp.crm.WaBroadcastRecipient').condition('broadcastId',candidate.broadcastId)
            .condition('organizationPartyId',candidate.organizationPartyId).condition('statusId','Pending')
            .orderBy('waContactId').limit(25 - processedCount).disableAuthz().list()
    rows.each { pending ->
        if (processedCount >= 25) return
        processedCount++
        def claim
        try {
            claim = ec.transaction.runUseOrBegin(30, 'WhatsApp broadcast claim failed', {
                def broadcast = ec.entity.find('zenith.erp.crm.WaBroadcast').condition('broadcastId',candidate.broadcastId)
                        .condition('organizationPartyId',candidate.organizationPartyId).forUpdate(true).disableAuthz().limit(1).list().find()
                if (!broadcast || !(broadcast.statusId in ['Sending','Scheduled']) || broadcast.scheduledAt?.after(ec.user.nowTimestamp)) return null
                def row = ec.entity.find('zenith.erp.crm.WaBroadcastRecipient').condition('broadcastId',candidate.broadcastId)
                        .condition('waContactId',pending.waContactId).condition('organizationPartyId',broadcast.organizationPartyId)
                        .forUpdate(true).disableAuthz().limit(1).list().find()
                if (row?.statusId != 'Pending') return null
                def orgId = broadcast.organizationPartyId
                def contact = ec.entity.find('zenith.erp.crm.WaContact').condition('waContactId',row.waContactId)
                        .condition('organizationPartyId',orgId).disableAuthz().limit(1).list().find()
                if (!contact || contact.marketingOptIn != 'Y') {
                    row.statusId = 'Skipped'; row.lastError = 'Marketing consent is absent or withdrawn'; row.update()
                    return null
                }
                def account = ec.entity.find('zenith.erp.crm.WaAccount').condition('organizationPartyId',orgId).disableAuthz().limit(1).list().find()
                def template = ec.entity.find('zenith.erp.crm.WaTemplate').condition('templateId',broadcast.templateId)
                        .condition('organizationPartyId',orgId).disableAuthz().limit(1).list().find()
                // Broadcasts are template-based bulk sends: official (Meta) connection only. A WAHA number would
                // risk being banned for bulk messages, so a broadcast pauses if the business is on WAHA.
                if (account?.isActive != 'Y' || account.provider == 'WAHA' || !account.accessToken || template?.approvalStatus != 'APPROVED' || template.isSendable != 'Y') {
                    broadcast.statusId = 'Paused'; broadcast.update()
                    return null
                }
                def headerReady = ec.resource.script('component://zenith-erp-crm/script/WhatsAppTemplate.groovy',null,[
                        operation:'headerReady',template:template,account:account,at:ec.user.nowTimestamp])
                if (!headerReady) {
                    broadcast.statusId = 'Paused'; broadcast.update()
                    return null
                }
                def templatePayload
                try {
                    templatePayload = ec.resource.script('component://zenith-erp-crm/script/WhatsAppTemplate.groovy',null,[
                            operation:'render',template:template,valuesJson:broadcast.templateValuesJson,contact:contact,
                            account:account,at:ec.user.nowTimestamp])
                } catch (IllegalArgumentException invalid) {
                    row.statusId = 'Rejected'; row.lastError = invalid.message; row.update()
                    return null
                }
                def thread = ec.entity.find('zenith.erp.crm.WaConversation').condition('organizationPartyId',orgId)
                        .condition('waContactId',contact.waContactId).disableAuthz().limit(1).list().find()
                if (!thread) {
                    thread = ec.entity.makeValue('zenith.erp.crm.WaConversation').setAll([
                            organizationPartyId:orgId,waContactId:contact.waContactId,statusId:'Open',
                            unreadCount:0,createdAt:ec.user.nowTimestamp])
                    thread.setSequencedIdPrimary(); thread.create()
                }
                row.statusId = 'Sending'; row.claimedAt = ec.user.nowTimestamp
                row.attemptCount = (row.attemptCount ?: 0) + 1; row.update()
                if (broadcast.statusId == 'Scheduled') {
                    broadcast.statusId = 'Sending'; broadcast.startedAt = ec.user.nowTimestamp; broadcast.update()
                }
                return [orgId:orgId,contactPhone:contact.phoneNumber,conversationId:thread.conversationId,
                        templatePayload:templatePayload,bodyPreview:template.bodyPreview ?: template.templateName,
                        mediaId:template.headerMediaType ? template.headerMediaId : null,
                        claimedAt:row.claimedAt,account:account]
            })
        } catch (Exception failure) {
            ec.logger.error("Could not claim WhatsApp broadcast recipient ${pending.waContactId}",failure)
            reviewCount++
            return
        }
        if (!claim) return
        def result
        try {
            result = ec.resource.script('component://zenith-erp-crm/script/WhatsAppGraphSend.groovy',null,[
                    account:claim.account,payload:[messaging_product:'whatsapp',to:claim.contactPhone,
                            type:'template',template:claim.templatePayload]])
        } catch (Exception failure) {
            // The provider may have accepted a request before the connection failed.
            ec.logger.warn("WhatsApp broadcast delivery needs review for recipient ${pending.waContactId}")
        }
        try {
            ec.transaction.runUseOrBegin(30, 'WhatsApp broadcast outcome failed', {
                def row = ec.entity.find('zenith.erp.crm.WaBroadcastRecipient').condition('broadcastId',candidate.broadcastId)
                        .condition('waContactId',pending.waContactId).condition('organizationPartyId',claim.orgId)
                        .forUpdate(true).disableAuthz().limit(1).list().find()
                if (row?.statusId != 'Sending' || row.claimedAt != claim.claimedAt) return
                if (result?.messageId) {
                    def message = ec.entity.makeValue('zenith.erp.crm.WaMessage').setAll([
                            organizationPartyId:claim.orgId,conversationId:claim.conversationId,
                            metaMessageId:result.messageId,direction:'Outbound',messageType:'template',bodyText:claim.bodyPreview,
                            mediaId:claim.mediaId,mediaPhoneNumberId:claim.mediaId ? claim.account.phoneNumberId : null,
                            deliveryStatus:'Accepted',createdAt:ec.user.nowTimestamp])
                    message.setSequencedIdPrimary(); message.create()
                    row.waMessageId = message.waMessageId; row.statusId = 'Sent'
                    def thread = ec.entity.find('zenith.erp.crm.WaConversation').condition('conversationId',claim.conversationId)
                            .condition('organizationPartyId',claim.orgId).disableAuthz().limit(1).list().find()
                    thread.lastMessageAt = ec.user.nowTimestamp; thread.update()
                } else if (result?.status in [401,403,429]) {
                    // Refused for the account (access token, permission or rate limit), not for this recipient.
                    row.statusId = 'Pending'; row.claimedAt = null
                    row.lastError = 'Meta refused the account, so the broadcast paused before this message was sent'
                    def broadcast = ec.entity.find('zenith.erp.crm.WaBroadcast').condition('broadcastId',candidate.broadcastId)
                            .condition('organizationPartyId',claim.orgId).forUpdate(true).disableAuthz().limit(1).list().find()
                    if (broadcast?.statusId == 'Sending') { broadcast.statusId = 'Paused'; broadcast.update() }
                } else {
                    row.statusId = result?.status in 400..499 && result.status != 408 ? 'Rejected' : 'NeedsReview'
                    row.lastError = row.statusId == 'Rejected' ?
                            'Meta rejected the request' : 'Meta response was unavailable or did not include a message ID'
                }
                row.update()
            })
            if (result?.messageId) sentCount++ else reviewCount++
        } catch (Exception failure) {
            // The row remains claimed. The dashboard must surface it for manual review.
            reviewCount++
            ec.logger.error("Could not record WhatsApp broadcast result for recipient ${pending.waContactId}",failure)
        }
    }
    ec.transaction.runUseOrBegin(30, 'WhatsApp broadcast completion failed', {
        def broadcast = ec.entity.find('zenith.erp.crm.WaBroadcast').condition('broadcastId',candidate.broadcastId)
                .condition('organizationPartyId',candidate.organizationPartyId).forUpdate(true).disableAuthz().limit(1).list().find()
        if (!(broadcast?.statusId in ['Sending','Scheduled'])) return
        def pendingCount = ec.entity.find('zenith.erp.crm.WaBroadcastRecipient').condition('broadcastId',candidate.broadcastId)
                .condition('organizationPartyId',candidate.organizationPartyId).condition('statusId','Pending')
                .disableAuthz().count()
        if (pendingCount == 0) {
            def reviewCountForBroadcast = ec.entity.find('zenith.erp.crm.WaBroadcastRecipient')
                    .condition('broadcastId',candidate.broadcastId).condition('organizationPartyId',candidate.organizationPartyId)
                    .condition('statusId','in',['Sending','NeedsReview','Rejected']).disableAuthz().count()
            broadcast.statusId = reviewCountForBroadcast ? 'NeedsReview' : 'Completed'
            broadcast.completedAt = ec.user.nowTimestamp
            broadcast.update()
        }
    })
}
