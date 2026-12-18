import fs from 'fs/promises';
import path from 'path';
import { and, desc, eq, inArray, isNull, lt } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  dugoutMeetingParticipants,
  dugoutMeetings,
  meetingSessions,
  roomActivities,
  roomChatMessages,
  rooms,
} from '../db/schema.ts';
import { recordAnalyticsEvent, recordAnalyticsEventSafe } from './analytics-tracker.ts';

export const AUDIO_STORAGE_ROOT = path.resolve(process.cwd(), 'storage', 'room-audio');
export const MEETING_STALE_TIMEOUT_MS = 60_000;

type StaleParticipantCallback = (events: { roomCode: string; memberId: number; ended: boolean }[]) => void;
let onStaleParticipantsRemoved: StaleParticipantCallback = () => {};

export function registerStaleMeetingHook(fn: StaleParticipantCallback) {
  onStaleParticipantsRemoved = fn;
}

const pendingRetryRoomIds = new Set<number>();

export function resolveRoomAudioDir(roomId: number): string {
  if (!Number.isInteger(roomId) || roomId <= 0) {
    throw new Error('Invalid room id for audio storage');
  }
  const dir = path.resolve(AUDIO_STORAGE_ROOT, String(roomId));
  if (!dir.startsWith(AUDIO_STORAGE_ROOT + path.sep)) {
    throw new Error('Invalid audio directory path');
  }
  return dir;
}

export function resolveRoomAudioFile(roomId: number, filename: string): string {
  const safeName = path.basename(filename);
  if (!safeName || safeName !== filename || safeName.includes('..')) {
    throw new Error('Invalid audio filename');
  }
  const roomDir = resolveRoomAudioDir(roomId);
  const fullPath = path.resolve(roomDir, safeName);
  if (!fullPath.startsWith(roomDir + path.sep)) {
    throw new Error('Path traversal rejected');
  }
  return fullPath;
}

async function deleteFilesAndDirWithRetry(roomId: number, filenames: string[]): Promise<boolean> {
  const maxAttempts = 3;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      for (const name of filenames) {
        if (!name) continue;
        try {
          const filePath = resolveRoomAudioFile(roomId, name);
          await fs.rm(filePath, { force: true });
        } catch (err) {
          console.error(`Failed deleting audio file ${name} for room ${roomId}:`, err);
        }
      }
      const roomDir = resolveRoomAudioDir(roomId);
      await fs.rm(roomDir, { recursive: true, force: true });
      pendingRetryRoomIds.delete(roomId);
      return true;
    } catch (error) {
      console.error(`Audio cleanup attempt ${attempt}/${maxAttempts} failed for room ${roomId}:`, error);
      if (attempt < maxAttempts) {
        await new Promise((r) => setTimeout(r, 150 * Math.pow(3, attempt - 1)));
      }
    }
  }
  pendingRetryRoomIds.add(roomId);
  return false;
}

export interface PermanentlyCloseRoomParams {
  roomCode: string;
  closedByLabel: string;
  actorMemberId?: number | null;
  actorName: string;
  actionType: 'room_closed' | 'admin_closed';
  summary: string;
}

export async function permanentlyCloseRoom(params: PermanentlyCloseRoomParams) {
  const normalizedCode = params.roomCode.toUpperCase().trim();

  const txResult = await db.transaction(async (tx) => {
    const [existing] = await tx
      .select()
      .from(rooms)
      .where(eq(rooms.code, normalizedCode))
      .for('update')
      .limit(1);

    if (!existing) {
      return { notFound: true as const };
    }

    const audioRows = await tx
      .select({ audioFilename: roomChatMessages.audioFilename })
      .from(roomChatMessages)
      .where(eq(roomChatMessages.roomId, existing.id));

    const filenames = audioRows
      .map((r) => r.audioFilename)
      .filter((n): n is string => Boolean(n));

    // Always delete any room chat messages immediately
    await tx.delete(roomChatMessages).where(eq(roomChatMessages.roomId, existing.id));

    // Also end any active Dugout meeting & release all seats
    const [meetingRow] = await tx
      .select({ id: dugoutMeetings.id, livekitRoomName: dugoutMeetings.livekitRoomName })
      .from(dugoutMeetings)
      .where(eq(dugoutMeetings.roomId, existing.id))
      .limit(1);

    let livekitRoomName: string | null = null;
    const now = new Date();
    if (meetingRow) {
      livekitRoomName = meetingRow.livekitRoomName;
      await tx
        .delete(dugoutMeetingParticipants)
        .where(eq(dugoutMeetingParticipants.meetingId, meetingRow.id));
      await tx
        .update(dugoutMeetings)
        .set({
          status: 'ended',
          endedAt: now,
          endedBy: params.closedByLabel.slice(0, 120),
          activePresenterMemberId: null,
          updatedAt: now,
        })
        .where(eq(dugoutMeetings.id, meetingRow.id));

      const [openSession] = await tx
        .select()
        .from(meetingSessions)
        .where(and(eq(meetingSessions.meetingId, meetingRow.id), isNull(meetingSessions.endedAt)))
        .orderBy(desc(meetingSessions.startedAt))
        .limit(1);
      if (openSession) {
        const durationSec = Math.max(0, Math.round((now.getTime() - openSession.startedAt.getTime()) / 1000));
        await tx
          .update(meetingSessions)
          .set({ endedAt: now, endedBy: params.closedByLabel.slice(0, 120), durationSec })
          .where(eq(meetingSessions.id, openSession.id));
        await recordAnalyticsEvent({
          tx,
          visitorId: 'system',
          roomId: existing.id,
          roomCode: existing.code,
          eventType: 'meeting_ended',
          path: `/room/${existing.code}/meet`,
          metadata: { reason: 'room_closed', durationSec },
          idempotencyKey: `meet_end:${openSession.id}`,
        });
      }
    }

    if (existing.status === 'closed') {
      return {
        notFound: false as const,
        alreadyClosed: true as const,
        room: existing,
        filenames,
        livekitRoomName,
      };
    }

    const [updated] = await tx
      .update(rooms)
      .set({
        status: 'closed',
        closedAt: now,
        closedBy: params.closedByLabel.slice(0, 120),
        lastActivityAt: now,
        updatedAt: now,
      })
      .where(eq(rooms.id, existing.id))
      .returning();

    await tx.insert(roomActivities).values({
      roomId: existing.id,
      memberId: params.actorMemberId ?? null,
      actorName: params.actorName.slice(0, 40),
      actionType: params.actionType,
      summary: params.summary.slice(0, 200),
    });

    await recordAnalyticsEvent({
      tx,
      visitorId: params.actorMemberId ? `member_${params.actorMemberId}` : 'admin',
      roomId: existing.id,
      roomCode: existing.code,
      eventType: 'room_close',
      path: `/room/${existing.code}`,
      metadata: { closedBy: params.actionType },
      idempotencyKey: `room_close:${existing.id}`,
    });

    return {
      notFound: false as const,
      alreadyClosed: false as const,
      room: updated,
      filenames,
      livekitRoomName,
    };
  });

  if (!txResult.notFound) {
    await deleteFilesAndDirWithRetry(txResult.room.id, txResult.filenames);
  }

  return txResult;
}

export async function cleanupRoomMeeting(
  roomId: number,
  endedBy = 'System cleanup',
): Promise<void> {
  const [meeting] = await db
    .select({ id: dugoutMeetings.id, livekitRoomName: dugoutMeetings.livekitRoomName })
    .from(dugoutMeetings)
    .where(eq(dugoutMeetings.roomId, roomId))
    .limit(1);

  if (!meeting) return;

  const now = new Date();
  await db
    .delete(dugoutMeetingParticipants)
    .where(eq(dugoutMeetingParticipants.meetingId, meeting.id));
  await db
    .update(dugoutMeetings)
    .set({
      status: 'ended',
      endedAt: now,
      endedBy: endedBy.slice(0, 120),
      activePresenterMemberId: null,
      updatedAt: now,
    })
    .where(eq(dugoutMeetings.id, meeting.id));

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
      .set({ endedAt: now, endedBy: endedBy.slice(0, 120), durationSec })
      .where(eq(meetingSessions.id, openSession.id));
  }
}

export async function sweepStaleMeetingParticipants(): Promise<void> {
  try {
    const cutoff = new Date(Date.now() - MEETING_STALE_TIMEOUT_MS);
    const removed = await db
      .delete(dugoutMeetingParticipants)
      .where(lt(dugoutMeetingParticipants.lastHeartbeatAt, cutoff))
      .returning({
        meetingId: dugoutMeetingParticipants.meetingId,
        roomId: dugoutMeetingParticipants.roomId,
        memberId: dugoutMeetingParticipants.memberId,
      });

    const affectedMeetingIds = new Set(removed.map((r) => r.meetingId));
    if (affectedMeetingIds.size === 0) return;

    const events: { roomCode: string; memberId: number; ended: boolean }[] = [];

    for (const meetingId of affectedMeetingIds) {
      const removedForMeeting = removed.filter((r) => r.meetingId === meetingId);
      const removedMembers = new Set(removedForMeeting.map((r) => r.memberId));
      const [meeting] = await db
        .select()
        .from(dugoutMeetings)
        .where(eq(dugoutMeetings.id, meetingId))
        .limit(1);
      if (!meeting) continue;

      const [roomRow] = await db
        .select({ code: rooms.code })
        .from(rooms)
        .where(eq(rooms.id, meeting.roomId))
        .limit(1);

      const remaining = await db
        .select({ id: dugoutMeetingParticipants.id })
        .from(dugoutMeetingParticipants)
        .where(eq(dugoutMeetingParticipants.meetingId, meetingId));

      const now = new Date();
      const ended = remaining.length === 0 && meeting.status === 'active';
      const updates: Partial<typeof dugoutMeetings.$inferInsert> = { updatedAt: now };
      if (meeting.activePresenterMemberId && removedMembers.has(meeting.activePresenterMemberId)) {
        updates.activePresenterMemberId = null;
      }
      if (ended) {
        updates.status = 'ended';
        updates.endedAt = now;
        updates.endedBy = 'Session timeout';
        updates.activePresenterMemberId = null;
      }

      await db.update(dugoutMeetings).set(updates).where(eq(dugoutMeetings.id, meetingId));

      if (ended) {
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
            .set({ endedAt: now, endedBy: 'Session timeout', durationSec })
            .where(eq(meetingSessions.id, openSession.id));
          await recordAnalyticsEventSafe({
            visitorId: 'system',
            roomId: meeting.roomId,
            roomCode: roomRow?.code ?? null,
            eventType: 'meeting_ended',
            path: `/room/${roomRow?.code ?? ''}/meet`,
            metadata: { reason: 'timeout', durationSec },
            idempotencyKey: `meet_end:${openSession.id}`,
          });
        }
      }

      if (roomRow) {
        for (const rm of removedForMeeting) {
          events.push({ roomCode: roomRow.code, memberId: rm.memberId, ended });
          await recordAnalyticsEventSafe({
            visitorId: `member_${rm.memberId}`,
            roomId: meeting.roomId,
            roomCode: roomRow.code,
            eventType: 'meeting_left',
            path: `/room/${roomRow.code}/meet`,
            metadata: { reason: 'timeout' },
          });
        }
      }
    }

    if (events.length > 0) {
      onStaleParticipantsRemoved(events);
    }
  } catch (error) {
    console.error('Sweep stale meeting participants error:', error);
  }
}

export async function sweepClosedRoomAudio(): Promise<void> {
  try {
    // 1. Delete any lingering chat DB records for closed rooms
    const closedRooms = await db
      .select({ id: rooms.id })
      .from(rooms)
      .where(eq(rooms.status, 'closed'));

    const closedIds = closedRooms.map((r) => r.id);
    if (closedIds.length > 0) {
      await db.delete(roomChatMessages).where(inArray(roomChatMessages.roomId, closedIds));
      await db
        .delete(dugoutMeetingParticipants)
        .where(inArray(dugoutMeetingParticipants.roomId, closedIds));
    }

    // 2. Delete any pending retry or orphaned disk directories for closed/deleted rooms
    const closedSet = new Set(closedIds);
    for (const rid of Array.from(pendingRetryRoomIds)) {
      await deleteFilesAndDirWithRetry(rid, []);
    }

    let entries: string[] = [];
    try {
      entries = await fs.readdir(AUDIO_STORAGE_ROOT);
    } catch {
      return; // Storage root not created yet
    }

    const activeRooms = await db
      .select({ id: rooms.id })
      .from(rooms)
      .where(and(eq(rooms.status, 'active')));
    const lockedRooms = await db
      .select({ id: rooms.id })
      .from(rooms)
      .where(and(eq(rooms.status, 'locked')));
    const liveIds = new Set([...activeRooms, ...lockedRooms].map((r) => r.id));

    for (const entry of entries) {
      const parsedId = Number(entry);
      if (!Number.isInteger(parsedId) || closedSet.has(parsedId) || !liveIds.has(parsedId)) {
        try {
          const targetDir = resolveRoomAudioDir(parsedId);
          await fs.rm(targetDir, { recursive: true, force: true });
        } catch {
          // ignore non-numeric entries safely
        }
      }
    }
  } catch (error) {
    console.error('Sweep closed room audio error:', error);
  }
}
