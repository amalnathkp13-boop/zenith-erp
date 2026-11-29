// Run from the repository root with Groovy 4 and groovy-json on the classpath.
def source = new File('component/zenith-erp-crm/script')
def invoke = { String file, Map parameters ->
    new GroovyShell(new Binding(parameters)).evaluate(new File(source, file))
}
def describe = { List parts -> invoke('WhatsAppTemplate.groovy', [operation:'describe',components:parts]) }
def render = { Map template, String json, Map contact ->
    invoke('WhatsAppTemplate.groovy', [operation:'render',template:template,valuesJson:json,contact:contact])
}
def fails = { String message, Closure operation ->
    try {
        operation()
        throw new AssertionError((Object) "Expected failure containing ${message}")
    } catch (IllegalArgumentException invalid) {
        assert invalid.message.contains(message)
    }
}

def definition = describe([
    [type:'HEADER',format:'TEXT',text:'Hello {{first_name}}'],
    [type:'BODY',text:'{{2}} is ready, {{1}}.'],
    [type:'BUTTONS',buttons:[[type:'PHONE_NUMBER'],[type:'URL',url:'https://example.com/{{1}}']]]
])
assert definition.fields == 'header.first_name, body.1, body.2, button1.1'
def template = [templateName:'order_ready',languageCode:'en',componentSchema:definition.schema]
def values = '{"header.first_name":"$name","body.1":"$phone","body.2":"$custom.city","button1.1":"ready"}'
def contact = [displayName:'Anu',phoneNumber:'919876543210',customFieldsJson:'{"city":"Kochi"}']
def rendered = render(template, values, contact)
assert rendered == [
    name:'order_ready',language:[code:'en'],components:[
        [type:'header',parameters:[[type:'text',text:'Anu',parameter_name:'first_name']]],
        [type:'body',parameters:[[type:'text',text:'919876543210'],[type:'text',text:'Kochi']]],
        [type:'button',sub_type:'url',index:'1',parameters:[[type:'text',text:'ready']]]
    ]
]
assert render(template, values, contact + [displayName:'Sara']).components[0].parameters[0].text == 'Sara'
assert render([templateName:'plain',languageCode:'en'], '', contact) == [name:'plain',language:[code:'en']]
assert describe([[type:'BODY',text:'{{2}}']]).unsupported.contains('consecutive')
assert describe([[type:'BODY',text:'{{ bad }}']]).unsupported.contains('placeholder')
assert describe([[type:'HEADER',format:'LOCATION']]).unsupported.contains('unsupported')
def headerTime = new Date(1700000000000L)
def headerAccount = [phoneNumberId:'12345']
['IMAGE','VIDEO','DOCUMENT'].each { format ->
    def header = describe([[type:'HEADER',format:format],[type:'BODY',text:'Hi {{1}}']])
    assert header.mediaType == format.toLowerCase()
    assert header.fields == 'body.1'
    def headerTemplate = template + [componentSchema:header.schema,headerMediaType:header.mediaType,
        headerMediaId:'54321',headerMediaPhoneId:'12345',headerMediaExpiresAt:new Date(headerTime.time + 1000)]
    def renderHeader = { Map changes, Map account ->
        invoke('WhatsAppTemplate.groovy', [operation:'render',template:headerTemplate + changes,
           valuesJson:'{"body.1":"$name"}',contact:contact,account:account,at:headerTime])
    }
    def renderedHeader = renderHeader([:], headerAccount)
    assert renderedHeader.components[0] == [type:'header',
        parameters:[[type:header.mediaType,(header.mediaType):[id:'54321']]]]
    assert renderedHeader.components[1].parameters[0].text == 'Anu'
    fails('Upload an active') { renderHeader([headerMediaId:null], headerAccount) }
    fails('Upload an active') { renderHeader([headerMediaExpiresAt:headerTime], headerAccount) }
    fails('Upload an active') { renderHeader([:], [phoneNumberId:'98765']) }
}
fails('body.2') { render(template, values, contact + [customFieldsJson:null]) }
fails('JSON object') { render(template, '"text"', contact) }
fails('match') { render(template, values.replace('"ready"','"ready","body.9":"extra"'), contact) }

def upload = { String hex, long size, String name ->
    byte[] content = hex.decodeHex()
    invoke('WhatsAppGraphMedia.groovy', [operation:'validateUpload',
        file:[size:size,name:name,inputStream:new ByteArrayInputStream(content)]])
}
assert upload('89504e470d0a1a0a00000000', 12, 'x"\r\n.png') ==
        [kind:'image',extension:'png',limit:5,mime:'image/png',filename:'x___.png']
assert upload('255044462d312e36', 8, 'report.pdf').kind == 'document'
assert upload('4f67675300000000004f70757348656164', 17, 'note.ogg').kind == 'audio'
fails('attachment') { upload('3c7363726970743e', 8, 'evil.png') }
fails('attachment') { upload('4f67675300000000', 8, 'wrong-codec.ogg') }
fails('5 MB') { upload('ffd8ff0000000000', 5 * 1024 * 1024 + 1, 'large.jpg') }
fails('16 MB') { upload('255044462d312e36', 16 * 1024 * 1024 + 1, 'large.pdf') }
println('WhatsApp template components, personalization and media validation passed.')

def now = new java.sql.Timestamp(1700000000000L)
def rows = [
    WaConversation:[organizationPartyId:'OrgA',conversationId:'C1',waContactId:'P1'],
    WaContact:[organizationPartyId:'OrgA',waContactId:'P1',phoneNumber:'919000000000',
        displayName:'Anu',marketingOptIn:'Y',lastInboundAt:now],
    WaAccount:[organizationPartyId:'OrgA',isActive:'Y',accessToken:'fixture',phoneNumberId:'12345'],
    WaTemplate:template + [organizationPartyId:'OrgA',templateId:'T1',approvalStatus:'APPROVED',isSendable:'Y']
]
def transactionHistory = []
def providerPayloads = []
def serial = 0
def ec = [
    user:[nowTimestamp:now,userId:'operator'],
    entity:new Expando(find:{ String definitionName ->
        def model = new Expando()
        def conditions = [:]
        model.condition = { String key, Object val -> conditions[key] = val; model }
        model.disableAuthz = { -> model }
        model.limit = { int count -> assert count == 1; model }
        model.list = { -> def value = model.one(); value ? [value] : [] }
        model.forUpdate = { boolean flag -> model }
        model.one = { ->
            def row = rows[definitionName.tokenize('.').last()]
            conditions.every { key, val -> row && row[key] == val } ? row : null
        }
        model
    }),
    transaction:new Expando(runUseOrBegin:{ int timeout, String label, Closure block ->
        def result = block()
        transactionHistory << label
        result
    }),
    service:new Expando(sync:{ ->
        def create = new Expando()
        create.name = { String model -> create }
        create.disableAuthz = { -> create }
        create.parameters = { Map data ->
            rows.WaMessage = data + [waMessageId:"M${++serial}",update:{ -> }]
            create
        }
        create.call = { -> [waMessageId:rows.WaMessage.waMessageId] }
        create
    }),
    resource:new Expando(script:{ String location, String method, Map parameters ->
        if (location.endsWith('WhatsAppGraphSend.groovy')) {
            assert transactionHistory.last() == 'WhatsApp send claim failed'
            providerPayloads << parameters.payload
            return [status:200,messageId:'wamid.fixture']
        }
        if (location.endsWith('WhatsAppGraphMedia.groovy') && parameters.operation == 'upload') {
            assert transactionHistory.last() == 'WhatsApp send claim failed'
            return '54321'
        }
        invoke(location.tokenize('/').last(), parameters)
    })
]
rows.WaConversation.update = { -> }
def send = { Map parameters ->
    invoke('WhatsAppSend.groovy', [ec:ec,org:'OrgA',conversationId:'C1',
        sendRequestId:'190af8d8-a7d1-4a1c-8b32-e811added901'] + parameters)
}
def uploadFixture = { ->
    [size:8,name:'report.pdf',inputStream:new ByteArrayInputStream('255044462d312e36'.decodeHex())]
}
assert send([org:'OrgB',mediaFile:uploadFixture()]).error.contains('active')
assert send([requireAttachment:true,bodyText:'A caption']).error.contains('attachment')
assert send([mediaFile:uploadFixture(),bodyText:'Report']).waMessageId == 'M1'
assert rows.WaMessage.mediaId == '54321'
assert rows.WaMessage.mediaPhoneNumberId == '12345'
assert rows.WaMessage.deliveryStatus == 'Accepted'
assert providerPayloads[0] == [messaging_product:'whatsapp',to:'919000000000',type:'document',
    document:[id:'54321',caption:'Report',filename:'report.pdf']]
assert send([mediaFile:uploadFixture()]).waMessageId == 'M1'
assert providerPayloads.size() == 1
def otherRequest = '190af8d8-a7d1-4a1c-8b32-e811added902'
rows.WaContact.lastInboundAt = new java.sql.Timestamp(now.time - 24L * 3600 * 1000 - 1)
assert send([sendRequestId:otherRequest,mediaFile:uploadFixture()]).error.contains('window')
rows.WaContact.marketingOptIn = 'N'
assert send([sendRequestId:otherRequest,templateId:'T1']).error.contains('consent')
assert providerPayloads.size() == 1
rows.WaContact.lastInboundAt = now
rows.WaConversation.statusId = 'Open'
rows.WaConversation.botPaused = 'Y'
assert send([sendRequestId:otherRequest,bodyText:'Automated reply',automatedReply:true]).error.contains('handoff')
rows.WaConversation.botPaused = 'N'
rows.WaAiThread = [organizationPartyId:'OrgA',conversationId:'C1',handedOff:'Y']
assert send([sendRequestId:otherRequest,bodyText:'Automated reply',automatedReply:true]).error.contains('handoff')
rows.WaConversation.assignedToUserId = 'human'
rows.WaAiThread.handedOff = 'N'
assert send([sendRequestId:otherRequest,bodyText:'Automated reply',automatedReply:true]).error.contains('handoff')
assert providerPayloads.size() == 1
assert send([sendRequestId:otherRequest,bodyText:'Human reply',automatedReply:false]).waMessageId == 'M2'
println('WhatsApp send scope, durable claim, attachment payload, idempotency, window and consent passed.')

def transport = new GroovyShell().parse(new File(source, 'WhatsAppGraphMedia.groovy'))
def allowedHosts = ['graph.facebook.com','lookaside.fbsbx.com'] as Set
['http://graph.facebook.com/a', 'https://graph.facebook.com.example.org/a',
 'https://graph.facebook.com@example.org/a', 'https://graph.facebook.com:8443/a'].each { location ->
    try {
        transport.connect(location, 'fixture', allowedHosts)
        throw new AssertionError((Object) "Unsafe media endpoint accepted: ${location}")
    } catch (IOException invalid) {
        assert invalid.message == 'Unexpected Meta media endpoint.'
    }
}
def safeEndpoint = transport.connect('https://lookaside.fbsbx.com/a', 'fixture', allowedHosts)
assert !safeEndpoint.instanceFollowRedirects
safeEndpoint.disconnect()
try {
    invoke('WhatsAppGraphMedia.groovy', [operation:'download',
        account:[apiVersion:'v27.0',phoneNumberId:'12345',accessToken:'fixture'],
        message:[mediaId:'54321',mediaPhoneNumberId:'98765']])
    throw new AssertionError((Object) 'Media for an old phone connection must be rejected before calling Meta')
} catch (IOException invalid) {
    assert invalid.message == 'Invalid WhatsApp attachment.'
}
println('WhatsApp media host restrictions, redirect handling and phone scoping passed.')
