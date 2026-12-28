import React, { useEffect, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  ListTree,
  Minus,
  Pause,
  Pencil,
  Play,
  Plus,
  Trash2,
  Volume2,
  X,
} from 'lucide-react';
import {
  AiSearchArchiveTurn,
  MarkdownHeadingItem,
} from '../lib/aiSearchArchive';
import { UiDictionary } from '../lib/i18n';

interface PreviewTocPanelProps {
  mode: 'archive' | 'markdown' | 'empty';
  side: 'left' | 'right';
  width: number;
  fontSize: number;
  turns?: AiSearchArchiveTurn[];
  totalArchiveTurns?: number;
  isArchiveFiltered?: boolean;
  headings?: MarkdownHeadingItem[];
  activeId: string | null;
  speechState?: 'idle' | 'playing' | 'paused';
  speechTocId?: string | null;
  showReadButtons: boolean;
  whiteboardMode: boolean;
  dict: UiDictionary;
  onChangeSide: (side: 'left' | 'right') => void;
  onChangeFontSize: (size: number) => void;
  onToggleReadButtons: () => void;
  onSelectTurn: (turnId: string) => void;
  onSelectHeading: (heading: MarkdownHeadingItem) => void;
  onPlayFromTurn?: (turnId: string) => void;
  onPlayFromHeading?: (heading: MarkdownHeadingItem) => void;
  onDeleteArchiveTurns?: (sourceIndices: number[]) => void;
  onMoveArchiveTurn?: (fromIndex: number, toIndex: number) => void;
  onClose: () => void;
}

const MIN_TOC_FONT_SIZE = 10;
const MAX_TOC_FONT_SIZE = 24;
export const MIN_TOC_WIDTH = 160;
export const MAX_TOC_WIDTH = 520;
export const DEFAULT_TOC_WIDTH = 240;

export const PreviewTocPanel: React.FC<PreviewTocPanelProps> = ({
  mode,
  side,
  width,
  fontSize,
  turns = [],
  totalArchiveTurns,
  isArchiveFiltered = false,
  headings = [],
  activeId,
  speechState = 'idle',
  speechTocId = null,
  showReadButtons,
  whiteboardMode,
  dict,
  onChangeSide,
  onChangeFontSize,
  onToggleReadButtons,
  onSelectTurn,
  onSelectHeading,
  onPlayFromTurn,
  onPlayFromHeading,
  onDeleteArchiveTurns,
  onMoveArchiveTurn,
  onClose,
}) => {
  const [editMode, setEditMode] = useState(false);
  const [checkedIndices, setCheckedIndices] = useState<number[]>([]);
  const [lastCheckedPos, setLastCheckedPos] = useState<number | null>(null);

  const canArchiveEdit = Boolean(
    mode === 'archive' && onDeleteArchiveTurns && onMoveArchiveTurn
  );

  useEffect(() => {
    if (!canArchiveEdit) {
      setEditMode(false);
      setCheckedIndices([]);
      setLastCheckedPos(null);
    }
  }, [canArchiveEdit]);

  useEffect(() => {
    const validSet = new Set(turns.map((t) => t.sourceIndex));
    setCheckedIndices((prev) => {
      const next = prev.filter((idx) => validSet.has(idx));
      return next.length === prev.length ? prev : next;
    });
    setLastCheckedPos(null);
  }, [turns]);

  const count =
    mode === 'archive' ? turns.length : mode === 'markdown' ? headings.length : 0;
  const totalTurnsCount = totalArchiveTurns ?? turns.length;
  const checkedSet = new Set(checkedIndices);
  const allVisibleChecked =
    turns.length > 0 && turns.every((t) => checkedSet.has(t.sourceIndex));
  const canDeleteChecked =
    checkedIndices.length > 0 && totalTurnsCount - checkedIndices.length >= 1;

  const singleCheckedTurn =
    checkedIndices.length === 1
      ? turns.find((t) => t.sourceIndex === checkedIndices[0]) ?? null
      : null;
  const activeTurn = activeId
    ? turns.find((t) => t.id === activeId) ?? null
    : null;
  const cutAfterTarget = singleCheckedTurn ?? activeTurn;
  const canCutAfter = Boolean(
    !isArchiveFiltered &&
      cutAfterTarget &&
      cutAfterTarget.sourceIndex > 0 &&
      totalTurnsCount > 1
  );

  const handleToggleCheck = (
    visiblePos: number,
    sourceIndex: number,
    shiftKey: boolean
  ) => {
    if (shiftKey && lastCheckedPos !== null && lastCheckedPos !== visiblePos) {
      const start = Math.min(lastCheckedPos, visiblePos);
      const end = Math.max(lastCheckedPos, visiblePos);
      const rangeIndices = turns
        .slice(start, end + 1)
        .map((t) => t.sourceIndex);
      setCheckedIndices((prev) => Array.from(new Set([...prev, ...rangeIndices])));
      setLastCheckedPos(visiblePos);
      return;
    }
    setCheckedIndices((prev) =>
      prev.includes(sourceIndex)
        ? prev.filter((i) => i !== sourceIndex)
        : [...prev, sourceIndex]
    );
    setLastCheckedPos(visiblePos);
  };

  const handleToggleCheckAll = () => {
    if (allVisibleChecked) {
      setCheckedIndices([]);
    } else {
      setCheckedIndices(turns.map((t) => t.sourceIndex));
    }
    setLastCheckedPos(null);
  };

  const clampedFontSize = Math.min(
    MAX_TOC_FONT_SIZE,
    Math.max(MIN_TOC_FONT_SIZE, fontSize || 13)
  );
  const clampedWidth = Math.min(
    MAX_TOC_WIDTH,
    Math.max(MIN_TOC_WIDTH, Math.round(width || DEFAULT_TOC_WIDTH))
  );
  const badgeFontSize = Math.max(10, clampedFontSize - 2);
  const headingTagSize = Math.max(9, clampedFontSize - 3);

  return (
    <aside
      aria-label={dict.tocTitle}
      style={{ width: `${clampedWidth}px` }}
      className={`no-print flex shrink-0 flex-col min-h-0 overflow-hidden ${
        whiteboardMode
          ? 'bg-[#F8FAFC] text-[#111827]'
          : 'bg-[var(--bg-panel)] text-[var(--text-primary)]'
      }`}
    >
      {/* Fixed Non-Scrolling Header */}
      <div
        className={`flex h-9 shrink-0 items-center justify-between gap-1.5 border-b px-2.5 ${
          whiteboardMode
            ? 'border-[#CBD5E1] bg-[#F1F5F9]'
            : 'border-[var(--border-main)] bg-[var(--bg-panel)]'
        }`}
      >
        <div className="flex min-w-0 items-center gap-1.5">
          <ListTree className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
          <span className="truncate font-mono-tabular text-[11px] font-bold tracking-wider">
            {dict.tocTitle}
          </span>
          {count > 0 && (
            <span
              className={`font-mono-tabular text-[10px] ${
                whiteboardMode ? 'text-[#64748B]' : 'text-[var(--text-muted)]'
              }`}
            >
              ({count})
            </span>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <div
            className={`flex h-5 items-center border ${
              whiteboardMode
                ? 'border-[#CBD5E1] bg-white'
                : 'border-[var(--border-main)] bg-[var(--bg-surface)]'
            }`}
          >
            <button
              type="button"
              onClick={() => onChangeSide('left')}
              title={dict.tocSideLeftTitle}
              aria-pressed={side === 'left'}
              className={`flex h-full items-center px-1.5 font-mono-tabular text-[10px] font-semibold transition-colors ${
                side === 'left'
                  ? 'bg-[var(--btn-primary-bg)] text-[var(--btn-primary-text)]'
                  : whiteboardMode
                  ? 'text-[#64748B] hover:text-[#111827]'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
              }`}
            >
              {dict.tocSideLeft}
            </button>
            <button
              type="button"
              onClick={() => onChangeSide('right')}
              title={dict.tocSideRightTitle}
              aria-pressed={side === 'right'}
              className={`flex h-full items-center border-l px-1.5 font-mono-tabular text-[10px] font-semibold transition-colors ${
                whiteboardMode ? 'border-[#CBD5E1]' : 'border-[var(--border-main)]'
              } ${
                side === 'right'
                  ? 'bg-[var(--btn-primary-bg)] text-[var(--btn-primary-text)]'
                  : whiteboardMode
                  ? 'text-[#64748B] hover:text-[#111827]'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
              }`}
            >
              {dict.tocSideRight}
            </button>
          </div>
          <button
            type="button"
            onClick={onClose}
            title={dict.tocCloseTitle}
            aria-label={dict.tocCloseTitle}
            className={`flex h-5 w-5 shrink-0 items-center justify-center transition-colors ${
              whiteboardMode
                ? 'text-[#64748B] hover:text-[#111827]'
                : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
            }`}
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Fixed Font Size Stepper + Read-Button Toggle Bar */}
      <div
        className={`flex h-7 shrink-0 items-center justify-between gap-1.5 border-b px-2.5 ${
          whiteboardMode
            ? 'border-[#CBD5E1] bg-white'
            : 'border-[var(--border-main)] bg-[var(--bg-surface)]'
        }`}
      >
        <span
          className={`truncate text-[10px] font-medium ${
            whiteboardMode ? 'text-[#64748B]' : 'text-[var(--text-muted)]'
          }`}
        >
          {dict.tocFontSizeLabel}
        </span>
        <div className="flex shrink-0 items-center gap-1.5">
          <div
            className={`flex h-5 shrink-0 items-center border ${
              whiteboardMode
                ? 'border-[#CBD5E1] bg-[#F8FAFC]'
                : 'border-[var(--border-main)] bg-[var(--bg-input)]'
            }`}
          >
            <button
              type="button"
              disabled={clampedFontSize <= MIN_TOC_FONT_SIZE}
              onClick={() =>
                onChangeFontSize(Math.max(MIN_TOC_FONT_SIZE, clampedFontSize - 1))
              }
              title={dict.tocFontSizeDecreaseTitle}
              aria-label={dict.tocFontSizeDecreaseTitle}
              className={`flex h-full w-5 items-center justify-center transition-colors disabled:opacity-35 ${
                whiteboardMode
                  ? 'text-[#475569] hover:bg-[#E2E8F0] hover:text-[#0F172A]'
                  : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
              }`}
            >
              <Minus className="h-2.5 w-2.5" />
            </button>
            <span
              className={`border-x px-1.5 font-mono-tabular text-[10px] font-semibold ${
                whiteboardMode
                  ? 'border-[#CBD5E1] text-[#0F172A]'
                  : 'border-[var(--border-main)] text-[var(--text-primary)]'
              }`}
            >
              {clampedFontSize}PX
            </span>
            <button
              type="button"
              disabled={clampedFontSize >= MAX_TOC_FONT_SIZE}
              onClick={() =>
                onChangeFontSize(Math.min(MAX_TOC_FONT_SIZE, clampedFontSize + 1))
              }
              title={dict.tocFontSizeIncreaseTitle}
              aria-label={dict.tocFontSizeIncreaseTitle}
              className={`flex h-full w-5 items-center justify-center transition-colors disabled:opacity-35 ${
                whiteboardMode
                  ? 'text-[#475569] hover:bg-[#E2E8F0] hover:text-[#0F172A]'
                  : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
              }`}
            >
              <Plus className="h-2.5 w-2.5" />
            </button>
          </div>

          <button
            type="button"
            onClick={onToggleReadButtons}
            title={dict.tocToggleReadButtonsTitle}
            aria-label={dict.tocToggleReadButtonsTitle}
            aria-pressed={showReadButtons}
            className={`flex h-5 w-6 shrink-0 items-center justify-center border transition-colors ${
              showReadButtons
                ? 'border-[var(--btn-accent-bg)] bg-[var(--btn-accent-bg)] text-[var(--btn-accent-text)]'
                : whiteboardMode
                ? 'border-[#CBD5E1] bg-[#F8FAFC] text-[#64748B] hover:bg-[#E2E8F0] hover:text-[#0F172A]'
                : 'border-[var(--border-main)] bg-[var(--bg-input)] text-[var(--text-muted)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]'
            }`}
          >
            <Volume2 className="h-3 w-3 shrink-0" />
          </button>
        </div>
      </div>

      {/* Archive Outline Edit Controls Bar */}
      {canArchiveEdit && (
        <div
          className={`shrink-0 border-b px-2.5 py-1.5 space-y-1.5 ${
            whiteboardMode
              ? 'border-[#CBD5E1] bg-[#F8FAFC]'
              : 'border-[var(--border-main)] bg-[var(--bg-panel)]'
          }`}
        >
          <div className="flex items-center justify-between gap-1.5">
            <button
              type="button"
              disabled={turns.length === 0}
              onClick={() => {
                setEditMode((v) => !v);
                setCheckedIndices([]);
                setLastCheckedPos(null);
              }}
              title={dict.tocEditTitle}
              aria-pressed={editMode}
              className={`flex h-6 items-center gap-1 border px-2 font-mono-tabular text-[10px] font-semibold transition-colors whitespace-nowrap disabled:opacity-40 ${
                editMode
                  ? 'border-[var(--btn-accent-bg)] bg-[var(--btn-accent-bg)] text-[var(--btn-accent-text)]'
                  : whiteboardMode
                  ? 'border-[#CBD5E1] bg-white text-[#334155] hover:border-[#94A3B8] hover:text-[#0F172A]'
                  : 'border-[var(--border-main)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]'
              }`}
            >
              <Pencil className="h-3 w-3 shrink-0" />
              <span>{editMode ? dict.tocEditDoneBtn : dict.tocEditBtn}</span>
            </button>

            {editMode && (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={turns.length === 0}
                  onClick={handleToggleCheckAll}
                  className={`h-6 border px-2 text-[10px] font-medium transition-colors whitespace-nowrap disabled:opacity-40 ${
                    whiteboardMode
                      ? 'border-[#CBD5E1] bg-white text-[#334155] hover:bg-[#F1F5F9]'
                      : 'border-[var(--border-main)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {allVisibleChecked ? dict.tocDeselectAll : dict.tocSelectAll}
                </button>
                <span
                  className={`font-mono-tabular text-[10px] whitespace-nowrap ${
                    whiteboardMode ? 'text-[#64748B]' : 'text-[var(--text-muted)]'
                  }`}
                >
                  {checkedIndices.length}
                </span>
              </div>
            )}
          </div>

          {editMode && (
            <div className="grid grid-cols-2 gap-1">
              <button
                type="button"
                disabled={!canDeleteChecked}
                title={
                  checkedIndices.length >= totalTurnsCount && totalTurnsCount > 0
                    ? dict.tocMinOneTurnNotice
                    : dict.tocDeleteSelectedTitle
                }
                onClick={() => {
                  if (!canDeleteChecked) return;
                  onDeleteArchiveTurns?.(checkedIndices);
                  setCheckedIndices([]);
                  setLastCheckedPos(null);
                }}
                className={`flex h-6 items-center justify-center gap-1 border px-1.5 text-[10px] font-semibold transition-colors whitespace-nowrap disabled:opacity-35 ${
                  canDeleteChecked
                    ? 'border-[#DC2626] bg-[#DC2626] text-white hover:bg-[#EF4444]'
                    : whiteboardMode
                    ? 'border-[#CBD5E1] bg-white text-[#64748B]'
                    : 'border-[var(--border-main)] bg-[var(--bg-surface)] text-[var(--text-muted)]'
                }`}
              >
                <Trash2 className="h-3 w-3 shrink-0" />
                <span className="truncate">
                  {dict.tocDeleteSelected}
                  {checkedIndices.length > 0 ? ` (${checkedIndices.length})` : ''}
                </span>
              </button>

              <button
                type="button"
                disabled={!canCutAfter}
                title={dict.tocDeleteAfterTitle}
                onClick={() => {
                  if (!canCutAfter || !cutAfterTarget) return;
                  const toCut: number[] = [];
                  for (let i = cutAfterTarget.sourceIndex; i < totalTurnsCount; i++) {
                    toCut.push(i);
                  }
                  onDeleteArchiveTurns?.(toCut);
                  setCheckedIndices([]);
                  setLastCheckedPos(null);
                }}
                className={`flex h-6 items-center justify-center gap-1 border px-1.5 text-[10px] font-semibold transition-colors whitespace-nowrap disabled:opacity-35 ${
                  canCutAfter
                    ? whiteboardMode
                      ? 'border-[#DC2626] bg-white text-[#DC2626] hover:bg-[#FEF2F2]'
                      : 'border-[#DC2626]/70 bg-[var(--bg-surface)] text-[#EF4444] hover:bg-[#DC2626] hover:text-white'
                    : whiteboardMode
                    ? 'border-[#CBD5E1] bg-white text-[#64748B]'
                    : 'border-[var(--border-main)] bg-[var(--bg-surface)] text-[var(--text-muted)]'
                }`}
              >
                <span className="truncate">
                  {cutAfterTarget && canCutAfter
                    ? `#${cutAfterTarget.turnNumber}${dict.tocDeleteAfter}`
                    : dict.tocDeleteAfter}
                </span>
              </button>
            </div>
          )}
        </div>
      )}

      {/* Independent Scrollable List */}
      <div className="flex-1 min-h-0 overflow-y-auto p-1.5">
        {mode === 'archive' ? (
          turns.length === 0 ? (
            <p
              style={{ fontSize: `${clampedFontSize}px` }}
              className={`px-2 py-4 leading-relaxed ${
                whiteboardMode ? 'text-[#64748B]' : 'text-[var(--text-muted)]'
              }`}
            >
              {dict.tocEmptyArchive}
            </p>
          ) : (
            <ul className="space-y-1">
              {turns.map((turn, visibleIdx) => {
                const isActive = activeId === turn.id;
                const isChecked = checkedSet.has(turn.sourceIndex);
                const snippet = (turn.userText || turn.aiText || '')
                  .replace(/\s+/g, ' ')
                  .trim();
                const displayText = snippet
                  ? snippet.length > 56
                    ? `${snippet.slice(0, 56)}...`
                    : snippet
                  : `${dict.archiveTurnPrefix} ${turn.turnNumber}`;

                return (
                  <li key={`${turn.id}-${turn.sourceIndex}`}>
                    <div
                      className={`group flex w-full items-stretch border transition-colors ${
                        isActive
                          ? whiteboardMode
                            ? 'border-[#CBD5E1] border-l-2 border-l-[var(--accent)] bg-white text-[#0F172A]'
                            : 'border-[var(--border-strong)] border-l-2 border-l-[var(--accent)] bg-[var(--bg-elevated)] text-[var(--text-primary)]'
                          : isChecked && editMode
                          ? whiteboardMode
                            ? 'border-[#CBD5E1] bg-white text-[#0F172A]'
                            : 'border-[var(--border-main)] bg-[var(--bg-surface)] text-[var(--text-primary)]'
                          : whiteboardMode
                          ? 'border-transparent text-[#334155] hover:border-[#E2E8F0] hover:bg-white hover:text-[#0F172A]'
                          : 'border-transparent text-[var(--text-secondary)] hover:border-[var(--border-subtle)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      {editMode && (
                        <button
                          type="button"
                          role="checkbox"
                          aria-checked={isChecked}
                          onClick={(e) => {
                            e.stopPropagation();
                            handleToggleCheck(visibleIdx, turn.sourceIndex, e.shiftKey);
                          }}
                          className="flex shrink-0 items-center justify-center pl-1.5 pr-0.5"
                        >
                          <span
                            className={`flex h-3.5 w-3.5 items-center justify-center border transition-colors ${
                              isChecked
                                ? 'border-[var(--btn-accent-bg)] bg-[var(--btn-accent-bg)] text-[var(--btn-accent-text)]'
                                : whiteboardMode
                                ? 'border-[#94A3B8] bg-white'
                                : 'border-[var(--border-strong)] bg-[var(--bg-input)]'
                            }`}
                          >
                            {isChecked && <Check className="h-2.5 w-2.5" />}
                          </span>
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => onSelectTurn(turn.id)}
                        title={snippet || `${dict.archiveTurnPrefix} ${turn.turnNumber}`}
                        style={{ fontSize: `${clampedFontSize}px` }}
                        className={`flex min-w-0 flex-1 items-start gap-1.5 px-2 py-1.5 text-left leading-snug ${
                          isActive ? 'font-semibold' : ''
                        }`}
                      >
                        <span
                          style={{ fontSize: `${badgeFontSize}px` }}
                          className="shrink-0 font-mono-tabular font-bold text-[var(--accent)] mt-0.5"
                        >
                          #{turn.turnNumber}
                        </span>
                        <span className="min-w-0 flex-1 break-words line-clamp-2">
                          {displayText}
                        </span>
                      </button>

                      {editMode && canArchiveEdit ? (
                        <div
                          className={`flex shrink-0 items-stretch border-l ${
                            whiteboardMode
                              ? 'border-[#E2E8F0]'
                              : 'border-[var(--border-subtle)]'
                          }`}
                        >
                          <button
                            type="button"
                            disabled={visibleIdx === 0}
                            onClick={(e) => {
                              e.stopPropagation();
                              if (visibleIdx > 0) {
                                onMoveArchiveTurn?.(
                                  turn.sourceIndex,
                                  turns[visibleIdx - 1].sourceIndex
                                );
                              }
                            }}
                            title={dict.tocMoveUpTitle}
                            aria-label={dict.tocMoveUpTitle}
                            className={`flex w-5 items-center justify-center transition-colors disabled:opacity-25 ${
                              whiteboardMode
                                ? 'text-[#475569] hover:bg-[#F1F5F9] hover:text-[#0F172A]'
                                : 'text-[var(--text-muted)] hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)]'
                            }`}
                          >
                            <ChevronUp className="h-3 w-3" />
                          </button>
                          <button
                            type="button"
                            disabled={visibleIdx >= turns.length - 1}
                            onClick={(e) => {
                              e.stopPropagation();
                              if (visibleIdx < turns.length - 1) {
                                onMoveArchiveTurn?.(
                                  turn.sourceIndex,
                                  turns[visibleIdx + 1].sourceIndex
                                );
                              }
                            }}
                            title={dict.tocMoveDownTitle}
                            aria-label={dict.tocMoveDownTitle}
                            className={`flex w-5 items-center justify-center border-l transition-colors disabled:opacity-25 ${
                              whiteboardMode
                                ? 'border-[#E2E8F0] text-[#475569] hover:bg-[#F1F5F9] hover:text-[#0F172A]'
                                : 'border-[var(--border-subtle)] text-[var(--text-muted)] hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)]'
                            }`}
                          >
                            <ChevronDown className="h-3 w-3" />
                          </button>
                          <button
                            type="button"
                            disabled={totalTurnsCount <= 1}
                            onClick={(e) => {
                              e.stopPropagation();
                              if (totalTurnsCount > 1) {
                                onDeleteArchiveTurns?.([turn.sourceIndex]);
                              }
                            }}
                            title={
                              totalTurnsCount <= 1
                                ? dict.tocMinOneTurnNotice
                                : dict.tocDeleteOneTitle
                            }
                            aria-label={dict.tocDeleteOneTitle}
                            className={`flex w-5 items-center justify-center border-l transition-colors disabled:opacity-25 ${
                              whiteboardMode
                                ? 'border-[#E2E8F0] text-[#64748B] hover:bg-[#FEF2F2] hover:text-[#DC2626]'
                                : 'border-[var(--border-subtle)] text-[var(--text-muted)] hover:bg-[var(--bg-surface)] hover:text-[#EF4444]'
                            }`}
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        </div>
                      ) : (
                        showReadButtons && onPlayFromTurn && (() => {
                          const isPlayingThis =
                            speechTocId === turn.id && speechState === 'playing';
                          const isPausedThis =
                            speechTocId === turn.id && speechState === 'paused';
                          const btnTitle = isPlayingThis
                            ? dict.speechPauseTitle
                            : isPausedThis
                            ? dict.speechResumeTitle
                            : dict.tocPlayFromHereTitle;
                          return (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onPlayFromTurn(turn.id);
                              }}
                              title={btnTitle}
                              aria-label={btnTitle}
                              className={`flex w-7 shrink-0 items-center justify-center border-l transition-colors ${
                                whiteboardMode
                                  ? 'border-[#E2E8F0]'
                                  : 'border-[var(--border-subtle)]'
                              } ${
                                isPlayingThis
                                  ? 'bg-[var(--btn-primary-bg)] text-[var(--btn-primary-text)]'
                                  : isPausedThis
                                  ? whiteboardMode
                                    ? 'bg-[#F1F5F9] text-[var(--accent)] hover:bg-[#E2E8F0]'
                                    : 'bg-[var(--bg-surface)] text-[var(--accent)] hover:bg-[var(--bg-hover)]'
                                  : whiteboardMode
                                  ? 'text-[#64748B] hover:bg-[#F1F5F9] hover:text-[var(--accent)]'
                                  : 'text-[var(--text-muted)] hover:bg-[var(--bg-surface)] hover:text-[var(--accent)]'
                              }`}
                            >
                              {isPlayingThis ? (
                                <Pause className="h-3.5 w-3.5 shrink-0" />
                              ) : isPausedThis ? (
                                <Play className="h-3.5 w-3.5 shrink-0" />
                              ) : (
                                <Volume2 className="h-3.5 w-3.5 shrink-0" />
                              )}
                            </button>
                          );
                        })()
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )
        ) : mode === 'markdown' ? (
          headings.length === 0 ? (
            <p
              style={{ fontSize: `${clampedFontSize}px` }}
              className={`px-2 py-4 leading-relaxed ${
                whiteboardMode ? 'text-[#64748B]' : 'text-[var(--text-muted)]'
              }`}
            >
              {dict.tocEmptyMarkdown}
            </p>
          ) : (
            <ul className="space-y-0.5">
              {headings.map((h) => {
                const isActive = activeId === h.id;
                const indentCls =
                  h.level === 1
                    ? 'pl-2 font-semibold'
                    : h.level === 2
                    ? 'pl-4 font-medium'
                    : 'pl-6 font-normal';

                return (
                  <li key={h.id}>
                    <div
                      className={`group flex w-full items-stretch border transition-colors ${
                        isActive
                          ? whiteboardMode
                            ? 'border-[#CBD5E1] border-l-2 border-l-[var(--accent)] bg-white text-[#0F172A]'
                            : 'border-[var(--border-strong)] border-l-2 border-l-[var(--accent)] bg-[var(--bg-elevated)] text-[var(--text-primary)]'
                          : whiteboardMode
                          ? 'border-transparent text-[#334155] hover:border-[#E2E8F0] hover:bg-white hover:text-[#0F172A]'
                          : 'border-transparent text-[var(--text-secondary)] hover:border-[var(--border-subtle)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => onSelectHeading(h)}
                        title={h.text}
                        style={{ fontSize: `${clampedFontSize}px` }}
                        className={`flex min-w-0 flex-1 items-start gap-1.5 py-1.5 pr-2 text-left leading-snug ${indentCls}`}
                      >
                        <span
                          style={{ fontSize: `${headingTagSize}px` }}
                          className={`shrink-0 font-mono-tabular mt-0.5 ${
                            whiteboardMode ? 'text-[#94A3B8]' : 'text-[var(--text-muted)]'
                          }`}
                        >
                          H{h.level}
                        </span>
                        <span className="min-w-0 flex-1 break-words line-clamp-2">
                          {h.text}
                        </span>
                      </button>
                      {showReadButtons && onPlayFromHeading && (() => {
                        const isPlayingThis =
                          speechTocId === h.id && speechState === 'playing';
                        const isPausedThis =
                          speechTocId === h.id && speechState === 'paused';
                        const btnTitle = isPlayingThis
                          ? dict.speechPauseTitle
                          : isPausedThis
                          ? dict.speechResumeTitle
                          : dict.tocPlayFromHereTitle;
                        return (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onPlayFromHeading(h);
                            }}
                            title={btnTitle}
                            aria-label={btnTitle}
                            className={`flex w-7 shrink-0 items-center justify-center border-l transition-colors ${
                              whiteboardMode
                                ? 'border-[#E2E8F0]'
                                : 'border-[var(--border-subtle)]'
                            } ${
                              isPlayingThis
                                ? 'bg-[var(--btn-primary-bg)] text-[var(--btn-primary-text)]'
                                : isPausedThis
                                ? whiteboardMode
                                  ? 'bg-[#F1F5F9] text-[var(--accent)] hover:bg-[#E2E8F0]'
                                  : 'bg-[var(--bg-surface)] text-[var(--accent)] hover:bg-[var(--bg-hover)]'
                                : whiteboardMode
                                ? 'text-[#64748B] hover:bg-[#F1F5F9] hover:text-[var(--accent)]'
                                : 'text-[var(--text-muted)] hover:bg-[var(--bg-surface)] hover:text-[var(--accent)]'
                            }`}
                          >
                            {isPlayingThis ? (
                              <Pause className="h-3.5 w-3.5 shrink-0" />
                            ) : isPausedThis ? (
                              <Play className="h-3.5 w-3.5 shrink-0" />
                            ) : (
                              <Volume2 className="h-3.5 w-3.5 shrink-0" />
                            )}
                          </button>
                        );
                      })()}
                    </div>
                  </li>
                );
              })}
            </ul>
          )
        ) : (
          <p
            style={{ fontSize: `${clampedFontSize}px` }}
            className={`px-2 py-4 leading-relaxed ${
              whiteboardMode ? 'text-[#64748B]' : 'text-[var(--text-muted)]'
            }`}
          >
            {dict.tocEmptyGeneric}
          </p>
        )}
      </div>
    </aside>
  );
};
