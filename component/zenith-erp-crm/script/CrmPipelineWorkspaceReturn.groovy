// Pipeline mutations restore only sanitized read-only filters, never tenant, session, source or redirect inputs.
import groovy.json.JsonSlurper

def input = ec.web?.requestParameters?.returnWorkspaceJson ?: ec.web?.requestParameters?.workspaceFilterJson ?: context.returnWorkspaceJson ?: context.workspaceFilterJson
pwsReturnParams = [:]
if (!input || input.toString().length() > 24000) return
def baseFields = '''salesOpportunityId opportunityName accountPartyId accountName estimatedAmount currencyUomId estimatedProbability
    estimatedCloseDate opportunityStageId pipelineId assignedToUserId expectedRevenue wonDate leadSourceId campaignId
    lostDate lostReason leadId stageName stageSequence'''.tokenize()
def allowed = ('''searchText viewMode ownerId cohort unstaged period dashboardRange startDate endDate pageIndex pageSize
    orderByField''').tokenize() as Set
baseFields.each { field -> ['', '_op','_not','_ic','_from','_thru','_period','_poffset','_pdate'].each { suffix -> allowed.add(field + suffix) } }
try {
    def parsed = new JsonSlurper().parseText(input.toString())
    if (!(parsed instanceof Map)) return
    parsed.each { key, value ->
        if (allowed.contains(key) && (value instanceof CharSequence || value instanceof Number || value instanceof Boolean)) {
            def text = value.toString()
            if (text.length() <= 2048) pwsReturnParams[key] = text
        }
    }
} catch (Exception ignored) { /* Invalid state can reset filters, never bypass a mutation's authorization. */ }
