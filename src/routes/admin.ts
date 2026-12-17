import { Router } from 'express';
import { and, desc, eq, ilike, or, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  analyticsEvents,
  dataCorrections,
  dataSources,
  feedback,
  players,
  playingXis,
  predictions,
  roomActivities,
  roomMembers,
  rooms,
  teamSquads,
  teams,
} from '../db/schema.ts';
import { ensureIplSeeded } from '../db/seed-ipl.ts';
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

// GET /api/admin/overview - Complete private analytics & platform telemetry
router.get('/overview', async (_req, res) => {
  try {
    const now = new Date();
    const oneDayAgo = new Date(now.getTime() - 24 * 60 * 60 * 1000);
    const sevenDaysAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
    const thirtyDaysAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);

    const [visitorStats] = await db
      .select({
        totalEvents: sql<number>`count(*)::int`,
        totalPageViews: sql<number>`count(*) filter (where ${analyticsEvents.eventType} = 'page_view')::int`,
        uniqueVisitors: sql<number>`count(distinct ${analyticsEvents.visitorId})::int`,
        dailyVisitors: sql<number>`count(distinct ${analyticsEvents.visitorId}) filter (where ${analyticsEvents.createdAt} >= ${oneDayAgo})::int`,
        weeklyVisitors: sql<number>`count(distinct ${analyticsEvents.visitorId}) filter (where ${analyticsEvents.createdAt} >= ${sevenDaysAgo})::int`,
        monthlyVisitors: sql<number>`count(distinct ${analyticsEvents.visitorId}) filter (where ${analyticsEvents.createdAt} >= ${thirtyDaysAgo})::int`,
      })
      .from(analyticsEvents);

    const [roomStats] = await db
      .select({
        totalRooms: sql<number>`count(*)::int`,
        activeRooms: sql<number>`count(*) filter (where ${rooms.status} = 'active')::int`,
        lockedRooms: sql<number>`count(*) filter (where ${rooms.status} = 'locked')::int`,
        closedRooms: sql<number>`count(*) filter (where ${rooms.status} = 'closed')::int`,
      })
      .from(rooms);

    const [memberStats] = await db
      .select({
        totalMembers: sql<number>`count(*) filter (where ${roomMembers.isActive} = true)::int`,
      })
      .from(roomMembers);

    const [xiStats] = await db
      .select({ totalXis: sql<number>`count(*)::int` })
      .from(playingXis);

    const [predStats] = await db
      .select({ totalPredictions: sql<number>`count(*)::int` })
      .from(predictions);

    const utmBreakdown = await db
      .select({
        source: analyticsEvents.utmSource,
        count: sql<number>`count(*)::int`,
      })
      .from(analyticsEvents)
      .groupBy(analyticsEvents.utmSource);

    const deviceBreakdown = await db
      .select({
        device: analyticsEvents.deviceType,
        count: sql<number>`count(*)::int`,
      })
      .from(analyticsEvents)
      .groupBy(analyticsEvents.deviceType);

    const browserBreakdown = await db
      .select({
        browser: analyticsEvents.browser,
        count: sql<number>`count(*)::int`,
      })
      .from(analyticsEvents)
      .groupBy(analyticsEvents.browser);

    const geoBreakdown = await db
      .select({
        region: analyticsEvents.region,
        count: sql<number>`count(*)::int`,
      })
      .from(analyticsEvents)
      .groupBy(analyticsEvents.region);

    const featureUsage = await db
      .select({
        feature: analyticsEvents.eventType,
        count: sql<number>`count(*)::int`,
      })
      .from(analyticsEvents)
      .groupBy(analyticsEvents.eventType);

    const popularTeams = await db
      .select({
        teamCode: playingXis.teamCode,
        xiCount: sql<number>`count(*)::int`,
      })
      .from(playingXis)
      .groupBy(playingXis.teamCode)
      .orderBy(desc(sql`count(*)`))
      .limit(10);

    const mostActiveRooms = await db
      .select({
        id: rooms.id,
        code: rooms.code,
        name: rooms.name,
        status: rooms.status,
        memberCount: sql<number>`(select count(*)::int from room_members rm where rm.room_id = rooms.id and rm.is_active = true)`,
        activityCount: sql<number>`(select count(*)::int from room_activities ra where ra.room_id = rooms.id)`,
        createdAt: rooms.createdAt,
      })
      .from(rooms)
      .orderBy(desc(sql`(select count(*) from room_activities ra where ra.room_id = rooms.id)`))
      .limit(8);

    const dailyVisitorsTrend = await db.execute(sql`
      SELECT
        to_char(date_trunc('day', created_at), 'Mon DD') as day,
        date_trunc('day', created_at) as raw_day,
        count(distinct visitor_id)::int as unique_visitors,
        count(*)::int as total_events
      FROM analytics_events
      WHERE created_at >= now() - interval '14 days'
      GROUP BY 1, 2
      ORDER BY 2 ASC
    `);

    const roomCreationTrend = await db.execute(sql`
      SELECT
        to_char(date_trunc('day', created_at), 'Mon DD') as day,
        date_trunc('day', created_at) as raw_day,
        count(*)::int as rooms_created
      FROM rooms
      WHERE created_at >= now() - interval '14 days'
      GROUP BY 1, 2
      ORDER BY 2 ASC
    `);

    const concurrency = getPeakConcurrentUsersFn();

    res.json({
      metrics: {
        totalVisitors: visitorStats?.totalPageViews ?? 0,
        uniqueVisitors: visitorStats?.uniqueVisitors ?? 0,
        dailyVisitors: visitorStats?.dailyVisitors ?? 0,
        weeklyVisitors: visitorStats?.weeklyVisitors ?? 0,
        monthlyVisitors: visitorStats?.monthlyVisitors ?? 0,
        totalRooms: roomStats?.totalRooms ?? 0,
        activeRooms: roomStats?.activeRooms ?? 0,
        expiredRooms: (roomStats?.closedRooms ?? 0) + (roomStats?.lockedRooms ?? 0),
        totalMembers: memberStats?.totalMembers ?? 0,
        peakConcurrentUsers: Math.max(concurrency.peak, concurrency.current),
        currentConcurrentUsers: concurrency.current,
        playingXisCreated: xiStats?.totalXis ?? 0,
        predictionsSubmitted: predStats?.totalPredictions ?? 0,
      },
      charts: {
        utmBreakdown,
        deviceBreakdown,
        browserBreakdown,
        geoBreakdown,
        featureUsage,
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

// GET /api/admin/rooms - List, search, and filter all rooms
router.get('/rooms', async (req, res) => {
  try {
    const q = String(req.query.q ?? '').trim();
    const status = String(req.query.status ?? 'all').trim();

    const conditions = [];
    if (q) {
      conditions.push(or(ilike(rooms.code, `%${q}%`), ilike(rooms.name, `%${q}%`)));
    }
    if (status !== 'all' && ['active', 'locked', 'closed'].includes(status)) {
      conditions.push(eq(rooms.status, status));
    }

    const rows = await db
      .select({
        id: rooms.id,
        code: rooms.code,
        name: rooms.name,
        description: rooms.description,
        status: rooms.status,
        maxMembers: rooms.maxMembers,
        closedAt: rooms.closedAt,
        closedBy: rooms.closedBy,
        createdAt: rooms.createdAt,
        memberCount: sql<number>`(select count(*)::int from room_members rm where rm.room_id = rooms.id and rm.is_active = true)`,
        xiCount: sql<number>`(select count(*)::int from playing_xis px where px.room_id = rooms.id)`,
        predictionCount: sql<number>`(select count(*)::int from predictions p where p.room_id = rooms.id)`,
      })
      .from(rooms)
      .where(conditions.length > 0 ? and(...conditions) : undefined)
      .orderBy(desc(rooms.createdAt))
      .limit(100);

    res.json({ rooms: rows });
  } catch (error) {
    console.error('Admin list rooms error:', error);
    res.status(500).json({ error: 'Failed to fetch rooms.' });
  }
});

// GET /api/admin/rooms/:code - Detailed room inspection
router.get('/rooms/:code', async (req, res) => {
  try {
    const code = req.params.code.toUpperCase().trim();
    const [room] = await db.select().from(rooms).where(eq(rooms.code, code)).limit(1);
    if (!room) {
      res.status(404).json({ error: 'Room not found.' });
      return;
    }

    const members = await db
      .select({
        id: roomMembers.id,
        displayName: roomMembers.displayName,
        initials: roomMembers.initials,
        role: roomMembers.role,
        isActive: roomMembers.isActive,
        isOnline: roomMembers.isOnline,
        joinedAt: roomMembers.joinedAt,
      })
      .from(roomMembers)
      .where(and(eq(roomMembers.roomId, room.id), eq(roomMembers.isActive, true)));

    const activities = await db
      .select()
      .from(roomActivities)
      .where(eq(roomActivities.roomId, room.id))
      .orderBy(desc(roomActivities.createdAt))
      .limit(25);

    res.json({ room, members, activities });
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

    const [removed] = await db
      .update(roomMembers)
      .set({ isActive: false, isOnline: false })
      .where(and(eq(roomMembers.id, memberId), eq(roomMembers.roomId, room.id)))
      .returning();

    if (!removed) {
      res.status(404).json({ error: 'Member not found.' });
      return;
    }

    await db.insert(roomActivities).values({
      roomId: room.id,
      actorName: 'Platform Admin',
      actionType: 'admin_member_removed',
      summary: `${removed.displayName} was removed by administrator`,
    });

    res.json({ ok: true });
  } catch (error) {
    console.error('Admin remove member error:', error);
    res.status(500).json({ error: 'Failed to remove member.' });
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

// GET /api/admin/feedback - View and filter submitted feedback
router.get('/feedback', async (req, res) => {
  try {
    const statusFilter = String(req.query.status ?? 'all').trim();
    const rows = await db
      .select()
      .from(feedback)
      .where(
        statusFilter !== 'all' && ['new', 'reviewed'].includes(statusFilter)
          ? eq(feedback.status, statusFilter)
          : undefined,
      )
      .orderBy(desc(feedback.createdAt))
      .limit(100);

    res.json({ feedback: rows });
  } catch (error) {
    console.error('Admin feedback list error:', error);
    res.status(500).json({ error: 'Failed to load feedback submissions.' });
  }
});

// PATCH /api/admin/feedback/:id - Mark feedback reviewed
router.patch('/feedback/:id', async (req, res) => {
  try {
    const id = Number(req.params.id);
    const nextStatus = req.body?.status === 'new' ? 'new' : 'reviewed';
    const [updated] = await db
      .update(feedback)
      .set({ status: nextStatus })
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

export default router;
