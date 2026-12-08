import * as THREE from 'three';
import { BuggyConfig, BuggyState } from '../game/types';

export interface BuggyVisual {
  root: THREE.Group;
  chassisGroup: THREE.Group;
  frontLeftPivot: THREE.Group;
  frontRightPivot: THREE.Group;
  wheels: THREE.Group[];
  boostFlames: THREE.Mesh[];
  shieldMesh: THREE.Mesh;
  contactShadow: THREE.Mesh;
  bodyMaterial: THREE.MeshPhysicalMaterial;
  tailLightMaterial: THREE.MeshStandardMaterial;
  baseColor: THREE.Color;
  dispose: () => void;
}

function createExtrudedHull(chassis: BuggyConfig['chassis']): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape();
  if (chassis === 'dart') {
    // Sleek wedge sand-rail profile (XY side profile extruded along X width)
    shape.moveTo(-1.35, 0.08);
    shape.lineTo(1.25, 0.06);
    shape.lineTo(1.45, 0.24);
    shape.lineTo(0.45, 0.48);
    shape.lineTo(-0.45, 0.52);
    shape.lineTo(-1.35, 0.44);
    shape.closePath();
  } else if (chassis === 'bruiser') {
    // Muscular Baja truck-buggy silhouette
    shape.moveTo(-1.4, 0.12);
    shape.lineTo(1.38, 0.12);
    shape.lineTo(1.44, 0.46);
    shape.lineTo(0.65, 0.62);
    shape.lineTo(-0.45, 0.66);
    shape.lineTo(-1.42, 0.56);
    shape.closePath();
  } else {
    // Dune Striker balanced buggy silhouette
    shape.moveTo(-1.35, 0.1);
    shape.lineTo(1.32, 0.1);
    shape.lineTo(1.4, 0.34);
    shape.lineTo(0.55, 0.56);
    shape.lineTo(-0.4, 0.58);
    shape.lineTo(-1.38, 0.48);
    shape.closePath();
  }

  const width = chassis === 'bruiser' ? 1.42 : chassis === 'dart' ? 1.08 : 1.24;
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: width,
    bevelEnabled: true,
    bevelThickness: 0.06,
    bevelSize: 0.05,
    bevelSegments: 2,
    steps: 1,
  });
  // Rotate so profile X -> -Z (forward is -Z) and extrusion depth -> X centered
  geo.rotateY(Math.PI / 2);
  geo.translate(-width / 2, 0, 0);
  geo.computeVertexNormals();
  return geo;
}

// Each row describes the nose, fenders, waist, or tail in longitudinal order.
type BodySection = [z: number, width: number, floor: number, shoulder: number, crown: number];

function createLoft(sections: BodySection[]): THREE.BufferGeometry {
  const seams = sections.map(([z, width, floor, shoulder, crown]) => [
    [-width * 0.76, floor, z],
    [-width, floor + (shoulder - floor) * 0.44, z],
    [-width * 0.97, shoulder, z],
    [-width * 0.58, shoulder + (crown - shoulder) * 0.86, z],
    [0, crown, z],
    [width * 0.58, shoulder + (crown - shoulder) * 0.86, z],
    [width * 0.97, shoulder, z],
    [width, floor + (shoulder - floor) * 0.44, z],
    [width * 0.76, floor, z],
  ]);
  const sides = seams[0].length;
  const curves = seams[0].map((_, index) => new THREE.CatmullRomCurve3(
    seams.map((section) => new THREE.Vector3(...section[index])), false, 'centripetal',
  ));
  const vertices: number[] = [];
  const indices: number[] = [];
  const steps = (sections.length - 1) * 5;
  for (let row = 0; row <= steps; row++) {
    for (const curve of curves) {
      const point = curve.getPoint(row / steps);
      vertices.push(point.x, point.y, point.z);
    }
  }
  for (let row = 0; row < steps; row++) {
    for (let side = 0; side < sides; side++) {
      const a = row * sides + side;
      const b = row * sides + (side + 1) % sides;
      indices.push(a, a + sides, b, b, a + sides, b + sides);
    }
  }
  for (let side = 1; side < sides - 1; side++) {
    indices.push(0, side, side + 1);
    const end = steps * sides;
    indices.push(end, end + side + 1, end + side);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

function createWheelMesh(
  radius: number,
  width: number,
  tires: BuggyConfig['tires'],
  rimMat: THREE.Material,
  rubberMat: THREE.Material,
  slick: boolean,
  geometries: THREE.BufferGeometry[],
): THREE.Group {
  const wheel = new THREE.Group();

  const tireProfile = [
    [radius * 0.70, -width / 2], [radius * 0.91, -width / 2],
    [radius * 0.985, -width * 0.39], [radius, -width * 0.25],
    [radius, width * 0.25], [radius * 0.985, width * 0.39],
    [radius * 0.91, width / 2], [radius * 0.70, width / 2],
  ].map(([r, axial]) => new THREE.Vector2(r, axial));
  const tireGeo = new THREE.LatheGeometry(tireProfile, 30);
  tireGeo.rotateZ(Math.PI / 2);
  const tireMesh = new THREE.Mesh(tireGeo, rubberMat);
  tireMesh.castShadow = true;
  wheel.add(tireMesh);

  // Off-road knobby/paddle lugs around circumference
  const lugCount = slick ? 0 : tires === 'paddle' ? 14 : 18;
  const lugGeo = new THREE.BoxGeometry(width * 0.88, 0.032, tires === 'paddle' ? 0.08 : 0.055);
  if (lugCount > 0) {
    const lugs = new THREE.InstancedMesh(lugGeo, rubberMat, lugCount);
    const transform = new THREE.Object3D();
    for (let i = 0; i < lugCount; i++) {
      const angle = i * Math.PI * 2 / lugCount;
      transform.position.set(0, Math.cos(angle) * radius, Math.sin(angle) * radius);
      transform.rotation.x = angle;
      transform.updateMatrix();
      lugs.setMatrixAt(i, transform.matrix);
    }
    lugs.computeBoundingSphere();
    wheel.add(lugs);
  }

  // Metallic alloy rim & beadlock ring
  const rimGeo = new THREE.CylinderGeometry(radius * 0.70, radius * 0.70, width * 0.90, 28);
  rimGeo.rotateZ(Math.PI / 2);
  const rimMesh = new THREE.Mesh(rimGeo, rubberMat);
  wheel.add(rimMesh);

  const hubGeo = new THREE.CylinderGeometry(radius * 0.15, radius * 0.15, width + 0.03, 16);
  hubGeo.rotateZ(Math.PI / 2);
  const hubMesh = new THREE.Mesh(hubGeo, rimMat);
  wheel.add(hubMesh);

  const beadGeo = new THREE.TorusGeometry(radius * 0.66, radius * 0.038, 6, 28);
  beadGeo.rotateY(Math.PI / 2);
  const spokeGeo = new THREE.BoxGeometry(0.023, radius * 0.52, radius * 0.095);
  const spokes = new THREE.InstancedMesh(spokeGeo, rimMat, 14);
  const spokeTransform = new THREE.Object3D();
  let spokeIndex = 0;
  for (const side of [-1, 1]) {
    const bead = new THREE.Mesh(beadGeo, rimMat);
    bead.position.x = side * width * 0.51;
    wheel.add(bead);
    for (let i = 0; i < 7; i++) {
      const angle = i * Math.PI * 2 / 7;
      spokeTransform.position.set(side * width * 0.49, Math.cos(angle) * radius * 0.36, Math.sin(angle) * radius * 0.36);
      spokeTransform.rotation.x = angle;
      spokeTransform.updateMatrix();
      spokes.setMatrixAt(spokeIndex++, spokeTransform.matrix);
    }
  }
  spokes.computeBoundingSphere();
  wheel.add(spokes);
  geometries.push(tireGeo, lugGeo, rimGeo, hubGeo, beadGeo, spokeGeo);
  return wheel;
}

export function createBuggyMesh(
  config: BuggyConfig,
  contactShadowMap: THREE.Texture,
  harborFinish = false,
): BuggyVisual {
  const root = new THREE.Group();
  const chassisGroup = new THREE.Group();
  chassisGroup.position.y = 0.42;
  root.add(chassisGroup);

  const geometriesToDispose: THREE.BufferGeometry[] = [];
  const materialsToDispose: THREE.Material[] = [];

  const baseColor = new THREE.Color(config.colorHex);
  if (harborFinish) baseColor.offsetHSL(0, 0.12, -0.085);
  const bodyMaterial = new THREE.MeshPhysicalMaterial({
    color: baseColor.clone(),
    roughness: harborFinish ? 0.23 : 0.34,
    metalness: harborFinish ? 0.48 : 0.28,
    clearcoat: harborFinish ? 1 : 0.72,
    clearcoatRoughness: harborFinish ? 0.095 : 0.16,
    envMapIntensity: harborFinish ? 1.5 : 1,
  });
  const cageMat = new THREE.MeshStandardMaterial({
    color: '#1e2430',
    roughness: 0.28,
    metalness: 0.82,
  });
  const rubberMat = new THREE.MeshStandardMaterial({
    color: '#191b20',
    roughness: 0.88,
    metalness: 0.05,
  });
  const rimMat = new THREE.MeshStandardMaterial({
    color: '#cbd5e1',
    roughness: 0.22,
    metalness: 0.88,
  });
  const accentMat = new THREE.MeshStandardMaterial({
    color: config.accentHex,
    roughness: 0.35,
    metalness: 0.45,
  });
  const visorMat = new THREE.MeshStandardMaterial({
    color: '#283746',
    roughness: 0.14,
    metalness: 0.42,
  });
  const headlightMat = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    emissive: '#fff4cc',
    emissiveIntensity: 1.4,
    roughness: 0.2,
  });
  const tailLightMat = new THREE.MeshStandardMaterial({
    color: '#ef4444',
    emissive: '#ef4444',
    emissiveIntensity: 1.5,
    roughness: 0.3,
  });
  const flameMat = new THREE.MeshBasicMaterial({
    color: '#38bdf8',
    transparent: true,
    opacity: 0.88,
  });
  const shieldMat = new THREE.MeshPhysicalMaterial({
    color: '#38bdf8',
    emissive: '#0284c7',
    emissiveIntensity: 0.45,
    transparent: true,
    opacity: 0.26,
    roughness: 0.1,
    metalness: 0.1,
    depthWrite: false,
  });

  materialsToDispose.push(
    bodyMaterial,
    cageMat,
    rubberMat,
    rimMat,
    accentMat,
    visorMat,
    headlightMat,
    tailLightMat,
    flameMat,
    shieldMat,
  );

  const isTruck = config.chassis === 'bruiser';
  const isAudi = config.chassis === 'rs5';
  const isBmw = config.chassis === 'm4';
  const echelon = config.chassis === 'echelon';
  const hypercar = config.chassis === 'vortex' || echelon;
  const street = isAudi || isBmw || hypercar;
  const isCoupe = config.chassis === 'dart' || street;
  const hullGeo = echelon ? createLoft([
    [-2.08, 0.82, -0.19, -0.09, 0.04],
    [-1.81, 0.95, -0.24, 0.15, 0.18],
    [-1.28, 1.01, -0.25, 0.34, 0.23],
    [-0.68, 0.95, -0.25, 0.20, 0.24],
    [0.12, 0.94, -0.23, 0.26, 0.30],
    [0.83, 1.06, -0.26, 0.42, 0.36],
    [1.50, 1.04, -0.24, 0.41, 0.39],
    [2.04, 0.88, -0.17, 0.26, 0.32],
  ]) : hypercar ? createLoft([
    [-2.10, 0.69, -0.23, -0.10, -0.05],
    [-1.82, 0.90, -0.25, 0.18, 0.12],
    [-1.32, 1.04, -0.23, 0.44, 0.20],
    [-0.91, 1.00, -0.23, 0.32, 0.21],
    [-0.55, 0.92, -0.24, 0.19, 0.22],
    [0.21, 0.87, -0.24, 0.18, 0.28],
    [0.98, 1.03, -0.23, 0.36, 0.32],
    [1.67, 0.99, -0.20, 0.30, 0.30],
    [2.03, 0.83, -0.12, 0.19, 0.22],
  ]) : createExtrudedHull(street ? 'dart' : config.chassis);
  chassisGroup.scale.z = hypercar ? 1 : street ? 1.29 : 1.10;
  geometriesToDispose.push(hullGeo);
  const hull = new THREE.Mesh(hullGeo, bodyMaterial);
  hull.scale.set(isTruck ? 1.29 : isCoupe ? 1.61 : 1.42, 1, 1.17);
  hull.position.y = street ? 0.07 : 0.10;
  if (street) hull.scale.set(isAudi ? 1.92 : 1.86, 1.12, 1.16);
  if (hypercar) {
    hull.scale.setScalar(1);
    hull.position.y = 0;
  }
  hull.castShadow = true;
  hull.receiveShadow = true;
  chassisGroup.add(hull);

  const addPanel = (
    width: number, height: number, depth: number,
    x: number, y: number, z: number,
    material: THREE.Material, pitch = 0,
  ) => {
    const geometry = new THREE.BoxGeometry(width, height, depth);
    geometriesToDispose.push(geometry);
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(x, y, z);
    mesh.rotation.x = pitch;
    mesh.castShadow = material === bodyMaterial;
    chassisGroup.add(mesh);
  };

  const roofHeight = isTruck ? 1.29 : street ? 0.94 : isCoupe ? 0.92 : 1.06;
  if (hypercar) {
    const glass = createLoft([
      [-0.91, 0.57, 0.14, 0.18, 0.22],
      [-0.54, 0.61, 0.17, 0.36, 0.51],
      [-0.18, 0.60, 0.17, 0.49, 0.61],
      [0.32, 0.55, 0.19, 0.49, 0.59],
      [0.79, 0.44, 0.24, 0.35, 0.43],
      [1.12, 0.29, 0.27, 0.31, 0.31],
    ]);
    geometriesToDispose.push(glass);
    chassisGroup.add(new THREE.Mesh(glass, visorMat));

    addPanel(1.64, 0.07, 0.38, 0, -0.25, -1.92, cageMat);
    addPanel(1.56, 0.13, 0.16, 0, -0.16, -2.00, cageMat);
    addPanel(1.52, 0.18, 0.31, 0, -0.15, 1.93, cageMat);
    addPanel(echelon ? 1.68 : 1.95, 0.055, 0.32, 0, echelon ? 0.44 : 0.76, 1.68, cageMat, 0.09);
    for (const side of [-1, 1]) {
      if (!echelon) {
        addPanel(0.09, 0.46, 0.11, side * 0.64, 0.51, 1.66, cageMat, -0.09);
        addPanel(0.065, 0.16, 0.32, side * 0.97, 0.76, 1.68, bodyMaterial);
      } else {
        addPanel(0.30, 0.055, 0.095, side * 0.56, 0.28, 1.99, tailLightMat);
        addPanel(0.24, 0.075, 0.28, side * 0.35, -0.08, 1.96, rimMat);
      }
      addPanel(0.13, 0.042, 1.55, side * 0.89, -0.22, 0.06, cageMat);
      addPanel(0.065, 0.045, 0.52, side * 0.64, 0.28, -1.65, headlightMat, -0.37);
      addPanel(0.48, 0.045, 0.075, side * 0.61, 0.22, 1.95, tailLightMat);
      addPanel(0.20, 0.08, 0.16, side * 0.75, 0.33, -0.43, bodyMaterial);
      const intake = new THREE.Shape();
      intake.moveTo(0, 0.07);
      intake.quadraticCurveTo(0.20, 0.20, 0.78, 0.30);
      intake.lineTo(0.71, 0.08);
      intake.quadraticCurveTo(0.44, -0.02, 0.10, -0.035);
      intake.closePath();
      const geometry = new THREE.ShapeGeometry(intake, 12);
      geometry.rotateY(side * Math.PI / 2);
      geometry.translate(side * 0.90, -0.13, side < 0 ? 0.12 : 0.90);
      const vent = new THREE.Mesh(geometry, cageMat);
      geometriesToDispose.push(geometry);
      chassisGroup.add(vent);
    }
  } else {
    const cabinLength = isTruck ? 1.36 : isAudi ? 1.48 : isBmw ? 1.35 : isCoupe ? 1.26 : 1.35;
    const cabinFloor = isTruck ? 0.76 : 0.63;
    const cabinWidth = isTruck ? 1.57 : 1.40;
    const cabinShape = new THREE.Shape();
    cabinShape.moveTo(-cabinLength * 0.60, cabinFloor);
    cabinShape.lineTo(-cabinLength * 0.28, roofHeight);
    cabinShape.lineTo(cabinLength * 0.29, roofHeight);
    cabinShape.lineTo(cabinLength * 0.58, cabinFloor);
    cabinShape.closePath();
    const cabinGeo = new THREE.ExtrudeGeometry(cabinShape, {
      depth: cabinWidth, bevelEnabled: true, bevelSize: 0.025, bevelThickness: 0.025, bevelSegments: 1,
    });
    cabinGeo.rotateY(-Math.PI / 2);
    cabinGeo.translate(cabinWidth / 2, 0, 0.14);
    geometriesToDispose.push(cabinGeo);
    chassisGroup.add(new THREE.Mesh(cabinGeo, visorMat));
    addPanel(cabinWidth + 0.06, 0.055, cabinLength * 0.68, 0, roofHeight, 0.14, bodyMaterial);
    addPanel(1.68, 0.14, 0.22, 0, 0.30, -1.51, cageMat);
    addPanel(1.71, 0.15, 0.22, 0, 0.31, 1.57, cageMat);
    if (isBmw) {
      for (const side of [-1, 1]) {
        addPanel(0.29, 0.29, 0.08, side * 0.162, 0.42, -1.62, rimMat);
        addPanel(0.24, 0.25, 0.09, side * 0.162, 0.42, -1.64, cageMat);
      }
    } else {
      addPanel(isAudi ? 0.96 : 0.82, isAudi ? 0.25 : 0.15, 0.06, 0, 0.46, -1.64, cageMat);
    }
    addPanel(0.52, 0.11, 0.07, 0, 0.48, 1.68, cageMat);
    for (const side of [-1, 1]) {
      addPanel(0.43, street ? 0.057 : 0.09, 0.08, side * 0.65, 0.54, -1.57, headlightMat);
      if (street) {
        addPanel(0.105, 0.055, 0.16, side * 0.88, 0.54, -1.51, headlightMat);
        addPanel(0.035, 0.028, 0.14, side * 0.95, 0.47, 0.26, cageMat);
        addPanel(0.044, 0.05, 1.48, side * 0.98, 0.27, 0.02, cageMat);
        addPanel(0.19, 0.13, 0.05, side * 0.67, 0.38, -1.62, cageMat);
      }
      addPanel(0.53, 0.075, 0.10, side * 0.56, 0.57, 1.65, tailLightMat);
      addPanel(0.09, 0.10, 1.32, side * 0.9, 0.28, 0.02, accentMat);
      addPanel(0.18, 0.10, 0.22, side * 0.8, cabinFloor + 0.12, -0.35, bodyMaterial);
      addPanel(0.045, roofHeight - cabinFloor, 0.045, side * (cabinWidth / 2 + 0.022),
        (roofHeight + cabinFloor) / 2, 0.17, cageMat);
    }

  }

  if (harborFinish) {
    const plateMat = new THREE.MeshStandardMaterial({ color: '#d4e5ed', roughness: 0.38, metalness: 0.55 });
    materialsToDispose.push(plateMat);
    const rear = hypercar ? 2.055 : 1.72;
    const deckY = hypercar ? 0.08 : 0.34;
    addPanel(0.38, 0.10, 0.022, 0, deckY, rear, cageMat);
    addPanel(0.29, 0.065, 0.022, 0, deckY + 0.008, rear + 0.018, plateMat);
    for (const side of [-1, 1]) {
      const lampZ = hypercar ? 1.96 : 1.72;
      const tailY = hypercar ? 0.205 : 0.547;
      for (let segment = 0; segment < 3; segment++) {
        addPanel(0.065, 0.027, 0.024, side * (0.41 + segment * 0.12), tailY + segment * 0.013, lampZ, tailLightMat);
      }
      addPanel(0.052, 0.027, hypercar ? 1.3 : 0.95, side * (hypercar ? 0.9 : 0.86),
        hypercar ? -0.18 : 0.31, 0.14, rimMat);
      addPanel(0.19, 0.028, 0.15, side * 0.68, roofHeight * (hypercar ? 0.29 : 0.72),
        -0.38, rimMat);
    }
  }

  // 6. Twin Rear Exhaust Pipes + Boost Flame Cones
  const pipeGeo = new THREE.CylinderGeometry(0.055, 0.065, 0.48, 8);
  pipeGeo.rotateX(Math.PI / 2 - 0.25);
  geometriesToDispose.push(pipeGeo);

  const flameGeo = new THREE.ConeGeometry(0.11, 0.72, 8);
  flameGeo.rotateX(Math.PI / 2);
  flameGeo.translate(0, 0, 0.36);
  geometriesToDispose.push(flameGeo);

  const boostFlames: THREE.Mesh[] = [];
  for (const side of [-0.28, 0.28]) {
    const pipe = new THREE.Mesh(pipeGeo, rimMat);
    pipe.position.set(side, hypercar ? 0.03 : 0.28, hypercar ? 1.98 : 1.4);
    chassisGroup.add(pipe);

    const flame = new THREE.Mesh(flameGeo, flameMat);
    flame.position.set(side, hypercar ? 0.06 : 0.31, hypercar ? 2.15 : 1.56);
    flame.visible = false;
    chassisGroup.add(flame);
    boostFlames.push(flame);
  }

  // 7. Customizable Roof / Rear Rig
  if (hypercar) {
    if (config.rig === 'lightbar') addPanel(0.9, 0.026, 0.065, 0, -0.07, -2.08, headlightMat);
    if (config.rig === 'wing') addPanel(1.76, 0.04, 0.13, 0, 0.78, 1.82, accentMat);
    if (config.rig === 'spare') addPanel(0.75, 0.04, 0.36, 0, 0.33, 1.31, cageMat);
  } else if (config.rig === 'lightbar' && street) {
    addPanel(0.73, 0.035, 0.065, 0, 0.40, -1.69, headlightMat);
  } else if (config.rig === 'lightbar') {
    const barGeo = new THREE.BoxGeometry(0.88, 0.1, 0.14);
    const lensGeo = new THREE.BoxGeometry(0.8, 0.06, 0.04);
    geometriesToDispose.push(barGeo, lensGeo);
    const bar = new THREE.Mesh(barGeo, cageMat);
    bar.position.set(0, roofHeight + 0.08, -0.12);
    const lens = new THREE.Mesh(lensGeo, headlightMat);
    lens.position.set(0, roofHeight + 0.08, -0.20);
    chassisGroup.add(bar, lens);
  } else if (config.rig === 'wing') {
    const wingGeo = new THREE.BoxGeometry(1.48, 0.07, 0.36);
    const strutGeo = new THREE.BoxGeometry(0.07, 0.42, 0.22);
    geometriesToDispose.push(wingGeo, strutGeo);
    const wing = new THREE.Mesh(wingGeo, bodyMaterial);
    wing.position.set(0, 0.99, 1.43);
    wing.rotation.x = 0.14;
    wing.castShadow = true;
    chassisGroup.add(wing);
    for (const side of [-0.42, 0.42]) {
      const strut = new THREE.Mesh(strutGeo, cageMat);
      strut.position.set(side, 0.79, 1.43);
      chassisGroup.add(strut);
    }
  } else if (street) {
    addPanel(1.20, 0.075, 0.18, 0, 0.60, 1.44, bodyMaterial);
  } else {
    // Baja Spare Tire Rack
    const spareWheel = createWheelMesh(0.36, 0.24, config.tires, rimMat, rubberMat, false, geometriesToDispose);
    spareWheel.rotation.z = Math.PI / 2;
    spareWheel.rotation.x = -0.55;
    spareWheel.position.set(0, 0.78, 1.18);
    chassisGroup.add(spareWheel);
  }

  // 8. Articulated Suspension Arms + 4 Wheels
  const wheelRadius = isTruck ? 0.44 : config.tires === 'mudder' ? 0.40 : 0.37;
  const wheelWidth = isTruck ? 0.36 : 0.27;
  const trackHalfSpan = hypercar ? 0.86 : isTruck ? 0.95 : street ? 0.90 : 0.87;
  const axle = hypercar ? 1.30 : street ? 1.32 : 1.12;

  const frontLeftPivot = new THREE.Group();
  frontLeftPivot.position.set(-trackHalfSpan, wheelRadius, -axle);
  const frontRightPivot = new THREE.Group();
  frontRightPivot.position.set(trackHalfSpan, wheelRadius, -axle);

  const flWheel = createWheelMesh(wheelRadius, wheelWidth * 0.9, config.tires, rimMat, rubberMat, street, geometriesToDispose);
  const frWheel = createWheelMesh(wheelRadius, wheelWidth * 0.9, config.tires, rimMat, rubberMat, street, geometriesToDispose);
  frontLeftPivot.add(flWheel);
  frontRightPivot.add(frWheel);

  const rlWheel = createWheelMesh(wheelRadius, wheelWidth, config.tires, rimMat, rubberMat, street, geometriesToDispose);
  rlWheel.position.set(-trackHalfSpan, wheelRadius, axle);
  const rrWheel = createWheelMesh(wheelRadius, wheelWidth, config.tires, rimMat, rubberMat, street, geometriesToDispose);
  rrWheel.position.set(trackHalfSpan, wheelRadius, axle);

  root.add(frontLeftPivot, frontRightPivot, rlWheel, rrWheel);

  // 9. Shield Dome (for Shield power-up)
  const shieldGeo = new THREE.SphereGeometry(1.95, 18, 14);
  geometriesToDispose.push(shieldGeo);
  const shieldMesh = new THREE.Mesh(shieldGeo, shieldMat);
  shieldMesh.position.y = 0.72;
  shieldMesh.visible = false;
  root.add(shieldMesh);

  // 10. Grounded Radial Contact Shadow Disc
  const shadowGeo = new THREE.PlaneGeometry(3.2, 4.1);
  shadowGeo.rotateX(-Math.PI / 2);
  geometriesToDispose.push(shadowGeo);
  const shadowMat = new THREE.MeshBasicMaterial({
    map: contactShadowMap,
    transparent: true,
    opacity: 0.48,
    depthWrite: false,
  });
  materialsToDispose.push(shadowMat);
  const contactShadow = new THREE.Mesh(shadowGeo, shadowMat);
  contactShadow.position.y = 0.025;
  root.add(contactShadow);

  return {
    root,
    chassisGroup,
    frontLeftPivot,
    frontRightPivot,
    wheels: [flWheel, frWheel, rlWheel, rrWheel],
    boostFlames,
    shieldMesh,
    contactShadow,
    bodyMaterial,
    tailLightMaterial: tailLightMat,
    baseColor,
    dispose: () => {
      root.traverse((object) => {
        if (object instanceof THREE.InstancedMesh) object.dispose();
      });
      geometriesToDispose.forEach((g) => g.dispose());
      materialsToDispose.forEach((m) => m.dispose());
    },
  };
}

export function syncBuggyVisual(
  visual: BuggyVisual,
  state: BuggyState,
  groundY: number,
  bank: number,
  elapsed: number,
): void {
  visual.root.position.set(state.x, state.y, state.z);
  const roadRoll = state.grounded ? bank : 0;
  visual.root.rotation.set(0, state.yaw, roadRoll, 'YXZ');

  // Suspension squash & pitch/roll on chassis group
  visual.chassisGroup.position.y = 0.42 - state.suspensionCompression * 0.13;
  visual.chassisGroup.rotation.set(state.pitch, 0, state.roll - roadRoll);

  // Steering & wheel spin
  visual.frontLeftPivot.rotation.y = state.steerAngle;
  visual.frontRightPivot.rotation.y = state.steerAngle;
  for (const w of visual.wheels) {
    w.rotation.x = -state.wheelSpin;
  }

  // Hit flash emissive pulse
  if (state.hitFlashTimer > 0) {
    visual.bodyMaterial.emissive.set('#ff965e');
    visual.bodyMaterial.emissiveIntensity = state.hitFlashTimer * 0.55;
  } else if (state.nitroTimer > 0) {
    visual.bodyMaterial.emissive.set('#f97316');
    visual.bodyMaterial.emissiveIntensity = 0.25;
  } else {
    visual.bodyMaterial.emissive.set('#000000');
    visual.bodyMaterial.emissiveIntensity = 0;
  }

  visual.tailLightMaterial.emissiveIntensity = state.isBraking ? 3.4 : 0.8;

  // Boost flames
  const showFlame = state.isBoosting && state.speed > 5;
  const flicker = 0.85 + Math.sin(elapsed * 42) * 0.25;
  for (const flame of visual.boostFlames) {
    flame.visible = showFlame;
    if (showFlame) {
      flame.scale.set(1, 1, (state.nitroTimer > 0 ? 1.55 : 1.0) * flicker);
    }
  }

  // Shield dome
  visual.shieldMesh.visible = state.shieldTimer > 0;
  if (state.shieldTimer > 0) {
    visual.shieldMesh.rotation.y = elapsed * 1.4;
  }

  // Contact shadow stays glued to ground beneath airborne buggy
  const heightAboveGround = Math.max(0, state.y - groundY);
  visual.contactShadow.position.y = groundY - state.y + 0.03;
  const shadowScale = Math.max(0.55, 1 - heightAboveGround * 0.08);
  visual.contactShadow.scale.set(shadowScale, 1, shadowScale);
}
