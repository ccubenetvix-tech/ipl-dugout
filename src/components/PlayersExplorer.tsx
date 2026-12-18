import { ArrowLeft, ExternalLink, Search, ShieldCheck } from 'lucide-react';
import { useEffect, useState } from 'react';
import { apiRequest } from '../lib/api.ts';
import {
  statValue,
  type IplPlayerSummary,
  type IplTeam,
  type PlayerCareerStat,
  type PlayerFranchiseHistory,
  type PlayerMatchStat,
  type PlayerSeasonStat,
} from '../types/ipl.ts';
import { PlayerAvatar } from './PlayerAvatar.tsx';
import { TeamCrest } from './TeamCrest.tsx';

interface PlayersExplorerProps {
  selectedPlayerSlug?: string | null;
  embedded?: boolean;
  onSelectPlayer: (slug: string | null) => void;
}

const TEAM_CODES = ['ALL', 'CSK', 'MI', 'RCB', 'KKR', 'DC', 'PBKS', 'RR', 'SRH', 'GT', 'LSG'];
const ROLES = ['all', 'Batter', 'Bowler', 'All-Rounder', 'Wicketkeeper'];

export function PlayersExplorer({
  selectedPlayerSlug,
  embedded = false,
  onSelectPlayer,
}: PlayersExplorerProps) {
  const [query, setQuery] = useState('');
  const [scope, setScope] = useState<'active' | 'retired'>(() => {
    if (typeof window !== 'undefined') {
      const sp = new URLSearchParams(window.location.search).get('scope');
      if (sp === 'retired' || sp === 'historical') return 'retired';
    }
    return 'active';
  });
  const [teamFilter, setTeamFilter] = useState('ALL');
  const [roleFilter, setRoleFilter] = useState('all');
  const [originFilter, setOriginFilter] = useState<'all' | 'indian' | 'overseas'>('all');
  const [players, setPlayers] = useState<IplPlayerSummary[]>([]);
  const [counts, setCounts] = useState<{ active: number; retired: number; total: number }>({
    active: 0,
    retired: 0,
    total: 0,
  });
  const [loading, setLoading] = useState(true);

  const [profile, setProfile] = useState<{
    player: IplPlayerSummary;
    isActive2027?: boolean;
    squad2027: { auctionPrice: string | null; isCaptain: boolean; isViceCaptain: boolean } | null;
    currentTeam: IplTeam | null;
    careerStats: PlayerCareerStat | null;
    seasonStats: PlayerSeasonStat[];
    recentMatches: PlayerMatchStat[];
    franchises: PlayerFranchiseHistory[];
  } | null>(null);
  const [loadingProfile, setLoadingProfile] = useState(false);

  useEffect(() => {
    let active = true;
    setLoading(true);
    const params = new URLSearchParams();
    params.set('scope', scope);
    if (query.trim()) params.set('q', query.trim());
    if (scope === 'active' && teamFilter !== 'ALL') params.set('team', teamFilter);
    if (roleFilter !== 'all') params.set('role', roleFilter);
    if (originFilter !== 'all') params.set('origin', originFilter);

    apiRequest<{
      players: IplPlayerSummary[];
      counts?: { active: number; retired: number; total: number };
    }>(`/api/ipl/players?${params.toString()}`)
      .then((res) => {
        if (active) {
          setPlayers(res.players);
          if (res.counts) setCounts(res.counts);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [scope, query, teamFilter, roleFilter, originFilter]);

  useEffect(() => {
    if (!selectedPlayerSlug) {
      setProfile(null);
      return;
    }
    let active = true;
    setLoadingProfile(true);
    apiRequest<{
      player: IplPlayerSummary;
      squad2027: { auctionPrice: string | null; isCaptain: boolean; isViceCaptain: boolean } | null;
      currentTeam: IplTeam | null;
      careerStats: PlayerCareerStat | null;
      seasonStats: PlayerSeasonStat[];
      recentMatches: PlayerMatchStat[];
      franchises: PlayerFranchiseHistory[];
    }>(`/api/ipl/players/${selectedPlayerSlug}`)
      .then((res) => {
        if (active) setProfile(res);
      })
      .catch(() => {
        if (active) setProfile(null);
      })
      .finally(() => {
        if (active) setLoadingProfile(false);
      });
    return () => {
      active = false;
    };
  }, [selectedPlayerSlug]);

  if (selectedPlayerSlug) {
    if (loadingProfile) {
      return (
        <div className="space-y-4">
          <div className="h-9 w-40 animate-pulse rounded-lg bg-[#111D32]" />
          <div className="h-44 animate-pulse rounded-xl bg-[#111D32]" />
          <div className="h-64 animate-pulse rounded-xl bg-[#111D32]" />
        </div>
      );
    }

    if (!profile) {
      return (
        <div className="rounded-xl border border-[#23314F] bg-[#111D32] p-6">
          <p className="text-sm text-[#EF4444]">Player profile not found.</p>
          <button
            type="button"
            onClick={() => onSelectPlayer(null)}
            className="mt-4 inline-flex items-center gap-2 text-sm text-[#20D9FF] hover:underline cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" /> Back to Players
          </button>
        </div>
      );
    }

    const { player, squad2027, currentTeam, careerStats, seasonStats, recentMatches, franchises } =
      profile;

    // Aggregate recorded season rows as fallback when a full Cricbuzz career entry is unavailable
    const summedSeasons = seasonStats.reduce(
      (acc, s) => {
        if (s.matches !== null) acc.matches = (acc.matches ?? 0) + s.matches;
        if (s.innings !== null) acc.innings = (acc.innings ?? 0) + s.innings;
        if (s.runs !== null) acc.runs = (acc.runs ?? 0) + s.runs;
        if (s.hundreds !== null) acc.hundreds = (acc.hundreds ?? 0) + s.hundreds;
        if (s.fifties !== null) acc.fifties = (acc.fifties ?? 0) + s.fifties;
        if (s.fours !== null) acc.fours = (acc.fours ?? 0) + s.fours;
        if (s.sixes !== null) acc.sixes = (acc.sixes ?? 0) + s.sixes;
        if (s.wickets !== null) acc.wickets = (acc.wickets ?? 0) + s.wickets;
        if (s.fourWickets !== null) acc.fourWickets = (acc.fourWickets ?? 0) + s.fourWickets;
        if (s.fiveWickets !== null) acc.fiveWickets = (acc.fiveWickets ?? 0) + s.fiveWickets;
        if (s.catches != null) acc.catches = (acc.catches ?? 0) + s.catches;
        if (s.stumpings != null) acc.stumpings = (acc.stumpings ?? 0) + s.stumpings;
        if (s.runOuts != null) acc.runOuts = (acc.runOuts ?? 0) + s.runOuts;
        return acc;
      },
      {
        matches: null as number | null,
        innings: null as number | null,
        runs: null as number | null,
        hundreds: null as number | null,
        fifties: null as number | null,
        fours: null as number | null,
        sixes: null as number | null,
        wickets: null as number | null,
        fourWickets: null as number | null,
        fiveWickets: null as number | null,
        catches: null as number | null,
        stumpings: null as number | null,
        runOuts: null as number | null,
      },
    );

    const highScore =
      careerStats?.highestScore ??
      (seasonStats
        .map((s) => s.highestScore)
        .filter((v): v is string => v !== null)
        .sort((a, b) => {
          const numDiff = parseInt(b, 10) - parseInt(a, 10);
          if (numDiff !== 0) return numDiff;
          return (b.endsWith('*') ? 1 : 0) - (a.endsWith('*') ? 1 : 0);
        })[0] ??
        null);

    const summaryMatches = careerStats?.matches ?? summedSeasons.matches;
    const summaryInnings = careerStats?.innings ?? summedSeasons.innings;
    const summaryRuns = careerStats?.runs ?? summedSeasons.runs;
    const summaryAvg =
      careerStats?.battingAvg ?? seasonStats.find((s) => s.battingAvg !== null)?.battingAvg ?? null;
    const summarySr =
      careerStats?.strikeRate ?? seasonStats.find((s) => s.strikeRate !== null)?.strikeRate ?? null;
    const summaryHundreds = careerStats?.hundreds ?? summedSeasons.hundreds;
    const summaryFifties = careerStats?.fifties ?? summedSeasons.fifties;
    const summaryFours = careerStats ? careerStats.fours : summedSeasons.fours;
    const summarySixes = careerStats ? careerStats.sixes : summedSeasons.sixes;
    const boundaryDisplay =
      summaryFours !== null || summarySixes !== null
        ? `${summaryFours !== null ? summaryFours.toLocaleString() : '—'} / ${summarySixes !== null ? summarySixes.toLocaleString() : '—'}`
        : null;

    const summaryWickets = careerStats?.wickets ?? summedSeasons.wickets;
    const bestBowl =
      careerStats?.bestBowling ?? seasonStats.find((s) => s.bestBowling !== null)?.bestBowling ?? null;
    const summaryEcon =
      careerStats?.economy ?? seasonStats.find((s) => s.economy !== null)?.economy ?? null;
    const summaryFourW = careerStats ? careerStats.fourWickets : summedSeasons.fourWickets;
    const summaryFiveW = careerStats ? careerStats.fiveWickets : summedSeasons.fiveWickets;
    const haulDisplay =
      summaryFourW !== null || summaryFiveW !== null
        ? `${summaryFourW ?? 0} / ${summaryFiveW ?? 0}`
        : null;
    const fieldingCatches = careerStats?.catches ?? summedSeasons.catches;
    const fieldingStumpings = careerStats?.stumpings ?? summedSeasons.stumpings;
    const fieldingDisplay =
      fieldingCatches !== null || fieldingStumpings !== null
        ? `${fieldingCatches ?? 0} / ${fieldingStumpings ?? 0}`
        : null;

    return (
      <div className="space-y-6">
        <button
          type="button"
          onClick={() => onSelectPlayer(null)}
          className="inline-flex items-center gap-2 text-sm font-medium text-[#A3B3C9] hover:text-[#F8FAFC] cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          Back to Player Directory
        </button>

        {/* Player Hero Summary */}
        <section className="rounded-xl border border-[#23314F] bg-[#111D32] p-6">
          <div className="flex flex-col gap-5 sm:flex-row sm:items-start sm:justify-between">
            <div className="flex items-start gap-4">
              {player.imageUrl ? (
                <PlayerAvatar name={player.name} imageUrl={player.imageUrl} size="lg" />
              ) : currentTeam ? (
                <TeamCrest
                  code={currentTeam.code}
                  primaryColor={currentTeam.primaryColor}
                  secondaryColor={currentTeam.secondaryColor}
                  size="lg"
                />
              ) : (
                <PlayerAvatar name={player.name} size="lg" />
              )}
              <div>
                <div className="flex flex-wrap items-center gap-2 text-xs text-[#A3B3C9]">
                  <span>{player.role}</span>
                  <span aria-hidden="true">·</span>
                  <span>{player.isOverseas ? `Overseas (${player.country})` : 'Indian'}</span>
                  <span aria-hidden="true">·</span>
                  <span>{currentTeam ? currentTeam.name : 'Historical / Unassigned'}</span>
                </div>
                <h1 className="mt-1 font-display text-2xl font-bold text-[#F8FAFC] sm:text-3xl">
                  {player.name}
                </h1>
                {player.bio && <p className="mt-2 max-w-2xl text-sm text-[#A3B3C9]">{player.bio}</p>}
              </div>
            </div>

            <div className="space-y-1 text-xs text-[#A3B3C9] sm:text-right">
              <div className="inline-flex items-center gap-1.5 text-[#22C55E]">
                <ShieldCheck className="w-4 h-4" />
                Verified {player.verifiedAt}
              </div>
              <div>
                <a
                  href={player.sourceUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-[#20D9FF] hover:underline"
                >
                  Official Profile Source <ExternalLink className="w-3 h-3" />
                </a>
              </div>
            </div>
          </div>

          <div className="mt-6 grid grid-cols-2 gap-4 border-t border-[#23314F] pt-5 sm:grid-cols-4">
            <div>
              <div className="text-xs text-[#A3B3C9]">Batting Style</div>
              <div className="mt-1 text-sm font-semibold text-[#F8FAFC]">
                {statValue(player.battingStyle)}
              </div>
            </div>
            <div>
              <div className="text-xs text-[#A3B3C9]">Bowling Style</div>
              <div className="mt-1 text-sm font-semibold text-[#F8FAFC]">
                {statValue(player.bowlingStyle)}
              </div>
            </div>
            <div>
              <div className="text-xs text-[#A3B3C9]">2027 Contract / Price</div>
              <div className="mt-1 font-mono text-sm font-semibold text-[#FFC928] tabular-nums">
                {currentTeam ? statValue(squad2027?.auctionPrice, 'Undisclosed') : 'Retired / Historical'}
              </div>
            </div>
            <div>
              <div className="text-xs text-[#A3B3C9]">IPL Franchises</div>
              <div className="mt-1 text-sm font-semibold text-[#F8FAFC]">
                {franchises.length > 0
                  ? franchises.map((f) => f.teamCode).filter((v, i, a) => a.indexOf(v) === i).join(' · ')
                  : currentTeam?.code ?? '—'}
              </div>
            </div>
          </div>
        </section>

        {/* Career Batting & Bowling Overview */}
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <section className="rounded-xl border border-[#23314F] bg-[#111D32] p-6">
            <h2 className="font-display text-lg font-semibold text-[#F8FAFC]">
              {careerStats ? 'IPL Career Batting (2008–2026)' : 'Recorded Batting Summary'}
            </h2>
            <p className="mt-0.5 text-xs text-[#A3B3C9]">
              {careerStats
                ? 'Verified IPL career batting totals across seasons played.'
                : 'Aggregated from verified season logs where recorded.'}
            </p>
            <dl className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-3">
              {[
                ['Matches', summaryMatches !== null ? summaryMatches.toLocaleString() : null],
                ['Innings', summaryInnings !== null ? summaryInnings.toLocaleString() : null],
                ['Runs', summaryRuns !== null ? summaryRuns.toLocaleString() : null],
                ['Highest Score', highScore],
                [careerStats ? 'Career Avg' : 'Latest Avg', summaryAvg],
                [careerStats ? 'Career SR' : 'Latest SR', summarySr],
                ['100s', summaryHundreds],
                ['50s', summaryFifties],
                ['4s / 6s', boundaryDisplay],
              ].map(([label, value]) => (
                <div key={String(label)} className="rounded-lg border border-[#23314F] bg-[#080F1D] p-3">
                  <dt className="text-xs text-[#A3B3C9]">{label}</dt>
                  <dd className="mt-1 font-mono text-base font-semibold text-[#F8FAFC] tabular-nums">
                    {statValue(value)}
                  </dd>
                </div>
              ))}
            </dl>
          </section>

          <section className="rounded-xl border border-[#23314F] bg-[#111D32] p-6">
            <h2 className="font-display text-lg font-semibold text-[#F8FAFC]">
              {careerStats ? 'IPL Career Bowling (2008–2026)' : 'Recorded Bowling Summary'}
            </h2>
            <p className="mt-0.5 text-xs text-[#A3B3C9]">
              {careerStats
                ? 'Cricbuzz-verified IPL career bowling & fielding totals.'
                : 'Verified historical IPL bowling figures.'}
            </p>
            <dl className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-3">
              {[
                ['Matches', summaryMatches !== null ? summaryMatches.toLocaleString() : null],
                ['Wickets', summaryWickets !== null ? summaryWickets.toLocaleString() : null],
                ['Best Figures', bestBowl],
                [careerStats ? 'Career Econ' : 'Latest Economy', summaryEcon],
                ['4W / 5W Hauls', haulDisplay],
                ['Catches / Stumpings', fieldingDisplay],
              ].map(([label, value]) => (
                <div key={String(label)} className="rounded-lg border border-[#23314F] bg-[#080F1D] p-3">
                  <dt className="text-xs text-[#A3B3C9]">{label}</dt>
                  <dd className="mt-1 font-mono text-base font-semibold text-[#F8FAFC] tabular-nums">
                    {statValue(value)}
                  </dd>
                </div>
              ))}
            </dl>
          </section>
        </div>

        {/* Season-wise Performance (Batting, Bowling & Fielding) */}
        <section className="rounded-xl border border-[#23314F] bg-[#111D32] p-6">
          <h2 className="font-display text-lg font-semibold text-[#F8FAFC]">
            Season-Wise IPL Performance
          </h2>
          {seasonStats.length === 0 ? (
            <p className="mt-3 text-sm text-[#A3B3C9]">
              No season-by-season IPL breakdown has been recorded for this player yet.
            </p>
          ) : (
            <div className="mt-4 overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-[#23314F] text-xs font-medium text-[#A3B3C9]">
                    <th className="py-2 pr-3">Season</th>
                    <th className="py-2 px-3">Team</th>
                    <th className="py-2 px-3 text-right">Mat</th>
                    <th className="py-2 px-3 text-right">Runs</th>
                    <th className="py-2 px-3 text-right">HS</th>
                    <th className="py-2 px-3 text-right">Avg</th>
                    <th className="py-2 px-3 text-right">SR</th>
                    <th className="py-2 px-3 text-right">4s</th>
                    <th className="py-2 px-3 text-right">6s</th>
                    <th className="py-2 px-3 text-right">Wkts</th>
                    <th className="py-2 px-3 text-right">Econ</th>
                    <th className="py-2 px-3 text-right">Ct</th>
                    <th className="py-2 px-3 text-right">St</th>
                    <th className="py-2 pl-3 text-right">RO</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#23314F]/60 font-mono text-xs tabular-nums">
                  {seasonStats.map((s) => (
                    <tr key={s.id}>
                      <td className="py-2.5 pr-3 font-semibold text-[#20D9FF]">{s.season}</td>
                      <td className="py-2.5 px-3 text-[#F8FAFC]">{s.teamCode}</td>
                      <td className="py-2.5 px-3 text-right text-[#F8FAFC]">{statValue(s.matches)}</td>
                      <td className="py-2.5 px-3 text-right text-[#F8FAFC]">{statValue(s.runs)}</td>
                      <td className="py-2.5 px-3 text-right text-[#A3B3C9]">{statValue(s.highestScore)}</td>
                      <td className="py-2.5 px-3 text-right text-[#A3B3C9]">{statValue(s.battingAvg)}</td>
                      <td className="py-2.5 px-3 text-right text-[#A3B3C9]">{statValue(s.strikeRate)}</td>
                      <td className="py-2.5 px-3 text-right text-[#A3B3C9]">{statValue(s.fours)}</td>
                      <td className="py-2.5 px-3 text-right text-[#A3B3C9]">{statValue(s.sixes)}</td>
                      <td className="py-2.5 px-3 text-right text-[#F8FAFC]">{statValue(s.wickets)}</td>
                      <td className="py-2.5 px-3 text-right text-[#A3B3C9]">{statValue(s.economy)}</td>
                      <td className="py-2.5 px-3 text-right text-[#A3B3C9]">{statValue(s.catches)}</td>
                      <td className="py-2.5 px-3 text-right text-[#A3B3C9]">{statValue(s.stumpings)}</td>
                      <td className="py-2.5 pl-3 text-right text-[#A3B3C9]">{statValue(s.runOuts)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {/* Last Five IPL Match Performances */}
        <section className="rounded-xl border border-[#23314F] bg-[#111D32] p-6">
          <h2 className="font-display text-lg font-semibold text-[#F8FAFC]">
            Last Five IPL Match Performances
          </h2>
          {recentMatches.length === 0 ? (
            <p className="mt-3 text-sm text-[#A3B3C9]">
              No recent match scorecard entries are logged yet.
            </p>
          ) : (
            <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-5">
              {recentMatches.map((m) => (
                <div
                  key={m.id}
                  className="rounded-lg border border-[#23314F] bg-[#080F1D] p-3.5 text-xs"
                >
                  <div className="flex items-center justify-between text-[#A3B3C9]">
                    <span className="font-mono">{m.matchDate}</span>
                    <span className="font-mono font-semibold text-[#20D9FF]">vs {m.opponentCode}</span>
                  </div>
                  <div className="mt-2 font-mono text-sm font-bold text-[#F8FAFC] tabular-nums">
                    {m.runsScored !== null
                      ? `${m.runsScored} (${m.ballsFaced ?? 0}b)`
                      : m.wicketsTaken !== null
                      ? `${m.wicketsTaken}/${m.runsConceded ?? 0} (${m.oversBowled ?? '-'} ov)`
                      : 'Did not bat / bowl'}
                  </div>
                  <div className="mt-1 text-[#A3B3C9]">{m.venue}</div>
                  <div className="mt-1 text-[#22C55E]">{m.resultSummary}</div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {!embedded && (
        <div>
          <h1 className="font-display text-2xl font-bold text-[#F8FAFC] sm:text-3xl">
            IPL Player Directory
          </h1>
          <p className="mt-1 text-sm text-[#A3B3C9]">
            Search across centralized 2027 franchise squads and historical IPL legends.
          </p>
        </div>
      )}

      {/* Active Squads vs Historical & Retired Players Toggle */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-lg border border-[#23314F] bg-[#111D32] p-1">
          <button
            type="button"
            onClick={() => setScope('active')}
            className={`rounded-md px-3.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap tabular-nums ${
              scope === 'active'
                ? 'bg-[#168BFF] text-[#F8FAFC]'
                : 'text-[#A3B3C9] hover:text-[#F8FAFC]'
            }`}
          >
            Active 2027 Squads{counts.active > 0 ? ` (${counts.active})` : ''}
          </button>
          <button
            type="button"
            onClick={() => {
              setScope('retired');
              setTeamFilter('ALL');
            }}
            className={`rounded-md px-3.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap tabular-nums ${
              scope === 'retired'
                ? 'bg-[#FFC928] text-[#080F1D]'
                : 'text-[#A3B3C9] hover:text-[#F8FAFC]'
            }`}
          >
            Historical &amp; Retired{counts.retired > 0 ? ` (${counts.retired})` : ''}
          </button>
        </div>

        <p className="text-xs text-[#A3B3C9]">
          {scope === 'active'
            ? 'Showing players currently listed on an active IPL 2027 franchise squad.'
            : 'Retired legends, mentors, opted-out stars, and former IPL players.'}
        </p>
      </div>

      {/* Filters */}
      <div className="rounded-xl border border-[#23314F] bg-[#111D32] p-4 space-y-4">
        <div className={`grid grid-cols-1 gap-3 ${scope === 'active' ? 'md:grid-cols-4' : 'md:grid-cols-3'}`}>
          <div className="relative md:col-span-2">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#A3B3C9]" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={scope === 'active' ? 'Search active squad players...' : 'Search historical & retired players...'}
              aria-label="Search player by name"
              className="w-full rounded-lg border border-[#23314F] bg-[#080F1D] pl-9 pr-3.5 py-2 text-sm text-[#F8FAFC] placeholder:text-[#A3B3C9]/60 focus:border-[#20D9FF] focus:outline-none"
            />
          </div>

          {scope === 'active' && (
            <select
              value={teamFilter}
              onChange={(e) => setTeamFilter(e.target.value)}
              aria-label="Filter by team"
              className="rounded-lg border border-[#23314F] bg-[#080F1D] px-3 py-2 text-sm text-[#F8FAFC] focus:border-[#20D9FF] focus:outline-none"
            >
              {TEAM_CODES.map((code) => (
                <option key={code} value={code}>
                  {code === 'ALL' ? 'All Teams' : code}
                </option>
              ))}
            </select>
          )}

          <select
            value={roleFilter}
            onChange={(e) => setRoleFilter(e.target.value)}
            aria-label="Filter by role"
            className="rounded-lg border border-[#23314F] bg-[#080F1D] px-3 py-2 text-sm text-[#F8FAFC] focus:border-[#20D9FF] focus:outline-none"
          >
            {ROLES.map((role) => (
              <option key={role} value={role}>
                {role === 'all' ? 'All Roles' : role}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex rounded-lg border border-[#23314F] bg-[#080F1D] p-1">
            {(['all', 'indian', 'overseas'] as const).map((origin) => (
              <button
                key={origin}
                type="button"
                onClick={() => setOriginFilter(origin)}
                className={`rounded-md px-3 py-1.5 text-xs font-medium capitalize transition-colors cursor-pointer ${
                  originFilter === origin
                    ? 'bg-[#168BFF] text-[#F8FAFC]'
                    : 'text-[#A3B3C9] hover:text-[#F8FAFC]'
                }`}
              >
                {origin === 'all' ? 'All Origins' : origin}
              </button>
            ))}
          </div>
          <span className="text-xs text-[#A3B3C9] tabular-nums">
            Showing {players.length} {scope === 'active' ? 'active' : 'historical'} players
          </span>
        </div>
      </div>

      {/* Results: Desktop Table + Mobile Cards */}
      {loading ? (
        <div className="space-y-2.5">
          {Array.from({ length: 6 }).map((_, idx) => (
            <div key={idx} className="h-14 animate-pulse rounded-lg bg-[#111D32]" />
          ))}
        </div>
      ) : players.length === 0 ? (
        <div className="rounded-xl border border-[#23314F] bg-[#111D32] p-8 text-center">
          <p className="text-sm text-[#A3B3C9]">No players match the current search and filters.</p>
        </div>
      ) : (
        <>
          <div className="hidden md:block rounded-xl border border-[#23314F] bg-[#111D32] overflow-hidden">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-[#23314F] bg-[#192A43]/50 text-xs font-medium text-[#A3B3C9]">
                  <th className="py-3 px-4">Player</th>
                  <th className="py-3 px-3">{scope === 'active' ? '2027 Team' : 'Status'}</th>
                  <th className="py-3 px-3">Role</th>
                  <th className="py-3 px-3">Origin</th>
                  <th className="py-3 px-4 text-right">{scope === 'active' ? '2027 Price' : 'Archive Note'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#23314F]/60">
                {players.map((p) => (
                  <tr
                    key={p.id}
                    onClick={() => onSelectPlayer(p.slug)}
                    className="hover:bg-[#192A43]/60 transition-colors cursor-pointer"
                  >
                    <td className="py-3 px-4 font-semibold text-[#F8FAFC] hover:text-[#20D9FF]">
                      <div className="flex items-center gap-2.5">
                        <PlayerAvatar name={p.name} imageUrl={p.imageUrl} size="sm" />
                        <span>{p.name}</span>
                      </div>
                    </td>
                    <td className="py-3 px-3 font-mono text-xs text-[#20D9FF]">
                      {p.teamCode || 'Historical'}
                    </td>
                    <td className="py-3 px-3 text-[#A3B3C9]">{p.role}</td>
                    <td className="py-3 px-3 text-[#A3B3C9]">
                      {p.isOverseas ? `Overseas · ${p.country}` : 'Indian'}
                    </td>
                    <td className="py-3 px-4 text-right text-xs text-[#A3B3C9]">
                      {scope === 'active' ? (
                        <span className="font-mono tabular-nums text-[#F8FAFC]">
                          {statValue(p.auctionPrice, 'Undisclosed')}
                        </span>
                      ) : (
                        <span className="line-clamp-1 max-w-xs ml-auto">{p.bio || 'Former IPL player'}</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="grid grid-cols-1 gap-3 md:hidden">
            {players.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => onSelectPlayer(p.slug)}
                className="rounded-xl border border-[#23314F] bg-[#111D32] p-4 text-left hover:border-[#20D9FF] cursor-pointer"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <PlayerAvatar name={p.name} imageUrl={p.imageUrl} size="sm" />
                    <span className="font-semibold text-[#F8FAFC] truncate">{p.name}</span>
                  </div>
                  <span className="font-mono text-xs text-[#20D9FF] shrink-0">
                    {p.teamCode || 'Historical'}
                  </span>
                </div>
                <div className="mt-1 flex items-center justify-between text-xs text-[#A3B3C9]">
                  <span>
                    {p.role} · {p.isOverseas ? p.country : 'Indian'}
                  </span>
                  <span className="font-mono tabular-nums">
                    {scope === 'active' ? statValue(p.auctionPrice, 'Undisclosed') : 'Historical'}
                  </span>
                </div>
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
