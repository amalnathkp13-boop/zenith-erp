import groovy.json.JsonOutput

// After the stock is saved: the vendor's bill, then the payment when it was paid on the spot.
// Each is its own transaction. If one fails, what is already saved stays, and the note says what is left to do.
// A step that lost a database lock conflict runs again. That is safe: every step can be repeated without doubling anything.
def attempt
attempt={ String name, Map args, int triesLeft=2 ->
    def result=null, errors=[]
    try { result=ec.service.sync().name(name).parameters(args).call() }
    catch(Exception e){ec.logger.warn('Direct purchase '+directPurchaseId+': '+name+' failed',e);errors.add('Please try again.')}
    errors.addAll(0,(ec.message.errors ?: [])+(ec.message.validationErrors ?: [])*.message);ec.message.clearErrors()
    if(errors.any{it?.contains('40P01')}){
        if(triesLeft)return attempt(name,args,triesLeft-1)
        errors=['Please try again.']
    }
    [result:result ?: [:],errors:errors]
}
def settled=[invoiceId:null,due:0G,paid:0G,notes:[]]
def bill=attempt('zenith.purchase.DirectPurchaseServices.create#DirectPurchaseBill',[directPurchaseId:directPurchaseId])
// Missing GST details never block the bill. The full amount is owed, without a GST split.
if(bill.errors && bill.result.gstBlocked)bill=attempt('zenith.purchase.DirectPurchaseServices.create#DirectPurchaseBill',[directPurchaseId:directPurchaseId,withoutGst:true])
if(bill.errors){settled.notes.add('The purchase bill is not saved yet: '+bill.errors.join(' ')+(paidNow=='Y' ? ' The payment is not saved either.' : ''));settled.failed=true;return settled}
settled.invoiceId=bill.result.invoiceId;settled.due=bill.result.due ?: 0G;settled.notes.addAll(bill.result.notes ?: [])
if(paidNow!='Y' || !settled.invoiceId || settled.due<=0G)return settled

def entry=ec.entity.find('zenith.erp.purchase.DirectPurchase').condition('directPurchaseId',directPurchaseId).useCache(false).one()
def account=paidFromAccountId ? ec.entity.find('mantle.account.financial.FinancialAccount').condition('finAccountId',paidFromAccountId).useCache(false).one() : null
if(!account || account.organizationPartyId!=entry.organizationPartyId){settled.notes.add('The payment is not saved. Choose one of your own accounts.');return settled}
def payment=attempt('zenith.purchase.DirectPurchaseServices.pay#DirectPurchaseBill',[organizationPartyId:entry.organizationPartyId,vendorPartyId:entry.vendorPartyId,payloadJson:JsonOutput.toJson([kind:'PAY',requestId:'pay-'+entry.requestId,
    amount:settled.due.toPlainString(),date:ec.l10n.format(ec.user.nowTimestamp,'yyyy-MM-dd'),method:account.finAccountTypeId=='IdeaOwnerCash' ? 'CASH' : 'BANK',
    accountId:account.finAccountId,partyId:entry.vendorPartyId,description:'Direct purchase '+directPurchaseId,
    allocations:[[invoiceId:settled.invoiceId,amount:settled.due.toPlainString()]]])])
if(payment.errors || !payment.result.result?.saved){settled.notes.add('The payment is not saved: '+(payment.errors ? payment.errors.join(' ') : 'please try again.')+' Record it in Accounting.');settled.failed=true;return settled}
// A repeated request pays nothing. It counts as paid only while the first payment still stands.
if(payment.result.result.repeated){
    def now=attempt('zenith.purchase.DirectPurchaseServices.create#DirectPurchaseBill',[directPurchaseId:directPurchaseId])
    if(now.errors || now.result.due>0G){settled.due=now.result.due ?: settled.due;settled.notes.add(now.errors ? 'The payment could not be checked. Look in Accounting before you pay again.' : 'The payment for this entry was cancelled. Record a new payment in Accounting.');settled.failed=true;return settled}
}
settled.paid=settled.due;settled.due=0G;settled.paidFrom=account.finAccountName
return settled
