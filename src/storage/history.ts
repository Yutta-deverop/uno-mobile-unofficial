export type HistoryMode = 'bot' | 'online';

export interface MatchOpponent {
  name: string;
  isBot: boolean;
}

export interface MatchScore {
  name: string;
  score: number;
  /** Stable player id when known (disambiguates duplicate names). */
  playerId?: string;
}

export interface MatchRecord {
  id: string;
  playedAt: number;
  mode: HistoryMode;
  playerName: string;
  opponents: MatchOpponent[];
  rounds: number;
  finalScores: MatchScore[];
  winnerName: string;
  /** You / winner stable ids when known (older records fall back to names). */
  playerId?: string;
  winnerId?: string;
  durationSec: number;
  reachedTarget: boolean;
}

export const HISTORY_KEY = 'uno:history:v1';
export const HISTORY_LIMIT = 50;

export function newMatchId(): string {
  const random = Math.random().toString(36).slice(2, 8);
  return `m-${Date.now().toString(36)}-${random}`;
}

function isMode(value: unknown): value is HistoryMode {
  return value === 'bot' || value === 'online';
}

function isRecord(value: unknown): value is MatchRecord {
  if (!value || typeof value !== 'object') return false;
  const record = value as Record<string, unknown>;
  return (
    typeof record.id === 'string' &&
    typeof record.playedAt === 'number' &&
    isMode(record.mode) &&
    typeof record.playerName === 'string' &&
    Array.isArray(record.opponents) &&
    typeof record.rounds === 'number' &&
    Array.isArray(record.finalScores) &&
    typeof record.winnerName === 'string' &&
    typeof record.durationSec === 'number' &&
    typeof record.reachedTarget === 'boolean' &&
    (record.playerId === undefined || typeof record.playerId === 'string') &&
    (record.winnerId === undefined || typeof record.winnerId === 'string')
  );
}

function write(list: MatchRecord[]): void {
  try {
    localStorage.setItem(HISTORY_KEY, JSON.stringify(list.slice(0, HISTORY_LIMIT)));
  } catch {
    // storage unavailable
  }
}

export function loadHistory(): MatchRecord[] {
  try {
    const raw = localStorage.getItem(HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(isRecord)
      .sort((a, b) => b.playedAt - a.playedAt)
      .slice(0, HISTORY_LIMIT);
  } catch {
    return [];
  }
}

export function addMatch(record: MatchRecord): MatchRecord[] {
  const list = [record, ...loadHistory().filter((item) => item.id !== record.id)]
    .sort((a, b) => b.playedAt - a.playedAt)
    .slice(0, HISTORY_LIMIT);
  write(list);
  return list;
}

export function removeMatch(id: string): MatchRecord[] {
  const list = loadHistory().filter((item) => item.id !== id);
  write(list);
  return list;
}

export function clearHistory(): MatchRecord[] {
  write([]);
  return [];
}
