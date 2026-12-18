import type { NextFunction, Request, Response } from 'express';
import type { Firestore, Transaction } from 'firebase-admin/firestore';
import { getAdminAuth, getAdminFirestore } from './firebaseAdmin';

export const BOOTSTRAP_ADMIN_EMAIL = 'www.mabsharsound@gmail.com';
const MUTABLE_EVENT_STATUSES = new Set(['draft', 'published', 'paused']);

export class BackendHttpError extends Error {
  statusCode: number;
  code: string;

  constructor(statusCode: number, code: string, message: string) {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
  }
}

export interface VerifiedCaller {
  uid: string;
  email: string;
  emailVerified: boolean;
}

export interface AuthorizedTournamentActor extends VerifiedCaller {
  isSuperAdmin: boolean;
  isApprovedOrganizer: boolean;
  eventData: Record<string, unknown>;
}

export interface AuthenticatedRequest extends Request {
  caller?: VerifiedCaller;
}

export function isTournamentEventRecord(ev: Record<string, unknown>): boolean {
  const eventFormat = typeof ev.eventFormat === 'string' ? ev.eventFormat : 'standard';
  if (eventFormat === 'tournament') return true;
  if (!('eventFormat' in ev) || ev.eventFormat === undefined || ev.eventFormat === null || ev.eventFormat === '') {
    return ev.categoryGroup === 'SPORTS' || ev.categoryGroup === 'GAMING';
  }
  return false;
}

export async function requireVerifiedBearerAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  const authHeader = req.headers.authorization || '';
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  if (!match || !match[1]) {
    res.status(401).json({
      error: 'MISSING_AUTH_TOKEN',
      message: 'Authentication required: missing Firebase Bearer ID token.',
    });
    return;
  }

  const idToken = match[1].trim();
  const checkRevoked = process.env.FIREBASE_CHECK_REVOKED !== 'false';
  try {
    const decoded = await getAdminAuth().verifyIdToken(idToken, checkRevoked);
    if (decoded.email_verified !== true) {
      res.status(403).json({
        error: 'EMAIL_NOT_VERIFIED',
        message: 'Verified email is required for tournament administration operations.',
      });
      return;
    }

    req.caller = {
      uid: decoded.uid,
      email: typeof decoded.email === 'string' ? decoded.email : '',
      emailVerified: true,
    };
    next();
  } catch (err) {
    const errCode = (err as { code?: string } | null)?.code;
    if (errCode === 'auth/id-token-revoked' || errCode === 'auth/user-disabled') {
      res.status(401).json({
        error: 'TOKEN_REVOKED_OR_DISABLED',
        message: 'Session has been revoked or disabled. Please sign in again.',
      });
      return;
    }
    res.status(401).json({
      error: 'INVALID_FIREBASE_TOKEN',
      message: 'Firebase ID token verification failed.',
    });
  }
}

export async function authorizeEventTournamentActorInTx(
  tx: Transaction,
  adminDb: Firestore,
  caller: VerifiedCaller,
  eventId: string
): Promise<AuthorizedTournamentActor> {
  if (!caller.emailVerified) {
    throw new BackendHttpError(403, 'EMAIL_NOT_VERIFIED', 'Verified email required.');
  }

  const [eventSnap, userSnap, adminSnap, organizerSnap] = await Promise.all([
    tx.get(adminDb.collection('events').doc(eventId)),
    tx.get(adminDb.collection('users').doc(caller.uid)),
    tx.get(adminDb.collection('admins').doc(caller.uid)),
    tx.get(adminDb.collection('organizers').doc(caller.uid)),
  ]);

  if (!eventSnap.exists) {
    throw new BackendHttpError(404, 'EVENT_NOT_FOUND', `Tournament event "${eventId}" was not found.`);
  }

  const eventData = (eventSnap.data() || {}) as Record<string, unknown>;
  if (!isTournamentEventRecord(eventData)) {
    throw new BackendHttpError(
      400,
      'NOT_A_TOURNAMENT_EVENT',
      'Matches and bracket advancements are only allowed on tournament events.'
    );
  }

  const eventStatus = typeof eventData.status === 'string' ? eventData.status : '';
  if (!MUTABLE_EVENT_STATUSES.has(eventStatus)) {
    throw new BackendHttpError(
      409,
      'EVENT_NOT_MUTABLE',
      `Tournament event "${eventId}" has status "${eventStatus || 'unknown'}" and cannot be modified.`
    );
  }

  const userData = userSnap.exists ? ((userSnap.data() || {}) as Record<string, unknown>) : null;
  const userStatus = typeof userData?.status === 'string' ? userData.status : null;
  const userRole = typeof userData?.role === 'string' ? userData.role : null;

  if (userData && userStatus === 'suspended') {
    throw new BackendHttpError(
      403,
      'ACCOUNT_SUSPENDED',
      'Suspended accounts cannot perform tournament administration operations.'
    );
  }

  const isBootstrapAdmin =
    caller.email.trim().toLowerCase() === BOOTSTRAP_ADMIN_EMAIL.toLowerCase();

  const isSuperAdmin =
    isBootstrapAdmin ||
    (adminSnap.exists && userData !== null && userStatus === 'active') ||
    (userData !== null && userStatus === 'active' && userRole === 'super_admin');

  const organizerData = organizerSnap.exists
    ? ((organizerSnap.data() || {}) as Record<string, unknown>)
    : null;

  const isApprovedOrganizer =
    userData !== null &&
    userStatus === 'active' &&
    (userRole === 'organizer' || userRole === 'super_admin') &&
    organizerData !== null &&
    organizerData.approvalStatus === 'approved' &&
    eventData.organizerId === caller.uid;

  if (!isSuperAdmin && !isApprovedOrganizer) {
    throw new BackendHttpError(
      403,
      'FORBIDDEN_TOURNAMENT_ACTOR',
      'Only the approved event Organizer or an active Super Admin may manage matches or advance winners.'
    );
  }

  return {
    ...caller,
    isSuperAdmin,
    isApprovedOrganizer,
    eventData,
  };
}

export async function authorizeEventTournamentActor(
  adminDb: Firestore,
  caller: VerifiedCaller,
  eventId: string
): Promise<AuthorizedTournamentActor> {
  return adminDb.runTransaction((tx) => authorizeEventTournamentActorInTx(tx, adminDb, caller, eventId));
}

export function getAuthorizedDb(): Firestore {
  return getAdminFirestore();
}
