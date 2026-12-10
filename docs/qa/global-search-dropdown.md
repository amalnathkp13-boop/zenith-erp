# Global search dropdown state

The user clarified that “down arrow” means the keyboard ArrowDown key. There is
no separate clickable down-arrow control or `isOpen` variable in this component.
Both surfaces store the open state in the results element's `show` class.

Before the fix, ArrowDown in an empty focused search leaves the list closed.
After a search for `in`, Escape and refocusing the input, ArrowDown selects one
of twelve retained links while the list remains closed. This was reproduced on
the disposable localhost Quasar Invoices page: `open:false`, twelve links and
one selected link, with focus still on `zq-search-input`.

The arrow handlers now draw/open the current query before selecting a result.
An empty query opens the existing allowed module index only when an arrow is
pressed; clearing the field by typing still dismisses suggestions. Reopening
resets selection, ArrowUp starts at the last row, and Enter cannot navigate
retained hidden links. Bootstrap scrolls the active row into view.

The user then supplied a seven-second recording of Bing suggestions and
clarified that each ArrowDown press should visibly move selection down a row.
Quasar already applied `sel` to the correct row but its theme only styled
`:hover`. The selected row now reuses the existing hover colors, matching
Bootstrap's existing selection state. Layout, markup, search matching,
destinations and permission-filtered indexes remain unchanged. Both stylesheet
load paths and the Quasar script carry a cache revision. No POS test changes
from the closed PR #463 are included.

`global-search-dropdown.mjs` runs through the existing dashboard/account CI
driver: twenty cycles on each surface, alternating Dashboard and Invoices.
It checks visible keyboard highlighting, opening before search, reopening the filtered query through the
outside-click handler, one-step selection, wrapping, scrolling, Escape, stale
Enter, empty results, distinct-URL navigation and mouse selection.

## Local verification (2026-12-10)

Tested the candidate in the in-app browser against the isolated synthetic QA
runtime at `http://localhost:18093`, on Bootstrap Dashboard and Quasar Invoices.
Twenty cycles per surface passed: query `in`, two ArrowDown presses selected
index 1, ArrowUp moved back, Escape dismissed, and ArrowDown reopened the list.
Exactly one row remained selected. The selected Quasar row computed to the
existing hover background `rgb(234, 242, 255)`.

Twelve consecutive Down presses traversed all twelve Quasar results, wrapped,
and kept the active row inside the scroll viewport. ArrowUp from an unopened
empty field selected index 11 on both surfaces. An unmatched query produced
zero links; Enter after Escape kept the current URL. Searching `warehouse`
and pressing Enter opened Inventory/FindFacility on both surfaces.

All four repository lint guards, JavaScript syntax checks, XML parsing and
`git diff --check` passed. The new automated driver is wired into CI; a local
CI-driver run is not claimed. No business write paths were exercised or changed.

## Acceptance follow-up (#472)

Run 48482987943 passed dashboard/account (including the focused global-search
regression), guards and linked-issue. The full POS suite reached 3052 checks,
then the obsolete product-removal interaction waited for a POST while the
current HTML confirmation dialog had not been confirmed.

The product tests now open More actions and the actual delete dialog, assert
its history-preservation warning, then confirm and await the same POST. The
remaining barcode-conflict and pricing tests target the current editor fields,
external form-associated save button, collapsed pricing details and explicit
unsaved-changes message. All underlying data/safety assertions remain. The
offline-sync resilience test (including first-sync and replay assertions),
production code and workflow gates are unchanged by this follow-up.
