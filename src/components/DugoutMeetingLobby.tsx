import {
  AlertTriangle,
  Camera,
  CameraOff,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Mic,
  MicOff,
  SlidersHorizontal,
  Video,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  acquireAudioStream,
  acquireVideoStream,
  describeMediaError,
  isRunningInIframe,
} from '../lib/media.ts';
import type { DugoutMeetingPayload, RoomMemberInfo } from '../types/ipl.ts';

export interface LobbyJoinOptions {
  micEnabled: boolean;
  cameraEnabled: boolean;
  audioDeviceId: string;
  videoDeviceId: string;
}

interface DugoutMeetingLobbyProps {
  roomCode: string;
  roomName: string;
  currentMember: RoomMemberInfo;
  meetingState: DugoutMeetingPayload | null;
  loading: boolean;
  joining: boolean;
  joinError: string | null;
  onRefresh: () => void;
  onJoin: (opts: LobbyJoinOptions) => Promise<void>;
}

export function DugoutMeetingLobby({
  roomName,
  currentMember,
  meetingState,
  loading,
  joining,
  joinError,
  onJoin,
}: DugoutMeetingLobbyProps) {
  const [micEnabled, setMicEnabled] = useState(true);
  const [cameraEnabled, setCameraEnabled] = useState(false);
  const [audioDevices, setAudioDevices] = useState<MediaDeviceInfo[]>([]);
  const [videoDevices, setVideoDevices] = useState<MediaDeviceInfo[]>([]);
  const [selectedAudioId, setSelectedAudioId] = useState('');
  const [selectedVideoId, setSelectedVideoId] = useState('');
  const [mediaError, setMediaError] = useState<string | null>(null);
  const [mediaBlockedByIframe, setMediaBlockedByIframe] = useState(false);
  const [audioLevel, setAudioLevel] = useState(0);
  const [devicesOpen, setDevicesOpen] = useState(false);

  const previewVideoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const rafRef = useRef<number | null>(null);

  const stopPreview = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }
    if (previewVideoRef.current) {
      previewVideoRef.current.srcObject = null;
    }
    setAudioLevel(0);
  }, []);

  const refreshDevices = useCallback(async () => {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.enumerateDevices) return;
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      const mics = devices.filter((d) => d.kind === 'audioinput');
      const cams = devices.filter((d) => d.kind === 'videoinput');
      setAudioDevices(mics);
      setVideoDevices(cams);
      if (selectedAudioId && !mics.some((d) => d.deviceId === selectedAudioId)) {
        setSelectedAudioId(mics[0]?.deviceId ?? '');
      } else if (!selectedAudioId && mics[0]?.deviceId) {
        setSelectedAudioId(mics[0].deviceId);
      }
      if (selectedVideoId && !cams.some((d) => d.deviceId === selectedVideoId)) {
        setSelectedVideoId(cams[0]?.deviceId ?? '');
      } else if (!selectedVideoId && cams[0]?.deviceId) {
        setSelectedVideoId(cams[0].deviceId);
      }
    } catch {
      // ignore enumeration errors
    }
  }, [selectedAudioId, selectedVideoId]);

  useEffect(() => {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.addEventListener) return;
    const handleChange = () => {
      void refreshDevices();
    };
    navigator.mediaDevices.addEventListener('devicechange', handleChange);
    return () => {
      navigator.mediaDevices.removeEventListener('devicechange', handleChange);
    };
  }, [refreshDevices]);

  // Independent mic/cam preview so one failure never disables the other
  useEffect(() => {
    let cancelled = false;

    async function syncPreview() {
      stopPreview();
      setMediaError(null);
      setMediaBlockedByIframe(false);

      if (!micEnabled && !cameraEnabled) {
        await refreshDevices();
        return;
      }

      if (typeof navigator === 'undefined' || typeof navigator.mediaDevices?.getUserMedia !== 'function') {
        setMediaError('This browser does not support camera or microphone access.');
        return;
      }

      const combined = new MediaStream();
      const errors: string[] = [];
      let anyIframeBlock = false;

      if (micEnabled) {
        try {
          const aStream = await acquireAudioStream(selectedAudioId || undefined);
          if (cancelled) {
            aStream.getTracks().forEach((t) => t.stop());
            return;
          }
          for (const t of aStream.getAudioTracks()) combined.addTrack(t);
        } catch (err) {
          const info = describeMediaError('audio', err);
          errors.push(info.message);
          if (info.blockedByIframe) anyIframeBlock = true;
          if (!cancelled) setMicEnabled(false);
        }
      }

      if (cameraEnabled) {
        try {
          const vStream = await acquireVideoStream(selectedVideoId || undefined);
          if (cancelled) {
            vStream.getTracks().forEach((t) => t.stop());
            return;
          }
          for (const t of vStream.getVideoTracks()) combined.addTrack(t);
        } catch (err) {
          const info = describeMediaError('video', err);
          errors.push(info.message);
          if (info.blockedByIframe) anyIframeBlock = true;
          if (!cancelled) setCameraEnabled(false);
        }
      }

      if (cancelled) {
        combined.getTracks().forEach((t) => t.stop());
        return;
      }

      streamRef.current = combined;

      if (previewVideoRef.current && combined.getVideoTracks().length > 0) {
        previewVideoRef.current.srcObject = new MediaStream(combined.getVideoTracks());
        previewVideoRef.current.play().catch(() => {});
      }

      if (combined.getAudioTracks().length > 0) {
        try {
          const ctx = new AudioContext();
          audioCtxRef.current = ctx;
          const source = ctx.createMediaStreamSource(new MediaStream(combined.getAudioTracks()));
          const analyser = ctx.createAnalyser();
          analyser.fftSize = 128;
          source.connect(analyser);
          const data = new Uint8Array(analyser.frequencyBinCount);
          const tick = () => {
            if (cancelled) return;
            analyser.getByteFrequencyData(data);
            const avg = data.reduce((a, b) => a + b, 0) / data.length;
            setAudioLevel(Math.min(100, Math.round((avg / 140) * 100)));
            rafRef.current = requestAnimationFrame(tick);
          };
          tick();
        } catch {
          // optional audio meter
        }
      }

      if (errors.length > 0) {
        setMediaError(errors.join(' '));
        setMediaBlockedByIframe(anyIframeBlock);
      }

      await refreshDevices();
    }

    syncPreview();
    return () => {
      cancelled = true;
      stopPreview();
    };
  }, [micEnabled, cameraEnabled, selectedAudioId, selectedVideoId, stopPreview, refreshDevices]);

  const participants = meetingState?.participants ?? [];
  const isMeetingLive = meetingState?.meeting?.status === 'active' && participants.length > 0;
  const isClosed = meetingState?.roomStatus === 'closed';
  const isFull =
    participants.length >= (meetingState?.maxParticipants ?? 10) &&
    !meetingState?.myParticipant;

  const handleJoinClick = async () => {
    stopPreview();
    await new Promise((resolve) => setTimeout(resolve, 200));
    await onJoin({
      micEnabled,
      cameraEnabled,
      audioDeviceId: selectedAudioId,
      videoDeviceId: selectedVideoId,
    });
  };

  return (
    <div className="mx-auto flex min-h-[calc(100vh-200px)] max-w-5xl items-center py-6">
      <div className="w-full space-y-5">
        {isClosed && (
          <div className="flex items-start gap-2.5 rounded-xl border border-[#EF4444]/40 bg-[#EF4444]/10 p-4 text-xs text-[#FCA5A5]">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#EF4444]" />
            <span>This room is permanently closed. Meetings cannot be started or joined.</span>
          </div>
        )}

        <div className="grid grid-cols-1 items-center gap-8 lg:grid-cols-12">
          {/* Left: Clean 16:9 Camera Preview */}
          <div className="space-y-3 lg:col-span-7">
            <div className="relative aspect-video overflow-hidden rounded-2xl border border-[#23314F] bg-[#0B1528] shadow-2xl">
              {cameraEnabled ? (
                <video
                  ref={previewVideoRef}
                  autoPlay
                  playsInline
                  muted
                  className="h-full w-full -scale-x-100 object-cover"
                />
              ) : (
                <div className="flex h-full w-full flex-col items-center justify-center gap-3 bg-gradient-to-b from-[#13233E] to-[#080F1D]">
                  <div className="flex h-20 w-20 items-center justify-center rounded-full border-2 border-[#20D9FF]/80 bg-[#192A43] font-display text-2xl font-bold text-[#F8FAFC]">
                    {currentMember.initials}
                  </div>
                  <p className="text-xs text-[#A3B3C9]">Camera is off</p>
                </div>
              )}

              {/* Subtle bottom scrim behind floating controls */}
              <div
                className="pointer-events-none absolute inset-x-0 bottom-0 h-20 bg-gradient-to-t from-[#050A14]/80 to-transparent"
                aria-hidden="true"
              />

              {/* Centered Circular Mic & Camera Controls */}
              <div className="absolute bottom-4 left-1/2 flex -translate-x-1/2 items-center gap-3">
                <button
                  type="button"
                  onClick={() => setMicEnabled((v) => !v)}
                  aria-label={micEnabled ? 'Mute microphone' : 'Unmute microphone'}
                  className={`flex h-12 w-12 cursor-pointer items-center justify-center rounded-full border transition-colors ${
                    micEnabled
                      ? 'border-[#33486F] bg-[#111D32]/90 text-[#F8FAFC] hover:bg-[#192A43]'
                      : 'border-[#EF4444] bg-[#EF4444] text-[#F8FAFC] hover:bg-[#dc2626]'
                  }`}
                >
                  {micEnabled ? <Mic className="h-5 w-5" /> : <MicOff className="h-5 w-5" />}
                </button>
                <button
                  type="button"
                  onClick={() => setCameraEnabled((v) => !v)}
                  aria-label={cameraEnabled ? 'Turn camera off' : 'Turn camera on'}
                  className={`flex h-12 w-12 cursor-pointer items-center justify-center rounded-full border transition-colors ${
                    cameraEnabled
                      ? 'border-[#20D9FF]/70 bg-[#111D32]/90 text-[#20D9FF] hover:bg-[#192A43]'
                      : 'border-[#33486F] bg-[#111D32]/90 text-[#CBD5E1] hover:bg-[#192A43]'
                  }`}
                >
                  {cameraEnabled ? (
                    <Camera className="h-5 w-5" />
                  ) : (
                    <CameraOff className="h-5 w-5" />
                  )}
                </button>
              </div>
            </div>

            {mediaError && (
              <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-[#F59E0B]/40 bg-[#F59E0B]/10 px-3.5 py-2.5 text-xs text-[#FDE68A]">
                <span className="min-w-[200px] flex-1">{mediaError}</span>
                {(mediaBlockedByIframe || isRunningInIframe()) && typeof window !== 'undefined' && (
                  <a
                    href={window.location.href}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-[#FFC928] px-3 py-1.5 text-[11px] font-bold text-[#080F1D] hover:bg-[#ffd552]"
                  >
                    <ExternalLink className="h-3.5 w-3.5" /> Open Full Tab
                  </a>
                )}
              </div>
            )}
          </div>

          {/* Right: Focused Join Panel */}
          <div className="space-y-6 lg:col-span-5">
            <div className="space-y-2 text-center lg:text-left">
              <p className="text-xs font-medium text-[#A3B3C9]">
                {roomName}
                {isMeetingLive && (
                  <>
                    <span className="mx-2 text-[#475569]">·</span>
                    <span className="text-[#22C55E] tabular-nums">
                      {participants.length} in call
                    </span>
                  </>
                )}
              </p>
              <h1 className="font-display text-2xl font-bold text-[#F8FAFC] sm:text-3xl">
                {currentMember.displayName}
              </h1>
              <p className="text-sm text-[#A3B3C9]">
                {micEnabled && cameraEnabled
                  ? 'Mic & camera ready'
                  : micEnabled
                    ? 'Audio-only'
                    : cameraEnabled
                      ? 'Camera on · Mic muted'
                      : 'Joining muted'}
              </p>
            </div>

            <div className="space-y-3">
              {joinError && (
                <div className="rounded-xl border border-[#EF4444]/40 bg-[#EF4444]/10 px-3.5 py-2.5 text-xs text-[#FCA5A5]">
                  {joinError}
                </div>
              )}

              <button
                type="button"
                onClick={handleJoinClick}
                disabled={joining || loading || isClosed || isFull}
                className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-[#FFC928] px-6 py-3.5 text-sm font-bold text-[#080F1D] transition-colors hover:bg-[#ffd552] disabled:cursor-not-allowed disabled:opacity-45"
              >
                <Video className="h-4 w-4" />
                {joining
                  ? 'Joining...'
                  : isClosed
                    ? 'Room Closed'
                    : isFull
                      ? 'Meeting Full'
                      : 'Join Meeting'}
              </button>

              {isRunningInIframe() && typeof window !== 'undefined' && !mediaError && (
                <div className="flex justify-center lg:justify-start">
                  <a
                    href={window.location.href}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 text-xs text-[#94A3B8] hover:text-[#20D9FF]"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    Having mic or camera issues? Open in full tab
                  </a>
                </div>
              )}
            </div>

            {/* Expandable Device Settings (Collapsed by default) */}
            <div className="rounded-xl border border-[#1E2E4A] bg-[#0D1729]/80">
              <button
                type="button"
                onClick={() => setDevicesOpen((v) => !v)}
                className="flex w-full cursor-pointer items-center justify-between px-4 py-3 text-xs font-medium text-[#CBD5E1] hover:text-[#F8FAFC]"
              >
                <span className="inline-flex items-center gap-2">
                  <SlidersHorizontal className="h-3.5 w-3.5 text-[#20D9FF]" />
                  Device Settings
                </span>
                {devicesOpen ? (
                  <ChevronUp className="h-4 w-4 text-[#94A3B8]" />
                ) : (
                  <ChevronDown className="h-4 w-4 text-[#94A3B8]" />
                )}
              </button>

              {devicesOpen && (
                <div className="space-y-3 border-t border-[#1E2E4A] p-4">
                  <div className="flex items-center gap-2.5">
                    <Mic
                      className={`h-3.5 w-3.5 shrink-0 ${micEnabled ? 'text-[#22C55E]' : 'text-[#64748B]'}`}
                    />
                    <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-[#080F1D]">
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-[#22C55E] to-[#20D9FF] transition-[width] duration-75"
                        style={{ width: `${micEnabled ? audioLevel : 0}%` }}
                      />
                    </div>
                  </div>

                  <label className="block space-y-1">
                    <span className="text-[11px] font-medium text-[#A3B3C9]">Microphone</span>
                    <select
                      value={selectedAudioId}
                      onChange={(e) => setSelectedAudioId(e.target.value)}
                      className="w-full rounded-lg border border-[#23314F] bg-[#080F1D] px-3 py-2 text-xs text-[#F8FAFC] focus:border-[#20D9FF] focus:outline-none"
                    >
                      {audioDevices.length === 0 ? (
                        <option value="">Default microphone</option>
                      ) : (
                        audioDevices.map((d, i) => (
                          <option key={d.deviceId || i} value={d.deviceId}>
                            {d.label || `Microphone ${i + 1}`}
                          </option>
                        ))
                      )}
                    </select>
                  </label>

                  <label className="block space-y-1">
                    <span className="text-[11px] font-medium text-[#A3B3C9]">Camera</span>
                    <select
                      value={selectedVideoId}
                      onChange={(e) => setSelectedVideoId(e.target.value)}
                      className="w-full rounded-lg border border-[#23314F] bg-[#080F1D] px-3 py-2 text-xs text-[#F8FAFC] focus:border-[#20D9FF] focus:outline-none"
                    >
                      {videoDevices.length === 0 ? (
                        <option value="">Default camera</option>
                      ) : (
                        videoDevices.map((d, i) => (
                          <option key={d.deviceId || i} value={d.deviceId}>
                            {d.label || `Camera ${i + 1}`}
                          </option>
                        ))
                      )}
                    </select>
                  </label>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
