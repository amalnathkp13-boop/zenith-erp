import groovy.json.JsonOutput
import groovy.json.JsonSlurper

List variableNames(String text) {
    def variables = (text =~ /\{\{([a-z][a-z0-9_]{0,63}|[1-9][0-9]?)\}\}/).collect { it[1] }.unique()
    if (text.replaceAll(/\{\{([a-z][a-z0-9_]{0,63}|[1-9][0-9]?)\}\}/, '').contains('{{') ||
            variables.size() > 20) throw new IllegalArgumentException('Unsupported template placeholder format.')
    if (!variables) return variables
    if (variables[0].isNumber()) {
        if (!variables.every { it.isNumber() } ||
                variables.collect { it.toInteger() }.sort() != (1..variables.size()).toList())
            throw new IllegalArgumentException('Positional template placeholders must be consecutive.')
        return variables.sort { it.toInteger() }
    }
    if (variables.any { it.isNumber() }) throw new IllegalArgumentException('Template mixes named and positional placeholders.')
    return variables
}

List describe(List components) {
    def schema = []
    components.each { component ->
        String type = component.type?.toLowerCase()
        if (type == 'header' && component.format in ['IMAGE','VIDEO','DOCUMENT']) {
            schema << [type:'header',mediaType:component.format.toLowerCase()]
        } else if (type == 'header' && !(component.format in [null,'TEXT'])) {
            throw new IllegalArgumentException('Requires an unsupported template header.')
        } else if (type == 'buttons') {
            (component.buttons ?: []).eachWithIndex { button, index ->
                if (!(button.type in ['URL','PHONE_NUMBER','QUICK_REPLY']))
                    throw new IllegalArgumentException('Requires an unsupported button type.')
                def variables = variableNames(button.url?.toString() ?: '')
                if (variables) {
                    if (button.type != 'URL' || variables != ['1'])
                        throw new IllegalArgumentException('Requires an unsupported button parameter.')
                    schema << [type:'button',sub_type:'url',index:index.toString(),names:variables]
                }
            }
        } else if (type in ['header','body','footer']) {
            def variables = variableNames(component.text?.toString() ?: '')
            if (variables && type == 'footer') throw new IllegalArgumentException('Requires a footer parameter.')
            if (variables) schema << [type:type,names:variables]
        } else {
            throw new IllegalArgumentException('Requires an unsupported template component.')
        }
    }
    return schema
}

boolean headerReady(template, account, at) {
    return !template.headerMediaType ||
            (account?.phoneNumberId && at && (template.headerMediaId ==~ /[0-9]{5,30}/) &&
             template.headerMediaPhoneId == account?.phoneNumberId &&
             template.headerMediaExpiresAt?.after(at))
}

def parser = new JsonSlurper()
if (operation == 'describe') {
    try {
        def schema = describe(components)
        def fields = schema.findAll { !it.mediaType }.collectMany { part ->
            String section = part.type == 'button' ? "button${part.index}" : part.type
            part.names.collect { "${section}.${it}".toString() }
        }
        return [schema:JsonOutput.toJson(schema), fields:fields.join(', '), mediaType:schema.find { it.mediaType }?.mediaType]
    } catch (IllegalArgumentException invalid) {
        return [unsupported:invalid.message]
    }
}

if (operation == 'headerReady') return headerReady(template, account, at)
def mediaAccount = getBinding().variables.account
def now = getBinding().variables.at
if (!headerReady(template, mediaAccount, now))
    throw new IllegalArgumentException('Upload an active media header in WhatsApp Settings for this template.')

def schema = template.componentSchema ? parser.parseText(template.componentSchema) : []
def values = [:]
if (valuesJson?.trim()) {
    if (valuesJson.size() > 12000)
        throw new IllegalArgumentException('Template values must fit within 12,000 characters.')
    try { values = parser.parseText(valuesJson) }
    catch (Exception malformed) { throw new IllegalArgumentException('Template values must be a JSON object.') }
}
if (!(values instanceof Map) || !values.values().every { it instanceof String })
    throw new IllegalArgumentException('Enter template values as a JSON object of strings.')
def expectedKeys = []
def parts = schema.collect { part ->
    if (part.mediaType) {
        if (part.mediaType != template.headerMediaType)
            throw new IllegalArgumentException('Sync the template again before using this media header.')
        return [type:'header',parameters:[[type:part.mediaType,(part.mediaType):[id:template.headerMediaId]]]]
    }
    String section = part.type == 'button' ? "button${part.index}" : part.type
    def parameters = part.names.collect { name ->
        String key = "${section}.${name}"
        expectedKeys << key
        def replacement = values[key]
        if (replacement == '$name') replacement = contact.displayName ?: contact.phoneNumber
        if (replacement == '$phone') replacement = contact.phoneNumber
        if (replacement?.startsWith('$custom.')) {
            def custom = contact.customFieldsJson ? parser.parseText(contact.customFieldsJson) : [:]
            replacement = custom[replacement.substring(8)]?.toString()
        }
        if (!replacement?.trim() || replacement.size() > 1024 || replacement =~ /[\r\n\t]/)
            throw new IllegalArgumentException("Provide a valid template value for ${key}.".toString())
        def parameter = [type:'text',text:replacement.trim()]
        if (name ==~ /[a-z][a-z0-9_]*/) parameter.parameter_name = name
        return parameter
    }
    def component = [type:part.type,parameters:parameters]
    if (part.type == 'button') component += [sub_type:part.sub_type,index:part.index]
    return component
}
if ((values.keySet() as Set) != (expectedKeys as Set))
    throw new IllegalArgumentException('Template values must match the selected template fields.')
def request = [name:template.templateName,language:[code:template.languageCode]]
if (parts) request.components = parts
return request
