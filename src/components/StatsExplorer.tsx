import { ArrowUpDown, Award, Flame, ShieldCheck, Trophy, Zap } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { apiRequest } from '../lib/api.ts';
import { statValue } from '../types/ipl.ts';

interface StatRow {
  playerId: number;
  slug: string;
  name: string;
  country: string;
  isOverseas: boolean;
  role: string;
  season: number;
  teamCode: string;
  franchisesLabel?: string;
  matches: number | null;
  innings: number | null;
  runs: number | null;
  highestScore: string | null;
  battingAvg: string | null;
  strikeRate: string | null;
  hundreds: number | null;
  fifties: number | null;
  fours: number | null;
  sixes: number | null;
  overs: string | null;
  wickets: number | null;
  economy: string | null;
  bowlingAvg: string | null;
  bowlingStrikeRate: string | null;
  bestBowling: string | null;
  fourWickets: number | null;
  fiveWickets: number | null;
  sourceUrl: string;
  verifiedAt: string;
}

interface DataSourceRow {
  id: number;
  name: string;
  category: string;
  url: string;
  licenseNote: string;
  verifiedAt: string;
}

interface MatchRow {
  id: number;
  season: number;
  matchDate: string;
  venue: string;
  team1Code: string;
  team2Code: string;
  winnerCode: string | null;
  margin: string | null;
  sourceUrl: string;
  verifiedAt: string;
}

interface StatsExplorerProps {
  onSelectPlayer: (slug: string) => void;
  mode?: 'stats' | 'seasons';
  embedded?: boolean;
}

const SEASONS = Array.from({ length: 2027 - 2008 + 1 }, (_, i) => 2027 - i);

type SortField =
  | 'runs'
  | 'strikeRate'
  | 'battingAvg'
  | 'sixes'
  | 'fours'
  | 'wickets'
  | 'economy'
  | 'bowlingAvg';

function shortChartName(fullName: string): string {
  const parts = fullName.trim().split(/\s+/);
  if (parts.length === 1) return parts[0];
  if (parts[0].length <= 2) return `${parts[0]} ${parts.slice(1).join(' ')}`;
  return `${parts[0][0]}. ${parts[parts.length - 1]}`;
}

export function StatsExplorer({
  onSelectPlayer,
  mode = 'stats',
  embedded = false,
}: StatsExplorerProps) {
  const isSeasonsMode = mode === 'seasons';
  const [selectedSeason, setSelectedSeason] = useState<string>('all');
  const [allTimeMode, setAllTimeMode] = useState<'career' | 'single_season'>(
    isSeasonsMode ? 'single_season' : 'career',
  );
  const [activeBoard, setActiveBoard] = useState<'batting' | 'bowling'>('batting');
  const [sortBy, setSortBy] = useState<SortField>('runs');
  const [careerRecords, setCareerRecords] = useState<StatRow[]>([]);
  const [seasonRecords, setSeasonRecords] = useState<StatRow[]>([]);
  const [matchRows, setMatchRows] = useState<MatchRow[]>([]);
  const [sources, setSources] = useState<DataSourceRow[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (isSeasonsMode) {
      setAllTimeMode('single_season');
    } else {
      setAllTimeMode('career');
    }
    setSelectedSeason('all');
  }, [isSeasonsMode]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    apiRequest<{
      careerRecords?: StatRow[];
      records: StatRow[];
      matches?: MatchRow[];
      sources: DataSourceRow[];
    }>(`/api/ipl/stats?season=${encodeURIComponent(selectedSeason)}`)
      .then((res) => {
        if (active) {
          setCareerRecords(res.careerRecords ?? []);
          setSeasonRecords(res.records ?? []);
          setMatchRows(res.matches ?? []);
          setSources(res.sources ?? []);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [selectedSeason]);

  const isCareerView = selectedSeason === 'all' && allTimeMode === 'career';
  const records = isCareerView ? careerRecords : seasonRecords;

  const orangeCapLeaders = useMemo(
    () =>
      [...records]
        .filter((r) => (r.runs ?? 0) > 0)
        .sort((a, b) => (b.runs ?? 0) - (a.runs ?? 0))
        .slice(0, 8),
    [records],
  );

  const purpleCapLeaders = useMemo(
    () =>
      [...records]
        .filter((r) => (r.wickets ?? 0) > 0)
        .sort((a, b) => (b.wickets ?? 0) - (a.wickets ?? 0))
        .slice(0, 8),
    [records],
  );

  const mostSixesLeader = useMemo(
    () =>
      [...records]
        .filter((r) => (r.sixes ?? 0) > 0)
        .sort((a, b) => (b.sixes ?? 0) - (a.sixes ?? 0))[0],
    [records],
  );

  const mostFoursLeader = useMemo(
    () =>
      [...records]
        .filter((r) => (r.fours ?? 0) > 0)
        .sort((a, b) => (b.fours ?? 0) - (a.fours ?? 0))[0],
    [records],
  );

  const sortedTable = useMemo(() => {
    const filtered =
      activeBoard === 'batting'
        ? records.filter((r) => r.runs !== null || r.sixes !== null)
        : records.filter((r) => r.wickets !== null && r.wickets > 0);

    return [...filtered].sort((a, b) => {
      if (sortBy === 'economy' || sortBy === 'bowlingAvg') {
        const av = a[sortBy] !== null ? Number(a[sortBy]) : 999;
        const bv = b[sortBy] !== null ? Number(b[sortBy]) : 999;
        if (av !== bv) return av - bv;
        return (b.wickets ?? 0) - (a.wickets ?? 0);
      }
      const av = a[sortBy] !== null ? Number(a[sortBy]) : -1;
      const bv = b[sortBy] !== null ? Number(b[sortBy]) : -1;
      if (bv !== av) return bv - av;
      return activeBoard === 'batting'
        ? (b.runs ?? 0) - (a.runs ?? 0)
        : (b.wickets ?? 0) - (a.wickets ?? 0);
    });
  }, [records, activeBoard, sortBy]);

  const runChartData = useMemo(
    () =>
      orangeCapLeaders.slice(0, 6).map((r) => ({
        label: isCareerView
          ? shortChartName(r.name)
          : `${shortChartName(r.name)} '${String(r.season).slice(-2)}`,
        fullName: r.name,
        meta: isCareerView ? r.teamCode : `${r.teamCode} · IPL ${r.season}`,
        runs: r.runs ?? 0,
      })),
    [orangeCapLeaders, isCareerView],
  );

  const wicketChartData = useMemo(
    () =>
      purpleCapLeaders.slice(0, 6).map((r) => ({
        label: isCareerView
          ? shortChartName(r.name)
          : `${shortChartName(r.name)} '${String(r.season).slice(-2)}`,
        fullName: r.name,
        meta: isCareerView ? r.teamCode : `${r.teamCode} · IPL ${r.season}`,
        wickets: r.wickets ?? 0,
      })),
    [purpleCapLeaders, isCareerView],
  );

  const finalsSection = matchRows.length > 0 && (
    <section className="rounded-xl border border-[#23314F] bg-[#111D32] p-5">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Trophy className="w-4 h-4 text-[#FFC928]" />
          <h2 className="font-display text-base font-semibold text-[#F8FAFC]">
            Verified IPL Finals &amp; Marquee Results (2008 – 2026)
          </h2>
        </div>
        <span className="text-xs text-[#A3B3C9] tabular-nums">
          {matchRows.length} {matchRows.length === 1 ? 'match' : 'matches'}
        </span>
      </div>
      <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
        {matchRows.map((m) => (
          <div
            key={m.id}
            className="rounded-lg border border-[#23314F] bg-[#080F1D] p-3.5 text-xs"
          >
            <div className="flex items-center justify-between font-mono text-[#A3B3C9]">
              <span>IPL {m.season} · {m.matchDate}</span>
              <span className="font-semibold text-[#20D9FF]">
                {m.team1Code} vs {m.team2Code}
              </span>
            </div>
            <div className="mt-1.5 text-sm font-semibold text-[#22C55E]">
              {m.margin || 'Result recorded'}
            </div>
            <div className="mt-1 text-[#A3B3C9]">{m.venue}</div>
          </div>
        ))}
      </div>
    </section>
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        {!embedded ? (
          <div>
            <h1 className="font-display text-2xl font-bold text-[#F8FAFC] sm:text-3xl">
              {isSeasonsMode ? 'IPL Historical Seasons (2008 – 2027)' : 'IPL Player Statistics (2008 – 2027)'}
            </h1>
            <p className="mt-1 text-sm text-[#A3B3C9]">
              {isSeasonsMode
                ? 'Season-by-season IPL finals, Orange & Purple Cap winners, and single-season records.'
                : 'Cricbuzz-verified all-time career leaders, season Orange & Purple Caps, boundary records, and IPL Finals.'}
            </p>
          </div>
        ) : (
          <div className="text-sm text-[#A3B3C9]">
            {isSeasonsMode
              ? 'Season-by-season finals, Orange & Purple Caps, and single-season records.'
              : 'All-time career leaders, batting & bowling records, and boundary charts.'}
          </div>
        )}

        <div className="flex flex-wrap items-center gap-3">
          {selectedSeason === 'all' && (
            <div className="inline-flex rounded-lg border border-[#23314F] bg-[#111D32] p-1">
              <button
                type="button"
                onClick={() => setAllTimeMode('career')}
                className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                  allTimeMode === 'career'
                    ? 'bg-[#168BFF] text-[#F8FAFC]'
                    : 'text-[#A3B3C9] hover:text-[#F8FAFC]'
                }`}
              >
                All-Time Career (2008–2026)
              </button>
              <button
                type="button"
                onClick={() => setAllTimeMode('single_season')}
                className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                  allTimeMode === 'single_season'
                    ? 'bg-[#168BFF] text-[#F8FAFC]'
                    : 'text-[#A3B3C9] hover:text-[#F8FAFC]'
                }`}
              >
                Best Single Seasons
              </button>
            </div>
          )}

          <div className="flex items-center gap-2">
            <label htmlFor="stats-season-select" className="text-xs font-medium text-[#A3B3C9]">
              Season
            </label>
            <select
              id="stats-season-select"
              value={selectedSeason}
              onChange={(e) => setSelectedSeason(e.target.value)}
              className="rounded-lg border border-[#23314F] bg-[#111D32] px-3.5 py-2 font-mono text-sm text-[#F8FAFC] focus:border-[#20D9FF] focus:outline-none"
            >
              <option value="all">All Seasons (2008–2027)</option>
              {SEASONS.map((yr) => (
                <option key={yr} value={String(yr)}>
                  IPL {yr}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {/* Show IPL Finals first when browsing Historical Seasons */}
      {isSeasonsMode && finalsSection}

      {/* Cap & Boundary Highlight Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <button
          type="button"
          disabled={!orangeCapLeaders[0]}
          onClick={() => orangeCapLeaders[0] && onSelectPlayer(orangeCapLeaders[0].slug)}
          className="rounded-xl border border-[#23314F] bg-[#111D32] p-5 text-left transition-colors hover:border-[#FFC928]/60 disabled:cursor-default cursor-pointer"
        >
          <div className="flex items-center justify-between text-xs text-[#FFC928]">
            <span>{isCareerView ? 'All-Time Most Runs' : 'Orange Cap Leader'}</span>
            <Award className="w-4 h-4" />
          </div>
          <div className="mt-2 font-display text-lg font-bold text-[#F8FAFC]">
            {orangeCapLeaders[0] ? orangeCapLeaders[0].name : 'Season Pending'}
          </div>
          <div className="mt-1 font-mono text-2xl font-bold text-[#FFC928] tabular-nums">
            {orangeCapLeaders[0]?.runs != null
              ? `${orangeCapLeaders[0].runs.toLocaleString()} runs`
              : '—'}
          </div>
          <div className="mt-1 text-xs text-[#A3B3C9]">
            {orangeCapLeaders[0]
              ? isCareerView
                ? `${orangeCapLeaders[0].franchisesLabel ?? orangeCapLeaders[0].teamCode} · ${orangeCapLeaders[0].matches ?? '-'} matches`
                : `${orangeCapLeaders[0].teamCode} · IPL ${orangeCapLeaders[0].season}`
              : 'Awaiting match results'}
          </div>
        </button>

        <button
          type="button"
          disabled={!purpleCapLeaders[0]}
          onClick={() => purpleCapLeaders[0] && onSelectPlayer(purpleCapLeaders[0].slug)}
          className="rounded-xl border border-[#23314F] bg-[#111D32] p-5 text-left transition-colors hover:border-[#20D9FF]/60 disabled:cursor-default cursor-pointer"
        >
          <div className="flex items-center justify-between text-xs text-[#7547FF]">
            <span>{isCareerView ? 'All-Time Most Wickets' : 'Purple Cap Leader'}</span>
            <Flame className="w-4 h-4" />
          </div>
          <div className="mt-2 font-display text-lg font-bold text-[#F8FAFC]">
            {purpleCapLeaders[0] ? purpleCapLeaders[0].name : 'Season Pending'}
          </div>
          <div className="mt-1 font-mono text-2xl font-bold text-[#20D9FF] tabular-nums">
            {purpleCapLeaders[0]?.wickets != null
              ? `${purpleCapLeaders[0].wickets.toLocaleString()} wkts`
              : '—'}
          </div>
          <div className="mt-1 text-xs text-[#A3B3C9]">
            {purpleCapLeaders[0]
              ? isCareerView
                ? `${purpleCapLeaders[0].franchisesLabel ?? purpleCapLeaders[0].teamCode} · ${purpleCapLeaders[0].matches ?? '-'} matches`
                : `${purpleCapLeaders[0].teamCode} · IPL ${purpleCapLeaders[0].season}`
              : 'Awaiting match results'}
          </div>
        </button>

        <button
          type="button"
          disabled={!mostSixesLeader}
          onClick={() => mostSixesLeader && onSelectPlayer(mostSixesLeader.slug)}
          className="rounded-xl border border-[#23314F] bg-[#111D32] p-5 text-left transition-colors hover:border-[#20D9FF]/60 disabled:cursor-default cursor-pointer"
        >
          <div className="flex items-center justify-between text-xs text-[#20D9FF]">
            <span>{isCareerView ? 'All-Time Most Sixes' : 'Most Sixes'}</span>
            <Zap className="w-4 h-4" />
          </div>
          <div className="mt-2 font-display text-lg font-bold text-[#F8FAFC]">
            {mostSixesLeader ? mostSixesLeader.name : 'Season Pending'}
          </div>
          <div className="mt-1 font-mono text-2xl font-bold text-[#F8FAFC] tabular-nums">
            {mostSixesLeader?.sixes != null
              ? `${mostSixesLeader.sixes.toLocaleString()} sixes`
              : '—'}
          </div>
          <div className="mt-1 text-xs text-[#A3B3C9]">
            {mostSixesLeader
              ? isCareerView
                ? `${mostSixesLeader.franchisesLabel ?? mostSixesLeader.teamCode} · ${mostSixesLeader.matches ?? '-'} matches`
                : `${mostSixesLeader.teamCode} · IPL ${mostSixesLeader.season}`
              : 'Awaiting match results'}
          </div>
        </button>

        <button
          type="button"
          disabled={!mostFoursLeader}
          onClick={() => mostFoursLeader && onSelectPlayer(mostFoursLeader.slug)}
          className="rounded-xl border border-[#23314F] bg-[#111D32] p-5 text-left transition-colors hover:border-[#168BFF]/60 disabled:cursor-default cursor-pointer"
        >
          <div className="flex items-center justify-between text-xs text-[#168BFF]">
            <span>{isCareerView ? 'All-Time Most Fours' : 'Most Fours'}</span>
            <Zap className="w-4 h-4" />
          </div>
          <div className="mt-2 font-display text-lg font-bold text-[#F8FAFC]">
            {mostFoursLeader ? mostFoursLeader.name : 'Season Pending'}
          </div>
          <div className="mt-1 font-mono text-2xl font-bold text-[#F8FAFC] tabular-nums">
            {mostFoursLeader?.fours != null
              ? `${mostFoursLeader.fours.toLocaleString()} fours`
              : '—'}
          </div>
          <div className="mt-1 text-xs text-[#A3B3C9]">
            {mostFoursLeader
              ? isCareerView
                ? `${mostFoursLeader.franchisesLabel ?? mostFoursLeader.teamCode} · ${mostFoursLeader.matches ?? '-'} matches`
                : `${mostFoursLeader.teamCode} · IPL ${mostFoursLeader.season}`
              : 'Awaiting match results'}
          </div>
        </button>
      </div>

      {/* Charts Row */}
      {!loading && (runChartData.length > 0 || wicketChartData.length > 0) && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <div className="rounded-xl border border-[#23314F] bg-[#111D32] p-5">
            <h2 className="font-display text-base font-semibold text-[#F8FAFC]">
              {isCareerView ? 'Top Career Run Scorers (2008–2026)' : 'Top Run Scorers'}
            </h2>
            <div className="mt-4 h-64">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={runChartData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#23314F" />
                  <XAxis dataKey="label" stroke="#A3B3C9" fontSize={11} />
                  <YAxis stroke="#A3B3C9" fontSize={11} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#080F1D',
                      borderColor: '#23314F',
                      borderRadius: '8px',
                      color: '#F8FAFC',
                    }}
                    formatter={(val) => [`${Number(val).toLocaleString()} runs`, 'Runs']}
                    labelFormatter={(_label, payload) => {
                      const item = payload?.[0]?.payload as { fullName?: string; meta?: string } | undefined;
                      return item ? `${item.fullName} (${item.meta})` : '';
                    }}
                  />
                  <Bar dataKey="runs" fill="#FFC928" radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="rounded-xl border border-[#23314F] bg-[#111D32] p-5">
            <h2 className="font-display text-base font-semibold text-[#F8FAFC]">
              {isCareerView ? 'Top Career Wicket Takers (2008–2026)' : 'Top Wicket Takers'}
            </h2>
            <div className="mt-4 h-64">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={wicketChartData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#23314F" />
                  <XAxis dataKey="label" stroke="#A3B3C9" fontSize={11} />
                  <YAxis stroke="#A3B3C9" fontSize={11} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#080F1D',
                      borderColor: '#23314F',
                      borderRadius: '8px',
                      color: '#F8FAFC',
                    }}
                    formatter={(val) => [`${Number(val).toLocaleString()} wickets`, 'Wickets']}
                    labelFormatter={(_label, payload) => {
                      const item = payload?.[0]?.payload as { fullName?: string; meta?: string } | undefined;
                      return item ? `${item.fullName} (${item.meta})` : '';
                    }}
                  />
                  <Bar dataKey="wickets" fill="#20D9FF" radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>
      )}

      {/* Sortable Leaderboard Table */}
      <section className="rounded-xl border border-[#23314F] bg-[#111D32] p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex rounded-lg border border-[#23314F] bg-[#080F1D] p-1">
            <button
              type="button"
              onClick={() => {
                setActiveBoard('batting');
                setSortBy('runs');
              }}
              className={`rounded-md px-3.5 py-1.5 text-xs font-semibold cursor-pointer ${
                activeBoard === 'batting'
                  ? 'bg-[#FFC928] text-[#080F1D]'
                  : 'text-[#A3B3C9] hover:text-[#F8FAFC]'
              }`}
            >
              Batting Records
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveBoard('bowling');
                setSortBy('wickets');
              }}
              className={`rounded-md px-3.5 py-1.5 text-xs font-semibold cursor-pointer ${
                activeBoard === 'bowling'
                  ? 'bg-[#20D9FF] text-[#080F1D]'
                  : 'text-[#A3B3C9] hover:text-[#F8FAFC]'
              }`}
            >
              Bowling Records
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs text-[#A3B3C9]">
            <ArrowUpDown className="w-3.5 h-3.5" />
            <span>Sort by:</span>
            {activeBoard === 'batting' ? (
              <>
                {(
                  [
                    ['runs', 'Runs'],
                    ['strikeRate', 'SR'],
                    ['battingAvg', 'Avg'],
                    ['sixes', 'Sixes'],
                    ['fours', 'Fours'],
                  ] as const
                ).map(([k, label]) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => setSortBy(k)}
                    className={`rounded px-2 py-1 cursor-pointer ${
                      sortBy === k ? 'bg-[#192A43] text-[#F8FAFC]' : 'hover:text-[#F8FAFC]'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </>
            ) : (
              <>
                {(
                  [
                    ['wickets', 'Wickets'],
                    ['economy', 'Econ'],
                    ['bowlingAvg', 'Avg'],
                  ] as const
                ).map(([k, label]) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => setSortBy(k)}
                    className={`rounded px-2 py-1 cursor-pointer ${
                      sortBy === k ? 'bg-[#192A43] text-[#F8FAFC]' : 'hover:text-[#F8FAFC]'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </>
            )}
          </div>
        </div>

        {loading ? (
          <div className="mt-4 h-48 animate-pulse rounded-lg bg-[#080F1D]" />
        ) : sortedTable.length === 0 ? (
          <div className="mt-6 rounded-lg border border-[#23314F] bg-[#080F1D] p-6 text-center text-sm text-[#A3B3C9]">
            {selectedSeason === '2027'
              ? 'IPL 2027 has not started yet. Live statistics will populate once matches begin.'
              : `No season records are currently archived for IPL ${selectedSeason}.`}
          </div>
        ) : (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-[#23314F] text-xs font-medium text-[#A3B3C9]">
                  <th className="py-2.5 pr-3">#</th>
                  <th className="py-2.5 pr-3">Player</th>
                  <th className="py-2.5 px-3">{isCareerView ? 'Franchises' : 'Season'}</th>
                  {!isCareerView && <th className="py-2.5 px-3">Team</th>}
                  <th className="py-2.5 px-3 text-right">Mat</th>
                  {activeBoard === 'batting' ? (
                    <>
                      <th className="py-2.5 px-3 text-right">Runs</th>
                      <th className="py-2.5 px-3 text-right">HS</th>
                      <th className="py-2.5 px-3 text-right">Avg</th>
                      <th className="py-2.5 px-3 text-right">SR</th>
                      <th className="py-2.5 px-3 text-right">100/50</th>
                      <th className="py-2.5 px-3 text-right">4s</th>
                      <th className="py-2.5 pl-3 text-right">6s</th>
                    </>
                  ) : (
                    <>
                      <th className="py-2.5 px-3 text-right">Overs</th>
                      <th className="py-2.5 px-3 text-right">Wkts</th>
                      <th className="py-2.5 px-3 text-right">Econ</th>
                      <th className="py-2.5 px-3 text-right">Avg</th>
                      <th className="py-2.5 pl-3 text-right">Best</th>
                    </>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#23314F]/60 font-mono text-xs tabular-nums">
                {sortedTable.map((r, idx) => (
                  <tr
                    key={`${r.playerId}-${isCareerView ? 'career' : r.season}-${r.teamCode}`}
                    onClick={() => onSelectPlayer(r.slug)}
                    className="hover:bg-[#192A43]/60 cursor-pointer"
                  >
                    <td className="py-2.5 pr-3 text-[#A3B3C9]">{idx + 1}</td>
                    <td className="py-2.5 pr-3 font-sans font-semibold text-[#F8FAFC] hover:text-[#20D9FF]">
                      {r.name}
                    </td>
                    {isCareerView ? (
                      <td className="py-2.5 px-3 text-[#20D9FF]">
                        {r.franchisesLabel ?? r.teamCode}
                      </td>
                    ) : (
                      <>
                        <td className="py-2.5 px-3 text-[#20D9FF]">{r.season}</td>
                        <td className="py-2.5 px-3 text-[#F8FAFC]">{r.teamCode}</td>
                      </>
                    )}
                    <td className="py-2.5 px-3 text-right text-[#A3B3C9]">{statValue(r.matches)}</td>
                    {activeBoard === 'batting' ? (
                      <>
                        <td className="py-2.5 px-3 text-right font-semibold text-[#FFC928]">
                          {r.runs !== null ? r.runs.toLocaleString() : '—'}
                        </td>
                        <td className="py-2.5 px-3 text-right text-[#A3B3C9]">
                          {statValue(r.highestScore)}
                        </td>
                        <td className="py-2.5 px-3 text-right text-[#A3B3C9]">
                          {statValue(r.battingAvg)}
                        </td>
                        <td className="py-2.5 px-3 text-right text-[#A3B3C9]">
                          {statValue(r.strikeRate)}
                        </td>
                        <td className="py-2.5 px-3 text-right text-[#A3B3C9]">
                          {r.hundreds !== null || r.fifties !== null
                            ? `${r.hundreds ?? 0}/${r.fifties ?? 0}`
                            : '—'}
                        </td>
                        <td className="py-2.5 px-3 text-right text-[#F8FAFC]">
                          {r.fours !== null ? r.fours.toLocaleString() : '—'}
                        </td>
                        <td className="py-2.5 pl-3 text-right text-[#F8FAFC]">
                          {r.sixes !== null ? r.sixes.toLocaleString() : '—'}
                        </td>
                      </>
                    ) : (
                      <>
                        <td className="py-2.5 px-3 text-right text-[#A3B3C9]">
                          {statValue(r.overs)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-semibold text-[#20D9FF]">
                          {r.wickets !== null ? r.wickets.toLocaleString() : '—'}
                        </td>
                        <td className="py-2.5 px-3 text-right text-[#A3B3C9]">
                          {statValue(r.economy)}
                        </td>
                        <td className="py-2.5 px-3 text-right text-[#A3B3C9]">
                          {statValue(r.bowlingAvg)}
                        </td>
                        <td className="py-2.5 pl-3 text-right text-[#F8FAFC]">
                          {statValue(r.bestBowling)}
                        </td>
                      </>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Verified IPL Finals & Marquee Matches */}
      {!isSeasonsMode && finalsSection}

      {/* Verified Data Sources */}
      {sources.length > 0 && (
        <section className="rounded-xl border border-[#23314F] bg-[#111D32] p-5">
          <div className="flex items-center gap-2 text-sm font-semibold text-[#F8FAFC]">
            <ShieldCheck className="w-4 h-4 text-[#22C55E]" />
            Centralized Data Sources &amp; Verification
          </div>
          <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-4">
            {sources.map((src) => (
              <a
                key={src.id}
                href={src.url}
                target="_blank"
                rel="noopener noreferrer"
                className="rounded-lg border border-[#23314F] bg-[#080F1D] p-3 text-xs hover:border-[#20D9FF]"
              >
                <div className="font-semibold text-[#F8FAFC]">{src.name}</div>
                <div className="mt-1 text-[#A3B3C9]">{src.category}</div>
                <div className="mt-1 text-[#22C55E]">Verified {src.verifiedAt}</div>
              </a>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
