import {
  boolean,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

// Authenticated Users (Firebase Auth)
export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  email: text('email').notNull(),
  displayName: text('display_name'),
  status: text('status').notNull().default('active'), // 'active' | 'inactive'
  lastActiveAt: timestamp('last_active_at').defaultNow().notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// Explicit Admin Role Table (Server-verified RBAC)
export const adminRoles = pgTable(
  'admin_roles',
  {
    id: serial('id').primaryKey(),
    email: text('email').notNull().unique(),
    uid: text('uid'),
    role: text('role').notNull().default('admin'), // 'super_admin' | 'admin'
    grantedBy: text('granted_by'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('admin_roles_uid_idx').on(table.uid)]
);

// Centralized IPL Franchises
export const teams = pgTable(
  'teams',
  {
    id: serial('id').primaryKey(),
    code: text('code').notNull().unique(), // CSK, MI, RCB, KKR, DC, PBKS, RR, SRH, GT, LSG
    name: text('name').notNull(),
    shortName: text('short_name').notNull(),
    primaryColor: text('primary_color').notNull(),
    secondaryColor: text('secondary_color').notNull(),
    homeGround: text('home_ground').notNull(),
    captain: text('captain'),
    viceCaptain: text('vice_captain'),
    headCoach: text('head_coach'),
    titlesCount: integer('titles_count').notNull().default(0),
    titleYears: text('title_years'),
    foundedYear: integer('founded_year').notNull().default(2008),
    sourceUrl: text('source_url').notNull(),
    verifiedAt: text('verified_at').notNull(),
  },
  (table) => [uniqueIndex('teams_code_idx').on(table.code)]
);

// Franchise Coaching & Support Staff
export const coaches = pgTable(
  'coaches',
  {
    id: serial('id').primaryKey(),
    teamCode: text('team_code')
      .notNull()
      .references(() => teams.code, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    role: text('role').notNull(),
    nationality: text('nationality'),
    sourceUrl: text('source_url').notNull(),
    verifiedAt: text('verified_at').notNull(),
  },
  (table) => [index('coaches_team_code_idx').on(table.teamCode)]
);

// Centralized IPL Players
export const players = pgTable(
  'players',
  {
    id: serial('id').primaryKey(),
    slug: text('slug').notNull().unique(),
    name: text('name').notNull(),
    country: text('country').notNull(),
    isOverseas: boolean('is_overseas').notNull().default(false),
    role: text('role').notNull(), // 'Batter' | 'Bowler' | 'All-Rounder' | 'Wicketkeeper'
    battingStyle: text('batting_style'),
    bowlingStyle: text('bowling_style'),
    imageUrl: text('image_url'),
    bio: text('bio'),
    sourceUrl: text('source_url').notNull(),
    verifiedAt: text('verified_at').notNull(),
  },
  (table) => [
    index('players_name_idx').on(table.name),
    index('players_role_idx').on(table.role),
  ]
);

// 2027 Team Squads
export const teamSquads = pgTable(
  'team_squads',
  {
    id: serial('id').primaryKey(),
    teamCode: text('team_code')
      .notNull()
      .references(() => teams.code, { onDelete: 'cascade' }),
    playerId: integer('player_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    season: integer('season').notNull().default(2027),
    auctionPrice: text('auction_price'), // Nullable -> renders 'Not available' when unknown
    squadRole: text('squad_role').notNull(),
    isCaptain: boolean('is_captain').notNull().default(false),
    isViceCaptain: boolean('is_vice_captain').notNull().default(false),
    isWicketkeeper: boolean('is_wicketkeeper').notNull().default(false),
    sourceUrl: text('source_url').notNull(),
    verifiedAt: text('verified_at').notNull(),
  },
  (table) => [
    index('team_squads_team_idx').on(table.teamCode, table.season),
    uniqueIndex('team_squads_unique_idx').on(table.teamCode, table.playerId, table.season),
  ]
);

// Historical Matches Reference
export const matches = pgTable(
  'matches',
  {
    id: serial('id').primaryKey(),
    season: integer('season').notNull(),
    matchDate: text('match_date').notNull(),
    venue: text('venue').notNull(),
    team1Code: text('team1_code').notNull(),
    team2Code: text('team2_code').notNull(),
    winnerCode: text('winner_code'),
    margin: text('margin'),
    sourceUrl: text('source_url').notNull(),
    verifiedAt: text('verified_at').notNull(),
  },
  (table) => [index('matches_season_idx').on(table.season)]
);

// Player Season-by-Season Stats (2008 - 2027; unknown values stay null)
export const playerSeasonStats = pgTable(
  'player_season_stats',
  {
    id: serial('id').primaryKey(),
    playerId: integer('player_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    season: integer('season').notNull(),
    teamCode: text('team_code').notNull(),
    matches: integer('matches'),
    innings: integer('innings'),
    runs: integer('runs'),
    highestScore: text('highest_score'),
    battingAvg: numeric('batting_avg', { precision: 6, scale: 2 }),
    strikeRate: numeric('strike_rate', { precision: 6, scale: 2 }),
    hundreds: integer('hundreds'),
    fifties: integer('fifties'),
    fours: integer('fours'),
    sixes: integer('sixes'),
    overs: numeric('overs', { precision: 6, scale: 1 }),
    wickets: integer('wickets'),
    economy: numeric('economy', { precision: 5, scale: 2 }),
    bowlingAvg: numeric('bowling_avg', { precision: 6, scale: 2 }),
    bowlingStrikeRate: numeric('bowling_strike_rate', { precision: 6, scale: 2 }),
    bestBowling: text('best_bowling'),
    fourWickets: integer('four_wickets'),
    fiveWickets: integer('five_wickets'),
    catches: integer('catches'),
    stumpings: integer('stumpings'),
    runOuts: integer('run_outs'),
    sourceUrl: text('source_url').notNull(),
    verifiedAt: text('verified_at').notNull(),
  },
  (table) => [
    index('player_season_stats_player_idx').on(table.playerId, table.season),
    index('player_season_stats_season_idx').on(table.season),
  ]
);

// Cricbuzz-Verified All-Time IPL Career Totals (2008 - 2026; unknown values stay null)
export const playerCareerStats = pgTable(
  'player_career_stats',
  {
    id: serial('id').primaryKey(),
    playerId: integer('player_id')
      .notNull()
      .unique()
      .references(() => players.id, { onDelete: 'cascade' }),
    matches: integer('matches'),
    innings: integer('innings'),
    runs: integer('runs'),
    highestScore: text('highest_score'),
    battingAvg: numeric('batting_avg', { precision: 6, scale: 2 }),
    strikeRate: numeric('strike_rate', { precision: 6, scale: 2 }),
    hundreds: integer('hundreds'),
    fifties: integer('fifties'),
    fours: integer('fours'),
    sixes: integer('sixes'),
    overs: numeric('overs', { precision: 6, scale: 1 }),
    wickets: integer('wickets'),
    economy: numeric('economy', { precision: 5, scale: 2 }),
    bowlingAvg: numeric('bowling_avg', { precision: 6, scale: 2 }),
    bowlingStrikeRate: numeric('bowling_strike_rate', { precision: 6, scale: 2 }),
    bestBowling: text('best_bowling'),
    fourWickets: integer('four_wickets'),
    fiveWickets: integer('five_wickets'),
    catches: integer('catches'),
    stumpings: integer('stumpings'),
    runOuts: integer('run_outs'),
    sourceUrl: text('source_url').notNull(),
    verifiedAt: text('verified_at').notNull(),
  },
  (table) => [uniqueIndex('player_career_stats_player_idx').on(table.playerId)]
);

// Last 5 IPL Match Performances
export const playerMatchStats = pgTable(
  'player_match_stats',
  {
    id: serial('id').primaryKey(),
    playerId: integer('player_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    matchDate: text('match_date').notNull(),
    season: integer('season').notNull(),
    opponentCode: text('opponent_code').notNull(),
    venue: text('venue').notNull(),
    runsScored: integer('runs_scored'),
    ballsFaced: integer('balls_faced'),
    fours: integer('fours'),
    sixes: integer('sixes'),
    oversBowled: numeric('overs_bowled', { precision: 4, scale: 1 }),
    wicketsTaken: integer('wickets_taken'),
    runsConceded: integer('runs_conceded'),
    resultSummary: text('result_summary').notNull(),
    sourceUrl: text('source_url').notNull(),
    verifiedAt: text('verified_at').notNull(),
  },
  (table) => [index('player_match_stats_player_idx').on(table.playerId, table.matchDate)]
);

// Career Franchise History
export const playerFranchises = pgTable(
  'player_franchises',
  {
    id: serial('id').primaryKey(),
    playerId: integer('player_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    teamCode: text('team_code').notNull(),
    fromYear: integer('from_year').notNull(),
    toYear: integer('to_year'),
  },
  (table) => [index('player_franchises_player_idx').on(table.playerId)]
);

// Data Sources & Verification Registry
export const dataSources = pgTable('data_sources', {
  id: serial('id').primaryKey(),
  name: text('name').notNull(),
  category: text('category').notNull(),
  url: text('url').notNull(),
  licenseNote: text('license_note').notNull(),
  verifiedAt: text('verified_at').notNull(),
  status: text('status').notNull().default('verified'),
});

// Admin Data Correction & Pending Review Queue
export const dataCorrections = pgTable(
  'data_corrections',
  {
    id: serial('id').primaryKey(),
    entityType: text('entity_type').notNull(), // 'team' | 'player' | 'squad' | 'stats'
    entityKey: text('entity_key').notNull(),
    fieldName: text('field_name').notNull(),
    oldValue: text('old_value'),
    newValue: text('new_value').notNull(),
    sourceUrl: text('source_url').notNull(),
    status: text('status').notNull().default('pending'), // 'pending' | 'approved' | 'rejected'
    submittedBy: text('submitted_by').notNull(),
    reviewedBy: text('reviewed_by'),
    reviewedAt: timestamp('reviewed_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('data_corrections_status_idx').on(table.status)]
);

// Private Strategy Rooms (Target: 1,000 rooms, max 10 active members each)
export const rooms = pgTable(
  'rooms',
  {
    id: serial('id').primaryKey(),
    code: text('code').notNull().unique(), // 8-char uppercase excluding O,0,I,1
    name: text('name').notNull(),
    description: text('description').default(''),
    status: text('status').notNull().default('active'), // 'active' | 'locked' | 'closed'
    maxMembers: integer('max_members').notNull().default(10),
    creatorMemberId: integer('creator_member_id'),
    creatorName: text('creator_name'),
    idempotencyKey: text('idempotency_key'),
    predictionLockAt: timestamp('prediction_lock_at').notNull(),
    lastActivityAt: timestamp('last_activity_at').defaultNow().notNull(),
    closedAt: timestamp('closed_at'),
    closedBy: text('closed_by'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('rooms_code_idx').on(table.code),
    index('rooms_status_idx').on(table.status),
    index('rooms_created_idx').on(table.createdAt),
    index('rooms_last_activity_idx').on(table.lastActivityAt),
    index('rooms_idempotency_idx').on(table.idempotencyKey),
  ]
);

// Room Memberships (Up to 10 active members per room)
export const roomMembers = pgTable(
  'room_members',
  {
    id: serial('id').primaryKey(),
    roomId: integer('room_id')
      .notNull()
      .references(() => rooms.id, { onDelete: 'cascade' }),
    displayName: text('display_name').notNull(),
    initials: text('initials').notNull(),
    sessionTokenHash: text('session_token_hash').notNull(),
    role: text('role').notNull().default('member'), // 'host' | 'member'
    status: text('status').notNull().default('active'), // 'active' | 'left' | 'removed'
    isActive: boolean('is_active').notNull().default(true),
    isOnline: boolean('is_online').notNull().default(false),
    lastSeenAt: timestamp('last_seen_at').defaultNow().notNull(),
    joinedAt: timestamp('joined_at').defaultNow().notNull(),
    leftAt: timestamp('left_at'),
  },
  (table) => [
    index('room_members_room_active_idx').on(table.roomId, table.isActive),
    index('room_members_joined_idx').on(table.joinedAt),
    uniqueIndex('room_members_token_idx').on(table.sessionTokenHash),
  ]
);

// Saved Playing XIs per Member per Room
export const playingXis = pgTable(
  'playing_xis',
  {
    id: serial('id').primaryKey(),
    roomId: integer('room_id')
      .notNull()
      .references(() => rooms.id, { onDelete: 'cascade' }),
    memberId: integer('member_id')
      .notNull()
      .references(() => roomMembers.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    teamCode: text('team_code')
      .notNull()
      .references(() => teams.code),
    starterIds: jsonb('starter_ids').$type<number[]>().notNull(),
    captainId: integer('captain_id').notNull(),
    viceCaptainId: integer('vice_captain_id').notNull(),
    impactPlayerId: integer('impact_player_id'),
    isShared: boolean('is_shared').notNull().default(false),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('playing_xis_room_member_idx').on(table.roomId, table.memberId)]
);

// 12 Tournament Predictions per Member per Room
export const predictions = pgTable(
  'predictions',
  {
    id: serial('id').primaryKey(),
    roomId: integer('room_id')
      .notNull()
      .references(() => rooms.id, { onDelete: 'cascade' }),
    memberId: integer('member_id')
      .notNull()
      .references(() => roomMembers.id, { onDelete: 'cascade' }),
    categoryKey: text('category_key').notNull(),
    selectionValue: text('selection_value').notNull(),
    selectionLabel: text('selection_label').notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('predictions_member_category_idx').on(table.roomId, table.memberId, table.categoryKey),
  ]
);

// Room Activity Feed
export const roomActivities = pgTable(
  'room_activities',
  {
    id: serial('id').primaryKey(),
    roomId: integer('room_id')
      .notNull()
      .references(() => rooms.id, { onDelete: 'cascade' }),
    memberId: integer('member_id').references(() => roomMembers.id, { onDelete: 'set null' }),
    actorName: text('actor_name').notNull(),
    actionType: text('action_type').notNull(),
    summary: text('summary').notNull(),
    metadata: jsonb('metadata').$type<Record<string, unknown>>(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('room_activities_room_idx').on(table.roomId, table.createdAt),
    index('room_activities_action_idx').on(table.actionType, table.createdAt),
  ]
);

// Room-Scoped Chat Messages (Text & Audio Voice Notes — Purged Permanently on Room Close)
export const roomChatMessages = pgTable(
  'room_chat_messages',
  {
    id: serial('id').primaryKey(),
    roomId: integer('room_id')
      .notNull()
      .references(() => rooms.id, { onDelete: 'cascade' }),
    memberId: integer('member_id').references(() => roomMembers.id, { onDelete: 'set null' }),
    senderName: text('sender_name').notNull(),
    senderInitials: text('sender_initials').notNull(),
    messageType: text('message_type').notNull().default('text'), // 'text' | 'audio'
    body: text('body'),
    audioFilename: text('audio_filename'),
    audioMimeType: text('audio_mime_type'),
    audioDurationSec: integer('audio_duration_sec'),
    audioSizeBytes: integer('audio_size_bytes'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('room_chat_messages_room_created_idx').on(table.roomId, table.createdAt)]
);

// Real-Time Dugout Meeting Metadata (Zero media/audio/video recording stored)
export const dugoutMeetings = pgTable(
  'dugout_meetings',
  {
    id: serial('id').primaryKey(),
    roomId: integer('room_id')
      .notNull()
      .unique()
      .references(() => rooms.id, { onDelete: 'cascade' }),
    livekitRoomName: text('livekit_room_name').notNull().unique(),
    status: text('status').notNull().default('idle'), // 'idle' | 'active' | 'ended'
    startedByMemberId: integer('started_by_member_id').references(() => roomMembers.id, {
      onDelete: 'set null',
    }),
    startedAt: timestamp('started_at'),
    endedAt: timestamp('ended_at'),
    endedBy: text('ended_by'),
    activePresenterMemberId: integer('active_presenter_member_id').references(
      () => roomMembers.id,
      { onDelete: 'set null' },
    ),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [uniqueIndex('dugout_meetings_room_idx').on(table.roomId)]
);

// Active Seated Participants in a Dugout Meeting (Strict max 10 seats, unique identity)
export const dugoutMeetingParticipants = pgTable(
  'dugout_meeting_participants',
  {
    id: serial('id').primaryKey(),
    meetingId: integer('meeting_id')
      .notNull()
      .references(() => dugoutMeetings.id, { onDelete: 'cascade' }),
    roomId: integer('room_id')
      .notNull()
      .references(() => rooms.id, { onDelete: 'cascade' }),
    memberId: integer('member_id')
      .notNull()
      .references(() => roomMembers.id, { onDelete: 'cascade' }),
    identity: text('identity').notNull().unique(),
    seatNumber: integer('seat_number').notNull(), // 1..10
    isMicEnabled: boolean('is_mic_enabled').notNull().default(true),
    isCameraEnabled: boolean('is_camera_enabled').notNull().default(false),
    isScreenSharing: boolean('is_screen_sharing').notNull().default(false),
    connectionStatus: text('connection_status').notNull().default('connecting'), // 'connecting' | 'connected' | 'reconnecting'
    joinedAt: timestamp('joined_at').defaultNow().notNull(),
    lastHeartbeatAt: timestamp('last_heartbeat_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('dugout_meeting_seat_idx').on(table.meetingId, table.seatNumber),
    uniqueIndex('dugout_meeting_member_idx').on(table.meetingId, table.memberId),
    index('dugout_meeting_heartbeat_idx').on(table.lastHeartbeatAt),
  ]
);

// Historical Dugout Meeting Sessions (accurate counts & duration without overwriting)
export const meetingSessions = pgTable(
  'meeting_sessions',
  {
    id: serial('id').primaryKey(),
    meetingId: integer('meeting_id')
      .notNull()
      .references(() => dugoutMeetings.id, { onDelete: 'cascade' }),
    roomId: integer('room_id')
      .notNull()
      .references(() => rooms.id, { onDelete: 'cascade' }),
    startedByMemberId: integer('started_by_member_id').references(() => roomMembers.id, {
      onDelete: 'set null',
    }),
    startedAt: timestamp('started_at').defaultNow().notNull(),
    endedAt: timestamp('ended_at'),
    endedBy: text('ended_by'),
    durationSec: integer('duration_sec'),
    peakParticipants: integer('peak_participants').notNull().default(1),
    totalJoins: integer('total_joins').notNull().default(1),
    connectedCount: integer('connected_count').notNull().default(0),
    failedCount: integer('failed_count').notNull().default(0),
  },
  (table) => [
    index('meeting_sessions_room_idx').on(table.roomId, table.startedAt),
    index('meeting_sessions_started_idx').on(table.startedAt),
  ]
);

// Platform Feedback Form Submissions
export const feedback = pgTable(
  'feedback',
  {
    id: serial('id').primaryKey(),
    roomCode: text('room_code'),
    category: text('category').notNull().default('general'), // 'general' | 'meet' | 'chat' | 'playing_xi' | 'predictions' | 'explore' | 'bug'
    experienceRating: integer('experience_rating').notNull(),
    easeOfUseRating: integer('ease_of_use_rating').notNull(),
    likedFeature: text('liked_feature').notNull(),
    improveSuggestion: text('improve_suggestion').notNull(),
    wouldUseAgain: text('would_use_again').notNull(), // 'Yes' | 'Maybe' | 'No'
    additionalNotes: text('additional_notes').default(''),
    submissionKey: text('submission_key'),
    status: text('status').notNull().default('new'), // 'new' | 'reviewed' | 'resolved'
    adminResponse: text('admin_response'),
    reviewedBy: text('reviewed_by'),
    reviewedAt: timestamp('reviewed_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('feedback_created_idx').on(table.createdAt),
    index('feedback_status_idx').on(table.status),
    index('feedback_category_idx').on(table.category),
    index('feedback_submission_key_idx').on(table.submissionKey),
  ]
);

// Privacy-Respecting First-Party Analytics (Never stores raw IP addresses or chat bodies)
export const analyticsEvents = pgTable(
  'analytics_events',
  {
    id: serial('id').primaryKey(),
    visitorId: text('visitor_id').notNull(),
    sessionId: text('session_id'),
    userId: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
    roomId: integer('room_id').references(() => rooms.id, { onDelete: 'set null' }),
    eventType: text('event_type').notNull(),
    path: text('path').notNull(),
    platform: text('platform').notNull().default('web'), // 'web' | 'android' | 'ios'
    status: text('status').notNull().default('ok'), // 'ok' | 'error'
    utmSource: text('utm_source').notNull().default('direct'), // 'telegram' | 'whatsapp' | 'direct' | 'other'
    deviceType: text('device_type').notNull().default('desktop'), // 'mobile' | 'desktop' | 'tablet'
    browser: text('browser').notNull().default('Other'),
    region: text('region').notNull().default('Unknown'),
    roomCode: text('room_code'),
    teamCode: text('team_code'),
    metadata: jsonb('metadata').$type<Record<string, unknown>>(),
    idempotencyKey: text('idempotency_key'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('analytics_created_idx').on(table.createdAt),
    index('analytics_event_type_idx').on(table.eventType),
    index('analytics_utm_idx').on(table.utmSource),
    index('analytics_room_idx').on(table.roomId),
    index('analytics_visitor_idx').on(table.visitorId),
    index('analytics_platform_idx').on(table.platform),
    index('analytics_type_created_idx').on(table.eventType, table.createdAt),
    index('analytics_idempotency_idx').on(table.idempotencyKey),
  ]
);
