// Only completed bills in the authorized company. Revenue and costs remain before returns.
itemList=[];totalRevenue=0G;totalCost=0G;totalProfit=0G;noCostCount=0;restricted=false
def day={v->def t=(v ?: '').toString().trim().take(10);t==~/\d{4}-\d{2}-\d{2}/ ? t:null}
fromDate=day(fromDate) ?: ec.l10n.format(ec.user.nowTimestamp,'yyyy-MM-dd')
thruDate=day(thruDate) ?: fromDate
def access=ec.service.sync().name('zenith.pos.PosAccessServices.assert#PosAccess').call()
def org=access?.organizationPartyId
ec.message.clearErrors()
if(!org)return
if(access.terminalRestricted){restricted=true;return}
def ds=ec.l10n.parseTimestamp(fromDate+' 00:00:00','yyyy-MM-dd HH:mm:ss')
def de=ec.l10n.parseTimestamp(thruDate+' 23:59:59.999','yyyy-MM-dd HH:mm:ss.SSS')
if(ds==null || de==null)return
def txnIds=ec.entity.find('zenith.erp.pos.PosTransaction').condition('organizationPartyId',org).condition('statusId','PtCompleted').condition('transactionType','Sale')
        .condition('entryDate','greater-equals',ds).condition('entryDate','less-equals',de).selectField('transactionId').list()*.transactionId
def byItem=new LinkedHashMap()
txnIds.collate(500).each { chunk ->
    def sales=ec.entity.find('zenith.erp.pos.PosTransactionItem').condition('transactionId','in',chunk).list()
    def movements=ec.entity.find('mantle.product.asset.AssetDetail').condition('description','in',chunk.collect{'POS sale '+it})
            .condition('quantityOnHandDiff','less',0G).list()
    def assetIds=movements*.assetId.findAll{it}.unique(), assets=[:]
    assetIds.collate(500).each { ids ->
        ec.entity.find('mantle.product.asset.Asset').condition('assetId','in',ids).condition('ownerPartyId',org).list().each { assets[it.assetId]=it }
    }
    def costs=[:]
    movements.each { movement ->
        def asset=assets[movement.assetId]
        if(!asset || asset.productId!=movement.productId)return
        def txn=movement.description.substring('POS sale '.length()), key=[txn,movement.productId]
        def c=costs[key] ?: (costs[key]=[quantity:0G,cost:0G,complete:true])
        def qty=-(movement.quantityOnHandDiff as BigDecimal)
        c.quantity+=qty
        if(movement.unitCost==null || movement.unitCost<0G)c.complete=false
        else c.cost+=qty*(movement.unitCost as BigDecimal)
    }
    sales.groupBy{[it.transactionId,it.productId]}.each { key, lines ->
        def first=lines[0], productKey=first.productId ?: 'name:'+(first.productName ?: '?')
        def r=byItem[productKey] ?: (byItem[productKey]=[productId:first.productId,productName:first.productName ?: first.productId ?: 'Unknown item',qty:0G,revenue:0G,cost:0G,complete:true])
        def qty=lines.sum{(it.quantity ?: 0G) as BigDecimal}
        r.qty+=qty
        r.revenue+=lines.sum{it.taxableAmount!=null ? it.taxableAmount : ((it.lineTotal ?: 0G)-(it.totalTaxAmount ?: 0G))}
        def cost=costs[key]
        if(!cost || !cost.complete || cost.quantity!=qty)r.complete=false
        else r.cost+=cost.cost
    }
}
byItem.values().each { r ->
    if(r.complete && r.qty>0G){
        r.unitCost=(r.cost/r.qty).setScale(4,java.math.RoundingMode.HALF_UP)
        r.cost=r.cost.setScale(2,java.math.RoundingMode.HALF_UP)
        r.profit=r.revenue-r.cost
        r.marginPct=r.revenue!=0G ? (r.profit*100G/r.revenue).setScale(1,java.math.RoundingMode.HALF_UP):null
        totalRevenue+=r.revenue;totalCost+=r.cost;totalProfit+=r.profit
    }else{r.unitCost=null;r.cost=null;r.profit=null;r.marginPct=null;noCostCount++}
}
itemList=byItem.values().sort{a,b->(b.profit!=null ? b.profit:-1e18G)<=>(a.profit!=null ? a.profit:-1e18G)}
