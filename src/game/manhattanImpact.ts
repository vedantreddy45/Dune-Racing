import type { BuggyState, RaceSimulation } from './types.ts';
import type { harborVehicleContact } from './harborPhysics.ts';

type Contact = NonNullable<ReturnType<typeof harborVehicleContact>>;

export function resolveManhattanImpact(sim: RaceSimulation, a: BuggyState, b: BuggyState, contact: Contact) {
  const { nx, nz, overlap, x, y, z } = contact;
  const normalAlignment = (car: BuggyState) => -Math.sin(car.yaw) * nx - Math.cos(car.yaw) * nz;
  const headingA = normalAlignment(a);
  const headingB = normalAlignment(b);
  const closing = (a.vx - b.vx) * nx + (a.vz - b.vz) * nz;
  const alongA = -(b.x - a.x) * Math.sin(a.yaw) - (b.z - a.z) * Math.cos(a.yaw);
  const rearContact = Math.cos(a.yaw - b.yaw) > 0.86 &&
    (Math.min(Math.abs(headingA), Math.abs(headingB)) >= 0.76 ||
      (Math.abs(alongA) >= 2.7 && Math.sign(alongA) === Math.sign(headingA)));
  const trailing = headingA > 0 ? a : b;
  const aShare = rearContact ? Number(trailing === a) : b.stats.mass / (a.stats.mass + b.stats.mass);
  const separation = Math.min(rearContact ? 0.18 : 0.45, Math.max(0, overlap - 0.018));
  a.x -= nx * separation * aShare;
  a.z -= nz * separation * aShare;
  b.x += nx * separation * (1 - aShare);
  b.z += nz * separation * (1 - aShare);
  if (closing <= 0) return;

  const slow = (car: BuggyState, loss: number) => {
    const previous = Math.max(0, car.speed);
    if (previous < 0.001) return;
    car.speed = Math.max(0, previous - loss);
    const scale = car.speed / previous;
    car.vx *= scale;
    car.vz *= scale;
  };
  if (rearContact) {
    slow(trailing, closing / Math.max(0.76, Math.abs(headingA)));
    return;
  }

  // Compare each driver's normal approach speed and use mass ratio for the severity
  // of the other driver's impact. Heading and direction of travel stay under player control.
  const incomingA = Math.max(0, a.vx * nx + a.vz * nz);
  const incomingB = Math.max(0, -b.vx * nx - b.vz * nz);
  const contactEffects = [
    { car: a, other: b, incoming: incomingB, alignment: headingA },
    { car: b, other: a, incoming: incomingA, alignment: headingB },
  ];
  let crash = false;
  let report: BuggyState | undefined;
  for (const { car, other, incoming, alignment } of contactEffects) {
    const equivalentSpeed = Math.min(incoming, closing) * Math.sqrt(other.stats.mass / car.stats.mass);
    const hardSide = Math.abs(alignment) < 0.80 && equivalentSpeed >= 17 && car.shieldTimer <= 0;
    const fresh = car.hitFlashTimer <= 0;
    slow(car, hardSide ? Math.max(closing * 0.8, car.speed * 0.72) : closing * 0.28);
    if (closing < 4.5 || !fresh) continue;
    car.hitFlashTimer = hardSide ? 0.55 : 0.2;
    car.suspensionCompression = Math.max(car.suspensionCompression, hardSide ? 0.9 : 0.34);
    if (hardSide || !report) report = car;
    crash ||= hardSide;
    if (car.isHuman && car.humanIndex >= 0) {
      const trauma = hardSide ? 0.72 : Math.min(0.26, closing / 65);
      sim.cameraTrauma[car.humanIndex] = Math.min(1, (sim.cameraTrauma[car.humanIndex] ?? 0) + trauma);
    }
  }
  if (report) sim.events.push({
    type: crash ? 'crash' : 'collision', buggyId: report.id, humanIndex: report.humanIndex,
    intensity: crash ? 1 : Math.min(0.55, closing / 27), x, y, z,
  });
}
