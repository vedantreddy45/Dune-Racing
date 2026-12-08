import type { RoundCuboid } from '@dimforge/rapier3d-compat';
import type { BuggyState } from './types.ts';

const hulls = new Map<string, RoundCuboid>();
let initialization: Promise<void> | undefined;

export function initHarborPhysics(): Promise<void> {
  return initialization ??= import('@dimforge/rapier3d-compat').then(async ({ default: rapier }) => {
    await rapier.init();
    hulls.set('rally', new rapier.RoundCuboid(0.88, 0.45, 1.80, 0.14));
    hulls.set('truck', new rapier.RoundCuboid(0.98, 0.60, 1.82, 0.14));
    hulls.set('coupe', new rapier.RoundCuboid(0.89, 0.39, 1.88, 0.14));
  });
}

function hull(car: BuggyState): RoundCuboid {
  const shape = hulls.get(car.config.chassis === 'bruiser' ? 'truck' :
    car.config.chassis === 'rs5' || car.config.chassis === 'm4' || car.config.chassis === 'vortex' || car.config.chassis === 'echelon' ? 'coupe' : 'rally');
  if (!shape) throw new Error('Harbor collision library has not initialized');
  return shape;
}

export function harborVehicleContact(a: BuggyState, b: BuggyState) {
  const rotation = (yaw: number) => ({ x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) });
  const position = (car: BuggyState) => ({ x: car.x, y: car.y + 0.55, z: car.z });
  const contact = hull(a).contactShape(position(a), rotation(a.yaw), hull(b), position(b), rotation(b.yaw), 0);
  if (!contact || contact.distance >= 0) return null;
  const { x, z } = contact.normal1;
  const horizontal = Math.hypot(x, z);
  if (horizontal < 0.4) return null;
  return {
    nx: x / horizontal, nz: z / horizontal, overlap: -contact.distance / horizontal,
    x: (contact.point1.x + contact.point2.x) * 0.5,
    y: (contact.point1.y + contact.point2.y) * 0.5,
    z: (contact.point1.z + contact.point2.z) * 0.5,
  };
}
