import type { TournamentMatch, TournamentTeamRegistration } from '../types/models';
import {
  computeTournamentStandings,
  normalizeStandingTeamKey,
  parseMatchScoreOutcome,
  type ParsedMatchOutcome,
  type TournamentStandingsSummary,
} from './tournamentStandings';

export type BracketSize = 4 | 8 | 16 | 32;

export const SUPPORTED_BRACKET_SIZES: readonly BracketSize[] = [4, 8, 16, 32];

export type BracketStage =
  | 'group'
  | 'round_of_32'
  | 'round_of_16'
  | 'quarter_final'
  | 'semi_final'
  | 'final'
  | 'other';

export type KnockoutStage = Exclude<BracketStage, 'group' | 'other'>;

export interface BracketTeamSeed {
  seed: number;
  teamKey: string;
  teamName: string;
  isBye: boolean;
  groupPoints: number;
  groupWins: number;
}

export type BracketMatchSourceType = 'saved_match' | 'calculated_preview' | 'bye';

export interface BracketSlotMatch {
  slotId: string;
  stage: KnockoutStage;
  roundLabel: string;
  slotIndex: number; // 0-based index within the round
  sourceType: BracketMatchSourceType;
  savedMatch: TournamentMatch | null;
  parsedOutcome: ParsedMatchOutcome | null;
  teamAName: string;
  teamAKey: string | null;
  teamASeed: number | null;
  teamAIsBye: boolean;
  teamBName: string;
  teamBKey: string | null;
  teamBSeed: number | null;
  teamBIsBye: boolean;
  advancingTeamName: string | null;
  advancingTeamKey: string | null;
  advancingSeed: number | null;
  tieBreakerMethod: 'score' | 'super_over' | 'penalties' | 'bye' | 'explicit' | null;
  unresolvedWarning: string | null;
  feederSlotIds: [string, string] | null;
}

export interface BracketRoundColumn {
  stage: KnockoutStage;
  label: string;
  matches: BracketSlotMatch[];
}

export interface WinnerAdvancementSuggestion {
  id: string;
  fromLabel: string;
  toLabel: string;
  teamName: string;
  teamKey: string;
  reason: string;
  alreadySavedInNextRound: boolean;
}

export interface ChampionSummary {
  teamKey: string;
  teamName: string;
  runnerUpKey: string | null;
  runnerUpName: string | null;
  decidedBy: 'score' | 'super_over' | 'penalties' | 'explicit';
  finalMatchId: string;
  finalScoreSummary?: string;
}

export interface TournamentBracketPreview {
  bracketSize: BracketSize;
  totalDistinctTeams: number;
  byeCount: number;
  hasGroupStage: boolean;
  groupMatches: TournamentMatch[];
  seededTeams: BracketTeamSeed[];
  rounds: BracketRoundColumn[];
  advancementSuggestions: WinnerAdvancementSuggestion[];
  warnings: string[];
  champion: ChampionSummary | null;
  isReadOnlyPreview: true;
}

const STAGE_LABELS: Record<KnockoutStage, string> = {
  round_of_32: 'Round of 32',
  round_of_16: 'Round of 16',
  quarter_final: 'Quarter-Finals',
  semi_final: 'Semi-Finals',
  final: 'Final',
};

export function normalizeMatchStage(roundName: string): BracketStage {
  const lower = (roundName || '').trim().toLowerCase();
  if (!lower) return 'other';

  if (/\b(?:group|pool|league|qualifier|prelim|round[\s_-]*robin)\b/.test(lower)) {
    return 'group';
  }
  if (/\b(?:round[\s_-]*of[\s_-]*32|r[\s_-]*32|last[\s_-]*32)\b/.test(lower)) {
    return 'round_of_32';
  }
  if (/\b(?:round[\s_-]*of[\s_-]*16|r[\s_-]*16|last[\s_-]*16|pre[-\s]*quarter)\b/.test(lower)) {
    return 'round_of_16';
  }
  if (/\b(?:quarter[-\s]*finals?|quarters?|qf|q\s*[1-4])\b/.test(lower)) {
    return 'quarter_final';
  }
  if (/\b(?:semi[-\s]*finals?|semis?|sf|s\s*[1-2])\b/.test(lower)) {
    return 'semi_final';
  }
  if (/\b(?:final|finals|grand[\s_-]*final|championship)\b/.test(lower)) {
    return 'final';
  }
  return 'other';
}

export function getCanonicalSeedOrder(size: BracketSize): number[] {
  let seeds = [1, 2];
  while (seeds.length < size) {
    const nextRoundTotal = seeds.length * 2 + 1;
    const expanded: number[] = [];
    for (const s of seeds) {
      expanded.push(s, nextRoundTotal - s);
    }
    seeds = expanded;
  }
  return seeds;
}

export function getKnockoutRoundsForSize(size: BracketSize): KnockoutStage[] {
  if (size === 32) return ['round_of_32', 'round_of_16', 'quarter_final', 'semi_final', 'final'];
  if (size === 16) return ['round_of_16', 'quarter_final', 'semi_final', 'final'];
  if (size === 8) return ['quarter_final', 'semi_final', 'final'];
  return ['semi_final', 'final'];
}

export function inferBracketSize(
  teamCount: number,
  matches: TournamentMatch[] = [],
  requestedSize?: BracketSize
): BracketSize {
  if (requestedSize && SUPPORTED_BRACKET_SIZES.includes(requestedSize)) {
    return requestedSize;
  }
  const stages = new Set(matches.map((m) => normalizeMatchStage(m.roundName)));
  if (stages.has('round_of_32') || teamCount > 16) return 32;
  if (stages.has('round_of_16') || teamCount > 8) return 16;
  if (stages.has('quarter_final') || teamCount > 4) return 8;
  return 4;
}

function detectTieBreakerMethod(
  scoreSummary?: string | null
): 'score' | 'super_over' | 'penalties' | 'explicit' {
  const lower = (scoreSummary || '').toLowerCase();
  if (/\bsuper\s*over\b/.test(lower)) return 'super_over';
  if (/\b(?:penalties|pens|penalty|shootout)\b/.test(lower)) return 'penalties';
  if (/\b(?:won|wins|beat|defeated|victory|winner|advances)\b/.test(lower) && !/\d/.test(lower)) {
    return 'explicit';
  }
  return 'score';
}

function collectSeededTeams(params: {
  standings: TournamentStandingsSummary;
  matches: TournamentMatch[];
  participatingTeams?: string[];
  registeredTeams?: TournamentTeamRegistration[];
}): BracketTeamSeed[] {
  const seen = new Map<string, { name: string; points: number; wins: number }>();

  const register = (rawName: string, points = 0, wins = 0) => {
    const clean = rawName.trim();
    if (!clean || clean.toLowerCase() === 'bye' || clean.toLowerCase() === 'tbd') return;
    const key = normalizeStandingTeamKey(clean);
    const existing = seen.get(key);
    if (!existing) {
      seen.set(key, { name: clean, points, wins });
    } else if (existing.name === existing.name.toLowerCase() && clean !== clean.toLowerCase()) {
      existing.name = clean;
    }
  };

  // Standings rows are already ranked by points desc -> wins desc -> ties desc -> name asc
  for (const row of params.standings.rows) {
    register(row.teamName, row.points, row.won);
  }
  for (const name of params.participatingTeams || []) {
    register(name);
  }
  for (const team of params.registeredTeams || []) {
    if (team.status === 'approved' || team.status === 'checked_in') {
      register(team.teamName);
    }
  }
  for (const m of params.matches) {
    register(m.teamAName);
    register(m.teamBName);
  }

  return Array.from(seen.entries()).map(([teamKey, info], idx) => ({
    seed: idx + 1,
    teamKey,
    teamName: info.name,
    isBye: false,
    groupPoints: info.points,
    groupWins: info.wins,
  }));
}

function isPlaceholderMatch(
  savedMatch: TournamentMatch,
  candidateAKey: string | null,
  candidateBKey: string | null
): boolean {
  const aKey = normalizeStandingTeamKey(savedMatch.teamAName);
  const bKey = normalizeStandingTeamKey(savedMatch.teamBName);
  if (!candidateAKey && !candidateBKey) return false;
  if (candidateAKey && candidateBKey) {
    return (
      (aKey === candidateAKey && bKey === candidateBKey) ||
      (aKey === candidateBKey && bKey === candidateAKey)
    );
  }
  const single = candidateAKey || candidateBKey;
  return aKey === single || bKey === single;
}

export function buildTournamentBracketPreview(params: {
  matches: TournamentMatch[];
  standings: TournamentStandingsSummary;
  participatingTeams?: string[];
  registeredTeams?: TournamentTeamRegistration[];
  targetSize?: BracketSize;
}): TournamentBracketPreview {
  const warnings: string[] = [];
  const groupMatches = params.matches.filter((m) => {
    const st = normalizeMatchStage(m.roundName);
    return st === 'group' || st === 'other';
  });

  const groupStandings = computeTournamentStandings({
    matches: groupMatches,
    participatingTeams: params.participatingTeams,
    registeredTeams: params.registeredTeams,
    pointsConfig: params.standings.pointsConfig,
  });

  const seededTeams = collectSeededTeams({
    standings: groupStandings,
    matches: params.matches,
    participatingTeams: params.participatingTeams,
    registeredTeams: params.registeredTeams,
  });

  const bracketSize = inferBracketSize(seededTeams.length, params.matches, params.targetSize);
  const roundsOrder = getKnockoutRoundsForSize(bracketSize);
  const seedOrder = getCanonicalSeedOrder(bracketSize);

  const seedByNumber = new Map<number, BracketTeamSeed>();
  for (let s = 1; s <= bracketSize; s++) {
    const team = seededTeams[s - 1];
    if (team) {
      seedByNumber.set(s, team);
    } else {
      seedByNumber.set(s, {
        seed: s,
        teamKey: `bye_${s}`,
        teamName: 'BYE',
        isBye: true,
        groupPoints: 0,
        groupWins: 0,
      });
    }
  }

  const byeCount = Math.max(0, bracketSize - seededTeams.length);

  // Index saved knockout matches by stage sorted by matchNumber
  const savedByStage = new Map<KnockoutStage, TournamentMatch[]>();
  for (const stage of roundsOrder) {
    savedByStage.set(stage, []);
  }
  for (const m of params.matches) {
    const st = normalizeMatchStage(m.roundName);
    if (st !== 'group' && st !== 'other') {
      const list = savedByStage.get(st);
      if (list) list.push(m);
    }
  }
  for (const list of savedByStage.values()) {
    list.sort((a, b) => (a.matchNumber ?? 0) - (b.matchNumber ?? 0));
  }

  const rounds: BracketRoundColumn[] = [];
  const advancementSuggestions: WinnerAdvancementSuggestion[] = [];
  const usedSavedIds = new Set<string>();
  const seedLookupByKey = new Map(seededTeams.map((t) => [t.teamKey, t.seed]));

  const evaluateSavedKnockoutMatch = (
    m: TournamentMatch
  ): {
    parsed: ParsedMatchOutcome;
    winnerName: string | null;
    winnerKey: string | null;
    runnerUpName: string | null;
    runnerUpKey: string | null;
    tieBreaker: 'score' | 'super_over' | 'penalties' | 'explicit' | null;
    warning: string | null;
  } => {
    const parsed = parseMatchScoreOutcome(m);
    if (m.status !== 'completed') {
      return {
        parsed,
        winnerName: null,
        winnerKey: null,
        runnerUpName: null,
        runnerUpKey: null,
        tieBreaker: null,
        warning: null,
      };
    }

    if (parsed.outcome === 'team_a_win' || parsed.outcome === 'team_b_win') {
      return {
        parsed,
        winnerName: parsed.winnerTeamName,
        winnerKey: parsed.winnerTeamKey,
        runnerUpName: parsed.loserTeamName,
        runnerUpKey: parsed.loserTeamKey,
        tieBreaker: detectTieBreakerMethod(m.scoreSummary),
        warning: null,
      };
    }

    const reason =
      parsed.outcome === 'tie'
        ? `${m.roundName} Match #${m.matchNumber} ended in a tie/draw — add a Super Over, penalty shootout, or explicit winner before advancing.`
        : parsed.outcome === 'no_result'
          ? `${m.roundName} Match #${m.matchNumber} ended as No Result — organizer tie-breaker/replay decision required before advancing.`
          : parsed.warning ||
            `${m.roundName} Match #${m.matchNumber} is completed without a parseable winner.`;

    return {
      parsed,
      winnerName: null,
      winnerKey: null,
      runnerUpName: null,
      runnerUpKey: null,
      tieBreaker: null,
      warning: reason,
    };
  };

  for (let rIdx = 0; rIdx < roundsOrder.length; rIdx++) {
    const stage = roundsOrder[rIdx];
    const roundLabel = STAGE_LABELS[stage];
    const expectedMatchCount = bracketSize / Math.pow(2, rIdx + 1);
    const stageSavedMatches = savedByStage.get(stage) || [];
    const prevRoundMatches = rIdx > 0 ? rounds[rIdx - 1].matches : null;

    const slots: BracketSlotMatch[] = [];

    for (let sIdx = 0; sIdx < expectedMatchCount; sIdx++) {
      const slotId = `${stage}_${sIdx + 1}`;
      let candidateAName: string;
      let candidateAKey: string | null;
      let candidateASeed: number | null;
      let candidateAIsBye = false;

      let candidateBName: string;
      let candidateBKey: string | null;
      let candidateBSeed: number | null;
      let candidateBIsBye = false;

      let feederSlotIds: [string, string] | null = null;

      if (rIdx === 0) {
        const seedA = seedByNumber.get(seedOrder[sIdx * 2])!;
        const seedB = seedByNumber.get(seedOrder[sIdx * 2 + 1])!;
        candidateAName = seedA.teamName;
        candidateAKey = seedA.isBye ? null : seedA.teamKey;
        candidateASeed = seedA.isBye ? null : seedA.seed;
        candidateAIsBye = seedA.isBye;

        candidateBName = seedB.teamName;
        candidateBKey = seedB.isBye ? null : seedB.teamKey;
        candidateBSeed = seedB.isBye ? null : seedB.seed;
        candidateBIsBye = seedB.isBye;
      } else {
        const feederA = prevRoundMatches![sIdx * 2];
        const feederB = prevRoundMatches![sIdx * 2 + 1];
        feederSlotIds = [feederA.slotId, feederB.slotId];

        if (feederA.advancingTeamName && feederA.advancingTeamKey) {
          candidateAName = feederA.advancingTeamName;
          candidateAKey = feederA.advancingTeamKey;
          candidateASeed = feederA.advancingSeed;
        } else if (feederA.teamAIsBye && feederA.teamBIsBye) {
          candidateAName = 'BYE';
          candidateAKey = null;
          candidateASeed = null;
          candidateAIsBye = true;
        } else {
          candidateAName = `Winner of ${feederA.roundLabel} #${feederA.slotIndex + 1}`;
          candidateAKey = null;
          candidateASeed = null;
        }

        if (feederB.advancingTeamName && feederB.advancingTeamKey) {
          candidateBName = feederB.advancingTeamName;
          candidateBKey = feederB.advancingTeamKey;
          candidateBSeed = feederB.advancingSeed;
        } else if (feederB.teamAIsBye && feederB.teamBIsBye) {
          candidateBName = 'BYE';
          candidateBKey = null;
          candidateBSeed = null;
          candidateBIsBye = true;
        } else {
          candidateBName = `Winner of ${feederB.roundLabel} #${feederB.slotIndex + 1}`;
          candidateBKey = null;
          candidateBSeed = null;
        }
      }

      // Bind a real saved knockout match if one matches the participants or sits sequentially in this round
      let matchedSaved =
        stageSavedMatches.find(
          (m) => !usedSavedIds.has(m.id) && isPlaceholderMatch(m, candidateAKey, candidateBKey)
        ) || null;
      if (!matchedSaved && stageSavedMatches[sIdx] && !usedSavedIds.has(stageSavedMatches[sIdx].id)) {
        // Only fallback-bind if not already matching another slot
        const unused = stageSavedMatches[sIdx];
        const fitsLaterSlot =
          rIdx === 0 &&
          Array.from({ length: expectedMatchCount - sIdx - 1 }, (_, offset) => sIdx + 1 + offset).some(
            (laterIdx) => {
              const lA = seedByNumber.get(seedOrder[laterIdx * 2]);
              const lB = seedByNumber.get(seedOrder[laterIdx * 2 + 1]);
              return isPlaceholderMatch(
                unused,
                lA?.isBye ? null : lA?.teamKey ?? null,
                lB?.isBye ? null : lB?.teamKey ?? null
              );
            }
          );
        if (!fitsLaterSlot) {
          matchedSaved = unused;
        }
      }

      if (matchedSaved) {
        usedSavedIds.add(matchedSaved.id);
        const evalRes = evaluateSavedKnockoutMatch(matchedSaved);
        if (evalRes.warning) {
          warnings.push(evalRes.warning);
        }

        const keyA = normalizeStandingTeamKey(matchedSaved.teamAName);
        const keyB = normalizeStandingTeamKey(matchedSaved.teamBName);
        const advKey = evalRes.winnerKey;

        slots.push({
          slotId,
          stage,
          roundLabel,
          slotIndex: sIdx,
          sourceType: 'saved_match',
          savedMatch: matchedSaved,
          parsedOutcome: evalRes.parsed,
          teamAName: matchedSaved.teamAName,
          teamAKey: keyA,
          teamASeed: seedLookupByKey.get(keyA) ?? candidateASeed,
          teamAIsBye: false,
          teamBName: matchedSaved.teamBName,
          teamBKey: keyB,
          teamBSeed: seedLookupByKey.get(keyB) ?? candidateBSeed,
          teamBIsBye: false,
          advancingTeamName: evalRes.winnerName,
          advancingTeamKey: advKey,
          advancingSeed: advKey ? seedLookupByKey.get(advKey) ?? null : null,
          tieBreakerMethod: evalRes.tieBreaker,
          unresolvedWarning: evalRes.warning,
          feederSlotIds,
        });
      } else if (candidateAIsBye !== candidateBIsBye) {
        // Automatic Bye progression in preview when one side is a BYE
        const advName = candidateAIsBye ? candidateBName : candidateAName;
        const advKey = candidateAIsBye ? candidateBKey : candidateAKey;
        const advSeed = candidateAIsBye ? candidateBSeed : candidateASeed;
        slots.push({
          slotId,
          stage,
          roundLabel,
          slotIndex: sIdx,
          sourceType: 'bye',
          savedMatch: null,
          parsedOutcome: null,
          teamAName: candidateAName,
          teamAKey: candidateAKey,
          teamASeed: candidateASeed,
          teamAIsBye: candidateAIsBye,
          teamBName: candidateBName,
          teamBKey: candidateBKey,
          teamBSeed: candidateBSeed,
          teamBIsBye: candidateBIsBye,
          advancingTeamName: advName,
          advancingTeamKey: advKey,
          advancingSeed: advSeed,
          tieBreakerMethod: 'bye',
          unresolvedWarning: null,
          feederSlotIds,
        });
      } else {
        slots.push({
          slotId,
          stage,
          roundLabel,
          slotIndex: sIdx,
          sourceType: 'calculated_preview',
          savedMatch: null,
          parsedOutcome: null,
          teamAName: candidateAName,
          teamAKey: candidateAKey,
          teamASeed: candidateASeed,
          teamAIsBye: candidateAIsBye,
          teamBName: candidateBName,
          teamBKey: candidateBKey,
          teamBSeed: candidateBSeed,
          teamBIsBye: candidateBIsBye,
          advancingTeamName: null,
          advancingTeamKey: null,
          advancingSeed: null,
          tieBreakerMethod: null,
          unresolvedWarning: null,
          feederSlotIds,
        });
      }
    }

    rounds.push({
      stage,
      label: roundLabel,
      matches: slots,
    });
  }

  // Generate Group Stage -> first Knockout Round advancement suggestions when Group Stage has completed winners/leaders
  if (groupMatches.length > 0 && rounds.length > 0) {
    const firstKoRound = rounds[0];
    for (const m of groupMatches) {
      const parsed = parseMatchScoreOutcome(m);
      if (m.status === 'completed' && parsed.winnerTeamName && parsed.winnerTeamKey) {
        const alreadyInKo = firstKoRound.matches.some(
          (slot) =>
            slot.sourceType === 'saved_match' &&
            (slot.teamAKey === parsed.winnerTeamKey || slot.teamBKey === parsed.winnerTeamKey)
        );
        const targetSlot = firstKoRound.matches.find(
          (slot) => slot.teamAKey === parsed.winnerTeamKey || slot.teamBKey === parsed.winnerTeamKey
        );
        advancementSuggestions.push({
          id: `grp_${m.id}`,
          fromLabel: `${m.roundName} Match #${m.matchNumber}`,
          toLabel: targetSlot
            ? `${firstKoRound.label} #${targetSlot.slotIndex + 1}`
            : firstKoRound.label,
          teamName: parsed.winnerTeamName,
          teamKey: parsed.winnerTeamKey,
          reason: `Won ${m.roundName} Match #${m.matchNumber} (${m.scoreSummary || 'decisive result'})`,
          alreadySavedInNextRound: alreadyInKo,
        });
      }
    }
  }

  // Generate Knockout round-to-next-round winner advancement suggestions
  for (let rIdx = 0; rIdx < rounds.length - 1; rIdx++) {
    const currentRound = rounds[rIdx];
    const nextRound = rounds[rIdx + 1];

    for (const slot of currentRound.matches) {
      if (!slot.advancingTeamName || !slot.advancingTeamKey) continue;
      const nextSlot = nextRound.matches[Math.floor(slot.slotIndex / 2)];
      if (!nextSlot) continue;

      const alreadySaved =
        nextSlot.sourceType === 'saved_match' &&
        (nextSlot.teamAKey === slot.advancingTeamKey || nextSlot.teamBKey === slot.advancingTeamKey);

      advancementSuggestions.push({
        id: `adv_${slot.slotId}`,
        fromLabel: `${currentRound.label} #${slot.slotIndex + 1}`,
        toLabel: `${nextRound.label} #${nextSlot.slotIndex + 1}`,
        teamName: slot.advancingTeamName,
        teamKey: slot.advancingTeamKey,
        reason:
          slot.tieBreakerMethod === 'bye'
            ? 'Advances automatically via Bye'
            : slot.tieBreakerMethod === 'super_over'
              ? 'Won via Super Over tie-breaker'
              : slot.tieBreakerMethod === 'penalties'
                ? 'Won via Penalty Shootout'
                : `Won ${currentRound.label} #${slot.slotIndex + 1}`,
        alreadySavedInNextRound: alreadySaved,
      });
    }
  }

  // Determine Champion & Runner-Up strictly from a completed decisive saved Final match
  let champion: ChampionSummary | null = null;
  const finalColumn = rounds[rounds.length - 1];
  const finalSlot = finalColumn?.stage === 'final' ? finalColumn.matches[0] : null;
  if (
    finalSlot &&
    finalSlot.sourceType === 'saved_match' &&
    finalSlot.savedMatch?.status === 'completed' &&
    finalSlot.advancingTeamName &&
    finalSlot.advancingTeamKey
  ) {
    const m = finalSlot.savedMatch;
    const keyA = normalizeStandingTeamKey(m.teamAName);
    const winnerIsA = finalSlot.advancingTeamKey === keyA;
    champion = {
      teamKey: finalSlot.advancingTeamKey,
      teamName: finalSlot.advancingTeamName,
      runnerUpKey: winnerIsA ? normalizeStandingTeamKey(m.teamBName) : keyA,
      runnerUpName: winnerIsA ? m.teamBName : m.teamAName,
      decidedBy:
        finalSlot.tieBreakerMethod && finalSlot.tieBreakerMethod !== 'bye'
          ? finalSlot.tieBreakerMethod
          : 'score',
      finalMatchId: m.id,
      finalScoreSummary: m.scoreSummary,
    };
  }

  return {
    bracketSize,
    totalDistinctTeams: seededTeams.length,
    byeCount,
    hasGroupStage: groupMatches.length > 0,
    groupMatches,
    seededTeams,
    rounds,
    advancementSuggestions,
    warnings: Array.from(new Set(warnings)),
    champion,
    isReadOnlyPreview: true,
  };
}
