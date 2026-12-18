import crypto from 'crypto';
import { Router } from 'express';
import { eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { feedback } from '../db/schema.ts';
import {
  recordAnalyticsEvent,
  recordAnalyticsEventSafe,
  VISITOR_COOKIE,
} from '../lib/analytics-tracker.ts';
import { getCookieOptions, parseCookie, verifyCsrfOrigin } from '../middleware/auth.ts';

const router = Router();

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

const ALLOWED_CLIENT_EVENTS = new Set([
  'page_view',
  'xi_builder_open',
  'predictions_open',
  'explore_team_view',
  'explore_player_view',
  'explore_stats_view',
  'explore_seasons_view',
  'meeting_connection_failed',
]);

const ALLOWED_FEEDBACK_CATEGORIES = new Set([
  'general',
  'meet',
  'chat',
  'playing_xi',
  'predictions',
  'explore',
  'bug',
]);

function resolveOrIssueVisitorCookie(req: import('express').Request, res: import('express').Response): string {
  let visitorId = parseCookie(req.headers.cookie, VISITOR_COOKIE);
  if (!visitorId || !/^[a-zA-Z0-9_-]{8,64}$/.test(visitorId)) {
    const headerVid = req.headers['x-visitor-id'];
    if (typeof headerVid === 'string' && /^[a-zA-Z0-9_-]{8,64}$/.test(headerVid)) {
      visitorId = headerVid;
    } else {
      visitorId = crypto.randomBytes(12).toString('hex');
    }
    res.cookie(VISITOR_COOKIE, visitorId, getCookieOptions());
  }
  return visitorId;
}

// POST /api/analytics/track - Privacy-safe first-party telemetry (no IP or chat content stored)
router.post('/track', async (req, res) => {
  try {
    const visitorId = resolveOrIssueVisitorCookie(req, res);

    if (!checkRateLimit(`track:${visitorId}`, 120, 60_000)) {
      res.status(429).json({ error: 'Rate limit exceeded' });
      return;
    }

    const rawEventType = typeof req.body?.eventType === 'string' ? req.body.eventType.trim() : 'page_view';
    const eventType = ALLOWED_CLIENT_EVENTS.has(rawEventType) ? rawEventType : 'page_view';
    const path = typeof req.body?.path === 'string' ? req.body.path.slice(0, 140) : '/';
    const roomCode = typeof req.body?.roomCode === 'string' ? req.body.roomCode.toUpperCase().slice(0, 12) : null;
    const teamCode = typeof req.body?.teamCode === 'string' ? req.body.teamCode.toUpperCase().slice(0, 8) : null;
    const status = req.body?.status === 'error' || eventType === 'meeting_connection_failed' ? 'error' : 'ok';
    const idempotencyKey =
      typeof req.body?.idempotencyKey === 'string' && /^[a-zA-Z0-9:_-]{8,96}$/.test(req.body.idempotencyKey)
        ? req.body.idempotencyKey
        : null;

    await recordAnalyticsEventSafe({
      req,
      visitorId,
      sessionId: typeof req.body?.sessionId === 'string' ? req.body.sessionId : null,
      eventType,
      path,
      utmSource: req.body?.utmSource,
      roomCode,
      teamCode,
      status,
      metadata: req.body?.metadata && typeof req.body.metadata === 'object' ? req.body.metadata : null,
      idempotencyKey,
    });

    res.json({ ok: true });
  } catch (error) {
    console.error('Analytics tracking error:', error);
    res.status(500).json({ error: 'Failed to record event' });
  }
});

// POST /api/analytics/feedback - Submit user feedback form with idempotency & transaction safety
router.post('/feedback', async (req, res) => {
  try {
    if (!verifyCsrfOrigin(req)) {
      res.status(403).json({ error: 'Invalid request origin' });
      return;
    }

    const visitorId = resolveOrIssueVisitorCookie(req, res);
    // Avoid blocking legitimate cookie-less requests on a shared global bucket
    const rateKey = visitorId === 'anon'
      ? `feedback:sess:${crypto.createHash('sha256').update(String(req.headers['user-agent'] ?? '')).digest('hex').slice(0, 12)}`
      : `feedback:${visitorId}`;
    if (!checkRateLimit(rateKey, 10, 600_000)) {
      res.status(429).json({ error: 'Too many feedback submissions. Please try again later.' });
      return;
    }

    const experienceRating = Number(req.body?.experienceRating);
    const easeOfUseRating = Number(req.body?.easeOfUseRating);
    const likedFeature = String(req.body?.likedFeature ?? '').trim();
    const improveSuggestion = String(req.body?.improveSuggestion ?? '').trim();
    const wouldUseAgain = String(req.body?.wouldUseAgain ?? '').trim();
    const additionalNotes = String(req.body?.additionalNotes ?? '').trim();
    const rawCategory = String(req.body?.category ?? 'general').toLowerCase().trim();
    const category = ALLOWED_FEEDBACK_CATEGORIES.has(rawCategory) ? rawCategory : 'general';
    const roomCode = req.body?.roomCode ? String(req.body.roomCode).toUpperCase().trim().slice(0, 12) : null;
    const rawSubmissionKey = typeof req.body?.submissionKey === 'string' ? req.body.submissionKey.trim() : '';
    const submissionKey = /^[a-zA-Z0-9_-]{8,80}$/.test(rawSubmissionKey) ? rawSubmissionKey : null;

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

    const result = await db.transaction(async (tx) => {
      if (submissionKey) {
        const [existing] = await tx
          .select()
          .from(feedback)
          .where(eq(feedback.submissionKey, submissionKey))
          .limit(1);
        if (existing) {
          return { feedback: existing, duplicate: true as const };
        }
      }

      const [created] = await tx
        .insert(feedback)
        .values({
          roomCode,
          category,
          experienceRating,
          easeOfUseRating,
          likedFeature: likedFeature.slice(0, 200),
          improveSuggestion: improveSuggestion.slice(0, 1000),
          wouldUseAgain,
          additionalNotes: additionalNotes.slice(0, 1000),
          submissionKey,
          status: 'new',
        })
        .returning();

      await recordAnalyticsEvent({
        tx,
        req,
        visitorId,
        eventType: 'feedback_submit',
        path: '/feedback',
        utmSource: req.body?.utmSource,
        roomCode,
        metadata: { category, experienceRating, easeOfUseRating, wouldUseAgain },
        idempotencyKey: submissionKey ? `fb:${submissionKey}` : null,
      });

      return { feedback: created, duplicate: false as const };
    });

    res.status(result.duplicate ? 200 : 201).json({
      feedback: result.feedback,
      duplicate: result.duplicate,
    });
  } catch (error) {
    console.error('Feedback submission error:', error);
    res.status(500).json({ error: 'Failed to submit feedback.' });
  }
});

export default router;
