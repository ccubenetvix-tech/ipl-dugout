import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import express from 'express';
import dotenv from 'dotenv';
import { WebSocketServer, WebSocket } from 'ws';
import { and, eq } from 'drizzle-orm';
import iplRouter from './src/routes/ipl.ts';
import roomsRouter, { registerRoomRealtimeHooks } from './src/routes/rooms.ts';
import { registerMeetingControlHooks } from './src/routes/meetings.ts';
import adminRouter, {
  registerAdminRealtimeMetrics,
  registerAdminRoomCloseHook,
} from './src/routes/admin.ts';
import analyticsRouter from './src/routes/analytics.ts';
import { db } from './src/db/index.ts';
import {
  dugoutMeetingParticipants,
  dugoutMeetings,
  roomMembers,
  rooms,
} from './src/db/schema.ts';
import {
  registerStaleMeetingHook,
  sweepClosedRoomAudio,
  sweepStaleMeetingParticipants,
} from './src/lib/room-cleanup.ts';
import { hashSessionToken, parseCookie, ROOM_COOKIE_NAME } from './src/middleware/auth.ts';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
app.set('trust proxy', 1);
app.use(express.json({ limit: '1mb' }));

// API routes
app.get('/api/health', (_req, res) => {
  res.json({ ok: true, service: 'wicketverse' });
});

app.use('/api/ipl', iplRouter);
app.use('/api/rooms', roomsRouter);
app.use('/api/admin', adminRouter);
app.use('/api/analytics', analyticsRouter);

const server = http.createServer(app);

// WebSocket server for real-time room presence, chat, and native WebRTC signaling on /ws
const MAX_WS_PAYLOAD_BYTES = 64 * 1024;
const MAX_SDP_LENGTH = 32 * 1024;
const MAX_ICE_CANDIDATE_LENGTH = 2 * 1024;
const SIGNAL_WINDOW_MS = 2000;
const MAX_SIGNALS_PER_WINDOW = 120;
const MAX_REACTIONS_PER_WINDOW = 6;

interface RoomSocketClient {
  ws: WebSocket;
  roomCode: string;
  memberId: number;
  isAlive: boolean;
  signalTimes: number[];
  reactionTimes: number[];
}

interface SeatedSocketInfo {
  client: RoomSocketClient;
  memberId: number;
  displayName: string;
  initials: string;
  role: 'host' | 'member';
  seatNumber: number;
  identity: string;
  isMicEnabled: boolean;
  isCameraEnabled: boolean;
  isScreenSharing: boolean;
  cameraTrackId: string | null;
  screenTrackId: string | null;
}

const roomSockets = new Map<string, Set<RoomSocketClient>>();
// Strict 1 active meeting socket per (roomCode, memberId) to prevent duplicate peer connections/glare
const activeMeetingSockets = new Map<string, Map<number, SeatedSocketInfo>>();
let peakConcurrentUsers = 0;

function getCurrentTotalSockets(): number {
  let total = 0;
  for (const set of roomSockets.values()) {
    total += set.size;
  }
  return total;
}

function sendJson(ws: WebSocket, data: unknown) {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(data));
  }
}

function broadcastRoomEvent(roomCode: string, event: string, payload: unknown) {
  const clients = roomSockets.get(roomCode);
  if (!clients) return;
  const msg = JSON.stringify({ event, payload });
  for (const c of clients) {
    if (c.ws.readyState === WebSocket.OPEN) {
      c.ws.send(msg);
    }
  }
}

function broadcastToSeated(
  roomCode: string,
  event: string,
  payload: unknown,
  excludeMemberId?: number,
) {
  const seated = activeMeetingSockets.get(roomCode);
  if (!seated) return;
  const msg = JSON.stringify({ event, payload });
  for (const [mId, info] of seated.entries()) {
    if (excludeMemberId !== undefined && mId === excludeMemberId) continue;
    if (info.client.ws.readyState === WebSocket.OPEN) {
      info.client.ws.send(msg);
    }
  }
}

function getOnlineMemberIds(roomCode: string): Set<number> {
  const ids = new Set<number>();
  const clients = roomSockets.get(roomCode);
  if (!clients) return ids;
  for (const c of clients) {
    ids.add(c.memberId);
  }
  return ids;
}

function evictMeetingMember(roomCode: string, memberId: number, notifyLeft = false) {
  const seated = activeMeetingSockets.get(roomCode);
  if (!seated) return;
  const existed = seated.delete(memberId);
  if (seated.size === 0) {
    activeMeetingSockets.delete(roomCode);
  }
  if (existed && notifyLeft) {
    broadcastToSeated(roomCode, 'rtc:peer-left', { memberId });
  }
}

function clearMeetingRoom(roomCode: string) {
  activeMeetingSockets.delete(roomCode);
}

function disconnectMemberSocket(roomCode: string, memberId: number) {
  evictMeetingMember(roomCode, memberId, true);
  const clients = roomSockets.get(roomCode);
  if (!clients) return;
  for (const c of clients) {
    if (c.memberId === memberId) {
      sendJson(c.ws, { event: 'member:removed', payload: { roomCode } });
      c.ws.close(4001, 'Removed from room');
    }
  }
}

function closeRoomSockets(roomCode: string) {
  clearMeetingRoom(roomCode);
  const clients = roomSockets.get(roomCode);
  if (!clients) return;
  for (const c of Array.from(clients)) {
    sendJson(c.ws, { event: 'room:closed', payload: { roomCode } });
    c.ws.close(4003, 'Room permanently closed');
  }
  roomSockets.delete(roomCode);
}

function allowRate(bucket: number[], maxCount: number): boolean {
  const now = Date.now();
  while (bucket.length > 0 && now - bucket[0] > SIGNAL_WINDOW_MS) {
    bucket.shift();
  }
  if (bucket.length >= maxCount) return false;
  bucket.push(now);
  return true;
}

function sanitizeTrackId(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 128) return null;
  return trimmed;
}

function validateSdpPayload(
  expectedType: 'offer' | 'answer',
  raw: unknown,
): { type: 'offer' | 'answer'; sdp: string } | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  if (obj['type'] !== expectedType) return null;
  if (typeof obj['sdp'] !== 'string') return null;
  if (obj['sdp'].length === 0 || obj['sdp'].length > MAX_SDP_LENGTH) return null;
  return { type: expectedType, sdp: obj['sdp'] };
}

function validateIcePayload(raw: unknown): Record<string, unknown> | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  if (typeof obj['candidate'] !== 'string') return null;
  if (obj['candidate'].length > MAX_ICE_CANDIDATE_LENGTH) return null;
  const out: Record<string, unknown> = { candidate: obj['candidate'] };
  if (typeof obj['sdpMid'] === 'string' && obj['sdpMid'].length <= 64) {
    out['sdpMid'] = obj['sdpMid'];
  } else if (obj['sdpMid'] === null) {
    out['sdpMid'] = null;
  }
  if (typeof obj['sdpMLineIndex'] === 'number' && Number.isInteger(obj['sdpMLineIndex']) && obj['sdpMLineIndex'] >= 0 && obj['sdpMLineIndex'] <= 64) {
    out['sdpMLineIndex'] = obj['sdpMLineIndex'];
  } else if (obj['sdpMLineIndex'] === null) {
    out['sdpMLineIndex'] = null;
  }
  if (typeof obj['usernameFragment'] === 'string' && obj['usernameFragment'].length <= 128) {
    out['usernameFragment'] = obj['usernameFragment'];
  }
  return out;
}

function isAllowedWsOrigin(req: http.IncomingMessage): boolean {
  const origin = req.headers.origin;
  if (!origin) return true; // Non-browser clients still require a valid session cookie
  const host = ((req.headers['x-forwarded-host'] as string) || req.headers.host || '')
    .split(',')[0]
    .trim();
  if (!host) return false;
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

registerRoomRealtimeHooks({
  broadcast: broadcastRoomEvent,
  getOnlineIds: getOnlineMemberIds,
  disconnectMember: disconnectMemberSocket,
  closeRoomSockets,
});

registerMeetingControlHooks({
  evictMember: (roomCode, memberId) => evictMeetingMember(roomCode, memberId, false),
  clearRoom: clearMeetingRoom,
});

registerStaleMeetingHook((events) => {
  for (const evt of events) {
    evictMeetingMember(evt.roomCode, evt.memberId, true);
    broadcastRoomEvent(evt.roomCode, 'meeting:updated', {
      status: evt.ended ? 'ended' : 'active',
      reason: 'stale_timeout',
      memberId: evt.memberId,
    });
    if (evt.ended) {
      clearMeetingRoom(evt.roomCode);
      broadcastRoomEvent(evt.roomCode, 'meeting:ended', {
        endedBy: 'Session timeout',
        endedAt: new Date().toISOString(),
      });
    }
  }
});

registerAdminRealtimeMetrics(() => ({
  current: getCurrentTotalSockets(),
  peak: peakConcurrentUsers,
}));

registerAdminRoomCloseHook(closeRoomSockets);

const wss = new WebSocketServer({
  server,
  path: '/ws',
  maxPayload: MAX_WS_PAYLOAD_BYTES,
});

// Detect dead half-open mobile/Wi-Fi sockets promptly
const wsLivenessInterval = setInterval(() => {
  for (const clients of roomSockets.values()) {
    for (const c of clients) {
      if (!c.isAlive) {
        c.ws.terminate();
        continue;
      }
      c.isAlive = false;
      if (c.ws.readyState === WebSocket.OPEN) {
        c.ws.ping();
      }
    }
  }
}, 30_000);
wsLivenessInterval.unref();

wss.on('connection', async (ws, req) => {
  try {
    if (!isAllowedWsOrigin(req)) {
      ws.close(4003, 'Invalid origin');
      return;
    }

    const url = new URL(req.url ?? '/ws', 'http://localhost');
    const roomCode = (url.searchParams.get('room') ?? '').toUpperCase().trim();
    const rawToken = parseCookie(req.headers.cookie, ROOM_COOKIE_NAME);

    if (!roomCode || !rawToken) {
      ws.close(4000, 'Unauthorized');
      return;
    }

    const tokenHash = hashSessionToken(rawToken);
    const [member] = await db
      .select()
      .from(roomMembers)
      .where(eq(roomMembers.sessionTokenHash, tokenHash))
      .limit(1);

    if (!member || !member.isActive) {
      ws.close(4001, 'Invalid room session');
      return;
    }

    const [room] = await db
      .select()
      .from(rooms)
      .where(and(eq(rooms.id, member.roomId), eq(rooms.code, roomCode)))
      .limit(1);

    if (!room || room.status === 'closed') {
      ws.close(4003, 'Room unavailable');
      return;
    }

    const client: RoomSocketClient = {
      ws,
      roomCode,
      memberId: member.id,
      isAlive: true,
      signalTimes: [],
      reactionTimes: [],
    };

    ws.on('pong', () => {
      client.isAlive = true;
    });

    if (!roomSockets.has(roomCode)) {
      roomSockets.set(roomCode, new Set());
    }
    roomSockets.get(roomCode)!.add(client);

    const currentCount = getCurrentTotalSockets();
    if (currentCount > peakConcurrentUsers) {
      peakConcurrentUsers = currentCount;
    }

    await db
      .update(roomMembers)
      .set({ isOnline: true, lastSeenAt: new Date() })
      .where(eq(roomMembers.id, member.id));

    broadcastRoomEvent(roomCode, 'presence:update', {
      onlineMemberIds: Array.from(getOnlineMemberIds(roomCode)),
    });

    ws.on('message', async (raw) => {
      try {
        client.isAlive = true;
        if (!allowRate(client.signalTimes, MAX_SIGNALS_PER_WINDOW)) {
          sendJson(ws, {
            event: 'rtc:error',
            payload: { code: 'RATE_LIMITED', message: 'Too many signaling messages. Please slow down.' },
          });
          return;
        }

        const parsed = JSON.parse(raw.toString()) as Record<string, unknown>;
        const msgType = typeof parsed?.['type'] === 'string' ? parsed['type'] : '';

        if (msgType === 'ping') {
          sendJson(ws, { event: 'pong' });
          return;
        }

        if (!msgType.startsWith('rtc:')) return;

        // Verify caller is authorized to participate in this room's meeting
        if (msgType === 'rtc:join') {
          // Re-verify room & DB seat strictly on server (never trust client seatNumber/identity)
          const [freshRoom] = await db
            .select({ id: rooms.id, status: rooms.status })
            .from(rooms)
            .where(eq(rooms.id, room.id))
            .limit(1);
          if (!freshRoom || freshRoom.status === 'closed') {
            sendJson(ws, { event: 'room:closed', payload: { roomCode } });
            ws.close(4003, 'Room permanently closed');
            return;
          }

          const [seatRow] = await db
            .select({
              seatNumber: dugoutMeetingParticipants.seatNumber,
              identity: dugoutMeetingParticipants.identity,
              meetingStatus: dugoutMeetings.status,
            })
            .from(dugoutMeetingParticipants)
            .innerJoin(dugoutMeetings, eq(dugoutMeetingParticipants.meetingId, dugoutMeetings.id))
            .where(
              and(
                eq(dugoutMeetingParticipants.roomId, room.id),
                eq(dugoutMeetingParticipants.memberId, member.id),
              ),
            )
            .limit(1);

          if (!seatRow || seatRow.meetingStatus !== 'active') {
            sendJson(ws, {
              event: 'rtc:error',
              payload: {
                code: 'NOT_SEATED',
                message: 'Join the meeting lobby first to claim a dugout seat.',
              },
            });
            return;
          }

          let seatedMap = activeMeetingSockets.get(roomCode);
          if (!seatedMap) {
            seatedMap = new Map();
            activeMeetingSockets.set(roomCode, seatedMap);
          }

          // Replace any older meeting tab/socket belonging to the same memberId
          const prevEntry = seatedMap.get(member.id);
          if (prevEntry && prevEntry.client.ws !== ws) {
            sendJson(prevEntry.client.ws, {
              event: 'rtc:replaced',
              payload: { reason: 'Joined the Dugout meeting from another tab or after refresh.' },
            });
          }

          const info: SeatedSocketInfo = {
            client,
            memberId: member.id,
            displayName: member.displayName,
            initials: member.initials,
            role: member.role === 'host' ? 'host' : 'member',
            seatNumber: seatRow.seatNumber,
            identity: seatRow.identity,
            isMicEnabled: Boolean(parsed['isMicEnabled']),
            isCameraEnabled: Boolean(parsed['isCameraEnabled']),
            isScreenSharing: Boolean(parsed['isScreenSharing']),
            cameraTrackId: sanitizeTrackId(parsed['cameraTrackId']),
            screenTrackId: sanitizeTrackId(parsed['screenTrackId']),
          };

          // Build authoritative roster of already-active signaling peers BEFORE inserting self
          const roster = Array.from(seatedMap.values())
            .filter((entry) => entry.memberId !== member.id && entry.client.ws.readyState === WebSocket.OPEN)
            .map((entry) => ({
              memberId: entry.memberId,
              displayName: entry.displayName,
              initials: entry.initials,
              role: entry.role,
              seatNumber: entry.seatNumber,
              identity: entry.identity,
              isMicEnabled: entry.isMicEnabled,
              isCameraEnabled: entry.isCameraEnabled,
              isScreenSharing: entry.isScreenSharing,
              cameraTrackId: entry.cameraTrackId,
              screenTrackId: entry.screenTrackId,
            }));

          seatedMap.set(member.id, info);

          // Send current active peer roster directly to the joiner
          sendJson(ws, { event: 'rtc:roster', payload: { peers: roster } });

          // Notify all other seated participants with authoritative server identity/seat
          broadcastToSeated(
            roomCode,
            'rtc:peer-joined',
            {
              memberId: info.memberId,
              displayName: info.displayName,
              initials: info.initials,
              role: info.role,
              seatNumber: info.seatNumber,
              identity: info.identity,
              isMicEnabled: info.isMicEnabled,
              isCameraEnabled: info.isCameraEnabled,
              isScreenSharing: info.isScreenSharing,
              cameraTrackId: info.cameraTrackId,
              screenTrackId: info.screenTrackId,
            },
            member.id,
          );
          return;
        }

        // All subsequent rtc:* events require this exact socket to be the member's active meeting socket
        const seatedMap = activeMeetingSockets.get(roomCode);
        const selfSeated = seatedMap?.get(member.id);
        if (!seatedMap || !selfSeated || selfSeated.client.ws !== ws) {
          sendJson(ws, {
            event: 'rtc:error',
            payload: { code: 'NOT_SEATED', message: 'Your meeting session is not active.' },
          });
          return;
        }

        if (msgType === 'rtc:leave') {
          evictMeetingMember(roomCode, member.id, true);
          return;
        }

        if (msgType === 'rtc:offer' || msgType === 'rtc:answer' || msgType === 'rtc:ice') {
          const targetMemberId = Number(parsed['targetMemberId']);
          if (!Number.isInteger(targetMemberId) || targetMemberId === member.id) return;

          const targetEntry = seatedMap.get(targetMemberId);
          if (!targetEntry || targetEntry.client.ws.readyState !== WebSocket.OPEN) return;

          let validatedData: Record<string, unknown> | null = null;
          if (msgType === 'rtc:offer') {
            validatedData = validateSdpPayload('offer', parsed['data']);
          } else if (msgType === 'rtc:answer') {
            validatedData = validateSdpPayload('answer', parsed['data']);
          } else {
            validatedData = validateIcePayload(parsed['data']);
          }
          if (!validatedData) {
            sendJson(ws, {
              event: 'rtc:error',
              payload: { code: 'INVALID_SIGNAL', message: `Malformed ${msgType} payload rejected.` },
            });
            return;
          }

          sendJson(targetEntry.client.ws, {
            event: msgType,
            payload: {
              fromMemberId: member.id,
              data: validatedData,
            },
          });
          return;
        }

        if (msgType === 'rtc:media-state') {
          selfSeated.isMicEnabled = Boolean(parsed['isMicEnabled']);
          selfSeated.isCameraEnabled = Boolean(parsed['isCameraEnabled']);
          selfSeated.isScreenSharing = Boolean(parsed['isScreenSharing']);
          selfSeated.cameraTrackId = sanitizeTrackId(parsed['cameraTrackId']);
          selfSeated.screenTrackId = sanitizeTrackId(parsed['screenTrackId']);

          broadcastToSeated(
            roomCode,
            'rtc:media-state',
            {
              memberId: selfSeated.memberId,
              displayName: selfSeated.displayName,
              initials: selfSeated.initials,
              role: selfSeated.role,
              seatNumber: selfSeated.seatNumber,
              isMicEnabled: selfSeated.isMicEnabled,
              isCameraEnabled: selfSeated.isCameraEnabled,
              isScreenSharing: selfSeated.isScreenSharing,
              cameraTrackId: selfSeated.cameraTrackId,
              screenTrackId: selfSeated.screenTrackId,
            },
            member.id,
          );
          return;
        }

        if (msgType === 'rtc:reaction') {
          if (!allowRate(client.reactionTimes, MAX_REACTIONS_PER_WINDOW)) return;
          const label = typeof parsed['label'] === 'string' ? parsed['label'].trim().slice(0, 16) : '';
          if (!label) return;
          broadcastToSeated(roomCode, 'rtc:reaction', {
            id: `${member.id}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            memberId: member.id,
            senderName: selfSeated.displayName,
            seatNumber: selfSeated.seatNumber,
            label,
            createdAt: Date.now(),
          });
        }
      } catch {
        // ignore malformed JSON frames safely
      }
    });

    ws.on('close', async () => {
      const set = roomSockets.get(roomCode);
      if (set) {
        set.delete(client);
        if (set.size === 0) {
          roomSockets.delete(roomCode);
        }
      }

      // Only announce rtc:peer-left if this exact socket was the active meeting socket
      const seatedMap = activeMeetingSockets.get(roomCode);
      const currentMeetingEntry = seatedMap?.get(member.id);
      if (currentMeetingEntry && currentMeetingEntry.client.ws === ws) {
        evictMeetingMember(roomCode, member.id, true);
      }

      const stillConnected = getOnlineMemberIds(roomCode).has(member.id);
      if (!stillConnected) {
        await db
          .update(roomMembers)
          .set({ isOnline: false, lastSeenAt: new Date() })
          .where(eq(roomMembers.id, member.id))
          .catch(() => {});
        broadcastRoomEvent(roomCode, 'presence:update', {
          onlineMemberIds: Array.from(getOnlineMemberIds(roomCode)),
        });
      }
    });
  } catch (error) {
    console.error('WebSocket connection error:', error);
    ws.close(1011, 'Server error');
  }
});

async function startServer() {
  await sweepClosedRoomAudio();
  await sweepStaleMeetingParticipants();
  setInterval(() => {
    sweepClosedRoomAudio().catch(() => {});
  }, 60_000).unref();
  setInterval(() => {
    sweepStaleMeetingParticipants().catch(() => {});
  }, 30_000).unref();

  if (process.env['NODE_ENV'] !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const PORT = Number(process.env['PORT'] ?? 3000);
  server.listen(PORT, '0.0.0.0', () => {
    console.log(`WICKETVERSE server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
