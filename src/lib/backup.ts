import {
  MarkId,
  MediaAsset,
  WorkspaceBackend,
  WorkspaceItem,
} from '../types/workspace';
import { parseFileContent } from './markdown';
import { VALID_MARK_IDS } from './marks';

export const BACKUP_FORMAT_VERSION = 'solid-stock-board-backup-v1';

export interface BackupCategoryRecord {
  name: string;
}

export interface BackupItemRecord {
  categoryName: string;
  fileName: string;
  rawContent: string;
  updatedAt: number;
  title?: string;
  status?: string;
}

export interface BackupMediaRecord {
  categoryName: string;
  relativePath: string;
  fileName: string;
  mimeType: string;
  size: number;
  dataBase64: string;
}

export interface WorkspaceBackupPayload {
  app: 'SOLID STOCK BOARD';
  version: typeof BACKUP_FORMAT_VERSION;
  exportedAt: string;
  sourceRootName?: string;
  categories: BackupCategoryRecord[];
  items: BackupItemRecord[];
  media: BackupMediaRecord[];
  categoryOrder?: string[];
  manualOrderByCategory?: Record<string, string[]>;
  itemMarksByKey?: Record<string, MarkId>;
}

export type ItemDiffStatus = 'missing' | 'conflict' | 'identical';
export type MediaDiffStatus = 'missing' | 'identical';

export interface ComparedItemEntry {
  key: string; // `${categoryName}/${fileName}`
  categoryName: string;
  fileName: string;
  title: string;
  status: ItemDiffStatus;
  incoming: BackupItemRecord;
  existing: WorkspaceItem | null;
}

export interface ComparedMediaEntry {
  key: string; // `${categoryName}/${relativePath}`
  categoryName: string;
  relativePath: string;
  fileName: string;
  mimeType: string;
  size: number;
  status: MediaDiffStatus;
  incoming: BackupMediaRecord;
  existing: MediaAsset | null;
}

export interface BackupDiffReport {
  payload: WorkspaceBackupPayload;
  missingCategories: string[];
  items: ComparedItemEntry[];
  media: ComparedMediaEntry[];
  counts: {
    missingCategories: number;
    missingItems: number;
    conflictItems: number;
    identicalItems: number;
    missingMedia: number;
    identicalMedia: number;
  };
}

function normalizeNewlines(text: string): string {
  return text.replace(/\r\n/g, '\n');
}

function stableJsonWithoutUpdated(raw: string): string | null {
  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      const clone: Record<string, unknown> = {};
      for (const k of Object.keys(parsed).sort()) {
        if (k === 'updated') continue;
        clone[k] = (parsed as Record<string, unknown>)[k];
      }
      return JSON.stringify(clone);
    }
    return JSON.stringify(parsed);
  } catch {
    return null;
  }
}

export function areItemsEquivalent(
  existing: WorkspaceItem,
  incomingRaw: string,
  incomingFileName: string,
  incomingUpdatedAt: number
): boolean {
  const incomingParsed = parseFileContent(
    incomingFileName,
    incomingRaw,
    incomingUpdatedAt
  );
  if (existing.extension !== incomingParsed.extension) return false;

  if (existing.extension === 'json') {
    const a = stableJsonWithoutUpdated(existing.rawContent);
    const b = stableJsonWithoutUpdated(incomingRaw);
    if (a !== null && b !== null) {
      return a === b;
    }
    return (
      normalizeNewlines(existing.rawContent) === normalizeNewlines(incomingRaw)
    );
  }

  return (
    existing.title === incomingParsed.title &&
    existing.status === incomingParsed.status &&
    normalizeNewlines(existing.body) === normalizeNewlines(incomingParsed.body)
  );
}

async function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(reader.error || new Error('Blob read failed'));
    reader.readAsDataURL(blob);
  });
}

export function base64ToBlob(base64: string, mimeType: string): Blob {
  const clean = base64.includes(',') ? base64.split(',')[1] : base64;
  const binary = atob(clean);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], {
    type: mimeType || 'application/octet-stream',
  });
}

export async function exportWorkspaceBackup(
  backend: WorkspaceBackend,
  manualOrderMap: Record<string, string[]>,
  itemMarksMap?: Record<string, MarkId>,
  categoryOrder?: string[]
): Promise<WorkspaceBackupPayload> {
  const cats = await backend.listCategories();
  const categories: BackupCategoryRecord[] = cats.map((c) => ({
    name: c.name,
  }));

  const items: BackupItemRecord[] = [];
  const media: BackupMediaRecord[] = [];
  const manualOrderByCategory: Record<string, string[]> = {};
  const itemMarksByKey: Record<string, MarkId> = {};

  const prefix = `${backend.rootName}::`;
  for (const [k, order] of Object.entries(manualOrderMap)) {
    if (k.startsWith(prefix)) {
      const catName = k.slice(prefix.length);
      if (catName && Array.isArray(order) && order.length > 0) {
        manualOrderByCategory[catName] = [...order];
      }
    }
  }
  if (itemMarksMap) {
    for (const [k, markId] of Object.entries(itemMarksMap)) {
      if (k.startsWith(prefix) && VALID_MARK_IDS.has(markId)) {
        const itemRelKey = k.slice(prefix.length);
        if (itemRelKey) {
          itemMarksByKey[itemRelKey] = markId;
        }
      }
    }
  }

  for (const cat of cats) {
    const [catItems, catMedia] = await Promise.all([
      backend.listItems(cat.name),
      backend.listCategoryMedia(cat.name),
    ]);

    for (const item of catItems) {
      items.push({
        categoryName: cat.name,
        fileName: item.fileName,
        rawContent: item.rawContent,
        updatedAt: item.updatedAt,
        title: item.title,
        status: item.status,
      });
    }

    for (const asset of catMedia) {
      try {
        const res = await fetch(asset.objectUrl);
        const blob = await res.blob();
        const dataBase64 = await blobToBase64(blob);
        media.push({
          categoryName: cat.name,
          relativePath: asset.relativePath,
          fileName: asset.fileName,
          mimeType: asset.mimeType || blob.type,
          size: asset.size,
          dataBase64,
        });
      } catch {
        // Skip unreadable media blob without aborting entire export
      }
    }
  }

  return {
    app: 'SOLID STOCK BOARD',
    version: BACKUP_FORMAT_VERSION,
    exportedAt: new Date().toISOString(),
    sourceRootName: backend.rootName,
    categories,
    items,
    media,
    categoryOrder:
      Array.isArray(categoryOrder) && categoryOrder.length > 0
        ? [...categoryOrder]
        : undefined,
    manualOrderByCategory,
    itemMarksByKey,
  };
}

export function parseWorkspaceBackup(rawJson: string): WorkspaceBackupPayload {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    throw new Error('JSONの解析に失敗しました。正しいバックアップファイルを選択してください。');
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('バックアップデータの形式が不正です。');
  }

  const obj = parsed as Partial<WorkspaceBackupPayload>;
  if (
    obj.version !== BACKUP_FORMAT_VERSION ||
    !Array.isArray(obj.categories) ||
    !Array.isArray(obj.items)
  ) {
    throw new Error(
      'SOLID STOCK BOARD の全体バックアップJSONではないか、バージョンが非対応です。'
    );
  }

  return {
    app: 'SOLID STOCK BOARD',
    version: BACKUP_FORMAT_VERSION,
    exportedAt:
      typeof obj.exportedAt === 'string' ? obj.exportedAt : new Date().toISOString(),
    sourceRootName:
      typeof obj.sourceRootName === 'string' ? obj.sourceRootName : undefined,
    categories: obj.categories.filter(
      (c): c is BackupCategoryRecord =>
        Boolean(c && typeof c.name === 'string' && c.name.trim())
    ),
    items: obj.items.filter(
      (it): it is BackupItemRecord =>
        Boolean(
          it &&
            typeof it.categoryName === 'string' &&
            typeof it.fileName === 'string' &&
            typeof it.rawContent === 'string'
        )
    ),
    media: Array.isArray(obj.media)
      ? obj.media.filter(
          (m): m is BackupMediaRecord =>
            Boolean(
              m &&
                typeof m.categoryName === 'string' &&
                typeof m.relativePath === 'string' &&
                typeof m.dataBase64 === 'string'
            )
        )
      : [],
    categoryOrder: Array.isArray(obj.categoryOrder)
      ? obj.categoryOrder.filter((n): n is string => typeof n === 'string' && Boolean(n.trim()))
      : undefined,
    manualOrderByCategory:
      obj.manualOrderByCategory && typeof obj.manualOrderByCategory === 'object'
        ? obj.manualOrderByCategory
        : undefined,
    itemMarksByKey:
      obj.itemMarksByKey && typeof obj.itemMarksByKey === 'object'
        ? Object.fromEntries(
            Object.entries(obj.itemMarksByKey).filter(
              ([, v]) => VALID_MARK_IDS.has(v as MarkId)
            )
          )
        : undefined,
  };
}

export async function analyzeBackupDiff(
  backend: WorkspaceBackend,
  payload: WorkspaceBackupPayload
): Promise<BackupDiffReport> {
  const existingCats = await backend.listCategories();
  const existingCatNames = new Set(existingCats.map((c) => c.name));

  const existingItemMap = new Map<string, WorkspaceItem>();
  const existingMediaMap = new Map<string, MediaAsset>();

  for (const cat of existingCats) {
    const [catItems, catMedia] = await Promise.all([
      backend.listItems(cat.name),
      backend.listCategoryMedia(cat.name),
    ]);
    for (const it of catItems) {
      existingItemMap.set(`${cat.name}/${it.fileName}`, it);
    }
    for (const m of catMedia) {
      const cleanRel = m.relativePath.replace(/^\.?\//, '');
      existingMediaMap.set(`${cat.name}/${cleanRel}`, m);
    }
  }

  const allIncomingCatNames = new Set<string>();
  for (const c of payload.categories) allIncomingCatNames.add(c.name);
  for (const it of payload.items) allIncomingCatNames.add(it.categoryName);
  for (const m of payload.media) allIncomingCatNames.add(m.categoryName);

  const missingCategories = Array.from(allIncomingCatNames).filter(
    (name) => name.trim() && !existingCatNames.has(name)
  );

  const items: ComparedItemEntry[] = [];
  let missingItems = 0;
  let conflictItems = 0;
  let identicalItems = 0;

  for (const incoming of payload.items) {
    const key = `${incoming.categoryName}/${incoming.fileName}`;
    const existing = existingItemMap.get(key) ?? null;
    const parsedIncoming = parseFileContent(
      incoming.fileName,
      incoming.rawContent,
      incoming.updatedAt
    );

    let status: ItemDiffStatus;
    if (!existing) {
      status = 'missing';
      missingItems += 1;
    } else if (
      areItemsEquivalent(
        existing,
        incoming.rawContent,
        incoming.fileName,
        incoming.updatedAt
      )
    ) {
      status = 'identical';
      identicalItems += 1;
    } else {
      status = 'conflict';
      conflictItems += 1;
    }

    items.push({
      key,
      categoryName: incoming.categoryName,
      fileName: incoming.fileName,
      title: incoming.title || parsedIncoming.title,
      status,
      incoming,
      existing,
    });
  }

  const media: ComparedMediaEntry[] = [];
  let missingMedia = 0;
  let identicalMedia = 0;

  for (const incoming of payload.media) {
    const cleanRel = incoming.relativePath.replace(/^\.?\//, '');
    const key = `${incoming.categoryName}/${cleanRel}`;
    const existing = existingMediaMap.get(key) ?? null;
    const status: MediaDiffStatus = existing ? 'identical' : 'missing';
    if (status === 'missing') {
      missingMedia += 1;
    } else {
      identicalMedia += 1;
    }

    media.push({
      key,
      categoryName: incoming.categoryName,
      relativePath: cleanRel,
      fileName: incoming.fileName,
      mimeType: incoming.mimeType,
      size: incoming.size,
      status,
      incoming,
      existing,
    });
  }

  return {
    payload,
    missingCategories,
    items,
    media,
    counts: {
      missingCategories: missingCategories.length,
      missingItems,
      conflictItems,
      identicalItems,
      missingMedia,
      identicalMedia,
    },
  };
}

export async function applyBackupImport(
  backend: WorkspaceBackend,
  report: BackupDiffReport,
  selectedItemKeys: Set<string>,
  selectedMediaKeys: Set<string>,
  createEmptyMissingCategories: boolean
): Promise<{
  createdCategories: number;
  addedItems: number;
  overwrittenItems: number;
  addedMedia: number;
}> {
  const existingCats = await backend.listCategories();
  const knownCats = new Set(existingCats.map((c) => c.name));

  let createdCategories = 0;
  const ensureCategory = async (name: string) => {
    if (!name.trim() || knownCats.has(name)) return;
    await backend.createCategory(name);
    knownCats.add(name);
    createdCategories += 1;
  };

  if (createEmptyMissingCategories) {
    for (const catName of report.missingCategories) {
      await ensureCategory(catName);
    }
  }

  let addedItems = 0;
  let overwrittenItems = 0;

  for (const entry of report.items) {
    if (!selectedItemKeys.has(entry.key)) continue;
    await ensureCategory(entry.categoryName);
    await backend.importItemRaw(
      entry.categoryName,
      entry.fileName,
      entry.incoming.rawContent,
      entry.incoming.updatedAt || Date.now()
    );
    if (entry.status === 'missing') {
      addedItems += 1;
    } else if (entry.status === 'conflict') {
      overwrittenItems += 1;
    }
  }

  let addedMedia = 0;
  for (const m of report.media) {
    if (!selectedMediaKeys.has(m.key)) continue;
    await ensureCategory(m.categoryName);
    const blob = base64ToBlob(m.incoming.dataBase64, m.mimeType);
    await backend.importMediaAssetExact(
      m.categoryName,
      m.relativePath,
      blob,
      m.mimeType
    );
    addedMedia += 1;
  }

  return {
    createdCategories,
    addedItems,
    overwrittenItems,
    addedMedia,
  };
}
