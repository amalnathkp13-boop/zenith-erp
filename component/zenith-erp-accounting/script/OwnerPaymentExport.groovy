import org.moqui.entity.EntityCondition

// Call the owner reader first: same membership, Accounting role and tenant-plan checks as the UI.
def workspace=ec.service.sync().name('zenith.accounting.OwnerServices.get#Workspace').call().workspace
if (ec.message.hasError() || !workspace?.organizationPartyId) return
if (!(exportDataset in ['native','pos']) || !(exportFormat in ['csv','xlsx'])) throw new IllegalArgumentException('Choose an available payment export.')
def names=exportDataset=='native' ? ['paymentId','effectiveDate','fromPartyId','toPartyId','amount','amountUomId','statusId','paymentRefNum'] :
    ['paymentId','paymentDate','transactionNumber','transactionStatus','paymentMethod','amount','referenceNumber']
def query=ec.entity.find(exportDataset=='native'?'mantle.account.payment.Payment':'zenith.erp.accounting.OwnerPosTender').useCache(false)
if (exportDataset=='native') query.condition(ec.entity.conditionFactory.makeCondition([
    ec.entity.conditionFactory.makeCondition('fromPartyId',EntityCondition.EQUALS,workspace.organizationPartyId),
    ec.entity.conditionFactory.makeCondition('toPartyId',EntityCondition.EQUALS,workspace.organizationPartyId)
],EntityCondition.OR)).orderBy('-effectiveDate,paymentId')
else query.condition('organizationPartyId',workspace.organizationPartyId).orderBy('-paymentDate,paymentId')
def rows=query.list().collect { record -> names.collect { name ->
    def value=record[name]
    // Formula-like references must remain literal text in spreadsheet applications.
    exportFormat=='csv' && value instanceof CharSequence && value.toString() ==~ /(?s)^\s*[=+@-].*/ ? "'"+value : value
} }
def headers=names.collect { it.replaceAll(/([a-z])([A-Z])/,'$1 $2').capitalize() }
def output=exportFormat=='csv' ? ec.service.sync().name('zenith.contacts.ContactServices.build#ListCsv')
    .parameters([headers:headers,rows:rows]).disableAuthz().call().csvText.getBytes('UTF-8') :
    ec.service.sync().name('zenith.contacts.ContactServices.build#ListXlsx')
    .parameters([sheetName:exportDataset=='native'?'Native payments':'POS tenders',headers:headers,rows:rows]).disableAuthz().call().xlsxBase64.decodeBase64()
if (ec.message.hasError()) return
def response=ec.web.response
response.setHeader('Cache-Control','private, no-store')
response.setHeader('Content-Disposition','attachment; filename="Accounting-'+exportDataset+'-payments.'+exportFormat+'"')
response.setContentType(exportFormat=='csv'?'text/csv; charset=utf-8':'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
response.outputStream.write(output)
response.outputStream.flush()
