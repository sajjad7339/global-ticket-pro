import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
} from '@firebase/rules-unit-testing';
import { deleteApp, initializeApp } from 'firebase/app';
import { connectAuthEmulator, getAuth, signInWithCustomToken } from 'firebase/auth';
import {
  collection,
  connectFirestoreEmulator,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  getDocs,
  getFirestore,
  query,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { createTournamentBackendApp } from '../backend/app.ts';
import { BOOTSTRAP_ADMIN_EMAIL } from '../backend/authMiddleware.ts';
import { getAdminAuth, getAdminFirestore } from '../backend/firebaseAdmin.ts';
import {
  advancementDocId,
  knockoutEntryDocId,
  slotClaimDocId,
  stageTeamLockDocId,
} from '../backend/tournamentValidation.ts';
import {
  confirmWinnerAdvancementViaBackend,
  createTournamentMatchViaBackend,
  deleteTournamentMatchViaBackend,
  reverseWinnerAdvancementViaBackend,
  TournamentBackendError,
  updateTournamentMatchViaBackend,
} from '../src/services/tournamentBackendApi.ts';

const PROJECT_ID = 'reference-cipher-6g33w';
const NAMED_DB_ID = 'ai-studio-d3f22a71-e4b6-44f3-a25e-5618c3bf83b5';
const EVENT_ID = 'evt_46762d8fd9f349';
const DRAFT_EVENT_ID = 'evt_draft_tournament_2';
const STANDARD_EVENT_ID = 'evt_standard_concert_3';
const CANCELLED_EVENT_ID = 'evt_cancelled_4';
const EIGHT_TEAM_EVENT_ID = 'evt_8team_cup_5';
const FULL_LEGACY_EVENT_ID = 'evt_legacy_full_40k';
const LEGACY_FESTIVAL_EVENT_ID = 'evt_legacy_festival_upgrade';
const MATCH_1_ID = 'mch_0c424aee92df43';

const ORGANIZER_UID = 'org_faisalabad_1';
const RIVAL_ORGANIZER_UID = 'org_rival_2';
const PLAYER_UID = 'player_fan_3';
const SUSPENDED_ORG_UID = 'org_suspended_4';
const UNVERIFIED_ORG_UID = 'org_unverified_5';
const SUPER_ADMIN_UID = 'super_admin_6';
const SUSPENDED_BOOTSTRAP_UID = 'bootstrap_suspended_7';
const REVOKED_ORG_UID = 'org_revoked_8';
const REAL_SUPER_ADMIN_UID = 'ty6YlV721BeiPvMafoULTUq5oDS2';

function emulatorRequired() {
  if (!process.env.FIRESTORE_EMULATOR_HOST || !process.env.FIREBASE_AUTH_EMULATOR_HOST) {
    throw new Error(
      'FIRESTORE_EMULATOR_HOST and FIREBASE_AUTH_EMULATOR_HOST must be set (run via firebase emulators:exec).'
    );
  }
}

async function createEmulatorUserSession(uid, email, emailVerified) {
  const adminAuth = getAdminAuth();
  try {
    await adminAuth.deleteUser(uid);
  } catch {
    // User did not exist yet
  }
  await adminAuth.createUser({
    uid,
    email,
    emailVerified,
    displayName: uid,
  });

  const customToken = await adminAuth.createCustomToken(uid);
  const authHost = process.env.FIREBASE_AUTH_EMULATOR_HOST;
  const res = await fetch(
    `http://${authHost}/identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken?key=fake-emulator-key`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: customToken, returnSecureToken: true }),
    }
  );
  if (!res.ok) {
    throw new Error(`Failed signing in emulator custom token (${res.status}): ${await res.text()}`);
  }
  const data = await res.json();
  return { idToken: data.idToken, customToken };
}

async function createNamedClientDb(appName, customToken) {
  const [fsHost, fsPortStr] = process.env.FIRESTORE_EMULATOR_HOST.split(':');
  const authHost = process.env.FIREBASE_AUTH_EMULATOR_HOST;
  const clientApp = initializeApp(
    {
      apiKey: 'fake-emulator-api-key',
      authDomain: `${PROJECT_ID}.firebaseapp.com`,
      projectId: PROJECT_ID,
    },
    appName
  );
  const auth = getAuth(clientApp);
  connectAuthEmulator(auth, `http://${authHost}`, { disableWarnings: true });
  await signInWithCustomToken(auth, customToken);

  const db = getFirestore(clientApp, NAMED_DB_ID);
  connectFirestoreEmulator(db, fsHost, Number(fsPortStr));
  return {
    db,
    cleanup: () => deleteApp(clientApp),
  };
}

async function apiRequest(baseUrl, method, route, token, body, extraHeaders = {}) {
  const headers = { ...extraHeaders };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json';
  }
  const res = await fetch(`${baseUrl}${route}`, {
    method,
    headers,
    body:
      body === undefined
        ? undefined
        : typeof body === 'string'
          ? body
          : JSON.stringify(body),
  });
  const text = await res.text();
  let json = {};
  try {
    json = text ? JSON.parse(text) : {};
  } catch {
    json = { raw: text };
  }
  return { status: res.status, json, headers: res.headers };
}

test('Phase 2 Dedicated Backend + Official Firestore/Auth Emulators Security & Workflow Suite (Named DB)', async (t) => {
  emulatorRequired();

  const adminDb = getAdminFirestore();
  const rulesText = fs.readFileSync(path.resolve(process.cwd(), 'firestore.phase2.rules'), 'utf8');

  const [host, portStr] = process.env.FIRESTORE_EMULATOR_HOST.split(':');
  const rulesEnv = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: {
      rules: rulesText,
      host,
      port: Number(portStr),
    },
  });

  // Ensure security rules are explicitly bound for the named database as well
  const namedRulesRes = await fetch(
    `http://${host}:${portStr}/emulator/v1/projects/${PROJECT_ID}/databases/${NAMED_DB_ID}:securityRules`,
    {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ rules: { files: [{ content: rulesText }] } }),
    }
  ).catch(() => null);
  if (namedRulesRes && !namedRulesRes.ok && namedRulesRes.status !== 404) {
    throw new Error(`Failed loading rules for named DB (${namedRulesRes.status}): ${await namedRulesRes.text()}`);
  }

  const app = createTournamentBackendApp();
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const port = server.address().port;
  const baseUrl = `http://127.0.0.1:${port}`;

  const clientCleanups = [];
  t.after(async () => {
    for (const fn of clientCleanups) {
      await fn().catch(() => {});
    }
    await new Promise((resolve) => server.close(() => resolve()));
    await rulesEnv.cleanup();
  });

  // 1. Seed Named Database ONLY (no dual (default) mirroring)
  const nowIso = '2026-12-16T08:00:00.000Z';
  const writeNamed = (col, id, data) => adminDb.collection(col).doc(id).set(data);

  await Promise.all([
    writeNamed('users', ORGANIZER_UID, {
      uid: ORGANIZER_UID,
      fullName: 'Faisalabad Organizer',
      email: 'org1@example.com',
      country: 'PK',
      language: 'en',
      currency: 'PKR',
      role: 'organizer',
      status: 'active',
      kycStatus: 'verified',
      acceptedTerms: true,
      createdAt: nowIso,
      updatedAt: nowIso,
    }),
    writeNamed('organizers', ORGANIZER_UID, {
      id: ORGANIZER_UID,
      userId: ORGANIZER_UID,
      organizationName: 'Faisalabad Cricket Board',
      country: 'PK',
      approvalStatus: 'approved',
      subscriptionPlan: 'starter',
      eventLimit: 10,
      kycVerified: true,
      createdAt: nowIso,
      updatedAt: nowIso,
    }),
    writeNamed('users', RIVAL_ORGANIZER_UID, {
      uid: RIVAL_ORGANIZER_UID,
      fullName: 'Rival Organizer',
      email: 'rival@example.com',
      country: 'PK',
      language: 'en',
      currency: 'PKR',
      role: 'organizer',
      status: 'active',
      kycStatus: 'verified',
      acceptedTerms: true,
      createdAt: nowIso,
      updatedAt: nowIso,
    }),
    writeNamed('organizers', RIVAL_ORGANIZER_UID, {
      id: RIVAL_ORGANIZER_UID,
      userId: RIVAL_ORGANIZER_UID,
      organizationName: 'Rival Sports',
      country: 'PK',
      approvalStatus: 'approved',
      subscriptionPlan: 'starter',
      eventLimit: 10,
      kycVerified: true,
      createdAt: nowIso,
      updatedAt: nowIso,
    }),
    writeNamed('users', SUSPENDED_ORG_UID, {
      uid: SUSPENDED_ORG_UID,
      fullName: 'Suspended Organizer',
      email: 'suspended@example.com',
      country: 'PK',
      language: 'en',
      currency: 'PKR',
      role: 'organizer',
      status: 'suspended',
      kycStatus: 'verified',
      acceptedTerms: true,
      createdAt: nowIso,
      updatedAt: nowIso,
    }),
    writeNamed('organizers', SUSPENDED_ORG_UID, {
      id: SUSPENDED_ORG_UID,
      userId: SUSPENDED_ORG_UID,
      organizationName: 'Suspended Org',
      country: 'PK',
      approvalStatus: 'approved',
      subscriptionPlan: 'starter',
      eventLimit: 10,
      kycVerified: true,
      createdAt: nowIso,
      updatedAt: nowIso,
    }),
    writeNamed('users', PLAYER_UID, {
      uid: PLAYER_UID,
      fullName: 'Player Account',
      email: 'player@example.com',
      country: 'PK',
      language: 'en',
      currency: 'PKR',
      role: 'player',
      status: 'active',
      kycStatus: 'unverified',
      acceptedTerms: true,
      createdAt: nowIso,
      updatedAt: nowIso,
    }),
    writeNamed('users', SUPER_ADMIN_UID, {
      uid: SUPER_ADMIN_UID,
      fullName: 'Platform Super Admin',
      email: 'superadmin@example.com',
      country: 'US',
      language: 'en',
      currency: 'USD',
      role: 'super_admin',
      status: 'active',
      kycStatus: 'verified',
      acceptedTerms: true,
      createdAt: nowIso,
      updatedAt: nowIso,
    }),
    writeNamed('admins', SUPER_ADMIN_UID, {
      uid: SUPER_ADMIN_UID,
      email: 'superadmin@example.com',
      grantedAt: nowIso,
    }),
    writeNamed('users', REAL_SUPER_ADMIN_UID, {
      uid: REAL_SUPER_ADMIN_UID,
      fullName: 'Global Ticket Pro Super Admin',
      email: BOOTSTRAP_ADMIN_EMAIL,
      country: 'PK',
      language: 'en',
      currency: 'PKR',
      role: 'super_admin',
      status: 'active',
      kycStatus: 'verified',
      acceptedTerms: true,
      createdAt: nowIso,
      updatedAt: nowIso,
    }),
    writeNamed('events', FULL_LEGACY_EVENT_ID, {
      id: FULL_LEGACY_EVENT_ID,
      organizerId: REAL_SUPER_ADMIN_UID,
      organizerName: 'Mubashar Sound & Electronics',
      title: 'Faisalabad International Cricket Tournament 2027',
      shortDescription: 'International T20 championship held at Iqbal Stadium Faisalabad.',
      categoryGroup: 'SPORTS',
      category: 'Cricket',
      eventFormat: 'tournament',
      tournamentMeta: {
        tournamentName: 'Faisalabad International T20 2027',
        gameOrSport: 'Cricket',
        registrationDeadline: '2027-02-01',
        matchSchedule: 'Group stage Feb 15-20, Semi-Finals Feb 22, Final Feb 25.',
        tournamentRulesSummary: 'ICC T20 rules apply. 16 players per squad.',
        prizePool: 'PKR 5,000,000',
        entryFeeNote: 'Team registration fee covers all group fixtures.',
      },
      description: 'Full 40-key production-shaped tournament event used to verify expression-limit safety.',
      posterUrl: 'https://example.com/posters/fsd-2027.jpg',
      galleryUrls: ['https://example.com/gallery/1.jpg'],
      participatingTeams: ['faisalabad tigers', 'faisalabad shaheen'],
      highlights: ['Floodlit matches', 'Live broadcast'],
      country: 'PK',
      city: 'Faisalabad',
      venue: 'Faisalabad Cricket Ground',
      eventDate: '2027-02-15',
      eventTime: '15:00',
      doorsOpenTime: '13:30',
      saleStartDate: '2026-12-01',
      saleEndDate: '2027-02-15',
      baseCurrency: 'PKR',
      basePrice: 500,
      totalQuantity: 1000,
      soldQuantity: 10,
      status: 'published',
      featured: false,
      trending: false,
      refundPolicy: 'moderate',
      minimumAge: 12,
      ageRestrictionNote: 'Children under 12 must be accompanied by an adult.',
      contactEmail: 'support@globalticketpro.example',
      contactPhone: '+923001234567',
      contactWebsite: 'https://globalticketpro.example',
      taxRatePct: 5,
      licenseCode: 'LIC-FSD-2027-01',
      ratingAvg: 4.5,
      reviewCount: 12,
      createdAt: nowIso,
      updatedAt: nowIso,
    }),
    writeNamed('events', LEGACY_FESTIVAL_EVENT_ID, {
      id: LEGACY_FESTIVAL_EVENT_ID,
      organizerId: REAL_SUPER_ADMIN_UID,
      organizerName: 'Mubashar Sound & Electronics',
      title: 'Legacy Misclassified Festival Event',
      categoryGroup: 'SPORTS',
      category: 'Cricket',
      eventFormat: 'festival',
      festivalMeta: {
        festivalName: 'Legacy Festival Meta',
        festivalType: 'Music',
        performers: ['Band A'],
        scheduleSummary: 'To be deleted during legacy tournament upgrade.',
      },
      description: 'Event shaped for legacy festivalMeta deleteField() upgrade verification.',
      country: 'PK',
      city: 'Faisalabad',
      venue: 'Faisalabad Cricket Ground',
      eventDate: '2027-02-15',
      eventTime: '15:00',
      saleStartDate: '2026-12-01',
      saleEndDate: '2027-02-15',
      baseCurrency: 'PKR',
      basePrice: 500,
      totalQuantity: 500,
      soldQuantity: 0,
      status: 'published',
      refundPolicy: 'moderate',
      createdAt: nowIso,
      updatedAt: nowIso,
    }),
    writeNamed('users', SUSPENDED_BOOTSTRAP_UID, {
      uid: SUSPENDED_BOOTSTRAP_UID,
      fullName: 'Suspended Bootstrap Admin',
      email: BOOTSTRAP_ADMIN_EMAIL,
      country: 'US',
      language: 'en',
      currency: 'USD',
      role: 'super_admin',
      status: 'suspended',
      kycStatus: 'verified',
      acceptedTerms: true,
      createdAt: nowIso,
      updatedAt: nowIso,
    }),
    writeNamed('users', REVOKED_ORG_UID, {
      uid: REVOKED_ORG_UID,
      fullName: 'Revoked Organizer',
      email: 'revoked@example.com',
      country: 'PK',
      language: 'en',
      currency: 'PKR',
      role: 'organizer',
      status: 'active',
      kycStatus: 'verified',
      acceptedTerms: true,
      createdAt: nowIso,
      updatedAt: nowIso,
    }),
    writeNamed('organizers', REVOKED_ORG_UID, {
      id: REVOKED_ORG_UID,
      userId: REVOKED_ORG_UID,
      organizationName: 'Revoked Org',
      country: 'PK',
      approvalStatus: 'approved',
      subscriptionPlan: 'starter',
      eventLimit: 10,
      kycVerified: true,
      createdAt: nowIso,
      updatedAt: nowIso,
    }),
    writeNamed('events', EVENT_ID, {
      id: EVENT_ID,
      organizerId: ORGANIZER_UID,
      organizerName: 'Faisalabad Cricket Board',
      title: 'Faisalabad Premier T20 Cup',
      categoryGroup: 'SPORTS',
      category: 'Cricket',
      eventFormat: 'tournament',
      description: 'Official Faisalabad cricket tournament event.',
      participatingTeams: ['faisalabad tigers', 'faisalabad shaheen'],
      country: 'PK',
      city: 'Faisalabad',
      venue: 'Iqbal Stadium',
      eventDate: '2027-02-15',
      eventTime: '15:00',
      saleStartDate: '2026-12-01',
      saleEndDate: '2027-02-15',
      baseCurrency: 'PKR',
      basePrice: 500,
      totalQuantity: 1000,
      soldQuantity: 0,
      status: 'published',
      refundPolicy: 'moderate',
      createdAt: nowIso,
      updatedAt: nowIso,
    }),
    writeNamed('events', DRAFT_EVENT_ID, {
      id: DRAFT_EVENT_ID,
      organizerId: ORGANIZER_UID,
      organizerName: 'Faisalabad Cricket Board',
      title: 'Draft Invitational Cup',
      categoryGroup: 'SPORTS',
      category: 'Cricket',
      eventFormat: 'tournament',
      description: 'Draft tournament.',
      country: 'PK',
      city: 'Faisalabad',
      venue: 'Practice Ground',
      eventDate: '2027-03-10',
      eventTime: '14:00',
      saleStartDate: '2026-12-01',
      saleEndDate: '2027-03-10',
      baseCurrency: 'PKR',
      basePrice: 300,
      totalQuantity: 200,
      soldQuantity: 0,
      status: 'draft',
      refundPolicy: 'moderate',
      createdAt: nowIso,
      updatedAt: nowIso,
    }),
    writeNamed('events', STANDARD_EVENT_ID, {
      id: STANDARD_EVENT_ID,
      organizerId: ORGANIZER_UID,
      organizerName: 'Faisalabad Cricket Board',
      title: 'Live Concert Night',
      categoryGroup: 'ENTERTAINMENT',
      category: 'Music',
      eventFormat: 'standard',
      description: 'Standard non-tournament event.',
      country: 'PK',
      city: 'Faisalabad',
      venue: 'Main Arena',
      eventDate: '2027-04-01',
      eventTime: '20:00',
      saleStartDate: '2026-12-01',
      saleEndDate: '2027-04-01',
      baseCurrency: 'PKR',
      basePrice: 1000,
      totalQuantity: 500,
      soldQuantity: 0,
      status: 'published',
      refundPolicy: 'moderate',
      createdAt: nowIso,
      updatedAt: nowIso,
    }),
    writeNamed('events', CANCELLED_EVENT_ID, {
      id: CANCELLED_EVENT_ID,
      organizerId: ORGANIZER_UID,
      organizerName: 'Faisalabad Cricket Board',
      title: 'Cancelled Tournament',
      categoryGroup: 'SPORTS',
      category: 'Football',
      eventFormat: 'tournament',
      description: 'Cancelled tournament.',
      country: 'PK',
      city: 'Faisalabad',
      venue: 'City Ground',
      eventDate: '2027-04-05',
      eventTime: '16:00',
      saleStartDate: '2026-12-01',
      saleEndDate: '2027-04-05',
      baseCurrency: 'PKR',
      basePrice: 200,
      totalQuantity: 100,
      soldQuantity: 0,
      status: 'cancelled',
      refundPolicy: 'flexible',
      createdAt: nowIso,
      updatedAt: nowIso,
    }),
    writeNamed('events', EIGHT_TEAM_EVENT_ID, {
      id: EIGHT_TEAM_EVENT_ID,
      organizerId: ORGANIZER_UID,
      organizerName: 'Faisalabad Cricket Board',
      title: '8-Team National Knockout Cup',
      categoryGroup: 'SPORTS',
      category: 'Cricket',
      eventFormat: 'tournament',
      description: 'Eight team knockout cup.',
      country: 'PK',
      city: 'Lahore',
      venue: 'Gaddafi Stadium',
      eventDate: '2027-05-01',
      eventTime: '18:00',
      saleStartDate: '2026-12-01',
      saleEndDate: '2027-05-01',
      baseCurrency: 'PKR',
      basePrice: 800,
      totalQuantity: 2000,
      soldQuantity: 0,
      status: 'published',
      refundPolicy: 'moderate',
      createdAt: nowIso,
      updatedAt: nowIso,
    }),
    // Exact production Match #1 shape (untouched legacy free-text scoreSummary)
    writeNamed('tournament_matches', MATCH_1_ID, {
      id: MATCH_1_ID,
      eventId: EVENT_ID,
      organizerId: ORGANIZER_UID,
      roundName: 'Group Stage',
      matchNumber: 1,
      teamAId: 'faisalabad_tigers',
      teamAName: 'faisalabad tigers',
      teamBId: 'faisalabad_shaheen',
      teamBName: 'faisalabad shaheen',
      matchDate: '2027-02-15',
      matchTime: '15:00',
      venue: 'Iqbal Stadium',
      status: 'completed',
      scoreSummary: 'faisalabad tigers 180/5 vs faisalabad shaheen 175/8',
      createdAt: nowIso,
      updatedAt: nowIso,
    }),
    // Draft event match/config for draft visibility rule testing
    writeNamed('tournament_matches', 'mch_draft_1', {
      id: 'mch_draft_1',
      eventId: DRAFT_EVENT_ID,
      organizerId: ORGANIZER_UID,
      roundName: 'Group Stage',
      matchNumber: 1,
      teamAId: 'alpha',
      teamAName: 'Alpha',
      teamBId: 'beta',
      teamBName: 'Beta',
      matchDate: '2027-03-10',
      matchTime: '14:00',
      venue: 'Practice Ground',
      status: 'scheduled',
      createdAt: nowIso,
      updatedAt: nowIso,
    }),
    writeNamed('tournament_advancements', advancementDocId(DRAFT_EVENT_ID, 'mch_draft_1'), {
      id: advancementDocId(DRAFT_EVENT_ID, 'mch_draft_1'),
      eventId: DRAFT_EVENT_ID,
      organizerId: ORGANIZER_UID,
      status: 'confirmed',
    }),
    writeNamed('tournament_slot_claims', slotClaimDocId(DRAFT_EVENT_ID, 'semi_final_1', 'A'), {
      id: slotClaimDocId(DRAFT_EVENT_ID, 'semi_final_1', 'A'),
      eventId: DRAFT_EVENT_ID,
      organizerId: ORGANIZER_UID,
      status: 'claimed',
    }),
    writeNamed('tournament_bracket_configs', DRAFT_EVENT_ID, {
      id: DRAFT_EVENT_ID,
      eventId: DRAFT_EVENT_ID,
      organizerId: ORGANIZER_UID,
      bracketSize: 4,
    }),
    writeNamed('tournament_knockout_entries', 'ko_draft_1', {
      id: 'ko_draft_1',
      eventId: EVENT_ID,
      organizerId: ORGANIZER_UID,
      matchId: 'mch_draft_1',
      stage: 'semi_final',
      teamName: 'Alpha',
      status: 'cancelled',
    }),
    writeNamed('tournament_stage_team_locks', 'lock_seed_1', {
      id: 'lock_seed_1',
      eventId: EVENT_ID,
      organizerId: ORGANIZER_UID,
      status: 'released',
    }),
  ]);

  // 2. Mint real Auth Emulator sessions
  const [
    orgSession,
    rivalSession,
    playerSession,
    suspendedSession,
    unverifiedSession,
    adminSession,
    suspendedBootstrapSession,
    revokedSession,
  ] = await Promise.all([
    createEmulatorUserSession(ORGANIZER_UID, 'org1@example.com', true),
    createEmulatorUserSession(RIVAL_ORGANIZER_UID, 'rival@example.com', true),
    createEmulatorUserSession(PLAYER_UID, 'player@example.com', true),
    createEmulatorUserSession(SUSPENDED_ORG_UID, 'suspended@example.com', true),
    createEmulatorUserSession(UNVERIFIED_ORG_UID, 'unverified@example.com', false),
    createEmulatorUserSession(SUPER_ADMIN_UID, 'superadmin@example.com', true),
    createEmulatorUserSession(SUSPENDED_BOOTSTRAP_UID, BOOTSTRAP_ADMIN_EMAIL, true),
    createEmulatorUserSession(REVOKED_ORG_UID, 'revoked@example.com', true),
  ]);

  const orgToken = orgSession.idToken;
  const rivalToken = rivalSession.idToken;
  const playerToken = playerSession.idToken;
  const suspendedToken = suspendedSession.idToken;
  const unverifiedToken = unverifiedSession.idToken;
  const adminToken = adminSession.idToken;
  const suspendedBootstrapToken = suspendedBootstrapSession.idToken;
  const revokedToken = revokedSession.idToken;

  // Wait >1s so tokensValidAfterTime strictly exceeds JWT whole-second auth_time
  await new Promise((resolve) => setTimeout(resolve, 1100));
  await getAdminAuth().revokeRefreshTokens(REVOKED_ORG_UID);

  const [orgNamedClient, playerNamedClient, adminNamedClient] = await Promise.all([
    createNamedClientDb('client-org', orgSession.customToken),
    createNamedClientDb('client-player', playerSession.customToken),
    createNamedClientDb('client-admin', adminSession.customToken),
  ]);
  clientCleanups.push(orgNamedClient.cleanup, playerNamedClient.cleanup, adminNamedClient.cleanup);

  await t.test('Health check reports configured named database, security headers, and emulator mode', async () => {
    const { status, json, headers } = await apiRequest(baseUrl, 'GET', '/health');
    assert.equal(status, 200);
    assert.equal(json.projectId, PROJECT_ID);
    assert.equal(json.firestoreDatabaseId, NAMED_DB_ID);
    assert.equal(json.emulatorMode, true);
    assert.equal(headers.get('x-content-type-options'), 'nosniff');
    assert.equal(headers.get('x-frame-options'), 'DENY');
    assert.equal(headers.get('cache-control'), 'no-store');
  });

  await t.test('Firestore Phase 2 Rules strictly govern Named DB reads, client write blocks, and audit_logs hardening', async () => {
    const orgDb = orgNamedClient.db;
    const playerDb = playerNamedClient.db;
    const adminClientDb = adminNamedClient.db;

    // Public reads on published event succeed
    await assertSucceeds(getDoc(doc(playerDb, 'tournament_matches', MATCH_1_ID)));

    // Draft event reads denied for player, allowed for organizer
    await assertFails(getDoc(doc(playerDb, 'tournament_matches', 'mch_draft_1')));
    await assertFails(
      getDoc(doc(playerDb, 'tournament_advancements', advancementDocId(DRAFT_EVENT_ID, 'mch_draft_1')))
    );
    await assertFails(
      getDoc(doc(playerDb, 'tournament_slot_claims', slotClaimDocId(DRAFT_EVENT_ID, 'semi_final_1', 'A')))
    );
    await assertFails(getDoc(doc(playerDb, 'tournament_bracket_configs', DRAFT_EVENT_ID)));
    await assertSucceeds(getDoc(doc(orgDb, 'tournament_matches', 'mch_draft_1')));

    // tournament_knockout_entries: denied for player, allowed for organizer
    await assertFails(getDoc(doc(playerDb, 'tournament_knockout_entries', 'ko_draft_1')));
    await assertSucceeds(getDoc(doc(orgDb, 'tournament_knockout_entries', 'ko_draft_1')));

    // tournament_stage_team_locks: strictly server-only (denied read & write even for admin/organizer)
    await assertFails(getDoc(doc(playerDb, 'tournament_stage_team_locks', 'lock_seed_1')));
    await assertFails(getDoc(doc(orgDb, 'tournament_stage_team_locks', 'lock_seed_1')));
    await assertFails(getDoc(doc(adminClientDb, 'tournament_stage_team_locks', 'lock_seed_1')));
    await assertFails(
      setDoc(doc(adminClientDb, 'tournament_stage_team_locks', 'lock_forged'), { id: 'lock_forged' })
    );

    // Direct client writes blocked even for Organizer and Super Admin on all tournament collections
    await assertFails(
      updateDoc(doc(orgDb, 'tournament_matches', MATCH_1_ID), {
        scoreSummary: 'faisalabad shaheen 200/1 vs faisalabad tigers 10/10',
      })
    );
    await assertFails(
      setDoc(doc(adminClientDb, 'tournament_matches', 'mch_forged_admin'), {
        id: 'mch_forged_admin',
        eventId: EVENT_ID,
        organizerId: ORGANIZER_UID,
      })
    );
    await assertFails(deleteDoc(doc(orgDb, 'tournament_matches', MATCH_1_ID)));
    await assertFails(
      setDoc(doc(orgDb, 'tournament_advancements', 'adv_forged'), {
        id: 'adv_forged',
        eventId: EVENT_ID,
        organizerId: ORGANIZER_UID,
      })
    );
    await assertFails(
      setDoc(doc(orgDb, 'tournament_slot_claims', 'slot_forged'), {
        id: 'slot_forged',
        eventId: EVENT_ID,
        organizerId: ORGANIZER_UID,
      })
    );
    await assertFails(
      setDoc(doc(orgDb, 'tournament_bracket_configs', EVENT_ID), {
        id: EVENT_ID,
        eventId: EVENT_ID,
        organizerId: ORGANIZER_UID,
        bracketSize: 8,
      })
    );
    await assertFails(
      setDoc(doc(orgDb, 'tournament_knockout_entries', 'ko_forged'), {
        id: 'ko_forged',
        eventId: EVENT_ID,
        organizerId: ORGANIZER_UID,
      })
    );

    // audit_logs: forged tournament log entries rejected, non-tournament admin audit allowed, updates/deletes denied
    await assertFails(
      setDoc(doc(orgDb, 'audit_logs', 'log_forged_tourn_1'), {
        id: 'log_forged_tourn_1',
        actorUid: ORGANIZER_UID,
        action: 'tournament_advancement_confirmed',
        targetCollection: 'events',
        targetId: EVENT_ID,
        severity: 'info',
        details: 'Forged tournament action',
        createdAt: nowIso,
      })
    );
    await assertFails(
      setDoc(doc(orgDb, 'audit_logs', 'log_forged_tourn_2'), {
        id: 'log_forged_tourn_2',
        actorUid: ORGANIZER_UID,
        action: 'MANUAL_OVERRIDE',
        targetCollection: 'tournament_matches',
        targetId: MATCH_1_ID,
        severity: 'warning',
        details: 'Forged targetCollection',
        createdAt: nowIso,
      })
    );
    await assertSucceeds(
      setDoc(doc(adminClientDb, 'audit_logs', 'log_legit_admin_1'), {
        id: 'log_legit_admin_1',
        actorUid: SUPER_ADMIN_UID,
        action: 'ADMIN_EVENT_EDIT',
        targetCollection: 'events',
        targetId: EVENT_ID,
        severity: 'info',
        details: 'Legitimate non-tournament admin audit',
        createdAt: nowIso,
      })
    );
    await assertFails(
      updateDoc(doc(adminClientDb, 'audit_logs', 'log_legit_admin_1'), { details: 'tampered' })
    );
    await assertFails(deleteDoc(doc(adminClientDb, 'audit_logs', 'log_legit_admin_1')));
  });

  await t.test('Backend rejects unauthorized actors, suspended bootstrap admin, revoked tokens, standard/cancelled events, and bad CORS/JSON', async () => {
    const payload = {
      eventId: EVENT_ID,
      sourceMatchId: MATCH_1_ID,
      bracketSize: 4,
      targetSlotId: 'semi_final_1',
      targetSlotSide: 'A',
    };

    assert.equal((await apiRequest(baseUrl, 'POST', '/api/tournaments/advancements/confirm', undefined, payload)).status, 401);
    assert.equal((await apiRequest(baseUrl, 'POST', '/api/tournaments/advancements/confirm', unverifiedToken, payload)).status, 403);
    assert.equal((await apiRequest(baseUrl, 'POST', '/api/tournaments/advancements/confirm', playerToken, payload)).status, 403);
    assert.equal((await apiRequest(baseUrl, 'POST', '/api/tournaments/advancements/confirm', suspendedToken, payload)).status, 403);
    assert.equal((await apiRequest(baseUrl, 'POST', '/api/tournaments/advancements/confirm', rivalToken, payload)).status, 403);

    // Suspended bootstrap admin must be blocked with ACCOUNT_SUSPENDED
    const bootRes = await apiRequest(
      baseUrl,
      'POST',
      '/api/tournaments/advancements/confirm',
      suspendedBootstrapToken,
      payload
    );
    assert.equal(bootRes.status, 403);
    assert.equal(bootRes.json.error, 'ACCOUNT_SUSPENDED');

    // Revoked Auth token must be blocked when checkRevoked=true
    const revRes = await apiRequest(
      baseUrl,
      'POST',
      '/api/tournaments/advancements/confirm',
      revokedToken,
      payload
    );
    assert.equal(revRes.status, 401);
    assert.equal(revRes.json.error, 'TOKEN_REVOKED_OR_DISABLED');

    // Disabled Auth user must also be blocked when checkRevoked=true
    await getAdminAuth().updateUser(REVOKED_ORG_UID, { disabled: true });
    const disRes = await apiRequest(
      baseUrl,
      'POST',
      '/api/tournaments/advancements/confirm',
      revokedToken,
      payload
    );
    assert.equal(disRes.status, 401);
    assert.equal(disRes.json.error, 'TOKEN_REVOKED_OR_DISABLED');

    // Standard non-tournament event rejected
    const stdRes = await apiRequest(baseUrl, 'POST', '/api/tournaments/matches', orgToken, {
      eventId: STANDARD_EVENT_ID,
      roundName: 'Group Stage',
      matchNumber: 1,
      teamAName: 'Alpha',
      teamBName: 'Beta',
      matchDate: '2027-04-01',
      matchTime: '20:00',
      venue: 'Main Arena',
    });
    assert.equal(stdRes.status, 400);
    assert.equal(stdRes.json.error, 'NOT_A_TOURNAMENT_EVENT');

    // Cancelled event rejected
    const cancRes = await apiRequest(baseUrl, 'POST', '/api/tournaments/matches', orgToken, {
      eventId: CANCELLED_EVENT_ID,
      roundName: 'Group Stage',
      matchNumber: 1,
      teamAName: 'Alpha',
      teamBName: 'Beta',
      matchDate: '2027-04-05',
      matchTime: '16:00',
      venue: 'City Ground',
    });
    assert.equal(cancRes.status, 409);
    assert.equal(cancRes.json.error, 'EVENT_NOT_MUTABLE');

    // CORS preflight checks
    const badCors = await apiRequest(baseUrl, 'OPTIONS', '/api/tournaments/matches', undefined, undefined, {
      Origin: 'https://evil.example.com',
    });
    assert.equal(badCors.status, 403);
    assert.equal(badCors.json.error, 'ORIGIN_NOT_ALLOWED');

    const okCors = await apiRequest(baseUrl, 'OPTIONS', '/api/tournaments/matches', undefined, undefined, {
      Origin: 'https://ais-dev-b2y4lozaaaablejnncvtt3-946695847969.asia-northeast1.run.app',
    });
    assert.equal(okCors.status, 204);
    assert.equal(
      okCors.headers.get('access-control-allow-origin'),
      'https://ais-dev-b2y4lozaaaablejnncvtt3-946695847969.asia-northeast1.run.app'
    );

    // Malformed JSON body & invalid field type
    const badJson = await apiRequest(baseUrl, 'POST', '/api/tournaments/advancements/confirm', orgToken, '{broken', {
      'Content-Type': 'application/json',
    });
    assert.equal(badJson.status, 400);
    assert.equal(badJson.json.error, 'INVALID_JSON_BODY');

    const badType = await apiRequest(baseUrl, 'POST', '/api/tournaments/advancements/confirm', orgToken, {
      ...payload,
      bracketSize: '4',
    });
    assert.equal(badType.status, 400);
    assert.equal(badType.json.error, 'INVALID_BRACKET_SIZE');
  });

  await t.test('Backend verifies Match #1 legacy score, blocks non-decisive results, and protects confirmed advancements', async () => {
    const wrongClaim = await apiRequest(baseUrl, 'POST', '/api/tournaments/advancements/confirm', orgToken, {
      eventId: EVENT_ID,
      sourceMatchId: MATCH_1_ID,
      bracketSize: 4,
      targetSlotId: 'semi_final_1',
      targetSlotSide: 'A',
      expectedWinnerTeamName: 'faisalabad shaheen',
    });
    assert.equal(wrongClaim.status, 409);
    assert.equal(wrongClaim.json.error, 'WINNER_MISMATCH');

    const ok = await apiRequest(baseUrl, 'POST', '/api/tournaments/advancements/confirm', orgToken, {
      eventId: EVENT_ID,
      sourceMatchId: MATCH_1_ID,
      bracketSize: 4,
      targetSlotId: 'semi_final_1',
      targetSlotSide: 'A',
      expectedWinnerTeamName: 'faisalabad tigers',
    });
    assert.equal(ok.status, 200);
    assert.equal(ok.json.winnerTeamName, 'faisalabad tigers');
    assert.equal(ok.json.targetSlotId, 'semi_final_1');
    assert.equal(ok.json.targetSlotSide, 'A');

    // Match #1 remains completely untouched
    const match1After = (await adminDb.collection('tournament_matches').doc(MATCH_1_ID).get()).data();
    assert.equal(match1After.scoreSummary, 'faisalabad tigers 180/5 vs faisalabad shaheen 175/8');
    assert.equal(match1After.status, 'completed');

    // Per-stage lock document created
    const lockSnap = await adminDb
      .collection('tournament_stage_team_locks')
      .doc(stageTeamLockDocId(EVENT_ID, 'semi_final', 'faisalabad tigers'))
      .get();
    assert.equal(lockSnap.exists, true);
    assert.equal(lockSnap.data()?.status, 'claimed');

    // Duplicate advancement from same source match rejected
    const dup = await apiRequest(baseUrl, 'POST', '/api/tournaments/advancements/confirm', orgToken, {
      eventId: EVENT_ID,
      sourceMatchId: MATCH_1_ID,
      bracketSize: 4,
      targetSlotId: 'semi_final_1',
      targetSlotSide: 'B',
    });
    assert.equal(dup.status, 409);
    assert.equal(dup.json.error, 'DUPLICATE_ADVANCEMENT');

    // Same team winning another group match cannot claim a second slot in the same round
    const mTigers2 = await apiRequest(baseUrl, 'POST', '/api/tournaments/matches', orgToken, {
      eventId: EVENT_ID,
      roundName: 'Group Stage',
      matchNumber: 10,
      teamAName: 'faisalabad tigers',
      teamBName: 'Rawalpindi Hawks',
      matchDate: '2027-02-18',
      matchTime: '15:00',
      venue: 'Iqbal Stadium',
      status: 'completed',
      scoreSummary: 'faisalabad tigers 170/4 vs Rawalpindi Hawks 150/9',
    });
    assert.equal(mTigers2.status, 201);

    const doubleRoundClaim = await apiRequest(baseUrl, 'POST', '/api/tournaments/advancements/confirm', orgToken, {
      eventId: EVENT_ID,
      sourceMatchId: String(mTigers2.json.id),
      bracketSize: 4,
      targetSlotId: 'semi_final_2',
      targetSlotSide: 'A',
    });
    assert.equal(doubleRoundClaim.status, 409);
    assert.equal(doubleRoundClaim.json.error, 'TEAM_ALREADY_ADVANCED_IN_ROUND');

    // Clean up extra completed match
    assert.equal(
      (await apiRequest(baseUrl, 'DELETE', `/api/tournaments/matches/${mTigers2.json.id}?eventId=${EVENT_ID}`, orgToken)).status,
      200
    );

    // Tied / live match cannot advance
    const tiedMatch = await apiRequest(baseUrl, 'POST', '/api/tournaments/matches', orgToken, {
      eventId: EVENT_ID,
      roundName: 'Group Stage',
      matchNumber: 11,
      teamAName: 'Islamabad United',
      teamBName: 'Peshawar Zalmi',
      matchDate: '2027-02-18',
      matchTime: '19:00',
      venue: 'Iqbal Stadium',
      status: 'completed',
      scoreSummary: 'Islamabad United 160/6 vs Peshawar Zalmi 160/8',
    });
    assert.equal(tiedMatch.status, 201);
    const tiedAdv = await apiRequest(baseUrl, 'POST', '/api/tournaments/advancements/confirm', orgToken, {
      eventId: EVENT_ID,
      sourceMatchId: String(tiedMatch.json.id),
      bracketSize: 4,
      targetSlotId: 'semi_final_2',
      targetSlotSide: 'A',
    });
    assert.equal(tiedAdv.status, 400);
    assert.equal(tiedAdv.json.error, 'MATCH_WINNER_UNVERIFIED');

    // Editing or deleting Match #1 while advancement is confirmed is blocked
    const editLocked = await apiRequest(baseUrl, 'PATCH', `/api/tournaments/matches/${MATCH_1_ID}`, orgToken, {
      eventId: EVENT_ID,
      scoreSummary: 'faisalabad shaheen 220/2 vs faisalabad tigers 120/9',
    });
    assert.equal(editLocked.status, 409);
    assert.equal(editLocked.json.error, 'SOURCE_MATCH_LOCKED');

    const deleteLocked = await apiRequest(
      baseUrl,
      'DELETE',
      `/api/tournaments/matches/${MATCH_1_ID}?eventId=${EVENT_ID}`,
      orgToken
    );
    assert.equal(deleteLocked.status, 409);
    assert.equal(deleteLocked.json.error, 'SOURCE_MATCH_LOCKED');
  });

  await t.test('Concurrent slot claims, slot-claim validation on SF1 scheduling, and comprehensive reversal locks work', async () => {
    const m2 = await apiRequest(baseUrl, 'POST', '/api/tournaments/matches', orgToken, {
      eventId: EVENT_ID,
      roundName: 'Group Stage',
      matchNumber: 2,
      teamAName: 'Lahore Lions',
      teamBName: 'Multan Sultans',
      matchDate: '2027-02-16',
      matchTime: '15:00',
      venue: 'Iqbal Stadium',
      status: 'completed',
      scoreSummary: 'Lahore Lions 3 - 1 Multan Sultans',
    });
    assert.equal(m2.status, 201);

    const m3 = await apiRequest(baseUrl, 'POST', '/api/tournaments/matches', orgToken, {
      eventId: EVENT_ID,
      roundName: 'Group Stage',
      matchNumber: 3,
      teamAName: 'Karachi Kings',
      teamBName: 'Quetta Gladiators',
      matchDate: '2027-02-17',
      matchTime: '15:00',
      venue: 'Iqbal Stadium',
      status: 'completed',
      scoreSummary: 'Karachi Kings 192/4 vs Quetta Gladiators 170/8',
    });
    assert.equal(m3.status, 201);

    // Concurrent race for the SAME slot semi_final_1 side B
    const [race1, race2] = await Promise.all([
      apiRequest(baseUrl, 'POST', '/api/tournaments/advancements/confirm', orgToken, {
        eventId: EVENT_ID,
        sourceMatchId: String(m2.json.id),
        bracketSize: 4,
        targetSlotId: 'semi_final_1',
        targetSlotSide: 'B',
      }),
      apiRequest(baseUrl, 'POST', '/api/tournaments/advancements/confirm', orgToken, {
        eventId: EVENT_ID,
        sourceMatchId: String(m3.json.id),
        bracketSize: 4,
        targetSlotId: 'semi_final_1',
        targetSlotSide: 'B',
      }),
    ]);

    const statuses = [race1.status, race2.status].sort((a, b) => a - b);
    assert.deepEqual(statuses, [200, 409]);

    const raceWinnerName = race1.status === 200 ? 'Lahore Lions' : 'Karachi Kings';
    const raceLoserName = race1.status === 200 ? 'Karachi Kings' : 'Lahore Lions';
    const loserMatchId = String(race1.status === 200 ? m3.json.id : m2.json.id);

    // Bracket size change after pinning to 4 is blocked
    const wrongSize = await apiRequest(baseUrl, 'POST', '/api/tournaments/advancements/confirm', orgToken, {
      eventId: EVENT_ID,
      sourceMatchId: loserMatchId,
      bracketSize: 8,
      targetSlotId: 'quarter_final_1',
      targetSlotSide: 'A',
    });
    assert.equal(wrongSize.status, 409);
    assert.equal(wrongSize.json.error, 'BRACKET_SIZE_LOCKED');

    // Attempting to schedule SF1 with the unclaimed team must fail with SLOT_CLAIM_MISMATCH
    const badSf1 = await apiRequest(baseUrl, 'POST', '/api/tournaments/matches', orgToken, {
      eventId: EVENT_ID,
      roundName: 'Semi-Final',
      matchNumber: 1,
      teamAName: 'faisalabad tigers',
      teamBName: raceLoserName,
      matchDate: '2027-02-20',
      matchTime: '19:00',
      venue: 'Iqbal Stadium',
      status: 'scheduled',
      bracketSlotId: 'semi_final_1',
    });
    assert.equal(badSf1.status, 409);
    assert.equal(badSf1.json.error, 'SLOT_CLAIM_MISMATCH');

    // Valid SF1 scheduling auto-binds bracketSlotId and creates knockout entry locks
    const sf1 = await apiRequest(baseUrl, 'POST', '/api/tournaments/matches', orgToken, {
      eventId: EVENT_ID,
      roundName: 'Semi-Final',
      matchNumber: 1,
      teamAName: 'faisalabad tigers',
      teamBName: raceWinnerName,
      matchDate: '2027-02-20',
      matchTime: '19:00',
      venue: 'Iqbal Stadium',
      status: 'scheduled',
    });
    assert.equal(sf1.status, 201);
    assert.equal(sf1.json.bracketSlotId, 'semi_final_1');

    // Knockout identity immutable check
    const mutateSf1 = await apiRequest(baseUrl, 'PATCH', `/api/tournaments/matches/${sf1.json.id}`, orgToken, {
      eventId: EVENT_ID,
      teamBName: raceLoserName,
    });
    assert.equal(mutateSf1.status, 400);
    assert.equal(mutateSf1.json.error, 'KNOCKOUT_IDENTITY_IMMUTABLE');

    // Reversing Match #1 while SF1 is active must be blocked
    const blockedReverse = await apiRequest(baseUrl, 'POST', '/api/tournaments/advancements/reverse', orgToken, {
      eventId: EVENT_ID,
      sourceMatchId: MATCH_1_ID,
      reason: 'Testing downstream lock',
    });
    assert.equal(blockedReverse.status, 409);

    // Cancel SF1 -> reversal still blocked if a legacy downstream fixture (even skip-round Final without knockout_entry doc) exists
    const cancelSf1 = await apiRequest(baseUrl, 'PATCH', `/api/tournaments/matches/${sf1.json.id}`, adminToken, {
      eventId: EVENT_ID,
      status: 'cancelled',
    });
    assert.equal(cancelSf1.status, 200);

    await adminDb.collection('tournament_matches').doc('mch_legacy_skip_final').set({
      id: 'mch_legacy_skip_final',
      eventId: EVENT_ID,
      organizerId: ORGANIZER_UID,
      roundName: 'Final',
      matchNumber: 1,
      teamAId: 'faisalabad_tigers',
      teamAName: 'faisalabad tigers',
      teamBId: 'tbd',
      teamBName: 'TBD Opponent',
      matchDate: '2027-02-25',
      matchTime: '19:00',
      venue: 'Iqbal Stadium',
      status: 'scheduled',
      createdAt: nowIso,
      updatedAt: nowIso,
    });

    const blockedByLegacyFinal = await apiRequest(
      baseUrl,
      'POST',
      '/api/tournaments/advancements/reverse',
      adminToken,
      {
        eventId: EVENT_ID,
        sourceMatchId: MATCH_1_ID,
        reason: 'Should be blocked by pre-migration legacy Final fixture',
      }
    );
    assert.equal(blockedByLegacyFinal.status, 409);
    assert.equal(blockedByLegacyFinal.json.error, 'DOWNSTREAM_MATCH_EXISTS');

    await adminDb.collection('tournament_matches').doc('mch_legacy_skip_final').delete();

    // Now reversal succeeds and releases stage lock
    const reverseOk = await apiRequest(baseUrl, 'POST', '/api/tournaments/advancements/reverse', adminToken, {
      eventId: EVENT_ID,
      sourceMatchId: MATCH_1_ID,
      reason: 'Downstream fixtures cleared',
    });
    assert.equal(reverseOk.status, 200);
    assert.equal(reverseOk.json.status, 'reversed');

    const lockAfterReverse = await adminDb
      .collection('tournament_stage_team_locks')
      .doc(stageTeamLockDocId(EVENT_ID, 'semi_final', 'faisalabad tigers'))
      .get();
    assert.equal(lockAfterReverse.data()?.status, 'released');

    // Re-advancement after reversal succeeds
    const reAdvance = await apiRequest(baseUrl, 'POST', '/api/tournaments/advancements/confirm', orgToken, {
      eventId: EVENT_ID,
      sourceMatchId: MATCH_1_ID,
      bracketSize: 4,
      targetSlotId: 'semi_final_1',
      targetSlotSide: 'A',
    });
    assert.equal(reAdvance.status, 200);
  });

  await t.test('8-team knockout progression (Super Over, Penalties, sourceSlotNumber validation, Final terminal check)', async () => {
    const g1 = await apiRequest(baseUrl, 'POST', '/api/tournaments/matches', orgToken, {
      eventId: EIGHT_TEAM_EVENT_ID,
      roundName: 'Group Stage',
      matchNumber: 1,
      teamAName: 'Team A',
      teamBName: 'Team B',
      matchDate: '2027-05-01',
      matchTime: '14:00',
      venue: 'Gaddafi Stadium',
      status: 'completed',
      scoreSummary: 'Team A 155/6 vs Team B 155/8 (Team A won Super Over)',
    });
    assert.equal(g1.status, 201);

    const g2 = await apiRequest(baseUrl, 'POST', '/api/tournaments/matches', orgToken, {
      eventId: EIGHT_TEAM_EVENT_ID,
      roundName: 'Group Stage',
      matchNumber: 2,
      teamAName: 'Team C',
      teamBName: 'Team D',
      matchDate: '2027-05-01',
      matchTime: '18:00',
      venue: 'Gaddafi Stadium',
      status: 'completed',
      scoreSummary: 'Team C 1 - 1 Team D (Team D won on penalties)',
    });
    assert.equal(g2.status, 201);

    // Advance into Quarter-Final #2 Side A and Side B
    const advG1 = await apiRequest(baseUrl, 'POST', '/api/tournaments/advancements/confirm', orgToken, {
      eventId: EIGHT_TEAM_EVENT_ID,
      sourceMatchId: String(g1.json.id),
      bracketSize: 8,
      targetSlotId: 'quarter_final_2',
      targetSlotSide: 'A',
    });
    assert.equal(advG1.status, 200);
    assert.equal(advG1.json.tieBreakerMethod, 'super_over');

    const advG2 = await apiRequest(baseUrl, 'POST', '/api/tournaments/advancements/confirm', orgToken, {
      eventId: EIGHT_TEAM_EVENT_ID,
      sourceMatchId: String(g2.json.id),
      bracketSize: 8,
      targetSlotId: 'quarter_final_2',
      targetSlotSide: 'B',
    });
    assert.equal(advG2.status, 200);
    assert.equal(advG2.json.tieBreakerMethod, 'penalties');
    assert.equal(advG2.json.winnerTeamName, 'Team D');

    // Create QF match with matchNumber=5 (unequal to slot #2), auto-bound to quarter_final_2
    const qf2 = await apiRequest(baseUrl, 'POST', '/api/tournaments/matches', orgToken, {
      eventId: EIGHT_TEAM_EVENT_ID,
      roundName: 'Quarter-Final',
      matchNumber: 5,
      teamAName: 'Team A',
      teamBName: 'Team D',
      matchDate: '2027-05-03',
      matchTime: '19:00',
      venue: 'Gaddafi Stadium',
      status: 'completed',
      scoreSummary: 'Team A 190/3 vs Team D 165/9',
    });
    assert.equal(qf2.status, 201);
    assert.equal(qf2.json.bracketSlotId, 'quarter_final_2');

    // Spoofing sourceSlotNumber=1 on quarter_final_2 must fail with INVALID_SOURCE_SLOT
    const spoofedSlot = await apiRequest(baseUrl, 'POST', '/api/tournaments/advancements/confirm', orgToken, {
      eventId: EIGHT_TEAM_EVENT_ID,
      sourceMatchId: String(qf2.json.id),
      bracketSize: 8,
      sourceSlotNumber: 1,
    });
    assert.equal(spoofedSlot.status, 409);
    assert.equal(spoofedSlot.json.error, 'INVALID_SOURCE_SLOT');

    // Advancing QF2 without sourceSlotNumber derives slot 2 -> semi_final_1 Side B!
    const advQf2 = await apiRequest(baseUrl, 'POST', '/api/tournaments/advancements/confirm', orgToken, {
      eventId: EIGHT_TEAM_EVENT_ID,
      sourceMatchId: String(qf2.json.id),
      bracketSize: 8,
    });
    assert.equal(advQf2.status, 200);
    assert.equal(advQf2.json.sourceSlotNumber, 2);
    assert.equal(advQf2.json.targetSlotId, 'semi_final_1');
    assert.equal(advQf2.json.targetSlotSide, 'B');

    // Confirm Final match cannot advance further
    const finMatch = await adminDb.collection('tournament_matches').doc('mch_8t_final').set({
      id: 'mch_8t_final',
      eventId: EIGHT_TEAM_EVENT_ID,
      organizerId: ORGANIZER_UID,
      roundName: 'Final',
      matchNumber: 1,
      teamAId: 'team_a',
      teamAName: 'Team A',
      teamBId: 'team_x',
      teamBName: 'Team X',
      matchDate: '2027-05-10',
      matchTime: '20:00',
      venue: 'Gaddafi Stadium',
      status: 'completed',
      scoreSummary: 'Team A 200/4 vs Team X 180/9',
      bracketSlotId: 'final_1',
      createdAt: nowIso,
      updatedAt: nowIso,
    });
    void finMatch;

    const advFinal = await apiRequest(baseUrl, 'POST', '/api/tournaments/advancements/confirm', orgToken, {
      eventId: EIGHT_TEAM_EVENT_ID,
      sourceMatchId: 'mch_8t_final',
      bracketSize: 8,
    });
    assert.equal(advFinal.status, 400);
    assert.equal(advFinal.json.error, 'INVALID_BRACKET_TRANSITION');
  });

  await t.test('Rate limiter enforces 429 RATE_LIMIT_EXCEEDED with Retry-After header and audit logs persist in Named DB', async () => {
    const throttledApp = createTournamentBackendApp({ ipRateLimitMax: 2, uidRateLimitMax: 2, rateLimitWindowMs: 30_000 });
    const tServer = await new Promise((resolve) => {
      const s = throttledApp.listen(0, '127.0.0.1', () => resolve(s));
    });
    try {
      const tUrl = `http://127.0.0.1:${tServer.address().port}`;
      const r1 = await apiRequest(tUrl, 'POST', '/api/tournaments/advancements/confirm', undefined, {});
      const r2 = await apiRequest(tUrl, 'POST', '/api/tournaments/advancements/confirm', undefined, {});
      const r3 = await apiRequest(tUrl, 'POST', '/api/tournaments/advancements/confirm', undefined, {});
      assert.equal(r1.status, 401);
      assert.equal(r2.status, 401);
      assert.equal(r3.status, 429);
      assert.equal(r3.json.error, 'RATE_LIMIT_EXCEEDED');
      assert.ok(Number(r3.headers.get('retry-after')) >= 1);
    } finally {
      await new Promise((resolve) => tServer.close(() => resolve()));
    }

    const auditLogs = await adminDb.collection('audit_logs').get();
    assert.ok(auditLogs.size >= 8);
    // Also test list query on named client DB
    const publicMatches = await assertSucceeds(
      getDocs(query(collection(playerNamedClient.db, 'tournament_matches'), where('eventId', '==', EVENT_ID)))
    );
    assert.ok(publicMatches.size >= 1);
  });

  await t.test('Frontend API client (tournamentBackendApi.ts) executes end-to-end match CRUD, advancement, lock, and reversal against Named DB while direct client writes stay blocked', async () => {
    const orgDeps = {
      baseUrl,
      getIdToken: async () => orgToken,
    };
    const adminDeps = {
      baseUrl,
      getIdToken: async () => adminToken,
    };

    const created = await createTournamentMatchViaBackend(
      {
        eventId: EIGHT_TEAM_EVENT_ID,
        roundName: 'Group Stage',
        matchNumber: 20,
        teamAName: 'Frontend E2E Alpha',
        teamBName: 'Frontend E2E Beta',
        matchDate: '2027-05-06',
        matchTime: '16:00',
        venue: 'Gaddafi Stadium',
        status: 'scheduled',
      },
      orgDeps
    );
    assert.ok(created.id.startsWith('mch_'));

    // Direct client SDK write on this newly created match is strictly denied by firestore.phase2.rules
    await assertFails(
      updateDoc(doc(orgNamedClient.db, 'tournament_matches', created.id), {
        status: 'completed',
        scoreSummary: 'Frontend E2E Beta 99 - 0 Frontend E2E Alpha',
      })
    );

    // Backend PATCH update succeeds and preserves score via real-time readable Named DB
    const updated = await updateTournamentMatchViaBackend(
      EIGHT_TEAM_EVENT_ID,
      created.id,
      {
        status: 'completed',
        scoreSummary: 'Frontend E2E Alpha 180/4 vs Frontend E2E Beta 165/9',
      },
      orgDeps
    );
    assert.equal(updated.status, 'completed');

    const readableSnap = await assertSucceeds(
      getDoc(doc(playerNamedClient.db, 'tournament_matches', created.id))
    );
    assert.equal(readableSnap.exists(), true);
    assert.equal(
      readableSnap.data()?.scoreSummary,
      'Frontend E2E Alpha 180/4 vs Frontend E2E Beta 165/9'
    );

    // Confirm advancement through frontend API client
    const adv = await confirmWinnerAdvancementViaBackend(
      {
        eventId: EIGHT_TEAM_EVENT_ID,
        sourceMatchId: created.id,
        bracketSize: 8,
        targetSlotId: 'quarter_final_4',
        targetSlotSide: 'A',
        expectedWinnerTeamName: 'Frontend E2E Alpha',
      },
      orgDeps
    );
    assert.equal(adv.targetSlotId, 'quarter_final_4');
    assert.equal(adv.targetSlotSide, 'A');

    // Locked match edit via frontend API returns SOURCE_MATCH_LOCKED
    await assert.rejects(
      () =>
        updateTournamentMatchViaBackend(
          EIGHT_TEAM_EVENT_ID,
          created.id,
          { notes: 'Tampered while locked' },
          orgDeps
        ),
      (err) => err instanceof TournamentBackendError && err.code === 'SOURCE_MATCH_LOCKED'
    );

    // Super Admin reverses advancement and deletes match through frontend API client
    const reversed = await reverseWinnerAdvancementViaBackend(
      {
        eventId: EIGHT_TEAM_EVENT_ID,
        sourceMatchId: created.id,
        reason: 'E2E cleanup test',
      },
      adminDeps
    );
    assert.equal(reversed.status, 'reversed');
    assert.equal(
      reversed.slotClaimId,
      slotClaimDocId(EIGHT_TEAM_EVENT_ID, 'quarter_final_4', 'A')
    );

    const deleted = await deleteTournamentMatchViaBackend(
      EIGHT_TEAM_EVENT_ID,
      created.id,
      adminDeps
    );
    assert.equal(deleted.deleted, true);

    const deletedSnap = await getDoc(doc(playerNamedClient.db, 'tournament_matches', created.id));
    assert.equal(deletedSnap.exists(), false);
  });

  await t.test('Built production bundle (dist-backend/index.mjs) runs with isolated backend/node_modules, sanitized config, Emulator mode, and SIGTERM shutdown', async () => {
    const bundleSrc = path.resolve(process.cwd(), 'dist-backend/index.mjs');
    if (!fs.existsSync(bundleSrc)) {
      execFileSync('npm', ['run', 'backend:build'], { cwd: process.cwd(), stdio: 'pipe' });
    }
    const backendNodeModules = path.resolve(process.cwd(), 'backend/node_modules');
    if (!fs.existsSync(backendNodeModules)) {
      execFileSync('npm', ['ci', '--omit=dev', '--no-audit', '--no-fund'], {
        cwd: path.resolve(process.cwd(), 'backend'),
        stdio: 'pipe',
      });
    }

    const freePort = await new Promise((resolve, reject) => {
      const srv = net.createServer();
      srv.once('error', reject);
      srv.listen(0, '127.0.0.1', () => {
        const addr = srv.address();
        const portNum = typeof addr === 'object' && addr ? addr.port : 0;
        srv.close(() => resolve(portNum));
      });
    });

    const stageDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gtp-backend-container-'));
    let child = null;
    try {
      fs.mkdirSync(path.join(stageDir, 'dist-backend'), { recursive: true });
      fs.copyFileSync(bundleSrc, path.join(stageDir, 'dist-backend/index.mjs'));
      fs.writeFileSync(
        path.join(stageDir, 'firebase-applet-config.json'),
        JSON.stringify({ projectId: PROJECT_ID, firestoreDatabaseId: NAMED_DB_ID }, null, 2)
      );
      fs.symlinkSync(backendNodeModules, path.join(stageDir, 'node_modules'), 'dir');

      const childLogs = [];
      child = spawn(process.execPath, ['dist-backend/index.mjs'], {
        cwd: stageDir,
        env: {
          PATH: process.env.PATH || '',
          NODE_ENV: 'production',
          PORT: String(freePort),
          FIRESTORE_EMULATOR_HOST: process.env.FIRESTORE_EMULATOR_HOST,
          FIREBASE_AUTH_EMULATOR_HOST: process.env.FIREBASE_AUTH_EMULATOR_HOST,
        },
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      child.stdout.on('data', (chunk) => childLogs.push(chunk.toString()));
      child.stderr.on('data', (chunk) => childLogs.push(chunk.toString()));

      const bundleUrl = `http://127.0.0.1:${freePort}`;
      let healthRes = null;
      for (let attempt = 0; attempt < 40; attempt += 1) {
        try {
          const probe = await apiRequest(bundleUrl, 'GET', '/health');
          if (probe.status === 200) {
            healthRes = probe;
            break;
          }
        } catch {
          // Wait until bundled server binds port
        }
        await new Promise((resolve) => setTimeout(resolve, 100));
      }

      assert.ok(healthRes, `Bundled server failed /health startup. Logs:\n${childLogs.join('')}`);
      assert.equal(healthRes.json.status, 'ok');
      assert.equal(healthRes.json.projectId, PROJECT_ID);
      assert.equal(healthRes.json.firestoreDatabaseId, NAMED_DB_ID);
      assert.equal(healthRes.json.emulatorMode, true);
      assert.equal(healthRes.json.authEmulatorMode, true);

      // Verify Bearer authentication + Named DB tournament write through built production bundle
      const unauth = await apiRequest(bundleUrl, 'POST', '/api/tournaments/matches', undefined, {
        eventId: EIGHT_TEAM_EVENT_ID,
      });
      assert.equal(unauth.status, 401);

      const created = await apiRequest(bundleUrl, 'POST', '/api/tournaments/matches', orgToken, {
        eventId: EIGHT_TEAM_EVENT_ID,
        roundName: 'Group Stage',
        matchNumber: 21,
        teamAName: 'Container Alpha',
        teamBName: 'Container Beta',
        matchDate: '2027-05-07',
        matchTime: '17:00',
        venue: 'Gaddafi Stadium',
        status: 'scheduled',
      });
      assert.equal(created.status, 201);

      const removed = await apiRequest(
        bundleUrl,
        'DELETE',
        `/api/tournaments/matches/${created.json.id}?eventId=${EIGHT_TEAM_EVENT_ID}`,
        adminToken
      );
      assert.equal(removed.status, 200);

      // Graceful SIGTERM must exit cleanly with code 0
      const exitResult = await new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('Bundled server SIGTERM timed out')), 5000);
        child.once('exit', (code, signal) => {
          clearTimeout(timer);
          resolve({ code, signal });
        });
        child.kill('SIGTERM');
      });
      assert.equal(exitResult.code, 0);
      assert.equal(exitResult.signal, null);
      child = null;
    } finally {
      if (child && !child.killed) {
        child.kill('SIGKILL');
      }
      fs.rmSync(stageDir, { recursive: true, force: true });
    }
  });

  await t.test('Event update rules enforce 40-key Super Admin edits, organizer limits, unauthorized blocks, immutable & shadow fields', async () => {
    // Replace SUSPENDED_BOOTSTRAP_UID with REAL_SUPER_ADMIN_UID in Auth Emulator (unique email constraint)
    await getAdminAuth().deleteUser(SUSPENDED_BOOTSTRAP_UID);
    const realSuperAdminSession = await createEmulatorUserSession(
      REAL_SUPER_ADMIN_UID,
      BOOTSTRAP_ADMIN_EMAIL,
      true
    );

    const [realAdminClient, rivalClient, suspendedClient, unverifiedClient] = await Promise.all([
      createNamedClientDb('client-real-super-admin', realSuperAdminSession.customToken),
      createNamedClientDb('client-rival-org', rivalSession.customToken),
      createNamedClientDb('client-suspended-org', suspendedSession.customToken),
      createNamedClientDb('client-unverified-org', unverifiedSession.customToken),
    ]);
    clientCleanups.push(
      realAdminClient.cleanup,
      rivalClient.cleanup,
      suspendedClient.cleanup,
      unverifiedClient.cleanup
    );

    const realAdminDb = realAdminClient.db;
    const nonBootAdminDb = adminNamedClient.db;
    const orgDb = orgNamedClient.db;
    const playerDb = playerNamedClient.db;
    const rivalDb = rivalClient.db;
    const suspendedDb = suspendedClient.db;
    const unverifiedDb = unverifiedClient.db;

    const fullEventRef = (dbInstance) => doc(dbInstance, 'events', FULL_LEGACY_EVENT_ID);
    const orgEventRef = (dbInstance) => doc(dbInstance, 'events', EVENT_ID);
    const festivalUpgradeRef = (dbInstance) => doc(dbInstance, 'events', LEGACY_FESTIVAL_EVENT_ID);

    // 1. Real Super Admin (ty6YlV721BeiPvMafoULTUq5oDS2 / www.mabsharsound@gmail.com) on 40-key event
    await assertSucceeds(
      updateDoc(fullEventRef(realAdminDb), { status: 'paused', updatedAt: '2026-12-17T01:00:00.000Z' })
    );
    await assertSucceeds(
      updateDoc(fullEventRef(realAdminDb), {
        status: 'published',
        featured: true,
        trending: true,
        organizerName: 'Mubashar Sound & Electronics (Verified)',
        updatedAt: '2026-12-17T01:01:00.000Z',
      })
    );
    // Full multi-field Admin Edit including all 7 tournamentMeta subkeys
    await assertSucceeds(
      updateDoc(fullEventRef(realAdminDb), {
        title: 'Faisalabad International Cricket Tournament 2027 - Updated',
        shortDescription: 'Updated official international T20 championship.',
        description: 'Updated full description verified under the 1,000-expression Firestore rules limit.',
        venue: 'Iqbal Stadium Faisalabad',
        city: 'Faisalabad',
        country: 'PK',
        eventDate: '2027-02-16',
        eventTime: '16:00',
        doorsOpenTime: '14:00',
        saleStartDate: '2026-12-02',
        saleEndDate: '2027-02-16',
        baseCurrency: 'PKR',
        basePrice: 750,
        totalQuantity: 1200,
        refundPolicy: 'flexible',
        minimumAge: 10,
        ageRestrictionNote: 'Updated age restriction note.',
        contactEmail: 'admin@globalticketpro.example',
        contactPhone: '+923009876543',
        contactWebsite: 'https://globalticketpro.example/fsd2027',
        taxRatePct: 7,
        licenseCode: 'LIC-FSD-2027-02',
        posterUrl: 'https://example.com/posters/fsd-2027-v2.jpg',
        galleryUrls: ['https://example.com/gallery/2.jpg'],
        participatingTeams: ['faisalabad tigers', 'faisalabad shaheen', 'lahore lions'],
        highlights: ['Floodlit matches', 'Live HD stream', 'VIP Lounge'],
        tournamentMeta: {
          tournamentName: 'Faisalabad International T20 2027',
          gameOrSport: 'Cricket',
          registrationDeadline: '2027-02-05',
          matchSchedule: 'Updated schedule: Feb 16-26, 2027.',
          tournamentRulesSummary: 'Updated ICC T20 rules summary.',
          prizePool: 'PKR 6,000,000',
          entryFeeNote: 'Includes practice kit and match passes.',
        },
        updatedAt: '2026-12-17T01:02:00.000Z',
      })
    );
    // Legacy festivalMeta deleteField() upgrade succeeds
    await assertSucceeds(
      updateDoc(festivalUpgradeRef(realAdminDb), {
        eventFormat: 'tournament',
        festivalMeta: deleteField(),
        updatedAt: '2026-12-17T01:03:00.000Z',
      })
    );
    // Super Admin audit_logs for event actions succeed
    for (const [logId, action] of [
      ['log_sa_status_1', 'ADMIN_EVENT_STATUS'],
      ['log_sa_edit_1', 'ADMIN_EVENT_EDIT'],
      ['log_sa_fix_1', 'ADMIN_FIX_FAISALABAD_EVENT'],
    ]) {
      await assertSucceeds(
        setDoc(doc(realAdminDb, 'audit_logs', logId), {
          id: logId,
          actorUid: REAL_SUPER_ADMIN_UID,
          action,
          targetCollection: 'events',
          targetId: FULL_LEGACY_EVENT_ID,
          severity: 'info',
          details: `Verified ${action} on ${FULL_LEGACY_EVENT_ID}`,
          createdAt: nowIso,
        })
      );
    }

    // 2. Non-bootstrap Super Admin (exercises isEventNonBootUpdate) on 40-key event
    await assertSucceeds(
      updateDoc(fullEventRef(nonBootAdminDb), {
        status: 'paused',
        featured: false,
        updatedAt: '2026-12-17T01:04:00.000Z',
      })
    );
    await assertSucceeds(
      updateDoc(fullEventRef(nonBootAdminDb), {
        status: 'published',
        updatedAt: '2026-12-17T01:05:00.000Z',
      })
    );

    // 3. Approved Organizer owner: allowed edits succeed; restricted admin-only fields fail
    await assertSucceeds(
      updateDoc(orgEventRef(orgDb), {
        venue: 'Iqbal Stadium Main Ground',
        updatedAt: '2026-12-17T01:06:00.000Z',
      })
    );
    for (const restrictedPatch of [
      { organizerName: 'Spoofed Org Name', updatedAt: '2026-12-17T01:07:00.000Z' },
      { featured: true, updatedAt: '2026-12-17T01:07:00.000Z' },
      { trending: true, updatedAt: '2026-12-17T01:07:00.000Z' },
      { soldQuantity: 5, updatedAt: '2026-12-17T01:07:00.000Z' },
      { ratingAvg: 5, updatedAt: '2026-12-17T01:07:00.000Z' },
      { reviewCount: 99, updatedAt: '2026-12-17T01:07:00.000Z' },
    ]) {
      await assertFails(updateDoc(orgEventRef(orgDb), restrictedPatch));
    }

    // 4. Unauthorized actors strictly denied
    await assertFails(
      updateDoc(fullEventRef(playerDb), { title: 'Player Hacked Title', updatedAt: nowIso })
    );
    await assertFails(
      updateDoc(fullEventRef(rivalDb), { status: 'cancelled', updatedAt: nowIso })
    );
    await assertFails(
      updateDoc(orgEventRef(rivalDb), { status: 'cancelled', updatedAt: nowIso })
    );
    await assertFails(
      updateDoc(fullEventRef(suspendedDb), { status: 'cancelled', updatedAt: nowIso })
    );
    await assertFails(
      updateDoc(fullEventRef(unverifiedDb), { status: 'paused', updatedAt: nowIso })
    );
    await assertFails(
      setDoc(doc(unverifiedDb, 'audit_logs', 'log_unverified_denied'), {
        id: 'log_unverified_denied',
        actorUid: UNVERIFIED_ORG_UID,
        action: 'ADMIN_EVENT_STATUS',
        targetCollection: 'events',
        targetId: FULL_LEGACY_EVENT_ID,
        severity: 'info',
        createdAt: nowIso,
      })
    );

    // 5. Immutable field protection (even for Super Admin)
    await assertFails(
      updateDoc(fullEventRef(realAdminDb), { id: 'evt_tampered_id', updatedAt: nowIso })
    );
    await assertFails(
      updateDoc(fullEventRef(realAdminDb), { organizerId: RIVAL_ORGANIZER_UID, updatedAt: nowIso })
    );
    await assertFails(
      updateDoc(fullEventRef(realAdminDb), { createdAt: '2025-01-01T00:00:00.000Z', updatedAt: nowIso })
    );
    await assertFails(
      updateDoc(fullEventRef(realAdminDb), { createdAt: deleteField(), updatedAt: nowIso })
    );

    // 6. Shadow / unknown field protection (even for Super Admin)
    await assertFails(
      updateDoc(fullEventRef(realAdminDb), { isDemo: true, updatedAt: nowIso })
    );
    await assertFails(
      updateDoc(fullEventRef(realAdminDb), { shadowRole: 'root', updatedAt: nowIso })
    );

    // 7. Schema validation & mutual-exclusivity protection (even for Super Admin)
    await assertFails(
      updateDoc(fullEventRef(realAdminDb), {
        festivalMeta: { festivalName: 'Should Fail Because tournamentMeta Exists' },
        updatedAt: nowIso,
      })
    );
    await assertFails(
      updateDoc(fullEventRef(realAdminDb), { soldQuantity: 99999, updatedAt: nowIso })
    );
    await assertFails(
      updateDoc(fullEventRef(realAdminDb), { status: 'hacked_status', updatedAt: nowIso })
    );
    await assertFails(
      updateDoc(fullEventRef(realAdminDb), { minimumAge: 150, updatedAt: nowIso })
    );
    await assertFails(
      updateDoc(fullEventRef(realAdminDb), { title: 'ab', updatedAt: nowIso })
    );
    await assertFails(
      updateDoc(fullEventRef(realAdminDb), { title: deleteField(), updatedAt: nowIso })
    );
  });
});
