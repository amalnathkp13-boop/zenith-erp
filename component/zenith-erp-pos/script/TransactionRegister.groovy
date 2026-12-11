ec.web.response.setHeader('Cache-Control','private, no-store')
// Share the canonical register query/calculation with legacy print and CSV.
def result=ec.service.sync().name('zenith.pos.PosReportServices.get#BillNumberRegister')
    .parameters([kotOnly:kitchenModuleId=='kot',period:'custom',fromDate:ec.web.parameters.fromDate,thruDate:ec.web.parameters.thruDate]).call()
if (ec.message.hasError()) {
    ec.web.response.setStatus(400)
    ec.web.sendJsonResponse([error:ec.message.errorsString]);return
}
ec.web.sendJsonResponse(result.workspace ?: [:])
