# PR 637 acceptance repair

The second attempt of [run 51806948388](https://github.com/amalnathkp13-boop/zenith-erp/actions/runs/51806948388) passed 3,578 checks before the POS Sessions phone layout failed. A long terminal option forced the filters form past the viewport after it moved into the list toolbar.

Commit 3220420c already supplied the scoped flex minimum/maximum width fix. This follow-up preserves that commit and adds an explicit long-option regression to the existing POS acceptance runner. The check covers both surfaces at 1366, 800, 390 and 320 pixels.

Local verification passed all 16 combinations in installed Chrome and Playwright WebKit, using a disposable synthetic CI organization and the exact candidate CSS bundle. The browser-only session CSV/print test and repository guards also passed. Screenshots in `session-filter-evidence` are the WebKit phone captures; its JSON records both engines. The browser fixture adds only an in-memory option and never changes catalog codes, transactions or terminal records.

This focused local run does not replace the full GitHub acceptance workflow or certify real devices.
