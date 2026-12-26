assert System.getProperty('pos.qa.disposable') == 'true'
ec.artifactExecution.disableAuthz();ec.user.internalLoginUser('john.doe');ec.user.setPreference('ACTIVE_ORGANIZATION','POS_QA_A')
int checks=0
def expect={boolean ok,String label -> assert ok:label;checks++;println 'PASS '+label}
def prefix='QA_SR_'+UUID.randomUUID().toString().take(8)
def cases=[
 [label:'missing',text:'',bad:true],[label:'few',text:'A',bad:true],[label:'many',text:'A\nB\nC',bad:true],
 [label:'duplicate',text:'A\na',bad:true],[label:'control',text:'A\tB\nC',bad:true],
 [label:'registered',text:'A\nB',bad:true,registered:true],
 [label:'fractional',qty:1.5G,text:'A',bad:true],[label:'oversized',qty:1001G,text:'A',bad:true],
 [label:'foreign location',text:'A\nB',bad:true,foreign:true],
 [label:'valid',text:' A \r\n B ',bad:false],[label:'plain',text:'',bad:false,plain:true]
]
for (c in cases) {
 def began=ec.transaction.begin(null)
 try {
  def id=prefix+'_'+checks
  ec.entity.makeValue('mantle.product.Product').setAll([productId:id,ownerPartyId:'POS_QA_A',productName:'Disposable serial receipt',productTypeEnumId:'PtAsset',enableSerialTracking:c.plain?'N':'Y',enableBatchTracking:'Y',inventoryTracked:'Y']).create()
  ec.entity.makeValue('mantle.order.OrderHeader').setAll([orderId:id,statusId:'OrderApproved',documentType:'PURCHASE_ORDER',currencyUomId:'INR',entryDate:ec.user.nowTimestamp]).create()
  ec.entity.makeValue('mantle.order.OrderPart').setAll([orderId:id,orderPartSeqId:'01',customerPartyId:'POS_QA_A',vendorPartyId:'POS_QA_B',statusId:'OrderApproved']).create()
  ec.entity.makeValue('mantle.order.OrderItem').setAll([orderId:id,orderItemSeqId:'00001',orderPartSeqId:'01',productId:id,quantity:1001G,unitAmount:100G]).create()
  ec.message.clearAll()
  if(c.registered) {
   ec.service.sync().name('zenith.inventory.SerialTrackingServices.register#TrackedSerial').parameters([productId:id,facilityId:'POS_QA_A_FAC',serialNumber:'a',batchNumber:'QA-LOT']).call()
   expect(!ec.message.hasError(),'pre-existing serial fixture registered')
  }
  def result=ec.service.sync().name('zenith.inventory.ReceiptServices.receive#Stock').parameters([
   orderId:id,orderItemSeqId:'00001',facilityId:c.foreign?'POS_QA_B_FAC':'POS_QA_A_FAC',quantityAccepted:c.qty?:2G,
   serialNumbersText:c.text,batchNumber:'QA-LOT',expiryDate:java.time.LocalDate.now().plusDays(30).toString()]).call()
  expect(ec.message.hasError()==c.bad,c.label+' receipt result '+ec.message.errorsString)
  if(!c.bad) {
   def asset=ec.entity.find('mantle.product.asset.Asset').condition('assetId',result.assetId).useCache(false).one()
   expect(asset.quantityOnHandTotal==2G&&asset.availableToPromiseTotal==2G&&asset.valuationRate==100G,'exact stock and recorded PO cost')
   def serials=ec.entity.find('zenith.erp.inventory.ProductSerialNumber').condition('assetId',asset.assetId).list()
   expect(serials.size()==(c.plain?0:2),'serial count matches received units')
   if(!c.plain) {
    expect(serials.every{it.statusId=='SnInStock'&&it.batchNumber=='QA-LOT'&&it.purchaseOrderId==id},'serial stock status and PO/batch linkage')
    expect(ec.entity.find('zenith.erp.inventory.SerialNumberHistory').condition('serialNumberId','in',serials*.serialNumberId).count()==2,'one audit per received serial')
   }
   def totals=ec.service.sync().name('zenith.inventory.ReceiptServices.get#OrderReceiptQuantities').parameter('orderId',id).call()
   expect(totals.receivedByItem['00001']==2G,'PO received quantity advances')
  }
 } finally {ec.message.clearAll();ec.transaction.rollback(began,'Disposable serial receipt QA rollback',null)}
}
// The public single-serial service retains identity-only registration and duplicate rejection.
def began=ec.transaction.begin(null)
try {
 def id=prefix+'_SINGLE'
 ec.entity.makeValue('mantle.product.Product').setAll([productId:id,ownerPartyId:'POS_QA_A',productName:'Disposable serial registration',productTypeEnumId:'PtAsset',enableSerialTracking:'Y']).create()
 def first=ec.service.sync().name('zenith.inventory.SerialTrackingServices.register#TrackedSerial').parameters([productId:id,facilityId:'POS_QA_A_FAC',serialNumber:' QA-single ']).call()
 expect(!ec.message.hasError()&&first.serialNumberId,'legacy single registration remains usable')
 expect(ec.entity.find('mantle.product.asset.Asset').condition('productId',id).count()==0,'single registration does not post stock')
 ec.service.sync().name('zenith.inventory.SerialTrackingServices.register#TrackedSerial').parameters([productId:id,facilityId:'POS_QA_A_FAC',serialNumber:'qa-SINGLE']).call()
 expect(ec.message.hasError(),'legacy case-insensitive duplicate rejection retained')
} finally {ec.message.clearAll();ec.transaction.rollback(began,'Disposable single serial QA rollback',null)}
expect(ec.entity.find('mantle.product.Product').condition('ownerPartyId','POS_QA_A').condition('productId','like',prefix+'%').count()==0,'all receipt fixtures rolled back')
println 'PO_SERIAL_CHECKS_PASS '+checks
