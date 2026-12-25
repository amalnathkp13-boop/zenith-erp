// Runs in the disposable loopback Sales runtime against synthetic data only.
const assert = require('node:assert/strict');
const cp = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
const base = 'http://127.0.0.1:18083';
const root = process.env.SALES_QA_NATIVE_ROOT;
const java = process.env.SALES_QA_JAVA;
const pass = process.env.SMOKE_PASS;
assert(root && java && pass);
const out = process.env.SALES_QA_OUT;
assert(out);
fs.mkdirSync(out, { recursive: true });
cp.execFileSync(path.join(path.dirname(java), 'javac.exe'), ['-d', out, path.join(__dirname, 'SalesDbProbe.java')]);
const classpath = [out, path.join(root, 'WEB-INF/lib/h2-2.4.240.jar')].join(path.delimiter);
function read(sql) {
    assert.match(sql, /^SELECT /);
    return JSON.parse(cp.execFileSync(java, ['-cp', classpath, 'SalesDbProbe'], {
        input: sql, encoding: 'utf8', env: { ...process.env, SALES_QA_DB_URL:'jdbc:h2:tcp://127.0.0.1:19095/mem:sales-qa-sop;IFEXISTS=TRUE' },
    }));
}
const authorization = user => 'Basic ' + Buffer.from(`${user}:${pass}`).toString('base64');
const fixturePath = '/apps/zenith/sales/SalesQaAcceptance';
(async () => {
    const browser = await chromium.launch({ channel: 'msedge' });
    const failures = [];
    function check(value, label) {
        if (!value) failures.push(label);
        console.log(value ? 'PASS' : 'FAIL', label);
    }
    try {
        if (!read("SELECT party_id FROM party WHERE party_id='SALES_QA_A'").length) {
            const admin = await browser.newContext();
            await admin.request.get(base+'/apps/zenith', { headers: { Authorization: authorization('john.doe') } });
            const page = await admin.newPage();
            await page.goto(base+'/apps/zenith/sales/CreateInvoice');
            const token = await page.locator('#sales-invoice-workspace').getAttribute('data-token');
            const response = await admin.request.post(base+fixturePath+'/initialize',{form:{moquiSessionToken:token}});
            assert((await response.json()).initialized, 'Synthetic fixture initialized');
            await admin.close();
        }
        const context = await browser.newContext({serviceWorkers:'block'});
        await context.route('**/*', route => new URL(route.request().url()).origin === base ? route.continue() : route.abort());
        await context.request.get(base+'/apps/zenith/sales/FindInvoice', {headers:{Authorization:authorization('sales.qa')}});
        const page = await context.newPage();
        await page.goto(base+'/apps/zenith/sales/CreateInvoice');
        const token = await page.locator('#sales-invoice-workspace').getAttribute('data-token');
        const post = (route, fields) => context.request.post(base+route, {form:{moquiSessionToken:token,...fields},maxRedirects:0});
        const create = async shell => {
            const response = await post(`/${shell}/zenith/sales/CreateDeliveryChallan/createChallan`,{
                customerPartyId:'SALES_QA_CUST_A',challanDate:'2026-07-01 12:00',challanType:'Others',
            });
            const url = new URL(response.headers().location || '/', base);
            const id = url.searchParams.get('challanId');
            assert(id && /^[A-Za-z0-9_-]+$/.test(id), 'Created challan ID');
            await post(`/${shell}/zenith/sales/EditDeliveryChallan/addItem`,{
                challanId:id,productId:'SALES_QA_PROD_A',quantity:'2',estimatedValue:'200',description:'Synthetic goods',
            });
            return id;
        };
        const currency = async code => assert((await (await post(fixturePath+'/challanCurrencyFixture',{currency:code})).json()).changed);
        async function convert(shell,id) {
            const url = `/${shell}/zenith/sales/EditDeliveryChallan/convertToInvoice`;
            await post(url,{challanId:id});
            const [header] = read(`SELECT converted_to_invoice_id FROM zenith_delivery_challan WHERE challan_id='${id}'`);
            assert(header?.converted_to_invoice_id, 'Challan links an invoice');
            const invoiceId = header.converted_to_invoice_id;
            assert.match(invoiceId,/^[A-Za-z0-9_-]+$/);
            const [invoice] = read(`SELECT currency_uom_id,total_taxable_amount FROM invoice WHERE invoice_id='${invoiceId}'`);
            await post(url,{challanId:id});
            check(read(`SELECT converted_to_invoice_id FROM zenith_delivery_challan WHERE challan_id='${id}'`)[0].converted_to_invoice_id===invoiceId, shell+' returns the same converted invoice');
            return {...invoice,invoiceId};
        }
        async function pdfText(shell,screen,query,filename) {
            const pdf = await context.request.get(`${base}/fop/${shell}/zenith/sales/${screen}?${query}`);
            assert(pdf.ok(), screen+' PDF renders');
            const file = path.join(out, filename);
            fs.writeFileSync(file, await pdf.body());
            return JSON.parse(cp.execFileSync(process.env.SALES_QA_PYTHON,
                [path.join(__dirname,'inspect-pdf.py'),file,'--text'],{encoding:'utf8'})).text;
        }
        await currency('USD');
        try {
            for (const shell of ['apps','qapps']) {
                const id = await create(shell);
                const challanText = await pdfText(shell,'ChallanPrint',`challanId=${id}`,`challan-${shell}.pdf`);
                check(challanText.includes('USD 200.00'), shell+' challan prints the entry currency');
                await currency('INR');
                const invoice = await convert(shell,id);
                check(invoice.currency_uom_id==='USD' && Number(invoice.total_taxable_amount)===200,
                    shell+' conversion retains 200 USD even after the company default changes');
                const invoiceText = await pdfText(shell,'InvoicePrint',`invoiceId=${invoice.invoiceId}`,`invoice-${shell}.pdf`);
                check(invoiceText.includes('USD 200.00') && invoiceText.includes('Dollars') && !/Rs\.|Rupees/.test(invoiceText),
                    shell+' converted invoice PDF uses the saved currency');
                const credit = await post(`/${shell}/zenith/sales/CreateCreditNote/createCreditNote`,{
                    originalInvoiceId:invoice.invoiceId, documentType:'Credit Note', invoiceDate:'2026-04-01',
                    invoiceMessage:'Synthetic return',
                });
                const creditId = new URL(credit.headers().location || '/',base).searchParams.get('invoiceId');
                assert.match(creditId || '',/^[A-Za-z0-9_-]+$/, 'Created credit note ID');
                await post(`/${shell}/zenith/sales/EditCreditNote/addItem`,{
                    invoiceId:creditId, quantity:'1', amount:'100', taxPercentage:'0', description:'Synthetic return',
                });
                const [note] = read(`SELECT gst_invoice_number,currency_uom_id FROM invoice WHERE invoice_id='${creditId}'`);
                check(note?.gst_invoice_number?.startsWith('CN/26-27/') && note.currency_uom_id==='USD',
                    shell+' April 1 credit note uses the new financial year and original currency');
                const creditText = await pdfText(shell,'CreditNotePrint',`invoiceId=${creditId}`,`credit-${shell}.pdf`);
                check(creditText.includes('Total (USD)') && creditText.includes('Dollars') && !/Rs\.|Rupees/.test(creditText),
                    shell+' credit note PDF uses the saved currency');
                await currency('USD');
            }
        } finally { await currency('INR'); }
        const invoke = async orderId => (await post(fixturePath+'/invoke',{op:'commission',orderId,partyId:'SALES_QA_SALES'})).json();
        const orderId = 'SALES_QA_COMMISSION_AUDIT';
        const calculate = async (id=orderId,partyId='SALES_QA_SALES') => post('/apps/zenith/sales/EditOrder/calculateCommission',{orderId:id,partyId});
        const commissions = (id=orderId) => read(`SELECT commission_txn_id,commission_amount,status_id FROM commission_transaction WHERE order_id='${id}' AND organization_party_id='SALES_QA_A'`);
        const replies = await Promise.all([invoke(orderId),invoke(orderId),invoke(orderId)]);
        check(replies.every(reply=>!reply.errors?.length) && new Set(replies.map(reply=>reply.result?.commissionTxnId)).size===1 &&
            commissions().length===1 && Number(commissions()[0].commission_amount)===70,'Concurrent commission requests accrue once');
        const [before] = commissions();
        await Promise.all([calculate(),calculate()]);
        check(commissions().length===1 && commissions()[0].commission_txn_id===before?.commission_txn_id,'Order screen recalculates the existing pending commission');
        await calculate(orderId,'SALES_QA_CUST_B');
        check(commissions().length===1 && commissions()[0].commission_txn_id===before?.commission_txn_id,
            'Invalid reassignment leaves the pending commission intact');
        const paidId = 'SALES_QA_COMMISSION_PAID';
        const paidBefore = JSON.stringify(commissions(paidId));
        await invoke(paidId);
        await calculate(paidId);
        check(JSON.stringify(commissions(paidId))===paidBefore && commissions(paidId)[0].status_id==='ComPaid',
            'Recalculation neither duplicates nor changes a paid commission');
        console.log(JSON.stringify({failures}));
        if (failures.length) process.exitCode=1;
    } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode=1; });
