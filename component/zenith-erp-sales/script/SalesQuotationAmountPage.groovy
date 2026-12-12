// Amount filters use the same displayed totals as the register, before paging.
if (!registerAmountFilter) return
salesRows = salesRows.findAll { row ->
    def total = displayTotals.getOrDefault(row.orderId,row.grandTotal ?: 0)
    (registerTotalFrom == null || total >= registerTotalFrom) && (registerTotalTo == null || total <= registerTotalTo)
}
int pageSize = 20; int pageIndex = 0
try { pageSize = Math.max(1,Math.min(100,Integer.parseInt(ec.web.parameters.pageSize?.toString() ?: '20'))) } catch (Exception ignored) { }
try { pageIndex = Math.max(0,Integer.parseInt(ec.web.parameters.pageIndex?.toString() ?: '0')) } catch (Exception ignored) { }
quoteListCount = salesRows.size()
quoteListPageMaxIndex = quoteListCount ? ((quoteListCount - 1).intdiv(pageSize)) : 0
quoteListPageIndex = Math.min(pageIndex,quoteListPageMaxIndex)
int first = quoteListPageIndex * pageSize
salesRows = salesRows.subList(first,Math.min(first + pageSize,salesRows.size()))
quoteList = salesRows
