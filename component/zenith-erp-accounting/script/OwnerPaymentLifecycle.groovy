// Only payments created by this workspace have a metadata row. Legacy payments are untouched.
def record = ec.entity.find('zenith.erp.accounting.OwnerMoneyRecord').condition('paymentId',entityValue.paymentId).one()
if (!record || !(record.entryType in ['RECEIVE','PAY'])) return
if (ownerLifecycleBefore) {
    def original = ec.entity.find('mantle.account.payment.Payment').condition('paymentId',entityValue.paymentId).one()
    if (original && ['amount','amountUomId','fromPartyId','toPartyId','effectiveDate','finAccountId','finAccountTransId','paymentTypeEnumId','paymentInstrumentEnumId','paymentMethodId'].any { entityValue[it] != original[it] })
        throw new IllegalArgumentException('A recorded money entry cannot be edited. Void it through the payment workflow and record the corrected entry.')
    return
}
def original = ec.entity.find('mantle.account.financial.FinancialAccountTrans').condition('finAccountTransId',record.finAccountTransId).one()
if (!original) throw new IllegalArgumentException('The recorded cashbook entry is missing. Ask your accountant to reconcile this payment.')
def account = ec.entity.find('mantle.account.financial.FinancialAccount').condition('finAccountId',original.finAccountId)
    .condition('organizationPartyId',record.organizationPartyId).condition('ownerPartyId',record.organizationPartyId).forUpdate(true).one()
if (!account || account.organizationPartyId != record.organizationPartyId || account.ownerPartyId != record.organizationPartyId) throw new IllegalArgumentException('The cashbook account does not belong to the payment business.')
def movements = ec.entity.find('mantle.account.financial.FinancialAccountTrans').condition('finAccountId',account.finAccountId)
    .condition('paymentId',entityValue.paymentId).orderBy('entryDate,finAccountTransId').list()
def total = movements.sum { it.amount ?: 0G } ?: 0G
def expected = entityValue.statusId in ['PmntDelivered','PmntConfirmed'] ? (record.entryType == 'RECEIVE' ? entityValue.amount : -entityValue.amount) : 0G
if (total == expected) return
// The native Payment lifecycle reverses GL and applications. Mirror only the cashbook here.
def difference = expected - total
def latest = movements.findAll { it.reversedByTransId == null }.last()
def change = ec.entity.makeValue('mantle.account.financial.FinancialAccountTrans').setAll([
    finAccountTransId:ec.entity.sequencedIdPrimary('mantle.account.financial.FinancialAccountTrans',null,null),
    finAccountId:account.finAccountId,finAccountTransTypeEnumId:difference > 0 ? 'FattDeposit' : 'FattWithdraw',
    amount:difference,paymentId:entityValue.paymentId,transactionDate:original.transactionDate,entryDate:ec.user.nowTimestamp,
    performedByUserId:ec.user.userId,comments:'Payment status changed: ' + entityValue.statusId,
    reverseOfTransId:latest?.finAccountTransId]).create()
if (latest && !latest.reversedByTransId) latest.set('reversedByTransId',change.finAccountTransId).update()
ec.service.sync().name('mantle.account.FinancialAccountServices.calculate#FinancialAccountTotals').parameter('finAccountId',account.finAccountId).call()
