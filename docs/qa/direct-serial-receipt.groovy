assert System.getProperty('pos.qa.disposable') == 'true'
ec.artifactExecution.disableAuthz();ec.user.internalLoginUser('john.doe');ec.user.setPreference('ACTIVE_ORGANIZATION','POS_QA_A')
int checks=0
def expect={boolean ok,String label -> assert ok:label;checks++;println 'PASS '+label}
def prefix='QA_DR_'+UUID.randomUUID().toString().take(8)
def cases=[
 [name:'missing',text:'',bad:true],[name:'mismatch',text:'A',bad:true],[name:'duplicate',text:'A\na',bad:true],
 [name:'registered',text:'A\nB',bad:true,registered:true],[name:'fractional',text:'A',qty:1.5G,bad:true],
 [name:'foreign facility',text:'A\nB',foreign:true,bad:true],[name:'valid',text:' A \r\n B ',bad:false],
 [name:'plain',text:'',plain:true,bad:false],[name:'plain serials',text:'A\nB',plain:true,bad:true]
]
for(c in cases){def began=ec.transaction.begin(null)
try{
 def id=prefix+'_'+checks
 ec.entity.makeValue('mantle.product.Product').setAll([productId:id,productName:'Disposable direct serial receipt',productTypeEnumId:'PtAsset',ownerPartyId:'POS_QA_A',enableSerialTracking:c.plain?'N':'Y',enableBatchTracking:'Y',inventoryTracked:'Y']).create()
 if(c.registered){ec.service.sync().name('zenith.inventory.SerialTrackingServices.register#TrackedSerial').parameters([productId:id,facilityId:'POS_QA_A_FAC',serialNumber:'a',batchNumber:'QA-LOT']).call();expect(!ec.message.hasError(),'registered duplicate fixture')}
 ec.message.clearAll()
 def result=ec.service.sync().name('zenith.inventory.ReceiptServices.receive#Stock').parameters([productId:id,facilityId:c.foreign?'POS_QA_B_FAC':'POS_QA_A_FAC',quantityAccepted:c.qty?:2G,valuationRate:'100',batchNumber:'QA-LOT',serialNumbersText:c.text]).call()
 expect(ec.message.hasError()==c.bad,c.name+' direct result '+ec.message.errorsString)
 if(!c.bad){
  def lot=ec.entity.find('mantle.product.asset.Asset').condition('assetId',result.assetId).useCache(false).one()
  expect(lot.quantityOnHandTotal==2G&&lot.availableToPromiseTotal==2G&&lot.valuationRate==100G,'exact direct stock/cost')
  def serials=ec.entity.find('zenith.erp.inventory.ProductSerialNumber').condition('assetId',lot.assetId).list()
  expect(serials.size()==(c.plain?0:2),'direct serial count matches units')
  if(!c.plain){expect(serials.every{it.statusId=='SnInStock'&&it.batchNumber=='QA-LOT'&&!it.purchaseOrderId},'direct lot linked without invented purchase order');expect(ec.entity.find('zenith.erp.inventory.SerialNumberHistory').condition('serialNumberId','in',serials*.serialNumberId).count()==2,'one direct registration audit per unit')}
 }
}finally{ec.message.clearAll();ec.transaction.rollback(began,'Disposable direct serial QA rollback',null)}}
expect(ec.entity.find('mantle.product.Product').condition('ownerPartyId','POS_QA_A').condition('productId','like',prefix+'%').count()==0,'direct assertion fixtures rolled back')
println 'DIRECT_SERIAL_CHECKS_PASS '+checks
