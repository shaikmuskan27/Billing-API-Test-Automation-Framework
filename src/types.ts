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

export interface AccountRow {
  id: string;
  name: string;
  email: string;
  plan_tier: string;
  created_at: string;
}

export interface InvoiceRow {
  id: string;
  account_id: string;
  amount_due: number;
  amount_paid: number;
  currency: string;
  status: string;
  description: string;
  created_at: string;
}

export interface UsageRow {
  id: string;
  account_id: string;
  metric_name: string;
  quantity: number;
  unit_price: number;
  billing_period: string;
  event_id: string;
  created_at: string;
}

export interface PaymentRow {
  id: string;
  invoice_id: string;
  amount: number;
  currency: string;
  status: string;
  idempotency_key: string | null;
  reference: string;
  created_at: string;
}

export interface JdbcAuditEntry {
  id: string;
  timestamp: string;
  sql: string;
  params: (string | number)[];
  rowCount: number;
  resultSummary: string;
}

export interface DbSnapshot {
  accounts: AccountRow[];
  invoices: InvoiceRow[];
  usage_records: UsageRow[];
  payments: PaymentRow[];
  jdbcLog: JdbcAuditEntry[];
}

export interface RepoFileEntry {
  path: string;
  size: number;
  lines: number;
  language: string;
}
