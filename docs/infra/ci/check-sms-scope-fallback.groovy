import groovy.xml.XmlParser

// Exercise the actual render action without accessing a database or messaging provider.
class SmsScopeCall {
    Closure answer
    SmsScopeCall sync() { this }
    SmsScopeCall name(String service) {
        assert service == 'zenith.integrations.HttpSmsServices.get#HttpSmsScope'
        this
    }
    Object call() { answer() }
}

def root = args ? new File(args[0]) : new File('runtime/component/zenith-erp-pos')
int checked = 0
['Terminal', 'EditTransaction'].each { screen ->
    def file = new File(root, "screen/zenith/pos/Pos/${screen}.xml")
    def xml = new XmlParser().parse(file)
    def scripts = xml.actions[0].depthFirst().findAll { node ->
        node instanceof Node && node.name() == 'script' && node.text().contains('get#HttpSmsScope')
    }
    assert scripts.size() == 1 : "Missing protected SMS scope lookup in ${screen}"
    def outcomes = [
        { throw new IllegalStateException('SMS scope unavailable') },
        { null },
        { [:] },
        { [sender:null,canManage:false] },
        { [sender:'+12025550190',canManage:true] }
    ]
    outcomes.eachWithIndex { answer, index ->
        def binding = new Binding([
            ec:[service:new SmsScopeCall(answer:answer)],
            androidSms:[sender:'stale',canManage:true],
            savedBillMessage:'Existing billing message'
        ])
        new GroovyShell(binding).evaluate(scripts[0].text())
        assert binding.getVariable('androidSms') == (index == 4 ?
            [sender:'+12025550190',canManage:true] : [sender:null,canManage:false])
        assert binding.getVariable('savedBillMessage') == 'Existing billing message'
        checked++
    }
}
println "SMS scope render fallback passed ${checked} checks across Terminal and EditTransaction"
