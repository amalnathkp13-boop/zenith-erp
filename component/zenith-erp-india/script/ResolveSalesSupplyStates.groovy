// Called after the tax service has authorized the organization and customer.
// Read existing setup only; never create a registration or guess a state.
def stateName = { value ->
    java.text.Normalizer.normalize(value ?: '', java.text.Normalizer.Form.NFD)
            .replaceAll(/\p{M}/, '').toUpperCase(java.util.Locale.ROOT)
}
def stateCode = { value ->
    String region = value?.toString()?.trim()?.toUpperCase(java.util.Locale.ROOT)
    if (!region || region ==~ /[0-9]{2}/) return region
    def geo = ec.entity.find('moqui.basic.Geo').condition('geoId', region).useCache(true).one()
    def state = geo ? ec.entity.find('zenith.erp.india.IndiaState').useCache(true).list()
            .find { stateName(it.stateName) == stateName(geo.geoName) } : null
    state?.stateCode ?: region
}

def primaryAddressStates = { partyId ->
    if (!partyId) return []
    def contacts = ec.entity.find('mantle.party.contact.PartyContactMech')
            .condition('partyId', partyId).condition('contactMechPurposeId', 'PostalPrimary')
            .conditionDate('fromDate', 'thruDate', transactionDate).list()
    contacts.collect { contact ->
        def address = ec.entity.find('mantle.party.contact.PostalAddress')
                .condition('contactMechId', contact.contactMechId).one()
        address?.countryGeoId == 'IND' ? stateCode(address.stateProvinceGeoId) : null
    }.findAll { it }.unique()
}

if (!supplierStateCode) {
    supplierStateCode = ec.entity.find('zenith.erp.india.IndiaGstConfig')
            .condition('organizationPartyId', organizationPartyId).limit(1).one()?.stateCode
}
if (!supplierStateCode) {
    def registration = ec.service.sync().name('zenith.tax.TaxServices.get#PartyTaxRegistration')
            .parameters([partyId:organizationPartyId, countryGeoId:'IND', registrationTypeEnumId:'TrtGstin']).call()
    supplierStateCode = registration?.regionGeoId
    if (!supplierStateCode) {
        def states = primaryAddressStates(organizationPartyId)
        if (states.size() == 1) supplierStateCode = states.first()
    }
}
supplierStateCode = stateCode(supplierStateCode)

buyerStateAmbiguous = false
if (!buyerStateCode && customerPartyId) {
    def registration = ec.service.sync().name('zenith.tax.TaxServices.get#PartyTaxRegistration')
            .parameters([partyId:customerPartyId, countryGeoId:'IND', registrationTypeEnumId:'TrtGstin']).call()
    buyerStateCode = registration?.regionGeoId ?: (registration?.registrationNumber?.length() == 15 ? registration.registrationNumber.substring(0,2) : null)
}
if (!buyerStateCode && !zeroRatedSupply) {
    def states = primaryAddressStates(customerPartyId)
    // Multiple current primary states require an explicit place of supply.
    buyerStateAmbiguous = states.size() > 1
    if (states.size() == 1) buyerStateCode = states.first()
}
buyerStateCode = stateCode(buyerStateCode)
