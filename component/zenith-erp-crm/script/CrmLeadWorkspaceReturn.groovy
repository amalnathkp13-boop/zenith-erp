// A drawer mutation returns to read-only directory state, never to its submitted status/value fields.
import groovy.json.JsonSlurper

def input = ec.web?.requestParameters?.returnWorkspaceJson ?: ec.web?.requestParameters?.workspaceFilterJson ?: context.returnWorkspaceJson ?: context.workspaceFilterJson
// Screen parameters the drawer also submits would otherwise be passed through the redirect and filter the list
// (saving a lead as Contacted hid every other lead). Blank them; the saved directory state below puts real filters back.
wsReturnParams = [statusId:'', interestCategory:'', leadSourceId:'', campaignId:'', assignedToUserId:'']
if (!input || input.toString().length() > 24000) return
def baseFields = '''leadId firstName lastName companyName email phone mobile city regionCode countryGeoId taxRegistrationNumber
    leadSourceId campaignId sourceDetail utmSource utmMedium utmCampaign utmContent utmTerm firstTouchSourceId latestTouchSourceId
    interestCategory score assignedToUserId estimatedAmount estimatedCloseDate statusId createdDate sourceName campaignName'''.tokenize()
def allowed = ('''workspaceView searchText viewMode ownership cohort period dashboardRange startDate endDate pageIndex pageSize
    orderByField''').tokenize() as Set
baseFields.each { field -> ['', '_op','_not','_ic','_from','_thru','_period','_poffset','_pdate'].each { suffix -> allowed.add(field + suffix) } }
try {
    def parsed = new JsonSlurper().parseText(input.toString())
    if (!(parsed instanceof Map)) return
    parsed.each { key, value ->
        if (allowed.contains(key) && (value instanceof CharSequence || value instanceof Number || value instanceof Boolean)) {
            def text = value.toString()
            if (text.length() <= 2048) wsReturnParams[key] = text
        }
    }
} catch (Exception ignored) { /* Invalid state can reset filters, never bypass a mutation's authorization. */ }
