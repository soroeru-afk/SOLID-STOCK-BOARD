import React, { useMemo, useState } from 'react';
import { Check, Film, FolderPlus, FileText, Image as ImageIcon, X } from 'lucide-react';
import { BackupDiffReport } from '../lib/backup';
import { UiDictionary } from '../lib/i18n';
import { isVideoPath } from '../lib/markdown';

interface BackupCompareModalProps {
  dict: UiDictionary;
  report: BackupDiffReport;
  executing: boolean;
  onCancel: () => void;
  onExecuteImport: (options: {
    selectedItemKeys: Set<string>;
    selectedMediaKeys: Set<string>;
    createEmptyMissingCategories: boolean;
  }) => Promise<void>;
}

type DiffFilter = 'all' | 'missing' | 'conflict' | 'identical';

function formatStamp(ts: number): string {
  if (!ts || Number.isNaN(ts)) return '--/-- --:--';
  const d = new Date(ts);
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const min = String(d.getMinutes()).padStart(2, '0');
  return `${mm}/${dd} ${hh}:${min}`;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes}B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)}KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)}MB`;
}

export const BackupCompareModal: React.FC<BackupCompareModalProps> = ({
  dict,
  report,
  executing,
  onCancel,
  onExecuteImport,
}) => {
  const [filter, setFilter] = useState<DiffFilter>('all');
  const [createEmptyCats, setCreateEmptyCats] = useState(true);

  const [selectedItemKeys, setSelectedItemKeys] = useState<Set<string>>(() => {
    const initial = new Set<string>();
    for (const it of report.items) {
      if (it.status === 'missing') initial.add(it.key);
    }
    return initial;
  });

  const [selectedMediaKeys, setSelectedMediaKeys] = useState<Set<string>>(() => {
    const initial = new Set<string>();
    for (const m of report.media) {
      if (m.status === 'missing') initial.add(m.key);
    }
    return initial;
  });

  const selectMissingOnly = () => {
    setSelectedItemKeys(
      new Set(report.items.filter((i) => i.status === 'missing').map((i) => i.key))
    );
    setSelectedMediaKeys(
      new Set(report.media.filter((m) => m.status === 'missing').map((m) => m.key))
    );
  };

  const selectMissingAndConflict = () => {
    setSelectedItemKeys(
      new Set(
        report.items
          .filter((i) => i.status === 'missing' || i.status === 'conflict')
          .map((i) => i.key)
      )
    );
    setSelectedMediaKeys(
      new Set(report.media.filter((m) => m.status === 'missing').map((m) => m.key))
    );
  };

  const clearSelection = () => {
    setSelectedItemKeys(new Set());
    setSelectedMediaKeys(new Set());
  };

  const toggleItem = (key: string) => {
    setSelectedItemKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const toggleMedia = (key: string) => {
    setSelectedMediaKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const visibleMissingCats = useMemo(() => {
    if (filter === 'conflict' || filter === 'identical') return [];
    return report.missingCategories;
  }, [filter, report.missingCategories]);

  const visibleItems = useMemo(() => {
    if (filter === 'all') return report.items;
    return report.items.filter((it) => it.status === filter);
  }, [filter, report.items]);

  const visibleMedia = useMemo(() => {
    if (filter === 'conflict') return [];
    if (filter === 'all') return report.media;
    return report.media.filter((m) => m.status === filter);
  }, [filter, report.media]);

  const queueStats = useMemo(() => {
    let addItems = 0;
    let overwriteItems = 0;
    for (const it of report.items) {
      if (!selectedItemKeys.has(it.key)) continue;
      if (it.status === 'missing') addItems += 1;
      else if (it.status === 'conflict') overwriteItems += 1;
    }
    const addMedia = report.media.filter(
      (m) => m.status === 'missing' && selectedMediaKeys.has(m.key)
    ).length;
    return { addItems, overwriteItems, addMedia };
  }, [report.items, report.media, selectedItemKeys, selectedMediaKeys]);

  const hasWork =
    queueStats.addItems > 0 ||
    queueStats.overwriteItems > 0 ||
    queueStats.addMedia > 0 ||
    (createEmptyCats && report.counts.missingCategories > 0);

  const exportedAtText = useMemo(() => {
    const ms = Date.parse(report.payload.exportedAt);
    return Number.isNaN(ms) ? report.payload.exportedAt : formatStamp(ms);
  }, [report.payload.exportedAt]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
      onClick={() => {
        if (!executing) onCancel();
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[88vh] w-full max-w-4xl flex-col border border-[var(--border-strong)] bg-[var(--bg-panel)] text-[var(--text-primary)]"
      >
        {/* Modal Header */}
        <div className="flex items-center justify-between border-b border-[var(--border-strong)] bg-[var(--bg-surface)] px-5 py-3">
          <div className="min-w-0">
            <h2 className="text-sm font-semibold tracking-wide text-[var(--text-primary)]">
              {dict.backupModalTitle}
            </h2>
            <p className="mt-0.5 truncate font-mono-tabular text-[11px] text-[var(--text-muted)]">
              {dict.backupExportedAtLabel}: {exportedAtText}
              {report.payload.sourceRootName
                ? ` · ${dict.backupSourceLabel}: ${report.payload.sourceRootName}`
                : ''}
            </p>
          </div>
          <button
            type="button"
            disabled={executing}
            onClick={onCancel}
            aria-label={dict.close}
            className="text-[var(--text-muted)] hover:text-[var(--text-primary)] disabled:opacity-40"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Summary Counters */}
        <div className="grid grid-cols-5 border-b border-[var(--border-main)] bg-[var(--bg-app)] font-mono-tabular text-xs">
          <div className="border-r border-[var(--border-main)] px-3 py-2.5">
            <div className="text-[10px] text-[var(--text-muted)]">
              {dict.backupMissingCats}
            </div>
            <div className="mt-0.5 text-sm font-bold text-[var(--accent)]">
              +{report.counts.missingCategories}
            </div>
          </div>
          <div className="border-r border-[var(--border-main)] px-3 py-2.5">
            <div className="text-[10px] text-[var(--text-muted)]">
              {dict.backupMissingItems}
            </div>
            <div className="mt-0.5 text-sm font-bold text-[var(--accent)]">
              +{report.counts.missingItems}
            </div>
          </div>
          <div className="border-r border-[var(--border-main)] px-3 py-2.5">
            <div className="text-[10px] text-[var(--text-muted)]">
              {dict.backupMissingMedia}
            </div>
            <div className="mt-0.5 text-sm font-bold text-[var(--accent)]">
              +{report.counts.missingMedia}
            </div>
          </div>
          <div className="border-r border-[var(--border-main)] px-3 py-2.5">
            <div className="text-[10px] text-[var(--text-muted)]">
              {dict.backupConflictItems}
            </div>
            <div className="mt-0.5 text-sm font-bold text-[#D97706]">
              {report.counts.conflictItems}
            </div>
          </div>
          <div className="px-3 py-2.5">
            <div className="text-[10px] text-[var(--text-muted)]">
              {dict.backupIdenticalTotal}
            </div>
            <div className="mt-0.5 text-sm font-bold text-[var(--text-secondary)]">
              {report.counts.identicalItems + report.counts.identicalMedia}
            </div>
          </div>
        </div>

        {/* Filter & Selection Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-main)] bg-[var(--bg-panel)] px-4 py-2">
          <div className="flex items-center border border-[var(--border-main)] bg-[var(--bg-surface)]">
            {(
              [
                { id: 'all', label: dict.backupFilterAll },
                { id: 'missing', label: dict.backupFilterMissing },
                { id: 'conflict', label: dict.backupFilterConflict },
                { id: 'identical', label: dict.backupFilterIdentical },
              ] as const
            ).map((tab, idx) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilter(tab.id)}
                className={`px-2.5 py-1 text-[11px] font-medium transition-colors whitespace-nowrap ${
                  idx > 0 ? 'border-l border-[var(--border-main)]' : ''
                } ${
                  filter === tab.id
                    ? 'bg-[var(--btn-primary-bg)] text-[var(--btn-primary-text)]'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={selectMissingOnly}
              className="border border-[var(--border-main)] bg-[var(--bg-surface)] px-2.5 py-1 text-[11px] font-medium text-[var(--text-primary)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-elevated)] whitespace-nowrap"
            >
              {dict.backupSelectMissingOnly}
            </button>
            {report.counts.conflictItems > 0 && (
              <button
                type="button"
                onClick={selectMissingAndConflict}
                className="border border-[var(--border-main)] bg-[var(--bg-surface)] px-2.5 py-1 text-[11px] font-medium text-[#D97706] hover:border-[#D97706] hover:bg-[var(--bg-elevated)] whitespace-nowrap"
              >
                {dict.backupSelectMissingAndConflict}
              </button>
            )}
            <button
              type="button"
              onClick={clearSelection}
              className="border border-[var(--border-main)] bg-[var(--bg-surface)] px-2.5 py-1 text-[11px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] whitespace-nowrap"
            >
              {dict.backupClearSelection}
            </button>
          </div>
        </div>

        {/* Comparison Table */}
        <div className="min-h-[220px] flex-1 overflow-y-auto bg-[var(--bg-input)] p-3">
          {visibleMissingCats.length === 0 &&
          visibleItems.length === 0 &&
          visibleMedia.length === 0 ? (
            <div className="flex h-40 items-center justify-center border border-dashed border-[var(--border-main)] text-xs text-[var(--text-muted)]">
              {dict.backupNothingToShow}
            </div>
          ) : (
            <div className="space-y-1">
              {/* Missing Categories */}
              {visibleMissingCats.map((catName) => (
                <div
                  key={`cat-${catName}`}
                  className="flex items-center gap-2.5 border border-[var(--border-main)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs"
                >
                  <span className="flex h-4 w-4 shrink-0 items-center justify-center border border-[var(--accent)] text-[var(--accent)]">
                    <FolderPlus className="h-3 w-3" />
                  </span>
                  <span className="shrink-0 border border-[var(--accent)] px-1.5 py-0.5 font-mono-tabular text-[10px] font-semibold text-[var(--accent)]">
                    {dict.backupBadgeMissing}
                  </span>
                  <span className="shrink-0 font-mono-tabular text-[10px] text-[var(--text-muted)]">
                    {dict.backupBadgeDir}
                  </span>
                  <span className="min-w-0 flex-1 truncate font-semibold text-[var(--text-primary)]">
                    {catName}
                  </span>
                </div>
              ))}

              {/* Items */}
              {visibleItems.map((entry) => {
                const selectable = entry.status !== 'identical';
                const checked = selectedItemKeys.has(entry.key);
                const newerHint =
                  entry.status === 'conflict' && entry.existing
                    ? entry.incoming.updatedAt > entry.existing.updatedAt
                      ? dict.backupIncomingNewer
                      : entry.incoming.updatedAt < entry.existing.updatedAt
                      ? dict.backupCurrentNewer
                      : null
                    : null;

                return (
                  <label
                    key={`item-${entry.key}`}
                    className={`flex items-center gap-2.5 border px-3 py-1.5 text-xs transition-colors ${
                      selectable ? 'cursor-pointer' : 'opacity-70'
                    } ${
                      checked
                        ? 'border-[var(--border-strong)] bg-[var(--bg-panel)]'
                        : 'border-[var(--border-main)] bg-[var(--bg-surface)]'
                    }`}
                  >
                    {selectable ? (
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleItem(entry.key)}
                        className="h-3.5 w-3.5 shrink-0 accent-[var(--accent)]"
                      />
                    ) : (
                      <span className="flex h-3.5 w-3.5 shrink-0 items-center justify-center text-[var(--text-muted)]">
                        <Check className="h-3 w-3" />
                      </span>
                    )}

                    <span
                      className={`shrink-0 border px-1.5 py-0.5 font-mono-tabular text-[10px] font-semibold ${
                        entry.status === 'missing'
                          ? 'border-[var(--accent)] text-[var(--accent)]'
                          : entry.status === 'conflict'
                          ? 'border-[#D97706] text-[#D97706]'
                          : 'border-[var(--border-main)] text-[var(--text-muted)]'
                      }`}
                    >
                      {entry.status === 'missing'
                        ? dict.backupBadgeMissing
                        : entry.status === 'conflict'
                        ? dict.backupBadgeConflict
                        : dict.backupBadgeIdentical}
                    </span>

                    <span className="inline-flex shrink-0 items-center gap-1 font-mono-tabular text-[10px] text-[var(--text-muted)]">
                      <FileText className="h-3 w-3" />
                      {dict.backupBadgeItem}
                    </span>

                    <span className="max-w-[130px] shrink-0 truncate border border-[var(--border-subtle)] bg-[var(--bg-input)] px-1.5 py-0.5 text-[10px] text-[var(--text-secondary)]">
                      {entry.categoryName}
                    </span>

                    <div className="min-w-0 flex-1">
                      <div className="truncate font-medium text-[var(--text-primary)]">
                        {entry.title}
                      </div>
                      <div className="truncate font-mono-tabular text-[10px] text-[var(--text-muted)]">
                        {entry.fileName}
                      </div>
                    </div>

                    <div className="shrink-0 text-right font-mono-tabular text-[10px] text-[var(--text-muted)]">
                      {entry.status === 'conflict' && entry.existing ? (
                        <div>
                          <span>
                            {formatStamp(entry.incoming.updatedAt)} vs{' '}
                            {formatStamp(entry.existing.updatedAt)}
                          </span>
                          {newerHint && (
                            <div className="text-[9px] text-[#D97706]">
                              {newerHint}
                            </div>
                          )}
                        </div>
                      ) : (
                        <span>{formatStamp(entry.incoming.updatedAt)}</span>
                      )}
                    </div>
                  </label>
                );
              })}

              {/* Media Assets */}
              {visibleMedia.map((m) => {
                const selectable = m.status === 'missing';
                const checked = selectedMediaKeys.has(m.key);
                const isVideo =
                  m.mimeType.startsWith('video/') || isVideoPath(m.fileName);

                return (
                  <label
                    key={`media-${m.key}`}
                    className={`flex items-center gap-2.5 border px-3 py-1.5 text-xs transition-colors ${
                      selectable ? 'cursor-pointer' : 'opacity-70'
                    } ${
                      checked
                        ? 'border-[var(--border-strong)] bg-[var(--bg-panel)]'
                        : 'border-[var(--border-main)] bg-[var(--bg-surface)]'
                    }`}
                  >
                    {selectable ? (
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleMedia(m.key)}
                        className="h-3.5 w-3.5 shrink-0 accent-[var(--accent)]"
                      />
                    ) : (
                      <span className="flex h-3.5 w-3.5 shrink-0 items-center justify-center text-[var(--text-muted)]">
                        <Check className="h-3 w-3" />
                      </span>
                    )}

                    <span
                      className={`shrink-0 border px-1.5 py-0.5 font-mono-tabular text-[10px] font-semibold ${
                        m.status === 'missing'
                          ? 'border-[var(--accent)] text-[var(--accent)]'
                          : 'border-[var(--border-main)] text-[var(--text-muted)]'
                      }`}
                    >
                      {m.status === 'missing'
                        ? dict.backupBadgeMissing
                        : dict.backupBadgeIdentical}
                    </span>

                    <span className="inline-flex shrink-0 items-center gap-1 font-mono-tabular text-[10px] text-[var(--text-muted)]">
                      {isVideo ? (
                        <Film className="h-3 w-3" />
                      ) : (
                        <ImageIcon className="h-3 w-3" />
                      )}
                      {dict.backupBadgeMedia}
                    </span>

                    <span className="max-w-[130px] shrink-0 truncate border border-[var(--border-subtle)] bg-[var(--bg-input)] px-1.5 py-0.5 text-[10px] text-[var(--text-secondary)]">
                      {m.categoryName}
                    </span>

                    <span className="min-w-0 flex-1 truncate font-mono-tabular text-[11px] text-[var(--text-primary)]">
                      {m.relativePath}
                    </span>

                    <span className="shrink-0 font-mono-tabular text-[10px] text-[var(--text-muted)]">
                      {formatBytes(m.size)}
                    </span>
                  </label>
                );
              })}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border-strong)] bg-[var(--bg-panel)] px-5 py-3">
          <div className="flex flex-wrap items-center gap-4">
            {report.counts.missingCategories > 0 && (
              <label className="flex cursor-pointer items-center gap-2 text-xs text-[var(--text-secondary)]">
                <input
                  type="checkbox"
                  checked={createEmptyCats}
                  onChange={(e) => setCreateEmptyCats(e.target.checked)}
                  className="h-3.5 w-3.5 accent-[var(--accent)]"
                />
                <span>{dict.backupCreateEmptyCats}</span>
              </label>
            )}
            <span className="font-mono-tabular text-[11px] text-[var(--text-secondary)]">
              {dict.backupSelectionSummaryPrefix}: +
              {queueStats.addItems} {dict.backupBadgeItem} / +
              {queueStats.addMedia} {dict.backupBadgeMedia}
              {queueStats.overwriteItems > 0
                ? ` / ${queueStats.overwriteItems} OVERWRITE`
                : ''}
            </span>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={executing}
              onClick={onCancel}
              className="border border-[var(--border-main)] px-4 py-1.5 text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] disabled:opacity-40"
            >
              {dict.cancelBtn}
            </button>
            <button
              type="button"
              disabled={executing || !hasWork}
              onClick={() =>
                onExecuteImport({
                  selectedItemKeys,
                  selectedMediaKeys,
                  createEmptyMissingCategories: createEmptyCats,
                })
              }
              className="bg-[var(--btn-primary-bg)] px-4 py-1.5 text-xs font-semibold text-[var(--btn-primary-text)] hover:bg-[var(--btn-primary-hover)] disabled:opacity-40"
            >
              {executing ? dict.backupExecutingBtn : dict.backupExecuteBtn}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
