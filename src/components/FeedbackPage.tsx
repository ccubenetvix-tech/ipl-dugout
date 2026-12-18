import { CheckCircle2, Star } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { apiRequest } from '../lib/api.ts';

interface FeedbackPageProps {
  activeRoomCode?: string | null;
  onNavigateHome: () => void;
}

const FEATURE_OPTIONS = [
  'Private Strategy Rooms',
  'Playing XI Builder (Visual Pitch)',
  '12-Category Tournament Predictions',
  'Centralized IPL Teams & Squads',
  'Player Profiles & Statistics (2008–2027)',
  'Room Leaderboard & Presence',
];

const CATEGORY_OPTIONS = [
  { value: 'general', label: 'General Feedback' },
  { value: 'meet', label: 'Meet & Audio / Video' },
  { value: 'chat', label: 'Room Chat & Voice Notes' },
  { value: 'playing_xi', label: 'Playing XI Builder' },
  { value: 'predictions', label: 'Tournament Predictions' },
  { value: 'explore', label: 'Teams, Players & Stats' },
  { value: 'bug', label: 'Bug Report' },
];

export function FeedbackPage({ activeRoomCode, onNavigateHome }: FeedbackPageProps) {
  const [category, setCategory] = useState('general');
  const [experienceRating, setExperienceRating] = useState(5);
  const [easeOfUseRating, setEaseOfUseRating] = useState(5);
  const [likedFeature, setLikedFeature] = useState(FEATURE_OPTIONS[1]);
  const [improveSuggestion, setImproveSuggestion] = useState('');
  const [wouldUseAgain, setWouldUseAgain] = useState<'Yes' | 'Maybe' | 'No'>('Yes');
  const [additionalNotes, setAdditionalNotes] = useState('');
  const [submissionKey] = useState(() => `fb_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`);
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setError(null);
    setSubmitting(true);
    try {
      await apiRequest('/api/analytics/feedback', {
        method: 'POST',
        body: JSON.stringify({
          roomCode: activeRoomCode || null,
          category,
          experienceRating,
          easeOfUseRating,
          likedFeature,
          improveSuggestion,
          wouldUseAgain,
          additionalNotes,
          submissionKey,
        }),
      });
      setSubmitted(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to submit feedback.');
    } finally {
      setSubmitting(false);
    }
  };

  if (submitted) {
    return (
      <div className="mx-auto max-w-xl py-12">
        <div className="rounded-2xl border border-[#23314F] bg-[#111D32] p-8 text-center">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-[#22C55E]/15 text-[#22C55E]">
            <CheckCircle2 className="w-8 h-8" />
          </div>
          <h1 className="mt-4 font-display text-2xl font-bold text-[#F8FAFC]">
            Thank You for Your Feedback
          </h1>
          <p className="mt-2 text-sm text-[#A3B3C9]">
            Your responses have been saved to help refine WICKETVERSE ahead of the tournament.
          </p>
          <button
            type="button"
            onClick={onNavigateHome}
            className="mt-6 rounded-lg bg-[#FFC928] px-5 py-2.5 text-sm font-semibold text-[#080F1D] hover:bg-[#ffd552] cursor-pointer"
          >
            Return to Homepage
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold text-[#F8FAFC] sm:text-3xl">
          Share Your Feedback
        </h1>
        <p className="mt-1 text-sm text-[#A3B3C9]">
          Help shape WICKETVERSE with quick feedback on what works and what to improve.
        </p>
      </div>

      <form
        onSubmit={handleSubmit}
        className="rounded-2xl border border-[#23314F] bg-[#111D32] p-6 space-y-6"
      >
        <div>
          <label htmlFor="fb-category" className="block text-sm font-semibold text-[#F8FAFC]">
            Feedback Category
          </label>
          <select
            id="fb-category"
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            className="mt-2 w-full rounded-lg border border-[#23314F] bg-[#080F1D] px-3.5 py-2.5 text-sm text-[#F8FAFC] focus:border-[#20D9FF] focus:outline-none"
          >
            {CATEGORY_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>

        {/* Q1 */}
        <div>
          <label className="block text-sm font-semibold text-[#F8FAFC]">
            1. How was your experience?
          </label>
          <StarSelector value={experienceRating} onChange={setExperienceRating} label="Experience" />
        </div>

        {/* Q2 */}
        <div>
          <label className="block text-sm font-semibold text-[#F8FAFC]">
            2. Was the website easy to use?
          </label>
          <StarSelector value={easeOfUseRating} onChange={setEaseOfUseRating} label="Ease of use" />
        </div>

        {/* Q3 */}
        <div>
          <label htmlFor="fb-liked-feature" className="block text-sm font-semibold text-[#F8FAFC]">
            3. Which feature did you like?
          </label>
          <select
            id="fb-liked-feature"
            value={likedFeature}
            onChange={(e) => setLikedFeature(e.target.value)}
            className="mt-2 w-full rounded-lg border border-[#23314F] bg-[#080F1D] px-3.5 py-2.5 text-sm text-[#F8FAFC] focus:border-[#20D9FF] focus:outline-none"
          >
            {FEATURE_OPTIONS.map((opt) => (
              <option key={opt} value={opt}>
                {opt}
              </option>
            ))}
          </select>
        </div>

        {/* Q4 */}
        <div>
          <label htmlFor="fb-improve" className="block text-sm font-semibold text-[#F8FAFC]">
            4. What should we improve?
          </label>
          <textarea
            id="fb-improve"
            required
            rows={3}
            maxLength={1000}
            value={improveSuggestion}
            onChange={(e) => setImproveSuggestion(e.target.value)}
            placeholder="Share anything that felt slow, confusing, or missing..."
            className="mt-2 w-full rounded-lg border border-[#23314F] bg-[#080F1D] px-3.5 py-2.5 text-sm text-[#F8FAFC] placeholder:text-[#A3B3C9]/50 focus:border-[#20D9FF] focus:outline-none"
          />
        </div>

        {/* Q5 */}
        <div>
          <span className="block text-sm font-semibold text-[#F8FAFC]">
            5. Would you use the platform again?
          </span>
          <div className="mt-2 inline-flex rounded-lg border border-[#23314F] bg-[#080F1D] p-1">
            {(['Yes', 'Maybe', 'No'] as const).map((opt) => (
              <button
                key={opt}
                type="button"
                onClick={() => setWouldUseAgain(opt)}
                className={`rounded-md px-4 py-1.5 text-xs font-semibold cursor-pointer ${
                  wouldUseAgain === opt
                    ? 'bg-[#168BFF] text-[#F8FAFC]'
                    : 'text-[#A3B3C9] hover:text-[#F8FAFC]'
                }`}
              >
                {opt}
              </button>
            ))}
          </div>
        </div>

        {/* Q6 */}
        <div>
          <label htmlFor="fb-notes" className="block text-sm font-semibold text-[#F8FAFC]">
            6. Any additional suggestions?{' '}
            <span className="text-xs font-normal text-[#A3B3C9]">(optional)</span>
          </label>
          <textarea
            id="fb-notes"
            rows={3}
            maxLength={1000}
            value={additionalNotes}
            onChange={(e) => setAdditionalNotes(e.target.value)}
            placeholder="Ideas for IPL 2027 rooms or analytics..."
            className="mt-2 w-full rounded-lg border border-[#23314F] bg-[#080F1D] px-3.5 py-2.5 text-sm text-[#F8FAFC] placeholder:text-[#A3B3C9]/50 focus:border-[#20D9FF] focus:outline-none"
          />
        </div>

        {error && (
          <div className="rounded-lg border border-[#EF4444]/40 bg-[#EF4444]/10 px-4 py-2.5 text-sm text-[#EF4444]">
            {error}
          </div>
        )}

        <button
          type="submit"
          disabled={submitting}
          className="w-full rounded-lg bg-[#FFC928] px-5 py-3 text-sm font-semibold text-[#080F1D] hover:bg-[#ffd552] disabled:opacity-50 cursor-pointer"
        >
          {submitting ? 'Submitting Feedback...' : 'Submit Feedback'}
        </button>
      </form>
    </div>
  );
}

function StarSelector({
  value,
  onChange,
  label,
}: {
  value: number;
  onChange: (n: number) => void;
  label: string;
}) {
  return (
    <div className="mt-2 flex items-center gap-2" role="radiogroup" aria-label={label}>
      {[1, 2, 3, 4, 5].map((star) => (
        <button
          key={star}
          type="button"
          onClick={() => onChange(star)}
          aria-label={`${star} of 5 stars`}
          className="rounded-lg border border-[#23314F] bg-[#080F1D] p-2 hover:border-[#FFC928] cursor-pointer"
        >
          <Star
            className={`w-5 h-5 ${
              star <= value ? 'fill-[#FFC928] text-[#FFC928]' : 'text-[#A3B3C9]/40'
            }`}
          />
        </button>
      ))}
      <span className="ml-2 font-mono text-xs text-[#A3B3C9] tabular-nums">{value} / 5</span>
    </div>
  );
}
