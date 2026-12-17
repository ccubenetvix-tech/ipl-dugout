import {
  Lock,
  MessageSquare,
  Mic,
  Send,
  Square,
  Trash2,
  Volume2,
  X,
} from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { apiRequest } from '../lib/api.ts';
import type { RoomChatMessage } from '../types/ipl.ts';

interface RoomChatPanelProps {
  roomCode: string;
  roomName: string;
  roomStatus: 'active' | 'locked' | 'closed';
  currentMemberId: number;
  onlineCount: number;
  messages: RoomChatMessage[];
  loadingHistory: boolean;
  isOpen: boolean;
  onClose: () => void;
  onMessageCreated: (msg: RoomChatMessage) => void;
}

function formatDuration(seconds: number | null | undefined): string {
  const s = Math.max(0, Math.round(seconds ?? 0));
  const mins = Math.floor(s / 60);
  const rem = s % 60;
  return `${mins}:${String(rem).padStart(2, '0')}`;
}

export function RoomChatPanel({
  roomCode,
  roomName,
  roomStatus,
  currentMemberId,
  onlineCount,
  messages,
  loadingHistory,
  isOpen,
  onClose,
  onMessageCreated,
}: RoomChatPanelProps) {
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Voice note recorder state (Version 1: voice notes only; architecture leaves room for V2 calling)
  const [recState, setRecState] = useState<'idle' | 'recording' | 'preview'>('idle');
  const [recSeconds, setRecSeconds] = useState(0);
  const [previewBlob, setPreviewBlob] = useState<Blob | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<BlobPart[]>([]);
  const timerRef = useRef<number | null>(null);
  const startedAtRef = useRef<number>(0);
  const listEndRef = useRef<HTMLDivElement | null>(null);

  const isClosed = roomStatus === 'closed';

  useEffect(() => {
    if (isOpen) {
      listEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages.length, isOpen]);

  // Cleanup recorder & preview URL on unmount or room close
  const stopMediaTracks = () => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (mediaStreamRef.current) {
      for (const track of mediaStreamRef.current.getTracks()) {
        track.stop();
      }
      mediaStreamRef.current = null;
    }
  };

  useEffect(() => {
    if (isClosed) {
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        mediaRecorderRef.current.stop();
      }
      stopMediaTracks();
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      setPreviewBlob(null);
      setPreviewUrl(null);
      setRecState('idle');
    }
  }, [isClosed, previewUrl]);

  useEffect(() => {
    return () => {
      stopMediaTracks();
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  const handleSendText = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = text.trim();
    if (!trimmed || sending || isClosed) return;

    setSending(true);
    setErrorMsg(null);
    try {
      const res = await apiRequest<{ message: RoomChatMessage }>(
        `/api/rooms/${roomCode}/chat`,
        {
          method: 'POST',
          body: JSON.stringify({ body: trimmed }),
        },
      );
      setText('');
      onMessageCreated(res.message);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to send message.');
    } finally {
      setSending(false);
    }
  };

  const startRecording = async () => {
    if (isClosed || recState !== 'idle') return;
    setErrorMsg(null);

    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setErrorMsg('Voice recording is not supported in this browser.');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaStreamRef.current = stream;

      const preferredTypes = [
        'audio/webm;codecs=opus',
        'audio/webm',
        'audio/ogg;codecs=opus',
        'audio/mp4',
      ];
      const chosenType = preferredTypes.find((t) => MediaRecorder.isTypeSupported(t)) || '';
      const recorder = chosenType
        ? new MediaRecorder(stream, { mimeType: chosenType })
        : new MediaRecorder(stream);

      chunksRef.current = [];
      mediaRecorderRef.current = recorder;
      startedAtRef.current = Date.now();
      setRecSeconds(0);
      setRecState('recording');

      timerRef.current = window.setInterval(() => {
        const elapsed = Math.floor((Date.now() - startedAtRef.current) / 1000);
        setRecSeconds(elapsed);
        if (elapsed >= 120) {
          recorder.stop();
        }
      }, 250);

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          chunksRef.current.push(ev.data);
        }
      };

      recorder.onstop = () => {
        stopMediaTracks();
        const mimeType = recorder.mimeType || chosenType || 'audio/webm';
        const blob = new Blob(chunksRef.current, { type: mimeType });
        chunksRef.current = [];
        if (blob.size === 0) {
          setRecState('idle');
          return;
        }
        const url = URL.createObjectURL(blob);
        setPreviewBlob(blob);
        setPreviewUrl(url);
        setRecSeconds(Math.max(1, Math.round((Date.now() - startedAtRef.current) / 1000)));
        setRecState('preview');
      };

      recorder.start(250);
    } catch {
      stopMediaTracks();
      setRecState('idle');
      setErrorMsg('Microphone access is required to record voice notes.');
    }
  };

  const stopRecording = () => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state === 'recording') {
      mediaRecorderRef.current.stop();
    }
  };

  const cancelRecording = () => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state === 'recording') {
      mediaRecorderRef.current.ondataavailable = null;
      mediaRecorderRef.current.onstop = null;
      mediaRecorderRef.current.stop();
    }
    stopMediaTracks();
    chunksRef.current = [];
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setPreviewUrl(null);
    setPreviewBlob(null);
    setRecSeconds(0);
    setRecState('idle');
  };

  const sendVoiceNote = async () => {
    if (!previewBlob || sending || isClosed) return;
    setSending(true);
    setErrorMsg(null);
    try {
      const contentType = previewBlob.type || 'audio/webm';
      const res = await fetch(`/api/rooms/${roomCode}/chat/audio`, {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': contentType,
          'X-Requested-With': 'IPLDugout2027',
          'X-Audio-Duration': String(Math.max(1, recSeconds)),
        },
        body: previewBlob,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data?.error || 'Failed to send voice note.');
      }
      onMessageCreated(data.message as RoomChatMessage);
      cancelRecording();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to send voice note.');
    } finally {
      setSending(false);
    }
  };

  if (!isOpen) return null;

  return (
    <>
      {/* Mobile Backdrop */}
      <div
        className="fixed inset-0 z-40 bg-[#080F1D]/75 backdrop-blur-xs lg:hidden"
        onClick={onClose}
        aria-hidden="true"
      />

      <aside
        className="fixed inset-y-0 right-0 z-50 flex w-full max-w-[380px] flex-col border-l border-[#23314F] bg-[#0B1528] shadow-2xl lg:static lg:z-auto lg:h-screen lg:sticky lg:top-0 lg:w-[350px] xl:w-[375px] lg:shrink-0 lg:shadow-none"
        aria-label="Room Chat Panel"
      >
        {/* Chat Header */}
        <div className="flex items-center justify-between gap-3 border-b border-[#23314F] bg-[#111D32] px-4 py-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="flex h-9 w-9 items-center justify-center rounded-full bg-[#168BFF]/20 text-[#20D9FF] shrink-0">
              <MessageSquare className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="text-sm font-bold text-[#F8FAFC] truncate">
                {roomName} Chat
              </div>
              <div className="text-[11px] text-[#A3B3C9] flex items-center gap-1.5">
                <span className="font-mono text-[#20D9FF]">{roomCode}</span>
                <span aria-hidden="true">·</span>
                {isClosed ? (
                  <span className="text-[#EF4444]">Closed</span>
                ) : (
                  <span className="text-[#22C55E]">{onlineCount} online</span>
                )}
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-[#23314F] bg-[#080F1D] p-1.5 text-[#A3B3C9] hover:text-[#F8FAFC] cursor-pointer"
            aria-label="Collapse chat panel"
            title="Collapse chat"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Messages Feed */}
        <div className="flex-1 overflow-y-auto px-3.5 py-4 space-y-3 bg-[#080F1D]/80">
          {isClosed ? (
            <div className="my-10 rounded-xl border border-[#EF4444]/40 bg-[#EF4444]/10 p-4 text-center space-y-2">
              <Lock className="mx-auto h-6 w-6 text-[#EF4444]" />
              <div className="text-sm font-semibold text-[#F8FAFC]">
                Room Chat Permanently Deleted
              </div>
              <p className="text-xs text-[#A3B3C9]">
                This room has been permanently closed. All messages and voice notes have been removed and chat is disabled.
              </p>
            </div>
          ) : loadingHistory ? (
            <div className="space-y-3">
              {Array.from({ length: 4 }).map((_, idx) => (
                <div key={idx} className="h-14 animate-pulse rounded-xl bg-[#111D32]" />
              ))}
            </div>
          ) : messages.length === 0 ? (
            <div className="my-12 rounded-xl border border-dashed border-[#23314F] p-5 text-center">
              <p className="text-xs text-[#A3B3C9]">
                No messages yet in <span className="font-mono text-[#20D9FF]">{roomCode}</span>. Send a text or record a voice note to start strategizing!
              </p>
            </div>
          ) : (
            messages.map((msg) => {
              const isMine = msg.memberId === currentMemberId;
              const timeStr = new Date(msg.createdAt).toLocaleTimeString([], {
                hour: '2-digit',
                minute: '2-digit',
              });

              return (
                <div
                  key={msg.id}
                  className={`flex ${isMine ? 'justify-end' : 'justify-start'}`}
                >
                  <div
                    className={`max-w-[85%] rounded-2xl px-3.5 py-2.5 text-xs shadow-sm ${
                      isMine
                        ? 'rounded-br-xs bg-[#168BFF] text-[#F8FAFC]'
                        : 'rounded-bl-xs border border-[#23314F] bg-[#192A43] text-[#F8FAFC]'
                    }`}
                  >
                    <div
                      className={`mb-1 flex items-center justify-between gap-3 text-[11px] font-semibold ${
                        isMine ? 'text-[#E0F2FE]' : 'text-[#20D9FF]'
                      }`}
                    >
                      <span className="truncate">{isMine ? 'You' : msg.senderName}</span>
                      <span
                        className={`font-mono text-[10px] shrink-0 ${
                          isMine ? 'text-[#DBEAFE]' : 'text-[#A3B3C9]'
                        }`}
                      >
                        {timeStr}
                      </span>
                    </div>

                    {msg.messageType === 'audio' && msg.audioUrl ? (
                      <div className="space-y-1.5">
                        <div className="flex items-center gap-1.5 text-[11px] opacity-90">
                          <Volume2 className="w-3.5 h-3.5 shrink-0" />
                          <span>Voice Note · {formatDuration(msg.audioDurationSec)}</span>
                        </div>
                        <audio
                          controls
                          preload="metadata"
                          src={msg.audioUrl}
                          className="h-8 w-56 max-w-full rounded"
                        />
                      </div>
                    ) : (
                      <p className="whitespace-pre-wrap break-words text-[13px] leading-relaxed">
                        {msg.body}
                      </p>
                    )}
                  </div>
                </div>
              );
            })
          )}
          <div ref={listEndRef} />
        </div>

        {/* Footer Composer */}
        {!isClosed && (
          <div className="border-t border-[#23314F] bg-[#111D32] p-3 space-y-2">
            {errorMsg && (
              <div className="rounded-lg border border-[#EF4444]/40 bg-[#EF4444]/10 px-2.5 py-1.5 text-[11px] text-[#EF4444]">
                {errorMsg}
              </div>
            )}

            {recState === 'recording' ? (
              <div className="flex items-center justify-between gap-2 rounded-xl border border-[#EF4444]/50 bg-[#080F1D] px-3 py-2">
                <div className="flex items-center gap-2 text-xs font-medium text-[#EF4444]">
                  <span className="h-2.5 w-2.5 rounded-full bg-[#EF4444] animate-pulse" />
                  <span>Recording {formatDuration(recSeconds)}</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={cancelRecording}
                    className="rounded-lg border border-[#23314F] px-2.5 py-1 text-xs text-[#A3B3C9] hover:text-[#F8FAFC] cursor-pointer"
                    title="Cancel recording"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={stopRecording}
                    className="inline-flex items-center gap-1 rounded-lg bg-[#EF4444] px-2.5 py-1 text-xs font-semibold text-[#F8FAFC] cursor-pointer"
                  >
                    <Square className="w-3 h-3 fill-current" /> Stop
                  </button>
                </div>
              </div>
            ) : recState === 'preview' && previewUrl ? (
              <div className="rounded-xl border border-[#20D9FF]/50 bg-[#080F1D] p-2.5 space-y-2">
                <div className="flex items-center justify-between text-[11px] text-[#A3B3C9]">
                  <span>Preview Voice Note ({formatDuration(recSeconds)})</span>
                  <button
                    type="button"
                    onClick={cancelRecording}
                    className="inline-flex items-center gap-1 text-[#EF4444] hover:underline cursor-pointer"
                  >
                    <Trash2 className="w-3 h-3" /> Discard
                  </button>
                </div>
                <div className="flex items-center gap-2">
                  <audio controls src={previewUrl} className="h-8 flex-1 min-w-0" />
                  <button
                    type="button"
                    disabled={sending}
                    onClick={sendVoiceNote}
                    className="inline-flex items-center gap-1 rounded-lg bg-[#FFC928] px-3 py-1.5 text-xs font-bold text-[#080F1D] hover:bg-[#ffd552] disabled:opacity-50 cursor-pointer shrink-0"
                  >
                    <Send className="w-3.5 h-3.5" />
                    Send
                  </button>
                </div>
              </div>
            ) : (
              <form onSubmit={handleSendText} className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={startRecording}
                  className="rounded-lg border border-[#23314F] bg-[#080F1D] p-2 text-[#20D9FF] hover:border-[#20D9FF] cursor-pointer shrink-0"
                  aria-label="Record voice message"
                  title="Record voice note"
                >
                  <Mic className="w-4 h-4" />
                </button>
                <input
                  type="text"
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  maxLength={1000}
                  placeholder="Message your dugout..."
                  aria-label="Message your dugout"
                  className="flex-1 min-w-0 rounded-lg border border-[#23314F] bg-[#080F1D] px-3 py-2 text-xs text-[#F8FAFC] placeholder:text-[#A3B3C9]/60 focus:border-[#20D9FF] focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={sending || !text.trim()}
                  className="rounded-lg bg-[#FFC928] p-2 text-[#080F1D] hover:bg-[#ffd552] disabled:opacity-45 cursor-pointer shrink-0"
                  aria-label="Send message"
                >
                  <Send className="w-4 h-4" />
                </button>
              </form>
            )}
          </div>
        )}
      </aside>
    </>
  );
}
