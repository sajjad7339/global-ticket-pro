import type { TournamentMatch, TournamentTeamRegistration } from '../types/models';
import { normalizeMatchScoreSummary } from './matchScore';

export type MatchOutcomeType =
  | 'team_a_win'
  | 'team_b_win'
  | 'tie'
  | 'no_result'
  | 'unparsed'
  | 'not_completed';

export interface ParsedMatchOutcome {
  matchId: string;
  matchNumber: number;
  outcome: MatchOutcomeType;
  winnerTeamKey: string | null;
  winnerTeamName: string | null;
  loserTeamKey: string | null;
  loserTeamName: string | null;
  parsedScoreA: number | null;
  parsedScoreB: number | null;
  warning: string | null;
}

export interface TournamentPointsConfig {
  win: number;
  tie: number;
  noResult: number;
  loss: number;
}

export const DEFAULT_POINTS_CONFIG: TournamentPointsConfig = {
  win: 2,
  tie: 1,
  noResult: 1,
  loss: 0,
};

export const FOOTBALL_POINTS_CONFIG: TournamentPointsConfig = {
  win: 3,
  tie: 1,
  noResult: 1,
  loss: 0,
};

export function getPointsConfigForSport(categoryOrSport?: string | null): TournamentPointsConfig {
  const lower = (categoryOrSport || '').trim().toLowerCase();
  if (lower.includes('football') || lower.includes('soccer') || lower.includes('futsal')) {
    return FOOTBALL_POINTS_CONFIG;
  }
  return DEFAULT_POINTS_CONFIG;
}

export function normalizeStandingTeamKey(teamName: string): string {
  const raw = teamName.trim().toLowerCase();
  const slug = raw
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 64);
  if (slug.length >= 2) return slug;
  let hash = 0;
  for (let i = 0; i < raw.length; i++) {
    hash = (hash * 31 + raw.charCodeAt(i)) >>> 0;
  }
  return `team_${hash.toString(36)}`;
}

export interface TournamentStandingRow {
  rank: number;
  teamKey: string;
  teamName: string;
  played: number;
  won: number;
  lost: number;
  tied: number;
  noResult: number;
  points: number;
}

export interface TournamentStandingsSummary {
  pointsConfig: TournamentPointsConfig;
  rows: TournamentStandingRow[];
  parsedMatchesById: Record<string, ParsedMatchOutcome>;
  unparsedCompletedMatches: { match: TournamentMatch; warning: string }[];
  completedCount: number;
  countedCount: number;
}

function normalizeTextForSearch(text: string): string {
  return text.replace(/\s+/g, ' ').trim().toLowerCase();
}

function escapeRegex(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

interface TeamSpan {
  side: 'A' | 'B';
  start: number;
  end: number;
}

function findTeamSpans(haystackLower: string, teamAName: string, teamBName: string): TeamSpan[] {
  const normA = normalizeTextForSearch(teamAName);
  const normB = normalizeTextForSearch(teamBName);
  const candidates: { side: 'A' | 'B'; norm: string }[] = [];
  if (normA) candidates.push({ side: 'A', norm: normA });
  if (normB) candidates.push({ side: 'B', norm: normB });

  // Match longer team names first so a prefix name doesn't steal a longer team's match.
  candidates.sort((a, b) => b.norm.length - a.norm.length);

  const occupied: { start: number; end: number }[] = [];
  const spans: TeamSpan[] = [];

  for (const cand of candidates) {
    const pattern = new RegExp(`(^|[^a-z0-9])(${escapeRegex(cand.norm)})(?=$|[^a-z0-9])`, 'g');
    let match: RegExpExecArray | null;
    while ((match = pattern.exec(haystackLower)) !== null) {
      const start = match.index + match[1].length;
      const end = start + match[2].length;
      const overlaps = occupied.some((o) => start < o.end && end > o.start);
      if (!overlaps) {
        occupied.push({ start, end });
        spans.push({ side: cand.side, start, end });
        break;
      }
    }
  }

  return spans.sort((a, b) => a.start - b.start);
}

function hasMalformedTrailingSlash(segment: string): boolean {
  return /\d+\s*\/(?:\s*$|\s+[^0-9])/.test(segment);
}

function stripParentheticalNotes(segment: string): string {
  return segment.replace(/\([^)]*\)/g, ' ');
}

function extractScoreTokens(segment: string): number[] {
  if (hasMalformedTrailingSlash(segment)) {
    return [];
  }
  const cleaned = stripParentheticalNotes(segment);
  const tokens: number[] = [];
  // Matches either cricket "180/5" (takes primary runs 180) or standalone integer "2".
  // Disallows decimals like "19.4" (overs) or hyphenated dates.
  const regex = /(?:^|[^0-9./])(\d{1,4})(?:\s*\/\s*(\d{1,2}))?(?=$|[^0-9./])/g;
  let m: RegExpExecArray | null;
  while ((m = regex.exec(cleaned)) !== null) {
    const primary = Number(m[1]);
    if (Number.isFinite(primary)) {
      tokens.push(primary);
    }
  }
  return tokens;
}

function detectExplicitWinner(
  rawLower: string,
  teamAName: string,
  teamBName: string
): 'A' | 'B' | null {
  const normA = normalizeTextForSearch(teamAName);
  const normB = normalizeTextForSearch(teamBName);
  const checks: { side: 'A' | 'B'; name: string }[] = [
    { side: 'A' as const, name: normA },
    { side: 'B' as const, name: normB },
  ]
    .filter((c) => Boolean(c.name))
    .sort((a, b) => b.name.length - a.name.length);

  for (const { side, name } of checks) {
    const escaped = escapeRegex(name);
    const winPatterns = [
      new RegExp(`(^|[^a-z0-9])${escaped}\\s+(?:won|wins|beat|defeated|victory|advances|advanced)\\b`),
      new RegExp(`\\b(?:winner|super\\s*over|penalties|pens|shootout|tie[-\\s]*breaker)\\s*[:\\-]\\s*${escaped}(?=$|[^a-z0-9])`),
    ];
    if (winPatterns.some((re) => re.test(rawLower))) {
      return side;
    }
  }
  return null;
}

function isNoResultPhrase(rawLower: string): boolean {
  return /\b(?:no\s*result|n\/r|abandoned|wash\s*out|washed\s*out|rain\s*out)\b/.test(rawLower);
}

function isTieOrDrawPhrase(rawLower: string): boolean {
  return /\b(?:tie|tied|draw|drawn|level)\b/.test(rawLower);
}

function buildOutcome(
  match: TournamentMatch,
  outcome: MatchOutcomeType,
  parsedScoreA: number | null,
  parsedScoreB: number | null,
  warning: string | null = null
): ParsedMatchOutcome {
  const teamAName = match.teamAName.trim();
  const teamBName = match.teamBName.trim();
  const teamAKey = normalizeStandingTeamKey(teamAName);
  const teamBKey = normalizeStandingTeamKey(teamBName);

  if (outcome === 'team_a_win') {
    return {
      matchId: match.id,
      matchNumber: match.matchNumber,
      outcome,
      winnerTeamKey: teamAKey,
      winnerTeamName: teamAName,
      loserTeamKey: teamBKey,
      loserTeamName: teamBName,
      parsedScoreA,
      parsedScoreB,
      warning,
    };
  }
  if (outcome === 'team_b_win') {
    return {
      matchId: match.id,
      matchNumber: match.matchNumber,
      outcome,
      winnerTeamKey: teamBKey,
      winnerTeamName: teamBName,
      loserTeamKey: teamAKey,
      loserTeamName: teamAName,
      parsedScoreA,
      parsedScoreB,
      warning,
    };
  }
  return {
    matchId: match.id,
    matchNumber: match.matchNumber,
    outcome,
    winnerTeamKey: null,
    winnerTeamName: null,
    loserTeamKey: null,
    loserTeamName: null,
    parsedScoreA,
    parsedScoreB,
    warning,
  };
}

export function parseMatchScoreOutcome(match: TournamentMatch): ParsedMatchOutcome {
  if (match.status !== 'completed') {
    return buildOutcome(match, 'not_completed', null, null, null);
  }

  const raw = normalizeMatchScoreSummary(match.scoreSummary);
  if (!raw) {
    return buildOutcome(
      match,
      'unparsed',
      null,
      null,
      `Match #${match.matchNumber} (${match.teamAName} vs ${match.teamBName}) is marked completed without a score/result.`
    );
  }

  const rawLower = normalizeTextForSearch(raw);

  // Reject incomplete trailing slash like "175/" right away so truncated scores don't award points silently.
  if (hasMalformedTrailingSlash(rawLower)) {
    return buildOutcome(
      match,
      'unparsed',
      null,
      null,
      `Match #${match.matchNumber} score "${raw}" appears incomplete (missing digits after "/").`
    );
  }

  // 1. Explicit no-result / abandoned match
  if (isNoResultPhrase(rawLower) && !detectExplicitWinner(rawLower, match.teamAName, match.teamBName)) {
    return buildOutcome(match, 'no_result', null, null, null);
  }

  // 2. Named two-team score comparison (handles any capitalization and reversed team order)
  const spans = findTeamSpans(rawLower, match.teamAName, match.teamBName);
  let scoreA: number | null = null;
  let scoreB: number | null = null;

  if (spans.length === 2 && spans[0].side !== spans[1].side) {
    const first = spans[0];
    const second = spans[1];
    const between = rawLower.slice(first.end, second.start);
    const afterSecond = rawLower.slice(second.end);

    const betweenTokens = extractScoreTokens(between);
    const afterSecondTokens = extractScoreTokens(afterSecond);

    let firstScore: number | null = null;
    let secondScore: number | null = null;

    if (betweenTokens.length >= 1 && afterSecondTokens.length >= 1) {
      // Standard format: "Team X 180/5 vs Team Y 175/8"
      firstScore = betweenTokens[0];
      secondScore = afterSecondTokens[0];
    } else if (betweenTokens.length === 2 && afterSecondTokens.length === 0) {
      // Football / compact format: "Team X 2 - 1 Team Y"
      firstScore = betweenTokens[0];
      secondScore = betweenTokens[1];
    } else {
      // Score-before-team fallback: "180/5 Team X vs 175/8 Team Y"
      const preFirst = extractScoreTokens(rawLower.slice(0, first.start));
      if (preFirst.length >= 1 && betweenTokens.length >= 1 && afterSecondTokens.length === 0) {
        firstScore = preFirst[preFirst.length - 1];
        secondScore = betweenTokens[betweenTokens.length - 1];
      }
    }

    if (firstScore !== null && secondScore !== null) {
      scoreA = first.side === 'A' ? firstScore : secondScore;
      scoreB = first.side === 'A' ? secondScore : firstScore;
    }
  } else if (spans.length === 1) {
    const onlySpan = spans[0];
    const vsParts = rawLower.split(/\s+(?:vs\.?|v\.?)\s+|\s*[|,;]\s*/);
    if (vsParts.length === 2) {
      const sepStart = rawLower.indexOf(vsParts[1]);
      const leftTokens = extractScoreTokens(vsParts[0]);
      const rightTokens = extractScoreTokens(vsParts[1]);
      if (leftTokens.length === 1 && rightTokens.length === 1) {
        const spanIsLeft = onlySpan.end <= sepStart;
        const leftIsA = spanIsLeft ? onlySpan.side === 'A' : onlySpan.side === 'B';
        scoreA = leftIsA ? leftTokens[0] : rightTokens[0];
        scoreB = leftIsA ? rightTokens[0] : leftTokens[0];
      }
    }
  } else if (spans.length === 0) {
    // 3. Positional two-sided score without team names: "180/5 vs 175/8", "2 - 1", "2:1"
    const vsParts = rawLower.split(/\s+(?:vs\.?|v\.?)\s+|\s*[|,;]\s*/);
    if (vsParts.length === 2) {
      const leftTokens = extractScoreTokens(vsParts[0]);
      const rightTokens = extractScoreTokens(vsParts[1]);
      if (leftTokens.length === 1 && rightTokens.length === 1) {
        scoreA = leftTokens[0];
        scoreB = rightTokens[0];
      }
    } else {
      const compactMatch = stripParentheticalNotes(rawLower)
        .trim()
        .match(/^(\d{1,4})(?:\s*\/\s*\d{1,2})?\s*[-:]\s*(\d{1,4})(?:\s*\/\s*\d{1,2})?(?:\s*(?:ft|aet|draw|tie|tied))?$/i);
      if (compactMatch) {
        scoreA = Number(compactMatch[1]);
        scoreB = Number(compactMatch[2]);
      }
    }
  }

  // 4. Explicit winner phrase (also overrides tied regulation scores e.g. Super Over winner)
  const explicitWinner = detectExplicitWinner(rawLower, match.teamAName, match.teamBName);
  if (explicitWinner === 'A') {
    return buildOutcome(match, 'team_a_win', scoreA, scoreB, null);
  }
  if (explicitWinner === 'B') {
    return buildOutcome(match, 'team_b_win', scoreA, scoreB, null);
  }

  // 5. Numeric score comparison
  if (scoreA !== null && scoreB !== null) {
    if (scoreA > scoreB) {
      return buildOutcome(match, 'team_a_win', scoreA, scoreB, null);
    }
    if (scoreB > scoreA) {
      return buildOutcome(match, 'team_b_win', scoreA, scoreB, null);
    }
    return buildOutcome(match, 'tie', scoreA, scoreB, null);
  }

  // 6. Explicit tie / draw phrase without comparative scores
  if (isTieOrDrawPhrase(rawLower)) {
    return buildOutcome(match, 'tie', null, null, null);
  }

  return buildOutcome(
    match,
    'unparsed',
    null,
    null,
    `Match #${match.matchNumber} score "${raw}" could not be parsed for winner/points (use e.g. "Team A 180/5 vs Team B 175/8", "2 - 1", "Tie", or "No Result").`
  );
}

export function computeTournamentStandings(params: {
  matches: TournamentMatch[];
  participatingTeams?: string[];
  registeredTeams?: TournamentTeamRegistration[];
  categoryOrSport?: string | null;
  pointsConfig?: TournamentPointsConfig;
}): TournamentStandingsSummary {
  const pointsConfig = params.pointsConfig || getPointsConfigForSport(params.categoryOrSport);
  const rowsMap = new Map<string, Omit<TournamentStandingRow, 'rank'>>();

  const ensureTeam = (rawName: string) => {
    const clean = rawName.trim();
    if (!clean) return null;
    const key = normalizeStandingTeamKey(clean);
    const existing = rowsMap.get(key);
    if (!existing) {
      const created: Omit<TournamentStandingRow, 'rank'> = {
        teamKey: key,
        teamName: clean,
        played: 0,
        won: 0,
        lost: 0,
        tied: 0,
        noResult: 0,
        points: 0,
      };
      rowsMap.set(key, created);
      return created;
    }
    // Prefer mixed/capitalized display name over all-lowercase if both appear
    if (existing.teamName === existing.teamName.toLowerCase() && clean !== clean.toLowerCase()) {
      existing.teamName = clean;
    }
    return existing;
  };

  for (const name of params.participatingTeams || []) {
    ensureTeam(name);
  }

  for (const team of params.registeredTeams || []) {
    if (team.status === 'approved' || team.status === 'checked_in') {
      ensureTeam(team.teamName);
    }
  }

  const parsedMatchesById: Record<string, ParsedMatchOutcome> = {};
  const unparsedCompletedMatches: { match: TournamentMatch; warning: string }[] = [];
  let completedCount = 0;
  let countedCount = 0;

  for (const m of params.matches) {
    const rowA = ensureTeam(m.teamAName);
    const rowB = ensureTeam(m.teamBName);
    const parsed = parseMatchScoreOutcome(m);
    parsedMatchesById[m.id] = parsed;

    if (m.status !== 'completed') {
      continue;
    }

    completedCount += 1;

    if (parsed.outcome === 'unparsed') {
      unparsedCompletedMatches.push({
        match: m,
        warning: parsed.warning || `Match #${m.matchNumber} score could not be parsed.`,
      });
      continue;
    }

    if (!rowA || !rowB) continue;

    if (parsed.outcome === 'team_a_win') {
      countedCount += 1;
      rowA.played += 1;
      rowA.won += 1;
      rowA.points += pointsConfig.win;

      rowB.played += 1;
      rowB.lost += 1;
      rowB.points += pointsConfig.loss;
    } else if (parsed.outcome === 'team_b_win') {
      countedCount += 1;
      rowB.played += 1;
      rowB.won += 1;
      rowB.points += pointsConfig.win;

      rowA.played += 1;
      rowA.lost += 1;
      rowA.points += pointsConfig.loss;
    } else if (parsed.outcome === 'tie') {
      countedCount += 1;
      rowA.played += 1;
      rowA.tied += 1;
      rowA.points += pointsConfig.tie;

      rowB.played += 1;
      rowB.tied += 1;
      rowB.points += pointsConfig.tie;
    } else if (parsed.outcome === 'no_result') {
      countedCount += 1;
      rowA.played += 1;
      rowA.noResult += 1;
      rowA.points += pointsConfig.noResult;

      rowB.played += 1;
      rowB.noResult += 1;
      rowB.points += pointsConfig.noResult;
    }
  }

  const sorted = Array.from(rowsMap.values()).sort(
    (a, b) =>
      b.points - a.points ||
      b.won - a.won ||
      b.tied - a.tied ||
      a.lost - b.lost ||
      a.teamName.localeCompare(b.teamName)
  );

  const rows: TournamentStandingRow[] = sorted.map((row, idx) => ({
    rank: idx + 1,
    ...row,
  }));

  return {
    pointsConfig,
    rows,
    parsedMatchesById,
    unparsedCompletedMatches,
    completedCount,
    countedCount,
  };
}
