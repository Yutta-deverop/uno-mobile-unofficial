import { CaretLeft, Play } from '@phosphor-icons/react';
import { useEffect, useRef, useState } from 'react';

import type { BotLevel } from '@/game';
import type { Settings } from '@/storage/settings';
import { Avatar } from '../components/Avatar';
import { Button } from '../components/Button';
import { IconButton } from '../components/IconButton';
import { SegmentedControl } from '../components/SegmentedControl';

export interface BotSetupScreenProps {
  settings: Settings;
  onSettingsChange: (partial: Partial<Settings>) => void;
  onStart: () => void;
  onBack: () => void;
}

const PLAYER_OPTIONS = [
  { value: 2, label: '2人' },
  { value: 3, label: '3人' },
  { value: 4, label: '4人' },
] as const;

const LEVEL_OPTIONS = [
  { value: 'easy', label: 'やさしい' },
  { value: 'normal', label: 'ふつう' },
  { value: 'hard', label: 'つよい' },
] as const;

const TARGET_OPTIONS = [
  { value: 100, label: '100点' },
  { value: 300, label: '300点' },
  { value: 500, label: '500点' },
] as const;

export function BotSetupScreen({
  settings,
  onSettingsChange,
  onStart,
  onBack,
}: BotSetupScreenProps) {
  const [draft, setDraft] = useState(settings.name);
  const savedTimer = useRef<number | null>(null);
  const [saved, setSaved] = useState(false);

  useEffect(() => setDraft(settings.name), [settings.name]);
  useEffect(
    () => () => {
      if (savedTimer.current !== null) window.clearTimeout(savedTimer.current);
    },
    [],
  );

  const persistName = () => {
    const next = (draft.trim() || 'ゲスト').slice(0, 12);
    setDraft(next);
    if (next !== settings.name) {
      onSettingsChange({ name: next });
      setSaved(true);
      if (savedTimer.current !== null) window.clearTimeout(savedTimer.current);
      savedTimer.current = window.setTimeout(() => setSaved(false), 1600);
    }
  };

  const start = () => {
    const next = (draft.trim() || 'ゲスト').slice(0, 12);
    if (next !== settings.name) onSettingsChange({ name: next });
    onStart();
  };

  const cpuCount = settings.botCount;
  const cpuLabel =
    cpuCount === 1 ? 'あなた + CPU 1体' : `あなた + CPU ${cpuCount}体`;

  return (
    <div className="screen setup">
      <header className="screen-head">
        <IconButton label="ホームに戻る" onClick={onBack}>
          <CaretLeft size={22} weight="bold" aria-hidden="true" />
        </IconButton>
        <h1 className="screen-head__title">ボット対戦</h1>
      </header>

      <main className="setup__main">
        <div className="seat-preview" aria-hidden="true">
          <div className="seat-preview__seat">
            <Avatar name={draft || 'あなた'} size="lg" />
            <span>あなた</span>
          </div>
          {Array.from({ length: cpuCount }, (_, index) => (
            <div className="seat-preview__seat" key={index}>
              <Avatar name={`CPU ${index + 1}`} size="lg" />
              <span>CPU {index + 1}</span>
            </div>
          ))}
        </div>
        <p className="setup__summary">{cpuLabel}</p>

        <section className="field">
          <label className="field__label" htmlFor="setup-name">
            プレイヤー名
          </label>
          <input
            id="setup-name"
            className="text-input"
            value={draft}
            maxLength={12}
            autoComplete="nickname"
            enterKeyHint="done"
            placeholder="ゲスト"
            onChange={(event) => setDraft(event.target.value.slice(0, 12))}
            onBlur={persistName}
            onKeyDown={(event) => {
              if (event.key === 'Enter') event.currentTarget.blur();
            }}
          />
          <p className="field__hint" aria-live="polite">
            {saved ? '保存しました' : '1〜12文字。空白のみは「ゲスト」になります。'}
          </p>
        </section>

        <section className="field">
          <span className="field__label">人数</span>
          <SegmentedControl
            label="人数"
            options={PLAYER_OPTIONS}
            value={settings.botCount + 1}
            onChange={(value) => onSettingsChange({ botCount: value - 1 })}
          />
          <p className="field__hint">あなたを含めた人数です。CPU は最大3体。</p>
        </section>

        <section className="field">
          <span className="field__label">難易度</span>
          <SegmentedControl
            label="難易度"
            options={LEVEL_OPTIONS}
            value={settings.botLevel}
            onChange={(value) => onSettingsChange({ botLevel: value as BotLevel })}
          />
          <p className="field__hint">
            {settings.botLevel === 'easy'
              ? 'CPU はのんびり。はじめての1戦に。'
              : settings.botLevel === 'hard'
                ? 'CPU は本気。チャレンジも積極的に。'
                : 'ほどよい手ごたえ。標準設定です。'}
          </p>
        </section>

        <section className="field">
          <span className="field__label">目標点</span>
          <SegmentedControl
            label="目標点"
            options={TARGET_OPTIONS}
            value={settings.targetScore}
            onChange={(value) => onSettingsChange({ targetScore: value })}
          />
          <p className="field__hint">誰かが目標点に到達するとゲーム終了。同点なら続行。</p>
        </section>
      </main>

      <div className="sticky-cta">
        <Button
          variant="primary"
          size="lg"
          full
          icon={<Play size={20} weight="fill" aria-hidden="true" />}
          onClick={start}
        >
          ゲーム開始
        </Button>
      </div>
    </div>
  );
}
