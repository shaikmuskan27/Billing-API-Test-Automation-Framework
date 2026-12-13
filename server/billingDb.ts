export interface AccountRow {
  id: string;
  name: string;
  email: string;
  plan_tier: 'STARTER' | 'GROWTH' | 'ENTERPRISE';
  created_at: string;
}

export interface InvoiceRow {
  id: string;
  account_id: string;
  amount_due: number;
  amount_paid: number;
  currency: string;
  status: 'OPEN' | 'PARTIALLY_PAID' | 'PAID' | 'OVERDUE' | 'VOID' | 'REFUNDED';
  description: string;
  created_at: string;
  updated_at: string;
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
  status: 'CAPTURED' | 'FAILED' | 'REFUNDED';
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

class BillingRelationalStore {
  accounts: AccountRow[] = [];
  invoices: InvoiceRow[] = [];
  usage_records: UsageRow[] = [];
  payments: PaymentRow[] = [];
  jdbcLog: JdbcAuditEntry[] = [];

  constructor() {
    this.reset();
  }

  reset() {
    const now = new Date().toISOString();
    this.accounts = [
      {
        id: 'acc_enterprise_01',
        name: 'Northwind Cloud Systems',
        email: 'billing@northwind.example',
        plan_tier: 'ENTERPRISE',
        created_at: now,
      },
      {
        id: 'acc_growth_02',
        name: 'Meridian Telemetry Labs',
        email: 'finance@meridian.example',
        plan_tier: 'GROWTH',
        created_at: now,
      },
      {
        id: 'acc_starter_03',
        name: 'Harbor Analytics Inc.',
        email: 'ap@harbor.example',
        plan_tier: 'STARTER',
        created_at: now,
      },
    ];
    this.invoices = [];
    this.usage_records = [];
    this.payments = [];
    this.jdbcLog = [];
  }

  logJdbc(sql: string, params: (string | number)[], rowCount: number, resultSummary: string) {
    this.jdbcLog.unshift({
      id: `jdbc_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      timestamp: new Date().toISOString(),
      sql,
      params,
      rowCount,
      resultSummary,
    });
    if (this.jdbcLog.length > 100) {
      this.jdbcLog.length = 100;
    }
  }

  findInvoiceById(id: string): InvoiceRow | undefined {
    const row = this.invoices.find((inv) => inv.id === id);
    this.logJdbc(
      'SELECT id, account_id, amount_due, amount_paid, currency, status, description FROM invoices WHERE id = ?',
      [id],
      row ? 1 : 0,
      row ? `status=${row.status}, amount_due=${row.amount_due.toFixed(2)}, amount_paid=${row.amount_paid.toFixed(2)}` : '0 rows'
    );
    return row;
  }

  countInvoices(): number {
    const count = this.invoices.length;
    this.logJdbc('SELECT COUNT(*) FROM invoices', [], 1, `count=${count}`);
    return count;
  }

  findUsageById(id: string): UsageRow | undefined {
    const row = this.usage_records.find((u) => u.id === id);
    this.logJdbc(
      'SELECT id, account_id, metric_name, quantity, unit_price, billing_period, event_id FROM usage_records WHERE id = ?',
      [id],
      row ? 1 : 0,
      row ? `quantity=${row.quantity}, event_id=${row.event_id}` : '0 rows'
    );
    return row;
  }

  countUsageByEventId(eventId: string): number {
    const count = this.usage_records.filter((u) => u.event_id === eventId).length;
    this.logJdbc('SELECT COUNT(*) FROM usage_records WHERE event_id = ?', [eventId], 1, `count=${count}`);
    return count;
  }

  findPaymentById(id: string): PaymentRow | undefined {
    const row = this.payments.find((p) => p.id === id);
    this.logJdbc(
      'SELECT id, invoice_id, amount, currency, status, idempotency_key, reference FROM payments WHERE id = ?',
      [id],
      row ? 1 : 0,
      row ? `status=${row.status}, amount=${row.amount.toFixed(2)}` : '0 rows'
    );
    return row;
  }

  countCapturedPaymentsForInvoice(invoiceId: string): number {
    const count = this.payments.filter((p) => p.invoice_id === invoiceId && p.status === 'CAPTURED').length;
    this.logJdbc(
      "SELECT COUNT(*) FROM payments WHERE invoice_id = ? AND status = 'CAPTURED'",
      [invoiceId],
      1,
      `count=${count}`
    );
    return count;
  }

  sumCapturedPaymentsForInvoice(invoiceId: string): number {
    const sum = Number(
      this.payments
        .filter((p) => p.invoice_id === invoiceId && p.status === 'CAPTURED')
        .reduce((acc, p) => acc + p.amount, 0)
        .toFixed(2)
    );
    this.logJdbc(
      "SELECT COALESCE(SUM(amount), 0.00) FROM payments WHERE invoice_id = ? AND status = 'CAPTURED'",
      [invoiceId],
      1,
      `sum=${sum.toFixed(2)}`
    );
    return sum;
  }

  tableExists(tableName: string): boolean {
    const exists = ['accounts', 'invoices', 'usage_records', 'payments'].includes(tableName);
    this.logJdbc(
      'SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = ?',
      [tableName],
      1,
      exists ? `table ${tableName} intact` : 'missing'
    );
    return exists;
  }

  snapshot() {
    return {
      accounts: this.accounts,
      invoices: [...this.invoices].reverse(),
      usage_records: [...this.usage_records].reverse(),
      payments: [...this.payments].reverse(),
      jdbcLog: this.jdbcLog.slice(0, 40),
    };
  }
}

export const billingDb = new BillingRelationalStore();
