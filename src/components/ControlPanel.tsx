import React, { useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Download,
  GripVertical,
  MessageSquare,
  RotateCcw,
  RotateCw,
  SlidersHorizontal,
  Upload,
} from 'lucide-react';
import { EditorSettings, MarkId } from '../types/workspace';
import { TEXT_DIVIDERS } from '../lib/textTools';
import { UiDictionary } from '../lib/i18n';
import { kvGet, kvSet, STORAGE_KEYS } from '../lib/kvStore';
import {
  getMarkLabel,
  MARK_DEFINITIONS,
  MarkIcon,
  resolveMarkStyle,
} from '../lib/marks';

type PanelSectionId =
  | 'status'
  | 'transform'
  | 'cleaner'
  | 'history'
  | 'find'
  | 'typography'
  | 'settings';

type SettingsSubTab = 'marks' | 'backup';

const DEFAULT_SECTION_ORDER: PanelSectionId[] = [
  'status',
  'transform',
  'cleaner',
  'history',
  'find',
  'typography',
  'settings',
];

const DEFAULT_COLLAPSED: Record<PanelSectionId, boolean> = {
  status: false,
  transform: false,
  cleaner: false,
  history: false,
  find: false,
  typography: false,
  settings: true,
};

const PANEL_ORDER_STORAGE_KEY = STORAGE_KEYS.PANEL_ORDER;
const PANEL_COLLAPSED_STORAGE_KEY = STORAGE_KEYS.PANEL_COLLAPSED;

function loadSectionOrder(): PanelSectionId[] {
  try {
    const raw = kvGet(PANEL_ORDER_STORAGE_KEY);
    if (!raw) return DEFAULT_SECTION_ORDER;
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      const filtered = parsed.filter((id): id is PanelSectionId =>
        DEFAULT_SECTION_ORDER.includes(id as PanelSectionId)
      );
      const unique = Array.from(new Set(filtered));
      const missing = DEFAULT_SECTION_ORDER.filter(
        (id) => !unique.includes(id)
      );
      if (unique.length > 0) {
        return [...unique, ...missing];
      }
    }
  } catch {
    // Fallback
  }
  return DEFAULT_SECTION_ORDER;
}

function loadCollapsedSections(): Record<PanelSectionId, boolean> {
  try {
    const raw = kvGet(PANEL_COLLAPSED_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_COLLAPSED };
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return {
        ...DEFAULT_COLLAPSED,
        ...(parsed as Partial<Record<PanelSectionId, boolean>>),
      };
    }
  } catch {
    // Fallback
  }
  return { ...DEFAULT_COLLAPSED };
}

interface ControlPanelProps {
  width: number;
  dict: UiDictionary;
  settings: EditorSettings;
  onUpdateSettings: (patch: Partial<EditorSettings>) => void;
  charCount: number;
  lineCount: number;
  statusMessage: string;
  hasActiveItem: boolean;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onTransformText: (mode: 'case' | 'width' | 'kana') => void;
  onCleanText: (mode: 'html' | 'md' | 'whitespace' | 'all' | 'chat') => void;
  onInsertDivider: (divider: string) => void;
  onFindNext: (query: string) => boolean;
  onReplaceOne: (findQuery: string, replaceWith: string) => boolean;
  onReplaceAll: (findQuery: string, replaceWith: string) => number;
  backupBusy: 'idle' | 'exporting' | 'comparing';
  onExportBackup: () => void;
  onImportBackup: () => void;
}

export const ControlPanel: React.FC<ControlPanelProps> = ({
  width,
  dict,
  settings,
  onUpdateSettings,
  charCount,
  lineCount,
  statusMessage,
  hasActiveItem,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  onTransformText,
  onCleanText,
  onInsertDivider,
  onFindNext,
  onReplaceOne,
  onReplaceAll,
  backupBusy,
  onExportBackup,
  onImportBackup,
}) => {
  const [findQuery, setFindQuery] = useState('');
  const [replaceQuery, setReplaceQuery] = useState('');
  const [findNotice, setFindNotice] = useState<string | null>(null);
  const [settingsTab, setSettingsTab] = useState<SettingsSubTab>('marks');

  const [sectionOrder, setSectionOrder] =
    useState<PanelSectionId[]>(loadSectionOrder);
  const [collapsedMap, setCollapsedMap] = useState<
    Record<PanelSectionId, boolean>
  >(loadCollapsedSections);
  const [dragReadyId, setDragReadyId] = useState<PanelSectionId | null>(null);
  const [draggingId, setDraggingId] = useState<PanelSectionId | null>(null);
  const [dragOverId, setDragOverId] = useState<PanelSectionId | null>(null);

  if (!settings.showControlPanel) {
    return (
      <div className="flex h-full w-10 shrink-0 flex-col items-center border-l border-[var(--border-strong)] bg-[var(--bg-panel)] py-3">
        <button
          type="button"
          onClick={() => onUpdateSettings({ showControlPanel: true })}
          title={dict.openControlPanel}
          className="flex flex-col items-center gap-2 px-1.5 py-2 text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors"
        >
          <SlidersHorizontal className="h-4 w-4" />
          <span className="text-[10px] font-semibold tracking-widest [writing-mode:vertical-rl]">
            PANEL
          </span>
        </button>
      </div>
    );
  }

  const toggleSectionCollapse = (id: PanelSectionId) => {
    setCollapsedMap((prev) => {
      const next = { ...prev, [id]: !prev[id] };
      kvSet(PANEL_COLLAPSED_STORAGE_KEY, JSON.stringify(next));
      return next;
    });
  };

  const handleDropSection = (targetId: PanelSectionId) => {
    if (!draggingId || draggingId === targetId) {
      setDraggingId(null);
      setDragOverId(null);
      setDragReadyId(null);
      return;
    }

    setSectionOrder((prev) => {
      const next = [...prev];
      const fromIdx = next.indexOf(draggingId);
      const toIdx = next.indexOf(targetId);
      if (fromIdx === -1 || toIdx === -1) return prev;
      next.splice(fromIdx, 1);
      next.splice(toIdx, 0, draggingId);
      kvSet(PANEL_ORDER_STORAGE_KEY, JSON.stringify(next));
      return next;
    });

    setDraggingId(null);
    setDragOverId(null);
    setDragReadyId(null);
  };

  const renderSectionHeader = (
    id: PanelSectionId,
    title: string,
    isCollapsed: boolean,
    rightSlot?: React.ReactNode
  ) => (
    <div
      className={`flex h-6 items-center justify-between gap-2 ${
        isCollapsed ? 'mb-0' : 'mb-2'
      }`}
    >
      <div className="flex min-w-0 flex-1 items-center gap-1">
        <button
          type="button"
          onMouseDown={() => setDragReadyId(id)}
          onMouseUp={() => setDragReadyId(null)}
          title={dict.dragGripTitle}
          className="-ml-1 shrink-0 cursor-grab p-0.5 text-[var(--text-muted)] hover:text-[var(--text-primary)] active:cursor-grabbing"
        >
          <GripVertical className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={() => toggleSectionCollapse(id)}
          aria-expanded={!isCollapsed}
          title={dict.toggleSectionTitle}
          className="flex min-w-0 flex-1 items-center gap-1 py-0.5 text-left text-[var(--text-muted)] hover:text-[var(--text-primary)] transition-colors"
        >
          {isCollapsed ? (
            <ChevronRight className="h-3 w-3 shrink-0" />
          ) : (
            <ChevronDown className="h-3 w-3 shrink-0" />
          )}
          <span className="truncate text-[10px] font-semibold tracking-wider">
            {title}
          </span>
        </button>
      </div>
      {rightSlot && <div className="shrink-0">{rightSlot}</div>}
    </div>
  );

  const renderSettingsMarksTab = () => {
    const allMono = MARK_DEFINITIONS.every((m) =>
      Boolean(settings.markMono?.[m.id])
    );
    const anyCustomized = MARK_DEFINITIONS.some(
      (m) => resolveMarkStyle(m.id, settings).isCustomized
    );

    const toggleAllMono = () => {
      const nextMono: Partial<Record<MarkId, boolean>> = {};
      const target = !allMono;
      for (const m of MARK_DEFINITIONS) {
        nextMono[m.id] = target;
      }
      onUpdateSettings({ markMono: nextMono });
    };

    const resetAllMarks = () => {
      onUpdateSettings({ markColors: {}, markMono: {} });
    };

    return (
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-medium text-[var(--text-secondary)]">
            {dict.markColorSubheading}
          </span>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={toggleAllMono}
              className={`border px-1.5 py-0.5 text-[10px] font-semibold transition-colors whitespace-nowrap ${
                allMono
                  ? 'border-[var(--btn-primary-bg)] bg-[var(--btn-primary-bg)] text-[var(--btn-primary-text)]'
                  : 'border-[var(--border-main)] bg-[var(--bg-input)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              {dict.markAllMono}
            </button>
            <button
              type="button"
              disabled={!anyCustomized}
              onClick={resetAllMarks}
              className="flex items-center gap-0.5 border border-[var(--border-main)] bg-[var(--bg-input)] px-1.5 py-0.5 text-[10px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] disabled:opacity-40 whitespace-nowrap"
            >
              <RotateCcw className="h-2.5 w-2.5" />
              <span>{dict.markResetColors}</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-1.5">
          {MARK_DEFINITIONS.map((def) => {
            const { color, isMono, isCustomized } = resolveMarkStyle(
              def.id,
              settings
            );
            const pickerColor =
              settings.markColors?.[def.id] || def.defaultColor;
            const label = getMarkLabel(def.id, settings.lang);

            return (
              <div
                key={def.id}
                className="flex items-center justify-between gap-1 border border-[var(--border-main)] bg-[var(--bg-input)] px-1.5 py-1"
              >
                <div className="flex min-w-0 flex-1 items-center gap-1">
                  <MarkIcon
                    id={def.id}
                    className="h-3.5 w-3.5 shrink-0"
                    color={color}
                  />
                  <span
                    title={label}
                    className="truncate text-[10px] font-medium text-[var(--text-primary)]"
                  >
                    {label}
                  </span>
                </div>

                <div className="flex shrink-0 items-center gap-0.5">
                  <label
                    title={dict.markColorTitle}
                    className="relative h-4 w-4 cursor-pointer border border-[var(--border-strong)] p-0.5"
                  >
                    <span
                      className="block h-full w-full"
                      style={{ backgroundColor: pickerColor }}
                    />
                    <input
                      type="color"
                      aria-label={`${label} ${dict.markColorTitle}`}
                      value={pickerColor}
                      onChange={(e) =>
                        onUpdateSettings({
                          markColors: {
                            ...(settings.markColors ?? {}),
                            [def.id]: e.target.value,
                          },
                          markMono: {
                            ...(settings.markMono ?? {}),
                            [def.id]: false,
                          },
                        })
                      }
                      className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                    />
                  </label>

                  <button
                    type="button"
                    title={dict.markMonoTitle}
                    onClick={() =>
                      onUpdateSettings({
                        markMono: {
                          ...(settings.markMono ?? {}),
                          [def.id]: !isMono,
                        },
                      })
                    }
                    className={`flex h-4 w-4 items-center justify-center border font-mono-tabular text-[9px] font-bold transition-colors ${
                      isMono
                        ? 'border-[var(--btn-primary-bg)] bg-[var(--btn-primary-bg)] text-[var(--btn-primary-text)]'
                        : 'border-[var(--border-main)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    M
                  </button>

                  {isCustomized && (
                    <button
                      type="button"
                      title={dict.markResetOneTitle}
                      onClick={() => {
                        const nextColors = { ...(settings.markColors ?? {}) };
                        delete nextColors[def.id];
                        const nextMono = { ...(settings.markMono ?? {}) };
                        delete nextMono[def.id];
                        onUpdateSettings({
                          markColors: nextColors,
                          markMono: nextMono,
                        });
                      }}
                      className="flex h-4 w-4 items-center justify-center border border-[var(--border-main)] bg-[var(--bg-surface)] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                    >
                      <RotateCcw className="h-2.5 w-2.5" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    );
  };

  const renderSettingsBackupTab = () => (
    <div className="space-y-2">
      <div className="grid grid-cols-2 gap-1.5">
        <button
          type="button"
          disabled={backupBusy !== 'idle'}
          onClick={onExportBackup}
          className="flex items-center justify-center gap-1 border border-[var(--border-main)] bg-[var(--bg-input)] px-1.5 py-1.5 text-[11px] font-medium text-[var(--text-primary)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-elevated)] disabled:opacity-40 whitespace-nowrap"
        >
          <Download className="h-3 w-3 shrink-0 text-[var(--accent)]" />
          <span className="truncate">
            {backupBusy === 'exporting'
              ? dict.backupExporting
              : dict.backupExportAll}
          </span>
        </button>
        <button
          type="button"
          disabled={backupBusy !== 'idle'}
          onClick={onImportBackup}
          className="flex items-center justify-center gap-1 border border-[var(--border-main)] bg-[var(--bg-input)] px-1.5 py-1.5 text-[11px] font-medium text-[var(--text-primary)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-elevated)] disabled:opacity-40 whitespace-nowrap"
        >
          <Upload className="h-3 w-3 shrink-0 text-[var(--accent)]" />
          <span className="truncate">
            {backupBusy === 'comparing'
              ? dict.backupComparing
              : dict.backupCompareImport}
          </span>
        </button>
      </div>
      <p className="text-[10px] leading-relaxed text-[var(--text-muted)]">
        {dict.backupHint}
      </p>
    </div>
  );

  const renderSectionContent = (id: PanelSectionId) => {
    const isCollapsed = Boolean(collapsedMap[id]);

    switch (id) {
      case 'status':
        return (
          <>
            {renderSectionHeader(
              'status',
              dict.secStatus,
              isCollapsed,
              <span className="font-mono-tabular text-[10px] text-[var(--text-muted)]">
                {charCount} {dict.charsUnit} · {lineCount} {dict.linesUnit}
              </span>
            )}
            {!isCollapsed && (
              <div className="border border-[var(--border-main)] bg-[var(--bg-status)] px-2.5 py-2 font-mono-tabular text-[11px] text-[var(--text-primary)]">
                {statusMessage}
              </div>
            )}
          </>
        );

      case 'transform':
        return (
          <>
            {renderSectionHeader('transform', dict.secTransform, isCollapsed)}
            {!isCollapsed && (
              <div className="grid grid-cols-3 gap-1.5">
                <button
                  type="button"
                  disabled={!hasActiveItem}
                  onClick={() => onTransformText('case')}
                  className="border border-[var(--border-main)] bg-[var(--bg-input)] py-1.5 font-mono-tabular text-[11px] font-medium text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] disabled:opacity-40"
                >
                  A / a
                </button>
                <button
                  type="button"
                  disabled={!hasActiveItem}
                  onClick={() => onTransformText('width')}
                  className="border border-[var(--border-main)] bg-[var(--bg-input)] py-1.5 text-[11px] font-medium text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] disabled:opacity-40"
                >
                  {settings.lang === 'en' ? '1/2 W' : '半 / 全'}
                </button>
                <button
                  type="button"
                  disabled={!hasActiveItem}
                  onClick={() => onTransformText('kana')}
                  className="border border-[var(--border-main)] bg-[var(--bg-input)] py-1.5 text-[11px] font-medium text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] disabled:opacity-40"
                >
                  あ / ア
                </button>
              </div>
            )}
          </>
        );

      case 'cleaner':
        return (
          <>
            {renderSectionHeader('cleaner', dict.secCleaner, isCollapsed)}
            {!isCollapsed && (
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  disabled={!hasActiveItem}
                  onClick={() => onCleanText('html')}
                  className="border border-[var(--border-main)] bg-[var(--bg-input)] py-1.5 text-[11px] font-medium text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] disabled:opacity-40"
                >
                  {dict.cleanHtml}
                </button>
                <button
                  type="button"
                  disabled={!hasActiveItem}
                  onClick={() => onCleanText('md')}
                  className="border border-[var(--border-main)] bg-[var(--bg-input)] py-1.5 text-[11px] font-medium text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] disabled:opacity-40"
                >
                  {dict.cleanMd}
                </button>
                <button
                  type="button"
                  disabled={!hasActiveItem}
                  onClick={() => onCleanText('whitespace')}
                  className="border border-[var(--border-main)] bg-[var(--bg-input)] py-1.5 text-[11px] font-medium text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] disabled:opacity-40"
                >
                  {dict.cleanWhitespace}
                </button>
                <button
                  type="button"
                  disabled={!hasActiveItem}
                  onClick={() => onCleanText('all')}
                  className="border border-[var(--border-main)] bg-[var(--bg-input)] py-1.5 text-[11px] font-medium text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] disabled:opacity-40"
                >
                  {dict.cleanAll}
                </button>
                <button
                  type="button"
                  disabled={!hasActiveItem}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => onCleanText('chat')}
                  title={dict.cleanChatTitle}
                  className="col-span-2 flex items-center justify-center gap-1.5 border border-[var(--border-main)] bg-[var(--bg-input)] py-1.5 text-[11px] font-medium text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] disabled:opacity-40"
                >
                  <MessageSquare className="h-3 w-3 shrink-0 text-[var(--accent)]" />
                  <span>{dict.cleanChat}</span>
                </button>
              </div>
            )}
          </>
        );

      case 'history':
        return (
          <>
            {renderSectionHeader('history', dict.secHistory, isCollapsed)}
            {!isCollapsed && (
              <>
                <div className="mb-1.5 grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    disabled={!hasActiveItem || !canUndo}
                    onClick={onUndo}
                    className="flex items-center justify-center gap-1 border border-[var(--border-main)] bg-[var(--bg-input)] py-1.5 font-mono-tabular text-[11px] font-medium text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] disabled:opacity-40"
                  >
                    <RotateCcw className="h-3 w-3" />
                    <span>UNDO</span>
                  </button>
                  <button
                    type="button"
                    disabled={!hasActiveItem || !canRedo}
                    onClick={onRedo}
                    className="flex items-center justify-center gap-1 border border-[var(--border-main)] bg-[var(--bg-input)] py-1.5 font-mono-tabular text-[11px] font-medium text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] disabled:opacity-40"
                  >
                    <RotateCw className="h-3 w-3" />
                    <span>REDO</span>
                  </button>
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  {TEXT_DIVIDERS.map((div) => (
                    <button
                      key={div.id}
                      type="button"
                      disabled={!hasActiveItem}
                      onClick={() => onInsertDivider(div.value)}
                      className="border border-[var(--border-main)] bg-[var(--bg-input)] py-1 text-[10px] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] disabled:opacity-40"
                    >
                      {settings.lang === 'en' ? div.labelEn : div.labelJa}
                    </button>
                  ))}
                </div>
              </>
            )}
          </>
        );

      case 'find':
        return (
          <>
            {renderSectionHeader(
              'find',
              dict.secFindReplace,
              isCollapsed,
              !isCollapsed && findNotice ? (
                <span className="font-mono-tabular text-[10px] text-[var(--accent)]">
                  {findNotice}
                </span>
              ) : undefined
            )}
            {!isCollapsed && (
              <div className="space-y-1.5">
                <div className="flex items-center gap-1.5">
                  <span className="w-8 shrink-0 font-mono-tabular text-[10px] text-[var(--text-muted)]">
                    FIND
                  </span>
                  <input
                    type="text"
                    value={findQuery}
                    onChange={(e) => {
                      setFindQuery(e.target.value);
                      setFindNotice(null);
                    }}
                    placeholder={dict.findPlaceholder}
                    className="min-w-0 flex-1 border border-[var(--border-main)] bg-[var(--bg-input)] px-2 py-1 text-[11px] text-[var(--text-primary)] placeholder-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none"
                  />
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="w-8 shrink-0 font-mono-tabular text-[10px] text-[var(--text-muted)]">
                    REP
                  </span>
                  <input
                    type="text"
                    value={replaceQuery}
                    onChange={(e) => setReplaceQuery(e.target.value)}
                    placeholder={dict.replacePlaceholder}
                    className="min-w-0 flex-1 border border-[var(--border-main)] bg-[var(--bg-input)] px-2 py-1 text-[11px] text-[var(--text-primary)] placeholder-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none"
                  />
                </div>
                <div className="grid grid-cols-4 gap-1 pt-0.5">
                  <button
                    type="button"
                    disabled={!hasActiveItem || !findQuery}
                    onClick={() => {
                      const ok = onFindNext(findQuery);
                      setFindNotice(ok ? dict.foundNotice : dict.notFoundNotice);
                    }}
                    className="border border-[var(--border-main)] bg-[var(--bg-input)] py-1 font-mono-tabular text-[10px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] disabled:opacity-40"
                  >
                    {dict.findNextBtn}
                  </button>
                  <button
                    type="button"
                    disabled={!hasActiveItem || !findQuery}
                    onClick={() => {
                      const ok = onReplaceOne(findQuery, replaceQuery);
                      setFindNotice(
                        ok ? dict.replacedOneNotice : dict.notFoundNotice
                      );
                    }}
                    className="border border-[var(--border-main)] bg-[var(--bg-input)] py-1 font-mono-tabular text-[10px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] disabled:opacity-40"
                  >
                    {dict.replaceBtn}
                  </button>
                  <button
                    type="button"
                    disabled={!hasActiveItem || !findQuery}
                    onClick={() => {
                      const count = onReplaceAll(findQuery, replaceQuery);
                      setFindNotice(`${count}${dict.replacedCountSuffix}`);
                    }}
                    className="border border-[var(--border-main)] bg-[var(--bg-input)] py-1 font-mono-tabular text-[10px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] disabled:opacity-40"
                  >
                    {dict.replaceAllBtn}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setFindQuery('');
                      setReplaceQuery('');
                      setFindNotice(null);
                    }}
                    className="border border-[var(--border-main)] bg-[var(--bg-input)] py-1 font-mono-tabular text-[10px] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  >
                    {dict.clearFindBtn}
                  </button>
                </div>
              </div>
            )}
          </>
        );

      case 'typography':
        return (
          <>
            {renderSectionHeader('typography', dict.secTypography, isCollapsed)}
            {!isCollapsed && (
              <div className="space-y-3">
                <div>
                  <div className="mb-1.5 flex items-center justify-between text-[11px]">
                    <span className="text-[var(--text-secondary)]">
                      {dict.fontSizeLabel}
                    </span>
                    <span className="font-mono-tabular text-[var(--text-primary)]">
                      {settings.fontSize}PX
                    </span>
                  </div>
                  <input
                    type="range"
                    min={11}
                    max={28}
                    step={1}
                    value={settings.fontSize}
                    onChange={(e) =>
                      onUpdateSettings({ fontSize: Number(e.target.value) })
                    }
                    className="square-slider w-full"
                  />
                </div>

                <div>
                  <div className="mb-1.5 flex items-center justify-between text-[11px]">
                    <span className="text-[var(--text-secondary)]">
                      {dict.fontWeightLabel}
                    </span>
                    <span className="font-mono-tabular text-[var(--text-primary)]">
                      {settings.fontWeight ?? 400}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={400}
                    max={700}
                    step={100}
                    value={settings.fontWeight ?? 400}
                    onChange={(e) =>
                      onUpdateSettings({ fontWeight: Number(e.target.value) })
                    }
                    className="square-slider w-full"
                  />
                </div>

                <div>
                  <div className="mb-1.5 flex items-center justify-between text-[11px]">
                    <span className="text-[var(--text-secondary)]">
                      {dict.lineHeightLabel}
                    </span>
                    <span className="font-mono-tabular text-[var(--text-primary)]">
                      {settings.lineHeight.toFixed(1)}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={1.2}
                    max={2.4}
                    step={0.1}
                    value={settings.lineHeight}
                    onChange={(e) =>
                      onUpdateSettings({ lineHeight: Number(e.target.value) })
                    }
                    className="square-slider w-full"
                  />
                </div>
              </div>
            )}
          </>
        );

      case 'settings':
        return (
          <>
            {renderSectionHeader('settings', dict.secSettings, isCollapsed)}
            {!isCollapsed && (
              <div className="space-y-2.5">
                <div className="grid grid-cols-2 border border-[var(--border-main)] bg-[var(--bg-input)]">
                  <button
                    type="button"
                    onClick={() => setSettingsTab('marks')}
                    className={`truncate px-1 py-1.5 text-[10px] font-semibold tracking-wider transition-colors whitespace-nowrap ${
                      settingsTab === 'marks'
                        ? 'bg-[var(--btn-primary-bg)] text-[var(--btn-primary-text)]'
                        : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {dict.settingsTabMarks}
                  </button>
                  <button
                    type="button"
                    onClick={() => setSettingsTab('backup')}
                    className={`truncate border-l border-[var(--border-main)] px-1 py-1.5 text-[10px] font-semibold tracking-wider transition-colors whitespace-nowrap ${
                      settingsTab === 'backup'
                        ? 'bg-[var(--btn-primary-bg)] text-[var(--btn-primary-text)]'
                        : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {dict.settingsTabBackup}
                  </button>
                </div>

                <div className="grid items-start">
                  <div
                    aria-hidden={settingsTab !== 'marks'}
                    className={
                      settingsTab === 'marks'
                        ? 'col-start-1 row-start-1'
                        : 'col-start-1 row-start-1 invisible pointer-events-none select-none'
                    }
                  >
                    {renderSettingsMarksTab()}
                  </div>
                  <div
                    aria-hidden={settingsTab !== 'backup'}
                    className={
                      settingsTab === 'backup'
                        ? 'col-start-1 row-start-1'
                        : 'col-start-1 row-start-1 invisible pointer-events-none select-none'
                    }
                  >
                    {renderSettingsBackupTab()}
                  </div>
                </div>
              </div>
            )}
          </>
        );
    }
  };

  return (
    <aside
      style={{ width: `${width}px` }}
      className="flex h-full shrink-0 flex-col bg-[var(--bg-panel)]"
    >
      <div className="flex h-11 shrink-0 items-center justify-between gap-2 border-b border-[var(--border-strong)] px-3.5">
        <span className="truncate text-xs font-semibold tracking-wider text-[var(--text-secondary)]">
          {dict.controlPanelTitle}
        </span>

        <div className="flex shrink-0 items-center gap-1.5">
          {/* EN / JP Segmented Language Toggle */}
          <div className="flex h-7 items-center border border-[var(--border-main)] bg-[var(--bg-surface)]">
            <button
              type="button"
              onClick={() => onUpdateSettings({ lang: 'en' })}
              className={`flex h-full items-center px-2 font-mono-tabular text-[10px] font-semibold transition-colors ${
                settings.lang === 'en'
                  ? 'bg-[var(--btn-primary-bg)] text-[var(--btn-primary-text)]'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              EN
            </button>
            <button
              type="button"
              onClick={() => onUpdateSettings({ lang: 'ja' })}
              className={`flex h-full items-center border-l border-[var(--border-main)] px-2 font-mono-tabular text-[10px] font-semibold transition-colors ${
                settings.lang === 'ja'
                  ? 'bg-[var(--btn-primary-bg)] text-[var(--btn-primary-text)]'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              JP
            </button>
          </div>

          <button
            type="button"
            onClick={() => onUpdateSettings({ showControlPanel: false })}
            title={dict.closeControlPanel}
            className="flex h-7 w-7 items-center justify-center border border-[var(--border-main)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
          >
            <ChevronRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      <div className="flex-1 space-y-2.5 overflow-y-scroll p-2.5 [scrollbar-gutter:stable]">
        {sectionOrder.map((id) => {
          const isBeingDragged = draggingId === id;
          const isDropTarget = dragOverId === id && draggingId !== id;

          return (
            <section
              key={id}
              draggable={dragReadyId === id}
              onDragStart={(e) => {
                setDraggingId(id);
                e.dataTransfer.effectAllowed = 'move';
                e.dataTransfer.setData('text/plain', id);
              }}
              onDragOver={(e) => {
                e.preventDefault();
                if (draggingId && draggingId !== id) {
                  setDragOverId(id);
                }
              }}
              onDragLeave={() => {
                if (dragOverId === id) {
                  setDragOverId(null);
                }
              }}
              onDrop={(e) => {
                e.preventDefault();
                handleDropSection(id);
              }}
              onDragEnd={() => {
                setDraggingId(null);
                setDragOverId(null);
                setDragReadyId(null);
              }}
              className={`border p-2.5 transition-colors ${
                isDropTarget
                  ? 'border-[var(--accent)] bg-[var(--bg-elevated)]'
                  : 'border-[var(--border-main)] bg-[var(--bg-section)]'
              } ${isBeingDragged ? 'opacity-50' : ''}`}
            >
              {renderSectionContent(id)}
            </section>
          );
        })}
      </div>
    </aside>
  );
};
