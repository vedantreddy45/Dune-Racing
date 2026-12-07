import React from 'react';
import { Flag, Globe, KeyRound, Play, SlidersHorizontal, Timer, Trophy, Users, Wind } from 'lucide-react';
import { TrialTargets } from './TrialTargets';
import { formatRaceTime } from '../game/leaderboard';
import { driftTargets, loadDriftBest } from '../game/driftAttack';
import { loadTimeTrial } from '../game/timeTrial';
import { TRACK_LIST, TRACKS } from '../game/tracks';
import {
  AI_DIFFICULTIES,
  AiDifficulty,
  DISTANCE_OPTIONS,
  GraphicsQuality,
  GRAPHICS_QUALITIES,
  MainMode,
  MultiplayerKind,
  TrackDistanceKm,
  TrackId,
} from '../game/types';

const EVENTS = [
  { id: 'solo', name: 'Solo Sprint', description: 'Race against AI', Icon: Flag },
  { id: 'timeTrial', name: 'Time Trial', description: 'Beat your ghost', Icon: Timer },
  { id: 'driftAttack', name: 'Drift Attack', description: 'Chain clean slides', Icon: Wind },
  { id: 'multiplayer', name: 'Multiplayer', description: 'Online or split-screen', Icon: Users },
] as const;

interface TitleOverlayProps {
  mainMode: MainMode;
  multiplayerKind: MultiplayerKind;
  trackId: TrackId;
  distanceKm: TrackDistanceKm;
  maxOpponents: number;
  aiDifficulty: AiDifficulty;
  graphicsQuality: GraphicsQuality;
  onGraphicsQualityChange: (quality: GraphicsQuality) => void;
  onAiDifficultyChange: (next: AiDifficulty) => void;
  joinKeyInput: string;
  roomError: string | null;
  connectingRoom: boolean;
  onMainModeChange: (next: MainMode) => void;
  onMultiplayerKindChange: (next: MultiplayerKind) => void;
  onTrackChange: (trackId: TrackId) => void;
  onDistanceChange: (km: TrackDistanceKm) => void;
  onMaxOpponentsChange: (count: number) => void;
  onJoinKeyChange: (val: string) => void;
  onStartLocalRace: () => void;
  onCreateOnlineRoom: () => void;
  onJoinOnlineRoom: (key: string) => void;
  onOpenGarage: () => void;
  onOpenLeaderboard: () => void;
  onOpenMedalBoard: () => void;
}

export const TitleOverlay: React.FC<TitleOverlayProps> = ({
  mainMode,
  multiplayerKind,
  trackId,
  distanceKm,
  maxOpponents,
  aiDifficulty,
  graphicsQuality,
  onAiDifficultyChange,
  onGraphicsQualityChange,
  joinKeyInput,
  roomError,
  connectingRoom,
  onMainModeChange,
  onMultiplayerKindChange,
  onTrackChange,
  onDistanceChange,
  onMaxOpponentsChange,
  onJoinKeyChange,
  onStartLocalRace,
  onCreateOnlineRoom,
  onJoinOnlineRoom,
  onOpenGarage,
  onOpenLeaderboard,
  onOpenMedalBoard,
}) => {
  const course = TRACKS[trackId];
  const personalBest = React.useMemo(() => mainMode === 'timeTrial'
    ? loadTimeTrial(trackId, distanceKm)?.time : undefined, [mainMode, trackId, distanceKm]);
  const isDriftAttack = mainMode === 'driftAttack';
  const driftBest = React.useMemo(() => isDriftAttack ? loadDriftBest(trackId, distanceKm) : 0,
    [isDriftAttack, trackId, distanceKm]);
  const scores = driftTargets(trackId, distanceKm);
  const isOnlineSetup = mainMode === 'multiplayer' && multiplayerKind === 'online';
  const opponentChoices = mainMode === 'multiplayer' ? [2, 3, 4, 5] : [1, 2, 3, 4, 5];

  return (
    <div className="race-menu fixed inset-0 z-10 overflow-y-auto">
      <header className="race-menu-header flex items-start justify-between flex-wrap gap-x-4">
        <h1>DUNE <em>RACING</em></h1>
        <label className="mb-3 flex items-center gap-2 rounded-md border border-white/20 bg-slate-950/80 px-2.5 py-1.5 text-xs text-slate-300">
          Graphics
          <select value={graphicsQuality} onChange={(event) => {
            const quality = GRAPHICS_QUALITIES.find((item) => item === event.target.value);
            if (quality) onGraphicsQualityChange(quality);
          }} className="rounded bg-slate-900 px-1.5 py-1 text-slate-50 capitalize cursor-pointer">
            {GRAPHICS_QUALITIES.map((quality) => <option key={quality} value={quality}>{quality}</option>)}
          </select>
        </label>
      </header>
      <div className="race-menu-layout">
      <div className="race-setup pointer-events-auto">
        <div className="race-setup-panel flex flex-col gap-3">
          <div className="grid grid-cols-2 gap-1.5" aria-label="Race events">
            {EVENTS.map(({ id, name, description, Icon }) => {
              const selected = id === mainMode;
              return (
                <button type="button" key={id} aria-pressed={selected} onClick={() => onMainModeChange(id)}
                  className={`flex min-h-12 gap-2 items-center rounded-md border px-2.5 py-1.5 text-left cursor-pointer transition-colors ${
                    selected ? 'text-cyan-50 border-cyan-400/75 bg-cyan-950/90'
                      : 'text-slate-200 border-white/10 bg-slate-950/70 hover:bg-slate-800'
                  }`}>
                  <Icon className={`size-4 shrink-0 ${selected ? 'text-cyan-300' : 'text-slate-400'}`} aria-hidden="true" />
                  <span className="flex min-w-0 flex-col">
                    <strong className="font-display text-xs sm:text-sm leading-tight">{name}</strong>
                    <span className="text-[10px] text-slate-300 leading-snug">{description}</span>
                  </span>
                </button>
              );
            })}
          </div>

          {/* Multiplayer Sub-mode + Max Opponents (2..5) */}
          {mainMode === 'multiplayer' ? (
            <div className="flex flex-col gap-2 p-2.5 rounded-lg bg-[#090c12]/75 border border-white/10">
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => onMultiplayerKindChange('online')}
                  className={`px-2.5 py-1.5 rounded-md text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                    multiplayerKind === 'online'
                      ? 'bg-sky-500 text-slate-950'
                      : 'bg-white/5 text-slate-300 hover:text-white'
                  }`}
                >
                  <Globe className="w-3.5 h-3.5" />
                  <span>Online (Key)</span>
                </button>
                <button
                  type="button"
                  onClick={() => onMultiplayerKindChange('splitscreen')}
                  className={`px-2.5 py-1.5 rounded-md text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                    multiplayerKind === 'splitscreen'
                      ? 'bg-sky-500 text-slate-950'
                      : 'bg-white/5 text-slate-300 hover:text-white'
                  }`}
                >
                  <Users className="w-3.5 h-3.5" />
                  <span>Split-Screen</span>
                </button>
              </div>

              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  Max Opponents (2–5)
                </span>
                <div className="flex items-center gap-1">
                  {opponentChoices.map((cnt) => (
                    <button
                      key={cnt}
                      type="button"
                      onClick={() => onMaxOpponentsChange(cnt)}
                      className={`w-8 py-1 rounded text-xs font-bold font-mono-num border transition-colors cursor-pointer ${
                        maxOpponents === cnt
                          ? 'bg-orange-500 border-orange-400 text-slate-950'
                          : 'bg-[#090c12] border-white/10 text-slate-300 hover:border-white/25'
                      }`}
                    >
                      {cnt}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          ) : mainMode === 'solo' ? (
            <div className="flex items-center justify-between gap-2 px-1">
              <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                AI Opponents
              </span>
              <div className="flex items-center gap-1">
                {opponentChoices.map((cnt) => (
                  <button
                    key={cnt}
                    type="button"
                    onClick={() => onMaxOpponentsChange(cnt)}
                    className={`w-8 py-1 rounded text-xs font-bold font-mono-num border transition-colors cursor-pointer ${
                      maxOpponents === cnt
                        ? 'bg-orange-500 border-orange-400 text-slate-950'
                        : 'bg-[#090c12] border-white/10 text-slate-300 hover:border-white/25'
                    }`}
                  >
                    {cnt}
                  </button>
                ))}
              </div>
            </div>
          ) : null}

          {!isOnlineSetup && mainMode !== 'timeTrial' && !isDriftAttack && (
            <fieldset className="flex items-center justify-between gap-2 px-1" aria-label="AI difficulty">
              <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">AI Difficulty</span>
              <div className="flex gap-1">
                {AI_DIFFICULTIES.map((level) => (
                  <button key={level} type="button" aria-pressed={aiDifficulty === level}
                    onClick={() => onAiDifficultyChange(level)}
                    className={`px-2 py-1 rounded border text-xs font-bold capitalize cursor-pointer ${
                      aiDifficulty === level ? 'bg-orange-500 border-orange-400 text-slate-950'
                        : 'bg-[#090c12] border-white/10 text-slate-300 hover:border-white/25'
                    }`}>
                    {level}
                  </button>
                ))}
              </div>
            </fieldset>
          )}

          {mainMode === 'timeTrial' && (
            <div className="flex flex-col gap-2">
              <div className="flex flex-wrap items-baseline justify-between gap-1.5">
                <p className="text-xs text-slate-300">
                  {personalBest == null ? 'Set a time to unlock your personal ghost.' : `Personal best ${formatRaceTime(personalBest)}`}
                </p>
                <button type="button" className="text-xs text-cyan-200 hover:text-white underline cursor-pointer"
                  onClick={onOpenMedalBoard}>Medal Board</button>
              </div>
              <TrialTargets track={trackId} distance={distanceKm} best={personalBest ?? null} />
            </div>
          )}

          {isDriftAttack && (
            <div className="rounded-md border border-cyan-400/35 bg-cyan-950/35 p-2.5 text-xs text-slate-200">
              <div className="flex justify-between gap-2">
                <strong className="text-cyan-100">Best score {driftBest.toLocaleString()}</strong>
                <span className="font-mono-num text-amber-200">Gold {scores.gold.toLocaleString()}</span>
              </div>
              <p className="mt-1">Straighten out to bank points. A hit or leaving the road drops the chain.</p>
            </div>
          )}

          {/* Track Distance (2km, 3km, 5km) */}
          <div className="flex flex-col gap-1">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              Track Distance
            </span>
            <div className="grid grid-cols-3 gap-1.5">
              {DISTANCE_OPTIONS.map((opt) => {
                const selected = distanceKm === opt.km;
                return (
                  <button
                    key={opt.km}
                    type="button"
                    onClick={() => onDistanceChange(opt.km)}
                    className={`py-1.5 rounded-lg border text-xs font-bold font-mono-num transition-colors cursor-pointer ${
                      selected
                        ? 'bg-orange-500 border-orange-400 text-slate-950'
                        : 'bg-[#090c12]/80 border-white/10 text-slate-300 hover:border-white/25 hover:text-white'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Race route selection */}
          <div className="flex flex-col gap-1">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              Route
            </span>
            <div className="race-route-grid">
              {TRACK_LIST.map((track) => {
                const selected = track.id === trackId;
                return (
                  <button
                    key={track.id}
                    type="button"
                    onClick={() => onTrackChange(track.id)}
                    className="race-route-button"
                    aria-pressed={selected}
                    style={{ '--route-accent': track.skyColor } as React.CSSProperties}
                  >
                    <div className="font-display font-bold text-sm leading-tight">
                      {track.name}
                    </div>
                    <div className="text-[10px] font-medium text-slate-400 truncate">
                      {track.difficulty}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Primary Action Area */}
          {isOnlineSetup ? (
            <div className="flex flex-col gap-1.5 pt-0.5">
              <button
                type="button"
                disabled={connectingRoom}
                onClick={onCreateOnlineRoom}
                className="w-full py-2.5 px-4 rounded-lg bg-orange-500 hover:bg-orange-400 disabled:opacity-60 text-slate-950 font-display font-bold text-base tracking-wide flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                <KeyRound className="w-4 h-4" />
                <span>{connectingRoom ? 'Connecting...' : 'Create Room & Get Key'}</span>
              </button>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (joinKeyInput.trim()) onJoinOnlineRoom(joinKeyInput);
                }}
                className="flex gap-1.5"
              >
                <input
                  type="text"
                  maxLength={8}
                  placeholder="Enter Joining Key"
                  value={joinKeyInput}
                  onChange={(e) => onJoinKeyChange(e.target.value.toUpperCase())}
                  className="flex-1 min-w-0 px-3 py-1.5 rounded-lg bg-[#090c12] border border-white/15 text-white font-mono-num font-bold text-sm tracking-widest uppercase placeholder:normal-case placeholder:tracking-normal placeholder:font-sans placeholder:text-slate-500 focus:outline-none focus:border-sky-400"
                />
                <button
                  type="submit"
                  disabled={connectingRoom || !joinKeyInput.trim()}
                  className="px-4 py-1.5 rounded-lg bg-sky-500 hover:bg-sky-400 disabled:opacity-50 text-slate-950 font-display font-bold text-sm cursor-pointer shrink-0"
                >
                  Join
                </button>
              </form>

              {roomError && (
                <div className="px-3 py-1.5 rounded-md bg-rose-500/20 border border-rose-400/40 text-xs text-rose-200 font-medium">
                  {roomError}
                </div>
              )}
            </div>
          ) : (
            <button
              type="button"
              data-start="true"
              onClick={onStartLocalRace}
              className="w-full py-2.5 px-5 rounded-lg bg-orange-500 hover:bg-orange-400 active:translate-y-px text-slate-950 font-display font-bold text-base tracking-wide flex items-center justify-center gap-2 transition-colors cursor-pointer"
            >
              <Play className="w-4 h-4 fill-current" />
              <span>
                {mainMode === 'multiplayer'
                  ? `Start ${distanceKm} km Split-Screen`
                  : mainMode === 'timeTrial' ? `Start ${distanceKm} km Time Trial`
                    : isDriftAttack ? `Start ${distanceKm} km Drift Attack` : `Start ${distanceKm} km Solo Race`}
              </span>
            </button>
          )}

          {/* Garage / Leaderboard */}
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={onOpenGarage}
              className="py-1.5 px-3 rounded-lg bg-white/8 hover:bg-white/14 border border-white/12 text-slate-100 text-sm font-semibold flex items-center justify-center gap-2 whitespace-nowrap transition-colors cursor-pointer"
            >
              <SlidersHorizontal className="w-4 h-4 text-orange-400" />
              <span>Garage</span>
            </button>
            <button
              type="button"
              onClick={onOpenLeaderboard}
              className="py-1.5 px-3 rounded-lg bg-white/8 hover:bg-white/14 border border-white/12 text-slate-100 text-sm font-semibold flex items-center justify-center gap-2 whitespace-nowrap transition-colors cursor-pointer"
            >
              <Trophy className="w-4 h-4 text-amber-400" />
              <span>Leaderboard</span>
            </button>
          </div>
        </div>
      </div>

      <section className="race-course-preview" aria-label="Selected route">
        <h2>{course.name}</h2>
        <p>{course.subtitle} · {distanceKm} km</p>
      </section>
      </div>
      <div className="race-menu-controls">
        <p>
          {mainMode === 'multiplayer' && multiplayerKind === 'splitscreen'
            ? 'P1: WASD drive · X handbrake  ·  P2: Arrows drive · Right Ctrl handbrake'
            : mainMode === 'timeTrial' || isDriftAttack ? 'WASD or arrows to drive · Shift nitro · X handbrake'
            : 'WASD or arrows to drive · Space item · Shift nitro · X handbrake'}
        </p>
        <p>Controller: Left stick steer · RT accelerate · LT brake · A nitro · B handbrake{mainMode !== 'timeTrial' && !isDriftAttack ? ' · X item' : ''} · Menu pause</p>
      </div>
    </div>
  );
};
