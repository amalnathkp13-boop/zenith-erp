# HR navigation typography and Dashboard action correction

HR's scoped rules in `subnav-manager.css` overrode the shared navigation font family, size and weights. At 1600px HR used 14px / 650 active / 550 inactive; POS used 13px / 800 active / 600 inactive. At 800px HR's size was 13px but its family and weights still differed. Inherited line height differed with the font size.

Remove these HR-only typography declarations, including the module-title and responsive size overrides. The existing shared `/apps` and `/qapps` tab rules now provide the font family, size, weights, line height and letter spacing. There are no copied pixel values or new global overrides. Existing HR layout, colors, padding, centering, routes, visibility permissions and Leave badge logic remain unchanged. Increment the stylesheet cache version in `ZenithApp.xml`.

## Verified on disposable localhost, 13 December 2026

- Compared HR/POS at equal CSS viewport sizes 1600×900 and 800×900, matching device-scale/zoom conditions (recorded devicePixelRatio approximately 1 in every pair), in both shells. All seven HR labels and the HR module title match POS typography for equivalent active/inactive states.
- Both shells now compute to 13px with active weight 800 and inactive weight 600. The full shared font stack includes Inter, platform fallbacks, Roboto, Helvetica and Arial. Line height remains shell-native: 18.5714px on `/apps`, 19.5px on `/qapps`.
- Clicked every HR tab at widths 1600, 800 and 640: 42 route/active-state checks passed. Verified all seven destinations, visible content, one active tab and no overlapping adjacent labels. The below-760px breakpoint retains horizontal scrolling.
- POS tab typography/padding/routes/active states matched the before samples. HR tab routes and padding matched before samples. HR dashboard headings, card labels and action-button font/padding samples matched before samples. The later Dashboard correction removes only its Add employee control and unused listener; card styling and data/auth services remain unchanged.
- Created one temporary pending leave using an existing synthetic fixture employee. The count-1 badge remained visible, 18×18px and inside its tab in both shells at 1600/800. Deleted only the captured leave ID and the workspace metadata row that this first save created; a read-only check of the original cloned database proved that row did not exist before. Confirmed zero test rows and the original zero-count UI after restarting the isolated runtime. Existing synthetic employees were preserved.
- XML parses, `git diff --check`, and all four repository lint guards pass. CI result is recorded in the PR.

Read-only comparison records are in `verification.json`. Local preview: `http://127.0.0.1:18162/qapps/zenith/Hr/Dashboard`. This runtime is isolated; production, pending POS bills and browser storage were not cleared. The user subsequently requested the Dashboard Add employee removal in this PR. Date and View reports remain; Employees retains Export and Add employee. The loading and remaining control-alignment work stays in the separately scheduled batch.

To repeat: open HR and POS in the same shell at identical zoom/viewport; compare computed `font-size`, `font-family`, `font-weight`, `line-height`, `letter-spacing` for active and inactive tabs. Click all seven HR tabs; repeat in the other shell and at the narrower widths.

Before (`/apps`):

![Before: HR-specific typography](before-apps.jpg)

After (`/apps`):

![After: shared typography](after-apps.jpg)

After (`/qapps`):

![After: Quasar shared typography](after-qapps.jpg)

## Dashboard correction verification

Both shells at 1600px and 800px show exactly Date and View reports in the Dashboard action group, with no reserved third element. View reports opens Reports. Employees retains Export, and its Add employee action opens the existing form; the form was cancelled without creating records. Latest screenshots above include this correction.
