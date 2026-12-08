import type { TrackSample } from './tracks.ts';

// Block spacing sampled from Midtown’s NYC Street Centerline data.
export const AVENUE_SPACING = 210;
export const STREET_SPACING = 82;
export const CITY_GRID_YAW = Math.PI / 4;
const CORNER_RADIUS = 34;

export function cityToWorld(u: number, v: number) {
  return { x: (u - v) * Math.SQRT1_2, z: -(u + v) * Math.SQRT1_2 };
}

export function worldToCity(x: number, z: number) {
  return { u: (x - z) * Math.SQRT1_2, v: (-x - z) * Math.SQRT1_2 };
}

interface Section {
  s: number;
  length: number;
  x: number;
  z: number;
  tx: number;
  tz: number;
  curvature: number;
}

const sections: Section[] = [];
let { x, z } = cityToWorld(-80, 0);
let s = -80;
let tx = Math.SQRT1_2;
let tz = -Math.SQRT1_2;

// Alternate broad crosstown blocks with runs along avenues.
const blocks = [1, 4, 2, 3, 1, 5, 2, 3, 1, 4, 2, 5, 1, 4, 2, 3, 1, 5, 2, 3, 1, 4];
function append(length: number, curvature = 0) {
  const section = { s, length, x, z, tx, tz, curvature };
  sections.push(section);
  ({ s, x, z, tx, tz } = sampleSection(section, length));
}

blocks.forEach((count, i) => {
  const length = count * (i % 2 ? STREET_SPACING : AVENUE_SPACING);
  append(length + (i === 0 ? 80 : -CORNER_RADIUS) - CORNER_RADIUS);
  append(Math.PI * CORNER_RADIUS / 2, (i % 2 ? 1 : -1) / CORNER_RADIUS);
});
append(1700);

function sampleSection(section: Section, distance: number): TrackSample {
  const { curvature } = section;
  const angle = curvature * distance;
  const sine = Math.sin(angle);
  const cosine = Math.cos(angle);
  const along = curvature ? sine / curvature : distance;
  const across = curvature ? (1 - cosine) / curvature : 0;
  const tx = section.tx * cosine - section.tz * sine;
  const tz = section.tz * cosine + section.tx * sine;
  return {
    s: section.s + distance,
    x: section.x + section.tx * along - section.tz * across,
    z: section.z + section.tz * along + section.tx * across,
    y: 0, tx, ty: 0, tz, nx: -tz, nz: tx, yaw: Math.atan2(-tx, -tz), bank: 0, curvature,
  };
}

export function sampleManhattan(s: number): TrackSample {
  let index = sections.length - 1;
  while (index > 0 && sections[index].s > s) index--;
  const section = sections[index];
  return sampleSection(section, s - section.s);
}

export function projectManhattan(x: number, z: number, length: number) {
  let bestDistance = Infinity;
  let bestSample = sampleManhattan(-50);
  for (const section of sections) {
    if (section.s > length + 210) break;
    const dz = z - section.z;
    // Every section heads toward negative Z, including through each corner.
    if (dz * dz > bestDistance && (dz > 0 || dz < -section.length)) {
      if (dz > 0) break;
      if ((dz + section.length) ** 2 > bestDistance) continue;
    }
    const dx = x - section.x;
    const along = dx * section.tx + dz * section.tz;
    const across = -dx * section.tz + dz * section.tx;
    const { curvature } = section;
    let projected = along;
    if (curvature) {
      const angle = Math.atan2(along * curvature, 1 - across * curvature) / Math.sign(curvature);
      projected = angle * CORNER_RADIUS;
      if (angle < 0 || angle > Math.PI / 2) {
        const end = sampleSection(section, section.length);
        projected = Math.hypot(x - end.x, z - end.z) < Math.hypot(dx, dz) ? section.length : 0;
      }
    }
    const distance = Math.min(Math.max(Math.max(0, -50 - section.s), projected),
      section.length, length + 210 - section.s);
    const sample = sampleSection(section, distance);
    const squared = (sample.x - x) ** 2 + (sample.z - z) ** 2;
    if (squared >= bestDistance) continue;
    bestDistance = squared;
    bestSample = sample;
  }
  return { s: bestSample.s, lateralOffset: (x - bestSample.x) * bestSample.nx + (z - bestSample.z) * bestSample.nz, sample: bestSample };
}
