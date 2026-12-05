import freemarker.template.Configuration
import freemarker.template.Template
// Parse production templates with the runtime's actual FreeMarker version before HTTP startup.
def cfg=new Configuration(Configuration.VERSION_2_3_31)
['ActivitiesWorkspace.ftl','ActivitiesDetail.ftl','ContactsWorkspace.ftl','ContactsCsv.ftl','CampaignWorkspace.ftl'].each {name ->
 def path=new File('runtime/component/zenith-erp-crm/template/crm/'+name)
 new Template(name,path.getText('UTF-8'),cfg)
 println 'PASS parsed CRM template '+name
}
