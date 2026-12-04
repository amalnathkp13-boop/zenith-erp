import java.sql.*;
import java.nio.file.*;
import java.util.*;
public class Fixture {
 static void run(Connection db,String sql,Object... values)throws Exception{try(PreparedStatement q=db.prepareStatement(sql)){for(int i=0;i<values.length;i++)q.setObject(i+1,values[i]);q.executeUpdate();}}
 static String scalar(Connection db,String sql,Object... values)throws Exception{try(PreparedStatement q=db.prepareStatement(sql)){for(int i=0;i<values.length;i++)q.setObject(i+1,values[i]);try(ResultSet r=q.executeQuery()){return r.next()?r.getString(1):null;}}}
 static void check(boolean ok,String message){if(!ok)throw new AssertionError(message);System.out.println("PASS "+message);}
 static boolean amount(Connection db,String expected,String sql,Object... values)throws Exception{String actual=scalar(db,sql,values);return actual!=null&&new java.math.BigDecimal(expected).compareTo(new java.math.BigDecimal(actual))==0;}
 static String gst(String prefix){String alphabet="0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ";int sum=0,factor=2;for(int i=13;i>=0;i--){int v=alphabet.indexOf(prefix.charAt(i))*factor;sum+=v/36+v%36;factor=3-factor;}return prefix+alphabet.charAt((36-sum%36)%36);}
 public static void main(String[] args)throws Exception{
  Path runtime=Path.of(Objects.requireNonNull(System.getenv("DHARANI_QA_RUNTIME"), "Set DHARANI_QA_RUNTIME")).toAbsolutePath().normalize();
  if(!runtime.toString().contains("moqui")||!Files.exists(runtime.resolve("runtime/db/h2/saas-local.mv.db")))throw new IllegalStateException("Existing local QA database required");
  try(Connection db=DriverManager.getConnection("jdbc:h2:file:"+runtime.resolve("runtime/db/h2/saas-local").toString().replace('\\','/')+";IFEXISTS=TRUE",Objects.requireNonNull(System.getenv("DHARANI_QA_DB_USER")),Objects.requireNonNull(System.getenv("DHARANI_QA_DB_PASSWORD")))){
   db.setAutoCommit(false);
   check("2".equals(scalar(db,"SELECT COUNT(*) FROM party WHERE party_id IN ('POS_QA_A','POS_QA_B')")),"Synthetic organizations exist");
   if(args[0].equals("seed")){
    check("0".equals(scalar(db,"SELECT COUNT(*) FROM facility WHERE facility_id IN ('DH1_FROM','DH1_TO','DH1_SAME')")),"Fixture IDs are unused");
    for(String[] f:new String[][]{{"DH1_FROM","Dharani QA sender","33"},{"DH1_TO","Dharani QA interstate receiver","29"},{"DH1_SAME","Dharani QA same-state receiver","33"}})
     run(db,"INSERT INTO facility(facility_id,facility_name,facility_type_enum_id,owner_party_id,gst_state_code,facility_gstin,country_geo_id,postal_code) VALUES(?,?,'FcTpWarehouse','POS_QA_A',?,?,'IND',?)",f[0],f[1],f[2],gst(f[2]+"AAAAA0000A1Z"),f[2].equals("33")?"600001":"560001");
    run(db,"INSERT INTO product(product_id,pseudo_id,product_name,owner_party_id,product_type_enum_id,enable_serial_tracking,uqc_enum_id) VALUES('DH1_OTHER','DH1-OTHER','Dharani QA other product','POS_QA_A','PtAsset','Y','NOS')");
    run(db,"INSERT INTO product_serial_number(serial_number_id,serial_number,product_id,facility_id,status_id,received_date) VALUES('DH1_OTHER_SN','DH1-OTHER-SERIAL','DH1_OTHER','DH1_FROM','SnInStock',CURRENT_DATE)");
    db.commit();System.out.println("Seeded isolated facilities and foreign-product identity");
   }else{
    Properties p=new Properties();try(var in=Files.newInputStream(Path.of(Objects.requireNonNull(System.getenv("DHARANI_QA_OUT")), "fixture.properties"))){p.load(in);}
    String product=p.getProperty("product"),plain=p.getProperty("plain"),batch=p.getProperty("batch");
    if(args[0].equals("purge")){
     // Only captured, owned synthetic records; refuse cleanup after unrelated stock is added.
     check("3".equals(scalar(db,"SELECT COUNT(*) FROM product WHERE product_id IN (?,?,?) AND owner_party_id='POS_QA_A' AND product_name LIKE 'Dharani QA %'",product,plain,batch)),"Captured QA products still match");
     check("0".equals(scalar(db,"SELECT COUNT(*) FROM stock_transfer_item WHERE stock_transfer_id IN (?,?) AND product_id<>?",p.getProperty("transfer"),p.getProperty("preview"),product)),"No unrelated product was added to preview transfers");
     String invoice=p.getProperty("invoice");
     if(invoice!=null)check("1".equals(scalar(db,"SELECT COUNT(*) FROM invoice WHERE invoice_id=? AND from_party_id='POS_QA_A' AND to_party_id='POS_QA_A' AND status_id='InvoiceInProcess'",invoice)),"Only unissued synthetic invoice can be purged");
     for(String id:new String[]{p.getProperty("transfer"),p.getProperty("preview")}){
      if(id==null)continue;
      check("1".equals(scalar(db,"SELECT COUNT(*) FROM stock_transfer WHERE stock_transfer_id=? AND organization_party_id='POS_QA_A' AND remarks='DH1 synthetic report verification'",id)),"Captured transfer still matches");
      run(db,"DELETE FROM stock_transfer_item_serial WHERE stock_transfer_id=?",id);
      run(db,"DELETE FROM stock_transfer_item WHERE stock_transfer_id=?",id);
      run(db,"DELETE FROM stock_transfer WHERE stock_transfer_id=?",id);
     }
     if(invoice!=null){run(db,"DELETE FROM invoice_item WHERE invoice_id=?",invoice);run(db,"DELETE FROM invoice WHERE invoice_id=?",invoice);}
     run(db,"DELETE FROM serial_number_history WHERE serial_number_id IN (SELECT serial_number_id FROM product_serial_number WHERE product_id IN (?,'DH1_OTHER'))",product);
     run(db,"DELETE FROM product_serial_number WHERE product_id IN (?,'DH1_OTHER')",product);
     run(db,"DELETE FROM asset_detail WHERE asset_id IN (SELECT asset_id FROM asset WHERE product_id=? AND owner_party_id='POS_QA_A')",product);
     run(db,"DELETE FROM asset WHERE product_id=? AND owner_party_id='POS_QA_A'",product);
     for(String id:new String[]{product,plain,batch,"DH1_OTHER"}){
      run(db,"DELETE FROM product_barcode WHERE product_id=? AND organization_party_id='POS_QA_A'",id);
      run(db,"DELETE FROM pos_product_mode_price WHERE product_id=?",id);
      run(db,"DELETE FROM product WHERE product_id=? AND owner_party_id='POS_QA_A' AND product_name LIKE 'Dharani QA %'",id);
     }
     run(db,"DELETE FROM facility WHERE facility_id IN ('DH1_FROM','DH1_TO','DH1_SAME') AND owner_party_id='POS_QA_A' AND facility_name LIKE 'Dharani QA %'");
     check("0".equals(scalar(db,"SELECT COUNT(*) FROM product WHERE product_id IN (?,?,?,'DH1_OTHER')",product,plain,batch)),"Zero product fixture residue");
     check("0".equals(scalar(db,"SELECT COUNT(*) FROM stock_transfer WHERE stock_transfer_id IN (?,?)",p.getProperty("transfer"),p.getProperty("preview"))),"Zero transfer fixture residue");
     db.commit();return;
    }
    check("Y".equals(scalar(db,"SELECT enable_serial_tracking FROM product WHERE product_id=? AND owner_party_id='POS_QA_A'",product)),"UI-created serial setting persisted");
    check("N".equals(scalar(db,"SELECT enable_serial_tracking FROM product WHERE product_id=?",plain)),"Default serial setting remains No");
    check("Y".equals(scalar(db,"SELECT enable_batch_tracking FROM product WHERE product_id=?",batch)),"Batch tracking remains available");
    check("0".equals(scalar(db,"SELECT COUNT(*) FROM product WHERE owner_party_id='POS_QA_A' AND product_name='Dharani QA invalid serial option'")),"Invalid serial option created no product");
    if(args[0].equals("stock")){
     check("3".equals(scalar(db,"SELECT COUNT(*) FROM product_serial_number WHERE product_id=? AND facility_id='DH1_FROM' AND serial_number IN ('DH1-QA-S001','DH1-QA-S002','DH1-QA-S003')",product)),"Three identities registered through application");
     run(db,"INSERT INTO asset(asset_id,product_id,owner_party_id,facility_id,asset_type_enum_id,status_id,quantity_on_hand_total,available_to_promise_total,valuation_rate,mrp_amount) VALUES('DH1_STOCK',?,'POS_QA_A','DH1_FROM','AstTpInventory','AstAvailable',3,3,100,100)",product);
     run(db,"UPDATE product SET inventory_tracked='Y' WHERE product_id=? AND owner_party_id='POS_QA_A'",product);
     run(db,"UPDATE product_serial_number SET asset_id='DH1_STOCK' WHERE product_id=? AND facility_id='DH1_FROM'",product);
     run(db,"INSERT INTO product_serial_number(serial_number_id,serial_number,product_id,facility_id,status_id,received_date) VALUES('DH1_FOREIGN_SN','DH1-FOREIGN-WAREHOUSE',?,'POS_QA_A_FAC2','SnInStock',CURRENT_DATE)",product);
     db.commit();System.out.println("Linked exactly three source units; added foreign-warehouse negative case");
    }else if(args[0].equals("audit")){
     String transfer=p.getProperty("transfer"),invoice=scalar(db,"SELECT igst_invoice_id FROM stock_transfer WHERE stock_transfer_id=? AND organization_party_id='POS_QA_A'",transfer);
     check("StxReceived".equals(scalar(db,"SELECT status_id FROM stock_transfer WHERE stock_transfer_id=?",transfer)),"Transfer completed through application");
     check("1".equals(scalar(db,"SELECT COUNT(*) FROM stock_transfer_item WHERE stock_transfer_id=?",transfer)),"Rejected duplicate and foreign picks added no lines");
     check(amount(db,"2","SELECT quantity FROM stock_transfer_item WHERE stock_transfer_id=?",transfer),"Two selected serials derived quantity two");
     check("2".equals(scalar(db,"SELECT COUNT(DISTINCT serial_number_id) FROM stock_transfer_item_serial WHERE stock_transfer_id=?",transfer)),"Exactly two distinct identities persisted");
     check("2".equals(scalar(db,"SELECT COUNT(*) FROM product_serial_number WHERE product_id=? AND facility_id='DH1_TO' AND status_id='SnInStock'",product)),"Selected identities arrived once");
     check("1".equals(scalar(db,"SELECT COUNT(*) FROM product_serial_number WHERE product_id=? AND facility_id='DH1_FROM' AND status_id='SnInStock'",product)),"Unselected identity stayed at sender");
     check(amount(db,"1","SELECT quantity_on_hand_total FROM asset WHERE asset_id='DH1_STOCK'"),"Sender stock decreased exactly once");
     check(amount(db,"2","SELECT SUM(quantity_on_hand_total) FROM asset WHERE product_id=? AND facility_id='DH1_TO'",product),"Receiver stock increased exactly once");
     check(invoice!=null&&invoice.equals(p.getProperty("invoice")),"Invoice ID stable across retries");
     check(amount(db,"36","SELECT total_igst FROM invoice WHERE invoice_id=?",invoice),"Configured GST 18%: IGST 36 on taxable 200");
     check(amount(db,"200","SELECT total_taxable_amount FROM invoice WHERE invoice_id=?",invoice),"Invoice taxable amount matches transfer");
     check("1".equals(scalar(db,"SELECT COUNT(*) FROM invoice_item WHERE invoice_id=?",invoice)),"Invoice retry created no duplicate lines");
     check("4".equals(scalar(db,"SELECT COUNT(*) FROM serial_number_history WHERE reference_type='StockTransfer' AND reference_id=?",transfer)),"One ship and one receipt event per serial");
     check("0".equals(scalar(db,"SELECT COUNT(*) FROM product_serial_number WHERE serial_number_id IN ('DH1_OTHER_SN','DH1_FOREIGN_SN') AND status_id <> 'SnInStock'")),"Foreign identities unchanged");
     check("1".equals(scalar(db,"SELECT COUNT(*) FROM stock_transfer WHERE stock_transfer_id=? AND igst_invoice_id IS NULL AND status_id='StxDraft'",p.getProperty("preview"))),"Review draft remains unshipped without an invoice");
     check("0".equals(scalar(db,"SELECT COUNT(*) FROM asset a WHERE a.product_id=? AND a.quantity_on_hand_total <> (SELECT COALESCE(SUM(d.quantity_on_hand_diff),0) FROM asset_detail d WHERE d.asset_id=a.asset_id)",product)),"Stock balances agree with movement ledger");
    }else throw new IllegalArgumentException("Unknown mode");
   }
  }
 }
}
