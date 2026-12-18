import crypto from 'crypto';
import type { NextFunction, Request, Response } from 'express';
import type { DecodedIdToken } from 'firebase-admin/auth';
import { eq } from 'drizzle-orm';
import { adminAuth } from '../lib/firebase-admin.ts';
import { db } from '../db/index.ts';
import { adminRoles, roomMembers, rooms, users } from '../db/schema.ts';

export interface AuthRequest extends Request {
  user?: DecodedIdToken;
  adminRole?: string;
}

export interface RoomMemberRequest extends Request {
  roomContext?: {
    room: typeof rooms.$inferSelect;
    member: typeof roomMembers.$inferSelect;
  };
}

export const ROOM_COOKIE_NAME = 'dugout_room_session';

export function hashSessionToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

export function generateSessionToken(): string {
  return crypto.randomBytes(32).toString('hex');
}

export function getCookieOptions() {
  return {
    httpOnly: true,
    secure: true,
    sameSite: 'none' as const,
    partitioned: true,
    path: '/',
    maxAge: 1000 * 60 * 60 * 24 * 30, // 30 days
  };
}

export function parseCookie(cookieHeader: string | undefined, name: string): string | null {
  if (!cookieHeader) return null;
  const parts = cookieHeader.split(';');
  for (const part of parts) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const k = part.slice(0, idx).trim();
    if (k === name) {
      return decodeURIComponent(part.slice(idx + 1).trim());
    }
  }
  return null;
}

export function verifyCsrfOrigin(req: Request): boolean {
  if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') {
    return true;
  }
  const hasCustomHeader = req.headers['x-requested-with'] === 'IPLDugout2027';
  const origin = req.headers.origin;
  const host = (req.headers['x-forwarded-host'] as string) || req.headers.host || '';
  if (origin) {
    try {
      const originHost = new URL(origin).host;
      if (originHost === host || hasCustomHeader) {
        return true;
      }
    } catch {
      return false;
    }
  }
  return hasCustomHeader;
}

export const requireAdmin = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Unauthorized: Admin authentication required' });
    return;
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    res.status(401).json({ error: 'Unauthorized: Empty token' });
    return;
  }

  try {
    const decoded = await adminAuth.verifyIdToken(token);
    req.user = decoded;

    const email = (decoded.email ?? '').toLowerCase();
    if (!email || decoded.email_verified === false) {
      res.status(403).json({ error: 'Forbidden: Verified email required for admin access' });
      return;
    }

    // Sync user record atomically
    const now = new Date();
    await db
      .insert(users)
      .values({
        uid: decoded.uid,
        email,
        displayName: decoded.name ?? email.split('@')[0],
        lastActiveAt: now,
      })
      .onConflictDoUpdate({
        target: users.uid,
        set: { email, displayName: decoded.name ?? email.split('@')[0], lastActiveAt: now },
      });

    // Check explicit admin_roles table
    const [adminRow] = await db
      .select()
      .from(adminRoles)
      .where(eq(adminRoles.email, email))
      .limit(1);

    // Optional override via server-side ADMIN_EMAIL env var
    const envAdminEmail = (process.env['ADMIN_EMAIL'] ?? '').trim().toLowerCase();
    const isEnvAdmin = Boolean(envAdminEmail && email === envAdminEmail);

    if (!adminRow && !isEnvAdmin) {
      res.status(403).json({ error: 'Forbidden: This account is not authorized as an administrator.' });
      return;
    }

    if (adminRow && !adminRow.uid) {
      await db
        .update(adminRoles)
        .set({ uid: decoded.uid })
        .where(eq(adminRoles.id, adminRow.id));
    }

    req.adminRole = adminRow?.role ?? 'super_admin';
    next();
  } catch (error) {
    console.error('Admin verification error:', error);
    res.status(401).json({ error: 'Unauthorized: Invalid or expired token' });
  }
};

export const requireRoomMember = async (
  req: RoomMemberRequest,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  if (!verifyCsrfOrigin(req)) {
    res.status(403).json({ error: 'Forbidden: Invalid request origin' });
    return;
  }

  const rawToken = parseCookie(req.headers.cookie, ROOM_COOKIE_NAME);
  if (!rawToken) {
    res.status(401).json({ error: 'No active room session. Please join or create a room.' });
    return;
  }

  const tokenHash = hashSessionToken(rawToken);
  const roomCode = (req.params.code ?? req.body?.roomCode ?? '').toString().toUpperCase().trim();

  try {
    const [member] = await db
      .select()
      .from(roomMembers)
      .where(eq(roomMembers.sessionTokenHash, tokenHash))
      .limit(1);

    if (!member || !member.isActive) {
      res.status(401).json({ error: 'Your room membership is no longer active.' });
      return;
    }

    const [room] = await db
      .select()
      .from(rooms)
      .where(eq(rooms.id, member.roomId))
      .limit(1);

    if (!room) {
      res.status(404).json({ error: 'Room not found.' });
      return;
    }

    if (roomCode && room.code !== roomCode) {
      res.status(403).json({ error: 'Session belongs to a different room.' });
      return;
    }

    if (room.status === 'closed' && req.method !== 'GET') {
      res.status(403).json({
        error: 'This room is permanently closed and cannot be modified. Create a new room to play again.',
      });
      return;
    }

    req.roomContext = { room, member };
    next();
  } catch (error) {
    console.error('Room auth middleware error:', error);
    res.status(500).json({ error: 'Failed to verify room session' });
  }
};
