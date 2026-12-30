import React, { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  ChevronDown,
  ExternalLink,
  FolderOpen,
  Maximize2,
  Minimize2,
  Plus,
  RotateCw,
  Search,
  Unplug,
  X,
} from 'lucide-react';
import {
  AppTheme,
  CategoryEntry,
  EditorFontFamily,
  EditorSettings,
  EditorViewMode,
  ItemListEntry,
  ItemShortcut,
  ItemStatus,
  MarkId,
  MediaAsset,
  MoveDirection,
  SortOption,
  SupportedExtension,
  VisualTextMark,
  WorkspaceBackend,
  WorkspaceItem,
} from './types/workspace';
import {
  clearAllWorkspaceData,
  clearLastDirectoryHandle,
  createFsaBackend,
  createVirtualBackend,
  FsaDirectoryHandle,
  loadLastDirectoryHandle,
  saveLastDirectoryHandle,
  verifyFsaPermission,
} from './lib/workspaceFs';
import {
  buildSaveAsFileName,
  compareWorkspaceItemsByName,
  extractAutoTitleFromBody,
  extractMediaReferences,
  extractPreviewText,
  getExtension,
  hasHtmlTitleTag,
  isHtmlDocumentForGuard,
  isImagePath,
  isMarkdownFormattedForChatGuard,
  isPlaceholderTitle,
  isSingleH1LineWithoutNewline,
  isSupportedTextFile,
  isVideoPath,
  parseFileContent,
  readTextFileSmart,
  resolveUniqueNewFileName,
  sanitizeFileName,
  sanitizeHtmlFileName,
  serializeFileContent,
  stripExtension,
} from './lib/markdown';
import { DroppedPayload } from './lib/folderDrop';
import { getDict } from './lib/i18n';
import { kvGet, kvRemove, kvSet, STORAGE_KEYS } from './lib/kvStore';
import { getMarkLabel, VALID_MARK_IDS } from './lib/marks';
import type { BackupDiffReport } from './lib/backup';
import { CategoryPane } from './components/CategoryPane';
import { ItemListPane } from './components/ItemListPane';
import {
  EditorPane,
  EditorPaneHandle,
  FindReplaceScope,
} from './components/EditorPane';
import { ControlPanel } from './components/ControlPanel';
import { PWAInstallButton } from './components/PWAInstallButton';
import { ConnectedPlugIcon } from './components/ConnectedPlugIcon';

const LazyBackupCompareModal = React.lazy(() =>
  import('./components/BackupCompareModal').then((m) => ({
    default: m.BackupCompareModal,
  }))
);
import {
  InitialWorkspaceData,
  loadLastSelectionForRoot,
  pickInitialItemId,
  saveLastSelectionForRoot,
} from './lib/workspaceBootstrap';
import {
  checkLocalEdgeTtsHealth,
  extractBrowserVoiceOptions,
  LOCAL_EDGE_VOICE_OPTIONS,
  TtsVoiceOption,
} from './lib/localEdgeTts';
import { itemMatchesSearch } from './lib/searchHighlight';
import {
  buildRenumberedCategoryLeaf,
  formatCategoryDisplayOption,
  getCategoryAncestorPaths,
  getCategoryLeafName,
  getCategoryParent,
  isDescendantOrSelfCategory,
  normalizeCategoryPath,
  replaceCategoryPrefix,
  sortCategoriesHierarchically,
} from './lib/categoryPath';

const STATUS_RANK: Record<ItemStatus, number> = {
  作業中: 0,
  未着手: 1,
  完了: 2,
};

const SETTINGS_STORAGE_KEY = STORAGE_KEYS.EDITOR_SETTINGS;
const PANE_WIDTHS_STORAGE_KEY = STORAGE_KEYS.PANE_WIDTHS;
const MANUAL_ORDER_STORAGE_KEY = STORAGE_KEYS.MANUAL_ORDER;
const CATEGORY_ORDER_STORAGE_KEY = STORAGE_KEYS.CATEGORY_ORDER;
const ITEM_MARKS_STORAGE_KEY = STORAGE_KEYS.ITEM_MARKS;
const VISUAL_MARKS_STORAGE_KEY = STORAGE_KEYS.VISUAL_MARKS;
const ITEM_SHORTCUTS_STORAGE_KEY = STORAGE_KEYS.ITEM_SHORTCUTS;
const SORT_OPTION_STORAGE_KEY = STORAGE_KEYS.SORT_OPTION;

const DEFAULT_SETTINGS: EditorSettings = {
  theme: 'black',
  lang: 'ja',
  whiteboardMode: true,
  fontSize: 15,
  fontWeight: 400,
  lineHeight: 1.7,
  inkOpacity: 100,
  fontFamily: 'mono',
  categoryFontSize: 13,
  itemTitleFontSize: 13,
  tocFontSize: 13,
  tocWidth: 240,
  tocShowReadButtons: true,
  writingDirection: 'horizontal',
  showControlPanel: true,
  markColors: {},
  markMono: {},
  monoMarkColor: '',
  monoMarkColorsByTheme: {},
  speechVoice: LOCAL_EDGE_VOICE_OPTIONS[0].id,
  archiveDualVoice: true,
  archiveUserVoice: LOCAL_EDGE_VOICE_OPTIONS[1].id,
  archiveAiVoice: LOCAL_EDGE_VOICE_OPTIONS[0].id,
  voiceRates: {},
  voicePitches: {},
  voiceVolumes: {},
  mdEditMode: 'visual',
};

interface PaneWidths {
  left: number;
  center: number;
  panel: number;
}

const DEFAULT_WIDTHS: PaneWidths = {
  left: 220,
  center: 300,
  panel: 290,
};

const MAX_LEFT_WIDTH = 520;
const MAX_CENTER_WIDTH = 600;
const MIN_EDITOR_WIDTH = 560;

const THEME_META: Record<
  AppTheme,
  { label: string; swatch: string; next: AppTheme }
> = {
  black: { label: 'BLACK', swatch: '#0F1216', next: 'gray' },
  gray: { label: 'GRAY', swatch: '#D5D8DC', next: 'mono' },
  mono: { label: 'MONO', swatch: '#FFFFFF', next: 'paper' },
  paper: { label: 'PAPER', swatch: '#D95430', next: 'black' },
};

function loadInitialSettings(): EditorSettings {
  try {
    const raw = kvGet(SETTINGS_STORAGE_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    const parsed = JSON.parse(raw);
    if (parsed.theme === 'white') parsed.theme = 'mono';
    const activeTheme: AppTheme =
      parsed.theme === 'gray' ||
      parsed.theme === 'mono' ||
      parsed.theme === 'paper'
        ? parsed.theme
        : 'black';
    if (
      !parsed.monoMarkColorsByTheme &&
      typeof parsed.monoMarkColor === 'string' &&
      parsed.monoMarkColor.trim()
    ) {
      parsed.monoMarkColorsByTheme = {
        [activeTheme]: parsed.monoMarkColor.trim(),
      };
      parsed.monoMarkColor = '';
    }
    return { ...DEFAULT_SETTINGS, ...parsed };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

function loadInitialWidths(): PaneWidths {
  try {
    const raw = kvGet(PANE_WIDTHS_STORAGE_KEY);
    if (!raw) return DEFAULT_WIDTHS;
    return { ...DEFAULT_WIDTHS, ...JSON.parse(raw) };
  } catch {
    return DEFAULT_WIDTHS;
  }
}

function loadInitialSortOption(): SortOption {
  try {
    const raw = kvGet(SORT_OPTION_STORAGE_KEY);
    if (
      raw === 'manual' ||
      raw === 'title_asc' ||
      raw === 'title_desc' ||
      raw === 'updated_desc' ||
      raw === 'updated_asc' ||
      raw === 'status_order'
    ) {
      return raw;
    }
    return 'manual';
  } catch {
    return 'manual';
  }
}

interface AppProps {
  initialWorkspace?: InitialWorkspaceData;
}

export default function App({ initialWorkspace }: AppProps) {
  const [backend, setBackend] = useState<WorkspaceBackend | null>(
    () => initialWorkspace?.backend ?? null
  );
  const [categories, setCategories] = useState<CategoryEntry[]>(
    () => initialWorkspace?.categories ?? []
  );
  const [selectedCategory, setSelectedCategory] = useState<string | null>(
    () => initialWorkspace?.selectedCategory ?? null
  );
  const [items, setItems] = useState<WorkspaceItem[]>(
    () => initialWorkspace?.items ?? []
  );
  const [itemsByCategory, setItemsByCategory] = useState<
    Record<string, WorkspaceItem[]>
  >(() => initialWorkspace?.itemsByCategory ?? {});
  const [selectedItemId, setSelectedItemId] = useState<string | null>(
    () => initialWorkspace?.selectedItemId ?? null
  );
  const [selectedShortcutId, setSelectedShortcutId] = useState<string | null>(
    null
  );
  const [categoryMedia, setCategoryMedia] = useState<MediaAsset[]>(
    () => initialWorkspace?.categoryMedia ?? []
  );
  const [isWorkspaceLoading, setIsWorkspaceLoading] = useState<boolean>(
    () => !initialWorkspace
  );
  const [isCategoryLoading, setIsCategoryLoading] = useState<boolean>(false);

  const [settings, setSettings] = useState<EditorSettings>(loadInitialSettings);
  const [paneWidths, setPaneWidths] = useState<PaneWidths>(loadInitialWidths);
  const [themeDropdownOpen, setThemeDropdownOpen] = useState(false);

  const [searchQuery, setSearchQuery] = useState('');
  const [searchScope, setSearchScope] = useState<'all' | 'category'>('all');
  const [panelFindQuery, setPanelFindQuery] = useState('');
  const [panelFindActive, setPanelFindActive] = useState(false);
  const [findScope, setFindScope] = useState<FindReplaceScope>('all');
  const [editorHasSelection, setEditorHasSelection] = useState(false);
  const [statusFilter, setStatusFilter] = useState<ItemStatus | 'すべて'>('すべて');
  const [sortOption, setSortOption] = useState<SortOption>(loadInitialSortOption);
  const handleChangeSort = useCallback((nextSort: SortOption) => {
    setSortOption(nextSort);
    kvSet(SORT_OPTION_STORAGE_KEY, nextSort);
  }, []);
  const [checkedItemIds, setCheckedItemIds] = useState<string[]>([]);
  const [checkedCategories, setCheckedCategories] = useState<string[]>([]);
  const [categoryOrderMap, setCategoryOrderMap] = useState<Record<string, string[]>>(() => {
    try {
      const raw = kvGet(CATEGORY_ORDER_STORAGE_KEY);
      return raw ? (JSON.parse(raw) as Record<string, string[]>) : {};
    } catch {
      return {};
    }
  });
  const [manualOrderMap, setManualOrderMap] = useState<Record<string, string[]>>(() => {
    try {
      const raw = kvGet(MANUAL_ORDER_STORAGE_KEY);
      return raw ? (JSON.parse(raw) as Record<string, string[]>) : {};
    } catch {
      return {};
    }
  });
  const [itemMarksMap, setItemMarksMap] = useState<Record<string, MarkId>>(() => {
    try {
      const raw = kvGet(ITEM_MARKS_STORAGE_KEY);
      if (!raw) return {};
      const parsed = JSON.parse(raw) as Record<string, string>;
      const valid: Record<string, MarkId> = {};
      for (const [k, v] of Object.entries(parsed)) {
        if (VALID_MARK_IDS.has(v as MarkId)) {
          valid[k] = v as MarkId;
        }
      }
      return valid;
    } catch {
      return {};
    }
  });
  const [visualMarksMap, setVisualMarksMap] = useState<
    Record<string, VisualTextMark[]>
  >(() => {
    try {
      const raw = kvGet(VISUAL_MARKS_STORAGE_KEY);
      if (!raw) return {};
      const parsed = JSON.parse(raw) as Record<string, VisualTextMark[]>;
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
        ? parsed
        : {};
    } catch {
      return {};
    }
  });
  const [shortcutsMap, setShortcutsMap] = useState<
    Record<string, ItemShortcut[]>
  >(() => {
    try {
      const raw = kvGet(ITEM_SHORTCUTS_STORAGE_KEY);
      if (!raw) return {};
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        return {};
      }
      const valid: Record<string, ItemShortcut[]> = {};
      for (const [k, list] of Object.entries(parsed)) {
        if (!Array.isArray(list)) continue;
        valid[k] = list.filter(
          (entry): entry is ItemShortcut =>
            Boolean(entry) &&
            typeof entry === 'object' &&
            typeof (entry as ItemShortcut).id === 'string' &&
            typeof (entry as ItemShortcut).categoryName === 'string' &&
            typeof (entry as ItemShortcut).sourceCategoryName === 'string' &&
            typeof (entry as ItemShortcut).sourceFileName === 'string'
        );
      }
      return valid;
    } catch {
      return {};
    }
  });
  const [viewMode, setViewMode] = useState<EditorViewMode>('preview');
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [isReloading, setIsReloading] = useState(false);

  const [canUndo, setCanUndo] = useState(false);
  const [canRedo, setCanRedo] = useState(false);
  const [lastRenamedIdPair, setLastRenamedIdPair] = useState<{
    from: string;
    to: string;
  } | null>(null);
  const [panelStatusMsg, setPanelStatusMsg] = useState('READY');
  const [overwriteNotice, setOverwriteNotice] = useState<{
    seq: number;
    fileName: string;
    isError?: boolean;
  } | null>(null);

  const [fsaNotice, setFsaNotice] = useState<{
    type: 'iframe' | 'unsupported' | 'error';
    message: string;
  } | null>(null);
  const [pendingReconnectHandle, setPendingReconnectHandle] =
    useState<FsaDirectoryHandle | null>(
      () => initialWorkspace?.pendingReconnectHandle ?? null
    );

  const [showNewModal, setShowNewModal] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newExt, setNewExt] = useState<SupportedExtension>('md');
  const [newTargetCategory, setNewTargetCategory] = useState<string>('');

  const [showSaveAsModal, setShowSaveAsModal] = useState(false);
  const [saveAsExt, setSaveAsExt] = useState<SupportedExtension>('txt');
  const [saveAsTimestamp, setSaveAsTimestamp] = useState(true);
  const [saveAsFileName, setSaveAsFileName] = useState('');

  const [backupBusy, setBackupBusy] = useState<'idle' | 'exporting' | 'comparing'>('idle');
  const [backupDiffReport, setBackupDiffReport] = useState<BackupDiffReport | null>(null);
  const [backupImporting, setBackupImporting] = useState(false);

  const [ttsVoices, setTtsVoices] = useState<TtsVoiceOption[]>(() => {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      return [
        ...LOCAL_EDGE_VOICE_OPTIONS,
        ...extractBrowserVoiceOptions(window.speechSynthesis.getVoices()),
      ];
    }
    return [...LOCAL_EDGE_VOICE_OPTIONS];
  });
  const [localEdgeStatus, setLocalEdgeStatus] = useState<
    'unknown' | 'checking' | 'connected' | 'disconnected'
  >('unknown');

  const handleCheckLocalEdge = useCallback(async (): Promise<boolean> => {
    setLocalEdgeStatus('checking');
    const ok = await checkLocalEdgeTtsHealth();
    setLocalEdgeStatus(ok ? 'connected' : 'disconnected');
    return ok;
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    const syncVoices = () => {
      const browserOpts = extractBrowserVoiceOptions(
        window.speechSynthesis.getVoices()
      );
      setTtsVoices([...LOCAL_EDGE_VOICE_OPTIONS, ...browserOpts]);
    };
    syncVoices();
    window.speechSynthesis.addEventListener?.('voiceschanged', syncVoices);
    return () => {
      window.speechSynthesis.removeEventListener?.('voiceschanged', syncVoices);
    };
  }, []);

  const editorRef = useRef<EditorPaneHandle | null>(null);
  const workspaceRowRef = useRef<HTMLDivElement | null>(null);
  const themeMenuRef = useRef<HTMLDivElement | null>(null);
  const openStandaloneInputRef = useRef<HTMLInputElement | null>(null);
  const backupInputRef = useRef<HTMLInputElement | null>(null);
  const dirtyItemRef = useRef<{
    item: WorkspaceItem;
    previousFileName: string;
    titleChanged?: boolean;
  } | null>(null);
  const itemsByCategoryRef = useRef<Record<string, WorkspaceItem[]>>(itemsByCategory);
  itemsByCategoryRef.current = itemsByCategory;
  const backendRef = useRef<WorkspaceBackend | null>(backend);
  backendRef.current = backend;
  const categoryOrderMapRef = useRef<Record<string, string[]>>(categoryOrderMap);
  categoryOrderMapRef.current = categoryOrderMap;
  const workspaceEpochRef = useRef(0);
  const saveTimerRef = useRef<number | null>(null);
  const overwriteTimerRef = useRef<number | null>(null);
  const lastCheckedIdRef = useRef<string | null>(null);
  const lastCheckedCategoryRef = useRef<string | null>(null);
  const selectedCategoryRef = useRef<string | null>(selectedCategory);
  selectedCategoryRef.current = selectedCategory;
  const selectedItemIdRef = useRef<string | null>(selectedItemId);
  selectedItemIdRef.current = selectedItemId;
  const selectedShortcutIdRef = useRef<string | null>(selectedShortcutId);
  selectedShortcutIdRef.current = selectedShortcutId;
  const shortcutsMapRef = useRef<Record<string, ItemShortcut[]>>(shortcutsMap);
  shortcutsMapRef.current = shortcutsMap;
  const manualTitleItemIdsRef = useRef<Set<string>>(new Set());
  const isCreatingItemRef = useRef(false);
  const searchQueryRef = useRef(searchQuery);
  searchQueryRef.current = searchQuery;
  const statusFilterRef = useRef(statusFilter);
  statusFilterRef.current = statusFilter;
  const sortOptionRef = useRef(sortOption);
  sortOptionRef.current = sortOption;
  const sortItemsListRef = useRef<
    (
      list: WorkspaceItem[],
      mode: SortOption,
      categoryName: string | null
    ) => WorkspaceItem[]
  >((list) => list);
  const handleSelectItemRef = useRef<(item: WorkspaceItem) => Promise<void>>(
    async () => {}
  );

  const dict = useMemo(() => getDict(settings.lang), [settings.lang]);

  const orderedCategories = useMemo(() => {
    const key = `${backend?.rootName ?? 'default'}::categories`;
    const saved = categoryOrderMap[key] ?? [];
    return sortCategoriesHierarchically(categories, saved);
  }, [categories, categoryOrderMap, backend?.rootName]);

  const activeShortcuts = useMemo(
    () => shortcutsMap[backend?.rootName ?? 'default'] ?? [],
    [shortcutsMap, backend?.rootName]
  );

  const persistShortcuts = useCallback(
    async (
      nextList: ItemShortcut[],
      targetBackend?: WorkspaceBackend | null
    ) => {
      const activeBackend = targetBackend ?? backendRef.current;
      const rootKey = activeBackend?.rootName ?? 'default';
      const nextMap = { ...shortcutsMapRef.current, [rootKey]: nextList };
      shortcutsMapRef.current = nextMap;
      setShortcutsMap(nextMap);
      kvSet(ITEM_SHORTCUTS_STORAGE_KEY, JSON.stringify(nextMap));
      if (activeBackend?.writeShortcuts) {
        await activeBackend.writeShortcuts(nextList);
      }
    },
    []
  );

  const selectedItem = useMemo(() => {
    if (!selectedItemId) return null;
    const inCurrent = items.find((it) => it.id === selectedItemId);
    if (inCurrent) return inCurrent;
    for (const list of Object.values(itemsByCategory)) {
      const found = list.find((it) => it.id === selectedItemId);
      if (found) return found;
    }
    return null;
  }, [items, itemsByCategory, selectedItemId]);

  const handleUpdateSettings = useCallback((patch: Partial<EditorSettings>) => {
    setSettings((prev) => {
      const next = { ...prev, ...patch };
      kvSet(SETTINGS_STORAGE_KEY, JSON.stringify(next));
      if (patch.theme) {
        setPanelStatusMsg(`THEME CHANGED: ${patch.theme.toUpperCase()}`);
      } else if (patch.whiteboardMode !== undefined) {
        setPanelStatusMsg(
          patch.whiteboardMode ? 'WHITEBOARD: ON' : 'WHITEBOARD: OFF'
        );
      } else if (patch.writingDirection) {
        setPanelStatusMsg(`WRITING: ${patch.writingDirection.toUpperCase()}`);
    } else if (patch.lang) {
      setPanelStatusMsg(`LANGUAGE: ${patch.lang.toUpperCase()}`);
    } else if (patch.mdEditMode) {
      setPanelStatusMsg(`MD MODE: ${patch.mdEditMode.toUpperCase()}`);
    }
    return next;
    });
  }, []);

  const startResize = useCallback(
    (pane: 'left' | 'center' | 'panel', e: React.PointerEvent) => {
      e.preventDefault();
      const startX = e.clientX;
      const startWidth = paneWidths[pane];
      document.body.style.cursor = 'col-resize';
      document.body.style.userSelect = 'none';

      const onMove = (ev: PointerEvent) => {
        const delta = ev.clientX - startX;
        const containerWidth =
          workspaceRowRef.current?.clientWidth ?? window.innerWidth;
        const activePanelWidth = settings.showControlPanel
          ? paneWidths.panel
          : 40;
        const resizersWidth = settings.showControlPanel ? 3 : 2;
        let nextVal = startWidth;
        if (pane === 'left') {
          const proposed = startWidth + delta;
          const maxByEditor = Math.min(
            MAX_LEFT_WIDTH,
            Math.max(
              150,
              containerWidth -
                paneWidths.center -
                activePanelWidth -
                resizersWidth -
                MIN_EDITOR_WIDTH
            )
          );
          const hardMax =
            proposed > startWidth
              ? Math.max(startWidth, maxByEditor)
              : MAX_LEFT_WIDTH;
          nextVal = Math.min(hardMax, Math.max(150, proposed));
        } else if (pane === 'center') {
          const proposed = startWidth + delta;
          const maxByEditor = Math.min(
            MAX_CENTER_WIDTH,
            Math.max(
              210,
              containerWidth -
                paneWidths.left -
                activePanelWidth -
                resizersWidth -
                MIN_EDITOR_WIDTH
            )
          );
          const hardMax =
            proposed > startWidth
              ? Math.max(startWidth, maxByEditor)
              : MAX_CENTER_WIDTH;
          nextVal = Math.min(hardMax, Math.max(210, proposed));
        } else {
          const proposed = startWidth - delta;
          const maxByEditor = Math.min(
            480,
            Math.max(
              230,
              containerWidth -
                paneWidths.left -
                paneWidths.center -
                resizersWidth -
                MIN_EDITOR_WIDTH
            )
          );
          const hardMax =
            proposed > startWidth ? Math.max(startWidth, maxByEditor) : 480;
          nextVal = Math.min(hardMax, Math.max(230, proposed));
        }
        setPaneWidths((prev) => {
          const updated = { ...prev, [pane]: nextVal };
          kvSet(PANE_WIDTHS_STORAGE_KEY, JSON.stringify(updated));
          return updated;
        });
      };

      const onUp = () => {
        document.body.style.cursor = '';
        document.body.style.userSelect = '';
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
      };

      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
    },
    [paneWidths, settings.showControlPanel]
  );

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', settings.theme);
    const themeColorMap: Record<AppTheme, string> = {
      black: '#090B0E',
      gray: '#CFCFCF',
      mono: '#FFFFFF',
      paper: '#EDE5D6',
    };
    const themeColor = themeColorMap[settings.theme] || '#090B0E';
    document.body.style.backgroundColor = themeColor;
    const metaThemeColor = document.querySelector('meta[name="theme-color"]');
    if (metaThemeColor) {
      metaThemeColor.setAttribute('content', themeColor);
    }
  }, [settings.theme]);

  useEffect(() => {
    if (!themeDropdownOpen) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (
        themeMenuRef.current &&
        !themeMenuRef.current.contains(e.target as Node)
      ) {
        setThemeDropdownOpen(false);
      }
    };
    window.addEventListener('mousedown', handleClickOutside);
    return () => window.removeEventListener('mousedown', handleClickOutside);
  }, [themeDropdownOpen]);

  const loadCategoryMediaDeferred = useCallback(
    (activeBackend: WorkspaceBackend, categoryName: string, epoch: number) => {
      window.setTimeout(() => {
        if (
          workspaceEpochRef.current !== epoch ||
          selectedCategoryRef.current !== categoryName
        ) {
          return;
        }
        void activeBackend
          .listCategoryMedia(categoryName)
          .then((loadedMedia) => {
            if (
              workspaceEpochRef.current !== epoch ||
              selectedCategoryRef.current !== categoryName
            ) {
              return;
            }
            setCategoryMedia(loadedMedia);
          })
          .catch(() => {
            // Ignore deferred media load errors
          });
      }, 0);
    },
    []
  );

  const scheduleBackgroundCategoryLoad = useCallback(
    (
      activeBackend: WorkspaceBackend,
      sortedCats: CategoryEntry[],
      initialLoadedCat: string | null,
      epoch: number
    ) => {
      const remainingCats = sortedCats.filter(
        (c) => c.name !== initialLoadedCat
      );
      if (remainingCats.length === 0) return;

      const emptyMap: Record<string, WorkspaceItem[]> = {};
      const nonEmptyCats: CategoryEntry[] = [];
      for (const cat of remainingCats) {
        if (cat.itemCount === 0) {
          emptyMap[cat.name] = [];
        } else {
          nonEmptyCats.push(cat);
        }
      }
      if (Object.keys(emptyMap).length > 0) {
        setItemsByCategory((prev) => ({ ...emptyMap, ...prev }));
      }
      if (nonEmptyCats.length === 0) return;

      const yieldSlice = () =>
        new Promise<void>((resolve) => {
          if (searchQueryRef.current.trim()) {
            window.setTimeout(resolve, 0);
            return;
          }
          const win = window as Window & {
            requestIdleCallback?: (
              cb: () => void,
              opts?: { timeout: number }
            ) => number;
          };
          if (typeof win.requestIdleCallback === 'function') {
            win.requestIdleCallback(() => resolve(), { timeout: 120 });
          } else {
            window.setTimeout(resolve, 16);
          }
        });

      void (async () => {
        for (const cat of nonEmptyCats) {
          await yieldSlice();
          if (workspaceEpochRef.current !== epoch) return;
          if (itemsByCategoryRef.current[cat.name] !== undefined) continue;
          try {
            const catItems = await activeBackend.listItems(cat.name);
            if (workspaceEpochRef.current !== epoch) return;
            setItemsByCategory((prev) =>
              prev[cat.name] !== undefined ? prev : { ...prev, [cat.name]: catItems }
            );
          } catch {
            // Ignore single-category background read error
          }
        }
      })();
    },
    []
  );

  const pickNextItemIdForCategory = useCallback(
    (
      loadedItems: WorkspaceItem[],
      categoryName: string,
      prevItemId: string | null
    ): string | null => {
      const q = searchQueryRef.current.trim();
      const activeStatus = statusFilterRef.current;
      if (q.length > 0 || activeStatus !== 'すべて') {
        const filtered = loadedItems.filter((it) => {
          if (activeStatus !== 'すべて' && it.status !== activeStatus) {
            return false;
          }
          if (!q) return true;
          return itemMatchesSearch(it, q);
        });
        const sortedMatches = sortItemsListRef.current(
          filtered,
          sortOptionRef.current,
          categoryName
        );
        if (prevItemId && sortedMatches.some((it) => it.id === prevItemId)) {
          return prevItemId;
        }
        return sortedMatches[0]?.id ?? null;
      }
      if (prevItemId && loadedItems.some((it) => it.id === prevItemId)) {
        return prevItemId;
      }
      return loadedItems[0]?.id ?? null;
    },
    []
  );

  const ensureShortcutSourceCategoriesLoaded = useCallback(
    (
      activeBackend: WorkspaceBackend,
      categoryName: string,
      epoch: number,
      shortcutsList: ItemShortcut[]
    ) => {
      const sourceCats = Array.from(
        new Set(
          shortcutsList
            .filter((s) => s.categoryName === categoryName)
            .map((s) => s.sourceCategoryName)
        )
      ).filter(
        (srcCat) =>
          srcCat !== categoryName &&
          itemsByCategoryRef.current[srcCat] === undefined
      );
      if (sourceCats.length === 0) return;

      void Promise.all(
        sourceCats.map(async (srcCat) => {
          try {
            const loaded = await activeBackend.listItems(srcCat);
            if (workspaceEpochRef.current !== epoch) return;
            setItemsByCategory((prev) =>
              prev[srcCat] !== undefined ? prev : { ...prev, [srcCat]: loaded }
            );
          } catch {
            if (workspaceEpochRef.current !== epoch) return;
            setItemsByCategory((prev) =>
              prev[srcCat] !== undefined ? prev : { ...prev, [srcCat]: [] }
            );
          }
        })
      );
    },
    []
  );

  const loadCategoryContents = useCallback(
    async (activeBackend: WorkspaceBackend, categoryName: string) => {
      const epoch = workspaceEpochRef.current;
      const cached = itemsByCategoryRef.current[categoryName];
      const currentShortcuts = shortcutsMapRef.current[activeBackend.rootName] ?? [];
      setCategoryMedia([]);

      if (cached) {
        const nextCachedId = pickNextItemIdForCategory(
          cached,
          categoryName,
          selectedItemIdRef.current
        );
        setItems(cached);
        setSelectedItemId(nextCachedId);
        setIsCategoryLoading(false);
      } else {
        setIsCategoryLoading(true);
        setItems([]);
        setSelectedItemId(null);
      }

      try {
        const loadedItems = await activeBackend.listItems(categoryName);
        if (
          workspaceEpochRef.current !== epoch ||
          selectedCategoryRef.current !== categoryName
        ) {
          return;
        }

        setItems(loadedItems);
        setItemsByCategory((prev) => ({ ...prev, [categoryName]: loadedItems }));
        setCheckedItemIds((prev) =>
          prev.filter(
            (key) =>
              loadedItems.some((it) => it.id === key) ||
              currentShortcuts.some(
                (s) => s.categoryName === categoryName && `shortcut::${s.id}` === key
              )
          )
        );
        setSelectedItemId((prev) =>
          pickNextItemIdForCategory(loadedItems, categoryName, prev)
        );
        setIsCategoryLoading(false);

        ensureShortcutSourceCategoriesLoaded(
          activeBackend,
          categoryName,
          epoch,
          currentShortcuts
        );
        loadCategoryMediaDeferred(activeBackend, categoryName, epoch);
      } finally {
        if (
          workspaceEpochRef.current === epoch &&
          selectedCategoryRef.current === categoryName
        ) {
          setIsCategoryLoading(false);
        }
      }
    },
    [
      ensureShortcutSourceCategoriesLoaded,
      loadCategoryMediaDeferred,
      pickNextItemIdForCategory,
    ]
  );

  const refreshWorkspace = useCallback(
    async (activeBackend: WorkspaceBackend, preferredCategory?: string | null) => {
      const epoch = ++workspaceEpochRef.current;
      setIsWorkspaceLoading(true);
      setIsCategoryLoading(false);

      try {
        const cats = await activeBackend.listCategories();
        if (workspaceEpochRef.current !== epoch) return;

        const catKey = `${activeBackend.rootName}::categories`;
        let savedOrder = categoryOrderMapRef.current[catKey] ?? [];
        if (activeBackend.readCategoryOrder) {
          const folderOrder = await activeBackend.readCategoryOrder();
          if (workspaceEpochRef.current !== epoch) return;
          if (folderOrder !== null) {
            savedOrder = folderOrder;
            const nextMap = { ...categoryOrderMapRef.current, [catKey]: folderOrder };
            categoryOrderMapRef.current = nextMap;
            setCategoryOrderMap(nextMap);
            kvSet(CATEGORY_ORDER_STORAGE_KEY, JSON.stringify(nextMap));
          } else if (savedOrder.length > 0 && activeBackend.writeCategoryOrder) {
            void activeBackend.writeCategoryOrder(savedOrder);
          }
        }

        const shortcutRootKey = activeBackend.rootName;
        let currentShortcuts = shortcutsMapRef.current[shortcutRootKey] ?? [];
        if (activeBackend.readShortcuts) {
          const folderShortcuts = await activeBackend.readShortcuts();
          if (workspaceEpochRef.current !== epoch) return;
          if (folderShortcuts !== null) {
            currentShortcuts = folderShortcuts;
            const nextScMap = {
              ...shortcutsMapRef.current,
              [shortcutRootKey]: folderShortcuts,
            };
            shortcutsMapRef.current = nextScMap;
            setShortcutsMap(nextScMap);
            kvSet(ITEM_SHORTCUTS_STORAGE_KEY, JSON.stringify(nextScMap));
          } else if (currentShortcuts.length > 0 && activeBackend.writeShortcuts) {
            void activeBackend.writeShortcuts(currentShortcuts);
          }
        }

        const sortedCats = sortCategoriesHierarchically(cats, savedOrder);
        const catCountMap = new Map<string, number>(
          cats.map((c) => [c.name, c.itemCount])
        );

        const savedSelection = loadLastSelectionForRoot(activeBackend.rootName);
        let nextCat: string | null = null;
        if (preferredCategory && catCountMap.has(preferredCategory)) {
          nextCat = preferredCategory;
        } else if (
          savedSelection?.categoryName &&
          catCountMap.has(savedSelection.categoryName) &&
          ((catCountMap.get(savedSelection.categoryName) ?? 0) > 0 ||
            currentShortcuts.some(
              (s) => s.categoryName === savedSelection.categoryName
            ))
        ) {
          nextCat = savedSelection.categoryName;
        } else {
          const firstNonEmpty = sortedCats.find(
            (c) =>
              c.itemCount > 0 ||
              currentShortcuts.some((s) => s.categoryName === c.name)
          );
          nextCat = firstNonEmpty?.name ?? sortedCats[0]?.name ?? null;
        }

        if (nextCat) {
          const loadedItems = await activeBackend.listItems(nextCat);
          if (workspaceEpochRef.current !== epoch) return;

          selectedCategoryRef.current = nextCat;
          setCategories(cats);
          setCheckedCategories((prev) =>
            prev.filter((name) => cats.some((c) => c.name === name))
          );
          setSelectedCategory(nextCat);
          setCategoryMedia([]);
          setItems(loadedItems);
          setItemsByCategory({ [nextCat]: loadedItems });
          setCheckedItemIds((prev) =>
            prev.filter(
              (key) =>
                loadedItems.some((it) => it.id === key) ||
                currentShortcuts.some(
                  (s) => s.categoryName === nextCat && `shortcut::${s.id}` === key
                )
            )
          );

          const activeSc = selectedShortcutIdRef.current
            ? currentShortcuts.find(
                (s) =>
                  s.id === selectedShortcutIdRef.current &&
                  s.categoryName === nextCat
              ) ?? null
            : null;
          if (!activeSc) {
            if (selectedShortcutIdRef.current !== null) {
              setSelectedShortcutId(null);
            }
            setSelectedItemId((prev) => {
              if (prev && loadedItems.some((it) => it.id === prev)) return prev;
              const preferredId =
                savedSelection?.categoryName === nextCat
                  ? savedSelection.itemId
                  : null;
              return pickInitialItemId(
                loadedItems,
                activeBackend.rootName,
                nextCat,
                preferredId
              );
            });
            loadCategoryMediaDeferred(activeBackend, nextCat, epoch);
          } else {
            loadCategoryMediaDeferred(
              activeBackend,
              activeSc.sourceCategoryName,
              epoch
            );
          }
          setIsWorkspaceLoading(false);

          ensureShortcutSourceCategoriesLoaded(
            activeBackend,
            nextCat,
            epoch,
            currentShortcuts
          );
          scheduleBackgroundCategoryLoad(activeBackend, sortedCats, nextCat, epoch);
        } else {
          selectedCategoryRef.current = null;
          setCategories(cats);
          setCheckedCategories((prev) =>
            prev.filter((name) => cats.some((c) => c.name === name))
          );
          setSelectedCategory(null);
          setCategoryMedia([]);
          setItems([]);
          setItemsByCategory({});
          setSelectedItemId(null);
          setSelectedShortcutId(null);
          setIsWorkspaceLoading(false);
        }
      } finally {
        if (workspaceEpochRef.current === epoch) {
          setIsWorkspaceLoading(false);
        }
      }
    },
    [
      ensureShortcutSourceCategoriesLoaded,
      loadCategoryMediaDeferred,
      scheduleBackgroundCategoryLoad,
    ]
  );

  const resolveUniqueHtmlFileName = useCallback(
    (
      nextTitle: string,
      previousFileName: string,
      itemId: string,
      categoryItems: WorkspaceItem[]
    ): string => {
      const desired = sanitizeHtmlFileName(nextTitle);
      if (desired === previousFileName) {
        return desired;
      }
      const hasCollision = (candidate: string) =>
        categoryItems.some(
          (other) =>
            other.fileName === candidate &&
            other.fileName !== previousFileName &&
            other.id !== itemId
        );
      if (!hasCollision(desired)) {
        return desired;
      }
      const base = stripExtension(desired);
      let idx = 2;
      while (hasCollision(`${base}_${idx}.html`)) {
        idx += 1;
      }
      return `${base}_${idx}.html`;
    },
    []
  );

  const migrateItemMetadataKeys = useCallback(
    (categoryName: string, oldFileName: string, newFileName: string) => {
      if (!oldFileName || oldFileName === newFileName) return;
      const rootPrefix = backend?.rootName ?? 'default';
      const oldOrderKey = `${rootPrefix}::${categoryName}`;
      const oldMarkKey = `${rootPrefix}::${categoryName}/${oldFileName}`;
      const newMarkKey = `${rootPrefix}::${categoryName}/${newFileName}`;
      const oldId = `${categoryName}/${oldFileName}`;
      const newId = `${categoryName}/${newFileName}`;

      setManualOrderMap((prev) => {
        const list = prev[oldOrderKey];
        if (!list || !list.includes(oldFileName)) return prev;
        const nextList = list.map((fn) =>
          fn === oldFileName ? newFileName : fn
        );
        const next = { ...prev, [oldOrderKey]: nextList };
        kvSet(MANUAL_ORDER_STORAGE_KEY, JSON.stringify(next));
        return next;
      });

      setItemMarksMap((prev) => {
        if (!prev[oldMarkKey]) return prev;
        const next = { ...prev, [newMarkKey]: prev[oldMarkKey] };
        delete next[oldMarkKey];
        kvSet(ITEM_MARKS_STORAGE_KEY, JSON.stringify(next));
        return next;
      });

      setVisualMarksMap((prev) => {
        if (!prev[oldMarkKey]) return prev;
        const next = { ...prev, [newMarkKey]: prev[oldMarkKey] };
        delete next[oldMarkKey];
        kvSet(VISUAL_MARKS_STORAGE_KEY, JSON.stringify(next));
        return next;
      });

      setCheckedItemIds((prev) =>
        prev.includes(oldId)
          ? prev.map((id) => (id === oldId ? newId : id))
          : prev
      );
      setSelectedItemId((prev) => (prev === oldId ? newId : prev));

      const currentSc = shortcutsMapRef.current[rootPrefix] ?? [];
      if (
        currentSc.some(
          (s) =>
            s.sourceCategoryName === categoryName &&
            s.sourceFileName === oldFileName
        )
      ) {
        const nextSc = currentSc.map((s) =>
          s.sourceCategoryName === categoryName &&
          s.sourceFileName === oldFileName
            ? { ...s, sourceFileName: newFileName }
            : s
        );
        void persistShortcuts(nextSc);
      }
    },
    [backend?.rootName, persistShortcuts]
  );

  const flushPendingSave = useCallback(
    async (
      reason: 'timer' | 'explicit' = 'explicit'
    ): Promise<{ saved: WorkspaceItem } | { error: true } | null> => {
      if (saveTimerRef.current !== null) {
        window.clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
      }
      const pending = dirtyItemRef.current;
      if (!pending || !backend) return null;

      dirtyItemRef.current = null;
      let trimmedTitle = pending.item.title.trim();
      let autoDerivedTitle: string | null = null;
      if (
        !manualTitleItemIdsRef.current.has(pending.item.id) &&
        isPlaceholderTitle(pending.item.title) &&
        pending.item.body.trim().length > 0 &&
        !(
          reason === 'timer' &&
          pending.item.extension === 'md' &&
          isSingleH1LineWithoutNewline(pending.item.body)
        )
      ) {
        autoDerivedTitle = extractAutoTitleFromBody(
          pending.item.body,
          pending.item.extension
        );
        if (autoDerivedTitle) {
          trimmedTitle = autoDerivedTitle;
        }
      }

      const catItems =
        itemsByCategoryRef.current[pending.item.categoryName] ?? [];
      const fallbackSaveTitle =
        pending.item.extension === 'html'
          ? stripExtension(pending.previousFileName) || '無題'
          : '無題';
      const effectiveSaveTitle = trimmedTitle || fallbackSaveTitle;
      const shouldRenameHtmlFile =
        pending.item.extension === 'html' &&
        (Boolean(pending.titleChanged) || Boolean(autoDerivedTitle)) &&
        Boolean(trimmedTitle) &&
        !hasHtmlTitleTag(pending.item.body);

      const targetFileName = shouldRenameHtmlFile
        ? resolveUniqueHtmlFileName(
            trimmedTitle,
            pending.previousFileName,
            pending.item.id,
            catItems
          )
        : pending.previousFileName;

      const itemForDisk: WorkspaceItem = {
        ...pending.item,
        title: effectiveSaveTitle,
        fileName: targetFileName,
      };

      try {
        const saved = await backend.saveItem(
          pending.item.categoryName,
          itemForDisk,
          pending.previousFileName
        );

        if (saved.id !== pending.item.id) {
          if (manualTitleItemIdsRef.current.has(pending.item.id)) {
            manualTitleItemIdsRef.current.delete(pending.item.id);
            manualTitleItemIdsRef.current.add(saved.id);
          }
          setLastRenamedIdPair({ from: pending.item.id, to: saved.id });
        }

        if (saved.fileName !== pending.previousFileName) {
          migrateItemMetadataKeys(
            pending.item.categoryName,
            pending.previousFileName,
            saved.fileName
          );
        }

        const activeDirty = dirtyItemRef.current as {
          item: WorkspaceItem;
          previousFileName: string;
          titleChanged?: boolean;
        } | null;
        if (
          activeDirty &&
          (activeDirty.item.id === pending.item.id ||
            activeDirty.item.id === saved.id)
        ) {
          const nextActiveTitle =
            autoDerivedTitle &&
            !activeDirty.titleChanged &&
            isPlaceholderTitle(activeDirty.item.title)
              ? autoDerivedTitle
              : activeDirty.item.title;
          dirtyItemRef.current = {
            ...activeDirty,
            item: {
              ...activeDirty.item,
              id: saved.id,
              fileName: saved.fileName,
              title: nextActiveTitle,
            },
            previousFileName: saved.fileName,
          };
          setItems((prev) =>
            prev.map((it) =>
              it.id === pending.item.id || it.id === saved.id
                ? {
                    ...it,
                    id: saved.id,
                    fileName: saved.fileName,
                    title: nextActiveTitle,
                    rawContent: saved.rawContent,
                  }
                : it
            )
          );
          setItemsByCategory((prev) => {
            const catList = prev[pending.item.categoryName];
            if (!catList) return prev;
            return {
              ...prev,
              [pending.item.categoryName]: catList.map((it) =>
                it.id === pending.item.id || it.id === saved.id
                  ? {
                      ...it,
                      id: saved.id,
                      fileName: saved.fileName,
                      title: nextActiveTitle,
                      rawContent: saved.rawContent,
                    }
                  : it
              ),
            };
          });
          setSelectedItemId((prev) =>
            prev === pending.item.id ? saved.id : prev
          );
          return { saved };
        }

        const nextUiItem: WorkspaceItem =
          trimmedTitle === ''
            ? { ...saved, title: pending.item.title }
            : autoDerivedTitle
            ? { ...saved, title: autoDerivedTitle }
            : saved;

        setItems((prev) =>
          prev.map((it) =>
            it.id === pending.item.id || it.id === saved.id ? nextUiItem : it
          )
        );
        setItemsByCategory((prev) => {
          const catList = prev[pending.item.categoryName];
          if (!catList) return prev;
          return {
            ...prev,
            [pending.item.categoryName]: catList.map((it) =>
              it.id === pending.item.id || it.id === saved.id ? nextUiItem : it
            ),
          };
        });
        setSelectedItemId((prev) =>
          prev === pending.item.id ? saved.id : prev
        );
        return { saved: nextUiItem };
      } catch {
        setPanelStatusMsg('SAVE ERROR');
        return { error: true };
      }
    },
    [backend, migrateItemMetadataKeys, resolveUniqueHtmlFileName]
  );

  useEffect(() => {
    if (initialWorkspace) return;
    let mounted = true;
    (async () => {
      const lastHandle = await loadLastDirectoryHandle();
      if (lastHandle) {
        const permitted = await verifyFsaPermission(lastHandle, false);
        if (permitted && mounted) {
          const fsa = createFsaBackend(lastHandle);
          setBackend(fsa);
          await refreshWorkspace(fsa);
          return;
        }
        if (mounted) {
          setPendingReconnectHandle(lastHandle);
        }
      }
      const virtual = await createVirtualBackend();
      if (!mounted) return;
      setBackend(virtual);
      await refreshWorkspace(virtual);
    })();
    return () => {
      mounted = false;
    };
  }, [initialWorkspace, refreshWorkspace]);

  useEffect(() => {
    if (!backend || !selectedCategory || !selectedItemId || selectedShortcutId) {
      return;
    }
    saveLastSelectionForRoot(backend.rootName, selectedCategory, selectedItemId);
  }, [backend, selectedCategory, selectedItemId, selectedShortcutId]);

  const handleOpenLocalFolder = async () => {
    await flushPendingSave();
    setFsaNotice(null);

    if (typeof window.showDirectoryPicker !== 'function') {
      setFsaNotice({
        type: 'unsupported',
        message:
          settings.lang === 'en'
            ? 'File System Access API is not supported in this browser (Chrome / Edge recommended). Running in local browser storage.'
            : 'お使いのブラウザは File System Access API に非対応です（Chrome / Edge 推奨）。現在はブラウザ内ローカル保存領域で動作しています。',
      });
      return;
    }

    try {
      const handle = await window.showDirectoryPicker({
        id: 'solid-stock-board-workspace',
        mode: 'readwrite',
      });
      const ok = await verifyFsaPermission(handle, true);
      if (!ok) {
        setFsaNotice({
          type: 'error',
          message:
            settings.lang === 'en'
              ? 'Read/write permission was denied.'
              : 'フォルダへの読み書き権限が許可されませんでした。',
        });
        return;
      }
      await saveLastDirectoryHandle(handle);
      setPendingReconnectHandle(null);
      const fsa = createFsaBackend(handle);
      setBackend(fsa);
      setPanelStatusMsg(`MOUNTED: ${handle.name}`);
      await refreshWorkspace(fsa);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return;
      }
      if (err instanceof DOMException && err.name === 'SecurityError') {
        setFsaNotice({
          type: 'iframe',
          message:
            settings.lang === 'en'
              ? 'Folder picker is restricted inside preview iframe. Use "Open in New Tab" for direct PC folder access.'
              : 'プレビュー用の埋め込みフレーム内ではPCのフォルダ選択ダイアログがブラウザにより制限されています。PCのローカルフォルダを直接開く場合は「別タブで開く」をご利用ください。',
        });
        return;
      }
      setFsaNotice({
        type: 'error',
        message:
          err instanceof Error
            ? err.message
            : 'Failed to open folder.',
      });
    }
  };

  const handleReconnectLocalFolder = async () => {
    if (!pendingReconnectHandle) return;
    await flushPendingSave();
    setFsaNotice(null);
    const ok = await verifyFsaPermission(pendingReconnectHandle, true);
    if (!ok) {
      setFsaNotice({
        type: 'error',
        message:
          settings.lang === 'en'
            ? 'Read/write permission was denied.'
            : 'フォルダへの読み書き権限が許可されませんでした。',
      });
      return;
    }
    await saveLastDirectoryHandle(pendingReconnectHandle);
    const fsa = createFsaBackend(pendingReconnectHandle);
    setPendingReconnectHandle(null);
    setBackend(fsa);
    setPanelStatusMsg(`MOUNTED: ${fsa.rootName}`);
    await refreshWorkspace(fsa);
  };

  const handleDisconnectLocalFolder = async () => {
    await flushPendingSave();
    await clearLastDirectoryHandle();
    setPendingReconnectHandle(null);
    setFsaNotice(null);

    if (backend?.mode !== 'fsa') {
      return;
    }

    setSearchQuery('');
    setPanelFindActive(false);
    setStatusFilter('すべて');
    setCheckedItemIds([]);
    setCheckedCategories([]);
    setSelectedShortcutId(null);
    setBackupDiffReport(null);

    const virtual = await createVirtualBackend();
    setBackend(virtual);
    await refreshWorkspace(virtual);
    setPanelStatusMsg(
      settings.lang === 'en'
        ? 'UNLINKED: BROWSER STORAGE'
        : '作業フォルダ解除: 通常保存へ復帰'
    );
  };

  const handleClearAllWorkspace = async () => {
    workspaceEpochRef.current += 1;
    if (saveTimerRef.current !== null) {
      window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    dirtyItemRef.current = null;
    setFsaNotice(null);
    setPendingReconnectHandle(null);

    await clearAllWorkspaceData();
    kvRemove(MANUAL_ORDER_STORAGE_KEY);
    kvRemove(CATEGORY_ORDER_STORAGE_KEY);
    kvRemove(ITEM_MARKS_STORAGE_KEY);
    kvRemove(VISUAL_MARKS_STORAGE_KEY);
    kvRemove(ITEM_SHORTCUTS_STORAGE_KEY);
    kvRemove(STORAGE_KEYS.LAST_SELECTION);

    setCheckedItemIds([]);
    setCheckedCategories([]);
    setManualOrderMap({});
    setCategoryOrderMap({});
    setItemMarksMap({});
    setVisualMarksMap({});
    shortcutsMapRef.current = {};
    setShortcutsMap({});
    setSelectedShortcutId(null);
    setSearchQuery('');
    setPanelFindActive(false);
    setStatusFilter('すべて');
    setCanUndo(false);
    setCanRedo(false);
    setBackupDiffReport(null);

    const freshVirtual = await createVirtualBackend();
    setBackend(freshVirtual);
    setCategories([]);
    setItems([]);
    setItemsByCategory({});
    setSelectedCategory(null);
    setSelectedItemId(null);
    setCategoryMedia([]);
    setIsWorkspaceLoading(false);
    setIsCategoryLoading(false);
    setPanelStatusMsg('WORKSPACE CLEARED');
  };

  const handleSelectCategory = async (name: string) => {
    if (!backend || name === selectedCategory) return;
    await flushPendingSave();
    setLastRenamedIdPair(null);
    setSelectedShortcutId(null);
    selectedCategoryRef.current = name;
    setSelectedCategory(name);
    await loadCategoryContents(backend, name);
  };

  const handleSelectItemFromTree = async (
    categoryName: string,
    item: WorkspaceItem
  ) => {
    if (!backend) return;
    if (categoryName === selectedCategory) {
      if (item.id !== selectedItemId || selectedShortcutId !== null) {
        await flushPendingSave();
        setLastRenamedIdPair(null);
        const wasShortcut = selectedShortcutId !== null;
        setSelectedShortcutId(null);
        setSelectedItemId(item.id);
        if (wasShortcut) {
          loadCategoryMediaDeferred(
            backend,
            item.categoryName,
            workspaceEpochRef.current
          );
        }
      }
      return;
    }
    await flushPendingSave();
    setLastRenamedIdPair(null);
    setSelectedShortcutId(null);
    const epoch = workspaceEpochRef.current;
    selectedCategoryRef.current = categoryName;
    setSelectedCategory(categoryName);
    const cached = itemsByCategoryRef.current[categoryName];
    setItems(cached ?? [item]);
    setSelectedItemId(item.id);
    setIsCategoryLoading(false);
    setCategoryMedia([]);

    const loadedItems = await backend.listItems(categoryName);
    if (
      workspaceEpochRef.current !== epoch ||
      selectedCategoryRef.current !== categoryName
    ) {
      return;
    }
    const currentShortcuts = shortcutsMapRef.current[backend.rootName] ?? [];
    setItems(loadedItems);
    setItemsByCategory((prev) => ({ ...prev, [categoryName]: loadedItems }));
    setCheckedItemIds((prev) =>
      prev.filter(
        (key) =>
          loadedItems.some((it) => it.id === key) ||
          currentShortcuts.some(
            (s) => s.categoryName === categoryName && `shortcut::${s.id}` === key
          )
      )
    );
    setSelectedItemId(
      loadedItems.some((it) => it.id === item.id)
        ? item.id
        : loadedItems[0]?.id ?? null
    );
    ensureShortcutSourceCategoriesLoaded(
      backend,
      categoryName,
      epoch,
      currentShortcuts
    );
    loadCategoryMediaDeferred(backend, categoryName, epoch);
  };

  const handleSelectShortcutFromTree = async (
    shortcut: ItemShortcut,
    targetItem: WorkspaceItem
  ) => {
    if (!backend) return;
    await flushPendingSave();
    setLastRenamedIdPair(null);
    const epoch = workspaceEpochRef.current;

    if (shortcut.categoryName !== selectedCategory) {
      selectedCategoryRef.current = shortcut.categoryName;
      setSelectedCategory(shortcut.categoryName);
      const cached = itemsByCategoryRef.current[shortcut.categoryName];
      setItems(cached ?? []);
      setIsCategoryLoading(false);
      setCategoryMedia([]);

      setSelectedShortcutId(shortcut.id);
      setSelectedItemId(targetItem.id);

      const loadedItems = await backend.listItems(shortcut.categoryName);
      if (
        workspaceEpochRef.current !== epoch ||
        selectedCategoryRef.current !== shortcut.categoryName
      ) {
        return;
      }
      setItems(loadedItems);
      setItemsByCategory((prev) => ({
        ...prev,
        [shortcut.categoryName]: loadedItems,
      }));
    } else {
      setSelectedShortcutId(shortcut.id);
      setSelectedItemId(targetItem.id);
    }

    try {
      const targetMedia = await backend.listCategoryMedia(
        targetItem.categoryName
      );
      if (
        workspaceEpochRef.current === epoch &&
        selectedShortcutIdRef.current === shortcut.id
      ) {
        setCategoryMedia(targetMedia);
      }
    } catch {
      // Ignore media load failure
    }
  };

  const getCategoryOrderKey = useCallback(
    () => `${backend?.rootName ?? 'default'}::categories`,
    [backend?.rootName]
  );

  const updateCategoryOrderList = useCallback(
    async (orderedNames: string[]) => {
      const activeBackend = backendRef.current;
      const key = `${activeBackend?.rootName ?? 'default'}::categories`;
      const next = { ...categoryOrderMapRef.current, [key]: orderedNames };
      categoryOrderMapRef.current = next;
      setCategoryOrderMap(next);
      kvSet(CATEGORY_ORDER_STORAGE_KEY, JSON.stringify(next));
      if (activeBackend?.writeCategoryOrder) {
        await activeBackend.writeCategoryOrder(orderedNames);
      }
    },
    []
  );

  const handleToggleCheckCategory = useCallback(
    (name: string, shiftKey: boolean) => {
      setCheckedCategories((prev) => {
        if (shiftKey && lastCheckedCategoryRef.current) {
          const visibleNames = orderedCategories.map((c) => c.name);
          const startIdx = visibleNames.indexOf(lastCheckedCategoryRef.current);
          const endIdx = visibleNames.indexOf(name);
          if (startIdx !== -1 && endIdx !== -1) {
            const [lo, hi] =
              startIdx < endIdx ? [startIdx, endIdx] : [endIdx, startIdx];
            const rangeNames = visibleNames.slice(lo, hi + 1);
            const merged = new Set(prev);
            for (const rn of rangeNames) merged.add(rn);
            lastCheckedCategoryRef.current = name;
            return Array.from(merged);
          }
        }

        lastCheckedCategoryRef.current = name;
        if (prev.includes(name)) {
          return prev.filter((n) => n !== name);
        }
        return [...prev, name];
      });
    },
    [orderedCategories]
  );

  const handleToggleCheckAllCategories = useCallback(() => {
    const visibleNames = orderedCategories.map((c) => c.name);
    if (visibleNames.length === 0) return;
    setCheckedCategories((prev) => {
      const prevSet = new Set(prev);
      const allSelected = visibleNames.every((n) => prevSet.has(n));
      if (allSelected) return [];
      return visibleNames;
    });
  }, [orderedCategories]);

  const handleMoveCategories = useCallback(
    (direction: MoveDirection) => {
      if (orderedCategories.length <= 1) return;
      const names = orderedCategories.map((c) => c.name);
      const checkedVisible = checkedCategories.filter((n) => names.includes(n));
      const targetNames =
        checkedVisible.length > 0
          ? checkedVisible
          : selectedCategory && names.includes(selectedCategory)
          ? [selectedCategory]
          : [];
      if (targetNames.length === 0) return;

      const targetSet = new Set(targetNames);
      const byParent = new Map<string | null, string[]>();
      for (const n of names) {
        const p = getCategoryParent(n);
        const list = byParent.get(p) ?? [];
        list.push(n);
        byParent.set(p, list);
      }

      let changed = false;
      for (const [p, siblings] of byParent.entries()) {
        if (siblings.length <= 1 || !siblings.some((n) => targetSet.has(n))) {
          continue;
        }
        let nextSiblings = [...siblings];
        if (direction === 'up') {
          for (let i = 1; i < nextSiblings.length; i++) {
            if (targetSet.has(nextSiblings[i]) && !targetSet.has(nextSiblings[i - 1])) {
              const tmp = nextSiblings[i - 1];
              nextSiblings[i - 1] = nextSiblings[i];
              nextSiblings[i] = tmp;
              changed = true;
            }
          }
        } else if (direction === 'down') {
          for (let i = nextSiblings.length - 2; i >= 0; i--) {
            if (targetSet.has(nextSiblings[i]) && !targetSet.has(nextSiblings[i + 1])) {
              const tmp = nextSiblings[i + 1];
              nextSiblings[i + 1] = nextSiblings[i];
              nextSiblings[i] = tmp;
              changed = true;
            }
          }
        } else if (direction === 'top') {
          const picked = nextSiblings.filter((n) => targetSet.has(n));
          const rest = nextSiblings.filter((n) => !targetSet.has(n));
          nextSiblings = [...picked, ...rest];
          changed = true;
        } else {
          const picked = nextSiblings.filter((n) => targetSet.has(n));
          const rest = nextSiblings.filter((n) => !targetSet.has(n));
          nextSiblings = [...rest, ...picked];
          changed = true;
        }
        byParent.set(p, nextSiblings);
      }

      if (!changed) return;
      const flattened: string[] = [];
      const visit = (p: string | null) => {
        for (const node of byParent.get(p) ?? []) {
          flattened.push(node);
          visit(node);
        }
      };
      visit(null);

      updateCategoryOrderList(flattened);
      setPanelStatusMsg(`CAT MOVED: ${direction.toUpperCase()}`);
    },
    [orderedCategories, checkedCategories, selectedCategory, updateCategoryOrderList]
  );

  const flattenCategoryTreeByParent = useCallback(
    (orderedList: string[]): string[] => {
      const byParent = new Map<string | null, string[]>();
      const seen = new Set<string>();
      for (const n of orderedList) {
        if (!n || seen.has(n)) continue;
        seen.add(n);
        const p = getCategoryParent(n);
        const list = byParent.get(p) ?? [];
        list.push(n);
        byParent.set(p, list);
      }
      const flattened: string[] = [];
      const visit = (p: string | null) => {
        for (const node of byParent.get(p) ?? []) {
          flattened.push(node);
          visit(node);
        }
      };
      visit(null);
      for (const n of orderedList) {
        if (!flattened.includes(n)) flattened.push(n);
      }
      return flattened;
    },
    []
  );

  const handleMoveCategoriesToParent = useCallback(
    async (
      names: string[],
      targetParent: string | null,
      insertion?: { targetName: string; position: 'before' | 'after' }
    ) => {
      if (!backend || names.length === 0) return;
      await flushPendingSave();

      const normalizedParent = targetParent
        ? normalizeCategoryPath(targetParent)
        : '';
      const rootsToMove = names.filter(
        (n) =>
          !names.some(
            (other) => other !== n && isDescendantOrSelfCategory(n, other)
          )
      );
      if (rootsToMove.length === 0) return;

      if (
        normalizedParent &&
        rootsToMove.some((root) =>
          isDescendantOrSelfCategory(normalizedParent, root)
        )
      ) {
        throw new Error('自分自身の配下にカテゴリを移動することはできません。');
      }

      const movedPairs: Array<{ oldName: string; newName: string }> = [];
      for (const oldName of rootsToMove) {
        const leaf = getCategoryLeafName(oldName);
        const desiredNewName = normalizedParent
          ? `${normalizedParent}/${leaf}`
          : leaf;
        if (desiredNewName === oldName) {
          movedPairs.push({ oldName, newName: oldName });
          continue;
        }
        const safeNewName = await backend.renameCategory(
          oldName,
          desiredNewName
        );
        movedPairs.push({ oldName, newName: safeNewName });
      }

      const actualMoved = movedPairs.filter((p) => p.oldName !== p.newName);
      const applyMovedPrefix = (pathStr: string): string => {
        for (const { oldName, newName } of actualMoved) {
          if (isDescendantOrSelfCategory(pathStr, oldName)) {
            return replaceCategoryPrefix(pathStr, oldName, newName);
          }
        }
        return pathStr;
      };

      const key = getCategoryOrderKey();
      const baseOrder =
        categoryOrderMap[key] && categoryOrderMap[key].length > 0
          ? categoryOrderMap[key]
          : orderedCategories.map((c) => c.name);

      let nextOrder = baseOrder.map(applyMovedPrefix);
      if (insertion) {
        const movedNewRoots = movedPairs.map((p) => p.newName);
        const movedRootSet = new Set(movedNewRoots);
        const parentKey = normalizedParent || null;
        const siblings = nextOrder.filter(
          (n) => getCategoryParent(n) === parentKey
        );
        const remaining = siblings.filter((n) => !movedRootSet.has(n));
        const targetIdx = remaining.indexOf(insertion.targetName);
        if (targetIdx !== -1) {
          const insertIdx =
            insertion.position === 'before' ? targetIdx : targetIdx + 1;
          const reorderedSiblings = [
            ...remaining.slice(0, insertIdx),
            ...movedNewRoots.filter((n) => siblings.includes(n)),
            ...remaining.slice(insertIdx),
          ];
          const mergedForFlatten: string[] = [];
          let placed = false;
          for (const n of nextOrder) {
            if (getCategoryParent(n) === parentKey) {
              if (!placed) {
                mergedForFlatten.push(...reorderedSiblings);
                placed = true;
              }
            } else {
              mergedForFlatten.push(n);
            }
          }
          if (!placed) {
            mergedForFlatten.push(...reorderedSiblings);
          }
          nextOrder = mergedForFlatten;
        }
      }
      await updateCategoryOrderList(flattenCategoryTreeByParent(nextOrder));

      if (actualMoved.length > 0) {
        const rootPrefix = `${backend.rootName}::`;
        setManualOrderMap((prev) => {
          const next = { ...prev };
          let changed = false;
          for (const [k, orderList] of Object.entries(prev)) {
            if (!k.startsWith(rootPrefix)) continue;
            const catName = k.slice(rootPrefix.length);
            const nextCat = applyMovedPrefix(catName);
            if (nextCat !== catName) {
              delete next[k];
              next[`${rootPrefix}${nextCat}`] = orderList;
              changed = true;
            }
          }
          if (!changed) return prev;
          kvSet(MANUAL_ORDER_STORAGE_KEY, JSON.stringify(next));
          return next;
        });

        setItemMarksMap((prev) => {
          const next: Record<string, MarkId> = {};
          let changed = false;
          for (const [k, v] of Object.entries(prev)) {
            if (!k.startsWith(rootPrefix)) {
              next[k] = v;
              continue;
            }
            const rest = k.slice(rootPrefix.length);
            const slashIdx = rest.lastIndexOf('/');
            if (slashIdx > 0) {
              const catName = rest.slice(0, slashIdx);
              const filePart = rest.slice(slashIdx + 1);
              const nextCat = applyMovedPrefix(catName);
              if (nextCat !== catName) {
                next[`${rootPrefix}${nextCat}/${filePart}`] = v;
                changed = true;
                continue;
              }
            }
            next[k] = v;
          }
          if (!changed) return prev;
          kvSet(ITEM_MARKS_STORAGE_KEY, JSON.stringify(next));
          return next;
        });

        setVisualMarksMap((prev) => {
          const next: Record<string, VisualTextMark[]> = {};
          let changed = false;
          for (const [k, v] of Object.entries(prev)) {
            if (!k.startsWith(rootPrefix)) {
              next[k] = v;
              continue;
            }
            const rest = k.slice(rootPrefix.length);
            const slashIdx = rest.lastIndexOf('/');
            if (slashIdx > 0) {
              const catName = rest.slice(0, slashIdx);
              const filePart = rest.slice(slashIdx + 1);
              const nextCat = applyMovedPrefix(catName);
              if (nextCat !== catName) {
                next[`${rootPrefix}${nextCat}/${filePart}`] = v;
                changed = true;
                continue;
              }
            }
            next[k] = v;
          }
          if (!changed) return prev;
          kvSet(VISUAL_MARKS_STORAGE_KEY, JSON.stringify(next));
          return next;
        });

        setCheckedCategories((prev) => prev.map(applyMovedPrefix));

        const currentSc = shortcutsMapRef.current[backend.rootName] ?? [];
        if (currentSc.length > 0) {
          const nextSc = currentSc.map((s) => ({
            ...s,
            categoryName: applyMovedPrefix(s.categoryName),
            sourceCategoryName: applyMovedPrefix(s.sourceCategoryName),
          }));
          await persistShortcuts(nextSc);
        }

        if (selectedItemId) {
          const slashIdx = selectedItemId.lastIndexOf('/');
          if (slashIdx > 0) {
            const catPart = selectedItemId.slice(0, slashIdx);
            const filePart = selectedItemId.slice(slashIdx + 1);
            const nextCat = applyMovedPrefix(catPart);
            if (nextCat !== catPart) {
              setSelectedItemId(`${nextCat}/${filePart}`);
            }
          }
        }
      }

      const nextSelectedCat = selectedCategory
        ? applyMovedPrefix(selectedCategory)
        : selectedCategory;
      await refreshWorkspace(backend, nextSelectedCat);
      setPanelStatusMsg(
        `MOVED CAT: ${movedPairs.map((p) => p.newName).join(', ')}`
      );
    },
    [
      backend,
      categoryOrderMap,
      flattenCategoryTreeByParent,
      flushPendingSave,
      getCategoryOrderKey,
      orderedCategories,
      persistShortcuts,
      refreshWorkspace,
      selectedCategory,
      selectedItemId,
      updateCategoryOrderList,
    ]
  );

  const handleReorderCategory = useCallback(
    async (
      draggedName: string,
      targetName: string,
      position: 'before' | 'after' | 'into'
    ) => {
      if (draggedName === targetName) return;
      const names = orderedCategories.map((c) => c.name);
      if (!names.includes(draggedName) || !names.includes(targetName)) return;

      const checkedRoots = checkedCategories.filter(
        (n) =>
          names.includes(n) &&
          !checkedCategories.some(
            (other) => other !== n && isDescendantOrSelfCategory(n, other)
          )
      );
      const movingList = checkedRoots.includes(draggedName)
        ? checkedRoots
        : [draggedName];

      if (
        movingList.some((root) => isDescendantOrSelfCategory(targetName, root))
      ) {
        return;
      }

      const isDraggingTopLevel = movingList.some(
        (n) => getCategoryParent(n) === null
      );
      if (
        isDraggingTopLevel &&
        (position === 'into' || getCategoryParent(targetName) !== null)
      ) {
        return;
      }

      if (position === 'into') {
        await handleMoveCategoriesToParent(movingList, targetName);
        return;
      }

      const targetParent = getCategoryParent(targetName);
      const allSameParent = movingList.every(
        (n) => getCategoryParent(n) === targetParent
      );

      if (!allSameParent) {
        await handleMoveCategoriesToParent(movingList, targetParent, {
          targetName,
          position,
        });
        return;
      }

      const siblingNames = names.filter(
        (n) => getCategoryParent(n) === targetParent
      );
      const movingSet = new Set(movingList);
      if (movingSet.has(targetName)) return;

      const movingOrdered = siblingNames.filter((n) => movingSet.has(n));
      const remaining = siblingNames.filter((n) => !movingSet.has(n));
      const targetIdx = remaining.indexOf(targetName);
      if (targetIdx === -1) return;

      const insertIdx = position === 'before' ? targetIdx : targetIdx + 1;
      const reorderedSiblings = [
        ...remaining.slice(0, insertIdx),
        ...movingOrdered,
        ...remaining.slice(insertIdx),
      ];

      const byParent = new Map<string | null, string[]>();
      for (const n of names) {
        const p = getCategoryParent(n);
        const list = byParent.get(p) ?? [];
        list.push(n);
        byParent.set(p, list);
      }
      byParent.set(targetParent, reorderedSiblings);

      const flattened: string[] = [];
      const visit = (p: string | null) => {
        for (const node of byParent.get(p) ?? []) {
          flattened.push(node);
          visit(node);
        }
      };
      visit(null);

      updateCategoryOrderList(flattened);
      setPanelStatusMsg(`CAT REORDERED: ${draggedName}`);
    },
    [
      orderedCategories,
      checkedCategories,
      handleMoveCategoriesToParent,
      updateCategoryOrderList,
    ]
  );

  const handleCreateCategory = async (
    name: string,
    parentCategory?: string | null
  ) => {
    if (!backend) return;
    await flushPendingSave();
    const normalizedParent = parentCategory
      ? normalizeCategoryPath(parentCategory)
      : '';
    const rawCombined = normalizedParent ? `${normalizedParent}/${name}` : name;
    const safePath = normalizeCategoryPath(rawCombined);
    await backend.createCategory(safePath || name);
    const currentOrder = orderedCategories.map((c) => c.name);
    const toAdd = safePath
      ? [...getCategoryAncestorPaths(safePath), safePath].filter(
          (p) => !currentOrder.includes(p)
        )
      : [];
    if (toAdd.length > 0) {
      await updateCategoryOrderList(
        flattenCategoryTreeByParent([...currentOrder, ...toAdd])
      );
    }
    await refreshWorkspace(backend, safePath || name);
  };

  const handleRenameCategory = async (oldName: string, newName: string) => {
    if (!backend) return;
    await flushPendingSave();
    const safeNewName = await backend.renameCategory(oldName, newName);
    if (safeNewName === oldName) return;

    const key = getCategoryOrderKey();
    const currentOrder =
      categoryOrderMap[key] && categoryOrderMap[key].length > 0
        ? categoryOrderMap[key]
        : orderedCategories.map((c) => c.name);
    await updateCategoryOrderList(
      currentOrder.map((n) => replaceCategoryPrefix(n, oldName, safeNewName))
    );

    const rootPrefix = `${backend.rootName}::`;
    setManualOrderMap((prev) => {
      const next = { ...prev };
      let changed = false;
      for (const [k, orderList] of Object.entries(prev)) {
        if (!k.startsWith(rootPrefix)) continue;
        const catName = k.slice(rootPrefix.length);
        if (isDescendantOrSelfCategory(catName, oldName)) {
          const nextCat = replaceCategoryPrefix(catName, oldName, safeNewName);
          delete next[k];
          next[`${rootPrefix}${nextCat}`] = orderList;
          changed = true;
        }
      }
      if (!changed) return prev;
      kvSet(MANUAL_ORDER_STORAGE_KEY, JSON.stringify(next));
      return next;
    });

    const oldMarkPrefix = `${backend.rootName}::${oldName}/`;
    const newMarkPrefix = `${backend.rootName}::${safeNewName}/`;
    setItemMarksMap((prev) => {
      const next: Record<string, MarkId> = {};
      let changed = false;
      for (const [k, v] of Object.entries(prev)) {
        if (k.startsWith(oldMarkPrefix)) {
          next[`${newMarkPrefix}${k.slice(oldMarkPrefix.length)}`] = v;
          changed = true;
        } else {
          next[k] = v;
        }
      }
      if (!changed) return prev;
      kvSet(ITEM_MARKS_STORAGE_KEY, JSON.stringify(next));
      return next;
    });

    setVisualMarksMap((prev) => {
      const next: Record<string, VisualTextMark[]> = {};
      let changed = false;
      for (const [k, v] of Object.entries(prev)) {
        if (k.startsWith(oldMarkPrefix)) {
          next[`${newMarkPrefix}${k.slice(oldMarkPrefix.length)}`] = v;
          changed = true;
        } else {
          next[k] = v;
        }
      }
      if (!changed) return prev;
      kvSet(VISUAL_MARKS_STORAGE_KEY, JSON.stringify(next));
      return next;
    });

    setCheckedCategories((prev) =>
      prev.map((n) => replaceCategoryPrefix(n, oldName, safeNewName))
    );

    const currentSc = shortcutsMapRef.current[backend.rootName] ?? [];
    if (
      currentSc.some(
        (s) =>
          isDescendantOrSelfCategory(s.categoryName, oldName) ||
          isDescendantOrSelfCategory(s.sourceCategoryName, oldName)
      )
    ) {
      const nextSc = currentSc.map((s) => ({
        ...s,
        categoryName: replaceCategoryPrefix(
          s.categoryName,
          oldName,
          safeNewName
        ),
        sourceCategoryName: replaceCategoryPrefix(
          s.sourceCategoryName,
          oldName,
          safeNewName
        ),
      }));
      await persistShortcuts(nextSc);
    }

    if (selectedItemId && selectedItemId.startsWith(`${oldName}/`)) {
      setSelectedItemId(`${safeNewName}${selectedItemId.slice(oldName.length)}`);
    }

    const nextSelectedCat =
      selectedCategory && isDescendantOrSelfCategory(selectedCategory, oldName)
        ? replaceCategoryPrefix(selectedCategory, oldName, safeNewName)
        : selectedCategory;
    await refreshWorkspace(backend, nextSelectedCat);
    setPanelStatusMsg(`RENAMED CAT: ${safeNewName}`);
  };

  const handleRenumberCategories = async (): Promise<Record<string, string>> => {
    if (!backend) return {};
    await flushPendingSave();

    const rootCats = orderedCategories.filter(
      (c) => getCategoryParent(c.name) === null
    );
    if (rootCats.length === 0) return {};

    const plan = rootCats.map((c, idx) => ({
      oldName: c.name,
      newName: buildRenumberedCategoryLeaf(c.name, idx, rootCats.length),
    }));
    const toRename = plan.filter((p) => p.oldName !== p.newName);
    if (toRename.length === 0) {
      setPanelStatusMsg(
        settings.lang === 'en'
          ? 'CATEGORIES ALREADY NUMBERED'
          : '連番済みです（変更なし）'
      );
      return {};
    }

    const currentOccupied = new Set(rootCats.map((c) => c.name));
    const remaining = toRename.map((p) => ({
      currentName: p.oldName,
      originalOldName: p.oldName,
      newName: p.newName,
    }));
    const renameRecord: Record<string, string> = {};
    const stamp = Date.now();
    let tmpIdx = 0;

    while (remaining.length > 0) {
      const freeIdx = remaining.findIndex(
        (item) => !currentOccupied.has(item.newName)
      );
      if (freeIdx !== -1) {
        const [item] = remaining.splice(freeIdx, 1);
        const finalName = await backend.renameCategory(
          item.currentName,
          item.newName
        );
        currentOccupied.delete(item.currentName);
        currentOccupied.add(finalName);
        renameRecord[item.originalOldName] = finalName;
      } else {
        const item = remaining[0];
        let tempCandidate = `__ssb_tmp_${stamp}_${tmpIdx++}`;
        while (currentOccupied.has(tempCandidate)) {
          tempCandidate = `__ssb_tmp_${stamp}_${tmpIdx++}`;
        }
        const actualTemp = await backend.renameCategory(
          item.currentName,
          tempCandidate
        );
        currentOccupied.delete(item.currentName);
        currentOccupied.add(actualTemp);
        item.currentName = actualTemp;
      }
    }

    const mapCatPath = (catPath: string): string => {
      for (const [oldRoot, newRoot] of Object.entries(renameRecord)) {
        if (isDescendantOrSelfCategory(catPath, oldRoot)) {
          return replaceCategoryPrefix(catPath, oldRoot, newRoot);
        }
      }
      return catPath;
    };

    const key = getCategoryOrderKey();
    const currentOrder =
      categoryOrderMap[key] && categoryOrderMap[key].length > 0
        ? categoryOrderMap[key]
        : orderedCategories.map((c) => c.name);
    await updateCategoryOrderList(
      flattenCategoryTreeByParent(currentOrder.map(mapCatPath))
    );

    const rootPrefix = `${backend.rootName}::`;
    setManualOrderMap((prev) => {
      const next: Record<string, string[]> = {};
      let changed = false;
      for (const [k, orderList] of Object.entries(prev)) {
        if (!k.startsWith(rootPrefix)) {
          next[k] = orderList;
          continue;
        }
        const catName = k.slice(rootPrefix.length);
        const nextCat = mapCatPath(catName);
        if (nextCat !== catName) {
          changed = true;
        }
        next[`${rootPrefix}${nextCat}`] = orderList;
      }
      if (!changed) return prev;
      kvSet(MANUAL_ORDER_STORAGE_KEY, JSON.stringify(next));
      return next;
    });

    setItemMarksMap((prev) => {
      const next: Record<string, MarkId> = {};
      let changed = false;
      for (const [k, v] of Object.entries(prev)) {
        if (!k.startsWith(rootPrefix)) {
          next[k] = v;
          continue;
        }
        const rest = k.slice(rootPrefix.length);
        const slashIdx = rest.lastIndexOf('/');
        if (slashIdx > 0) {
          const catName = rest.slice(0, slashIdx);
          const filePart = rest.slice(slashIdx + 1);
          const nextCat = mapCatPath(catName);
          if (nextCat !== catName) {
            next[`${rootPrefix}${nextCat}/${filePart}`] = v;
            changed = true;
            continue;
          }
        }
        next[k] = v;
      }
      if (!changed) return prev;
      kvSet(ITEM_MARKS_STORAGE_KEY, JSON.stringify(next));
      return next;
    });

    setVisualMarksMap((prev) => {
      const next: Record<string, VisualTextMark[]> = {};
      let changed = false;
      for (const [k, v] of Object.entries(prev)) {
        if (!k.startsWith(rootPrefix)) {
          next[k] = v;
          continue;
        }
        const rest = k.slice(rootPrefix.length);
        const slashIdx = rest.lastIndexOf('/');
        if (slashIdx > 0) {
          const catName = rest.slice(0, slashIdx);
          const filePart = rest.slice(slashIdx + 1);
          const nextCat = mapCatPath(catName);
          if (nextCat !== catName) {
            next[`${rootPrefix}${nextCat}/${filePart}`] = v;
            changed = true;
            continue;
          }
        }
        next[k] = v;
      }
      if (!changed) return prev;
      kvSet(VISUAL_MARKS_STORAGE_KEY, JSON.stringify(next));
      return next;
    });

    setCheckedCategories((prev) => prev.map(mapCatPath));

    const currentScRenumber = shortcutsMapRef.current[backend.rootName] ?? [];
    if (currentScRenumber.length > 0) {
      const nextSc = currentScRenumber.map((s) => ({
        ...s,
        categoryName: mapCatPath(s.categoryName),
        sourceCategoryName: mapCatPath(s.sourceCategoryName),
      }));
      await persistShortcuts(nextSc);
    }

    if (selectedItemId) {
      const slashIdx = selectedItemId.lastIndexOf('/');
      if (slashIdx > 0) {
        const catPart = selectedItemId.slice(0, slashIdx);
        const filePart = selectedItemId.slice(slashIdx + 1);
        const nextCat = mapCatPath(catPart);
        if (nextCat !== catPart) {
          setSelectedItemId(`${nextCat}/${filePart}`);
        }
      }
    }

    const nextSelectedCat = selectedCategory
      ? mapCatPath(selectedCategory)
      : selectedCategory;
    await refreshWorkspace(backend, nextSelectedCat);
    setPanelStatusMsg(`RENUMBERED: ${Object.keys(renameRecord).length} CATEGORIES`);
    return renameRecord;
  };

  const handleDeleteCategories = async (names: string[]) => {
    if (!backend || names.length === 0) return;
    const rootsToDelete = names.filter(
      (n) =>
        !names.some(
          (other) => other !== n && isDescendantOrSelfCategory(n, other)
        )
    );
    const isDeletedCat = (cat: string) =>
      rootsToDelete.some((root) => isDescendantOrSelfCategory(cat, root));

    if (dirtyItemRef.current && isDeletedCat(dirtyItemRef.current.item.categoryName)) {
      dirtyItemRef.current = null;
      if (saveTimerRef.current !== null) {
        window.clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
      }
    }

    for (const name of rootsToDelete) {
      await backend.deleteCategory(name);
    }

    const currentOrder = orderedCategories.map((c) => c.name);
    await updateCategoryOrderList(currentOrder.filter((n) => !isDeletedCat(n)));

    const rootPrefix = `${backend.rootName}::`;
    setManualOrderMap((prev) => {
      const next = { ...prev };
      let changed = false;
      for (const k of Object.keys(prev)) {
        if (!k.startsWith(rootPrefix)) continue;
        const catName = k.slice(rootPrefix.length);
        if (isDeletedCat(catName)) {
          delete next[k];
          changed = true;
        }
      }
      if (!changed) return prev;
      kvSet(MANUAL_ORDER_STORAGE_KEY, JSON.stringify(next));
      return next;
    });

    setItemMarksMap((prev) => {
      const next: Record<string, MarkId> = {};
      let changed = false;
      for (const [k, v] of Object.entries(prev)) {
        const matched = rootsToDelete.some((name) =>
          k.startsWith(`${backend.rootName}::${name}/`)
        );
        if (matched) {
          changed = true;
        } else {
          next[k] = v;
        }
      }
      if (!changed) return prev;
      kvSet(ITEM_MARKS_STORAGE_KEY, JSON.stringify(next));
      return next;
    });

    setVisualMarksMap((prev) => {
      const next: Record<string, VisualTextMark[]> = {};
      let changed = false;
      for (const [k, v] of Object.entries(prev)) {
        const matched = rootsToDelete.some((name) =>
          k.startsWith(`${backend.rootName}::${name}/`)
        );
        if (matched) {
          changed = true;
        } else {
          next[k] = v;
        }
      }
      if (!changed) return prev;
      kvSet(VISUAL_MARKS_STORAGE_KEY, JSON.stringify(next));
      return next;
    });

    const currentScDelete = shortcutsMapRef.current[backend.rootName] ?? [];
    const nextScDelete = currentScDelete.filter(
      (s) => !isDeletedCat(s.categoryName) && !isDeletedCat(s.sourceCategoryName)
    );
    if (nextScDelete.length !== currentScDelete.length) {
      await persistShortcuts(nextScDelete);
    }
    if (
      selectedShortcutIdRef.current &&
      !nextScDelete.some((s) => s.id === selectedShortcutIdRef.current)
    ) {
      setSelectedShortcutId(null);
    }

    setCheckedCategories((prev) => prev.filter((n) => !isDeletedCat(n)));
    await refreshWorkspace(
      backend,
      selectedCategory && isDeletedCat(selectedCategory)
        ? null
        : selectedCategory
    );
    setPanelStatusMsg(
      rootsToDelete.length === 1
        ? `DELETED CAT: ${rootsToDelete[0]}`
        : `DELETED: ${rootsToDelete.length} CATEGORIES`
    );
  };

  const isGlobalSearch = searchScope === 'all' && searchQuery.trim().length > 0;

  const handleSelectItem = async (item: WorkspaceItem) => {
    if (item.categoryName === selectedCategory) {
      if (item.id === selectedItemId && selectedShortcutId === null) return;
      await flushPendingSave();
      setLastRenamedIdPair(null);
      const wasShortcut = selectedShortcutId !== null;
      setSelectedShortcutId(null);
      setSelectedItemId(item.id);
      if (wasShortcut && backend) {
        loadCategoryMediaDeferred(
          backend,
          item.categoryName,
          workspaceEpochRef.current
        );
      }
      return;
    }
    if (!backend) return;
    await flushPendingSave();
    setLastRenamedIdPair(null);
    setSelectedShortcutId(null);
    const epoch = workspaceEpochRef.current;
    selectedCategoryRef.current = item.categoryName;
    setSelectedCategory(item.categoryName);
    const cached = itemsByCategoryRef.current[item.categoryName];
    setItems(cached ?? [item]);
    setSelectedItemId(item.id);
    setIsCategoryLoading(false);
    setCategoryMedia([]);

    const loadedItems = await backend.listItems(item.categoryName);
    if (
      workspaceEpochRef.current !== epoch ||
      selectedCategoryRef.current !== item.categoryName
    ) {
      return;
    }
    const currentShortcuts = shortcutsMapRef.current[backend.rootName] ?? [];
    setItems(loadedItems);
    setItemsByCategory((prev) => ({
      ...prev,
      [item.categoryName]: loadedItems,
    }));
    if (!isGlobalSearch) {
      setCheckedItemIds((prev) =>
        prev.filter(
          (key) =>
            loadedItems.some((it) => it.id === key) ||
            currentShortcuts.some(
              (s) =>
                s.categoryName === item.categoryName &&
                `shortcut::${s.id}` === key
            )
        )
      );
    }
    setSelectedItemId(
      loadedItems.some((it) => it.id === item.id)
        ? item.id
        : loadedItems[0]?.id ?? null
    );
    ensureShortcutSourceCategoriesLoaded(
      backend,
      item.categoryName,
      epoch,
      currentShortcuts
    );
    loadCategoryMediaDeferred(backend, item.categoryName, epoch);
  };
  handleSelectItemRef.current = handleSelectItem;

  const handleSelectShortcut = async (
    shortcut: ItemShortcut,
    targetItem: WorkspaceItem
  ) => {
    if (!backend) return;
    if (
      selectedShortcutId === shortcut.id &&
      selectedItemId === targetItem.id
    ) {
      return;
    }
    await flushPendingSave();
    setLastRenamedIdPair(null);
    const epoch = workspaceEpochRef.current;
    setSelectedShortcutId(shortcut.id);
    setSelectedItemId(targetItem.id);
    try {
      const targetMedia = await backend.listCategoryMedia(
        targetItem.categoryName
      );
      if (
        workspaceEpochRef.current === epoch &&
        selectedShortcutIdRef.current === shortcut.id
      ) {
        setCategoryMedia(targetMedia);
      }
    } catch {
      // Ignore media load failure
    }
  };

  const handleJumpToShortcutSource = async (shortcut: ItemShortcut) => {
    if (!backend) return;
    const cachedList = itemsByCategoryRef.current[shortcut.sourceCategoryName];
    let targetItem = cachedList?.find(
      (it) => it.fileName === shortcut.sourceFileName
    );
    if (!targetItem) {
      try {
        const loaded = await backend.listItems(shortcut.sourceCategoryName);
        setItemsByCategory((prev) => ({
          ...prev,
          [shortcut.sourceCategoryName]: loaded,
        }));
        targetItem = loaded.find((it) => it.fileName === shortcut.sourceFileName);
      } catch {
        targetItem = undefined;
      }
    }
    if (targetItem) {
      await handleSelectItem(targetItem);
      setPanelStatusMsg(`OPENED SOURCE: ${shortcut.sourceCategoryName}/${shortcut.sourceFileName}`);
    }
  };

  const handleUpdateDraft = useCallback(
    (patch: Partial<Pick<WorkspaceItem, 'title' | 'status' | 'body'>>) => {
      if (!selectedItem || !backend) return;
      const hasPendingSame = dirtyItemRef.current?.item.id === selectedItem.id;
      const baseItem = hasPendingSame
        ? dirtyItemRef.current!.item
        : selectedItem;
      const prevFileName = hasPendingSame
        ? dirtyItemRef.current!.previousFileName
        : selectedItem.fileName;
      const prevTitleChanged = hasPendingSame
        ? Boolean(dirtyItemRef.current!.titleChanged)
        : false;

      const nextBody = patch.body ?? baseItem.body;
      let nextTitle = patch.title ?? baseItem.title;
      let nextTitleChanged = prevTitleChanged || patch.title !== undefined;
      if (patch.title !== undefined) {
        if (patch.title.trim() && !isPlaceholderTitle(patch.title)) {
          manualTitleItemIdsRef.current.add(selectedItem.id);
        }
      } else if (
        patch.body !== undefined &&
        !manualTitleItemIdsRef.current.has(selectedItem.id) &&
        isPlaceholderTitle(baseItem.title)
      ) {
        const canAutoTitleImmediately =
          nextBody.includes('\n') ||
          baseItem.extension === 'html' ||
          baseItem.extension === 'json';
        if (canAutoTitleImmediately) {
          const extracted = extractAutoTitleFromBody(
            nextBody,
            baseItem.extension
          );
          if (extracted) {
            nextTitle = extracted;
            nextTitleChanged = true;
          }
        }
      }
      const nextStatus = patch.status ?? baseItem.status;

      const updated: WorkspaceItem = {
        ...baseItem,
        title: nextTitle,
        status: nextStatus,
        body: nextBody,
        previewText: extractPreviewText(nextBody, baseItem.extension),
        updatedAt: Date.now(),
      };

      setItems((prev) =>
        prev.map((it) => (it.id === selectedItem.id ? updated : it))
      );
      setItemsByCategory((prev) => {
        const catList = prev[selectedItem.categoryName];
        if (!catList) return prev;
        return {
          ...prev,
          [selectedItem.categoryName]: catList.map((it) =>
            it.id === selectedItem.id ? updated : it
          ),
        };
      });
      dirtyItemRef.current = {
        item: updated,
        previousFileName: prevFileName,
        titleChanged: nextTitleChanged,
      };

      if (saveTimerRef.current !== null) {
        window.clearTimeout(saveTimerRef.current);
      }
      saveTimerRef.current = window.setTimeout(() => {
        void flushPendingSave('timer');
      }, 550);
    },
    [selectedItem, backend, flushPendingSave]
  );

  const getOrderKey = useCallback(
    (categoryName: string | null) =>
      `${backend?.rootName ?? 'default'}::${categoryName ?? ''}`,
    [backend?.rootName]
  );

  const updateCategoryManualOrder = useCallback(
    (categoryName: string, orderedFileNames: string[]) => {
      const key = getOrderKey(categoryName);
      setManualOrderMap((prev) => {
        const next = { ...prev, [key]: orderedFileNames };
        kvSet(MANUAL_ORDER_STORAGE_KEY, JSON.stringify(next));
        return next;
      });
    },
    [getOrderKey]
  );

  const getItemMarkKey = useCallback(
    (categoryName: string, fileName: string) =>
      `${backend?.rootName ?? 'default'}::${categoryName}/${fileName}`,
    [backend?.rootName]
  );

  const getItemMark = useCallback(
    (item: WorkspaceItem): MarkId | null =>
      itemMarksMap[getItemMarkKey(item.categoryName, item.fileName)] ?? null,
    [itemMarksMap, getItemMarkKey]
  );

  const handleSetItemMark = useCallback(
    (item: WorkspaceItem, markId: MarkId | null) => {
      const key = getItemMarkKey(item.categoryName, item.fileName);
      setItemMarksMap((prev) => {
        const next = { ...prev };
        if (markId) {
          next[key] = markId;
        } else {
          delete next[key];
        }
        kvSet(ITEM_MARKS_STORAGE_KEY, JSON.stringify(next));
        return next;
      });
      setPanelStatusMsg(
        markId
          ? `MARKED: ${getMarkLabel(markId, settings.lang)}`
          : 'MARK CLEARED'
      );
    },
    [getItemMarkKey, settings.lang]
  );

  const handleSetItemsMark = useCallback(
    (targets: WorkspaceItem[], markId: MarkId | null) => {
      if (targets.length === 0) return;
      setItemMarksMap((prev) => {
        const next = { ...prev };
        for (const item of targets) {
          const key = getItemMarkKey(item.categoryName, item.fileName);
          if (markId) {
            next[key] = markId;
          } else {
            delete next[key];
          }
        }
        kvSet(ITEM_MARKS_STORAGE_KEY, JSON.stringify(next));
        return next;
      });
      setPanelStatusMsg(
        markId
          ? `MARKED (${targets.length}): ${getMarkLabel(markId, settings.lang)}`
          : `MARK CLEARED (${targets.length})`
      );
    },
    [getItemMarkKey, settings.lang]
  );

  const getVisualMarks = useCallback(
    (item: WorkspaceItem): VisualTextMark[] =>
      visualMarksMap[getItemMarkKey(item.categoryName, item.fileName)] ?? [],
    [visualMarksMap, getItemMarkKey]
  );

  const handleUpdateVisualMarks = useCallback(
    (item: WorkspaceItem, nextMarks: VisualTextMark[]) => {
      const key = getItemMarkKey(item.categoryName, item.fileName);
      setVisualMarksMap((prev) => {
        const next = { ...prev };
        if (nextMarks.length > 0) {
          next[key] = nextMarks;
        } else {
          delete next[key];
        }
        kvSet(VISUAL_MARKS_STORAGE_KEY, JSON.stringify(next));
        return next;
      });
    },
    [getItemMarkKey]
  );

  const deleteRealItemsCore = async (targets: WorkspaceItem[]) => {
    if (!backend || targets.length === 0) return;
    const targetIds = new Set(targets.map((t) => t.id));
    if (dirtyItemRef.current && targetIds.has(dirtyItemRef.current.item.id)) {
      dirtyItemRef.current = null;
      if (saveTimerRef.current !== null) {
        window.clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
      }
    }

    for (const target of targets) {
      await backend.deleteItem(target.categoryName, target.fileName);
    }

    const affectedCategories = Array.from(
      new Set(targets.map((t) => t.categoryName))
    );
    const deletedByCat = new Map<string, Set<string>>();
    for (const target of targets) {
      let set = deletedByCat.get(target.categoryName);
      if (!set) {
        set = new Set<string>();
        deletedByCat.set(target.categoryName, set);
      }
      set.add(target.fileName);
    }
    setManualOrderMap((prev) => {
      const next = { ...prev };
      let changed = false;
      for (const catName of affectedCategories) {
        const key = getOrderKey(catName);
        const delSet = deletedByCat.get(catName);
        if (next[key] && delSet) {
          next[key] = next[key].filter((fn) => !delSet.has(fn));
          changed = true;
        }
      }
      if (!changed) return prev;
      kvSet(MANUAL_ORDER_STORAGE_KEY, JSON.stringify(next));
      return next;
    });

    setItemMarksMap((prev) => {
      const next = { ...prev };
      let changed = false;
      for (const target of targets) {
        const mKey = getItemMarkKey(target.categoryName, target.fileName);
        if (next[mKey]) {
          delete next[mKey];
          changed = true;
        }
      }
      if (!changed) return prev;
      kvSet(ITEM_MARKS_STORAGE_KEY, JSON.stringify(next));
      return next;
    });

    setVisualMarksMap((prev) => {
      const next = { ...prev };
      let changed = false;
      for (const target of targets) {
        const mKey = getItemMarkKey(target.categoryName, target.fileName);
        if (next[mKey]) {
          delete next[mKey];
          changed = true;
        }
      }
      if (!changed) return prev;
      kvSet(VISUAL_MARKS_STORAGE_KEY, JSON.stringify(next));
      return next;
    });

    const currentSc = shortcutsMapRef.current[backend.rootName] ?? [];
    const remainingSc = currentSc.filter(
      (s) => !deletedByCat.get(s.sourceCategoryName)?.has(s.sourceFileName)
    );
    if (remainingSc.length !== currentSc.length) {
      await persistShortcuts(remainingSc);
      if (
        selectedShortcutIdRef.current &&
        !remainingSc.some((s) => s.id === selectedShortcutIdRef.current)
      ) {
        setSelectedShortcutId(null);
      }
    }

    setCheckedItemIds((prev) => prev.filter((id) => !targetIds.has(id)));
  };

  const handleDeleteItems = async (targets: WorkspaceItem[]) => {
    if (!backend || targets.length === 0) return;
    await deleteRealItemsCore(targets);
    await refreshWorkspace(backend, selectedCategory ?? targets[0].categoryName);
    setPanelStatusMsg(
      targets.length === 1
        ? `DELETED: ${targets[0].fileName}`
        : `DELETED: ${targets.length} FILES`
    );
  };

  const handleDeleteEntries = async (entries: ItemListEntry[]) => {
    if (!backend || entries.length === 0) return;
    const shortcutEntries = entries.filter((e) => Boolean(e.shortcut));
    const realTargets = entries
      .filter((e) => !e.shortcut)
      .map((e) => e.item);

    if (shortcutEntries.length > 0) {
      const deleteScIds = new Set(
        shortcutEntries.map((e) => e.shortcut!.id)
      );
      const currentSc = shortcutsMapRef.current[backend.rootName] ?? [];
      const nextSc = currentSc.filter((s) => !deleteScIds.has(s.id));
      await persistShortcuts(nextSc);

      const deletedTokensByCat = new Map<string, Set<string>>();
      for (const e of shortcutEntries) {
        const sc = e.shortcut!;
        let set = deletedTokensByCat.get(sc.categoryName);
        if (!set) {
          set = new Set<string>();
          deletedTokensByCat.set(sc.categoryName, set);
        }
        set.add(`@shortcut::${sc.id}`);
      }
      setManualOrderMap((prev) => {
        const next = { ...prev };
        let changed = false;
        for (const [catName, delTokens] of deletedTokensByCat.entries()) {
          const key = getOrderKey(catName);
          if (next[key]) {
            next[key] = next[key].filter((tok) => !delTokens.has(tok));
            changed = true;
          }
        }
        if (!changed) return prev;
        kvSet(MANUAL_ORDER_STORAGE_KEY, JSON.stringify(next));
        return next;
      });

      if (
        selectedShortcutIdRef.current &&
        deleteScIds.has(selectedShortcutIdRef.current)
      ) {
        setSelectedShortcutId(null);
        setSelectedItemId(null);
      }

      const deletedKeys = new Set(shortcutEntries.map((e) => e.listKey));
      setCheckedItemIds((prev) => prev.filter((k) => !deletedKeys.has(k)));
    }

    if (realTargets.length > 0) {
      await deleteRealItemsCore(realTargets);
      await refreshWorkspace(
        backend,
        selectedCategory ?? realTargets[0].categoryName
      );
    }

    setPanelStatusMsg(
      entries.length === 1
        ? shortcutEntries.length === 1
          ? `DELETED SHORTCUT: ${shortcutEntries[0].item.title}`
          : `DELETED: ${entries[0].item.fileName}`
        : `DELETED: ${entries.length} ITEMS`
    );
  };

  const handleCopyItems = async (targets: WorkspaceItem[]) => {
    if (!backend || targets.length === 0) return;
    await flushPendingSave();

    const copyWord = settings.lang === 'en' ? 'Copy' : 'コピー';
    const byCategory = new Map<string, WorkspaceItem[]>();
    for (const target of targets) {
      const list = byCategory.get(target.categoryName) ?? [];
      list.push(target);
      byCategory.set(target.categoryName, list);
    }

    const copiedItems: WorkspaceItem[] = [];
    const insertPairsByCat = new Map<
      string,
      Array<{ afterFileName: string; newFileName: string }>
    >();

    for (const [catName, catTargets] of byCategory.entries()) {
      const existingList = await backend.listItems(catName);
      const existingNamesLower = new Set(
        existingList.map((it) => it.fileName.toLowerCase())
      );
      const existingTitles = new Set(existingList.map((it) => it.title));

      for (const target of catTargets) {
        const freshItem =
          existingList.find(
            (it) => it.id === target.id || it.fileName === target.fileName
          ) ?? target;

        let copyTitle = `${freshItem.title} (${copyWord})`;
        if (existingTitles.has(copyTitle)) {
          let num = 2;
          while (existingTitles.has(`${freshItem.title} (${copyWord} ${num})`)) {
            num += 1;
          }
          copyTitle = `${freshItem.title} (${copyWord} ${num})`;
        }
        existingTitles.add(copyTitle);

        const nextFileName = resolveUniqueNewFileName(
          copyTitle,
          freshItem.extension,
          existingNamesLower
        );
        existingNamesLower.add(nextFileName.toLowerCase());

        const nowTs = Date.now();
        const copyDraft: WorkspaceItem = {
          id: `${catName}/${nextFileName}`,
          categoryName: catName,
          fileName: nextFileName,
          extension: freshItem.extension,
          title: copyTitle,
          status: freshItem.status,
          body: freshItem.body,
          rawContent: '',
          previewText: extractPreviewText(freshItem.body, freshItem.extension),
          updatedAt: nowTs,
        };

        const saved = await backend.saveItem(catName, copyDraft);
        copiedItems.push(saved);

        const srcMarkKey = getItemMarkKey(catName, freshItem.fileName);
        const dstMarkKey = getItemMarkKey(catName, saved.fileName);
        if (itemMarksMap[srcMarkKey]) {
          setItemMarksMap((prev) => {
            if (!prev[srcMarkKey]) return prev;
            const next = { ...prev, [dstMarkKey]: prev[srcMarkKey] };
            kvSet(ITEM_MARKS_STORAGE_KEY, JSON.stringify(next));
            return next;
          });
        }
        if (visualMarksMap[srcMarkKey]) {
          setVisualMarksMap((prev) => {
            if (!prev[srcMarkKey]) return prev;
            const next = { ...prev, [dstMarkKey]: prev[srcMarkKey] };
            kvSet(VISUAL_MARKS_STORAGE_KEY, JSON.stringify(next));
            return next;
          });
        }

        const pairList = insertPairsByCat.get(catName) ?? [];
        pairList.push({
          afterFileName: freshItem.fileName,
          newFileName: saved.fileName,
        });
        insertPairsByCat.set(catName, pairList);
      }
    }

    if (copiedItems.length > 0) {
      setManualOrderMap((prev) => {
        const next = { ...prev };
        let changed = false;
        for (const [catName, pairs] of insertPairsByCat.entries()) {
          const orderKey = getOrderKey(catName);
          const currentCatItems =
            catName === selectedCategory
              ? items
              : itemsByCategoryRef.current[catName] ?? [];
          let baseOrder = next[orderKey] ? [...next[orderKey]] : null;
          if (!baseOrder) {
            baseOrder = sortItemsListRef
              .current(currentCatItems, sortOptionRef.current, catName)
              .map((it) => it.fileName);
          }
          for (const pair of pairs) {
            baseOrder = baseOrder.filter((fn) => fn !== pair.newFileName);
            const afterIdx = baseOrder.indexOf(pair.afterFileName);
            if (afterIdx !== -1) {
              baseOrder.splice(afterIdx + 1, 0, pair.newFileName);
            } else {
              baseOrder.push(pair.newFileName);
            }
          }
          next[orderKey] = baseOrder;
          changed = true;
        }
        if (!changed) return prev;
        kvSet(MANUAL_ORDER_STORAGE_KEY, JSON.stringify(next));
        return next;
      });
    }

    await refreshWorkspace(backend, selectedCategory ?? copiedItems[0]?.categoryName);
    if (copiedItems.length === 1) {
      setSelectedShortcutId(null);
      setSelectedItemId(copiedItems[0].id);
      setPanelStatusMsg(`COPIED: ${copiedItems[0].fileName}`);
    } else if (copiedItems.length > 1) {
      setPanelStatusMsg(`COPIED: ${copiedItems.length} FILES`);
    }
  };

  const handleCopyItemsToCategory = async (
    targets: WorkspaceItem[],
    targetCategory: string
  ) => {
    if (!backend || targets.length === 0 || !targetCategory) return;
    const candidates = targets.filter((t) => t.categoryName !== targetCategory);
    if (candidates.length === 0) return;

    await flushPendingSave();

    const targetExisting = await backend.listItems(targetCategory);
    const targetFileNames = new Set(targetExisting.map((it) => it.fileName));

    const sourceCategories = Array.from(
      new Set(candidates.map((t) => t.categoryName))
    );
    const sourceItemsMap = new Map<string, WorkspaceItem[]>();
    for (const srcCat of sourceCategories) {
      sourceItemsMap.set(srcCat, await backend.listItems(srcCat));
    }

    const copiedRecords: Array<{
      sourceCategory: string;
      oldFileName: string;
      targetCategory: string;
      newFileName: string;
    }> = [];

    for (const target of candidates) {
      const srcCat = target.categoryName;
      const freshList = sourceItemsMap.get(srcCat) ?? [];
      const freshItem =
        freshList.find(
          (it) => it.id === target.id || it.fileName === target.fileName
        ) ?? target;

      let nextFileName = freshItem.fileName;
      if (targetFileNames.has(nextFileName)) {
        const dotIdx = nextFileName.lastIndexOf('.');
        const base = dotIdx > 0 ? nextFileName.slice(0, dotIdx) : nextFileName;
        const extPart = dotIdx > 0 ? nextFileName.slice(dotIdx) : '';
        let suffix = 2;
        while (targetFileNames.has(`${base}_${suffix}${extPart}`)) {
          suffix += 1;
        }
        nextFileName = `${base}_${suffix}${extPart}`;
      }
      targetFileNames.add(nextFileName);

      const mediaRefs = new Set(
        extractMediaReferences(
          freshItem.body.replace(/\]\(\.\/assets\//g, '](assets/')
        )
      );
      for (const relPath of mediaRefs) {
        try {
          const url = await backend.resolveMediaUrl(srcCat, relPath);
          if (url) {
            const res = await fetch(url);
            const blob = await res.blob();
            await backend.importMediaAssetExact(
              targetCategory,
              relPath,
              blob,
              blob.type || undefined
            );
          }
        } catch {
          // Continue copying the note even if an optional media asset cannot be copied
        }
      }

      const rawContent =
        freshItem.rawContent ||
        serializeFileContent(
          freshItem.extension,
          freshItem.title,
          freshItem.status,
          freshItem.body,
          freshItem.updatedAt
        );

      await backend.importItemRaw(
        targetCategory,
        nextFileName,
        rawContent,
        freshItem.updatedAt
      );

      copiedRecords.push({
        sourceCategory: srcCat,
        oldFileName: freshItem.fileName,
        targetCategory,
        newFileName: nextFileName,
      });
    }

    setManualOrderMap((prev) => {
      const next = { ...prev };
      let changed = false;
      for (const rec of copiedRecords) {
        const dstKey = getOrderKey(rec.targetCategory);
        if (next[dstKey]) {
          if (!next[dstKey].includes(rec.newFileName)) {
            next[dstKey] = [...next[dstKey], rec.newFileName];
          }
          changed = true;
        }
      }
      if (!changed) return prev;
      kvSet(MANUAL_ORDER_STORAGE_KEY, JSON.stringify(next));
      return next;
    });

    setItemMarksMap((prev) => {
      const next = { ...prev };
      let changed = false;
      for (const rec of copiedRecords) {
        const oldKey = getItemMarkKey(rec.sourceCategory, rec.oldFileName);
        if (next[oldKey]) {
          const newKey = getItemMarkKey(rec.targetCategory, rec.newFileName);
          next[newKey] = next[oldKey];
          changed = true;
        }
      }
      if (!changed) return prev;
      kvSet(ITEM_MARKS_STORAGE_KEY, JSON.stringify(next));
      return next;
    });

    setVisualMarksMap((prev) => {
      const next = { ...prev };
      let changed = false;
      for (const rec of copiedRecords) {
        const oldKey = getItemMarkKey(rec.sourceCategory, rec.oldFileName);
        if (next[oldKey]) {
          const newKey = getItemMarkKey(rec.targetCategory, rec.newFileName);
          next[newKey] = next[oldKey];
          changed = true;
        }
      }
      if (!changed) return prev;
      kvSet(VISUAL_MARKS_STORAGE_KEY, JSON.stringify(next));
      return next;
    });

    await refreshWorkspace(backend, selectedCategory);
    setPanelStatusMsg(
      copiedRecords.length === 1
        ? `COPIED TO: ${copiedRecords[0].newFileName} -> ${targetCategory}`
        : `COPIED ${copiedRecords.length} ITEMS -> ${targetCategory}`
    );
  };

  const handleCreateShortcutsInCategory = async (
    targets: WorkspaceItem[],
    targetCategory: string
  ) => {
    if (!backend || targets.length === 0 || !targetCategory) return;
    const currentSc = shortcutsMapRef.current[backend.rootName] ?? [];
    const existingSet = new Set(
      currentSc.map(
        (s) => `${s.categoryName}::${s.sourceCategoryName}::${s.sourceFileName}`
      )
    );

    const created: ItemShortcut[] = [];
    for (const item of targets) {
      if (item.categoryName === targetCategory) continue;
      const sig = `${targetCategory}::${item.categoryName}::${item.fileName}`;
      if (existingSet.has(sig)) continue;
      existingSet.add(sig);
      created.push({
        id: `sc_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
        categoryName: targetCategory,
        sourceCategoryName: item.categoryName,
        sourceFileName: item.fileName,
        createdAt: Date.now(),
      });
    }

    if (created.length === 0) return;

    await persistShortcuts([...currentSc, ...created]);
    setManualOrderMap((prev) => {
      const dstKey = getOrderKey(targetCategory);
      if (!prev[dstKey]) return prev;
      const nextList = [
        ...prev[dstKey],
        ...created.map((c) => `@shortcut::${c.id}`),
      ];
      const next = { ...prev, [dstKey]: nextList };
      kvSet(MANUAL_ORDER_STORAGE_KEY, JSON.stringify(next));
      return next;
    });

    setPanelStatusMsg(
      created.length === 1
        ? `SHORTCUT -> ${targetCategory}`
        : `${created.length} SHORTCUTS -> ${targetCategory}`
    );
  };

  const moveRealItemsToCategoryCore = async (
    targets: WorkspaceItem[],
    targetCategory: string
  ): Promise<
    Array<{
      oldId: string;
      sourceCategory: string;
      oldFileName: string;
      targetCategory: string;
      newFileName: string;
    }>
  > => {
    if (!backend || targets.length === 0 || !targetCategory) return [];
    const candidates = targets.filter((t) => t.categoryName !== targetCategory);
    if (candidates.length === 0) return [];

    await flushPendingSave();

    const targetExisting = await backend.listItems(targetCategory);
    const targetFileNames = new Set(targetExisting.map((it) => it.fileName));

    const sourceCategories = Array.from(
      new Set(candidates.map((t) => t.categoryName))
    );
    const sourceItemsMap = new Map<string, WorkspaceItem[]>();
    for (const srcCat of sourceCategories) {
      sourceItemsMap.set(srcCat, await backend.listItems(srcCat));
    }

    const movedRecords: Array<{
      oldId: string;
      sourceCategory: string;
      oldFileName: string;
      targetCategory: string;
      newFileName: string;
    }> = [];
    const movedMediaBySource = new Map<string, Set<string>>();
    const movedFilesBySource = new Map<string, Set<string>>();

    for (const target of candidates) {
      const srcCat = target.categoryName;
      const freshList = sourceItemsMap.get(srcCat) ?? [];
      const freshItem =
        freshList.find(
          (it) => it.id === target.id || it.fileName === target.fileName
        ) ?? target;

      let nextFileName = freshItem.fileName;
      if (targetFileNames.has(nextFileName)) {
        const dotIdx = nextFileName.lastIndexOf('.');
        const base = dotIdx > 0 ? nextFileName.slice(0, dotIdx) : nextFileName;
        const extPart = dotIdx > 0 ? nextFileName.slice(dotIdx) : '';
        let suffix = 2;
        while (targetFileNames.has(`${base}_${suffix}${extPart}`)) {
          suffix += 1;
        }
        nextFileName = `${base}_${suffix}${extPart}`;
      }
      targetFileNames.add(nextFileName);

      const mediaRefs = new Set(
        extractMediaReferences(
          freshItem.body.replace(/\]\(\.\/assets\//g, '](assets/')
        )
      );
      for (const relPath of mediaRefs) {
        try {
          const url = await backend.resolveMediaUrl(srcCat, relPath);
          if (url) {
            const res = await fetch(url);
            const blob = await res.blob();
            await backend.importMediaAssetExact(
              targetCategory,
              relPath,
              blob,
              blob.type || undefined
            );
            let setForSrc = movedMediaBySource.get(srcCat);
            if (!setForSrc) {
              setForSrc = new Set<string>();
              movedMediaBySource.set(srcCat, setForSrc);
            }
            setForSrc.add(relPath);
          }
        } catch {
          // Continue moving the note even if an optional media asset cannot be copied
        }
      }

      const rawContent =
        freshItem.rawContent ||
        serializeFileContent(
          freshItem.extension,
          freshItem.title,
          freshItem.status,
          freshItem.body,
          freshItem.updatedAt
        );

      await backend.importItemRaw(
        targetCategory,
        nextFileName,
        rawContent,
        freshItem.updatedAt
      );
      await backend.deleteItem(srcCat, freshItem.fileName);

      let movedSet = movedFilesBySource.get(srcCat);
      if (!movedSet) {
        movedSet = new Set<string>();
        movedFilesBySource.set(srcCat, movedSet);
      }
      movedSet.add(freshItem.fileName);

      movedRecords.push({
        oldId: target.id,
        sourceCategory: srcCat,
        oldFileName: freshItem.fileName,
        targetCategory,
        newFileName: nextFileName,
      });
    }

    for (const [srcCat, mediaSet] of movedMediaBySource.entries()) {
      const movedFiles = movedFilesBySource.get(srcCat) ?? new Set<string>();
      const remainingItems = (sourceItemsMap.get(srcCat) ?? []).filter(
        (it) => !movedFiles.has(it.fileName)
      );
      const stillReferenced = new Set<string>();
      for (const rem of remainingItems) {
        for (const ref of extractMediaReferences(
          rem.body.replace(/\]\(\.\/assets\//g, '](assets/')
        )) {
          stillReferenced.add(ref);
        }
      }
      for (const relPath of mediaSet) {
        if (!stillReferenced.has(relPath)) {
          try {
            await backend.deleteMediaAsset(srcCat, relPath);
          } catch {
            // Ignore cleanup failure for orphaned media
          }
        }
      }
    }

    setManualOrderMap((prev) => {
      const next = { ...prev };
      let changed = false;
      for (const rec of movedRecords) {
        const srcKey = getOrderKey(rec.sourceCategory);
        if (next[srcKey]) {
          next[srcKey] = next[srcKey].filter((fn) => fn !== rec.oldFileName);
          changed = true;
        }
        const dstKey = getOrderKey(rec.targetCategory);
        if (next[dstKey]) {
          if (!next[dstKey].includes(rec.newFileName)) {
            next[dstKey] = [...next[dstKey], rec.newFileName];
          }
          changed = true;
        }
      }
      if (!changed) return prev;
      kvSet(MANUAL_ORDER_STORAGE_KEY, JSON.stringify(next));
      return next;
    });

    setItemMarksMap((prev) => {
      const next = { ...prev };
      let changed = false;
      for (const rec of movedRecords) {
        const oldKey = getItemMarkKey(rec.sourceCategory, rec.oldFileName);
        if (next[oldKey]) {
          const newKey = getItemMarkKey(rec.targetCategory, rec.newFileName);
          next[newKey] = next[oldKey];
          delete next[oldKey];
          changed = true;
        }
      }
      if (!changed) return prev;
      kvSet(ITEM_MARKS_STORAGE_KEY, JSON.stringify(next));
      return next;
    });

    setVisualMarksMap((prev) => {
      const next = { ...prev };
      let changed = false;
      for (const rec of movedRecords) {
        const oldKey = getItemMarkKey(rec.sourceCategory, rec.oldFileName);
        if (next[oldKey]) {
          const newKey = getItemMarkKey(rec.targetCategory, rec.newFileName);
          next[newKey] = next[oldKey];
          delete next[oldKey];
          changed = true;
        }
      }
      if (!changed) return prev;
      kvSet(VISUAL_MARKS_STORAGE_KEY, JSON.stringify(next));
      return next;
    });

    const currentSc = shortcutsMapRef.current[backend.rootName] ?? [];
    if (currentSc.length > 0 && movedRecords.length > 0) {
      let scChanged = false;
      const updatedSc: ItemShortcut[] = [];
      for (const s of currentSc) {
        const matchRec = movedRecords.find(
          (r) =>
            r.sourceCategory === s.sourceCategoryName &&
            r.oldFileName === s.sourceFileName
        );
        if (matchRec) {
          scChanged = true;
          if (s.categoryName === matchRec.targetCategory) {
            // Skip self-referencing shortcut after target moved into same category
            continue;
          }
          updatedSc.push({
            ...s,
            sourceCategoryName: matchRec.targetCategory,
            sourceFileName: matchRec.newFileName,
          });
        } else {
          updatedSc.push(s);
        }
      }
      if (scChanged) {
        await persistShortcuts(updatedSc);
      }
    }

    const movedOldIds = new Set(movedRecords.map((r) => r.oldId));
    setCheckedItemIds((prev) => prev.filter((id) => !movedOldIds.has(id)));
    return movedRecords;
  };

  const handleMoveEntriesToCategory = async (
    entries: ItemListEntry[],
    targetCategory: string
  ) => {
    if (!backend || entries.length === 0 || !targetCategory) return;

    const shortcutEntries = entries.filter((e) => Boolean(e.shortcut));
    const realItems = entries
      .filter((e) => !e.shortcut)
      .map((e) => e.item);

    const movedRecords =
      realItems.length > 0
        ? await moveRealItemsToCategoryCore(realItems, targetCategory)
        : [];

    let movedShortcutCount = 0;
    if (shortcutEntries.length > 0) {
      const currentSc = shortcutsMapRef.current[backend.rootName] ?? [];
      const movingScIds = new Set(
        shortcutEntries
          .filter((e) => e.shortcut!.categoryName !== targetCategory)
          .map((e) => e.shortcut!.id)
      );

      if (movingScIds.size > 0) {
        const existingKeys = new Set(
          currentSc
            .filter((s) => !movingScIds.has(s.id))
            .map(
              (s) =>
                `${s.categoryName}::${s.sourceCategoryName}::${s.sourceFileName}`
            )
        );
        const oldCatMap = new Map<string, string>();
        const nextSc: ItemShortcut[] = [];
        for (const s of currentSc) {
          if (!movingScIds.has(s.id)) {
            nextSc.push(s);
            continue;
          }
          oldCatMap.set(s.id, s.categoryName);
          const nextSig = `${targetCategory}::${s.sourceCategoryName}::${s.sourceFileName}`;
          if (
            s.sourceCategoryName === targetCategory ||
            existingKeys.has(nextSig)
          ) {
            // Destination already holds the real file or an identical shortcut
            movedShortcutCount += 1;
            continue;
          }
          existingKeys.add(nextSig);
          nextSc.push({ ...s, categoryName: targetCategory });
          movedShortcutCount += 1;
        }
        await persistShortcuts(nextSc);

        setManualOrderMap((prev) => {
          const next = { ...prev };
          let changed = false;
          for (const [scId, srcCat] of oldCatMap.entries()) {
            const token = `@shortcut::${scId}`;
            const srcKey = getOrderKey(srcCat);
            if (next[srcKey]) {
              next[srcKey] = next[srcKey].filter((t) => t !== token);
              changed = true;
            }
            if (nextSc.some((s) => s.id === scId)) {
              const dstKey = getOrderKey(targetCategory);
              if (next[dstKey] && !next[dstKey].includes(token)) {
                next[dstKey] = [...next[dstKey], token];
                changed = true;
              }
            }
          }
          if (!changed) return prev;
          kvSet(MANUAL_ORDER_STORAGE_KEY, JSON.stringify(next));
          return next;
        });

        const movedKeys = new Set(shortcutEntries.map((e) => e.listKey));
        setCheckedItemIds((prev) => prev.filter((k) => !movedKeys.has(k)));
        if (
          selectedShortcutIdRef.current &&
          movingScIds.has(selectedShortcutIdRef.current)
        ) {
          setSelectedShortcutId(null);
        }
      }
    }

    if (movedRecords.length > 0) {
      await refreshWorkspace(backend, selectedCategory);
    }

    const totalMoved = movedRecords.length + movedShortcutCount;
    if (totalMoved > 0) {
      setPanelStatusMsg(
        movedRecords.length === 1 && movedShortcutCount === 0
          ? `MOVED: ${movedRecords[0].newFileName} -> ${targetCategory}`
          : `MOVED ${totalMoved} ITEMS -> ${targetCategory}`
      );
    }
  };

  const handleRenameItemTitle = async (
    item: WorkspaceItem,
    newTitle: string
  ) => {
    if (!backend) return;
    const trimmed = newTitle.trim();
    if (!trimmed || trimmed === item.title) return;

    await flushPendingSave();
    const catItems = itemsByCategoryRef.current[item.categoryName] ?? [];
    const shouldRenameHtmlFile =
      item.extension === 'html' && !hasHtmlTitleTag(item.body);
    const nextFileName = shouldRenameHtmlFile
      ? resolveUniqueHtmlFileName(trimmed, item.fileName, item.id, catItems)
      : item.fileName;

    const updatedDraft: WorkspaceItem = {
      ...item,
      title: trimmed,
      fileName: nextFileName,
    };
    const saved = await backend.saveItem(
      item.categoryName,
      updatedDraft,
      item.fileName
    );
    if (saved.fileName !== item.fileName) {
      migrateItemMetadataKeys(item.categoryName, item.fileName, saved.fileName);
    }
    if (saved.id !== item.id) {
      setLastRenamedIdPair({ from: item.id, to: saved.id });
    }
    if (!isPlaceholderTitle(trimmed)) {
      manualTitleItemIdsRef.current.add(saved.id);
    }
    setItems((prev) =>
      prev.map((it) => (it.id === item.id || it.id === saved.id ? saved : it))
    );
    setItemsByCategory((prev) => {
      const catList = prev[item.categoryName];
      if (!catList) return prev;
      return {
        ...prev,
        [item.categoryName]: catList.map((it) =>
          it.id === item.id || it.id === saved.id ? saved : it
        ),
      };
    });
    setSelectedItemId((prev) => (prev === item.id ? saved.id : prev));
    setPanelStatusMsg(`RENAMED: ${saved.title}`);
  };

  const handleUploadMediaFiles = async (files: File[]) => {
    if (!backend || !selectedItem) return [];
    const results: Array<{
      relativePath: string;
      fileName: string;
      kind: 'image' | 'video';
    }> = [];
    for (const file of files) {
      const saved = await backend.saveMediaAsset(
        selectedItem.categoryName,
        file,
        file.name
      );
      results.push({
        relativePath: saved.relativePath,
        fileName: saved.fileName,
        kind: saved.kind,
      });
    }
    const updatedMedia = await backend.listCategoryMedia(
      selectedItem.categoryName
    );
    setCategoryMedia(updatedMedia);
    return results;
  };

  const handleDeleteMediaAsset = async (relativePath: string) => {
    if (!backend || !selectedItem) return;
    await backend.deleteMediaAsset(selectedItem.categoryName, relativePath);
    const updatedMedia = await backend.listCategoryMedia(
      selectedItem.categoryName
    );
    setCategoryMedia(updatedMedia);

    const escapedPath = relativePath.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const refRegex = new RegExp(
      `\\r?\\n?!\\[[^\\]]*\\]\\((?:\\.\\/)?${escapedPath}\\)\\r?\\n?`,
      'g'
    );
    if (refRegex.test(selectedItem.body)) {
      const nextBody = selectedItem.body
        .replace(refRegex, '\n')
        .replace(/\n{3,}/g, '\n\n')
        .replace(/^\n+|\n+$/g, '');
      handleUpdateDraft({ body: nextBody });
    }

    const fileLabel = relativePath.replace(/^assets\//, '');
    setPanelStatusMsg(`MEDIA DELETED: ${fileLabel}`);
  };

  const importStandaloneFiles = async (
    files: File[],
    targetCategoryOverride?: string
  ) => {
    if (!backend || files.length === 0) return;
    const textFiles = files.filter((f) => isSupportedTextFile(f));
    if (textFiles.length === 0) {
      setPanelStatusMsg('UNSUPPORTED FILE TYPE');
      return;
    }

    await flushPendingSave();
    const targetCategory =
      targetCategoryOverride ||
      selectedCategory ||
      categories[0]?.name ||
      '未整理';
    if (!categories.some((c) => c.name === targetCategory)) {
      await backend.createCategory(targetCategory);
    }

    let lastSaved: WorkspaceItem | null = null;
    for (const file of textFiles) {
      const rawText = await readTextFileSmart(file);
      const ext = getExtension(file.name) ?? 'txt';
      const safeName =
        ext === 'html'
          ? sanitizeHtmlFileName(file.name)
          : sanitizeFileName(file.name, ext);
      const parsed = parseFileContent(safeName, rawText, file.lastModified);
      const draft: WorkspaceItem = {
        id: `${targetCategory}/${safeName}`,
        categoryName: targetCategory,
        ...parsed,
      };
      lastSaved = await backend.saveItem(targetCategory, draft);
    }

    await refreshWorkspace(backend, targetCategory);
    if (lastSaved) {
      setSelectedItemId(lastSaved.id);
      setPanelStatusMsg(
        textFiles.length === 1
          ? `IMPORTED: ${lastSaved.fileName}`
          : `IMPORTED: ${textFiles.length} FILES -> ${targetCategory}`
      );
    }
  };

  const importDroppedToCategory = async (
    categoryName: string | undefined,
    payload: DroppedPayload
  ) => {
    if (!backend) return;
    if (payload.folders.length === 0) {
      if (payload.looseFiles.length > 0) {
        await importStandaloneFiles(payload.looseFiles, categoryName);
      }
      return;
    }

    await flushPendingSave();
    const existingCats = await backend.listCategories();
    const ensuredSet = new Set(existingCats.map((c) => c.name));
    const currentOrder = orderedCategories.map((c) => c.name);
    const newlyOrdered: string[] = [];

    const ensureCat = async (rawPath: string): Promise<string | null> => {
      const normalized = normalizeCategoryPath(rawPath);
      if (!normalized) return null;
      if (!ensuredSet.has(normalized)) {
        await backend.createCategory(normalized);
        for (const anc of getCategoryAncestorPaths(normalized)) {
          if (!ensuredSet.has(anc)) {
            ensuredSet.add(anc);
            if (!currentOrder.includes(anc) && !newlyOrdered.includes(anc)) {
              newlyOrdered.push(anc);
            }
          }
        }
        ensuredSet.add(normalized);
        if (!currentOrder.includes(normalized) && !newlyOrdered.includes(normalized)) {
          newlyOrdered.push(normalized);
        }
      }
      return normalized;
    };

    let firstTargetCategory: string | null = null;
    let firstSavedItem: WorkspaceItem | null = null;
    let importedFileCount = 0;
    let importedFolderCount = 0;
    let importedMediaCount = 0;

    const normalizedDropParent = categoryName
      ? normalizeCategoryPath(categoryName)
      : '';

    for (const folderTree of payload.folders) {
      const targetFolderPath = normalizedDropParent
        ? `${normalizedDropParent}/${folderTree.folderName}`
        : folderTree.folderName;
      const rootCat = await ensureCat(targetFolderPath);
      if (!rootCat) continue;
      importedFolderCount += 1;
      if (!firstTargetCategory) {
        firstTargetCategory = rootCat;
      }

      for (const subParts of folderTree.subCategoryPaths) {
        await ensureCat([rootCat, ...subParts].join('/'));
      }

      for (const entry of folderTree.files) {
        const targetCat =
          entry.subCategoryParts.length > 0
            ? await ensureCat([rootCat, ...entry.subCategoryParts].join('/'))
            : rootCat;
        if (!targetCat) continue;

        if (entry.isInAssetsDir && entry.assetsRelativePath) {
          if (isImagePath(entry.file.name) || isVideoPath(entry.file.name)) {
            await backend.importMediaAssetExact(
              targetCat,
              entry.assetsRelativePath,
              entry.file
            );
            importedMediaCount += 1;
          }
          continue;
        }

        if (isSupportedTextFile(entry.file)) {
          const rawText = await readTextFileSmart(entry.file);
          const ext = getExtension(entry.file.name) ?? 'txt';
          const safeName =
            ext === 'html'
              ? sanitizeHtmlFileName(entry.file.name)
              : sanitizeFileName(entry.file.name, ext);
          const parsed = parseFileContent(
            safeName,
            rawText,
            entry.file.lastModified
          );
          const draft: WorkspaceItem = {
            id: `${targetCat}/${safeName}`,
            categoryName: targetCat,
            ...parsed,
          };
          const saved = await backend.saveItem(targetCat, draft);
          importedFileCount += 1;
          if (!firstSavedItem && targetCat === firstTargetCategory) {
            firstSavedItem = saved;
          } else if (!firstSavedItem) {
            firstSavedItem = saved;
          }
        }
      }
    }

    if (payload.looseFiles.length > 0) {
      const looseTextFiles = payload.looseFiles.filter((f) =>
        isSupportedTextFile(f)
      );
      if (looseTextFiles.length > 0) {
        const looseTarget =
          (await ensureCat(
            categoryName ||
              firstTargetCategory ||
              selectedCategory ||
              categories[0]?.name ||
              '未整理'
          )) ?? '未整理';
        for (const file of looseTextFiles) {
          const rawText = await readTextFileSmart(file);
          const ext = getExtension(file.name) ?? 'txt';
          const safeName =
            ext === 'html'
              ? sanitizeHtmlFileName(file.name)
              : sanitizeFileName(file.name, ext);
          const parsed = parseFileContent(safeName, rawText, file.lastModified);
          const draft: WorkspaceItem = {
            id: `${looseTarget}/${safeName}`,
            categoryName: looseTarget,
            ...parsed,
          };
          const saved = await backend.saveItem(looseTarget, draft);
          importedFileCount += 1;
          if (!firstSavedItem) firstSavedItem = saved;
        }
      }
    }

    if (newlyOrdered.length > 0) {
      await updateCategoryOrderList(
        flattenCategoryTreeByParent([...currentOrder, ...newlyOrdered])
      );
    }

    const focusCategory = firstSavedItem?.categoryName ?? firstTargetCategory;
    await refreshWorkspace(backend, focusCategory);
    if (firstSavedItem) {
      setSelectedItemId(firstSavedItem.id);
    }

    if (importedFolderCount > 0) {
      const mediaPart =
        importedMediaCount > 0 ? ` / ${importedMediaCount} MEDIA` : '';
      setPanelStatusMsg(
        `IMPORTED: ${importedFolderCount} FOLDER(S) / ${importedFileCount} FILE(S)${mediaPart}`
      );
    }
  };

  const handleOpenStandaloneFile = () => {
    openStandaloneInputRef.current?.click();
  };

  const showOverwriteFeedback = useCallback(
    (fileName: string, isError = false) => {
      if (overwriteTimerRef.current !== null) {
        window.clearTimeout(overwriteTimerRef.current);
      }
      setOverwriteNotice((prev) => ({
        seq: (prev?.seq ?? 0) + 1,
        fileName,
        isError,
      }));
      overwriteTimerRef.current = window.setTimeout(() => {
        setOverwriteNotice(null);
        overwriteTimerRef.current = null;
      }, isError ? 2800 : 2200);
    },
    []
  );

  useEffect(() => {
    return () => {
      if (overwriteTimerRef.current !== null) {
        window.clearTimeout(overwriteTimerRef.current);
      }
    };
  }, []);

  const handleOverwriteSave = useCallback(async () => {
    if (!selectedItem || !backend) return;
    const flushed = await flushPendingSave();
    if (flushed && 'error' in flushed) {
      showOverwriteFeedback(selectedItem.fileName, true);
      return;
    }

    const targetItem =
      flushed && 'saved' in flushed ? flushed.saved : selectedItem;
    const fallbackTitle =
      targetItem.extension === 'html'
        ? stripExtension(targetItem.fileName) || '無題'
        : '無題';
    const itemToSave: WorkspaceItem = {
      ...targetItem,
      title: targetItem.title.trim() || fallbackTitle,
    };

    try {
      const saved = await backend.saveItem(
        targetItem.categoryName,
        itemToSave,
        targetItem.fileName
      );
      const nextUiItem: WorkspaceItem =
        targetItem.title.trim() === ''
          ? { ...saved, title: targetItem.title }
          : saved;
      setItems((prev) =>
        prev.map((it) => (it.id === saved.id ? nextUiItem : it))
      );
      setItemsByCategory((prev) => {
        const catList = prev[saved.categoryName];
        if (!catList) return prev;
        return {
          ...prev,
          [saved.categoryName]: catList.map((it) =>
            it.id === saved.id ? nextUiItem : it
          ),
        };
      });
      setPanelStatusMsg(`OVERWRITTEN: ${saved.fileName}`);
      showOverwriteFeedback(saved.fileName, false);
    } catch {
      setPanelStatusMsg('SAVE ERROR');
      showOverwriteFeedback(targetItem.fileName, true);
    }
  }, [backend, flushPendingSave, selectedItem, showOverwriteFeedback]);

  const handleSaveAs = async () => {
    if (!selectedItem) return;
    const defaultExt: SupportedExtension = 'txt';
    setSaveAsExt(defaultExt);
    setSaveAsTimestamp(true);
    setSaveAsFileName(
      buildSaveAsFileName(selectedItem.title, defaultExt, true)
    );
    setShowSaveAsModal(true);
  };

  const handleConfirmSaveAs = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedItem) return;

    // Plain .txt exports clean Square Editor / Log Viewer compatible UTF-8 text; .md and .json preserve structured format
    const contentToExport =
      saveAsExt === 'txt'
        ? selectedItem.body
        : serializeFileContent(
            saveAsExt,
            selectedItem.title,
            selectedItem.status,
            selectedItem.body,
            Date.now()
          );

    const finalName =
      saveAsFileName.trim() ||
      buildSaveAsFileName(selectedItem.title, saveAsExt, saveAsTimestamp);

    setShowSaveAsModal(false);

    const pickerFn = (
      window as unknown as {
        showSaveFilePicker?: (opts: {
          suggestedName: string;
        }) => Promise<{
          createWritable: () => Promise<{
            write: (data: string) => Promise<void>;
            close: () => Promise<void>;
          }>;
        }>;
      }
    ).showSaveFilePicker;

    if (typeof pickerFn === 'function') {
      try {
        const handle = await pickerFn({ suggestedName: finalName });
        const writable = await handle.createWritable();
        await writable.write(contentToExport);
        await writable.close();
        setPanelStatusMsg(`SAVED AS: ${finalName}`);
        return;
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
      }
    }

    const blob = new Blob([contentToExport], {
      type: 'text/plain;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = finalName;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    setPanelStatusMsg(`EXPORTED: ${finalName}`);
  };

  const handleExportBackup = async () => {
    if (!backend || backupBusy !== 'idle') return;
    setBackupBusy('exporting');
    setFsaNotice(null);
    try {
      await flushPendingSave();
      const { exportWorkspaceBackup } = await import('./lib/backup');
      const payload = await exportWorkspaceBackup(
        backend,
        manualOrderMap,
        itemMarksMap,
        orderedCategories.map((c) => c.name)
      );
      const jsonText = JSON.stringify(payload, null, 2);

      const now = new Date();
      const yyyy = now.getFullYear();
      const mm = String(now.getMonth() + 1).padStart(2, '0');
      const dd = String(now.getDate()).padStart(2, '0');
      const hh = String(now.getHours()).padStart(2, '0');
      const min = String(now.getMinutes()).padStart(2, '0');
      const fileName = `SOLID_STOCK_BOARD_BACKUP_${yyyy}${mm}${dd}_${hh}${min}.json`;

      const pickerFn = (
        window as unknown as {
          showSaveFilePicker?: (opts: {
            suggestedName: string;
          }) => Promise<{
            createWritable: () => Promise<{
              write: (data: string) => Promise<void>;
              close: () => Promise<void>;
            }>;
          }>;
        }
      ).showSaveFilePicker;

      if (typeof pickerFn === 'function') {
        try {
          const handle = await pickerFn({ suggestedName: fileName });
          const writable = await handle.createWritable();
          await writable.write(jsonText);
          await writable.close();
          setPanelStatusMsg(
            `BACKUP EXPORTED: ${payload.items.length} ITEMS, ${payload.media.length} MEDIA`
          );
          return;
        } catch (err) {
          if (err instanceof DOMException && err.name === 'AbortError') return;
        }
      }

      const blob = new Blob([jsonText], {
        type: 'application/json;charset=utf-8',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      setPanelStatusMsg(
        `BACKUP EXPORTED: ${payload.items.length} ITEMS, ${payload.media.length} MEDIA`
      );
    } catch (err) {
      setFsaNotice({
        type: 'error',
        message:
          err instanceof Error ? err.message : 'Backup export failed.',
      });
      setPanelStatusMsg('BACKUP EXPORT ERROR');
    } finally {
      setBackupBusy('idle');
    }
  };

  const handleTriggerImportBackup = () => {
    if (!backend || backupBusy !== 'idle') return;
    backupInputRef.current?.click();
  };

  const handleBackupFileSelected = async (file: File) => {
    if (!backend) return;
    setBackupBusy('comparing');
    setFsaNotice(null);
    try {
      await flushPendingSave();
      const [rawText, { parseWorkspaceBackup, analyzeBackupDiff }] =
        await Promise.all([
          readTextFileSmart(file),
          import('./lib/backup'),
        ]);
      const payload = parseWorkspaceBackup(rawText);
      const report = await analyzeBackupDiff(backend, payload);
      setBackupDiffReport(report);
      setPanelStatusMsg(
        `COMPARE: +${report.counts.missingItems} ITEMS, ${report.counts.conflictItems} DIFF`
      );
    } catch (err) {
      setFsaNotice({
        type: 'error',
        message:
          err instanceof Error
            ? err.message
            : 'Failed to analyze backup file.',
      });
      setPanelStatusMsg('BACKUP PARSE ERROR');
    } finally {
      setBackupBusy('idle');
    }
  };

  const handleExecuteBackupImport = async (options: {
    selectedItemKeys: Set<string>;
    selectedMediaKeys: Set<string>;
    createEmptyMissingCategories: boolean;
  }) => {
    if (!backend || !backupDiffReport) return;
    setBackupImporting(true);
    try {
      const { applyBackupImport } = await import('./lib/backup');
      const result = await applyBackupImport(
        backend,
        backupDiffReport,
        options.selectedItemKeys,
        options.selectedMediaKeys,
        options.createEmptyMissingCategories
      );

      const importedCategoryOrder = backupDiffReport.payload.categoryOrder;
      if (Array.isArray(importedCategoryOrder) && importedCategoryOrder.length > 0) {
        const currentOrder = orderedCategories.map((c) => c.name);
        const existingSet = new Set(currentOrder);
        const additions = importedCategoryOrder.filter((n) => !existingSet.has(n));
        if (additions.length > 0) {
          await updateCategoryOrderList([...currentOrder, ...additions]);
        }
      }

      const importedOrderMap =
        backupDiffReport.payload.manualOrderByCategory ?? {};
      for (const [catName, orderList] of Object.entries(importedOrderMap)) {
        if (!Array.isArray(orderList) || orderList.length === 0) continue;
        const key = getOrderKey(catName);
        const existingOrder = manualOrderMap[key] ?? [];
        const existingSet = new Set(existingOrder);
        const additions = orderList.filter((fn) => !existingSet.has(fn));
        if (additions.length > 0) {
          updateCategoryManualOrder(catName, [...existingOrder, ...additions]);
        }
      }

      const importedMarks = backupDiffReport.payload.itemMarksByKey ?? {};
      if (Object.keys(importedMarks).length > 0) {
        setItemMarksMap((prev) => {
          const next = { ...prev };
          let changed = false;
          for (const itemKey of options.selectedItemKeys) {
            const incomingMark = importedMarks[itemKey];
            if (incomingMark && VALID_MARK_IDS.has(incomingMark)) {
              const slashIdx = itemKey.lastIndexOf('/');
              if (slashIdx > 0) {
                const catName = itemKey.slice(0, slashIdx);
                const fName = itemKey.slice(slashIdx + 1);
                const fullKey = getItemMarkKey(catName, fName);
                if (!next[fullKey] || options.selectedItemKeys.has(itemKey)) {
                  next[fullKey] = incomingMark;
                  changed = true;
                }
              }
            }
          }
          if (!changed) return prev;
          kvSet(ITEM_MARKS_STORAGE_KEY, JSON.stringify(next));
          return next;
        });
      }

      await refreshWorkspace(backend, selectedCategory);
      setBackupDiffReport(null);
      setPanelStatusMsg(
        `MERGED: +${result.addedItems} ITEMS, +${result.addedMedia} MEDIA, ${result.overwrittenItems} UPDATED`
      );
    } catch (err) {
      setFsaNotice({
        type: 'error',
        message:
          err instanceof Error ? err.message : 'Backup import failed.',
      });
      setPanelStatusMsg('BACKUP IMPORT ERROR');
    } finally {
      setBackupImporting(false);
    }
  };

  const openNewItemModal = () => {
    setNewTitle('');
    setNewExt('md');
    setNewTargetCategory(selectedCategory || categories[0]?.name || '');
    setShowNewModal(true);
  };

  const handleConfirmCreateItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!backend || isCreatingItemRef.current) return;
    isCreatingItemRef.current = true;
    try {
      await flushPendingSave('explicit');

      let targetCategory = newTargetCategory.trim();
      if (!targetCategory) {
        targetCategory = '未整理';
        await backend.createCategory(targetCategory);
      }

      const existingOnDisk = await backend.listItems(targetCategory);
      const existingInCache = itemsByCategoryRef.current[targetCategory] ?? [];
      const existingNamesLower = new Set<string>();
      for (const it of [...existingOnDisk, ...existingInCache]) {
        existingNamesLower.add(it.fileName.toLowerCase());
      }
      for (const it of items) {
        if (it.categoryName === targetCategory) {
          existingNamesLower.add(it.fileName.toLowerCase());
        }
      }

      const hasCustomTitle = newTitle.trim().length > 0;
      const defaultTitle =
        settings.lang === 'en' ? 'New Idea' : '新規アイデア';
      const title = newTitle.trim() || defaultTitle;
      const fileName = resolveUniqueNewFileName(
        title,
        newExt,
        existingNamesLower
      );
      const escapedTitle = title
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
      const initialBody =
        newExt === 'md'
          ? hasCustomTitle
            ? `# ${title}\n\n- [ ] \n`
            : ''
          : newExt === 'html'
          ? `<!DOCTYPE html>\n<html lang="${settings.lang === 'en' ? 'en' : 'ja'}">\n<head>\n  <meta charset="UTF-8" />\n  <title>${escapedTitle}</title>\n</head>\n<body>\n  ${hasCustomTitle ? `<h1>${escapedTitle}</h1>\n  ` : ''}<p></p>\n</body>\n</html>\n`
          : newExt === 'json'
          ? JSON.stringify(
              {
                title,
                status: '未着手',
                content: '',
              },
              null,
              2
            )
          : hasCustomTitle
          ? `${title}\n\n`
          : '';

      const draft: WorkspaceItem = {
        id: `${targetCategory}/${fileName}`,
        categoryName: targetCategory,
        fileName,
        extension: newExt,
        title,
        status: '未着手',
        body: initialBody,
        rawContent: initialBody,
        previewText: extractPreviewText(initialBody, newExt),
        updatedAt: Date.now(),
      };

      const saved = await backend.saveItem(targetCategory, draft);
      setShowNewModal(false);
      setLastRenamedIdPair(null);
      if (hasCustomTitle) {
        manualTitleItemIdsRef.current.add(saved.id);
      } else {
        manualTitleItemIdsRef.current.delete(saved.id);
      }

      const cats = await backend.listCategories();
      setCategories(cats);
      selectedCategoryRef.current = targetCategory;
      setSelectedCategory(targetCategory);
      const loadedItems = await backend.listItems(targetCategory);
      const loadedMedia = await backend.listCategoryMedia(targetCategory);
      setItems(loadedItems);
      setItemsByCategory((prev) => ({ ...prev, [targetCategory]: loadedItems }));
      setCategoryMedia(loadedMedia);
      setSelectedShortcutId(null);
      setSelectedItemId(saved.id);
      setViewMode('edit');
      if (newExt === 'md') {
        handleUpdateSettings({ mdEditMode: 'source' });
      }
      window.requestAnimationFrame(() => {
        window.requestAnimationFrame(() => {
          editorRef.current?.focusBody();
        });
      });
      setPanelStatusMsg(`CREATED: ${saved.fileName}`);
    } finally {
      isCreatingItemRef.current = false;
    }
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        if (selectedItem) {
          void handleOverwriteSave();
        } else {
          void flushPendingSave();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [flushPendingSave, handleOverwriteSave, selectedItem]);

  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const handleToggleFullscreen = async () => {
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch {
      setPanelStatusMsg('FULLSCREEN RESTRICTED');
    }
  };

  const handleReloadApp = async () => {
    if (isReloading) return;
    setIsReloading(true);
    try {
      const saveResult = await flushPendingSave();
      if (saveResult && 'error' in saveResult) {
        setIsReloading(false);
        return;
      }
    } catch {
      setIsReloading(false);
      return;
    }
    window.location.reload();
  };

  const sortItemsList = useCallback(
    (list: WorkspaceItem[], mode: SortOption, categoryName: string | null) => {
      const rankMap = new Map<string, number>();
      if (mode === 'manual') {
        const key = getOrderKey(categoryName);
        const savedOrder = manualOrderMap[key] ?? [];
        savedOrder.forEach((fn, idx) => rankMap.set(fn, idx));
      }

      return [...list].sort((a, b) => {
        const aPin = getItemMark(a) === 'pin' ? 0 : 1;
        const bPin = getItemMark(b) === 'pin' ? 0 : 1;
        if (aPin !== bPin) return aPin - bPin;

        if (mode === 'manual') {
          const ra = rankMap.get(a.fileName);
          const rb = rankMap.get(b.fileName);
          if (ra !== undefined && rb !== undefined) return ra - rb;
          if (ra === undefined && rb !== undefined) return -1;
          if (ra !== undefined && rb === undefined) return 1;
          return compareWorkspaceItemsByName(a, b);
        }
        if (mode === 'title_asc') {
          return compareWorkspaceItemsByName(a, b);
        }
        if (mode === 'title_desc') {
          return compareWorkspaceItemsByName(b, a);
        }
        if (mode === 'updated_desc') {
          return (
            b.updatedAt - a.updatedAt || compareWorkspaceItemsByName(a, b)
          );
        }
        if (mode === 'updated_asc') {
          return (
            a.updatedAt - b.updatedAt || compareWorkspaceItemsByName(a, b)
          );
        }
        return (
          STATUS_RANK[a.status] - STATUS_RANK[b.status] ||
          compareWorkspaceItemsByName(a, b)
        );
      });
    },
    [getItemMark, getOrderKey, manualOrderMap]
  );
  sortItemsListRef.current = sortItemsList;

  const sortEntriesList = useCallback(
    (list: ItemListEntry[], mode: SortOption, categoryName: string | null) => {
      const rankMap = new Map<string, number>();
      if (mode === 'manual') {
        const key = getOrderKey(categoryName);
        const savedOrder = manualOrderMap[key] ?? [];
        savedOrder.forEach((token, idx) => rankMap.set(token, idx));
      }

      return [...list].sort((a, b) => {
        const aPin =
          !a.isBrokenShortcut && getItemMark(a.item) === 'pin' ? 0 : 1;
        const bPin =
          !b.isBrokenShortcut && getItemMark(b.item) === 'pin' ? 0 : 1;
        if (aPin !== bPin) return aPin - bPin;

        if (mode === 'manual') {
          const ra = rankMap.get(a.orderToken);
          const rb = rankMap.get(b.orderToken);
          if (ra !== undefined && rb !== undefined) return ra - rb;
          if (ra === undefined && rb !== undefined) return -1;
          if (ra !== undefined && rb === undefined) return 1;
          return compareWorkspaceItemsByName(a.item, b.item);
        }
        if (mode === 'title_asc') {
          return compareWorkspaceItemsByName(a.item, b.item);
        }
        if (mode === 'title_desc') {
          return compareWorkspaceItemsByName(b.item, a.item);
        }
        if (mode === 'updated_desc') {
          return (
            b.item.updatedAt - a.item.updatedAt ||
            compareWorkspaceItemsByName(a.item, b.item)
          );
        }
        if (mode === 'updated_asc') {
          return (
            a.item.updatedAt - b.item.updatedAt ||
            compareWorkspaceItemsByName(a.item, b.item)
          );
        }
        return (
          STATUS_RANK[a.item.status] - STATUS_RANK[b.item.status] ||
          compareWorkspaceItemsByName(a.item, b.item)
        );
      });
    },
    [getItemMark, getOrderKey, manualOrderMap]
  );

  const buildCategoryEntries = useCallback(
    (categoryName: string, realItems: WorkspaceItem[]): ItemListEntry[] => {
      const result: ItemListEntry[] = realItems.map((item) => ({
        listKey: item.id,
        orderToken: item.fileName,
        item,
      }));
      const catShortcuts = activeShortcuts.filter(
        (s) => s.categoryName === categoryName
      );
      for (const sc of catShortcuts) {
        const srcList = itemsByCategory[sc.sourceCategoryName];
        const srcCatExists = categories.some(
          (c) => c.name === sc.sourceCategoryName
        );
        const targetItem = srcList?.find(
          (it) => it.fileName === sc.sourceFileName
        );
        if (targetItem) {
          result.push({
            listKey: `shortcut::${sc.id}`,
            orderToken: `@shortcut::${sc.id}`,
            item: targetItem,
            shortcut: sc,
          });
        } else if (!srcCatExists || srcList !== undefined) {
          const ext = getExtension(sc.sourceFileName) ?? 'md';
          const fallbackTitle = stripExtension(sc.sourceFileName) || sc.sourceFileName;
          result.push({
            listKey: `shortcut::${sc.id}`,
            orderToken: `@shortcut::${sc.id}`,
            item: {
              id: `${sc.sourceCategoryName}/${sc.sourceFileName}`,
              categoryName: sc.sourceCategoryName,
              fileName: sc.sourceFileName,
              extension: ext,
              title: fallbackTitle,
              status: '未着手',
              body: '',
              rawContent: '',
              previewText: '',
              updatedAt: sc.createdAt,
            },
            shortcut: sc,
            isBrokenShortcut: true,
          });
        }
      }
      return result;
    },
    [activeShortcuts, categories, itemsByCategory]
  );

  const matchCountByCategory = useMemo(() => {
    const q = searchQuery.trim();
    if (!q) return undefined;
    const counts: Record<string, number> = {};
    for (const cat of orderedCategories) {
      const catItems =
        cat.name === selectedCategory ? items : itemsByCategory[cat.name] ?? [];
      let hitCount = 0;
      for (const it of catItems) {
        if (statusFilter !== 'すべて' && it.status !== statusFilter) continue;
        if (itemMatchesSearch(it, q)) hitCount += 1;
      }
      counts[cat.name] = hitCount;
    }
    return counts;
  }, [
    orderedCategories,
    selectedCategory,
    items,
    itemsByCategory,
    searchQuery,
    statusFilter,
  ]);

  const filteredAndSortedEntries = useMemo<ItemListEntry[]>(() => {
    const q = searchQuery.trim();
    if (isGlobalSearch) {
      const seenIds = new Set<string>();
      if (sortOption === 'manual') {
        const result: WorkspaceItem[] = [];
        for (const cat of orderedCategories) {
          const catItems =
            cat.name === selectedCategory
              ? items
              : itemsByCategory[cat.name] ?? [];
          const catMatches = catItems.filter((item) => {
            if (seenIds.has(item.id)) return false;
            if (statusFilter !== 'すべて' && item.status !== statusFilter) {
              return false;
            }
            if (itemMatchesSearch(item, q)) {
              seenIds.add(item.id);
              return true;
            }
            return false;
          });
          result.push(...sortItemsList(catMatches, 'manual', cat.name));
        }
        return result.map((item) => ({
          listKey: item.id,
          orderToken: item.fileName,
          item,
        }));
      }

      const allMatches: WorkspaceItem[] = [];
      for (const cat of orderedCategories) {
        const catItems =
          cat.name === selectedCategory
            ? items
            : itemsByCategory[cat.name] ?? [];
        for (const item of catItems) {
          if (seenIds.has(item.id)) continue;
          if (statusFilter !== 'すべて' && item.status !== statusFilter) {
            continue;
          }
          if (itemMatchesSearch(item, q)) {
            seenIds.add(item.id);
            allMatches.push(item);
          }
        }
      }
      return sortItemsList(allMatches, sortOption, null).map((item) => ({
        listKey: item.id,
        orderToken: item.fileName,
        item,
      }));
    }

    if (!selectedCategory) return [];
    const combined = buildCategoryEntries(selectedCategory, items);
    const filtered = combined.filter((entry) => {
      if (entry.isBrokenShortcut) {
        if (statusFilter !== 'すべて') return false;
        if (!q) return true;
        return (
          entry.item.title.toLowerCase().includes(q.toLowerCase()) ||
          entry.item.fileName.toLowerCase().includes(q.toLowerCase())
        );
      }
      if (statusFilter !== 'すべて' && entry.item.status !== statusFilter) {
        return false;
      }
      if (!q) return true;
      return itemMatchesSearch(entry.item, q);
    });

    return sortEntriesList(filtered, sortOption, selectedCategory);
  }, [
    isGlobalSearch,
    orderedCategories,
    items,
    itemsByCategory,
    searchQuery,
    statusFilter,
    sortOption,
    selectedCategory,
    sortItemsList,
    sortEntriesList,
    buildCategoryEntries,
  ]);

  const prevSearchFilterRef = useRef<{
    q: string;
    scope: 'all' | 'category';
    status: ItemStatus | 'すべて';
  }>({
    q: searchQuery.trim(),
    scope: searchScope,
    status: statusFilter,
  });

  useEffect(() => {
    const q = searchQuery.trim();
    const prev = prevSearchFilterRef.current;
    if (
      prev.q === q &&
      prev.scope === searchScope &&
      prev.status === statusFilter
    ) {
      return;
    }
    prevSearchFilterRef.current = {
      q,
      scope: searchScope,
      status: statusFilter,
    };

    const isCurrentSelectionVisible = selectedShortcutId
      ? !isGlobalSearch &&
        filteredAndSortedEntries.some(
          (e) => e.shortcut?.id === selectedShortcutId
        )
      : Boolean(
          selectedItemId &&
            filteredAndSortedEntries.some(
              (e) => !e.shortcut && e.item.id === selectedItemId
            )
        );

    if (q.length > 0 || statusFilter !== 'すべて') {
      const currentCatEntries = sortEntriesList(
        (selectedCategory ? buildCategoryEntries(selectedCategory, items) : []).filter(
          (entry) => {
            if (entry.isBrokenShortcut) return false;
            if (statusFilter !== 'すべて' && entry.item.status !== statusFilter) {
              return false;
            }
            if (!q) return true;
            return itemMatchesSearch(entry.item, q);
          }
        ),
        sortOption,
        selectedCategory
      );

      if (
        (selectedShortcutId &&
          currentCatEntries.some((e) => e.shortcut?.id === selectedShortcutId)) ||
        (!selectedShortcutId &&
          selectedItemId &&
          currentCatEntries.some(
            (e) => !e.shortcut && e.item.id === selectedItemId
          ))
      ) {
        return;
      }

      if (searchScope === 'category') {
        const first = currentCatEntries[0];
        if (first?.shortcut) {
          setSelectedShortcutId(first.shortcut.id);
          setSelectedItemId(first.item.id);
        } else {
          setSelectedShortcutId(null);
          setSelectedItemId(first?.item.id ?? null);
        }
        return;
      }

      if (currentCatEntries.length > 0) {
        const first = currentCatEntries[0];
        if (first.shortcut) {
          setSelectedShortcutId(first.shortcut.id);
          setSelectedItemId(first.item.id);
        } else {
          setSelectedShortcutId(null);
          setSelectedItemId(first.item.id);
        }
        return;
      }

      if (filteredAndSortedEntries.length > 0) {
        setSelectedShortcutId(null);
        void handleSelectItemRef.current(filteredAndSortedEntries[0].item);
      } else {
        setSelectedShortcutId(null);
        setSelectedItemId(null);
      }
      return;
    }

    if (!isCurrentSelectionVisible && filteredAndSortedEntries.length > 0) {
      const firstValid =
        filteredAndSortedEntries.find((e) => !e.isBrokenShortcut) ??
        filteredAndSortedEntries[0];
      if (firstValid.shortcut && !firstValid.isBrokenShortcut) {
        setSelectedShortcutId(firstValid.shortcut.id);
        setSelectedItemId(firstValid.item.id);
      } else if (!firstValid.isBrokenShortcut) {
        setSelectedShortcutId(null);
        setSelectedItemId(firstValid.item.id);
      }
    }
  }, [
    searchQuery,
    searchScope,
    statusFilter,
    isGlobalSearch,
    items,
    selectedCategory,
    selectedItemId,
    selectedShortcutId,
    sortOption,
    sortEntriesList,
    buildCategoryEntries,
    filteredAndSortedEntries,
  ]);

  const handleToggleCheckItem = useCallback(
    (entryKey: string, shiftKey: boolean) => {
      setCheckedItemIds((prev) => {
        if (shiftKey && lastCheckedIdRef.current) {
          const visibleKeys = filteredAndSortedEntries.map((e) => e.listKey);
          const startIdx = visibleKeys.indexOf(lastCheckedIdRef.current);
          const endIdx = visibleKeys.indexOf(entryKey);
          if (startIdx !== -1 && endIdx !== -1) {
            const [lo, hi] =
              startIdx < endIdx ? [startIdx, endIdx] : [endIdx, startIdx];
            const rangeKeys = visibleKeys.slice(lo, hi + 1);
            const merged = new Set(prev);
            for (const rk of rangeKeys) merged.add(rk);
            lastCheckedIdRef.current = entryKey;
            return Array.from(merged);
          }
        }

        lastCheckedIdRef.current = entryKey;
        if (prev.includes(entryKey)) {
          return prev.filter((k) => k !== entryKey);
        }
        return [...prev, entryKey];
      });
    },
    [filteredAndSortedEntries]
  );

  const handleToggleCheckAll = useCallback(() => {
    const visibleKeys = filteredAndSortedEntries.map((e) => e.listKey);
    if (visibleKeys.length === 0) return;
    setCheckedItemIds((prev) => {
      const prevSet = new Set(prev);
      const allSelected = visibleKeys.every((k) => prevSet.has(k));
      if (allSelected) {
        const visibleSet = new Set(visibleKeys);
        return prev.filter((k) => !visibleSet.has(k));
      }
      const merged = new Set(prev);
      for (const k of visibleKeys) merged.add(k);
      return Array.from(merged);
    });
  }, [filteredAndSortedEntries]);

  const handleMoveItems = useCallback(
    (direction: MoveDirection) => {
      if (!selectedCategory) return;
      const allCatEntries = buildCategoryEntries(selectedCategory, items);
      if (allCatEntries.length <= 1) return;

      const visibleKeys = filteredAndSortedEntries.map((e) => e.listKey);
      const visibleSet = new Set(visibleKeys);
      const checkedVisible = checkedItemIds.filter((k) => visibleSet.has(k));
      const activeKey = selectedShortcutId
        ? `shortcut::${selectedShortcutId}`
        : selectedItemId;
      const targetKeys =
        checkedVisible.length > 0
          ? checkedVisible
          : activeKey && visibleSet.has(activeKey)
          ? [activeKey]
          : [];

      if (targetKeys.length === 0) return;
      const targetSet = new Set(targetKeys);

      const fullOrdered = sortEntriesList(
        allCatEntries,
        sortOption,
        selectedCategory
      );
      const visibleOrdered = fullOrdered.filter((e) =>
        visibleSet.has(e.listKey)
      );

      const applyGroupMove = (group: ItemListEntry[]) => {
        const next = [...group];
        if (direction === 'up') {
          for (let i = 1; i < next.length; i++) {
            if (
              targetSet.has(next[i].listKey) &&
              !targetSet.has(next[i - 1].listKey)
            ) {
              const tmp = next[i - 1];
              next[i - 1] = next[i];
              next[i] = tmp;
            }
          }
        } else if (direction === 'down') {
          for (let i = next.length - 2; i >= 0; i--) {
            if (
              targetSet.has(next[i].listKey) &&
              !targetSet.has(next[i + 1].listKey)
            ) {
              const tmp = next[i + 1];
              next[i + 1] = next[i];
              next[i] = tmp;
            }
          }
        } else if (direction === 'top') {
          const picked = next.filter((e) => targetSet.has(e.listKey));
          const rest = next.filter((e) => !targetSet.has(e.listKey));
          return [...picked, ...rest];
        } else {
          const picked = next.filter((e) => targetSet.has(e.listKey));
          const rest = next.filter((e) => !targetSet.has(e.listKey));
          return [...rest, ...picked];
        }
        return next;
      };

      const pinnedVisible = visibleOrdered.filter(
        (e) => !e.isBrokenShortcut && getItemMark(e.item) === 'pin'
      );
      const unpinnedVisible = visibleOrdered.filter(
        (e) => e.isBrokenShortcut || getItemMark(e.item) !== 'pin'
      );
      const nextVisible = [
        ...applyGroupMove(pinnedVisible),
        ...applyGroupMove(unpinnedVisible),
      ];

      let vIdx = 0;
      const mergedFull = fullOrdered.map((e) =>
        visibleSet.has(e.listKey) ? nextVisible[vIdx++] : e
      );

      updateCategoryManualOrder(
        selectedCategory,
        mergedFull.map((e) => e.orderToken)
      );
      if (sortOption !== 'manual') {
        handleChangeSort('manual');
      }
      setPanelStatusMsg(`MOVED: ${direction.toUpperCase()}`);
    },
    [
      selectedCategory,
      buildCategoryEntries,
      items,
      filteredAndSortedEntries,
      checkedItemIds,
      selectedItemId,
      selectedShortcutId,
      sortEntriesList,
      sortOption,
      getItemMark,
      handleChangeSort,
      updateCategoryManualOrder,
    ]
  );

  const resolveMediaUrl = useCallback(
    async (categoryName: string, relativePath: string) => {
      if (!backend) return null;
      return backend.resolveMediaUrl(categoryName, relativePath);
    },
    [backend]
  );

  const handleHistoryChange = useCallback((undoable: boolean, redoable: boolean) => {
    setCanUndo(undoable);
    setCanRedo(redoable);
  }, []);

  const charCount = selectedItem ? selectedItem.body.length : 0;
  const lineCount = selectedItem
    ? selectedItem.body.split(/\r?\n/).length
    : 0;

  return (
    <div
      data-theme={settings.theme}
      className="flex h-screen w-screen flex-col overflow-hidden bg-[var(--bg-app)] p-1.5 text-[var(--text-primary)]"
    >
      <div className="flex flex-1 min-h-0 flex-col overflow-hidden border border-[var(--border-strong)] bg-[var(--bg-panel)]">
        {/* Hidden input for OPEN standalone file */}
        <input
          ref={openStandaloneInputRef}
          type="file"
          accept=".md,.txt,.json,.html,.htm,text/*"
          multiple
          className="hidden"
          onChange={(e) => {
            const files = Array.from(e.target.files || []);
            if (files.length > 0) void importStandaloneFiles(files);
            e.target.value = '';
          }}
        />

        {/* Hidden input for Backup JSON Compare & Import */}
        <input
          ref={backupInputRef}
          type="file"
          accept=".json,application/json"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) void handleBackupFileSelected(file);
            e.target.value = '';
          }}
        />

        {/* Header Bar */}
        <header className="flex h-14 shrink-0 items-center justify-between gap-4 border-b border-[var(--border-strong)] bg-[var(--bg-panel)] px-3.5">
          {/* Zone 1: Brand Mark + Borderless Wordmark + Subtitle */}
          <div className="flex min-w-0 items-center gap-2.5 shrink-0">
            <img
              src="./brand-mark.png"
              alt="SOLID STOCK BOARD"
              className={`h-8 w-8 shrink-0 object-contain ${
                settings.theme === 'black'
                  ? 'mix-blend-screen'
                  : 'invert mix-blend-multiply'
              }`}
            />
            <span className="text-[13px] font-bold tracking-[0.14em] text-[var(--text-primary)] whitespace-nowrap">
              SOLID STOCK BOARD
            </span>
            <span className="hidden lg:inline-block border-l border-[var(--border-main)] pl-2.5 font-mono-tabular text-[10px] font-medium tracking-[0.16em] text-[var(--text-muted)] whitespace-nowrap">
              IDEA &amp; CONTENT ARCHIVE
            </span>
          </div>

        {/* Zone 2: Search Bar + Scope Toggle (shifted toward right away from subtitle) */}
        <div className="ml-auto flex w-full min-w-[230px] max-w-[400px] items-center gap-1.5">
          <div className="relative min-w-0 flex-1">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-muted)]" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setPanelFindActive(false);
              }}
              placeholder={dict.searchPlaceholder}
              className="h-7 w-full border border-[var(--border-main)] bg-[var(--bg-input)] pl-8 pr-7 text-xs text-[var(--text-primary)] placeholder-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  setPanelFindActive(false);
                }}
                aria-label={dict.clearSearch}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
          <div className="flex h-7 shrink-0 items-center border border-[var(--border-main)] bg-[var(--bg-surface)]">
            <button
              type="button"
              onClick={() => setSearchScope('all')}
              title={dict.searchScopeAllTitle}
              aria-pressed={searchScope === 'all'}
              className={`flex h-full items-center px-2.5 text-[11px] font-semibold transition-colors whitespace-nowrap ${
                searchScope === 'all'
                  ? 'bg-[var(--btn-primary-bg)] text-[var(--btn-primary-text)]'
                  : 'text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
              }`}
            >
              {dict.searchScopeAll}
            </button>
            <button
              type="button"
              onClick={() => setSearchScope('category')}
              title={dict.searchScopeCategoryTitle}
              aria-pressed={searchScope === 'category'}
              className={`flex h-full items-center border-l border-[var(--border-main)] px-2.5 text-[11px] font-semibold transition-colors whitespace-nowrap ${
                searchScope === 'category'
                  ? 'bg-[var(--btn-primary-bg)] text-[var(--btn-primary-text)]'
                  : 'text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
              }`}
            >
              {dict.searchScopeCategory}
            </button>
          </div>
        </div>

        {/* Zone 3: SIZE + FONT + Whiteboard + Theme + Compact Actions + Open in New Tab + Fullscreen */}
        <div className="flex shrink-0 items-center gap-1.5">
          {/* Square Editor Style SIZE Slider */}
          <div className="hidden lg:flex h-7 items-center gap-2 border border-[var(--border-main)] bg-[var(--bg-surface)] px-2">
            <span className="font-mono-tabular text-[10px] font-semibold tracking-wider text-[var(--text-secondary)]">
              {dict.sizePrefix}
            </span>
            <input
              type="range"
              aria-label={dict.fontSizeAria}
              min={11}
              max={28}
              step={1}
              value={settings.fontSize}
              onChange={(e) =>
                handleUpdateSettings({ fontSize: Number(e.target.value) })
              }
              className="square-slider w-20"
            />
            <span className="w-9 text-right font-mono-tabular text-[11px] font-semibold text-[var(--text-primary)]">
              {settings.fontSize}PX
            </span>
          </div>

          {/* Square Editor Style FONT Selector */}
          <div className="hidden xl:flex h-7 items-center gap-1.5 border border-[var(--border-main)] bg-[var(--bg-surface)] px-2">
            <span className="font-mono-tabular text-[10px] font-semibold tracking-wider text-[var(--text-secondary)]">
              {dict.fontPrefix}:
            </span>
            <select
              aria-label={dict.fontPrefix}
              value={settings.fontFamily}
              onChange={(e) =>
                handleUpdateSettings({
                  fontFamily: e.target.value as EditorFontFamily,
                })
              }
              className="cursor-pointer bg-transparent font-mono-tabular text-[11px] font-semibold text-[var(--text-primary)] focus:outline-none"
            >
              <option value="sans" className="bg-[var(--bg-panel)] text-[var(--text-primary)]">
                {dict.fontSans}
              </option>
              <option value="mono" className="bg-[var(--bg-panel)] text-[var(--text-primary)]">
                {dict.fontMono}
              </option>
              <option value="serif" className="bg-[var(--bg-panel)] text-[var(--text-primary)]">
                {dict.fontSerif}
              </option>
              <option value="meiryo" className="bg-[var(--bg-panel)] text-[var(--text-primary)]">
                {dict.fontMeiryo}
              </option>
            </select>
          </div>

          {/* Fixed-Width Whiteboard Mode Quick Toggle */}
          <button
            type="button"
            onClick={() =>
              handleUpdateSettings({ whiteboardMode: !settings.whiteboardMode })
            }
            title={dict.whiteboardTitle}
            className={`flex h-7 w-20 shrink-0 items-center justify-center border px-1.5 font-mono-tabular text-[10px] font-semibold transition-colors whitespace-nowrap ${
              settings.whiteboardMode
                ? 'border-[var(--accent)] bg-[var(--accent)] text-white'
                : 'border-[var(--border-main)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]'
            }`}
          >
            {settings.whiteboardMode ? dict.whiteboardOn : dict.whiteboardOff}
          </button>

          {/* Fixed-Width Theme Toggle + Dropdown */}
          <div ref={themeMenuRef} className="relative flex items-center shrink-0">
            <div className="flex h-7 items-center border border-[var(--border-main)] bg-[var(--bg-surface)]">
              <button
                type="button"
                onClick={() =>
                  handleUpdateSettings({
                    theme: THEME_META[settings.theme].next,
                  })
                }
                title={dict.themeCycleTitle}
                className="flex h-full w-20 items-center gap-2 px-2 font-mono-tabular text-[11px] font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-hover)] transition-colors whitespace-nowrap"
              >
                <span
                  className="h-2.5 w-2.5 shrink-0 rounded-full border border-[var(--border-strong)]"
                  style={{ backgroundColor: THEME_META[settings.theme].swatch }}
                />
                <span className="truncate">{THEME_META[settings.theme].label}</span>
              </button>
              <button
                type="button"
                aria-label={dict.themeMenuOpenAria}
                onClick={() => setThemeDropdownOpen((v) => !v)}
                className="flex h-full items-center border-l border-[var(--border-main)] px-1.5 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
              >
                <ChevronDown className="h-3.5 w-3.5" />
              </button>
            </div>

            {themeDropdownOpen && (
              <div className="absolute right-0 top-full z-50 mt-1 w-40 border border-[var(--border-strong)] bg-[var(--bg-panel)] shadow-lg">
                <div className="border-b border-[var(--border-main)] px-3 py-1.5 text-[10px] font-semibold tracking-wider text-[var(--text-muted)]">
                  {dict.themeSwitcherTitle}
                </div>
                {(['black', 'gray', 'mono', 'paper'] as AppTheme[]).map((t) => {
                  const active = settings.theme === t;
                  return (
                    <button
                      key={t}
                      type="button"
                      onClick={() => {
                        handleUpdateSettings({ theme: t });
                        setThemeDropdownOpen(false);
                      }}
                      className={`flex w-full items-center justify-between px-3 py-2 font-mono-tabular text-xs transition-colors ${
                        active
                          ? 'bg-[var(--bg-elevated)] font-semibold text-[var(--text-primary)]'
                          : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      <span className="flex items-center gap-2.5">
                        <span
                          className="h-3 w-3 rounded-full border border-[var(--border-strong)]"
                          style={{ backgroundColor: THEME_META[t].swatch }}
                        />
                        <span>{THEME_META[t].label}</span>
                      </span>
                      {active && <Check className="h-3.5 w-3.5 text-[var(--accent)]" />}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {backend?.mode === 'fsa' ? (
            <div className="flex h-7 shrink-0 items-center border border-[var(--btn-primary-bg)] bg-[var(--bg-surface)]">
              <button
                type="button"
                onClick={handleOpenLocalFolder}
                title={`${dict.folderConnected}: ${backend.rootName}\n${dict.folderSwitchTitle}`}
                className="flex h-full items-center gap-1.5 px-2 text-[11px] font-semibold text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-elevated)] whitespace-nowrap"
              >
                <ConnectedPlugIcon className="h-3.5 w-3.5 shrink-0 text-[#10B981]" />
                <span>{dict.folderConnected}</span>
              </button>
              <button
                type="button"
                onClick={() => void handleDisconnectLocalFolder()}
                title={dict.folderDisconnectTitle}
                className="flex h-full items-center gap-1 border-l border-[var(--border-main)] px-2 text-[10px] font-semibold text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] whitespace-nowrap"
              >
                <Unplug className="h-3 w-3 shrink-0" />
                <span>{dict.folderDisconnectBtn}</span>
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={handleOpenLocalFolder}
              className="flex h-7 items-center gap-1 border border-[var(--border-main)] bg-[var(--bg-surface)] px-2 text-[11px] font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--bg-elevated)] whitespace-nowrap shrink-0"
            >
              <FolderOpen className="h-3 w-3 text-[var(--accent)]" />
              <span>{dict.openFolder}</span>
            </button>
          )}

          <button
            type="button"
            onClick={openNewItemModal}
            disabled={!backend}
            className="flex h-7 items-center gap-1 bg-[var(--btn-accent-bg)] px-2.5 text-[11px] font-semibold text-[var(--btn-accent-text)] transition-colors hover:bg-[var(--btn-accent-hover)] disabled:opacity-40 whitespace-nowrap shrink-0"
          >
            <Plus className="h-3 w-3" />
            <span>{dict.newItem}</span>
          </button>

          <PWAInstallButton lang={settings.lang} />

          <button
            type="button"
            onClick={() => void handleReloadApp()}
            disabled={isReloading}
            title={dict.reloadAppTitle}
            aria-label={dict.reloadApp}
            className="flex h-7 w-7 items-center justify-center border border-[var(--border-main)] bg-[var(--bg-surface)] text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--bg-elevated)] disabled:opacity-50 shrink-0"
          >
            <RotateCw
              className={`h-3.5 w-3.5 ${isReloading ? 'animate-spin' : ''}`}
            />
          </button>

          <a
            href={window.location.href}
            target="_blank"
            rel="noopener noreferrer"
            title={dict.openInNewTab}
            aria-label={dict.openInNewTab}
            className="flex h-7 w-7 items-center justify-center border border-[var(--border-main)] bg-[var(--bg-surface)] text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--bg-elevated)] shrink-0"
          >
            <ExternalLink className="h-3.5 w-3.5" />
          </a>

          <button
            type="button"
            onClick={handleToggleFullscreen}
            title={isFullscreen ? dict.fullscreenExit : dict.fullscreenEnter}
            aria-label={isFullscreen ? dict.fullscreenExit : dict.fullscreenEnter}
            className="flex h-7 w-7 items-center justify-center border border-[var(--border-main)] bg-[var(--bg-surface)] text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--bg-elevated)] shrink-0"
          >
            {isFullscreen ? (
              <Minimize2 className="h-3.5 w-3.5" />
            ) : (
              <Maximize2 className="h-3.5 w-3.5" />
            )}
          </button>
        </div>
      </header>

      {/* Optional Reconnect Banner when a previously linked Work Folder needs permission re-grant */}
      {pendingReconnectHandle && backend?.mode !== 'fsa' && (
        <div className="flex shrink-0 items-center justify-between gap-4 border-b border-[#10B981]/70 bg-[var(--bg-surface)] px-5 py-2 text-xs text-[var(--text-primary)]">
          <div className="flex items-center gap-2 min-w-0">
            <ConnectedPlugIcon className="h-4 w-4 shrink-0 text-[#10B981]" />
            <span className="truncate">
              {dict.folderReconnectMsgPrefix}「
              <strong className="font-mono-tabular font-semibold">
                {pendingReconnectHandle.name}
              </strong>
              」{dict.folderReconnectMsgSuffix}
            </span>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={() => void handleReconnectLocalFolder()}
              className="flex items-center gap-1 border border-[#10B981] bg-[#10B981]/15 px-2.5 py-1 text-[11px] font-semibold text-[var(--text-primary)] hover:bg-[#10B981]/25 whitespace-nowrap"
            >
              <ConnectedPlugIcon className="h-3.5 w-3.5 shrink-0 text-[#10B981]" />
              <span>{dict.folderReconnectBtn}</span>
            </button>
            <button
              type="button"
              onClick={() => void handleDisconnectLocalFolder()}
              title={dict.folderDisconnectTitle}
              className="flex items-center gap-1 border border-[var(--border-main)] bg-[var(--bg-panel)] px-2.5 py-1 text-[11px] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] whitespace-nowrap"
            >
              <Unplug className="h-3 w-3 shrink-0" />
              <span>{dict.folderDisconnectBtn}</span>
            </button>
          </div>
        </div>
      )}

      {/* Optional Notice when Browser Blocks Folder Picker Inside Iframe */}
      {fsaNotice && (
        <div className="flex shrink-0 items-center justify-between gap-4 border-b border-[var(--accent)] bg-[var(--bg-surface)] px-5 py-2 text-xs text-[var(--text-primary)]">
          <div className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0 text-[var(--accent)]" />
            <span>{fsaNotice.message}</span>
          </div>
          <div className="flex shrink-0 items-center gap-3">
            {fsaNotice.type === 'iframe' && (
              <a
                href={window.location.href}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center gap-1 border border-[var(--accent)] bg-[var(--bg-panel)] px-2.5 py-1 font-medium text-[var(--accent)] hover:bg-[var(--bg-elevated)] whitespace-nowrap"
              >
                <span>{dict.openInNewTab}</span>
                <ExternalLink className="h-3 w-3" />
              </a>
            )}
            <button
              type="button"
              onClick={() => setFsaNotice(null)}
              className="text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              aria-label={dict.close}
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      {/* 3-Pane Layout + Collapsible Control Panel with Draggable Column Resizers */}
      <div
        ref={workspaceRowRef}
        className="flex flex-1 min-h-0 overflow-x-auto overflow-y-hidden"
      >
        <CategoryPane
          width={paneWidths.left}
          dict={dict}
          categories={orderedCategories}
          selectedCategory={selectedCategory}
          checkedCategories={checkedCategories}
          onSelectCategory={handleSelectCategory}
          onToggleCheckCategory={handleToggleCheckCategory}
          onToggleCheckAllCategories={handleToggleCheckAllCategories}
          onClearCheckedCategories={() => setCheckedCategories([])}
          onMoveCategories={handleMoveCategories}
          onReorderCategory={handleReorderCategory}
          onCreateCategory={handleCreateCategory}
          onMoveCategoriesToParent={handleMoveCategoriesToParent}
          onRenameCategory={handleRenameCategory}
          onRenumberCategories={handleRenumberCategories}
          onDeleteCategories={handleDeleteCategories}
          onImportDroppedToCategory={(categoryName, payload) =>
            importDroppedToCategory(categoryName, payload)
          }
          itemsByCategory={itemsByCategory}
          shortcuts={activeShortcuts}
          selectedItemId={selectedItemId}
          selectedShortcutId={selectedShortcutId}
          sortItemsList={sortItemsList}
          sortEntriesList={sortEntriesList}
          sortOption={sortOption}
          settings={settings}
          getItemMark={getItemMark}
          onSelectItemFromTree={handleSelectItemFromTree}
          onSelectShortcutFromTree={handleSelectShortcutFromTree}
          searchQuery={searchQuery}
          searchScope={searchScope}
          matchCountByCategory={matchCountByCategory}
          disabled={!backend}
        />

        {/* Resizer 1: Left <-> Center (1px hairline + generous invisible hit area) */}
        <div
          role="separator"
          aria-orientation="vertical"
          onPointerDown={(e) => startResize('left', e)}
          className="no-print relative w-px shrink-0 cursor-col-resize bg-[var(--border-main)] after:absolute after:inset-y-0 after:-left-1.5 after:-right-1.5 after:content-[''] hover:bg-[var(--accent)] transition-colors"
        />

        <ItemListPane
          width={paneWidths.center}
          dict={dict}
          categoryName={selectedCategory}
          categories={orderedCategories}
          entries={filteredAndSortedEntries}
          existingShortcuts={activeShortcuts}
          selectedItemId={selectedItemId}
          selectedShortcutId={selectedShortcutId}
          checkedEntryKeys={checkedItemIds}
          statusFilter={statusFilter}
          sortOption={sortOption}
          searchQuery={searchQuery}
          isGlobalSearch={isGlobalSearch}
          isLoading={isWorkspaceLoading || isCategoryLoading}
          onSelectItem={handleSelectItem}
          onSelectShortcut={handleSelectShortcut}
          onJumpToShortcutSource={handleJumpToShortcutSource}
          onToggleCheckItem={handleToggleCheckItem}
          onToggleCheckAll={handleToggleCheckAll}
          onClearCheckedItems={() => setCheckedItemIds([])}
          onMoveItems={handleMoveItems}
          onCopyItems={handleCopyItems}
          onCopyItemsToCategory={handleCopyItemsToCategory}
          onMoveEntriesToCategory={handleMoveEntriesToCategory}
          onCreateShortcutsInCategory={handleCreateShortcutsInCategory}
          onDeleteEntries={handleDeleteEntries}
          onRenameItemTitle={handleRenameItemTitle}
          onChangeStatusFilter={setStatusFilter}
          onChangeSort={handleChangeSort}
          onCreateNewItem={openNewItemModal}
          onImportTextFiles={(files) => importStandaloneFiles(files)}
          settings={settings}
          getItemMark={getItemMark}
          onSetItemMark={handleSetItemMark}
          onSetItemsMark={handleSetItemsMark}
        />

        {/* Resizer 2: Center <-> Editor */}
        <div
          role="separator"
          aria-orientation="vertical"
          onPointerDown={(e) => startResize('center', e)}
          className="no-print relative w-px shrink-0 cursor-col-resize bg-[var(--border-main)] after:absolute after:inset-y-0 after:-left-1.5 after:-right-1.5 after:content-[''] hover:bg-[var(--accent)] transition-colors"
        />

        <EditorPane
          ref={editorRef}
          dict={dict}
          item={selectedItem}
          categoryMedia={categoryMedia}
          viewMode={viewMode}
          settings={settings}
          searchQuery={searchQuery}
          panelFindQuery={panelFindQuery}
          panelFindActive={panelFindActive}
          findScope={findScope}
          ttsVoices={ttsVoices}
          onCheckLocalEdge={handleCheckLocalEdge}
          activeItemMark={selectedItem ? getItemMark(selectedItem) : null}
          visualMarks={selectedItem ? getVisualMarks(selectedItem) : []}
          onSetItemMark={handleSetItemMark}
          onUpdateVisualMarks={handleUpdateVisualMarks}
          onChangeViewMode={setViewMode}
          onUpdateSettings={handleUpdateSettings}
          onUpdateDraft={handleUpdateDraft}
          onUploadMediaFiles={handleUploadMediaFiles}
          onDeleteMediaAsset={handleDeleteMediaAsset}
          resolveMediaUrl={resolveMediaUrl}
          onOpenFolder={handleOpenLocalFolder}
          onCreateNewItem={openNewItemModal}
          onOpenStandaloneFile={handleOpenStandaloneFile}
          onImportTextFiles={(files) => importStandaloneFiles(files)}
          onOverwriteSave={handleOverwriteSave}
          overwriteNotice={overwriteNotice}
          onSaveAs={handleSaveAs}
          hasCategory={categories.length > 0}
          isLoadingWorkspace={!backend || isWorkspaceLoading || isCategoryLoading}
          canUndo={canUndo}
          canRedo={canRedo}
          onHistoryChange={handleHistoryChange}
          onStatusNotify={setPanelStatusMsg}
          onEditorSelectionChange={setEditorHasSelection}
          lastRenamedIdPair={lastRenamedIdPair}
        />

        {/* Resizer 3: Editor <-> ControlPanel (only when panel is open) */}
        {settings.showControlPanel && (
          <div
            role="separator"
            aria-orientation="vertical"
            onPointerDown={(e) => startResize('panel', e)}
            className="no-print relative w-px shrink-0 cursor-col-resize bg-[var(--border-main)] after:absolute after:inset-y-0 after:-left-1.5 after:-right-1.5 after:content-[''] hover:bg-[var(--accent)] transition-colors"
          />
        )}

        <ControlPanel
          width={paneWidths.panel}
          dict={dict}
          settings={settings}
          onUpdateSettings={handleUpdateSettings}
          charCount={charCount}
          lineCount={lineCount}
          statusMessage={panelStatusMsg}
          hasActiveItem={Boolean(selectedItem)}
          chatDisabledByMarkdown={Boolean(
            selectedItem &&
              isMarkdownFormattedForChatGuard(
                selectedItem.body,
                selectedItem.extension
              )
          )}
          htmlProtected={Boolean(
            selectedItem &&
              isHtmlDocumentForGuard(
                selectedItem.body,
                selectedItem.extension
              )
          )}
          canUndo={canUndo}
          canRedo={canRedo}
          onUndo={() => editorRef.current?.undo()}
          onRedo={() => editorRef.current?.redo()}
          onTransformText={(mode) => editorRef.current?.transformText(mode)}
          onCleanText={(mode) => editorRef.current?.cleanText(mode)}
          onInsertDivider={(div) => editorRef.current?.insertDivider(div)}
          findQuery={panelFindQuery}
          onFindQueryChange={(q) => {
            setPanelFindQuery(q);
            if (!q.trim()) {
              setPanelFindActive(false);
            }
            editorRef.current?.resetFindCursor();
          }}
          findScope={findScope}
          onFindScopeChange={(scope) => {
            setFindScope(scope);
            editorRef.current?.resetFindCursor();
          }}
          hasEditorSelection={editorHasSelection}
          onClearFind={() => {
            setPanelFindQuery('');
            setPanelFindActive(false);
            editorRef.current?.resetFindCursor();
          }}
          onFindNext={(q) => {
            setPanelFindQuery(q);
            setPanelFindActive(true);
            return (
              editorRef.current?.findNext(q, findScope) ?? {
                found: false,
                index: 0,
                total: 0,
              }
            );
          }}
          onReplaceOne={(f, r) => {
            setPanelFindQuery(f);
            setPanelFindActive(true);
            return editorRef.current?.replaceOne(f, r, findScope) ?? false;
          }}
          onReplaceAll={(f, r) =>
            editorRef.current?.replaceAll(f, r, findScope) ?? 0
          }
          backupBusy={backupBusy}
          onExportBackup={() => void handleExportBackup()}
          onImportBackup={handleTriggerImportBackup}
          onClearWorkspace={() => void handleClearAllWorkspace()}
          workspaceMode={backend?.mode ?? null}
          workspaceRootName={backend?.rootName ?? ''}
          onOpenFolder={() => void handleOpenLocalFolder()}
          onDisconnectFolder={handleDisconnectLocalFolder}
          ttsVoices={ttsVoices}
          localEdgeStatus={localEdgeStatus}
          onCheckLocalEdge={handleCheckLocalEdge}
          onStopNoteSpeech={() => editorRef.current?.stopSpeech()}
        />
        </div>
      </div>

      {/* New Idea Creation Modal */}
      {showNewModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
          onClick={() => setShowNewModal(false)}
        >
          <form
            onSubmit={handleConfirmCreateItem}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md border border-[var(--border-strong)] bg-[var(--bg-panel)] p-6"
          >
            <div className="mb-5 flex items-center justify-between border-b border-[var(--border-main)] pb-3">
              <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                {dict.modalTitle}
              </h2>
              <button
                type="button"
                onClick={() => setShowNewModal(false)}
                className="text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-4">
              <div>
                <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
                  {dict.modalTitleLabel}
                </label>
                <input
                  type="text"
                  autoFocus
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  placeholder={dict.modalTitlePlaceholder}
                  className="w-full border border-[var(--border-main)] bg-[var(--bg-input)] px-3 py-2 text-xs text-[var(--text-primary)] placeholder-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
                    {dict.modalCategoryLabel}
                  </label>
                  <select
                    value={newTargetCategory}
                    onChange={(e) => setNewTargetCategory(e.target.value)}
                    className="w-full border border-[var(--border-main)] bg-[var(--bg-input)] px-3 py-2 text-xs text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
                  >
                    {orderedCategories.length === 0 ? (
                      <option value="未整理">{dict.modalAutoCategory}</option>
                    ) : (
                      orderedCategories.map((c) => (
                        <option key={c.name} value={c.name}>
                          {formatCategoryDisplayOption(c.name)}
                        </option>
                      ))
                    )}
                  </select>
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
                    {dict.modalFormatLabel}
                  </label>
                  <select
                    value={newExt}
                    onChange={(e) =>
                      setNewExt(e.target.value as SupportedExtension)
                    }
                    className="w-full border border-[var(--border-main)] bg-[var(--bg-input)] px-3 py-2 font-mono-tabular text-xs text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
                  >
                    <option value="md">Markdown (.md)</option>
                    <option value="txt">Text (.txt)</option>
                    <option value="html">HTML (.html)</option>
                    <option value="json">JSON (.json)</option>
                  </select>
                </div>
              </div>
            </div>

            <div className="mt-6 flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setShowNewModal(false)}
                className="border border-[var(--border-main)] px-4 py-2 text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors"
              >
                {dict.cancelBtn}
              </button>
              <button
                type="submit"
                className="bg-[var(--btn-accent-bg)] px-4 py-2 text-xs font-semibold text-[var(--btn-accent-text)] hover:bg-[var(--btn-accent-hover)] transition-colors"
              >
                {dict.modalSubmit}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Save As Modal (.txt default with YYYYMMDD_HHMM_- prefix, switchable to .md/.json) */}
      {showSaveAsModal && selectedItem && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
          onClick={() => setShowSaveAsModal(false)}
        >
          <form
            onSubmit={handleConfirmSaveAs}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md border border-[var(--border-strong)] bg-[var(--bg-panel)] p-6"
          >
            <div className="mb-5 flex items-center justify-between border-b border-[var(--border-main)] pb-3">
              <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                {dict.saveAsModalTitle}
              </h2>
              <button
                type="button"
                onClick={() => setShowSaveAsModal(false)}
                className="text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-4">
              <div>
                <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
                  {dict.saveAsFormatLabel}
                </label>
                <div className="grid grid-cols-2 gap-1.5">
                  {(
                    [
                      { ext: 'txt', label: '.txt (Text)' },
                      { ext: 'md', label: '.md (Markdown)' },
                      { ext: 'html', label: '.html (HTML)' },
                      { ext: 'json', label: '.json (JSON)' },
                    ] as const
                  ).map((opt) => {
                    const active = saveAsExt === opt.ext;
                    return (
                      <button
                        key={opt.ext}
                        type="button"
                        onClick={() => {
                          setSaveAsExt(opt.ext);
                          setSaveAsFileName(
                            buildSaveAsFileName(
                              selectedItem.title,
                              opt.ext,
                              saveAsTimestamp
                            )
                          );
                        }}
                        className={`border py-2 font-mono-tabular text-xs font-semibold transition-colors ${
                          active
                            ? 'border-[var(--btn-primary-bg)] bg-[var(--btn-primary-bg)] text-[var(--btn-primary-text)]'
                            : 'border-[var(--border-main)] bg-[var(--bg-input)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <label className="flex cursor-pointer items-center gap-2 text-xs text-[var(--text-secondary)]">
                <input
                  type="checkbox"
                  checked={saveAsTimestamp}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    setSaveAsTimestamp(checked);
                    setSaveAsFileName(
                      buildSaveAsFileName(
                        selectedItem.title,
                        saveAsExt,
                        checked
                      )
                    );
                  }}
                  className="h-3.5 w-3.5 accent-[var(--accent)]"
                />
                <span>{dict.saveAsTimestampLabel}</span>
              </label>

              <div>
                <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
                  {dict.saveAsFilenameLabel}
                </label>
                <input
                  type="text"
                  autoFocus
                  value={saveAsFileName}
                  onChange={(e) => setSaveAsFileName(e.target.value)}
                  className="w-full border border-[var(--border-main)] bg-[var(--bg-input)] px-3 py-2 font-mono-tabular text-xs text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
                />
              </div>

              {saveAsExt === 'txt' && (
                <p className="border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 text-[11px] leading-relaxed text-[var(--text-muted)]">
                  {dict.saveAsTxtHint}
                </p>
              )}
            </div>

            <div className="mt-6 flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setShowSaveAsModal(false)}
                className="border border-[var(--border-main)] px-4 py-2 text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors"
              >
                {dict.cancelBtn}
              </button>
              <button
                type="submit"
                className="bg-[var(--btn-accent-bg)] px-4 py-2 text-xs font-semibold text-[var(--btn-accent-text)] hover:bg-[var(--btn-accent-hover)] transition-colors"
              >
                {dict.saveAsSubmit}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Backup Compare & Diff-Merge Modal */}
      {backupDiffReport && (
        <Suspense fallback={null}>
          <LazyBackupCompareModal
            dict={dict}
            report={backupDiffReport}
            executing={backupImporting}
            onCancel={() => setBackupDiffReport(null)}
            onExecuteImport={handleExecuteBackupImport}
          />
        </Suspense>
      )}
    </div>
  );
}
