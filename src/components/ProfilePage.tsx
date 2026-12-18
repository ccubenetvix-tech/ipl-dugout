import { ArrowRight, Compass, KeyRound, MessageSquareText, PlusCircle, ShieldCheck } from 'lucide-react';
import type { RoomInfo, RoomMemberInfo } from '../types/ipl.ts';

interface ProfilePageProps {
  activeRoom: RoomInfo | null;
  activeMember: RoomMemberInfo | null;
  onNavigate: (path: string) => void;
  onOpenCreateRoom: () => void;
  onOpenJoinRoom: () => void;
}

export function ProfilePage({
  activeRoom,
  activeMember,
  onNavigate,
  onOpenCreateRoom,
  onOpenJoinRoom,
}: ProfilePageProps) {
  const hasLiveRoom = Boolean(activeRoom && activeRoom.status !== 'closed');
  const displayName = activeMember?.displayName || 'Guest Member';
  const initials = displayName
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('') || 'WV';

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold text-[#F8FAFC] sm:text-3xl">Profile</h1>
        <p className="mt-1 text-sm text-[#A3B3C9]">
          Your current Dugout session, quick access, and platform feedback.
        </p>
      </div>

      {/* Session Identity Card */}
      <section className="rounded-xl border border-[#23314F] bg-[#111D32] p-6">
        <div className="flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-4 min-w-0">
            <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl border border-[#20D9FF]/40 bg-[#080F1D] font-display text-lg font-bold text-[#20D9FF]">
              {initials}
            </div>
            <div className="min-w-0">
              <h2 className="font-display text-xl font-bold text-[#F8FAFC] truncate">
                {displayName}
              </h2>
              <p className="mt-0.5 text-sm text-[#A3B3C9]">
                {hasLiveRoom && activeRoom
                  ? `${activeMember?.role === 'host' ? 'Room Host' : 'Room Member'} · ${activeRoom.name} (${activeRoom.code})`
                  : 'No active Dugout room joined on this device'}
              </p>
            </div>
          </div>

          {hasLiveRoom && activeRoom ? (
            <button
              type="button"
              onClick={() => onNavigate(`/room/${activeRoom.code}`)}
              className="inline-flex items-center justify-center gap-2 rounded-lg bg-[#FFC928] px-4 py-2.5 text-sm font-semibold text-[#080F1D] hover:bg-[#ffd552] whitespace-nowrap shrink-0 cursor-pointer"
            >
              Open My Dugout
              <ArrowRight className="w-4 h-4" />
            </button>
          ) : (
            <div className="flex flex-wrap gap-2.5 shrink-0">
              <button
                type="button"
                onClick={onOpenCreateRoom}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#FFC928] px-4 py-2 text-sm font-semibold text-[#080F1D] hover:bg-[#ffd552] whitespace-nowrap cursor-pointer"
              >
                <PlusCircle className="w-4 h-4" />
                Create Dugout
              </button>
              <button
                type="button"
                onClick={onOpenJoinRoom}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#23314F] bg-[#080F1D] px-4 py-2 text-sm font-semibold text-[#F8FAFC] hover:border-[#20D9FF] whitespace-nowrap cursor-pointer"
              >
                <KeyRound className="w-4 h-4 text-[#20D9FF]" />
                Join
              </button>
            </div>
          )}
        </div>

        <div className="mt-6 grid grid-cols-1 gap-4 border-t border-[#23314F] pt-5 sm:grid-cols-3 text-xs">
          <div>
            <div className="text-[#A3B3C9]">Session Status</div>
            <div className="mt-1 font-semibold text-[#F8FAFC]">
              {hasLiveRoom ? 'Active Room Session' : 'Browsing Public Mode'}
            </div>
          </div>
          <div>
            <div className="text-[#A3B3C9]">Active Room ID</div>
            <div className="mt-1 font-mono font-semibold text-[#20D9FF]">
              {hasLiveRoom && activeRoom ? activeRoom.code : 'None'}
            </div>
          </div>
          <div>
            <div className="text-[#A3B3C9]">Display Name Changes</div>
            <div className="mt-1 font-semibold text-[#F8FAFC]">
              Set when creating or joining a Dugout
            </div>
          </div>
        </div>
      </section>

      {/* Quick Shortcuts */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <button
          type="button"
          onClick={() => onNavigate('/explore')}
          className="rounded-xl border border-[#23314F] bg-[#111D32] p-5 text-left transition-colors hover:border-[#20D9FF] cursor-pointer"
        >
          <Compass className="w-5 h-5 text-[#20D9FF]" />
          <div className="mt-3 font-display text-base font-bold text-[#F8FAFC]">Explore IPL</div>
          <p className="mt-1 text-xs text-[#A3B3C9]">
            Browse all 10 teams, 2027 squads, player profiles, statistics, and historical seasons.
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('/feedback')}
          className="rounded-xl border border-[#23314F] bg-[#111D32] p-5 text-left transition-colors hover:border-[#20D9FF] cursor-pointer"
        >
          <MessageSquareText className="w-5 h-5 text-[#FFC928]" />
          <div className="mt-3 font-display text-base font-bold text-[#F8FAFC]">Share Feedback</div>
          <p className="mt-1 text-xs text-[#A3B3C9]">
            Report issues or suggest improvements to help refine WICKETVERSE.
          </p>
        </button>
      </div>

      {/* Privacy & Security */}
      <section className="rounded-xl border border-[#23314F] bg-[#111D32] p-5">
        <div className="flex items-start gap-3">
          <ShieldCheck className="w-5 h-5 text-[#22C55E] shrink-0 mt-0.5" />
          <div className="space-y-1">
            <h2 className="font-display text-sm font-bold text-[#F8FAFC]">Privacy &amp; Sessions</h2>
            <p className="text-xs leading-relaxed text-[#A3B3C9]">
              WICKETVERSE uses private session cookies to keep you inside your Dugout without requiring passwords. Audio, video, and screen shares in Meet connect peer-to-peer and are never recorded. Platform analytics only track aggregate usage without storing raw IP addresses.
            </p>
          </div>
        </div>
      </section>
    </div>
  );
}
