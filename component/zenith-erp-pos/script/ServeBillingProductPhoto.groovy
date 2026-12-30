def params = ec.web.parameters
def response = ec.web.response
response.setHeader('Cache-Control', 'private, no-store')
response.setHeader('X-Content-Type-Options', 'nosniff')
if (!params.sessionId || !params.productId) {
    response.status = 404
    return
}
def access = ec.service.sync().name('zenith.pos.PosAccessServices.assert#PosAccess')
    .parameters([sessionId:params.sessionId, productId:params.productId]).call()
if (!access.allowed) {
    response.status = 404
    return
}
def photo = ec.entity.find('zenith.erp.inventory.ProductEditorImage')
    .condition([productId:params.productId, organizationPartyId:access.organizationPartyId])
    .disableAuthz().one()?.imageData
def header = photo?.startsWith('data:image/png;base64,') ? 'data:image/png;base64,' :
    photo?.startsWith('data:image/jpeg;base64,') ? 'data:image/jpeg;base64,' : null
if (!header) {
    response.status = 404
    return
}
byte[] bytes
try {
    bytes = Base64.decoder.decode(photo.substring(header.length()))
} catch (IllegalArgumentException ignored) {
    response.status = 404
    return
}
response.contentType = header.substring('data:'.length(), header.indexOf(';'))
response.setContentLength(bytes.length)
response.outputStream.write(bytes)
