# Invoice PDF font factory

`com/zenith/SalesPdfFontFactory.groovy` extends the installed Moqui FOP 2.0.0 tool. It reads
the native FOP configuration, adds the bundled Noto Tamil font, and inherits the native resource
resolver, PDF handler and page-count API. The compiled class is shipped here like `Fmt.class`.
The Sales component disables the stock factory and registers this one under the same FOP name.

Rebuild with an existing disposable clean-staging container (no downloads, database writes or restart):

```sh
CID=<disposable-container>
docker cp docs/infra/zenith-classes/com/zenith/SalesPdfFontFactory.groovy "$CID:/tmp/SalesPdfFontFactory.groovy"
docker exec -e JAVA_TOOL_OPTIONS=-Xmx256m "$CID" java \
  -cp '/opt/moqui/WEB-INF/lib/*:/opt/moqui/execlib/*' \
  org.codehaus.groovy.tools.FileSystemCompiler --encoding=UTF-8 \
  -d=/tmp/font-classes /tmp/SalesPdfFontFactory.groovy
docker cp "$CID:/tmp/font-classes/com/zenith/SalesPdfFontFactory.class" docs/infra/zenith-classes/com/zenith/
```

Deployers must ship `docs/infra/zenith-classes/` to `runtime/classes/` together with the Sales
component/font files, then restart Moqui. CI already overlays this directory; build-from-git
now overlays candidate classes over the host's cached classes too. Do not deploy the new
Sales configuration without its matching class. No Moqui/FOP dependency upgrade is needed.
