import type { BuggyState, RaceSimulation } from './types.ts';
import type { harborVehicleContact } from './harborPhysics.ts';

type Contact = NonNullable<ReturnType<typeof harborVehicleContact>>;

export function resolveManhattanImpact(sim: RaceSimulation, a: BuggyState, b: BuggyState, contact: Contact) {
  const { nx, nz, overlap, x, y, z } = contact;
  const invMassA = 1 / a.stats.mass;
  const invMassB = 1 / b.stats.mass;
  const invMass = invMassA + invMassB;
  // Remove overlap independently of velocity, with a small tolerance for persistent contacts.
  const separation = Math.max(0, overlap - 0.008) * 0.90 / invMass;
  a.x -= nx * separation * invMassA;
  a.z -= nz * separation * invMassA;
  b.x += nx * separation * invMassB;
  b.z += nz * separation * invMassB;

  const ax = x - a.x;
  const az = z - a.z;
  const bx = x - b.x;
  const bz = z - b.z;
  // Road cars resist yaw more than a free box, especially when the tires are loaded.
  const inverseYawInertia = (car: BuggyState) => 1 / (car.stats.mass * (car.config.chassis === 'bruiser' ? 2.6 : 2.2));
  const inertiaA = inverseYawInertia(a);
  const inertiaB = inverseYawInertia(b);
  const contactSpeed = (sx: number, sz: number) =>
    (a.vx - b.vx + az * a.impactYawRate - bz * b.impactYawRate) * sx +
    (a.vz - b.vz - ax * a.impactYawRate + bx * b.impactYawRate) * sz;
  const closing = contactSpeed(nx, nz);
  if (closing <= 0) return;

  const applyImpulse = (sx: number, sz: number, impulse: number) => {
    a.vx -= sx * impulse * invMassA;
    a.vz -= sz * impulse * invMassA;
    b.vx += sx * impulse * invMassB;
    b.vz += sz * impulse * invMassB;
    a.impactYawRate -= (az * sx - ax * sz) * impulse * inertiaA;
    b.impactYawRate += (bz * sx - bx * sz) * impulse * inertiaB;
  };
  const effectiveInverseMass = (sx: number, sz: number) =>
    invMass + (az * sx - ax * sz) ** 2 * inertiaA + (bz * sx - bx * sz) ** 2 * inertiaB;
  const normalMass = effectiveInverseMass(nx, nz);
  // Steel and bodywork absorb most of the energy. A small restitution at speed keeps the
  // cars from feeling glued together. The final normal pass counters friction coupling.
  const target = -Math.min(1.7, Math.max(0, closing - 3) * 0.045);
  const impulse = (closing - target) / normalMass;
  applyImpulse(nx, nz, impulse);
  const tx = -nz;
  const tz = nx;
  const frictionLimit = impulse * 0.23;
  const tangentImpulse = Math.max(-frictionLimit, Math.min(frictionLimit,
    contactSpeed(tx, tz) / effectiveInverseMass(tx, tz)));
  applyImpulse(tx, tz, tangentImpulse);
  const remaining = contactSpeed(nx, nz);
  const additional = Math.max(0, remaining - target) / normalMass;
  applyImpulse(nx, nz, additional);

  let severity = 0;
  let reportedCrash = false;
  let reportedCar: BuggyState | undefined;
  for (const car of [a, b]) {
    // Feed the resolved velocity back into the drivetrain so its speed controller
    // cannot undo the impact on the very next tick.
    car.speed = -car.vx * Math.sin(car.yaw) - car.vz * Math.cos(car.yaw);
    const deltaV = Math.hypot(impulse + additional, tangentImpulse) / car.stats.mass;
    if (deltaV < 1.9) continue;
    const sideExposure = 1 - Math.abs(-Math.sin(car.yaw) * nx - Math.cos(car.yaw) * nz);
    const crash = deltaV >= (12.5 - 3.6 * sideExposure) && closing >= 13 && car.shieldTimer <= 0;
    if (crash) car.impactRecovery = Math.max(car.impactRecovery, Math.min(0.65, 0.33 + deltaV * 0.012));
    const intensity = Math.min(1, deltaV / 19);
    car.suspensionCompression = Math.max(car.suspensionCompression, intensity * 0.85);
    if (car.hitFlashTimer > 0 && (!crash || car.hitFlashTimer > 0.32)) continue;
    car.hitFlashTimer = crash ? 0.56 : 0.25;
    if (car.isHuman && car.humanIndex >= 0) {
      const trauma = crash ? 0.34 + intensity * 0.38 : intensity * 0.31;
      sim.cameraTrauma[car.humanIndex] = Math.min(1, (sim.cameraTrauma[car.humanIndex] ?? 0) + trauma);
    }
    if (!reportedCar || (crash && !reportedCrash)) reportedCar = car;
    reportedCrash ||= crash;
    severity = Math.max(severity, intensity);
  }
  if (reportedCar) sim.events.push({
    type: reportedCrash ? 'crash' : 'collision', buggyId: reportedCar.id, humanIndex: reportedCar.humanIndex,
    intensity: reportedCrash ? Math.max(0.70, severity) : severity, x, y, z,
  });
}
