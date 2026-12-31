// Tells the platform administrator whether the speech worker on this server answers.
def port = System.getenv('ZENITH_VOICE_BILLING_PORT')?.trim() ?: '18081'
HttpURLConnection connection = null
try {
    connection = (HttpURLConnection) new URI("http://127.0.0.1:${port}/health").toURL().openConnection(Proxy.NO_PROXY)
    connection.instanceFollowRedirects = false
    connection.connectTimeout = 300
    connection.readTimeout = 700
    return connection.responseCode == 200
} catch (Exception ignored) {
    return false
} finally {
    connection?.disconnect()
}
