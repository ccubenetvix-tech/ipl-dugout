import crypto from 'crypto';
import fs from 'fs/promises';
import express, { Router } from 'express';
import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  dugoutMeetingParticipants,
  dugoutMeetings,
  players,
  playingXis,
  predictions,
  roomActivities,
  roomChatMessages,
  roomMembers,
  rooms,
  teamSquads,
} from '../db/schema.ts';
import { ensureIplSeeded } from '../db/seed-ipl.ts';
import { recordAnalyticsEvent, recordAnalyticsEventSafe } from '../lib/analytics-tracker.ts';
import {
  permanentlyCloseRoom,
  resolveRoomAudioDir,
  resolveRoomAudioFile,
} from '../lib/room-cleanup.ts';
import {
  generateSessionToken,
  getCookieOptions,
  hashSessionToken,
  parseCookie,
  requireRoomMember,
  ROOM_COOKIE_NAME,
  type RoomMemberRequest,
  verifyCsrfOrigin,
} from '../middleware/auth.ts';
import { checkRateLimit } from './analytics.ts';
import meetingsRouter, { registerMeetingBroadcastHook } from './meetings.ts';

// Broadcast callback wired by server.ts WebSocket server
type RoomBroadcastFn = (roomCode: string, event: string, payload: unknown) => void;
type OnlineSetFn = (roomCode: string) => Set<number>;
type DisconnectMemberFn = (roomCode: string, memberId: number) => void;
type CloseRoomSocketsFn = (roomCode: string) => void;

let broadcastToRoom: RoomBroadcastFn = () => {};
let getOnlineMemberIds: OnlineSetFn = () => new Set<number>();
let disconnectMemberSocket: DisconnectMemberFn = () => {};
let closeRoomSockets: CloseRoomSocketsFn = () => {};

export function registerRoomRealtimeHooks(hooks: {
  broadcast: RoomBroadcastFn;
  getOnlineIds: OnlineSetFn;
  disconnectMember: DisconnectMemberFn;
  closeRoomSockets: CloseRoomSocketsFn;
}) {
  broadcastToRoom = hooks.broadcast;
  registerMeetingBroadcastHook(hooks.broadcast);
  getOnlineMemberIds = hooks.getOnlineIds;
  disconnectMemberSocket = hooks.disconnectMember;
  closeRoomSockets = hooks.closeRoomSockets;
}

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // Excludes O, 0, I, 1

function generateRoomCode(): string {
  let suffix = '';
  const bytes = crypto.randomBytes(5);
  for (let i = 0; i < 5; i++) {
    suffix += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
  }
  return `IPL${suffix}`;
}

function normalizeRoomCode(raw: string): string {
  const cleaned = raw.replace(/[\u200B-\u200D\uFEFF]/g, '').trim();
  if (!cleaned) return '';

  const urlPathMatch = cleaned.match(/\/(?:join|invite|rooms?)\/([A-Za-z0-9-]{6,12})/i);
  if (urlPathMatch) {
    return urlPathMatch[1].replace(/[^A-Za-z0-9]/g, '').toUpperCase();
  }
  const queryMatch = cleaned.match(/[?&](?:join|room|roomId|code)=([A-Za-z0-9-]{6,12})/i);
  if (queryMatch) {
    return queryMatch[1].replace(/[^A-Za-z0-9]/g, '').toUpperCase();
  }
  const iplMatch = cleaned.match(/\b(IPL[A-Z0-9]{4,7})\b/i);
  if (iplMatch) {
    return iplMatch[1].toUpperCase();
  }
  return cleaned.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'PL';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export const PREDICTION_CATEGORIES = [
  'orange_cap',
  'purple_cap',
  'most_sixes',
  'most_fours',
  'most_centuries',
  'tournament_winner',
  'runner_up',
  'mvp',
  'emerging_player',
  'best_bowling',
  'highest_team_score',
  'lowest_team_score',
] as const;

// Default IPL 2027 prediction lock timestamp (March 21, 2027 19:30 IST = 14:00 UTC)
const DEFAULT_PREDICTION_LOCK = new Date('2027-03-21T14:00:00.000Z');

const router = Router();

// Ensure centralized IPL DB is seeded before room operations that check squads
router.use(async (_req, res, next) => {
  try {
    await ensureIplSeeded();
    next();
  } catch (error) {
    console.error('Seed check error:', error);
    res.status(500).json({ error: 'Database initialization failed' });
  }
});

// GET /api/rooms/session - Restore active room membership across page refresh
router.get('/session', async (req, res) => {
  const rawToken = parseCookie(req.headers.cookie, ROOM_COOKIE_NAME);
  if (!rawToken) {
    res.json({ room: null, member: null });
    return;
  }

  try {
    const tokenHash = hashSessionToken(rawToken);
    const [member] = await db
      .select({
        id: roomMembers.id,
        roomId: roomMembers.roomId,
        displayName: roomMembers.displayName,
        initials: roomMembers.initials,
        role: roomMembers.role,
        isActive: roomMembers.isActive,
        joinedAt: roomMembers.joinedAt,
      })
      .from(roomMembers)
      .where(eq(roomMembers.sessionTokenHash, tokenHash))
      .limit(1);

    if (!member || !member.isActive) {
      res.json({ room: null, member: null });
      return;
    }

    const [room] = await db.select().from(rooms).where(eq(rooms.id, member.roomId)).limit(1);
    if (!room) {
      res.json({ room: null, member: null });
      return;
    }

    res.json({ room, member });
  } catch (error) {
    console.error('Session restore error:', error);
    res.status(500).json({ error: 'Failed to check room session' });
  }
});

// POST /api/rooms/create - Create a new private room and store creator as host
router.post('/create', async (req, res) => {
  try {
    if (!verifyCsrfOrigin(req)) {
      res.status(403).json({ error: 'Invalid request origin' });
      return;
    }

    const visitorId = parseCookie(req.headers.cookie, 'dugout_vid') || 'anon';
    if (!checkRateLimit(`room-create:${visitorId}`, 15, 600_000)) {
      res.status(429).json({ error: 'Room creation limit reached. Please wait a few minutes.' });
      return;
    }

    const displayName = String(req.body?.displayName ?? '').trim();
    const rawRoomName = String(req.body?.roomName ?? '').trim();
    const utmSource = String(req.body?.utmSource ?? 'direct').toLowerCase();

    if (displayName.length < 2 || displayName.length > 32) {
      res.status(400).json({ error: 'Display Name must be between 2 and 32 characters.' });
      return;
    }

    const roomName = rawRoomName
      ? rawRoomName.slice(0, 60)
      : `${displayName.split(' ')[0]}'s Dugout`;
    const rawIdempotencyKey =
      typeof req.body?.idempotencyKey === 'string' ? req.body.idempotencyKey.trim() : '';
    const idempotencyKey = /^[a-zA-Z0-9_-]{8,80}$/.test(rawIdempotencyKey)
      ? rawIdempotencyKey
      : null;

    const result = await db.transaction(async (tx) => {
      if (idempotencyKey) {
        const [existingRoom] = await tx
          .select()
          .from(rooms)
          .where(eq(rooms.idempotencyKey, idempotencyKey))
          .limit(1);
        if (existingRoom) {
          const [existingHost] = await tx
            .select({
              id: roomMembers.id,
              roomId: roomMembers.roomId,
              displayName: roomMembers.displayName,
              initials: roomMembers.initials,
              role: roomMembers.role,
              isActive: roomMembers.isActive,
              joinedAt: roomMembers.joinedAt,
            })
            .from(roomMembers)
            .where(and(eq(roomMembers.roomId, existingRoom.id), eq(roomMembers.role, 'host')))
            .limit(1);
          return { room: existingRoom, member: existingHost ?? null, rawToken: null, duplicate: true as const };
        }
      }

      // Check room cap (target initial scale 1,000 active rooms)
      const [{ value: activeRoomCount }] = await tx
        .select({ value: sql<number>`count(*)::int` })
        .from(rooms)
        .where(eq(rooms.status, 'active'));

      if (Number(activeRoomCount) >= 1000) {
        throw new Error('PLATFORM_ROOM_CAP');
      }

      // Generate unique server-side Room ID
      let code = '';
      for (let attempt = 0; attempt < 10; attempt++) {
        const candidate = generateRoomCode();
        const existing = await tx
          .select({ id: rooms.id })
          .from(rooms)
          .where(eq(rooms.code, candidate))
          .limit(1);
        if (existing.length === 0) {
          code = candidate;
          break;
        }
      }
      if (!code) {
        throw new Error('CODE_GENERATION_FAILED');
      }

      const now = new Date();
      const [room] = await tx
        .insert(rooms)
        .values({
          code,
          name: roomName,
          description: 'Private IPL 2027 strategy room',
          status: 'active',
          maxMembers: 10,
          creatorName: displayName,
          idempotencyKey,
          predictionLockAt: DEFAULT_PREDICTION_LOCK,
          lastActivityAt: now,
        })
        .returning();

      const rawToken = generateSessionToken();
      const tokenHash = hashSessionToken(rawToken);

      const [member] = await tx
        .insert(roomMembers)
        .values({
          roomId: room.id,
          displayName,
          initials: getInitials(displayName),
          sessionTokenHash: tokenHash,
          role: 'host',
          status: 'active',
          isActive: true,
          isOnline: true,
        })
        .returning({
          id: roomMembers.id,
          roomId: roomMembers.roomId,
          displayName: roomMembers.displayName,
          initials: roomMembers.initials,
          role: roomMembers.role,
          isActive: roomMembers.isActive,
          joinedAt: roomMembers.joinedAt,
        });

      const [updatedRoom] = await tx
        .update(rooms)
        .set({ creatorMemberId: member.id, creatorName: displayName })
        .where(eq(rooms.id, room.id))
        .returning();

      await tx.insert(roomActivities).values({
        roomId: room.id,
        memberId: member.id,
        actorName: displayName,
        actionType: 'room_created',
        summary: `${displayName} created room ${room.code}`,
      });

      await recordAnalyticsEvent({
        tx,
        req,
        visitorId,
        roomId: room.id,
        roomCode: room.code,
        eventType: 'room_create',
        path: `/room/${room.code}`,
        utmSource,
        idempotencyKey: idempotencyKey ? `room_create:${idempotencyKey}` : `room_create:${room.id}`,
      });

      return { room: updatedRoom, member, rawToken, duplicate: false as const };
    });

    if (result.rawToken) {
      res.cookie(ROOM_COOKIE_NAME, result.rawToken, getCookieOptions());
    }
    res.status(result.duplicate ? 200 : 201).json({
      room: result.room,
      member: result.member,
      duplicate: result.duplicate,
    });
  } catch (error) {
    if (error instanceof Error && error.message === 'PLATFORM_ROOM_CAP') {
      res.status(503).json({ error: 'Room capacity limit reached. Please try again later.' });
      return;
    }
    console.error('Create room error:', error);
    res.status(500).json({ error: 'Failed to create room.' });
  }
});

// POST /api/rooms/join - Join room via Room ID with strict transaction capacity check
router.post('/join', async (req, res) => {
  try {
    if (!verifyCsrfOrigin(req)) {
      res.status(403).json({ error: 'Invalid request origin' });
      return;
    }

    const visitorId = parseCookie(req.headers.cookie, 'dugout_vid') || 'anon';
    if (!checkRateLimit(`room-join:${visitorId}`, 30, 600_000)) {
      res.status(429).json({ error: 'Too many join attempts. Please wait a few minutes.' });
      return;
    }

    const displayName = String(req.body?.displayName ?? '').trim();
    const code = normalizeRoomCode(String(req.body?.roomId ?? ''));
    const utmSource = String(req.body?.utmSource ?? 'direct').toLowerCase();

    if (displayName.length < 2 || displayName.length > 32) {
      res.status(400).json({ error: 'Display Name must be between 2 and 32 characters.' });
      return;
    }
    if (!/^[A-Z0-9]{6,10}$/.test(code)) {
      res.status(400).json({
        error: 'Invalid Room ID. Please enter the 8-character Room ID (e.g., IPL7X92K) or paste the invite link.',
      });
      return;
    }

    // Check if caller already has an active session in THIS exact room
    const existingRawToken = parseCookie(req.headers.cookie, ROOM_COOKIE_NAME);
    const existingTokenHash = existingRawToken ? hashSessionToken(existingRawToken) : null;

    const result = await db.transaction(async (tx) => {
      // Lock the room row for concurrent join safety
      const lockedRoomResult = await tx.execute(
        sql`SELECT id, code, name, description, status, max_members, prediction_lock_at, created_at FROM rooms WHERE code = ${code} FOR UPDATE`,
      );
      const roomRow = lockedRoomResult.rows[0] as
        | {
            id: number;
            code: string;
            name: string;
            description: string;
            status: string;
            max_members: number;
            prediction_lock_at: Date;
            created_at: Date;
          }
        | undefined;

      if (!roomRow) {
        return { errorStatus: 404, errorMsg: 'Room not found. Please check the Room ID.' } as const;
      }

      if (roomRow.status === 'closed') {
        return {
          errorStatus: 403,
          errorMsg: 'This room has been permanently closed and cannot be joined. Create a new room to play again.',
        } as const;
      }

      // If caller is already an active member of this room, let them re-enter cleanly
      if (existingTokenHash) {
        const [existingMember] = await tx
          .select({
            id: roomMembers.id,
            roomId: roomMembers.roomId,
            displayName: roomMembers.displayName,
            initials: roomMembers.initials,
            role: roomMembers.role,
            isActive: roomMembers.isActive,
            joinedAt: roomMembers.joinedAt,
          })
          .from(roomMembers)
          .where(
            and(
              eq(roomMembers.roomId, roomRow.id),
              eq(roomMembers.sessionTokenHash, existingTokenHash),
              eq(roomMembers.isActive, true),
            ),
          )
          .limit(1);

        if (existingMember) {
          return {
            room: {
              id: roomRow.id,
              code: roomRow.code,
              name: roomRow.name,
              description: roomRow.description,
              status: roomRow.status,
              maxMembers: roomRow.max_members,
              predictionLockAt: roomRow.prediction_lock_at,
            },
            member: existingMember,
            rawToken: existingRawToken!,
            rejoined: true,
          } as const;
        }
      }

      if (roomRow.status === 'locked') {
        return {
          errorStatus: 403,
          errorMsg: 'Room is locked by the host and not accepting new members.',
        } as const;
      }

      const [{ value: memberCount }] = await tx
        .select({ value: sql<number>`count(*)::int` })
        .from(roomMembers)
        .where(and(eq(roomMembers.roomId, roomRow.id), eq(roomMembers.isActive, true)));

      if (Number(memberCount) >= roomRow.max_members) {
        return {
          errorStatus: 409,
          errorMsg: `Room is full (${roomRow.max_members} of ${roomRow.max_members})`,
        } as const;
      }

      const rawToken = generateSessionToken();
      const tokenHash = hashSessionToken(rawToken);

      const now = new Date();
      const [member] = await tx
        .insert(roomMembers)
        .values({
          roomId: roomRow.id,
          displayName,
          initials: getInitials(displayName),
          sessionTokenHash: tokenHash,
          role: 'member',
          status: 'active',
          isActive: true,
          isOnline: true,
        })
        .returning({
          id: roomMembers.id,
          roomId: roomMembers.roomId,
          displayName: roomMembers.displayName,
          initials: roomMembers.initials,
          role: roomMembers.role,
          isActive: roomMembers.isActive,
          joinedAt: roomMembers.joinedAt,
        });

      await tx
        .update(rooms)
        .set({ lastActivityAt: now, updatedAt: now })
        .where(eq(rooms.id, roomRow.id));

      await tx.insert(roomActivities).values({
        roomId: roomRow.id,
        memberId: member.id,
        actorName: displayName,
        actionType: 'member_joined',
        summary: `${displayName} joined the room`,
      });

      await recordAnalyticsEvent({
        tx,
        req,
        visitorId,
        roomId: roomRow.id,
        roomCode: roomRow.code,
        eventType: 'room_join',
        path: `/room/${roomRow.code}`,
        utmSource,
        idempotencyKey: `room_join:${roomRow.id}:${member.id}`,
      });

      return {
        room: {
          id: roomRow.id,
          code: roomRow.code,
          name: roomRow.name,
          description: roomRow.description,
          status: roomRow.status,
          maxMembers: roomRow.max_members,
          predictionLockAt: roomRow.prediction_lock_at,
        },
        member,
        rawToken,
        rejoined: false,
      } as const;
    });

    if ('errorStatus' in result && typeof result.errorStatus === 'number') {
      res.status(result.errorStatus).json({ error: result.errorMsg });
      return;
    }

    if (!result.rejoined) {
      broadcastToRoom(result.room.code, 'room:updated', { reason: 'member_joined' });
    }

    res.cookie(ROOM_COOKIE_NAME, result.rawToken, getCookieOptions());
    res.json({
      room: result.room,
      member: result.member,
    });
  } catch (error) {
    console.error('Join room error:', error);
    res.status(500).json({ error: 'Failed to join room.' });
  }
});

// GET /api/rooms/:code/preview - Public lightweight metadata before joining via invite URL
router.get('/:code/preview', async (req, res) => {
  try {
    const code = normalizeRoomCode(req.params.code);
    const [room] = await db
      .select({
        code: rooms.code,
        name: rooms.name,
        status: rooms.status,
        maxMembers: rooms.maxMembers,
      })
      .from(rooms)
      .where(eq(rooms.code, code))
      .limit(1);

    if (!room) {
      res.status(404).json({ error: 'Room not found.' });
      return;
    }

    const [{ value: memberCount }] = await db
      .select({ value: sql<number>`count(*)::int` })
      .from(roomMembers)
      .innerJoin(rooms, eq(roomMembers.roomId, rooms.id))
      .where(and(eq(rooms.code, code), eq(roomMembers.isActive, true)));

    res.json({
      room: {
        ...room,
        memberCount: Number(memberCount),
      },
    });
  } catch (error) {
    console.error('Room preview error:', error);
    res.status(500).json({ error: 'Failed to check room.' });
  }
});

// GET /api/rooms/:code/workspace - Full room workspace state
router.get('/:code/workspace', requireRoomMember, async (req: RoomMemberRequest, res) => {
  try {
    const { room, member } = req.roomContext!;
    const onlineIds = getOnlineMemberIds(room.code);

    const memberRows = await db
      .select({
        id: roomMembers.id,
        displayName: roomMembers.displayName,
        initials: roomMembers.initials,
        role: roomMembers.role,
        isOnline: roomMembers.isOnline,
        lastSeenAt: roomMembers.lastSeenAt,
        joinedAt: roomMembers.joinedAt,
      })
      .from(roomMembers)
      .where(and(eq(roomMembers.roomId, room.id), eq(roomMembers.isActive, true)))
      .orderBy(desc(roomMembers.role), asc(roomMembers.joinedAt));

    const membersWithPresence = memberRows.map((m) => ({
      ...m,
      isOnline: onlineIds.has(m.id) || m.id === member.id,
    }));

    // XIs: current member's private & shared XIs + other members' SHARED XIs only
    const allXis = await db
      .select({
        id: playingXis.id,
        memberId: playingXis.memberId,
        name: playingXis.name,
        teamCode: playingXis.teamCode,
        starterIds: playingXis.starterIds,
        captainId: playingXis.captainId,
        viceCaptainId: playingXis.viceCaptainId,
        impactPlayerId: playingXis.impactPlayerId,
        isShared: playingXis.isShared,
        createdAt: playingXis.createdAt,
        updatedAt: playingXis.updatedAt,
      })
      .from(playingXis)
      .where(eq(playingXis.roomId, room.id))
      .orderBy(desc(playingXis.updatedAt));

    const memberNameMap = new Map(memberRows.map((m) => [m.id, m.displayName]));
    const myXis = allXis
      .filter((x) => x.memberId === member.id)
      .map((x) => ({ ...x, ownerName: member.displayName }));
    const sharedXis = allXis
      .filter((x) => x.isShared)
      .map((x) => ({ ...x, ownerName: memberNameMap.get(x.memberId) ?? 'Member' }));

    // Predictions: lock check
    const isPredictionLocked = new Date() >= new Date(room.predictionLockAt);
    const roomPreds = await db
      .select()
      .from(predictions)
      .where(eq(predictions.roomId, room.id));

    const myPredictions = roomPreds.filter((p) => p.memberId === member.id);
    const visibleRoomPredictions = isPredictionLocked
      ? roomPreds.map((p) => ({
          ...p,
          memberName: memberNameMap.get(p.memberId) ?? 'Member',
        }))
      : [];

    // Prediction counts per member for Leaderboard
    const predCountByMember = new Map<number, number>();
    for (const p of roomPreds) {
      predCountByMember.set(p.memberId, (predCountByMember.get(p.memberId) ?? 0) + 1);
    }

    const leaderboard = membersWithPresence.map((m, idx) => ({
      rank: idx + 1,
      memberId: m.id,
      displayName: m.displayName,
      initials: m.initials,
      role: m.role,
      points: null as number | null, // Version 2 automatic scoring placeholder
      predictionsCount: predCountByMember.get(m.id) ?? 0,
      totalCategories: PREDICTION_CATEGORIES.length,
    }));

    const activities = await db
      .select()
      .from(roomActivities)
      .where(eq(roomActivities.roomId, room.id))
      .orderBy(desc(roomActivities.createdAt))
      .limit(20);

    res.json({
      room: {
        ...room,
        isPredictionLocked,
      },
      currentMember: {
        id: member.id,
        displayName: member.displayName,
        initials: member.initials,
        role: member.role,
        joinedAt: member.joinedAt,
      },
      members: membersWithPresence,
      myXis,
      sharedXis,
      myPredictions,
      roomPredictions: visibleRoomPredictions,
      leaderboard: {
        preSeasonMessage: 'Scores appear once matches start.',
        standings: leaderboard,
      },
      activities,
    });
  } catch (error) {
    console.error('Workspace fetch error:', error);
    res.status(500).json({ error: 'Failed to load room workspace.' });
  }
});

// PATCH /api/rooms/:code/settings - Host edits room name, description, or status (lock/permanent close)
router.patch('/:code/settings', requireRoomMember, async (req: RoomMemberRequest, res) => {
  try {
    const { room, member } = req.roomContext!;
    if (member.role !== 'host') {
      res.status(403).json({ error: 'Only the room host can update room settings.' });
      return;
    }

    if (room.status === 'closed') {
      res.status(403).json({
        error: 'This room is permanently closed and cannot be reopened or modified.',
      });
      return;
    }

    if (req.body?.status === 'closed') {
      const closedResult = await permanentlyCloseRoom({
        roomCode: room.code,
        closedByLabel: `Host (${member.displayName})`,
        actorMemberId: member.id,
        actorName: member.displayName,
        actionType: 'room_closed',
        summary: `${member.displayName} permanently closed this room`,
      });

      if (closedResult.notFound) {
        res.status(404).json({ error: 'Room not found.' });
        return;
      }

      closeRoomSockets(room.code);
      res.json({ room: closedResult.room, permanentlyClosed: true });
      return;
    }

    const now = new Date();
    const updates: Partial<typeof rooms.$inferInsert> = { updatedAt: now, lastActivityAt: now };
    if (typeof req.body?.name === 'string' && req.body.name.trim().length >= 2) {
      updates.name = req.body.name.trim().slice(0, 60);
    }
    if (typeof req.body?.description === 'string') {
      updates.description = req.body.description.trim().slice(0, 200);
    }
    if (typeof req.body?.status === 'string' && ['active', 'locked'].includes(req.body.status)) {
      updates.status = req.body.status;
    }

    const [updated] = await db
      .update(rooms)
      .set(updates)
      .where(eq(rooms.id, room.id))
      .returning();

    await db.insert(roomActivities).values({
      roomId: room.id,
      memberId: member.id,
      actorName: member.displayName,
      actionType: 'room_updated',
      summary: `${member.displayName} updated room settings (${updated.status})`,
    });

    broadcastToRoom(room.code, 'room:updated', { status: updated.status, name: updated.name });
    res.json({ room: updated });
  } catch (error) {
    console.error('Update room settings error:', error);
    res.status(500).json({ error: 'Failed to update room settings.' });
  }
});

// DELETE /api/rooms/:code/members/:memberId - Host removes a member
router.delete('/:code/members/:memberId', requireRoomMember, async (req: RoomMemberRequest, res) => {
  try {
    const { room, member } = req.roomContext!;
    if (member.role !== 'host') {
      res.status(403).json({ error: 'Only the room host can remove members.' });
      return;
    }

    const targetId = Number(req.params.memberId);
    if (!Number.isInteger(targetId) || targetId === member.id) {
      res.status(400).json({ error: 'Invalid member selected for removal.' });
      return;
    }

    const [target] = await db
      .select()
      .from(roomMembers)
      .where(and(eq(roomMembers.id, targetId), eq(roomMembers.roomId, room.id)))
      .limit(1);

    if (!target || !target.isActive) {
      res.status(404).json({ error: 'Member not found in this room.' });
      return;
    }

    const now = new Date();
    await db
      .update(roomMembers)
      .set({ isActive: false, isOnline: false, status: 'removed', leftAt: now })
      .where(eq(roomMembers.id, target.id));
    await db.update(rooms).set({ lastActivityAt: now, updatedAt: now }).where(eq(rooms.id, room.id));
    await recordAnalyticsEventSafe({
      req,
      roomId: room.id,
      roomCode: room.code,
      eventType: 'member_removed',
      path: `/room/${room.code}`,
      metadata: { targetMemberId: target.id },
    });

    // Also evict member from any active Dugout meeting seat
    const [activeMeeting] = await db
      .select({
        id: dugoutMeetings.id,
        livekitRoomName: dugoutMeetings.livekitRoomName,
        activePresenterMemberId: dugoutMeetings.activePresenterMemberId,
      })
      .from(dugoutMeetings)
      .where(eq(dugoutMeetings.roomId, room.id))
      .limit(1);

    if (activeMeeting) {
      const [removedSeat] = await db
        .delete(dugoutMeetingParticipants)
        .where(
          and(
            eq(dugoutMeetingParticipants.meetingId, activeMeeting.id),
            eq(dugoutMeetingParticipants.memberId, target.id),
          ),
        )
        .returning({ identity: dugoutMeetingParticipants.identity });

      if (removedSeat) {
        if (activeMeeting.activePresenterMemberId === target.id) {
          await db
            .update(dugoutMeetings)
            .set({ activePresenterMemberId: null, updatedAt: new Date() })
            .where(eq(dugoutMeetings.id, activeMeeting.id));
        }
        broadcastToRoom(room.code, 'meeting:participant-removed', {
          memberId: target.id,
          identity: removedSeat.identity,
        });
      }
    }

    await db.insert(roomActivities).values({
      roomId: room.id,
      memberId: member.id,
      actorName: member.displayName,
      actionType: 'member_removed',
      summary: `${member.displayName} removed ${target.displayName} from the room`,
    });

    disconnectMemberSocket(room.code, target.id);
    broadcastToRoom(room.code, 'room:updated', { reason: 'member_removed', memberId: target.id });
    res.json({ ok: true });
  } catch (error) {
    console.error('Remove member error:', error);
    res.status(500).json({ error: 'Failed to remove member.' });
  }
});

// POST /api/rooms/:code/leave - Member voluntarily leaves a room
router.post('/:code/leave', requireRoomMember, async (req: RoomMemberRequest, res) => {
  try {
    const { room, member } = req.roomContext!;
    const now = new Date();
    await db
      .update(roomMembers)
      .set({ isActive: false, isOnline: false, status: 'left', leftAt: now })
      .where(eq(roomMembers.id, member.id));

    await db.update(rooms).set({ lastActivityAt: now, updatedAt: now }).where(eq(rooms.id, room.id));

    await db.insert(roomActivities).values({
      roomId: room.id,
      memberId: member.id,
      actorName: member.displayName,
      actionType: 'member_left',
      summary: `${member.displayName} left the room`,
    });

    await recordAnalyticsEventSafe({
      req,
      roomId: room.id,
      roomCode: room.code,
      eventType: 'member_left',
      path: `/room/${room.code}`,
    });

    disconnectMemberSocket(room.code, member.id);
    broadcastToRoom(room.code, 'room:updated', { reason: 'member_left', memberId: member.id });
    res.clearCookie(ROOM_COOKIE_NAME, { path: '/' });
    res.json({ ok: true });
  } catch (error) {
    console.error('Leave room error:', error);
    res.status(500).json({ error: 'Failed to leave room.' });
  }
});

// Helper to validate Playing XI rules server-side
async function validatePlayingXiPayload(body: {
  name?: unknown;
  teamCode?: unknown;
  starterIds?: unknown;
  captainId?: unknown;
  viceCaptainId?: unknown;
  impactPlayerId?: unknown;
}) {
  const name = String(body.name ?? '').trim();
  const teamCode = String(body.teamCode ?? '').toUpperCase().trim();
  const starterIds = Array.isArray(body.starterIds)
    ? body.starterIds.map((id) => Number(id)).filter((n) => Number.isInteger(n))
    : [];
  const captainId = Number(body.captainId);
  const viceCaptainId = Number(body.viceCaptainId);
  const impactPlayerId =
    body.impactPlayerId === null || body.impactPlayerId === undefined || body.impactPlayerId === ''
      ? null
      : Number(body.impactPlayerId);

  if (name.length < 2 || name.length > 50) {
    return { error: 'XI name must be between 2 and 50 characters.' } as const;
  }
  if (!teamCode) {
    return { error: 'Please select an IPL franchise.' } as const;
  }
  if (starterIds.length !== 11 || new Set(starterIds).size !== 11) {
    return { error: 'A Playing XI must have exactly 11 unique starting players.' } as const;
  }
  if (!starterIds.includes(captainId) || !starterIds.includes(viceCaptainId)) {
    return { error: 'Captain and Vice-Captain must both be in the starting 11.' } as const;
  }
  if (captainId === viceCaptainId) {
    return { error: 'Captain and Vice-Captain must be different players.' } as const;
  }
  if (impactPlayerId !== null && starterIds.includes(impactPlayerId)) {
    return { error: 'Impact Player must be selected separately from the starting 11.' } as const;
  }

  // Verify all selected players belong to the selected franchise's 2027 squad
  const checkIds = impactPlayerId !== null ? [...starterIds, impactPlayerId] : [...starterIds];
  const squadRows = await db
    .select({
      playerId: players.id,
      isOverseas: players.isOverseas,
      role: players.role,
      isWicketkeeper: teamSquads.isWicketkeeper,
      bowlingStyle: players.bowlingStyle,
    })
    .from(teamSquads)
    .innerJoin(players, eq(teamSquads.playerId, players.id))
    .where(
      and(
        eq(teamSquads.teamCode, teamCode),
        eq(teamSquads.season, 2027),
        inArray(players.id, checkIds),
      ),
    );

  if (squadRows.length !== checkIds.length) {
    return {
      error: `All selected players must belong to the ${teamCode} 2027 squad.`,
    } as const;
  }

  const starterRows = squadRows.filter((r) => starterIds.includes(r.playerId));
  const overseasCount = starterRows.filter((r) => r.isOverseas).length;
  if (overseasCount > 4) {
    return {
      error: `Maximum 4 overseas players allowed in the starting 11 (currently ${overseasCount}).`,
    } as const;
  }

  const wkCount = starterRows.filter((r) => r.isWicketkeeper || r.role === 'Wicketkeeper').length;
  const bowlingOptionsCount = starterRows.filter(
    (r) => r.role === 'Bowler' || r.role === 'All-Rounder',
  ).length;

  const warnings: string[] = [];
  if (wkCount === 0) warnings.push('No wicketkeeper selected in the starting 11.');
  if (bowlingOptionsCount < 4) {
    warnings.push(`Fewer than 4 specialist/all-round bowling options (${bowlingOptionsCount} selected).`);
  }

  return {
    valid: true as const,
    data: { name, teamCode, starterIds, captainId, viceCaptainId, impactPlayerId },
    warnings,
  };
}

// POST /api/rooms/:code/xis - Create & save a Playing XI
router.post('/:code/xis', requireRoomMember, async (req: RoomMemberRequest, res) => {
  try {
    const { room, member } = req.roomContext!;
    const validated = await validatePlayingXiPayload(req.body ?? {});
    if ('error' in validated) {
      res.status(400).json({ error: validated.error });
      return;
    }

    const [created] = await db
      .insert(playingXis)
      .values({
        roomId: room.id,
        memberId: member.id,
        name: validated.data.name,
        teamCode: validated.data.teamCode,
        starterIds: validated.data.starterIds,
        captainId: validated.data.captainId,
        viceCaptainId: validated.data.viceCaptainId,
        impactPlayerId: validated.data.impactPlayerId,
        isShared: Boolean(req.body?.isShared),
      })
      .returning();

    const now = new Date();
    await db.update(rooms).set({ lastActivityAt: now, updatedAt: now }).where(eq(rooms.id, room.id));

    await recordAnalyticsEventSafe({
      req,
      roomId: room.id,
      roomCode: room.code,
      teamCode: validated.data.teamCode,
      eventType: 'xi_created',
      path: `/room/${room.code}/xi-builder`,
      metadata: { isShared: created.isShared },
    });

    if (created.isShared) {
      await recordAnalyticsEventSafe({
        req,
        roomId: room.id,
        roomCode: room.code,
        teamCode: created.teamCode,
        eventType: 'xi_shared',
        path: `/room/${room.code}/xi-builder`,
      });
      await db.insert(roomActivities).values({
        roomId: room.id,
        memberId: member.id,
        actorName: member.displayName,
        actionType: 'xi_shared',
        summary: `${member.displayName} shared a ${created.teamCode} Playing XI: "${created.name}"`,
      });
      broadcastToRoom(room.code, 'room:updated', { reason: 'xi_shared' });
    }

    res.status(201).json({ xi: created, warnings: validated.warnings });
  } catch (error) {
    console.error('Create XI error:', error);
    res.status(500).json({ error: 'Failed to save Playing XI.' });
  }
});

// PUT /api/rooms/:code/xis/:id - Edit a saved Playing XI
router.put('/:code/xis/:id', requireRoomMember, async (req: RoomMemberRequest, res) => {
  try {
    const { room, member } = req.roomContext!;
    const xiId = Number(req.params.id);
    const [existing] = await db
      .select()
      .from(playingXis)
      .where(and(eq(playingXis.id, xiId), eq(playingXis.roomId, room.id), eq(playingXis.memberId, member.id)))
      .limit(1);

    if (!existing) {
      res.status(404).json({ error: 'Playing XI not found.' });
      return;
    }

    const validated = await validatePlayingXiPayload(req.body ?? {});
    if ('error' in validated) {
      res.status(400).json({ error: validated.error });
      return;
    }

    const [updated] = await db
      .update(playingXis)
      .set({
        name: validated.data.name,
        teamCode: validated.data.teamCode,
        starterIds: validated.data.starterIds,
        captainId: validated.data.captainId,
        viceCaptainId: validated.data.viceCaptainId,
        impactPlayerId: validated.data.impactPlayerId,
        updatedAt: new Date(),
      })
      .where(eq(playingXis.id, existing.id))
      .returning();

    await db.update(rooms).set({ lastActivityAt: new Date(), updatedAt: new Date() }).where(eq(rooms.id, room.id));
    await recordAnalyticsEventSafe({
      req,
      roomId: room.id,
      roomCode: room.code,
      teamCode: updated.teamCode,
      eventType: 'xi_updated',
      path: `/room/${room.code}/xi-builder`,
    });

    if (updated.isShared) {
      broadcastToRoom(room.code, 'room:updated', { reason: 'xi_updated' });
    }

    res.json({ xi: updated, warnings: validated.warnings });
  } catch (error) {
    console.error('Update XI error:', error);
    res.status(500).json({ error: 'Failed to update Playing XI.' });
  }
});

// PATCH /api/rooms/:code/xis/:id/share - Toggle sharing Playing XI with room members
router.patch('/:code/xis/:id/share', requireRoomMember, async (req: RoomMemberRequest, res) => {
  try {
    const { room, member } = req.roomContext!;
    const xiId = Number(req.params.id);
    const [existing] = await db
      .select()
      .from(playingXis)
      .where(and(eq(playingXis.id, xiId), eq(playingXis.roomId, room.id), eq(playingXis.memberId, member.id)))
      .limit(1);

    if (!existing) {
      res.status(404).json({ error: 'Playing XI not found.' });
      return;
    }

    const nextShared = typeof req.body?.isShared === 'boolean' ? req.body.isShared : !existing.isShared;
    const [updated] = await db
      .update(playingXis)
      .set({ isShared: nextShared, updatedAt: new Date() })
      .where(eq(playingXis.id, existing.id))
      .returning();

    if (nextShared) {
      await db.update(rooms).set({ lastActivityAt: new Date(), updatedAt: new Date() }).where(eq(rooms.id, room.id));
      await db.insert(roomActivities).values({
        roomId: room.id,
        memberId: member.id,
        actorName: member.displayName,
        actionType: 'xi_shared',
        summary: `${member.displayName} shared ${updated.teamCode} XI "${updated.name}"`,
      });
      await recordAnalyticsEventSafe({
        req,
        roomId: room.id,
        roomCode: room.code,
        teamCode: updated.teamCode,
        eventType: 'xi_shared',
        path: `/room/${room.code}/xi-builder`,
      });
    }

    broadcastToRoom(room.code, 'room:updated', { reason: 'xi_share_toggled' });
    res.json({ xi: updated });
  } catch (error) {
    console.error('Share XI error:', error);
    res.status(500).json({ error: 'Failed to update share visibility.' });
  }
});

// DELETE /api/rooms/:code/xis/:id - Delete a saved Playing XI
router.delete('/:code/xis/:id', requireRoomMember, async (req: RoomMemberRequest, res) => {
  try {
    const { room, member } = req.roomContext!;
    const xiId = Number(req.params.id);

    const deleted = await db
      .delete(playingXis)
      .where(and(eq(playingXis.id, xiId), eq(playingXis.roomId, room.id), eq(playingXis.memberId, member.id)))
      .returning();

    if (deleted.length === 0) {
      res.status(404).json({ error: 'Playing XI not found.' });
      return;
    }

    await recordAnalyticsEventSafe({
      req,
      roomId: room.id,
      roomCode: room.code,
      teamCode: deleted[0].teamCode,
      eventType: 'xi_deleted',
      path: `/room/${room.code}/xi-builder`,
    });

    if (deleted[0].isShared) {
      broadcastToRoom(room.code, 'room:updated', { reason: 'xi_deleted' });
    }
    res.json({ ok: true });
  } catch (error) {
    console.error('Delete XI error:', error);
    res.status(500).json({ error: 'Failed to delete Playing XI.' });
  }
});

// PUT /api/rooms/:code/predictions - Save a tournament prediction (enforces server-side season lock)
router.put('/:code/predictions', requireRoomMember, async (req: RoomMemberRequest, res) => {
  try {
    const { room, member } = req.roomContext!;

    if (new Date() >= new Date(room.predictionLockAt)) {
      res.status(403).json({
        error: 'Predictions are locked for IPL 2027. No further edits are allowed.',
      });
      return;
    }

    const categoryKey = String(req.body?.categoryKey ?? '').trim();
    const selectionValue = String(req.body?.selectionValue ?? '').trim();
    const selectionLabel = String(req.body?.selectionLabel ?? '').trim();

    if (!PREDICTION_CATEGORIES.includes(categoryKey as (typeof PREDICTION_CATEGORIES)[number])) {
      res.status(400).json({ error: 'Invalid prediction category.' });
      return;
    }
    if (!selectionValue || !selectionLabel) {
      res.status(400).json({ error: 'Please select a player or team.' });
      return;
    }

    const [existingPred] = await db
      .select({ id: predictions.id })
      .from(predictions)
      .where(
        and(
          eq(predictions.roomId, room.id),
          eq(predictions.memberId, member.id),
          eq(predictions.categoryKey, categoryKey),
        ),
      )
      .limit(1);

    const now = new Date();
    const [saved] = await db
      .insert(predictions)
      .values({
        roomId: room.id,
        memberId: member.id,
        categoryKey,
        selectionValue: selectionValue.slice(0, 100),
        selectionLabel: selectionLabel.slice(0, 120),
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: [predictions.roomId, predictions.memberId, predictions.categoryKey],
        set: {
          selectionValue: selectionValue.slice(0, 100),
          selectionLabel: selectionLabel.slice(0, 120),
          updatedAt: now,
        },
      })
      .returning();

    await db.update(rooms).set({ lastActivityAt: now, updatedAt: now }).where(eq(rooms.id, room.id));

    await recordAnalyticsEventSafe({
      req,
      roomId: room.id,
      roomCode: room.code,
      eventType: existingPred ? 'prediction_updated' : 'prediction_created',
      path: `/room/${room.code}/predictions`,
      metadata: { categoryKey },
    });

    const [{ value: totalMemberPreds }] = await db
      .select({ value: sql<number>`count(*)::int` })
      .from(predictions)
      .where(and(eq(predictions.roomId, room.id), eq(predictions.memberId, member.id)));

    if (Number(totalMemberPreds) >= PREDICTION_CATEGORIES.length) {
      await recordAnalyticsEventSafe({
        req,
        roomId: room.id,
        roomCode: room.code,
        eventType: 'predictions_completed',
        path: `/room/${room.code}/predictions`,
        idempotencyKey: `pred_complete:${room.id}:${member.id}`,
      });
    }

    await db.insert(roomActivities).values({
      roomId: room.id,
      memberId: member.id,
      actorName: member.displayName,
      actionType: 'prediction_updated',
      summary: `${member.displayName} updated a tournament prediction`,
    });

    broadcastToRoom(room.code, 'room:updated', { reason: 'prediction_saved' });
    res.json({ prediction: saved });
  } catch (error) {
    console.error('Save prediction error:', error);
    res.status(500).json({ error: 'Failed to save prediction.' });
  }
});

// Helper to serialize chat message strictly without exposing internal storage filenames
function serializeChatMessage(roomCode: string, row: typeof roomChatMessages.$inferSelect) {
  return {
    id: row.id,
    roomId: row.roomId,
    memberId: row.memberId,
    senderName: row.senderName,
    senderInitials: row.senderInitials,
    messageType: row.messageType === 'audio' ? ('audio' as const) : ('text' as const),
    body: row.body,
    audioDurationSec: row.audioDurationSec,
    audioMimeType: row.audioMimeType,
    audioUrl:
      row.messageType === 'audio' ? `/api/rooms/${roomCode}/chat/audio/${row.id}` : null,
    createdAt: row.createdAt,
  };
}

const ALLOWED_AUDIO_MIME_EXT: Record<string, { mime: string; ext: string }> = {
  'audio/webm': { mime: 'audio/webm', ext: 'webm' },
  'video/webm': { mime: 'audio/webm', ext: 'webm' },
  'audio/ogg': { mime: 'audio/ogg', ext: 'ogg' },
  'audio/mp4': { mime: 'audio/mp4', ext: 'm4a' },
  'audio/x-m4a': { mime: 'audio/mp4', ext: 'm4a' },
  'audio/aac': { mime: 'audio/aac', ext: 'aac' },
  'audio/mpeg': { mime: 'audio/mpeg', ext: 'mp3' },
  'audio/wav': { mime: 'audio/wav', ext: 'wav' },
};

const audioUploadParser = express.raw({
  type: ['audio/*', 'video/webm', 'application/octet-stream'],
  limit: '5mb',
});

// GET /api/rooms/:code/chat - Load isolated room chat history (blocked when closed)
router.get('/:code/chat', requireRoomMember, async (req: RoomMemberRequest, res) => {
  try {
    const { room } = req.roomContext!;
    if (room.status === 'closed') {
      res.status(403).json({ error: 'Chat is permanently unavailable because this room is closed.' });
      return;
    }

    const rows = await db
      .select()
      .from(roomChatMessages)
      .where(eq(roomChatMessages.roomId, room.id))
      .orderBy(desc(roomChatMessages.createdAt))
      .limit(250);

    const chronological = rows.reverse().map((r) => serializeChatMessage(room.code, r));
    res.json({ messages: chronological });
  } catch (error) {
    console.error('Load room chat error:', error);
    res.status(500).json({ error: 'Failed to load room chat.' });
  }
});

// POST /api/rooms/:code/chat - Send a real-time text message scoped strictly to this room
router.post('/:code/chat', requireRoomMember, async (req: RoomMemberRequest, res) => {
  try {
    const { room, member } = req.roomContext!;
    if (room.status === 'closed') {
      res.status(403).json({ error: 'Chat is permanently unavailable because this room is closed.' });
      return;
    }

    const body = String(req.body?.body ?? '').trim();
    if (!body || body.length > 1000) {
      res.status(400).json({ error: 'Message must be between 1 and 1000 characters.' });
      return;
    }

    const [inserted] = await db
      .insert(roomChatMessages)
      .values({
        roomId: room.id,
        memberId: member.id,
        senderName: member.displayName,
        senderInitials: member.initials,
        messageType: 'text',
        body,
      })
      .returning();

    // Count-only analytics event — never store chat message contents
    await db.update(rooms).set({ lastActivityAt: new Date(), updatedAt: new Date() }).where(eq(rooms.id, room.id));
    await recordAnalyticsEventSafe({
      req,
      roomId: room.id,
      roomCode: room.code,
      eventType: 'chat_message_sent',
      path: `/room/${room.code}/chat`,
    });

    const message = serializeChatMessage(room.code, inserted);
    broadcastToRoom(room.code, 'chat:message', message);
    res.status(201).json({ message });
  } catch (error) {
    console.error('Send chat message error:', error);
    res.status(500).json({ error: 'Failed to send message.' });
  }
});

// POST /api/rooms/:code/chat/audio - Upload & broadcast a voice message scoped strictly to this room
router.post(
  '/:code/chat/audio',
  requireRoomMember,
  audioUploadParser,
  async (req: RoomMemberRequest, res) => {
    try {
      const { room, member } = req.roomContext!;
      if (room.status === 'closed') {
        res.status(403).json({ error: 'Chat is permanently unavailable because this room is closed.' });
        return;
      }

      const rawContentType = String(req.headers['content-type'] ?? '')
        .split(';')[0]
        .trim()
        .toLowerCase();
      const format = ALLOWED_AUDIO_MIME_EXT[rawContentType];
      if (!format) {
        res.status(400).json({ error: 'Unsupported audio format.' });
        return;
      }

      if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
        res.status(400).json({ error: 'Recorded audio clip is empty.' });
        return;
      }

      if (req.body.length > 5 * 1024 * 1024) {
        res.status(413).json({ error: 'Voice message exceeds 5 MB limit.' });
        return;
      }

      const rawDuration = Number(req.headers['x-audio-duration']);
      const audioDurationSec =
        Number.isFinite(rawDuration) && rawDuration >= 0
          ? Math.min(300, Math.max(1, Math.round(rawDuration)))
          : null;

      const filename = `${crypto.randomUUID()}.${format.ext}`;
      const roomDir = resolveRoomAudioDir(room.id);
      const filePath = resolveRoomAudioFile(room.id, filename);

      await fs.mkdir(roomDir, { recursive: true });
      await fs.writeFile(filePath, req.body);

      // Double check room wasn't closed concurrently during upload
      const [freshRoom] = await db
        .select({ status: rooms.status })
        .from(rooms)
        .where(eq(rooms.id, room.id))
        .limit(1);

      if (!freshRoom || freshRoom.status === 'closed') {
        await fs.rm(filePath, { force: true }).catch(() => {});
        res.status(403).json({ error: 'This room has been permanently closed.' });
        return;
      }

      const [inserted] = await db
        .insert(roomChatMessages)
        .values({
          roomId: room.id,
          memberId: member.id,
          senderName: member.displayName,
          senderInitials: member.initials,
          messageType: 'audio',
          body: null,
          audioFilename: filename,
          audioMimeType: format.mime,
          audioDurationSec,
          audioSizeBytes: req.body.length,
        })
        .returning();

      // Count-only analytics event — never store audio content or filenames
      await db.update(rooms).set({ lastActivityAt: new Date(), updatedAt: new Date() }).where(eq(rooms.id, room.id));
      await recordAnalyticsEventSafe({
        req,
        roomId: room.id,
        roomCode: room.code,
        eventType: 'voice_note_sent',
        path: `/room/${room.code}/chat`,
        metadata: audioDurationSec ? { durationSec: audioDurationSec } : null,
      });

      const message = serializeChatMessage(room.code, inserted);
      broadcastToRoom(room.code, 'chat:message', message);
      res.status(201).json({ message });
    } catch (error) {
      console.error('Upload audio message error:', error);
      res.status(500).json({ error: 'Failed to send voice message.' });
    }
  },
);

// GET /api/rooms/:code/chat/audio/:messageId - Stream audio strictly to authenticated active members of this room
router.get('/:code/chat/audio/:messageId', requireRoomMember, async (req: RoomMemberRequest, res) => {
  try {
    const { room } = req.roomContext!;
    if (room.status === 'closed') {
      res.status(403).json({ error: 'Chat audio has been permanently deleted because this room is closed.' });
      return;
    }

    const messageId = Number(req.params.messageId);
    if (!Number.isInteger(messageId) || messageId <= 0) {
      res.status(400).json({ error: 'Invalid audio message ID.' });
      return;
    }

    const [msg] = await db
      .select()
      .from(roomChatMessages)
      .where(
        and(
          eq(roomChatMessages.id, messageId),
          eq(roomChatMessages.roomId, room.id),
          eq(roomChatMessages.messageType, 'audio'),
        ),
      )
      .limit(1);

    if (!msg || !msg.audioFilename) {
      res.status(404).json({ error: 'Voice message not found.' });
      return;
    }

    const filePath = resolveRoomAudioFile(room.id, msg.audioFilename);
    try {
      await fs.access(filePath);
    } catch {
      res.status(404).json({ error: 'Voice message file is unavailable.' });
      return;
    }

    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Content-Type', msg.audioMimeType || 'audio/webm');
    res.sendFile(filePath);
  } catch (error) {
    console.error('Stream audio error:', error);
    res.status(500).json({ error: 'Failed to play voice message.' });
  }
});

// Mount Dugout real-time meeting endpoints scoped to existing room membership
router.use('/:code/meeting', meetingsRouter);

export default router;
