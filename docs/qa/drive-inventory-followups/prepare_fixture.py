from pathlib import Path
from datetime import datetime,timedelta,timezone
import xml.etree.ElementTree as E
repo=Path(__file__).resolve().parents[3]
out=repo/'tmp/inventory-runtime/FollowupsDemoData.xml'
out.parent.mkdir(parents=True,exist_ok=True)
root=E.parse(repo/'docs/qa/drive-inventory-ui/fixture.xml').getroot()
now=datetime.now(timezone(timedelta(hours=5,minutes=30)));day=now.date()
for row in root:
 if row.tag=='mantle.product.Product' and row.get('productId')=='DRIVE_UI_P01':row.set('enableSerialTracking','Y');row.set('productName','QA <b> "quoted" & குண்டு உளுந்து')
 if row.tag=='mantle.product.asset.Asset' and row.get('assetId','').startswith('DRIVE_UI_ASSET'):
  n=int(row.get('assetId')[-2:]);offset={1:20,2:-5,3:45,4:75,5:120,6:0}.get(n,20)
  row.set('expiryDate',str(day+timedelta(days=offset)));row.set('batchNumber',f'FOLLOWUP-BATCH-{n:02}')
  if n in [1,3]:row.set('acquireOrderId','FOLLOWUP_PO')
  if n==1:row.set('quantityOnHandTotal','59.734567');row.set('availableToPromiseTotal','59.734567')
  row.set('receivedDate',str(day-timedelta(days=n*7))+' 10:00:00')
def add(tag,**attrs):return E.SubElement(root,tag,attrs)
# Insert dependencies before assets; the data loader may defer references until the full transaction commits.
extra=[E.Element('mantle.party.Party',partyId='FOLLOWUP_SUP',partyTypeEnumId='PtyOrganization'),E.Element('mantle.party.Organization',partyId='FOLLOWUP_SUP',organizationName='QA Supplier & Sons'),E.Element('mantle.order.OrderHeader',orderId='FOLLOWUP_PO',orderName='Synthetic purchase fixture'),E.Element('mantle.order.OrderPart',orderId='FOLLOWUP_PO',orderPartSeqId='01',customerPartyId='CITEST_ORG_A',vendorPartyId='FOLLOWUP_SUP')]
for row in reversed(extra):root.insert(0,row)
add('mantle.product.category.ProductCategory',productCategoryId='FOLLOWUP_CAT',categoryName='QA Followup Group',ownerPartyId='CITEST_ORG_A',productCategoryTypeEnumId='PctCatalog')
for i in [1,2]:add('mantle.product.category.ProductCategoryMember',productCategoryId='FOLLOWUP_CAT',productId=f'DRIVE_UI_P{i:02}',fromDate='2026-01-01 00:00:00')
for i in range(1,13):
 fields=dict(serialNumberId=f'FOLLOWUP_SN{i:02}',productId='DRIVE_UI_P01',serialNumber=f'FOLLOWUP-S{i:03}',facilityId='DRIVE_UI_A',statusId='SnInStock',receivedDate=str(day-timedelta(days=i)),notes='Synthetic UI regression')
 if i%2:fields['batchNumber']=f'FOLLOWUP-BATCH-{i:02}'
 add('zenith.erp.inventory.ProductSerialNumber',**fields)
E.indent(root);E.ElementTree(root).write(out,encoding='utf-8',xml_declaration=True)
print('Prepared synthetic follow-up stock, categories, supplier, and 12 serials')
