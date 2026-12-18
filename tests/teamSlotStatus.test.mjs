import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  getApprovalStatusLabel,
  getEditableTeamSlotValue,
  isStaleSlotPlaceholder,
  resolveMatchSlotOnReview,
  resolveTeamBracketSlotStatus,
} from '../src/utils/teamSlotStatus.ts';

function makeTeam(overrides = {}) {
  return {
    id: 'tm_test_1',
    eventId: 'evt_46762d8fd9f349',
    organizerId: 'org_1',
    captainUserId: 'usr_1',
    teamName: 'faisalabad tigers',
    captainName: 'Captain One',
    captainTag: 'CAP1',
    contactEmail: 'cap1@example.com',
    contactPhone: '+923001112233',
    division: 'Open Bracket',
    country: 'PK',
    players: ['P1', 'P2', 'P3'],
    status: 'approved',
    matchSlot: 'Pending Approval',
    createdAt: '2026-12-14T10:00:00.000Z',
    updatedAt: '2026-12-14T10:00:00.000Z',
    ...overrides,
  };
}

function makeMatch(overrides = {}) {
  return {
    id: 'mch_0c424aee92df43',
    eventId: 'evt_46762d8fd9f349',
    organizerId: 'org_1',
    roundName: 'Group Stage',
    matchNumber: 1,
    teamAId: 'faisalabad tigers',
    teamAName: 'faisalabad tigers',
    teamBId: 'faisalabad shaheen',
    teamBName: 'faisalabad shaheen',
    matchDate: '2027-02-15',
    matchTime: '15:00',
    venue: 'Faisalabad Cricket Ground',
    status: 'completed',
    scoreSummary: 'faisalabad tigers 180/5 vs faisalabad shaheen 175/8',
    createdAt: '2026-12-14T12:00:00.000Z',
    updatedAt: '2026-12-14T12:00:00.000Z',
    ...overrides,
  };
}

test('both existing approved Faisalabad teams with stale Pending Approval slot resolve accurately without marking Group Stage loser Eliminated', () => {
  const match1 = makeMatch();
  const tigers = makeTeam({
    id: 'tm_tigers',
    teamName: 'faisalabad tigers',
    status: 'approved',
    matchSlot: 'Pending Approval',
  });
  const shaheen = makeTeam({
    id: 'tm_shaheen',
    teamName: 'faisalabad shaheen',
    status: 'approved',
    matchSlot: 'Pending Approval',
  });

  const tigersInfo = resolveTeamBracketSlotStatus(tigers, [match1]);
  const shaheenInfo = resolveTeamBracketSlotStatus(shaheen, [match1]);

  assert.equal(tigersInfo.approvalStatusLabel, 'Approved');
  assert.equal(tigersInfo.bracketStatus, 'Assigned to Bracket');
  assert.equal(tigersInfo.customSlot, '');
  assert.equal(tigersInfo.slotSummary, 'Group Stage #1');
  assert.equal(tigersInfo.slotSummary.includes('Pending Approval'), false);

  // Shaheen lost Match #1 in Group Stage — must NOT be falsely marked Eliminated
  assert.equal(shaheenInfo.approvalStatusLabel, 'Approved');
  assert.equal(shaheenInfo.bracketStatus, 'Assigned to Bracket');
  assert.equal(shaheenInfo.customSlot, '');
  assert.equal(shaheenInfo.slotSummary, 'Group Stage #1');
  assert.equal(shaheenInfo.slotSummary.includes('Pending Approval'), false);
});

test('approved team without matches or custom slot clears stale placeholder and shows Approved awaiting assignment', () => {
  const team = makeTeam({
    status: 'approved',
    matchSlot: 'Pending Approval',
  });

  const info = resolveTeamBracketSlotStatus(team, []);
  assert.equal(info.approvalStatusLabel, 'Approved');
  assert.equal(info.bracketStatus, 'Approved');
  assert.equal(info.customSlot, '');
  assert.equal(info.slotSummary, 'Approved · Awaiting bracket assignment');
  assert.equal(getEditableTeamSlotValue(team), '');
});

test('checked_in team distinguishes Checked In vs Assigned to Bracket', () => {
  const unassignedCheckedIn = makeTeam({
    status: 'checked_in',
    matchSlot: 'Pending Approval',
  });
  const infoUnassigned = resolveTeamBracketSlotStatus(unassignedCheckedIn, []);
  assert.equal(infoUnassigned.approvalStatusLabel, 'Checked In');
  assert.equal(infoUnassigned.bracketStatus, 'Checked In');
  assert.equal(infoUnassigned.slotSummary, 'Checked In · Awaiting bracket assignment');

  const assignedCheckedIn = makeTeam({
    status: 'checked_in',
    matchSlot: 'Group A · Seed 2',
  });
  const infoAssigned = resolveTeamBracketSlotStatus(assignedCheckedIn, []);
  assert.equal(infoAssigned.approvalStatusLabel, 'Checked In');
  assert.equal(infoAssigned.bracketStatus, 'Assigned to Bracket');
  assert.equal(infoAssigned.customSlot, 'Group A · Seed 2');
  assert.equal(infoAssigned.slotSummary, 'Group A · Seed 2');
});

test('pending and rejected team states resolve cleanly and never claim bracket assignment when rejected', () => {
  const pendingTeam = makeTeam({
    status: 'pending',
    matchSlot: 'Pending Approval',
  });
  const pendingInfo = resolveTeamBracketSlotStatus(pendingTeam, [makeMatch()]);
  assert.equal(pendingInfo.approvalStatusLabel, 'Pending Approval');
  assert.equal(pendingInfo.bracketStatus, 'Pending Approval');
  assert.equal(pendingInfo.slotSummary, 'Awaiting organizer approval');

  const rejectedTeam = makeTeam({
    status: 'rejected',
    matchSlot: 'Group A',
  });
  const rejectedInfo = resolveTeamBracketSlotStatus(rejectedTeam, [makeMatch()]);
  assert.equal(rejectedInfo.approvalStatusLabel, 'Rejected');
  assert.equal(rejectedInfo.bracketStatus, 'Rejected');
  assert.equal(rejectedInfo.assignedMatches.length, 0);
  assert.equal(rejectedInfo.slotSummary, 'Registration Rejected');
});

test('decisive completed knockout loss marks team Eliminated while preserving Approved status', () => {
  const semiFinal = makeMatch({
    id: 'mch_sf_1',
    roundName: 'Semi-Final',
    matchNumber: 4,
    teamAName: 'faisalabad tigers',
    teamBName: 'faisalabad shaheen',
    status: 'completed',
    scoreSummary: 'faisalabad tigers 190/4 vs faisalabad shaheen 165/9',
  });

  const shaheen = makeTeam({
    teamName: 'faisalabad shaheen',
    status: 'approved',
    matchSlot: 'Semi-Final #4',
  });
  const tigers = makeTeam({
    teamName: 'faisalabad tigers',
    status: 'checked_in',
    matchSlot: 'Semi-Final #4',
  });

  const shaheenInfo = resolveTeamBracketSlotStatus(shaheen, [semiFinal]);
  const tigersInfo = resolveTeamBracketSlotStatus(tigers, [semiFinal]);

  assert.equal(shaheenInfo.approvalStatusLabel, 'Approved');
  assert.equal(shaheenInfo.bracketStatus, 'Eliminated');
  assert.equal(shaheenInfo.slotSummary, 'Eliminated in Semi-Final (#4)');

  assert.equal(tigersInfo.approvalStatusLabel, 'Checked In');
  assert.equal(tigersInfo.bracketStatus, 'Assigned to Bracket');
});

test('cancelled matches and other-event matches do not mark teams as Assigned to Bracket or Eliminated', () => {
  const cancelled = makeMatch({
    id: 'm_cancel',
    roundName: 'Quarter-Final',
    status: 'cancelled',
  });
  const otherEventMatch = makeMatch({
    id: 'm_other',
    eventId: 'evt_other',
    roundName: 'Final',
    status: 'completed',
  });
  const shaheen = makeTeam({
    eventId: 'evt_46762d8fd9f349',
    teamName: 'faisalabad shaheen',
    status: 'approved',
    matchSlot: '',
  });

  const info = resolveTeamBracketSlotStatus(shaheen, [cancelled, otherEventMatch]);
  assert.equal(info.bracketStatus, 'Approved');
  assert.equal(info.assignedMatches.length, 0);
});

test('resolveMatchSlotOnReview strips stale placeholders on non-pending transitions and preserves custom slots', () => {
  assert.equal(isStaleSlotPlaceholder('Pending Approval'), true);
  assert.equal(isStaleSlotPlaceholder('Group A · Seed 1'), false);
  assert.equal(getApprovalStatusLabel('checked_in'), 'Checked In');

  assert.equal(resolveMatchSlotOnReview('Pending Approval', 'approved'), '');
  assert.equal(resolveMatchSlotOnReview('Pending Approval', 'checked_in'), '');
  assert.equal(resolveMatchSlotOnReview('Pending Approval', 'rejected'), '');
  assert.equal(resolveMatchSlotOnReview('', 'pending'), 'Pending Approval');
  assert.equal(resolveMatchSlotOnReview('Group A · Seed 1', 'approved'), 'Group A · Seed 1');
});

test('Organizer Studio, Player Hub, and reviewTournamentTeam use shared slot status logic consistently', () => {
  const root = process.cwd();
  const ops = fs.readFileSync(path.join(root, 'src/components/TournamentOpsPanel.tsx'), 'utf8');
  const hub = fs.readFileSync(path.join(root, 'src/components/SellerAndPlayerViews.tsx'), 'utf8');
  const svc = fs.readFileSync(path.join(root, 'src/services/firestoreService.ts'), 'utf8');

  assert.equal(ops.includes('resolveTeamBracketSlotStatus(team, filteredMatches)'), true);
  assert.equal(ops.includes('resolveMatchSlotOnReview('), true);
  assert.equal(ops.includes('slotInfo.bracketStatus'), true);
  assert.equal(ops.includes('slotInfo.approvalStatusLabel'), true);

  assert.equal(hub.includes('resolveTeamBracketSlotStatus('), true);
  assert.equal(hub.includes('slotInfo.bracketStatus'), true);
  assert.equal(hub.includes('slotInfo.approvalStatusLabel'), true);
  assert.equal(hub.includes('Slot: {team.matchSlot}'), false);

  assert.equal(svc.includes('resolveMatchSlotOnReview(input.matchSlot ?? input.team.matchSlot, input.status)'), true);
});
