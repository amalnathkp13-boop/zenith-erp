def org = ec.user.getPreference('ACTIVE_ORGANIZATION')
vendors = []
if (!org || org == '_NA_' || vendorIds == []) return

def parties = ec.entity.find('mantle.party.PartyDetailAndRole')
        .condition('ownerPartyId', org).condition('roleTypeId', 'in', ['Supplier', 'Vendor'])
        .selectFields(['partyId', 'organizationName', 'firstName', 'lastName']).distinct(true)
if (vendorIds) parties.condition('partyId', 'in', vendorIds)
def rows = parties.orderBy('organizationName,firstName,lastName,partyId').list()
def ids = rows*.partyId
if (!ids) return

def emailRows = ec.entity.find('mantle.party.contact.PartyContactMechInfo')
        .condition('partyId', 'in', ids).condition('contactMechTypeEnumId', 'CmtEmailAddress')
        .conditionDate('fromDate', 'thruDate', ec.user.nowTimestamp).orderBy('-fromDate').list().groupBy { it.partyId }
def phoneRows = ec.entity.find('mantle.party.contact.PartyContactMechTelecomNumber')
        .condition('partyId', 'in', ids).conditionDate('fromDate', 'thruDate', ec.user.nowTimestamp)
        .orderBy('-fromDate').list().groupBy { it.partyId }
def addressRows = ec.entity.find('mantle.party.contact.PartyContactMechPostalAddress')
        .condition('partyId', 'in', ids).conditionDate('fromDate', 'thruDate', ec.user.nowTimestamp)
        .orderBy('-fromDate').list().groupBy { it.partyId }
def primary = { List contacts, String purpose -> contacts?.find { it.contactMechPurposeId == purpose } ?: contacts?.find() }

vendors = rows.collect { party ->
    def phone = primary(phoneRows[party.partyId], 'PhonePrimary')
    def address = primary(addressRows[party.partyId], 'PostalPrimary')
    [id:party.partyId, name:party.organizationName ?: [party.firstName, party.lastName].findAll().join(' ') ?: party.partyId,
     email:primary(emailRows[party.partyId], 'EmailPrimary')?.infoString?.trim() ?: '',
     phone:phone?.contactNumber ? [phone.countryCode ? '+' + phone.countryCode : '', phone.areaCode, phone.contactNumber].findAll().join(' ') : '',
     address:address ? [address.address1, address.address2, address.city, address.postalCode].findAll().join(', ') : '']
}
