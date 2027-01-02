// One organization lock serializes duplicate checks across products and users.
ec.entity.find('mantle.party.Organization').condition('partyId',guard.organizationPartyId).forUpdate(true).one()
def product = ec.entity.find('mantle.product.Product').condition('productId',productId).one()
def facility = ec.entity.find('mantle.facility.Facility').condition('facilityId',facilityId).one()
if (!product || product.ownerPartyId != guard.organizationPartyId || !(product.productTypeEnumId in ['PtAsset', 'PtDigitalAsset']) || product.enableSerialTracking != 'Y') { ec.message.addError('Choose a serial-tracked product (physical asset or digital asset) from your organization.'); return }
if (!facility || facility.ownerPartyId != guard.organizationPartyId) { ec.message.addError('Choose a location from your organization.'); return }
serialNumberIds = []
if (!serialNumbers || serialNumbers.size() > 1000) { ec.message.addError('Enter between 1 and 1000 serial numbers.'); return }
def numbers = serialNumbers.collect { it?.toString()?.trim() ?: '' }
if (numbers.any { !it || it.length() > 100 || it.any { c -> Character.isISOControl((char)c) } }) { ec.message.addError('Enter a serial number of 1–100 characters without control characters.'); return }
def keys = numbers.collect { it.toUpperCase(Locale.ROOT) }
if (new HashSet(keys).size() != keys.size()) { ec.message.addError('Each received unit must have a unique serial number.'); return }
def condition = ec.entity.conditionFactory.makeCondition('serialNumber',org.moqui.entity.EntityCondition.IN,keys).ignoreCase()
if (ec.entity.find('zenith.erp.inventory.ProductSerialNumberView').condition('ownerPartyId',guard.organizationPartyId).condition(condition).limit(1).list()) { ec.message.addError('This serial number is already registered in your organization.'); return }
def parseDate = { value -> value ? java.time.LocalDate.parse(value.toString()) : null }
def received; def warranty
try { received = parseDate(receivedDate) ?: java.time.LocalDate.now(java.time.ZoneId.of(ec.user.timeZone.ID)); warranty = parseDate(warrantyExpiryDate) }
catch (Exception e) { ec.message.addError('Enter valid calendar dates.'); return }
def today = java.time.LocalDate.now(java.time.ZoneId.of(ec.user.timeZone.ID))
if (received.isAfter(today) || (warranty && warranty.isBefore(received))) { ec.message.addError('Received date cannot be in the future; warranty expiry cannot precede receipt.'); return }
def batch = batchNumber?.toString()?.trim()
if ((batch?.length() ?: 0) > 100 || (product.enableBatchTracking == 'Y' && !batch) || (notes?.toString()?.length() ?: 0) > 4000) { ec.message.addError('Enter a valid batch and notes. Batch-tracked products require a batch number.'); return }
if (supplierPartyId) {
    def supplier = ec.entity.find('mantle.party.Party').condition('partyId',supplierPartyId).condition('ownerPartyId',guard.organizationPartyId).one()
    if (supplier?.ownerPartyId != guard.organizationPartyId || !ec.entity.find('mantle.party.PartyRole').condition('partyId',supplierPartyId).condition('roleTypeId','in',['Vendor','Supplier']).count()) { ec.message.addError('Choose a supplier from your organization.'); return }
}
def receiptOrderId = null
if (assetId) {
    def asset = ec.entity.find('mantle.product.asset.Asset').condition('assetId',assetId).one()
    if (!asset || asset.ownerPartyId != guard.organizationPartyId || asset.productId != productId || asset.facilityId != facilityId ||
            asset.statusId != 'AstAvailable' || asset.quantityOnHandTotal != numbers.size() || asset.availableToPromiseTotal != numbers.size() ||
            (asset.batchNumber?.trim() ?: '') != (batch ?: '') ||
            ec.entity.find('zenith.erp.inventory.ProductSerialNumber').condition('assetId',assetId).limit(1).list()) {
        ec.message.addError('Choose an available, unregistered receipt lot matching the product, location, quantity and batch.'); return
    }
    receiptOrderId = asset.acquireOrderId
}
for (number in numbers) {
    def record = ec.entity.makeValue('zenith.erp.inventory.ProductSerialNumber').setAll([productId:productId,serialNumber:number,assetId:assetId,purchaseOrderId:receiptOrderId,facilityId:facilityId,statusId:'SnInStock',receivedDate:java.sql.Date.valueOf(received),warrantyExpiryDate:warranty ? java.sql.Date.valueOf(warranty) : null,batchNumber:batch,supplierPartyId:supplierPartyId,notes:notes]).setSequencedIdPrimary().create()
    serialNumberIds.add(record.serialNumberId)
    ec.entity.makeValue('zenith.erp.inventory.SerialNumberHistory').setAll([serialNumberId:record.serialNumberId,eventDate:ec.user.nowTimestamp,eventType:'Register',toStatusId:'SnInStock',toFacilityId:facilityId,performedByUserId:ec.user.userId,notes:notes]).setSequencedIdPrimary().create()
}
ec.message.addMessage(assetId ? 'Received serial numbers registered.' : 'Serial number registered. Registration records identity; use Receiving to post stock quantities.')
