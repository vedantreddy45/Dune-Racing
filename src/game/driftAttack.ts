import { routeRecordKey } from './tracks.ts';
import type { TrackDistanceKm, TrackId } from './types.ts';

export interface DriftAttackState {
  score: number;
  chain: number;
  bestChain: number;
  multiplier: number;
  chainSeconds: number;
  settleSeconds: number;
  furthest: number;
  notice: 'banked' | 'lost' | null;
  noticePoints: number;
  noticeUntil: number;
}

export function createDriftAttack(): DriftAttackState {
  return {
    score: 0, chain: 0, bestChain: 0, multiplier: 1,
    chainSeconds: 0, settleSeconds: 0, furthest: 0, notice: null, noticePoints: 0, noticeUntil: 0,
  };
}

export function updateDriftAttack(state: DriftAttackState, frame: {
  progress: number;
  speed: number;
  angle: number;
  clean: boolean;
  finished: boolean;
  time: number;
  dt: number;
}): void {
  const advance = Math.max(0, frame.progress - state.furthest);
  state.furthest = Math.max(state.furthest, frame.progress);
  const angle = Math.abs(frame.angle);
  if (frame.clean && advance > 0 && frame.speed >= 14 && angle >= 9 && angle <= 53) {
    const meters = Math.min(advance, frame.speed * frame.dt * 1.25);
    state.chainSeconds += frame.dt;
    state.settleSeconds = 0;
    state.multiplier = 1 + Math.min(3, Math.floor(state.chainSeconds / 1.2)) * 0.5;
    state.chain += meters * (1 + Math.min(34, angle) / 14) * state.multiplier;
  } else if (state.chain > 0) {
    state.settleSeconds += frame.dt;
  }
  if (state.chain <= 0 || (frame.clean && !frame.finished && state.settleSeconds < 0.42)) return;
  const points = Math.floor(state.chain);
  const qualifies = state.chainSeconds >= 0.22 && points >= 18;
  if (frame.clean && qualifies) {
    state.score += points;
    state.bestChain = Math.max(state.bestChain, points);
  }
  if (qualifies) {
    state.notice = frame.clean ? 'banked' : 'lost';
    state.noticePoints = points;
    state.noticeUntil = frame.time + 1.8;
  }
  state.chain = 0;
  state.chainSeconds = 0;
  state.settleSeconds = 0;
  state.multiplier = 1;
}

const PREFIX = 'dune-racing:drift-attack:v1:';
const GOLD_POINTS_PER_KM: Record<TrackId, number> = {
  redrock: 210, pinecrest: 255, saltflats: 160, harbor: 235, manhattan: 210, riviera: 225,
};

export function driftTargets(track: TrackId, length: TrackDistanceKm) {
  const gold = GOLD_POINTS_PER_KM[track] * length;
  return { bronze: Math.round(gold * 0.34), silver: Math.round(gold * 0.64), gold };
}

export function driftMedal(score: number, targets: ReturnType<typeof driftTargets>) {
  if (score >= targets.gold) return 'gold';
  if (score >= targets.silver) return 'silver';
  return score >= targets.bronze ? 'bronze' : null;
}

export function loadDriftBest(track: TrackId, length: TrackDistanceKm): number {
  try {
    const value = Number(window.localStorage.getItem(PREFIX + routeRecordKey(track) + ':' + length));
    return Number.isSafeInteger(value) && value > 0 ? value : 0;
  } catch {
    return 0;
  }
}

export function saveDriftBest(track: TrackId, length: TrackDistanceKm, score: number): boolean {
  try {
    const best = loadDriftBest(track, length);
    if (score > best) window.localStorage.setItem(PREFIX + routeRecordKey(track) + ':' + length, String(score));
    return true;
  } catch {
    return false;
  }
}
