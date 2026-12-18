import { Router } from 'express';
import { and, asc, desc, eq, isNull, lt, ne, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  dugoutMeetingParticipants,
  dugoutMeetings,
  meetingSessions,
  roomActivities,
  roomMembers,
  rooms,
} from '../db/schema.ts';
import { recordAnalyticsEvent, recordAnalyticsEventSafe } from '../lib/analytics-tracker.ts';
import {
  buildIceServersForMember,
  buildMeetingRoomName,
  buildParticipantIdentity,
} from '../lib/webrtc-config.ts';
import { MEETING_STALE_TIMEOUT_MS } from '../lib/room-cleanup.ts';
import { requireRoomMember, type RoomMemberRequest } from '../middleware/auth.ts';
import type { DugoutMeetingParticipant } from '../types/ipl.ts';

export const MAX_MEETING_PARTICIPANTS = 10;

type RoomBroadcastFn = (roomCode: string, event: string, payload: unknown) => void;
type EvictMeetingMemberFn = (roomCode: string, memberId: number) => void;
type ClearMeetingRoomFn = (roomCode: string) => void;

let broadcastToRoom: RoomBroadcastFn = () => {};
let evictMeetingMember: EvictMeetingMemberFn = () => {};
let clearMeetingRoom: ClearMeetingRoomFn = () => {};

export function registerMeetingBroadcastHook(fn: RoomBroadcastFn) {
  broadcastToRoom = fn;
}

export function registerMeetingControlHooks(hooks: {
  evictMember: EvictMeetingMemberFn;
  clearRoom: ClearMeetingRoomFn;
}) {
  evictMeetingMember = hooks.evictMember;
  clearMeetingRoom = hooks.clearRoom;
}

async function purgeStaleParticipantsForMeeting(meetingId: number, roomCode: string): Promise<void> {
  const cutoff = new Date(Date.now() - MEETING_STALE_TIMEOUT_MS);
  const removed = await db
    .delete(dugoutMeetingParticipants)
    .where(
      and(
        eq(dugoutMeetingParticipants.meetingId, meetingId),
        lt(dugoutMeetingParticipants.lastHeartbeatAt, cutoff),
      ),
    )
    .returning({ memberId: dugoutMeetingParticipants.memberId });

  if (removed.length === 0) return;

  const removedIds = new Set(removed.map((r) => r.memberId));
  const [meeting] = await db
    .select()
    .from(dugoutMeetings)
    .where(eq(dugoutMeetings.id, meetingId))
    .limit(1);

  if (!meeting) return;

  const [{ value: remaining }] = await db
    .select({ value: sql<number>`count(*)::int` })
    .from(dugoutMeetingParticipants)
    .where(eq(dugoutMeetingParticipants.meetingId, meetingId));

  const updates: Partial<typeof dugoutMeetings.$inferInsert> = { updatedAt: new Date() };
  if (meeting.activePresenterMemberId && removedIds.has(meeting.activePresenterMemberId)) {
    updates.activePresenterMemberId = null;
  }
  const now = new Date();
  const ended = Number(remaining) === 0 && meeting.status === 'active';
  if (ended) {
    updates.status = 'ended';
    updates.endedAt = now;
    updates.endedBy = 'All participants left';
    updates.activePresenterMemberId = null;
  }

  await db.update(dugoutMeetings).set(updates).where(eq(dugoutMeetings.id, meetingId));

  if (ended) {
    const [openSession] = await db
      .select()
      .from(meetingSessions)
      .where(and(eq(meetingSessions.meetingId, meetingId), isNull(meetingSessions.endedAt)))
      .orderBy(desc(meetingSessions.startedAt))
      .limit(1);
    if (openSession) {
      const durationSec = Math.max(0, Math.round((now.getTime() - openSession.startedAt.getTime()) / 1000));
      await db
        .update(meetingSessions)
        .set({ endedAt: now, endedBy: 'All participants left', durationSec })
        .where(eq(meetingSessions.id, openSession.id));
      await recordAnalyticsEventSafe({
        visitorId: 'system',
        roomId: meeting.roomId,
        roomCode,
        eventType: 'meeting_ended',
        path: `/room/${roomCode}/meet`,
        metadata: { reason: 'stale_empty', durationSec },
        idempotencyKey: `meet_end:${openSession.id}`,
      });
    }
  }

  for (const r of removed) {
    evictMeetingMember(roomCode, r.memberId);
    broadcastToRoom(roomCode, 'rtc:peer-left', { memberId: r.memberId });
  }
}

async function loadMeetingParticipants(meetingId: number): Promise<DugoutMeetingParticipant[]> {
  const rows = await db
    .select({
      id: dugoutMeetingParticipants.id,
      meetingId: dugoutMeetingParticipants.meetingId,
      memberId: dugoutMeetingParticipants.memberId,
      displayName: roomMembers.displayName,
      initials: roomMembers.initials,
      role: roomMembers.role,
      identity: dugoutMeetingParticipants.identity,
      seatNumber: dugoutMeetingParticipants.seatNumber,
      isMicEnabled: dugoutMeetingParticipants.isMicEnabled,
      isCameraEnabled: dugoutMeetingParticipants.isCameraEnabled,
      isScreenSharing: dugoutMeetingParticipants.isScreenSharing,
      connectionStatus: dugoutMeetingParticipants.connectionStatus,
      joinedAt: dugoutMeetingParticipants.joinedAt,
      lastHeartbeatAt: dugoutMeetingParticipants.lastHeartbeatAt,
    })
    .from(dugoutMeetingParticipants)
    .innerJoin(roomMembers, eq(dugoutMeetingParticipants.memberId, roomMembers.id))
    .where(eq(dugoutMeetingParticipants.meetingId, meetingId))
    .orderBy(asc(dugoutMeetingParticipants.seatNumber));

  return rows.map((r) => ({
    id: r.id,
    meetingId: r.meetingId,
    memberId: r.memberId,
    displayName: r.displayName,
    initials: r.initials,
    role: r.role === 'host' ? 'host' : 'member',
    identity: r.identity,
    seatNumber: r.seatNumber,
    isMicEnabled: r.isMicEnabled,
    isCameraEnabled: r.isCameraEnabled,
    isScreenSharing: r.isScreenSharing,
    connectionStatus:
      r.connectionStatus === 'connected' || r.connectionStatus === 'reconnecting'
        ? r.connectionStatus
        : 'connecting',
    joinedAt: r.joinedAt.toISOString(),
    lastHeartbeatAt: r.lastHeartbeatAt.toISOString(),
  }));
}

function findLowestOpenSeat(occupied: number[]): number | null {
  const taken = new Set(occupied);
  for (let seat = 1; seat <= MAX_MEETING_PARTICIPANTS; seat++) {
    if (!taken.has(seat)) return seat;
  }
  return null;
}

const router = Router({ mergeParams: true });

// GET /api/rooms/:code/meeting - Authoritative Dugout meeting state, seats, and ICE/TURN config
router.get('/', requireRoomMember, async (req: RoomMemberRequest, res) => {
  try {
    const { room, member } = req.roomContext!;
    const [meeting] = await db
      .select()
      .from(dugoutMeetings)
      .where(eq(dugoutMeetings.roomId, room.id))
      .limit(1);

    let participants: DugoutMeetingParticipant[] = [];
    let currentMeeting = meeting ?? null;

    if (meeting) {
      await purgeStaleParticipantsForMeeting(meeting.id, room.code);
      const [refreshed] = await db
        .select()
        .from(dugoutMeetings)
        .where(eq(dugoutMeetings.id, meeting.id))
        .limit(1);
      currentMeeting = refreshed ?? null;
      participants = await loadMeetingParticipants(meeting.id);
    }

    const myParticipant = participants.find((p) => p.memberId === member.id) ?? null;
    const suggestedSeatNumber = myParticipant
      ? myParticipant.seatNumber
      : findLowestOpenSeat(participants.map((p) => p.seatNumber));

    const { iceServers, turnConfigured, ttlSeconds } = buildIceServersForMember(member.id);

    res.json({
      roomCode: room.code,
      roomStatus: room.status,
      maxParticipants: MAX_MEETING_PARTICIPANTS,
      turnConfigured,
      iceServers,
      iceTtlSeconds: ttlSeconds,
      meeting: currentMeeting,
      participants,
      myParticipant,
      suggestedSeatNumber,
    });
  } catch (error) {
    console.error('Get meeting state error:', error);
    res.status(500).json({ error: 'Failed to load Dugout meeting status.' });
  }
});

// GET /api/rooms/:code/meeting/ice-servers - Mint fresh ephemeral TURN credentials during ICE restart
router.get('/ice-servers', requireRoomMember, async (req: RoomMemberRequest, res) => {
  try {
    const { room, member } = req.roomContext!;
    if (room.status === 'closed') {
      res.status(403).json({ error: 'Room is permanently closed.' });
      return;
    }
    const { iceServers, turnConfigured, ttlSeconds } = buildIceServersForMember(member.id);
    res.json({ iceServers, turnConfigured, iceTtlSeconds: ttlSeconds });
  } catch (error) {
    console.error('ICE server credentials error:', error);
    res.status(500).json({ error: 'Failed to load ICE server configuration.' });
  }
});

// POST /api/rooms/:code/meeting/join - Validate membership, assign unique seat (max 10), return ICE servers
router.post('/join', requireRoomMember, async (req: RoomMemberRequest, res) => {
  try {
    const { room, member } = req.roomContext!;
    if (room.status === 'closed') {
      res.status(403).json({
        error: 'This room has been permanently closed. Meetings are unavailable.',
      });
      return;
    }

    const initialMicEnabled =
      typeof req.body?.micEnabled === 'boolean' ? req.body.micEnabled : true;
    const initialCameraEnabled =
      typeof req.body?.cameraEnabled === 'boolean' ? req.body.cameraEnabled : false;

    const meetingRoomName = buildMeetingRoomName(room.code);
    const identity = buildParticipantIdentity(room.code, member.id);

    const txResult = await db.transaction(async (tx) => {
      // Lock the room row to serialize concurrent joins safely and enforce the 10-seat cap
      const lockedRoom = await tx.execute(
        sql`SELECT id, status FROM rooms WHERE id = ${room.id} FOR UPDATE`,
      );
      const roomRow = lockedRoom.rows[0] as { id: number; status: string } | undefined;
      if (!roomRow || roomRow.status === 'closed') {
        return {
          errorStatus: 403 as const,
          errorMsg: 'This room has been permanently closed and meetings cannot be joined.',
        };
      }

      let [meeting] = await tx
        .select()
        .from(dugoutMeetings)
        .where(eq(dugoutMeetings.roomId, room.id))
        .for('update')
        .limit(1);

      if (!meeting) {
        [meeting] = await tx
          .insert(dugoutMeetings)
          .values({
            roomId: room.id,
            livekitRoomName: meetingRoomName,
            status: 'idle',
          })
          .returning();
      }

      const cutoff = new Date(Date.now() - MEETING_STALE_TIMEOUT_MS);
      const staleRemoved = await tx
        .delete(dugoutMeetingParticipants)
        .where(
          and(
            eq(dugoutMeetingParticipants.meetingId, meeting.id),
            lt(dugoutMeetingParticipants.lastHeartbeatAt, cutoff),
          ),
        )
        .returning({ memberId: dugoutMeetingParticipants.memberId });

      const currentRows = await tx
        .select()
        .from(dugoutMeetingParticipants)
        .where(eq(dugoutMeetingParticipants.meetingId, meeting.id))
        .orderBy(asc(dugoutMeetingParticipants.seatNumber));

      const existingSelf = currentRows.find((p) => p.memberId === member.id);
      const now = new Date();
      let assignedSeat: number;
      let startedNow = false;

      if (existingSelf) {
        // Browser refresh / reconnect: reuse existing seat cleanly with no duplicate row
        assignedSeat = existingSelf.seatNumber;
        await tx
          .update(dugoutMeetingParticipants)
          .set({
            identity,
            isMicEnabled: initialMicEnabled,
            isCameraEnabled: initialCameraEnabled,
            isScreenSharing: false,
            connectionStatus: 'connecting',
            lastHeartbeatAt: now,
          })
          .where(eq(dugoutMeetingParticipants.id, existingSelf.id));
      } else {
        if (currentRows.length >= MAX_MEETING_PARTICIPANTS) {
          return {
            errorStatus: 409 as const,
            errorMsg: `Dugout meeting is full (${MAX_MEETING_PARTICIPANTS} of ${MAX_MEETING_PARTICIPANTS} seats occupied).`,
          };
        }
        const openSeat = findLowestOpenSeat(currentRows.map((p) => p.seatNumber));
        if (!openSeat) {
          return {
            errorStatus: 409 as const,
            errorMsg: `Dugout meeting is full (${MAX_MEETING_PARTICIPANTS} of ${MAX_MEETING_PARTICIPANTS} seats occupied).`,
          };
        }
        assignedSeat = openSeat;
        await tx.insert(dugoutMeetingParticipants).values({
          meetingId: meeting.id,
          roomId: room.id,
          memberId: member.id,
          identity,
          seatNumber: assignedSeat,
          isMicEnabled: initialMicEnabled,
          isCameraEnabled: initialCameraEnabled,
          isScreenSharing: false,
          connectionStatus: 'connecting',
          joinedAt: now,
          lastHeartbeatAt: now,
        });
      }

      if (meeting.status !== 'active') {
        startedNow = true;
        [meeting] = await tx
          .update(dugoutMeetings)
          .set({
            status: 'active',
            startedByMemberId: member.id,
            startedAt: now,
            endedAt: null,
            endedBy: null,
            activePresenterMemberId: null,
            updatedAt: now,
          })
          .where(eq(dugoutMeetings.id, meeting.id))
          .returning();
      } else {
        const staleIds = new Set(staleRemoved.map((s) => s.memberId));
        const clearPresenter =
          meeting.activePresenterMemberId &&
          (staleIds.has(meeting.activePresenterMemberId) ||
            meeting.activePresenterMemberId === member.id);
        [meeting] = await tx
          .update(dugoutMeetings)
          .set({
            updatedAt: now,
            ...(clearPresenter ? { activePresenterMemberId: null } : {}),
          })
          .where(eq(dugoutMeetings.id, meeting.id))
          .returning();
      }

      let activeSessionId: number | null = null;
      if (startedNow) {
        const [newSession] = await tx
          .insert(meetingSessions)
          .values({
            meetingId: meeting.id,
            roomId: room.id,
            startedByMemberId: member.id,
            startedAt: now,
            peakParticipants: currentRows.length + (existingSelf ? 0 : 1),
            totalJoins: 1,
          })
          .returning({ id: meetingSessions.id });
        activeSessionId = newSession.id;
      } else {
        const [openSession] = await tx
          .select()
          .from(meetingSessions)
          .where(and(eq(meetingSessions.meetingId, meeting.id), isNull(meetingSessions.endedAt)))
          .orderBy(desc(meetingSessions.startedAt))
          .limit(1);
        const liveCount = currentRows.length + (existingSelf ? 0 : 1);
        if (openSession) {
          activeSessionId = openSession.id;
          await tx
            .update(meetingSessions)
            .set({
              peakParticipants: Math.max(openSession.peakParticipants, liveCount),
              totalJoins: existingSelf ? openSession.totalJoins : openSession.totalJoins + 1,
            })
            .where(eq(meetingSessions.id, openSession.id));
        } else {
          const [createdSession] = await tx
            .insert(meetingSessions)
            .values({
              meetingId: meeting.id,
              roomId: room.id,
              startedByMemberId: meeting.startedByMemberId ?? member.id,
              startedAt: meeting.startedAt ?? now,
              peakParticipants: Math.max(1, liveCount),
              totalJoins: Math.max(1, liveCount),
            })
            .returning({ id: meetingSessions.id });
          activeSessionId = createdSession.id;
        }
      }

      if (!existingSelf) {
        await tx.update(rooms).set({ lastActivityAt: now, updatedAt: now }).where(eq(rooms.id, room.id));
        await tx.insert(roomActivities).values({
          roomId: room.id,
          memberId: member.id,
          actorName: member.displayName,
          actionType: startedNow ? 'meeting_started' : 'meeting_joined',
          summary: startedNow
            ? `${member.displayName} started a Dugout meeting (Seat ${String(assignedSeat).padStart(2, '0')})`
            : `${member.displayName} took Seat ${String(assignedSeat).padStart(2, '0')} in the Dugout meeting`,
        });

        await recordAnalyticsEvent({
          tx,
          req,
          roomId: room.id,
          roomCode: room.code,
          eventType: startedNow ? 'meeting_started' : 'meeting_joined',
          path: `/room/${room.code}/meet`,
          metadata: { seatNumber: assignedSeat, sessionId: activeSessionId },
        });
      }

      return {
        meeting,
        seatNumber: assignedSeat,
        meetingRoomName,
        identity,
        startedNow,
        staleRemovedIds: staleRemoved.map((s) => s.memberId),
      } as const;
    });

    if ('errorStatus' in txResult && typeof txResult.errorStatus === 'number') {
      res.status(txResult.errorStatus).json({ error: txResult.errorMsg });
      return;
    }

    for (const staleId of txResult.staleRemovedIds) {
      evictMeetingMember(room.code, staleId);
      broadcastToRoom(room.code, 'rtc:peer-left', { memberId: staleId });
    }

    const participants = await loadMeetingParticipants(txResult.meeting.id);
    const { iceServers, turnConfigured, ttlSeconds } = buildIceServersForMember(member.id);

    broadcastToRoom(room.code, 'meeting:updated', {
      status: txResult.meeting.status,
      participantCount: participants.length,
      activePresenterMemberId: txResult.meeting.activePresenterMemberId,
    });

    res.json({
      livekitRoomName: txResult.meetingRoomName,
      seatNumber: txResult.seatNumber,
      identity: txResult.identity,
      meeting: txResult.meeting,
      participants,
      iceServers,
      turnConfigured,
      iceTtlSeconds: ttlSeconds,
    });
  } catch (error) {
    console.error('Join WebRTC meeting error:', error);
    res.status(500).json({ error: 'Unable to join the Dugout meeting.' });
  }
});

// POST /api/rooms/:code/meeting/heartbeat - Sync seat media state and keep seat reserved
router.post('/heartbeat', requireRoomMember, async (req: RoomMemberRequest, res) => {
  try {
    const { room, member } = req.roomContext!;
    if (room.status === 'closed') {
      res.status(403).json({ error: 'Room is permanently closed.' });
      return;
    }

    const result = await db.transaction(async (tx) => {
      const [meeting] = await tx
        .select()
        .from(dugoutMeetings)
        .where(eq(dugoutMeetings.roomId, room.id))
        .for('update')
        .limit(1);

      if (!meeting) return { notFound: true as const };

      const updates: Partial<typeof dugoutMeetingParticipants.$inferInsert> = {
        lastHeartbeatAt: new Date(),
      };
      if (typeof req.body?.isMicEnabled === 'boolean') {
        updates.isMicEnabled = req.body.isMicEnabled;
      }
      if (typeof req.body?.isCameraEnabled === 'boolean') {
        updates.isCameraEnabled = req.body.isCameraEnabled;
      }
      if (typeof req.body?.isScreenSharing === 'boolean') {
        updates.isScreenSharing = req.body.isScreenSharing;
      }
      if (
        req.body?.connectionStatus === 'connecting' ||
        req.body?.connectionStatus === 'connected' ||
        req.body?.connectionStatus === 'reconnecting'
      ) {
        updates.connectionStatus = req.body.connectionStatus;
      }

      const [previousSelf] = await tx
        .select({ connectionStatus: dugoutMeetingParticipants.connectionStatus })
        .from(dugoutMeetingParticipants)
        .where(
          and(
            eq(dugoutMeetingParticipants.meetingId, meeting.id),
            eq(dugoutMeetingParticipants.memberId, member.id),
          ),
        )
        .limit(1);

      const updatedRows = await tx
        .update(dugoutMeetingParticipants)
        .set(updates)
        .where(
          and(
            eq(dugoutMeetingParticipants.meetingId, meeting.id),
            eq(dugoutMeetingParticipants.memberId, member.id),
          ),
        )
        .returning();

      if (updatedRows.length === 0) {
        return { seatGone: true as const };
      }

      if (
        req.body?.connectionStatus === 'connected' &&
        previousSelf?.connectionStatus !== 'connected'
      ) {
        const [openSession] = await tx
          .select()
          .from(meetingSessions)
          .where(and(eq(meetingSessions.meetingId, meeting.id), isNull(meetingSessions.endedAt)))
          .orderBy(desc(meetingSessions.startedAt))
          .limit(1);
        if (openSession) {
          await tx
            .update(meetingSessions)
            .set({ connectedCount: openSession.connectedCount + 1 })
            .where(eq(meetingSessions.id, openSession.id));
        }
        await recordAnalyticsEvent({
          tx,
          req,
          roomId: room.id,
          roomCode: room.code,
          eventType: 'meeting_connected',
          path: `/room/${room.code}/meet`,
          metadata: { sessionId: openSession?.id ?? null },
        });
      }

      let presenterChanged = false;
      let nextPresenter: number | null = meeting.activePresenterMemberId;

      if (typeof req.body?.isScreenSharing === 'boolean') {
        if (req.body.isScreenSharing && meeting.activePresenterMemberId !== member.id) {
          await tx
            .update(dugoutMeetingParticipants)
            .set({ isScreenSharing: false })
            .where(
              and(
                eq(dugoutMeetingParticipants.meetingId, meeting.id),
                ne(dugoutMeetingParticipants.memberId, member.id),
              ),
            );
          await tx
            .update(dugoutMeetings)
            .set({ activePresenterMemberId: member.id, updatedAt: new Date() })
            .where(eq(dugoutMeetings.id, meeting.id));
          presenterChanged = true;
          nextPresenter = member.id;
        } else if (!req.body.isScreenSharing && meeting.activePresenterMemberId === member.id) {
          await tx
            .update(dugoutMeetings)
            .set({ activePresenterMemberId: null, updatedAt: new Date() })
            .where(eq(dugoutMeetings.id, meeting.id));
          presenterChanged = true;
          nextPresenter = null;
        }
      }

      return { ok: true as const, presenterChanged, nextPresenter };
    });

    if ('notFound' in result) {
      res.status(404).json({ error: 'Meeting not found.' });
      return;
    }
    if ('seatGone' in result) {
      res.status(404).json({ error: 'Seat is no longer active.' });
      return;
    }

    if (result.presenterChanged) {
      broadcastToRoom(room.code, 'meeting:updated', {
        activePresenterMemberId: result.nextPresenter,
      });
    }

    res.json({ ok: true });
  } catch (error) {
    console.error('Meeting heartbeat error:', error);
    res.status(500).json({ error: 'Failed to update meeting presence.' });
  }
});

// POST /api/rooms/:code/meeting/leave - Release caller's seat cleanly
router.post('/leave', requireRoomMember, async (req: RoomMemberRequest, res) => {
  try {
    const { room, member } = req.roomContext!;
    const [meeting] = await db
      .select()
      .from(dugoutMeetings)
      .where(eq(dugoutMeetings.roomId, room.id))
      .limit(1);

    evictMeetingMember(room.code, member.id);

    if (!meeting) {
      res.json({ ok: true });
      return;
    }

    await db
      .delete(dugoutMeetingParticipants)
      .where(
        and(
          eq(dugoutMeetingParticipants.meetingId, meeting.id),
          eq(dugoutMeetingParticipants.memberId, member.id),
        ),
      );

    await purgeStaleParticipantsForMeeting(meeting.id, room.code);

    const [{ value: remaining }] = await db
      .select({ value: sql<number>`count(*)::int` })
      .from(dugoutMeetingParticipants)
      .where(eq(dugoutMeetingParticipants.meetingId, meeting.id));

    const now = new Date();
    const meetingEnded = Number(remaining) === 0 && meeting.status === 'active';
    const meetingUpdates: Partial<typeof dugoutMeetings.$inferInsert> = { updatedAt: now };
    if (meeting.activePresenterMemberId === member.id) {
      meetingUpdates.activePresenterMemberId = null;
    }
    if (meetingEnded) {
      meetingUpdates.status = 'ended';
      meetingUpdates.endedAt = now;
      meetingUpdates.endedBy = `${member.displayName} (last to leave)`;
      meetingUpdates.activePresenterMemberId = null;
    }

    await db.update(dugoutMeetings).set(meetingUpdates).where(eq(dugoutMeetings.id, meeting.id));

    await recordAnalyticsEventSafe({
      req,
      roomId: room.id,
      roomCode: room.code,
      eventType: 'meeting_left',
      path: `/room/${room.code}/meet`,
      metadata: { reason: 'left' },
    });

    if (meetingEnded) {
      const [openSession] = await db
        .select()
        .from(meetingSessions)
        .where(and(eq(meetingSessions.meetingId, meeting.id), isNull(meetingSessions.endedAt)))
        .orderBy(desc(meetingSessions.startedAt))
        .limit(1);
      if (openSession) {
        const durationSec = Math.max(0, Math.round((now.getTime() - openSession.startedAt.getTime()) / 1000));
        await db
          .update(meetingSessions)
          .set({
            endedAt: now,
            endedBy: `${member.displayName} (last to leave)`,
            durationSec,
          })
          .where(eq(meetingSessions.id, openSession.id));
        await recordAnalyticsEventSafe({
          req,
          roomId: room.id,
          roomCode: room.code,
          eventType: 'meeting_ended',
          path: `/room/${room.code}/meet`,
          metadata: { reason: 'last_left', durationSec },
          idempotencyKey: `meet_end:${openSession.id}`,
        });
      }
    }

    broadcastToRoom(room.code, 'rtc:peer-left', { memberId: member.id });
    broadcastToRoom(room.code, 'meeting:updated', {
      status: Number(remaining) === 0 ? 'ended' : meeting.status,
      participantCount: Number(remaining),
    });

    res.json({ ok: true, remainingParticipants: Number(remaining) });
  } catch (error) {
    console.error('Leave meeting error:', error);
    res.status(500).json({ error: 'Failed to leave meeting.' });
  }
});

// POST /api/rooms/:code/meeting/participants/:memberId/remove - Host removes a participant from meeting
router.post(
  '/participants/:memberId/remove',
  requireRoomMember,
  async (req: RoomMemberRequest, res) => {
    try {
      const { room, member } = req.roomContext!;
      if (member.role !== 'host') {
        res.status(403).json({ error: 'Only the room host can remove meeting participants.' });
        return;
      }

      const targetMemberId = Number(req.params.memberId);
      if (!Number.isInteger(targetMemberId) || targetMemberId === member.id) {
        res.status(400).json({ error: 'Invalid participant selected.' });
        return;
      }

      const [meeting] = await db
        .select()
        .from(dugoutMeetings)
        .where(eq(dugoutMeetings.roomId, room.id))
        .limit(1);

      if (!meeting) {
        res.status(404).json({ error: 'No active meeting found.' });
        return;
      }

      const [removed] = await db
        .delete(dugoutMeetingParticipants)
        .where(
          and(
            eq(dugoutMeetingParticipants.meetingId, meeting.id),
            eq(dugoutMeetingParticipants.memberId, targetMemberId),
          ),
        )
        .returning();

      if (!removed) {
        res.status(404).json({ error: 'Participant is not seated in the meeting.' });
        return;
      }

      if (meeting.activePresenterMemberId === targetMemberId) {
        await db
          .update(dugoutMeetings)
          .set({ activePresenterMemberId: null, updatedAt: new Date() })
          .where(eq(dugoutMeetings.id, meeting.id));
      }

      evictMeetingMember(room.code, targetMemberId);
      broadcastToRoom(room.code, 'rtc:peer-left', { memberId: targetMemberId });
      broadcastToRoom(room.code, 'meeting:participant-removed', {
        memberId: targetMemberId,
        identity: removed.identity,
      });
      broadcastToRoom(room.code, 'meeting:updated', {
        reason: 'participant_removed',
        memberId: targetMemberId,
      });

      res.json({ ok: true });
    } catch (error) {
      console.error('Remove meeting participant error:', error);
      res.status(500).json({ error: 'Failed to remove participant from meeting.' });
    }
  },
);

// POST /api/rooms/:code/meeting/end - Host ends the meeting (never deletes Dugout or IPL data)
router.post('/end', requireRoomMember, async (req: RoomMemberRequest, res) => {
  try {
    const { room, member } = req.roomContext!;
    if (member.role !== 'host') {
      res.status(403).json({ error: 'Only the room host can end the meeting.' });
      return;
    }

    const [meeting] = await db
      .select()
      .from(dugoutMeetings)
      .where(eq(dugoutMeetings.roomId, room.id))
      .limit(1);

    if (!meeting) {
      res.json({ ok: true });
      return;
    }

    const now = new Date();
    await db.transaction(async (tx) => {
      await tx
        .delete(dugoutMeetingParticipants)
        .where(eq(dugoutMeetingParticipants.meetingId, meeting.id));

      await tx
        .update(dugoutMeetings)
        .set({
          status: 'ended',
          endedAt: now,
          endedBy: `Host (${member.displayName})`,
          activePresenterMemberId: null,
          updatedAt: now,
        })
        .where(eq(dugoutMeetings.id, meeting.id));

      await tx.insert(roomActivities).values({
        roomId: room.id,
        memberId: member.id,
        actorName: member.displayName,
        actionType: 'meeting_ended',
        summary: `${member.displayName} ended the Dugout meeting`,
      });

      const [openSession] = await tx
        .select()
        .from(meetingSessions)
        .where(and(eq(meetingSessions.meetingId, meeting.id), isNull(meetingSessions.endedAt)))
        .orderBy(desc(meetingSessions.startedAt))
        .limit(1);
      const durationSec = openSession
        ? Math.max(0, Math.round((now.getTime() - openSession.startedAt.getTime()) / 1000))
        : null;
      if (openSession) {
        await tx
          .update(meetingSessions)
          .set({ endedAt: now, endedBy: `Host (${member.displayName})`, durationSec })
          .where(eq(meetingSessions.id, openSession.id));
      }

      await recordAnalyticsEvent({
        tx,
        req,
        roomId: room.id,
        roomCode: room.code,
        eventType: 'meeting_ended',
        path: `/room/${room.code}/meet`,
        metadata: { reason: 'host_ended', durationSec },
        idempotencyKey: openSession ? `meet_end:${openSession.id}` : null,
      });

      await tx.update(rooms).set({ lastActivityAt: now, updatedAt: now }).where(eq(rooms.id, room.id));
    });

    clearMeetingRoom(room.code);
    broadcastToRoom(room.code, 'meeting:ended', {
      endedBy: `Host (${member.displayName})`,
      endedAt: now.toISOString(),
    });

    res.json({ ok: true });
  } catch (error) {
    console.error('End meeting error:', error);
    res.status(500).json({ error: 'Failed to end Dugout meeting.' });
  }
});

export default router;
