import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  Activity,
  AlertTriangle,
  BarChart3,
  Check,
  ChevronLeft,
  ChevronRight,
  Database,
  Eye,
  LayoutDashboard,
  Lock,
  LogOut,
  MessageSquare,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Users,
  Video,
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

type AdminTabKey = 'overview' | 'users' | 'rooms' | 'engagement' | 'feedback' | 'events' | 'ipl';
type DateRangeKey = 'today' | '7d' | '30d' | '90d' | 'all' | 'custom';

interface Pagination {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

interface AdminOverviewResponse {
  range: { key: DateRangeKey; label: string; from: string | null; to: string | null };
  definitions: {
    activeVisitor: string;
    roomParticipant: string;
    registeredAccount: string;
  };
  users: {
    registeredUsers: number;
    newRegistrationsInRange: number;
    uniqueVisitorsInRange: number;
    pageViewsInRange: number;
    totalEventsInRange: number;
    dau: number;
    wau: number;
    mau: number;
    returningVisitors: number;
    uniqueRoomParticipants: number;
    activeRoomMembers: number;
    totalRoomMembersEver: number;
    avgRoomsPerParticipant: number;
    currentConcurrentUsers: number;
    peakConcurrentUsers: number;
  };
  rooms: {
    totalRoomsEver: number;
    createdInRange: number;
    createdToday: number;
    createdThisWeek: number;
    createdThisMonth: number;
    activeRooms: number;
    lockedRooms: number;
    closedRooms: number;
    zeroActivityRooms: number;
    avgMembersPerRoom: number;
    maxCapacityUsagePct: number;
    uniqueRoomParticipants: number;
  };
  features: {
    rooms: { createdEvents: number; joinedEvents: number; closedEvents: number };
    meet: {
      totalSessions: number;
      activeSessions: number;
      totalJoins: number;
      avgDurationSec: number;
      connectedCount: number;
      failedCount: number;
      leftCount: number;
      peakParticipants: number;
    };
    chat: {
      textMessagesSent: number;
      voiceNotesSent: number;
      activeChatRooms: number;
      persistedMessagesNow: number;
      persistedTextNow: number;
      persistedVoiceNow: number;
    };
    playingXi: {
      opened: number;
      created: number;
      updated: number;
      shared: number;
      deleted: number;
      persistedTotal: number;
    };
    predictions: {
      opened: number;
      created: number;
      updated: number;
      completedMembers: number;
      persistedRows: number;
      participationRatePct: number;
    };
    explore: {
      teamsViewed: number;
      playersViewed: number;
      statsViewed: number;
      seasonsViewed: number;
    };
  };
  feedback: {
    total: number;
    inRange: number;
    newCount: number;
    reviewedCount: number;
    resolvedCount: number;
    avgExperienceRating: number;
    avgEaseRating: number;
    wouldUseAgain: { answer: string; count: number }[];
    categoryBreakdown: { category: string; count: number }[];
  };
  integrity: { unmatchedEventRooms: number };
  charts: {
    utmBreakdown: { source: string; count: number }[];
    platformBreakdown: { platform: string; count: number }[];
    deviceBreakdown: { device: string; count: number }[];
    browserBreakdown: { browser: string; count: number }[];
    geoBreakdown: { region: string; count: number }[];
    featureUsage: { feature: string; count: number }[];
    popularTeams: { teamCode: string; xiCount: number }[];
    mostActiveRooms: {
      id: number;
      code: string;
      name: string;
      creatorName: string | null;
      status: string;
      activeMemberCount: number;
      totalMemberCount: number;
      activityCount: number;
      meetingCount: number;
      lastActivityAt: string;
      createdAt: string;
    }[];
    dailyVisitorsTrend: { day: string; unique_visitors: number; total_events: number }[];
    roomCreationTrend: { day: string; rooms_created: number }[];
  };
}

interface AdminRoomRow {
  id: number;
  code: string;
  name: string;
  creatorName: string | null;
  status: string;
  maxMembers: number;
  currentActiveMembers: number;
  totalMembersEver: number;
  xiCount: number;
  predictionCount: number;
  meetingCount: number;
  activityCount: number;
  closedAt?: string | null;
  closedBy?: string | null;
  lastActivityAt: string;
  createdAt: string;
}

interface AdminRoomDetail {
  room: AdminRoomRow & { description?: string | null };
  members: {
    id: number;
    displayName: string;
    initials: string;
    role: string;
    status: string;
    isActive: boolean;
    isOnline: boolean;
    joinedAt: string;
    leftAt: string | null;
    lastSeenAt: string;
  }[];
  meetingSessions: {
    id: number;
    startedAt: string;
    endedAt: string | null;
    endedBy: string | null;
    durationSec: number | null;
    peakParticipants: number;
    totalJoins: number;
    connectedCount: number;
    failedCount: number;
  }[];
  activities: { id: number; actorName: string; actionType: string; summary: string; createdAt: string }[];
  chatStats: { textMessagesSent: number; voiceNotesSent: number };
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
  category: string;
  experienceRating: number;
  easeOfUseRating: number;
  likedFeature: string;
  improveSuggestion: string;
  wouldUseAgain: string;
  additionalNotes: string;
  status: 'new' | 'reviewed' | 'resolved';
  adminResponse: string | null;
  reviewedBy: string | null;
  reviewedAt: string | null;
  createdAt: string;
}

interface AdminEventRow {
  id: number;
  visitorId: string;
  roomCode: string | null;
  isOrphanRoom: boolean;
  eventType: string;
  path: string;
  platform: string;
  status: string;
  deviceType: string;
  browser: string;
  region: string;
  utmSource: string;
  teamCode: string | null;
  metadata: Record<string, unknown> | null;
  createdAt: string;
}

const PIE_COLORS = ['#168BFF', '#20D9FF', '#FFC928', '#22C55E', '#A855F7'];

function formatDateTime(iso?: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatDuration(sec?: number | null): string {
  if (sec === null || sec === undefined) return '—';
  if (sec < 60) return `${sec}s`;
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}m ${s}s`;
}

export function AdminDashboard({ onNavigateHome }: { onNavigateHome: () => void }) {
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authorizedEmail, setAuthorizedEmail] = useState<string | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);

  const [tab, setTab] = useState<AdminTabKey>('overview');
  const [range, setRange] = useState<DateRangeKey>('30d');
  const [customFrom, setCustomFrom] = useState('');
  const [customTo, setCustomTo] = useState('');
  const [loading, setLoading] = useState(false);

  const [overview, setOverview] = useState<AdminOverviewResponse | null>(null);

  const [usersData, setUsersData] = useState<{
    users: { id: number; email: string; displayName: string | null; status: string; lastActiveAt: string; createdAt: string }[];
    participants: { display_name: string; rooms_joined: number; has_active_seat: boolean; last_seen_at: string; first_joined_at: string }[];
    pagination: Pagination;
  } | null>(null);
  const [usersSearch, setUsersSearch] = useState('');
  const [usersPage, setUsersPage] = useState(1);

  const [roomsList, setRoomsList] = useState<AdminRoomRow[]>([]);
  const [roomsPagination, setRoomsPagination] = useState<Pagination>({ page: 1, limit: 25, total: 0, totalPages: 1 });
  const [roomSearch, setRoomSearch] = useState('');
  const [roomStatusFilter, setRoomStatusFilter] = useState('all');
  const [roomPage, setRoomPage] = useState(1);
  const [inspectedRoom, setInspectedRoom] = useState<AdminRoomDetail | null>(null);
  const [confirmCloseCode, setConfirmCloseCode] = useState<string | null>(null);

  const [engagement, setEngagement] = useState<{
    recentSessions: {
      id: number;
      roomCode: string;
      roomName: string;
      startedAt: string;
      endedAt: string | null;
      endedBy: string | null;
      durationSec: number | null;
      peakParticipants: number;
      totalJoins: number;
      connectedCount: number;
      failedCount: number;
    }[];
    eventBreakdown: { eventType: string; count: number; uniqueVisitors: number; errorCount: number }[];
  } | null>(null);

  const [feedbackRows, setFeedbackRows] = useState<AdminFeedbackRow[]>([]);
  const [feedbackSummary, setFeedbackSummary] = useState<{
    total: number;
    newCount: number;
    reviewedCount: number;
    resolvedCount: number;
    avgExperience: number;
    avgEase: number;
  } | null>(null);
  const [feedbackPagination, setFeedbackPagination] = useState<Pagination>({ page: 1, limit: 25, total: 0, totalPages: 1 });
  const [feedbackStatus, setFeedbackStatus] = useState('all');
  const [feedbackCategory, setFeedbackCategory] = useState('all');
  const [feedbackRating, setFeedbackRating] = useState('0');
  const [feedbackPage, setFeedbackPage] = useState(1);
  const [responseDrafts, setResponseDrafts] = useState<Record<number, string>>({});

  const [eventsList, setEventsList] = useState<AdminEventRow[]>([]);
  const [eventTypes, setEventTypes] = useState<string[]>([]);
  const [eventsPagination, setEventsPagination] = useState<Pagination>({ page: 1, limit: 40, total: 0, totalPages: 1 });
  const [eventTypeFilter, setEventTypeFilter] = useState('all');
  const [eventPlatformFilter, setEventPlatformFilter] = useState('all');
  const [eventStatusFilter, setEventStatusFilter] = useState('all');
  const [eventRoomFilter, setEventRoomFilter] = useState('');
  const [eventPage, setEventPage] = useState(1);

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
    if (authReady) verifyAdminSession();
  }, [authReady, verifyAdminSession]);

  const buildRangeParams = useCallback(() => {
    const p = new URLSearchParams();
    p.set('range', range);
    if (range === 'custom') {
      if (customFrom) p.set('from', customFrom);
      if (customTo) p.set('to', customTo);
    }
    return p;
  }, [range, customFrom, customTo]);

  const loadOverview = useCallback(async () => {
    setLoading(true);
    try {
      const p = buildRangeParams();
      const res = await authFetch(`/api/admin/overview?${p.toString()}`);
      if (res.ok) setOverview(await res.json());
    } finally {
      setLoading(false);
    }
  }, [buildRangeParams]);

  const loadUsers = useCallback(async () => {
    setLoading(true);
    try {
      const p = new URLSearchParams({ page: String(usersPage), limit: '25' });
      if (usersSearch.trim()) p.set('q', usersSearch.trim());
      const res = await authFetch(`/api/admin/users?${p.toString()}`);
      if (res.ok) setUsersData(await res.json());
    } finally {
      setLoading(false);
    }
  }, [usersPage, usersSearch]);

  const loadRooms = useCallback(async () => {
    setLoading(true);
    try {
      const p = buildRangeParams();
      p.set('page', String(roomPage));
      p.set('limit', '25');
      if (roomSearch.trim()) p.set('q', roomSearch.trim());
      if (roomStatusFilter !== 'all') p.set('status', roomStatusFilter);
      const res = await authFetch(`/api/admin/rooms?${p.toString()}`);
      if (res.ok) {
        const data = await res.json();
        setRoomsList(data.rooms);
        setRoomsPagination(data.pagination);
      }
    } finally {
      setLoading(false);
    }
  }, [buildRangeParams, roomPage, roomSearch, roomStatusFilter]);

  const loadEngagement = useCallback(async () => {
    setLoading(true);
    try {
      const p = buildRangeParams();
      const res = await authFetch(`/api/admin/engagement?${p.toString()}`);
      if (res.ok) setEngagement(await res.json());
    } finally {
      setLoading(false);
    }
  }, [buildRangeParams]);

  const loadFeedback = useCallback(async () => {
    setLoading(true);
    try {
      const p = buildRangeParams();
      p.set('page', String(feedbackPage));
      p.set('limit', '25');
      if (feedbackStatus !== 'all') p.set('status', feedbackStatus);
      if (feedbackCategory !== 'all') p.set('category', feedbackCategory);
      if (feedbackRating !== '0') p.set('rating', feedbackRating);
      const res = await authFetch(`/api/admin/feedback?${p.toString()}`);
      if (res.ok) {
        const data = await res.json();
        setFeedbackRows(data.feedback);
        setFeedbackSummary(data.summary);
        setFeedbackPagination(data.pagination);
      }
    } finally {
      setLoading(false);
    }
  }, [buildRangeParams, feedbackPage, feedbackStatus, feedbackCategory, feedbackRating]);

  const loadEvents = useCallback(async () => {
    setLoading(true);
    try {
      const p = buildRangeParams();
      p.set('page', String(eventPage));
      p.set('limit', '40');
      if (eventTypeFilter !== 'all') p.set('eventType', eventTypeFilter);
      if (eventPlatformFilter !== 'all') p.set('platform', eventPlatformFilter);
      if (eventStatusFilter !== 'all') p.set('status', eventStatusFilter);
      if (eventRoomFilter.trim()) p.set('roomCode', eventRoomFilter.trim());
      const res = await authFetch(`/api/admin/events?${p.toString()}`);
      if (res.ok) {
        const data = await res.json();
        setEventsList(data.events);
        setEventTypes(data.eventTypes);
        setEventsPagination(data.pagination);
      }
    } finally {
      setLoading(false);
    }
  }, [buildRangeParams, eventPage, eventTypeFilter, eventPlatformFilter, eventStatusFilter, eventRoomFilter]);

  const loadCorrections = useCallback(async () => {
    const res = await authFetch('/api/admin/ipl/corrections');
    if (res.ok) {
      const data = await res.json();
      setCorrections(data.corrections);
    }
  }, []);

  const refreshActiveTab = useCallback(() => {
    if (tab === 'overview') loadOverview();
    if (tab === 'users') loadUsers();
    if (tab === 'rooms') loadRooms();
    if (tab === 'engagement') loadEngagement();
    if (tab === 'feedback') loadFeedback();
    if (tab === 'events') loadEvents();
    if (tab === 'ipl') loadCorrections();
  }, [tab, loadOverview, loadUsers, loadRooms, loadEngagement, loadFeedback, loadEvents, loadCorrections]);

  useEffect(() => {
    if (!authorizedEmail) return;
    refreshActiveTab();
  }, [authorizedEmail, refreshActiveTab]);

  const handleGoogleSignIn = async () => {
    setAuthError(null);
    try {
      await signInWithGoogle();
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Sign-in cancelled.');
    }
  };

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
            Restricted to authorized administrators. Sign in with your authorized Google account.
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
    if (res.ok) setInspectedRoom(await res.json());
  };

  const closeRoom = async (code: string) => {
    await authFetch(`/api/admin/rooms/${code}/close`, { method: 'PATCH' });
    setConfirmCloseCode(null);
    await loadRooms();
    if (inspectedRoom?.room.code === code) await inspectRoom(code);
  };

  const removeMember = async (code: string, memberId: number) => {
    await authFetch(`/api/admin/rooms/${code}/members/${memberId}`, { method: 'DELETE' });
    await inspectRoom(code);
    await loadRooms();
  };

  const updateFeedback = async (
    id: number,
    payload: { status?: 'new' | 'reviewed' | 'resolved'; adminResponse?: string },
  ) => {
    await authFetch(`/api/admin/feedback/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
    await loadFeedback();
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

  const TABS: { key: AdminTabKey; label: string; icon: typeof LayoutDashboard }[] = [
    { key: 'overview', label: 'Overview', icon: LayoutDashboard },
    { key: 'users', label: 'Users', icon: Users },
    { key: 'rooms', label: 'Rooms', icon: BarChart3 },
    { key: 'engagement', label: 'Engagement', icon: Video },
    { key: 'feedback', label: 'Feedback', icon: MessageSquare },
    { key: 'events', label: 'Events', icon: Activity },
    { key: 'ipl', label: 'IPL Data', icon: Database },
  ];

  return (
    <div className="min-h-screen bg-[#080F1D] text-[#F8FAFC]">
      <header className="border-b border-[#23314F] bg-[#080F1D] px-4 py-4 sm:px-8">
        <div className="mx-auto flex max-w-[1380px] flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <ShieldCheck className="w-5 h-5 text-[#22C55E]" />
            <div>
              <h1 className="font-display text-lg font-bold text-[#F8FAFC]">
                WICKETVERSE Admin Analytics
              </h1>
              <div className="text-xs text-[#A3B3C9]">
                {authorizedEmail} · Verified database metrics · No raw IPs or chat contents stored
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={refreshActiveTab}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#23314F] bg-[#111D32] px-3 py-1.5 text-xs text-[#F8FAFC] hover:border-[#20D9FF] cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
            </button>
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

      <div className="mx-auto max-w-[1380px] px-4 py-6 sm:px-8 space-y-6">
        {/* Top Bar: Tabs + Global Date Range */}
        <div className="flex flex-col gap-3 border-b border-[#23314F] pb-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap gap-1.5">
            {TABS.map((t) => {
              const Icon = t.icon;
              return (
                <button
                  key={t.key}
                  type="button"
                  onClick={() => setTab(t.key)}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold transition-colors cursor-pointer ${
                    tab === t.key
                      ? 'bg-[#FFC928] text-[#080F1D]'
                      : 'border border-[#23314F] bg-[#111D32] text-[#A3B3C9] hover:text-[#F8FAFC]'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  {t.label}
                </button>
              );
            })}
          </div>

          {tab !== 'ipl' && tab !== 'users' && (
            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex rounded-lg border border-[#23314F] bg-[#111D32] p-1">
                {(
                  [
                    ['today', 'Today'],
                    ['7d', '7d'],
                    ['30d', '30d'],
                    ['90d', '90d'],
                    ['all', 'All'],
                    ['custom', 'Custom'],
                  ] as const
                ).map(([k, lbl]) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => {
                      setRange(k);
                      setRoomPage(1);
                      setFeedbackPage(1);
                      setEventPage(1);
                    }}
                    className={`rounded-md px-2.5 py-1 text-xs font-semibold cursor-pointer ${
                      range === k ? 'bg-[#168BFF] text-[#F8FAFC]' : 'text-[#A3B3C9] hover:text-[#F8FAFC]'
                    }`}
                  >
                    {lbl}
                  </button>
                ))}
              </div>
              {range === 'custom' && (
                <div className="flex items-center gap-1.5 text-xs">
                  <input
                    type="date"
                    value={customFrom}
                    onChange={(e) => setCustomFrom(e.target.value)}
                    className="rounded border border-[#23314F] bg-[#111D32] px-2 py-1 text-[#F8FAFC]"
                  />
                  <span className="text-[#A3B3C9]">to</span>
                  <input
                    type="date"
                    value={customTo}
                    onChange={(e) => setCustomTo(e.target.value)}
                    className="rounded border border-[#23314F] bg-[#111D32] px-2 py-1 text-[#F8FAFC]"
                  />
                </div>
              )}
            </div>
          )}
        </div>

        {/* OVERVIEW TAB */}
        {tab === 'overview' && overview && (
          <div className="space-y-6">
            {overview.integrity.unmatchedEventRooms > 0 && (
              <div className="flex items-start gap-2.5 rounded-xl border border-[#FFC928]/40 bg-[#FFC928]/10 px-4 py-3 text-xs text-[#FDE68A]">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#FFC928]" />
                <span>
                  Data integrity note: <strong>{overview.integrity.unmatchedEventRooms}</strong> historical event rows reference removed test room codes that no longer exist in the rooms table. All room KPIs below count strictly verified persisted rooms.
                </span>
              </div>
            )}

            {/* Room KPIs (Primary Priority) */}
            <section className="space-y-3">
              <div className="flex items-baseline justify-between">
                <h2 className="font-display text-sm font-semibold uppercase tracking-wider text-[#20D9FF]">
                  Dugout Rooms (Persisted Records)
                </h2>
                <span className="text-xs text-[#A3B3C9]">{overview.range.label}</span>
              </div>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
                <MetricCard label="Total Rooms Ever" value={overview.rooms.totalRoomsEver} accent />
                <MetricCard label="Created in Range" value={overview.rooms.createdInRange} />
                <MetricCard label="Created Today" value={overview.rooms.createdToday} />
                <MetricCard label="Active Rooms" value={overview.rooms.activeRooms} />
                <MetricCard label="Closed / Locked" value={`${overview.rooms.closedRooms} / ${overview.rooms.lockedRooms}`} />
                <MetricCard label="Zero-Activity Rooms" value={overview.rooms.zeroActivityRooms} />
                <MetricCard label="Created (7d)" value={overview.rooms.createdThisWeek} />
                <MetricCard label="Created (30d)" value={overview.rooms.createdThisMonth} />
                <MetricCard label="Unique Participants" value={overview.rooms.uniqueRoomParticipants} />
                <MetricCard label="Avg Members / Room" value={overview.rooms.avgMembersPerRoom} />
                <MetricCard label="Capacity Used" value={`${overview.rooms.maxCapacityUsagePct}%`} />
                <MetricCard label="Live / Peak Online" value={`${overview.users.currentConcurrentUsers} / ${overview.users.peakConcurrentUsers}`} />
              </div>
            </section>

            {/* Users & Traffic KPIs */}
            <section className="space-y-3">
              <h2 className="font-display text-sm font-semibold uppercase tracking-wider text-[#20D9FF]">
                Users &amp; Visitors
              </h2>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
                <MetricCard label="Registered Accounts" value={overview.users.registeredUsers} />
                <MetricCard label="Unique Visitors (Range)" value={overview.users.uniqueVisitorsInRange} />
                <MetricCard label="DAU (24h)" value={overview.users.dau} />
                <MetricCard label="WAU (7d)" value={overview.users.wau} />
                <MetricCard label="MAU (30d)" value={overview.users.mau} />
                <MetricCard label="Returning Visitors" value={overview.users.returningVisitors} />
              </div>
              <p className="text-[11px] text-[#94A3B8]">
                Active Visitor: {overview.definitions.activeVisitor} Room Participant: {overview.definitions.roomParticipant}
              </p>
            </section>

            {/* Feature Usage Strip */}
            <section className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-5">
              <div className="rounded-xl border border-[#23314F] bg-[#111D32] p-4 space-y-1.5 text-xs">
                <div className="font-semibold text-[#F8FAFC]">Dugout Meet</div>
                <StatRow label="Sessions" value={overview.features.meet.totalSessions} />
                <StatRow label="Active now" value={overview.features.meet.activeSessions} />
                <StatRow label="Total joins" value={overview.features.meet.totalJoins} />
                <StatRow label="Avg duration" value={formatDuration(overview.features.meet.avgDurationSec)} />
                <StatRow label="Connected / Failed" value={`${overview.features.meet.connectedCount} / ${overview.features.meet.failedCount}`} />
              </div>
              <div className="rounded-xl border border-[#23314F] bg-[#111D32] p-4 space-y-1.5 text-xs">
                <div className="font-semibold text-[#F8FAFC]">Room Chat (Counts Only)</div>
                <StatRow label="Text sent (events)" value={overview.features.chat.textMessagesSent} />
                <StatRow label="Voice notes (events)" value={overview.features.chat.voiceNotesSent} />
                <StatRow label="Active chat rooms" value={overview.features.chat.activeChatRooms} />
                <StatRow label="Stored messages now" value={overview.features.chat.persistedMessagesNow} />
              </div>
              <div className="rounded-xl border border-[#23314F] bg-[#111D32] p-4 space-y-1.5 text-xs">
                <div className="font-semibold text-[#F8FAFC]">Playing XI</div>
                <StatRow label="Builder opened" value={overview.features.playingXi.opened} />
                <StatRow label="Created / Saved" value={overview.features.playingXi.created} />
                <StatRow label="Updated" value={overview.features.playingXi.updated} />
                <StatRow label="Shared" value={overview.features.playingXi.shared} />
                <StatRow label="Persisted total" value={overview.features.playingXi.persistedTotal} />
              </div>
              <div className="rounded-xl border border-[#23314F] bg-[#111D32] p-4 space-y-1.5 text-xs">
                <div className="font-semibold text-[#F8FAFC]">Predictions</div>
                <StatRow label="Page opened" value={overview.features.predictions.opened} />
                <StatRow label="Created / Updated" value={`${overview.features.predictions.created} / ${overview.features.predictions.updated}`} />
                <StatRow label="Completed (12/12)" value={overview.features.predictions.completedMembers} />
                <StatRow label="Participation rate" value={`${overview.features.predictions.participationRatePct}%`} />
              </div>
              <div className="rounded-xl border border-[#23314F] bg-[#111D32] p-4 space-y-1.5 text-xs">
                <div className="font-semibold text-[#F8FAFC]">Feedback</div>
                <StatRow label="Total received" value={overview.feedback.total} />
                <StatRow label="New / Reviewed / Resolved" value={`${overview.feedback.newCount} / ${overview.feedback.reviewedCount} / ${overview.feedback.resolvedCount}`} />
                <StatRow label="Avg experience" value={overview.feedback.total ? `${overview.feedback.avgExperienceRating}/5` : '—'} />
                <StatRow label="Avg ease of use" value={overview.feedback.total ? `${overview.feedback.avgEaseRating}/5` : '—'} />
              </div>
            </section>

            {/* Charts */}
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
              <div className="rounded-xl border border-[#23314F] bg-[#111D32] p-5">
                <h3 className="font-display text-sm font-semibold text-[#F8FAFC]">
                  Daily Active Visitors &amp; Events ({overview.range.label})
                </h3>
                <div className="mt-4 h-60">
                  {overview.charts.dailyVisitorsTrend.length === 0 ? (
                    <EmptyChart text="No events recorded in this range." />
                  ) : (
                    <ResponsiveContainer width="100%" height="100%">
                      <LineChart data={overview.charts.dailyVisitorsTrend}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#23314F" />
                        <XAxis dataKey="day" stroke="#A3B3C9" fontSize={11} />
                        <YAxis stroke="#A3B3C9" fontSize={11} />
                        <Tooltip contentStyle={{ backgroundColor: '#080F1D', borderColor: '#23314F', color: '#F8FAFC' }} />
                        <Line type="monotone" dataKey="unique_visitors" name="Active Visitors" stroke="#20D9FF" strokeWidth={2} />
                        <Line type="monotone" dataKey="total_events" name="Events" stroke="#FFC928" strokeWidth={2} />
                      </LineChart>
                    </ResponsiveContainer>
                  )}
                </div>
              </div>

              <div className="rounded-xl border border-[#23314F] bg-[#111D32] p-5">
                <h3 className="font-display text-sm font-semibold text-[#F8FAFC]">
                  Room Creation Trend ({overview.range.label})
                </h3>
                <div className="mt-4 h-60">
                  {overview.charts.roomCreationTrend.length === 0 ? (
                    <EmptyChart text="No rooms created in this range." />
                  ) : (
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={overview.charts.roomCreationTrend}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#23314F" />
                        <XAxis dataKey="day" stroke="#A3B3C9" fontSize={11} />
                        <YAxis allowDecimals={false} stroke="#A3B3C9" fontSize={11} />
                        <Tooltip contentStyle={{ backgroundColor: '#080F1D', borderColor: '#23314F', color: '#F8FAFC' }} />
                        <Bar dataKey="rooms_created" name="Rooms Created" fill="#FFC928" radius={[6, 6, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  )}
                </div>
              </div>

              <div className="rounded-xl border border-[#23314F] bg-[#111D32] p-5">
                <h3 className="font-display text-sm font-semibold text-[#F8FAFC]">
                  Platform Breakdown (Web / Android / iOS)
                </h3>
                <div className="mt-4 h-56">
                  {overview.charts.platformBreakdown.length === 0 ? (
                    <EmptyChart text="No platform data in this range." />
                  ) : (
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie
                          data={overview.charts.platformBreakdown}
                          dataKey="count"
                          nameKey="platform"
                          innerRadius={50}
                          outerRadius={80}
                          paddingAngle={3}
                        >
                          {overview.charts.platformBreakdown.map((_, idx) => (
                            <Cell key={idx} fill={PIE_COLORS[idx % PIE_COLORS.length]} />
                          ))}
                        </Pie>
                        <Tooltip contentStyle={{ backgroundColor: '#080F1D', borderColor: '#23314F', color: '#F8FAFC' }} />
                      </PieChart>
                    </ResponsiveContainer>
                  )}
                </div>
                <div className="flex flex-wrap justify-center gap-3 text-xs text-[#A3B3C9]">
                  {overview.charts.platformBreakdown.map((p, idx) => (
                    <span key={p.platform} className="inline-flex items-center gap-1.5 capitalize">
                      <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: PIE_COLORS[idx % PIE_COLORS.length] }} />
                      {p.platform}: <strong className="font-mono text-[#F8FAFC]">{p.count}</strong>
                    </span>
                  ))}
                </div>
              </div>

              <div className="rounded-xl border border-[#23314F] bg-[#111D32] p-5">
                <h3 className="font-display text-sm font-semibold text-[#F8FAFC]">
                  Most Active Rooms
                </h3>
                <div className="mt-3 space-y-2 text-xs">
                  {overview.charts.mostActiveRooms.length === 0 ? (
                    <p className="text-[#A3B3C9]">No rooms created yet.</p>
                  ) : (
                    overview.charts.mostActiveRooms.map((r) => (
                      <button
                        key={r.id}
                        type="button"
                        onClick={() => {
                          setTab('rooms');
                          inspectRoom(r.code);
                        }}
                        className="flex w-full items-center justify-between rounded-lg border border-[#23314F] bg-[#080F1D] px-3 py-2 text-left hover:border-[#20D9FF] cursor-pointer"
                      >
                        <div>
                          <span className="font-mono font-bold text-[#20D9FF]">{r.code}</span>{' '}
                          <span className="text-[#F8FAFC]">{r.name}</span>
                          <div className="text-[11px] text-[#94A3B8]">
                            {r.creatorName || 'Unknown host'} · {r.status}
                          </div>
                        </div>
                        <div className="text-right font-mono tabular-nums text-[#A3B3C9]">
                          <div>{r.activeMemberCount}/{r.totalMemberCount} members</div>
                          <div>{r.activityCount} acts · {r.meetingCount} meets</div>
                        </div>
                      </button>
                    ))
                  )}
                </div>
              </div>
            </div>

            {/* Compact Breakdown Lists */}
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-4">
              <BreakdownCard title="Traffic Sources" items={overview.charts.utmBreakdown.map((u) => [u.source, u.count])} />
              <BreakdownCard title="Devices" items={overview.charts.deviceBreakdown.map((d) => [d.device, d.count])} />
              <BreakdownCard title="Browsers" items={overview.charts.browserBreakdown.map((b) => [b.browser, b.count])} />
              <BreakdownCard title="Explore IPL Views" items={[
                ['Teams', overview.features.explore.teamsViewed],
                ['Players', overview.features.explore.playersViewed],
                ['Statistics', overview.features.explore.statsViewed],
                ['Seasons', overview.features.explore.seasonsViewed],
              ]} />
            </div>
          </div>
        )}

        {/* USERS TAB */}
        {tab === 'users' && usersData && (
          <div className="space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="font-display text-base font-bold text-[#F8FAFC]">
                Registered Accounts &amp; Dugout Participants
              </h2>
              <div className="relative w-full max-w-xs">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#A3B3C9]" />
                <input
                  type="text"
                  value={usersSearch}
                  onChange={(e) => {
                    setUsersSearch(e.target.value);
                    setUsersPage(1);
                  }}
                  placeholder="Search account email or name..."
                  className="w-full rounded-lg border border-[#23314F] bg-[#111D32] pl-9 pr-3 py-2 text-xs text-[#F8FAFC]"
                />
              </div>
            </div>

            <div className="rounded-xl border border-[#23314F] bg-[#111D32] overflow-x-auto">
              <div className="border-b border-[#23314F] px-4 py-3 text-xs font-semibold text-[#20D9FF]">
                Registered Accounts ({usersData.pagination.total})
              </div>
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[#23314F] text-[#A3B3C9]">
                  <tr>
                    <th className="py-2.5 px-4">Email</th>
                    <th className="py-2.5 px-3">Display Name</th>
                    <th className="py-2.5 px-3">Status</th>
                    <th className="py-2.5 px-3">Created</th>
                    <th className="py-2.5 px-4">Last Active</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#23314F]/60">
                  {usersData.users.length === 0 ? (
                    <tr><td colSpan={5} className="py-6 text-center text-[#A3B3C9]">No matching registered accounts.</td></tr>
                  ) : (
                    usersData.users.map((u) => (
                      <tr key={u.id}>
                        <td className="py-2.5 px-4 font-mono text-[#F8FAFC]">{u.email}</td>
                        <td className="py-2.5 px-3 text-[#A3B3C9]">{u.displayName || '—'}</td>
                        <td className="py-2.5 px-3 capitalize text-[#22C55E]">{u.status}</td>
                        <td className="py-2.5 px-3 text-[#A3B3C9]">{formatDateTime(u.createdAt)}</td>
                        <td className="py-2.5 px-4 text-[#A3B3C9]">{formatDateTime(u.lastActiveAt)}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
              <PaginationBar pagination={usersData.pagination} onPage={setUsersPage} />
            </div>

            <div className="rounded-xl border border-[#23314F] bg-[#111D32] overflow-x-auto">
              <div className="border-b border-[#23314F] px-4 py-3 text-xs font-semibold text-[#FFC928]">
                Room Participants (Session-based members — no login required)
              </div>
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[#23314F] text-[#A3B3C9]">
                  <tr>
                    <th className="py-2.5 px-4">Display Name</th>
                    <th className="py-2.5 px-3 text-right">Rooms Joined</th>
                    <th className="py-2.5 px-3">Active Seat</th>
                    <th className="py-2.5 px-3">First Joined</th>
                    <th className="py-2.5 px-4">Last Seen</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#23314F]/60">
                  {usersData.participants.length === 0 ? (
                    <tr><td colSpan={5} className="py-6 text-center text-[#A3B3C9]">No room participants yet.</td></tr>
                  ) : (
                    usersData.participants.map((p, idx) => (
                      <tr key={`${p.display_name}-${idx}`}>
                        <td className="py-2.5 px-4 font-semibold text-[#F8FAFC]">{p.display_name}</td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums">{p.rooms_joined}</td>
                        <td className="py-2.5 px-3">{p.has_active_seat ? <span className="text-[#22C55E]">Active</span> : <span className="text-[#94A3B8]">Inactive</span>}</td>
                        <td className="py-2.5 px-3 text-[#A3B3C9]">{formatDateTime(p.first_joined_at)}</td>
                        <td className="py-2.5 px-4 text-[#A3B3C9]">{formatDateTime(p.last_seen_at)}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* ROOMS TAB */}
        {tab === 'rooms' && (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center gap-3">
              <div className="relative flex-1 min-w-[220px]">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#A3B3C9]" />
                <input
                  type="text"
                  value={roomSearch}
                  onChange={(e) => {
                    setRoomSearch(e.target.value);
                    setRoomPage(1);
                  }}
                  placeholder="Search Room ID, name, or creator..."
                  className="w-full rounded-lg border border-[#23314F] bg-[#111D32] pl-9 pr-3 py-2 text-xs text-[#F8FAFC]"
                />
              </div>
              <select
                value={roomStatusFilter}
                onChange={(e) => {
                  setRoomStatusFilter(e.target.value);
                  setRoomPage(1);
                }}
                className="rounded-lg border border-[#23314F] bg-[#111D32] px-3 py-2 text-xs text-[#F8FAFC]"
              >
                <option value="all">All Statuses</option>
                <option value="active">Active</option>
                <option value="locked">Locked</option>
                <option value="closed">Closed</option>
              </select>
            </div>

            <div className="rounded-xl border border-[#23314F] bg-[#111D32] overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-[#23314F] text-[#A3B3C9]">
                    <th className="py-3 px-4">Room ID</th>
                    <th className="py-3 px-3">Name &amp; Creator</th>
                    <th className="py-3 px-3">Status</th>
                    <th className="py-3 px-3 text-right">Active / Total</th>
                    <th className="py-3 px-3 text-right">Meets</th>
                    <th className="py-3 px-3 text-right">XIs / Picks</th>
                    <th className="py-3 px-3">Created</th>
                    <th className="py-3 px-3">Last Active</th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#23314F]/60">
                  {roomsList.length === 0 ? (
                    <tr><td colSpan={9} className="py-8 text-center text-[#A3B3C9]">No rooms match this filter.</td></tr>
                  ) : (
                    roomsList.map((r) => (
                      <tr key={r.id}>
                        <td className="py-3 px-4 font-mono font-bold text-[#20D9FF]">{r.code}</td>
                        <td className="py-3 px-3">
                          <div className="font-medium text-[#F8FAFC]">{r.name}</div>
                          <div className="text-[11px] text-[#94A3B8]">by {r.creatorName || 'Unknown'}</div>
                        </td>
                        <td className="py-3 px-3 capitalize">
                          {r.status === 'closed' ? (
                            <span className="text-[#EF4444] font-semibold">Closed</span>
                          ) : r.status === 'locked' ? (
                            <span className="text-[#FFC928] font-semibold">Locked</span>
                          ) : (
                            <span className="text-[#22C55E] font-semibold">Active</span>
                          )}
                        </td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums">
                          {r.currentActiveMembers} / {r.totalMembersEver}
                        </td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums">{r.meetingCount}</td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums">{r.xiCount} / {r.predictionCount}</td>
                        <td className="py-3 px-3 text-[#A3B3C9] whitespace-nowrap">{formatDateTime(r.createdAt)}</td>
                        <td className="py-3 px-3 text-[#A3B3C9] whitespace-nowrap">{formatDateTime(r.lastActivityAt)}</td>
                        <td className="py-3 px-4 text-right whitespace-nowrap space-x-2">
                          <button
                            type="button"
                            onClick={() => inspectRoom(r.code)}
                            className="inline-flex items-center gap-1 rounded border border-[#23314F] px-2.5 py-1 hover:border-[#20D9FF] cursor-pointer"
                          >
                            <Eye className="w-3 h-3" /> Inspect
                          </button>
                          {r.status !== 'closed' &&
                            (confirmCloseCode === r.code ? (
                              <span className="inline-flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => closeRoom(r.code)}
                                  className="rounded bg-[#EF4444] px-2 py-1 font-semibold text-[#F8FAFC] cursor-pointer"
                                >
                                  Confirm
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmCloseCode(null)}
                                  className="rounded border border-[#23314F] px-2 py-1 text-[#A3B3C9] cursor-pointer"
                                >
                                  Cancel
                                </button>
                              </span>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmCloseCode(r.code)}
                                className="rounded border border-[#EF4444]/40 bg-[#EF4444]/10 px-2 py-1 text-[#EF4444] cursor-pointer"
                              >
                                Close
                              </button>
                            ))}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
              <PaginationBar pagination={roomsPagination} onPage={setRoomPage} />
            </div>

            {inspectedRoom && (
              <div className="rounded-xl border border-[#23314F] bg-[#111D32] p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="font-display text-base font-bold text-[#F8FAFC]">
                      {inspectedRoom.room.name} ({inspectedRoom.room.code})
                    </h3>
                    <div className="text-xs text-[#A3B3C9]">
                      Chat counts (no message text stored): {inspectedRoom.chatStats.textMessagesSent} text · {inspectedRoom.chatStats.voiceNotesSent} voice notes
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setInspectedRoom(null)}
                    className="rounded border border-[#23314F] px-2.5 py-1 text-xs text-[#A3B3C9] hover:text-[#F8FAFC] cursor-pointer"
                  >
                    Close Panel
                  </button>
                </div>

                <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
                  <div>
                    <div className="text-xs font-semibold text-[#20D9FF] mb-2">
                      Member History ({inspectedRoom.members.length})
                    </div>
                    <div className="max-h-60 space-y-1.5 overflow-y-auto text-xs">
                      {inspectedRoom.members.map((m) => (
                        <div key={m.id} className="flex items-center justify-between rounded-lg border border-[#23314F] bg-[#080F1D] px-3 py-2">
                          <div>
                            <div className="font-semibold text-[#F8FAFC]">
                              {m.displayName} <span className="font-normal text-[#94A3B8]">({m.role})</span>
                            </div>
                            <div className="text-[11px] text-[#94A3B8]">
                              {m.status} · Joined {formatDateTime(m.joinedAt)}
                              {m.leftAt ? ` · Left ${formatDateTime(m.leftAt)}` : ''}
                            </div>
                          </div>
                          {m.isActive && (
                            <button
                              type="button"
                              onClick={() => removeMember(inspectedRoom.room.code, m.id)}
                              className="text-[#EF4444] hover:opacity-80 cursor-pointer"
                              title="Remove member"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>

                  <div>
                    <div className="text-xs font-semibold text-[#FFC928] mb-2">
                      Meeting Sessions ({inspectedRoom.meetingSessions.length})
                    </div>
                    <div className="max-h-60 space-y-1.5 overflow-y-auto text-xs">
                      {inspectedRoom.meetingSessions.length === 0 ? (
                        <div className="text-[#94A3B8]">No meetings started in this room.</div>
                      ) : (
                        inspectedRoom.meetingSessions.map((s) => (
                          <div key={s.id} className="rounded-lg border border-[#23314F] bg-[#080F1D] px-3 py-2">
                            <div className="flex justify-between font-mono text-[#F8FAFC]">
                              <span>{formatDateTime(s.startedAt)}</span>
                              <span className="text-[#20D9FF]">{s.endedAt ? formatDuration(s.durationSec) : 'Live'}</span>
                            </div>
                            <div className="text-[11px] text-[#94A3B8]">
                              Peak {s.peakParticipants} · Joins {s.totalJoins} · OK {s.connectedCount} / Fail {s.failedCount}
                            </div>
                          </div>
                        ))
                      )}
                    </div>
                  </div>

                  <div>
                    <div className="text-xs font-semibold text-[#A3B3C9] mb-2">
                      Activity Timeline ({inspectedRoom.activities.length})
                    </div>
                    <div className="max-h-60 space-y-1.5 overflow-y-auto text-xs">
                      {inspectedRoom.activities.map((a) => (
                        <div key={a.id} className="rounded bg-[#080F1D] px-3 py-1.5 text-[#A3B3C9]">
                          <div>{a.summary}</div>
                          <div className="text-[10px] text-[#64748B]">{formatDateTime(a.createdAt)}</div>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {/* ENGAGEMENT TAB */}
        {tab === 'engagement' && engagement && (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            <div className="lg:col-span-5 rounded-xl border border-[#23314F] bg-[#111D32] overflow-x-auto">
              <div className="border-b border-[#23314F] px-4 py-3 text-xs font-semibold text-[#20D9FF]">
                Event Usage Breakdown
              </div>
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[#23314F] text-[#A3B3C9]">
                  <tr>
                    <th className="py-2.5 px-4">Event Type</th>
                    <th className="py-2.5 px-3 text-right">Count</th>
                    <th className="py-2.5 px-3 text-right">Visitors</th>
                    <th className="py-2.5 px-4 text-right">Errors</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#23314F]/60">
                  {engagement.eventBreakdown.length === 0 ? (
                    <tr><td colSpan={4} className="py-6 text-center text-[#A3B3C9]">No events recorded in this range.</td></tr>
                  ) : (
                    engagement.eventBreakdown.map((e) => (
                      <tr key={e.eventType}>
                        <td className="py-2.5 px-4 font-mono text-[#F8FAFC]">{e.eventType}</td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums">{e.count}</td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[#A3B3C9]">{e.uniqueVisitors}</td>
                        <td className={`py-2.5 px-4 text-right font-mono tabular-nums ${e.errorCount > 0 ? 'text-[#EF4444]' : 'text-[#64748B]'}`}>{e.errorCount}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            <div className="lg:col-span-7 rounded-xl border border-[#23314F] bg-[#111D32] overflow-x-auto">
              <div className="border-b border-[#23314F] px-4 py-3 text-xs font-semibold text-[#FFC928]">
                Recent Meeting Sessions
              </div>
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[#23314F] text-[#A3B3C9]">
                  <tr>
                    <th className="py-2.5 px-4">Room</th>
                    <th className="py-2.5 px-3">Started</th>
                    <th className="py-2.5 px-3 text-right">Duration</th>
                    <th className="py-2.5 px-3 text-right">Peak / Joins</th>
                    <th className="py-2.5 px-4 text-right">Conn OK / Fail</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#23314F]/60">
                  {engagement.recentSessions.length === 0 ? (
                    <tr><td colSpan={5} className="py-6 text-center text-[#A3B3C9]">No meeting sessions recorded yet.</td></tr>
                  ) : (
                    engagement.recentSessions.map((s) => (
                      <tr key={s.id}>
                        <td className="py-2.5 px-4">
                          <span className="font-mono font-bold text-[#20D9FF]">{s.roomCode}</span>{' '}
                          <span className="text-[#A3B3C9]">{s.roomName}</span>
                        </td>
                        <td className="py-2.5 px-3 text-[#A3B3C9] whitespace-nowrap">{formatDateTime(s.startedAt)}</td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums">{s.endedAt ? formatDuration(s.durationSec) : <span className="text-[#22C55E]">Live</span>}</td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums">{s.peakParticipants} / {s.totalJoins}</td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums">{s.connectedCount} / {s.failedCount}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* FEEDBACK TAB */}
        {tab === 'feedback' && (
          <div className="space-y-4">
            {feedbackSummary && (
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-6">
                <MetricCard label="Total" value={feedbackSummary.total} />
                <MetricCard label="New" value={feedbackSummary.newCount} accent />
                <MetricCard label="Reviewed" value={feedbackSummary.reviewedCount} />
                <MetricCard label="Resolved" value={feedbackSummary.resolvedCount} />
                <MetricCard label="Avg Experience" value={feedbackSummary.total ? `${feedbackSummary.avgExperience}/5` : '—'} />
                <MetricCard label="Avg Ease" value={feedbackSummary.total ? `${feedbackSummary.avgEase}/5` : '—'} />
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2">
              <select value={feedbackStatus} onChange={(e) => { setFeedbackStatus(e.target.value); setFeedbackPage(1); }} className="rounded-lg border border-[#23314F] bg-[#111D32] px-3 py-1.5 text-xs text-[#F8FAFC]">
                <option value="all">All Statuses</option>
                <option value="new">New</option>
                <option value="reviewed">Reviewed</option>
                <option value="resolved">Resolved</option>
              </select>
              <select value={feedbackCategory} onChange={(e) => { setFeedbackCategory(e.target.value); setFeedbackPage(1); }} className="rounded-lg border border-[#23314F] bg-[#111D32] px-3 py-1.5 text-xs text-[#F8FAFC]">
                <option value="all">All Categories</option>
                <option value="general">General</option>
                <option value="meet">Meet &amp; Audio/Video</option>
                <option value="chat">Chat</option>
                <option value="playing_xi">Playing XI</option>
                <option value="predictions">Predictions</option>
                <option value="explore">Explore IPL</option>
                <option value="bug">Bug Report</option>
              </select>
              <select value={feedbackRating} onChange={(e) => { setFeedbackRating(e.target.value); setFeedbackPage(1); }} className="rounded-lg border border-[#23314F] bg-[#111D32] px-3 py-1.5 text-xs text-[#F8FAFC]">
                <option value="0">All Ratings</option>
                {[5, 4, 3, 2, 1].map((n) => <option key={n} value={String(n)}>{n} Stars</option>)}
              </select>
            </div>

            {feedbackRows.length === 0 ? (
              <div className="rounded-xl border border-[#23314F] bg-[#111D32] p-8 text-center text-sm text-[#A3B3C9]">
                No feedback submissions recorded for this filter yet.
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                {feedbackRows.map((fb) => (
                  <div key={fb.id} className="rounded-xl border border-[#23314F] bg-[#111D32] p-5 space-y-3 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="rounded bg-[#080F1D] px-2 py-0.5 font-mono uppercase text-[#20D9FF]">{fb.category}</span>
                        <span className="font-mono text-[#FFC928] tabular-nums">
                          Exp {fb.experienceRating}/5 · Ease {fb.easeOfUseRating}/5 · Return: {fb.wouldUseAgain}
                        </span>
                      </div>
                      <select
                        value={fb.status}
                        onChange={(e) => updateFeedback(fb.id, { status: e.target.value as 'new' | 'reviewed' | 'resolved' })}
                        className="rounded border border-[#23314F] bg-[#080F1D] px-2 py-1 text-xs text-[#F8FAFC]"
                      >
                        <option value="new">New</option>
                        <option value="reviewed">Reviewed</option>
                        <option value="resolved">Resolved</option>
                      </select>
                    </div>
                    <div className="font-semibold text-[#F8FAFC]">Liked: {fb.likedFeature}</div>
                    <div className="text-[#CBD5E1]">Improve: {fb.improveSuggestion}</div>
                    {fb.additionalNotes && <div className="text-[#A3B3C9]">Notes: {fb.additionalNotes}</div>}
                    <div className="text-[11px] text-[#64748B]">
                      {formatDateTime(fb.createdAt)}{fb.roomCode ? ` · Room ${fb.roomCode}` : ''}
                      {fb.reviewedBy ? ` · Updated by ${fb.reviewedBy}` : ''}
                    </div>
                    <div className="flex gap-2 pt-1">
                      <input
                        type="text"
                        value={responseDrafts[fb.id] ?? fb.adminResponse ?? ''}
                        onChange={(e) => setResponseDrafts((prev) => ({ ...prev, [fb.id]: e.target.value }))}
                        placeholder="Optional internal response / note..."
                        className="flex-1 rounded border border-[#23314F] bg-[#080F1D] px-2.5 py-1.5 text-xs text-[#F8FAFC]"
                      />
                      <button
                        type="button"
                        onClick={() => updateFeedback(fb.id, { adminResponse: responseDrafts[fb.id] ?? fb.adminResponse ?? '' })}
                        className="rounded border border-[#23314F] bg-[#192A43] px-3 py-1.5 text-xs font-semibold text-[#F8FAFC] hover:border-[#20D9FF] cursor-pointer"
                      >
                        Save
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
            <PaginationBar pagination={feedbackPagination} onPage={setFeedbackPage} />
          </div>
        )}

        {/* EVENTS TAB */}
        {tab === 'events' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              <select value={eventTypeFilter} onChange={(e) => { setEventTypeFilter(e.target.value); setEventPage(1); }} className="rounded-lg border border-[#23314F] bg-[#111D32] px-3 py-1.5 text-xs text-[#F8FAFC]">
                <option value="all">All Event Types</option>
                {eventTypes.map((et) => <option key={et} value={et}>{et}</option>)}
              </select>
              <select value={eventPlatformFilter} onChange={(e) => { setEventPlatformFilter(e.target.value); setEventPage(1); }} className="rounded-lg border border-[#23314F] bg-[#111D32] px-3 py-1.5 text-xs text-[#F8FAFC]">
                <option value="all">All Platforms</option>
                <option value="web">Web</option>
                <option value="android">Android</option>
                <option value="ios">iOS</option>
              </select>
              <select value={eventStatusFilter} onChange={(e) => { setEventStatusFilter(e.target.value); setEventPage(1); }} className="rounded-lg border border-[#23314F] bg-[#111D32] px-3 py-1.5 text-xs text-[#F8FAFC]">
                <option value="all">All Statuses</option>
                <option value="ok">OK</option>
                <option value="error">Errors</option>
              </select>
              <input
                type="text"
                value={eventRoomFilter}
                onChange={(e) => { setEventRoomFilter(e.target.value.toUpperCase()); setEventPage(1); }}
                placeholder="Filter Room Code..."
                className="rounded-lg border border-[#23314F] bg-[#111D32] px-3 py-1.5 text-xs text-[#F8FAFC]"
              />
            </div>

            <div className="rounded-xl border border-[#23314F] bg-[#111D32] overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[#23314F] text-[#A3B3C9]">
                  <tr>
                    <th className="py-2.5 px-4">Time</th>
                    <th className="py-2.5 px-3">Event</th>
                    <th className="py-2.5 px-3">Room</th>
                    <th className="py-2.5 px-3">Platform / Device</th>
                    <th className="py-2.5 px-3">Region / Browser</th>
                    <th className="py-2.5 px-3">Visitor</th>
                    <th className="py-2.5 px-4">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#23314F]/60">
                  {eventsList.length === 0 ? (
                    <tr><td colSpan={7} className="py-8 text-center text-[#A3B3C9]">No events match these filters.</td></tr>
                  ) : (
                    eventsList.map((ev) => (
                      <tr key={ev.id}>
                        <td className="py-2.5 px-4 whitespace-nowrap text-[#A3B3C9]">{formatDateTime(ev.createdAt)}</td>
                        <td className="py-2.5 px-3 font-mono text-[#F8FAFC]">{ev.eventType}</td>
                        <td className="py-2.5 px-3 font-mono">
                          {ev.roomCode ? (
                            <span className={ev.isOrphanRoom ? 'text-[#FFC928]' : 'text-[#20D9FF]'}>
                              {ev.roomCode}{ev.isOrphanRoom ? ' (removed)' : ''}
                            </span>
                          ) : '—'}
                        </td>
                        <td className="py-2.5 px-3 capitalize text-[#A3B3C9]">{ev.platform} / {ev.deviceType}</td>
                        <td className="py-2.5 px-3 text-[#A3B3C9]">{ev.region} · {ev.browser}</td>
                        <td className="py-2.5 px-3 font-mono text-[#64748B]">{ev.visitorId.slice(0, 12)}</td>
                        <td className={`py-2.5 px-4 font-semibold uppercase ${ev.status === 'error' ? 'text-[#EF4444]' : 'text-[#22C55E]'}`}>{ev.status}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
              <PaginationBar pagination={eventsPagination} onPage={setEventPage} />
            </div>
          </div>
        )}

        {/* IPL DATA TAB (PRESERVED INTACT) */}
        {tab === 'ipl' && (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            <form onSubmit={submitCorrection} className="lg:col-span-5 rounded-xl border border-[#23314F] bg-[#111D32] p-5 space-y-4">
              <div className="flex items-center gap-2">
                <Database className="w-4 h-4 text-[#20D9FF]" />
                <h2 className="font-display text-base font-semibold text-[#F8FAFC]">Stage Verified IPL Data Update</h2>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-[#A3B3C9]">Entity Type</label>
                  <select value={newCorr.entityType} onChange={(e) => setNewCorr((p) => ({ ...p, entityType: e.target.value }))} className="mt-1 w-full rounded-lg border border-[#23314F] bg-[#080F1D] px-3 py-2 text-xs text-[#F8FAFC]">
                    <option value="team">Team</option>
                    <option value="squad">Squad Contract</option>
                    <option value="player">Player Profile</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs text-[#A3B3C9]">Code or Player Slug</label>
                  <input type="text" required value={newCorr.entityKey} onChange={(e) => setNewCorr((p) => ({ ...p, entityKey: e.target.value }))} placeholder="e.g. CSK or virat-kohli" className="mt-1 w-full rounded-lg border border-[#23314F] bg-[#080F1D] px-3 py-2 text-xs text-[#F8FAFC]" />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-[#A3B3C9]">Field Name</label>
                  <select value={newCorr.fieldName} onChange={(e) => setNewCorr((p) => ({ ...p, fieldName: e.target.value }))} className="mt-1 w-full rounded-lg border border-[#23314F] bg-[#080F1D] px-3 py-2 text-xs text-[#F8FAFC]">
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
                  <input type="text" required value={newCorr.newValue} onChange={(e) => setNewCorr((p) => ({ ...p, newValue: e.target.value }))} placeholder="Updated value" className="mt-1 w-full rounded-lg border border-[#23314F] bg-[#080F1D] px-3 py-2 text-xs text-[#F8FAFC]" />
                </div>
              </div>
              <div>
                <label className="block text-xs text-[#A3B3C9]">Official HTTPS Source URL</label>
                <input type="url" required value={newCorr.sourceUrl} onChange={(e) => setNewCorr((p) => ({ ...p, sourceUrl: e.target.value }))} className="mt-1 w-full rounded-lg border border-[#23314F] bg-[#080F1D] px-3 py-2 text-xs text-[#F8FAFC]" />
              </div>
              {iplMsg && <p className="text-xs text-[#20D9FF]">{iplMsg}</p>}
              <button type="submit" className="w-full rounded-lg bg-[#FFC928] px-4 py-2 text-xs font-semibold text-[#080F1D] cursor-pointer">
                Stage Update for Verification
              </button>
            </form>

            <div className="lg:col-span-7 rounded-xl border border-[#23314F] bg-[#111D32] p-5 space-y-3">
              <h2 className="font-display text-base font-semibold text-[#F8FAFC]">Verification Queue &amp; Correction History</h2>
              {corrections.length === 0 ? (
                <p className="text-xs text-[#A3B3C9]">No pending or historical corrections logged yet.</p>
              ) : (
                <div className="space-y-2.5 max-h-96 overflow-y-auto">
                  {corrections.map((c) => (
                    <div key={c.id} className="rounded-lg border border-[#23314F] bg-[#080F1D] p-3.5 text-xs flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <div className="font-semibold text-[#F8FAFC]">
                          [{c.entityType}] {c.entityKey} · {c.fieldName} → <span className="text-[#20D9FF]">{c.newValue}</span>
                        </div>
                        <div className="mt-1 text-[#A3B3C9]">Status: {c.status} · Source: {c.sourceUrl}</div>
                      </div>
                      {c.status === 'pending' && (
                        <div className="flex items-center gap-2">
                          <button type="button" onClick={() => reviewCorrection(c.id, 'approved')} className="inline-flex items-center gap-1 rounded bg-[#22C55E]/20 px-2.5 py-1 text-[#22C55E] cursor-pointer">
                            <Check className="w-3 h-3" /> Publish
                          </button>
                          <button type="button" onClick={() => reviewCorrection(c.id, 'rejected')} className="inline-flex items-center gap-1 rounded bg-[#EF4444]/20 px-2.5 py-1 text-[#EF4444] cursor-pointer">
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
      </div>
    </div>
  );
}

function MetricCard({ label, value, accent = false }: { label: string; value: string | number; accent?: boolean }) {
  return (
    <div className={`rounded-xl border p-3.5 ${accent ? 'border-[#20D9FF]/40 bg-[#111D32]' : 'border-[#23314F] bg-[#111D32]'}`}>
      <div className="text-[11px] text-[#A3B3C9]">{label}</div>
      <div className={`mt-1 font-mono text-xl font-bold tabular-nums ${accent ? 'text-[#20D9FF]' : 'text-[#F8FAFC]'}`}>
        {value}
      </div>
    </div>
  );
}

function StatRow({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="flex items-center justify-between gap-2">
      <span className="text-[#A3B3C9]">{label}</span>
      <span className="font-mono font-semibold text-[#F8FAFC] tabular-nums">{value}</span>
    </div>
  );
}

function BreakdownCard({ title, items }: { title: string; items: [string, number][] }) {
  return (
    <div className="rounded-xl border border-[#23314F] bg-[#111D32] p-4">
      <h3 className="font-display text-xs font-semibold uppercase tracking-wider text-[#F8FAFC]">{title}</h3>
      <div className="mt-3 space-y-1.5 text-xs">
        {items.length === 0 ? (
          <p className="text-[#64748B]">No data in range.</p>
        ) : (
          items.map(([k, v]) => (
            <div key={k} className="flex justify-between capitalize">
              <span className="text-[#A3B3C9]">{k}</span>
              <span className="font-mono text-[#F8FAFC] tabular-nums">{v}</span>
            </div>
          ))
        )}
      </div>
    </div>
  );
}

function EmptyChart({ text }: { text: string }) {
  return <div className="flex h-full items-center justify-center text-xs text-[#64748B]">{text}</div>;
}

function PaginationBar({ pagination, onPage }: { pagination: Pagination; onPage: (p: number) => void }) {
  if (pagination.totalPages <= 1) return null;
  return (
    <div className="flex items-center justify-between border-t border-[#23314F] px-4 py-2.5 text-xs text-[#A3B3C9]">
      <span>
        Page {pagination.page} of {pagination.totalPages} ({pagination.total} total)
      </span>
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          disabled={pagination.page <= 1}
          onClick={() => onPage(pagination.page - 1)}
          className="rounded border border-[#23314F] p-1 disabled:opacity-40 cursor-pointer"
        >
          <ChevronLeft className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          disabled={pagination.page >= pagination.totalPages}
          onClick={() => onPage(pagination.page + 1)}
          className="rounded border border-[#23314F] p-1 disabled:opacity-40 cursor-pointer"
        >
          <ChevronRight className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
}
