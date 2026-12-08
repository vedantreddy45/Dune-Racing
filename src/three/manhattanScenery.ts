import * as THREE from 'three';
import { AVENUE_SPACING, CITY_GRID_YAW, cityToWorld, STREET_SPACING, worldToCity } from '../game/manhattan';
import { sampleTrackAt, trackToWorld, worldToTrackCoord } from '../game/tracks';
import { buildMidtownStreetLife } from './midtownStreetLife';
import { MIDTOWN_BUILDING_PROFILES } from './midtownBuildingProfiles';
import facadeAtlasUrl from './assets/midtown-facades.png?url';

type Placement = { x: number; y: number; z: number; w: number; h: number; d: number; yaw: number; tint: string };
type Batch = { geometry: THREE.BufferGeometry; material: THREE.Material; items: Placement[] };

export function buildManhattanScenery(length: number, halfWidth: number) {
  const group = new THREE.Group();
  const box = new THREE.BoxGeometry(1, 1, 1);
  const plane = new THREE.PlaneGeometry(1, 1);
  const floor = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  const outline = new THREE.Shape();
  const vertices = [[-0.35, -0.5], [0.35, -0.5], [0.5, -0.35], [0.5, 0.35],
    [0.35, 0.5], [-0.35, 0.5], [-0.5, 0.35], [-0.5, -0.35]];
  vertices.forEach(([x, y], index) => index === 0 ? outline.moveTo(x, y) : outline.lineTo(x, y));
  outline.closePath();
  const towerGeometry = new THREE.ExtrudeGeometry(outline, { depth: 1, bevelEnabled: false })
    .translate(0, 0, -0.5).rotateX(-Math.PI / 2);
  const signalLens = new THREE.SphereGeometry(0.5, 10, 8);
  const archGeometry = new THREE.TorusGeometry(0.5, 0.075, 6, 16, Math.PI);
  const columnGeometry = new THREE.CylinderGeometry(0.43, 0.5, 1, 8);
  const batches: Batch[] = [];
  const textures: THREE.Texture[] = [];
  const batch = (geometry: THREE.BufferGeometry, material: THREE.Material): Batch => {
    const result = { geometry, material, items: [] };
    batches.push(result);
    return result;
  };

  const solid = batch(box, new THREE.MeshStandardMaterial({ roughness: 0.76 }));
  const masonry = new THREE.MeshStandardMaterial({ roughness: 0.82 });
  const towersMesh = batch(towerGeometry, masonry);
  const arches = batch(archGeometry, masonry);
  const pillars = batch(columnGeometry, masonry);
  const glass = batch(box, new THREE.MeshPhysicalMaterial({
    roughness: 0.25, metalness: 0.42, clearcoat: 0.85, emissive: '#4f2e14', emissiveIntensity: 0.28,
  }));
  const light = batch(box, new THREE.MeshBasicMaterial({ toneMapped: false }));
  const paint = batch(floor, new THREE.MeshStandardMaterial({ roughness: 0.94, polygonOffset: true, polygonOffsetFactor: -2 }));
  let seed = 47219;
  const random = () => {
    seed = Math.imul(seed, 1664525) + 1013904223 | 0;
    return (seed >>> 0) / 4294967296;
  };
  const makeTexture = (w: number, h: number, draw: (ctx: CanvasRenderingContext2D) => void) => {
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    draw(canvas.getContext('2d')!);
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    textures.push(texture);
    return texture;
  };
  const facadeMaps = ['#293742', '#544a45', '#4c3a32', '#35444e'].map((base) => {
    return makeTexture(512, 512, (ctx) => {
      ctx.fillStyle = base;
      ctx.fillRect(0, 0, 512, 512);
      for (let row = 0; row < 12; row++) {
        for (let col = 0; col < 6; col++) {
          ctx.save();
          ctx.scale(4, 2);
          const x = 4 + col * 21;
          const y = row * 21 + 3;
          ctx.fillStyle = '#151c25';
          ctx.fillRect(x - 1, y - 1, 17, 16);
          const power = random();
          ctx.fillStyle = power > 0.77 ? (random() > 0.43 ? '#be956b' : '#74a6c1') : '#222e3d';
          ctx.fillRect(x, y, 15, 14);
          ctx.fillStyle = 'rgba(15,24,42,0.48)';
          ctx.fillRect(x + 7, y, 2, 14);
          ctx.fillStyle = 'rgba(255,241,211,0.19)';
          ctx.fillRect(x, y + 1, 15, 2);
          ctx.restore();
        }
      }
    });
  });
  const atlas = new Image();
  atlas.onload = () => {
    facadeMaps.forEach((map, variant) => {
      const w = atlas.naturalWidth / 2;
      const h = atlas.naturalHeight / 2;
      const canvas = map.image as HTMLCanvasElement;
      const context = canvas.getContext('2d')!;
      context.drawImage(atlas, w * (variant % 2) + 2, h * Math.floor(variant / 2) + 2,
        w - 4, h - 4, 0, 0, canvas.width, canvas.height);
      map.needsUpdate = true;
    });
  };
  atlas.src = facadeAtlasUrl;
  const facades = facadeMaps.map((map) => batch(plane, new THREE.MeshStandardMaterial({
    map, emissiveMap: map, emissive: '#ffffff', emissiveIntensity: 0.87, roughness: 0.65,
  })));
  const makeSign = (label: string, background: string, foreground: string, subtitle?: string) => {
    const map = makeTexture(256, 96, (ctx) => {
      ctx.fillStyle = background;
      ctx.fillRect(0, 0, 256, 96);
      ctx.strokeStyle = foreground;
      ctx.lineWidth = 3;
      ctx.strokeRect(5, 5, 246, 86);
      ctx.fillStyle = foreground;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = 'bold 39px sans-serif';
      ctx.fillText(label, 128, subtitle ? 36 : 48, 222);
      if (subtitle) {
        ctx.font = 'bold 14px sans-serif';
        ctx.fillText(subtitle, 128, 66, 222);
      }
    });
    return batch(plane, new THREE.MeshBasicMaterial({ map, side: THREE.DoubleSide, toneMapped: false }));
  };
  const marquees = [
    makeSign('MIDTOWN', '#292064', '#baf4ff', 'NEW YORK CITY'),
    makeSign('EMPIRE', '#7c2548', '#fff2c0', 'THEATRE DISTRICT'),
    makeSign('NIGHT LINE', '#13334a', '#6efbdd', 'OPEN ALL NIGHT'),
  ];
  const shopSigns = [makeSign('DELI', '#651e2d', '#ffe6ae'), makeSign('COFFEE', '#242e36', '#ffdca4'),
    makeSign('MARKET', '#194833', '#fcf0bd'), makeSign('BOOKS', '#342f5a', '#f2e5d0')];
  const streetSigns = ['W 34 ST', 'W 42 ST', 'W 50 ST', 'W 57 ST', '5 AV', '6 AV', '7 AV', '8 AV']
    .map((name) => makeSign(name, '#086243', '#f1fdec'));
  const glowMap = makeTexture(64, 64, (ctx) => {
    const glow = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
    glow.addColorStop(0, 'rgba(255,255,255,0.31)');
    glow.addColorStop(0.33, 'rgba(255,255,255,0.19)');
    glow.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, 64, 64);
  });
  const glow = batch(floor, new THREE.MeshBasicMaterial({
    map: glowMap, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false,
  }));
  const put = (target: Batch, u: number, v: number, y: number, w: number, h: number, d: number, tint: string, yaw = CITY_GRID_YAW) => {
    target.items.push({ ...cityToWorld(u, v), y, w, h, d, yaw, tint });
  };
  const districts = new Set<string>();
  for (let s = -50; s < length + 280; s += 35) {
    const sample = sampleTrackAt('manhattan', s, length);
    const { u, v } = worldToCity(sample.x, sample.z);
    const column = Math.floor(u / AVENUE_SPACING);
    const row = Math.floor(v / STREET_SPACING);
    for (let i = -1; i <= 1; i++) {
      for (let j = -2; j <= 2; j++) districts.add(`${column + i},${row + j}`);
    }
  }

  const palette = ['#394659', '#544951', '#5f574e', '#324861'];
  const towers = MIDTOWN_BUILDING_PROFILES.filter((p) => p[2] >= 75);
  const facade = (u: number, v: number, base: number, width: number, depth: number, height: number, style: number, storefront = false) => {
    const clipped = style === 0 || style === 3;
    put(clipped ? towersMesh : solid, u, v, base + height / 2, width, height, depth, palette[style]);
    const rows = Math.max(1, Math.round(height / (style === 2 ? 13.5 : 16.2)));
    const rowHeight = (height - 0.65) / rows;
    for (let j = 0; j < rows; j++) {
      const y = base + 0.32 + (j + 0.5) * rowHeight;
      for (const side of [-1, 1]) {
        const w = width * (clipped ? 0.70 : 1);
        const d = depth * (clipped ? 0.70 : 1);
        if (clipped) {
          for (const facing of [-1, 1]) {
            const yaw = CITY_GRID_YAW + Math.atan2(side * depth, -facing * width);
            put(facades[style], u + side * width * 0.428, v + facing * depth * 0.428, y,
              Math.hypot(width, depth) * 0.148, rowHeight, 1, '#a8bbce', yaw);
          }
        }
        const across = Math.max(1, Math.round(w / 21));
        for (let i = 0; i < across; i++) {
          put(facades[style], u + ((i + 0.5) / across - 0.5) * w, v + side * (depth / 2 + 0.022),
            y, w / across - 0.06, rowHeight, 1, style === 1 ? '#bcaeba' : style === 2 ? '#cec4aa' : '#e4efff', CITY_GRID_YAW + (side > 0 ? Math.PI : 0));
        }
        const deep = Math.max(1, Math.round(d / 21));
        for (let i = 0; i < deep; i++) {
          put(facades[style], u + side * (width / 2 + 0.022), v + ((i + 0.5) / deep - 0.5) * d,
            y, d / deep - 0.06, rowHeight, 1, style === 1 ? '#bcaeba' : style === 2 ? '#cec4aa' : '#e4efff', CITY_GRID_YAW + side * Math.PI / 2);
        }
      }
    }
    // Recessed storefronts and projecting cornices give the street-facing wall depth.
    if (!storefront) return;
    const span = width * (clipped ? 0.68 : 0.94);
    const bays = Math.max(2, Math.round(span / 4.8));
    const bay = span / bays;
    for (const side of [-1, 1]) {
      const face = v + side * (depth / 2 + 0.11);
      put(solid, u, face, 2.45, span, 4.55, 0.36, style === 1 ? '#716560' : '#3e4652');
      put(solid, u, face + side * 0.22, 4.72, span + 0.45, 0.30, 0.7, '#655c54');
      put(solid, u, face + side * 0.14, 0.28, span + 0.18, 0.4, 0.52, '#313340');
      put(shopSigns[Math.abs(Math.round(u / 38)) % shopSigns.length], u, face + side * 0.38, 4.17,
        Math.min(5.6, span), 1.35, 1, '#ffffff', CITY_GRID_YAW + (side > 0 ? Math.PI : 0));
      for (let i = 0; i < bays; i++) {
        const at = u - span / 2 + (i + 0.5) * bay;
        put(glass, at, face + side * 0.21, 1.9, bay * 0.75, 2.95, 0.15, i % 3 === 1 ? '#bcc4ba' : '#776955');
        put(pillars, at - bay / 2 + 0.18, face + side * 0.18, 2.35, 0.42, 4.3, 0.52, '#655e5b');
        if (style === 1 || style === 2) {
          put(arches, at, face + side * 0.33, 3.2, bay * 0.72, 1.88, 1.2, '#9a8472');
        }
      }
    }
  };

  for (const cell of districts) {
    const [column, row] = cell.split(',').map(Number);
    const u0 = column * AVENUE_SPACING;
    const v0 = row * STREET_SPACING;
    const midU = u0 + AVENUE_SPACING / 2;
    const midV = v0 + STREET_SPACING / 2;
    put(paint, midU, midV, -0.29, AVENUE_SPACING, STREET_SPACING, 1, '#272934');
    put(solid, midU, midV, -0.02, AVENUE_SPACING - 48, 0.36, STREET_SPACING - 48, '#6d707d');
    for (const curb of [18, STREET_SPACING - 18]) {
      put(solid, midU, v0 + curb, -0.02, AVENUE_SPACING - 63, 0.36, 12, '#686b79');
    }
    for (let seam = 34; seam < AVENUE_SPACING - 31; seam += 5) {
      for (const side of [16, STREET_SPACING - 16]) {
        put(paint, u0 + seam, v0 + side, 0.165, 0.045, 2.2, 1, '#525968');
      }
    }
    for (let lot = 0; lot < 5; lot++) {
      const u = u0 + 30 + lot * 37.5 + random() * 4;
      const v = midV + (random() - 0.5) * 5;
      const near = cityToWorld(u, v);
      const route = worldToTrackCoord('manhattan', near.x, near.z, length);
      const pool = random() > 0.59 ? towers : MIDTOWN_BUILDING_PROFILES;
      const [front, depth, roof] = pool[Math.floor(random() * pool.length)];
      const w = Math.min(34, front);
      const d = Math.min(39, depth);
      const height = Math.min(245, roof);
      const style = Math.floor(random() * palette.length);
      if (Math.abs(route.lateralOffset) < halfWidth + 5 + Math.hypot(w, d) / 2) continue;
      if (height > 64) {
        const podium = Math.min(19, height * 0.24);
        facade(u, v, 0.16, w, d, podium, style, Math.abs(route.lateralOffset) < 80);
        const setback = height > 105 ? height * 0.82 : height - 6;
        const shift = style % 2 ? w * 0.06 : -w * 0.04;
        facade(u + shift, v, podium, w * 0.80, d * 0.82, setback - podium, style);
        facade(u + shift, v, setback, w * 0.60, d * 0.63, height - setback, style);
        if (height > 126 && style !== 3) {
          put(towersMesh, u + shift, v, height + 2, w * 0.44, 4, d * 0.49, '#556477');
          put(towersMesh, u + shift, v, height + 6, w * 0.32, 4, d * 0.35, '#687785');
          put(towersMesh, u + shift, v, height + 9.5, w * 0.18, 3, d * 0.24, '#7d8892');
        }
        if (height > 116) {
          put(solid, u, v, height + 13, 0.45, 10, 0.45, '#65768c');
          put(light, u, v, height + 18.1, 0.64, 0.3, 0.64, '#ff4957');
        }
      } else {
        facade(u, v, 0.16, w, d, height, style, Math.abs(route.lateralOffset) < 80);
        put(solid, u, v, height + 0.5, w * 0.63, 1.2, d * 0.67, '#555963');
      }
      const atTheater = row === 0 || row === -1 || (row % 6 === 0 && column % 3 === 0);
      if (atTheater && (lot === 0 || lot === 2) && Math.abs(route.lateralOffset) < 74 && w > 14) {
        const sign = marquees[((column + row + lot) % 3 + 3) % 3];
        for (const edge of [-1, 1]) {
          put(sign, u, v + edge * (d / 2 + 0.07), 9.6, Math.min(w - 1, 17), 6.35, 1, '#ffffff',
            CITY_GRID_YAW + (edge > 0 ? Math.PI : 0));
        }
      }
      if (Math.abs(route.lateralOffset) < 68) {
        for (const edge of [-1, 1]) {
          put(solid, u, v + edge * (d * 0.5 + 0.65), 3.1, Math.min(12, w - 1), 0.33, 1.8, palette[(style + 1) % 4]);
          put(light, u, v + edge * (d * 0.5 + 1), 3.26, Math.min(11, w - 1), 0.2, 0.25, style % 2 ? '#ffac7e' : '#78d5fb');
        }
      }
    }
  }

  const signalColors = ['#ff4439', '#ffc941', '#47ff9e'];
  const phases = [0, 1].map(() => signalColors.map(() =>
    batch(signalLens, new THREE.MeshBasicMaterial({ color: '#ffffff', toneMapped: false }))));
  const addSignal = (u: number, v: number, direction: number) => {
    const point = cityToWorld(u, v);
    const nearest = worldToTrackCoord('manhattan', point.x, point.z, length);
    if (Math.hypot(nearest.sample.x - point.x, nearest.sample.z - point.z) < halfWidth + 6.5) return;
    put(solid, u, v, 3.45, 0.16, 6.9, 0.16, '#394253');
    put(solid, u, v, 5.65, 0.57, 1.7, 0.58, '#8e7041');
    signalColors.forEach((tint, index) => {
      const y = 6.17 - index * 0.51;
      const target = phases[direction][index];
      for (const side of [-1, 1]) {
        put(target, u + (direction ? side * 0.302 : 0), v + (direction ? 0 : side * 0.302),
          y, direction ? 0.035 : 0.36, 0.32, direction ? 0.36 : 0.035, tint);
      }
    });
  };

  for (const cell of districts) {
    const [column, row] = cell.split(',').map(Number);
    const u = column * AVENUE_SPACING;
    const v = row * STREET_SPACING;
    const center = cityToWorld(u, v);
    const route = worldToTrackCoord('manhattan', center.x, center.z, length);
    const near = Math.hypot(route.sample.x - center.x, route.sample.z - center.z);
    if (near > 41 || route.s < -12 || route.s > length + 60) continue;
    addSignal(u - 18.5, v - 18.5, 0);
    addSignal(u + 18.5, v + 18.5, 0);
    addSignal(u + 18.5, v - 18.5, 1);
    addSignal(u - 18.5, v + 18.5, 1);
    for (const side of [-1, 1]) {
      for (let stripe = -11; stripe <= 11; stripe += 2.2) {
        put(paint, u + 16 * side, v + stripe, 0.049, 3.3, 1.08, 1, '#e4e4dc');
        put(paint, u + stripe, v + 16 * side, 0.049, 1.08, 3.3, 1, '#e4e4dc');
      }
    }
    for (const side of [-1, 1]) {
      put(solid, u + 25 * side, v + 26 * side, 0.49, 0.32, 0.81, 0.32, '#b92c33');
      put(solid, u + 25 * side, v + 26 * side, 0.85, 0.52, 0.21, 0.45, '#dc4a3b');
      put(solid, u + 31 * side, v + 25 * side, 0.68, 0.8, 1.03, 0.75, '#245b70');
      put(solid, u + 31 * side, v + 25 * side, 0.99, 0.81, 0.24, 0.77, '#2d7881');
    }
    const street = ((row + 1) % 4 + 4) % 4;
    const avenue = ((column + 2) % 4 + 4) % 4;
    put(streetSigns[street], u - 18.5, v - 18.5, 4.25, 2.1, 0.56, 1, '#ffffff');
    put(streetSigns[avenue + 4], u - 18.5, v - 18.5, 3.64, 1.8, 0.49, 1, '#ffffff', CITY_GRID_YAW + Math.PI / 2);
  }

  for (let s = 4; s < length + 18; s += 3.35) {
    const sample = sampleTrackAt('manhattan', s, length);
    if (sample.curvature === 0) continue;
    for (const side of [-1, 1]) {
      const barrier = trackToWorld('manhattan', s, side * (halfWidth + 1.2), length);
      const { u, v } = worldToCity(barrier.x, barrier.z);
      const depth = 3.25 * (1 - sample.curvature * side * (halfWidth + 1.2));
      put(solid, u, v, 0.37, 0.48, 0.74, depth, '#626984', sample.yaw);
      put(light, u, v, 0.60, 0.51, 0.075, depth - 0.23, '#ffb665', sample.yaw);
    }
  }

  for (let s = 16, lamp = 0; s < length + 44; s += 32, lamp++) {
    const side = lamp % 2 === 0 ? -1 : 1;
    if (sampleTrackAt('manhattan', s, length).curvature !== 0) continue;
    const point = trackToWorld('manhattan', s, side * (halfWidth + 2.55), length);
    const { u, v } = worldToCity(point.x, point.z);
    const yaw = point.sample.yaw;
    const color = lamp % 4 < 2 ? '#ffc598' : '#9ed0ff';
    put(solid, u, v, 3.55, 0.18, 7.1, 0.18, '#5c6878', yaw);
    const arm = trackToWorld('manhattan', s, side * (halfWidth + 1.54), length);
    const a = worldToCity(arm.x, arm.z);
    put(solid, a.u, a.v, 7.0, 2.3, 0.12, 0.19, '#5c6878', yaw);
    put(light, a.u, a.v, 6.9, 1.8, 0.13, 0.37, color, yaw);
    const pool = trackToWorld('manhattan', s, side * (halfWidth - 3.5), length);
    const p = worldToCity(pool.x, pool.z);
    put(glow, p.u, p.v, 0.041, 22, 28, 1, color, yaw);
  }

  const dummy = new THREE.Object3D();
  for (const { geometry, material, items } of batches) {
    const sections = new Map<number, Placement[]>();
    for (const item of items) {
      const section = Math.floor(item.z / 280);
      const placements = sections.get(section);
      if (placements) placements.push(item);
      else sections.set(section, [item]);
    }
    for (const placements of sections.values()) {
      const mesh = new THREE.InstancedMesh(geometry, material, placements.length);
      placements.forEach(({ x, y, z, w, h, d, yaw, tint }, index) => {
        dummy.position.set(x, y, z);
        dummy.rotation.set(0, yaw, 0);
        dummy.scale.set(w, geometry === floor ? 1 : h, geometry === floor ? h : d);
        dummy.updateMatrix();
        mesh.setMatrixAt(index, dummy.matrix);
        mesh.setColorAt(index, new THREE.Color(tint));
      });
      mesh.computeBoundingSphere();
      group.add(mesh);
    }
  }

  const streetLife = buildMidtownStreetLife(districts, length, halfWidth);
  group.add(streetLife.group);
  streetLife.update(0, [0]);
  return {
    group,
    update(elapsed: number, racers: readonly number[]) {
      streetLife.update(elapsed, racers);
      const phase = elapsed % 18;
      phases.forEach((colors, direction) => {
        const local = (phase + 9 * direction) % 18;
        const active = local < 7.5 ? 2 : local < 9 ? 1 : 0;
        colors.forEach((color, index) => (color.material as THREE.MeshBasicMaterial).color.setScalar(index === active ? 1 : 0.065));
      });
    },
    dispose() {
      atlas.onload = null;
      streetLife.dispose();
      signalLens.dispose();
      box.dispose();
      plane.dispose();
      floor.dispose();
      towerGeometry.dispose();
      archGeometry.dispose();
      columnGeometry.dispose();
      batches.forEach(({ material }) => material.dispose());
      textures.forEach((texture) => texture.dispose());
    },
  };
}
