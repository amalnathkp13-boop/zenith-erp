// Execute inside an initialized disposable Moqui factory with fixture.xml loaded; no HTTP or production access.
import org.moqui.Moqui
import groovy.json.JsonOutput
assert System.getProperty('sales.qa.disposable') == 'true'
def ec=Moqui.getExecutionContext()
assert ec.user.username == 'sales.qa'
def call = { name, fields -> ec.service.sync().name(name).parameters(fields).disableAuthz().call() }
def org='SALES_QA_A'
def query = { entity -> ec.entity.find(entity).disableAuthz() }
['quote':'QUOTATION','order':'SALES_ORDER'].each { kind,type ->
    [false,true].each { fail ->
        def before=query('zenith.erp.base.SystemSequence').condition('organizationPartyId',org).condition('sequenceType',type).one().nextValue
        def count=query('mantle.order.OrderPart').condition('vendorPartyId',org).count()
        boolean began=ec.transaction.begin()
        def created
        try {
            created=call('mantle.order.OrderServices.create#Order',[orderName:'Synthetic walk-in regression',documentType:type,
                entryDate:ec.user.nowTimestamp,statusId:kind=='quote' ? 'OrderProposed' : 'OrderPlaced',currencyUomId:'INR',vendorPartyId:org,
                facilityId:kind=='order' ? 'SALES_QA_FAC_A' : null,isReverseCharge:'N',isExport:'N',isSezSupply:'N'])
            assert !ec.message.hasError():ec.message.errorsString
            def number=call('zenith.base.SequenceServices.get#NextSequence',[organizationPartyId:org,sequenceType:type])
            call('update#mantle.order.OrderHeader',[orderId:created.orderId,displayId:number.sequenceValue,zenithDocNumber:number.sequenceValue])
            call('zenith.sales.SalesWorkspaceServices.save#Document',[orderId:created.orderId,workspaceJson:JsonOutput.toJson([
                kind:kind,details:[walkInName:'Synthetic walk-in without GSTIN',customerState:'27',gstin:''],
                lines:[[productId:'SALES_QA_PROD_A',description:'Synthetic product',quantity:fail ? '0' : '2',rate:'100',discount:'10',gst:'18']]])])
            assert ec.message.hasError() == fail:ec.message.errorsString
            if (fail) ec.transaction.rollback(began,'Expected rejected Sales draft',null) else ec.transaction.commit(began)
        } catch (Throwable t) {ec.transaction.rollback(began,'Sales regression failed',t);throw t}
        ec.message.clearErrors()
        def after=query('zenith.erp.base.SystemSequence').condition('organizationPartyId',org).condition('sequenceType',type).one().nextValue
        assert after == before + (fail ? 0 : 1)
        assert query('mantle.order.OrderPart').condition('vendorPartyId',org).count() == count + (fail ? 0 : 1)
        if (!fail) {
            def part=query('mantle.order.OrderPart').condition('orderId',created.orderId).one()
            assert !part.customerPartyId
            def line=query('mantle.order.OrderItem').condition('orderId',created.orderId).condition('itemTypeEnumId','ItemProduct').one()
            def header=query('mantle.order.OrderHeader').condition('orderId',created.orderId).one()
            assert line.taxableAmount == 180G && line.totalTaxAmount == 32.40G && (line.igstAmount ?: 0) == 0
            assert header.grandTotal == 212.40G
        }
    }
}
// Initial options are bounded; search can find a permitted customer outside that initial set.
(1..105).each { n ->
    def id='SALES_QA_SEARCH_'+n.toString().padLeft(3,'0')
    call('create#mantle.party.Party',[partyId:id,partyTypeEnumId:'PtyPerson',ownerPartyId:org])
    call('create#mantle.party.Person',[partyId:id,firstName:'Search fixture',lastName:n.toString()])
    call('create#mantle.party.PartyRole',[partyId:id,roleTypeId:'Customer'])
}
def context=new Binding([_salesOrgId:org,ec:[entity:ec.entity,user:ec.user,web:[request:[servletPath:'/apps',requestURI:'/apps/zenith/sales/CreateQuotation']]]])
new GroovyShell(context).evaluate(new File('component/zenith-erp-sales/script/SalesWorkspaceCommon.groovy'))
def initial=context.salesCustomerQuery.call().list()
assert initial.size() == 100 && !initial*.partyId.contains('SALES_QA_CUST_A')
def found=context.salesCustomerQuery.call('SALES_QA_CUST_A',25).list()
assert found*.partyId == ['SALES_QA_CUST_A']
assert !context.salesCustomerQuery.call('SALES_QA_CUST_B',25).list()
assert context.salesCustomerOptions.call(found,true)[0].name.contains('Sales QA A')
def filters = { values ->
    def binding = new Binding([_salesOrgId:org,registerTerm:''])
    def proxy=[entity:ec.entity,user:ec.user,l10n:ec.l10n,
        web:[parameters:values,request:[servletPath:'/apps',requestURI:'/apps/zenith/sales/FindQuotation']]]
    proxy.resource=[script:{ String uri, Object ignored -> assert uri.endsWith('SalesWorkspaceCommon.groovy'); new GroovyShell(binding).evaluate(new File('component/zenith-erp-sales/script/SalesWorkspaceCommon.groovy')) }]
    binding.setVariable('ec',proxy)
    new GroovyShell(binding).evaluate(new File('component/zenith-erp-sales/script/SalesQuotationFilters.groovy'))
    binding
}
def filtered=filters([filterTotalFrom:'0',filterDateTo:'2026-07-31',filterCustomer:'SALES_QA_CUST_A'])
assert !filtered.registerFilterErrors
assert filtered.registerFilterValues.filterDateFrom == '2026-05-03'
assert filtered.registerFilterCustomers*.id.contains('SALES_QA_CUST_A')
assert filters([filterTotalFrom:'0',filterDateFrom:'2024-01-01',filterDateTo:'2026-07-31']).registerFilterErrors
assert filters([filterDateFrom:'not-a-date']).registerFilterErrors
assert filters([filterDateFrom:'2026-08-01',filterDateTo:'2026-07-31']).registerFilterErrors
println 'PASS: real saved walk-in quotation/order without GSTIN, canonical discount/GST totals, rejected-save rollback of document and sequence, bounded initial customers and owned remote search.'
