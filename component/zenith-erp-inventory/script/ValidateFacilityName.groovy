// Existing duplicate names do not prevent unrelated edits. Validate only a new name or owner.
if (!parameters.containsKey('facilityName') && !parameters.containsKey('ownerPartyId')) return
def current = parameters.facilityId ? ec.entity.find('mantle.facility.Facility')
        .condition('facilityId', parameters.facilityId).one() : null
def owner = parameters.containsKey('ownerPartyId') ? parameters.ownerPartyId : current?.ownerPartyId
def name = (parameters.containsKey('facilityName') ? parameters.facilityName : current?.facilityName)?.toString()?.trim()
if (!owner || !name) return
if (current && current.ownerPartyId == owner && current.facilityName?.trim()?.equalsIgnoreCase(name)) return
// Serialize name assignments within one organization, including concurrent creates and renames.
ec.entity.find('mantle.party.Party').condition('partyId', owner).forUpdate(true).one()
def query = ec.entity.find('mantle.facility.Facility')
query.makeEntityDynamicView().addMemberEntity('F', 'mantle.facility.Facility', null, null, null)
        .addAlias('F', 'facilityId').addAlias('F', 'ownerPartyId')
        .addAlias('F', 'normalizedName', 'facilityName', 'trim')
query.condition('ownerPartyId', owner).condition(ec.entity.conditionFactory
        .makeCondition('normalizedName', org.moqui.entity.EntityCondition.EQUALS, name).ignoreCase())
if (current) query.condition('facilityId', 'not-equals', current.facilityId)
if (query.useCache(false).limit(1).list()) {
    ec.message.addValidationError(null, 'facilityName', null,
            'A facility with this name already exists. Please enter a unique name.', null)
    return
}
if (parameters.containsKey('facilityName')) parameters.facilityName = name
