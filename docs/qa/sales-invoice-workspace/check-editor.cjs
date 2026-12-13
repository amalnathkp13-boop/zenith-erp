// Called by Sales acceptance on a newly created, disposable invoice.
module.exports = async function checkInvoiceEditor({p, shell, id, check, count}) {
    await p.locator('#sales-invoice-workspace[data-ready=true]').waitFor();
    const where = `invoice_id='${id}'`;
    async function item(name) {
        await p.locator('#product-search').fill(name);
        await p.locator('#finder-custom').click();
        await p.locator('#line-name').fill(name);
        await p.locator('#line-qty').fill('1');
        await p.locator('#line-rate').fill('100');
    }
    async function save() {
        const response = p.waitForResponse(r => r.url().includes('/updateWorkspace') && r.request().method() === 'POST');
        await p.locator('#save-quote').click();
        check(shell + ' invoice draft save succeeds', (await response).status() === 200, {id});
        await p.locator('#save-state').filter({hasText:'Saved draft'}).waitFor();
    }
    await item('SOP keyboard');
    await p.locator('#line-qty').focus();
    await p.keyboard.press('Tab');
    check('SOP ' + shell + ' quantity tabs to price', await p.locator('#line-rate').evaluate(n => n === document.activeElement), {id});
    await p.keyboard.press('Enter');
    await p.locator('#line-dialog').waitFor({state:'hidden'});
    check('SOP ' + shell + ' Enter adds exactly one unsaved row', await p.locator('#quote-lines tr').count() === 1 && (await count('invoice_item',where)) === 0, {id});
    await save();
    check('SOP ' + shell + ' Save persists the keyboard row once', (await count('invoice_item',where)) === 1, {id});
    await item('SOP double-click');
    await p.locator('#apply-line').dblclick();
    check('SOP ' + shell + ' double-click adds only one further row', await p.locator('#quote-lines tr').count() === 2, {id});
    await save();
    check('SOP ' + shell + ' both rows persist exactly once', (await count('invoice_item',where)) === 2, {id});
    for (const selector of ['#customer-select','#quote-lines [data-cell=qty]','#quote-lines [data-cell=tax]','#product-search']) {
        await p.locator(selector).first().press('/');
        check(shell + ' slash focuses invoice search from ' + selector, await p.locator('#product-search').evaluate(n => n === document.activeElement), {id});
    }
    await p.keyboard.press('Escape');
    check(shell + ' no redundant row Details label', await p.locator('#quote-lines .details-action').count() === 0, {id});
    const icons = await p.locator('#sales-invoice-workspace svg:not(.svg-bank)').evaluateAll(nodes => nodes.filter(n => n.clientWidth && n.clientHeight).every(n => {
        const v = n.viewBox.baseVal, b = n.getBBox();
        return v.width === 24 && v.height === 24 && b.x >= 0 && b.y >= 0 && b.x+b.width <= 24 && b.y+b.height <= 24;
    }));
    check(shell + ' complete SVG icons fit their viewports', icons, {id});
};
