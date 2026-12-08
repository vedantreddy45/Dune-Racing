import test from 'node:test';
import { midtownDistricts, midtownRouteDistance, planMidtownStreetLife, TRAFFIC_TURN_RADIUS, TRAFFIC_VEHICLE_RADIUS } from './midtownLifePlan.ts';
import { resolveManhattanImpact } from './manhattanImpact.ts';
import { harborVehicleContact, initHarborPhysics } from './harborPhysics.ts';
import assert from 'node:assert/strict';
import {
  addLeaderboardRecord,
  formatRaceTime,
  SEED_LEADERBOARD,
  sortLeaderboardForTrack,
} from './leaderboard.ts';
import {
  activatePowerUp,
  buildHudSnapshot,
  computeBuggyStats,
  createRaceSimulation,
  stepRaceSimulation,
} from './physics.ts';
import {
  getUpcomingCorner,
  TRACK_LIST,
  distanceKmToMeters,
  groundHeightAt,
  sampleTrackAt,
  trackToWorld,
  worldToTrackCoord,
} from './tracks.ts';
import { createDriftAttack, updateDriftAttack, driftTargets, driftMedal } from './driftAttack.ts';
import { draftTarget, radarContacts } from './racecraft.ts';
import { roomStartBlocker } from './roomRules.ts';
import { TimeTrialRecorder, nextTrialMedal, sampleGhost, trialMedal, trialTargets } from './timeTrial.ts';
import { readStandardPad } from './gamepad.ts';
import type { BuggyConfig, PlayerControlInput } from './types.ts';

await initHarborPhysics();

const p1Config: BuggyConfig = {
  name: 'PLAYER 1',
  colorHex: '#f97316',
  accentHex: '#fde047',
  chassis: 'striker',
  tires: 'knobby',
  rig: 'lightbar',
};

const p2Config: BuggyConfig = {
  name: 'PLAYER 2',
  colorHex: '#0ea5e9',
  accentHex: '#e0f2fe',
  chassis: 'dart',
  tires: 'paddle',
  rig: 'wing',
};

const idleInput: PlayerControlInput = {
  throttle: 0,
  steer: 0,
  boost: false,
  useItemJustPressed: false,
};

test('track spline maps world coordinates back to s and lateralOffset for 2km, 3km, and 5km', () => {
  for (const km of [2, 3, 5] as const) {
    const lengthMeters = distanceKmToMeters(km);
    for (const { id: trackId } of TRACK_LIST) {
      for (const s of [0, 45, 85, 600, lengthMeters * 0.5, lengthMeters - 45, lengthMeters]) {
        const world = trackToWorld(trackId, s, 4.5, lengthMeters);
        const mapped = worldToTrackCoord(trackId, world.x, world.z, lengthMeters);
        assert.ok(Math.abs(mapped.s - s) < 0.75, `${trackId} ${km}km at s=${s} mapped to ${mapped.s}`);
        assert.ok(
          Math.abs(mapped.lateralOffset - 4.5) < 0.5,
          `${trackId} ${km}km lateral offset at s=${s} mapped to ${mapped.lateralOffset}`,
        );
      }
      const startSample = sampleTrackAt(trackId, 0, lengthMeters);
      assert.ok(startSample.tz < -0.7, 'Start tangent has a negative Z component');
    }
  }
});

test('Harbor is level through straights and banks only where curvature is high', () => {
  const sim = createRaceSimulation({ trackId: 'harbor', distanceKm: 2, mode: 'solo', p1Config });
  assert.equal(sim.ramps.length, 0);
  for (let s = 0; s < 2000; s += 4) {
    const sample = sampleTrackAt('harbor', s, 2000);
    assert.equal(sample.y, 0);
    if (Math.abs(sample.curvature) <= 0.012) assert.equal(Math.abs(sample.bank), 0);
    assert.ok(Math.abs(sample.bank) <= 0.139);
  }
});

test('Midtown stays level across the whole road and keeps both directions of city turns', () => {
  for (const distanceKm of [2, 3, 5] as const) {
    const { lengthMeters, ramps } = createRaceSimulation({ trackId: 'manhattan', distanceKm, mode: 'solo', p1Config });
    assert.deepEqual(ramps, []);
    const turns = new Set<number>();
    for (let s = 0; s <= lengthMeters; s += 5) {
      const sample = sampleTrackAt('manhattan', s, lengthMeters);
      turns.add(Math.sign(sample.curvature));
      assert.equal(sample.bank, 0);
      for (const lateral of [-11.5, 11.5]) {
        const world = trackToWorld('manhattan', s, lateral, lengthMeters);
        const projected = worldToTrackCoord('manhattan', world.x, world.z, lengthMeters);
        assert.equal(world.y, 0);
        assert.ok(Math.abs(projected.s - s) < 0.001);
        assert.ok(Math.abs(projected.lateralOffset - lateral) < 0.001);
      }
    }
    assert.deepEqual([...turns].sort(), [-1, 0, 1]);
  }
});

test('Midtown side-street traffic and sidewalks keep the closed course clear', () => {
  const halfWidth = TRACK_LIST.find((track) => track.id === 'manhattan')!.halfWidth;
  for (const length of [2000, 3000, 5000]) {
    const { roads, sidewalks } = planMidtownStreetLife(midtownDistricts(length), length, halfWidth);
    assert.ok(roads.length > 60 && sidewalks.length > 60, 'street activity extends along the route');
    let approaches = 0;
    for (const road of roads) {
      const { u, v, alongU } = road;
      for (let s = 0; s <= road.length; s += 1) {
        const { metres } = midtownRouteDistance(u + (alongU ? s : 0), v + (alongU ? 0 : s), length);
        assert.ok(metres >= halfWidth + TRAFFIC_TURN_RADIUS + TRAFFIC_VEHICLE_RADIUS);
      }
      if (midtownRouteDistance(u, v, length).metres < halfWidth + 18) approaches++;
    }
    assert.ok(approaches >= 6, 'vehicles approach visible side streets before turning away');
    for (const path of sidewalks) {
      for (let s = 0; s <= path.length; s += 2) {
        const { metres } = midtownRouteDistance(path.u + (path.alongU ? s : 0), path.v + (path.alongU ? 0 : s), length);
        assert.ok(metres >= halfWidth + 1.9, 'pedestrians and vendor carts stay outside the track');
      }
    }
  }
});

test('Midtown rear impact transfers momentum without turning a centered hit into a spin', () => {
  const sim = createRaceSimulation({ trackId: 'manhattan', mode: 'splitscreen', p1Config, p2Config, fillWithAi: false });
  const [rear, lead] = sim.buggies;
  Object.assign(rear, { x: 0, z: 3.9, yaw: 0, speed: 36, vx: 0, vz: -36 });
  Object.assign(lead, { x: 0, z: 0, yaw: 0, speed: 25, vx: 0, vz: -25 });
  const before = rear.vz * rear.stats.mass + lead.vz * lead.stats.mass;
  resolveManhattanImpact(sim, rear, lead, { nx: 0, nz: -1, x: 0, y: 0.5, z: 2, overlap: 0.19 });
  assert.ok(rear.speed > 25 && rear.speed < 36);
  assert.ok(lead.speed < 36 && lead.speed > 25);
  assert.ok(Math.abs(rear.vz * rear.stats.mass + lead.vz * lead.stats.mass - before) < 0.0001);
  assert.equal(rear.impactYawRate, 0);
  assert.equal(lead.impactYawRate, 0);
  assert.deepEqual(sim.events.map((event) => event.type), ['collision']);
});

test('Midtown gives a severe side hit more lateral movement and recovery than a light sideswipe', () => {
  let lightDeflection = 0;
  for (const approach of [7, 27]) {
    const sim = createRaceSimulation({ trackId: 'manhattan', mode: 'splitscreen', p1Config, p2Config, fillWithAi: false });
    const [striker, victim] = sim.buggies;
    Object.assign(striker, { x: -2, z: 0, yaw: -Math.PI / 2, speed: approach, vx: approach, vz: 0 });
    Object.assign(victim, { x: 0, z: 0, yaw: 0, speed: 26, vx: 0, vz: -26 });
    resolveManhattanImpact(sim, striker, victim, { nx: 1, nz: 0, x: -1, y: 0.5, z: 0.62, overlap: 0.2 });
    assert.equal(sim.events[0].type, approach > 20 ? 'crash' : 'collision');
    assert.equal(victim.yaw, 0);
    assert.ok(victim.vx > 0 && victim.impactYawRate > 0);
    if (approach < 20) {
      lightDeflection = victim.vx;
      assert.equal(victim.impactRecovery, 0);
    } else {
      assert.ok(victim.vx > lightDeflection * 2 && victim.impactRecovery > 0);
    }
  }
});

test('Midtown applies collision yaw over time and gives steering back as the tires recover', () => {
  const sim = createRaceSimulation({ trackId: 'manhattan', mode: 'timeTrial', p1Config, skipCountdown: true });
  const [car] = sim.buggies;
  const yaw = car.yaw;
  car.impactYawRate = 2;
  car.impactRecovery = 0.5;
  stepRaceSimulation(sim, 1 / 60, [idleInput]);
  assert.ok(car.yaw > yaw && car.yaw - yaw < 0.04);
  assert.ok(car.impactYawRate < 2);
  for (let i = 0; i < 62; i++) stepRaceSimulation(sim, 1 / 60, [idleInput]);
  assert.equal(car.impactYawRate, 0);
  assert.equal(car.impactRecovery, 0);
});

test('Midtown transfers speed during a complete simulation tick with real Rapier contacts', () => {
  const sim = createRaceSimulation({ trackId: 'manhattan', mode: 'splitscreen', p1Config, p2Config,
    fillWithAi: false, skipCountdown: true });
  const place = (car: typeof sim.buggies[number], s: number, speed: number) => {
    const { x, y, z, sample } = trackToWorld('manhattan', s, 0);
    Object.assign(car, { x, y, z, s, yaw: sample.yaw, speed, vx: sample.tx * speed, vz: sample.tz * speed });
  };
  const [rear, lead] = sim.buggies;
  place(rear, 80, 37);
  place(lead, 84.1, 23);
  stepRaceSimulation(sim, 1 / 60, [idleInput, idleInput]);
  assert.ok(rear.speed < 35 && lead.speed > 25);
  assert.ok(sim.events.some((event) => event.type === 'collision'));
});

test('Midtown wall contact loses outward velocity without restoring the pre-impact speed', () => {
  const sim = createRaceSimulation({ trackId: 'manhattan', mode: 'timeTrial', p1Config, skipCountdown: true });
  const [car] = sim.buggies;
  const world = trackToWorld('manhattan', 70, 11.0);
  const { nx, nz } = world.sample;
  Object.assign(car, { x: world.x, y: world.y, z: world.z, s: 70, yaw: Math.atan2(-nx, -nz), vx: nx * 36, vz: nz * 36, speed: 36 });
  stepRaceSimulation(sim, 1 / 60, [idleInput]);
  assert.ok(Math.abs(car.vx * nx + car.vz * nz) < 0.05);
  assert.ok(Math.abs(car.speed) < 0.05);
  assert.ok(sim.events.some((event) => event.type === 'crash'));
  for (let i = 0; i < 4; i++) stepRaceSimulation(sim, 1 / 60, [idleInput]);
  assert.ok(Math.abs(car.speed) < 0.05);
});

test('Midtown uses modern AI cars and accepts Echelon GT as a player car', () => {
  const sim = createRaceSimulation({ trackId: 'manhattan', mode: 'solo', p1Config: { ...p1Config, chassis: 'echelon' }, fillWithAi: true });
  assert.equal(sim.buggies[0].config.chassis, 'echelon');
  assert.ok(sim.buggies.length > 1);
  assert.ok(sim.buggies.slice(1).every(({ config }) => ['echelon', 'rs5', 'm4', 'vortex'].includes(config.chassis)));
});

test('normal Harbor steering and light braking cannot start a drift', () => {
  const sim = createRaceSimulation({ trackId: 'harbor', distanceKm: 2, mode: 'timeTrial', p1Config, skipCountdown: true });
  const [car] = sim.buggies;
  Object.assign(car, { speed: 33, vz: -33 });
  for (let i = 0; i < 20; i++) stepRaceSimulation(sim, 0.02, [{ ...idleInput, throttle: -0.3, steer: 0.41 }]);
  assert.equal(car.driftGrip, 0);
  assert.equal(car.bestDriftMeters, 0);
});

test('Harbor Rapier contact separates sides and rejects vertically separated cars', () => {
  const sim = createRaceSimulation({ trackId: 'harbor', distanceKm: 2, mode: 'splitscreen',
    p1Config, p2Config, fillWithAi: false, skipCountdown: true });
  const [a, b] = sim.buggies;
  Object.assign(a, { x: 0, y: 0, z: 0, yaw: 0 });
  Object.assign(b, { x: 1.91, y: 0, z: 0, yaw: 0 });
  const contact = harborVehicleContact(a, b);
  assert.ok(contact && contact.nx > 0.98 && contact.overlap > 0);
  b.y = 1.5;
  assert.equal(harborVehicleContact(a, b), null);
});

test('banked routes alternate banked turns and retain stable projection at both road edges', () => {
  for (const track of TRACK_LIST) {
    if (track.id === 'manhattan') continue;
    for (const length of [2000, 3000, 5000]) {
      let left = 0;
      let right = 0;
      for (let s = 110; s < length - 80; s += 15) {
        const sample = sampleTrackAt(track.id, s, length);
        if (Math.abs(sample.bank) < 0.06) continue;
        if (sample.curvature > 0) right++;
        else left++;
        const outside = -Math.sign(sample.curvature) * track.halfWidth;
        const edge = trackToWorld(track.id, s, outside, length);
        const inner = trackToWorld(track.id, s, -outside, length);
        assert.ok(edge.y > inner.y, `${track.id} outside edge is banked upward at ${s}`);
        const projected = worldToTrackCoord(track.id, edge.x, edge.z, length);
        assert.ok(Math.abs(projected.s - s) < 0.03, `${track.id} edge at ${s} has stable projection`);
        assert.ok(Math.abs(projected.lateralOffset - outside) < 0.03);
      }
      assert.ok(left > 2 && right > 2, `${track.id} has left and right banked turns`);
      assert.ok(getUpcomingCorner(track.id, length - 30, length) === null);
    }
  }
  assert.ok(getUpcomingCorner('harbor', 180, 2000));
});

test('handbrake initiates a measured drift, then grip returns after release', () => {
  const sim = createRaceSimulation({
    trackId: 'harbor', distanceKm: 2, mode: 'timeTrial', p1Config, skipCountdown: true,
  });
  const [car] = sim.buggies;
  Object.assign(car, { speed: 27, vx: 0, vz: -27 });
  for (let i = 0; i < 17; i++) {
    stepRaceSimulation(sim, 0.02, [{ ...idleInput, throttle: 0.75, steer: 0.68, handbrake: true }]);
  }
  assert.ok(Math.abs(car.driftAngle) > 8, 'the car yaw diverges from its travel direction');
  assert.ok(car.driftMeters > 1.5);
  assert.ok(car.driftGrip > 0.85);
  const held = car.driftGrip;
  for (let i = 0; i < 30; i++) {
    stepRaceSimulation(sim, 0.02, [{ ...idleInput, throttle: 1, steer: -0.15 }]);
  }
  assert.ok(car.driftGrip < held * 0.25);
  assert.ok(car.bestDriftMeters > 1.5);
});

test('multiplayer supports up to 5 max opponents (6 total racers)', () => {
  const sim = createRaceSimulation({
    trackId: 'redrock',
    distanceKm: 5,
    mode: 'online',
    p1Config,
    maxOpponents: 5,
    fillWithAi: true,
    skipCountdown: true,
  });

  assert.equal(sim.lengthMeters, 5000);
  assert.equal(sim.buggies.length, 6);
});

test('all vehicles have equalized top speed and acceleration while retaining handling/grip customization', () => {
  const dartPaddle = computeBuggyStats({ ...p2Config, chassis: 'dart', tires: 'paddle' });
  const bruiserMudder = computeBuggyStats({ ...p1Config, chassis: 'bruiser', tires: 'mudder' });

  assert.equal(dartPaddle.topSpeed, bruiserMudder.topSpeed);
  assert.equal(dartPaddle.acceleration, bruiserMudder.acceleration);
  assert.ok(bruiserMudder.offroadGrip > dartPaddle.offroadGrip);
  assert.ok(bruiserMudder.mass > dartPaddle.mass);

  const sim = createRaceSimulation({
    trackId: 'saltflats',
    distanceKm: 2,
    mode: 'solo',
    p1Config,
    maxOpponents: 3,
    skipCountdown: true,
  });
  const human = sim.buggies[0];
  const drive: PlayerControlInput = { throttle: 1, steer: 0, boost: false, useItemJustPressed: false };
  for (let i = 0; i < 120; i++) {
    stepRaceSimulation(sim, 0.04, [drive]);
  }
  const fastestAi = Math.max(...sim.buggies.filter((b) => !b.isHuman).map((b) => b.s));
  assert.ok(human.s >= fastestAi - 15, `Human (${human.s}) should keep pace with AI (${fastestAi})`);
});

test('split-screen simulation spawns both human players safely and advances on throttle', () => {
  const sim = createRaceSimulation({
    trackId: 'redrock',
    distanceKm: 2,
    mode: 'splitscreen',
    p1Config,
    p2Config,
    maxOpponents: 3,
    skipCountdown: true,
  });

  const humans = sim.buggies.filter((b) => b.isHuman);
  assert.equal(humans.length, 2);
  assert.equal(sim.lengthMeters, 2000);

  const startS = humans[0].s;
  const drive: PlayerControlInput = { throttle: 1, steer: 0, boost: false, useItemJustPressed: false };
  for (let i = 0; i < 40; i++) {
    stepRaceSimulation(sim, 0.025, [drive, drive]);
  }

  assert.ok(humans[0].s > startS + 8);
  assert.ok(humans[1].s > startS + 8);
});

test('brake and steer trades lateral grip for faster nitro recovery on pavement', () => {
  const setup = () => createRaceSimulation({
    trackId: 'harbor', distanceKm: 2, mode: 'solo', p1Config,
    fillWithAi: false, skipCountdown: true,
  });
  const braking = setup();
  const drifting = setup();
  for (const sim of [braking, drifting]) {
    Object.assign(sim.buggies[0], { speed: 33, vz: -33, boostMeter: 0 });
  }
  for (let i = 0; i < 8; i++) {
    stepRaceSimulation(braking, 0.025, [{ ...idleInput, throttle: -1 }]);
    stepRaceSimulation(drifting, 0.025, [{ ...idleInput, throttle: -1, steer: 0.8 }]);
  }
  const driver = drifting.buggies[0];
  assert.ok(driver.speed > braking.buggies[0].speed);
  assert.ok(driver.boostMeter > braking.buggies[0].boostMeter);
  assert.ok(driver.yaw > 0.09);
  const lateralSpeed = Math.abs(driver.vx * Math.cos(driver.yaw) - driver.vz * Math.sin(driver.yaw));
  assert.ok(lateralSpeed > 2);
});

test('nose-to-tail impact transfers momentum and reports a crash once', () => {
  const sim = createRaceSimulation({
    trackId: 'harbor', distanceKm: 2, mode: 'splitscreen',
    p1Config: { ...p1Config, chassis: 'rs5' }, p2Config: { ...p2Config, chassis: 'm4' },
    fillWithAi: false, skipCountdown: true,
  });
  const [rear, front] = sim.buggies;
  Object.assign(rear, { x: 0, y: 0, z: -4, yaw: 0, speed: 38, vz: -38 });
  Object.assign(front, { x: 0, y: 0, z: -8.32, yaw: 0, speed: 0, vz: 0 });
  stepRaceSimulation(sim, 0.025, [idleInput, idleInput]);
  assert.equal(sim.events.filter((event) => event.type === 'collision').length, 1);
  assert.ok(front.vz < -10);
  assert.ok(rear.speed < 33);
  assert.ok(front.suspensionCompression > 0);
  stepRaceSimulation(sim, 0.025, [idleInput, idleInput]);
  assert.equal(sim.events.filter((event) => event.type === 'collision').length, 0);
});

test('wall impact removes outward velocity and emits a crash', () => {
  const sim = createRaceSimulation({
    trackId: 'harbor', distanceKm: 2, mode: 'solo', p1Config,
    fillWithAi: false, skipCountdown: true,
  });
  const [car] = sim.buggies;
  Object.assign(car, { x: TRACK_LIST.find((track) => track.id === 'harbor')!.halfWidth - 0.15,
    y: 0, z: -5, yaw: -Math.PI / 2, speed: 30, vx: 30, vz: 0 });
  stepRaceSimulation(sim, 0.025, [idleInput]);
  assert.ok(car.vx < 0);
  assert.ok(car.speed < 24);
  assert.ok(sim.events.some((event) => event.type === 'collision' && event.intensity > 0.6));
});

test('power-ups apply nitro surge, shockwave knockback, and oil hazard drop', () => {
  const sim = createRaceSimulation({
    trackId: 'saltflats',
    distanceKm: 3,
    mode: 'splitscreen',
    p1Config,
    p2Config,
    skipCountdown: true,
  });
  const p1 = sim.buggies[0];
  const p2 = sim.buggies[1];

  p1.heldPowerUp = 'nitro';
  activatePowerUp(sim, p1);
  assert.equal(p1.heldPowerUp, null);
  assert.ok(p1.nitroTimer > 2.0);
  assert.ok(p1.speed > p1.stats.topSpeed);

  p2.x = p1.x + 4;
  p2.z = p1.z;
  p2.speed = 25;
  p1.heldPowerUp = 'shockwave';
  activatePowerUp(sim, p1);
  assert.ok(p2.speed < 20);
  assert.equal(sim.shockwaves.length, 1);

  p1.heldPowerUp = 'oil';
  activatePowerUp(sim, p1);
  assert.equal(sim.hazards.length, 1);
});

test('crossing finish line immediately ends race and stops car on the track', () => {
  const sim = createRaceSimulation({
    trackId: 'redrock',
    distanceKm: 2,
    mode: 'solo',
    p1Config,
    maxOpponents: 3,
    skipCountdown: true,
  });
  const p1 = sim.buggies[0];
  const nearFinish = trackToWorld('redrock', 2000 - 3, 0, 2000);
  p1.x = nearFinish.x;
  p1.y = nearFinish.y;
  p1.z = nearFinish.z;
  p1.yaw = nearFinish.sample.yaw;
  p1.speed = 35;
  p1.vx = -Math.sin(p1.yaw) * 35;
  p1.vz = -Math.cos(p1.yaw) * 35;

  const drive: PlayerControlInput = { throttle: 1, steer: 0, boost: false, useItemJustPressed: false };
  for (let i = 0; i < 20; i++) {
    stepRaceSimulation(sim, 0.03, [drive, idleInput]);
  }

  assert.equal(p1.finished, true);
  assert.equal(sim.allFinished, true);
  assert.equal(p1.speed, 0, 'Car stops cleanly at finish line');
  assert.ok(p1.s <= 2000, 'Car stays on track instead of driving off into void');

  const gInfo = groundHeightAt('redrock', p1.x, p1.z, sim.ramps, 2000);
  assert.equal(gInfo.onRoad, true);
});

test('multiplayer finish gives remaining drivers time and accepts their finish', () => {
  for (const mode of ['online', 'splitscreen'] as const) {
    const sim = createRaceSimulation({
      trackId: 'redrock', distanceKm: 2, mode, p1Config, p2Config,
      humanSlots: mode === 'online' ? [
        { id: 'one', label: 'One', humanIndex: 0, config: p1Config },
        { id: 'two', label: 'Two', humanIndex: 1, config: p2Config },
      ] : undefined,
      maxOpponents: 2, fillWithAi: false, skipCountdown: true,
    });
    const humans = sim.buggies.filter((b) => b.isHuman);
    assert.equal(humans.length, 2);
    function cross(buggy: (typeof humans)[number], offset: number) {
      const gate = trackToWorld('redrock', 1999, offset, 2000);
      Object.assign(buggy, {
        x: gate.x, y: gate.y, z: gate.z, yaw: gate.sample.yaw,
        speed: 35, vx: -Math.sin(gate.sample.yaw) * 35, vz: -Math.cos(gate.sample.yaw) * 35,
      });
      stepRaceSimulation(sim, 0.05, [idleInput, idleInput]);
    }

    cross(humans[0], -4);
    assert.equal(humans[0].finished, true);
    assert.equal(humans[1].finished, false);
    assert.equal(sim.allFinished, false);
    assert.equal(sim.graceTimer, 25);

    cross(humans[1], 4);
    assert.equal(sim.allFinished, true);
    assert.ok(humans[1].finishTime! > humans[0].finishTime!);
    assert.equal(humans[1].rank, 2);
  }
});

test('multiplayer grace expiry leaves an unfinished driver without a finish time', () => {
  const sim = createRaceSimulation({
    trackId: 'pinecrest', distanceKm: 2, mode: 'splitscreen',
    p1Config, p2Config, maxOpponents: 2, fillWithAi: false, skipCountdown: true,
  });
  sim.graceTimer = 0.025;
  stepRaceSimulation(sim, 0.05, [idleInput, idleInput]);
  assert.equal(sim.allFinished, true);
  assert.equal(sim.graceTimer, 0);
  assert.equal(sim.buggies[1].finishTime, null);
});

test('time trial uses one racer and removes random item pickups', () => {
  const sim = createRaceSimulation({
    trackId: 'riviera', distanceKm: 2, mode: 'timeTrial', p1Config,
    maxOpponents: 5, skipCountdown: true,
  });
  assert.equal(sim.buggies.length, 1);
  assert.equal(sim.pickups.length, 0);
  assert.ok(sim.boostPads.length > 0);
});

test('ghost playback interpolates and crosses the yaw wrap without spinning', () => {
  const recorder = new TimeTrialRecorder();
  recorder.capture(0, { x: 0, y: 2, z: 10, yaw: 3.1 });
  recorder.capture(0.07, { x: 1, y: 2, z: 8, yaw: 3.1 });
  recorder.capture(0.4, { x: 8, y: 4, z: 2, yaw: -3.1 }, true);
  const record = recorder.finish(0.4);
  assert.equal(record.frames.length, 2);
  const halfway = sampleGhost(record, 0.2);
  assert.deepEqual(halfway?.slice(0, 4), [0.2, 4, 3, 6]);
  assert.ok(Math.abs(Math.abs(halfway![4]) - Math.PI) < 0.0001);
  assert.equal(sampleGhost(record, 0.5), null);
});

test('standard controller keeps analog triggers and edge-detects item use', () => {
  const makePad = (x: number) => ({
    connected: true, mapping: 'standard' as const, axes: [x],
    buttons: Array.from({ length: 16 }, (_, i) => ({
      value: i === 7 ? 0.7 : i === 6 ? 0.2 : i === 2 ? 1 : 0,
    })),
  });
  const idleStick = readStandardPad(makePad(0.08), false)!;
  assert.equal(Math.abs(idleStick.steer), 0);
  assert.ok(Math.abs(idleStick.throttle - 0.5) < 0.001);
  assert.equal(idleStick.useItemJustPressed, true);
  const held = readStandardPad(makePad(1), true)!;
  assert.equal(held.steer, -1);
  assert.equal(held.useItemJustPressed, false);
});

test('medal targets scale with distance and award the best qualifying medal', () => {
  const targets = trialTargets('harbor', 2);
  assert.deepEqual(targets, { gold: 43, silver: 49, bronze: 58 });
  assert.equal(trialMedal(43, targets), 'gold');
  assert.equal(trialMedal(43.01, targets), 'silver');
  assert.equal(trialMedal(58.01, targets), null);
  assert.equal(nextTrialMedal('bronze'), 'silver');
  assert.ok(trialTargets('harbor', 5).gold > targets.gold);
});

test('sector timing interpolates each first crossing and ignores reverse crossings', () => {
  const recorder = new TimeTrialRecorder();
  assert.equal(recorder.captureProgress(1, 50, 300), null);
  assert.equal(recorder.captureProgress(2, 150, 300), 1);
  assert.equal(recorder.getSplit(1), 1.5);
  assert.equal(recorder.captureProgress(3, 90, 300), null);
  assert.equal(recorder.captureProgress(4, 250, 300), 2);
  assert.equal(recorder.getSplit(2), 3.6875);
  assert.equal(recorder.captureProgress(5, 180, 300), null);
  assert.deepEqual(recorder.finish(6).splits, [1.5, 3.6875]);
});

test('pro rivals carry more pace and deploy nitro compared with rookie rivals', () => {
  function firstRival(aiDifficulty: 'rookie' | 'pro') {
    const sim = createRaceSimulation({
      trackId: 'saltflats', distanceKm: 2, mode: 'solo', p1Config,
      maxOpponents: 1, aiDifficulty, skipCountdown: true,
    });
    sim.pickups.length = 0;
    sim.boostPads.length = 0;
    sim.ramps.length = 0;
    const rival = sim.buggies.find((car) => !car.isHuman)!;
    rival.aiDecisionTimer = 10;
    for (let i = 0; i < 120; i++) stepRaceSimulation(sim, 0.025, [idleInput]);
    return rival;
  }
  const rookie = firstRival('rookie');
  const pro = firstRival('pro');
  assert.ok(pro.s - rookie.s > 12);
  assert.ok(pro.boostMeter < rookie.boostMeter);
});

test('online ready checks require guests and allow a host to race AI alone', () => {
  const host = { clientId: 'host', config: p1Config, isHost: true, ready: true, slotIndex: 0 };
  const guest = { clientId: 'guest', config: p2Config, isHost: false, ready: false, slotIndex: 1 };
  assert.ok(roomStartBlocker([host], false));
  assert.equal(roomStartBlocker([host], true), null);
  assert.ok(roomStartBlocker([host, guest], true));
  assert.equal(roomStartBlocker([host, { ...guest, ready: true }], false), null);
});

test('drift attack banks a controlled chain, loses an off-course chain, and disallows farming in reverse', () => {
  const state = createDriftAttack();
  const frame = { progress: 0, speed: 28, clean: true, finished: false, time: 0, dt: 0.025, angle: 24 };
  for (let i = 0; i < 70; i++) {
    frame.progress += 0.7;
    frame.time += frame.dt;
    updateDriftAttack(state, frame);
  }
  assert.equal(state.score, 0);
  assert.ok(state.chain > 120 && state.multiplier > 1);

  for (let i = 0; i < 18; i++) {
    frame.time += frame.dt;
    updateDriftAttack(state, { ...frame, angle: 0 });
  }
  const best = state.score;
  assert.ok(best > 120);
  assert.equal(state.bestChain, best);
  assert.equal(state.notice, 'banked');

  for (let i = 0; i < 18; i++) updateDriftAttack(state, { ...frame, progress: frame.progress - i });
  assert.equal(state.chain, 0);
  for (let i = 0; i < 24; i++) {
    frame.progress += 0.7;
    frame.time += frame.dt;
    updateDriftAttack(state, frame);
  }
  assert.ok(state.chain > 18);
  updateDriftAttack(state, { ...frame, clean: false });
  assert.equal(state.score, best);
  assert.equal(state.notice, 'lost');
  assert.equal(driftMedal(driftTargets('pinecrest', 2).gold, driftTargets('pinecrest', 2)), 'gold');
});

test('drift attack runs alone on flat obstacles-free road and banks a clean finish', () => {
  const sim = createRaceSimulation({ trackId: 'harbor', distanceKm: 2, mode: 'driftAttack', p1Config,
    maxOpponents: 5, fillWithAi: true, skipCountdown: true });
  assert.equal(sim.buggies.length, 1);
  assert.equal(sim.pickups.length, 0);
  assert.equal(sim.ramps.length, 0);
  assert.equal(sim.boostPads.length, 0);
  const attack = sim.driftAttack!;
  attack.chain = 90;
  attack.chainSeconds = 0.7;
  const car = sim.buggies[0];
  const gate = trackToWorld('harbor', 1999.65, 0, 2000);
  Object.assign(car, { x: gate.x, y: gate.y, z: gate.z, yaw: gate.sample.yaw, speed: 40,
    vx: -Math.sin(gate.sample.yaw) * 40, vz: -Math.cos(gate.sample.yaw) * 40 });
  stepRaceSimulation(sim, 0.025, [idleInput]);
  assert.equal(sim.allFinished, true);
  assert.equal(attack.score, 90);
  assert.equal(buildHudSnapshot(sim, 'gameover').driftAttack?.chain, 0);
});

test('draft and radar use each driver heading and ignore finished or distant cars', () => {
  const sim = createRaceSimulation({ trackId: 'harbor', mode: 'splitscreen', p1Config, p2Config,
    fillWithAi: false, skipCountdown: true });
  const [driver, rival] = sim.buggies;
  Object.assign(driver, { x: 0, y: 0, z: 0, yaw: 0, speed: 34 });
  Object.assign(rival, { x: 0.4, y: 0, z: -12, yaw: 0, speed: 35 });
  assert.ok(draftTarget(driver, sim.buggies) > 0.6);
  assert.deepEqual(radarContacts(driver, sim.buggies)[0], { id: rival.id, lateral: 0.4, ahead: 12, human: true });
  assert.equal(draftTarget(rival, sim.buggies), 0);
  rival.x = 4.8;
  assert.equal(draftTarget(driver, sim.buggies), 0);
  assert.equal(radarContacts(driver, sim.buggies).length, 1);
  rival.finished = true;
  assert.equal(radarContacts(driver, sim.buggies).length, 0);
});

test('slipstream builds speed and nitro charge in the simulation', () => {
  function drive(lateral: number) {
    const sim = createRaceSimulation({
      trackId: 'harbor', distanceKm: 2, mode: 'splitscreen', p1Config, p2Config,
      fillWithAi: false, skipCountdown: true,
    });
    const [driver, rival] = sim.buggies;
    Object.assign(driver, { x: 0, y: 0, z: -2, yaw: 0, speed: 41, vz: -41, boostMeter: 10 });
    Object.assign(rival, { x: lateral, y: 0, z: -14, yaw: 0, speed: 41, vz: -41 });
    const throttle = { ...idleInput, throttle: 1 };
    for (let i = 0; i < 19; i++) stepRaceSimulation(sim, 0.02, [throttle, throttle]);
    return driver;
  }
  const inWake = drive(0);
  const outside = drive(6);
  assert.ok(inWake.draftStrength > 0.5);
  assert.equal(outside.draftStrength, 0);
  assert.ok(inWake.speed > outside.speed);
  assert.ok(inWake.boostMeter > outside.boostMeter);
});

test('leaderboard filters by track and distance (2km, 3km, 5km)', () => {
  assert.equal(formatRaceTime(82.45), '01:22.45');
  const result = addLeaderboardRecord(SEED_LEADERBOARD, {
    trackId: 'redrock',
    distanceKm: 5,
    driverName: 'TEST PILOT',
    vehicleLabel: 'Apex Dart · Paddle',
    colorHex: '#f97316',
    mode: 'online',
    timeSeconds: 125.5,
  });

  assert.equal(result.rank, 1);
  const sorted5k = sortLeaderboardForTrack(result.entries, 'redrock', 5);
  assert.equal(sorted5k[0].driverName, 'TEST PILOT');
  const sorted3k = sortLeaderboardForTrack(result.entries, 'redrock', 3);
  assert.notEqual(sorted3k[0].driverName, 'TEST PILOT');
});
