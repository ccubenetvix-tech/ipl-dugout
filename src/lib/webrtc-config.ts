import crypto from 'crypto';

export interface IceServerConfig {
  urls: string | string[];
  username?: string;
  credential?: string;
}

export const DEFAULT_STUN_SERVERS: IceServerConfig[] = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
  { urls: 'stun:stun.cloudflare.com:3478' },
];

export function buildMeetingRoomName(roomCode: string): string {
  const safeCode = roomCode.replace(/[^A-Za-z0-9_-]/g, '').toUpperCase();
  return `wicketverse-${safeCode}`;
}

export function buildParticipantIdentity(roomCode: string, memberId: number): string {
  const safeCode = roomCode.replace(/[^A-Za-z0-9_-]/g, '').toUpperCase();
  return `${safeCode}-member-${memberId}`;
}

export function isTurnConfigured(): boolean {
  const rawUrls = (process.env['TURN_URLS'] ?? '').trim();
  const secret = (process.env['TURN_SECRET'] ?? '').trim();
  const username = (process.env['TURN_USERNAME'] ?? '').trim();
  const credential = (process.env['TURN_CREDENTIAL'] ?? '').trim();
  return Boolean(rawUrls && (secret || (username && credential)));
}

/**
 * Generates WebRTC ICE server config including optional short-lived
 * HMAC-SHA1 TURN credentials (coturn REST API compatible) so permanent
 * server secrets are never exposed to clients.
 */
export function buildIceServersForMember(memberId: number): {
  iceServers: IceServerConfig[];
  turnConfigured: boolean;
  ttlSeconds: number;
} {
  const iceServers: IceServerConfig[] = [...DEFAULT_STUN_SERVERS];
  const rawUrls = (process.env['TURN_URLS'] ?? '')
    .split(',')
    .map((u) => u.trim())
    .filter((u) => u.startsWith('turn:') || u.startsWith('turns:') || u.startsWith('stun:'));

  const secret = (process.env['TURN_SECRET'] ?? '').trim();
  const ttlRaw = Number(process.env['TURN_TTL_SECONDS'] ?? 3600);
  const ttlSeconds = Number.isFinite(ttlRaw) ? Math.min(Math.max(Math.floor(ttlRaw), 300), 86_400) : 3600;

  let turnConfigured = false;

  if (rawUrls.length > 0 && secret) {
    const unixExpiry = Math.floor(Date.now() / 1000) + ttlSeconds;
    const username = `${unixExpiry}:wv_${memberId}`;
    const credential = crypto.createHmac('sha1', secret).update(username).digest('base64');
    iceServers.push({
      urls: rawUrls,
      username,
      credential,
    });
    turnConfigured = true;
  } else if (rawUrls.length > 0) {
    const username = (process.env['TURN_USERNAME'] ?? '').trim();
    const credential = (process.env['TURN_CREDENTIAL'] ?? '').trim();
    if (username && credential) {
      iceServers.push({
        urls: rawUrls,
        username,
        credential,
      });
      turnConfigured = true;
    } else {
      const stunOnly = rawUrls.filter((u) => u.startsWith('stun:'));
      if (stunOnly.length > 0) {
        iceServers.push({ urls: stunOnly });
      }
    }
  }

  return { iceServers, turnConfigured, ttlSeconds };
}
