import express, { type NextFunction, type Request, type Response } from 'express';
import type { TournamentMatchStatus } from '../src/types/models';
import {
  BackendHttpError,
  getAuthorizedDb,
  requireVerifiedBearerAuth,
  type AuthenticatedRequest,
} from './authMiddleware';
import { resolveBackendFirebaseConfig } from './firebaseAdmin';
import {
  confirmWinnerAdvancementInBackend,
  createMatchInBackend,
  deleteMatchInBackend,
  reverseWinnerAdvancementInBackend,
  updateMatchInBackend,
} from './tournamentService';

const PROD_ALLOWED_ORIGINS = [
  'https://ais-dev-b2y4lozaaaablejnncvtt3-946695847969.asia-northeast1.run.app',
  'https://ais-pre-b2y4lozaaaablejnncvtt3-946695847969.asia-northeast1.run.app',
];

const DEV_LOCAL_ORIGINS = [
  'http://localhost:3000',
  'http://127.0.0.1:3000',
];

function normalizeValidOrigin(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed || trimmed === '*') return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    if (parsed.origin === 'null') return null;
    return parsed.origin;
  } catch {
    return null;
  }
}

export function getAllowedOrigins(): Set<string> {
  const isProd = process.env.NODE_ENV === 'production';
  const base = isProd ? PROD_ALLOWED_ORIGINS : [...PROD_ALLOWED_ORIGINS, ...DEV_LOCAL_ORIGINS];
  const fromEnv = (process.env.ALLOWED_ORIGINS || '')
    .split(',')
    .map(normalizeValidOrigin)
    .filter((v): v is string => Boolean(v));
  return new Set([...base, ...fromEnv]);
}

export function createRateLimiter(
  maxRequests: number,
  windowMs: number,
  keyFn: (req: Request) => string = (req) => `${req.ip || 'unknown'}:${req.path}`,
  maxBuckets = 10_000
) {
  const buckets = new Map<string, { count: number; resetAt: number }>();

  const pruneExpired = (now: number) => {
    for (const [k, v] of buckets.entries()) {
      if (now > v.resetAt) {
        buckets.delete(k);
      }
    }
    while (buckets.size >= maxBuckets) {
      const oldestKey = buckets.keys().next().value;
      if (oldestKey === undefined) break;
      buckets.delete(oldestKey);
    }
  };

  return (req: Request, res: Response, next: NextFunction) => {
    const key = keyFn(req);
    const now = Date.now();
    const bucket = buckets.get(key);
    if (!bucket || now > bucket.resetAt) {
      if (buckets.size >= maxBuckets) {
        pruneExpired(now);
      }
      buckets.set(key, { count: 1, resetAt: now + windowMs });
      return next();
    }
    if (bucket.count >= maxRequests) {
      const retryAfterSec = Math.max(1, Math.ceil((bucket.resetAt - now) / 1000));
      res.setHeader('Retry-After', String(retryAfterSec));
      return res.status(429).json({
        error: 'RATE_LIMIT_EXCEEDED',
        message: 'Too many tournament backend requests. Please retry shortly.',
      });
    }
    bucket.count += 1;
    return next();
  };
}

function sendError(res: Response, err: unknown) {
  if (err instanceof BackendHttpError) {
    return res.status(err.statusCode).json({ error: err.code, message: err.message });
  }
  console.error('[TournamentBackendError]', err);
  return res.status(500).json({
    error: 'INTERNAL_BACKEND_ERROR',
    message: 'An unexpected tournament backend error occurred.',
  });
}

function requireJsonObjectBody(req: Request): Record<string, unknown> {
  if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
    throw new BackendHttpError(400, 'INVALID_REQUEST_BODY', 'JSON object request body is required.');
  }
  return req.body as Record<string, unknown>;
}

function parseOptionalMatchStatus(val: unknown): TournamentMatchStatus | undefined {
  if (val === undefined) return undefined;
  if (
    val === 'scheduled' ||
    val === 'live' ||
    val === 'completed' ||
    val === 'postponed' ||
    val === 'cancelled'
  ) {
    return val;
  }
  throw new BackendHttpError(400, 'INVALID_MATCH_STATUS', `Invalid match status "${String(val)}".`);
}

export function createTournamentBackendApp(options?: {
  ipRateLimitMax?: number;
  uidRateLimitMax?: number;
  rateLimitWindowMs?: number;
}) {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  app.use((req: Request, res: Response, next: NextFunction) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Referrer-Policy', 'no-referrer');

    const allowedOrigins = getAllowedOrigins();
    const origin = req.headers.origin;
    if (origin && allowedOrigins.has(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, DELETE, OPTIONS');
    }
    if (req.method === 'OPTIONS') {
      if (origin && !allowedOrigins.has(origin)) {
        res.status(403).json({ error: 'ORIGIN_NOT_ALLOWED', message: 'Origin is not permitted.' });
        return;
      }
      res.status(204).end();
      return;
    }
    next();
  });

  app.use(express.json({ limit: '256kb' }));
  app.use((err: unknown, _req: Request, res: Response, next: NextFunction) => {
    if (err instanceof SyntaxError && 'body' in (err as object)) {
      res.status(400).json({ error: 'INVALID_JSON_BODY', message: 'Malformed JSON request body.' });
      return;
    }
    next(err);
  });

  const windowMs = options?.rateLimitWindowMs ?? 60_000;
  const ipWriteRateLimit = createRateLimiter(options?.ipRateLimitMax ?? 60, windowMs);
  const uidWriteRateLimit = createRateLimiter(
    options?.uidRateLimitMax ?? 45,
    windowMs,
    (req) => `${(req as AuthenticatedRequest).caller?.uid || req.ip || 'anon'}:${req.path}`
  );
  const healthRateLimit = createRateLimiter(120, windowMs);

  app.get('/health', healthRateLimit, (_req: Request, res: Response) => {
    try {
      const cfg = resolveBackendFirebaseConfig();
      res.json({
        status: 'ok',
        projectId: cfg.projectId,
        firestoreDatabaseId: cfg.firestoreDatabaseId,
        emulatorMode: Boolean(process.env.FIRESTORE_EMULATOR_HOST),
        authEmulatorMode: Boolean(process.env.FIREBASE_AUTH_EMULATOR_HOST),
      });
    } catch (err) {
      sendError(res, err);
    }
  });

  app.post(
    '/api/tournaments/advancements/confirm',
    ipWriteRateLimit,
    requireVerifiedBearerAuth,
    uidWriteRateLimit,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const body = requireJsonObjectBody(req);
        if (typeof body.bracketSize !== 'number') {
          throw new BackendHttpError(400, 'INVALID_BRACKET_SIZE', 'bracketSize must be a number (4, 8, 16, or 32).');
        }
        if (body.sourceSlotNumber !== undefined && typeof body.sourceSlotNumber !== 'number') {
          throw new BackendHttpError(400, 'INVALID_SOURCE_SLOT', 'sourceSlotNumber must be a number.');
        }

        const result = await confirmWinnerAdvancementInBackend(getAuthorizedDb(), req.caller!, {
          eventId: typeof body.eventId === 'string' ? body.eventId : '',
          sourceMatchId: typeof body.sourceMatchId === 'string' ? body.sourceMatchId : '',
          bracketSize: body.bracketSize as 4 | 8 | 16 | 32,
          sourceSlotNumber: body.sourceSlotNumber,
          targetSlotId: typeof body.targetSlotId === 'string' ? body.targetSlotId : undefined,
          targetSlotSide:
            body.targetSlotSide === 'A' || body.targetSlotSide === 'B' ? body.targetSlotSide : undefined,
          expectedWinnerTeamName:
            typeof body.expectedWinnerTeamName === 'string' ? body.expectedWinnerTeamName : undefined,
        });
        res.status(200).json(result);
      } catch (err) {
        sendError(res, err);
      }
    }
  );

  app.post(
    '/api/tournaments/advancements/reverse',
    ipWriteRateLimit,
    requireVerifiedBearerAuth,
    uidWriteRateLimit,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const body = requireJsonObjectBody(req);
        const result = await reverseWinnerAdvancementInBackend(getAuthorizedDb(), req.caller!, {
          eventId: typeof body.eventId === 'string' ? body.eventId : '',
          sourceMatchId: typeof body.sourceMatchId === 'string' ? body.sourceMatchId : '',
          reason: typeof body.reason === 'string' ? body.reason : undefined,
        });
        res.status(200).json(result);
      } catch (err) {
        sendError(res, err);
      }
    }
  );

  app.post(
    '/api/tournaments/matches',
    ipWriteRateLimit,
    requireVerifiedBearerAuth,
    uidWriteRateLimit,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const body = requireJsonObjectBody(req);
        if (typeof body.matchNumber !== 'number') {
          throw new BackendHttpError(400, 'INVALID_MATCH_INPUT', 'matchNumber must be a number.');
        }

        const created = await createMatchInBackend(getAuthorizedDb(), req.caller!, {
          eventId: typeof body.eventId === 'string' ? body.eventId : '',
          roundName: typeof body.roundName === 'string' ? body.roundName : '',
          matchNumber: body.matchNumber,
          teamAId: typeof body.teamAId === 'string' ? body.teamAId : undefined,
          teamAName: typeof body.teamAName === 'string' ? body.teamAName : '',
          teamBId: typeof body.teamBId === 'string' ? body.teamBId : undefined,
          teamBName: typeof body.teamBName === 'string' ? body.teamBName : '',
          matchDate: typeof body.matchDate === 'string' ? body.matchDate : '',
          matchTime: typeof body.matchTime === 'string' ? body.matchTime : '',
          venue: typeof body.venue === 'string' ? body.venue : '',
          status: parseOptionalMatchStatus(body.status),
          scoreSummary: typeof body.scoreSummary === 'string' ? body.scoreSummary : undefined,
          notes: typeof body.notes === 'string' ? body.notes : undefined,
          bracketSlotId: typeof body.bracketSlotId === 'string' ? body.bracketSlotId : undefined,
        });
        res.status(201).json(created);
      } catch (err) {
        sendError(res, err);
      }
    }
  );

  app.patch(
    '/api/tournaments/matches/:matchId',
    ipWriteRateLimit,
    requireVerifiedBearerAuth,
    uidWriteRateLimit,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const body = requireJsonObjectBody(req);
        const matchId = String(req.params.matchId || '');
        if (body.matchNumber !== undefined && typeof body.matchNumber !== 'number') {
          throw new BackendHttpError(400, 'INVALID_MATCH_INPUT', 'matchNumber must be a number.');
        }

        const updated = await updateMatchInBackend(
          getAuthorizedDb(),
          req.caller!,
          typeof body.eventId === 'string' ? body.eventId : '',
          matchId,
          {
            roundName: typeof body.roundName === 'string' ? body.roundName : undefined,
            matchNumber: body.matchNumber,
            teamAId: typeof body.teamAId === 'string' ? body.teamAId : undefined,
            teamAName: typeof body.teamAName === 'string' ? body.teamAName : undefined,
            teamBId: typeof body.teamBId === 'string' ? body.teamBId : undefined,
            teamBName: typeof body.teamBName === 'string' ? body.teamBName : undefined,
            matchDate: typeof body.matchDate === 'string' ? body.matchDate : undefined,
            matchTime: typeof body.matchTime === 'string' ? body.matchTime : undefined,
            venue: typeof body.venue === 'string' ? body.venue : undefined,
            status: parseOptionalMatchStatus(body.status),
            scoreSummary: typeof body.scoreSummary === 'string' ? body.scoreSummary : undefined,
            notes: typeof body.notes === 'string' ? body.notes : undefined,
          }
        );
        res.status(200).json(updated);
      } catch (err) {
        sendError(res, err);
      }
    }
  );

  app.delete(
    '/api/tournaments/matches/:matchId',
    ipWriteRateLimit,
    requireVerifiedBearerAuth,
    uidWriteRateLimit,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const eventId =
          typeof req.query.eventId === 'string'
            ? req.query.eventId
            : req.body && typeof req.body === 'object' && typeof (req.body as Record<string, unknown>).eventId === 'string'
              ? String((req.body as Record<string, unknown>).eventId)
              : '';
        const result = await deleteMatchInBackend(
          getAuthorizedDb(),
          req.caller!,
          eventId,
          String(req.params.matchId || '')
        );
        res.status(200).json(result);
      } catch (err) {
        sendError(res, err);
      }
    }
  );

  return app;
}
