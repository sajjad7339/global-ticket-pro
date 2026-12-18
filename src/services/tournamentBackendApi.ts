import type {
  ConfirmWinnerAdvancementInput,
  ConfirmWinnerAdvancementResponse,
  ReverseWinnerAdvancementInput,
  ReverseWinnerAdvancementResponse,
  TournamentMatch,
  TournamentMatchStatus,
} from '../types/models';

export class TournamentBackendError extends Error {
  statusCode: number;
  code: string;

  constructor(statusCode: number, code: string, message: string) {
    super(message);
    this.name = 'TournamentBackendError';
    this.statusCode = statusCode;
    this.code = code;
  }
}

export interface BackendTransportDeps {
  baseUrl?: string;
  getIdToken?: () => Promise<string>;
  fetchImpl?: typeof fetch;
}

function isLocalHostname(hostname: string): boolean {
  return hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '::1';
}

export function resolveTournamentBackendBaseUrl(
  configuredUrl?: string,
  runtimeOrigin?: string
): string {
  const fromArg = typeof configuredUrl === 'string' ? configuredUrl.trim() : '';
  const fromViteEnv =
    typeof import.meta !== 'undefined' &&
    typeof (import.meta as { env?: Record<string, unknown> }).env?.VITE_TOURNAMENT_BACKEND_URL ===
      'string'
      ? String(
          (import.meta as { env?: Record<string, unknown> }).env!.VITE_TOURNAMENT_BACKEND_URL
        ).trim()
      : '';

  const candidate = fromArg || fromViteEnv;
  if (candidate) {
    let parsed: URL;
    try {
      parsed = new URL(candidate);
    } catch {
      throw new TournamentBackendError(
        500,
        'INVALID_BACKEND_URL',
        'Configured VITE_TOURNAMENT_BACKEND_URL is not a valid URL.'
      );
    }
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      throw new TournamentBackendError(
        500,
        'INVALID_BACKEND_URL',
        'VITE_TOURNAMENT_BACKEND_URL must use http:// or https://.'
      );
    }
    return parsed.origin + parsed.pathname.replace(/\/+$/, '');
  }

  const originStr =
    runtimeOrigin ??
    (typeof window !== 'undefined' && window.location ? window.location.origin : '');
  if (originStr) {
    try {
      const originUrl = new URL(originStr);
      if (isLocalHostname(originUrl.hostname)) {
        return 'http://127.0.0.1:8081';
      }
    } catch {
      // Fall through to missing config error
    }
  }

  throw new TournamentBackendError(
    503,
    'TOURNAMENT_BACKEND_NOT_CONFIGURED',
    'Tournament backend URL is not configured (VITE_TOURNAMENT_BACKEND_URL). Direct client Firestore writes to tournament_matches are disabled for security.'
  );
}

export function formatTournamentBackendError(err: unknown, fallback = 'Tournament operation failed.'): string {
  if (err instanceof TournamentBackendError) {
    switch (err.code) {
      case 'MISSING_AUTH_TOKEN':
      case 'INVALID_FIREBASE_TOKEN':
      case 'TOKEN_REVOKED_OR_DISABLED':
        return 'Your session is missing, expired, or revoked. Please sign in again and retry.';
      case 'EMAIL_NOT_VERIFIED':
        return 'A verified email address is required before modifying matches or advancing winners.';
      case 'ACCOUNT_SUSPENDED':
        return 'Your account is suspended and cannot perform tournament administration actions.';
      case 'FORBIDDEN_TOURNAMENT_ACTOR':
        return 'Only the approved event Organizer or an active Super Admin can perform this tournament action.';
      case 'SOURCE_MATCH_LOCKED':
        return 'This match has a confirmed winner advancement. Reverse the advancement first before editing or deleting the match.';
      case 'WINNER_MISMATCH':
        return err.message;
      case 'DUPLICATE_ADVANCEMENT':
        return err.message;
      case 'SLOT_ALREADY_CLAIMED':
        return err.message;
      case 'TEAM_ALREADY_ADVANCED_IN_ROUND':
        return err.message;
      case 'DOWNSTREAM_ADVANCEMENT_EXISTS':
      case 'DOWNSTREAM_FIXTURE_LOCKED':
      case 'DOWNSTREAM_MATCH_EXISTS':
        return err.message;
      case 'KNOCKOUT_IDENTITY_IMMUTABLE':
        return err.message;
      case 'SLOT_CLAIM_MISMATCH':
      case 'INVALID_SOURCE_SLOT':
      case 'BRACKET_SIZE_LOCKED':
        return err.message;
      case 'RATE_LIMIT_EXCEEDED':
        return 'Too many tournament requests sent in a short window. Please wait a few seconds and try again.';
      case 'ORIGIN_NOT_ALLOWED':
        return 'This origin is not authorized by the Tournament Backend CORS allowlist.';
      default:
        return err.message || fallback;
    }
  }
  if (err instanceof Error && err.message.trim()) {
    return err.message;
  }
  return fallback;
}

async function defaultGetVerifiedIdToken(): Promise<string> {
  const { auth } = await import('../lib/firebase');
  const user = auth.currentUser;
  if (!user) {
    throw new TournamentBackendError(
      401,
      'MISSING_AUTH_TOKEN',
      'Authentication required: please sign in before managing matches or bracket advancements.'
    );
  }
  if (user.emailVerified !== true) {
    throw new TournamentBackendError(
      403,
      'EMAIL_NOT_VERIFIED',
      'Email verification is required for tournament administration operations.'
    );
  }
  return user.getIdToken();
}

async function backendRequest<T>(
  method: 'POST' | 'PATCH' | 'DELETE',
  path: string,
  body?: unknown,
  deps?: BackendTransportDeps
): Promise<T> {
  const baseUrl = resolveTournamentBackendBaseUrl(deps?.baseUrl);
  const getIdToken = deps?.getIdToken ?? defaultGetVerifiedIdToken;
  const fetchImpl = deps?.fetchImpl ?? fetch;

  const idToken = await getIdToken();
  const headers: Record<string, string> = {
    Authorization: `Bearer ${idToken}`,
  };
  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }

  let response: Response;
  try {
    response = await fetchImpl(`${baseUrl}${path}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new TournamentBackendError(
      503,
      'TOURNAMENT_BACKEND_UNREACHABLE',
      `Unable to reach the Tournament Backend at ${baseUrl}. Ensure the backend service is running.`
    );
  }

  let parsed: Record<string, unknown> = {};
  try {
    const rawText = await response.text();
    parsed = rawText ? (JSON.parse(rawText) as Record<string, unknown>) : {};
  } catch {
    parsed = {};
  }

  if (!response.ok) {
    const errCode = typeof parsed.error === 'string' ? parsed.error : `HTTP_${response.status}`;
    const errMessage =
      typeof parsed.message === 'string' && parsed.message.trim()
        ? parsed.message
        : `Tournament backend request failed (${response.status}).`;
    throw new TournamentBackendError(response.status, errCode, errMessage);
  }

  return parsed as T;
}

export interface CreateTournamentMatchBackendInput {
  eventId: string;
  roundName: string;
  matchNumber: number;
  teamAId?: string;
  teamAName: string;
  teamBId?: string;
  teamBName: string;
  matchDate: string;
  matchTime: string;
  venue: string;
  status?: TournamentMatchStatus;
  scoreSummary?: string;
  notes?: string;
  bracketSlotId?: string;
}

export type UpdateTournamentMatchBackendInput = Partial<{
  roundName: string;
  matchNumber: number;
  teamAId: string;
  teamAName: string;
  teamBId: string;
  teamBName: string;
  matchDate: string;
  matchTime: string;
  venue: string;
  status: TournamentMatchStatus;
  scoreSummary: string;
  notes: string;
}>;

export async function createTournamentMatchViaBackend(
  input: CreateTournamentMatchBackendInput,
  deps?: BackendTransportDeps
): Promise<TournamentMatch> {
  return backendRequest<TournamentMatch>('POST', '/api/tournaments/matches', input, deps);
}

export async function updateTournamentMatchViaBackend(
  eventId: string,
  matchId: string,
  updates: UpdateTournamentMatchBackendInput,
  deps?: BackendTransportDeps
): Promise<TournamentMatch> {
  return backendRequest<TournamentMatch>(
    'PATCH',
    `/api/tournaments/matches/${encodeURIComponent(matchId)}`,
    { eventId, ...updates },
    deps
  );
}

export async function deleteTournamentMatchViaBackend(
  eventId: string,
  matchId: string,
  deps?: BackendTransportDeps
): Promise<{ deleted: boolean; matchId: string }> {
  return backendRequest<{ deleted: boolean; matchId: string }>(
    'DELETE',
    `/api/tournaments/matches/${encodeURIComponent(matchId)}?eventId=${encodeURIComponent(eventId)}`,
    undefined,
    deps
  );
}

export async function confirmWinnerAdvancementViaBackend(
  input: ConfirmWinnerAdvancementInput,
  deps?: BackendTransportDeps
): Promise<ConfirmWinnerAdvancementResponse> {
  return backendRequest<ConfirmWinnerAdvancementResponse>(
    'POST',
    '/api/tournaments/advancements/confirm',
    input,
    deps
  );
}

export async function reverseWinnerAdvancementViaBackend(
  input: ReverseWinnerAdvancementInput,
  deps?: BackendTransportDeps
): Promise<ReverseWinnerAdvancementResponse> {
  return backendRequest<ReverseWinnerAdvancementResponse>(
    'POST',
    '/api/tournaments/advancements/reverse',
    input,
    deps
  );
}
