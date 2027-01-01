// Uses only the public synthetic Sales fixture in a disposable loopback runtime.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const cp = require('node:child_process');
const {chromium} = require('playwright');
const base = process.env.SALES_QA_BASE;
const out = process.env.SALES_QA_OUT;
if (!/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(base || '') || !out || !process.env.COMPOSE)
    throw Error('Disposable Sales URL, evidence directory and compose file are required');
const report = {productionAccess:false, checks:[], created:[], failures:[]};
const literalDescription = '<b>QA</b> "Quotation" & தமிழ் < 5 > 2';
const literalNotes = 'Terms < 30 days > 2 & "quoted" தமிழ்';
const literalTerms = 'Payment < 14 days > 1 & "terms" தமிழ்';
function check(name, condition) {
    report.checks.push({name, passed:!!condition});
    assert(condition, name);
}
function q(sql) {
    assert(/^SELECT /i.test(sql));
    const db = cp.execFileSync('docker',['compose','-f',process.env.COMPOSE,'ps','-q','db'],{encoding:'utf8',windowsHide:true}).trim();
    assert(db, 'Disposable database is running');
    return JSON.parse(cp.execFileSync('docker',['exec',db,'psql','-U','moqui','-d','moqui','-tAc',
        `SELECT coalesce(json_agg(x),'[]') FROM (${sql}) x`],{encoding:'utf8',windowsHide:true,timeout:30000}));
}
const visibleActions = page => page.locator('.zsw-actions button:visible').evaluateAll(all=>all.map(e=>e.dataset.act));
(async () => {
    fs.mkdirSync(out,{recursive:true});
    for (let attempt=0;;attempt++) {
        try { if ((await fetch(base+'/Login',{signal:AbortSignal.timeout(3000)})).status<500) break; } catch {}
        if (attempt===60) throw Error('Disposable Sales runtime did not become ready');
        await new Promise(resolve=>setTimeout(resolve,1000));
    }
    const browser = await chromium.launch({headless:true,executablePath:process.env.SALES_QA_CHROME,args:['--no-sandbox','--disable-dev-shm-usage']});
    try {
        const context = await browser.newContext({viewport:{width:1440,height:1000}});
        await context.request.get(base+'/apps/zenith/sales/FindQuotation',{headers:{Authorization:'Basic '+Buffer.from('sales.qa:moqui').toString('base64')}});
        const page = await context.newPage();
        const errors = [];
        page.on('pageerror',error => errors.push(error.message));
        for (const shell of ['apps','qapps']) {
            const root = base+'/'+shell+'/zenith/sales/';
            await page.goto(root+'CreateQuotation');
            await page.locator('#sales-document-workspace[data-ready]').waitFor();
            const state = JSON.parse(await page.locator('#sales-document-workspace').getAttribute('data-state'));
            const token = await page.locator('[data-form] [name=moquiSessionToken]').inputValue();
            check(shell+' authorized fixture organization',state.owner.includes('Sales QA A'));
            check(shell+' editor has one Sales scope',await page.locator('.z-sales-page').count()===1);
            check(shell+' full-width editor hides app sidebar',!(await page.locator('#z-sidebar:visible,#zq-sidebar:visible').count()));
            const customerBox = page.getByRole('combobox',{name:'Customer',exact:true});
            const customerOptions = page.locator('[data-customer-option]');
            check(shell+' new quotation asks for the customer in one place',
                await page.locator('.zsw-customer').locator('input:visible,select:visible').count()===1);
            check(shell+' only Save is offered before saving',JSON.stringify(await visibleActions(page))==='["save"]');
            await customerBox.fill('9000000001');
            await customerOptions.filter({hasText:'Synthetic Sales QA A'}).waitFor();
            check(shell+' phone search never shows another company customer',!(await customerOptions.allInnerTexts()).join().includes('Sales QA B'));
            await customerBox.press('Enter');
            check(shell+' phone search selects the saved customer',(await page.locator('[data-customer-card]').innerText()).includes('Synthetic Sales QA A') &&
                (await page.locator('[data-customer-card]').innerText()).includes('9000000001') && !(await customerBox.isVisible()));
            await page.keyboard.press('F3');
            await page.locator('[data-detail=gstin]').fill('Previous buyer reference');
            await page.keyboard.press('F3');
            await customerBox.fill('Synthetic new buyer');
            await customerOptions.filter({hasText:'as a new name'}).click();
            check(shell+' a new name replaces the customer and their details',(await page.locator('[data-customer-name]').textContent())==='Synthetic new buyer' &&
                await page.locator('[data-detail=phone]').inputValue()==='' && await page.locator('[data-detail=gstin]').inputValue()==='');
            await page.keyboard.press('F3');
            await customerBox.fill('synthetic sales qa a');
            await page.locator('[data-product-query]').focus();
            await page.locator('[data-customer-name]').filter({hasText:/^Synthetic Sales QA A$/}).waitFor();
            check(shell+' a full name left in the box selects the saved customer',await page.locator('[data-detail=phone]').inputValue()!=='');
            await page.getByRole('combobox',{name:'Search products'}).fill('SALES_QA_PROD_LITERAL');
            await page.getByRole('button',{name:'Add '+literalDescription,exact:true}).click();
            await page.locator('[data-act=line-detail]').click();
            await page.getByRole('tab',{name:'Product',exact:true}).click();
            await page.locator('.zsw-product-facts').waitFor();
            check(shell+' catalog details show selected product',(await page.locator('.zsw-product-facts').innerText()).includes('SALES_QA_PROD_LITERAL'));
            await page.getByRole('tab',{name:'Stock & tracking',exact:true}).click();
            check(shell+' quotation explains stock reservation',(await page.locator('[data-item-panel=stock]').innerText()).includes('does not reserve stock'));
            await page.getByRole('tab',{name:'Quotation',exact:true}).click();
            await page.locator('[data-modal-field=description]').fill(literalDescription);
            await page.locator('[data-modal-field=rate]').fill('100');
            await page.locator('[data-modal-field=quantity]').fill('2');
            await page.locator('[data-modal-field=discount]').fill('10');
            await page.locator('[data-modal-field=gst]').selectOption('18');
            check(shell+' live discounted total',(await page.locator('[data-item-total]').innerText()).includes('212.40'));
            await page.getByRole('button',{name:'Apply item',exact:true}).click();
            await page.locator('[data-act=terms]').click();
            await page.locator('[data-modal-field=notes]').fill(literalNotes);
            await page.locator('[data-modal-field=terms]').fill(literalTerms);
            await page.getByRole('button',{name:'Apply',exact:true}).click();
            await page.locator('[data-line=rate]').fill('');
            await page.locator('[data-act=save]').click();
            await page.locator('[data-alert]').filter({hasText:'Enter a rate for'}).waitFor();
            check(shell+' a missing rate stops the save and is focused',await page.locator('[data-line=rate]').evaluate(e=>e===document.activeElement) && !new URL(page.url()).searchParams.has('orderId'));
            await page.locator('[data-line=rate]').fill('100');
            await page.locator('[data-act=save]').click();
            await page.waitForFunction(() => document.querySelector('[data-dirty]')?.textContent==='Saved' ||
                (!document.querySelector('[data-alert]')?.hidden && !!document.querySelector('[data-alert]')?.textContent.trim()));
            const saveError = await page.locator('[data-alert]').textContent();
            check(shell+' quotation saves JSON containing literal angle brackets, quotes, ampersands and Tamil: '+saveError.trim(),
                await page.locator('[data-dirty]').textContent()==='Saved');
            check(shell+' saving swaps Save for the next steps',JSON.stringify(await visibleActions(page))==='["print","share","convert"]');
            const id = new URL(page.url()).searchParams.get('orderId');
            assert(/^\d+$/.test(id));
            report.created.push(id);
            const saved = q(`SELECT h.grand_total,p.customer_party_id,i.quantity,i.taxable_amount,i.total_tax_amount,i.discount_percent FROM order_header h JOIN order_part p ON p.order_id=h.order_id JOIN order_item i ON i.order_id=h.order_id WHERE h.order_id='${id}' AND i.item_type_enum_id='ItemProduct'`)[0];
            check(shell+' independently persisted discounted GST',Number(saved.grand_total)===212.4 && Number(saved.taxable_amount)===180 && Number(saved.total_tax_amount)===32.4 && Number(saved.quantity)===2 && saved.customer_party_id==='SALES_QA_CUST_A');
            await page.reload();
            await page.locator('#sales-document-workspace[data-ready]').waitFor();
            check(shell+' saved line survives reload',await page.locator('[data-line=quantity]').inputValue()==='2');
            check(shell+' product description remains literal text',
                (await page.locator('[data-lines]').innerText()).includes(literalDescription) && await page.locator('[data-lines] b').count()===0);
            await page.locator('[data-act=line-detail]').click();
            await page.locator('[data-modal-field=description]').fill(literalDescription+' / revised');
            await page.getByRole('button',{name:'Apply item',exact:true}).click();
            check(shell+' an edit brings Save back',JSON.stringify(await visibleActions(page))==='["save"]');
            await page.locator('[data-act=save]').click();
            await page.waitForFunction(() => document.querySelector('[data-dirty]')?.textContent==='Saved');
            const edited = q(`SELECT i.item_description,h.workspace_details_json FROM order_item i JOIN order_header h ON h.order_id=i.order_id WHERE i.order_id='${id}' AND i.item_type_enum_id='ItemProduct'`)[0];
            check(shell+' existing quotation edits preserve literal descriptions and notes',
                edited.item_description===literalDescription+' / revised' && JSON.parse(edited.workspace_details_json).notes===literalNotes && JSON.parse(edited.workspace_details_json).terms===literalTerms);

            await page.locator('[data-act=print]').click();
            await page.getByRole('dialog',{name:'Quotation preview',exact:true}).waitFor();
            for (const format of ['a4','thermal']) {
                await page.locator('[data-print-format]').selectOption(format);
                check(shell+' '+format+' print preserves saved total',(await page.locator('.zsw-print-grand strong').innerText()).includes('212.40'));
                check(shell+' '+format+' paper fits',await page.locator('[data-print-document]').evaluate(e=>e.scrollWidth<=e.clientWidth+1));
                check(shell+' '+format+' print renders descriptions and notes as text',
                    (await page.locator('[data-print-document]').innerText()).includes(literalDescription+' / revised') &&
                    (await page.locator('[data-print-document]').innerText()).includes(literalNotes) && (await page.locator('[data-print-document]').innerText()).includes(literalTerms) &&
                    await page.locator('[data-print-document] tbody b').count()===0);

            }
            await page.getByRole('button',{name:'Close dialog',exact:true}).click();
            const before = q("SELECT next_value FROM system_sequence WHERE organization_party_id='SALES_QA_A' AND sequence_type='SALES_ORDER'");
            await page.locator('[data-act=convert]').click();
            await page.getByRole('button',{name:'Cancel',exact:true}).click();
            check(shell+' cancel consumes no order number',JSON.stringify(before)===JSON.stringify(q("SELECT next_value FROM system_sequence WHERE organization_party_id='SALES_QA_A' AND sequence_type='SALES_ORDER'")));
            await page.locator('[data-act=convert]').click();
            await page.getByRole('button',{name:'Convert',exact:true}).click();
            await page.waitForURL(/EditOrder\?orderId=/);
            check(shell+' conversion preserves price and origin',q(`SELECT document_type,grand_total,originating_quote_number FROM order_header WHERE order_id='${id}'`).some(row=>row.document_type==='SALES_ORDER' && Number(row.grand_total)===212.4 && !!row.originating_quote_number));
            await page.goto(root+'FindQuotation?filterTotalFrom=200&filterTotalTo=220&pageSize=2');
            await page.locator('.zsw-register').waitFor();
            check(shell+' filters start collapsed',await page.locator('.zsw-register-advanced').getAttribute('open')===null);
            check(shell+' amount-filtered rows use displayed totals',(await page.locator('.zsw-register-total').allTextContents()).every(text=>Number(text.replace(/[^\d.]/g,''))>=200 && Number(text.replace(/[^\d.]/g,''))<=220));
            await page.locator('.zsw-register-advanced summary').click();
            await page.locator('[data-customer-search]').fill('SALES_QA_CUST_A');
            await page.locator('[data-customer-search-status]').filter({hasText:'matching customer'}).waitFor();
            check(shell+' filter customer lookup returns an owned result',await page.locator('[name=filterCustomer] option[value="SALES_QA_CUST_A"]').count()===1);
            check(shell+' filter values retained',await page.locator('[name=filterTotalFrom]').inputValue()==='200');
            await page.getByRole('link',{name:'Clear filters',exact:true}).click();
            check(shell+' clear removes filter query',!new URL(page.url()).searchParams.has('filterTotalFrom'));
            await page.goto(root+'FindOrder?pageSize=20');
            await page.locator('.zsw-register').waitFor();
            check(shell+' register has one Sales scope',await page.locator('.z-sales-page').count()===1);
            check(shell+' customer badges appear in orders',await page.locator('.zsw-customer-chip').count()>0);
            await page.goto(root+'EditOrder?orderId='+id);
            await page.locator('#sales-document-workspace[data-ready]').waitFor();
            await page.locator('[data-act=convert]').click();
            const invoiceResponse = page.waitForResponse(response => response.request().method()==='POST' && response.url().includes('/convertToInvoice'));
            await page.getByRole('button',{name:'Create invoice',exact:true}).click();
            const converted = await invoiceResponse;
            check(shell+' literal-text quotation continues from sales order to invoice',
                (converted.headers().location || '').includes('/EditInvoice'));
            await page.waitForURL(/EditInvoice\?invoiceId=/);
            const invoiceId = new URL(page.url()).searchParams.get('invoiceId');
            report.created.push('invoice:'+invoiceId);
            const billed = q(`SELECT i.description,h.invoice_total FROM invoice_item i JOIN invoice h ON h.invoice_id=i.invoice_id WHERE i.invoice_id='${invoiceId}' AND i.item_type_enum_id='ItemProduct'`)[0];
            check(shell+' converted invoice preserves literal description and discounted GST total',
                billed.description===literalDescription+' / revised' && Number(billed.invoice_total)===212.4);
            const invoiceCount = () => q("SELECT count(*) AS n FROM invoice WHERE from_party_id='SALES_QA_A'")[0].n;
            const countBeforeRetry = invoiceCount();
            const retried = await context.request.post(root+'EditOrder/convertToInvoice', {
                form:{moquiSessionToken:token,orderId:id},maxRedirects:0
            });
            check(shell+' retrying literal-text order conversion returns the existing invoice without duplication',
                (retried.headers().location || '').includes('invoiceId='+invoiceId) && invoiceCount()===countBeforeRetry);
        }

        // Acting before slow search results arrive must never put an unseen customer on the document.
        for (const shell of ['apps', 'qapps']) {
            const slow = /workspaceLookup\?.*kind=customer/;
            await page.route(slow, async route => { await new Promise(resolve=>setTimeout(resolve,500)); await route.continue().catch(()=>{}); });
            const box = page.getByRole('combobox',{name:'Customer',exact:true});
            const name = page.locator('[data-customer-name]');
            const options = page.locator('[data-customer-option]');
            const open = async () => {
                await page.goto(base+'/'+shell+'/zenith/sales/CreateQuotation');
                await page.locator('#sales-document-workspace[data-ready]').waitFor();
            };
            await open();
            await box.fill('Synth');
            await box.press('Enter');
            await options.filter({hasText:'Synthetic Sales QA A'}).waitFor();
            check(shell+' early Enter on a partial name shows the matches instead of choosing one',await box.isVisible() && await box.inputValue()==='Synth');
            await box.fill('');
            await box.press('Enter');
            await page.waitForTimeout(1200);
            check(shell+' Enter on an emptied box stays walk-in',await box.isVisible() && await box.inputValue()==='');
            await box.fill('Shared Buyername');
            await page.getByRole('combobox',{name:'Search products'}).fill('SALES_QA_PROD_A');
            await page.getByRole('button',{name:'Add Disposable Sales QA Product A',exact:true}).click();
            await page.locator('[data-customer-search-status]').filter({hasText:'Pick one'}).waitFor();
            await page.keyboard.press('F8');
            await page.locator('[data-alert]').filter({hasText:'More than one customer matches'}).waitFor();
            check(shell+' a name shared by two customers is never guessed',!new URL(page.url()).searchParams.has('orderId') && await options.count()===3);
            await box.fill('First Text');
            await page.locator('[data-product-query]').focus();
            await box.fill('Second Text');
            await page.locator('.zsw-more summary').click();
            const required = page.locator('[data-detail=requiredBy]');
            await required.focus();
            await page.keyboard.type('01');
            await page.keyboard.press('F8');
            await page.waitForTimeout(1500);
            check(shell+' a half-typed Required by date stops the save',!new URL(page.url()).searchParams.has('orderId') && await required.isVisible());
            await required.fill('');
            await page.keyboard.press('F8');
            await page.waitForFunction(() => document.querySelector('[data-dirty]')?.textContent==='Saved');
            check(shell+' saving during a search keeps the latest typed name',await name.textContent()==='Second Text' &&
                JSON.parse(q("SELECT workspace_details_json FROM order_header WHERE order_id='"+new URL(page.url()).searchParams.get('orderId').replace(/\D/g,'')+"'")[0].workspace_details_json).walkInName==='Second Text');
            await open();
            await box.fill('Synthetic new shop');
            await options.filter({hasText:'as a new name'}).click();
            await page.keyboard.press('F3');
            await box.fill('9000000777');
            await options.filter({hasText:'Use phone'}).click();
            check(shell+' adding a phone keeps the new name',await name.textContent()==='Synthetic new shop' && await page.locator('[data-detail=phone]').inputValue()==='9000000777');
            await page.keyboard.press('F3');
            await box.fill('Shared Buyername');
            await page.locator('[data-act=customer]').click();
            await page.waitForTimeout(1200);
            check(shell+' closing the box cancels its search',await name.textContent()==='Synthetic new shop' && !(await page.locator('[data-customer-results]').isVisible()));
            await page.unroute(slow);
        }

        for (const shell of ['apps', 'qapps']) {
            const root = base+'/'+shell+'/zenith/sales/';
            for (const [screen, type, kind, transition] of [
                ['CreateQuotation', 'QUOTATION', 'quote', 'createQuotation'],
                ['CreateOrder', 'SALES_ORDER', 'order', 'createOrder']
            ]) {
                await page.goto(root+screen);
                await page.locator('#sales-document-workspace[data-ready]').waitFor();
                const sequence = () => q("SELECT next_value FROM system_sequence WHERE organization_party_id='SALES_QA_A' AND sequence_type='"+type+"'")[0]?.next_value;
                const documentCount = () => q("SELECT count(*) AS n FROM order_header h JOIN order_part p ON p.order_id=h.order_id WHERE p.vendor_party_id='SALES_QA_A' AND h.document_type='"+type+"'")[0].n;
                const numberBefore = sequence();
                assert(numberBefore != null, 'Both synthetic document sequences must exist');
                const countBefore = documentCount();
                const token = await page.locator('[data-form] [name=moquiSessionToken]').inputValue();
                const response = await context.request.post(root+screen+'/'+transition, {
                    form: {moquiSessionToken:token, customerPartyId:'', facilityId:'SALES_QA_FAC_A',
                        workspaceJson:JSON.stringify({kind, details:{walkInName:'Synthetic rollback', notes:literalNotes}, lines:[
                            {productId:'SALES_QA_PROD_A',description:literalDescription,quantity:'0',rate:'100',discount:'0',gst:'18'}
                        ]})},
                    maxRedirects:0
                });
                check(shell+' '+type+' rejected save leaves the sequence and document count intact',
                    response.status()<500 && sequence()===numberBefore && documentCount()===countBefore);
                for (const [label, invalidJson] of [['malformed JSON', '{<invalid'],
                    ['oversized JSON', JSON.stringify({kind,details:{notes:'x'.repeat(240001)},lines:[]})]]) {
                    const rejected = await context.request.post(root+screen+'/'+transition, {
                        form:{moquiSessionToken:token,facilityId:'SALES_QA_FAC_A',workspaceJson:invalidJson},maxRedirects:0
                    });
                    check(shell+' '+type+' '+label+' remains rejected without consuming a document or number',
                        rejected.status()<500 && sequence()===numberBefore && documentCount()===countBefore);
                }

                await page.getByRole('combobox',{name:'Customer',exact:true}).fill('Synthetic walk-in without GSTIN');
                await page.locator('[data-customer-option]').filter({hasText:'as a new name'}).click();
                if (kind === 'quote') {
                    await page.locator('[data-detail=customerState]').selectOption('27');
                    check(shell+' quotation explains place of supply',
                        await page.getByText('Customer state sets the place of supply',{exact:false}).isVisible());
                } else {
                    await page.locator('[data-detail=facilityId], [name=facilityId]').first().selectOption('SALES_QA_FAC_A');
                }
                await page.getByRole('combobox',{name:'Search products'}).fill('SALES_QA_PROD_A');
                await page.getByRole('button',{name:'Add Disposable Sales QA Product A',exact:true}).click();
                await page.locator('[data-act=save]').click();
                await page.waitForFunction(() => document.querySelector('[data-dirty]')?.textContent==='Saved');
                const id = new URL(page.url()).searchParams.get('orderId');
                assert(/^\d+$/.test(id));
                report.created.push(id);
                const saved = q("SELECT h.grand_total,h.zenith_doc_number,h.workspace_details_json,p.customer_party_id,i.total_tax_amount,i.igst_amount FROM order_header h JOIN order_part p ON p.order_id=h.order_id JOIN order_item i ON i.order_id=h.order_id WHERE h.order_id='"+id+"' AND i.item_type_enum_id='ItemProduct'")[0];
                check(shell+' '+type+' persists a numbered walk-in without GSTIN',
                    JSON.parse(saved.workspace_details_json).walkInName==='Synthetic walk-in without GSTIN' && !saved.customer_party_id && !!saved.zenith_doc_number && Number(saved.grand_total)>0 &&
                    (kind==='quote' ? Number(saved.igst_amount || 0)>0 : Number(saved.igst_amount || 0)===0) && Number(sequence())===Number(numberBefore)+1);
            }
        }
        const foreign = q("SELECT product_id FROM product WHERE owner_party_id <> 'SALES_QA_A' AND product_id LIKE 'SALES_QA_%' ORDER BY product_id LIMIT 1")[0];
        check('synthetic foreign catalog fixture exists',!!foreign);
        if (foreign) {
            const response = await context.request.get(base+'/apps/zenith/sales/CreateQuotation/workspaceLookup?kind=productDetail&productId='+encodeURIComponent(foreign.product_id));
            check('foreign catalog detail is redacted',JSON.stringify(await response.json())==='{}');
        }
        check('no browser script errors',errors.length===0);
        await context.close();
    } catch (error) { report.failures.push(error.message); throw error; }
    finally { await browser.close(); fs.writeFileSync(path.join(out,'workspace.json'),JSON.stringify(report,null,2)); }
    console.log('Sales workspace: '+report.checks.length+' checks passed');
})().catch(error => {console.error(error);process.exitCode=1;});
