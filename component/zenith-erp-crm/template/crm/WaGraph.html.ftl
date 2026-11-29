<div style="overflow:auto" aria-label="Workflow connections">
<svg width="${diagram.width?c}" height="${diagram.height?c}" role="img" aria-label="Workflow starts at ${graph.start?html}">
  <defs><marker id="wa-workflow-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0 L10 5 L0 10 z" fill="#455d6d"/></marker></defs>
  <#list diagram.edges as edge>
    <path d="M${edge.x?c} ${edge.y?c} C${(edge.x+55)?c} ${edge.y?c}, ${(edge.toX-45)?c} ${edge.toY?c}, ${edge.toX?c} ${edge.toY?c}" stroke="#455d6d" fill="none" marker-end="url(#wa-workflow-arrow)"/>
    <text x="${(edge.x+5)?c}" y="${(edge.y-5)?c}" font-size="11" fill="#334b5c">${edge.label?html}</text>
  </#list>
  <#list diagram.nodes as item>
    <#assign n = item.node>
    <g transform="translate(${item.x?c},${item.y?c})">
      <title>${n.id?html} · ${n.type?html} ${(n.value!'')?string?html}</title>
      <rect width="165" height="80" rx="8" fill="#edf5fb" stroke="#50687b"/>
      <text x="10" y="21" fill="#19394e">${n.type?cap_first?html}<#if n.id == graph.start> · Start</#if></text>
      <text x="10" y="43" font-size="13" fill="#355168">${n.id?truncate(20)?html}</text>
      <text x="10" y="65" font-size="12" fill="#355168">${(n.value!'')?string?truncate(20)?html}</text>
    </g>
  </#list>
</svg></div>
