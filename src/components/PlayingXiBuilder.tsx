import {
  AlertTriangle,
  CheckCircle2,
  Edit3,
  Eye,
  Lock,
  Plus,
  Share2,
  Trash2,
  Users,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { apiRequest, trackAnalyticsEvent } from '../lib/api.ts';
import type { IplPlayerSummary, IplTeam, SavedPlayingXi } from '../types/ipl.ts';
import { TeamCrest } from './TeamCrest.tsx';

interface PlayingXiBuilderProps {
  roomCode?: string | null;
  isRoomClosed?: boolean;
  myXis?: SavedPlayingXi[];
  sharedXis?: SavedPlayingXi[];
  onRefreshWorkspace?: () => Promise<void> | void;
  onPromptCreateRoom?: () => void;
}

export function PlayingXiBuilder({
  roomCode,
  isRoomClosed = false,
  myXis = [],
  sharedXis = [],
  onRefreshWorkspace,
  onPromptCreateRoom,
}: PlayingXiBuilderProps) {
  const [teams, setTeams] = useState<IplTeam[]>([]);
  const [selectedTeamCode, setSelectedTeamCode] = useState('CSK');
  const [squad, setSquad] = useState<IplPlayerSummary[]>([]);
  const [loadingSquad, setLoadingSquad] = useState(true);

  // Builder state
  const [editingXiId, setEditingXiId] = useState<number | null>(null);
  const [xiName, setXiName] = useState('Balanced First-Choice XI');
  const [starterIds, setStarterIds] = useState<number[]>([]);
  const [captainId, setCaptainId] = useState<number | null>(null);
  const [viceCaptainId, setViceCaptainId] = useState<number | null>(null);
  const [impactPlayerId, setImpactPlayerId] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);
  const [feedbackMsg, setFeedbackMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [viewMode, setViewMode] = useState<'builder' | 'shared'>('builder');
  const [inspectSharedXi, setInspectSharedXi] = useState<SavedPlayingXi | null>(null);

  useEffect(() => {
    trackAnalyticsEvent({
      eventType: 'xi_builder_open',
      path: roomCode ? `/room/${roomCode}/xi-builder` : '/xi-builder',
      roomCode: roomCode || undefined,
    });
  }, [roomCode]);

  useEffect(() => {
    apiRequest<{ teams: IplTeam[] }>('/api/ipl/teams')
      .then((res) => setTeams(res.teams))
      .catch(() => {});
  }, []);

  useEffect(() => {
    let active = true;
    setLoadingSquad(true);
    apiRequest<{ squad: IplPlayerSummary[] }>(`/api/ipl/teams/${selectedTeamCode}`)
      .then((res) => {
        if (active) setSquad(res.squad);
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoadingSquad(false);
      });
    return () => {
      active = false;
    };
  }, [selectedTeamCode]);

  const squadMap = useMemo(() => new Map(squad.map((p) => [p.id, p])), [squad]);

  const selectedStarters = useMemo(
    () => starterIds.map((id) => squadMap.get(id)).filter((p): p is IplPlayerSummary => Boolean(p)),
    [starterIds, squadMap],
  );

  const impactPlayer = useMemo(
    () => (impactPlayerId ? squadMap.get(impactPlayerId) ?? null : null),
    [impactPlayerId, squadMap],
  );

  const overseasCount = useMemo(
    () => selectedStarters.filter((p) => p.isOverseas).length,
    [selectedStarters],
  );

  const wkCount = useMemo(
    () =>
      selectedStarters.filter((p) => p.isWicketkeeper || p.role === 'Wicketkeeper').length,
    [selectedStarters],
  );

  const bowlingCount = useMemo(
    () =>
      selectedStarters.filter((p) => p.role === 'Bowler' || p.role === 'All-Rounder').length,
    [selectedStarters],
  );

  const validationErrors = useMemo(() => {
    const errs: string[] = [];
    if (starterIds.length !== 11) {
      errs.push(`Select exactly 11 starting players (${starterIds.length} of 11 selected).`);
    }
    if (overseasCount > 4) {
      errs.push(`Maximum 4 overseas players allowed (${overseasCount} of 4).`);
    }
    if (!captainId || !starterIds.includes(captainId)) {
      errs.push('Designate a Captain from your 11 starters.');
    }
    if (!viceCaptainId || !starterIds.includes(viceCaptainId)) {
      errs.push('Designate a Vice-Captain from your 11 starters.');
    }
    if (captainId && viceCaptainId && captainId === viceCaptainId) {
      errs.push('Captain and Vice-Captain must be different players.');
    }
    return errs;
  }, [starterIds, overseasCount, captainId, viceCaptainId]);

  const tacticalWarnings = useMemo(() => {
    const warns: string[] = [];
    if (starterIds.length > 0 && wkCount === 0) {
      warns.push('No wicketkeeper selected in the starting 11.');
    }
    if (starterIds.length >= 6 && bowlingCount < 4) {
      warns.push(`Fewer than 4 bowling options selected (${bowlingCount} currently).`);
    }
    return warns;
  }, [starterIds.length, wkCount, bowlingCount]);

  // Organize starters visually into cricket field formation rows
  const pitchFormation = useMemo(() => {
    const topOrder = selectedStarters.filter(
      (p) => p.role === 'Batter' || p.role === 'Wicketkeeper',
    );
    const allRounders = selectedStarters.filter((p) => p.role === 'All-Rounder');
    const bowlers = selectedStarters.filter((p) => p.role === 'Bowler');
    return {
      openersAndTop: topOrder.slice(0, 3),
      middleAndWk: topOrder.slice(3),
      allRounders,
      bowlers,
    };
  }, [selectedStarters]);

  const handleTeamSwitch = (code: string) => {
    setSelectedTeamCode(code);
    setEditingXiId(null);
    setStarterIds([]);
    setCaptainId(null);
    setViceCaptainId(null);
    setImpactPlayerId(null);
    setFeedbackMsg(null);
  };

  const toggleStarter = (player: IplPlayerSummary) => {
    setFeedbackMsg(null);
    if (starterIds.includes(player.id)) {
      setStarterIds((prev) => prev.filter((id) => id !== player.id));
      if (captainId === player.id) setCaptainId(null);
      if (viceCaptainId === player.id) setViceCaptainId(null);
      return;
    }

    if (starterIds.length >= 11) {
      setFeedbackMsg({ type: 'err', text: 'Starting XI already has 11 players. Deselect one first.' });
      return;
    }
    if (player.isOverseas && overseasCount >= 4) {
      setFeedbackMsg({ type: 'err', text: 'Overseas cap reached (4 of 4). Remove an overseas player first.' });
      return;
    }

    if (impactPlayerId === player.id) {
      setImpactPlayerId(null);
    }
    setStarterIds((prev) => [...prev, player.id]);
  };

  const toggleImpactPlayer = (playerId: number) => {
    if (starterIds.includes(playerId)) {
      setFeedbackMsg({ type: 'err', text: 'Impact Player must be chosen outside the starting 11.' });
      return;
    }
    setImpactPlayerId((prev) => (prev === playerId ? null : playerId));
  };

  const handleSaveXi = async (shareAfterSave = false) => {
    if (isRoomClosed) return;
    if (!roomCode) {
      onPromptCreateRoom?.();
      return;
    }
    if (validationErrors.length > 0) {
      setFeedbackMsg({ type: 'err', text: validationErrors[0] });
      return;
    }

    setSaving(true);
    setFeedbackMsg(null);
    try {
      const payload = {
        name: xiName,
        teamCode: selectedTeamCode,
        starterIds,
        captainId,
        viceCaptainId,
        impactPlayerId,
        isShared: shareAfterSave,
      };
      if (editingXiId) {
        await apiRequest(`/api/rooms/${roomCode}/xis/${editingXiId}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
        setFeedbackMsg({ type: 'ok', text: 'Playing XI updated.' });
      } else {
        await apiRequest(`/api/rooms/${roomCode}/xis`, {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        setFeedbackMsg({
          type: 'ok',
          text: shareAfterSave ? 'Playing XI saved and shared with room members.' : 'Playing XI saved privately.',
        });
      }
      setEditingXiId(null);
      await onRefreshWorkspace?.();
    } catch (err) {
      setFeedbackMsg({ type: 'err', text: err instanceof Error ? err.message : 'Failed to save XI.' });
    } finally {
      setSaving(false);
    }
  };

  const loadSavedXiForEdit = (xi: SavedPlayingXi) => {
    setSelectedTeamCode(xi.teamCode);
    setEditingXiId(xi.id);
    setXiName(xi.name);
    setStarterIds(xi.starterIds);
    setCaptainId(xi.captainId);
    setViceCaptainId(xi.viceCaptainId);
    setImpactPlayerId(xi.impactPlayerId);
    setViewMode('builder');
    setFeedbackMsg(null);
  };

  const handleToggleShare = async (xi: SavedPlayingXi) => {
    if (!roomCode || isRoomClosed) return;
    try {
      await apiRequest(`/api/rooms/${roomCode}/xis/${xi.id}/share`, {
        method: 'PATCH',
        body: JSON.stringify({ isShared: !xi.isShared }),
      });
      await onRefreshWorkspace?.();
    } catch {
      // ignore
    }
  };

  const handleDeleteXi = async (xiId: number) => {
    if (!roomCode || isRoomClosed) return;
    try {
      await apiRequest(`/api/rooms/${roomCode}/xis/${xiId}`, { method: 'DELETE' });
      if (editingXiId === xiId) {
        setEditingXiId(null);
        setStarterIds([]);
      }
      await onRefreshWorkspace?.();
    } catch {
      // ignore
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold text-[#F8FAFC] sm:text-3xl">
            Playing XI Builder
          </h1>
          <p className="mt-1 text-sm text-[#A3B3C9]">
            Select 11 starters, Captain, Vice-Captain, and 1 Impact Player on the tactical pitch.
          </p>
        </div>

        {roomCode && (
          <div className="inline-flex rounded-lg border border-[#23314F] bg-[#111D32] p-1">
            <button
              type="button"
              onClick={() => setViewMode('builder')}
              className={`rounded-md px-3.5 py-1.5 text-xs font-semibold cursor-pointer ${
                viewMode === 'builder' ? 'bg-[#168BFF] text-[#F8FAFC]' : 'text-[#A3B3C9]'
              }`}
            >
              My Pitch Builder ({myXis.length})
            </button>
            <button
              type="button"
              onClick={() => setViewMode('shared')}
              className={`rounded-md px-3.5 py-1.5 text-xs font-semibold cursor-pointer ${
                viewMode === 'shared' ? 'bg-[#168BFF] text-[#F8FAFC]' : 'text-[#A3B3C9]'
              }`}
            >
              Shared Room XIs ({sharedXis.length})
            </button>
          </div>
        )}
      </div>

      {viewMode === 'shared' && roomCode ? (
        <div className="space-y-4">
          {sharedXis.length === 0 ? (
            <div className="rounded-xl border border-[#23314F] bg-[#111D32] p-8 text-center">
              <Users className="mx-auto h-8 w-8 text-[#A3B3C9]" />
              <p className="mt-2 text-sm text-[#A3B3C9]">
                No room members have shared a Playing XI yet. Your XIs stay private until you choose Share.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {sharedXis.map((xi) => (
                <div
                  key={xi.id}
                  className="rounded-xl border border-[#23314F] bg-[#111D32] p-5 flex items-center justify-between gap-4"
                >
                  <div className="flex items-center gap-3.5">
                    <TeamCrest code={xi.teamCode} />
                    <div>
                      <div className="text-xs text-[#20D9FF]">
                        {xi.teamCode} · Shared by {xi.ownerName}
                      </div>
                      <h3 className="font-display text-base font-bold text-[#F8FAFC]">{xi.name}</h3>
                      <div className="mt-1 text-xs text-[#A3B3C9] tabular-nums">
                        11 Starters {xi.impactPlayerId ? '+ 1 Impact Player' : ''}
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setInspectSharedXi(xi)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#23314F] bg-[#192A43] px-3 py-2 text-xs font-medium text-[#F8FAFC] hover:border-[#20D9FF] cursor-pointer"
                  >
                    <Eye className="w-3.5 h-3.5" />
                    Inspect
                  </button>
                </div>
              ))}
            </div>
          )}

          {inspectSharedXi && (
            <SharedXiInspectModal
              xi={inspectSharedXi}
              onClose={() => setInspectSharedXi(null)}
            />
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
          {/* Left Column: Franchise & Squad Selector */}
          <div className="xl:col-span-5 space-y-4">
            <div className="rounded-xl border border-[#23314F] bg-[#111D32] p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <label htmlFor="xi-franchise-select" className="text-xs font-medium text-[#A3B3C9]">
                  Select IPL Franchise
                </label>
                <span className="font-mono text-xs text-[#20D9FF] tabular-nums">
                  Overseas {overseasCount} of 4
                </span>
              </div>
              <select
                id="xi-franchise-select"
                value={selectedTeamCode}
                onChange={(e) => handleTeamSwitch(e.target.value)}
                className="w-full rounded-lg border border-[#23314F] bg-[#080F1D] px-3.5 py-2.5 text-sm font-medium text-[#F8FAFC] focus:border-[#20D9FF] focus:outline-none"
              >
                {teams.map((t) => (
                  <option key={t.code} value={t.code}>
                    {t.code} — {t.name}
                  </option>
                ))}
              </select>

              <div>
                <label htmlFor="xi-title-input" className="block text-xs font-medium text-[#A3B3C9]">
                  Lineup Name
                </label>
                <input
                  id="xi-title-input"
                  type="text"
                  value={xiName}
                  onChange={(e) => setXiName(e.target.value)}
                  maxLength={50}
                  className="mt-1 w-full rounded-lg border border-[#23314F] bg-[#080F1D] px-3.5 py-2 text-sm text-[#F8FAFC] focus:border-[#20D9FF] focus:outline-none"
                />
              </div>
            </div>

            {/* Squad List */}
            <div className="rounded-xl border border-[#23314F] bg-[#111D32] p-4">
              <div className="flex items-center justify-between pb-3 border-b border-[#23314F]">
                <h2 className="font-display text-sm font-semibold text-[#F8FAFC]">
                  {selectedTeamCode} 2027 Squad ({squad.length})
                </h2>
                <span className="text-xs text-[#A3B3C9] tabular-nums">
                  {starterIds.length}/11 Starters
                </span>
              </div>

              {loadingSquad ? (
                <div className="mt-3 space-y-2">
                  {Array.from({ length: 6 }).map((_, i) => (
                    <div key={i} className="h-12 animate-pulse rounded-lg bg-[#080F1D]" />
                  ))}
                </div>
              ) : (
                <div className="mt-3 max-h-[520px] space-y-2 overflow-y-auto pr-1">
                  {squad.map((p) => {
                    const isStarter = starterIds.includes(p.id);
                    const isImpact = impactPlayerId === p.id;
                    const isCap = captainId === p.id;
                    const isVc = viceCaptainId === p.id;
                    return (
                      <div
                        key={p.id}
                        className={`rounded-lg border p-2.5 transition-colors ${
                          isStarter
                            ? 'border-[#20D9FF]/60 bg-[#192A43]'
                            : isImpact
                            ? 'border-[#7547FF]/70 bg-[#7547FF]/10'
                            : 'border-[#23314F] bg-[#080F1D]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 text-sm font-semibold text-[#F8FAFC] truncate">
                              <span className="truncate">{p.name}</span>
                              {p.isOverseas && (
                                <span className="font-mono text-[10px] text-[#FFC928] shrink-0">
                                  OS
                                </span>
                              )}
                            </div>
                            <div className="text-xs text-[#A3B3C9]">
                              {p.role} · {p.isOverseas ? p.country : 'India'}
                            </div>
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0">
                            {isStarter && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (viceCaptainId === p.id) setViceCaptainId(null);
                                    setCaptainId(isCap ? null : p.id);
                                  }}
                                  className={`rounded px-2 py-1 font-mono text-xs font-bold cursor-pointer ${
                                    isCap
                                      ? 'bg-[#FFC928] text-[#080F1D]'
                                      : 'border border-[#23314F] bg-[#080F1D] text-[#A3B3C9] hover:text-[#F8FAFC]'
                                  }`}
                                  title="Set as Captain"
                                >
                                  C
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (captainId === p.id) setCaptainId(null);
                                    setViceCaptainId(isVc ? null : p.id);
                                  }}
                                  className={`rounded px-2 py-1 font-mono text-xs font-bold cursor-pointer ${
                                    isVc
                                      ? 'bg-[#20D9FF] text-[#080F1D]'
                                      : 'border border-[#23314F] bg-[#080F1D] text-[#A3B3C9] hover:text-[#F8FAFC]'
                                  }`}
                                  title="Set as Vice-Captain"
                                >
                                  VC
                                </button>
                              </>
                            )}

                            {!isStarter && (
                              <button
                                type="button"
                                onClick={() => toggleImpactPlayer(p.id)}
                                className={`rounded px-2 py-1 text-xs font-semibold cursor-pointer ${
                                  isImpact
                                    ? 'bg-[#7547FF] text-[#F8FAFC]'
                                    : 'border border-[#23314F] bg-[#111D32] text-[#A3B3C9] hover:text-[#F8FAFC]'
                                }`}
                                title="Select as Impact Player"
                              >
                                IMP
                              </button>
                            )}

                            <button
                              type="button"
                              onClick={() => toggleStarter(p)}
                              className={`rounded px-2.5 py-1 text-xs font-semibold cursor-pointer ${
                                isStarter
                                  ? 'bg-[#EF4444]/20 text-[#EF4444] hover:bg-[#EF4444]/30'
                                  : 'bg-[#168BFF] text-[#F8FAFC] hover:bg-[#3199ff]'
                              }`}
                            >
                              {isStarter ? 'Remove' : 'Add'}
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          {/* Right Column: Visual Cricket Pitch + Rules + Saved XIs */}
          <div className="xl:col-span-7 space-y-5">
            {/* Visual Cricket Pitch */}
            <div className="relative overflow-hidden rounded-2xl border border-[#23314F] bg-gradient-to-b from-[#0b2a22] via-[#0e3b2b] to-[#08221b] p-5 sm:p-6">
              {/* Stadium Turf Markings */}
              <svg
                viewBox="0 0 600 440"
                className="pointer-events-none absolute inset-0 h-full w-full opacity-25"
                preserveAspectRatio="none"
                aria-hidden="true"
              >
                <ellipse
                  cx="300"
                  cy="220"
                  rx="275"
                  ry="200"
                  fill="none"
                  stroke="#20D9FF"
                  strokeWidth="1.5"
                  strokeDasharray="6 6"
                />
                <ellipse
                  cx="300"
                  cy="220"
                  rx="165"
                  ry="120"
                  fill="none"
                  stroke="#F8FAFC"
                  strokeWidth="1"
                />
                <rect
                  x="275"
                  y="145"
                  width="50"
                  height="150"
                  rx="4"
                  fill="#D6B98C"
                  fillOpacity="0.22"
                  stroke="#F8FAFC"
                  strokeOpacity="0.35"
                />
              </svg>

              <div className="relative z-10 flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-white/10">
                <div className="flex items-center gap-2.5">
                  <TeamCrest code={selectedTeamCode} size="sm" />
                  <div>
                    <div className="font-display text-base font-bold text-[#F8FAFC]">
                      {xiName || 'Playing XI'}
                    </div>
                    <div className="text-xs text-[#A3B3C9] tabular-nums">
                      Starters {starterIds.length}/11 · Overseas {overseasCount}/4 · Bowlers {bowlingCount}
                    </div>
                  </div>
                </div>
                {impactPlayer && (
                  <div className="rounded-lg border border-[#7547FF]/60 bg-[#080F1D]/85 px-3 py-1.5 text-xs">
                    <span className="text-[#A3B3C9]">Impact Player: </span>
                    <span className="font-semibold text-[#F8FAFC]">{impactPlayer.name}</span>
                  </div>
                )}
              </div>

              {selectedStarters.length === 0 ? (
                <div className="relative z-10 flex min-h-[300px] flex-col items-center justify-center text-center">
                  <p className="max-w-sm text-sm text-[#F8FAFC]/90">
                    Add 11 players from the {selectedTeamCode} squad on the left to populate the cricket pitch.
                  </p>
                </div>
              ) : (
                <div className="relative z-10 mt-5 space-y-5">
                  <PitchLineRow
                    label="Top Order & Wicketkeepers"
                    players={[...pitchFormation.openersAndTop, ...pitchFormation.middleAndWk]}
                    captainId={captainId}
                    viceCaptainId={viceCaptainId}
                    onRemove={(p) => toggleStarter(p)}
                  />
                  <PitchLineRow
                    label="All-Rounders"
                    players={pitchFormation.allRounders}
                    captainId={captainId}
                    viceCaptainId={viceCaptainId}
                    onRemove={(p) => toggleStarter(p)}
                  />
                  <PitchLineRow
                    label="Bowling Attack"
                    players={pitchFormation.bowlers}
                    captainId={captainId}
                    viceCaptainId={viceCaptainId}
                    onRemove={(p) => toggleStarter(p)}
                  />
                </div>
              )}
            </div>

            {/* Tactical Warnings & Rules */}
            {(tacticalWarnings.length > 0 || validationErrors.length > 0) && (
              <div className="rounded-xl border border-[#23314F] bg-[#111D32] p-4 space-y-2">
                {tacticalWarnings.map((w) => (
                  <div key={w} className="flex items-center gap-2 text-xs text-[#FFC928]">
                    <AlertTriangle className="w-4 h-4 shrink-0" />
                    <span>{w}</span>
                  </div>
                ))}
                {validationErrors.map((e) => (
                  <div key={e} className="flex items-center gap-2 text-xs text-[#A3B3C9]">
                    <CheckCircle2 className="w-4 h-4 text-[#168BFF] shrink-0" />
                    <span>{e}</span>
                  </div>
                ))}
              </div>
            )}

            {feedbackMsg && (
              <div
                className={`rounded-lg border px-4 py-3 text-sm ${
                  feedbackMsg.type === 'ok'
                    ? 'border-[#22C55E]/40 bg-[#22C55E]/10 text-[#22C55E]'
                    : 'border-[#EF4444]/40 bg-[#EF4444]/10 text-[#EF4444]'
                }`}
              >
                {feedbackMsg.text}
              </div>
            )}

            {/* Action Buttons */}
            <div className="flex flex-wrap items-center gap-3">
              {roomCode && isRoomClosed ? (
                <div className="rounded-lg border border-[#EF4444]/40 bg-[#EF4444]/10 px-4 py-2.5 text-xs text-[#EF4444]">
                  This room is permanently closed (read-only). Saved XIs cannot be added or modified.
                </div>
              ) : roomCode ? (
                <>
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => handleSaveXi(false)}
                    className="inline-flex items-center gap-2 rounded-lg bg-[#FFC928] px-5 py-2.5 text-sm font-semibold text-[#080F1D] hover:bg-[#ffd552] disabled:opacity-50 cursor-pointer"
                  >
                    <Lock className="w-4 h-4" />
                    {editingXiId ? 'Save Changes' : 'Save Private XI'}
                  </button>
                  {!editingXiId && (
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => handleSaveXi(true)}
                      className="inline-flex items-center gap-2 rounded-lg border border-[#23314F] bg-[#192A43] px-4 py-2.5 text-sm font-medium text-[#F8FAFC] hover:border-[#20D9FF] disabled:opacity-50 cursor-pointer"
                    >
                      <Share2 className="w-4 h-4 text-[#20D9FF]" />
                      Save & Share with Room
                    </button>
                  )}
                  {editingXiId && (
                    <button
                      type="button"
                      onClick={() => {
                        setEditingXiId(null);
                        setStarterIds([]);
                        setCaptainId(null);
                        setViceCaptainId(null);
                        setImpactPlayerId(null);
                      }}
                      className="inline-flex items-center gap-2 rounded-lg border border-[#23314F] px-4 py-2.5 text-sm text-[#A3B3C9] hover:text-[#F8FAFC] cursor-pointer"
                    >
                      <Plus className="w-4 h-4" /> New XI
                    </button>
                  )}
                </>
              ) : (
                <button
                  type="button"
                  onClick={onPromptCreateRoom}
                  className="inline-flex items-center gap-2 rounded-lg bg-[#FFC928] px-5 py-2.5 text-sm font-semibold text-[#080F1D] hover:bg-[#ffd552] cursor-pointer"
                >
                  Create or Join Room to Save & Share XIs
                </button>
              )}
            </div>

            {/* Saved XIs List */}
            {roomCode && myXis.length > 0 && (
              <div className="rounded-xl border border-[#23314F] bg-[#111D32] p-5">
                <h3 className="font-display text-base font-semibold text-[#F8FAFC]">
                  Your Saved Playing XIs ({myXis.length})
                </h3>
                <div className="mt-3 space-y-2.5">
                  {myXis.map((xi) => (
                    <div
                      key={xi.id}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#23314F] bg-[#080F1D] p-3.5"
                    >
                      <div className="flex items-center gap-3">
                        <TeamCrest code={xi.teamCode} size="sm" />
                        <div>
                          <div className="text-sm font-semibold text-[#F8FAFC]">{xi.name}</div>
                          <div className="text-xs text-[#A3B3C9]">
                            {xi.teamCode} · {xi.isShared ? 'Shared with room' : 'Private'}
                          </div>
                        </div>
                      </div>

                      {!isRoomClosed && (
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => handleToggleShare(xi)}
                            className="rounded-lg border border-[#23314F] bg-[#111D32] px-3 py-1.5 text-xs font-medium text-[#F8FAFC] hover:border-[#20D9FF] cursor-pointer"
                          >
                            {xi.isShared ? 'Make Private' : 'Share'}
                          </button>
                          <button
                            type="button"
                            onClick={() => loadSavedXiForEdit(xi)}
                            className="rounded-lg border border-[#23314F] bg-[#111D32] p-1.5 text-[#A3B3C9] hover:text-[#F8FAFC] cursor-pointer"
                            aria-label={`Edit ${xi.name}`}
                          >
                            <Edit3 className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteXi(xi.id)}
                            className="rounded-lg border border-[#23314F] bg-[#111D32] p-1.5 text-[#A3B3C9] hover:text-[#EF4444] cursor-pointer"
                            aria-label={`Delete ${xi.name}`}
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function PitchLineRow({
  label,
  players,
  captainId,
  viceCaptainId,
  onRemove,
}: {
  label: string;
  players: IplPlayerSummary[];
  captainId: number | null;
  viceCaptainId: number | null;
  onRemove: (player: IplPlayerSummary) => void;
}) {
  if (players.length === 0) return null;
  return (
    <div>
      <div className="mb-2 text-center text-[11px] font-medium text-[#F8FAFC]/75">{label}</div>
      <div className="flex flex-wrap justify-center gap-2.5">
        {players.map((p) => {
          const isC = captainId === p.id;
          const isVc = viceCaptainId === p.id;
          return (
            <button
              key={p.id}
              type="button"
              onClick={() => onRemove(p)}
              title="Click to remove from Starting 11"
              className="group min-w-[118px] rounded-xl border border-[#23314F] bg-[#080F1D]/92 px-3 py-2 text-center transition-colors hover:border-[#EF4444] cursor-pointer"
            >
              <div className="flex items-center justify-center gap-1 text-xs font-semibold text-[#F8FAFC]">
                <span className="truncate max-w-[100px]">{p.name}</span>
                {isC && <span className="font-mono text-[#FFC928]">(C)</span>}
                {isVc && <span className="font-mono text-[#20D9FF]">(VC)</span>}
              </div>
              <div className="mt-0.5 text-[11px] text-[#A3B3C9]">
                {p.role}
                {p.isOverseas ? ' · OS' : ''}
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}

function SharedXiInspectModal({ xi, onClose }: { xi: SavedPlayingXi; onClose: () => void }) {
  const [squad, setSquad] = useState<IplPlayerSummary[]>([]);

  useEffect(() => {
    apiRequest<{ squad: IplPlayerSummary[] }>(`/api/ipl/teams/${xi.teamCode}`)
      .then((res) => setSquad(res.squad))
      .catch(() => {});
  }, [xi.teamCode]);

  const map = new Map(squad.map((p) => [p.id, p]));

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#080F1D]/85 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
    >
      <div className="w-full max-w-lg rounded-xl border border-[#23314F] bg-[#111D32] p-6">
        <div className="flex items-start justify-between gap-4">
          <div>
            <div className="text-xs text-[#20D9FF]">
              {xi.teamCode} · Shared by {xi.ownerName}
            </div>
            <h3 className="mt-1 font-display text-xl font-bold text-[#F8FAFC]">{xi.name}</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-[#23314F] px-3 py-1 text-xs text-[#A3B3C9] hover:text-[#F8FAFC] cursor-pointer"
          >
            Close
          </button>
        </div>

        <div className="mt-4 max-h-96 space-y-1.5 overflow-y-auto">
          {xi.starterIds.map((pid, idx) => {
            const p = map.get(pid);
            return (
              <div
                key={pid}
                className="flex items-center justify-between rounded-lg border border-[#23314F] bg-[#080F1D] px-3 py-2 text-sm"
              >
                <span className="text-[#F8FAFC]">
                  <span className="mr-2 font-mono text-xs text-[#A3B3C9]">{idx + 1}.</span>
                  {p ? p.name : `Player #${pid}`}
                  {xi.captainId === pid && (
                    <span className="ml-2 font-mono text-xs text-[#FFC928]">(C)</span>
                  )}
                  {xi.viceCaptainId === pid && (
                    <span className="ml-2 font-mono text-xs text-[#20D9FF]">(VC)</span>
                  )}
                </span>
                <span className="text-xs text-[#A3B3C9]">
                  {p ? `${p.role}${p.isOverseas ? ' · OS' : ''}` : ''}
                </span>
              </div>
            );
          })}
          {xi.impactPlayerId && (
            <div className="flex items-center justify-between rounded-lg border border-[#7547FF]/50 bg-[#7547FF]/10 px-3 py-2 text-sm">
              <span className="text-[#F8FAFC]">
                Impact Player: {map.get(xi.impactPlayerId)?.name ?? `Player #${xi.impactPlayerId}`}
              </span>
              <span className="text-xs text-[#20D9FF]">Impact</span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
