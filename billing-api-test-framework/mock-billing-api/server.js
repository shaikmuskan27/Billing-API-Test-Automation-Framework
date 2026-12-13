import express from 'express';
import mysql from 'mysql2/promise';
import crypto from 'crypto';

const app = express();
const PORT = Number(process.env.PORT || 8080);

const ADMIN_TOKEN = process.env.AUTH_ADMIN_TOKEN || 'billing_live_admin_9f8a7b6c5d4e3f2a1b0c';
const READONLY_TOKEN = process.env.AUTH_READONLY_TOKEN || 'billing_live_readonly_1a2b3c4d5e6f';
const EXPIRED_TOKEN = process.env.AUTH_EXPIRED_TOKEN || 'billing_expired_2024_01_01_deadbeef';

const pool = mysql.createPool({
  host: process.env.DB_HOST || 'localhost',
  port: Number(process.env.DB_PORT || 3306),
  database: process.env.DB_NAME || 'billing_db',
  user: process.env.DB_USER || 'billing_user',
  password: process.env.DB_PASSWORD || 'billing_pass',
  waitForConnections: true,
  connectionLimit: 10,
});

const SQLI_PATTERN = /('|--|;|\/\*|\*\/|\b(DROP|UNION|SELECT|INSERT|UPDATE|DELETE|OR\s+'?1'?\s*=\s*'?1)\b)/i;
const XSS_PATTERN = /<\s*script\b|javascript:/i;
const SAFE_ID_PATTERN = /^[a-zA-Z0-9_-]{3,64}$/;
const PERIOD_PATTERN = /^\d{4}-(0[1-9]|1[0-2])$/;

app.use(express.json({ limit: '64kb' }));

// Malformed JSON error handler
app.use((err, _req, res, next) => {
  if (err instanceof SyntaxError && 'body' in err) {
    return res.status(400).json({ error: 'MALFORMED_PAYLOAD', message: 'Request body contains invalid JSON syntax.' });
  }
  return next(err);
});

app.get('/health', async (_req, res) => {
  try {
    await pool.query('SELECT 1');
    res.json({ status: 'ok', database: 'mysql' });
  } catch (err) {
    res.status(503).json({ status: 'degraded', error: err.message });
  }
});

// Bearer Auth & RBAC Middleware
function authenticate(req, res, next) {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'UNAUTHORIZED', message: 'Missing Authorization Bearer header.' });
  }
  const token = header.slice('Bearer '.length).trim();
  if (token === EXPIRED_TOKEN) {
    return res.status(401).json({ error: 'TOKEN_EXPIRED', message: 'Bearer token has expired.' });
  }
  if (token === ADMIN_TOKEN) {
    req.role = 'ADMIN';
    return next();
  }
  if (token === READONLY_TOKEN) {
    req.role = 'READONLY';
    return next();
  }
  return res.status(401).json({ error: 'INVALID_TOKEN', message: 'Bearer token signature is invalid.' });
}

function requireAdmin(req, res, next) {
  if (req.role !== 'ADMIN') {
    return res.status(403).json({ error: 'FORBIDDEN', message: 'Insufficient role scope for write operation.' });
  }
  return next();
}

const router = express.Router();
router.use(authenticate);

// --- INVOICES ---
router.post('/invoices', requireAdmin, async (req, res) => {
  const { accountId, amountDue, currency = 'USD', description = '' } = req.body || {};
  if (!accountId || !SAFE_ID_PATTERN.test(String(accountId))) {
    return res.status(400).json({ error: 'INVALID_INPUT', message: 'Invalid accountId format.' });
  }
  const amount = Number(amountDue);
  if (!Number.isFinite(amount) || amount <= 0 || amount > 1000000) {
    return res.status(400).json({ error: 'VALIDATION_ERROR', message: 'amountDue must be between 0.01 and 1000000.00.' });
  }
  if (XSS_PATTERN.test(String(description)) || SQLI_PATTERN.test(String(description))) {
    return res.status(400).json({ error: 'VALIDATION_ERROR', message: 'Description contains disallowed markup or SQL patterns.' });
  }
  const id = `inv_${crypto.randomBytes(6).toString('hex')}`;
  await pool.execute(
    'INSERT INTO invoices (id, account_id, amount_due, amount_paid, currency, status, description) VALUES (?, ?, ?, 0.00, ?, ?, ?)',
    [id, accountId, amount.toFixed(2), String(currency).toUpperCase(), 'OPEN', String(description).slice(0, 255)]
  );
  return res.status(201).json({
    id,
    accountId,
    amountDue: Number(amount.toFixed(2)),
    amountPaid: 0,
    currency: String(currency).toUpperCase(),
    status: 'OPEN',
    description,
  });
});

router.get('/invoices', async (req, res) => {
  const { accountId, status } = req.query;
  if (accountId && (SQLI_PATTERN.test(String(accountId)) || !SAFE_ID_PATTERN.test(String(accountId)))) {
    return res.status(400).json({ error: 'INVALID_INPUT', message: 'Invalid accountId filter.' });
  }
  if (status && SQLI_PATTERN.test(String(status))) {
    return res.status(400).json({ error: 'INVALID_INPUT', message: 'Invalid status filter.' });
  }
  const conditions = [];
  const params = [];
  if (accountId) {
    conditions.push('account_id = ?');
    params.push(String(accountId));
  }
  if (status) {
    conditions.push('status = ?');
    params.push(String(status));
  }
  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  const [rows] = await pool.execute(
    `SELECT id, account_id AS accountId, CAST(amount_due AS DOUBLE) AS amountDue, CAST(amount_paid AS DOUBLE) AS amountPaid, currency, status, description FROM invoices ${where} ORDER BY created_at DESC`,
    params
  );
  return res.json({ data: rows });
});

router.get('/invoices/:id', async (req, res) => {
  const { id } = req.params;
  if (SQLI_PATTERN.test(id) || !SAFE_ID_PATTERN.test(id)) {
    return res.status(400).json({ error: 'INVALID_INPUT', message: 'Malformed invoice identifier.' });
  }
  const [rows] = await pool.execute(
    'SELECT id, account_id AS accountId, CAST(amount_due AS DOUBLE) AS amountDue, CAST(amount_paid AS DOUBLE) AS amountPaid, currency, status, description FROM invoices WHERE id = ?',
    [id]
  );
  if (!rows.length) {
    return res.status(404).json({ error: 'NOT_FOUND', message: 'Invoice not found.' });
  }
  return res.json(rows[0]);
});

router.patch('/invoices/:id/status', requireAdmin, async (req, res) => {
  const { id } = req.params;
  const { status } = req.body || {};
  const allowed = ['OPEN', 'OVERDUE', 'VOID'];
  if (!allowed.includes(status)) {
    return res.status(400).json({ error: 'VALIDATION_ERROR', message: 'Invalid target invoice status.' });
  }
  const [result] = await pool.execute('UPDATE invoices SET status = ? WHERE id = ?', [status, id]);
  if (result.affectedRows === 0) {
    return res.status(404).json({ error: 'NOT_FOUND', message: 'Invoice not found.' });
  }
  return res.json({ id, status });
});

router.post('/invoices/:id/void', requireAdmin, async (req, res) => {
  const { id } = req.params;
  const [result] = await pool.execute("UPDATE invoices SET status = 'VOID' WHERE id = ? AND status = 'OPEN'", [id]);
  if (result.affectedRows === 0) {
    return res.status(409).json({ error: 'INVALID_STATE', message: 'Only OPEN invoices can be voided.' });
  }
  return res.json({ id, status: 'VOID' });
});

// --- USAGE ---
router.post('/usage', requireAdmin, async (req, res) => {
  const { accountId, metricName, quantity, unitPrice, billingPeriod, eventId } = req.body || {};
  if (!accountId || !metricName || !eventId || !PERIOD_PATTERN.test(String(billingPeriod))) {
    return res.status(400).json({ error: 'VALIDATION_ERROR', message: 'Missing or invalid usage fields or billingPeriod (YYYY-MM).' });
  }
  const qty = Number(quantity);
  const price = Number(unitPrice);
  if (!Number.isInteger(qty) || qty <= 0 || qty > 10_000_000 || !Number.isFinite(price) || price <= 0) {
    return res.status(400).json({ error: 'VALIDATION_ERROR', message: 'Usage quantity must be 1..10,000,000 and unitPrice > 0.' });
  }
  const id = `usg_${crypto.randomBytes(6).toString('hex')}`;
  try {
    await pool.execute(
      'INSERT INTO usage_records (id, account_id, metric_name, quantity, unit_price, billing_period, event_id) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [id, accountId, metricName, qty, price.toFixed(4), billingPeriod, eventId]
    );
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') {
      return res.status(409).json({ error: 'DUPLICATE_EVENT', message: 'Usage eventId already recorded.' });
    }
    throw err;
  }
  const totalCost = Number((qty * price).toFixed(2));
  return res.status(201).json({ id, accountId, metricName, quantity: qty, unitPrice: price, billingPeriod, eventId, totalCost });
});

router.get('/usage/summary', async (req, res) => {
  const { accountId, billingPeriod } = req.query;
  const [rows] = await pool.execute(
    'SELECT COALESCE(SUM(quantity), 0) AS totalUnits, COALESCE(SUM(quantity * unit_price), 0) AS totalAmount FROM usage_records WHERE account_id = ? AND billing_period = ?',
    [String(accountId), String(billingPeriod)]
  );
  return res.json({
    accountId,
    billingPeriod,
    totalUnits: Number(rows[0].totalUnits),
    totalAmount: Number(Number(rows[0].totalAmount).toFixed(2)),
  });
});

router.post('/invoices/from-usage', requireAdmin, async (req, res) => {
  const { accountId, billingPeriod } = req.body || {};
  const [rows] = await pool.execute(
    'SELECT COALESCE(SUM(quantity * unit_price), 0) AS totalAmount FROM usage_records WHERE account_id = ? AND billing_period = ?',
    [accountId, billingPeriod]
  );
  const totalAmount = Number(Number(rows[0].totalAmount).toFixed(2));
  if (totalAmount <= 0) {
    return res.status(422).json({ error: 'NO_BILLABLE_USAGE', message: 'No billable usage found for period.' });
  }
  const id = `inv_${crypto.randomBytes(6).toString('hex')}`;
  const description = `Metered usage charges for ${billingPeriod}`;
  await pool.execute(
    'INSERT INTO invoices (id, account_id, amount_due, amount_paid, currency, status, description) VALUES (?, ?, ?, 0.00, ?, ?, ?)',
    [id, accountId, totalAmount.toFixed(2), 'USD', 'OPEN', description]
  );
  return res.status(201).json({ id, accountId, amountDue: totalAmount, amountPaid: 0, currency: 'USD', status: 'OPEN', description });
});

// --- PAYMENTS ---
router.post('/payments', requireAdmin, async (req, res) => {
  const { invoiceId, amount, currency = 'USD', reference = '' } = req.body || {};
  const idempotencyKey = req.headers['idempotency-key'] ? String(req.headers['idempotency-key']) : null;

  if (SQLI_PATTERN.test(String(reference)) || SQLI_PATTERN.test(String(invoiceId))) {
    return res.status(400).json({ error: 'INVALID_INPUT', message: 'Suspicious characters detected in payment payload.' });
  }
  const payAmount = Number(amount);
  if (!Number.isFinite(payAmount) || payAmount <= 0) {
    return res.status(400).json({ error: 'VALIDATION_ERROR', message: 'Payment amount must be greater than zero.' });
  }

  if (idempotencyKey) {
    const [existing] = await pool.execute('SELECT * FROM payments WHERE idempotency_key = ?', [idempotencyKey]);
    if (existing.length > 0) {
      const row = existing[0];
      return res.status(200).json({
        id: row.id,
        invoiceId: row.invoice_id,
        amount: Number(row.amount),
        currency: row.currency,
        status: row.status,
        idempotentReplay: true,
      });
    }
  }

  const [invRows] = await pool.execute('SELECT * FROM invoices WHERE id = ?', [invoiceId]);
  if (!invRows.length) {
    return res.status(404).json({ error: 'NOT_FOUND', message: 'Target invoice not found.' });
  }
  const inv = invRows[0];
  if (inv.status === 'PAID') {
    return res.status(409).json({ error: 'INVOICE_ALREADY_PAID', message: 'Invoice is already fully settled.' });
  }
  if (String(currency).toUpperCase() !== inv.currency) {
    return res.status(422).json({ error: 'CURRENCY_MISMATCH', message: `Expected ${inv.currency}.` });
  }
  const remaining = Number((Number(inv.amount_due) - Number(inv.amount_paid)).toFixed(2));
  if (payAmount > remaining) {
    return res.status(422).json({ error: 'OVERPAYMENT_NOT_ALLOWED', message: 'Payment exceeds remaining invoice balance.' });
  }

  const paymentId = `pay_${crypto.randomBytes(6).toString('hex')}`;
  const newPaid = Number((Number(inv.amount_paid) + payAmount).toFixed(2));
  const nextStatus = newPaid >= Number(inv.amount_due) ? 'PAID' : 'PARTIALLY_PAID';

  await pool.execute(
    'INSERT INTO payments (id, invoice_id, amount, currency, status, idempotency_key, reference) VALUES (?, ?, ?, ?, ?, ?, ?)',
    [paymentId, invoiceId, payAmount.toFixed(2), inv.currency, 'CAPTURED', idempotencyKey, reference]
  );
  await pool.execute('UPDATE invoices SET amount_paid = ?, status = ? WHERE id = ?', [newPaid.toFixed(2), nextStatus, invoiceId]);

  return res.status(201).json({
    id: paymentId,
    invoiceId,
    amount: payAmount,
    currency: inv.currency,
    status: 'CAPTURED',
    invoiceStatus: nextStatus,
    idempotentReplay: false,
  });
});

router.post('/payments/:id/refund', requireAdmin, async (req, res) => {
  const { id } = req.params;
  const [payRows] = await pool.execute('SELECT * FROM payments WHERE id = ?', [id]);
  if (!payRows.length) {
    return res.status(404).json({ error: 'NOT_FOUND', message: 'Payment not found.' });
  }
  const payment = payRows[0];
  await pool.execute("UPDATE payments SET status = 'REFUNDED' WHERE id = ?", [id]);
  await pool.execute(
    "UPDATE invoices SET amount_paid = GREATEST(0, amount_paid - ?), status = 'REFUNDED' WHERE id = ?",
    [payment.amount, payment.invoice_id]
  );
  return res.json({ id, invoiceId: payment.invoice_id, status: 'REFUNDED' });
});

app.use('/billing/v1', router);

app.listen(PORT, '0.0.0.0', () => {
  console.log(`Billing API SUT listening on port ${PORT}`);
});
