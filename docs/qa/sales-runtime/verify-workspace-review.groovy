// Disposable service regression; the browser suite separately posts the real create transitions.
import groovy.json.JsonOutput
assert System.getProperty('sales.qa.disposable')=='true'
assert ec.user.username=='sales.qa' && ec.user.getPreference('ACTIVE_ORGANIZATION')=='SALES_QA_A'
def org='SALES_QA_A'
def call={name,fields -> def result=ec.service.sync().name(name).parameters(fields).call();assert !ec.message.hasError():ec.message.errorsString;result}
assert !ec.transaction.isTransactionInPlace()
boolean began=ec.transaction.begin()
try {
    for(String kind in ['quote','order']) {
        def created=call('mantle.order.OrderServices.create#Order',[vendorPartyId:org,customerPartyId:'SALES_QA_CUST_A',statusId:'OrderProposed',currencyUomId:'INR',documentType:kind=='quote' ? 'QUOTATION':'SALES_ORDER'])
        def id=created.orderId
        def header=ec.entity.find('mantle.order.OrderHeader').condition('orderId',id).one()
        header.setAll([supplierGstin:null,supplierStateCode:'33',buyerGstin:null,placeOfSupplyStateCode:'27']).update()
        def draft=[kind:kind,details:[:],lines:[[productId:'SALES_QA_PROD_A',description:'Synthetic jurisdiction regression',quantity:1,rate:100,discount:0,gst:18]]]
        def save={ -> call('zenith.sales.SalesWorkspaceServices.save#Document',[orderId:id,workspaceJson:JsonOutput.toJson(draft)]) }
        def item={ -> ec.entity.find('mantle.order.OrderItem').condition('orderId',id).condition('itemTypeEnumId','ItemProduct').list().first() }
        save()
        assert item().igstAmount==18G && item().cgstAmount==0G && item().sgstAmount==0G
        draft.lines[0].id=item().orderItemSeqId
        save()
        assert item().igstAmount==18G // Existing header supply remains IGST on a repeated save.
        // Simulate old reference-only metadata conflicting with the legal supply state.
        header=ec.entity.find('mantle.order.OrderHeader').condition('orderId',id).one()
        header.set('workspaceDetailsJson',JsonOutput.toJson([customerState:'33'])).update()
        draft.details.customerState='33'
        save()
        assert item().igstAmount==18G && item().cgstAmount==0G
        // A current editor explicitly marks the state as an intended supply-state choice.
        draft.details.customerStateIsSupply=true
        save()
        assert item().igstAmount==0G && item().cgstAmount==9G && item().sgstAmount==9G
        // A saved document GSTIN still wins over a workspace state choice.
        header=ec.entity.find('mantle.order.OrderHeader').condition('orderId',id).one()
        header.set('buyerGstin','27SYNTHETIC00000').update()
        save()
        assert item().igstAmount==18G && item().cgstAmount==0G
        println 'PASS '+kind+' header jurisdiction, repeated save, legacy reference compatibility, selected state and GSTIN precedence'
    }
} finally {ec.message.clearErrors();ec.transaction.rollback(began,'Disposable Sales jurisdiction fixture',null)}
