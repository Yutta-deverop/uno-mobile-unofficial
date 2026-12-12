import { useEffect, useRef, useState } from 'react';

import { applyReduceMotion, loadSettings, saveSettings, type Settings } from './storage/settings';
import { BotMatchScreen } from './ui/screens/BotMatchScreen';
import { BotSetupScreen } from './ui/screens/BotSetupScreen';
import { HistoryScreen } from './ui/screens/HistoryScreen';
import { HomeScreen } from './ui/screens/HomeScreen';
import { OnlineScreen } from './ui/screens/OnlineScreen';
import { SettingsScreen } from './ui/screens/SettingsScreen';
import { setHapticsEnabled, setSoundEnabled } from './ui/sound';

type Screen = 'home' | 'bot-setup' | 'bot-match' | 'online' | 'history' | 'settings';

const SCREENS: readonly Screen[] = [
  'home',
  'bot-setup',
  'bot-match',
  'online',
  'history',
  'settings',
];

function isScreen(value: unknown): value is Screen {
  return typeof value === 'string' && (SCREENS as readonly string[]).includes(value);
}

function readRoomFromUrl(): string {
  try {
    const code = new URLSearchParams(window.location.search).get('room') ?? '';
    return code.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);
  } catch {
    return '';
  }
}

export default function App() {
  const initialRoom = useRef(readRoomFromUrl());
  const initialScreen = useRef<Screen>(initialRoom.current ? 'online' : 'home');

  const [settings, setSettings] = useState<Settings>(() => loadSettings());
  const [screen, setScreen] = useState<Screen>(initialScreen.current);
  const [onlineMode, setOnlineMode] = useState<'online' | 'near'>('online');
  const [initialRoomCode, setInitialRoomCode] = useState(initialRoom.current);

  const updateSettings = (partial: Partial<Settings>) => {
    setSettings((previous) => saveSettings({ ...previous, ...partial }));
  };

  // Keep runtime modules in sync with persisted settings.
  useEffect(() => {
    setSoundEnabled(settings.sound);
    setHapticsEnabled(settings.haptics);
    applyReduceMotion(settings.reduceMotion);
  }, [settings.sound, settings.haptics, settings.reduceMotion]);

  // One-shot bootstrap: normalise the URL and wire browser back to screen state.
  useEffect(() => {
    try {
      const url = new URL(window.location.href);
      url.searchParams.delete('room');
      window.history.replaceState(
        { unoScreen: initialScreen.current, onlineMode: 'online' },
        '',
        `${url.pathname}${url.search}${url.hash}`,
      );
    } catch {
      // history unavailable
    }

    const onPopState = (event: PopStateEvent) => {
      const state = event.state as { unoScreen?: unknown; onlineMode?: unknown } | null;
      const next = state?.unoScreen;
      if (state?.onlineMode === 'online' || state?.onlineMode === 'near') {
        setOnlineMode(state.onlineMode);
      }
      setScreen(isScreen(next) ? next : 'home');
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  // The deep-link code is consumed by OnlineScreen's initial state; do not
  // re-prefill it when the player later re-enters the online screen.
  useEffect(() => {
    if (!initialRoomCode) return;
    const timer = window.setTimeout(() => setInitialRoomCode(''), 0);
    return () => window.clearTimeout(timer);
  }, [initialRoomCode]);

  const navigate = (next: Screen, options?: { mode?: 'online' | 'near'; roomCode?: string }) => {
    const mode = options?.mode ?? onlineMode;
    if (options?.mode) setOnlineMode(options.mode);
    if (next === 'online') {
      setInitialRoomCode(options?.roomCode ?? '');
    }
    try {
      const url = new URL(window.location.href);
      url.searchParams.delete('room');
      window.history.pushState(
        { unoScreen: next, onlineMode: mode },
        '',
        `${url.pathname}${url.search}${url.hash}`,
      );
    } catch {
      // ignore
    }
    setScreen(next);
    window.scrollTo({ top: 0, behavior: 'auto' });
  };

  const goHome = () => navigate('home');

  let content: JSX.Element;
  switch (screen) {
    case 'bot-setup':
      content = (
        <BotSetupScreen
          settings={settings}
          onSettingsChange={updateSettings}
          onStart={() => navigate('bot-match')}
          onBack={goHome}
        />
      );
      break;
    case 'bot-match':
      content = (
        <BotMatchScreen settings={settings} onSettingsChange={updateSettings} onHome={goHome} />
      );
      break;
    case 'online':
      content = (
        <OnlineScreen
          key={onlineMode}
          settings={settings}
          onSettingsChange={updateSettings}
          mode={onlineMode}
          initialRoomCode={initialRoomCode}
          onHome={goHome}
        />
      );
      break;
    case 'history':
      content = <HistoryScreen onBack={goHome} onPlay={() => navigate('bot-setup')} />;
      break;
    case 'settings':
      content = (
        <SettingsScreen
          settings={settings}
          onSettingsChange={updateSettings}
          onBack={goHome}
        />
      );
      break;
    case 'home':
    default:
      content = (
        <HomeScreen
          settings={settings}
          onSettingsChange={updateSettings}
          onOpenHistory={() => navigate('history')}
          onOpenSettings={() => navigate('settings')}
          onBot={() => navigate('bot-setup')}
          onOnline={(mode) => navigate('online', { mode })}
        />
      );
      break;
  }

  return (
    <div className="app">
      <div className="screen-shell" key={screen === 'online' ? `online-${onlineMode}` : screen}>
        {content}
      </div>
    </div>
  );
}
