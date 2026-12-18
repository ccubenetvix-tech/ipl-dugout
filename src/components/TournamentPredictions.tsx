import { Check, Clock, Lock, Save, Trophy } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { apiRequest, trackAnalyticsEvent } from '../lib/api.ts';
import {
  formatCountdown,
  PREDICTION_CATEGORY_META,
  type IplPlayerSummary,
  type IplTeam,
  type PredictionEntry,
} from '../types/ipl.ts';

interface TournamentPredictionsProps {
  roomCode: string;
  isRoomClosed?: boolean;
  predictionLockAt: string;
  isPredictionLocked: boolean;
  myPredictions: PredictionEntry[];
  roomPredictions: PredictionEntry[];
  onRefreshWorkspace: () => Promise<void> | void;
}

export function TournamentPredictions({
  roomCode,
  isRoomClosed = false,
  predictionLockAt,
  isPredictionLocked,
  myPredictions,
  roomPredictions,
  onRefreshWorkspace,
}: TournamentPredictionsProps) {
  const [teams, setTeams] = useState<IplTeam[]>([]);
  const [players, setPlayers] = useState<IplPlayerSummary[]>([]);
  const [drafts, setDrafts] = useState<Record<string, { value: string; label: string }>>({});
  const [savingKey, setSavingKey] = useState<string | null>(null);
  const [savedToast, setSavedToast] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [countdown, setCountdown] = useState(() => formatCountdown(predictionLockAt));

  useEffect(() => {
    trackAnalyticsEvent({
      eventType: 'predictions_open',
      path: `/room/${roomCode}/predictions`,
      roomCode,
    });
  }, [roomCode]);

  useEffect(() => {
    const timer = setInterval(() => {
      setCountdown(formatCountdown(predictionLockAt));
    }, 1000);
    return () => clearInterval(timer);
  }, [predictionLockAt]);

  useEffect(() => {
    apiRequest<{ teams: IplTeam[] }>('/api/ipl/teams')
      .then((res) => setTeams(res.teams))
      .catch(() => {});
    apiRequest<{ players: IplPlayerSummary[] }>('/api/ipl/players')
      .then((res) => setPlayers(res.players))
      .catch(() => {});
  }, []);

  const myMap = useMemo(() => {
    const m = new Map<string, PredictionEntry>();
    for (const p of myPredictions) {
      m.set(p.categoryKey, p);
    }
    return m;
  }, [myPredictions]);

  const locked = isRoomClosed || isPredictionLocked || countdown.locked;

  const handleSave = async (categoryKey: string) => {
    if (locked) return;
    const selected = drafts[categoryKey];
    if (!selected || !selected.value) return;
    setSavingKey(categoryKey);
    setErrorMsg(null);
    try {
      await apiRequest(`/api/rooms/${roomCode}/predictions`, {
        method: 'PUT',
        body: JSON.stringify({
          categoryKey,
          selectionValue: selected.value,
          selectionLabel: selected.label,
        }),
      });
      setSavedToast(categoryKey);
      setTimeout(() => setSavedToast(null), 1800);
      await onRefreshWorkspace();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save prediction.');
    } finally {
      setSavingKey(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold text-[#F8FAFC] sm:text-3xl">
            Tournament Predictions
          </h1>
          <p className="mt-1 text-sm text-[#A3B3C9]">
            Lock in your 12 IPL 2027 predictions. Picks stay private until the season lock.
          </p>
        </div>

        <div className="rounded-xl border border-[#23314F] bg-[#111D32] px-4 py-3">
          <div className="flex items-center gap-2 text-xs text-[#A3B3C9]">
            {locked ? <Lock className="w-3.5 h-3.5 text-[#EF4444]" /> : <Clock className="w-3.5 h-3.5 text-[#20D9FF]" />}
            <span>{locked ? 'Season Lock Active' : 'Prediction Lock Countdown'}</span>
          </div>
          <div className="mt-1 font-mono text-sm font-bold text-[#FFC928] tabular-nums">
            {countdown.label}
          </div>
        </div>
      </div>

      {errorMsg && (
        <div className="rounded-lg border border-[#EF4444]/40 bg-[#EF4444]/10 px-4 py-3 text-sm text-[#EF4444]">
          {errorMsg}
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
        {PREDICTION_CATEGORY_META.map((cat) => {
          const saved = myMap.get(cat.key);
          const draft = drafts[cat.key];
          const currentValue = draft?.value ?? saved?.selectionValue ?? '';
          const isDirty = Boolean(draft && draft.value !== (saved?.selectionValue ?? ''));
          const justSaved = savedToast === cat.key;

          return (
            <div
              key={cat.key}
              className="flex flex-col justify-between rounded-xl border border-[#23314F] bg-[#111D32] p-5"
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <h2 className="font-display text-base font-bold text-[#F8FAFC]">{cat.title}</h2>
                  <Trophy className="w-4 h-4 text-[#FFC928] shrink-0" />
                </div>
                <p className="mt-1 text-xs text-[#A3B3C9]">{cat.hint}</p>

                <div className="mt-3 text-xs">
                  <span className="text-[#A3B3C9]">Selected: </span>
                  {saved ? (
                    <span className="font-semibold text-[#22C55E]">{saved.selectionLabel}</span>
                  ) : (
                    <span className="font-medium text-[#FFC928]">Not picked yet</span>
                  )}
                </div>
              </div>

              <div className="mt-4 space-y-2.5">
                <select
                  disabled={locked}
                  value={currentValue}
                  aria-label={`Select ${cat.title}`}
                  onChange={(e) => {
                    const val = e.target.value;
                    if (!val) return;
                    const label =
                      cat.type === 'team'
                        ? teams.find((t) => t.code === val)?.name ?? val
                        : players.find((p) => p.slug === val)?.name ?? val;
                    setDrafts((prev) => ({ ...prev, [cat.key]: { value: val, label } }));
                  }}
                  className="w-full rounded-lg border border-[#23314F] bg-[#080F1D] px-3 py-2 text-sm text-[#F8FAFC] disabled:opacity-60 focus:border-[#20D9FF] focus:outline-none"
                >
                  <option value="">
                    {cat.type === 'team' ? 'Select an IPL team...' : 'Select an IPL player...'}
                  </option>
                  {cat.type === 'team'
                    ? teams.map((t) => (
                        <option key={t.code} value={t.code}>
                          {t.code} — {t.name}
                        </option>
                      ))
                    : players.map((p) => (
                        <option key={p.slug} value={p.slug}>
                          {p.name} {p.teamCode ? `(${p.teamCode})` : '(Historical)'}
                        </option>
                      ))}
                </select>

                <button
                  type="button"
                  disabled={locked || !currentValue || savingKey === cat.key || (!isDirty && Boolean(saved))}
                  onClick={() => handleSave(cat.key)}
                  className="flex w-full items-center justify-center gap-2 rounded-lg bg-[#FFC928] px-3 py-2 text-xs font-semibold text-[#080F1D] hover:bg-[#ffd552] disabled:bg-[#192A43] disabled:text-[#A3B3C9] transition-colors cursor-pointer"
                >
                  {justSaved ? (
                    <>
                      <Check className="w-3.5 h-3.5" /> Saved
                    </>
                  ) : (
                    <>
                      <Save className="w-3.5 h-3.5" />
                      {savingKey === cat.key ? 'Saving...' : saved ? 'Update Prediction' : 'Save Prediction'}
                    </>
                  )}
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {/* Post-Lock Visibility */}
      <section className="rounded-xl border border-[#23314F] bg-[#111D32] p-6">
        <h2 className="font-display text-lg font-semibold text-[#F8FAFC]">
          Room Member Predictions
        </h2>
        {!locked ? (
          <p className="mt-2 text-sm text-[#A3B3C9]">
            All room members&apos; picks remain private while the prediction window is open. Once the IPL 2027 season lock passes, every member&apos;s locked selections will appear here.
          </p>
        ) : roomPredictions.length === 0 ? (
          <p className="mt-2 text-sm text-[#A3B3C9]">No predictions were submitted before lock.</p>
        ) : (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-[#23314F] text-xs font-medium text-[#A3B3C9]">
                  <th className="py-2 pr-4">Member</th>
                  <th className="py-2 px-3">Category</th>
                  <th className="py-2 pl-3">Locked Pick</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#23314F]/60 text-xs">
                {roomPredictions.map((rp) => (
                  <tr key={rp.id}>
                    <td className="py-2.5 pr-4 font-semibold text-[#F8FAFC]">{rp.memberName}</td>
                    <td className="py-2.5 px-3 text-[#A3B3C9]">
                      {PREDICTION_CATEGORY_META.find((c) => c.key === rp.categoryKey)?.title ?? rp.categoryKey}
                    </td>
                    <td className="py-2.5 pl-3 font-medium text-[#20D9FF]">{rp.selectionLabel}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
