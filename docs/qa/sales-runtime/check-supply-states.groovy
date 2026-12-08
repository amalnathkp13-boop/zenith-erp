// Offline integration regression. See supply-state-resolution.md for prerequisites.
import org.moqui.Moqui
import org.moqui.impl.context.ExecutionContextFactoryImpl
import org.moqui.impl.actions.XmlAction
import org.moqui.util.MNode

assert Boolean.getBoolean('sales.qa.disposable')
def runtimeRoot=new File(System.getenv('REVIEW_QA_RUNTIME')).canonicalFile
assert new File(runtimeRoot,'runtime/db/h2/sales-state-qa.mv.db').isFile()
System.setProperty('moqui.runtime',new File(runtimeRoot,'runtime').path)
System.setProperty('moqui.conf','conf/SalesStateQaConf.xml')
def factory=new ExecutionContextFactoryImpl(new File(runtimeRoot,'runtime').path,'conf/SalesStateQaConf.xml')
Moqui.dynamicInit(factory)
int exitCode=1
try {
    def ec=factory.executionContext

    def connection=ec.entity.getConnection('transactional')
    try { assert connection.metaData.URL.contains('sales-state-qa') } finally {connection.close()}
    assert ec.user.loginUser('pos.qa',System.getenv('REVIEW_QA_PASSWORD'))
    assert ec.user.getPreference('ACTIVE_ORGANIZATION')=='POS_QA_A'
    assert !ec.user.isInGroup('ADMIN')
    // Standalone execution has no parent screen artifact; explicit service ownership checks still run.
    ec.artifactExecution.disableAuthz()
    def entities=['mantle.product.Product','mantle.product.asset.Asset','mantle.product.asset.AssetDetail',
        'mantle.order.OrderHeader','mantle.order.OrderItem','mantle.order.OrderItemBilling',
        'mantle.account.invoice.Invoice','mantle.shipment.Shipment','mantle.party.contact.ContactMech',
        'mantle.party.contact.PostalAddress','mantle.party.contact.PartyContactMech']
    def totals={->entities.collectEntries {[(it):ec.entity.find(it).count()]}}
    def before=totals()
    def get={entity,key->ec.entity.find(entity).condition(key).useCache(false).one()}
    def call={name,params->
        def out=ec.service.sync().name(name).parameters(params).call()
        assert !ec.message.hasError():ec.message.errorsString
        out
    }
    def seller='POS_QA_A',customer='WALKIN_POS_QA_A'
    def clearSeller={->
        ['zenith.erp.tax.TaxRegistration','zenith.erp.india.IndiaGstin'].each {entity->ec.entity.find(entity).condition('partyId',seller).list().each {it.delete()}}
        ec.entity.find('zenith.erp.india.IndiaGstConfig').condition('organizationPartyId',seller).list().each {it.delete()}
        ec.entity.find('mantle.party.contact.PartyContactMech').condition('partyId','in',[seller,customer]).condition('contactMechPurposeId','PostalPrimary').list().each {it.delete()}
    }
    def address={party,geoId,expired=false->
        if(!get('moqui.basic.Geo',[geoId:geoId])) {
            def geo=MNode.parse(ec.resource.getLocationReference('component://mantle-udm/data/GeoIndData.xml')).children('Geo').find {it.attribute('geoId')==geoId}
            assert geo
            ec.entity.makeValue('moqui.basic.Geo').setAll(geo.attributes).create()
        }
        def id=call('create#mantle.party.contact.ContactMech',[contactMechTypeEnumId:'CmtPostalAddress']).contactMechId
        call('create#mantle.party.contact.PostalAddress',[contactMechId:id,stateProvinceGeoId:geoId,countryGeoId:'IND'])
        call('create#mantle.party.contact.PartyContactMech',[partyId:party,contactMechId:id,contactMechPurposeId:'PostalPrimary',fromDate:new java.sql.Timestamp(ec.user.nowTimestamp.time-86400000),thruDate:expired?new java.sql.Timestamp(ec.user.nowTimestamp.time-1000):null])
    }
    def tax={params=[:]->ec.service.sync().name('zenith.india.IndiaTaxServices.calculate#Tax').parameters([
        organizationPartyId:seller,customerPartyId:customer,resolveSalesSupplyStates:'Y',items:[[productId:'POS_QA_A_P18',quantity:4G,unitAmount:get('mantle.product.Product',[productId:'POS_QA_A_P18']).mrpAmount]]]+params).call()}
    def assertTax={out,names->assert !ec.message.hasError():ec.message.errorsString; assert out.taxedItems.first().taxBreakdowns*.taxName==names}
    def scenario={name,body->
        def tx=ec.transaction.begin(null)
        try {body();assert !ec.message.hasError():ec.message.errorsString;println 'PASS '+name}
        finally {ec.transaction.rollback(tx,'Discard isolated INV-INT-005 scenario',null);ec.message.clearErrors()}
    }
    scenario('seller primary address resolves without tax registration; walk-in retains local GST') {
        clearSeller();address(seller,'IND_TN');assertTax(tax(),['CGST','SGST'])
    }
    scenario('customer primary address selects interstate IGST rather than seller fallback') {
        clearSeller();address(seller,'IND_TN');address(customer,'IND_KA');assertTax(tax(),['IGST'])
    }
    scenario('direct invoices, item addition and draft refresh use the same interstate GST as orders') {
        clearSeller()
        address(seller,'IND_TN')
        address(customer,'IND_KA')
        def invoiceInput=[organizationPartyId:seller,customerPartyId:customer,currencyUomId:'INR']
        def item=[productId:'POS_QA_A_P18',quantity:1G,unitAmount:100G]
        def order=call('mantle.order.OrderServices.create#Order',[orderName:'INVINT005_QA interstate order',
            documentType:'SALES_ORDER',statusId:'OrderPlaced',currencyUomId:'INR',
            vendorPartyId:seller,customerPartyId:customer,facilityId:'POS_QA_A_FAC']).orderId
        def part=ec.entity.find('mantle.order.OrderPart').condition('orderId',order).one().orderPartSeqId
        def line=call('zenith.sales.SalesLineServices.get#CatalogOrderLineTax',
            item+[orderId:order,orderPartSeqId:part]).lineFields
        assert line.igstAmount==18G && line.cgstAmount==0G && line.sgstAmount==0G

        def direct=call('zenith.sales.SalesInvoiceServices.create#SalesInvoice',invoiceInput+[items:[item]]).invoiceId
        def draft=call('zenith.sales.SalesInvoiceServices.create#SalesInvoiceHeader',invoiceInput).invoiceId
        call('zenith.sales.SalesInvoiceServices.add#InvoiceItem',item+[invoiceId:draft])
        for (def id in [direct,draft]) {
            call('zenith.sales.SalesLineServices.refresh#DraftInvoiceTaxes',[invoiceId:id])
            def saved=ec.entity.find('mantle.account.invoice.InvoiceItem').condition('invoiceId',id).one()
            assert saved.igstAmount==line.igstAmount && saved.cgstAmount==0G && saved.sgstAmount==0G:saved
            def breakdown=ec.entity.find('zenith.erp.tax.TaxLineDetail').condition('referenceType','InvoiceItem')
                    .condition('referenceId',id).list()
            assert breakdown*.taxName==['IGST']
        }
    }
    scenario('zero-rated SEZ ignores conflicting primary buyer addresses') {
        clearSeller();address(seller,'IND_TN');address(customer,'IND_TN');address(customer,'IND_KA')
        assertTax(tax([isSezSupply:'Y']),[])
        assertTax(tax([isSezSupply:'Y',isWithPayment:'Y']),['IGST'])
        assertTax(tax([destinationCountryGeoId:'USA']),[])
    }
    scenario('non-document calculation ignores an unmappable primary address') {
        clearSeller();address(customer,'IND')
        assertTax(tax([resolveSalesSupplyStates:'N',originRegionGeoId:'33']),['CGST','SGST'])
    }
    scenario('expired customer primary address does not override the local walk-in policy') {
        clearSeller();address(seller,'IND_TN');address(customer,'IND_KA',true);assertTax(tax(),['CGST','SGST'])
    }
    scenario('explicit registered state takes precedence over a different primary address') {
        clearSeller();address(seller,'IND_TN');address(customer,'IND_KA');assertTax(tax([originRegionGeoId:'29',destinationRegionGeoId:'29']),['CGST','SGST'])
    }
    scenario('state Geo IDs with diacritics normalize to GST codes') {
        clearSeller();address(seller,'IND_TN');address(customer,'IND_KA');assertTax(tax([originRegionGeoId:'IND_TN',destinationRegionGeoId:'IND_KA']),['IGST'])
    }
    scenario('GST configuration resolves seller state without requiring a GSTIN') {
        clearSeller();call('create#zenith.erp.india.IndiaGstConfig',[organizationPartyId:seller,stateCode:'33']);assertTax(tax(),['CGST','SGST'])
    }
    scenario('missing setup returns an actionable error without persisting an order item') {
        clearSeller();tax();assert ec.message.errorsString.contains('Set a valid seller GST state'):ec.message.errorsString;ec.message.clearErrors()
    }
    scenario('conflicting current primary seller addresses do not guess a state') {
        clearSeller();address(seller,'IND_TN');address(seller,'IND_KA');tax();assert ec.message.errorsString.contains('Set a valid seller GST state'):ec.message.errorsString;ec.message.clearErrors()
    }
    scenario('conflicting current customer primary addresses do not silently use the seller state') {
        clearSeller();address(seller,'IND_TN');address(customer,'IND_TN');address(customer,'IND_KA');tax();assert ec.message.errorsString.contains('Set a valid customer GST state'):ec.message.errorsString;ec.message.clearErrors()
    }
    scenario('invalid explicit state is rejected rather than replaced by an address') {
        clearSeller();address(seller,'IND_TN');tax([originRegionGeoId:'99']);assert ec.message.errorsString.contains('Set a valid seller GST state'):ec.message.errorsString;ec.message.clearErrors()
    }
    scenario('existing tax registration still works with no configuration or primary address') {
        def reg=ec.entity.find('zenith.erp.tax.TaxRegistration').condition('partyId',seller).one()
        assert reg
        reg.setAll([registrationTypeEnumId:'TrtGstin',countryGeoId:'IND',isActive:'Y',effectiveFrom:null,effectiveThru:null]).update()
        assertTax(tax(),['CGST','SGST'])
    }
    scenario('foreign organization is rejected before resolving its state or address') {
        tax([organizationPartyId:'POS_QA_B']);assert ec.message.errorsString.contains('authorized to access'):ec.message.errorsString;ec.message.clearErrors()
    }
    scenario('composition sales retain zero GST even when no seller state is configured') {
        clearSeller();call('create#zenith.erp.india.IndiaGstConfig',[organizationPartyId:seller,isCompositionScheme:'Y'])
        assertTax(tax(),[])
    }
    scenario('tax-inclusive sales preserve the entered gross amount after state resolution') {
        clearSeller();address(seller,'IND_TN')
        def out=tax([items:[[productId:'POS_QA_A_P18',quantity:4G,unitAmount:get('mantle.product.Product',[productId:'POS_QA_A_P18']).mrpAmount,isTaxInclusive:'Y']]])
        assertTax(out,['CGST','SGST']);assert out.totalAmount==4G*get('mantle.product.Product',[productId:'POS_QA_A_P18']).mrpAmount
    }
    scenario('purchase tax calculation retains explicit interstate GST') {
        clearSeller();assertTax(tax([transactionType:'PURCHASE',originRegionGeoId:'33',destinationRegionGeoId:'29']),['IGST'])
    }

    def screen=MNode.parse(ec.resource.getLocationReference('component://zenith-erp-sales/screen/zenith/sales/EditOrder.xml'))
    def convertAction=new XmlAction(ec.factory,screen.children('transition').find{it.attribute('name')=='convertToInvoice'}.first('actions'),'invInt005Convert')
    scenario('Sales Order reserve 55/51, application invoice and retry preserve stock, shipment ends 51/51') {
        clearSeller();address(seller,'IND_TN')
        def reference=get('mantle.product.Product',[productId:'POS_QA_A_P18'])
        def product=call('create#mantle.product.Product',[ownerPartyId:seller,productName:'INVINT005_QA rollback stock',pseudoId:'INVINT005_QA',productTypeEnumId:'PtAsset',amountUomId:reference.amountUomId,mrpAmount:reference.mrpAmount,gstSlabId:reference.gstSlabId,inventoryTracked:'Y']).productId
        def asset=call('create#mantle.product.asset.Asset',[ownerPartyId:seller,productId:product,facilityId:'POS_QA_A_FAC',assetTypeEnumId:'AstTpInventory',statusId:'AstAvailable',hasQuantity:'Y',quantityOnHandTotal:0G,availableToPromiseTotal:0G]).assetId
        call('create#mantle.product.asset.AssetDetail',[assetId:asset,productId:product,quantityOnHandDiff:55G,availableToPromiseDiff:55G,effectiveDate:ec.user.nowTimestamp])
        def stock={->def row=get('mantle.product.asset.Asset',[assetId:asset]);[row.quantityOnHandTotal,row.availableToPromiseTotal]}
        assert stock()==[55G,55G]
        def order=call('mantle.order.OrderServices.create#Order',[orderName:'INVINT005_QA rollback order',documentType:'SALES_ORDER',statusId:'OrderPlaced',currencyUomId:'INR',vendorPartyId:seller,customerPartyId:customer,facilityId:'POS_QA_A_FAC']).orderId
        def part=ec.entity.find('mantle.order.OrderPart').condition('orderId',order).one().orderPartSeqId
        def priced=call('zenith.sales.SalesLineServices.get#CatalogOrderLineTax',[orderId:order,orderPartSeqId:part,productId:product,quantity:4G,unitAmount:reference.mrpAmount])
        call('mantle.order.OrderServices.create#OrderItem',[orderId:order,orderPartSeqId:part,productId:product,itemTypeEnumId:'ItemProduct',quantity:4G,unitAmount:reference.mrpAmount]+priced.lineFields)
        assert stock()==[55G,51G]:stock()
        println 'PASS reservation QOH/ATP '+stock()
        ec.context.push([orderId:order,_salesOrgId:seller])
        try {
            convertAction.run(ec);assert !ec.message.hasError():ec.message.errorsString
            def invoice=ec.context.targetInvoiceId;assert invoice
            assert get('mantle.account.invoice.Invoice',[invoiceId:invoice]).totalTaxAmount==priced.lineFields.totalTaxAmount
            assert stock()==[55G,51G]:stock()
            convertAction.run(ec);assert !ec.message.hasError():ec.message.errorsString
            assert ec.context.targetInvoiceId==invoice
            assert stock()==[55G,51G]:stock()
            call('update#mantle.account.invoice.Invoice',[invoiceId:invoice,statusId:'InvoiceFinalized'])
            assert stock()==[55G,51G]:stock()
            println 'PASS application invoice finalization and conversion retry QOH/ATP '+stock()
            call('update#mantle.order.OrderHeader',[orderId:order,statusId:'OrderApproved'])
            call('update#mantle.order.OrderPart',[orderId:order,orderPartSeqId:part,statusId:'OrderApproved'])
            def shipment=call('mantle.shipment.ShipmentServices.ship#OrderPart',[orderId:order,orderPartSeqId:part]).shipmentId
            assert shipment
            assert stock()==[51G,51G]:stock()
            convertAction.run(ec);assert !ec.message.hasError():ec.message.errorsString
            assert ec.context.targetInvoiceId==invoice
            assert stock()==[51G,51G]:stock()
            assert get('mantle.account.invoice.Invoice',[invoiceId:invoice]).totalTaxAmount==priced.lineFields.totalTaxAmount
            println 'PASS shipment and post-shipment conversion retry QOH/ATP '+stock()
        } finally {ec.context.pop()}
    }
    assert totals()==before:'Rollback scenarios left business records behind'
    println 'PASS ALL INV-INT-005 rollback scenarios complete; no test records left behind'

    exitCode=0
} catch (Throwable failure) {
    failure.printStackTrace()
} finally {
    factory.workerPool.shutdown()
    factory.workerPool.awaitTermination(30,java.util.concurrent.TimeUnit.SECONDS)
    factory.destroy()
}
System.exit(exitCode)
