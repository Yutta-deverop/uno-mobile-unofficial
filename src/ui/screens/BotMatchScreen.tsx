import { useEffect, useRef, useState } from 'react';

import { useBotGame } from '@/session';
import { addMatch, newMatchId, type MatchRecord } from '@/storage/history';
import type { Settings } from '@/storage/settings';
import { Button } from '../components/Button';
import { GameTable } from '../components/GameTable';

export interface BotMatchScreenProps {
  settings: Settings;
  onSettingsChange: (partial: Partial<Settings>) => void;
  onHome: () => void;
}

export function BotMatchScreen({ settings, onSettingsChange, onHome }: BotMatchScreenProps) {
  const { view, events, error, start, send, nextRound, restart } = useBotGame({
    playerName: settings.name,
    botCount: settings.botCount,
    botLevel: settings.botLevel,
    targetScore: settings.targetScore,
  });

  const startedRef = useRef(false);
  const startTimeRef = useRef(Date.now());
  const savedRef = useRef(false);
  const [historySaved, setHistorySaved] = useState(false);

  useEffect(() => {
    if (startedRef.current) return;
    startedRef.current = true;
    startTimeRef.current = Date.now();
    start();
  }, [start]);

  useEffect(() => {
    if (!view || view.phase !== 'game-over' || savedRef.current) return;
    savedRef.current = true;

    const you = view.players.find((player) => player.id === view.youId);
    const winner = view.players.find((player) => player.id === view.winnerId);
    const record: MatchRecord = {
      id: newMatchId(),
      playedAt: Date.now(),
      mode: 'bot',
      playerName: you?.name ?? settings.name,
      opponents: view.players
        .filter((player) => player.id !== view.youId)
        .map((player) => ({ name: player.name, isBot: player.isBot })),
      rounds: view.roundNumber,
      finalScores: view.players.map((player) => ({
        name: player.name,
        score: player.score,
        playerId: player.id,
      })),
      winnerName: winner?.name ?? '勝者',
      playerId: you?.id,
      winnerId: view.winnerId ?? undefined,
      durationSec: Math.max(1, Math.round((Date.now() - startTimeRef.current) / 1000)),
      reachedTarget: Boolean(winner && winner.score >= view.targetScore),
    };
    addMatch(record);
    setHistorySaved(true);
  }, [view, settings.name]);

  const handleRestart = () => {
    savedRef.current = false;
    setHistorySaved(false);
    startTimeRef.current = Date.now();
    restart();
  };

  if (!view) {
    return (
      <div className="screen center-screen">
        <p className="center-screen__text">ゲームを準備しています…</p>
        {error ? (
          <>
            <p className="form-error" role="alert">
              {error}
            </p>
            <div className="center-screen__actions">
              <Button variant="secondary" onClick={onHome}>
                ホームへ
              </Button>
              <Button variant="primary" onClick={start}>
                もう一度
              </Button>
            </div>
          </>
        ) : null}
      </div>
    );
  }

  return (
    <GameTable
      mode="bot"
      view={view}
      events={events}
      error={error}
      settings={settings}
      onSettingsChange={onSettingsChange}
      onSend={send}
      onLeave={onHome}
      onHome={onHome}
      onNextRound={nextRound}
      canNextRound
      onRestart={handleRestart}
      historySaved={historySaved}
    />
  );
}
