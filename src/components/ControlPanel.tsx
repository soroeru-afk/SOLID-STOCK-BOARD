import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeftRight,
  ChevronDown,
  ChevronRight,
  Download,
  FolderOpen,
  GripVertical,
  ListTree,
  MessageSquare,
  Play,
  RefreshCw,
  RotateCcw,
  RotateCw,
  SlidersHorizontal,
  Square,
  Trash2,
  Unplug,
  Upload,
  Volume2,
} from 'lucide-react';
import {
  AppTheme,
  EditorFontFamily,
  EditorSettings,
  MarkId,
} from '../types/workspace';
import { TEXT_DIVIDERS } from '../lib/textTools';
import { UiDictionary } from '../lib/i18n';
import { kvGet, kvSet, STORAGE_KEYS } from '../lib/kvStore';
import { ConnectedPlugIcon } from './ConnectedPlugIcon';
import {
  DEFAULT_MONO_COLOR_BY_THEME,
  getMarkLabel,
  getThemeMonoMarkColor,
  MARK_DEFINITIONS,
  MarkIcon,
  resolveMarkStyle,
} from '../lib/marks';
import {
  isLocalEdgeVoiceId,
  LOCAL_EDGE_VOICE_OPTIONS,
  playLocalEdgeTtsQueue,
  playLocalEdgeTtsSegments,
  resolveVoiceParams,
  stopLocalEdgeTts,
  subscribeLocalEdgeTtsState,
  TtsVoiceOption,
  updateLocalEdgeTtsVolume,
} from '../lib/localEdgeTts';
import { FindNextResult, FindReplaceScope } from './EditorPane';

type PanelSectionId =
  | 'status'
  | 'transform'
  | 'cleaner'
  | 'history'
  | 'find'
  | 'typography'
  | 'settings';

type SettingsSubTab = 'marks' | 'audio' | 'backup';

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
  chatDisabledByMarkdown?: boolean;
  htmlProtected?: boolean;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onTransformText: (mode: 'case' | 'width' | 'kana') => void;
  onCleanText: (
    mode: 'html' | 'md' | 'whitespace' | 'all' | 'chat' | 'to_md'
  ) => void;
  onInsertDivider: (divider: string) => void;
  findQuery: string;
  onFindQueryChange: (query: string) => void;
  findScope: FindReplaceScope;
  onFindScopeChange: (scope: FindReplaceScope) => void;
  hasEditorSelection: boolean;
  onClearFind: () => void;
  onFindNext: (query: string) => FindNextResult;
  onReplaceOne: (findQuery: string, replaceWith: string) => boolean;
  onReplaceAll: (findQuery: string, replaceWith: string) => number;
  backupBusy: 'idle' | 'exporting' | 'comparing';
  onExportBackup: () => void;
  onImportBackup: () => void;
  onClearWorkspace: () => Promise<void> | void;
  workspaceMode: 'fsa' | 'virtual' | null;
  workspaceRootName: string;
  onOpenFolder: () => void;
  onDisconnectFolder: () => Promise<void> | void;
  ttsVoices: TtsVoiceOption[];
  localEdgeStatus: 'unknown' | 'checking' | 'connected' | 'disconnected';
  onCheckLocalEdge: () => Promise<boolean>;
  onStopNoteSpeech: () => void;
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
  chatDisabledByMarkdown = false,
  htmlProtected = false,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  onTransformText,
  onCleanText,
  onInsertDivider,
  findQuery,
  onFindQueryChange,
  findScope,
  onFindScopeChange,
  hasEditorSelection,
  onClearFind,
  onFindNext,
  onReplaceOne,
  onReplaceAll,
  backupBusy,
  onExportBackup,
  onImportBackup,
  onClearWorkspace,
  workspaceMode,
  workspaceRootName,
  onOpenFolder,
  onDisconnectFolder,
  ttsVoices,
  localEdgeStatus,
  onCheckLocalEdge,
  onStopNoteSpeech,
}) => {
  const [replaceQuery, setReplaceQuery] = useState('');
  const [findNotice, setFindNotice] = useState<string | null>(null);
  const [findDragOver, setFindDragOver] = useState(false);
  const [repDragOver, setRepDragOver] = useState(false);
  const findInputRef = useRef<HTMLInputElement | null>(null);
  const repInputRef = useRef<HTMLInputElement | null>(null);
  const [settingsTab, setSettingsTab] = useState<SettingsSubTab>('marks');
  const [confirmClearWorkspace, setConfirmClearWorkspace] = useState(false);
  const [clearingWorkspace, setClearingWorkspace] = useState(false);
  const [isTestPlaying, setIsTestPlaying] = useState(false);
  const testSessionRef = useRef(0);
  const isLocalTestRef = useRef(false);

  const [sectionOrder, setSectionOrder] =
    useState<PanelSectionId[]>(loadSectionOrder);
  const [collapsedMap, setCollapsedMap] = useState<
    Record<PanelSectionId, boolean>
  >(loadCollapsedSections);
  const [dragReadyId, setDragReadyId] = useState<PanelSectionId | null>(null);
  const [draggingId, setDraggingId] = useState<PanelSectionId | null>(null);
  const [dragOverId, setDragOverId] = useState<PanelSectionId | null>(null);

  useEffect(() => {
    if (!collapsedMap.settings && settingsTab === 'audio') {
      void onCheckLocalEdge();
    }
  }, [collapsedMap.settings, settingsTab, onCheckLocalEdge]);

  useEffect(() => {
    const unsub = subscribeLocalEdgeTtsState((playing) => {
      if (!playing && isLocalTestRef.current) {
        isLocalTestRef.current = false;
        setIsTestPlaying(false);
      }
    });
    return () => {
      unsub();
    };
  }, []);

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
    const themeOrder: AppTheme[] = ['black', 'gray', 'mono', 'paper'];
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
      onUpdateSettings({
        markColors: {},
        markMono: {},
      });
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

        {/* Per-theme monochrome mark colors (BLACK / GRAY / MONO / PAPER) */}
        <div className="space-y-1 border border-[var(--border-main)] bg-[var(--bg-input)] p-1.5">
          <div className="text-[10px] font-medium text-[var(--text-muted)]">
            {dict.markMonoByThemeLabel}
          </div>
          <div className="grid grid-cols-2 gap-1">
            {themeOrder.map((themeKey) => {
              const customThemeMono = getThemeMonoMarkColor(settings, themeKey);
              const pickerVal =
                customThemeMono || DEFAULT_MONO_COLOR_BY_THEME[themeKey];
              const isActiveTheme = settings.theme === themeKey;
              const isCustomThemeMono = Boolean(customThemeMono);

              return (
                <div
                  key={themeKey}
                  className={`flex items-center justify-between gap-1 border px-1.5 py-1 ${
                    isActiveTheme
                      ? 'border-[var(--accent)] bg-[var(--bg-elevated)]'
                      : 'border-[var(--border-main)] bg-[var(--bg-surface)]'
                  }`}
                >
                  <span
                    className={`truncate font-mono-tabular text-[9px] font-semibold ${
                      isActiveTheme
                        ? 'text-[var(--text-primary)]'
                        : 'text-[var(--text-secondary)]'
                    }`}
                  >
                    {themeKey.toUpperCase()}
                  </span>
                  <div className="flex shrink-0 items-center gap-0.5">
                    <label
                      title={`${themeKey.toUpperCase()} - ${dict.markMonoThemePickTitle}`}
                      className="relative h-4 w-4 shrink-0 cursor-pointer border border-[var(--border-strong)] p-0.5"
                    >
                      <span
                        className="block h-full w-full"
                        style={{ backgroundColor: pickerVal }}
                      />
                      <input
                        type="color"
                        aria-label={`${themeKey.toUpperCase()} ${dict.markMonoThemePickTitle}`}
                        value={pickerVal}
                        onChange={(e) => {
                          const nextMono: Partial<Record<MarkId, boolean>> = {};
                          for (const m of MARK_DEFINITIONS) {
                            nextMono[m.id] = true;
                          }
                          onUpdateSettings({
                            monoMarkColorsByTheme: {
                              ...(settings.monoMarkColorsByTheme ?? {}),
                              [themeKey]: e.target.value,
                            },
                            monoMarkColor: '',
                            markMono: nextMono,
                          });
                        }}
                        className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                      />
                    </label>
                    {isCustomThemeMono && (
                      <button
                        type="button"
                        title={`${themeKey.toUpperCase()} - ${dict.markMonoThemeResetTitle}`}
                        onClick={() => {
                          const nextByTheme = {
                            ...(settings.monoMarkColorsByTheme ?? {}),
                          };
                          delete nextByTheme[themeKey];
                          onUpdateSettings({
                            monoMarkColorsByTheme: nextByTheme,
                            monoMarkColor: '',
                          });
                        }}
                        className="flex h-4 w-3.5 items-center justify-center border border-[var(--border-main)] bg-[var(--bg-input)] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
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

  const renderSettingsAudioTab = () => {
    const activeVoiceId =
      settings.speechVoice ||
      ttsVoices[0]?.id ||
      LOCAL_EDGE_VOICE_OPTIONS[0].id;
    const activeVoiceOpt = ttsVoices.find((v) => v.id === activeVoiceId);
    const activeParams = resolveVoiceParams(
      activeVoiceId,
      settings.voiceRates,
      settings.voicePitches,
      settings.voiceVolumes,
      activeVoiceOpt?.label
    );

    const stopTestAudio = () => {
      testSessionRef.current += 1;
      isLocalTestRef.current = false;
      stopLocalEdgeTts();
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
      setIsTestPlaying(false);
    };

    const handleToggleTestAudio = () => {
      if (isTestPlaying) {
        stopTestAudio();
        return;
      }
      onStopNoteSpeech();
      stopTestAudio();
      const mySession = testSessionRef.current;
      setIsTestPlaying(true);

      if (isLocalEdgeVoiceId(activeVoiceId)) {
        isLocalTestRef.current = true;
        void playLocalEdgeTtsQueue({
          text: dict.speechSampleText,
          voiceId: activeVoiceId,
          speed: activeParams.rate,
          pitch: activeParams.pitch,
          volume: activeParams.volume,
          onComplete: () => {
            if (testSessionRef.current === mySession) {
              isLocalTestRef.current = false;
              setIsTestPlaying(false);
            }
          },
          onError: () => {
            if (testSessionRef.current === mySession) {
              isLocalTestRef.current = false;
              setIsTestPlaying(false);
              void onCheckLocalEdge();
            }
          },
        });
      } else if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        const utter = new SpeechSynthesisUtterance(dict.speechSampleText);
        const voices = window.speechSynthesis.getVoices();
        const matched = voices.find(
          (v) =>
            `browser:${v.voiceURI || v.name}` === activeVoiceId ||
            v.name === activeVoiceOpt?.voiceName
        );
        if (matched) {
          utter.voice = matched;
        }
        utter.lang = matched?.lang || 'ja-JP';
        utter.rate = activeParams.rate;
        utter.pitch = activeParams.pitch;
        utter.volume = activeParams.volume;
        utter.onend = () => {
          if (testSessionRef.current === mySession) {
            setIsTestPlaying(false);
          }
        };
        utter.onerror = () => {
          if (testSessionRef.current === mySession) {
            setIsTestPlaying(false);
          }
        };
        window.speechSynthesis.speak(utter);
      } else {
        setIsTestPlaying(false);
      }
    };

    const dualVoiceEnabled = settings.archiveDualVoice ?? true;
    const rawUserVoice = settings.archiveUserVoice ?? '';
    const rawAiVoice = settings.archiveAiVoice ?? '';
    const effectiveUserVoiceId =
      rawUserVoice &&
      (isLocalEdgeVoiceId(rawUserVoice) ||
        ttsVoices.some((v) => v.id === rawUserVoice))
        ? rawUserVoice
        : activeVoiceId;
    const effectiveAiVoiceId =
      rawAiVoice &&
      (isLocalEdgeVoiceId(rawAiVoice) ||
        ttsVoices.some((v) => v.id === rawAiVoice))
        ? rawAiVoice
        : activeVoiceId;

    const handleToggleTestDualAudio = async () => {
      if (isTestPlaying) {
        stopTestAudio();
        return;
      }
      onStopNoteSpeech();
      stopTestAudio();
      const mySession = testSessionRef.current;
      setIsTestPlaying(true);

      const userOpt = ttsVoices.find((v) => v.id === effectiveUserVoiceId);
      const aiOpt = ttsVoices.find((v) => v.id === effectiveAiVoiceId);
      const userParams = resolveVoiceParams(
        effectiveUserVoiceId,
        settings.voiceRates,
        settings.voicePitches,
        settings.voiceVolumes,
        userOpt?.label
      );
      const aiParams = resolveVoiceParams(
        effectiveAiVoiceId,
        settings.voiceRates,
        settings.voicePitches,
        settings.voiceVolumes,
        aiOpt?.label
      );

      if (
        isLocalEdgeVoiceId(effectiveUserVoiceId) &&
        isLocalEdgeVoiceId(effectiveAiVoiceId)
      ) {
        isLocalTestRef.current = true;
        void playLocalEdgeTtsSegments({
          segments: [
            {
              text: dict.speechUserSampleText,
              voiceId: effectiveUserVoiceId,
              speed: userParams.rate,
              pitch: userParams.pitch,
              volume: userParams.volume,
            },
            {
              text: dict.speechAiSampleText,
              voiceId: effectiveAiVoiceId,
              speed: aiParams.rate,
              pitch: aiParams.pitch,
              volume: aiParams.volume,
            },
          ],
          onComplete: () => {
            if (testSessionRef.current === mySession) {
              isLocalTestRef.current = false;
              setIsTestPlaying(false);
            }
          },
          onError: () => {
            if (testSessionRef.current === mySession) {
              isLocalTestRef.current = false;
              setIsTestPlaying(false);
              void onCheckLocalEdge();
            }
          },
        });
        return;
      }

      const speakSampleStep = (
        text: string,
        voiceId: string,
        opt: TtsVoiceOption | undefined,
        params: { rate: number; pitch: number; volume: number }
      ) =>
        new Promise<boolean>((resolve) => {
          if (testSessionRef.current !== mySession) {
            resolve(false);
            return;
          }
          if (isLocalEdgeVoiceId(voiceId)) {
            isLocalTestRef.current = true;
            void playLocalEdgeTtsQueue({
              text,
              voiceId,
              speed: params.rate,
              pitch: params.pitch,
              volume: params.volume,
              onComplete: () => {
                isLocalTestRef.current = false;
                resolve(testSessionRef.current === mySession);
              },
              onError: () => {
                isLocalTestRef.current = false;
                if (testSessionRef.current === mySession) {
                  void onCheckLocalEdge();
                }
                resolve(false);
              },
            });
          } else if (
            typeof window !== 'undefined' &&
            'speechSynthesis' in window
          ) {
            const utter = new SpeechSynthesisUtterance(text);
            const voices = window.speechSynthesis.getVoices();
            const matched = voices.find(
              (v) =>
                `browser:${v.voiceURI || v.name}` === voiceId ||
                v.name === opt?.voiceName
            );
            if (matched) utter.voice = matched;
            utter.lang = matched?.lang || 'ja-JP';
            utter.rate = params.rate;
            utter.pitch = params.pitch;
            utter.volume = params.volume;
            utter.onend = () => resolve(testSessionRef.current === mySession);
            utter.onerror = () => resolve(false);
            window.speechSynthesis.speak(utter);
          } else {
            resolve(false);
          }
        });

      const okFirst = await speakSampleStep(
        dict.speechUserSampleText,
        effectiveUserVoiceId,
        userOpt,
        userParams
      );
      if (okFirst && testSessionRef.current === mySession) {
        await speakSampleStep(
          dict.speechAiSampleText,
          effectiveAiVoiceId,
          aiOpt,
          aiParams
        );
      }
      if (testSessionRef.current === mySession) {
        isLocalTestRef.current = false;
        setIsTestPlaying(false);
      }
    };

    const updateVoiceParam = (
      kind: 'rate' | 'pitch' | 'volume',
      value: number
    ) => {
      if (kind === 'rate') {
        onUpdateSettings({
          voiceRates: {
            ...(settings.voiceRates ?? {}),
            [activeVoiceId]: value,
          },
        });
      } else if (kind === 'pitch') {
        onUpdateSettings({
          voicePitches: {
            ...(settings.voicePitches ?? {}),
            [activeVoiceId]: value,
          },
        });
      } else {
        updateLocalEdgeTtsVolume(value);
        onUpdateSettings({
          voiceVolumes: {
            ...(settings.voiceVolumes ?? {}),
            [activeVoiceId]: value,
          },
        });
      }
    };

    const resetCurrentVoice = () => {
      const nextRates = { ...(settings.voiceRates ?? {}) };
      const nextPitches = { ...(settings.voicePitches ?? {}) };
      const nextVolumes = { ...(settings.voiceVolumes ?? {}) };
      delete nextRates[activeVoiceId];
      delete nextPitches[activeVoiceId];
      delete nextVolumes[activeVoiceId];
      onUpdateSettings({
        voiceRates: nextRates,
        voicePitches: nextPitches,
        voiceVolumes: nextVolumes,
      });
      const preset = resolveVoiceParams(
        activeVoiceId,
        undefined,
        undefined,
        undefined,
        activeVoiceOpt?.label
      );
      updateLocalEdgeTtsVolume(preset.volume);
    };

    const resetAllVoices = () => {
      onUpdateSettings({
        voiceRates: {},
        voicePitches: {},
        voiceVolumes: {},
      });
      const preset = resolveVoiceParams(
        activeVoiceId,
        undefined,
        undefined,
        undefined,
        activeVoiceOpt?.label
      );
      updateLocalEdgeTtsVolume(preset.volume);
    };

    const statusColorClass =
      localEdgeStatus === 'connected'
        ? 'bg-[#10B981]'
        : localEdgeStatus === 'checking'
        ? 'bg-[#F59E0B]'
        : 'bg-[#EF4444]';
    const statusText =
      localEdgeStatus === 'connected'
        ? dict.audioConnected
        : localEdgeStatus === 'checking'
        ? dict.audioChecking
        : dict.audioDisconnected;

    return (
      <div className="space-y-3">
        {/* Local Edge-TTS Server Status */}
        <div className="border border-[var(--border-main)] bg-[var(--bg-input)] p-2">
          <div className="mb-1.5 flex items-center justify-between gap-1">
            <span className="truncate font-mono-tabular text-[10px] font-semibold text-[var(--text-secondary)]">
              {dict.audioEngineLabel}
            </span>
          </div>
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <span
                className={`inline-block h-2 w-2 shrink-0 ${statusColorClass}`}
              />
              <span className="text-[11px] font-medium text-[var(--text-primary)]">
                {statusText}
              </span>
            </div>
            <button
              type="button"
              onClick={() => void onCheckLocalEdge()}
              disabled={localEdgeStatus === 'checking'}
              className="flex items-center gap-1 border border-[var(--border-main)] bg-[var(--bg-surface)] px-2 py-0.5 text-[10px] font-medium text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] disabled:opacity-40 whitespace-nowrap"
            >
              <RefreshCw
                className={`h-2.5 w-2.5 ${
                  localEdgeStatus === 'checking' ? 'animate-spin' : ''
                }`}
              />
              <span>{dict.audioRecheckBtn}</span>
            </button>
          </div>
        </div>

        {/* Voice Selection */}
        <div className="space-y-1.5">
          <div className="text-[11px] font-medium text-[var(--text-secondary)]">
            {dict.audioVoiceLabel}
          </div>
          <div
            title={activeVoiceOpt?.label || activeVoiceId}
            className="flex items-center gap-1.5 border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-[11px] font-semibold text-[var(--text-primary)]"
          >
            <Volume2 className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
            <span className="min-w-0 flex-1 truncate">
              {activeVoiceOpt?.shortLabel || activeVoiceOpt?.label || activeVoiceId}
            </span>
          </div>
          <select
            aria-label={dict.speechVoiceSelectAria}
            value={activeVoiceId}
            onChange={(e) => onUpdateSettings({ speechVoice: e.target.value })}
            className="w-full cursor-pointer border border-[var(--border-main)] bg-[var(--bg-input)] px-2 py-1 text-[11px] font-medium text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
          >
            {ttsVoices.map((v) => (
              <option
                key={v.id}
                value={v.id}
                className="bg-[var(--bg-panel)] text-[var(--text-primary)]"
              >
                {v.label}
              </option>
            ))}
          </select>
        </div>

        {/* Play Test / Stop */}
        <button
          type="button"
          onClick={handleToggleTestAudio}
          className={`flex w-full items-center justify-center gap-1.5 border px-2 py-1.5 text-[11px] font-semibold transition-colors whitespace-nowrap ${
            isTestPlaying
              ? 'border-[#DC2626] bg-[#DC2626] text-white hover:bg-[#EF4444]'
              : 'border-[var(--border-main)] bg-[var(--bg-input)] text-[var(--text-primary)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-elevated)]'
          }`}
        >
          {isTestPlaying ? (
            <>
              <Square className="h-3 w-3 shrink-0 fill-current" />
              <span>{dict.audioTestStop}</span>
            </>
          ) : (
            <>
              <Play className="h-3 w-3 shrink-0 text-[var(--accent)]" />
              <span>{dict.audioTestPlay}</span>
            </>
          )}
        </button>

        {/* Archive Dual Voice Settings (My Prompt vs AI Response) */}
        <div className="space-y-2 border border-[var(--border-main)] bg-[var(--bg-input)] p-2">
          <div className="flex items-center justify-between gap-1.5">
            <span className="truncate font-mono-tabular text-[10px] font-semibold text-[var(--text-secondary)]">
              {dict.audioDualVoiceSectionLabel}
            </span>
            <div className="flex shrink-0 items-center gap-1">
              {dualVoiceEnabled && (
                <button
                  type="button"
                  onClick={() =>
                    onUpdateSettings({
                      archiveUserVoice: effectiveAiVoiceId,
                      archiveAiVoice: effectiveUserVoiceId,
                    })
                  }
                  title={dict.audioSwapRoleVoicesTitle}
                  aria-label={dict.audioSwapRoleVoicesTitle}
                  className="flex h-5 w-5 items-center justify-center border border-[var(--border-main)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
                >
                  <ArrowLeftRight className="h-2.5 w-2.5" />
                </button>
              )}
              <button
                type="button"
                onClick={() =>
                  onUpdateSettings({ archiveDualVoice: !dualVoiceEnabled })
                }
                title={dict.audioDualVoiceToggleTitle}
                aria-pressed={dualVoiceEnabled}
                className={`h-5 border px-2 font-mono-tabular text-[10px] font-semibold transition-colors whitespace-nowrap ${
                  dualVoiceEnabled
                    ? 'border-[var(--btn-primary-bg)] bg-[var(--btn-primary-bg)] text-[var(--btn-primary-text)]'
                    : 'border-[var(--border-main)] bg-[var(--bg-surface)] text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                }`}
              >
                {dualVoiceEnabled
                  ? dict.audioDualVoiceOn
                  : dict.audioDualVoiceOff}
              </button>
            </div>
          </div>

          {dualVoiceEnabled && (
            <div className="space-y-1.5">
              <div>
                <div className="mb-0.5 text-[10px] font-medium text-[var(--text-secondary)]">
                  {dict.audioUserVoiceLabel}
                </div>
                <select
                  aria-label={dict.audioUserVoiceLabel}
                  value={rawUserVoice}
                  onChange={(e) =>
                    onUpdateSettings({ archiveUserVoice: e.target.value })
                  }
                  className="w-full cursor-pointer border border-[var(--border-main)] bg-[var(--bg-surface)] px-2 py-1 text-[11px] font-medium text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
                >
                  <option
                    value=""
                    className="bg-[var(--bg-panel)] text-[var(--text-primary)]"
                  >
                    {dict.audioVoiceUseDefault}
                  </option>
                  {ttsVoices.map((v) => (
                    <option
                      key={`user-${v.id}`}
                      value={v.id}
                      className="bg-[var(--bg-panel)] text-[var(--text-primary)]"
                    >
                      {v.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <div className="mb-0.5 text-[10px] font-medium text-[var(--text-secondary)]">
                  {dict.audioAiVoiceLabel}
                </div>
                <select
                  aria-label={dict.audioAiVoiceLabel}
                  value={rawAiVoice}
                  onChange={(e) =>
                    onUpdateSettings({ archiveAiVoice: e.target.value })
                  }
                  className="w-full cursor-pointer border border-[var(--border-main)] bg-[var(--bg-surface)] px-2 py-1 text-[11px] font-medium text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
                >
                  <option
                    value=""
                    className="bg-[var(--bg-panel)] text-[var(--text-primary)]"
                  >
                    {dict.audioVoiceUseDefault}
                  </option>
                  {ttsVoices.map((v) => (
                    <option
                      key={`ai-${v.id}`}
                      value={v.id}
                      className="bg-[var(--bg-panel)] text-[var(--text-primary)]"
                    >
                      {v.label}
                    </option>
                  ))}
                </select>
              </div>

              <button
                type="button"
                onClick={() => void handleToggleTestDualAudio()}
                className={`flex w-full items-center justify-center gap-1.5 border px-2 py-1 text-[10px] font-semibold transition-colors whitespace-nowrap ${
                  isTestPlaying
                    ? 'border-[#DC2626] bg-[#DC2626] text-white hover:bg-[#EF4444]'
                    : 'border-[var(--border-main)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-elevated)]'
                }`}
              >
                {isTestPlaying ? (
                  <>
                    <Square className="h-2.5 w-2.5 shrink-0 fill-current" />
                    <span>{dict.audioTestStop}</span>
                  </>
                ) : (
                  <>
                    <Play className="h-2.5 w-2.5 shrink-0 text-[var(--accent)]" />
                    <span>{dict.audioTestDualPlay}</span>
                  </>
                )}
              </button>

              <p className="text-[10px] leading-snug text-[var(--text-muted)]">
                {dict.audioDualVoiceHint}
              </p>
            </div>
          )}
        </div>

        {/* Speed, Volume, Pitch Sliders */}
        <div className="space-y-2.5 border-t border-[var(--border-main)] pt-2.5">
          <div>
            <div className="mb-1 flex items-center justify-between text-[11px]">
              <span className="text-[var(--text-secondary)]">
                {dict.audioSpeedLabel}
              </span>
              <span className="font-mono-tabular text-[var(--text-primary)]">
                {activeParams.rate.toFixed(2)}x
              </span>
            </div>
            <input
              type="range"
              min={0.5}
              max={3.0}
              step={0.05}
              value={activeParams.rate}
              onChange={(e) =>
                updateVoiceParam('rate', Number(e.target.value))
              }
              className="square-slider w-full"
            />
          </div>

          <div>
            <div className="mb-1 flex items-center justify-between text-[11px]">
              <span className="flex items-center gap-1 text-[var(--text-secondary)]">
                <Volume2 className="h-3 w-3" />
                <span>{dict.audioVolumeLabel}</span>
              </span>
              <span className="font-mono-tabular text-[var(--text-primary)]">
                {Math.round(activeParams.volume * 100)}%
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={activeParams.volume}
              onChange={(e) =>
                updateVoiceParam('volume', Number(e.target.value))
              }
              className="square-slider w-full"
            />
          </div>

          <div>
            <div className="mb-1 flex items-center justify-between text-[11px]">
              <span className="text-[var(--text-secondary)]">
                {dict.audioPitchLabel}
              </span>
              <span className="font-mono-tabular text-[var(--text-primary)]">
                {activeParams.pitch.toFixed(2)}
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={2}
              step={0.05}
              value={activeParams.pitch}
              onChange={(e) =>
                updateVoiceParam('pitch', Number(e.target.value))
              }
              className="square-slider w-full"
            />
          </div>
        </div>

        {/* Reset Buttons */}
        <div className="grid grid-cols-1 gap-1.5 border-t border-[var(--border-main)] pt-2.5">
          <button
            type="button"
            onClick={resetCurrentVoice}
            className="flex items-center justify-center gap-1 border border-[var(--border-main)] bg-[var(--bg-input)] px-2 py-1 text-[10px] font-medium text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] whitespace-nowrap"
          >
            <RotateCcw className="h-2.5 w-2.5 shrink-0" />
            <span>{dict.audioResetCurrentVoice}</span>
          </button>
          <button
            type="button"
            onClick={resetAllVoices}
            className="flex items-center justify-center gap-1 border border-[var(--border-main)] bg-[var(--bg-input)] px-2 py-1 text-[10px] font-medium text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] whitespace-nowrap"
          >
            <RotateCcw className="h-2.5 w-2.5 shrink-0" />
            <span>{dict.audioResetAllVoices}</span>
          </button>
        </div>
      </div>
    );
  };

  const renderSettingsBackupTab = () => (
    <div className="space-y-3">
      {/* Workspace Storage / Folder Link Status */}
      <div className="space-y-2 border border-[var(--border-main)] bg-[var(--bg-input)] p-2">
        <div className="text-[10px] font-semibold tracking-wider text-[var(--text-secondary)]">
          {dict.workspaceModeSubheading}
        </div>
        <div className="flex items-center gap-1.5">
          {workspaceMode === 'fsa' ? (
            <ConnectedPlugIcon className="h-3.5 w-3.5 shrink-0 text-[#10B981]" />
          ) : (
            <span className="inline-block h-2 w-2 shrink-0 bg-[var(--text-muted)]" />
          )}
          <span className="truncate text-[11px] font-semibold text-[var(--text-primary)]">
            {workspaceMode === 'fsa'
              ? `${dict.workspaceModeFsaPrefix}: ${workspaceRootName}`
              : dict.workspaceModeVirtual}
          </span>
        </div>
        {workspaceMode === 'fsa' ? (
          <button
            type="button"
            onClick={() => void onDisconnectFolder()}
            className="flex w-full items-center justify-center gap-1.5 border border-[var(--border-main)] bg-[var(--bg-surface)] px-2 py-1.5 text-[10px] font-semibold text-[var(--text-primary)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-elevated)] transition-colors whitespace-nowrap"
          >
            <Unplug className="h-3 w-3 shrink-0 text-[var(--accent)]" />
            <span>{dict.workspaceDisconnectAction}</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={onOpenFolder}
            className="flex w-full items-center justify-center gap-1.5 border border-[var(--border-main)] bg-[var(--bg-surface)] px-2 py-1.5 text-[10px] font-semibold text-[var(--text-primary)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-elevated)] transition-colors whitespace-nowrap"
          >
            <FolderOpen className="h-3 w-3 shrink-0 text-[var(--accent)]" />
            <span>{dict.openFolder}</span>
          </button>
        )}
        <p className="text-[10px] leading-relaxed text-[var(--text-muted)]">
          {dict.workspaceModeHint}
        </p>
      </div>

      <div className="space-y-2 border-t border-[var(--border-main)] pt-2.5">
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

      <div className="space-y-2 border-t border-[var(--border-main)] pt-2.5">
        <div className="text-[11px] font-medium text-[var(--text-secondary)]">
          {dict.clearWorkspaceSubheading}
        </div>

        {confirmClearWorkspace ? (
          <div className="space-y-2 border border-[#DC2626]/60 bg-[#DC2626]/10 p-2">
            <p className="text-[10px] leading-relaxed text-[var(--text-primary)]">
              {dict.clearWorkspaceConfirmMsg}
            </p>
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                disabled={clearingWorkspace}
                onClick={async () => {
                  setClearingWorkspace(true);
                  try {
                    await onClearWorkspace();
                    setConfirmClearWorkspace(false);
                  } finally {
                    setClearingWorkspace(false);
                  }
                }}
                className="flex items-center justify-center gap-1 bg-[#DC2626] px-2 py-1 text-[10px] font-semibold text-white hover:bg-[#EF4444] disabled:opacity-40 whitespace-nowrap"
              >
                <Trash2 className="h-3 w-3 shrink-0" />
                <span>{dict.clearWorkspaceConfirmBtn}</span>
              </button>
              <button
                type="button"
                disabled={clearingWorkspace}
                onClick={() => setConfirmClearWorkspace(false)}
                className="border border-[var(--border-main)] bg-[var(--bg-surface)] px-2 py-1 text-[10px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] disabled:opacity-40 whitespace-nowrap"
              >
                {dict.cancelBtn}
              </button>
            </div>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setConfirmClearWorkspace(true)}
            className="flex w-full items-center justify-center gap-1.5 border border-[var(--border-main)] bg-[var(--bg-input)] px-2 py-1.5 text-[11px] font-medium text-[#DC2626] hover:border-[#DC2626] hover:bg-[var(--bg-elevated)] transition-colors whitespace-nowrap"
          >
            <Trash2 className="h-3.5 w-3.5 shrink-0" />
            <span>{dict.clearWorkspaceBtn}</span>
          </button>
        )}

        <p className="text-[10px] leading-relaxed text-[var(--text-muted)]">
          {dict.clearWorkspaceHint}
        </p>
      </div>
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
                  disabled={!hasActiveItem || chatDisabledByMarkdown || htmlProtected}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => onCleanText('chat')}
                  title={
                    htmlProtected
                      ? dict.cleanHtmlProtectedTitle
                      : chatDisabledByMarkdown
                      ? dict.cleanChatBlockedTitle
                      : dict.cleanChatTitle
                  }
                  className="col-span-2 flex items-center justify-center gap-1.5 border border-[var(--border-main)] bg-[var(--bg-input)] py-1.5 text-[11px] font-medium text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] disabled:opacity-40"
                >
                  <MessageSquare className="h-3 w-3 shrink-0 text-[var(--accent)]" />
                  <span>{dict.cleanChat}</span>
                </button>
                <button
                  type="button"
                  disabled={!hasActiveItem || htmlProtected}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => onCleanText('to_md')}
                  title={
                    htmlProtected
                      ? dict.cleanHtmlProtectedTitle
                      : dict.cleanToMdTitle
                  }
                  className="col-span-2 flex items-center justify-center gap-1.5 border border-[var(--border-main)] bg-[var(--bg-input)] py-1.5 text-[11px] font-medium text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] disabled:opacity-40"
                >
                  <ListTree className="h-3 w-3 shrink-0 text-[var(--accent)]" />
                  <span>{dict.cleanToMd}</span>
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
                    title={dict.undoTitle}
                    className="flex items-center justify-center gap-1 border border-[var(--border-main)] bg-[var(--bg-input)] py-1.5 font-mono-tabular text-[11px] font-medium text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] disabled:opacity-40"
                  >
                    <RotateCcw className="h-3 w-3" />
                    <span>{dict.undoBtn}</span>
                  </button>
                  <button
                    type="button"
                    disabled={!hasActiveItem || !canRedo}
                    onClick={onRedo}
                    title={dict.redoTitle}
                    className="flex items-center justify-center gap-1 border border-[var(--border-main)] bg-[var(--bg-input)] py-1.5 font-mono-tabular text-[11px] font-medium text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] disabled:opacity-40"
                  >
                    <RotateCw className="h-3 w-3" />
                    <span>{dict.redoBtn}</span>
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

      case 'find': {
        const isPlainTextDrag = (e: React.DragEvent): boolean => {
          if (draggingId) return false;
          const types = Array.from(e.dataTransfer.types || []);
          if (types.includes('Files')) return false;
          return (
            types.includes('text/plain') ||
            types.includes('text/html') ||
            types.includes('Text')
          );
        };

        const extractDroppedText = (e: React.DragEvent): string => {
          const raw =
            e.dataTransfer.getData('text/plain') ||
            e.dataTransfer.getData('Text') ||
            '';
          return raw.replace(/\r?\n+/g, ' ');
        };

        const runFindNext = () => {
          if (!hasActiveItem || !findQuery) return;
          if (findScope === 'selection' && !hasEditorSelection) {
            setFindNotice(dict.findSelectionEmptyNotice);
            return;
          }
          const res = onFindNext(findQuery);
          setFindNotice(
            res.found ? `${res.index + 1}/${res.total}` : dict.notFoundNotice
          );
        };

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
                    {dict.findScopeLabel}
                  </span>
                  <div className="grid flex-1 grid-cols-2 border border-[var(--border-main)] bg-[var(--bg-surface)]">
                    <button
                      type="button"
                      onClick={() => {
                        onFindScopeChange('all');
                        setFindNotice(null);
                      }}
                      title={dict.findScopeAllTitle}
                      aria-pressed={findScope === 'all'}
                      className={`py-1 text-[10px] font-semibold transition-colors whitespace-nowrap ${
                        findScope === 'all'
                          ? 'bg-[var(--btn-accent-bg)] text-[var(--btn-accent-text)]'
                          : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      {dict.findScopeAll}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onFindScopeChange('selection');
                        setFindNotice(null);
                      }}
                      title={dict.findScopeSelectionTitle}
                      aria-pressed={findScope === 'selection'}
                      className={`border-l border-[var(--border-main)] py-1 text-[10px] font-semibold transition-colors whitespace-nowrap ${
                        findScope === 'selection'
                          ? 'bg-[var(--btn-accent-bg)] text-[var(--btn-accent-text)]'
                          : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      {dict.findScopeSelection}
                    </button>
                  </div>
                </div>
                {findScope === 'selection' && (
                  <div className="border border-[var(--border-main)] bg-[var(--bg-input)] px-2 py-1 font-mono-tabular text-[10px]">
                    <span
                      className={
                        hasEditorSelection
                          ? 'font-medium text-[var(--accent)]'
                          : 'text-[var(--text-muted)]'
                      }
                    >
                      {hasEditorSelection
                        ? dict.findSelectionActiveHint
                        : dict.findSelectionMissingHint}
                    </span>
                  </div>
                )}
                <div
                  className="flex items-center gap-1.5"
                  onDragEnter={(e) => {
                    if (!isPlainTextDrag(e)) return;
                    e.preventDefault();
                    e.stopPropagation();
                    try {
                      e.dataTransfer.dropEffect = 'copy';
                    } catch {
                      // ignore
                    }
                    setFindDragOver(true);
                  }}
                  onDragOver={(e) => {
                    if (!isPlainTextDrag(e)) return;
                    e.preventDefault();
                    e.stopPropagation();
                    try {
                      e.dataTransfer.dropEffect = 'copy';
                    } catch {
                      // ignore
                    }
                    if (!findDragOver) setFindDragOver(true);
                  }}
                  onDragLeave={(e) => {
                    if (!e.currentTarget.contains(e.relatedTarget as Node)) {
                      setFindDragOver(false);
                    }
                  }}
                  onDrop={(e) => {
                    if (!isPlainTextDrag(e)) return;
                    e.preventDefault();
                    e.stopPropagation();
                    setFindDragOver(false);
                    const text = extractDroppedText(e).trim();
                    if (!text) return;
                    onFindQueryChange(text);
                    setFindNotice(null);
                    findInputRef.current?.focus();
                  }}
                >
                  <span className="w-8 shrink-0 font-mono-tabular text-[10px] text-[var(--text-muted)]">
                    FIND
                  </span>
                  <input
                    ref={findInputRef}
                    type="text"
                    value={findQuery}
                    onChange={(e) => {
                      onFindQueryChange(e.target.value);
                      setFindNotice(null);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                        e.preventDefault();
                        runFindNext();
                      }
                    }}
                    placeholder={dict.findPlaceholder}
                    className={`min-w-0 flex-1 border bg-[var(--bg-input)] px-2 py-1 text-[11px] text-[var(--text-primary)] placeholder-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none ${
                      findDragOver
                        ? 'border-[var(--accent)] bg-[var(--bg-elevated)]'
                        : 'border-[var(--border-main)]'
                    }`}
                  />
                </div>
                <div
                  className="flex items-center gap-1.5"
                  onDragEnter={(e) => {
                    if (!isPlainTextDrag(e)) return;
                    e.preventDefault();
                    e.stopPropagation();
                    try {
                      e.dataTransfer.dropEffect = 'copy';
                    } catch {
                      // ignore
                    }
                    setRepDragOver(true);
                  }}
                  onDragOver={(e) => {
                    if (!isPlainTextDrag(e)) return;
                    e.preventDefault();
                    e.stopPropagation();
                    try {
                      e.dataTransfer.dropEffect = 'copy';
                    } catch {
                      // ignore
                    }
                    if (!repDragOver) setRepDragOver(true);
                  }}
                  onDragLeave={(e) => {
                    if (!e.currentTarget.contains(e.relatedTarget as Node)) {
                      setRepDragOver(false);
                    }
                  }}
                  onDrop={(e) => {
                    if (!isPlainTextDrag(e)) return;
                    e.preventDefault();
                    e.stopPropagation();
                    setRepDragOver(false);
                    const text = extractDroppedText(e);
                    if (!text.trim()) return;
                    setReplaceQuery(text);
                    repInputRef.current?.focus();
                  }}
                >
                  <span className="w-8 shrink-0 font-mono-tabular text-[10px] text-[var(--text-muted)]">
                    REP
                  </span>
                  <input
                    ref={repInputRef}
                    type="text"
                    value={replaceQuery}
                    onChange={(e) => setReplaceQuery(e.target.value)}
                    placeholder={dict.replacePlaceholder}
                    className={`min-w-0 flex-1 border bg-[var(--bg-input)] px-2 py-1 text-[11px] text-[var(--text-primary)] placeholder-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none ${
                      repDragOver
                        ? 'border-[var(--accent)] bg-[var(--bg-elevated)]'
                        : 'border-[var(--border-main)]'
                    }`}
                  />
                </div>
                <div className="grid grid-cols-4 gap-1 pt-0.5">
                  <button
                    type="button"
                    disabled={!hasActiveItem || !findQuery}
                    onClick={runFindNext}
                    className="border border-[var(--border-main)] bg-[var(--bg-input)] py-1 font-mono-tabular text-[10px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] disabled:opacity-40"
                  >
                    {dict.findNextBtn}
                  </button>
                  <button
                    type="button"
                    disabled={!hasActiveItem || !findQuery}
                    onClick={() => {
                      if (findScope === 'selection' && !hasEditorSelection) {
                        setFindNotice(dict.findSelectionEmptyNotice);
                        return;
                      }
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
                      if (findScope === 'selection' && !hasEditorSelection) {
                        setFindNotice(dict.findSelectionEmptyNotice);
                        return;
                      }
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
                      onClearFind();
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
      }

      case 'typography':
        return (
          <>
            {renderSectionHeader('typography', dict.secTypography, isCollapsed)}
            {!isCollapsed && (
              <div className="space-y-2">
                <div>
                  <div className="mb-1 flex items-center justify-between text-[11px]">
                    <span className="text-[var(--text-secondary)]">
                      {dict.fontFamilyLabel}
                    </span>
                  </div>
                  <select
                    aria-label={dict.fontFamilyLabel}
                    value={settings.fontFamily}
                    onChange={(e) =>
                      onUpdateSettings({
                        fontFamily: e.target.value as EditorFontFamily,
                      })
                    }
                    className="w-full cursor-pointer border border-[var(--border-main)] bg-[var(--bg-input)] px-2 py-1 text-[11px] font-medium text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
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

                <div className="grid grid-cols-2 gap-1.5">
                  <div className="border border-[var(--border-main)] bg-[var(--bg-input)] px-1.5 py-1.5">
                    <div className="mb-1 flex items-center justify-between gap-1 text-[10px]">
                      <span
                        title={dict.fontSizeLabel}
                        className="min-w-0 truncate text-[var(--text-secondary)]"
                      >
                        {dict.fontSizeLabel}
                      </span>
                      <span className="shrink-0 font-mono-tabular text-[var(--text-primary)]">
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
                      className="square-slider block w-full"
                    />
                  </div>

                  <div className="border border-[var(--border-main)] bg-[var(--bg-input)] px-1.5 py-1.5">
                    <div className="mb-1 flex items-center justify-between gap-1 text-[10px]">
                      <span
                        title={dict.fontWeightLabel}
                        className="min-w-0 truncate text-[var(--text-secondary)]"
                      >
                        {dict.fontWeightLabel}
                      </span>
                      <span className="shrink-0 font-mono-tabular text-[var(--text-primary)]">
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
                      className="square-slider block w-full"
                    />
                  </div>

                  <div className="border border-[var(--border-main)] bg-[var(--bg-input)] px-1.5 py-1.5">
                    <div className="mb-1 flex items-center justify-between gap-1 text-[10px]">
                      <span
                        title={dict.lineHeightLabel}
                        className="min-w-0 truncate text-[var(--text-secondary)]"
                      >
                        {dict.lineHeightLabel}
                      </span>
                      <span className="shrink-0 font-mono-tabular text-[var(--text-primary)]">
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
                      className="square-slider block w-full"
                    />
                  </div>

                  <div className="border border-[var(--border-main)] bg-[var(--bg-input)] px-1.5 py-1.5">
                    <div className="mb-1 flex items-center justify-between gap-1 text-[10px]">
                      <span
                        title={dict.inkOpacityLabel}
                        className="min-w-0 truncate text-[var(--text-secondary)]"
                      >
                        {dict.inkOpacityLabel}
                      </span>
                      <span className="shrink-0 font-mono-tabular text-[var(--text-primary)]">
                        {settings.inkOpacity ?? 100}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={30}
                      max={100}
                      step={5}
                      value={settings.inkOpacity ?? 100}
                      onChange={(e) =>
                        onUpdateSettings({ inkOpacity: Number(e.target.value) })
                      }
                      className="square-slider block w-full"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-1.5 border-t border-[var(--border-main)] pt-2">
                  <div className="border border-[var(--border-main)] bg-[var(--bg-input)] px-1.5 py-1.5">
                    <div className="mb-1 flex items-center justify-between gap-1 text-[10px]">
                      <span
                        title={dict.categoryFontSizeLabel}
                        className="min-w-0 truncate text-[var(--text-secondary)]"
                      >
                        {dict.categoryFontSizeLabel}
                      </span>
                      <span className="shrink-0 font-mono-tabular text-[var(--text-primary)]">
                        {settings.categoryFontSize ?? 13}PX
                      </span>
                    </div>
                    <input
                      type="range"
                      min={10}
                      max={24}
                      step={1}
                      value={settings.categoryFontSize ?? 13}
                      onChange={(e) =>
                        onUpdateSettings({
                          categoryFontSize: Number(e.target.value),
                        })
                      }
                      className="square-slider block w-full"
                    />
                  </div>

                  <div className="border border-[var(--border-main)] bg-[var(--bg-input)] px-1.5 py-1.5">
                    <div className="mb-1 flex items-center justify-between gap-1 text-[10px]">
                      <span
                        title={dict.itemTitleFontSizeLabel}
                        className="min-w-0 truncate text-[var(--text-secondary)]"
                      >
                        {dict.itemTitleFontSizeLabel}
                      </span>
                      <span className="shrink-0 font-mono-tabular text-[var(--text-primary)]">
                        {settings.itemTitleFontSize ?? 13}PX
                      </span>
                    </div>
                    <input
                      type="range"
                      min={10}
                      max={24}
                      step={1}
                      value={settings.itemTitleFontSize ?? 13}
                      onChange={(e) =>
                        onUpdateSettings({
                          itemTitleFontSize: Number(e.target.value),
                        })
                      }
                      className="square-slider block w-full"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-1.5">
                  <div className="border border-[var(--border-main)] bg-[var(--bg-input)] px-1.5 py-1.5">
                    <div className="mb-1 flex items-center justify-between gap-1 text-[10px]">
                      <span
                        title={dict.tocFontSizeLabel}
                        className="min-w-0 truncate text-[var(--text-secondary)]"
                      >
                        {dict.tocFontSizeLabel}
                      </span>
                      <span className="shrink-0 font-mono-tabular text-[var(--text-primary)]">
                        {settings.tocFontSize ?? 13}PX
                      </span>
                    </div>
                    <input
                      type="range"
                      min={10}
                      max={24}
                      step={1}
                      value={settings.tocFontSize ?? 13}
                      onChange={(e) =>
                        onUpdateSettings({
                          tocFontSize: Number(e.target.value),
                        })
                      }
                      className="square-slider block w-full"
                    />
                  </div>

                  <div className="border border-[var(--border-main)] bg-[var(--bg-input)] px-1.5 py-1.5">
                    <div className="mb-1 flex items-center justify-between gap-1 text-[10px]">
                      <span
                        title={dict.tocWidthLabel}
                        className="min-w-0 truncate text-[var(--text-secondary)]"
                      >
                        {dict.tocWidthLabel}
                      </span>
                      <span className="shrink-0 font-mono-tabular text-[var(--text-primary)]">
                        {settings.tocWidth ?? 240}PX
                      </span>
                    </div>
                    <input
                      type="range"
                      min={160}
                      max={520}
                      step={1}
                      value={settings.tocWidth ?? 240}
                      onChange={(e) =>
                        onUpdateSettings({
                          tocWidth: Number(e.target.value),
                        })
                      }
                      className="square-slider block w-full"
                    />
                  </div>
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
                <div className="grid grid-cols-3 border border-[var(--border-main)] bg-[var(--bg-input)]">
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
                    onClick={() => setSettingsTab('audio')}
                    className={`truncate border-l border-[var(--border-main)] px-1 py-1.5 text-[10px] font-semibold tracking-wider transition-colors whitespace-nowrap ${
                      settingsTab === 'audio'
                        ? 'bg-[var(--btn-primary-bg)] text-[var(--btn-primary-text)]'
                        : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {dict.settingsTabAudio}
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
                    aria-hidden={settingsTab !== 'audio'}
                    className={
                      settingsTab === 'audio'
                        ? 'col-start-1 row-start-1'
                        : 'col-start-1 row-start-1 invisible pointer-events-none select-none'
                    }
                  >
                    {renderSettingsAudioTab()}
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
                if (!draggingId) return;
                e.preventDefault();
                if (draggingId !== id) {
                  setDragOverId(id);
                }
              }}
              onDragLeave={() => {
                if (dragOverId === id) {
                  setDragOverId(null);
                }
              }}
              onDrop={(e) => {
                if (!draggingId) return;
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
