import { Lock, Users } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { apiRequest, getCapturedUtmSource, normalizeRoomCodeInput } from '../lib/api.ts';
import type { RoomInfo, RoomMemberInfo } from '../types/ipl.ts';

interface JoinInvitePageProps {
  roomCode: string;
  onRoomEntered: (room: RoomInfo, member: RoomMemberInfo) => void;
  onNavigateHome: () => void;
}

export function JoinInvitePage({
  roomCode,
  onRoomEntered,
  onNavigateHome,
}: JoinInvitePageProps) {
  const normalizedCode = normalizeRoomCodeInput(roomCode);
  const [preview, setPreview] = useState<{
    code: string;
    name: string;
    status: string;
    maxMembers: number;
    memberCount: number;
  } | null>(null);
  const [loading, setLoading] = useState(true);
  const [displayName, setDisplayName] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    if (!normalizedCode) {
      setPreview(null);
      setError('Invalid invitation link.');
      setLoading(false);
      return;
    }
    apiRequest<{
      room: {
        code: string;
        name: string;
        status: string;
        maxMembers: number;
        memberCount: number;
      };
    }>(`/api/rooms/${encodeURIComponent(normalizedCode)}/preview`)
      .then((res) => {
        if (active) setPreview(res.room);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : 'Room not found.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [normalizedCode]);

  const handleJoin = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const res = await apiRequest<{ room: RoomInfo; member: RoomMemberInfo }>(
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
      onRoomEntered(res.room, res.member);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to join room.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="mx-auto max-w-md py-12">
      <div className="rounded-2xl border border-[#23314F] bg-[#111D32] p-6 shadow-xl">
        {loading ? (
          <div className="h-44 animate-pulse rounded-xl bg-[#080F1D]" />
        ) : !preview ? (
          <div className="text-center space-y-4">
            <h1 className="font-display text-xl font-bold text-[#F8FAFC]">Invitation Invalid</h1>
            <p className="text-sm text-[#EF4444]">{error || 'This room does not exist.'}</p>
            <button
              type="button"
              onClick={onNavigateHome}
              className="rounded-lg bg-[#FFC928] px-4 py-2 text-sm font-semibold text-[#080F1D] cursor-pointer"
            >
              Go to Homepage
            </button>
          </div>
        ) : (
          <div className="space-y-5">
            <div>
              <div className="font-mono text-xs font-semibold text-[#20D9FF]">
                Invitation · Room {preview.code}
              </div>
              <h1 className="mt-1 font-display text-2xl font-bold text-[#F8FAFC]">
                {preview.name}
              </h1>
              <div className="mt-2 flex items-center gap-3 text-xs text-[#A3B3C9] tabular-nums">
                <span className="inline-flex items-center gap-1.5">
                  <Users className="w-3.5 h-3.5 text-[#168BFF]" />
                  {preview.memberCount} of {preview.maxMembers} members
                </span>
                <span aria-hidden="true">·</span>
                <span className="capitalize">{preview.status}</span>
              </div>
            </div>

            {preview.status !== 'active' ? (
              <div className="space-y-4">
                <div className="rounded-lg border border-[#EF4444]/40 bg-[#EF4444]/10 p-4 text-sm text-[#EF4444] flex items-center gap-2">
                  <Lock className="w-4 h-4 shrink-0" />
                  <span>
                    {preview.status === 'locked'
                      ? 'This room is locked by the host and not accepting new members.'
                      : 'This room has been permanently closed and cannot be joined. Create a new room to play again.'}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={onNavigateHome}
                  className="w-full rounded-lg bg-[#FFC928] px-4 py-2.5 text-sm font-semibold text-[#080F1D] hover:bg-[#ffd552] cursor-pointer"
                >
                  Go to Homepage
                </button>
              </div>
            ) : (
              <form onSubmit={handleJoin} className="space-y-4">
                <div>
                  <label htmlFor="invite-display-name" className="block text-sm font-medium text-[#F8FAFC]">
                    Your Display Name
                  </label>
                  <input
                    id="invite-display-name"
                    type="text"
                    required
                    minLength={2}
                    maxLength={32}
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder="Enter your name"
                    className="mt-1.5 w-full rounded-lg border border-[#23314F] bg-[#080F1D] px-3.5 py-2.5 text-sm text-[#F8FAFC] focus:border-[#20D9FF] focus:outline-none"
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
                  className="w-full rounded-lg bg-[#FFC928] px-4 py-2.5 text-sm font-semibold text-[#080F1D] hover:bg-[#ffd552] disabled:opacity-50 cursor-pointer"
                >
                  {submitting ? 'Joining Room...' : 'Join Room'}
                </button>
              </form>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
