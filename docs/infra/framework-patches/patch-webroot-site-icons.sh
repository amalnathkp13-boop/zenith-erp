#!/bin/sh
# Use the application-owned icons even on installations with old theme rows/PWA header edits.
# All HTML shells share Header.html.ftl. Fail before replacing it if the upstream anchors change.
set -eu
BASE="${1:-/opt/moqui/runtime/base-component/webroot/screen/includes}"
BRAND="${2:-/opt/moqui/runtime/component/zenith-erp-app/template/branding/SiteIcons.html.ftl}"
HEADER="$BASE/Header.html.ftl"
[ -f "$HEADER" ] && [ -f "$BRAND" ] || { echo "site-icons: header or brand fragment missing" >&2; exit 1; }
if grep -q IDEAERP-SITE-ICONS "$HEADER"; then
    echo "site-icons: already patched"
    exit 0
fi
TMP=$(mktemp)
trap 'rm -f "$TMP"' EXIT HUP INT TERM
awk -v brand="$BRAND" '
    /<#list sri.getThemeValues\("STRT_SHORTCUT_ICON"\)/ { icons = 1; next }
    icons { if (/<\/#list>/) icons = 0; next }
    /<link[^>]*rel="(shortcut icon|icon|apple-touch-icon(-precomposed)?|mask-icon|manifest)"/ { next }
    /<meta[^>]*name="(theme-color|application-name|apple-mobile-web-app-title|msapplication-TileColor|msapplication-TileImage)"/ { next }
    /<\/head>/ {
        while ((getline line < brand) > 0) print line
        close(brand)
        inserted++
    }
    { print }
    END { if (icons || inserted != 1) exit 1 }
' "$HEADER" > "$TMP" || { echo "site-icons: unexpected header structure" >&2; exit 1; }
grep -q IDEAERP-SITE-ICONS "$TMP"
if grep -Eq 'STRT_SHORTCUT_ICON|/static/(icons|manifest)|MoquiLogo100|zetaerp-icon' "$TMP"; then
    echo "site-icons: legacy icon references remain" >&2
    exit 1
fi
cat "$TMP" > "$HEADER"
echo "site-icons: patched shared HTML head"
