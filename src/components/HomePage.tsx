import {
  ArrowRight,
  BarChart3,
  ClipboardList,
  History,
  Shield,
  Trophy,
  UserCheck,
  Users,
  Video,
} from 'lucide-react';

interface HomePageProps {
  activeRoomCode?: string | null;
  onOpenCreateRoom: () => void;
  onOpenJoinRoom: () => void;
  onNavigate: (path: string) => void;
}

const HERO_IMAGE = '/src/assets/images/hero_cricket_stadium_1797530612279.jpg';
const MEET_IMAGE = '/src/assets/images/dugout_strategy_pavilion_1797530612027.jpg';
const XI_IMAGE = '/src/assets/images/t20_match_equipment_1797530611896.jpg';
const PREDICT_IMAGE = '/src/assets/images/championship_trophy_obsidian_1797530613000.jpg';
const ARCHIVE_IMAGE = '/src/assets/images/dugout_stadium_backdrop_1797617861027.jpg';

export function HomePage({
  activeRoomCode,
  onOpenCreateRoom,
  onOpenJoinRoom,
  onNavigate,
}: HomePageProps) {
  const features = [
    {
      title: 'Live Meet & Chat',
      description:
        'Hop into a private audio and video room with tab sharing, real-time chat, and voice notes for up to 10 friends.',
      image: MEET_IMAGE,
      alt: 'Modern illuminated cricket dugout pavilion overlooking a night pitch',
      icon: Video,
      accent: 'text-[#20D9FF]',
      action: () => (activeRoomCode ? onNavigate(`/room/${activeRoomCode}`) : onOpenCreateRoom()),
      cta: activeRoomCode ? 'Open Meet' : 'Start a room',
    },
    {
      title: 'Playing XI Builder',
      description:
        'Draft 11 starters plus an Impact Player from verified 2027 squads with overseas cap and role balance checks.',
      image: XI_IMAGE,
      alt: 'White leather cricket ball and willow bat under stadium floodlights',
      icon: ClipboardList,
      accent: 'text-[#20D9FF]',
      action: () => onNavigate(activeRoomCode ? `/room/${activeRoomCode}` : '/xi-builder'),
      cta: 'Build XI',
    },
    {
      title: 'Predictions & Standings',
      description:
        'Lock 12 IPL 2027 season picks before the server deadline and track your friend group standings all tournament.',
      image: PREDICT_IMAGE,
      alt: 'Championship cricket trophy resting on dark obsidian stone',
      icon: Trophy,
      accent: 'text-[#FFC928]',
      action: () => (activeRoomCode ? onNavigate(`/room/${activeRoomCode}`) : onOpenCreateRoom()),
      cta: 'Make picks',
    },
  ];

  const archiveLinks = [
    { label: 'Teams', path: '/teams', icon: Shield },
    { label: 'Active Players', path: '/players', icon: UserCheck },
    { label: 'Historical & Retired', path: '/players?scope=retired', icon: Users },
    { label: 'Statistics', path: '/stats', icon: BarChart3 },
    { label: 'Seasons', path: '/seasons', icon: History },
  ];

  return (
    <div className="pb-16 bg-[#080F1D]">
      {/* SEAMLESS FULL-BLEED HERO — melts into #080F1D with zero horizontal divider */}
      <section className="relative overflow-hidden bg-[#080F1D]">
        <img
          src={HERO_IMAGE}
          alt="Illuminated IPL cricket stadium under night floodlights"
          referrerPolicy="no-referrer"
          className="absolute inset-0 h-full w-full object-cover object-center opacity-55"
        />
        <div
          className="absolute inset-0 bg-gradient-to-r from-[#080F1D] via-[#080F1D]/78 to-[#080F1D]/30"
          aria-hidden="true"
        />
        <div
          className="absolute inset-0 bg-gradient-to-b from-[#080F1D]/60 via-transparent to-[#080F1D]"
          aria-hidden="true"
        />

        <div className="relative z-10 mx-auto max-w-[1320px] px-4 pt-24 pb-20 sm:px-6 sm:pt-32 sm:pb-28 lg:px-8 lg:pt-36 lg:pb-32">
          <div className="max-w-2xl">
            <p className="text-xs font-semibold tracking-[0.18em] text-[#20D9FF]">
              WICKETVERSE · IPL 2027
            </p>
            <h1 className="mt-4 font-display text-4xl font-extrabold leading-[1.08] tracking-tight text-[#F8FAFC] sm:text-5xl lg:text-6xl text-balance">
              Your Private IPL Dugout.
            </h1>
            <p className="mt-5 max-w-xl text-base leading-relaxed text-[#CBD5E1] sm:text-lg">
              Bring up to 10 friends together for live audio and video calls, tactical Playing XIs, and season-long IPL 2027 predictions.
            </p>

            <div className="mt-9 flex flex-wrap items-center gap-3.5">
              {activeRoomCode ? (
                <button
                  type="button"
                  onClick={() => onNavigate(`/room/${activeRoomCode}`)}
                  className="inline-flex items-center gap-2 rounded-lg bg-[#FFC928] px-6 py-3 text-sm font-bold text-[#080F1D] hover:bg-[#ffd552] transition-colors cursor-pointer whitespace-nowrap"
                >
                  Open Dugout ({activeRoomCode})
                  <ArrowRight className="w-4 h-4" />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onOpenCreateRoom}
                  className="inline-flex items-center gap-2 rounded-lg bg-[#FFC928] px-6 py-3 text-sm font-bold text-[#080F1D] hover:bg-[#ffd552] transition-colors cursor-pointer whitespace-nowrap"
                >
                  Create a Dugout
                  <ArrowRight className="w-4 h-4" />
                </button>
              )}

              <button
                type="button"
                onClick={onOpenJoinRoom}
                className="inline-flex items-center gap-2 rounded-lg border border-[#32466B] bg-[#0F1B30]/85 px-5 py-3 text-sm font-semibold text-[#F8FAFC] backdrop-blur-xs hover:border-[#20D9FF] transition-colors cursor-pointer whitespace-nowrap"
              >
                Join with Room ID
              </button>

              <button
                type="button"
                onClick={() => onNavigate('/explore')}
                className="px-3 py-2 text-sm font-medium text-[#20D9FF] hover:text-[#7CEBFF] transition-colors cursor-pointer whitespace-nowrap"
              >
                Explore IPL
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* CORE DUGOUT EXPERIENCES — Editorial Photography Cards */}
      <section className="mx-auto max-w-[1320px] px-4 pt-6 sm:px-6 lg:px-8 lg:pt-10 space-y-8">
        <div className="max-w-xl">
          <h2 className="font-display text-2xl font-bold tracking-tight text-[#F8FAFC] sm:text-3xl text-balance">
            Inside your private Dugout
          </h2>
          <p className="mt-2 text-sm leading-relaxed text-[#A3B3C9] sm:text-base">
            One quiet space for matchday banter, squad planning, and friendly bragging rights.
          </p>
        </div>

        <div className="grid grid-cols-1 gap-6 md:grid-cols-3">
          {features.map((feature) => {
            const Icon = feature.icon;
            return (
              <button
                key={feature.title}
                type="button"
                onClick={feature.action}
                className="group flex flex-col overflow-hidden rounded-2xl border border-[#1E2E4A] bg-[#0D1729] text-left transition-colors hover:border-[#20D9FF]/50 cursor-pointer"
              >
                <div className="relative aspect-[16/10] w-full overflow-hidden bg-[#0A1324]">
                  <img
                    src={feature.image}
                    alt={feature.alt}
                    referrerPolicy="no-referrer"
                    className="h-full w-full object-cover object-center transition-transform duration-500 group-hover:scale-[1.04]"
                  />
                  <div
                    className="absolute inset-0 bg-gradient-to-t from-[#0D1729] via-[#0D1729]/25 to-transparent"
                    aria-hidden="true"
                  />
                </div>

                <div className="flex flex-1 flex-col justify-between p-6 pt-4">
                  <div>
                    <div className="flex items-center gap-2.5">
                      <Icon className={`h-4 w-4 shrink-0 ${feature.accent}`} />
                      <h3 className="font-display text-lg font-bold text-[#F8FAFC]">
                        {feature.title}
                      </h3>
                    </div>
                    <p className="mt-2.5 text-sm leading-relaxed text-[#A3B3C9]">
                      {feature.description}
                    </p>
                  </div>

                  <div className="mt-5 inline-flex items-center gap-1.5 text-xs font-semibold text-[#20D9FF] group-hover:text-[#7CEBFF]">
                    {feature.cta}
                    <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* ATMOSPHERIC IPL ARCHIVE BANNER */}
      <section className="mx-auto mt-16 max-w-[1320px] px-4 sm:px-6 lg:px-8 lg:mt-20">
        <div className="relative overflow-hidden rounded-2xl border border-[#1E2E4A] bg-[#0B1528]">
          <img
            src={ARCHIVE_IMAGE}
            alt="Floodlit stadium pitch framed by a glass-walled player dugout"
            referrerPolicy="no-referrer"
            className="absolute inset-0 h-full w-full object-cover object-center opacity-35"
          />
          <div
            className="absolute inset-0 bg-gradient-to-r from-[#080F1D]/95 via-[#0B1528]/88 to-[#080F1D]/82"
            aria-hidden="true"
          />

          <div className="relative z-10 flex flex-col gap-8 p-7 sm:p-10 lg:flex-row lg:items-center lg:justify-between">
            <div className="max-w-xl">
              <p className="text-xs font-semibold tracking-[0.16em] text-[#FFC928]">
                2008 – 2027 ARCHIVE
              </p>
              <h2 className="mt-2.5 font-display text-2xl font-bold tracking-tight text-[#F8FAFC] sm:text-3xl text-balance">
                Explore the complete IPL archive
              </h2>
              <p className="mt-2.5 text-sm leading-relaxed text-[#CBD5E1]">
                Browse all 10 active 2027 franchise squads, dedicated historical and retired player profiles, career leaderboards, and every IPL final since 2008.
              </p>
            </div>

            <div className="flex flex-wrap gap-2.5 lg:max-w-md lg:justify-end">
              {archiveLinks.map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.path}
                    type="button"
                    onClick={() => onNavigate(item.path)}
                    className="inline-flex items-center gap-2 rounded-lg border border-[#2B3E61] bg-[#080F1D]/85 px-4 py-2.5 text-xs font-semibold text-[#F8FAFC] backdrop-blur-xs hover:border-[#20D9FF] transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <Icon className="h-3.5 w-3.5 text-[#20D9FF]" />
                    {item.label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </section>

      {/* MINIMAL FOOTER */}
      <footer className="mx-auto mt-16 max-w-[1320px] border-t border-[#162238] px-4 pt-8 sm:px-6 lg:px-8">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-1">
            <div className="font-display text-sm font-bold text-[#F8FAFC]">WICKETVERSE</div>
            <p className="text-xs text-[#94A3B8]">
              Privacy-first aggregate analytics · Developed by Sai Vivek
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-5 text-xs text-[#94A3B8]">
            <a
              href="/explore"
              onClick={(e) => {
                e.preventDefault();
                onNavigate('/explore');
              }}
              className="hover:text-[#F8FAFC] transition-colors"
            >
              Explore IPL
            </a>
            <a
              href="/xi-builder"
              onClick={(e) => {
                e.preventDefault();
                onNavigate(activeRoomCode ? `/room/${activeRoomCode}` : '/xi-builder');
              }}
              className="hover:text-[#F8FAFC] transition-colors"
            >
              XI Builder
            </a>
            <a
              href="/feedback"
              onClick={(e) => {
                e.preventDefault();
                onNavigate('/feedback');
              }}
              className="hover:text-[#F8FAFC] transition-colors"
            >
              Feedback
            </a>
            <a
              href="/profile"
              onClick={(e) => {
                e.preventDefault();
                onNavigate('/profile');
              }}
              className="hover:text-[#F8FAFC] transition-colors"
            >
              Profile
            </a>
          </div>
        </div>
      </footer>
    </div>
  );
}
