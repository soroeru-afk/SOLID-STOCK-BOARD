const KV_DB_NAME = 'SolidStockBoardDB';
const KV_DB_VERSION = 1;
const KV_STORE_NAME = 'kv';

export const STORAGE_KEYS = {
  EDITOR_SETTINGS: 'solid-stock-board-editor-settings-v1',
  PANE_WIDTHS: 'solid-stock-board-pane-widths-v1',
  PANEL_ORDER: 'solid-stock-board-panel-order-v1',
  PANEL_COLLAPSED: 'solid-stock-board-panel-collapsed-v1',
  MANUAL_ORDER: 'solid-stock-manual-order-v1',
  CATEGORY_ORDER: 'solid-stock-category-order-v1',
  ITEM_MARKS: 'solid-stock-item-marks-v1',
  VISUAL_MARKS: 'solid-stock-visual-marks-v1',
  CATEGORY_VIEW: 'solid-stock-cat-view-v1',
  LAST_SELECTION: 'solid-stock-last-selection-v1',
  VIRTUAL_CLEARED: 'solid-stock-virtual-cleared-v1',
  PRINT_SETTINGS: 'solid-stock-print-settings-v1',
  SORT_OPTION: 'solid-stock-board-sort-option-v1',
  ITEM_SHORTCUTS: 'solid-stock-item-shortcuts-v1',
} as const;

const MIGRATION_SOURCES: Array<{
  canonicalKey: string;
  legacyKeys: string[];
}> = [
  {
    canonicalKey: STORAGE_KEYS.EDITOR_SETTINGS,
    legacyKeys: ['monoframe-editor-settings-v1'],
  },
  {
    canonicalKey: STORAGE_KEYS.PANE_WIDTHS,
    legacyKeys: ['monoframe-pane-widths-v1'],
  },
  {
    canonicalKey: STORAGE_KEYS.PANEL_ORDER,
    legacyKeys: ['monoframe-panel-order-v1'],
  },
  {
    canonicalKey: STORAGE_KEYS.PANEL_COLLAPSED,
    legacyKeys: ['monoframe-panel-collapsed-v1'],
  },
  {
    canonicalKey: STORAGE_KEYS.MANUAL_ORDER,
    legacyKeys: [],
  },
  {
    canonicalKey: STORAGE_KEYS.CATEGORY_ORDER,
    legacyKeys: [],
  },
  {
    canonicalKey: STORAGE_KEYS.ITEM_MARKS,
    legacyKeys: [],
  },
  {
    canonicalKey: STORAGE_KEYS.VISUAL_MARKS,
    legacyKeys: [],
  },
  {
    canonicalKey: STORAGE_KEYS.CATEGORY_VIEW,
    legacyKeys: [],
  },
  {
    canonicalKey: STORAGE_KEYS.LAST_SELECTION,
    legacyKeys: [],
  },
  {
    canonicalKey: STORAGE_KEYS.VIRTUAL_CLEARED,
    legacyKeys: [],
  },
  {
    canonicalKey: STORAGE_KEYS.PRINT_SETTINGS,
    legacyKeys: [],
  },
  {
    canonicalKey: STORAGE_KEYS.SORT_OPTION,
    legacyKeys: [],
  },
  {
    canonicalKey: STORAGE_KEYS.ITEM_SHORTCUTS,
    legacyKeys: [],
  },
];

const memoryCache = new Map<string, string>();
let idbInstance: IDBDatabase | null = null;
let initPromise: Promise<void> | null = null;

export function safeLocalStorageGet(key: string): string | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function safeLocalStorageSet(key: string, value: string): boolean {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return false;
    window.localStorage.setItem(key, value);
    return true;
  } catch {
    // QuotaExceededError or restricted storage — never throw
    return false;
  }
}

export function safeLocalStorageRemove(key: string): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.removeItem(key);
  } catch {
    // Never throw on storage errors
  }
}

function openKvDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(KV_DB_NAME, KV_DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(KV_STORE_NAME)) {
        db.createObjectStore(KV_STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function readAllFromStore(db: IDBDatabase): Promise<Array<[string, string]>> {
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(KV_STORE_NAME, 'readonly');
      const store = tx.objectStore(KV_STORE_NAME);
      const entries: Array<[string, string]> = [];
      const cursorReq = store.openCursor();
      cursorReq.onsuccess = () => {
        const cursor = cursorReq.result;
        if (cursor) {
          if (typeof cursor.key === 'string' && typeof cursor.value === 'string') {
            entries.push([cursor.key, cursor.value]);
          }
          cursor.continue();
        } else {
          resolve(entries);
        }
      };
      cursorReq.onerror = () => resolve(entries);
    } catch {
      resolve([]);
    }
  });
}

function writeBatchToStore(
  db: IDBDatabase,
  entries: Array<[string, string]>
): Promise<boolean> {
  if (entries.length === 0) return Promise.resolve(true);
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(KV_STORE_NAME, 'readwrite');
      const store = tx.objectStore(KV_STORE_NAME);
      for (const [k, v] of entries) {
        store.put(v, k);
      }
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
      tx.onabort = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

export function initKvStore(): Promise<void> {
  if (initPromise) return initPromise;

  initPromise = (async () => {
    try {
      const db = await openKvDatabase();
      idbInstance = db;

      const existingEntries = await readAllFromStore(db);
      for (const [k, v] of existingEntries) {
        memoryCache.set(k, v);
      }

      // Migrate any legacy/existing localStorage entries into SolidStockBoardDB
      const toWrite: Array<[string, string]> = [];
      const keysToCleanFromLocalStorage: string[] = [];

      for (const { canonicalKey, legacyKeys } of MIGRATION_SOURCES) {
        const alreadyInIdb = memoryCache.has(canonicalKey);
        const allLsKeys = [canonicalKey, ...legacyKeys];

        if (!alreadyInIdb) {
          for (const lsKey of allLsKeys) {
            const raw = safeLocalStorageGet(lsKey);
            if (raw !== null) {
              memoryCache.set(canonicalKey, raw);
              toWrite.push([canonicalKey, raw]);
              break;
            }
          }
        }

        for (const lsKey of allLsKeys) {
          if (safeLocalStorageGet(lsKey) !== null) {
            keysToCleanFromLocalStorage.push(lsKey);
          }
        }
      }

      if (toWrite.length > 0) {
        const committed = await writeBatchToStore(db, toWrite);
        if (committed) {
          for (const lsKey of keysToCleanFromLocalStorage) {
            safeLocalStorageRemove(lsKey);
          }
        }
      } else if (keysToCleanFromLocalStorage.length > 0) {
        // IDB already holds canonical values — clean up leftover localStorage keys
        for (const lsKey of keysToCleanFromLocalStorage) {
          safeLocalStorageRemove(lsKey);
        }
      }
    } catch {
      // Fallback safely: populate memory cache from localStorage if IDB is blocked
      for (const { canonicalKey, legacyKeys } of MIGRATION_SOURCES) {
        if (!memoryCache.has(canonicalKey)) {
          for (const lsKey of [canonicalKey, ...legacyKeys]) {
            const raw = safeLocalStorageGet(lsKey);
            if (raw !== null) {
              memoryCache.set(canonicalKey, raw);
              break;
            }
          }
        }
      }
    }
  })();

  return initPromise;
}

export function kvGet(key: string): string | null {
  if (memoryCache.has(key)) {
    return memoryCache.get(key) ?? null;
  }
  return safeLocalStorageGet(key);
}

export function kvSet(key: string, value: string): void {
  memoryCache.set(key, value);

  const db = idbInstance;
  if (db) {
    try {
      const tx = db.transaction(KV_STORE_NAME, 'readwrite');
      tx.objectStore(KV_STORE_NAME).put(value, key);
      tx.oncomplete = () => {
        safeLocalStorageRemove(key);
      };
      tx.onerror = () => {
        // Silently ignore IDB write errors
      };
      return;
    } catch {
      // Fall through silently
    }
  }

  // Only attempt localStorage fallback if IDB is unavailable, wrapped safely
  safeLocalStorageSet(key, value);
}

export function kvRemove(key: string): void {
  memoryCache.delete(key);
  safeLocalStorageRemove(key);

  const db = idbInstance;
  if (db) {
    try {
      const tx = db.transaction(KV_STORE_NAME, 'readwrite');
      tx.objectStore(KV_STORE_NAME).delete(key);
    } catch {
      // Silently ignore
    }
  }
}
