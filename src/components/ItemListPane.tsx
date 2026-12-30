import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Bookmark,
  Check,
  ChevronsDown,
  ChevronsUp,
  Copy,
  CopyPlus,
  ExternalLink,
  FileSymlink,
  FileText,
  Folder,
  FolderInput,
  Pencil,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import {
  CategoryEntry,
  EditorSettings,
  ItemListEntry,
  ItemShortcut,
  ItemStatus,
  MarkId,
  MoveDirection,
  SortOption,
  WorkspaceItem,
} from '../types/workspace';
import { UiDictionary } from '../lib/i18n';
import {
  getMarkLabel,
  MARK_DEFINITIONS,
  MarkIcon,
  resolveMarkStyle,
} from '../lib/marks';
import {
  buildSearchSnippet,
  renderHighlightedText,
} from '../lib/searchHighlight';
import {
  formatCategoryBreadcrumb,
  getCategoryLeafName,
} from '../lib/categoryPath';
import { CategoryMoveModal, CategoryMoveRowMeta } from './CategoryMoveModal';

type CategoryActionModalMode = 'move' | 'copy_move' | 'shortcut';

interface CategoryActionModalState {
  mode: CategoryActionModalMode;
  entries: ItemListEntry[];
}

interface ItemListPaneProps {
  width: number;
  dict: UiDictionary;
  categoryName: string | null;
  categories: CategoryEntry[];
  entries: ItemListEntry[];
  existingShortcuts: ItemShortcut[];
  selectedItemId: string | null;
  selectedShortcutId: string | null;
  checkedEntryKeys: string[];
  statusFilter: ItemStatus | 'すべて';
  sortOption: SortOption;
  searchQuery: string;
  isGlobalSearch?: boolean;
  isLoading?: boolean;
  onSelectItem: (item: WorkspaceItem) => void;
  onSelectShortcut: (shortcut: ItemShortcut, targetItem: WorkspaceItem) => void;
  onJumpToShortcutSource: (shortcut: ItemShortcut) => void;
  onToggleCheckItem: (entryKey: string, shiftKey: boolean) => void;
  onToggleCheckAll: () => void;
  onClearCheckedItems: () => void;
  onMoveItems: (direction: MoveDirection) => void;
  onCopyItems: (items: WorkspaceItem[]) => Promise<void>;
  onCopyItemsToCategory: (
    items: WorkspaceItem[],
    targetCategory: string
  ) => Promise<void>;
  onMoveEntriesToCategory: (
    entries: ItemListEntry[],
    targetCategory: string
  ) => Promise<void>;
  onCreateShortcutsInCategory: (
    items: WorkspaceItem[],
    targetCategory: string
  ) => Promise<void>;
  onDeleteEntries: (entries: ItemListEntry[]) => Promise<void>;
  onRenameItemTitle: (item: WorkspaceItem, newTitle: string) => Promise<void>;
  onChangeStatusFilter: (status: ItemStatus | 'すべて') => void;
  onChangeSort: (sort: SortOption) => void;
  onCreateNewItem: () => void;
  onImportTextFiles: (files: File[]) => Promise<void>;
  settings: Pick<
    EditorSettings,
    | 'theme'
    | 'lang'
    | 'markColors'
    | 'markMono'
    | 'monoMarkColor'
    | 'monoMarkColorsByTheme'
    | 'itemTitleFontSize'
  >;
  getItemMark: (item: WorkspaceItem) => MarkId | null;
  onSetItemMark: (item: WorkspaceItem, markId: MarkId | null) => void;
  onSetItemsMark: (items: WorkspaceItem[], markId: MarkId | null) => void;
}

function formatDateTime(ts: number): string {
  const d = new Date(ts);
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const min = String(d.getMinutes()).padStart(2, '0');
  return `${mm}/${dd} ${hh}:${min}`;
}

function getStatusTextClass(status: ItemStatus): string {
  switch (status) {
    case '作業中':
      return 'text-[var(--accent)]';
    case '完了':
      return 'text-[#16A34A]';
    case '未着手':
    default:
      return 'text-[var(--text-muted)]';
  }
}

const FILTER_TABS: Array<ItemStatus | 'すべて'> = [
  'すべて',
  '未着手',
  '作業中',
  '完了',
];

function hasFileTransfer(e: React.DragEvent): boolean {
  return Array.from(e.dataTransfer.types || []).includes('Files');
}

function extractUniqueValidItems(entries: ItemListEntry[]): WorkspaceItem[] {
  const list: WorkspaceItem[] = [];
  const seen = new Set<string>();
  for (const entry of entries) {
    if (entry.isBrokenShortcut) continue;
    if (!seen.has(entry.item.id)) {
      seen.add(entry.item.id);
      list.push(entry.item);
    }
  }
  return list;
}

export const ItemListPane: React.FC<ItemListPaneProps> = ({
  width,
  dict,
  categoryName,
  categories,
  entries,
  existingShortcuts,
  selectedItemId,
  selectedShortcutId,
  checkedEntryKeys,
  statusFilter,
  sortOption,
  searchQuery,
  isGlobalSearch = false,
  isLoading = false,
  onSelectItem,
  onSelectShortcut,
  onJumpToShortcutSource,
  onToggleCheckItem,
  onToggleCheckAll,
  onClearCheckedItems,
  onMoveItems,
  onCopyItems,
  onCopyItemsToCategory,
  onMoveEntriesToCategory,
  onCreateShortcutsInCategory,
  onDeleteEntries,
  onRenameItemTitle,
  onChangeStatusFilter,
  onChangeSort,
  onCreateNewItem,
  onImportTextFiles,
  settings,
  getItemMark,
  onSetItemMark,
  onSetItemsMark,
}) => {
  const [selectMode, setSelectMode] = useState(false);
  const [isDraggingFiles, setIsDraggingFiles] = useState(false);
  const [confirmDeleteKey, setConfirmDeleteKey] = useState<string | null>(null);
  const [confirmBatchDelete, setConfirmBatchDelete] = useState(false);
  const [editingEntryKey, setEditingEntryKey] = useState<string | null>(null);
  const [editingTitle, setEditingTitle] = useState('');
  const [markMenuEntryKey, setMarkMenuEntryKey] = useState<string | null>(null);
  const [batchMarkMenuOpen, setBatchMarkMenuOpen] = useState(false);
  const [categoryActionModal, setCategoryActionModal] =
    useState<CategoryActionModalState | null>(null);
  const [modalError, setModalError] = useState<string | null>(null);
  const [modalBusy, setModalBusy] = useState(false);
  const [duplicating, setDuplicating] = useState(false);

  const dragCounterRef = useRef(0);
  const markPopoverRef = useRef<HTMLDivElement | null>(null);
  const batchMarkPopoverRef = useRef<HTMLDivElement | null>(null);
  const listScrollRef = useRef<HTMLDivElement | null>(null);
  const scrollPosRef = useRef<{ contextKey: string; top: number }>({
    contextKey: '',
    top: 0,
  });
  const prevCategoryRef = useRef<string | null>(categoryName);
  const itemTitleFontSize = settings.itemTitleFontSize ?? 13;
  const trimmedSearchQuery = searchQuery.trim();
  const searchContextKey = `${isGlobalSearch ? 'global' : `cat:${categoryName ?? 'none'}`}::${trimmedSearchQuery}::${statusFilter}`;
  const listRenderKey = `${searchContextKey}::${categoryName ?? 'none'}::${entries.length}`;

  useLayoutEffect(() => {
    const el = listScrollRef.current;
    if (!el) return;

    const sameContext = scrollPosRef.current.contextKey === searchContextKey;
    let nextTop = sameContext ? scrollPosRef.current.top : 0;

    if (
      sameContext &&
      isGlobalSearch &&
      categoryName &&
      prevCategoryRef.current !== categoryName
    ) {
      const matches = Array.from(
        el.querySelectorAll<HTMLElement>('[data-cat-group-match="true"]')
      );
      if (matches.length > 0) {
        const viewTop = nextTop;
        const viewBottom = nextTop + el.clientHeight;
        const anyVisible = matches.some((m) => {
          const top = m.offsetTop;
          const bottom = top + m.offsetHeight;
          return bottom > viewTop + 8 && top < viewBottom - 8;
        });
        if (!anyVisible) {
          nextTop = Math.max(0, matches[0].offsetTop - 6);
        }
      }
    }

    el.scrollTop = nextTop;
    scrollPosRef.current = { contextKey: searchContextKey, top: el.scrollTop };
    prevCategoryRef.current = categoryName;
  }, [listRenderKey, searchContextKey, isGlobalSearch, categoryName]);

  useEffect(() => {
    setConfirmDeleteKey(null);
    setConfirmBatchDelete(false);
    setEditingEntryKey(null);
    setMarkMenuEntryKey(null);
    setBatchMarkMenuOpen(false);
    setCategoryActionModal(null);
    setModalError(null);
  }, [categoryName, isGlobalSearch]);

  useEffect(() => {
    if (!markMenuEntryKey) return;
    const handleOutside = (e: MouseEvent) => {
      if (
        markPopoverRef.current &&
        !markPopoverRef.current.contains(e.target as Node)
      ) {
        setMarkMenuEntryKey(null);
      }
    };
    window.addEventListener('mousedown', handleOutside);
    return () => window.removeEventListener('mousedown', handleOutside);
  }, [markMenuEntryKey]);

  useEffect(() => {
    if (!batchMarkMenuOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (
        batchMarkPopoverRef.current &&
        !batchMarkPopoverRef.current.contains(e.target as Node)
      ) {
        setBatchMarkMenuOpen(false);
      }
    };
    window.addEventListener('mousedown', handleOutside);
    return () => window.removeEventListener('mousedown', handleOutside);
  }, [batchMarkMenuOpen]);

  const isEntrySelected = (entry: ItemListEntry): boolean => {
    if (selectedShortcutId) {
      return entry.shortcut?.id === selectedShortcutId;
    }
    return !entry.shortcut && entry.item.id === selectedItemId;
  };

  const checkedSet = new Set(checkedEntryKeys);
  const checkedVisibleEntries = entries.filter((entry) =>
    checkedSet.has(entry.listKey)
  );
  const allVisibleChecked =
    entries.length > 0 && checkedVisibleEntries.length === entries.length;
  const someVisibleChecked = checkedVisibleEntries.length > 0;

  const activeEntry = entries.find((entry) => isEntrySelected(entry)) ?? null;
  const hasMovableTarget =
    entries.length > 1 && (someVisibleChecked || activeEntry !== null);

  const actionEntries = someVisibleChecked
    ? checkedVisibleEntries
    : activeEntry
    ? [activeEntry]
    : [];
  const validTargetItems = extractUniqueValidItems(actionEntries);

  const shortcutLookupSet = new Set(
    existingShortcuts.map(
      (s) => `${s.categoryName}::${s.sourceCategoryName}::${s.sourceFileName}`
    )
  );

  const getAvailableCategoriesForEntries = (
    mode: CategoryActionModalMode,
    targetEntries: ItemListEntry[]
  ): CategoryEntry[] => {
    if (mode === 'move') {
      const entryCats = new Set(
        targetEntries.map((e) =>
          e.shortcut ? e.shortcut.categoryName : e.item.categoryName
        )
      );
      if (entryCats.size === 1) {
        return categories.filter((c) => !entryCats.has(c.name));
      }
      return categories;
    }

    const validItems = extractUniqueValidItems(targetEntries);
    if (validItems.length === 0) return [];

    if (mode === 'copy_move') {
      const itemCats = new Set(validItems.map((it) => it.categoryName));
      if (itemCats.size === 1) {
        return categories.filter((c) => !itemCats.has(c.name));
      }
      return categories;
    }

    // shortcut mode
    return categories.filter((c) =>
      validItems.some(
        (it) =>
          it.categoryName !== c.name &&
          !shortcutLookupSet.has(
            `${c.name}::${it.categoryName}::${it.fileName}`
          )
      )
    );
  };

  const batchMoveCategories = getAvailableCategoriesForEntries(
    'move',
    actionEntries
  );
  const batchCopyMoveCategories = getAvailableCategoriesForEntries(
    'copy_move',
    actionEntries
  );
  const batchShortcutCategories = getAvailableCategoriesForEntries(
    'shortcut',
    actionEntries
  );

  const canReorder = hasMovableTarget && !isGlobalSearch;
  const commonBatchMark: MarkId | null = (() => {
    if (validTargetItems.length === 0) return null;
    const first = getItemMark(validTargetItems[0]);
    if (!first) return null;
    return validTargetItems.every((it) => getItemMark(it) === first)
      ? first
      : null;
  })();
  const commonBatchMarkStyle = commonBatchMark
    ? resolveMarkStyle(commonBatchMark, settings)
    : null;
  const anyBatchTargetHasMark = validTargetItems.some(
    (it) => getItemMark(it) !== null
  );

  const handleDuplicateItems = async (targets: WorkspaceItem[]) => {
    if (duplicating || modalBusy || targets.length === 0) return;
    setDuplicating(true);
    try {
      await onCopyItems(targets);
    } finally {
      setDuplicating(false);
    }
  };

  const openCategoryActionModal = (
    mode: CategoryActionModalMode,
    targetEntries: ItemListEntry[]
  ) => {
    setConfirmBatchDelete(false);
    setBatchMarkMenuOpen(false);
    setMarkMenuEntryKey(null);
    setModalError(null);
    setCategoryActionModal({ mode, entries: targetEntries });
  };

  const executeCategoryAction = async (
    modalState: CategoryActionModalState,
    targetCategory: string
  ) => {
    if (modalBusy || modalState.entries.length === 0) return;
    setModalBusy(true);
    setModalError(null);
    try {
      if (modalState.mode === 'move') {
        await onMoveEntriesToCategory(modalState.entries, targetCategory);
      } else if (modalState.mode === 'copy_move') {
        const itemsToCopy = extractUniqueValidItems(modalState.entries);
        await onCopyItemsToCategory(itemsToCopy, targetCategory);
      } else {
        const itemsToLink = extractUniqueValidItems(modalState.entries);
        await onCreateShortcutsInCategory(itemsToLink, targetCategory);
      }
      setCategoryActionModal(null);
    } catch (err) {
      setModalError(
        err instanceof Error ? err.message : dict.createFailedError
      );
    } finally {
      setModalBusy(false);
    }
  };

  const toggleSelectMode = () => {
    setConfirmBatchDelete(false);
    setConfirmDeleteKey(null);
    setEditingEntryKey(null);
    setMarkMenuEntryKey(null);
    setBatchMarkMenuOpen(false);
    setCategoryActionModal(null);
    setModalError(null);
    if (selectMode) {
      setSelectMode(false);
      onClearCheckedItems();
    } else {
      setSelectMode(true);
    }
  };

  const startEditingTitle = (entry: ItemListEntry) => {
    if (entry.isBrokenShortcut) return;
    setConfirmDeleteKey(null);
    setEditingEntryKey(entry.listKey);
    setEditingTitle(entry.item.title);
  };

  const commitTitleEdit = async (entry: ItemListEntry) => {
    const trimmed = editingTitle.trim();
    setEditingEntryKey(null);
    if (!trimmed || trimmed === entry.item.title) return;
    await onRenameItemTitle(entry.item, trimmed);
  };

  const showFooterLabels = width >= 370;

  return (
    <section
      style={{ width: `${width}px` }}
      className="relative flex h-full shrink-0 flex-col bg-[var(--bg-panel)]"
      onDragEnter={(e) => {
        if (!hasFileTransfer(e)) return;
        e.preventDefault();
        dragCounterRef.current += 1;
        setIsDraggingFiles(true);
      }}
      onDragOver={(e) => {
        if (!hasFileTransfer(e)) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = 'copy';
      }}
      onDragLeave={(e) => {
        if (!hasFileTransfer(e)) return;
        dragCounterRef.current = Math.max(0, dragCounterRef.current - 1);
        if (dragCounterRef.current === 0) {
          setIsDraggingFiles(false);
        }
      }}
      onDrop={(e) => {
        if (!hasFileTransfer(e)) return;
        e.preventDefault();
        e.stopPropagation();
        dragCounterRef.current = 0;
        setIsDraggingFiles(false);
        const files = Array.from(e.dataTransfer.files || []);
        if (files.length > 0) {
          void onImportTextFiles(files);
        }
      }}
    >
      {isDraggingFiles && (
        <div className="pointer-events-none absolute inset-0 z-30 flex items-center justify-center border-2 border-dashed border-[var(--accent)] bg-[var(--bg-app)]/90 p-4">
          <div className="border border-[var(--border-strong)] bg-[var(--bg-panel)] px-4 py-3 text-center">
            <p className="text-xs font-semibold text-[var(--text-primary)]">
              {dict.dropTextFilesTitle}
            </p>
            <p className="mt-1 font-mono-tabular text-[11px] text-[var(--accent)]">
              {dict.dropTargetCategoryPrefix}:{' '}
              {categoryName ? formatCategoryBreadcrumb(categoryName) : '未整理'}
            </p>
            <p className="mt-1 text-[10px] text-[var(--text-muted)]">
              {dict.dropTextFilesHint}
            </p>
          </div>
        </div>
      )}

      {/* Row 1: Category Header + Sort + New Button (h-11 = 44px aligned across all panes) */}
      <div className="flex h-11 shrink-0 items-center justify-between border-b border-[var(--border-strong)] px-3.5">
        <div className="flex min-w-0 items-center gap-2">
          <h2 className="truncate text-xs font-semibold text-[var(--text-primary)]">
            {isGlobalSearch
              ? dict.globalSearchTitle
              : categoryName
              ? formatCategoryBreadcrumb(categoryName)
              : isLoading
              ? ''
              : dict.unselected}
          </h2>
          {!(isLoading && entries.length === 0) && (
            <span className="font-mono-tabular text-[11px] text-[var(--text-muted)]">
              ({entries.length})
            </span>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <div className="flex items-center gap-1">
            <ArrowUpDown className="pointer-events-none h-3 w-3 text-[var(--text-muted)]" />
            <select
              aria-label={dict.sortAria}
              value={sortOption}
              onChange={(e) => onChangeSort(e.target.value as SortOption)}
              className="cursor-pointer bg-transparent text-[11px] text-[var(--text-secondary)] focus:outline-none hover:text-[var(--text-primary)]"
            >
              <option value="manual" className="bg-[var(--bg-panel)] text-[var(--text-primary)]">
                {dict.sortManual}
              </option>
              <option value="title_asc" className="bg-[var(--bg-panel)] text-[var(--text-primary)]">
                {dict.sortTitle}
              </option>
              <option value="title_desc" className="bg-[var(--bg-panel)] text-[var(--text-primary)]">
                {dict.sortTitleDesc}
              </option>
              <option value="updated_desc" className="bg-[var(--bg-panel)] text-[var(--text-primary)]">
                {dict.sortUpdated}
              </option>
              <option value="updated_asc" className="bg-[var(--bg-panel)] text-[var(--text-primary)]">
                {dict.sortUpdatedAsc}
              </option>
              <option value="status_order" className="bg-[var(--bg-panel)] text-[var(--text-primary)]">
                {dict.sortStatus}
              </option>
            </select>
          </div>

          <button
            type="button"
            disabled={!categoryName}
            onClick={onCreateNewItem}
            title={dict.newFileInCatTitle}
            className="flex h-7 w-7 items-center justify-center border border-[var(--border-main)] bg-[var(--bg-surface)] text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--bg-elevated)] disabled:opacity-40"
          >
            <Plus className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Row 2: Interactive Status Filter Bar (h-9 = 36px aligned with EditorPane Row 2) */}
      <div className="grid h-9 shrink-0 grid-cols-4 border-b border-[var(--border-strong)] bg-[var(--bg-panel)]">
        {FILTER_TABS.map((tab) => {
          const active = statusFilter === tab;
          const label = tab === 'すべて' ? dict.filterAll : dict.statusMap[tab];
          return (
            <button
              key={tab}
              type="button"
              onClick={() => onChangeStatusFilter(tab)}
              className={`flex h-full items-center justify-center text-[11px] font-medium transition-colors whitespace-nowrap ${
                active
                  ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] border-b-2 border-[var(--accent)] font-semibold'
                  : 'text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
              }`}
            >
              {label}
            </button>
          );
        })}
      </div>

      {/* Row 3: Select Mode / Reorder / File Operations / Batch Delete Action Bar */}
      <div className="flex h-9 shrink-0 items-center justify-between gap-1 border-b border-[var(--border-strong)] bg-[var(--bg-panel)] px-2">
        <div className="flex min-w-0 shrink-0 items-center gap-1">
          <button
            type="button"
            disabled={entries.length === 0}
            onClick={toggleSelectMode}
            title={dict.selectModeTitle}
            aria-pressed={selectMode}
            className={`flex h-6 items-center gap-1 border px-1.5 text-[10px] font-semibold transition-colors whitespace-nowrap disabled:opacity-40 ${
              selectMode
                ? 'border-[var(--btn-accent-bg)] bg-[var(--btn-accent-bg)] text-[var(--btn-accent-text)]'
                : 'border-[var(--border-main)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]'
            }`}
          >
            <span>{dict.selectModeBtn}</span>
          </button>

          {selectMode && (
            <button
              type="button"
              disabled={entries.length === 0}
              onClick={() => {
                setConfirmBatchDelete(false);
                onToggleCheckAll();
              }}
              title={dict.selectAllTitle}
              className="flex items-center gap-1 text-[10px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] disabled:opacity-40"
            >
              <span
                className={`flex h-3.5 w-3.5 items-center justify-center border transition-colors ${
                  allVisibleChecked
                    ? 'border-[var(--accent)] bg-[var(--accent)] text-[#090B0E]'
                    : someVisibleChecked
                    ? 'border-[var(--accent)] bg-[var(--bg-elevated)] text-[var(--accent)]'
                    : 'border-[var(--border-strong)] bg-[var(--bg-input)] text-transparent'
                }`}
              >
                {allVisibleChecked ? (
                  <Check className="h-2.5 w-2.5 stroke-[3]" />
                ) : someVisibleChecked ? (
                  <span className="h-1.5 w-1.5 bg-[var(--accent)]" />
                ) : null}
              </span>
              <span className="font-mono-tabular">
                {checkedVisibleEntries.length}/{entries.length}
              </span>
            </button>
          )}
        </div>

        {confirmBatchDelete && someVisibleChecked ? (
          <div className="flex items-center gap-1">
            <span className="mr-0.5 font-mono-tabular text-[10px] text-[var(--text-secondary)]">
              ({checkedVisibleEntries.length})
            </span>
            <button
              type="button"
              onClick={async () => {
                await onDeleteEntries(checkedVisibleEntries);
                setConfirmBatchDelete(false);
              }}
              className="bg-[#DC2626] px-2 py-0.5 text-[10px] font-semibold text-white hover:bg-[#EF4444] whitespace-nowrap"
            >
              {dict.deleteSelectedConfirm}
            </button>
            <button
              type="button"
              onClick={() => setConfirmBatchDelete(false)}
              className="border border-[var(--border-main)] px-1.5 py-0.5 text-[10px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] whitespace-nowrap"
            >
              {dict.cancelBtn}
            </button>
          </div>
        ) : (
          <div className="flex min-w-0 items-center gap-0.5 overflow-x-auto [scrollbar-width:none]">
            <button
              type="button"
              disabled={!canReorder}
              onClick={() => onMoveItems('top')}
              title={dict.moveTopTitle}
              aria-label={dict.moveTopTitle}
              className="flex h-6 w-5 shrink-0 items-center justify-center border border-[var(--border-main)] bg-[var(--bg-surface)] text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--bg-elevated)] disabled:opacity-35"
            >
              <ChevronsUp className="h-3 w-3" />
            </button>
            <button
              type="button"
              disabled={!canReorder}
              onClick={() => onMoveItems('up')}
              title={dict.moveUpTitle}
              aria-label={dict.moveUpTitle}
              className="flex h-6 w-5 shrink-0 items-center justify-center border border-[var(--border-main)] bg-[var(--bg-surface)] text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--bg-elevated)] disabled:opacity-35"
            >
              <ArrowUp className="h-3 w-3" />
            </button>
            <button
              type="button"
              disabled={!canReorder}
              onClick={() => onMoveItems('down')}
              title={dict.moveDownTitle}
              aria-label={dict.moveDownTitle}
              className="flex h-6 w-5 shrink-0 items-center justify-center border border-[var(--border-main)] bg-[var(--bg-surface)] text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--bg-elevated)] disabled:opacity-35"
            >
              <ArrowDown className="h-3 w-3" />
            </button>
            <button
              type="button"
              disabled={!canReorder}
              onClick={() => onMoveItems('bottom')}
              title={dict.moveBottomTitle}
              aria-label={dict.moveBottomTitle}
              className="flex h-6 w-5 shrink-0 items-center justify-center border border-[var(--border-main)] bg-[var(--bg-surface)] text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--bg-elevated)] disabled:opacity-35"
            >
              <ChevronsDown className="h-3 w-3" />
            </button>

            <span className="mx-0.5 h-4 w-px shrink-0 bg-[var(--border-main)]" />

            <div ref={batchMarkPopoverRef} className="relative shrink-0">
              <button
                type="button"
                disabled={validTargetItems.length === 0}
                onClick={() => {
                  setConfirmBatchDelete(false);
                  setMarkMenuEntryKey(null);
                  setBatchMarkMenuOpen((v) => !v);
                }}
                title={dict.batchMarkTitle}
                aria-label={dict.batchMarkTitle}
                aria-expanded={batchMarkMenuOpen}
                className={`flex h-6 w-5 items-center justify-center border transition-colors disabled:opacity-35 ${
                  batchMarkMenuOpen || commonBatchMark
                    ? 'border-[var(--border-strong)] bg-[var(--bg-elevated)] text-[var(--text-primary)]'
                    : 'border-[var(--border-main)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]'
                }`}
              >
                {commonBatchMark && commonBatchMarkStyle ? (
                  <MarkIcon
                    id={commonBatchMark}
                    className="h-3 w-3"
                    color={commonBatchMarkStyle.color}
                  />
                ) : (
                  <Bookmark className="h-3 w-3" />
                )}
              </button>

              {batchMarkMenuOpen && validTargetItems.length > 0 && (
                <div className="absolute right-0 top-full z-50 mt-1 w-52 border border-[var(--border-strong)] bg-[var(--bg-panel)] p-2 shadow-lg">
                  <div className="mb-1.5 flex items-center justify-between gap-2 border-b border-[var(--border-main)] pb-1 text-[10px] font-semibold text-[var(--text-primary)]">
                    <span className="truncate">
                      {dict.markCurrentPrefix}:{' '}
                      {commonBatchMark
                        ? getMarkLabel(commonBatchMark, settings.lang)
                        : dict.markNone}
                    </span>
                    <span className="shrink-0 font-mono-tabular text-[var(--text-muted)]">
                      {validTargetItems.length}
                      {dict.batchMarkCountSuffix}
                    </span>
                  </div>
                  <div className="grid grid-cols-4 gap-1">
                    {MARK_DEFINITIONS.map((def) => {
                      const style = resolveMarkStyle(def.id, settings);
                      const label = getMarkLabel(def.id, settings.lang);
                      const selected = commonBatchMark === def.id;
                      return (
                        <button
                          key={def.id}
                          type="button"
                          title={label}
                          aria-label={label}
                          onClick={() => {
                            onSetItemsMark(
                              validTargetItems,
                              selected ? null : def.id
                            );
                            setBatchMarkMenuOpen(false);
                          }}
                          className={`flex h-8 items-center justify-center transition-colors ${
                            selected
                              ? 'border-2 border-[var(--text-primary)] bg-[var(--bg-elevated)]'
                              : 'border border-[var(--border-main)] bg-[var(--bg-surface)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-hover)]'
                          }`}
                        >
                          <MarkIcon
                            id={def.id}
                            className="h-3.5 w-3.5"
                            color={style.color}
                          />
                        </button>
                      );
                    })}
                  </div>
                  <button
                    type="button"
                    disabled={!anyBatchTargetHasMark}
                    onClick={() => {
                      onSetItemsMark(validTargetItems, null);
                      setBatchMarkMenuOpen(false);
                    }}
                    className="mt-1.5 flex w-full items-center justify-center gap-1 border border-[var(--border-main)] bg-[var(--bg-surface)] py-1 text-[10px] font-medium text-[#DC2626] hover:border-[#DC2626] hover:bg-[var(--bg-elevated)] disabled:opacity-35"
                  >
                    <X className="h-3 w-3" />
                    <span>{dict.markClear}</span>
                  </button>
                </div>
              )}
            </div>

            <button
              type="button"
              disabled={validTargetItems.length === 0 || duplicating || modalBusy}
              onClick={() => void handleDuplicateItems(validTargetItems)}
              title={dict.copySelectedTitle}
              aria-label={dict.copySelectedTitle}
              className="flex h-6 w-5 shrink-0 items-center justify-center border border-[var(--border-main)] bg-[var(--bg-surface)] text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] disabled:opacity-35"
            >
              <Copy className="h-3 w-3" />
            </button>

            <button
              type="button"
              disabled={
                validTargetItems.length === 0 ||
                batchCopyMoveCategories.length === 0 ||
                modalBusy
              }
              onClick={() => openCategoryActionModal('copy_move', actionEntries)}
              title={
                batchCopyMoveCategories.length === 0
                  ? dict.noOtherCategories
                  : dict.copyToCategoryTitle
              }
              aria-label={dict.copyToCategoryTitle}
              className="flex h-6 w-5 shrink-0 items-center justify-center border border-[var(--border-main)] bg-[var(--bg-surface)] text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] disabled:opacity-35"
            >
              <CopyPlus className="h-3 w-3" />
            </button>

            <button
              type="button"
              disabled={
                actionEntries.length === 0 ||
                batchMoveCategories.length === 0 ||
                modalBusy
              }
              onClick={() => openCategoryActionModal('move', actionEntries)}
              title={
                batchMoveCategories.length === 0
                  ? dict.noOtherCategories
                  : dict.moveToCategoryTitle
              }
              aria-label={dict.moveToCategoryTitle}
              className="flex h-6 w-5 shrink-0 items-center justify-center border border-[var(--border-main)] bg-[var(--bg-surface)] text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] disabled:opacity-35"
            >
              <FolderInput className="h-3 w-3" />
            </button>

            <button
              type="button"
              disabled={
                validTargetItems.length === 0 ||
                batchShortcutCategories.length === 0 ||
                modalBusy
              }
              onClick={() => openCategoryActionModal('shortcut', actionEntries)}
              title={
                batchShortcutCategories.length === 0
                  ? dict.noShortcutTargetCategories
                  : dict.createShortcutTitle
              }
              aria-label={dict.createShortcutTitle}
              className="flex h-6 w-5 shrink-0 items-center justify-center border border-[var(--border-main)] bg-[var(--bg-surface)] text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] disabled:opacity-35"
            >
              <FileSymlink className="h-3 w-3" />
            </button>

            <button
              type="button"
              disabled={!someVisibleChecked}
              onClick={() => {
                setBatchMarkMenuOpen(false);
                setCategoryActionModal(null);
                setConfirmBatchDelete(true);
              }}
              title={dict.deleteSelectedTitle}
              aria-label={dict.deleteSelectedTitle}
              className="flex h-6 w-5 shrink-0 items-center justify-center border border-[var(--border-main)] bg-[var(--bg-surface)] text-[var(--text-muted)] transition-colors hover:border-[#DC2626] hover:text-[#DC2626] disabled:opacity-35"
            >
              <Trash2 className="h-3 w-3" />
            </button>
          </div>
        )}
      </div>

      {/* Item List */}
      <div
        key={listRenderKey}
        ref={listScrollRef}
        onScroll={(e) => {
          scrollPosRef.current = {
            contextKey: searchContextKey,
            top: e.currentTarget.scrollTop,
          };
        }}
        className="flex-1 min-h-0 overflow-y-scroll bg-[var(--bg-panel)] p-1.5 [scrollbar-gutter:stable] [overflow-anchor:none]"
      >
        {isLoading && entries.length === 0 ? (
          <div className="h-full w-full" aria-busy="true" />
        ) : !categoryName && !isGlobalSearch ? (
          <div className="px-4 py-12 text-center">
            <p className="text-xs text-[var(--text-muted)]">
              {dict.selectCategoryPrompt}
            </p>
          </div>
        ) : entries.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-4 py-14 text-center">
            <p className="mb-3 text-xs leading-relaxed text-[var(--text-muted)]">
              {trimmedSearchQuery || statusFilter !== 'すべて'
                ? dict.noMatchingFiles
                : dict.noFilesInFolder}
            </p>
            {!trimmedSearchQuery && statusFilter === 'すべて' && !isGlobalSearch && (
              <button
                type="button"
                onClick={onCreateNewItem}
                className="flex items-center gap-1.5 border border-[var(--border-main)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--bg-elevated)] whitespace-nowrap"
              >
                <Plus className="h-3.5 w-3.5" />
                {dict.createNewIdea}
              </button>
            )}
          </div>
        ) : (
          <div className="space-y-1.5">
            {entries.map((entry, idx) => {
              const { item, shortcut } = entry;
              const isShortcut = Boolean(shortcut);
              const isBroken = Boolean(entry.isBrokenShortcut);
              const isSelected = isEntrySelected(entry);
              const isChecked = checkedSet.has(entry.listKey);
              const isConfirming = confirmDeleteKey === entry.listKey;
              const isEditing = editingEntryKey === entry.listKey;
              const itemMark = isBroken ? null : getItemMark(item);
              const markStyle = itemMark
                ? resolveMarkStyle(itemMark, settings)
                : null;
              const isMarkMenuOpen = markMenuEntryKey === entry.listKey;
              const openUpward = entries.length > 3 && idx >= entries.length - 2;

              const currentEntryCat = shortcut
                ? shortcut.categoryName
                : item.categoryName;
              const moveOtherCategories = categories.filter(
                (c) => c.name !== currentEntryCat
              );
              const copyMoveOtherCategories = categories.filter(
                (c) => c.name !== item.categoryName
              );
              const shortcutTargetCategories = categories.filter(
                (c) =>
                  c.name !== item.categoryName &&
                  !shortcutLookupSet.has(
                    `${c.name}::${item.categoryName}::${item.fileName}`
                  )
              );

              const isCategoryGroupMatch =
                isGlobalSearch &&
                Boolean(categoryName) &&
                item.categoryName === categoryName;

              return (
                <div
                  key={entry.listKey}
                  role="button"
                  tabIndex={0}
                  data-cat-group-match={isCategoryGroupMatch ? 'true' : undefined}
                  onClick={(e) => {
                    if (selectMode) {
                      setConfirmBatchDelete(false);
                      onToggleCheckItem(entry.listKey, e.shiftKey);
                    } else if (shortcut) {
                      if (!isBroken) {
                        onSelectShortcut(shortcut, item);
                      }
                    } else {
                      onSelectItem(item);
                    }
                  }}
                  onKeyDown={(e) => {
                    if (e.target !== e.currentTarget) return;
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      if (selectMode) {
                        setConfirmBatchDelete(false);
                        onToggleCheckItem(entry.listKey, e.shiftKey);
                      } else if (shortcut) {
                        if (!isBroken) {
                          onSelectShortcut(shortcut, item);
                        }
                      } else {
                        onSelectItem(item);
                      }
                    }
                  }}
                  className={`group relative block w-full cursor-pointer border px-3 py-2.5 text-left ${
                    selectMode && isChecked
                      ? 'border-[var(--accent)] bg-[var(--bg-elevated)]'
                      : isGlobalSearch
                      ? isCategoryGroupMatch
                        ? `border-[var(--search-cat-border)] border-l-[3px] border-l-[var(--accent)] bg-[var(--search-cat-bg)] ${
                            isSelected
                              ? 'ring-1 ring-inset ring-[var(--border-strong)]'
                              : ''
                          }`
                        : isSelected
                        ? 'border-[var(--border-strong)] border-l-[3px] border-l-[var(--text-primary)] bg-[var(--bg-surface)]'
                        : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:border-[var(--border-main)] hover:bg-[var(--bg-hover)]'
                      : isSelected
                      ? 'border-[var(--border-strong)] border-l-[3px] border-l-[var(--accent)] bg-[var(--bg-elevated)]'
                      : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:border-[var(--border-main)] hover:bg-[var(--bg-hover)]'
                  }`}
                >
                  {/* Global Search Category Label */}
                  {isGlobalSearch && (
                    <div
                      className={`mb-1 flex items-center justify-between gap-2 pl-5.5 text-[11px] ${
                        isCategoryGroupMatch
                          ? 'font-semibold text-[var(--accent)]'
                          : 'font-medium text-[var(--text-muted)]'
                      }`}
                    >
                      <span className="flex min-w-0 items-center gap-1.5">
                        <Folder
                          className={`h-3 w-3 shrink-0 ${
                            isCategoryGroupMatch
                              ? 'text-[var(--accent)]'
                              : 'text-[var(--text-muted)]'
                          }`}
                        />
                        <span
                          className="truncate"
                          title={formatCategoryBreadcrumb(item.categoryName)}
                        >
                          {formatCategoryBreadcrumb(item.categoryName)}
                        </span>
                      </span>
                      {isSelected && (
                        <span className="shrink-0 font-mono-tabular text-[10px] font-semibold tracking-wider text-[var(--text-primary)]">
                          {dict.activeOpenLabel}
                        </span>
                      )}
                    </div>
                  )}

                  {/* Card Top Row: File/Symlink Icon (or Checkbox in Select Mode) + Title + Mark/Rename/Delete */}
                  <div className="mb-1 flex items-center gap-2">
                    {selectMode ? (
                      <span
                        aria-hidden="true"
                        className={`flex h-3.5 w-3.5 shrink-0 items-center justify-center border transition-colors ${
                          isChecked
                            ? 'border-[var(--accent)] bg-[var(--accent)] text-[#090B0E]'
                            : 'border-[var(--border-strong)] bg-[var(--bg-input)] text-transparent'
                        }`}
                      >
                        <Check className="h-2.5 w-2.5 stroke-[3]" />
                      </span>
                    ) : isShortcut ? (
                      <FileSymlink
                        className={`h-3.5 w-3.5 shrink-0 ${
                          isBroken
                            ? 'text-[#DC2626]'
                            : isSelected
                            ? 'text-[var(--accent)]'
                            : 'text-[var(--text-secondary)]'
                        }`}
                      />
                    ) : (
                      <FileText
                        className={`h-3.5 w-3.5 shrink-0 ${
                          isSelected
                            ? 'text-[var(--accent)]'
                            : 'text-[var(--text-muted)]'
                        }`}
                      />
                    )}

                    {isEditing ? (
                      <div
                        className="flex min-w-0 flex-1 items-center gap-1"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <input
                          type="text"
                          autoFocus
                          value={editingTitle}
                          onChange={(e) => setEditingTitle(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              void commitTitleEdit(entry);
                            } else if (e.key === 'Escape') {
                              e.preventDefault();
                              setEditingEntryKey(null);
                            }
                          }}
                          style={{ fontSize: `${itemTitleFontSize}px` }}
                          className="min-w-0 flex-1 border border-[var(--accent)] bg-[var(--bg-input)] px-1.5 py-0.5 font-semibold text-[var(--text-primary)] focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => void commitTitleEdit(entry)}
                          title={dict.saveTitleTitle}
                          className="flex h-5 w-5 shrink-0 items-center justify-center bg-[var(--btn-primary-bg)] text-[var(--btn-primary-text)] hover:bg-[var(--btn-primary-hover)]"
                        >
                          <Check className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingEntryKey(null)}
                          title={dict.cancelEditTitle}
                          className="flex h-5 w-5 shrink-0 items-center justify-center border border-[var(--border-main)] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                        >
                          <X className="h-3 w-3" />
                        </button>
                      </div>
                    ) : (
                      <>
                        {itemMark && markStyle && (
                          <span
                            title={getMarkLabel(itemMark, settings.lang)}
                            className="shrink-0"
                          >
                            <MarkIcon
                              id={itemMark}
                              className="h-3.5 w-3.5"
                              color={markStyle.color}
                            />
                          </span>
                        )}
                        <h3
                          onDoubleClick={(e) => {
                            if (selectMode || isBroken) return;
                            e.stopPropagation();
                            startEditingTitle(entry);
                          }}
                          title={item.title}
                          style={{ fontSize: `${itemTitleFontSize}px` }}
                          className={`min-w-0 flex-1 truncate font-semibold ${
                            isBroken
                              ? 'text-[var(--text-muted)] line-through'
                              : 'text-[var(--text-primary)]'
                          }`}
                        >
                          {renderHighlightedText(item.title, searchQuery, false)}
                        </h3>

                        {!selectMode &&
                          (isConfirming ? (
                            <div
                              className="flex shrink-0 items-center gap-1"
                              onClick={(e) => e.stopPropagation()}
                            >
                              <button
                                type="button"
                                onClick={async () => {
                                  await onDeleteEntries([entry]);
                                  setConfirmDeleteKey(null);
                                }}
                                className="bg-[#DC2626] px-1.5 py-0.5 text-[10px] font-medium text-white hover:bg-[#EF4444] whitespace-nowrap"
                              >
                                {dict.deleteBtn}
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteKey(null)}
                                className="border border-[var(--border-main)] px-1.5 py-0.5 text-[10px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] whitespace-nowrap"
                              >
                                {dict.cancelBtn}
                              </button>
                            </div>
                          ) : (
                            <div
                              className={`relative flex shrink-0 items-center gap-1 transition-opacity ${
                                isSelected || isMarkMenuOpen
                                  ? 'opacity-100'
                                  : 'opacity-50 group-hover:opacity-100'
                              }`}
                              onClick={(e) => e.stopPropagation()}
                            >
                              {!isBroken && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setMarkMenuEntryKey((prev) =>
                                      prev === entry.listKey
                                        ? null
                                        : entry.listKey
                                    );
                                  }}
                                  title={dict.markSetTitle}
                                  aria-label={dict.markSetTitle}
                                  className="p-0.5 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                                >
                                  {itemMark && markStyle ? (
                                    <MarkIcon
                                      id={itemMark}
                                      className="h-3 w-3"
                                      color={markStyle.color}
                                    />
                                  ) : (
                                    <Bookmark className="h-3 w-3" />
                                  )}
                                </button>
                              )}
                              {!isBroken && (
                                <button
                                  type="button"
                                  onClick={() => startEditingTitle(entry)}
                                  title={dict.editTitleTitle}
                                  aria-label={dict.editTitleTitle}
                                  className="p-0.5 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                                >
                                  <Pencil className="h-3 w-3" />
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingEntryKey(null);
                                  setMarkMenuEntryKey(null);
                                  setConfirmDeleteKey(entry.listKey);
                                }}
                                title={
                                  isShortcut
                                    ? dict.deleteShortcutTitle
                                    : dict.deleteFileTitle
                                }
                                aria-label={
                                  isShortcut
                                    ? dict.deleteShortcutTitle
                                    : dict.deleteFileTitle
                                }
                                className="p-0.5 text-[var(--text-muted)] hover:text-[#DC2626]"
                              >
                                <Trash2 className="h-3 w-3" />
                              </button>

                              {isMarkMenuOpen && !isBroken && (
                                <div
                                  ref={markPopoverRef}
                                  className={`absolute right-0 z-50 w-48 border border-[var(--border-strong)] bg-[var(--bg-panel)] p-2 shadow-lg ${
                                    openUpward
                                      ? 'bottom-full mb-1'
                                      : 'top-full mt-1'
                                  }`}
                                >
                                  <div className="mb-1.5 border-b border-[var(--border-main)] pb-1 text-[10px] font-semibold text-[var(--text-primary)]">
                                    {dict.markCurrentPrefix}:{' '}
                                    {itemMark
                                      ? getMarkLabel(itemMark, settings.lang)
                                      : dict.markNone}
                                  </div>
                                  <div className="grid grid-cols-4 gap-1">
                                    {MARK_DEFINITIONS.map((def) => {
                                      const style = resolveMarkStyle(
                                        def.id,
                                        settings
                                      );
                                      const label = getMarkLabel(
                                        def.id,
                                        settings.lang
                                      );
                                      const selected = itemMark === def.id;
                                      return (
                                        <button
                                          key={def.id}
                                          type="button"
                                          title={label}
                                          aria-label={label}
                                          onClick={() => {
                                            onSetItemMark(
                                              item,
                                              selected ? null : def.id
                                            );
                                            setMarkMenuEntryKey(null);
                                          }}
                                          className={`flex h-8 items-center justify-center transition-colors ${
                                            selected
                                              ? 'border-2 border-[var(--text-primary)] bg-[var(--bg-elevated)]'
                                              : 'border border-[var(--border-main)] bg-[var(--bg-surface)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-hover)]'
                                          }`}
                                        >
                                          <MarkIcon
                                            id={def.id}
                                            className="h-3.5 w-3.5"
                                            color={style.color}
                                          />
                                        </button>
                                      );
                                    })}
                                  </div>
                                  <button
                                    type="button"
                                    disabled={!itemMark}
                                    onClick={() => {
                                      onSetItemMark(item, null);
                                      setMarkMenuEntryKey(null);
                                    }}
                                    className="mt-1.5 flex w-full items-center justify-center gap-1 border border-[var(--border-main)] bg-[var(--bg-surface)] py-1 text-[10px] font-medium text-[#DC2626] hover:border-[#DC2626] hover:bg-[var(--bg-elevated)] disabled:opacity-35"
                                  >
                                    <X className="h-3 w-3" />
                                    <span>{dict.markClear}</span>
                                  </button>
                                </div>
                              )}
                            </div>
                          ))}
                      </>
                    )}
                  </div>

                  {/* Row 2: Metadata / Shortcut Badge + File Operations */}
                  <div className="mb-1.5 flex flex-wrap items-center justify-between gap-x-2 gap-y-1 pl-5.5 font-mono-tabular text-[11px] text-[var(--text-muted)]">
                    <div className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5">
                      {shortcut && (
                        <>
                          <span className="border border-[var(--border-strong)] bg-[var(--bg-panel)] px-1 py-0 text-[9px] font-semibold tracking-wider text-[var(--text-secondary)]">
                            {dict.shortcutBadge}
                          </span>
                          <span
                            title={formatCategoryBreadcrumb(
                              shortcut.sourceCategoryName
                            )}
                            className="max-w-[115px] truncate text-[10px] text-[var(--text-muted)]"
                          >
                            ← {getCategoryLeafName(shortcut.sourceCategoryName)}
                          </span>
                        </>
                      )}
                      {isBroken ? (
                        <span className="text-[10px] font-medium text-[#DC2626]">
                          {dict.shortcutBrokenTitle}
                        </span>
                      ) : (
                        <>
                          <span
                            className={`font-semibold ${getStatusTextClass(item.status)}`}
                          >
                            {dict.statusMap[item.status]}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>{formatDateTime(item.updatedAt)}</span>
                          <span aria-hidden="true">·</span>
                          <span>.{item.extension}</span>
                        </>
                      )}
                    </div>

                    {!selectMode && !isConfirming && (
                      <div
                        className={`flex shrink-0 items-center gap-1 transition-opacity ${
                          isSelected
                            ? 'opacity-100'
                            : 'opacity-45 group-hover:opacity-100'
                        }`}
                        onClick={(e) => e.stopPropagation()}
                      >
                        {shortcut && !isBroken && (
                          <button
                            type="button"
                            onClick={() => onJumpToShortcutSource(shortcut)}
                            title={dict.jumpToShortcutSourceTitle}
                            aria-label={dict.jumpToShortcutSourceTitle}
                            className="p-0.5 text-[var(--text-muted)] hover:text-[var(--accent)]"
                          >
                            <ExternalLink className="h-3 w-3" />
                          </button>
                        )}
                        {!isBroken && (
                          <button
                            type="button"
                            disabled={duplicating || modalBusy}
                            onClick={() => void handleDuplicateItems([item])}
                            title={dict.copyItemTitle}
                            aria-label={dict.copyItemTitle}
                            className="p-0.5 text-[var(--text-muted)] hover:text-[var(--text-primary)] disabled:opacity-35"
                          >
                            <Copy className="h-3 w-3" />
                          </button>
                        )}
                        {!isBroken && (
                          <button
                            type="button"
                            disabled={
                              copyMoveOtherCategories.length === 0 || modalBusy
                            }
                            onClick={() =>
                              openCategoryActionModal('copy_move', [entry])
                            }
                            title={
                              copyMoveOtherCategories.length === 0
                                ? dict.noOtherCategories
                                : dict.copyToCategoryTitle
                            }
                            aria-label={dict.copyToCategoryTitle}
                            className="p-0.5 text-[var(--text-muted)] hover:text-[var(--text-primary)] disabled:opacity-35"
                          >
                            <CopyPlus className="h-3 w-3" />
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={
                            moveOtherCategories.length === 0 || modalBusy
                          }
                          onClick={() => openCategoryActionModal('move', [entry])}
                          title={
                            moveOtherCategories.length === 0
                              ? dict.noOtherCategories
                              : dict.moveToCategoryTitle
                          }
                          aria-label={dict.moveToCategoryTitle}
                          className="p-0.5 text-[var(--text-muted)] hover:text-[var(--text-primary)] disabled:opacity-35"
                        >
                          <FolderInput className="h-3 w-3" />
                        </button>
                        {!isBroken && (
                          <button
                            type="button"
                            disabled={
                              shortcutTargetCategories.length === 0 || modalBusy
                            }
                            onClick={() =>
                              openCategoryActionModal('shortcut', [entry])
                            }
                            title={
                              shortcutTargetCategories.length === 0
                                ? dict.noShortcutTargetCategories
                                : dict.createShortcutTitle
                            }
                            aria-label={dict.createShortcutTitle}
                            className="p-0.5 text-[var(--text-muted)] hover:text-[var(--text-primary)] disabled:opacity-35"
                          >
                            <FileSymlink className="h-3 w-3" />
                          </button>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Preview Row */}
                  {isBroken ? (
                    <p className="line-clamp-2 pl-5.5 text-[11px] leading-relaxed text-[var(--text-muted)]">
                      {dict.shortcutBrokenDesc} (
                      {shortcut
                        ? `${formatCategoryBreadcrumb(shortcut.sourceCategoryName)} / ${shortcut.sourceFileName}`
                        : ''}
                      )
                    </p>
                  ) : (
                    <p className="line-clamp-2 pl-5.5 text-xs leading-relaxed text-[var(--text-secondary)]">
                      {renderHighlightedText(
                        buildSearchSnippet(item, searchQuery),
                        searchQuery,
                        false
                      )}
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Contextual Multi-Select Action Footer */}
      {selectMode && entries.length > 0 && (
        <div className="relative flex shrink-0 items-center justify-between gap-2 border-t border-[var(--border-strong)] bg-[var(--bg-surface)] px-2.5 py-2">
          <span className="truncate font-mono-tabular text-[11px] font-semibold text-[var(--text-secondary)]">
            {checkedVisibleEntries.length}
            {dict.selectedCountSuffix}
          </span>

          <div className="relative flex shrink-0 items-center gap-1">
            <button
              type="button"
              disabled={
                validTargetItems.length === 0 || duplicating || modalBusy
              }
              onClick={() => void handleDuplicateItems(validTargetItems)}
              title={dict.copySelectedTitle}
              aria-label={dict.copySelectedTitle}
              className="flex h-7 items-center gap-1 border border-[var(--border-main)] bg-[var(--bg-panel)] px-2 font-mono-tabular text-[11px] font-semibold text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--bg-elevated)] disabled:opacity-35 whitespace-nowrap"
            >
              <Copy className="h-3.5 w-3.5 shrink-0" />
              {showFooterLabels && <span>{dict.copySelectedBtn}</span>}
            </button>

            <button
              type="button"
              disabled={
                validTargetItems.length === 0 ||
                batchCopyMoveCategories.length === 0 ||
                modalBusy
              }
              onClick={() =>
                openCategoryActionModal('copy_move', checkedVisibleEntries)
              }
              title={
                batchCopyMoveCategories.length === 0
                  ? dict.noOtherCategories
                  : dict.copyToCategoryTitle
              }
              aria-label={dict.copyToCategoryTitle}
              className="flex h-7 items-center gap-1 border border-[var(--border-main)] bg-[var(--bg-panel)] px-2 font-mono-tabular text-[11px] font-semibold text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--bg-elevated)] disabled:opacity-35 whitespace-nowrap"
            >
              <CopyPlus className="h-3.5 w-3.5 shrink-0" />
              {showFooterLabels && <span>{dict.copyToCategoryBtn}</span>}
            </button>

            <button
              type="button"
              disabled={
                !someVisibleChecked ||
                batchMoveCategories.length === 0 ||
                modalBusy
              }
              onClick={() =>
                openCategoryActionModal('move', checkedVisibleEntries)
              }
              title={
                batchMoveCategories.length === 0
                  ? dict.noOtherCategories
                  : dict.moveToCategoryTitle
              }
              aria-label={dict.moveToCategoryTitle}
              className="flex h-7 items-center gap-1 border border-[var(--btn-accent-bg)] bg-[var(--btn-accent-bg)] px-2 font-mono-tabular text-[11px] font-semibold text-[var(--btn-accent-text)] transition-colors hover:bg-[var(--btn-accent-hover)] disabled:opacity-35 whitespace-nowrap"
            >
              <FolderInput className="h-3.5 w-3.5 shrink-0" />
              <span>{dict.moveToCategoryBtn}</span>
            </button>

            <button
              type="button"
              disabled={
                validTargetItems.length === 0 ||
                batchShortcutCategories.length === 0 ||
                modalBusy
              }
              onClick={() =>
                openCategoryActionModal('shortcut', checkedVisibleEntries)
              }
              title={
                batchShortcutCategories.length === 0
                  ? dict.noShortcutTargetCategories
                  : dict.createShortcutTitle
              }
              aria-label={dict.createShortcutTitle}
              className="flex h-7 items-center gap-1 border border-[var(--border-main)] bg-[var(--bg-panel)] px-2 font-mono-tabular text-[11px] font-semibold text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--bg-elevated)] disabled:opacity-35 whitespace-nowrap"
            >
              <FileSymlink className="h-3.5 w-3.5 shrink-0" />
              {showFooterLabels && <span>{dict.createShortcutBtn}</span>}
            </button>
          </div>
        </div>
      )}

      {categoryActionModal && categoryActionModal.entries.length > 0 && (() => {
        const { mode, entries: targetEntries } = categoryActionModal;
        const targetItems = extractUniqueValidItems(targetEntries);
        const allShortcutsOnly =
          mode === 'move' && targetEntries.every((e) => Boolean(e.shortcut));

        const summarySource =
          mode === 'move'
            ? targetEntries.map((e) => e.item.title || e.item.fileName)
            : targetItems.map((it) => it.title || it.fileName);
        const summary =
          summarySource.length === 1
            ? summarySource[0]
            : summarySource.join(', ');
        const sourceCount =
          mode === 'move' ? targetEntries.length : targetItems.length;

        const title =
          mode === 'copy_move'
            ? dict.copyItemModalTitle
            : mode === 'shortcut'
            ? dict.shortcutModalTitle
            : allShortcutsOnly
            ? dict.moveShortcutModalTitle
            : dict.moveItemModalTitle;

        const targetLabel =
          mode === 'copy_move'
            ? dict.copyTargetCategoryLabel
            : mode === 'shortcut'
            ? dict.shortcutTargetCategoryLabel
            : dict.moveTargetCategoryLabel;

        const confirmLabel =
          mode === 'copy_move'
            ? dict.copyConfirmBtn
            : mode === 'shortcut'
            ? dict.shortcutConfirmBtn
            : dict.moveConfirmBtn;

        const confirmBusyLabel =
          mode === 'copy_move'
            ? dict.copyingConfirmBtn
            : mode === 'shortcut'
            ? dict.creatingShortcutConfirmBtn
            : dict.movingConfirmBtn;

        const modalSourceCats = new Set(
          mode === 'move'
            ? targetEntries.map((e) =>
                e.shortcut ? e.shortcut.categoryName : e.item.categoryName
              )
            : targetItems.map((it) => it.categoryName)
        );
        const singleSourceCat =
          modalSourceCats.size === 1
            ? Array.from(modalSourceCats)[0]
            : null;

        const getModalRowMeta = (cat: CategoryEntry): CategoryMoveRowMeta => {
          if (mode === 'move' || mode === 'copy_move') {
            const isCurrent = singleSourceCat === cat.name;
            return {
              disabled: isCurrent,
              isCurrent,
              showItemCount: true,
            };
          }

          // shortcut mode: disable if every target item is already in cat.name OR already has a shortcut in cat.name
          const allAreOrigin = targetItems.every(
            (it) => it.categoryName === cat.name
          );
          const allAlreadyLinked =
            !allAreOrigin &&
            targetItems.every(
              (it) =>
                it.categoryName === cat.name ||
                shortcutLookupSet.has(
                  `${cat.name}::${it.categoryName}::${it.fileName}`
                )
            );
          return {
            disabled: allAreOrigin || allAlreadyLinked,
            isCurrent: allAreOrigin,
            customBadge: allAlreadyLinked
              ? dict.shortcutAlreadyExistsBadge
              : undefined,
            showItemCount: true,
          };
        };

        return (
          <CategoryMoveModal
            open={true}
            title={title}
            sourceLabel={dict.moveCategorySourceLabel}
            sourceCount={sourceCount}
            sourceSummary={summary}
            targetLabel={targetLabel}
            confirmLabel={confirmLabel}
            confirmBusyLabel={confirmBusyLabel}
            categories={categories}
            busy={modalBusy}
            error={modalError}
            dict={dict}
            getRowMeta={getModalRowMeta}
            onSelectCategory={(catName) =>
              void executeCategoryAction(categoryActionModal, catName)
            }
            onClose={() => {
              if (!modalBusy) {
                setCategoryActionModal(null);
                setModalError(null);
              }
            }}
          />
        );
      })()}
    </section>
  );
};
