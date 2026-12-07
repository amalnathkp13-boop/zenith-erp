// Run only on staging acceptance's disposable stack and fixtures.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import puppeteer from 'puppeteer';
import { establishSession } from './session.mjs';

const base = 'http://127.0.0.1:8080';
const route = '/apps/zenith/approvals';
const compose = ['compose', '-f', process.env.COMPOSE || 'docs/infra/ci/docker-compose.staging.yml'];
const db = execFileSync('docker', [...compose, 'ps', '-q', 'db'], { encoding: 'utf8' }).trim();
assert(db, 'Disposable database must exist');
const sql = statement => execFileSync('docker', ['exec', db, 'psql', '-U', 'moqui', '-d', 'moqui',
  '-At', '-v', 'ON_ERROR_STOP=1', '-c', statement], { encoding: 'utf8' }).trim();
assert.equal(sql("select count(*) from party where party_id in ('CITEST_ORG_A','CITEST_ORG_B')"), '2');

const browser = await puppeteer.launch({ headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage'] });
try {
  sql(`begin;
    insert into party (party_id, party_type_enum_id, owner_party_id, disabled)
      values ('CITEST_APR_WRITER', 'PtyPerson', 'CITEST_ORG_A', 'N');
    insert into person (party_id, first_name, last_name) values ('CITEST_APR_WRITER', 'CI', 'Approval Writer');
    insert into party_role (party_id, role_type_id) values ('CITEST_APR_WRITER', 'Employee');
    insert into party_relationship (party_relationship_id, from_party_id, from_role_type_id, to_party_id,
        to_role_type_id, relationship_type_enum_id, from_date)
      values ('CITEST_APR_REL', 'CITEST_APR_WRITER', 'Employee', 'CITEST_ORG_A', 'OrgInternal', 'PrtEmployee', '2020-01-01');
    insert into user_account (user_id, username, party_id, current_password, password_hash_type, password_salt,
        password_base64, require_password_change, disabled)
      select 'CITEST_APR_WRITER','citest.apr.writer','CITEST_APR_WRITER',current_password,password_hash_type,
        password_salt,password_base64,'N','N' from user_account where user_id='EX_JOHN_DOE';
    insert into user_preference (user_id, preference_key, preference_value)
      values ('CITEST_APR_WRITER','ACTIVE_ORGANIZATION','CITEST_ORG_A');
    insert into user_group_member (user_id, user_group_id, from_date)
      values ('CITEST_APR_WRITER','ZENITH_ALL','2020-01-01'),
        ('CITEST_APR_WRITER','ZENITH_SALES_MGR','2020-01-01');
    commit;`);

  const tokenSelector = 'form[name="CreateReqForm"] input[name="moquiSessionToken"], #CreateReqForm input[name="moquiSessionToken"]';
  async function login(username) {
    const context = await browser.createBrowserContext();
    const page = await context.newPage();
    await establishSession(page, base, username, process.env.SMOKE_PASS || 'moqui');
    await page.goto(base + route + '/AllRequests');
    await page.waitForSelector(tokenSelector);
    return page;
  }

  async function post(page, transition, parameters, moduleRoute = route) {
    const status = await page.evaluate(async (path, fields, selector) => {
      const token = document.querySelector(selector).value;
      const response = await fetch(path, {
        method: 'POST',
        body: new URLSearchParams({ ...fields, moquiSessionToken: token }),
      });
      await response.text();
      return response.status;
    }, moduleRoute + '/' + transition, parameters, tokenSelector);
    assert(status < 500, `${transition} returned HTTP ${status}`);
  }

  const admin = await login('citest.a');
  const writer = await login('citest.apr.writer');
  const workflowId = 'CITEST_APR_WF';
  const workflow = { workflowId, workflowName: 'CI approval workflow', isActive: 'Y' };
  await post(writer, 'Workflows/createWorkflow', workflow);
  assert.equal(sql("select count(*) from approval_workflow where workflow_id='CITEST_APR_WF'"), '0');
  await post(admin, 'Workflows/createWorkflow', workflow);
  assert.equal(sql("select organization_party_id from approval_workflow where workflow_id='CITEST_APR_WF'"), 'CITEST_ORG_A');
  for (const path of [route + '/Workflows', '/qapps/zenith/approvals/Workflows.qvt']) {
    const content = await admin.evaluate(async url => {
      const response = await fetch(url);
      return { status: response.status, text: await response.text() };
    }, path);
    assert.equal(content.status, 200, path);
    assert(content.text.includes(workflow.workflowName), `Workflow missing from ${path}`);
  }
  const step = { workflowId, stepNumber: '1', stepName: 'CI approver', approverType: 'ApType_SPECIFIC',
    approverPartyId: 'CITEST_APR_WRITER', isRequired: 'Y' };
  await post(admin, 'EditWorkflow/addStep', step);
  assert.equal(sql("select approver_party_id from approval_step where workflow_id='CITEST_APR_WF' and step_number=1"), 'CITEST_APR_WRITER');
  await post(writer, 'EditWorkflow/addStep', { ...step, stepNumber: '2' });
  await post(writer, 'EditWorkflow/updateStep', { ...step, stepName: 'Changed by writer' });
  await post(writer, 'EditWorkflow/updateWorkflow', { ...workflow, workflowName: 'Changed by writer' });
  assert.equal(sql("select workflow_name from approval_workflow where workflow_id='CITEST_APR_WF'"), workflow.workflowName);
  assert.equal(sql("select step_name from approval_step where workflow_id='CITEST_APR_WF'"), step.stepName);
  await post(admin, 'EditWorkflow/updateWorkflow', { ...workflow, workflowName: 'Updated by administrator' });
  await post(admin, 'EditWorkflow/updateStep', { ...step, stepName: 'Updated by administrator' });
  assert.equal(sql("select workflow_name from approval_workflow where workflow_id='CITEST_APR_WF'"), 'Updated by administrator');
  assert.equal(sql("select step_name from approval_step where workflow_id='CITEST_APR_WF'"), 'Updated by administrator');
  console.log('Workflow creation and configuration require a scoped administrator');

  sql(`insert into approval_request (request_id, workflow_id, request_number, request_title, request_date,
      organization_party_id, requested_by_party_id, current_step_number, status_id)
    values ('CITEST_APR_ACTION','CITEST_APR_WF','CI-APPROVAL-1','CI decision',now(),
        'CITEST_ORG_A','CITEST_U_A_PTY',1,'ArPending'),
      ('CITEST_APR_OWN','CITEST_APR_WF','CI-APPROVAL-2','CI cancellation',now(),
        'CITEST_ORG_A','CITEST_APR_WRITER',1,'ArPending'),
      ('CITEST_APR_FOREIGN','AWF_LEAVE_REQUEST','CI-APPROVAL-3','CI foreign tenant',now(),
        'CITEST_ORG_B','CITEST_B_CUST',1,'ArPending'),
      ('CITEST_APR_APPROVE','CITEST_APR_WF','CI-APPROVAL-4','CI final approval',now(),
        'CITEST_ORG_A','CITEST_U_A_PTY',1,'ArPending'),
      ('CITEST_APR_FALLBACK','AWF_SALES_DISCOUNT','CI-APPROVAL-5','CI admin fallback',now(),
        'CITEST_ORG_A','CITEST_U_A_PTY',1,'ArPending');`);
  const status = id => sql(`select status_id from approval_request where request_id='${id}'`);
  const act = (page, operation, requestId) => post(page, 'EditRequest/' + operation + 'Request',
    { requestId, comments: 'CI approval action' });
  await act(admin, 'approve', 'CITEST_APR_ACTION');
  await act(writer, 'cancel', 'CITEST_APR_ACTION');
  assert.equal(status('CITEST_APR_ACTION'), 'ArPending');
  await act(writer, 'return', 'CITEST_APR_OWN');
  await act(writer, 'escalate', 'CITEST_APR_OWN');
  assert.equal(status('CITEST_APR_OWN'), 'ArPending');
  await act(writer, 'escalate', 'CITEST_APR_ACTION');
  assert.equal(status('CITEST_APR_ACTION'), 'ArEscalated');
  await act(writer, 'escalate', 'CITEST_APR_ACTION');
  await act(writer, 'return', 'CITEST_APR_ACTION');
  assert.equal(status('CITEST_APR_ACTION'), 'ArReturned');
  assert.equal(sql("select count(*) from approval_decision where request_id='CITEST_APR_ACTION' and approver_party_id='CITEST_APR_WRITER' and decision in ('ApDec_ESCALATE','ApDec_RETURN')"), '2');
  await act(admin, 'cancel', 'CITEST_APR_ACTION');
  await act(writer, 'cancel', 'CITEST_APR_OWN');
  await act(admin, 'cancel', 'CITEST_APR_FOREIGN');
  assert.equal(status('CITEST_APR_ACTION'), 'ArCancelled');
  assert.equal(status('CITEST_APR_OWN'), 'ArCancelled');
  assert.equal(status('CITEST_APR_FOREIGN'), 'ArPending');
  await act(writer, 'approve', 'CITEST_APR_APPROVE');
  await act(admin, 'cancel', 'CITEST_APR_APPROVE');
  assert.equal(status('CITEST_APR_APPROVE'), 'ArApproved');
  console.log('Approver decisions, requester cancellation and tenant scope verified against persisted rows');
  assert.equal(sql("select count(*) from zenith_employee where organization_party_id='CITEST_ORG_A' and party_id='CITEST_U_A_PTY'"), '0');
  await act(admin, 'approve', 'CITEST_APR_FALLBACK');
  assert.equal(status('CITEST_APR_FALLBACK'), 'ArApproved');
  assert.equal(sql("select count(*) from approval_decision where request_id='CITEST_APR_FALLBACK' and approver_party_id='CITEST_U_A_PTY' and comments like '[Self-approved by administrator:%'"), '1');
  console.log('The no-manager administrator exception leaves an explicit decision history entry');

  sql(`begin;
    insert into company_settings (organization_party_id, setting_key, setting_value)
      values ('CITEST_ORG_A','SALES_DISCOUNT_APPROVAL_PCT','5');
    insert into order_header (order_id, order_name, status_id, currency_uom_id, entry_date, grand_total, document_type)
      values ('CITEST_APR_QUOTE','CI discounted quotation','OrderProposed','INR',now(),90,'QUOTATION');
    insert into order_part (order_id, order_part_seq_id, vendor_party_id, customer_party_id)
      values ('CITEST_APR_QUOTE','01','CITEST_ORG_A','CITEST_A_CUST');
    insert into order_item (order_id, order_item_seq_id, order_part_seq_id, item_type_enum_id,
      quantity, unit_amount, discount_amount, discount_percent, taxable_amount)
      values ('CITEST_APR_QUOTE','01','01','ItemProduct',1,100,10,10,90);
    commit;`);
  const quoteAction = (page, action, values = {}) => post(page, 'EditQuotation/' + action,
    { orderId: 'CITEST_APR_QUOTE', ...values }, '/apps/zenith/sales');
  const quoteState = () => sql("select status_id from order_header where order_id='CITEST_APR_QUOTE'");
  const quoteRequests = () => JSON.parse(sql(`select coalesce(json_agg(r),'[]') from (
    select request_id, status_id, requested_by_party_id from approval_request
    where organization_party_id='CITEST_ORG_A' and workflow_id='AWF_SALES_DISCOUNT'
      and entity_name='mantle.order.OrderHeader' and primary_key_value='CITEST_APR_QUOTE'
    order by request_number
    ) r`));
  await quoteAction(admin, 'requestDiscountApproval');
  const [original] = quoteRequests();
  assert.equal(original?.status_id, 'ArPending');
  assert.equal(original.requested_by_party_id, 'CITEST_U_A_PTY');
  await quoteAction(writer, 'updateStatus', { statusId: 'OrderPlaced' });
  assert.equal(quoteState(), 'OrderProposed');
  sql("update order_item set discount_amount=20, discount_percent=20, taxable_amount=80 where order_id='CITEST_APR_QUOTE' and order_item_seq_id='01'");
  await quoteAction(writer, 'requestDiscountApproval');
  const [stale, replacement] = quoteRequests();
  assert.equal(stale.status_id, 'ArCancelled');
  assert.equal(replacement?.requested_by_party_id, 'CITEST_APR_WRITER');
  assert.equal(replacement.status_id, 'ArPending');
  assert.match(replacement.request_id, /^[a-zA-Z0-9_.-]+$/);
  await act(admin, 'approve', replacement.request_id);
  assert.equal(status(replacement.request_id), 'ArApproved');
  await quoteAction(writer, 'updateStatus', { statusId: 'OrderPlaced' });
  assert.equal(quoteState(), 'OrderPlaced');
  console.log('Above-threshold quotation was blocked, superseded, independently approved and released');
} finally {
  await browser.close();
  sql(`begin;
    delete from company_settings where organization_party_id='CITEST_ORG_A' and setting_key='SALES_DISCOUNT_APPROVAL_PCT';
    delete from approval_decision where request_id in (select request_id from approval_request
      where organization_party_id='CITEST_ORG_A' and workflow_id='AWF_SALES_DISCOUNT'
      and entity_name='mantle.order.OrderHeader' and primary_key_value='CITEST_APR_QUOTE');
    delete from approval_request where organization_party_id='CITEST_ORG_A' and workflow_id='AWF_SALES_DISCOUNT'
      and entity_name='mantle.order.OrderHeader' and primary_key_value='CITEST_APR_QUOTE';
    delete from order_item where order_id='CITEST_APR_QUOTE' and order_item_seq_id='01';
    delete from order_part where order_id='CITEST_APR_QUOTE' and order_part_seq_id='01';
    delete from order_header where order_id='CITEST_APR_QUOTE';
    delete from approval_decision where request_id in ('CITEST_APR_ACTION','CITEST_APR_OWN','CITEST_APR_FOREIGN','CITEST_APR_APPROVE','CITEST_APR_FALLBACK');
    delete from approval_request where request_id in ('CITEST_APR_ACTION','CITEST_APR_OWN','CITEST_APR_FOREIGN','CITEST_APR_APPROVE','CITEST_APR_FALLBACK');
    delete from approval_step where workflow_id='CITEST_APR_WF' and step_number in (1,2);
    delete from approval_workflow where workflow_id='CITEST_APR_WF';
    delete from user_group_member where user_id='CITEST_APR_WRITER' and user_group_id in ('ZENITH_ALL','ZENITH_SALES_MGR');
    delete from user_preference where user_id='CITEST_APR_WRITER';
    delete from user_login_history where user_id='CITEST_APR_WRITER';
    delete from user_account where user_id='CITEST_APR_WRITER';
    delete from party_relationship where party_relationship_id='CITEST_APR_REL';
    delete from party_role where party_id='CITEST_APR_WRITER' and role_type_id='Employee';
    delete from person where party_id='CITEST_APR_WRITER';
    delete from party where party_id='CITEST_APR_WRITER';
    commit;`);
}
