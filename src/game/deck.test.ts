import { describe, expect, it } from 'vitest';
import { cardLabel, createDeck, createRng, scoreHand, shuffle } from './deck';
import { COLORS, type Card } from './types';

function byId(id: string): Card {
  const card = createDeck().find((candidate) => candidate.id === id);
  if (!card) throw new Error(`missing card ${id}`);
  return card;
}

describe('createDeck', () => {
  it('contains exactly 108 cards with unique ids', () => {
    const deck = createDeck();
    expect(deck).toHaveLength(108);
    expect(new Set(deck.map((card) => card.id)).size).toBe(108);
  });

  it('has the official per-colour composition', () => {
    const deck = createDeck();

    for (const color of COLORS) {
      const cards = deck.filter((card) => card.color === color);
      expect(cards).toHaveLength(25);

      for (let value = 0; value <= 9; value += 1) {
        const copies = cards.filter((card) => card.kind === 'number' && card.value === value);
        expect(copies, `${color} ${value}`).toHaveLength(value === 0 ? 1 : 2);
      }

      for (const kind of ['skip', 'reverse', 'draw2'] as const) {
        expect(cards.filter((card) => card.kind === kind), `${color} ${kind}`).toHaveLength(2);
      }
    }

    expect(deck.filter((card) => card.kind === 'wild')).toHaveLength(4);
    expect(deck.filter((card) => card.kind === 'wild4')).toHaveLength(4);
    expect(deck.filter((card) => card.kind === 'number')).toHaveLength(76);
  });

  it('uses unique readable id patterns', () => {
    const deck = createDeck();
    expect(deck.find((card) => card.id === 'r-0-a')).toBeTruthy();
    expect(deck.find((card) => card.id === 'b-9-b')).toBeTruthy();
    expect(deck.find((card) => card.id === 'g-draw2-a')).toBeTruthy();
    expect(deck.find((card) => card.id === 'wild-a')).toBeTruthy();
    expect(deck.find((card) => card.id === 'wild4-c')).toBeTruthy();
  });
});

describe('createRng / shuffle', () => {
  it('createRng is deterministic for the same seed', () => {
    const a = createRng(42);
    const b = createRng(42);
    for (let i = 0; i < 20; i += 1) {
      expect(a()).toBe(b());
    }
  });

  it('createRng differs for different seeds and stays in [0, 1)', () => {
    const a = createRng(1);
    const b = createRng(2);
    let differs = false;
    for (let i = 0; i < 20; i += 1) {
      const value = a();
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThan(1);
      if (value !== b()) differs = true;
    }
    expect(differs).toBe(true);
  });

  it('shuffle is deterministic with a seeded rng', () => {
    const deck = createDeck();
    const a = shuffle(deck, createRng(123));
    const b = shuffle(deck, createRng(123));
    expect(a.map((card) => card.id)).toEqual(b.map((card) => card.id));
  });

  it('shuffle returns a new array and preserves the multiset', () => {
    const deck = createDeck();
    const shuffled = shuffle(deck, createRng(9));
    expect(shuffled).not.toBe(deck);
    expect(deck.map((card) => card.id)).toEqual(createDeck().map((card) => card.id));
    expect(shuffled.map((card) => card.id).sort()).toEqual(deck.map((card) => card.id).sort());
  });
});

describe('cardLabel', () => {
  it('renders Japanese labels', () => {
    expect(cardLabel(byId('r-7-a'))).toBe('赤の7');
    expect(cardLabel(byId('b-draw2-a'))).toBe('青のドロー2');
    expect(cardLabel(byId('y-skip-a'))).toBe('黄のスキップ');
    expect(cardLabel(byId('g-reverse-a'))).toBe('緑のリバース');
    expect(cardLabel(byId('wild-a'))).toBe('ワイルド');
    expect(cardLabel(byId('wild4-d'))).toBe('ワイルドドロー4');
  });
});

describe('scoreHand', () => {
  it('scores numbers at face value and actions / wilds at the official values', () => {
    expect(scoreHand([])).toBe(0);
    expect(scoreHand([byId('r-0-a'), byId('b-9-a')])).toBe(9);
    expect(scoreHand([byId('r-skip-a'), byId('r-reverse-a'), byId('r-draw2-a')])).toBe(60);
    expect(scoreHand([byId('wild-a'), byId('wild4-b')])).toBe(100);
    expect(
      scoreHand([byId('g-5-a'), byId('b-skip-a'), byId('wild-c'), byId('r-draw2-b')]),
    ).toBe(5 + 20 + 50 + 20);
  });
});
