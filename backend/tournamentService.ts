import crypto from 'node:crypto';
import { FieldValue, type Firestore } from 'firebase-admin/firestore';
import type { TournamentMatch, TournamentMatchStatus } from '../src/types/models';
import { getKnockoutRoundsForSize, normalizeMatchStage, type BracketSize } from '../src/utils/tournamentBracket';
import { normalizeStandingTeamKey } from '../src/utils/tournamentStandings';
import {
  authorizeEventTournamentActorInTx,
  BackendHttpError,
  type VerifiedCaller,
} from './authMiddleware';
import {
  advancementDocId,
  checkScheduleConflicts,
  isKnockoutStage,
  isValidId,
  knockoutEntryDocId,
  parseBracketSize,
  resolveAdvancementTarget,
  resolveVerifiedSourceSlotNumber,
  slotClaimDocId,
  stageTeamLockDocId,
  validateAndResolveKnockoutSlotForMatch,
  validateMatchFields,
  verifyCompletedMatchWinner,
  type MatchRecordWithOptionalStructured,
  type SlotClaimRecord,
} from './tournamentValidation';

function makeId(prefix: string): string {
  return `${prefix}_${crypto.randomUUID().replace(/-/g, '').slice(0, 14)}`;
}

function makeAuditDoc(params: {
  actorUid: string;
  action: string;
  targetCollection: string;
  targetId: string;
  severity: 'info' | 'warning' | 'critical';
  details: string;
}) {
  const id = makeId('log');
  return {
    id,
    data: {
      id,
      actorUid: params.actorUid,
      action: params.action.slice(0, 80),
      targetCollection: params.targetCollection.slice(0, 64),
      targetId: params.targetId.slice(0, 128),
      severity: params.severity,
      details: params.details.slice(0, 500),
      createdAt: new Date().toISOString(),
    },
  };
}

export interface ConfirmAdvancementInput {
  eventId: string;
  sourceMatchId: string;
  bracketSize: BracketSize;
  sourceSlotNumber?: number;
  targetSlotId?: string;
  targetSlotSide?: 'A' | 'B';
  expectedWinnerTeamName?: string;
}

export async function confirmWinnerAdvancementInBackend(
  adminDb: Firestore,
  caller: VerifiedCaller,
  input: ConfirmAdvancementInput
) {
  if (!isValidId(input.eventId) || !isValidId(input.sourceMatchId)) {
    throw new BackendHttpError(400, 'INVALID_IDS', 'Valid eventId and sourceMatchId are required.');
  }
  const bracketSize = parseBracketSize(input.bracketSize);
  if (!bracketSize) {
    throw new BackendHttpError(400, 'INVALID_BRACKET_SIZE', 'bracketSize must be 4, 8, 16, or 32.');
  }

  const advId = advancementDocId(input.eventId, input.sourceMatchId);
  const matchRef = adminDb.collection('tournament_matches').doc(input.sourceMatchId);
  const configRef = adminDb.collection('tournament_bracket_configs').doc(input.eventId);
  const advRef = adminDb.collection('tournament_advancements').doc(advId);
  const claimsQuery = adminDb.collection('tournament_slot_claims').where('eventId', '==', input.eventId);

  return adminDb.runTransaction(async (tx) => {
    const [actor, matchSnap, configSnap, advSnap, claimsSnap] = await Promise.all([
      authorizeEventTournamentActorInTx(tx, adminDb, caller, input.eventId),
      tx.get(matchRef),
      tx.get(configRef),
      tx.get(advRef),
      tx.get(claimsQuery),
    ]);
    const organizerId = String(actor.eventData.organizerId || '');

    if (!matchSnap.exists) {
      throw new BackendHttpError(404, 'SOURCE_MATCH_NOT_FOUND', `Source match "${input.sourceMatchId}" not found.`);
    }

    const match = matchSnap.data() as MatchRecordWithOptionalStructured;
    if (match.eventId !== input.eventId) {
      throw new BackendHttpError(
        400,
        'EVENT_MISMATCH',
        'Source match does not belong to the specified tournament event.'
      );
    }

    if (configSnap.exists) {
      const pinnedSize = configSnap.data()?.bracketSize;
      if (pinnedSize !== bracketSize) {
        throw new BackendHttpError(
          409,
          'BRACKET_SIZE_LOCKED',
          `Tournament bracket size is already pinned to ${pinnedSize} teams.`
        );
      }
    }

    if (advSnap.exists && advSnap.data()?.status === 'confirmed') {
      throw new BackendHttpError(
        409,
        'DUPLICATE_ADVANCEMENT',
        `Match #${match.matchNumber} already has a confirmed advancement into ${advSnap.data()?.targetSlotId}.`
      );
    }

    let verified;
    try {
      verified = verifyCompletedMatchWinner(match);
    } catch (err) {
      throw new BackendHttpError(
        400,
        'MATCH_WINNER_UNVERIFIED',
        err instanceof Error ? err.message : 'Match result could not be verified.'
      );
    }

    if (
      input.expectedWinnerTeamName &&
      normalizeStandingTeamKey(input.expectedWinnerTeamName) !== verified.winnerTeamKey
    ) {
      throw new BackendHttpError(
        409,
        'WINNER_MISMATCH',
        `Client proposed winner "${input.expectedWinnerTeamName}" does not match authoritative result "${verified.winnerTeamName}".`
      );
    }

    const eventSlotClaims = claimsSnap.docs.map((d) => d.data() as SlotClaimRecord);
    const sourceStageNorm = normalizeMatchStage(match.roundName);
    let verifiedSourceSlotNumber = input.sourceSlotNumber;

    if (isKnockoutStage(sourceStageNorm)) {
      try {
        verifiedSourceSlotNumber = resolveVerifiedSourceSlotNumber({
          bracketSize,
          sourceStage: sourceStageNorm,
          match,
          requestedSourceSlotNumber: input.sourceSlotNumber,
          eventSlotClaims,
        });
      } catch (err) {
        throw new BackendHttpError(
          409,
          'INVALID_SOURCE_SLOT',
          err instanceof Error ? err.message : 'Source match slot could not be verified.'
        );
      }
    }

    let resolvedTarget;
    try {
      resolvedTarget = resolveAdvancementTarget({
        bracketSize,
        sourceRoundName: match.roundName,
        sourceSlotNumber: verifiedSourceSlotNumber,
        requestedTargetSlotId: input.targetSlotId,
        requestedTargetSlotSide: input.targetSlotSide,
      });
    } catch (err) {
      throw new BackendHttpError(
        400,
        'INVALID_BRACKET_TRANSITION',
        err instanceof Error ? err.message : 'Invalid bracket slot transition.'
      );
    }

    const claimId = slotClaimDocId(input.eventId, resolvedTarget.targetSlotId, resolvedTarget.targetSlotSide);
    const claimRef = adminDb.collection('tournament_slot_claims').doc(claimId);
    const stageLockId = stageTeamLockDocId(input.eventId, resolvedTarget.targetStage, verified.winnerTeamName);
    const stageLockRef = adminDb.collection('tournament_stage_team_locks').doc(stageLockId);

    const [claimSnap, stageLockSnap] = await Promise.all([tx.get(claimRef), tx.get(stageLockRef)]);

    if (claimSnap.exists && claimSnap.data()?.status === 'claimed') {
      throw new BackendHttpError(
        409,
        'SLOT_ALREADY_CLAIMED',
        `Target slot ${resolvedTarget.targetSlotId} (side ${resolvedTarget.targetSlotSide}) is already claimed by Match #${claimSnap.data()?.sourceMatchNumber ?? claimSnap.data()?.sourceMatchId}.`
      );
    }

    const existingTeamStageClaim = eventSlotClaims.find(
      (c) =>
        c.status === 'claimed' &&
        c.targetStage === resolvedTarget.targetStage &&
        c.teamKey === verified.winnerTeamKey
    );
    if ((stageLockSnap.exists && stageLockSnap.data()?.status === 'claimed') || existingTeamStageClaim) {
      const occupiedSlot =
        stageLockSnap.data()?.targetSlotId || existingTeamStageClaim?.targetSlotId || resolvedTarget.targetStage;
      throw new BackendHttpError(
        409,
        'TEAM_ALREADY_ADVANCED_IN_ROUND',
        `${verified.winnerTeamName} has already claimed a slot (${occupiedSlot}) in ${resolvedTarget.targetStage}.`
      );
    }

    const audit = makeAuditDoc({
      actorUid: actor.uid,
      action: 'tournament_advancement_confirmed',
      targetCollection: 'tournament_advancements',
      targetId: advId,
      severity: 'info',
      details: `Verified and advanced ${verified.winnerTeamName} from ${match.roundName} #${match.matchNumber} to ${resolvedTarget.targetSlotId} (${resolvedTarget.targetSlotSide}).`,
    });

    if (!configSnap.exists) {
      tx.set(configRef, {
        id: input.eventId,
        eventId: input.eventId,
        organizerId,
        bracketSize,
        createdByUid: actor.uid,
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });
    }

    tx.set(advRef, {
      id: advId,
      eventId: input.eventId,
      organizerId,
      bracketSize,
      sourceMatchId: match.id,
      sourceMatchNumber: match.matchNumber,
      sourceRoundName: match.roundName,
      sourceStage: resolvedTarget.sourceStage,
      sourceSlotNumber: resolvedTarget.sourceSlotNumber,
      targetStage: resolvedTarget.targetStage,
      targetSlotNumber: resolvedTarget.targetSlotNumber,
      targetSlotId: resolvedTarget.targetSlotId,
      targetSlotSide: resolvedTarget.targetSlotSide,
      nextDownstreamSlotId: resolvedTarget.nextDownstreamSlotId,
      nextDownstreamSlotSide: resolvedTarget.nextDownstreamSlotSide,
      winnerSide: verified.winnerSide,
      winnerTeamId: verified.winnerTeamId,
      winnerTeamName: verified.winnerTeamName,
      winnerTeamKey: verified.winnerTeamKey,
      loserTeamName: verified.loserTeamName,
      tieBreakerMethod: verified.tieBreakerMethod,
      verifiedScoreSummary: match.scoreSummary || '',
      status: 'confirmed',
      confirmedByUid: actor.uid,
      confirmedAt: FieldValue.serverTimestamp(),
      createdAt: advSnap.exists ? advSnap.data()?.createdAt ?? FieldValue.serverTimestamp() : FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });

    tx.set(claimRef, {
      id: claimId,
      eventId: input.eventId,
      organizerId,
      targetSlotId: resolvedTarget.targetSlotId,
      targetStage: resolvedTarget.targetStage,
      targetSlotNumber: resolvedTarget.targetSlotNumber,
      targetSlotSide: resolvedTarget.targetSlotSide,
      status: 'claimed',
      advancementId: advId,
      sourceMatchId: match.id,
      sourceMatchNumber: match.matchNumber,
      teamId: verified.winnerTeamId,
      teamName: verified.winnerTeamName,
      teamKey: verified.winnerTeamKey,
      claimedByUid: actor.uid,
      claimedAt: FieldValue.serverTimestamp(),
      createdAt: claimSnap.exists ? claimSnap.data()?.createdAt ?? FieldValue.serverTimestamp() : FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });

    tx.set(stageLockRef, {
      id: stageLockId,
      eventId: input.eventId,
      organizerId,
      targetStage: resolvedTarget.targetStage,
      targetSlotId: resolvedTarget.targetSlotId,
      targetSlotSide: resolvedTarget.targetSlotSide,
      advancementId: advId,
      sourceMatchId: match.id,
      teamKey: verified.winnerTeamKey,
      teamName: verified.winnerTeamName,
      status: 'claimed',
      updatedAt: FieldValue.serverTimestamp(),
    });

    tx.set(adminDb.collection('audit_logs').doc(audit.id), audit.data);

    return {
      advancementId: advId,
      slotClaimId: claimId,
      eventId: input.eventId,
      sourceMatchId: match.id,
      bracketSize,
      sourceSlotNumber: resolvedTarget.sourceSlotNumber,
      targetSlotId: resolvedTarget.targetSlotId,
      targetSlotSide: resolvedTarget.targetSlotSide,
      targetStage: resolvedTarget.targetStage,
      winnerTeamId: verified.winnerTeamId,
      winnerTeamName: verified.winnerTeamName,
      winnerTeamKey: verified.winnerTeamKey,
      tieBreakerMethod: verified.tieBreakerMethod,
      status: 'confirmed' as const,
    };
  });
}

export async function reverseWinnerAdvancementInBackend(
  adminDb: Firestore,
  caller: VerifiedCaller,
  input: { eventId: string; sourceMatchId: string; reason?: string }
) {
  if (!isValidId(input.eventId) || !isValidId(input.sourceMatchId)) {
    throw new BackendHttpError(400, 'INVALID_IDS', 'Valid eventId and sourceMatchId are required.');
  }
  const advId = advancementDocId(input.eventId, input.sourceMatchId);
  const advRef = adminDb.collection('tournament_advancements').doc(advId);
  const reason = (input.reason || 'Organizer requested reversal').trim().slice(0, 240);

  return adminDb.runTransaction(async (tx) => {
    const [actor, advSnap] = await Promise.all([
      authorizeEventTournamentActorInTx(tx, adminDb, caller, input.eventId),
      tx.get(advRef),
    ]);
    if (!advSnap.exists) {
      throw new BackendHttpError(404, 'ADVANCEMENT_NOT_FOUND', `Advancement "${advId}" does not exist.`);
    }
    const adv = advSnap.data()!;
    if (adv.eventId !== input.eventId) {
      throw new BackendHttpError(400, 'EVENT_MISMATCH', 'Advancement does not belong to this event.');
    }
    if (adv.status !== 'confirmed') {
      throw new BackendHttpError(409, 'ALREADY_REVERSED', 'This winner advancement is already reversed.');
    }

    const claimId = slotClaimDocId(input.eventId, String(adv.targetSlotId), adv.targetSlotSide as 'A' | 'B');
    const claimRef = adminDb.collection('tournament_slot_claims').doc(claimId);
    const nextSlotRef =
      adv.nextDownstreamSlotId && adv.nextDownstreamSlotSide
        ? adminDb
            .collection('tournament_slot_claims')
            .doc(slotClaimDocId(input.eventId, String(adv.nextDownstreamSlotId), adv.nextDownstreamSlotSide as 'A' | 'B'))
        : null;

    const targetStage = String(adv.targetStage);
    const winnerTeamName = String(adv.winnerTeamName);
    const winnerTeamKey = String(adv.winnerTeamKey);
    const entryRef = isKnockoutStage(targetStage)
      ? adminDb
          .collection('tournament_knockout_entries')
          .doc(knockoutEntryDocId(input.eventId, targetStage, winnerTeamName))
      : null;
    const stageLockRef = isKnockoutStage(targetStage)
      ? adminDb
          .collection('tournament_stage_team_locks')
          .doc(stageTeamLockDocId(input.eventId, targetStage, winnerTeamName))
      : null;

    const matchesQuery = adminDb.collection('tournament_matches').where('eventId', '==', input.eventId);

    const [claimSnap, nextSlotSnap, entrySnap, stageLockSnap, eventMatchesSnap] = await Promise.all([
      tx.get(claimRef),
      nextSlotRef ? tx.get(nextSlotRef) : Promise.resolve(null),
      entryRef ? tx.get(entryRef) : Promise.resolve(null),
      stageLockRef ? tx.get(stageLockRef) : Promise.resolve(null),
      tx.get(matchesQuery),
    ]);

    if (nextSlotSnap && nextSlotSnap.exists && nextSlotSnap.data()?.status === 'claimed') {
      throw new BackendHttpError(
        409,
        'DOWNSTREAM_ADVANCEMENT_EXISTS',
        `Cannot reverse advancement: downstream slot ${adv.nextDownstreamSlotId} (${adv.nextDownstreamSlotSide}) is already claimed.`
      );
    }

    if (entrySnap && entrySnap.exists && entrySnap.data()?.status === 'active') {
      throw new BackendHttpError(
        409,
        'DOWNSTREAM_FIXTURE_LOCKED',
        `Cannot reverse advancement: ${winnerTeamName} has an active knockout entry in ${targetStage}.`
      );
    }

    const bracketSize = parseBracketSize(adv.bracketSize);
    const protectedStages = new Set<string>([targetStage]);
    if (bracketSize && isKnockoutStage(targetStage)) {
      const roundsOrder = getKnockoutRoundsForSize(bracketSize);
      const tIdx = roundsOrder.indexOf(targetStage);
      if (tIdx !== -1) {
        for (let i = tIdx; i < roundsOrder.length; i++) {
          protectedStages.add(roundsOrder[i]);
        }
      }
    }

    for (const mDoc of eventMatchesSnap.docs) {
      const m = mDoc.data() as TournamentMatch;
      if (m.status === 'cancelled') continue;
      const mStage = normalizeMatchStage(m.roundName);
      if (protectedStages.has(mStage)) {
        const keyA = normalizeStandingTeamKey(m.teamAName);
        const keyB = normalizeStandingTeamKey(m.teamBName);
        if (keyA === winnerTeamKey || keyB === winnerTeamKey) {
          throw new BackendHttpError(
            409,
            'DOWNSTREAM_MATCH_EXISTS',
            `Cannot reverse advancement: ${winnerTeamName} already appears in active ${m.roundName} Match #${m.matchNumber}. Cancel or remove that fixture first.`
          );
        }
      }
    }

    if (!claimSnap.exists || claimSnap.data()?.advancementId !== advId) {
      throw new BackendHttpError(409, 'SLOT_CLAIM_MISMATCH', 'Slot claim lock does not match advancement record.');
    }

    const audit = makeAuditDoc({
      actorUid: actor.uid,
      action: 'tournament_advancement_reversed',
      targetCollection: 'tournament_advancements',
      targetId: advId,
      severity: 'warning',
      details: `Reversed ${winnerTeamName} from ${adv.targetSlotId} (${adv.targetSlotSide}). Reason: ${reason}`,
    });

    tx.update(advRef, {
      status: 'reversed',
      reversedByUid: actor.uid,
      reversedAt: FieldValue.serverTimestamp(),
      reversalReason: reason,
      updatedAt: FieldValue.serverTimestamp(),
    });

    tx.update(claimRef, {
      status: 'released',
      releasedByUid: actor.uid,
      releasedAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });

    if (stageLockRef && stageLockSnap?.exists && stageLockSnap.data()?.advancementId === advId) {
      tx.update(stageLockRef, {
        status: 'released',
        releasedByUid: actor.uid,
        releasedAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });
    }

    tx.set(adminDb.collection('audit_logs').doc(audit.id), audit.data);

    return {
      advancementId: advId,
      slotClaimId: claimId,
      status: 'reversed' as const,
    };
  });
}

export async function createMatchInBackend(
  adminDb: Firestore,
  caller: VerifiedCaller,
  input: {
    eventId: string;
    roundName: string;
    matchNumber: number;
    teamAId?: string;
    teamAName: string;
    teamBId?: string;
    teamBName: string;
    matchDate: string;
    matchTime: string;
    venue: string;
    status?: TournamentMatchStatus;
    scoreSummary?: string;
    notes?: string;
    bracketSlotId?: string;
  }
) {
  if (!isValidId(input.eventId)) {
    throw new BackendHttpError(400, 'INVALID_EVENT_ID', 'Valid eventId is required.');
  }
  const status: TournamentMatchStatus = input.status || 'scheduled';

  try {
    validateMatchFields({
      roundName: input.roundName,
      matchNumber: Math.floor(input.matchNumber),
      teamAName: input.teamAName,
      teamBName: input.teamBName,
      matchDate: input.matchDate,
      matchTime: input.matchTime,
      venue: input.venue,
      status,
      scoreSummary: input.scoreSummary,
      notes: input.notes,
    });
  } catch (err) {
    throw new BackendHttpError(400, 'INVALID_MATCH_INPUT', err instanceof Error ? err.message : 'Invalid match.');
  }

  const stage = normalizeMatchStage(input.roundName);
  if (input.bracketSlotId && input.bracketSlotId.trim() && !isKnockoutStage(stage)) {
    throw new BackendHttpError(
      400,
      'INVALID_BRACKET_SLOT',
      'bracketSlotId is only allowed on knockout-stage matches.'
    );
  }

  const matchId = makeId('mch');
  const cleanA = input.teamAName.trim().slice(0, 80);
  const cleanB = input.teamBName.trim().slice(0, 80);
  const nowIso = new Date().toISOString();
  const koActive = isKnockoutStage(stage) && status !== 'cancelled';

  const configRef = adminDb.collection('tournament_bracket_configs').doc(input.eventId);
  const claimsQuery = adminDb.collection('tournament_slot_claims').where('eventId', '==', input.eventId);
  const entryARef = koActive
    ? adminDb.collection('tournament_knockout_entries').doc(knockoutEntryDocId(input.eventId, stage, cleanA))
    : null;
  const entryBRef = koActive
    ? adminDb.collection('tournament_knockout_entries').doc(knockoutEntryDocId(input.eventId, stage, cleanB))
    : null;

  return adminDb.runTransaction(async (tx) => {
    const [actor, existingSnap, configSnap, claimsSnap, eASnap, eBSnap] = await Promise.all([
      authorizeEventTournamentActorInTx(tx, adminDb, caller, input.eventId),
      tx.get(adminDb.collection('tournament_matches').where('eventId', '==', input.eventId)),
      tx.get(configRef),
      tx.get(claimsQuery),
      entryARef ? tx.get(entryARef) : Promise.resolve(null),
      entryBRef ? tx.get(entryBRef) : Promise.resolve(null),
    ]);
    const organizerId = String(actor.eventData.organizerId || '');
    const existingMatches = existingSnap.docs.map((d) => d.data() as MatchRecordWithOptionalStructured);

    try {
      checkScheduleConflicts(
        {
          roundName: input.roundName,
          matchNumber: Math.floor(input.matchNumber),
          teamAName: cleanA,
          teamBName: cleanB,
          matchDate: input.matchDate.trim(),
          matchTime: input.matchTime.trim(),
          venue: input.venue.trim(),
          status,
        },
        existingMatches
      );
    } catch (err) {
      throw new BackendHttpError(409, 'SCHEDULE_CONFLICT', err instanceof Error ? err.message : 'Conflict.');
    }

    let resolvedBracketSlotId: string | undefined;
    if (isKnockoutStage(stage)) {
      const bracketConfigSize = configSnap.exists ? parseBracketSize(configSnap.data()?.bracketSize) : null;
      const eventSlotClaims = claimsSnap.docs.map((d) => d.data() as SlotClaimRecord);
      try {
        resolvedBracketSlotId = validateAndResolveKnockoutSlotForMatch({
          stage,
          status,
          teamAName: cleanA,
          teamBName: cleanB,
          requestedBracketSlotId: input.bracketSlotId,
          bracketConfigSize,
          eventSlotClaims,
          existingMatches,
        });
      } catch (err) {
        throw new BackendHttpError(
          409,
          'SLOT_CLAIM_MISMATCH',
          err instanceof Error ? err.message : 'Knockout slot validation failed.'
        );
      }
    }

    if (koActive && entryARef && entryBRef) {
      if (eASnap?.exists && eASnap.data()?.status === 'active') {
        throw new BackendHttpError(
          409,
          'DUPLICATE_KNOCKOUT_ENTRY',
          `${cleanA} is already scheduled in an active ${stage} match.`
        );
      }
      if (eBSnap?.exists && eBSnap.data()?.status === 'active') {
        throw new BackendHttpError(
          409,
          'DUPLICATE_KNOCKOUT_ENTRY',
          `${cleanB} is already scheduled in an active ${stage} match.`
        );
      }

      tx.set(entryARef, {
        id: entryARef.id,
        eventId: input.eventId,
        organizerId,
        matchId,
        stage,
        teamName: cleanA,
        teamKey: normalizeStandingTeamKey(cleanA),
        status: 'active',
        updatedAt: FieldValue.serverTimestamp(),
      });
      tx.set(entryBRef, {
        id: entryBRef.id,
        eventId: input.eventId,
        organizerId,
        matchId,
        stage,
        teamName: cleanB,
        teamKey: normalizeStandingTeamKey(cleanB),
        status: 'active',
        updatedAt: FieldValue.serverTimestamp(),
      });
    }

    const matchDoc: MatchRecordWithOptionalStructured = {
      id: matchId,
      eventId: input.eventId,
      organizerId,
      roundName: input.roundName.trim().slice(0, 64),
      matchNumber: Math.floor(input.matchNumber),
      teamAId: (input.teamAId || normalizeStandingTeamKey(cleanA)).slice(0, 128),
      teamAName: cleanA,
      teamBId: (input.teamBId || normalizeStandingTeamKey(cleanB)).slice(0, 128),
      teamBName: cleanB,
      matchDate: input.matchDate.trim(),
      matchTime: input.matchTime.trim(),
      venue: input.venue.trim().slice(0, 160),
      status,
      ...(input.scoreSummary?.trim() ? { scoreSummary: input.scoreSummary.trim().slice(0, 120) } : {}),
      ...(input.notes?.trim() ? { notes: input.notes.trim().slice(0, 300) } : {}),
      ...(resolvedBracketSlotId ? { bracketSlotId: resolvedBracketSlotId } : {}),
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    const audit = makeAuditDoc({
      actorUid: actor.uid,
      action: 'tournament_match_created',
      targetCollection: 'tournament_matches',
      targetId: matchId,
      severity: 'info',
      details: `Created ${matchDoc.roundName} #${matchDoc.matchNumber}: ${cleanA} vs ${cleanB}`,
    });

    tx.set(adminDb.collection('tournament_matches').doc(matchId), matchDoc);
    tx.set(adminDb.collection('audit_logs').doc(audit.id), audit.data);
    return matchDoc;
  });
}

export async function updateMatchInBackend(
  adminDb: Firestore,
  caller: VerifiedCaller,
  eventId: string,
  matchId: string,
  updates: Partial<{
    roundName: string;
    matchNumber: number;
    teamAId: string;
    teamAName: string;
    teamBId: string;
    teamBName: string;
    matchDate: string;
    matchTime: string;
    venue: string;
    status: TournamentMatchStatus;
    scoreSummary: string;
    notes: string;
  }>
) {
  if (!isValidId(eventId) || !isValidId(matchId)) {
    throw new BackendHttpError(400, 'INVALID_IDS', 'Valid eventId and matchId are required.');
  }
  const matchRef = adminDb.collection('tournament_matches').doc(matchId);
  const advRef = adminDb.collection('tournament_advancements').doc(advancementDocId(eventId, matchId));
  const configRef = adminDb.collection('tournament_bracket_configs').doc(eventId);
  const claimsQuery = adminDb.collection('tournament_slot_claims').where('eventId', '==', eventId);

  return adminDb.runTransaction(async (tx) => {
    const [actor, matchSnap, advSnap, existingSnap, configSnap, claimsSnap] = await Promise.all([
      authorizeEventTournamentActorInTx(tx, adminDb, caller, eventId),
      tx.get(matchRef),
      tx.get(advRef),
      tx.get(adminDb.collection('tournament_matches').where('eventId', '==', eventId)),
      tx.get(configRef),
      tx.get(claimsQuery),
    ]);

    if (!matchSnap.exists) {
      throw new BackendHttpError(404, 'MATCH_NOT_FOUND', `Match "${matchId}" not found.`);
    }
    const existing = matchSnap.data() as MatchRecordWithOptionalStructured;
    if (existing.eventId !== eventId) {
      throw new BackendHttpError(400, 'EVENT_MISMATCH', 'Match does not belong to the specified event.');
    }

    if (advSnap.exists && advSnap.data()?.status === 'confirmed') {
      throw new BackendHttpError(
        409,
        'SOURCE_MATCH_LOCKED',
        'Cannot edit a match after its winner advancement is confirmed. Reverse the advancement first.'
      );
    }

    const oldStage = normalizeMatchStage(existing.roundName);
    const nextRoundName = (updates.roundName ?? existing.roundName).trim().slice(0, 64);
    const nextStage = normalizeMatchStage(nextRoundName);
    const nextTeamA = (updates.teamAName ?? existing.teamAName).trim().slice(0, 80);
    const nextTeamB = (updates.teamBName ?? existing.teamBName).trim().slice(0, 80);

    if (isKnockoutStage(oldStage) || isKnockoutStage(nextStage)) {
      if (
        nextStage !== oldStage ||
        normalizeStandingTeamKey(nextTeamA) !== normalizeStandingTeamKey(existing.teamAName) ||
        normalizeStandingTeamKey(nextTeamB) !== normalizeStandingTeamKey(existing.teamBName)
      ) {
        throw new BackendHttpError(
          400,
          'KNOCKOUT_IDENTITY_IMMUTABLE',
          'Cannot change teams or stage on an existing knockout match. Cancel or delete this fixture and create a new one.'
        );
      }
    }

    const nextStatus = updates.status ?? existing.status;
    const nextMatch = {
      roundName: nextRoundName,
      matchNumber: Math.floor(updates.matchNumber ?? existing.matchNumber),
      teamAId: (updates.teamAId ?? existing.teamAId).slice(0, 128),
      teamAName: nextTeamA,
      teamBId: (updates.teamBId ?? existing.teamBId).slice(0, 128),
      teamBName: nextTeamB,
      matchDate: (updates.matchDate ?? existing.matchDate).trim(),
      matchTime: (updates.matchTime ?? existing.matchTime).trim(),
      venue: (updates.venue ?? existing.venue).trim().slice(0, 160),
      status: nextStatus,
      scoreSummary: updates.scoreSummary !== undefined ? updates.scoreSummary.trim() : existing.scoreSummary,
      notes: updates.notes !== undefined ? updates.notes.trim() : existing.notes,
    };

    const existingMatches = existingSnap.docs.map((d) => d.data() as MatchRecordWithOptionalStructured);
    try {
      validateMatchFields(nextMatch);
      checkScheduleConflicts({ ...nextMatch, matchId }, existingMatches);
    } catch (err) {
      throw new BackendHttpError(409, 'MATCH_VALIDATION_OR_CONFLICT', err instanceof Error ? err.message : 'Invalid update.');
    }

    let reactivatedSlotId = existing.bracketSlotId;
    if (isKnockoutStage(oldStage)) {
      const entryARef = adminDb
        .collection('tournament_knockout_entries')
        .doc(knockoutEntryDocId(eventId, oldStage, existing.teamAName));
      const entryBRef = adminDb
        .collection('tournament_knockout_entries')
        .doc(knockoutEntryDocId(eventId, oldStage, existing.teamBName));

      const [eASnap, eBSnap] = await Promise.all([tx.get(entryARef), tx.get(entryBRef)]);
      if (existing.status !== 'cancelled' && nextStatus === 'cancelled') {
        if (eASnap.exists) tx.update(entryARef, { status: 'cancelled', updatedAt: FieldValue.serverTimestamp() });
        if (eBSnap.exists) tx.update(entryBRef, { status: 'cancelled', updatedAt: FieldValue.serverTimestamp() });
      } else if (existing.status === 'cancelled' && nextStatus !== 'cancelled') {
        if (eASnap.exists && eASnap.data()?.status === 'active') {
          throw new BackendHttpError(409, 'DUPLICATE_KNOCKOUT_ENTRY', `${existing.teamAName} already has an active match in ${oldStage}.`);
        }
        if (eBSnap.exists && eBSnap.data()?.status === 'active') {
          throw new BackendHttpError(409, 'DUPLICATE_KNOCKOUT_ENTRY', `${existing.teamBName} already has an active match in ${oldStage}.`);
        }
        const bracketConfigSize = configSnap.exists ? parseBracketSize(configSnap.data()?.bracketSize) : null;
        const eventSlotClaims = claimsSnap.docs.map((d) => d.data() as SlotClaimRecord);
        try {
          reactivatedSlotId = validateAndResolveKnockoutSlotForMatch({
            stage: oldStage,
            status: nextStatus,
            teamAName: existing.teamAName,
            teamBName: existing.teamBName,
            requestedBracketSlotId: existing.bracketSlotId,
            bracketConfigSize,
            eventSlotClaims,
            existingMatches,
            excludeMatchId: matchId,
          });
        } catch (err) {
          throw new BackendHttpError(
            409,
            'SLOT_CLAIM_MISMATCH',
            err instanceof Error ? err.message : 'Cannot reactivate cancelled knockout fixture.'
          );
        }

        tx.set(entryARef, {
          id: entryARef.id,
          eventId,
          organizerId: existing.organizerId,
          matchId,
          stage: oldStage,
          teamName: existing.teamAName,
          teamKey: normalizeStandingTeamKey(existing.teamAName),
          status: 'active',
          updatedAt: FieldValue.serverTimestamp(),
        });
        tx.set(entryBRef, {
          id: entryBRef.id,
          eventId,
          organizerId: existing.organizerId,
          matchId,
          stage: oldStage,
          teamName: existing.teamBName,
          teamKey: normalizeStandingTeamKey(existing.teamBName),
          status: 'active',
          updatedAt: FieldValue.serverTimestamp(),
        });
      }
    }

    const nowIso = new Date().toISOString();
    const patchPayload: Record<string, unknown> = {
      roundName: nextMatch.roundName,
      matchNumber: nextMatch.matchNumber,
      teamAId: nextMatch.teamAId,
      teamAName: nextMatch.teamAName,
      teamBId: nextMatch.teamBId,
      teamBName: nextMatch.teamBName,
      matchDate: nextMatch.matchDate,
      matchTime: nextMatch.matchTime,
      venue: nextMatch.venue,
      status: nextMatch.status,
      ...(reactivatedSlotId && !existing.bracketSlotId ? { bracketSlotId: reactivatedSlotId } : {}),
      updatedAt: nowIso,
    };

    if (updates.scoreSummary !== undefined) {
      patchPayload.scoreSummary = nextMatch.scoreSummary ? nextMatch.scoreSummary : FieldValue.delete();
    }
    if (updates.notes !== undefined) {
      patchPayload.notes = nextMatch.notes ? nextMatch.notes : FieldValue.delete();
    }

    const audit = makeAuditDoc({
      actorUid: actor.uid,
      action: 'tournament_match_updated',
      targetCollection: 'tournament_matches',
      targetId: matchId,
      severity: 'info',
      details: `Updated ${nextMatch.roundName} #${nextMatch.matchNumber} (status=${nextMatch.status}, score="${nextMatch.scoreSummary || ''}")`,
    });

    tx.update(matchRef, patchPayload);
    tx.set(adminDb.collection('audit_logs').doc(audit.id), audit.data);

    return {
      ...existing,
      ...nextMatch,
      ...(reactivatedSlotId ? { bracketSlotId: reactivatedSlotId } : {}),
      updatedAt: nowIso,
    };
  });
}

export async function deleteMatchInBackend(
  adminDb: Firestore,
  caller: VerifiedCaller,
  eventId: string,
  matchId: string
) {
  if (!isValidId(eventId) || !isValidId(matchId)) {
    throw new BackendHttpError(400, 'INVALID_IDS', 'Valid eventId and matchId are required.');
  }
  const matchRef = adminDb.collection('tournament_matches').doc(matchId);
  const advRef = adminDb.collection('tournament_advancements').doc(advancementDocId(eventId, matchId));

  return adminDb.runTransaction(async (tx) => {
    const [actor, matchSnap, advSnap] = await Promise.all([
      authorizeEventTournamentActorInTx(tx, adminDb, caller, eventId),
      tx.get(matchRef),
      tx.get(advRef),
    ]);
    if (!matchSnap.exists) {
      throw new BackendHttpError(404, 'MATCH_NOT_FOUND', `Match "${matchId}" not found.`);
    }
    const existing = matchSnap.data() as TournamentMatch;
    if (existing.eventId !== eventId) {
      throw new BackendHttpError(400, 'EVENT_MISMATCH', 'Match does not belong to this event.');
    }
    if (advSnap.exists && advSnap.data()?.status === 'confirmed') {
      throw new BackendHttpError(
        409,
        'SOURCE_MATCH_LOCKED',
        'Cannot delete a match while its winner advancement is confirmed. Reverse advancement first.'
      );
    }

    const stage = normalizeMatchStage(existing.roundName);
    if (isKnockoutStage(stage)) {
      const entryARef = adminDb
        .collection('tournament_knockout_entries')
        .doc(knockoutEntryDocId(eventId, stage, existing.teamAName));
      const entryBRef = adminDb
        .collection('tournament_knockout_entries')
        .doc(knockoutEntryDocId(eventId, stage, existing.teamBName));
      const [eASnap, eBSnap] = await Promise.all([tx.get(entryARef), tx.get(entryBRef)]);
      if (eASnap.exists && eASnap.data()?.matchId === matchId) {
        tx.update(entryARef, { status: 'cancelled', updatedAt: FieldValue.serverTimestamp() });
      }
      if (eBSnap.exists && eBSnap.data()?.matchId === matchId) {
        tx.update(entryBRef, { status: 'cancelled', updatedAt: FieldValue.serverTimestamp() });
      }
    }

    const audit = makeAuditDoc({
      actorUid: actor.uid,
      action: 'tournament_match_deleted',
      targetCollection: 'tournament_matches',
      targetId: matchId,
      severity: 'warning',
      details: `Deleted ${existing.roundName} #${existing.matchNumber} (${existing.teamAName} vs ${existing.teamBName})`,
    });

    tx.delete(matchRef);
    tx.set(adminDb.collection('audit_logs').doc(audit.id), audit.data);

    return { deleted: true, matchId };
  });
}
