import React from 'react';
import { ListTree, Minus, Pause, Play, Plus, Volume2, X } from 'lucide-react';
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
  onClose,
}) => {
  const count =
    mode === 'archive' ? turns.length : mode === 'markdown' ? headings.length : 0;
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
                ? 'border-[var(--btn-primary-bg)] bg-[var(--btn-primary-bg)] text-[var(--btn-primary-text)]'
                : whiteboardMode
                ? 'border-[#CBD5E1] bg-[#F8FAFC] text-[#64748B] hover:bg-[#E2E8F0] hover:text-[#0F172A]'
                : 'border-[var(--border-main)] bg-[var(--bg-input)] text-[var(--text-muted)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]'
            }`}
          >
            <Volume2 className="h-3 w-3 shrink-0" />
          </button>
        </div>
      </div>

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
              {turns.map((turn) => {
                const isActive = activeId === turn.id;
                const snippet = (turn.userText || turn.aiText || '')
                  .replace(/\s+/g, ' ')
                  .trim();
                const displayText = snippet
                  ? snippet.length > 56
                    ? `${snippet.slice(0, 56)}...`
                    : snippet
                  : `${dict.archiveTurnPrefix} ${turn.turnNumber}`;

                return (
                  <li key={turn.id}>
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
                      {showReadButtons && onPlayFromTurn && (() => {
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
                      })()}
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
