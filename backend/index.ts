import fs from 'node:fs';
import type { Server } from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { deleteApp, getApps } from 'firebase-admin/app';
import { createTournamentBackendApp } from './app';
import { resolveBackendFirebaseConfig } from './firebaseAdmin';

export interface StartedBackendServer {
  server: Server;
  shutdown: (signal: NodeJS.Signals) => Promise<void>;
  disposeSignalHandlers: () => void;
}

export function startTournamentBackendServer(options?: {
  port?: number;
  host?: string;
  shutdownTimeoutMs?: number;
  onExit?: (code: number) => void;
  registerSignals?: boolean;
}): StartedBackendServer {
  const port = options?.port ?? Number(process.env.PORT || 8081);
  const host = options?.host ?? '0.0.0.0';
  const shutdownTimeoutMs = options?.shutdownTimeoutMs ?? 8_000;
  const onExit = options?.onExit ?? ((code: number) => process.exit(code));
  const registerSignals = options?.registerSignals ?? true;

  const cfg = resolveBackendFirebaseConfig();
  const app = createTournamentBackendApp();

  const server = app.listen(port, host, () => {
    const addr = server.address();
    const boundPort = typeof addr === 'object' && addr ? addr.port : port;
    console.log(
      `Tournament backend listening on http://${host}:${boundPort} (project=${cfg.projectId}, db=${cfg.firestoreDatabaseId}, emulator=${Boolean(process.env.FIRESTORE_EMULATOR_HOST)})`
    );
  });

  // Cloud Run load balancers keep idle HTTP/1.1 sockets open for 60s.
  server.keepAliveTimeout = 65_000;
  server.headersTimeout = 66_000;

  let shutdownPromise: Promise<void> | null = null;

  const shutdown = (signal: NodeJS.Signals): Promise<void> => {
    if (shutdownPromise) {
      return shutdownPromise;
    }

    console.log(`Received ${signal}; shutting down tournament backend gracefully...`);

    shutdownPromise = new Promise<void>((resolve) => {
      let settled = false;
      const finish = (code: number) => {
        if (settled) return;
        settled = true;
        clearTimeout(forceTimer);
        disposeSignalHandlers();
        resolve();
        onExit(code);
      };

      const forceTimer = setTimeout(() => {
        console.error(
          `Graceful shutdown timed out after ${shutdownTimeoutMs}ms; forcing exit.`
        );
        finish(1);
      }, shutdownTimeoutMs);
      forceTimer.unref();

      server.close((closeErr) => {
        if (closeErr) {
          console.error('Error closing tournament backend HTTP server:', closeErr);
        }
        Promise.allSettled(getApps().map((firebaseApp) => deleteApp(firebaseApp)))
          .catch(() => undefined)
          .finally(() => {
            finish(closeErr ? 1 : 0);
          });
      });

      if (typeof server.closeIdleConnections === 'function') {
        server.closeIdleConnections();
      }
    });

    return shutdownPromise;
  };

  const onSigterm = () => {
    void shutdown('SIGTERM');
  };
  const onSigint = () => {
    void shutdown('SIGINT');
  };

  const disposeSignalHandlers = () => {
    process.removeListener('SIGTERM', onSigterm);
    process.removeListener('SIGINT', onSigint);
  };

  if (registerSignals) {
    process.once('SIGTERM', onSigterm);
    process.once('SIGINT', onSigint);
  }

  return { server, shutdown, disposeSignalHandlers };
}

function isDirectEntrypoint(): boolean {
  if (process.env.TOURNAMENT_BACKEND_NO_AUTOSTART === 'true' || !process.argv[1]) {
    return false;
  }
  try {
    const argvReal = fs.realpathSync(path.resolve(process.argv[1]));
    const moduleReal = fs.realpathSync(fileURLToPath(import.meta.url));
    return argvReal === moduleReal;
  } catch {
    return path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
  }
}

if (isDirectEntrypoint()) {
  startTournamentBackendServer();
}
