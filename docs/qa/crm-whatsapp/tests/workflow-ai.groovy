import groovy.json.JsonOutput
// Run with Groovy and groovy-json from the repository root.
def scripts = new File('component/zenith-erp-crm/script')
def evaluateScript = { name, args -> new GroovyShell(new Binding(args)).evaluate(new File(scripts,name+'.groovy')) }
def graph = [start:'route',nodes:[[id:'route',type:'branch',value:'orders',next:'delay',otherwise:'finish'],
        [id:'delay',type:'wait',value:2,next:'tag'],[id:'tag',type:'tag',value:'order',next:'finish'],[id:'finish',type:'end']]]
def validate = { candidate -> evaluateScript('WaWorkflowGraph',[graphJson:JsonOutput.toJson(candidate)]) }
assert validate(graph).nodes.size() == 4
def diagram = evaluateScript('WaWorkflowLayout',[graph:graph])
assert diagram.nodes.size() == 4 && diagram.edges.size() == 4
assert diagram.edges.every { it.toX > it.x }
assert diagram.edges*.label.containsAll(['Match','Else'])
def invalid = { block -> try { block(); assert false:'Expected rejection' } catch (IllegalArgumentException expected) {} }
invalid { validate([start:'route',nodes:graph.nodes + [graph.nodes.first()]]) }
invalid { validate([start:'route',nodes:[graph.nodes.first() + [next:'route']] + graph.nodes.tail()]) }
invalid { validate([start:'route',nodes:[graph.nodes.first() + [otherwise:'absent']] + graph.nodes.tail()]) }
invalid { validate([start:'delay',nodes:[[id:'delay',type:'wait',value:0,next:'end'],[id:'end',type:'end']]]) }
invalid { validate([start:'hook',nodes:[[id:'hook',type:'webhook',value:'https://unsafe',next:'end'],[id:'end',type:'end']]]) }
def ranked = evaluateScript('WaKnowledgeRank',[queryText:'order delivery',articles:[
        [title:'Product warranty',content:'Repairs are available.'],[title:'Order delivery',content:'Orders arrive in three days.']]])
assert ranked*.title == ['Order delivery']
assert evaluateScript('WaKnowledgeRank',[queryText:'unmatched',articles:ranked]).empty

class Record extends LinkedHashMap {
    void update() {}
    def setAll(Map values) { putAll(values); this }
    def setSequencedIdPrimary() { runId = 'generated' }
    void create() { get('saveRow').call(this) }
}
class Query {
    List rows
    Map where = [:]
    List predicates = []
    def condition(String field, def value) { where[field] = value; this }
    def condition(String field,String op,def value) { assert op == 'less-equals'; predicates << { row -> row[field] <= value }; this }
    def list() { rows.findAll { r -> where.every { k,v -> r[k] == v } && predicates.every { it(r) } } }
    def one() { list().find() }
    def disableAuthz() { this }
    def orderBy(String ignored) { this }
    def limit(int ignored) { this }
    def forUpdate(boolean ignored) { this }
}
def record = { m -> def v = new Record(); v.putAll(m); v }
def beginning = new java.sql.Timestamp(1000000000)
def now = beginning
def run = record([organizationPartyId:'org',conversationId:'thread',waMessageId:'msg',runId:'r',nodeId:'route',graphJson:JsonOutput.toJson(graph),dueAt:now,statusId:'Ready'])
def contact = record([organizationPartyId:'org',waContactId:'c',tagsJson:'[]'])
def msg = record([organizationPartyId:'org',waMessageId:'msg',conversationId:'thread',bodyText:'Orders please',direction:'Inbound'])
def thread = record([organizationPartyId:'org',conversationId:'thread',waContactId:'c'])
def counter = record([organizationPartyId:'org',conversationId:'thread',reservedCount:3,handedOff:'N'])
def config = record([organizationPartyId:'org',botEnabled:'Y',maxReplies:3])
def turn = record([organizationPartyId:'org',conversationId:'thread',waMessageId:'msg',statusId:'Ready'])
def data = [WaWorkflow:[],WaWorkflowRun:[run],WaConversation:[thread],WaContact:[contact],WaMessage:[msg],WaAiConfig:[config],WaAiThread:[counter],WaAiTurn:[turn]]
def ec = [entity:[find:{ String id -> new Query(rows:data[id.tokenize('.').last()]) }],transaction:[runUseOrBegin:{ seconds,label,block -> block() }],
        resource:[script:{ path, method, args -> null }],user:[nowTimestamp:now]]
def dispatch = { evaluateScript('WaWorkflowDispatch',[ec:ec]) }
dispatch(); assert run.nodeId == 'delay'
dispatch(); assert run.nodeId == 'tag' && run.dueAt.time == beginning.time + 120000L
dispatch(); assert contact.tagsJson == '[]'
ec.user.nowTimestamp = run.dueAt
dispatch(); assert contact.tagsJson == '["order"]' && run.nodeId == 'finish'
dispatch(); assert run.statusId == 'Completed'
run.nodeId='route'; run.statusId='Ready'; msg.bodyText='Something else'
dispatch(); assert run.nodeId == 'finish'
msg.organizationPartyId='other'; msg.bodyText='orders'; run.nodeId='route'
dispatch(); assert run.nodeId == 'finish'
msg.organizationPartyId='org'
evaluateScript('WaAiDispatch',[ec:ec]); assert turn.statusId == 'Handoff' && counter.handedOff == 'Y' && counter.reservedCount == 3
thread.botPaused='N'; counter.handedOff='N'; counter.reservedCount=0; turn.statusId='Ready'; msg.bodyText='Please get a human'
evaluateScript('WaAiDispatch',[ec:ec]); assert turn.statusId == 'Handoff' && counter.reservedCount == 0
thread.assignedToUserId='staff'; turn.statusId='Ready'
evaluateScript('WaAiDispatch',[ec:ec]); assert turn.statusId == 'Skipped'
thread.assignedToUserId = null; thread.botPaused = 'Y'; turn.statusId = 'Ready'
evaluateScript('WaAiDispatch',[ec:ec]); assert turn.statusId == 'Skipped'
thread.botPaused = 'N'; counter.handedOff = 'N'
// Schedule once and commit the exact graph revision on the run.
data.WaWorkflow << record([workflowId:'schedule',organizationPartyId:'org',triggerType:'Scheduled',isActive:'Y',
        scheduleAt:beginning,targetConversationId:'thread',graphJson:JsonOutput.toJson(graph)])
ec.entity.makeValue = { name ->
    def entity = name.tokenize('.').last()
    record([saveRow:{ value -> data[entity] << value }])
}
dispatch()
assert data.WaWorkflow.first().isActive == 'N'
def scheduled = data.WaWorkflowRun.find { it.workflowId == 'schedule' }
assert scheduled && scheduled.graphJson == JsonOutput.toJson(graph)
data.WaWorkflow.first().graphJson = '{}'
dispatch()
assert data.WaWorkflowRun.count { it.workflowId == 'schedule' } == 1
assert scheduled.statusId == 'Completed'
// No configured destination leaves a durable review state and never repeats the webhook.
run.nodeId = 'notify'; run.statusId = 'Ready'; run.dueAt = beginning
run.graphJson = JsonOutput.toJson([start:'notify',nodes:[[id:'notify',type:'webhook',value:'UNCONFIGURED_TEST_ALIAS',next:'done'],[id:'done',type:'end']]])
dispatch(); assert run.statusId == 'NeedsReview'
dispatch(); assert run.statusId == 'NeedsReview' && run.nodeId == 'notify'
// Exercise a branch -> wait -> shared sender chain and inspect the durable claim inside the sender.
def sendGraph = [start:'route',nodes:[[id:'route',type:'branch',value:'order',next:'hold',otherwise:'end'],
        [id:'hold',type:'wait',value:1,next:'respond'],[id:'respond',type:'reply',value:'Your order is ready.',next:'end'],[id:'end',type:'end']]]
assert validate(sendGraph).nodes.size() == 4
invalid { validate([start:'r',nodes:[[id:'r',type:'reply',value:' ',next:'end'],[id:'end',type:'end']]]) }
def templateGraph = [start:'t',nodes:[[id:'t',type:'template',value:'tpl1',parameters:'{"body.1":"$name"}',next:'end'],[id:'end',type:'end']]]
assert validate(templateGraph).nodes.t.type == 'template'
invalid { validate([start:'t',nodes:[templateGraph.nodes.first() + [parameters:'[1]'],templateGraph.nodes.last()]]) }
def claims = []
def simulation = 'Accepted'
ec.resource.script = { path, method, args ->
    if (path.endsWith('WaAutomatedSend.groovy')) return evaluateScript('WaAutomatedSend',args + [ec:ec])
    if (!path.endsWith('WhatsAppSend.groovy')) return
    assert run.statusId == 'NeedsReview' && args.automatedReply
    claims << args
    if (simulation == 'Window') return [error:'The 24-hour reply window has closed.']
    def sentId = 'out'+claims.size()
    data.WaMessage << record([waMessageId:sentId,conversationId:'thread',organizationPartyId:'org',sendRequestId:args.sendRequestId,deliveryStatus:simulation])
    return [waMessageId:sentId]
}
msg.bodyText = 'order'; run.graphJson = JsonOutput.toJson(sendGraph); run.nodeId='route'; run.dueAt=beginning; run.statusId='Ready'
dispatch(); dispatch(); assert claims.empty && run.nodeId == 'respond'
dispatch(); assert claims.empty
ec.user.nowTimestamp = run.dueAt
dispatch(); assert run.nodeId == 'end' && run.failureReason == null && claims*.bodyText == ['Your order is ready.']
dispatch(); assert run.statusId == 'Completed' && claims.size() == 1
run.nodeId='respond'; run.statusId='Ready'; simulation='Window'
dispatch(); assert run.statusId == 'Rejected' && run.failureReason.contains('24-hour') && claims[0].sendRequestId == claims[1].sendRequestId
run.statusId='Ready'; thread.botPaused='Y'; dispatch(); assert run.statusId == 'Handoff' && claims.size() == 2
thread.botPaused='N'; run.graphJson=JsonOutput.toJson(templateGraph); run.statusId='Ready'; run.nodeId='t'; simulation='NeedsReview'
dispatch(); assert run.statusId == 'NeedsReview' && claims.last().templateId == 'tpl1' && claims.last().templateValuesJson.contains('$name')
dispatch(); assert claims.size() == 3
println 'Workflow validation, branch, wait/resume, tag, organization isolation, knowledge ranking, bot cap and human handoff passed.'
