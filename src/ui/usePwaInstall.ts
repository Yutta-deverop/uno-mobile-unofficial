import { useCallback, useEffect, useState } from 'react';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

interface InstallState {
  canInstall: boolean;
  promptInstall: () => Promise<'accepted' | 'dismissed' | 'unavailable'>;
  isIOS: boolean;
  isStandalone: boolean;
}

let deferredPrompt: BeforeInstallPromptEvent | null = null;
let installed = false;
const listeners = new Set<() => void>();

function notify(): void {
  for (const listener of listeners) listener();
}

if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    deferredPrompt = event as BeforeInstallPromptEvent;
    notify();
  });
  window.addEventListener('appinstalled', () => {
    installed = true;
    deferredPrompt = null;
    notify();
  });
}

function detectStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const displayMode = window.matchMedia('(display-mode: standalone)').matches;
    const navigatorStandalone = Boolean(
      (navigator as Navigator & { standalone?: boolean }).standalone,
    );
    return displayMode || navigatorStandalone;
  } catch {
    return false;
  }
}

function detectIOS(): boolean {
  if (typeof navigator === 'undefined') return false;
  const userAgent = navigator.userAgent.toLowerCase();
  const isIPad = /ipad/.test(userAgent);
  const isIPhoneIPod = /iphone|ipod/.test(userAgent);
  const isMacWithTouch =
    /macintosh/.test(userAgent) && typeof document !== 'undefined' && 'ontouchend' in document;
  return isIPad || isIPhoneIPod || isMacWithTouch;
}

/**
 * Captures `beforeinstallprompt` (without auto-prompting) and exposes install
 * affordances. The deferred event lives at module scope so every consumer sees
 * the same prompt.
 */
export function usePwaInstall(): InstallState {
  const [canInstall, setCanInstall] = useState(Boolean(deferredPrompt) && !installed);
  const [isStandalone, setIsStandalone] = useState(detectStandalone);

  useEffect(() => {
    const update = () => {
      setCanInstall(Boolean(deferredPrompt) && !installed);
      setIsStandalone(detectStandalone());
    };
    listeners.add(update);
    update();
    const media =
      typeof window !== 'undefined'
        ? window.matchMedia('(display-mode: standalone)')
        : null;
    media?.addEventListener?.('change', update);
    return () => {
      listeners.delete(update);
      media?.removeEventListener?.('change', update);
    };
  }, []);

  const promptInstall = useCallback(async (): Promise<'accepted' | 'dismissed' | 'unavailable'> => {
    const event = deferredPrompt;
    if (!event) return 'unavailable';
    try {
      await event.prompt();
      const choice = await event.userChoice;
      deferredPrompt = null;
      if (choice.outcome === 'accepted') installed = true;
      notify();
      return choice.outcome;
    } catch {
      return 'unavailable';
    }
  }, []);

  return {
    canInstall,
    promptInstall,
    isIOS: detectIOS(),
    isStandalone,
  };
}
