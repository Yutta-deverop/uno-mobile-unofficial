import { Trophy } from '@phosphor-icons/react';
import { useId, useRef } from 'react';

import type { ClientGameState } from '@/game';
import { useDialogFocus } from '../useFocusTrap';
import { Button } from './Button';
import { Confetti } from './Confetti';
import { ScoreRow } from './ScoreRow';

export interface ResultOverlayProps {
  view: ClientGameState;
  gained: number | null;
  historySaved?: boolean;
  canNextRound?: boolean;
  onNextRound?: () => void;
  onRestart?: () => void;
  onHome: () => void;
  /** Online non-host sees a waiting message instead of a next button. */
  waitingForHost?: boolean;
}

export function ResultOverlay({
  view,
  gained,
  historySaved = false,
  canNextRound = false,
  onNextRound,
  onRestart,
  onHome,
  waitingForHost = false,
}: ResultOverlayProps) {
  const titleId = useId();
  const primaryRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const gameOver = view.phase === 'game-over';
  const winnerId = gameOver ? view.winnerId : view.roundWinnerId;
  const winner = view.players.find((player) => player.id === winnerId);
  const youWon = winnerId === view.youId;
  const sorted = gameOver
    ? [...view.players].sort((a, b) => b.score - a.score)
    : view.players;

  // Trap focus inside the result dialog and ignore Escape (a decision is required).
  useDialogFocus(true, () => {}, panelRef);

  return (
    <div className="result" role="dialog" aria-modal="true" aria-labelledby={titleId}>
      {youWon ? <Confetti /> : null}
      <div ref={panelRef} className="result__panel">
        <span className="result__eyebrow">
          {gameOver ? `ゲーム終了 · 目標 ${view.targetScore}点` : `ラウンド ${view.roundNumber} 終了`}
        </span>
        <div className={`result__icon ${youWon ? 'result__icon--win' : ''}`} aria-hidden="true">
          <Trophy size={34} weight="duotone" />
        </div>
        <h2 id={titleId} className="result__title">
          {gameOver
            ? `${winner?.name ?? '勝者'} の勝利！`
            : `${winner?.name ?? '勝者'} がラウンドを獲得`}
        </h2>
        {gameOver ? (
          <p className="result__lead">
            {youWon ? '目標点に到達しました。おめでとうございます！' : `目標 ${view.targetScore}点に到達しました。`}
          </p>
        ) : (
          <p className="result__lead">
            {youWon ? 'あなたの勝ち！' : ''}
            {typeof gained === 'number' ? ` +${gained}点` : ''}
          </p>
        )}

        <div className="result__scores" aria-label="スコア">
          {sorted.map((player) => (
            <ScoreRow
              key={player.id}
              name={player.name}
              score={player.score}
              handCount={gameOver ? undefined : player.handCount}
              highlight={player.id === view.youId}
              winner={player.id === winnerId}
              isBot={player.isBot}
              you={player.id === view.youId}
              disconnected={!player.connected}
            />
          ))}
        </div>

        {historySaved ? <p className="result__note">プレイ履歴に保存しました。</p> : null}

        <div className="result__actions">
          {gameOver ? (
            onRestart ? (
              <>
                <Button ref={primaryRef} variant="primary" size="lg" full onClick={onRestart}>
                  もう一度
                </Button>
                <Button variant="secondary" size="lg" full onClick={onHome}>
                  ホームへ
                </Button>
              </>
            ) : (
              <Button ref={primaryRef} variant="primary" size="lg" full onClick={onHome}>
                ホームへ
              </Button>
            )
          ) : (
            <>
              {canNextRound && onNextRound ? (
                <Button ref={primaryRef} variant="primary" size="lg" full onClick={onNextRound}>
                  次のラウンド
                </Button>
              ) : waitingForHost ? (
                <p className="result__waiting" role="status">
                  ホストが次のラウンドを開始するのを待っています。
                </p>
              ) : null}
              <Button
                ref={canNextRound && onNextRound ? undefined : primaryRef}
                variant={canNextRound && onNextRound ? 'secondary' : 'primary'}
                size="lg"
                full
                onClick={onHome}
              >
                ホームへ
              </Button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
