const assert = require('node:assert/strict');

// A partial batch may report a retryable DB deadlock. Never retry a validation/auth rejection
// or silently accept an unreported missing acknowledgement. The caller still checks persisted bills.
module.exports = async function collectAcknowledgements(expected, first, retry, maxRetries = 2) {
 const acknowledged = new Set();
 let result = first;
 for (let attempt = 0; ; attempt++) {
  assert(Array.isArray(result.syncedIds), 'sync response must contain explicit acknowledged IDs');
  for (const id of result.syncedIds) {
   assert(expected.includes(id), 'sync must not acknowledge a sale outside this batch');
   acknowledged.add(id);
  }
  const failures = result.failures || [];
  assert(failures.every(failure => /40P01|deadlock detected/i.test(failure.error || '')),
   'sync reported a non-retryable failure: ' + JSON.stringify(failures));
  const remaining = expected.filter(id => !acknowledged.has(id));
  if (!remaining.length) return [...acknowledged];
  assert(failures.length || result.more === true, 'sync omitted an acknowledgement without a retryable reason');
  assert(attempt < maxRetries, 'sync did not acknowledge the complete batch within bounded retries');
  result = await retry(remaining);
 }
};
