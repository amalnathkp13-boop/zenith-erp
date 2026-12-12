# TAX-G1-001: GSTR-1 period selection

Opening a saved filing (`?filingId=`) preselects that filing's Return Period and FY instead of the current month. A failed Generate keeps the attempted period selected, a successful Generate confirms the draft period, and a `returnPeriod` URL parameter preselects the period.

The Tax browser suite (`ui.cjs`) generates two periods independently on both `/apps` and `/qapps`, checks each selected period and FY, opens each saved filing and verifies its downloaded snapshot is unchanged by generating the other period. `assert.sql` requires two distinct saved filing IDs and rejects unexpected periods. Existing issued-only and foreign-access tests remain intact.
