import {
  Check,
  ClipboardList,
  Compass,
  Copy,
  Home,
  LayoutDashboard,
  Lock,
  Menu,
  MessageSquare,
  PlusCircle,
  Send,
  Share2,
  Trophy,
  Video,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { apiRequest, buildInviteUrl } from '../lib/api.ts';
import {
  formatCountdown,
  type DugoutMeetingInfo,
  type DugoutMeetingParticipant,
  type DugoutMeetingPayload,
  type RoomChatMessage,
  type WorkspacePayload,
} from '../types/ipl.ts';
import { DugoutMeetingLobby, type LobbyJoinOptions } from './DugoutMeetingLobby.tsx';
import { ExploreIplHub, type ExploreTabKey } from './ExploreIplHub.tsx';
import {
  WebRtcDugoutRoom,
  type RtcSignalEnvelope,
  type WebRtcMeetingSession,
  type WsConnectionStatus,
} from './WebRtcDugoutRoom.tsx';
import { LeaderboardView } from './LeaderboardView.tsx';
import { PlayingXiBuilder } from './PlayingXiBuilder.tsx';
import { RoomChatPanel } from './RoomChatPanel.tsx';
import { RoomMembersPanel } from './RoomMembersPanel.tsx';
import { TournamentPredictions } from './TournamentPredictions.tsx';

export type RoomSectionKey = 'overview' | 'meet' | 'xi-builder' | 'predictions' | 'explore';

interface RoomWorkspaceProps {
  roomCode: string;
  onNavigateHome: () => void;
  onOpenCreateRoom: () => void;
  onRequireJoin: (code: string) => void;
}

const ROOM_SECTIONS: { key: RoomSectionKey; label: string; icon: typeof LayoutDashboard }[] = [
  { key: 'overview', label: 'Overview', icon: LayoutDashboard },
  { key: 'meet', label: 'Meet', icon: Video },
  { key: 'xi-builder', label: 'Playing XI', icon: ClipboardList },
  { key: 'predictions', label: 'Predictions', icon: Trophy },
];

export function RoomWorkspace({
  roomCode,
  onNavigateHome,
  onOpenCreateRoom,
  onRequireJoin,
}: RoomWorkspaceProps) {
  const [section, setSection] = useState<RoomSectionKey>('overview');
  const [overviewTab, setOverviewTab] = useState<'activity' | 'members'>('activity');
  const [predictionsTab, setPredictionsTab] = useState<'picks' | 'leaderboard'>('picks');
  const [exploreTab, setExploreTab] = useState<ExploreTabKey>('teams');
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

  // Room Chat state
  const [chatOpen, setChatOpen] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 1024 : true,
  );
  const [chatMessages, setChatMessages] = useState<RoomChatMessage[]>([]);
  const [loadingChat, setLoadingChat] = useState(false);
  const [unreadCount, setUnreadCount] = useState(0);
  const chatOpenRef = useRef(chatOpen);
  chatOpenRef.current = chatOpen;

  // Real-Time Dugout Meeting state (kept mounted across section/chat toggles so audio/video stay live)
  const [meetingState, setMeetingState] = useState<DugoutMeetingPayload | null>(null);
  const [loadingMeeting, setLoadingMeeting] = useState(false);
  const [joiningMeeting, setJoiningMeeting] = useState(false);
  const [meetingJoinError, setMeetingJoinError] = useState<string | null>(null);
  const [meetingNotice, setMeetingNotice] = useState<string | null>(null);
  const [meetingSession, setMeetingSession] = useState<WebRtcMeetingSession | null>(null);
  const [wsStatus, setWsStatus] = useState<WsConnectionStatus>('connecting');

  const wsRef = useRef<WebSocket | null>(null);
  const rtcSignalHandlerRef = useRef<((msg: RtcSignalEnvelope) => void) | null>(null);

  const sendRtcSignal = useCallback((data: Record<string, unknown>) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(data));
      return true;
    }
    return false;
  }, []);

  const registerRtcSignalHandler = useCallback(
    (handler: ((msg: RtcSignalEnvelope) => void) | null) => {
      rtcSignalHandlerRef.current = handler;
    },
    [],
  );

  const fetchMeetingState = useCallback(async () => {
    setLoadingMeeting(true);
    try {
      const data = await apiRequest<DugoutMeetingPayload>(`/api/rooms/${roomCode}/meeting`);
      setMeetingState(data);
    } catch {
      // non-fatal when room is loading or closed
    } finally {
      setLoadingMeeting(false);
    }
  }, [roomCode]);

  const handleJoinMeeting = useCallback(
    async (opts: LobbyJoinOptions) => {
      setJoiningMeeting(true);
      setMeetingJoinError(null);
      setMeetingNotice(null);
      try {
        const res = await apiRequest<{
          seatNumber: number;
          identity: string;
          meeting: DugoutMeetingInfo;
          participants: DugoutMeetingParticipant[];
          iceServers: RTCIceServer[];
          turnConfigured: boolean;
          iceTtlSeconds: number;
        }>(`/api/rooms/${roomCode}/meeting/join`, {
          method: 'POST',
          body: JSON.stringify({
            micEnabled: opts.micEnabled,
            cameraEnabled: opts.cameraEnabled,
          }),
        });
        setMeetingSession({
          seatNumber: res.seatNumber,
          identity: res.identity,
          initialMicEnabled: opts.micEnabled,
          initialCameraEnabled: opts.cameraEnabled,
          audioDeviceId: opts.audioDeviceId,
          videoDeviceId: opts.videoDeviceId,
          participants: res.participants,
          startedAt: res.meeting.startedAt,
          iceServers: res.iceServers,
          turnConfigured: res.turnConfigured,
          iceTtlSeconds: res.iceTtlSeconds,
        });
        setMeetingState((prev) =>
          prev
            ? {
                ...prev,
                meeting: res.meeting,
                participants: res.participants,
                iceServers: res.iceServers,
                turnConfigured: res.turnConfigured,
                iceTtlSeconds: res.iceTtlSeconds,
              }
            : prev,
        );
      } catch (err) {
        setMeetingJoinError(
          err instanceof Error ? err.message : 'Unable to join the Dugout meeting.',
        );
      } finally {
        setJoiningMeeting(false);
      }
    },
    [roomCode],
  );

  const handleLeaveMeeting = useCallback(
    async (reason?: string) => {
      setMeetingSession(null);
      if (reason) setMeetingNotice(reason);
      await apiRequest(`/api/rooms/${roomCode}/meeting/leave`, {
        method: 'POST',
        body: '{}',
      }).catch(() => {});
      fetchMeetingState();
    },
    [roomCode, fetchMeetingState],
  );

  const appendChatMessage = useCallback(
    (incoming: RoomChatMessage, currentMemberId?: number) => {
      setChatMessages((prev) => {
        if (prev.some((m) => m.id === incoming.id)) return prev;
        if (!chatOpenRef.current && currentMemberId && incoming.memberId !== currentMemberId) {
          setUnreadCount((c) => c + 1);
        }
        return [...prev, incoming];
      });
    },
    [],
  );

  const fetchChatHistory = useCallback(async () => {
    setLoadingChat(true);
    try {
      const data = await apiRequest<{ messages: RoomChatMessage[] }>(`/api/rooms/${roomCode}/chat`);
      setChatMessages(data.messages);
    } catch {
      setChatMessages([]);
    } finally {
      setLoadingChat(false);
    }
  }, [roomCode]);

  const fetchWorkspace = useCallback(async () => {
    try {
      const data = await apiRequest<WorkspacePayload>(`/api/rooms/${roomCode}/workspace`);
      setWorkspace(data);
      setError(null);
      if (data.room.status === 'closed') {
        setChatMessages([]);
        setUnreadCount(0);
        setShareOpen(false);
        setMeetingSession(null);
      }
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
    setChatMessages([]);
    setUnreadCount(0);
    setMeetingSession(null);
    setMeetingNotice(null);
    fetchWorkspace();
  }, [fetchWorkspace]);

  const workspaceStatus = workspace?.room.status;
  const currentMemberId = workspace?.currentMember.id;

  useEffect(() => {
    if (!workspaceStatus || workspaceStatus === 'closed') {
      setChatMessages([]);
      setUnreadCount(0);
      setMeetingSession(null);
      return;
    }
    fetchChatHistory();
    fetchMeetingState();
  }, [workspaceStatus, fetchChatHistory, fetchMeetingState]);

  // Countdown tick
  useEffect(() => {
    if (!workspace?.room.predictionLockAt) return;
    const update = () => setCountdown(formatCountdown(workspace.room.predictionLockAt).label);
    update();
    const timer = setInterval(update, 1000);
    return () => clearInterval(timer);
  }, [workspace?.room.predictionLockAt]);

  // Real-time WebSocket connection with automatic exponential-backoff reconnection
  useEffect(() => {
    if (!workspace || workspace.room.status === 'closed') {
      setWsStatus('offline');
      return;
    }

    let disposed = false;
    let reconnectTimer: number | null = null;
    let heartbeatTimer: number | null = null;
    let attempt = 0;

    const cleanupSocket = () => {
      if (heartbeatTimer !== null) {
        window.clearInterval(heartbeatTimer);
        heartbeatTimer = null;
      }
      const existing = wsRef.current;
      if (existing) {
        wsRef.current = null;
        existing.onopen = null;
        existing.onmessage = null;
        existing.onerror = null;
        existing.onclose = null;
        existing.close();
      }
    };

    const scheduleReconnect = () => {
      if (disposed || reconnectTimer !== null) return;
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        setWsStatus('offline');
        return;
      }
      setWsStatus('reconnecting');
      const delay = Math.min(15_000, 1000 * Math.pow(2, attempt));
      attempt += 1;
      reconnectTimer = window.setTimeout(() => {
        reconnectTimer = null;
        connect();
      }, delay);
    };

    const connect = () => {
      if (disposed) return;
      cleanupSocket();
      setWsStatus(attempt === 0 ? 'connecting' : 'reconnecting');

      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const wsUrl = `${proto}//${window.location.host}/ws?room=${encodeURIComponent(roomCode)}`;
      const ws = new WebSocket(wsUrl);
      wsRef.current = ws;

      ws.onopen = () => {
        if (disposed || wsRef.current !== ws) return;
        attempt = 0;
        setWsStatus('open');
        heartbeatTimer = window.setInterval(() => {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: 'ping' }));
          }
        }, 25_000);
      };

      ws.onmessage = (evt) => {
        try {
          const msg = JSON.parse(evt.data);
          if (typeof msg.event === 'string' && msg.event.startsWith('rtc:')) {
            rtcSignalHandlerRef.current?.(msg as RtcSignalEnvelope);
            return;
          }
          if (msg.event === 'presence:update' && Array.isArray(msg.payload?.onlineMemberIds)) {
            setOnlineIds(msg.payload.onlineMemberIds);
          } else if (msg.event === 'chat:message' && msg.payload) {
            appendChatMessage(msg.payload as RoomChatMessage, currentMemberId);
          } else if (msg.event === 'room:closed') {
            disposed = true;
            setChatMessages([]);
            setUnreadCount(0);
            setShareOpen(false);
            setMeetingSession(null);
            setMeetingNotice('This room was permanently closed and its Dugout meeting ended.');
            fetchWorkspace();
          } else if (msg.event === 'meeting:updated') {
            fetchMeetingState();
          } else if (msg.event === 'meeting:ended') {
            setMeetingSession(null);
            setMeetingNotice(
              msg.payload?.endedBy
                ? `The Dugout meeting was ended by ${msg.payload.endedBy}.`
                : 'The Dugout meeting has ended.',
            );
            fetchMeetingState();
          } else if (msg.event === 'meeting:participant-removed') {
            if (currentMemberId && msg.payload?.memberId === currentMemberId) {
              setMeetingSession(null);
              setMeetingNotice('You were removed from the Dugout meeting by the host.');
            }
            fetchMeetingState();
          } else if (msg.event === 'room:updated') {
            fetchWorkspace();
          } else if (msg.event === 'member:removed') {
            disposed = true;
            setMeetingSession(null);
            onRequireJoin(roomCode);
          }
        } catch {
          // ignore malformed messages
        }
      };

      ws.onerror = () => {
        // onclose will trigger reconnection
      };

      ws.onclose = (evt) => {
        if (heartbeatTimer !== null) {
          window.clearInterval(heartbeatTimer);
          heartbeatTimer = null;
        }
        if (wsRef.current === ws) wsRef.current = null;
        if (disposed) return;
        // Do not retry unauthorized/closed-room codes
        if (evt.code === 4000 || evt.code === 4001 || evt.code === 4003) {
          setWsStatus('offline');
          return;
        }
        scheduleReconnect();
      };
    };

    const handleOnline = () => {
      if (reconnectTimer !== null) {
        window.clearTimeout(reconnectTimer);
        reconnectTimer = null;
      }
      attempt = 0;
      connect();
    };
    const handleOffline = () => {
      setWsStatus('offline');
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    connect();

    return () => {
      disposed = true;
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      if (reconnectTimer !== null) window.clearTimeout(reconnectTimer);
      cleanupSocket();
    };
  }, [
    roomCode,
    Boolean(workspace),
    workspaceStatus,
    currentMemberId,
    appendChatMessage,
    fetchWorkspace,
    fetchMeetingState,
    onRequireJoin,
  ]);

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
  const inviteUrl = buildInviteUrl(room.code);

  return (
    <div className="min-h-screen bg-[#080F1D] text-[#F8FAFC] flex flex-col lg:flex-row">
      {/* Desktop Left Sidebar */}
      <aside className="hidden lg:flex lg:w-64 lg:flex-col lg:shrink-0 border-r border-[#23314F] bg-[#080F1D]">
        <div className="flex items-center justify-between border-b border-[#23314F] px-5 py-4">
          <button
            type="button"
            onClick={onNavigateHome}
            className="text-left cursor-pointer group"
          >
            <div className="font-display text-base font-bold text-[#F8FAFC] group-hover:text-[#20D9FF]">
              WICKETVERSE
            </div>
            <div className="text-[10px] font-semibold tracking-wider text-[#20D9FF]/80">
              IPL 2027 Strategy
            </div>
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
                <span className="truncate flex-1 text-left">{item.label}</span>
                {item.key === 'meet' &&
                  ((meetingSession !== null) ||
                    (meetingState?.meeting?.status === 'active' &&
                      (meetingState.participants.length ?? 0) > 0)) && (
                    <span className="rounded bg-[#22C55E]/20 px-1.5 py-0.5 font-mono text-[10px] font-bold text-[#22C55E] tabular-nums">
                      {meetingSession ? 'LIVE' : `${meetingState?.participants.length ?? 0}`}
                    </span>
                  )}
              </button>
            );
          })}

          {room.status !== 'closed' && (
            <button
              type="button"
              onClick={() => {
                setChatOpen((v) => {
                  const next = !v;
                  if (next) setUnreadCount(0);
                  return next;
                });
              }}
              className={`flex w-full items-center gap-3 rounded-lg px-3.5 py-2.5 text-sm font-medium transition-colors cursor-pointer ${
                chatOpen
                  ? 'bg-[#192A43]/70 text-[#20D9FF]'
                  : 'text-[#A3B3C9] hover:bg-[#111D32] hover:text-[#F8FAFC]'
              }`}
            >
              <MessageSquare className="w-4 h-4 shrink-0" />
              <span className="truncate flex-1 text-left">Chat</span>
              {!chatOpen && unreadCount > 0 && (
                <span className="inline-flex min-w-[18px] items-center justify-center rounded-full bg-[#22C55E] px-1.5 py-0.5 font-mono text-[10px] font-bold text-[#080F1D]">
                  {unreadCount > 99 ? '99+' : unreadCount}
                </span>
              )}
            </button>
          )}

          <div className="my-3 border-t border-[#23314F]" />

          <button
            type="button"
            onClick={() => {
              setSection('explore');
              setSelectedTeamCode(null);
              setSelectedPlayerSlug(null);
            }}
            className={`flex w-full items-center gap-3 rounded-lg px-3.5 py-2.5 text-sm font-medium transition-colors cursor-pointer ${
              section === 'explore'
                ? 'bg-[#192A43] text-[#20D9FF]'
                : 'text-[#A3B3C9] hover:bg-[#111D32] hover:text-[#F8FAFC]'
            }`}
          >
            <Compass className="w-4 h-4 shrink-0" />
            <span className="truncate flex-1 text-left">Explore IPL</span>
          </button>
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
            <Home className="w-3.5 h-3.5" /> Public Home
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
                  {meetingState?.meeting?.status === 'active' &&
                    meetingState.participants.length > 0 && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="text-[#20D9FF]">
                          {meetingState.participants.length} in Meet
                        </span>
                      </>
                    )}
                  <span aria-hidden="true">·</span>
                  <span>Lock: {countdown}</span>
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {room.status !== 'closed' && (
                <button
                  type="button"
                  onClick={() => {
                    setChatOpen((v) => {
                      const next = !v;
                      if (next) setUnreadCount(0);
                      return next;
                    });
                  }}
                  className={`relative inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold transition-colors cursor-pointer ${
                    chatOpen
                      ? 'border-[#20D9FF] bg-[#192A43] text-[#20D9FF]'
                      : 'border-[#23314F] bg-[#111D32] text-[#F8FAFC] hover:border-[#20D9FF]'
                  }`}
                >
                  <MessageSquare className="w-3.5 h-3.5" />
                  <span>Chat</span>
                  {!chatOpen && unreadCount > 0 && (
                    <span className="ml-0.5 inline-flex min-w-[18px] items-center justify-center rounded-full bg-[#22C55E] px-1.5 py-0.5 font-mono text-[10px] font-bold text-[#080F1D]">
                      {unreadCount > 99 ? '99+' : unreadCount}
                    </span>
                  )}
                </button>
              )}

              {room.status !== 'closed' && (
                <button
                  type="button"
                  onClick={() => setShareOpen((v) => !v)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#FFC928] px-3.5 py-2 text-xs font-semibold text-[#080F1D] hover:bg-[#ffd552] cursor-pointer"
                >
                  <Share2 className="w-3.5 h-3.5" />
                  Share
                </button>
              )}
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
              <button
                type="button"
                onClick={() => {
                  setSection('explore');
                  setMobileMenuOpen(false);
                }}
                className={`flex items-center gap-2 rounded-lg px-3 py-2 text-xs font-medium cursor-pointer ${
                  section === 'explore'
                    ? 'bg-[#192A43] text-[#20D9FF]'
                    : 'bg-[#111D32] text-[#A3B3C9]'
                }`}
              >
                <Compass className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">Explore IPL</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  onNavigateHome();
                }}
                className="flex items-center gap-2 rounded-lg bg-[#111D32] px-3 py-2 text-xs font-medium text-[#A3B3C9] cursor-pointer"
              >
                <Home className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">Public Home</span>
              </button>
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
                    `Join "${room.name}" on WICKETVERSE!\nRoom ID: ${room.code}\n${inviteUrl}?utm_source=whatsapp`,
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
                  )}&text=${encodeURIComponent(`Join "${room.name}" on WICKETVERSE! Room ID: ${room.code}`)}`}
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
        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1240px] w-full mx-auto space-y-6">
          {room.status === 'closed' && (
            <div className="rounded-xl border border-[#EF4444]/50 bg-[#EF4444]/10 p-5 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-start gap-3">
                <Lock className="w-5 h-5 text-[#EF4444] shrink-0 mt-0.5" />
                <div>
                  <h2 className="font-display text-base font-bold text-[#F8FAFC]">
                    This Room Is Permanently Closed (Read-Only)
                  </h2>
                  <p className="mt-1 text-xs text-[#A3B3C9]">
                    Closed rooms cannot be reopened, joined, or edited, and all room chat messages &amp; voice notes have been permanently deleted. Create a new room to play again.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onOpenCreateRoom}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#FFC928] px-4 py-2 text-xs font-bold text-[#080F1D] hover:bg-[#ffd552] shrink-0 cursor-pointer"
              >
                <PlusCircle className="w-4 h-4" />
                Create New Room
              </button>
            </div>
          )}

          {section === 'overview' && (
            <div className="space-y-6">
              <div className="rounded-xl border border-[#23314F] bg-[#111D32] p-6">
                <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <div className="font-mono text-xs text-[#20D9FF]">
                      Room {room.code} · {room.status === 'closed' ? 'PERMANENTLY CLOSED' : room.status.toUpperCase()}
                    </div>
                    <h1 className="mt-1 font-display text-2xl font-bold text-[#F8FAFC]">
                      {room.name}
                    </h1>
                    {room.description && (
                      <p className="mt-1 text-sm text-[#A3B3C9]">{room.description}</p>
                    )}
                  </div>
                  {room.status !== 'closed' && (
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setMeetingNotice(null);
                          setSection('meet');
                        }}
                        className="inline-flex items-center gap-2 whitespace-nowrap rounded-lg border border-[#20D9FF]/60 bg-[#168BFF]/20 px-4 py-2 text-xs font-semibold text-[#20D9FF] hover:bg-[#168BFF]/30 cursor-pointer"
                      >
                        <Video className="w-4 h-4" />
                        {meetingSession
                          ? 'Return to Meet Room'
                          : meetingState?.meeting?.status === 'active' &&
                              meetingState.participants.length > 0
                            ? `Enter Meet Room (${meetingState.participants.length} in call)`
                            : 'Enter Meet Room'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setShareOpen(true)}
                        className="inline-flex items-center gap-2 whitespace-nowrap rounded-lg bg-[#FFC928] px-4 py-2 text-xs font-semibold text-[#080F1D] cursor-pointer"
                      >
                        <Share2 className="w-4 h-4" /> Invite Friends
                      </button>
                    </div>
                  )}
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

              {/* Clean Sub-View Tabs: Activity & Members */}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="inline-flex rounded-lg border border-[#23314F] bg-[#111D32] p-1">
                  <button
                    type="button"
                    onClick={() => setOverviewTab('activity')}
                    className={`rounded-md px-3.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                      overviewTab === 'activity'
                        ? 'bg-[#168BFF] text-[#F8FAFC]'
                        : 'text-[#A3B3C9] hover:text-[#F8FAFC]'
                    }`}
                  >
                    Activity
                  </button>
                  <button
                    type="button"
                    onClick={() => setOverviewTab('members')}
                    className={`rounded-md px-3.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer tabular-nums ${
                      overviewTab === 'members'
                        ? 'bg-[#168BFF] text-[#F8FAFC]'
                        : 'text-[#A3B3C9] hover:text-[#F8FAFC]'
                    }`}
                  >
                    Members ({membersWithLivePresence.length})
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-2 text-xs text-[#A3B3C9]">
                  <button
                    type="button"
                    onClick={() => setSection('xi-builder')}
                    className="rounded-lg border border-[#23314F] bg-[#111D32] px-3 py-1.5 font-medium text-[#F8FAFC] hover:border-[#20D9FF] cursor-pointer"
                  >
                    Playing XI ({workspace.myXis.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setSection('predictions')}
                    className="rounded-lg border border-[#23314F] bg-[#111D32] px-3 py-1.5 font-medium text-[#F8FAFC] hover:border-[#20D9FF] cursor-pointer"
                  >
                    Predictions ({workspace.myPredictions.length}/12)
                  </button>
                </div>
              </div>

              {overviewTab === 'activity' ? (
                <section className="rounded-xl border border-[#23314F] bg-[#111D32] p-5">
                  <h2 className="font-display text-base font-semibold text-[#F8FAFC]">
                    Recent Activity
                  </h2>
                  <div className="mt-3 space-y-2">
                    {workspace.activities.length === 0 ? (
                      <p className="text-xs text-[#A3B3C9]">No recent room activity yet.</p>
                    ) : (
                      workspace.activities.map((act) => (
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
                      ))
                    )}
                  </div>
                </section>
              ) : (
                <RoomMembersPanel
                  room={room}
                  currentMember={currentMember}
                  members={membersWithLivePresence}
                  onRefreshWorkspace={fetchWorkspace}
                  onOpenCreateRoom={onOpenCreateRoom}
                />
              )}
            </div>
          )}

          {section === 'meet' && !meetingSession && (
            <div className="space-y-3">
              {meetingNotice && (
                <div className="flex items-center justify-between gap-3 rounded-xl border border-[#20D9FF]/40 bg-[#168BFF]/10 px-4 py-2.5 text-xs text-[#E0F2FE]">
                  <span>{meetingNotice}</span>
                  <button
                    type="button"
                    onClick={() => setMeetingNotice(null)}
                    className="text-[#93C5FD] hover:text-[#F8FAFC] cursor-pointer"
                    aria-label="Dismiss notice"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              )}
              <DugoutMeetingLobby
                roomCode={room.code}
                roomName={room.name}
                currentMember={currentMember}
                meetingState={meetingState}
                loading={loadingMeeting}
                joining={joiningMeeting}
                joinError={meetingJoinError}
                onRefresh={fetchMeetingState}
                onJoin={handleJoinMeeting}
              />
            </div>
          )}

          {/* Persistent native WebRTC Meeting Session (never unmounts when chatting or browsing!) */}
          {meetingSession && room.status !== 'closed' && (
            <WebRtcDugoutRoom
              roomCode={room.code}
              roomName={room.name}
              currentMember={currentMember}
              session={meetingSession}
              serverParticipants={meetingState?.participants ?? meetingSession.participants}
              wsStatus={wsStatus}
              sendSignal={sendRtcSignal}
              registerSignalHandler={registerRtcSignalHandler}
              unreadChatCount={unreadCount}
              isChatOpen={chatOpen}
              isMinimized={section !== 'meet'}
              onExpand={() => setSection('meet')}
              onMinimize={() => setSection('overview')}
              onToggleChat={() => {
                setChatOpen((v) => {
                  const next = !v;
                  if (next) setUnreadCount(0);
                  return next;
                });
              }}
              onLeave={(reason) => handleLeaveMeeting(reason)}
              onMeetingEndedByHost={(reason) => {
                setMeetingSession(null);
                setMeetingNotice(reason || 'The Dugout meeting has ended.');
                fetchMeetingState();
              }}
              onRefreshMeetingState={fetchMeetingState}
            />
          )}

          {section === 'explore' && (
            <ExploreIplHub
              embedded
              activeTab={exploreTab}
              selectedTeamCode={selectedTeamCode}
              selectedPlayerSlug={selectedPlayerSlug}
              onChangeTab={(tab) => {
                setExploreTab(tab);
                setSelectedTeamCode(null);
                setSelectedPlayerSlug(null);
              }}
              onSelectTeam={setSelectedTeamCode}
              onSelectPlayer={(slug) => {
                setSelectedPlayerSlug(slug);
                if (slug) setExploreTab('players');
              }}
            />
          )}

          {section === 'xi-builder' && (
            <PlayingXiBuilder
              roomCode={room.code}
              isRoomClosed={room.status === 'closed'}
              myXis={workspace.myXis}
              sharedXis={workspace.sharedXis}
              onRefreshWorkspace={fetchWorkspace}
            />
          )}

          {section === 'predictions' && (
            <div className="space-y-5">
              <div className="inline-flex rounded-lg border border-[#23314F] bg-[#111D32] p-1">
                <button
                  type="button"
                  onClick={() => setPredictionsTab('picks')}
                  className={`rounded-md px-4 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                    predictionsTab === 'picks'
                      ? 'bg-[#168BFF] text-[#F8FAFC]'
                      : 'text-[#A3B3C9] hover:text-[#F8FAFC]'
                  }`}
                >
                  My Picks
                </button>
                <button
                  type="button"
                  onClick={() => setPredictionsTab('leaderboard')}
                  className={`rounded-md px-4 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                    predictionsTab === 'leaderboard'
                      ? 'bg-[#168BFF] text-[#F8FAFC]'
                      : 'text-[#A3B3C9] hover:text-[#F8FAFC]'
                  }`}
                >
                  Leaderboard
                </button>
              </div>

              {predictionsTab === 'picks' ? (
                <TournamentPredictions
                  roomCode={room.code}
                  isRoomClosed={room.status === 'closed'}
                  predictionLockAt={room.predictionLockAt}
                  isPredictionLocked={Boolean(room.isPredictionLocked)}
                  myPredictions={workspace.myPredictions}
                  roomPredictions={workspace.roomPredictions}
                  onRefreshWorkspace={fetchWorkspace}
                />
              ) : (
                <LeaderboardView
                  preSeasonMessage={workspace.leaderboard.preSeasonMessage}
                  standings={workspace.leaderboard.standings}
                />
              )}
            </div>
          )}
        </main>
      </div>

      {/* Collapsible Side Room Chat Panel */}
      <RoomChatPanel
        roomCode={room.code}
        roomName={room.name}
        roomStatus={room.status}
        currentMemberId={currentMember.id}
        onlineCount={onlineCount}
        messages={chatMessages}
        loadingHistory={loadingChat}
        isOpen={chatOpen && room.status !== 'closed'}
        onClose={() => setChatOpen(false)}
        onMessageCreated={(m) => appendChatMessage(m, currentMember.id)}
      />

      {/* Compact Mobile Bottom Navigation Bar (5 core Dugout actions) */}
      <nav
        className="fixed bottom-0 inset-x-0 z-30 flex lg:hidden items-center justify-around border-t border-[#23314F] bg-[#080F1D]/95 px-2 py-2 backdrop-blur-md"
        aria-label="Mobile Room Bar"
      >
        {(
          [
            { key: 'overview', label: 'Overview', icon: LayoutDashboard },
            { key: 'meet', label: 'Meet', icon: Video },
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

        {room.status !== 'closed' && (
          <button
            type="button"
            onClick={() => {
              setChatOpen(true);
              setUnreadCount(0);
            }}
            className={`relative flex flex-col items-center gap-0.5 rounded-lg px-2.5 py-1 text-[11px] font-medium cursor-pointer ${
              chatOpen ? 'text-[#20D9FF]' : 'text-[#A3B3C9]'
            }`}
          >
            <MessageSquare className="w-4 h-4" />
            <span>Chat</span>
            {!chatOpen && unreadCount > 0 && (
              <span className="absolute -top-0.5 right-0.5 inline-flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[#22C55E] px-1 font-mono text-[9px] font-bold text-[#080F1D]">
                {unreadCount > 9 ? '9+' : unreadCount}
              </span>
            )}
          </button>
        )}

        {(
          [
            { key: 'xi-builder', label: 'XI', icon: ClipboardList },
            { key: 'predictions', label: 'Picks', icon: Trophy },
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
