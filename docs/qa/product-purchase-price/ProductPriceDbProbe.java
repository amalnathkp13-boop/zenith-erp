import java.sql.*;
import java.nio.charset.StandardCharsets;
public class ProductPriceDbProbe {
 public static void main(String[] args) throws Exception {
  String url=System.getenv("PRODUCT_QA_DB_URL"),sql=new String(System.in.readAllBytes(),StandardCharsets.UTF_8).trim();
  if(url==null || !url.startsWith("jdbc:h2:tcp://127.0.0.1:19103/") || !url.endsWith("product-preview;IFEXISTS=TRUE") || !sql.startsWith("SELECT ") || sql.contains(";"))throw new IllegalArgumentException("Disposable read-only probe only");
  try(var c=DriverManager.getConnection(url,"sa","");var s=c.createStatement();var r=s.executeQuery(sql)) {
   var m=r.getMetaData();StringBuilder out=new StringBuilder("[");boolean first=true;
   while(r.next()){if(!first)out.append(',');first=false;out.append('{');for(int i=1;i<=m.getColumnCount();i++){if(i>1)out.append(',');String v=r.getString(i);out.append('"').append(m.getColumnLabel(i).toLowerCase()).append("\":");if(v==null)out.append("null");else out.append('"').append(v.replace("\\","\\\\").replace("\"","\\\"")).append('"');}out.append('}');}
   System.out.println(out.append(']'));
  }
 }
}
