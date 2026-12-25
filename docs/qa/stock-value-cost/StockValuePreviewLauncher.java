import java.net.InetSocketAddress;
import java.nio.file.Files;
import java.nio.file.Path;
import org.eclipse.jetty.server.Server;
import org.eclipse.jetty.ee11.webapp.WebAppContext;
import org.eclipse.jetty.ee11.websocket.jakarta.server.config.JakartaWebSocketServletContainerInitializer;

// Test-only launcher. It cannot open a production datasource or bind outside loopback.
public class StockValuePreviewLauncher {
    public static void main(String[] args) throws Exception {
        if (!"true".equals(System.getProperty("stock.value.qa.disposable"))) throw new IllegalArgumentException("Disposable QA required");
        Path runtime=Path.of(System.getProperty("moqui.runtime")).toRealPath();
        if (!runtime.equals(Path.of("runtime").toRealPath()) || !Files.isRegularFile(runtime.resolve("db/stock-value-qa.mv.db")))
            throw new IllegalArgumentException("Seed the owned stock-value QA database first");
        System.setProperty("entity_ds_db_conf","h2");
        System.setProperty("entity_ds_url","jdbc:h2:"+runtime.resolve("db/stock-value-qa").toString().replace('\\','/')+";LOCK_TIMEOUT=30000");
        System.setProperty("entity_ds_user","sa");System.setProperty("entity_ds_password","");
        System.setProperty("h2.bindAddress","127.0.0.1");
        var tcp=org.h2.tools.Server.createTcpServer("-tcpPort","19315","-tcpDaemon","-ifExists","-baseDir",runtime.resolve("db").toString()).start();
        Runtime.getRuntime().addShutdownHook(new Thread(tcp::stop));
        Server server=new Server(new InetSocketAddress("127.0.0.1",18215));
        server.setStopAtShutdown(true);
        WebAppContext context=new WebAppContext(".","/");context.setParentLoaderPriority(true);
        JakartaWebSocketServletContainerInitializer.configure(context,null);
        server.setHandler(context);server.start();
        if (!context.isAvailable()) {server.stop();tcp.stop();throw new IllegalStateException("Stock-value preview failed");}
        server.join();
    }
}
