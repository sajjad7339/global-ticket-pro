import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  confirmWinnerAdvancementViaBackend,
  createTournamentMatchViaBackend,
  deleteTournamentMatchViaBackend,
  formatTournamentBackendError,
  resolveTournamentBackendBaseUrl,
  reverseWinnerAdvancementViaBackend,
  TournamentBackendError,
  updateTournamentMatchViaBackend,
} from '../src/services/tournamentBackendApi.ts';

function createMockFetch(responder) {
  const calls = [];
  const fetchImpl = async (url, init = {}) => {
    calls.push({ url: String(url), init });
    const res = await responder(String(url), init);
    return {
      ok: res.status >= 200 && res.status < 300,
      status: res.status,
      text: async () => (res.body !== undefined ? JSON.stringify(res.body) : ''),
    };
  };
  return { fetchImpl, calls };
}

test('resolveTournamentBackendBaseUrl enforces explicit config or localhost dev default and blocks silent fallback', () => {
  assert.equal(
    resolveTournamentBackendBaseUrl('https://tournament-api.example.com/', 'https://ais-dev.example.com'),
    'https://tournament-api.example.com'
  );
  assert.equal(
    resolveTournamentBackendBaseUrl('', 'http://localhost:3000'),
    'http://127.0.0.1:8081'
  );
  assert.equal(
    resolveTournamentBackendBaseUrl('', 'http://127.0.0.1:3000'),
    'http://127.0.0.1:8081'
  );

  assert.throws(
    () => resolveTournamentBackendBaseUrl('not-a-url', 'http://localhost:3000'),
    (err) => err instanceof TournamentBackendError && err.code === 'INVALID_BACKEND_URL'
  );

  assert.throws(
    () => resolveTournamentBackendBaseUrl('ftp://bad-proto.example.com', 'http://localhost:3000'),
    (err) => err instanceof TournamentBackendError && err.code === 'INVALID_BACKEND_URL'
  );

  assert.throws(
    () =>
      resolveTournamentBackendBaseUrl(
        '',
        'https://ais-dev-b2y4lozaaaablejnncvtt3-946695847969.asia-northeast1.run.app'
      ),
    (err) =>
      err instanceof TournamentBackendError &&
      err.statusCode === 503 &&
      err.code === 'TOURNAMENT_BACKEND_NOT_CONFIGURED'
  );
});

test('Frontend backend API client dispatches Bearer-authenticated match CRUD, advancement, and reversal requests', async () => {
  const { fetchImpl, calls } = createMockFetch((url, init) => {
    if (url.endsWith('/api/tournaments/matches') && init.method === 'POST') {
      return {
        status: 201,
        body: { id: 'mch_created_1', eventId: 'evt_1', matchNumber: 2 },
      };
    }
    if (url.endsWith('/api/tournaments/matches/mch_created_1') && init.method === 'PATCH') {
      return {
        status: 200,
        body: { id: 'mch_created_1', eventId: 'evt_1', status: 'completed' },
      };
    }
    if (url.endsWith('/api/tournaments/advancements/confirm') && init.method === 'POST') {
      return {
        status: 200,
        body: {
          advancementId: 'adv_evt_1__mch_created_1',
          eventId: 'evt_1',
          sourceMatchId: 'mch_created_1',
          bracketSize: 4,
          sourceStage: 'group',
          sourceSlotNumber: null,
          targetStage: 'semi_final',
          targetSlotId: 'semi_final_1',
          targetSlotSide: 'A',
          winnerTeamName: 'Tigers',
          winnerTeamKey: 'tigers',
          tieBreakerMethod: 'score',
          status: 'confirmed',
        },
      };
    }
    if (url.endsWith('/api/tournaments/advancements/reverse') && init.method === 'POST') {
      return {
        status: 200,
        body: {
          advancementId: 'adv_evt_1__mch_created_1',
          slotClaimId: 'slot_evt_1__semi_final_1_A',
          status: 'reversed',
        },
      };
    }
    if (url.endsWith('/api/tournaments/matches/mch_created_1?eventId=evt_1') && init.method === 'DELETE') {
      return {
        status: 200,
        body: { deleted: true, matchId: 'mch_created_1' },
      };
    }
    return { status: 404, body: { error: 'NOT_FOUND', message: 'Not found' } };
  });

  const deps = {
    baseUrl: 'http://127.0.0.1:8081',
    getIdToken: async () => 'test-firebase-id-token',
    fetchImpl,
  };

  const created = await createTournamentMatchViaBackend(
    {
      eventId: 'evt_1',
      roundName: 'Group Stage',
      matchNumber: 2,
      teamAName: 'Tigers',
      teamBName: 'Lions',
      matchDate: '2027-02-16',
      matchTime: '18:00',
      venue: 'Iqbal Stadium',
      status: 'scheduled',
    },
    deps
  );
  assert.equal(created.id, 'mch_created_1');

  const updated = await updateTournamentMatchViaBackend(
    'evt_1',
    'mch_created_1',
    { status: 'completed', scoreSummary: 'Tigers 180/5 vs Lions 160/9' },
    deps
  );
  assert.equal(updated.status, 'completed');

  const adv = await confirmWinnerAdvancementViaBackend(
    {
      eventId: 'evt_1',
      sourceMatchId: 'mch_created_1',
      bracketSize: 4,
      targetSlotId: 'semi_final_1',
      targetSlotSide: 'A',
    },
    deps
  );
  assert.equal(adv.targetSlotId, 'semi_final_1');

  const rev = await reverseWinnerAdvancementViaBackend(
    { eventId: 'evt_1', sourceMatchId: 'mch_created_1', reason: 'Schedule correction' },
    deps
  );
  assert.equal(rev.status, 'reversed');

  const del = await deleteTournamentMatchViaBackend('evt_1', 'mch_created_1', deps);
  assert.equal(del.deleted, true);

  assert.equal(calls.length, 5);
  for (const call of calls) {
    assert.equal(call.init.headers.Authorization, 'Bearer test-firebase-id-token');
  }
  assert.equal(calls[0].init.headers['Content-Type'], 'application/json');
  assert.equal(calls[4].init.headers['Content-Type'], undefined);
});

test('Backend API propagates structured lock errors and formats friendly user messages', async () => {
  const { fetchImpl } = createMockFetch(() => ({
    status: 409,
    body: {
      error: 'SOURCE_MATCH_LOCKED',
      message: 'Locked on server',
    },
  }));

  await assert.rejects(
    () =>
      updateTournamentMatchViaBackend(
        'evt_1',
        'mch_1',
        { scoreSummary: 'forged' },
        { baseUrl: 'http://127.0.0.1:8081', getIdToken: async () => 'tok', fetchImpl }
      ),
    (err) => {
      assert.ok(err instanceof TournamentBackendError);
      assert.equal(err.statusCode, 409);
      assert.equal(err.code, 'SOURCE_MATCH_LOCKED');
      assert.match(
        formatTournamentBackendError(err),
        /confirmed winner advancement\. Reverse the advancement first/
      );
      return true;
    }
  );

  assert.match(
    formatTournamentBackendError(
      new TournamentBackendError(403, 'EMAIL_NOT_VERIFIED', 'Unverified')
    ),
    /verified email address is required/i
  );
  assert.match(
    formatTournamentBackendError(
      new TournamentBackendError(429, 'RATE_LIMIT_EXCEEDED', 'Too many')
    ),
    /Too many tournament requests/i
  );
});

test('Static migration audit confirms zero direct client Firestore writes for tournament_matches and full UI/env wiring', () => {
  const root = process.cwd();
  const svc = fs.readFileSync(path.join(root, 'src/services/firestoreService.ts'), 'utf8');
  const ops = fs.readFileSync(path.join(root, 'src/components/TournamentOpsPanel.tsx'), 'utf8');
  const org = fs.readFileSync(path.join(root, 'src/components/OrganizerDashboard.tsx'), 'utf8');
  const adm = fs.readFileSync(path.join(root, 'src/components/AdminDashboard.tsx'), 'utf8');
  const envEx = fs.readFileSync(path.join(root, '.env.example'), 'utf8');
  const pkg = fs.readFileSync(path.join(root, 'package.json'), 'utf8');

  // Direct Firestore client writes to tournament collections must NOT exist anywhere in src/services/firestoreService.ts
  assert.equal(/(?:setDoc|updateDoc|deleteDoc)\(\s*doc\([^)]*['"]tournament_matches['"]/.test(svc), false);
  assert.equal(/(?:setDoc|updateDoc|deleteDoc)\(\s*doc\([^)]*['"]tournament_advancements['"]/.test(svc), false);
  assert.equal(/(?:setDoc|updateDoc|deleteDoc)\(\s*doc\([^)]*['"]tournament_slot_claims['"]/.test(svc), false);
  assert.equal(/(?:setDoc|updateDoc|deleteDoc)\(\s*doc\([^)]*['"]tournament_bracket_configs['"]/.test(svc), false);

  // Migrated backend wrappers and read-only listeners must exist
  assert.equal(svc.includes('createTournamentMatchViaBackend('), true);
  assert.equal(svc.includes('updateTournamentMatchViaBackend('), true);
  assert.equal(svc.includes('deleteTournamentMatchViaBackend('), true);
  assert.equal(svc.includes('confirmWinnerAdvancementViaBackend('), true);
  assert.equal(svc.includes('reverseWinnerAdvancementViaBackend('), true);
  assert.equal(svc.includes('export function subscribeTournamentMatches('), true);
  assert.equal(svc.includes('export function subscribeOrganizerTournamentMatches('), true);
  assert.equal(svc.includes('export function subscribeAllTournamentMatches('), true);
  assert.equal(svc.includes('export function subscribeTournamentAdvancements('), true);
  assert.equal(svc.includes('export function subscribeTournamentSlotClaims('), true);
  assert.equal(svc.includes('export function subscribeTournamentBracketConfig('), true);

  // UI integration checks for both Organizer and Super Admin portals (shared TournamentOpsPanel)
  assert.equal(ops.includes('deleteTournamentMatch(m.id, m.eventId)'), true);
  assert.equal(ops.includes('confirmTournamentWinnerAdvancement('), true);
  assert.equal(ops.includes('reverseTournamentWinnerAdvancement('), true);
  assert.equal(ops.includes('subscribeTournamentAdvancements('), true);
  assert.equal(ops.includes('subscribeTournamentSlotClaims('), true);
  assert.equal(ops.includes('subscribeTournamentBracketConfig('), true);
  assert.equal(ops.includes('formatTournamentBackendError('), true);
  assert.equal(/window\.(?:alert|confirm|prompt)/.test(ops), false);
  assert.equal(org.includes('<TournamentOpsPanel'), true);
  assert.equal(adm.includes('<TournamentOpsPanel'), true);

  // Environment config & local dev backend script checks
  assert.equal(envEx.includes('VITE_TOURNAMENT_BACKEND_URL="http://127.0.0.1:8081"'), true);
  assert.equal(pkg.includes('"backend:dev"'), true);
});
