import * as THREE from 'three';
import { buildManhattanScenery } from './manhattanScenery';
import {
  groundHeightAt,
  sampleTrackAt,
  TRACKS,
  trackToWorld,
  trackSurfaceAt,
} from '../game/tracks';
import { RaceSimulation, TrackId } from '../game/types';
import { createTrackTextures, TrackTextures } from './textures';

export interface TrackSceneHandle {
  group: THREE.Group;
  pickupMeshes: THREE.Group[];
  contactShadowMap: THREE.Texture;
  syncDynamicEntities: (sim: RaceSimulation, elapsed: number) => void;
  dispose: () => void;
}

function buildRoadAndTerrainGeometry(
  trackId: TrackId,
  halfWidth: number,
  lengthMeters: number,
  ramps: RaceSimulation['ramps'],
): { roadGeo: THREE.BufferGeometry; terrainGeo: THREE.BufferGeometry } {
  const sStart = -50;
  // Extend road & terrain 180m past finish line so cars always remain on solid track
  const sEnd = lengthMeters + 180;
  const step = trackId === 'harbor' || trackId === 'manhattan' ? 1.5 : 3;
  const rows = Math.floor((sEnd - sStart) / step) + 1;

  const roadVerts: number[] = [];
  const roadUvs: number[] = [];
  const roadIndices: number[] = [];

  for (let i = 0; i < rows; i++) {
    const s = sStart + i * step;
    const sample = sampleTrackAt(trackId, s, lengthMeters);
    const offsets = [-halfWidth - 1.5, -halfWidth, halfWidth, halfWidth + 1.5];
    const uVals = [0, 0.08, 0.92, 1];
    const yDrops = [-0.25, 0.01, 0.01, -0.25];

    for (let j = 0; j < 4; j++) {
      const off = offsets[j];
      const wx = sample.x + sample.nx * off;
      const wz = sample.z + sample.nz * off;
      const wy = sample.y + off * Math.sin(sample.bank) + yDrops[j];
      roadVerts.push(wx, wy, wz);
      roadUvs.push(uVals[j], s / 18);
    }

    if (i < rows - 1) {
      const base = i * 4;
      const next = (i + 1) * 4;
      for (let j = 0; j < 3; j++) {
        roadIndices.push(base + j, base + j + 1, next + j);
        roadIndices.push(base + j + 1, next + j + 1, next + j);
      }
    }
  }

  const roadGeo = new THREE.BufferGeometry();
  roadGeo.setAttribute('position', new THREE.Float32BufferAttribute(roadVerts, 3));
  roadGeo.setAttribute('uv', new THREE.Float32BufferAttribute(roadUvs, 2));
  roadGeo.setIndex(roadIndices);
  roadGeo.computeVertexNormals();

  const latOffsets = [
    -135, -90, -56, -34, -20, -halfWidth - 0.4,
    halfWidth + 0.4, 20, 34, 56, 90, 135,
  ];
  const cols = latOffsets.length;
  const terrainStep = 10;
  const tRows = Math.floor((sEnd - sStart) / terrainStep) + 1;
  const tVerts: number[] = [];
  const tUvs: number[] = [];
  const tIndices: number[] = [];

  for (let i = 0; i < tRows; i++) {
    const s = sStart + i * terrainStep;
    const sample = sampleTrackAt(trackId, s, lengthMeters);
    for (let j = 0; j < cols; j++) {
      const off = latOffsets[j];
      // Beyond the near shoulder, widen terrain along the global X axis to keep tight corners from folding the hillside mesh.
      const t = Math.min(1, Math.max(0, (Math.abs(off) - halfWidth - 2) / 24));
      const fade = t * t * (3 - 2 * t);
      const wx = sample.x + (sample.nx * (1 - fade) + fade) * off;
      const wz = sample.z + sample.nz * off * (1 - fade);
      const { groundY } = trackSurfaceAt(trackId, sample, off, ramps);
      const isInner = Math.abs(off) <= halfWidth + 1;
      tVerts.push(wx, isInner ? groundY - 0.18 : groundY, wz);
      tUvs.push((off + 135) / 270, s / 45);
    }
    if (i < tRows - 1) {
      const base = i * cols;
      const next = (i + 1) * cols;
      for (let j = 0; j < cols - 1; j++) {
        if (j === 5) continue;
        tIndices.push(base + j, base + j + 1, next + j);
        tIndices.push(base + j + 1, next + j + 1, next + j);
      }
    }
  }

  const terrainGeo = new THREE.BufferGeometry();
  terrainGeo.setAttribute('position', new THREE.Float32BufferAttribute(tVerts, 3));
  terrainGeo.setAttribute('uv', new THREE.Float32BufferAttribute(tUvs, 2));
  terrainGeo.setIndex(tIndices);
  terrainGeo.computeVertexNormals();

  return { roadGeo, terrainGeo };
}

function createArchGate(
  trackId: TrackId,
  s: number,
  halfWidth: number,
  lengthMeters: number,
  bannerTex: THREE.Texture,
  geometries: THREE.BufferGeometry[],
  materials: THREE.Material[],
): THREE.Group {
  const sample = sampleTrackAt(trackId, s, lengthMeters);
  const arch = new THREE.Group();
  arch.position.set(sample.x, sample.y, sample.z);
  arch.rotation.y = sample.yaw;

  const span = halfWidth * 2 + 1.8;
  const pillarGeo = new THREE.CylinderGeometry(0.45, 0.55, 8.2, 8);
  const crossGeo = new THREE.BoxGeometry(span + 1.2, 0.55, 0.8);
  const bannerGeo = new THREE.PlaneGeometry(span - 0.8, 2.5);
  geometries.push(pillarGeo, crossGeo, bannerGeo);

  const trussMat = new THREE.MeshStandardMaterial({
    color: '#1e293b',
    roughness: 0.4,
    metalness: 0.7,
  });
  const bannerMat = new THREE.MeshStandardMaterial({
    map: bannerTex,
    roughness: 0.45,
    side: THREE.FrontSide,
  });
  materials.push(trussMat, bannerMat);

  for (const side of [-1, 1]) {
    const pillar = new THREE.Mesh(pillarGeo, trussMat);
    pillar.position.set(side * (span * 0.5), 4.0, 0);
    pillar.castShadow = true;
    arch.add(pillar);
  }

  const topBeam = new THREE.Mesh(crossGeo, trussMat);
  topBeam.position.set(0, 8.1, 0);
  arch.add(topBeam);

  const bannerFront = new THREE.Mesh(bannerGeo, bannerMat);
  bannerFront.position.set(0, 6.5, 0.08);
  const bannerBack = new THREE.Mesh(bannerGeo, bannerMat);
  bannerBack.position.set(0, 6.5, -0.08);
  bannerBack.rotation.y = Math.PI;
  arch.add(bannerFront, bannerBack);

  return arch;
}

export function buildTrackSceneContent(
  sim: RaceSimulation,
  maxAnisotropy: number,
): TrackSceneHandle {
  const track = TRACKS[sim.trackId];
  const group = new THREE.Group();
  const textures: TrackTextures = createTrackTextures(track, sim.distanceKm, maxAnisotropy);
  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];

  // 1. Road & Terrain Skirt
  const { roadGeo, terrainGeo } = buildRoadAndTerrainGeometry(
    sim.trackId,
    track.halfWidth,
    sim.lengthMeters,
    sim.ramps,
  );
  geometries.push(roadGeo, terrainGeo);

  const wet = track.biome === 'urban';
  const cinematic = sim.trackId === 'manhattan';
  const roadMat = new THREE.MeshPhysicalMaterial({
    color: cinematic ? '#777e91' : '#ffffff',
    map: textures.roadMap,
    bumpMap: textures.roadBump,
    bumpScale: wet ? 0.09 : 0.22,
    roughness: cinematic ? 0.53 : wet ? 0.39 : 0.88,
    metalness: cinematic ? 0.03 : wet ? 0.12 : 0.04,
    clearcoat: cinematic ? 0.32 : wet ? 0.65 : 0,
    clearcoatRoughness: 0.28,
  });
  const terrainMat = new THREE.MeshStandardMaterial({
    map: textures.terrainMap,
    roughness: 0.94,
    metalness: 0.02,
  });
  materials.push(roadMat, terrainMat);

  const roadMesh = new THREE.Mesh(roadGeo, roadMat);
  roadMesh.receiveShadow = true;
  const terrainMesh = new THREE.Mesh(terrainGeo, terrainMat);
  terrainMesh.receiveShadow = true;
  const midtown = sim.trackId === 'manhattan' ? buildManhattanScenery(sim.lengthMeters, track.halfWidth) : undefined;
  group.add(roadMesh, midtown?.group ?? terrainMesh);

  // Contrasting paint follows both shoulders, including the road's banking and grade.
  const edgePositions: number[] = [];
  const edgeColors: number[] = [];
  const edgeIndices: number[] = [];
  const hazardColor = new THREE.Color(track.biome === 'salt' ? '#164768' : '#f7a524');
  const lightColor = new THREE.Color(track.biome === 'salt' ? '#347e93' : '#fff2bc');
  for (let s = 0; s < sim.lengthMeters; s += 9) {
    const end = Math.min(s + 6, sim.lengthMeters);
    const stripeColor = Math.floor(s / 9) % 3 === 0 ? hazardColor : lightColor;
    for (const side of [-1, 1]) {
      const base = edgePositions.length / 3;
      for (const distance of [s, (s + end) / 2, end]) {
        const offset = side * (track.halfWidth - 0.55);
        for (const edge of [-0.17, 0.17]) {
          const point = trackToWorld(sim.trackId, distance, offset + edge, sim.lengthMeters);
          edgePositions.push(point.x, point.y + 0.04, point.z);
          edgeColors.push(stripeColor.r, stripeColor.g, stripeColor.b);
        }
      }
      for (let i = base; i < base + 4; i += 2) {
        edgeIndices.push(i, i + 1, i + 2, i + 1, i + 3, i + 2);
      }
    }
  }
  const edgeGeo = new THREE.BufferGeometry();
  edgeGeo.setAttribute('position', new THREE.Float32BufferAttribute(edgePositions, 3));
  edgeGeo.setAttribute('color', new THREE.Float32BufferAttribute(edgeColors, 3));
  edgeGeo.setIndex(edgeIndices);
  const edgeMat = new THREE.MeshBasicMaterial({ vertexColors: true });
  group.add(new THREE.Mesh(edgeGeo, edgeMat));
  geometries.push(edgeGeo);
  materials.push(edgeMat);

  if (sim.mode === 'timeTrial') {
    const postGeo = new THREE.BoxGeometry(0.20, 2.35, 0.20);
    const postMat = new THREE.MeshBasicMaterial({ color: '#55dbeb', toneMapped: false });
    const baselineGeo = new THREE.PlaneGeometry(track.halfWidth * 1.92, 0.27);
    baselineGeo.rotateX(-Math.PI / 2);
    const baselineMat = new THREE.MeshBasicMaterial({ color: '#54cadc', depthWrite: false });
    for (const sector of [1, 2]) {
      const s = sim.lengthMeters * sector / 3;
      const center = trackToWorld(sim.trackId, s, 0, sim.lengthMeters);
      const ribbon = new THREE.Mesh(baselineGeo, baselineMat);
      ribbon.position.set(center.x, center.y + 0.065, center.z);
      ribbon.rotation.order = 'YXZ';
      ribbon.rotation.set(Math.asin(center.sample.ty), center.sample.yaw, center.sample.bank);
      group.add(ribbon);
      for (const side of [-1, 1]) {
        const point = trackToWorld(sim.trackId, s, side * (track.halfWidth + 0.4), sim.lengthMeters);
        const post = new THREE.Mesh(postGeo, postMat);
        post.position.set(point.x, point.y + 1.12, point.z);
        group.add(post);
      }
    }
    geometries.push(postGeo, baselineGeo);
    materials.push(postMat, baselineMat);
  }

  const boardGeometry = new THREE.PlaneGeometry(2.7, 0.88);
  geometries.push(boardGeometry);
  const chevrons = [-1, 1].map((direction) => {
    const canvas = document.createElement('canvas');
    canvas.width = 128;
    canvas.height = 44;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#111b27';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.strokeStyle = '#ffd69d';
    ctx.lineWidth = 3;
    ctx.strokeRect(2, 2, canvas.width - 4, canvas.height - 4);
    ctx.strokeStyle = '#fff2bc';
    ctx.lineWidth = 7;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const x of [30, 63, 96]) {
      ctx.beginPath();
      ctx.moveTo(x - direction * 7, 10);
      ctx.lineTo(x + direction * 6, 22);
      ctx.lineTo(x - direction * 7, 34);
      ctx.stroke();
    }
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    const material = new THREE.MeshBasicMaterial({ map: texture, side: THREE.DoubleSide });
    materials.push(material);
    return { texture, material };
  });
  const poleGeometry = new THREE.BoxGeometry(0.11, 1.65, 0.11);
  const poleMaterial = new THREE.MeshStandardMaterial({ color: '#454957', roughness: 0.8 });
  geometries.push(poleGeometry);
  materials.push(poleMaterial);
  const signTransforms: THREE.Matrix4[][] = [[], []];
  const poleTransforms: THREE.Matrix4[] = [];
  const signAnchor = new THREE.Object3D();
  let lastCorner = 0;
  for (let s = 105; s < sim.lengthMeters - 75; s += 8) {
    const point = sampleTrackAt(sim.trackId, s, sim.lengthMeters);
    const kink = Math.abs(point.curvature);
    if (kink < 0.011 || s - lastCorner < 60) continue;
    if (kink < Math.abs(sampleTrackAt(sim.trackId, s - 8, sim.lengthMeters).curvature) ||
      kink < Math.abs(sampleTrackAt(sim.trackId, s + 8, sim.lengthMeters).curvature)) continue;
    lastCorner = s;
    const outside = -Math.sign(point.curvature) * (track.halfWidth + 1.5);
    const direction = point.curvature > 0 ? 1 : 0;
    for (const segment of [-15, 0, 14]) {
      const place = trackToWorld(sim.trackId, s + segment, outside, sim.lengthMeters);
      const ground = trackSurfaceAt(sim.trackId, place.sample, outside, sim.ramps).groundY;
      signAnchor.position.set(place.x, ground + 1.63, place.z);
      signAnchor.rotation.y = place.sample.yaw;
      signAnchor.updateMatrix();
      signTransforms[direction].push(signAnchor.matrix.clone());
      signAnchor.position.y = ground + 0.82;
      signAnchor.updateMatrix();
      poleTransforms.push(signAnchor.matrix.clone());
    }
  }

  const addSignInstances = (geometry: THREE.BufferGeometry, material: THREE.Material, transforms: THREE.Matrix4[]) => {
    if (!transforms.length) return;
    const instances = new THREE.InstancedMesh(geometry, material, transforms.length);
    transforms.forEach((matrix, index) => instances.setMatrixAt(index, matrix));
    instances.computeBoundingSphere();
    group.add(instances);
  };
  addSignInstances(poleGeometry, poleMaterial, poleTransforms);
  for (let direction = 0; direction < chevrons.length; direction++) {
    addSignInstances(boardGeometry, chevrons[direction].material, signTransforms[direction]);
  }

  // 2. Arches: Start (s=24), 1km milestones, and Finish at sim.lengthMeters
  group.add(
    createArchGate(
      sim.trackId,
      24,
      track.halfWidth,
      sim.lengthMeters,
      textures.startBannerMap,
      geometries,
      materials,
    ),
  );
  for (let km = 1; km < sim.distanceKm; km++) {
    const tex = textures.kmBannerMaps[km - 1];
    if (tex) {
      group.add(
        createArchGate(
          sim.trackId,
          km * 1000,
          track.halfWidth,
          sim.lengthMeters,
          tex,
          geometries,
          materials,
        ),
      );
    }
  }
  group.add(
    createArchGate(
      sim.trackId,
      sim.lengthMeters,
      track.halfWidth,
      sim.lengthMeters,
      textures.finishBannerMap,
      geometries,
      materials,
    ),
  );

  // Ground Checkered Finish Line Strip across the road at s = sim.lengthMeters
  const finishSample = sampleTrackAt(sim.trackId, sim.lengthMeters, sim.lengthMeters);
  const stripGeo = new THREE.PlaneGeometry(track.halfWidth * 2, 3.2);
  stripGeo.rotateX(-Math.PI / 2);
  const stripMat = new THREE.MeshStandardMaterial({
    map: textures.finishLineStripMap,
    roughness: 0.5,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  geometries.push(stripGeo);
  materials.push(stripMat);
  const finishStrip = new THREE.Mesh(stripGeo, stripMat);
  finishStrip.position.set(finishSample.x, finishSample.y + 0.05, finishSample.z);
  finishStrip.rotation.y = finishSample.yaw;
  group.add(finishStrip);

  // 3. Sculpted Jump Ramps
  const rampMat = new THREE.MeshStandardMaterial({
    color: track.biome === 'alpine' ? '#7c4d2b' : '#b45309',
    roughness: 0.78,
    metalness: 0.08,
  });
  const lipMat = new THREE.MeshStandardMaterial({
    color: '#facc15',
    emissive: '#ca8a04',
    emissiveIntensity: 0.35,
    roughness: 0.4,
  });
  materials.push(rampMat, lipMat);

  for (const ramp of sim.ramps) {
    const startW = trackToWorld(sim.trackId, ramp.s, ramp.offset, sim.lengthMeters);
    const rampShape = new THREE.Shape();
    rampShape.moveTo(0, 0);
    rampShape.lineTo(ramp.length, 0);
    rampShape.lineTo(ramp.length, ramp.height);
    for (let segment = 7; segment >= 0; segment--) {
      const t = segment / 8;
      rampShape.lineTo(ramp.length * t, ramp.height * (0.55 * t * t + 0.45 * t));
    }
    rampShape.closePath();

    const rampGeo = new THREE.ExtrudeGeometry(rampShape, {
      depth: ramp.width,
      bevelEnabled: false,
      steps: 1,
    });
    rampGeo.rotateY(Math.PI / 2);
    rampGeo.translate(-ramp.width / 2, 0, 0);
    rampGeo.computeVertexNormals();
    geometries.push(rampGeo);

    const rampMesh = new THREE.Mesh(rampGeo, rampMat);
    rampMesh.position.set(startW.x, startW.y - 0.05, startW.z);
    rampMesh.rotation.y = startW.sample.yaw;
    rampMesh.castShadow = true;
    rampMesh.receiveShadow = true;
    group.add(rampMesh);

    const lipGeo = new THREE.BoxGeometry(ramp.width, 0.14, 0.45);
    geometries.push(lipGeo);
    const lip = new THREE.Mesh(lipGeo, lipMat);
    lip.position.set(0, ramp.height - 0.04, -ramp.length + 0.25);
    rampMesh.add(lip);
  }

  // 4. Boost Pads
  const boostMat = new THREE.MeshStandardMaterial({
    map: textures.boostMap,
    emissive: '#0ea5e9',
    emissiveMap: textures.boostMap,
    emissiveIntensity: 0.85,
    roughness: 0.25,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  materials.push(boostMat);

  for (const pad of sim.boostPads) {
    const midS = pad.s + pad.length * 0.5;
    const world = trackToWorld(sim.trackId, midS, pad.offset, sim.lengthMeters);
    const padGeo = new THREE.PlaneGeometry(pad.width, pad.length);
    padGeo.rotateX(-Math.PI / 2);
    geometries.push(padGeo);

    const padMesh = new THREE.Mesh(padGeo, boostMat);
    padMesh.position.set(world.x, world.y + 0.05, world.z);
    padMesh.rotation.y = world.sample.yaw;
    group.add(padMesh);
  }

  // 5. Instanced Natural Perimeter Props scaled to track length
  const dummy = new THREE.Object3D();
  const color = new THREE.Color();
  const propSpan = sim.lengthMeters + 120;

  const rockGeo = new THREE.DodecahedronGeometry(2.4, 0);
  const rockMat = new THREE.MeshStandardMaterial({
    color: track.biome === 'desert' ? '#9e472a' : track.biome === 'alpine' ? '#64748b' : '#c8beaa',
    roughness: 0.9,
    metalness: 0.04,
  });
  geometries.push(rockGeo);
  materials.push(rockMat);

  const rockCount = Math.round(60 * sim.distanceKm);
  const rockInst = new THREE.InstancedMesh(rockGeo, rockMat, rockCount);
  rockInst.castShadow = false;
  rockInst.receiveShadow = true;

  for (let i = 0; i < rockCount; i++) {
    const s = 18 + (i / rockCount) * propSpan;
    const side = i % 2 === 0 ? -1 : 1;
    const off = side * (track.halfWidth + 6.5 + ((i * 37) % 36));
    const w = trackToWorld(sim.trackId, s, off, sim.lengthMeters);
    const { groundY } = groundHeightAt(sim.trackId, w.x, w.z, sim.ramps, sim.lengthMeters);
    const sc = 0.7 + ((i * 19) % 10) * 0.16;
    dummy.position.set(w.x, groundY + sc * 0.28, w.z);
    dummy.rotation.set((i * 0.7) % 3, (i * 1.3) % 6, 0);
    dummy.scale.set(sc * 1.25, sc * 0.9, sc);
    dummy.updateMatrix();
    rockInst.setMatrixAt(i, dummy.matrix);

    const tint = 0.86 + ((i * 13) % 10) * 0.028;
    color.setRGB(tint, tint, tint);
    rockInst.setColorAt(i, color);
  }
  rockInst.instanceMatrix.needsUpdate = true;
  if (rockInst.instanceColor) rockInst.instanceColor.needsUpdate = true;
  rockInst.computeBoundingSphere();
  if (track.biome !== 'urban') group.add(rockInst);

  if (track.biome !== 'urban') {
    const alpine = track.biome === 'alpine';
    const coast = track.biome === 'coast';
    const desert = track.biome === 'desert';
    const trunkGeo = new THREE.CylinderGeometry(0.13, 0.25, 1, 7);
    const leavesGeo = alpine
      ? new THREE.ConeGeometry(1, 1, 9)
      : new THREE.IcosahedronGeometry(1, coast ? 1 : 0);
    const trunkMat = new THREE.MeshStandardMaterial({ color: '#634a3c', roughness: 0.96 });
    const leavesMat = new THREE.MeshStandardMaterial({ roughness: 0.94, flatShading: true });
    const count = sim.distanceKm * (alpine ? 165 : coast ? 95 : desert ? 61 : 31);
    const layers = alpine ? 3 : coast ? 2 : 1;
    const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, count);
    const canopies = new THREE.InstancedMesh(leavesGeo, leavesMat, count * layers);
    const palette = alpine ? ['#215333', '#316743', '#3b7046']
      : coast ? ['#4a642e', '#576c36', '#73814a']
      : desert ? ['#687b48', '#747c49', '#557041'] : ['#797950', '#617659', '#89845c'];
    const treeColor = new THREE.Color();
    for (let i = 0; i < count; i++) {
      const s = 40 + ((i * 43) % count) / count * (sim.lengthMeters - 70);
      const side = coast ? -1 : i % 2 === 0 ? -1 : 1;
      const offset = side * (track.halfWidth + 6 + (i * 31 % 43));
      const { x, z } = trackToWorld(sim.trackId, s, offset, sim.lengthMeters);
      const { groundY } = groundHeightAt(sim.trackId, x, z, sim.ramps, sim.lengthMeters);
      const size = 0.65 + (i * 13 % 21) / 25;
      const trunkHeight = size * (alpine ? 4.1 : coast ? 2.6 : 0.48);
      const width = size * (alpine ? 2.1 : coast ? 2.25 : 0.88);
      dummy.rotation.set(0, i * 2.39996, 0);
      dummy.position.set(x, groundY + trunkHeight / 2, z);
      dummy.scale.set(size, trunkHeight, size);
      dummy.updateMatrix();
      trunks.setMatrixAt(i, dummy.matrix);
      for (let layer = 0; layer < layers; layer++) {
        const canopyHeight = size * (alpine ? 3.3 : coast ? 1.8 : 0.48);
        const taper = 1 - layer * (alpine ? 0.22 : 0.18);
        const lateral = coast ? layer * size * 0.75 : 0;
        dummy.position.set(x + lateral, groundY + size * (alpine ? 2.7 + layer * 1.3 : coast ? 2.7 + layer * 0.9 : 0.53), z);
        dummy.scale.set(width * taper, canopyHeight * taper, width * taper);
        dummy.updateMatrix();
        const id = i * layers + layer;
        canopies.setMatrixAt(id, dummy.matrix);
        canopies.setColorAt(id, treeColor.set(palette[(i + layer) % palette.length]));
      }
    }
    trunks.computeBoundingSphere();
    canopies.computeBoundingSphere();
    trunks.receiveShadow = true;
    canopies.receiveShadow = true;
    group.add(trunks, canopies);
    geometries.push(trunkGeo, leavesGeo);
    materials.push(trunkMat, leavesMat);
  }

  const pylonGeo = new THREE.CylinderGeometry(0.18, 0.22, 1.9, 6);
  const pylonMat = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    emissive: '#613c27',
    emissiveIntensity: 0.25,
    roughness: 0.45,
  });
  geometries.push(pylonGeo);
  materials.push(pylonMat);

  const pylonPairs = Math.floor(sim.lengthMeters / 45);
  const pylonInst = new THREE.InstancedMesh(pylonGeo, pylonMat, pylonPairs * 2);
  let pIdx = 0;
  for (let i = 0; i < pylonPairs; i++) {
    const s = 22 + i * 45;
    for (const side of [-1, 1]) {
      const w = trackToWorld(sim.trackId, s, side * (track.halfWidth + 0.9), sim.lengthMeters);
      dummy.position.set(w.x, w.y + 0.95, w.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      pylonInst.setMatrixAt(pIdx, dummy.matrix);
      pylonInst.setColorAt(pIdx++, side < 0 ? lightColor : hazardColor);
    }
  }
  pylonInst.instanceMatrix.needsUpdate = true;
  pylonInst.computeBoundingSphere();
  if (!midtown) group.add(pylonInst);
  else pylonInst.dispose();

  if (!midtown && (track.biome === 'urban' || track.biome === 'coast')) {
    const urban = track.biome === 'urban';
    const boxGeo = new THREE.BoxGeometry(1, 1, 1);
    const boxes: { s: number; offset: number; lift: number; width: number; height: number; depth: number; color: string; lit?: boolean; facadeZ?: number }[] = [];
    const poolVerts: number[] = [];
    const poolColors: number[] = [];
    const poolIndices: number[] = [];
    for (let s = 35; s < sim.lengthMeters; s += 15) {
      for (const side of [-1, 1]) {
        if (!urban && side < 0) continue;
        boxes.push({ s, offset: side * (track.halfWidth + 1.25), lift: urban ? 0.45 : 1.55,
          width: 0.48, height: 0.78, depth: 14, color: urban ? '#73768a' : '#c0b7a7' });
      }
    }
    for (let s = urban ? 18 : 55, i = 0; s < sim.lengthMeters; s += urban ? 39 : 58, i++) {
      const side = i % 2 === 0 ? -1 : 1;
      const offset = side * (track.halfWidth + 2.6);
      boxes.push({ s, offset, lift: 3.2, width: 0.19, height: 6.5, depth: 0.19, color: '#4e5663' });
      boxes.push({ s, offset: offset - side * 0.85, lift: 6.3, width: 1.9, height: 0.18, depth: 0.5, color: i % 4 < 2 ? '#ffc079' : '#a3ddff', lit: urban });
      if (urban) {
        const edge = side * (track.halfWidth - 3);
        const light = new THREE.Color(i % 4 < 2 ? '#ffc786' : '#75baff');
        const base = poolVerts.length / 3;
        for (let row = -3; row <= 3; row++) {
          for (let col = -3; col <= 3; col++) {
            const d = Math.max(0, s + row * 4.8);
            const offset = Math.max(-track.halfWidth, Math.min(track.halfWidth, edge + col * 2.2));
            const point = trackToWorld(sim.trackId, d, offset, sim.lengthMeters);
            const falloff = Math.max(0, 1 - Math.hypot(row, col) / 3);
            poolVerts.push(point.x, point.y + 0.075, point.z);
            poolColors.push(light.r, light.g, light.b, 0.40 * falloff ** 1.4);
          }
        }
        for (let row = 0; row < 6; row++) {
          for (let col = 0; col < 6; col++) {
            const a = base + row * 7 + col;
            poolIndices.push(a, a + 1, a + 7, a + 1, a + 8, a + 7);
          }
        }
        if (i === 0 || i % 7 === 0) {
          const craneOffset = side * (track.halfWidth + 31);
          for (const longitudinal of [-8, 8]) {
            boxes.push({ s: s + longitudinal, offset: craneOffset, lift: 12,
              width: 2.1, height: 24, depth: 2.1, color: '#aa5d32' });
          }
          boxes.push({ s, offset: craneOffset - side * 8, lift: 24,
            width: 24, height: 1.5, depth: 2.5, color: '#d28c40' });
          boxes.push({ s, offset: craneOffset - side * 16, lift: 20,
            width: 0.14, height: 8, depth: 0.14, color: '#637284' });
          boxes.push({ s, offset: craneOffset - side * 16, lift: 16,
            width: 2.5, height: 0.31, depth: 1.6, color: '#db9252' });
          boxes.push({ s, offset: craneOffset, lift: 25,
            width: 0.35, height: 0.37, depth: 0.35, color: '#ff5151', lit: true });
        }
        const height = 7 + (i * 11 % 17);
        const buildingOffset = side * (track.halfWidth + 18);
        boxes.push({ s, offset: buildingOffset, lift: height / 2 - 0.2,
          width: 23, height, depth: 34, color: ['#344355', '#61546a', '#475169'][i % 3] });
        const facade = buildingOffset - side * 11.56;
        for (let level = 3.4; level < height - 0.6; level += 3) {
          for (let window = -12; window <= 12; window += 4) {
            const active = (i + window + Math.floor(level)) % 4 !== 0;
            boxes.push({ s, offset: facade, facadeZ: window, lift: level,
              width: 0.14, height: 1.14, depth: 2.5, color: '#242c38' });
            boxes.push({ s, offset: facade - side * 0.085, facadeZ: window, lift: level,
              width: 0.08, height: 0.88, depth: 2.21,
              color: active ? (i % 3 === 0 ? '#dca56f' : '#5f9dbc') : '#242e3f', lit: active });
            boxes.push({ s, offset: facade - side * 0.15, facadeZ: window, lift: level,
              width: 0.11, height: 0.94, depth: 0.072, color: '#384859' });
          }
        }
        boxes.push({ s, offset: facade - side * 0.06, facadeZ: 4, lift: 1.26,
          width: 0.12, height: 2.4, depth: 5.6, color: '#323c4d' });
        boxes.push({ s, offset: facade - side * 0.32, facadeZ: 4, lift: 2.63,
          width: 0.3, height: 0.14, depth: 4.9, color: '#ffd390', lit: true });
        boxes.push({ s: s + 22, offset: buildingOffset + side * 1.8, lift: 1.25,
          width: 3.2, height: 2.5, depth: 10, color: ['#b04c43', '#346e8a', '#b18953'][i % 3] });
      }
    }
    const boxMat = new THREE.MeshStandardMaterial({ roughness: 0.79, metalness: urban ? 0.19 : 0.06 });
    const lampMat = new THREE.MeshBasicMaterial({ toneMapped: false });
    for (const lit of [false, true]) {
      const batch = boxes.filter((box) => Boolean(box.lit) === lit);
      if (!batch.length) continue;
      const props = new THREE.InstancedMesh(boxGeo, lit ? lampMat : boxMat, batch.length);
      batch.forEach(({ s, offset, lift, width, height, depth, color, facadeZ = 0 }, index) => {
        const point = trackToWorld(sim.trackId, s, offset, sim.lengthMeters);
        const { groundY } = groundHeightAt(sim.trackId, point.x, point.z, sim.ramps, sim.lengthMeters);
        dummy.position.set(point.x + Math.sin(point.sample.yaw) * facadeZ,
          groundY + lift, point.z + Math.cos(point.sample.yaw) * facadeZ);
        dummy.rotation.set(0, point.sample.yaw, 0);
        dummy.scale.set(width, height, depth);
        dummy.updateMatrix();
        props.setMatrixAt(index, dummy.matrix);
        props.setColorAt(index, new THREE.Color(color));
      });
      props.computeBoundingSphere();
      props.receiveShadow = !lit;
      group.add(props);
    }
    geometries.push(boxGeo);
    materials.push(boxMat, lampMat);
    if (urban) {
      const pools = new THREE.BufferGeometry();
      pools.setAttribute('position', new THREE.Float32BufferAttribute(poolVerts, 3));
      pools.setAttribute('color', new THREE.Float32BufferAttribute(poolColors, 4));
      pools.setIndex(poolIndices);
      const poolMat = new THREE.MeshBasicMaterial({
        vertexColors: true, depthWrite: false, transparent: true,
        blending: THREE.AdditiveBlending, toneMapped: false,
        polygonOffset: true, polygonOffsetFactor: -1,
      });
      group.add(new THREE.Mesh(pools, poolMat));
      geometries.push(pools);
      materials.push(poolMat);
    }
    if (!urban) {
      const waterGeo = new THREE.PlaneGeometry(700, sim.lengthMeters + 600);
      const waterMat = new THREE.MeshStandardMaterial({ color: '#187a9c', roughness: 0.37, metalness: 0.26 });
      const water = new THREE.Mesh(waterGeo, waterMat);
      water.rotation.x = -Math.PI / 2;
      water.position.set(230, -18, -sim.lengthMeters / 2);
      group.add(water);
      geometries.push(waterGeo);
      materials.push(waterMat);
    }
  }

  const signalLenses: THREE.MeshStandardMaterial[] = [];
  if (wet) {
    const lensGeo = new THREE.SphereGeometry(midtown ? 0.17 : 0.12, 12, 8);
    const housingGeo = midtown ? new THREE.BoxGeometry(2.0, 0.52, 0.34) : new THREE.BoxGeometry(0.38, 1.03, 0.30);
    const housingMat = new THREE.MeshStandardMaterial({ color: '#181d28', roughness: 0.57 });
    const colors = ['#ff382f', '#ffb92c', '#6aff8c'];
    colors.forEach((color) => signalLenses.push(new THREE.MeshStandardMaterial({
      color: '#252c36', emissive: color, emissiveIntensity: 0.1, roughness: 0.29,
    })));
    for (const side of midtown ? [0] : [-1, 1]) {
      const base = trackToWorld(sim.trackId, midtown ? 23.45 : 22, side * (track.halfWidth - 0.52), sim.lengthMeters);
      const housing = new THREE.Mesh(housingGeo, housingMat);
      housing.position.set(base.x, base.y + (midtown ? 5.02 : 2.37), base.z);
      housing.rotation.y = base.sample.yaw;
      group.add(housing);
      signalLenses.forEach((mat, index) => {
        const lens = new THREE.Mesh(lensGeo, mat);
        const lateral = midtown ? (index - 1) * 0.60 : 0;
        lens.position.set(base.x + base.sample.nx * lateral + Math.sin(base.sample.yaw) * 0.175,
          base.y + (midtown ? 5.02 : 2.69 - index * 0.30),
          base.z + base.sample.nz * lateral + Math.cos(base.sample.yaw) * 0.175);
        group.add(lens);
      });
    }
    geometries.push(lensGeo, housingGeo);
    materials.push(housingMat, ...signalLenses);
  }

  // 6. Power-Up Crystal Pods
  const coreGeo = new THREE.OctahedronGeometry(0.75, 0);
  const ringGeo = new THREE.TorusGeometry(1.05, 0.08, 6, 18);
  const shadowDiscGeo = new THREE.CircleGeometry(0.95, 14);
  shadowDiscGeo.rotateX(-Math.PI / 2);
  geometries.push(coreGeo, ringGeo, shadowDiscGeo);

  const coreMat = new THREE.MeshStandardMaterial({
    color: '#fb923c',
    emissive: '#f97316',
    emissiveIntensity: 0.75,
    roughness: 0.18,
    metalness: 0.5,
  });
  const ringMat = new THREE.MeshStandardMaterial({
    color: '#38bdf8',
    emissive: '#0ea5e9',
    emissiveIntensity: 0.65,
    roughness: 0.25,
    metalness: 0.6,
  });
  const shadowDiscMat = new THREE.MeshBasicMaterial({
    map: textures.contactShadowMap,
    transparent: true,
    opacity: 0.4,
    depthWrite: false,
  });
  materials.push(coreMat, ringMat, shadowDiscMat);

  const pickupMeshes: THREE.Group[] = [];
  for (const p of sim.pickups) {
    const pod = new THREE.Group();
    pod.position.set(p.x, p.y, p.z);

    const core = new THREE.Mesh(coreGeo, coreMat);
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.rotation.x = Math.PI / 3;
    const disc = new THREE.Mesh(shadowDiscGeo, shadowDiscMat);
    disc.position.y = -1.0;

    pod.add(core, ring, disc);
    group.add(pod);
    pickupMeshes.push(pod);
  }

  // 7. Dynamic Oil Hazards & Shockwaves Pool
  const oilGeo = new THREE.CylinderGeometry(1.9, 2.0, 0.08, 16);
  const oilMat = new THREE.MeshStandardMaterial({
    color: '#1e1b2e',
    roughness: 0.12,
    metalness: 0.4,
    polygonOffset: true,
    polygonOffsetFactor: -1,
  });
  const waveGeo = new THREE.RingGeometry(0.85, 1.0, 28);
  waveGeo.rotateX(-Math.PI / 2);
  const waveMat = new THREE.MeshBasicMaterial({
    color: '#facc15',
    transparent: true,
    opacity: 0.75,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  geometries.push(oilGeo, waveGeo);
  materials.push(oilMat, waveMat);

  const oilPool: THREE.Mesh[] = [];
  const wavePool: THREE.Mesh[] = [];
  for (let i = 0; i < 12; i++) {
    const om = new THREE.Mesh(oilGeo, oilMat);
    om.visible = false;
    group.add(om);
    oilPool.push(om);
  }
  for (let i = 0; i < 6; i++) {
    const wm = new THREE.Mesh(waveGeo, waveMat);
    wm.visible = false;
    group.add(wm);
    wavePool.push(wm);
  }

  const syncDynamicEntities = (currentSim: RaceSimulation, elapsed: number) => {
    midtown?.update(elapsed, currentSim.buggies.filter((car) => car.isHuman && !car.disconnected).map((car) => car.s));
    const signal = currentSim.countdownTimer > 1.3 ? 0 : currentSim.countdownTimer > 0 ? 1 : 2;
    signalLenses.forEach((lens, index) => {
      lens.emissiveIntensity = index === signal && currentSim.elapsedTime < 5 ? 3.3 : 0.12;
    });
    for (let i = 0; i < currentSim.pickups.length; i++) {
      const p = currentSim.pickups[i];
      const mesh = pickupMeshes[i];
      if (!mesh) continue;
      mesh.visible = p.cooldown <= 0;
      if (mesh.visible) {
        mesh.position.y = p.y + Math.sin(elapsed * 3.2 + i) * 0.22;
        mesh.children[0].rotation.y = elapsed * 2.2 + i;
        mesh.children[1].rotation.z = elapsed * 1.8;
      }
    }

    for (let i = 0; i < oilPool.length; i++) {
      const m = oilPool[i];
      const h = currentSim.hazards[i];
      if (h) {
        m.visible = true;
        m.position.set(h.x, h.y, h.z);
      } else {
        m.visible = false;
      }
    }

    for (let i = 0; i < wavePool.length; i++) {
      const m = wavePool[i];
      const sw = currentSim.shockwaves[i];
      if (sw) {
        m.visible = true;
        m.position.set(sw.x, sw.y, sw.z);
        m.scale.setScalar(sw.radius);
      } else {
        m.visible = false;
      }
    }
  };

  return {
    group,
    pickupMeshes,
    contactShadowMap: textures.contactShadowMap,
    syncDynamicEntities,
    dispose: () => {
      group.traverse((object) => {
        if (object instanceof THREE.InstancedMesh) object.dispose();
      });
      midtown?.dispose();
      textures.dispose();
      for (const chevron of chevrons) chevron.texture.dispose();
      geometries.forEach((g) => g.dispose());
      materials.forEach((m) => m.dispose());
    },
  };
}
