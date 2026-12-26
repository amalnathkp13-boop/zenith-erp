import groovy.json.JsonOutput
import org.moqui.Moqui

// Run only after docs/qa/purchase-vendor-bills/fixture.xml is loaded in a disposable database.
assert System.getProperty('purchase.workspace.qa.disposable')=='true'
def ec=Moqui.executionContext
assert ec.user.username=='purchase.pricing.qa'
int checks=0
String lastError=''
def check={ boolean value,String label -> assert value:label;checks++ }
def invoke={ boolean write,Map data=[:],String id=null,String action='save',boolean expectError=false ->
    ec.message.clearErrors()
    def args=write ? [workspaceAction:action,payloadJson:JsonOutput.toJson(data)] : [invoiceId:id,queryJson:JsonOutput.toJson(data)]
    def value=ec.service.sync().name('zenith.purchase.InvoiceWorkspaceServices.'+(write?'update':'get')+'#Workspace').parameters(args).disableAuthz().call()
    def error=ec.message.hasError(), text=ec.message.errorsString
    lastError=text ?: ''
    ec.message.clearErrors()
    if(error!=expectError) println('QA_SERVICE_MISMATCH '+[data:data,id:id,action:action,result:value])
    check(error==expectError,(expectError?'Expected rejection':'Unexpected service error')+': '+text)
    value?.result
}
def read={ String id -> invoke(false,[mode:'invoice'],id).invoice }
def snap={ String id -> ec.entity.find('mantle.account.invoice.Invoice').condition('invoiceId',id).disableAuthz().one().getMap().toString() }
def original=['PP_QA_BILL_B','PP_QA_ISSUED','PP_QA_SALES_CONTROL'].collectEntries{[(it):snap(it)]}
def list=invoke(false,[mode:'register'])
check(list.rows.every{it.id!='PP_QA_BILL_B' && it.id!='PP_QA_SALES_CONTROL'},'List is purchase-only and organization-scoped')
check(invoke(false,[mode:'register',search:'PP_QA_ISSUED']).count==1,'Server-side search')
check(!invoke(false,[mode:'suppliers']).options.any{it.id=='PP_QA_VENDOR_B'},'Supplier picker isolation')
check(!invoke(false,[mode:'products']).options.any{it.id=='PP_QA_PRODUCT_B'},'Product picker isolation')
check(invoke(false,[mode:'product',productId:'PP_QA_PRODUCT_A']).options[0].amount==null,'Selling MRP is not offered as purchase cost')
ec.service.sync().name('mantle.party.ContactServices.store#PartyContactInfo').parameters([partyId:'PP_QA_VENDOR_A',emailAddress:'purchase-sample@example.com',emailContactMechPurposeId:'EmailPrimary',countryCode:'91',contactNumber:'0000000000',telecomContactMechPurposeId:'PhonePrimary',address1:'Sample Warehouse Road',city:'Preview City',postalCode:'000000',countryGeoId:'IND',postalContactMechPurposeId:'PostalPrimary']).disableAuthz().call()
check(!ec.message.hasError(),'Synthetic supplier contact fixture')
def supplierDetails=invoke(false,[mode:'supplier',supplierId:'PP_QA_VENDOR_A']).supplier
check(supplierDetails.email=='purchase-sample@example.com' && supplierDetails.phone.contains('0000000000') && supplierDetails.address.contains('Sample Warehouse Road') && supplierDetails.state,'Supplier details use the scoped contact directory')
invoke(false,[mode:'supplier',supplierId:'PP_QA_VENDOR_B'],null,'save',true)


ec.entity.makeValue('mantle.product.category.ProductCategory').setAll([productCategoryId:'PW_QA_GROUP_A',ownerPartyId:'PP_QA_A',categoryName:'Sample purchase group']).create()
ec.entity.makeValue('mantle.product.category.ProductCategory').setAll([productCategoryId:'PW_QA_GROUP_B',ownerPartyId:'PP_QA_B',categoryName:'Foreign purchase group']).create()
ec.entity.makeValue('mantle.product.category.ProductCategoryMember').setAll([productCategoryId:'PW_QA_GROUP_A',productId:'PP_QA_PRODUCT_A',fromDate:ec.user.nowTimestamp]).create()
ec.entity.makeValue('mantle.facility.Facility').setAll([facilityId:'PW_QA_WH_A',ownerPartyId:'PP_QA_A',facilityName:'Sample warehouse']).create()
ec.entity.makeValue('mantle.facility.Facility').setAll([facilityId:'PW_QA_WH_B',ownerPartyId:'PP_QA_B',facilityName:'Foreign warehouse']).create()
ec.entity.makeValue('mantle.product.asset.Asset').setAll([assetId:'PW_QA_STOCK_A',productId:'PP_QA_PRODUCT_A',ownerPartyId:'PP_QA_A',facilityId:'PW_QA_WH_A',assetTypeEnumId:'AstTpInventory',statusId:'AstAvailable',hasQuantity:'Y',quantityOnHandTotal:5G,availableToPromiseTotal:4G,batchNumber:'SAMPLE-BATCH']).create()
ec.entity.makeValue('mantle.product.asset.Asset').setAll([assetId:'PW_QA_STOCK_B',productId:'PP_QA_PRODUCT_A',ownerPartyId:'PP_QA_B',facilityId:'PW_QA_WH_B',assetTypeEnumId:'AstTpInventory',statusId:'AstAvailable',hasQuantity:'Y',quantityOnHandTotal:999G,availableToPromiseTotal:999G]).create()
ec.entity.makeValue('mantle.product.asset.Asset').setAll([assetId:'PW_QA_STOCK_UNOWNED_B',productId:'PP_QA_PRODUCT_A',facilityId:'PW_QA_WH_B',assetTypeEnumId:'AstTpInventory',statusId:'AstAvailable',hasQuantity:'Y',quantityOnHandTotal:999G,availableToPromiseTotal:999G,batchNumber:'FOREIGN-BATCH']).create()
ec.entity.find('mantle.product.Product').condition('productId','PP_QA_PRODUCT_A').useCache(false).one().set('reorderPoint',5G).update()
def catalogue=invoke(false,[mode:'catalog'])
check(catalogue.groups.any{it.id=='PW_QA_GROUP_A'} && !catalogue.groups.any{it.id=='PW_QA_GROUP_B'},'Finder groups are organization-scoped')
check(catalogue.facilities.any{it.id=='PW_QA_WH_A'} && !catalogue.facilities.any{it.id=='PW_QA_WH_B'},'Finder warehouses are organization-scoped')
def product=invoke(false,[mode:'product',productId:'PP_QA_PRODUCT_A']).options[0]
check(product.available==4G && product.stock.size()==1 && product.batches[0].number=='SAMPLE-BATCH','Stock reference excludes foreign-owned stock')
check(!product.batches.any{it.number=='FOREIGN-BATCH'} && invoke(false,[mode:'products']).options.find{it.id=='PP_QA_PRODUCT_A'}.available==4G,'Unowned legacy stock in a foreign facility is excluded from picker totals and batches')
check(product.unit && !product.unit.startsWith('OTH_'),'Purchase units use their friendly description')
check(invoke(false,[mode:'products',categoryId:'PW_QA_GROUP_A',stock:'low',facilityId:'PW_QA_WH_A']).options.any{it.id=='PP_QA_PRODUCT_A'},'Product group, low-stock and warehouse filters combine')
check(!invoke(false,[mode:'products',stock:'out']).options.any{it.id=='PP_QA_PRODUCT_A'},'Out-of-stock filter excludes available product')
invoke(false,[mode:'products',facilityId:'PW_QA_WH_B'],null,'save',true)
invoke(false,[mode:'products',categoryId:'PW_QA_GROUP_B'],null,'save',true)

invoke(false,[mode:'invoice'],'PP_QA_BILL_B','save',true)
invoke(false,[mode:'invoice'],'PP_QA_SALES_CONTROL','save',true)
check(read('PP_QA_ISSUED').editable==false,'Issued invoice is immutable')
def header=[vendorPartyId:'PP_QA_VENDOR_A',vendorInvoiceNumber:'PW-QA-NEW',invoiceDate:'2026-12-12',dueDate:'2026-12-20',currencyUomId:'INR',supplyNature:'REGULAR',itcEligible:'Y',notes:'Synthetic QA purchase terms']
def line=[productId:'PP_QA_PRODUCT_A',description:'Sample purchase item',hsnSacCode:'998314',quantity:2,amount:100,discountPercent:10,taxPercentage:18]
def optional=invoke(true,[header:header+[vendorInvoiceNumber:'PW-QA-OPTIONAL-HSN'],lines:[line+[quantity:1,discountPercent:0,hsnSacCode:''],[description:'Sample custom item',quantity:1,amount:50,discountPercent:0,taxPercentage:18]]])
def optionalBill=read(optional.invoiceId)
check(optionalBill.lines.size()==2 && optionalBill.lines.every{!it.hsnSacCode} && optionalBill.totals.total==177G,'Product and custom lines save without HSN/SAC and keep GST totals')
def saved=invoke(true,[header:header,lines:[line]])
def id=saved.invoiceId, bill=read(id)
def method=invoke(false,[mode:'invoice'],id).paymentMethods[0].id
check(bill.totals.subtotal==180G && bill.totals.tax==32.4G && bill.totals.total==212G,'Canonical discounted GST and round off')
check(bill.lines.size()==1 && bill.notes==header.notes,'Persisted items and notes')
check(bill.totals.grossSubtotal==200G && bill.totals.discount==20G,'Summary keeps gross subtotal and item discount separate')
check(invoke(false,[mode:'history'],id).changes instanceof List,'History reads scoped persisted audit entries')
def oldSeq=bill.lines[0].invoiceItemSeqId
invoke(true,[invoiceId:id,version:bill.version,header:header,lines:bill.lines])
bill=read(id)
check(bill.lines[0].invoiceItemSeqId==oldSeq,'Unchanged line retains its stored ID')
invoke(true,[invoiceId:id,version:'stale',header:header,lines:bill.lines],null,'save',true)
check(read(id).totals.total==212G,'Stale save leaves totals unchanged')
def invalid=new LinkedHashMap(line);invalid.productId='PP_QA_PRODUCT_B'
invoke(true,[header:header+[vendorInvoiceNumber:'PW-QA-FOREIGN'],lines:[invalid]],null,'save',true)
invalid=new LinkedHashMap(line);invalid.taxPercentage=7
invoke(true,[header:header+[vendorInvoiceNumber:'PW-QA-RATE'],lines:[invalid]],null,'save',true)
invoke(true,[header:header,lines:[line]],null,'save',true) // Shared native reference guard from PR #561.
invoke(true,[header:header+[vendorInvoiceNumber:'PW-QA-DATE',dueDate:'2026-12-01'],lines:[line]],null,'save',true)
invoke(true,[header:header+[vendorInvoiceNumber:'PW-QA-PRECISION'],lines:[line+[amount:'1e-1000000']]],null,'save',true)
def badHeader=header+[vendorInvoiceNumber:'PW-QA-ROLLBACK',supplierGstin:'INVALID']
invoke(true,[header:badHeader,lines:[line]],null,'save',true)
check(ec.entity.find('mantle.account.invoice.Invoice').condition('toPartyId','PP_QA_A').condition('vendorInvoiceNumber','PW-QA-ROLLBACK').disableAuthz().count()==0,'Invalid GSTIN rolls back the whole new invoice')
def composition=invoke(true,[header:header+[vendorInvoiceNumber:'PW-QA-COMP',supplyNature:'COMPOSITION'],lines:[line]])
def comp=read(composition.invoiceId)
check(comp.itcEligible=='N' && comp.totals.tax==0G && comp.totals.total==180G,'Composition invoice has no charged GST/ITC')
def rcm=invoke(true,[header:header+[vendorInvoiceNumber:'PW-QA-RCM',supplyNature:'RCM'],lines:[line]])
check(read(rcm.invoiceId).supplyNature=='RCM','Reverse charge persists through the canonical service')
// Submit/approve use the exact stored status flow, including its permission requirements.
bill=read(id)
check(bill.allowed.contains('InvoiceReceived'),'Incoming invoice can be submitted')
invoke(true,[invoiceId:id,version:bill.version],null,'receive')
bill=read(id);check(bill.statusId=='InvoiceReceived','Submit enters Received')
invoke(true,[invoiceId:id,version:bill.version,amount:20,method:method],null,'promise')
bill=read(id)
check(bill.payments.size()==1 && bill.payments[0].method==method && bill.payments[0].status=='PmntPromised' && bill.totals.paid==0G && bill.totals.promised==20G,'Payment promise retains its instrument and does not mark invoice paid')
check(!bill.editable && !bill.allowed.contains('InvoiceCancelled'),'Linked payment protects draft edits and cancellation')
invoke(true,[invoiceId:id,version:bill.version,amount:1000,method:method],null,'promise',true)
invoke(true,[invoiceId:id,version:bill.version,reason:'Should be blocked'],null,'cancel',true)
def cancelBill=read(composition.invoiceId), amountBefore=cancelBill.totals.total
invoke(true,[invoiceId:cancelBill.invoiceId,version:cancelBill.version,reason:''],null,'cancel',true)
invoke(true,[invoiceId:cancelBill.invoiceId,version:cancelBill.version,reason:'Synthetic duplicate supplier bill'],null,'cancel')
cancelBill=read(composition.invoiceId)
check(cancelBill.statusId=='InvoiceCancelled' && cancelBill.totals.total==amountBefore && cancelBill.totals.balance==0G && cancelBill.notes.contains('Synthetic duplicate supplier bill'),'Cancellation retains amounts and reason')
invoke(true,[invoiceId:cancelBill.invoiceId,version:cancelBill.version,header:header,lines:[]],null,'save',true)
// Approval must require the actual permission, then follow the canonical status transition.
def approverGroup='PW_QA_APPROVER'
ec.entity.makeValue('moqui.security.UserGroup').setAll([userGroupId:approverGroup,description:'Disposable invoice approver']).create()
ec.entity.makeValue('moqui.security.UserGroupPermission').setAll([userGroupId:approverGroup,userPermissionId:'INVOICE_APPROVE',fromDate:java.sql.Timestamp.valueOf('2024-01-01 00:00:00')]).create()
ec.entity.makeValue('moqui.security.UserGroupMember').setAll([userGroupId:approverGroup,userId:'PP_QA_USER',fromDate:java.sql.Timestamp.valueOf('2024-01-01 00:00:00')]).create()
ec.user.logoutUser();assert ec.user.loginUser('purchase.pricing.qa','moqui')
def approval=read(rcm.invoiceId)
if(!approval.allowed.contains('InvoiceApproved')){
    invoke(true,[invoiceId:approval.invoiceId,version:approval.version],null,'receive')
    approval=read(rcm.invoiceId)
}
check(approval.allowed.contains('InvoiceApproved'),'Approval permission enables the native action')
invoke(true,[invoiceId:approval.invoiceId,version:approval.version],null,'approve')
check(read(approval.invoiceId).statusId=='InvoiceApproved' && !read(approval.invoiceId).editable,'Approval closes the compact editor')
ec.user.setPreference('ACTIVE_ORGANIZATION','PP_QA_B')
invoke(false,[mode:'invoice'],id,'save',true)
check(invoke(false,[mode:'register']).rows.every{it.id!=id},'Switching organization does not expose the previous organization')
ec.user.setPreference('ACTIVE_ORGANIZATION',null)
invoke(false,[mode:'register'],null,'save',true)
ec.user.setPreference('ACTIVE_ORGANIZATION','PP_QA_A')
// Bidirectional supplier rates use the canonical inclusive-tax calculator, including cess.
def nativeCall={String name,Map args=[:],boolean reject=false ->
    ec.message.clearErrors()
    def value=ec.service.sync().name(name).parameters(args).disableAuthz().call()
    def failed=ec.message.hasError(), errors=ec.message.errorsString;ec.message.clearErrors()
    check(failed==reject,'Native service '+name+': '+errors);value
}
check(nativeCall('zenith.india.GstServices.calculate#TaxInclusive',[inclusiveAmount:118G,gstRate:18G]).taxableAmount==100G,'Existing inclusive calculator keeps its two-decimal default')
check(nativeCall('zenith.india.GstServices.calculate#TaxInclusive',[inclusiveAmount:119G,gstRate:18G,scale:6]).taxableAmount==100.847458G,'Inclusive unit rate retains six-decimal precision')
nativeCall('zenith.india.GstServices.calculate#TaxInclusive',[inclusiveAmount:118G,gstRate:18G,scale:9],true)
def qoh={ec.entity.find('mantle.product.asset.Asset').condition('ownerPartyId','PP_QA_A').condition('productId','PP_QA_PRODUCT_A').condition('facilityId','PW_QA_WH_A').list().sum{it.quantityOnHandTotal ?: 0G} ?: 0G}
def initialQoh=qoh()
def inclusiveLine=line+[quantity:3,amount:999,amountWithTax:118,priceBasis:'inclusive',discountPercent:10,hsnSacCode:'']
def directHeader=header+[vendorInvoiceNumber:'PW-QA-DIRECT']
def draft=invoke(true,[header:directHeader,lines:[inclusiveLine]])
def draftBill=read(draft.invoiceId)
check(draftBill.lines[0].amount==100G && draftBill.totals.subtotal==270G,'Server reverses gross price independently of submitted net amount')
check(qoh()==initialQoh,'Saving a draft leaves inventory unchanged')
def received=invoke(true,[invoiceId:draft.invoiceId,version:draftBill.version,header:directHeader,lines:draftBill.lines,facilityId:'PW_QA_WH_A'],null,'create')
def receivedBill=read(received.invoiceId)
check(qoh()==initialQoh+3G && receivedBill.statusId=='InvoiceReceived' && !receivedBill.editable,'Direct invoice receives its exact product quantity and closes editing')
def receipts=ec.entity.find('mantle.product.receipt.AssetReceipt').condition('invoiceId',received.invoiceId).list()
check(receipts.size()==1 && receipts[0].invoiceItemSeqId==receivedBill.lines[0].invoiceItemSeqId && receipts[0].quantityAccepted==3G,'Receipt is linked to the invoice line')
def detail=ec.entity.find('mantle.product.asset.AssetDetail').condition('assetReceiptId',receipts[0].assetReceiptId).one()
def asset=ec.entity.find('mantle.product.asset.Asset').condition('assetId',receipts[0].assetId).one()
check(detail.quantityOnHandDiff==3G && detail.availableToPromiseDiff==3G && asset.acquireCost==90G && asset.acquireCostUomId=='INR','Native stock ledger and net cost are recorded together')
def buying={nativeCall('zenith.pricing.PricingServices.calculate#Price',[productId:'PP_QA_PRODUCT_A',organizationPartyId:'PP_QA_A',buying:true,currencyUomId:'INR']).unitPrice}
check(ec.entity.find('mantle.product.Product').condition('productId','PP_QA_PRODUCT_A').useCache(false).one().purchasePrice==90G,'Product details purchase-price field updates after receipt')
check(buying()==90G,'Product purchase price becomes the actual pre-tax unit cost after discount')
def audit={ec.entity.find('zenith.erp.pricing.PriceChangeLog').condition('organizationPartyId','PP_QA_A').condition('productId','PP_QA_PRODUCT_A').count()}
def firstAudit=audit()
check(ec.entity.find('zenith.erp.pricing.PriceChangeLog').condition('organizationPartyId','PP_QA_A').condition('productId','PP_QA_PRODUCT_A').condition('newPrice',90G).one().changeReason.contains(received.invoiceId),'Purchase price version identifies its source invoice')
nativeCall('zenith.purchase.PurchaseInvoiceServices.receive#DirectPurchaseInvoice',[invoiceId:received.invoiceId,facilityId:'PW_QA_WH_A'])
check(qoh()==initialQoh+3G && audit()==firstAudit,'Retry does not duplicate inventory or price versions')
check(receivedBill.allowed.contains('InvoiceApproved') && !receivedBill.allowed.contains('InvoiceCancelled'),'Received goods can be approved; returns are required for reversal')
invoke(true,[invoiceId:received.invoiceId,version:receivedBill.version],null,'approve')
check(read(received.invoiceId).statusId=='InvoiceApproved','Direct receipt follows native approval workflow')
def second=invoke(true,[header:header+[vendorInvoiceNumber:'PW-QA-DIRECT-SECOND'],lines:[line+[amount:150,quantity:2,discountPercent:0]],facilityId:'PW_QA_WH_A'],null,'create')
check(ec.entity.find('mantle.product.Product').condition('productId','PP_QA_PRODUCT_A').useCache(false).one().purchasePrice==150G,'Product details receives the next purchase price')
check(buying()==150G && audit()>firstAudit && qoh()==initialQoh+5G,'Later direct invoice creates the next purchase price version')
nativeCall('zenith.purchase.PurchaseInvoiceServices.receive#DirectPurchaseInvoice',[invoiceId:received.invoiceId,facilityId:'PW_QA_WH_A'])
check(ec.entity.find('mantle.product.Product').condition('productId','PP_QA_PRODUCT_A').useCache(false).one().purchasePrice==150G,'Product details receives the next purchase price')
check(buying()==150G && qoh()==initialQoh+5G,'Retrying an older invoice cannot restore an outdated price')
def rejected=[header:header+[vendorInvoiceNumber:'PW-QA-NO-WAREHOUSE'],lines:[line]]
invoke(true,rejected,null,'create',true)
invoke(true,rejected+[facilityId:'PW_QA_WH_B'],null,'create',true)
check(ec.entity.find('mantle.account.invoice.Invoice').condition('toPartyId','PP_QA_A').condition('vendorInvoiceNumber','PW-QA-NO-WAREHOUSE').count()==0 && qoh()==initialQoh+5G && buying()==150G,'Failed receipt rolls back invoice, stock and purchase price')
invoke(true,[header:header+[vendorInvoiceNumber:'PW-QA-PO-RECEIVE',purchaseOrderNumber:'PO-SAMPLE'],lines:[line],facilityId:'PW_QA_WH_A'],null,'create',true)
check(qoh()==initialQoh+5G,'PO invoice cannot duplicate the goods-receipt stock movement')
// A GRN association decides the invoice-only version even when the visible PO reference is absent.
check(read(second.invoiceId).receiptFlow=='DIRECT','Standalone invoices select the direct-stock version')
def grnDraft=invoke(true,[header:header+[vendorInvoiceNumber:'PW-QA-GRN-LINK'],lines:[line]])
def po=nativeCall('zenith.purchase.OperationsServices.create#PurchaseOrder',[vendorPartyId:'PP_QA_VENDOR_A',organizationPartyId:'PP_QA_A']).orderId
ec.entity.makeValue('zenith.erp.purchase.GoodsReceiptNote').setAll([grnId:'PW_QA_GRN_ORIGIN',purchaseOrderId:po,vendorPartyId:'PP_QA_VENDOR_A',facilityId:'PW_QA_WH_A',invoiceId:grnDraft.invoiceId,statusId:'GrnDraft']).create()
def grnBill=read(grnDraft.invoiceId)
check(!grnBill.purchaseOrderNumber && grnBill.receiptFlow=='PO_GRN','GRN-linked invoice selects the PO/GRN version without a typed PO reference')
nativeCall('zenith.purchase.PurchaseInvoiceServices.receive#DirectPurchaseInvoice',[invoiceId:grnDraft.invoiceId,facilityId:'PW_QA_WH_A'],true)
invoke(true,[invoiceId:grnDraft.invoiceId,version:grnBill.version,header:header+[vendorInvoiceNumber:'PW-QA-GRN-LINK'],lines:grnBill.lines,facilityId:'PW_QA_WH_A'],null,'create',true)
check(qoh()==initialQoh+5G && buying()==150G,'GRN-linked invoice cannot receive direct stock or overwrite purchase prices')
invoke(true,[invoiceId:grnDraft.invoiceId,version:read(grnDraft.invoiceId).version],null,'receive')
check(read(grnDraft.invoiceId).statusId=='InvoiceReceived' && qoh()==initialQoh+5G,'GRN invoice retains its invoice-only submission action')
nativeCall('zenith.purchase.GoodsReceiptServices.save#GoodsReceiptDetails',[grnId:'PW_QA_GRN_ORIGIN',facilityId:'PW_QA_WH_A',invoiceId:second.invoiceId],true)
check(ec.entity.find('zenith.erp.purchase.GoodsReceiptNote').condition('grnId','PW_QA_GRN_ORIGIN').one().invoiceId==grnDraft.invoiceId,'Already received direct invoice cannot be attached to a GRN')
def tracked=ec.entity.find('mantle.product.Product').condition('productId','PP_QA_PRODUCT_A').useCache(false).one()
tracked.setAll([enableBatchTracking:'Y',enableSerialTracking:'Y']).update()
def serialPayload=[header:header+[vendorInvoiceNumber:'PW-QA-SERIAL'],lines:[line+[quantity:2,discountPercent:0,amount:160]],facilityId:'PW_QA_WH_A']
invoke(true,serialPayload,null,'create',true)
invoke(true,serialPayload+[receiptDetails:['0':[batchNumber:'SAMPLE-LOT',serialNumbers:'SAMPLE-SN SAMPLE-SN']]],null,'create',true)
def serialBill=invoke(true,serialPayload+[receiptDetails:['0':[batchNumber:'SAMPLE-LOT',serialNumbers:'SAMPLE-SN-1 SAMPLE-SN-2']]],null,'create')
check(qoh()==initialQoh+7G && ec.entity.find('mantle.product.receipt.AssetReceipt').condition('invoiceId',serialBill.invoiceId).count()==2,'Serial-tracked receipt adds one asset per unit')
check(ec.entity.find('zenith.erp.inventory.ProductSerialNumber').condition('productId','PP_QA_PRODUCT_A').condition('serialNumber','in',['SAMPLE-SN-1','SAMPLE-SN-2']).condition('statusId','SnInStock').count()==2,'Serial identities are registered in the existing tracking workflow')
invoke(true,serialPayload+[header:header+[vendorInvoiceNumber:'PW-QA-SERIAL-DUP'],receiptDetails:['0':[batchNumber:'SAMPLE-LOT',serialNumbers:'SAMPLE-SN-1 SAMPLE-SN-3']]],null,'create',true)
check(qoh()==initialQoh+7G && buying()==160G,'Duplicate serial receipt rolls back all financial and inventory changes')
tracked.setAll([enableBatchTracking:'N',enableSerialTracking:'N']).update()
def noStock=invoke(true,[header:header+[vendorInvoiceNumber:'PW-QA-CUSTOM-DIRECT'],lines:[[description:'Sample installation',amount:200,quantity:1,taxPercentage:18]]],null,'create')
check(read(noStock.invoiceId).statusId=='InvoiceReceived' && !read(noStock.invoiceId).editable && qoh()==initialQoh+7G,'Custom service invoices do not fabricate stock')
nativeCall('zenith.purchase.PurchaseInvoiceServices.add#VendorBillLine',[invoiceId:received.invoiceId,description:'Blocked received edit',amount:1G,quantity:1G,taxPercentage:0G],true)
nativeCall('zenith.purchase.PurchaseInvoiceServices.update#VendorBill',[invoiceId:noStock.invoiceId,updates:[vendorInvoiceNumber:'Blocked change']],true)
def rcmInclusive=invoke(true,[header:header+[vendorInvoiceNumber:'PW-QA-RCM-INCLUSIVE',supplyNature:'RCM'],lines:[inclusiveLine+[quantity:1,discountPercent:0]]])
check(read(rcmInclusive.invoiceId).lines[0].amount==118G,'Reverse-charge price excludes uncharged supplier GST')

// Reused native supplier-reference validation: normalization, leading zeros and Indian fiscal days.
def makeRef={ String ref,String vendorDay,String bookInstant,boolean bad=false ->
    nativeCall('zenith.purchase.PurchaseServices.create#PurchaseInvoice',[organizationPartyId:'PP_QA_A',vendorPartyId:'PP_QA_VENDOR_A',vendorInvoiceNumber:ref,
        invoiceDate:java.sql.Timestamp.from(java.time.Instant.parse(bookInstant)),vendorInvoiceDate:vendorDay ? java.sql.Date.valueOf(vendorDay):null,currencyUomId:'INR'],bad)
}
makeRef('PW-QA-REFERENCE-CASE','2026-12-12','2026-12-12T06:30:00Z')
makeRef('  pw-qa-reference-case  ','2026-12-12','2026-12-12T06:30:00Z',true)
def zeroRef=makeRef('PW-QA-000123','2026-12-12','2026-12-12T06:30:00Z')
def plainRef=makeRef('PW-QA-123','2026-12-12','2026-12-12T06:30:00Z')
check(zeroRef.invoiceId!=plainRef.invoiceId,'Supplier references retain leading zeros')
makeRef('PW-QA-FISCAL-DAY','2026-03-31','2026-04-01T06:30:00Z')
makeRef('PW-QA-FISCAL-DAY','2026-04-01','2026-04-01T06:30:00Z')
makeRef('PW-QA-FISCAL-DAY','2026-03-31','2026-04-02T06:30:00Z',true)
makeRef('PW-QA-FISCAL-STAMP',null,'2026-03-31T18:29:00Z')
makeRef('PW-QA-FISCAL-STAMP',null,'2026-03-31T18:30:00Z')
makeRef('PW-QA-FISCAL-STAMP',null,'2026-03-31T18:29:30Z',true)

def currentStock=qoh(), currentBuying=buying()
def currentMaster=ec.entity.find('mantle.product.Product').condition('productId','PP_QA_PRODUCT_A').useCache(false).one().purchasePrice
invoke(true,[header:header+[vendorInvoiceNumber:'PW-QA-LATE-PRICE-FAIL'],facilityId:'PW_QA_WH_A',lines:[line+[quantity:0.001G,amount:1000000000000G,taxPercentage:0,discountPercent:0]]],null,'create',true)
check(lastError.toLowerCase().contains('purchase price'),'Late failure is the product purchase-price validation after receipt posting')
check(qoh()==currentStock && buying()==currentBuying && ec.entity.find('mantle.product.Product').condition('productId','PP_QA_PRODUCT_A').useCache(false).one().purchasePrice==currentMaster,'Late price rejection rolls back stock, buying price and product reference')
check(ec.entity.find('mantle.account.invoice.Invoice').condition('toPartyId','PP_QA_A').condition('vendorInvoiceNumber','PW-QA-LATE-PRICE-FAIL').count()==0,'Late failure leaves no extra invoice')
invoke(true,[header:header+[vendorInvoiceNumber:'PW-QA-FOREIGN-COST',currencyUomId:'USD'],facilityId:'PW_QA_WH_A',lines:[line+[quantity:1,amount:10,taxPercentage:0,discountPercent:0]]],null,'create',true)
check(qoh()==currentStock && buying()==currentBuying,'Foreign rate is not silently posted as a company-currency purchase price')
check(ec.entity.find('mantle.account.invoice.Invoice').condition('toPartyId','PP_QA_A').condition('vendorInvoiceNumber','PW-QA-FOREIGN-COST').count()==0,'Foreign-currency rejection rolls back invoice creation')

// A posted receipt retry is still a no-op after a later payment promise.
nativeCall('zenith.purchase.PaymentServices.create#PurchasePayment',[invoiceId:received.invoiceId,amount:1G])
def afterPromise=nativeCall('zenith.purchase.PurchaseInvoiceServices.receive#DirectPurchaseInvoice',[invoiceId:received.invoiceId,facilityId:'PW_QA_WH_A'])
check(afterPromise.alreadyReceived && qoh()==currentStock && buying()==currentBuying,'Later payment links cannot cause an older receipt or price version to replay')

// Concurrent native submissions are serialized by the same organization lock used by the workspace.
def executor=java.util.concurrent.Executors.newFixedThreadPool(2)
try {
    def gate=new java.util.concurrent.CountDownLatch(2)
    def futures=(1..2).collect{ n -> executor.submit({
        def threadEc=Moqui.executionContext
        try {
            assert threadEc.user.loginUser('purchase.pricing.qa','moqui')
            threadEc.artifactExecution.disableAuthz();gate.countDown();assert gate.await(20,java.util.concurrent.TimeUnit.SECONDS)
            threadEc.service.sync().name('zenith.purchase.PurchaseServices.create#PurchaseInvoice').parameters([organizationPartyId:'PP_QA_A',vendorPartyId:'PP_QA_VENDOR_A',
                vendorInvoiceNumber:'PW-QA-CONCURRENT',invoiceDate:java.sql.Timestamp.valueOf('2026-12-12 12:00:00'),vendorInvoiceDate:java.sql.Date.valueOf('2026-12-12'),currencyUomId:'INR']).disableAuthz().call()
            return !threadEc.message.hasError()
        } finally {Moqui.destroyActiveExecutionContext()}
    } as java.util.concurrent.Callable<Boolean>)}
    def outcomes=futures.collect{it.get(45,java.util.concurrent.TimeUnit.SECONDS)}
    check(outcomes.count{it}==1,'Only one concurrent supplier reference is created')
    check(ec.entity.find('mantle.account.invoice.Invoice').condition('toPartyId','PP_QA_A').condition('vendorInvoiceNumber','PW-QA-CONCURRENT').count()==1,'Concurrent create leaves one invoice record')
} finally {executor.shutdownNow()}

// An unregistered supplier may resolve one active postal state; expired history must not supply it.
def addressLink=ec.entity.find('mantle.party.contact.PartyContactMech').condition('partyId','PP_QA_VENDOR_A')
    .condition('contactMechPurposeId','PostalPrimary').limit(2).list()[0]
def postal=ec.entity.find('mantle.party.contact.PostalAddress').condition('contactMechId',addressLink.contactMechId).one()
def regionRegistration=ec.entity.find('zenith.erp.tax.TaxRegistration').condition('registrationId','PP_QA_VENDOR_REGION').one()
def oldState=postal.stateProvinceGeoId, oldThru=addressLink.thruDate, oldActive=regionRegistration.isActive
try {
    // Reuse the approved fixture state code/name as the legacy postal Geo key required by its FK.
    if(!ec.entity.find('moqui.basic.Geo').condition('geoId','33').count())ec.entity.makeValue('moqui.basic.Geo').setAll([
        geoId:'33',geoCode:'33',geoName:ec.entity.find('zenith.erp.india.IndiaState').condition('stateCode','33').one().stateName]).create()
    regionRegistration.set('isActive','N').update();postal.set('stateProvinceGeoId','33').update()
    def postalBill=makeRef('PW-QA-POSTAL-STATE','2026-12-12','2026-12-12T06:30:00Z')
    def resolved=nativeCall('zenith.purchase.VendorBillValidationServices.resolve#SupplyStates',[invoiceId:postalBill.invoiceId])
    check(resolved.supplierState=='33' && resolved.buyerState=='33','Owned supplier active postal state is resolved in a bounded batch')
    addressLink.set('thruDate',new java.sql.Timestamp(ec.user.nowTimestamp.time-86400000L)).update()
    nativeCall('zenith.purchase.VendorBillValidationServices.resolve#SupplyStates',[invoiceId:postalBill.invoiceId],true)
} finally {
    addressLink.set('thruDate',oldThru).update();postal.set('stateProvinceGeoId',oldState).update();regionRegistration.set('isActive',oldActive).update()
}

// Purchase orders show a family once, even when the query matches one of its variants.
[[id:'PW_QA_ORDER_BASE', name:'Sample PO Family', code:'PW-QA-ORDER-PARENT'],
 [id:'PW_QA_ORDER_CHILD', name:'Sample PO Family · Large', code:'PW-QA-ORDER-SKU']].each { item ->
    ec.entity.makeValue('mantle.product.Product').setAll([productId:item.id,productName:item.name,pseudoId:item.code,
        ownerPartyId:'PP_QA_A',productTypeEnumId:'PtAsset']).create()
}
ec.entity.makeValue('zenith.erp.inventory.VariantGroup').setAll([variantGroupId:'PW_QA_ORDER_GROUP',
    baseProductId:'PW_QA_ORDER_BASE',variantTypeEnumId:'VtSize']).create()
ec.entity.makeValue('zenith.erp.inventory.ProductVariant').setAll([variantId:'PW_QA_ORDER_VARIANT',
    variantGroupId:'PW_QA_ORDER_GROUP',productId:'PW_QA_ORDER_CHILD',attributeValue:'Large']).create()
ec.entity.makeValue('mantle.product.ProductIdentification').setAll([productId:'PW_QA_ORDER_CHILD',
    productIdTypeEnumId:'PidtSku',idValue:'PW-QA-ORDER-BARCODE']).create()
['Sample PO Family','PW-QA-ORDER-SKU','PW-QA-ORDER-BARCODE'].each { term ->
    check(invoke(false,[mode:'order-products',search:term]).options*.id==['PW_QA_ORDER_BASE'],'PO finder resolves a family once for '+term)
}
def orderCatalogIds = invoke(false,[mode:'order-products']).options*.id
check(orderCatalogIds.contains('PW_QA_ORDER_BASE') && !orderCatalogIds.contains('PW_QA_ORDER_CHILD'),
    'Opening the purchase order catalog lists parents before variant selection')
check(invoke(false,[mode:'products',search:'PW-QA-ORDER-SKU']).options*.id==['PW_QA_ORDER_CHILD'],
    'The invoice finder still returns a direct variant match')

// The typed write service still denies view-only accounts even when a screen's authz is emulated.
ec.entity.find('moqui.security.UserGroupMember').condition('userId','PP_QA_USER').condition('userGroupId','in',['ZENITH_ADMIN',approverGroup]).disableAuthz().list().each{it.delete()}
ec.user.logoutUser();assert ec.user.loginUser('purchase.pricing.qa','moqui')
check(invoke(false,[mode:'invoice'],id).canWrite==false,'View-only module permission is retained')
invoke(true,[invoiceId:id,version:read(id).version,header:header,lines:[line]],null,'save',true)
original.each{k,v -> check(snap(k)==v,'Outside/issued/Sales control unchanged: '+k)}
println('PURCHASE_WORKSPACE_CHECKS_PASSED='+checks)
