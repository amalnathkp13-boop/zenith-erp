// Only build-generated, content-addressed application assets are immutable public responses.
def name = sri.screenUrlInfo.extraPathNameList.join('/')
def response = ec.web.response
def request = ec.web.request
if (!(name ==~ /shared-(styles-[a-f0-9]{16}\.css|(head|footer)-[a-f0-9]{16}\.js)/)) {
    response.setHeader('Cache-Control', 'no-store')
    response.setStatus(404)
    return
}
def resource = ec.resource.getLocationReference('component://zenith-erp-app/screen/zenithstatic/assets/' + name)
if (!resource?.supportsExists() || !resource.exists) {
    response.setHeader('Cache-Control', 'no-store')
    response.setStatus(404)
    return
}
def hash = name.substring(name.lastIndexOf('-') + 1, name.lastIndexOf('.'))
def etagValue = '"' + hash + '"'
response.setHeader('Cache-Control', 'public, max-age=31536000, immutable')
response.setHeader('ETag', 'W/' + etagValue)
response.setHeader('moquiSessionToken', null)
response.setHeader('X-CSRF-Token', null)
response.setHeader('Set-Cookie', null)
long modified = resource.getLastModified()
if (modified > 0) response.setDateHeader('Last-Modified', modified)
def match = request.getHeader('If-None-Match')
boolean unchanged = match && match.split(',').any { it.trim() == '*' || it.trim().replaceFirst('^W/', '') == etagValue }
if (!match && modified > 0) {
    try { unchanged = request.getDateHeader('If-Modified-Since') >= (modified.intdiv(1000) * 1000) }
    catch (IllegalArgumentException ignored) { /* Invalid dates are treated as an unconditional request. */ }
}
if (unchanged) { response.setStatus(304); return }
response.setContentType(name.endsWith('.css') ? 'text/css' : 'application/javascript')
response.setCharacterEncoding('UTF-8')
if (request.method == 'HEAD') return
resource.openStream().withCloseable { input ->
    def output = response.outputStream
    byte[] buffer = new byte[32768]
    int count
    while ((count = input.read(buffer)) != -1) output.write(buffer, 0, count)
    output.flush()
}
