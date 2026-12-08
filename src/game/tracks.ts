import { projectManhattan, sampleManhattan } from './manhattan.ts';
import type {
  TrackBoostPad,
  TrackDefinition,
  TrackDistanceKm,
  TrackId,
  TrackPickupSpawn,
  TrackRamp,
} from './types.ts';

export const DEFAULT_RACE_LENGTH_METERS = 3000;

export function distanceKmToMeters(km: TrackDistanceKm): number {
  return km * 1000;
}

export const TRACKS: Record<TrackId, TrackDefinition> = {
  redrock: {
    id: 'redrock',
    name: 'Redrock Canyon',
    subtitle: 'Sandstone switchbacks & desert jumps',
    halfWidth: 11.5,
    skyColor: '#8ec5e8',
    fogColor: '#d9b598',
    fogDensity: 0.002,
    sunColor: '#fff1d6',
    hemiSkyColor: '#9ecae8',
    hemiGroundColor: '#a65432',
    roadColor: '#87452a',
    shoulderColor: '#c47448',
    terrainColor: '#b85c37',
    biome: 'desert',
    difficulty: 'Accessible',
  },
  pinecrest: {
    id: 'pinecrest',
    name: 'Pinecrest Ridge',
    subtitle: 'Alpine forest rally & timber ramps',
    halfWidth: 10.5,
    skyColor: '#9dc7e8',
    fogColor: '#b7d4e8',
    fogDensity: 0.0024,
    sunColor: '#fff8e7',
    hemiSkyColor: '#b3daf5',
    hemiGroundColor: '#486144',
    roadColor: '#6d5542',
    shoulderColor: '#4e6942',
    terrainColor: '#3f5938',
    biome: 'alpine',
    difficulty: 'Technical',
  },
  saltflats: {
    id: 'saltflats',
    name: 'Salt Flats & Dunes',
    subtitle: 'Wide high-speed coastal dunes',
    halfWidth: 13.0,
    skyColor: '#a9dcf2',
    fogColor: '#d9ecf4',
    fogDensity: 0.0019,
    sunColor: '#fffaf0',
    hemiSkyColor: '#bfe6f7',
    hemiGroundColor: '#cfc4a8',
    roadColor: '#ded8c8',
    shoulderColor: '#cbb486',
    terrainColor: '#d7c396',
    biome: 'salt',
    difficulty: 'High Speed',
  },
  harbor: {
    id: 'harbor',
    name: 'Harbor After Dark',
    subtitle: 'Floodlit docks and warehouse bends',
    halfWidth: 11.8,
    skyColor: '#37456b',
    fogColor: '#25354c',
    fogDensity: 0.0025,
    sunColor: '#c4d8ff',
    hemiSkyColor: '#788ce0',
    hemiGroundColor: '#58405e',
    roadColor: '#353943',
    shoulderColor: '#85838f',
    terrainColor: '#383d49',
    biome: 'urban',
    difficulty: 'Technical',
  },
  manhattan: {
    id: 'manhattan',
    name: 'New York · Midtown',
    subtitle: 'Midnight avenues, lit towers & ninety-degree turns',
    halfWidth: 11.8,
    skyColor: '#161d38',
    fogColor: '#273354',
    fogDensity: 0.00185,
    sunColor: '#c9d6ff',
    hemiSkyColor: '#91a5ef',
    hemiGroundColor: '#54425c',
    roadColor: '#252935',
    shoulderColor: '#777786',
    terrainColor: '#282c38',
    biome: 'urban',
    difficulty: 'Technical',
  },
  riviera: {
    id: 'riviera',
    name: 'Riviera Overlook',
    subtitle: 'Fast coastal sweepers above the sea',
    halfWidth: 10.8,
    skyColor: '#6eb8e2',
    fogColor: '#b9dcdf',
    fogDensity: 0.0018,
    sunColor: '#fff1c9',
    hemiSkyColor: '#bceaff',
    hemiGroundColor: '#838565',
    roadColor: '#444850',
    shoulderColor: '#c0b496',
    terrainColor: '#96956e',
    biome: 'coast',
    difficulty: 'High Speed',
  },
};

export const TRACK_LIST: TrackDefinition[] = [
  TRACKS.redrock,
  TRACKS.pinecrest,
  TRACKS.saltflats,
  TRACKS.harbor,
  TRACKS.manhattan,
  TRACKS.riviera,
];

export function routeRecordKey(track: TrackId): string {
  return track === 'harbor' ? 'harbor-r2' : track;
}

export function isTrackId(value: unknown): value is TrackId {
  return typeof value === 'string' && Object.hasOwn(TRACKS, value);
}

export interface TrackSample {
  s: number;
  x: number;
  y: number;
  z: number;
  tx: number;
  ty: number;
  tz: number;
  nx: number;
  nz: number;
  yaw: number;
  bank: number;
  curvature: number;
}

interface Harmonic {
  amp: number;
  freq: number;
  phase: number;
}

const TRACK_CURVES: Record<
  Exclude<TrackId, 'manhattan'>,
  {
    xHarmonics: Harmonic[];
    yHarmonics: Harmonic[];
    zCompression: number;
  }
> = {
  redrock: {
    xHarmonics: [
      { amp: 46, freq: 0.0042, phase: 0.2 },
      { amp: 24, freq: 0.0095, phase: 1.1 },
      { amp: 10, freq: 0.017, phase: 2.3 },
    ],
    yHarmonics: [
      { amp: 7.5, freq: 0.005, phase: 0.0 },
      { amp: 3.5, freq: 0.012, phase: 1.4 },
    ],
    zCompression: 0.94,
  },
  pinecrest: {
    xHarmonics: [
      { amp: 52, freq: 0.0054, phase: 0.7 },
      { amp: 28, freq: 0.0125, phase: 2.1 },
      { amp: 14, freq: 0.022, phase: 0.4 },
    ],
    yHarmonics: [
      { amp: 11, freq: 0.0044, phase: 0.8 },
      { amp: 4.5, freq: 0.0135, phase: 2.7 },
    ],
    zCompression: 0.91,
  },
  saltflats: {
    xHarmonics: [
      { amp: 60, freq: 0.0031, phase: 1.0 },
      { amp: 20, freq: 0.0072, phase: 0.3 },
      { amp: 7, freq: 0.014, phase: 1.8 },
    ],
    yHarmonics: [
      { amp: 4.8, freq: 0.0048, phase: 0.5 },
      { amp: 2.0, freq: 0.011, phase: 2.2 },
    ],
    zCompression: 0.97,
  },
  harbor: {
    xHarmonics: [
      { amp: 44, freq: 0.0068, phase: 0.7 },
      { amp: 17, freq: 0.016, phase: 1.2 },
    ],
    yHarmonics: [],
    zCompression: 0.95,
  },
  riviera: {
    xHarmonics: [
      { amp: 70, freq: 0.0053, phase: 1.4 },
      { amp: 25, freq: 0.0098, phase: 0.2 },
    ],
    yHarmonics: [
      { amp: 13, freq: 0.0043, phase: 0.2 },
      { amp: 4.3, freq: 0.011, phase: 1 },
    ],
    zCompression: 0.93,
  },
};

// Local S-curves add distinct technical sections without making the forward course coordinate ambiguous.
const TURN_SECTIONS: Record<Exclude<TrackId, 'manhattan'>, readonly [start: number, length: number, width: number][]> = {
  redrock: [[218, 224, 16], [624, 188, -12], [1015, 245, 19]],
  pinecrest: [[158, 188, -14], [531, 182, 13], [891, 203, -15]],
  saltflats: [[270, 278, 18], [775, 231, -15], [1091, 242, 16]],
  harbor: [[153, 186, 13], [438, 184, -12], [793, 207, 16], [1110, 215, -15]],
  riviera: [[202, 216, -16], [563, 223, 17], [907, 190, -12]],
};
const ROUTE_SECTION_PERIOD = 1450;

function startFinishEnvelope(s: number, lengthMeters: number): [number, number, number] {
  const startT = Math.min(1, Math.max(0, (s - 15) / 85));
  const endT = Math.min(1, Math.max(0, (lengthMeters + 15 - s) / 85));
  const envelope = (t: number) => t ** 3 * (10 + t * (-15 + 6 * t));
  const s1 = envelope(startT);
  const s2 = envelope(endT);
  const entering = s1 <= s2;
  const t = entering ? startT : endT;
  const weight = entering ? s1 : s2;
  const slope = (entering ? 1 : -1) * 30 * t ** 2 * (1 - t) ** 2 / 85;
  const acceleration = 60 * t * (1 - t) * (1 - 2 * t) / (85 * 85);
  return [weight, slope, acceleration];
}

export function sampleTrackAt(
  trackId: TrackId,
  rawS: number,
  lengthMeters: number = DEFAULT_RACE_LENGTH_METERS,
): TrackSample {
  const s = Math.max(-60, Math.min(lengthMeters + 220, rawS));
  if (trackId === 'manhattan') return sampleManhattan(s);
  const curve = TRACK_CURVES[trackId];
  const [env, envSlope, envAcceleration] = startFinishEnvelope(s, lengthMeters);

  let x = 0;
  let dxds = 0;
  let d2xds2 = 0;
  for (const h of curve.xHarmonics) {
    const angle = s * h.freq + h.phase;
    const sine = Math.sin(angle);
    x += h.amp * (sine - Math.sin(h.phase));
    dxds += h.amp * Math.cos(angle) * h.freq;
    d2xds2 -= h.amp * sine * h.freq * h.freq;
  }
  const local = s % ROUTE_SECTION_PERIOD;
  for (const [start, length, width] of TURN_SECTIONS[trackId]) {
    const u = (local - start) / length;
    if (u <= 0 || u >= 1) continue;
    const frequency = 2 * Math.PI / length;
    const sine = Math.sin(2 * Math.PI * u);
    const cosine = Math.cos(2 * Math.PI * u);
    // sin(2πu) multiplied by a smooth window keeps position, tangent and banking continuous.
    x += width * 0.5 * (sine - sine * cosine);
    dxds += width * 0.5 * frequency * (cosine - Math.cos(4 * Math.PI * u));
    d2xds2 += width * 0.5 * frequency ** 2 * (-sine + 2 * Math.sin(4 * Math.PI * u));
  }
  d2xds2 = d2xds2 * env + 2 * dxds * envSlope + x * envAcceleration;
  dxds = dxds * env + x * envSlope;
  x *= env;

  let y = 0;
  let dyds = 0;
  for (const h of curve.yHarmonics) {
    const val = Math.sin(s * h.freq + h.phase) - Math.sin(h.phase);
    const dval = Math.cos(s * h.freq + h.phase) * h.freq;
    y += h.amp * val * env;
    dyds += h.amp * (dval * env + val * envSlope);
  }

  const dzds = -curve.zCompression;
  const z = s * dzds;

  const len = Math.hypot(dxds, dyds, dzds) || 1;
  const tx = dxds / len;
  const ty = dyds / len;
  const tz = dzds / len;

  const horizLen = Math.hypot(tx, tz) || 1;
  const htx = tx / horizLen;
  const htz = tz / horizLen;

  const nx = -htz;
  const nz = htx;
  const yaw = Math.atan2(-htx, -htz);
  const curvature = -dzds * d2xds2 / Math.hypot(dxds, dzds) ** 3;
  const turnForce = Math.abs(curvature);
  const banking = Math.min(1, Math.max(0, (turnForce - 0.012) / 0.013));
  const bank = trackId === 'harbor'
    ? -Math.sign(curvature) * 0.138 * banking * banking * (3 - 2 * banking) * env
    : -Math.tanh(curvature * 27) * 0.32 * env;

  return { s, x, y, z, tx, ty, tz, nx, nz, yaw, bank, curvature };
}

export function getUpcomingCorner(trackId: TrackId, distance: number, length: number) {
  let apex: TrackSample | undefined;
  for (let look = 11; look <= 127 && distance + look < length - 35; look += 7) {
    const sample = sampleTrackAt(trackId, distance + look, length);
    if (Math.abs(sample.curvature) < 0.0085) {
      if (apex) break;
      continue;
    }
    if (apex && Math.sign(apex.curvature) !== Math.sign(sample.curvature)) break;
    if (!apex || Math.abs(sample.curvature) > Math.abs(apex.curvature)) apex = sample;
  }
  if (!apex) return null;
  const radius = 1 / Math.abs(apex.curvature);
  const lateralLimit = 23 + Math.abs(Math.sin(apex.bank)) * 9.81;
  return {
    right: apex.curvature > 0,
    distance: Math.round((apex.s - distance) / 5) * 5,
    speedKmh: Math.min(180, Math.round(Math.sqrt(radius * lateralLimit) * 3.6 / 5) * 5),
  };
}

export function trackToWorld(
  trackId: TrackId,
  s: number,
  lateralOffset: number,
  lengthMeters: number = DEFAULT_RACE_LENGTH_METERS,
): { x: number; y: number; z: number; sample: TrackSample } {
  const sample = sampleTrackAt(trackId, s, lengthMeters);
  const x = sample.x + sample.nx * lateralOffset;
  const z = sample.z + sample.nz * lateralOffset;
  const y = sample.y + lateralOffset * Math.sin(sample.bank);
  return { x, y, z, sample };
}

export function worldToTrackCoord(
  trackId: TrackId,
  x: number,
  z: number,
  lengthMeters: number = DEFAULT_RACE_LENGTH_METERS,
): { s: number; lateralOffset: number; sample: TrackSample } {
  if (trackId === 'manhattan') return projectManhattan(x, z, lengthMeters);
  const curve = TRACK_CURVES[trackId];
  let s = -z / curve.zCompression;
  s = Math.max(-50, Math.min(lengthMeters + 210, s));

  for (let i = 0; i < 6; i++) {
    const sample = sampleTrackAt(trackId, s, lengthMeters);
    const dx = x - sample.x;
    const dz = z - sample.z;
    const horizLen = Math.hypot(sample.tx, sample.tz) || 1;
    const along = (dx * sample.tx + dz * sample.tz) / horizLen;
    if (Math.abs(along) < 0.0001) break;
    const horizontalSpeed = curve.zCompression * horizLen / -sample.tz;
    const lateral = dx * sample.nx + dz * sample.nz;
    const change = along / (horizontalSpeed * Math.max(0.45, 1 - lateral * sample.curvature));
    s = Math.max(-50, Math.min(lengthMeters + 210, s + Math.max(-32, Math.min(32, change))));
  }

  const sample = sampleTrackAt(trackId, s, lengthMeters);
  const dx = x - sample.x;
  const dz = z - sample.z;
  const lateralOffset = dx * sample.nx + dz * sample.nz;
  return { s, lateralOffset, sample };
}

export function getTrackRamps(
  trackId: TrackId,
  lengthMeters: number = DEFAULT_RACE_LENGTH_METERS,
): TrackRamp[] {
  const seed = trackId === 'redrock' ? 0 : trackId === 'pinecrest' ? 1 : 2;
  const ramps: TrackRamp[] = [];
  const offsetChoices = [0, -3.8, 3.8, -2.5, 2.5];
  let idx = 0;
  if (trackId === 'harbor' || trackId === 'manhattan') return [];
  const spacing = { redrock: 310, pinecrest: 260, saltflats: 415, riviera: 565 }[trackId];
  for (let s = 210; s < lengthMeters - 180; s += spacing) {
    const offset = offsetChoices[(idx + seed) % offsetChoices.length];
    ramps.push({
      s: s + seed * 15,
      offset,
      width: 5.4,
      length: 11,
      height: trackId === 'riviera' ? 1.6 : trackId === 'pinecrest' ? 1.85 : 2.1,
    });
    idx++;
  }
  return ramps;
}

export function getTrackBoostPads(
  trackId: TrackId,
  lengthMeters: number = DEFAULT_RACE_LENGTH_METERS,
): TrackBoostPad[] {
  const seed = trackId === 'redrock' ? 0 : trackId === 'pinecrest' ? 2 : 1;
  const pads: TrackBoostPad[] = [];
  for (let s = 140; s < lengthMeters - 110; s += 230) {
    const idx = Math.floor(s / 230);
    const offset = ((idx + seed) % 3 - 1) * 4.2;
    pads.push({
      s: s + seed * 12,
      offset,
      width: 3.8,
      length: 7.5,
    });
  }
  return pads;
}

export function getTrackPickups(
  trackId: TrackId,
  lengthMeters: number = DEFAULT_RACE_LENGTH_METERS,
): TrackPickupSpawn[] {
  const pickups: TrackPickupSpawn[] = [];
  let id = 1;
  let row = 0;
  const step = trackId === 'saltflats' ? 175 : 190;
  for (let s = 115; s < lengthMeters - 130; s += step) {
    const offsets = row++ % 2 === 1 ? [-4.6, 0, 4.6] : [-3.5, 3.5];
    for (const offset of offsets) {
      pickups.push({ id: id++, s, offset });
    }
  }
  return pickups;
}

export function groundHeightAt(
  trackId: TrackId,
  x: number,
  z: number,
  ramps: TrackRamp[],
  lengthMeters: number = DEFAULT_RACE_LENGTH_METERS,
): { groundY: number; onRoad: boolean; rampSlope: number; bank: number } {
  const { lateralOffset, sample } = worldToTrackCoord(trackId, x, z, lengthMeters);
  return trackSurfaceAt(trackId, sample, lateralOffset, ramps);
}

export function trackSurfaceAt(trackId: TrackId, sample: TrackSample, lateralOffset: number, ramps: TrackRamp[]) {
  const track = TRACKS[trackId];
  const { s } = sample;
  const x = sample.x + sample.nx * lateralOffset;
  const z = sample.z + sample.nz * lateralOffset;
  const absOff = Math.abs(lateralOffset);
  const onRoad = absOff <= track.halfWidth;

  let groundY = sample.y + lateralOffset * Math.sin(sample.bank);
  let rampSlope = 0;

  if (!onRoad && track.biome !== 'urban') {
    const outside = absOff - track.halfWidth;
    const hillWave =
      Math.sin(x * 0.045) * Math.cos(z * 0.035) * (trackId === 'pinecrest' ? 5.5 : 3.8) +
      Math.sin(x * 0.018 + z * 0.02) * 3.0;
    const rise = Math.min(26, outside * 0.24 + Math.max(0, hillWave) * Math.min(1, outside / 14));
    groundY += track.biome === 'coast' && lateralOffset > 0 ? -Math.min(38, outside * 0.95) : rise;
  } else if (onRoad) {
    for (const ramp of ramps) {
      const ds = s - ramp.s;
      if (ds >= 0 && ds <= ramp.length && Math.abs(lateralOffset - ramp.offset) <= ramp.width * 0.52) {
        const t = ds / ramp.length;
        const rampH = ramp.height * (t * t * 0.55 + t * 0.45);
        groundY += rampH;
        rampSlope = (ramp.height / ramp.length) * (1.1 * t + 0.45);
        break;
      }
    }
  }

  return { groundY, onRoad, rampSlope, bank: sample.bank };
}
