import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Check,
  ChevronDown,
  ChevronRight,
  ChevronsDown,
  ChevronsUp,
  FileText,
  Folder,
  FolderInput,
  FolderOpen,
  FolderPlus,
  FolderTree,
  GripVertical,
  List,
  Pencil,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import {
  CategoryEntry,
  EditorSettings,
  MarkId,
  MoveDirection,
  SortOption,
  WorkspaceItem,
} from '../types/workspace';
import { UiDictionary } from '../lib/i18n';
import { kvGet, kvSet, STORAGE_KEYS } from '../lib/kvStore';
import { getMarkLabel, MarkIcon, resolveMarkStyle } from '../lib/marks';
import { itemMatchesSearch, renderHighlightedText } from '../lib/searchHighlight';
import {
  formatCategoryBreadcrumb,
  formatCategoryDisplayOption,
  getCategoryAncestorPaths,
  getCategoryDepth,
  getCategoryLeafName,
  getCategoryParent,
  isDescendantOrSelfCategory,
  replaceCategoryPrefix,
  sanitizeCategorySegment,
} from '../lib/categoryPath';
import {
  captureDropEntriesSync,
  DroppedPayload,
  resolveCapturedDropPayload,
} from '../lib/folderDrop';

const CATEGORY_DRAG_MIME = 'application/x-solid-category';
const CATEGORY_VIEW_STORAGE_KEY = STORAGE_KEYS.CATEGORY_VIEW;
type CategoryViewMode = 'list' | 'tree' | 'pulldown';

interface CategoryTreeNode {
  entry: CategoryEntry;
  leafName: string;
  depth: number;
  children: CategoryTreeNode[];
}

interface CategoryPaneProps {
  width: number;
  dict: UiDictionary;
  categories: CategoryEntry[];
  selectedCategory: string | null;
  checkedCategories: string[];
  onSelectCategory: (name: string) => void;
  onToggleCheckCategory: (name: string, shiftKey: boolean) => void;
  onToggleCheckAllCategories: () => void;
  onClearCheckedCategories: () => void;
  onMoveCategories: (direction: MoveDirection) => void;
  onReorderCategory: (
    draggedName: string,
    targetName: string,
    position: 'before' | 'after' | 'into'
  ) => Promise<void> | void;
  onCreateCategory: (
    name: string,
    parentCategory?: string | null
  ) => Promise<void>;
  onMoveCategoriesToParent: (
    names: string[],
    targetParent: string | null
  ) => Promise<void>;
  onRenameCategory: (oldName: string, newName: string) => Promise<void>;
  onRenumberCategories: () => Promise<Record<string, string> | void>;
  onDeleteCategories: (names: string[]) => Promise<void>;
  onImportDroppedToCategory: (
    categoryName: string | undefined,
    payload: DroppedPayload
  ) => Promise<void>;
  itemsByCategory: Record<string, WorkspaceItem[]>;
  selectedItemId: string | null;
  sortItemsList: (
    list: WorkspaceItem[],
    mode: SortOption,
    categoryName: string | null
  ) => WorkspaceItem[];
  sortOption: SortOption;
  settings: Pick<
    EditorSettings,
    | 'theme'
    | 'lang'
    | 'markColors'
    | 'markMono'
    | 'monoMarkColor'
    | 'monoMarkColorsByTheme'
    | 'categoryFontSize'
    | 'itemTitleFontSize'
  >;
  getItemMark: (item: WorkspaceItem) => MarkId | null;
  onSelectItemFromTree: (
    categoryName: string,
    item: WorkspaceItem
  ) => Promise<void>;
  searchQuery?: string;
  searchScope?: 'all' | 'category';
  matchCountByCategory?: Record<string, number>;
  disabled?: boolean;
}

function hasFileTransfer(e: React.DragEvent): boolean {
  const types = Array.from(e.dataTransfer.types || []);
  return (
    types.includes('Files') && !types.includes(CATEGORY_DRAG_MIME)
  );
}

function validateCategoryLeaf(raw: string): {
  valid: string | null;
  errorMsg?: string;
} {
  const sanitized = sanitizeCategorySegment(raw);
  if (!sanitized || sanitized === '.' || sanitized === '..') {
    return { valid: null };
  }
  if (sanitized.startsWith('.') || sanitized.toLowerCase() === 'assets') {
    return {
      valid: null,
      errorMsg: '「assets」や「.」で始まるフォルダ名は使用できません',
    };
  }
  return { valid: sanitized };
}

export const CategoryPane: React.FC<CategoryPaneProps> = ({
  width,
  dict,
  categories,
  selectedCategory,
  checkedCategories,
  onSelectCategory,
  onToggleCheckCategory,
  onToggleCheckAllCategories,
  onClearCheckedCategories,
  onMoveCategories,
  onReorderCategory,
  onCreateCategory,
  onMoveCategoriesToParent,
  onRenameCategory,
  onRenumberCategories,
  onDeleteCategories,
  onImportDroppedToCategory,
  itemsByCategory,
  selectedItemId,
  sortItemsList,
  sortOption,
  settings,
  getItemMark,
  onSelectItemFromTree,
  searchQuery = '',
  matchCountByCategory,
  disabled = false,
}) => {
  const [selectMode, setSelectMode] = useState(false);
  const [catViewMode, setCatViewMode] = useState<CategoryViewMode>(() => {
    try {
      const saved = kvGet(CATEGORY_VIEW_STORAGE_KEY);
      return saved === 'tree' || saved === 'pulldown' ? saved : 'list';
    } catch {
      return 'list';
    }
  });
  const [expandedCategories, setExpandedCategories] = useState<
    Record<string, boolean>
  >({});
  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState('');
  const [newParentCategory, setNewParentCategory] = useState<string>('');
  const [creatingSubFor, setCreatingSubFor] = useState<string | null>(null);
  const [newSubName, setNewSubName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [confirmBatchDelete, setConfirmBatchDelete] = useState(false);
  const [editingName, setEditingName] = useState<string | null>(null);
  const [editingValue, setEditingValue] = useState('');
  const [moveModalTargets, setMoveModalTargets] = useState<string[] | null>(
    null
  );
  const [moveModalBusy, setMoveModalBusy] = useState(false);
  const [moveModalError, setMoveModalError] = useState<string | null>(null);
  const [renumbering, setRenumbering] = useState(false);

  const [isDraggingFiles, setIsDraggingFiles] = useState(false);
  const [dragOverCategory, setDragOverCategory] = useState<string | null>(null);
  const [draggingCategory, setDraggingCategory] = useState<string | null>(null);
  const [rootDropHover, setRootDropHover] = useState(false);
  const [dropIndicator, setDropIndicator] = useState<{
    target: string;
    position: 'before' | 'after' | 'into';
  } | null>(null);

  const dragCounterRef = useRef(0);
  const draggingCategoryRef = useRef<string | null>(null);
  const categoryFontSize = settings.categoryFontSize ?? 13;
  const itemTitleFontSize = settings.itemTitleFontSize ?? 13;
  const hasSearchQuery = searchQuery.trim().length > 0;

  const { rootNodes, hasAnySubcategory, parentCategoryNames } = useMemo(() => {
    const nodeMap = new Map<string, CategoryTreeNode>();
    for (const c of categories) {
      nodeMap.set(c.name, {
        entry: c,
        leafName: getCategoryLeafName(c.name),
        depth: getCategoryDepth(c.name),
        children: [],
      });
    }
    const roots: CategoryTreeNode[] = [];
    for (const c of categories) {
      const node = nodeMap.get(c.name)!;
      const parent = getCategoryParent(c.name);
      if (parent && nodeMap.has(parent)) {
        nodeMap.get(parent)!.children.push(node);
      } else {
        roots.push(node);
      }
    }
    const parentNames = categories
      .filter((c) => (nodeMap.get(c.name)?.children.length ?? 0) > 0)
      .map((c) => c.name);
    const anySub = categories.some((c) => getCategoryDepth(c.name) > 0);
    return {
      rootNodes: roots,
      hasAnySubcategory: anySub,
      parentCategoryNames: parentNames,
    };
  }, [categories]);

  useEffect(() => {
    if (!selectedCategory) return;
    const ancestors = getCategoryAncestorPaths(selectedCategory);
    if (ancestors.length === 0) return;
    setExpandedCategories((prev) => {
      let changed = false;
      const next = { ...prev };
      for (const anc of ancestors) {
        if (!next[anc]) {
          next[anc] = true;
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [selectedCategory]);

  useEffect(() => {
    if (!hasSearchQuery || !matchCountByCategory) return;
    const toExpand: string[] = [];
    for (const [catName, count] of Object.entries(matchCountByCategory)) {
      if (count > 0) {
        for (const anc of getCategoryAncestorPaths(catName)) {
          toExpand.push(anc);
        }
      }
    }
    if (toExpand.length === 0) return;
    setExpandedCategories((prev) => {
      let changed = false;
      const next = { ...prev };
      for (const anc of toExpand) {
        if (!next[anc]) {
          next[anc] = true;
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [hasSearchQuery, matchCountByCategory]);

  const checkedSet = new Set(checkedCategories);
  const checkedVisibleCategories = categories
    .map((c) => c.name)
    .filter((name) => checkedSet.has(name));
  const allChecked =
    categories.length > 0 &&
    checkedVisibleCategories.length === categories.length;
  const someChecked = checkedVisibleCategories.length > 0;

  const activeMoveTargets = someChecked
    ? checkedVisibleCategories
    : selectedCategory && categories.some((c) => c.name === selectedCategory)
    ? [selectedCategory]
    : [];
  const hasMovableTarget = activeMoveTargets.some((targetName) => {
    const targetParent = getCategoryParent(targetName);
    return (
      categories.filter((c) => getCategoryParent(c.name) === targetParent)
        .length > 1
    );
  });

  const switchCatViewMode = (mode: CategoryViewMode) => {
    setCatViewMode(mode);
    setConfirmDelete(null);
    setConfirmBatchDelete(false);
    setEditingName(null);
    setCreatingSubFor(null);
    kvSet(CATEGORY_VIEW_STORAGE_KEY, mode);
    if (mode === 'pulldown' && selectMode) {
      setSelectMode(false);
      onClearCheckedCategories();
    }
    if (mode === 'tree' && selectedCategory) {
      setExpandedCategories((prev) => ({ ...prev, [selectedCategory]: true }));
    }
  };

  const toggleExpandCategory = (name: string) => {
    setExpandedCategories((prev) => ({ ...prev, [name]: !prev[name] }));
  };

  const expandableCategoryNames =
    catViewMode === 'tree'
      ? categories.map((c) => c.name)
      : parentCategoryNames;

  const allExpanded =
    expandableCategoryNames.length > 0 &&
    expandableCategoryNames.every((name) => Boolean(expandedCategories[name]));

  const toggleExpandAll = () => {
    if (allExpanded) {
      setExpandedCategories({});
    } else {
      const next: Record<string, boolean> = {};
      for (const name of expandableCategoryNames) next[name] = true;
      setExpandedCategories(next);
    }
  };

  const toggleSelectMode = () => {
    setConfirmBatchDelete(false);
    setConfirmDelete(null);
    setEditingName(null);
    setCreatingSubFor(null);
    if (selectMode) {
      setSelectMode(false);
      onClearCheckedCategories();
    } else {
      setSelectMode(true);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const { valid, errorMsg } = validateCategoryLeaf(newName);
    if (!valid) {
      setError(errorMsg || dict.categoryRequiredError);
      return;
    }
    try {
      setError(null);
      const parent = newParentCategory.trim() || null;
      await onCreateCategory(valid, parent);
      if (parent) {
        setExpandedCategories((prev) => ({ ...prev, [parent]: true }));
      }
      setNewName('');
      setNewParentCategory('');
      setCreating(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : dict.createFailedError);
    }
  };

  const openMoveModal = (targets: string[]) => {
    const roots = targets.filter(
      (n) =>
        !targets.some(
          (other) => other !== n && isDescendantOrSelfCategory(n, other)
        )
    );
    if (roots.length === 0) return;
    setConfirmDelete(null);
    setConfirmBatchDelete(false);
    setEditingName(null);
    setCreatingSubFor(null);
    setMoveModalError(null);
    setMoveModalTargets(roots);
  };

  const executeMoveModal = async (targetParent: string | null) => {
    if (!moveModalTargets || moveModalTargets.length === 0 || moveModalBusy) {
      return;
    }
    setMoveModalBusy(true);
    setMoveModalError(null);
    try {
      await onMoveCategoriesToParent(moveModalTargets, targetParent);
      if (targetParent) {
        setExpandedCategories((prev) => ({ ...prev, [targetParent]: true }));
      }
      setMoveModalTargets(null);
    } catch (err) {
      setMoveModalError(
        err instanceof Error ? err.message : dict.createFailedError
      );
    } finally {
      setMoveModalBusy(false);
    }
  };

  const startCreatingSubcategory = (parentPath: string) => {
    setCreating(false);
    setConfirmDelete(null);
    setConfirmBatchDelete(false);
    setEditingName(null);
    setError(null);
    setCreatingSubFor(parentPath);
    setNewSubName('');
    setExpandedCategories((prev) => ({ ...prev, [parentPath]: true }));
  };

  const handleSubcategorySubmit = async (
    e: React.FormEvent,
    parentPath: string
  ) => {
    e.preventDefault();
    const { valid, errorMsg } = validateCategoryLeaf(newSubName);
    if (!valid) {
      setError(errorMsg || dict.categoryRequiredError);
      return;
    }
    try {
      setError(null);
      await onCreateCategory(`${parentPath}/${valid}`);
      setNewSubName('');
      setCreatingSubFor(null);
      setExpandedCategories((prev) => ({ ...prev, [parentPath]: true }));
    } catch (err) {
      setError(err instanceof Error ? err.message : dict.createFailedError);
    }
  };

  const startEditingCategory = (name: string) => {
    setConfirmDelete(null);
    setConfirmBatchDelete(false);
    setCreatingSubFor(null);
    setError(null);
    setEditingName(name);
    setEditingValue(getCategoryLeafName(name));
  };

  const commitRename = async (oldName: string) => {
    const { valid, errorMsg } = validateCategoryLeaf(editingValue);
    setEditingName(null);
    if (!valid) {
      if (errorMsg) setError(errorMsg);
      return;
    }
    const parent = getCategoryParent(oldName);
    const nextPath = parent ? `${parent}/${valid}` : valid;
    if (nextPath === oldName) return;
    try {
      setError(null);
      await onRenameCategory(oldName, nextPath);
    } catch (err) {
      setError(err instanceof Error ? err.message : dict.createFailedError);
    }
  };

  const isCategoryDragEvent = (e: React.DragEvent): boolean =>
    draggingCategoryRef.current !== null ||
    Array.from(e.dataTransfer.types || []).includes(CATEGORY_DRAG_MIME);

  const handleExternalDrop = (
    targetCategory: string | undefined,
    e: React.DragEvent
  ) => {
    e.preventDefault();
    e.stopPropagation();
    const captured = captureDropEntriesSync(e.dataTransfer);
    dragCounterRef.current = 0;
    setIsDraggingFiles(false);
    setDragOverCategory(null);
    void (async () => {
      const payload = await resolveCapturedDropPayload(captured);
      if (payload.folders.length > 0 || payload.looseFiles.length > 0) {
        await onImportDroppedToCategory(targetCategory, payload);
      }
    })();
  };

  const renderCategoryNode = (
    node: CategoryTreeNode,
    siblingsHaveChildren: boolean,
    isLastInBranch = false
  ): React.ReactNode => {
    const cat = node.entry;
    const hasChildren = node.children.length > 0;
    const isChildBranch = node.depth > 0;
    const isSelected = cat.name === selectedCategory;
    const isChecked = checkedSet.has(cat.name);
    const isConfirming = confirmDelete === cat.name;
    const isEditing = editingName === cat.name;
    const isDropTarget = dragOverCategory === cat.name;
    const isDraggingSelf = draggingCategory === cat.name;
    const isExpanded = Boolean(expandedCategories[cat.name]);
    const isCreatingSubHere = creatingSubFor === cat.name;
    const dropPos =
      dropIndicator?.target === cat.name ? dropIndicator.position : null;
    const showTreeChevron =
      !isEditing && (catViewMode === 'tree' || hasChildren);
    const showSpacer = !isEditing && !showTreeChevron && siblingsHaveChildren;
    const childSiblingsHaveChildren = node.children.some(
      (c) => c.children.length > 0
    );
    const sortedTreeItems =
      isExpanded && catViewMode === 'tree'
        ? sortItemsList(itemsByCategory[cat.name] ?? [], sortOption, cat.name)
        : [];
    const hasTreeContentBelow =
      catViewMode === 'tree' && (sortedTreeItems.length > 0 || !hasChildren);

    const getActiveDragRoots = (dragged: string): string[] => {
      if (checkedSet.has(dragged) && checkedVisibleCategories.length > 0) {
        return checkedVisibleCategories.filter(
          (n) =>
            !checkedVisibleCategories.some(
              (other) => other !== n && isDescendantOrSelfCategory(n, other)
            )
        );
      }
      return [dragged];
    };

    const getCategoryDropPosition = (
      rect: DOMRect,
      clientY: number,
      allowInto: boolean
    ): 'before' | 'after' | 'into' => {
      const ratio = rect.height > 0 ? (clientY - rect.top) / rect.height : 0.5;
      if (!allowInto) {
        return ratio < 0.5 ? 'before' : 'after';
      }
      if (ratio < 0.25) return 'before';
      if (ratio > 0.75) return 'after';
      return 'into';
    };

    return (
      <li
        key={cat.name}
        className={`relative ${isChildBranch ? 'pl-3.5 pt-0.5' : ''} ${
          isDraggingSelf ? 'opacity-45' : ''
        }`}
      >
        {isChildBranch && !isLastInBranch && (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute left-0 top-0 bottom-0 w-px bg-[var(--tree-line)]"
          />
        )}
        {dropPos === 'before' && (
          <div className="pointer-events-none absolute -top-0.5 left-0 right-0 z-10 h-0.5 bg-[var(--accent)]" />
        )}
        {dropPos === 'after' && (
          <div className="pointer-events-none absolute -bottom-0.5 left-0 right-0 z-10 h-0.5 bg-[var(--accent)]" />
        )}

        <div
          className="relative"
          draggable={!disabled && !isEditing && !isConfirming && !isCreatingSubHere}
          onDragStart={(e) => {
            if (disabled || isEditing || isConfirming || isCreatingSubHere) {
              e.preventDefault();
              return;
            }
            e.stopPropagation();
            draggingCategoryRef.current = cat.name;
            setDraggingCategory(cat.name);
            e.dataTransfer.effectAllowed = 'move';
            e.dataTransfer.setData(CATEGORY_DRAG_MIME, cat.name);
            e.dataTransfer.setData('text/plain', cat.name);
          }}
          onDragOver={(e) => {
            if (disabled) return;
            if (isCategoryDragEvent(e)) {
              const dragged = draggingCategoryRef.current;
              if (!dragged || dragged === cat.name) return;
              const movingRoots = getActiveDragRoots(dragged);
              if (
                movingRoots.some((root) =>
                  isDescendantOrSelfCategory(cat.name, root)
                )
              ) {
                return;
              }
              const isDraggingTopLevel = movingRoots.some(
                (root) => getCategoryParent(root) === null
              );
              if (isDraggingTopLevel && node.depth > 0) {
                return;
              }
              e.preventDefault();
              e.stopPropagation();
              e.dataTransfer.dropEffect = 'move';
              const rect = e.currentTarget.getBoundingClientRect();
              const pos = getCategoryDropPosition(
                rect,
                e.clientY,
                !isDraggingTopLevel
              );
              if (
                dropIndicator?.target !== cat.name ||
                dropIndicator?.position !== pos
              ) {
                setDropIndicator({ target: cat.name, position: pos });
              }
              return;
            }

            if (!hasFileTransfer(e)) return;
            e.preventDefault();
            e.stopPropagation();
            e.dataTransfer.dropEffect = 'copy';
            if (dragOverCategory !== cat.name) {
              setDragOverCategory(cat.name);
            }
          }}
          onDragLeave={(e) => {
            if (disabled) return;
            if (isCategoryDragEvent(e)) {
              if (!e.currentTarget.contains(e.relatedTarget as Node)) {
                setDropIndicator((prev) =>
                  prev?.target === cat.name ? null : prev
                );
              }
              return;
            }

            if (!hasFileTransfer(e)) return;
            if (!e.currentTarget.contains(e.relatedTarget as Node)) {
              setDragOverCategory((prev) =>
                prev === cat.name ? null : prev
              );
            }
          }}
          onDrop={(e) => {
            if (disabled) return;
            if (isCategoryDragEvent(e)) {
              const dragged =
                draggingCategoryRef.current ||
                e.dataTransfer.getData(CATEGORY_DRAG_MIME);
              const rect = e.currentTarget.getBoundingClientRect();
              e.preventDefault();
              e.stopPropagation();
              draggingCategoryRef.current = null;
              setDraggingCategory(null);
              setDropIndicator(null);
              setRootDropHover(false);
              if (!dragged || dragged === cat.name) return;
              const movingRoots = getActiveDragRoots(dragged);
              if (
                movingRoots.some((root) =>
                  isDescendantOrSelfCategory(cat.name, root)
                )
              ) {
                return;
              }
              const isDraggingTopLevel = movingRoots.some(
                (root) => getCategoryParent(root) === null
              );
              if (isDraggingTopLevel && node.depth > 0) {
                return;
              }
              const pos = getCategoryDropPosition(
                rect,
                e.clientY,
                !isDraggingTopLevel
              );
              void (async () => {
                try {
                  setError(null);
                  await onReorderCategory(dragged, cat.name, pos);
                  if (pos === 'into') {
                    setExpandedCategories((prev) => ({
                      ...prev,
                      [cat.name]: true,
                    }));
                  }
                } catch (err) {
                  setError(
                    err instanceof Error ? err.message : dict.createFailedError
                  );
                }
              })();
              return;
            }

            if (!hasFileTransfer(e)) return;
            handleExternalDrop(cat.name, e);
          }}
          onDragEnd={() => {
            draggingCategoryRef.current = null;
            setDraggingCategory(null);
            setDropIndicator(null);
            setRootDropHover(false);
          }}
        >
          {isChildBranch && (
            <>
              {isLastInBranch && (
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute -left-3.5 -top-0.5 bottom-1/2 w-px bg-[var(--tree-line)]"
                />
              )}
              <span
                aria-hidden="true"
                className="pointer-events-none absolute -left-3.5 top-1/2 h-px w-3 -translate-y-1/2 bg-[var(--tree-line)]"
              />
            </>
          )}
          <div
            role={!isEditing && !isConfirming ? 'button' : undefined}
          tabIndex={!disabled && !isEditing && !isConfirming ? 0 : undefined}
          onClick={(e) => {
            if (disabled || isEditing || isConfirming) return;
            if (selectMode) {
              setConfirmBatchDelete(false);
              onToggleCheckCategory(cat.name, e.shiftKey);
            } else {
              onSelectCategory(cat.name);
              if (hasChildren || catViewMode === 'tree') {
                toggleExpandCategory(cat.name);
              }
            }
          }}
          onKeyDown={(e) => {
            if (e.target !== e.currentTarget) return;
            if (disabled || isEditing || isConfirming) return;
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              if (selectMode) {
                setConfirmBatchDelete(false);
                onToggleCheckCategory(cat.name, e.shiftKey);
              } else {
                onSelectCategory(cat.name);
                if (hasChildren || catViewMode === 'tree') {
                  toggleExpandCategory(cat.name);
                }
              }
            }
          }}
          className={`group/row flex items-center justify-between border px-1.5 py-2 transition-colors ${
            disabled ? 'cursor-default opacity-60' : 'cursor-pointer'
          } ${
            dropPos === 'into'
              ? 'border-[var(--accent)] ring-1 ring-[var(--accent)] bg-[var(--bg-elevated)] text-[var(--text-primary)]'
              : isDropTarget
              ? 'border-[var(--accent)] ring-1 ring-[var(--accent)] bg-[var(--bg-elevated)] text-[var(--text-primary)]'
              : selectMode && isChecked
              ? 'border-[var(--accent)] bg-[var(--bg-elevated)] text-[var(--text-primary)]'
              : isSelected
              ? 'border-[var(--border-strong)] border-l-[3px] border-l-[var(--accent)] bg-[var(--bg-elevated)] text-[var(--text-primary)]'
              : 'border-transparent text-[var(--text-secondary)] hover:border-[var(--border-main)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
          }`}
        >
          <div className="flex min-w-0 flex-1 items-center gap-1.5">
            <span
              title={dict.dragCategoryTitle}
              className="shrink-0 cursor-grab text-[var(--text-muted)] opacity-40 group-hover/row:opacity-100 active:cursor-grabbing"
            >
              <GripVertical className="h-3.5 w-3.5" />
            </span>

            {showTreeChevron ? (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  toggleExpandCategory(cat.name);
                }}
                title={dict.expandSubcategoriesTitle}
                aria-expanded={isExpanded}
                className="flex h-4 w-4 shrink-0 items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              >
                {isExpanded ? (
                  <ChevronDown className="h-3.5 w-3.5" />
                ) : (
                  <ChevronRight className="h-3.5 w-3.5" />
                )}
              </button>
            ) : showSpacer ? (
              <span className="w-4 shrink-0" aria-hidden="true" />
            ) : null}

            {isEditing ? (
              <div
                className="flex min-w-0 flex-1 items-center gap-1"
                onClick={(e) => e.stopPropagation()}
              >
                <input
                  type="text"
                  autoFocus
                  value={editingValue}
                  onChange={(e) => setEditingValue(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      void commitRename(cat.name);
                    } else if (e.key === 'Escape') {
                      e.preventDefault();
                      setEditingName(null);
                    }
                  }}
                  style={{ fontSize: `${categoryFontSize}px` }}
                  className="min-w-0 flex-1 border border-[var(--accent)] bg-[var(--bg-input)] px-1.5 py-0.5 font-medium text-[var(--text-primary)] focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => void commitRename(cat.name)}
                  title={dict.saveCategoryNameTitle}
                  className="flex h-5 w-5 shrink-0 items-center justify-center bg-[var(--btn-primary-bg)] text-[var(--btn-primary-text)] hover:bg-[var(--btn-primary-hover)]"
                >
                  <Check className="h-3 w-3" />
                </button>
                <button
                  type="button"
                  onClick={() => setEditingName(null)}
                  title={dict.cancelEditTitle}
                  className="flex h-5 w-5 shrink-0 items-center justify-center border border-[var(--border-main)] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                >
                  <X className="h-3 w-3" />
                </button>
              </div>
            ) : (
              <div className="flex min-w-0 flex-1 items-center gap-1.5 text-left select-none">
                {selectMode ? (
                  <span
                    className={`flex h-4 w-4 shrink-0 items-center justify-center border transition-colors ${
                      isChecked
                        ? 'border-[var(--accent)] bg-[var(--accent)] text-[#090B0E]'
                        : 'border-[var(--border-strong)] bg-[var(--bg-input)] text-transparent'
                    }`}
                  >
                    <Check className="h-3 w-3 stroke-[3]" />
                  </span>
                ) : isSelected || (hasChildren && isExpanded) ? (
                  <FolderOpen
                    className={`h-4 w-4 shrink-0 ${
                      isSelected
                        ? 'text-[var(--accent)]'
                        : 'text-[var(--text-secondary)]'
                    }`}
                  />
                ) : (
                  <Folder className="h-4 w-4 shrink-0 text-[var(--text-muted)]" />
                )}
                <span
                  style={{ fontSize: `${categoryFontSize}px` }}
                  title={formatCategoryBreadcrumb(cat.name)}
                  className={`truncate ${
                    isSelected ? 'font-semibold' : 'font-medium'
                  }`}
                >
                  {node.leafName}
                </span>
              </div>
            )}
          </div>

          {!isEditing && (
            <div className="ml-1.5 flex shrink-0 items-center gap-1">
              {dropPos === 'into' ? (
                <span className="border border-[var(--accent)] bg-[var(--bg-surface)] px-1 py-0.5 text-[9px] font-semibold text-[var(--accent)] whitespace-nowrap">
                  {dict.moveCategoryIntoHint}
                </span>
              ) : isDropTarget ? (
                <span className="border border-[var(--accent)] bg-[var(--bg-surface)] px-1 py-0.5 text-[9px] font-semibold text-[var(--accent)] whitespace-nowrap">
                  {dict.dropTargetIntoBadge}
                </span>
              ) : null}
              {!isConfirming && (() => {
                const matchCount =
                  hasSearchQuery && matchCountByCategory
                    ? matchCountByCategory[cat.name] ?? 0
                    : null;
                return (
                  <span
                    className={`font-mono-tabular text-[11px] ${
                      matchCount !== null && matchCount > 0
                        ? 'font-semibold text-[var(--accent)]'
                        : 'text-[var(--text-muted)]'
                    }`}
                  >
                    {matchCount !== null
                      ? `${matchCount}/${cat.itemCount}`
                      : cat.itemCount}
                  </span>
                );
              })()}

              {!selectMode &&
                (isConfirming ? (
                  <div
                    className="flex items-center gap-1"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <button
                      type="button"
                      onClick={async () => {
                        await onDeleteCategories([cat.name]);
                        setConfirmDelete(null);
                      }}
                      className="bg-[#DC2626] px-1.5 py-0.5 text-[10px] font-medium text-white hover:bg-[#EF4444]"
                    >
                      {dict.deleteBtn}
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDelete(null)}
                      className="border border-[var(--border-main)] px-1.5 py-0.5 text-[10px] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                    >
                      {dict.cancelBtn}
                    </button>
                  </div>
                ) : (
                  <div
                    className={`flex items-center gap-0.5 transition-opacity ${
                      isSelected || isCreatingSubHere
                        ? 'opacity-100'
                        : 'opacity-0 group-hover/row:opacity-100'
                    }`}
                    onClick={(e) => e.stopPropagation()}
                  >
                    {node.depth === 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          if (isCreatingSubHere) {
                            setCreatingSubFor(null);
                          } else {
                            startCreatingSubcategory(cat.name);
                          }
                        }}
                        title={dict.newSubcategoryTitle}
                        aria-label={dict.newSubcategoryTitle}
                        className={`p-0.5 ${
                          isCreatingSubHere
                            ? 'text-[var(--accent)]'
                            : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                        }`}
                      >
                        <FolderPlus className="h-3 w-3" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => openMoveModal([cat.name])}
                      title={dict.moveCategoryTitle}
                      aria-label={dict.moveCategoryTitle}
                      className="p-0.5 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                    >
                      <FolderInput className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => startEditingCategory(cat.name)}
                      title={dict.renameCategoryTitle}
                      aria-label={dict.renameCategoryTitle}
                      className="p-0.5 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                    >
                      <Pencil className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDelete(cat.name)}
                      title={dict.deleteCategoryTitle}
                      aria-label={dict.deleteCategoryTitle}
                      className="p-0.5 text-[var(--text-muted)] hover:text-[#DC2626]"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                ))}
            </div>
          )}
        </div>
        </div>

        {(isCreatingSubHere ||
          (isExpanded && (hasChildren || catViewMode === 'tree'))) && (
          <ul
            onClick={(e) => e.stopPropagation()}
            className="ml-[30px]"
          >
            {isCreatingSubHere && (
              <li className="relative pl-3.5 py-1">
                {(hasChildren || (isExpanded && hasTreeContentBelow)) && (
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute left-0 top-0 bottom-0 w-px bg-[var(--tree-line)]"
                  />
                )}
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute left-0 top-0 h-5 w-px bg-[var(--tree-line)]"
                />
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute left-0 top-5 h-px w-3 bg-[var(--tree-line)]"
                />
                <form
                  onSubmit={(e) => void handleSubcategorySubmit(e, cat.name)}
                  className="border border-[var(--border-strong)] bg-[var(--bg-surface)] p-1.5"
                >
                  <label className="mb-1 block text-[10px] font-medium text-[var(--text-muted)]">
                    {dict.newSubcategoryLabel}
                  </label>
                  <div className="flex items-center gap-1">
                    <input
                      type="text"
                      autoFocus
                      value={newSubName}
                      onChange={(e) => setNewSubName(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Escape') {
                          e.preventDefault();
                          setCreatingSubFor(null);
                          setError(null);
                        }
                      }}
                      placeholder={dict.newSubcategoryPlaceholder}
                      className="min-w-0 flex-1 border border-[var(--border-main)] bg-[var(--bg-input)] px-2 py-1 text-xs text-[var(--text-primary)] placeholder-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none"
                    />
                    <button
                      type="submit"
                      className="flex h-6 w-6 shrink-0 items-center justify-center bg-[var(--btn-primary-bg)] text-[var(--btn-primary-text)] transition-colors hover:bg-[var(--btn-primary-hover)]"
                      title={dict.createBtn}
                    >
                      <Check className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setCreatingSubFor(null);
                        setError(null);
                      }}
                      title={dict.cancelBtn}
                      className="flex h-6 w-6 shrink-0 items-center justify-center border border-[var(--border-main)] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </div>
                </form>
              </li>
            )}

            {isExpanded &&
              hasChildren &&
              node.children.map((child, childIdx) =>
                renderCategoryNode(
                  child,
                  childSiblingsHaveChildren,
                  childIdx === node.children.length - 1 && !hasTreeContentBelow
                )
              )}

            {isExpanded &&
              catViewMode === 'tree' &&
              (() => {
                if (sortedTreeItems.length === 0) {
                  if (hasChildren) return null;
                  return (
                    <li className="relative pl-3.5 pt-0.5">
                      <div className="relative px-2 py-1 text-[11px] text-[var(--text-muted)]">
                        <span
                          aria-hidden="true"
                          className="pointer-events-none absolute -left-3.5 -top-0.5 bottom-1/2 w-px bg-[var(--tree-line)]"
                        />
                        <span
                          aria-hidden="true"
                          className="pointer-events-none absolute -left-3.5 top-1/2 h-px w-3 -translate-y-1/2 bg-[var(--tree-line)]"
                        />
                        {dict.noItemsInCat}
                      </div>
                    </li>
                  );
                }
                return sortedTreeItems.map((item, itemIdx) => {
                  const isLastItem = itemIdx === sortedTreeItems.length - 1;
                  const itemActive = item.id === selectedItemId;
                  const itemMark = getItemMark(item);
                  const markStyle = itemMark
                    ? resolveMarkStyle(itemMark, settings)
                    : null;
                  const applyTreeSearch = hasSearchQuery;
                  const isMatch =
                    !applyTreeSearch || itemMatchesSearch(item, searchQuery);
                  return (
                    <li key={item.id} className="relative pl-3.5 pt-0.5">
                      {!isLastItem && (
                        <span
                          aria-hidden="true"
                          className="pointer-events-none absolute left-0 top-0 bottom-0 w-px bg-[var(--tree-line)]"
                        />
                      )}
                      <div className="relative">
                        {isLastItem && (
                          <span
                            aria-hidden="true"
                            className="pointer-events-none absolute -left-3.5 -top-0.5 bottom-1/2 w-px bg-[var(--tree-line)]"
                          />
                        )}
                        <span
                          aria-hidden="true"
                          className="pointer-events-none absolute -left-3.5 top-1/2 h-px w-3 -translate-y-1/2 bg-[var(--tree-line)]"
                        />
                        <button
                          type="button"
                          disabled={disabled || selectMode}
                          onClick={() => void onSelectItemFromTree(cat.name, item)}
                          title={item.title}
                          className={`flex w-full items-center gap-1.5 border px-1.5 py-1 text-left transition-colors disabled:cursor-default disabled:opacity-60 ${
                            itemActive
                              ? 'border-[var(--border-strong)] border-l-2 border-l-[var(--accent)] bg-[var(--bg-elevated)] font-semibold text-[var(--text-primary)]'
                              : isMatch
                              ? 'border-transparent text-[var(--text-secondary)] hover:border-[var(--border-main)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
                              : 'border-transparent text-[var(--text-muted)] opacity-45 hover:border-[var(--border-main)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
                          }`}
                        >
                          <FileText
                            className={`h-3 w-3 shrink-0 ${
                              itemActive
                                ? 'text-[var(--accent)]'
                                : 'text-[var(--text-muted)]'
                            }`}
                          />
                          {itemMark && markStyle && (
                            <span
                              title={getMarkLabel(itemMark, settings.lang)}
                              className="shrink-0"
                            >
                              <MarkIcon
                                id={itemMark}
                                className="h-3 w-3"
                                color={markStyle.color}
                              />
                            </span>
                          )}
                          <span
                            style={{ fontSize: `${itemTitleFontSize}px` }}
                            className="min-w-0 flex-1 truncate"
                          >
                            {renderHighlightedText(
                              item.title,
                              applyTreeSearch ? searchQuery : '',
                              false
                            )}
                          </span>
                        </button>
                      </div>
                    </li>
                  );
                });
              })()}
          </ul>
        )}
      </li>
    );
  };

  return (
    <aside
      style={{ width: `${width}px` }}
      className={`relative flex h-full shrink-0 flex-col bg-[var(--bg-panel)] ${
        isDraggingFiles && !dragOverCategory
          ? 'ring-2 ring-inset ring-[var(--accent)]'
          : ''
      }`}
      onDragEnter={(e) => {
        if (isCategoryDragEvent(e) || !hasFileTransfer(e) || disabled) return;
        e.preventDefault();
        dragCounterRef.current += 1;
        setIsDraggingFiles(true);
      }}
      onDragOver={(e) => {
        if (isCategoryDragEvent(e) || !hasFileTransfer(e) || disabled) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = 'copy';
      }}
      onDragLeave={(e) => {
        if (isCategoryDragEvent(e) || !hasFileTransfer(e) || disabled) return;
        dragCounterRef.current = Math.max(0, dragCounterRef.current - 1);
        if (dragCounterRef.current === 0) {
          setIsDraggingFiles(false);
          setDragOverCategory(null);
        }
      }}
      onDrop={(e) => {
        if (isCategoryDragEvent(e) || !hasFileTransfer(e) || disabled) return;
        const target = dragOverCategory ?? undefined;
        handleExternalDrop(target, e);
      }}
    >
      {/* Row 1: Category Header + LIST/TREE/DROP Switcher + New Button (h-11 = 44px aligned across panes) */}
      <div className="flex h-11 shrink-0 items-center justify-between gap-1.5 border-b border-[var(--border-strong)] pl-3.5 pr-2.5">
        <span className="min-w-0 truncate text-xs font-semibold text-[var(--text-primary)]">
          {dict.categoriesTitle}
        </span>
        <div className="flex shrink-0 items-center gap-1">
          {(() => {
            const showLabels = width >= 195;
            const showIcons = width >= 255 || !showLabels;
            return (
              <div className="flex h-7 items-center border border-[var(--border-main)] bg-[var(--bg-surface)]">
                <button
                  type="button"
                  onClick={() => switchCatViewMode('list')}
                  title={dict.catViewListTitle}
                  aria-label={dict.catViewListTitle}
                  aria-pressed={catViewMode === 'list'}
                  className={`flex h-full items-center gap-1 px-1.5 text-[10px] font-semibold transition-colors whitespace-nowrap ${
                    catViewMode === 'list'
                      ? 'bg-[var(--btn-primary-bg)] text-[var(--btn-primary-text)]'
                      : 'text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {showIcons && <List className="h-3 w-3 shrink-0" />}
                  {showLabels && <span>{dict.catViewList}</span>}
                </button>
                <button
                  type="button"
                  onClick={() => switchCatViewMode('tree')}
                  title={dict.catViewTreeTitle}
                  aria-label={dict.catViewTreeTitle}
                  aria-pressed={catViewMode === 'tree'}
                  className={`flex h-full items-center gap-1 border-l border-[var(--border-main)] px-1.5 text-[10px] font-semibold transition-colors whitespace-nowrap ${
                    catViewMode === 'tree'
                      ? 'bg-[var(--btn-primary-bg)] text-[var(--btn-primary-text)]'
                      : 'text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {showIcons && <FolderTree className="h-3 w-3 shrink-0" />}
                  {showLabels && <span>{dict.catViewTree}</span>}
                </button>
                <button
                  type="button"
                  onClick={() => switchCatViewMode('pulldown')}
                  title={dict.catViewPulldownTitle}
                  aria-label={dict.catViewPulldownTitle}
                  aria-pressed={catViewMode === 'pulldown'}
                  className={`flex h-full items-center gap-0.5 border-l border-[var(--border-main)] px-1.5 text-[10px] font-semibold transition-colors whitespace-nowrap ${
                    catViewMode === 'pulldown'
                      ? 'bg-[var(--btn-primary-bg)] text-[var(--btn-primary-text)]'
                      : 'text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {showIcons && <ChevronDown className="h-3 w-3 shrink-0" />}
                  {showLabels && <span>{dict.catViewPulldown}</span>}
                </button>
              </div>
            );
          })()}
          <button
            type="button"
            disabled={disabled}
            onClick={() => {
              setCreating((v) => !v);
              setNewParentCategory('');
              setCreatingSubFor(null);
              setError(null);
            }}
            title={dict.newCategoryTitle}
            className="flex h-7 w-7 shrink-0 items-center justify-center border border-[var(--border-main)] bg-[var(--bg-surface)] text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--bg-elevated)] disabled:opacity-40"
          >
            {creating ? (
              <X className="h-3.5 w-3.5" />
            ) : (
              <Plus className="h-3.5 w-3.5" />
            )}
          </button>
        </div>
      </div>

      {/* Row 2: Select Mode / Reorder / Batch Delete Action Bar (h-9 = 36px aligned across panes) */}
      <div className="flex h-9 shrink-0 items-center justify-between gap-1 border-b border-[var(--border-strong)] bg-[var(--bg-panel)] pl-3.5 pr-2">
        <div className="flex min-w-0 items-center gap-1">
          <button
            type="button"
            disabled={
              disabled ||
              categories.length === 0 ||
              catViewMode === 'pulldown'
            }
            onClick={toggleSelectMode}
            title={dict.selectModeTitle}
            aria-pressed={selectMode}
            className={`flex h-6 items-center gap-1 border px-1.5 text-[10px] font-semibold transition-colors whitespace-nowrap disabled:opacity-40 ${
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
              disabled={disabled || categories.length === 0}
              onClick={() => {
                setConfirmBatchDelete(false);
                onToggleCheckAllCategories();
              }}
              title={dict.selectAllCategoriesTitle}
              className="flex items-center gap-1 text-[10px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] disabled:opacity-40"
            >
              <span
                className={`flex h-3.5 w-3.5 items-center justify-center border transition-colors ${
                  allChecked
                    ? 'border-[var(--accent)] bg-[var(--accent)] text-[#090B0E]'
                    : someChecked
                    ? 'border-[var(--accent)] bg-[var(--bg-elevated)] text-[var(--accent)]'
                    : 'border-[var(--border-strong)] bg-[var(--bg-input)] text-transparent'
                }`}
              >
                {allChecked ? (
                  <Check className="h-2.5 w-2.5 stroke-[3]" />
                ) : someChecked ? (
                  <span className="h-1.5 w-1.5 bg-[var(--accent)]" />
                ) : null}
              </span>
              <span className="font-mono-tabular">
                {checkedVisibleCategories.length}/{categories.length}
              </span>
            </button>
          )}
        </div>

        {confirmBatchDelete && someChecked ? (
          <div className="flex items-center gap-1">
            <span className="font-mono-tabular text-[10px] text-[var(--text-secondary)]">
              ({checkedVisibleCategories.length})
            </span>
            <button
              type="button"
              onClick={async () => {
                await onDeleteCategories(checkedVisibleCategories);
                setConfirmBatchDelete(false);
              }}
              className="bg-[#DC2626] px-1.5 py-0.5 text-[10px] font-semibold text-white hover:bg-[#EF4444] whitespace-nowrap"
            >
              {dict.deleteSelectedConfirm}
            </button>
            <button
              type="button"
              onClick={() => setConfirmBatchDelete(false)}
              className="border border-[var(--border-main)] px-1 py-0.5 text-[10px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] whitespace-nowrap"
            >
              {dict.cancelBtn}
            </button>
          </div>
        ) : (
          <div className="flex shrink-0 items-center gap-0.5">
            <button
              type="button"
              disabled={disabled || !hasMovableTarget}
              onClick={() => onMoveCategories('top')}
              title={dict.moveCatTopTitle}
              aria-label={dict.moveCatTopTitle}
              className="flex h-6 w-5 items-center justify-center border border-[var(--border-main)] bg-[var(--bg-surface)] text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--bg-elevated)] disabled:opacity-35"
            >
              <ChevronsUp className="h-3 w-3" />
            </button>
            <button
              type="button"
              disabled={disabled || !hasMovableTarget}
              onClick={() => onMoveCategories('up')}
              title={dict.moveCatUpTitle}
              aria-label={dict.moveCatUpTitle}
              className="flex h-6 w-5 items-center justify-center border border-[var(--border-main)] bg-[var(--bg-surface)] text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--bg-elevated)] disabled:opacity-35"
            >
              <ArrowUp className="h-3 w-3" />
            </button>
            <button
              type="button"
              disabled={disabled || !hasMovableTarget}
              onClick={() => onMoveCategories('down')}
              title={dict.moveCatDownTitle}
              aria-label={dict.moveCatDownTitle}
              className="flex h-6 w-5 items-center justify-center border border-[var(--border-main)] bg-[var(--bg-surface)] text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--bg-elevated)] disabled:opacity-35"
            >
              <ArrowDown className="h-3 w-3" />
            </button>
            <button
              type="button"
              disabled={disabled || !hasMovableTarget}
              onClick={() => onMoveCategories('bottom')}
              title={dict.moveCatBottomTitle}
              aria-label={dict.moveCatBottomTitle}
              className="flex h-6 w-5 items-center justify-center border border-[var(--border-main)] bg-[var(--bg-surface)] text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--bg-elevated)] disabled:opacity-35"
            >
              <ChevronsDown className="h-3 w-3" />
            </button>

            <span className="mx-0.5 h-4 w-px bg-[var(--border-main)]" />

            <button
              type="button"
              disabled={disabled || activeMoveTargets.length === 0}
              onClick={() => openMoveModal(activeMoveTargets)}
              title={dict.moveCategoryTitle}
              aria-label={dict.moveCategoryTitle}
              className="flex h-6 w-5 items-center justify-center border border-[var(--border-main)] bg-[var(--bg-surface)] text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] disabled:opacity-35"
            >
              <FolderInput className="h-3 w-3" />
            </button>

            <button
              type="button"
              disabled={disabled || !someChecked}
              onClick={() => setConfirmBatchDelete(true)}
              title={dict.deleteSelectedCategoriesTitle}
              aria-label={dict.deleteSelectedCategoriesTitle}
              className="flex h-6 w-5 items-center justify-center border border-[var(--border-main)] bg-[var(--bg-surface)] text-[var(--text-muted)] transition-colors hover:border-[#DC2626] hover:text-[#DC2626] disabled:opacity-35"
            >
              <Trash2 className="h-3 w-3" />
            </button>
          </div>
        )}
      </div>

      {(catViewMode === 'list' || catViewMode === 'tree') && (
        <div className="flex h-7 shrink-0 items-center justify-between gap-1 border-b border-[var(--border-main)] bg-[var(--bg-surface)] px-2.5">
          <span className="min-w-0 truncate font-mono-tabular text-[10px] font-semibold tracking-wider text-[var(--text-muted)]">
            {dict.categoriesTitle} ({categories.length})
          </span>
          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              disabled={disabled || renumbering || rootNodes.length === 0}
              onClick={async () => {
                if (renumbering) return;
                setRenumbering(true);
                setError(null);
                try {
                  const renameRecord = await onRenumberCategories();
                  if (renameRecord && Object.keys(renameRecord).length > 0) {
                    setExpandedCategories((prev) => {
                      const next: Record<string, boolean> = {};
                      for (const [k, v] of Object.entries(prev)) {
                        if (!v) continue;
                        let mapped = k;
                        for (const [oldRoot, newRoot] of Object.entries(
                          renameRecord
                        )) {
                          if (isDescendantOrSelfCategory(k, oldRoot)) {
                            mapped = replaceCategoryPrefix(
                              k,
                              oldRoot,
                              newRoot
                            );
                            break;
                          }
                        }
                        next[mapped] = true;
                      }
                      return next;
                    });
                  }
                } catch (err) {
                  setError(
                    err instanceof Error ? err.message : dict.createFailedError
                  );
                } finally {
                  setRenumbering(false);
                }
              }}
              title={dict.renumberCategoriesTitle}
              className="border border-[var(--border-main)] bg-[var(--bg-panel)] px-1.5 py-0.5 font-mono-tabular text-[10px] font-medium text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] disabled:opacity-35 whitespace-nowrap"
            >
              {renumbering ? dict.renumberingBtn : dict.renumberCategoriesBtn}
            </button>
            <button
              type="button"
              disabled={disabled || expandableCategoryNames.length === 0}
              onClick={toggleExpandAll}
              className="border border-[var(--border-main)] bg-[var(--bg-panel)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] disabled:opacity-35 whitespace-nowrap"
            >
              {allExpanded ? dict.collapseAllCats : dict.expandAllCats}
            </button>
          </div>
        </div>
      )}

      {creating && (
        <form
          onSubmit={handleSubmit}
          className="border-b border-[var(--border-main)] bg-[var(--bg-surface)] p-3 space-y-2"
        >
          {categories.length > 0 && (
            <div>
              <label className="mb-1 block text-[10px] font-medium text-[var(--text-muted)]">
                {dict.newCategoryParentLabel}
              </label>
              <select
                value={newParentCategory}
                onChange={(e) => setNewParentCategory(e.target.value)}
                className="w-full border border-[var(--border-main)] bg-[var(--bg-input)] px-2 py-1 text-[11px] text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
              >
                <option
                  value=""
                  className="bg-[var(--bg-panel)] text-[var(--text-primary)]"
                >
                  {dict.newCategoryRootOption}
                </option>
                {categories.map((cat) => (
                  <option
                    key={cat.name}
                    value={cat.name}
                    className="bg-[var(--bg-panel)] text-[var(--text-primary)]"
                  >
                    {formatCategoryDisplayOption(cat.name)}
                  </option>
                ))}
              </select>
            </div>
          )}
          <div>
            <label className="mb-1 block text-[11px] text-[var(--text-muted)]">
              {dict.newCategoryLabel}
            </label>
            <div className="flex items-center gap-1.5">
              <input
                type="text"
                autoFocus
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder={dict.newCategoryPlaceholder}
                className="min-w-0 flex-1 border border-[var(--border-main)] bg-[var(--bg-input)] px-2.5 py-1.5 text-xs text-[var(--text-primary)] placeholder-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none"
              />
              <button
                type="submit"
                className="flex h-7 w-7 shrink-0 items-center justify-center bg-[var(--btn-primary-bg)] text-[var(--btn-primary-text)] transition-colors hover:bg-[var(--btn-primary-hover)]"
                title={dict.createBtn}
              >
                <Check className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
          {error && <p className="mt-1 text-[11px] text-[#DC2626]">{error}</p>}
        </form>
      )}

      {!creating && error && (
        <div className="flex items-center justify-between gap-2 border-b border-[#DC2626]/40 bg-[#DC2626]/10 px-2.5 py-1.5 text-[11px] text-[#DC2626]">
          <span className="truncate">{error}</span>
          <button
            type="button"
            onClick={() => setError(null)}
            aria-label={dict.close}
            className="shrink-0 hover:opacity-75"
          >
            <X className="h-3 w-3" />
          </button>
        </div>
      )}

      {isDraggingFiles && (
        <div className="pointer-events-none flex shrink-0 items-center gap-1.5 border-b border-[var(--accent)] bg-[var(--bg-elevated)] px-3 py-1.5 text-[11px] font-medium text-[var(--accent)]">
          <FolderPlus className="h-3.5 w-3.5 shrink-0" />
          <span className="truncate">
            {dragOverCategory
              ? `${dict.dropTargetCatPrefix}: ${formatCategoryBreadcrumb(dragOverCategory)} (${dict.dropTargetIntoBadge})`
              : dict.dropTargetRootHint}
          </span>
        </div>
      )}

      {draggingCategory &&
        !isDraggingFiles &&
        (getCategoryParent(draggingCategory) !== null ||
          (checkedSet.has(draggingCategory) &&
            checkedVisibleCategories.some(
              (c) => getCategoryParent(c) !== null
            ))) && (
          <div
            onDragOver={(e) => {
              if (!isCategoryDragEvent(e) || disabled) return;
              e.preventDefault();
              e.stopPropagation();
              e.dataTransfer.dropEffect = 'move';
              if (!rootDropHover) setRootDropHover(true);
              if (dropIndicator) setDropIndicator(null);
            }}
            onDragLeave={() => {
              if (rootDropHover) setRootDropHover(false);
            }}
            onDrop={(e) => {
              if (!isCategoryDragEvent(e) || disabled) return;
              e.preventDefault();
              e.stopPropagation();
              const dragged =
                draggingCategoryRef.current ||
                e.dataTransfer.getData(CATEGORY_DRAG_MIME);
              draggingCategoryRef.current = null;
              setDraggingCategory(null);
              setDropIndicator(null);
              setRootDropHover(false);
              if (!dragged) return;
              const movingList =
                checkedSet.has(dragged) && checkedVisibleCategories.length > 0
                  ? checkedVisibleCategories
                  : [dragged];
              void (async () => {
                try {
                  setError(null);
                  await onMoveCategoriesToParent(movingList, null);
                } catch (err) {
                  setError(
                    err instanceof Error ? err.message : dict.createFailedError
                  );
                }
              })();
            }}
            className={`mx-2.5 mt-2 shrink-0 border border-dashed px-2.5 py-1.5 text-center text-[10px] font-semibold transition-colors ${
              rootDropHover
                ? 'border-[var(--accent)] bg-[var(--bg-elevated)] text-[var(--accent)]'
                : 'border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-secondary)]'
            }`}
          >
            {dict.moveCategoryDropRootHint}
          </div>
        )}

      <div
        onDragOver={(e) => {
          if (
            !disabled &&
            hasFileTransfer(e) &&
            !isCategoryDragEvent(e) &&
            dragOverCategory !== null
          ) {
            setDragOverCategory(null);
          }
        }}
        className="flex-1 min-h-0 overflow-y-auto bg-[var(--bg-panel)] px-2.5 py-2"
      >
        {categories.length === 0 ? (
          <div className="px-3 py-8 text-center">
            <p className="text-xs leading-relaxed text-[var(--text-muted)]">
              {dict.noCategories}
            </p>
          </div>
        ) : catViewMode === 'pulldown' ? (
          (() => {
            const activeCat =
              categories.find((c) => c.name === selectedCategory) ??
              categories[0];
            const isEditingActive = activeCat && editingName === activeCat.name;
            const isConfirmingActive =
              activeCat && confirmDelete === activeCat.name;
            const isActiveRoot =
              activeCat && getCategoryDepth(activeCat.name) === 0;
            const isCreatingSubOnActive =
              activeCat && creatingSubFor === activeCat.name;
            return (
              <div className="space-y-2 p-0.5">
                <div className="relative">
                  <select
                    aria-label={dict.catPulldownAria}
                    disabled={disabled}
                    value={activeCat?.name ?? ''}
                    onChange={(e) => {
                      setConfirmDelete(null);
                      setEditingName(null);
                      setCreatingSubFor(null);
                      onSelectCategory(e.target.value);
                    }}
                    style={{ fontSize: `${categoryFontSize}px` }}
                    className="w-full cursor-pointer appearance-none border border-[var(--border-strong)] bg-[var(--bg-input)] py-2 pl-2.5 pr-7 font-semibold text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none disabled:opacity-40"
                  >
                    {categories.map((cat) => {
                      const matchCount =
                        hasSearchQuery && matchCountByCategory
                          ? matchCountByCategory[cat.name] ?? 0
                          : null;
                      const label = formatCategoryDisplayOption(cat.name);
                      return (
                        <option
                          key={cat.name}
                          value={cat.name}
                          className="bg-[var(--bg-panel)] text-[var(--text-primary)]"
                        >
                          {matchCount !== null
                            ? `${label} (${matchCount}/${cat.itemCount})`
                            : `${label} (${cat.itemCount})`}
                        </option>
                      );
                    })}
                  </select>
                  <ChevronDown className="pointer-events-none absolute right-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-muted)]" />
                </div>

                {activeCat && (
                  <div
                    onDragOver={(e) => {
                      if (!hasFileTransfer(e) || disabled) return;
                      e.preventDefault();
                      e.dataTransfer.dropEffect = 'copy';
                      if (dragOverCategory !== activeCat.name) {
                        setDragOverCategory(activeCat.name);
                      }
                    }}
                    onDragLeave={(e) => {
                      if (!hasFileTransfer(e) || disabled) return;
                      if (!e.currentTarget.contains(e.relatedTarget as Node)) {
                        setDragOverCategory((prev) =>
                          prev === activeCat.name ? null : prev
                        );
                      }
                    }}
                    onDrop={(e) => {
                      if (!hasFileTransfer(e) || disabled) return;
                      handleExternalDrop(activeCat.name, e);
                    }}
                    className={`flex items-center justify-between border px-2 py-2 transition-colors ${
                      dragOverCategory === activeCat.name
                        ? 'border-[var(--accent)] bg-[var(--bg-elevated)]'
                        : 'border-[var(--border-main)] bg-[var(--bg-surface)]'
                    }`}
                  >
                    {isEditingActive ? (
                      <div className="flex min-w-0 flex-1 items-center gap-1">
                        <input
                          type="text"
                          autoFocus
                          value={editingValue}
                          onChange={(e) => setEditingValue(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              void commitRename(activeCat.name);
                            } else if (e.key === 'Escape') {
                              e.preventDefault();
                              setEditingName(null);
                            }
                          }}
                          style={{ fontSize: `${categoryFontSize}px` }}
                          className="min-w-0 flex-1 border border-[var(--accent)] bg-[var(--bg-input)] px-1.5 py-0.5 font-medium text-[var(--text-primary)] focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => void commitRename(activeCat.name)}
                          title={dict.saveCategoryNameTitle}
                          className="flex h-5 w-5 shrink-0 items-center justify-center bg-[var(--btn-primary-bg)] text-[var(--btn-primary-text)] hover:bg-[var(--btn-primary-hover)]"
                        >
                          <Check className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingName(null)}
                          title={dict.cancelEditTitle}
                          className="flex h-5 w-5 shrink-0 items-center justify-center border border-[var(--border-main)] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                        >
                          <X className="h-3 w-3" />
                        </button>
                      </div>
                    ) : (
                      <>
                        <div className="flex min-w-0 flex-1 items-center gap-1.5">
                          <FolderOpen className="h-4 w-4 shrink-0 text-[var(--accent)]" />
                          <span
                            style={{ fontSize: `${categoryFontSize}px` }}
                            title={formatCategoryBreadcrumb(activeCat.name)}
                            className="truncate font-semibold text-[var(--text-primary)]"
                          >
                            {formatCategoryBreadcrumb(activeCat.name)}
                          </span>
                          <span
                            className={`shrink-0 font-mono-tabular text-[11px] ${
                              hasSearchQuery &&
                              matchCountByCategory &&
                              (matchCountByCategory[activeCat.name] ?? 0) > 0
                                ? 'font-semibold text-[var(--accent)]'
                                : 'text-[var(--text-muted)]'
                            }`}
                          >
                            (
                            {hasSearchQuery && matchCountByCategory
                              ? `${matchCountByCategory[activeCat.name] ?? 0}/${activeCat.itemCount}`
                              : activeCat.itemCount}
                            )
                          </span>
                        </div>
                        {isConfirmingActive ? (
                          <div className="ml-1.5 flex shrink-0 items-center gap-1">
                            <button
                              type="button"
                              onClick={async () => {
                                await onDeleteCategories([activeCat.name]);
                                setConfirmDelete(null);
                              }}
                              className="bg-[#DC2626] px-1.5 py-0.5 text-[10px] font-medium text-white hover:bg-[#EF4444]"
                            >
                              {dict.deleteBtn}
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDelete(null)}
                              className="border border-[var(--border-main)] px-1.5 py-0.5 text-[10px] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                            >
                              {dict.cancelBtn}
                            </button>
                          </div>
                        ) : (
                          <div className="ml-1.5 flex shrink-0 items-center gap-0.5">
                            {isActiveRoot && (
                              <button
                                type="button"
                                onClick={() => {
                                  if (isCreatingSubOnActive) {
                                    setCreatingSubFor(null);
                                  } else {
                                    startCreatingSubcategory(activeCat.name);
                                  }
                                }}
                                title={dict.newSubcategoryTitle}
                                aria-label={dict.newSubcategoryTitle}
                                className={`p-0.5 ${
                                  isCreatingSubOnActive
                                    ? 'text-[var(--accent)]'
                                    : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                                }`}
                              >
                                <FolderPlus className="h-3 w-3" />
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => openMoveModal([activeCat.name])}
                              title={dict.moveCategoryTitle}
                              aria-label={dict.moveCategoryTitle}
                              className="p-0.5 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                            >
                              <FolderInput className="h-3 w-3" />
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                startEditingCategory(activeCat.name)
                              }
                              title={dict.renameCategoryTitle}
                              aria-label={dict.renameCategoryTitle}
                              className="p-0.5 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                            >
                              <Pencil className="h-3 w-3" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDelete(activeCat.name)}
                              title={dict.deleteCategoryTitle}
                              aria-label={dict.deleteCategoryTitle}
                              className="p-0.5 text-[var(--text-muted)] hover:text-[#DC2626]"
                            >
                              <Trash2 className="h-3 w-3" />
                            </button>
                          </div>
                        )}
                      </>
                    )}
                  </div>
                )}

                {activeCat && isCreatingSubOnActive && (
                  <form
                    onSubmit={(e) =>
                      void handleSubcategorySubmit(e, activeCat.name)
                    }
                    className="border border-[var(--border-strong)] bg-[var(--bg-surface)] p-2"
                  >
                    <label className="mb-1 block text-[10px] font-medium text-[var(--text-muted)]">
                      {dict.newSubcategoryLabel}
                    </label>
                    <div className="flex items-center gap-1">
                      <input
                        type="text"
                        autoFocus
                        value={newSubName}
                        onChange={(e) => setNewSubName(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Escape') {
                            e.preventDefault();
                            setCreatingSubFor(null);
                            setError(null);
                          }
                        }}
                        placeholder={dict.newSubcategoryPlaceholder}
                        className="min-w-0 flex-1 border border-[var(--border-main)] bg-[var(--bg-input)] px-2 py-1 text-xs text-[var(--text-primary)] placeholder-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none"
                      />
                      <button
                        type="submit"
                        className="flex h-6 w-6 shrink-0 items-center justify-center bg-[var(--btn-primary-bg)] text-[var(--btn-primary-text)] hover:bg-[var(--btn-primary-hover)]"
                        title={dict.createBtn}
                      >
                        <Check className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setCreatingSubFor(null);
                          setError(null);
                        }}
                        title={dict.cancelBtn}
                        className="flex h-6 w-6 shrink-0 items-center justify-center border border-[var(--border-main)] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </div>
                  </form>
                )}
              </div>
            );
          })()
        ) : (
          <ul className="space-y-1">
            {rootNodes.map((node) =>
              renderCategoryNode(node, hasAnySubcategory)
            )}
          </ul>
        )}
      </div>

      {selectMode && categories.length > 0 && (
        <div className="relative flex shrink-0 items-center justify-between gap-2 border-t border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-2">
          <span className="font-mono-tabular text-[11px] font-semibold text-[var(--text-secondary)]">
            {checkedVisibleCategories.length}
            {dict.selectedCountSuffix}
          </span>
          <button
            type="button"
            disabled={disabled || checkedVisibleCategories.length === 0}
            onClick={() => openMoveModal(checkedVisibleCategories)}
            title={dict.moveCategoryTitle}
            className="flex h-7 items-center gap-1.5 border border-[var(--btn-primary-bg)] bg-[var(--btn-primary-bg)] px-2.5 font-mono-tabular text-[11px] font-semibold text-[var(--btn-primary-text)] transition-colors hover:bg-[var(--btn-primary-hover)] disabled:opacity-35 whitespace-nowrap"
          >
            <FolderInput className="h-3.5 w-3.5 shrink-0" />
            <span>{dict.moveCategoryBtn}</span>
          </button>
        </div>
      )}

      {moveModalTargets && moveModalTargets.length > 0 && (() => {
        const existingCatSet = new Set(categories.map((c) => c.name));
        const allAlreadyRoot = moveModalTargets.every(
          (t) => getCategoryParent(t) === null
        );
        const rootHasCollision = moveModalTargets.some((t) => {
          const leaf = getCategoryLeafName(t);
          return (
            leaf !== t &&
            existingCatSet.has(leaf) &&
            !moveModalTargets.includes(leaf)
          );
        });
        const rootDisabled =
          moveModalBusy || allAlreadyRoot || rootHasCollision;

        return (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
            onClick={() => {
              if (!moveModalBusy) setMoveModalTargets(null);
            }}
          >
            <div
              className="w-full max-w-sm border border-[var(--border-strong)] bg-[var(--bg-panel)] p-4 shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="mb-3 flex items-center justify-between border-b border-[var(--border-main)] pb-2">
                <h3 className="text-xs font-semibold text-[var(--text-primary)]">
                  {dict.moveCategoryModalTitle}
                </h3>
                <button
                  type="button"
                  disabled={moveModalBusy}
                  onClick={() => setMoveModalTargets(null)}
                  aria-label={dict.close}
                  className="text-[var(--text-muted)] hover:text-[var(--text-primary)] disabled:opacity-40"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="mb-3 border border-[var(--border-main)] bg-[var(--bg-surface)] px-2.5 py-2">
                <div className="mb-0.5 text-[10px] font-semibold text-[var(--text-muted)]">
                  {dict.moveCategorySourceLabel} ({moveModalTargets.length})
                </div>
                <div className="truncate text-xs font-medium text-[var(--text-primary)]">
                  {moveModalTargets.length === 1
                    ? formatCategoryBreadcrumb(moveModalTargets[0])
                    : moveModalTargets
                        .map((t) => formatCategoryBreadcrumb(t))
                        .join(', ')}
                </div>
              </div>

              <div className="mb-1.5 text-[10px] font-semibold text-[var(--text-muted)]">
                {dict.moveCategoryTargetLabel}
              </div>

              <div className="max-h-64 space-y-1 overflow-y-auto border border-[var(--border-main)] bg-[var(--bg-surface)] p-1.5">
                <button
                  type="button"
                  disabled={rootDisabled}
                  onClick={() => void executeMoveModal(null)}
                  className="flex w-full items-center justify-between gap-2 border border-transparent px-2 py-1.5 text-left text-xs text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--bg-elevated)] disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <span className="flex min-w-0 flex-1 items-center gap-1.5 font-medium">
                    <Folder className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
                    <span className="truncate">
                      {dict.moveCategoryRootOption}
                    </span>
                  </span>
                  {allAlreadyRoot ? (
                    <span className="shrink-0 border border-[var(--border-main)] px-1 py-0.5 text-[9px] text-[var(--text-muted)]">
                      {dict.moveCategoryCurrentBadge}
                    </span>
                  ) : rootHasCollision ? (
                    <span className="shrink-0 border border-[#DC2626]/50 px-1 py-0.5 text-[9px] text-[#DC2626]">
                      {dict.moveCategoryCollisionBadge}
                    </span>
                  ) : null}
                </button>

                {categories.map((cat) => {
                  const isSelfOrDesc = moveModalTargets.some((t) =>
                    isDescendantOrSelfCategory(cat.name, t)
                  );
                  const isCurrentParent =
                    moveModalTargets.length === 1 &&
                    getCategoryParent(moveModalTargets[0]) === cat.name;
                  const hasCollision =
                    !isSelfOrDesc &&
                    moveModalTargets.some((t) => {
                      const nextPath = `${cat.name}/${getCategoryLeafName(t)}`;
                      return (
                        nextPath !== t &&
                        existingCatSet.has(nextPath) &&
                        !moveModalTargets.includes(nextPath)
                      );
                    });
                  const itemDisabled =
                    moveModalBusy ||
                    isSelfOrDesc ||
                    isCurrentParent ||
                    hasCollision;

                  return (
                    <button
                      key={cat.name}
                      type="button"
                      disabled={itemDisabled}
                      onClick={() => void executeMoveModal(cat.name)}
                      className="flex w-full items-center justify-between gap-2 border border-transparent px-2 py-1.5 text-left text-xs text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--bg-elevated)] disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      <span className="flex min-w-0 flex-1 items-center gap-1.5">
                        <Folder className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" />
                        <span
                          className="truncate"
                          title={formatCategoryBreadcrumb(cat.name)}
                        >
                          {formatCategoryDisplayOption(cat.name)}
                        </span>
                      </span>
                      <span className="flex shrink-0 items-center gap-1">
                        {isCurrentParent && (
                          <span className="border border-[var(--border-main)] px-1 py-0.5 text-[9px] text-[var(--text-muted)]">
                            {dict.moveCategoryCurrentBadge}
                          </span>
                        )}
                        {hasCollision && (
                          <span className="border border-[#DC2626]/50 px-1 py-0.5 text-[9px] text-[#DC2626]">
                            {dict.moveCategoryCollisionBadge}
                          </span>
                        )}
                      </span>
                    </button>
                  );
                })}
              </div>

              {moveModalError && (
                <p className="mt-2 text-[11px] text-[#DC2626]">
                  {moveModalError}
                </p>
              )}
            </div>
          </div>
        );
      })()}
    </aside>
  );
};
