// Invoked only from verified inbound ingestion, after the message is persisted.
import groovy.json.JsonSlurper
def findRow = { name -> ec.entity.find('zenith.erp.crm.' + name).condition('organizationPartyId',org).disableAuthz() }
def message = findRow('WaMessage').condition('waMessageId',waMessageId).condition('direction','Inbound').limit(1).list().find()
if (!message) return
def thread = findRow('WaConversation').condition('conversationId',message.conversationId).limit(1).list().find()
if (!thread || thread.botPaused == 'Y' || thread.assignedToUserId || findRow('WaAiThread').condition('conversationId',thread.conversationId).limit(1).list().find()?.handedOff == 'Y') return
findRow('WaWorkflow').condition('isActive','Y').condition('triggerType','Inbound').list().each { flow ->
    def run = ec.entity.makeValue('zenith.erp.crm.WaWorkflowRun').setAll([organizationPartyId:org,workflowId:flow.workflowId,
            conversationId:thread.conversationId,waMessageId:waMessageId,graphJson:flow.graphJson,nodeId:new JsonSlurper().parseText(flow.graphJson).start,
            statusId:'Ready',dueAt:ec.user.nowTimestamp,updatedAt:ec.user.nowTimestamp])
    run.setSequencedIdPrimary(); run.create()
}
if (message.bodyText && !thread.assignedToUserId && findRow('WaAiConfig').limit(1).list().find()?.botEnabled == 'Y') {
    ec.entity.makeValue('zenith.erp.crm.WaAiTurn').setAll([organizationPartyId:org,conversationId:thread.conversationId,
            waMessageId:waMessageId,statusId:'Ready',createdAt:ec.user.nowTimestamp]).create()
}
