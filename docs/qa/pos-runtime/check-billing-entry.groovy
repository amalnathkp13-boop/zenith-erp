// Public redirect APIs only; no framework bootstrap, tenant data or database writes.
def source = new File(args[0])
def run = { String uri, String method = 'GET', String mode = 'html', Map params = [:], String contextPath = '', boolean xhr = false ->
    def result = [redirects:[], headers:[:], status:null, json:null]
    def request = [method:method, requestURI:uri, contextPath:contextPath, getHeader:{ key -> xhr ? 'XMLHttpRequest' : null },
        parameterMap:params.collectEntries { key, values -> [key, values as String[]] }]
    def response = new Expando(setStatus:{ value -> result.status=value },
        setHeader:{ key, value -> result.headers[key]=value })
    def web = new Expando(request:request, response:response, sendJsonResponse:{ value -> result.json=value })
    def sri = new Expando(renderMode:mode, sendRedirectAndStopRender:{ String target ->
        result.redirects << target
        if (mode == 'qvt') { result.status=205; result.headers['X-Redirect-To']=contextPath+target }
        else { result.status=302; result.headers.Location=contextPath+target }
    })
    new GroovyShell(new Binding([ec:new Expando(web:web), sri:sri])).evaluate(source)
    result
}

int checks = 0
['/qapps/zenith/pos/Terminal', '/qapps/zenith/pos/Terminal.html', '/qapps/zenith/pos/Terminal/'].each { uri ->
    def result = run(uri, 'GET', 'html', [sessionId:['123'], transactionId:['456'],
        searchTerm:['tea & café', 'a+b'], _renderMode:['qvt']])
    assert result.status == 302
    assert result.redirects == ['/apps/zenith/pos/Terminal?sessionId=123&transactionId=456&searchTerm=tea+%26+caf%C3%A9&searchTerm=a%2Bb']
    checks++
}
['/qapps/zenith/pos/Terminal.qvt', '/qapps/zenith/pos/Terminal', '/apps/zenith/pos/Terminal.qvt'].each { uri ->
    def result = run(uri, 'GET', 'qvt', [sessionId:['123']], '', true)
    assert result.status == 200 && result.headers['X-Redirect-To'] == null
    assert result.json == [redirectUrl:'/apps/zenith/pos/Terminal?sessionId=123']
    assert result.headers['Cache-Control'].contains('no-store')
    checks++
}
def nested = run('/erp/qapps/zenith/pos/Terminal.qvt', 'GET', 'qvt', [:], '/erp', true)
assert nested.redirects == ['/apps/zenith/pos/Terminal']
assert nested.json.redirectUrl == '/erp/apps/zenith/pos/Terminal'
checks++
['apps','qapps'].each { shell ->
    def nativeRefresh = run("/${shell}/zenith/pos/Terminal.qvt", 'GET', 'qvt',
        [sessionId:['123'], transactionId:['456'], salesModeId:['WHOLESALE'], applySalesMode:['Y']])
    assert nativeRefresh.redirects.empty && nativeRefresh.json == null
    checks++
}
['POST','PUT','DELETE','HEAD'].each { method ->
    assert run('/qapps/zenith/pos/Terminal', method).redirects.empty
    checks++
}
['/apps/zenith/pos/Terminal', '/qapps/zenith/pos/Terminal/ajaxCart',
 '/qapps/zenith/pos/Terminal/quote', '/qapps/zenith/pos/Terminal/ReceiptPdf',
 '/qapps/zenith/pos/TerminalOther', '/qapps/zenith/kot/KotBilling',
 '/qapps/zenith/pos/Kitchen/KotBilling', '/qapps/zenith/pos/Dashboard'].each { uri ->
    assert run(uri).redirects.empty
    checks++
}
println "PASS billing entry: ${checks} GET, fragment, context-path, parameter and write-path checks"
