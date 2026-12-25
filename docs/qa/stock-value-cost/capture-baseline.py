"""Capture only valuation source files from an exact local master revision, never data."""
import re
import subprocess
import sys
from pathlib import Path

root = Path.cwd().resolve()
out = (root / 'tmp/stock-value-baseline').resolve()
if not out.is_relative_to(root / 'tmp') or not (root / '.git').exists():
    raise SystemExit('Run from the owned Zenith worktree')
sha = subprocess.check_output(['git', 'rev-parse', sys.argv[1] if len(sys.argv) > 1 else 'origin/master'], text=True).strip()
assert re.fullmatch('[0-9a-f]{40}', sha)
paths = [
    'component/zenith-erp-inventory/screen/zenith/inventory/Inventory/InventoryDashboard.xml',
    'component/zenith-erp-inventory/screen/zenith/inventory/Inventory/StockLevels.xml',
    'component/zenith-erp-inventory/screen/zenith/inventory/EditFacility.xml',
    'component/zenith-erp-inventory/screen/zenith/inventory/EditProduct.xml',
    'component/zenith-erp-inventory/service/zenith/inventory/InventoryReportServices.xml',
    'component/zenith-erp-inventory/service/zenith/inventory/InventoryServices.xml',
    'component/zenith-erp-inventory/service/zenith/inventory/InventoryAlertServices.xml',
    'component/zenith-erp-pos/screen/zenith/pos/Pos/Stock/StockList.xml',
    'component/zenith-erp-base/service/zenith/base/AiServices.xml',
]
for name in paths:
    target = out / name
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_bytes(subprocess.check_output(['git', 'show', f'{sha}:{name}']))
(out / 'BASELINE_COMMIT').write_text(sha + '\n', encoding='utf-8')
print('Captured valuation source from ' + sha)
