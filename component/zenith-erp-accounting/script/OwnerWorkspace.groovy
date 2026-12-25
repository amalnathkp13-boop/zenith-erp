import groovy.json.JsonSlurper
import groovy.json.JsonOutput
import java.security.MessageDigest
import java.time.LocalDate
import java.sql.Timestamp

def call = { String name, Map fields = [:] -> ec.service.sync().name(name).parameters(fields).call() }
def find = { String name -> ec.entity.find(name) }
def require = { boolean valid, String message -> if (!valid) throw new IllegalArgumentException(message) }
def text = { value, int max -> (value ?: '').toString().trim().take(max) }
def money = { value ->
    BigDecimal amount
    try { amount = new BigDecimal(value.toString()) } catch (Exception ignored) { throw new IllegalArgumentException('Enter a valid amount.') }
    require(amount.scale() <= 2 && amount.abs() <= 9999999999.99G, 'Use an amount with no more than two decimal places.')
    amount.setScale(2)
}
def parse = { String value ->
    require(value != null && value.length() <= 60000, 'Too much information. Reopen the form and try again.')
    def parsed
    try { parsed = new JsonSlurper().parseText(value) } catch (Exception ignored) { throw new IllegalArgumentException('Reopen the form and try again.') }
    require(parsed instanceof Map, 'Invalid form information.')
    parsed
}
try {
    def scope = call('zenith.sales.SalesAccessServices.get#AuthorizedActiveOrganization')
    if (ec.message.hasError()) return
    String orgId = scope.activeOrgId
    require(orgId != null, 'Select your business before opening Accounting.')
    require(find('mantle.party.Organization').condition('partyId',orgId).one() != null, 'Select an existing business before opening Accounting.')
    def nav = call('zenith.base.SecurityServices.get#ModuleNavigation')
    require(nav.moduleIds == null || nav.moduleIds.contains('accounting'), 'Your role does not include Accounting.')
    def tenant = find('zenith.erp.saas.SaasTenant').condition('organizationPartyId', orgId).condition('statusId', 'SaasTenantActive').disableAuthz().list()
    if (tenant) {
        def plan = find('zenith.erp.saas.SaasPlanModule').condition('planId', tenant[0].planId).disableAuthz().list()*.moduleId
        require(plan.contains('all') || plan.contains('accounting'), 'Accounting is not included in your plan.')
    }
    boolean canWrite = call('zenith.base.SecurityServices.check#ModuleWriteAccess', [moduleId:'accounting']).canWrite == true
    def settings = find('zenith.erp.base.CompanySettings').condition('organizationPartyId',orgId).list()
    String currency = settings.find { it.settingKey == 'CURRENCY_UOM_ID' }?.settingValue ?: 'INR'
    def dateText = { value -> value ? new java.util.Date(value.time).toInstant().atZone(ec.user.timeZone.toZoneId()).toLocalDate().toString() : null }
    def partyName = { value -> value?.organizationName ?: [value?.firstName,value?.lastName].findAll { it }.join(' ') ?: value?.partyId }
    def accountTypes = ['IdeaOwnerCash','IdeaOwnerBank','BankAccount']
    def ownAccount = { id, boolean lock ->
        def account = find('mantle.account.financial.FinancialAccount').condition('finAccountId',id).condition('organizationPartyId',orgId).forUpdate(lock).one()
        // Moqui one() trims conditions beside a full PK, so verify ownership on the returned record too.
        require(account != null && account.organizationPartyId == orgId && account.ownerPartyId == orgId && account.finAccountTypeId in accountTypes &&
            account.currencyUomId == currency && (account.fromDate == null || account.fromDate <= ec.user.nowTimestamp) && (account.thruDate == null || account.thruDate > ec.user.nowTimestamp), 'Choose an active cash or bank account for this business and currency.')
        account
    }
    def dueAmount = { inv -> ((inv.unpaidTotal != null ? inv.unpaidTotal : (inv.invoiceTotal ?: 0) - (inv.appliedPaymentsTotal ?: 0)) as BigDecimal).max(0G) }
    def invoiceStatuses = ['InvoiceFinalized','InvoiceSent','InvoiceAcked','InvoiceApproved','InvoiceReceived','InvoicePmtRecvd','InvoicePmtSent']

    if (ownerOperation == 'write') {
        require(canWrite, 'Your role can view Accounting but cannot record money.')
        def p = parse(payloadJson)
        String kind = text(p.kind,20)
        require(kind in ['RECEIVE','PAY','EXPENSE','ACCOUNT','TRANSFER'], 'Choose an accounting action.')
        String request = text(p.requestId,80)
        require(request ==~ /[a-zA-Z0-9-]{16,80}/, 'Reopen the form before saving.')
        // One lock order for all money writes: business, sorted accounts, sorted invoices.
        find('mantle.party.Organization').condition('partyId',orgId).forUpdate(true).one()
        String hash = MessageDigest.getInstance('SHA-256').digest(JsonOutput.toJson(p).getBytes('UTF-8')).encodeHex().toString()
        def prior = find('zenith.erp.accounting.OwnerMoneyRecord').condition('organizationPartyId',orgId).condition('requestId',request).one()
        if (prior) {
            require(prior.requestHash == hash, 'This saved request has different details. Reopen the form.')
            result = [saved:true, recordId:prior.recordId, paymentId:prior.paymentId, repeated:true]
            return
        }
        def amount = money(p.amount ?: '0')
        String description = text(p.description,250)
        String category = text(p.category,40)
        String method = text(p.method,10)
        LocalDate date
        try { date = LocalDate.parse(p.date.toString()) } catch (Exception ignored) { throw new IllegalArgumentException('Choose a valid date.') }
        require(!date.isAfter(LocalDate.now(ec.user.timeZone.toZoneId())), 'Use today or an earlier date for money already received or paid.')
        Timestamp effective = Timestamp.from(date.atStartOfDay(ec.user.timeZone.toZoneId()).toInstant())
        def meta = [organizationPartyId:orgId,requestId:request,requestHash:hash,entryType:kind,
            description:description,category:category,method:method,createdByUserId:ec.user.userId]
        if (kind == 'ACCOUNT') {
            require(amount >= 0, 'Opening balance cannot be negative.')
            String name = text(p.name,80)
            require(name.length() >= 2 && p.accountType in ['CASH','BANK'], 'Enter an account name and choose Cash or Bank.')
            def account = call('mantle.account.FinancialAccountServices.create#FinancialAccount',[
                finAccountName:name, finAccountTypeId:p.accountType == 'CASH' ? 'IdeaOwnerCash' : 'IdeaOwnerBank',
                organizationPartyId:orgId,ownerPartyId:orgId,currencyUomId:currency])
            if (ec.message.hasError()) return
            if (amount > 0) {
                def opening = call('mantle.account.FinancialAccountServices.deposit#FinancialAccount',[
                    finAccountId:account.finAccountId,amount:amount,transactionDate:effective,comments:'Opening balance entered by owner'])
                if (ec.message.hasError()) return
                meta.finAccountTransId = opening.finAccountTransId
            }
            meta.description = name
            meta.category = account.finAccountId
        } else {
            require(amount > 0, 'Enter an amount greater than zero.')
            def ids = [p.accountId,p.otherAccountId].findAll { it }.unique().sort()
            def accounts = ids.collectEntries { [(it):ownAccount(it,true)] }
            def account = accounts[p.accountId]
            require(account != null, 'Choose the cash or bank account.')
            if (kind == 'TRANSFER') {
                def other = accounts[p.otherAccountId]
                require(other != null && other.finAccountId != account.finAccountId, 'Choose two different accounts.')
                def transfer = call('mantle.account.FinancialAccountServices.transfer#FinancialAccount',[
                    fromFinAccountId:account.finAccountId,toFinAccountId:other.finAccountId,amount:amount,transactionDate:effective,comments:description])
                if (ec.message.hasError()) return
                require(transfer.withdrawFinAccountTransId != null, 'The transfer could not be recorded. Check the available balance.')
                meta.finAccountTransId = transfer.withdrawFinAccountTransId
                meta.otherFinAccountTransId = transfer.depositFinAccountTransId
            } else if (kind == 'EXPENSE') {
                require(category in ['Rent','Utilities','Wages','Transport','Supplies','Other'] && description, 'Choose an expense category and enter what you paid for.')
                def expense = call('mantle.account.FinancialAccountServices.withdraw#FinancialAccount',[
                    finAccountId:account.finAccountId,amount:amount,transactionDate:effective,comments:description])
                if (ec.message.hasError()) return
                require(expense.finAccountTransId != null, 'This account does not have enough available money.')
                meta.finAccountTransId = expense.finAccountTransId
            } else {
                require(method in ['CASH','UPI','BANK'], 'Choose Cash, UPI or Bank.')
                require((method == 'CASH') == (account.finAccountTypeId == 'IdeaOwnerCash'), 'Cash uses a cash account. UPI and bank payments use a bank account.')
                def party = find('mantle.party.PartyDetail').condition('partyId',p.partyId).condition('ownerPartyId',orgId).one()
                String role = kind == 'RECEIVE' ? 'Customer' : 'Supplier'
                def roles = find('mantle.party.PartyRole').condition('partyId',p.partyId).condition('roleTypeId','in',kind == 'RECEIVE' ? ['Customer','CustomerBillTo'] : ['Supplier','Vendor']).list()
                require(party != null && party.ownerPartyId == orgId && roles, 'Choose a ' + role.toLowerCase() + ' belonging to this business.')
                require(p.allocations instanceof List && p.allocations.size() <= 100, 'Select up to 100 bills.')
                require(p.allocations.every { it instanceof Map && it.invoiceId && money(it.amount) > 0 }, 'Enter a positive amount for each selected bill.')
                require(p.allocations*.invoiceId.unique().size() == p.allocations.size(), 'A bill can only be selected once.')
                def applied = p.allocations.sum { money(it.amount) } ?: 0G
                require(applied <= amount, 'Amounts assigned to bills cannot exceed the payment.')
                require(applied > 0 || p.advance == true, 'Select a bill or choose Record as advance.')
                require(applied == amount || p.advance == true, 'Choose Record as advance for the amount not assigned to bills.')
                def bills = [:]
                p.allocations.sort { it.invoiceId }.each { allocation ->
                    def bill = find('mantle.account.invoice.Invoice').condition('invoiceId',allocation.invoiceId).forUpdate(true).one()
                    require(bill != null && bill.invoiceTypeEnumId == (kind == 'RECEIVE' ? 'InvoiceSales' : 'InvoicePurchase') &&
                        bill.fromPartyId == (kind == 'RECEIVE' ? orgId : p.partyId) && bill.toPartyId == (kind == 'RECEIVE' ? p.partyId : orgId) &&
                        bill.statusId in invoiceStatuses && bill.currencyUomId == currency, 'A selected bill is unavailable for this party or business.')
                    def nativeTotal = call('mantle.account.InvoiceServices.get#InvoiceTotal',[invoiceId:bill.invoiceId])
                    if (ec.message.hasError()) return
                    // Historical sales flows may have written totals without applications. Never overwrite those receipts.
                    require((nativeTotal.appliedPaymentsTotal ?: 0G) == (bill.appliedPaymentsTotal ?: 0G) &&
                        (nativeTotal.unpaidTotal ?: 0G) == dueAmount(bill), 'Bill ' + bill.invoiceId + ' has earlier payments that need reconciliation before another payment can be applied.')
                    require(money(allocation.amount) <= dueAmount(bill), 'A bill balance changed. Reload its outstanding amount.')
                    if (bill.statusId == 'InvoiceReceived') call('mantle.account.PaymentServices.check#InvoiceStatusForPayment',[invoiceId:bill.invoiceId])
                    bills[bill.invoiceId] = bill
                }
                if (ec.message.hasError()) return
                def payment = call('mantle.account.PaymentServices.create#Payment',[
                    paymentTypeEnumId:'PtInvoicePayment',fromPartyId:kind == 'RECEIVE' ? p.partyId : orgId,
                    toPartyId:kind == 'RECEIVE' ? orgId : p.partyId,amount:amount,amountUomId:currency,
                    paymentInstrumentEnumId:method == 'CASH' ? 'PiCash' : 'PiWireTransfer',
                    effectiveDate:effective,paymentRefNum:text(p.reference,100),comments:description,statusId:'PmntDelivered'])
                if (ec.message.hasError()) return
                p.allocations.each { allocation ->
                    def appliedOut = call('mantle.account.PaymentServices.apply#InvoicePayment',[
                        paymentId:payment.paymentId,invoiceId:allocation.invoiceId,amount:money(allocation.amount)])
                    require(appliedOut.amountApplied == money(allocation.amount), 'The bill balance changed while saving. No money entry was recorded; reload and retry.')
                }
                if (ec.message.hasError()) return
                call('mantle.account.PaymentServices.update#PaymentTotals',[paymentId:payment.paymentId])
                if (ec.message.hasError()) return
                def signed = kind == 'RECEIVE' ? amount : -amount
                require(signed > 0 || (account.actualBalance ?: 0G) + (account.negativeBalanceLimit ?: 0G) >= amount, 'This account does not have enough available money.')
                // Payment's native lifecycle owns GL posting. This subledger row must not post the same receipt twice.
                def movement = ec.entity.makeValue('mantle.account.financial.FinancialAccountTrans').setAll([
                    finAccountTransId:ec.entity.sequencedIdPrimary('mantle.account.financial.FinancialAccountTrans',null,null),
                    finAccountId:account.finAccountId,finAccountTransTypeEnumId:signed > 0 ? 'FattDeposit' : 'FattWithdraw',
                    amount:signed,paymentId:payment.paymentId,transactionDate:effective,entryDate:ec.user.nowTimestamp,
                    performedByUserId:ec.user.userId,comments:description]).create()
                call('mantle.account.FinancialAccountServices.calculate#FinancialAccountTotals',[finAccountId:account.finAccountId])
                // OwnerPaymentLifecycle keeps this subledger aligned when the native payment is reversed.
                // Do not set Payment.finAccountTransId: its native reversal would post this cash movement twice.
                meta.paymentId = payment.paymentId
                meta.finAccountTransId = movement.finAccountTransId
                meta.counterPartyId = p.partyId
            }
        }
        if (ec.message.hasError()) return
        meta.recordId = ec.entity.sequencedIdPrimary('zenith.erp.accounting.OwnerMoneyRecord',null,null)
        ec.entity.makeValue('zenith.erp.accounting.OwnerMoneyRecord').setAll(meta).create()
        result = [saved:true,recordId:meta.recordId,paymentId:meta.paymentId,message:kind == 'RECEIVE' ? 'Customer payment received.' : kind == 'PAY' ? 'Supplier payment recorded.' : kind == 'EXPENSE' ? 'Expense recorded.' : kind == 'ACCOUNT' ? 'Account added.' : 'Transfer recorded.']
        return
    }

    def q = parse(queryJson ?: '{}')
    LocalDate today = LocalDate.now(ec.user.timeZone.toZoneId())
    LocalDate from = q.from ? LocalDate.parse(q.from.toString()) : today.withDayOfMonth(1)
    LocalDate to = q.to ? LocalDate.parse(q.to.toString()) : today
    require(!to.isBefore(from) && java.time.temporal.ChronoUnit.DAYS.between(from,to) <= 366, 'Choose a date range up to one year.')
    def start = Timestamp.from(from.atStartOfDay(ec.user.timeZone.toZoneId()).toInstant())
    def end = Timestamp.from(to.plusDays(1).atStartOfDay(ec.user.timeZone.toZoneId()).toInstant())
    def allAccounts = find('mantle.account.financial.FinancialAccount').condition('organizationPartyId',orgId).condition('ownerPartyId',orgId)
        .condition('finAccountTypeId','in',accountTypes).condition('currencyUomId',currency).conditionDate('fromDate','thruDate',ec.user.nowTimestamp).list()
    def accountMap = allAccounts.collectEntries { [(it.finAccountId):it] }
    def accountRows = allAccounts.collect { [id:it.finAccountId,name:it.finAccountName,type:it.finAccountTypeId == 'IdeaOwnerCash' ? 'CASH' : 'BANK',balance:it.actualBalance ?: 0G] }
    def parties = find('mantle.party.PartyDetailAndRole').condition('ownerPartyId',orgId).condition('roleTypeId','in',['Customer','CustomerBillTo','Supplier','Vendor']).list()
    def partyMap = parties.groupBy { it.partyId }.collectEntries { id, list -> [(id):[id:id,name:partyName(list[0]),roles:list*.roleTypeId.unique()]] }
    def invoices = []
    ['InvoiceSales','InvoicePurchase'].each { type ->
        invoices.addAll(find('mantle.account.invoice.Invoice').condition('invoiceTypeEnumId',type)
            .condition(type == 'InvoiceSales' ? 'fromPartyId' : 'toPartyId',orgId).condition('statusId','in',invoiceStatuses).condition('currencyUomId',currency).list())
    }
    def invoiceRows = invoices.findAll { dueAmount(it) > 0 && partyMap[it.invoiceTypeEnumId == 'InvoiceSales' ? it.toPartyId : it.fromPartyId] }.collect { inv ->
        String partyId = inv.invoiceTypeEnumId == 'InvoiceSales' ? inv.toPartyId : inv.fromPartyId
        [id:inv.invoiceId,number:inv.gstInvoiceNumber ?: inv.invoiceId,partyId:partyId,name:partyMap[partyId].name,
            direction:inv.invoiceTypeEnumId == 'InvoiceSales' ? 'RECEIVE' : 'PAY',due:dueAmount(inv),
            date:dateText(inv.invoiceDate),dueDate:dateText(inv.dueDate),overdue:inv.dueDate != null && dateText(inv.dueDate) < today.toString()]
    }.sort { a,b -> (a.dueDate ?: '9999') <=> (b.dueDate ?: '9999') ?: a.id <=> b.id }
    def movements = []
    allAccounts*.finAccountId.collate(500).each { ids -> movements.addAll(find('mantle.account.financial.FinancialAccountTrans')
        .condition('finAccountId','in',ids).condition('transactionDate','greater-equals',start).condition('transactionDate','less',end).orderBy('-transactionDate,-finAccountTransId').list()) }
    def records = find('zenith.erp.accounting.OwnerMoneyRecord').condition('organizationPartyId',orgId).list()
    def metaByTrans = records.findAll { it.finAccountTransId != null }.collectEntries { [(it.finAccountTransId):it] }
    def metaByOtherTrans = records.findAll { it.otherFinAccountTransId != null }.collectEntries { [(it.otherFinAccountTransId):it] }
    def metaByPayment = records.findAll { it.paymentId != null }.collectEntries { [(it.paymentId):it] }
    def payments = [:]
    metaByPayment.keySet().toList().collate(500).each { ids ->
        find('mantle.account.payment.Payment').condition('paymentId','in',ids).list().each { payments[it.paymentId] = it }
    }
    def rows = movements.collect { tx ->
        def meta = metaByTrans[tx.finAccountTransId] ?: metaByOtherTrans[tx.finAccountTransId] ?: metaByTrans[tx.reverseOfTransId] ?: metaByPayment[tx.paymentId]
        def payment = payments[tx.paymentId]
        boolean reversal = tx.reverseOfTransId != null && (!(payment?.statusId in ['PmntDelivered','PmntConfirmed']) || tx.reversedByTransId != null)
        [id:tx.finAccountTransId,paymentId:tx.paymentId,accountId:tx.finAccountId,account:accountMap[tx.finAccountId].finAccountName,
            date:dateText(tx.transactionDate),amount:tx.amount ?: 0G,kind:reversal ? 'REVERSAL' : meta?.entryType ?: 'MOVEMENT',
            reference:payment?.paymentRefNum ?: '',advance:tx.reversedByTransId == null && !reversal ? payment?.unappliedTotal ?: 0G : 0G,reversed:tx.reversedByTransId != null,
            partyId:meta?.counterPartyId,name:partyMap[meta?.counterPartyId]?.name ?: '',method:meta?.method ?: '',
            category:meta?.category ?: '',description:meta?.description ?: tx.comments ?: 'Account movement']
    }.sort { a,b -> b.date <=> a.date ?: b.id <=> a.id }
    def expenseRows = rows.findAll { it.kind == 'EXPENSE' && !it.reversed }
    def activity = rows.findAll { it.kind in ['RECEIVE','PAY','EXPENSE'] && !it.reversed }
    def groupedDues = { direction -> invoiceRows.findAll { it.direction == direction }.groupBy { it.partyId }.collect { id,list ->
        [id:id,name:partyMap[id].name,total:list.sum { it.due },overdue:list.findAll { it.overdue }.sum { it.due } ?: 0G,bills:list.size()]
    }.sort { a,b -> b.total <=> a.total } }
    def incoming = activity.findAll { it.amount > 0 }.sum { it.amount } ?: 0G
    def outgoing = -(activity.findAll { it.amount < 0 }.sum { it.amount } ?: 0G)
    def periods = find('mantle.party.time.TimePeriod').condition('partyId',orgId).condition('timePeriodTypeId','in',['FiscalMonth','FiscalQuarter','FiscalYear']).orderBy('-thruDate').list()
    def period = periods.find { it.timePeriodId == q.period } ?: periods.find()
    def profit = null
    String ledgerNote = 'Financial statements use posted accounting records. Entries awaiting account setup are not included in posted profit.'
    if (q.view == 'reports' && period) {
        // The native statement requires its standard class hierarchy. Some installations use a custom chart only.
        def requiredClasses = ['REVENUE','COST_OF_SALES','INCOME','EXPENSE','NON_OP_EXPENSE','GEN_ADMIN_EXPENSE','SALES_EXPENSE']
        if (find('moqui.basic.Enumeration').condition('enumId','in',requiredClasses).count() != requiredClasses.size()) {
            ledgerNote = 'The ledger statement setup is incomplete. Your accountant can configure it; cashbook reports and dues remain available.'
        } else {
            def statement = call('mantle.ledger.LedgerReportServices.run#IncomeStatement',[organizationPartyId:orgId,timePeriodIdList:[period.timePeriodId]])
            if (ec.message.hasError()) return
            if (statement.currencyUomId == currency) profit = statement.netIncomeMap?.get('ALL')
            else ledgerNote = statement.currencyUomId ? 'Your ledger uses another currency. Ask your accountant to align the business and ledger currencies before viewing profit here.' : 'Your accountant needs to configure the ledger currency before posted profit is available.'
        }
    }
    workspace = [currency:currency,canWrite:canWrite,today:today.toString(),from:from.toString(),to:to.toString(),accounts:accountRows,parties:partyMap.values() as List,
        invoices:invoiceRows,customers:groupedDues('RECEIVE'),suppliers:groupedDues('PAY'),movements:rows,expenses:expenseRows,
        summary:[balance:accountRows.sum { it.balance } ?: 0G,received:incoming,paid:outgoing,net:incoming-outgoing,
            customerDues:invoiceRows.findAll { it.direction == 'RECEIVE' }.sum { it.due } ?: 0G,
            supplierDues:invoiceRows.findAll { it.direction == 'PAY' }.sum { it.due } ?: 0G,
            expenses:-(expenseRows.sum { it.amount } ?: 0G)],
        periods:periods.collect { [id:it.timePeriodId,name:it.periodName ?: it.timePeriodId] },period:period?.timePeriodId,postedProfit:profit,
        reportNote:'Cash movement is money received minus money paid. Posted profit uses your general ledger.',
        ledgerNote:ledgerNote]
} catch (IllegalArgumentException | java.time.DateTimeException error) {
    ec.message.addError(error.message ?: 'Check the form and try again.')
}
