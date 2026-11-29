// Run from the repository root with Groovy 4 and groovy-json on the classpath.
import groovy.json.JsonOutput
import groovy.json.JsonSlurper

class TestFind {
    List rows
    Map conditions = [:]
    int start
    int count = Integer.MAX_VALUE
    TestFind condition(String field, Object value) { conditions[field] = value; this }
    TestFind disableAuthz() { this }
    TestFind forUpdate(boolean locked) { assert locked; this }
    TestFind selectFields(Collection fields) { this }
    TestFind orderBy(List orders) { this }
    TestFind offset(int offset) { start = offset; this }
    TestFind limit(int limit) { count = limit; this }
    List list() { rows.findAll { row -> conditions.every { field, value -> row[field] == value } }.drop(start).take(Math.min(count,rows.size())) }
    Object one() { list().find() }
}

class TestResponse {
    Map headers = [:]
    int status
    int contentLength
    String contentType
    String characterEncoding
    StringWriter writer = new StringWriter()
    void setHeader(String name, String value) { headers[name] = value }
    void flushBuffer() {}
    Object json() { writer.toString() ? new JsonSlurper().parseText(writer.toString()) : null }
}

class TestRequest {
    Map headers = [:]
    Map parameters = [:]
    String method = 'GET'
    String contentType = 'application/json'
    String scheme = 'https'
    String serverName = 'example.invalid'
    int serverPort = 443
    long contentLengthLong = -1
    Object getParameter(String name) { parameters[name] }
    String getHeader(String name) { headers[name] }
}

class TestService {
    Map key
    Map arguments
    TestService sync() { this }
    TestService name(String service) { assert service == 'update#zenith.erp.crm.WaApiKey'; this }
    TestService parameters(Map parameters) { arguments = parameters; this }
    TestService disableAuthz() { this }
    void call() { assert key.waApiKeyId == arguments.waApiKeyId; key.putAll(arguments) }
}

def scriptDir = new File('component/zenith-erp-crm/script')
def keyText = 'zenwa_' + 'a' * 43
def key = [waApiKeyId:'K1',organizationPartyId:'A',scopes:'contacts:read,conversations:read,messages:read,messages:send,templates:read',
           tokenDigest:java.security.MessageDigest.getInstance('SHA-256').digest(keyText.getBytes('UTF-8')).encodeHex().toString(),
           expiresAt:new java.sql.Timestamp(300000L),rateWindow:0,rateCount:0,mcpWrites:'N']
def entities = [WaApiKey:[key],
    WaContact:[[waContactId:'A1',organizationPartyId:'A',displayName:'Alice',phoneNumber:'15550000001',consentSource:'hidden'],
               [waContactId:'A2',organizationPartyId:'A',displayName:'Asha'],
               [waContactId:'B1',organizationPartyId:'B',displayName:'Bob']],
    WaConversation:[[conversationId:'C1',organizationPartyId:'A'],[conversationId:'C2',organizationPartyId:'B']],
    WaTemplate:[[templateId:'T1',organizationPartyId:'A',templateName:'order_ready',
                 approvalStatus:'APPROVED',isSendable:'Y',variableFields:'body.1',headerMediaType:'image',
                 headerMediaId:'private-provider-id'],
                [templateId:'T2',organizationPartyId:'B',approvalStatus:'APPROVED',isSendable:'Y'],
                [templateId:'T3',organizationPartyId:'A',approvalStatus:'PENDING',isSendable:'Y']],
    WaMessage:[[waMessageId:'M1',organizationPartyId:'A',conversationId:'C1',deliveryStatus:'Accepted']]]
def sends = []
def run = { String operation, Map options = [:] ->
    def request = new TestRequest(method:options.method ?: 'GET',parameters:options.params ?: [:])
    if (options.bearer != false) request.headers.Authorization = 'Bearer ' + (options.bearer ?: keyText)
    if (options.origin) request.headers.Origin = options.origin
    def response = new TestResponse()
    def ec = new Expando(user:[nowTimestamp:new java.sql.Timestamp(63000L),userId:'browser-session-user'])
    ec.web = new Expando(request:request,response:response,getRequestBodyText:{
        options.raw ?: (options.body == null ? null : JsonOutput.toJson(options.body))
    })
    ec.entity = new Expando(find:{ name -> new TestFind(rows:entities[name.tokenize('.').last()]) })
    ec.transaction = new Expando(runUseOrBegin:{ timeout, message, action -> action() })
    ec.service = new TestService(key:key)
    ec.message = new Expando(hasError:{ false })
    ec.resource = new Expando(script:{ location, method, params ->
        if (location.endsWith('/WhatsAppSend.groovy')) {
            sends << params
            return [waMessageId:'M1']
        }
        return new GroovyShell(new Binding(params)).evaluate(new File(scriptDir,'WaMcpProtocol.groovy'))
    })
    new GroovyShell(new Binding(ec:ec,operation:operation)).evaluate(new File(scriptDir,'WaApiRequest.groovy'))
    response
}

assert run('me',[bearer:false,params:[token:keyText]]).status == 401
assert run('me',[bearer:'zenwa_' + ('b' * 43)]).status == 401
assert run('me',[params:[organizationPartyId:'B']]).json().data.organizationId == 'A'
key.revokedAt = new Date()
assert run('me').status == 401
key.revokedAt = null
key.expiresAt = new java.sql.Timestamp(63000L)
assert run('me').status == 401
key.expiresAt = new java.sql.Timestamp(300000L)

def page = run('contacts',[params:[limit:'1',organizationPartyId:'B']]).json()
assert page.data*.waContactId == ['A1']
assert page.meta.nextOffset == 1
assert !page.data.first().containsKey('consentSource')
assert run('contacts',[params:[id:'B1']]).status == 404
assert run('contacts',[params:[limit:'101']]).status == 400
assert run('messages',[params:[conversationId:'C2']]).status == 404
def templates = run('templates').json().data
assert templates*.templateId == ['T1']
assert templates.first().variableFields == 'body.1'
assert templates.first().headerMediaType == 'image'
assert !templates.first().containsKey('headerMediaId')
assert run('templates',[params:[id:'T2']]).status == 404
assert run('templates',[params:[id:'T3']]).status == 404

def sendBody = [conversationId:'C2',text:'Hello',requestId:UUID.randomUUID().toString(),organizationPartyId:'B']
assert run('messages',[method:'POST',body:sendBody]).status == 404
assert sends.isEmpty()
sendBody.conversationId = 'C1'
assert run('messages',[method:'POST',body:sendBody]).status == 202
assert sends.last().org == 'A'
assert run('messages',[method:'POST',body:sendBody]).status == 202
assert sends[0].sendRequestId == sends[1].sendRequestId
def templateBody = [conversationId:'C1',requestId:UUID.randomUUID().toString(),templateId:'T1',
                    templateValues:['body.1':'$name']]
assert run('messages',[method:'POST',body:templateBody]).status == 202
assert sends.last().templateValuesJson == '{"body.1":"$name"}'
assert sends.last().mediaFile == null && sends.last().automatedReply == false
assert run('messages',[method:'POST',body:templateBody + [templateValues:['body.1':1]]]).status == 400
assert run('messages',[method:'POST',body:templateBody + [templateValues:['headerMediaId':'54321']]]).status == 400
assert run('messages',[method:'POST',body:sendBody + [templateValues:['body.1':'value']]]).status == 400

def rpc = { String method, Map params = [:] ->
    [method:'POST',body:[jsonrpc:'2.0',id:1,method:method,params:params]]
}
assert run('mcp',rpc('initialize',[protocolVersion:'2025-06-18'])).json().result.protocolVersion == '2025-06-18'
assert run('mcp',rpc('tools/list') + [origin:'https://untrusted.invalid']).status == 403
assert run('mcp',[method:'POST',raw:'{broken']).json().error.code == -32700
assert run('mcp',[method:'POST',body:[jsonrpc:'2.0',method:'notifications/initialized']]).status == 202
assert !run('mcp',rpc('tools/list')).json().result.tools*.name.contains('send_message')
def sendTool = rpc('tools/call',[name:'send_message',arguments:sendBody.findAll { it.key != 'organizationPartyId' }])
assert run('mcp',sendTool).json().error.code == -32602
key.mcpWrites = 'Y'
assert run('mcp',rpc('tools/list')).json().result.tools*.name.contains('send_message')
assert run('mcp',sendTool).json().result.structuredContent.data.waMessageId == 'M1'
def typedTool = rpc('tools/call',[name:'send_message',arguments:templateBody])
assert run('mcp',typedTool).json().result.structuredContent.data.waMessageId == 'M1'
assert sends.last().templateValuesJson == '{"body.1":"$name"}'
assert run('mcp',rpc('tools/call',[name:'list_templates'])).json().result.structuredContent.data*.templateId == ['T1']
key.scopes = 'contacts:read'
assert run('templates').status == 403
assert !run('mcp',rpc('tools/list')).json().result.tools*.name.contains('list_templates')
assert run('messages',[method:'POST',body:sendBody]).status == 403
assert run('mcp',sendTool).json().error.code == -32602
key.rateWindow = 1
key.rateCount = 120
def limited = run('me')
assert limited.status == 429
assert limited.headers['Retry-After'] == '57'
println 'API and MCP authentication, organization isolation, read scopes, pagination, send delegation, and rate limits passed.'
