// Rotation members in order, who is eligible now, who is next, and who follows next.
// Eligibility reuses the lead assignment rules, so a member who loses CRM access is skipped.
def members = ec.entity.find('zenith.erp.crm.CrmLeadRotationMember').condition('organizationPartyId', organizationPartyId)
        .orderBy(['sequenceNum','userId']).disableAuthz().list()
def valid = ec.resource.script('component://zenith-erp-crm/script/AssignmentCandidates.groovy', null,
        [recordType:'Lead', organizationPartyId:organizationPartyId])*.userId.toSet()
def names = members ? ec.entity.find('moqui.security.UserAccount').condition('userId', 'in', members*.userId)
        .selectFields(['userId','userFullName','username']).disableAuthz().list()
        .collectEntries { [(it.userId): (it.userFullName ?: it.username)] } : [:]
def rows = members.collect { [userId:it.userId, userName:names[it.userId] ?: it.userId, sequenceNum:it.sequenceNum,
        isActive:it.isActive == 'Y' ? 'Y' : 'N', eligible:it.isActive == 'Y' && valid.contains(it.userId)] }
def eligible = rows.findAll { it.eligible }
// Start at the stored pointer. If that member is paused or ineligible, take the next eligible one after it.
int start = rows.findIndexOf { it.userId == nextUserId }
def next = !eligible ? null : (start < 0 ? eligible[0] : (rows.drop(start) + rows.take(start)).find { it.eligible })
def after = next ? eligible[(eligible.indexOf(next) + 1) % eligible.size()] : null
return [members:rows, next:next, after:after]
