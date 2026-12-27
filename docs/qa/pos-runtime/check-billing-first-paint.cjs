// Controlled first-paint regression using the production checkout CSS and screen link placement.
// No ERP database, customer records or billing writes. The live workflow is verified separately.
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const cp = require('node:child_process');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');

const root = path.resolve(__dirname, '../../..');
const baseline = process.env.BILLING_QA_BASELINE_REF;
const read = name => baseline
    ? cp.execFileSync('git', ['show', `${baseline}:${name}`], { cwd:root, encoding:'utf8', maxBuffer:8e6 })
    : fs.readFileSync(path.join(root, name), 'utf8');
const assets = 'component/zenith-erp-app/screen';
const manifest = read('component/zenith-erp-app/script/SharedAssets.groovy');
const bundle = manifest.match(/styles:\s*\["([^"]+)"/)[1];
const screens = {
    pos:read('component/zenith-erp-pos/screen/zenith/pos/Pos/Terminal.xml'),
    kot:read('component/zenith-erp-pos/screen/zenith/pos/Pos/Kitchen/KotBilling.xml')
};
const checkoutStyles = new Set(['pos-checkout.css', 'pos-variant-picker.css', 'pos-bill-history.css',
    'kot-grid.css', 'kot-list.css', 'kot-bill-history.css']);
const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    if (url.pathname.startsWith('/zenithstatic/')) {
        if (url.searchParams.has('slow')) await new Promise(resolve => setTimeout(resolve, 900));
        try {
            res.setHeader('Content-Type', url.pathname.endsWith('.css') ? 'text/css' : 'application/octet-stream');
            res.end(read(assets + url.pathname));
        } catch (_) { res.statusCode = 404; res.end(); }
        return;
    }
    const kind = url.searchParams.get('kind');
    const advanced = url.searchParams.get('layout') === 'advanced';
    const slow = url.searchParams.get('slow') === '1' ? '?slow=1' : '';
    // Reproduce links in the screen body if a regression moves critical CSS out of the head.
    const links = [...new Set([...screens[kind].matchAll(/href="(\/zenithstatic\/css\/[a-z-]+\.css)[^"]*"/g)]
        .map(match => match[1]).filter(name => checkoutStyles.has(path.basename(name))))];
    const bodyCss = links.map(name => `<link rel="stylesheet" href="${name}${slow}">`).join('');
    const content = kind === 'pos'
        ? `<div id="pos-terminal-root" class="pos-checkout-reference">${bodyCss}<script>document.body.classList.add('pos-mode-${advanced ? 'advanced' : 'normal'}')</script><div class="pos-header"><div class="nb-hrow">POS billing</div></div><div class="pos-main-layout"><div class="pos-cart">Bill items</div></div></div>`
        : `<div id="kb-wrap" class="kb-wrap${advanced ? ' kg-grid' : ''}">${bodyCss}<header class="nb-hrow">KOT billing</header><div class="kl-workspace"><section class="kb-panel">Bill items</section></div></div>`;
    const page = kind === 'kot'
        ? `<main class="q-page"><div><div class="z-pos-page">${content}</div></div></main>`
        : `<main class="z-pos-page">${content}</main>`;
    res.setHeader('Content-Type', 'text/html');
    res.end(`<!doctype html><html><head><meta charset="utf-8"><link rel="stylesheet" href="${bundle}${slow}"><style>body{margin:0}#legacy-shell{position:fixed;inset:0;background:#eee;z-index:1;padding:15px}</style></head><body class="${kind === 'pos' ? 'Terminal' : 'KotBilling'}"><div id="legacy-shell">Previous ERP layout</div>${page}</body></html>`);
});

(async () => {
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    let browser;
    const results = [];
    try {
        browser = await chromium.launch({ headless:true,
            executablePath:process.env.POS_QA_CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe' });
        for (const kind of ['pos', 'kot']) for (const layout of ['normal', 'advanced']) {
            for (const width of [1366, 390]) {
                const page = await browser.newPage({ viewport:{ width, height:768 } });
                // Fonts are immaterial to checkout placement; keep the regression entirely local.
                await page.route('https://**/*', route => route.fulfill({ status:200, body:'', contentType:'text/css' }));
                await page.addInitScript(() => {
                    window.billingPaintFrames = [];
                    function sample() {
                        const checkout = document.querySelector('#pos-terminal-root,#kb-wrap');
                        if (checkout) window.billingPaintFrames.push({ time:performance.now(),
                            oldUi:!!document.elementFromPoint(30, 25)?.closest('#legacy-shell') });
                        requestAnimationFrame(sample);
                    }
                    requestAnimationFrame(sample);
                });
                for (const slow of [1, 0]) {
                    await page.goto(`http://127.0.0.1:${server.address().port}/?kind=${kind}&layout=${layout}&slow=${slow}`,
                        { waitUntil:'domcontentloaded' });
                    await page.evaluate(() => new Promise(resolve => {
                        let frames = 0;
                        function tick() { if (++frames === 5) resolve(); else requestAnimationFrame(tick); }
                        requestAnimationFrame(tick);
                    }));
                    const result = await page.evaluate(() => {
                        const checkout = document.querySelector('#pos-terminal-root,#kb-wrap');
                        const rect = checkout.getBoundingClientRect();
                        return { frames:window.billingPaintFrames.length,
                            oldUiFrames:window.billingPaintFrames.filter(frame => frame.oldUi).length,
                            position:getComputedStyle(checkout).position, width:rect.width, height:rect.height,
                            visible:!!document.elementFromPoint(30, 25)?.closest('#pos-terminal-root,#kb-wrap') };
                    });
                    results.push({ kind, layout, width, slow, ...result });
                    assert.ok(result.frames >= 4, 'checkout must actually paint; hiding the page cannot pass');
                    assert.equal(result.position, 'fixed');
                    assert.equal(result.width, width);
                    assert.equal(result.height, 768);
                    assert.ok(result.visible, 'checkout must cover the previous shell');
                }
                await page.close();
            }
        }
        const flashes = results.filter(result => result.oldUiFrames > 0);
        console.log(JSON.stringify({ baseline:baseline || null, visits:results.length,
            frames:results.reduce((sum, row) => sum + row.frames, 0), flashes }, null, 2));
        assert.equal(flashes.length, 0, 'old layout was visible while checkout styles loaded');
    } finally {
        if (browser) await browser.close();
        await new Promise(resolve => server.close(resolve));
    }
})().catch(error => { console.error(error); process.exitCode = 1; });
