import { AlertTriangle, Award, Trophy } from 'lucide-react';
import type { ParsedMatchOutcome, TournamentStandingsSummary } from '../utils/tournamentStandings';

interface TournamentStandingsCardProps {
  standings: TournamentStandingsSummary;
  title?: string;
  loading?: boolean;
}

export function MatchOutcomeBadge({ parsed }: { parsed?: ParsedMatchOutcome }) {
  if (!parsed || parsed.outcome === 'not_completed') return null;

  if (parsed.outcome === 'team_a_win' || parsed.outcome === 'team_b_win') {
    return (
      <div className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#09142B] bg-amber-50 border border-amber-200 rounded px-2 py-0.5 mt-1">
        <Trophy className="w-3 h-3 text-[#EAB308] shrink-0" />
        <span className="break-words">Winner: {parsed.winnerTeamName}</span>
      </div>
    );
  }

  if (parsed.outcome === 'tie') {
    return (
      <div className="inline-flex items-center gap-1 text-[11px] font-semibold text-blue-800 bg-blue-50 border border-blue-200 rounded px-2 py-0.5 mt-1">
        <span>Result: Match Tied / Draw</span>
      </div>
    );
  }

  if (parsed.outcome === 'no_result') {
    return (
      <div className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-700 bg-slate-100 border border-slate-300 rounded px-2 py-0.5 mt-1">
        <span>Result: No Result</span>
      </div>
    );
  }

  return (
    <div className="inline-flex items-start gap-1 text-[11px] font-medium text-amber-800 bg-amber-50 border border-amber-200 rounded px-2 py-1 mt-1">
      <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0 mt-0.5" />
      <span className="break-words">
        {parsed.warning || 'Completed match score missing or unparseable — points not awarded.'}
      </span>
    </div>
  );
}

export function TournamentStandingsCard({
  standings,
  title = 'Tournament Points Table',
  loading = false,
}: TournamentStandingsCardProps) {
  const { pointsConfig, rows, unparsedCompletedMatches, completedCount, countedCount } = standings;

  return (
    <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
      <div className="p-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Award className="w-4 h-4 text-[#EAB308]" />
          <div>
            <h3 className="font-display text-base font-bold text-[#09142B]">{title}</h3>
            <p className="text-xs text-slate-500">
              Auto-calculated from completed matches · Win: {pointsConfig.win} pts · Tie/Draw/NR: {pointsConfig.tie} pt · Loss: {pointsConfig.loss} pts
            </p>
          </div>
        </div>
        <span className="text-[11px] font-mono text-slate-500">
          {countedCount}/{completedCount} completed counted
        </span>
      </div>

      {unparsedCompletedMatches.length > 0 && (
        <div className="mx-4 mt-4 p-3 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-900 space-y-1">
          <div className="font-semibold flex items-center gap-1.5">
            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
            <span>
              {unparsedCompletedMatches.length} completed{' '}
              {unparsedCompletedMatches.length === 1 ? 'match needs' : 'matches need'} a valid score/result before points can be awarded:
            </span>
          </div>
          <ul className="list-disc pl-5 space-y-0.5 text-[11px]">
            {unparsedCompletedMatches.map(({ match, warning }) => (
              <li key={match.id} className="break-words">
                {warning}
              </li>
            ))}
          </ul>
        </div>
      )}

      {loading ? (
        <div className="p-6 text-xs text-slate-500">Loading tournament standings...</div>
      ) : rows.length === 0 ? (
        <div className="p-6 text-center text-xs text-slate-500">
          No teams or completed matches recorded for this tournament yet.
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-start">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-500">
              <tr>
                <th className="py-2.5 px-4 font-semibold text-start w-12">#</th>
                <th className="py-2.5 px-4 font-semibold text-start">Team</th>
                <th className="py-2.5 px-3 font-semibold text-end font-mono">P</th>
                <th className="py-2.5 px-3 font-semibold text-end font-mono">W</th>
                <th className="py-2.5 px-3 font-semibold text-end font-mono">L</th>
                <th className="py-2.5 px-3 font-semibold text-end font-mono">T/NR</th>
                <th className="py-2.5 px-4 font-semibold text-end font-mono">Pts</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map((row) => (
                <tr key={row.teamKey} className="hover:bg-slate-50">
                  <td className="py-2.5 px-4 font-mono font-semibold text-slate-500">{row.rank}</td>
                  <td className="py-2.5 px-4 font-bold text-[#09142B] break-words">{row.teamName}</td>
                  <td className="py-2.5 px-3 text-end font-mono text-slate-700">{row.played}</td>
                  <td className="py-2.5 px-3 text-end font-mono font-semibold text-emerald-700">{row.won}</td>
                  <td className="py-2.5 px-3 text-end font-mono text-slate-600">{row.lost}</td>
                  <td className="py-2.5 px-3 text-end font-mono text-slate-600">
                    {row.tied + row.noResult}
                  </td>
                  <td className="py-2.5 px-4 text-end font-mono font-bold text-[#09142B]">{row.points}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
