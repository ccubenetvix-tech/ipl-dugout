import { ArrowUpDown, Award, Flame, ShieldCheck, Zap } from 'lucide-react';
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
}

const SEASONS = Array.from({ length: 2027 - 2008 + 1 }, (_, i) => 2027 - i);

export function StatsExplorer({ onSelectPlayer }: StatsExplorerProps) {
  const [selectedSeason, setSelectedSeason] = useState<string>('all');
  const [activeBoard, setActiveBoard] = useState<'batting' | 'bowling'>('batting');
  const [sortBy, setSortBy] = useState<'runs' | 'sixes' | 'fours' | 'wickets' | 'economy'>('runs');
  const [records, setRecords] = useState<StatRow[]>([]);
  const [matchRows, setMatchRows] = useState<MatchRow[]>([]);
  const [sources, setSources] = useState<DataSourceRow[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    setLoading(true);
    apiRequest<{ records: StatRow[]; matches?: MatchRow[]; sources: DataSourceRow[] }>(
      `/api/ipl/stats?season=${encodeURIComponent(selectedSeason)}`,
    )
      .then((res) => {
        if (active) {
          setRecords(res.records);
          setMatchRows(res.matches ?? []);
          setSources(res.sources);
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

  const orangeCapLeaders = useMemo(
    () =>
      [...records]
        .filter((r) => (r.runs ?? 0) > 0)
        .sort((a, b) => (b.runs ?? 0) - (a.runs ?? 0))
        .slice(0, 6),
    [records],
  );

  const purpleCapLeaders = useMemo(
    () =>
      [...records]
        .filter((r) => (r.wickets ?? 0) > 0)
        .sort((a, b) => (b.wickets ?? 0) - (a.wickets ?? 0))
        .slice(0, 6),
    [records],
  );

  const mostSixesLeader = useMemo(
    () => [...records].filter((r) => (r.sixes ?? 0) > 0).sort((a, b) => (b.sixes ?? 0) - (a.sixes ?? 0))[0],
    [records],
  );

  const mostFoursLeader = useMemo(
    () => [...records].filter((r) => (r.fours ?? 0) > 0).sort((a, b) => (b.fours ?? 0) - (a.fours ?? 0))[0],
    [records],
  );

  const sortedTable = useMemo(() => {
    const filtered =
      activeBoard === 'batting'
        ? records.filter((r) => r.runs !== null)
        : records.filter((r) => r.wickets !== null);

    return [...filtered].sort((a, b) => {
      if (sortBy === 'economy') {
        return Number(a.economy ?? 99) - Number(b.economy ?? 99);
      }
      return Number(b[sortBy] ?? 0) - Number(a[sortBy] ?? 0);
    });
  }, [records, activeBoard, sortBy]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold text-[#F8FAFC] sm:text-3xl">
            IPL Player Statistics (2008 – 2027)
          </h1>
          <p className="mt-1 text-sm text-[#A3B3C9]">
            Explore Orange Cap, Purple Cap, boundary leaders, and verified historical records.
          </p>
        </div>

        <div className="flex items-center gap-3">
          <label htmlFor="stats-season-select" className="text-xs font-medium text-[#A3B3C9]">
            Season
          </label>
          <select
            id="stats-season-select"
            value={selectedSeason}
            onChange={(e) => setSelectedSeason(e.target.value)}
            className="rounded-lg border border-[#23314F] bg-[#111D32] px-3.5 py-2 font-mono text-sm text-[#F8FAFC] focus:border-[#20D9FF] focus:outline-none"
          >
            <option value="all">All Recorded Seasons (2008–2027)</option>
            {SEASONS.map((yr) => (
              <option key={yr} value={String(yr)}>
                IPL {yr}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Cap & Boundary Highlight Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-[#23314F] bg-[#111D32] p-5">
          <div className="flex items-center justify-between text-xs text-[#FFC928]">
            <span>Orange Cap Leader</span>
            <Award className="w-4 h-4" />
          </div>
          <div className="mt-2 font-display text-lg font-bold text-[#F8FAFC]">
            {orangeCapLeaders[0] ? orangeCapLeaders[0].name : 'Not available'}
          </div>
          <div className="mt-1 font-mono text-2xl font-bold text-[#FFC928] tabular-nums">
            {orangeCapLeaders[0] ? `${orangeCapLeaders[0].runs} runs` : 'Not available'}
          </div>
          <div className="mt-1 text-xs text-[#A3B3C9]">
            {orangeCapLeaders[0]
              ? `${orangeCapLeaders[0].teamCode} · Season ${orangeCapLeaders[0].season}`
              : 'Season not played / unrecorded'}
          </div>
        </div>

        <div className="rounded-xl border border-[#23314F] bg-[#111D32] p-5">
          <div className="flex items-center justify-between text-xs text-[#7547FF]">
            <span>Purple Cap Leader</span>
            <Flame className="w-4 h-4" />
          </div>
          <div className="mt-2 font-display text-lg font-bold text-[#F8FAFC]">
            {purpleCapLeaders[0] ? purpleCapLeaders[0].name : 'Not available'}
          </div>
          <div className="mt-1 font-mono text-2xl font-bold text-[#20D9FF] tabular-nums">
            {purpleCapLeaders[0] ? `${purpleCapLeaders[0].wickets} wkts` : 'Not available'}
          </div>
          <div className="mt-1 text-xs text-[#A3B3C9]">
            {purpleCapLeaders[0]
              ? `${purpleCapLeaders[0].teamCode} · Season ${purpleCapLeaders[0].season}`
              : 'Season not played / unrecorded'}
          </div>
        </div>

        <div className="rounded-xl border border-[#23314F] bg-[#111D32] p-5">
          <div className="flex items-center justify-between text-xs text-[#20D9FF]">
            <span>Most Sixes</span>
            <Zap className="w-4 h-4" />
          </div>
          <div className="mt-2 font-display text-lg font-bold text-[#F8FAFC]">
            {mostSixesLeader ? mostSixesLeader.name : 'Not available'}
          </div>
          <div className="mt-1 font-mono text-2xl font-bold text-[#F8FAFC] tabular-nums">
            {mostSixesLeader ? `${mostSixesLeader.sixes} sixes` : 'Not available'}
          </div>
          <div className="mt-1 text-xs text-[#A3B3C9]">
            {mostSixesLeader
              ? `${mostSixesLeader.teamCode} · Season ${mostSixesLeader.season}`
              : 'Awaiting verified season data'}
          </div>
        </div>

        <div className="rounded-xl border border-[#23314F] bg-[#111D32] p-5">
          <div className="flex items-center justify-between text-xs text-[#168BFF]">
            <span>Most Fours</span>
            <Zap className="w-4 h-4" />
          </div>
          <div className="mt-2 font-display text-lg font-bold text-[#F8FAFC]">
            {mostFoursLeader ? mostFoursLeader.name : 'Not available'}
          </div>
          <div className="mt-1 font-mono text-2xl font-bold text-[#F8FAFC] tabular-nums">
            {mostFoursLeader ? `${mostFoursLeader.fours} fours` : 'Not available'}
          </div>
          <div className="mt-1 text-xs text-[#A3B3C9]">
            {mostFoursLeader
              ? `${mostFoursLeader.teamCode} · Season ${mostFoursLeader.season}`
              : 'Awaiting verified season data'}
          </div>
        </div>
      </div>

      {/* Charts Row */}
      {!loading && (orangeCapLeaders.length > 0 || purpleCapLeaders.length > 0) && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <div className="rounded-xl border border-[#23314F] bg-[#111D32] p-5">
            <h2 className="font-display text-base font-semibold text-[#F8FAFC]">
              Top Run Scorers
            </h2>
            <div className="mt-4 h-64">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={orangeCapLeaders.map((r) => ({
                    label: `${r.name.split(' ').slice(-1)[0]} '${String(r.season).slice(-2)}`,
                    runs: r.runs ?? 0,
                  }))}
                >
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
                  />
                  <Bar dataKey="runs" fill="#FFC928" radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="rounded-xl border border-[#23314F] bg-[#111D32] p-5">
            <h2 className="font-display text-base font-semibold text-[#F8FAFC]">
              Top Wicket Takers
            </h2>
            <div className="mt-4 h-64">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={purpleCapLeaders.map((r) => ({
                    label: `${r.name.split(' ').slice(-1)[0]} '${String(r.season).slice(-2)}`,
                    wickets: r.wickets ?? 0,
                  }))}
                >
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

          <div className="flex items-center gap-2 text-xs text-[#A3B3C9]">
            <ArrowUpDown className="w-3.5 h-3.5" />
            <span>Sort by:</span>
            {activeBoard === 'batting' ? (
              <>
                {(['runs', 'sixes', 'fours'] as const).map((k) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => setSortBy(k)}
                    className={`rounded px-2 py-1 capitalize cursor-pointer ${
                      sortBy === k ? 'bg-[#192A43] text-[#F8FAFC]' : 'hover:text-[#F8FAFC]'
                    }`}
                  >
                    {k}
                  </button>
                ))}
              </>
            ) : (
              <>
                {(['wickets', 'economy'] as const).map((k) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => setSortBy(k)}
                    className={`rounded px-2 py-1 capitalize cursor-pointer ${
                      sortBy === k ? 'bg-[#192A43] text-[#F8FAFC]' : 'hover:text-[#F8FAFC]'
                    }`}
                  >
                    {k}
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
            No verified match statistics recorded for IPL {selectedSeason} yet (Not available).
          </div>
        ) : (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-[#23314F] text-xs font-medium text-[#A3B3C9]">
                  <th className="py-2.5 pr-3">Player</th>
                  <th className="py-2.5 px-3">Season</th>
                  <th className="py-2.5 px-3">Team</th>
                  <th className="py-2.5 px-3 text-right">Mat</th>
                  {activeBoard === 'batting' ? (
                    <>
                      <th className="py-2.5 px-3 text-right">Runs</th>
                      <th className="py-2.5 px-3 text-right">HS</th>
                      <th className="py-2.5 px-3 text-right">Avg</th>
                      <th className="py-2.5 px-3 text-right">SR</th>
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
                {sortedTable.map((r) => (
                  <tr
                    key={`${r.playerId}-${r.season}-${r.teamCode}`}
                    onClick={() => onSelectPlayer(r.slug)}
                    className="hover:bg-[#192A43]/60 cursor-pointer"
                  >
                    <td className="py-2.5 pr-3 font-sans font-semibold text-[#F8FAFC] hover:text-[#20D9FF]">
                      {r.name}
                    </td>
                    <td className="py-2.5 px-3 text-[#20D9FF]">{r.season}</td>
                    <td className="py-2.5 px-3 text-[#F8FAFC]">{r.teamCode}</td>
                    <td className="py-2.5 px-3 text-right text-[#A3B3C9]">{statValue(r.matches)}</td>
                    {activeBoard === 'batting' ? (
                      <>
                        <td className="py-2.5 px-3 text-right font-semibold text-[#FFC928]">
                          {statValue(r.runs)}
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
                        <td className="py-2.5 px-3 text-right text-[#F8FAFC]">
                          {statValue(r.fours)}
                        </td>
                        <td className="py-2.5 pl-3 text-right text-[#F8FAFC]">
                          {statValue(r.sixes)}
                        </td>
                      </>
                    ) : (
                      <>
                        <td className="py-2.5 px-3 text-right text-[#A3B3C9]">
                          {statValue(r.overs)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-semibold text-[#20D9FF]">
                          {statValue(r.wickets)}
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
      {matchRows.length > 0 && (
        <section className="rounded-xl border border-[#23314F] bg-[#111D32] p-5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-display text-base font-semibold text-[#F8FAFC]">
              Verified IPL Finals &amp; Marquee Results
            </h2>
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
      )}

      {/* Verified Data Sources */}
      {sources.length > 0 && (
        <section className="rounded-xl border border-[#23314F] bg-[#111D32] p-5">
          <div className="flex items-center gap-2 text-sm font-semibold text-[#F8FAFC]">
            <ShieldCheck className="w-4 h-4 text-[#22C55E]" />
            Centralized Data Sources & Verification
          </div>
          <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-3">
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
