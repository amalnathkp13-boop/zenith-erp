if (!csvText || csvText.size()>524288) throw new IllegalArgumentException('Paste a CSV file under 512 KB.')
def records=[]; def row=[]; def cell=new StringBuilder(); boolean quoted=false
for (int i=0;i<csvText.size();i++) {
 char c=csvText.charAt(i)
 if (c=='"') {
  if (quoted && i+1<csvText.size() && csvText.charAt(i+1)=='"') { cell.append('"'); i++ }
  else if (!quoted && cell.length()>0) throw new IllegalArgumentException('Invalid CSV quotation.')
  else quoted=!quoted
 } else if (c==',' && !quoted) { row.add(cell.toString()); cell.setLength(0) }
 else if ((c=='\n' || c=='\r') && !quoted) {
  if (c=='\r' && i+1<csvText.size() && csvText.charAt(i+1)=='\n') i++
  row.add(cell.toString()); cell.setLength(0); if (row.any { it }) records.add(row); row=[]
 } else cell.append(c)
}
if (quoted) throw new IllegalArgumentException('Unclosed CSV quotation.')
row.add(cell.toString()); if (row.any { it }) records.add(row)
if (!records || records.size()>1001) throw new IllegalArgumentException('Use a header and at most 1,000 contacts.')
def header=records.remove(0).collect { it.trim().replace('\uFEFF','') }
if (!header.containsAll(['displayName','phoneNumber']) || header.toSet().size()!=header.size()) throw new IllegalArgumentException('CSV requires displayName and phoneNumber columns.')
def seen=[] as Set
return records.collect { values ->
 if (values.size()!=header.size()) throw new IllegalArgumentException('CSV rows must match the header.')
 def data=[ : ]; header.eachWithIndex { h,i -> data[h]=values[i] }
 def profile=ec.resource.script('component://zenith-erp-crm/script/WhatsAppContactProfile.groovy',null,[displayName:data.displayName,phoneNumber:data.phoneNumber,tags:data.tags,customFieldsJson:data.customFieldsJson])
 if (!seen.add(profile.phoneNumber)) throw new IllegalArgumentException('Duplicate phone number in CSV: '+profile.phoneNumber)
 profile
}
