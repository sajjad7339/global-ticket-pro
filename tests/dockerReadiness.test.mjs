import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { startTournamentBackendServer } from '../backend/index.ts';

const ROOT_DIR = process.cwd();

test('package.json and backend/package.json cleanly separate runtime vs frontend/dev dependencies and include lockfiles', () => {
  const rootPkg = JSON.parse(fs.readFileSync(path.join(ROOT_DIR, 'package.json'), 'utf8'));
  const backendPkg = JSON.parse(fs.readFileSync(path.join(ROOT_DIR, 'backend/package.json'), 'utf8'));
  const rootLock = JSON.parse(fs.readFileSync(path.join(ROOT_DIR, 'package-lock.json'), 'utf8'));
  const backendLock = JSON.parse(
    fs.readFileSync(path.join(ROOT_DIR, 'backend/package-lock.json'), 'utf8')
  );

  assert.equal(rootPkg.engines?.node, '>=22.0.0');
  assert.equal(backendPkg.engines?.node, '>=22.0.0');
  assert.equal(rootLock.lockfileVersion, 3);
  assert.equal(backendLock.lockfileVersion, 3);

  // Backend package.json strictly contains backend-only runtime dependencies
  assert.deepEqual(Object.keys(backendPkg.dependencies || {}).sort(), ['express', 'firebase-admin']);
  assert.equal(backendPkg.devDependencies, undefined);

  // Root package.json devDependencies own build/lint/test tooling
  for (const devPkg of [
    'typescript',
    'vite',
    'esbuild',
    'eslint',
    'tsx',
    '@firebase/rules-unit-testing',
    '@tailwindcss/vite',
    'tailwindcss',
  ]) {
    assert.ok(rootPkg.devDependencies?.[devPkg], `Expected ${devPkg} in root devDependencies`);
    assert.equal(rootPkg.dependencies?.[devPkg], undefined, `Did not expect ${devPkg} in root dependencies`);
  }

  // Backend lockfile must never pull frontend or dev-only packages
  const lockedPaths = Object.keys(backendLock.packages || {});
  for (const forbidden of [
    'node_modules/react',
    'node_modules/vite',
    'node_modules/@google/genai',
    'node_modules/jspdf',
    'node_modules/eslint',
    'node_modules/typescript',
    'node_modules/@firebase/rules-unit-testing',
  ]) {
    assert.equal(lockedPaths.includes(forbidden), false, `Forbidden package in backend lockfile: ${forbidden}`);
  }
});

test('.dockerignore excludes secrets, credentials, tests, node_modules, logs, and frontend-only sources', () => {
  const dockerignore = fs.readFileSync(path.join(ROOT_DIR, '.dockerignore'), 'utf8');
  for (const entry of [
    'node_modules',
    '**/node_modules',
    '.env',
    '.env.*',
    '*service-account*',
    '*serviceAccount*',
    '*-adminsdk-*.json',
    '*credentials*',
    '*.pem',
    '*.key',
    'tests',
    'dist',
    'dist-backend',
    'firestore.rules',
    'firestore.phase2.rules',
  ]) {
    assert.ok(dockerignore.includes(entry), `.dockerignore missing exclusion: ${entry}`);
  }
});

test('backend/Dockerfile enforces Node 22 multi-stage npm ci build, sanitized config, non-root node user, and healthcheck', () => {
  const dockerfile = fs.readFileSync(path.join(ROOT_DIR, 'backend/Dockerfile'), 'utf8');

  assert.match(dockerfile, /^FROM node:22-slim AS builder/m);
  assert.match(dockerfile, /^FROM node:22-slim AS runner/m);
  assert.match(dockerfile, /COPY package\.json package-lock\.json \.\//);
  assert.match(dockerfile, /RUN npm ci --no-audit --no-fund/);
  assert.match(dockerfile, /COPY backend\/package\.json backend\/package-lock\.json \.\//);
  assert.match(dockerfile, /RUN npm ci --omit=dev --no-audit --no-fund/);
  assert.match(dockerfile, /sanitized-firebase-config\.json/);
  assert.match(dockerfile, /--chown=node:node/);
  assert.match(dockerfile, /^USER node$/m);
  assert.match(dockerfile, /^HEALTHCHECK /m);
  assert.match(dockerfile, /ENV NODE_ENV=production/);
  assert.match(dockerfile, /ENV PORT=8080/);
  assert.match(dockerfile, /CMD \["node", "dist-backend\/index\.mjs"\]/);
});

test('startTournamentBackendServer configures Cloud Run timeouts, serves /health, and shuts down gracefully', async () => {
  const exitCodes = [];
  const started = startTournamentBackendServer({
    port: 0,
    host: '127.0.0.1',
    registerSignals: false,
    shutdownTimeoutMs: 2_000,
    onExit: (code) => exitCodes.push(code),
  });

  await new Promise((resolve) => {
    if (started.server.listening) resolve();
    else started.server.once('listening', resolve);
  });

  assert.equal(started.server.keepAliveTimeout, 65_000);
  assert.equal(started.server.headersTimeout, 66_000);

  const addr = started.server.address();
  assert.ok(addr && typeof addr === 'object');
  const res = await fetch(`http://127.0.0.1:${addr.port}/health`);
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.status, 'ok');
  assert.equal(body.projectId, 'reference-cipher-6g33w');
  assert.equal(body.firestoreDatabaseId, 'ai-studio-d3f22a71-e4b6-44f3-a25e-5618c3bf83b5');

  // Calling shutdown twice must be idempotent and exit cleanly with code 0
  await Promise.all([started.shutdown('SIGTERM'), started.shutdown('SIGINT')]);
  assert.deepEqual(exitCodes, [0]);
  assert.equal(started.server.listening, false);
});
