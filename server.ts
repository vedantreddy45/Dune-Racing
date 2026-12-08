import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { WebSocket, WebSocketServer } from 'ws';
import { roomStartBlocker } from './src/game/roomRules.ts';
import { isTrackId } from './src/game/tracks.ts';
import { initHarborPhysics } from './src/game/harborPhysics.ts';
import { createRaceSimulation, stepRaceSimulation } from './src/game/physics.ts';
import { CHASSIS_OPTIONS } from './src/game/types.ts';
import type {
  BuggyConfig,
  PlayMode,
  PlayerControlInput,
  RaceSimulation,
  RoomMemberInfo,
  RoomStateInfo,
  TrackDistanceKm,
  TrackId,
} from './src/game/types.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

interface ConnectedClient {
  clientId: string;
  ws: WebSocket;
  roomKey: string | null;
}

interface RoomInternal {
  roomKey: string;
  hostId: string;
  trackId: TrackId;
  distanceKm: TrackDistanceKm;
  maxOpponents: number; // 2..5
  fillWithAi: boolean;
  status: 'lobby' | 'racing' | 'finished';
  members: Map<string, RoomMemberInfo>;
  inputs: Map<string, PlayerControlInput>;
  pendingItemPress: Map<string, boolean>;
  lastInputMs: Map<string, number>;
  sim: RaceSimulation | null;
  tickTimer: NodeJS.Timeout | null;
  lastTickMs: number;
}

const rooms = new Map<string, RoomInternal>();
const clients = new Map<string, ConnectedClient>();

const KEY_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

const clampAxis = (value: unknown): number =>
  typeof value === 'number' && Number.isFinite(value) ? Math.max(-1, Math.min(1, value)) : 0;

function readConfig(value: unknown): BuggyConfig | null {
  if (!value || typeof value !== 'object') return null;
  const config = value as Partial<BuggyConfig>;
  const isColor = (color: unknown) => typeof color === 'string' && /^#[0-9a-f]{6}$/i.test(color);
  if (typeof config.name !== 'string' || !isColor(config.colorHex) || !isColor(config.accentHex) ||
    !CHASSIS_OPTIONS.some((chassis) => chassis.id === config.chassis) ||
    !['knobby', 'paddle', 'mudder'].includes(config.tires ?? '') ||
    !['lightbar', 'wing', 'spare'].includes(config.rig ?? '')) return null;
  const { name, colorHex, accentHex, chassis, tires, rig } = config as BuggyConfig;
  return { name: name.trim().slice(0, 20) || 'Driver', colorHex, accentHex, chassis, tires, rig };
}

function generateRoomKey(): string {
  for (let attempt = 0; attempt < 20; attempt++) {
    let key = '';
    for (let i = 0; i < 6; i++) {
      key += KEY_CHARS[Math.floor(Math.random() * KEY_CHARS.length)];
    }
    if (!rooms.has(key)) return key;
  }
  return `DR${Date.now().toString(36).toUpperCase().slice(-4)}`;
}

function generateClientId(): string {
  return `c-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

function serializeRoom(room: RoomInternal): RoomStateInfo {
  const members = Array.from(room.members.values()).sort((a, b) => a.slotIndex - b.slotIndex);
  return {
    roomKey: room.roomKey,
    hostId: room.hostId,
    trackId: room.trackId,
    distanceKm: room.distanceKm,
    maxOpponents: room.maxOpponents,
    fillWithAi: room.fillWithAi,
    status: room.status,
    members,
  };
}

function sendJson(ws: WebSocket, payload: unknown): void {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

function broadcastToRoom(room: RoomInternal, payload: unknown): void {
  const msg = JSON.stringify(payload);
  for (const memberId of room.members.keys()) {
    const client = clients.get(memberId);
    if (client && client.ws.readyState === WebSocket.OPEN) {
      client.ws.send(msg);
    }
  }
}

function reassignSlots(room: RoomInternal): void {
  const list = Array.from(room.members.values()).sort((a, b) => a.slotIndex - b.slotIndex);
  list.forEach((m, idx) => {
    m.slotIndex = idx;
    m.isHost = m.clientId === room.hostId;
    if (m.isHost) m.ready = true;
  });
}

function stopRoomLoop(room: RoomInternal): void {
  if (room.tickTimer) {
    clearInterval(room.tickTimer);
    room.tickTimer = null;
  }
}

function removeClientFromRoom(client: ConnectedClient): void {
  if (!client.roomKey) return;
  const room = rooms.get(client.roomKey);
  client.roomKey = null;
  if (!room) return;

  room.members.delete(client.clientId);
  room.inputs.delete(client.clientId);
  room.pendingItemPress.delete(client.clientId);
  room.lastInputMs.delete(client.clientId);
  const buggy = room.sim?.buggies.find((b) => b.id === client.clientId);
  if (room.status === 'racing' && buggy && !buggy.finished) buggy.disconnected = true;

  if (room.members.size === 0) {
    stopRoomLoop(room);
    rooms.delete(room.roomKey);
    return;
  }

  if (room.hostId === client.clientId) {
    const nextHost = room.members.values().next().value;
    if (nextHost) {
      room.hostId = nextHost.clientId;
    }
  }
  reassignSlots(room);
  broadcastToRoom(room, { type: 'room:update', room: serializeRoom(room) });
}

function serializeSimState(sim: RaceSimulation) {
  return {
    elapsedTime: sim.elapsedTime,
    countdownTimer: sim.countdownTimer,
    allFinished: sim.allFinished,
    graceTimer: sim.graceTimer,
    hitstopTimer: sim.hitstopTimer,
    cameraTrauma: sim.cameraTrauma,
    buggies: sim.buggies.map((b) => ({
      id: b.id,
      x: b.x,
      y: b.y,
      z: b.z,
      vx: b.vx,
      vy: b.vy,
      vz: b.vz,
      speed: b.speed,
      yaw: b.yaw,
      pitch: b.pitch,
      roll: b.roll,
      steerAngle: b.steerAngle,
      wheelSpin: b.wheelSpin,
      grounded: b.grounded,
      suspensionCompression: b.suspensionCompression,
      s: b.s,
      lateralOffset: b.lateralOffset,
      boostMeter: b.boostMeter,
      isBoosting: b.isBoosting,
      isBraking: b.isBraking,
      draftStrength: b.draftStrength,
      driftAngle: b.driftAngle,
      driftMeters: b.driftMeters,
      bestDriftMeters: b.bestDriftMeters,
      heldPowerUp: b.heldPowerUp,
      nitroTimer: b.nitroTimer,
      shieldTimer: b.shieldTimer,
      spinOutTimer: b.spinOutTimer,
      hitFlashTimer: b.hitFlashTimer,
      impactYawRate: b.impactYawRate,
      impactRecovery: b.impactRecovery,
      finished: b.finished,
      finishTime: b.finishTime,
      rank: b.rank,
    })),
    pickupCooldowns: sim.pickups.map((p) => p.cooldown),
    hazards: sim.hazards,
    shockwaves: sim.shockwaves,
    events: sim.events,
  };
}

function startRoomRace(room: RoomInternal): void {
  stopRoomLoop(room);
  reassignSlots(room);

  const humanSlots = Array.from(room.members.values())
    .sort((a, b) => a.slotIndex - b.slotIndex)
    .map((m, idx) => ({
      id: m.clientId,
      label: m.config.name || `PLAYER ${idx + 1}`,
      humanIndex: idx,
      config: m.config,
    }));

  const mode: PlayMode = 'online';
  const sim = createRaceSimulation({
    trackId: room.trackId,
    distanceKm: room.distanceKm,
    mode,
    p1Config: humanSlots[0].config,
    humanSlots,
    maxOpponents: room.maxOpponents,
    fillWithAi: room.fillWithAi,
    skipCountdown: false,
  });

  room.sim = sim;
  room.status = 'racing';
  room.lastTickMs = Date.now();
  room.inputs.clear();
  room.pendingItemPress.clear();
  room.lastInputMs.clear();

  broadcastToRoom(room, {
    type: 'room:update',
    room: serializeRoom(room),
  });

  broadcastToRoom(room, {
    type: 'race:start',
    room: serializeRoom(room),
    simConfig: {
      trackId: sim.trackId,
      distanceKm: sim.distanceKm,
      lengthMeters: sim.lengthMeters,
      buggies: sim.buggies.map((b) => ({
        id: b.id,
        label: b.label,
        isHuman: b.isHuman,
        humanIndex: b.humanIndex,
        config: b.config,
      })),
    },
    state: serializeSimState(sim),
  });

  room.tickTimer = setInterval(() => {
    if (!room.sim || room.status !== 'racing') return;
    const now = Date.now();
    const elapsed = Math.min(0.25, Math.max(0.001, (now - room.lastTickMs) / 1000));
    room.lastTickMs = now;

    const inputs: PlayerControlInput[] = [];
    for (const buggy of room.sim.buggies) {
      if (!buggy.isHuman || buggy.disconnected) continue;
      const base = room.inputs.get(buggy.id);
      const lastInput = room.lastInputMs.get(buggy.id) ?? 0;
      const itemPressed = room.pendingItemPress.get(buggy.id) === true;
      room.pendingItemPress.delete(buggy.id);
      if (base && now - lastInput <= 500) {
        inputs[buggy.humanIndex] = { ...base, useItemJustPressed: itemPressed };
      }
    }

    const events: RaceSimulation['events'] = [];
    const steps = Math.ceil(elapsed / 0.025);
    for (let step = 0; step < steps && !room.sim.allFinished; step++) {
      stepRaceSimulation(room.sim, elapsed / steps, inputs);
      events.push(...room.sim.events);
      for (const input of inputs) {
        if (input) input.useItemJustPressed = false;
      }
    }
    broadcastToRoom(room, {
      type: 'race:state',
      state: { ...serializeSimState(room.sim), events },
    });

    if (room.sim.allFinished) {
      room.status = 'finished';
      stopRoomLoop(room);
      broadcastToRoom(room, {
        type: 'room:update',
        room: serializeRoom(room),
      });
    }
  }, 50);
}

async function bootstrap() {
  await initHarborPhysics();
  const app = express();
  app.use(express.json());

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, rooms: rooms.size });
  });

  app.get('/api/rooms/:key', (req, res) => {
    const key = String(req.params.key || '').trim().toUpperCase();
    const room = rooms.get(key);
    if (!room) {
      res.status(404).json({ error: 'Room not found' });
      return;
    }
    res.json({ room: serializeRoom(room) });
  });

  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 8192 });

  wss.on('connection', (ws) => {
    const clientId = generateClientId();
    const client: ConnectedClient = { clientId, ws, roomKey: null };
    clients.set(clientId, client);

    sendJson(ws, { type: 'welcome', clientId });

    ws.on('error', () => ws.terminate());
    ws.on('message', (raw) => {
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(String(raw)) as Record<string, unknown>;
      } catch {
        return;
      }

      if (!msg || typeof msg !== 'object') return;
      const type = msg.type;
      const config = readConfig(msg.config);
      if ((type === 'create_room' || type === 'join_room' || type === 'update_config') && !config) {
        sendJson(ws, { type: 'room:error', message: 'Invalid vehicle configuration.' });
        return;
      }
      if (type === 'create_room') {
        removeClientFromRoom(client);
        const roomKey = generateRoomKey();
        const maxOpp = Math.max(2, Math.min(5, Math.round(Number(msg.maxOpponents)) || 3));
        const dist = ([2, 3, 5].includes(Number(msg.distanceKm)) ? Number(msg.distanceKm) : 3) as TrackDistanceKm;
        const trackId = isTrackId(msg.trackId) ? msg.trackId : 'redrock';

        const room: RoomInternal = {
          roomKey,
          hostId: clientId,
          trackId,
          distanceKm: dist,
          maxOpponents: maxOpp,
          fillWithAi: msg.fillWithAi !== false,
          status: 'lobby',
          members: new Map(),
          inputs: new Map(),
          pendingItemPress: new Map(),
          lastInputMs: new Map(),
          sim: null,
          tickTimer: null,
          lastTickMs: Date.now(),
        };

        room.members.set(clientId, {
          clientId,
          slotIndex: 0,
          config: config!,
          isHost: true,
          ready: true,
        });
        rooms.set(roomKey, room);
        client.roomKey = roomKey;

        sendJson(ws, {
          type: 'room:joined',
          clientId,
          room: serializeRoom(room),
        });
      } else if (type === 'join_room') {
        const key = String(msg.roomKey || '').trim().toUpperCase();
        const room = rooms.get(key);
        if (!room) {
          sendJson(ws, { type: 'room:error', message: `No room found for key "${key}".` });
          return;
        }
        if (room.status === 'racing') {
          sendJson(ws, { type: 'room:error', message: 'Race already in progress in this room.' });
          return;
        }
        const maxHumanSlots = 1 + room.maxOpponents; // up to 6 total racers
        if (!room.members.has(clientId) && room.members.size >= maxHumanSlots) {
          sendJson(ws, {
            type: 'room:error',
            message: `Room ${key} is full (${maxHumanSlots} players max).`,
          });
          return;
        }

        if (client.roomKey && client.roomKey !== key) {
          removeClientFromRoom(client);
        }

        if (!room.members.has(clientId)) {
          room.members.set(clientId, {
            clientId,
            slotIndex: room.members.size,
            config: config!,
            isHost: room.hostId === clientId,
            ready: room.hostId === clientId,
          });
        }
        reassignSlots(room);
        client.roomKey = key;

        const serialized = serializeRoom(room);
        sendJson(ws, { type: 'room:joined', clientId, room: serialized });
        broadcastToRoom(room, { type: 'room:update', room: serialized });
      } else if (type === 'leave_room') {
        removeClientFromRoom(client);
      } else if (type === 'update_config') {
        if (!client.roomKey) return;
        const room = rooms.get(client.roomKey);
        if (!room || room.status === 'racing') return;
        const member = room.members.get(clientId);
        if (!member) return;
        if (!member.isHost && JSON.stringify(member.config) !== JSON.stringify(config)) member.ready = false;
        member.config = config!;
        broadcastToRoom(room, { type: 'room:update', room: serializeRoom(room) });
      } else if (type === 'set_ready') {
        if (!client.roomKey || typeof msg.ready !== 'boolean') return;
        const room = rooms.get(client.roomKey);
        if (!room || room.status !== 'lobby') return;
        const member = room.members.get(clientId);
        if (!member || member.isHost || member.ready === msg.ready) return;
        member.ready = msg.ready;
        broadcastToRoom(room, { type: 'room:update', room: serializeRoom(room) });
      } else if (type === 'update_settings') {
        if (!client.roomKey) return;
        const room = rooms.get(client.roomKey);
        if (!room || room.hostId !== clientId || room.status === 'racing') return;
        const before = [room.trackId, room.distanceKm, room.maxOpponents, room.fillWithAi];
        if (isTrackId(msg.trackId)) {
          room.trackId = msg.trackId;
        }
        if ([2, 3, 5].includes(Number(msg.distanceKm))) {
          room.distanceKm = Number(msg.distanceKm) as TrackDistanceKm;
        }
        if (typeof msg.maxOpponents === 'number' && Number.isFinite(msg.maxOpponents)) {
          room.maxOpponents = Math.max(2, room.members.size - 1, Math.min(5, Math.round(msg.maxOpponents)));
        }
        if (msg.fillWithAi !== undefined) {
          room.fillWithAi = Boolean(msg.fillWithAi);
        }
        const after = [room.trackId, room.distanceKm, room.maxOpponents, room.fillWithAi];
        if (before.some((value, index) => value !== after[index])) {
          for (const member of room.members.values()) member.ready = member.isHost;
        }
        broadcastToRoom(room, { type: 'room:update', room: serializeRoom(room) });
      } else if (type === 'start_race') {
        if (!client.roomKey) return;
        const room = rooms.get(client.roomKey);
        if (!room || room.hostId !== clientId || room.status === 'racing') return;
        const blocker = roomStartBlocker(Array.from(room.members.values()), room.fillWithAi);
        if (blocker) {
          sendJson(ws, { type: 'room:error', message: blocker });
          return;
        }
        startRoomRace(room);
      } else if (type === 'return_lobby') {
        if (!client.roomKey) return;
        const room = rooms.get(client.roomKey);
        if (!room || room.hostId !== clientId) return;
        stopRoomLoop(room);
        room.status = 'lobby';
        room.sim = null;
        for (const member of room.members.values()) member.ready = member.isHost;
        broadcastToRoom(room, { type: 'room:lobby', room: serializeRoom(room) });
      } else if (type === 'input') {
        if (!client.roomKey) return;
        const room = rooms.get(client.roomKey);
        if (!room || room.status !== 'racing') return;
        const inp = msg.input as PlayerControlInput;
        if (!inp || typeof inp !== 'object') return;
        room.inputs.set(clientId, {
          throttle: clampAxis(inp.throttle), steer: clampAxis(inp.steer),
          boost: inp.boost === true, handbrake: inp.handbrake === true, useItemJustPressed: false,
        });
        room.lastInputMs.set(clientId, Date.now());
        if (inp.useItemJustPressed === true && room.sim?.countdownTimer === 0) {
          room.pendingItemPress.set(clientId, true);
        }
      }
    });

    ws.on('close', () => {
      removeClientFromRoom(client);
      clients.delete(clientId);
    });
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const port = Number(process.env.PORT || 3000);
  server.listen(port, '0.0.0.0', () => {
    console.log(`Dune Runners server listening on http://0.0.0.0:${port}`);
  });
}

bootstrap().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
