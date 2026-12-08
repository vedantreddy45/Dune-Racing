import { resolveManhattanImpact } from './manhattanImpact.ts';
import { harborVehicleContact } from './harborPhysics.ts';
import { createDriftAttack, updateDriftAttack } from './driftAttack.ts';
import { draftTarget, radarContacts } from './racecraft.ts';
import {
  distanceKmToMeters,
  getTrackBoostPads,
  getTrackPickups,
  getTrackRamps,
  groundHeightAt,
  TRACKS,
  trackToWorld,
  worldToTrackCoord,
} from './tracks.ts';
import type {
  AiDifficulty,
  BuggyConfig,
  BuggyState,
  BuggyStats,
  HudSnapshot,
  PlayMode,
  PlayerControlInput,
  PowerUpType,
  RaceSimulation,
  TrackDistanceKm,
  TrackId,
} from './types.ts';
import { CHASSIS_OPTIONS, TIRE_OPTIONS } from './types.ts';

const POWERUP_POOL: PowerUpType[] = ['nitro', 'shockwave', 'shield', 'oil', 'magnet'];

export function computeBuggyStats(config: BuggyConfig): BuggyStats {
  const chassis = CHASSIS_OPTIONS.find((c) => c.id === config.chassis) ?? CHASSIS_OPTIONS[0];
  const tires = TIRE_OPTIONS.find((t) => t.id === config.tires) ?? TIRE_OPTIONS[0];

  return {
    topSpeed: 50,
    acceleration: 27,
    handling: 2.38 * chassis.handlingMod * tires.handlingMod,
    offroadGrip: 0.94 * chassis.offroadMod * tires.offroadMod,
    mass: chassis.mass,
  };
}

export function createAiPoolConfigs(usedColors: string[], trackId?: TrackId): BuggyConfig[] {
  const presets: BuggyConfig[] = [
    { name: 'KAI', colorHex: '#84cc16', accentHex: '#ecfccb', chassis: 'dart', tires: 'paddle', rig: 'wing' },
    { name: 'MARA', colorHex: '#ef4444', accentHex: '#fee2e2', chassis: 'bruiser', tires: 'mudder', rig: 'spare' },
    { name: 'REX', colorHex: '#eab308', accentHex: '#1e293b', chassis: 'striker', tires: 'knobby', rig: 'lightbar' },
    { name: 'ZARA', colorHex: '#475569', accentHex: '#f97316', chassis: 'dart', tires: 'knobby', rig: 'lightbar' },
    { name: 'NOVA', colorHex: '#0ea5e9', accentHex: '#e0f2fe', chassis: 'striker', tires: 'paddle', rig: 'wing' },
    { name: 'BLITZ', colorHex: '#f97316', accentHex: '#fde047', chassis: 'bruiser', tires: 'knobby', rig: 'spare' },
  ];
  if (trackId === 'manhattan') {
    const cars = ['rs5', 'echelon', 'm4', 'vortex', 'echelon', 'm4'] as const;
    presets.forEach((preset, index) => Object.assign(preset, { chassis: cars[index], tires: 'paddle', rig: index === 3 ? 'wing' : 'lightbar' }));
  }
  const filtered = presets.filter((p) => !usedColors.includes(p.colorHex));
  return filtered.length >= 5 ? filtered : presets;
}

export interface HumanSlotSpec {
  id: string;
  label: string;
  humanIndex: number;
  config: BuggyConfig;
}

export function createRaceSimulation(params: {
  trackId: TrackId;
  distanceKm?: TrackDistanceKm;
  mode: PlayMode;
  p1Config: BuggyConfig;
  p2Config?: BuggyConfig;
  humanSlots?: HumanSlotSpec[];
  maxOpponents?: number; // 1..5
  fillWithAi?: boolean;
  aiDifficulty?: AiDifficulty;
  skipCountdown?: boolean;
}): RaceSimulation {
  const {
    trackId,
    distanceKm = 3,
    mode,
    p1Config,
    p2Config,
    humanSlots,
    maxOpponents = 3,
    fillWithAi = true,
    aiDifficulty = 'club',
    skipCountdown = false,
  } = params;

  const lengthMeters = distanceKmToMeters(distanceKm);
  const clampedOpponents = Math.max(1, Math.min(5, maxOpponents));
  const scoreEvent = mode === 'driftAttack';
  const soloEvent = mode === 'timeTrial' || scoreEvent;
  const ramps = scoreEvent ? [] : getTrackRamps(trackId, lengthMeters);
  const boostPads = scoreEvent ? [] : getTrackBoostPads(trackId, lengthMeters);
  const pickupSpawns = soloEvent ? [] : getTrackPickups(trackId, lengthMeters);

  const pickups = pickupSpawns.map((sp) => {
    const world = trackToWorld(trackId, sp.s, sp.offset, lengthMeters);
    return {
      id: sp.id,
      s: sp.s,
      offset: sp.offset,
      x: world.x,
      y: world.y + 1.05,
      z: world.z,
      cooldown: 0,
    };
  });

  const resolvedHumans: HumanSlotSpec[] = humanSlots
    ? humanSlots
    : mode === 'splitscreen' && p2Config
      ? [
          { id: 'p1', label: p1Config.name || 'PLAYER 1', humanIndex: 0, config: p1Config },
          { id: 'p2', label: p2Config.name || 'PLAYER 2', humanIndex: 1, config: p2Config },
        ]
      : [{ id: 'p1', label: p1Config.name || 'PLAYER 1', humanIndex: 0, config: p1Config }];

  // Total grid size = 1 + clampedOpponents (e.g., 2..5 opponents => 3..6 racers),
  // or if fillWithAi is false in online mode, just the connected human slots.
  const targetTotalRacers = fillWithAi && !soloEvent
    ? Math.max(resolvedHumans.length, 1 + clampedOpponents)
    : resolvedHumans.length;
  const aiCount = Math.max(0, targetTotalRacers - resolvedHumans.length);
  const aiPool = createAiPoolConfigs(resolvedHumans.map((h) => h.config.colorHex), trackId);

  const gridEntries: {
    id: string;
    label: string;
    isHuman: boolean;
    humanIndex: number;
    config: BuggyConfig;
  }[] = [
    ...resolvedHumans.map((h) => ({
      id: h.id,
      label: h.label,
      isHuman: true,
      humanIndex: h.humanIndex,
      config: h.config,
    })),
  ];

  for (let i = 0; i < aiCount; i++) {
    const cfg = aiPool[i % aiPool.length];
    gridEntries.push({
      id: `ai-${i + 1}`,
      label: cfg.name,
      isHuman: false,
      humanIndex: -1,
      config: cfg,
    });
  }

  // Spread grid cleanly across 2-wide starting rows (max 6 racers = 3 rows)
  const laneOffsets = [-4.0, 4.0];
  const buggies: BuggyState[] = gridEntries.map((entry, idx) => {
    const row = Math.floor(idx / 2);
    const col = idx % 2;
    const s = 4 + row * 4.5;
    const offset = gridEntries.length === 1 ? 0 : laneOffsets[col];
    const world = trackToWorld(trackId, s, offset, lengthMeters);

    return {
      id: entry.id,
      label: entry.label,
      isHuman: entry.isHuman,
      humanIndex: entry.humanIndex,
      config: entry.config,
      stats: computeBuggyStats(entry.config),
      x: world.x,
      y: world.y,
      z: world.z,
      vx: 0,
      vy: 0,
      vz: 0,
      speed: 0,
      yaw: world.sample.yaw,
      pitch: 0,
      roll: 0,
      steerAngle: 0,
      wheelSpin: 0,
      grounded: true,
      suspensionCompression: 0,
      s,
      lateralOffset: offset,
      boostMeter: 100,
      isBoosting: false,
      isBraking: false,
      draftStrength: 0,
      driftGrip: 0,
      driftAngle: 0,
      driftMeters: 0,
      bestDriftMeters: 0,
      heldPowerUp: null,
      nitroTimer: 0,
      shieldTimer: 0,
      spinOutTimer: 0,
      hitFlashTimer: 0,
      impactYawRate: 0,
      impactRecovery: 0,
      finished: false,
      finishTime: null,
      rank: idx + 1,
      aiTargetOffset: offset,
      aiDecisionTimer: 0.4 + idx * 0.2,
    };
  });

  const traumaCount = Math.max(2, resolvedHumans.length);
  return {
    trackId,
    distanceKm,
    lengthMeters,
    mode,
    buggies,
    aiDifficulty,
    driftAttack: scoreEvent ? createDriftAttack() : null,
    pickups,
    ramps,
    boostPads,
    hazards: [],
    shockwaves: [],
    elapsedTime: 0,
    countdownTimer: skipCountdown ? 0 : 3,
    lastCountdownTick: skipCountdown ? -1 : 4,
    hitstopTimer: 0,
    cameraTrauma: new Array(traumaCount).fill(0),
    graceTimer: null,
    allFinished: false,
    nextEntityId: 1,
    events: [],
  };
}

function wrapAngle(angle: number): number {
  let a = angle;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

function computeAiInput(sim: RaceSimulation, ai: BuggyState, dt: number): PlayerControlInput {
  const pro = sim.aiDifficulty === 'pro';
  const rookie = sim.aiDifficulty === 'rookie';
  ai.aiDecisionTimer -= dt;
  if (ai.aiDecisionTimer <= 0) {
    ai.aiDecisionTimer = pro ? 0.32 + Math.random() * 0.34 : 0.6 + Math.random() * 0.8;
    let bestOffset = Math.sin(ai.s * 0.015 + ai.rank) * (pro ? 2.7 : 3.5);

    const leadHumanNow = sim.buggies
      .filter((b) => b.isHuman)
      .reduce((max, h) => Math.max(max, h.s), 0);
    if (pro || (!rookie && ai.s <= leadHumanNow + 5)) {
      for (const p of sim.pickups) {
        if (p.cooldown <= 0 && p.s > ai.s + 8 && p.s < ai.s + 55) {
          bestOffset = p.offset;
          break;
        }
      }
      for (const pad of sim.boostPads) {
        if (pad.s > ai.s + 8 && pad.s < ai.s + 55) {
          bestOffset = pad.offset;
          break;
        }
      }
    }
    for (const h of sim.hazards) {
      const distSq = (h.x - ai.x) ** 2 + (h.z - ai.z) ** 2;
      if (distSq < 400) {
        bestOffset = ai.lateralOffset > 0 ? -4.5 : 4.5;
      }
    }

    const halfW = TRACKS[sim.trackId].halfWidth - 2.5;
    ai.aiTargetOffset = Math.max(-halfW, Math.min(halfW, bestOffset));
  }

  const lookAheadS = Math.min(sim.lengthMeters + 40, ai.s + (pro ? 15 : 17) + Math.abs(ai.speed) * (pro ? 0.44 : 0.36));
  const targetWorld = trackToWorld(sim.trackId, lookAheadS, ai.aiTargetOffset, sim.lengthMeters);
  const dx = targetWorld.x - ai.x;
  const dz = targetWorld.z - ai.z;
  const desiredYaw = Math.atan2(-dx, -dz);
  const angleErr = wrapAngle(desiredYaw - ai.yaw);
  const steer = Math.max(-1, Math.min(1, angleErr * (pro ? 2.55 : 2.1)));

  const humans = sim.buggies.filter((b) => b.isHuman);
  const leadHumanS = humans.reduce((max, h) => Math.max(max, h.s), 0);
  const gap = ai.s - leadHumanS;
  let throttle = rookie ? (gap > 5 ? 0.72 : 0.83)
    : pro ? 1 : gap > 6 ? 0.78 : gap < -20 ? 1 : 0.94;
  const boost = pro && ai.grounded && ai.speed > 19 && Math.abs(angleErr) < 0.10 &&
    ai.boostMeter > (ai.isBoosting ? 14 : 56);

  if (Math.abs(angleErr) > 0.22) throttle *= Math.max(0.64, 1 - Math.abs(angleErr) * 0.7);

  let useItemJustPressed = false;
  if (ai.heldPowerUp) {
    if (ai.heldPowerUp === 'nitro' || ai.heldPowerUp === 'magnet') {
      if (!rookie && (pro || gap < 15)) useItemJustPressed = true;
    } else if (ai.heldPowerUp === 'shield') {
      useItemJustPressed = true;
    } else if (ai.heldPowerUp === 'shockwave') {
      const nearRival = sim.buggies.some(
        (other) => other.id !== ai.id && Math.hypot(other.x - ai.x, other.z - ai.z) < 12,
      );
      if (!rookie && nearRival) useItemJustPressed = true;
    } else if (ai.heldPowerUp === 'oil') {
      const chaser = sim.buggies.some(
        (other) => other.id !== ai.id && other.s < ai.s && ai.s - other.s < 28,
      );
      if (!rookie && chaser) useItemJustPressed = true;
    }
  }

  return { throttle, steer, boost, useItemJustPressed };
}

export function pickPowerUpForRank(rank: number, total: number, rng: () => number = Math.random): PowerUpType {
  const r = rng();
  if (rank >= total) {
    if (r < 0.45) return 'nitro';
    if (r < 0.8) return 'magnet';
    return 'shockwave';
  }
  if (rank === 1) {
    if (r < 0.4) return 'shield';
    if (r < 0.75) return 'oil';
    return 'nitro';
  }
  return POWERUP_POOL[Math.floor(r * POWERUP_POOL.length) % POWERUP_POOL.length];
}

export function activatePowerUp(sim: RaceSimulation, buggy: BuggyState): void {
  const item = buggy.heldPowerUp;
  if (!item) return;
  buggy.heldPowerUp = null;

  if (item === 'nitro') {
    buggy.nitroTimer = 2.6;
    buggy.boostMeter = Math.min(100, buggy.boostMeter + 40);
    buggy.speed = Math.max(buggy.speed, buggy.stats.topSpeed * 1.28);
    if (buggy.isHuman && buggy.humanIndex >= 0 && buggy.humanIndex < sim.cameraTrauma.length) {
      sim.cameraTrauma[buggy.humanIndex] = Math.min(1, sim.cameraTrauma[buggy.humanIndex] + 0.35);
    }
    sim.events.push({
      type: 'nitro',
      buggyId: buggy.id,
      humanIndex: buggy.humanIndex,
      intensity: 1,
      x: buggy.x,
      y: buggy.y,
      z: buggy.z,
    });
  } else if (item === 'shield') {
    buggy.shieldTimer = 6.0;
    buggy.spinOutTimer = 0;
    sim.events.push({
      type: 'shield',
      buggyId: buggy.id,
      humanIndex: buggy.humanIndex,
      intensity: 0.8,
      x: buggy.x,
      y: buggy.y,
      z: buggy.z,
    });
  } else if (item === 'shockwave') {
    const maxRadius = 15;
    sim.shockwaves.push({
      id: sim.nextEntityId++,
      x: buggy.x,
      y: buggy.y + 0.6,
      z: buggy.z,
      radius: 1.5,
      maxRadius,
      alpha: 1,
      colorHex: '#facc15',
    });
    for (const other of sim.buggies) {
      if (other.id === buggy.id || other.finished) continue;
      const dx = other.x - buggy.x;
      const dz = other.z - buggy.z;
      const dist = Math.hypot(dx, dz);
      if (dist < maxRadius && other.shieldTimer <= 0 && other.nitroTimer <= 0) {
        const inv = 1 / Math.max(0.5, dist);
        const push = (1 - dist / maxRadius) * 16;
        other.vx += dx * inv * push;
        other.vz += dz * inv * push;
        other.vy = Math.max(other.vy, 4.5);
        other.speed *= 0.62;
        other.hitFlashTimer = 0.25;
        if (other.isHuman && other.humanIndex >= 0 && other.humanIndex < sim.cameraTrauma.length) {
          sim.cameraTrauma[other.humanIndex] = Math.min(1, sim.cameraTrauma[other.humanIndex] + 0.65);
        }
      }
    }
    sim.hitstopTimer = Math.max(sim.hitstopTimer, 0.045);
    if (buggy.isHuman && buggy.humanIndex >= 0 && buggy.humanIndex < sim.cameraTrauma.length) {
      sim.cameraTrauma[buggy.humanIndex] = Math.min(1, sim.cameraTrauma[buggy.humanIndex] + 0.45);
    }
    sim.events.push({
      type: 'shockwave',
      buggyId: buggy.id,
      humanIndex: buggy.humanIndex,
      intensity: 1,
      x: buggy.x,
      y: buggy.y,
      z: buggy.z,
    });
  } else if (item === 'oil') {
    const fx = -Math.sin(buggy.yaw);
    const fz = -Math.cos(buggy.yaw);
    const dropX = buggy.x - fx * 3.4;
    const dropZ = buggy.z - fz * 3.4;
    const { groundY } = groundHeightAt(sim.trackId, dropX, dropZ, sim.ramps, sim.lengthMeters);
    sim.hazards.push({
      id: sim.nextEntityId++,
      x: dropX,
      y: groundY + 0.05,
      z: dropZ,
      ownerId: buggy.id,
      ttl: 18,
    });
    sim.events.push({
      type: 'oilDrop',
      buggyId: buggy.id,
      humanIndex: buggy.humanIndex,
      intensity: 0.6,
      x: dropX,
      y: groundY,
      z: dropZ,
    });
  } else if (item === 'magnet') {
    const leaderS = sim.buggies.reduce((max, b) => Math.max(max, b.s), 0);
    const deficit = Math.max(0, leaderS - buggy.s);
    const surge = Math.min(18, 9 + deficit * 0.08);
    buggy.boostMeter = 100;
    buggy.speed = Math.max(buggy.speed, buggy.stats.topSpeed + surge * 0.6);
    buggy.nitroTimer = Math.max(buggy.nitroTimer, 1.5);
    sim.events.push({
      type: 'magnet',
      buggyId: buggy.id,
      humanIndex: buggy.humanIndex,
      intensity: 0.9,
      x: buggy.x,
      y: buggy.y,
      z: buggy.z,
    });
  }
}

export function stepRaceSimulation(
  sim: RaceSimulation,
  rawDt: number,
  humanInputs: PlayerControlInput[],
): void {
  const dt = Math.min(rawDt, 0.05);
  sim.events.length = 0;

  for (let i = 0; i < sim.cameraTrauma.length; i++) {
    sim.cameraTrauma[i] = Math.max(0, sim.cameraTrauma[i] - dt * 1.85);
  }
  for (const b of sim.buggies) {
    if (b.hitFlashTimer > 0) b.hitFlashTimer = Math.max(0, b.hitFlashTimer - dt);
    if (b.impactRecovery > 0) b.impactRecovery = Math.max(0, b.impactRecovery - dt);
  }

  if (sim.hitstopTimer > 0) {
    sim.hitstopTimer = Math.max(0, sim.hitstopTimer - dt);
    return;
  }

  if (sim.countdownTimer > 0) {
    sim.countdownTimer = Math.max(0, sim.countdownTimer - dt);
    const tick = Math.ceil(sim.countdownTimer);
    if (tick !== sim.lastCountdownTick) {
      sim.lastCountdownTick = tick;
      sim.events.push({
        type: 'countdown',
        buggyId: 'system',
        humanIndex: -1,
        intensity: tick === 0 ? 1 : 0.5,
        value: tick,
      });
    }
    return;
  }

  if (sim.allFinished) {
    return;
  }

  sim.elapsedTime += dt;
  if (sim.graceTimer !== null) sim.graceTimer = Math.max(0, sim.graceTimer - dt);

  for (const p of sim.pickups) {
    if (p.cooldown > 0) p.cooldown = Math.max(0, p.cooldown - dt);
  }

  for (let i = sim.hazards.length - 1; i >= 0; i--) {
    sim.hazards[i].ttl -= dt;
    if (sim.hazards[i].ttl <= 0) {
      sim.hazards.splice(i, 1);
    }
  }

  for (let i = sim.shockwaves.length - 1; i >= 0; i--) {
    const sw = sim.shockwaves[i];
    sw.radius += dt * 36;
    sw.alpha = Math.max(0, 1 - sw.radius / sw.maxRadius);
    if (sw.radius >= sw.maxRadius) {
      sim.shockwaves.splice(i, 1);
    }
  }

  const track = TRACKS[sim.trackId];
  const manhattan = sim.trackId === 'manhattan';
  const cityHandling = sim.trackId === 'harbor' || manhattan;
  const draftWakes = sim.buggies.length > 1 ? sim.buggies.map((car) => draftTarget(car, sim.buggies)) : [];

  for (const [index, buggy] of sim.buggies.entries()) {
    buggy.isBraking = false;
    if (buggy.nitroTimer > 0) buggy.nitroTimer = Math.max(0, buggy.nitroTimer - dt);
    if (buggy.shieldTimer > 0) buggy.shieldTimer = Math.max(0, buggy.shieldTimer - dt);
    if (buggy.spinOutTimer > 0) buggy.spinOutTimer = Math.max(0, buggy.spinOutTimer - dt);
    buggy.suspensionCompression = Math.max(0, buggy.suspensionCompression - dt * 4.5);

    if (buggy.disconnected) {
      buggy.speed = buggy.vx = buggy.vy = buggy.vz = 0;
      buggy.isBoosting = false;
      continue;
    }

    // Keep finishers parked in the runoff area.
    if (buggy.finished) {
      buggy.isBoosting = false;
      buggy.speed = Math.max(0, buggy.speed - dt * 55);
      buggy.vx *= Math.max(0, 1 - dt * 8);
      buggy.vz *= Math.max(0, 1 - dt * 8);
      buggy.x += buggy.vx * dt;
      buggy.z += buggy.vz * dt;
      const g = groundHeightAt(sim.trackId, buggy.x, buggy.z, sim.ramps, sim.lengthMeters);
      buggy.y = g.groundY;
      buggy.wheelSpin += (buggy.speed * dt) / 0.39;
      continue;
    }

    let input: PlayerControlInput;
    if (buggy.isHuman) {
      input = humanInputs[buggy.humanIndex] ?? {
        throttle: 0,
        steer: 0,
        boost: false,
        useItemJustPressed: false,
      };
    } else {
      input = computeAiInput(sim, buggy, dt);
    }

    if (input.useItemJustPressed) {
      activatePowerUp(sim, buggy);
    }

    const handbrake = input.handbrake === true;
    buggy.isBraking = buggy.grounded && (input.throttle < -0.05 || handbrake) && buggy.speed > 0.5;
    const steerMagnitude = Math.abs(input.steer);
    const brakeAndTurn = cityHandling
      ? input.throttle < -0.68 && steerMagnitude > 0.72
      : input.throttle < -0.05 && steerMagnitude > 0.38;
    const canSlide = buggy.grounded && buggy.speed > (cityHandling ? 20 : 15) && buggy.spinOutTimer <= 0;
    const loose = canSlide && ((handbrake && (steerMagnitude > (cityHandling ? 0.56 : 0.12) || buggy.driftGrip > 0.25)) || brakeAndTurn);
    const targetDriftGrip = loose ? (handbrake ? 1 : 0.86) : 0;
    const recovery = input.throttle > 0.1 ? 3.8 : 7.0;
    buggy.driftGrip += (targetDriftGrip - buggy.driftGrip) * (1 - Math.exp(-(loose ? 12 : recovery) * dt));
    const drifting = canSlide && (loose || buggy.driftGrip > 0.18);
    const wake = !drifting && input.throttle > 0.16 && Math.abs(buggy.lateralOffset) <= track.halfWidth
      ? (draftWakes[index] ?? 0) : 0;
    buggy.draftStrength += (wake - buggy.draftStrength) * (1 - Math.exp(-(wake > 0 ? 4.8 : 9) * dt));
    const wantsBoost = input.boost && buggy.boostMeter > (buggy.isBoosting && buggy.nitroTimer <= 0 ? 2 : 12) && input.throttle >= 0 && !handbrake;
    buggy.isBoosting = wantsBoost || buggy.nitroTimer > 0;
    if (wantsBoost && buggy.nitroTimer <= 0) {
      buggy.boostMeter = Math.max(0, buggy.boostMeter - dt * 34);
    } else {
      const regenRate = drifting ? 24 + Math.min(14, Math.abs(buggy.driftAngle) * 0.4) : 8 + 10 * buggy.draftStrength;
      buggy.boostMeter = Math.min(100, buggy.boostMeter + dt * regenRate);
    }

    const spinControlFactor = buggy.spinOutTimer > 0 ? 0.35 : 1.0;
    const speedRatio = Math.min(1, Math.abs(buggy.speed) / 14);
    const reverseSign = buggy.speed < -0.5 ? -1 : 1;
    const steer = cityHandling && !drifting ? input.steer * (0.62 + 0.38 * steerMagnitude) : input.steer;
    const targetSteerAngle = steer * 0.45;
    buggy.steerAngle += (targetSteerAngle - buggy.steerAngle) * Math.min(1, dt * 14);

    if (buggy.spinOutTimer > 0) {
      buggy.yaw = wrapAngle(buggy.yaw + dt * 6.8);
    } else {
      const turnRate =
        (buggy.steerAngle / 0.45) *
        buggy.stats.handling *
        (0.35 + 0.65 * speedRatio) *
        (1 - 0.28 * Math.min(1, Math.abs(buggy.speed) / buggy.stats.topSpeed)) *
        reverseSign *
        (buggy.grounded ? 1 + 0.37 * buggy.driftGrip : 0.30);
      buggy.yaw = wrapAngle(buggy.yaw + turnRate * dt);
    }

    if (manhattan && buggy.impactYawRate !== 0) {
      const decay = buggy.grounded ? 8.8 : 3.4;
      const damping = Math.exp(-decay * dt);
      buggy.yaw = wrapAngle(buggy.yaw + buggy.impactYawRate * (1 - damping) / decay);
      buggy.impactYawRate *= damping;
      if (Math.abs(buggy.impactYawRate) < 0.002) buggy.impactYawRate = 0;
    }

    const coordBefore = worldToTrackCoord(sim.trackId, buggy.x, buggy.z, sim.lengthMeters);
    if (buggy.isHuman && buggy.grounded && !drifting && Math.abs(input.steer) < 0.08 && buggy.speed > 12 && Math.abs(buggy.impactYawRate) < 0.18) {
      const yawDiff = wrapAngle(coordBefore.sample.yaw - buggy.yaw);
      if (Math.abs(yawDiff) < 0.55) {
        buggy.yaw = wrapAngle(buggy.yaw + yawDiff * dt * 1.5);
      }
    }

    const groundInfo = groundHeightAt(sim.trackId, buggy.x, buggy.z, sim.ramps, sim.lengthMeters);
    const offRoadPenalty = groundInfo.onRoad ? 1 : Math.min(0.91, 0.68 + 0.15 * buggy.stats.offroadGrip);

    const boostMult =
      buggy.nitroTimer > 0 ? 1.32 : wantsBoost ? 1.18 : buggy.shieldTimer > 0 ? 1.1 : 1.0;
    const throttleCap = input.throttle > 0.05 ? Math.min(1, input.throttle) : 1;
    const effectiveTopSpeed = buggy.stats.topSpeed * boostMult * offRoadPenalty * spinControlFactor * throttleCap * (1 + 0.058 * buggy.draftStrength);
    const recoveryGrip = 1 - Math.min(0.48, buggy.impactRecovery * 0.8);
    const effectiveAccel = buggy.stats.acceleration * recoveryGrip * (wantsBoost || buggy.nitroTimer > 0 ? 1.45 : 1 + 0.14 * buggy.draftStrength);

    if (input.throttle > 0.05) {
      if (buggy.speed < effectiveTopSpeed) {
        buggy.speed = Math.min(effectiveTopSpeed, buggy.speed + effectiveAccel * input.throttle * (1 - 0.50 * Math.max(0, buggy.speed) / effectiveTopSpeed) * dt);
      } else {
        buggy.speed = Math.max(effectiveTopSpeed, buggy.speed - dt * 14);
      }
    } else if (input.throttle < -0.05) {
      const minRev = -14;
      const brakePower = drifting ? 12 : buggy.speed > 0 ? 38 : 18;
      buggy.speed = Math.max(minRev, buggy.speed + input.throttle * brakePower * dt);
    } else {
      const drag = buggy.grounded ? 3.2 + Math.abs(buggy.speed) * 0.05 : 0.45;
      if (buggy.speed > 0) {
        buggy.speed = Math.max(0, buggy.speed - drag * dt);
      } else {
        buggy.speed = Math.min(0, buggy.speed + drag * dt);
      }
    }

    if (handbrake && buggy.grounded && buggy.speed > 0) {
      buggy.speed = Math.max(0, buggy.speed - (loose ? 12 : 26) * dt);
    }

    const fx = -Math.sin(buggy.yaw);
    const fz = -Math.cos(buggy.yaw);
    const forwardSpeed = buggy.vx * fx + buggy.vz * fz;
    const sideSpeed = -buggy.vx * fz + buggy.vz * fx;
    const paved = track.biome === 'coast' || track.biome === 'urban';
    const cornerGrip = groundInfo.onRoad ? (cityHandling ? 15.2 : paved ? 11.5 : 9) : 5.2 * buggy.stats.offroadGrip;
    const longitudinalGrip = buggy.grounded ? 10 : 0.75;
    const lateralGrip = buggy.grounded ? cornerGrip * recoveryGrip * (1 - (canSlide ? buggy.driftGrip * 0.79 : 0)) : 0.45;
    const nextForward = buggy.speed + (forwardSpeed - buggy.speed) * Math.exp(-longitudinalGrip * dt);
    const nextSide = sideSpeed * Math.exp(-lateralGrip * dt);
    buggy.vx = fx * nextForward - fz * nextSide;
    buggy.vz = fz * nextForward + fx * nextSide;
    if (buggy.grounded && groundInfo.onRoad) {
      const bankPush = -Math.sin(coordBefore.sample.bank) * 9.81 * dt;
      buggy.vx += coordBefore.sample.nx * bankPush;
      buggy.vz += coordBefore.sample.nz * bankPush;
    }
    const slipAngle = Math.atan2(nextSide, Math.max(1, nextForward)) * 180 / Math.PI;
    if (drifting && Math.abs(slipAngle) >= (cityHandling ? 11 : 8) && nextForward > 9 && groundInfo.onRoad) {
      buggy.driftAngle = slipAngle;
      buggy.driftMeters += Math.hypot(buggy.vx, buggy.vz) * dt;
      buggy.bestDriftMeters = Math.max(buggy.bestDriftMeters, buggy.driftMeters);
    } else {
      buggy.driftAngle = 0;
      buggy.driftMeters = 0;
    }

    buggy.x += buggy.vx * dt;
    buggy.z += buggy.vz * dt;

    const coordAfter = worldToTrackCoord(sim.trackId, buggy.x, buggy.z, sim.lengthMeters);
    let wallImpact = false;
    const headingError = wrapAngle(buggy.yaw - coordAfter.sample.yaw);
    const maxOffset = cityHandling ? track.halfWidth + 0.95 - Math.hypot(Math.cos(headingError), 1.96 * Math.sin(headingError))
      : track.halfWidth + (paved ? 0.15 : 2.2);
    if (Math.abs(coordAfter.lateralOffset) > maxOffset) {
      const sign = Math.sign(coordAfter.lateralOffset);
      const clampedOffset = sign * maxOffset;
      const clampedWorld = trackToWorld(sim.trackId, coordAfter.s, clampedOffset, sim.lengthMeters);
      buggy.x = clampedWorld.x;
      buggy.z = clampedWorld.z;
      const nx = sign * coordAfter.sample.nx;
      const nz = sign * coordAfter.sample.nz;
      const normalSpeed = Math.max(0, buggy.vx * nx + buggy.vz * nz);
      const restitution = manhattan ? 1 : cityHandling ? 1.04 : 1.17;
      buggy.vx -= normalSpeed * restitution * nx;
      buggy.vz -= normalSpeed * restitution * nz;
      if (cityHandling) {
        const scrape = 1 - Math.min(0.11, normalSpeed * 0.004);
        buggy.vx *= scrape;
        buggy.vz *= scrape;
      }
      const inwardCorrection = wrapAngle(coordAfter.sample.yaw - buggy.yaw);
      if (!manhattan) buggy.yaw = wrapAngle(buggy.yaw + inwardCorrection * (cityHandling ? Math.min(0.15, normalSpeed * 0.008) : Math.min(0.38, normalSpeed * 0.023)));
      if (manhattan) {
        // Keep the projected wall response in the drivetrain. Reusing the old speed
        // would drive the car back into the barrier on the next tick.
        buggy.speed = buggy.vx * fx + buggy.vz * fz;
      } else {
        buggy.speed *= 1 - Math.min(0.45, normalSpeed * 0.014);
      }
      if (normalSpeed > 3.2) {
        wallImpact = true;
        buggy.driftGrip *= 0.3;
        buggy.driftMeters = 0;
        buggy.driftAngle = 0;
      }
      if (normalSpeed > 3.2 && buggy.hitFlashTimer <= 0) {
        const intensity = Math.min(1, normalSpeed / 18);
        const crash = manhattan && normalSpeed >= 14 && buggy.shieldTimer <= 0;
        buggy.hitFlashTimer = crash ? 0.52 : 0.23;
        if (crash) buggy.impactRecovery = Math.max(buggy.impactRecovery, 0.45);
        buggy.suspensionCompression = Math.max(buggy.suspensionCompression, intensity * 0.45);
        if (buggy.isHuman) {
          sim.cameraTrauma[buggy.humanIndex] = Math.min(1, (sim.cameraTrauma[buggy.humanIndex] ?? 0) + intensity * 0.55);
        }
        sim.events.push({
          type: crash ? 'crash' : 'collision', buggyId: buggy.id, humanIndex: buggy.humanIndex, intensity,
          x: buggy.x + nx * 0.9, y: buggy.y, z: buggy.z + nz * 0.9,
        });
      }
    }

    const prevGroundY = groundInfo.groundY;
    const nextGround = groundHeightAt(sim.trackId, buggy.x, buggy.z, sim.ramps, sim.lengthMeters);

    if (buggy.grounded) {
      const slopeVy = (nextGround.groundY - prevGroundY) / Math.max(0.001, dt);
      if (groundInfo.rampSlope > 0.08 && nextGround.rampSlope === 0 &&
        prevGroundY > nextGround.groundY + 0.5 && coordAfter.s > coordBefore.s && buggy.speed > 14) {
        buggy.vy = Math.max(6.2, buggy.speed * groundInfo.rampSlope * 1.15);
        buggy.y += buggy.vy * dt;
        buggy.grounded = false;
        sim.events.push({
          type: 'jump',
          buggyId: buggy.id,
          humanIndex: buggy.humanIndex,
          intensity: 0.7,
          x: buggy.x,
          y: buggy.y,
          z: buggy.z,
        });
      } else {
        buggy.y = nextGround.groundY;
        buggy.vy = Math.min(8, slopeVy * 0.45);
      }
    } else {
      buggy.vy -= 22.0 * dt;
      buggy.y += buggy.vy * dt;
      if (buggy.y <= nextGround.groundY) {
        const impactSpeed = -buggy.vy;
        buggy.y = nextGround.groundY;
        buggy.vy = 0;
        buggy.grounded = true;
        buggy.suspensionCompression = Math.min(1, impactSpeed / 12);
        if (impactSpeed > 4.5) {
          if (buggy.isHuman && buggy.humanIndex >= 0 && buggy.humanIndex < sim.cameraTrauma.length) {
            sim.cameraTrauma[buggy.humanIndex] = Math.min(
              1,
              sim.cameraTrauma[buggy.humanIndex] + Math.min(0.45, impactSpeed * 0.03),
            );
          }
          sim.events.push({
            type: 'land',
            buggyId: buggy.id,
            humanIndex: buggy.humanIndex,
            intensity: Math.min(1, impactSpeed / 14),
            x: buggy.x,
            y: buggy.y,
            z: buggy.z,
          });
        }
      }
    }

    const targetPitch = buggy.grounded
      ? Math.asin(coordAfter.sample.ty) + nextGround.rampSlope * 0.68 - input.throttle * 0.052
      : Math.max(-0.35, Math.min(0.35, buggy.vy * 0.035));
    const slip = buggy.vx * Math.cos(buggy.yaw) - buggy.vz * Math.sin(buggy.yaw);
    const targetRoll = -input.steer * speedRatio * 0.10 + coordAfter.sample.bank + Math.max(-0.07, Math.min(0.07, slip * 0.012));
    buggy.pitch += (targetPitch - buggy.pitch) * Math.min(1, dt * 10);
    buggy.roll += (targetRoll - buggy.roll) * Math.min(1, dt * 10);

    buggy.wheelSpin += (buggy.speed * dt) / 0.39;

    const finalCoord = worldToTrackCoord(sim.trackId, buggy.x, buggy.z, sim.lengthMeters);
    buggy.s = Math.max(0, finalCoord.s);
    buggy.lateralOffset = finalCoord.lateralOffset;

    if (buggy.grounded) {
      for (const pad of sim.boostPads) {
        if (
          buggy.s >= pad.s &&
          buggy.s <= pad.s + pad.length &&
          Math.abs(buggy.lateralOffset - pad.offset) <= pad.width * 0.6
        ) {
          const leadHumanS = sim.buggies
            .filter((h) => h.isHuman)
            .reduce((max, h) => Math.max(max, h.s), 0);
          const aiAlreadyAhead = !buggy.isHuman && buggy.s > leadHumanS + 2;
          if (!aiAlreadyAhead && buggy.nitroTimer < 0.7) {
            buggy.nitroTimer = 0.85;
            buggy.boostMeter = Math.min(100, buggy.boostMeter + 28);
            buggy.speed = Math.max(buggy.speed, buggy.stats.topSpeed * 1.24);
            if (buggy.isHuman && buggy.humanIndex >= 0 && buggy.humanIndex < sim.cameraTrauma.length) {
              sim.cameraTrauma[buggy.humanIndex] = Math.min(1, sim.cameraTrauma[buggy.humanIndex] + 0.28);
            }
            sim.events.push({
              type: 'boostPad',
              buggyId: buggy.id,
              humanIndex: buggy.humanIndex,
              intensity: 0.8,
              x: buggy.x,
              y: buggy.y,
              z: buggy.z,
            });
          }
        }
      }
    }

    for (const p of sim.pickups) {
      if (p.cooldown > 0) continue;
      const distSq = (p.x - buggy.x) ** 2 + (p.z - buggy.z) ** 2;
      if (distSq < 7.2) {
        p.cooldown = 4.5;
        if (!buggy.heldPowerUp) {
          const item = pickPowerUpForRank(buggy.rank, sim.buggies.length);
          buggy.heldPowerUp = manhattan && item === 'oil' ? 'shield' : item;
        } else {
          buggy.boostMeter = Math.min(100, buggy.boostMeter + 35);
        }
        sim.events.push({
          type: 'pickup',
          buggyId: buggy.id,
          humanIndex: buggy.humanIndex,
          intensity: 0.7,
          x: p.x,
          y: p.y,
          z: p.z,
        });
      }
    }

    if (!manhattan && buggy.grounded && buggy.shieldTimer <= 0 && buggy.nitroTimer <= 0) {
      for (let i = sim.hazards.length - 1; i >= 0; i--) {
        const h = sim.hazards[i];
        if (h.ownerId === buggy.id && h.ttl > 16.5) continue;
        const distSq = (h.x - buggy.x) ** 2 + (h.z - buggy.z) ** 2;
        if (distSq < 6.2) {
          sim.hazards.splice(i, 1);
          buggy.spinOutTimer = 1.15;
          buggy.speed *= 0.55;
          buggy.hitFlashTimer = 0.25;
          if (buggy.isHuman && buggy.humanIndex >= 0 && buggy.humanIndex < sim.cameraTrauma.length) {
            sim.cameraTrauma[buggy.humanIndex] = Math.min(1, sim.cameraTrauma[buggy.humanIndex] + 0.5);
          }
          sim.events.push({
            type: 'oilHit',
            buggyId: buggy.id,
            humanIndex: buggy.humanIndex,
            intensity: 0.9,
            x: buggy.x,
            y: buggy.y,
            z: buggy.z,
          });
          break;
        }
      }
    }

    if (sim.driftAttack && buggy.isHuman) {
      updateDriftAttack(sim.driftAttack, {
        dt, time: sim.elapsedTime, speed: buggy.speed, angle: buggy.driftAngle,
        progress: Math.min(buggy.s, sim.lengthMeters), finished: buggy.s >= sim.lengthMeters,
        clean: !wallImpact && buggy.grounded && Math.abs(buggy.lateralOffset) <= track.halfWidth,
      });
    }

    // Park finishers in the runoff area.
    if (buggy.s >= sim.lengthMeters) {
      buggy.finished = true;
      const crossedAt = Math.max(0, Math.min(1,
        (sim.lengthMeters - coordBefore.s) / Math.max(0.001, finalCoord.s - coordBefore.s),
      ));
      buggy.finishTime = sim.elapsedTime - dt * (1 - crossedAt);
      buggy.s = sim.lengthMeters;
      const finishPos = trackToWorld(sim.trackId, sim.lengthMeters + 4, buggy.lateralOffset, sim.lengthMeters);
      buggy.x = finishPos.x;
      buggy.z = finishPos.z;
      buggy.y = finishPos.y;
      buggy.speed = 0;
      buggy.vx = 0;
      buggy.vz = 0;
      buggy.vy = 0;
      buggy.isBoosting = false;

      sim.events.push({
        type: 'finish',
        buggyId: buggy.id,
        humanIndex: buggy.humanIndex,
        intensity: 1,
        x: buggy.x,
        y: buggy.y,
        z: buggy.z,
        value: buggy.finishTime,
      });

      if ((sim.mode === 'online' || sim.mode === 'splitscreen') && sim.graceTimer === null) {
        sim.graceTimer = 25;
      }
    }
  }

  // Buggy-to-buggy collisions
  // Project the car's footprint onto the collision normal: nose-to-tail needs more room than door-to-door.
  for (let i = 0; i < sim.buggies.length; i++) {
    for (let j = i + 1; j < sim.buggies.length; j++) {
      const a = sim.buggies[i];
      const b = sim.buggies[j];
      if (a.finished || b.finished || a.disconnected || b.disconnected || Math.abs(a.y - b.y) > 2.2) continue;
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const dist = Math.hypot(dx, dz);
      if (dist < (cityHandling ? 4.65 : 4.3)) {
        const contact = cityHandling ? harborVehicleContact(a, b) : null;
        if (cityHandling && !contact) continue;
        if (manhattan && contact) {
          resolveManhattanImpact(sim, a, b, contact);
          continue;
        }
        const nx = contact?.nx ?? (dist > 0.001 ? dx / dist : 1);
        const nz = contact?.nz ?? (dist > 0.001 ? dz / dist : 0);
        const reach = (car: BuggyState) => {
          const alignment = Math.sin(car.yaw) * nx + Math.cos(car.yaw) * nz;
          return Math.sqrt(1.1 ** 2 + (2.02 ** 2 - 1.1 ** 2) * alignment ** 2);
        };
        const overlap = contact?.overlap ?? (reach(a) + reach(b) - dist);
        if (overlap <= 0) continue;
        const totalMass = a.stats.mass + b.stats.mass;
        const aShare = b.stats.mass / totalMass;
        const bShare = a.stats.mass / totalMass;

        a.x -= nx * overlap * aShare;
        a.z -= nz * overlap * aShare;
        b.x += nx * overlap * bShare;
        b.z += nz * overlap * bShare;

        const relVx = b.vx - a.vx;
        const relVz = b.vz - a.vz;
        const relNormal = relVx * nx + relVz * nz;
        if (relNormal < 0) {
          const impulse = -relNormal * (cityHandling ? 1.06 : 1.14);
          a.vx -= nx * impulse * aShare;
          a.vz -= nz * impulse * aShare;
          b.vx += nx * impulse * bShare;
          b.vz += nz * impulse * bShare;
          if (cityHandling) {
            const tangent = Math.max(-impulse * 0.18, Math.min(impulse * 0.18, relVx * -nz + relVz * nx));
            a.vx -= nz * tangent * aShare;
            a.vz += nx * tangent * aShare;
            b.vx += nz * tangent * bShare;
            b.vz -= nx * tangent * bShare;
          }

          if (relNormal < -5 && a.hitFlashTimer === 0 && b.hitFlashTimer === 0) {
            const severity = Math.min(1, -relNormal / 25);
            for (const car of [a, b]) {
              const projectedSpeed = -car.vx * Math.sin(car.yaw) - car.vz * Math.cos(car.yaw);
              car.speed += (projectedSpeed - car.speed) * (cityHandling ? (0.55 + severity * 0.32) : (0.35 + severity * 0.4));
              car.hitFlashTimer = 0.24;
              car.suspensionCompression = Math.max(car.suspensionCompression, severity * 0.6);
              if (!cityHandling && car.shieldTimer <= 0 && severity > 0.72) {
                car.yaw = wrapAngle(car.yaw + Math.max(-0.24, Math.min(0.24,
                  (car.vx * Math.cos(car.yaw) - car.vz * Math.sin(car.yaw)) * 0.015)));
              }
            }
            if (a.isHuman && a.humanIndex >= 0 && a.humanIndex < sim.cameraTrauma.length) {
              sim.cameraTrauma[a.humanIndex] = Math.min(1, sim.cameraTrauma[a.humanIndex] + 0.35);
            }
            if (b.isHuman && b.humanIndex >= 0 && b.humanIndex < sim.cameraTrauma.length) {
              sim.cameraTrauma[b.humanIndex] = Math.min(1, sim.cameraTrauma[b.humanIndex] + 0.35);
            }
            sim.events.push({
              type: 'collision',
              buggyId: a.id,
              humanIndex: a.humanIndex,
              intensity: severity,
              x: contact?.x ?? (a.x + b.x) * 0.5,
              y: contact?.y ?? (a.y + b.y) * 0.5,
              z: contact?.z ?? (a.z + b.z) * 0.5,
            });
          }
        }
      }
    }
  }

  // Rankings
  const sorted = sim.buggies.slice().sort((a, b) => {
    if (a.finished && b.finished) {
      return (a.finishTime ?? 0) - (b.finishTime ?? 0);
    }
    if (a.finished) return -1;
    if (b.finished) return 1;
    const connectionOrder = Number(Boolean(a.disconnected)) - Number(Boolean(b.disconnected));
    if (connectionOrder !== 0) return connectionOrder;
    return b.s - a.s;
  });
  sorted.forEach((b, idx) => {
    b.rank = idx + 1;
  });

  sim.allFinished = sim.buggies.filter((b) => b.isHuman).every((b) => b.finished || b.disconnected) || sim.graceTimer === 0;

  // Freeze the field when the results are final.
  if (sim.allFinished) {
    for (const b of sim.buggies) {
      b.speed = 0;
      b.vx = 0;
      b.vz = 0;
      b.vy = 0;
      b.isBoosting = false;
      b.isBraking = false;
      b.driftAngle = 0;
      b.driftMeters = 0;
    }
  }
}

export function buildHudSnapshot(
  sim: RaceSimulation,
  phase: HudSnapshot['phase'],
  localHumanIndex?: number,
): HudSnapshot {
  const countdownValue = sim.countdownTimer > 0
    ? Math.ceil(sim.countdownTimer)
    : sim.lastCountdownTick === 0 && sim.elapsedTime < 0.45 ? 0 : -1;

  const humans = sim.buggies
    .filter((b) =>
      localHumanIndex !== undefined
        ? b.isHuman && b.humanIndex === localHumanIndex
        : b.isHuman,
    )
    .sort((a, b) => a.humanIndex - b.humanIndex);

  const standings = sim.buggies
    .slice()
    .sort((a, b) => a.rank - b.rank)
    .map((b) => ({
      id: b.id,
      label: b.label,
      isHuman: b.isHuman,
      humanIndex: b.humanIndex,
      colorHex: b.config.colorHex,
      chassis: b.config.chassis,
      tires: b.config.tires,
      rank: b.rank,
      distanceMeters: Math.min(sim.lengthMeters, Math.round(b.s)),
      finishTime: b.finishTime,
    }));

  return {
    phase,
    mode: sim.mode,
    trackId: sim.trackId,
    distanceKm: sim.distanceKm,
    lengthMeters: sim.lengthMeters,
    elapsedTime: sim.elapsedTime,
    countdownValue,
    totalRacers: sim.buggies.length,
    graceRemaining: sim.graceTimer,
    driftAttack: sim.driftAttack ? {
      score: sim.driftAttack.score, chain: Math.floor(sim.driftAttack.chain), bestChain: sim.driftAttack.bestChain,
      multiplier: sim.driftAttack.multiplier, noticePoints: sim.driftAttack.noticePoints,
      notice: sim.elapsedTime <= sim.driftAttack.noticeUntil ? sim.driftAttack.notice : null,
    } : undefined,
    players: humans.map((b) => ({
      id: b.id,
      label: b.label,
      rank: b.rank,
      distanceMeters: Math.min(sim.lengthMeters, Math.round(b.s)),
      speedKmh: Math.round(Math.abs(b.speed) * 3.6),
      drafting: !b.finished && b.draftStrength > 0.24,
      nearby: radarContacts(b, sim.buggies),
      driftAngle: Math.round(Math.abs(b.driftAngle)),
      driftMeters: Math.round(b.driftMeters),
      bestDriftMeters: Math.round(b.bestDriftMeters),
      boostMeter: Math.round(b.boostMeter),
      heldPowerUp: b.heldPowerUp,
      nitroActive: b.nitroTimer > 0,
      shieldActive: b.shieldTimer > 0,
      spinOutActive: b.spinOutTimer > 0,
      finished: b.finished,
      finishTime: b.finishTime,
    })),
    standings,
  };
}
