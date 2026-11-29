// Longest-path depth places every destination to the right of its incoming edges.
def byId = graph.nodes.collectEntries { [(it.id):it] }
def depth = [(graph.start):0]
def queue = new ArrayDeque([graph.start])
while (!queue.empty) {
    def id = queue.remove()
    def n = byId[id]
    def destinations = n.type == 'end' ? [] : n.type == 'branch' ? [n.next,n.otherwise].unique() : [n.next]
    destinations.each { dest ->
        def level = depth[id] + 1
        if (level > depth.getOrDefault(dest,-1)) { depth[dest] = level; queue.add(dest) }
    }
}
def lanes = [:].withDefault { 0 }
def nodes = graph.nodes.collectEntries { node ->
    def level = depth[node.id]
    [(node.id):[x:12 + 254 * level,y:15 + 126 * lanes[level]++,node:node]]
}
def edges = []
nodes.values().each { source ->
    def n = source.node
    if (n.type == 'end') return
    def links = n.type == 'branch' ? [[n.next,'Match',24],[n.otherwise,'Else',62]] : [[n.next,'',40]]
    links.each { link ->
        def target = nodes[link[0]]
        edges << [x:source.x + 165,y:source.y + link[2],toX:target.x - 3,toY:target.y + 40,label:link[1]]
    }
}
return [nodes:nodes.values().toList(),edges:edges,width:nodes.values()*.x.max()+190,height:nodes.values()*.y.max()+100]
