import React, { useEffect, useState } from 'react';
import { Download, X } from 'lucide-react';
import { AppLanguage } from '../types/workspace';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

export function usePWAInstall() {
  const [deferredPrompt, setDeferredPrompt] =
    useState<BeforeInstallPromptEvent | null>(null);
  const [isInstalled, setIsInstalled] = useState(false);
  const [isIOS, setIsIOS] = useState(false);

  useEffect(() => {
    const isStandalone =
      window.matchMedia('(display-mode: standalone)').matches ||
      (window.navigator as unknown as { standalone?: boolean }).standalone ===
        true;
    setIsInstalled(isStandalone);

    const ua = window.navigator.userAgent.toLowerCase();
    setIsIOS(/iphone|ipad|ipod/.test(ua));

    const handleBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };

    const handleAppInstalled = () => {
      setIsInstalled(true);
      setDeferredPrompt(null);
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    window.addEventListener('appinstalled', handleAppInstalled);

    return () => {
      window.removeEventListener(
        'beforeinstallprompt',
        handleBeforeInstallPrompt
      );
      window.removeEventListener('appinstalled', handleAppInstalled);
    };
  }, []);

  const install = async () => {
    if (!deferredPrompt) return false;
    await deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    if (outcome === 'accepted') {
      setIsInstalled(true);
      setDeferredPrompt(null);
      return true;
    }
    return false;
  };

  return {
    isInstallable: Boolean(deferredPrompt),
    isInstalled,
    isIOS,
    install,
  };
}

interface PWAInstallButtonProps {
  lang: AppLanguage;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({ lang }) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        title={
          lang === 'en'
            ? 'Install SOLID STOCK BOARD as App'
            : 'SOLID STOCK BOARD をアプリとしてインストール'
        }
        className="flex h-7 items-center gap-1 border border-[var(--border-main)] bg-[var(--bg-surface)] px-2 font-mono-tabular text-[11px] font-semibold text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--bg-elevated)] whitespace-nowrap shrink-0"
      >
        <Download className="h-3 w-3 text-[var(--accent)]" />
        <span>{lang === 'en' ? 'PWA' : 'PWA導入'}</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className="flex h-7 items-center gap-1 border border-[var(--border-main)] bg-[var(--bg-surface)] px-2 font-mono-tabular text-[11px] font-semibold text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--bg-elevated)] whitespace-nowrap shrink-0"
        >
          <Download className="h-3 w-3 text-[var(--accent)]" />
          <span>{lang === 'en' ? 'INSTALL' : 'アプリ導入'}</span>
        </button>

        {showIOSGuide && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
            onClick={() => setShowIOSGuide(false)}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-sm border border-[var(--border-strong)] bg-[var(--bg-panel)] p-5 text-[var(--text-primary)]"
            >
              <div className="mb-3 flex items-center justify-between border-b border-[var(--border-main)] pb-2.5">
                <h3 className="text-xs font-bold tracking-wider">
                  {lang === 'en'
                    ? 'INSTALL ON IPHONE / IPAD'
                    : 'iPhone / iPad へのインストール手順'}
                </h3>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  className="text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
                {lang === 'en'
                  ? '1. Tap the Share button in Safari toolbar.\n2. Scroll down and tap "Add to Home Screen".'
                  : '1. Safari の下部または上部バーにある「共有」ボタンを押します。\n2. メニューを下へスクロールし、「ホーム画面に追加」を選択してください。'}
              </p>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="mt-4 w-full border border-[var(--border-main)] bg-[var(--bg-surface)] py-1.5 text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]"
              >
                {lang === 'en' ? 'CLOSE' : '閉じる'}
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};
