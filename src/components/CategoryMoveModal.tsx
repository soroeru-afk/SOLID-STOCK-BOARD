import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronRight,
  Folder,
  FolderOpen,
  X,
} from 'lucide-react';
import { CategoryEntry } from '../types/workspace';
import { UiDictionary } from '../lib/i18n';
import {
  formatCategoryBreadcrumb,
  getCategoryDepth,
  getCategoryLeafName,
  getCategoryParent,
} from '../lib/categoryPath';

export interface CategoryMoveRowMeta {
  disabled: boolean;
  isCurrent?: boolean;
  hasCollision?: boolean;
  customBadge?: string;
  showItemCount?: boolean;
}

export interface CategoryMoveRootOption {
  label: string;
  disabled: boolean;
  isCurrent?: boolean;
  hasCollision?: boolean;
  onSelect: () => void;
}

interface CategoryMoveModalProps {
  open: boolean;
  title: string;
  sourceLabel: string;
  sourceCount: number;
  sourceSummary: string;
  targetLabel: string;
  confirmLabel?: string;
  confirmBusyLabel?: string;
  categories: CategoryEntry[];
  busy: boolean;
  error: string | null;
  dict: UiDictionary;
  rootOption?: CategoryMoveRootOption;
  getRowMeta: (category: CategoryEntry) => CategoryMoveRowMeta;
  onSelectCategory: (categoryName: string) => void;
  onClose: () => void;
}

interface MoveTreeNode {
  entry: CategoryEntry;
  leafName: string;
  depth: number;
  children: MoveTreeNode[];
}

export const CategoryMoveModal: React.FC<CategoryMoveModalProps> = ({
  open,
  title,
  sourceLabel,
  sourceCount,
  sourceSummary,
  targetLabel,
  confirmLabel,
  confirmBusyLabel,
  categories,
  busy,
  error,
  dict,
  rootOption,
  getRowMeta,
  onSelectCategory,
  onClose,
}) => {
  const [expandedMap, setExpandedMap] = useState<Record<string, boolean>>({});
  // undefined = no destination selected yet; null = Root; string = category path
  const [selectedTarget, setSelectedTarget] = useState<
    string | null | undefined
  >(undefined);

  useEffect(() => {
    if (!open) return;
    setExpandedMap({});
    setSelectedTarget(undefined);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, busy, onClose]);

  const { rootNodes, parentCategoryNames } = useMemo(() => {
    const nodeMap = new Map<string, MoveTreeNode>();
    for (const c of categories) {
      nodeMap.set(c.name, {
        entry: c,
        leafName: getCategoryLeafName(c.name),
        depth: getCategoryDepth(c.name),
        children: [],
      });
    }
    const roots: MoveTreeNode[] = [];
    for (const c of categories) {
      const node = nodeMap.get(c.name)!;
      const parent = getCategoryParent(c.name);
      if (parent && nodeMap.has(parent)) {
        nodeMap.get(parent)!.children.push(node);
      } else {
        roots.push(node);
      }
    }
    const parents = categories
      .filter((c) => (nodeMap.get(c.name)?.children.length ?? 0) > 0)
      .map((c) => c.name);
    return { rootNodes: roots, parentCategoryNames: parents };
  }, [categories]);

  if (!open) return null;

  const hasExpandable = parentCategoryNames.length > 0;
  const allExpanded =
    hasExpandable && parentCategoryNames.every((name) => Boolean(expandedMap[name]));
  const anyExpanded =
    hasExpandable && parentCategoryNames.some((name) => Boolean(expandedMap[name]));

  const handleExpandAll = () => {
    const next: Record<string, boolean> = {};
    for (const name of parentCategoryNames) {
      next[name] = true;
    }
    setExpandedMap(next);
  };

  const handleCollapseAll = () => {
    setExpandedMap({});
  };

  const toggleNode = (catName: string) => {
    setExpandedMap((prev) => ({ ...prev, [catName]: !prev[catName] }));
  };

  const canConfirm =
    !busy &&
    (selectedTarget === null
      ? Boolean(rootOption && !rootOption.disabled)
      : typeof selectedTarget === 'string');

  const handleConfirmMove = () => {
    if (!canConfirm) return;
    if (selectedTarget === null) {
      rootOption?.onSelect();
    } else if (typeof selectedTarget === 'string') {
      onSelectCategory(selectedTarget);
    }
  };

  const selectedLabel =
    selectedTarget === null
      ? rootOption?.label ?? ''
      : typeof selectedTarget === 'string'
      ? formatCategoryBreadcrumb(selectedTarget)
      : '';

  const renderTreeNode = (node: MoveTreeNode): React.ReactNode => {
    const cat = node.entry;
    const hasChildren = node.children.length > 0;
    const isExpanded = Boolean(expandedMap[cat.name]);
    const meta = getRowMeta(cat);
    const isSelected = selectedTarget === cat.name;

    return (
      <div key={cat.name} className="space-y-0.5">
        <div className="flex items-center gap-1">
          {hasChildren ? (
            <button
              type="button"
              disabled={busy}
              onClick={() => toggleNode(cat.name)}
              title={isExpanded ? dict.collapseAllCats : dict.expandAllCats}
              aria-label={isExpanded ? dict.collapseAllCats : dict.expandAllCats}
              aria-expanded={isExpanded}
              className="flex h-7 w-5 shrink-0 items-center justify-center border border-transparent text-[var(--text-muted)] transition-colors hover:border-[var(--border-main)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)] disabled:opacity-40"
            >
              {isExpanded ? (
                <ChevronDown className="h-3.5 w-3.5" />
              ) : (
                <ChevronRight className="h-3.5 w-3.5" />
              )}
            </button>
          ) : (
            <span className="h-7 w-5 shrink-0" aria-hidden="true" />
          )}

          <button
            type="button"
            disabled={busy || meta.disabled}
            onClick={() => setSelectedTarget(cat.name)}
            aria-pressed={isSelected}
            className={`flex min-w-0 flex-1 items-center justify-between gap-2 border px-2 py-1.5 text-left text-xs text-[var(--text-primary)] transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
              isSelected
                ? 'border-[var(--accent)] bg-[var(--bg-elevated)]'
                : 'border-transparent hover:border-[var(--border-strong)] hover:bg-[var(--bg-elevated)]'
            }`}
          >
            <span className="flex min-w-0 flex-1 items-center gap-1.5">
              {hasChildren && isExpanded ? (
                <FolderOpen className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
              ) : (
                <Folder
                  className={`h-3.5 w-3.5 shrink-0 ${
                    meta.disabled ? 'text-[var(--text-muted)]' : 'text-[var(--accent)]'
                  }`}
                />
              )}
              <span
                className={`truncate ${isSelected ? 'font-semibold' : 'font-medium'}`}
                title={formatCategoryBreadcrumb(cat.name)}
              >
                {node.leafName}
              </span>
            </span>

            <span className="flex shrink-0 items-center gap-1.5">
              {isSelected && (
                <Check className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
              )}
              {meta.isCurrent && (
                <span className="border border-[var(--border-main)] px-1 py-0.5 text-[9px] text-[var(--text-muted)]">
                  {dict.moveCategoryCurrentBadge}
                </span>
              )}
              {meta.customBadge && (
                <span className="border border-[var(--border-main)] px-1 py-0.5 text-[9px] text-[var(--text-muted)]">
                  {meta.customBadge}
                </span>
              )}
              {meta.hasCollision && (
                <span className="border border-[#DC2626]/50 px-1 py-0.5 text-[9px] text-[#DC2626]">
                  {dict.moveCategoryCollisionBadge}
                </span>
              )}
              {meta.showItemCount && (
                <span className="font-mono-tabular text-[10px] text-[var(--text-muted)]">
                  {cat.itemCount}
                </span>
              )}
            </span>
          </button>
        </div>

        {hasChildren && isExpanded && (
          <div className="ml-2.5 space-y-0.5 border-l border-[var(--border-subtle)] pl-3">
            {node.children.map((child) => renderTreeNode(child))}
          </div>
        )}
      </div>
    );
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
      onClick={() => {
        if (!busy) onClose();
      }}
    >
      <div
        className="w-full max-w-md border border-[var(--border-strong)] bg-[var(--bg-panel)] p-4 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-3 flex items-center justify-between border-b border-[var(--border-main)] pb-2">
          <h3 className="text-xs font-semibold text-[var(--text-primary)]">
            {title}
          </h3>
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            aria-label={dict.close}
            className="text-[var(--text-muted)] hover:text-[var(--text-primary)] disabled:opacity-40"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mb-3 border border-[var(--border-main)] bg-[var(--bg-surface)] px-2.5 py-2">
          <div className="mb-0.5 text-[10px] font-semibold text-[var(--text-muted)]">
            {sourceLabel} ({sourceCount})
          </div>
          <div className="truncate text-xs font-medium text-[var(--text-primary)]">
            {sourceSummary}
          </div>
        </div>

        <div className="mb-1.5 flex items-center justify-between gap-2">
          <span className="text-[10px] font-semibold text-[var(--text-muted)]">
            {targetLabel}
          </span>
          {hasExpandable && (
            <div className="flex items-center gap-1">
              <button
                type="button"
                disabled={busy || allExpanded}
                onClick={handleExpandAll}
                className="border border-[var(--border-main)] bg-[var(--bg-surface)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] disabled:opacity-40"
              >
                {dict.expandAllCats}
              </button>
              <button
                type="button"
                disabled={busy || !anyExpanded}
                onClick={handleCollapseAll}
                className="border border-[var(--border-main)] bg-[var(--bg-surface)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] disabled:opacity-40"
              >
                {dict.collapseAllCats}
              </button>
            </div>
          )}
        </div>

        <div className="max-h-72 space-y-0.5 overflow-y-auto border border-[var(--border-main)] bg-[var(--bg-surface)] p-1.5">
          {rootOption && (() => {
            const isRootSelected = selectedTarget === null;
            return (
              <button
                type="button"
                disabled={busy || rootOption.disabled}
                onClick={() => setSelectedTarget(null)}
                aria-pressed={isRootSelected}
                className={`flex w-full items-center justify-between gap-2 border px-2 py-1.5 text-left text-xs text-[var(--text-primary)] transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
                  isRootSelected
                    ? 'border-[var(--accent)] bg-[var(--bg-elevated)]'
                    : 'border-transparent hover:border-[var(--border-strong)] hover:bg-[var(--bg-elevated)]'
                }`}
              >
                <span className="flex min-w-0 flex-1 items-center gap-1.5 font-medium">
                  <Folder className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
                  <span className="truncate">{rootOption.label}</span>
                </span>
                <span className="flex shrink-0 items-center gap-1.5">
                  {isRootSelected && (
                    <Check className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
                  )}
                  {rootOption.isCurrent ? (
                    <span className="border border-[var(--border-main)] px-1 py-0.5 text-[9px] text-[var(--text-muted)]">
                      {dict.moveCategoryCurrentBadge}
                    </span>
                  ) : rootOption.hasCollision ? (
                    <span className="border border-[#DC2626]/50 px-1 py-0.5 text-[9px] text-[#DC2626]">
                      {dict.moveCategoryCollisionBadge}
                    </span>
                  ) : null}
                </span>
              </button>
            );
          })()}

          {rootNodes.map((node) => renderTreeNode(node))}
        </div>

        {error && (
          <p className="mt-2 text-[11px] text-[#DC2626]">{error}</p>
        )}

        <div className="mt-3 flex items-center justify-between gap-3 border-t border-[var(--border-main)] pt-3">
          <div className="min-w-0 flex-1 truncate text-[11px] text-[var(--text-muted)]">
            {selectedLabel ? (
              <span>
                <span className="font-semibold text-[var(--text-secondary)]">
                  {dict.moveSelectedTargetPrefix}:{' '}
                </span>
                <span className="text-[var(--text-primary)]">{selectedLabel}</span>
              </span>
            ) : (
              <span>{dict.moveSelectPrompt}</span>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={onClose}
              className="border border-[var(--border-main)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs font-medium text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] disabled:opacity-40"
            >
              {dict.cancelBtn}
            </button>
            <button
              type="button"
              disabled={!canConfirm}
              onClick={handleConfirmMove}
              className="border border-[var(--btn-accent-bg)] bg-[var(--btn-accent-bg)] px-3.5 py-1.5 text-xs font-semibold text-[var(--btn-accent-text)] transition-colors hover:bg-[var(--btn-accent-hover)] disabled:cursor-not-allowed disabled:opacity-35"
            >
              {busy
                ? confirmBusyLabel ?? dict.movingConfirmBtn
                : confirmLabel ?? dict.moveConfirmBtn}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
