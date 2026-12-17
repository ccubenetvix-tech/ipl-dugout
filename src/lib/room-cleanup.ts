import fs from 'fs/promises';
import path from 'path';
import { and, eq, inArray } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { roomActivities, roomChatMessages, rooms } from '../db/schema.ts';

export const AUDIO_STORAGE_ROOT = path.resolve(process.cwd(), 'storage', 'room-audio');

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

    if (existing.status === 'closed') {
      return {
        notFound: false as const,
        alreadyClosed: true as const,
        room: existing,
        filenames,
      };
    }

    const now = new Date();
    const [updated] = await tx
      .update(rooms)
      .set({
        status: 'closed',
        closedAt: now,
        closedBy: params.closedByLabel.slice(0, 120),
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

    return {
      notFound: false as const,
      alreadyClosed: false as const,
      room: updated,
      filenames,
    };
  });

  if (!txResult.notFound) {
    await deleteFilesAndDirWithRetry(txResult.room.id, txResult.filenames);
  }

  return txResult;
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
