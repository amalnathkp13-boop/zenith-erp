import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;
import java.io.IOException;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardOpenOption;

// Local disposable gateway. It has no outbound network code.
class HttpSmsStub {
    public static void main(String[] args) throws IOException {
        var server = HttpServer.create(new InetSocketAddress("127.0.0.1", 19081), 0);
        server.createContext("/", HttpSmsStub::respond);
        server.start();
        Files.writeString(Path.of("/tmp/httpsms-ci-ready"), "ready");
    }

    static void respond(HttpExchange request) throws IOException {
        try {
            if (!"ci-gateway-fixture".equals(request.getRequestHeaders().getFirst("x-api-key"))) {
                reply(request, 401, "{}");
                return;
            }
            var path = request.getRequestURI().getPath();
            var query = request.getRequestURI().getRawQuery();
            if ("GET".equals(request.getRequestMethod()) && query != null && query.contains("owner=%2B12025550190")) {
                if (path.equals("/v1/message-threads")) {
                    reply(request, 200, """
                        {"status":"success","data":[
                          {"owner":"+12025550190","contact":"+12025550191","last_message_content":"CI incoming SMS","status":"received","order_timestamp":"2026-01-01T12:00:00Z"},
                          {"owner":"+12025550192","contact":"+12025550193","last_message_content":"CI other owner must stay hidden","status":"received"}
                        ]}
                        """);
                    return;
                }
                if (path.equals("/v1/messages") && query.contains("contact=%2B12025550191")) {
                    reply(request, 200, """
                        {"status":"success","data":[
                          {"owner":"+12025550190","contact":"+12025550191","content":"Receipt received, thanks.","type":"mobile-originated","status":"received"},
                          {"owner":"+12025550190","contact":"+12025550191","content":"CI queued bill","type":"mobile-terminated","status":"pending"}
                        ]}
                        """);
                    return;
                }
            }
            if (path.equals("/v1/messages/send") && "POST".equals(request.getRequestMethod())) {
                String payload = new String(request.getRequestBody().readNBytes(8192), StandardCharsets.UTF_8);
                Files.writeString(Path.of("/tmp/httpsms-ci-submissions"), payload + "\n", StandardOpenOption.CREATE, StandardOpenOption.APPEND);
                if (payload.contains("CI declined message")) {
                    reply(request, 503, "{}");
                } else {
                    reply(request, 200, """
                        {"status":"success","data":{"id":"9d6ac7ae-319d-4f73-afcc-013b9f3dc94c","owner":"+12025550190","contact":"+12025550191","status":"pending"}}
                        """);
                }
                return;
            }
            reply(request, 404, "{}");
        } finally {
            request.close();
        }
    }

    static void reply(HttpExchange request, int status, String text) throws IOException {
        var bytes = text.getBytes(StandardCharsets.UTF_8);
        request.getResponseHeaders().set("Content-Type", "application/json");
        request.sendResponseHeaders(status, bytes.length);
        request.getResponseBody().write(bytes);
    }
}
