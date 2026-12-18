import { useCallback, useEffect, useRef, useState } from 'react';
import { apiRequest } from '../lib/api.ts';
import {
  acquireAudioStream,
  acquireVideoStream,
  captureBrowserTabStream,
  describeMediaError,
} from '../lib/media.ts';
import type {
  DugoutMeetingParticipant,
  MeetingReaction,
  RoomMemberInfo,
} from '../types/ipl.ts';

export type WsConnectionStatus = 'connecting' | 'open' | 'reconnecting' | 'offline';

export interface WebRtcMeetingSession {
  seatNumber: number;
  identity: string;
  initialMicEnabled: boolean;
  initialCameraEnabled: boolean;
  audioDeviceId: string;
  videoDeviceId: string;
  participants: DugoutMeetingParticipant[];
  startedAt: string | null;
  iceServers: RTCIceServer[];
  turnConfigured: boolean;
  iceTtlSeconds: number;
}

export interface RtcSignalEnvelope {
  event: string;
  payload: Record<string, unknown>;
}

export interface RemotePeerState {
  memberId: number;
  displayName: string;
  initials: string;
  role: 'host' | 'member';
  seatNumber: number;
  isMicEnabled: boolean;
  isCameraEnabled: boolean;
  isScreenSharing: boolean;
  cameraTrackId: string | null;
  screenTrackId: string | null;
  audioStream: MediaStream | null;
  cameraStream: MediaStream | null;
  screenStream: MediaStream | null;
  connectionState: RTCPeerConnectionState;
}

interface PeerEntry {
  memberId: number;
  pc: RTCPeerConnection;
  makingOffer: boolean;
  ignoreOffer: boolean;
  isSettingRemoteAnswerPending: boolean;
  pendingIceCandidates: RTCIceCandidateInit[];
  disconnectTimer: number | null;
  iceRestartTimer: number | null;
  iceRestartAttempts: number;
  audioSender: RTCRtpSender | null;
  camSender: RTCRtpSender | null;
  screenSender: RTCRtpSender | null;
  rawTracks: MediaStreamTrack[];
  meta: {
    cameraTrackId: string | null;
    screenTrackId: string | null;
  };
}

interface UseDugoutWebRtcArgs {
  roomCode: string;
  currentMember: RoomMemberInfo;
  session: WebRtcMeetingSession;
  serverParticipants: DugoutMeetingParticipant[];
  wsStatus: WsConnectionStatus;
  sendSignal: (data: Record<string, unknown>) => boolean;
  registerSignalHandler: (handler: ((msg: RtcSignalEnvelope) => void) | null) => void;
  onReplaced: (reason: string) => void;
  onRefreshMeetingState: () => void;
}

const MAX_ICE_RESTART_ATTEMPTS = 3;
const DISCONNECT_GRACE_MS = 4000;
const FALLBACK_ICE_SERVERS: RTCIceServer[] = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
  { urls: 'stun:stun.cloudflare.com:3478' },
];

export function useDugoutWebRtc({
  roomCode,
  currentMember,
  session,
  serverParticipants,
  wsStatus,
  sendSignal,
  registerSignalHandler,
  onReplaced,
  onRefreshMeetingState,
}: UseDugoutWebRtcArgs) {
  const [micEnabled, setMicEnabled] = useState(session.initialMicEnabled);
  const [cameraEnabled, setCameraEnabled] = useState(session.initialCameraEnabled);
  const [isScreenSharing, setIsScreenSharing] = useState(false);
  const [localCameraStream, setLocalCameraStream] = useState<MediaStream | null>(null);
  const [localScreenStream, setLocalScreenStream] = useState<MediaStream | null>(null);
  const [remotePeers, setRemotePeers] = useState<Record<number, RemotePeerState>>({});
  const [speakingIds, setSpeakingIds] = useState<Set<number>>(new Set());
  const [bannerError, setBannerError] = useState<string | null>(null);
  const [bannerIframeBlocked, setBannerIframeBlocked] = useState(false);
  const [mediaInitializing, setMediaInitializing] = useState(true);
  const [autoplayBlocked, setAutoplayBlocked] = useState(false);
  const [floatingReactions, setFloatingReactions] = useState<MeetingReaction[]>([]);
  const [audioDevices, setAudioDevices] = useState<MediaDeviceInfo[]>([]);
  const [videoDevices, setVideoDevices] = useState<MediaDeviceInfo[]>([]);
  const [activeAudioId, setActiveAudioId] = useState(session.audioDeviceId);
  const [activeVideoId, setActiveVideoId] = useState(session.videoDeviceId);
  const [turnConfigured, setTurnConfigured] = useState(session.turnConfigured);

  const mountedRef = useRef(true);
  const peersRef = useRef<Map<number, PeerEntry>>(new Map());
  const iceServersRef = useRef<RTCIceServer[]>(
    session.iceServers?.length > 0 ? session.iceServers : FALLBACK_ICE_SERVERS,
  );
  const iceFetchedAtRef = useRef(Date.now());
  const iceTtlMsRef = useRef(Math.max(session.iceTtlSeconds || 3600, 300) * 1000);

  const localAudioTrackRef = useRef<MediaStreamTrack | null>(null);
  const localCamTrackRef = useRef<MediaStreamTrack | null>(null);
  const localScreenTrackRef = useRef<MediaStreamTrack | null>(null);
  const serverParticipantsRef = useRef<DugoutMeetingParticipant[]>(serverParticipants);
  const reactionTimersRef = useRef<number[]>([]);
  const prevWsStatusRef = useRef<WsConnectionStatus>(wsStatus);

  const localMediaStateRef = useRef({
    micEnabled: session.initialMicEnabled,
    cameraEnabled: session.initialCameraEnabled,
    isScreenSharing: false,
  });

  const audioAnalysersRef = useRef<
    Map<number, { ctx: AudioContext; analyser: AnalyserNode; data: Uint8Array<ArrayBuffer> }>
  >(new Map());

  const onReplacedRef = useRef(onReplaced);
  onReplacedRef.current = onReplaced;
  const onRefreshRef = useRef(onRefreshMeetingState);
  onRefreshRef.current = onRefreshMeetingState;
  serverParticipantsRef.current = serverParticipants;

  useEffect(() => {
    localMediaStateRef.current = { micEnabled, cameraEnabled, isScreenSharing };
  }, [micEnabled, cameraEnabled, isScreenSharing]);

  const setMediaError = useCallback((message: string | null, iframeBlocked = false) => {
    if (!mountedRef.current) return;
    setBannerError(message);
    setBannerIframeBlocked(iframeBlocked);
  }, []);

  const refreshDeviceList = useCallback(async () => {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.enumerateDevices) return;
    try {
      const list = await navigator.mediaDevices.enumerateDevices();
      if (!mountedRef.current) return;
      setAudioDevices(list.filter((d) => d.kind === 'audioinput'));
      setVideoDevices(list.filter((d) => d.kind === 'videoinput'));
    } catch {
      // non-fatal enumeration failure
    }
  }, []);

  // Listen for mic/camera plug/unplug events
  useEffect(() => {
    refreshDeviceList();
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.addEventListener) return;
    const handleChange = () => {
      refreshDeviceList();
    };
    navigator.mediaDevices.addEventListener('devicechange', handleChange);
    return () => {
      navigator.mediaDevices.removeEventListener('devicechange', handleChange);
    };
  }, [refreshDeviceList]);

  const attachLocalAudioAnalyser = useCallback(
    (track: MediaStreamTrack | null) => {
      const prev = audioAnalysersRef.current.get(currentMember.id);
      if (prev) {
        prev.ctx.close().catch(() => {});
        audioAnalysersRef.current.delete(currentMember.id);
      }
      if (!track || track.readyState !== 'live') return;
      try {
        const ctx = new AudioContext();
        const src = ctx.createMediaStreamSource(new MediaStream([track]));
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 128;
        src.connect(analyser);
        audioAnalysersRef.current.set(currentMember.id, {
          ctx,
          analyser,
          data: new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount)),
        });
      } catch {
        // Active speaker meter is optional if AudioContext is blocked
      }
    },
    [currentMember.id],
  );

  const refreshIceServers = useCallback(
    async (force = false): Promise<RTCIceServer[]> => {
      const age = Date.now() - iceFetchedAtRef.current;
      // Refresh when forced or past 75% of TTL
      if (!force && age < iceTtlMsRef.current * 0.75) {
        return iceServersRef.current;
      }
      try {
        const res = await apiRequest<{
          iceServers: RTCIceServer[];
          turnConfigured: boolean;
          iceTtlSeconds: number;
        }>(`/api/rooms/${roomCode}/meeting/ice-servers`);
        if (Array.isArray(res.iceServers) && res.iceServers.length > 0) {
          iceServersRef.current = res.iceServers;
          iceFetchedAtRef.current = Date.now();
          iceTtlMsRef.current = Math.max(res.iceTtlSeconds || 3600, 300) * 1000;
          if (mountedRef.current) setTurnConfigured(res.turnConfigured);
          // Apply updated ICE servers to all open peer connections
          for (const entry of peersRef.current.values()) {
            if (entry.pc.connectionState !== 'closed') {
              try {
                entry.pc.setConfiguration({ iceServers: res.iceServers });
              } catch {
                // ignore if browser rejects live setConfiguration
              }
            }
          }
        }
      } catch {
        // Keep existing servers if refresh fails transiently
      }
      return iceServersRef.current;
    },
    [roomCode],
  );

  const sendHeartbeat = useCallback(
    async (overrides?: { isScreenSharing?: boolean; connectionStatus?: 'connecting' | 'connected' | 'reconnecting' }) => {
      try {
        await apiRequest(`/api/rooms/${roomCode}/meeting/heartbeat`, {
          method: 'POST',
          body: JSON.stringify({
            isMicEnabled: localMediaStateRef.current.micEnabled,
            isCameraEnabled: localMediaStateRef.current.cameraEnabled,
            isScreenSharing: overrides?.isScreenSharing ?? localMediaStateRef.current.isScreenSharing,
            connectionStatus: overrides?.connectionStatus ?? 'connected',
          }),
        });
      } catch {
        // non-fatal transient heartbeat failure
      }
    },
    [roomCode],
  );

  const broadcastMediaState = useCallback(
    (overrides?: { micEnabled?: boolean; cameraEnabled?: boolean; isScreenSharing?: boolean }) => {
      const state = {
        micEnabled: overrides?.micEnabled ?? localMediaStateRef.current.micEnabled,
        cameraEnabled: overrides?.cameraEnabled ?? localMediaStateRef.current.cameraEnabled,
        isScreenSharing: overrides?.isScreenSharing ?? localMediaStateRef.current.isScreenSharing,
      };
      sendSignal({
        type: 'rtc:media-state',
        isMicEnabled: state.micEnabled,
        isCameraEnabled: state.cameraEnabled,
        isScreenSharing: state.isScreenSharing,
        cameraTrackId: localCamTrackRef.current?.readyState === 'live' ? localCamTrackRef.current.id : null,
        screenTrackId: localScreenTrackRef.current?.readyState === 'live' ? localScreenTrackRef.current.id : null,
      });
    },
    [sendSignal],
  );

  const sendJoinAnnouncement = useCallback(() => {
    sendSignal({
      type: 'rtc:join',
      isMicEnabled: localMediaStateRef.current.micEnabled,
      isCameraEnabled: localMediaStateRef.current.cameraEnabled,
      isScreenSharing: localMediaStateRef.current.isScreenSharing,
      cameraTrackId: localCamTrackRef.current?.readyState === 'live' ? localCamTrackRef.current.id : null,
      screenTrackId: localScreenTrackRef.current?.readyState === 'live' ? localScreenTrackRef.current.id : null,
    });
  }, [sendSignal]);

  const syncPeerStreams = useCallback((memberId: number) => {
    const entry = peersRef.current.get(memberId);
    if (!entry) return;

    const liveTracks = entry.rawTracks.filter((t) => t.readyState === 'live');
    entry.rawTracks = liveTracks;

    const audioTrack = liveTracks.find((t) => t.kind === 'audio') ?? null;
    const videoTracks = liveTracks.filter((t) => t.kind === 'video');

    let camTrack: MediaStreamTrack | null = null;
    let scrTrack: MediaStreamTrack | null = null;

    if (entry.meta.screenTrackId) {
      scrTrack = videoTracks.find((t) => t.id === entry.meta.screenTrackId) ?? null;
    }
    if (entry.meta.cameraTrackId) {
      camTrack = videoTracks.find((t) => t.id === entry.meta.cameraTrackId) ?? null;
    }
    if (!camTrack && videoTracks.length > 0) {
      camTrack = videoTracks.find((t) => t.id !== scrTrack?.id) ?? null;
    }

    if (mountedRef.current) {
      setRemotePeers((prev) => {
        const existing = prev[memberId];
        if (!existing) return prev;
        return {
          ...prev,
          [memberId]: {
            ...existing,
            audioStream: audioTrack ? new MediaStream([audioTrack]) : null,
            cameraStream: camTrack ? new MediaStream([camTrack]) : null,
            screenStream: scrTrack ? new MediaStream([scrTrack]) : null,
          },
        };
      });
    }

    // Create/refresh remote audio analyser cleanly
    if (audioTrack && !audioAnalysersRef.current.has(memberId)) {
      try {
        const ctx = new AudioContext();
        const src = ctx.createMediaStreamSource(new MediaStream([audioTrack]));
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 128;
        src.connect(analyser);
        audioAnalysersRef.current.set(memberId, {
          ctx,
          analyser,
          data: new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount)),
        });
      } catch {
        // optional
      }
    } else if (!audioTrack && audioAnalysersRef.current.has(memberId)) {
      const old = audioAnalysersRef.current.get(memberId);
      old?.ctx.close().catch(() => {});
      audioAnalysersRef.current.delete(memberId);
    }
  }, []);

  const clearPeerTimers = useCallback((entry: PeerEntry) => {
    if (entry.disconnectTimer !== null) {
      window.clearTimeout(entry.disconnectTimer);
      entry.disconnectTimer = null;
    }
    if (entry.iceRestartTimer !== null) {
      window.clearTimeout(entry.iceRestartTimer);
      entry.iceRestartTimer = null;
    }
  }, []);

  const closePeer = useCallback(
    (memberId: number, removeUi = true) => {
      const entry = peersRef.current.get(memberId);
      if (entry) {
        clearPeerTimers(entry);
        entry.pc.onicecandidate = null;
        entry.pc.ontrack = null;
        entry.pc.onnegotiationneeded = null;
        entry.pc.onconnectionstatechange = null;
        entry.pc.oniceconnectionstatechange = null;
        entry.rawTracks = [];
        entry.pendingIceCandidates = [];
        try {
          entry.pc.close();
        } catch {
          // ignore already-closed PC
        }
        peersRef.current.delete(memberId);
      }

      const analyserEntry = audioAnalysersRef.current.get(memberId);
      if (analyserEntry) {
        analyserEntry.ctx.close().catch(() => {});
        audioAnalysersRef.current.delete(memberId);
      }

      if (removeUi && mountedRef.current) {
        setRemotePeers((prev) => {
          if (!(memberId in prev)) return prev;
          const copy = { ...prev };
          delete copy[memberId];
          return copy;
        });
      }
    },
    [clearPeerTimers],
  );

  const sendOffer = useCallback(
    async (entry: PeerEntry, iceRestart = false) => {
      const { pc, memberId } = entry;
      if (!mountedRef.current || pc.connectionState === 'closed') return;
      if (entry.makingOffer || pc.signalingState !== 'stable') return;

      try {
        entry.makingOffer = true;
        if (iceRestart) {
          await refreshIceServers(false);
          const offer = await pc.createOffer({ iceRestart: true });
          if (pc.signalingState !== 'stable') return;
          await pc.setLocalDescription(offer);
        } else {
          await pc.setLocalDescription();
        }
        if (pc.localDescription && mountedRef.current) {
          sendSignal({
            type: 'rtc:offer',
            targetMemberId: memberId,
            data: pc.localDescription.toJSON(),
          });
        }
      } catch (err) {
        console.warn(`[WebRTC] Offer failed for peer ${memberId}:`, err);
      } finally {
        entry.makingOffer = false;
      }
    },
    [refreshIceServers, sendSignal],
  );

  const scheduleIceRestart = useCallback(
    (entry: PeerEntry) => {
      if (entry.iceRestartTimer !== null || !mountedRef.current) return;
      if (entry.iceRestartAttempts >= MAX_ICE_RESTART_ATTEMPTS) return;

      const attempt = entry.iceRestartAttempts;
      const delayMs = 800 * Math.pow(2, attempt); // 800ms, 1600ms, 3200ms
      entry.iceRestartTimer = window.setTimeout(async () => {
        entry.iceRestartTimer = null;
        if (!mountedRef.current || peersRef.current.get(entry.memberId) !== entry) return;
        const state = entry.pc.connectionState;
        if (state === 'connected' || state === 'closed') return;
        entry.iceRestartAttempts += 1;
        await sendOffer(entry, true);
      }, delayMs);
    },
    [sendOffer],
  );

  const flushIceQueue = useCallback(async (entry: PeerEntry) => {
    if (!entry.pc.remoteDescription || entry.pendingIceCandidates.length === 0) return;
    const queued = entry.pendingIceCandidates.splice(0, entry.pendingIceCandidates.length);
    for (const candidate of queued) {
      try {
        await entry.pc.addIceCandidate(candidate);
      } catch (err) {
        if (!entry.ignoreOffer) {
          console.warn(`[WebRTC] Queued ICE candidate failed for peer ${entry.memberId}:`, err);
        }
      }
    }
  }, []);

  const attachLocalSenders = useCallback((entry: PeerEntry) => {
    const { pc } = entry;
    if (localAudioTrackRef.current && localAudioTrackRef.current.readyState === 'live') {
      if (!entry.audioSender) {
        entry.audioSender = pc.addTrack(localAudioTrackRef.current);
      } else {
        entry.audioSender.replaceTrack(localAudioTrackRef.current).catch(() => {});
      }
    }
    if (localCamTrackRef.current && localCamTrackRef.current.readyState === 'live') {
      if (!entry.camSender) {
        entry.camSender = pc.addTrack(localCamTrackRef.current);
      } else {
        entry.camSender.replaceTrack(localCamTrackRef.current).catch(() => {});
      }
    }
    if (localScreenTrackRef.current && localScreenTrackRef.current.readyState === 'live') {
      if (!entry.screenSender) {
        entry.screenSender = pc.addTrack(localScreenTrackRef.current);
      } else {
        entry.screenSender.replaceTrack(localScreenTrackRef.current).catch(() => {});
      }
    }
  }, []);

  const ensurePeerEntry = useCallback(
    (peerInfo: {
      memberId: number;
      displayName: string;
      initials: string;
      role: 'host' | 'member';
      seatNumber: number;
      isMicEnabled?: boolean;
      isCameraEnabled?: boolean;
      isScreenSharing?: boolean;
      cameraTrackId?: string | null;
      screenTrackId?: string | null;
    }): PeerEntry => {
      const { memberId } = peerInfo;

      if (mountedRef.current) {
        setRemotePeers((prev) => {
          const existing = prev[memberId];
          return {
            ...prev,
            [memberId]: {
              memberId,
              displayName: peerInfo.displayName || existing?.displayName || 'Member',
              initials: peerInfo.initials || existing?.initials || 'MB',
              role: peerInfo.role ?? existing?.role ?? 'member',
              seatNumber: peerInfo.seatNumber ?? existing?.seatNumber ?? 1,
              isMicEnabled: peerInfo.isMicEnabled ?? existing?.isMicEnabled ?? true,
              isCameraEnabled: peerInfo.isCameraEnabled ?? existing?.isCameraEnabled ?? false,
              isScreenSharing: peerInfo.isScreenSharing ?? existing?.isScreenSharing ?? false,
              cameraTrackId:
                peerInfo.cameraTrackId !== undefined
                  ? peerInfo.cameraTrackId
                  : (existing?.cameraTrackId ?? null),
              screenTrackId:
                peerInfo.screenTrackId !== undefined
                  ? peerInfo.screenTrackId
                  : (existing?.screenTrackId ?? null),
              audioStream: existing?.audioStream ?? null,
              cameraStream: existing?.cameraStream ?? null,
              screenStream: existing?.screenStream ?? null,
              connectionState: existing?.connectionState ?? 'connecting',
            },
          };
        });
      }

      const existing = peersRef.current.get(memberId);
      if (existing && existing.pc.connectionState !== 'closed') {
        if (peerInfo.cameraTrackId !== undefined) existing.meta.cameraTrackId = peerInfo.cameraTrackId;
        if (peerInfo.screenTrackId !== undefined) existing.meta.screenTrackId = peerInfo.screenTrackId;
        return existing;
      }
      if (existing) {
        closePeer(memberId, false);
      }

      const pc = new RTCPeerConnection({ iceServers: iceServersRef.current });
      const entry: PeerEntry = {
        memberId,
        pc,
        makingOffer: false,
        ignoreOffer: false,
        isSettingRemoteAnswerPending: false,
        pendingIceCandidates: [],
        disconnectTimer: null,
        iceRestartTimer: null,
        iceRestartAttempts: 0,
        audioSender: null,
        camSender: null,
        screenSender: null,
        rawTracks: [],
        meta: {
          cameraTrackId: peerInfo.cameraTrackId ?? null,
          screenTrackId: peerInfo.screenTrackId ?? null,
        },
      };
      peersRef.current.set(memberId, entry);

      // Add local tracks cleanly before setting negotiation callbacks (prevents double initial offers)
      attachLocalSenders(entry);

      pc.onicecandidate = (evt) => {
        if (evt.candidate && mountedRef.current) {
          sendSignal({
            type: 'rtc:ice',
            targetMemberId: memberId,
            data: evt.candidate.toJSON(),
          });
        }
      };

      pc.ontrack = (evt) => {
        if (!entry.rawTracks.some((t) => t.id === evt.track.id)) {
          entry.rawTracks.push(evt.track);
        }
        evt.track.onended = () => {
          entry.rawTracks = entry.rawTracks.filter((t) => t.id !== evt.track.id);
          syncPeerStreams(memberId);
        };
        evt.track.onmute = () => syncPeerStreams(memberId);
        evt.track.onunmute = () => syncPeerStreams(memberId);
        syncPeerStreams(memberId);
      };

      const handleStateUpdate = () => {
        if (!mountedRef.current || peersRef.current.get(memberId) !== entry) return;
        const connState = pc.connectionState;
        setRemotePeers((prev) => {
          const cur = prev[memberId];
          if (!cur) return prev;
          return { ...prev, [memberId]: { ...cur, connectionState: connState } };
        });

        if (connState === 'connected') {
          clearPeerTimers(entry);
          entry.iceRestartAttempts = 0;
        } else if (connState === 'disconnected') {
          if (entry.disconnectTimer === null) {
            entry.disconnectTimer = window.setTimeout(() => {
              entry.disconnectTimer = null;
              if (
                mountedRef.current &&
                peersRef.current.get(memberId) === entry &&
                pc.connectionState === 'disconnected'
              ) {
                scheduleIceRestart(entry);
              }
            }, DISCONNECT_GRACE_MS);
          }
        } else if (connState === 'failed') {
          if (entry.disconnectTimer !== null) {
            window.clearTimeout(entry.disconnectTimer);
            entry.disconnectTimer = null;
          }
          scheduleIceRestart(entry);
        }
      };

      pc.onconnectionstatechange = handleStateUpdate;
      pc.oniceconnectionstatechange = () => {
        if (!mountedRef.current || peersRef.current.get(memberId) !== entry) return;
        if (pc.iceConnectionState === 'connected' || pc.iceConnectionState === 'completed') {
          clearPeerTimers(entry);
          entry.iceRestartAttempts = 0;
        } else if (pc.iceConnectionState === 'failed') {
          scheduleIceRestart(entry);
        }
      };

      pc.onnegotiationneeded = () => {
        if (!mountedRef.current || peersRef.current.get(memberId) !== entry) return;
        if (entry.isSettingRemoteAnswerPending) return;
        void sendOffer(entry, false);
      };

      return entry;
    },
    [attachLocalSenders, clearPeerTimers, closePeer, scheduleIceRestart, sendOffer, sendSignal, syncPeerStreams],
  );

  const addReactionBubble = useCallback((reaction: MeetingReaction) => {
    if (!mountedRef.current) return;
    setFloatingReactions((prev) => [...prev.slice(-11), reaction]);
    const t = window.setTimeout(() => {
      if (!mountedRef.current) return;
      setFloatingReactions((prev) => prev.filter((r) => r.id !== reaction.id));
    }, 3200);
    reactionTimersRef.current.push(t);
  }, []);

  // Poll audio levels for active-speaker highlight
  useEffect(() => {
    const timer = window.setInterval(() => {
      const next = new Set<number>();
      for (const [memberId, entry] of audioAnalysersRef.current.entries()) {
        if (memberId === currentMember.id && !localMediaStateRef.current.micEnabled) continue;
        entry.analyser.getByteFrequencyData(entry.data);
        let sum = 0;
        for (let i = 0; i < entry.data.length; i++) sum += entry.data[i];
        if (sum / entry.data.length > 18) next.add(memberId);
      }
      if (mountedRef.current) {
        setSpeakingIds((prev) => {
          if (prev.size === next.size && Array.from(prev).every((id) => next.has(id))) return prev;
          return next;
        });
      }
    }, 180);
    return () => window.clearInterval(timer);
  }, [currentMember.id]);

  // Register WebSocket signaling handler with STABLE dependencies (no teardown on seat list refresh!)
  useEffect(() => {
    registerSignalHandler(async (msg) => {
      if (!mountedRef.current) return;
      const p = msg.payload ?? {};

      if (msg.event === 'rtc:replaced') {
        const reason =
          typeof p['reason'] === 'string'
            ? p['reason']
            : 'You joined this Dugout meeting in another tab.';
        onReplacedRef.current(reason);
        return;
      }

      if (msg.event === 'rtc:error') {
        const errText = typeof p['message'] === 'string' ? p['message'] : '';
        if (errText && p['code'] !== 'INVALID_SIGNAL') {
          setMediaError(errText, false);
        }
        return;
      }

      if (msg.event === 'rtc:roster') {
        const list = Array.isArray(p['peers']) ? (p['peers'] as Record<string, unknown>[]) : [];
        for (const peer of list) {
          const peerId = Number(peer['memberId']);
          if (!Number.isInteger(peerId) || peerId === currentMember.id) continue;
          const entry = ensurePeerEntry({
            memberId: peerId,
            displayName: String(peer['displayName'] || 'Member'),
            initials: String(peer['initials'] || 'MB'),
            role: peer['role'] === 'host' ? 'host' : 'member',
            seatNumber: typeof peer['seatNumber'] === 'number' ? peer['seatNumber'] : 1,
            isMicEnabled: Boolean(peer['isMicEnabled']),
            isCameraEnabled: Boolean(peer['isCameraEnabled']),
            isScreenSharing: Boolean(peer['isScreenSharing']),
            cameraTrackId: typeof peer['cameraTrackId'] === 'string' ? peer['cameraTrackId'] : null,
            screenTrackId: typeof peer['screenTrackId'] === 'string' ? peer['screenTrackId'] : null,
          });
          // Deterministic initial offerer: higher memberId initiates cleanly
          if (currentMember.id > peerId) {
            void sendOffer(entry, false);
          }
        }
        return;
      }

      if (msg.event === 'rtc:peer-joined') {
        const peerId = Number(p['memberId']);
        if (!Number.isInteger(peerId) || peerId === currentMember.id) return;
        const entry = ensurePeerEntry({
          memberId: peerId,
          displayName: String(p['displayName'] || 'Member'),
          initials: String(p['initials'] || 'MB'),
          role: p['role'] === 'host' ? 'host' : 'member',
          seatNumber: typeof p['seatNumber'] === 'number' ? p['seatNumber'] : 1,
          isMicEnabled: Boolean(p['isMicEnabled']),
          isCameraEnabled: Boolean(p['isCameraEnabled']),
          isScreenSharing: Boolean(p['isScreenSharing']),
          cameraTrackId: typeof p['cameraTrackId'] === 'string' ? p['cameraTrackId'] : null,
          screenTrackId: typeof p['screenTrackId'] === 'string' ? p['screenTrackId'] : null,
        });
        broadcastMediaState();
        if (currentMember.id > peerId) {
          void sendOffer(entry, false);
        }
        onRefreshRef.current();
        return;
      }

      if (msg.event === 'rtc:peer-left') {
        const peerId = Number(p['memberId']);
        if (Number.isInteger(peerId)) closePeer(peerId);
        return;
      }

      if (msg.event === 'rtc:media-state') {
        const peerId = Number(p['memberId']);
        if (!Number.isInteger(peerId) || peerId === currentMember.id) return;
        const cameraTrackId = typeof p['cameraTrackId'] === 'string' ? p['cameraTrackId'] : null;
        const screenTrackId = typeof p['screenTrackId'] === 'string' ? p['screenTrackId'] : null;
        const entry = peersRef.current.get(peerId);
        if (entry) {
          entry.meta = { cameraTrackId, screenTrackId };
        }
        setRemotePeers((prev) => {
          const existing = prev[peerId];
          if (!existing) return prev;
          return {
            ...prev,
            [peerId]: {
              ...existing,
              isMicEnabled: Boolean(p['isMicEnabled']),
              isCameraEnabled: Boolean(p['isCameraEnabled']),
              isScreenSharing: Boolean(p['isScreenSharing']),
              cameraTrackId,
              screenTrackId,
            },
          };
        });
        syncPeerStreams(peerId);
        return;
      }

      if (msg.event === 'rtc:reaction') {
        const reaction = p as unknown as MeetingReaction;
        if (reaction?.label && reaction?.senderName) {
          addReactionBubble(reaction);
        }
        return;
      }

      if (msg.event === 'rtc:offer' || msg.event === 'rtc:answer' || msg.event === 'rtc:ice') {
        const fromId = Number(p['fromMemberId']);
        const data = p['data'] as Record<string, unknown> | undefined;
        if (!Number.isInteger(fromId) || !data || fromId === currentMember.id) return;

        const serverMeta = serverParticipantsRef.current.find((sp) => sp.memberId === fromId);
        const entry = ensurePeerEntry({
          memberId: fromId,
          displayName: serverMeta?.displayName || 'Member',
          initials: serverMeta?.initials || 'MB',
          role: serverMeta?.role ?? 'member',
          seatNumber: serverMeta?.seatNumber ?? 1,
        });
        const { pc } = entry;
        const polite = currentMember.id < fromId;

        try {
          if (msg.event === 'rtc:offer') {
            const readyForOffer =
              !entry.makingOffer &&
              (pc.signalingState === 'stable' || entry.isSettingRemoteAnswerPending);
            const offerCollision = !readyForOffer;
            entry.ignoreOffer = !polite && offerCollision;
            if (entry.ignoreOffer) {
              return;
            }
            if (offerCollision && pc.signalingState !== 'stable') {
              await Promise.all([
                pc.setLocalDescription({ type: 'rollback' }),
                pc.setRemoteDescription(data as unknown as RTCSessionDescriptionInit),
              ]);
            } else {
              await pc.setRemoteDescription(data as unknown as RTCSessionDescriptionInit);
            }
            await flushIceQueue(entry);
            attachLocalSenders(entry);
            await pc.setLocalDescription();
            if (pc.localDescription && mountedRef.current) {
              sendSignal({
                type: 'rtc:answer',
                targetMemberId: fromId,
                data: pc.localDescription.toJSON(),
              });
            }
          } else if (msg.event === 'rtc:answer') {
            if (pc.signalingState !== 'have-local-offer') return;
            entry.isSettingRemoteAnswerPending = true;
            try {
              await pc.setRemoteDescription(data as unknown as RTCSessionDescriptionInit);
              await flushIceQueue(entry);
            } finally {
              entry.isSettingRemoteAnswerPending = false;
            }
          } else if (msg.event === 'rtc:ice') {
            const candidate = data as unknown as RTCIceCandidateInit;
            if (!pc.remoteDescription) {
              // Queue ICE candidates safely until remote description is applied (max 100 per peer)
              if (entry.pendingIceCandidates.length < 100) {
                entry.pendingIceCandidates.push(candidate);
              }
              return;
            }
            try {
              await pc.addIceCandidate(candidate);
            } catch (err) {
              if (!entry.ignoreOffer) {
                console.warn(`[WebRTC] ICE candidate error for peer ${fromId}:`, err);
              }
            }
          }
        } catch (err) {
          console.warn(`[WebRTC] Signaling error (${msg.event}) with peer ${fromId}:`, err);
        }
      }
    });

    return () => {
      registerSignalHandler(null);
    };
  }, [
    registerSignalHandler,
    currentMember.id,
    ensurePeerEntry,
    sendOffer,
    broadcastMediaState,
    closePeer,
    syncPeerStreams,
    addReactionBubble,
    flushIceQueue,
    attachLocalSenders,
    sendSignal,
    setMediaError,
  ]);

  // Initial independent media acquisition + rtc:join announcement
  useEffect(() => {
    mountedRef.current = true;
    let cancelled = false;

    async function bootstrap() {
      const initErrors: string[] = [];
      let anyIframeBlock = false;

      if (typeof navigator !== 'undefined' && typeof navigator.mediaDevices?.getUserMedia === 'function') {
        if (session.initialMicEnabled) {
          try {
            const aStream = await acquireAudioStream(session.audioDeviceId || undefined);
            if (cancelled) {
              aStream.getTracks().forEach((t) => t.stop());
              return;
            }
            const aTrack = aStream.getAudioTracks()[0] ?? null;
            if (aTrack) {
              localAudioTrackRef.current = aTrack;
              aTrack.onended = () => {
                if (!mountedRef.current) return;
                setMicEnabled(false);
                broadcastMediaState({ micEnabled: false });
                setMediaError('Microphone was disconnected or stopped. Click Unmute to reconnect.', false);
                refreshDeviceList();
              };
              attachLocalAudioAnalyser(aTrack);
            } else {
              setMicEnabled(false);
            }
          } catch (err) {
            const info = describeMediaError('audio', err);
            initErrors.push(info.message);
            if (info.blockedByIframe) anyIframeBlock = true;
            setMicEnabled(false);
          }
        }

        if (session.initialCameraEnabled) {
          try {
            const vStream = await acquireVideoStream(session.videoDeviceId || undefined);
            if (cancelled) {
              vStream.getTracks().forEach((t) => t.stop());
              return;
            }
            const vTrack = vStream.getVideoTracks()[0] ?? null;
            if (vTrack) {
              localCamTrackRef.current = vTrack;
              vTrack.onended = () => {
                if (!mountedRef.current) return;
                setLocalCameraStream(null);
                setCameraEnabled(false);
                broadcastMediaState({ cameraEnabled: false });
                setMediaError('Camera was disconnected or stopped. Click Cam On to reconnect.', false);
                refreshDeviceList();
              };
              setLocalCameraStream(new MediaStream([vTrack]));
            } else {
              setCameraEnabled(false);
            }
          } catch (err) {
            const info = describeMediaError('video', err);
            initErrors.push(info.message);
            if (info.blockedByIframe) anyIframeBlock = true;
            setCameraEnabled(false);
          }
        }

        if (!cancelled && initErrors.length > 0) {
          setMediaError(initErrors.join(' '), anyIframeBlock);
        }
      } else {
        setMicEnabled(false);
        setCameraEnabled(false);
        setMediaError('This browser does not support live audio/video capture.', false);
      }

      if (cancelled) return;
      setMediaInitializing(false);
      await refreshDeviceList();

      // Announce authoritative join once local tracks are ready so initial offers carry media
      sendJoinAnnouncement();
      sendHeartbeat({ connectionStatus: 'connected' });
    }

    bootstrap();

    return () => {
      cancelled = true;
      mountedRef.current = false;
      sendSignal({ type: 'rtc:leave' });
      for (const id of Array.from(peersRef.current.keys())) {
        closePeer(id, false);
      }
      for (const t of reactionTimersRef.current) {
        window.clearTimeout(t);
      }
      reactionTimersRef.current = [];
      if (localAudioTrackRef.current) {
        localAudioTrackRef.current.stop();
        localAudioTrackRef.current = null;
      }
      if (localCamTrackRef.current) {
        localCamTrackRef.current.stop();
        localCamTrackRef.current = null;
      }
      if (localScreenTrackRef.current) {
        localScreenTrackRef.current.stop();
        localScreenTrackRef.current = null;
      }
      for (const entry of audioAnalysersRef.current.values()) {
        entry.ctx.close().catch(() => {});
      }
      audioAnalysersRef.current.clear();
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Re-join signaling & refresh roster automatically whenever WebSocket recovers after network drop
  useEffect(() => {
    const prev = prevWsStatusRef.current;
    prevWsStatusRef.current = wsStatus;
    if (!mediaInitializing && wsStatus === 'open' && prev !== 'open') {
      void refreshIceServers(false);
      sendJoinAnnouncement();
      onRefreshRef.current();
    }
  }, [wsStatus, mediaInitializing, refreshIceServers, sendJoinAnnouncement]);

  // Periodic heartbeat every 15s + clean leave on page unload
  useEffect(() => {
    const timer = window.setInterval(() => {
      const peerStates = Array.from(peersRef.current.values()).map((e) => e.pc.connectionState);
      const status =
        wsStatus !== 'open'
          ? 'reconnecting'
          : peerStates.some((s) => s === 'failed' || s === 'disconnected')
            ? 'reconnecting'
            : 'connected';
      void sendHeartbeat({ connectionStatus: status });
    }, 15_000);
    return () => window.clearInterval(timer);
  }, [sendHeartbeat, wsStatus]);

  useEffect(() => {
    const handleUnload = () => {
      sendSignal({ type: 'rtc:leave' });
      fetch(`/api/rooms/${roomCode}/meeting/leave`, {
        method: 'POST',
        credentials: 'include',
        keepalive: true,
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'IPLDugout2027',
        },
        body: '{}',
      }).catch(() => {});
    };
    window.addEventListener('pagehide', handleUnload);
    window.addEventListener('beforeunload', handleUnload);
    return () => {
      window.removeEventListener('pagehide', handleUnload);
      window.removeEventListener('beforeunload', handleUnload);
    };
  }, [roomCode, sendSignal]);

  // Manual recovery action for failed/disconnected peers or signaling drops
  const reconnectAll = useCallback(async () => {
    setMediaError(null, false);
    await refreshIceServers(true);
    sendJoinAnnouncement();
    for (const entry of peersRef.current.values()) {
      entry.iceRestartAttempts = 0;
      if (entry.pc.connectionState !== 'connected') {
        void sendOffer(entry, true);
      }
    }
    onRefreshRef.current();
  }, [refreshIceServers, sendJoinAnnouncement, sendOffer, setMediaError]);

  const toggleMic = useCallback(async () => {
    setMediaError(null, false);
    const existing = localAudioTrackRef.current;
    if (existing && existing.readyState === 'live') {
      const next = !micEnabled;
      existing.enabled = next;
      setMicEnabled(next);
      broadcastMediaState({ micEnabled: next });
      void sendHeartbeat();
      return;
    }

    try {
      const stream = await acquireAudioStream(activeAudioId || undefined);
      const track = stream.getAudioTracks()[0];
      if (!track) return;
      localAudioTrackRef.current = track;
      track.onended = () => {
        if (!mountedRef.current) return;
        setMicEnabled(false);
        broadcastMediaState({ micEnabled: false });
        refreshDeviceList();
      };
      for (const entry of peersRef.current.values()) {
        if (entry.audioSender) {
          await entry.audioSender.replaceTrack(track);
        } else {
          entry.audioSender = entry.pc.addTrack(track);
        }
      }
      attachLocalAudioAnalyser(track);
      setMicEnabled(true);
      broadcastMediaState({ micEnabled: true });
      void sendHeartbeat();
      await refreshDeviceList();
    } catch (err) {
      const info = describeMediaError('audio', err);
      setMediaError(info.message, info.blockedByIframe);
    }
  }, [activeAudioId, attachLocalAudioAnalyser, broadcastMediaState, micEnabled, refreshDeviceList, sendHeartbeat, setMediaError]);

  const toggleCamera = useCallback(async () => {
    setMediaError(null, false);
    if (cameraEnabled && localCamTrackRef.current) {
      const oldTrack = localCamTrackRef.current;
      localCamTrackRef.current = null;
      // Reuse cached camSender via replaceTrack(null) to avoid transceiver bloat on repeated toggles
      for (const entry of peersRef.current.values()) {
        if (entry.camSender) {
          await entry.camSender.replaceTrack(null).catch(() => {});
        }
      }
      oldTrack.stop();
      setLocalCameraStream(null);
      setCameraEnabled(false);
      broadcastMediaState({ cameraEnabled: false });
      void sendHeartbeat();
      return;
    }

    try {
      const stream = await acquireVideoStream(activeVideoId || undefined);
      const track = stream.getVideoTracks()[0];
      if (!track) return;
      localCamTrackRef.current = track;
      track.onended = () => {
        if (!mountedRef.current) return;
        localCamTrackRef.current = null;
        for (const entry of peersRef.current.values()) {
          if (entry.camSender) entry.camSender.replaceTrack(null).catch(() => {});
        }
        setLocalCameraStream(null);
        setCameraEnabled(false);
        broadcastMediaState({ cameraEnabled: false });
        refreshDeviceList();
      };
      setLocalCameraStream(new MediaStream([track]));
      for (const entry of peersRef.current.values()) {
        if (entry.camSender) {
          await entry.camSender.replaceTrack(track);
        } else {
          entry.camSender = entry.pc.addTrack(track);
        }
      }
      setCameraEnabled(true);
      broadcastMediaState({ cameraEnabled: true });
      void sendHeartbeat();
      await refreshDeviceList();
    } catch (err) {
      const info = describeMediaError('video', err);
      setMediaError(info.message, info.blockedByIframe);
    }
  }, [activeVideoId, broadcastMediaState, cameraEnabled, refreshDeviceList, sendHeartbeat, setMediaError]);

  const stopTabSharing = useCallback(() => {
    const oldTrack = localScreenTrackRef.current;
    if (oldTrack) {
      localScreenTrackRef.current = null;
      for (const entry of peersRef.current.values()) {
        if (entry.screenSender) {
          entry.screenSender.replaceTrack(null).catch(() => {});
        }
      }
      oldTrack.stop();
    }
    setLocalScreenStream(null);
    setIsScreenSharing(false);
    broadcastMediaState({ isScreenSharing: false });
    void sendHeartbeat({ isScreenSharing: false });
  }, [broadcastMediaState, sendHeartbeat]);

  const startTabSharing = useCallback(async () => {
    setMediaError(null, false);
    if (isScreenSharing) {
      stopTabSharing();
      return;
    }

    try {
      const { track } = await captureBrowserTabStream();
      localScreenTrackRef.current = track;
      setLocalScreenStream(new MediaStream([track]));
      track.onended = () => stopTabSharing();

      for (const entry of peersRef.current.values()) {
        if (entry.screenSender) {
          await entry.screenSender.replaceTrack(track);
        } else {
          entry.screenSender = entry.pc.addTrack(track);
        }
      }
      setIsScreenSharing(true);
      broadcastMediaState({ isScreenSharing: true });
      void sendHeartbeat({ isScreenSharing: true });
    } catch (err) {
      const info = describeMediaError('screen', err);
      setMediaError(info.message, info.blockedByIframe);
    }
  }, [broadcastMediaState, isScreenSharing, sendHeartbeat, setMediaError, stopTabSharing]);

  const switchAudioDevice = useCallback(
    async (deviceId: string) => {
      setActiveAudioId(deviceId);
      setMediaError(null, false);
      try {
        const stream = await acquireAudioStream(deviceId || undefined);
        const newTrack = stream.getAudioTracks()[0];
        if (!newTrack) return;
        newTrack.enabled = micEnabled;
        const oldTrack = localAudioTrackRef.current;
        localAudioTrackRef.current = newTrack;
        newTrack.onended = () => {
          if (!mountedRef.current) return;
          setMicEnabled(false);
          broadcastMediaState({ micEnabled: false });
          refreshDeviceList();
        };
        for (const entry of peersRef.current.values()) {
          if (entry.audioSender) {
            await entry.audioSender.replaceTrack(newTrack);
          } else {
            entry.audioSender = entry.pc.addTrack(newTrack);
          }
        }
        attachLocalAudioAnalyser(newTrack);
        oldTrack?.stop();
      } catch (err) {
        const info = describeMediaError('audio', err);
        setMediaError(info.message, info.blockedByIframe);
      }
    },
    [attachLocalAudioAnalyser, broadcastMediaState, micEnabled, refreshDeviceList, setMediaError],
  );

  const switchVideoDevice = useCallback(
    async (deviceId: string) => {
      setActiveVideoId(deviceId);
      if (!cameraEnabled) return;
      setMediaError(null, false);
      try {
        const stream = await acquireVideoStream(deviceId || undefined);
        const newTrack = stream.getVideoTracks()[0];
        if (!newTrack) return;
        const oldTrack = localCamTrackRef.current;
        localCamTrackRef.current = newTrack;
        newTrack.onended = () => {
          if (!mountedRef.current) return;
          localCamTrackRef.current = null;
          setLocalCameraStream(null);
          setCameraEnabled(false);
          broadcastMediaState({ cameraEnabled: false });
          refreshDeviceList();
        };
        setLocalCameraStream(new MediaStream([newTrack]));
        for (const entry of peersRef.current.values()) {
          if (entry.camSender) {
            await entry.camSender.replaceTrack(newTrack);
          } else {
            entry.camSender = entry.pc.addTrack(newTrack);
          }
        }
        oldTrack?.stop();
        broadcastMediaState();
      } catch (err) {
        const info = describeMediaError('video', err);
        setMediaError(info.message, info.blockedByIframe);
      }
    },
    [broadcastMediaState, cameraEnabled, refreshDeviceList, setMediaError],
  );

  const emitReaction = useCallback(
    (label: string) => {
      sendSignal({ type: 'rtc:reaction', label });
    },
    [sendSignal],
  );

  const removePeerConnection = useCallback(
    (memberId: number) => {
      closePeer(memberId, true);
    },
    [closePeer],
  );

  const sendLeaveSignal = useCallback(() => {
    stopTabSharing();
    sendSignal({ type: 'rtc:leave' });
  }, [sendSignal, stopTabSharing]);

  return {
    micEnabled,
    cameraEnabled,
    isScreenSharing,
    localCameraStream,
    localScreenStream,
    remotePeers,
    speakingIds,
    bannerError,
    bannerIframeBlocked,
    mediaInitializing,
    autoplayBlocked,
    setAutoplayBlocked,
    floatingReactions,
    audioDevices,
    videoDevices,
    activeAudioId,
    activeVideoId,
    turnConfigured,
    setMediaError,
    refreshDeviceList,
    toggleMic,
    toggleCamera,
    startTabSharing,
    stopTabSharing,
    switchAudioDevice,
    switchVideoDevice,
    emitReaction,
    reconnectAll,
    removePeerConnection,
    sendLeaveSignal,
  };
}
