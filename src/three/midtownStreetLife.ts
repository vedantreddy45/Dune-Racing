import * as THREE from 'three';
import { AVENUE_SPACING, CITY_GRID_YAW, STREET_SPACING, cityToWorld } from '../game/manhattan';
import { worldToTrackCoord } from '../game/tracks';

type Lane = { u: number; v: number; length: number; alongU: boolean; s: number };

export function buildMidtownStreetLife(districts: ReadonlySet<string>, length: number, halfWidth: number) {
  const group = new THREE.Group();
  const box = new THREE.BoxGeometry(1, 1, 1);
  const tire = new THREE.CylinderGeometry(0.5, 0.5, 1, 12).rotateZ(Math.PI / 2);
  const head = new THREE.SphereGeometry(0.5, 10, 7);
  const geometries = [box, tire, head];
  const materials = new Map<string, THREE.Material>();
  const material = (color: string, light = false) => {
    const key = `${color}:${light}`;
    const existing = materials.get(key);
    if (existing) return existing;
    const next = light ? new THREE.MeshBasicMaterial({ color }) : new THREE.MeshStandardMaterial({
      color, roughness: 0.54, metalness: 0.15,
    });
    materials.set(key, next);
    return next;
  };
  const part = (parent: THREE.Group, geometry: THREE.BufferGeometry, color: string, x: number, y: number, z: number,
    width: number, height: number, depth: number, emissive = false) => {
    const mesh = new THREE.Mesh(geometry, material(color, emissive));
    mesh.position.set(x, y, z);
    mesh.scale.set(width, height, depth);
    parent.add(mesh);
    return mesh;
  };

  const lanes: Lane[] = [];
  const footpaths: Lane[] = [];
  const routeClearance = (u: number, v: number) => {
    const point = cityToWorld(u, v);
    const course = worldToTrackCoord('manhattan', point.x, point.z, length);
    return { distance: Math.hypot(point.x - course.sample.x, point.z - course.sample.z), s: course.s };
  };
  for (const cell of districts) {
    const [column, row] = cell.split(',').map(Number);
    const u = column * AVENUE_SPACING;
    const v = row * STREET_SPACING;
    for (const alongU of [true, false]) {
      const span = alongU ? AVENUE_SPACING : STREET_SPACING;
      const offset = span * 0.2;
      const startU = u + (alongU ? offset : 5.4);
      const startV = v + (alongU ? 5.4 : offset);
      const run = span - offset * 2;
      const center = routeClearance(startU + (alongU ? run / 2 : 0), startV + (alongU ? 0 : run / 2));
      if (center.distance > 135 || center.s < -15 || center.s > length + 30) continue;
      let safe = true;
      for (let i = 0; i <= 10; i++) {
        const step = i * run / 10;
        const test = routeClearance(startU + (alongU ? step : 0), startV + (alongU ? 0 : step));
        if (test.distance < halfWidth + 16) safe = false;
      }
      if (safe) lanes.push({ u: startU, v: startV, length: run, alongU, s: center.s });
    }
    for (const side of [16.8, STREET_SPACING - 16.8]) {
      const center = routeClearance(u + AVENUE_SPACING / 2, v + side);
      if (center.distance >= halfWidth + 3.5 && center.distance < 62 && center.s > -20 && center.s < length + 45) {
        footpaths.push({ u: u + 34, v: v + side, length: AVENUE_SPACING - 68, alongU: true, s: center.s });
      }
    }
  }

  const traffic = lanes.map((lane, index) => {
    const root = new THREE.Group();
    const type = index % 7;
    const ambulance = type === 1;
    const schoolBus = type === 3;
    const truck = ambulance || schoolBus;
    const body = schoolBus ? '#e7a623' : ambulance ? '#e6e8e6' : ['#68859a', '#899296', '#6d3851', '#769580'][index % 4];
    const width = truck ? 2.42 : 1.86;
    const depth = schoolBus ? 8.5 : ambulance ? 5.65 : 4.18;
    const roof = schoolBus ? 2.92 : ambulance ? 2.65 : 1.44;
    part(root, box, body, 0, 0.66, 0, width, 0.74, depth);
    part(root, box, body, 0, (roof + 1) / 2, truck ? 0.32 : 0.28,
      width * 0.95, roof - 1, depth * (truck ? 0.86 : 0.58));
    part(root, box, '#1a2633', 0, roof - 0.46, truck ? -depth * 0.36 : -0.94,
      width * 0.80, truck ? 0.63 : 0.27, 0.065);
    const alerts: THREE.Mesh[] = [];
    for (const side of [-1, 1]) {
      for (const axle of [-1, 1]) {
        part(root, tire, '#1b1a1d', side * width * 0.47, 0.38, axle * depth * 0.32, 0.32, 0.72, 0.72);
        part(root, tire, '#858791', side * width * 0.51, 0.38, axle * depth * 0.32, 0.16, 0.39, 0.39);
      }
      part(root, box, '#fff0c7', side * width * 0.34, 0.74, -depth / 2, 0.29, 0.15, 0.085, true);
      part(root, box, '#fe4326', side * width * 0.36, 0.68, depth / 2, 0.21, 0.16, 0.075, true);
      const windowCount = schoolBus ? 7 : ambulance ? 2 : 2;
      for (let i = 0; i < windowCount; i++) {
        part(root, box, '#223445', side * width * 0.48, roof - (truck ? 0.5 : 0.21),
          i * (schoolBus ? 0.92 : 0.81) - (schoolBus ? 2.8 : 0.65),
          0.04, truck ? 0.59 : 0.29, schoolBus ? 0.68 : 0.66);
      }
      if (truck) part(root, box, schoolBus ? '#202027' : '#cb302f', side * width * 0.502,
        schoolBus ? 1.44 : 1.12, 0, 0.035, 0.25, depth * 0.87);
      if (ambulance) {
        alerts.push(part(root, box, side < 0 ? '#ff3d3d' : '#669bff', side * 0.59, roof + 0.07,
          -0.61, 0.56, 0.14, 0.25, true));
      }
    }
    if (ambulance) {
      part(root, box, '#b82c31', 0, 1.64, depth * 0.43 + 0.02, 0.70, 0.18, 0.08);
      part(root, box, '#b82c31', 0, 1.64, depth * 0.43 + 0.02, 0.18, 0.70, 0.08);
    }
    group.add(root);
    return { lane, root, alerts, speed: index % 3 + (schoolBus ? 6 : 8) };
  });

  const people = footpaths.flatMap((lane, index) => [0, 1].map((direction) => {
    const root = new THREE.Group();
    const coat = ['#374e70', '#9e5843', '#6d6877', '#a3a6a4', '#38534a'][(index + direction * 3) % 5];
    const skin = ['#a86b51', '#d09a78', '#73472f', '#d5ae91'][(index + direction) % 4];
    part(root, head, skin, 0, 1.60, 0, 0.23, 0.27, 0.24);
    part(root, head, '#2a2224', 0, 1.70, 0.02, 0.245, 0.12, 0.24);
    part(root, box, coat, 0, 1.19, 0, 0.36, 0.53, 0.22);
    const limbs = [-1, 1].map((side) => {
      const leg = part(root, box, '#293041', side * 0.093, 0.48, 0, 0.13, 0.73, 0.15);
      const arm = part(root, box, coat, side * 0.225, 1.12, 0, 0.10, 0.49, 0.12);
      return { leg, arm };
    });
    group.add(root);
    return { root, lane, direction, limbs, pace: 1.05 + (index % 5) * 0.12 };
  }));

  const setTransform = (root: THREE.Group, lane: Lane, offset: number, forward: boolean, lift: number) => {
    const point = cityToWorld(lane.u + (lane.alongU ? offset : 0), lane.v + (lane.alongU ? 0 : offset));
    root.position.set(point.x, lift, point.z);
    root.rotation.y = CITY_GRID_YAW + (lane.alongU ? -Math.PI / 2 : 0) + (forward ? 0 : Math.PI);
  };

  return {
    group,
    update(elapsed: number, racers: readonly number[]) {
      traffic.forEach(({ root, lane, speed, alerts }, index) => {
        const trip = (elapsed * speed + index * 14.55) % (lane.length * 2);
        const forward = trip < lane.length;
        const offset = forward ? trip : lane.length * 2 - trip;
        root.visible = offset > 3 && offset < lane.length - 3 && racers.some((s) => Math.abs(s - lane.s) < 235);
        if (!root.visible) return;
        setTransform(root, lane, offset, forward, -0.24);
        alerts.forEach((alert, i) => { alert.visible = Math.floor(elapsed * 5) % 2 === i; });
      });
      people.forEach(({ root, lane, direction, limbs, pace }, index) => {
        root.visible = racers.some((s) => Math.abs(s - lane.s) < 130);
        if (!root.visible) return;
        const trip = (elapsed * pace + (index % 2) * lane.length + 7 * index) % (lane.length * 2);
        const forward = trip < lane.length;
        const offset = forward ? trip : lane.length * 2 - trip;
        setTransform(root, lane, offset, forward, 0.16 + Math.abs(Math.sin(elapsed * 8 + direction)) * 0.026);
        limbs.forEach(({ leg, arm }, i) => {
          const swing = Math.sin(elapsed * pace * 6 + index + i * Math.PI) * 0.36;
          leg.rotation.x = swing;
          arm.rotation.x = -swing;
        });
      });
    },
    dispose() {
      geometries.forEach((geometry) => geometry.dispose());
      materials.forEach((mat) => mat.dispose());
    },
  };
}
