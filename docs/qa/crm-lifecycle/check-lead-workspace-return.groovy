// The drawer may restore directory searches, but cannot restore session, tenant or redirect inputs.
import groovy.json.JsonOutput

def source = new File(args ? args[0] : 'component/zenith-erp-crm/script/CrmLeadWorkspaceReturn.groovy')
def run = { value ->
    def values = [ec:[web:[requestParameters:[returnWorkspaceJson:value]]],context:[:]]
    def binding = new Binding(values)
    new GroovyShell(binding).evaluate(source)
    binding.getVariable('wsReturnParams')
}
// Blank unless the saved directory state sets them: a submitted lead value must never become a list filter.
def blank = [statusId:'',interestCategory:'',leadSourceId:'',campaignId:'',assignedToUserId:'']
def restored = run(JsonOutput.toJson([workspaceView:'mine',statusId:'LeadNew',city:'Chennai',city_op:'equals',city_ic:'true',
    pageIndex:2,pageSize:10,startDate:'2026-12-01',endDate:'2026-12-02',dashboardRange:'Y',
    organizationPartyId:'OTHER',moquiSessionToken:'ignored',redirectUrl:'https://example.test',selectedLeadId:'OTHER',_openDialog:'Other']))
assert restored == blank + [workspaceView:'mine',statusId:'LeadNew',city:'Chennai',city_op:'equals',city_ic:'true',pageIndex:'2',pageSize:'10',
    startDate:'2026-12-01',endDate:'2026-12-02',dashboardRange:'Y']
assert run('bad JSON') == blank
assert run('[]') == blank
assert run('x' * 24001) == blank
assert run(JsonOutput.toJson([searchText:[nested:'not a string'],city:'a' * 2049])) == blank
println 'PASS drawer return state preserves filters and rejects non-filter, invalid and oversized inputs'

// Pipeline restores deal filters with the same boundary, but never source/customer mutation inputs.
def pipelineSource = new File(source.parentFile, 'CrmPipelineWorkspaceReturn.groovy')
def runPipeline = { value ->
    def binding = new Binding([ec:[web:[requestParameters:[workspaceFilterJson:value]]],context:[:]])
    new GroovyShell(binding).evaluate(pipelineSource)
    binding.getVariable('pwsReturnParams')
}
assert runPipeline(JsonOutput.toJson([cohort:'won',viewMode:'list',opportunityName:'Demo',opportunityName_op:'contains',
    period:'custom',startDate:'2026-12-01',endDate:'2026-12-02',pageSize:10,
    organizationPartyId:'OTHER',sourceLeadId:'OTHER',creationMode:'lead',reusePartyId:'OTHER',moquiSessionToken:'ignored'])) ==
    [cohort:'won',viewMode:'list',opportunityName:'Demo',opportunityName_op:'contains',period:'custom',
    startDate:'2026-12-01',endDate:'2026-12-02',pageSize:'10']
assert runPipeline('bad JSON') == [:]
assert runPipeline('[]') == [:]
assert runPipeline('x' * 24001) == [:]
assert runPipeline(JsonOutput.toJson([ownerId:[nested:'not a string'],searchText:'a' * 2049])) == [:]
println 'PASS Pipeline return state preserves deal filters and rejects mutation, invalid and oversized inputs'
