import groovy.json.JsonSlurper
import groovy.json.JsonOutput
def flow = ec.entity.find('zenith.erp.crm.WaWorkflow').condition('organizationPartyId',waWrite.activeOrg).condition('workflowId',workflowId).forUpdate(true).limit(1).list().find()
if (!flow || flow.isActive == 'Y') { ec.message.addError('Pause the workflow to edit its nodes.'); return }
def graph = new JsonSlurper().parseText(flow.graphJson)
if (nodeType == 'template' && operation != 'Remove') {
    if (!nodeTemplateId || !ec.entity.find('zenith.erp.crm.WaTemplate').condition('organizationPartyId',waWrite.activeOrg)
            .condition('templateId',nodeTemplateId).condition('approvalStatus','APPROVED').condition('isSendable','Y').limit(1).list().find()) {
        ec.message.addError('Choose an approved template from this organization.'); return
    }
    nodeValue = nodeTemplateId
}
def node = graph.nodes.find { it.id == nodeId }
if (operation == 'Insert') {
    def parent = graph.nodes.find { it.id == parentId }
    if (node || !(connector in ['start','next','otherwise']) ||
            (connector != 'start' && (!parent || !parent[connector]))) { ec.message.addError('Choose a unique node ID and a connected insertion point.'); return }
    def previous = connector == 'start' ? graph.start : parent[connector]
    node = [id:nodeId,type:nodeType,value:nodeValue,next:previous]
    if (nodeType == 'branch') node.otherwise = previous
    graph.nodes.add(node)
    if (connector == 'start') graph.start = nodeId
    else parent[connector] = nodeId
} else if (operation == 'Update' && node) {
    node.type = nodeType; node.value = nodeValue; node.next = nextId; node.otherwise = otherwiseId
} else if (operation == 'Remove' && node && node.next) {
    graph.nodes.remove(node)
    if (graph.start == nodeId) graph.start = node.next
    graph.nodes.each { entry ->
        if (entry.next == nodeId) entry.next = node.next
        if (entry.otherwise == nodeId) entry.otherwise = node.next
    }
} else { ec.message.addError('Choose an existing node and a valid edit.'); return }
if (operation != 'Remove' && node != null) node.parameters = nodeType == 'template' ? nodeTemplateValues : null
def updated = JsonOutput.toJson(graph)
try { ec.resource.script('component://zenith-erp-crm/script/WaWorkflowGraph.groovy',null,[graphJson:updated]) }
catch (IllegalArgumentException invalid) { ec.message.addError(invalid.message); return }
flow.graphJson = updated; flow.update()
