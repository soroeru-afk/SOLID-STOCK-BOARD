function checkIsStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  const nav = window.navigator as Navigator & { standalone?: boolean };
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    window.matchMedia('(display-mode: window-controls-overlay)').matches ||
    nav.standalone === true
  );
}

export function initPwaInitialWindowSize(storageKey: string): void {
  if (typeof window === 'undefined') return;

  const applySize = (force = false) => {
    if (!checkIsStandalone()) return;
    const isFinePointer = window.matchMedia('(pointer: fine)').matches;
    const screenObj = window.screen as Screen & { availLeft?: number; availTop?: number };
    const availW = screenObj.availWidth || window.innerWidth;
    const availH = screenObj.availHeight || window.innerHeight;
    if (!isFinePointer || availW < 1024) return;

    if (!force) {
      try {
        if (window.localStorage.getItem(storageKey) === '1') return;
      } catch {
        // ignore
      }
    }

    const targetW = Math.min(availW, Math.max(1280, Math.round(availW * 0.90)));
    const targetH = Math.min(availH, Math.max(740, Math.round(availH * 0.90)));
    const availLeft = screenObj.availLeft ?? 0;
    const availTop = screenObj.availTop ?? 0;
    const left = Math.max(availLeft, Math.round(availLeft + (availW - targetW) / 2));
    const top = Math.max(availTop, Math.round(availTop + (availH - targetH) / 2));

    const performResize = () => {
      if (!checkIsStandalone()) return;
      if (!force && window.outerWidth >= targetW - 40 && window.outerHeight >= targetH - 40) return;
      try {
        window.moveTo(left, top);
        window.resizeTo(targetW, targetH);
        window.moveTo(left, top);
      } catch {
        // ignore if blocked
      }
    };

    performResize();
    window.setTimeout(performResize, 150);
    window.setTimeout(() => {
      performResize();
      try {
        window.localStorage.setItem(storageKey, '1');
      } catch {
        // ignore
      }
    }, 450);
  };

  applySize(false);

  window.addEventListener('appinstalled', () => {
    try {
      window.localStorage.removeItem(storageKey);
    } catch {
      // ignore
    }
    window.setTimeout(() => applySize(true), 120);
  });

  const standaloneMq = window.matchMedia('(display-mode: standalone)');
  const onModeChange = () => {
    if (checkIsStandalone()) {
      window.setTimeout(() => applySize(true), 120);
    }
  };
  if (typeof standaloneMq.addEventListener === 'function') {
    standaloneMq.addEventListener('change', onModeChange);
  }
}
