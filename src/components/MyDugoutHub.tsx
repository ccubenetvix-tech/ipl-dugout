import { ArrowRight, KeyRound, PlusCircle, Trophy, Users, Video } from 'lucide-react';
import type { RoomInfo } from '../types/ipl.ts';

interface MyDugoutHubProps {
  activeRoom: RoomInfo | null;
  onOpenCreateRoom: () => void;
  onOpenJoinRoom: () => void;
  onNavigate: (path: string) => void;
}

export function MyDugoutHub({
  activeRoom,
  onOpenCreateRoom,
  onOpenJoinRoom,
  onNavigate,
}: MyDugoutHubProps) {
  const hasLiveRoom = Boolean(activeRoom && activeRoom.status !== 'closed');

  return (
    <div className="mx-auto max-w-3xl space-y-8 py-4">
      <div className="rounded-2xl border border-[#23314F] bg-[#111D32] p-8 space-y-6">
        <div className="space-y-2">
          <div className="text-xs font-semibold tracking-wider text-[#20D9FF]">MY DUGOUT</div>
          <h1 className="font-display text-3xl font-bold text-[#F8FAFC] text-balance">
            {hasLiveRoom && activeRoom
              ? `Ready to jump back into ${activeRoom.name}?`
              : 'Start or join a private IPL Dugout'}
          </h1>
          <p className="text-sm leading-relaxed text-[#A3B3C9] max-w-xl">
            {hasLiveRoom && activeRoom
              ? `Room ${activeRoom.code} is active on this device. Open your Dugout to join the live Meet room, chat, edit Playing XIs, and update predictions.`
              : 'Create a private room for up to 10 friends with an instant shareable code, or join an existing Dugout with a Room ID.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {hasLiveRoom && activeRoom && (
            <button
              type="button"
              onClick={() => onNavigate(`/room/${activeRoom.code}`)}
              className="inline-flex items-center gap-2 rounded-lg bg-[#FFC928] px-5 py-2.5 text-sm font-bold text-[#080F1D] hover:bg-[#ffd552] cursor-pointer"
            >
              Open Room {activeRoom.code}
              <ArrowRight className="w-4 h-4" />
            </button>
          )}

          <button
            type="button"
            onClick={onOpenCreateRoom}
            className={`inline-flex items-center gap-2 rounded-lg px-5 py-2.5 text-sm font-semibold cursor-pointer ${
              hasLiveRoom
                ? 'border border-[#23314F] bg-[#080F1D] text-[#F8FAFC] hover:border-[#20D9FF]'
                : 'bg-[#FFC928] text-[#080F1D] font-bold hover:bg-[#ffd552]'
            }`}
          >
            <PlusCircle className="w-4 h-4" />
            Create Private Dugout
          </button>

          <button
            type="button"
            onClick={onOpenJoinRoom}
            className="inline-flex items-center gap-2 rounded-lg border border-[#23314F] bg-[#080F1D] px-5 py-2.5 text-sm font-semibold text-[#F8FAFC] hover:border-[#20D9FF] cursor-pointer"
          >
            <KeyRound className="w-4 h-4 text-[#20D9FF]" />
            Join with Room ID
          </button>
        </div>

        <div className="grid grid-cols-1 gap-4 border-t border-[#23314F] pt-6 sm:grid-cols-3 text-xs">
          <div className="space-y-1">
            <Video className="w-4 h-4 text-[#20D9FF]" />
            <div className="font-semibold text-[#F8FAFC]">Live Meet &amp; Chat</div>
            <div className="text-[#A3B3C9]">10-seat audio, video, screen share, and voice notes.</div>
          </div>
          <div className="space-y-1">
            <Users className="w-4 h-4 text-[#20D9FF]" />
            <div className="font-semibold text-[#F8FAFC]">Playing XI Builder</div>
            <div className="text-[#A3B3C9]">Build private 11 + Impact Player lineups and share.</div>
          </div>
          <div className="space-y-1">
            <Trophy className="w-4 h-4 text-[#FFC928]" />
            <div className="font-semibold text-[#F8FAFC]">Predictions &amp; Standings</div>
            <div className="text-[#A3B3C9]">Lock 12 season picks before the tournament starts.</div>
          </div>
        </div>
      </div>

      <div className="flex items-center justify-between text-xs text-[#A3B3C9] px-1">
        <span>Just want to browse squads and IPL history first?</span>
        <button
          type="button"
          onClick={() => onNavigate('/explore')}
          className="font-semibold text-[#20D9FF] hover:underline cursor-pointer"
        >
          Explore IPL →
        </button>
      </div>
    </div>
  );
}
