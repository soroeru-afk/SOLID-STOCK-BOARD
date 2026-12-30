import {
  CategoryEntry,
  ItemShortcut,
  MediaAsset,
  WorkspaceBackend,
  WorkspaceItem,
} from '../types/workspace';
import {
  getExtension,
  isImagePath,
  isVideoPath,
  parseFileContent,
  sanitizeFileName,
  sanitizeHtmlFileName,
  serializeFileContent,
} from './markdown';
import { kvGet, kvSet, STORAGE_KEYS } from './kvStore';
import {
  getCategoryAncestorPaths,
  isDescendantOrSelfCategory,
  normalizeCategoryPath,
  parseCategorySegments,
  replaceCategoryPrefix,
} from './categoryPath';

// Type augmentations for Browser File System Access API
interface FsaWritable {
  write: (data: Blob | string) => Promise<void>;
  close: () => Promise<void>;
}

interface FsaFileHandle {
  kind: 'file';
  name: string;
  getFile: () => Promise<File>;
  createWritable: () => Promise<FsaWritable>;
}

export interface FsaDirectoryHandle {
  kind: 'directory';
  name: string;
  entries: () => AsyncIterableIterator<[string, FsaFileHandle | FsaDirectoryHandle]>;
  getDirectoryHandle: (
    name: string,
    options?: { create?: boolean }
  ) => Promise<FsaDirectoryHandle>;
  getFileHandle: (
    name: string,
    options?: { create?: boolean }
  ) => Promise<FsaFileHandle>;
  removeEntry: (name: string, options?: { recursive?: boolean }) => Promise<void>;
  queryPermission?: (descriptor: { mode: 'read' | 'readwrite' }) => Promise<'granted' | 'denied' | 'prompt'>;
  requestPermission?: (descriptor: { mode: 'read' | 'readwrite' }) => Promise<'granted' | 'denied' | 'prompt'>;
}

declare global {
  interface Window {
    showDirectoryPicker?: (options?: {
      id?: string;
      mode?: 'read' | 'readwrite';
    }) => Promise<FsaDirectoryHandle>;
  }
}

const HANDLE_DB_NAME = 'solid-stock-board-fsa-handles';
const LEGACY_HANDLE_DB_NAME = 'monoframe-fsa-handles';
const HANDLE_STORE = 'handles';
const VIRTUAL_DB_NAME = 'solid-stock-board-virtual-workspace';
const LEGACY_VIRTUAL_DB_NAME = 'monoframe-virtual-workspace';
const VIRTUAL_DB_VERSION = 1;

async function hasExistingIdb(dbName: string): Promise<boolean> {
  try {
    if (typeof indexedDB === 'undefined') return false;
    if (typeof indexedDB.databases === 'function') {
      const list = await indexedDB.databases();
      return list.some((info) => info.name === dbName);
    }
    return false;
  } catch {
    return false;
  }
}

function openIdb(
  name: string,
  version: number,
  upgrade: (db: IDBDatabase) => void
): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(name, version);
    req.onupgradeneeded = () => upgrade(req.result);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function saveLastDirectoryHandle(
  handle: FsaDirectoryHandle
): Promise<void> {
  try {
    const db = await openIdb(HANDLE_DB_NAME, 1, (d) => {
      if (!d.objectStoreNames.contains(HANDLE_STORE)) {
        d.createObjectStore(HANDLE_STORE);
      }
    });
    const tx = db.transaction(HANDLE_STORE, 'readwrite');
    tx.objectStore(HANDLE_STORE).put(handle, 'lastRoot');
    await new Promise<void>((res, rej) => {
      tx.oncomplete = () => res();
      tx.onerror = () => rej(tx.error);
    });
    db.close();
  } catch {
    // Handle persistence is optional
  }
}

export async function loadLastDirectoryHandle(): Promise<FsaDirectoryHandle | null> {
  try {
    const db = await openIdb(HANDLE_DB_NAME, 1, (d) => {
      if (!d.objectStoreNames.contains(HANDLE_STORE)) {
        d.createObjectStore(HANDLE_STORE);
      }
    });
    const tx = db.transaction(HANDLE_STORE, 'readonly');
    const req = tx.objectStore(HANDLE_STORE).get('lastRoot');
    const result = await new Promise<FsaDirectoryHandle | null>((res) => {
      req.onsuccess = () => res((req.result as FsaDirectoryHandle) ?? null);
      req.onerror = () => res(null);
    });
    db.close();
    if (result) return result;

    if (await hasExistingIdb(LEGACY_HANDLE_DB_NAME)) {
      const legacyDb = await openIdb(LEGACY_HANDLE_DB_NAME, 1, (d) => {
        if (!d.objectStoreNames.contains(HANDLE_STORE)) {
          d.createObjectStore(HANDLE_STORE);
        }
      });
      const ltx = legacyDb.transaction(HANDLE_STORE, 'readonly');
      const lreq = ltx.objectStore(HANDLE_STORE).get('lastRoot');
      const legacyResult = await new Promise<FsaDirectoryHandle | null>((res) => {
        lreq.onsuccess = () => res((lreq.result as FsaDirectoryHandle) ?? null);
        lreq.onerror = () => res(null);
      });
      legacyDb.close();
      if (legacyResult) {
        await saveLastDirectoryHandle(legacyResult);
        return legacyResult;
      }
    }
    return null;
  } catch {
    return null;
  }
}

export async function clearLastDirectoryHandle(): Promise<void> {
  const clearInDb = async (dbName: string) => {
    try {
      const db = await openIdb(dbName, 1, (d) => {
        if (!d.objectStoreNames.contains(HANDLE_STORE)) {
          d.createObjectStore(HANDLE_STORE);
        }
      });
      const tx = db.transaction(HANDLE_STORE, 'readwrite');
      tx.objectStore(HANDLE_STORE).delete('lastRoot');
      await new Promise<void>((res) => {
        tx.oncomplete = () => res();
        tx.onerror = () => res();
      });
      db.close();
    } catch {
      // Ignore missing or unavailable IDB
    }
  };

  await clearInDb(HANDLE_DB_NAME);
  if (await hasExistingIdb(LEGACY_HANDLE_DB_NAME)) {
    await clearInDb(LEGACY_HANDLE_DB_NAME);
  }
}

export async function verifyFsaPermission(
  handle: FsaDirectoryHandle,
  requestIfPrompt: boolean
): Promise<boolean> {
  try {
    if (!handle.queryPermission) return true;
    const status = await handle.queryPermission({ mode: 'readwrite' });
    if (status === 'granted') return true;
    if (status === 'prompt' && requestIfPrompt && handle.requestPermission) {
      const next = await handle.requestPermission({ mode: 'readwrite' });
      return next === 'granted';
    }
    return false;
  } catch {
    return false;
  }
}

function inferExtensionFromMime(mime: string, suggestedName?: string): string {
  if (suggestedName && /\.[a-z0-9]+$/i.test(suggestedName)) {
    const ext = suggestedName.split('.').pop()?.toLowerCase();
    if (ext) return ext;
  }
  const map: Record<string, string> = {
    'image/png': 'png',
    'image/jpeg': 'jpg',
    'image/webp': 'webp',
    'image/gif': 'gif',
    'image/svg+xml': 'svg',
    'video/mp4': 'mp4',
    'video/webm': 'webm',
    'video/quicktime': 'mov',
    'video/ogg': 'ogv',
  };
  return map[mime] || 'bin';
}

function inferMimeFromName(fileName: string, fallbackMime?: string): string {
  if (fallbackMime) return fallbackMime;
  const lower = fileName.toLowerCase();
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.gif')) return 'image/gif';
  if (lower.endsWith('.svg')) return 'image/svg+xml';
  if (lower.endsWith('.mp4')) return 'video/mp4';
  if (lower.endsWith('.webm')) return 'video/webm';
  if (lower.endsWith('.mov')) return 'video/quicktime';
  return 'application/octet-stream';
}

const WORKSPACE_META_FILE = '.solid-stock-board-meta.json';

export function createFsaBackend(rootHandle: FsaDirectoryHandle): WorkspaceBackend {
  const objectUrlCache = new Map<string, string>();
  let metaQueue: Promise<void> = Promise.resolve();

  const enqueueMetaOp = <T,>(fn: () => Promise<T>): Promise<T> => {
    const run = metaQueue.then(fn, fn);
    metaQueue = run.then(
      () => undefined,
      () => undefined
    );
    return run;
  };

  function resolveCategoryParts(rawPath: string): string[] {
    const parts = parseCategorySegments(rawPath);
    if (parts.length === 0) {
      throw new Error(
        '有効なカテゴリ名を入力してください。（assets や . 始まりは使用できません）'
      );
    }
    return parts;
  }

  async function getCategoryDir(
    categoryPath: string,
    create: boolean
  ): Promise<FsaDirectoryHandle> {
    const parts = resolveCategoryParts(categoryPath);
    let dir = rootHandle;
    for (const part of parts) {
      dir = await dir.getDirectoryHandle(part, { create });
    }
    return dir;
  }

  async function getParentDirAndLeaf(categoryPath: string): Promise<{
    parent: FsaDirectoryHandle;
    leaf: string;
    normalized: string;
  }> {
    const parts = resolveCategoryParts(categoryPath);
    let parent = rootHandle;
    for (let i = 0; i < parts.length - 1; i++) {
      parent = await parent.getDirectoryHandle(parts[i], { create: false });
    }
    return {
      parent,
      leaf: parts[parts.length - 1],
      normalized: parts.join('/'),
    };
  }

  async function countSupportedFiles(dir: FsaDirectoryHandle): Promise<number> {
    let count = 0;
    for await (const [name, entry] of dir.entries()) {
      if (entry.kind === 'file' && !name.startsWith('.') && getExtension(name)) {
        count += 1;
      }
    }
    return count;
  }

  return {
    mode: 'fsa',
    rootName: rootHandle.name,

    async listCategories(): Promise<CategoryEntry[]> {
      const categories: CategoryEntry[] = [];
      const collect = async (dir: FsaDirectoryHandle, prefix: string) => {
        for await (const [name, entry] of dir.entries()) {
          if (entry.kind !== 'directory') continue;
          if (name.startsWith('.') || name.toLowerCase() === 'assets') continue;
          const relPath = prefix ? `${prefix}/${name}` : name;
          const itemCount = await countSupportedFiles(entry);
          categories.push({ name: relPath, itemCount });
          await collect(entry, relPath);
        }
      };
      await collect(rootHandle, '');
      return categories.sort((a, b) => a.name.localeCompare(b.name, 'ja'));
    },

    async readCategoryOrder(): Promise<string[] | null> {
      return enqueueMetaOp(async () => {
        try {
          const handle = await rootHandle.getFileHandle(WORKSPACE_META_FILE, {
            create: false,
          });
          const file = await handle.getFile();
          const raw = await file.text();
          const parsed = JSON.parse(raw) as { categoryOrder?: unknown };
          if (parsed && Array.isArray(parsed.categoryOrder)) {
            return parsed.categoryOrder.filter(
              (n): n is string => typeof n === 'string' && Boolean(n.trim())
            );
          }
          return null;
        } catch {
          return null;
        }
      });
    },

    async writeCategoryOrder(orderedNames: string[]): Promise<void> {
      return enqueueMetaOp(async () => {
        try {
          let existingObj: Record<string, unknown> = {};
          try {
            const readHandle = await rootHandle.getFileHandle(
              WORKSPACE_META_FILE,
              { create: false }
            );
            const file = await readHandle.getFile();
            const parsed = JSON.parse(await file.text());
            if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
              existingObj = parsed as Record<string, unknown>;
            }
          } catch {
            // No existing meta file yet
          }
          const payload = {
            ...existingObj,
            version: 1,
            updatedAt: Date.now(),
            categoryOrder: orderedNames,
          };
          const handle = await rootHandle.getFileHandle(WORKSPACE_META_FILE, {
            create: true,
          });
          const writable = await handle.createWritable();
          await writable.write(JSON.stringify(payload, null, 2));
          await writable.close();
        } catch {
          // Ignore write failures if permission is read-only or unavailable
        }
      });
    },

    async readShortcuts(): Promise<ItemShortcut[] | null> {
      return enqueueMetaOp(async () => {
        try {
          const handle = await rootHandle.getFileHandle(WORKSPACE_META_FILE, {
            create: false,
          });
          const file = await handle.getFile();
          const raw = await file.text();
          const parsed = JSON.parse(raw) as { shortcuts?: unknown };
          if (parsed && Array.isArray(parsed.shortcuts)) {
            return parsed.shortcuts.filter(
              (s): s is ItemShortcut =>
                Boolean(s) &&
                typeof s === 'object' &&
                typeof (s as ItemShortcut).id === 'string' &&
                typeof (s as ItemShortcut).categoryName === 'string' &&
                typeof (s as ItemShortcut).sourceCategoryName === 'string' &&
                typeof (s as ItemShortcut).sourceFileName === 'string'
            );
          }
          return null;
        } catch {
          return null;
        }
      });
    },

    async writeShortcuts(shortcuts: ItemShortcut[]): Promise<void> {
      return enqueueMetaOp(async () => {
        try {
          let existingObj: Record<string, unknown> = {};
          try {
            const readHandle = await rootHandle.getFileHandle(
              WORKSPACE_META_FILE,
              { create: false }
            );
            const file = await readHandle.getFile();
            const parsed = JSON.parse(await file.text());
            if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
              existingObj = parsed as Record<string, unknown>;
            }
          } catch {
            // No existing meta file yet
          }
          const payload = {
            ...existingObj,
            version: 1,
            updatedAt: Date.now(),
            shortcuts,
          };
          const handle = await rootHandle.getFileHandle(WORKSPACE_META_FILE, {
            create: true,
          });
          const writable = await handle.createWritable();
          await writable.write(JSON.stringify(payload, null, 2));
          await writable.close();
        } catch {
          // Ignore write failures if permission is read-only or unavailable
        }
      });
    },

    async createCategory(name: string): Promise<void> {
      const parts = resolveCategoryParts(name);
      await getCategoryDir(parts.join('/'), true);
    },

    async renameCategory(oldName: string, newName: string): Promise<string> {
      const oldPath = resolveCategoryParts(oldName).join('/');
      const safe = resolveCategoryParts(newName).join('/');
      if (safe === oldPath) return oldPath;
      if (isDescendantOrSelfCategory(safe, oldPath)) {
        throw new Error('自分自身の配下にカテゴリを移動することはできません。');
      }

      let exists = false;
      try {
        await getCategoryDir(safe, false);
        exists = true;
      } catch {
        exists = false;
      }
      if (exists) {
        throw new Error('同じ名前のカテゴリが既に存在します。');
      }

      const { parent: oldParent, leaf: oldLeaf } =
        await getParentDirAndLeaf(oldPath);
      const oldDir = await getCategoryDir(oldPath, false);
      const newDir = await getCategoryDir(safe, true);

      const copyDirRecursive = async (
        srcDir: FsaDirectoryHandle,
        dstDir: FsaDirectoryHandle
      ) => {
        for await (const [entryName, entry] of srcDir.entries()) {
          if (entry.kind === 'file') {
            const file = await entry.getFile();
            const targetFile = await dstDir.getFileHandle(entryName, {
              create: true,
            });
            const writable = await targetFile.createWritable();
            await writable.write(file);
            await writable.close();
          } else {
            const nextSrc = await srcDir.getDirectoryHandle(entryName, {
              create: false,
            });
            const nextDst = await dstDir.getDirectoryHandle(entryName, {
              create: true,
            });
            await copyDirRecursive(nextSrc, nextDst);
          }
        }
      };

      await copyDirRecursive(oldDir, newDir);
      await oldParent.removeEntry(oldLeaf, { recursive: true });

      const oldPrefix = `${oldPath}/`;
      for (const [cacheKey, url] of Array.from(objectUrlCache.entries())) {
        if (cacheKey.startsWith(oldPrefix)) {
          const suffix = cacheKey.slice(oldPrefix.length);
          objectUrlCache.delete(cacheKey);
          objectUrlCache.set(`${safe}/${suffix}`, url);
        }
      }

      return safe;
    },

    async deleteCategory(name: string): Promise<void> {
      const { parent, leaf, normalized } = await getParentDirAndLeaf(name);
      await parent.removeEntry(leaf, { recursive: true });
      const prefix = `${normalized}/`;
      for (const [cacheKey, url] of Array.from(objectUrlCache.entries())) {
        if (cacheKey.startsWith(prefix)) {
          URL.revokeObjectURL(url);
          objectUrlCache.delete(cacheKey);
        }
      }
    },

    async listItems(categoryName: string): Promise<WorkspaceItem[]> {
      const dir = await getCategoryDir(categoryName, false);
      const items: WorkspaceItem[] = [];
      for await (const [name, entry] of dir.entries()) {
        if (entry.kind === 'file' && !name.startsWith('.') && getExtension(name)) {
          const file = await entry.getFile();
          const raw = await file.text();
          const parsed = parseFileContent(name, raw, file.lastModified);
          items.push({
            id: `${categoryName}/${name}`,
            categoryName,
            ...parsed,
          });
        }
      }
      return items;
    },

    async saveItem(
      categoryName: string,
      item: WorkspaceItem,
      previousFileName?: string
    ): Promise<WorkspaceItem> {
      const dir = await getCategoryDir(categoryName, true);
      const nextFileName =
        item.extension === 'html'
          ? sanitizeHtmlFileName(item.fileName || item.title)
          : sanitizeFileName(item.fileName || item.title, item.extension);
      const now = Date.now();
      const rawContent = serializeFileContent(
        item.extension,
        item.title,
        item.status,
        item.body,
        now
      );

      if (previousFileName && previousFileName !== nextFileName) {
        try {
          await dir.removeEntry(previousFileName);
        } catch {
          // Ignore if old file did not exist yet
        }
      }

      const fileHandle = await dir.getFileHandle(nextFileName, { create: true });
      const writable = await fileHandle.createWritable();
      await writable.write(rawContent);
      await writable.close();

      const parsed = parseFileContent(nextFileName, rawContent, now);
      return {
        id: `${categoryName}/${nextFileName}`,
        categoryName,
        ...parsed,
      };
    },

    async deleteItem(categoryName: string, fileName: string): Promise<void> {
      const dir = await getCategoryDir(categoryName, false);
      await dir.removeEntry(fileName);
    },

    async saveMediaAsset(
      categoryName: string,
      file: Blob,
      suggestedName?: string
    ) {
      const dir = await getCategoryDir(categoryName, true);
      const assetsDir = await dir.getDirectoryHandle('assets', { create: true });
      const ext = inferExtensionFromMime(file.type, suggestedName);
      const stamp = new Date()
        .toISOString()
        .replace(/[-:T.Z]/g, '')
        .slice(0, 14);
      const rand = Math.random().toString(36).slice(2, 6);
      const fileName = `media_${stamp}_${rand}.${ext}`;

      const handle = await assetsDir.getFileHandle(fileName, { create: true });
      const writable = await handle.createWritable();
      await writable.write(file);
      await writable.close();

      const relativePath = `assets/${fileName}`;
      const mimeType = inferMimeFromName(fileName, file.type);
      const kind: 'image' | 'video' =
        mimeType.startsWith('video/') || isVideoPath(fileName)
          ? 'video'
          : 'image';

      const cacheKey = `${categoryName}/${relativePath}`;
      if (!objectUrlCache.has(cacheKey)) {
        objectUrlCache.set(cacheKey, URL.createObjectURL(file));
      }

      return {
        relativePath,
        fileName,
        mimeType,
        kind,
        size: file.size,
      };
    },

    async resolveMediaUrl(
      categoryName: string,
      relativePath: string
    ): Promise<string | null> {
      const cleanRel = relativePath.replace(/^\.?\//, '');
      const cacheKey = `${categoryName}/${cleanRel}`;
      const cached = objectUrlCache.get(cacheKey);
      if (cached) return cached;

      try {
        const parts = cleanRel.split('/').filter(Boolean);
        let dir = await getCategoryDir(categoryName, false);
        for (let i = 0; i < parts.length - 1; i++) {
          dir = await dir.getDirectoryHandle(parts[i], { create: false });
        }
        const fileHandle = await dir.getFileHandle(parts[parts.length - 1], {
          create: false,
        });
        const file = await fileHandle.getFile();
        const url = URL.createObjectURL(file);
        objectUrlCache.set(cacheKey, url);
        return url;
      } catch {
        return null;
      }
    },

    async listCategoryMedia(categoryName: string): Promise<MediaAsset[]> {
      const list: MediaAsset[] = [];
      try {
        const dir = await getCategoryDir(categoryName, false);
        const assetsDir = await dir.getDirectoryHandle('assets', {
          create: false,
        });
        for await (const [name, entry] of assetsDir.entries()) {
          if (
            entry.kind === 'file' &&
            (isImagePath(name) || isVideoPath(name))
          ) {
            const file = await entry.getFile();
            const relativePath = `assets/${name}`;
            const cacheKey = `${categoryName}/${relativePath}`;
            let objectUrl = objectUrlCache.get(cacheKey);
            if (!objectUrl) {
              objectUrl = URL.createObjectURL(file);
              objectUrlCache.set(cacheKey, objectUrl);
            }
            const mimeType = inferMimeFromName(name, file.type);
            list.push({
              relativePath,
              fileName: name,
              mimeType,
              kind:
                mimeType.startsWith('video/') || isVideoPath(name)
                  ? 'video'
                  : 'image',
              objectUrl,
              size: file.size,
            });
          }
        }
      } catch {
        // No assets folder yet
      }
      return list.sort((a, b) => b.fileName.localeCompare(a.fileName));
    },

    async deleteMediaAsset(
      categoryName: string,
      relativePath: string
    ): Promise<void> {
      const cleanRel = relativePath.replace(/^\.?\//, '');
      const cacheKey = `${categoryName}/${cleanRel}`;
      const cached = objectUrlCache.get(cacheKey);
      if (cached) {
        URL.revokeObjectURL(cached);
        objectUrlCache.delete(cacheKey);
      }

      const parts = cleanRel.split('/').filter(Boolean);
      if (parts.length === 0) return;

      let dir = await getCategoryDir(categoryName, false);
      for (let i = 0; i < parts.length - 1; i++) {
        dir = await dir.getDirectoryHandle(parts[i], { create: false });
      }
      await dir.removeEntry(parts[parts.length - 1]);
    },

    async importItemRaw(
      categoryName: string,
      fileName: string,
      rawContent: string
    ): Promise<void> {
      const dir = await getCategoryDir(categoryName, true);
      const fileHandle = await dir.getFileHandle(fileName, { create: true });
      const writable = await fileHandle.createWritable();
      await writable.write(rawContent);
      await writable.close();
    },

    async importMediaAssetExact(
      categoryName: string,
      relativePath: string,
      blob: Blob
    ): Promise<void> {
      const cleanRel = relativePath.replace(/^\.?\//, '');
      const parts = cleanRel.split('/').filter(Boolean);
      if (parts.length === 0) return;

      let dir = await getCategoryDir(categoryName, true);
      for (let i = 0; i < parts.length - 1; i++) {
        dir = await dir.getDirectoryHandle(parts[i], { create: true });
      }
      const fileName = parts[parts.length - 1];
      const fileHandle = await dir.getFileHandle(fileName, { create: true });
      const writable = await fileHandle.createWritable();
      await writable.write(blob);
      await writable.close();

      const cacheKey = `${categoryName}/${cleanRel}`;
      const existingUrl = objectUrlCache.get(cacheKey);
      if (existingUrl) {
        URL.revokeObjectURL(existingUrl);
      }
      objectUrlCache.set(cacheKey, URL.createObjectURL(blob));
    },
  };
}

// Virtual IndexedDB Workspace (used seamlessly when showDirectoryPicker is unavailable or inside iframe preview)
interface VirtualFileRecord {
  key: string; // `${categoryName}/${fileName}`
  categoryName: string;
  fileName: string;
  rawContent: string;
  updatedAt: number;
}

interface VirtualAssetRecord {
  key: string; // `${categoryName}/assets/${fileName}`
  categoryName: string;
  relativePath: string;
  fileName: string;
  mimeType: string;
  blob: Blob;
  size: number;
}

function openVirtualDb(): Promise<IDBDatabase> {
  return openIdb(VIRTUAL_DB_NAME, VIRTUAL_DB_VERSION, (db) => {
    if (!db.objectStoreNames.contains('categories')) {
      db.createObjectStore('categories', { keyPath: 'name' });
    }
    if (!db.objectStoreNames.contains('files')) {
      const fileStore = db.createObjectStore('files', { keyPath: 'key' });
      fileStore.createIndex('categoryName', 'categoryName', { unique: false });
    }
    if (!db.objectStoreNames.contains('assets')) {
      const assetStore = db.createObjectStore('assets', { keyPath: 'key' });
      assetStore.createIndex('categoryName', 'categoryName', { unique: false });
    }
  });
}

async function migrateLegacyVirtualDbIfPresent(db: IDBDatabase): Promise<boolean> {
  try {
    if (!(await hasExistingIdb(LEGACY_VIRTUAL_DB_NAME))) return false;
    const legacyDb = await openIdb(LEGACY_VIRTUAL_DB_NAME, VIRTUAL_DB_VERSION, (d) => {
      if (!d.objectStoreNames.contains('categories')) {
        d.createObjectStore('categories', { keyPath: 'name' });
      }
      if (!d.objectStoreNames.contains('files')) {
        const fileStore = d.createObjectStore('files', { keyPath: 'key' });
        fileStore.createIndex('categoryName', 'categoryName', { unique: false });
      }
      if (!d.objectStoreNames.contains('assets')) {
        const assetStore = d.createObjectStore('assets', { keyPath: 'key' });
        assetStore.createIndex('categoryName', 'categoryName', { unique: false });
      }
    });

    const readTx = legacyDb.transaction(['categories', 'files', 'assets'], 'readonly');
    const readAll = <T,>(storeName: string) =>
      new Promise<T[]>((res) => {
        const req = readTx.objectStore(storeName).getAll();
        req.onsuccess = () => res((req.result as T[]) || []);
        req.onerror = () => res([]);
      });

    const [cats, files, assets] = await Promise.all([
      readAll<Record<string, unknown>>('categories'),
      readAll<VirtualFileRecord>('files'),
      readAll<VirtualAssetRecord>('assets'),
    ]);
    legacyDb.close();

    if (cats.length === 0 && files.length === 0 && assets.length === 0) {
      return false;
    }

    const writeTx = db.transaction(['categories', 'files', 'assets'], 'readwrite');
    for (const c of cats) writeTx.objectStore('categories').put(c);
    for (const f of files) writeTx.objectStore('files').put(f);
    for (const a of assets) writeTx.objectStore('assets').put(a);

    await new Promise<void>((res, rej) => {
      writeTx.oncomplete = () => res();
      writeTx.onerror = () => rej(writeTx.error);
    });
    return true;
  } catch {
    return false;
  }
}

async function seedVirtualDbIfEmpty(db: IDBDatabase): Promise<void> {
  const count = await new Promise<number>((resolve) => {
    const tx = db.transaction('categories', 'readonly');
    const req = tx.objectStore('categories').count();
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => resolve(0);
  });
  if (count > 0) return;

  if (kvGet(STORAGE_KEYS.VIRTUAL_CLEARED) === '1') return;

  if (await migrateLegacyVirtualDbIfPresent(db)) return;

  const now = Date.now();
  const initialCategories = [
    '新規企画',
    'ツール修正メモ',
    '画像・動画アイデア',
    '未整理',
  ];

  const initialFiles: Array<{
    category: string;
    fileName: string;
    title: string;
    status: '未着手' | '作業中' | '完了';
    body: string;
    offsetMs: number;
  }> = [
    {
      category: '新規企画',
      fileName: 'ローカル完結型ワークベンチ構想.md',
      title: 'ローカル完結型ワークベンチ構想',
      status: '作業中',
      offsetMs: 0,
      body: `# 目的とコンセプト\n\nGoogle Drive 同期フォルダをそのまま作業ベースとして扱い、サーバー依存なしで思考と制作資料を一元管理する。\n\n## 主要要件\n\n- [x] 左から右へ思考が深まる3ペイン構成\n- [x] Markdown / JSON / TXT の標準フォーマット保存\n- [ ] 画像・動画の貼り付けと assets フォルダ自動保存\n- [ ] GAS 等からの自動集計スクリプト連携\n\n## メモ\n\n右ペインへ画像や動画をドラッグ＆ドロップ、またはクリップボードから Ctrl+V で直接貼り付け可能。`,
    },
    {
      category: 'ツール修正メモ',
      fileName: 'バッチ書き出しスクリプト改修.md',
      title: 'バッチ書き出しスクリプト改修',
      status: '未着手',
      offsetMs: 3600_000,
      body: `# 修正対象一覧\n\n既存自動化ツールのエラーハンドリングとログ出力を見直す。\n\n## 修正チェックリスト\n\n- [ ] 空フォルダ選択時の例外処理を安全化\n- [ ] 出力ファイル名の禁則文字サニタイズ\n- [ ] 処理完了後のクリップボードコピー対応\n\n\`\`\`typescript\nconst safeName = raw.replace(/[\\\\/:*?"<>|]/g, '_');\n\`\`\``,
    },
    {
      category: '画像・動画アイデア',
      fileName: 'UIモーション参考資料まとめ.md',
      title: 'UIモーション参考資料まとめ',
      status: '作業中',
      offsetMs: 7200_000,
      body: `# 参考リファレンス\n\n無骨なハードウェア調のトランジション（120ms〜180ms）を検証するための資料メモ。\n\n- このエリアにスクリーンショット（Ctrl+V）や画面収録動画（.mp4 / .webm）をドラッグ＆ドロップすると、同カテゴリの assets フォルダへ保存され再生確認ができます。`,
    },
    {
      category: 'ツール修正メモ',
      fileName: 'export_config.json',
      title: '書き出し設定スキーマ',
      status: '完了',
      offsetMs: 14400_000,
      body: JSON.stringify(
        {
          title: '書き出し設定スキーマ',
          status: '完了',
          targetFormat: 'markdown',
          assetsSubdir: 'assets',
          autoSort: 'updated_desc',
        },
        null,
        2
      ),
    },
  ];

  const tx = db.transaction(['categories', 'files'], 'readwrite');
  const catStore = tx.objectStore('categories');
  const fileStore = tx.objectStore('files');

  for (const name of initialCategories) {
    catStore.put({ name, createdAt: now });
  }

  for (const f of initialFiles) {
    const ext = getExtension(f.fileName) ?? 'md';
    const ts = now - f.offsetMs;
    const rawContent = serializeFileContent(
      ext,
      f.title,
      f.status,
      f.body,
      ts
    );
    fileStore.put({
      key: `${f.category}/${f.fileName}`,
      categoryName: f.category,
      fileName: f.fileName,
      rawContent,
      updatedAt: ts,
    } satisfies VirtualFileRecord);
  }

  await new Promise<void>((res, rej) => {
    tx.oncomplete = () => res();
    tx.onerror = () => rej(tx.error);
  });
}

export async function clearAllWorkspaceData(): Promise<void> {
  kvSet(STORAGE_KEYS.VIRTUAL_CLEARED, '1');
  await clearLastDirectoryHandle();

  try {
    const db = await openVirtualDb();
    const tx = db.transaction(['categories', 'files', 'assets'], 'readwrite');
    tx.objectStore('categories').clear();
    tx.objectStore('files').clear();
    tx.objectStore('assets').clear();
    await new Promise<void>((res) => {
      tx.oncomplete = () => res();
      tx.onerror = () => res();
    });
    db.close();
  } catch {
    // Ignore virtual DB clear error
  }

  try {
    if (await hasExistingIdb(LEGACY_VIRTUAL_DB_NAME)) {
      const legacyDb = await openIdb(LEGACY_VIRTUAL_DB_NAME, VIRTUAL_DB_VERSION, (d) => {
        if (!d.objectStoreNames.contains('categories')) {
          d.createObjectStore('categories', { keyPath: 'name' });
        }
        if (!d.objectStoreNames.contains('files')) {
          d.createObjectStore('files', { keyPath: 'key' });
        }
        if (!d.objectStoreNames.contains('assets')) {
          d.createObjectStore('assets', { keyPath: 'key' });
        }
      });
      const tx = legacyDb.transaction(['categories', 'files', 'assets'], 'readwrite');
      tx.objectStore('categories').clear();
      tx.objectStore('files').clear();
      tx.objectStore('assets').clear();
      await new Promise<void>((res) => {
        tx.oncomplete = () => res();
        tx.onerror = () => res();
      });
      legacyDb.close();
    }
  } catch {
    // Ignore legacy DB clear error
  }
}

export async function createVirtualBackend(): Promise<WorkspaceBackend> {
  const db = await openVirtualDb();
  await seedVirtualDbIfEmpty(db);
  const objectUrlCache = new Map<string, string>();

  return {
    mode: 'virtual',
    rootName: 'ブラウザローカル保存（テスト領域）',

    async listCategories(): Promise<CategoryEntry[]> {
      const tx = db.transaction(['categories', 'files'], 'readonly');
      const catsReq = tx.objectStore('categories').getAll();
      const fileKeyCursorReq = tx.objectStore('files').index('categoryName').openKeyCursor();

      const countMap = new Map<string, number>();

      const [cats] = await Promise.all([
        new Promise<Array<{ name: string }>>((res) => {
          catsReq.onsuccess = () => res(catsReq.result || []);
          catsReq.onerror = () => res([]);
        }),
        new Promise<void>((res) => {
          fileKeyCursorReq.onsuccess = () => {
            const cursor = fileKeyCursorReq.result;
            if (!cursor) {
              res();
              return;
            }
            const catName = String(cursor.key);
            const pk = String(cursor.primaryKey);
            const fileName = pk.startsWith(`${catName}/`)
              ? pk.slice(catName.length + 1)
              : pk;
            if (getExtension(fileName)) {
              countMap.set(catName, (countMap.get(catName) ?? 0) + 1);
            }
            cursor.continue();
          };
          fileKeyCursorReq.onerror = () => res();
        }),
      ]);

      return cats
        .map((c) => ({
          name: c.name,
          itemCount: countMap.get(c.name) ?? 0,
        }))
        .sort((a, b) => a.name.localeCompare(b.name, 'ja'));
    },

    async createCategory(name: string): Promise<void> {
      const parts = parseCategorySegments(name);
      if (parts.length === 0) {
        throw new Error(
          '有効なカテゴリ名を入力してください。（assets や . 始まりは使用できません）'
        );
      }
      const pathsToEnsure = parts.map((_, idx) =>
        parts.slice(0, idx + 1).join('/')
      );
      const tx = db.transaction('categories', 'readwrite');
      const store = tx.objectStore('categories');
      const now = Date.now();
      for (const path of pathsToEnsure) {
        const req = store.get(path);
        req.onsuccess = () => {
          if (!req.result) {
            store.put({ name: path, createdAt: now });
          }
        };
      }
      await new Promise<void>((res, rej) => {
        tx.oncomplete = () => res();
        tx.onerror = () => rej(tx.error);
      });
    },

    async renameCategory(oldName: string, newName: string): Promise<string> {
      const oldParts = parseCategorySegments(oldName);
      const newParts = parseCategorySegments(newName);
      const oldPath = oldParts.join('/');
      const safe = newParts.join('/');
      if (!safe) {
        throw new Error(
          '有効なカテゴリ名を入力してください。（assets や . 始まりは使用できません）'
        );
      }
      if (safe === oldPath) return oldPath;
      if (isDescendantOrSelfCategory(safe, oldPath)) {
        throw new Error('自分自身の配下にカテゴリを移動することはできません。');
      }

      const checkTx = db.transaction(
        ['categories', 'files', 'assets'],
        'readonly'
      );
      const catsReq = checkTx.objectStore('categories').getAll();
      const filesReq = checkTx.objectStore('files').getAll();
      const assetsReq = checkTx.objectStore('assets').getAll();

      const [allCats, allFiles, allAssets] = await Promise.all([
        new Promise<Array<{ name: string; createdAt?: number }>>((res) => {
          catsReq.onsuccess = () => res(catsReq.result || []);
          catsReq.onerror = () => res([]);
        }),
        new Promise<VirtualFileRecord[]>((res) => {
          filesReq.onsuccess = () => res(filesReq.result || []);
          filesReq.onerror = () => res([]);
        }),
        new Promise<VirtualAssetRecord[]>((res) => {
          assetsReq.onsuccess = () => res(assetsReq.result || []);
          assetsReq.onerror = () => res([]);
        }),
      ]);

      if (allCats.some((c) => c.name === safe)) {
        throw new Error('同じ名前のカテゴリが既に存在します。');
      }

      const existingCatSet = new Set(allCats.map((c) => c.name));
      const writeTx = db.transaction(
        ['categories', 'files', 'assets'],
        'readwrite'
      );
      const catStore = writeTx.objectStore('categories');
      const fileStore = writeTx.objectStore('files');
      const assetStore = writeTx.objectStore('assets');

      for (const anc of getCategoryAncestorPaths(safe)) {
        if (!existingCatSet.has(anc)) {
          catStore.put({ name: anc, createdAt: Date.now() });
        }
      }

      const targetCats = allCats.filter((c) =>
        isDescendantOrSelfCategory(c.name, oldPath)
      );
      if (targetCats.length === 0) {
        catStore.put({ name: safe, createdAt: Date.now() });
      } else {
        for (const c of targetCats) {
          catStore.delete(c.name);
          catStore.put({
            name: replaceCategoryPrefix(c.name, oldPath, safe),
            createdAt: c.createdAt ?? Date.now(),
          });
        }
      }

      for (const f of allFiles) {
        if (!isDescendantOrSelfCategory(f.categoryName, oldPath)) continue;
        const nextCat = replaceCategoryPrefix(f.categoryName, oldPath, safe);
        fileStore.delete(f.key);
        fileStore.put({
          ...f,
          key: `${nextCat}/${f.fileName}`,
          categoryName: nextCat,
        } satisfies VirtualFileRecord);
      }

      for (const a of allAssets) {
        if (!isDescendantOrSelfCategory(a.categoryName, oldPath)) continue;
        const nextCat = replaceCategoryPrefix(a.categoryName, oldPath, safe);
        assetStore.delete(a.key);
        const newKey = `${nextCat}/${a.relativePath}`;
        assetStore.put({
          ...a,
          key: newKey,
          categoryName: nextCat,
        } satisfies VirtualAssetRecord);

        const cachedUrl = objectUrlCache.get(a.key);
        if (cachedUrl) {
          objectUrlCache.delete(a.key);
          objectUrlCache.set(newKey, cachedUrl);
        }
      }

      await new Promise<void>((res, rej) => {
        writeTx.oncomplete = () => res();
        writeTx.onerror = () => rej(writeTx.error);
      });

      return safe;
    },

    async deleteCategory(name: string): Promise<void> {
      const targetPath = normalizeCategoryPath(name) || name;
      const readTx = db.transaction(
        ['categories', 'files', 'assets'],
        'readonly'
      );
      const catsReq = readTx.objectStore('categories').getAll();
      const filesReq = readTx.objectStore('files').getAll();
      const assetsReq = readTx.objectStore('assets').getAll();

      const [allCats, allFiles, allAssets] = await Promise.all([
        new Promise<Array<{ name: string }>>((res) => {
          catsReq.onsuccess = () => res(catsReq.result || []);
          catsReq.onerror = () => res([]);
        }),
        new Promise<VirtualFileRecord[]>((res) => {
          filesReq.onsuccess = () => res(filesReq.result || []);
          filesReq.onerror = () => res([]);
        }),
        new Promise<VirtualAssetRecord[]>((res) => {
          assetsReq.onsuccess = () => res(assetsReq.result || []);
          assetsReq.onerror = () => res([]);
        }),
      ]);

      const tx = db.transaction(['categories', 'files', 'assets'], 'readwrite');
      const catStore = tx.objectStore('categories');
      const fileStore = tx.objectStore('files');
      const assetStore = tx.objectStore('assets');

      for (const c of allCats) {
        if (isDescendantOrSelfCategory(c.name, targetPath)) {
          catStore.delete(c.name);
        }
      }
      for (const f of allFiles) {
        if (isDescendantOrSelfCategory(f.categoryName, targetPath)) {
          fileStore.delete(f.key);
        }
      }
      for (const a of allAssets) {
        if (isDescendantOrSelfCategory(a.categoryName, targetPath)) {
          assetStore.delete(a.key);
          const cached = objectUrlCache.get(a.key);
          if (cached) {
            URL.revokeObjectURL(cached);
            objectUrlCache.delete(a.key);
          }
        }
      }

      await new Promise<void>((res, rej) => {
        tx.oncomplete = () => res();
        tx.onerror = () => rej(tx.error);
      });
    },

    async listItems(categoryName: string): Promise<WorkspaceItem[]> {
      const tx = db.transaction('files', 'readonly');
      const idx = tx.objectStore('files').index('categoryName');
      const req = idx.getAll(categoryName);
      const records = await new Promise<VirtualFileRecord[]>((res) => {
        req.onsuccess = () => res(req.result || []);
        req.onerror = () => res([]);
      });

      return records
        .filter((r) => Boolean(getExtension(r.fileName)))
        .map((r) => ({
          id: r.key,
          categoryName: r.categoryName,
          ...parseFileContent(r.fileName, r.rawContent, r.updatedAt),
        }));
    },

    async saveItem(
      categoryName: string,
      item: WorkspaceItem,
      previousFileName?: string
    ): Promise<WorkspaceItem> {
      const nextFileName =
        item.extension === 'html'
          ? sanitizeHtmlFileName(item.fileName || item.title)
          : sanitizeFileName(item.fileName || item.title, item.extension);
      const now = Date.now();
      const rawContent = serializeFileContent(
        item.extension,
        item.title,
        item.status,
        item.body,
        now
      );

      const tx = db.transaction('files', 'readwrite');
      const store = tx.objectStore('files');
      if (previousFileName && previousFileName !== nextFileName) {
        store.delete(`${categoryName}/${previousFileName}`);
      }
      const nextKey = `${categoryName}/${nextFileName}`;
      store.put({
        key: nextKey,
        categoryName,
        fileName: nextFileName,
        rawContent,
        updatedAt: now,
      } satisfies VirtualFileRecord);

      await new Promise<void>((res, rej) => {
        tx.oncomplete = () => res();
        tx.onerror = () => rej(tx.error);
      });

      const parsed = parseFileContent(nextFileName, rawContent, now);
      return {
        id: nextKey,
        categoryName,
        ...parsed,
      };
    },

    async deleteItem(categoryName: string, fileName: string): Promise<void> {
      const tx = db.transaction('files', 'readwrite');
      tx.objectStore('files').delete(`${categoryName}/${fileName}`);
      await new Promise<void>((res, rej) => {
        tx.oncomplete = () => res();
        tx.onerror = () => rej(tx.error);
      });
    },

    async saveMediaAsset(
      categoryName: string,
      file: Blob,
      suggestedName?: string
    ) {
      const ext = inferExtensionFromMime(file.type, suggestedName);
      const stamp = new Date()
        .toISOString()
        .replace(/[-:T.Z]/g, '')
        .slice(0, 14);
      const rand = Math.random().toString(36).slice(2, 6);
      const fileName = `media_${stamp}_${rand}.${ext}`;
      const relativePath = `assets/${fileName}`;
      const key = `${categoryName}/${relativePath}`;
      const mimeType = inferMimeFromName(fileName, file.type);
      const kind: 'image' | 'video' =
        mimeType.startsWith('video/') || isVideoPath(fileName)
          ? 'video'
          : 'image';

      const tx = db.transaction('assets', 'readwrite');
      tx.objectStore('assets').put({
        key,
        categoryName,
        relativePath,
        fileName,
        mimeType,
        blob: file,
        size: file.size,
      } satisfies VirtualAssetRecord);

      await new Promise<void>((res, rej) => {
        tx.oncomplete = () => res();
        tx.onerror = () => rej(tx.error);
      });

      if (!objectUrlCache.has(key)) {
        objectUrlCache.set(key, URL.createObjectURL(file));
      }

      return {
        relativePath,
        fileName,
        mimeType,
        kind,
        size: file.size,
      };
    },

    async resolveMediaUrl(
      categoryName: string,
      relativePath: string
    ): Promise<string | null> {
      const cleanRel = relativePath.replace(/^\.?\//, '');
      const key = `${categoryName}/${cleanRel}`;
      const cached = objectUrlCache.get(key);
      if (cached) return cached;

      const tx = db.transaction('assets', 'readonly');
      const req = tx.objectStore('assets').get(key);
      const record = await new Promise<VirtualAssetRecord | null>((res) => {
        req.onsuccess = () => res((req.result as VirtualAssetRecord) ?? null);
        req.onerror = () => res(null);
      });

      if (!record) return null;
      const url = URL.createObjectURL(record.blob);
      objectUrlCache.set(key, url);
      return url;
    },

    async listCategoryMedia(categoryName: string): Promise<MediaAsset[]> {
      const tx = db.transaction('assets', 'readonly');
      const idx = tx.objectStore('assets').index('categoryName');
      const req = idx.getAll(categoryName);
      const records = await new Promise<VirtualAssetRecord[]>((res) => {
        req.onsuccess = () => res(req.result || []);
        req.onerror = () => res([]);
      });

      return records
        .map((r) => {
          let url = objectUrlCache.get(r.key);
          if (!url) {
            url = URL.createObjectURL(r.blob);
            objectUrlCache.set(r.key, url);
          }
          return {
            relativePath: r.relativePath,
            fileName: r.fileName,
            mimeType: r.mimeType,
            kind: (r.mimeType.startsWith('video/') || isVideoPath(r.fileName)
              ? 'video'
              : 'image') as 'image' | 'video',
            objectUrl: url,
            size: r.size,
          };
        })
        .sort((a, b) => b.fileName.localeCompare(a.fileName));
    },

    async deleteMediaAsset(
      categoryName: string,
      relativePath: string
    ): Promise<void> {
      const cleanRel = relativePath.replace(/^\.?\//, '');
      const key = `${categoryName}/${cleanRel}`;
      const cached = objectUrlCache.get(key);
      if (cached) {
        URL.revokeObjectURL(cached);
        objectUrlCache.delete(key);
      }

      const tx = db.transaction('assets', 'readwrite');
      tx.objectStore('assets').delete(key);
      await new Promise<void>((res, rej) => {
        tx.oncomplete = () => res();
        tx.onerror = () => rej(tx.error);
      });
    },

    async importItemRaw(
      categoryName: string,
      fileName: string,
      rawContent: string,
      updatedAt: number
    ): Promise<void> {
      const normalizedCat = normalizeCategoryPath(categoryName) || categoryName;
      const pathsToEnsure = [
        ...getCategoryAncestorPaths(normalizedCat),
        normalizedCat,
      ];
      const catTx = db.transaction('categories', 'readwrite');
      const catStore = catTx.objectStore('categories');
      for (const path of pathsToEnsure) {
        const req = catStore.get(path);
        req.onsuccess = () => {
          if (!req.result) {
            catStore.put({ name: path, createdAt: updatedAt || Date.now() });
          }
        };
      }
      await new Promise<void>((res, rej) => {
        catTx.oncomplete = () => res();
        catTx.onerror = () => rej(catTx.error);
      });

      const tx = db.transaction('files', 'readwrite');
      tx.objectStore('files').put({
        key: `${normalizedCat}/${fileName}`,
        categoryName: normalizedCat,
        fileName,
        rawContent,
        updatedAt: updatedAt || Date.now(),
      } satisfies VirtualFileRecord);
      await new Promise<void>((res, rej) => {
        tx.oncomplete = () => res();
        tx.onerror = () => rej(tx.error);
      });
    },

    async importMediaAssetExact(
      categoryName: string,
      relativePath: string,
      blob: Blob,
      mimeType?: string
    ): Promise<void> {
      const cleanRel = relativePath.replace(/^\.?\//, '');
      const parts = cleanRel.split('/').filter(Boolean);
      const fileName = parts[parts.length - 1] || cleanRel;
      const resolvedMime = inferMimeFromName(fileName, mimeType || blob.type);
      const key = `${categoryName}/${cleanRel}`;

      const tx = db.transaction('assets', 'readwrite');
      tx.objectStore('assets').put({
        key,
        categoryName,
        relativePath: cleanRel,
        fileName,
        mimeType: resolvedMime,
        blob,
        size: blob.size,
      } satisfies VirtualAssetRecord);
      await new Promise<void>((res, rej) => {
        tx.oncomplete = () => res();
        tx.onerror = () => rej(tx.error);
      });

      const existingUrl = objectUrlCache.get(key);
      if (existingUrl) {
        URL.revokeObjectURL(existingUrl);
      }
      objectUrlCache.set(key, URL.createObjectURL(blob));
    },
  };
}
