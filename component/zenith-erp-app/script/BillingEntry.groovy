// POS already uses the native shell. Hand off legacy Quasar GETs before
// rendering checkout; never intercept a transition or a billing write.
def request = ec.web?.request
if (request?.method != 'GET') return
def path = request.requestURI.substring(request.contextPath.length())
def match = path =~ /^\/(apps|qapps)\/zenith\/(pos\/Terminal)(?:\.(?:qvt|html))?\/?$/
if (!match.matches()) return
// Native checkout uses fetch() of its own .qvt for cart, token and mode refreshes.
// Only the Quasar component loader marks a fragment as XMLHttpRequest.
if (sri.renderMode == 'qvt') {
    if (request.getHeader('X-Requested-With') != 'XMLHttpRequest') return
} else if (match.group(1) == 'apps') return

def query = request.parameterMap.findAll { key, values -> key != '_renderMode' }.collectMany { key, values ->
    values.collect { value ->
        java.net.URLEncoder.encode(key, 'UTF-8') + '=' + java.net.URLEncoder.encode(value, 'UTF-8')
    }
}.join('&')
def target = '/apps/zenith/' + match.group(2) + (query ? '?' + query : '')
sri.sendRedirectAndStopRender(target)
if (sri.renderMode == 'qvt') {
    // The framework's default 205 would route back through Quasar. Its JSON
    // redirect contract performs a document navigation and loads the native head.
    ec.web.response.setStatus(200)
    ec.web.response.setHeader('X-Redirect-To', null)
    ec.web.response.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate, private')
    ec.web.sendJsonResponse([redirectUrl:request.contextPath + target])
}
