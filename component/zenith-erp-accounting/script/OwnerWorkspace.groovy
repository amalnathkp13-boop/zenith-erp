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
        def plan = find('zenith.erp.saas.SaasPlanModule').condition('planId', tenant[0].planId).disableAuthz().list().collect { it.moduleId?.toLowerCase() }
        require(plan.contains('all') || plan.contains('accounting'), 'Accounting is not included in your plan.')
    }
    boolean roleCanWrite = call('zenith.base.SecurityServices.check#ModuleWriteAccess', [moduleId:'accounting']).canWrite == true
    def settings = find('zenith.erp.base.CompanySettings').useCache(false).condition('organizationPartyId',orgId).list()
    def cashbook = ec.resource.script('component://zenith-erp-accounting/script/GetCashbookPolicy.groovy',null,[cashbookOrganizationPartyId:orgId])
    boolean cashbookEnabled = cashbook.enabled
    boolean canWrite = roleCanWrite && cashbookEnabled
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
    // Supplier bills: the Purchase balance, which counts GST, round-off and posted returns. Settled bills stay settled.
    def supplierDue = [:]
    def loadSupplierDue = { list -> list.findAll { it.invoiceTypeEnumId == 'InvoicePurchase' && !(it.statusId == 'InvoicePmtSent' && it.unpaidTotal != null && it.unpaidTotal <= 0) }*.invoiceId.collate(500).each { ids ->
        supplierDue.putAll(call('zenith.purchase.LinkedReturnServices.get#Reconciliations',[invoiceIds:ids]).reconciliations.collectEntries { id, balance -> [(id):balance.netPayable] }) } }
    // Customer bills and their debit notes: the Sales balance, which counts GST and round-off.
    def customerDocuments = ['InvoiceSales','InvoiceSalesDebit']
    def openOnBill = { inv -> inv.statusId == 'InvoicePmtRecvd' ? 0.0 : (((inv.invoiceTotal ?: 0.0) + (inv.roundOffAmount ?: 0.0) - (inv.appliedPaymentsTotal ?: 0.0)) as BigDecimal).setScale(2, java.math.RoundingMode.HALF_UP).max(0.0) }
    def tillBills = { ids -> ids.collate(500).collectMany { find('zenith.erp.pos.PosTransaction').condition('organizationPartyId',orgId)
        .condition('linkedInvoiceId','in',it).selectField('linkedInvoiceId').list()*.linkedInvoiceId } as Set }
    def madeByChange = { note -> note.salesWorkspaceJson && new JsonSlurper().parseText(note.salesWorkspaceJson).change }
    // The bills behind these documents, as [invoiceId:is a till bill]. The Sales page locks a bill before its notes: keep that order.
    // POS settles its own bills, so a till bill is never locked or changed here and takes no part of a credit note.
    def lockBills = { documents ->
        def ids = documents.collect { it.invoiceTypeEnumId == 'InvoiceSalesDebit' ? it.originalInvoiceId : it.invoiceId }.findAll().unique().sort()
        def till = tillBills(ids)
        (ids - till).each { find('mantle.account.invoice.Invoice').condition('invoiceId',it).forUpdate(true).one() }
        ids.collectEntries { [(it):it in till] }
    }
    // What a credit note can settle: the bill first, then its debit notes.
    def billFamily = { billId, boolean till ->
        def issued = { field, types -> find('mantle.account.invoice.Invoice').condition('fromPartyId',orgId).condition(field,billId).condition('invoiceTypeEnumId','in',types)
            .condition('statusId','in',['InvoiceFinalized','InvoiceSent','InvoiceAcked','InvoiceApproved','InvoicePmtRecvd']).orderBy('invoiceDate,invoiceId').forUpdate(true).list() }
        def bills = (till ? [] : issued('invoiceId',['InvoiceSales'])) + issued('originalInvoiceId',['InvoiceSalesDebit'])
        def all = [invoiceId:'InvoiceSales',originalInvoiceId:'InvoiceSalesDebit'].collectMany { field, type -> find('mantle.account.invoice.Invoice').condition('fromPartyId',orgId).condition(field,billId).condition('invoiceTypeEnumId',type).list() }
        [bills:bills,credits:issued('originalInvoiceId',['InvoiceSalesReturn']),others:all.findAll { !(it.invoiceId in bills*.invoiceId) }]
    }
    def setApplied = { inv, BigDecimal applied ->
        inv.appliedPaymentsTotal = applied
        inv.unpaidTotal = (((inv.invoiceTotal ?: 0.0) + (inv.roundOffAmount ?: 0.0)) as BigDecimal).setScale(2, java.math.RoundingMode.HALF_UP) - applied
        if (inv.unpaidTotal <= 0) inv.statusId = 'InvoicePmtRecvd'
        else if (inv.statusId == 'InvoicePmtRecvd') inv.statusId = 'InvoiceFinalized'
        inv.update()
    }
    def useCredit = { bills, credits -> credits.each { note -> bills.each { bill ->
        def credit = openOnBill(note).min(openOnBill(bill))
        if (credit > 0) [bill,note].each { setApplied(it,(it.appliedPaymentsTotal ?: 0.0) + credit) }
    } } }
    // Old Sales flows may have stored a paid total without a payment behind it. Never overwrite such a total.
    def reconciled = { inv, open = openOnBill(inv) ->
        def total = call('mantle.account.InvoiceServices.get#InvoiceTotal',[invoiceId:inv.invoiceId])
        !ec.message.hasError() && (total.appliedPaymentsTotal ?: 0.0) == (inv.appliedPaymentsTotal ?: 0.0) && (total.unpaidTotal ?: 0.0) == open
    }
    // The same for a bill and its debit notes. One with nothing to pay has no paid total to compare.
    def familyReconciled = { bills -> bills.every { (it.invoiceTotal ?: 0.0) + (it.roundOffAmount ?: 0.0) <= 0 || reconciled(it) } }
    def needsReconciliation = { id -> 'Bill ' + id + ' has earlier payments that need reconciliation before another payment can be applied.' }
    def customerDue = [:]
    def loadCustomerDue = { list ->
        def documents = list.findAll { it.invoiceTypeEnumId in customerDocuments }
        documents.each { customerDue[it.invoiceId] = openOnBill(it) }
        // Sales settles a credit note made by hand only when it takes the next payment. Until then, take it off what is still asked.
        def byBill = documents.findAll { customerDue[it.invoiceId] > 0 }.groupBy { it.invoiceTypeEnumId == 'InvoiceSales' ? it.invoiceId : it.originalInvoiceId }
        byBill.keySet().findAll().toList().collate(500).each { ids -> find('mantle.account.invoice.Invoice').condition('fromPartyId',orgId).condition('originalInvoiceId','in',ids)
            .condition('invoiceTypeEnumId','InvoiceSalesReturn').condition('statusId','in',['InvoiceFinalized','InvoiceSent','InvoiceAcked','InvoiceApproved']).list()
            .findAll { !madeByChange(it) }.each { note ->
                def credit = openOnBill(note)
                byBill[note.originalInvoiceId].sort { a,b -> (a.invoiceTypeEnumId == 'InvoiceSales' ? 0 : 1) <=> (b.invoiceTypeEnumId == 'InvoiceSales' ? 0 : 1) ?: a.invoiceDate <=> b.invoiceDate ?: a.invoiceId <=> b.invoiceId }.each { def used = credit.min(customerDue[it.invoiceId]); customerDue[it.invoiceId] -= used; credit -= used }
            } }
    }
    def dueAmount = { inv -> (customerDue.containsKey(inv.invoiceId) ? customerDue[inv.invoiceId] : supplierDue.containsKey(inv.invoiceId) ? supplierDue[inv.invoiceId] :
        (inv.unpaidTotal != null ? inv.unpaidTotal : (inv.invoiceTotal ?: 0.0) - (inv.appliedPaymentsTotal ?: 0.0)) as BigDecimal).max(0.0) }
    def invoiceStatuses = ['InvoiceFinalized','InvoiceSent','InvoiceAcked','InvoiceApproved','InvoiceReceived','InvoicePmtRecvd','InvoicePmtSent']

    if (ownerOperation == 'write') {
        require(roleCanWrite, 'Your role can view Accounting but cannot record money.')
        require(cashbookEnabled, cashbook.reason)
        def p = parse(payloadJson)
        String kind = text(p.kind,20)
        require(kind in ['RECEIVE','PAY','EXPENSE','ACCOUNT','TRANSFER','REVERSE'], 'Choose an accounting action.')
        // The page sends the business it shows. An older tab may still show the other business of the same user.
        require(!p.organizationPartyId || p.organizationPartyId == orgId, 'You are now in another business. Reload this page and enter it again.')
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
        // Undo: the wrong entry stays, and an opposite entry with the same date takes its money back.
        def wrong = null, wrongEntries = []
        if (kind == 'REVERSE') {
            wrong = find('zenith.erp.accounting.OwnerMoneyRecord').condition('recordId',text(p.recordId,40)).one()
            require(wrong != null && wrong.organizationPartyId == orgId, 'This entry is not in your business.')
            wrongEntries = [wrong.finAccountTransId,wrong.otherFinAccountTransId].findAll().collect { find('mantle.account.financial.FinancialAccountTrans').condition('finAccountTransId',it).forUpdate(true).one() }
            require(wrongEntries && wrongEntries.every(), 'This entry has no money to take back.')
            def paid = wrong.paymentId ? find('mantle.account.payment.Payment').condition('paymentId',wrong.paymentId).forUpdate(true).one() : null
            if (paid ? !(paid.statusId in ['PmntDelivered','PmntConfirmed']) : wrongEntries.every { it.reversedByTransId }) {
                result = [saved:true,recordId:wrong.recordId,repeated:true,message:'This entry was already undone.']
                return
            }
        }
        def amount = money(p.amount ?: '0')
        String description = text(p.description,250)
        String category = text(p.category,40)
        String method = text(p.method,10)
        LocalDate date
        try { date = LocalDate.parse(wrong ? dateText(wrongEntries[0].transactionDate) : p.date.toString()) } catch (Exception ignored) { throw new IllegalArgumentException('Choose a valid date.') }
        require(!date.isAfter(LocalDate.now(ec.user.timeZone.toZoneId())), 'Use today or an earlier date for money already received or paid.')
        Timestamp effective = Timestamp.from(date.atStartOfDay(ec.user.timeZone.toZoneId()).toInstant())
        def fiscal = call('mantle.ledger.LedgerServices.get#OrganizationFiscalTimePeriods',[organizationPartyId:orgId,filterDate:effective])
        if (ec.message.hasError()) return
        require(!(fiscal.timePeriodList ?: []).any { it.isClosed == 'Y' }, 'This date is in a closed financial period. Choose an open date.')
        def meta = [organizationPartyId:orgId,requestId:request,requestHash:hash,entryType:kind,
            description:description,category:category,method:method,createdByUserId:ec.user.userId]
        // This workspace keeps openings, transfers and expenses in its cashbook.
        // Use native transaction entities and total calculation without the generic create-service
        // GL SECA, which would otherwise create unmapped/error-journal entries for these records.
        def cashbookMovement = { account, BigDecimal signed, String note, takesBack = null ->
            def before = (account.actualBalance ?: 0G) as BigDecimal
            require(takesBack || signed >= 0 || before + ((account.negativeBalanceLimit ?: 0G) as BigDecimal) >= -signed,
                'Not enough money in this account. Choose another account.')
            def movement = ec.entity.makeValue('mantle.account.financial.FinancialAccountTrans').setAll([
                finAccountTransId:ec.entity.sequencedIdPrimary('mantle.account.financial.FinancialAccountTrans',null,null),
                finAccountId:account.finAccountId,finAccountTransTypeEnumId:signed >= 0 ? 'FattDeposit' : 'FattWithdraw',
                reasonEnumId:signed >= 0 ? 'FatrReplenish' : 'FatrDisbursement',
                amount:signed,transactionDate:takesBack ? takesBack.transactionDate : effective,entryDate:ec.user.nowTimestamp,
                performedByUserId:ec.user.userId,comments:note,reverseOfTransId:takesBack?.finAccountTransId]).create()
            if (takesBack) takesBack.set('reversedByTransId',movement.finAccountTransId).update()
            def totals = call('mantle.account.FinancialAccountServices.calculate#FinancialAccountTotals',[finAccountId:account.finAccountId])
            if (ec.message.hasError()) return null
            require((totals.actualBalance ?: 0G) == before + signed,
                'This account balance needs reconciliation with its recorded movements. Nothing was saved.')
            movement
        }
        if (wrong) {
            def accounts = wrongEntries*.finAccountId.unique().sort().collectEntries { [(it):ownAccount(it,true)] }
            if (wrong.entryType == 'ACCOUNT') require(find('mantle.account.financial.FinancialAccountTrans').condition('finAccountId',wrong.category).useCache(false).count() == 1,
                'This account has other entries, so it cannot be removed.')
            def takenOff = wrong.entryType == 'RECEIVE' && wrong.paymentId ? find('mantle.account.payment.PaymentApplication').condition('paymentId',wrong.paymentId).list()
                .findAll { it.invoiceId != null }.groupBy { it.invoiceId }.collectEntries { id, list -> [(id):list.sum { it.amountApplied ?: 0.0 }] } : [:]
            def openedBills = lockBills(takenOff.keySet().sort().collect { find('mantle.account.invoice.Invoice').condition('invoiceId',it).one() })
            // What must stay on each bill: everything but this payment.
            def staysOn = takenOff.collectEntries { id, taken -> [(id):(find('mantle.account.invoice.Invoice').condition('invoiceId',id).forUpdate(true).one().appliedPaymentsTotal ?: 0.0) - taken] }
            // A native void opens the paid bills again and reverses the ledger. OwnerPaymentLifecycle then takes the money out of the cashbook.
            if (wrong.paymentId) call('mantle.account.PaymentServices.void#Payment',[paymentId:wrong.paymentId])
            else wrongEntries.each { if (!ec.message.hasError()) cashbookMovement(accounts[it.finAccountId],-it.amount,'Undone by ' + ec.user.username,it) }
            if (ec.message.hasError()) return
            // Beside an old paid total that no payment explains, the native total can lose a part of a credit note.
            staysOn.each { id, applied ->
                def bill = find('mantle.account.invoice.Invoice').condition('invoiceId',id).forUpdate(true).one()
                if ((bill.appliedPaymentsTotal ?: 0.0) != applied) setApplied(bill,applied)
            }
            openedBills.each { billId, till ->
                def family = billFamily(billId,till)
                def used = { documents -> documents.sum { it.appliedPaymentsTotal ?: 0.0 } ?: 0.0 }
                // No payment is left on this bill: a credit note made by hand is free again, as it was before the first one.
                // Not when a cancelled, written-off or till bill holds a part of it.
                if (used(family.credits.findAll { !madeByChange(it) }) > 0 && used(family.bills) == used(family.credits) && !used(family.others) && familyReconciled(family.bills))
                    (family.bills + family.credits).findAll { (it.appliedPaymentsTotal ?: 0.0) > 0 }.each { setApplied(it,0.0) }
                // A bill changed after it was paid has a credit note that it had no room for. It has room now: take it off,
                // as applyCredit in InvoiceWorkspace.groovy does when a Sales page payment is changed to Pay later.
                useCredit(family.bills,family.credits.findAll { madeByChange(it) })
            }
            if (wrong.entryType == 'ACCOUNT') ownAccount(wrong.category,true).set('thruDate',ec.user.nowTimestamp).update()
            result = [saved:true,recordId:wrong.recordId,paymentId:wrong.paymentId,message:wrong.entryType == 'ACCOUNT' ? 'Account removed.' : 'Entry undone.']
            return
        }
        if (kind == 'ACCOUNT') {
            require(amount >= 0, 'Opening balance cannot be negative.')
            String name = text(p.name,80)
            require(name.length() >= 2 && p.accountType in ['CASH','BANK'], 'Enter an account name and choose Cash or Bank.')
            // An older database may not have loaded the two types of OwnerAccountingTypes.xml yet.
            def type = p.accountType == 'CASH' ? [finAccountTypeId:'IdeaOwnerCash',description:'Business cash'] : [finAccountTypeId:'IdeaOwnerBank',description:'Business bank account']
            if (!find('mantle.account.financial.FinancialAccountType').condition('finAccountTypeId',type.finAccountTypeId).useCache(false).one())
                ec.entity.makeValue('mantle.account.financial.FinancialAccountType').setAll(type + [isRefundable:'N']).create()
            def account = call('mantle.account.FinancialAccountServices.create#FinancialAccount',[
                finAccountName:name, finAccountTypeId:type.finAccountTypeId,
                organizationPartyId:orgId,ownerPartyId:orgId,currencyUomId:currency])
            if (ec.message.hasError()) return
            if (amount > 0) {
                def opening = cashbookMovement(ownAccount(account.finAccountId,true),amount,'Opening balance entered by owner')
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
                def withdrawal = cashbookMovement(account,-amount,description)
                if (ec.message.hasError()) return
                def deposit = cashbookMovement(other,amount,description)
                if (ec.message.hasError()) return
                meta.finAccountTransId = withdrawal.finAccountTransId
                meta.otherFinAccountTransId = deposit.finAccountTransId
            } else if (kind == 'EXPENSE') {
                require(category in ['Rent','Utilities','Wages','Transport','Supplies','Other'] && description, 'Choose an expense category and enter what you paid for.')
                def expense = cashbookMovement(account,-amount,description)
                if (ec.message.hasError()) return
                require(expense.finAccountTransId != null, 'Not enough money in this account. Choose another account.')
                meta.finAccountTransId = expense.finAccountTransId
            } else {
                require(method in ['CASH','UPI','BANK'], 'Choose Cash, UPI or Bank.')
                require((method == 'CASH') == (account.finAccountTypeId == 'IdeaOwnerCash'), 'Cash uses a cash account. UPI and bank payments use a bank account.')
                def party = find('mantle.party.PartyDetail').condition('partyId',p.partyId).condition('ownerPartyId',orgId).one()
                String role = kind == 'RECEIVE' ? 'Customer' : 'Supplier'
                def roles = find('mantle.party.PartyRole').condition('partyId',p.partyId).condition('roleTypeId','in',kind == 'RECEIVE' ? ['Customer','CustomerBillTo'] : ['Supplier','Vendor']).list()
                // A chosen bill also proves it: each one is checked below against this party and this business.
                require(party != null && party.ownerPartyId == orgId && (roles || p.allocations), 'Choose a ' + role.toLowerCase() + ' belonging to this business.')
                require(p.allocations instanceof List && p.allocations.size() <= 100, 'Select up to 100 bills.')
                require(p.allocations.every { it instanceof Map && it.invoiceId && money(it.amount) > 0 }, 'Enter a positive amount for each selected bill.')
                require(p.allocations*.invoiceId.unique().size() == p.allocations.size(), 'A bill can only be selected once.')
                def applied = p.allocations.sum { money(it.amount) } ?: 0G
                require(applied <= amount, 'Amounts assigned to bills cannot exceed the payment.')
                require(applied > 0 || p.advance == true, 'Select a bill or choose Record as advance.')
                require(applied == amount || p.advance == true, 'Choose Record as advance for the amount not assigned to bills.')
                def bills = [:]
                def openedBills = kind == 'RECEIVE' && p.allocations ? lockBills(find('mantle.account.invoice.Invoice').condition('fromPartyId',orgId).condition('invoiceId','in',p.allocations*.invoiceId).list()) : [:]
                p.allocations.sort { it.invoiceId }.each { allocation ->
                    def bill = find('mantle.account.invoice.Invoice').condition('invoiceId',allocation.invoiceId).forUpdate(true).one()
                    require(bill != null && bill.invoiceTypeEnumId in (kind == 'RECEIVE' ? customerDocuments : ['InvoicePurchase']) &&
                        bill.fromPartyId == (kind == 'RECEIVE' ? orgId : p.partyId) && bill.toPartyId == (kind == 'RECEIVE' ? p.partyId : orgId) &&
                        bill.statusId in invoiceStatuses && bill.currencyUomId == currency, 'A selected bill is unavailable for this party or business.')
                    require(find('zenith.erp.pos.PosTransaction').condition('organizationPartyId',orgId).condition('linkedInvoiceId',bill.invoiceId).count() == 0, 'Collect POS credit bills in POS so their outstanding balances stay in sync.')
                    bills[bill.invoiceId] = bill
                }
                // Every chosen bill is locked now. A customer's credit notes count against all of that customer's bills.
                if (kind == 'PAY') loadSupplierDue(bills.values() as List)
                else if (bills) {
                    // The same list as the page: without till bills, which take no part of a credit note here.
                    def documents = find('mantle.account.invoice.Invoice').condition('fromPartyId',orgId).condition('toPartyId',p.partyId)
                        .condition('invoiceTypeEnumId','in',customerDocuments).condition('statusId','in',invoiceStatuses).orderBy('invoiceDate,invoiceId').useCache(false).list()
                    def till = tillBills(documents*.invoiceId)
                    loadCustomerDue(documents.findAll { !(it.invoiceId in till) })
                }
                if (ec.message.hasError()) return
                p.allocations.each { allocation ->
                    def bill = bills[allocation.invoiceId]
                    boolean matches = reconciled(bill,kind == 'RECEIVE' ? openOnBill(bill) : dueAmount(bill))
                    if (ec.message.hasError()) return
                    require(matches, needsReconciliation(bill.invoiceId))
                    require(money(allocation.amount) <= dueAmount(bill), 'A bill balance changed. Reload its outstanding amount.')
                    if (bill.statusId == 'InvoiceReceived') call('mantle.account.PaymentServices.check#InvoiceStatusForPayment',[invoiceId:bill.invoiceId])
                }
                if (ec.message.hasError()) return
                // The Sales page takes a credit note made by hand off the bill when it takes a payment. Do the same, or neither of them ever closes.
                openedBills.each { billId, till ->
                    def family = billFamily(billId,till), byHand = family.credits.findAll { !madeByChange(it) && openOnBill(it) > 0 }
                    // Check after the credit note is used: only then the native total shows an old paid total beside it. An error takes everything back.
                    if (byHand) { useCredit(family.bills,byHand); require(familyReconciled(family.bills), needsReconciliation(billId)) }
                }
                def ledgerPreference = call('mantle.ledger.LedgerServices.find#PartyAcctgPreference',[organizationPartyId:orgId]).partyAcctgPreference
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
                // create#Payment performs the native delivered transition. Verify its GL result;
                // native posting can return an unposted error-journal record without a service error.
                if (ledgerPreference) {
                    def journal = find('mantle.ledger.transaction.AcctgTrans').useCache(false)
                        .condition('organizationPartyId',orgId).condition('paymentId',payment.paymentId)
                        .condition('reverseOfAcctgTransId',null).condition('reversedByAcctgTransId',null).list()
                    def applications = find('mantle.account.payment.PaymentApplication').useCache(false).condition('paymentId',payment.paymentId).list()
                    applications*.paymentApplicationId.collate(500).each { applicationIds -> journal.addAll(find('mantle.ledger.transaction.AcctgTrans').useCache(false)
                        .condition('organizationPartyId',orgId).condition('paymentApplicationId','in',applicationIds)
                        .condition('reverseOfAcctgTransId',null).condition('reversedByAcctgTransId',null).list()) }
                    journal = journal.unique { it.acctgTransId }
                    require(journal && journal.every { it.isPosted == 'Y' && it.amountUomId == currency },
                        'The payment could not post to the general ledger. Ask your accountant to check its cash/bank and payment mappings. Nothing was saved.')
                    journal.each { tx ->
                        def entries = find('mantle.ledger.transaction.AcctgTransEntry').useCache(false).condition('acctgTransId',tx.acctgTransId).list()
                        def debit = entries.findAll { it.debitCreditFlag == 'D' }.sum { it.amount ?: 0G } ?: 0G
                        def credit = entries.findAll { it.debitCreditFlag == 'C' }.sum { it.amount ?: 0G } ?: 0G
                        require(entries.every { it.glAccountId != null } && debit > 0 && debit == credit,
                            'The payment ledger entries are incomplete or unbalanced. Nothing was saved.')
                    }
                }
                call('mantle.account.PaymentServices.update#PaymentTotals',[paymentId:payment.paymentId])
                if (ec.message.hasError()) return
                def signed = kind == 'RECEIVE' ? amount : -amount
                require(signed > 0 || (account.actualBalance ?: 0G) + (account.negativeBalanceLimit ?: 0G) >= amount, 'Not enough money in this account. Choose another account.')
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
    def allAccounts = find('mantle.account.financial.FinancialAccount').condition('organizationPartyId',orgId).condition('ownerPartyId',orgId)
        .condition('finAccountTypeId','in',accountTypes).condition('currencyUomId',currency).conditionDate('fromDate','thruDate',ec.user.nowTimestamp).list()
    // All time runs from the first sale, invoice, stock loss or account movement.
    if (q.all) q.from = ec.resource.script('component://zenith-erp-app/script/FirstRecordDate.groovy',null,[recordDates:[
        ['zenith.erp.pos.PosTransaction','entryDate',[organizationPartyId:orgId]],['zenith.erp.pos.PosTransaction','completedDate',[organizationPartyId:orgId]],
        ['mantle.account.invoice.Invoice','invoiceDate',[fromPartyId:orgId,invoiceTypeEnumId:'InvoiceSales']],
        ['zenith.erp.pos.PosStockWastage','wastageDate',[organizationPartyId:orgId]]] +
        allAccounts.collect { ['mantle.account.financial.FinancialAccountTrans','transactionDate',[finAccountId:it.finAccountId]] }])
    if (q.all) q.to = today.toString()
    LocalDate from = q.from ? LocalDate.parse(q.from.toString()) : today.withDayOfMonth(1)
    LocalDate to = q.to ? LocalDate.parse(q.to.toString()) : today
    require(!to.isBefore(from) && (q.all || java.time.temporal.ChronoUnit.DAYS.between(from,to) <= 366), 'Choose a date range up to one year.')
    def start = Timestamp.from(from.atStartOfDay(ec.user.timeZone.toZoneId()).toInstant())
    def end = Timestamp.from(to.plusDays(1).atStartOfDay(ec.user.timeZone.toZoneId()).toInstant())
    def accountMap = allAccounts.collectEntries { [(it.finAccountId):it] }
    def accountRows = allAccounts.collect { [id:it.finAccountId,name:it.finAccountName,type:it.finAccountTypeId == 'IdeaOwnerCash' ? 'CASH' : 'BANK'] +
        // Only the Cash, Bank & UPI page shows what each account holds, so only that page receives it.
        (q.view == 'accounts' ? [balance:it.actualBalance ?: 0G] : [:]) }
    def parties = find('mantle.party.PartyDetailAndRole').condition('ownerPartyId',orgId).condition('roleTypeId','in',['Customer','CustomerBillTo','Supplier','Vendor']).list()
    def partyMap = parties.groupBy { it.partyId }.collectEntries { id, list -> [(id):[id:id,name:partyName(list[0]),roles:list*.roleTypeId.unique()]] }
    def invoices = []
    [fromPartyId:customerDocuments,toPartyId:['InvoicePurchase']].each { side, types ->
        invoices.addAll(find('mantle.account.invoice.Invoice').condition('invoiceTypeEnumId','in',types)
            .condition(side,orgId).condition('statusId','in',invoiceStatuses).condition('currencyUomId',currency).list())
    }
    def linkedPosInvoices = tillBills(invoices*.invoiceId)
    invoices = invoices.findAll { !linkedPosInvoices.contains(it.invoiceId) }
    loadSupplierDue(invoices)
    loadCustomerDue(invoices)
    def posDues = find('zenith.erp.pos.PosTransaction').condition('organizationPartyId',orgId).condition('statusId','PtCompleted')
        .condition('isCredit','Y').list().findAll { it.customerPartyId && partyMap[it.customerPartyId] }.collect { tx ->
            def payable = (tx.payableAmount != null ? tx.payableAmount : tx.grandTotal ?: 0G) as BigDecimal
            def due = (payable - ((tx.paidAmount ?: 0G) as BigDecimal)).max(0G)
            [id:tx.transactionId,partyId:tx.customerPartyId,name:partyMap[tx.customerPartyId].name,direction:'RECEIVE',due:due,
                source:'POS',dueDate:tx.creditDueDate?.toLocalDate()?.toString(),
                overdue:tx.creditDueDate != null && tx.creditDueDate.toLocalDate().isBefore(today)]
        }.findAll { it.due > 0 }
    boolean mayApprove = ec.user.hasPermission('INVOICE_APPROVE')
    // An open bill keeps its customer or supplier here, even when that contact no longer has the role.
    def billParties = invoices.findAll { dueAmount(it) > 0 }.collect { it.invoiceTypeEnumId in customerDocuments ? [it.toPartyId,'Customer'] : [it.fromPartyId,'Supplier'] }.toSet()
    billParties.collect { it[0] }.findAll { !partyMap[it] }.unique().collate(500).each { ids -> find('mantle.party.PartyDetail').condition('partyId','in',ids)
        .condition('ownerPartyId',orgId).list().each { partyMap[it.partyId] = [id:it.partyId,name:partyName(it),roles:[]] } }
    billParties.each { id, role -> if (partyMap[id]) partyMap[id].roles = (partyMap[id].roles + role).unique() }
    def invoiceRows = invoices.findAll { dueAmount(it) > 0 && partyMap[it.invoiceTypeEnumId in customerDocuments ? it.toPartyId : it.fromPartyId] }.collect { inv ->
        boolean receivable = inv.invoiceTypeEnumId in customerDocuments
        String partyId = receivable ? inv.toPartyId : inv.fromPartyId
        [id:inv.invoiceId,number:inv.gstInvoiceNumber ?: inv.invoiceId,partyId:partyId,name:partyMap[partyId].name,
            direction:receivable ? 'RECEIVE' : 'PAY',due:dueAmount(inv),
            // Paying a received bill also approves it, which needs its own permission.
            needsApproval:inv.statusId == 'InvoiceReceived' && !mayApprove,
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
        // Merge Contacts moves the payment to the contact that is kept. The record itself never changes.
        def counterPartyId = payment == null ? meta?.counterPartyId : payment.fromPartyId == orgId ? payment.toPartyId : payment.fromPartyId
        boolean reversal = tx.reverseOfTransId != null && (!(payment?.statusId in ['PmntDelivered','PmntConfirmed']) || tx.reversedByTransId != null)
        [id:tx.finAccountTransId,paymentId:tx.paymentId,accountId:tx.finAccountId,account:accountMap[tx.finAccountId].finAccountName,
            date:dateText(tx.transactionDate),amount:tx.amount ?: 0G,kind:reversal ? 'REVERSAL' : meta?.entryType ?: 'MOVEMENT',
            reference:payment?.paymentRefNum ?: '',advance:tx.reversedByTransId == null && !reversal ? payment?.unappliedTotal ?: 0G : 0G,reversed:tx.reversedByTransId != null,
            // Only an entry made on these pages that still counts can be undone.
            recordId:meta && !reversal && tx.reversedByTransId == null && (tx.paymentId == null || payment?.statusId == 'PmntDelivered') ? meta.recordId : null,
            partyId:counterPartyId,name:partyMap[counterPartyId]?.name ?: '',method:meta?.method ?: '',
            category:meta?.category ?: '',description:meta?.description ?: tx.comments ?: 'Account movement']
    }.sort { a,b -> b.date <=> a.date ?: b.id <=> a.id }
    def expenseRows = rows.findAll { it.kind == 'EXPENSE' && !it.reversed }
    def activity = rows.findAll { it.kind in ['RECEIVE','PAY','EXPENSE'] && !it.reversed }
    def groupedDues = { direction -> (invoiceRows + posDues).findAll { it.direction == direction }.groupBy { it.partyId }.collect { id,list ->
        [id:id,name:partyMap[id].name,total:list.sum { it.due },nativeTotal:list.findAll { it.source != 'POS' }.sum { it.due } ?: 0G,posTotal:list.findAll { it.source == 'POS' }.sum { it.due } ?: 0G,overdue:list.findAll { it.overdue }.sum { it.due } ?: 0G,bills:list.size()]
    }.sort { a,b -> b.total <=> a.total } }
    def incoming = activity.findAll { it.amount > 0 }.sum { it.amount } ?: 0G
    def outgoing = -(activity.findAll { it.amount < 0 }.sum { it.amount } ?: 0G)
    def profit = q.view in ['overview','reports'] ? ec.resource.script('component://zenith-erp-accounting/script/OwnerProfit.groovy',null).calculate(orgId,start,end,currency,expenseRows) : null
    workspace = [organizationPartyId:orgId,currency:currency,canWrite:canWrite,cashbookEnabled:cashbookEnabled,cashbookNote:cashbook.reason,today:today.toString(),from:from.toString(),to:to.toString(),accounts:accountRows,parties:partyMap.values() as List,
        invoices:invoiceRows,customers:groupedDues('RECEIVE'),suppliers:groupedDues('PAY'),movements:rows,expenses:expenseRows,
        summary:(q.view in ['overview','accounts'] ? [balance:allAccounts.sum { it.actualBalance ?: 0G } ?: 0G] : [:]) + [received:incoming,paid:outgoing,net:incoming-outgoing,
            customerDues:(invoiceRows + posDues).findAll { it.direction == 'RECEIVE' }.sum { it.due } ?: 0G,
            supplierDues:invoiceRows.findAll { it.direction == 'PAY' }.sum { it.due } ?: 0G,
            expenses:-(expenseRows.sum { it.amount } ?: 0G)],
        profit:profit,reportNote:'Profit uses completed sales, recorded purchase costs, returns and recorded expenses. Money received or paid on account is not counted again.']
} catch (IllegalArgumentException | java.time.DateTimeException error) {
    ec.message.addError(error.message ?: 'Check the form and try again.')
}
