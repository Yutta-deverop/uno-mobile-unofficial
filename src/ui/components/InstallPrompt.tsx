import { DeviceMobile, DownloadSimple, ShareNetwork, X } from '@phosphor-icons/react';
import { useState } from 'react';

import type { Settings } from '@/storage/settings';
import { usePwaInstall } from '../usePwaInstall';
import { Button } from './Button';
import { IconButton } from './IconButton';
import { Modal } from './Modal';

export interface InstallPromptProps {
  settings: Settings;
  onSettingsChange: (partial: Partial<Settings>) => void;
  variant?: 'card' | 'settings';
}

const IOS_STEPS = [
  'Safari の共有ボタン（□に↑）をタップします。',
  'メニューから「ホーム画面に追加」を選びます。',
  '右上の「追加」をタップすると、ホーム画面に UNO が追加されます。',
];

/**
 * Install affordance. Android uses the captured beforeinstallprompt; iOS gets
 * an illustrated three-step guide. Hidden once installed/standalone.
 */
export function InstallPrompt({ settings, onSettingsChange, variant = 'card' }: InstallPromptProps) {
  const { canInstall, promptInstall, isIOS, isStandalone } = usePwaInstall();
  const [iosOpen, setIosOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  const install = async () => {
    setBusy(true);
    const result = await promptInstall();
    setBusy(false);
    if (result === 'accepted') {
      onSettingsChange({ installHintDismissed: true });
    } else if (result === 'unavailable' && isIOS) {
      setIosOpen(true);
    }
  };

  if (isStandalone) {
    if (variant === 'settings') {
      return (
        <p className="settings-note">
          このアプリはインストール済みです（スタンドアロンで起動中）。
        </p>
      );
    }
    return null;
  }

  if (variant === 'settings') {
    return (
      <div className="install-settings">
        {canInstall ? (
          <Button
            variant="primary"
            icon={<DownloadSimple size={20} weight="bold" aria-hidden="true" />}
            onClick={install}
            loading={busy}
          >
            インストールする
          </Button>
        ) : isIOS ? (
          <Button
            variant="secondary"
            icon={<ShareNetwork size={20} weight="bold" aria-hidden="true" />}
            onClick={() => setIosOpen(true)}
          >
            ホーム画面に追加する手順
          </Button>
        ) : (
          <p className="settings-note">
            ブラウザのメニューから「アプリをインストール」または「ホーム画面に追加」を選んでください。
          </p>
        )}
        <p className="settings-note">
          インストールすると、ホーム画面からすぐに起動できます（ボット対戦はオフラインでも遊べます）。
        </p>
        <IosHelp open={iosOpen} onClose={() => setIosOpen(false)} />
      </div>
    );
  }

  if (settings.installHintDismissed) return null;
  if (!canInstall && !isIOS) return null;

  return (
    <>
      <div className="install-card">
        <span className="install-card__icon" aria-hidden="true">
          <DeviceMobile size={26} weight="duotone" />
        </span>
        <div className="install-card__body">
          <strong>ホーム画面に追加</strong>
          <span>
            {isIOS ? 'Safari の共有メニューから追加できます。' : 'アプリのようにすぐ起動できます。'}
          </span>
        </div>
        <Button size="md" variant="primary" onClick={install} loading={busy}>
          {isIOS ? '手順' : '追加'}
        </Button>
        <IconButton
          label="インストール案内を閉じる"
          className="install-card__close"
          onClick={() => onSettingsChange({ installHintDismissed: true })}
        >
          <X size={16} weight="bold" aria-hidden="true" />
        </IconButton>
      </div>
      <IosHelp open={iosOpen} onClose={() => setIosOpen(false)} />
    </>
  );
}

function IosHelp({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="ホーム画面に追加"
      description="iPhone / iPad の Safari で開いているときに使える手順です。"
      footer={
        <div className="modal__actions">
          <Button variant="primary" onClick={onClose}>
            わかりました
          </Button>
        </div>
      }
    >
      <ol className="steps">
        {IOS_STEPS.map((step, index) => (
          <li key={step} className="steps__item">
            <span className="steps__num" aria-hidden="true">
              {index + 1}
            </span>
            <span>{step}</span>
          </li>
        ))}
      </ol>
    </Modal>
  );
}
