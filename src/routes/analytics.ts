import crypto from 'crypto';
import { Router } from 'express';
import { db } from '../db/index.ts';
import { analyticsEvents, feedback } from '../db/schema.ts';
import { getCookieOptions, parseCookie, verifyCsrfOrigin } from '../middleware/auth.ts';

const router = Router();
const VISITOR_COOKIE = 'dugout_vid';

// Simple in-memory rate limiter per visitor/session bucket (no raw IP persisted)
const rateBuckets = new Map<string, { count: number; resetAt: number }>();

export function checkRateLimit(key: string, maxRequests: number, windowMs: number): boolean {
  const now = Date.now();
  const existing = rateBuckets.get(key);
  if (!existing || existing.resetAt < now) {
    rateBuckets.set(key, { count: 1, resetAt: now + windowMs });
    return true;
  }
  if (existing.count >= maxRequests) {
    return false;
  }
  existing.count += 1;
  return true;
}

function detectDevice(ua: string): 'mobile' | 'tablet' | 'desktop' {
  const lower = ua.toLowerCase();
  if (/ipad|tablet|playbook|silk/.test(lower)) return 'tablet';
  if (/mobi|android|iphone|ipod|blackberry|opera mini|iemobile/.test(lower)) return 'mobile';
  return 'desktop';
}

function detectBrowser(ua: string): string {
  if (/edg\//i.test(ua)) return 'Edge';
  if (/opr\//i.test(ua) || /opera/i.test(ua)) return 'Opera';
  if (/chrome|crios/i.test(ua)) return 'Chrome';
  if (/firefox|fxios/i.test(ua)) return 'Firefox';
  if (/safari/i.test(ua)) return 'Safari';
  return 'Other';
}

function detectApproxRegion(req: import('express').Request): string {
  // Never store raw IP addresses — only read coarse CDN/edge country headers or Accept-Language
  const country =
    (req.headers['cf-ipcountry'] as string) ||
    (req.headers['x-appengine-country'] as string) ||
    (req.headers['x-vercel-ip-country'] as string);
  if (country && country !== 'XX' && country !== 'ZZ') {
    return country.toUpperCase();
  }
  const lang = (req.headers['accept-language'] as string) || '';
  if (lang.includes('en-IN') || lang.includes('hi')) return 'IN';
  if (lang.includes('en-GB')) return 'GB';
  if (lang.includes('en-AU')) return 'AU';
  if (lang.includes('en-US')) return 'US';
  return 'Global';
}

function normalizeUtmSource(raw: unknown): 'telegram' | 'whatsapp' | 'direct' | 'other' {
  if (typeof raw !== 'string') return 'direct';
  const v = raw.toLowerCase().trim();
  if (v === 'telegram' || v === 'tg') return 'telegram';
  if (v === 'whatsapp' || v === 'wa') return 'whatsapp';
  if (!v || v === 'direct') return 'direct';
  return 'other';
}

// POST /api/analytics/track - Privacy-safe first-party telemetry (no IP stored)
router.post('/track', async (req, res) => {
  try {
    let visitorId = parseCookie(req.headers.cookie, VISITOR_COOKIE);
    if (!visitorId) {
      visitorId = crypto.randomBytes(12).toString('hex');
      res.cookie(VISITOR_COOKIE, visitorId, getCookieOptions());
    }

    if (!checkRateLimit(`track:${visitorId}`, 120, 60_000)) {
      res.status(429).json({ error: 'Rate limit exceeded' });
      return;
    }

    const ua = (req.headers['user-agent'] as string) ?? '';
    const eventType = typeof req.body?.eventType === 'string' ? req.body.eventType.slice(0, 40) : 'page_view';
    const path = typeof req.body?.path === 'string' ? req.body.path.slice(0, 120) : '/';
    const utmSource = normalizeUtmSource(req.body?.utmSource);
    const roomCode = typeof req.body?.roomCode === 'string' ? req.body.roomCode.toUpperCase().slice(0, 12) : null;
    const teamCode = typeof req.body?.teamCode === 'string' ? req.body.teamCode.toUpperCase().slice(0, 8) : null;

    await db.insert(analyticsEvents).values({
      visitorId,
      eventType,
      path,
      utmSource,
      deviceType: detectDevice(ua),
      browser: detectBrowser(ua),
      region: detectApproxRegion(req),
      roomCode,
      teamCode,
    });

    res.json({ ok: true });
  } catch (error) {
    console.error('Analytics tracking error:', error);
    res.status(500).json({ error: 'Failed to record event' });
  }
});

// POST /api/feedback - Submit 6-question user feedback form
router.post('/feedback', async (req, res) => {
  try {
    if (!verifyCsrfOrigin(req)) {
      res.status(403).json({ error: 'Invalid request origin' });
      return;
    }

    const visitorId = parseCookie(req.headers.cookie, VISITOR_COOKIE) || 'anon';
    if (!checkRateLimit(`feedback:${visitorId}`, 10, 600_000)) {
      res.status(429).json({ error: 'Too many feedback submissions. Please try again later.' });
      return;
    }

    const experienceRating = Number(req.body?.experienceRating);
    const easeOfUseRating = Number(req.body?.easeOfUseRating);
    const likedFeature = String(req.body?.likedFeature ?? '').trim();
    const improveSuggestion = String(req.body?.improveSuggestion ?? '').trim();
    const wouldUseAgain = String(req.body?.wouldUseAgain ?? '').trim();
    const additionalNotes = String(req.body?.additionalNotes ?? '').trim();
    const roomCode = req.body?.roomCode ? String(req.body.roomCode).toUpperCase().trim().slice(0, 12) : null;

    if (
      !Number.isInteger(experienceRating) ||
      experienceRating < 1 ||
      experienceRating > 5 ||
      !Number.isInteger(easeOfUseRating) ||
      easeOfUseRating < 1 ||
      easeOfUseRating > 5
    ) {
      res.status(400).json({ error: 'Please select ratings between 1 and 5 stars.' });
      return;
    }

    if (!likedFeature || !improveSuggestion || !['Yes', 'Maybe', 'No'].includes(wouldUseAgain)) {
      res.status(400).json({ error: 'Please complete all required feedback questions.' });
      return;
    }

    const [created] = await db
      .insert(feedback)
      .values({
        roomCode,
        experienceRating,
        easeOfUseRating,
        likedFeature: likedFeature.slice(0, 200),
        improveSuggestion: improveSuggestion.slice(0, 1000),
        wouldUseAgain,
        additionalNotes: additionalNotes.slice(0, 1000),
        status: 'new',
      })
      .returning();

    await db.insert(analyticsEvents).values({
      visitorId,
      eventType: 'feedback_submit',
      path: '/feedback',
      utmSource: 'direct',
      deviceType: detectDevice((req.headers['user-agent'] as string) ?? ''),
      browser: detectBrowser((req.headers['user-agent'] as string) ?? ''),
      region: detectApproxRegion(req),
      roomCode,
    });

    res.status(201).json({ feedback: created });
  } catch (error) {
    console.error('Feedback submission error:', error);
    res.status(500).json({ error: 'Failed to submit feedback.' });
  }
});

export default router;
