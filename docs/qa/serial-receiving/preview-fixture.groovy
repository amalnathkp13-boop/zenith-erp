assert System.getProperty('pos.qa.disposable') == 'true'
ec.artifactExecution.disableAuthz();ec.user.internalLoginUser('john.doe');ec.user.setPreference('ACTIVE_ORGANIZATION','CITEST_ORG_A')
def began=ec.transaction.begin(null)
try {
 if(!ec.entity.find('mantle.product.Product').condition('productId','QA_SERIAL_PREVIEW').one()) {
  ec.entity.makeValue('mantle.product.Product').setAll([productId:'QA_SERIAL_PREVIEW',productName:'Disposable serial-tracked phone',productTypeEnumId:'PtAsset',ownerPartyId:'CITEST_ORG_A',enableSerialTracking:'Y',enableBatchTracking:'N',inventoryTracked:'Y',mrpAmount:25000G]).create()
 }
 for(suffix in ['APPS','QAPPS','REVIEW']) {
  def id='QA_SERIAL_PO_'+suffix
  if(!ec.entity.find('mantle.order.OrderHeader').condition('orderId',id).one()) {
   ec.entity.makeValue('mantle.order.OrderHeader').setAll([orderId:id,orderName:'Disposable serial receiving '+suffix,statusId:'OrderApproved',documentType:'PURCHASE_ORDER',currencyUomId:'INR',entryDate:ec.user.nowTimestamp]).create()
   ec.entity.makeValue('mantle.order.OrderPart').setAll([orderId:id,orderPartSeqId:'01',customerPartyId:'CITEST_ORG_A',vendorPartyId:'POS_QA_B',statusId:'OrderApproved']).create()
   ec.entity.makeValue('mantle.order.OrderItem').setAll([orderId:id,orderItemSeqId:'00001',orderPartSeqId:'01',productId:'QA_SERIAL_PREVIEW',quantity:suffix=='APPS'?4G:2G,unitAmount:25000G]).create()
  }
 }
 ec.transaction.commit(began)
} catch(Throwable e) {ec.transaction.rollback(began,'QA serial preview failed',e);throw e}
println 'SERIAL_PREVIEW_READY'
