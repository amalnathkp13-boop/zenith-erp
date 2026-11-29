import groovy.json.JsonOutput
import groovy.json.JsonSlurper
if (!key || !textValue?.trim()) return null
def conn=(java.net.HttpURLConnection)new URL('https://api.openai.com/v1/embeddings').openConnection()
conn.requestMethod='POST'; conn.doOutput=true; conn.instanceFollowRedirects=false
conn.connectTimeout=5000; conn.readTimeout=15000
conn.setRequestProperty('Authorization','Bearer '+key)
conn.setRequestProperty('Content-Type','application/json')
try {
 conn.outputStream.withCloseable { it.write(JsonOutput.toJson([model:'text-embedding-3-small',input:textValue.take(8000)]).getBytes('UTF-8')) }
 if (conn.responseCode!=200) return null
 def bytes=conn.inputStream.withCloseable { it.readNBytes(131073) }
 if (bytes.length>131072) return null
 def vector=new JsonSlurper().parseText(new String(bytes,'UTF-8'))?.data?.getAt(0)?.embedding
 if (!(vector instanceof List) || vector.size()!=1536 || vector.any { !(it instanceof Number) || !Double.isFinite(it.doubleValue()) }) return null
 return vector
} catch(Exception ignored) { return null } finally { conn.disconnect() }
