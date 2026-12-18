import type { Request } from 'express';
import { eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { analyticsEvents, rooms } from '../db/schema.ts';

export type AnalyticsPlatform = 'web' | 'android' | 'ios';
export type AnalyticsDevice = 'desktop' | 'mobile' | 'tablet';

const SENSITIVE_KEY_RE = /(password|token|secret|cookie|authorization|ip|email|phone|body|message|audio|transcript|recording)/i;

export function detectDevice(ua: string): AnalyticsDevice {
  const lower = (ua || '').toLowerCase();
  if (/ipad|tablet|playbook|silk/.test(lower)) return 'tablet';
  if (/mobile|iphone|ipod|android|blackberry|iemobile|opera mini/.test(lower)) return 'mobile';
  return 'desktop';
}

export function detectPlatform(req: Request, explicit?: unknown): AnalyticsPlatform {
  const headerVal = String(req.headers['x-client-platform'] ?? '').toLowerCase().trim();
  const candidate = String(explicit ?? headerVal).toLowerCase().trim();
  if (candidate === 'android') return 'android';
  if (candidate === 'ios') return 'ios';
  if (candidate === 'web') return 'web';

  const ua = String(req.headers['user-agent'] ?? '').toLowerCase();
  if (/wv\)|wicketverse-android|; wv\)/.test(ua) && /android/.test(ua)) return 'android';
  if (/wicketverse-ios/.test(ua)) return 'ios';
  if (/android/.test(ua)) return 'android';
  if (/iphone|ipad|ipod/.test(ua)) return 'ios';
  return 'web';
}

export function detectBrowser(ua: string): string {
  const lower = (ua || '').toLowerCase();
  if (lower.includes('edg/')) return 'Edge';
  if (lower.includes('opr/') || lower.includes('opera')) return 'Opera';
  if (lower.includes('chrome/') && !lower.includes('edg/')) return 'Chrome';
  if (lower.includes('safari/') && !lower.includes('chrome/')) return 'Safari';
  if (lower.includes('firefox/')) return 'Firefox';
  if (lower.includes('telegram')) return 'Telegram';
  if (lower.includes('whatsapp')) return 'WhatsApp';
  return 'Other';
}

export function detectApproxRegion(req: Request): string {
  const header =
    req.headers['cf-ipcountry'] ||
    req.headers['x-appengine-country'] ||
    req.headers['x-vercel-ip-country'] ||
    req.headers['x-country-code'];
  if (typeof header === 'string' && /^[A-Za-z]{2}$/.test(header.trim())) {
    return header.trim().toUpperCase();
  }
  const acceptLang = String(req.headers['accept-language'] ?? '');
  const langMatch = acceptLang.match(/[-_]([A-Za-z]{2})\b/);
  if (langMatch) {
    return langMatch[1].toUpperCase();
  }
  return 'Unknown';
}

export function normalizeUtmSource(raw: unknown): string {
  const value = String(raw || 'direct').toLowerCase().trim();
  if (value.includes('telegram') || value === 'tg') return 'telegram';
  if (value.includes('whatsapp') || value === 'wa') return 'whatsapp';
  if (value === 'direct' || !value) return 'direct';
  if (['instagram', 'twitter', 'x', 'youtube', 'reddit', 'discord', 'google'].includes(value)) {
    return value;
  }
  return 'other';
}

export const VISITOR_COOKIE = 'dugout_vid';

export function parseRawCookie(cookieHeader: string | undefined, name: string): string | null {
  if (!cookieHeader) return null;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    if (part.slice(0, idx).trim() === name) {
      return decodeURIComponent(part.slice(idx + 1).trim());
    }
  }
  return null;
}

export function resolveVisitorId(req: Request): string {
  const cookieVid = parseRawCookie(req.headers.cookie, VISITOR_COOKIE) ?? req.cookies?.[VISITOR_COOKIE];
  if (typeof cookieVid === 'string' && /^[a-zA-Z0-9_-]{8,64}$/.test(cookieVid)) {
    return cookieVid;
  }
  const headerVid = req.headers['x-visitor-id'];
  if (typeof headerVid === 'string' && /^[a-zA-Z0-9_-]{8,64}$/.test(headerVid)) {
    return headerVid;
  }
  return 'anon';
}

export function resolveSessionId(req: Request, explicit?: unknown): string | null {
  const raw = typeof explicit === 'string' ? explicit : String(req.headers['x-session-id'] ?? '');
  const clean = raw.trim();
  if (/^[a-zA-Z0-9_-]{8,64}$/.test(clean)) return clean;
  return null;
}

export function sanitizeMetadata(raw: unknown): Record<string, unknown> | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const out: Record<string, unknown> = {};
  const entries = Object.entries(raw as Record<string, unknown>).slice(0, 12);
  for (const [k, v] of entries) {
    const key = k.slice(0, 40);
    if (!/^[a-zA-Z0-9_]+$/.test(key)) continue;
    if (SENSITIVE_KEY_RE.test(key)) continue;
    if (typeof v === 'string') {
      out[key] = v.slice(0, 80);
    } else if (typeof v === 'number' && Number.isFinite(v)) {
      out[key] = v;
    } else if (typeof v === 'boolean' || v === null) {
      out[key] = v;
    }
  }
  return Object.keys(out).length > 0 ? out : null;
}

export interface RecordEventParams {
  req?: Request;
  visitorId?: string;
  sessionId?: string | null;
  userId?: number | null;
  roomId?: number | null;
  roomCode?: string | null;
  teamCode?: string | null;
  eventType: string;
  path: string;
  utmSource?: unknown;
  platform?: AnalyticsPlatform;
  status?: 'ok' | 'error';
  metadata?: Record<string, unknown> | null;
  idempotencyKey?: string | null;
  tx?: { insert: typeof db.insert; select: typeof db.select };
}

export async function recordAnalyticsEvent(params: RecordEventParams): Promise<void> {
  const ua = params.req ? String(params.req.headers['user-agent'] ?? '') : '';
  const visitorId = (params.visitorId || (params.req ? resolveVisitorId(params.req) : 'system')).slice(0, 64);
  const sessionId = params.sessionId ?? (params.req ? resolveSessionId(params.req) : null);
  const platform = params.platform ?? (params.req ? detectPlatform(params.req) : 'web');
  const deviceType = params.req ? detectDevice(ua) : 'desktop';
  const browser = params.req ? detectBrowser(ua) : 'Server';
  const region = params.req ? detectApproxRegion(params.req) : 'Unknown';
  const utmSource = normalizeUtmSource(params.utmSource);
  const cleanRoomCode = params.roomCode ? params.roomCode.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12) : null;
  const cleanTeamCode = params.teamCode ? params.teamCode.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 6) : null;
  const cleanKey = params.idempotencyKey ? params.idempotencyKey.slice(0, 96) : null;

  const runner = params.tx ?? db;
  if (cleanKey) {
    const [existing] = await runner
      .select({ id: analyticsEvents.id })
      .from(analyticsEvents)
      .where(eq(analyticsEvents.idempotencyKey, cleanKey))
      .limit(1);
    if (existing) return;
  }

  let resolvedRoomId = params.roomId ?? null;
  if (!resolvedRoomId && cleanRoomCode) {
    try {
      const [found] = await runner
        .select({ id: rooms.id })
        .from(rooms)
        .where(eq(rooms.code, cleanRoomCode))
        .limit(1);
      if (found) resolvedRoomId = found.id;
    } catch {
      resolvedRoomId = null;
    }
  }

  await runner.insert(analyticsEvents).values({
    visitorId,
    sessionId,
    userId: params.userId ?? null,
    roomId: resolvedRoomId,
    eventType: params.eventType.slice(0, 50),
    path: (params.path || '/').slice(0, 140),
    platform,
    status: params.status === 'error' ? 'error' : 'ok',
    utmSource,
    deviceType,
    browser,
    region,
    roomCode: cleanRoomCode,
    teamCode: cleanTeamCode,
    metadata: sanitizeMetadata(params.metadata),
    idempotencyKey: cleanKey,
  });
}

export async function recordAnalyticsEventSafe(params: RecordEventParams): Promise<void> {
  try {
    await recordAnalyticsEvent(params);
  } catch (err) {
    console.warn('[analytics] failed to record event', params.eventType, err instanceof Error ? err.message : err);
  }
}
