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
const BOOTSTRAP_ADMIN_EMAIL = 'www.mabsharsound@gmail.com';

const firebaseAppletConfig = (() => {
  try {
    const raw = fs.readFileSync(path.resolve(__dirname, 'firebase-applet-config.json'), 'utf8');
    return JSON.parse(raw) as { projectId?: string; firestoreDatabaseId?: string };
  } catch {
    return {} as { projectId?: string; firestoreDatabaseId?: string };
  }
})();

const FIREBASE_PROJECT_ID = firebaseAppletConfig.projectId || process.env.FIREBASE_PROJECT_ID || '';
const FIRESTORE_DATABASE_ID = firebaseAppletConfig.firestoreDatabaseId || '(default)';

let googleCertCache: { certs: Record<string, string>; expiresAt: number } | null = null;

async function getGooglePublicCerts(): Promise<Record<string, string>> {
  const now = Date.now();
  if (googleCertCache && now < googleCertCache.expiresAt) {
    return googleCertCache.certs;
  }
  const res = await fetch('https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com');
  if (!res.ok) {
    throw new Error(`Failed to fetch Google Firebase public keys (${res.status})`);
  }
  const certs = (await res.json()) as Record<string, string>;
  const cacheControl = res.headers.get('cache-control') || '';
  const maxAgeMatch = cacheControl.match(/max-age=(\d+)/i);
  const ttlMs = maxAgeMatch ? Math.max(60, Number(maxAgeMatch[1])) * 1000 : 300_000;
  googleCertCache = { certs, expiresAt: now + ttlMs };
  return certs;
}

function decodeBase64UrlJson<T>(segment: string): T {
  const padded = segment.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (segment.length % 4)) % 4);
  return JSON.parse(Buffer.from(padded, 'base64').toString('utf8')) as T;
}

interface VerifiedFirebaseJwt {
  uid: string;
  email: string;
  emailVerified: boolean;
}

async function verifyFirebaseIdToken(idToken: string): Promise<VerifiedFirebaseJwt> {
  if (!FIREBASE_PROJECT_ID) {
    throw new Error('Firebase projectId is not configured on the server.');
  }
  const parts = idToken.split('.');
  if (parts.length !== 3) {
    throw new Error('Malformed Firebase ID token.');
  }
  const [headerB64, payloadB64, sigB64] = parts;
  const header = decodeBase64UrlJson<{ alg?: string; kid?: string }>(headerB64);
  const payload = decodeBase64UrlJson<{
    aud?: string;
    iss?: string;
    sub?: string;
    user_id?: string;
    email?: string;
    email_verified?: boolean;
    exp?: number;
    iat?: number;
    auth_time?: number;
  }>(payloadB64);

  if (header.alg !== 'RS256' || !header.kid) {
    throw new Error('Invalid Firebase token algorithm or missing key ID.');
  }

  const certs = await getGooglePublicCerts();
  const certPem = certs[header.kid];
  if (!certPem) {
    throw new Error('Firebase token signing key not recognized.');
  }

  const verifier = crypto.createVerify('RSA-SHA256');
  verifier.update(`${headerB64}.${payloadB64}`);
  verifier.end();
  const sigBuf = Buffer.from(sigB64.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (sigB64.length % 4)) % 4), 'base64');
  if (!verifier.verify(certPem, sigBuf)) {
    throw new Error('Firebase ID token cryptographic signature verification failed.');
  }

  const nowSec = Math.floor(Date.now() / 1000);
  if (typeof payload.exp !== 'number' || payload.exp <= nowSec) {
    throw new Error('Firebase ID token has expired. Please refresh your session.');
  }
  if (typeof payload.iat !== 'number' || payload.iat > nowSec + 300) {
    throw new Error('Firebase ID token issued-at timestamp is invalid.');
  }
  if (payload.aud !== FIREBASE_PROJECT_ID) {
    throw new Error('Firebase ID token audience mismatch.');
  }
  if (payload.iss !== `https://securetoken.google.com/${FIREBASE_PROJECT_ID}`) {
    throw new Error('Firebase ID token issuer mismatch.');
  }
  const uid = payload.sub || payload.user_id || '';
  if (!uid || !/^[a-zA-Z0-9_\-]+$/.test(uid)) {
    throw new Error('Firebase ID token missing valid user UID.');
  }

  return {
    uid,
    email: typeof payload.email === 'string' ? payload.email : '',
    emailVerified: payload.email_verified === true,
  };
}

async function fetchFirestoreDocWithToken(idToken: string, collectionName: string, docId: string) {
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(FIREBASE_PROJECT_ID)}/databases/${encodeURIComponent(FIRESTORE_DATABASE_ID)}/documents/${encodeURIComponent(collectionName)}/${encodeURIComponent(docId)}`;
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${idToken}` },
  });
  if (res.status === 404) return null;
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Firestore check ${collectionName}/${docId} failed (${res.status}): ${errText.slice(0, 180)}`);
  }
  return (await res.json()) as {
    name?: string;
    fields?: Record<string, { stringValue?: string; booleanValue?: boolean }>;
  };
}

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

// Server-side Super Admin verification (cryptographic Firebase JWT + Firestore role & /admins lookup)
app.post('/api/admin/verify-session', rateLimit(60, 60_000), async (req: Request, res: Response) => {
  const authHeader = req.headers.authorization || '';
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  if (!match || !match[1]) {
    return res.status(401).json({
      authorized: false,
      error: 'MISSING_AUTH_TOKEN',
      message: 'Authentication required: missing Firebase Bearer ID token.',
    });
  }

  const idToken = match[1].trim();
  try {
    const verified = await verifyFirebaseIdToken(idToken);
    if (!verified.emailVerified) {
      return res.status(403).json({
        authorized: false,
        uid: verified.uid,
        email: verified.email,
        emailVerified: false,
        error: 'EMAIL_NOT_VERIFIED',
        message: 'Email verification required before Super Admin verification.',
      });
    }

    const isBootstrapOwner = verified.email.trim().toLowerCase() === BOOTSTRAP_ADMIN_EMAIL.toLowerCase();

    const readDocWithStatus = async (collectionName: string, docId: string) => {
      try {
        const docData = await fetchFirestoreDocWithToken(idToken, collectionName, docId);
        return { docData, error: null as string | null };
      } catch (err) {
        return {
          docData: null,
          error: err instanceof Error ? err.message : `Failed reading ${collectionName}/${docId}`,
        };
      }
    };

    const [userRes, adminRes] = await Promise.all([
      readDocWithStatus('users', verified.uid),
      readDocWithStatus('admins', verified.uid),
    ]);

    if (userRes.error || adminRes.error) {
      return res.status(403).json({
        authorized: false,
        uid: verified.uid,
        email: verified.email,
        emailVerified: true,
        isBootstrapOwner,
        error: 'FIRESTORE_ADMIN_VERIFY_FAILED',
        message: [userRes.error, adminRes.error].filter(Boolean).join(' | '),
      });
    }

    const userDoc = userRes.docData;
    const adminDoc = adminRes.docData;
    const role = userDoc?.fields?.role?.stringValue || 'none';
    const status = userDoc?.fields?.status?.stringValue || 'missing';
    const hasAdminDoc = Boolean(adminDoc);
    const authorized = status === 'active' && role === 'super_admin' && hasAdminDoc;

    if (!authorized) {
      const needsInit = isBootstrapOwner && (status === 'missing' || role !== 'super_admin' || !hasAdminDoc);
      return res.status(403).json({
        authorized: false,
        uid: verified.uid,
        email: verified.email,
        emailVerified: true,
        role,
        status,
        hasAdminDoc,
        isBootstrapOwner,
        error:
          status === 'suspended'
            ? 'ACCOUNT_SUSPENDED'
            : needsInit
              ? 'ADMIN_BOOTSTRAP_REQUIRED'
              : 'NOT_SUPER_ADMIN',
        message:
          status === 'suspended'
            ? 'This account is suspended in Firestore and cannot access the Super Admin Console.'
            : needsInit
              ? `Firestore Super Admin registry is incomplete for ${verified.email} (role=${role}, status=${status}, adminDoc=${hasAdminDoc ? 'present' : 'missing'}). Run Primary Super Admin Initialization.`
              : `Access denied for ${verified.email || verified.uid}: Firestore profile (role=${role}, status=${status}, adminDoc=${hasAdminDoc ? 'present' : 'missing'}) does not hold active Super Admin authorization.`,
      });
    }

    return res.json({
      authorized: true,
      uid: verified.uid,
      email: verified.email,
      emailVerified: true,
      role,
      status,
      hasAdminDoc,
      isBootstrapOwner,
      verifiedAt: new Date().toISOString(),
    });
  } catch (err) {
    return res.status(401).json({
      authorized: false,
      error: 'INVALID_FIREBASE_TOKEN',
      message: err instanceof Error ? err.message : 'Firebase token verification failed.',
    });
  }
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
