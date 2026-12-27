const path = require('node:path');

module.exports = async ({ a, base, check, q, out, sessionId, transactionId }) => {
    const page = await a.c.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    const snapshot = () => JSON.stringify({
        bill:q(`SELECT subtotal,total_tax_amount,grand_total,payable_amount,paid_amount,status_id FROM pos_transaction WHERE transaction_id='${transactionId}'`),
        items:q(`SELECT product_id,quantity,unit_price,line_total FROM pos_transaction_item WHERE transaction_id='${transactionId}' ORDER BY item_seq_id`),
        payments:q(`SELECT payment_id,payment_method,amount FROM pos_payment WHERE transaction_id='${transactionId}' ORDER BY payment_id`)
    });
    const before = snapshot();
    try {
        const query = new URLSearchParams({ sessionId, transactionId, searchTerm:'POS_QA_A_P18 & literal', taxOn:'Y' });
        const redirect = await a.c.request.get(base+'/qapps/zenith/pos/Terminal?'+query, { maxRedirects:0 });
        const destination = new URL(redirect.headers().location, base);
        check('legacy POS entry redirects before rendering checkout', redirect.status() === 302 &&
            destination.pathname === '/apps/zenith/pos/Terminal' && await redirect.text() === '');
        check('POS entry preserves session, cart and encoded search parameters',
            [...query].every(([key, value]) => destination.searchParams.get(key) === value));
        const fragment = await a.c.request.get(base+'/qapps/zenith/pos/Terminal.qvt?'+query,
            { headers:{ 'X-Requested-With':'XMLHttpRequest' } });
        const handoff = await fragment.json();
        check('legacy Quasar fragment requests a document navigation without a redirect loop',
            fragment.status() === 200 && handoff.redirectUrl === destination.pathname+destination.search && !handoff.screenUrl);
        const nativeFragment = await a.c.request.get(base+'/apps/zenith/pos/Terminal.qvt?'+query);
        check('native checkout background refresh remains an HTML fragment', nativeFragment.ok() &&
            !nativeFragment.headers()['content-type']?.includes('application/json') &&
            (await nativeFragment.text()).includes('id="cartInlineAddForm"'));
        const spaFragment = await a.c.request.get(base+'/apps/zenith/pos/Terminal.qvt?'+query,
            { headers:{ 'X-Requested-With':'XMLHttpRequest' } });
        check('Quasar component loading through the apps URL requests a native document',
            spaFragment.ok() && (await spaFragment.json()).redirectUrl === destination.pathname+destination.search);

        await page.route('**/zenithstatic/**', async route => {
            if (['stylesheet', 'script'].includes(route.request().resourceType()))
                await new Promise(resolve => setTimeout(resolve, 250));
            await route.continue();
        });
        await page.addInitScript(() => {
            window.billingLoadFrames = [];
            function sample() {
                const root = document.querySelector('#pos-terminal-root,#kb-wrap');
                if (root) {
                    const hit = document.elementFromPoint(30, 25);
                    // The /qapps "Loading workspace" cover ignores pointer events, so elementFromPoint sees through it to the
                    // hidden page. While it is painted the user sees neither the old layout nor billing: not a flash.
                    const cover = getComputedStyle(document.body, '::after');
                    const covered = cover.content.includes('Loading workspace') && cover.position === 'fixed';
                    const visible = covered || !!hit?.closest('#pos-terminal-root,#kb-wrap');
                    window.billingLoadFrames.push({ fixed:getComputedStyle(root).position === 'fixed', visible, covered,
                        ...(visible ? {} : { hit:hit?.tagName+'#'+hit?.id+'.'+hit?.className,
                            rect:root.getBoundingClientRect().toJSON(), display:getComputedStyle(root).display }) });
                }
                requestAnimationFrame(sample);
            }
            requestAnimationFrame(sample);
        });
        for (const screen of ['pos/Terminal', 'kot/KotBilling', 'pos/Kitchen/KotBilling']) {
            for (const shell of ['apps', 'qapps']) for (let visit = 0; visit < 2; visit++) {
                const response = await page.goto(`${base}/${shell}/zenith/${screen}?sessionId=${sessionId}&transactionId=${transactionId}`);
                const pos = screen === 'pos/Terminal';
                if (pos) {
                    await page.locator('#pos-terminal-root').waitFor();
                    await page.waitForFunction(() => window.__posTermJsActive === true, null, { timeout:30000 });
                }
                else await page.locator('#kb-wrap[data-ready=true]').waitFor();
                await page.waitForFunction(() => !document.documentElement.classList.contains('zq-shell-boot'), null, { timeout:30000 });
                await page.evaluate(() => new Promise(resolve => {
                    let count = 0;
                    function tick() { if (++count === 5) resolve(); else requestAnimationFrame(tick); }
                    requestAnimationFrame(tick);
                }));
                const frames = await page.evaluate(() => window.billingLoadFrames);
                check(`${shell} ${screen} visit ${visit+1} paints styled, visible billing throughout loading`,
                    response.ok() && frames.length >= 4 && !frames.at(-1).covered && frames.every(frame => frame.fixed && frame.visible),
                    { frames:frames.length, oldUiFrames:frames.filter(frame => !frame.fixed || !frame.visible).length,
                        unexpected:frames.filter(frame => !frame.fixed || !frame.visible).slice(0, 3) });
                if (pos) check('POS legacy and native visits use one native document',
                    new URL(page.url()).pathname === '/apps/zenith/pos/Terminal' && await page.locator('.q-layout').count() === 0);
                else check('KOT retains the requested shell and initialized checkout',
                    new URL(page.url()).pathname === `/${shell}/zenith/${screen}`);
            }
        }
        // Exercise the real SPA loader, including links from an already-open older tab.
        await page.goto(base+'/qapps/zenith/pos/Dashboard');
        await page.waitForFunction(() => !!window.moqui?.webrootVue && document.documentElement.classList.contains('zq-nav-ready'), null, { timeout:30000 });
        await page.evaluate(query => window.moqui.webrootVue.setUrl('/qapps/zenith/pos/Terminal?'+query), query.toString());
        await page.waitForURL('**/apps/zenith/pos/Terminal?**');
        await page.waitForFunction(() => window.__posTermJsActive === true, null, { timeout:30000 });
        check('legacy SPA programmatic entry reloads the native billing head', await page.locator('.q-layout').count() === 0 && await page.locator('#pos-terminal-root').count() === 1);
        if (out) await page.screenshot({ path:path.join(out, 'pos-billing-loaded.png') });
        check('billing entry leaves stored amounts, items and payments unchanged', snapshot() === before);
        check('POS and KOT billing loading has no JavaScript errors', errors.length === 0, { errors });
    } finally {
        await page.close();
    }
};
