const assert = require('node:assert/strict');
const collect = require('./sync-acknowledgements.cjs');
(async () => {
 let calls = 0;
 assert.deepEqual(await collect(['a', 'b'], {syncedIds:['a'], failures:[{index:1,error:'40P01 deadlock detected'}]}, async ids => {
  calls++; assert.deepEqual(ids, ['b']); return {syncedIds:['b'], failures:[]};
 }), ['a','b']);
 assert.equal(calls, 1);
 calls = 0;
 assert.deepEqual(await collect(['a'], {syncedIds:['a']}, async () => { calls++; }), ['a']);
 assert.equal(calls, 0);
 for (const error of ['Forbidden: different organization', 'Invalid bill total']) await assert.rejects(collect(['a'], {syncedIds:[],failures:[{error}]}, async () => { throw Error('must not retry permanent errors'); }), /non-retryable/);
 await assert.rejects(collect(['a'], {syncedIds:[]}, async () => { throw Error('must not retry unexplained missing IDs'); }), /without a retryable reason/);
 await assert.rejects(collect(['a'], {syncedIds:['foreign']}, async () => {}), /outside this batch/);
 calls = 0;
 const deadlock = {syncedIds:[],failures:[{error:'deadlock detected'}]};
 await assert.rejects(collect(['a'], deadlock, async () => {calls++; return deadlock;}), /bounded retries/);
 assert.equal(calls, 2);
 console.log('PASS sync acknowledgements: partial deadlock recovery, exact batch IDs, no auth/validation retry, explicit missing-ID failure and bounded attempts');
})().catch(error => { console.error(error); process.exitCode = 1; });
