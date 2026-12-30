# Sales dashboard: figures for the period before

Under Total sales, Invoices and Open quotations the dashboard prints the same figure for the
period just before the selected one, for example `Yesterday ₹5,000`. It used to print a percentage.
A percentage read as an alarm every morning (`100% down` before the first bill of the day), so the
page now shows the earlier amount and leaves the comparison to the reader.

## Rules

- The earlier period has the same number of calendar days and ends where the selected one starts.
  Today is compared with yesterday, seven selected days with the seven days before them.
- Labels: `Yesterday` when today is selected, `Day before` for any other single day,
  `Previous N days` for a range.
- The earlier figures use the same organization, shop, currency, invoice type and status filters as
  the figures above them. Quotations keep the mixed-vendor exclusion.
- All time has no earlier period, so nothing is printed.
- Customers is a count for all time and is labelled that way.
- Day boundaries follow the user's time zone, including daylight-saving changes.

## Running the check

From the repository root, with the libraries of an existing Moqui distribution:

```sh
java -cp '<moqui>/WEB-INF/lib/*' groovy.ui.GroovyMain \
  docs/qa/sales-dashboard-percent/check-percentages.groovy
```

An optional first argument is the path to `SalesDashboard.xml`. The check runs the screen's own
summary and comparison scripts on synthetic query results. It starts no server and makes no database
or network calls, so it does not prove the SQL or the rendering. `docs/qa/sales-runtime/` covers
those on a disposable runtime.
