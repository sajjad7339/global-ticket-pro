import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getApp, getApps, initializeApp, type App } from 'firebase-admin/app';
import { getAuth, type Auth } from 'firebase-admin/auth';
import { getFirestore, type Firestore } from 'firebase-admin/firestore';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

interface AppletConfigShape {
  projectId?: string;
  firestoreDatabaseId?: string;
}

function readAppletConfig(): AppletConfigShape {
  const candidates = [
    path.resolve(process.cwd(), 'firebase-applet-config.json'),
    path.resolve(__dirname, '..', 'firebase-applet-config.json'),
  ];
  for (const filePath of candidates) {
    try {
      if (fs.existsSync(filePath)) {
        return JSON.parse(fs.readFileSync(filePath, 'utf8')) as AppletConfigShape;
      }
    } catch {
      // Ignore malformed/missing config candidate and continue fallback
    }
  }
  return {};
}

export function resolveBackendFirebaseConfig(): { projectId: string; firestoreDatabaseId: string } {
  const fileConfig = readAppletConfig();
  const projectId = (process.env.FIREBASE_PROJECT_ID || fileConfig.projectId || '').trim();
  const firestoreDatabaseId = (
    process.env.FIRESTORE_DATABASE_ID ||
    fileConfig.firestoreDatabaseId ||
    ''
  ).trim();

  if (!projectId || projectId === 'remixed-project-id') {
    throw new Error('FIREBASE_PROJECT_ID is not configured for the dedicated tournament backend.');
  }
  if (
    (!firestoreDatabaseId || firestoreDatabaseId === '(default)') &&
    process.env.ALLOW_DEFAULT_FIRESTORE_DB !== 'true'
  ) {
    throw new Error(
      'FIRESTORE_DATABASE_ID must be configured to the named database (refusing silent fallback to "(default)").'
    );
  }

  return {
    projectId,
    firestoreDatabaseId: firestoreDatabaseId || '(default)',
  };
}

export function getAdminApp(): App {
  const { projectId } = resolveBackendFirebaseConfig();
  return getApps().length ? getApp() : initializeApp({ projectId });
}

export function getAdminAuth(): Auth {
  return getAuth(getAdminApp());
}

export function getAdminFirestore(): Firestore {
  const app = getAdminApp();
  const { firestoreDatabaseId } = resolveBackendFirebaseConfig();
  if (firestoreDatabaseId === '(default)') {
    return getFirestore(app);
  }
  return getFirestore(app, firestoreDatabaseId);
}
