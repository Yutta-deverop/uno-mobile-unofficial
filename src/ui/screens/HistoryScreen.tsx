import { Cards, CaretLeft, Clock, Trash } from '@phosphor-icons/react';
import { useCallback, useState } from 'react';

import {
  clearHistory,
  loadHistory,
  removeMatch,
  type MatchRecord,
} from '@/storage/history';
import { Button } from '../components/Button';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { IconButton } from '../components/IconButton';
import { Toast, type ToastMessage } from '../components/Toast';

export interface HistoryScreenProps {
  onBack: () => void;
  onPlay: () => void;
}

function formatDate(value: number): string {
  try {
    return new Intl.DateTimeFormat('ja-JP', {
      month: 'numeric',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(value));
  } catch {
    return '';
  }
}

function formatDuration(seconds: number): string {
  const total = Math.max(0, Math.round(seconds));
  const minutes = Math.floor(total / 60);
  const rest = total % 60;
  return `${minutes}:${String(rest).padStart(2, '0')}`;
}

function modeLabel(record: MatchRecord): string {
  return record.mode === 'bot' ? 'ボット対戦' : 'オンライン対戦';
}

export function HistoryScreen({ onBack, onPlay }: HistoryScreenProps) {
  const [records, setRecords] = useState<MatchRecord[]>(() => loadHistory());
  const [clearOpen, setClearOpen] = useState(false);
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const clearToast = useCallback(() => setToast(null), []);
  const pushToast = (text: string) =>
    setToast({ id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, text });

  const deleteOne = (record: MatchRecord) => {
    setRecords(removeMatch(record.id));
    pushToast('履歴を1件削除しました');
  };

  const clearAll = () => {
    setRecords(clearHistory());
    setClearOpen(false);
    pushToast('履歴をすべて削除しました');
  };

  return (
    <div className="screen history">
      <Toast message={toast} onDone={clearToast} />
      <header className="screen-head">
        <IconButton label="ホームに戻る" onClick={onBack}>
          <CaretLeft size={22} weight="bold" aria-hidden="true" />
        </IconButton>
        <h1 className="screen-head__title">プレイ履歴</h1>
        {records.length > 0 ? (
          <Button variant="ghost" size="md" onClick={() => setClearOpen(true)}>
            全削除
          </Button>
        ) : null}
      </header>

      {records.length === 0 ? (
        <div className="empty-state">
          <span className="empty-state__icon" aria-hidden="true">
            <Cards size={48} weight="duotone" />
          </span>
          <h2 className="empty-state__title">まだ対戦履歴がありません</h2>
          <p className="empty-state__text">
            ボット対戦かオンライン対戦を完了すると、ここに結果が残ります（最新50件）。
          </p>
          <Button variant="primary" size="lg" onClick={onPlay}>
            対戦をはじめる
          </Button>
        </div>
      ) : (
        <main className="history__main">
          <p className="history__count" role="status">
            {records.length} 件（最新50件まで保存）
          </p>
          <ul className="history-list">
            {records.map((record) => {
              const ownScore =
                (record.playerId
                  ? record.finalScores.find((score) => score.playerId === record.playerId)?.score
                  : undefined) ??
                record.finalScores.find((score) => score.name === record.playerName)?.score ??
                0;
              const won =
                record.playerId && record.winnerId
                  ? record.winnerId === record.playerId
                  : record.winnerName === record.playerName;
              return (
                <li key={record.id} className="history-item">
                  <div className="history-item__top">
                    <span className="history-item__mode">{modeLabel(record)}</span>
                    <span className="history-item__date">
                      <Clock size={13} weight="bold" aria-hidden="true" />
                      {formatDate(record.playedAt)}
                    </span>
                    <IconButton
                      label={`${formatDate(record.playedAt)} の履歴を削除`}
                      className="history-item__delete"
                      onClick={() => deleteOne(record)}
                    >
                      <Trash size={18} weight="bold" aria-hidden="true" />
                    </IconButton>
                  </div>
                  <div className="history-item__bottom">
                    <span
                      className={`result-badge ${won ? 'result-badge--win' : 'result-badge--loss'}`}
                    >
                      {won ? '勝ち' : '負け'}
                    </span>
                    <span className="history-item__score">
                      あなた <strong>{ownScore}</strong>点
                    </span>
                    <span className="history-item__meta">
                      {record.rounds}R · {formatDuration(record.durationSec)} · 勝者 {record.winnerName}
                    </span>
                  </div>
                </li>
              );
            })}
          </ul>
        </main>
      )}

      <ConfirmDialog
        open={clearOpen}
        title="履歴をすべて削除しますか？"
        description="この操作は取り消せません。設定は削除されません。"
        confirmLabel="すべて削除"
        danger
        onCancel={() => setClearOpen(false)}
        onConfirm={clearAll}
      />
    </div>
  );
}
