import { CaretLeft } from '@phosphor-icons/react';
import { useEffect, useRef, useState } from 'react';

import type { BotLevel } from '@/game';
import { clearHistory } from '@/storage/history';
import {
  resetSettings,
  type Settings,
} from '@/storage/settings';
import { Button } from '../components/Button';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { IconButton } from '../components/IconButton';
import { InstallPrompt } from '../components/InstallPrompt';
import { SegmentedControl } from '../components/SegmentedControl';
import { Toast, type ToastMessage } from '../components/Toast';
import { Toggle } from '../components/Toggle';
import { APP_VERSION } from '../version';

export interface SettingsScreenProps {
  settings: Settings;
  onSettingsChange: (partial: Partial<Settings>) => void;
  onBack: () => void;
}

type ConfirmKind = 'history' | 'settings' | null;

export function SettingsScreen({ settings, onSettingsChange, onBack }: SettingsScreenProps) {
  const [draft, setDraft] = useState(settings.name);
  const [saved, setSaved] = useState(false);
  const [confirm, setConfirm] = useState<ConfirmKind>(null);
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const saveTimer = useRef<number | null>(null);

  useEffect(() => setDraft(settings.name), [settings.name]);
  useEffect(
    () => () => {
      if (saveTimer.current !== null) window.clearTimeout(saveTimer.current);
    },
    [],
  );

  const flashSaved = () => {
    setSaved(true);
    if (saveTimer.current !== null) window.clearTimeout(saveTimer.current);
    saveTimer.current = window.setTimeout(() => setSaved(false), 1600);
  };

  const commitName = () => {
    const next = (draft.trim() || 'ゲスト').slice(0, 12);
    setDraft(next);
    if (next !== settings.name) {
      onSettingsChange({ name: next });
      flashSaved();
    }
  };

  const resetAllSettings = () => {
    const next = resetSettings();
    onSettingsChange(next);
    setConfirm(null);
    setToast({ id: `${Date.now()}`, text: '設定を初期化しました' });
  };

  const clearAllHistory = () => {
    clearHistory();
    setConfirm(null);
    setToast({ id: `${Date.now()}`, text: 'プレイ履歴を削除しました' });
  };

  return (
    <div className="screen settings">
      <Toast message={toast} onDone={() => setToast(null)} />
      <header className="screen-head">
        <IconButton label="ホームに戻る" onClick={onBack}>
          <CaretLeft size={22} weight="bold" aria-hidden="true" />
        </IconButton>
        <h1 className="screen-head__title">設定</h1>
      </header>

      <main className="settings__main">
        <section className="settings-group" aria-labelledby="settings-player">
          <h2 id="settings-player" className="settings-group__title">
            プレイヤー
          </h2>
          <div className="settings-card">
            <label className="field__label" htmlFor="settings-name">
              プレイヤー名
            </label>
            <input
              id="settings-name"
              className="text-input"
              value={draft}
              maxLength={12}
              autoComplete="nickname"
              enterKeyHint="done"
              onChange={(event) => setDraft(event.target.value.slice(0, 12))}
              onBlur={commitName}
              onKeyDown={(event) => {
                if (event.key === 'Enter') event.currentTarget.blur();
              }}
            />
            <p className="field__hint" aria-live="polite">
              {saved ? '保存しました' : '1〜12文字。ボット・オンライン共通です。'}
            </p>
          </div>
        </section>

        <section className="settings-group" aria-labelledby="settings-feedback">
          <h2 id="settings-feedback" className="settings-group__title">
            サウンドと触感
          </h2>
          <div className="settings-card">
            <Toggle
              label="効果音"
              description="操作音・カードを出す音・勝利音"
              checked={settings.sound}
              onChange={(value) => onSettingsChange({ sound: value })}
            />
            <Toggle
              label="振動"
              description="対応端末のみ。短いフィードバック"
              checked={settings.haptics}
              onChange={(value) => onSettingsChange({ haptics: value })}
            />
            <Toggle
              label="アニメーション低減"
              description="紙吹雪や動きを控えめにします"
              checked={settings.reduceMotion}
              onChange={(value) => onSettingsChange({ reduceMotion: value })}
            />
          </div>
        </section>

        <section className="settings-group" aria-labelledby="settings-bot">
          <h2 id="settings-bot" className="settings-group__title">
            デフォルトのボット対戦
          </h2>
          <div className="settings-card settings-card--stack">
            <span className="field__label field__label--sub">人数</span>
            <SegmentedControl
              label="デフォルトの人数"
              options={[
                { value: 2, label: '2人' },
                { value: 3, label: '3人' },
                { value: 4, label: '4人' },
              ]}
              value={settings.botCount + 1}
              onChange={(value) => onSettingsChange({ botCount: value - 1 })}
            />
            <span className="field__label field__label--sub">難易度</span>
            <SegmentedControl
              label="デフォルトの難易度"
              options={[
                { value: 'easy', label: 'やさしい' },
                { value: 'normal', label: 'ふつう' },
                { value: 'hard', label: 'つよい' },
              ]}
              value={settings.botLevel}
              onChange={(value) => onSettingsChange({ botLevel: value as BotLevel })}
            />
            <span className="field__label field__label--sub">目標点</span>
            <SegmentedControl
              label="デフォルトの目標点"
              options={[
                { value: 100, label: '100点' },
                { value: 300, label: '300点' },
                { value: 500, label: '500点' },
              ]}
              value={settings.targetScore}
              onChange={(value) => onSettingsChange({ targetScore: value })}
            />
          </div>
        </section>

        <section className="settings-group" aria-labelledby="settings-install">
          <h2 id="settings-install" className="settings-group__title">
            アプリのインストール
          </h2>
          <div className="settings-card">
            <InstallPrompt
              settings={settings}
              onSettingsChange={onSettingsChange}
              variant="settings"
            />
          </div>
        </section>

        <section className="settings-group" aria-labelledby="settings-data">
          <h2 id="settings-data" className="settings-group__title">
            データ
          </h2>
          <div className="settings-card">
            <div className="settings-row">
              <div>
                <span className="toggle-row__label">プレイ履歴</span>
                <span className="toggle-row__desc">最新50件を端末に保存しています</span>
              </div>
              <Button variant="danger" onClick={() => setConfirm('history')}>
                削除
              </Button>
            </div>
            <div className="settings-row">
              <div>
                <span className="toggle-row__label">設定</span>
                <span className="toggle-row__desc">名前・音・振動などを初期値に戻します</span>
              </div>
              <Button variant="danger" onClick={() => setConfirm('settings')}>
                初期化
              </Button>
            </div>
          </div>
        </section>

        <section className="settings-group" aria-labelledby="settings-about">
          <h2 id="settings-about" className="settings-group__title">
            このアプリについて
          </h2>
          <div className="settings-card">
            <div className="settings-row">
              <span className="toggle-row__label">バージョン</span>
              <span className="settings-row__value">v{APP_VERSION}</span>
            </div>
            <p className="settings-note">
              ボット対戦はオフラインでも遊べます。オンライン・近距離対戦には WebSocket
              サーバーへの接続が必要です。
            </p>
            <p className="settings-note">
              プレイ履歴と設定はこの端末の localStorage にだけ保存されます。アカウント登録や
              トラッキングはありません。
            </p>
            <p className="legal">
              UNO は Mattel の商標です。本アプリは非公式のファンメイドです。
            </p>
          </div>
        </section>
      </main>

      <ConfirmDialog
        open={confirm === 'history'}
        title="プレイ履歴を削除しますか？"
        description="すべての対戦履歴を削除します。この操作は取り消せません。"
        confirmLabel="履歴を削除"
        danger
        onCancel={() => setConfirm(null)}
        onConfirm={clearAllHistory}
      />
      <ConfirmDialog
        open={confirm === 'settings'}
        title="設定を初期化しますか？"
        description="プレイヤー名・音・振動・アプリの設定を初期値に戻します。履歴は削除されません。"
        confirmLabel="初期化する"
        danger
        onCancel={() => setConfirm(null)}
        onConfirm={resetAllSettings}
      />
    </div>
  );
}
