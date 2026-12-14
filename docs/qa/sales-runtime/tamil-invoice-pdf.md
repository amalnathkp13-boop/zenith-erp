# Tamil invoice PDF rendering (issue #513)

## Cause and change

Canonical `/fop/apps/zenith/sales/InvoicePrint` and `/fop/qapps/...` PDFs used Helvetica
without a Tamil font. Stored Tamil text survived in the database and browser but became
missing-glyph placeholders in the PDF.

The Sales component now registers a native FOP subclass that adds one embedded, subsetted
Noto Sans Tamil font to the existing configuration. It retains the native resource resolver,
handler, page-count method and all other renderer settings. The font is copied unmodified
from the existing POS bundle with its SIL Open Font License; Sales does not depend on POS.

Invoice text is split into Tamil/non-Tamil runs. Tamil gets explicit script/font selection
and line spacing; surrounding English retains Helvetica and its existing bold/italic styles.
Each run is XML-escaped. No billing service, amount, sequence, status or persisted record is
changed. Other PDF templates continue to select their original fonts.

The compiled class and source live under `docs/infra/zenith-classes/`, like the existing Fmt
helper. Candidate CI and build-from-git overlays ship the matching classes with the component.
Deployers must overlay the class/font files and restart Moqui together; see that directory's
README. This work does not deploy to production.

## Evidence and verification

- Reproduced a failing canonical PDF regression before changing production code.
- Five focused checks passed: real PDFs from both interfaces, stable Tamil clusters in normal
  descriptions and bold customer fields, embedded font presence, literal angle-bracket text,
  correct fixture total and unchanged invoice/item database snapshots after printing.
- Visually inspected rasterized PDFs. The first font-only candidate had cramped mixed-script
  wrapping; the final script-run template aligns Tamil with English and keeps wrapped rows
  separate. Independent review also inspected the final rendered page.
- Native startup log confirms the configured FOP factory is the new subclass. Its original
  configuration, resource resolver and page-count API were compared with the installed source.
- Groovy compilation, XML/YAML/JS/shell syntax and the four repository guards passed.
- The full Sales suite and GitHub staging acceptance run on the final PR revision. Their
  completed results and disposable teardown proof are recorded in the PR/check artifacts.

Before (synthetic fixture only):

![Missing Tamil glyphs](evidence/tamil-invoice-before.png)

After (same synthetic fixture):

![Embedded Tamil, aligned and wrapped](evidence/tamil-invoice-fixed.png)

## Scope and remaining upstream limitation

All writes/tests use a fresh disposable Sales QA database on loopback; no live account,
customer data or issued invoice is modified. The prior localhost UI review is preserved.

FOP 2.11 has a separate ToUnicode limitation for some shaped syllables: copy/search/text
extraction can contain reordered or private-use characters even when the visible text is
correct. This fix repairs missing visible glyphs and wrapping, not the PDF engine's text-layer
mapping. See upstream [FOP-3345 discussion](https://lists.apache.org/thread/tbp99dz3w4gq6gj9hcqhddkwspm41npy?find_parent=true).
The test checks stable Tamil clusters and embedded fonts; complete visual shaping is checked
on the rendered page. No FOP dependency upgrade or unreviewed upstream patch is bundled.
