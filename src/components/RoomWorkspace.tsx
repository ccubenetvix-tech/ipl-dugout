import {
  Award,
  BarChart3,
  Check,
  ClipboardList,
  Copy,
  Home,
  LayoutDashboard,
  Menu,
  Send,
  Share2,
  Shield,
  Trophy,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { apiRequest } from '../lib/api.ts';
import { formatCountdown, type WorkspacePayload } from '../types/ipl.ts';
import { LeaderboardView } from './LeaderboardView.tsx';
import { PlayersExplorer } from './PlayersExplorer.tsx';
import { PlayingXiBuilder } from './PlayingXiBuilder.tsx';
import { RoomMembersPanel } from './RoomMembersPanel.tsx';
import { StatsExplorer } from './StatsExplorer.tsx';
import { TeamsExplorer } from './TeamsExplorer.tsx';
import { TournamentPredictions } from './TournamentPredictions.tsx';

export type RoomSectionKey =
  | 'overview'
  | 'teams'
  | 'players'
  | 'stats'
  | 'xi-builder'
  | 'predictions'
  | 'leaderboard'
  | 'members';

interface RoomWorkspaceProps {
  roomCode: string;
  onNavigateHome: () => void;
  onRequireJoin: (code: string) => void;
}

const ROOM_SECTIONS: { key: RoomSectionKey; label: string; icon: typeof LayoutDashboard }[] = [
  { key: 'overview', label: 'Overview', icon: LayoutDashboard },
  { key: 'teams', label: 'IPL Teams', icon: Shield },
  { key: 'players', label: 'Players', icon: UserCheck },
  { key: 'stats', label: 'Player Statistics', icon: BarChart3 },
  { key: 'xi-builder', label: 'Playing XI Builder', icon: ClipboardList },
  { key: 'predictions', label: 'Predictions', icon: Trophy },
  { key: 'leaderboard', label: 'Leaderboard', icon: Award },
  { key: 'members', label: 'Room Members', icon: Users },
];

export function RoomWorkspace({
  roomCode,
  onNavigateHome,
  onRequireJoin,
}: RoomWorkspaceProps) {
  const [section, setSection] = useState<RoomSectionKey>('overview');
  const [workspace, setWorkspace] = useState<WorkspacePayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedTeamCode, setSelectedTeamCode] = useState<string | null>(null);
  const [selectedPlayerSlug, setSelectedPlayerSlug] = useState<string | null>(null);
  const [onlineIds, setOnlineIds] = useState<number[]>([]);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [copiedId, setCopiedId] = useState(false);
  const [countdown, setCountdown] = useState('');

  const fetchWorkspace = useCallback(async () => {
    try {
      const data = await apiRequest<WorkspacePayload>(`/api/rooms/${roomCode}/workspace`);
      setWorkspace(data);
      setError(null);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to open room.';
      if (msg.toLowerCase().includes('session') || msg.toLowerCase().includes('active')) {
        onRequireJoin(roomCode);
        return;
      }
      setError(msg);
    } finally {
      setLoading(false);
    }
  }, [roomCode, onRequireJoin]);

  useEffect(() => {
    setLoading(true);
    fetchWorkspace();
  }, [fetchWorkspace]);

  // Countdown tick
  useEffect(() => {
    if (!workspace?.room.predictionLockAt) return;
    const update = () => setCountdown(formatCountdown(workspace.room.predictionLockAt).label);
    update();
    const timer = setInterval(update, 1000);
    return () => clearInterval(timer);
  }, [workspace?.room.predictionLockAt]);

  // Real-time WebSocket presence connection
  useEffect(() => {
    if (!workspace) return;
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${proto}//${window.location.host}/ws?room=${encodeURIComponent(roomCode)}`;
    const ws = new WebSocket(wsUrl);

    const heartbeat = setInterval(() => {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: 'ping' }));
      }
    }, 25000);

    ws.onmessage = (evt) => {
      try {
        const msg = JSON.parse(evt.data);
        if (msg.event === 'presence:update' && Array.isArray(msg.payload?.onlineMemberIds)) {
          setOnlineIds(msg.payload.onlineMemberIds);
        } else if (msg.event === 'room:updated') {
          fetchWorkspace();
        } else if (msg.event === 'member:removed') {
          onRequireJoin(roomCode);
        }
      } catch {
        // ignore
      }
    };

    return () => {
      clearInterval(heartbeat);
      ws.close();
    };
  }, [roomCode, Boolean(workspace), fetchWorkspace, onRequireJoin]);

  const membersWithLivePresence = useMemo(() => {
    if (!workspace) return [];
    const set = new Set(onlineIds);
    return workspace.members.map((m) => ({
      ...m,
      isOnline: set.size > 0 ? set.has(m.id) || m.id === workspace.currentMember.id : m.isOnline,
    }));
  }, [workspace, onlineIds]);

  const onlineCount = useMemo(
    () => membersWithLivePresence.filter((m) => m.isOnline).length,
    [membersWithLivePresence],
  );

  const copyRoomId = async () => {
    try {
      await navigator.clipboard.writeText(roomCode);
      setCopiedId(true);
      setTimeout(() => setCopiedId(false), 1600);
    } catch {
      // ignore
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-[#080F1D] p-6">
        <div className="mx-auto max-w-6xl space-y-4">
          <div className="h-14 animate-pulse rounded-xl bg-[#111D32]" />
          <div className="h-96 animate-pulse rounded-xl bg-[#111D32]" />
        </div>
      </div>
    );
  }

  if (error || !workspace) {
    return (
      <div className="min-h-screen bg-[#080F1D] flex items-center justify-center p-4">
        <div className="w-full max-w-md rounded-xl border border-[#23314F] bg-[#111D32] p-6 text-center">
          <h1 className="font-display text-xl font-bold text-[#F8FAFC]">Room Unavailable</h1>
          <p className="mt-2 text-sm text-[#EF4444]">{error || 'Unable to load workspace.'}</p>
          <button
            type="button"
            onClick={onNavigateHome}
            className="mt-5 rounded-lg bg-[#FFC928] px-4 py-2 text-sm font-semibold text-[#080F1D] cursor-pointer"
          >
            Back to Homepage
          </button>
        </div>
      </div>
    );
  }

  const { room, currentMember } = workspace;
  const inviteUrl = `${window.location.origin}/join/${room.code}`;

  return (
    <div className="min-h-screen bg-[#080F1D] text-[#F8FAFC] flex flex-col lg:flex-row">
      {/* Desktop Left Sidebar */}
      <aside className="hidden lg:flex lg:w-64 lg:flex-col lg:shrink-0 border-r border-[#23314F] bg-[#080F1D]">
        <div className="flex items-center justify-between border-b border-[#23314F] px-5 py-4">
          <button
            type="button"
            onClick={onNavigateHome}
            className="font-display text-base font-bold text-[#F8FAFC] hover:text-[#20D9FF] cursor-pointer"
          >
            IPL Dugout 2027
          </button>
        </div>

        <nav className="flex-1 space-y-1 p-3" aria-label="Room Sections">
          {ROOM_SECTIONS.map((item) => {
            const Icon = item.icon;
            const active = section === item.key;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => {
                  setSection(item.key);
                  setSelectedTeamCode(null);
                  setSelectedPlayerSlug(null);
                }}
                className={`flex w-full items-center gap-3 rounded-lg px-3.5 py-2.5 text-sm font-medium transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#192A43] text-[#20D9FF]'
                    : 'text-[#A3B3C9] hover:bg-[#111D32] hover:text-[#F8FAFC]'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="border-t border-[#23314F] p-4 space-y-2 text-xs">
          <div className="font-semibold text-[#F8FAFC] truncate">{currentMember.displayName}</div>
          <div className="text-[#A3B3C9]">
            {currentMember.role === 'host' ? 'Room Host' : 'Room Member'} · {room.code}
          </div>
          <button
            type="button"
            onClick={onNavigateHome}
            className="mt-2 inline-flex items-center gap-1.5 text-[#20D9FF] hover:underline cursor-pointer"
          >
            <Home className="w-3.5 h-3.5" /> Public Homepage
          </button>
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex-1 flex flex-col min-w-0 pb-20 lg:pb-0">
        {/* Room Header */}
        <header className="sticky top-0 z-30 border-b border-[#23314F] bg-[#080F1D]/95 backdrop-blur-md px-4 py-3 sm:px-6">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={() => setMobileMenuOpen((v) => !v)}
                className="lg:hidden rounded-lg border border-[#23314F] bg-[#111D32] p-2 text-[#F8FAFC] cursor-pointer"
                aria-label="Open room navigation"
              >
                {mobileMenuOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
              </button>
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <h2 className="font-display text-base font-bold text-[#F8FAFC] truncate sm:text-lg">
                    {room.name}
                  </h2>
                  <button
                    type="button"
                    onClick={copyRoomId}
                    className="inline-flex items-center gap-1 rounded border border-[#23314F] bg-[#111D32] px-2 py-0.5 font-mono text-xs text-[#20D9FF] hover:border-[#20D9FF] cursor-pointer shrink-0"
                    title="Copy Room ID"
                  >
                    {room.code}
                    {copiedId ? <Check className="w-3 h-3 text-[#22C55E]" /> : <Copy className="w-3 h-3" />}
                  </button>
                </div>
                <div className="hidden sm:flex items-center gap-2 text-xs text-[#A3B3C9] tabular-nums">
                  <span>
                    Members {membersWithLivePresence.length} of {room.maxMembers}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="text-[#22C55E]">{onlineCount} online</span>
                  <span aria-hidden="true">·</span>
                  <span>Lock: {countdown}</span>
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setShareOpen((v) => !v)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#FFC928] px-3.5 py-2 text-xs font-semibold text-[#080F1D] hover:bg-[#ffd552] cursor-pointer"
              >
                <Share2 className="w-3.5 h-3.5" />
                Share
              </button>
            </div>
          </div>

          {/* Mobile Drawer */}
          {mobileMenuOpen && (
            <div className="mt-3 grid grid-cols-2 gap-1.5 border-t border-[#23314F] pt-3 lg:hidden">
              {ROOM_SECTIONS.map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => {
                      setSection(item.key);
                      setMobileMenuOpen(false);
                    }}
                    className={`flex items-center gap-2 rounded-lg px-3 py-2 text-xs font-medium cursor-pointer ${
                      section === item.key
                        ? 'bg-[#192A43] text-[#20D9FF]'
                        : 'bg-[#111D32] text-[#A3B3C9]'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">{item.label}</span>
                  </button>
                );
              })}
            </div>
          )}

          {/* Share Dropdown */}
          {shareOpen && (
            <div className="mt-3 rounded-xl border border-[#23314F] bg-[#111D32] p-4 flex flex-wrap items-center justify-between gap-3">
              <div className="text-xs">
                <span className="text-[#A3B3C9]">Invite Link: </span>
                <span className="font-mono text-[#F8FAFC] break-all">{inviteUrl}</span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={async () => {
                    await navigator.clipboard.writeText(inviteUrl).catch(() => {});
                    setShareOpen(false);
                  }}
                  className="rounded-lg border border-[#23314F] bg-[#192A43] px-3 py-1.5 text-xs font-medium text-[#F8FAFC] cursor-pointer"
                >
                  Copy Link
                </button>
                <a
                  href={`https://wa.me/?text=${encodeURIComponent(
                    `Join "${room.name}" on IPL Dugout 2027!\nRoom ID: ${room.code}\n${inviteUrl}?utm_source=whatsapp`,
                  )}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="rounded-lg border border-[#22C55E]/40 bg-[#22C55E]/10 px-3 py-1.5 text-xs font-medium text-[#22C55E]"
                >
                  WhatsApp
                </a>
                <a
                  href={`https://t.me/share/url?url=${encodeURIComponent(
                    `${inviteUrl}?utm_source=telegram`,
                  )}&text=${encodeURIComponent(`Join "${room.name}" on IPL Dugout 2027! Room ID: ${room.code}`)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 rounded-lg border border-[#20D9FF]/40 bg-[#20D9FF]/10 px-3 py-1.5 text-xs font-medium text-[#20D9FF]"
                >
                  <Send className="w-3 h-3" /> Telegram
                </a>
              </div>
            </div>
          )}
        </header>

        {/* Main Workspace Content */}
        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1240px] w-full mx-auto">
          {section === 'overview' && (
            <div className="space-y-6">
              <div className="rounded-xl border border-[#23314F] bg-[#111D32] p-6">
                <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <div className="font-mono text-xs text-[#20D9FF]">
                      Room {room.code} · {room.status.toUpperCase()}
                    </div>
                    <h1 className="mt-1 font-display text-2xl font-bold text-[#F8FAFC]">
                      {room.name}
                    </h1>
                    {room.description && (
                      <p className="mt-1 text-sm text-[#A3B3C9]">{room.description}</p>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => setShareOpen(true)}
                      className="inline-flex items-center gap-2 rounded-lg bg-[#FFC928] px-4 py-2 text-xs font-semibold text-[#080F1D] cursor-pointer"
                    >
                      <Share2 className="w-4 h-4" /> Invite Friends
                    </button>
                  </div>
                </div>

                <div className="mt-6 grid grid-cols-2 gap-4 border-t border-[#23314F] pt-5 sm:grid-cols-4">
                  <div>
                    <div className="text-xs text-[#A3B3C9]">Members</div>
                    <div className="mt-1 font-mono text-xl font-bold text-[#F8FAFC] tabular-nums">
                      {membersWithLivePresence.length} of {room.maxMembers}
                    </div>
                  </div>
                  <div>
                    <div className="text-xs text-[#A3B3C9]">Online Now</div>
                    <div className="mt-1 font-mono text-xl font-bold text-[#22C55E] tabular-nums">
                      {onlineCount}
                    </div>
                  </div>
                  <div>
                    <div className="text-xs text-[#A3B3C9]">Your Predictions</div>
                    <div className="mt-1 font-mono text-xl font-bold text-[#20D9FF] tabular-nums">
                      {workspace.myPredictions.length} / 12
                    </div>
                  </div>
                  <div>
                    <div className="text-xs text-[#A3B3C9]">Prediction Lock</div>
                    <div className="mt-1 font-mono text-sm font-bold text-[#FFC928] tabular-nums">
                      {countdown}
                    </div>
                  </div>
                </div>
              </div>

              {/* Quick Navigation Cards */}
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {[
                  {
                    key: 'xi-builder' as RoomSectionKey,
                    title: 'Playing XI Builder',
                    desc: `${workspace.myXis.length} saved · ${workspace.sharedXis.length} shared in room`,
                  },
                  {
                    key: 'predictions' as RoomSectionKey,
                    title: 'Tournament Predictions',
                    desc: `${workspace.myPredictions.length} of 12 categories picked`,
                  },
                  {
                    key: 'teams' as RoomSectionKey,
                    title: 'Centralized IPL Teams',
                    desc: 'All 10 franchises, coaches & 2027 squads',
                  },
                  {
                    key: 'players' as RoomSectionKey,
                    title: 'Player Profiles',
                    desc: 'Search IPL stats, roles & last 5 matches',
                  },
                  {
                    key: 'stats' as RoomSectionKey,
                    title: 'IPL Statistics (2008–2027)',
                    desc: 'Orange Cap, Purple Cap & boundary leaders',
                  },
                  {
                    key: 'members' as RoomSectionKey,
                    title: 'Room Members & Controls',
                    desc: 'Presence roster & host management',
                  },
                ].map((card) => (
                  <button
                    key={card.key}
                    type="button"
                    onClick={() => setSection(card.key)}
                    className="rounded-xl border border-[#23314F] bg-[#111D32] p-5 text-left hover:border-[#20D9FF] transition-colors cursor-pointer"
                  >
                    <div className="font-display text-base font-bold text-[#F8FAFC]">
                      {card.title}
                    </div>
                    <div className="mt-1 text-xs text-[#A3B3C9]">{card.desc}</div>
                    <div className="mt-3 text-xs font-medium text-[#20D9FF]">Open section →</div>
                  </button>
                ))}
              </div>

              {/* Recent Room Activity */}
              <section className="rounded-xl border border-[#23314F] bg-[#111D32] p-5">
                <h2 className="font-display text-base font-semibold text-[#F8FAFC]">
                  Room Activity
                </h2>
                <div className="mt-3 space-y-2">
                  {workspace.activities.map((act) => (
                    <div
                      key={act.id}
                      className="flex items-center justify-between gap-3 border-b border-[#23314F]/60 pb-2 text-xs last:border-b-0 last:pb-0"
                    >
                      <span className="text-[#F8FAFC]">{act.summary}</span>
                      <span className="font-mono text-[#A3B3C9] shrink-0">
                        {new Date(act.createdAt).toLocaleTimeString([], {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </span>
                    </div>
                  ))}
                </div>
              </section>
            </div>
          )}

          {section === 'teams' && (
            <TeamsExplorer
              selectedTeamCode={selectedTeamCode}
              onSelectTeam={setSelectedTeamCode}
              onSelectPlayer={(slug) => {
                setSelectedPlayerSlug(slug);
                setSection('players');
              }}
            />
          )}

          {section === 'players' && (
            <PlayersExplorer
              selectedPlayerSlug={selectedPlayerSlug}
              onSelectPlayer={setSelectedPlayerSlug}
            />
          )}

          {section === 'stats' && (
            <StatsExplorer
              onSelectPlayer={(slug) => {
                setSelectedPlayerSlug(slug);
                setSection('players');
              }}
            />
          )}

          {section === 'xi-builder' && (
            <PlayingXiBuilder
              roomCode={room.code}
              myXis={workspace.myXis}
              sharedXis={workspace.sharedXis}
              onRefreshWorkspace={fetchWorkspace}
            />
          )}

          {section === 'predictions' && (
            <TournamentPredictions
              roomCode={room.code}
              predictionLockAt={room.predictionLockAt}
              isPredictionLocked={Boolean(room.isPredictionLocked)}
              myPredictions={workspace.myPredictions}
              roomPredictions={workspace.roomPredictions}
              onRefreshWorkspace={fetchWorkspace}
            />
          )}

          {section === 'leaderboard' && (
            <LeaderboardView
              preSeasonMessage={workspace.leaderboard.preSeasonMessage}
              standings={workspace.leaderboard.standings}
            />
          )}

          {section === 'members' && (
            <RoomMembersPanel
              room={room}
              currentMember={currentMember}
              members={membersWithLivePresence}
              onRefreshWorkspace={fetchWorkspace}
            />
          )}
        </main>
      </div>

      {/* Compact Mobile Bottom Navigation Bar */}
      <nav
        className="fixed bottom-0 inset-x-0 z-30 flex lg:hidden items-center justify-around border-t border-[#23314F] bg-[#080F1D]/95 px-2 py-2 backdrop-blur-md"
        aria-label="Mobile Room Bar"
      >
        {(
          [
            { key: 'overview', label: 'Home', icon: LayoutDashboard },
            { key: 'teams', label: 'Teams', icon: Shield },
            { key: 'xi-builder', label: 'XI', icon: ClipboardList },
            { key: 'predictions', label: 'Picks', icon: Trophy },
            { key: 'members', label: 'Room', icon: Users },
          ] as const
        ).map((item) => {
          const Icon = item.icon;
          const active = section === item.key;
          return (
            <button
              key={item.key}
              type="button"
              onClick={() => setSection(item.key)}
              className={`flex flex-col items-center gap-0.5 rounded-lg px-2.5 py-1 text-[11px] font-medium cursor-pointer ${
                active ? 'text-[#20D9FF]' : 'text-[#A3B3C9]'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
}
