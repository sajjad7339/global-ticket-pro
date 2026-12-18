import crypto from 'node:crypto';
import type { TournamentMatch, TournamentMatchStatus } from '../src/types/models';
import {
  getKnockoutRoundsForSize,
  normalizeMatchStage,
  SUPPORTED_BRACKET_SIZES,
  type BracketSize,
  type KnockoutStage,
} from '../src/utils/tournamentBracket';
import {
  normalizeStandingTeamKey,
  parseMatchScoreOutcome,
} from '../src/utils/tournamentStandings';

const ID_PATTERN = /^[a-zA-Z0-9_\-]+$/;
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;

export const KNOCKOUT_STAGES: readonly KnockoutStage[] = [
  'round_of_32',
  'round_of_16',
  'quarter_final',
  'semi_final',
  'final',
];

export function isValidId(value: unknown): value is string {
  return typeof value === 'string' && value.length >= 1 && value.length <= 128 && ID_PATTERN.test(value);
}

export function isValidCalendarDate(dateStr: string): boolean {
  if (!DATE_PATTERN.test(dateStr)) return false;
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

export function isValidTime24(timeStr: string): boolean {
  return TIME_PATTERN.test(timeStr);
}

export function isKnockoutStage(stage: string): stage is KnockoutStage {
  return (KNOCKOUT_STAGES as readonly string[]).includes(stage);
}

export function advancementDocId(eventId: string, sourceMatchId: string): string {
  return `adv_${eventId}__${sourceMatchId}`;
}

export function slotClaimDocId(eventId: string, targetSlotId: string, targetSlotSide: 'A' | 'B'): string {
  return `slot_${eventId}__${targetSlotId}_${targetSlotSide}`;
}

export function knockoutEntryDocId(eventId: string, stage: KnockoutStage, teamName: string): string {
  const canonical = `${eventId}|${stage}|${normalizeStandingTeamKey(teamName)}`;
  return crypto.createHash('sha256').update(canonical).digest('hex');
}

export function stageTeamLockDocId(eventId: string, targetStage: KnockoutStage, teamName: string): string {
  const canonical = `${eventId}|stage_lock|${targetStage}|${normalizeStandingTeamKey(teamName)}`;
  return crypto.createHash('sha256').update(canonical).digest('hex');
}

export function parseBracketSize(value: unknown): BracketSize | null {
  if (typeof value !== 'number' || !Number.isInteger(value)) return null;
  return (SUPPORTED_BRACKET_SIZES as readonly number[]).includes(value) ? (value as BracketSize) : null;
}

export function getMaxSlotsForStage(bracketSize: BracketSize, stage: KnockoutStage): number {
  const roundsOrder = getKnockoutRoundsForSize(bracketSize);
  const idx = roundsOrder.indexOf(stage);
  if (idx === -1) return 0;
  return bracketSize / Math.pow(2, idx + 1);
}

export function parseBracketSlotId(
  slotId: string,
  options?: { expectedStage?: KnockoutStage; bracketSize?: BracketSize }
): { stage: KnockoutStage; slotNumber: number; slotId: string } {
  const trimmed = slotId.trim();
  const match = trimmed.match(/^([a-z0-9_]+)_(\d+)$/);
  if (!match || !isKnockoutStage(match[1])) {
    throw new Error(`Invalid bracketSlotId "${slotId}". Expected "<knockout_stage>_<slotNumber>".`);
  }
  const stage = match[1];
  const slotNumber = Number(match[2]);
  const maxAllowed = options?.bracketSize
    ? getMaxSlotsForStage(options.bracketSize, stage)
    : stage === 'round_of_32'
      ? 16
      : stage === 'round_of_16'
        ? 8
        : stage === 'quarter_final'
          ? 4
          : stage === 'semi_final'
            ? 2
            : 1;

  if (options?.expectedStage && stage !== options.expectedStage) {
    throw new Error(`bracketSlotId "${trimmed}" does not belong to stage "${options.expectedStage}".`);
  }
  if (!Number.isInteger(slotNumber) || slotNumber < 1 || slotNumber > maxAllowed) {
    throw new Error(
      `bracketSlotId "${trimmed}" slot number must be between 1 and ${maxAllowed} for "${stage}".`
    );
  }

  return {
    stage,
    slotNumber,
    slotId: `${stage}_${slotNumber}`,
  };
}

export interface SlotClaimRecord {
  id: string;
  eventId: string;
  targetSlotId: string;
  targetStage: KnockoutStage;
  targetSlotNumber: number;
  targetSlotSide: 'A' | 'B';
  status: 'claimed' | 'released';
  teamKey: string;
  teamName: string;
  sourceMatchId?: string;
}

export function resolveVerifiedSourceSlotNumber(params: {
  bracketSize: BracketSize;
  sourceStage: KnockoutStage;
  match: MatchRecordWithOptionalStructured;
  requestedSourceSlotNumber?: number;
  eventSlotClaims: SlotClaimRecord[];
}): number {
  const maxSlots = getMaxSlotsForStage(params.bracketSize, params.sourceStage);
  if (maxSlots < 1) {
    throw new Error(`Stage "${params.sourceStage}" is not valid for a ${params.bracketSize}-team bracket.`);
  }

  const activeStageClaims = params.eventSlotClaims.filter(
    (c) => c.status === 'claimed' && c.targetStage === params.sourceStage
  );
  const keyA = normalizeStandingTeamKey(params.match.teamAName);
  const keyB = normalizeStandingTeamKey(params.match.teamBName);

  let derivedSlot: number | null = null;

  if (params.match.bracketSlotId && params.match.bracketSlotId.trim()) {
    const parsedSlot = parseBracketSlotId(params.match.bracketSlotId, {
      expectedStage: params.sourceStage,
      bracketSize: params.bracketSize,
    });
    derivedSlot = parsedSlot.slotNumber;
  }

  const teamAClaim = activeStageClaims.find((c) => c.teamKey === keyA);
  const teamBClaim = activeStageClaims.find((c) => c.teamKey === keyB);

  if (teamAClaim && teamBClaim && teamAClaim.targetSlotNumber !== teamBClaim.targetSlotNumber) {
    throw new Error(
      `Source match teams belong to different claimed slots in ${params.sourceStage} (${teamAClaim.targetSlotId} vs ${teamBClaim.targetSlotId}).`
    );
  }

  const claimDerivedSlot = teamAClaim?.targetSlotNumber ?? teamBClaim?.targetSlotNumber ?? null;
  if (claimDerivedSlot !== null) {
    if (derivedSlot !== null && derivedSlot !== claimDerivedSlot) {
      throw new Error(
        `Match bracketSlotId (${params.sourceStage}_${derivedSlot}) disagrees with confirmed slot claims (${params.sourceStage}_${claimDerivedSlot}).`
      );
    }
    derivedSlot = claimDerivedSlot;
  }

  if (derivedSlot !== null) {
    if (
      params.requestedSourceSlotNumber !== undefined &&
      params.requestedSourceSlotNumber !== derivedSlot
    ) {
      throw new Error(
        `Invalid sourceSlotNumber ${params.requestedSourceSlotNumber}: authoritative source match occupies ${params.sourceStage} slot #${derivedSlot}.`
      );
    }
  } else {
    if (
      params.requestedSourceSlotNumber !== undefined &&
      Number.isInteger(params.match.matchNumber) &&
      params.match.matchNumber >= 1 &&
      params.match.matchNumber <= maxSlots &&
      params.requestedSourceSlotNumber !== params.match.matchNumber
    ) {
      throw new Error(
        `Invalid sourceSlotNumber ${params.requestedSourceSlotNumber}: match #${params.match.matchNumber} maps to slot #${params.match.matchNumber} in "${params.sourceStage}".`
      );
    }
    derivedSlot =
      params.requestedSourceSlotNumber ??
      (Number.isInteger(params.match.matchNumber) && params.match.matchNumber >= 1 && params.match.matchNumber <= maxSlots
        ? params.match.matchNumber
        : NaN);
  }

  if (!Number.isInteger(derivedSlot) || derivedSlot < 1 || derivedSlot > maxSlots) {
    throw new Error(
      `Source slot number must be between 1 and ${maxSlots} for stage "${params.sourceStage}".`
    );
  }

  const targetSlotId = `${params.sourceStage}_${derivedSlot}`;
  const slotClaimsAtNum = activeStageClaims.filter((c) => c.targetSlotId === targetSlotId);
  for (const claim of slotClaimsAtNum) {
    if (claim.teamKey !== keyA && claim.teamKey !== keyB) {
      throw new Error(
        `Source slot ${targetSlotId} (${claim.targetSlotSide}) is claimed by "${claim.teamName}", which is not in source match #${params.match.matchNumber}.`
      );
    }
  }

  return derivedSlot;
}

export interface ResolvedAdvancementTarget {
  bracketSize: BracketSize;
  sourceStage: string;
  sourceSlotNumber: number | null;
  targetStage: KnockoutStage;
  targetSlotNumber: number;
  targetSlotSide: 'A' | 'B';
  targetSlotId: string;
  nextDownstreamStage: KnockoutStage | null;
  nextDownstreamSlotId: string | null;
  nextDownstreamSlotSide: 'A' | 'B' | null;
}

export function resolveAdvancementTarget(params: {
  bracketSize: BracketSize;
  sourceRoundName: string;
  sourceSlotNumber?: number;
  requestedTargetSlotId?: string;
  requestedTargetSlotSide?: 'A' | 'B';
}): ResolvedAdvancementTarget {
  const roundsOrder = getKnockoutRoundsForSize(params.bracketSize);
  const sourceStage = normalizeMatchStage(params.sourceRoundName);

  let targetStage: KnockoutStage;
  let targetSlotNumber: number;
  let targetSlotSide: 'A' | 'B';
  let resolvedSourceSlotNumber: number | null = null;

  if (sourceStage === 'group' || sourceStage === 'other') {
    targetStage = roundsOrder[0];
    const maxFirstRoundSlots = params.bracketSize / 2;

    if (!params.requestedTargetSlotId || !params.requestedTargetSlotSide) {
      throw new Error(
        `Group Stage advancement requires explicit targetSlotId and targetSlotSide ('A' or 'B').`
      );
    }
    const slotMatch = params.requestedTargetSlotId.match(/^([a-z0-9_]+)_(\d+)$/);
    if (!slotMatch || slotMatch[1] !== targetStage) {
      throw new Error(
        `Group Stage winners can only advance into opening knockout round "${targetStage}" for a ${params.bracketSize}-team bracket.`
      );
    }
    const parsedNum = Number(slotMatch[2]);
    if (!Number.isInteger(parsedNum) || parsedNum < 1 || parsedNum > maxFirstRoundSlots) {
      throw new Error(
        `Target slot number must be between 1 and ${maxFirstRoundSlots} for "${targetStage}".`
      );
    }
    if (params.requestedTargetSlotSide !== 'A' && params.requestedTargetSlotSide !== 'B') {
      throw new Error(`targetSlotSide must be 'A' or 'B'.`);
    }
    targetSlotNumber = parsedNum;
    targetSlotSide = params.requestedTargetSlotSide;
  } else {
    const stageIdx = roundsOrder.indexOf(sourceStage);
    if (stageIdx === -1) {
      throw new Error(
        `Stage "${sourceStage}" is not valid for a ${params.bracketSize}-team bracket.`
      );
    }
    if (sourceStage === 'final' || stageIdx >= roundsOrder.length - 1) {
      throw new Error('Final match determines the Champion and does not advance into a later round.');
    }

    const expectedSlotsInSourceRound = params.bracketSize / Math.pow(2, stageIdx + 1);
    const srcNum = params.sourceSlotNumber;
    if (typeof srcNum !== 'number' || !Number.isInteger(srcNum) || srcNum < 1 || srcNum > expectedSlotsInSourceRound) {
      throw new Error(
        `Source slot number must be between 1 and ${expectedSlotsInSourceRound} for stage "${sourceStage}".`
      );
    }
    resolvedSourceSlotNumber = srcNum;

    targetStage = roundsOrder[stageIdx + 1];
    targetSlotNumber = Math.ceil(srcNum / 2);
    targetSlotSide = srcNum % 2 === 1 ? 'A' : 'B';

    const canonicalSlotId = `${targetStage}_${targetSlotNumber}`;
    if (params.requestedTargetSlotId && params.requestedTargetSlotId !== canonicalSlotId) {
      throw new Error(
        `Invalid targetSlotId "${params.requestedTargetSlotId}": "${sourceStage}" #${srcNum} can only advance into "${canonicalSlotId}".`
      );
    }
    if (params.requestedTargetSlotSide && params.requestedTargetSlotSide !== targetSlotSide) {
      throw new Error(
        `Invalid targetSlotSide "${params.requestedTargetSlotSide}": "${sourceStage}" #${srcNum} must feed side "${targetSlotSide}" of "${canonicalSlotId}".`
      );
    }
  }

  const targetSlotId = `${targetStage}_${targetSlotNumber}`;
  const targetIdx = roundsOrder.indexOf(targetStage);
  let nextDownstreamStage: KnockoutStage | null = null;
  let nextDownstreamSlotId: string | null = null;
  let nextDownstreamSlotSide: 'A' | 'B' | null = null;

  if (targetIdx !== -1 && targetIdx < roundsOrder.length - 1) {
    nextDownstreamStage = roundsOrder[targetIdx + 1];
    const nextSlotNum = Math.ceil(targetSlotNumber / 2);
    nextDownstreamSlotId = `${nextDownstreamStage}_${nextSlotNum}`;
    nextDownstreamSlotSide = targetSlotNumber % 2 === 1 ? 'A' : 'B';
  }

  return {
    bracketSize: params.bracketSize,
    sourceStage,
    sourceSlotNumber: resolvedSourceSlotNumber,
    targetStage,
    targetSlotNumber,
    targetSlotSide,
    targetSlotId,
    nextDownstreamStage,
    nextDownstreamSlotId,
    nextDownstreamSlotSide,
  };
}

export interface VerifiedMatchWinner {
  winnerSide: 'A' | 'B';
  winnerTeamId: string;
  winnerTeamName: string;
  winnerTeamKey: string;
  loserTeamId: string;
  loserTeamName: string;
  loserTeamKey: string;
  tieBreakerMethod: 'score' | 'super_over' | 'penalties' | 'explicit';
  parsedScoreA: number | null;
  parsedScoreB: number | null;
}

export type MatchRecordWithOptionalStructured = TournamentMatch & {
  resultType?: 'decisive' | 'tie' | 'no_result';
  winnerSide?: 'A' | 'B';
  teamAScore?: number;
  teamBScore?: number;
  bracketSlotId?: string;
};

export function verifyCompletedMatchWinner(
  match: MatchRecordWithOptionalStructured
): VerifiedMatchWinner {
  if (match.status !== 'completed') {
    throw new Error(
      `Cannot advance winner from a "${match.status}" match. Match #${match.matchNumber} must be completed first.`
    );
  }

  const parsed = parseMatchScoreOutcome(match);
  if (parsed.outcome !== 'team_a_win' && parsed.outcome !== 'team_b_win') {
    throw new Error(
      parsed.warning ||
        `Match #${match.matchNumber} (${match.teamAName} vs ${match.teamBName}) does not have a decisive verified winner.`
    );
  }

  const derivedSide: 'A' | 'B' = parsed.outcome === 'team_a_win' ? 'A' : 'B';

  if (match.resultType !== undefined) {
    if (match.resultType !== 'decisive') {
      throw new Error(`Match #${match.matchNumber} structured resultType is "${match.resultType}", not decisive.`);
    }
    if (match.winnerSide !== undefined && match.winnerSide !== derivedSide) {
      throw new Error(
        `Match #${match.matchNumber} structured winnerSide ("${match.winnerSide}") disagrees with scoreSummary winner.`
      );
    }
  }

  const lower = (match.scoreSummary || '').toLowerCase();
  const hasExplicitPhrase = /\b(?:won|wins|beat|defeated|victory|winner|advances|advanced)\b/.test(lower);
  const tieBreakerMethod: VerifiedMatchWinner['tieBreakerMethod'] = /\bsuper\s*over\b/.test(lower)
    ? 'super_over'
    : /\b(?:penalties|pens|penalty|shootout)\b/.test(lower)
      ? 'penalties'
      : hasExplicitPhrase && (parsed.parsedScoreA === null || parsed.parsedScoreB === null || parsed.parsedScoreA === parsed.parsedScoreB)
        ? 'explicit'
        : 'score';

  if (derivedSide === 'A') {
    return {
      winnerSide: 'A',
      winnerTeamId: match.teamAId,
      winnerTeamName: match.teamAName.trim(),
      winnerTeamKey: normalizeStandingTeamKey(match.teamAName),
      loserTeamId: match.teamBId,
      loserTeamName: match.teamBName.trim(),
      loserTeamKey: normalizeStandingTeamKey(match.teamBName),
      tieBreakerMethod,
      parsedScoreA: parsed.parsedScoreA,
      parsedScoreB: parsed.parsedScoreB,
    };
  }

  return {
    winnerSide: 'B',
    winnerTeamId: match.teamBId,
    winnerTeamName: match.teamBName.trim(),
    winnerTeamKey: normalizeStandingTeamKey(match.teamBName),
    loserTeamId: match.teamAId,
    loserTeamName: match.teamAName.trim(),
    loserTeamKey: normalizeStandingTeamKey(match.teamAName),
    tieBreakerMethod,
    parsedScoreA: parsed.parsedScoreA,
    parsedScoreB: parsed.parsedScoreB,
  };
}

export function validateAndResolveKnockoutSlotForMatch(params: {
  stage: KnockoutStage;
  status: TournamentMatchStatus;
  teamAName: string;
  teamBName: string;
  requestedBracketSlotId?: string;
  bracketConfigSize?: BracketSize | null;
  eventSlotClaims: SlotClaimRecord[];
  existingMatches: MatchRecordWithOptionalStructured[];
  excludeMatchId?: string;
}): string | undefined {
  let parsedSlotId: string | undefined;

  if (params.requestedBracketSlotId && params.requestedBracketSlotId.trim()) {
    const parsed = parseBracketSlotId(params.requestedBracketSlotId, {
      expectedStage: params.stage,
      bracketSize: params.bracketConfigSize ?? undefined,
    });
    parsedSlotId = parsed.slotId;
  }

  if (params.status === 'cancelled') {
    return parsedSlotId;
  }

  if (parsedSlotId) {
    const occupied = params.existingMatches.find(
      (m) =>
        m.id !== params.excludeMatchId &&
        m.status !== 'cancelled' &&
        m.bracketSlotId === parsedSlotId
    );
    if (occupied) {
      throw new Error(
        `Bracket slot "${parsedSlotId}" is already occupied by ${occupied.roundName} Match #${occupied.matchNumber}.`
      );
    }
  }

  if (params.bracketConfigSize) {
    const roundsOrder = getKnockoutRoundsForSize(params.bracketConfigSize);
    if (!roundsOrder.includes(params.stage)) {
      throw new Error(
        `Stage "${params.stage}" is not part of this ${params.bracketConfigSize}-team tournament bracket.`
      );
    }
    const maxSlots = getMaxSlotsForStage(params.bracketConfigSize, params.stage);
    const activeInStage = params.existingMatches.filter(
      (m) =>
        m.id !== params.excludeMatchId &&
        m.status !== 'cancelled' &&
        normalizeMatchStage(m.roundName) === params.stage
    );
    if (activeInStage.length >= maxSlots) {
      throw new Error(
        `All ${maxSlots} fixture slots for "${params.stage}" are already scheduled in this ${params.bracketConfigSize}-team bracket.`
      );
    }
  }

  const activeStageClaims = params.eventSlotClaims.filter(
    (c) => c.status === 'claimed' && c.targetStage === params.stage
  );
  const isNonOpeningConfiguredStage =
    Boolean(params.bracketConfigSize) &&
    getKnockoutRoundsForSize(params.bracketConfigSize!)[0] !== params.stage;
  const enforceSlotClaims = activeStageClaims.length > 0 || isNonOpeningConfiguredStage;

  if (!enforceSlotClaims && !parsedSlotId) {
    return undefined;
  }

  const keyA = normalizeStandingTeamKey(params.teamAName);
  const keyB = normalizeStandingTeamKey(params.teamBName);

  if (parsedSlotId) {
    const claimA = activeStageClaims.find(
      (c) => c.targetSlotId === parsedSlotId && c.targetSlotSide === 'A'
    );
    const claimB = activeStageClaims.find(
      (c) => c.targetSlotId === parsedSlotId && c.targetSlotSide === 'B'
    );

    if (claimA && claimA.teamKey !== keyA) {
      throw new Error(
        `Slot ${parsedSlotId} (Side A) is claimed by "${claimA.teamName}", not "${params.teamAName}".`
      );
    }
    if (claimB && claimB.teamKey !== keyB) {
      throw new Error(
        `Slot ${parsedSlotId} (Side B) is claimed by "${claimB.teamName}", not "${params.teamBName}".`
      );
    }

    const wrongSlotClaim = activeStageClaims.find(
      (c) => (c.teamKey === keyA || c.teamKey === keyB) && c.targetSlotId !== parsedSlotId
    );
    if (wrongSlotClaim) {
      throw new Error(
        `Team "${wrongSlotClaim.teamName}" is confirmed for slot ${wrongSlotClaim.targetSlotId}, not ${parsedSlotId}.`
      );
    }

    if (enforceSlotClaims && (!claimA || !claimB)) {
      throw new Error(
        `Slot ${parsedSlotId} requires both Side A and Side B winner advancements to be confirmed before scheduling this knockout match.`
      );
    }
    return parsedSlotId;
  }

  const teamAClaim = activeStageClaims.find((c) => c.teamKey === keyA);
  const teamBClaim = activeStageClaims.find((c) => c.teamKey === keyB);

  if (!teamAClaim || !teamBClaim) {
    throw new Error(
      `Both competing teams must have confirmed slot claims in "${params.stage}" before scheduling this knockout match.`
    );
  }
  if (teamAClaim.targetSlotId !== teamBClaim.targetSlotId || teamAClaim.targetSlotSide === teamBClaim.targetSlotSide) {
    throw new Error(
      `Teams "${params.teamAName}" (${teamAClaim.targetSlotId} ${teamAClaim.targetSlotSide}) and "${params.teamBName}" (${teamBClaim.targetSlotId} ${teamBClaim.targetSlotSide}) do not belong to opposite sides of the same bracket slot.`
    );
  }

  const occupied = params.existingMatches.find(
    (m) =>
      m.id !== params.excludeMatchId &&
      m.status !== 'cancelled' &&
      m.bracketSlotId === teamAClaim.targetSlotId
  );
  if (occupied) {
    throw new Error(
      `Bracket slot "${teamAClaim.targetSlotId}" is already occupied by ${occupied.roundName} Match #${occupied.matchNumber}.`
    );
  }

  return teamAClaim.targetSlotId;
}

export function validateMatchFields(input: {
  roundName: string;
  matchNumber: number;
  teamAName: string;
  teamBName: string;
  matchDate: string;
  matchTime: string;
  venue: string;
  status: TournamentMatchStatus;
  scoreSummary?: string;
  notes?: string;
}): void {
  const round = input.roundName.trim();
  const teamA = input.teamAName.trim();
  const teamB = input.teamBName.trim();
  const venue = input.venue.trim();
  const score = (input.scoreSummary || '').trim();
  const notes = (input.notes || '').trim();

  if (round.length < 2 || round.length > 64) {
    throw new Error('Round name must be between 2 and 64 characters.');
  }
  if (!Number.isInteger(input.matchNumber) || input.matchNumber < 1 || input.matchNumber > 500) {
    throw new Error('Match number must be an integer between 1 and 500.');
  }
  if (teamA.length < 2 || teamA.length > 80 || teamB.length < 2 || teamB.length > 80) {
    throw new Error('Both Team A and Team B names must be between 2 and 80 characters.');
  }
  if (teamA.toLowerCase() === teamB.toLowerCase()) {
    throw new Error('A team cannot be scheduled against itself.');
  }
  if (!isValidCalendarDate(input.matchDate.trim())) {
    throw new Error('Match date must be a valid calendar date (YYYY-MM-DD).');
  }
  if (!isValidTime24(input.matchTime.trim())) {
    throw new Error('Match time must use 24-hour HH:MM format.');
  }
  if (venue.length < 2 || venue.length > 160) {
    throw new Error('Venue must be between 2 and 160 characters.');
  }
  if (!['scheduled', 'live', 'completed', 'postponed', 'cancelled'].includes(input.status)) {
    throw new Error(`Invalid match status "${input.status}".`);
  }
  if (score.length > 120) {
    throw new Error('Score / result must be 120 characters or fewer.');
  }
  if (notes.length > 300) {
    throw new Error('Notes must be 300 characters or fewer.');
  }
}

export function checkScheduleConflicts(
  candidate: {
    matchId?: string;
    roundName: string;
    matchNumber: number;
    teamAName: string;
    teamBName: string;
    matchDate: string;
    matchTime: string;
    venue: string;
    status: TournamentMatchStatus;
  },
  existingMatches: TournamentMatch[]
): void {
  if (candidate.status === 'cancelled') return;

  const keyA = normalizeStandingTeamKey(candidate.teamAName);
  const keyB = normalizeStandingTeamKey(candidate.teamBName);
  const roundNorm = candidate.roundName.trim().toLowerCase();
  const venueNorm = candidate.venue.trim().toLowerCase();

  for (const m of existingMatches) {
    if (candidate.matchId && m.id === candidate.matchId) continue;
    if (m.status === 'cancelled') continue;

    if (m.roundName.trim().toLowerCase() === roundNorm && m.matchNumber === candidate.matchNumber) {
      throw new Error(`Duplicate match #${candidate.matchNumber} already exists in ${candidate.roundName}.`);
    }

    if (m.matchDate === candidate.matchDate && m.matchTime === candidate.matchTime) {
      if (m.venue.trim().toLowerCase() === venueNorm) {
        throw new Error(
          `Venue scheduling conflict: "${m.venue}" is already booked at ${m.matchDate} ${m.matchTime} (Match #${m.matchNumber}).`
        );
      }
      const mKeyA = normalizeStandingTeamKey(m.teamAName);
      const mKeyB = normalizeStandingTeamKey(m.teamBName);
      if (mKeyA === keyA || mKeyB === keyA || mKeyA === keyB || mKeyB === keyB) {
        throw new Error(
          `Team scheduling conflict: one of the selected teams already has Match #${m.matchNumber} at ${m.matchDate} ${m.matchTime}.`
        );
      }
    }
  }
}
