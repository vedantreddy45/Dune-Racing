import { AI_DIFFICULTIES, CHASSIS_OPTIONS, GRAPHICS_QUALITIES, RIG_OPTIONS, TIRE_OPTIONS } from './types.ts';
import type { AiDifficulty, BuggyConfig, GraphicsQuality } from './types.ts';

const DRIVER_PREFIX = 'dune-racing:driver:v1:';
const MUTE_KEY = 'dune-racing:muted';
const CAMERA_KEY = 'dune-racing:camera';
const AI_KEY = 'dune-racing:ai';
const GRAPHICS_KEY = 'dune-racing:graphics';

function getPreference(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function setPreference(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Keep the current session usable when browser storage is unavailable.
  }
}

export function loadDriver(slot: 1 | 2, defaults: BuggyConfig): BuggyConfig {
  const entry = getPreference(DRIVER_PREFIX + slot);
  if (!entry) return defaults;
  try {
    const saved = JSON.parse(entry) as Partial<BuggyConfig>;
    const color = (value: unknown, fallback: string) =>
      typeof value === 'string' && /^#[a-f0-9]{6}$/i.test(value) ? value : fallback;
    return {
      name: typeof saved.name === 'string' ? saved.name.slice(0, 20) : defaults.name,
      colorHex: color(saved.colorHex, defaults.colorHex),
      accentHex: color(saved.accentHex, defaults.accentHex),
      chassis: CHASSIS_OPTIONS.find((option) => option.id === saved.chassis)?.id ?? defaults.chassis,
      tires: TIRE_OPTIONS.find((option) => option.id === saved.tires)?.id ?? defaults.tires,
      rig: RIG_OPTIONS.find((option) => option.id === saved.rig)?.id ?? defaults.rig,
    };
  } catch {
    return defaults;
  }
}

export function saveDriver(slot: 1 | 2, driver: BuggyConfig): void {
  setPreference(DRIVER_PREFIX + slot, JSON.stringify(driver));
}

export function loadMuted(): boolean {
  return getPreference(MUTE_KEY) === '1';
}

export function saveMuted(muted: boolean): void {
  setPreference(MUTE_KEY, muted ? '1' : '0');
}

export function loadGraphicsQuality(): GraphicsQuality {
  const saved = getPreference(GRAPHICS_KEY);
  return GRAPHICS_QUALITIES.find((value) => value === saved) ?? 'auto';
}

export function saveGraphicsQuality(quality: GraphicsQuality): void {
  setPreference(GRAPHICS_KEY, quality);
}

export function loadAiDifficulty(): AiDifficulty {
  const saved = getPreference(AI_KEY);
  return AI_DIFFICULTIES.find((value) => value === saved) ?? 'club';
}

export function saveAiDifficulty(difficulty: AiDifficulty): void {
  setPreference(AI_KEY, difficulty);
}

export function loadHoodCamera(): boolean {
  return getPreference(CAMERA_KEY) === 'hood';
}

export function saveHoodCamera(enabled: boolean): void {
  setPreference(CAMERA_KEY, enabled ? 'hood' : 'chase');
}
