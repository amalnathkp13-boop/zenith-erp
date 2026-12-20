if (getBinding().variables.embeddingKey && (embeddingKey.size()>4096 || embeddingKey =~ /[\r\n]/)) { ec.message.addError('Enter a valid embedding API key.'); return }
if (!(provider in ['OpenAI','Anthropic']) || !(modelName ==~ /[A-Za-z0-9][A-Za-z0-9._:-]{0,99}/) ||
        !(botEnabled in ['Y','N']) || !(maxReplies in 1..10) || (apiKey && (apiKey.size() > 4096 || apiKey =~ /[\r\n]/))) {
    ec.message.addError('Choose a provider, model, status, and a reply cap between 1 and 10.'); return
}
def config = ec.entity.find('zenith.erp.crm.WaAiConfig').condition('organizationPartyId',waWrite.activeOrg).forUpdate(true).limit(1).list().find()
if ((!config?.apiKey || provider != config.provider) && !apiKey?.trim()) {
    ec.message.addError('Enter an API key for the selected provider.'); return
}
def values = [organizationPartyId:waWrite.activeOrg,provider:provider,modelName:modelName,botEnabled:botEnabled,maxReplies:maxReplies]
if (apiKey?.trim()) values.apiKey = apiKey.trim()
if (config) { config.setAll(values); config.update() }
else ec.entity.makeValue('zenith.erp.crm.WaAiConfig').setAll(values).create()

// Semantic search is an explicit administrator opt-in; a separate OpenAI key works with either reply provider.
if (getBinding().variables.embeddingsEnabled in ['Y','N']) {
 config=ec.entity.find('zenith.erp.crm.WaAiConfig').condition('organizationPartyId',waWrite.activeOrg).limit(1).list().find()
 config.embeddingsEnabled=embeddingsEnabled
 if (getBinding().variables.embeddingKey?.trim()) config.embeddingKey=embeddingKey.trim()
 config.update()
}
