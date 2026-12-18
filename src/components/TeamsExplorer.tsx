import { ArrowLeft, ExternalLink, MapPin, ShieldCheck, Trophy, Users } from 'lucide-react';
import { useEffect, useState } from 'react';
import { apiRequest } from '../lib/api.ts';
import { statValue, type IplCoach, type IplPlayerSummary, type IplTeam } from '../types/ipl.ts';
import { PlayerAvatar } from './PlayerAvatar.tsx';
import { TeamCrest } from './TeamCrest.tsx';

interface TeamsExplorerProps {
  selectedTeamCode?: string | null;
  embedded?: boolean;
  onSelectTeam: (code: string | null) => void;
  onSelectPlayer: (slug: string) => void;
}

export function TeamsExplorer({
  selectedTeamCode,
  embedded = false,
  onSelectTeam,
  onSelectPlayer,
}: TeamsExplorerProps) {
  const [teams, setTeams] = useState<IplTeam[]>([]);
  const [loadingTeams, setLoadingTeams] = useState(true);
  const [detail, setDetail] = useState<{
    team: IplTeam;
    staff: IplCoach[];
    squad: IplPlayerSummary[];
  } | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoadingTeams(true);
    apiRequest<{ teams: IplTeam[] }>('/api/ipl/teams')
      .then((res) => {
        if (active) setTeams(res.teams);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : 'Failed to load teams.');
      })
      .finally(() => {
        if (active) setLoadingTeams(false);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!selectedTeamCode) {
      setDetail(null);
      return;
    }
    let active = true;
    setLoadingDetail(true);
    setError(null);
    apiRequest<{ team: IplTeam; staff: IplCoach[]; squad: IplPlayerSummary[] }>(
      `/api/ipl/teams/${selectedTeamCode}`,
    )
      .then((res) => {
        if (active) setDetail(res);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : 'Failed to load squad.');
      })
      .finally(() => {
        if (active) setLoadingDetail(false);
      });
    return () => {
      active = false;
    };
  }, [selectedTeamCode]);

  if (selectedTeamCode) {
    if (loadingDetail) {
      return (
        <div className="space-y-4">
          <div className="h-10 w-44 animate-pulse rounded-lg bg-[#111D32]" />
          <div className="h-44 animate-pulse rounded-xl bg-[#111D32]" />
          <div className="h-80 animate-pulse rounded-xl bg-[#111D32]" />
        </div>
      );
    }

    if (!detail) {
      return (
        <div className="rounded-xl border border-[#23314F] bg-[#111D32] p-6">
          <p className="text-sm text-[#EF4444]">{error || 'Franchise not found.'}</p>
          <button
            type="button"
            onClick={() => onSelectTeam(null)}
            className="mt-4 inline-flex items-center gap-2 text-sm font-medium text-[#20D9FF] hover:underline cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            Back to all 10 teams
          </button>
        </div>
      );
    }

    const { team, staff, squad } = detail;

    return (
      <div className="space-y-6">
        <button
          type="button"
          onClick={() => onSelectTeam(null)}
          className="inline-flex items-center gap-2 text-sm font-medium text-[#A3B3C9] hover:text-[#F8FAFC] cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          All IPL Franchises
        </button>

        {/* Franchise Header Card */}
        <section className="rounded-xl border border-[#23314F] bg-[#111D32] p-6">
          <div className="flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-4">
              <TeamCrest
                code={team.code}
                primaryColor={team.primaryColor}
                secondaryColor={team.secondaryColor}
                size="lg"
              />
              <div>
                <div className="flex flex-wrap items-center gap-2 text-xs text-[#A3B3C9]">
                  <span className="font-mono font-semibold text-[#20D9FF]">{team.code}</span>
                  <span aria-hidden="true">·</span>
                  <span>Founded {team.foundedYear}</span>
                  <span aria-hidden="true">·</span>
                  <span>
                    {team.titlesCount} {team.titlesCount === 1 ? 'Title' : 'Titles'}
                    {team.titleYears ? ` (${team.titleYears})` : ''}
                  </span>
                </div>
                <h1 className="mt-1 font-display text-2xl font-bold text-[#F8FAFC] sm:text-3xl">
                  {team.name}
                </h1>
                <p className="mt-1 flex items-center gap-1.5 text-sm text-[#A3B3C9]">
                  <MapPin className="w-4 h-4 text-[#168BFF] shrink-0" />
                  {team.homeGround}
                </p>
              </div>
            </div>

            <div className="text-xs text-[#A3B3C9] space-y-1 sm:text-right">
              <div className="inline-flex items-center gap-1.5 text-[#22C55E]">
                <ShieldCheck className="w-4 h-4" />
                Verified {team.verifiedAt}
              </div>
              <div>
                <a
                  href={team.sourceUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-[#20D9FF] hover:underline"
                >
                  Official Source <ExternalLink className="w-3 h-3" />
                </a>
              </div>
            </div>
          </div>

          <div className="mt-6 grid grid-cols-1 gap-4 border-t border-[#23314F] pt-5 sm:grid-cols-3">
            <div>
              <div className="text-xs text-[#A3B3C9]">Captain</div>
              <div className="mt-1 text-base font-semibold text-[#F8FAFC]">
                {statValue(team.captain, 'To be announced')}
              </div>
            </div>
            <div>
              <div className="text-xs text-[#A3B3C9]">Vice-Captain</div>
              <div className="mt-1 text-base font-semibold text-[#F8FAFC]">
                {statValue(team.viceCaptain, 'To be announced')}
              </div>
            </div>
            <div>
              <div className="text-xs text-[#A3B3C9]">Head Coach</div>
              <div className="mt-1 text-base font-semibold text-[#F8FAFC]">
                {statValue(team.headCoach, 'To be announced')}
              </div>
            </div>
          </div>
        </section>

        {/* Coaching & Support Staff */}
        <section className="rounded-xl border border-[#23314F] bg-[#111D32] p-6">
          <h2 className="font-display text-lg font-semibold text-[#F8FAFC]">
            Coaching & Support Staff
          </h2>
          <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {staff.map((member) => (
              <div
                key={member.id}
                className="rounded-lg border border-[#23314F] bg-[#080F1D] p-3.5"
              >
                <div className="text-xs text-[#20D9FF]">{member.role}</div>
                <div className="mt-1 text-sm font-semibold text-[#F8FAFC]">{member.name}</div>
                <div className="mt-0.5 text-xs text-[#A3B3C9]">
                  {statValue(member.nationality)}
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* Complete 2027 Squad */}
        <section className="rounded-xl border border-[#23314F] bg-[#111D32] p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-lg font-semibold text-[#F8FAFC]">
                Active 2027 Squad ({squad.length} Players)
              </h2>
              <p className="mt-0.5 text-xs text-[#A3B3C9]">
                Active franchise roster only. Retired and historical legends live in the Players directory. Click any player for career stats.
              </p>
            </div>
          </div>

          {/* Desktop Table */}
          <div className="mt-4 hidden md:block overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-[#23314F] text-xs font-medium text-[#A3B3C9]">
                  <th className="py-2.5 pr-4">Player</th>
                  <th className="py-2.5 px-3">Role</th>
                  <th className="py-2.5 px-3">Classification</th>
                  <th className="py-2.5 px-3">Batting / Bowling</th>
                  <th className="py-2.5 pl-3 text-right">Auction / Contract</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#23314F]/60">
                {squad.map((p) => (
                  <tr
                    key={p.id}
                    onClick={() => onSelectPlayer(p.slug)}
                    className="hover:bg-[#192A43]/60 transition-colors cursor-pointer"
                  >
                    <td className="py-3 pr-4">
                      <div className="flex items-center gap-2.5 font-semibold text-[#F8FAFC] hover:text-[#20D9FF]">
                        <PlayerAvatar name={p.name} imageUrl={p.imageUrl} size="sm" />
                        <span>
                          {p.name}
                          {p.isCaptain && (
                            <span className="ml-2 font-mono text-xs text-[#FFC928]">(C)</span>
                          )}
                          {p.isViceCaptain && (
                            <span className="ml-2 font-mono text-xs text-[#20D9FF]">(VC)</span>
                          )}
                        </span>
                      </div>
                    </td>
                    <td className="py-3 px-3 text-[#A3B3C9]">{p.role}</td>
                    <td className="py-3 px-3 text-[#A3B3C9]">
                      {p.isOverseas ? `Overseas · ${p.country}` : 'Indian'}
                    </td>
                    <td className="py-3 px-3 text-xs text-[#A3B3C9]">
                      {statValue(p.battingStyle)}
                      {p.bowlingStyle ? ` / ${p.bowlingStyle}` : ''}
                    </td>
                    <td className="py-3 pl-3 text-right font-mono text-xs tabular-nums text-[#F8FAFC]">
                      {statValue(p.auctionPrice, 'Undisclosed')}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Mobile Cards */}
          <div className="mt-4 space-y-2.5 md:hidden">
            {squad.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => onSelectPlayer(p.slug)}
                className="w-full rounded-lg border border-[#23314F] bg-[#080F1D] p-3.5 text-left hover:border-[#168BFF] cursor-pointer"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-[#F8FAFC]">
                    {p.name}
                    {p.isCaptain ? ' (C)' : p.isViceCaptain ? ' (VC)' : ''}
                  </span>
                  <span className="font-mono text-xs tabular-nums text-[#FFC928]">
                    {statValue(p.auctionPrice, 'Undisclosed')}
                  </span>
                </div>
                <div className="mt-1 text-xs text-[#A3B3C9]">
                  {p.role} · {p.isOverseas ? `Overseas (${p.country})` : 'Indian'}
                </div>
              </button>
            ))}
          </div>
        </section>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {!embedded && (
        <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h1 className="font-display text-2xl font-bold text-[#F8FAFC] sm:text-3xl">
              IPL 2027 Franchises
            </h1>
            <p className="mt-1 text-sm text-[#A3B3C9]">
              Centralized, verified database across all 10 IPL teams. Select a franchise to inspect leadership, staff, and squads.
            </p>
          </div>
        </div>
      )}

      {error && (
        <div className="rounded-lg border border-[#EF4444]/40 bg-[#EF4444]/10 px-4 py-3 text-sm text-[#EF4444]">
          {error}
        </div>
      )}

      {loadingTeams ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 6 }).map((_, idx) => (
            <div key={idx} className="h-44 animate-pulse rounded-xl bg-[#111D32]" />
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {teams.map((team) => (
            <button
              key={team.code}
              type="button"
              onClick={() => onSelectTeam(team.code)}
              className="group rounded-xl border border-[#23314F] bg-[#111D32] p-5 text-left transition-colors hover:border-[#20D9FF] cursor-pointer"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3.5">
                  <TeamCrest
                    code={team.code}
                    primaryColor={team.primaryColor}
                    secondaryColor={team.secondaryColor}
                  />
                  <div>
                    <div className="font-mono text-xs font-semibold text-[#20D9FF]">
                      {team.code}
                    </div>
                    <h2 className="font-display text-base font-bold text-[#F8FAFC] group-hover:text-[#20D9FF] transition-colors">
                      {team.name}
                    </h2>
                  </div>
                </div>
                {team.titlesCount > 0 && (
                  <span className="inline-flex items-center gap-1 text-xs font-medium text-[#FFC928] tabular-nums">
                    <Trophy className="w-3.5 h-3.5" />
                    {team.titlesCount}
                  </span>
                )}
              </div>

              <div className="mt-4 grid grid-cols-2 gap-3 border-t border-[#23314F] pt-3.5 text-xs">
                <div>
                  <div className="text-[#A3B3C9]">Captain</div>
                  <div className="mt-0.5 font-medium text-[#F8FAFC] truncate">
                    {statValue(team.captain, 'TBA')}
                  </div>
                </div>
                <div>
                  <div className="text-[#A3B3C9]">Head Coach</div>
                  <div className="mt-0.5 font-medium text-[#F8FAFC] truncate">
                    {statValue(team.headCoach, 'TBA')}
                  </div>
                </div>
              </div>

              <div className="mt-3 flex items-center justify-between text-xs text-[#A3B3C9]">
                <span className="inline-flex items-center gap-1.5 tabular-nums">
                  <Users className="w-3.5 h-3.5 text-[#168BFF]" />
                  {team.squadCount ?? 0} squad players
                </span>
                <span className="text-[#20D9FF] font-medium">View squad →</span>
              </div>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
