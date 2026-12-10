import javax.xml.parsers.DocumentBuilderFactory

// Pure presentation check: markers represent field presence, not valid tax identifiers.
def file = new File(args[0], 'component/zenith-erp-inventory/screen/zenith/inventory/Inventory/EditStockTransfer.xml')
def doc = DocumentBuilderFactory.newInstance().newDocumentBuilder().parse(file)
def scripts = doc.getElementsByTagName('script')
def action = (0..<scripts.length).collect { scripts.item(it).textContent }.find { it.contains('invoiceSetupMissing = []') }
assert action
def configured = [gstStateCode:'STATE-MARKER', facilityGstin:'PRESENT-MARKER']
def run = { from, to, draft = true ->
    def binding = new Binding([fromFac:from, toFac:to, isDraft:draft])
    new GroovyShell(binding).evaluate(action)
    binding.getVariable('invoiceSetupMissing')
}
assert run([:],[:]) == ['Sender State Code','Sender GSTIN','Receiver State Code','Receiver GSTIN']
assert run(configured,[:]) == ['Receiver State Code','Receiver GSTIN']
assert run(configured,configured).isEmpty()
assert run([:],[:],false).isEmpty()
println 'PASS invoice setup notice identifies missing fields and leaves completed transfers unchanged'
