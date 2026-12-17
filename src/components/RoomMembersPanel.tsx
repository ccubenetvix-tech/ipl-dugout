import { AlertTriangle, Crown, Lock, LockOpen, PlusCircle, Save, Trash2, XCircle } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { apiRequest } from '../lib/api.ts';
import type { RoomInfo, RoomMemberInfo } from '../types/ipl.ts';

interface RoomMembersPanelProps {
  room: RoomInfo;
  currentMember: RoomMemberInfo;
  members: RoomMemberInfo[];
  onRefreshWorkspace: () => Promise<void> | void;
  onOpenCreateRoom?: () => void;
}

export function RoomMembersPanel({
  room,
  currentMember,
  members,
  onRefreshWorkspace,
  onOpenCreateRoom,
}: RoomMembersPanelProps) {
  const isHost = currentMember.role === 'host';
  const isClosed = room.status === 'closed';
  const [nameInput, setNameInput] = useState(room.name);
  const [descInput, setDescInput] = useState(room.description ?? '');
  const [savingSettings, setSavingSettings] = useState(false);
  const [confirmCloseOpen, setConfirmCloseOpen] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  const handleSaveDetails = async (e: FormEvent) => {
    e.preventDefault();
    setSavingSettings(true);
    setMsg(null);
    try {
      await apiRequest(`/api/rooms/${room.code}/settings`, {
        method: 'PATCH',
        body: JSON.stringify({ name: nameInput, description: descInput }),
      });
      setMsg('Room details updated.');
      await onRefreshWorkspace();
    } catch (err) {
      setMsg(err instanceof Error ? err.message : 'Failed to update room.');
    } finally {
      setSavingSettings(false);
    }
  };

  const handleStatusChange = async (status: 'active' | 'locked' | 'closed') => {
    setSavingSettings(true);
    setMsg(null);
    try {
      await apiRequest(`/api/rooms/${room.code}/settings`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      setMsg(`Room status set to ${status}.`);
      await onRefreshWorkspace();
    } catch (err) {
      setMsg(err instanceof Error ? err.message : 'Failed to change room status.');
    } finally {
      setSavingSettings(false);
    }
  };

  const handleRemoveMember = async (memberId: number) => {
    setMsg(null);
    try {
      await apiRequest(`/api/rooms/${room.code}/members/${memberId}`, {
        method: 'DELETE',
      });
      await onRefreshWorkspace();
    } catch (err) {
      setMsg(err instanceof Error ? err.message : 'Failed to remove member.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-[#F8FAFC] sm:text-3xl">
            Room Members ({members.length} of {room.maxMembers})
          </h1>
          <p className="mt-1 text-sm text-[#A3B3C9]">
            Live presence and membership management for {room.name}.
          </p>
        </div>

        <div className="text-xs font-medium text-[#A3B3C9]">
          Room Status:{' '}
          <span
            className={
              room.status === 'active'
                ? 'text-[#22C55E]'
                : room.status === 'locked'
                ? 'text-[#FFC928]'
                : 'text-[#EF4444]'
            }
          >
            {room.status.toUpperCase()}
          </span>
        </div>
      </div>

      {/* Member Cards */}
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        {members.map((m) => (
          <div
            key={m.id}
            className="flex items-center justify-between gap-4 rounded-xl border border-[#23314F] bg-[#111D32] p-4"
          >
            <div className="flex items-center gap-3.5 min-w-0">
              <div className="flex h-11 w-11 items-center justify-center rounded-full border border-[#23314F] bg-[#192A43] font-mono text-sm font-bold text-[#20D9FF] shrink-0">
                {m.initials}
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="font-semibold text-[#F8FAFC] truncate">{m.displayName}</span>
                  {m.role === 'host' && (
                    <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#FFC928] shrink-0">
                      <Crown className="w-3.5 h-3.5" /> Host
                    </span>
                  )}
                </div>
                <div className="mt-1 flex items-center gap-2 text-xs text-[#A3B3C9]">
                  <span
                    className={`font-medium ${m.isOnline ? 'text-[#22C55E]' : 'text-[#A3B3C9]'}`}
                  >
                    {m.isOnline ? 'Online' : 'Offline'}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>
                    Joined{' '}
                    {new Date(m.joinedAt).toLocaleDateString(undefined, {
                      month: 'short',
                      day: 'numeric',
                    })}
                  </span>
                </div>
              </div>
            </div>

            {isHost && !isClosed && m.id !== currentMember.id && (
              <button
                type="button"
                onClick={() => handleRemoveMember(m.id)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#EF4444]/40 bg-[#EF4444]/10 px-3 py-1.5 text-xs font-medium text-[#EF4444] hover:bg-[#EF4444]/20 cursor-pointer shrink-0"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Remove
              </button>
            )}
          </div>
        ))}
      </div>

      {isClosed && (
        <section className="rounded-xl border border-[#EF4444]/40 bg-[#EF4444]/10 p-6 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="font-display text-base font-bold text-[#F8FAFC]">
              Room Permanently Closed
            </h2>
            <p className="mt-1 text-xs text-[#A3B3C9]">
              This room was closed{room.closedBy ? ` by ${room.closedBy}` : ''} and cannot be reopened. All chat messages and voice notes have been erased.
            </p>
          </div>
          {onOpenCreateRoom && (
            <button
              type="button"
              onClick={onOpenCreateRoom}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#FFC928] px-4 py-2 text-xs font-bold text-[#080F1D] hover:bg-[#ffd552] shrink-0 cursor-pointer"
            >
              <PlusCircle className="w-4 h-4" />
              Create New Room
            </button>
          )}
        </section>
      )}

      {/* Host Controls */}
      {isHost && !isClosed && (
        <section className="rounded-xl border border-[#23314F] bg-[#111D32] p-6 space-y-5">
          <div>
            <h2 className="font-display text-lg font-semibold text-[#F8FAFC]">Host Controls</h2>
            <p className="mt-0.5 text-xs text-[#A3B3C9]">
              Update room details, lock new joins, or permanently close this room.
            </p>
          </div>

          <form onSubmit={handleSaveDetails} className="space-y-4">
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div>
                <label htmlFor="host-room-name" className="block text-xs font-medium text-[#A3B3C9]">
                  Room Name
                </label>
                <input
                  id="host-room-name"
                  type="text"
                  required
                  minLength={2}
                  maxLength={60}
                  value={nameInput}
                  onChange={(e) => setNameInput(e.target.value)}
                  className="mt-1.5 w-full rounded-lg border border-[#23314F] bg-[#080F1D] px-3.5 py-2 text-sm text-[#F8FAFC] focus:border-[#20D9FF] focus:outline-none"
                />
              </div>
              <div>
                <label htmlFor="host-room-desc" className="block text-xs font-medium text-[#A3B3C9]">
                  Room Description
                </label>
                <input
                  id="host-room-desc"
                  type="text"
                  maxLength={200}
                  value={descInput}
                  onChange={(e) => setDescInput(e.target.value)}
                  placeholder="Optional strategy notes for your group"
                  className="mt-1.5 w-full rounded-lg border border-[#23314F] bg-[#080F1D] px-3.5 py-2 text-sm text-[#F8FAFC] focus:border-[#20D9FF] focus:outline-none"
                />
              </div>
            </div>

            {msg && <p className="text-xs text-[#20D9FF]">{msg}</p>}

            <div className="flex flex-wrap items-center gap-3 pt-2">
              <button
                type="submit"
                disabled={savingSettings}
                className="inline-flex items-center gap-2 rounded-lg bg-[#FFC928] px-4 py-2 text-xs font-semibold text-[#080F1D] hover:bg-[#ffd552] cursor-pointer"
              >
                <Save className="w-3.5 h-3.5" />
                Save Room Details
              </button>

              {room.status !== 'closed' && (
                <button
                  type="button"
                  disabled={savingSettings}
                  onClick={() =>
                    handleStatusChange(room.status === 'locked' ? 'active' : 'locked')
                  }
                  className="inline-flex items-center gap-2 rounded-lg border border-[#23314F] bg-[#192A43] px-4 py-2 text-xs font-medium text-[#F8FAFC] hover:border-[#20D9FF] cursor-pointer"
                >
                  {room.status === 'locked' ? (
                    <>
                      <LockOpen className="w-3.5 h-3.5 text-[#22C55E]" /> Unlock Room
                    </>
                  ) : (
                    <>
                      <Lock className="w-3.5 h-3.5 text-[#FFC928]" /> Lock Room
                    </>
                  )}
                </button>
              )}

              {!confirmCloseOpen ? (
                <button
                  type="button"
                  disabled={savingSettings}
                  onClick={() => setConfirmCloseOpen(true)}
                  className="inline-flex items-center gap-2 rounded-lg border border-[#EF4444]/40 bg-[#EF4444]/10 px-4 py-2 text-xs font-medium text-[#EF4444] hover:bg-[#EF4444]/20 cursor-pointer"
                >
                  <XCircle className="w-3.5 h-3.5" />
                  Close Room Permanently
                </button>
              ) : (
                <div className="w-full rounded-xl border border-[#EF4444]/50 bg-[#EF4444]/10 p-4 space-y-3">
                  <div className="flex items-start gap-2.5 text-xs text-[#F8FAFC]">
                    <AlertTriangle className="w-4 h-4 text-[#EF4444] shrink-0 mt-0.5" />
                    <span>
                      <strong>Permanent action:</strong> Once closed, room <strong>{room.code}</strong> can never be reopened, no one can join or edit it, and all room chat messages and voice notes will be permanently deleted.
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={savingSettings}
                      onClick={() => handleStatusChange('closed')}
                      className="rounded-lg bg-[#EF4444] px-3.5 py-1.5 text-xs font-semibold text-[#F8FAFC] hover:bg-[#dc2626] disabled:opacity-50 cursor-pointer"
                    >
                      {savingSettings ? 'Closing...' : 'Yes, Permanently Close Room'}
                    </button>
                    <button
                      type="button"
                      disabled={savingSettings}
                      onClick={() => setConfirmCloseOpen(false)}
                      className="rounded-lg border border-[#23314F] bg-[#080F1D] px-3.5 py-1.5 text-xs text-[#A3B3C9] hover:text-[#F8FAFC] cursor-pointer"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              )}
            </div>
          </form>
        </section>
      )}
    </div>
  );
}
