#!/bin/sh
# Use the application-owned icons even on installations with old theme rows/PWA header edits.
# All HTML shells share Header.html.ftl; browsers also request the root favicon.
# Validate both outputs before replacing either file if upstream anchors change.
set -eu
BASE="${1:-/opt/moqui/runtime/base-component/webroot/screen/includes}"
BRAND="${2:-/opt/moqui/runtime/component/zenith-erp-app/template/branding/SiteIcons.html.ftl}"
HEADER="$BASE/Header.html.ftl"
ROOT="$BASE/../webroot.xml"
[ -f "$HEADER" ] && [ -f "$BRAND" ] && [ -f "$ROOT" ] || { echo "site-icons: header, root or brand fragment missing" >&2; exit 1; }
TMP=$(mktemp)
ROOT_TMP=$(mktemp)
trap 'rm -f "$TMP" "$ROOT_TMP"' EXIT HUP INT TERM
awk -v brand="$BRAND" '
    /<#-- IDEAERP-SITE-ICONS-END/ { next }
    /<#-- IDEAERP-SITE-ICONS:/ { previousBrand = 1; next }
    previousBrand { if (/<\/#if>/) previousBrand = 0; next }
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
    END { if (icons || previousBrand || inserted != 1) exit 1 }
' "$HEADER" > "$TMP" || { echo "site-icons: unexpected header structure" >&2; exit 1; }
grep -q IDEAERP-SITE-ICONS "$TMP"
if grep -Eq 'STRT_SHORTCUT_ICON|/static/(icons|manifest)|MoquiLogo100|zetaerp-icon' "$TMP"; then
    echo "site-icons: legacy icon references remain" >&2
    exit 1
fi
awk '
    /<!-- Force custom favicon,/ { next }
    /<!-- IDEAERP-ROOT-FAVICON:/ { next }
    /<transition[[:space:]][^>]*name="favicon[.]ico"/ {
        favicon = 1
        replaced++
        print "    <!-- IDEAERP-ROOT-FAVICON: independent of stored theme rows. -->"
        print "    <transition name=\"favicon.ico\" read-only=\"true\" begin-transaction=\"false\">"
        print "        <actions><script>ec.web.sendResourceResponse(\"component://zenith-erp-app/screen/zenithstatic/img/ideaerp-favicon-v3.ico\", true)</script></actions>"
        print "        <default-response type=\"none\"/>"
        print "    </transition>"
        if (/<\/transition>/) favicon = 0
        next
    }
    favicon { if (/<\/transition>/) favicon = 0; next }
    { print }
    END { if (favicon || replaced != 1) exit 1 }
' "$ROOT" > "$ROOT_TMP" || { echo "site-icons: unexpected root favicon transition" >&2; exit 1; }
if ! cmp -s "$TMP" "$HEADER"; then cat "$TMP" > "$HEADER"; fi
if ! cmp -s "$ROOT_TMP" "$ROOT"; then cat "$ROOT_TMP" > "$ROOT"; fi
echo "site-icons: current shared HTML head and root favicon"
