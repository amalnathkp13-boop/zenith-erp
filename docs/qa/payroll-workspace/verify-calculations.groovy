// Run with the Moqui Groovy runtime. Exercises the actual inline calculation, without a database.
import groovy.xml.XmlSlurper
def source = new File(args ? args[0] : 'component/zenith-erp-payroll/service/zenith/payroll/PayrollWorkspaceServices.xml')
def services = new XmlSlurper(false,false).parse(source)
services.service.each { new GroovyClassLoader().parseClass(it.actions.script.text()) }
def script = services.service.find { it.@noun == 'Rows' }.actions.script.text()
def model = [rules:[pf:12G,erp:12G,cap:15000G,pensionCap:15000G,eps:8.33G,admin:0.5G,edli:0.5G,
    esi:0.75G,eres:3.25G,esiCap:21000G,pfConfigured:true,esiConfigured:true],
    structures:[[id:'S1',basic:50G,da:5G,hra:40G,conv:800G,med:0G,active:true]],
    employees:[[id:'E1',code:'E1',name:'Synthetic employee',dept:'Operations',shop:'Sample branch',gross:20000G,
        structure:'S1',pf:true,esi:true,bank:true]],inputs:['2026-12':[:]],loans:[]]
def run = { type='Regular',days=26 ->
    def binding = new Binding([model:model,period:'2026-12',workingDays:days,runType:type,runShopId:null])
    new GroovyShell(binding).evaluate(script)
    [rows:binding.rows,issues:binding.issues]
}
def result = run()
def x = result.rows[0]
assert !result.issues
assert x.basic == 10000G && x.da == 1000G && x.hra == 4000G && x.special == 4200G
assert x.pf == 1320G && x.pension == 916.30G && x.erpf == 403.70G
assert x.esi == 150G && x.eresi == 650G && x.net == 18530G && x.cost == 22080G
assert x.gross == x.basic+x.da+x.hra+x.conv+x.med+x.special+x.bonus+x.arrears
assert x.cost == x.net + x.ded + x.erpf+x.pension+x.eresi+x.admin+x.edli
model.inputs['2026-12'].E1=[lop:2G,bonus:500G,arrears:100G,reimb:250G,tds:40G,pt:20G]
x=run().rows[0]
assert x.gross == 19061.54G && x.net == x.gross-x.ded+250G
model.loans=[[id:'A1',emp:'E1',date:'2026-12-01',amount:5000G,recovered:4750G,emi:1000G,status:'Active'],
    [id:'A2',emp:'E1',date:'2027-01-01',amount:5000G,recovered:0G,emi:1000G,status:'Active'],
    [id:'A3',emp:'E1',date:'2026-12-01',amount:5000G,recovered:0G,emi:1000G,status:'Pending']]
x=run().rows[0]
assert x.loan == 250G && x.loanRows.size()==1 && x.loanRows[0].recovered==4750G
model.inputs['2026-12'].E1.hold=true
model.employees[0].bank=false
assert !run().issues.any { it.title=='Bank details missing' }
model.inputs['2026-12'].E1.lop=27G
assert run().issues.any { it.title=='Invalid loss of pay' }
model.inputs['2026-12'].E1=[offbonus:2000G,offtds:100G,offpt:25G]
x=run('Off-cycle bonus').rows[0]
assert x.gross==2000G && x.net==1860G && x.esi==15G && x.loan==0 && x.pf==0 && x.basic==0
model.employees[0].gross=22000G
assert run().issues.any { it.title=='Review ESI eligibility' }
model.rules.pfConfigured=false
assert run().issues.any { it.title=='PF settings missing' }
model.employees[0].joined='2027-01-01'
assert !run().rows
try { run('Regular',32); assert false } catch (IllegalArgumentException expected) { }
println 'PASS: scripts compile; component sums, LOP, contribution splits, ceilings, capped/future/pending advances, held bank validation, off-cycle withholding, future joiners and working-day validation.'

// The same HR agreement remains a daily rate; working days and LOP determine fixed pay.
model.employees[0].remove('joined')
model.employees[0].salaryType='daily'; model.employees[0].gross=500G
model.employees[0].pf=false; model.employees[0].esi=false; model.employees[0].bank=true
model.inputs['2026-12'].E1=[lop:2G]
assert run().rows[0].gross==12000G
assert run('Regular',22).rows[0].gross==10000G
println 'PASS HR daily agreement uses payable working days without changing its salary basis'
model.employees[0].joined='2026-12-15'
model.inputs['2026-12']=[:]
assert run().issues.any { it.title=='Review partial-month attendance' }
model.inputs['2026-12'].E1=[lop:12G]
assert !run().issues.any { it.title=='Review partial-month attendance' }
assert run().rows[0].gross==7000G
println 'PASS partial-month attendance requires explicit reviewed inputs rather than an invented calendar'
