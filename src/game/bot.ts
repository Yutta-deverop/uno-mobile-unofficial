/**
 * Bot decision making. Pure and synchronous; one action per call.
 *
 * The UI applies the returned action after a short delay. `null` means the
 * bot has nothing to do (not its turn, or the phase is not actionable).
 */

import { COLORS, type BotLevel, type Card, type Color, type GameAction, type GameState } from './types';
import { getLegalActions } from './engine';
import { hasColor } from './rules';

function pickRandom<T>(items: T[]): T | undefined {
  if (items.length === 0) return undefined;
  return items[Math.floor(Math.random() * items.length)];
}

function colourCounts(hand: Card[]): Record<Color, number> {
  const counts: Record<Color, number> = { red: 0, blue: 0, yellow: 0, green: 0 };
  for (const card of hand) {
    if (card.color !== 'wild') counts[card.color] += 1;
  }
  return counts;
}

function bestColor(hand: Card[], level: BotLevel): Color {
  if (level === 'easy') {
    return pickRandom([...COLORS]) ?? COLORS[0];
  }

  const counts = colourCounts(hand);
  let best: Color = COLORS[0];
  let bestCount = -1;
  for (const color of COLORS) {
    if (counts[color] > bestCount) {
      best = color;
      bestCount = counts[color];
    }
  }
  return best;
}

function nextPlayerHandCount(state: GameState): number {
  const n = state.players.length;
  if (n === 0) return 0;
  const nextIndex = ((state.currentPlayerIndex + state.direction) % n + n) % n;
  return state.players[nextIndex]?.hand.length ?? 0;
}

function cardScore(card: Card, state: GameState, level: BotLevel, handSize: number): number {
  const nextHand = nextPlayerHandCount(state);

  if (level === 'easy') return Math.random();

  if (level === 'normal') {
    switch (card.kind) {
      case 'draw2':
        return 50;
      case 'skip':
        return 45;
      case 'reverse':
        return 30;
      case 'number':
        return 20;
      case 'wild':
        return 5;
      case 'wild4':
        // Save wild draw four for the endgame when possible.
        return handSize <= 2 ? 15 : -100;
      default:
        return 0;
    }
  }

  // hard: attack a player who is close to going out, otherwise keep pressure.
  switch (card.kind) {
    case 'draw2':
      return nextHand === 1 ? 90 : nextHand >= 3 ? 65 : 45;
    case 'skip':
      return nextHand === 1 ? 85 : nextHand >= 3 ? 55 : 40;
    case 'reverse':
      return nextHand === 1 ? 70 : 30;
    case 'number':
      return 25;
    case 'wild':
      return nextHand === 1 ? 50 : 5;
    case 'wild4':
      if (nextHand >= 5 || handSize <= 2) return 60;
      return -40;
    default:
      return 0;
  }
}

function chooseCard(cards: Card[], state: GameState, level: BotLevel, handSize: number): Card {
  if (level === 'easy') {
    return pickRandom(cards) ?? cards[0];
  }

  let best = cards[0];
  let bestScore = -Infinity;
  for (const card of cards) {
    const score = cardScore(card, state, level, handSize);
    if (score > bestScore) {
      best = card;
      bestScore = score;
    }
  }
  return best;
}

function makePlayAction(
  state: GameState,
  playerId: string,
  card: Card,
  level: BotLevel,
): GameAction {
  const player = state.players.find((candidate) => candidate.id === playerId);
  const remainder = player ? player.hand.filter((handCard) => handCard.id !== card.id) : [];
  const callUno = remainder.length === 1;
  const wild = card.kind === 'wild' || card.kind === 'wild4';

  if (wild) {
    return {
      type: 'play',
      playerId,
      cardId: card.id,
      declaredColor: bestColor(remainder, level),
      callUno,
    };
  }

  return { type: 'play', playerId, cardId: card.id, callUno };
}

/**
 * Choose one action for `playerId`. Returns null when it is not this player's
 * turn or there is nothing legal to do.
 */
export function chooseBotAction(
  state: GameState,
  playerId: string,
  level: BotLevel,
): GameAction | null {
  const index = state.players.findIndex((player) => player.id === playerId);
  if (index < 0) return null;
  const player = state.players[index];
  const isTurn = index === state.currentPlayerIndex;

  if (state.phase === 'choosing-initial-color') {
    if (!isTurn) return null;
    return {
      type: 'chooseColor',
      playerId,
      color: bestColor(player.hand, level),
    };
  }

  if (state.phase !== 'playing') return null;

  if (state.pendingWild4) {
    if (!isTurn) return null;
    const challengeChance = level === 'easy' ? 0.1 : level === 'normal' ? 0.2 : 0.35;
    if (Math.random() < challengeChance) {
      return { type: 'challenge', playerId };
    }
    return { type: 'acceptWild4', playerId };
  }

  if (!isTurn) return null;

  // A lone unannounced card should be protected before anything else.
  if (player.hand.length === 1 && !player.saidUno) {
    return { type: 'callUno', playerId };
  }

  const legal = getLegalActions(state, playerId);

  if (state.hasDrawnThisTurn) {
    if (state.drawnCardId) {
      const drawn = player.hand.find((card) => card.id === state.drawnCardId);
      if (drawn && legal.playableCardIds.includes(drawn.id)) {
        return makePlayAction(state, playerId, drawn, level);
      }
    }
    return legal.canPass ? { type: 'pass', playerId } : null;
  }

  const playable = legal.playableCardIds
    .map((id) => player.hand.find((card) => card.id === id))
    .filter((card): card is Card => card !== undefined);

  if (playable.length === 0) {
    return legal.canDraw ? { type: 'draw', playerId } : null;
  }

  // Bots stay honest: skip a wild4 bluff while any other legal play exists.
  const honest = playable.filter(
    (card) => card.kind !== 'wild4' || !hasColor(player.hand, state.activeColor),
  );
  const candidates = honest.length > 0 ? honest : playable;

  const card = chooseCard(candidates, state, level, player.hand.length);
  return makePlayAction(state, playerId, card, level);
}
