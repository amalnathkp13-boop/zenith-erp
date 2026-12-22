// Returns a closure giving the key used to compare two phone numbers, so +91 98765 43210, 098765 43210 and
// 9876543210 count as the same number. Numbers CrmTel cannot normalise compare by their digits, with or without the +; null when empty.
def tel = ec.resource.script('component://zenith-erp-crm/script/CrmTel.groovy', null)
return { Object phone -> (tel(phone) ?: phone?.toString())?.replaceAll(/\D/, '') ?: null }
