// Pure-logic tests for whatsapp-send.js (normalizePhone + build). No browser.
const assert = require('node:assert/strict');
const path = require('node:path');
// Load the helper as a CommonJS module (it self-exports under Node).
const ZWhats = require(path.resolve(__dirname,
  '../../../component/zenith-erp-app/screen/zenithstatic/js/whatsapp-send.js'));

// normalizePhone
assert.equal(ZWhats.normalizePhone('98XXXXXXXX'.replace(/X/g,'7')), '919877777777', '10-digit gets 91');
assert.equal(ZWhats.normalizePhone('+91 98777-77777'), '919877777777', 'strips +, space, dash');
assert.equal(ZWhats.normalizePhone('919877777777'), '919877777777', 'already prefixed kept');
assert.equal(ZWhats.normalizePhone('09877777777'), '919877777777', 'leading 0 (11-digit) stripped then 91');
assert.equal(ZWhats.normalizePhone('9877777777'), '919877777777', '10-digit unchanged');
assert.equal(ZWhats.normalizePhone('+919877777777'), '919877777777', '+91 form unchanged');
assert.equal(ZWhats.normalizePhone('0919877777777'), '0919877777777', '13-digit not mangled');
assert.equal(ZWhats.normalizePhone(''), null, 'empty -> null');
assert.equal(ZWhats.normalizePhone('123'), null, 'too short -> null');

// build: invoice
const inv = ZWhats.build('invoice', {store:'Maruthi', storeAddr:'Main St', storePhone:'044-1',
  no:'INV/7', date:'2026-11-29', amount:'118.00', tax:'18.00', cs:'₹'});
assert.ok(inv.includes('*Maruthi*') && inv.includes('Invoice *INV/7*') && inv.includes('₹118.00'),
  'invoice text has store, no, amount');

// build: quote
const q = ZWhats.build('quote', {store:'X', no:'Q/1', total:'500.00', valid:'2026-12-31', cs:'₹'});
assert.ok(q.includes('Quotation *Q/1*') && q.includes('₹500.00') && q.includes('2026-12-31'), 'quote text has no, total, validity');

console.log('whatsapp-send.unit: PASS');
