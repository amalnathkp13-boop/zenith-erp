// Exercise the production POS cart request helper with a delayed server response.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');

const source = fs.readFileSync(path.resolve(__dirname,
    '../../../component/zenith-erp-app/screen/zenithstatic/js/pos-terminal.js'), 'utf8');
const start = source.indexOf('function post(params, signal) {');
const end = source.indexOf('function payBtn(', start);
assert(start >= 0 && end > start, 'POS cart request helper must be present');
const helper = source.slice(start, end);

function makePost() {
    const requests = [];
    const fetch = (_url, options) => new Promise((resolve, reject) => {
        requests.push({
            action: new URLSearchParams(options.body).get('action'),
            signal: options.signal,
            finish: () => resolve({json: () => Promise.resolve({success:true})}),
            fail: reject
        });
    });
    const post = new Function('fetch', 'AbortSignal', 'URLSearchParams', 'SI', 'TO', 'SM', 'TK',
        'let cartRequest = null; ' + helper + '; return post;')(
        fetch, AbortSignal, URLSearchParams, 'SESSION', 'Y', 'Retail', 'TOKEN');
    return {post, requests};
}

const tick = () => new Promise(resolve => setImmediate(resolve));

test('slow refresh queues tax switch and clear cart in cashier order', async () => {
    const {post, requests} = makePost();
    let signalCount = 0;
    const refresh = post({action:'refresh'});
    const tax = post({action:'toggleTax', taxOn:'N'}, () => { signalCount++; return AbortSignal.timeout(1000); });
    const clear = post({action:'clearCart'});
    assert.deepEqual(requests.map(r => r.action), ['refresh']);
    assert.equal(signalCount, 0, 'queued request timeout starts when sent');

    requests[0].finish(); await refresh; await tick();
    assert.deepEqual(requests.map(r => r.action), ['refresh', 'toggleTax']);
    assert.equal(signalCount, 1);
    requests[1].finish(); await tax; await tick();
    assert.deepEqual(requests.map(r => r.action), ['refresh', 'toggleTax', 'clearCart']);
    requests[2].finish(); await clear;
});

test('a failed refresh does not discard the next cashier action', async () => {
    const {post, requests} = makePost();
    const refresh = post({action:'refresh'});
    const hold = post({action:'holdSale', transactionId:'DRAFT'});
    requests[0].fail(new Error('Connection stalled'));
    await assert.rejects(refresh, /Connection stalled/);
    await tick();
    assert.deepEqual(requests.map(r => r.action), ['refresh', 'holdSale']);
    requests[1].finish(); await hold;
});
