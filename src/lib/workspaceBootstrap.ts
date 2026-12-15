import {
  CategoryEntry,
  MediaAsset,
  WorkspaceBackend,
  WorkspaceItem,
} from '../types/workspace';
import { kvGet, kvSet, STORAGE_KEYS } from './kvStore';
import {
  createFsaBackend,
  createVirtualBackend,
  FsaDirectoryHandle,
  loadLastDirectoryHandle,
  verifyFsaPermission,
} from './workspaceFs';

export interface SavedWorkspaceSelection {
  categoryName: string | null;
  itemId: string | null;
}

export interface InitialWorkspaceData {
  backend: WorkspaceBackend;
  categories: CategoryEntry[];
  itemsByCategory: Record<string, WorkspaceItem[]>;
  selectedCategory: string | null;
  items: WorkspaceItem[];
  categoryMedia: MediaAsset[];
  selectedItemId: string | null;
  pendingReconnectHandle?: FsaDirectoryHandle | null;
}

function parseJsonRecord<T>(raw: string | null): Record<string, T> {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, T>)
      : {};
  } catch {
    return {};
  }
}

export function loadLastSelectionForRoot(
  rootName: string
): SavedWorkspaceSelection | null {
  const map = parseJsonRecord<SavedWorkspaceSelection>(
    kvGet(STORAGE_KEYS.LAST_SELECTION)
  );
  return map[rootName] ?? null;
}

export function saveLastSelectionForRoot(
  rootName: string,
  categoryName: string | null,
  itemId: string | null
): void {
  const map = parseJsonRecord<SavedWorkspaceSelection>(
    kvGet(STORAGE_KEYS.LAST_SELECTION)
  );
  map[rootName] = { categoryName, itemId };
  kvSet(STORAGE_KEYS.LAST_SELECTION, JSON.stringify(map));
}

export function sortCategoriesBySavedOrder(
  cats: CategoryEntry[],
  rootName: string,
  categoryOrderMap: Record<string, string[]>
): CategoryEntry[] {
  const catKey = `${rootName}::categories`;
  const savedOrder = categoryOrderMap[catKey] ?? [];
  if (savedOrder.length === 0) return cats;
  const rankMap = new Map<string, number>();
  savedOrder.forEach((name, idx) => rankMap.set(name, idx));
  return [...cats].sort((a, b) => {
    const ra = rankMap.get(a.name);
    const rb = rankMap.get(b.name);
    if (ra !== undefined && rb !== undefined) return ra - rb;
    if (ra !== undefined) return -1;
    if (rb !== undefined) return 1;
    return a.name.localeCompare(b.name, 'ja');
  });
}

export function pickInitialItemId(
  items: WorkspaceItem[],
  rootName: string,
  categoryName: string,
  preferredItemId?: string | null
): string | null {
  if (items.length === 0) return null;
  if (preferredItemId && items.some((it) => it.id === preferredItemId)) {
    return preferredItemId;
  }

  const manualOrderMap = parseJsonRecord<string[]>(
    kvGet(STORAGE_KEYS.MANUAL_ORDER)
  );
  const itemMarksMap = parseJsonRecord<string>(
    kvGet(STORAGE_KEYS.ITEM_MARKS)
  );
  const orderKey = `${rootName}::${categoryName}`;
  const savedOrder = manualOrderMap[orderKey] ?? [];
  const rankMap = new Map<string, number>();
  savedOrder.forEach((fn, idx) => rankMap.set(fn, idx));

  const sorted = [...items].sort((a, b) => {
    const aPin = itemMarksMap[`${rootName}::${a.categoryName}/${a.fileName}`] === 'pin' ? 0 : 1;
    const bPin = itemMarksMap[`${rootName}::${b.categoryName}/${b.fileName}`] === 'pin' ? 0 : 1;
    if (aPin !== bPin) return aPin - bPin;

    const ra = rankMap.get(a.fileName);
    const rb = rankMap.get(b.fileName);
    if (ra !== undefined && rb !== undefined) return ra - rb;
    if (ra === undefined && rb !== undefined) return -1;
    if (ra !== undefined && rb === undefined) return 1;
    return b.updatedAt - a.updatedAt;
  });

  return sorted[0]?.id ?? null;
}

export async function loadWorkspaceSnapshot(
  activeBackend: WorkspaceBackend,
  preferredCategory?: string | null,
  preferredItemId?: string | null
): Promise<InitialWorkspaceData> {
  const cats = await activeBackend.listCategories();
  const catItemEntries = await Promise.all(
    cats.map(
      async (c) => [c.name, await activeBackend.listItems(c.name)] as const
    )
  );
  const itemsByCategory = Object.fromEntries(catItemEntries);

  const categoryOrderMap = parseJsonRecord<string[]>(
    kvGet(STORAGE_KEYS.CATEGORY_ORDER)
  );
  const sortedCats = sortCategoriesBySavedOrder(
    cats,
    activeBackend.rootName,
    categoryOrderMap
  );

  const savedSelection = loadLastSelectionForRoot(activeBackend.rootName);
  const catNames = new Set(cats.map((c) => c.name));

  let nextCat: string | null = null;
  if (preferredCategory && catNames.has(preferredCategory)) {
    nextCat = preferredCategory;
  } else if (
    savedSelection?.categoryName &&
    catNames.has(savedSelection.categoryName) &&
    (itemsByCategory[savedSelection.categoryName]?.length ?? 0) > 0
  ) {
    nextCat = savedSelection.categoryName;
  } else {
    const firstNonEmpty = sortedCats.find(
      (c) => (itemsByCategory[c.name]?.length ?? 0) > 0
    );
    nextCat = firstNonEmpty?.name ?? sortedCats[0]?.name ?? null;
  }

  if (!nextCat) {
    return {
      backend: activeBackend,
      categories: cats,
      itemsByCategory,
      selectedCategory: null,
      items: [],
      categoryMedia: [],
      selectedItemId: null,
    };
  }

  const loadedItems = itemsByCategory[nextCat] ?? [];
  const loadedMedia = await activeBackend.listCategoryMedia(nextCat);
  const targetPreferredItemId =
    preferredItemId !== undefined
      ? preferredItemId
      : savedSelection?.categoryName === nextCat
      ? savedSelection.itemId
      : null;

  const nextItemId = pickInitialItemId(
    loadedItems,
    activeBackend.rootName,
    nextCat,
    targetPreferredItemId
  );

  return {
    backend: activeBackend,
    categories: cats,
    itemsByCategory,
    selectedCategory: nextCat,
    items: loadedItems,
    categoryMedia: loadedMedia,
    selectedItemId: nextItemId,
  };
}

export async function preloadInitialWorkspace(): Promise<InitialWorkspaceData> {
  let pendingReconnectHandle: FsaDirectoryHandle | null = null;
  try {
    const lastHandle = await loadLastDirectoryHandle();
    if (lastHandle) {
      const permitted = await verifyFsaPermission(lastHandle, false);
      if (permitted) {
        const fsa = createFsaBackend(lastHandle);
        return await loadWorkspaceSnapshot(fsa);
      }
      pendingReconnectHandle = lastHandle;
    }
  } catch {
    // Fall back to virtual workspace if FSA handle fails
  }

  const virtual = await createVirtualBackend();
  const snapshot = await loadWorkspaceSnapshot(virtual);
  return {
    ...snapshot,
    pendingReconnectHandle,
  };
}
