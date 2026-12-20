def phone = phoneNumber?.toString()?.replaceAll(/[\s()+-]/,'')
if (!(phone ==~ /[1-9][0-9]{7,14}/)) throw new IllegalArgumentException('Enter an international phone number including the country code.')
// Ten digits starting 6 to 9 is an Indian mobile typed without 91. A + marks a real ten digit international number.
if (!getBinding().variables.savedContact && phone ==~ /[6-9][0-9]{9}/ && !phoneNumber.toString().trim().startsWith('+'))
    throw new IllegalArgumentException('Start the phone number with its country code, for example +91.')
def name=displayName?.toString()?.trim()
if (!name || name.size()>200) throw new IllegalArgumentException('Enter a name of up to 200 characters.')
def tagList=(tags ?: '').toString().split(',').collect { it.trim() }.findAll { it }.unique()
if (tagList.size()>30 || tagList.any { it.size()>50 }) throw new IllegalArgumentException('Use at most 30 tags, each up to 50 characters.')
def raw=customFieldsJson?.toString()?.trim() ?: '{}'
if (raw.size()>16000) throw new IllegalArgumentException('Custom fields are too large.')
def fields
try { fields=new groovy.json.JsonSlurper().parseText(raw) } catch (Exception ignored) { throw new IllegalArgumentException('Custom fields must be a JSON object.') }
if (!(fields instanceof Map) || fields.size()>40 || fields.any { k,v -> !(k ==~ /[A-Za-z][A-Za-z0-9_]{0,49}/) || !(v instanceof String || v instanceof Number || v instanceof Boolean || v==null) || v?.toString()?.size()>1000 }) throw new IllegalArgumentException('Use up to 40 named custom fields with simple values.')
return [phoneNumber:phone,displayName:name,tagsJson:groovy.json.JsonOutput.toJson(tagList),customFieldsJson:groovy.json.JsonOutput.toJson(fields)]
