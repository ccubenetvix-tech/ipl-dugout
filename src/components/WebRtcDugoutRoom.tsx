import {
  AlertTriangle,
  Camera,
  CameraOff,
  Check,
  Crown,
  ExternalLink,
  Loader2,
  Maximize2,
  MessageSquare,
  Mic,
  MicOff,
  Minimize2,
  MonitorOff,
  MonitorUp,
  PhoneOff,
  Power,
  RefreshCw,
  Settings,
  Smile,
  UserMinus,
  UserPlus,
  Users,
  Volume2,
  WifiOff,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { apiRequest, buildInviteUrl } from '../lib/api.ts';
import { isRunningInIframe } from '../lib/media.ts';
import {
  useDugoutWebRtc,
  type RtcSignalEnvelope,
  type WebRtcMeetingSession,
  type WsConnectionStatus,
} from '../hooks/useDugoutWebRtc.ts';
import type { DugoutMeetingParticipant, RoomMemberInfo } from '../types/ipl.ts';

export type { RtcSignalEnvelope, WebRtcMeetingSession, WsConnectionStatus };

const CRICKET_REACTIONS = ['SIX!', 'FOUR!', 'WICKET!', '👏', '🔥', '🎯'];

interface WebRtcDugoutRoomProps {
  roomCode: string;
  roomName: string;
  currentMember: RoomMemberInfo;
  session: WebRtcMeetingSession;
  serverParticipants: DugoutMeetingParticipant[];
  wsStatus: WsConnectionStatus;
  sendSignal: (data: Record<string, unknown>) => boolean;
  registerSignalHandler: (handler: ((msg: RtcSignalEnvelope) => void) | null) => void;
  unreadChatCount: number;
  isChatOpen: boolean;
  isMinimized: boolean;
  onExpand: () => void;
  onMinimize: () => void;
  onToggleChat: () => void;
  onLeave: (reason?: string) => void;
  onMeetingEndedByHost: (reason?: string) => void;
  onRefreshMeetingState: () => void;
}

interface ParticipantTileData {
  memberId: number;
  displayName: string;
  initials: string;
  role: 'host' | 'member';
  isLocal: boolean;
  isMicEnabled: boolean;
  isCameraEnabled: boolean;
  isScreenSharing: boolean;
  isSpeaking: boolean;
  videoStream: MediaStream | null;
  connectionState: 'connected' | 'connecting' | 'reconnecting' | 'failed';
}

function formatElapsed(startedMs: number): string {
  const diff = Math.max(0, Math.floor((Date.now() - startedMs) / 1000));
  const hrs = Math.floor(diff / 3600);
  const mins = Math.floor((diff % 3600) / 60);
  const secs = diff % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function StreamVideo({
  stream,
  muted = false,
  mirrored = false,
  className = '',
}: {
  stream: MediaStream | null;
  muted?: boolean;
  mirrored?: boolean;
  className?: string;
}) {
  const ref = useRef<HTMLVideoElement | null>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.srcObject = stream;
    if (stream) {
      el.play().catch(() => {});
    }
    return () => {
      if (el) el.srcObject = null;
    };
  }, [stream]);

  return (
    <video
      ref={ref}
      autoPlay
      playsInline
      muted={muted}
      className={`${className} ${mirrored ? '-scale-x-100' : ''}`}
    />
  );
}

function RemoteAudio({
  stream,
  onBlocked,
}: {
  stream: MediaStream;
  onBlocked: () => void;
}) {
  const ref = useRef<HTMLAudioElement | null>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.srcObject = stream;
    el.play().catch(() => {
      onBlocked();
    });
    return () => {
      if (el) el.srcObject = null;
    };
  }, [stream, onBlocked]);

  return <audio ref={ref} autoPlay playsInline className="hidden" />;
}

export function WebRtcDugoutRoom({
  roomCode,
  roomName,
  currentMember,
  session,
  serverParticipants,
  wsStatus,
  sendSignal,
  registerSignalHandler,
  unreadChatCount,
  isChatOpen,
  isMinimized,
  onExpand,
  onMinimize,
  onToggleChat,
  onLeave,
  onMeetingEndedByHost,
  onRefreshMeetingState,
}: WebRtcDugoutRoomProps) {
  const [elapsed, setElapsed] = useState('00:00');
  const [showParticipants, setShowParticipants] = useState(false);
  const [showReactions, setShowReactions] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [confirmRemoveId, setConfirmRemoveId] = useState<number | null>(null);
  const [confirmEndOpen, setConfirmEndOpen] = useState(false);
  const [endingMeeting, setEndingMeeting] = useState(false);
  const [copiedInvite, setCopiedInvite] = useState(false);

  const rtc = useDugoutWebRtc({
    roomCode,
    currentMember,
    session,
    serverParticipants,
    wsStatus,
    sendSignal,
    registerSignalHandler,
    onReplaced: (reason) => onLeave(reason),
    onRefreshMeetingState,
  });

  const startedAtMs = useMemo(
    () => (session.startedAt ? new Date(session.startedAt).getTime() : Date.now()),
    [session.startedAt],
  );

  useEffect(() => {
    const update = () => setElapsed(formatElapsed(startedAtMs));
    update();
    const t = window.setInterval(update, 1000);
    return () => window.clearInterval(t);
  }, [startedAtMs]);

  useEffect(() => {
    if (showSettings) {
      void rtc.refreshDeviceList();
    }
  }, [showSettings, rtc.refreshDeviceList]);

  const handleCopyInvite = async () => {
    const url = buildInviteUrl(roomCode);
    await navigator.clipboard.writeText(url).catch(() => {});
    setCopiedInvite(true);
    window.setTimeout(() => setCopiedInvite(false), 1800);
  };

  const handleRemoveParticipant = async (memberId: number) => {
    rtc.setMediaError(null, false);
    setConfirmRemoveId(null);
    try {
      await apiRequest(`/api/rooms/${roomCode}/meeting/participants/${memberId}/remove`, {
        method: 'POST',
      });
      rtc.removePeerConnection(memberId);
    } catch (err) {
      rtc.setMediaError(err instanceof Error ? err.message : 'Unable to remove participant.', false);
    }
  };

  const handleLeaveClick = () => {
    rtc.sendLeaveSignal();
    onLeave();
  };

  const handleEndMeetingClick = async () => {
    setEndingMeeting(true);
    rtc.setMediaError(null, false);
    try {
      rtc.stopTabSharing();
      await apiRequest(`/api/rooms/${roomCode}/meeting/end`, { method: 'POST' });
      onMeetingEndedByHost('You ended the meeting.');
    } catch (err) {
      rtc.setMediaError(err instanceof Error ? err.message : 'Failed to end meeting.', false);
      setEndingMeeting(false);
      setConfirmEndOpen(false);
    }
  };

  // Deduplicated active participants only (local user + remote peers)
  const activeParticipants = useMemo<ParticipantTileData[]>(() => {
    const byId = new Map<number, ParticipantTileData>();

    byId.set(currentMember.id, {
      memberId: currentMember.id,
      displayName: currentMember.displayName,
      initials: currentMember.initials,
      role: currentMember.role,
      isLocal: true,
      isMicEnabled: rtc.micEnabled,
      isCameraEnabled: rtc.cameraEnabled,
      isScreenSharing: rtc.isScreenSharing,
      isSpeaking: rtc.speakingIds.has(currentMember.id),
      videoStream: rtc.localCameraStream,
      connectionState: wsStatus === 'open' ? 'connected' : 'reconnecting',
    });

    for (const sp of serverParticipants) {
      if (sp.memberId === currentMember.id) continue;
      const peer = rtc.remotePeers[sp.memberId];
      const conn: ParticipantTileData['connectionState'] =
        peer?.connectionState === 'connected'
          ? 'connected'
          : peer?.connectionState === 'failed'
            ? 'failed'
            : peer?.connectionState === 'disconnected'
              ? 'reconnecting'
              : 'connecting';

      byId.set(sp.memberId, {
        memberId: sp.memberId,
        displayName: sp.displayName,
        initials: sp.initials,
        role: sp.role,
        isLocal: false,
        isMicEnabled: peer ? peer.isMicEnabled : sp.isMicEnabled,
        isCameraEnabled: peer ? peer.isCameraEnabled : sp.isCameraEnabled,
        isScreenSharing: peer ? peer.isScreenSharing : sp.isScreenSharing,
        isSpeaking: rtc.speakingIds.has(sp.memberId),
        videoStream: peer?.cameraStream ?? null,
        connectionState: conn,
      });
    }

    for (const peer of Object.values(rtc.remotePeers)) {
      if (peer.memberId === currentMember.id || byId.has(peer.memberId)) continue;
      byId.set(peer.memberId, {
        memberId: peer.memberId,
        displayName: peer.displayName,
        initials: peer.initials,
        role: peer.role,
        isLocal: false,
        isMicEnabled: peer.isMicEnabled,
        isCameraEnabled: peer.isCameraEnabled,
        isScreenSharing: peer.isScreenSharing,
        isSpeaking: rtc.speakingIds.has(peer.memberId),
        videoStream: peer.cameraStream,
        connectionState:
          peer.connectionState === 'connected'
            ? 'connected'
            : peer.connectionState === 'failed'
              ? 'failed'
              : peer.connectionState === 'disconnected'
                ? 'reconnecting'
                : 'connecting',
      });
    }

    return Array.from(byId.values());
  }, [
    serverParticipants,
    rtc.remotePeers,
    rtc.speakingIds,
    rtc.micEnabled,
    rtc.cameraEnabled,
    rtc.isScreenSharing,
    rtc.localCameraStream,
    currentMember,
    wsStatus,
  ]);

  const activeScreenShare = useMemo(() => {
    if (rtc.isScreenSharing && rtc.localScreenStream) {
      return {
        isLocal: true,
        presenterName: currentMember.displayName,
        stream: rtc.localScreenStream,
      };
    }
    for (const peer of Object.values(rtc.remotePeers)) {
      if (peer.screenStream && peer.isScreenSharing) {
        return {
          isLocal: false,
          presenterName: peer.displayName,
          stream: peer.screenStream,
        };
      }
    }
    return null;
  }, [rtc.isScreenSharing, rtc.localScreenStream, rtc.remotePeers, currentMember.displayName]);

  const participantCount = activeParticipants.length;

  // Concise honest status indicator
  const overallStatus = useMemo(() => {
    if (wsStatus === 'offline') {
      return { label: 'Offline', dot: 'bg-[#EF4444]', text: 'text-[#EF4444]' };
    }
    if (wsStatus === 'reconnecting' || wsStatus === 'connecting') {
      return { label: 'Reconnecting', dot: 'bg-[#F59E0B]', text: 'text-[#F59E0B]' };
    }
    if (rtc.mediaInitializing) {
      return { label: 'Connecting', dot: 'bg-[#20D9FF]', text: 'text-[#20D9FF]' };
    }
    const remoteStates = Object.values(rtc.remotePeers).map((p) => p.connectionState);
    if (remoteStates.some((s) => s === 'failed')) {
      return { label: 'Connection issue', dot: 'bg-[#EF4444]', text: 'text-[#EF4444]' };
    }
    if (remoteStates.some((s) => s === 'disconnected')) {
      return { label: 'Reconnecting', dot: 'bg-[#F59E0B]', text: 'text-[#F59E0B]' };
    }
    if (remoteStates.some((s) => s === 'connecting' || s === 'new')) {
      return { label: 'Connecting', dot: 'bg-[#20D9FF]', text: 'text-[#20D9FF]' };
    }
    return { label: 'Connected', dot: 'bg-[#22C55E]', text: 'text-[#22C55E]' };
  }, [wsStatus, rtc.mediaInitializing, rtc.remotePeers]);

  const hasPeerIssue =
    wsStatus !== 'open' ||
    Object.values(rtc.remotePeers).some(
      (p) => p.connectionState === 'failed' || p.connectionState === 'disconnected',
    );

  // Dynamic Google-Meet-style grid sizing based on actual participants
  const gridClassName = useMemo(() => {
    if (activeScreenShare) {
      return 'flex gap-3 overflow-x-auto pb-1';
    }
    if (participantCount <= 1) {
      return 'mx-auto grid w-full max-w-3xl grid-cols-1 gap-4';
    }
    if (participantCount === 2) {
      return 'mx-auto grid w-full max-w-5xl grid-cols-1 gap-4 md:grid-cols-2';
    }
    if (participantCount <= 4) {
      return 'mx-auto grid w-full max-w-5xl grid-cols-2 gap-3.5';
    }
    if (participantCount <= 6) {
      return 'mx-auto grid w-full max-w-6xl grid-cols-2 gap-3.5 lg:grid-cols-3';
    }
    return 'grid w-full grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5';
  }, [activeScreenShare, participantCount]);

  // Keep remote <audio> mounted even while minimized so audio continues seamlessly while browsing
  const remoteAudioElements = Object.values(rtc.remotePeers)
    .filter((p) => p.audioStream)
    .map((p) => (
      <RemoteAudio
        key={p.memberId}
        stream={p.audioStream!}
        onBlocked={() => rtc.setAutoplayBlocked(true)}
      />
    ));

  if (isMinimized) {
    return (
      <>
        {remoteAudioElements}
        <div className="fixed bottom-20 left-1/2 z-40 flex -translate-x-1/2 items-center gap-2 rounded-full border border-[#22C55E]/50 bg-[#080F1D]/95 px-3.5 py-2 shadow-2xl backdrop-blur-md lg:bottom-5">
          <span
            className={`inline-flex h-2 w-2 rounded-full ${
              hasPeerIssue ? 'bg-[#F59E0B]' : 'bg-[#22C55E]'
            }`}
            aria-hidden="true"
          />
          <span className="hidden whitespace-nowrap text-xs font-semibold text-[#F8FAFC] sm:inline tabular-nums">
            Meet Live · {participantCount}
          </span>
          <button
            type="button"
            onClick={rtc.toggleMic}
            className={`cursor-pointer rounded-full p-2 ${
              rtc.micEnabled ? 'bg-[#192A43] text-[#22C55E]' : 'bg-[#EF4444] text-[#F8FAFC]'
            }`}
            aria-label="Toggle microphone"
          >
            {rtc.micEnabled ? <Mic className="h-3.5 w-3.5" /> : <MicOff className="h-3.5 w-3.5" />}
          </button>
          <button
            type="button"
            onClick={rtc.startTabSharing}
            className={`cursor-pointer rounded-full p-2 ${
              rtc.isScreenSharing ? 'bg-[#FFC928] text-[#080F1D]' : 'bg-[#192A43] text-[#20D9FF]'
            }`}
            aria-label={rtc.isScreenSharing ? 'Stop sharing tab' : 'Share browser tab'}
          >
            {rtc.isScreenSharing ? (
              <MonitorOff className="h-3.5 w-3.5" />
            ) : (
              <MonitorUp className="h-3.5 w-3.5" />
            )}
          </button>
          <button
            type="button"
            onClick={onExpand}
            className="inline-flex cursor-pointer items-center gap-1 whitespace-nowrap rounded-full bg-[#20D9FF] px-3 py-1.5 text-xs font-bold text-[#080F1D]"
          >
            <Maximize2 className="h-3 w-3" /> Return
          </button>
          <button
            type="button"
            onClick={handleLeaveClick}
            className="cursor-pointer rounded-full bg-[#EF4444]/90 p-2 text-[#F8FAFC]"
            aria-label="Leave meeting"
          >
            <PhoneOff className="h-3.5 w-3.5" />
          </button>
        </div>
      </>
    );
  }

  return (
    <div className="relative flex min-h-[calc(100vh-140px)] flex-col overflow-hidden rounded-2xl border border-[#1E2E4A] bg-[#080F1D]">
      {remoteAudioElements}

      {/* Minimal Top Bar */}
      <div className="relative z-20 flex flex-wrap items-center justify-between gap-3 border-b border-[#18243A] bg-[#0B1528]/90 px-4 py-3 backdrop-blur-md">
        <div className="min-w-0">
          <h1 className="truncate font-display text-base font-bold text-[#F8FAFC]">
            {roomName}
          </h1>
          <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs tabular-nums text-[#A3B3C9]">
            <span>
              {participantCount} {participantCount === 1 ? 'participant' : 'participants'}
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-mono">{elapsed}</span>
            <span aria-hidden="true">·</span>
            <span className={`inline-flex items-center gap-1.5 font-medium ${overallStatus.text}`}>
              <span className={`h-1.5 w-1.5 rounded-full ${overallStatus.dot}`} aria-hidden="true" />
              {overallStatus.label}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {hasPeerIssue && (
            <button
              type="button"
              onClick={() => void rtc.reconnectAll()}
              className="inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-lg border border-[#F59E0B]/50 bg-[#F59E0B]/15 px-3 py-1.5 text-xs font-semibold text-[#FDE68A] hover:bg-[#F59E0B]/25"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Reconnect
            </button>
          )}
          <button
            type="button"
            onClick={handleCopyInvite}
            className="inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-lg border border-[#23314F] bg-[#111D32] px-3 py-1.5 text-xs font-medium text-[#CBD5E1] hover:border-[#20D9FF] hover:text-[#F8FAFC]"
          >
            {copiedInvite ? (
              <>
                <Check className="h-3.5 w-3.5 text-[#22C55E]" />
                <span className="hidden sm:inline">Copied</span>
              </>
            ) : (
              <>
                <UserPlus className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Invite</span>
              </>
            )}
          </button>
          <button
            type="button"
            onClick={onMinimize}
            className="inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-lg border border-[#23314F] bg-[#111D32] px-3 py-1.5 text-xs font-medium text-[#CBD5E1] hover:border-[#20D9FF] hover:text-[#F8FAFC]"
          >
            <Minimize2 className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Browse App</span>
          </button>
        </div>
      </div>

      {/* Autoplay unlock notice (mobile browsers) */}
      {rtc.autoplayBlocked && (
        <div className="relative z-20 mx-4 mt-3 flex items-center justify-between gap-3 rounded-xl border border-[#FFC928]/50 bg-[#FFC928]/15 px-3.5 py-2 text-xs text-[#FDE68A]">
          <span className="inline-flex items-center gap-2">
            <Volume2 className="h-4 w-4 shrink-0" />
            Tap to enable audio from other participants.
          </span>
          <button
            type="button"
            onClick={() => {
              document.querySelectorAll('audio').forEach((el) => el.play().catch(() => {}));
              rtc.setAutoplayBlocked(false);
            }}
            className="cursor-pointer whitespace-nowrap rounded-lg bg-[#FFC928] px-3 py-1 text-[11px] font-bold text-[#080F1D]"
          >
            Enable Audio
          </button>
        </div>
      )}

      {/* Error Banner */}
      {rtc.bannerError && (
        <div className="relative z-20 mx-4 mt-3 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#EF4444]/40 bg-[#EF4444]/10 px-3.5 py-2.5 text-xs text-[#FECACA]">
          <div className="flex min-w-[220px] flex-1 items-start gap-2">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#EF4444]" />
            <span>{rtc.bannerError}</span>
          </div>
          <div className="flex items-center gap-2">
            {(rtc.bannerIframeBlocked || isRunningInIframe()) && typeof window !== 'undefined' && (
              <a
                href={window.location.href}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-[#FFC928] px-3 py-1.5 text-[11px] font-bold text-[#080F1D] hover:bg-[#ffd552]"
              >
                <ExternalLink className="h-3.5 w-3.5" /> Open Full Tab
              </a>
            )}
            <button
              type="button"
              onClick={() => rtc.setMediaError(null, false)}
              className="cursor-pointer text-[#FECACA] hover:text-[#F8FAFC]"
              aria-label="Dismiss error"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      {/* Floating Cricket Reactions */}
      {rtc.floatingReactions.length > 0 && (
        <div className="pointer-events-none absolute right-4 top-20 z-40 flex flex-col items-end gap-2">
          {rtc.floatingReactions.map((r) => (
            <div
              key={r.id}
              className="rounded-full border border-[#FFC928]/60 bg-[#080F1D]/90 px-3 py-1 text-xs font-bold text-[#FFC928] shadow-lg backdrop-blur-xs"
            >
              <span>{r.label}</span>
              <span className="ml-1.5 font-normal text-[#CBD5E1]">{r.senderName}</span>
            </div>
          ))}
        </div>
      )}

      {/* Main Dynamic Stage — Actual Participants Only */}
      <div className="relative z-10 flex flex-1 flex-col justify-center gap-4 overflow-y-auto p-4 sm:p-6 pb-24">
        {activeScreenShare && (
          <div className="overflow-hidden rounded-2xl border border-[#23314F] bg-[#050912]">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#18243A] bg-[#0D1729] px-4 py-2 text-xs">
              <div className="flex items-center gap-2 text-[#F8FAFC]">
                <MonitorUp className="h-4 w-4 text-[#FFC928]" />
                <span className="font-semibold">
                  {activeScreenShare.isLocal
                    ? 'You are presenting'
                    : `${activeScreenShare.presenterName} is presenting`}
                </span>
              </div>
              {activeScreenShare.isLocal && (
                <button
                  type="button"
                  onClick={rtc.stopTabSharing}
                  className="inline-flex cursor-pointer items-center gap-1 whitespace-nowrap rounded-lg bg-[#EF4444] px-3 py-1 text-[11px] font-semibold text-[#F8FAFC]"
                >
                  <MonitorOff className="h-3.5 w-3.5" /> Stop Sharing
                </button>
              )}
            </div>
            <div className="aspect-video max-h-[480px] w-full bg-[#050912]">
              <StreamVideo
                stream={activeScreenShare.stream}
                muted={activeScreenShare.isLocal}
                className="h-full w-full object-contain"
              />
            </div>
          </div>
        )}

        <div className={gridClassName}>
          {activeParticipants.map((occupant) => {
            const compact = Boolean(activeScreenShare);
            const showVideo = occupant.isCameraEnabled && Boolean(occupant.videoStream);
            const canRemove = currentMember.role === 'host' && !occupant.isLocal;
            const confirming = confirmRemoveId === occupant.memberId;

            return (
              <div
                key={occupant.memberId}
                className={`group relative overflow-hidden rounded-2xl border bg-[#0E1A30] transition-all duration-200 ${
                  occupant.isSpeaking
                    ? 'border-[#20D9FF] shadow-[0_0_0_2px_rgba(32,217,255,0.45)]'
                    : 'border-[#1E2E4A]'
                } ${compact ? 'h-28 w-44 shrink-0' : 'aspect-video w-full'}`}
              >
                <div className="absolute inset-0 flex items-center justify-center bg-gradient-to-b from-[#13233E] via-[#0B1528] to-[#080F1D]">
                  {showVideo ? (
                    <StreamVideo
                      stream={occupant.videoStream}
                      muted={true}
                      mirrored={occupant.isLocal}
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <div
                      className={`flex items-center justify-center rounded-full border-2 font-display font-bold text-[#F8FAFC] ${
                        compact ? 'h-10 w-10 text-xs' : 'h-20 w-20 text-2xl'
                      } ${
                        occupant.isSpeaking
                          ? 'border-[#20D9FF] bg-[#192A43]'
                          : 'border-[#2A3F63] bg-[#16253E]'
                      }`}
                    >
                      {occupant.initials}
                    </div>
                  )}
                </div>

                {/* Bottom scrim for readable name */}
                <div
                  className="pointer-events-none absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-[#050A14]/90 via-[#050A14]/45 to-transparent"
                  aria-hidden="true"
                />

                {/* Top-right host/presenting/remove controls */}
                <div className="absolute right-2.5 top-2.5 z-20 flex items-center gap-1.5">
                  {occupant.role === 'host' && (
                    <span
                      className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-[#080F1D]/80 text-[#FFC928]"
                      title="Room Host"
                    >
                      <Crown className="h-3.5 w-3.5" />
                    </span>
                  )}
                  {occupant.isScreenSharing && (
                    <span
                      className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-[#20D9FF] text-[#080F1D]"
                      title="Presenting"
                    >
                      <MonitorUp className="h-3.5 w-3.5" />
                    </span>
                  )}
                  {canRemove && !confirming && (
                    <button
                      type="button"
                      onClick={() => setConfirmRemoveId(occupant.memberId)}
                      className="cursor-pointer rounded-full bg-[#080F1D]/80 p-1.5 text-[#CBD5E1] opacity-0 hover:bg-[#EF4444] hover:text-[#F8FAFC] focus:opacity-100 group-hover:opacity-100"
                      aria-label={`Remove ${occupant.displayName}`}
                    >
                      <UserMinus className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>

                {/* Peer connection state badge when non-connected */}
                {!occupant.isLocal &&
                  !confirming &&
                  occupant.connectionState !== 'connected' && (
                    <div className="absolute left-2.5 top-2.5 z-20">
                      <span
                        className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[10px] font-semibold ${
                          occupant.connectionState === 'failed'
                            ? 'bg-[#EF4444] text-[#F8FAFC]'
                            : 'bg-[#080F1D]/85 text-[#FDE68A]'
                        }`}
                      >
                        {occupant.connectionState === 'connecting' ? (
                          <>
                            <Loader2 className="h-2.5 w-2.5 animate-spin" /> Connecting
                          </>
                        ) : occupant.connectionState === 'failed' ? (
                          <>
                            <WifiOff className="h-2.5 w-2.5" /> Disconnected
                          </>
                        ) : (
                          <>
                            <Loader2 className="h-2.5 w-2.5 animate-spin" /> Reconnecting
                          </>
                        )}
                      </span>
                    </div>
                  )}

                {/* Confirm Remove Overlay */}
                {confirming && (
                  <div className="absolute inset-0 z-30 flex flex-col items-center justify-center gap-2.5 bg-[#080F1D]/92 p-3 text-center backdrop-blur-xs">
                    <div className="text-xs font-semibold text-[#F8FAFC]">
                      Remove {occupant.displayName}?
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setConfirmRemoveId(null)}
                        className="cursor-pointer rounded-lg border border-[#23314F] bg-[#111D32] px-3 py-1 text-[11px] text-[#CBD5E1]"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        onClick={() => handleRemoveParticipant(occupant.memberId)}
                        className="cursor-pointer rounded-lg bg-[#EF4444] px-3 py-1 text-[11px] font-semibold text-[#F8FAFC]"
                      >
                        Remove
                      </button>
                    </div>
                  </div>
                )}

                {/* Bottom Name + Mic Icon */}
                <div className="absolute inset-x-3 bottom-2.5 z-20 flex items-center justify-between gap-2">
                  <span className="truncate text-xs font-semibold text-[#F8FAFC] drop-shadow sm:text-sm">
                    {occupant.displayName}
                    {occupant.isLocal ? ' (You)' : ''}
                  </span>
                  <span
                    className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full ${
                      occupant.isMicEnabled
                        ? occupant.isSpeaking
                          ? 'bg-[#20D9FF]/25 text-[#20D9FF]'
                          : 'bg-[#080F1D]/75 text-[#22C55E]'
                        : 'bg-[#EF4444]/85 text-[#F8FAFC]'
                    }`}
                  >
                    {occupant.isMicEnabled ? (
                      <Mic className="h-3.5 w-3.5" />
                    ) : (
                      <MicOff className="h-3.5 w-3.5" />
                    )}
                  </span>
                </div>
              </div>
            );
          })}
        </div>

        {participantCount === 1 && !activeScreenShare && (
          <p className="text-center text-xs text-[#94A3B8]">
            Only you are here — share the invite link to bring friends in.
          </p>
        )}
      </div>

      {/* Centered Bottom Control Toolbar */}
      <div className="absolute inset-x-0 bottom-0 z-30 border-t border-[#18243A] bg-[#080F1D]/95 px-3 py-3 backdrop-blur-md">
        <div className="flex flex-wrap items-center justify-center gap-2">
          <button
            type="button"
            onClick={rtc.toggleMic}
            title={rtc.micEnabled ? 'Mute' : 'Unmute'}
            className={`inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-full border px-4 py-2.5 text-xs font-semibold transition-colors ${
              rtc.micEnabled
                ? 'border-[#23314F] bg-[#111D32] text-[#F8FAFC] hover:border-[#20D9FF]'
                : 'border-[#EF4444] bg-[#EF4444] text-[#F8FAFC]'
            }`}
          >
            {rtc.micEnabled ? <Mic className="h-4 w-4" /> : <MicOff className="h-4 w-4" />}
            <span className="hidden sm:inline">{rtc.micEnabled ? 'Mute' : 'Unmute'}</span>
          </button>

          <button
            type="button"
            onClick={rtc.toggleCamera}
            title={rtc.cameraEnabled ? 'Turn camera off' : 'Turn camera on'}
            className={`inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-full border px-4 py-2.5 text-xs font-semibold transition-colors ${
              rtc.cameraEnabled
                ? 'border-[#20D9FF]/60 bg-[#192A43] text-[#20D9FF]'
                : 'border-[#23314F] bg-[#111D32] text-[#CBD5E1] hover:border-[#20D9FF]'
            }`}
          >
            {rtc.cameraEnabled ? <Camera className="h-4 w-4" /> : <CameraOff className="h-4 w-4" />}
            <span className="hidden sm:inline">{rtc.cameraEnabled ? 'Stop Video' : 'Camera'}</span>
          </button>

          <button
            type="button"
            onClick={rtc.startTabSharing}
            title={rtc.isScreenSharing ? 'Stop presenting' : 'Share tab'}
            className={`inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-full border px-4 py-2.5 text-xs font-semibold transition-colors ${
              rtc.isScreenSharing
                ? 'border-[#FFC928] bg-[#FFC928] text-[#080F1D]'
                : 'border-[#23314F] bg-[#111D32] text-[#CBD5E1] hover:border-[#20D9FF] hover:text-[#20D9FF]'
            }`}
          >
            {rtc.isScreenSharing ? (
              <MonitorOff className="h-4 w-4" />
            ) : (
              <MonitorUp className="h-4 w-4" />
            )}
            <span className="hidden md:inline">
              {rtc.isScreenSharing ? 'Stop Share' : 'Share'}
            </span>
          </button>

          <button
            type="button"
            onClick={onToggleChat}
            title="Chat"
            className={`relative inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-full border px-3.5 py-2.5 text-xs font-semibold transition-colors ${
              isChatOpen
                ? 'border-[#20D9FF] bg-[#192A43] text-[#20D9FF]'
                : 'border-[#23314F] bg-[#111D32] text-[#CBD5E1] hover:border-[#20D9FF]'
            }`}
          >
            <MessageSquare className="h-4 w-4" />
            <span className="hidden sm:inline">Chat</span>
            {!isChatOpen && unreadChatCount > 0 && (
              <span className="inline-flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[#22C55E] px-1 font-mono text-[9px] font-bold text-[#080F1D]">
                {unreadChatCount > 9 ? '9+' : unreadChatCount}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => {
              setShowParticipants((v) => !v);
              setShowReactions(false);
              setShowSettings(false);
            }}
            title="Participants"
            className={`inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-full border px-3.5 py-2.5 text-xs font-semibold transition-colors ${
              showParticipants
                ? 'border-[#20D9FF] bg-[#192A43] text-[#20D9FF]'
                : 'border-[#23314F] bg-[#111D32] text-[#CBD5E1] hover:border-[#20D9FF]'
            }`}
          >
            <Users className="h-4 w-4" />
            <span className="font-mono tabular-nums">{participantCount}</span>
          </button>

          <div className="relative">
            <button
              type="button"
              onClick={() => {
                setShowReactions((v) => !v);
                setShowParticipants(false);
                setShowSettings(false);
              }}
              className={`inline-flex cursor-pointer items-center justify-center rounded-full border p-2.5 text-xs font-semibold transition-colors ${
                showReactions
                  ? 'border-[#FFC928] bg-[#192A43] text-[#FFC928]'
                  : 'border-[#23314F] bg-[#111D32] text-[#CBD5E1] hover:border-[#20D9FF]'
              }`}
              aria-label="Reactions"
            >
              <Smile className="h-4 w-4" />
            </button>
            {showReactions && (
              <div className="absolute bottom-14 left-1/2 z-40 flex -translate-x-1/2 items-center gap-1 rounded-xl border border-[#23314F] bg-[#111D32] p-1.5 shadow-2xl">
                {CRICKET_REACTIONS.map((label) => (
                  <button
                    key={label}
                    type="button"
                    onClick={() => {
                      setShowReactions(false);
                      rtc.emitReaction(label);
                    }}
                    className="cursor-pointer whitespace-nowrap rounded-lg px-2.5 py-1.5 text-xs font-bold text-[#F8FAFC] hover:bg-[#192A43] hover:text-[#FFC928]"
                  >
                    {label}
                  </button>
                ))}
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={() => {
              setShowSettings((v) => !v);
              setShowParticipants(false);
              setShowReactions(false);
            }}
            className={`inline-flex cursor-pointer items-center justify-center rounded-full border p-2.5 text-xs font-semibold transition-colors ${
              showSettings
                ? 'border-[#20D9FF] bg-[#192A43] text-[#20D9FF]'
                : 'border-[#23314F] bg-[#111D32] text-[#CBD5E1] hover:border-[#20D9FF]'
            }`}
            aria-label="Device settings"
          >
            <Settings className="h-4 w-4" />
          </button>

          <button
            type="button"
            onClick={handleLeaveClick}
            className="inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-full bg-[#EF4444] px-4 py-2.5 text-xs font-bold text-[#F8FAFC] hover:bg-[#dc2626]"
          >
            <PhoneOff className="h-4 w-4" />
            <span className="hidden sm:inline">Leave</span>
          </button>
        </div>
      </div>

      {/* Participants Drawer */}
      {showParticipants && (
        <div className="absolute right-3 bottom-18 z-40 w-80 max-w-[calc(100%-1.5rem)] overflow-hidden rounded-xl border border-[#23314F] bg-[#111D32] shadow-2xl">
          <div className="flex items-center justify-between border-b border-[#1E2E4A] px-4 py-2.5">
            <span className="text-xs font-bold text-[#F8FAFC] tabular-nums">
              Participants ({participantCount})
            </span>
            <button
              type="button"
              onClick={() => setShowParticipants(false)}
              className="cursor-pointer text-[#A3B3C9] hover:text-[#F8FAFC]"
              aria-label="Close participants"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="max-h-72 space-y-1 overflow-y-auto p-2">
            {activeParticipants.map((occupant) => (
              <div
                key={occupant.memberId}
                className="flex items-center justify-between gap-2 rounded-lg bg-[#080F1D]/80 px-3 py-2 text-xs"
              >
                <div className="flex min-w-0 items-center gap-2">
                  <div className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#192A43] text-[10px] font-bold text-[#F8FAFC]">
                    {occupant.initials}
                  </div>
                  <span className="truncate font-medium text-[#F8FAFC]">
                    {occupant.displayName}
                    {occupant.isLocal ? ' (You)' : ''}
                  </span>
                  {occupant.role === 'host' && (
                    <Crown className="h-3 w-3 shrink-0 text-[#FFC928]" />
                  )}
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  {occupant.isMicEnabled ? (
                    <Mic className="h-3.5 w-3.5 text-[#22C55E]" />
                  ) : (
                    <MicOff className="h-3.5 w-3.5 text-[#EF4444]" />
                  )}
                  {currentMember.role === 'host' && !occupant.isLocal && (
                    <button
                      type="button"
                      onClick={() => handleRemoveParticipant(occupant.memberId)}
                      className="cursor-pointer rounded p-1 text-[#FCA5A5] hover:bg-[#EF4444] hover:text-[#F8FAFC]"
                      aria-label={`Remove ${occupant.displayName}`}
                    >
                      <UserMinus className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>

          {currentMember.role === 'host' && (
            <div className="border-t border-[#1E2E4A] p-2">
              <button
                type="button"
                onClick={() => {
                  setShowParticipants(false);
                  setConfirmEndOpen(true);
                }}
                className="flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-[#EF4444]/50 bg-[#EF4444]/10 px-3 py-2 text-xs font-semibold text-[#FCA5A5] hover:bg-[#EF4444]/25"
              >
                <Power className="h-3.5 w-3.5" />
                End Meeting for Everyone
              </button>
            </div>
          )}
        </div>
      )}

      {/* Device Settings Popover */}
      {showSettings && (
        <div className="absolute right-3 bottom-18 z-40 w-80 max-w-[calc(100%-1.5rem)] overflow-hidden rounded-xl border border-[#23314F] bg-[#111D32] shadow-2xl">
          <div className="flex items-center justify-between border-b border-[#1E2E4A] px-4 py-2.5">
            <span className="text-xs font-bold text-[#F8FAFC]">Audio &amp; Video</span>
            <button
              type="button"
              onClick={() => setShowSettings(false)}
              className="cursor-pointer text-[#A3B3C9] hover:text-[#F8FAFC]"
              aria-label="Close settings"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="space-y-3 p-4 text-xs">
            <label className="block space-y-1">
              <span className="text-[11px] text-[#A3B3C9]">Microphone</span>
              <select
                value={rtc.activeAudioId}
                onChange={(e) => void rtc.switchAudioDevice(e.target.value)}
                className="w-full rounded-lg border border-[#23314F] bg-[#080F1D] px-2.5 py-2 text-xs text-[#F8FAFC]"
              >
                {rtc.audioDevices.length === 0 ? (
                  <option value="">Default microphone</option>
                ) : (
                  rtc.audioDevices.map((d, i) => (
                    <option key={d.deviceId || i} value={d.deviceId}>
                      {d.label || `Microphone ${i + 1}`}
                    </option>
                  ))
                )}
              </select>
            </label>
            <label className="block space-y-1">
              <span className="text-[11px] text-[#A3B3C9]">Camera</span>
              <select
                value={rtc.activeVideoId}
                onChange={(e) => void rtc.switchVideoDevice(e.target.value)}
                className="w-full rounded-lg border border-[#23314F] bg-[#080F1D] px-2.5 py-2 text-xs text-[#F8FAFC]"
              >
                {rtc.videoDevices.length === 0 ? (
                  <option value="">Default camera</option>
                ) : (
                  rtc.videoDevices.map((d, i) => (
                    <option key={d.deviceId || i} value={d.deviceId}>
                      {d.label || `Camera ${i + 1}`}
                    </option>
                  ))
                )}
              </select>
            </label>
          </div>
        </div>
      )}

      {/* Host End Meeting Modal */}
      {confirmEndOpen && (
        <div className="absolute inset-0 z-50 flex items-center justify-center bg-[#080F1D]/85 p-4 backdrop-blur-xs">
          <div className="w-full max-w-sm space-y-3 rounded-xl border border-[#EF4444]/50 bg-[#111D32] p-5">
            <h3 className="font-display text-base font-bold text-[#F8FAFC]">
              End Meeting for Everyone?
            </h3>
            <p className="text-xs text-[#A3B3C9]">
              This disconnects all participants from the call. Your room, Playing XIs, predictions, and chat history stay safe.
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setConfirmEndOpen(false)}
                className="cursor-pointer rounded-lg border border-[#23314F] bg-[#080F1D] px-3.5 py-2 text-xs text-[#CBD5E1]"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={endingMeeting}
                onClick={handleEndMeetingClick}
                className="cursor-pointer rounded-lg bg-[#EF4444] px-3.5 py-2 text-xs font-bold text-[#F8FAFC] disabled:opacity-50"
              >
                {endingMeeting ? 'Ending...' : 'End Meeting'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
