import java.sql.Timestamp
import java.time.LocalDate
import java.time.ZoneId
import java.text.DecimalFormat
import javax.xml.parsers.DocumentBuilderFactory

// Execute the production report actions against deterministic records, without opening a database.
def screen = DocumentBuilderFactory.newInstance().newDocumentBuilder().parse(new File('runtime/component/zenith-erp-crm/screen/zenith/crm/Crm/Reports.xml'))
def nodes = screen.getElementsByTagName('script')
def calculations = (0..<nodes.length).collect { nodes.item(it).textContent }.join('\n')
['Asia/Kolkata', 'America/New_York'].each { zoneName ->
    def zone = ZoneId.of(zoneName)
    def today = LocalDate.of(2026, 12, 5)
    def stamp = { day -> Timestamp.from(day.atStartOfDay(zone).toInstant()) }
    def leads = [0, 89, 90, -1].collect { offset ->
        [leadId:'lead' + offset, createdDate:stamp(today.minusDays(offset)), statusId:'LeadQualified']
    }
    def opportunities = ['INR', 'USD'].collect { code ->
        [salesOpportunityId:code, opportunityName:code, opportunityStageId:'SoProspecting',
         estimatedCloseDate:code=='INR' ? stamp(today) : java.sql.Date.valueOf(today), estimatedAmount:100G,
         estimatedProbability:0.5G, currencyUomId:code, lastUpdatedStamp:stamp(today),
         pipelineId:code == 'USD' ? 'GrowthPipeline' : null]
    }
    def variables = [
        period:'90', sourceId:'', campaignId:'', pipelineId:'', sourceCatalogue:[], campaigns:[],
        allLeads:leads, allOpportunities:opportunities, allActivities:[], stageSettings:[],
        stages:[[opportunityStageId:'SoProspecting',description:'Prospecting',label:'Prospecting',sequenceNum:1]],
        leadStatuses:[[statusId:'LeadQualified',description:'Qualified']],
        ec:[user:[timeZone:TimeZone.getTimeZone(zone),nowTimestamp:stamp(today).time + 43200000L],
            l10n:[format:{ value, pattern -> new DecimalFormat(pattern).format(value) }],
            web:[request:[requestURI:'/apps/zenith/Crm/Reports']]]
    ]
    variables.ec.user.nowTimestamp = new Timestamp(variables.ec.user.nowTimestamp)
    def binding = new Binding(variables)
    new GroovyShell(binding).evaluate(calculations)
    assert binding.filteredLeads*.leadId as Set == ['lead0','lead89'] as Set
    assert binding.reportQualifiedCount == 2
    assert binding.reportLeadPeriod == [period:'custom', startDate:today.minusDays(89).toString(), endDate:today.toString()]
    assert binding.forecastRows*.currency as Set == ['INR','USD'] as Set
    assert binding.pipelineTotal.contains('INR 100.00') && binding.pipelineTotal.contains('USD 100.00')
    assert binding.winRate == null
    assert binding.reportActivityTypes.isEmpty()

    binding.period = 'month'
    new GroovyShell(binding).evaluate(calculations)
    assert binding.filteredLeads*.leadId as Set == ['lead0','lead-1'] as Set
    binding.period = 'all'
    new GroovyShell(binding).evaluate(calculations)
    assert binding.filteredLeads.size() == 4
    binding.pipelineId = 'DefaultPipeline'
    new GroovyShell(binding).evaluate(calculations)
    assert binding.filteredOpps*.salesOpportunityId == ['INR']
    assert binding.forecastRows*.currency == ['INR']
    binding.pipelineId = 'GrowthPipeline'
    new GroovyShell(binding).evaluate(calculations)
    assert binding.filteredOpps*.salesOpportunityId == ['USD']
    assert binding.forecastRows*.currency == ['USD']
    println 'PASS report period boundaries, empty outcomes and separate currencies: ' + zoneName
}
