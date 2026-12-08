import puppeteer from 'puppeteer';
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { establishSession } from '../../infra/ci/session.mjs';

// Mutation tests must only run in the disposable CI stack. Its database is removed at teardown.
assert.equal(process.env.CRM_INSIGHTS_DISPOSABLE, '1');
const base = 'http://127.0.0.1:8080';
const output = process.env.CRM_INSIGHTS_OUTPUT;
assert.ok(output);
await mkdir(output, { recursive: true });
const browser = await puppeteer.launch({ headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
const results = [];
const name = 'CITest CRM audience ' + Date.now();
const rule = 'CITest CRM workflow ' + Date.now();
try {
    const page = await browser.newPage();
    await establishSession(page, base, 'john.doe', 'moqui');
    async function visit(surface, screen, query = '') {
        const response = await page.goto(`${base}/${surface}/zenith/Crm/${screen}${query}`, { waitUntil: 'networkidle2', timeout: 60000 });
        assert.equal(response.status(), 200);
        await page.waitForSelector('#crm-' + screen.toLowerCase() + '-workspace', { timeout: 45000 });
        const text = await page.$eval('body', el => el.innerText);
        assert.doesNotMatch(text, /Error rendering|freemarker\.core|ScreenRenderException|java\.lang\.|Template Error|FTL stack trace|Failed at:/);
        return text;
    }
    async function postForm(id, fields) {
        const result = await page.evaluate(async (id, fields) => {
            const form = document.getElementById(id) || document.querySelector(`form[name="${id}"]`);
            if (!form) throw new Error('Missing form ' + id);
            const data = new FormData(form);
            Object.entries(fields).forEach(([key, value]) => data.set(key, value));
            const response = await fetch(form.action, { method: 'POST', body: data, credentials: 'same-origin' });
            return { status: response.status, text: await response.text() };
        }, id, fields);
        assert.equal(result.status, 200);
        assert.doesNotMatch(result.text, /Error rendering|freemarker\.core|ScreenRenderException|java\.lang\.|Field cannot be empty/);
        return result;
    }

    await visit('apps', 'Segments');
    assert.equal(await page.$$eval('a.zrw-list-row', rows => rows.length), 25);
    await visit('apps', 'Segments', '?isActive=N');
    assert.equal(await page.$$eval('a.zrw-list-row', rows => rows.length), 0);
    await visit('apps', 'Segments', '?isActive=Y');
    assert.equal(await page.$eval('a.zrw-list-row', link => new URL(link.href).searchParams.get('isActive')), 'Y');
    await visit('apps', 'Segments', '?segmentPage=1');
    assert.equal(await page.$$eval('a.zrw-list-row', rows => rows.length), 3);
    await visit('apps', 'Segments');
    await postForm('CreateSegmentForm', { segmentName: name, segmentTypeEnumId: 'CstStatic' });
    await visit('apps', 'Segments', '?segmentSearch=' + encodeURIComponent(name));
    assert.equal(await page.$$eval('a.zrw-list-row', rows => rows.length), 1);
    const detail = await page.$eval('a.zrw-list-row', el => el.href);
    const segmentId = new URL(detail).searchParams.get('selectedSegmentId');
    assert.ok(segmentId);
    const duplicate = await postForm('CreateSegmentForm', { segmentName: name.toUpperCase(), segmentTypeEnumId: 'CstStatic' });
    assert.match(duplicate.text, /A segment with that name already exists/);
    await visit('apps', 'Segments', '?segmentSearch=' + encodeURIComponent(name) + '&segmentType=CstDynamic');
    assert.equal(await page.$$eval('a.zrw-list-row', rows => rows.length), 0);
    results.push('Segment creation, case-insensitive duplicate rejection, search and type filter');

    for (const surface of ['apps', 'qapps']) {
        await visit(surface, 'Segments', '?segmentSearch=' + encodeURIComponent(name));
        for (const format of ['csv', 'xlsx']) {
            const href = await page.$$eval('a[href*="exportList"]', (links, format) => links.find(link => new URL(link.href).searchParams.get('format') === format)?.href, format);
            assert.ok(href, 'Native export remains available');
            assert.equal(new URL(href).searchParams.get('segmentSearch'), name);
            const exported = await page.evaluate(async href => {
                const response = await fetch(href);
                const bytes = new Uint8Array(await response.arrayBuffer());
                return {status: response.status, text: new TextDecoder().decode(bytes), signature: [...bytes.slice(0,2)]};
            }, href);
            assert.equal(exported.status, 200);
            if (format === 'csv') {
                assert.ok(exported.text.includes(name));
                assert.ok(!exported.text.includes('CITest page audience'));
                assert.ok(!exported.text.includes('CITest private tenant B audience'));
            } else assert.deepEqual(exported.signature, [80,75]);
        }
        await visit(surface, 'Segments', '?segmentSearch=' + encodeURIComponent(name) + '&selectedSegmentId=' + encodeURIComponent(segmentId));
        await page.waitForSelector('#SegmentWorkspaceDetail[role="dialog"]');
        assert.equal(await page.$eval('#SegmentWorkspaceDetail h3', el => el.textContent), name);
        await page.keyboard.press('Escape');
        await page.waitForFunction(() => !document.getElementById('SegmentWorkspaceDetail'));
        assert.equal(new URL(page.url()).searchParams.get('segmentSearch'), name);
        const otherTenant = await visit(surface, 'Segments', '?selectedSegmentId=CITEST_SRW_B');
        assert.equal(await page.$('#SegmentWorkspaceDetail'), null);
        assert.ok(!otherTenant.includes('CITest private tenant B audience'));

        await visit(surface, 'Reports', '?period=90');
        const selectedPeriod = await page.$eval('#ReportFilters [name="period"]', el => el.value);
        assert.equal(selectedPeriod, '90');
        assert.equal(await page.$$eval('#crm-reports-workspace .zrw-summary article', els => els.length), 4);
        await visit(surface, 'Reports', '?period=all');
        assert.equal(await page.$eval('#crm-reports-workspace .zrw-summary article:first-child strong', el => el.textContent), '1');
        const reportText = await page.$eval('#crm-reports-workspace', el => el.innerText);
        assert.ok(reportText.includes('INR 100.00') && reportText.includes('USD 200.00'));
        assert.deepEqual(await page.$$eval('#crm-reports-workspace .zrw-key-value', rows => rows.map(row => [row.querySelector('span').textContent, row.querySelector('strong').textContent])), [['Task','1']]);
        if (surface === 'apps') {
            await postForm('SaveReportFilter', { filterName: 'CITest 90-day view', screenName: 'Reports', period: '90' });
            await visit(surface, 'Reports');
            const saved = await page.$$eval('a', links => links.find(el => el.textContent.trim() === 'CITest 90-day view')?.href);
            assert.ok(saved);
            assert.equal(new URL(saved).searchParams.get('period'), '90');
        }
        await visit(surface, 'Workflows', '?newRule=Y');
        assert.equal(await page.$eval('#SaveStageWorkflow [name="isActive"]', el => el.value), 'N');
        if (surface === 'apps') {
            await postForm('SaveStageWorkflow', { triggerId: 'lead-created', taskSubject: rule, daysUntilDue: '2', isActive: 'N' });
            await visit(surface, 'Workflows');
            const rowText = await page.$$eval('.zrw-list-row', (rows, name) => rows.find(row => row.textContent.includes(name))?.textContent, rule);
            assert.match(rowText, /Paused/);
            const enabled = await page.evaluate(async name => {
                const row = [...document.querySelectorAll('.zrw-list-row')].find(row => row.textContent.includes(name));
                const form = row.querySelector('form');
                const data = new FormData(form);
                data.set('isActive', 'Y');
                return (await fetch(form.action, { method: 'POST', body: data, credentials: 'same-origin' })).status;
            }, rule);
            assert.equal(enabled, 200);
            await visit(surface, 'Workflows');
            assert.match(await page.$$eval('.zrw-list-row', (rows, name) => rows.find(row => row.textContent.includes(name))?.textContent, rule), /Enabled/);
        }
        for (const screen of ['Segments', 'Reports', 'Workflows']) {
            await visit(surface, screen);
            for (const width of [390, 768, 1440]) {
                await page.setViewport({ width, height: 1000 });
                const dimensions = await page.$eval('.zrw-layout', el => ({ width: el.getBoundingClientRect().width, parent: el.parentElement.getBoundingClientRect().width }));
                assert.ok(dimensions.width <= dimensions.parent + 2, `${surface} ${screen} layout overflow at ${width}`);
                await page.screenshot({ path: `${output}/${surface}-${screen}-${width}.png`, fullPage: true });
            }
        }
        results.push(`${surface}: filtered CSV/XLSX, details/Escape, tenant isolation, report filter, paused-rule default, three responsive layouts`);
    }
    results.push('Saved 90-day report view and workflow enable persisted on reload');
    console.log('PASS CRM insights: ' + results.join('\nPASS '));
} catch (error) {
    const pages = await browser.pages();
    const page = pages.at(-1);
    if (page) {
        await page.screenshot({ path: output + '/failure.png', fullPage: true }).catch(() => {});
        await writeFile(output + '/failure.html', await page.content());
    }
    throw error;
} finally {
    await writeFile(output + '/results.json', JSON.stringify(results, null, 2));
    await browser.close();
}
