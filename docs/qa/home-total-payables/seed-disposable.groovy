import org.moqui.Moqui
assert System.getProperty('home.payables.qa.disposable')=='true'
assert new File(System.getProperty('moqui.runtime'),System.getProperty('moqui.conf')).text.contains('payable-native/runtime/db/payable-preview')
def factory=Moqui.dynamicInit(org.moqui.impl.context.ExecutionContextFactoryImpl,null)
int code=0
try {
 def ec=factory.getExecutionContext();ec.artifactExecution.disableAuthz()
 if (!ec.entity.find('moqui.security.UserAccount').condition('userId','EX_JOHN_DOE').one()) ec.entity.makeDataLoader().dataTypes(['seed','seed-initial','demo'] as Set).load()
 assert ec.user.loginUser('john.doe',System.getenv('PAYABLE_QA_PASSWORD'))
 def began=ec.transaction.begin(600)
 def create={name,fields -> ec.entity.makeValue(name).setAll(fields).store()}
 ['A','B'].each { suffix ->
  create('mantle.party.Party',[partyId:'DASH_QA_'+suffix,partyTypeEnumId:'PtyOrganization'])
  create('mantle.party.Organization',[partyId:'DASH_QA_'+suffix,organizationName:suffix=='A'?'Sample Dashboard Company':'Other Dashboard Control'])
  create('mantle.party.PartyRole',[partyId:'DASH_QA_'+suffix,roleTypeId:'OrgInternal'])
 }
 create('mantle.party.PartyIdentification',[partyId:'DASH_QA_A',partyIdTypeEnumId:'PtidOrgCode',idValue:'DASHPREVIEW'])
 create('mantle.party.Party',[partyId:'DASH_QA_USER',partyTypeEnumId:'PtyPerson'])
 create('mantle.party.Person',[partyId:'DASH_QA_USER',firstName:'Dashboard',lastName:'Preview'])
 def demo=ec.entity.find('moqui.security.UserAccount').condition('userId','EX_JOHN_DOE').one()
 def user=create('moqui.security.UserAccount',[userId:'DASH_QA_USER',username:'dashboard.preview.qa',partyId:'DASH_QA_USER',timeZone:'Asia/Kolkata',userFullName:'Dashboard Preview',disabled:'N',requirePasswordChange:'N']+['currentPassword','passwordSalt','passwordHashType','passwordBase64'].collectEntries { [(it):demo.get(it)] })
 ['ZENITH_ADMIN','ZENITH_ALL'].each {create('moqui.security.UserGroupMember',[userId:user.userId,userGroupId:it,fromDate:java.sql.Timestamp.valueOf('2024-01-01 00:00:00')])}
 create('mantle.party.PartyRelationship',[partyRelationshipId:'DASH_QA_REL_A',fromPartyId:user.partyId,toPartyId:'DASH_QA_A',relationshipTypeEnumId:'PrtAgent',toRoleTypeId:'OrgInternal'])
 ['ACTIVE_ORGANIZATION':'DASH_QA_A','UI_THEME':'zenith','DEFAULT_DASHBOARD':'home'].each{k,v->create('moqui.security.UserPreference',[userId:user.userId,preferenceKey:k,preferenceValue:v])}
 ['CURRENCY_UOM_ID':'INR','COUNTRY_GEO_ID':'IND'].each{k,v->create('zenith.erp.base.CompanySettings',[organizationPartyId:'DASH_QA_A',settingKey:k,settingValue:v])}
 [['S1',1500G,['Supplier','Vendor'],'A'],['S2',2000G,['Vendor'],'A'],['CUSTOMER',8000G,['Customer'],'A'],['FOREIGN',9000G,['Supplier'],'B']].each { id,opening,roles,owner ->
  create('mantle.party.Party',[partyId:'DASH_QA_'+id,partyTypeEnumId:'PtyOrganization',ownerPartyId:'DASH_QA_'+owner,openingBalance:opening])
  create('mantle.party.Organization',[partyId:'DASH_QA_'+id,organizationName:'Sample '+id])
  roles.each {create('mantle.party.PartyRole',[partyId:'DASH_QA_'+id,roleTypeId:it])}
 }
 def today=ec.user.nowTimestamp.toInstant().atZone(java.time.ZoneId.of('Asia/Kolkata')).toLocalDate()
 def month=today.withDayOfMonth(1), old=month.minusDays(1)
 def stamp={day->java.sql.Timestamp.from(day.atTime(10,0).atZone(java.time.ZoneId.of('Asia/Kolkata')).toInstant())}
 def bill={id,status,total,paid,day,extra=[:] ->create('mantle.account.invoice.Invoice',[invoiceId:'DASH_QA_'+id,invoiceTypeEnumId:'InvoicePurchase',fromPartyId:'DASH_QA_S1',toPartyId:'DASH_QA_A',statusId:status,invoiceDate:stamp(day),currencyUomId:'INR',invoiceTotal:total,appliedPaymentsTotal:paid,unpaidTotal:0]+extra)}
 bill('P_TODAY','InvoiceReceived',1000G,250G,today,[roundOffAmount:0.50G])
 bill('P_PARTIAL','InvoicePmtSent',500G,100G,today)
 bill('P_MONTH','InvoiceReceived',600G,200G,month)
 bill('P_OLD','InvoiceApproved',300G,100G,old)
 bill('P_PAID','InvoicePmtSent',400G,400G,today)
 bill('P_DRAFT','InvoiceInProcess',9000G,0G,today)
 bill('P_CANCEL','InvoiceCancelled',9000G,0G,today)
 bill('P_WRITEOFF','InvoiceWriteOff',9000G,0G,today)
 bill('P_FOREIGN','InvoiceReceived',9000G,0G,today,[toPartyId:'DASH_QA_B',fromPartyId:'DASH_QA_FOREIGN'])
 def sale={id,total,paid,day-> create('mantle.account.invoice.Invoice',[invoiceId:'DASH_QA_'+id,invoiceTypeEnumId:'InvoiceSales',fromPartyId:'DASH_QA_A',toPartyId:'DASH_QA_CUSTOMER',statusId:'InvoiceFinalized',invoiceDate:stamp(day),currencyUomId:'INR',invoiceTotal:total,appliedPaymentsTotal:paid,unpaidTotal:total-paid])}
 sale('SALE',1000.25G,900G,today);sale('SALE_MONTH',100G,80G,month);sale('MIRROR',500G,300G,today)
 create('zenith.erp.pos.PosTransaction',[transactionId:'DASH_QA_POS',organizationPartyId:'DASH_QA_A',statusId:'PtCompleted',entryDate:stamp(today),completedDate:stamp(today),isCredit:'Y',transactionType:'Sale',payableAmount:500G,grandTotal:500G,paidAmount:300G,changeAmount:20G,linkedInvoiceId:'DASH_QA_MIRROR'])
 create('zenith.erp.pos.PosPayment',[paymentId:'DASH_QA_CASH',transactionId:'DASH_QA_POS',paymentMethod:'Cash',amount:200G])
 [['IN','CashIn',50G,today],['OUT','CashOut',10G,today],['MONTH','CashIn',100G,month]].each{id,type,amount,day->create('zenith.erp.pos.PosCashEntry',[cashEntryId:'DASH_QA_'+id,organizationPartyId:'DASH_QA_A',entryType:type,entryDate:stamp(day),amount:amount])}
 ec.transaction.commit(began)
 println('PAYABLE_PREVIEW_READY '+today)
}catch(Throwable failure){failure.printStackTrace();code=1}
finally{factory.workerPool.shutdown();factory.workerPool.awaitTermination(30,java.util.concurrent.TimeUnit.SECONDS);Moqui.destroyActiveExecutionContext();factory.destroy()}
System.exit(code)
