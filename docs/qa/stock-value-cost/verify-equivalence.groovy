import groovy.json.JsonOutput

assert System.getProperty('stock.value.qa.disposable')=='true'
def root=new File('tmp/stock-value-baseline').canonicalFile
def revision=new File(root,'BASELINE_COMMIT').text.trim()
assert revision==~ /[0-9a-f]{40}/
def baseline=new GroovyShell(new Binding([ec:ec,fixture:fixture,sourceRoot:root]))
    .evaluate(new File('docs/qa/stock-value-cost/calculators.groovy'))
int scenarios=0
boolean began=ec.transaction.begin()
assert began:'Equivalence proof requires its own disposable transaction'
try {
    for(def purchase in [null,0G,50G]) {
        for(def costs in [[null,null],[0G,null],[null,0G],[0G,0G],[0G,70G],[80G,0G],[null,70G],[80G,70G]]) {
            for(def mrp in [null,120G]) {
                ec.entity.find('mantle.product.Product').condition('productId','STV_QA_COST').useCache(false).one()
                    .set('purchasePrice',purchase).update()
                ec.entity.find('mantle.product.asset.Asset').condition('assetId','STV_QA_COST_A').useCache(false).one()
                    .setAll([valuationRate:costs[0],acquireCost:costs[1],mrpAmount:mrp]).update()
                def old=baseline.totals(), revised=current.totals()
                old.each { surface,value ->
                    check((value as BigDecimal).compareTo(revised[surface] as BigDecimal)==0,
                        "default-off equals captured master: ${surface}, purchase=${purchase}, costs=${costs}, lotMrp=${mrp}")
                }
                scenarios++
            }
        }
    }
    // Preserve the historical per-lot Aging rounding until the company opts in.
    ['STV_QA_FRACTION_A','STV_QA_FRACTION_B'].each { id ->
        ec.entity.find('mantle.product.asset.Asset').condition('assetId',id).useCache(false).one().set('valuationRate',1.01G).update()
    }
    check(baseline.aging().getVariable('totalValue')==current.aging().getVariable('totalValue'),
        'default-off preserves master per-lot fractional Aging rounding')
} finally { ec.transaction.rollback(began,'Discard equivalence matrix',null) }
def proof=[baseline:revision,scenarios:scenarios,surfaces:9,defaultOffEquivalent:true,productionAccess:false]
new File('tmp/stock-value-equivalence.json').text=JsonOutput.prettyPrint(JsonOutput.toJson(proof))
println 'EQUIVALENCE '+JsonOutput.toJson(proof)
