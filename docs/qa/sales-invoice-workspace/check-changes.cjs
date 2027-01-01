// Called by Sales acceptance. Creates its own disposable invoices, then changes them the way a shop user would:
// a changed bill must never touch the issued invoice, only add linked notes, and money must always add up.
module.exports = async function checkBillChanges({p, ctx, base, check, q}) {
    const customer = 'SALES_QA_CUST_A', other = 'SALES_QA_CUST_INTER', api = base + '/apps/zenith/sales/FindInvoice';
    await p.goto(base + '/apps/zenith/sales/FindInvoice', {waitUntil: 'domcontentloaded'});
    await p.locator('#sales-invoice-workspace[data-ready=true]').waitFor();
    const token = await p.locator('#sales-invoice-workspace').getAttribute('data-token');
    const send = async (workspaceAction, data) => {
        const response = await ctx.request.post(api + '/updateWorkspace', {form: {workspaceAction, payloadJson: JSON.stringify(data), moquiSessionToken: token}});
        const body = await response.json();
        return {ok: response.status() === 200 && !!body.record, error: body.error || body.errors, record: body.record};
    };
    const write = async (action, data) => {
        const result = await send(action, data);
        check('bill ' + action + ' is saved', result.ok, {error: result.error});
        return result.record;
    };
    const refuse = async (name, action, data, why = /./) => {
        const result = await send(action, data);
        check(name, !result.ok && why.test(result.error || ''), {error: result.error});
    };
    const form = (screen, transition, data) => ctx.request.post(`${base}/apps/zenith/sales/${screen}/${transition}`, {form: {moquiSessionToken: token, ...data}, maxRedirects: 0});
    const read = async id => (await (await ctx.request.get(api + '/workspace?invoiceId=' + id)).json()).record;
    const uuid = () => crypto.randomUUID(), day = new Date().toISOString().slice(0, 10);
    const line = (description, qty) => ({description, product: '', qty, rate: 250, discount: 0, tax: 18});
    const issue = (lines = [line('Sample item A', 4), line('Sample item B', 1)], extra = {}) => write('finalize', {customer, customerSnapshot: {name: 'Sample Traders'}, date: day, valid: day, docType: 'Tax Invoice', taxEnabled: true, lines, meta: {}, ...extra});
    const pay = (bill, method = 'Cash', amount = bill.due) => write('payment', {id: bill.id, version: bill.version, amount, method, requestId: uuid()});
    const amend = (bill, lines, reason = 'Goods returned') => write('amend', {id: bill.id, version: bill.version, requestId: uuid(), reason, lines});
    const row = id => q(`SELECT * FROM invoice WHERE invoice_id='${id}'`)[0];
    const notes = id => q(`SELECT * FROM invoice WHERE original_invoice_id='${id}' ORDER BY invoice_id`);
    const items = id => JSON.stringify(q(`SELECT * FROM invoice_item WHERE invoice_id='${id}' ORDER BY invoice_item_seq_id`));
    const payments = id => q(`SELECT * FROM payment WHERE for_invoice_id='${id}' ORDER BY payment_id`);
    const fixed = i => JSON.stringify([i.gst_invoice_number, i.to_party_id, i.invoice_total, i.round_off_amount, i.total_taxable_amount, i.total_cgst, i.total_sgst, i.total_igst, i.invoice_date]);

    // Paid bill, fewer items: a finalized credit note linked to the line, the original left as issued.
    let bill = await pay(await issue());
    const issued = fixed(row(bill.id)), issuedItems = items(bill.id), change = {id: bill.id, version: bill.version, requestId: uuid(), reason: 'Goods returned', lines: [{key: bill.lines[0].key, qty: 2, rate: 250}]};
    bill = await write('amend', change);
    let made = notes(bill.id);
    check('fewer items makes one finalized credit note', made.length === 1 && made[0].invoice_type_enum_id === 'InvoiceSalesReturn' && made[0].status_id !== 'InvoiceInProcess' && Number(made[0].invoice_total) === 590 && Number(made[0].total_cgst) === 45 && /^CN\/.+\/\d+$/.test(made[0].gst_invoice_number) && made[0].invoice_message.startsWith('Sales Return'), made[0]);
    const noteLine = q(`SELECT * FROM invoice_item WHERE invoice_id='${made[0].invoice_id}'`)[0];
    check('credit note line points at the bill line', noteLine.parent_invoice_id === bill.id && noteLine.parent_invoice_item_seq_id === bill.lines[0].key && Number(noteLine.quantity) === 2, noteLine);
    check('issued bill and its items stay unchanged', fixed(row(bill.id)) === issued && items(bill.id) === issuedItems, {});
    check('bill shows what it is now', bill.nowTotal === 885 && bill.due === 0 && bill.paidAmount === 1475 && bill.lines[0].nowQty === 2 && bill.lines[0].qty === 4 && bill.lines[0].nowTotal === 590 && bill.lines[1].nowQty === 1, bill);
    const entry = bill.history[0];
    check('history says what changed, why and by whom', entry.type === 'change' && /Sample item A: 4 to 2/.test(entry.text) && entry.reason === 'Goods returned' && entry.amount === -590 && entry.notes[0].id === made[0].invoice_id && !!entry.time && !!entry.user, entry);
    const again = await write('amend', change);
    check('a repeated save makes no second note', notes(bill.id).length === 1 && again.nowTotal === 885, {});
    await refuse('an old screen cannot overwrite a newer change', 'amend', {...change, requestId: uuid(), lines: [{key: '00001', qty: 1, rate: 250}]}, /another window/);

    // More items on the same bill: a debit note that can be collected and paid.
    bill = await amend(bill, [{key: bill.lines[1].key, qty: 2, rate: 250}], 'Bill was wrong');
    made = notes(bill.id);
    check('more items makes a debit note', made.length === 2 && made[1].invoice_type_enum_id === 'InvoiceSalesDebit' && Number(made[1].invoice_total) === 295 && /^DN\//.test(made[1].gst_invoice_number), made[1]);
    check('only the added amount is collected', bill.nowTotal === 1180 && bill.due === 295, {now: bill.nowTotal, due: bill.due});
    await refuse('collecting more than is due is refused', 'payment', {id: bill.id, version: bill.version, amount: 296, method: 'Cash', requestId: uuid()});
    bill = await pay(bill, 'UPI');
    check('the added amount can be paid', bill.due === 0 && bill.paidAmount === 1770 && bill.payments.length === 2 && bill.payments.some(x => x.method === 'UPI' && x.amount === 295) && row(made[1].invoice_id).status_id === 'InvoicePmtRecvd', bill.payments);
    await refuse('a bill paid in parts keeps its payments', 'changePayment', {id: bill.id, version: bill.version, method: 'Card', requestId: uuid()});

    // Price down and quantity up together: one note of each kind.
    bill = await amend(await issue(), [{key: '00001', qty: 5, rate: 200}], 'Discount after sale');
    made = notes(bill.id);
    check('a mixed change makes one note of each kind', made.length === 2 && made.some(n => Number(n.invoice_total) === 295 && n.invoice_type_enum_id === 'InvoiceSalesDebit') && made.some(n => Number(n.invoice_total) === 295 && n.invoice_type_enum_id === 'InvoiceSalesReturn') && bill.lines[0].nowQty === 5 && bill.lines[0].nowRate === 200 && bill.nowTotal === 1475 && bill.due === 1475, {made, now: bill.nowTotal, due: bill.due});

    bill = await amend(await pay(await issue()), [{key: '00001', qty: 5, rate: 200}], 'Discount after sale');
    check('an even mixed change on a paid bill collects nothing', bill.nowTotal === 1475 && bill.due === 0 && bill.payments.length === 1, {now: bill.nowTotal, due: bill.due});

    // Unpaid bill: the note lowers what is owed, and paying the rest settles the bill.
    bill = await amend(await issue(), [{key: '00002', qty: 0, rate: 250}]);
    check('a removed item lowers what an unpaid bill owes', bill.due === 1180 && bill.nowTotal === 1180 && bill.paidAmount === 0 && Number(row(bill.id).unpaid_total) === 1180 && bill.lines[1].nowQty === 0, bill);
    bill = await pay(bill, 'Card');
    check('paying the rest settles the changed bill', bill.due === 0 && bill.paidAmount === 1180 && bill.actualStatus === 'InvoicePmtRecvd', bill);
    await refuse('nothing changed is refused', 'amend', {id: bill.id, version: bill.version, requestId: uuid(), reason: 'Goods returned', lines: [{key: '00001', qty: 4, rate: 250}]});
    for (const [name, lines, reason] of [['negative quantity', [{key: '00001', qty: -1, rate: 250}]], ['unknown line', [{key: '99999', qty: 1, rate: 250}]], ['text quantity', [{key: '00001', qty: 'x', rate: 250}]], ['missing reason', [{key: '00001', qty: 1, rate: 250}], '']])
        await refuse(name + ' is refused', 'amend', {id: bill.id, version: bill.version, requestId: uuid(), reason: reason ?? 'Goods returned', lines});
    // Odd paise: returning everything in steps must end at exactly zero.
    bill = await issue([{...line('Sample odd item', 3), rate: 33.33, tax: 5}]);
    for (const left of [2, 1, 0]) bill = await amend(bill, [{key: '00001', qty: left, rate: 33.33}]);
    check('returning everything in steps ends at zero', bill.nowTotal === 0 && bill.due === 0, {now: bill.nowTotal, due: bill.due});
    const noteId = notes(bill.id)[0].invoice_id;
    const unpaid = await amend(await issue(), [{key: '00001', qty: 5, rate: 250}], 'Bill was wrong');
    for (const screen of ['EditCreditNote', 'EditInvoice']) {
        for (const statusId of ['InvoiceCancelled', 'InvoiceWriteOff', 'InvoiceFinalized']) {
            await form(screen, 'updateInvoice', {invoiceId: noteId, statusId});
            check(screen + ' cannot move a note made by a bill change to ' + statusId, row(noteId).status_id === 'InvoicePmtRecvd', {status: row(noteId).status_id});
        }
        await form(screen, 'updateInvoice', {invoiceId: unpaid.id, statusId: 'InvoiceCancelled'});
        check(screen + ' cannot cancel a changed bill', row(unpaid.id).status_id === 'InvoiceFinalized', {status: row(unpaid.id).status_id});
    }
    await form('EditInvoice', 'updateInvoice', {invoiceId: unpaid.id, statusId: 'InvoiceSent'});
    check('a changed bill can still be marked as sent', row(unpaid.id).status_id === 'InvoiceSent', {status: row(unpaid.id).status_id});
    const plain = await issue();
    await form('EditInvoice', 'updateInvoice', {invoiceId: plain.id, statusId: 'InvoiceCancelled'});
    check('an unchanged unpaid bill can still be cancelled there', row(plain.id).status_id === 'InvoiceCancelled', {status: row(plain.id).status_id});

    // Rounding each step to whole rupees must never push a cheap bill below zero.
    bill = await issue([{...line('Sample cheap item', 5), rate: 0.5, tax: 0}]);
    const steps = [];
    for (const left of [4, 3, 2, 1, 0]) { bill = await amend(bill, [{key: '00001', qty: left, rate: 0.5}]); steps.push(bill.nowTotal); }
    check('small amounts returned in steps never go below zero', steps.every(x => x >= 0) && bill.nowTotal === 0 && notes(bill.id).every(n => Number(n.invoice_total) + Number(n.round_off_amount || 0) >= 0), steps);

    // Notes made by hand: what the screen says is due is exactly what gets recorded.
    const byHand = async (id, documentType, amount) => {
        const made = await form('CreateCreditNote', 'createCreditNote', {originalInvoiceId: id, documentType, invoiceMessage: 'Other', invoiceDate: day});
        const note = new URL(made.headers().location, base).searchParams.get('invoiceId');
        await form('EditCreditNote', 'addItem', {invoiceId: note, quantity: '1', amount: String(amount), taxPercentage: '0', description: 'Sample adjustment'});
        await form('EditCreditNote', 'updateInvoice', {invoiceId: note, statusId: 'InvoiceFinalized'});
        check(documentType + ' made by hand is finalized', row(note).status_id === 'InvoiceFinalized', row(note));
        return note;
    };
    bill = await pay(await issue());
    await byHand(bill.id, 'Credit Note', 40); await byHand(bill.id, 'Debit Note', 100);
    bill = await read(bill.id);
    check('a credit made by hand also lowers a debit made by hand', bill.due === 60 && bill.nowTotal === 1535, {due: bill.due, now: bill.nowTotal});
    await refuse('items stay locked after a note made by hand', 'amend', {id: bill.id, version: bill.version, requestId: uuid(), reason: 'Goods returned', lines: [{key: '00001', qty: 1, rate: 250}]}, /by hand/);
    bill = await pay(bill);
    check('the whole payment is recorded', bill.due === 0 && payments(bill.id).concat(...notes(bill.id).map(n => payments(n.invoice_id))).reduce((sum, x) => sum + Number(x.amount), 0) === 1535, {due: bill.due, payments: bill.payments});

    // Payment method: same amount, old payment kept as cancelled.
    bill = await pay(await issue());
    const before = fixed(row(bill.id)), swap = {id: bill.id, version: bill.version, method: 'UPI', requestId: uuid()};
    bill = await write('changePayment', swap);
    let money = payments(bill.id);
    check('changing Cash to UPI keeps the amount and the old payment', money.length === 2 && money[0].status_id === 'PmntCancelled' && Number(money[1].amount) === 1475 && bill.payments.length === 1 && bill.payments[0].method === 'UPI' && bill.due === 0 && bill.actualStatus === 'InvoicePmtRecvd' && fixed(row(bill.id)) === before, {money, payments: bill.payments});
    await write('changePayment', swap);
    check('a repeated payment change is harmless', payments(bill.id).length === 2, {});
    bill = await write('changePayment', {id: bill.id, version: bill.version, method: 'Pay later', requestId: uuid()});
    check('Pay later makes the bill unpaid again', bill.due === 1475 && bill.paidAmount === 0 && bill.payments.length === 0 && bill.actualStatus === 'InvoiceFinalized', bill);

    // Customer: the old bill closes with a credit note, a new numbered bill carries the items and payment.
    bill = await amend(await pay(await issue()), [{key: '00001', qty: 2, rate: 250}]);
    const old = bill, oldFixed = fixed(row(bill.id)), move = {id: bill.id, version: bill.version, customer: other, requestId: uuid()};
    await refuse('the same customer is refused', 'changeCustomer', {...move, customer});
    await refuse('another shop\'s customer is refused', 'changeCustomer', {...move, customer: 'SALES_QA_CUST_B'});
    check('a refused customer change leaves everything alone', notes(old.id).length === 1 && fixed(row(old.id)) === oldFixed, {});
    const fresh = await write('changeCustomer', move);
    check('a new numbered bill is made for the new customer', fresh.id !== old.id && fresh.customer === other && fresh.ref && fresh.ref !== old.ref && fresh.nowTotal === 885 && fresh.lines.length === 2 && fresh.lines[0].qty === 2, fresh);
    check('the payment moves to the new bill', fresh.due === 0 && fresh.payments.length === 1 && fresh.payments[0].method === 'Cash' && fresh.payments[0].amount === 885, fresh.payments);
    const closed = await read(old.id);
    check('the old bill is closed but unchanged', closed.nowTotal === 0 && closed.due === 0 && closed.payments.length === 0 && fixed(row(old.id)) === oldFixed && closed.customer === customer, {now: closed.nowTotal, due: closed.due, payments: closed.payments});
    check('a repeated customer change makes no second bill', (await write('changeCustomer', move)).id === fresh.id, {});
    check('old and new bill point at each other', closed.history.some(h => h.link?.id === fresh.id) && fresh.history.some(h => h.link?.id === old.id), {old: closed.history, fresh: fresh.history});

    // An SEZ bill keeps its customer: the new bill would silently become a normal taxed one.
    const sezGstin = '27DDDDD0000D1Z'; // Synthetic, never a real registration; the check digit is added below.
    const digits = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';
    const sum = [...sezGstin].reduce((n, c, i) => { const v = digits.indexOf(c) * (i % 2 ? 2 : 1); return n + Math.floor(v / 36) + v % 36; }, 0);
    bill = await pay(await issue([line('Sample item A', 4)], {customerSnapshot: {name: 'Sample Traders', gstin: sezGstin + digits[(36 - sum % 36) % 36], state: '27'}, meta: {'sez-supply': true}}));
    await refuse('an SEZ bill cannot change customer', 'changeCustomer', {id: bill.id, version: bill.version, customer: other, requestId: uuid()}, /SEZ/);
    check('the refused SEZ bill keeps its items and payment', row(bill.id).is_sez_supply === 'Y' && !notes(bill.id).length && payments(bill.id).length === 1 && payments(bill.id)[0].status_id !== 'PmntCancelled', {notes: notes(bill.id), payments: payments(bill.id)});

    // A note whose money was used stays; an unused one can still be cancelled.
    bill = await issue();
    const used = await byHand(bill.id, 'Credit Note', 475);
    bill = await pay(await read(bill.id));
    check('a credit made by hand lowers what an unpaid bill owes', bill.paidAmount === 1000 && bill.due === 0, {paid: bill.paidAmount, due: bill.due});
    for (const statusId of ['InvoiceCancelled', 'InvoiceWriteOff', 'InvoiceFinalized']) {
        await form('EditCreditNote', 'updateInvoice', {invoiceId: used, statusId});
        check('a used credit note cannot be moved to ' + statusId, row(used).status_id === 'InvoicePmtRecvd', {status: row(used).status_id});
    }
    const unused = await byHand((await issue()).id, 'Credit Note', 475);
    await form('EditCreditNote', 'updateInvoice', {invoiceId: unused, statusId: 'InvoiceCancelled'});
    check('an unused credit note can still be cancelled', row(unused).status_id === 'InvoiceCancelled', {status: row(unused).status_id});

    // A bill paid through a payment link keeps that payment.
    bill = await issue();
    await form('SalesQaAcceptance', 'invoke', {op: 'link', invoiceId: bill.id, gatewayType: 'RAZORPAY'});
    const link = q(`SELECT * FROM payment_link WHERE invoice_id='${bill.id}'`)[0];
    await form('SalesQaAcceptance', 'invoke', {op: 'callback', externalLinkId: link?.external_link_id, status: 'paid', transactionId: 'SALES-QA-' + bill.id});
    bill = await read(bill.id);
    check('the payment link settles the bill', bill.due === 0 && bill.payments.length === 1, {link, bill});
    await refuse('a payment link payment cannot be changed', 'changePayment', {id: bill.id, version: bill.version, method: 'Pay later', requestId: uuid()}, /Accounting/);

    // Money given back and then more items added: the new customer still owes the added part.
    bill = await amend(await pay(await issue()), [{key: '00001', qty: 2, rate: 250}]);
    bill = await amend(bill, [{key: '00002', qty: 2, rate: 250}], 'Bill was wrong');
    bill = await write('changeCustomer', {id: bill.id, version: bill.version, customer: other, requestId: uuid()});
    check('changing the customer keeps what is still owed', bill.nowTotal === 1180 && bill.due === 295 && bill.payments.length === 1 && bill.payments[0].amount === 885, {now: bill.nowTotal, due: bill.due, payments: bill.payments});

    for (const action of ['amend', 'changePayment', 'changeCustomer'])
        await refuse('another shop\'s bill is refused: ' + action, action, {id: 'SALES_QA_FOREIGN', version: '0', requestId: uuid(), reason: 'Goods returned', customer, method: 'Cash', lines: [{key: '01', qty: 0, rate: 0}]});
    const draft = await write('save', {customer, customerSnapshot: {name: 'Sample Traders'}, date: day, valid: day, docType: 'Tax Invoice', lines: [line('Sample item A', 1)], meta: {}});
    await refuse('a draft is edited, not changed by note', 'amend', {id: draft.id, version: draft.version, requestId: uuid(), reason: 'Goods returned', lines: [{key: '00001', qty: 0, rate: 250}]});

    // The same job on screen, in both app versions.
    const settle = () => p.waitForResponse(r => r.url().includes('/updateWorkspace') && r.request().method() === 'POST');
    for (const shell of ['apps', 'qapps']) {
        const target = await issue(), text = id => p.locator(id).innerText();
        await p.setViewportSize({width: 1440, height: 940});
        await p.goto(`${base}/${shell}/zenith/sales/EditInvoice?invoiceId=${target.id}`, {waitUntil: 'domcontentloaded'});
        await p.locator('#sales-invoice-workspace.zinvw-bill[data-ready=true]').waitFor();
        check(shell + ' bill opens on one simple screen', await p.locator('#bill-lines tr').count() === 2 && !await p.locator('.quote-aside').isVisible() && !await p.locator('#product-search').isVisible() && /Not paid/.test(await text('#bill-status')) && /To collect/.test(await text('.total-banner')), {});
        await p.locator('[data-pay="Cash"]').click();
        let saved = settle(); await p.locator('#confirm-action').click(); await saved;
        await p.locator('#bill-status', {hasText: /^Paid$/}).waitFor();
        await p.locator('[data-pay="UPI"]').click();
        check(shell + ' asks before changing the payment', /Cash\s*to\s*UPI/.test(await text('#confirm-body')), {body: await text('#confirm-body')});
        saved = settle(); await p.locator('#confirm-action').click(); await saved;
        await p.locator('[data-pay="UPI"][aria-pressed=true]').waitFor();
        await p.locator('[data-less]').first().click(); await p.locator('[data-less]').first().click();
        check(shell + ' shows the money to give back before saving', /Give back/.test(await text('.total-banner')) && /590\.00/.test(await text('.total-banner')) && /was 4/.test(await text('#bill-lines')) && notes(target.id).length === 0, {bar: await text('.total-banner')});
        await p.locator('#bill-undo').click();
        check(shell + ' Undo puts the bill back', await p.locator('#bill-lines [data-qty]').first().inputValue() === '4' && await p.locator('#preview-quote').isVisible(), {});
        await p.locator('[data-less]').first().click(); await p.locator('[data-less]').first().click(); await p.locator('#bill-save').click();
        await p.locator('[data-reason="Goods returned"]').click();
        saved = settle(); await p.locator('#reason-save').click(); await saved;
        await p.locator('.total-banner', {hasText: '885.00'}).waitFor();
        await p.locator('#bill-history').click();
        check(shell + ' history lists the change and its credit note', /4 to 2/.test(await text('#activity-list')) && /Goods returned/.test(await text('#activity-list')) && /CreditNotePrint\?invoiceId=/.test(await p.locator('#activity-list a').first().getAttribute('href')), {history: await text('#activity-list')});
        const pdf = await ctx.request.get(new URL(await p.locator('#activity-list a').first().getAttribute('href'), base).href);
        check(shell + ' credit note prints', pdf.status() === 200 && (await pdf.body()).subarray(0, 5).toString() === '%PDF-', {status: pdf.status()});
        await p.locator('[data-close="activity-dialog"]').click();
        await p.locator('#bill-customer').click(); await p.locator('#invoice-customer-search').fill(other);
        await p.locator(`[data-pick-invoice-customer="${other}"]`).click();
        saved = settle(); await p.locator('#customer-move').click(); await saved;
        await p.waitForURL(url => !url.href.includes(target.id) && url.href.includes('EditInvoice?invoiceId='));
        check(shell + ' changing the customer opens the new bill', /885\.00/.test(await text('.total-banner')) && await text('#bill-status') === 'Paid', {url: p.url()});
        check(shell + ' notes tab is gone but its page still opens', await p.locator('a[href*="FindCreditNote"]').count() === 0 && (await ctx.request.get(`${base}/${shell}/zenith/sales/FindCreditNote`)).status() === 200, {});
        for (const width of [390, 768, 1440]) {
            await p.setViewportSize({width, height: 940});
            check(shell + ' bill fits a ' + width + ' wide screen', await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), {width});
        }
    }
};
