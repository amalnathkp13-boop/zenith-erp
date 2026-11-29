import groovy.json.JsonSlurper

// Validate both the editor submission and the immutable snapshot kept by each run.
def check = { boolean ok, String reason -> if (!ok) throw new IllegalArgumentException(reason) }
check(graphJson instanceof String && graphJson.size() <= 32000, 'Workflow graph exceeds 32 KB.')
def graph
try { graph = new JsonSlurper().parseText(graphJson) }
catch (Exception ignored) { throw new IllegalArgumentException('Workflow must contain a valid graph.') }
check(graph instanceof Map && graph.nodes instanceof List && graph.nodes.size() in 1..40, 'Use between 1 and 40 nodes.')
def nodes = [:]
graph.nodes.each { n ->
    check(n instanceof Map && n.id instanceof String && n.id ==~ /[A-Za-z][A-Za-z0-9_-]{0,31}/, 'Use unique alphanumeric node IDs.')
    check(!nodes.containsKey(n.id), 'Each node needs a unique ID.')
    check(n.type in ['branch','wait','tag','webhook','reply','template','end'], 'Unknown node type.')
    if (n.type in ['tag','branch']) check(n.value instanceof String && n.value.trim().size() in 1..64, 'Enter a tag or branch keyword (1–64 characters).')
    if (n.type == 'reply') check(n.value instanceof String && n.value.trim() && n.value.size() <= 4096, 'Enter a reply of up to 4096 characters.')
    if (n.type == 'template') {
        check(n.value instanceof String && n.value ==~ /[A-Za-z0-9_-]{1,40}/, 'Choose an approved template.')
        if (n.parameters) {
            check(n.parameters instanceof String && n.parameters.size() <= 12000, 'Template values exceed 12 KB.')
            try { check(new JsonSlurper().parseText(n.parameters) instanceof Map, 'Enter template values as an object.') }
            catch (groovy.json.JsonException ignored) { throw new IllegalArgumentException('Template values must be valid JSON.') }
        }
    }
    if (n.type == 'tag') check(n.value.trim().size() <= 50 && !n.value.contains(','), 'Use a tag up to 50 characters without commas.')
    if (n.type == 'wait') check(n.value?.toString() ==~ /[1-9][0-9]{0,4}/ && n.value.toString().toInteger() <= 43200, 'Wait must be 1–43200 minutes.')
    if (n.type == 'webhook') check(n.value instanceof String && n.value ==~ /[A-Z][A-Z0-9_]{0,31}/, 'Use the deployment-configured webhook alias.')
    nodes[n.id] = n
}
def visiting = [] as Set
def visited = [] as Set
Closure walk
walk = { id ->
    check(nodes.containsKey(id), 'Each connector needs an existing destination.')
    check(!visiting.contains(id), 'Workflows cannot contain cycles.')
    if (!visited.add(id)) return
    visiting.add(id)
    def n = nodes[id]
    if (n.type != 'end') walk(n.next)
    if (n.type == 'branch') walk(n.otherwise)
    visiting.remove(id)
}
walk(graph.start)
check(visited.size() == nodes.size(), 'Connect every node to the start.')
return [start:graph.start,nodes:nodes]
