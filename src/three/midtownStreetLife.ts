import * as THREE from 'three';
import { CITY_GRID_YAW, cityToWorld } from '../game/manhattan';
import { midtownRouteDistance, planMidtownStreetLife, TRAFFIC_TURN_RADIUS, type StreetPath } from '../game/midtownLifePlan';

type FleetKind = 'taxi' | 'police' | 'sedan' | 'suv' | 'bus' | 'school' | 'ambulance' | 'delivery' | 'fire';
type Part = { batch: Batch; transform: THREE.Matrix4; color: THREE.Color; motion?: 'stride' | 'counter' | 'red' | 'blue' };
type Batch = { geometry: THREE.BufferGeometry; material: THREE.Material; capacity: number; mesh?: THREE.InstancedMesh };
type Actor = { parts: Part[]; path: StreetPath; distance: number; rate: number; kind?: FleetKind; standing?: boolean; lane?: number; parked?: boolean };

const roster: FleetKind[] = ['taxi', 'sedan', 'police', 'taxi', 'bus', 'suv', 'taxi', 'delivery', 'ambulance', 'taxi', 'school', 'suv', 'taxi', 'fire'];
const vehicleProfiles: Record<FleetKind, { width: number; length: number; height: number; color: string }> = {
  taxi: { width: 1.88, length: 4.55, height: 1.69, color: '#ffc32b' },
  police: { width: 1.98, length: 4.87, height: 1.82, color: '#e9eef4' },
  sedan: { width: 1.85, length: 4.43, height: 1.46, color: '#60727d' },
  suv: { width: 1.99, length: 4.9, height: 1.81, color: '#586881' },
  bus: { width: 2.49, length: 10.8, height: 3.11, color: '#e2e9ef' },
  school: { width: 2.45, length: 8.5, height: 2.92, color: '#efaf26' },
  ambulance: { width: 2.39, length: 5.95, height: 2.74, color: '#e9e9dc' },
  delivery: { width: 2.26, length: 5.63, height: 2.64, color: '#a7b3bd' },
  fire: { width: 2.45, length: 8.3, height: 3.03, color: '#bf3739' },
};

export function buildMidtownStreetLife(districts: ReadonlySet<string>, length: number, halfWidth: number) {
  const group = new THREE.Group();
  const box = new THREE.BoxGeometry(1, 1, 1);
  const tire = new THREE.CylinderGeometry(0.5, 0.5, 1, 10).rotateZ(Math.PI / 2);
  const rounded = new THREE.SphereGeometry(0.5, 10, 7);
  const panel = new THREE.PlaneGeometry(1, 1);
  const roadLight = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  const umbrella = new THREE.ConeGeometry(0.5, 1, 8);
  const textures: THREE.Texture[] = [];
  const batches: Batch[] = [];
  const batch = (geometry: THREE.BufferGeometry, material: THREE.Material): Batch => {
    const entry = { geometry, material, capacity: 0 };
    batches.push(entry);
    return entry;
  };
  const finish = new THREE.MeshStandardMaterial({ roughness: 0.56, metalness: 0.16 });
  const solid = batch(box, finish);
  const wheels = batch(tire, finish);
  const curved = batch(rounded, finish);
  const awnings = batch(umbrella, finish);
  const lamps = batch(box, new THREE.MeshBasicMaterial({ toneMapped: false }));
  const beamCanvas = document.createElement('canvas');
  beamCanvas.width = beamCanvas.height = 64;
  const beamCtx = beamCanvas.getContext('2d')!;
  const beamGradient = beamCtx.createRadialGradient(32, 36, 1, 32, 36, 26);
  beamGradient.addColorStop(0, 'rgba(255,255,255,0.21)');
  beamGradient.addColorStop(0.45, 'rgba(255,255,255,0.09)');
  beamGradient.addColorStop(1, 'rgba(255,255,255,0)');
  beamCtx.fillStyle = beamGradient;
  beamCtx.fillRect(0, 0, 64, 64);
  const beamTexture = new THREE.CanvasTexture(beamCanvas);
  textures.push(beamTexture);
  const beams = batch(roadLight, new THREE.MeshBasicMaterial({
    map: beamTexture, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false,
  }));
  const makeDecal = (label: string, background: string, color: string) => {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 64;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = background;
    ctx.fillRect(0, 0, 256, 64);
    ctx.fillStyle = color;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = 'bold 40px sans-serif';
    ctx.fillText(label, 128, 34, 243);
    const map = new THREE.CanvasTexture(canvas);
    map.colorSpace = THREE.SRGBColorSpace;
    textures.push(map);
    return batch(panel, new THREE.MeshBasicMaterial({ map, side: THREE.DoubleSide }));
  };
  const decals: Partial<Record<FleetKind, Batch>> = {
    taxi: makeDecal('NYC  TAXI', '#ffc32b', '#1d2026'),
    police: makeDecal('NYPD', '#eef2f6', '#25478a'),
    bus: makeDecal('MTA  NYCT', '#173f85', '#f0f6ff'),
    school: makeDecal('SCHOOL BUS', '#e9ac29', '#212023'),
    ambulance: makeDecal('AMBULANCE', '#eeeadd', '#b82f3b'),
    delivery: makeDecal('DELIVERY', '#e5e9e8', '#313e50'),
    fire: makeDecal('FDNY', '#b63735', '#fff5e6'),
  };
  const busRoute = makeDecal('M42  CROSSTOWN', '#191e28', '#f5bd56');
  const taxiRoof = makeDecal('TAXI', '#fff0b7', '#2c2821');
  const outline = new THREE.Object3D();
  const add = (parts: Part[], target: Batch, color: string,
    x: number, y: number, z: number, w: number, h: number, d: number,
    yaw = 0, pitch = 0, motion?: Part['motion']) => {
    outline.position.set(x, y, z);
    outline.rotation.set(pitch, yaw, 0);
    outline.scale.set(w, h, d);
    outline.updateMatrix();
    parts.push({ batch: target, color: new THREE.Color(color), transform: outline.matrix.clone(), motion });
    target.capacity++;
  };

  const makeVehicle = (kind: FleetKind, index: number) => {
    const parts: Part[] = [];
    const { width: w, length: d, height: h, color } = vehicleProfiles[kind];
    const transit = kind === 'school' || kind === 'bus';
    const commercial = transit || kind === 'ambulance' || kind === 'delivery' || kind === 'fire';
    const emergency = kind === 'ambulance' || kind === 'fire' || kind === 'police';
    const paint = kind === 'sedan' || kind === 'suv' ? ['#6f7e92', '#333a45', '#955661', '#b7b7be'][index % 4] : color;
    const cabin = commercial ? 0.92 : 0.66;
    const cabinHeight = commercial ? h - 1.03 : h - 0.95;
    add(parts, solid, paint, 0, 0.69, 0, w, 0.71, d);
    add(parts, solid, '#272c37', 0, 0.46, 0, w * 0.98, 0.28, d + 0.07);
    add(parts, solid, paint, 0, h - cabinHeight / 2, commercial ? 0.02 : 0.17, w * 0.91, cabinHeight, d * cabin);
    add(parts, beams, '#ffe3a8', 0, 0.003, -d / 2 - 2.6, w * 1.48, 1, 7.3);
    const windshieldZ = commercial ? -d * 0.458 : -d * 0.32;
    const glassY = commercial ? h - 0.59 : h - 0.23;
    add(parts, solid, '#213041', 0, glassY, windshieldZ, w * 0.75, commercial ? 0.72 : 0.37, 0.06, 0, commercial ? 0.0 : -0.35);
    add(parts, solid, '#243648', 0, glassY - 0.04, commercial ? d * 0.485 : d * 0.365, w * 0.71, commercial ? 0.53 : 0.26, 0.07);
    add(parts, solid, '#1a2029', 0, 0.70, -d / 2 - 0.026, w * 0.50, 0.22, 0.06);
    add(parts, solid, '#a0a8b3', 0, 0.49, d / 2 + 0.044, w * 0.25, 0.10, 0.04);
    for (const side of [-1, 1]) {
      for (const axle of [-1, 1]) {
        const z = axle * d * 0.33;
        const radius = commercial ? 0.89 : 0.67;
        add(parts, wheels, '#191a21', side * w * 0.46, radius / 2, z, 0.33, radius, radius);
        add(parts, wheels, '#697785', side * w * 0.52, radius / 2, z, 0.13, radius * 0.57, radius * 0.57);
      }
      add(parts, lamps, '#fff1cc', side * w * 0.34, 0.73, -d / 2 - 0.055, 0.31, 0.125, 0.075);
      add(parts, lamps, '#eb443c', side * w * 0.37, 0.70, d / 2 + 0.055, 0.30, 0.12, 0.07);
      const windows = transit ? Math.floor(d / 1.27) : commercial ? 3 : 2;
      for (let i = 0; i < windows; i++) {
        const span = d * (commercial ? 0.82 : 0.53);
        const z = (i - (windows - 1) / 2) * span / windows;
        add(parts, solid, '#243748', side * w * 0.46, glassY, z + 0.17, 0.04,
          commercial ? 0.54 : 0.26, span / windows - 0.15);
      }
      const stripe = kind === 'police' || kind === 'bus' ? '#215a9f' : kind === 'ambulance' || kind === 'fire' ? '#bc3a36' : '#282936';
      if (commercial || kind === 'police') {
        add(parts, solid, stripe, side * w * 0.504, commercial ? 1.12 : 0.87, 0, 0.035, 0.22, d * 0.93);
      }
      const decal = decals[kind];
      if (decal) add(parts, decal, '#ffffff', side * (w * 0.505 + 0.025), commercial ? 1.38 : 0.84,
        0.28, transit ? 2.08 : 1.36, commercial ? 0.41 : 0.30, 1, side * Math.PI / 2);
      if (emergency) {
        add(parts, solid, '#202837', side * 0.30, h + 0.045, -0.36, 0.58, 0.10, 0.24);
        add(parts, lamps, side < 0 ? '#ff433b' : '#448fff', side * 0.30, h + 0.105, -0.36,
          0.49, 0.10, 0.23, 0, 0, side < 0 ? 'red' : 'blue');
      }
    }
    if (kind === 'taxi') {
      add(parts, solid, '#ffdda0', 0, h + 0.105, -0.15, 0.67, 0.19, 0.32);
      for (const side of [-1, 1]) add(parts, taxiRoof, '#fff9ea', 0, h + 0.11, -0.15 + 0.171 * side, 0.63, 0.16, 1);
    }
    if (kind === 'bus') add(parts, busRoute, '#ffffff', 0, h - 0.13, windshieldZ - 0.08, w * 0.78, 0.24, 1);
    if (kind === 'fire') add(parts, solid, '#c4c9cb', 0, h + 0.08, 1.48, 0.55, 0.11, d * 0.48);
    if (kind === 'ambulance') {
      add(parts, solid, '#b82c31', 0, 1.72, d * 0.485 + 0.044, 0.63, 0.14, 0.04);
      add(parts, solid, '#b82c31', 0, 1.72, d * 0.485 + 0.044, 0.14, 0.63, 0.04);
    }
    return parts;
  };

  const makePedestrian = (index: number, slot: number) => {
    const parts: Part[] = [];
    const size = 0.89 + ((index * 7 + slot * 3) % 12) * 0.018;
    const coat = ['#455d7a', '#a76046', '#786789', '#abaeb4', '#426556', '#c39a68', '#394057'][(index + slot * 3) % 7];
    const skin = ['#a86b51', '#d09a78', '#73472f', '#d5ae91', '#9e674d'][(index * 2 + slot) % 5];
    const pant = ['#30364b', '#504751', '#394856'][slot % 3];
    const bodyPart = (target: Batch, tint: string, x: number, y: number, z: number, w: number, h: number, d: number, motion?: Part['motion']) =>
      add(parts, target, tint, x * size, y * size, z * size, w * size, h * size, d * size, 0, 0, motion);
    bodyPart(curved, skin, 0, 1.57, 0, 0.23, 0.28, 0.23);
    bodyPart(curved, slot % 3 === 0 ? '#4b5565' : '#302626', 0, 1.67, 0.018, 0.24, 0.12, 0.23);
    bodyPart(curved, coat, 0, 1.13, 0, 0.41, 0.68, 0.28);
    for (const side of [-1, 1]) {
      const gait = side < 0 ? 'stride' : 'counter';
      bodyPart(solid, pant, side * 0.091, 0.47, 0, 0.13, 0.73, 0.15, gait);
      bodyPart(solid, coat, side * 0.224, 1.08, 0, 0.10, 0.48, 0.12, side < 0 ? 'counter' : 'stride');
      bodyPart(solid, '#292b34', side * 0.092, 0.105, -0.042, 0.14, 0.12, 0.25, gait);
    }
    if (slot % 4 === 0) bodyPart(solid, '#4c4244', 0, 1.13, 0.19, 0.29, 0.37, 0.15);
    if (slot % 5 === 0) bodyPart(solid, '#b99f81', 0.29, 0.78, 0, 0.13, 0.25, 0.19);
    return parts;
  };

  const { roads, sidewalks } = planMidtownStreetLife(districts, length, halfWidth);
  const cityTraffic: Actor[] = roads.flatMap((path, index) => {
    const perimeter = 2 * path.length + 2 * Math.PI * TRAFFIC_TURN_RADIUS;
    const count = Math.max(3, Math.min(12, Math.floor(perimeter / 16)));
    return Array.from({ length: count }, (_, slot) => {
      const kind = slot === 0 ? 'taxi' : roster[(index * 3 + slot) % roster.length];
      return {
        path, kind, rate: 7.9 + (index % 4) * 0.68,
        distance: (slot + (index % 7) / 7) * perimeter / count,
        parts: makeVehicle(kind, index + slot),
      };
    });
  });
  // Put recognizable cabs and cruisers at selected curb approaches, where drivers can
  // actually see them from the race without adding civilian cars to the race surface.
  const curbside: Actor[] = [];
  roads.forEach((path, index) => {
    if (path.length < 30) return;
    const start = midtownRouteDistance(path.u, path.v, length).metres;
    const end = midtownRouteDistance(path.u + (path.alongU ? path.length : 0),
      path.v + (path.alongU ? 0 : path.length), length).metres;
    if (Math.min(start, end) > halfWidth + 23) return;
    const distance = start < end ? 4.5 : path.length - 4.5;
    const kind = index % 3 === 0 ? 'police' : 'taxi';
    const lane = -7.05;
    const u = path.u + (path.alongU ? distance : -lane);
    const v = path.v + (path.alongU ? lane : distance);
    if (midtownRouteDistance(u, v, length).metres < halfWidth + 3.1) return;
    curbside.push({ path, kind, distance, rate: 0, parts: makeVehicle(kind, index), parked: true, lane });
  });
  const vehicles = [...cityTraffic, ...curbside];
  const markingGeometry = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  const markings = new THREE.InstancedMesh(markingGeometry, new THREE.MeshStandardMaterial({ color: '#a7955c' }),
    roads.reduce((total, path) => total + Math.max(0, Math.floor((path.length - 12) / 8)), 0));
  let stripeCount = 0;
  for (const path of roads) {
    for (let offset = 8; offset + 12 <= path.length; offset += 8) {
      const point = cityToWorld(path.u + (path.alongU ? offset : 0), path.v + (path.alongU ? 0 : offset));
      outline.position.set(point.x, -0.275, point.z);
      outline.rotation.set(0, CITY_GRID_YAW + (path.alongU ? -Math.PI / 2 : 0), 0);
      outline.scale.set(0.12, 1, 3.7);
      outline.updateMatrix();
      markings.setMatrixAt(stripeCount++, outline.matrix);
    }
  }
  markings.count = stripeCount;
  markings.computeBoundingSphere();
  group.add(markings);
  const crowd: Actor[] = sidewalks.flatMap((path, index) => {
    const count = Math.max(4, Math.min(22, Math.floor(path.length / 6.6)));
    return Array.from({ length: count }, (_, slot) => ({
      path, parts: makePedestrian(index, slot),
      rate: 0.9 + (slot % 6) * 0.12,
      distance: (slot + (index % 5) * 0.19) * path.length * 2 / count,
      lane: (slot % 3 - 1) * 0.70,
      standing: slot % 4 === 2,
    }));
  });

  const vendors: Actor[] = sidewalks.flatMap((path, index) => {
    if (path.length < 40 || index % 4 !== 1) return [];
    const parts: Part[] = [];
    add(parts, solid, '#8b929a', 0, 0.73, 0, 0.88, 1.02, 1.74);
    add(parts, solid, '#c1c5c8', 0, 1.29, 0, 1.0, 0.14, 1.83);
    add(parts, solid, '#5d6067', 0, 1.88, 0, 0.055, 1.19, 0.055);
    add(parts, awnings, index % 3 === 0 ? '#b93f46' : '#e3ac36', 0, 2.48, 0, 2.10, 0.64, 2.40);
    add(parts, lamps, '#ffcc86', 0.49, 1.47, 0, 0.07, 0.09, 1.35);
    const distance = path.length * (0.32 + (index % 5) * 0.085);
    const cart = { path, parts, rate: 0, distance, standing: true, lane: 0.74 };
    const customers = [0, 1, 2].map((slot) => ({
      path, parts: makePedestrian(index, slot + 2), rate: 0, distance: distance + 1.4 + slot * 0.87,
      standing: true, lane: slot % 2 ? -0.56 : 0.32,
    }));
    return [cart, ...customers];
  });

  for (const entry of batches) {
    if (!entry.capacity) continue;
    const mesh = new THREE.InstancedMesh(entry.geometry, entry.material, entry.capacity);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.frustumCulled = false;
    mesh.count = 0;
    entry.mesh = mesh;
    group.add(mesh);
  }
  const peopleAndVendors = [...crowd, ...vendors];
  const transform = new THREE.Object3D();
  const combined = new THREE.Matrix4();
  const animated = new THREE.Matrix4();
  const gaitRotation = new THREE.Matrix4();

  const flushActor = (actor: Actor, elapsed: number) => {
    for (const { batch: entry, transform: local, color, motion } of actor.parts) {
      const mesh = entry.mesh!;
      if (motion === 'red' || motion === 'blue') {
        const responding = actor.kind !== 'police' || (Math.floor(actor.path.raceDistance / 82) % 3 === 0);
        if (!responding || (Math.floor(elapsed * 5 + actor.distance) % 2 === 0) !== (motion === 'red')) continue;
      }
      if ((motion === 'stride' || motion === 'counter') && !actor.standing) {
        const swing = Math.sin(elapsed * actor.rate * 6.4 + actor.distance) * 0.38 * (motion === 'stride' ? 1 : -1);
        animated.multiplyMatrices(local, gaitRotation.makeRotationX(swing));
        combined.multiplyMatrices(transform.matrix, animated);
      } else {
        combined.multiplyMatrices(transform.matrix, local);
      }
      mesh.setMatrixAt(mesh.count, combined);
      mesh.setColorAt(mesh.count, color);
      mesh.count++;
    }
  };

  return {
    group,
    update(elapsed: number, racers: readonly number[]) {
      for (const entry of batches) if (entry.mesh) entry.mesh.count = 0;
      for (const actor of vehicles) {
        const { path } = actor;
        if (!racers.some((s) => Math.abs(s - path.raceDistance) < 235)) continue;
        const r = TRAFFIC_TURN_RADIUS;
        const arc = Math.PI * r;
        const loop = 2 * path.length + 2 * arc;
        // Cars share a lane speed and keep their spacing through the green/red cycle.
        const clock = elapsed + (path.alongU ? 0 : 9);
        const open = Math.floor(clock / 18) * 8.1 + Math.min(clock % 18, 8.1);
        const travelled = actor.rate * (open * 0.72 + clock * 0.28);
        const position = (travelled + actor.distance) % loop;
        let along: number;
        let cross: number;
        let angle: number;
        if (position < path.length) {
          along = position; cross = -r; angle = 0;
        } else if (position < path.length + arc) {
          angle = (position - path.length) / r;
          along = path.length + Math.sin(angle) * r;
          cross = -Math.cos(angle) * r;
        } else if (position < 2 * path.length + arc) {
          along = 2 * path.length + arc - position; cross = r; angle = Math.PI;
        } else {
          angle = Math.PI + (position - 2 * path.length - arc) / r;
          along = Math.sin(angle) * r;
          cross = -Math.cos(angle) * r;
        }
        if (actor.parked) {
          along = actor.distance;
          cross = actor.lane ?? -7.05;
          angle = 0;
        }
        const { x, z } = cityToWorld(path.u + (path.alongU ? along : -cross), path.v + (path.alongU ? cross : along));
        transform.position.set(x, -0.26, z);
        transform.rotation.y = CITY_GRID_YAW + (path.alongU ? -Math.PI / 2 : 0) + angle;
        transform.updateMatrix();
        flushActor(actor, elapsed);
      }
      for (const actor of peopleAndVendors) {
        const { path, distance, standing, lane = 0 } = actor;
        if (!racers.some((s) => Math.abs(s - path.raceDistance) < 138)) continue;
        const trip = (distance + (standing ? 0 : elapsed * actor.rate)) % (path.length * 2);
        const forward = trip < path.length;
        const along = forward ? trip : path.length * 2 - trip;
        const { x, z } = cityToWorld(path.u + (path.alongU ? along : lane), path.v + (path.alongU ? lane : along));
        transform.position.set(x, 0.16 + (standing ? 0 : Math.abs(Math.sin(elapsed * actor.rate * 7 + distance)) * 0.034), z);
        transform.rotation.y = CITY_GRID_YAW + (path.alongU ? -Math.PI / 2 : 0) + (forward ? 0 : Math.PI) + (standing ? 0.88 : 0);
        transform.updateMatrix();
        flushActor(actor, elapsed);
      }
      for (const { mesh } of batches) {
        if (!mesh?.count) continue;
        mesh.instanceMatrix.needsUpdate = true;
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      }
    },
    dispose() {
      markings.material.dispose();
      [box, tire, rounded, panel, roadLight, umbrella, markingGeometry].forEach((geometry) => geometry.dispose());
      new Set(batches.map(({ material }) => material)).forEach((mat) => mat.dispose());
      textures.forEach((texture) => texture.dispose());
    },
  };
}
