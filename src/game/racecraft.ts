import type { BuggyState } from './types.ts';

export interface RadarContact {
  id: string;
  lateral: number;
  ahead: number;
  human: boolean;
}

export function relativePosition(car: BuggyState, other: BuggyState) {
  const dx = other.x - car.x;
  const dz = other.z - car.z;
  const sin = Math.sin(car.yaw);
  const cos = Math.cos(car.yaw);
  return { lateral: dx * cos - dz * sin, ahead: -dx * sin - dz * cos };
}

export function draftTarget(car: BuggyState, field: BuggyState[]): number {
  if (!car.grounded || car.speed < 17 || car.finished || car.disconnected) return 0;
  let strength = 0;
  for (const rival of field) {
    if (rival === car || !rival.grounded || rival.finished || rival.disconnected ||
      rival.speed < 17 || Math.abs(car.y - rival.y) > 2.5 ||
      Math.cos(car.yaw - rival.yaw) < 0.88) continue;
    const { lateral, ahead } = relativePosition(car, rival);
    if (ahead < 5 || ahead >= 35) continue;
    const width = 1.7 + ahead * 0.042;
    const alignment = Math.max(0, 1 - Math.abs(lateral) / width);
    strength = Math.max(strength, alignment * (1 - (ahead - 5) / 34));
  }
  return strength;
}

export function radarContacts(car: BuggyState, field: BuggyState[]): RadarContact[] {
  if (car.finished || car.disconnected || field.length < 2) return [];
  return field.flatMap((rival) => {
    if (rival === car || rival.finished || rival.disconnected || Math.abs(rival.y - car.y) > 3) return [];
    const { lateral, ahead } = relativePosition(car, rival);
    if (Math.abs(lateral) > 12 || ahead < -18 || ahead > 23) return [];
    return [{ id: rival.id, lateral, ahead, human: rival.isHuman }];
  });
}
