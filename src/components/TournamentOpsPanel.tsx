import { useEffect, useMemo, useState } from 'react';
import {
  ArrowRightCircle,
  Calendar,
  CheckCircle2,
  Edit3,
  Lock,
  PlusCircle,
  RotateCcw,
  ShieldCheck,
  Trash2,
  Trophy,
  Users,
  XCircle,
} from 'lucide-react';
import { formatPermissionError } from '../lib/firebase';
import {
  confirmTournamentWinnerAdvancement,
  createTournamentMatch,
  deleteTournamentMatch,
  deleteTournamentTeam,
  isValidCalendarDate,
  isValidTime24,
  normalizeTeamKey,
  reverseTournamentWinnerAdvancement,
  reviewTournamentTeam,
  subscribeTournamentAdvancements,
  subscribeTournamentBracketConfig,
  subscribeTournamentSlotClaims,
  updateTournamentMatch,
} from '../services/firestoreService';
import {
  formatTournamentBackendError,
  TournamentBackendError,
} from '../services/tournamentBackendApi';
import type {
  EventItem,
  TournamentAdvancementRecord,
  TournamentBracketConfigRecord,
  TournamentMatch,
  TournamentMatchStatus,
  TournamentSlotClaimRecord,
  TournamentTeamRegistration,
  TournamentTeamStatus,
} from '../types/models';
import { isTournamentEvent } from '../utils/categoryMeta';
import {
  MATCH_SCORE_MAX_LENGTH,
  normalizeMatchScoreSummary,
  validateMatchScoreSummary,
} from '../utils/matchScore';
import {
  computeTournamentStandings,
  parseMatchScoreOutcome,
} from '../utils/tournamentStandings';
import {
  buildTournamentBracketPreview,
  getKnockoutRoundsForSize,
  normalizeMatchStage,
  type BracketSize,
  type KnockoutStage,
} from '../utils/tournamentBracket';
import {
  getEditableTeamSlotValue,
  resolveMatchSlotOnReview,
  resolveTeamBracketSlotStatus,
} from '../utils/teamSlotStatus';
import { TournamentBracketCard } from './TournamentBracketCard';
import { MatchOutcomeBadge, TournamentStandingsCard } from './TournamentStandingsCard';

const KNOCKOUT_STAGE_DISPLAY: Record<KnockoutStage, string> = {
  round_of_32: 'Round of 32',
  round_of_16: 'Round of 16',
  quarter_final: 'Quarter-Final',
  semi_final: 'Semi-Final',
  final: 'Final',
};

function formatSlotLabel(slotId: string): string {
  const m = slotId.match(/^([a-z0-9_]+)_(\d+)$/);
  if (!m) return slotId;
  const stage = m[1] as KnockoutStage;
  const num = m[2];
  return `${KNOCKOUT_STAGE_DISPLAY[stage] || stage} #${num}`;
}

function getStageMaxSlots(bracketSize: BracketSize, stage: KnockoutStage): number {
  const rounds = getKnockoutRoundsForSize(bracketSize);
  const idx = rounds.indexOf(stage);
  if (idx === -1) return 0;
  return bracketSize / Math.pow(2, idx + 1);
}

interface TournamentOpsPanelProps {
  events: EventItem[];
  teams: TournamentTeamRegistration[];
  matches: TournamentMatch[];
  initialEventId?: string;
  onStatusMsg: (msg: string) => void;
  onErrorMsg: (msg: string) => void;
  onChanged?: () => void;
}

export function TournamentOpsPanel({
  events,
  teams,
  matches,
  initialEventId,
  onStatusMsg,
  onErrorMsg,
  onChanged,
}: TournamentOpsPanelProps) {
  const tournamentEvents = useMemo(
    () => events.filter((e) => isTournamentEvent(e)),
    [events]
  );

  const [selectedEventId, setSelectedEventId] = useState(initialEventId || '');
  const [slotDrafts, setSlotDrafts] = useState<Record<string, string>>({});
  const [noteDrafts, setNoteDrafts] = useState<Record<string, string>>({});
  const [busyTeamId, setBusyTeamId] = useState<string | null>(null);

  // Match Scheduler Form State
  const [editingMatch, setEditingMatch] = useState<TournamentMatch | null>(null);
  const [roundName, setRoundName] = useState('Group Stage');
  const [matchNumber, setMatchNumber] = useState<number>(1);
  const [teamAName, setTeamAName] = useState('');
  const [teamBName, setTeamBName] = useState('');
  const [matchDate, setMatchDate] = useState('2027-02-15');
  const [matchTime, setMatchTime] = useState('19:00');
  const [matchVenue, setMatchVenue] = useState('');
  const [matchStatus, setMatchStatus] = useState<TournamentMatchStatus>('scheduled');
  const [scoreSummary, setScoreSummary] = useState('');
  const [matchNotes, setMatchNotes] = useState('');
  const [bracketSlotId, setBracketSlotId] = useState('');
  const [savingMatch, setSavingMatch] = useState(false);
  const [deletingMatchId, setDeletingMatchId] = useState<string | null>(null);
  const [bracketSizeOverride, setBracketSizeOverride] = useState<BracketSize | 'auto'>('auto');

  // Phase 2 Backend Bracket State (Read-Only Firestore Listeners + Backend Mutations)
  const [advancements, setAdvancements] = useState<TournamentAdvancementRecord[]>([]);
  const [slotClaims, setSlotClaims] = useState<TournamentSlotClaimRecord[]>([]);
  const [bracketConfig, setBracketConfig] = useState<TournamentBracketConfigRecord | null>(null);
  const [targetSlotDrafts, setTargetSlotDrafts] = useState<Record<string, { slotId: string; side: 'A' | 'B' }>>({});
  const [sourceSlotNumDrafts, setSourceSlotNumDrafts] = useState<Record<string, number>>({});
  const [reversalReasons, setReversalReasons] = useState<Record<string, string>>({});
  const [advancingMatchId, setAdvancingMatchId] = useState<string | null>(null);
  const [reversingMatchId, setReversingMatchId] = useState<string | null>(null);

  useEffect(() => {
    if (initialEventId && tournamentEvents.some((e) => e.id === initialEventId)) {
      setSelectedEventId(initialEventId);
      return;
    }
    if (tournamentEvents.length > 0 && !tournamentEvents.some((e) => e.id === selectedEventId)) {
      setSelectedEventId(tournamentEvents[0].id);
    }
  }, [initialEventId, tournamentEvents, selectedEventId]);

  useEffect(() => {
    if (!selectedEventId) {
      setAdvancements([]);
      setSlotClaims([]);
      setBracketConfig(null);
      return;
    }
    const unsubAdv = subscribeTournamentAdvancements(selectedEventId, setAdvancements);
    const unsubClaims = subscribeTournamentSlotClaims(selectedEventId, setSlotClaims);
    const unsubConfig = subscribeTournamentBracketConfig(selectedEventId, setBracketConfig);
    return () => {
      unsubAdv();
      unsubClaims();
      unsubConfig();
    };
  }, [selectedEventId]);

  const activeTournament = useMemo(
    () => tournamentEvents.find((e) => e.id === selectedEventId) || null,
    [tournamentEvents, selectedEventId]
  );

  useEffect(() => {
    if (activeTournament && !editingMatch) {
      setMatchDate(activeTournament.eventDate || '2027-02-15');
      setMatchTime(activeTournament.eventTime || '19:00');
      setMatchVenue(activeTournament.venue || '');
    }
  }, [activeTournament, editingMatch]);

  const filteredTeams = useMemo(() => {
    if (!selectedEventId) return teams;
    return teams.filter((t) => t.eventId === selectedEventId);
  }, [teams, selectedEventId]);

  const filteredMatches = useMemo(() => {
    if (!selectedEventId) return matches;
    return matches.filter((m) => m.eventId === selectedEventId);
  }, [matches, selectedEventId]);

  const standings = useMemo(
    () =>
      computeTournamentStandings({
        matches: filteredMatches,
        participatingTeams: activeTournament?.participatingTeams || [],
        registeredTeams: filteredTeams,
        categoryOrSport: activeTournament?.tournamentMeta?.gameOrSport || activeTournament?.category,
      }),
    [filteredMatches, activeTournament, filteredTeams]
  );

  const effectivePreviewSize = bracketConfig?.bracketSize ?? (bracketSizeOverride === 'auto' ? undefined : bracketSizeOverride);

  const bracketPreview = useMemo(
    () =>
      buildTournamentBracketPreview({
        matches: filteredMatches,
        standings,
        participatingTeams: activeTournament?.participatingTeams || [],
        registeredTeams: filteredTeams,
        targetSize: effectivePreviewSize,
      }),
    [filteredMatches, standings, activeTournament, filteredTeams, effectivePreviewSize]
  );

  const effectiveBracketSize: BracketSize = bracketConfig?.bracketSize ?? bracketPreview.bracketSize;

  const activeAdvancementByMatchId = useMemo(() => {
    const map = new Map<string, TournamentAdvancementRecord>();
    for (const adv of advancements) {
      if (adv.status === 'confirmed') {
        map.set(adv.sourceMatchId, adv);
      }
    }
    return map;
  }, [advancements]);

  const activeClaimMap = useMemo(() => {
    const map = new Map<string, TournamentSlotClaimRecord>();
    for (const c of slotClaims) {
      if (c.status === 'claimed') {
        map.set(`${c.targetSlotId}__${c.targetSlotSide}`, c);
      }
    }
    return map;
  }, [slotClaims]);

  const openingRoundStage = useMemo(
    () => getKnockoutRoundsForSize(effectiveBracketSize)[0],
    [effectiveBracketSize]
  );

  const openingSlotOptions = useMemo(() => {
    const count = getStageMaxSlots(effectiveBracketSize, openingRoundStage);
    return Array.from({ length: count }, (_, idx) => `${openingRoundStage}_${idx + 1}`);
  }, [effectiveBracketSize, openingRoundStage]);

  const formKnockoutSlotOptions = useMemo(() => {
    const stage = normalizeMatchStage(roundName);
    if (stage === 'group' || stage === 'other') return [];
    const count = getStageMaxSlots(effectiveBracketSize, stage);
    if (count < 1) return [];
    return Array.from({ length: count }, (_, idx) => `${stage}_${idx + 1}`);
  }, [roundName, effectiveBracketSize]);

  const readyClaimedPairings = useMemo(() => {
    interface ReadyClaimedPairing {
      slotId: string;
      stage: KnockoutStage;
      slotNumber: number;
      sideA?: TournamentSlotClaimRecord;
      sideB?: TournamentSlotClaimRecord;
    }
    const grouped = new Map<string, ReadyClaimedPairing>();

    for (const c of slotClaims) {
      if (c.status !== 'claimed') continue;
      const existing: ReadyClaimedPairing = grouped.get(c.targetSlotId) || {
        slotId: c.targetSlotId,
        stage: c.targetStage as KnockoutStage,
        slotNumber: c.targetSlotNumber,
      };
      if (c.targetSlotSide === 'A') existing.sideA = c;
      else existing.sideB = c;
      grouped.set(c.targetSlotId, existing);
    }

    const activeSlotIds = new Set(
      filteredMatches
        .filter((m) => m.status !== 'cancelled' && m.bracketSlotId)
        .map((m) => m.bracketSlotId!)
    );

    return Array.from(grouped.values()).filter(
      (entry) => entry.sideA && entry.sideB && !activeSlotIds.has(entry.slotId)
    );
  }, [slotClaims, filteredMatches]);

  const completedMatches = useMemo(
    () => filteredMatches.filter((m) => m.status === 'completed'),
    [filteredMatches]
  );

  const draftOutcomePreview = useMemo(() => {
    if (matchStatus !== 'completed' || !teamAName.trim() || !teamBName.trim()) return null;
    return parseMatchScoreOutcome({
      id: editingMatch?.id || 'draft',
      eventId: selectedEventId || 'draft',
      organizerId: activeTournament?.organizerId || 'draft',
      roundName,
      matchNumber,
      teamAId: 'draft_a',
      teamAName: teamAName.trim(),
      teamBId: 'draft_b',
      teamBName: teamBName.trim(),
      matchDate,
      matchTime,
      venue: matchVenue,
      status: matchStatus,
      scoreSummary,
      createdAt: '',
      updatedAt: '',
    });
  }, [
    matchStatus,
    teamAName,
    teamBName,
    editingMatch?.id,
    selectedEventId,
    activeTournament?.organizerId,
    roundName,
    matchNumber,
    matchDate,
    matchTime,
    matchVenue,
    scoreSummary,
  ]);

  const knownTeamOptions = useMemo(() => {
    const map = new Map<string, { id: string; name: string }>();
    for (const t of filteredTeams) {
      if (t.status === 'rejected') continue;
      const key = normalizeTeamKey(t.teamName);
      if (!map.has(key)) {
        map.set(key, { id: t.id, name: t.teamName });
      }
    }
    for (const rawName of activeTournament?.participatingTeams || []) {
      const clean = rawName.trim();
      if (!clean) continue;
      const key = normalizeTeamKey(clean);
      if (!map.has(key)) {
        map.set(key, { id: key, name: clean });
      }
    }
    return Array.from(map.values());
  }, [filteredTeams, activeTournament]);

  const formatUiError = (err: unknown, fallback: string) =>
    err instanceof TournamentBackendError
      ? formatTournamentBackendError(err, fallback)
      : formatPermissionError(err, fallback);

  const handleReviewTeam = async (team: TournamentTeamRegistration, nextStatus: TournamentTeamStatus) => {
    onErrorMsg('');
    onStatusMsg('');
    setBusyTeamId(team.id);
    try {
      const slot = resolveMatchSlotOnReview(
        slotDrafts[team.id] ?? getEditableTeamSlotValue(team),
        nextStatus
      );
      const note = noteDrafts[team.id] ?? team.reviewNote ?? '';
      await reviewTournamentTeam({
        team,
        status: nextStatus,
        matchSlot: slot,
        reviewNote: note,
      });
      onStatusMsg(`Team "${team.teamName}" marked as ${nextStatus.toUpperCase()}.`);
      onChanged?.();
    } catch (err) {
      onErrorMsg(formatPermissionError(err, 'Unable to update team registration status.'));
    } finally {
      setBusyTeamId(null);
    }
  };

  const handleDeleteTeam = async (team: TournamentTeamRegistration) => {
    onErrorMsg('');
    onStatusMsg('');
    setBusyTeamId(team.id);
    try {
      await deleteTournamentTeam(team.id);
      onStatusMsg(`Removed team registration "${team.teamName}".`);
      onChanged?.();
    } catch (err) {
      onErrorMsg(formatPermissionError(err, 'Unable to delete team registration.'));
    } finally {
      setBusyTeamId(null);
    }
  };

  const startEditMatch = (m: TournamentMatch) => {
    onErrorMsg('');
    setEditingMatch(m);
    setSelectedEventId(m.eventId);
    setRoundName(m.roundName);
    setMatchNumber(m.matchNumber);
    setTeamAName(m.teamAName);
    setTeamBName(m.teamBName);
    setMatchDate(m.matchDate);
    setMatchTime(m.matchTime);
    setMatchVenue(m.venue);
    setMatchStatus(m.status);
    setScoreSummary(m.scoreSummary || '');
    setMatchNotes(m.notes || '');
    setBracketSlotId(m.bracketSlotId || '');
  };

  const resetMatchForm = () => {
    setEditingMatch(null);
    setRoundName('Group Stage');
    setMatchNumber((filteredMatches[filteredMatches.length - 1]?.matchNumber ?? 0) + 1);
    setTeamAName('');
    setTeamBName('');
    setMatchDate(activeTournament?.eventDate || '2027-02-15');
    setMatchTime(activeTournament?.eventTime || '19:00');
    setMatchVenue(activeTournament?.venue || '');
    setMatchStatus('scheduled');
    setScoreSummary('');
    setMatchNotes('');
    setBracketSlotId('');
  };

  const handlePrefillClaimedSlot = (pairing: {
    slotId: string;
    stage: KnockoutStage;
    slotNumber: number;
    sideA?: TournamentSlotClaimRecord;
    sideB?: TournamentSlotClaimRecord;
  }) => {
    if (!pairing.sideA || !pairing.sideB) return;
    onErrorMsg('');
    setEditingMatch(null);
    setRoundName(KNOCKOUT_STAGE_DISPLAY[pairing.stage]);
    setMatchNumber(pairing.slotNumber);
    setTeamAName(pairing.sideA.teamName);
    setTeamBName(pairing.sideB.teamName);
    setBracketSlotId(pairing.slotId);
    setMatchStatus('scheduled');
    setScoreSummary('');
    setMatchNotes('');
  };

  const localValidationError = useMemo(() => {
    if (!selectedEventId) return 'Select a tournament event first.';
    if (teamAName.trim() && teamBName.trim() && teamAName.trim().toLowerCase() === teamBName.trim().toLowerCase()) {
      return 'Team A and Team B cannot be the same team.';
    }
    if (matchDate && !isValidCalendarDate(matchDate)) {
      return 'Match date must be a valid calendar date (YYYY-MM-DD).';
    }
    if (matchTime && !isValidTime24(matchTime)) {
      return 'Match time must use 24-hour HH:MM format.';
    }
    const scoreErr = validateMatchScoreSummary(scoreSummary);
    if (scoreErr) {
      return scoreErr;
    }
    return '';
  }, [selectedEventId, teamAName, teamBName, matchDate, matchTime, scoreSummary]);

  const handleSaveMatch = async (e: React.FormEvent) => {
    e.preventDefault();
    onErrorMsg('');
    onStatusMsg('');
    if (!selectedEventId) {
      onErrorMsg('Select a tournament event first.');
      return;
    }
    if (localValidationError) {
      onErrorMsg(localValidationError);
      return;
    }
    const cleanA = teamAName.trim();
    const cleanB = teamBName.trim();
    const matchedA = knownTeamOptions.find((o) => o.name.toLowerCase() === cleanA.toLowerCase());
    const matchedB = knownTeamOptions.find((o) => o.name.toLowerCase() === cleanB.toLowerCase());

    setSavingMatch(true);
    try {
      if (editingMatch) {
        await updateTournamentMatch(editingMatch, {
          roundName: roundName.trim(),
          matchNumber: Number(matchNumber),
          teamAId: matchedA?.id || normalizeTeamKey(cleanA),
          teamAName: cleanA,
          teamBId: matchedB?.id || normalizeTeamKey(cleanB),
          teamBName: cleanB,
          matchDate: matchDate.trim(),
          matchTime: matchTime.trim(),
          venue: matchVenue.trim(),
          status: matchStatus,
          scoreSummary: normalizeMatchScoreSummary(scoreSummary),
          notes: matchNotes.trim(),
        });
        onStatusMsg(`Updated Match #${matchNumber}: ${cleanA} vs ${cleanB}.`);
      } else {
        await createTournamentMatch({
          eventId: selectedEventId,
          roundName: roundName.trim(),
          matchNumber: Number(matchNumber),
          teamAId: matchedA?.id,
          teamAName: cleanA,
          teamBId: matchedB?.id,
          teamBName: cleanB,
          matchDate: matchDate.trim(),
          matchTime: matchTime.trim(),
          venue: matchVenue.trim(),
          status: matchStatus,
          scoreSummary: normalizeMatchScoreSummary(scoreSummary),
          notes: matchNotes.trim(),
          ...(bracketSlotId.trim() ? { bracketSlotId: bracketSlotId.trim() } : {}),
        });
        onStatusMsg(`Scheduled Match #${matchNumber}: ${cleanA} vs ${cleanB} (${matchDate} ${matchTime}).`);
      }
      resetMatchForm();
      onChanged?.();
    } catch (err) {
      onErrorMsg(formatUiError(err, 'Unable to save tournament match via backend.'));
    } finally {
      setSavingMatch(false);
    }
  };

  const handleDeleteMatch = async (m: TournamentMatch) => {
    onErrorMsg('');
    onStatusMsg('');
    setDeletingMatchId(m.id);
    try {
      await deleteTournamentMatch(m.id, m.eventId);
      if (editingMatch?.id === m.id) resetMatchForm();
      onStatusMsg(`Deleted Match #${m.matchNumber} (${m.teamAName} vs ${m.teamBName}).`);
      onChanged?.();
    } catch (err) {
      onErrorMsg(formatUiError(err, 'Unable to delete match via backend.'));
    } finally {
      setDeletingMatchId(null);
    }
  };

  const getDefaultGroupTargetForMatch = (matchId: string): { slotId: string; side: 'A' | 'B' } => {
    const existingDraft = targetSlotDrafts[matchId];
    if (existingDraft && openingSlotOptions.includes(existingDraft.slotId)) {
      return existingDraft;
    }
    for (const slotId of openingSlotOptions) {
      if (!activeClaimMap.has(`${slotId}__A`)) {
        return { slotId, side: 'A' };
      }
      if (!activeClaimMap.has(`${slotId}__B`)) {
        return { slotId, side: 'B' };
      }
    }
    return { slotId: openingSlotOptions[0] || `${openingRoundStage}_1`, side: 'A' };
  };

  const handleConfirmAdvancement = async (
    m: TournamentMatch,
    expectedWinnerTeamName: string
  ) => {
    onErrorMsg('');
    onStatusMsg('');
    const sourceStage = normalizeMatchStage(m.roundName);
    const isGroupOrOther = sourceStage === 'group' || sourceStage === 'other';

    setAdvancingMatchId(m.id);
    try {
      let result;
      if (isGroupOrOther) {
        const chosen = getDefaultGroupTargetForMatch(m.id);
        result = await confirmTournamentWinnerAdvancement({
          eventId: m.eventId,
          sourceMatchId: m.id,
          bracketSize: effectiveBracketSize,
          targetSlotId: chosen.slotId,
          targetSlotSide: chosen.side,
          expectedWinnerTeamName,
        });
      } else {
        const parsedBoundSlot = m.bracketSlotId?.match(/^([a-z0-9_]+)_(\d+)$/);
        const maxSlots = getStageMaxSlots(effectiveBracketSize, sourceStage as KnockoutStage);
        const derivedNum = parsedBoundSlot
          ? Number(parsedBoundSlot[2])
          : sourceSlotNumDrafts[m.id] ??
            (m.matchNumber >= 1 && m.matchNumber <= maxSlots ? m.matchNumber : 1);

        result = await confirmTournamentWinnerAdvancement({
          eventId: m.eventId,
          sourceMatchId: m.id,
          bracketSize: effectiveBracketSize,
          sourceSlotNumber: derivedNum,
          expectedWinnerTeamName,
        });
      }

      onStatusMsg(
        `Verified & advanced ${result.winnerTeamName} from ${m.roundName} Match #${m.matchNumber} to ${formatSlotLabel(result.targetSlotId)} (Side ${result.targetSlotSide}).`
      );
      onChanged?.();
    } catch (err) {
      onErrorMsg(formatUiError(err, 'Unable to confirm winner advancement via backend.'));
    } finally {
      setAdvancingMatchId(null);
    }
  };

  const handleReverseAdvancement = async (m: TournamentMatch) => {
    onErrorMsg('');
    onStatusMsg('');
    const confirmedAdv = activeAdvancementByMatchId.get(m.id);
    setReversingMatchId(m.id);
    try {
      const reason = (reversalReasons[m.id] || '').trim();
      const result = await reverseTournamentWinnerAdvancement({
        eventId: m.eventId,
        sourceMatchId: m.id,
        ...(reason ? { reason } : {}),
      });
      setReversalReasons((prev) => ({ ...prev, [m.id]: '' }));
      const slotInfo = confirmedAdv
        ? `${formatSlotLabel(confirmedAdv.targetSlotId)} Side ${confirmedAdv.targetSlotSide}`
        : result.slotClaimId;
      onStatusMsg(`Reversed advancement for Match #${m.matchNumber} (${slotInfo} released).`);
      onChanged?.();
    } catch (err) {
      onErrorMsg(formatUiError(err, 'Unable to reverse winner advancement via backend.'));
    } finally {
      setReversingMatchId(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Tournament Filter Header */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Trophy className="w-4 h-4 text-[#EAB308]" />
          <div>
            <div className="font-display text-sm font-bold text-[#09142B] flex flex-wrap items-center gap-2">
              <span>Tournament Operations</span>
              {bracketConfig && (
                <span className="font-mono text-[10px] font-bold px-2 py-0.5 rounded border bg-emerald-50 border-emerald-200 text-emerald-800">
                  Pinned: {bracketConfig.bracketSize}-Team Bracket
                </span>
              )}
            </div>
            <div className="text-[11px] text-slate-500">
              Approve team squads and manage verified match fixtures &amp; knockout advancements
            </div>
          </div>
        </div>
        <select
          value={selectedEventId}
          onChange={(e) => {
            setSelectedEventId(e.target.value);
            setEditingMatch(null);
            setBracketSlotId('');
          }}
          className="px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white font-medium min-w-[240px]"
        >
          {tournamentEvents.length === 0 ? (
            <option value="">No tournament events found</option>
          ) : (
            tournamentEvents.map((evt) => (
              <option key={evt.id} value={evt.id}>
                {evt.title} ({evt.status})
              </option>
            ))
          )}
        </select>
      </div>

      {/* Team Registrations Approval Queue */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-x-auto">
        <div className="p-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Users className="w-4 h-4 text-[#2563EB]" />
            <div>
              <h3 className="font-display text-base font-bold text-[#09142B]">
                Team Registrations ({filteredTeams.length})
              </h3>
              <p className="text-xs text-slate-500">
                Inspect captain details & rosters, approve squads, or assign bracket slots.
              </p>
            </div>
          </div>
        </div>

        <table className="w-full text-xs text-start">
          <thead className="bg-slate-50 border-b border-slate-200 text-slate-500">
            <tr>
              <th className="py-3 px-4 font-semibold text-start">Team & Division</th>
              <th className="py-3 px-4 font-semibold text-start">Captain & Contact</th>
              <th className="py-3 px-4 font-semibold text-start">Roster</th>
              <th className="py-3 px-4 font-semibold text-start">Slot / Note</th>
              <th className="py-3 px-4 font-semibold text-start">Status</th>
              <th className="py-3 px-4 font-semibold text-end">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {filteredTeams.length === 0 ? (
              <tr>
                <td colSpan={6} className="py-8 text-center text-slate-500">
                  No team registrations submitted for this tournament yet.
                </td>
              </tr>
            ) : (
              filteredTeams.map((team) => {
                const isBusy = busyTeamId === team.id;
                const slotInfo = resolveTeamBracketSlotStatus(team, filteredMatches);
                const slotBadgeTone =
                  slotInfo.tone === 'indigo'
                    ? 'bg-indigo-50 border-indigo-200 text-indigo-800'
                    : slotInfo.tone === 'emerald'
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                      : slotInfo.tone === 'blue'
                        ? 'bg-blue-50 border-blue-200 text-[#2563EB]'
                        : slotInfo.tone === 'red'
                          ? 'bg-red-50 border-red-200 text-red-700'
                          : slotInfo.tone === 'slate'
                            ? 'bg-slate-100 border-slate-300 text-slate-700'
                            : 'bg-amber-50 border-amber-200 text-amber-800';
                return (
                  <tr key={team.id} className="hover:bg-slate-50 align-top">
                    <td className="py-3 px-4">
                      <div className="font-bold text-[#09142B]">{team.teamName}</div>
                      <div className="text-[11px] text-slate-500">{team.division}</div>
                    </td>
                    <td className="py-3 px-4">
                      <div className="font-semibold text-[#09142B]">
                        {team.captainName} ({team.captainTag})
                      </div>
                      <div className="font-mono text-[11px] text-slate-500">{team.contactEmail}</div>
                      <div className="font-mono text-[11px] text-slate-500">{team.contactPhone}</div>
                    </td>
                    <td className="py-3 px-4 max-w-[220px]">
                      <div className="font-mono text-[11px] text-[#09142B]">{team.players.length} players</div>
                      <div className="text-[11px] text-slate-600 line-clamp-2">{team.players.join(', ')}</div>
                    </td>
                    <td className="py-3 px-4 space-y-1.5 min-w-[180px]">
                      <div className="flex flex-wrap items-center gap-1">
                        <span className={`font-mono text-[10px] font-bold px-1.5 py-0.5 rounded border ${slotBadgeTone}`}>
                          {slotInfo.bracketStatus}
                        </span>
                        {slotInfo.bracketStatus !== slotInfo.slotSummary && (
                          <span className="text-[11px] text-slate-600 break-words">
                            {slotInfo.slotSummary}
                          </span>
                        )}
                      </div>
                      <input
                        value={slotDrafts[team.id] ?? slotInfo.customSlot}
                        onChange={(e) => setSlotDrafts((prev) => ({ ...prev, [team.id]: e.target.value }))}
                        placeholder="Bracket slot (e.g. Group A)"
                        className="w-full px-2 py-1 text-[11px] border border-slate-200 rounded bg-white"
                      />
                      <input
                        value={noteDrafts[team.id] ?? team.reviewNote ?? ''}
                        onChange={(e) => setNoteDrafts((prev) => ({ ...prev, [team.id]: e.target.value }))}
                        placeholder="Review note..."
                        className="w-full px-2 py-1 text-[11px] border border-slate-200 rounded bg-white"
                      />
                    </td>
                    <td className="py-3 px-4">
                      <span
                        className={`inline-flex items-center gap-1 font-mono font-bold uppercase px-2 py-0.5 rounded border text-[11px] ${
                          team.status === 'approved' || team.status === 'checked_in'
                            ? 'bg-emerald-50 border-emerald-300 text-emerald-800'
                            : team.status === 'rejected'
                              ? 'bg-red-50 border-red-200 text-red-700'
                              : 'bg-amber-50 border-amber-300 text-amber-800'
                        }`}
                      >
                        <ShieldCheck className="w-3 h-3" />
                        {slotInfo.approvalStatusLabel}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-end whitespace-nowrap space-x-1">
                      {team.status !== 'approved' && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleReviewTeam(team, 'approved')}
                          className="inline-flex items-center gap-1 px-2 py-1 bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white rounded font-semibold cursor-pointer"
                        >
                          <CheckCircle2 className="w-3 h-3" />
                          Approve
                        </button>
                      )}
                      {team.status !== 'checked_in' && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleReviewTeam(team, 'checked_in')}
                          className="px-2 py-1 bg-[#2563EB] hover:bg-blue-700 disabled:opacity-50 text-white rounded font-semibold cursor-pointer"
                        >
                          Check In
                        </button>
                      )}
                      {team.status !== 'rejected' && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleReviewTeam(team, 'rejected')}
                          className="inline-flex items-center gap-1 px-2 py-1 bg-amber-600 hover:bg-amber-700 disabled:opacity-50 text-white rounded font-semibold cursor-pointer"
                        >
                          <XCircle className="w-3 h-3" />
                          Reject
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleDeleteTeam(team)}
                        aria-label={`Delete ${team.teamName}`}
                        className="p-1 text-red-600 hover:bg-red-50 rounded cursor-pointer align-middle"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Match Schedule Builder & Live Fixtures */}
      <div className="grid lg:grid-cols-12 gap-6 items-start">
        <form
          onSubmit={handleSaveMatch}
          className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-5 space-y-3.5 text-xs"
        >
          <div className="flex items-center justify-between">
            <div className="font-display text-sm font-bold text-[#09142B] flex items-center gap-2">
              <Calendar className="w-4 h-4 text-[#2563EB]" />
              {editingMatch ? `Edit Match #${editingMatch.matchNumber}` : 'Create Match Fixture'}
            </div>
            {editingMatch && (
              <button
                type="button"
                onClick={resetMatchForm}
                className="text-[11px] font-semibold text-slate-500 hover:text-[#09142B] cursor-pointer"
              >
                Cancel Edit
              </button>
            )}
          </div>

          {readyClaimedPairings.length > 0 && !editingMatch && (
            <div className="p-2.5 bg-emerald-50 border border-emerald-200 rounded-lg space-y-1.5">
              <div className="text-[11px] font-semibold text-emerald-900">
                Ready Knockout Pairings from Confirmed Advancements
              </div>
              <div className="space-y-1">
                {readyClaimedPairings.map((pairing) => (
                  <div
                    key={pairing.slotId}
                    className="flex items-center justify-between gap-2 bg-white border border-emerald-200 rounded px-2 py-1.5"
                  >
                    <div className="min-w-0">
                      <div className="font-mono text-[10px] font-bold text-emerald-800">
                        {formatSlotLabel(pairing.slotId)}
                      </div>
                      <div className="text-[11px] font-semibold text-[#09142B] truncate">
                        {pairing.sideA?.teamName} vs {pairing.sideB?.teamName}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => handlePrefillClaimedSlot(pairing)}
                      className="shrink-0 px-2 py-1 bg-emerald-700 hover:bg-emerald-800 text-white rounded text-[11px] font-semibold cursor-pointer"
                    >
                      Schedule Slot
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="grid grid-cols-3 gap-2.5">
            <div className="col-span-2">
              <label className="block font-medium text-slate-600 mb-1">Round / Stage</label>
              <input
                required
                value={roundName}
                onChange={(e) => setRoundName(e.target.value)}
                placeholder="Group Stage"
                className="w-full px-3 py-2 border border-slate-200 rounded-lg"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-600 mb-1">Match #</label>
              <input
                required
                type="number"
                min={1}
                max={500}
                value={matchNumber}
                onChange={(e) => setMatchNumber(Number(e.target.value))}
                className="w-full px-3 py-2 border border-slate-200 rounded-lg font-mono"
              />
            </div>
          </div>

          {formKnockoutSlotOptions.length > 0 && !editingMatch && (
            <div>
              <label className="block font-medium text-slate-600 mb-1">
                Bracket Slot (Optional for Knockout)
              </label>
              <select
                value={bracketSlotId}
                onChange={(e) => setBracketSlotId(e.target.value)}
                className="w-full px-3 py-2 border border-slate-200 rounded-lg bg-white text-xs"
              >
                <option value="">Auto-resolve from confirmed slot claims</option>
                {formKnockoutSlotOptions.map((slotOpt) => (
                  <option key={slotOpt} value={slotOpt}>
                    {formatSlotLabel(slotOpt)} ({slotOpt})
                  </option>
                ))}
              </select>
            </div>
          )}

          {knownTeamOptions.length > 0 && (
            <div className="p-2.5 bg-slate-50 border border-slate-200 rounded-lg space-y-1">
              <div className="text-[11px] font-semibold text-slate-600">
                Quick-pick from registered / lineup teams ({knownTeamOptions.length})
              </div>
              <div className="flex flex-wrap gap-1.5">
                {knownTeamOptions.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => {
                      if (!teamAName.trim()) setTeamAName(opt.name);
                      else if (!teamBName.trim() && opt.name !== teamAName.trim()) setTeamBName(opt.name);
                      else if (opt.name !== teamBName.trim()) setTeamAName(opt.name);
                    }}
                    className="px-2 py-0.5 bg-white border border-slate-200 hover:border-[#2563EB] rounded text-[11px] font-medium text-[#09142B] cursor-pointer"
                  >
                    + {opt.name}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="block font-medium text-slate-600 mb-1">Team A</label>
              <input
                required
                value={teamAName}
                onChange={(e) => setTeamAName(e.target.value)}
                placeholder="Faisalabad Falcons"
                className="w-full px-3 py-2 border border-slate-200 rounded-lg"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-600 mb-1">Team B</label>
              <input
                required
                value={teamBName}
                onChange={(e) => setTeamBName(e.target.value)}
                placeholder="Lahore Lions"
                className="w-full px-3 py-2 border border-slate-200 rounded-lg"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="block font-medium text-slate-600 mb-1">Match Date</label>
              <input
                required
                type="date"
                value={matchDate}
                onChange={(e) => setMatchDate(e.target.value)}
                className="w-full px-3 py-2 border border-slate-200 rounded-lg font-mono"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-600 mb-1">Match Time (24h)</label>
              <input
                required
                type="time"
                value={matchTime}
                onChange={(e) => setMatchTime(e.target.value)}
                className="w-full px-3 py-2 border border-slate-200 rounded-lg font-mono"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="block font-medium text-slate-600 mb-1">Venue / Pitch</label>
              <input
                required
                value={matchVenue}
                onChange={(e) => setMatchVenue(e.target.value)}
                placeholder="Faisalabad Cricket Ground"
                className="w-full px-3 py-2 border border-slate-200 rounded-lg"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-600 mb-1">Match Status</label>
              <select
                value={matchStatus}
                onChange={(e) => setMatchStatus(e.target.value as TournamentMatchStatus)}
                className="w-full px-3 py-2 border border-slate-200 rounded-lg bg-white"
              >
                <option value="scheduled">scheduled</option>
                <option value="live">live</option>
                <option value="completed">completed</option>
                <option value="postponed">postponed</option>
                <option value="cancelled">cancelled</option>
              </select>
            </div>
          </div>

          <div className="space-y-3">
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="block font-medium text-slate-600">Score / Result (Optional)</label>
                <span className="font-mono text-[10px] text-slate-500">
                  {normalizeMatchScoreSummary(scoreSummary).length}/{MATCH_SCORE_MAX_LENGTH}
                </span>
              </div>
              <input
                type="text"
                maxLength={MATCH_SCORE_MAX_LENGTH}
                autoComplete="off"
                spellCheck={false}
                value={scoreSummary}
                onChange={(e) => setScoreSummary(e.target.value)}
                placeholder="e.g. faisalabad tigers 180/5 vs faisalabad shaheen 175/8"
                className="w-full px-3 py-2 border border-slate-200 rounded-lg font-mono text-xs"
              />
              {draftOutcomePreview && (
                <p
                  className={`mt-1 text-[11px] font-medium ${
                    draftOutcomePreview.outcome === 'unparsed'
                      ? 'text-amber-700'
                      : 'text-emerald-700'
                  }`}
                >
                  {draftOutcomePreview.outcome === 'team_a_win' || draftOutcomePreview.outcome === 'team_b_win'
                    ? `Detected winner: ${draftOutcomePreview.winnerTeamName}`
                    : draftOutcomePreview.outcome === 'tie'
                      ? 'Detected outcome: Match Tied / Draw'
                      : draftOutcomePreview.outcome === 'no_result'
                        ? 'Detected outcome: No Result'
                        : 'Warning: Enter a parseable score/result (e.g. "Team A 180/5 vs Team B 175/8", "2 - 1", "Tie", or "No Result") so points are awarded.'}
                </p>
              )}
            </div>
            <div>
              <label className="block font-medium text-slate-600 mb-1">Fixture Notes (Optional)</label>
              <input
                type="text"
                maxLength={300}
                value={matchNotes}
                onChange={(e) => setMatchNotes(e.target.value)}
                placeholder="Gate opens 60m prior"
                className="w-full px-3 py-2 border border-slate-200 rounded-lg"
              />
            </div>
          </div>

          {localValidationError && (
            <p className="text-xs text-red-700 font-medium">{localValidationError}</p>
          )}

          <button
            type="submit"
            disabled={savingMatch || Boolean(localValidationError) || tournamentEvents.length === 0}
            className="w-full py-2.5 bg-[#09142B] hover:bg-slate-800 disabled:opacity-50 text-white font-semibold rounded-lg inline-flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <PlusCircle className="w-4 h-4" />
            {savingMatch ? 'Saving via Backend...' : editingMatch ? 'Save Match Changes' : 'Publish Match to Schedule'}
          </button>
        </form>

        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="p-4 border-b border-slate-200 flex items-center justify-between">
            <div>
              <h3 className="font-display text-base font-bold text-[#09142B]">
                Scheduled Matches ({filteredMatches.length})
              </h3>
              <p className="text-xs text-slate-500">
                All fixture writes are verified by the backend; real-time listeners sync changes immediately.
              </p>
            </div>
          </div>

          {filteredMatches.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500">
              No matches scheduled for this tournament yet. Use the fixture builder to publish matches.
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {filteredMatches.map((m) => {
                const confirmedAdv = activeAdvancementByMatchId.get(m.id);
                const isDeleting = deletingMatchId === m.id;
                const isLocked = Boolean(confirmedAdv);
                return (
                  <div key={m.id} className="p-4 flex flex-wrap items-center justify-between gap-3 text-xs hover:bg-slate-50">
                    <div className="space-y-0.5 min-w-0 flex-1">
                      <div className="font-mono text-[11px] font-semibold text-[#2563EB] flex flex-wrap items-center gap-1.5">
                        <span>{m.roundName} · Match #{m.matchNumber}</span>
                        {m.bracketSlotId && (
                          <span className="px-1.5 py-0.5 rounded bg-indigo-50 border border-indigo-200 text-indigo-800 text-[10px]">
                            {formatSlotLabel(m.bracketSlotId)}
                          </span>
                        )}
                      </div>
                      <div className="font-bold text-sm text-[#09142B] break-words">
                        {m.teamAName} vs {m.teamBName}
                      </div>
                      <div className="font-mono text-[11px] text-slate-500 break-words">
                        {m.matchDate} · {m.matchTime} · {m.venue}
                      </div>
                      {m.scoreSummary && (
                        <div className="text-[11px] font-semibold text-emerald-700 break-words">
                          Score: {m.scoreSummary}
                        </div>
                      )}
                      <MatchOutcomeBadge parsed={standings.parsedMatchesById[m.id]} />
                      {confirmedAdv && (
                        <div className="inline-flex items-center gap-1 mt-1 px-2 py-0.5 rounded bg-amber-50 border border-amber-200 text-[10px] font-semibold text-amber-900">
                          <Lock className="w-3 h-3" />
                          Advancement Confirmed ({formatSlotLabel(confirmedAdv.targetSlotId)} Side {confirmedAdv.targetSlotSide}) — Reverse first to edit or delete
                        </div>
                      )}
                      {m.notes && <div className="text-[11px] text-slate-500 break-words">{m.notes}</div>}
                    </div>
                    <div className="flex items-center gap-2">
                      <span
                        className={`font-mono font-bold uppercase px-2 py-0.5 rounded border text-[11px] ${
                          m.status === 'live'
                            ? 'bg-emerald-50 border-emerald-300 text-emerald-800'
                            : m.status === 'completed'
                              ? 'bg-slate-100 border-slate-300 text-slate-700'
                              : m.status === 'postponed'
                                ? 'bg-amber-50 border-amber-300 text-amber-800'
                                : m.status === 'cancelled'
                                  ? 'bg-red-50 border-red-200 text-red-700'
                                  : 'bg-blue-50 border-blue-200 text-[#2563EB]'
                        }`}
                      >
                        {m.status}
                      </span>
                      <button
                        type="button"
                        disabled={isLocked || isDeleting}
                        title={
                          isLocked
                            ? 'Reverse confirmed winner advancement first before editing'
                            : 'Edit match'
                        }
                        onClick={() => startEditMatch(m)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 border border-slate-200 hover:bg-slate-100 disabled:opacity-45 disabled:cursor-not-allowed rounded font-semibold text-[#09142B] cursor-pointer"
                      >
                        <Edit3 className="w-3 h-3" />
                        Edit
                      </button>
                      <button
                        type="button"
                        disabled={isLocked || isDeleting}
                        title={
                          isLocked
                            ? 'Reverse confirmed winner advancement first before deleting'
                            : 'Delete match'
                        }
                        onClick={() => handleDeleteMatch(m)}
                        aria-label={`Delete match ${m.matchNumber}`}
                        className="p-1 text-red-600 hover:bg-red-50 disabled:opacity-45 disabled:cursor-not-allowed rounded cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Verified Winner Advancement & Reversal Controls */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="p-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-emerald-700" />
            <div>
              <h3 className="font-display text-base font-bold text-[#09142B]">
                Verified Winner Advancement &amp; Reversal ({completedMatches.length})
              </h3>
              <p className="text-xs text-slate-500">
                Server-verified bracket progression for completed matches. Bracket locks &amp; downstream checks are enforced atomically.
              </p>
            </div>
          </div>
          <span className="font-mono text-[11px] font-semibold px-2.5 py-1 rounded border border-slate-200 bg-slate-50 text-slate-700">
            Bracket Size: {effectiveBracketSize} Teams
          </span>
        </div>

        {completedMatches.length === 0 ? (
          <div className="p-6 text-center text-xs text-slate-500">
            No completed matches yet. Mark a match as <span className="font-mono">completed</span> with a decisive score to verify and advance its winner.
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {completedMatches.map((m) => {
              const parsed = standings.parsedMatchesById[m.id] || parseMatchScoreOutcome(m);
              const confirmedAdv = activeAdvancementByMatchId.get(m.id);
              const stage = normalizeMatchStage(m.roundName);
              const isFinalStage = stage === 'final';
              const isGroupOrOther = stage === 'group' || stage === 'other';
              const hasDecisiveWinner =
                (parsed.outcome === 'team_a_win' || parsed.outcome === 'team_b_win') &&
                Boolean(parsed.winnerTeamName);
              const targetDraft = getDefaultGroupTargetForMatch(m.id);
              const isAdvancing = advancingMatchId === m.id;
              const isReversing = reversingMatchId === m.id;

              const koMaxSlots = !isGroupOrOther && !isFinalStage
                ? getStageMaxSlots(effectiveBracketSize, stage as KnockoutStage)
                : 0;
              const boundSlotNumMatch = m.bracketSlotId?.match(/^([a-z0-9_]+)_(\d+)$/);
              const selectedSourceSlotNum = boundSlotNumMatch
                ? Number(boundSlotNumMatch[2])
                : sourceSlotNumDrafts[m.id] ??
                  (m.matchNumber >= 1 && koMaxSlots > 0 && m.matchNumber <= koMaxSlots ? m.matchNumber : 1);

              return (
                <div key={`adv_row_${m.id}`} className="p-4 flex flex-wrap items-center justify-between gap-4 text-xs">
                  <div className="space-y-1 min-w-[240px] flex-1">
                    <div className="font-mono text-[11px] font-semibold text-[#2563EB]">
                      {m.roundName} · Match #{m.matchNumber}
                    </div>
                    <div className="font-bold text-[#09142B]">
                      {m.teamAName} vs {m.teamBName}
                    </div>
                    {m.scoreSummary && (
                      <div className="text-[11px] text-slate-600 break-words">
                        Score: {m.scoreSummary}
                      </div>
                    )}
                    {confirmedAdv ? (
                      <div className="text-[11px] font-semibold text-emerald-800">
                        Confirmed Winner: {confirmedAdv.winnerTeamName} → {formatSlotLabel(confirmedAdv.targetSlotId)} (Side {confirmedAdv.targetSlotSide}) [{confirmedAdv.tieBreakerMethod}]
                      </div>
                    ) : isFinalStage ? (
                      <div className="text-[11px] font-semibold text-amber-800">
                        {hasDecisiveWinner
                          ? `Tournament Final Winner: ${parsed.winnerTeamName} (Champion — no next round)`
                          : 'Final match requires a decisive score to crown the Champion.'}
                      </div>
                    ) : hasDecisiveWinner ? (
                      <div className="text-[11px] font-semibold text-emerald-700">
                        Verified Winner Candidate: {parsed.winnerTeamName}
                      </div>
                    ) : (
                      <div className="text-[11px] font-medium text-amber-700">
                        Cannot advance: result is not decisive ({parsed.outcome}). Add Super Over, Penalties, or clear score.
                      </div>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {confirmedAdv ? (
                      <>
                        <input
                          type="text"
                          maxLength={200}
                          value={reversalReasons[m.id] || ''}
                          onChange={(e) =>
                            setReversalReasons((prev) => ({ ...prev, [m.id]: e.target.value }))
                          }
                          placeholder="Reversal reason (optional)"
                          className="px-2.5 py-1.5 border border-slate-200 rounded-lg text-xs min-w-[180px]"
                        />
                        <button
                          type="button"
                          disabled={isReversing}
                          onClick={() => handleReverseAdvancement(m)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-amber-600 hover:bg-amber-700 disabled:opacity-50 text-white font-semibold rounded-lg cursor-pointer"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          {isReversing ? 'Reversing...' : 'Reverse Advancement'}
                        </button>
                      </>
                    ) : !isFinalStage && hasDecisiveWinner ? (
                      <>
                        {isGroupOrOther ? (
                          <>
                            <select
                              aria-label={`Target slot for match ${m.matchNumber}`}
                              value={targetDraft.slotId}
                              onChange={(e) =>
                                setTargetSlotDrafts((prev) => ({
                                  ...prev,
                                  [m.id]: { ...targetDraft, slotId: e.target.value },
                                }))
                              }
                              className="px-2.5 py-1.5 border border-slate-200 rounded-lg bg-white text-xs"
                            >
                              {openingSlotOptions.map((slotId) => (
                                <option key={slotId} value={slotId}>
                                  {formatSlotLabel(slotId)}
                                </option>
                              ))}
                            </select>
                            <select
                              aria-label={`Target side for match ${m.matchNumber}`}
                              value={targetDraft.side}
                              onChange={(e) =>
                                setTargetSlotDrafts((prev) => ({
                                  ...prev,
                                  [m.id]: { ...targetDraft, side: e.target.value as 'A' | 'B' },
                                }))
                              }
                              className="px-2.5 py-1.5 border border-slate-200 rounded-lg bg-white text-xs"
                            >
                              <option value="A">
                                Side A {activeClaimMap.get(`${targetDraft.slotId}__A`) ? '(Taken)' : '(Open)'}
                              </option>
                              <option value="B">
                                Side B {activeClaimMap.get(`${targetDraft.slotId}__B`) ? '(Taken)' : '(Open)'}
                              </option>
                            </select>
                          </>
                        ) : koMaxSlots > 0 && !boundSlotNumMatch ? (
                          <select
                            aria-label={`Source bracket slot for match ${m.matchNumber}`}
                            value={selectedSourceSlotNum}
                            onChange={(e) =>
                              setSourceSlotNumDrafts((prev) => ({
                                ...prev,
                                [m.id]: Number(e.target.value),
                              }))
                            }
                            className="px-2.5 py-1.5 border border-slate-200 rounded-lg bg-white text-xs"
                          >
                            {Array.from({ length: koMaxSlots }, (_, idx) => idx + 1).map((num) => (
                              <option key={num} value={num}>
                                Slot #{num}
                              </option>
                            ))}
                          </select>
                        ) : null}

                        <button
                          type="button"
                          disabled={isAdvancing}
                          onClick={() => handleConfirmAdvancement(m, parsed.winnerTeamName!)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white font-semibold rounded-lg cursor-pointer"
                        >
                          <ArrowRightCircle className="w-3.5 h-3.5" />
                          {isAdvancing ? 'Confirming...' : 'Confirm & Advance Winner'}
                        </button>
                      </>
                    ) : null}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Auto-Synced Tournament Points Table */}
      <TournamentStandingsCard
        standings={standings}
        title={activeTournament ? `${activeTournament.title} — Points Table` : 'Tournament Points Table'}
      />

      {/* Read-Only Knockout Bracket Preview & Winner Advancement Suggestions */}
      <TournamentBracketCard
        preview={bracketPreview}
        title={activeTournament ? `${activeTournament.title} — Bracket Preview` : 'Tournament Bracket Preview'}
        selectedSize={bracketConfig ? bracketConfig.bracketSize : bracketSizeOverride}
        onSelectSize={(size) => {
          if (!bracketConfig) {
            setBracketSizeOverride(size);
          }
        }}
      />
    </div>
  );
}

