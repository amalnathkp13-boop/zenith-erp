def org = waWrite.activeOrg
def find = { name -> ec.entity.find('zenith.erp.crm.' + name).condition('organizationPartyId',org) }
def invalid = { String msg -> throw new IllegalArgumentException(msg) }
if (!title?.trim() || title.size() > 120 || !(triggerType in ['Inbound','Scheduled']) || !(isActive in ['Y','N']))
    invalid('Enter a title, trigger and status.')
if (triggerType == 'Scheduled' && (!scheduleAt || (isActive == 'Y' && scheduleAt <= ec.user.nowTimestamp) ||
        !targetConversationId || !find('WaConversation').condition('conversationId',targetConversationId).limit(1).list().find()))
    invalid('Choose a future schedule and a conversation in this organization.')
def row = workflowId ? find('WaWorkflow').condition('workflowId',workflowId).forUpdate(true).limit(1).list().find() : null
if (workflowId && !row) invalid('Workflow unavailable.')
graphJson = graphJson ?: row?.graphJson ?: '{"start":"done","nodes":[{"id":"done","type":"end"}]}'
try { ec.resource.script('component://zenith-erp-crm/script/WaWorkflowGraph.groovy',null,[graphJson:graphJson]) }
catch (IllegalArgumentException badGraph) { ec.message.addError(badGraph.message); return }
def values = [organizationPartyId:org,title:title.trim(),triggerType:triggerType,isActive:isActive,graphJson:graphJson,
              scheduleAt:triggerType == 'Scheduled' ? scheduleAt : null,targetConversationId:triggerType == 'Scheduled' ? targetConversationId : null]
if (row) { row.setAll(values); row.update() }
else { row = ec.entity.makeValue('zenith.erp.crm.WaWorkflow').setAll(values); row.setSequencedIdPrimary(); row.create() }
