import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  computeTournamentStandings,
  DEFAULT_POINTS_CONFIG,
  FOOTBALL_POINTS_CONFIG,
  parseMatchScoreOutcome,
} from '../src/utils/tournamentStandings.ts';

function makeMatch(overrides = {}) {
  return {
    id: 'mch_test_1',
    eventId: 'evt_46762d8fd9f349',
    organizerId: 'org_1',
    roundName: 'Group Stage',
    matchNumber: 1,
    teamAId: 'tm_a',
    teamAName: 'faisalabad tigers',
    teamBId: 'tm_b',
    teamBName: 'faisalabad shaheen',
    matchDate: '2027-02-15',
    matchTime: '15:00',
    venue: 'Faisalabad Cricket Ground',
    status: 'completed',
    scoreSummary: 'faisalabad tigers 180/5 vs faisalabad shaheen 175/8',
    createdAt: '2026-12-14T16:00:00.000Z',
    updatedAt: '2026-12-14T16:57:00.000Z',
    ...overrides,
  };
}

test('determines cricket winner for production Match #1 score format and awards 2/0 pts', () => {
  const m = makeMatch();
  const parsed = parseMatchScoreOutcome(m);
  assert.equal(parsed.outcome, 'team_a_win');
  assert.equal(parsed.winnerTeamName, 'faisalabad tigers');
  assert.equal(parsed.parsedScoreA, 180);
  assert.equal(parsed.parsedScoreB, 175);
  assert.equal(parsed.warning, null);

  const standings = computeTournamentStandings({
    matches: [m],
    categoryOrSport: 'Cricket',
  });
  assert.deepEqual(standings.pointsConfig, DEFAULT_POINTS_CONFIG);
  assert.equal(standings.unparsedCompletedMatches.length, 0);
  assert.equal(standings.countedCount, 1);
  assert.equal(standings.rows[0].teamName, 'faisalabad tigers');
  assert.equal(standings.rows[0].won, 1);
  assert.equal(standings.rows[0].points, 2);
  assert.equal(standings.rows[1].teamName, 'faisalabad shaheen');
  assert.equal(standings.rows[1].lost, 1);
  assert.equal(standings.rows[1].points, 0);
});

test('matches team names regardless of capitalization and reversed score order', () => {
  const reversed = makeMatch({
    teamAName: 'Faisalabad Tigers',
    teamBName: 'Faisalabad Shaheen',
    scoreSummary: 'FAISALABAD SHAHEEN 175/8 VS faisalabad tigers 180/5',
  });
  const parsed = parseMatchScoreOutcome(reversed);
  assert.equal(parsed.outcome, 'team_a_win');
  assert.equal(parsed.winnerTeamName, 'Faisalabad Tigers');
  assert.equal(parsed.parsedScoreA, 180);
  assert.equal(parsed.parsedScoreB, 175);
});

test('handles cricket overs in parentheses and numeric team names accurately', () => {
  const oversMatch = makeMatch({
    teamAName: 'Team 11',
    teamBName: 'Lahore XI',
    scoreSummary: 'Team 11 160/4 (20 ov) vs Lahore XI 165/6 (19.4 ov)',
  });
  const parsed = parseMatchScoreOutcome(oversMatch);
  assert.equal(parsed.outcome, 'team_b_win');
  assert.equal(parsed.winnerTeamName, 'Lahore XI');
  assert.equal(parsed.parsedScoreA, 160);
  assert.equal(parsed.parsedScoreB, 165);
});

test('handles cricket equal-runs tie even when wickets differ, and Super Over explicit winner override', () => {
  const tieMatch = makeMatch({
    scoreSummary: 'faisalabad tigers 180/5 vs faisalabad shaheen 180/8',
  });
  const parsedTie = parseMatchScoreOutcome(tieMatch);
  assert.equal(parsedTie.outcome, 'tie');
  assert.equal(parsedTie.winnerTeamName, null);

  const standings = computeTournamentStandings({ matches: [tieMatch], categoryOrSport: 'Cricket' });
  assert.equal(standings.rows[0].tied, 1);
  assert.equal(standings.rows[0].points, 1);
  assert.equal(standings.rows[1].tied, 1);
  assert.equal(standings.rows[1].points, 1);

  const superOver = makeMatch({
    scoreSummary: 'faisalabad tigers 180/5 vs faisalabad shaheen 180/7 (faisalabad shaheen won super over)',
  });
  const parsedSuper = parseMatchScoreOutcome(superOver);
  assert.equal(parsedSuper.outcome, 'team_b_win');
  assert.equal(parsedSuper.winnerTeamName, 'faisalabad shaheen');
});

test('supports football scores, draws, no-result, positional scores, and single-team-named scores', () => {
  const fbNamed = makeMatch({
    teamAName: 'Karachi FC',
    teamBName: 'Lahore United',
    scoreSummary: 'Lahore United 1 - 2 Karachi FC',
  });
  assert.equal(parseMatchScoreOutcome(fbNamed).outcome, 'team_a_win');

  const fbStandings = computeTournamentStandings({
    matches: [fbNamed],
    categoryOrSport: 'Football',
  });
  assert.deepEqual(fbStandings.pointsConfig, FOOTBALL_POINTS_CONFIG);
  assert.equal(fbStandings.rows[0].teamName, 'Karachi FC');
  assert.equal(fbStandings.rows[0].points, 3);

  const fbPositional = makeMatch({ scoreSummary: '2 - 1' });
  assert.equal(parseMatchScoreOutcome(fbPositional).outcome, 'team_a_win');

  const fbDraw = makeMatch({ scoreSummary: '1 - 1' });
  assert.equal(parseMatchScoreOutcome(fbDraw).outcome, 'tie');

  const explicitDraw = makeMatch({ scoreSummary: 'Match Drawn' });
  assert.equal(parseMatchScoreOutcome(explicitDraw).outcome, 'tie');

  const noResult = makeMatch({ scoreSummary: 'Match abandoned due to rain (No Result)' });
  assert.equal(parseMatchScoreOutcome(noResult).outcome, 'no_result');

  const singleNamed = makeMatch({ scoreSummary: 'faisalabad tigers 180/5 vs 175/8' });
  assert.equal(parseMatchScoreOutcome(singleNamed).outcome, 'team_a_win');
});

test('never awards points for scheduled, live, postponed, or cancelled matches', () => {
  const nonCompleted = ['scheduled', 'live', 'postponed', 'cancelled'].map((status, idx) =>
    makeMatch({
      id: `mch_${status}`,
      matchNumber: idx + 1,
      status,
      scoreSummary: 'faisalabad tigers 180/5 vs faisalabad shaheen 175/8',
    })
  );

  const standings = computeTournamentStandings({
    matches: nonCompleted,
    categoryOrSport: 'Cricket',
  });

  assert.equal(standings.completedCount, 0);
  assert.equal(standings.countedCount, 0);
  assert.equal(standings.unparsedCompletedMatches.length, 0);
  for (const row of standings.rows) {
    assert.equal(row.played, 0);
    assert.equal(row.points, 0);
  }
});

test('warns clearly and awards 0 points for completed matches with empty, truncated, or unparseable scores', () => {
  const emptyCompleted = makeMatch({ id: 'm1', matchNumber: 1, scoreSummary: '' });
  const truncatedCompleted = makeMatch({
    id: 'm2',
    matchNumber: 2,
    scoreSummary: 'faisalabad tigers 180/5 vs faisalabad shaheen 175/',
  });
  const unparseableCompleted = makeMatch({ id: 'm3', matchNumber: 3, scoreSummary: 'TBD pending referee' });

  const standings = computeTournamentStandings({
    matches: [emptyCompleted, truncatedCompleted, unparseableCompleted],
    categoryOrSport: 'Cricket',
  });

  assert.equal(standings.completedCount, 3);
  assert.equal(standings.countedCount, 0);
  assert.equal(standings.unparsedCompletedMatches.length, 3);
  assert.match(standings.unparsedCompletedMatches[0].warning, /without a score/i);
  assert.match(standings.unparsedCompletedMatches[1].warning, /incomplete/i);
  assert.match(standings.unparsedCompletedMatches[2].warning, /could not be parsed/i);
  for (const row of standings.rows) {
    assert.equal(row.played, 0);
    assert.equal(row.points, 0);
  }
});

test('aggregates multi-match standings, merges case variants, and seeds approved/participating teams only', () => {
  const matches = [
    makeMatch({
      id: 'm1',
      matchNumber: 1,
      teamAName: 'faisalabad tigers',
      teamBName: 'faisalabad shaheen',
      scoreSummary: 'faisalabad tigers 180/5 vs faisalabad shaheen 175/8',
    }),
    makeMatch({
      id: 'm2',
      matchNumber: 2,
      teamAName: 'Faisalabad Tigers',
      teamBName: 'Lahore Lions',
      scoreSummary: 'Lahore Lions 190/4 vs Faisalabad Tigers 192/6',
    }),
    makeMatch({
      id: 'm3',
      matchNumber: 3,
      teamAName: 'Faisalabad Shaheen',
      teamBName: 'Lahore Lions',
      scoreSummary: 'Faisalabad Shaheen 160/8 vs Lahore Lions 160/9',
    }),
  ];

  const standings = computeTournamentStandings({
    matches,
    participatingTeams: ['Multan Sultans'],
    registeredTeams: [
      { id: 't1', teamName: 'Islamabad Eagles', status: 'approved' },
      { id: 't2', teamName: 'Pending Squad', status: 'pending' },
      { id: 't3', teamName: 'Rejected Squad', status: 'rejected' },
    ],
    categoryOrSport: 'Cricket',
  });

  assert.equal(standings.rows.length, 5);
  assert.equal(standings.rows[0].teamName, 'Faisalabad Tigers');
  assert.equal(standings.rows[0].played, 2);
  assert.equal(standings.rows[0].won, 2);
  assert.equal(standings.rows[0].points, 4);

  const shaheen = standings.rows.find((r) => r.teamKey === 'faisalabad_shaheen');
  const lions = standings.rows.find((r) => r.teamKey === 'lahore_lions');
  const multan = standings.rows.find((r) => r.teamKey === 'multan_sultans');
  const islamabad = standings.rows.find((r) => r.teamKey === 'islamabad_eagles');

  assert.equal(shaheen?.points, 1);
  assert.equal(lions?.points, 1);
  assert.equal(multan?.played, 0);
  assert.equal(multan?.points, 0);
  assert.equal(islamabad?.played, 0);
  assert.equal(standings.rows.some((r) => r.teamName === 'Pending Squad'), false);
  assert.equal(standings.rows.some((r) => r.teamName === 'Rejected Squad'), false);
});

test('Organizer Studio and Player & Team Hub both render synchronized standings without modifying rules', () => {
  const root = process.cwd();
  const ops = fs.readFileSync(path.join(root, 'src/components/TournamentOpsPanel.tsx'), 'utf8');
  const hub = fs.readFileSync(path.join(root, 'src/components/SellerAndPlayerViews.tsx'), 'utf8');

  assert.equal(ops.includes('computeTournamentStandings('), true);
  assert.equal(ops.includes('<TournamentStandingsCard'), true);
  assert.equal(ops.includes('<MatchOutcomeBadge'), true);

  assert.equal(hub.includes('computeTournamentStandings('), true);
  assert.equal(hub.includes('<TournamentStandingsCard'), true);
  assert.equal(hub.includes('<MatchOutcomeBadge'), true);
});
