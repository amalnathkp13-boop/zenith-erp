"""Install synthetic local fixtures, deriving credentials from Moqui's public demo account."""
from pathlib import Path
import copy
import shutil
import sys
import xml.etree.ElementTree as ET

repo = Path(__file__).resolve().parents[3]
runtime = Path(sys.argv[1]).resolve()
assert runtime.is_relative_to((repo / "tmp").resolve()), "Only a local tmp runtime is supported"
conf = runtime / "runtime/conf/MoquiDevConf.xml"
assert "pos-layout-local" in conf.read_text(encoding="utf-8"), "Wrong runtime identity"
fixture = runtime / "runtime/component/pos-layout-fixtures"
(fixture / "data").mkdir(parents=True, exist_ok=True)
(fixture / "component.xml").write_text('<component name="pos-layout-fixtures" version="1.0"><depends-on name="zenith-erp-pos"/></component>', encoding="utf-8")
source = repo / "docs/infra/ci/seed"
shutil.copy2(source / "isolation.xml", fixture / "data/01IsolationDemoData.xml")
shutil.copy2(source / "billing.xml", fixture / "data/02BillingDemoData.xml")
demo = ET.parse(runtime / "runtime/base-component/webroot/data/WebrootSecurityDemoData.xml").getroot()
owner = next(n for n in demo.iter() if n.tag.endswith("UserAccount") and n.get("userId") == "EX_JOHN_DOE")
out = ET.Element("entity-facade-xml", type="demo")
for node in ET.parse(source / "isolation.xml").getroot():
    if not any("CITEST_U_A" in value for value in node.attrib.values()):
        continue
    row = copy.deepcopy(node)
    for key, value in list(row.attrib.items()):
        row.set(key, value.replace("CITEST_U_A", "PBL_CASHIER"))
    if row.get("partyRelationshipId"):
        row.set("partyRelationshipId", "PBL_CASHIER_REL")
    if row.tag.endswith("UserAccount"):
        row.set("username", "pbl.cashier")
        for key in ("currentPassword", "passwordSalt", "passwordHashType", "passwordBase64"):
            if owner.get(key) is not None:
                row.set(key, owner.get(key))
        assert row.get("currentPassword"), "Public demo credential missing"
    if row.tag.endswith("UserGroupMember"):
        row.set("userGroupId", "ZENITH_CASHIER")
    out.append(row)
ET.indent(out)
ET.ElementTree(out).write(fixture / "data/03CashierDemoData.xml", encoding="utf-8", xml_declaration=True)
print("Prepared isolated owner/cashier fixtures without changing production components")
