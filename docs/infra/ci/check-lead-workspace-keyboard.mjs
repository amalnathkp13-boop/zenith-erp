import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

// Execute the shipped enhancement while qapps mounts a wrapper before its children.
const source = readFileSync(new URL('../../../component/zenith-erp-app/screen/zenithstatic/js/lead-workspace.js', import.meta.url), 'utf8');
let showPanel = true, closeReady = false, linkReady = false, observer;
const events = new Map(), storage = new Map([['zlwReturnLead', 'lead-1']]);
const focus = [], close = { isConnected: true, focus() { focus.push('close'); } };
const link = { isConnected: true, focus() { focus.push('lead'); } };
const panel = {
    isConnected: true, style: { setProperty() {} }, classList: { add() {} }, setAttribute() {},
    querySelector() { return closeReady ? close : null; },
};
const row = { dataset: { leadId: 'lead-1' }, querySelector() { return linkReady ? link : null; } };
const root = {
    querySelector() { return showPanel ? panel : null; }, querySelectorAll() { return [row]; },
    getBoundingClientRect() { return { right: 1440, width: 1100 }; },
};
const document = {
    body: {}, getElementById() { return root; }, querySelector() { return null; }, querySelectorAll() { return []; },
    addEventListener(name, handler) { events.set(name, handler); },
};
const window = { innerWidth: 1440, addEventListener() {} };
vm.runInNewContext(source, {
    window, document, innerHeight: 960,
    sessionStorage: { getItem: key => storage.get(key), removeItem: key => storage.delete(key) },
    MutationObserver: class { constructor(callback) { observer = callback; } observe() {} },
    requestAnimationFrame(callback) { callback(); },
}, { filename: 'lead-workspace.js' });
assert.deepEqual(focus, [], 'An incomplete wrapper cannot receive initial focus');
closeReady = true; observer();
assert.deepEqual(focus, ['close'], 'Focus reaches the close control when its child mounts');
observer();
assert.deepEqual(focus, ['close'], 'Later mutations do not steal focus');
closeReady = false;
assert.doesNotThrow(() => events.get('keydown')({ key: 'Escape', preventDefault() {} }), 'Escape tolerates a child being replaced');
showPanel = false; storage.set('zlwRestoreFocus', 'Y'); observer();
assert.deepEqual(focus, ['close'], 'A directory row may also mount before its link');
linkReady = true; observer();
assert.deepEqual(focus, ['close', 'lead'], 'Returning focus waits for the actual lead link');
assert.equal(storage.has('zlwRestoreFocus'), false);
observer();
assert.deepEqual(focus, ['close', 'lead'], 'Focus restoration happens once');
console.log('PASS: progressive record/header mounting, Escape during replacement, and one-time lead-link focus restoration');
