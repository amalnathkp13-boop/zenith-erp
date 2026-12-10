/* Run against an authorized disposable preview with sample POS transactions.
 * POS_REGISTER_URL, POS_REGISTER_USER, POS_REGISTER_PASSWORD are required.
 * Set POS_REGISTER_CHROME when Chromium is supplied by the host.
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { chromium } = require('playwright');
const origin = process.env.POS_REGISTER_URL;
assert.ok(origin && process.env.POS_REGISTER_USER && process.env.POS_REGISTER_PASSWORD,
    'Set the disposable preview URL and sample login environment variables.');
const auth = Buffer.from(process.env.POS_REGISTER_USER + ':' + process.env.POS_REGISTER_PASSWORD).toString('base64');

(async () => {
    const browser = await chromium.launch({
        executablePath:process.env.POS_REGISTER_CHROME || undefined,headless:true
    });
    try {
        const context = await browser.newContext({viewport:{width:1536,height:950}});
        const anonymous = await context.request.get(origin + '/apps/zenith/pos/PosTransactions/snapshot',{maxRedirects:0});
        assert.notEqual(anonymous.headers()['content-type']?.split(';')[0],'application/json');
        await context.request.get(origin + '/apps/zenith/pos/PosTransactions',{headers:{Authorization:'Basic ' + auth}});
        const response = await context.request.get(origin + '/apps/zenith/pos/PosTransactions/snapshot');
        assert.equal(response.status(),200,await response.text());
        assert.match(response.headers()['cache-control'],/no-store/);
        const data = await response.json();
        const forged = await context.request.get(origin + '/apps/zenith/pos/PosTransactions/snapshot?organizationPartyId=__UNAUTHORIZED__');
        assert.deepEqual((await forged.json()).tx.map(row => row.id),data.tx.map(row => row.id));
        assert.ok(data.tx.length > 20,'Use sample transactions that exercise pagination.');
        assert.ok(data.gaps.length,'Use a sample sequence with a gap.');
        const totalRegister = data.reg.length + data.gaps.reduce((sum,gap) => sum + Number(BigInt(gap.last) - BigInt(gap.first) + 1n),0);
        for (const shell of ['apps','qapps']) {
            const page = await context.newPage();
            const errors = [];
            page.on('pageerror',error => errors.push(error.message));
            const base = origin + '/' + shell + '/zenith/pos/';
            await page.goto(base + 'PosTransactions');
            const root = page.locator('#idea-pos-register');
            await root.locator('#tbody tr').first().waitFor({state:'visible',timeout:30000});
            assert.match(await root.locator('#showing').innerText(),new RegExp('of ' + data.tx.length + ' transactions'));
            await root.getByRole('button',{name:'Next page',exact:true}).click();
            assert.equal(await root.locator('#pageNum').innerText(),'2');
            await root.getByRole('button',{name:'First page',exact:true}).click();
            const selected = data.tx.find(row => row.status === 'Credit') || data.tx[0];
            await root.getByRole('textbox',{name:'Search records',exact:true}).fill(selected.bill);
            assert.equal(await root.locator('#tbody tr').count(),1);
            const download = page.waitForEvent('download');
            await root.getByRole('button',{name:'Export CSV',exact:true}).click();
            const file = await (await download).path();
            const csv = fs.readFileSync(file,'utf8');
            assert.ok(csv.includes(selected.bill));
            assert.ok(csv.includes('\r\n') && csv.startsWith('\ufeff'),'CSV contains actual BOM and line breaks.');
            await root.locator('#tbody').getByRole('button',{name:selected.bill,exact:true}).click();
            const dialog = root.locator('dialog');
            await dialog.getByRole('button',{name:'View bill register entry',exact:true}).click();
            assert.match(await dialog.innerText(),/Bill number details/);
            await dialog.getByRole('button',{name:'View transaction',exact:true}).click();
            assert.equal(await dialog.getByRole('link',{name:'Open transaction'}).getAttribute('href'),
                '/' + shell + '/zenith/pos/EditTransaction?transactionId=' + encodeURIComponent(selected.id));
            await dialog.getByRole('button',{name:'Close',exact:true}).click();
            await root.getByRole('button',{name:'Saved Finds',exact:true}).click();
            const findName = 'Register QA ' + shell;
            await dialog.getByPlaceholder('e.g. Credit bills').fill(findName);
            await dialog.getByRole('button',{name:'Save current view',exact:true}).click();
            await dialog.getByRole('button',{name:'Close',exact:true}).click();
            await root.getByRole('button',{name:'Reset',exact:true}).click();
            await root.getByRole('button',{name:'Saved Finds',exact:true}).click();
            await dialog.locator('.savedrow').filter({hasText:findName}).getByRole('button',{name:'Apply',exact:true}).click();
            assert.equal(await root.locator('#search').inputValue(),selected.bill);
            await root.getByRole('button',{name:'Saved Finds',exact:true}).click();
            await dialog.locator('.savedrow').filter({hasText:findName}).getByRole('button',{name:'Remove',exact:true}).click();
            await dialog.getByRole('button',{name:'Close',exact:true}).click();
            await root.getByRole('button',{name:'Reset',exact:true}).click();
            await root.getByRole('button',{name:'Filters',exact:false}).first().click();
            await dialog.getByLabel('From date',{exact:true}).fill('2026-12-31');
            await dialog.getByLabel('To date',{exact:true}).fill('2026-01-01');
            await dialog.getByRole('button',{name:'Apply filters',exact:true}).click();
            assert.match(await dialog.innerText(),/valid date or amount range/);
            await dialog.getByRole('button',{name:'Clear parameters',exact:true}).click();
            await dialog.getByLabel('Status',{exact:true}).selectOption(selected.status);
            await dialog.getByRole('button',{name:'Apply filters',exact:true}).click();
            const matching = data.tx.filter(row => row.status === selected.status).length;
            assert.match(await root.locator('#showing').innerText(),new RegExp('of ' + matching + ' transactions'));
            await root.getByRole('button',{name:'Reset',exact:true}).click();
            await root.getByRole('button',{name:'Columns',exact:true}).click();
            await dialog.getByLabel('Customer',{exact:true}).uncheck();
            await dialog.getByRole('button',{name:'Apply',exact:true}).click();
            assert.equal(await root.locator('thead').getByRole('button',{name:/^Customer/}).count(),0);
            await root.getByRole('button',{name:'Bill Register',exact:true}).click();
            assert.match(await root.locator('#showing').innerText(),new RegExp('of ' + totalRegister + ' bill numbers'));
            await root.getByRole('button',{name:'Gaps only',exact:true}).click();
            await root.locator('#tbody').getByRole('button',{name:'View details',exact:true}).first().click();
            assert.equal(await dialog.getByRole('button',{name:'View transaction',exact:true}).isEnabled(),false);
            assert.match(await dialog.innerText(),/No transaction is recorded/);
            await page.keyboard.press('Escape');
            await root.getByRole('button',{name:'Show all numbers',exact:true}).click();
            await root.getByRole('button',{name:'Bill Number',exact:false}).first().click();
            await page.evaluate(() => window.dispatchEvent(new Event('beforeprint')));
            assert.equal(await root.locator('#tbody tr').count(),totalRegister);
            await page.emulateMedia({media:'print'});
            assert.equal(await root.getByRole('button',{name:'Export CSV',exact:true}).isVisible(),false);
            await page.emulateMedia({media:'screen'});
            await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
            await page.goto(base + 'BillNumberRegister');
            await page.locator('#idea-pos-register #stats').waitFor({state:'visible'});
            const nav = page.locator(shell === 'apps' ? '#z-subnav' : '#zq-subnav');
            assert.equal(await nav.getByRole('link',{name:'Bill Register',exact:true}).count(),0);
            for (const width of [800,430,320]) {
                await page.setViewportSize({width,height:900});
                assert.ok(await page.locator('#idea-pos-register').evaluate(element => element.scrollWidth <= element.clientWidth + 1),
                    shell + ' ' + width + 'px register layout');
            }
            assert.deepEqual(errors,[]);
            await page.close();
            console.log('PASS',shell,'filters, dates, columns, saved finds, CSV, paging, detail links, sequence audit, print, mobile');
        }
    } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
