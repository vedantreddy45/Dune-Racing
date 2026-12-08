import assert from 'node:assert/strict';
import { harborVehicleContact, initHarborPhysics } from '../src/game/harborPhysics.ts';
import { resolveManhattanImpact } from '../src/game/manhattanImpact.ts';
import { createRaceSimulation } from '../src/game/physics.ts';
import type { BuggyConfig, BuggyState } from '../src/game/types.ts';

await initHarborPhysics();

const config: BuggyConfig = { name: 'Test', chassis: 'echelon', tires: 'paddle', rig: 'wing', colorHex: '#ffffff', accentHex: '#ffffff' };
const table = [
  { name: 'Centered rear-end', a: 0, b: 0, x: 0, z: -1, fast: 32, other: 18, offset: 0 },
  { name: 'Low-speed bumper', a: 0, b: 0, x: 0, z: -1, fast: 12, other: 8, offset: 0 },
  { name: 'Offset rear quarter', a: 0, b: 0, x: 0, z: -1, fast: 41, other: 22, offset: 0.83 },
  { name: 'Moving T-bone', a: -Math.PI / 2, b: 0, x: 1, z: 0, fast: 29, other: 19, offset: 0.65 },
  { name: 'Parked T-bone', a: -Math.PI / 2, b: 0, x: 1, z: 0, fast: 32, other: 0, offset: 0.76 },
  { name: 'Soft door rub', a: -0.12, b: 0, x: 1, z: 0, fast: 25, other: 25, offset: 0.31 },
  { name: 'Head-on', a: 0, b: Math.PI, x: 0, z: -1, fast: 27, other: 18, offset: 0 },
  { name: 'Glancing merge', a: -0.36, b: 0, x: 1, z: 0, fast: 37, other: 32, offset: 0.71 },
  { name: 'Heavy truck rear-end', a: 0, b: 0, x: 0, z: -1, fast: 27, other: 10, offset: 0 },
  { name: 'Reverse contact', a: Math.PI, b: Math.PI, x: 0, z: -1, fast: -10, other: -2, offset: 0 },
] as const;

const impulseYaw = (car: BuggyState) => car.impactYawRate ?? 0;
const momentum = (a: BuggyState, b: BuggyState) => [a.vx * a.stats.mass + b.vx * b.stats.mass, a.vz * a.stats.mass + b.vz * b.stats.mass];
const linearEnergy = (a: BuggyState, b: BuggyState) =>
  (a.stats.mass * (a.vx ** 2 + a.vz ** 2) + b.stats.mass * (b.vx ** 2 + b.vz ** 2)) / 2;
const setSpeed = (car: BuggyState, speed: number) => {
  car.speed = speed;
  car.vx = -Math.sin(car.yaw) * speed;
  car.vz = -Math.cos(car.yaw) * speed;
};

const report = table.map((kind, group) => {
  const issues: Record<string, number> = {};
  let failed = 0;
  for (let i = 0; i < 10; i++) {
    const flags: string[] = [];
    const leftConfig = { ...config, chassis: group === 8 ? 'bruiser' as const : config.chassis };
    const sim = createRaceSimulation({ trackId: 'manhattan', mode: 'splitscreen', p1Config: leftConfig, p2Config: config, fillWithAi: false });
    const [a, b] = sim.buggies;
    Object.assign(a, { x: 0, y: 0, z: 0, yaw: kind.a });
    Object.assign(b, { x: 0, y: 0, z: 0, yaw: kind.b });
    const offset = kind.offset * (0.85 + i / 30);
    const place = (distance: number) => {
      b.x = kind.x * distance - kind.z * offset;
      b.z = kind.z * distance + kind.x * offset;
    };
    let hi = 5;
    let lo = hi - 0.025;
    place(lo);
    while (!harborVehicleContact(a, b) && lo > 0.9) {
      hi = lo;
      lo -= 0.025;
      place(lo);
    }
    for (let k = 0; k < 20; k++) {
      const mid = (lo + hi) / 2;
      place(mid);
      if (harborVehicleContact(a, b)) lo = mid;
      else hi = mid;
    }
    place(lo - 0.06 - i * 0.012);
    const contact = harborVehicleContact(a, b);
    assert.ok(contact, `${kind.name} ${i}: expected overlapping Rapier hulls`);
    setSpeed(a, kind.fast + Math.sign(kind.fast) * (i - 4) * 0.37);
    setSpeed(b, kind.other);
    const p = momentum(a, b);
    const energy = linearEnergy(a, b);
    const centerClosing = (a.vx - b.vx) * contact.nx + (a.vz - b.vz) * contact.nz;
    assert.ok(centerClosing > 0.4, `${kind.name} ${i}: expected closing velocity`);
    const rear = group === 0 || group === 1 || group === 2 || group === 8;
    const victimSpeed = b.speed;
    resolveManhattanImpact(sim, a, b, contact);
    const nextP = momentum(a, b);
    if (Math.hypot(nextP[0] - p[0], nextP[1] - p[1]) > 0.04) flags.push('lost linear momentum');
    if (linearEnergy(a, b) > energy + 0.1) flags.push('gained linear energy');
    if (rear && b.speed < victimSpeed + 0.2) flags.push('rear hit gave lead car no drive');
    if ((group === 2 || group === 3 || group === 4 || group === 7) &&
      Math.max(Math.abs(impulseYaw(a)), Math.abs(impulseYaw(b))) < 0.05) flags.push('off-center hit produced no yaw');
    const lever = (car: BuggyState) => (contact.z - car.z) * contact.nx - (contact.x - car.x) * contact.nz;
    const remaining = (a.vx - b.vx) * contact.nx + (a.vz - b.vz) * contact.nz + impulseYaw(a) * lever(a) - impulseYaw(b) * lever(b);
    if (remaining > 0.45) flags.push('still closing at contact after solve');
    const overlap = harborVehicleContact(a, b)?.overlap ?? 0;
    if (overlap > 0.065) flags.push('excess overlap after solve');
    const crashes = sim.events.filter((ev) => ev.type === 'crash');
    if ((group === 3 || group === 4 || group === 6) && !crashes.length) flags.push('hard impact missing crash feedback');
    if ((group === 1 || group === 5) && crashes.length) flags.push('minor contact reported as crash');
    if (flags.length) failed++;
    flags.forEach((flag) => { issues[flag] = (issues[flag] ?? 0) + 1; });
  }
  return { scenarios: 10, category: kind.name, failed, issues };
});
const totals: Record<string, number> = {};
for (const { issues } of report) {
  for (const [flag, count] of Object.entries(issues)) totals[flag] = (totals[flag] ?? 0) + count;
}
const failed = report.reduce((n, row) => n + row.failed, 0);
console.log(JSON.stringify({ scenarios: 100, failed, totals, report }, null, 2));
if (process.argv.includes('--verify') && failed > 0) process.exitCode = 1;
