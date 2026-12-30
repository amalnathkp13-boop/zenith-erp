// Catalog pages return only photo availability. The browser fetches visible images separately.
if (!photoOrganizationId || !photoProductIds) return [] as Set
return ec.entity.find('zenith.erp.inventory.ProductEditorImage')
    .condition('organizationPartyId', photoOrganizationId)
    .condition('productId', 'in', photoProductIds)
    .selectField('productId').disableAuthz().list()*.productId as Set
