// Run before HTTP starts, against the explicitly disposable acceptance runtime.
import org.moqui.Moqui
import org.moqui.impl.context.ExecutionContextFactoryImpl
import javax.xml.parsers.DocumentBuilderFactory
assert System.getProperty('crm.qa.disposable')=='true'
System.setProperty('moqui.runtime',new File('runtime').absolutePath)
System.setProperty('moqui.conf','conf/MoquiDevConf.xml')
def factory=new ExecutionContextFactoryImpl();Moqui.dynamicInit(factory)
def ec=factory.executionContext
try {
 ec.context.push([name:'MUST_NOT_SUBSTITUTE',phone:'MUST_NOT_SUBSTITUTE',custom:[city:'MUST_NOT_SUBSTITUTE']])
 def root=args ? args[0] : 'runtime/component/zenith-erp-crm/screen/zenith/crm/Crm'
 ['WhatsAppBroadcasts','WhatsAppConversation'].each { screen ->
  def xml=DocumentBuilderFactory.newInstance().newDocumentBuilder().parse(new File(root,screen+'.xml'))
  def labels=xml.getElementsByTagName('label')
  def examples=(0..<labels.length).collect {labels.item(it).getAttribute('text')}.findAll {it.contains('$name')}
  assert examples.size()==1
  def text=ec.resource.expand(examples.first(),'')
  assert text.contains('$name') && !text.contains('MUST_NOT_SUBSTITUTE') && !text.contains('Template Error'):screen+' must show literal personalization examples'
  if(screen=='WhatsAppBroadcasts')assert text.contains('$phone') && text.contains('$custom.city')
  println 'PASS '+screen+' literal template help through the production resource renderer'
 }
 ec.context.pop()
// Moqui fills this HashMap from several threads without a lock, so destroy() can crash on it (#667). Its hit counts are disposable here.
} finally {factory.@artifactStatsInfoByType.clear();factory.destroy()}
System.exit(0)
