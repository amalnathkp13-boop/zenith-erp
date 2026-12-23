// Moqui runs scripts with a ContextBinding, where the bare name "binding" is an unset variable (null).
// The other checks here use a plain Groovy Binding and cannot catch that.
import org.moqui.util.ContextBinding
import org.moqui.util.ContextStack

def scripts = new File('component/zenith-erp-crm/script')
def invoke = { String file, Map values ->
    def stack = new ContextStack()
    stack.push(values)
    new GroovyShell(this.class.classLoader, new ContextBinding(stack)).evaluate(new File(scripts, file))
}
assert invoke('WhatsAppSend.groovy', [org:'_NA_']).error == 'Conversation is unavailable.'
assert invoke('WhatsAppTemplate.groovy', [operation:'render', template:[templateName:'qa_notice', languageCode:'en']]) ==
        [name:'qa_notice', language:[code:'en']]
assert invoke('WaKnowledgeRank.groovy', [queryText:'delivery',
        articles:[[title:'Delivery', content:'Shipping policy']]])*.title == ['Delivery']
def errors = []
invoke('WaAiSettings.groovy', [ec:[message:[addError:{ errors << it }]]])
assert errors == ['Choose a provider, model, status, and a reply cap between 1 and 10.']

def unsafe = scripts.listFiles().findAll { it.name.endsWith('.groovy') && it.text =~ /(?<![\w.])binding\./ }*.name
assert !unsafe : "Use getBinding() or context in ${unsafe}"
println 'CRM scripts read optional values under the Moqui binding'
