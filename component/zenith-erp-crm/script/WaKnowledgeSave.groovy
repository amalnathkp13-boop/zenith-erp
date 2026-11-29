def articles = { ec.entity.find('zenith.erp.crm.WaKnowledge').condition('organizationPartyId',waWrite.activeOrg) }
def row = knowledgeId ? articles().condition('knowledgeId',knowledgeId).forUpdate(true).one() : null
if (knowledgeId && !row) { ec.message.addError('Article unavailable.'); return }
if (!title?.trim() || title.size() > 120 || !content?.trim() || content.size() > 8000 || (!row && articles().count() >= 100)) {
    ec.message.addError('Use at most 100 articles with titles up to 120 characters and content up to 8000 characters.'); return
}
def values = [organizationPartyId:waWrite.activeOrg,title:title.trim(),content:content.trim()]
if (row) { row.setAll(values); row.update() }
else { row = ec.entity.makeValue('zenith.erp.crm.WaKnowledge').setAll(values); row.setSequencedIdPrimary(); row.create() }
