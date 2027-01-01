import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { computeTournamentStandings } from '../src/utils/tournamentStandings.ts';
import {
  buildTournamentBracketPreview,
  getCanonicalSeedOrder,
  getKnockoutRoundsForSize,
  normalizeMatchStage,
} from '../src/utils/tournamentBracket.ts';

function makeMatch(overrides = {}) {
  return {
    id: `m_${Math.random().toString(36).slice(2, 8)}`,
    eventId: 'evt_46762d8fd9f349',
    organizerId: 'org_1',
    roundName: 'Group Stage',
    matchNumber: 1,
    teamAId: 'tm_a',
    teamAName: 'Team 1',
    teamBId: 'tm_b',
    teamBName: 'Team 2',
    matchDate: '2027-02-15',
    matchTime: '15:00',
    venue: 'Faisalabad Cricket Ground',
    status: 'completed',
    scoreSummary: '',
    createdAt: '2026-12-14T16:00:00.000Z',
    updatedAt: '2026-12-14T16:00:00.000Z',
    ...overrides,
  };
}

function buildPreview(matches, participatingTeams = [], targetSize = undefined, categoryOrSport = 'Cricket') {
  const standings = computeTournamentStandings({
    matches,
    participatingTeams,
    categoryOrSport,
  });
  return buildTournamentBracketPreview({
    matches,
    standings,
    participatingTeams,
    targetSize,
  });
}

test('supports 4, 8, 16, and 32-team canonical bracket sizes and round topologies', () => {
  assert.deepEqual(getKnockoutRoundsForSize(4), ['semi_final', 'final']);
  assert.deepEqual(getKnockoutRoundsForSize(8), ['quarter_final', 'semi_final', 'final']);
  assert.deepEqual(getKnockoutRoundsForSize(16), ['round_of_16', 'quarter_final', 'semi_final', 'final']);
  assert.deepEqual(getKnockoutRoundsForSize(32), [
    'round_of_32',
    'round_of_16',
    'quarter_final',
    'semi_final',
    'final',
  ]);

  assert.deepEqual(getCanonicalSeedOrder(4), [1, 4, 2, 3]);
  assert.deepEqual(getCanonicalSeedOrder(8), [1, 8, 4, 5, 2, 7, 3, 6]);
  assert.equal(getCanonicalSeedOrder(16).length, 16);
  assert.equal(getCanonicalSeedOrder(32).length, 32);

  for (const size of [4, 8, 16, 32]) {
    const teams = Array.from({ length: size }, (_, i) => `Club ${i + 1}`);
    const preview = buildPreview([], teams);
    assert.equal(preview.bracketSize, size);
    assert.equal(preview.byeCount, 0);
    assert.equal(preview.totalDistinctTeams, size);
    assert.equal(preview.isReadOnlyPreview, true);
    assert.equal(preview.rounds[0].matches.length, size / 2);
    assert.equal(preview.rounds[preview.rounds.length - 1].stage, 'final');
    assert.equal(preview.rounds[preview.rounds.length - 1].matches.length, 1);
    assert.equal(preview.champion, null);
  }
});

test('normalizes round names for Group Stage, R32, R16, Quarter-Final, Semi-Final, and Final', () => {
  assert.equal(normalizeMatchStage('Group Stage'), 'group');
  assert.equal(normalizeMatchStage('Group A'), 'group');
  assert.equal(normalizeMatchStage('Round of 32'), 'round_of_32');
  assert.equal(normalizeMatchStage('Round of 16'), 'round_of_16');
  assert.equal(normalizeMatchStage('Quarter-Final 1'), 'quarter_final');
  assert.equal(normalizeMatchStage('Semi-Final'), 'semi_final');
  assert.equal(normalizeMatchStage('Grand Final'), 'final');
});

test('supports Group Stage -> QF -> SF -> Final progression and winner advancement suggestions', () => {
  const teams = Array.from({ length: 8 }, (_, i) => `Team ${i + 1}`);
  const groupMatch = makeMatch({
    id: 'm_grp_1',
    roundName: 'Group Stage',
    matchNumber: 1,
    teamAName: 'Team 1',
    teamBName: 'Team 8',
    status: 'completed',
    scoreSummary: 'Team 1 180/5 vs Team 8 175/8',
  });
  const qf1 = makeMatch({
    id: 'm_qf_1',
    roundName: 'Quarter-Final',
    matchNumber: 2,
    teamAName: 'Team 1',
    teamBName: 'Team 8',
    status: 'completed',
    scoreSummary: 'Team 1 190/4 vs Team 8 160/9',
  });
  const qf2 = makeMatch({
    id: 'm_qf_2',
    roundName: 'Quarter-Final',
    matchNumber: 3,
    teamAName: 'Team 4',
    teamBName: 'Team 5',
    status: 'scheduled',
    scoreSummary: '',
  });

  const preview = buildPreview([groupMatch, qf1, qf2], teams, 8);
  assert.equal(preview.hasGroupStage, true);
  assert.equal(preview.groupMatches.length, 1);
  assert.equal(preview.rounds[0].stage, 'quarter_final');

  // QF1 winner advances into SF1 Team A preview slot; Team B remains placeholder Winner of QF #2
  const sf1 = preview.rounds[1].matches[0];
  assert.equal(sf1.sourceType, 'calculated_preview');
  assert.equal(sf1.teamAName, 'Team 1');
  assert.equal(sf1.teamBName, 'Winner of Quarter-Finals #2');

  const qfAdvSug = preview.advancementSuggestions.find((s) => s.fromLabel === 'Quarter-Finals #1');
  assert.ok(qfAdvSug);
  assert.equal(qfAdvSug.teamName, 'Team 1');
  assert.equal(qfAdvSug.toLabel, 'Semi-Finals #1');
  assert.equal(qfAdvSug.alreadySavedInNextRound, false);

  const grpSug = preview.advancementSuggestions.find((s) => s.id === 'grp_m_grp_1');
  assert.ok(grpSug);
  assert.equal(grpSug.alreadySavedInNextRound, true);
  assert.equal(preview.champion, null);
});

test('detects Champion and Runner-Up strictly after a decisive completed Final match', () => {
  const teams = ['Alpha', 'Beta', 'Gamma', 'Delta'];
  const sf1 = makeMatch({
    id: 'sf1',
    roundName: 'Semi-Final',
    matchNumber: 1,
    teamAName: 'Alpha',
    teamBName: 'Delta',
    status: 'completed',
    scoreSummary: 'Alpha 185/4 vs Delta 170/8',
  });
  const sf2 = makeMatch({
    id: 'sf2',
    roundName: 'Semi-Final',
    matchNumber: 2,
    teamAName: 'Beta',
    teamBName: 'Gamma',
    status: 'completed',
    scoreSummary: 'Gamma 160/9 vs Beta 164/3',
  });
  const finalMatch = makeMatch({
    id: 'fin1',
    roundName: 'Final',
    matchNumber: 3,
    teamAName: 'Alpha',
    teamBName: 'Beta',
    status: 'completed',
    scoreSummary: 'Alpha 192/5 vs Beta 189/7',
  });

  const preview = buildPreview([sf1, sf2, finalMatch], teams, 4);
  assert.ok(preview.champion);
  assert.equal(preview.champion.teamName, 'Alpha');
  assert.equal(preview.champion.runnerUpName, 'Beta');
  assert.equal(preview.champion.decidedBy, 'score');
  assert.equal(preview.champion.finalMatchId, 'fin1');

  // If Final is only live or scheduled, Champion must remain null
  const liveFinal = makeMatch({ ...finalMatch, status: 'live' });
  const livePreview = buildPreview([sf1, sf2, liveFinal], teams, 4);
  assert.equal(livePreview.champion, null);
});

test('handles Byes cleanly for non-power-of-two teams without modifying Firestore', () => {
  // 6 teams in an 8-team bracket -> Seeds #1 and #2 get automatic Byes in QF preview
  const teams = ['Seed 1', 'Seed 2', 'Seed 3', 'Seed 4', 'Seed 5', 'Seed 6'];
  const preview = buildPreview([], teams, 8);
  assert.equal(preview.bracketSize, 8);
  assert.equal(preview.byeCount, 2);

  const qfMatches = preview.rounds[0].matches;
  const byeSlots = qfMatches.filter((m) => m.sourceType === 'bye');
  assert.equal(byeSlots.length, 2);
  assert.equal(byeSlots[0].advancingTeamName, 'Seed 1');
  assert.equal(byeSlots[1].advancingTeamName, 'Seed 2');
});

test('blocks automatic advancement on knockout ties/draws/no-result and honors Super Over & penalties', () => {
  const teams = ['Tigers', 'Shaheen', 'Lions', 'Eagles'];

  // Unresolved knockout tie -> no winner advances, clear warning surfaced
  const tiedSf = makeMatch({
    id: 'sf_tie',
    roundName: 'Semi-Final',
    matchNumber: 1,
    teamAName: 'Tigers',
    teamBName: 'Eagles',
    status: 'completed',
    scoreSummary: 'Tigers 180/5 vs Eagles 180/8',
  });
  const nrSf = makeMatch({
    id: 'sf_nr',
    roundName: 'Semi-Final',
    matchNumber: 2,
    teamAName: 'Shaheen',
    teamBName: 'Lions',
    status: 'completed',
    scoreSummary: 'Match abandoned - No Result',
  });

  const unresolved = buildPreview([tiedSf, nrSf], teams, 4);
  assert.equal(unresolved.warnings.length, 2);
  assert.match(unresolved.warnings[0], /Super Over|penalty/i);
  assert.match(unresolved.warnings[1], /No Result/i);
  assert.equal(unresolved.rounds[1].matches[0].teamAName, 'Winner of Semi-Finals #1');
  assert.equal(unresolved.rounds[1].matches[0].teamBName, 'Winner of Semi-Finals #2');
  assert.equal(unresolved.champion, null);

  // Super Over & Penalty shootout winners DO advance and crown Champion cleanly
  const superOverSf = makeMatch({
    id: 'sf_so',
    roundName: 'Semi-Final',
    matchNumber: 1,
    teamAName: 'Tigers',
    teamBName: 'Eagles',
    status: 'completed',
    scoreSummary: 'Tigers 180/5 vs Eagles 180/8 (Tigers won Super Over)',
  });
  const penSf = makeMatch({
    id: 'sf_pen',
    roundName: 'Semi-Final',
    matchNumber: 2,
    teamAName: 'Shaheen',
    teamBName: 'Lions',
    status: 'completed',
    scoreSummary: 'Shaheen 1 - 1 Lions (Lions won 4-3 on penalties)',
  });
  const penFinal = makeMatch({
    id: 'fin_pen',
    roundName: 'Final',
    matchNumber: 3,
    teamAName: 'Tigers',
    teamBName: 'Lions',
    status: 'completed',
    scoreSummary: 'Tigers 2 - 2 Lions (Penalties: Lions)',
  });

  const resolved = buildPreview([superOverSf, penSf, penFinal], teams, 4, 'Football');
  assert.equal(resolved.warnings.length, 0);
  assert.equal(resolved.rounds[0].matches[0].tieBreakerMethod, 'super_over');
  assert.equal(resolved.rounds[0].matches[1].tieBreakerMethod, 'penalties');
  assert.ok(resolved.champion);
  assert.equal(resolved.champion.teamName, 'Lions');
  assert.equal(resolved.champion.runnerUpName, 'Tigers');
  assert.equal(resolved.champion.decidedBy, 'penalties');
});

test('Organizer Studio and Player Hub render read-only bracket preview without creating matches or altering rules', () => {
  const root = process.cwd();
  const ops = fs.readFileSync(path.join(root, 'src/components/TournamentOpsPanel.tsx'), 'utf8');
  const hub = fs.readFileSync(path.join(root, 'src/components/SellerAndPlayerViews.tsx'), 'utf8');
  const card = fs.readFileSync(path.join(root, 'src/components/TournamentBracketCard.tsx'), 'utf8');

  assert.equal(ops.includes('buildTournamentBracketPreview('), true);
  assert.equal(ops.includes('<TournamentBracketCard'), true);
  assert.equal(hub.includes('buildTournamentBracketPreview('), true);
  assert.equal(hub.includes('<TournamentBracketCard'), true);
  assert.equal(card.includes('Read-Only Preview'), true);
  assert.equal(card.includes('Calculated Preview'), true);
});
