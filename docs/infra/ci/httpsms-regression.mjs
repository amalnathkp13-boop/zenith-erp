import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import puppeteer from 'puppeteer';
import { establishSession } from './session.mjs';

const base = process.argv[2] || 'http://127.0.0.1:8080';
assert.equal(base, 'http://127.0.0.1:8080');
const compose = ['compose', '-f', process.env.COMPOSE || 'docs/infra/ci/docker-compose.staging.yml'];
const container = name => execFileSync('docker', [...compose, 'ps', '-q', name], { encoding:'utf8' }).trim();
const db = container('db');
const moqui = container('moqui');
assert(db && moqui);
const sql = query => execFileSync('docker', ['exec', db, 'psql', '-v', 'ON_ERROR_STOP=1', '-U', 'moqui', '-d', 'moqui', '-Atc', query], { encoding:'utf8' }).trim();
const submissions = () => execFileSync('docker', ['exec', moqui, 'sh', '-c', 'if test -f /tmp/httpsms-ci-submissions; then cat /tmp/httpsms-ci-submissions; fi'], { encoding:'utf8' })
  .trim().split('\n').filter(Boolean).map(line => JSON.parse(line));
const records = "transaction_id IN ('CITEST_SMS_BILL','CITEST_SMS_DRAFT','CITEST_SMS_FOREIGN')";
const allRows = () => sql(`SELECT row_to_json(pos_transaction) FROM pos_transaction WHERE ${records} ORDER BY transaction_id`);
const browser = await puppeteer.launch({ headless:true, args:['--no-sandbox', '--disable-dev-shm-usage'] });

try {
  sql(`INSERT INTO pos_transaction (transaction_id, session_id, organization_party_id, transaction_number, entry_date,
       completed_date, transaction_type, status_id, customer_phone, subtotal, discount_total, total_tax_amount,
       payable_amount, paid_amount, last_updated_stamp) VALUES
       ('CITEST_SMS_BILL','CITEST_A_SESS','CITEST_ORG_A','CITEST-SMS-RECEIPT',now(),now(),'Sale','PtCompleted','+12025550191',200,20,32.40,212.40,212.40,now()),
       ('CITEST_SMS_DRAFT','CITEST_A_SESS','CITEST_ORG_A','CITEST-SMS-DRAFT',now(),null,'Sale','PtCreated',null,200,0,0,200,0,now()),
       ('CITEST_SMS_FOREIGN',null,'CITEST_ORG_B','CITEST-SMS-PROTECTED',now(),now(),'Sale','PtCompleted',null,100,0,0,100,100,now())`);
  const before = allRows();
  const page = await browser.newPage();
  await establishSession(page, base, 'citest.a', 'moqui');
  const go = path => page.goto(base + path, { waitUntil:'domcontentloaded' });
  const content = value => page.waitForFunction(text => document.body.innerText.includes(text), { timeout:15000 }, value);
  const receiptPath = '/zenith/pos/SmsReceipt?transactionId=CITEST_SMS_BILL';
  const gatewaysPath = '/zenith/marketing/SmsGateways';

  for (const shell of ['/apps', '/qapps']) {
    await go(shell + gatewaysPath + '?smsView=inbox');
    await content('CI incoming SMS');
    assert(!(await page.$eval('body', el => el.innerText)).includes('CI other owner must stay hidden'));
    const threadLink = await page.$eval('a[href*="smsView=conversation"]', el => el.href);
    assert.equal(new URL(threadLink).searchParams.get('smsContact'), '+12025550191');
    await page.goto(threadLink, { waitUntil:'domcontentloaded' });
    await content('Receipt received, thanks.');
    await go(shell + receiptPath);
    await content('Total INR 212.40');
    await content('+12025550191');
  }
  assert.equal(submissions().length, 0, 'Viewing a bill and inbox must send zero messages');
  await go('/apps/zenith/pos/SmsReceipt?transactionId=CITEST_SMS_DRAFT');
  await content('Only a completed bill can be sent.');
  assert.equal(await page.$('form[action*="sendReceipt"]'), null);
  const foreign = await go('/apps/zenith/pos/SmsReceipt?transactionId=CITEST_SMS_FOREIGN');
  assert.equal(foreign.status(), 403);
  assert.equal(await page.$('form[action*="sendReceipt"]'), null);

  await go('/apps' + receiptPath);
  await page.waitForSelector('form[action*="sendReceipt"]');
  const results = await page.$eval('form[action*="sendReceipt"]', async form => {
    const parameters = new URLSearchParams(new FormData(form));
    const statuses = [];
    for (let i = 0; i < 2; i++) {
      const response = await fetch(form.action, { method:'POST', body:parameters });
      statuses.push(response.status);
      await response.text();
    }
    return statuses;
  });
  assert.equal(results[0], 200);
  const sent = submissions();
  assert.equal(sent.length, 1, 'A confirmed receipt must queue once, including a repeat of the same form');
  assert.equal(sent[0].from, '+12025550190');
  assert.equal(sent[0].to, '+12025550191');
  assert.match(sent[0].content, /Bill CITEST-SMS-RECEIPT\. Total INR 212\.40\./);
  assert.match(sent[0].request_id, /^[0-9a-f-]{36}$/);

  await go('/apps' + gatewaysPath);
  await page.waitForSelector('form[action*="sendAndroidSms"]');
  const adminSend = await page.$eval('form[action*="sendAndroidSms"]', async form => {
    const parameters = new URLSearchParams(new FormData(form));
    parameters.set('androidRecipient', '+12025550191');
    parameters.set('androidMessage', 'CI declined message');
    const response = await fetch(form.action, { method:'POST', body:parameters });
    return response.text();
  });
  assert(adminSend.includes('SMS queue status is unknown'), 'Unconfirmed gateway responses must not claim a successful send');
  assert.equal(submissions().length, 2, 'The ERP must not retry an ambiguous send');
  assert.equal(allRows(), before, 'Receipt sharing must leave every bill row unchanged');
  console.log('httpSMS inbox, stored total, optional send, replay, uncertain delivery, and tenant scope passed');
} finally {
  await browser.close();
  sql(`DELETE FROM pos_transaction WHERE ${records}`);
  assert.equal(sql(`SELECT count(*) FROM pos_transaction WHERE ${records}`), '0');
}
