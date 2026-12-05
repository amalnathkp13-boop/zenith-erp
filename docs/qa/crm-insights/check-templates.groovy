import freemarker.template.Configuration
import freemarker.template.Template

// Parse against the same FreeMarker version as Moqui, before starting HTTP.
def configuration = new Configuration(Configuration.VERSION_2_3_31)
['SegmentsWorkspace.ftl', 'ReportsWorkspace.ftl', 'WorkflowsWorkspace.ftl'].each { name ->
    def source = new File('runtime/component/zenith-erp-crm/template/crm/' + name)
    new Template(name, source.getText('UTF-8'), configuration)
    println 'PASS template syntax: ' + name
}
