def id = body instanceof Map ? body.id : null
def validId = id == null || id instanceof Number || id instanceof String
def rpcError = { int code, String message ->
    [jsonrpc:'2.0',id:validId ? id : null,error:[code:code,message:message]]
}
def rpcResult = { value -> [jsonrpc:'2.0',id:id,result:value] }
if (!(body instanceof Map) || body.jsonrpc != '2.0' || !(body.method instanceof String) || !validId) {
    return rpcError(-32600,'Invalid Request')
}
if (!body.containsKey('id')) return null
def params = body.params == null ? [:] : body.params
if (!(params instanceof Map)) return rpcError(-32602,'Invalid params')
if (body.method == 'initialize') {
    if (!(params.protocolVersion instanceof String)) return rpcError(-32602,'Invalid protocol version')
    def supported = ['2025-03-26','2025-06-18','2025-11-25']
    def version = supported.contains(params.protocolVersion) ? params.protocolVersion : supported.last()
    return rpcResult([protocolVersion:version,capabilities:[tools:[:]],
                      serverInfo:[name:'zenith-whatsapp',version:'1.0.0']])
}
if (body.method == 'ping') return rpcResult([:])

def idSchema = [type:'string',minLength:1,maxLength:64]
def paging = [limit:[type:'integer',minimum:1,maximum:100],offset:[type:'integer',minimum:0,maximum:9999]]
def schema = { Map properties, List required = [] ->
    [type:'object',properties:properties,required:required,additionalProperties:false]
}
def tool = { String name, String description, Map inputSchema, boolean readOnly ->
    [name:name,description:description,inputSchema:inputSchema,
     annotations:[readOnlyHint:readOnly,destructiveHint:!readOnly,openWorldHint:!readOnly]]
}
def tools = [whoami:tool('whoami','Verify the key and list its scopes.',schema([:]),true)]
def actions = [whoami:{ args -> [status:200,data:identity()] }]
if (principal.scopes.contains('contacts:read')) {
    tools.list_contacts = tool('list_contacts','List WhatsApp contacts.',schema(paging),true)
    tools.get_contact = tool('get_contact','Read a WhatsApp contact.',schema([id:idSchema],['id']),true)
    actions.list_contacts = { args -> readResource('contacts',[limit:args.limit,offset:args.offset]) }
    actions.get_contact = { args -> readResource('contacts',[id:args.id]) }
}
if (principal.scopes.contains('conversations:read')) {
    tools.list_conversations = tool('list_conversations','List WhatsApp conversations.',schema(paging),true)
    tools.get_conversation = tool('get_conversation','Read a WhatsApp conversation.',schema([id:idSchema],['id']),true)
    actions.list_conversations = { args -> readResource('conversations',[limit:args.limit,offset:args.offset]) }
    actions.get_conversation = { args -> readResource('conversations',[id:args.id]) }
}
if (principal.scopes.contains('templates:read')) {
    tools.list_templates = tool('list_templates','List approved WhatsApp templates and their value keys.',schema(paging),true)
    tools.get_template = tool('get_template','Read an approved WhatsApp template.',schema([id:idSchema],['id']),true)
    actions.list_templates = { args -> readResource('templates',[limit:args.limit,offset:args.offset]) }
    actions.get_template = { args -> readResource('templates',[id:args.id]) }
}
if (principal.scopes.contains('messages:read')) {
    tools.list_messages = tool('list_messages','List messages for an existing conversation.',
            schema(paging + [conversationId:idSchema],['conversationId']),true)
    actions.list_messages = { args -> readResource('messages',
            [conversationId:args.conversationId,limit:args.limit,offset:args.offset]) }
}
if (principal.mcpWrites && principal.scopes.contains('messages:send')) {
    tools.send_message = tool('send_message','Submit a WhatsApp message. Obtain confirmation from the operator before sending.',
            schema([conversationId:idSchema,requestId:[type:'string',format:'uuid'],
                    text:[type:'string',maxLength:4096],templateId:idSchema,
                    templateValues:[type:'object',maxProperties:50,additionalProperties:[type:'string',maxLength:1024]]],['conversationId','requestId']),false)
    actions.send_message = { args -> sendMessage(args) }
}
if (body.method == 'tools/list') return rpcResult([tools:tools.values().toList()])
if (body.method != 'tools/call') return rpcError(-32601,'Method not found')
def name = params.name
def args = params.arguments == null ? [:] : params.arguments
if (!(name instanceof String) || !actions.containsKey(name) || !(args instanceof Map)) {
    return rpcError(-32602,'Tool unavailable or invalid arguments')
}
def requested = tools[name].inputSchema
def requiredPresent = requested.get('required').every { key -> args.get(key) != null }
def knownArguments = requested.get('properties').keySet().containsAll(args.keySet())
if (!requiredPresent || !knownArguments) {
    return rpcError(-32602,'Tool arguments do not match the input schema')
}
def result = actions[name](args)
def output = result.findAll { it.key != 'status' }
return rpcResult([isError:result.error != null,structuredContent:output,
                  content:[[type:'text',text:groovy.json.JsonOutput.toJson(output)]]])
