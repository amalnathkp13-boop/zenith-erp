import java.nio.file.*;
import java.util.*;
import groovy.lang.Binding;
import groovy.lang.GroovyShell;
import org.moqui.Moqui;
import org.moqui.impl.context.ExecutionContextFactoryImpl;

public class RunReviewChecks {
    public static void main(String[] args) throws Exception {
        Path root=Path.of(Objects.requireNonNull(System.getenv("REVIEW_QA_RUNTIME"))).toAbsolutePath();
        if(!Files.exists(root.resolve("runtime/db/h2/saas-local.mv.db"))) throw new IllegalStateException("Existing local QA database required");
        System.setProperty("moqui.runtime",root.resolve("runtime").toString());
        System.setProperty("moqui.conf","conf/SaasLocalConf.xml");
        var factory=new ExecutionContextFactoryImpl(root.resolve("runtime").toString(),"conf/SaasLocalConf.xml");
        Moqui.dynamicInit(factory);
        int status=0;
        try {
            var ec=factory.getExecutionContext();
            var binding=new Binding(Map.of("ec",ec));
            new GroovyShell(RunReviewChecks.class.getClassLoader(),binding).evaluate(Path.of(args[0]).toFile());
        } catch(Throwable error) {error.printStackTrace();status=1;}
        finally {
            // Drain post-commit indexing before Moqui flushes its local statistics on shutdown.
            factory.workerPool.shutdown();
            factory.workerPool.awaitTermination(30, java.util.concurrent.TimeUnit.SECONDS);
            try { factory.destroy(); } catch(Throwable error) { error.printStackTrace(); status=1; }
        }
        System.exit(status);
    }
}
