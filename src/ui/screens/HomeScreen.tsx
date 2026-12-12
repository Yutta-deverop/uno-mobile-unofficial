import {
  CaretRight,
  ClockCounterClockwise,
  GearSix,
  Robot,
  UsersThree,
  WifiHigh,
} from '@phosphor-icons/react';
import { useEffect, useRef, useState } from 'react';

import type { Settings } from '@/storage/settings';
import { BrandLogo } from '../components/BrandLogo';
import { IconButton } from '../components/IconButton';
import { InstallPrompt } from '../components/InstallPrompt';
import { APP_VERSION } from '../version';

export interface HomeScreenProps {
  settings: Settings;
  onSettingsChange: (partial: Partial<Settings>) => void;
  onOpenHistory: () => void;
  onOpenSettings: () => void;
  onBot: () => void;
  onOnline: (mode: 'online' | 'near') => void;
}

export function HomeScreen({
  settings,
  onSettingsChange,
  onOpenHistory,
  onOpenSettings,
  onBot,
  onOnline,
}: HomeScreenProps) {
  const [draft, setDraft] = useState(settings.name);
  const [saved, setSaved] = useState(false);
  const saveTimer = useRef<number | null>(null);

  useEffect(() => {
    setDraft(settings.name);
  }, [settings.name]);

  useEffect(
    () => () => {
      if (saveTimer.current !== null) window.clearTimeout(saveTimer.current);
    },
    [],
  );

  const flashSaved = () => {
    setSaved(true);
    if (saveTimer.current !== null) window.clearTimeout(saveTimer.current);
    saveTimer.current = window.setTimeout(() => setSaved(false), 1800);
  };

  const commitName = () => {
    const next = (draft.trim() || 'ゲスト').slice(0, 12);
    setDraft(next);
    if (next !== settings.name) {
      onSettingsChange({ name: next });
      flashSaved();
    }
  };

  return (
    <div className="screen home">
      <header className="home__top">
        <span className="home__top-spacer" />
        <IconButton label="プレイ履歴を開く" onClick={onOpenHistory}>
          <ClockCounterClockwise size={22} weight="bold" aria-hidden="true" />
        </IconButton>
        <IconButton label="設定を開く" onClick={onOpenSettings}>
          <GearSix size={22} weight="bold" aria-hidden="true" />
        </IconButton>
      </header>

      <main className="home__main">
        <div className="home__brand">
          <BrandLogo />
        </div>

        <section className="name-card" aria-labelledby="player-name-label">
          <div className="name-card__head">
            <label className="name-card__label" htmlFor="player-name" id="player-name-label">
              プレイヤー名
            </label>
            <span className="name-card__count" aria-hidden="true">
              {draft.length}/12
            </span>
          </div>
          <input
            id="player-name"
            className="text-input name-card__input"
            value={draft}
            maxLength={12}
            autoComplete="nickname"
            enterKeyHint="done"
            placeholder="ゲスト"
            onChange={(event) => setDraft(event.target.value.slice(0, 12))}
            onBlur={commitName}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.currentTarget.blur();
              }
            }}
          />
          <p className="name-card__status" aria-live="polite">
            {saved ? '保存しました' : 'オンラインとボット対戦で使われます'}
          </p>
        </section>

        <nav className="mode-list" aria-label="対戦モード">
          <button type="button" className="mode-card" onClick={onBot}>
            <span className="mode-card__icon mode-card__icon--red" aria-hidden="true">
              <Robot size={26} weight="duotone" />
            </span>
            <span className="mode-card__body">
              <span className="mode-card__title">ボット対戦</span>
              <span className="mode-card__desc">1人でじっくり。CPU 1〜3体。</span>
            </span>
            <CaretRight size={20} weight="bold" aria-hidden="true" />
          </button>

          <button type="button" className="mode-card" onClick={() => onOnline('online')}>
            <span className="mode-card__icon mode-card__icon--blue" aria-hidden="true">
              <UsersThree size={26} weight="duotone" />
            </span>
            <span className="mode-card__body">
              <span className="mode-card__title">オンライン対戦</span>
              <span className="mode-card__desc">ルームコードで友だちと。</span>
            </span>
            <CaretRight size={20} weight="bold" aria-hidden="true" />
          </button>

          <button type="button" className="mode-card" onClick={() => onOnline('near')}>
            <span className="mode-card__icon mode-card__icon--green" aria-hidden="true">
              <WifiHigh size={26} weight="duotone" />
            </span>
            <span className="mode-card__body">
              <span className="mode-card__title">
                近距離対戦
                <span className="mode-card__badge">同じWi-Fi</span>
              </span>
              <span className="mode-card__desc">QRコードで集まって遊ぶ。</span>
            </span>
            <CaretRight size={20} weight="bold" aria-hidden="true" />
          </button>
        </nav>

        <InstallPrompt settings={settings} onSettingsChange={onSettingsChange} />

        <footer className="home__footer">
          <p className="legal">
            UNO は Mattel の商標です。本アプリは非公式のファンメイドです。
          </p>
          <p className="legal legal--version">v{APP_VERSION}</p>
        </footer>
      </main>
    </div>
  );
}
