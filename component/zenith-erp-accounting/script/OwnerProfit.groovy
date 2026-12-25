import org.moqui.entity.EntityCondition
import java.math.RoundingMode

// Private reader called only after OwnerWorkspace's membership, module and plan checks.
// No ledger provisioning, writes, posting jobs or historical invoice changes occur here.
def calculate = { String org, java.sql.Timestamp start, java.sql.Timestamp end, String currency, List cashExpenses ->
    def find = { String entity -> ec.entity.find(entity).useCache(false) }
    def num = { value -> value == null ? 0G : value as BigDecimal }
    def rounded = { value -> num(value).setScale(2,RoundingMode.HALF_UP) }
    def between = { query, String field -> query.condition(field,'greater-equals',start).condition(field,'less',end) }
    def cf=ec.entity.conditionFactory
    def result=[sales:0G,returns:0G,costOfGoods:0G,operatingExpenses:0G,stockLoss:0G,estimatedLines:0,
        missingCosts:[],saleCount:0,returnCount:0,creditNoteCount:0,source:'transactions',requiresLedgerSetup:false]
    def missing=new LinkedHashMap()
    def saleDate=cf.makeCondition([
        cf.makeCondition([cf.makeCondition('completedDate',EntityCondition.GREATER_THAN_EQUAL_TO,start),cf.makeCondition('completedDate',EntityCondition.LESS_THAN,end)],EntityCondition.AND),
        cf.makeCondition([cf.makeCondition('completedDate',EntityCondition.EQUALS,null),cf.makeCondition('entryDate',EntityCondition.GREATER_THAN_EQUAL_TO,start),cf.makeCondition('entryDate',EntityCondition.LESS_THAN,end)],EntityCondition.AND)
    ],EntityCondition.OR)
    def pos=find('zenith.erp.pos.PosTransaction').condition('organizationPartyId',org).condition('statusId','PtCompleted')
        .condition('transactionType','Sale').condition(saleDate).list()
    def returns=between(find('zenith.erp.accounting.OwnerProfitPosReturn').condition('organizationPartyId',org).condition('statusId','PrCompleted'),'returnDate').list()
    def txMap=pos.collectEntries { [(it.transactionId):it] }
    returns*.originalTransactionId.findAll { it != null }.unique().collate(500).each { ids ->
        find('zenith.erp.pos.PosTransaction').condition('organizationPartyId',org).condition('transactionId','in',ids).list().each { txMap[it.transactionId]=it }
    }
    def linesByTx=[:].withDefault { [] }
    txMap.keySet().toList().collate(500).each { ids -> find('zenith.erp.pos.PosTransactionItem').condition('transactionId','in',ids).list().each { linesByTx[it.transactionId].add(it) } }
    def returnLines=[:].withDefault { [] }
    returns*.returnId.collate(500).each { ids -> find('zenith.erp.pos.PosReturnItem').condition('returnId','in',ids).list().each { returnLines[it.returnId].add(it) } }
    def finalStates=['InvoiceFinalized','InvoiceSent','InvoiceAcked','InvoiceApproved','InvoicePmtRecvd','InvoicePmtSent']
    def invoices=between(find('mantle.account.invoice.Invoice').condition('fromPartyId',org).condition('currencyUomId',currency)
        .condition('invoiceTypeEnumId','in',['InvoiceSales','InvoiceCreditMemo','InvoiceSalesReturn','InvoiceSalesDebit'])
        .condition('statusId','in',finalStates),'invoiceDate').list()
    // All POS statuses are checked, so a stale linked invoice cannot revive a voided POS bill.
    def posInvoiceIds=new HashSet()
    invoices*.invoiceId.collate(500).each { ids -> find('zenith.erp.pos.PosTransaction').condition('organizationPartyId',org)
        .condition('linkedInvoiceId','in',ids).selectField('linkedInvoiceId').list().each { posInvoiceIds.add(it.linkedInvoiceId) } }
    invoices=invoices.findAll { !posInvoiceIds.contains(it.invoiceId) }
    def invoiceLines=[:].withDefault { [] }
    invoices*.invoiceId.collate(500).each { ids -> find('mantle.account.invoice.InvoiceItem').condition('invoiceId','in',ids).list().each { invoiceLines[it.invoiceId].add(it) } }
    def wastage=between(find('zenith.erp.pos.PosStockWastage').condition('organizationPartyId',org),'wastageDate').list()
    def ids=new LinkedHashSet()
    wastage.each { if (it.productId) ids.add(it.productId) }
    linesByTx.values().each { it.each { row -> if (row.productId) ids.add(row.productId) } }
    invoiceLines.values().each { it.each { row -> if (row.productId) ids.add(row.productId) } }
    returnLines.values().each { it.each { row -> if (row.productId) ids.add(row.productId) } }
    def products=[:],lots=[:].withDefault { [] }
    ids.toList().collate(500).each { batch ->
        find('mantle.product.Product').condition('ownerPartyId',org).condition('productId','in',batch).list().each { products[it.productId]=it }
        find('mantle.product.asset.Asset').condition('ownerPartyId',org).condition('assetTypeEnumId','AstTpInventory')
            .condition('productId','in',batch).list().each { lots[it.productId].add(it) }
    }
    def snapshots=[:].withDefault { [quantity:0G,knownQuantity:0G,amount:0G] }
    def addSnapshot={ String key, detail ->
        def row=snapshots[key]; def quantity=-num(detail.quantityOnHandDiff)
        row.quantity+=quantity
        if (detail.unitCost != null && num(detail.unitCost)>=0 && (!detail.acquireCostUomId || detail.acquireCostUomId==currency)) {
            row.knownQuantity+=quantity;row.amount+=quantity*num(detail.unitCost)
        }
    }
    def reasons=txMap.keySet().collectEntries { [('POS sale '+it):it] }
    reasons.keySet().toList().collate(500).each { batch ->
        find('zenith.erp.accounting.OwnerProfitStockDetail').condition('organizationPartyId',org).condition('description','in',batch)
            .condition('quantityOnHandDiff','less',0).list().each { d -> addSnapshot('POS:'+reasons[d.description]+':'+d.productId,d) }
    }
    invoices*.invoiceId.collate(500).each { batch ->
        find('zenith.erp.accounting.OwnerProfitStockDetail').condition('organizationPartyId',org).condition('invoiceId','in',batch)
            .condition('quantityOnHandDiff','less',0).list().each { d -> addSnapshot('INV:'+d.invoiceId+':'+d.invoiceItemSeqId+':'+d.productId,d) }
    }
    def fallback=[:]
    def unitCost={ String productId ->
        if (!productId) return null // legacy description-only goods cannot supply an inventory cost
        if (fallback.containsKey(productId)) return fallback[productId]
        def product=products[productId]; def cost=null
        if (product?.productTypeEnumId=='PtService') cost=0G
        else if (product) {
            def priced=lots[productId].findAll { a -> (!a.acquireCostUomId || a.acquireCostUomId==currency) && (num(a.valuationRate)>0 || num(a.acquireCost)>0) }
            def held=priced.findAll { num(it.quantityOnHandTotal)>0 }
            def basis=held ?: priced
            if (basis) {
                def weight=basis.sum { held ? num(it.quantityOnHandTotal) : 1G }
                cost=basis.sum { (num(it.valuationRate)>0 ? num(it.valuationRate) : num(it.acquireCost))*(held ? num(it.quantityOnHandTotal) : 1G) }/weight
            } else if (num(product.purchasePrice)>0) cost=num(product.purchasePrice)
        }
        fallback[productId]=cost;cost
    }
    def getCost={ String key, String productId, BigDecimal quantity, String name, String type ->
        if (quantity==0 || type=='ItemService' || products[productId]?.productTypeEnumId=='PtService') return 0G
        def snapshot=snapshots[key]
        if (snapshot.quantity==quantity && snapshot.knownQuantity==quantity) return snapshot.amount
        def rate=unitCost(productId)
        if (rate!=null) { result.estimatedLines++;return quantity*rate }
        def missingKey=productId ?: key
        missing[missingKey]=[productId:productId,name:name ?: 'Unpriced item']
        null
    }
    def posCosts=[:]
    def costForPosProduct={ String transactionId,String productId,String name ->
        def key=transactionId+':'+productId
        if (!posCosts.containsKey(key)) {
            def qty=linesByTx[transactionId].findAll { it.productId==productId }.sum { num(it.quantity) } ?: 0G
            def cost=getCost('POS:'+transactionId+':'+productId,productId,qty,name,'ItemProduct')
            posCosts[key]=[quantity:qty,cost:cost]
        }
        posCosts[key]
    }
    pos.each { sale ->
        def lines=linesByTx[sale.transactionId]
        result.sales+=lines.sum { it.taxableAmount != null ? num(it.taxableAmount) : num(it.lineTotal)-num(it.totalTaxAmount) } ?: 0G
        result.sales+=num(sale.additionalFee)+num(sale.roundOff)
        lines.groupBy { it.productId }.each { productId, group ->
            def cost=costForPosProduct(sale.transactionId,productId,group[0].productName)
            result.costOfGoods+=cost.cost ?: 0G
        }
        if (!lines) missing['bill:'+sale.transactionId]=[name:'Bill '+(sale.transactionNumber ?: sale.transactionId),productId:null]
        result.saleCount++
    }
    returns.each { ret ->
        def original=ret.originalTransactionId ? txMap[ret.originalTransactionId] : null
        if (ret.originalTransactionId && !original) return // never follow another company's original bill
        def lines=returnLines[ret.returnId]
        result.returns+=lines ? (lines.sum { num(it.lineTotal)-num(it.taxAmount) } ?: 0G) : num(ret.refundAmount)-num(ret.totalTaxAmount)
        lines.each { line ->
            // A damaged/defective return reverses revenue but retains the cost of unusable goods.
            if ((line.returnCondition ?: 'Good')!='Good') return
            def qty=num(line.quantity); def cost=null
            if (original) {
                def prior=costForPosProduct(original.transactionId,line.productId,line.productName)
                if (prior.cost!=null && prior.quantity>0) cost=prior.cost*qty/prior.quantity
            }
            if (cost==null) cost=getCost('RETURN:'+ret.returnId+':'+line.itemSeqId,line.productId,qty,line.productName,'ItemProduct')
            result.costOfGoods-=cost ?: 0G
        }
        result.returnCount++
    }
    invoices.each { invoice ->
        def lines=invoiceLines[invoice.invoiceId]
        boolean credit=invoice.creditDebitNoteType=='CREDIT' || invoice.invoiceTypeEnumId in ['InvoiceCreditMemo','InvoiceSalesReturn']
        boolean note=credit || invoice.creditDebitNoteType=='DEBIT'
        def net
        if (invoice.totalTaxableAmount != null) net=num(invoice.totalTaxableAmount)+num(invoice.roundOffAmount)
        else if (lines) net=(lines.findAll { !(it.itemTypeEnumId ?: '').contains('Tax') }.sum { line ->
            line.taxableAmount != null ? num(line.taxableAmount) :
                (line.quantity != null ? num(line.quantity) : 1G)*num(line.amount)-num(line.discountAmount)-
                    (line.isTaxInclusive=='Y' ? num(line.totalTaxAmount) : 0G)
        } ?: 0G)+num(invoice.roundOffAmount)
        else net=num(invoice.invoiceTotal)-num(invoice.totalTaxAmount) // native total already includes rounding
        if (credit) {result.returns+=net.abs();result.creditNoteCount++}
        else {result.sales+=net;result.saleCount++}
        // Price-only credit/debit notes adjust revenue; do not invent a stock return from their description.
        if (!note) lines.each { line ->
            if ((line.itemTypeEnumId ?: '').contains('Tax') || num(line.quantity)==0) return
            def cost=getCost('INV:'+invoice.invoiceId+':'+line.invoiceItemSeqId+':'+line.productId,line.productId,
                num(line.quantity).abs(),line.description,line.itemTypeEnumId)
            result.costOfGoods+=cost ?: 0G
        }
        if (!note && !lines) missing['invoice:'+invoice.invoiceId]=[productId:null,name:'Invoice '+(invoice.gstInvoiceNumber ?: invoice.invoiceId)]
    }
    result.operatingExpenses=cashExpenses.sum { -num(it.amount) } ?: 0G
    result.operatingExpenses+=between(find('zenith.erp.pos.PosExpense').condition('organizationPartyId',org),'expenseDate').list().sum { num(it.amount) } ?: 0G
    // Employee claims enter profit when approved; advances and reimbursements are not counted again.
    def claims=find('zenith.erp.expenses.ExpenseReport').condition('organizationPartyId',org).condition('currencyUomId',currency)
        .condition('statusId','in',['ExApproved','ExPartialApprove','ExPaid']).list()
    def claimMap=claims.collectEntries { [(it.reportId):it] }
    claims*.reportId.collate(500).each { batch ->
        between(find('zenith.erp.expenses.ExpenseItem').condition('reportId','in',batch),'expenseDate').list().each { line ->
            def claim=claimMap[line.reportId]
            def gross=line.totalAmount != null ? num(line.totalAmount) : num(line.amount)+num(line.gstAmount)
            def ratio=claim.approvedAmount != null && num(claim.totalAmount)>0 ? num(claim.approvedAmount)/num(claim.totalAmount) : 1G
            def approved=line.approvedAmount != null ? num(line.approvedAmount) : gross*ratio
            result.operatingExpenses+=line.gstEligibleForItc=='Y' && gross>0 ? approved*num(line.amount)/gross : approved
        }
    }
    wastage.each { row ->
        def loss=row.totalLoss != null ? num(row.totalLoss) : row.unitCost != null ? num(row.unitCost)*num(row.quantity) :
            getCost('LOSS:'+row.wastageId,row.productId,num(row.quantity),row.productName,'ItemProduct')
        result.stockLoss+=loss ?: 0G
    }
    result.netSales=rounded(result.sales-result.returns)
    result.costOfGoods=rounded(result.costOfGoods)
    result.grossProfit=rounded(result.netSales-result.costOfGoods)
    result.operatingExpenses=rounded(result.operatingExpenses)
    result.stockLoss=rounded(result.stockLoss)
    result.complete=missing.isEmpty()
    result.missingCosts=missing.values().toList().take(100)
    result.missingCostCount=missing.size()
    result.estimated=result.estimatedLines>0 || result.creditNoteCount>0
    result.netProfit=result.complete ? rounded(result.grossProfit-result.operatingExpenses-result.stockLoss) : null
    result
}
return [calculate:calculate]
