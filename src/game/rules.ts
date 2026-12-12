/**
 * Pure legality rules. No state mutation, no randomness.
 */

import type { Card, Color } from './types';

/** True when the hand contains at least one card of the given colour. */
export function hasColor(hand: Card[], color: Color): boolean {
  return hand.some((card) => card.color === color);
}

/**
 * Can `card` be played on top of `topCard` with `activeColor`?
 *
 * - wild: always.
 * - wild4: always. The official challenge rule allows a player to bluff; the
 *   next player may challenge and the bluff is punished at resolution time.
 *   Whether the player actually holds the active colour is judged only when a
 *   challenge is made, using `pendingWild4.previousColor`.
 * - otherwise: matching active colour or matching number/symbol.
 */
export function canPlay(card: Card, activeColor: Color, topCard: Card, hand: Card[]): boolean {
  if (card.kind === 'wild') return true;

  if (card.kind === 'wild4') return true;

  if (card.color === activeColor) {
    return true;
  }

  if (card.kind === 'number') {
    return topCard.kind === 'number' && card.value !== null && card.value === topCard.value;
  }

  if (card.kind === 'skip' || card.kind === 'reverse' || card.kind === 'draw2') {
    return topCard.kind === card.kind;
  }

  return false;
}
