import {
  ArrowRight,
  Award,
  BarChart3,
  ClipboardList,
  Lock,
  ShieldCheck,
  Trophy,
  Users,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { apiRequest } from '../lib/api.ts';
import { PREDICTION_CATEGORY_META, statValue, type IplPlayerSummary, type IplTeam } from '../types/ipl.ts';
import { TeamCrest } from './TeamCrest.tsx';

interface HomePageProps {
  activeRoomCode?: string | null;
  onOpenCreateRoom: () => void;
  onOpenJoinRoom: () => void;
  onNavigate: (path: string) => void;
}

export function HomePage({
  activeRoomCode,
  onOpenCreateRoom,
  onOpenJoinRoom,
  onNavigate,
}: HomePageProps) {
  const [teams, setTeams] = useState<IplTeam[]>([]);
  const [featuredPlayers, setFeaturedPlayers] = useState<IplPlayerSummary[]>([]);

  useEffect(() => {
    apiRequest<{ teams: IplTeam[] }>('/api/ipl/teams')
      .then((res) => setTeams(res.teams))
      .catch(() => {});
    apiRequest<{ players: IplPlayerSummary[] }>('/api/ipl/players')
      .then((res) => setFeaturedPlayers(res.players.slice(0, 6)))
      .catch(() => {});
  }, []);

  return (
    <div className="space-y-20 pb-16">
      {/* HERO SECTION */}
      <section className="relative overflow-hidden border-b border-[#23314F]">
        <img
          src="/src/assets/images/hero_cricket_stadium_1797530612279.jpg"
          alt="Illuminated IPL cricket stadium under night floodlights"
          referrerPolicy="no-referrer"
          className="absolute inset-0 h-full w-full object-cover object-center opacity-45"
        />
        <div
          className="absolute inset-0 bg-gradient-to-r from-[#080F1D] via-[#080F1D]/85 to-[#080F1D]/60"
          aria-hidden="true"
        />

        <div className="relative z-10 mx-auto max-w-[1320px] px-4 py-20 sm:px-6 sm:py-28 lg:px-8">
          <div className="max-w-2xl">
            <div className="text-xs font-semibold tracking-wider text-[#20D9FF]">
              WICKETVERSE · IPL 2027 Strategy &amp; Prediction Rooms
            </div>
            <h1 className="mt-3 font-display text-4xl font-extrabold tracking-tight text-[#F8FAFC] sm:text-5xl lg:text-6xl text-balance">
              Your Room. Your XI. Your Predictions.
            </h1>
            <p className="mt-5 text-base leading-relaxed text-[#A3B3C9] sm:text-lg max-w-xl">
              Launch a private room with up to 10 friends, scout one centralized IPL database from 2008 onwards, design tactical Playing XIs on an interactive pitch, and lock 12 tournament predictions.
            </p>

            <div className="mt-8 flex flex-wrap items-center gap-3.5">
              {activeRoomCode ? (
                <button
                  type="button"
                  onClick={() => onNavigate(`/room/${activeRoomCode}`)}
                  className="inline-flex items-center gap-2 rounded-lg bg-[#FFC928] px-6 py-3 text-sm font-bold text-[#080F1D] hover:bg-[#ffd552] transition-colors cursor-pointer whitespace-nowrap"
                >
                  Enter Room {activeRoomCode}
                  <ArrowRight className="w-4 h-4" />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onOpenCreateRoom}
                  className="inline-flex items-center gap-2 rounded-lg bg-[#FFC928] px-6 py-3 text-sm font-bold text-[#080F1D] hover:bg-[#ffd552] transition-colors cursor-pointer whitespace-nowrap"
                >
                  Create a Room
                  <ArrowRight className="w-4 h-4" />
                </button>
              )}

              <button
                type="button"
                onClick={onOpenJoinRoom}
                className="inline-flex items-center gap-2 rounded-lg border border-[#23314F] bg-[#111D32]/90 px-5 py-3 text-sm font-semibold text-[#F8FAFC] hover:border-[#20D9FF] transition-colors cursor-pointer whitespace-nowrap"
              >
                Join Room
              </button>

              <button
                type="button"
                onClick={() => onNavigate('/teams')}
                className="px-3 py-2 text-sm font-medium text-[#20D9FF] hover:underline cursor-pointer whitespace-nowrap"
              >
                Explore Teams
              </button>

              <button
                type="button"
                onClick={() => onNavigate('/players')}
                className="px-3 py-2 text-sm font-medium text-[#A3B3C9] hover:text-[#F8FAFC] hover:underline cursor-pointer whitespace-nowrap"
              >
                Explore Players
              </button>
            </div>
          </div>

          {/* Grounded Platform Specs Strip */}
          <div className="mt-14 grid grid-cols-2 gap-4 border-t border-[#23314F]/80 pt-8 sm:grid-cols-4">
            {[
              ['10 Franchises', 'Centralized 2027 squads & staff'],
              ['Up to 10 Members', 'Transaction-enforced room capacity'],
              ['11 + 1 Impact', 'Tactical pitch Playing XI Builder'],
              ['12 Predictions', 'Server-locked before tournament start'],
            ].map(([title, sub]) => (
              <div key={title}>
                <div className="font-display text-lg font-bold text-[#F8FAFC]">{title}</div>
                <div className="mt-0.5 text-xs text-[#A3B3C9]">{sub}</div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* EXPLORE IPL TEAMS */}
      <section className="mx-auto max-w-[1320px] px-4 sm:px-6 lg:px-8 space-y-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h2 className="font-display text-2xl font-bold text-[#F8FAFC] sm:text-3xl">
              Explore All 10 IPL Franchises
            </h2>
            <p className="mt-1 text-sm text-[#A3B3C9]">
              Every room reads from one centralized, verified IPL database covering captains, coaches, and 2027 squads.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('/teams')}
            className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#20D9FF] hover:underline cursor-pointer"
          >
            View all teams <ArrowRight className="w-4 h-4" />
          </button>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
          {teams.map((t) => (
            <button
              key={t.code}
              type="button"
              onClick={() => onNavigate(`/teams/${t.code}`)}
              className="group rounded-xl border border-[#23314F] bg-[#111D32] p-4 text-left hover:border-[#20D9FF] transition-colors cursor-pointer"
            >
              <div className="flex items-center gap-3">
                <TeamCrest
                  code={t.code}
                  primaryColor={t.primaryColor}
                  secondaryColor={t.secondaryColor}
                  size="sm"
                />
                <div className="min-w-0">
                  <div className="font-mono text-xs font-bold text-[#20D9FF]">{t.code}</div>
                  <div className="font-display text-sm font-bold text-[#F8FAFC] truncate group-hover:text-[#20D9FF]">
                    {t.name}
                  </div>
                </div>
              </div>
              <div className="mt-3 border-t border-[#23314F] pt-2.5 text-xs text-[#A3B3C9] space-y-0.5">
                <div className="truncate">Capt: {statValue(t.captain)}</div>
                <div className="truncate">Coach: {statValue(t.headCoach)}</div>
              </div>
            </button>
          ))}
        </div>
      </section>

      {/* EXPLORE PLAYERS & IPL STATISTICS */}
      <section className="mx-auto max-w-[1320px] px-4 sm:px-6 lg:px-8 grid grid-cols-1 gap-8 lg:grid-cols-12 items-stretch">
        <div className="lg:col-span-7 rounded-2xl border border-[#23314F] bg-[#111D32] p-6 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between gap-4">
              <h2 className="font-display text-2xl font-bold text-[#F8FAFC]">
                Explore Players & Career Profiles
              </h2>
              <button
                type="button"
                onClick={() => onNavigate('/players')}
                className="text-xs font-semibold text-[#20D9FF] hover:underline cursor-pointer shrink-0"
              >
                Full Directory →
              </button>
            </div>
            <p className="mt-1 text-sm text-[#A3B3C9]">
              Filter by franchise, role, or Indian/Overseas status. Unknown records show Not available, never zero.
            </p>

            <div className="mt-5 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              {featuredPlayers.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => onNavigate(`/players/${p.slug}`)}
                  className="flex items-center justify-between rounded-xl border border-[#23314F] bg-[#080F1D] p-3.5 text-left hover:border-[#168BFF] cursor-pointer"
                >
                  <div>
                    <div className="text-sm font-semibold text-[#F8FAFC]">{p.name}</div>
                    <div className="mt-0.5 text-xs text-[#A3B3C9]">
                      {p.role} · {p.isOverseas ? p.country : 'India'}
                    </div>
                  </div>
                  <span className="font-mono text-xs font-semibold text-[#20D9FF]">
                    {p.teamCode || 'IPL'}
                  </span>
                </button>
              ))}
            </div>
          </div>

          <div className="mt-6 flex items-center gap-2 text-xs text-[#22C55E]">
            <ShieldCheck className="w-4 h-4" />
            <span>Every published stat includes official source URL & verification date.</span>
          </div>
        </div>

        <div className="lg:col-span-5 relative overflow-hidden rounded-2xl border border-[#23314F] bg-[#111D32] flex flex-col justify-end min-h-[320px]">
          <img
            src="/src/assets/images/t20_match_equipment_1797530611896.jpg"
            alt="T20 cricket ball and willow bat on match pitch"
            referrerPolicy="no-referrer"
            className="absolute inset-0 h-full w-full object-cover opacity-50"
          />
          <div
            className="absolute inset-0 bg-gradient-to-t from-[#080F1D] via-[#080F1D]/70 to-transparent"
            aria-hidden="true"
          />
          <div className="relative z-10 p-6">
            <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#FFC928]">
              <BarChart3 className="w-4 h-4" />
              2008 – 2027 Archive
            </div>
            <h2 className="mt-1.5 font-display text-2xl font-bold text-[#F8FAFC]">
              IPL Statistics Explorer
            </h2>
            <p className="mt-1.5 text-sm text-[#A3B3C9]">
              Compare Orange Cap, Purple Cap, Most Sixes, Most Fours, and season-by-season batting & bowling leaderboards.
            </p>
            <button
              type="button"
              onClick={() => onNavigate('/stats')}
              className="mt-4 inline-flex items-center gap-2 rounded-lg bg-[#168BFF] px-4 py-2 text-xs font-semibold text-[#F8FAFC] hover:bg-[#3199ff] cursor-pointer"
            >
              Open IPL Statistics <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </section>

      {/* PLAYING XI BUILDER & TOURNAMENT PREDICTIONS */}
      <section className="mx-auto max-w-[1320px] px-4 sm:px-6 lg:px-8 grid grid-cols-1 gap-8 lg:grid-cols-2 items-stretch">
        <div className="rounded-2xl border border-[#23314F] bg-[#111D32] overflow-hidden flex flex-col">
          <div className="relative h-52">
            <img
              src="/src/assets/images/dugout_strategy_pavilion_1797530612027.jpg"
              alt="Modern tactical cricket dugout overlooking illuminated pitch"
              referrerPolicy="no-referrer"
              className="h-full w-full object-cover"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-[#111D32] via-transparent to-transparent" />
          </div>
          <div className="p-6 flex-1 flex flex-col justify-between">
            <div>
              <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#20D9FF]">
                <ClipboardList className="w-4 h-4" />
                Visual Cricket Pitch
              </div>
              <h2 className="mt-1.5 font-display text-2xl font-bold text-[#F8FAFC]">
                Playing XI Builder
              </h2>
              <p className="mt-2 text-sm text-[#A3B3C9]">
                Pick 11 starters plus 1 Impact Player from any franchise&apos;s 2027 squad. Enforces the 4-overseas cap, Captain & Vice-Captain rules, wicketkeeper checks, and private-until-shared lineups.
              </p>
            </div>
            <div className="mt-5">
              <button
                type="button"
                onClick={() => onNavigate(activeRoomCode ? `/room/${activeRoomCode}` : '/xi-builder')}
                className="inline-flex items-center gap-2 rounded-lg bg-[#FFC928] px-4 py-2.5 text-xs font-bold text-[#080F1D] hover:bg-[#ffd552] cursor-pointer"
              >
                Launch XI Builder <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>

        <div className="rounded-2xl border border-[#23314F] bg-[#111D32] overflow-hidden flex flex-col">
          <div className="relative h-52">
            <img
              src="/src/assets/images/championship_trophy_obsidian_1797530613000.jpg"
              alt="Gold championship cricket trophy on obsidian pedestal"
              referrerPolicy="no-referrer"
              className="h-full w-full object-cover"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-[#111D32] via-transparent to-transparent" />
          </div>
          <div className="p-6 flex-1 flex flex-col justify-between">
            <div>
              <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#FFC928]">
                <Trophy className="w-4 h-4" />
                12 Prediction Categories
              </div>
              <h2 className="mt-1.5 font-display text-2xl font-bold text-[#F8FAFC]">
                Tournament Predictions
              </h2>
              <p className="mt-2 text-sm text-[#A3B3C9]">
                Predict {PREDICTION_CATEGORY_META.slice(0, 6).map((c) => c.title).join(', ')}, and 6 more season milestones before the server-enforced IPL 2027 lock.
              </p>
            </div>
            <div className="mt-5 flex flex-wrap gap-3">
              <button
                type="button"
                onClick={activeRoomCode ? () => onNavigate(`/room/${activeRoomCode}`) : onOpenCreateRoom}
                className="inline-flex items-center gap-2 rounded-lg border border-[#23314F] bg-[#192A43] px-4 py-2.5 text-xs font-semibold text-[#F8FAFC] hover:border-[#20D9FF] cursor-pointer"
              >
                <Lock className="w-3.5 h-3.5 text-[#20D9FF]" />
                {activeRoomCode ? 'Open Room Predictions' : 'Create Room to Predict'}
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* HOW IT WORKS */}
      <section className="mx-auto max-w-[1320px] px-4 sm:px-6 lg:px-8 space-y-6">
        <div>
          <h2 className="font-display text-2xl font-bold text-[#F8FAFC] sm:text-3xl">
            How WICKETVERSE Works
          </h2>
          <p className="mt-1 text-sm text-[#A3B3C9]">
            Built for friend groups coordinating outside over Google Meet or phone calls.
          </p>
        </div>

        <div className="grid grid-cols-1 gap-6 md:grid-cols-3">
          {[
            {
              step: '01. Create or Join a Room',
              icon: Users,
              body: 'Generate a unique 8-character Room ID like IPL7X92K and share it on WhatsApp or Telegram. Each room holds up to 10 active members.',
            },
            {
              step: '02. Scout Centralized IPL Data',
              icon: ShieldCheck,
              body: 'Browse verified squads, coaches, and historical stats from 2008 onwards. All rooms share one read-only IPL database.',
            },
            {
              step: '03. Build XIs & Lock Predictions',
              icon: Award,
              body: 'Save private Playing XIs on the visual cricket pitch, share lineups when ready, and submit 12 tournament predictions before lock.',
            },
          ].map((item) => {
            const Icon = item.icon;
            return (
              <div
                key={item.step}
                className="rounded-xl border border-[#23314F] bg-[#111D32] p-6"
              >
                <Icon className="w-5 h-5 text-[#20D9FF]" />
                <h3 className="mt-3 font-display text-lg font-bold text-[#F8FAFC]">{item.step}</h3>
                <p className="mt-2 text-sm leading-relaxed text-[#A3B3C9]">{item.body}</p>
              </div>
            );
          })}
        </div>
      </section>

      {/* ABOUT SECTION */}
      <section className="mx-auto max-w-[1320px] px-4 sm:px-6 lg:px-8">
        <div className="rounded-2xl border border-[#23314F] bg-[#111D32] p-6 sm:p-8 flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
          <div className="max-w-2xl space-y-2">
            <div className="text-xs font-semibold tracking-wider text-[#20D9FF]">
              ABOUT WICKETVERSE
            </div>
            <h2 className="font-display text-xl font-bold text-[#F8FAFC] sm:text-2xl">
              Built for Collaborative IPL Strategy
            </h2>
            <p className="text-sm leading-relaxed text-[#A3B3C9]">
              WICKETVERSE brings verified IPL history from 2008 onwards, confirmed 2027 squads, tactical Playing XI planning, real-time room chat with voice notes, and tournament predictions into one dedicated friend-group strategy hub.
            </p>
          </div>
          <div className="rounded-xl border border-[#23314F] bg-[#080F1D] px-5 py-4 text-xs space-y-1 shrink-0">
            <div className="font-semibold text-[#F8FAFC]">WICKETVERSE</div>
            <div className="text-[#A3B3C9]">Developed by Sai Vivek</div>
          </div>
        </div>
      </section>

      {/* FOOTER */}
      <footer className="mx-auto max-w-[1320px] border-t border-[#23314F] px-4 pt-10 sm:px-6 lg:px-8">
        <div className="flex flex-col gap-6 md:flex-row md:items-center md:justify-between">
          <div className="space-y-1.5">
            <div className="flex items-center gap-2">
              <span className="font-display text-base font-bold text-[#F8FAFC]">WICKETVERSE</span>
            </div>
            <p className="text-xs text-[#A3B3C9]">
              Privacy Notice: Platform analytics measure aggregate traffic and referral sources without storing raw IP addresses.
            </p>
            <p className="text-xs text-[#A3B3C9]/85">
              Developed by Sai Vivek
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-5 text-xs text-[#A3B3C9]">
            <a
              href="/teams"
              onClick={(e) => {
                e.preventDefault();
                onNavigate('/teams');
              }}
              className="hover:text-[#F8FAFC]"
            >
              Teams
            </a>
            <a
              href="/players"
              onClick={(e) => {
                e.preventDefault();
                onNavigate('/players');
              }}
              className="hover:text-[#F8FAFC]"
            >
              Players
            </a>
            <a
              href="/stats"
              onClick={(e) => {
                e.preventDefault();
                onNavigate('/stats');
              }}
              className="hover:text-[#F8FAFC]"
            >
              Statistics
            </a>
            <a
              href="/feedback"
              onClick={(e) => {
                e.preventDefault();
                onNavigate('/feedback');
              }}
              className="hover:text-[#F8FAFC]"
            >
              Feedback
            </a>
          </div>
        </div>
      </footer>
    </div>
  );
}
