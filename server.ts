import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import express from 'express';
import dotenv from 'dotenv';
import { WebSocketServer, WebSocket } from 'ws';
import { and, eq } from 'drizzle-orm';
import iplRouter from './src/routes/ipl.ts';
import roomsRouter, { registerRoomRealtimeHooks } from './src/routes/rooms.ts';
import adminRouter, {
  registerAdminRealtimeMetrics,
  registerAdminRoomCloseHook,
} from './src/routes/admin.ts';
import analyticsRouter from './src/routes/analytics.ts';
import { db } from './src/db/index.ts';
import { roomMembers, rooms } from './src/db/schema.ts';
import { sweepClosedRoomAudio } from './src/lib/room-cleanup.ts';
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

// WebSocket server for real-time room presence & updates on /ws
interface RoomSocketClient {
  ws: WebSocket;
  roomCode: string;
  memberId: number;
}

const roomSockets = new Map<string, Set<RoomSocketClient>>();
let peakConcurrentUsers = 0;

function getCurrentTotalSockets(): number {
  let total = 0;
  for (const set of roomSockets.values()) {
    total += set.size;
  }
  return total;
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

function getOnlineMemberIds(roomCode: string): Set<number> {
  const ids = new Set<number>();
  const clients = roomSockets.get(roomCode);
  if (!clients) return ids;
  for (const c of clients) {
    ids.add(c.memberId);
  }
  return ids;
}

function disconnectMemberSocket(roomCode: string, memberId: number) {
  const clients = roomSockets.get(roomCode);
  if (!clients) return;
  for (const c of clients) {
    if (c.memberId === memberId) {
      c.ws.send(JSON.stringify({ event: 'member:removed', payload: { roomCode } }));
      c.ws.close(4001, 'Removed from room');
    }
  }
}

function closeRoomSockets(roomCode: string) {
  const clients = roomSockets.get(roomCode);
  if (!clients) return;
  for (const c of Array.from(clients)) {
    if (c.ws.readyState === WebSocket.OPEN) {
      c.ws.send(JSON.stringify({ event: 'room:closed', payload: { roomCode } }));
    }
    c.ws.close(4003, 'Room permanently closed');
  }
  roomSockets.delete(roomCode);
}

registerRoomRealtimeHooks({
  broadcast: broadcastRoomEvent,
  getOnlineIds: getOnlineMemberIds,
  disconnectMember: disconnectMemberSocket,
  closeRoomSockets,
});

registerAdminRealtimeMetrics(() => ({
  current: getCurrentTotalSockets(),
  peak: peakConcurrentUsers,
}));

registerAdminRoomCloseHook(closeRoomSockets);

const wss = new WebSocketServer({ server, path: '/ws' });

wss.on('connection', async (ws, req) => {
  try {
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

    const client: RoomSocketClient = { ws, roomCode, memberId: member.id };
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

    ws.on('message', (raw) => {
      try {
        const parsed = JSON.parse(raw.toString());
        if (parsed?.type === 'ping') {
          ws.send(JSON.stringify({ event: 'pong' }));
        }
      } catch {
        // ignore invalid frames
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
  setInterval(() => {
    sweepClosedRoomAudio().catch(() => {});
  }, 60_000).unref();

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
