// Parse and render the actual template for both shell/entry-point defaults and validated query state.
import freemarker.template.*
class RegisterReference { long getLastModified(){1L} }
class RegisterResources { RegisterReference getLocationReference(String ignored){new RegisterReference()} }
class RegisterScreen { String mode;String getRenderMode(){mode} }
def cfg=new Configuration(Configuration.VERSION_2_3_32)
cfg.setObjectWrapper(new DefaultObjectWrapperBuilder(Configuration.VERSION_2_3_32).build())
def file=new File('component/zenith-erp-pos/template/pos/TransactionRegister.ftl')
def template=new Template(file.name,file.getText('UTF-8'),cfg)
for(shell in ['apps','qapps']) for(entry in ['PosTransactions','BillNumberRegister']) for(view in ['', 'tx','reg','<invalid>']) {
 def output=new StringWriter()
 template.process([sri:new RegisterScreen(mode:shell=='qapps'?'qvt':'html'),
     ec:[web:[parameters:[view:view],request:[requestURI:'/'+shell+'/zenith/pos/'+entry]],resource:new RegisterResources()]],output)
 def expected=view in ['tx','reg'] ? view : entry=='BillNumberRegister'?'reg':'tx'
 assert output.toString().contains('data-initial-view="'+expected+'"')
 assert output.toString().contains('data-snapshot="/'+shell+'/zenith/pos/'+(expected=='reg'?'BillNumberRegister':'PosTransactions')+'/snapshot"')
 assert !output.toString().contains('<invalid>')
}
println 'PASS actual FreeMarker template: both shells, both entry points, explicit/default/invalid view state and aligned snapshot routes'
