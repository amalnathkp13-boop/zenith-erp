import groovy.json.JsonOutput

def find = { String name -> ec.entity.find(name) }
def org = rfqOrgId && rfqOrgId != '_NA_' ? rfqOrgId : '__NO_ORGANIZATION__'
def header = rfqId ? find('zenith.erp.purchase.PurchaseRfq')
        .condition([rfqId:rfqId, organizationPartyId:org]).one() : null
rfqWorkspaceDenied = rfqId && (!header || header.organizationPartyId != org)

def items = header ? find('zenith.erp.purchase.PurchaseRfqItem').condition('rfqId',header.rfqId)
        .orderBy('rfqItemSeqId').list() : []
def recipients = header ? find('zenith.erp.purchase.PurchaseRfqRecipient').condition('rfqId',header.rfqId)
        .orderBy('vendorPartyId').list() : []
def productIds = items*.productId.findAll().unique()
def products = productIds ? find('mantle.product.Product').condition('ownerPartyId',org).condition('productId','in',productIds)
        .selectFields(['productId','pseudoId','productName','amountUomId']).list().collectEntries { [(it.productId):it] } : [:]
def unitIds = (items*.uomId + products.values()*.amountUomId).findAll().unique()
def units = unitIds ? find('moqui.basic.Uom').condition('uomId','in',unitIds).list()
        .collectEntries { [(it.uomId):it.abbreviation == 'ea' ? 'Each' : (it.abbreviation ?: it.description)] } : [:]
rfqVendors = org == '__NO_ORGANIZATION__' || rfqWorkspaceDenied ? [] : ec.service.sync()
        .name('zenith.purchase.RfqServices.get#VendorContacts').call().vendors
def currency = header?.estimateCurrencyUomId ?: find('zenith.erp.base.CompanySettings')
        .condition([organizationPartyId:org, settingKey:'CURRENCY_UOM_ID']).one()?.settingValue ?: 'INR'
def vendorRegions = rfqVendors ? find('zenith.erp.india.IndiaGstin').condition('partyId','in',rfqVendors*.id)
        .condition('isActive','Y').selectFields(['partyId','stateCode']).list().groupBy { it.partyId }
        .collectEntries { party, registrations ->
            def regions = registrations*.stateCode.unique()
            [(party):regions.size() == 1 ? regions[0] : null]
        } : [:]
def buyerRegion = find('zenith.erp.india.IndiaGstConfig').condition('organizationPartyId',org).one()?.stateCode
rfqGroups = find('mantle.product.category.ProductCategory').condition('ownerPartyId',org)
        .selectFields(['productCategoryId','categoryName']).orderBy('categoryName').list()
rfqStores = find('mantle.facility.Facility').condition('ownerPartyId',org)
        .selectFields(['facilityId','facilityName']).orderBy('facilityName').list()

def date = { value -> value ? ec.l10n.format(value, 'yyyy-MM-dd') : '' }
rfqWorkspaceJson = JsonOutput.toJson([
    id:header?.rfqId, reference:header?.rfqNumber, stamp:header?.lastUpdatedStamp?.time?.toString(),
    status:header?.statusId ?: 'RfqDraft', date:header ? date(header.rfqDate) : date(ec.user.nowTimestamp),
    organization:rfqOrganization?.organizationName ?: rfqOrgId ?: '', closingDate:date(header?.closingDate),
    requiredByDate:header?.requiredByDate?.toString() ?: '',
    currency:currency, buyerRegion:buyerRegion, vendorRegions:vendorRegions,
    description:header?.description ?: '', remarks:header?.remarks ?: '',
    paymentTerms:header?.paymentTerms ?: '', freightTerms:header?.freightTerms ?: '',
    includeEstimateGst:header?.includeEstimateGst != 'N', reverseCharge:header?.reverseCharge == 'Y', quoteBeforeGst:header?.quoteBeforeGst == 'Y',
    locked:header && (header.statusId != 'RfqDraft' || recipients.any { it.sentDate != null || it.attemptedDate != null }),
    recipients:recipients.collect { [id:it.vendorPartyId, sent:it.sentDate != null, attempted:it.attemptedDate != null] },
    items:items.collect { item ->
        def product = products[item.productId]
        def unitId = item.uomId ?: product?.amountUomId ?: ''
        [id:item.rfqItemSeqId, productId:item.productId ?: '', code:product?.pseudoId ?: product?.productId ?: '',
         name:product?.productName ?: '', description:item.description ?: '', quantity:item.quantity?.stripTrailingZeros()?.toPlainString(),
         uomId:unitId, unitLabel:units[unitId] ?: (unitId in ['ea','OTH_ea'] ? 'Each' : unitId),
         productTaxCode:item.productTaxCode ?: '', requiredByDate:date(item.requiredByDate), estimatePriceSource:item.estimatePriceSource,
         estimatedUnitAmount:item.estimatedUnitAmount?.stripTrailingZeros()?.toPlainString(),
         estimatedDiscountPercent:item.estimatedDiscountPercent?.stripTrailingZeros()?.toPlainString(),
         estimatedGstRate:item.estimatedGstRate?.stripTrailingZeros()?.toPlainString()]
    }
])
