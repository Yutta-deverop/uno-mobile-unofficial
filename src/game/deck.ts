/**
 * Deck construction, shuffling, RNG and card helpers.
 *
 * A full UNO deck contains exactly 108 cards:
 *   4 x 0, 2 x 1-9 for each of 4 colours (76 number cards)
 *   2 x skip / reverse / draw2 for each colour (24 action cards)
 *   4 wild + 4 wild draw four.
 */

import { COLORS, type Card, type Color } from './types';

const COLOR_LETTER: Record<Color, string> = {
  red: 'r',
  blue: 'b',
  yellow: 'y',
  green: 'g',
};

const COLOR_LABEL: Record<Color, string> = {
  red: '赤',
  blue: '青',
  yellow: '黄',
  green: '緑',
};

const ACTION_LABEL: Record<'skip' | 'reverse' | 'draw2', string> = {
  skip: 'スキップ',
  reverse: 'リバース',
  draw2: 'ドロー2',
};

/** Build a fresh, ordered 108-card deck. IDs are unique and stable. */
export function createDeck(): Card[] {
  const cards: Card[] = [];

  for (const color of COLORS) {
    const letter = COLOR_LETTER[color];

    // One zero per colour.
    cards.push({ id: `${letter}-0-a`, color, kind: 'number', value: 0 });

    // Two of each 1-9 per colour.
    for (let value = 1; value <= 9; value += 1) {
      for (const suffix of ['a', 'b'] as const) {
        cards.push({ id: `${letter}-${value}-${suffix}`, color, kind: 'number', value });
      }
    }

    // Two of each action card per colour.
    for (const kind of ['skip', 'reverse', 'draw2'] as const) {
      for (const suffix of ['a', 'b'] as const) {
        cards.push({ id: `${letter}-${kind}-${suffix}`, color, kind, value: null });
      }
    }
  }

  for (const suffix of ['a', 'b', 'c', 'd'] as const) {
    cards.push({ id: `wild-${suffix}`, color: 'wild', kind: 'wild', value: null });
    cards.push({ id: `wild4-${suffix}`, color: 'wild', kind: 'wild4', value: null });
  }

  return cards;
}

/**
 * Fisher-Yates shuffle. Returns a new array; the input is never mutated.
 */
export function shuffle<T>(cards: readonly T[], rng: () => number = Math.random): T[] {
  const result = cards.slice();
  for (let i = result.length - 1; i > 0; i -= 1) {
    const raw = rng();
    const value = Number.isFinite(raw) ? Math.min(Math.max(raw, 0), 0.999999999999) : 0;
    const j = Math.floor(value * (i + 1));
    const tmp = result[i];
    result[i] = result[j];
    result[j] = tmp;
  }
  return result;
}

/** Deterministic PRNG (mulberry32). Same seed => same sequence. */
export function createRng(seed: number | string = 1): () => number {
  let state: number;
  if (typeof seed === 'string') {
    let hash = 2166136261;
    for (let i = 0; i < seed.length; i += 1) {
      hash ^= seed.charCodeAt(i);
      hash = Math.imul(hash, 16777619);
    }
    state = hash >>> 0;
  } else {
    state = Math.floor(seed) >>> 0;
  }

  return function next(): number {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Human readable Japanese label, e.g. "赤の7" / "青のドロー2". */
export function cardLabel(card: Card): string {
  switch (card.kind) {
    case 'wild':
      return 'ワイルド';
    case 'wild4':
      return 'ワイルドドロー4';
    case 'number':
      return `${COLOR_LABEL[card.color as Color]}の${card.value ?? 0}`;
    case 'skip':
    case 'reverse':
    case 'draw2':
      return `${COLOR_LABEL[card.color as Color]}の${ACTION_LABEL[card.kind]}`;
    default:
      return 'カード';
  }
}

/** Score a hand: numbers face value, actions 20, wild cards 50. */
export function scoreHand(hand: Card[]): number {
  let total = 0;
  for (const card of hand) {
    switch (card.kind) {
      case 'number':
        total += card.value ?? 0;
        break;
      case 'skip':
      case 'reverse':
      case 'draw2':
        total += 20;
        break;
      case 'wild':
      case 'wild4':
        total += 50;
        break;
      default:
        break;
    }
  }
  return total;
}

/** Japanese colour label (used by the engine log text). */
export function colorLabel(color: Color): string {
  return COLOR_LABEL[color];
}
