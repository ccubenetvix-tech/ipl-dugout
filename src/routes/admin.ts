import { Router } from 'express';
import { and, desc, eq, gte, ilike, lte, or, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  analyticsEvents,
  dataCorrections,
  dataSources,
  feedback,
  meetingSessions,
  players,
  playingXis,
  predictions,
  roomActivities,
  roomChatMessages,
  roomMembers,
  rooms,
  teamSquads,
  teams,
  users,
} from '../db/schema.ts';
import { ensureIplSeeded } from '../db/seed-ipl.ts';
import { recordAnalyticsEventSafe } from '../lib/analytics-tracker.ts';
import { permanentlyCloseRoom } from '../lib/room-cleanup.ts';
import { type AuthRequest, requireAdmin } from '../middleware/auth.ts';

let getPeakConcurrentUsersFn: () => { current: number; peak: number } = () => ({
  current: 0,
  peak: 0,
});
let adminCloseRoomSocketsFn: (roomCode: string) => void = () => {};

export function registerAdminRealtimeMetrics(fn: () => { current: number; peak: number }) {
  getPeakConcurrentUsersFn = fn;
}

export function registerAdminRoomCloseHook(fn: (roomCode: string) => void) {
  adminCloseRoomSocketsFn = fn;
}

type DateRangeKey = 'today' | '7d' | '30d' | '90d' | 'all' | 'custom';

function parseDateRange(query: Record<string, unknown>): {
  range: DateRangeKey;
  from: Date | null;
  to: Date | null;
  label: string;
} {
  const raw = String(query.range ?? '30d').toLowerCase().trim();
  const now = new Date();
  const startOfTodayUtc = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));

  if (raw === 'today') {
    return { range: 'today', from: startOfTodayUtc, to: now, label: 'Today (UTC)' };
  }
  if (raw === '7d') {
    return { range: '7d', from: new Date(now.getTime() - 7 * 86_400_000), to: now, label: 'Last 7 days' };
  }
  if (raw === '30d') {
    return { range: '30d', from: new Date(now.getTime() - 30 * 86_400_000), to: now, label: 'Last 30 days' };
  }
  if (raw === '90d') {
    return { range: '90d', from: new Date(now.getTime() - 90 * 86_400_000), to: now, label: 'Last 90 days' };
  }
  if (raw === 'all') {
    return { range: 'all', from: null, to: null, label: 'All time' };
  }
  if (raw === 'custom') {
    const rawFrom = typeof query.from === 'string' ? query.from.trim() : '';
    const rawTo = typeof query.to === 'string' ? query.to.trim() : '';
    const parsedFrom = rawFrom ? new Date(`${rawFrom}T00:00:00.000Z`) : null;
    const parsedTo = rawTo ? new Date(`${rawTo}T23:59:59.999Z`) : null;
    const validFrom = parsedFrom && !Number.isNaN(parsedFrom.getTime()) ? parsedFrom : null;
    const validTo = parsedTo && !Number.isNaN(parsedTo.getTime()) ? parsedTo : null;
    if (validFrom || validTo) {
      return {
        range: 'custom',
        from: validFrom,
        to: validTo,
        label: `${rawFrom || 'Start'} to ${rawTo || 'Now'}`,
      };
    }
  }
  return { range: '30d', from: new Date(now.getTime() - 30 * 86_400_000), to: now, label: 'Last 30 days' };
}

function parsePagination(query: Record<string, unknown>, defaultLimit = 25, maxLimit = 100) {
  const page = Math.max(1, Number.parseInt(String(query.page ?? '1'), 10) || 1);
  const limit = Math.min(
    maxLimit,
    Math.max(1, Number.parseInt(String(query.limit ?? String(defaultLimit)), 10) || defaultLimit),
  );
  return { page, limit, offset: (page - 1) * limit };
}

const router = Router();

// Every admin route requires cryptographic Firebase ID Token + explicit admin_roles verification
router.use(requireAdmin);

router.use(async (_req, res, next) => {
  try {
    await ensureIplSeeded();
    next();
  } catch (error) {
    console.error('Admin seed check error:', error);
    res.status(500).json({ error: 'Database initialization error' });
  }
});

// GET /api/admin/me - Confirm verified administrator session
router.get('/me', (req: AuthRequest, res) => {
  res.json({
    authorized: true,
    email: req.user?.email ?? '',
    role: req.adminRole ?? 'admin',
  });
});

// GET /api/admin/overview - Verified, date-filterable analytics directly from persisted tables
router.get('/overview', async (req, res) => {
  try {
    const { range, from, to, label } = parseDateRange(req.query);
    const now = new Date();
    const startOfTodayUtc = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
    const oneDayAgo = new Date(now.getTime() - 86_400_000);
    const sevenDaysAgo = new Date(now.getTime() - 7 * 86_400_000);
    const thirtyDaysAgo = new Date(now.getTime() - 30 * 86_400_000);

    const eventConds = [];
    if (from) eventConds.push(gte(analyticsEvents.createdAt, from));
    if (to) eventConds.push(lte(analyticsEvents.createdAt, to));
    const eventWhere = eventConds.length > 0 ? and(...eventConds) : undefined;

    const roomConds = [];
    if (from) roomConds.push(gte(rooms.createdAt, from));
    if (to) roomConds.push(lte(rooms.createdAt, to));
    const roomWhere = roomConds.length > 0 ? and(...roomConds) : undefined;

    const fbConds = [];
    if (from) fbConds.push(gte(feedback.createdAt, from));
    if (to) fbConds.push(lte(feedback.createdAt, to));
    const fbWhere = fbConds.length > 0 ? and(...fbConds) : undefined;

    const meetConds = [];
    if (from) meetConds.push(gte(meetingSessions.startedAt, from));
    if (to) meetConds.push(lte(meetingSessions.startedAt, to));
    const meetWhere = meetConds.length > 0 ? and(...meetConds) : undefined;

    // 1. Visitor & Platform Usage Stats (all-time DAU/WAU/MAU + selected range)
    const [allVisitorStats] = await db
      .select({
        dau: sql<number>`count(distinct ${analyticsEvents.visitorId}) filter (where ${analyticsEvents.createdAt} >= ${oneDayAgo} and ${analyticsEvents.visitorId} <> 'anon' and ${analyticsEvents.visitorId} <> 'system' and ${analyticsEvents.visitorId} <> 'admin')::int`,
        wau: sql<number>`count(distinct ${analyticsEvents.visitorId}) filter (where ${analyticsEvents.createdAt} >= ${sevenDaysAgo} and ${analyticsEvents.visitorId} <> 'anon' and ${analyticsEvents.visitorId} <> 'system' and ${analyticsEvents.visitorId} <> 'admin')::int`,
        mau: sql<number>`count(distinct ${analyticsEvents.visitorId}) filter (where ${analyticsEvents.createdAt} >= ${thirtyDaysAgo} and ${analyticsEvents.visitorId} <> 'anon' and ${analyticsEvents.visitorId} <> 'system' and ${analyticsEvents.visitorId} <> 'admin')::int`,
        returningVisitors: sql<number>`(
          SELECT count(*)::int FROM (
            SELECT visitor_id
            FROM analytics_events
            WHERE visitor_id NOT IN ('anon', 'system', 'admin')
            GROUP BY visitor_id
            HAVING count(distinct date_trunc('day', created_at)) >= 2
          ) t
        )`,
        unmatchedEventRooms: sql<number>`count(*) filter (where ${analyticsEvents.roomCode} is not null and ${analyticsEvents.roomId} is null)::int`,
      })
      .from(analyticsEvents);

    const [rangeVisitorStats] = await db
      .select({
        totalEvents: sql<number>`count(*)::int`,
        pageViews: sql<number>`count(*) filter (where ${analyticsEvents.eventType} = 'page_view')::int`,
        uniqueVisitors: sql<number>`count(distinct ${analyticsEvents.visitorId}) filter (where ${analyticsEvents.visitorId} <> 'anon' and ${analyticsEvents.visitorId} <> 'system' and ${analyticsEvents.visitorId} <> 'admin')::int`,
      })
      .from(analyticsEvents)
      .where(eventWhere);

    const [regUserStats] = await db
      .select({
        registeredUsers: sql<number>`count(*)::int`,
        newInRange: from
          ? sql<number>`count(*) filter (where ${users.createdAt} >= ${from})::int`
          : sql<number>`count(*)::int`,
      })
      .from(users);

    // 2. Authoritative Room Stats (strictly from persisted rooms table)
    const [roomStats] = await db
      .select({
        totalRoomsEver: sql<number>`count(*)::int`,
        activeRooms: sql<number>`count(*) filter (where ${rooms.status} = 'active')::int`,
        lockedRooms: sql<number>`count(*) filter (where ${rooms.status} = 'locked')::int`,
        closedRooms: sql<number>`count(*) filter (where ${rooms.status} = 'closed')::int`,
        createdToday: sql<number>`count(*) filter (where ${rooms.createdAt} >= ${startOfTodayUtc})::int`,
        createdThisWeek: sql<number>`count(*) filter (where ${rooms.createdAt} >= ${sevenDaysAgo})::int`,
        createdThisMonth: sql<number>`count(*) filter (where ${rooms.createdAt} >= ${thirtyDaysAgo})::int`,
        zeroActivityRooms: sql<number>`count(*) filter (where (
          select count(*) from room_activities ra where ra.room_id = rooms.id and ra.action_type <> 'room_created'
        ) = 0 and (
          select count(*) from playing_xis px where px.room_id = rooms.id
        ) = 0 and (
          select count(*) from predictions p where p.room_id = rooms.id
        ) = 0)::int`,
        totalCapacity: sql<number>`coalesce(sum(${rooms.maxMembers}) filter (where ${rooms.status} <> 'closed'), 0)::int`,
      })
      .from(rooms);

    const [roomRangeStats] = await db
      .select({ createdInRange: sql<number>`count(*)::int` })
      .from(rooms)
      .where(roomWhere);

    const [memberStats] = await db
      .select({
        activeMembers: sql<number>`count(*) filter (where ${roomMembers.isActive} = true)::int`,
        totalMembersEver: sql<number>`count(*)::int`,
        uniqueParticipants: sql<number>`count(distinct lower(${roomMembers.displayName}))::int`,
        activeParticipantsInOpenRooms: sql<number>`(
          select count(*)::int from room_members rm
          inner join rooms r on r.id = rm.room_id
          where rm.is_active = true and r.status <> 'closed'
        )`,
      })
      .from(roomMembers);

    const avgMembersPerRoom =
      (roomStats?.totalRoomsEver ?? 0) > 0
        ? Number(((memberStats?.totalMembersEver ?? 0) / roomStats.totalRoomsEver).toFixed(2))
        : 0;
    const maxCapacityUsagePct =
      (roomStats?.totalCapacity ?? 0) > 0
        ? Number((((memberStats?.activeParticipantsInOpenRooms ?? 0) / roomStats.totalCapacity) * 100).toFixed(1))
        : 0;
    const avgRoomsPerParticipant =
      (memberStats?.uniqueParticipants ?? 0) > 0
        ? Number(((memberStats?.totalMembersEver ?? 0) / memberStats.uniqueParticipants).toFixed(2))
        : 0;

    // 3. Feature Usage Stats (persisted tables + event counts)
    const [xiDbStats] = await db
      .select({ totalXis: sql<number>`count(*)::int` })
      .from(playingXis);

    const [predDbStats] = await db
      .select({
        totalRows: sql<number>`count(*)::int`,
        participantsWithPreds: sql<number>`count(distinct ${predictions.memberId})::int`,
        completedMembers: sql<number>`(
          select count(*)::int from (
            select room_id, member_id
            from predictions
            group by room_id, member_id
            having count(distinct category_key) >= 12
          ) c
        )`,
      })
      .from(predictions);

    const [chatDbStats] = await db
      .select({
        persistedMessagesNow: sql<number>`count(*)::int`,
        persistedTextNow: sql<number>`count(*) filter (where ${roomChatMessages.messageType} = 'text')::int`,
        persistedVoiceNow: sql<number>`count(*) filter (where ${roomChatMessages.messageType} = 'audio')::int`,
      })
      .from(roomChatMessages);

    const [meetSessionStats] = await db
      .select({
        totalSessions: sql<number>`count(*)::int`,
        activeSessions: sql<number>`count(*) filter (where ${meetingSessions.endedAt} is null)::int`,
        totalJoins: sql<number>`coalesce(sum(${meetingSessions.totalJoins}), 0)::int`,
        avgDurationSec: sql<number>`coalesce(round(avg(${meetingSessions.durationSec}) filter (where ${meetingSessions.durationSec} is not null)), 0)::int`,
        connectedCount: sql<number>`coalesce(sum(${meetingSessions.connectedCount}), 0)::int`,
        failedCount: sql<number>`coalesce(sum(${meetingSessions.failedCount}), 0)::int`,
        peakParticipants: sql<number>`coalesce(max(${meetingSessions.peakParticipants}), 0)::int`,
      })
      .from(meetingSessions)
      .where(meetWhere);

    const featureEventRows = await db
      .select({
        eventType: analyticsEvents.eventType,
        count: sql<number>`count(*)::int`,
        distinctRooms: sql<number>`count(distinct ${analyticsEvents.roomId})::int`,
      })
      .from(analyticsEvents)
      .where(eventWhere)
      .groupBy(analyticsEvents.eventType);

    const eventCountMap = new Map(featureEventRows.map((r) => [r.eventType, r.count]));
    const eventRoomMap = new Map(featureEventRows.map((r) => [r.eventType, r.distinctRooms]));

    const predictionParticipationRatePct =
      (memberStats?.totalMembersEver ?? 0) > 0
        ? Number((((predDbStats?.participantsWithPreds ?? 0) / memberStats.totalMembersEver) * 100).toFixed(1))
        : 0;

    // 4. Feedback Stats
    const [fbAllStats] = await db
      .select({
        total: sql<number>`count(*)::int`,
        newCount: sql<number>`count(*) filter (where ${feedback.status} = 'new')::int`,
        reviewedCount: sql<number>`count(*) filter (where ${feedback.status} = 'reviewed')::int`,
        resolvedCount: sql<number>`count(*) filter (where ${feedback.status} = 'resolved')::int`,
        avgExperience: sql<number>`coalesce(round(avg(${feedback.experienceRating})::numeric, 2), 0)::float`,
        avgEase: sql<number>`coalesce(round(avg(${feedback.easeOfUseRating})::numeric, 2), 0)::float`,
      })
      .from(feedback);

    const [fbRangeStats] = await db
      .select({ inRange: sql<number>`count(*)::int` })
      .from(feedback)
      .where(fbWhere);

    const wouldUseAgainBreakdown = await db
      .select({
        answer: feedback.wouldUseAgain,
        count: sql<number>`count(*)::int`,
      })
      .from(feedback)
      .where(fbWhere)
      .groupBy(feedback.wouldUseAgain);

    const feedbackCategoryBreakdown = await db
      .select({
        category: feedback.category,
        count: sql<number>`count(*)::int`,
      })
      .from(feedback)
      .where(fbWhere)
      .groupBy(feedback.category);

    // 5. Breakdowns (range-filtered)
    const [utmBreakdown, platformBreakdown, deviceBreakdown, browserBreakdown, geoBreakdown, popularTeams, mostActiveRooms] =
      await Promise.all([
        db
          .select({ source: analyticsEvents.utmSource, count: sql<number>`count(*)::int` })
          .from(analyticsEvents)
          .where(eventWhere)
          .groupBy(analyticsEvents.utmSource)
          .orderBy(desc(sql`count(*)`)),
        db
          .select({ platform: analyticsEvents.platform, count: sql<number>`count(*)::int` })
          .from(analyticsEvents)
          .where(eventWhere)
          .groupBy(analyticsEvents.platform)
          .orderBy(desc(sql`count(*)`)),
        db
          .select({ device: analyticsEvents.deviceType, count: sql<number>`count(*)::int` })
          .from(analyticsEvents)
          .where(eventWhere)
          .groupBy(analyticsEvents.deviceType)
          .orderBy(desc(sql`count(*)`)),
        db
          .select({ browser: analyticsEvents.browser, count: sql<number>`count(*)::int` })
          .from(analyticsEvents)
          .where(eventWhere)
          .groupBy(analyticsEvents.browser)
          .orderBy(desc(sql`count(*)`)),
        db
          .select({ region: analyticsEvents.region, count: sql<number>`count(*)::int` })
          .from(analyticsEvents)
          .where(eventWhere)
          .groupBy(analyticsEvents.region)
          .orderBy(desc(sql`count(*)`))
          .limit(12),
        db
          .select({ teamCode: playingXis.teamCode, xiCount: sql<number>`count(*)::int` })
          .from(playingXis)
          .groupBy(playingXis.teamCode)
          .orderBy(desc(sql`count(*)`))
          .limit(10),
        db
          .select({
            id: rooms.id,
            code: rooms.code,
            name: rooms.name,
            creatorName: rooms.creatorName,
            status: rooms.status,
            activeMemberCount: sql<number>`(select count(*)::int from room_members rm where rm.room_id = rooms.id and rm.is_active = true)`,
            totalMemberCount: sql<number>`(select count(*)::int from room_members rm where rm.room_id = rooms.id)`,
            activityCount: sql<number>`(select count(*)::int from room_activities ra where ra.room_id = rooms.id)`,
            meetingCount: sql<number>`(select count(*)::int from meeting_sessions ms where ms.room_id = rooms.id)`,
            lastActivityAt: rooms.lastActivityAt,
            createdAt: rooms.createdAt,
          })
          .from(rooms)
          .orderBy(desc(rooms.lastActivityAt))
          .limit(10),
      ]);

    const trendStart = from ?? new Date(now.getTime() - 30 * 86_400_000);
    const trendEnd = to ?? now;

    const [dailyVisitorsTrend, roomCreationTrend] = await Promise.all([
      db.execute(sql`
        SELECT
          to_char(date_trunc('day', created_at), 'Mon DD') as day,
          date_trunc('day', created_at) as raw_day,
          count(distinct visitor_id) filter (where visitor_id not in ('anon', 'system', 'admin'))::int as unique_visitors,
          count(*)::int as total_events
        FROM analytics_events
        WHERE created_at >= ${trendStart} AND created_at <= ${trendEnd}
        GROUP BY 1, 2
        ORDER BY 2 ASC
      `),
      db.execute(sql`
        SELECT
          to_char(date_trunc('day', created_at), 'Mon DD') as day,
          date_trunc('day', created_at) as raw_day,
          count(*)::int as rooms_created
        FROM rooms
        WHERE created_at >= ${trendStart} AND created_at <= ${trendEnd}
        GROUP BY 1, 2
        ORDER BY 2 ASC
      `),
    ]);

    const concurrency = getPeakConcurrentUsersFn();

    res.json({
      range: { key: range, label, from: from?.toISOString() ?? null, to: to?.toISOString() ?? null },
      definitions: {
        activeVisitor: 'Unique browser/app visitor cookie (excluding anonymous/system calls) with at least one recorded event.',
        roomParticipant: 'Distinct member display name inside persisted Dugout rooms (members join via room sessions, not accounts).',
        registeredAccount: 'Verified account stored in the users table.',
      },
      users: {
        registeredUsers: regUserStats?.registeredUsers ?? 0,
        newRegistrationsInRange: regUserStats?.newInRange ?? 0,
        uniqueVisitorsInRange: rangeVisitorStats?.uniqueVisitors ?? 0,
        pageViewsInRange: rangeVisitorStats?.pageViews ?? 0,
        totalEventsInRange: rangeVisitorStats?.totalEvents ?? 0,
        dau: allVisitorStats?.dau ?? 0,
        wau: allVisitorStats?.wau ?? 0,
        mau: allVisitorStats?.mau ?? 0,
        returningVisitors: allVisitorStats?.returningVisitors ?? 0,
        uniqueRoomParticipants: memberStats?.uniqueParticipants ?? 0,
        activeRoomMembers: memberStats?.activeMembers ?? 0,
        totalRoomMembersEver: memberStats?.totalMembersEver ?? 0,
        avgRoomsPerParticipant,
        currentConcurrentUsers: concurrency.current,
        peakConcurrentUsers: Math.max(concurrency.peak, concurrency.current),
      },
      rooms: {
        totalRoomsEver: roomStats?.totalRoomsEver ?? 0,
        createdInRange: roomRangeStats?.createdInRange ?? 0,
        createdToday: roomStats?.createdToday ?? 0,
        createdThisWeek: roomStats?.createdThisWeek ?? 0,
        createdThisMonth: roomStats?.createdThisMonth ?? 0,
        activeRooms: roomStats?.activeRooms ?? 0,
        lockedRooms: roomStats?.lockedRooms ?? 0,
        closedRooms: roomStats?.closedRooms ?? 0,
        zeroActivityRooms: roomStats?.zeroActivityRooms ?? 0,
        avgMembersPerRoom,
        maxCapacityUsagePct,
        uniqueRoomParticipants: memberStats?.uniqueParticipants ?? 0,
      },
      features: {
        rooms: {
          createdEvents: eventCountMap.get('room_create') ?? 0,
          joinedEvents: eventCountMap.get('room_join') ?? 0,
          closedEvents: eventCountMap.get('room_close') ?? 0,
        },
        meet: {
          totalSessions: meetSessionStats?.totalSessions ?? 0,
          activeSessions: meetSessionStats?.activeSessions ?? 0,
          totalJoins: meetSessionStats?.totalJoins ?? 0,
          avgDurationSec: meetSessionStats?.avgDurationSec ?? 0,
          connectedCount: meetSessionStats?.connectedCount ?? 0,
          failedCount: (meetSessionStats?.failedCount ?? 0) + (eventCountMap.get('meeting_connection_failed') ?? 0),
          leftCount: eventCountMap.get('meeting_left') ?? 0,
          peakParticipants: meetSessionStats?.peakParticipants ?? 0,
        },
        chat: {
          textMessagesSent: eventCountMap.get('chat_message_sent') ?? 0,
          voiceNotesSent: eventCountMap.get('voice_note_sent') ?? 0,
          activeChatRooms: Math.max(
            eventRoomMap.get('chat_message_sent') ?? 0,
            eventRoomMap.get('voice_note_sent') ?? 0,
          ),
          persistedMessagesNow: chatDbStats?.persistedMessagesNow ?? 0,
          persistedTextNow: chatDbStats?.persistedTextNow ?? 0,
          persistedVoiceNow: chatDbStats?.persistedVoiceNow ?? 0,
        },
        playingXi: {
          opened: eventCountMap.get('xi_builder_open') ?? 0,
          created: eventCountMap.get('xi_created') ?? eventCountMap.get('xi_save') ?? 0,
          updated: eventCountMap.get('xi_updated') ?? 0,
          shared: eventCountMap.get('xi_shared') ?? 0,
          deleted: eventCountMap.get('xi_deleted') ?? 0,
          persistedTotal: xiDbStats?.totalXis ?? 0,
        },
        predictions: {
          opened: eventCountMap.get('predictions_open') ?? 0,
          created: eventCountMap.get('prediction_created') ?? eventCountMap.get('prediction_save') ?? 0,
          updated: eventCountMap.get('prediction_updated') ?? 0,
          completedMembers: predDbStats?.completedMembers ?? 0,
          persistedRows: predDbStats?.totalRows ?? 0,
          participationRatePct: predictionParticipationRatePct,
        },
        explore: {
          teamsViewed: eventCountMap.get('explore_team_view') ?? 0,
          playersViewed: eventCountMap.get('explore_player_view') ?? 0,
          statsViewed: eventCountMap.get('explore_stats_view') ?? 0,
          seasonsViewed: eventCountMap.get('explore_seasons_view') ?? 0,
        },
      },
      feedback: {
        total: fbAllStats?.total ?? 0,
        inRange: fbRangeStats?.inRange ?? 0,
        newCount: fbAllStats?.newCount ?? 0,
        reviewedCount: fbAllStats?.reviewedCount ?? 0,
        resolvedCount: fbAllStats?.resolvedCount ?? 0,
        avgExperienceRating: fbAllStats?.avgExperience ?? 0,
        avgEaseRating: fbAllStats?.avgEase ?? 0,
        wouldUseAgain: wouldUseAgainBreakdown,
        categoryBreakdown: feedbackCategoryBreakdown,
      },
      integrity: {
        unmatchedEventRooms: allVisitorStats?.unmatchedEventRooms ?? 0,
      },
      charts: {
        utmBreakdown,
        platformBreakdown,
        deviceBreakdown,
        browserBreakdown,
        geoBreakdown,
        featureUsage: featureEventRows.map((r) => ({ feature: r.eventType, count: r.count })),
        popularTeams,
        mostActiveRooms,
        dailyVisitorsTrend: dailyVisitorsTrend.rows,
        roomCreationTrend: roomCreationTrend.rows,
      },
    });
  } catch (error) {
    console.error('Admin overview error:', error);
    res.status(500).json({ error: 'Failed to load admin analytics.' });
  }
});

// GET /api/admin/users - Registered accounts & distinct Dugout participant summary
router.get('/users', async (req, res) => {
  try {
    const { page, limit, offset } = parsePagination(req.query, 25);
    const q = String(req.query.q ?? '').trim();

    const userConds = [];
    if (q) {
      userConds.push(or(ilike(users.email, `%${q}%`), ilike(users.displayName, `%${q}%`)));
    }
    const whereClause = userConds.length > 0 ? and(...userConds) : undefined;

    const [{ total }] = await db
      .select({ total: sql<number>`count(*)::int` })
      .from(users)
      .where(whereClause);

    const accounts = await db
      .select({
        id: users.id,
        email: users.email,
        displayName: users.displayName,
        status: users.status,
        lastActiveAt: users.lastActiveAt,
        createdAt: users.createdAt,
      })
      .from(users)
      .where(whereClause)
      .orderBy(desc(users.lastActiveAt))
      .limit(limit)
      .offset(offset);

    const participants = await db.execute(sql`
      SELECT
        rm.display_name,
        count(distinct rm.room_id)::int as rooms_joined,
        bool_or(rm.is_active) as has_active_seat,
        max(rm.last_seen_at) as last_seen_at,
        min(rm.joined_at) as first_joined_at
      FROM room_members rm
      GROUP BY rm.display_name
      ORDER BY max(rm.last_seen_at) DESC
      LIMIT 50
    `);

    res.json({
      users: accounts,
      participants: participants.rows,
      pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
    });
  } catch (error) {
    console.error('Admin users error:', error);
    res.status(500).json({ error: 'Failed to load users.' });
  }
});

// GET /api/admin/rooms - Paginated, searchable, date & status filtered rooms
router.get('/rooms', async (req, res) => {
  try {
    const q = String(req.query.q ?? '').trim();
    const status = String(req.query.status ?? 'all').trim();
    const { from, to } = parseDateRange({ range: req.query.range ?? 'all', from: req.query.from, to: req.query.to });
    const { page, limit, offset } = parsePagination(req.query, 25);

    const conditions = [];
    if (q) {
      conditions.push(
        or(ilike(rooms.code, `%${q}%`), ilike(rooms.name, `%${q}%`), ilike(rooms.creatorName, `%${q}%`)),
      );
    }
    if (status !== 'all' && ['active', 'locked', 'closed'].includes(status)) {
      conditions.push(eq(rooms.status, status));
    }
    if (from) conditions.push(gte(rooms.createdAt, from));
    if (to) conditions.push(lte(rooms.createdAt, to));
    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

    const [{ total }] = await db
      .select({ total: sql<number>`count(*)::int` })
      .from(rooms)
      .where(whereClause);

    const rows = await db
      .select({
        id: rooms.id,
        code: rooms.code,
        name: rooms.name,
        description: rooms.description,
        creatorName: rooms.creatorName,
        status: rooms.status,
        maxMembers: rooms.maxMembers,
        closedAt: rooms.closedAt,
        closedBy: rooms.closedBy,
        lastActivityAt: rooms.lastActivityAt,
        createdAt: rooms.createdAt,
        currentActiveMembers: sql<number>`(select count(*)::int from room_members rm where rm.room_id = rooms.id and rm.is_active = true)`,
        totalMembersEver: sql<number>`(select count(*)::int from room_members rm where rm.room_id = rooms.id)`,
        xiCount: sql<number>`(select count(*)::int from playing_xis px where px.room_id = rooms.id)`,
        predictionCount: sql<number>`(select count(*)::int from predictions p where p.room_id = rooms.id)`,
        meetingCount: sql<number>`(select count(*)::int from meeting_sessions ms where ms.room_id = rooms.id)`,
        activityCount: sql<number>`(select count(*)::int from room_activities ra where ra.room_id = rooms.id)`,
      })
      .from(rooms)
      .where(whereClause)
      .orderBy(desc(rooms.createdAt))
      .limit(limit)
      .offset(offset);

    res.json({
      rooms: rows,
      pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
    });
  } catch (error) {
    console.error('Admin list rooms error:', error);
    res.status(500).json({ error: 'Failed to fetch rooms.' });
  }
});

// GET /api/admin/rooms/:code - Full room inspection with member history, meeting sessions & count-only chat stats
router.get('/rooms/:code', async (req, res) => {
  try {
    const code = req.params.code.toUpperCase().trim();
    const [room] = await db.select().from(rooms).where(eq(rooms.code, code)).limit(1);
    if (!room) {
      res.status(404).json({ error: 'Room not found.' });
      return;
    }

    const [members, sessions, activities, chatCounts] = await Promise.all([
      db
        .select({
          id: roomMembers.id,
          displayName: roomMembers.displayName,
          initials: roomMembers.initials,
          role: roomMembers.role,
          status: roomMembers.status,
          isActive: roomMembers.isActive,
          isOnline: roomMembers.isOnline,
          joinedAt: roomMembers.joinedAt,
          leftAt: roomMembers.leftAt,
          lastSeenAt: roomMembers.lastSeenAt,
        })
        .from(roomMembers)
        .where(eq(roomMembers.roomId, room.id))
        .orderBy(desc(roomMembers.joinedAt)),
      db
        .select()
        .from(meetingSessions)
        .where(eq(meetingSessions.roomId, room.id))
        .orderBy(desc(meetingSessions.startedAt))
        .limit(20),
      db
        .select()
        .from(roomActivities)
        .where(eq(roomActivities.roomId, room.id))
        .orderBy(desc(roomActivities.createdAt))
        .limit(40),
      db
        .select({
          textEvents: sql<number>`count(*) filter (where ${analyticsEvents.eventType} = 'chat_message_sent')::int`,
          voiceEvents: sql<number>`count(*) filter (where ${analyticsEvents.eventType} = 'voice_note_sent')::int`,
        })
        .from(analyticsEvents)
        .where(eq(analyticsEvents.roomId, room.id)),
    ]);

    res.json({
      room,
      members,
      meetingSessions: sessions,
      activities,
      chatStats: {
        textMessagesSent: chatCounts[0]?.textEvents ?? 0,
        voiceNotesSent: chatCounts[0]?.voiceEvents ?? 0,
      },
    });
  } catch (error) {
    console.error('Admin room detail error:', error);
    res.status(500).json({ error: 'Failed to inspect room.' });
  }
});

// PATCH /api/admin/rooms/:code/close - Permanently close room administratively & purge chat/audio
router.patch('/rooms/:code/close', async (req: AuthRequest, res) => {
  try {
    const code = req.params.code.toUpperCase().trim();
    const adminLabel = req.user?.email ? `Admin (${req.user.email})` : 'Platform Admin';
    const result = await permanentlyCloseRoom({
      roomCode: code,
      closedByLabel: adminLabel,
      actorName: 'Platform Admin',
      actionType: 'admin_closed',
      summary: `Room permanently closed by administrator (${req.user?.email ?? 'admin'})`,
    });

    if (result.notFound) {
      res.status(404).json({ error: 'Room not found.' });
      return;
    }

    adminCloseRoomSocketsFn(result.room.code);
    res.json({ room: result.room, permanentlyClosed: true });
  } catch (error) {
    console.error('Admin close room error:', error);
    res.status(500).json({ error: 'Failed to close room.' });
  }
});

// DELETE /api/admin/rooms/:code/members/:memberId - Admin removes member
router.delete('/rooms/:code/members/:memberId', async (req, res) => {
  try {
    const code = req.params.code.toUpperCase().trim();
    const memberId = Number(req.params.memberId);

    const [room] = await db.select().from(rooms).where(eq(rooms.code, code)).limit(1);
    if (!room) {
      res.status(404).json({ error: 'Room not found.' });
      return;
    }

    const now = new Date();
    const [removed] = await db
      .update(roomMembers)
      .set({ isActive: false, isOnline: false, status: 'removed', leftAt: now })
      .where(and(eq(roomMembers.id, memberId), eq(roomMembers.roomId, room.id)))
      .returning();

    if (!removed) {
      res.status(404).json({ error: 'Member not found.' });
      return;
    }

    await db.update(rooms).set({ lastActivityAt: now, updatedAt: now }).where(eq(rooms.id, room.id));
    await db.insert(roomActivities).values({
      roomId: room.id,
      actorName: 'Platform Admin',
      actionType: 'admin_member_removed',
      summary: `${removed.displayName} was removed by administrator`,
    });
    await recordAnalyticsEventSafe({
      req,
      roomId: room.id,
      roomCode: room.code,
      eventType: 'member_removed',
      path: `/admin/rooms/${room.code}`,
      metadata: { by: 'admin', targetMemberId: removed.id },
    });

    res.json({ ok: true });
  } catch (error) {
    console.error('Admin remove member error:', error);
    res.status(500).json({ error: 'Failed to remove member.' });
  }
});

// GET /api/admin/engagement - Deep feature usage & meeting sessions
router.get('/engagement', async (req, res) => {
  try {
    const { range, from, to, label } = parseDateRange(req.query);
    const meetConds = [];
    if (from) meetConds.push(gte(meetingSessions.startedAt, from));
    if (to) meetConds.push(lte(meetingSessions.startedAt, to));

    const recentSessions = await db
      .select({
        id: meetingSessions.id,
        roomCode: rooms.code,
        roomName: rooms.name,
        startedAt: meetingSessions.startedAt,
        endedAt: meetingSessions.endedAt,
        endedBy: meetingSessions.endedBy,
        durationSec: meetingSessions.durationSec,
        peakParticipants: meetingSessions.peakParticipants,
        totalJoins: meetingSessions.totalJoins,
        connectedCount: meetingSessions.connectedCount,
        failedCount: meetingSessions.failedCount,
      })
      .from(meetingSessions)
      .innerJoin(rooms, eq(meetingSessions.roomId, rooms.id))
      .where(meetConds.length > 0 ? and(...meetConds) : undefined)
      .orderBy(desc(meetingSessions.startedAt))
      .limit(50);

    const eventConds = [];
    if (from) eventConds.push(gte(analyticsEvents.createdAt, from));
    if (to) eventConds.push(lte(analyticsEvents.createdAt, to));
    const eventBreakdown = await db
      .select({
        eventType: analyticsEvents.eventType,
        count: sql<number>`count(*)::int`,
        uniqueVisitors: sql<number>`count(distinct ${analyticsEvents.visitorId}) filter (where ${analyticsEvents.visitorId} not in ('anon', 'system', 'admin'))::int`,
        errorCount: sql<number>`count(*) filter (where ${analyticsEvents.status} = 'error')::int`,
      })
      .from(analyticsEvents)
      .where(eventConds.length > 0 ? and(...eventConds) : undefined)
      .groupBy(analyticsEvents.eventType)
      .orderBy(desc(sql`count(*)`));

    res.json({
      range: { key: range, label },
      recentSessions,
      eventBreakdown,
    });
  } catch (error) {
    console.error('Admin engagement error:', error);
    res.status(500).json({ error: 'Failed to load engagement analytics.' });
  }
});

// GET /api/admin/events - Paginated raw audit/analytics event log
router.get('/events', async (req, res) => {
  try {
    const { page, limit, offset } = parsePagination(req.query, 40, 100);
    const { from, to } = parseDateRange({ range: req.query.range ?? '30d', from: req.query.from, to: req.query.to });
    const eventType = String(req.query.eventType ?? 'all').trim();
    const roomCode = String(req.query.roomCode ?? '').toUpperCase().trim();
    const platform = String(req.query.platform ?? 'all').toLowerCase().trim();
    const status = String(req.query.status ?? 'all').toLowerCase().trim();

    const conds = [];
    if (from) conds.push(gte(analyticsEvents.createdAt, from));
    if (to) conds.push(lte(analyticsEvents.createdAt, to));
    if (eventType && eventType !== 'all') conds.push(eq(analyticsEvents.eventType, eventType));
    if (roomCode) conds.push(eq(analyticsEvents.roomCode, roomCode));
    if (['web', 'android', 'ios'].includes(platform)) conds.push(eq(analyticsEvents.platform, platform));
    if (['ok', 'error'].includes(status)) conds.push(eq(analyticsEvents.status, status));
    const whereClause = conds.length > 0 ? and(...conds) : undefined;

    const [{ total }] = await db
      .select({ total: sql<number>`count(*)::int` })
      .from(analyticsEvents)
      .where(whereClause);

    const rows = await db
      .select({
        id: analyticsEvents.id,
        visitorId: analyticsEvents.visitorId,
        roomId: analyticsEvents.roomId,
        roomCode: analyticsEvents.roomCode,
        eventType: analyticsEvents.eventType,
        path: analyticsEvents.path,
        platform: analyticsEvents.platform,
        status: analyticsEvents.status,
        deviceType: analyticsEvents.deviceType,
        browser: analyticsEvents.browser,
        region: analyticsEvents.region,
        utmSource: analyticsEvents.utmSource,
        teamCode: analyticsEvents.teamCode,
        metadata: analyticsEvents.metadata,
        createdAt: analyticsEvents.createdAt,
      })
      .from(analyticsEvents)
      .where(whereClause)
      .orderBy(desc(analyticsEvents.createdAt))
      .limit(limit)
      .offset(offset);

    const eventTypes = await db
      .select({ eventType: analyticsEvents.eventType })
      .from(analyticsEvents)
      .groupBy(analyticsEvents.eventType)
      .orderBy(analyticsEvents.eventType);

    res.json({
      events: rows.map((r) => ({
        ...r,
        isOrphanRoom: Boolean(r.roomCode && !r.roomId),
      })),
      eventTypes: eventTypes.map((e) => e.eventType),
      pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
    });
  } catch (error) {
    console.error('Admin events error:', error);
    res.status(500).json({ error: 'Failed to load events.' });
  }
});

// GET /api/admin/feedback - View, filter, and paginate submitted feedback
router.get('/feedback', async (req, res) => {
  try {
    const { page, limit, offset } = parsePagination(req.query, 25);
    const statusFilter = String(req.query.status ?? 'all').trim();
    const categoryFilter = String(req.query.category ?? 'all').trim();
    const ratingFilter = Number.parseInt(String(req.query.rating ?? '0'), 10) || 0;
    const { from, to } = parseDateRange({ range: req.query.range ?? 'all', from: req.query.from, to: req.query.to });

    const conds = [];
    if (statusFilter !== 'all' && ['new', 'reviewed', 'resolved'].includes(statusFilter)) {
      conds.push(eq(feedback.status, statusFilter));
    }
    if (categoryFilter !== 'all' && ['general', 'meet', 'chat', 'playing_xi', 'predictions', 'explore', 'bug'].includes(categoryFilter)) {
      conds.push(eq(feedback.category, categoryFilter));
    }
    if (ratingFilter >= 1 && ratingFilter <= 5) {
      conds.push(eq(feedback.experienceRating, ratingFilter));
    }
    if (from) conds.push(gte(feedback.createdAt, from));
    if (to) conds.push(lte(feedback.createdAt, to));
    const whereClause = conds.length > 0 ? and(...conds) : undefined;

    const [{ total }] = await db
      .select({ total: sql<number>`count(*)::int` })
      .from(feedback)
      .where(whereClause);

    const rows = await db
      .select()
      .from(feedback)
      .where(whereClause)
      .orderBy(desc(feedback.createdAt))
      .limit(limit)
      .offset(offset);

    const [summary] = await db
      .select({
        total: sql<number>`count(*)::int`,
        newCount: sql<number>`count(*) filter (where ${feedback.status} = 'new')::int`,
        reviewedCount: sql<number>`count(*) filter (where ${feedback.status} = 'reviewed')::int`,
        resolvedCount: sql<number>`count(*) filter (where ${feedback.status} = 'resolved')::int`,
        avgExperience: sql<number>`coalesce(round(avg(${feedback.experienceRating})::numeric, 2), 0)::float`,
        avgEase: sql<number>`coalesce(round(avg(${feedback.easeOfUseRating})::numeric, 2), 0)::float`,
      })
      .from(feedback);

    res.json({
      feedback: rows,
      summary,
      pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
    });
  } catch (error) {
    console.error('Admin feedback list error:', error);
    res.status(500).json({ error: 'Failed to load feedback submissions.' });
  }
});

// PATCH /api/admin/feedback/:id - Update feedback status and optional admin response
router.patch('/feedback/:id', async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid feedback ID.' });
      return;
    }
    const rawStatus = String(req.body?.status ?? '').trim();
    const updates: Partial<typeof feedback.$inferInsert> = {};
    if (['new', 'reviewed', 'resolved'].includes(rawStatus)) {
      updates.status = rawStatus;
      if (rawStatus !== 'new') {
        updates.reviewedBy = req.user?.email ?? 'admin';
        updates.reviewedAt = new Date();
      }
    }
    if (typeof req.body?.adminResponse === 'string') {
      updates.adminResponse = req.body.adminResponse.trim().slice(0, 1000) || null;
      updates.reviewedBy = req.user?.email ?? 'admin';
      updates.reviewedAt = new Date();
    }
    if (Object.keys(updates).length === 0) {
      res.status(400).json({ error: 'No valid feedback update fields provided.' });
      return;
    }

    const [updated] = await db
      .update(feedback)
      .set(updates)
      .where(eq(feedback.id, id))
      .returning();

    if (!updated) {
      res.status(404).json({ error: 'Feedback entry not found.' });
      return;
    }

    res.json({ feedback: updated });
  } catch (error) {
    console.error('Update feedback error:', error);
    res.status(500).json({ error: 'Failed to update feedback status.' });
  }
});

// GET /api/admin/ipl/corrections - Review pending & historical IPL data updates
router.get('/ipl/corrections', async (_req, res) => {
  try {
    const corrections = await db
      .select()
      .from(dataCorrections)
      .orderBy(desc(dataCorrections.createdAt))
      .limit(100);
    const sources = await db.select().from(dataSources);
    res.json({ corrections, sources });
  } catch (error) {
    console.error('Admin IPL corrections error:', error);
    res.status(500).json({ error: 'Failed to load IPL data management logs.' });
  }
});

// POST /api/admin/ipl/corrections - Stage a verified IPL data correction or squad update
router.post('/ipl/corrections', async (req: AuthRequest, res) => {
  try {
    const entityType = String(req.body?.entityType ?? '').trim();
    const entityKey = String(req.body?.entityKey ?? '').trim();
    const fieldName = String(req.body?.fieldName ?? '').trim();
    const oldValue = req.body?.oldValue ? String(req.body.oldValue).trim() : null;
    const newValue = String(req.body?.newValue ?? '').trim();
    const sourceUrl = String(req.body?.sourceUrl ?? '').trim();

    if (!['team', 'player', 'squad'].includes(entityType)) {
      res.status(400).json({ error: 'Invalid entity type.' });
      return;
    }
    if (!entityKey || !fieldName || !newValue || !sourceUrl.startsWith('https://')) {
      res.status(400).json({ error: 'Entity, field, new value, and HTTPS source URL are required.' });
      return;
    }

    const [created] = await db
      .insert(dataCorrections)
      .values({
        entityType,
        entityKey,
        fieldName,
        oldValue,
        newValue,
        sourceUrl,
        status: 'pending',
        submittedBy: req.user?.email ?? 'admin',
      })
      .returning();

    res.status(201).json({ correction: created });
  } catch (error) {
    console.error('Create correction error:', error);
    res.status(500).json({ error: 'Failed to stage IPL data update.' });
  }
});

// PATCH /api/admin/ipl/corrections/:id/review - Approve (publish) or reject pending update
router.patch('/ipl/corrections/:id/review', async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    const decision = String(req.body?.decision ?? '').trim();
    if (!['approved', 'rejected'].includes(decision)) {
      res.status(400).json({ error: 'Decision must be approved or rejected.' });
      return;
    }

    const [item] = await db
      .select()
      .from(dataCorrections)
      .where(eq(dataCorrections.id, id))
      .limit(1);

    if (!item || item.status !== 'pending') {
      res.status(404).json({ error: 'Pending correction not found.' });
      return;
    }

    const today = new Date().toISOString().slice(0, 10);

    if (decision === 'approved') {
      if (item.entityType === 'team') {
        const code = item.entityKey.toUpperCase();
        if (item.fieldName === 'captain') {
          await db
            .update(teams)
            .set({ captain: item.newValue, sourceUrl: item.sourceUrl, verifiedAt: today })
            .where(eq(teams.code, code));
        } else if (item.fieldName === 'viceCaptain') {
          await db
            .update(teams)
            .set({ viceCaptain: item.newValue, sourceUrl: item.sourceUrl, verifiedAt: today })
            .where(eq(teams.code, code));
        } else if (item.fieldName === 'headCoach') {
          await db
            .update(teams)
            .set({ headCoach: item.newValue, sourceUrl: item.sourceUrl, verifiedAt: today })
            .where(eq(teams.code, code));
        }
      } else if (item.entityType === 'squad') {
        const [playerRow] = await db
          .select()
          .from(players)
          .where(eq(players.slug, item.entityKey))
          .limit(1);
        if (playerRow && item.fieldName === 'auctionPrice') {
          await db
            .update(teamSquads)
            .set({ auctionPrice: item.newValue, sourceUrl: item.sourceUrl, verifiedAt: today })
            .where(and(eq(teamSquads.playerId, playerRow.id), eq(teamSquads.season, 2027)));
        }
      } else if (item.entityType === 'player') {
        if (item.fieldName === 'bio') {
          await db
            .update(players)
            .set({ bio: item.newValue, sourceUrl: item.sourceUrl, verifiedAt: today })
            .where(eq(players.slug, item.entityKey));
        } else if (item.fieldName === 'role' && ['Batter', 'Bowler', 'All-Rounder', 'Wicketkeeper'].includes(item.newValue)) {
          await db
            .update(players)
            .set({ role: item.newValue, sourceUrl: item.sourceUrl, verifiedAt: today })
            .where(eq(players.slug, item.entityKey));
        }
      }
    }

    const [updated] = await db
      .update(dataCorrections)
      .set({
        status: decision,
        reviewedBy: req.user?.email ?? 'admin',
        reviewedAt: new Date(),
      })
      .where(eq(dataCorrections.id, item.id))
      .returning();

    res.json({ correction: updated });
  } catch (error) {
    console.error('Review correction error:', error);
    res.status(500).json({ error: 'Failed to process data update.' });
  }
});

export default router;
