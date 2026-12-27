import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer';
import { establishSession } from './session.mjs';

const base = (process.argv[2] || 'http://127.0.0.1:8080').replace(/\/$/, '');
const endpoint = new URL(base);
assert(endpoint.protocol === 'http:' && endpoint.port === '8080' &&
    ['127.0.0.1', 'localhost'].includes(endpoint.hostname) && base === endpoint.origin,
'CRM dashboard fixtures require the disposable loopback port 8080');

const composeFile = process.env.COMPOSE_FILE || process.env.COMPOSE ||
    fileURLToPath(new URL('docker-compose.staging.yml', import.meta.url));
const compose = ['compose', '-f', composeFile];
const [db] = JSON.parse(execFileSync('docker', [...compose, 'config', '--format', 'json'], { encoding: 'utf8' }).trim())
    .services.db.tmpfs || [];
assert.equal(db, '/var/lib/postgresql/data', 'CRM dashboard fixtures require the disposable staging database');
const artifactDir = process.env.CRM_DASHBOARD_ARTIFACT_DIR || mkdtempSync(join(tmpdir(), 'crm-dashboard-report-'));
mkdirSync(artifactDir, { recursive: true });

function fixture(name) {
    execFileSync('docker', [...compose, 'exec', '-T', 'db', 'psql', '-U', 'moqui', '-d', 'moqui', '-v', 'ON_ERROR_STOP=1'], {
        input: readFileSync(new URL('seed/' + name + '.sql', import.meta.url)),
        stdio: ['pipe', 'inherit', 'inherit'],
    });
}

const start = '2025-03-20', end = '2025-03-21';
const range = (from, to = from) => ({ period: 'custom', startDate: from, endDate: to });
const dashboard = '.zcrm-dashboard';
const metric = '.zcrm-dashboard-metrics .zcrm-metric[data-metric]';
const titles = ['newLeads', 'activeDeals', 'wonDeals', 'overdue'];
const renderError = /Error rendering|Exception running|ScreenRenderException|Internal Server Error/;
const widths = [390, 768, 1024, 1440];
const seller = ['citest.crmreport.owner', 'moqui'];

async function open(page, path, selector = dashboard) {
    const response = await page.goto(base + path, { waitUntil: 'domcontentloaded' });
    assert.equal(response?.status(), 200, path);
    await page.waitForSelector(selector);
    if (path.startsWith('/qapps/')) {
        await page.waitForFunction(() => document.documentElement.classList.contains('zq-nav-ready'));
    }
    assert.doesNotMatch(await page.$eval('body', element => element.innerText), renderError, path);
}

function checkRange(url, expected) {
    for (const [key, value] of Object.entries(expected)) {
        assert.equal(url.searchParams.get(key), value, url.href);
    }
}

async function checkMetrics(page, values) {
    // Reloaded Quasar markup exists before the workspace becomes visible.
    await page.waitForFunction(selector => {
        const root = document.querySelector(selector);
        return root && root.innerText.trim().length > 0;
    }, {}, dashboard);
    const error = await page.$(dashboard + ' .zcrm-error');
    assert(!error, error ? await error.evaluate(element => element.innerText) : '');
    const metrics = await page.$$eval(metric, cards => cards.map(card => [
        card.dataset.metric,
        card.querySelector('.zcrm-kpi-value')?.textContent.trim(),
    ]));
    assert.deepEqual(metrics, titles.map((title, index) => [title, String(values[index])]));
}

function checkRows(content, included, excluded, description) {
    for (const name of included) assert(content.includes('CI report ' + name), description + ' should contain ' + name);
    for (const name of excluded) assert(!content.includes('CI report ' + name), description + ' should omit ' + name);
}

async function checkExports(page, expected, included, excluded) {
    const hrefs = await page.$$eval('.zcrm-page a[href*="exportList"]', links => links.map(link => link.href));
    for (const format of ['csv', 'xlsx']) {
        const url = hrefs.map(href => new URL(href)).find(candidate => candidate.searchParams.get('format') === format);
        assert(url, 'Visible ' + format + ' export link for ' + page.url());
        assert.equal(url.origin, base, url.href);
        checkRange(url, expected);
        const result = await page.evaluate(async href => {
            const response = await fetch(href);
            return { status: response.status, type: response.headers.get('content-type'),
                data: Array.from(new Uint8Array(await response.arrayBuffer())) };
        }, url.href);
        assert.equal(result.status, 200, url.href);
        const data = Buffer.from(result.data);
        let contents;
        if (format === 'csv') {
            assert.match(result.type, /^text\/csv/);
            contents = data.toString('utf8');
        } else {
            assert.match(result.type, /^application\/vnd\.openxmlformats-officedocument\.spreadsheetml\.sheet/);
            const filename = join(artifactDir, 'download.xlsx');
            writeFileSync(filename, data);
            try {
                contents = execFileSync('unzip', ['-p', filename, 'xl/worksheets/sheet1.xml'], { encoding: 'utf8' });
            } finally {
                rmSync(filename);
            }
        }
        checkRows(contents, included, excluded, url.href);
    }
}

async function drillDown(page, surface, filter, expected, included, excluded) {
    const hrefs = await page.$$eval(dashboard + ' a[href]', links => links.map(link => link.href));
    const url = hrefs.map(href => new URL(href)).find(candidate =>
        candidate.pathname.endsWith('/Crm/' + filter.screen) &&
        Object.entries(filter.parameters).every(([key, value]) => candidate.searchParams.get(key) === value));
    assert(url, JSON.stringify(filter));
    assert.equal(url.origin, base, url.href);
    assert.equal(url.pathname, '/' + surface + '/zenith/Crm/' + filter.screen, url.href);
    checkRange(url, { ...expected, dashboardRange: 'Y' });
    if (filter.screen === 'Activities') {
        assert.equal(url.searchParams.get('dashboardDue'), 'Y');
        assert.match(url.searchParams.get('asOf') || '', /^\d{13}$/);
    }
    const destinationRoot = {
        Leads: '.zcrm-leads-directory',
        Pipeline: '.zcrm-reference-metrics',
        Activities: '.zcrm-reference-list',
    };
    await open(page, url.pathname + url.search, destinationRoot[filter.screen]);
    await page.waitForFunction(names => names.every(name =>
        document.querySelector('.zcrm-page')?.innerText.includes('CI report ' + name)), {}, included);
    const content = await page.$eval('.zcrm-page', element => element.innerText);
    checkRows(content, included, excluded, url.href);
    return url;
}

async function applyHeaderFilter(page, form, field, value) {
    await page.evaluate(() => document.querySelectorAll('details.zlw-advanced-directory, details.zpw-advanced, details.zaw-advanced').forEach(element => { element.open = true; }));
    // Leads retains an unenhanced advanced directory; Activities/Pipeline use list chrome.
    // Re-resolve either trigger while Quasar hydrates instead of retaining a stale handle.
    await page.locator(() => [...document.querySelectorAll(
        document.querySelector('.zlw-advanced-directory')
            ? '.zlw-advanced-directory button' : '.zcrm-page .zlc-toolbar button')].find(button =>
        button.getBoundingClientRect().width > 0 && button.getBoundingClientRect().height > 0 &&
        /(?:Saved Finds|Find Options)$/.test(button.innerText.trim()))).click();
    const dialog = '#' + form + '_hdialog, [role="dialog"]';
    const input = ':is(' + dialog + ') input[name="' + field + '"]';
    // Once open, the Quasar dialog moves focus to its first control, "Clear Parameters". Typing before
    // that sends a space to the button, which clears every filter. Wait until the form has focus.
    await page.waitForFunction(selector => {
        const form = document.querySelector(selector)?.closest('form');
        return form && (!form.closest('.q-dialog') || form.contains(document.activeElement));
    }, {}, input);
    await page.locator(input).fill(value);
    await page.locator(':is(' + dialog + ') button#' + form + '_header_submitButton').click();
    await page.waitForFunction((column, filter) => [...document.querySelectorAll('.zcrm-page a[href*="exportList"]')]
        .some(link => new URL(link.href).searchParams.get(column) === filter), {}, field, value);
}

async function checkShell(page, surface) {
    const ids = surface === 'qapps'
        ? ['#zq-sidebar', '#zq-subnav', '#zq-ownerview', '#zq-search-input', '.q-header']
        : ['#z-sidebar', '#z-subnav', '#z-ownerview', '#z-search-input', '#top', '#footer'];
    for (const selector of ids) {
        await page.waitForSelector(selector);
        const count = await page.$$eval(selector, elements => elements.filter(element => !element.closest('.zcrm-dashboard')).length);
        assert.equal(count, 1, surface + ' shared shell ' + selector);
    }
    const subnav = surface === 'qapps' ? '#zq-subnav' : '#z-subnav';
    assert(await page.$(subnav + ' a[href*="/Crm/Leads"]'), surface + ' CRM tabs remain available');
}

async function runSurface(page, surface) {
    const route = '/' + surface + '/zenith/Crm/Dashboard';
    const activeRange = range(start, end);
    const custom = route + '?' + new URLSearchParams(activeRange);
    await page.setViewport({ width: 1440, height: 960 });
    await open(page, route);
    await page.click('.zcrm-dashboard-periods a[href$="?period=week"]');
    await page.waitForSelector(dashboard + '[data-period="week"]');
    assert.equal(new URL(page.url()).searchParams.get('period'), 'week');
    await page.click('.zcrm-dashboard-date summary');
    const form = '#crm-dashboard-range';
    await page.$eval(form, (formElement, dates) => {
        formElement.elements.startDate.value = dates.startDate;
        formElement.elements.endDate.value = dates.endDate;
    }, activeRange);
    await page.click(form + ' button[type="submit"]');
    await page.waitForFunction(dates => {
        const params = new URLSearchParams(location.search);
        return Object.entries(dates).every(([key, value]) => params.get(key) === value);
    }, {}, activeRange);
    await page.waitForSelector(dashboard + '[data-period="custom"]');
    await checkMetrics(page, [2, 2, 1, 1]);

    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForSelector(dashboard + '[data-period="custom"]');
    await checkMetrics(page, [2, 2, 1, 1]);
    const dates = await page.$eval(form, element => [element.elements.startDate.value, element.elements.endDate.value]);
    assert.deepEqual(dates, [start, end], 'Custom range survives browser reload');

    const pageText = await page.$eval(dashboard, element => element.innerText);
    assert(!pageText.includes('Other tenant'));
    assert.match(pageText, /Up 1 from the 2 days before/);
    assert.match(pageText, /900\.75/);
    assert.match(pageText, /350\.75/);
    assert(await page.$('.zcrm-dashboard-recent [data-record-id="CIRPT_D_WON"]'));
    assert.equal(await page.$('.zcrm-dashboard-recent [data-record-id="CIRPT_D_NEXT"]'), null);
    const evidence = await page.$$eval('.zcrm-insight-evidence', elements => elements.map(element => element.innerText));
    assert(evidence.some(value => /1 of 2 became customers/.test(value)), evidence.join('\n'));
    assert.match(pageText, /50% of new leads became customers/);
    const stages = await page.$$eval('.zcrm-dashboard-stage[data-stage-id]', rows => rows.map(row => ({
        id: row.dataset.stageId,
        label: row.innerText,
        count: row.querySelector('.zcrm-stage-count').textContent.trim(),
        value: row.querySelector('.zcrm-stage-value').textContent.trim(),
    })));
    const number = numericText => Number(numericText.replace(/[^\d.]/g, ''));
    assert.equal(stages.reduce((total, stage) => total + number(stage.count), 0), 2);
    assert.equal(stages.reduce((total, stage) => total + number(stage.value), 0), 350.75);
    assert(stages.every(stage => !['SoClosedWon', 'SoClosedLost'].includes(stage.id)));
    const negotiated = stages.find(stage => stage.id === 'SoNegotiation');
    assert.match(negotiated.label, /CI report Renamed stage/);
    assert.equal(number(negotiated.value), 250.50);
    assert.equal(stages[0].id, 'SoNegotiation', 'Configured stage order is applied');
    const actionUrls = await page.$$eval('.zcrm-dashboard-quick a', links => links.map(link => new URL(link.href)).map(url =>
        url.pathname + ':' + url.searchParams.get('_openDialog')));
    assert.deepEqual(actionUrls, [
        '/' + surface + '/zenith/Crm/Leads:NewLeadDialog',
        '/' + surface + '/zenith/Crm/Activities:ScheduleActivityDialog',
        '/' + surface + '/zenith/Crm/Pipeline:NewOppDialog',
        '/' + surface + '/zenith/Contacts/FindContact:NewPersonDialog',
    ]);

    console.log('/' + surface + ' exact KPIs, date persistence and calculation evidence passed');
    for (const width of widths) {
        await page.setViewport({ width, height: 960 });
        await checkShell(page, surface);
        const columns = width > 1180 ? 4 : 2;
        await page.waitForFunction(expected => {
            const metrics = document.querySelector('.zcrm-dashboard-metrics');
            if (!metrics) return false;
            const style = getComputedStyle(metrics);
            return style.display === 'grid' && style.gridTemplateColumns.split(/\s+/).length === expected;
        }, {}, columns);
        // The shared drawer animates its layout after resizing from desktop to mobile.
        await page.evaluate(async () => {
            await document.fonts.ready;
            await Promise.all(document.getAnimations().filter(animation =>
                Number.isFinite(animation.effect?.getTiming().iterations))
                .map(animation => animation.finished.catch(() => {})));
        });
        const size = await page.$eval(dashboard, element => ({
            contentWidth: element.clientWidth,
            scrollWidth: element.scrollWidth,
            viewport: document.documentElement.clientWidth,
            right: element.getBoundingClientRect().right,
        }));
        assert(size.contentWidth > 0 && size.scrollWidth <= size.contentWidth + 1 && size.right <= size.viewport + 1,
            surface + ' CRM dashboard overflows at ' + width + 'px ' + JSON.stringify(size));
        await page.screenshot({ path: join(artifactDir, surface + '-' + width + '.png'), fullPage: true });
    }

    console.log('/' + surface + ' responsive widths and shared shells passed');

    const filters = [
        ['Leads', { cohort: 'created' }, ['First lead', 'Last lead'], ['Prior lead', 'Next lead', 'Other tenant lead']],
        ['Pipeline', { cohort: 'open' }, ['Open deal', 'Hidden stage deal'], ['Won deal', 'Lost deal', 'Next deal', 'Other tenant deal']],
        ['Pipeline', { cohort: 'open', stageName: 'SoNegotiation' }, ['Hidden stage deal'], ['Open deal', 'Won deal', 'Lost deal', 'Other tenant deal']],
        ['Pipeline', { cohort: 'recent' }, ['Open deal', 'Hidden stage deal', 'Won deal', 'Lost deal'], ['Next deal', 'Other tenant deal']],
        ['Pipeline', { cohort: 'potential' }, ['Hidden stage deal'], ['Open deal', 'Won deal', 'Lost deal', 'Other tenant deal']],
        ['Pipeline', { cohort: 'won' }, ['Won deal'], ['Open deal', 'Lost deal', 'Other tenant deal']],
        ['Activities', { view: 'overdue' }, ['Overdue task'], ['Completed task', 'Next task', 'Other tenant task']],
    ];
    for (const [screen, parameters, included, excluded] of filters) {
        await open(page, custom);
        const destination = await drillDown(page, surface, { screen, parameters }, activeRange, included, excluded);
        const continued = { ...activeRange, ...parameters, dashboardRange: 'Y' };
        if (screen === 'Leads') {
            const unassignedIncluded = ['First lead'];
            const unassignedExcluded = [...excluded, 'Last lead'];
            // Existing dashboard/bookmarked URLs retain the legacy ownership contract.
            const legacyUrl = new URL(destination);
            legacyUrl.searchParams.set('ownership', 'unassigned');
            await open(page, legacyUrl.pathname + legacyUrl.search, '.zcrm-leads-directory');
            checkRange(new URL(page.url()), { ...continued, ownership: 'unassigned' });
            assert.equal(await page.$eval('.zlw-filters select[name="workspaceView"]', element => element.value), 'unassigned');
            checkRows(await page.$eval('.zcrm-page', element => element.innerText),
                unassignedIncluded, unassignedExcluded, page.url());
            await checkExports(page, { ...continued, ownership: 'unassigned', workspaceView: 'unassigned' },
                unassignedIncluded, unassignedExcluded);

            // The GET form represents the dashboard range as explicit custom dates,
            // allowing a later period change without a stale dashboardRange override.
            const workspaceRange = { ...continued, dashboardRange: null };
            await open(page, destination.pathname + destination.search, '.zcrm-leads-directory');
            await page.select('.zlw-filters select[name="workspaceView"]', 'unassigned');
            await page.waitForFunction(() => new URL(location.href).searchParams.get('workspaceView') === 'unassigned');
            await page.waitForSelector('.zcrm-leads-directory a[href*="exportList"][href*="workspaceView=unassigned"]');
            // Reloaded Quasar markup exists before its rows become visible.
            await page.waitForFunction(() => document.querySelector('.zcrm-page')?.innerText.includes('CI report First lead'));
            checkRange(new URL(page.url()), workspaceRange);
            checkRows(await page.$eval('.zcrm-page', element => element.innerText),
                unassignedIncluded, unassignedExcluded, page.url());
            await applyHeaderFilter(page, 'LeadListForm', 'firstName', 'CI report First lead');
            checkRows(await page.$eval('.zcrm-page', element => element.innerText),
                unassignedIncluded, unassignedExcluded, page.url());
            await checkExports(page, { ...workspaceRange, workspaceView: 'unassigned', firstName: 'CI report First lead' },
                unassignedIncluded, unassignedExcluded);
        }
        if (screen === 'Pipeline' && parameters.cohort === 'open' && !parameters.stageName) {
            await page.type('.zpw-filters input[name="searchText"]', 'Open deal');
            await page.click('.zpw-filters .zpw-toolbar-main > button[type="submit"]');
            await page.waitForFunction(() => document.querySelector('.zcrm-page')?.innerText.includes('CI report Open deal')
                && !document.querySelector('.zcrm-page')?.innerText.includes('CI report Hidden stage deal'));
            await checkExports(page, { ...continued, dashboardRange: 'N', searchText: 'Open deal' }, ['Open deal'], [...excluded, 'Hidden stage deal']);
        }
        if (screen === 'Activities') {
            await applyHeaderFilter(page, 'ActivityListForm', 'subject', 'CI report Overdue task');
            checkRows(await page.$eval('.zcrm-page', element => element.innerText), included, excluded, page.url());
            await checkExports(page, { ...continued, dashboardDue: 'Y', asOf: destination.searchParams.get('asOf'),
                subject: 'CI report Overdue task' }, included, excluded);
        }
        if (screen === 'Activities') {
            await page.click('.zaw-row[data-activity-id="CIRPT_A_OVER"]');
            await page.waitForSelector('#ActivityWorkspaceDrawer');
            await page.waitForFunction(() => document.querySelector('#ActivityWorkspaceDrawer')?.contains(document.activeElement));
            await page.keyboard.press('Escape');
            await page.waitForFunction(() => !document.getElementById('ActivityWorkspaceDrawer'));
            // Escape follows a link; drawer absence also occurs while the next document parses.
            await page.waitForSelector('.zaw-filters select[name="activityType"]');
            await page.select('.zaw-filters select[name="activityType"]', 'Email');
            await page.waitForSelector('.zaw-empty');
            assert.match(await page.$eval('.zaw-count', el => el.innerText), /^0 activities/);
            await page.screenshot({path:join(artifactDir, surface+'-activities-empty.png'), fullPage:true});
            await open(page, destination.pathname + destination.search, '.zaw-panel');
            await page.screenshot({path:join(artifactDir, surface+'-activities-timeline.png'), fullPage:true});
            await page.click('.zaw-panel-head nav a:last-child');
            await page.waitForFunction(() => new URL(location.href).searchParams.get('activityLayout') === 'agenda');
            assert.equal(await page.$$eval('.zaw-state', els => els.some(el => /Completed|Cancelled/.test(el.innerText))), false);
        }
        console.log('/' + surface + ' ' + screen + ' drill-down and filter parity passed ' + JSON.stringify(parameters));
    }

    // "All Time" links carry no dates and must list everything the card counted.
    for (const [card, screen, count] of [['newLeads', 'Leads', '.zlw-view small'], ['activeDeals', 'Pipeline', '.zpw-toolbar-top small']]) {
        await open(page, route + '?period=all');
        const value = await page.$eval('.zcrm-metric[data-metric="' + card + '"] .zcrm-kpi-value', element => element.textContent.trim());
        const link = new URL(await page.$eval('.zcrm-metric[data-metric="' + card + '"] a', element => element.href));
        assert.equal(link.pathname, '/' + surface + '/zenith/Crm/' + screen, link.href);
        await open(page, link.pathname + link.search, count);
        assert.equal(Number.parseInt(await page.$eval(count, element => element.textContent), 10), Number(value), link.href);
        assert.equal(await page.$('.zcrm-page .zcrm-error'), null, link.href);
    }
    console.log('PASS /' + surface + ' All Time dashboard links list every lead and open deal');

    const dialogs = [
        ['NewLeadDialog', 'New lead'],
        ['ScheduleActivityDialog', 'Schedule activity'],
        ['NewOppDialog', 'New deal'],
        ['NewPersonDialog', 'Add Person'],
    ];
    for (const [index, [id, title]] of dialogs.entries()) {
        await open(page, custom);
        const link = '.zcrm-dashboard-quick a:nth-child(' + (index + 1) + ')';
        await page.$eval(link, element => element.scrollIntoView({ block: 'center', behavior: 'instant' }));
        await page.waitForFunction(selector => {
            const element = document.querySelector(selector);
            if (!element) return false;
            const rect = element.getBoundingClientRect();
            const hit = document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2);
            return rect.width > 0 && rect.height > 0 && (hit === element || element.contains(hit));
        }, {}, link);
        // Locator click waits for a stable clickable bounding box after SPA hydration/scrolling.
        await page.locator(link).click();
        const selector = id === 'NewOppDialog' ? '.zpw-create' : (surface === 'apps' ? '#' + id : '[role="dialog"]');
        await page.waitForFunction((dialog, heading) =>
            [...document.querySelectorAll(dialog)].some(element => element.getBoundingClientRect().width > 0
                && element.innerText.includes(heading) && element.querySelector('input, textarea')
                && element.querySelector('button[type=submit]')), {}, selector, title);
    }

    console.log('/' + surface + ' quick action forms opened');

    const future = range('2035-03-20');
    await open(page, route + '?' + new URLSearchParams(future));
    assert(await page.$('.zcrm-dashboard-upcoming [data-record-id="CIRPT_A_UP"]'));
    await drillDown(page, surface, { screen: 'Activities', parameters: { view: 'upcoming' } },
        future, ['Upcoming task'], ['Overdue task', 'Other tenant task']);

    await open(page, route + '?' + new URLSearchParams(range('2025-04-12')));
    await checkMetrics(page, [0, 2, 0, 0]);
    const monetary = await page.$eval(metric + '[data-metric="activeDeals"]', element => element.innerText);
    assert.doesNotMatch(monetary, /420\.75/, 'Mixed currencies must never be added');
    assert.match(monetary, /USD 120\.25/);
    assert.match(monetary, /INR 300\.50/);

    await open(page, route + '?' + new URLSearchParams(range('2001-01-01')));
    await checkMetrics(page, [0, 0, 0, 0]);
    assert(await page.$(dashboard + ' .zcrm-empty'), 'No matching data has an explicit empty state');
    await open(page, route + '?' + new URLSearchParams(range('2025-02-30')));
    assert(await page.$(dashboard + ' .zcrm-error'), 'Invalid custom dates have an explicit error state');
    console.log('PASS /' + surface + ' fixture KPIs, stage totals, evidence, exact drill-downs, filtered exports, quick-action forms, empty state, and four responsive widths');
}

async function runScopedUser(browser) {
    const context = await browser.createBrowserContext();
    try {
        const page = await context.newPage();
        await establishSession(page, base, 'citest.crmreport', seller[1], '/apps/zenith/Crm/Dashboard');
        for (const surface of ['apps', 'qapps']) {
            await open(page, '/' + surface + '/zenith/Crm/Dashboard?' + new URLSearchParams(range(start, end)));
            assert.equal(await page.$eval(metric + '[data-metric="newLeads"] .zcrm-kpi-value', element => element.innerText.trim()), '2');
            const text = await page.$eval(dashboard, element => element.innerText);
            assert.doesNotMatch(text, /CI report (?:[A-Za-z ]+ deal|[A-Za-z ]+ task|Renamed stage)|350\.75|900\.75/);
            const urls = await page.$$eval(dashboard + ' a[href]', links => links.map(link => new URL(link.href).pathname));
            assert(urls.some(path => path.endsWith('/Crm/Leads')));
            assert(urls.every(path => !/\/(?:Pipeline|Activities|FindContact|EditOpportunity|ActivityDetail)$/.test(path)));
            const disabled = await page.$$eval('.zcrm-dashboard-quick button:disabled', buttons => buttons.map(button => button.innerText));
            assert.deepEqual(disabled, ['Add activity', 'Create deal', 'Add contact']);
        }
        console.log('PASS scoped CRM dashboard retains permitted leads and omits restricted deals, activities, contacts and actions');
    } finally {
        await context.close();
    }
}

let seeded = false;
let browser;
try {
    fixture('crm-dashboard-report');
    seeded = true;
    browser = await puppeteer.launch({
        headless: true,
        args: ['--no-sandbox', '--disable-dev-shm-usage'],
    });
    for (const surface of ['apps', 'qapps']) {
        const page = await browser.newPage();
        try {
            await establishSession(page, base, ...seller, '/apps/zenith/Crm/Dashboard');
            await runSurface(page, surface);
        } catch (error) {
            await page.screenshot({ path: join(artifactDir, surface + '-failure.png'), fullPage: true }).catch(() => {});
            error.message += ' at ' + page.url();
            throw error;
        } finally {
            await page.close();
        }
    }
    await runScopedUser(browser);
} finally {
    try {
        await browser?.close();
    } finally {
        if (seeded) fixture('crm-dashboard-report-cleanup');
        console.log('CRM dashboard screenshots: ' + artifactDir);
    }
}
