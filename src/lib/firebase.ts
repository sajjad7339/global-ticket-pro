import { initializeApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider, OAuthProvider, signInWithPopup, signOut } from 'firebase/auth';
import { doc, getDocFromServer, initializeFirestore } from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

const app = initializeApp(firebaseConfig);
export const db = initializeFirestore(
  app,
  { experimentalForceLongPolling: true },
  firebaseConfig.firestoreDatabaseId
);
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
export const appleProvider = new OAuthProvider('apple.com');

export const BOOTSTRAP_ADMIN_EMAIL = 'www.mabsharsound@gmail.com';

export function isBootstrapAdminEmail(email?: string | null): boolean {
  return typeof email === 'string' && email.trim().toLowerCase() === BOOTSTRAP_ADMIN_EMAIL.toLowerCase();
}

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(error: unknown, operationType: OperationType, path: string | null): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export function formatPermissionError(err: unknown, fallback = 'Operation failed.'): string {
  let raw = fallback;
  let op: string | undefined;
  let path: string | null | undefined;
  let uid: string | null | undefined = auth.currentUser?.uid;
  let emailVerified: boolean | null | undefined = auth.currentUser?.emailVerified;

  if (err instanceof Error) {
    raw = err.message || fallback;
    try {
      const parsed = JSON.parse(err.message) as Partial<FirestoreErrorInfo>;
      if (parsed && typeof parsed.error === 'string') {
        raw = parsed.error;
        op = parsed.operationType;
        path = parsed.path;
        if (parsed.authInfo) {
          uid = parsed.authInfo.userId ?? uid;
          emailVerified = parsed.authInfo.emailVerified ?? emailVerified;
        }
      }
    } catch {
      // Plain non-JSON error
    }
  } else if (typeof err === 'string' && err.trim()) {
    raw = err;
  }

  const lower = raw.toLowerCase();
  if (lower.includes('missing or insufficient permissions') || lower.includes('permission-denied')) {
    if (!uid) {
      return 'Authentication required: Please sign in before performing this action.';
    }
    if (emailVerified !== true) {
      return 'Email verification required: Please verify your email or sign in with a verified Google account.';
    }
    const target = path ? ` (${op || 'access'} on ${path})` : '';
    return `Permission denied${target}: Your account is not authorized to modify or access this record, or your profile status is suspended.`;
  }

  if (lower.includes('client is offline') || lower.includes('unavailable')) {
    return 'Unable to reach Firebase Firestore right now. Please check your connection and retry.';
  }

  return raw;
}

export async function testConnection(): Promise<boolean> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    return true;
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
      return false;
    }
    return true;
  }
}

export async function signInWithGooglePopup() {
  return signInWithPopup(auth, googleProvider);
}

export async function signInWithApplePopup() {
  return signInWithPopup(auth, appleProvider);
}

export async function signOutAccount() {
  return signOut(auth);
}

testConnection();
