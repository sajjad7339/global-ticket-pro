import type {
  TournamentMatch,
  TournamentTeamRegistration,
  TournamentTeamStatus,
} from '../types/models';
import { normalizeMatchStage } from './tournamentBracket';
import { normalizeStandingTeamKey, parseMatchScoreOutcome } from './tournamentStandings';

export type ApprovalStatusLabel =
  | 'Pending Approval'
  | 'Approved'
  | 'Checked In'
  | 'Rejected';

export type BracketSlotStatusLabel =
  | 'Pending Approval'
  | 'Approved'
  | 'Checked In'
  | 'Assigned to Bracket'
  | 'Eliminated'
  | 'Rejected';

export interface ResolvedTeamSlotStatus {
  approvalStatusLabel: ApprovalStatusLabel;
  bracketStatus: BracketSlotStatusLabel;
  customSlot: string;
  assignedMatches: {
    id: string;
    roundName: string;
    matchNumber: number;
    status: TournamentMatch['status'];
  }[];
  slotSummary: string;
  tone: 'amber' | 'emerald' | 'blue' | 'indigo' | 'slate' | 'red';
}

const STALE_SLOT_PLACEHOLDERS = new Set([
  'pending approval',
  'pending',
  'approved',
  'approved · unassigned',
  'checked in',
  'checked_in',
  'rejected',
  'unassigned',
]);

export function getApprovalStatusLabel(status: TournamentTeamStatus): ApprovalStatusLabel {
  if (status === 'approved') return 'Approved';
  if (status === 'checked_in') return 'Checked In';
  if (status === 'rejected') return 'Rejected';
  return 'Pending Approval';
}

export function isStaleSlotPlaceholder(rawSlot?: string | null): boolean {
  const norm = (rawSlot || '').trim().toLowerCase();
  if (!norm) return true;
  return STALE_SLOT_PLACEHOLDERS.has(norm);
}

export function getEditableTeamSlotValue(team: Pick<TournamentTeamRegistration, 'matchSlot' | 'status'>): string {
  const raw = (team.matchSlot || '').trim();
  if (!raw) return '';
  if (isStaleSlotPlaceholder(raw)) return '';
  return raw;
}

export function resolveMatchSlotOnReview(
  candidateSlot: string | undefined,
  nextStatus: TournamentTeamStatus
): string {
  const clean = (candidateSlot || '').trim().slice(0, 120);
  if (clean && !isStaleSlotPlaceholder(clean)) {
    return clean;
  }
  return nextStatus === 'pending' ? 'Pending Approval' : '';
}

export function resolveTeamBracketSlotStatus(
  team: Pick<TournamentTeamRegistration, 'eventId' | 'teamName' | 'status' | 'matchSlot'>,
  matches: TournamentMatch[]
): ResolvedTeamSlotStatus {
  const approvalStatusLabel = getApprovalStatusLabel(team.status);
  const customSlot = getEditableTeamSlotValue(team);
  const teamKey = normalizeStandingTeamKey(team.teamName);

  const eventMatches = matches.filter(
    (m) =>
      m.eventId === team.eventId &&
      m.status !== 'cancelled' &&
      (normalizeStandingTeamKey(m.teamAName) === teamKey ||
        normalizeStandingTeamKey(m.teamBName) === teamKey)
  );

  const assignedMatches = eventMatches.map((m) => ({
    id: m.id,
    roundName: m.roundName,
    matchNumber: m.matchNumber,
    status: m.status,
  }));

  if (team.status === 'rejected') {
    return {
      approvalStatusLabel,
      bracketStatus: 'Rejected',
      customSlot,
      assignedMatches: [],
      slotSummary: 'Registration Rejected',
      tone: 'red',
    };
  }

  if (team.status === 'pending') {
    return {
      approvalStatusLabel,
      bracketStatus: 'Pending Approval',
      customSlot,
      assignedMatches,
      slotSummary: customSlot || 'Awaiting organizer approval',
      tone: 'amber',
    };
  }

  // Check if the team lost a decisive completed knockout match (Group Stage losses do NOT eliminate)
  const eliminatedMatch = eventMatches.find((m) => {
    if (m.status !== 'completed') return false;
    const stage = normalizeMatchStage(m.roundName);
    if (stage === 'group' || stage === 'other') return false;
    const parsed = parseMatchScoreOutcome(m);
    return parsed.loserTeamKey === teamKey;
  });

  if (eliminatedMatch) {
    return {
      approvalStatusLabel,
      bracketStatus: 'Eliminated',
      customSlot,
      assignedMatches,
      slotSummary: `Eliminated in ${eliminatedMatch.roundName} (#${eliminatedMatch.matchNumber})`,
      tone: 'slate',
    };
  }

  if (assignedMatches.length > 0 || customSlot) {
    const latest = assignedMatches[assignedMatches.length - 1];
    const matchLabel = latest ? `${latest.roundName} #${latest.matchNumber}` : '';
    const slotSummary =
      customSlot && matchLabel
        ? `${customSlot} · ${matchLabel}`
        : matchLabel || customSlot;

    return {
      approvalStatusLabel,
      bracketStatus: 'Assigned to Bracket',
      customSlot,
      assignedMatches,
      slotSummary,
      tone: 'indigo',
    };
  }

  if (team.status === 'checked_in') {
    return {
      approvalStatusLabel,
      bracketStatus: 'Checked In',
      customSlot: '',
      assignedMatches: [],
      slotSummary: 'Checked In · Awaiting bracket assignment',
      tone: 'blue',
    };
  }

  return {
    approvalStatusLabel,
    bracketStatus: 'Approved',
    customSlot: '',
    assignedMatches: [],
    slotSummary: 'Approved · Awaiting bracket assignment',
    tone: 'emerald',
  };
}
