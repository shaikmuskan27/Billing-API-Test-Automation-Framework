import express, { type NextFunction, type Request, type Response } from 'express';
import crypto from 'crypto';
import { billingDb } from './billingDb.ts';

export const ADMIN_TOKEN = 'billing_live_admin_9f8a7b6c5d4e3f2a1b0c';
export const READONLY_TOKEN = 'billing_live_readonly_1a2b3c4d5e6f';
export const EXPIRED_TOKEN = 'billing_expired_2024_01_01_deadbeef';

const SQLI_PATTERN = /('|--|;|\/\*|\*\/|\b(DROP|UNION|SELECT|INSERT|UPDATE|DELETE|OR\s+'?1'?\s*=\s*'?1)\b)/i;
const XSS_PATTERN = /<\s*script\b|javascript:/i;
const SAFE_ID_PATTERN = /^[a-zA-Z0-9_-]{3,64}$/;
const PERIOD_PATTERN = /^\d{4}-(0[1-9]|1[0-2])$/;

interface AuthenticatedRequest extends Request {
  role?: 'ADMIN' | 'READONLY';
}

function authenticate(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    res.status(401).json({ error: 'UNAUTHORIZED', message: 'Missing Authorization Bearer header.' });
    return;
  }
  const token = header.slice('Bearer '.length).trim();
  if (token === EXPIRED_TOKEN) {
    res.status(401).json({ error: 'TOKEN_EXPIRED', message: 'Bearer token has expired.' });
    return;
  }
  if (token === ADMIN_TOKEN) {
    req.role = 'ADMIN';
    next();
    return;
  }
  if (token === READONLY_TOKEN) {
    req.role = 'READONLY';
    next();
    return;
  }
  res.status(401).json({ error: 'INVALID_TOKEN', message: 'Bearer token signature is invalid.' });
}

function requireAdmin(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  if (req.role !== 'ADMIN') {
    res.status(403).json({ error: 'FORBIDDEN', message: 'Insufficient role scope for write operation.' });
    return;
  }
  next();
}

export function createBillingApiRouter() {
  const router = express.Router();
  router.use(authenticate);

  // --- INVOICES ---
  router.post('/invoices', requireAdmin, (req: Request, res: Response) => {
    const { accountId, amountDue, currency = 'USD', description = '' } = req.body || {};
    if (!accountId || !SAFE_ID_PATTERN.test(String(accountId))) {
      res.status(400).json({ error: 'INVALID_INPUT', message: 'Invalid accountId format.' });
      return;
    }
    const amount = Number(amountDue);
    if (!Number.isFinite(amount) || amount <= 0 || amount > 1000000) {
      res.status(400).json({ error: 'VALIDATION_ERROR', message: 'amountDue must be between 0.01 and 1000000.00.' });
      return;
    }
    if (XSS_PATTERN.test(String(description)) || SQLI_PATTERN.test(String(description))) {
      res.status(400).json({ error: 'VALIDATION_ERROR', message: 'Description contains disallowed markup or SQL patterns.' });
      return;
    }

    const now = new Date().toISOString();
    const id = `inv_${crypto.randomBytes(6).toString('hex')}`;
    const rounded = Number(amount.toFixed(2));
    const cur = String(currency).toUpperCase();

    billingDb.invoices.push({
      id,
      account_id: String(accountId),
      amount_due: rounded,
      amount_paid: 0,
      currency: cur,
      status: 'OPEN',
      description: String(description).slice(0, 255),
      created_at: now,
      updated_at: now,
    });

    res.status(201).json({
      id,
      accountId: String(accountId),
      amountDue: rounded,
      amountPaid: 0,
      currency: cur,
      status: 'OPEN',
      description: String(description).slice(0, 255),
    });
  });

  router.get('/invoices', (req: Request, res: Response) => {
    const accountId = req.query.accountId ? String(req.query.accountId) : undefined;
    const status = req.query.status ? String(req.query.status) : undefined;

    if (accountId && (SQLI_PATTERN.test(accountId) || !SAFE_ID_PATTERN.test(accountId))) {
      res.status(400).json({ error: 'INVALID_INPUT', message: 'Invalid accountId filter.' });
      return;
    }
    if (status && SQLI_PATTERN.test(status)) {
      res.status(400).json({ error: 'INVALID_INPUT', message: 'Invalid status filter.' });
      return;
    }

    const filtered = billingDb.invoices
      .filter((inv) => (!accountId || inv.account_id === accountId) && (!status || inv.status === status))
      .map((inv) => ({
        id: inv.id,
        accountId: inv.account_id,
        amountDue: inv.amount_due,
        amountPaid: inv.amount_paid,
        currency: inv.currency,
        status: inv.status,
        description: inv.description,
      }))
      .reverse();

    res.json({ data: filtered });
  });

  router.get('/invoices/:id', (req: Request, res: Response) => {
    const id = String(req.params.id);
    if (SQLI_PATTERN.test(id) || !SAFE_ID_PATTERN.test(id)) {
      res.status(400).json({ error: 'INVALID_INPUT', message: 'Malformed invoice identifier.' });
      return;
    }
    const inv = billingDb.invoices.find((i) => i.id === id);
    if (!inv) {
      res.status(404).json({ error: 'NOT_FOUND', message: 'Invoice not found.' });
      return;
    }
    res.json({
      id: inv.id,
      accountId: inv.account_id,
      amountDue: inv.amount_due,
      amountPaid: inv.amount_paid,
      currency: inv.currency,
      status: inv.status,
      description: inv.description,
    });
  });

  router.patch('/invoices/:id/status', requireAdmin, (req: Request, res: Response) => {
    const id = String(req.params.id);
    const { status } = req.body || {};
    const allowed = ['OPEN', 'OVERDUE', 'VOID'];
    if (!allowed.includes(status)) {
      res.status(400).json({ error: 'VALIDATION_ERROR', message: 'Invalid target invoice status.' });
      return;
    }
    const inv = billingDb.invoices.find((i) => i.id === id);
    if (!inv) {
      res.status(404).json({ error: 'NOT_FOUND', message: 'Invoice not found.' });
      return;
    }
    inv.status = status;
    inv.updated_at = new Date().toISOString();
    res.json({ id, status });
  });

  router.post('/invoices/:id/void', requireAdmin, (req: Request, res: Response) => {
    const id = String(req.params.id);
    const inv = billingDb.invoices.find((i) => i.id === id);
    if (!inv || inv.status !== 'OPEN') {
      res.status(409).json({ error: 'INVALID_STATE', message: 'Only OPEN invoices can be voided.' });
      return;
    }
    inv.status = 'VOID';
    inv.updated_at = new Date().toISOString();
    res.json({ id, status: 'VOID' });
  });

  // --- USAGE ---
  router.post('/usage', requireAdmin, (req: Request, res: Response) => {
    const { accountId, metricName, quantity, unitPrice, billingPeriod, eventId } = req.body || {};
    if (!accountId || !metricName || !eventId || !PERIOD_PATTERN.test(String(billingPeriod))) {
      res.status(400).json({ error: 'VALIDATION_ERROR', message: 'Missing or invalid usage fields or billingPeriod (YYYY-MM).' });
      return;
    }
    const qty = Number(quantity);
    const price = Number(unitPrice);
    if (!Number.isInteger(qty) || qty <= 0 || qty > 10_000_000 || !Number.isFinite(price) || price <= 0) {
      res.status(400).json({ error: 'VALIDATION_ERROR', message: 'Usage quantity must be 1..10,000,000 and unitPrice > 0.' });
      return;
    }
    if (billingDb.usage_records.some((u) => u.event_id === String(eventId))) {
      res.status(409).json({ error: 'DUPLICATE_EVENT', message: 'Usage eventId already recorded.' });
      return;
    }

    const id = `usg_${crypto.randomBytes(6).toString('hex')}`;
    billingDb.usage_records.push({
      id,
      account_id: String(accountId),
      metric_name: String(metricName),
      quantity: qty,
      unit_price: price,
      billing_period: String(billingPeriod),
      event_id: String(eventId),
      created_at: new Date().toISOString(),
    });

    const totalCost = Number((qty * price).toFixed(2));
    res.status(201).json({
      id,
      accountId: String(accountId),
      metricName: String(metricName),
      quantity: qty,
      unitPrice: price,
      billingPeriod: String(billingPeriod),
      eventId: String(eventId),
      totalCost,
    });
  });

  router.get('/usage/summary', (req: Request, res: Response) => {
    const accountId = String(req.query.accountId || '');
    const billingPeriod = String(req.query.billingPeriod || '');
    const matching = billingDb.usage_records.filter(
      (u) => u.account_id === accountId && u.billing_period === billingPeriod
    );
    const totalUnits = matching.reduce((acc, u) => acc + u.quantity, 0);
    const totalAmount = Number(matching.reduce((acc, u) => acc + u.quantity * u.unit_price, 0).toFixed(2));
    res.json({ accountId, billingPeriod, totalUnits, totalAmount });
  });

  router.post('/invoices/from-usage', requireAdmin, (req: Request, res: Response) => {
    const { accountId, billingPeriod } = req.body || {};
    const matching = billingDb.usage_records.filter(
      (u) => u.account_id === String(accountId) && u.billing_period === String(billingPeriod)
    );
    const totalAmount = Number(matching.reduce((acc, u) => acc + u.quantity * u.unit_price, 0).toFixed(2));
    if (totalAmount <= 0) {
      res.status(422).json({ error: 'NO_BILLABLE_USAGE', message: 'No billable usage found for period.' });
      return;
    }
    const now = new Date().toISOString();
    const id = `inv_${crypto.randomBytes(6).toString('hex')}`;
    const description = `Metered usage charges for ${billingPeriod}`;
    billingDb.invoices.push({
      id,
      account_id: String(accountId),
      amount_due: totalAmount,
      amount_paid: 0,
      currency: 'USD',
      status: 'OPEN',
      description,
      created_at: now,
      updated_at: now,
    });
    res.status(201).json({
      id,
      accountId: String(accountId),
      amountDue: totalAmount,
      amountPaid: 0,
      currency: 'USD',
      status: 'OPEN',
      description,
    });
  });

  // --- PAYMENTS ---
  router.post('/payments', requireAdmin, (req: Request, res: Response) => {
    const { invoiceId, amount, currency = 'USD', reference = '' } = req.body || {};
    const idempotencyKey = req.headers['idempotency-key'] ? String(req.headers['idempotency-key']) : null;

    if (SQLI_PATTERN.test(String(reference)) || SQLI_PATTERN.test(String(invoiceId))) {
      res.status(400).json({ error: 'INVALID_INPUT', message: 'Suspicious characters detected in payment payload.' });
      return;
    }
    const payAmount = Number(amount);
    if (!Number.isFinite(payAmount) || payAmount <= 0) {
      res.status(400).json({ error: 'VALIDATION_ERROR', message: 'Payment amount must be greater than zero.' });
      return;
    }

    if (idempotencyKey) {
      const existing = billingDb.payments.find((p) => p.idempotency_key === idempotencyKey);
      if (existing) {
        res.status(200).json({
          id: existing.id,
          invoiceId: existing.invoice_id,
          amount: existing.amount,
          currency: existing.currency,
          status: existing.status,
          idempotentReplay: true,
        });
        return;
      }
    }

    const inv = billingDb.invoices.find((i) => i.id === String(invoiceId));
    if (!inv) {
      res.status(404).json({ error: 'NOT_FOUND', message: 'Target invoice not found.' });
      return;
    }
    if (inv.status === 'PAID') {
      res.status(409).json({ error: 'INVOICE_ALREADY_PAID', message: 'Invoice is already fully settled.' });
      return;
    }
    if (String(currency).toUpperCase() !== inv.currency) {
      res.status(422).json({ error: 'CURRENCY_MISMATCH', message: `Expected ${inv.currency}.` });
      return;
    }
    const remaining = Number((inv.amount_due - inv.amount_paid).toFixed(2));
    if (payAmount > remaining) {
      res.status(422).json({ error: 'OVERPAYMENT_NOT_ALLOWED', message: 'Payment exceeds remaining invoice balance.' });
      return;
    }

    const paymentId = `pay_${crypto.randomBytes(6).toString('hex')}`;
    const roundedPay = Number(payAmount.toFixed(2));
    const newPaid = Number((inv.amount_paid + roundedPay).toFixed(2));
    const nextStatus = newPaid >= inv.amount_due ? 'PAID' : 'PARTIALLY_PAID';

    billingDb.payments.push({
      id: paymentId,
      invoice_id: inv.id,
      amount: roundedPay,
      currency: inv.currency,
      status: 'CAPTURED',
      idempotency_key: idempotencyKey,
      reference: String(reference),
      created_at: new Date().toISOString(),
    });
    inv.amount_paid = newPaid;
    inv.status = nextStatus;
    inv.updated_at = new Date().toISOString();

    res.status(201).json({
      id: paymentId,
      invoiceId: inv.id,
      amount: roundedPay,
      currency: inv.currency,
      status: 'CAPTURED',
      invoiceStatus: nextStatus,
      idempotentReplay: false,
    });
  });

  router.post('/payments/:id/refund', requireAdmin, (req: Request, res: Response) => {
    const id = String(req.params.id);
    const payment = billingDb.payments.find((p) => p.id === id);
    if (!payment) {
      res.status(404).json({ error: 'NOT_FOUND', message: 'Payment not found.' });
      return;
    }
    payment.status = 'REFUNDED';
    const inv = billingDb.invoices.find((i) => i.id === payment.invoice_id);
    if (inv) {
      inv.amount_paid = Math.max(0, Number((inv.amount_paid - payment.amount).toFixed(2)));
      inv.status = 'REFUNDED';
      inv.updated_at = new Date().toISOString();
    }
    res.json({ id, invoiceId: payment.invoice_id, status: 'REFUNDED' });
  });

  return router;
}
