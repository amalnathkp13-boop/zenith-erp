import java.nio.file.*;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.*;
import org.moqui.Moqui;
import org.moqui.context.ExecutionContext;
import org.moqui.entity.EntityValue;
import org.moqui.impl.context.ExecutionContextFactoryImpl;

// Offline local service check: stop Moqui first. Credentials come from the environment.
public class VerifyHours {
    static final String ORG = "POS_QA_A", STORE = "DEM007_HOURS_QA";
    static final String SERVICES = "zenith.inventory.AdvancedForecastServices.";
    static ExecutionContext ec;
    static void check(boolean ok, String message) {
        if (!ok) throw new AssertionError(message);
        System.out.println("PASS " + message);
    }
    static Map<String, Object> call(String name, Map<String, Object> parameters) {
        return ec.getService().sync().name(SERVICES + name).parameters(parameters).call();
    }
    static Map<String, Object> config() {
        return call("get#ReorderCheckConfig", Map.of("organizationPartyId", ORG));
    }
    static void set(Object open, Object close) {
        call("set#ReorderCheckConfig", Map.of("organizationPartyId", ORG, "openHour", open, "closeHour", close));
    }
    static void at(String instant, boolean expected, String source) {
        ec.getUser().setEffectiveTime(Timestamp.from(Instant.parse(instant)));
        Map<String, Object> result = call("check#OrgReorderOpen", Map.of("organizationPartyId", ORG));
        check(Objects.equals(result.get("open"), expected) && Objects.equals(result.get("source"), source),
                instant + " uses " + source + " hours: open=" + expected);
    }
    public static void main(String[] args) throws Exception {
        Path runtime = Path.of(Objects.requireNonNull(System.getenv("DEMAND_QA_RUNTIME"))).toAbsolutePath();
        check(Files.exists(runtime.resolve("runtime/db/h2/saas-local.mv.db")), "Existing local H2 runtime required");
        System.setProperty("moqui.runtime", runtime.resolve("runtime").toString());
        System.setProperty("moqui.conf", "conf/SaasLocalConf.xml");
        var factory = new ExecutionContextFactoryImpl(runtime.resolve("runtime").toString(), "conf/SaasLocalConf.xml");
        Moqui.dynamicInit(factory);
        ec = factory.getExecutionContext();
        List<Map<String, Object>> original = new ArrayList<>();
        boolean prepared = false, storeCreated = false;
        try {
            check(ec.getUser().loginUser(System.getenv("DEMAND_QA_USER"), System.getenv("DEMAND_QA_PASSWORD")), "Local QA writer signed in");
            check(ec.getEntity().find("mantle.party.Organization").condition("partyId", ORG).one() != null, "Synthetic organization exists");
            check(ec.getEntity().find("zenith.erp.stores.Store").condition("organizationPartyId", ORG).count() == 0,
                    "No existing store schedule can be changed by this check");
            for (EntityValue row : ec.getEntity().find("zenith.erp.base.CompanySettings").condition("organizationPartyId", ORG).list()) {
                if (Set.of("REORDER_OPEN_HOUR", "REORDER_CLOSE_HOUR").contains(row.get("settingKey"))) original.add(new HashMap<>(row));
            }
            prepared = true;
            set("0", "22");
            check(!ec.getMessage().hasError() && Objects.equals(config().get("openHour"), 0), "Midnight zero persists");
            for (Object[] invalid : new Object[][] {{"24","22"}, {"-1","22"}, {"text","22"}, {"1.5","22"}, {"","22"}, {"0","25"}, {"0","-1"}, {"0","text"}, {"0","0"}}) {
                set(invalid[0], invalid[1]);
                check(ec.getMessage().hasError(), "Invalid hours rejected: " + Arrays.toString(invalid));
                ec.getMessage().clearErrors();
                check(Objects.equals(config().get("openHour"), 0) && Objects.equals(config().get("closeHour"), 22), "Previous hours unchanged");
            }
            at("2026-12-01T18:30:00Z", true, "settings");   // 00:00 IST, Wednesday
            at("2026-12-02T16:29:00Z", true, "settings");   // 21:59 IST
            at("2026-12-02T16:30:00Z", false, "settings");  // 22:00 IST
            set("0", "24");
            check(!ec.getMessage().hasError(), "24 is valid only as next-day closing midnight");
            at("2026-12-02T18:29:00Z", true, "settings");   // 23:59 IST
            set("22", "6");
            at("2026-12-02T17:30:00Z", true, "settings");   // 23:00 IST
            at("2026-12-01T21:30:00Z", true, "settings");   // 03:00 IST
            at("2026-12-02T06:30:00Z", false, "settings");  // 12:00 IST
            set("0", "22");
            ec.getEntity().makeValue("zenith.erp.stores.Store").setAll(Map.of("storeId", STORE, "storeName", "Operating hours QA",
                    "organizationPartyId", ORG, "facilityId", "POS_QA_A_FAC", "statusId", "StActive")).create();
            storeCreated = true;
            ec.getEntity().makeValue("zenith.erp.stores.StoreOperatingHours").setAll(Map.of("storeId", STORE, "dayOfWeek", "Wed",
                    "openTime", "00:00", "closeTime", "06:00", "isClosed", "N")).create();
            at("2026-12-01T20:30:00Z", true, "store");      // 02:00 IST
            at("2026-12-02T04:30:00Z", false, "store");     // 10:00 IST, fallback would be open
        } finally {
            ec.getUser().setEffectiveTime(null);
            ec.getMessage().clearErrors();
            if (storeCreated) {
                ec.getEntity().find("zenith.erp.stores.StoreOperatingHours").condition("storeId", STORE).deleteAll();
                ec.getEntity().find("zenith.erp.stores.Store").condition("storeId", STORE).one().delete();
            }
            if (prepared) {
                for (String key : List.of("REORDER_OPEN_HOUR", "REORDER_CLOSE_HOUR")) {
                    EntityValue row = ec.getEntity().find("zenith.erp.base.CompanySettings").condition("organizationPartyId", ORG).condition("settingKey", key).one();
                    if (row != null) row.delete();
                }
                for (Map<String, Object> row : original) ec.getEntity().makeValue("zenith.erp.base.CompanySettings").setAll(row).create();
                check(ec.getEntity().find("zenith.erp.stores.Store").condition("storeId", STORE).count() == 0, "Exact temporary store removed");
                check(ec.getEntity().find("zenith.erp.base.CompanySettings").condition("organizationPartyId", ORG)
                        .condition("settingKey", "in", List.of("REORDER_OPEN_HOUR", "REORDER_CLOSE_HOUR")).count() == original.size(), "Original settings restored");
            }
            ec.destroy();
            factory.destroy();
        }
        System.exit(0); // Standalone check: release any framework-owned worker threads.
    }
}
