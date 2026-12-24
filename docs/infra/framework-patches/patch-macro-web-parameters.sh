#!/bin/sh
# FreeMarker's GenericObjectModel does not expose WebFacade bean properties reliably.
# Keep text-find's Not/comparator/Ignore Case values; use the public WebFacade accessor.
set -e
F="${1:-/opt/moqui/runtime/template/screen-macro/DefaultScreenMacros.qvt.ftl}"
[ -f "$F" ] || { echo "patch-macro-web-parameters: missing macro: $F" >&2; exit 1; }
if grep -q 'ec.getWeb().parameters\|ec.web.parameters' "$F"; then
  sed -e 's/ec\.getWeb()\.parameters/ec.getWeb().getParameters()/g' \
      -e 's/ec\.web\.parameters/ec.getWeb().getParameters()/g' "$F" > "$F.web-parameters.tmp"
  mv "$F.web-parameters.tmp" "$F"
fi
grep -q 'ec.getWeb().getParameters()' "$F" || { echo 'patch-macro-web-parameters: accessor anchor missing' >&2; exit 1; }
if grep -q 'ec.getWeb().parameters\|ec.web.parameters' "$F"; then
  echo 'patch-macro-web-parameters: unsafe property access remains' >&2; exit 1
fi
echo 'patch-macro-web-parameters: verified'
