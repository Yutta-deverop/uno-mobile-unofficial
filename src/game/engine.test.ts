import { describe, expect, it } from 'vitest';
import {
  beginNextRound,
  chooseBotAction,
  createGame,
  getLegalActions,
  startRound,
  applyAction,
  toClientView,
} from './index';
import { createDeck, createRng } from './deck';
import { canPlay } from './rules';
import type { ActionResult, BotLevel, Card, GameAction, GameState, PlayerConfig } from './types';

const BASE = createDeck();

function c(id: string): Card {
  const found = BASE.find((card) => card.id === id);
  if (!found) throw new Error(`unknown card ${id}`);
  return { ...found };
}

function hand(...ids: string[]): Card[] {
  return ids.map(c);
}

const G_HAND = hand('g-1-a', 'g-2-a', 'g-3-a', 'g-4-a', 'g-6-a', 'g-7-a', 'g-8-a');
const Y_HAND = hand('y-1-a', 'y-2-a', 'y-3-a', 'y-4-a', 'y-5-a', 'y-6-a', 'y-8-a');
const BLUE_HAND = hand('b-1-a', 'b-2-a', 'b-3-a', 'b-4-a', 'b-6-a', 'b-7-a', 'b-8-a');

interface SetupOptions {
  dealerIndex?: number;
  drawFirst?: string[];
  targetScore?: number;
  seed?: number;
}

function buildDeck(
  hands: Card[][],
  top: Card,
  options: { dealerIndex: number; drawFirst: string[] },
): Card[] {
  const { dealerIndex, drawFirst } = options;
  const n = hands.length;
  const used = new Set<string>();
  const ordered: Card[] = [];

  for (let round = 0; round < 7; round += 1) {
    for (let offset = 0; offset < n; offset += 1) {
      const playerIndex = (dealerIndex + 1 + offset) % n;
      const card = hands[playerIndex][round];
      if (!card) throw new Error('rigged hand needs 7 cards');
      if (used.has(card.id)) throw new Error(`duplicate card ${card.id}`);
      used.add(card.id);
      ordered.push({ ...card });
    }
  }

  if (used.has(top.id)) throw new Error(`top card duplicate ${top.id}`);
  used.add(top.id);
  ordered.push({ ...top });

  for (const id of drawFirst) {
    if (used.has(id)) throw new Error(`draw pile duplicate ${id}`);
    used.add(id);
    ordered.push(c(id));
  }

  for (const card of createDeck()) {
    if (!used.has(card.id)) ordered.push(card);
  }

  return ordered;
}

function setup(hands: Card[][], topId: string, options: SetupOptions = {}): GameState {
  const dealerIndex = options.dealerIndex ?? 0;
  const deck = buildDeck(hands, c(topId), {
    dealerIndex,
    drawFirst: options.drawFirst ?? [],
  });
  const players: PlayerConfig[] = hands.map((_, index) => ({
    id: `p${index}`,
    name: `P${index}`,
    isBot: index > 0,
    botLevel: 'normal',
  }));
  return startRound(
    createGame(players, {
      deck,
      targetScore: options.targetScore ?? 500,
      rng: createRng(options.seed ?? 1),
      roomId: 'test',
    }),
  );
}

function setup3(p1Hand: Card[], topId: string, options: SetupOptions = {}): GameState {
  return setup([G_HAND, p1Hand, Y_HAND], topId, options);
}

function setHand(state: GameState, playerIndex: number, ids: string[]): GameState {
  state.players[playerIndex].hand = ids.map(c);
  return state;
}

function act(state: GameState, action: GameAction): ActionResult {
  return applyAction(state, action);
}

function actOk(state: GameState, action: GameAction): GameState {
  const result = act(state, action);
  if (!result.ok) throw new Error(`${result.code}: ${result.error}`);
  return result.state;
}

function play(playerId: string, cardId: string, extra: Partial<GameAction> = {}): GameAction {
  return { type: 'play', playerId, cardId, ...extra } as GameAction;
}

function totalCards(state: GameState): number {
  return (
    state.players.reduce((sum, player) => sum + player.hand.length, 0) +
    state.drawPile.length +
    state.discardPile.length
  );
}

function top(state: GameState): Card {
  return state.discardPile[state.discardPile.length - 1];
}

describe('startRound', () => {
  it('deals 7 cards each from the front of the deck and flips a number card', () => {
    const state = setup3(BLUE_HAND, 'r-5-a');

    expect(state.phase).toBe('playing');
    expect(state.roundNumber).toBe(1);
    expect(state.dealerIndex).toBe(0);
    expect(state.direction).toBe(1);
    expect(state.currentPlayerIndex).toBe(1);
    expect(state.players.map((player) => player.hand.length)).toEqual([7, 7, 7]);
    expect(state.players[1].hand.map((card) => card.id)).toEqual(BLUE_HAND.map((card) => card.id));
    expect(top(state).id).toBe('r-5-a');
    expect(state.activeColor).toBe('red');
    expect(state.drawPile).toHaveLength(108 - 21 - 1);
    expect(totalCards(state)).toBe(108);
  });

  it('applies the initial draw2 (first player draws 2 and is skipped)', () => {
    const state = setup3(BLUE_HAND, 'r-draw2-a', { drawFirst: ['g-5-a', 'g-9-a'] });

    expect(state.phase).toBe('playing');
    expect(state.currentPlayerIndex).toBe(2);
    expect(state.players[1].hand).toHaveLength(9);
    expect(state.players[1].hand.map((card) => card.id)).toEqual(
      expect.arrayContaining(['g-5-a', 'g-9-a']),
    );
    expect(totalCards(state)).toBe(108);
  });

  it('applies the initial reverse (direction flips, dealer starts)', () => {
    const state = setup3(BLUE_HAND, 'r-reverse-a');

    expect(state.phase).toBe('playing');
    expect(state.direction).toBe(-1);
    expect(state.currentPlayerIndex).toBe(0);
  });

  it('applies the initial skip', () => {
    const state = setup3(BLUE_HAND, 'r-skip-a');

    expect(state.phase).toBe('playing');
    expect(state.currentPlayerIndex).toBe(2);
    expect(state.players[1].hand).toHaveLength(7);
  });

  it('enters choosing-initial-color for an initial wild and starts after choosing', () => {
    const state = setup3(BLUE_HAND, 'wild-a');

    expect(state.phase).toBe('choosing-initial-color');
    expect(state.currentPlayerIndex).toBe(1);
    expect(getLegalActions(state, 'p1').mustChooseColor).toBe(true);
    expect(getLegalActions(state, 'p1').canDraw).toBe(false);

    const next = actOk(state, { type: 'chooseColor', playerId: 'p1', color: 'green' });
    expect(next.phase).toBe('playing');
    expect(next.activeColor).toBe('green');
    expect(next.currentPlayerIndex).toBe(1);
    expect(next.hasDrawnThisTurn).toBe(false);
  });

  it('reshuffles an initial wild4 and flips another card', () => {
    const state = setup3(BLUE_HAND, 'wild4-a');

    expect(top(state).kind).not.toBe('wild4');
    expect(state.discardPile).toHaveLength(1);
    expect(totalCards(state)).toBe(108);
    expect(state.drawPile.some((card) => card.id === 'wild4-a')).toBe(true);
    expect(['playing', 'choosing-initial-color']).toContain(state.phase);
  });
});

describe('canPlay / play validation', () => {
  it('matches by colour, number and symbol; wild is always legal', () => {
    const topCard = c('r-5-a');
    const blueFive = c('b-5-a');
    const redNine = c('r-9-a');
    const blueSeven = c('b-7-a');
    const wild = c('wild-a');

    expect(canPlay(blueFive, 'red', topCard, hand('b-5-a'))).toBe(true);
    expect(canPlay(redNine, 'red', topCard, hand('r-9-a'))).toBe(true);
    expect(canPlay(blueSeven, 'red', topCard, hand('b-7-a'))).toBe(false);
    expect(canPlay(wild, 'red', topCard, hand('wild-a'))).toBe(true);

    const topSkip = c('r-skip-a');
    expect(canPlay(c('b-skip-a'), 'red', topSkip, hand('b-skip-a'))).toBe(true);
    expect(canPlay(c('b-reverse-a'), 'red', topSkip, hand('b-reverse-a'))).toBe(false);

    // Wild4 may always be bluffed; challenge resolution judges the colour.
    const bluffHand = hand('r-2-a', 'wild4-a');
    expect(canPlay(c('wild4-a'), 'red', topCard, bluffHand)).toBe(true);
  });

  it('plays a matching card and does not mutate the input state', () => {
    const state = setup3(
      hand('r-7-a', 'b-7-a', 'r-9-a', 'b-5-a', 'r-skip-a', 'y-9-a', 'g-9-a'),
      'r-5-a',
    );
    const beforeTop = top(state).id;
    const beforeHand = state.players[1].hand.length;

    const result = act(state, play('p1', 'b-5-a'));

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.state).not.toBe(state);
    expect(top(result.state).id).toBe('b-5-a');
    expect(result.state.activeColor).toBe('blue');
    expect(result.state.currentPlayerIndex).toBe(2);
    expect(result.state.players[1].hand).toHaveLength(6);

    // Input untouched.
    expect(top(state).id).toBe(beforeTop);
    expect(state.players[1].hand).toHaveLength(beforeHand);
  });

  it('rejects a card that matches neither colour nor number/symbol', () => {
    const state = setup3(
      hand('r-7-a', 'b-7-a', 'r-9-a', 'b-5-a', 'r-skip-a', 'y-9-a', 'g-9-a'),
      'r-5-a',
    );

    const result = act(state, play('p1', 'y-9-a'));
    expect(result).toMatchObject({ ok: false, code: 'E_ILLEGAL_PLAY' });
  });

  it('accepts colour and number matches', () => {
    const state = setup3(
      hand('r-7-a', 'b-7-a', 'r-9-a', 'b-5-a', 'r-skip-a', 'y-9-a', 'g-9-a'),
      'r-5-a',
    );

    expect(act(state, play('p1', 'r-9-a')).ok).toBe(true);
    expect(act(state, play('p1', 'b-5-a')).ok).toBe(true);
  });

  it('accepts matching symbols on an action card', () => {
    const state = setup3(
      hand('b-skip-a', 'b-reverse-a', 'y-9-a', 'g-9-a', 'b-4-a', 'r-7-a', 'r-0-a'),
      'r-skip-a',
    );
    // The initial skip would normally skip the first player; force the test
    // seat back so we can exercise symbol matching from p1.
    state.currentPlayerIndex = 1;

    expect(act(state, play('p1', 'b-skip-a')).ok).toBe(true);
    expect(act(state, play('p1', 'b-reverse-a'))).toMatchObject({
      ok: false,
      code: 'E_ILLEGAL_PLAY',
    });
  });

  it('lets a wild be played with a declared colour', () => {
    const state = setup3(
      hand('r-7-a', 'b-7-a', 'r-9-a', 'b-5-a', 'r-skip-a', 'wild-b', 'g-9-a'),
      'r-5-a',
    );

    const result = act(state, play('p1', 'wild-b', { declaredColor: 'green' }));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.state.activeColor).toBe('green');
    expect(result.state.pendingWild4).toBeNull();
    expect(result.events.some((event) => event.type === 'color-chosen')).toBe(true);
  });

  it('accepts wild4 even while holding the active colour (bluffing)', () => {
    const state = setup3(
      hand('r-0-a', 'r-9-a', 'r-6-b', 'r-8-b', 'r-3-b', 'r-4-b', 'wild4-b'),
      'r-5-a',
    );

    const result = act(state, play('p1', 'wild4-b', { declaredColor: 'blue' }));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.state.activeColor).toBe('blue');
    expect(result.state.pendingWild4).toEqual({
      playerId: 'p1',
      declaredColor: 'blue',
      previousColor: 'red',
    });
    // The bluffing player still holds red.
    expect(result.state.players[1].hand.some((card) => card.color === 'red')).toBe(true);
  });

  it('accepts wild4 when no active-colour card is held and opens the challenge window', () => {
    const state = setup3(
      hand('b-1-a', 'b-2-a', 'b-3-a', 'b-4-a', 'b-6-a', 'b-7-a', 'wild4-a'),
      'r-5-a',
    );

    const result = act(state, play('p1', 'wild4-a', { declaredColor: 'yellow' }));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.state.activeColor).toBe('yellow');
    expect(result.state.pendingWild4).toEqual({
      playerId: 'p1',
      declaredColor: 'yellow',
      previousColor: 'red',
    });
    expect(result.state.currentPlayerIndex).toBe(2);
    expect(getLegalActions(result.state, 'p2')).toMatchObject({
      canChallenge: true,
      canAcceptWild4: true,
      playableCardIds: [],
    });
  });
});

describe('draw / pass flow', () => {
  it('draws, allows only the drawn card, then plays it', () => {
    const state = setup3(BLUE_HAND, 'r-5-a', { drawFirst: ['g-5-a'] });

    const drawn = actOk(state, { type: 'draw', playerId: 'p1' });
    expect(drawn.hasDrawnThisTurn).toBe(true);
    expect(drawn.drawnCardId).toBe('g-5-a');
    expect(drawn.players[1].hand).toHaveLength(8);

    expect(act(drawn, play('p1', 'b-1-a'))).toMatchObject({
      ok: false,
      code: 'E_ILLEGAL_PLAY',
    });

    const played = actOk(drawn, play('p1', 'g-5-a'));
    expect(played.hasDrawnThisTurn).toBe(false);
    expect(played.drawnCardId).toBeNull();
    expect(played.currentPlayerIndex).toBe(2);
  });

  it('automatically ends the turn when the drawn card is not playable', () => {
    const state = setup3(BLUE_HAND, 'r-5-a', { drawFirst: ['y-9-a'] });

    const drawn = actOk(state, { type: 'draw', playerId: 'p1' });
    expect(drawn.hasDrawnThisTurn).toBe(false);
    expect(drawn.drawnCardId).toBeNull();
    expect(drawn.currentPlayerIndex).toBe(2);
    expect(drawn.players[1].hand).toHaveLength(8);
  });

  it('passes after drawing and rejects early pass / second draw', () => {
    const state = setup3(BLUE_HAND, 'r-5-a', { drawFirst: ['g-5-a'] });

    expect(act(state, { type: 'pass', playerId: 'p1' })).toMatchObject({
      ok: false,
      code: 'E_CANNOT_PASS',
    });

    const drawn = actOk(state, { type: 'draw', playerId: 'p1' });
    expect(act(drawn, { type: 'draw', playerId: 'p1' })).toMatchObject({
      ok: false,
      code: 'E_CANNOT_DRAW',
    });

    const passed = actOk(drawn, { type: 'pass', playerId: 'p1' });
    expect(passed.currentPlayerIndex).toBe(2);
    expect(passed.hasDrawnThisTurn).toBe(false);
    expect(passed.drawnCardId).toBeNull();
  });

  it('ends the turn gracefully when both piles are empty', () => {
    const state = setup3(BLUE_HAND, 'r-5-a');
    state.drawPile = [];
    state.discardPile = [c('r-5-a')];

    const result = act(state, { type: 'draw', playerId: 'p1' });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.state.currentPlayerIndex).toBe(2);
    expect(result.state.hasDrawnThisTurn).toBe(false);
  });
});

describe('UNO declaration and penalties', () => {
  it('penalises a silent one-card player on the next progression action', () => {
    let state = setup3(BLUE_HAND, 'r-5-a');
    state = setHand(state, 1, ['r-7-a', 'b-9-a']);
    state.drawPile = [c('g-5-a'), ...state.drawPile];

    const afterPlay = actOk(state, play('p1', 'r-7-a', { callUno: false }));
    expect(afterPlay.players[1].hand).toHaveLength(1);
    expect(afterPlay.players[1].saidUno).toBe(false);

    const result = act(afterPlay, { type: 'draw', playerId: 'p2' });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.state.players[1].hand).toHaveLength(3);
    expect(result.state.players[1].saidUno).toBe(true);
    expect(result.events.some((event) => event.type === 'uno-penalty')).toBe(true);
    expect(
      result.events.some(
        (event) =>
          event.type === 'cards-drawn' &&
          event.playerId === 'p1' &&
          event.reason === 'uno-penalty' &&
          event.count === 2,
      ),
    ).toBe(true);
  });

  it('does not penalise when the play was made with callUno', () => {
    let state = setup3(BLUE_HAND, 'r-5-a');
    state = setHand(state, 1, ['r-7-a', 'b-9-a']);
    state.drawPile = [c('g-5-a'), ...state.drawPile];

    const afterPlay = actOk(state, play('p1', 'r-7-a', { callUno: true }));
    expect(afterPlay.players[1].saidUno).toBe(true);

    const result = act(afterPlay, { type: 'draw', playerId: 'p2' });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.state.players[1].hand).toHaveLength(1);
    expect(result.events.some((event) => event.type === 'uno-penalty')).toBe(false);
  });

  it('accepts an explicit callUno after playing', () => {
    let state = setup3(BLUE_HAND, 'r-5-a');
    state = setHand(state, 1, ['r-7-a', 'b-9-a']);
    state.drawPile = [c('g-5-a'), ...state.drawPile];

    const afterPlay = actOk(state, play('p1', 'r-7-a'));
    const called = actOk(afterPlay, { type: 'callUno', playerId: 'p1' });
    expect(called.players[1].saidUno).toBe(true);

    const result = act(called, { type: 'draw', playerId: 'p2' });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.state.players[1].hand).toHaveLength(1);
    expect(result.events.some((event) => event.type === 'uno-penalty')).toBe(false);
  });

  it('does not penalise the round winner at zero cards', () => {
    let state = setup3(BLUE_HAND, 'r-5-a');
    state = setHand(state, 1, ['r-7-a']);

    const result = act(state, play('p1', 'r-7-a'));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.state.phase).toBe('round-over');
    expect(result.state.roundWinnerId).toBe('p1');
    expect(result.events.some((event) => event.type === 'uno-penalty')).toBe(false);
  });

  it('rejects callUno when the hand is not exactly one card', () => {
    const state = setup3(BLUE_HAND, 'r-5-a');
    expect(act(state, { type: 'callUno', playerId: 'p1' })).toMatchObject({
      ok: false,
      code: 'E_NO_UNO',
    });
  });
});

describe('wild4 challenge resolution', () => {
  function wild4State(): GameState {
    const state = setup3(
      hand('b-1-a', 'b-2-a', 'b-3-a', 'b-4-a', 'b-6-a', 'b-7-a', 'wild4-a'),
      'r-5-a',
    );
    return actOk(state, play('p1', 'wild4-a', { declaredColor: 'yellow' }));
  }

  it('loses when the target actually held the previous colour: challenger draws 6 and is skipped', () => {
    const state = wild4State();
    const result = act(state, { type: 'challenge', playerId: 'p2' });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.state.pendingWild4).toBeNull();
    expect(result.state.players[2].hand).toHaveLength(13);
    expect(result.state.players[1].hand).toHaveLength(6);
    expect(result.state.currentPlayerIndex).toBe(0);
    expect(result.state.hasDrawnThisTurn).toBe(false);
    expect(
      result.events.some(
        (event) => event.type === 'challenge' && event.success === false,
      ),
    ).toBe(true);
    expect(
      result.events.some(
        (event) =>
          event.type === 'cards-drawn' &&
          event.reason === 'challenge-lose' &&
          event.count === 6,
      ),
    ).toBe(true);
  });

  it('wins when the target held a previous-colour card: target draws 4, challenger continues', () => {
    const state = setup3(
      hand('r-0-a', 'r-9-a', 'r-6-b', 'r-8-b', 'r-3-b', 'r-4-b', 'wild4-b'),
      'r-5-a',
    );
    // Normal applyAction play: the bluff is accepted, then challenged.
    const played = actOk(state, play('p1', 'wild4-b', { declaredColor: 'yellow' }));
    expect(played.pendingWild4?.previousColor).toBe('red');
    expect(played.players[1].hand).toHaveLength(6); // still holds red

    const result = act(played, { type: 'challenge', playerId: 'p2' });
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.state.pendingWild4).toBeNull();
    expect(result.state.players[1].hand).toHaveLength(10); // 6 + 4
    expect(result.state.players[2].hand).toHaveLength(7); // no draw
    expect(result.state.currentPlayerIndex).toBe(2); // challenger continues
    expect(result.state.hasDrawnThisTurn).toBe(false);
    expect(result.state.drawnCardId).toBeNull();
    expect(result.state.activeColor).toBe('yellow');
    expect(
      result.events.some(
        (event) => event.type === 'challenge' && event.success === true,
      ),
    ).toBe(true);
    expect(
      result.events.some(
        (event) =>
          event.type === 'cards-drawn' &&
          event.playerId === 'p1' &&
          event.reason === 'challenge-win' &&
          event.count === 4,
      ),
    ).toBe(true);
    expect(getLegalActions(result.state, 'p2').isYourTurn).toBe(true);
  });

  it('finishes the round after a challenged final wild4 resolves', () => {
    let state = setup3(BLUE_HAND, 'r-5-a');
    state = setHand(state, 1, ['wild4-b']);

    const played = actOk(state, play('p1', 'wild4-b', { declaredColor: 'green' }));
    expect(played.phase).toBe('playing');
    expect(played.players[1].hand).toHaveLength(0);

    const result = act(played, { type: 'challenge', playerId: 'p2' });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.state.phase).toBe('round-over');
    expect(result.state.roundWinnerId).toBe('p1');
  });

  it('acceptWild4 makes the next player draw 4 and skip', () => {
    const state = wild4State();
    const result = act(state, { type: 'acceptWild4', playerId: 'p2' });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.state.pendingWild4).toBeNull();
    expect(result.state.players[2].hand).toHaveLength(11);
    expect(result.state.currentPlayerIndex).toBe(0);
  });
});

describe('scoring, round end and game end', () => {
  function nearlyFinished(
    options: SetupOptions = {},
    hands?: { p0?: string[]; p1?: string[]; p2?: string[] },
  ): GameState {
    let state = setup3(BLUE_HAND, 'r-5-a', options);
    state = setHand(state, 0, hands?.p0 ?? ['g-0-a', 'y-0-a']);
    state = setHand(state, 1, hands?.p1 ?? ['r-7-a']);
    state = setHand(state, 2, hands?.p2 ?? ['b-1-a', 'b-skip-a', 'wild-a']);
    // The rigged opponent may sit on a single card; mark UNO as called so the
    // last play does not trigger an incidental penalty that changes scoring.
    state.players[2].saidUno = true;
    return state;
  }

  it('awards the sum of the other hands and emits round-over', () => {
    const state = nearlyFinished();
    const result = act(state, play('p1', 'r-7-a'));

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    // p0 g0 = 0, p2: 1 + 20 + 50 = 71
    expect(result.state.phase).toBe('round-over');
    expect(result.state.roundWinnerId).toBe('p1');
    expect(result.state.players[1].score).toBe(71);
    expect(result.state.players[0].score).toBe(0);
    expect(result.events).toContainEqual({
      type: 'round-over',
      winnerId: 'p1',
      gained: 71,
      scores: { p0: 0, p1: 71, p2: 0 },
    });
  });

  it('continues when multiple players are above the target (tie rule)', () => {
    const state = nearlyFinished(
      { targetScore: 500 },
      {
        p1: ['r-7-a'],
        p2: ['b-1-a', 'b-2-a'],
      },
    );
    state.players[0].score = 500;
    state.players[2].score = 500;

    const result = act(state, play('p1', 'r-7-a'));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.state.phase).toBe('round-over');
    expect(result.state.winnerId).toBeNull();
    expect(result.events.some((event) => event.type === 'game-over')).toBe(false);
  });

  it('ends the game when exactly one player reaches the target', () => {
    const state = nearlyFinished(
      { targetScore: 20 },
      {
        p1: ['r-7-a'],
        p2: ['wild4-a'],
      },
    );

    const result = act(state, play('p1', 'r-7-a'));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.state.phase).toBe('game-over');
    expect(result.state.winnerId).toBe('p1');
    expect(result.state.players[1].score).toBe(50);
    expect(result.events.map((event) => event.type)).toContain('round-over');
    expect(result.events.map((event) => event.type)).toContain('game-over');
  });

  it('beginNextRound rotates the dealer, increments the round and preserves scores', () => {
    const state = nearlyFinished();
    const ended = actOk(state, play('p1', 'r-7-a'));
    const score = ended.players[1].score;

    const next = beginNextRound(ended);
    expect(next.dealerIndex).toBe(1);
    expect(next.roundNumber).toBe(2);
    expect(next.players[1].score).toBe(score);
    expect(next.phase).toBe('playing');
    expect(next.players.map((player) => player.hand.length)).toEqual([7, 7, 7]);
    expect(next.discardPile).toHaveLength(1);
    expect(totalCards(next)).toBe(108);
  });

  it('nextRound action behaves like beginNextRound and emits round-started', () => {
    const state = nearlyFinished();
    const ended = actOk(state, play('p1', 'r-7-a'));

    const result = act(ended, { type: 'nextRound' });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.state.dealerIndex).toBe(1);
    expect(result.state.roundNumber).toBe(2);
    expect(result.events).toContainEqual({
      type: 'round-started',
      dealerId: 'p1',
      roundNumber: 2,
    });
    // Original state untouched.
    expect(ended.phase).toBe('round-over');
  });

  it('rejects nextRound outside round-over', () => {
    const state = setup3(BLUE_HAND, 'r-5-a');
    expect(act(state, { type: 'nextRound' })).toMatchObject({
      ok: false,
      code: 'E_INVALID_PHASE',
    });
  });
});

describe('special effects', () => {
  it('a reverse with two players lets the same player play again', () => {
    const state = setup([G_HAND, hand('r-reverse-a', 'r-7-a', 'b-2-a', 'b-3-a', 'b-4-a', 'b-6-a', 'b-8-a')], 'r-5-a');

    const reversedResult = act(state, play('p1', 'r-reverse-a'));
    expect(reversedResult.ok).toBe(true);
    if (!reversedResult.ok) return;
    const reversed = reversedResult.state;
    expect(reversed.direction).toBe(-1);
    expect(reversed.currentPlayerIndex).toBe(1);
    expect(reversedResult.events.some((event) => event.type === 'reversed')).toBe(true);

    const again = actOk(reversed, play('p1', 'r-7-a'));
    expect(again.currentPlayerIndex).toBe(0);
  });

  it('a skip jumps the next player', () => {
    const state = setup3(
      hand('r-skip-a', 'r-7-a', 'b-2-a', 'b-3-a', 'b-4-a', 'b-6-a', 'b-8-a'),
      'r-5-a',
    );
    const result = act(state, play('p1', 'r-skip-a'));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.state.currentPlayerIndex).toBe(0);
    expect(result.events.some((event) => event.type === 'skipped')).toBe(true);
  });

  it('a draw2 makes the next player draw 2 and skips them', () => {
    const state = setup3(
      hand('r-draw2-a', 'r-7-a', 'b-2-a', 'b-3-a', 'b-4-a', 'b-6-a', 'b-8-a'),
      'r-5-a',
    );
    const result = act(state, play('p1', 'r-draw2-a'));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.state.players[2].hand).toHaveLength(9);
    expect(result.state.currentPlayerIndex).toBe(0);
    expect(
      result.events.some(
        (event) => event.type === 'cards-drawn' && event.reason === 'draw2' && event.count === 2,
      ),
    ).toBe(true);
  });
});

describe('draw pile exhaustion', () => {
  it('reshuffles the discard pile (keeping the top) and preserves all 108 cards', () => {
    const state = setup3(BLUE_HAND, 'r-5-a');
    const discardTop = state.discardPile[0];
    state.discardPile = [...state.drawPile, discardTop];
    state.drawPile = [];

    const result = act(state, { type: 'draw', playerId: 'p1' });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.state.drawPile.length).toBe(85);
    expect(result.state.discardPile).toHaveLength(1);
    expect(totalCards(result.state)).toBe(108);
    expect(result.events.some((event) => event.type === 'pile-reshuffled')).toBe(true);
  });
});

describe('getLegalActions', () => {
  it('reports draw availability and turn ownership', () => {
    const state = setup3(BLUE_HAND, 'r-5-a');
    expect(getLegalActions(state, 'p1')).toMatchObject({
      isYourTurn: true,
      canDraw: true,
      canPass: false,
      playableCardIds: [],
    });
    expect(getLegalActions(state, 'p2')).toMatchObject({
      isYourTurn: false,
      canDraw: false,
      canPass: false,
    });
  });

  it('includes wild4 as playable even while holding the active colour', () => {
    const state = setup3(
      hand('r-0-a', 'r-9-a', 'r-6-b', 'r-8-b', 'r-3-b', 'r-4-b', 'wild4-b'),
      'r-5-a',
    );

    expect(getLegalActions(state, 'p1').playableCardIds).toContain('wild4-b');
  });

  it('restricts plays to the drawn card after drawing', () => {
    const state = setup3(BLUE_HAND, 'r-5-a', { drawFirst: ['g-5-a'] });
    const drawn = actOk(state, { type: 'draw', playerId: 'p1' });
    expect(getLegalActions(drawn, 'p1')).toMatchObject({
      playableCardIds: ['g-5-a'],
      canPass: true,
      canDraw: false,
    });
  });

  it('exposes only challenge/accept while a wild4 is pending', () => {
    const state = setup3(
      hand('b-1-a', 'b-2-a', 'b-3-a', 'b-4-a', 'b-6-a', 'b-7-a', 'wild4-a'),
      'r-5-a',
    );
    const played = actOk(state, play('p1', 'wild4-a', { declaredColor: 'yellow' }));
    expect(getLegalActions(played, 'p2')).toMatchObject({
      isYourTurn: true,
      playableCardIds: [],
      canDraw: false,
      canPass: false,
      canChallenge: true,
      canAcceptWild4: true,
    });
  });
});

describe('toClientView', () => {
  it('hides other players hands and includes only your own hand', () => {
    const state = setup3(BLUE_HAND, 'r-5-a');
    const view = toClientView(state, 'p1');

    expect(view.youId).toBe('p1');
    expect(view.yourHand.map((card) => card.id)).toEqual(BLUE_HAND.map((card) => card.id));
    expect(view.players.map((player) => player.handCount)).toEqual([7, 7, 7]);
    expect(view.players.every((player) => !('hand' in player))).toBe(true);
    expect(view.drawPileCount).toBe(state.drawPile.length);

    const serialized = JSON.stringify(view);
    for (const card of state.players[0].hand) {
      expect(serialized).not.toContain(card.id);
    }
    for (const card of state.players[2].hand) {
      expect(serialized).not.toContain(card.id);
    }
  });

  it('returns an empty hand for an unknown viewer', () => {
    const state = setup3(BLUE_HAND, 'r-5-a');
    expect(toClientView(state, 'ghost').yourHand).toEqual([]);
  });
});

describe('bot', () => {
  it('returns null when it is not the bot turn', () => {
    const state = setup3(BLUE_HAND, 'r-5-a');
    expect(chooseBotAction(state, 'p2', 'normal')).toBeNull();
  });

  it('draws when no card is playable', () => {
    const state = setup3(BLUE_HAND, 'r-5-a');
    expect(chooseBotAction(state, 'p1', 'normal')).toEqual({ type: 'draw', playerId: 'p1' });
  });

  it('plays a legal card and declares UNO when reducing to one card', () => {
    let state = setup3(BLUE_HAND, 'r-5-a');
    state = setHand(state, 1, ['r-7-a', 'b-9-a']);

    const action = chooseBotAction(state, 'p1', 'normal');
    expect(action).toMatchObject({ type: 'play', playerId: 'p1', cardId: 'r-7-a', callUno: true });
    expect(act(state, action as GameAction).ok).toBe(true);
  });

  it('handles choosing-initial-color and pending wild4', () => {
    const choosing = setup3(BLUE_HAND, 'wild-a');
    expect(chooseBotAction(choosing, 'p1', 'hard')).toMatchObject({
      type: 'chooseColor',
      playerId: 'p1',
    });

    const wild4 = setup3(
      hand('b-1-a', 'b-2-a', 'b-3-a', 'b-4-a', 'b-6-a', 'b-7-a', 'wild4-a'),
      'r-5-a',
    );
    const pending = actOk(wild4, play('p1', 'wild4-a', { declaredColor: 'yellow' }));
    const action = chooseBotAction(pending, 'p2', 'normal');
    expect(['challenge', 'acceptWild4']).toContain(action?.type);
  });

  it('avoids bluffing with wild4 when another legal play exists', () => {
    let state = setup3(BLUE_HAND, 'r-5-a');
    state = setHand(state, 1, ['r-7-a', 'wild4-b']);

    for (const level of ['easy', 'normal', 'hard'] as BotLevel[]) {
      const action = chooseBotAction(state, 'p1', level);
      expect(action, level).toMatchObject({ type: 'play', cardId: 'r-7-a' });
    }
  });

  it('plays a drawn bluff wild4 when it is the only legal play', () => {
    const state = setup3(
      hand('r-0-a', 'r-9-a', 'r-6-b', 'r-8-b', 'r-3-b', 'r-4-b', 'b-2-a'),
      'r-5-a',
      { drawFirst: ['wild4-a'] },
    );
    const drawn = actOk(state, { type: 'draw', playerId: 'p1' });
    expect(drawn.drawnCardId).toBe('wild4-a');

    expect(chooseBotAction(drawn, 'p1', 'normal')).toMatchObject({
      type: 'play',
      cardId: 'wild4-a',
    });
  });

  it('plays the drawn card when it is playable', () => {
    const state = setup3(BLUE_HAND, 'r-5-a', { drawFirst: ['g-5-a'] });
    const drawn = actOk(state, { type: 'draw', playerId: 'p1' });
    expect(chooseBotAction(drawn, 'p1', 'normal')).toMatchObject({
      type: 'play',
      cardId: 'g-5-a',
    });
  });
});

describe('fuzz: full bot games', () => {
  const levels: BotLevel[] = ['easy', 'normal', 'hard', 'normal'];

  function assertActionLegal(state: GameState, action: GameAction): void {
    const playerId = 'playerId' in action ? action.playerId : '';
    const legal = getLegalActions(state, playerId);
    switch (action.type) {
      case 'play':
        expect(legal.playableCardIds).toContain(action.cardId);
        break;
      case 'draw':
        expect(legal.canDraw).toBe(true);
        break;
      case 'pass':
        expect(legal.canPass).toBe(true);
        break;
      case 'callUno':
        expect(legal.canCallUno).toBe(true);
        break;
      case 'challenge':
        expect(legal.canChallenge).toBe(true);
        break;
      case 'acceptWild4':
        expect(legal.canAcceptWild4).toBe(true);
        break;
      case 'chooseColor':
        expect(legal.mustChooseColor).toBe(true);
        break;
      default:
        break;
    }
  }

  it('plays 100 seeded full games to game-over without illegal moves or lost cards', () => {
    for (let seed = 1; seed <= 100; seed += 1) {
      const players: PlayerConfig[] = levels.map((level, index) => ({
        id: `p${index}`,
        name: `Bot${index}`,
        isBot: true,
        botLevel: level,
      }));

      let state = startRound(
        createGame(players, { targetScore: 100, rng: createRng(seed), roomId: `fuzz-${seed}` }),
      );

      let steps = 0;
      while (state.phase !== 'game-over' && steps < 20000) {
        steps += 1;
        expect(totalCards(state), `seed ${seed} step ${steps}`).toBe(108);
        expect(state.players.every((player) => player.hand.length >= 0)).toBe(true);

        if (state.phase === 'round-over') {
          state = beginNextRound(state);
          continue;
        }

        const player = state.players[state.currentPlayerIndex];
        const action = chooseBotAction(state, player.id, levels[state.currentPlayerIndex]);
        expect(action, `seed ${seed} step ${steps}`).not.toBeNull();
        if (!action) break;

        assertActionLegal(state, action);

        const result = applyAction(state, action);
        expect(
          result.ok,
          `seed ${seed} step ${steps} ${JSON.stringify(action)} -> ${
            result.ok ? '' : `${result.code} ${result.error}`
          }`,
        ).toBe(true);
        if (!result.ok) break;
        state = result.state;
      }

      expect(state.phase, `seed ${seed} did not finish`).toBe('game-over');
      expect(state.winnerId).not.toBeNull();
      expect(totalCards(state)).toBe(108);
      expect(state.log.length).toBeLessThanOrEqual(50);
    }
  });
});
