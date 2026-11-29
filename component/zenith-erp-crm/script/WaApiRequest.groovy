import groovy.json.JsonOutput
import groovy.json.JsonSlurper
import java.nio.charset.StandardCharsets
import java.security.MessageDigest

def request = ec.web.request
def response = ec.web.response
response.setHeader('Cache-Control','no-store')
response.setHeader('X-Content-Type-Options','nosniff')
def json = { int status, Object value ->
    response.setStatus(status)
    response.setContentType('application/json')
    response.setCharacterEncoding('UTF-8')
    def payload = JsonOutput.toJson(value)
    response.setContentLength(payload.getBytes(StandardCharsets.UTF_8).length)
    response.writer.write(payload)
    response.writer.flush()
}
def failure = { int status, String code, String message -> json(status,[error:[code:code,message:message]]) }
def method = request.method
def allowedMethods = operation == 'messages' ? ['GET','POST'] : operation == 'mcp' ? ['POST'] : ['GET']
if (!allowedMethods.contains(method)) {
    response.setHeader('Allow',allowedMethods.join(', '))
    return failure(405,'method_not_allowed','This method is unavailable for the endpoint.')
}

def origin = operation == 'mcp' ? request.getHeader('Origin') : null
if (origin) {
    int defaultPort = request.scheme == 'https' ? 443 : 80
    def serverOrigin = new URI(request.scheme,null,request.serverName,
            request.serverPort == defaultPort ? -1 : request.serverPort,null,null,null).toString()
    if (!origin.equalsIgnoreCase(serverOrigin)) return failure(403,'forbidden','This origin is unavailable.')
}

def authorization = request.getHeader('Authorization')
def token = (authorization ?: '') =~ /(?i)^Bearer (zenwa_[A-Za-z0-9_-]{43})$/
if (!authorization || !token.matches()) {
    response.setHeader('WWW-Authenticate','Bearer')
    return failure(401,'unauthorized','A valid bearer key is required.')
}
def digest = MessageDigest.getInstance('SHA-256').digest(token.group(1).getBytes(StandardCharsets.UTF_8))
        .encodeHex().toString()

def scopedFind = { String name, String org ->
    ec.entity.find('zenith.erp.crm.' + name).condition('organizationPartyId',org).disableAuthz()
}
def principal
def maxRequests = 120
try {
    principal = ec.transaction.runUseOrBegin(10,'WhatsApp API authorization failed',{
        def key = ec.entity.find('zenith.erp.crm.WaApiKey').condition('tokenDigest',digest)
                .disableAuthz().forUpdate(true).limit(1).list().find()
        def now = ec.user.nowTimestamp
        if (!key?.organizationPartyId || key.revokedAt || !key.expiresAt?.after(now)) return null
        long currentMinute = Math.floorDiv(now.time,60000L)
        int count = key.rateWindow == currentMinute ? (key.rateCount as int) : 0
        int remaining = Math.max(0,maxRequests - count - 1)
        long reset = (currentMinute + 1L) * 60L
        if (count >= maxRequests) return [limited:true,reset:reset,retryAfter:reset - now.time.intdiv(1000L)]
        ec.service.sync().name('update#zenith.erp.crm.WaApiKey')
                .parameters([waApiKeyId:key.waApiKeyId,rateWindow:currentMinute,rateCount:count + 1])
                .disableAuthz().call()
        if (ec.message.hasError()) return [unavailable:true]
        return [id:key.waApiKeyId,org:key.organizationPartyId,scopes:(key.scopes ?: '').tokenize(','),
                mcpWrites:key.mcpWrites == 'Y',remaining:remaining,reset:reset]
    })
} catch (Exception ignored) {
    return failure(503,'unavailable','Key authorization is temporarily unavailable.')
}
if (!principal) {
    response.setHeader('WWW-Authenticate','Bearer')
    return failure(401,'unauthorized','A valid bearer key is required.')
}
if (principal.unavailable) return failure(503,'unavailable','Key authorization is temporarily unavailable.')
response.setHeader('X-RateLimit-Limit',maxRequests.toString())
response.setHeader('X-RateLimit-Remaining',(principal.remaining ?: 0).toString())
response.setHeader('X-RateLimit-Reset',principal.reset.toString())
if (principal.limited) {
    response.setHeader('Retry-After',principal.retryAfter.toString())
    return failure(429,'rate_limited','Retry after the rate window resets.')
}

def identity = { [organizationId:principal.org,keyId:principal.id,scopes:principal.scopes,mcpWrites:principal.mcpWrites] }
def definitions = [
    contacts:[entity:'WaContact',id:'waContactId',scope:'contacts:read',
              fields:['waContactId','displayName','phoneNumber','createdAt']],
    conversations:[entity:'WaConversation',id:'conversationId',scope:'conversations:read',
                   fields:['conversationId','waContactId','statusId','unreadCount','lastMessageAt','createdAt']],
    templates:[entity:'WaTemplate',id:'templateId',scope:'templates:read',orderField:'lastSyncAt',
               fields:['templateId','templateName','languageCode','category','variableFields','headerMediaType']],
    messages:[entity:'WaMessage',id:'waMessageId',scope:'messages:read',
              fields:['waMessageId','conversationId','direction','messageType','bodyText','deliveryStatus','createdAt']]
]
def validId = { value -> value instanceof CharSequence && value ==~ /[A-Za-z0-9_-]{1,64}/ }
def error = { status, code, message -> [status:status,error:[code:code,message:message]] }
def denied = { error(403,'forbidden','The key is missing the required scope.') }
def missing = { error(404,'not_found','The requested resource is unavailable.') }
def bad = { String message -> error(400,'bad_request',message) }
def project = { row, fields ->
    fields.collectEntries { field ->
        def value = row.get(field)
        [(field):value instanceof Date ? value.toInstant().toString() : value]
    }
}
def readResource = { String resource, Map args ->
    def definition = definitions[resource]
    if (!principal.scopes.contains(definition.scope)) return denied()
    def query = scopedFind(definition.entity,principal.org).selectFields(definition.fields)
    if (resource == 'templates') query.condition('approvalStatus','APPROVED').condition('isSendable','Y')
    def id = args.id
    if (id != null) {
        if (!validId(id) || resource == 'messages') return bad('The resource id is invalid.')
        def row = query.condition(definition.id,id).limit(1).list().find()
        return row ? [status:200,data:project(row,definition.fields)] : missing()
    }
    if (resource == 'messages') {
        def conversationId = args.conversationId
        if (!validId(conversationId)) return bad('A valid conversationId is required.')
        if (!scopedFind('WaConversation',principal.org).condition('conversationId',conversationId).limit(1).list().find()) return missing()
        query.condition('conversationId',conversationId)
    }
    def limit = (args.limit != null ? args.limit : 50).toString()
    def offset = (args.offset != null ? args.offset : 0).toString()
    if (!(limit ==~ /[1-9][0-9]{0,2}/) || limit.toInteger() > 100 ||
            !(offset ==~ /0|[1-9][0-9]{0,3}/)) return bad('Use a limit of 1 to 100 and an offset of 0 to 9999.')
    int pageSize = limit.toInteger()
    int start = offset.toInteger()
    def rows = query.orderBy(['-' + (definition.orderField ?: 'createdAt'),'-' + definition.id]).offset(start).limit(pageSize + 1).list()
    return [status:200,data:rows.take(pageSize).collect { project(it,definition.fields) },
            meta:[nextOffset:rows.size() > pageSize && start + pageSize <= 9999 ? start + pageSize : null]]
}
def sendMessage = { Map args ->
    if (!principal.scopes.contains('messages:send')) return denied()
    def conversationId = args.conversationId
    def requestId = args.requestId
    def text = args.text
    def templateId = args.templateId
    def templateValues = args.templateValues
    if (!validId(conversationId) || !(requestId instanceof String) ||
            !(requestId ==~ /[0-9a-fA-F]{8}(?:-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}/)) {
        return bad('A valid conversationId and UUID requestId are required.')
    }
    if (templateId != null ? (!validId(templateId) || text != null) :
            (!(text instanceof String) || !text.trim() || text.size() > 4096)) {
        return bad('Provide text of up to 4096 characters or one templateId.')
    }
    String valuesJson
    if (templateValues != null) {
        if (!templateId || !(templateValues instanceof Map) || templateValues.size() > 50 ||
                !templateValues.every { key, value -> key instanceof String &&
                        key ==~ /(?:body|header|button[0-9]{1,2})\.(?:[a-z][a-z0-9_]{0,63}|[1-9][0-9]?)/ &&
                        value instanceof String && value.size() <= 1024 }) {
            return bad('Provide templateValues as an object of strings keyed by the selected template fields.')
        }
        valuesJson = JsonOutput.toJson(templateValues)
        if (valuesJson.size() > 12000) return bad('Template values must fit within 12,000 characters.')
    }
    if (!scopedFind('WaConversation',principal.org).condition('conversationId',conversationId).limit(1).list().find()) return missing()
    def sendRequestId = UUID.nameUUIDFromBytes(
            (principal.id + ':' + conversationId + ':' + requestId.toLowerCase(Locale.ROOT)).getBytes(StandardCharsets.UTF_8)).toString()
    def result = ec.resource.script('component://zenith-erp-crm/script/WhatsAppSend.groovy',null,
            [org:principal.org,conversationId:conversationId,bodyText:text,templateId:templateId,
             sendRequestId:sendRequestId,templateValuesJson:valuesJson,quickReplyId:null,mediaFile:null,requireAttachment:false,automatedReply:false,apiRequest:true])
    if (!result?.waMessageId) return error(422,'send_unavailable','This WhatsApp message could not be submitted. Review its conversation and connection settings.')
    def sent = scopedFind('WaMessage',principal.org).condition('waMessageId',result.waMessageId)
            .condition('conversationId',conversationId).limit(1).list().find()
    return sent ? [status:202,data:[waMessageId:sent.waMessageId,deliveryStatus:sent.deliveryStatus]] : missing()
}

def writeRequest = method == 'POST'
def body
if (writeRequest) {
    if (request.contentType?.split(';',2)?.first()?.trim()?.toLowerCase(Locale.ROOT) != 'application/json') {
        return failure(415,'unsupported_media_type','Use application/json.')
    }
    final int maxBody = 32768
    if (request.contentLengthLong > maxBody) return failure(413,'body_too_large','The request exceeds 32 KiB.')
    try {
        def raw = ec.web.getRequestBodyText()
        if (raw == null) raw = new String(request.inputStream.readNBytes(maxBody + 1), StandardCharsets.UTF_8)
        if (raw.getBytes(StandardCharsets.UTF_8).length > maxBody) return failure(413,'body_too_large','The request exceeds 32 KiB.')
        body = new JsonSlurper().parseText(raw)
    } catch (Exception ignored) {
        if (operation == 'mcp') return json(200,[jsonrpc:'2.0',id:null,error:[code:-32700,message:'Parse error']])
        return failure(400,'bad_request','A valid JSON object is required.')
    }
}

try {
    if (operation == 'mcp') {
        def result = ec.resource.script('component://zenith-erp-crm/script/WaMcpProtocol.groovy',null,
                [body:body,principal:principal,identity:identity,readResource:readResource,sendMessage:sendMessage])
        if (result == null) {
            response.setStatus(202)
            response.setContentLength(0)
            response.flushBuffer()
            return
        }
        return json(200,result)
    }
    def result
    if (operation == 'me') {
        result = [status:200,data:identity()]
    } else if (writeRequest) {
        result = body instanceof Map ? sendMessage(body) : bad('A JSON object is required.')
    } else {
        def args = ['id','conversationId','limit','offset'].collectEntries { [(it):request.getParameter(it)] }
        result = readResource(operation,args)
    }
    return json(result.status as int,result.findAll { it.key != 'status' })
} catch (Exception ignored) {
    return failure(500,'internal','The WhatsApp request could not be processed.')
}
