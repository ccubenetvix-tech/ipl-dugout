import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  Check,
  Database,
  Eye,
  Lock,
  LogOut,
  MessageSquare,
  Search,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { auth, authFetch, logOut, signInWithGoogle } from '../lib/firebase.ts';

interface AdminOverviewResponse {
  metrics: {
    totalVisitors: number;
    uniqueVisitors: number;
    dailyVisitors: number;
    weeklyVisitors: number;
    monthlyVisitors: number;
    totalRooms: number;
    activeRooms: number;
    expiredRooms: number;
    totalMembers: number;
    peakConcurrentUsers: number;
    currentConcurrentUsers: number;
    playingXisCreated: number;
    predictionsSubmitted: number;
  };
  charts: {
    utmBreakdown: { source: string; count: number }[];
    deviceBreakdown: { device: string; count: number }[];
    browserBreakdown: { browser: string; count: number }[];
    geoBreakdown: { region: string; count: number }[];
    featureUsage: { feature: string; count: number }[];
    popularTeams: { teamCode: string; xiCount: number }[];
    mostActiveRooms: {
      id: number;
      code: string;
      name: string;
      status: string;
      memberCount: number;
      activityCount: number;
    }[];
    dailyVisitorsTrend: { day: string; unique_visitors: number; total_events: number }[];
    roomCreationTrend: { day: string; rooms_created: number }[];
  };
}

interface AdminRoomRow {
  id: number;
  code: string;
  name: string;
  status: string;
  maxMembers: number;
  memberCount: number;
  xiCount: number;
  predictionCount: number;
  closedAt?: string | null;
  closedBy?: string | null;
  createdAt: string;
}

interface AdminCorrectionRow {
  id: number;
  entityType: string;
  entityKey: string;
  fieldName: string;
  oldValue: string | null;
  newValue: string;
  sourceUrl: string;
  status: string;
  submittedBy: string;
  reviewedBy: string | null;
  createdAt: string;
}

interface AdminFeedbackRow {
  id: number;
  roomCode: string | null;
  experienceRating: number;
  easeOfUseRating: number;
  likedFeature: string;
  improveSuggestion: string;
  wouldUseAgain: string;
  additionalNotes: string;
  status: string;
  createdAt: string;
}

const PIE_COLORS = ['#168BFF', '#20D9FF', '#FFC928', '#7547FF', '#22C55E'];

export function AdminDashboard({ onNavigateHome }: { onNavigateHome: () => void }) {
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authorizedEmail, setAuthorizedEmail] = useState<string | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);

  const [tab, setTab] = useState<'analytics' | 'rooms' | 'ipl' | 'feedback'>('analytics');
  const [overview, setOverview] = useState<AdminOverviewResponse | null>(null);
  const [roomsList, setRoomsList] = useState<AdminRoomRow[]>([]);
  const [roomSearch, setRoomSearch] = useState('');
  const [roomStatusFilter, setRoomStatusFilter] = useState('all');
  const [inspectedRoom, setInspectedRoom] = useState<{
    room: AdminRoomRow;
    members: { id: number; displayName: string; role: string; isOnline: boolean }[];
    activities: { id: number; summary: string; createdAt: string }[];
  } | null>(null);
  const [confirmCloseCode, setConfirmCloseCode] = useState<string | null>(null);

  const [corrections, setCorrections] = useState<AdminCorrectionRow[]>([]);
  const [newCorr, setNewCorr] = useState({
    entityType: 'team',
    entityKey: 'CSK',
    fieldName: 'captain',
    oldValue: '',
    newValue: '',
    sourceUrl: 'https://www.iplt20.com/teams',
  });
  const [iplMsg, setIplMsg] = useState<string | null>(null);

  const [feedbackRows, setFeedbackRows] = useState<AdminFeedbackRow[]>([]);
  const [feedbackStatus, setFeedbackStatus] = useState('all');

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (u) => {
      setFirebaseUser(u);
      setAuthReady(true);
    });
    return () => unsub();
  }, []);

  const verifyAdminSession = useCallback(async () => {
    if (!firebaseUser) {
      setAuthorizedEmail(null);
      return;
    }
    setAuthError(null);
    try {
      const res = await authFetch('/api/admin/me');
      const data = await res.json();
      if (!res.ok) {
        setAuthorizedEmail(null);
        setAuthError(data.error || 'Access denied.');
        return;
      }
      setAuthorizedEmail(data.email);
    } catch {
      setAuthorizedEmail(null);
      setAuthError('Unable to verify administrator privileges.');
    }
  }, [firebaseUser]);

  useEffect(() => {
    if (authReady) {
      verifyAdminSession();
    }
  }, [authReady, verifyAdminSession]);

  const loadAnalytics = useCallback(async () => {
    const res = await authFetch('/api/admin/overview');
    if (res.ok) {
      setOverview(await res.json());
    }
  }, []);

  const loadRooms = useCallback(async () => {
    const params = new URLSearchParams();
    if (roomSearch.trim()) params.set('q', roomSearch.trim());
    if (roomStatusFilter !== 'all') params.set('status', roomStatusFilter);
    const res = await authFetch(`/api/admin/rooms?${params.toString()}`);
    if (res.ok) {
      const data = await res.json();
      setRoomsList(data.rooms);
    }
  }, [roomSearch, roomStatusFilter]);

  const loadCorrections = useCallback(async () => {
    const res = await authFetch('/api/admin/ipl/corrections');
    if (res.ok) {
      const data = await res.json();
      setCorrections(data.corrections);
    }
  }, []);

  const loadFeedback = useCallback(async () => {
    const res = await authFetch(`/api/admin/feedback?status=${feedbackStatus}`);
    if (res.ok) {
      const data = await res.json();
      setFeedbackRows(data.feedback);
    }
  }, [feedbackStatus]);

  useEffect(() => {
    if (!authorizedEmail) return;
    if (tab === 'analytics') loadAnalytics();
    if (tab === 'rooms') loadRooms();
    if (tab === 'ipl') loadCorrections();
    if (tab === 'feedback') loadFeedback();
  }, [authorizedEmail, tab, loadAnalytics, loadRooms, loadCorrections, loadFeedback]);

  const handleGoogleSignIn = async () => {
    setAuthError(null);
    try {
      await signInWithGoogle();
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Sign-in cancelled.');
    }
  };

  // Unauthorized / Sign-In Gate (Zero admin data rendered or fetched!)
  if (!authReady) {
    return (
      <div className="min-h-screen bg-[#080F1D] flex items-center justify-center p-6">
        <div className="h-32 w-full max-w-md animate-pulse rounded-2xl bg-[#111D32]" />
      </div>
    );
  }

  if (!firebaseUser || !authorizedEmail) {
    return (
      <div className="min-h-screen bg-[#080F1D] flex items-center justify-center p-4">
        <div className="w-full max-w-md rounded-2xl border border-[#23314F] bg-[#111D32] p-8 text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-[#192A43] text-[#FFC928]">
            {authError ? <ShieldAlert className="w-6 h-6 text-[#EF4444]" /> : <Lock className="w-6 h-6" />}
          </div>
          <h1 className="mt-4 font-display text-2xl font-bold text-[#F8FAFC]">
            WICKETVERSE Admin Console
          </h1>
          <p className="mt-2 text-sm text-[#A3B3C9]">
            Restricted to authorized WICKETVERSE administrators. Sign in using your authorized Google account (no separate app password is needed).
          </p>

          {authError && (
            <div className="mt-4 rounded-lg border border-[#EF4444]/40 bg-[#EF4444]/10 p-3 text-xs text-[#EF4444]">
              {authError}
            </div>
          )}

          <div className="mt-6 space-y-3">
            {!firebaseUser ? (
              <button
                type="button"
                onClick={handleGoogleSignIn}
                className="w-full rounded-lg bg-[#FFC928] px-4 py-2.5 text-sm font-semibold text-[#080F1D] hover:bg-[#ffd552] cursor-pointer"
              >
                Sign in with Authorized Google Account
              </button>
            ) : (
              <button
                type="button"
                onClick={() => logOut()}
                className="w-full rounded-lg border border-[#23314F] bg-[#192A43] px-4 py-2.5 text-sm font-medium text-[#F8FAFC] cursor-pointer"
              >
                Sign out ({firebaseUser.email})
              </button>
            )}
            <button
              type="button"
              onClick={onNavigateHome}
              className="w-full rounded-lg border border-[#23314F] px-4 py-2 text-xs text-[#A3B3C9] hover:text-[#F8FAFC] cursor-pointer"
            >
              Return to Homepage
            </button>
          </div>
        </div>
      </div>
    );
  }

  const inspectRoom = async (code: string) => {
    const res = await authFetch(`/api/admin/rooms/${code}`);
    if (res.ok) {
      setInspectedRoom(await res.json());
    }
  };

  const closeRoom = async (code: string) => {
    await authFetch(`/api/admin/rooms/${code}/close`, { method: 'PATCH' });
    setConfirmCloseCode(null);
    await loadRooms();
    if (inspectedRoom?.room.code === code) {
      await inspectRoom(code);
    }
  };

  const removeMember = async (code: string, memberId: number) => {
    await authFetch(`/api/admin/rooms/${code}/members/${memberId}`, { method: 'DELETE' });
    await inspectRoom(code);
    await loadRooms();
  };

  const submitCorrection = async (e: FormEvent) => {
    e.preventDefault();
    setIplMsg(null);
    const res = await authFetch('/api/admin/ipl/corrections', {
      method: 'POST',
      body: JSON.stringify(newCorr),
    });
    const data = await res.json();
    if (!res.ok) {
      setIplMsg(data.error || 'Failed to stage update.');
      return;
    }
    setIplMsg('Update staged in review queue.');
    setNewCorr((prev) => ({ ...prev, oldValue: '', newValue: '' }));
    await loadCorrections();
  };

  const reviewCorrection = async (id: number, decision: 'approved' | 'rejected') => {
    await authFetch(`/api/admin/ipl/corrections/${id}/review`, {
      method: 'PATCH',
      body: JSON.stringify({ decision }),
    });
    await loadCorrections();
  };

  const markFeedback = async (id: number, status: 'new' | 'reviewed') => {
    await authFetch(`/api/admin/feedback/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    });
    await loadFeedback();
  };

  return (
    <div className="min-h-screen bg-[#080F1D] text-[#F8FAFC]">
      <header className="border-b border-[#23314F] bg-[#080F1D] px-4 py-4 sm:px-8">
        <div className="mx-auto flex max-w-[1320px] flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <ShieldCheck className="w-5 h-5 text-[#22C55E]" />
            <div>
              <h1 className="font-display text-lg font-bold text-[#F8FAFC]">
                WICKETVERSE — Private Admin Console
              </h1>
              <div className="text-xs text-[#A3B3C9]">
                Authorized: {authorizedEmail} · Privacy-safe analytics (no raw IPs stored)
              </div>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onNavigateHome}
              className="rounded-lg border border-[#23314F] px-3 py-1.5 text-xs text-[#A3B3C9] hover:text-[#F8FAFC] cursor-pointer"
            >
              Public Site
            </button>
            <button
              type="button"
              onClick={() => logOut()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#23314F] bg-[#111D32] px-3 py-1.5 text-xs text-[#F8FAFC] hover:border-[#EF4444] cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" /> Sign Out
            </button>
          </div>
        </div>
      </header>

      <div className="mx-auto max-w-[1320px] px-4 py-6 sm:px-8 space-y-6">
        {/* Admin Navigation Tabs */}
        <div className="flex flex-wrap gap-2 border-b border-[#23314F] pb-3">
          {(
            [
              { key: 'analytics', label: 'Traffic & Platform Analytics' },
              { key: 'rooms', label: 'Room Management' },
              { key: 'ipl', label: 'IPL Data Management' },
              { key: 'feedback', label: 'Feedback Review' },
            ] as const
          ).map((t) => (
            <button
              key={t.key}
              type="button"
              onClick={() => setTab(t.key)}
              className={`rounded-lg px-4 py-2 text-xs font-semibold transition-colors cursor-pointer ${
                tab === t.key
                  ? 'bg-[#FFC928] text-[#080F1D]'
                  : 'border border-[#23314F] bg-[#111D32] text-[#A3B3C9] hover:text-[#F8FAFC]'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {/* TAB 1: ANALYTICS */}
        {tab === 'analytics' && overview && (
          <div className="space-y-6">
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-6">
              {[
                ['Total Visitors', overview.metrics.totalVisitors],
                ['Unique Visitors', overview.metrics.uniqueVisitors],
                ['Daily Visitors', overview.metrics.dailyVisitors],
                ['Weekly Visitors', overview.metrics.weeklyVisitors],
                ['Monthly Visitors', overview.metrics.monthlyVisitors],
                ['Peak Concurrent', overview.metrics.peakConcurrentUsers],
                ['Total Rooms', overview.metrics.totalRooms],
                ['Active Rooms', overview.metrics.activeRooms],
                ['Closed / Locked', overview.metrics.expiredRooms],
                ['Active Members', overview.metrics.totalMembers],
                ['Playing XIs', overview.metrics.playingXisCreated],
                ['Predictions', overview.metrics.predictionsSubmitted],
              ].map(([label, val]) => (
                <div key={String(label)} className="rounded-xl border border-[#23314F] bg-[#111D32] p-4">
                  <div className="text-xs text-[#A3B3C9]">{label}</div>
                  <div className="mt-1 font-mono text-2xl font-bold text-[#F8FAFC] tabular-nums">
                    {val}
                  </div>
                </div>
              ))}
            </div>

            {/* Charts Grid */}
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
              <div className="rounded-xl border border-[#23314F] bg-[#111D32] p-5">
                <h2 className="font-display text-base font-semibold text-[#F8FAFC]">
                  Daily Visitors Trend (14 Days)
                </h2>
                <div className="mt-4 h-64">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={overview.charts.dailyVisitorsTrend}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#23314F" />
                      <XAxis dataKey="day" stroke="#A3B3C9" fontSize={11} />
                      <YAxis stroke="#A3B3C9" fontSize={11} />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: '#080F1D',
                          borderColor: '#23314F',
                          color: '#F8FAFC',
                        }}
                      />
                      <Line
                        type="monotone"
                        dataKey="unique_visitors"
                        name="Unique Visitors"
                        stroke="#20D9FF"
                        strokeWidth={2}
                      />
                      <Line
                        type="monotone"
                        dataKey="total_events"
                        name="Total Events"
                        stroke="#FFC928"
                        strokeWidth={2}
                      />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              </div>

              <div className="rounded-xl border border-[#23314F] bg-[#111D32] p-5">
                <h2 className="font-display text-base font-semibold text-[#F8FAFC]">
                  Traffic Sources (Telegram, WhatsApp, Direct)
                </h2>
                <div className="mt-4 h-64">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={overview.charts.utmBreakdown}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#23314F" />
                      <XAxis dataKey="source" stroke="#A3B3C9" fontSize={11} />
                      <YAxis stroke="#A3B3C9" fontSize={11} />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: '#080F1D',
                          borderColor: '#23314F',
                          color: '#F8FAFC',
                        }}
                      />
                      <Bar dataKey="count" fill="#168BFF" radius={[6, 6, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>

              <div className="rounded-xl border border-[#23314F] bg-[#111D32] p-5">
                <h2 className="font-display text-base font-semibold text-[#F8FAFC]">
                  Device Distribution
                </h2>
                <div className="mt-4 h-64">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={overview.charts.deviceBreakdown}
                        dataKey="count"
                        nameKey="device"
                        innerRadius={55}
                        outerRadius={85}
                        paddingAngle={3}
                      >
                        {overview.charts.deviceBreakdown.map((_, idx) => (
                          <Cell key={idx} fill={PIE_COLORS[idx % PIE_COLORS.length]} />
                        ))}
                      </Pie>
                      <Tooltip
                        contentStyle={{
                          backgroundColor: '#080F1D',
                          borderColor: '#23314F',
                          color: '#F8FAFC',
                        }}
                      />
                    </PieChart>
                  </ResponsiveContainer>
                </div>
              </div>

              <div className="rounded-xl border border-[#23314F] bg-[#111D32] p-5">
                <h2 className="font-display text-base font-semibold text-[#F8FAFC]">
                  Room Creation Trend
                </h2>
                <div className="mt-4 h-64">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={overview.charts.roomCreationTrend}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#23314F" />
                      <XAxis dataKey="day" stroke="#A3B3C9" fontSize={11} />
                      <YAxis stroke="#A3B3C9" fontSize={11} />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: '#080F1D',
                          borderColor: '#23314F',
                          color: '#F8FAFC',
                        }}
                      />
                      <Bar dataKey="rooms_created" fill="#FFC928" radius={[6, 6, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>
            </div>

            {/* Breakdown Lists */}
            <div className="grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-4">
              <div className="rounded-xl border border-[#23314F] bg-[#111D32] p-5">
                <h3 className="font-display text-sm font-semibold text-[#F8FAFC]">Browsers</h3>
                <div className="mt-3 space-y-2 text-xs">
                  {overview.charts.browserBreakdown.map((b) => (
                    <div key={b.browser} className="flex justify-between">
                      <span className="text-[#A3B3C9]">{b.browser}</span>
                      <span className="font-mono text-[#F8FAFC] tabular-nums">{b.count}</span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="rounded-xl border border-[#23314F] bg-[#111D32] p-5">
                <h3 className="font-display text-sm font-semibold text-[#F8FAFC]">
                  Approximate Geography
                </h3>
                <div className="mt-3 space-y-2 text-xs">
                  {overview.charts.geoBreakdown.map((g) => (
                    <div key={g.region} className="flex justify-between">
                      <span className="text-[#A3B3C9]">{g.region}</span>
                      <span className="font-mono text-[#F8FAFC] tabular-nums">{g.count}</span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="rounded-xl border border-[#23314F] bg-[#111D32] p-5">
                <h3 className="font-display text-sm font-semibold text-[#F8FAFC]">Popular Teams</h3>
                <div className="mt-3 space-y-2 text-xs">
                  {overview.charts.popularTeams.length === 0 ? (
                    <p className="text-[#A3B3C9]">No XIs saved yet.</p>
                  ) : (
                    overview.charts.popularTeams.map((t) => (
                      <div key={t.teamCode} className="flex justify-between">
                        <span className="font-mono text-[#20D9FF]">{t.teamCode}</span>
                        <span className="font-mono text-[#F8FAFC] tabular-nums">{t.xiCount} XIs</span>
                      </div>
                    ))
                  )}
                </div>
              </div>

              <div className="rounded-xl border border-[#23314F] bg-[#111D32] p-5">
                <h3 className="font-display text-sm font-semibold text-[#F8FAFC]">Feature Usage</h3>
                <div className="mt-3 space-y-2 text-xs">
                  {overview.charts.featureUsage.map((f) => (
                    <div key={f.feature} className="flex justify-between">
                      <span className="text-[#A3B3C9]">{f.feature}</span>
                      <span className="font-mono text-[#F8FAFC] tabular-nums">{f.count}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* TAB 2: ROOM MANAGEMENT */}
        {tab === 'rooms' && (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center gap-3">
              <div className="relative flex-1 min-w-[220px]">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#A3B3C9]" />
                <input
                  type="text"
                  value={roomSearch}
                  onChange={(e) => setRoomSearch(e.target.value)}
                  placeholder="Search Room ID or name..."
                  className="w-full rounded-lg border border-[#23314F] bg-[#111D32] pl-9 pr-3 py-2 text-sm text-[#F8FAFC] focus:border-[#20D9FF] focus:outline-none"
                />
              </div>
              <select
                value={roomStatusFilter}
                onChange={(e) => setRoomStatusFilter(e.target.value)}
                className="rounded-lg border border-[#23314F] bg-[#111D32] px-3 py-2 text-sm text-[#F8FAFC]"
              >
                <option value="all">All Statuses</option>
                <option value="active">Active</option>
                <option value="locked">Locked</option>
                <option value="closed">Closed</option>
              </select>
            </div>

            <div className="rounded-xl border border-[#23314F] bg-[#111D32] overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-[#23314F] text-xs text-[#A3B3C9]">
                    <th className="py-3 px-4">Room ID</th>
                    <th className="py-3 px-3">Name</th>
                    <th className="py-3 px-3">Status</th>
                    <th className="py-3 px-3 text-right">Members</th>
                    <th className="py-3 px-3 text-right">XIs</th>
                    <th className="py-3 px-3 text-right">Picks</th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#23314F]/60 text-xs">
                  {roomsList.map((r) => (
                    <tr key={r.id}>
                      <td className="py-3 px-4 font-mono font-bold text-[#20D9FF]">{r.code}</td>
                      <td className="py-3 px-3 font-medium text-[#F8FAFC]">{r.name}</td>
                      <td className="py-3 px-3 capitalize text-[#A3B3C9]">
                        {r.status === 'closed' ? (
                          <span className="text-[#EF4444] font-semibold">Permanently Closed</span>
                        ) : (
                          r.status
                        )}
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums">
                        {r.memberCount} / {r.maxMembers}
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums">{r.xiCount}</td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums">
                        {r.predictionCount}
                      </td>
                      <td className="py-3 px-4 text-right space-x-2">
                        <button
                          type="button"
                          onClick={() => inspectRoom(r.code)}
                          className="inline-flex items-center gap-1 rounded border border-[#23314F] px-2.5 py-1 text-xs hover:border-[#20D9FF] cursor-pointer"
                        >
                          <Eye className="w-3 h-3" /> Inspect
                        </button>
                        {r.status !== 'closed' &&
                          (confirmCloseCode === r.code ? (
                            <span className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => closeRoom(r.code)}
                                className="rounded bg-[#EF4444] px-2 py-1 text-xs font-semibold text-[#F8FAFC] cursor-pointer"
                              >
                                Confirm Purge &amp; Close
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmCloseCode(null)}
                                className="rounded border border-[#23314F] px-2 py-1 text-xs text-[#A3B3C9] cursor-pointer"
                              >
                                Cancel
                              </button>
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmCloseCode(r.code)}
                              className="rounded border border-[#EF4444]/40 bg-[#EF4444]/10 px-2.5 py-1 text-xs text-[#EF4444] cursor-pointer"
                            >
                              Close Permanently
                            </button>
                          ))}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {inspectedRoom && (
              <div className="rounded-xl border border-[#23314F] bg-[#111D32] p-5 space-y-4">
                <div className="flex items-center justify-between">
                  <h3 className="font-display text-base font-bold text-[#F8FAFC]">
                    Inspecting {inspectedRoom.room.name} ({inspectedRoom.room.code})
                  </h3>
                  <button
                    type="button"
                    onClick={() => setInspectedRoom(null)}
                    className="text-xs text-[#A3B3C9] hover:text-[#F8FAFC] cursor-pointer"
                  >
                    Close Panel
                  </button>
                </div>

                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  <div>
                    <div className="text-xs font-semibold text-[#A3B3C9] mb-2 flex items-center gap-1.5">
                      <Users className="w-3.5 h-3.5" /> Active Members
                    </div>
                    <div className="space-y-2">
                      {inspectedRoom.members.map((m) => (
                        <div
                          key={m.id}
                          className="flex items-center justify-between rounded-lg border border-[#23314F] bg-[#080F1D] px-3 py-2 text-xs"
                        >
                          <span>
                            {m.displayName} ({m.role})
                          </span>
                          <button
                            type="button"
                            onClick={() => removeMember(inspectedRoom.room.code, m.id)}
                            className="text-[#EF4444] hover:underline cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div>
                    <div className="text-xs font-semibold text-[#A3B3C9] mb-2">Recent Activity</div>
                    <div className="max-h-48 space-y-1.5 overflow-y-auto text-xs">
                      {inspectedRoom.activities.map((a) => (
                        <div key={a.id} className="rounded bg-[#080F1D] px-3 py-1.5 text-[#A3B3C9]">
                          {a.summary}
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {/* TAB 3: IPL DATA MANAGEMENT */}
        {tab === 'ipl' && (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            <form
              onSubmit={submitCorrection}
              className="lg:col-span-5 rounded-xl border border-[#23314F] bg-[#111D32] p-5 space-y-4"
            >
              <div className="flex items-center gap-2">
                <Database className="w-4 h-4 text-[#20D9FF]" />
                <h2 className="font-display text-base font-semibold text-[#F8FAFC]">
                  Stage Verified IPL Data Update
                </h2>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-[#A3B3C9]">Entity Type</label>
                  <select
                    value={newCorr.entityType}
                    onChange={(e) => setNewCorr((p) => ({ ...p, entityType: e.target.value }))}
                    className="mt-1 w-full rounded-lg border border-[#23314F] bg-[#080F1D] px-3 py-2 text-xs text-[#F8FAFC]"
                  >
                    <option value="team">Team</option>
                    <option value="squad">Squad Contract</option>
                    <option value="player">Player Profile</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs text-[#A3B3C9]">Code or Player Slug</label>
                  <input
                    type="text"
                    required
                    value={newCorr.entityKey}
                    onChange={(e) => setNewCorr((p) => ({ ...p, entityKey: e.target.value }))}
                    placeholder="e.g. CSK or virat-kohli"
                    className="mt-1 w-full rounded-lg border border-[#23314F] bg-[#080F1D] px-3 py-2 text-xs text-[#F8FAFC]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-[#A3B3C9]">Field Name</label>
                  <select
                    value={newCorr.fieldName}
                    onChange={(e) => setNewCorr((p) => ({ ...p, fieldName: e.target.value }))}
                    className="mt-1 w-full rounded-lg border border-[#23314F] bg-[#080F1D] px-3 py-2 text-xs text-[#F8FAFC]"
                  >
                    <option value="captain">captain</option>
                    <option value="viceCaptain">viceCaptain</option>
                    <option value="headCoach">headCoach</option>
                    <option value="auctionPrice">auctionPrice</option>
                    <option value="role">role</option>
                    <option value="bio">bio</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs text-[#A3B3C9]">New Verified Value</label>
                  <input
                    type="text"
                    required
                    value={newCorr.newValue}
                    onChange={(e) => setNewCorr((p) => ({ ...p, newValue: e.target.value }))}
                    placeholder="Updated value"
                    className="mt-1 w-full rounded-lg border border-[#23314F] bg-[#080F1D] px-3 py-2 text-xs text-[#F8FAFC]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs text-[#A3B3C9]">Official HTTPS Source URL</label>
                <input
                  type="url"
                  required
                  value={newCorr.sourceUrl}
                  onChange={(e) => setNewCorr((p) => ({ ...p, sourceUrl: e.target.value }))}
                  className="mt-1 w-full rounded-lg border border-[#23314F] bg-[#080F1D] px-3 py-2 text-xs text-[#F8FAFC]"
                />
              </div>

              {iplMsg && <p className="text-xs text-[#20D9FF]">{iplMsg}</p>}

              <button
                type="submit"
                className="w-full rounded-lg bg-[#FFC928] px-4 py-2 text-xs font-semibold text-[#080F1D] cursor-pointer"
              >
                Stage Update for Verification
              </button>
            </form>

            <div className="lg:col-span-7 rounded-xl border border-[#23314F] bg-[#111D32] p-5 space-y-3">
              <h2 className="font-display text-base font-semibold text-[#F8FAFC]">
                Verification Queue & Correction History
              </h2>
              {corrections.length === 0 ? (
                <p className="text-xs text-[#A3B3C9]">No pending or historical corrections logged yet.</p>
              ) : (
                <div className="space-y-2.5 max-h-96 overflow-y-auto">
                  {corrections.map((c) => (
                    <div
                      key={c.id}
                      className="rounded-lg border border-[#23314F] bg-[#080F1D] p-3.5 text-xs flex flex-wrap items-center justify-between gap-3"
                    >
                      <div>
                        <div className="font-semibold text-[#F8FAFC]">
                          [{c.entityType}] {c.entityKey} · {c.fieldName} →{' '}
                          <span className="text-[#20D9FF]">{c.newValue}</span>
                        </div>
                        <div className="mt-1 text-[#A3B3C9]">
                          Status: {c.status} · Source: {c.sourceUrl}
                        </div>
                      </div>
                      {c.status === 'pending' && (
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => reviewCorrection(c.id, 'approved')}
                            className="inline-flex items-center gap-1 rounded bg-[#22C55E]/20 px-2.5 py-1 text-[#22C55E] cursor-pointer"
                          >
                            <Check className="w-3 h-3" /> Publish
                          </button>
                          <button
                            type="button"
                            onClick={() => reviewCorrection(c.id, 'rejected')}
                            className="inline-flex items-center gap-1 rounded bg-[#EF4444]/20 px-2.5 py-1 text-[#EF4444] cursor-pointer"
                          >
                            <X className="w-3 h-3" /> Reject
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* TAB 4: FEEDBACK REVIEW */}
        {tab === 'feedback' && (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-sm font-semibold text-[#F8FAFC]">
                <MessageSquare className="w-4 h-4 text-[#20D9FF]" />
                Submitted User Feedback
              </div>
              <select
                value={feedbackStatus}
                onChange={(e) => setFeedbackStatus(e.target.value)}
                className="rounded-lg border border-[#23314F] bg-[#111D32] px-3 py-1.5 text-xs text-[#F8FAFC]"
              >
                <option value="all">All Submissions</option>
                <option value="new">New Only</option>
                <option value="reviewed">Reviewed</option>
              </select>
            </div>

            {feedbackRows.length === 0 ? (
              <div className="rounded-xl border border-[#23314F] bg-[#111D32] p-8 text-center text-sm text-[#A3B3C9]">
                No feedback submissions match this filter.
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                {feedbackRows.map((fb) => (
                  <div
                    key={fb.id}
                    className="rounded-xl border border-[#23314F] bg-[#111D32] p-5 space-y-2.5 text-xs"
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-mono text-[#FFC928] tabular-nums">
                        Exp: {fb.experienceRating}/5 · Ease: {fb.easeOfUseRating}/5 · Return:{' '}
                        {fb.wouldUseAgain}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          markFeedback(fb.id, fb.status === 'new' ? 'reviewed' : 'new')
                        }
                        className="rounded border border-[#23314F] px-2.5 py-1 text-[#20D9FF] cursor-pointer"
                      >
                        {fb.status === 'new' ? 'Mark Reviewed' : 'Reviewed'}
                      </button>
                    </div>
                    <div className="text-[#F8FAFC] font-semibold">Liked: {fb.likedFeature}</div>
                    <div className="text-[#A3B3C9]">Improve: {fb.improveSuggestion}</div>
                    {fb.additionalNotes && (
                      <div className="text-[#A3B3C9]">Notes: {fb.additionalNotes}</div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
