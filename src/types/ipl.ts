export interface IplTeam {
  id: number;
  code: string;
  name: string;
  shortName: string;
  primaryColor: string;
  secondaryColor: string;
  homeGround: string;
  captain: string | null;
  viceCaptain: string | null;
  headCoach: string | null;
  titlesCount: number;
  titleYears: string | null;
  foundedYear: number;
  sourceUrl: string;
  verifiedAt: string;
  squadCount?: number;
  overseasCount?: number;
}

export interface IplCoach {
  id: number;
  teamCode: string;
  name: string;
  role: string;
  nationality: string | null;
  sourceUrl: string;
  verifiedAt: string;
}

export interface IplPlayerSummary {
  id: number;
  slug: string;
  name: string;
  country: string;
  isOverseas: boolean;
  role: 'Batter' | 'Bowler' | 'All-Rounder' | 'Wicketkeeper';
  battingStyle: string | null;
  bowlingStyle: string | null;
  teamCode?: string | null;
  auctionPrice?: string | null;
  squadRole?: string;
  isCaptain?: boolean;
  isViceCaptain?: boolean;
  isWicketkeeper?: boolean;
  isActive2027?: boolean;
  imageUrl?: string | null;
  bio?: string | null;
  sourceUrl: string;
  verifiedAt: string;
}

export interface PlayerSeasonStat {
  id: number;
  playerId: number;
  season: number;
  teamCode: string;
  matches: number | null;
  innings: number | null;
  runs: number | null;
  highestScore: string | null;
  battingAvg: string | null;
  strikeRate: string | null;
  hundreds: number | null;
  fifties: number | null;
  fours: number | null;
  sixes: number | null;
  overs: string | null;
  wickets: number | null;
  economy: string | null;
  bowlingAvg: string | null;
  bowlingStrikeRate: string | null;
  bestBowling: string | null;
  fourWickets: number | null;
  fiveWickets: number | null;
  catches?: number | null;
  stumpings?: number | null;
  runOuts?: number | null;
  sourceUrl: string;
  verifiedAt: string;
}

export interface PlayerCareerStat {
  id: number;
  playerId: number;
  matches: number | null;
  innings: number | null;
  runs: number | null;
  highestScore: string | null;
  battingAvg: string | null;
  strikeRate: string | null;
  hundreds: number | null;
  fifties: number | null;
  fours: number | null;
  sixes: number | null;
  overs: string | null;
  wickets: number | null;
  economy: string | null;
  bowlingAvg: string | null;
  bowlingStrikeRate: string | null;
  bestBowling: string | null;
  fourWickets: number | null;
  fiveWickets: number | null;
  catches?: number | null;
  stumpings?: number | null;
  runOuts?: number | null;
  sourceUrl: string;
  verifiedAt: string;
}

export interface PlayerMatchStat {
  id: number;
  playerId: number;
  matchDate: string;
  season: number;
  opponentCode: string;
  venue: string;
  runsScored: number | null;
  ballsFaced: number | null;
  fours: number | null;
  sixes: number | null;
  oversBowled: string | null;
  wicketsTaken: number | null;
  runsConceded: number | null;
  resultSummary: string;
  sourceUrl: string;
  verifiedAt: string;
}

export interface PlayerFranchiseHistory {
  id: number;
  playerId: number;
  teamCode: string;
  fromYear: number;
  toYear: number | null;
}

export interface RoomInfo {
  id: number;
  code: string;
  name: string;
  description: string | null;
  status: 'active' | 'locked' | 'closed';
  maxMembers: number;
  predictionLockAt: string;
  isPredictionLocked?: boolean;
  closedAt?: string | null;
  closedBy?: string | null;
  createdAt: string;
}

export interface RoomMemberInfo {
  id: number;
  displayName: string;
  initials: string;
  role: 'host' | 'member';
  isOnline: boolean;
  lastSeenAt?: string;
  joinedAt: string;
}

export interface SavedPlayingXi {
  id: number;
  memberId: number;
  ownerName?: string;
  name: string;
  teamCode: string;
  starterIds: number[];
  captainId: number;
  viceCaptainId: number;
  impactPlayerId: number | null;
  isShared: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface PredictionEntry {
  id: number;
  roomId: number;
  memberId: number;
  memberName?: string;
  categoryKey: string;
  selectionValue: string;
  selectionLabel: string;
  updatedAt: string;
}

export interface RoomActivityItem {
  id: number;
  actorName: string;
  actionType: string;
  summary: string;
  createdAt: string;
}

export interface RoomChatMessage {
  id: number;
  roomId: number;
  memberId: number | null;
  senderName: string;
  senderInitials: string;
  messageType: 'text' | 'audio';
  body: string | null;
  audioDurationSec: number | null;
  audioMimeType: string | null;
  audioUrl: string | null;
  createdAt: string;
}

export interface DugoutMeetingInfo {
  id: number;
  roomId: number;
  livekitRoomName: string;
  status: 'idle' | 'active' | 'ended';
  startedByMemberId: number | null;
  startedAt: string | null;
  endedAt: string | null;
  endedBy: string | null;
  activePresenterMemberId: number | null;
  updatedAt: string;
}

export interface DugoutMeetingParticipant {
  id: number;
  meetingId: number;
  memberId: number;
  displayName: string;
  initials: string;
  role: 'host' | 'member';
  identity: string;
  seatNumber: number; // 1..10
  isMicEnabled: boolean;
  isCameraEnabled: boolean;
  isScreenSharing: boolean;
  connectionStatus: 'connecting' | 'connected' | 'reconnecting';
  joinedAt: string;
  lastHeartbeatAt: string;
}

export interface DugoutMeetingPayload {
  roomCode: string;
  roomStatus: 'active' | 'locked' | 'closed';
  maxParticipants: number;
  turnConfigured: boolean;
  iceServers: RTCIceServer[];
  iceTtlSeconds: number;
  meeting: DugoutMeetingInfo | null;
  participants: DugoutMeetingParticipant[];
  myParticipant: DugoutMeetingParticipant | null;
  suggestedSeatNumber: number | null;
}

export interface MeetingReaction {
  id: string;
  memberId: number;
  senderName: string;
  seatNumber: number | null;
  label: string;
  createdAt: number;
}

export interface LeaderboardRow {
  rank: number;
  memberId: number;
  displayName: string;
  initials: string;
  role: 'host' | 'member';
  points: number | null;
  predictionsCount: number;
  totalCategories: number;
}

export interface WorkspacePayload {
  room: RoomInfo;
  currentMember: RoomMemberInfo;
  members: RoomMemberInfo[];
  myXis: SavedPlayingXi[];
  sharedXis: SavedPlayingXi[];
  myPredictions: PredictionEntry[];
  roomPredictions: PredictionEntry[];
  leaderboard: {
    preSeasonMessage: string;
    standings: LeaderboardRow[];
  };
  activities: RoomActivityItem[];
}

export const PREDICTION_CATEGORY_META: {
  key: string;
  title: string;
  type: 'player' | 'team';
  hint: string;
}[] = [
  { key: 'orange_cap', title: 'Orange Cap', type: 'player', hint: 'Highest run-scorer of IPL 2027' },
  { key: 'purple_cap', title: 'Purple Cap', type: 'player', hint: 'Highest wicket-taker of IPL 2027' },
  { key: 'most_sixes', title: 'Most Sixes', type: 'player', hint: 'Maximum sixes hit in IPL 2027' },
  { key: 'most_fours', title: 'Most Fours', type: 'player', hint: 'Maximum fours hit in IPL 2027' },
  { key: 'most_centuries', title: 'Most Centuries', type: 'player', hint: 'Most 100+ scores in IPL 2027' },
  { key: 'tournament_winner', title: 'Tournament Winner', type: 'team', hint: 'IPL 2027 Champion franchise' },
  { key: 'runner_up', title: 'Runner-up', type: 'team', hint: 'IPL 2027 Finalist franchise' },
  { key: 'mvp', title: 'Most Valuable Player', type: 'player', hint: 'Overall MVP of IPL 2027' },
  { key: 'emerging_player', title: 'Emerging Player', type: 'player', hint: 'Breakout young star of IPL 2027' },
  { key: 'best_bowling', title: 'Best Bowling Performance', type: 'player', hint: 'Best match bowling figures' },
  { key: 'highest_team_score', title: 'Highest Team Score', type: 'team', hint: 'Franchise posting highest innings total' },
  { key: 'lowest_team_score', title: 'Lowest Team Score', type: 'team', hint: 'Franchise posting lowest completed total' },
];

export function statValue(val: string | number | null | undefined, fallback = '—'): string {
  if (val === null || val === undefined || val === '') {
    return fallback;
  }
  return String(val);
}

export function formatCountdown(targetIso: string): {
  locked: boolean;
  days: number;
  hours: number;
  minutes: number;
  seconds: number;
  label: string;
} {
  const diff = new Date(targetIso).getTime() - Date.now();
  if (diff <= 0 || Number.isNaN(diff)) {
    return { locked: true, days: 0, hours: 0, minutes: 0, seconds: 0, label: 'Locked' };
  }
  const days = Math.floor(diff / (1000 * 60 * 60 * 24));
  const hours = Math.floor((diff / (1000 * 60 * 60)) % 24);
  const minutes = Math.floor((diff / (1000 * 60)) % 60);
  const seconds = Math.floor((diff / 1000) % 60);
  return {
    locked: false,
    days,
    hours,
    minutes,
    seconds,
    label: `${days}d ${String(hours).padStart(2, '0')}h ${String(minutes).padStart(2, '0')}m ${String(seconds).padStart(2, '0')}s`,
  };
}
