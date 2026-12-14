package com.zenith

import groovy.transform.CompileStatic
import org.moqui.context.ExecutionContextFactory
import org.moqui.fop.FopToolFactory
import org.apache.fop.apps.FopConfParser
import org.apache.fop.apps.io.ResourceResolverFactory
import org.w3c.dom.Document
import org.w3c.dom.Element
import javax.xml.parsers.DocumentBuilderFactory
import javax.xml.transform.TransformerFactory
import javax.xml.transform.dom.DOMSource
import javax.xml.transform.stream.StreamResult

/** Native FOP handler with one bundled fallback font; retains its resolver, configuration and page-count API. */
@CompileStatic
class SalesPdfFontFactory extends FopToolFactory {
    @Override
    void init(ExecutionContextFactory ecf) {
        this.ecf = ecf
        def dom = DocumentBuilderFactory.newInstance()
        dom.setFeature('http://apache.org/xml/features/disallow-doctype-decl', true)
        Document config
        InputStream input = ecf.resource.getLocationStream('classpath://fop.xconf')
        try { config = dom.newDocumentBuilder().parse(input) } finally { input.close() }
        Element fonts = null
        def renderers = config.getElementsByTagName('renderer')
        for (int i = 0; i < renderers.length; i++) {
            Element renderer = (Element) renderers.item(i)
            if (renderer.getAttribute('mime') == 'application/pdf') {
                fonts = (Element) renderer.getElementsByTagName('fonts').item(0)
                break
            }
        }
        if (fonts == null) throw new IllegalStateException('Native FOP PDF font configuration is missing')
        Element font = config.createElement('font')
        font.setAttribute('embed-url', ecf.resource.getLocationReference(
                'component://zenith-erp-sales/fonts/NotoSansTamil-Regular.ttf').uri.toString())
        font.setAttribute('embedding-mode', 'subset')
        for (String style : ['normal', 'italic']) {
            for (String weight : ['normal', 'bold']) {
                Element triplet = config.createElement('font-triplet')
                triplet.setAttribute('name', 'Noto Sans Tamil')
                triplet.setAttribute('style', style)
                triplet.setAttribute('weight', weight)
                font.appendChild(triplet)
            }
        }
        fonts.appendChild(font)
        def bytes = new ByteArrayOutputStream()
        TransformerFactory.newInstance().newTransformer().transform(new DOMSource(config), new StreamResult(bytes))
        URI baseUri = ecf.resource.getLocationReference(ecf.runtimePath + '/conf').uri
        def resolver = new FopToolFactory.LocalResourceResolver(ecf, ResourceResolverFactory.createDefaultResourceResolver())
        def builder = new FopConfParser(new ByteArrayInputStream(bytes.toByteArray()), baseUri, resolver).fopFactoryBuilder
        builder.setStrictFOValidation(false)
        internalFopFactory = builder.build()
    }
}
