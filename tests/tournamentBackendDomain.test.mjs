import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveBackendFirebaseConfig } from '../backend/firebaseAdmin.ts';
import {
  getAllowedOrigins,
  createRateLimiter,
} from '../backend/app.ts';
import {
  advancementDocId,
  checkScheduleConflicts,
  getMaxSlotsForStage,
  knockoutEntryDocId,
  parseBracketSlotId,
  resolveAdvancementTarget,
  resolveVerifiedSourceSlotNumber,
  slotClaimDocId,
  stageTeamLockDocId,
  validateAndResolveKnockoutSlotForMatch,
  validateMatchFields,
  verifyCompletedMatchWinner,
} from '../backend/tournamentValidation.ts';

function makeMatch(overrides = {}) {
  return {
    id: 'mch_0c424aee92df43',
    eventId: 'evt_46762d8fd9f349',
    organizerId: 'org_1',
    roundName: 'Group Stage',
    matchNumber: 1,
    teamAId: 'team_tigers',
    teamAName: 'faisalabad tigers',
    teamBId: 'team_shaheen',
    teamBName: 'faisalabad shaheen',
    matchDate: '2027-02-15',
    matchTime: '15:00',
    venue: 'Iqbal Stadium Faisalabad',
    status: 'completed',
    scoreSummary: 'faisalabad tigers 180/5 vs faisalabad shaheen 175/8',
    createdAt: '2026-12-14T16:00:00.000Z',
    updatedAt: '2026-12-14T16:00:00.000Z',
    ...overrides,
  };
}

test('resolveBackendFirebaseConfig enforces named database and refuses default fallback unless explicit', () => {
  const cfg = resolveBackendFirebaseConfig();
  assert.equal(cfg.projectId, 'reference-cipher-6g33w');
  assert.equal(cfg.firestoreDatabaseId, 'ai-studio-d3f22a71-e4b6-44f3-a25e-5618c3bf83b5');

  const prevDb = process.env.FIRESTORE_DATABASE_ID;
  const prevAllow = process.env.ALLOW_DEFAULT_FIRESTORE_DB;
  try {
    process.env.FIRESTORE_DATABASE_ID = '(default)';
    delete process.env.ALLOW_DEFAULT_FIRESTORE_DB;
    assert.throws(() => resolveBackendFirebaseConfig(), /refusing silent fallback/);
  } finally {
    if (prevDb === undefined) delete process.env.FIRESTORE_DATABASE_ID;
    else process.env.FIRESTORE_DATABASE_ID = prevDb;
    if (prevAllow === undefined) delete process.env.ALLOW_DEFAULT_FIRESTORE_DB;
    else process.env.ALLOW_DEFAULT_FIRESTORE_DB = prevAllow;
  }
});

test('verifyCompletedMatchWinner validates Match #1 legacy score and blocks unready or tied matches', () => {
  const res = verifyCompletedMatchWinner(makeMatch());
  assert.equal(res.winnerSide, 'A');
  assert.equal(res.winnerTeamName, 'faisalabad tigers');
  assert.equal(res.winnerTeamKey, 'faisalabad_tigers');
  assert.equal(res.loserTeamName, 'faisalabad shaheen');
  assert.equal(res.tieBreakerMethod, 'score');

  for (const status of ['scheduled', 'live', 'postponed', 'cancelled']) {
    assert.throws(() => verifyCompletedMatchWinner(makeMatch({ status })), /must be completed first/);
  }

  assert.throws(
    () =>
      verifyCompletedMatchWinner(
        makeMatch({ scoreSummary: 'faisalabad tigers 150/8 vs faisalabad shaheen 150/6' })
      ),
    /tie|draw|decisive/i
  );

  assert.throws(
    () => verifyCompletedMatchWinner(makeMatch({ scoreSummary: 'No Result - Rain' })),
    /No Result|decisive/i
  );

  assert.throws(
    () =>
      verifyCompletedMatchWinner(
        makeMatch({
          resultType: 'decisive',
          winnerSide: 'B',
        })
      ),
    /disagrees with scoreSummary winner/
  );
});

test('resolveAdvancementTarget enforces 4/8/16/32 bracket topologies and rejects illegal transitions', () => {
  // Group Stage -> Quarter-Final #1 Side A in 8-team bracket
  const grpToQf = resolveAdvancementTarget({
    bracketSize: 8,
    sourceRoundName: 'Group Stage',
    requestedTargetSlotId: 'quarter_final_1',
    requestedTargetSlotSide: 'A',
  });
  assert.equal(grpToQf.targetStage, 'quarter_final');
  assert.equal(grpToQf.targetSlotId, 'quarter_final_1');
  assert.equal(grpToQf.targetSlotSide, 'A');
  assert.equal(grpToQf.nextDownstreamSlotId, 'semi_final_1');
  assert.equal(grpToQf.nextDownstreamSlotSide, 'A');

  // Semi-Final #2 -> Final #1 Side B
  const sf2ToFinal = resolveAdvancementTarget({
    bracketSize: 16,
    sourceRoundName: 'Semi-Final 2',
    sourceSlotNumber: 2,
  });
  assert.equal(sf2ToFinal.targetStage, 'final');
  assert.equal(sf2ToFinal.targetSlotId, 'final_1');
  assert.equal(sf2ToFinal.targetSlotSide, 'B');
  assert.equal(sf2ToFinal.nextDownstreamSlotId, null);

  // Reject skipping QF -> Final
  assert.throws(
    () =>
      resolveAdvancementTarget({
        bracketSize: 8,
        sourceRoundName: 'Quarter-Final 1',
        sourceSlotNumber: 1,
        requestedTargetSlotId: 'final_1',
        requestedTargetSlotSide: 'A',
      }),
    /can only advance into "semi_final_1"/
  );

  // Reject wrong feeder side
  assert.throws(
    () =>
      resolveAdvancementTarget({
        bracketSize: 8,
        sourceRoundName: 'Quarter-Final 2',
        sourceSlotNumber: 2,
        requestedTargetSlotId: 'semi_final_1',
        requestedTargetSlotSide: 'A',
      }),
    /must feed side "B"/
  );

  // Reject advancing Final
  assert.throws(
    () =>
      resolveAdvancementTarget({
        bracketSize: 4,
        sourceRoundName: 'Final',
        sourceSlotNumber: 1,
      }),
    /does not advance into a later round/
  );
});

test('deterministic doc IDs and match validation/conflict rules behave accurately', () => {
  assert.equal(advancementDocId('evt1', 'm1'), 'adv_evt1__m1');
  assert.equal(slotClaimDocId('evt1', 'semi_final_1', 'A'), 'slot_evt1__semi_final_1_A');

  const idA = knockoutEntryDocId('evt1', 'quarter_final', 'Faisalabad Tigers');
  const idB = knockoutEntryDocId('evt1', 'quarter_final', '  faisalabad   tigers ');
  assert.equal(idA, idB);
  assert.match(idA, /^[0-9a-f]{64}$/);

  assert.throws(
    () =>
      validateMatchFields({
        roundName: 'Quarter-Final',
        matchNumber: 1,
        teamAName: 'Tigers',
        teamBName: 'tigers',
        matchDate: '2027-02-20',
        matchTime: '18:00',
        venue: 'Stadium',
        status: 'scheduled',
      }),
    /against itself/
  );

  assert.throws(
    () =>
      checkScheduleConflicts(
        {
          roundName: 'Quarter-Final',
          matchNumber: 1,
          teamAName: 'Team C',
          teamBName: 'Team D',
          matchDate: '2027-02-20',
          matchTime: '18:00',
          venue: 'Main Arena',
          status: 'scheduled',
        },
        [
          makeMatch({
            id: 'm_other',
            roundName: 'Quarter-Final',
            matchNumber: 2,
            teamAName: 'Team A',
            teamBName: 'Team B',
            matchDate: '2027-02-20',
            matchTime: '18:00',
            venue: 'main arena',
            status: 'scheduled',
          }),
        ]
      ),
    /Venue scheduling conflict/
  );
});

test('parseBracketSlotId and getMaxSlotsForStage enforce stage membership and bracket bounds', () => {
  assert.equal(getMaxSlotsForStage(8, 'quarter_final'), 4);
  assert.equal(getMaxSlotsForStage(8, 'round_of_16'), 0);

  const parsed = parseBracketSlotId(' semi_final_2 ', { expectedStage: 'semi_final', bracketSize: 8 });
  assert.deepEqual(parsed, { stage: 'semi_final', slotNumber: 2, slotId: 'semi_final_2' });

  assert.throws(
    () => parseBracketSlotId('quarter_final_1', { expectedStage: 'semi_final', bracketSize: 8 }),
    /does not belong to stage/
  );
  assert.throws(
    () => parseBracketSlotId('semi_final_3', { expectedStage: 'semi_final', bracketSize: 8 }),
    /must be between 1 and 2/
  );
  assert.throws(
    () => parseBracketSlotId('quarter_final_1', { expectedStage: 'quarter_final', bracketSize: 4 }),
    /between 1 and 0/
  );
  assert.throws(() => parseBracketSlotId('group_1'), /Invalid bracketSlotId/);
});

test('resolveVerifiedSourceSlotNumber binds knockout source matches to claimed slot and blocks spoofing', () => {
  const claims = [
    {
      id: 'slot_e1__quarter_final_2_A',
      eventId: 'e1',
      targetSlotId: 'quarter_final_2',
      targetStage: 'quarter_final',
      targetSlotNumber: 2,
      targetSlotSide: 'A',
      status: 'claimed',
      teamKey: 'team_x',
      teamName: 'Team X',
    },
    {
      id: 'slot_e1__quarter_final_2_B',
      eventId: 'e1',
      targetSlotId: 'quarter_final_2',
      targetStage: 'quarter_final',
      targetSlotNumber: 2,
      targetSlotSide: 'B',
      status: 'claimed',
      teamKey: 'team_y',
      teamName: 'Team Y',
    },
  ];

  // Resolves slot #2 even when matchNumber is 5 and no requestedSourceSlotNumber is provided
  const resolved = resolveVerifiedSourceSlotNumber({
    bracketSize: 8,
    sourceStage: 'quarter_final',
    match: makeMatch({
      roundName: 'Quarter-Final',
      matchNumber: 5,
      teamAName: 'Team X',
      teamBName: 'Team Y',
      bracketSlotId: 'quarter_final_2',
    }),
    eventSlotClaims: claims,
  });
  assert.equal(resolved, 2);

  // Rejects spoofed sourceSlotNumber
  assert.throws(
    () =>
      resolveVerifiedSourceSlotNumber({
        bracketSize: 8,
        sourceStage: 'quarter_final',
        match: makeMatch({
          roundName: 'Quarter-Final',
          matchNumber: 2,
          teamAName: 'Team X',
          teamBName: 'Team Y',
          bracketSlotId: 'quarter_final_2',
        }),
        requestedSourceSlotNumber: 1,
        eventSlotClaims: claims,
      }),
    /Invalid sourceSlotNumber 1/
  );

  // Rejects cross-slot team pairing
  assert.throws(
    () =>
      resolveVerifiedSourceSlotNumber({
        bracketSize: 8,
        sourceStage: 'quarter_final',
        match: makeMatch({
          roundName: 'Quarter-Final',
          matchNumber: 1,
          teamAName: 'Team X',
          teamBName: 'Team Z',
        }),
        eventSlotClaims: [
          ...claims,
          {
            id: 'slot_e1__quarter_final_1_A',
            eventId: 'e1',
            targetSlotId: 'quarter_final_1',
            targetStage: 'quarter_final',
            targetSlotNumber: 1,
            targetSlotSide: 'A',
            status: 'claimed',
            teamKey: 'team_z',
            teamName: 'Team Z',
          },
        ],
      }),
    /different claimed slots/
  );
});

test('validateAndResolveKnockoutSlotForMatch enforces slot claims on scheduled knockout matches', () => {
  const sfClaims = [
    {
      id: 'slot_e1__semi_final_1_A',
      eventId: 'e1',
      targetSlotId: 'semi_final_1',
      targetStage: 'semi_final',
      targetSlotNumber: 1,
      targetSlotSide: 'A',
      status: 'claimed',
      teamKey: 'faisalabad_tigers',
      teamName: 'faisalabad tigers',
    },
    {
      id: 'slot_e1__semi_final_1_B',
      eventId: 'e1',
      targetSlotId: 'semi_final_1',
      targetStage: 'semi_final',
      targetSlotNumber: 1,
      targetSlotSide: 'B',
      status: 'claimed',
      teamKey: 'lahore_lions',
      teamName: 'Lahore Lions',
    },
  ];

  // Auto-binds bracketSlotId when omitted and teams match claims
  const autoSlot = validateAndResolveKnockoutSlotForMatch({
    stage: 'semi_final',
    status: 'scheduled',
    teamAName: 'faisalabad tigers',
    teamBName: 'Lahore Lions',
    bracketConfigSize: 4,
    eventSlotClaims: sfClaims,
    existingMatches: [],
  });
  assert.equal(autoSlot, 'semi_final_1');

  // Rejects swapped sides when bracketSlotId is provided
  assert.throws(
    () =>
      validateAndResolveKnockoutSlotForMatch({
        stage: 'semi_final',
        status: 'scheduled',
        teamAName: 'Lahore Lions',
        teamBName: 'faisalabad tigers',
        requestedBracketSlotId: 'semi_final_1',
        bracketConfigSize: 4,
        eventSlotClaims: sfClaims,
        existingMatches: [],
      }),
    /is claimed by/
  );

  // Rejects unconfigured/unclaimed team in downstream Final stage even before claims exist
  assert.throws(
    () =>
      validateAndResolveKnockoutSlotForMatch({
        stage: 'final',
        status: 'scheduled',
        teamAName: 'faisalabad tigers',
        teamBName: 'Lahore Lions',
        bracketConfigSize: 4,
        eventSlotClaims: sfClaims,
        existingMatches: [],
      }),
    /must have confirmed slot claims/
  );

  // Allows opening knockout round without claims when unconfigured pure knockout
  const unconfiguredOpening = validateAndResolveKnockoutSlotForMatch({
    stage: 'semi_final',
    status: 'scheduled',
    teamAName: 'Alpha',
    teamBName: 'Beta',
    bracketConfigSize: null,
    eventSlotClaims: [],
    existingMatches: [],
  });
  assert.equal(unconfiguredOpening, undefined);
});

test('stageTeamLockDocId determinism and tieBreakerMethod explicit vs score/super_over/penalties', () => {
  assert.equal(
    stageTeamLockDocId('evt1', 'semi_final', 'Faisalabad Tigers'),
    stageTeamLockDocId('evt1', 'semi_final', ' faisalabad   tigers ')
  );

  const superOver = verifyCompletedMatchWinner(
    makeMatch({
      scoreSummary: 'faisalabad tigers 160/8 vs faisalabad shaheen 160/7 (faisalabad tigers won Super Over)',
    })
  );
  assert.equal(superOver.tieBreakerMethod, 'super_over');
  assert.equal(superOver.winnerTeamName, 'faisalabad tigers');

  const penalties = verifyCompletedMatchWinner(
    makeMatch({
      scoreSummary: 'faisalabad tigers 2 - 2 faisalabad shaheen (faisalabad shaheen won on penalties)',
    })
  );
  assert.equal(penalties.tieBreakerMethod, 'penalties');
  assert.equal(penalties.winnerTeamName, 'faisalabad shaheen');

  const explicitPhrase = verifyCompletedMatchWinner(
    makeMatch({
      scoreSummary: 'faisalabad tigers won by 12 runs (D/L)',
    })
  );
  assert.equal(explicitPhrase.tieBreakerMethod, 'explicit');
  assert.equal(explicitPhrase.winnerTeamName, 'faisalabad tigers');
});

test('getAllowedOrigins gates localhost to non-production and createRateLimiter bounds memory + sets Retry-After', () => {
  const prevNodeEnv = process.env.NODE_ENV;
  const prevAllowed = process.env.ALLOWED_ORIGINS;
  try {
    process.env.NODE_ENV = 'production';
    process.env.ALLOWED_ORIGINS = 'https://valid.example.com,*,null,ftp://bad.example.com';
    const prodOrigins = getAllowedOrigins();
    assert.equal(prodOrigins.has('http://localhost:3000'), false);
    assert.equal(prodOrigins.has('https://valid.example.com'), true);
    assert.equal(prodOrigins.has('*'), false);

    process.env.NODE_ENV = 'test';
    const devOrigins = getAllowedOrigins();
    assert.equal(devOrigins.has('http://localhost:3000'), true);
  } finally {
    if (prevNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = prevNodeEnv;
    if (prevAllowed === undefined) delete process.env.ALLOWED_ORIGINS;
    else process.env.ALLOWED_ORIGINS = prevAllowed;
  }

  const limiter = createRateLimiter(2, 10_000, (req) => req.ip || 'ip', 2);
  let nextCount = 0;
  const makeRes = () => {
    const headers = {};
    let statusCode = 200;
    let body = null;
    return {
      setHeader(k, v) {
        headers[k.toLowerCase()] = v;
      },
      status(code) {
        statusCode = code;
        return this;
      },
      json(payload) {
        body = payload;
        return this;
      },
      get statusCode() {
        return statusCode;
      },
      get headers() {
        return headers;
      },
      get body() {
        return body;
      },
    };
  };

  limiter({ ip: '1.1.1.1', path: '/a' }, makeRes(), () => {
    nextCount += 1;
  });
  limiter({ ip: '1.1.1.1', path: '/a' }, makeRes(), () => {
    nextCount += 1;
  });
  const blockedRes = makeRes();
  limiter({ ip: '1.1.1.1', path: '/a' }, blockedRes, () => {
    nextCount += 1;
  });
  assert.equal(nextCount, 2);
  assert.equal(blockedRes.statusCode, 429);
  assert.equal(blockedRes.body.error, 'RATE_LIMIT_EXCEEDED');
  assert.ok(Number(blockedRes.headers['retry-after']) >= 1);

  // Distinct IPs trigger maxBuckets eviction without throwing
  for (const ip of ['2.2.2.2', '3.3.3.3', '4.4.4.4']) {
    limiter({ ip, path: '/a' }, makeRes(), () => {
      nextCount += 1;
    });
  }
  assert.equal(nextCount, 5);
});
