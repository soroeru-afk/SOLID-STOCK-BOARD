import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import { initKvStore } from './lib/kvStore.ts';
import { initPwaInitialWindowSize } from './pwaWindowResize.ts';
import './index.css';

function registerServiceWorker() {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return;

  window.addEventListener('load', () => {
    if (import.meta.env.PROD) {
      navigator.serviceWorker
        .register('./sw.js', { scope: './' })
        .catch(() => {
          // Ignore registration errors in restricted frames
        });
    } else {
      navigator.serviceWorker
        .register('./dev-sw.js?dev-sw', { scope: './', type: 'module' })
        .catch(() => {
          // Ignore dev SW registration errors
        });
    }
  });
}

async function bootstrap() {
  initPwaInitialWindowSize('solid-stock-board:pwa-initial-sized-v1');
  // Preload lightweight UI settings from SolidStockBoardDB (IndexedDB) before React mounts,
  // then render immediately and load workspace data progressively inside App.
  await initKvStore();
  registerServiceWorker();

  createRoot(document.getElementById('root')!).render(
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  );
}

void bootstrap();
