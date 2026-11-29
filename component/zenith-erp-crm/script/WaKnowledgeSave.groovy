def articles = { ec.entity.find('zenith.erp.crm.WaKnowledge').condition('organizationPartyId',waWrite.activeOrg) }
def row = knowledgeId ? articles().condition('knowledgeId',knowledgeId).forUpdate(true).limit(1).list().find() : null
if (knowledgeId && !row) { ec.message.addError('Article unavailable.'); return }
if (!title?.trim() || title.size() > 120 || !content?.trim() || content.size() > 8000 || (!row && articles().count() >= 100)) {
    ec.message.addError('Use at most 100 articles with titles up to 120 characters and content up to 8000 characters.'); return
}
def values = [organizationPartyId:waWrite.activeOrg,title:title.trim(),content:content.trim()]
def config=ec.entity.find('zenith.erp.crm.WaAiConfig').condition('organizationPartyId',waWrite.activeOrg).limit(1).list().find()
values.embeddingJson=null
if (config?.embeddingsEnabled=='Y') {
 def vector=ec.resource.script('component://zenith-erp-crm/script/WaEmbedding.groovy',null,[key:config.embeddingKey ?: (config.provider=='OpenAI' ? config.apiKey : null),textValue:title+' '+content])
 if (vector) values.embeddingJson=groovy.json.JsonOutput.toJson(vector)
 else ec.message.addMessage('Article saved for keyword search. Semantic indexing was unavailable; check the embedding key and save again.')
}
if (row) { row.setAll(values); row.update() }
else { row = ec.entity.makeValue('zenith.erp.crm.WaKnowledge').setAll(values); row.setSequencedIdPrimary(); row.create() }
