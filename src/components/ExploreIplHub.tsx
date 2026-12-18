import { BarChart3, History, Shield, Users } from 'lucide-react';
import { useEffect } from 'react';
import { trackAnalyticsEvent } from '../lib/api.ts';
import { PlayersExplorer } from './PlayersExplorer.tsx';
import { StatsExplorer } from './StatsExplorer.tsx';
import { TeamsExplorer } from './TeamsExplorer.tsx';

export type ExploreTabKey = 'teams' | 'players' | 'stats' | 'seasons';

interface ExploreIplHubProps {
  activeTab: ExploreTabKey;
  selectedTeamCode?: string | null;
  selectedPlayerSlug?: string | null;
  embedded?: boolean;
  onChangeTab: (tab: ExploreTabKey) => void;
  onSelectTeam: (code: string | null) => void;
  onSelectPlayer: (slug: string | null) => void;
}

const TABS: { key: ExploreTabKey; label: string; icon: typeof Shield }[] = [
  { key: 'teams', label: 'Teams', icon: Shield },
  { key: 'players', label: 'Players', icon: Users },
  { key: 'stats', label: 'Statistics', icon: BarChart3 },
  { key: 'seasons', label: 'Historical Seasons', icon: History },
];

export function ExploreIplHub({
  activeTab,
  selectedTeamCode,
  selectedPlayerSlug,
  embedded = false,
  onChangeTab,
  onSelectTeam,
  onSelectPlayer,
}: ExploreIplHubProps) {
  useEffect(() => {
    const eventMap: Record<ExploreTabKey, string> = {
      teams: 'explore_team_view',
      players: 'explore_player_view',
      stats: 'explore_stats_view',
      seasons: 'explore_seasons_view',
    };
    trackAnalyticsEvent({
      eventType: eventMap[activeTab],
      path: `/explore/${activeTab}`,
      teamCode: selectedTeamCode || undefined,
    });
  }, [activeTab, selectedTeamCode, selectedPlayerSlug]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 border-b border-[#23314F] pb-5 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <h1
            className={`font-display font-bold text-[#F8FAFC] ${
              embedded ? 'text-xl sm:text-2xl' : 'text-2xl sm:text-3xl'
            }`}
          >
            Explore IPL
          </h1>
          <p className="mt-1 text-sm text-[#A3B3C9]">
            All 10 franchises, 2027 squads, player profiles, verified career statistics, and season archives from 2008 onwards.
          </p>
        </div>

        <nav
          className="inline-flex w-full overflow-x-auto rounded-lg border border-[#23314F] bg-[#111D32] p-1 lg:w-auto"
          aria-label="Explore IPL Sections"
        >
          {TABS.map((tab) => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => onChangeTab(tab.key)}
                className={`inline-flex items-center gap-1.5 rounded-md px-3.5 py-2 text-xs font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  isActive
                    ? 'bg-[#168BFF] text-[#F8FAFC]'
                    : 'text-[#A3B3C9] hover:text-[#F8FAFC]'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {tab.label}
              </button>
            );
          })}
        </nav>
      </div>

      {activeTab === 'teams' && (
        <TeamsExplorer
          embedded
          selectedTeamCode={selectedTeamCode}
          onSelectTeam={onSelectTeam}
          onSelectPlayer={(slug) => onSelectPlayer(slug)}
        />
      )}

      {activeTab === 'players' && (
        <PlayersExplorer
          embedded
          selectedPlayerSlug={selectedPlayerSlug}
          onSelectPlayer={onSelectPlayer}
        />
      )}

      {activeTab === 'stats' && (
        <StatsExplorer
          embedded
          mode="stats"
          onSelectPlayer={(slug) => onSelectPlayer(slug)}
        />
      )}

      {activeTab === 'seasons' && (
        <StatsExplorer
          embedded
          mode="seasons"
          onSelectPlayer={(slug) => onSelectPlayer(slug)}
        />
      )}
    </div>
  );
}
