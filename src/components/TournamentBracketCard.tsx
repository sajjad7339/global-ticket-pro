import { AlertTriangle, ArrowRight, Crown, GitBranch, Info, Trophy } from 'lucide-react';
import {
  SUPPORTED_BRACKET_SIZES,
  type BracketSize,
  type BracketSlotMatch,
  type TournamentBracketPreview,
} from '../utils/tournamentBracket';

interface TournamentBracketCardProps {
  preview: TournamentBracketPreview;
  title?: string;
  selectedSize?: BracketSize | 'auto';
  onSelectSize?: (size: BracketSize | 'auto') => void;
}

function getSlotStatusLabel(slot: BracketSlotMatch): { text: string; className: string } {
  if (slot.sourceType === 'bye') {
    return {
      text: 'Auto Bye (Preview)',
      className: 'bg-slate-100 border-slate-300 text-slate-700',
    };
  }
  if (slot.sourceType === 'calculated_preview') {
    return {
      text: 'Calculated Preview',
      className: 'bg-amber-50 border-amber-200 text-amber-800',
    };
  }
  const status = slot.savedMatch?.status || 'scheduled';
  if (status === 'completed') {
    return {
      text: 'Saved · Completed',
      className: 'bg-emerald-50 border-emerald-300 text-emerald-800',
    };
  }
  if (status === 'live') {
    return {
      text: 'Saved · Live',
      className: 'bg-blue-50 border-blue-200 text-[#2563EB]',
    };
  }
  return {
    text: `Saved · ${status}`,
    className: 'bg-slate-100 border-slate-300 text-slate-700',
  };
}

export function TournamentBracketCard({
  preview,
  title = 'Tournament Bracket & Progression Preview',
  selectedSize = 'auto',
  onSelectSize,
}: TournamentBracketCardProps) {
  return (
    <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
      <div className="p-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-start gap-2">
          <GitBranch className="w-4 h-4 text-[#2563EB] mt-0.5 shrink-0" />
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="font-display text-base font-bold text-[#09142B]">{title}</h3>
              <span className="font-mono text-[10px] font-semibold uppercase px-2 py-0.5 rounded border bg-slate-50 border-slate-200 text-slate-600">
                Read-Only Preview · {preview.bracketSize}-Team Bracket
              </span>
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              Calculated from live saved matches & standings. Preview slots do not automatically modify Firestore fixtures.
            </p>
          </div>
        </div>

        {onSelectSize && (
          <div className="flex items-center gap-1.5 text-xs">
            <span className="text-slate-500 font-medium">Bracket Size:</span>
            <select
              aria-label="Bracket Size"
              value={selectedSize}
              onChange={(e) => {
                const v = e.target.value;
                onSelectSize(v === 'auto' ? 'auto' : (Number(v) as BracketSize));
              }}
              className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white font-mono font-medium"
            >
              <option value="auto">Auto ({preview.bracketSize})</option>
              {SUPPORTED_BRACKET_SIZES.map((sz) => (
                <option key={sz} value={sz}>
                  {sz} Teams
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      <div className="p-4 space-y-4">
        {/* Champion & Runner-Up Banner (only after a decisive completed Final) */}
        {preview.champion && (
          <div className="p-4 bg-amber-50 border border-amber-300 rounded-xl flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-lg bg-[#EAB308] text-[#09142B] flex items-center justify-center shrink-0">
                <Crown className="w-5 h-5" />
              </div>
              <div>
                <div className="font-mono text-[11px] font-bold uppercase text-amber-900">
                  Tournament Champion
                </div>
                <div className="font-display text-base font-bold text-[#09142B]">
                  {preview.champion.teamName}
                </div>
                {preview.champion.finalScoreSummary && (
                  <div className="text-xs text-amber-900 font-medium break-words">
                    Final: {preview.champion.finalScoreSummary}
                  </div>
                )}
              </div>
            </div>
            {preview.champion.runnerUpName && (
              <div className="text-xs text-amber-950 font-medium bg-white/80 border border-amber-200 rounded-lg px-3 py-1.5">
                Runner-Up: <span className="font-bold">{preview.champion.runnerUpName}</span>
              </div>
            )}
          </div>
        )}

        {/* Group Stage -> Knockout Pathway Notice */}
        {preview.hasGroupStage && (
          <div className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-600 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <Info className="w-3.5 h-3.5 text-[#2563EB] shrink-0" />
              <span>
                Progression: <strong className="text-[#09142B]">Group Stage</strong> ({preview.groupMatches.length}{' '}
                {preview.groupMatches.length === 1 ? 'match' : 'matches'}) →{' '}
                {preview.rounds.map((r) => r.label).join(' → ')}
              </span>
            </div>
            <span className="font-mono text-[11px] text-slate-500">
              {preview.totalDistinctTeams} active {preview.totalDistinctTeams === 1 ? 'team' : 'teams'}
              {preview.byeCount > 0 ? ` · ${preview.byeCount} bye slot(s)` : ''}
            </span>
          </div>
        )}

        {/* Knockout Tie / No-Result / Unparsed Warnings */}
        {preview.warnings.length > 0 && (
          <div className="p-3 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-900 space-y-1">
            <div className="font-semibold flex items-center gap-1.5">
              <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
              <span>Knockout Resolution Needed:</span>
            </div>
            <ul className="list-disc pl-5 space-y-0.5 text-[11px]">
              {preview.warnings.map((w) => (
                <li key={w} className="break-words">
                  {w}
                </li>
              ))}
            </ul>
          </div>
        )}

        {/* Bracket Columns */}
        <div className="overflow-x-auto pb-2">
          <div className="flex gap-4 min-w-max items-stretch">
            {preview.rounds.map((col) => (
              <div key={col.stage} className="w-64 shrink-0 space-y-2.5">
                <div className="px-3 py-1.5 bg-[#09142B] text-white rounded-lg flex items-center justify-between text-xs">
                  <span className="font-display font-bold">{col.label}</span>
                  <span className="font-mono text-[10px] text-slate-300">
                    {col.matches.length} {col.matches.length === 1 ? 'match' : 'matches'}
                  </span>
                </div>

                <div className="space-y-2.5">
                  {col.matches.map((slot) => {
                    const badge = getSlotStatusLabel(slot);
                    const isPreviewOnly = slot.sourceType !== 'saved_match';
                    const winnerIsA =
                      Boolean(slot.advancingTeamKey) &&
                      Boolean(slot.teamAKey) &&
                      slot.advancingTeamKey === slot.teamAKey;
                    const winnerIsB =
                      Boolean(slot.advancingTeamKey) &&
                      Boolean(slot.teamBKey) &&
                      slot.advancingTeamKey === slot.teamBKey;

                    return (
                      <div
                        key={slot.slotId}
                        className={`p-3 rounded-lg text-xs space-y-2 ${
                          isPreviewOnly
                            ? 'border border-dashed border-slate-300 bg-slate-50/70'
                            : 'border border-slate-200 bg-white'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1.5">
                          <span className="font-mono text-[10px] font-semibold text-slate-500">
                            {col.label} #{slot.slotIndex + 1}
                            {slot.savedMatch ? ` · Match #${slot.savedMatch.matchNumber}` : ''}
                          </span>
                          <span
                            className={`font-mono text-[10px] font-bold px-1.5 py-0.5 rounded border ${badge.className}`}
                          >
                            {badge.text}
                          </span>
                        </div>

                        <div className="space-y-1">
                          <div
                            className={`px-2 py-1.5 rounded border flex items-center justify-between gap-1.5 ${
                              winnerIsA
                                ? 'bg-emerald-50 border-emerald-300 font-bold text-[#09142B]'
                                : slot.teamAIsBye
                                  ? 'bg-slate-100 border-slate-200 text-slate-400 italic'
                                  : 'bg-white border-slate-200 text-[#09142B]'
                            }`}
                          >
                            <span className="truncate">
                              {slot.teamASeed ? (
                                <span className="font-mono text-[10px] text-slate-400 mr-1">#{slot.teamASeed}</span>
                              ) : null}
                              {slot.teamAName}
                            </span>
                            {winnerIsA && <Trophy className="w-3 h-3 text-[#EAB308] shrink-0" />}
                          </div>

                          <div
                            className={`px-2 py-1.5 rounded border flex items-center justify-between gap-1.5 ${
                              winnerIsB
                                ? 'bg-emerald-50 border-emerald-300 font-bold text-[#09142B]'
                                : slot.teamBIsBye
                                  ? 'bg-slate-100 border-slate-200 text-slate-400 italic'
                                  : 'bg-white border-slate-200 text-[#09142B]'
                            }`}
                          >
                            <span className="truncate">
                              {slot.teamBSeed ? (
                                <span className="font-mono text-[10px] text-slate-400 mr-1">#{slot.teamBSeed}</span>
                              ) : null}
                              {slot.teamBName}
                            </span>
                            {winnerIsB && <Trophy className="w-3 h-3 text-[#EAB308] shrink-0" />}
                          </div>
                        </div>

                        {slot.savedMatch?.scoreSummary && (
                          <div className="text-[11px] font-semibold text-emerald-700 break-words">
                            Score: {slot.savedMatch.scoreSummary}
                          </div>
                        )}

                        {slot.advancingTeamName && (
                          <div className="text-[11px] text-slate-600 flex items-center gap-1 break-words">
                            <ArrowRight className="w-3 h-3 text-[#2563EB] shrink-0" />
                            <span>
                              Advances: <strong className="text-[#09142B]">{slot.advancingTeamName}</strong>
                              {slot.tieBreakerMethod === 'super_over'
                                ? ' (Super Over)'
                                : slot.tieBreakerMethod === 'penalties'
                                  ? ' (Penalties)'
                                  : slot.tieBreakerMethod === 'bye'
                                    ? ' (Bye)'
                                    : ''}
                            </span>
                          </div>
                        )}

                        {slot.unresolvedWarning && (
                          <div className="text-[11px] text-amber-800 font-medium break-words">
                            {slot.unresolvedWarning}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Winner Advancement Suggestions */}
        {preview.advancementSuggestions.length > 0 && (
          <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-lg space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-bold text-[#09142B]">
                Winner Advancement Suggestions ({preview.advancementSuggestions.length})
              </div>
              <span className="text-[11px] font-mono text-slate-500">
                Advisory only — schedule or update next-round fixture manually to save
              </span>
            </div>
            <div className="space-y-1.5">
              {preview.advancementSuggestions.map((sug) => (
                <div
                  key={sug.id}
                  className="bg-white border border-slate-200 rounded-lg px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs"
                >
                  <div className="min-w-0 flex-1">
                    <span className="font-bold text-[#09142B]">{sug.teamName}</span>{' '}
                    <span className="text-slate-500">
                      ({sug.fromLabel} → {sug.toLabel})
                    </span>
                    <div className="text-[11px] text-slate-500 break-words">{sug.reason}</div>
                  </div>
                  <span
                    className={`font-mono text-[10px] font-bold px-2 py-0.5 rounded border ${
                      sug.alreadySavedInNextRound
                        ? 'bg-emerald-50 border-emerald-300 text-emerald-800'
                        : 'bg-amber-50 border-amber-200 text-amber-800'
                    }`}
                  >
                    {sug.alreadySavedInNextRound ? 'Saved in Next Round' : 'Preview Suggestion'}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
