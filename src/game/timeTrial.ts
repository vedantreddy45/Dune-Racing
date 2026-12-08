import { routeRecordKey } from './tracks.ts';
import type { TrackDistanceKm, TrackId } from './types.ts';

export type GhostFrame = [time: number, x: number, y: number, z: number, yaw: number];

export interface TimeTrialRecord {
  time: number;
  frames: GhostFrame[];
  splits?: number[];
}

const STORAGE_PREFIX = 'dune-racing:time-trial:v2:';
const MAX_FRAMES = 3600;

export type TrialMedal = 'gold' | 'silver' | 'bronze';

export const TRIAL_MEDALS: readonly TrialMedal[] = ['gold', 'silver', 'bronze'];

const GOLD_SECONDS_PER_KM: Record<TrackId, number> = {
  redrock: 21.0, pinecrest: 22.0, saltflats: 22.0, harbor: 21.5, manhattan: 35.0, riviera: 22.3,
};

export function trialTargets(track: TrackId, distance: TrackDistanceKm): Record<TrialMedal, number> {
  const gold = Math.round(GOLD_SECONDS_PER_KM[track] * distance);
  return { gold, silver: Math.round(gold * 1.15), bronze: Math.round(gold * 1.36) };
}

export function trialMedal(time: number | null, targets: Record<TrialMedal, number>): TrialMedal | null {
  return time != null ? TRIAL_MEDALS.find((medal) => time <= targets[medal]) ?? null : null;
}

export function nextTrialMedal(best: TrialMedal | null): TrialMedal | null {
  return best === 'gold' ? null : best === 'silver' ? 'gold' : best === 'bronze' ? 'silver' : 'bronze';
}

export function loadTimeTrial(track: TrackId, distance: TrackDistanceKm): TimeTrialRecord | null {
  try {
    const raw = window.localStorage.getItem(STORAGE_PREFIX + routeRecordKey(track) + ':' + distance);
    if (!raw) return null;
    const record: TimeTrialRecord = JSON.parse(raw);
    if (!record || !Number.isFinite(record.time) || record.time <= 0 ||
      !Array.isArray(record.frames) || record.frames.length > MAX_FRAMES) return null;
    let previous = -1;
    for (const frame of record.frames) {
      if (!Array.isArray(frame) || frame.length !== 5 || !frame.every(Number.isFinite) ||
        frame[0] <= previous || frame[0] > record.time) return null;
      previous = frame[0];
    }
    if (!Array.isArray(record.splits) || record.splits.length !== 2 ||
      !record.splits.every(Number.isFinite) || record.splits[0] <= 0 ||
      record.splits[1] < record.splits[0] || record.splits[1] > record.time) delete record.splits;
    return record;
  } catch {
    return null;
  }
}

export function saveTimeTrial(track: TrackId, distance: TrackDistanceKm, record: TimeTrialRecord): boolean {
  try {
    window.localStorage.setItem(STORAGE_PREFIX + routeRecordKey(track) + ':' + distance, JSON.stringify(record));
    return true;
  } catch {
    return false;
  }
}

export class TimeTrialRecorder {
  private frames: GhostFrame[] = [];
  private splits: number[] = [];
  private lastTime = 0;
  private lastDistance = 0;

  public captureProgress(time: number, distance: number, length: number): number | null {
    let crossed: number | null = null;
    while (this.splits.length < 2) {
      const checkpoint = length * (this.splits.length + 1) / 3;
      if (distance < checkpoint || distance <= this.lastDistance) break;
      const fraction = Math.max(0, (checkpoint - this.lastDistance) / (distance - this.lastDistance));
      this.splits.push(this.lastTime + (time - this.lastTime) * fraction);
      crossed = this.splits.length;
    }
    this.lastTime = time;
    this.lastDistance = distance;
    return crossed;
  }

  public getSplit(sector: number): number | undefined {
    return this.splits[sector - 1];
  }

  public capture(time: number, car: { x: number; y: number; z: number; yaw: number }, finish = false): void {
    const last = this.frames.at(-1);
    if (last && (time <= last[0] || (!finish && time - last[0] < 0.18))) return;
    if (this.frames.length >= MAX_FRAMES) return;
    this.frames.push([
      time, Math.round(car.x * 100) / 100, Math.round(car.y * 100) / 100,
      Math.round(car.z * 100) / 100, Math.round(car.yaw * 1000) / 1000,
    ]);
  }

  public finish(time: number): TimeTrialRecord {
    return { time, frames: this.frames.length < MAX_FRAMES ? this.frames : [], splits: this.splits.slice() };
  }
}

export function sampleGhost(record: TimeTrialRecord, time: number): GhostFrame | null {
  const { frames } = record;
  if (frames.length < 2 || time > frames[frames.length - 1][0]) return null;
  if (time <= frames[0][0]) return frames[0];
  let low = 0;
  let high = frames.length - 1;
  while (high - low > 1) {
    const middle = (low + high) >>> 1;
    if (time < frames[middle][0]) high = middle;
    else low = middle;
  }
  const a = frames[low];
  const b = frames[high];
  const blend = (time - a[0]) / (b[0] - a[0]);
  const yaw = b[4] - a[4];
  return [
    time, a[1] + (b[1] - a[1]) * blend, a[2] + (b[2] - a[2]) * blend,
    a[3] + (b[3] - a[3]) * blend, a[4] + Math.atan2(Math.sin(yaw), Math.cos(yaw)) * blend,
  ];
}
