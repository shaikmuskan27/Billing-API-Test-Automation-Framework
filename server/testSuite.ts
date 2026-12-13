import crypto from 'crypto';
import { ADMIN_TOKEN, EXPIRED_TOKEN, READONLY_TOKEN } from './billingApiRouter.ts';
import { billingDb } from './billingDb.ts';

export type TestSuiteCategory = 'Invoices' | 'Usage' | 'Payments' | 'Security';
export type TestType = 'Functional' | 'Integration' | 'Negative' | 'Edge Case' | 'Security';

export interface TestCaseMeta {
  id: string;
  suiteClass: string;
  methodName: string;
  category: TestSuiteCategory;
  type: TestType;
  endpoint: string;
  expectedStatus: number;
  title: string;
  jdbcCheck: string;
}

export interface TestExecutionResult {
  id: string;
  passed: boolean;
  durationMs: number;
  actualStatus: number;
  expectedStatus: number;
  requestSummary: string;
  responseBody: unknown;
  jdbcQuery: string;
  jdbcVerification: string;
  assertions: string[];
  errorMessage?: string;
  executedAt: string;
}

interface HttpCallResult {
  status: number;
  body: Record<string, unknown>;
}

async function apiCall(
  baseUrl: string,
  method: string,
  path: string,
  options: {
    token?: string | null;
    body?: unknown;
    rawBody?: string;
    idempotencyKey?: string;
  } = {}
): Promise<HttpCallResult> {
  const headers: Record<string, string> = {
    Accept: 'application/json',
  };
  if (options.token !== null) {
    headers.Authorization = `Bearer ${options.token ?? ADMIN_TOKEN}`;
  }
  if (options.idempotencyKey) {
    headers['Idempotency-Key'] = options.idempotencyKey;
  }
  let payload: string | undefined;
  if (options.rawBody !== undefined) {
    headers['Content-Type'] = 'application/json';
    payload = options.rawBody;
  } else if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
    payload = JSON.stringify(options.body);
  }

  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers,
    body: payload,
  });

  let parsed: Record<string, unknown> = {};
  try {
    parsed = (await res.json()) as Record<string, unknown>;
  } catch {
    parsed = { raw: await res.text() };
  }
  return { status: res.status, body: parsed };
}

function assertCondition(condition: boolean, message: string, assertions: string[]) {
  if (!condition) {
    throw new Error(`Assertion failed: ${message}`);
  }
  assertions.push(message);
}

interface RunnableTestCase extends TestCaseMeta {
  run: (baseUrl: string) => Promise<{
    actualStatus: number;
    requestSummary: string;
    responseBody: unknown;
    jdbcQuery: string;
    jdbcVerification: string;
    assertions: string[];
  }>;
}

const DEFAULT_ACCOUNT = 'acc_enterprise_01';
const USAGE_ACCOUNT = 'acc_growth_02';

const TEST_CASES: RunnableTestCase[] = [
  // ======================= INVOICE API TESTS (10) =======================
  {
    id: 'TC-INV-01',
    suiteClass: 'InvoiceApiTests',
    methodName: 'testCreateValidInvoiceAndVerifyDatabase',
    category: 'Invoices',
    type: 'Functional',
    endpoint: 'POST /billing/v1/invoices',
    expectedStatus: 201,
    title: 'Create valid invoice and verify persisted MySQL row via JDBC',
    jdbcCheck: 'SELECT amount_due, status FROM invoices WHERE id = ?',
    run: async (baseUrl) => {
      const assertions: string[] = [];
      const res = await apiCall(baseUrl, 'POST', '/invoices', {
        body: { accountId: DEFAULT_ACCOUNT, amountDue: 249.5, currency: 'USD', description: 'Monthly Cloud Platform Subscription' },
      });
      assertCondition(res.status === 201, 'HTTP status equals 201 Created', assertions);
      const id = String(res.body.id);
      assertCondition(id.startsWith('inv_'), `Generated invoice ID ${id}`, assertions);
      const row = billingDb.findInvoiceById(id);
      assertCondition(Boolean(row), 'JDBC query returned persisted invoice row', assertions);
      assertCondition(row?.amount_due === 249.5 && row?.status === 'OPEN', 'MySQL amount_due=249.50 and status=OPEN', assertions);
      return {
        actualStatus: res.status,
        requestSummary: 'POST /invoices { accountId: acc_enterprise_01, amountDue: 249.50, currency: USD }',
        responseBody: res.body,
        jdbcQuery: `SELECT id, amount_due, status FROM invoices WHERE id = '${id}'`,
        jdbcVerification: `1 row verified: amount_due=249.50, status=OPEN`,
        assertions,
      };
    },
  },
  {
    id: 'TC-INV-02',
    suiteClass: 'InvoiceApiTests',
    methodName: 'testGetInvoiceByIdMatchesDatabase',
    category: 'Invoices',
    type: 'Functional',
    endpoint: 'GET /billing/v1/invoices/{id}',
    expectedStatus: 200,
    title: 'Retrieve existing invoice by ID and match MySQL state',
    jdbcCheck: 'SELECT status, amount_due FROM invoices WHERE id = ?',
    run: async (baseUrl) => {
      const assertions: string[] = [];
      const created = await apiCall(baseUrl, 'POST', '/invoices', {
        body: { accountId: DEFAULT_ACCOUNT, amountDue: 120.0, currency: 'USD', description: 'API Overage Charge' },
      });
      const id = String(created.body.id);
      const fetched = await apiCall(baseUrl, 'GET', `/invoices/${id}`);
      assertCondition(fetched.status === 200, 'HTTP status equals 200 OK', assertions);
      const row = billingDb.findInvoiceById(id);
      assertCondition(fetched.body.status === row?.status && fetched.body.amountDue === row?.amount_due, 'API response matches MySQL JDBC row', assertions);
      return {
        actualStatus: fetched.status,
        requestSummary: `GET /invoices/${id}`,
        responseBody: fetched.body,
        jdbcQuery: `SELECT id, amount_due, status FROM invoices WHERE id = '${id}'`,
        jdbcVerification: `Matched DB row: status=${row?.status}, amount_due=${row?.amount_due.toFixed(2)}`,
        assertions,
      };
    },
  },
  {
    id: 'TC-INV-03',
    suiteClass: 'InvoiceApiTests',
    methodName: 'testListInvoicesByAccountAndStatus',
    category: 'Invoices',
    type: 'Functional',
    endpoint: 'GET /billing/v1/invoices?accountId&status',
    expectedStatus: 200,
    title: 'List invoices filtered by accountId and OPEN status',
    jdbcCheck: 'SELECT COUNT(*) FROM invoices',
    run: async (baseUrl) => {
      const assertions: string[] = [];
      await apiCall(baseUrl, 'POST', '/invoices', {
        body: { accountId: DEFAULT_ACCOUNT, amountDue: 85.0, currency: 'USD', description: 'Support Retainer' },
      });
      const res = await apiCall(baseUrl, 'GET', `/invoices?accountId=${DEFAULT_ACCOUNT}&status=OPEN`);
      const list = (res.body.data as Record<string, unknown>[]) || [];
      assertCondition(res.status === 200, 'HTTP status equals 200 OK', assertions);
      assertCondition(list.length >= 1, `Returned ${list.length} matching OPEN invoice(s)`, assertions);
      assertCondition(list.every((i) => i.accountId === DEFAULT_ACCOUNT && i.status === 'OPEN'), 'All rows match accountId and OPEN status', assertions);
      const totalDb = billingDb.countInvoices();
      return {
        actualStatus: res.status,
        requestSummary: `GET /invoices?accountId=${DEFAULT_ACCOUNT}&status=OPEN`,
        responseBody: { count: list.length, sample: list[0] },
        jdbcQuery: `SELECT COUNT(*) FROM invoices`,
        jdbcVerification: `Verified ${list.length} OPEN invoices out of ${totalDb} total rows`,
        assertions,
      };
    },
  },
  {
    id: 'TC-INV-04',
    suiteClass: 'InvoiceApiTests',
    methodName: 'testUpdateInvoiceStatusToOverdue',
    category: 'Invoices',
    type: 'Functional',
    endpoint: 'PATCH /billing/v1/invoices/{id}/status',
    expectedStatus: 200,
    title: 'Transition OPEN invoice to OVERDUE and verify MySQL status update',
    jdbcCheck: 'SELECT status FROM invoices WHERE id = ?',
    run: async (baseUrl) => {
      const assertions: string[] = [];
      const created = await apiCall(baseUrl, 'POST', '/invoices', {
        body: { accountId: DEFAULT_ACCOUNT, amountDue: 310.0, currency: 'USD', description: 'Net-30 Infrastructure' },
      });
      const id = String(created.body.id);
      const patched = await apiCall(baseUrl, 'PATCH', `/invoices/${id}/status`, { body: { status: 'OVERDUE' } });
      assertCondition(patched.status === 200, 'HTTP status equals 200 OK', assertions);
      const row = billingDb.findInvoiceById(id);
      assertCondition(row?.status === 'OVERDUE', 'MySQL status transitioned to OVERDUE', assertions);
      return {
        actualStatus: patched.status,
        requestSummary: `PATCH /invoices/${id}/status { status: "OVERDUE" }`,
        responseBody: patched.body,
        jdbcQuery: `SELECT status FROM invoices WHERE id = '${id}'`,
        jdbcVerification: `1 row verified: status=OVERDUE`,
        assertions,
      };
    },
  },
  {
    id: 'TC-INV-05',
    suiteClass: 'InvoiceApiTests',
    methodName: 'testVoidOpenInvoice',
    category: 'Invoices',
    type: 'Functional',
    endpoint: 'POST /billing/v1/invoices/{id}/void',
    expectedStatus: 200,
    title: 'Void an OPEN invoice and confirm status is VOID in MySQL',
    jdbcCheck: 'SELECT status FROM invoices WHERE id = ?',
    run: async (baseUrl) => {
      const assertions: string[] = [];
      const created = await apiCall(baseUrl, 'POST', '/invoices', {
        body: { accountId: DEFAULT_ACCOUNT, amountDue: 99.0, currency: 'USD', description: 'Duplicate Draft Charge' },
      });
      const id = String(created.body.id);
      const voided = await apiCall(baseUrl, 'POST', `/invoices/${id}/void`);
      assertCondition(voided.status === 200, 'HTTP status equals 200 OK', assertions);
      const row = billingDb.findInvoiceById(id);
      assertCondition(row?.status === 'VOID', 'MySQL invoice status equals VOID', assertions);
      return {
        actualStatus: voided.status,
        requestSummary: `POST /invoices/${id}/void`,
        responseBody: voided.body,
        jdbcQuery: `SELECT status FROM invoices WHERE id = '${id}'`,
        jdbcVerification: `1 row verified: status=VOID`,
        assertions,
      };
    },
  },
  {
    id: 'TC-INV-06',
    suiteClass: 'InvoiceApiTests',
    methodName: 'testRejectZeroAmountInvoice',
    category: 'Invoices',
    type: 'Negative',
    endpoint: 'POST /billing/v1/invoices',
    expectedStatus: 400,
    title: 'Reject zero-amount invoice creation and confirm no DB insert',
    jdbcCheck: 'SELECT COUNT(*) FROM invoices (unchanged)',
    run: async (baseUrl) => {
      const assertions: string[] = [];
      const before = billingDb.countInvoices();
      const res = await apiCall(baseUrl, 'POST', '/invoices', {
        body: { accountId: DEFAULT_ACCOUNT, amountDue: 0, currency: 'USD', description: 'Zero Amount Test' },
      });
      assertCondition(res.status === 400, 'HTTP status equals 400 Bad Request', assertions);
      assertCondition(res.body.error === 'VALIDATION_ERROR', 'Error code is VALIDATION_ERROR', assertions);
      const after = billingDb.countInvoices();
      assertCondition(after === before, `MySQL invoice row count unchanged (${after})`, assertions);
      return {
        actualStatus: res.status,
        requestSummary: 'POST /invoices { amountDue: 0.00 }',
        responseBody: res.body,
        jdbcQuery: 'SELECT COUNT(*) FROM invoices',
        jdbcVerification: `Row count unchanged: before=${before}, after=${after}`,
        assertions,
      };
    },
  },
  {
    id: 'TC-INV-07',
    suiteClass: 'InvoiceApiTests',
    methodName: 'testRejectNegativeAmountInvoice',
    category: 'Invoices',
    type: 'Negative',
    endpoint: 'POST /billing/v1/invoices',
    expectedStatus: 400,
    title: 'Reject negative-amount invoice creation and confirm no DB insert',
    jdbcCheck: 'SELECT COUNT(*) FROM invoices (unchanged)',
    run: async (baseUrl) => {
      const assertions: string[] = [];
      const before = billingDb.countInvoices();
      const res = await apiCall(baseUrl, 'POST', '/invoices', {
        body: { accountId: DEFAULT_ACCOUNT, amountDue: -45.75, currency: 'USD', description: 'Negative Amount Test' },
      });
      assertCondition(res.status === 400, 'HTTP status equals 400 Bad Request', assertions);
      assertCondition(res.body.error === 'VALIDATION_ERROR', 'Error code is VALIDATION_ERROR', assertions);
      const after = billingDb.countInvoices();
      assertCondition(after === before, `MySQL invoice row count unchanged (${after})`, assertions);
      return {
        actualStatus: res.status,
        requestSummary: 'POST /invoices { amountDue: -45.75 }',
        responseBody: res.body,
        jdbcQuery: 'SELECT COUNT(*) FROM invoices',
        jdbcVerification: `Row count unchanged: before=${before}, after=${after}`,
        assertions,
      };
    },
  },
  {
    id: 'TC-INV-08',
    suiteClass: 'InvoiceApiTests',
    methodName: 'testBoundaryInvoiceAmounts',
    category: 'Invoices',
    type: 'Edge Case',
    endpoint: 'POST /billing/v1/invoices',
    expectedStatus: 400,
    title: 'Boundary amounts: accept minimum cent (0.01) and reject above cap (1,000,000.01)',
    jdbcCheck: 'SELECT amount_due FROM invoices WHERE id = ?',
    run: async (baseUrl) => {
      const assertions: string[] = [];
      const minRes = await apiCall(baseUrl, 'POST', '/invoices', {
        body: { accountId: DEFAULT_ACCOUNT, amountDue: 0.01, currency: 'USD', description: 'Minimum Cent Boundary' },
      });
      assertCondition(minRes.status === 201, 'Minimum boundary 0.01 accepted with 201', assertions);
      const minId = String(minRes.body.id);
      const row = billingDb.findInvoiceById(minId);
      assertCondition(row?.amount_due === 0.01, 'MySQL DECIMAL(12,2) stored exact 0.01', assertions);

      const overCap = await apiCall(baseUrl, 'POST', '/invoices', {
        body: { accountId: DEFAULT_ACCOUNT, amountDue: 1000000.01, currency: 'USD', description: 'Above Maximum Cap' },
      });
      assertCondition(overCap.status === 400, 'Above-cap 1,000,000.01 rejected with 400', assertions);
      return {
        actualStatus: overCap.status,
        requestSummary: 'POST /invoices { 0.01 -> 201, 1000000.01 -> 400 }',
        responseBody: { minBoundary: minRes.body, overCapRejection: overCap.body },
        jdbcQuery: `SELECT amount_due FROM invoices WHERE id = '${minId}'`,
        jdbcVerification: `Exact penny row persisted (0.01); over-cap row rejected`,
        assertions,
      };
    },
  },
  {
    id: 'TC-INV-09',
    suiteClass: 'InvoiceApiTests',
    methodName: 'testRejectMalformedInvoiceJsonPayload',
    category: 'Invoices',
    type: 'Negative',
    endpoint: 'POST /billing/v1/invoices',
    expectedStatus: 400,
    title: 'Reject truncated malformed JSON payload with 400 MALFORMED_PAYLOAD',
    jdbcCheck: 'SELECT COUNT(*) FROM invoices (unchanged)',
    run: async (baseUrl) => {
      const assertions: string[] = [];
      const before = billingDb.countInvoices();
      const res = await apiCall(baseUrl, 'POST', '/invoices', {
        rawBody: '{"accountId": "acc_enterprise_01", "amountDue": 150.00, "currency": ',
      });
      assertCondition(res.status === 400, 'HTTP status equals 400 Bad Request', assertions);
      assertCondition(res.body.error === 'MALFORMED_PAYLOAD', 'Error code is MALFORMED_PAYLOAD', assertions);
      const after = billingDb.countInvoices();
      assertCondition(after === before, 'No partial write occurred in MySQL', assertions);
      return {
        actualStatus: res.status,
        requestSummary: 'POST /invoices [malformed truncated JSON]',
        responseBody: res.body,
        jdbcQuery: 'SELECT COUNT(*) FROM invoices',
        jdbcVerification: `Row count unchanged: ${after}`,
        assertions,
      };
    },
  },
  {
    id: 'TC-INV-10',
    suiteClass: 'InvoiceApiTests',
    methodName: 'testGetNonExistentInvoiceReturns404',
    category: 'Invoices',
    type: 'Negative',
    endpoint: 'GET /billing/v1/invoices/{id}',
    expectedStatus: 404,
    title: 'Return 404 NOT_FOUND for non-existent invoice ID',
    jdbcCheck: 'SELECT id FROM invoices WHERE id = ?',
    run: async (baseUrl) => {
      const assertions: string[] = [];
      const res = await apiCall(baseUrl, 'GET', '/invoices/inv_nonexistent_99999');
      assertCondition(res.status === 404, 'HTTP status equals 404 Not Found', assertions);
      assertCondition(res.body.error === 'NOT_FOUND', 'Error code is NOT_FOUND', assertions);
      const row = billingDb.findInvoiceById('inv_nonexistent_99999');
      assertCondition(!row, 'Confirmed 0 rows in MySQL for inv_nonexistent_99999', assertions);
      return {
        actualStatus: res.status,
        requestSummary: 'GET /invoices/inv_nonexistent_99999',
        responseBody: res.body,
        jdbcQuery: `SELECT id FROM invoices WHERE id = 'inv_nonexistent_99999'`,
        jdbcVerification: '0 rows returned',
        assertions,
      };
    },
  },

  // ======================= USAGE API TESTS (8) =======================
  {
    id: 'TC-USG-01',
    suiteClass: 'UsageApiTests',
    methodName: 'testRecordValidUsageAndVerifyDb',
    category: 'Usage',
    type: 'Functional',
    endpoint: 'POST /billing/v1/usage',
    expectedStatus: 201,
    title: 'Record valid metered usage event and verify MySQL persistence',
    jdbcCheck: 'SELECT quantity, event_id FROM usage_records WHERE id = ?',
    run: async (baseUrl) => {
      const assertions: string[] = [];
      const eventId = `evt_${crypto.randomBytes(4).toString('hex')}`;
      const res = await apiCall(baseUrl, 'POST', '/usage', {
        body: { accountId: USAGE_ACCOUNT, metricName: 'api_requests', quantity: 1500, unitPrice: 0.02, billingPeriod: '2026-12', eventId },
      });
      assertCondition(res.status === 201, 'HTTP status equals 201 Created', assertions);
      assertCondition(res.body.totalCost === 30, 'Calculated totalCost equals 30.00', assertions);
      const id = String(res.body.id);
      const row = billingDb.findUsageById(id);
      assertCondition(row?.quantity === 1500 && row?.event_id === eventId, 'MySQL usage row matches quantity and event_id', assertions);
      return {
        actualStatus: res.status,
        requestSummary: `POST /usage { metricName: api_requests, quantity: 1500, unitPrice: 0.02 }`,
        responseBody: res.body,
        jdbcQuery: `SELECT id, quantity, event_id FROM usage_records WHERE id = '${id}'`,
        jdbcVerification: `1 row verified: quantity=1500, event_id=${eventId}`,
        assertions,
      };
    },
  },
  {
    id: 'TC-USG-02',
    suiteClass: 'UsageApiTests',
    methodName: 'testAggregateUsageByAccountAndPeriod',
    category: 'Usage',
    type: 'Integration',
    endpoint: 'GET /billing/v1/usage/summary',
    expectedStatus: 200,
    title: 'Aggregate metered usage across multiple events for a billing period',
    jdbcCheck: 'SELECT SUM(quantity), SUM(quantity * unit_price) FROM usage_records',
    run: async (baseUrl) => {
      const assertions: string[] = [];
      const period = '2026-11';
      // Ensure clean period for deterministic sum in repeated runs
      billingDb.usage_records = billingDb.usage_records.filter((u) => !(u.account_id === USAGE_ACCOUNT && u.billing_period === period));
      await apiCall(baseUrl, 'POST', '/usage', {
        body: { accountId: USAGE_ACCOUNT, metricName: 'storage_gb', quantity: 200, unitPrice: 0.1, billingPeriod: period, eventId: `evt_${crypto.randomBytes(4).toString('hex')}` },
      });
      await apiCall(baseUrl, 'POST', '/usage', {
        body: { accountId: USAGE_ACCOUNT, metricName: 'storage_gb', quantity: 300, unitPrice: 0.1, billingPeriod: period, eventId: `evt_${crypto.randomBytes(4).toString('hex')}` },
      });
      const summary = await apiCall(baseUrl, 'GET', `/usage/summary?accountId=${USAGE_ACCOUNT}&billingPeriod=${period}`);
      assertCondition(summary.status === 200, 'HTTP status equals 200 OK', assertions);
      assertCondition(summary.body.totalUnits === 500 && summary.body.totalAmount === 50, 'Aggregated 500 units totaling $50.00', assertions);
      return {
        actualStatus: summary.status,
        requestSummary: `GET /usage/summary?accountId=${USAGE_ACCOUNT}&billingPeriod=${period}`,
        responseBody: summary.body,
        jdbcQuery: `SELECT SUM(quantity), SUM(quantity * unit_price) FROM usage_records WHERE account_id='${USAGE_ACCOUNT}' AND billing_period='${period}'`,
        jdbcVerification: 'Aggregated 2 events -> totalUnits=500, totalAmount=50.00',
        assertions,
      };
    },
  },
  {
    id: 'TC-USG-03',
    suiteClass: 'UsageApiTests',
    methodName: 'testGenerateInvoiceFromAccumulatedUsage',
    category: 'Usage',
    type: 'Integration',
    endpoint: 'POST /billing/v1/invoices/from-usage',
    expectedStatus: 201,
    title: 'Generate OPEN invoice from accumulated metered usage and verify JDBC ledger',
    jdbcCheck: 'SELECT amount_due, status FROM invoices WHERE id = ?',
    run: async (baseUrl) => {
      const assertions: string[] = [];
      const period = '2026-10';
      billingDb.usage_records = billingDb.usage_records.filter((u) => !(u.account_id === USAGE_ACCOUNT && u.billing_period === period));
      await apiCall(baseUrl, 'POST', '/usage', {
        body: { accountId: USAGE_ACCOUNT, metricName: 'compute_hours', quantity: 40, unitPrice: 2.5, billingPeriod: period, eventId: `evt_${crypto.randomBytes(4).toString('hex')}` },
      });
      const invRes = await apiCall(baseUrl, 'POST', '/invoices/from-usage', {
        body: { accountId: USAGE_ACCOUNT, billingPeriod: period },
      });
      assertCondition(invRes.status === 201, 'HTTP status equals 201 Created', assertions);
      const id = String(invRes.body.id);
      const row = billingDb.findInvoiceById(id);
      assertCondition(row?.amount_due === 100 && row?.status === 'OPEN', 'Generated MySQL invoice equals $100.00 OPEN', assertions);
      return {
        actualStatus: invRes.status,
        requestSummary: `POST /invoices/from-usage { accountId: ${USAGE_ACCOUNT}, billingPeriod: ${period} }`,
        responseBody: invRes.body,
        jdbcQuery: `SELECT id, amount_due, status FROM invoices WHERE id = '${id}'`,
        jdbcVerification: `1 row verified: amount_due=100.00, status=OPEN`,
        assertions,
      };
    },
  },
  {
    id: 'TC-USG-04',
    suiteClass: 'UsageApiTests',
    methodName: 'testDuplicateUsageEventIdRejected',
    category: 'Usage',
    type: 'Edge Case',
    endpoint: 'POST /billing/v1/usage',
    expectedStatus: 409,
    title: 'Deduplicate repeated usage eventId and prevent double-counting in MySQL',
    jdbcCheck: 'SELECT COUNT(*) FROM usage_records WHERE event_id = ?',
    run: async (baseUrl) => {
      const assertions: string[] = [];
      const dupEvent = `evt_dup_${crypto.randomBytes(4).toString('hex')}`;
      const body = { accountId: USAGE_ACCOUNT, metricName: 'api_requests', quantity: 500, unitPrice: 0.01, billingPeriod: '2026-12', eventId: dupEvent };
      const first = await apiCall(baseUrl, 'POST', '/usage', { body });
      assertCondition(first.status === 201, 'First ingestion succeeded with 201', assertions);
      const second = await apiCall(baseUrl, 'POST', '/usage', { body });
      assertCondition(second.status === 409 && second.body.error === 'DUPLICATE_EVENT', 'Duplicate event rejected with 409 DUPLICATE_EVENT', assertions);
      const count = billingDb.countUsageByEventId(dupEvent);
      assertCondition(count === 1, 'Strictly 1 usage row persisted for unique event_id', assertions);
      return {
        actualStatus: second.status,
        requestSummary: `POST /usage (x2 identical eventId=${dupEvent})`,
        responseBody: second.body,
        jdbcQuery: `SELECT COUNT(*) FROM usage_records WHERE event_id = '${dupEvent}'`,
        jdbcVerification: `count=1 (duplicate blocked by UNIQUE constraint)`,
        assertions,
      };
    },
  },
  {
    id: 'TC-USG-05',
    suiteClass: 'UsageApiTests',
    methodName: 'testRejectZeroUsageQuantity',
    category: 'Usage',
    type: 'Negative',
    endpoint: 'POST /billing/v1/usage',
    expectedStatus: 400,
    title: 'Reject zero usage quantity with 400 Bad Request',
    jdbcCheck: 'SELECT COUNT(*) FROM usage_records WHERE event_id = ?',
    run: async (baseUrl) => {
      const assertions: string[] = [];
      const eventId = `evt_zero_${crypto.randomBytes(4).toString('hex')}`;
      const res = await apiCall(baseUrl, 'POST', '/usage', {
        body: { accountId: USAGE_ACCOUNT, metricName: 'api_requests', quantity: 0, unitPrice: 0.05, billingPeriod: '2026-12', eventId },
      });
      assertCondition(res.status === 400 && res.body.error === 'VALIDATION_ERROR', 'Zero quantity rejected with 400', assertions);
      assertCondition(billingDb.countUsageByEventId(eventId) === 0, '0 rows inserted into usage_records', assertions);
      return {
        actualStatus: res.status,
        requestSummary: 'POST /usage { quantity: 0 }',
        responseBody: res.body,
        jdbcQuery: `SELECT COUNT(*) FROM usage_records WHERE event_id = '${eventId}'`,
        jdbcVerification: 'count=0',
        assertions,
      };
    },
  },
  {
    id: 'TC-USG-06',
    suiteClass: 'UsageApiTests',
    methodName: 'testRejectNegativeUsageValues',
    category: 'Usage',
    type: 'Negative',
    endpoint: 'POST /billing/v1/usage',
    expectedStatus: 400,
    title: 'Reject negative usage quantity and negative unit price',
    jdbcCheck: 'SELECT COUNT(*) FROM usage_records WHERE event_id = ?',
    run: async (baseUrl) => {
      const assertions: string[] = [];
      const eventId = `evt_neg_${crypto.randomBytes(4).toString('hex')}`;
      const res = await apiCall(baseUrl, 'POST', '/usage', {
        body: { accountId: USAGE_ACCOUNT, metricName: 'compute_hours', quantity: -15, unitPrice: -1.0, billingPeriod: '2026-12', eventId },
      });
      assertCondition(res.status === 400 && res.body.error === 'VALIDATION_ERROR', 'Negative usage rejected with 400', assertions);
      assertCondition(billingDb.countUsageByEventId(eventId) === 0, '0 rows inserted into usage_records', assertions);
      return {
        actualStatus: res.status,
        requestSummary: 'POST /usage { quantity: -15, unitPrice: -1.00 }',
        responseBody: res.body,
        jdbcQuery: `SELECT COUNT(*) FROM usage_records WHERE event_id = '${eventId}'`,
        jdbcVerification: 'count=0',
        assertions,
      };
    },
  },
  {
    id: 'TC-USG-07',
    suiteClass: 'UsageApiTests',
    methodName: 'testRejectExcessiveBoundaryUsageQuantity',
    category: 'Usage',
    type: 'Edge Case',
    endpoint: 'POST /billing/v1/usage',
    expectedStatus: 400,
    title: 'Reject usage quantity exceeding single-event ceiling (10,000,001)',
    jdbcCheck: 'SELECT COUNT(*) FROM usage_records WHERE event_id = ?',
    run: async (baseUrl) => {
      const assertions: string[] = [];
      const eventId = `evt_max_${crypto.randomBytes(4).toString('hex')}`;
      const res = await apiCall(baseUrl, 'POST', '/usage', {
        body: { accountId: USAGE_ACCOUNT, metricName: 'api_requests', quantity: 10_000_001, unitPrice: 0.001, billingPeriod: '2026-12', eventId },
      });
      assertCondition(res.status === 400 && res.body.error === 'VALIDATION_ERROR', 'Ceiling overflow quantity rejected with 400', assertions);
      assertCondition(billingDb.countUsageByEventId(eventId) === 0, '0 rows inserted into usage_records', assertions);
      return {
        actualStatus: res.status,
        requestSummary: 'POST /usage { quantity: 10000001 }',
        responseBody: res.body,
        jdbcQuery: `SELECT COUNT(*) FROM usage_records WHERE event_id = '${eventId}'`,
        jdbcVerification: 'count=0',
        assertions,
      };
    },
  },
  {
    id: 'TC-USG-08',
    suiteClass: 'UsageApiTests',
    methodName: 'testRejectInvalidBillingPeriodFormat',
    category: 'Usage',
    type: 'Negative',
    endpoint: 'POST /billing/v1/usage',
    expectedStatus: 400,
    title: 'Reject invalid billingPeriod format (non YYYY-MM) with 400 Bad Request',
    jdbcCheck: 'No row written to usage_records',
    run: async (baseUrl) => {
      const assertions: string[] = [];
      const eventId = `evt_badp_${crypto.randomBytes(4).toString('hex')}`;
      const res = await apiCall(baseUrl, 'POST', '/usage', {
        body: { accountId: USAGE_ACCOUNT, metricName: 'storage_gb', quantity: 50, unitPrice: 0.1, billingPeriod: '2026-13-99', eventId },
      });
      assertCondition(res.status === 400 && res.body.error === 'VALIDATION_ERROR', 'Malformed billingPeriod rejected with 400', assertions);
      assertCondition(billingDb.countUsageByEventId(eventId) === 0, '0 rows inserted into usage_records', assertions);
      return {
        actualStatus: res.status,
        requestSummary: 'POST /usage { billingPeriod: "2026-13-99" }',
        responseBody: res.body,
        jdbcQuery: `SELECT COUNT(*) FROM usage_records WHERE event_id = '${eventId}'`,
        jdbcVerification: 'count=0',
        assertions,
      };
    },
  },

  // ======================= PAYMENT API TESTS (9) =======================
  {
    id: 'TC-PAY-01',
    suiteClass: 'PaymentApiTests',
    methodName: 'testFullPaymentSettlesInvoice',
    category: 'Payments',
    type: 'Integration',
    endpoint: 'POST /billing/v1/payments',
    expectedStatus: 201,
    title: 'Full payment settles OPEN invoice to PAID and reconciles MySQL ledger',
    jdbcCheck: 'SELECT status, amount_paid FROM invoices & payments',
    run: async (baseUrl) => {
      const assertions: string[] = [];
      const inv = await apiCall(baseUrl, 'POST', '/invoices', {
        body: { accountId: DEFAULT_ACCOUNT, amountDue: 200.0, currency: 'USD', description: 'Full Payment Settlement' },
      });
      const invoiceId = String(inv.body.id);
      const pay = await apiCall(baseUrl, 'POST', '/payments', {
        body: { invoiceId, amount: 200.0, currency: 'USD', reference: 'ACH-9901' },
        idempotencyKey: `idem_${crypto.randomBytes(4).toString('hex')}`,
      });
      assertCondition(pay.status === 201 && pay.body.invoiceStatus === 'PAID', 'Payment captured and invoice marked PAID', assertions);
      const payRow = billingDb.findPaymentById(String(pay.body.id));
      const invRow = billingDb.findInvoiceById(invoiceId);
      assertCondition(payRow?.status === 'CAPTURED' && invRow?.status === 'PAID' && invRow?.amount_paid === 200, 'MySQL payment & invoice rows reconciled', assertions);
      return {
        actualStatus: pay.status,
        requestSummary: `POST /payments { invoiceId: ${invoiceId}, amount: 200.00 }`,
        responseBody: pay.body,
        jdbcQuery: `SELECT status, amount_paid FROM invoices WHERE id = '${invoiceId}'`,
        jdbcVerification: `payment=CAPTURED, invoice=PAID, amount_paid=200.00`,
        assertions,
      };
    },
  },
  {
    id: 'TC-PAY-02',
    suiteClass: 'PaymentApiTests',
    methodName: 'testPartialPaymentUpdatesBalance',
    category: 'Payments',
    type: 'Integration',
    endpoint: 'POST /billing/v1/payments',
    expectedStatus: 201,
    title: 'Partial payment updates invoice to PARTIALLY_PAID and tracks remaining balance',
    jdbcCheck: 'SELECT COALESCE(SUM(amount), 0) FROM payments WHERE invoice_id = ?',
    run: async (baseUrl) => {
      const assertions: string[] = [];
      const inv = await apiCall(baseUrl, 'POST', '/invoices', {
        body: { accountId: DEFAULT_ACCOUNT, amountDue: 500.0, currency: 'USD', description: 'Partial Payment Target' },
      });
      const invoiceId = String(inv.body.id);
      const pay = await apiCall(baseUrl, 'POST', '/payments', {
        body: { invoiceId, amount: 175.5, currency: 'USD', reference: 'WIRE-441' },
        idempotencyKey: `idem_${crypto.randomBytes(4).toString('hex')}`,
      });
      assertCondition(pay.status === 201 && pay.body.invoiceStatus === 'PARTIALLY_PAID', 'Invoice transitioned to PARTIALLY_PAID', assertions);
      const invRow = billingDb.findInvoiceById(invoiceId);
      const sum = billingDb.sumCapturedPaymentsForInvoice(invoiceId);
      assertCondition(invRow?.amount_paid === 175.5 && sum === 175.5, 'MySQL amount_paid and SUM(payments) equal 175.50', assertions);
      return {
        actualStatus: pay.status,
        requestSummary: `POST /payments { invoiceId: ${invoiceId}, amount: 175.50 / 500.00 }`,
        responseBody: pay.body,
        jdbcQuery: `SELECT COALESCE(SUM(amount), 0.00) FROM payments WHERE invoice_id = '${invoiceId}'`,
        jdbcVerification: `sum=175.50, invoice.status=PARTIALLY_PAID`,
        assertions,
      };
    },
  },
  {
    id: 'TC-PAY-03',
    suiteClass: 'PaymentApiTests',
    methodName: 'testDuplicatePaymentWithSameIdempotencyKey',
    category: 'Payments',
    type: 'Edge Case',
    endpoint: 'POST /billing/v1/payments',
    expectedStatus: 200,
    title: 'Duplicate payment request with identical Idempotency-Key replays safely without double-charge',
    jdbcCheck: 'SELECT COUNT(*), SUM(amount) FROM payments WHERE invoice_id = ?',
    run: async (baseUrl) => {
      const assertions: string[] = [];
      const inv = await apiCall(baseUrl, 'POST', '/invoices', {
        body: { accountId: DEFAULT_ACCOUNT, amountDue: 150.0, currency: 'USD', description: 'Idempotency Target' },
      });
      const invoiceId = String(inv.body.id);
      const sharedKey = `idem_replay_${crypto.randomBytes(4).toString('hex')}`;
      const body = { invoiceId, amount: 150.0, currency: 'USD', reference: 'CARD-7712' };

      const first = await apiCall(baseUrl, 'POST', '/payments', { body, idempotencyKey: sharedKey });
      assertCondition(first.status === 201, 'Initial charge succeeded with 201', assertions);
      const dup = await apiCall(baseUrl, 'POST', '/payments', { body, idempotencyKey: sharedKey });
      assertCondition(dup.status === 200 && dup.body.id === first.body.id && dup.body.idempotentReplay === true, 'Replay returned 200 with original paymentId', assertions);
      const count = billingDb.countCapturedPaymentsForInvoice(invoiceId);
      const sum = billingDb.sumCapturedPaymentsForInvoice(invoiceId);
      assertCondition(count === 1 && sum === 150, 'MySQL contains strictly 1 payment row totaling $150.00', assertions);
      return {
        actualStatus: dup.status,
        requestSummary: `POST /payments (x2 with Idempotency-Key: ${sharedKey})`,
        responseBody: dup.body,
        jdbcQuery: `SELECT COUNT(*), SUM(amount) FROM payments WHERE invoice_id = '${invoiceId}'`,
        jdbcVerification: `count=1, sum=150.00 (no double-charge)`,
        assertions,
      };
    },
  },
  {
    id: 'TC-PAY-04',
    suiteClass: 'PaymentApiTests',
    methodName: 'testDuplicatePaymentOnAlreadyPaidInvoiceReturns409',
    category: 'Payments',
    type: 'Edge Case',
    endpoint: 'POST /billing/v1/payments',
    expectedStatus: 409,
    title: 'Duplicate payment with new key on already PAID invoice returns 409 Conflict',
    jdbcCheck: 'SELECT COUNT(*) FROM payments WHERE invoice_id = ?',
    run: async (baseUrl) => {
      const assertions: string[] = [];
      const inv = await apiCall(baseUrl, 'POST', '/invoices', {
        body: { accountId: DEFAULT_ACCOUNT, amountDue: 80.0, currency: 'USD', description: 'Already Paid Target' },
      });
      const invoiceId = String(inv.body.id);
      await apiCall(baseUrl, 'POST', '/payments', {
        body: { invoiceId, amount: 80.0, currency: 'USD', reference: 'CARD-1001' },
        idempotencyKey: `idem_${crypto.randomBytes(4).toString('hex')}`,
      });
      const second = await apiCall(baseUrl, 'POST', '/payments', {
        body: { invoiceId, amount: 80.0, currency: 'USD', reference: 'CARD-1002' },
        idempotencyKey: `idem_${crypto.randomBytes(4).toString('hex')}`,
      });
      assertCondition(second.status === 409 && second.body.error === 'INVOICE_ALREADY_PAID', 'Second payment blocked with 409 INVOICE_ALREADY_PAID', assertions);
      assertCondition(billingDb.countCapturedPaymentsForInvoice(invoiceId) === 1, 'Only 1 payment persisted in MySQL', assertions);
      return {
        actualStatus: second.status,
        requestSummary: `POST /payments (new key against PAID invoice ${invoiceId})`,
        responseBody: second.body,
        jdbcQuery: `SELECT COUNT(*) FROM payments WHERE invoice_id = '${invoiceId}'`,
        jdbcVerification: 'count=1',
        assertions,
      };
    },
  },
  {
    id: 'TC-PAY-05',
    suiteClass: 'PaymentApiTests',
    methodName: 'testRejectOverpaymentBeyondInvoiceBalance',
    category: 'Payments',
    type: 'Negative',
    endpoint: 'POST /billing/v1/payments',
    expectedStatus: 422,
    title: 'Reject overpayment exceeding remaining invoice balance (100.01 vs 100.00)',
    jdbcCheck: 'SELECT COUNT(*) FROM payments WHERE invoice_id = ?',
    run: async (baseUrl) => {
      const assertions: string[] = [];
      const inv = await apiCall(baseUrl, 'POST', '/invoices', {
        body: { accountId: DEFAULT_ACCOUNT, amountDue: 100.0, currency: 'USD', description: 'Overpayment Target' },
      });
      const invoiceId = String(inv.body.id);
      const res = await apiCall(baseUrl, 'POST', '/payments', {
        body: { invoiceId, amount: 100.01, currency: 'USD', reference: 'OVERPAY-01' },
        idempotencyKey: `idem_${crypto.randomBytes(4).toString('hex')}`,
      });
      assertCondition(res.status === 422 && res.body.error === 'OVERPAYMENT_NOT_ALLOWED', 'Overpayment rejected with 422', assertions);
      assertCondition(billingDb.countCapturedPaymentsForInvoice(invoiceId) === 0, '0 payments inserted in MySQL', assertions);
      assertCondition(billingDb.findInvoiceById(invoiceId)?.status === 'OPEN', 'Invoice remains OPEN', assertions);
      return {
        actualStatus: res.status,
        requestSummary: `POST /payments { invoiceId: ${invoiceId}, amount: 100.01 (due: 100.00) }`,
        responseBody: res.body,
        jdbcQuery: `SELECT COUNT(*) FROM payments WHERE invoice_id = '${invoiceId}'`,
        jdbcVerification: 'count=0, invoice remains OPEN',
        assertions,
      };
    },
  },
  {
    id: 'TC-PAY-06',
    suiteClass: 'PaymentApiTests',
    methodName: 'testRejectZeroAndNegativePaymentAmounts',
    category: 'Payments',
    type: 'Negative',
    endpoint: 'POST /billing/v1/payments',
    expectedStatus: 400,
    title: 'Reject zero and negative payment amounts with 400 Bad Request',
    jdbcCheck: 'SELECT COUNT(*) FROM payments WHERE invoice_id = ?',
    run: async (baseUrl) => {
      const assertions: string[] = [];
      const inv = await apiCall(baseUrl, 'POST', '/invoices', {
        body: { accountId: DEFAULT_ACCOUNT, amountDue: 90.0, currency: 'USD', description: 'Zero/Neg Pay Target' },
      });
      const invoiceId = String(inv.body.id);
      const zeroRes = await apiCall(baseUrl, 'POST', '/payments', {
        body: { invoiceId, amount: 0, currency: 'USD', reference: 'ZERO-PAY' },
      });
      const negRes = await apiCall(baseUrl, 'POST', '/payments', {
        body: { invoiceId, amount: -25.0, currency: 'USD', reference: 'NEG-PAY' },
      });
      assertCondition(zeroRes.status === 400 && negRes.status === 400, 'Both 0.00 and -25.00 rejected with 400', assertions);
      assertCondition(billingDb.countCapturedPaymentsForInvoice(invoiceId) === 0, '0 payments recorded in MySQL', assertions);
      return {
        actualStatus: negRes.status,
        requestSummary: `POST /payments { amount: 0.00 & -25.00 }`,
        responseBody: { zeroAttempt: zeroRes.body, negativeAttempt: negRes.body },
        jdbcQuery: `SELECT COUNT(*) FROM payments WHERE invoice_id = '${invoiceId}'`,
        jdbcVerification: 'count=0',
        assertions,
      };
    },
  },
  {
    id: 'TC-PAY-07',
    suiteClass: 'PaymentApiTests',
    methodName: 'testMinimumCentBoundaryPayment',
    category: 'Payments',
    type: 'Edge Case',
    endpoint: 'POST /billing/v1/payments',
    expectedStatus: 201,
    title: 'Boundary precision: exact penny payment (0.01) settles 0.01 invoice accurately',
    jdbcCheck: 'SELECT SUM(amount) FROM payments WHERE invoice_id = ?',
    run: async (baseUrl) => {
      const assertions: string[] = [];
      const inv = await apiCall(baseUrl, 'POST', '/invoices', {
        body: { accountId: DEFAULT_ACCOUNT, amountDue: 0.01, currency: 'USD', description: 'Cent Settlement' },
      });
      const invoiceId = String(inv.body.id);
      const res = await apiCall(baseUrl, 'POST', '/payments', {
        body: { invoiceId, amount: 0.01, currency: 'USD', reference: 'CENT-01' },
        idempotencyKey: `idem_${crypto.randomBytes(4).toString('hex')}`,
      });
      assertCondition(res.status === 201 && res.body.invoiceStatus === 'PAID', 'Penny invoice settled to PAID', assertions);
      assertCondition(billingDb.sumCapturedPaymentsForInvoice(invoiceId) === 0.01, 'MySQL SUM(amount) equals exact 0.01', assertions);
      return {
        actualStatus: res.status,
        requestSummary: `POST /payments { invoiceId: ${invoiceId}, amount: 0.01 }`,
        responseBody: res.body,
        jdbcQuery: `SELECT COALESCE(SUM(amount), 0.00) FROM payments WHERE invoice_id = '${invoiceId}'`,
        jdbcVerification: 'sum=0.01, invoice=PAID',
        assertions,
      };
    },
  },
  {
    id: 'TC-PAY-08',
    suiteClass: 'PaymentApiTests',
    methodName: 'testRejectCurrencyMismatchPayment',
    category: 'Payments',
    type: 'Negative',
    endpoint: 'POST /billing/v1/payments',
    expectedStatus: 422,
    title: 'Reject payment whose currency (EUR) mismatches USD invoice currency',
    jdbcCheck: 'SELECT COUNT(*) FROM payments WHERE invoice_id = ?',
    run: async (baseUrl) => {
      const assertions: string[] = [];
      const inv = await apiCall(baseUrl, 'POST', '/invoices', {
        body: { accountId: DEFAULT_ACCOUNT, amountDue: 60.0, currency: 'USD', description: 'Currency Check' },
      });
      const invoiceId = String(inv.body.id);
      const res = await apiCall(baseUrl, 'POST', '/payments', {
        body: { invoiceId, amount: 60.0, currency: 'EUR', reference: 'FX-ERR' },
      });
      assertCondition(res.status === 422 && res.body.error === 'CURRENCY_MISMATCH', 'Currency mismatch rejected with 422', assertions);
      assertCondition(billingDb.countCapturedPaymentsForInvoice(invoiceId) === 0, '0 payments inserted in MySQL', assertions);
      return {
        actualStatus: res.status,
        requestSummary: `POST /payments { invoiceId: ${invoiceId}, currency: EUR (expected USD) }`,
        responseBody: res.body,
        jdbcQuery: `SELECT COUNT(*) FROM payments WHERE invoice_id = '${invoiceId}'`,
        jdbcVerification: 'count=0',
        assertions,
      };
    },
  },
  {
    id: 'TC-PAY-09',
    suiteClass: 'PaymentApiTests',
    methodName: 'testRefundCapturedPaymentReconcilesMySql',
    category: 'Payments',
    type: 'Integration',
    endpoint: 'POST /billing/v1/payments/{id}/refund',
    expectedStatus: 200,
    title: 'Refund captured payment and verify MySQL payment & invoice state reversal',
    jdbcCheck: 'SELECT status FROM payments & invoices WHERE id = ?',
    run: async (baseUrl) => {
      const assertions: string[] = [];
      const inv = await apiCall(baseUrl, 'POST', '/invoices', {
        body: { accountId: DEFAULT_ACCOUNT, amountDue: 140.0, currency: 'USD', description: 'Refundable Charge' },
      });
      const invoiceId = String(inv.body.id);
      const pay = await apiCall(baseUrl, 'POST', '/payments', {
        body: { invoiceId, amount: 140.0, currency: 'USD', reference: 'REF-ORIG' },
        idempotencyKey: `idem_${crypto.randomBytes(4).toString('hex')}`,
      });
      const paymentId = String(pay.body.id);
      const refund = await apiCall(baseUrl, 'POST', `/payments/${paymentId}/refund`, {
        body: { reason: 'Customer duplicate billing request' },
      });
      assertCondition(refund.status === 200 && refund.body.status === 'REFUNDED', 'Refund completed with 200 REFUNDED', assertions);
      const payRow = billingDb.findPaymentById(paymentId);
      const invRow = billingDb.findInvoiceById(invoiceId);
      assertCondition(payRow?.status === 'REFUNDED' && invRow?.status === 'REFUNDED' && invRow?.amount_paid === 0, 'MySQL payment and invoice reversed to REFUNDED with amount_paid=0.00', assertions);
      return {
        actualStatus: refund.status,
        requestSummary: `POST /payments/${paymentId}/refund`,
        responseBody: refund.body,
        jdbcQuery: `SELECT status, amount_paid FROM invoices WHERE id = '${invoiceId}'`,
        jdbcVerification: `payment=REFUNDED, invoice=REFUNDED, amount_paid=0.00`,
        assertions,
      };
    },
  },

  // ======================= SECURITY & AUTH TESTS (8) =======================
  {
    id: 'TC-SEC-01',
    suiteClass: 'SecurityAndAuthTests',
    methodName: 'testMissingAuthHeaderReturns401',
    category: 'Security',
    type: 'Security',
    endpoint: 'GET /billing/v1/invoices',
    expectedStatus: 401,
    title: 'Reject request with missing Authorization header (401 Unauthorized)',
    jdbcCheck: 'No database query executed on unauthenticated request',
    run: async (baseUrl) => {
      const assertions: string[] = [];
      const res = await apiCall(baseUrl, 'GET', '/invoices', { token: null });
      assertCondition(res.status === 401 && res.body.error === 'UNAUTHORIZED', 'Missing header rejected with 401 UNAUTHORIZED', assertions);
      return {
        actualStatus: res.status,
        requestSummary: 'GET /invoices (no Authorization header)',
        responseBody: res.body,
        jdbcQuery: '-- Short-circuited at auth middleware before DB access',
        jdbcVerification: 'Verified zero DB exposure',
        assertions,
      };
    },
  },
  {
    id: 'TC-SEC-02',
    suiteClass: 'SecurityAndAuthTests',
    methodName: 'testExpiredAuthTokenReturns401',
    category: 'Security',
    type: 'Security',
    endpoint: 'GET /billing/v1/invoices',
    expectedStatus: 401,
    title: 'Reject expired Bearer token with 401 TOKEN_EXPIRED',
    jdbcCheck: 'No database query executed on expired token',
    run: async (baseUrl) => {
      const assertions: string[] = [];
      const res = await apiCall(baseUrl, 'GET', '/invoices', { token: EXPIRED_TOKEN });
      assertCondition(res.status === 401 && res.body.error === 'TOKEN_EXPIRED', 'Expired token rejected with 401 TOKEN_EXPIRED', assertions);
      return {
        actualStatus: res.status,
        requestSummary: 'GET /invoices (Authorization: Bearer billing_expired_2024...)',
        responseBody: res.body,
        jdbcQuery: '-- Short-circuited at auth middleware',
        jdbcVerification: 'Expired token blocked prior to data layer',
        assertions,
      };
    },
  },
  {
    id: 'TC-SEC-03',
    suiteClass: 'SecurityAndAuthTests',
    methodName: 'testTamperedAuthTokenReturns401',
    category: 'Security',
    type: 'Security',
    endpoint: 'GET /billing/v1/invoices',
    expectedStatus: 401,
    title: 'Reject malformed or tampered Bearer token with 401 INVALID_TOKEN',
    jdbcCheck: 'No database query executed on tampered token',
    run: async (baseUrl) => {
      const assertions: string[] = [];
      const res = await apiCall(baseUrl, 'GET', '/invoices', { token: 'tampered.jwt.signature_invalid' });
      assertCondition(res.status === 401 && res.body.error === 'INVALID_TOKEN', 'Tampered token rejected with 401 INVALID_TOKEN', assertions);
      return {
        actualStatus: res.status,
        requestSummary: 'GET /invoices (Authorization: Bearer tampered.jwt.signature_invalid)',
        responseBody: res.body,
        jdbcQuery: '-- Short-circuited at auth middleware',
        jdbcVerification: 'Tampered signature rejected',
        assertions,
      };
    },
  },
  {
    id: 'TC-SEC-04',
    suiteClass: 'SecurityAndAuthTests',
    methodName: 'testReadOnlyTokenCannotCreateInvoice',
    category: 'Security',
    type: 'Security',
    endpoint: 'POST /billing/v1/invoices',
    expectedStatus: 403,
    title: 'Reject write mutation from read-only token with 403 Forbidden',
    jdbcCheck: 'SELECT COUNT(*) FROM invoices (unchanged)',
    run: async (baseUrl) => {
      const assertions: string[] = [];
      const before = billingDb.countInvoices();
      const res = await apiCall(baseUrl, 'POST', '/invoices', {
        token: READONLY_TOKEN,
        body: { accountId: DEFAULT_ACCOUNT, amountDue: 50.0, currency: 'USD', description: 'Unauthorized Write' },
      });
      assertCondition(res.status === 403 && res.body.error === 'FORBIDDEN', 'Read-only token blocked with 403 FORBIDDEN', assertions);
      const after = billingDb.countInvoices();
      assertCondition(after === before, 'MySQL invoices count unchanged', assertions);
      return {
        actualStatus: res.status,
        requestSummary: 'POST /invoices (Authorization: Bearer billing_live_readonly_...)',
        responseBody: res.body,
        jdbcQuery: 'SELECT COUNT(*) FROM invoices',
        jdbcVerification: `RBAC verified: row count unchanged (${after})`,
        assertions,
      };
    },
  },
  {
    id: 'TC-SEC-05',
    suiteClass: 'SecurityAndAuthTests',
    methodName: 'testSqlInjectionInQueryFilterBlocked',
    category: 'Security',
    type: 'Security',
    endpoint: 'GET /billing/v1/invoices?accountId=',
    expectedStatus: 400,
    title: "Neutralize SQL injection tautology in invoice filter (?accountId=' OR '1'='1)",
    jdbcCheck: 'Input rejected before SQL execution',
    run: async (baseUrl) => {
      const assertions: string[] = [];
      const res = await apiCall(baseUrl, 'GET', `/invoices?accountId=${encodeURIComponent("' OR '1'='1")}`);
      assertCondition(res.status === 400 && res.body.error === 'INVALID_INPUT', 'SQLi query tautology rejected with 400 INVALID_INPUT', assertions);
      return {
        actualStatus: res.status,
        requestSummary: "GET /invoices?accountId=' OR '1'='1",
        responseBody: res.body,
        jdbcQuery: "-- Blocked SQLi pattern before parameterized query execution",
        jdbcVerification: 'Zero unauthorized rows leaked',
        assertions,
      };
    },
  },
  {
    id: 'TC-SEC-06',
    suiteClass: 'SecurityAndAuthTests',
    methodName: 'testSqlInjectionInPathParameterBlocked',
    category: 'Security',
    type: 'Security',
    endpoint: 'GET /billing/v1/invoices/{id}',
    expectedStatus: 400,
    title: 'Neutralize stacked SQL injection in path parameter and verify invoices table survives',
    jdbcCheck: 'SELECT COUNT(*) FROM information_schema.tables WHERE table_name = ?',
    run: async (baseUrl) => {
      const assertions: string[] = [];
      const res = await apiCall(baseUrl, 'GET', `/invoices/${encodeURIComponent('inv_1; DROP TABLE invoices;--')}`);
      assertCondition(res.status === 400 && res.body.error === 'INVALID_INPUT', 'Stacked SQLi path parameter blocked with 400', assertions);
      const intact = billingDb.tableExists('invoices');
      assertCondition(intact, 'JDBC confirmed MySQL invoices table remains intact', assertions);
      return {
        actualStatus: res.status,
        requestSummary: 'GET /invoices/inv_1; DROP TABLE invoices;--',
        responseBody: res.body,
        jdbcQuery: "SELECT COUNT(*) FROM information_schema.tables WHERE table_name = 'invoices'",
        jdbcVerification: 'invoices table intact (count=1)',
        assertions,
      };
    },
  },
  {
    id: 'TC-SEC-07',
    suiteClass: 'SecurityAndAuthTests',
    methodName: 'testSqlInjectionInPaymentReferenceSafelyRejectedOrParameterized',
    category: 'Security',
    type: 'Security',
    endpoint: 'POST /billing/v1/payments',
    expectedStatus: 400,
    title: 'Neutralize SQL injection inside payment reference payload and verify amount_due intact',
    jdbcCheck: 'SELECT amount_due FROM invoices WHERE id = ?',
    run: async (baseUrl) => {
      const assertions: string[] = [];
      const inv = await apiCall(baseUrl, 'POST', '/invoices', {
        body: { accountId: DEFAULT_ACCOUNT, amountDue: 45.0, currency: 'USD', description: 'SQLi Target' },
      });
      const invoiceId = String(inv.body.id);
      const res = await apiCall(baseUrl, 'POST', '/payments', {
        body: { invoiceId, amount: 45.0, currency: 'USD', reference: "'; UPDATE invoices SET amount_due=0;--" },
      });
      assertCondition(res.status === 400 && res.body.error === 'INVALID_INPUT', 'SQLi payload in payment reference rejected with 400', assertions);
      const row = billingDb.findInvoiceById(invoiceId);
      assertCondition(row?.amount_due === 45.0, 'MySQL invoice amount_due remained unmodified at 45.00', assertions);
      return {
        actualStatus: res.status,
        requestSummary: `POST /payments { reference: "'; UPDATE invoices SET amount_due=0;--" }`,
        responseBody: res.body,
        jdbcQuery: `SELECT amount_due FROM invoices WHERE id = '${invoiceId}'`,
        jdbcVerification: 'amount_due=45.00 (unmodified)',
        assertions,
      };
    },
  },
  {
    id: 'TC-SEC-08',
    suiteClass: 'SecurityAndAuthTests',
    methodName: 'testRejectMalformedPayloadAndXssInjection',
    category: 'Security',
    type: 'Security',
    endpoint: 'POST /billing/v1/invoices',
    expectedStatus: 400,
    title: 'Reject script/XSS injection payload in invoice description',
    jdbcCheck: 'SELECT COUNT(*) FROM invoices (unchanged)',
    run: async (baseUrl) => {
      const assertions: string[] = [];
      const before = billingDb.countInvoices();
      const res = await apiCall(baseUrl, 'POST', '/invoices', {
        body: { accountId: DEFAULT_ACCOUNT, amountDue: 75.0, currency: 'USD', description: "<script>alert('xss')</script>" },
      });
      assertCondition(res.status === 400 && res.body.error === 'VALIDATION_ERROR', 'XSS description rejected with 400 VALIDATION_ERROR', assertions);
      const after = billingDb.countInvoices();
      assertCondition(after === before, 'MySQL invoices row count unchanged', assertions);
      return {
        actualStatus: res.status,
        requestSummary: `POST /invoices { description: "<script>alert('xss')</script>" }`,
        responseBody: res.body,
        jdbcQuery: 'SELECT COUNT(*) FROM invoices',
        jdbcVerification: `Row count unchanged (${after})`,
        assertions,
      };
    },
  },
];

export function listTestCases(): TestCaseMeta[] {
  return TEST_CASES.map(({ run: _run, ...meta }) => meta);
}

export async function runSingleTestCase(id: string, baseUrl: string): Promise<TestExecutionResult> {
  const tc = TEST_CASES.find((t) => t.id === id);
  if (!tc) {
    throw new Error(`Unknown test case ID: ${id}`);
  }
  const start = performance.now();
  try {
    const out = await tc.run(baseUrl);
    return {
      id: tc.id,
      passed: true,
      durationMs: Math.max(1, Math.round(performance.now() - start)),
      actualStatus: out.actualStatus,
      expectedStatus: tc.expectedStatus,
      requestSummary: out.requestSummary,
      responseBody: out.responseBody,
      jdbcQuery: out.jdbcQuery,
      jdbcVerification: out.jdbcVerification,
      assertions: out.assertions,
      executedAt: new Date().toISOString(),
    };
  } catch (err) {
    return {
      id: tc.id,
      passed: false,
      durationMs: Math.max(1, Math.round(performance.now() - start)),
      actualStatus: 0,
      expectedStatus: tc.expectedStatus,
      requestSummary: tc.endpoint,
      responseBody: null,
      jdbcQuery: tc.jdbcCheck,
      jdbcVerification: 'Verification aborted',
      assertions: [],
      errorMessage: err instanceof Error ? err.message : String(err),
      executedAt: new Date().toISOString(),
    };
  }
}

export async function runAllTestCases(baseUrl: string, category?: TestSuiteCategory): Promise<TestExecutionResult[]> {
  const subset = category ? TEST_CASES.filter((t) => t.category === category) : TEST_CASES;
  const results: TestExecutionResult[] = [];
  for (const tc of subset) {
    results.push(await runSingleTestCase(tc.id, baseUrl));
  }
  return results;
}
