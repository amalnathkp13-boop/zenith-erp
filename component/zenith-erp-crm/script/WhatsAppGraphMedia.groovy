import groovy.json.JsonSlurper

Map mediaTypes() {
    [
        'image/jpeg':[kind:'image',extension:'jpg',limit:5],
        'image/png':[kind:'image',extension:'png',limit:5],
        'video/mp4':[kind:'video',extension:'mp4',limit:16],
        'audio/mpeg':[kind:'audio',extension:'mp3',limit:16],
        'audio/ogg':[kind:'audio',extension:'ogg',limit:16],
        'application/pdf':[kind:'document',extension:'pdf',limit:16],
        'image/webp':[kind:'sticker',extension:'webp',limit:1]
    ]
}

String mediaSignature(byte[] prefix) {
    String hex = prefix.encodeHex().toString()
    if (hex.startsWith('ffd8ff')) return 'image/jpeg'
    if (hex.startsWith('89504e470d0a1a0a')) return 'image/png'
    if (hex.startsWith('255044462d')) return 'application/pdf'
    if (hex.startsWith('494433') || (hex ==~ /ff(f[23ab]|e[23ab]).*/)) return 'audio/mpeg'
    if (hex.startsWith('4f676753') && hex.contains('4f70757348656164')) return 'audio/ogg'
    if (hex ==~ /[a-f0-9]{8}66747970.*/) return 'video/mp4'
    if (hex ==~ /52494646[a-f0-9]{8}57454250.*/) return 'image/webp'
    return null
}

HttpURLConnection connect(String location, String token, Set hosts) {
    def url = new URI(location)
    if (url.scheme != 'https' || !(url.host in hosts) || url.userInfo || !(url.port in [-1,443]))
        throw new IOException('Unexpected Meta media endpoint.')
    def connection = (HttpURLConnection) url.toURL().openConnection()
    connection.instanceFollowRedirects = false
    connection.connectTimeout = 5000
    connection.readTimeout = 15000
    connection.setRequestProperty('Authorization', "Bearer ${token}")
    return connection
}

Map readJson(HttpURLConnection connection) {
    if (!(connection.responseCode in 200..299)) throw new IOException('Meta media request failed.')
    return connection.inputStream.withCloseable { input ->
        byte[] data = input.readNBytes(32769)
        if (data.length > 32768) throw new IOException('Meta media response is too large.')
        new JsonSlurper().parseText(new String(data, 'UTF-8'))
    }
}

def types = mediaTypes()
if (operation == 'validateUpload') {
    if (!file || file.size <= 0 || file.size > 16L * 1024 * 1024)
        throw new IllegalArgumentException('Choose an attachment of up to 16 MB.')
    String mime = file.inputStream.withCloseable { input -> mediaSignature(input.readNBytes(64)) }
    def type = types[mime]
    if (!type || type.kind == 'sticker')
        throw new IllegalArgumentException('Choose a JPEG, PNG, MP4, MP3, Ogg Opus or PDF attachment.')
    if (file.size > type.limit * 1024L * 1024L)
        throw new IllegalArgumentException("The attachment exceeds the ${type.limit} MB limit.".toString())
    String safeName = (file.name ?: 'attachment').replaceAll(/[^A-Za-z0-9._-]/, '_').take(96)
    return type + [mime:mime, filename:safeName]
}

// WAHA: an inbound attachment is a file on the business's own WAHA server (/api/files/<name>). The name comes
// from the authenticated webhook and is re-validated; the host and API key come only from the server environment.
if (account?.provider == 'WAHA') {
    // mediaId = 'waha:<file>' or 'waha:<session>/<file>' (written by handle#WahaWebhook); a session prefix must be
    // this business's own session.
    def session = ec.service.sync().name('zenith.integrations.WhatsAppServices.get#WhatsAppSessionName')
            .parameters([organizationPartyId:account.organizationPartyId]).call().sessionName
    def rel = message.mediaId?.startsWith('waha:') ? message.mediaId.substring(5) : null
    def file = rel && session && rel.startsWith(session + '/') ? rel.substring(session.length() + 1) : rel
    if (operation != 'download' || !session || !(file ==~ /[A-Za-z0-9@._-]{1,200}/) || file.contains('..'))
        throw new IOException('Invalid WhatsApp attachment.')
    def base = (System.getenv('ZENITH_WAHA_URL') ?: System.getProperty('zenith.waha.url') ?: '').trim().replaceAll('/+$', '')
    def key = (System.getenv('ZENITH_WAHA_API_KEY') ?: System.getProperty('zenith.waha.apiKey') ?: '').trim()
    if (!base.startsWith('http') || !key) throw new IOException('WhatsApp gateway is not set up on the server.')
    def enc = { String v -> URLEncoder.encode(v, 'UTF-8').replace('+', '%20') }
    def conn = (HttpURLConnection) new URI(base + '/api/files/' + (rel != file ? enc(session) + '/' : '') + enc(file)).toURL().openConnection()
    conn.instanceFollowRedirects = false
    conn.connectTimeout = 5000
    conn.readTimeout = 15000
    conn.setRequestProperty('X-Api-Key', key)
    try {
        long fileLimit = 16L * 1024 * 1024
        if (conn.responseCode != 200 || conn.contentLengthLong > fileLimit) throw new IOException('WhatsApp attachment is unavailable or too large.')
        byte[] data = conn.inputStream.withCloseable { it.readNBytes((fileLimit + 1) as int) }
        if (data.length > fileLimit) throw new IOException('WhatsApp attachment is too large.')
        String mime = conn.contentType?.split(';', 2)?.first()?.trim()
        return [bytes:data, extension:(types[mime]?.extension ?: 'bin')]
    } finally { conn.disconnect() }
}

if (!(account.apiVersion ==~ /v[0-9]{1,2}\.[0-9]{1,2}/) || !(account.phoneNumberId ==~ /[0-9]{5,30}/))
    throw new IOException('Invalid Meta account.')

if (operation == 'upload') {
    def connection = connect("https://graph.facebook.com/${account.apiVersion}/${account.phoneNumberId}/media",
            account.accessToken, ['graph.facebook.com'] as Set)
    String boundary = "wa-${UUID.randomUUID()}"
    byte[] prefix = ("--${boundary}\r\nContent-Disposition: form-data; name=\"messaging_product\"\r\n\r\nwhatsapp\r\n" +
            "--${boundary}\r\nContent-Disposition: form-data; name=\"file\"; filename=\"${attachment.filename}\"\r\n" +
            "Content-Type: ${attachment.mime}\r\n\r\n").getBytes('UTF-8')
    byte[] suffix = "\r\n--${boundary}--\r\n".getBytes('UTF-8')
    connection.requestMethod = 'POST'
    connection.doOutput = true
    connection.setRequestProperty('Content-Type', "multipart/form-data; boundary=${boundary}")
    connection.setFixedLengthStreamingMode(prefix.length + file.size + suffix.length)
    try {
        connection.outputStream.withCloseable { output ->
            output.write(prefix)
            file.inputStream.withCloseable { input -> input.transferTo(output) }
            output.write(suffix)
        }
        def id = readJson(connection).id?.toString()
        if (!(id ==~ /[0-9]{5,30}/)) throw new IOException('Meta did not return a media ID.')
        return id
    } finally { connection.disconnect() }
}

if (operation != 'download' || !(message.mediaId ==~ /[0-9]{5,30}/) ||
        (message.mediaPhoneNumberId && message.mediaPhoneNumberId != account.phoneNumberId))
    throw new IOException('Invalid WhatsApp attachment.')
def metadata = connect("https://graph.facebook.com/${account.apiVersion}/${message.mediaId}?phone_number_id=${account.phoneNumberId}",
        account.accessToken, ['graph.facebook.com'] as Set)
def media
try { media = readJson(metadata) }
finally { metadata.disconnect() }
long fileLimit = 16L * 1024 * 1024
if (!media.url || !(media.file_size instanceof Number) || media.file_size <= 0 || media.file_size > fileLimit)
    throw new IOException('WhatsApp attachment is unavailable or too large.')
def download = connect(media.url.toString(), account.accessToken, ['lookaside.fbsbx.com','graph.facebook.com'] as Set)
try {
    if (download.responseCode != 200 || download.contentLengthLong > fileLimit)
        throw new IOException('WhatsApp attachment is unavailable or too large.')
    // Bound the actual stream even when the provider omits Content-Length.
    byte[] data = download.inputStream.withCloseable { it.readNBytes((fileLimit + 1) as int) }
    if (data.length != media.file_size || data.length > fileLimit) throw new IOException('Attachment size mismatch.')
    if (media.sha256) {
        byte[] digest = java.security.MessageDigest.getInstance('SHA-256').digest(data)
        if (media.sha256 != digest.encodeHex().toString() && media.sha256 != digest.encodeBase64().toString())
            throw new IOException('Attachment checksum mismatch.')
    }
    String mime = media.mime_type?.toString()?.split(';', 2)?.first()
    def extension = types[mime]?.extension ?: 'bin'
    return [bytes:data, extension:extension]
} finally { download.disconnect() }
