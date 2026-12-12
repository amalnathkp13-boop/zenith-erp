ec.web.response.setHeader('Cache-Control','private, no-store')
// Share the canonical register query/calculation with legacy print and CSV.
def result=ec.service.sync().name('zenith.pos.PosReportServices.get#BillNumberRegister')
    .parameters([kotOnly:kitchenModuleId=='kot',period:'custom',fromDate:ec.web.parameters.fromDate,thruDate:ec.web.parameters.thruDate]).call()
if (ec.message.hasError()) {
    def error=ec.message.errorsString
    ec.message.clearErrors()
    // The framework JSON helper replaces explicit statuses with 200/500. Preserve validation's 400.
    ec.web.response.setStatus(400)
    ec.web.response.setContentType('application/json;charset=UTF-8')
    ec.web.response.writer.write(groovy.json.JsonOutput.toJson([error:error]));return
}
ec.web.sendJsonResponse(result.workspace ?: [:])
