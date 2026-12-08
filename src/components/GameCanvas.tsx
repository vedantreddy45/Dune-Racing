import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { SoundEngine } from '../game/audio';
import type { ServerSimConfig, ServerSimState } from '../game/netClient';
import {
  buildHudSnapshot,
  computeBuggyStats,
  createRaceSimulation,
  stepRaceSimulation,
} from '../game/physics';
import { groundHeightAt, TRACKS, trackToWorld } from '../game/tracks';
import {
  AiDifficulty,
  BuggyConfig,
  GamePhase,
  GraphicsQuality,
  HudSnapshot,
  PlayMode,
  PlayerControlInput,
  RaceSimulation,
  TrackDistanceKm,
  TrackId,
} from '../game/types';
import { BuggyVisual, createBuggyMesh, syncBuggyVisual } from '../three/buggyMesh';
import { SkidMarks } from '../three/skidMarks';
import { PooledParticleSystem } from '../three/particles';
import { readStandardPad } from '../game/gamepad';
import type { PadInput } from '../game/gamepad';
import { loadDriftBest, saveDriftBest } from '../game/driftAttack';
import { loadTimeTrial, sampleGhost, saveTimeTrial, TimeTrialRecorder } from '../game/timeTrial';
import type { TimeTrialRecord } from '../game/timeTrial';
import { buildTrackSceneContent, TrackSceneHandle } from '../three/trackBuilder';

export interface EngineActions {
  startRace: (opts?: { skipCountdown?: boolean }) => void;
  startOnlineRace: (
    simConfig: ServerSimConfig,
    initialState: ServerSimState,
    localHumanIndex: number,
  ) => void;
  pushOnlineState: (state: ServerSimState) => void;
  restartRace: () => void;
  pauseRace: () => void;
  resumeRace: () => void;
  returnToTitle: () => void;
  toggleMute: () => boolean;
  setTouchInput: (partial: {
    throttle?: number;
    steer?: number;
    boost?: boolean;
    handbrake?: boolean;
    triggerItem?: boolean;
  }) => void;
}

interface GameCanvasProps {
  phase: GamePhase;
  mode: PlayMode;
  trackId: TrackId;
  distanceKm: TrackDistanceKm;
  maxOpponents: number;
  aiDifficulty: AiDifficulty;
  graphicsQuality: GraphicsQuality;
  p1Config: BuggyConfig;
  p2Config: BuggyConfig;
  garageOpen: boolean;
  titleInputBlocked: boolean;
  muted: boolean;
  hoodCamera: boolean;
  onToggleCamera: () => void;
  onSendOnlineInput: (input: PlayerControlInput) => void;
  onHudUpdate: (snapshot: HudSnapshot) => void;
  onPhaseChange: (phase: GamePhase) => void;
  onMuteChange: (muted: boolean) => void;
  actionsRef: React.MutableRefObject<EngineActions | null>;
}

const _camPos = new THREE.Vector3();
const _camLook = new THREE.Vector3();

function detectSoftwareWebGL(): boolean {
  const gl = document.createElement('canvas').getContext('webgl2');
  if (!gl) return true;
  const ext = gl.getExtension('WEBGL_debug_renderer_info');
  const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
  const gpu = String(gl.getParameter(param));
  gl.getExtension('WEBGL_lose_context')?.loseContext();
  return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
}

export const GameCanvas: React.FC<GameCanvasProps> = ({
  phase,
  mode,
  trackId,
  distanceKm,
  maxOpponents,
  aiDifficulty,
  graphicsQuality,
  p1Config,
  p2Config,
  garageOpen,
  titleInputBlocked,
  muted,
  hoodCamera,
  onToggleCamera,
  onSendOnlineInput,
  onHudUpdate,
  onPhaseChange,
  onMuteChange,
  actionsRef,
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);

  const propsRef = useRef({
    phase,
    mode,
    trackId,
    distanceKm,
    maxOpponents,
    aiDifficulty,
    graphicsQuality,
    p1Config,
    p2Config,
    garageOpen,
    titleInputBlocked,
    muted,
    hoodCamera,
    onToggleCamera,
    onSendOnlineInput,
    onHudUpdate,
    onPhaseChange,
    onMuteChange,
  });
  propsRef.current = {
    phase,
    mode,
    trackId,
    distanceKm,
    maxOpponents,
    aiDifficulty,
    graphicsQuality,
    p1Config,
    p2Config,
    garageOpen,
    titleInputBlocked,
    muted,
    hoodCamera,
    onToggleCamera,
    onSendOnlineInput,
    onHudUpdate,
    onPhaseChange,
    onMuteChange,
  };

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = detectSoftwareWebGL();
    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      powerPreference: 'high-performance',
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;
    renderer.shadowMap.enabled = false;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.tabIndex = 0;
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const roomEnvironment = new RoomEnvironment();
    const environmentTarget = pmremGenerator.fromScene(roomEnvironment, 0.04);
    scene.environment = environmentTarget.texture;
    roomEnvironment.dispose();
    pmremGenerator.dispose();

    const skyCanvas = document.createElement('canvas');
    skyCanvas.width = 32;
    skyCanvas.height = 128;
    const skyContext = skyCanvas.getContext('2d');
    const skyTexture = new THREE.CanvasTexture(skyCanvas);
    skyTexture.colorSpace = THREE.SRGBColorSpace;
    skyTexture.mapping = THREE.EquirectangularReflectionMapping;

    const hemiLight = new THREE.HemisphereLight('#9ecae8', '#a65432', 0.72);
    scene.add(hemiLight);

    const sunLight = new THREE.DirectionalLight('#fff1d6', 1.85);
    sunLight.position.set(45, 75, 35);
    sunLight.castShadow = !isSoftwareGl;
    sunLight.shadow.mapSize.set(1024, 1024);
    sunLight.shadow.camera.near = 5;
    sunLight.shadow.camera.far = 200;
    const d = 55;
    sunLight.shadow.camera.left = -d;
    sunLight.shadow.camera.right = d;
    sunLight.shadow.camera.top = d;
    sunLight.shadow.camera.bottom = -d;
    sunLight.shadow.bias = -0.0005;
    sunLight.shadow.normalBias = 0.02;
    scene.add(sunLight);
    scene.add(sunLight.target);
    let lastGraphics = '';
    const applyGraphics = () => {
      const quality = propsRef.current.graphicsQuality;
      const displayRatio = window.devicePixelRatio || 1;
      const key = quality + ':' + displayRatio;
      if (key === lastGraphics) return;
      lastGraphics = key;
      const ratio = isSoftwareGl
        ? (quality === 'high' ? 1 : quality === 'performance' ? 0.58 : 0.75)
        : Math.min(displayRatio, quality === 'high' ? 2 : quality === 'performance' ? 0.9 : 1.5);
      renderer.setPixelRatio(ratio);
      renderer.shadowMap.enabled = !isSoftwareGl && quality !== 'performance';
      sunLight.castShadow = renderer.shadowMap.enabled;
    };
    applyGraphics();
    const headlights = [0, 1].map(() => {
      const light = new THREE.SpotLight('#d3eaff', 235, 60, Math.PI / 6, 0.65, 2);
      light.visible = false;
      scene.add(light, light.target);
      return light;
    });

    const dockLights = [0, 1].map(() => {
      const light = new THREE.PointLight('#ffc58a', 68, 24, 2);
      light.visible = false;
      scene.add(light);
      return light;
    });

    const cam1 = new THREE.PerspectiveCamera(62, 16 / 9, 0.4, 900);
    const cam2 = new THREE.PerspectiveCamera(62, 16 / 9, 0.4, 900);

    const camStates = [
      { pos: new THREE.Vector3(0, 8, 16), look: new THREE.Vector3(0, 1, -12), fov: 62, hood: false },
      { pos: new THREE.Vector3(0, 8, 16), look: new THREE.Vector3(0, 1, -12), fov: 62, hood: false },
    ];

    const sound = new SoundEngine();
    sound.setMuted(propsRef.current.muted);
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const particles = new PooledParticleSystem(scene);
    const skidMarks = new SkidMarks(scene);
    const previousTracks = new Map<string, [THREE.Vector3, THREE.Vector3]>();
    const tirePoint = new THREE.Vector3();
    const maxAnisotropy = renderer.capabilities.getMaxAnisotropy();

    let sim: RaceSimulation = createRaceSimulation({
      trackId: propsRef.current.trackId,
      distanceKm: propsRef.current.distanceKm,
      mode: propsRef.current.mode === 'online' ? 'solo' : propsRef.current.mode,
      p1Config: propsRef.current.p1Config,
      p2Config: propsRef.current.p2Config,
      maxOpponents: propsRef.current.maxOpponents,
    });
    let trackHandle: TrackSceneHandle | null = null;
    let trackSceneKey = '';
    let buggyVisuals: BuggyVisual[] = [];
    let activeWorldKey = '';
    let localOnlineHumanIndex = 0;
    let pendingOnlineStates: ServerSimState[] = [];

    let trialRecorder: TimeTrialRecorder | null = null;
    let trialRecord: TimeTrialRecord | null = null;
    let trialResult: HudSnapshot['timeTrial'];
    let driftBest = 0;
    let driftRecord: { newBest: boolean; saved: boolean } | null = null;
    let ghost: THREE.Group | null = null;
    const ghostMaterial = new THREE.MeshBasicMaterial({
      color: '#73f3ff', transparent: true, opacity: 0.22, depthWrite: false,
    });

    const snapshot = (race: RaceSimulation, phase: HudSnapshot['phase'], localIndex?: number) => {
      const hud = buildHudSnapshot(race, phase, localIndex);
      if (trialResult) hud.timeTrial = trialResult;
      if (hud.driftAttack) hud.driftAttack = { ...hud.driftAttack, bestScore: driftBest, ...driftRecord };
      return hud;
    };

    const clearGhost = () => {
      if (!ghost) return;
      scene.remove(ghost);
      ghost.traverse((part) => {
        if (part instanceof THREE.InstancedMesh) part.dispose();
      });
    };

    const setupSceneForSim = (targetSim: RaceSimulation) => {
      clearGhost();
      ghost = null;
      trialRecorder = null;
      trialRecord = null;
      trialResult = undefined;
      driftBest = targetSim.mode === 'driftAttack' ? loadDriftBest(targetSim.trackId, targetSim.distanceKm) : 0;
      driftRecord = null;
      particles.clear();
      skidMarks.clear();
      previousTracks.clear();
      for (const bv of buggyVisuals) {
        scene.remove(bv.root);
        bv.dispose();
      }
      buggyVisuals = [];

      const layout = `${targetSim.trackId}|${targetSim.lengthMeters}|${targetSim.pickups.length}|${targetSim.ramps.length}`;
      if (!trackHandle || trackSceneKey !== layout) {
        const track = TRACKS[targetSim.trackId];

        if (skyContext) {
          const gradient = skyContext.createLinearGradient(0, 0, 0, skyCanvas.height);
          const zenith = new THREE.Color(track.skyColor).lerp(new THREE.Color('#274d78'), 0.72);
          gradient.addColorStop(0, zenith.getStyle());
          gradient.addColorStop(0.35, track.skyColor);
          gradient.addColorStop(0.5, track.fogColor);
          gradient.addColorStop(1, track.terrainColor);
          skyContext.fillStyle = gradient;
          skyContext.fillRect(0, 0, skyCanvas.width, skyCanvas.height);
          // Three caches the cubemap generated from each equirectangular texture.
          skyTexture.dispose();
          skyTexture.needsUpdate = true;
          scene.background = skyTexture;
        } else {
          scene.background = new THREE.Color(track.skyColor);
        }
        scene.fog = new THREE.FogExp2(track.fogColor, track.fogDensity);
        hemiLight.color.set(track.hemiSkyColor);
        hemiLight.groundColor.set(track.hemiGroundColor);
        sunLight.color.set(track.sunColor);
        const night = track.biome === 'urban';
        const cinematic = targetSim.trackId === 'manhattan';
        sunLight.intensity = cinematic ? 0.50 : night ? 0.68 : 1.85;
        hemiLight.intensity = cinematic ? 0.56 : night ? 0.47 : 0.72;
        scene.environmentIntensity = cinematic ? 0.48 : night ? 0.76 : 1;
        renderer.toneMappingExposure = cinematic ? 1.01 : 1.12;

        if (trackHandle) {
          scene.remove(trackHandle.group);
          trackHandle.dispose();
        }
        trackHandle = buildTrackSceneContent(targetSim, maxAnisotropy);
        scene.add(trackHandle.group);

        trackSceneKey = layout;
      }

      for (const b of targetSim.buggies) {
        const bv = createBuggyMesh(b.config, trackHandle.contactShadowMap, TRACKS[targetSim.trackId].biome === 'urban');
        scene.add(bv.root);
        buggyVisuals.push(bv);
      }
    };

    const snapCameras = (humanIdx0: number, humanIdx1 = 1) => {
      const indices = [humanIdx0, humanIdx1];
      for (let i = 0; i < 2; i++) {
        const target = sim.buggies.find((b) => b.humanIndex === indices[i]) ?? sim.buggies[0];
        if (!target) continue;
        const fx = -Math.sin(target.yaw);
        const fz = -Math.cos(target.yaw);
        camStates[i].pos.set(target.x - fx * 9.5, target.y + 4.2, target.z - fz * 9.5);
        camStates[i].look.set(target.x + fx * 10, target.y + 1.2, target.z + fz * 10);
        camStates[i].fov = 62;
        camStates[i].hood = false;
      }
    };

    const rebuildWorld = (skipCountdown = false) => {
      const {
        trackId: tid,
        distanceKm: dkm,
        mode: md,
        maxOpponents: maxOpp,
        p1Config: c1,
        p2Config: c2,
      } = propsRef.current;
      const effectiveMode: PlayMode = md === 'online' ? 'solo' : md;

      sim = createRaceSimulation({
        trackId: tid,
        distanceKm: dkm,
        mode: effectiveMode,
        p1Config: c1,
        p2Config: c2,
        maxOpponents: maxOpp,
        aiDifficulty: propsRef.current.aiDifficulty,
        skipCountdown,
      });

      setupSceneForSim(sim);
      snapCameras(0, 1);

      activeWorldKey = `${tid}|${dkm}|${md}|${maxOpp}|${JSON.stringify(c1)}|${JSON.stringify(c2)}`;

      if (!isSoftwareGl) {
        renderer.compile(scene, cam1);
      }
    };

    const emitSimEvents = (events: RaceSimulation['events']) => {
      for (const ev of events) {
        const listener = sim.buggies.find((car) => car.humanIndex === (sim.mode === 'online' ? localOnlineHumanIndex : 0));
        const distance = listener && ev.x !== undefined && ev.z !== undefined
          ? Math.hypot(ev.x - listener.x, ev.z - listener.z) : 0;
        sound.handleEvent(ev, 1 / (1 + (distance / 19) ** 2));
        if (ev.x !== undefined && ev.y !== undefined && ev.z !== undefined) {
          if (ev.type === 'pickup') {
            particles.burst(ev.x, ev.y, ev.z, 12, '#38bdf8', 7, 0.55);
          } else if (ev.type === 'shockwave') {
            particles.burst(ev.x, ev.y + 0.5, ev.z, 22, '#facc15', 14, 0.75);
          } else if (ev.type === 'collision' || ev.type === 'crash') {
            particles.burst(ev.x, ev.y + 0.38, ev.z, Math.ceil(9 + 19 * ev.intensity), '#ffcc76', 6 + ev.intensity * 10, 0.34);
            particles.burst(ev.x, ev.y + 0.22, ev.z, 6, '#89909e', 4, 0.8);
          } else if (ev.type === 'oilHit') {
            particles.burst(ev.x, ev.y + 0.5, ev.z, 12, '#aa8db5', 8, 0.55);
          } else if (ev.type === 'land') {
            particles.burst(ev.x, ev.y + 0.2, ev.z, 10, '#d6a47c', 7, 0.7);
          } else if (ev.type === 'boostPad' || ev.type === 'nitro') {
            particles.burst(ev.x, ev.y + 0.4, ev.z, 10, '#38bdf8', 8, 0.5);
          }
        }
      }
    };

    const applyServerStateToSim = (state: ServerSimState, snapPositions = false) => {
      sim.elapsedTime = state.elapsedTime;
      sim.countdownTimer = state.countdownTimer;
      sim.allFinished = state.allFinished;
      sim.graceTimer = state.graceTimer;
      if (state.countdownTimer === 0) sim.lastCountdownTick = 0;
      sim.hitstopTimer = state.hitstopTimer;
      sim.cameraTrauma = state.cameraTrauma.slice();
      sim.hazards = state.hazards.map((h) => ({ ...h }));
      sim.shockwaves = state.shockwaves.map((sw) => ({ ...sw }));

      for (let i = 0; i < sim.pickups.length && i < state.pickupCooldowns.length; i++) {
        sim.pickups[i].cooldown = state.pickupCooldowns[i];
      }

      for (const sb of state.buggies) {
        const local = sim.buggies.find((b) => b.id === sb.id);
        if (!local) continue;
        const distSq =
          (sb.x - local.x) * (sb.x - local.x) +
          (sb.y - local.y) * (sb.y - local.y) +
          (sb.z - local.z) * (sb.z - local.z);
        if (snapPositions || distSq > 16 || sb.finished) {
          local.x = sb.x;
          local.y = sb.y;
          local.z = sb.z;
        } else {
          local.x += (sb.x - local.x) * 0.65;
          local.y += (sb.y - local.y) * 0.75;
          local.z += (sb.z - local.z) * 0.65;
        }
        local.vx = sb.vx;
        local.vy = sb.vy;
        local.vz = sb.vz;
        local.speed = sb.speed;
        local.yaw = sb.yaw;
        local.pitch = sb.pitch;
        local.roll = sb.roll;
        local.steerAngle = sb.steerAngle;
        local.wheelSpin = sb.wheelSpin;
        local.grounded = sb.grounded;
        local.suspensionCompression = sb.suspensionCompression;
        local.s = sb.s;
        local.lateralOffset = sb.lateralOffset;
        local.boostMeter = sb.boostMeter;
        local.isBoosting = sb.isBoosting;
        local.isBraking = sb.isBraking ?? false;
        local.draftStrength = sb.draftStrength ?? 0;
        local.driftAngle = sb.driftAngle ?? 0;
        local.driftMeters = sb.driftMeters ?? 0;
        local.bestDriftMeters = sb.bestDriftMeters ?? 0;
        local.heldPowerUp = sb.heldPowerUp;
        local.nitroTimer = sb.nitroTimer;
        local.shieldTimer = sb.shieldTimer;
        local.spinOutTimer = sb.spinOutTimer;
        local.hitFlashTimer = sb.hitFlashTimer;
        local.impactYawRate = sb.impactYawRate ?? 0;
        local.impactRecovery = sb.impactRecovery ?? 0;
        local.finished = sb.finished;
        local.finishTime = sb.finishTime;
        local.rank = sb.rank;
      }

      if (state.events.length > 0) {
        emitSimEvents(state.events);
      }
    };

    rebuildWorld(false);

    // Input Tracking
    const heldKeys = new Set<string>();
    const padSlots: (number | null)[] = [null, null];
    const padItems = [false, false];
    let padStates: (PadInput | null)[] = [null, null];
    let gamepadMenuHeld = false;

    const pollGamepads = (split: boolean) => {
      const gamepads = navigator.getGamepads?.() ?? [];
      for (const pad of gamepads) {
        if (!pad?.connected || pad.mapping !== 'standard' || padSlots.includes(pad.index)) continue;
        const empty = padSlots.indexOf(null);
        if (empty !== -1) padSlots[empty] = pad.index;
      }
      const active = document.hasFocus() && !document.hidden;
      let held = false;
      padStates = padSlots.map((slot, player) => {
        const state = slot === null ? null : readStandardPad(gamepads[slot] ?? undefined, padItems[player]);
        padItems[player] = state?.itemHeld ?? false;
        if (state && (player === 0 || split)) {
          held ||= state.menuHeld;
          if (active) return state;
        }
        return null;
      });
      const pressed = active && held && !gamepadMenuHeld;
      gamepadMenuHeld = held;
      return pressed;
    };
    let p1ItemJustPressed = false;
    let p2ItemJustPressed = false;
    const touchState = { throttle: 0, steer: 0, boost: false, handbrake: false };

    const clearInputs = () => {
      heldKeys.clear();
      p1ItemJustPressed = false;
      p2ItemJustPressed = false;
      touchState.throttle = 0;
      touchState.steer = 0;
      touchState.boost = false;
      touchState.handbrake = false;
      if (propsRef.current.mode === 'online' && propsRef.current.phase === 'playing') {
        propsRef.current.onSendOnlineInput({ throttle: 0, steer: 0, boost: false, useItemJustPressed: false });
      }
    };

    const setPhase = (next: GamePhase) => {
      document.body.dataset.state = next;
      propsRef.current.onPhaseChange(next);
    };

    const startRace = (opts?: { skipCountdown?: boolean }) => {
      sound.unlock();
      clearInputs();
      pendingOnlineStates = [];
      rebuildWorld(opts?.skipCountdown ?? false);
      if (sim.mode === 'timeTrial') {
        trialRecord = loadTimeTrial(sim.trackId, sim.distanceKm);
        trialResult = { personalBest: trialRecord?.time ?? null, isNewBest: false, saved: false };
        trialRecorder = new TimeTrialRecorder();
        trialRecorder.capture(0, sim.buggies[0]);
        if (trialRecord && trialRecord.frames.length > 1) {
          const car = buggyVisuals[0];
          ghost = new THREE.Group();
          for (const part of car.root.children) {
            if (part !== car.contactShadow && part !== car.shieldMesh) ghost.add(part.clone(true));
          }
          ghost.traverse((part) => {
            if (part instanceof THREE.Mesh) {
              part.material = ghostMaterial;
              part.castShadow = false;
              part.receiveShadow = false;
            }
          });
          ghost.visible = false;
          scene.add(ghost);
        }
      }
      setPhase('playing');
      propsRef.current.onHudUpdate(snapshot(sim, 'playing'));
      if (document.activeElement instanceof HTMLElement) {
        document.activeElement.blur();
      }
      renderer.domElement.focus();
    };

    const startOnlineRace = (
      simConfig: ServerSimConfig,
      initialState: ServerSimState,
      localHumanIndex: number,
    ) => {
      sound.unlock();
      clearInputs();
      pendingOnlineStates = [];
      localOnlineHumanIndex = localHumanIndex;

      const humanSlots = simConfig.buggies
        .filter((b) => b.isHuman)
        .map((b) => ({
          id: b.id,
          label: b.label,
          humanIndex: b.humanIndex,
          config: b.config,
        }));

      sim = createRaceSimulation({
        trackId: simConfig.trackId,
        distanceKm: simConfig.distanceKm,
        mode: 'online',
        p1Config: simConfig.buggies[0]?.config ?? propsRef.current.p1Config,
        humanSlots,
        maxOpponents: Math.max(1, Math.min(5, simConfig.buggies.length - 1)),
        fillWithAi: true,
      });

      // Align exact buggy metadata from server config
      for (let i = 0; i < simConfig.buggies.length && i < sim.buggies.length; i++) {
        const sb = simConfig.buggies[i];
        sim.buggies[i].id = sb.id;
        sim.buggies[i].label = sb.label;
        sim.buggies[i].isHuman = sb.isHuman;
        sim.buggies[i].humanIndex = sb.humanIndex;
        sim.buggies[i].config = sb.config;
        sim.buggies[i].stats = computeBuggyStats(sb.config);
      }

      setupSceneForSim(sim);
      applyServerStateToSim(initialState, true);
      snapCameras(localHumanIndex, localHumanIndex);

      if (!isSoftwareGl) {
        renderer.compile(scene, cam1);
      }

      setPhase('playing');
      propsRef.current.onHudUpdate(buildHudSnapshot(sim, 'playing', localOnlineHumanIndex));
      if (document.activeElement instanceof HTMLElement) {
        document.activeElement.blur();
      }
      renderer.domElement.focus();
    };

    const pushOnlineState = (state: ServerSimState) => {
      pendingOnlineStates.push(state);
    };

    const restartRace = () => {
      startRace({ skipCountdown: false });
    };

    const pauseRace = () => {
      if (propsRef.current.phase !== 'playing') return;
      clearInputs();
      sound.setEngineActive(false, 0, false);
      setPhase('paused');
      propsRef.current.onHudUpdate(
        snapshot(
          sim,
          'paused',
          propsRef.current.mode === 'online' ? localOnlineHumanIndex : undefined,
        ),
      );
    };

    const resumeRace = () => {
      if (propsRef.current.phase !== 'paused') return;
      sound.unlock();
      clearInputs();
      setPhase('playing');
      propsRef.current.onHudUpdate(
        snapshot(
          sim,
          'playing',
          propsRef.current.mode === 'online' ? localOnlineHumanIndex : undefined,
        ),
      );
      renderer.domElement.focus();
    };

    const returnToTitle = () => {
      clearInputs();
      pendingOnlineStates = [];
      sound.setEngineActive(false, 0, false);
      rebuildWorld(false);
      setPhase('title');
      propsRef.current.onHudUpdate(buildHudSnapshot(sim, 'title'));
    };

    const toggleMute = () => {
      sound.unlock();
      const nextMuted = sound.toggleMute();
      propsRef.current.onMuteChange(nextMuted);
      return nextMuted;
    };

    const setTouchInput = (partial: {
      throttle?: number;
      steer?: number;
      boost?: boolean;
      handbrake?: boolean;
      triggerItem?: boolean;
    }) => {
      if (partial.throttle !== undefined) touchState.throttle = partial.throttle;
      if (partial.steer !== undefined) touchState.steer = partial.steer;
      if (partial.boost !== undefined) touchState.boost = partial.boost;
      if (partial.handbrake !== undefined) touchState.handbrake = partial.handbrake;
      if (partial.triggerItem) p1ItemJustPressed = true;
    };

    actionsRef.current = {
      startRace,
      startOnlineRace,
      pushOnlineState,
      restartRace,
      pauseRace,
      resumeRace,
      returnToTitle,
      toggleMute,
      setTouchInput,
    };

    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isTyping = target?.closest('input, textarea, select, [contenteditable=true]');
      if (isTyping) return;

      const code = e.code;
      if (e.repeat && ['Enter', 'Space', 'Escape', 'KeyP', 'KeyM', 'KeyR', 'KeyC'].includes(code)) {
        e.preventDefault();
        return;
      }
      const currentPhase = propsRef.current.phase;

      if (currentPhase === 'title') {
        if (
          !propsRef.current.titleInputBlocked &&
          !target?.closest('button, a, [role=button]') &&
          propsRef.current.mode !== 'online' &&
          (code === 'Enter' || code === 'Space')
        ) {
          e.preventDefault();
          startRace();
        }
        return;
      }

      if (code === 'Escape' || code === 'KeyP') {
        e.preventDefault();
        if (currentPhase === 'playing') pauseRace();
        else if (currentPhase === 'paused') resumeRace();
        return;
      }

      if (code === 'KeyM') {
        e.preventDefault();
        toggleMute();
        return;
      }

      if (
        code === 'KeyR' &&
        propsRef.current.mode !== 'online' &&
        (currentPhase === 'playing' || currentPhase === 'paused')
      ) {
        e.preventDefault();
        restartRace();
        return;
      }

      if (currentPhase !== 'playing') return;
      if (code === 'KeyC') {
        e.preventDefault();
        propsRef.current.onToggleCamera();
        return;
      }

      if (
        code === 'Space' ||
        code === 'ArrowUp' ||
        code === 'ArrowDown' ||
        code === 'ArrowLeft' ||
        code === 'ArrowRight'
      ) {
        e.preventDefault();
      }

      if (!e.repeat && !heldKeys.has(code)) {
        if (code === 'Space' || code === 'KeyF') p1ItemJustPressed = true;
        if (code === 'Enter' || code === 'Period' || code === 'Numpad0') p2ItemJustPressed = true;
      }
      heldKeys.add(code);
    };

    const onKeyUp = (e: KeyboardEvent) => {
      heldKeys.delete(e.code);
    };

    const onVisibilityChange = () => {
      if (document.hidden) clearInputs();
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', clearInputs);
    document.addEventListener('visibilitychange', onVisibilityChange);

    let viewportW = container.clientWidth || window.innerWidth;
    let viewportH = container.clientHeight || window.innerHeight;
    renderer.setSize(viewportW, viewportH, false);

    const resizeObserver = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const { width, height } = entry.contentRect;
        if (width > 0 && height > 0) {
          viewportW = Math.floor(width);
          viewportH = Math.floor(height);
          renderer.setSize(viewportW, viewportH, false);
        }
      }
    });
    resizeObserver.observe(container);

    const onContextLost = (ev: Event) => {
      ev.preventDefault();
    };
    renderer.domElement.addEventListener('webglcontextlost', onContextLost);

    const readHumanInputs = (md: PlayMode): [PlayerControlInput, PlayerControlInput] => {
      const singleDevice = md !== 'splitscreen';
      const keyThrottle =
        (heldKeys.has('KeyW') || (singleDevice && heldKeys.has('ArrowUp')) ? 1 : 0) -
        (heldKeys.has('KeyS') || (singleDevice && heldKeys.has('ArrowDown')) ? 1 : 0);
      const keySteer =
        (heldKeys.has('KeyA') || (singleDevice && heldKeys.has('ArrowLeft')) ? 1 : 0) -
        (heldKeys.has('KeyD') || (singleDevice && heldKeys.has('ArrowRight')) ? 1 : 0);
      const [pad1, pad2] = padStates;
      const p1Throttle = keyThrottle || touchState.throttle || pad1?.throttle || 0;
      const p1Steer = keySteer || touchState.steer || pad1?.steer || 0;
      const p1Boost = heldKeys.has('ShiftLeft') || (singleDevice && heldKeys.has('ShiftRight')) || heldKeys.has('KeyE') || touchState.boost || Boolean(pad1?.boost);

      const p2Throttle = (heldKeys.has('ArrowUp') ? 1 : 0) - (heldKeys.has('ArrowDown') ? 1 : 0);
      const p2Steer = (heldKeys.has('ArrowLeft') ? 1 : 0) - (heldKeys.has('ArrowRight') ? 1 : 0);
      const p2Boost = heldKeys.has('Slash') || heldKeys.has('ShiftRight');

      const p1Item = p1ItemJustPressed || Boolean(pad1?.useItemJustPressed);
      const p2Item = p2ItemJustPressed || Boolean(pad2?.useItemJustPressed);
      p1ItemJustPressed = false;
      p2ItemJustPressed = false;

      return [
        { throttle: p1Throttle, steer: p1Steer, boost: p1Boost, useItemJustPressed: p1Item,
          handbrake: heldKeys.has('KeyX') || touchState.handbrake || Boolean(pad1?.handbrake) },
        { throttle: p2Throttle || pad2?.throttle || 0, steer: p2Steer || pad2?.steer || 0,
          boost: p2Boost || Boolean(pad2?.boost), useItemJustPressed: p2Item,
          handbrake: heldKeys.has('ControlRight') || Boolean(pad2?.handbrake) },
      ];
    };

    let frameId = 0;
    let disposed = false;
    let lastTime = performance.now();
    let elapsedTotal = 0;
    let hudSyncAccum = 0;
    let onlineInputAccum = 0;
    let lastSentInputKey = '';
    let onlinePredictionTime = 0;

    function afterDraw(cb: () => void) {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (disposed) return;
        const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    }

    const updateCameraFollow = (
      cam: THREE.PerspectiveCamera,
      camIdx: number,
      buggyIdx: number,
      dt: number,
      trauma: number,
    ) => {
      const buggy = sim.buggies[buggyIdx] ?? sim.buggies[0];
      if (!buggy) return;
      const state = camStates[camIdx];
      const hood = propsRef.current.hoodCamera;
      let heading = buggy.yaw;
      if (!hood && !reducedMotion.matches && buggy.driftMeters > 0) {
        const difference = Math.atan2(-buggy.vx, -buggy.vz) - buggy.yaw;
        const travelOffset = Math.atan2(Math.sin(difference), Math.cos(difference));
        heading += Math.max(-0.28, Math.min(0.28, travelOffset * 0.42));
      }
      const fx = -Math.sin(heading);
      const fz = -Math.cos(heading);

      const speedNorm = Math.min(1.2, Math.abs(buggy.speed) / buggy.stats.topSpeed);
      const dist = hood ? -0.72 : 8.4 + speedNorm * 1.4;
      const height = hood ? 1.42 : 3.6 + speedNorm * 0.4;
      const lookDistance = hood ? 18 : 11;
      const lookHeight = hood ? 0.42 + Math.sin(-buggy.pitch) * 5.5 : 1.35;

      _camPos.set(buggy.x - fx * dist, buggy.y + height, buggy.z - fz * dist);
      _camLook.set(buggy.x + fx * lookDistance, buggy.y + lookHeight, buggy.z + fz * lookDistance);

      if (state.hood !== hood) {
        state.pos.copy(_camPos);
        state.look.copy(_camLook);
        state.hood = hood;
      } else {
        state.pos.lerp(_camPos, 1 - Math.exp(-(hood ? 22 : 8.5) * dt));
        state.look.lerp(_camLook, 1 - Math.exp(-(hood ? 25 : 12) * dt));
      }

      const targetFov = reducedMotion.matches ? (hood ? 70 : 62) :
        buggy.nitroTimer > 0 ? 77 : buggy.isBoosting ? 73 : (hood ? 68 : 59) + speedNorm * (hood ? 3 : 8);
      state.fov += (targetFov - state.fov) * (1 - Math.exp(-6 * dt));
      if (Math.abs(cam.fov - state.fov) > 0.05) {
        cam.fov = state.fov;
        cam.updateProjectionMatrix();
      }

      const shake = reducedMotion.matches ? 0 : trauma * trauma * (hood ? 0.20 : 0.48);
      const sx = shake > 0.002 ? (Math.random() - 0.5) * shake : 0;
      const sy = shake > 0.002 ? (Math.random() - 0.5) * shake : 0;

      cam.position.set(state.pos.x + sx, state.pos.y + sy, state.pos.z);
      cam.lookAt(state.look);
    };

    const emitTireEffects = (dt: number) => {
      const track = TRACKS[sim.trackId];
      const paved = track.biome === 'urban' || track.biome === 'coast';
      for (const car of sim.buggies) {
        if (!car.grounded || Math.abs(car.speed) < 9 || car.finished) {
          previousTracks.delete(car.id);
          continue;
        }
        const sin = Math.sin(car.yaw);
        const cos = Math.cos(car.yaw);
        const slip = Math.abs(car.vx * cos - car.vz * sin);
        const slide = track.biome === 'urban' ? Math.abs(car.driftAngle) >= 11 : slip > 3.2;
        const dusty = !paved || Math.abs(car.lateralOffset) > track.halfWidth;
        const spray = track.biome === 'urban' && car.speed > 18;
        if ((slide || car.isBraking) && Math.abs(car.lateralOffset) < track.halfWidth - 1) {
          let previous = previousTracks.get(car.id);
          const initial = !previous;
          if (!previous) {
            previous = [new THREE.Vector3(), new THREE.Vector3()];
            previousTracks.set(car.id, previous);
          }
          for (let i = 0; i < 2; i++) {
            const wheel = (i === 0 ? -1 : 1) * 0.88;
            const x = car.x + sin * 1.21 + cos * wheel;
            const z = car.z + cos * 1.21 - sin * wheel;
            const { groundY } = groundHeightAt(sim.trackId, x, z, sim.ramps, sim.lengthMeters);
            tirePoint.set(x, groundY + 0.045, z);
            if (!initial && previous[i].distanceToSquared(tirePoint) < 0.055) continue;
            if (!initial) skidMarks.draw(previous[i], tirePoint, elapsedTotal, slide ? 0.23 : 0.17);
            previous[i].copy(tirePoint);
          }
        } else {
          previousTracks.delete(car.id);
        }
        if (!dusty && !slide && !spray) continue;
        const rate = slide ? 26 : spray ? 20 : 12;
        if (Math.random() > 1 - Math.exp(-rate * dt)) continue;
        const color = spray ? '#a5bac9' : !dusty ? '#a1a5a7' : track.shoulderColor;
        const side = Math.random() < 0.5 ? -1 : 1;
        particles.emit(
          car.x + sin * 1.35 + cos * side * 0.91, car.y + 0.13,
          car.z + cos * 1.35 - sin * side * 0.91,
          -car.vx * 0.13 + cos * side * (slide ? 3.6 : 1.3),
          spray ? 0.8 : slide ? 1.4 : 0.6,
          -car.vz * 0.13 - sin * side * (slide ? 3.6 : 1.3),
          color, spray ? 0.38 : slide ? 0.64 : 0.55, spray ? 0.24 : 0.58,
        );
      }
    };

    const tick = () => {
      if (disposed) return;
      applyGraphics();
      const now = performance.now();
      const rawDt = Math.max(0.001, (now - lastTime) / 1000);
      lastTime = now;
      const dt = Math.min(rawDt, 0.05);
      elapsedTotal += dt;

      const {
        mode: curMode,
        trackId: curTrack,
        distanceKm: curDist,
        maxOpponents: curMaxOpp,
        p1Config: c1,
        p2Config: c2,
        garageOpen: gOpen,
      } = propsRef.current;

      let curPhase = propsRef.current.phase;
      if (pollGamepads(curMode === 'splitscreen')) {
        if (curPhase === 'playing') {
          pauseRace();
          curPhase = 'paused';
        } else if (curPhase === 'paused') {
          resumeRace();
          curPhase = 'playing';
        }
      }

      if (curPhase === 'title') {
        const wantedKey = `${curTrack}|${curDist}|${curMode}|${curMaxOpp}|${JSON.stringify(c1)}|${JSON.stringify(c2)}`;
        if (wantedKey !== activeWorldKey) {
          rebuildWorld(false);
        }
      }

      let hadEvents = false;

      if (curMode === 'online' && (curPhase === 'playing' || curPhase === 'paused')) {
        // Send local input to authoritative server
        if (curPhase === 'playing') {
          const [localInput] = readHumanInputs('online');
          const key = `${localInput.throttle}|${localInput.steer}|${localInput.boost}|${localInput.handbrake}`;
          onlineInputAccum += dt;
          if (localInput.useItemJustPressed || key !== lastSentInputKey || onlineInputAccum >= 0.05) {
            onlineInputAccum = 0;
            lastSentInputKey = key;
            propsRef.current.onSendOnlineInput(localInput);
          }
        }

        // Smooth dead-reckoning between server ticks
        if (!sim.allFinished && sim.countdownTimer <= 0) {
          const predictionStep = Math.min(dt, Math.max(0, 0.1 - onlinePredictionTime));
          onlinePredictionTime += predictionStep;
          for (const b of sim.buggies) {
            if (!b.finished) {
              b.x += b.vx * predictionStep;
              if (!b.grounded) b.y += b.vy * predictionStep;
              b.z += b.vz * predictionStep;
              b.wheelSpin += b.speed * predictionStep / 0.39;
            }
          }
        }

        // Apply authoritative server state snapshots
        if (pendingOnlineStates.length > 0) {
          onlinePredictionTime = 0;
          const states = pendingOnlineStates;
          pendingOnlineStates = [];
          for (const st of states) {
            if (st.events.length > 0) hadEvents = true;
            applyServerStateToSim(st, false);
          }
        }

        const localBuggy =
          sim.buggies.find((b) => b.humanIndex === localOnlineHumanIndex) ?? sim.buggies[0];
        if (curPhase === 'playing' && localBuggy && !sim.allFinished) {
          const ratio = Math.abs(localBuggy.speed) / Math.max(1, localBuggy.stats.topSpeed);
          const slip = TRACKS[sim.trackId].biome === 'urban' && !localBuggy.driftAngle ? 0 : localBuggy.grounded ? Math.abs(localBuggy.vx * Math.cos(localBuggy.yaw) - localBuggy.vz * Math.sin(localBuggy.yaw)) : 0;
          sound.setEngineActive(sim.countdownTimer <= 0, ratio, localBuggy.isBoosting, slip);
        } else {
          sound.setEngineActive(false, 0, false);
        }

        if (sim.allFinished) {
          sound.setEngineActive(false, 0, false);
          setPhase('gameover');
          propsRef.current.onHudUpdate(buildHudSnapshot(sim, 'gameover', localOnlineHumanIndex));
        }
      } else if (curPhase === 'playing') {
        const inputs = readHumanInputs(curMode);
        const elapsed = Math.min(rawDt, 0.25);
        const steps = Math.ceil(elapsed / 0.025);
        for (let step = 0; step < steps && !sim.allFinished; step++) {
          stepRaceSimulation(sim, elapsed / steps, inputs);
          if (trialRecorder && sim.countdownTimer === 0) {
            const car = sim.buggies[0];
            const time = car.finishTime ?? sim.elapsedTime;
            trialRecorder.capture(time, car, car.finished);
            const index = trialRecorder.captureProgress(time, car.s, sim.lengthMeters);
            if (index !== null && trialResult) {
              const split = trialRecorder.getSplit(index)!;
              const previous = trialRecord?.splits?.[index - 1];
              trialResult = { ...trialResult, sector: { index, time: split,
                delta: previous === undefined ? null : split - previous, shownAt: time } };
            }
          }
          if (sim.events.length > 0) {
            hadEvents = true;
            emitSimEvents(sim.events);
          }
          for (const input of inputs) input.useItemJustPressed = false;
        }

        const p1 = sim.buggies[0];
        const p2 = curMode === 'splitscreen' && sim.buggies[1] ? sim.buggies[1] : p1;
        const avgRatio =
          (Math.abs(p1.speed) / p1.stats.topSpeed + Math.abs(p2.speed) / p2.stats.topSpeed) * 0.5;
        const slip = TRACKS[sim.trackId].biome === 'urban' && !p1.driftAngle ? 0 : p1.grounded ? Math.abs(p1.vx * Math.cos(p1.yaw) - p1.vz * Math.sin(p1.yaw)) : 0;
        sound.setEngineActive(sim.countdownTimer <= 0, avgRatio, p1.isBoosting || p2.isBoosting, slip);

        if (sim.allFinished) {
          if (sim.driftAttack && sim.driftAttack.score > driftBest) {
            const score = sim.driftAttack.score;
            driftRecord = { newBest: true, saved: saveDriftBest(sim.trackId, sim.distanceKm, score) };
            driftBest = score;
          }
          if (trialRecorder && p1.finishTime !== null && (!trialRecord || p1.finishTime < trialRecord.time)) {
            const saved = saveTimeTrial(sim.trackId, sim.distanceKm, trialRecorder.finish(p1.finishTime));
            trialResult = { personalBest: p1.finishTime, isNewBest: true, saved };
          }
          sound.setEngineActive(false, 0, false);
          setPhase('gameover');
          propsRef.current.onHudUpdate(snapshot(sim, 'gameover'));
        }
      } else {
        sound.setEngineActive(false, 0, false);
      }

      if (ghost && trialRecord) {
        const frame = sampleGhost(trialRecord, sim.elapsedTime);
        const car = sim.buggies[0];
        ghost.visible = Boolean(frame && sim.countdownTimer === 0 && !sim.allFinished &&
          Math.hypot(car.x - frame[1], car.z - frame[3]) > 1.7);
        if (frame && ghost.visible) {
          ghost.position.set(frame[1], frame[2], frame[3]);
          ghost.rotation.y = frame[4];
        }
      }

      // Sync buggy meshes & track dynamic entities
      for (let i = 0; i < sim.buggies.length; i++) {
        const b = sim.buggies[i];
        const bv = buggyVisuals[i];
        if (bv) {
          bv.root.visible = curPhase !== 'title' || !gOpen || i === 0;
          if (!bv.root.visible) continue;
          const { groundY, bank } = groundHeightAt(sim.trackId, b.x, b.z, sim.ramps, sim.lengthMeters);
          syncBuggyVisual(bv, b, groundY, bank, elapsedTotal);
        }
      }
      if (curPhase === 'playing' && !sim.allFinished && sim.countdownTimer === 0) emitTireEffects(dt);
      trackHandle?.syncDynamicEntities(sim, elapsedTotal);
      particles.update(dt);
      skidMarks.update(elapsedTotal);

      const lead =
        curMode === 'online'
          ? sim.buggies.find((b) => b.humanIndex === localOnlineHumanIndex) ?? sim.buggies[0]
          : sim.buggies[0];
      if (lead && sunLight.castShadow) {
        sunLight.position.set(lead.x + 42, lead.y + 72, lead.z + 32);
        sunLight.target.position.set(lead.x, lead.y, lead.z - 15);
      }

      headlights.forEach((light, index) => {
        const car = index === 0 ? lead : curMode === 'splitscreen' ? sim.buggies[1] : undefined;
        light.visible = Boolean(car && TRACKS[sim.trackId].biome === 'urban' && curPhase !== 'title');
        if (!light.visible || !car) return;
        const fx = -Math.sin(car.yaw);
        const fz = -Math.cos(car.yaw);
        light.position.set(car.x + fx * 1.8, car.y + 0.72, car.z + fz * 1.8);
        const targetX = car.x + fx * 22;
        const targetZ = car.z + fz * 22;
        const { groundY } = groundHeightAt(sim.trackId, targetX, targetZ, sim.ramps, sim.lengthMeters);
        light.target.position.set(targetX, groundY + 0.22, targetZ);
      });

      dockLights.forEach((light, index) => {
        light.visible = Boolean(lead && TRACKS[sim.trackId].biome === 'urban');
        if (!lead || !light.visible) return;
        const start = sim.trackId === 'manhattan' ? 16 : 18;
        const spacing = sim.trackId === 'manhattan' ? 32 : 39;
        const lamp = Math.max(0, Math.floor((lead.s - start) / spacing)) + index;
        const side = lamp % 2 === 0 ? -1 : 1;
        const point = trackToWorld(sim.trackId, start + lamp * spacing, side * (TRACKS[sim.trackId].halfWidth + 1.75), sim.lengthMeters);
        light.position.set(point.x, point.y + 6.15, point.z);
        light.color.set(lamp % 4 < 2 ? '#ffc58a' : '#7ac4ff');
      });

      // Render Viewport(s)
      if (curPhase === 'title') {
        renderer.setScissorTest(false);
        renderer.setViewport(0, 0, viewportW, viewportH);
        const targetAspect = viewportW / Math.max(1, viewportH);
        if (Math.abs(cam1.aspect - targetAspect) > 0.01) {
          cam1.aspect = targetAspect;
          cam1.fov = 52;
          cam1.updateProjectionMatrix();
        }

        if (gOpen) {
          const b0 = sim.buggies[0];
          const x = b0?.x ?? 0;
          const y = b0?.y ?? 0;
          const z = b0?.z ?? -4;
          const angle = 0.51 + Math.sin(elapsedTotal * 0.55) * 0.14;
          cam1.position.set(x + Math.sin(angle) * 6.4, y + 2.35, z - Math.cos(angle) * 6.4);
          cam1.lookAt(x + (viewportW > 700 ? 1.4 : 0), y + 0.74, z);
        } else {
          const b0 = sim.buggies[0];
          const gx = b0 ? b0.x : 0;
          const gy = b0 ? b0.y : 0;
          const gz = b0 ? b0.z : -4;
          const orbit = Math.sin(elapsedTotal * 0.22) * 0.35;
          cam1.position.set(
            gx + Math.sin(orbit) * 7 + 5.5,
            gy + 4.4 + Math.sin(elapsedTotal * 0.4) * 0.35,
            gz + 10.5,
          );
          cam1.lookAt(gx - 2.2, gy + 1.8, gz - 18);
        }
        renderer.render(scene, cam1);
      } else if (curMode === 'splitscreen') {
        const halfH = Math.max(1, Math.floor(viewportH / 2));
        const splitAspect = viewportW / halfH;
        if (Math.abs(cam1.aspect - splitAspect) > 0.01) {
          cam1.aspect = splitAspect;
          cam1.updateProjectionMatrix();
        }
        if (Math.abs(cam2.aspect - splitAspect) > 0.01) {
          cam2.aspect = splitAspect;
          cam2.updateProjectionMatrix();
        }

        updateCameraFollow(cam1, 0, 0, dt, sim.cameraTrauma[0] ?? 0);
        updateCameraFollow(cam2, 1, 1, dt, sim.cameraTrauma[1] ?? 0);

        renderer.setScissorTest(true);

        renderer.setViewport(0, viewportH - halfH, viewportW, halfH);
        renderer.setScissor(0, viewportH - halfH, viewportW, halfH);
        renderer.render(scene, cam1);

        renderer.setViewport(0, 0, viewportW, halfH);
        renderer.setScissor(0, 0, viewportW, halfH);
        renderer.render(scene, cam2);

        renderer.setScissorTest(false);
      } else {
        renderer.setScissorTest(false);
        renderer.setViewport(0, 0, viewportW, viewportH);
        const fullAspect = viewportW / Math.max(1, viewportH);
        if (Math.abs(cam1.aspect - fullAspect) > 0.01) {
          cam1.aspect = fullAspect;
          cam1.updateProjectionMatrix();
        }
        const followIdx =
          curMode === 'online'
            ? Math.max(
                0,
                sim.buggies.findIndex((b) => b.humanIndex === localOnlineHumanIndex),
              )
            : 0;
        const trauma =
          curMode === 'online'
            ? (sim.cameraTrauma[localOnlineHumanIndex] ?? 0)
            : (sim.cameraTrauma[0] ?? 0);
        updateCameraFollow(cam1, 0, followIdx, dt, trauma);
        renderer.render(scene, cam1);
      }

      // Throttled HUD snapshot push (~12Hz)
      hudSyncAccum += dt;
      if (hudSyncAccum >= 0.08 || hadEvents) {
        hudSyncAccum = 0;
        if (!sim.allFinished && (curPhase === 'playing' || (curMode === 'online' && curPhase === 'paused'))) {
          propsRef.current.onHudUpdate(
            snapshot(
              sim,
              curPhase,
              curMode === 'online' ? localOnlineHumanIndex : undefined,
            ),
          );
        }
      }

      if (isSoftwareGl) {
        afterDraw(tick);
      } else {
        frameId = requestAnimationFrame(tick);
      }
    };

    if (isSoftwareGl) {
      afterDraw(tick);
    } else {
      frameId = requestAnimationFrame(tick);
    }

    const params = new URLSearchParams(window.location.search);
    if (params.get('autostart') === '1') {
      setTimeout(() => {
        if (!disposed) startRace({ skipCountdown: true });
      }, 60);
    } else {
      document.body.dataset.state = 'title';
      propsRef.current.onHudUpdate(buildHudSnapshot(sim, 'title'));
    }

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      sound.dispose();
      particles.dispose();
      skidMarks.dispose();
      if (trackHandle) trackHandle.dispose();
      for (const bv of buggyVisuals) bv.dispose();
      resizeObserver.disconnect();
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', clearInputs);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      skyTexture.dispose();
      clearGhost();
      ghostMaterial.dispose();
      environmentTarget.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, [actionsRef]);

  return (
    <div
      ref={mountRef}
      data-testid="game-viewport"
      className="fixed inset-0 w-full h-full overflow-hidden bg-[#0d1017]"
    />
  );
};
