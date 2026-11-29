import groovy.json.JsonOutput
import groovy.json.JsonSlurper
import java.net.http.*
import java.time.Duration
def find = { name, org -> ec.entity.find('zenith.erp.crm.' + name).condition('organizationPartyId',org).disableAuthz() }
def now = ec.user.nowTimestamp
def tx = { block -> ec.transaction.runUseOrBegin(30, 'Workflow transaction failed',block) }
ec.entity.find('zenith.erp.crm.WaWorkflow').condition('triggerType','Scheduled').condition('isActive','Y')
        .condition('scheduleAt','less-equals',now).orderBy('scheduleAt').limit(25).disableAuthz().list().each { item ->
    tx {
        def flow = find('WaWorkflow',item.organizationPartyId).condition('workflowId',item.workflowId).forUpdate(true).limit(1).list().find()
        if (flow?.isActive != 'Y' || flow.triggerType != 'Scheduled' || flow.scheduleAt > now) return
        def run = ec.entity.makeValue('zenith.erp.crm.WaWorkflowRun').setAll([organizationPartyId:flow.organizationPartyId,
                workflowId:flow.workflowId,conversationId:flow.targetConversationId,graphJson:flow.graphJson,
                nodeId:new JsonSlurper().parseText(flow.graphJson).start,statusId:'Ready',dueAt:now,updatedAt:now])
        run.setSequencedIdPrimary(); run.create()
        flow.isActive = 'N'; flow.update()
    }
}
ec.entity.find('zenith.erp.crm.WaWorkflowRun').condition('statusId','Ready').condition('dueAt','less-equals',now)
        .orderBy('dueAt,runId').limit(50).disableAuthz().list().each { item ->
    def org = item.organizationPartyId
    def locked = { find('WaWorkflowRun',org).condition('runId',item.runId).forUpdate(true).limit(1).list().find() }
    def action = tx {
        def run = locked()
        if (run?.statusId != 'Ready' || run.dueAt > now) return null
        def thread = find('WaConversation',org).condition('conversationId',run.conversationId).limit(1).list().find()
        def contact = thread ? find('WaContact',org).condition('waContactId',thread.waContactId).forUpdate(true).limit(1).list().find() : null
        def graph = new JsonSlurper().parseText(run.graphJson)
        def node = graph.nodes.find { it.id == run.nodeId }
        run.updatedAt = now
        if (!contact || !node) { run.failureReason = 'Contact or graph node unavailable.'; run.statusId = 'NeedsReview'; run.update(); return null }
        if (thread.botPaused == 'Y' || thread.assignedToUserId || find('WaAiThread',org).condition('conversationId',thread.conversationId).limit(1).list().find()?.handedOff == 'Y') {
            run.statusId = 'Handoff'; run.failureReason = 'Human takeover stopped this workflow.'; run.update(); return null
        }
        def next = node.next
        switch (node.type) {
            case 'end': run.statusId = 'Completed'; break
            case 'wait': run.dueAt = new java.sql.Timestamp(now.time + node.value.toString().toLong() * 60000L); break
            case 'branch':
                def message = run.waMessageId ? find('WaMessage',org).condition('waMessageId',run.waMessageId).condition('conversationId',run.conversationId).limit(1).list().find() : null
                next = message?.bodyText?.toLowerCase(Locale.ROOT)?.contains(node.value.trim().toLowerCase(Locale.ROOT)) ? node.next : node.otherwise
                break
            case 'tag':
                def tags = new JsonSlurper().parseText(contact.tagsJson ?: '[]')
                if (!(tags instanceof List) || (!tags.contains(node.value.trim()) && tags.size() >= 30)) {
                    run.statusId = 'NeedsReview'; run.failureReason = 'Contact tags are malformed or the tag limit was reached.'; run.update(); return null
                }
                if (!tags.contains(node.value.trim())) { tags.add(node.value.trim()); contact.tagsJson = JsonOutput.toJson(tags); contact.update() }
                break
            case 'reply':
            case 'template':
                run.statusId = 'NeedsReview'; run.failureReason = 'Send claimed. Review delivery if interrupted.'; run.update()
                return [kind:'message',nodeId:node.id,next:next,parameters:[org:org,conversationId:thread.conversationId,
                        origin:'workflow',actionId:run.runId,nodeId:node.id,bodyText:node.type == 'reply' ? node.value : null,
                        templateId:node.type == 'template' ? node.value : null,templateValuesJson:node.parameters]]
            case 'webhook':
                // Commit an ambiguous state before network I/O. A crash never repeats a POST.
                run.statusId = 'NeedsReview'; run.failureReason = 'Webhook not confirmed. Check the configured destination and delivery.'; run.update()
                return [alias:node.value,next:next,body:[organizationPartyId:org,conversationId:thread.conversationId,
                        workflowId:run.workflowId,runId:run.runId,nodeId:node.id]]
        }
        run.nodeId = next; run.update(); return null
    }
    if (!action) return
    if (action.kind == 'message') {
        def outcome = ec.resource.script('component://zenith-erp-crm/script/WaAutomatedSend.groovy',null,action.parameters)
        tx {
            def run = locked()
            if (run?.statusId != 'NeedsReview' || run.nodeId != action.nodeId) return
            if (outcome.status == 'Sent') { run.nodeId = action.next; run.statusId = 'Ready' }
            else run.statusId = outcome.status
            run.failureReason = outcome.reason; run.updatedAt = ec.user.nowTimestamp; run.update()
        }
        return
    }
    def webhook = action
    // The exact HTTPS destination is provisioned per organization by the deployment operator.
    def orgKey = org.getBytes('UTF-8').encodeHex().toString().toUpperCase(Locale.ROOT)
    def address = System.getenv('ZENITH_WA_WEBHOOK_' + orgKey + '_' + webhook.alias)
    if (!address) return
    try {
        def uri = new URI(address)
        if (uri.scheme != 'https' || !uri.host || uri.userInfo || uri.fragment) return
        def req = HttpRequest.newBuilder(uri).timeout(Duration.ofSeconds(8)).header('Content-Type','application/json')
                .POST(HttpRequest.BodyPublishers.ofString(JsonOutput.toJson(webhook.body))).build()
        def result = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(4)).followRedirects(HttpClient.Redirect.NEVER)
                .build().send(req,HttpResponse.BodyHandlers.discarding())
        if (result.statusCode() in 200..299) tx {
            def run = locked()
            if (run?.statusId == 'NeedsReview' && run.nodeId == webhook.body.nodeId) {
                run.nodeId = webhook.next; run.statusId = 'Ready'; run.failureReason = null; run.update()
            }
        }
    } catch (Exception ignored) { ec.logger.warn('Workflow webhook delivery requires review for run ' + item.runId) }
}
ec.resource.script('component://zenith-erp-crm/script/WaAiDispatch.groovy',null,[:])
