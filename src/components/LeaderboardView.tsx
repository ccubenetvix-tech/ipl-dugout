import { Award, Clock } from 'lucide-react';
import type { LeaderboardRow } from '../types/ipl.ts';

interface LeaderboardViewProps {
  preSeasonMessage: string;
  standings: LeaderboardRow[];
}

export function LeaderboardView({ preSeasonMessage, standings }: LeaderboardViewProps) {
  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold text-[#F8FAFC] sm:text-3xl">
          Room Leaderboard
        </h1>
        <p className="mt-1 text-sm text-[#A3B3C9]">
          Standings and prediction completion across your private room.
        </p>
      </div>

      <div className="flex items-center gap-3 rounded-xl border border-[#23314F] bg-[#111D32] p-5">
        <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-[#192A43] text-[#FFC928] shrink-0">
          <Clock className="w-5 h-5" />
        </div>
        <div>
          <div className="font-display text-base font-semibold text-[#F8FAFC]">
            {preSeasonMessage}
          </div>
          <p className="mt-0.5 text-xs text-[#A3B3C9]">
            Automatic tournament scoring activates in Version 2 once IPL 2027 matches commence.
          </p>
        </div>
      </div>

      <div className="rounded-xl border border-[#23314F] bg-[#111D32] overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-[#23314F] bg-[#192A43]/60 text-xs font-medium text-[#A3B3C9]">
                <th className="py-3 px-4">Rank</th>
                <th className="py-3 px-4">Member</th>
                <th className="py-3 px-4 text-right">Points</th>
                <th className="py-3 px-4 text-right">Prediction Results</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#23314F]/60">
              {standings.map((row) => (
                <tr key={row.memberId}>
                  <td className="py-3.5 px-4 font-mono text-sm font-bold text-[#FFC928] tabular-nums">
                    #{row.rank}
                  </td>
                  <td className="py-3.5 px-4">
                    <div className="flex items-center gap-3">
                      <div className="flex h-8 w-8 items-center justify-center rounded-full bg-[#192A43] font-mono text-xs font-bold text-[#20D9FF] shrink-0">
                        {row.initials}
                      </div>
                      <div>
                        <div className="font-semibold text-[#F8FAFC]">{row.displayName}</div>
                        <div className="text-xs text-[#A3B3C9]">
                          {row.role === 'host' ? 'Room Host' : 'Member'}
                        </div>
                      </div>
                    </div>
                  </td>
                  <td className="py-3.5 px-4 text-right font-mono text-sm text-[#A3B3C9] tabular-nums">
                    {row.points !== null ? row.points : '—'}
                  </td>
                  <td className="py-3.5 px-4 text-right">
                    <span className="inline-flex items-center gap-1.5 font-mono text-xs text-[#20D9FF] tabular-nums">
                      <Award className="w-3.5 h-3.5 text-[#168BFF]" />
                      {row.predictionsCount} / {row.totalCategories} picked
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
