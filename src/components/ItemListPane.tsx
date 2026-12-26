import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Bookmark,
  Check,
  ChevronsDown,
  ChevronsUp,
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
  formatCategoryDisplayOption,
} from '../lib/categoryPath';

interface ItemListPaneProps {
  width: number;
  dict: UiDictionary;
  categoryName: string | null;
  categories: CategoryEntry[];
  items: WorkspaceItem[];
  selectedItemId: string | null;
  checkedItemIds: string[];
  statusFilter: ItemStatus | 'すべて';
  sortOption: SortOption;
  searchQuery: string;
  isGlobalSearch?: boolean;
  isLoading?: boolean;
  onSelectItem: (item: WorkspaceItem) => void;
  onToggleCheckItem: (itemId: string, shiftKey: boolean) => void;
  onToggleCheckAll: () => void;
  onClearCheckedItems: () => void;
  onMoveItems: (direction: MoveDirection) => void;
  onMoveItemsToCategory: (
    items: WorkspaceItem[],
    targetCategory: string
  ) => Promise<void>;
  onDeleteItems: (items: WorkspaceItem[]) => Promise<void>;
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

export const ItemListPane: React.FC<ItemListPaneProps> = ({
  width,
  dict,
  categoryName,
  categories,
  items,
  selectedItemId,
  checkedItemIds,
  statusFilter,
  sortOption,
  searchQuery,
  isGlobalSearch = false,
  isLoading = false,
  onSelectItem,
  onToggleCheckItem,
  onToggleCheckAll,
  onClearCheckedItems,
  onMoveItems,
  onMoveItemsToCategory,
  onDeleteItems,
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
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [confirmBatchDelete, setConfirmBatchDelete] = useState(false);
  const [editingItemId, setEditingItemId] = useState<string | null>(null);
  const [editingTitle, setEditingTitle] = useState('');
  const [markMenuItemId, setMarkMenuItemId] = useState<string | null>(null);
  const [batchMarkMenuOpen, setBatchMarkMenuOpen] = useState(false);
  const [moveMenuOpen, setMoveMenuOpen] = useState(false);
  const [bottomMoveMenuOpen, setBottomMoveMenuOpen] = useState(false);
  const [moveMenuItemId, setMoveMenuItemId] = useState<string | null>(null);
  const [movingToCategory, setMovingToCategory] = useState(false);
  const dragCounterRef = useRef(0);
  const markPopoverRef = useRef<HTMLDivElement | null>(null);
  const batchMarkPopoverRef = useRef<HTMLDivElement | null>(null);
  const movePopoverRef = useRef<HTMLDivElement | null>(null);
  const bottomMovePopoverRef = useRef<HTMLDivElement | null>(null);
  const cardMovePopoverRef = useRef<HTMLDivElement | null>(null);
  const listScrollRef = useRef<HTMLDivElement | null>(null);
  const scrollPosRef = useRef<{ contextKey: string; top: number }>({
    contextKey: '',
    top: 0,
  });
  const prevCategoryRef = useRef<string | null>(categoryName);
  const itemTitleFontSize = settings.itemTitleFontSize ?? 13;
  const trimmedSearchQuery = searchQuery.trim();
  const searchContextKey = `${isGlobalSearch ? 'global' : `cat:${categoryName ?? 'none'}`}::${trimmedSearchQuery}::${statusFilter}`;
  const listRenderKey = `${searchContextKey}::${categoryName ?? 'none'}::${items.length}`;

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
    setConfirmDeleteId(null);
    setConfirmBatchDelete(false);
    setEditingItemId(null);
    setMarkMenuItemId(null);
    setBatchMarkMenuOpen(false);
    setMoveMenuOpen(false);
    setBottomMoveMenuOpen(false);
    setMoveMenuItemId(null);
  }, [categoryName, isGlobalSearch]);

  useEffect(() => {
    if (!markMenuItemId) return;
    const handleOutside = (e: MouseEvent) => {
      if (
        markPopoverRef.current &&
        !markPopoverRef.current.contains(e.target as Node)
      ) {
        setMarkMenuItemId(null);
      }
    };
    window.addEventListener('mousedown', handleOutside);
    return () => window.removeEventListener('mousedown', handleOutside);
  }, [markMenuItemId]);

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

  useEffect(() => {
    if (!moveMenuOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (
        movePopoverRef.current &&
        !movePopoverRef.current.contains(e.target as Node)
      ) {
        setMoveMenuOpen(false);
      }
    };
    window.addEventListener('mousedown', handleOutside);
    return () => window.removeEventListener('mousedown', handleOutside);
  }, [moveMenuOpen]);

  useEffect(() => {
    if (!bottomMoveMenuOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (
        bottomMovePopoverRef.current &&
        !bottomMovePopoverRef.current.contains(e.target as Node)
      ) {
        setBottomMoveMenuOpen(false);
      }
    };
    window.addEventListener('mousedown', handleOutside);
    return () => window.removeEventListener('mousedown', handleOutside);
  }, [bottomMoveMenuOpen]);

  useEffect(() => {
    if (!moveMenuItemId) return;
    const handleOutside = (e: MouseEvent) => {
      if (
        cardMovePopoverRef.current &&
        !cardMovePopoverRef.current.contains(e.target as Node)
      ) {
        setMoveMenuItemId(null);
      }
    };
    window.addEventListener('mousedown', handleOutside);
    return () => window.removeEventListener('mousedown', handleOutside);
  }, [moveMenuItemId]);

  const checkedSet = new Set(checkedItemIds);
  const checkedVisibleItems = items.filter((it) => checkedSet.has(it.id));
  const allVisibleChecked =
    items.length > 0 && checkedVisibleItems.length === items.length;
  const someVisibleChecked = checkedVisibleItems.length > 0;
  const hasMovableTarget =
    items.length > 1 &&
    (someVisibleChecked ||
      (selectedItemId !== null && items.some((it) => it.id === selectedItemId)));

  const activeItem =
    selectedItemId !== null
      ? items.find((it) => it.id === selectedItemId) ?? null
      : null;
  const batchMarkTargets = someVisibleChecked
    ? checkedVisibleItems
    : activeItem
    ? [activeItem]
    : [];
  const batchSourceCategories = new Set(
    batchMarkTargets.map((it) => it.categoryName)
  );
  const batchMoveCategories =
    batchSourceCategories.size === 1
      ? categories.filter((c) => !batchSourceCategories.has(c.name))
      : categories;
  const canReorder = hasMovableTarget && !isGlobalSearch;
  const commonBatchMark: MarkId | null = (() => {
    if (batchMarkTargets.length === 0) return null;
    const first = getItemMark(batchMarkTargets[0]);
    if (!first) return null;
    return batchMarkTargets.every((it) => getItemMark(it) === first)
      ? first
      : null;
  })();
  const commonBatchMarkStyle = commonBatchMark
    ? resolveMarkStyle(commonBatchMark, settings)
    : null;
  const anyBatchTargetHasMark = batchMarkTargets.some(
    (it) => getItemMark(it) !== null
  );

  const executeMoveToCategory = async (
    targets: WorkspaceItem[],
    targetCategory: string
  ) => {
    if (movingToCategory || targets.length === 0) return;
    setMovingToCategory(true);
    try {
      await onMoveItemsToCategory(targets, targetCategory);
      setMoveMenuOpen(false);
      setBottomMoveMenuOpen(false);
      setMoveMenuItemId(null);
    } finally {
      setMovingToCategory(false);
    }
  };

  const toggleSelectMode = () => {
    setConfirmBatchDelete(false);
    setConfirmDeleteId(null);
    setEditingItemId(null);
    setMarkMenuItemId(null);
    setBatchMarkMenuOpen(false);
    setMoveMenuOpen(false);
    setBottomMoveMenuOpen(false);
    setMoveMenuItemId(null);
    if (selectMode) {
      setSelectMode(false);
      onClearCheckedItems();
    } else {
      setSelectMode(true);
    }
  };

  const startEditingTitle = (item: WorkspaceItem) => {
    setConfirmDeleteId(null);
    setEditingItemId(item.id);
    setEditingTitle(item.title);
  };

  const commitTitleEdit = async (item: WorkspaceItem) => {
    const trimmed = editingTitle.trim();
    setEditingItemId(null);
    if (!trimmed || trimmed === item.title) return;
    await onRenameItemTitle(item, trimmed);
  };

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
          {!(isLoading && items.length === 0) && (
            <span className="font-mono-tabular text-[11px] text-[var(--text-muted)]">
              ({items.length})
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

      {/* Row 3: Select Mode / Reorder / Batch Delete Action Bar */}
      <div className="flex h-9 shrink-0 items-center justify-between gap-1.5 border-b border-[var(--border-strong)] bg-[var(--bg-panel)] px-2.5">
        <div className="flex min-w-0 items-center gap-1.5">
          <button
            type="button"
            disabled={items.length === 0}
            onClick={toggleSelectMode}
            title={dict.selectModeTitle}
            aria-pressed={selectMode}
            className={`flex h-6 items-center gap-1 border px-2 text-[10px] font-semibold transition-colors whitespace-nowrap disabled:opacity-40 ${
              selectMode
                ? 'border-[var(--btn-primary-bg)] bg-[var(--btn-primary-bg)] text-[var(--btn-primary-text)]'
                : 'border-[var(--border-main)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]'
            }`}
          >
            <span>{dict.selectModeBtn}</span>
          </button>

          {selectMode && (
            <button
              type="button"
              disabled={items.length === 0}
              onClick={() => {
                setConfirmBatchDelete(false);
                onToggleCheckAll();
              }}
              title={dict.selectAllTitle}
              className="flex items-center gap-1.5 text-[11px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] disabled:opacity-40"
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
              <span className="font-mono-tabular text-[11px]">
                {checkedVisibleItems.length}/{items.length}
              </span>
            </button>
          )}
        </div>

        {confirmBatchDelete && someVisibleChecked ? (
          <div className="flex items-center gap-1">
            <span className="mr-0.5 font-mono-tabular text-[10px] text-[var(--text-secondary)]">
              ({checkedVisibleItems.length})
            </span>
            <button
              type="button"
              onClick={async () => {
                await onDeleteItems(checkedVisibleItems);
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
          <div className="flex shrink-0 items-center gap-0.5">
            <button
              type="button"
              disabled={!canReorder}
              onClick={() => onMoveItems('top')}
              title={dict.moveTopTitle}
              aria-label={dict.moveTopTitle}
              className="flex h-6 w-5 items-center justify-center border border-[var(--border-main)] bg-[var(--bg-surface)] text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--bg-elevated)] disabled:opacity-35"
            >
              <ChevronsUp className="h-3 w-3" />
            </button>
            <button
              type="button"
              disabled={!canReorder}
              onClick={() => onMoveItems('up')}
              title={dict.moveUpTitle}
              aria-label={dict.moveUpTitle}
              className="flex h-6 w-5 items-center justify-center border border-[var(--border-main)] bg-[var(--bg-surface)] text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--bg-elevated)] disabled:opacity-35"
            >
              <ArrowUp className="h-3 w-3" />
            </button>
            <button
              type="button"
              disabled={!canReorder}
              onClick={() => onMoveItems('down')}
              title={dict.moveDownTitle}
              aria-label={dict.moveDownTitle}
              className="flex h-6 w-5 items-center justify-center border border-[var(--border-main)] bg-[var(--bg-surface)] text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--bg-elevated)] disabled:opacity-35"
            >
              <ArrowDown className="h-3 w-3" />
            </button>
            <button
              type="button"
              disabled={!canReorder}
              onClick={() => onMoveItems('bottom')}
              title={dict.moveBottomTitle}
              aria-label={dict.moveBottomTitle}
              className="flex h-6 w-5 items-center justify-center border border-[var(--border-main)] bg-[var(--bg-surface)] text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--bg-elevated)] disabled:opacity-35"
            >
              <ChevronsDown className="h-3 w-3" />
            </button>

            <span className="mx-0.5 h-4 w-px bg-[var(--border-main)]" />

            <div ref={batchMarkPopoverRef} className="relative">
              <button
                type="button"
                disabled={batchMarkTargets.length === 0}
                onClick={() => {
                  setConfirmBatchDelete(false);
                  setMarkMenuItemId(null);
                  setBatchMarkMenuOpen((v) => !v);
                }}
                title={dict.batchMarkTitle}
                aria-label={dict.batchMarkTitle}
                aria-expanded={batchMarkMenuOpen}
                className={`flex h-6 w-6 items-center justify-center border transition-colors disabled:opacity-35 ${
                  batchMarkMenuOpen || commonBatchMark
                    ? 'border-[var(--border-strong)] bg-[var(--bg-elevated)] text-[var(--text-primary)]'
                    : 'border-[var(--border-main)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]'
                }`}
              >
                {commonBatchMark && commonBatchMarkStyle ? (
                  <MarkIcon
                    id={commonBatchMark}
                    className="h-3.5 w-3.5"
                    color={commonBatchMarkStyle.color}
                  />
                ) : (
                  <Bookmark className="h-3.5 w-3.5" />
                )}
              </button>

              {batchMarkMenuOpen && batchMarkTargets.length > 0 && (
                <div className="absolute right-0 top-full z-50 mt-1 w-52 border border-[var(--border-strong)] bg-[var(--bg-panel)] p-2 shadow-lg">
                  <div className="mb-1.5 flex items-center justify-between gap-2 border-b border-[var(--border-main)] pb-1 text-[10px] font-semibold text-[var(--text-primary)]">
                    <span className="truncate">
                      {dict.markCurrentPrefix}:{' '}
                      {commonBatchMark
                        ? getMarkLabel(commonBatchMark, settings.lang)
                        : dict.markNone}
                    </span>
                    <span className="shrink-0 font-mono-tabular text-[var(--text-muted)]">
                      {batchMarkTargets.length}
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
                              batchMarkTargets,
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
                      onSetItemsMark(batchMarkTargets, null);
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

            <div ref={movePopoverRef} className="relative">
              <button
                type="button"
                disabled={
                  batchMarkTargets.length === 0 ||
                  batchMoveCategories.length === 0 ||
                  movingToCategory
                }
                onClick={() => {
                  setConfirmBatchDelete(false);
                  setBatchMarkMenuOpen(false);
                  setMarkMenuItemId(null);
                  setMoveMenuItemId(null);
                  setBottomMoveMenuOpen(false);
                  setMoveMenuOpen((v) => !v);
                }}
                title={
                  batchMoveCategories.length === 0
                    ? dict.noOtherCategories
                    : dict.moveToCategoryTitle
                }
                aria-label={dict.moveToCategoryTitle}
                aria-expanded={moveMenuOpen}
                className={`flex h-6 w-6 items-center justify-center border transition-colors disabled:opacity-35 ${
                  moveMenuOpen
                    ? 'border-[var(--border-strong)] bg-[var(--bg-elevated)] text-[var(--text-primary)]'
                    : 'border-[var(--border-main)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]'
                }`}
              >
                <FolderInput className="h-3.5 w-3.5" />
              </button>

              {moveMenuOpen && batchMarkTargets.length > 0 && (
                <div className="absolute right-0 top-full z-50 mt-1 w-56 border border-[var(--border-strong)] bg-[var(--bg-panel)] p-2 shadow-lg">
                  <div className="mb-1.5 flex items-center justify-between gap-2 border-b border-[var(--border-main)] pb-1 text-[10px] font-semibold text-[var(--text-primary)]">
                    <span className="truncate">{dict.moveTargetCategoryLabel}</span>
                    <span className="shrink-0 font-mono-tabular text-[var(--text-muted)]">
                      {batchMarkTargets.length}
                      {dict.batchMarkCountSuffix}
                    </span>
                  </div>
                  <div className="max-h-56 space-y-0.5 overflow-y-auto">
                    {batchMoveCategories.map((cat) => (
                      <button
                        key={cat.name}
                        type="button"
                        disabled={movingToCategory}
                        onClick={() =>
                          void executeMoveToCategory(batchMarkTargets, cat.name)
                        }
                        className="flex w-full items-center justify-between gap-2 border border-transparent px-2 py-1.5 text-left text-[11px] text-[var(--text-primary)] transition-colors hover:border-[var(--border-main)] hover:bg-[var(--bg-hover)] disabled:opacity-40"
                      >
                        <span className="flex min-w-0 flex-1 items-center gap-1.5">
                          <Folder className="h-3 w-3 shrink-0 text-[var(--accent)]" />
                          <span
                            className="truncate"
                            title={formatCategoryBreadcrumb(cat.name)}
                          >
                            {formatCategoryDisplayOption(cat.name)}
                          </span>
                        </span>
                        <span className="shrink-0 font-mono-tabular text-[10px] text-[var(--text-muted)]">
                          {cat.itemCount}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>

            <button
              type="button"
              disabled={!someVisibleChecked}
              onClick={() => {
                setBatchMarkMenuOpen(false);
                setMoveMenuOpen(false);
                setBottomMoveMenuOpen(false);
                setConfirmBatchDelete(true);
              }}
              title={dict.deleteSelectedTitle}
              aria-label={dict.deleteSelectedTitle}
              className="flex h-6 w-6 items-center justify-center border border-[var(--border-main)] bg-[var(--bg-surface)] text-[var(--text-muted)] transition-colors hover:border-[#DC2626] hover:text-[#DC2626] disabled:opacity-35"
            >
              <Trash2 className="h-3.5 w-3.5" />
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
        {isLoading && items.length === 0 ? (
          <div className="h-full w-full" aria-busy="true" />
        ) : !categoryName && !isGlobalSearch ? (
          <div className="px-4 py-12 text-center">
            <p className="text-xs text-[var(--text-muted)]">
              {dict.selectCategoryPrompt}
            </p>
          </div>
        ) : items.length === 0 ? (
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
            {items.map((item, idx) => {
              const isSelected = item.id === selectedItemId;
              const isChecked = checkedSet.has(item.id);
              const isConfirming = confirmDeleteId === item.id;
              const isEditing = editingItemId === item.id;
              const itemMark = getItemMark(item);
              const markStyle = itemMark
                ? resolveMarkStyle(itemMark, settings)
                : null;
              const isMarkMenuOpen = markMenuItemId === item.id;
              const openUpward = items.length > 3 && idx >= items.length - 2;
              const cardOtherCategories = categories.filter(
                (c) => c.name !== item.categoryName
              );

              const isCategoryGroupMatch =
                isGlobalSearch &&
                Boolean(categoryName) &&
                item.categoryName === categoryName;

              return (
                <div
                  key={item.id}
                  role="button"
                  tabIndex={0}
                  data-cat-group-match={isCategoryGroupMatch ? 'true' : undefined}
                  onClick={(e) => {
                    if (selectMode) {
                      setConfirmBatchDelete(false);
                      onToggleCheckItem(item.id, e.shiftKey);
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
                        onToggleCheckItem(item.id, e.shiftKey);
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
                  {/* Global Search Category Label (highlights all hits in selected category, distinct from active-open badge) */}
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

                  {/* Card Top Row: File Icon (or Checkbox in Select Mode) + Title + Actions */}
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
                              void commitTitleEdit(item);
                            } else if (e.key === 'Escape') {
                              e.preventDefault();
                              setEditingItemId(null);
                            }
                          }}
                          style={{ fontSize: `${itemTitleFontSize}px` }}
                          className="min-w-0 flex-1 border border-[var(--accent)] bg-[var(--bg-input)] px-1.5 py-0.5 font-semibold text-[var(--text-primary)] focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => void commitTitleEdit(item)}
                          title={dict.saveTitleTitle}
                          className="flex h-5 w-5 shrink-0 items-center justify-center bg-[var(--btn-primary-bg)] text-[var(--btn-primary-text)] hover:bg-[var(--btn-primary-hover)]"
                        >
                          <Check className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingItemId(null)}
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
                            if (selectMode) return;
                            e.stopPropagation();
                            startEditingTitle(item);
                          }}
                          title={item.title}
                          style={{ fontSize: `${itemTitleFontSize}px` }}
                          className="min-w-0 flex-1 truncate font-semibold text-[var(--text-primary)]"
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
                                  await onDeleteItems([item]);
                                  setConfirmDeleteId(null);
                                }}
                                className="bg-[#DC2626] px-1.5 py-0.5 text-[10px] font-medium text-white hover:bg-[#EF4444] whitespace-nowrap"
                              >
                                {dict.deleteBtn}
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(null)}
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
                              <button
                                type="button"
                                onClick={() => {
                                  setMoveMenuItemId(null);
                                  setMarkMenuItemId((prev) =>
                                    prev === item.id ? null : item.id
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
                              <button
                                type="button"
                                disabled={
                                  cardOtherCategories.length === 0 ||
                                  movingToCategory
                                }
                                onClick={() => {
                                  setMarkMenuItemId(null);
                                  setMoveMenuItemId((prev) =>
                                    prev === item.id ? null : item.id
                                  );
                                }}
                                title={
                                  cardOtherCategories.length === 0
                                    ? dict.noOtherCategories
                                    : dict.moveToCategoryTitle
                                }
                                aria-label={dict.moveToCategoryTitle}
                                className="p-0.5 text-[var(--text-muted)] hover:text-[var(--text-primary)] disabled:opacity-35"
                              >
                                <FolderInput className="h-3 w-3" />
                              </button>
                              <button
                                type="button"
                                onClick={() => startEditingTitle(item)}
                                title={dict.editTitleTitle}
                                aria-label={dict.editTitleTitle}
                                className="p-0.5 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                              >
                                <Pencil className="h-3 w-3" />
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingItemId(null);
                                  setMarkMenuItemId(null);
                                  setMoveMenuItemId(null);
                                  setConfirmDeleteId(item.id);
                                }}
                                title={dict.deleteFileTitle}
                                aria-label={dict.deleteFileTitle}
                                className="p-0.5 text-[var(--text-muted)] hover:text-[#DC2626]"
                              >
                                <Trash2 className="h-3 w-3" />
                              </button>

                            {moveMenuItemId === item.id && (
                              <div
                                ref={cardMovePopoverRef}
                                className={`absolute right-0 z-50 w-52 border border-[var(--border-strong)] bg-[var(--bg-panel)] p-2 shadow-lg ${
                                  openUpward ? 'bottom-full mb-1' : 'top-full mt-1'
                                }`}
                              >
                                <div className="mb-1.5 border-b border-[var(--border-main)] pb-1 text-[10px] font-semibold text-[var(--text-primary)]">
                                  {dict.moveTargetCategoryLabel}
                                </div>
                                <div className="max-h-48 space-y-0.5 overflow-y-auto">
                                  {cardOtherCategories.map((cat) => (
                                    <button
                                      key={cat.name}
                                      type="button"
                                      disabled={movingToCategory}
                                      onClick={() =>
                                        void executeMoveToCategory([item], cat.name)
                                      }
                                      className="flex w-full items-center justify-between gap-2 border border-transparent px-2 py-1.5 text-left text-[11px] text-[var(--text-primary)] transition-colors hover:border-[var(--border-main)] hover:bg-[var(--bg-hover)] disabled:opacity-40"
                                    >
                                      <span className="flex min-w-0 flex-1 items-center gap-1.5">
                                        <Folder className="h-3 w-3 shrink-0 text-[var(--accent)]" />
                                        <span
                                          className="truncate"
                                          title={formatCategoryBreadcrumb(cat.name)}
                                        >
                                          {formatCategoryDisplayOption(cat.name)}
                                        </span>
                                      </span>
                                      <span className="shrink-0 font-mono-tabular text-[10px] text-[var(--text-muted)]">
                                        {cat.itemCount}
                                      </span>
                                    </button>
                                  ))}
                                </div>
                              </div>
                            )}

                            {isMarkMenuOpen && (
                              <div
                                ref={markPopoverRef}
                                className={`absolute right-0 z-50 w-48 border border-[var(--border-strong)] bg-[var(--bg-panel)] p-2 shadow-lg ${
                                  openUpward ? 'bottom-full mb-1' : 'top-full mt-1'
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
                                    const style = resolveMarkStyle(def.id, settings);
                                    const label = getMarkLabel(def.id, settings.lang);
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
                                          setMarkMenuItemId(null);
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
                                    setMarkMenuItemId(null);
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

                  {/* Metadata Row: Status + Preserved Timestamp + Extension */}
                  <div className="mb-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 pl-5.5 font-mono-tabular text-[11px] text-[var(--text-muted)]">
                    <span className={`font-semibold ${getStatusTextClass(item.status)}`}>
                      {dict.statusMap[item.status]}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{formatDateTime(item.updatedAt)}</span>
                    <span aria-hidden="true">·</span>
                    <span>.{item.extension}</span>
                  </div>

                  {/* Preview Row */}
                  <p className="line-clamp-2 pl-5.5 text-xs leading-relaxed text-[var(--text-secondary)]">
                    {renderHighlightedText(
                      buildSearchSnippet(item, searchQuery),
                      searchQuery,
                      false
                    )}
                  </p>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Contextual Multi-Select Action Footer */}
      {selectMode && items.length > 0 && (
        <div className="relative flex shrink-0 items-center justify-between gap-2 border-t border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-2">
          <span className="font-mono-tabular text-[11px] font-semibold text-[var(--text-secondary)]">
            {checkedVisibleItems.length}
            {dict.selectedCountSuffix}
          </span>

          <div ref={bottomMovePopoverRef} className="relative flex items-center gap-1.5">
            <button
              type="button"
              disabled={
                !someVisibleChecked ||
                batchMoveCategories.length === 0 ||
                movingToCategory
              }
              onClick={() => {
                setMoveMenuOpen(false);
                setBatchMarkMenuOpen(false);
                setBottomMoveMenuOpen((v) => !v);
              }}
              title={
                batchMoveCategories.length === 0
                  ? dict.noOtherCategories
                  : dict.moveToCategoryTitle
              }
              className="flex h-7 items-center gap-1.5 border border-[var(--btn-primary-bg)] bg-[var(--btn-primary-bg)] px-2.5 font-mono-tabular text-[11px] font-semibold text-[var(--btn-primary-text)] transition-colors hover:bg-[var(--btn-primary-hover)] disabled:opacity-35 whitespace-nowrap"
            >
              <FolderInput className="h-3.5 w-3.5 shrink-0" />
              <span>{dict.moveToCategoryBtn}</span>
            </button>

            {bottomMoveMenuOpen && someVisibleChecked && (
              <div className="absolute bottom-full right-0 z-50 mb-1.5 w-56 border border-[var(--border-strong)] bg-[var(--bg-panel)] p-2 shadow-lg">
                <div className="mb-1.5 flex items-center justify-between gap-2 border-b border-[var(--border-main)] pb-1 text-[10px] font-semibold text-[var(--text-primary)]">
                  <span className="truncate">{dict.moveTargetCategoryLabel}</span>
                  <span className="shrink-0 font-mono-tabular text-[var(--text-muted)]">
                    {checkedVisibleItems.length}
                    {dict.batchMarkCountSuffix}
                  </span>
                </div>
                <div className="max-h-56 space-y-0.5 overflow-y-auto">
                  {batchMoveCategories.map((cat) => (
                    <button
                      key={cat.name}
                      type="button"
                      disabled={movingToCategory}
                      onClick={() =>
                        void executeMoveToCategory(checkedVisibleItems, cat.name)
                      }
                      className="flex w-full items-center justify-between gap-2 border border-transparent px-2 py-1.5 text-left text-[11px] text-[var(--text-primary)] transition-colors hover:border-[var(--border-main)] hover:bg-[var(--bg-hover)] disabled:opacity-40"
                    >
                      <span className="flex min-w-0 flex-1 items-center gap-1.5">
                        <Folder className="h-3 w-3 shrink-0 text-[var(--accent)]" />
                        <span
                          className="truncate"
                          title={formatCategoryBreadcrumb(cat.name)}
                        >
                          {formatCategoryDisplayOption(cat.name)}
                        </span>
                      </span>
                      <span className="shrink-0 font-mono-tabular text-[10px] text-[var(--text-muted)]">
                        {cat.itemCount}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  );
};
