import { AVENUE_SPACING, cityToWorld, projectManhattan, sampleManhattan, STREET_SPACING, worldToCity } from './manhattan.ts';

export interface StreetPath {
  u: number;
  v: number;
  length: number;
  alongU: boolean;
  raceDistance: number;
}

export const TRAFFIC_TURN_RADIUS = 3.35;
export const TRAFFIC_VEHICLE_RADIUS = 5.85;
const SAMPLE_SPACING = 3;

export function midtownDistricts(length: number) {
  const districts = new Set<string>();
  for (let s = -50; s < length + 280; s += 35) {
    const { x, z } = sampleManhattan(Math.min(s, length + 220));
    const { u, v } = worldToCity(x, z);
    const column = Math.floor(u / AVENUE_SPACING);
    const row = Math.floor(v / STREET_SPACING);
    for (let i = -1; i <= 1; i++) {
      for (let j = -2; j <= 2; j++) districts.add(`${column + i},${row + j}`);
    }
  }
  return districts;
}

export function midtownRouteDistance(u: number, v: number, length: number) {
  const { x, z } = cityToWorld(u, v);
  const route = projectManhattan(x, z, length);
  return { metres: Math.hypot(x - route.sample.x, z - route.sample.z), progress: route.s };
}

export function planMidtownStreetLife(districts: ReadonlySet<string>, length: number, halfWidth: number) {
  const roads: StreetPath[] = [];
  const sidewalks: StreetPath[] = [];

  for (const cell of districts) {
    const [column, row] = cell.split(',').map(Number);
    const u = column * AVENUE_SPACING;
    const v = row * STREET_SPACING;
    for (const alongU of [true, false]) {
      const blockLength = alongU ? AVENUE_SPACING : STREET_SPACING;
      const addRuns = (lane: number, inset: number, clearance: number, minLength: number, output: StreetPath[]) => {
        const startU = u + (alongU ? inset : lane);
        const startV = v + (alongU ? lane : inset);
        const span = blockLength - inset * 2;
        const steps = Math.ceil(span / SAMPLE_SPACING);
        const distanceAt = (offset: number) =>
          midtownRouteDistance(startU + (alongU ? offset : 0), startV + (alongU ? 0 : offset), length);
        let start: number | undefined;
        for (let i = 0; i <= steps + 1; i++) {
          const offset = i * span / steps;
          if (i <= steps && distanceAt(offset).metres >= clearance) {
            start ??= offset;
            continue;
          }
          if (start === undefined) continue;
          const end = (i - 1) * span / steps;
          const run = end - start;
          const center = distanceAt(start + run / 2);
          if (run >= minLength && center.metres < (output === roads ? 175 : 82)) {
            output.push({
              u: startU + (alongU ? start : 0), v: startV + (alongU ? 0 : start),
              length: run, alongU, raceDistance: center.progress,
            });
          }
          start = undefined;
        }
      };
      // Allow for spacing between samples, the turn envelope, and the longest vehicle.
      addRuns(0, 14, halfWidth + TRAFFIC_TURN_RADIUS + TRAFFIC_VEHICLE_RADIUS + SAMPLE_SPACING + 1.25, 25, roads);
      const sidewalkOffset = 15.8;
      const blockSpan = alongU ? STREET_SPACING : AVENUE_SPACING;
      for (const side of [sidewalkOffset, blockSpan - sidewalkOffset]) {
        addRuns(side, alongU ? 33 : 28, halfWidth + SAMPLE_SPACING + 0.6, 15, sidewalks);
      }
    }
  }
  return { roads, sidewalks };
}
