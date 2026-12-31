// Checks a posted product photo and re-encodes it. Returns the data URL to store, or null with an error message.
def image = (ec.web.parameters.imageData ?: '').toString()
if (!image) return null
try {
    if (image.length() > 2800000 || !(image ==~ /data:image\/(png|jpeg);base64,[A-Za-z0-9+\/=]+/)) throw new IllegalArgumentException()
    byte[] bytes = Base64.decoder.decode(image.substring(image.indexOf(',')+1))
    if (bytes.length > 2097152) throw new IllegalArgumentException()
    def stream = javax.imageio.ImageIO.createImageInputStream(new ByteArrayInputStream(bytes))
    try {
        def readers = javax.imageio.ImageIO.getImageReaders(stream)
        if (!readers.hasNext()) throw new IllegalArgumentException()
        def reader = readers.next()
        try {
            reader.setInput(stream)
            if (reader.getWidth(0) > 4096 || reader.getHeight(0) > 4096) throw new IllegalArgumentException()
            def detected = reader.getFormatName().toLowerCase()
            if (!(detected in ['jpeg','jpg','png'])) throw new IllegalArgumentException()
            def format = detected in ['jpeg','jpg'] ? 'jpeg' : 'png'
            def buffer = new ByteArrayOutputStream()
            javax.imageio.ImageIO.write(reader.read(0), format, buffer)
            if (buffer.size() > 2097152) throw new IllegalArgumentException()
            return 'data:image/'+format+';base64,'+Base64.encoder.encodeToString(buffer.toByteArray())
        } finally { reader.dispose() }
    } finally { stream.close() }
} catch (Exception ignored) {
    ec.message.addError('Use a valid JPG or PNG image, at most 2 MB and 4096 pixels per side.')
    return null
}
