import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import express from 'express';
import type { NextFunction, Request, Response } from 'express';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PORT = 3000;

// In-memory cryptographic fallback when TICKET_SIGNING_SECRET is not provided in environment
const TICKET_SIGNING_SECRET =
  process.env.TICKET_SIGNING_SECRET && process.env.TICKET_SIGNING_SECRET.length >= 16
    ? process.env.TICKET_SIGNING_SECRET
    : crypto.randomBytes(32).toString('hex');

const app = express();
app.set('trust proxy', 1);

// Simple sliding-window rate limiter per IP for sensitive endpoints
const rateBuckets = new Map<string, { count: number; resetAt: number }>();
function rateLimit(maxRequests: number, windowMs: number) {
  return (req: Request, res: Response, next: NextFunction) => {
    const key = `${req.ip || 'unknown'}:${req.path}`;
    const now = Date.now();
    const bucket = rateBuckets.get(key);
    if (!bucket || now > bucket.resetAt) {
      rateBuckets.set(key, { count: 1, resetAt: now + windowMs });
      return next();
    }
    if (bucket.count >= maxRequests) {
      return res.status(429).json({ error: 'RATE_LIMIT_EXCEEDED', message: 'Too many requests. Please wait a moment.' });
    }
    bucket.count += 1;
    return next();
  };
}

// Raw body capture for Stripe webhook signature verification
app.post('/api/payments/webhook', express.raw({ type: 'application/json' }), (req: Request, res: Response) => {
  const sigHeader = req.headers['stripe-signature'];
  const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!webhookSecret) {
    return res.status(503).json({ received: false, error: 'WEBHOOK_SECRET_NOT_CONFIGURED' });
  }
  if (typeof sigHeader !== 'string' || !Buffer.isBuffer(req.body)) {
    return res.status(400).json({ received: false, error: 'INVALID_WEBHOOK_PAYLOAD' });
  }

  const parts = Object.fromEntries(
    sigHeader.split(',').map((part) => {
      const [k, v] = part.split('=');
      return [k, v];
    })
  );
  if (!parts.t || !parts.v1) {
    return res.status(400).json({ received: false, error: 'MALFORMED_SIGNATURE' });
  }

  const signedPayload = `${parts.t}.${req.body.toString('utf8')}`;
  const expectedSig = crypto.createHmac('sha256', webhookSecret).update(signedPayload).digest('hex');
  const sigBuf = Buffer.from(parts.v1, 'utf8');
  const expBuf = Buffer.from(expectedSig, 'utf8');
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return res.status(400).json({ received: false, error: 'SIGNATURE_MISMATCH' });
  }

  return res.json({ received: true, verified: true });
});

app.use(express.json({ limit: '1mb' }));

// Country legal payment provider matrix
const COUNTRY_PROVIDERS: Record<string, { name: string; providers: string[]; taxRatePct: number; currency: string }> = {
  US: { name: 'United States', providers: ['stripe', 'paypal', 'apple_pay', 'google_pay'], taxRatePct: 8.25, currency: 'USD' },
  GB: { name: 'United Kingdom', providers: ['stripe', 'paypal', 'apple_pay', 'google_pay'], taxRatePct: 20, currency: 'GBP' },
  AE: { name: 'United Arab Emirates', providers: ['stripe', 'apple_pay', 'google_pay', 'local'], taxRatePct: 5, currency: 'AED' },
  PK: { name: 'Pakistan', providers: ['local', 'stripe'], taxRatePct: 16, currency: 'PKR' },
  IN: { name: 'India', providers: ['stripe', 'google_pay', 'local'], taxRatePct: 18, currency: 'INR' },
  SA: { name: 'Saudi Arabia', providers: ['stripe', 'apple_pay', 'local'], taxRatePct: 15, currency: 'SAR' },
  DE: { name: 'Germany', providers: ['stripe', 'paypal', 'apple_pay', 'google_pay'], taxRatePct: 19, currency: 'EUR' },
  FR: { name: 'France', providers: ['stripe', 'paypal', 'apple_pay', 'google_pay'], taxRatePct: 20, currency: 'EUR' },
  ES: { name: 'Spain', providers: ['stripe', 'paypal', 'apple_pay', 'google_pay'], taxRatePct: 21, currency: 'EUR' },
  CA: { name: 'Canada', providers: ['stripe', 'paypal', 'apple_pay', 'google_pay'], taxRatePct: 13, currency: 'CAD' },
  AU: { name: 'Australia', providers: ['stripe', 'paypal', 'apple_pay', 'google_pay'], taxRatePct: 10, currency: 'AUD' },
  BR: { name: 'Brazil', providers: ['stripe', 'paypal', 'local'], taxRatePct: 12, currency: 'BRL' },
  CN: { name: 'China', providers: ['local'], taxRatePct: 6, currency: 'CNY' },
  JP: { name: 'Japan', providers: ['stripe', 'paypal', 'apple_pay', 'google_pay'], taxRatePct: 10, currency: 'JPY' },
  PT: { name: 'Portugal', providers: ['stripe', 'paypal', 'apple_pay', 'google_pay'], taxRatePct: 23, currency: 'EUR' },
};

app.get('/api/health', (_req: Request, res: Response) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

app.get('/api/payments/providers', (req: Request, res: Response) => {
  const countryCode = typeof req.query.country === 'string' ? req.query.country.toUpperCase() : 'US';
  const entry = COUNTRY_PROVIDERS[countryCode] || COUNTRY_PROVIDERS.US;
  const stripeConfigured = Boolean(process.env.STRIPE_SECRET_KEY && process.env.STRIPE_SECRET_KEY.startsWith('sk_'));
  const paypalConfigured = Boolean(process.env.PAYPAL_CLIENT_ID && process.env.PAYPAL_CLIENT_SECRET);

  const providers = entry.providers.map((id) => ({
    id,
    configured:
      id === 'stripe' || id === 'apple_pay' || id === 'google_pay'
        ? stripeConfigured
        : id === 'paypal'
          ? paypalConfigured
          : false,
    supportedInCountry: true,
  }));

  res.json({
    country: countryCode,
    countryName: entry.name,
    taxRatePct: entry.taxRatePct,
    defaultCurrency: entry.currency,
    stripeConfigured,
    paypalConfigured,
    testModeAvailable: true,
    providers,
  });
});

// Development TEST MODE payment authorization (no external payment API keys required)
app.post('/api/payments/test-mode/authorize', rateLimit(60, 60_000), (req: Request, res: Response) => {
  const body = req.body as Record<string, unknown>;
  const amount = typeof body.totalAmount === 'number' && Number.isFinite(body.totalAmount) && body.totalAmount >= 0 ? body.totalAmount : -1;
  const currency = typeof body.currency === 'string' ? body.currency.toUpperCase().slice(0, 6) : 'USD';
  const eventId = typeof body.eventId === 'string' ? body.eventId.trim() : '';

  if (amount < 0 || !eventId) {
    return res.status(400).json({ verified: false, error: 'INVALID_TEST_PAYMENT_REQUEST' });
  }

  const transactionRef = `TEST-TXN-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
  return res.json({
    verified: true,
    testMode: true,
    provider: 'test_mode',
    transactionRef,
    amount,
    currency,
    authorizedAt: new Date().toISOString(),
  });
});

// Accurate server-side financial & commission calculation
app.post('/api/commissions/calculate', rateLimit(60, 60_000), (req: Request, res: Response) => {
  const body = req.body as Record<string, unknown>;
  const unitPrice = typeof body.unitPrice === 'number' && Number.isFinite(body.unitPrice) && body.unitPrice >= 0 ? body.unitPrice : 0;
  const quantity = typeof body.quantity === 'number' && Number.isInteger(body.quantity) && body.quantity >= 1 && body.quantity <= 50 ? body.quantity : 1;
  const discountPct = typeof body.discountPct === 'number' && Number.isFinite(body.discountPct) && body.discountPct >= 0 && body.discountPct <= 100 ? body.discountPct : 0;
  const taxRatePct = typeof body.taxRatePct === 'number' && Number.isFinite(body.taxRatePct) && body.taxRatePct >= 0 && body.taxRatePct <= 50 ? body.taxRatePct : 0;
  const platformPct = typeof body.platformPct === 'number' && Number.isFinite(body.platformPct) && body.platformPct >= 0 && body.platformPct <= 50 ? body.platformPct : 5;
  const fixedTicketFee = typeof body.fixedTicketFee === 'number' && Number.isFinite(body.fixedTicketFee) && body.fixedTicketFee >= 0 && body.fixedTicketFee <= 100 ? body.fixedTicketFee : 0;
  const sellerCommissionPct = typeof body.sellerCommissionPct === 'number' && Number.isFinite(body.sellerCommissionPct) && body.sellerCommissionPct >= 0 && body.sellerCommissionPct <= 50 ? body.sellerCommissionPct : 0;

  const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

  const subtotal = round2(unitPrice * quantity);
  const discountAmount = round2(subtotal * (discountPct / 100));
  const discountedSubtotal = round2(Math.max(0, subtotal - discountAmount));
  const taxAmount = round2(discountedSubtotal * (taxRatePct / 100));
  const totalAmount = round2(discountedSubtotal + taxAmount);

  const platformFee = discountedSubtotal === 0 ? 0 : round2(discountedSubtotal * (platformPct / 100) + fixedTicketFee * quantity);
  const sellerCommission = discountedSubtotal === 0 ? 0 : round2(discountedSubtotal * (sellerCommissionPct / 100));
  const organizerNet = round2(Math.max(0, discountedSubtotal - platformFee - sellerCommission));

  res.json({
    subtotal,
    discountAmount,
    discountedSubtotal,
    taxAmount,
    totalAmount,
    platformFee,
    sellerCommission,
    organizerNet,
  });
});

// Cryptographic HMAC-SHA256 Ticket QR Signing
app.post('/api/tickets/sign-qr', rateLimit(40, 60_000), (req: Request, res: Response) => {
  const body = req.body as Record<string, unknown>;
  const ticketId = typeof body.ticketId === 'string' ? body.ticketId.trim() : '';
  const ticketNumber = typeof body.ticketNumber === 'string' ? body.ticketNumber.trim() : '';
  const eventId = typeof body.eventId === 'string' ? body.eventId.trim() : '';
  const userId = typeof body.userId === 'string' ? body.userId.trim() : '';
  const issuedAt = typeof body.issuedAt === 'string' ? body.issuedAt.trim() : new Date().toISOString();

  if (!ticketId || !ticketNumber || !eventId || !userId) {
    return res.status(400).json({ error: 'MISSING_TICKET_FIELDS' });
  }

  const canonical = `${ticketId}|${ticketNumber}|${eventId}|${userId}|${issuedAt}`;
  const signature = crypto.createHmac('sha256', TICKET_SIGNING_SECRET).update(canonical).digest('hex');
  const qrPayload = JSON.stringify({
    v: 1,
    tid: ticketId,
    num: ticketNumber,
    eid: eventId,
    uid: userId,
    ts: issuedAt,
    sig: signature,
  });

  return res.json({ qrPayload, signature });
});

app.post('/api/tickets/verify-qr', rateLimit(120, 60_000), (req: Request, res: Response) => {
  const body = req.body as Record<string, unknown>;
  const rawPayload = typeof body.qrPayload === 'string' ? body.qrPayload : '';
  if (!rawPayload) {
    return res.status(400).json({ validSignature: false, error: 'EMPTY_PAYLOAD' });
  }
  try {
    const parsed = JSON.parse(rawPayload) as Record<string, unknown>;
    const tid = typeof parsed.tid === 'string' ? parsed.tid : '';
    const num = typeof parsed.num === 'string' ? parsed.num : '';
    const eid = typeof parsed.eid === 'string' ? parsed.eid : '';
    const uid = typeof parsed.uid === 'string' ? parsed.uid : '';
    const ts = typeof parsed.ts === 'string' ? parsed.ts : '';
    const sig = typeof parsed.sig === 'string' ? parsed.sig : '';

    if (!tid || !num || !eid || !uid || !ts || !sig) {
      return res.status(400).json({ validSignature: false, error: 'INCOMPLETE_QR_FIELDS' });
    }

    const canonical = `${tid}|${num}|${eid}|${uid}|${ts}`;
    const expected = crypto.createHmac('sha256', TICKET_SIGNING_SECRET).update(canonical).digest('hex');
    const a = Buffer.from(sig, 'utf8');
    const b = Buffer.from(expected, 'utf8');
    const validSignature = a.length === b.length && crypto.timingSafeEqual(a, b);
    return res.json({ validSignature, ticketId: tid, ticketNumber: num, eventId: eid, userId: uid });
  } catch {
    return res.status(400).json({ validSignature: false, error: 'MALFORMED_QR_JSON' });
  }
});

// Real Stripe Checkout Session creation (never accepts raw card details)
app.post('/api/payments/stripe/create-session', rateLimit(20, 60_000), async (req: Request, res: Response) => {
  const secretKey = process.env.STRIPE_SECRET_KEY;
  if (!secretKey || !secretKey.startsWith('sk_')) {
    return res.status(503).json({
      error: 'STRIPE_NOT_CONFIGURED',
      message: 'Live Stripe payments require STRIPE_SECRET_KEY to be set in server secrets.',
    });
  }

  const body = req.body as Record<string, unknown>;
  const eventTitle = typeof body.eventTitle === 'string' ? body.eventTitle.slice(0, 140) : 'Event Ticket';
  const currency = typeof body.currency === 'string' ? body.currency.toLowerCase().slice(0, 3) : 'usd';
  const totalAmount = typeof body.totalAmount === 'number' && Number.isFinite(body.totalAmount) && body.totalAmount > 0 ? body.totalAmount : 0;
  const bookingDraftId = typeof body.bookingDraftId === 'string' ? body.bookingDraftId : '';

  if (!totalAmount || !bookingDraftId) {
    return res.status(400).json({ error: 'INVALID_PAYMENT_REQUEST' });
  }

  const appUrl = process.env.APP_URL || `http://localhost:${PORT}`;
  const unitAmountZeroDecimal = ['jpy', 'krw'].includes(currency) ? Math.round(totalAmount) : Math.round(totalAmount * 100);

  const params = new URLSearchParams();
  params.append('mode', 'payment');
  params.append('success_url', `${appUrl}?stripe_session_id={CHECKOUT_SESSION_ID}&draft=${encodeURIComponent(bookingDraftId)}`);
  params.append('cancel_url', `${appUrl}?payment_cancelled=1`);
  params.append('line_items[0][price_data][currency]', currency);
  params.append('line_items[0][price_data][unit_amount]', String(unitAmountZeroDecimal));
  params.append('line_items[0][price_data][product_data][name]', eventTitle);
  params.append('line_items[0][quantity]', '1');
  params.append('metadata[bookingDraftId]', bookingDraftId);

  try {
    const stripeRes = await fetch('https://api.stripe.com/v1/checkout/sessions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${secretKey}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: params.toString(),
    });
    const data = (await stripeRes.json()) as Record<string, unknown>;
    if (!stripeRes.ok) {
      return res.status(stripeRes.status).json({ error: 'STRIPE_API_ERROR', details: data });
    }
    return res.json({ sessionId: data.id, checkoutUrl: data.url });
  } catch (err) {
    return res.status(502).json({ error: 'STRIPE_CONNECTION_FAILED', message: err instanceof Error ? err.message : 'Network error' });
  }
});

app.get('/api/payments/stripe/verify', rateLimit(30, 60_000), async (req: Request, res: Response) => {
  const secretKey = process.env.STRIPE_SECRET_KEY;
  const sessionId = typeof req.query.session_id === 'string' ? req.query.session_id.trim() : '';
  if (!secretKey || !secretKey.startsWith('sk_')) {
    return res.status(503).json({ verified: false, error: 'STRIPE_NOT_CONFIGURED' });
  }
  if (!/^cs_[a-zA-Z0-9_]+$/.test(sessionId)) {
    return res.status(400).json({ verified: false, error: 'INVALID_SESSION_ID' });
  }

  try {
    const stripeRes = await fetch(`https://api.stripe.com/v1/checkout/sessions/${encodeURIComponent(sessionId)}`, {
      headers: { Authorization: `Bearer ${secretKey}` },
    });
    const session = (await stripeRes.json()) as Record<string, unknown>;
    if (!stripeRes.ok) {
      return res.status(stripeRes.status).json({ verified: false, error: 'STRIPE_VERIFY_FAILED' });
    }
    const paid = session.payment_status === 'paid';
    return res.json({
      verified: paid,
      paymentStatus: session.payment_status,
      amountTotal: session.amount_total,
      currency: session.currency,
      metadata: session.metadata,
    });
  } catch (err) {
    return res.status(502).json({ verified: false, error: err instanceof Error ? err.message : 'Verification error' });
  }
});

// Real PayPal Orders v2 integration
app.post('/api/payments/paypal/create-order', rateLimit(20, 60_000), async (req: Request, res: Response) => {
  const clientId = process.env.PAYPAL_CLIENT_ID;
  const clientSecret = process.env.PAYPAL_CLIENT_SECRET;
  if (!clientId || !clientSecret) {
    return res.status(503).json({
      error: 'PAYPAL_NOT_CONFIGURED',
      message: 'Live PayPal payments require PAYPAL_CLIENT_ID and PAYPAL_CLIENT_SECRET in server secrets.',
    });
  }

  const body = req.body as Record<string, unknown>;
  const amount = typeof body.totalAmount === 'number' && Number.isFinite(body.totalAmount) && body.totalAmount > 0 ? body.totalAmount.toFixed(2) : null;
  const currency = typeof body.currency === 'string' ? body.currency.toUpperCase().slice(0, 3) : 'USD';
  if (!amount) {
    return res.status(400).json({ error: 'INVALID_PAYPAL_AMOUNT' });
  }

  const baseUrl = process.env.PAYPAL_MODE === 'live' ? 'https://api-m.paypal.com' : 'https://api-m.sandbox.paypal.com';
  try {
    const authRes = await fetch(`${baseUrl}/v1/oauth2/token`, {
      method: 'POST',
      headers: {
        Authorization: `Basic ${Buffer.from(`${clientId}:${clientSecret}`).toString('base64')}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: 'grant_type=client_credentials',
    });
    const authData = (await authRes.json()) as { access_token?: string };
    if (!authRes.ok || !authData.access_token) {
      return res.status(502).json({ error: 'PAYPAL_AUTH_FAILED' });
    }

    const orderRes = await fetch(`${baseUrl}/v2/checkout/orders`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${authData.access_token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        intent: 'CAPTURE',
        purchase_units: [{ amount: { currency_code: currency, value: amount } }],
      }),
    });
    const orderData = (await orderRes.json()) as Record<string, unknown>;
    return res.status(orderRes.ok ? 200 : orderRes.status).json(orderData);
  } catch (err) {
    return res.status(502).json({ error: 'PAYPAL_ERROR', message: err instanceof Error ? err.message : 'Network error' });
  }
});

async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output not found.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Global Ticket Pro server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
