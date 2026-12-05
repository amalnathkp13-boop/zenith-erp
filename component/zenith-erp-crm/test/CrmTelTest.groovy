// Run from the repository root with Groovy 4: groovy component/zenith-erp-crm/test/CrmTelTest.groovy
def tel = new GroovyShell().evaluate(new File('component/zenith-erp-crm/script/CrmTel.groovy'))

assert tel('9000000000') == '+919000000000'
assert tel('90000 00000') == '+919000000000'
assert tel('090000-00000') == '+919000000000'
assert tel('91 90000 00000') == '+919000000000'
assert tel('+91 90000 00000') == '+919000000000'
assert tel('0091 90000 00000') == '+919000000000'
assert tel('+1 (415) 555-0100') == '+14155550100'
assert tel('044 2345 6789') == '+914423456789'
assert tel(null) == null
assert tel('') == null
assert tel('12345') == null
assert tel('+0123456789') == null
println 'CrmTelTest passed'
