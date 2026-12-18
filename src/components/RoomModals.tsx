import { Check, Copy, Link2, Send, Share2, X } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { apiRequest, buildInviteUrl, getCapturedUtmSource, normalizeRoomCodeInput } from '../lib/api.ts';
import type { RoomInfo, RoomMemberInfo } from '../types/ipl.ts';

interface CreateRoomModalProps {
  open: boolean;
  onClose: () => void;
  onRoomEntered: (room: RoomInfo, member: RoomMemberInfo) => void;
}

export function CreateRoomModal({ open, onClose, onRoomEntered }: CreateRoomModalProps) {
  const [displayName, setDisplayName] = useState('');
  const [roomName, setRoomName] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [createdResult, setCreatedResult] = useState<{
    room: RoomInfo;
    member: RoomMemberInfo;
  } | null>(null);
  const [copiedKey, setCopiedKey] = useState<'id' | 'link' | null>(null);
  const [idempotencyKey, setIdempotencyKey] = useState(
    () => `rm_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`,
  );

  useEffect(() => {
    if (open) {
      setIdempotencyKey(`rm_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`);
    }
  }, [open]);

  if (!open) return null;

  const inviteUrl = createdResult ? buildInviteUrl(createdResult.room.code) : '';

  const telegramShareHref = createdResult
    ? `https://t.me/share/url?url=${encodeURIComponent(
        `${inviteUrl}?utm_source=telegram`,
      )}&text=${encodeURIComponent(
        `Join my WICKETVERSE strategy room "${createdResult.room.name}"! Room ID: ${createdResult.room.code}`,
      )}`
    : '#';

  const whatsappShareHref = createdResult
    ? `https://wa.me/?text=${encodeURIComponent(
        `Join my WICKETVERSE room "${createdResult.room.name}"!\nRoom ID: ${createdResult.room.code}\nInvite Link: ${inviteUrl}?utm_source=whatsapp`,
      )}`
    : '#';

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setError(null);
    setSubmitting(true);
    try {
      const data = await apiRequest<{ room: RoomInfo; member: RoomMemberInfo }>(
        '/api/rooms/create',
        {
          method: 'POST',
          body: JSON.stringify({
            displayName,
            roomName,
            utmSource: getCapturedUtmSource(),
            idempotencyKey,
          }),
        },
      );
      setCreatedResult(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create room.');
    } finally {
      setSubmitting(false);
    }
  };

  const copyText = async (text: string, key: 'id' | 'link') => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      // clipboard blocked
    }
  };

  const resetAndClose = () => {
    setCreatedResult(null);
    setError(null);
    setDisplayName('');
    setRoomName('');
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#080F1D]/85 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="create-room-title"
    >
      <div className="w-full max-w-md rounded-xl border border-[#23314F] bg-[#111D32] p-6 shadow-2xl">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 id="create-room-title" className="font-display text-xl font-bold text-[#F8FAFC]">
              {createdResult ? 'Room Ready' : 'Create Private Room'}
            </h2>
            <p className="mt-1 text-sm text-[#A3B3C9]">
              {createdResult
                ? 'Share your Room ID or invitation link with up to 9 friends.'
                : 'Start a private IPL 2027 strategy room (up to 10 members).'}
            </p>
          </div>
          <button
            type="button"
            onClick={resetAndClose}
            className="rounded-lg p-1.5 text-[#A3B3C9] hover:bg-[#192A43] hover:text-[#F8FAFC] cursor-pointer"
            aria-label="Close modal"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {!createdResult ? (
          <form onSubmit={handleCreate} className="mt-6 space-y-4">
            <div>
              <label
                htmlFor="create-display-name"
                className="block text-sm font-medium text-[#F8FAFC]"
              >
                Display Name
              </label>
              <input
                id="create-display-name"
                type="text"
                required
                minLength={2}
                maxLength={32}
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="e.g. Aarav Mehta"
                className="mt-1.5 w-full rounded-lg border border-[#23314F] bg-[#080F1D] px-3.5 py-2.5 text-sm text-[#F8FAFC] placeholder:text-[#A3B3C9]/50 focus:border-[#20D9FF] focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="create-room-name"
                className="block text-sm font-medium text-[#F8FAFC]"
              >
                Room Name <span className="text-[#A3B3C9] font-normal">(optional)</span>
              </label>
              <input
                id="create-room-name"
                type="text"
                maxLength={60}
                value={roomName}
                onChange={(e) => setRoomName(e.target.value)}
                placeholder="e.g. Mumbai Superstars League"
                className="mt-1.5 w-full rounded-lg border border-[#23314F] bg-[#080F1D] px-3.5 py-2.5 text-sm text-[#F8FAFC] placeholder:text-[#A3B3C9]/50 focus:border-[#20D9FF] focus:outline-none"
              />
            </div>

            {error && (
              <div className="rounded-lg border border-[#EF4444]/40 bg-[#EF4444]/10 px-3.5 py-2.5 text-sm text-[#EF4444]">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full rounded-lg bg-[#FFC928] px-4 py-2.5 text-sm font-semibold text-[#080F1D] hover:bg-[#ffd552] disabled:opacity-50 transition-colors cursor-pointer"
            >
              {submitting ? 'Creating Room...' : 'Create Room & Generate ID'}
            </button>
          </form>
        ) : (
          <div className="mt-6 space-y-5">
            <div className="rounded-lg border border-[#23314F] bg-[#080F1D] p-4">
              <div className="text-xs font-medium text-[#A3B3C9]">Unique Room ID</div>
              <div className="mt-2 flex items-center justify-between gap-3">
                <span className="font-mono text-2xl font-bold tracking-widest text-[#20D9FF] tabular-nums">
                  {createdResult.room.code}
                </span>
                <button
                  type="button"
                  onClick={() => copyText(createdResult.room.code, 'id')}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#23314F] bg-[#192A43] px-3 py-1.5 text-xs font-medium text-[#F8FAFC] hover:border-[#20D9FF] cursor-pointer"
                >
                  {copiedKey === 'id' ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-[#22C55E]" />
                      Copied
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      Copy ID
                    </>
                  )}
                </button>
              </div>
            </div>

            <div className="space-y-2.5">
              <button
                type="button"
                onClick={() => copyText(inviteUrl, 'link')}
                className="flex w-full items-center justify-center gap-2 rounded-lg border border-[#23314F] bg-[#192A43] px-4 py-2.5 text-sm font-medium text-[#F8FAFC] hover:border-[#168BFF] cursor-pointer"
              >
                {copiedKey === 'link' ? (
                  <>
                    <Check className="w-4 h-4 text-[#22C55E]" />
                    Invitation Link Copied
                  </>
                ) : (
                  <>
                    <Link2 className="w-4 h-4 text-[#20D9FF]" />
                    Copy Invitation Link
                  </>
                )}
              </button>

              <div className="grid grid-cols-2 gap-3">
                <a
                  href={whatsappShareHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center justify-center gap-2 rounded-lg border border-[#23314F] bg-[#080F1D] px-3 py-2.5 text-sm font-medium text-[#F8FAFC] hover:border-[#22C55E]"
                >
                  <Share2 className="w-4 h-4 text-[#22C55E]" />
                  WhatsApp
                </a>
                <a
                  href={telegramShareHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center justify-center gap-2 rounded-lg border border-[#23314F] bg-[#080F1D] px-3 py-2.5 text-sm font-medium text-[#F8FAFC] hover:border-[#20D9FF]"
                >
                  <Send className="w-4 h-4 text-[#20D9FF]" />
                  Telegram
                </a>
              </div>
            </div>

            <button
              type="button"
              onClick={() => {
                const payload = createdResult;
                resetAndClose();
                onRoomEntered(payload.room, payload.member);
              }}
              className="w-full rounded-lg bg-[#FFC928] px-4 py-2.5 text-sm font-semibold text-[#080F1D] hover:bg-[#ffd552] cursor-pointer"
            >
              Enter Room Workspace
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

interface JoinRoomModalProps {
  open: boolean;
  initialRoomCode?: string;
  onClose: () => void;
  onRoomEntered: (room: RoomInfo, member: RoomMemberInfo) => void;
}

export function JoinRoomModal({
  open,
  initialRoomCode = '',
  onClose,
  onRoomEntered,
}: JoinRoomModalProps) {
  const [displayName, setDisplayName] = useState('');
  const [roomId, setRoomId] = useState(initialRoomCode);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setRoomId(initialRoomCode);
      setError(null);
    }
  }, [open, initialRoomCode]);

  if (!open) return null;

  const handleJoin = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    const normalizedCode = normalizeRoomCodeInput(roomId);
    if (!/^[A-Z0-9]{6,10}$/.test(normalizedCode)) {
      setError('Please enter a valid 8-character Room ID (e.g., IPL7X92K) or paste an invite link.');
      return;
    }

    setSubmitting(true);
    try {
      const data = await apiRequest<{ room: RoomInfo; member: RoomMemberInfo }>(
        '/api/rooms/join',
        {
          method: 'POST',
          body: JSON.stringify({
            displayName,
            roomId: normalizedCode,
            utmSource: getCapturedUtmSource(),
          }),
        },
      );
      onClose();
      onRoomEntered(data.room, data.member);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to join room.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#080F1D]/85 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="join-room-title"
    >
      <div className="w-full max-w-md rounded-xl border border-[#23314F] bg-[#111D32] p-6 shadow-2xl">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 id="join-room-title" className="font-display text-xl font-bold text-[#F8FAFC]">
              Join Strategy Room
            </h2>
            <p className="mt-1 text-sm text-[#A3B3C9]">
              Enter your Display Name and the 8-character Room ID.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-[#A3B3C9] hover:bg-[#192A43] hover:text-[#F8FAFC] cursor-pointer"
            aria-label="Close modal"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleJoin} className="mt-6 space-y-4">
          <div>
            <label htmlFor="join-display-name" className="block text-sm font-medium text-[#F8FAFC]">
              Display Name
            </label>
            <input
              id="join-display-name"
              type="text"
              required
              minLength={2}
              maxLength={32}
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              placeholder="e.g. Rohan Sharma"
              className="mt-1.5 w-full rounded-lg border border-[#23314F] bg-[#080F1D] px-3.5 py-2.5 text-sm text-[#F8FAFC] placeholder:text-[#A3B3C9]/50 focus:border-[#20D9FF] focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="join-room-id" className="block text-sm font-medium text-[#F8FAFC]">
              Room ID
            </label>
            <input
              id="join-room-id"
              type="text"
              required
              maxLength={200}
              value={roomId}
              onChange={(e) => {
                const val = e.target.value;
                setRoomId(val.includes('/') || val.includes('?') ? val : val.toUpperCase());
              }}
              placeholder="e.g. IPL7X92K or paste invite link"
              className="mt-1.5 w-full rounded-lg border border-[#23314F] bg-[#080F1D] px-3.5 py-2.5 font-mono text-sm tracking-widest text-[#F8FAFC] placeholder:text-[#A3B3C9]/50 focus:border-[#20D9FF] focus:outline-none"
            />
          </div>

          {error && (
            <div className="rounded-lg border border-[#EF4444]/40 bg-[#EF4444]/10 px-3.5 py-2.5 text-sm text-[#EF4444]">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full rounded-lg bg-[#168BFF] px-4 py-2.5 text-sm font-semibold text-[#F8FAFC] hover:bg-[#3199ff] disabled:opacity-50 transition-colors cursor-pointer"
          >
            {submitting ? 'Joining Room...' : 'Join Room'}
          </button>
        </form>
      </div>
    </div>
  );
}
