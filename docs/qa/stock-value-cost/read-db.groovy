import groovy.json.JsonOutput
import java.sql.DriverManager

def url=System.getenv('STOCK_VALUE_QA_DB_URL')
assert url=='jdbc:h2:tcp://127.0.0.1:19315/./stock-value-qa;IFEXISTS=TRUE': 'Only the owned loopback QA database is allowed.'
def query=System.in.getText('UTF-8').trim()
assert query.toUpperCase().startsWith('SELECT ') && !query.contains(';'): 'Read-only SELECT required.'
Class.forName('org.h2.Driver')
def connection=DriverManager.getConnection(url,'sa','')
try {
    connection.setReadOnly(true)
    def statement=connection.createStatement()
    try {
        def marker=statement.executeQuery("SELECT setting_value FROM company_settings WHERE organization_party_id='PP_QA_A' AND setting_key='STOCK_VALUE_QA_MARKER'")
        assert marker.next() && marker.getString(1)=='STV_QA_'
        marker.close()
        def result=statement.executeQuery(query),rows=[]
        try {
            def meta=result.metaData
            while(result.next()) {
                def row=[:]
                for(int i=1;i<=meta.columnCount;i++) row[meta.getColumnLabel(i).toLowerCase()]=result.getObject(i)
                rows.add(row)
            }
        } finally {result.close()}
        println JsonOutput.toJson(rows)
    } finally {statement.close()}
} finally {connection.close()}
