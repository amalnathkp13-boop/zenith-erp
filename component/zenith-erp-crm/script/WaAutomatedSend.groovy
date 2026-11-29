// The caller must durably claim the turn/node before invoking this script.
def requestId = UUID.nameUUIDFromBytes(groovy.json.JsonOutput.toJson([org,origin,actionId,nodeId]).getBytes('UTF-8')).toString()
def result
try {
    result = ec.resource.script('component://zenith-erp-crm/script/WhatsAppSend.groovy',null,
            [org:org,conversationId:conversationId,automatedReply:true,sendRequestId:requestId,bodyText:bodyText,
             templateId:templateId,templateValuesJson:templateValuesJson,quickReplyId:null,mediaFile:null,requireAttachment:false])
} catch (Exception ignored) { return [status:'NeedsReview',reason:'Delivery interrupted. Review the conversation before retrying.'] }
if (result?.error) return [status:'Rejected',reason:result.error.toString().take(240)]
def message = result?.waMessageId ? ec.entity.find('zenith.erp.crm.WaMessage').condition('organizationPartyId',org)
        .condition('conversationId',conversationId).condition('sendRequestId',requestId).condition('waMessageId',result.waMessageId).disableAuthz().limit(1).list().find() : null
if (message?.deliveryStatus in ['Accepted','Sent','Delivered','Read']) return [status:'Sent']
if (message?.deliveryStatus in ['Rejected','Failed']) return [status:'Rejected',reason:message.failureReason ?: 'The provider rejected the message.']
return [status:'NeedsReview',reason:'Delivery is uncertain. Review the conversation before retrying.']
