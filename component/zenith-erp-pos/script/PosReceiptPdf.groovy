// Called only after PosAccess authorization. Reuse the receipt screen, with embedded fonts for Tamil bills.
import org.apache.fop.apps.FopConfParser
import javax.xml.transform.TransformerFactory
import javax.xml.transform.sax.SAXResult
import javax.xml.transform.stream.StreamSource

def fontRoot = new URI(ec.resource.getLocationReference('component://zenith-erp-pos/fonts/').uri.toString().replaceAll('/+$','') + '/')
def fonts = ['NotoSans-Regular.ttf':'Noto Sans','NotoSansTamil-Regular.ttf':'Noto Sans Tamil']
def config = '<fop version="1.0"><renderers><renderer mime="application/pdf"><fonts>' + fonts.collect { file, name ->
    '<font embed-url="' + fontRoot.resolve(file) + '" embedding-mode="subset"><font-triplet name="' + name +
        '" style="normal" weight="normal"/><font-triplet name="' + name + '" style="normal" weight="bold"/></font>'
}.join('') + '</fonts></renderer></renderers></fop>'
def factory = new FopConfParser(new ByteArrayInputStream(config.getBytes('UTF-8')),fontRoot).fopFactoryBuilder.build()
def output = new ByteArrayOutputStream()
ec.context.push([transactionId:receiptTransactionId,kitchenModuleId:'pos',receiptPdfUnicode:true])
try {
    def fo = ec.screen.makeRender().rootScreen('component://zenith-erp-pos/screen/zenith/pos/Pos/ReceiptPdf.xml')
        .renderMode('xsl-fo').render()
    def handler = factory.newFop('application/pdf',output).defaultHandler
    def transformer = TransformerFactory.newInstance().newTransformer()
    transformer.transform(new StreamSource(new StringReader(fo)),new SAXResult(handler))
} finally { ec.context.pop() }
return output.toByteArray()
