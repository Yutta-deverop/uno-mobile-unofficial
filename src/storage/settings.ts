import type { BotLevel } from '@/game';

export interface Settings {
  name: string;
  sound: boolean;
  haptics: boolean;
  reduceMotion: boolean;
  botLevel: BotLevel;
  botCount: number;
  targetScore: number;
  installHintDismissed: boolean;
}

export const SETTINGS_KEY = 'uno:settings:v1';

export const DEFAULT_SETTINGS: Settings = {
  name: 'ゲスト',
  sound: true,
  haptics: true,
  reduceMotion: false,
  botLevel: 'normal',
  botCount: 2,
  targetScore: 500,
  installHintDismissed: false,
};

const BOT_LEVELS: readonly BotLevel[] = ['easy', 'normal', 'hard'];
const TARGET_SCORES = [100, 300, 500] as const;

function isBotLevel(value: unknown): value is BotLevel {
  return typeof value === 'string' && (BOT_LEVELS as readonly string[]).includes(value);
}

function clampInteger(value: unknown, min: number, max: number, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, Math.round(value)));
}

function normalizeName(value: unknown): string {
  if (typeof value !== 'string') return DEFAULT_SETTINGS.name;
  const trimmed = value.trim().slice(0, 12);
  return trimmed || DEFAULT_SETTINGS.name;
}

function sanitize(raw: Partial<Settings> | null | undefined): Settings {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_SETTINGS };
  return {
    name: normalizeName(raw.name),
    sound: typeof raw.sound === 'boolean' ? raw.sound : DEFAULT_SETTINGS.sound,
    haptics: typeof raw.haptics === 'boolean' ? raw.haptics : DEFAULT_SETTINGS.haptics,
    reduceMotion:
      typeof raw.reduceMotion === 'boolean' ? raw.reduceMotion : DEFAULT_SETTINGS.reduceMotion,
    botLevel: isBotLevel(raw.botLevel) ? raw.botLevel : DEFAULT_SETTINGS.botLevel,
    botCount: clampInteger(raw.botCount, 1, 3, DEFAULT_SETTINGS.botCount),
    targetScore:
      typeof raw.targetScore === 'number' &&
      (TARGET_SCORES as readonly number[]).includes(raw.targetScore)
        ? raw.targetScore
        : DEFAULT_SETTINGS.targetScore,
    installHintDismissed:
      typeof raw.installHintDismissed === 'boolean'
        ? raw.installHintDismissed
        : DEFAULT_SETTINGS.installHintDismissed,
  };
}

/** Reflect the manual reduced-motion setting on the root element. */
export function applyReduceMotion(reduceMotion: boolean): void {
  try {
    document.documentElement.dataset.reduceMotion = reduceMotion ? 'true' : 'false';
  } catch {
    // document unavailable (SSR / tests)
  }
}

export function loadSettings(): Settings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return { ...DEFAULT_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<Settings> | null;
    return sanitize(parsed);
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(partial: Partial<Settings>): Settings {
  const next = sanitize({ ...loadSettings(), ...partial });
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(next));
  } catch {
    // storage unavailable (private mode / quota)
  }
  applyReduceMotion(next.reduceMotion);
  return next;
}

export function resetSettings(): Settings {
  const next = { ...DEFAULT_SETTINGS };
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(next));
  } catch {
    // ignore
  }
  applyReduceMotion(next.reduceMotion);
  return next;
}
