import React, {
  forwardRef,
  Suspense,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  AlertCircle,
  Bold,
  Bookmark,
  Check,
  CheckSquare,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Code2,
  Copy,
  Eraser,
  ExternalLink,
  Film,
  FolderOpen,
  Heading1,
  Heading2,
  ImagePlus,
  List,
  ListTree,
  MessageSquare,
  Pause,
  Play,
  Plus,
  Printer,
  RemoveFormatting,
  RotateCcw,
  RotateCw,
  Save,
  Search,
  Square,
  Trash2,
  Type,
  Upload,
  X,
} from 'lucide-react';
import {
  AppLanguage,
  EditorSettings,
  EditorViewMode,
  ItemStatus,
  MarkId,
  MediaAsset,
  SupportedExtension,
  VisualTextMark,
  WorkspaceItem,
} from '../types/workspace';
import { MarkdownPreview } from './MarkdownPreview';
import { AiSearchArchivePreview } from './AiSearchArchivePreview';
import {
  DEFAULT_TOC_WIDTH,
  MAX_TOC_WIDTH,
  MIN_TOC_WIDTH,
  PreviewTocPanel,
} from './PreviewTocPanel';
import type {
  EditorSelectionInfo,
  VisualTextEditorHandle,
} from './VisualTextEditor';
import type {
  MarkdownVisualEditorHandle,
  MarkdownVisualSelectionInfo,
} from './MarkdownVisualEditor';
import { ScrollJumpButtons, useScrollEdgeState } from './ScrollJumpButtons';
import { PRINT_FONT_OPTIONS } from '../lib/printFontOptions';

const LazyVisualTextEditor = React.lazy(() =>
  import('./VisualTextEditor').then((m) => ({ default: m.VisualTextEditor }))
);
const LazyMarkdownVisualEditor = React.lazy(() =>
  import('./MarkdownVisualEditor').then((m) => ({
    default: m.MarkdownVisualEditor,
  }))
);
const LazyPrintPreviewModal = React.lazy(() =>
  import('./PrintPreviewModal').then((m) => ({
    default: m.PrintPreviewModal,
  }))
);
import {
  clearVisualMarkRange,
  shiftVisualMarksForEdit,
  toggleVisualMarkRange,
} from '../lib/visualMarks';
import {
  getMarkLabel,
  MARK_DEFINITIONS,
  MarkIcon,
  resolveMarkStyle,
} from '../lib/marks';
import {
  extractMediaReferences,
  isHtmlDocumentForGuard,
  isImagePath,
  isMarkdownFormattedForChatGuard,
  isSupportedTextFile,
  isVideoPath,
  looksLikeHtmlContent,
  looksLikeMarkdownText,
  stripExtension,
} from '../lib/markdown';
import {
  AiSearchArchiveTurn,
  deleteArchiveTurnsByIndices,
  extractMarkdownHeadings,
  isAiSearchArchiveHtml,
  MarkdownHeadingItem,
  moveArchiveTurnByIndex,
  parseAiSearchArchive,
  stripStandaloneArchiveTimestamps,
} from '../lib/aiSearchArchive';
import {
  safeLocalStorageGet,
  safeLocalStorageSet,
} from '../lib/kvStore';
import {
  cleanAllText,
  cleanWhitespaceAndBreaks,
  convertTextToMarkdown,
  formatChatLog,
  stripHtmlTags,
  stripMarkdownSyntax,
  toggleCase,
  toggleHalfFullWidth,
  toggleHiraganaKatakana,
} from '../lib/textTools';
import { UiDictionary } from '../lib/i18n';
import {
  buildReadableTextFromItem,
  isLocalEdgeVoiceId,
  LOCAL_EDGE_VOICE_OPTIONS,
  LocalEdgeTtsSegmentInput,
  pauseLocalEdgeTts,
  playLocalEdgeTtsSegments,
  resolveVoiceParams,
  resumeLocalEdgeTts,
  splitTextChunksWithOffsets,
  stopLocalEdgeTts,
  TtsVoiceOption,
  updateLocalEdgeTtsVolume,
  VoiceParameters,
} from '../lib/localEdgeTts';
import { findMatchRanges } from '../lib/searchHighlight';

const TOC_SIDE_STORAGE_KEY = 'solid-stock-toc-side-v1';

function getFileFormatLabel(
  extension: SupportedExtension,
  lang: AppLanguage
): string {
  switch (extension) {
    case 'md':
      return 'Markdown (.md)';
    case 'txt':
      return lang === 'en' ? 'Text (.txt)' : 'テキスト (.txt)';
    case 'html':
      return 'HTML (.html)';
    case 'json':
      return 'JSON (.json)';
  }
}

const BLOCK_ANCESTOR_SELECTOR =
  'p, div, li, h1, h2, h3, h4, h5, h6, blockquote, pre, tr, section, article';

function isInsideTtsIgnore(node: Node, root: HTMLElement): boolean {
  const el =
    node.nodeType === Node.ELEMENT_NODE
      ? (node as Element)
      : node.parentElement;
  if (!el) return false;
  const ignored = el.closest('[data-tts-ignore="true"]');
  return Boolean(ignored && root.contains(ignored));
}

type TtsRole = 'default' | 'user' | 'ai';

interface ReadableDomSpan {
  role: TtsRole;
  startOffset: number;
  endOffset: number;
}

type ReadableStopTarget =
  | { kind: 'caret'; node: Node; offset: number }
  | { kind: 'element'; element: Element };

function collectReadableDomSegments(
  root: HTMLElement,
  stopTarget?: ReadableStopTarget
): { fullText: string; spans: ReadableDomSpan[]; targetOffset: number } {
  if (
    stopTarget?.kind === 'caret' &&
    isInsideTtsIgnore(stopTarget.node, root)
  ) {
    return { fullText: '', spans: [], targetOffset: -1 };
  }

  let resolvedStopNode: Node | null =
    stopTarget?.kind === 'caret' ? stopTarget.node : null;
  let resolvedStopOffset =
    stopTarget?.kind === 'caret' ? stopTarget.offset : 0;
  if (resolvedStopNode && resolvedStopNode.nodeType === Node.ELEMENT_NODE) {
    const child = resolvedStopNode.childNodes[resolvedStopOffset];
    if (child) {
      resolvedStopNode = child;
      resolvedStopOffset = 0;
    }
  }
  const stopElement =
    stopTarget?.kind === 'element' ? stopTarget.element : null;

  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let current: Node | null;
  let buffer = '';
  let lastBlock: Element | null = null;
  let targetOffset = stopTarget ? -1 : 0;
  const spans: ReadableDomSpan[] = [];

  while ((current = walker.nextNode())) {
    const textNode = current as Text;
    if (isInsideTtsIgnore(textNode, root)) continue;
    const val = textNode.nodeValue ?? '';
    if (!val) continue;

    const rawRole =
      textNode.parentElement
        ?.closest('[data-tts-role]')
        ?.getAttribute('data-tts-role') ?? null;
    const role: TtsRole =
      rawRole === 'user' || rawRole === 'ai' ? rawRole : 'default';

    const blockEl = textNode.parentElement?.closest(BLOCK_ANCESTOR_SELECTOR) ?? null;
    if (lastBlock !== null && blockEl !== lastBlock && buffer && !buffer.endsWith('\n')) {
      buffer += '\n';
    }
    lastBlock = blockEl;

    const startAt = buffer.length;

    if (targetOffset === -1) {
      if (stopElement) {
        if (
          stopElement.contains(textNode) ||
          (stopElement.compareDocumentPosition(textNode) &
            Node.DOCUMENT_POSITION_FOLLOWING) !==
            0
        ) {
          targetOffset = startAt;
        }
      } else if (resolvedStopNode) {
        if (resolvedStopNode === textNode) {
          targetOffset =
            startAt + Math.max(0, Math.min(resolvedStopOffset, val.length));
        } else if (
          resolvedStopNode.nodeType === Node.ELEMENT_NODE &&
          (resolvedStopNode.contains(textNode) ||
            (resolvedStopNode.compareDocumentPosition(textNode) &
              Node.DOCUMENT_POSITION_FOLLOWING) !==
              0)
        ) {
          targetOffset = startAt;
        }
      }
    }

    buffer += val;
    const endAt = buffer.length;

    const prevSpan = spans[spans.length - 1];
    if (prevSpan && prevSpan.role === role) {
      prevSpan.endOffset = endAt;
    } else {
      spans.push({ role, startOffset: startAt, endOffset: endAt });
    }
  }

  return { fullText: buffer, spans, targetOffset };
}

function buildArchiveReadableFromTurns(
  turns: AiSearchArchiveTurn[],
  targetTurnId?: string
): { fullText: string; spans: ReadableDomSpan[]; targetOffset: number } {
  let buffer = '';
  const spans: ReadableDomSpan[] = [];
  let targetOffset = targetTurnId ? -1 : 0;
  let matchedTurnPending = false;

  for (const turn of turns) {
    if (targetTurnId && turn.id === targetTurnId) {
      matchedTurnPending = true;
    }
    const parts: Array<{ role: TtsRole; text: string }> = [
      { role: 'user', text: stripStandaloneArchiveTimestamps(turn.userText) },
      { role: 'ai', text: stripStandaloneArchiveTimestamps(turn.aiText) },
    ];
    for (const part of parts) {
      if (!part.text) continue;
      if (buffer && !buffer.endsWith('\n')) {
        buffer += '\n';
      }
      const startAt = buffer.length;
      if (matchedTurnPending && targetOffset === -1) {
        targetOffset = startAt;
        matchedTurnPending = false;
      }
      buffer += part.text;
      const endAt = buffer.length;
      const prevSpan = spans[spans.length - 1];
      if (prevSpan && prevSpan.role === part.role) {
        prevSpan.endOffset = endAt;
      } else {
        spans.push({ role: part.role, startOffset: startAt, endOffset: endAt });
      }
    }
  }

  return {
    fullText: buffer,
    spans,
    targetOffset: targetOffset < 0 ? 0 : targetOffset,
  };
}

export type FindReplaceScope = 'all' | 'selection';

export interface FindNextResult {
  found: boolean;
  index: number;
  total: number;
}

export interface EditorPaneHandle {
  insertDivider: (divider: string) => void;
  transformText: (mode: 'case' | 'width' | 'kana') => void;
  cleanText: (
    mode: 'html' | 'md' | 'whitespace' | 'all' | 'chat' | 'to_md'
  ) => void;
  findNext: (query: string, scope?: FindReplaceScope) => FindNextResult;
  resetFindCursor: () => void;
  replaceOne: (
    findQuery: string,
    replaceWith: string,
    scope?: FindReplaceScope
  ) => boolean;
  replaceAll: (
    findQuery: string,
    replaceWith: string,
    scope?: FindReplaceScope
  ) => number;
  undo: () => void;
  redo: () => void;
  stopSpeech: () => void;
  focusBody: () => void;
}

interface EditorPaneProps {
  dict: UiDictionary;
  item: WorkspaceItem | null;
  categoryMedia: MediaAsset[];
  viewMode: EditorViewMode;
  settings: EditorSettings;
  searchQuery?: string;
  panelFindQuery?: string;
  panelFindActive?: boolean;
  findScope?: FindReplaceScope;
  ttsVoices: TtsVoiceOption[];
  onCheckLocalEdge?: () => Promise<boolean>;
  activeItemMark: MarkId | null;
  visualMarks: VisualTextMark[];
  onSetItemMark: (item: WorkspaceItem, markId: MarkId | null) => void;
  onUpdateVisualMarks: (item: WorkspaceItem, marks: VisualTextMark[]) => void;
  onChangeViewMode: (mode: EditorViewMode) => void;
  onUpdateSettings: (patch: Partial<EditorSettings>) => void;
  onUpdateDraft: (
    patch: Partial<Pick<WorkspaceItem, 'title' | 'status' | 'body'>>
  ) => void;
  onUploadMediaFiles: (
    files: File[]
  ) => Promise<
    Array<{ relativePath: string; fileName: string; kind: 'image' | 'video' }>
  >;
  onDeleteMediaAsset: (relativePath: string) => Promise<void>;
  resolveMediaUrl: (
    categoryName: string,
    relativePath: string
  ) => Promise<string | null>;
  onOpenFolder: () => void;
  onCreateNewItem: () => void;
  onOpenStandaloneFile: () => void;
  onImportTextFiles: (files: File[]) => Promise<void>;
  onOverwriteSave: () => Promise<void>;
  overwriteNotice?: { seq: number; fileName: string; isError?: boolean } | null;
  onSaveAs: () => Promise<void>;
  hasCategory: boolean;
  isLoadingWorkspace?: boolean;
  canUndo: boolean;
  canRedo: boolean;
  onHistoryChange: (canUndo: boolean, canRedo: boolean) => void;
  onStatusNotify: (msg: string) => void;
  onEditorSelectionChange?: (hasSelection: boolean) => void;
  lastRenamedIdPair?: { from: string; to: string } | null;
}

const STATUS_OPTIONS: ItemStatus[] = ['未着手', '作業中', '完了'];

export const EditorPane = forwardRef<EditorPaneHandle, EditorPaneProps>(
  (
    {
      dict,
      item,
      categoryMedia,
      viewMode,
      settings,
      searchQuery = '',
      panelFindQuery = '',
      panelFindActive = false,
      findScope = 'all',
      ttsVoices,
      onCheckLocalEdge,
      activeItemMark,
      visualMarks,
      onSetItemMark,
      onUpdateVisualMarks,
      onChangeViewMode,
      onUpdateSettings,
      onUpdateDraft,
      onUploadMediaFiles,
      onDeleteMediaAsset,
      resolveMediaUrl,
      onOpenFolder,
      onCreateNewItem,
      onOpenStandaloneFile,
      onImportTextFiles,
      onOverwriteSave,
      overwriteNotice = null,
      onSaveAs,
      hasCategory,
      isLoadingWorkspace = false,
      canUndo,
      canRedo,
      onHistoryChange,
      onStatusNotify,
      onEditorSelectionChange,
      lastRenamedIdPair = null,
    },
    ref
  ) => {
    const bodyEditorRef = useRef<VisualTextEditorHandle | null>(null);
    const mdEditorRef = useRef<MarkdownVisualEditorHandle | null>(null);
    const editWrapperRef = useRef<HTMLDivElement | null>(null);
    const previewScrollRef = useRef<HTMLDivElement | null>(null);
    const previewContentRef = useRef<HTMLDivElement | null>(null);
    const fileInputRef = useRef<HTMLInputElement | null>(null);
    const markMenuRef = useRef<HTMLDivElement | null>(null);
    const dragCounterRef = useRef(0);

    const visualMarksRef = useRef(visualMarks);
    visualMarksRef.current = visualMarks;

    const historyRef = useRef<{
      itemId: string | null;
      stack: Array<{ body: string; marks: VisualTextMark[] }>;
      index: number;
    }>({ itemId: null, stack: [], index: -1 });
    const searchCursorRef = useRef<number>(0);
    const activeBodyRangeRef = useRef<{
      start: number;
      end: number;
      query: string;
    } | null>(null);
    const pendingPanelHitIdxRef = useRef<number | null>(null);

    const [speechState, setSpeechState] = useState<'idle' | 'playing' | 'paused'>('idle');
    const [speechTocId, setSpeechTocId] = useState<string | null>(null);
    const speechTocIdRef = useRef<string | null>(null);
    speechTocIdRef.current = speechTocId;
    const activeTextRef = useRef<string>('');
    const activeSpansRef = useRef<ReadableDomSpan[]>([]);
    const resumeOffsetRef = useRef<number>(0);
    const speechGenRef = useRef<number>(0);
    const isSpeakingRef = useRef<boolean>(false);
    const isPausedRef = useRef<boolean>(false);
    const voiceSwitchedWhilePausedRef = useRef<boolean>(false);
    const mixedBatchCancelRef = useRef<(() => void) | null>(null);
    const prevViewModeRef = useRef<EditorViewMode>(viewMode);

    const activeVoiceId =
      settings.speechVoice ||
      ttsVoices[0]?.id ||
      LOCAL_EDGE_VOICE_OPTIONS[0].id;
    const activeVoiceOpt = ttsVoices.find((v) => v.id === activeVoiceId);
    const activeVoiceParams = resolveVoiceParams(
      activeVoiceId,
      settings.voiceRates,
      settings.voicePitches,
      settings.voiceVolumes,
      activeVoiceOpt?.label
    );

    const activeVoiceIdRef = useRef(activeVoiceId);
    activeVoiceIdRef.current = activeVoiceId;
    const activeVoiceParamsRef = useRef(activeVoiceParams);
    activeVoiceParamsRef.current = activeVoiceParams;
    const currentSegmentVoiceIdRef = useRef(activeVoiceId);
    const settingsRef = useRef(settings);
    settingsRef.current = settings;
    const isAiArchiveRef = useRef(false);
    const ttsVoicesRef = useRef(ttsVoices);
    ttsVoicesRef.current = ttsVoices;

    const [dragMode, setDragMode] = useState<'none' | 'media' | 'text' | 'both'>(
      'none'
    );
    const [copied, setCopied] = useState(false);
    const [overwriting, setOverwriting] = useState(false);
    const [markMenuOpen, setMarkMenuOpen] = useState(false);
    const [mediaStripOpen, setMediaStripOpen] = useState(false);
    const [selectionInfo, setSelectionInfo] = useState<EditorSelectionInfo>({
      hasSelection: false,
      activeBold: false,
      activeLarge: false,
    });
    const [mdSelectionInfo, setMdSelectionInfo] =
      useState<MarkdownVisualSelectionInfo>({
        hasSelection: false,
        activeBold: false,
        activeBlockType: null,
      });
    const mdEditMode = settings.mdEditMode ?? 'visual';
    const isMdVisualMode = Boolean(
      item &&
        item.extension === 'md' &&
        !looksLikeHtmlContent(item.body) &&
        mdEditMode === 'visual'
    );
    const isHtmlProtected = useMemo(
      () =>
        Boolean(item && isHtmlDocumentForGuard(item.body, item.extension)),
      [item]
    );
    const isChatDisabledByMarkdown = useMemo(
      () =>
        Boolean(
          item && isMarkdownFormattedForChatGuard(item.body, item.extension)
        ),
      [item]
    );
    const activeEditorHasSelection = Boolean(
      item &&
        viewMode !== 'preview' &&
        (isMdVisualMode
          ? mdSelectionInfo.hasSelection
          : selectionInfo.hasSelection)
    );

    useEffect(() => {
      onEditorSelectionChange?.(activeEditorHasSelection);
    }, [activeEditorHasSelection, onEditorSelectionChange]);

    useEffect(() => {
      setSelectionInfo({
        hasSelection: false,
        activeBold: false,
        activeLarge: false,
      });
      setMdSelectionInfo({
        hasSelection: false,
        activeBold: false,
        activeBlockType: null,
      });
    }, [isMdVisualMode]);
    const [confirmDeleteMediaPath, setConfirmDeleteMediaPath] = useState<
      string | null
    >(null);
    const [uploading, setUploading] = useState(false);
    const [uploadNotice, setUploadNotice] = useState<string | null>(null);
    const [lightbox, setLightbox] = useState<{
      src: string;
      kind: 'image' | 'video';
      caption: string;
    } | null>(null);
    const [printModalOpen, setPrintModalOpen] = useState(false);
    const [printMediaMap, setPrintMediaMap] = useState<Record<string, string>>(
      {}
    );

    useEffect(() => {
      if (!printModalOpen || !item) return;
      let cancelled = false;
      const baseMap: Record<string, string> = {};
      for (const m of categoryMedia) {
        baseMap[m.relativePath] = m.objectUrl;
        baseMap[`./${m.relativePath}`] = m.objectUrl;
      }
      setPrintMediaMap(baseMap);

      void import('../lib/printRichRenderer')
        .then(({ extractMediaPathsFromContent }) => {
          if (cancelled) return;
          const refs = extractMediaPathsFromContent(item.body).filter((p) => {
            const clean = p.replace(/^\.\//, '');
            return (
              (p.startsWith('assets/') || p.startsWith('./assets/')) &&
              !baseMap[p] &&
              !baseMap[clean]
            );
          });
          if (refs.length === 0) return;

          return Promise.all(
            refs.map(async (refPath) => {
              const url = await resolveMediaUrl(item.categoryName, refPath);
              return { refPath, url };
            })
          ).then((resolved) => {
            if (cancelled) return;
            setPrintMediaMap((prev) => {
              const next = { ...prev };
              for (const { refPath, url } of resolved) {
                if (url) {
                  next[refPath] = url;
                  next[refPath.replace(/^\.\//, '')] = url;
                }
              }
              return next;
            });
          });
        })
        .catch(() => {
          // Ignore print media preload error
        });

      return () => {
        cancelled = true;
      };
    }, [printModalOpen, item, categoryMedia, resolveMediaUrl]);

    useEffect(() => {
      if (!markMenuOpen) return;
      const handleOutside = (e: MouseEvent) => {
        if (
          markMenuRef.current &&
          !markMenuRef.current.contains(e.target as Node)
        ) {
          setMarkMenuOpen(false);
        }
      };
      window.addEventListener('mousedown', handleOutside);
      return () => window.removeEventListener('mousedown', handleOutside);
    }, [markMenuOpen]);

    useEffect(() => {
      if (!item) {
        historyRef.current = { itemId: null, stack: [], index: -1 };
        onHistoryChange(false, false);
        return;
      }
      const prevItemId = historyRef.current.itemId;
      if (prevItemId !== item.id) {
        const isRenamedSameNote = Boolean(
          lastRenamedIdPair &&
            prevItemId === lastRenamedIdPair.from &&
            item.id === lastRenamedIdPair.to
        );
        if (isRenamedSameNote) {
          historyRef.current.itemId = item.id;
        } else {
          historyRef.current = {
            itemId: item.id,
            stack: [{ body: item.body, marks: visualMarksRef.current }],
            index: 0,
          };
          searchCursorRef.current = 0;
          activeBodyRangeRef.current = null;
          pendingPanelHitIdxRef.current = null;
          setMarkMenuOpen(false);
          setConfirmDeleteMediaPath(null);
          setSelectionInfo({
            hasSelection: false,
            activeBold: false,
            activeLarge: false,
          });
          setMdSelectionInfo({
            hasSelection: false,
            activeBold: false,
            activeBlockType: null,
          });
          onHistoryChange(false, false);
        }
      }
    }, [item?.id, item?.categoryName, item?.body, onHistoryChange, lastRenamedIdPair]);

    const pushHistoryAndApply = (
      nextBody: string,
      explicitMarks?: VisualTextMark[]
    ) => {
      if (!item) return;
      const nextMarks =
        explicitMarks ??
        shiftVisualMarksForEdit(visualMarksRef.current, item.body, nextBody);

      const h = historyRef.current;
      const top = h.stack[h.index];
      const bodyChanged = !top || top.body !== nextBody;
      const marksChanged =
        !top || JSON.stringify(top.marks) !== JSON.stringify(nextMarks);

      if (bodyChanged || marksChanged) {
        const sliced = h.stack.slice(0, h.index + 1);
        sliced.push({ body: nextBody, marks: nextMarks });
        if (sliced.length > 80) sliced.shift();
        h.stack = sliced;
        h.index = sliced.length - 1;
        onHistoryChange(h.index > 0, h.index < h.stack.length - 1);
      }

      if (nextBody !== item.body) {
        onUpdateDraft({ body: nextBody });
      }
      if (JSON.stringify(nextMarks) !== JSON.stringify(visualMarksRef.current)) {
        onUpdateVisualMarks(item, nextMarks);
      }
    };

    const insertAtCursor = (snippet: string, selectOffset = 0) => {
      if (!item) return;
      if (isMdVisualMode && mdEditorRef.current) {
        mdEditorRef.current.insertMarkdown(snippet);
        return;
      }
      const el = bodyEditorRef.current;
      if (!el) {
        pushHistoryAndApply(item.body ? `${item.body}\n${snippet}` : snippet);
        return;
      }
      const { start, end } = el.getSelection();
      const before = item.body.slice(0, start);
      const after = item.body.slice(end);
      const nextBody = `${before}${snippet}${after}`;
      const pos = start + snippet.length - selectOffset;
      el.setSelection(pos, pos, true);
      pushHistoryAndApply(nextBody);
    };

    const performUndo = () => {
      if (!item) return;
      const h = historyRef.current;
      if (h.index <= 0) return;
      h.index -= 1;
      const restored = h.stack[h.index];
      onHistoryChange(h.index > 0, h.index < h.stack.length - 1);
      if (restored.body !== item.body) {
        onUpdateDraft({ body: restored.body });
      }
      onUpdateVisualMarks(item, restored.marks);
      onStatusNotify('UNDO');
    };

    const performRedo = () => {
      if (!item) return;
      const h = historyRef.current;
      if (h.index >= h.stack.length - 1) return;
      h.index += 1;
      const restored = h.stack[h.index];
      onHistoryChange(h.index > 0, h.index < h.stack.length - 1);
      if (restored.body !== item.body) {
        onUpdateDraft({ body: restored.body });
      }
      onUpdateVisualMarks(item, restored.marks);
      onStatusNotify('REDO');
    };

    const stopAllSpeech = useCallback(() => {
      speechGenRef.current += 1;
      if (mixedBatchCancelRef.current) {
        const cancel = mixedBatchCancelRef.current;
        mixedBatchCancelRef.current = null;
        cancel();
      }
      stopLocalEdgeTts();
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
      isSpeakingRef.current = false;
      isPausedRef.current = false;
      voiceSwitchedWhilePausedRef.current = false;
      setSpeechState('idle');
      setSpeechTocId(null);
    }, []);

    const resolveRoleSpeechConfig = useCallback((role: TtsRole) => {
      const curSettings = settingsRef.current;
      const voices = ttsVoicesRef.current;
      const defaultVoiceId = activeVoiceIdRef.current;

      let chosenId = defaultVoiceId;
      if (isAiArchiveRef.current && (curSettings.archiveDualVoice ?? true)) {
        if (role === 'user' && curSettings.archiveUserVoice) {
          chosenId = curSettings.archiveUserVoice;
        } else if (role === 'ai' && curSettings.archiveAiVoice) {
          chosenId = curSettings.archiveAiVoice;
        }
      }

      let voiceOpt = voices.find((v) => v.id === chosenId);
      if (!voiceOpt && !isLocalEdgeVoiceId(chosenId)) {
        chosenId = defaultVoiceId;
        voiceOpt = voices.find((v) => v.id === chosenId);
      }

      const params = resolveVoiceParams(
        chosenId,
        curSettings.voiceRates,
        curSettings.voicePitches,
        curSettings.voiceVolumes,
        voiceOpt?.label
      );

      return { voiceId: chosenId, voiceOpt, params };
    }, []);

    const speakFromOffset = useCallback(
      async (
        offset: number,
        explicitText?: string,
        explicitSpans?: ReadableDomSpan[]
      ) => {
        if (explicitText !== undefined) {
          activeTextRef.current = explicitText;
          activeSpansRef.current =
            explicitSpans && explicitSpans.length > 0
              ? explicitSpans
              : [
                  {
                    role: 'default',
                    startOffset: 0,
                    endOffset: explicitText.length,
                  },
                ];
        }
        const fullText = activeTextRef.current;
        if (!fullText || offset >= fullText.length) {
          stopAllSpeech();
          return;
        }
        const spans =
          activeSpansRef.current.length > 0
            ? activeSpansRef.current
            : [
                {
                  role: 'default' as const,
                  startOffset: 0,
                  endOffset: fullText.length,
                },
              ];

        interface PlayableSegment {
          text: string;
          baseOffset: number;
          voiceId: string;
          voiceOpt?: TtsVoiceOption;
          params: VoiceParameters;
        }

        const resolvedSegments: PlayableSegment[] = [];
        for (const sp of spans) {
          if (sp.endOffset <= offset) continue;
          const segStart = Math.max(sp.startOffset, offset);
          const segEnd = sp.endOffset;
          const segText = fullText.slice(segStart, segEnd);
          if (!segText.trim()) continue;
          const cfg = resolveRoleSpeechConfig(sp.role);
          resolvedSegments.push({
            text: segText,
            baseOffset: segStart,
            voiceId: cfg.voiceId,
            voiceOpt: cfg.voiceOpt,
            params: cfg.params,
          });
        }

        if (resolvedSegments.length === 0) {
          stopAllSpeech();
          return;
        }

        speechGenRef.current += 1;
        const myGen = speechGenRef.current;
        if (mixedBatchCancelRef.current) {
          const cancel = mixedBatchCancelRef.current;
          mixedBatchCancelRef.current = null;
          cancel();
        }
        stopLocalEdgeTts();
        if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
          window.speechSynthesis.cancel();
        }

        resumeOffsetRef.current = offset;
        currentSegmentVoiceIdRef.current = resolvedSegments[0].voiceId;
        isSpeakingRef.current = true;
        isPausedRef.current = false;
        voiceSwitchedWhilePausedRef.current = false;
        setSpeechState('playing');

        const resolveLiveVolume = (voiceId: string, fallbackVol: number) => {
          const liveVal = settingsRef.current.voiceVolumes?.[voiceId];
          return typeof liveVal === 'number' ? liveVal : fallbackVol;
        };

        const runBrowserSegment = (seg: PlayableSegment): Promise<boolean> => {
          return new Promise((resolve) => {
            if (
              speechGenRef.current !== myGen ||
              typeof window === 'undefined' ||
              !('speechSynthesis' in window)
            ) {
              resolve(false);
              return;
            }
            const chunks = splitTextChunksWithOffsets(seg.text);
            if (chunks.length === 0) {
              resolve(true);
              return;
            }

            currentSegmentVoiceIdRef.current = seg.voiceId;

            const speakChunkAt = (idx: number) => {
              if (speechGenRef.current !== myGen) {
                resolve(false);
                return;
              }
              if (idx >= chunks.length) {
                resolve(true);
                return;
              }

              const chunk = chunks[idx];
              const utter = new SpeechSynthesisUtterance(chunk.text);
              const browserVoices = window.speechSynthesis.getVoices();
              const matched = browserVoices.find(
                (v) =>
                  `browser:${v.voiceURI || v.name}` === seg.voiceId ||
                  v.name === seg.voiceOpt?.voiceName
              );
              if (matched) {
                utter.voice = matched;
              }
              utter.lang = matched?.lang || 'ja-JP';
              utter.rate = seg.params.rate;
              utter.pitch = seg.params.pitch;
              utter.volume = seg.params.volume;

              utter.onstart = () => {
                if (speechGenRef.current !== myGen) return;
                currentSegmentVoiceIdRef.current = seg.voiceId;
                resumeOffsetRef.current = seg.baseOffset + chunk.startOffset;
              };
              utter.onboundary = (ev) => {
                if (speechGenRef.current !== myGen) return;
                const charIdx = typeof ev.charIndex === 'number' ? ev.charIndex : 0;
                resumeOffsetRef.current =
                  seg.baseOffset + chunk.startOffset + charIdx;
              };
              utter.onend = () => {
                if (speechGenRef.current !== myGen) {
                  resolve(false);
                  return;
                }
                resumeOffsetRef.current = seg.baseOffset + chunk.endOffset;
                speakChunkAt(idx + 1);
              };
              utter.onerror = () => {
                if (speechGenRef.current !== myGen) {
                  resolve(false);
                  return;
                }
                resolve(false);
              };

              window.speechSynthesis.speak(utter);
            };

            speakChunkAt(0);
          });
        };

        const runLocalEdgeBatch = (batch: PlayableSegment[]): Promise<boolean> => {
          return new Promise((resolve) => {
            if (speechGenRef.current !== myGen) {
              resolve(false);
              return;
            }
            let settled = false;
            const finish = (ok: boolean) => {
              if (settled) return;
              settled = true;
              if (mixedBatchCancelRef.current === cancelCurrent) {
                mixedBatchCancelRef.current = null;
              }
              resolve(ok);
            };
            const cancelCurrent = () => finish(false);
            mixedBatchCancelRef.current = cancelCurrent;

            const inputs: LocalEdgeTtsSegmentInput[] = batch.map((seg) => ({
              text: seg.text,
              voiceId: seg.voiceId,
              speed: seg.params.rate,
              pitch: seg.params.pitch,
              volume: seg.params.volume,
              baseOffset: seg.baseOffset,
            }));

            void playLocalEdgeTtsSegments({
              segments: inputs,
              resolveVolume: resolveLiveVolume,
              onChunkStart: (startOff, _endOff, segVoiceId) => {
                if (speechGenRef.current !== myGen) return;
                resumeOffsetRef.current = startOff;
                currentSegmentVoiceIdRef.current = segVoiceId;
              },
              onChunkEnd: (endOff) => {
                if (speechGenRef.current !== myGen) return;
                resumeOffsetRef.current = endOff;
              },
              onComplete: () => {
                finish(speechGenRef.current === myGen);
              },
              onError: () => {
                if (speechGenRef.current === myGen) {
                  onStatusNotify(dict.speechLocalUnreachableNotice);
                  void onCheckLocalEdge?.();
                }
                finish(false);
              },
            });
          });
        };

        // Group contiguous Local Edge-TTS segments into a single prefetch queue
        let idx = 0;
        while (idx < resolvedSegments.length) {
          if (speechGenRef.current !== myGen) return;
          const first = resolvedSegments[idx];
          if (isLocalEdgeVoiceId(first.voiceId)) {
            const batch: PlayableSegment[] = [];
            while (
              idx < resolvedSegments.length &&
              isLocalEdgeVoiceId(resolvedSegments[idx].voiceId)
            ) {
              batch.push(resolvedSegments[idx]);
              idx += 1;
            }
            const ok = await runLocalEdgeBatch(batch);
            if (!ok || speechGenRef.current !== myGen) {
              if (speechGenRef.current === myGen) {
                isSpeakingRef.current = false;
                isPausedRef.current = false;
                setSpeechState('idle');
                setSpeechTocId(null);
              }
              return;
            }
          } else {
            const ok = await runBrowserSegment(first);
            idx += 1;
            if (!ok || speechGenRef.current !== myGen) {
              if (speechGenRef.current === myGen) {
                isSpeakingRef.current = false;
                isPausedRef.current = false;
                setSpeechState('idle');
                setSpeechTocId(null);
              }
              return;
            }
          }
        }

        if (speechGenRef.current === myGen) {
          isSpeakingRef.current = false;
          isPausedRef.current = false;
          resumeOffsetRef.current = 0;
          setSpeechState('idle');
          setSpeechTocId(null);
        }
      },
      [
        dict.speechLocalUnreachableNotice,
        onCheckLocalEdge,
        onStatusNotify,
        resolveRoleSpeechConfig,
        stopAllSpeech,
      ]
    );

    const togglePauseSpeech = useCallback(async () => {
      if (!isSpeakingRef.current) return;
      const segVoiceId = currentSegmentVoiceIdRef.current;

      if (isPausedRef.current) {
        if (
          voiceSwitchedWhilePausedRef.current ||
          !isLocalEdgeVoiceId(segVoiceId)
        ) {
          await speakFromOffset(resumeOffsetRef.current);
        } else {
          await resumeLocalEdgeTts();
          if (!isSpeakingRef.current) return;
          isPausedRef.current = false;
          setSpeechState('playing');
        }
      } else {
        if (isLocalEdgeVoiceId(segVoiceId)) {
          await pauseLocalEdgeTts();
          if (!isSpeakingRef.current) return;
          isPausedRef.current = true;
          setSpeechState('paused');
        } else {
          speechGenRef.current += 1;
          if (mixedBatchCancelRef.current) {
            const cancel = mixedBatchCancelRef.current;
            mixedBatchCancelRef.current = null;
            cancel();
          }
          if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
            window.speechSynthesis.cancel();
          }
          isSpeakingRef.current = true;
          isPausedRef.current = true;
          setSpeechState('paused');
        }
      }
    }, [speakFromOffset]);

    // Relay playback cleanly if voice or role-voice settings change mid-speech
    const voiceConfigSignature = `${activeVoiceId}|${settings.archiveDualVoice ?? true}|${settings.archiveUserVoice ?? ''}|${settings.archiveAiVoice ?? ''}`;
    const prevVoiceConfigSigRef = useRef(voiceConfigSignature);
    useEffect(() => {
      if (prevVoiceConfigSigRef.current === voiceConfigSignature) return;
      prevVoiceConfigSigRef.current = voiceConfigSignature;
      if (isSpeakingRef.current && !isPausedRef.current) {
        void speakFromOffset(resumeOffsetRef.current);
      } else if (isSpeakingRef.current && isPausedRef.current) {
        voiceSwitchedWhilePausedRef.current = true;
        speechGenRef.current += 1;
        if (mixedBatchCancelRef.current) {
          const cancel = mixedBatchCancelRef.current;
          mixedBatchCancelRef.current = null;
          cancel();
        }
        stopLocalEdgeTts();
        if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
          window.speechSynthesis.cancel();
        }
      }
    }, [voiceConfigSignature, speakFromOffset]);

    // Real-time volume update during Local Edge-TTS playback
    useEffect(() => {
      if (!isSpeakingRef.current) return;
      const segVoiceId = currentSegmentVoiceIdRef.current;
      if (!isLocalEdgeVoiceId(segVoiceId)) return;
      const opt = ttsVoices.find((v) => v.id === segVoiceId);
      const params = resolveVoiceParams(
        segVoiceId,
        settings.voiceRates,
        settings.voicePitches,
        settings.voiceVolumes,
        opt?.label
      );
      updateLocalEdgeTtsVolume(params.volume);
    }, [
      activeVoiceId,
      settings.voiceRates,
      settings.voicePitches,
      settings.voiceVolumes,
      ttsVoices,
    ]);

    // Stop speech when switching notes, entering edit-only mode, or unmounting
    useEffect(() => {
      stopAllSpeech();
      resumeOffsetRef.current = 0;
      activeTextRef.current = '';
      activeSpansRef.current = [];
    }, [item?.id, stopAllSpeech]);

    useEffect(() => {
      if (prevViewModeRef.current !== 'edit' && viewMode === 'edit') {
        stopAllSpeech();
      }
      prevViewModeRef.current = viewMode;
    }, [viewMode, stopAllSpeech]);

    useEffect(() => {
      return () => {
        stopAllSpeech();
      };
    }, [stopAllSpeech]);

    // Spacebar pause / resume when not typing in inputs/editor
    useEffect(() => {
      const handleKeyDown = (e: KeyboardEvent) => {
        if (e.code !== 'Space' && e.key !== ' ') return;
        if (!isSpeakingRef.current) return;
        const active = document.activeElement as HTMLElement | null;
        if (active) {
          const tag = active.tagName;
          if (
            tag === 'INPUT' ||
            tag === 'TEXTAREA' ||
            tag === 'SELECT' ||
            active.isContentEditable
          ) {
            return;
          }
        }
        if (document.querySelector('[role="dialog"]')) return;
        e.preventDefault();
        void togglePauseSpeech();
      };
      window.addEventListener('keydown', handleKeyDown, { capture: true });
      return () =>
        window.removeEventListener('keydown', handleKeyDown, { capture: true });
    }, [togglePauseSpeech]);

    useImperativeHandle(ref, () => ({
      insertDivider(divider: string) {
        insertAtCursor(divider);
        onStatusNotify('DIVIDER INSERTED');
      },

      transformText(mode: 'case' | 'width' | 'kana') {
        if (!item) return;
        const fn =
          mode === 'case'
            ? toggleCase
            : mode === 'width'
            ? toggleHalfFullWidth
            : toggleHiraganaKatakana;

        if (isMdVisualMode && mdEditorRef.current?.hasTextSelection()) {
          mdEditorRef.current.transformSelection(fn);
          onStatusNotify(`TRANSFORM: ${mode.toUpperCase()}`);
          return;
        }

        const el = bodyEditorRef.current;
        const sel = el?.getSelection();
        if (el && sel && sel.start !== sel.end) {
          const { start, end } = sel;
          const selected = item.body.slice(start, end);
          const converted = fn(selected);
          const next =
            item.body.slice(0, start) + converted + item.body.slice(end);
          el.setSelection(start, start + converted.length, true);
          pushHistoryAndApply(next);
        } else {
          pushHistoryAndApply(fn(item.body));
        }
        onStatusNotify(`TRANSFORM: ${mode.toUpperCase()}`);
      },

      cleanText(
        mode: 'html' | 'md' | 'whitespace' | 'all' | 'chat' | 'to_md'
      ) {
        runCleanText(mode);
      },

      findNext(query: string, scope: FindReplaceScope = findScope): FindNextResult {
        if (!item || !query) {
          return { found: false, index: 0, total: 0 };
        }
        if (scope === 'selection') {
          if (viewMode === 'preview') {
            return { found: false, index: 0, total: 0 };
          }
          if (isMdVisualMode) {
            const res =
              mdEditorRef.current?.findNextInSelection(query) ?? {
                found: false,
                index: 0,
                total: 0,
              };
            if (res.found) {
              onStatusNotify(
                `FIND (SEL): ${query} (${res.index + 1}/${res.total})`
              );
            }
            return res;
          }
          const sel = bodyEditorRef.current?.getSelection();
          if (!sel || sel.start >= sel.end) {
            return { found: false, index: 0, total: 0 };
          }
          const trimmed = query.trim();
          const effectiveQ = trimmed || query;
          const lowerQ = effectiveQ.toLowerCase();
          const sliceLower = item.body.slice(sel.start, sel.end).toLowerCase();
          const scopedRanges: Array<{ start: number; end: number }> = [];
          let from = 0;
          while (from <= sliceLower.length - lowerQ.length) {
            const foundAt = sliceLower.indexOf(lowerQ, from);
            if (foundAt === -1) break;
            scopedRanges.push({
              start: sel.start + foundAt,
              end: sel.start + foundAt + lowerQ.length,
            });
            from = foundAt + lowerQ.length;
          }
          if (scopedRanges.length === 0) {
            activeBodyRangeRef.current = null;
            searchCursorRef.current = sel.start;
            return { found: false, index: 0, total: 0 };
          }
          const cur = searchCursorRef.current;
          let matchIdx = scopedRanges.findIndex(
            (r) => r.start >= cur && r.start < sel.end
          );
          if (matchIdx === -1) matchIdx = 0;
          const target = scopedRanges[matchIdx];
          searchCursorRef.current = target.end;
          activeBodyRangeRef.current = {
            start: target.start,
            end: target.end,
            query,
          };

          const allRanges = findMatchRanges(item.body, query);
          const globalHitIdx = allRanges.findIndex(
            (r) => r.start === target.start
          );
          if (globalHitIdx !== -1) {
            const currentEffective =
              panelFindActive && panelFindQuery.trim()
                ? panelFindQuery.trim()
                : searchQuery.trim();
            const sameQueryAlreadyHighlighted =
              Boolean(trimmed) &&
              currentEffective.toLowerCase() === trimmed.toLowerCase();
            pendingPanelHitIdxRef.current = globalHitIdx;
            hitNavStateRef.current.activeIdx = globalHitIdx;
            setActiveHitIdx(globalHitIdx);
            if (sameQueryAlreadyHighlighted) {
              setHitNavNonce((n) => n + 1);
            }
          }

          onStatusNotify(
            `FIND (SEL): ${query} (${matchIdx + 1}/${scopedRanges.length})`
          );
          return {
            found: true,
            index: matchIdx,
            total: scopedRanges.length,
          };
        }

        const trimmed = query.trim();
        let ranges = findMatchRanges(item.body, query);
        if (ranges.length === 0 && !trimmed) {
          const lowerBody = item.body.toLowerCase();
          const lowerQ = query.toLowerCase();
          let from = 0;
          while (from <= lowerBody.length - lowerQ.length) {
            const foundAt = lowerBody.indexOf(lowerQ, from);
            if (foundAt === -1) break;
            ranges.push({ start: foundAt, end: foundAt + lowerQ.length });
            from = foundAt + lowerQ.length;
          }
        }
        if (ranges.length === 0) {
          activeBodyRangeRef.current = null;
          searchCursorRef.current = 0;
          return { found: false, index: 0, total: 0 };
        }

        const cur = searchCursorRef.current;
        let matchIdx = ranges.findIndex((r) => r.start >= cur);
        if (matchIdx === -1) {
          matchIdx = 0;
        }
        const target = ranges[matchIdx];
        searchCursorRef.current = target.end;
        activeBodyRangeRef.current = {
          start: target.start,
          end: target.end,
          query,
        };

        const currentEffective =
          panelFindActive && panelFindQuery.trim()
            ? panelFindQuery.trim()
            : searchQuery.trim();
        const sameQueryAlreadyHighlighted =
          Boolean(trimmed) &&
          currentEffective.toLowerCase() === trimmed.toLowerCase();

        pendingPanelHitIdxRef.current = matchIdx;
        hitNavStateRef.current.activeIdx = matchIdx;
        setActiveHitIdx(matchIdx);
        if (sameQueryAlreadyHighlighted) {
          setHitNavNonce((n) => n + 1);
        }

        onStatusNotify(`FIND: ${query} (${matchIdx + 1}/${ranges.length})`);
        return { found: true, index: matchIdx, total: ranges.length };
      },

      resetFindCursor() {
        searchCursorRef.current = 0;
        activeBodyRangeRef.current = null;
        pendingPanelHitIdxRef.current = null;
        mdEditorRef.current?.resetSelectionFindCursor();
      },

      replaceOne(
        findQuery: string,
        replaceWith: string,
        scope: FindReplaceScope = findScope
      ): boolean {
        if (!item || !findQuery) return false;
        if (scope === 'selection') {
          if (viewMode === 'preview') return false;
          if (isMdVisualMode) {
            const ok =
              mdEditorRef.current?.replaceOneInSelection(
                findQuery,
                replaceWith
              ) ?? false;
            if (ok) onStatusNotify('REPLACED: 1 (SELECTION)');
            return ok;
          }
          const el = bodyEditorRef.current;
          const sel = el?.getSelection();
          if (!el || !sel || sel.start >= sel.end) return false;
          const body = item.body;
          const trimmed = findQuery.trim();
          const lowerQuery = (trimmed || findQuery).toLowerCase();
          let replaceStart = -1;
          let replaceEnd = -1;

          if (
            activeBodyRangeRef.current &&
            (activeBodyRangeRef.current.query.trim() ||
              activeBodyRangeRef.current.query
            ).toLowerCase() === lowerQuery
          ) {
            const { start, end } = activeBodyRangeRef.current;
            if (
              start >= sel.start &&
              end <= sel.end &&
              body.slice(start, end).toLowerCase() === lowerQuery
            ) {
              replaceStart = start;
              replaceEnd = end;
            }
          }

          if (replaceStart === -1) {
            const sliceLower = body.slice(sel.start, sel.end).toLowerCase();
            const relFrom = Math.max(
              0,
              Math.min(sliceLower.length, searchCursorRef.current - sel.start)
            );
            let idx = sliceLower.indexOf(lowerQuery, relFrom);
            if (idx === -1) {
              idx = sliceLower.indexOf(lowerQuery, 0);
            }
            if (idx === -1) return false;
            replaceStart = sel.start + idx;
            replaceEnd = replaceStart + lowerQuery.length;
          }

          const next =
            body.slice(0, replaceStart) + replaceWith + body.slice(replaceEnd);
          const delta = replaceWith.length - (replaceEnd - replaceStart);
          const nextSelEnd = Math.max(sel.start, sel.end + delta);
          const afterCursor = replaceStart + replaceWith.length;
          searchCursorRef.current = afterCursor;
          activeBodyRangeRef.current = null;

          el.setSelection(sel.start, nextSelEnd, false, false);
          pushHistoryAndApply(next);

          const nextSliceLower = next.slice(sel.start, nextSelEnd).toLowerCase();
          const relAfter = Math.max(0, afterCursor - sel.start);
          let nextRel = nextSliceLower.indexOf(lowerQuery, relAfter);
          if (nextRel === -1) {
            nextRel = nextSliceLower.indexOf(lowerQuery, 0);
          }
          if (nextRel !== -1) {
            const nextAbsStart = sel.start + nextRel;
            const nextAbsEnd = nextAbsStart + lowerQuery.length;
            searchCursorRef.current = nextAbsEnd;
            activeBodyRangeRef.current = {
              start: nextAbsStart,
              end: nextAbsEnd,
              query: findQuery,
            };
            const allNextRanges = findMatchRanges(next, findQuery);
            const gIdx = allNextRanges.findIndex(
              (r) => r.start === nextAbsStart
            );
            if (gIdx !== -1) {
              pendingPanelHitIdxRef.current = gIdx;
              hitNavStateRef.current.activeIdx = gIdx;
              setActiveHitIdx(gIdx);
              setHitNavNonce((n) => n + 1);
            }
          } else {
            searchCursorRef.current = sel.start;
            pendingPanelHitIdxRef.current = null;
          }

          onStatusNotify('REPLACED: 1 (SELECTION)');
          return true;
        }

        const el = bodyEditorRef.current;
        const body = item.body;
        const trimmed = findQuery.trim();
        const lowerQuery = (trimmed || findQuery).toLowerCase();

        let replaceStart = -1;
        let replaceEnd = -1;

        const sel = el?.getSelection();
        if (el && sel && sel.start !== sel.end) {
          const selected = body.slice(sel.start, sel.end);
          if (selected.toLowerCase() === lowerQuery) {
            replaceStart = sel.start;
            replaceEnd = sel.end;
          }
        }

        if (
          replaceStart === -1 &&
          activeBodyRangeRef.current &&
          (activeBodyRangeRef.current.query.trim() ||
            activeBodyRangeRef.current.query
          ).toLowerCase() === lowerQuery
        ) {
          const { start, end } = activeBodyRangeRef.current;
          if (body.slice(start, end).toLowerCase() === lowerQuery) {
            replaceStart = start;
            replaceEnd = end;
          }
        }

        if (replaceStart === -1) {
          const lowerBody = body.toLowerCase();
          let idx = lowerBody.indexOf(lowerQuery, searchCursorRef.current);
          if (idx === -1) {
            idx = lowerBody.indexOf(lowerQuery, 0);
          }
          if (idx === -1) return false;
          replaceStart = idx;
          replaceEnd = idx + lowerQuery.length;
        }

        const next =
          body.slice(0, replaceStart) + replaceWith + body.slice(replaceEnd);
        const afterCursor = replaceStart + replaceWith.length;
        searchCursorRef.current = afterCursor;
        activeBodyRangeRef.current = null;

        pushHistoryAndApply(next);

        const nextRanges = findMatchRanges(next, findQuery);
        if (nextRanges.length > 0) {
          let nextIdx = nextRanges.findIndex((r) => r.start >= afterCursor);
          if (nextIdx === -1) nextIdx = 0;
          const nextTarget = nextRanges[nextIdx];
          searchCursorRef.current = nextTarget.end;
          activeBodyRangeRef.current = {
            start: nextTarget.start,
            end: nextTarget.end,
            query: findQuery,
          };
          pendingPanelHitIdxRef.current = nextIdx;
          hitNavStateRef.current.activeIdx = nextIdx;
          setActiveHitIdx(nextIdx);
          setHitNavNonce((n) => n + 1);
        } else {
          searchCursorRef.current = 0;
          pendingPanelHitIdxRef.current = null;
        }

        onStatusNotify('REPLACED: 1');
        return true;
      },

      replaceAll(
        findQuery: string,
        replaceWith: string,
        scope: FindReplaceScope = findScope
      ): number {
        if (!item || !findQuery) return 0;
        if (scope === 'selection') {
          if (viewMode === 'preview') return 0;
          if (isMdVisualMode) {
            const count =
              mdEditorRef.current?.replaceAllInSelection(
                findQuery,
                replaceWith
              ) ?? 0;
            if (count > 0) {
              onStatusNotify(`REPLACED: ${count} (SELECTION)`);
            }
            return count;
          }
          const el = bodyEditorRef.current;
          const sel = el?.getSelection();
          if (!el || !sel || sel.start >= sel.end) return 0;
          const selected = item.body.slice(sel.start, sel.end);
          const escaped = findQuery.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
          const regex = new RegExp(escaped, 'gi');
          const matches = selected.match(regex);
          const count = matches ? matches.length : 0;
          if (count === 0) return 0;
          const replacedSlice = selected.replace(regex, () => replaceWith);
          const next =
            item.body.slice(0, sel.start) +
            replacedSlice +
            item.body.slice(sel.end);
          el.setSelection(sel.start, sel.start + replacedSlice.length, false, false);
          searchCursorRef.current = sel.start;
          activeBodyRangeRef.current = null;
          pendingPanelHitIdxRef.current = null;
          pushHistoryAndApply(next);
          onStatusNotify(`REPLACED: ${count} (SELECTION)`);
          return count;
        }

        const escaped = findQuery.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const regex = new RegExp(escaped, 'gi');
        const matches = item.body.match(regex);
        const count = matches ? matches.length : 0;
        if (count === 0) return 0;
        const next = item.body.replace(regex, () => replaceWith);
        searchCursorRef.current = 0;
        activeBodyRangeRef.current = null;
        pendingPanelHitIdxRef.current = null;
        pushHistoryAndApply(next);
        onStatusNotify(`REPLACED: ${count}`);
        return count;
      },

      undo() {
        performUndo();
      },

      redo() {
        performRedo();
      },

      stopSpeech() {
        stopAllSpeech();
      },

      focusBody() {
        if (isMdVisualMode && mdEditorRef.current) {
          mdEditorRef.current.focus();
        } else if (bodyEditorRef.current) {
          bodyEditorRef.current.focus();
        }
      },
    }));

    const hasFileTransfer = (e: React.DragEvent): boolean =>
      Array.from(e.dataTransfer.types || []).includes('Files');

    const inferDragMode = (
      e: React.DragEvent
    ): 'media' | 'text' | 'both' => {
      const items = Array.from(e.dataTransfer.items || []);
      let hasMedia = false;
      let hasText = false;
      let hasUnknown = false;
      for (const entry of items) {
        if (entry.kind !== 'file') continue;
        if (entry.type.startsWith('image/') || entry.type.startsWith('video/')) {
          hasMedia = true;
        } else if (
          entry.type.startsWith('text/') ||
          entry.type === 'application/json'
        ) {
          hasText = true;
        } else {
          hasUnknown = true;
        }
      }
      if (hasMedia && !hasText && !hasUnknown) return 'media';
      if (hasText && !hasMedia && !hasUnknown) return 'text';
      return 'both';
    };

    const [tocOpen, setTocOpen] = useState<boolean>(false);
    const [tocSide, setTocSide] = useState<'left' | 'right'>(() =>
      safeLocalStorageGet(TOC_SIDE_STORAGE_KEY) === 'right' ? 'right' : 'left'
    );
    const [tocDragWidth, setTocDragWidth] = useState<number | null>(null);
    const [isResizingToc, setIsResizingToc] = useState(false);
    const previewSplitContainerRef = useRef<HTMLDivElement | null>(null);
    const tocManualOverrideRef = useRef<{
      itemId: string | null;
      overridden: boolean;
    }>({
      itemId: null,
      overridden: false,
    });
    const [threadFilter, setThreadFilter] = useState('');
    const [collapsedTurns, setCollapsedTurns] = useState<Record<string, boolean>>({});
    const [activeTocId, setActiveTocId] = useState<string | null>(null);

    const effectiveTocWidth = Math.min(
      MAX_TOC_WIDTH,
      Math.max(
        MIN_TOC_WIDTH,
        Math.round(tocDragWidth ?? settings.tocWidth ?? DEFAULT_TOC_WIDTH)
      )
    );

    const toggleTocOpen = useCallback(() => {
      tocManualOverrideRef.current = {
        itemId: item?.id ?? null,
        overridden: true,
      };
      setTocOpen((prev) => !prev);
    }, [item?.id]);

    const handleCloseToc = useCallback(() => {
      tocManualOverrideRef.current = {
        itemId: item?.id ?? null,
        overridden: true,
      };
      setTocOpen(false);
    }, [item?.id]);

    const handleChangeTocSide = useCallback((nextSide: 'left' | 'right') => {
      setTocSide(nextSide);
      safeLocalStorageSet(TOC_SIDE_STORAGE_KEY, nextSide);
    }, []);

    const handleResetTocWidth = useCallback(() => {
      setTocDragWidth(null);
      onUpdateSettings({ tocWidth: DEFAULT_TOC_WIDTH });
    }, [onUpdateSettings]);

    const startTocResize = useCallback(
      (e: React.PointerEvent) => {
        e.preventDefault();
        const startX = e.clientX;
        const startWidth = effectiveTocWidth;
        const containerWidth =
          previewSplitContainerRef.current?.clientWidth ?? 800;
        let latestWidth = startWidth;
        setIsResizingToc(true);
        document.body.style.cursor = 'col-resize';
        document.body.style.userSelect = 'none';

        const onMove = (ev: PointerEvent) => {
          const rawDelta = ev.clientX - startX;
          const signedDelta = tocSide === 'left' ? rawDelta : -rawDelta;
          const proposed = startWidth + signedDelta;
          const maxByPreview = Math.max(
            MIN_TOC_WIDTH,
            Math.min(MAX_TOC_WIDTH, containerWidth - 220)
          );
          const hardMax =
            proposed > startWidth
              ? Math.max(startWidth, maxByPreview)
              : MAX_TOC_WIDTH;
          const nextVal = Math.round(
            Math.min(hardMax, Math.max(MIN_TOC_WIDTH, proposed))
          );
          latestWidth = nextVal;
          setTocDragWidth(nextVal);
        };

        const onUp = () => {
          document.body.style.cursor = '';
          document.body.style.userSelect = '';
          setIsResizingToc(false);
          setTocDragWidth(null);
          window.removeEventListener('pointermove', onMove);
          window.removeEventListener('pointerup', onUp);
          window.removeEventListener('pointercancel', onUp);
          if (latestWidth !== startWidth) {
            onUpdateSettings({ tocWidth: latestWidth });
          }
        };

        window.addEventListener('pointermove', onMove);
        window.addEventListener('pointerup', onUp);
        window.addEventListener('pointercancel', onUp);
      },
      [effectiveTocWidth, onUpdateSettings, tocSide]
    );

    const [isEditingCanvasTitle, setIsEditingCanvasTitle] = useState(false);

    useEffect(() => {
      setIsEditingCanvasTitle(false);
      setThreadFilter('');
      setCollapsedTurns({});
      setActiveTocId(null);
    }, [item?.id]);

    const archiveDoc = useMemo(() => {
      if (!item || !isAiSearchArchiveHtml(item.body)) return null;
      return parseAiSearchArchive(item.body);
    }, [item?.body]);

    const isAiArchive = Boolean(archiveDoc);
    isAiArchiveRef.current = isAiArchive;
    const writingDirection = settings.writingDirection ?? 'horizontal';
    const isVertical = writingDirection === 'vertical';
    const isHtmlPreviewForItem = Boolean(
      item &&
        !isAiArchive &&
        (item.extension === 'html' ||
          ((item.extension === 'txt' || item.extension === 'md') &&
            looksLikeHtmlContent(item.body)))
    );

    const isTxtAsMarkdown = Boolean(
      item &&
        item.extension === 'txt' &&
        !isHtmlPreviewForItem &&
        !isAiArchive &&
        visualMarks.length === 0 &&
        looksLikeMarkdownText(item.body)
    );

    const suppressMdDuplicateTitle = Boolean(
      item &&
        (viewMode === 'preview' || (viewMode === 'split' && isMdVisualMode)) &&
        !isVertical &&
        item.extension === 'md'
    );

    const markdownHeadings = useMemo(() => {
      if (
        !item ||
        (item.extension !== 'md' && !isTxtAsMarkdown) ||
        isHtmlPreviewForItem ||
        isAiArchive
      ) {
        return [];
      }
      return extractMarkdownHeadings(item.body, {
        suppressDuplicateTitle: suppressMdDuplicateTitle,
        documentTitle: item.title,
      });
    }, [
      item,
      isTxtAsMarkdown,
      isHtmlPreviewForItem,
      isAiArchive,
      suppressMdDuplicateTitle,
    ]);

    const hasTocItems = Boolean(
      (archiveDoc && archiveDoc.turns.length > 0) ||
        (!isHtmlPreviewForItem &&
          (item?.extension === 'md' || isTxtAsMarkdown) &&
          markdownHeadings.length > 0)
    );

    useLayoutEffect(() => {
      const currentId = item?.id ?? null;
      if (tocManualOverrideRef.current.itemId !== currentId) {
        tocManualOverrideRef.current = {
          itemId: currentId,
          overridden: false,
        };
        setTocOpen(hasTocItems);
        return;
      }
      if (!tocManualOverrideRef.current.overridden) {
        setTocOpen(hasTocItems);
      }
    }, [item?.id, hasTocItems]);

    const visibleArchiveTurns = useMemo(() => {
      if (!archiveDoc) return [];
      const q = threadFilter.trim().toLowerCase();
      if (!q) return archiveDoc.turns;
      return archiveDoc.turns.filter((t) => t.searchText.includes(q));
    }, [archiveDoc, threadFilter]);

    const allTurnsCollapsed =
      visibleArchiveTurns.length > 0 &&
      visibleArchiveTurns.every((t) => Boolean(collapsedTurns[t.id]));

    const handleToggleAllTurns = useCallback(() => {
      if (visibleArchiveTurns.length === 0) return;
      const nextCollapsed = !allTurnsCollapsed;
      setCollapsedTurns((prev) => {
        const next = { ...prev };
        for (const t of visibleArchiveTurns) {
          next[t.id] = nextCollapsed;
        }
        return next;
      });
    }, [visibleArchiveTurns, allTurnsCollapsed]);

    const handleToggleSingleTurn = useCallback((turnId: string) => {
      setCollapsedTurns((prev) => ({
        ...prev,
        [turnId]: !prev[turnId],
      }));
    }, []);

    const scrollToElementInPreview = useCallback(
      (selector: string) => {
        const container = previewScrollRef.current;
        const contentRoot = previewContentRef.current;
        if (!container || !contentRoot) return;
        const targetEl = contentRoot.querySelector<HTMLElement>(selector);
        if (!targetEl) return;
        const containerRect = container.getBoundingClientRect();
        const targetRect = targetEl.getBoundingClientRect();
        if (isVertical && !isAiArchive && !isHtmlPreviewForItem) {
          const deltaX = targetRect.right - containerRect.right;
          container.scrollTo({
            left: container.scrollLeft + deltaX + 16,
            behavior: 'smooth',
          });
        } else {
          const nextTop =
            container.scrollTop + (targetRect.top - containerRect.top) - 12;
          container.scrollTo({
            top: Math.max(0, nextTop),
            behavior: 'smooth',
          });
        }
      },
      [isVertical, isAiArchive, isHtmlPreviewForItem]
    );

    const handleSelectArchiveTurn = useCallback(
      (turnId: string) => {
        setActiveTocId(turnId);
        const wasCollapsed = Boolean(collapsedTurns[turnId]);
        if (wasCollapsed) {
          setCollapsedTurns((prev) => ({ ...prev, [turnId]: false }));
          requestAnimationFrame(() => {
            requestAnimationFrame(() => {
              scrollToElementInPreview(`[data-archive-turn-id="${turnId}"]`);
            });
          });
        } else {
          scrollToElementInPreview(`[data-archive-turn-id="${turnId}"]`);
        }
      },
      [collapsedTurns, scrollToElementInPreview]
    );

    const handleDeleteArchiveTurns = (sourceIndices: number[]) => {
      if (!item || !archiveDoc) return;
      const nextHtml = deleteArchiveTurnsByIndices(item.body, sourceIndices);
      if (!nextHtml) {
        onStatusNotify(dict.tocMinOneTurnNotice);
        return;
      }
      pushHistoryAndApply(nextHtml);
      setCollapsedTurns({});
      const nextParsed = parseAiSearchArchive(nextHtml);
      setActiveTocId((prev) => {
        if (!nextParsed || nextParsed.turns.length === 0) return null;
        if (prev && nextParsed.turns.some((t) => t.id === prev)) return prev;
        return nextParsed.turns[0].id;
      });
      const deletedCount = new Set(sourceIndices).size;
      onStatusNotify(
        settings.lang === 'en'
          ? `DELETED ${deletedCount} TURN(S) — UNDO AVAILABLE`
          : `${deletedCount}件のターンを削除しました（「戻る」で元に戻せます）`
      );
    };

    const handleMoveArchiveTurn = (fromIndex: number, toIndex: number) => {
      if (!item || !archiveDoc) return;
      const nextHtml = moveArchiveTurnByIndex(item.body, fromIndex, toIndex);
      if (!nextHtml) return;
      pushHistoryAndApply(nextHtml);
      setCollapsedTurns({});
      const nextParsed = parseAiSearchArchive(nextHtml);
      const movedTurn = nextParsed?.turns[toIndex];
      if (movedTurn) {
        setActiveTocId(movedTurn.id);
      }
      onStatusNotify(
        settings.lang === 'en'
          ? `MOVED TURN #${fromIndex + 1} -> #${toIndex + 1}`
          : `ターン #${fromIndex + 1} を #${toIndex + 1} へ移動しました（「戻る」で元に戻せます）`
      );
    };

    const handleSelectMarkdownHeading = useCallback(
      (heading: MarkdownHeadingItem) => {
        setActiveTocId(heading.id);
        scrollToElementInPreview(`[data-md-heading-line="${heading.lineIndex}"]`);
      },
      [scrollToElementInPreview]
    );

    const startPlaybackFromTocTarget = useCallback(
      (tocId: string, selector: string, expandTurnId?: string) => {
        if (!item) return;
        setActiveTocId(tocId);
        setSpeechTocId(tocId);

        const runStart = () => {
          scrollToElementInPreview(selector);
          const container = previewContentRef.current;
          if (!isHtmlPreviewForItem && container) {
            const targetEl = container.querySelector(selector);
            if (targetEl) {
              const { fullText, spans, targetOffset } =
                collectReadableDomSegments(container, {
                  kind: 'element',
                  element: targetEl,
                });
              const startOff = targetOffset >= 0 ? targetOffset : 0;
              if (fullText.slice(startOff).trim().length > 0) {
                void speakFromOffset(startOff, fullText, spans);
                return;
              }
            }
          }

          if (archiveDoc) {
            const turnsToUse =
              visibleArchiveTurns.length > 0
                ? visibleArchiveTurns
                : archiveDoc.turns;
            const { fullText, spans, targetOffset } =
              buildArchiveReadableFromTurns(turnsToUse, expandTurnId);
            if (fullText.slice(targetOffset).trim().length > 0) {
              void speakFromOffset(targetOffset, fullText, spans);
              return;
            }
          }

          const readable = buildReadableTextFromItem(item.body, item.extension);
          if (readable.trim()) {
            void speakFromOffset(0, readable);
          }
        };

        if (expandTurnId && collapsedTurns[expandTurnId]) {
          setCollapsedTurns((prev) => ({ ...prev, [expandTurnId]: false }));
          requestAnimationFrame(() => {
            requestAnimationFrame(runStart);
          });
        } else {
          runStart();
        }
      },
      [
        item,
        isHtmlPreviewForItem,
        archiveDoc,
        visibleArchiveTurns,
        collapsedTurns,
        scrollToElementInPreview,
        speakFromOffset,
      ]
    );

    const handlePlayFromArchiveTurn = useCallback(
      (turnId: string) => {
        if (isSpeakingRef.current && speechTocIdRef.current === turnId) {
          void togglePauseSpeech();
          return;
        }
        startPlaybackFromTocTarget(
          turnId,
          `[data-archive-turn-id="${turnId}"]`,
          turnId
        );
      },
      [startPlaybackFromTocTarget, togglePauseSpeech]
    );

    const handlePlayFromMarkdownHeading = useCallback(
      (heading: MarkdownHeadingItem) => {
        if (isSpeakingRef.current && speechTocIdRef.current === heading.id) {
          void togglePauseSpeech();
          return;
        }
        startPlaybackFromTocTarget(
          heading.id,
          `[data-md-heading-line="${heading.lineIndex}"]`
        );
      },
      [startPlaybackFromTocTarget, togglePauseSpeech]
    );

    useLayoutEffect(() => {
      const el = previewScrollRef.current;
      if (!el) return;
      el.scrollTop = 0;
      el.scrollLeft = 0;
    }, [item?.id, isVertical, viewMode, isHtmlPreviewForItem, isAiArchive]);

    const {
      state: previewScrollState,
      jumpToStart: jumpPreviewToStart,
      jumpToEnd: jumpPreviewToEnd,
    } = useScrollEdgeState(
      previewScrollRef,
      isVertical && !isHtmlPreviewForItem && !isAiArchive,
      [
        item?.id,
        item?.body,
        viewMode,
        isHtmlPreviewForItem,
        isAiArchive,
        threadFilter,
        settings.fontSize,
        settings.fontWeight,
        settings.lineHeight,
        settings.fontFamily,
      ]
    );

    const effectiveHighlightQuery =
      panelFindActive && panelFindQuery.trim() ? panelFindQuery : searchQuery;
    const trimmedSearchQuery = effectiveHighlightQuery.trim();
    const [activeHitIdx, setActiveHitIdx] = useState(0);
    const [totalDomHits, setTotalDomHits] = useState(0);
    const hitNavStateRef = useRef<{
      itemId: string | null;
      query: string;
      viewMode: EditorViewMode;
      activeIdx: number;
      navNonce: number;
    }>({
      itemId: null,
      query: '',
      viewMode,
      activeIdx: 0,
      navNonce: 0,
    });
    const [hitNavNonce, setHitNavNonce] = useState(0);

    const syncSearchHits = useCallback(
      (shouldScroll: boolean, explicitIdx?: number) => {
        const clearActiveMarks = (root: HTMLElement | null) => {
          if (!root) return;
          root
            .querySelectorAll<HTMLElement>('[data-search-hit="true"][data-active-hit]')
            .forEach((el) => el.removeAttribute('data-active-hit'));
        };

        if (!trimmedSearchQuery || !item) {
          clearActiveMarks(previewContentRef.current);
          clearActiveMarks(editWrapperRef.current);
          setTotalDomHits(0);
          setActiveHitIdx(0);
          return;
        }

        clearActiveMarks(previewContentRef.current);
        clearActiveMarks(editWrapperRef.current);

        const previewHits =
          viewMode !== 'edit' && previewContentRef.current
            ? Array.from(
                previewContentRef.current.querySelectorAll<HTMLElement>(
                  '[data-search-hit="true"]'
                )
              )
            : [];
        const editHits =
          viewMode !== 'preview' && editWrapperRef.current
            ? Array.from(
                editWrapperRef.current.querySelectorAll<HTMLElement>(
                  '[data-search-hit="true"]'
                )
              )
            : [];

        const primaryHits =
          viewMode === 'edit' ? editHits : previewHits;

        setTotalDomHits(primaryHits.length);
        if (primaryHits.length === 0 && editHits.length === 0) {
          setActiveHitIdx(0);
          return;
        }

        const requestedIdx = explicitIdx ?? hitNavStateRef.current.activeIdx;
        const primaryCount =
          primaryHits.length > 0 ? primaryHits.length : editHits.length;
        const clampedIdx = Math.max(0, Math.min(primaryCount - 1, requestedIdx));
        hitNavStateRef.current.activeIdx = clampedIdx;
        setActiveHitIdx(clampedIdx);

        const activateEditHit = (idx: number) => {
          if (!editWrapperRef.current || editHits.length === 0) return;
          const byHitIndex = Array.from(
            editWrapperRef.current.querySelectorAll<HTMLElement>(
              `[data-search-hit="true"][data-hit-index="${idx}"]`
            )
          );
          const targets =
            byHitIndex.length > 0
              ? byHitIndex
              : [editHits[Math.min(idx, editHits.length - 1)]];
          targets.forEach((el) => {
            el.dataset.activeHit = 'true';
          });
          if (shouldScroll && targets[0]) {
            targets[0].scrollIntoView({
              block: 'center',
              inline: 'center',
              behavior: 'smooth',
            });
          }
        };

        const activatePreviewHit = (idx: number) => {
          if (previewHits.length === 0) return;
          const safeIdx =
            idx < previewHits.length ? idx : idx % previewHits.length;
          const targetEl = previewHits[safeIdx];
          targetEl.dataset.activeHit = 'true';
          if (shouldScroll) {
            targetEl.scrollIntoView({
              block: 'center',
              inline: 'center',
              behavior: 'smooth',
            });
          }
        };

        if (viewMode === 'edit') {
          activateEditHit(clampedIdx);
        } else if (viewMode === 'preview') {
          activatePreviewHit(clampedIdx);
        } else {
          activatePreviewHit(clampedIdx);
          activateEditHit(requestedIdx);
        }
      },
      [trimmedSearchQuery, item, viewMode]
    );

    useEffect(() => {
      const prev = hitNavStateRef.current;
      const curItemId = item?.id ?? null;
      const contextChanged =
        prev.itemId !== curItemId ||
        prev.query !== trimmedSearchQuery ||
        prev.viewMode !== viewMode;
      const explicitJump = prev.navNonce !== hitNavNonce;
      const pendingIdx = pendingPanelHitIdxRef.current;
      pendingPanelHitIdxRef.current = null;

      if (contextChanged) {
        const nextIdx = pendingIdx ?? 0;
        hitNavStateRef.current = {
          itemId: curItemId,
          query: trimmedSearchQuery,
          viewMode,
          activeIdx: nextIdx,
          navNonce: hitNavNonce,
        };
      } else if (explicitJump) {
        if (pendingIdx !== null) {
          hitNavStateRef.current.activeIdx = pendingIdx;
        }
        hitNavStateRef.current.navNonce = hitNavNonce;
      }

      const raf = requestAnimationFrame(() => {
        syncSearchHits(
          contextChanged || explicitJump,
          hitNavStateRef.current.activeIdx
        );
      });
      return () => cancelAnimationFrame(raf);
    }, [
      item?.id,
      item?.body,
      trimmedSearchQuery,
      viewMode,
      isHtmlPreviewForItem,
      threadFilter,
      collapsedTurns,
      hitNavNonce,
      syncSearchHits,
    ]);

    const jumpToSearchHit = (delta: number) => {
      if (totalDomHits <= 0) return;
      const next = (activeHitIdx + delta + totalDomHits) % totalDomHits;
      hitNavStateRef.current.activeIdx = next;
      setActiveHitIdx(next);
      setHitNavNonce((n) => n + 1);
    };

    if (!item) {
      return (
        <main
          className="relative flex flex-1 min-w-[560px] flex-col overflow-hidden bg-[var(--bg-app)]"
          onDragEnter={(e) => {
            if (!hasFileTransfer(e)) return;
            e.preventDefault();
            dragCounterRef.current += 1;
            setDragMode('text');
          }}
          onDragOver={(e) => {
            if (!hasFileTransfer(e)) return;
            e.preventDefault();
            e.dataTransfer.dropEffect = 'copy';
          }}
          onDragLeave={(e) => {
            if (!hasFileTransfer(e)) return;
            dragCounterRef.current = Math.max(0, dragCounterRef.current - 1);
            if (dragCounterRef.current === 0) setDragMode('none');
          }}
          onDrop={async (e) => {
            if (!hasFileTransfer(e)) return;
            e.preventDefault();
            e.stopPropagation();
            dragCounterRef.current = 0;
            setDragMode('none');
            const dropped = Array.from(e.dataTransfer.files || []);
            const textFiles = dropped.filter((f) => isSupportedTextFile(f));
            if (textFiles.length > 0) {
              await onImportTextFiles(textFiles);
            }
          }}
        >
          {dragMode !== 'none' && (
            <div className="pointer-events-none absolute inset-0 z-30 flex items-center justify-center border-2 border-dashed border-[var(--accent)] bg-[var(--bg-app)]/90">
              <div className="border border-[var(--border-strong)] bg-[var(--bg-panel)] px-6 py-4 text-center">
                <p className="text-sm font-semibold text-[var(--text-primary)]">
                  {dict.dropTextFilesTitle}
                </p>
                <p className="mt-1 text-xs text-[var(--text-secondary)]">
                  {dict.dropTextFilesHint}
                </p>
              </div>
            </div>
          )}
          <div className="flex flex-1 flex-col items-center justify-center px-8 text-center">
            {!isLoadingWorkspace && (
              <div className="max-w-md border border-[var(--border-strong)] bg-[var(--bg-panel)] p-8">
                <h2 className="mb-2 text-base font-semibold text-[var(--text-primary)]">
                  {dict.emptyTitle}
                </h2>
                <p className="mb-6 text-xs leading-relaxed text-[var(--text-secondary)]">
                  {dict.emptyDesc}
                </p>
                <div className="flex flex-wrap items-center justify-center gap-3">
                  <button
                    type="button"
                    onClick={onOpenFolder}
                    className="flex items-center gap-2 border border-[var(--border-main)] bg-[var(--bg-surface)] px-4 py-2 text-xs font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--bg-elevated)] whitespace-nowrap"
                  >
                    <FolderOpen className="h-3.5 w-3.5 text-[var(--accent)]" />
                    {dict.openFolder}
                  </button>
                  {hasCategory && (
                    <button
                      type="button"
                      onClick={onCreateNewItem}
                      className="flex items-center gap-2 bg-[var(--btn-primary-bg)] px-4 py-2 text-xs font-semibold text-[var(--btn-primary-text)] transition-colors hover:bg-[var(--btn-primary-hover)] whitespace-nowrap"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      {dict.createNewIdea}
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Bottom Action Bar even in empty state for OPEN */}
          <div className="no-print grid grid-cols-6 gap-2 border-t border-[var(--border-strong)] bg-[var(--bg-panel)] px-3 py-2">
            <button
              type="button"
              disabled
              className="flex items-center justify-center gap-1.5 border border-[var(--border-main)] bg-[var(--bg-surface)] py-2 font-mono-tabular text-[11px] font-semibold text-[var(--text-muted)] opacity-40"
            >
              <Copy className="h-3.5 w-3.5" />
              <span>{dict.bottomCopy}</span>
            </button>
            <button
              type="button"
              disabled
              className="flex items-center justify-center gap-1.5 border border-[var(--border-main)] bg-[var(--bg-surface)] py-2 font-mono-tabular text-[11px] font-semibold text-[var(--text-muted)] opacity-40"
            >
              <Eraser className="h-3.5 w-3.5" />
              <span>{dict.bottomClear}</span>
            </button>
            <button
              type="button"
              disabled
              className="flex items-center justify-center gap-1.5 border border-[var(--border-main)] bg-[var(--bg-surface)] py-2 font-mono-tabular text-[11px] font-semibold text-[var(--text-muted)] opacity-40"
            >
              <Printer className="h-3.5 w-3.5" />
              <span>{dict.bottomPrint}</span>
            </button>
            <button
              type="button"
              onClick={onOpenStandaloneFile}
              className="flex items-center justify-center gap-1.5 border border-[var(--border-main)] bg-[var(--bg-surface)] py-2 font-mono-tabular text-[11px] font-semibold text-[var(--text-primary)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-elevated)]"
            >
              <Upload className="h-3.5 w-3.5" />
              <span>{dict.bottomOpen}</span>
            </button>
            <button
              type="button"
              disabled
              className="flex items-center justify-center gap-1.5 border border-[var(--border-main)] bg-[var(--bg-surface)] py-2 font-mono-tabular text-[11px] font-semibold text-[var(--text-muted)] opacity-40"
            >
              <Save className="h-3.5 w-3.5" />
              <span>{dict.bottomOverwrite}</span>
            </button>
            <button
              type="button"
              disabled
              className="flex items-center justify-center gap-1.5 border border-[var(--border-main)] bg-[var(--bg-surface)] py-2 font-mono-tabular text-[11px] font-semibold text-[var(--text-muted)] opacity-40"
            >
              <FolderOpen className="h-3.5 w-3.5" />
              <span>{dict.bottomSaveAs}</span>
            </button>
          </div>
        </main>
      );
    }

    const handleCopy = async () => {
      try {
        await navigator.clipboard.writeText(item.body);
        setCopied(true);
        onStatusNotify('COPIED TO CLIPBOARD');
        setTimeout(() => setCopied(false), 1800);
      } catch {
        const tmp = document.createElement('textarea');
        tmp.value = item.body;
        tmp.style.position = 'fixed';
        tmp.style.opacity = '0';
        document.body.appendChild(tmp);
        tmp.select();
        document.execCommand('copy');
        document.body.removeChild(tmp);
        setCopied(true);
        setTimeout(() => setCopied(false), 1800);
      }
    };

    const runCleanText = (
      mode: 'html' | 'md' | 'whitespace' | 'all' | 'chat' | 'to_md'
    ) => {
      if (mode === 'to_md') {
        if (isHtmlProtected) {
          onStatusNotify(dict.cleanHtmlProtectedNotice);
          return;
        }
        if (!tocOpen) {
          tocManualOverrideRef.current = {
            itemId: item.id,
            overridden: false,
          };
        }
        if (!isMdVisualMode) {
          const el = bodyEditorRef.current;
          const sel = el?.getSelection();
          if (el && sel && sel.start !== sel.end) {
            const { start, end } = sel;
            const selected = item.body.slice(start, end);
            const converted = convertTextToMarkdown(selected);
            const next =
              item.body.slice(0, start) + converted + item.body.slice(end);
            el.setSelection(start, start + converted.length, true);
            pushHistoryAndApply(next);
            onStatusNotify('MD CONVERTED (SELECTION)');
            return;
          }
        }
        pushHistoryAndApply(convertTextToMarkdown(item.body));
        onStatusNotify('MD CONVERTED');
        return;
      }

      if (mode === 'chat') {
        if (isHtmlProtected) {
          onStatusNotify(dict.cleanHtmlProtectedNotice);
          return;
        }
        if (isMarkdownFormattedForChatGuard(item.body, item.extension)) {
          onStatusNotify(dict.cleanChatBlockedNotice);
          return;
        }
        if (isMdVisualMode && mdEditorRef.current?.hasTextSelection()) {
          mdEditorRef.current.transformSelection(formatChatLog);
          onStatusNotify('CHAT FORMATTED (SELECTION)');
          return;
        }
        const el = bodyEditorRef.current;
        const sel = el?.getSelection();
        if (el && sel && sel.start !== sel.end) {
          const { start, end } = sel;
          const selected = item.body.slice(start, end);
          const converted = formatChatLog(selected);
          const next =
            item.body.slice(0, start) + converted + item.body.slice(end);
          el.setSelection(start, start + converted.length, true);
          pushHistoryAndApply(next);
          onStatusNotify('CHAT FORMATTED (SELECTION)');
        } else {
          pushHistoryAndApply(formatChatLog(item.body));
          onStatusNotify('CHAT FORMATTED');
        }
        return;
      }

      let next = item.body;
      if (mode === 'html') next = stripHtmlTags(next);
      else if (mode === 'md') next = stripMarkdownSyntax(next);
      else if (mode === 'whitespace') next = cleanWhitespaceAndBreaks(next);
      else next = cleanAllText(next);
      pushHistoryAndApply(next);
      onStatusNotify(`CLEAN: ${mode.toUpperCase()}`);
    };

    const handleClearBody = () => {
      if (!item.body && visualMarksRef.current.length === 0) return;
      pushHistoryAndApply('', []);
      onStatusNotify('CLEARED (UNDOABLE)');
    };

    const handleToggleVisualFormat = (attr: 'bold' | 'large') => {
      if (!item || !bodyEditorRef.current) return;
      const { start, end } = bodyEditorRef.current.getSelection();
      if (start >= end) return;
      const nextMarks = toggleVisualMarkRange(
        visualMarksRef.current,
        item.body.length,
        start,
        end,
        attr
      );
      bodyEditorRef.current.setSelection(start, end);
      pushHistoryAndApply(item.body, nextMarks);
    };

    const handleClearVisualFormat = () => {
      if (!item) return;
      const sel = bodyEditorRef.current?.getSelection() ?? {
        start: 0,
        end: 0,
      };
      const nextMarks = clearVisualMarkRange(
        visualMarksRef.current,
        item.body.length,
        sel.start,
        sel.end
      );
      if (sel.start < sel.end) {
        bodyEditorRef.current?.setSelection(sel.start, sel.end);
      }
      pushHistoryAndApply(item.body, nextMarks);
    };

    const handlePrint = () => {
      setPrintModalOpen(true);
    };

    const processMediaFiles = async (files: File[]) => {
      const mediaFiles = files.filter(
        (f) =>
          f.type.startsWith('image/') ||
          f.type.startsWith('video/') ||
          isImagePath(f.name) ||
          isVideoPath(f.name)
      );
      if (mediaFiles.length === 0) return;

      setUploading(true);
      setUploadNotice(null);
      try {
        const saved = await onUploadMediaFiles(mediaFiles);
        const snippets = saved.map(
          (m) => `\n![${m.fileName}](${m.relativePath})\n`
        );
        insertAtCursor(snippets.join(''));
        const msg = `${saved.length} saved -> ${item.categoryName}/assets/`;
        setUploadNotice(msg);
        onStatusNotify(msg);
        setTimeout(() => setUploadNotice(null), 3500);
      } catch (err) {
        setUploadNotice(
          err instanceof Error ? err.message : 'Upload failed'
        );
      } finally {
        setUploading(false);
      }
    };

    const handleDrop = async (e: React.DragEvent<HTMLDivElement>) => {
      if (!hasFileTransfer(e)) return;
      e.preventDefault();
      e.stopPropagation();
      dragCounterRef.current = 0;
      setDragMode('none');
      const dropped = Array.from(e.dataTransfer.files || []);
      if (dropped.length === 0) return;

      const mediaFiles = dropped.filter(
        (f) =>
          f.type.startsWith('image/') ||
          f.type.startsWith('video/') ||
          isImagePath(f.name) ||
          isVideoPath(f.name)
      );
      const textFiles = dropped.filter(
        (f) =>
          !mediaFiles.includes(f) && isSupportedTextFile(f)
      );

      if (mediaFiles.length > 0) {
        await processMediaFiles(mediaFiles);
      }
      if (textFiles.length > 0) {
        await onImportTextFiles(textFiles);
      }
    };

    const handleToggleChecklistLine = (lineIndex: number) => {
      const lines = item.body.split(/\r?\n/);
      const target = lines[lineIndex];
      if (target === undefined) return;
      if (/^(\s*[-*]\s+)\[ \](\s+.*)$/.test(target)) {
        lines[lineIndex] = target.replace(/^(\s*[-*]\s+)\[ \](\s+.*)$/, '$1[x]$2');
      } else if (/^(\s*[-*]\s+)\[[xX]\](\s+.*)$/.test(target)) {
        lines[lineIndex] = target.replace(/^(\s*[-*]\s+)\[[xX]\](\s+.*)$/, '$1[ ]$2');
      }
      pushHistoryAndApply(lines.join('\n'));
    };

    const referencedPaths = new Set(extractMediaReferences(item.body));
    const noteMedia = categoryMedia.filter((m) =>
      referencedPaths.has(m.relativePath)
    );
    const displayMedia = noteMedia.length > 0 ? noteMedia : categoryMedia;

    const isWhiteboard = settings.whiteboardMode;
    const editorFontClass =
      settings.fontFamily === 'mono'
        ? 'font-mono-tabular'
        : settings.fontFamily === 'serif'
        ? 'font-serif-jp'
        : settings.fontFamily === 'meiryo'
        ? 'font-meiryo'
        : '';
    const isHtmlPreview = isHtmlPreviewForItem;

    const handleStartOrTogglePlay = () => {
      if (isSpeakingRef.current) {
        void togglePauseSpeech();
        return;
      }

      if (activeTocId && !isHtmlPreview) {
        if (
          archiveDoc &&
          visibleArchiveTurns.some((t) => t.id === activeTocId)
        ) {
          handlePlayFromArchiveTurn(activeTocId);
          return;
        }
        const activeHeading = markdownHeadings.find(
          (h) => h.id === activeTocId
        );
        if (activeHeading) {
          handlePlayFromMarkdownHeading(activeHeading);
          return;
        }
      }

      if (!isHtmlPreview && previewContentRef.current) {
        try {
          const { fullText, spans } = collectReadableDomSegments(
            previewContentRef.current
          );
          if (fullText.trim()) {
            void speakFromOffset(0, fullText, spans);
            return;
          }
        } catch {
          // Fall through to body fallback
        }
      }

      if (archiveDoc) {
        const turnsToUse =
          visibleArchiveTurns.length > 0
            ? visibleArchiveTurns
            : archiveDoc.turns;
        const { fullText, spans } = buildArchiveReadableFromTurns(turnsToUse);
        if (fullText.trim()) {
          void speakFromOffset(0, fullText, spans);
          return;
        }
      }

      const readable = buildReadableTextFromItem(item.body, item.extension);
      if (!readable.trim()) return;
      void speakFromOffset(0, readable);
    };

    const handlePreviewClick = (e: React.MouseEvent<HTMLDivElement>) => {
      if (isHtmlPreview) return;
      const sel = window.getSelection();
      if (sel && sel.toString().trim().length > 0) {
        return;
      }
      const target = e.target as HTMLElement | null;
      if (
        target?.closest(
          'a, button, input, select, textarea, video, audio, summary, label, [data-tts-ignore="true"]'
        )
      ) {
        return;
      }
      if (isSpeakingRef.current) {
        stopAllSpeech();
        return;
      }

      const container = previewContentRef.current;
      if (!container) return;

      let startNode: Node | null = null;
      let startOffset = 0;

      if (typeof document.caretRangeFromPoint === 'function') {
        const range = document.caretRangeFromPoint(e.clientX, e.clientY);
        if (range) {
          startNode = range.startContainer;
          startOffset = range.startOffset;
        }
      } else {
        const docWithPos = document as unknown as {
          caretPositionFromPoint?: (
            x: number,
            y: number
          ) => { offsetNode: Node; offset: number } | null;
        };
        if (typeof docWithPos.caretPositionFromPoint === 'function') {
          const pos = docWithPos.caretPositionFromPoint(e.clientX, e.clientY);
          if (pos) {
            startNode = pos.offsetNode;
            startOffset = pos.offset;
          }
        }
      }

      if (!startNode || !container.contains(startNode)) return;

      try {
        const { fullText, spans, targetOffset } = collectReadableDomSegments(
          container,
          { kind: 'caret', node: startNode, offset: startOffset }
        );
        if (
          targetOffset < 0 ||
          fullText.slice(targetOffset).trim().length === 0
        ) {
          return;
        }
        void speakFromOffset(targetOffset, fullText, spans);
      } catch {
        const readable = buildReadableTextFromItem(item.body, item.extension);
        if (readable) {
          void speakFromOffset(0, readable);
        }
      }
    };

    return (
      <main
        className="relative flex flex-1 min-w-[560px] flex-col overflow-hidden bg-[var(--bg-app)]"
        onDragEnter={(e) => {
          if (!hasFileTransfer(e)) return;
          e.preventDefault();
          dragCounterRef.current += 1;
          setDragMode(inferDragMode(e));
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
            setDragMode('none');
          }
        }}
        onDrop={handleDrop}
      >
        {/* Drag & Drop Overlay */}
        {dragMode !== 'none' && (
          <div className="pointer-events-none absolute inset-0 z-30 flex items-center justify-center border-2 border-dashed border-[var(--accent)] bg-[var(--bg-app)]/90">
            <div className="border border-[var(--border-strong)] bg-[var(--bg-panel)] px-6 py-4 text-center">
              <p className="text-sm font-semibold text-[var(--text-primary)]">
                {dragMode === 'media'
                  ? dict.dropToSaveTitle
                  : dragMode === 'text'
                  ? dict.dropTextFilesTitle
                  : dict.dropMediaOrTextTitle}
              </p>
              <p className="mt-1 font-mono-tabular text-xs text-[var(--text-secondary)]">
                {dragMode === 'media'
                  ? `${dict.dropToSaveTarget}: ${item.categoryName}/assets/`
                  : dragMode === 'text'
                  ? `${dict.dropTargetCategoryPrefix}: ${item.categoryName}`
                  : `${item.categoryName} / ${item.categoryName}/assets/`}
              </p>
            </div>
          </div>
        )}

        {/* Top Item Meta Bar */}
        <div className="no-print flex h-11 shrink-0 items-center justify-between gap-2 border-b border-[var(--border-strong)] bg-[var(--bg-panel)] px-3">
          <div className="flex min-w-0 flex-1 items-center gap-2 overflow-hidden">
            <input
              type="text"
              aria-label={dict.titleAria}
              value={item.title}
              onChange={(e) => onUpdateDraft({ title: e.target.value })}
              onBlur={() => {
                if (!item.title.trim()) {
                  const fallback =
                    item.extension === 'html'
                      ? stripExtension(item.fileName) || '無題'
                      : '無題';
                  onUpdateDraft({ title: fallback });
                }
              }}
              placeholder={dict.titlePlaceholder}
              className="min-w-0 flex-1 border border-transparent bg-transparent px-1.5 py-1 text-xs font-semibold text-[var(--text-primary)] placeholder-[var(--text-muted)] focus:border-[var(--border-main)] focus:bg-[var(--bg-input)] focus:outline-none"
            />
            <span
              title={item.fileName}
              className="hidden xl:inline-block max-w-[160px] truncate font-mono-tabular text-[11px] text-[var(--text-muted)]"
            >
              {item.fileName}
            </span>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            {/* Speech Playback + Voice Relay Selector */}
            <div className="flex h-7 items-center border border-[var(--border-main)] bg-[var(--bg-surface)]">
              <button
                type="button"
                onClick={(e) => {
                  e.currentTarget.blur();
                  handleStartOrTogglePlay();
                }}
                disabled={!item.body.trim()}
                title={
                  speechState === 'playing'
                    ? dict.speechPauseTitle
                    : speechState === 'paused'
                    ? dict.speechResumeTitle
                    : activeTocId
                    ? dict.speechPlayFromTocTitle
                    : dict.speechPlayTitle
                }
                className={`flex h-full items-center gap-1 px-2 text-[11px] font-medium transition-colors whitespace-nowrap disabled:opacity-35 ${
                  speechState === 'playing'
                    ? 'bg-[var(--btn-accent-bg)] text-[var(--btn-accent-text)]'
                    : speechState === 'paused'
                    ? 'bg-[var(--bg-elevated)] text-[var(--accent)]'
                    : 'text-[var(--text-primary)] hover:bg-[var(--bg-hover)]'
                }`}
              >
                {speechState === 'playing' ? (
                  <Pause className="h-3.5 w-3.5" />
                ) : (
                  <Play className="h-3.5 w-3.5" />
                )}
                <span className="hidden md:inline">
                  {speechState === 'playing'
                    ? dict.speechPauseBtn
                    : speechState === 'paused'
                    ? dict.speechResumeBtn
                    : dict.speechPlayBtn}
                </span>
              </button>
              {speechState !== 'idle' && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.currentTarget.blur();
                    stopAllSpeech();
                  }}
                  title={dict.speechStopTitle}
                  className="flex h-full items-center border-l border-[var(--border-main)] px-1.5 text-[11px] text-[#DC2626] hover:bg-[var(--bg-hover)]"
                >
                  <Square className="h-3 w-3 fill-current" />
                </button>
              )}
              <select
                aria-label={dict.speechVoiceSelectAria}
                value={activeVoiceId}
                onChange={(e) =>
                  onUpdateSettings({ speechVoice: e.target.value })
                }
                className="h-full max-w-[92px] cursor-pointer truncate border-l border-[var(--border-main)] bg-transparent px-1.5 text-[11px] font-medium text-[var(--text-primary)] focus:outline-none"
              >
                {ttsVoices.map((v) => (
                  <option
                    key={v.id}
                    value={v.id}
                    className="bg-[var(--bg-panel)] text-[var(--text-primary)]"
                  >
                    {v.shortLabel || v.label}
                  </option>
                ))}
              </select>
            </div>

            {/* Undo / Redo Buttons */}
            <div className="flex h-7 items-center border border-[var(--border-main)] bg-[var(--bg-surface)]">
              <button
                type="button"
                disabled={!canUndo}
                onClick={performUndo}
                title={dict.undoTitle}
                className="flex h-full items-center gap-1 px-2 text-[11px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)] disabled:opacity-35 whitespace-nowrap"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">{dict.undoBtn}</span>
              </button>
              <button
                type="button"
                disabled={!canRedo}
                onClick={performRedo}
                title={dict.redoTitle}
                className="flex h-full items-center gap-1 border-l border-[var(--border-main)] px-2 text-[11px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)] disabled:opacity-35 whitespace-nowrap"
              >
                <RotateCw className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">{dict.redoBtn}</span>
              </button>
            </div>

            {/* Mark / Pin Picker Popover */}
            <div ref={markMenuRef} className="relative">
              {(() => {
                const activeStyle = activeItemMark
                  ? resolveMarkStyle(activeItemMark, settings)
                  : null;
                return (
                  <button
                    type="button"
                    onClick={() => setMarkMenuOpen((v) => !v)}
                    title={dict.markSetTitle}
                    style={
                      activeStyle && !activeStyle.isMono
                        ? { borderColor: activeStyle.color }
                        : undefined
                    }
                    className={`flex h-7 items-center gap-1 border px-2 text-[11px] font-semibold transition-colors whitespace-nowrap ${
                      activeItemMark
                        ? 'border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)]'
                        : 'border-[var(--border-main)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {activeItemMark && activeStyle ? (
                      <MarkIcon
                        id={activeItemMark}
                        className="h-3.5 w-3.5 shrink-0"
                        color={activeStyle.color}
                      />
                    ) : (
                      <Bookmark className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" />
                    )}
                    <span>{dict.markBtn}</span>
                  </button>
                );
              })()}

              {markMenuOpen && (
                <div className="absolute right-0 top-full z-50 mt-1 w-52 border border-[var(--border-strong)] bg-[var(--bg-panel)] p-2.5 shadow-lg">
                  <div className="mb-2 border-b border-[var(--border-main)] pb-1.5 text-[11px] font-semibold text-[var(--text-primary)]">
                    {dict.markCurrentPrefix}:{' '}
                    {activeItemMark
                      ? getMarkLabel(activeItemMark, settings.lang)
                      : dict.markNone}
                  </div>
                  <div className="grid grid-cols-4 gap-1.5">
                    {MARK_DEFINITIONS.map((def) => {
                      const style = resolveMarkStyle(def.id, settings);
                      const label = getMarkLabel(def.id, settings.lang);
                      const selected = activeItemMark === def.id;
                      return (
                        <button
                          key={def.id}
                          type="button"
                          title={label}
                          aria-label={label}
                          onClick={() => {
                            onSetItemMark(item, selected ? null : def.id);
                            setMarkMenuOpen(false);
                          }}
                          className={`flex h-9 items-center justify-center transition-colors ${
                            selected
                              ? 'border-2 border-[var(--text-primary)] bg-[var(--bg-elevated)]'
                              : 'border border-[var(--border-main)] bg-[var(--bg-surface)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-hover)]'
                          }`}
                        >
                          <MarkIcon
                            id={def.id}
                            className="h-4 w-4"
                            color={style.color}
                          />
                        </button>
                      );
                    })}
                  </div>
                  <button
                    type="button"
                    disabled={!activeItemMark}
                    onClick={() => {
                      onSetItemMark(item, null);
                      setMarkMenuOpen(false);
                    }}
                    className="mt-2 flex w-full items-center justify-center gap-1 border border-[var(--border-main)] bg-[var(--bg-surface)] py-1 text-[11px] font-medium text-[#DC2626] hover:border-[#DC2626] hover:bg-[var(--bg-elevated)] disabled:opacity-35"
                  >
                    <X className="h-3 w-3" />
                    <span>{dict.markClear}</span>
                  </button>
                </div>
              )}
            </div>

            {/* Status Selector */}
            <select
              aria-label={dict.statusAria}
              value={item.status}
              onChange={(e) =>
                onUpdateDraft({ status: e.target.value as ItemStatus })
              }
              className="h-7 cursor-pointer border border-[var(--border-main)] bg-[var(--bg-surface)] px-2.5 text-xs font-medium text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
            >
              {STATUS_OPTIONS.map((st) => (
                <option
                  key={st}
                  value={st}
                  className="bg-[var(--bg-panel)] text-[var(--text-primary)]"
                >
                  {dict.statusMap[st]}
                </option>
              ))}
            </select>

            {/* Writing Direction Segmented Control (Horizontal / Vertical) */}
            <div
              title={dict.writingDirectionTitle}
              className="flex h-7 items-center border border-[var(--border-main)] bg-[var(--bg-surface)]"
            >
              {(
                [
                  { id: 'horizontal', label: dict.writingHorizontal },
                  { id: 'vertical', label: dict.writingVertical },
                ] as const
              ).map((dir, idx) => (
                <button
                  key={dir.id}
                  type="button"
                  onClick={() => onUpdateSettings({ writingDirection: dir.id })}
                  className={`flex h-full items-center px-2 text-[11px] font-medium transition-colors whitespace-nowrap ${
                    idx > 0 ? 'border-l border-[var(--border-main)]' : ''
                  } ${
                    writingDirection === dir.id
                      ? 'bg-[var(--btn-primary-bg)] text-[var(--btn-primary-text)]'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {dir.label}
                </button>
              ))}
            </div>

            {/* View Mode Segmented Control */}
            <div className="flex h-7 items-center border border-[var(--border-main)] bg-[var(--bg-surface)]">
              {(
                [
                  { id: 'preview', label: dict.viewPreview },
                  { id: 'edit', label: dict.viewEdit },
                  { id: 'split', label: dict.viewSplit },
                ] as const
              ).map((mode) => (
                <button
                  key={mode.id}
                  type="button"
                  onClick={() => onChangeViewMode(mode.id)}
                  className={`flex h-full items-center px-2.5 text-[11px] font-medium transition-colors whitespace-nowrap ${
                    viewMode === mode.id
                      ? 'bg-[var(--btn-accent-bg)] text-[var(--btn-accent-text)]'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {mode.label}
                </button>
              ))}
            </div>

            {/* Table of Contents Side Panel Toggle */}
            <button
              type="button"
              onClick={toggleTocOpen}
              title={dict.tocBtnTitle}
              aria-pressed={tocOpen}
              className={`flex h-7 items-center gap-1 border px-2 text-[11px] font-medium transition-colors whitespace-nowrap ${
                tocOpen
                  ? 'border-[var(--btn-primary-bg)] bg-[var(--btn-primary-bg)] text-[var(--btn-primary-text)]'
                  : 'border-[var(--border-main)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]'
              }`}
            >
              <ListTree className="h-3.5 w-3.5 shrink-0" />
              <span>{dict.tocBtn}</span>
            </button>
          </div>
        </div>

        {/* Markdown Formatting & Media Toolbar (h-9 = 36px aligned with ItemListPane Row 2) */}
        {viewMode !== 'preview' && (
          <div className="no-print flex h-9 shrink-0 items-center justify-between gap-2 overflow-x-auto border-b border-[var(--border-strong)] bg-[var(--bg-panel)] px-3">
            <div className="flex shrink-0 items-center gap-1 whitespace-nowrap">
              {item.extension === 'md' && !isHtmlPreview && (
                <>
                  <div className="flex h-6 items-center border border-[var(--border-main)] bg-[var(--bg-surface)]">
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateSettings({ mdEditMode: 'visual' })
                      }
                      title={dict.mdModeVisualTitle}
                      className={`flex h-full items-center px-2 text-[11px] font-semibold transition-colors whitespace-nowrap ${
                        mdEditMode === 'visual'
                          ? 'bg-[var(--btn-primary-bg)] text-[var(--btn-primary-text)]'
                          : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      {dict.mdModeVisual}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateSettings({ mdEditMode: 'source' })
                      }
                      title={dict.mdModeSourceTitle}
                      className={`flex h-full items-center border-l border-[var(--border-main)] px-2 text-[11px] font-semibold transition-colors whitespace-nowrap ${
                        mdEditMode === 'source'
                          ? 'bg-[var(--btn-primary-bg)] text-[var(--btn-primary-text)]'
                          : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      {dict.mdModeSource}
                    </button>
                  </div>
                  <span className="mx-1 h-4 w-px bg-[var(--border-main)]" />
                </>
              )}

              {item.extension === 'md' && (
                <>
                  <button
                    type="button"
                    onMouseDown={(e) => {
                      if (isMdVisualMode) e.preventDefault();
                    }}
                    onClick={() =>
                      isMdVisualMode
                        ? mdEditorRef.current?.toggleBlockType('h1')
                        : insertAtCursor('\n# Heading\n')
                    }
                    title={isMdVisualMode ? dict.mdH1Title : undefined}
                    className={`flex items-center gap-1 border px-2 py-1 text-[11px] transition-colors ${
                      isMdVisualMode &&
                      mdSelectionInfo.activeBlockType === 'h1'
                        ? 'border-[var(--btn-primary-bg)] bg-[var(--btn-primary-bg)] font-semibold text-[var(--btn-primary-text)]'
                        : 'border-transparent text-[var(--text-secondary)] hover:border-[var(--border-main)] hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    <Heading1 className="h-3.5 w-3.5" />
                    <span>{dict.h1Label}</span>
                  </button>
                  <button
                    type="button"
                    onMouseDown={(e) => {
                      if (isMdVisualMode) e.preventDefault();
                    }}
                    onClick={() =>
                      isMdVisualMode
                        ? mdEditorRef.current?.toggleBlockType('h2')
                        : insertAtCursor('\n## Subheading\n')
                    }
                    title={isMdVisualMode ? dict.mdH2Title : undefined}
                    className={`flex items-center gap-1 border px-2 py-1 text-[11px] transition-colors ${
                      isMdVisualMode &&
                      mdSelectionInfo.activeBlockType === 'h2'
                        ? 'border-[var(--btn-primary-bg)] bg-[var(--btn-primary-bg)] font-semibold text-[var(--btn-primary-text)]'
                        : 'border-transparent text-[var(--text-secondary)] hover:border-[var(--border-main)] hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    <Heading2 className="h-3.5 w-3.5" />
                    <span>{dict.h2Label}</span>
                  </button>
                  <button
                    type="button"
                    onMouseDown={(e) => {
                      if (isMdVisualMode) e.preventDefault();
                    }}
                    onClick={() =>
                      isMdVisualMode
                        ? mdEditorRef.current?.toggleBlockType('ul')
                        : insertAtCursor('\n- Item\n')
                    }
                    title={isMdVisualMode ? dict.mdBulletTitle : undefined}
                    className={`flex items-center gap-1 border px-2 py-1 text-[11px] transition-colors ${
                      isMdVisualMode &&
                      mdSelectionInfo.activeBlockType === 'ul'
                        ? 'border-[var(--btn-primary-bg)] bg-[var(--btn-primary-bg)] font-semibold text-[var(--btn-primary-text)]'
                        : 'border-transparent text-[var(--text-secondary)] hover:border-[var(--border-main)] hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    <List className="h-3.5 w-3.5" />
                    <span>{dict.bulletLabel}</span>
                  </button>
                  <button
                    type="button"
                    onMouseDown={(e) => {
                      if (isMdVisualMode) e.preventDefault();
                    }}
                    onClick={() =>
                      isMdVisualMode
                        ? mdEditorRef.current?.toggleBlockType('check')
                        : insertAtCursor('\n- [ ] Task\n')
                    }
                    title={isMdVisualMode ? dict.mdCheckTitle : undefined}
                    className={`flex items-center gap-1 border px-2 py-1 text-[11px] transition-colors ${
                      isMdVisualMode &&
                      mdSelectionInfo.activeBlockType === 'check'
                        ? 'border-[var(--btn-primary-bg)] bg-[var(--btn-primary-bg)] font-semibold text-[var(--btn-primary-text)]'
                        : 'border-transparent text-[var(--text-secondary)] hover:border-[var(--border-main)] hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    <CheckSquare className="h-3.5 w-3.5" />
                    <span>{dict.checkLabel}</span>
                  </button>
                  <button
                    type="button"
                    onMouseDown={(e) => {
                      if (isMdVisualMode) e.preventDefault();
                    }}
                    onClick={() =>
                      isMdVisualMode
                        ? mdEditorRef.current?.toggleBlockType('code')
                        : insertAtCursor('\n```\n\n```\n', 5)
                    }
                    title={isMdVisualMode ? dict.mdCodeTitle : undefined}
                    className={`flex items-center gap-1 border px-2 py-1 text-[11px] transition-colors ${
                      isMdVisualMode &&
                      mdSelectionInfo.activeBlockType === 'code'
                        ? 'border-[var(--btn-primary-bg)] bg-[var(--btn-primary-bg)] font-semibold text-[var(--btn-primary-text)]'
                        : 'border-transparent text-[var(--text-secondary)] hover:border-[var(--border-main)] hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    <Code2 className="h-3.5 w-3.5" />
                    <span>{dict.codeLabel}</span>
                  </button>
                </>
              )}

              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={uploading}
                className="flex items-center gap-1.5 border border-[var(--border-main)] bg-[var(--bg-surface)] px-2.5 py-1 text-[11px] text-[var(--text-primary)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-elevated)] transition-colors whitespace-nowrap"
              >
                <ImagePlus className="h-3.5 w-3.5 text-[var(--accent)]" />
                <span>{uploading ? dict.savingMedia : dict.addMediaLabel}</span>
              </button>

              <span className="mx-1 h-4 w-px bg-[var(--border-main)]" />

              {isMdVisualMode ? (
                <>
                  <button
                    type="button"
                    disabled={!mdSelectionInfo.hasSelection}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => mdEditorRef.current?.toggleBold()}
                    title={dict.mdBoldTitle}
                    className={`flex items-center gap-1 border px-2 py-1 text-[11px] font-semibold transition-colors whitespace-nowrap disabled:opacity-35 ${
                      mdSelectionInfo.activeBold
                        ? 'border-[var(--btn-primary-bg)] bg-[var(--btn-primary-bg)] text-[var(--btn-primary-text)]'
                        : 'border-[var(--border-main)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-elevated)]'
                    }`}
                  >
                    <Bold className="h-3 w-3" />
                    <span>{dict.visualBoldLabel}</span>
                  </button>

                  <button
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => mdEditorRef.current?.clearFormatting()}
                    title={dict.mdClearTitle}
                    className="flex items-center gap-1 border border-[var(--border-main)] bg-[var(--bg-surface)] px-2 py-1 text-[11px] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)] transition-colors whitespace-nowrap"
                  >
                    <RemoveFormatting className="h-3 w-3" />
                    <span>{dict.visualClearLabel}</span>
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    disabled={!selectionInfo.hasSelection}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => handleToggleVisualFormat('bold')}
                    title={dict.visualBoldTitle}
                    className={`flex items-center gap-1 border px-2 py-1 text-[11px] font-semibold transition-colors whitespace-nowrap disabled:opacity-35 ${
                      selectionInfo.activeBold
                        ? 'border-[var(--btn-primary-bg)] bg-[var(--btn-primary-bg)] text-[var(--btn-primary-text)]'
                        : 'border-[var(--border-main)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-elevated)]'
                    }`}
                  >
                    <Bold className="h-3 w-3" />
                    <span>{dict.visualBoldLabel}</span>
                  </button>

                  <button
                    type="button"
                    disabled={!selectionInfo.hasSelection}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => handleToggleVisualFormat('large')}
                    title={dict.visualLargeTitle}
                    className={`flex items-center gap-1 border px-2 py-1 text-[11px] font-semibold transition-colors whitespace-nowrap disabled:opacity-35 ${
                      selectionInfo.activeLarge
                        ? 'border-[var(--btn-primary-bg)] bg-[var(--btn-primary-bg)] text-[var(--btn-primary-text)]'
                        : 'border-[var(--border-main)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-elevated)]'
                    }`}
                  >
                    <Type className="h-3 w-3" />
                    <span>{dict.visualLargeLabel}</span>
                  </button>

                  <button
                    type="button"
                    disabled={visualMarks.length === 0}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={handleClearVisualFormat}
                    title={dict.visualClearTitle}
                    className="flex items-center gap-1 border border-[var(--border-main)] bg-[var(--bg-surface)] px-2 py-1 text-[11px] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)] transition-colors whitespace-nowrap disabled:opacity-35"
                  >
                    <RemoveFormatting className="h-3 w-3" />
                    <span>{dict.visualClearLabel}</span>
                  </button>
                </>
              )}

              <span className="mx-1 h-4 w-px bg-[var(--border-main)]" />

              <button
                type="button"
                disabled={!item.body || isChatDisabledByMarkdown || isHtmlProtected}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => runCleanText('chat')}
                title={
                  isHtmlProtected
                    ? dict.cleanHtmlProtectedTitle
                    : isChatDisabledByMarkdown
                    ? dict.cleanChatBlockedTitle
                    : dict.cleanChatTitle
                }
                className="flex items-center gap-1 border border-[var(--border-main)] bg-[var(--bg-surface)] px-2 py-1 text-[11px] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)] transition-colors whitespace-nowrap disabled:opacity-35"
              >
                <MessageSquare className="h-3 w-3 text-[var(--accent)]" />
                <span>{dict.cleanChatShort}</span>
              </button>

              <button
                type="button"
                disabled={!item.body || isHtmlProtected}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => runCleanText('to_md')}
                title={
                  isHtmlProtected
                    ? dict.cleanHtmlProtectedTitle
                    : dict.cleanToMdTitle
                }
                className="flex items-center gap-1 border border-[var(--border-main)] bg-[var(--bg-surface)] px-2 py-1 text-[11px] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)] transition-colors whitespace-nowrap disabled:opacity-35"
              >
                <ListTree className="h-3 w-3 text-[var(--accent)]" />
                <span>{dict.cleanToMdShort}</span>
              </button>

              <input
                ref={fileInputRef}
                type="file"
                accept="image/*,video/*"
                multiple
                className="hidden"
                onChange={(e) => {
                  const files = Array.from(e.target.files || []);
                  if (files.length > 0) processMediaFiles(files);
                  e.target.value = '';
                }}
              />
            </div>

            <span className="shrink-0 whitespace-nowrap text-[11px] text-[var(--text-muted)]">
              {uploadNotice ? (
                <span className="text-[var(--accent)]">{uploadNotice}</span>
              ) : (
                dict.mediaDropHint
              )}
            </span>
          </div>
        )}

        {/* Square-Editor-Style Framed Canvas Area */}
        <div className="flex flex-1 min-h-0 overflow-hidden bg-[var(--bg-app)] p-3">
          <div
            data-whiteboard={isWhiteboard ? 'true' : undefined}
            className={`flex flex-1 min-h-0 flex-col overflow-hidden border ${
              isWhiteboard
                ? 'border-[var(--border-main)] bg-white text-[#000000]'
                : 'border-[var(--border-main)] bg-[var(--bg-input)] text-[var(--text-primary)]'
            }`}
          >
            {/* Prominent Document Title Header Inside Canvas */}
            {(() => {
              const normalizedInkOpacity = Math.min(
                100,
                Math.max(30, settings.inkOpacity ?? 100)
              );
              const titleInkColor =
                normalizedInkOpacity < 100
                  ? isWhiteboard
                    ? `rgba(0, 0, 0, ${normalizedInkOpacity / 100})`
                    : `color-mix(in srgb, var(--text-primary) ${normalizedInkOpacity}%, transparent)`
                  : undefined;
              const bodyFallbackHits =
                isHtmlPreview && viewMode !== 'edit' && trimmedSearchQuery
                  ? findMatchRanges(item.body, trimmedSearchQuery).length
                  : 0;
              const displayedHitCount =
                totalDomHits > 0 ? totalDomHits : bodyFallbackHits;
              const titleMatches = Boolean(
                trimmedSearchQuery &&
                  item.title
                    .toLowerCase()
                    .includes(trimmedSearchQuery.toLowerCase())
              );

              return (
                <div
                  className={`flex shrink-0 items-center justify-between gap-3 border-b px-5 pt-3.5 pb-2.5 ${
                    isWhiteboard
                      ? 'border-[#E5E7EB] bg-white'
                      : 'border-[var(--border-main)] bg-[var(--bg-input)]'
                  }`}
                >
                  {isEditingCanvasTitle ? (
                    <input
                      type="text"
                      autoFocus
                      aria-label={dict.titleAria}
                      value={item.title}
                      onChange={(e) => onUpdateDraft({ title: e.target.value })}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                          e.preventDefault();
                          setIsEditingCanvasTitle(false);
                        } else if (e.key === 'Escape') {
                          setIsEditingCanvasTitle(false);
                        }
                      }}
                      onBlur={() => {
                        setIsEditingCanvasTitle(false);
                        if (!item.title.trim()) {
                          const fallback =
                            item.extension === 'html'
                              ? stripExtension(item.fileName) || '無題'
                              : '無題';
                          onUpdateDraft({ title: fallback });
                        }
                      }}
                      placeholder={dict.titlePlaceholder}
                      style={{
                        fontSize: `${Math.max(18, settings.fontSize + 5)}px`,
                        color: titleInkColor,
                      }}
                      className={`min-w-0 flex-1 border-0 bg-transparent p-0 font-bold tracking-tight focus:outline-none ${editorFontClass} ${
                        isWhiteboard
                          ? 'text-[#000000] placeholder-[#9CA3AF]'
                          : 'text-[var(--text-primary)] placeholder-[var(--text-muted)]'
                      }`}
                    />
                  ) : (
                    <div
                      role="button"
                      tabIndex={0}
                      aria-label={dict.titleAria}
                      title={item.title || dict.titlePlaceholder}
                      onClick={() => setIsEditingCanvasTitle(true)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === 'F2') {
                          e.preventDefault();
                          setIsEditingCanvasTitle(true);
                        }
                      }}
                      style={{
                        fontSize: `${Math.max(18, settings.fontSize + 5)}px`,
                        color: item.title ? titleInkColor : undefined,
                      }}
                      className={`min-w-0 flex-1 cursor-text truncate font-bold tracking-tight ${editorFontClass} ${
                        item.title
                          ? isWhiteboard
                            ? 'text-[#000000]'
                            : 'text-[var(--text-primary)]'
                          : isWhiteboard
                          ? 'text-[#9CA3AF]'
                          : 'text-[var(--text-muted)]'
                      }`}
                    >
                      {item.title || dict.titlePlaceholder}
                    </div>
                  )}

                  <div className="no-print flex shrink-0 items-center gap-2">
                    {trimmedSearchQuery && (displayedHitCount > 0 || titleMatches) && (
                      <div
                        className={`flex shrink-0 items-center border font-mono-tabular text-[11px] ${
                          isWhiteboard
                            ? 'border-[#D1D5DB] bg-[#F9FAFB] text-[#374151]'
                            : 'border-[var(--border-main)] bg-[var(--bg-surface)] text-[var(--text-secondary)]'
                        }`}
                      >
                        {totalDomHits > 0 ? (
                          <>
                            <span className="px-2 py-0.5">
                              {dict.searchHitsLabel}{' '}
                              <strong
                                className={
                                  isWhiteboard
                                    ? 'text-[#111827]'
                                    : 'text-[var(--text-primary)]'
                                }
                              >
                                {activeHitIdx + 1}/{totalDomHits}
                              </strong>
                            </span>
                            <button
                              type="button"
                              onClick={() => jumpToSearchHit(-1)}
                              title={dict.searchPrevHitTitle}
                              aria-label={dict.searchPrevHitTitle}
                              className={`flex h-6 w-6 items-center justify-center border-l transition-colors ${
                                isWhiteboard
                                  ? 'border-[#D1D5DB] hover:bg-[#E5E7EB] text-[#111827]'
                                  : 'border-[var(--border-main)] hover:bg-[var(--bg-hover)] text-[var(--text-primary)]'
                              }`}
                            >
                              <ChevronUp className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => jumpToSearchHit(1)}
                              title={dict.searchNextHitTitle}
                              aria-label={dict.searchNextHitTitle}
                              className={`flex h-6 w-6 items-center justify-center border-l transition-colors ${
                                isWhiteboard
                                  ? 'border-[#D1D5DB] hover:bg-[#E5E7EB] text-[#111827]'
                                  : 'border-[var(--border-main)] hover:bg-[var(--bg-hover)] text-[var(--text-primary)]'
                              }`}
                            >
                              <ChevronDown className="h-3.5 w-3.5" />
                            </button>
                          </>
                        ) : displayedHitCount > 0 ? (
                          <span className="px-2 py-0.5">
                            {dict.searchHitsLabel} {displayedHitCount}
                          </span>
                        ) : (
                          <span className="px-2 py-0.5">
                            {dict.searchTitleMatchOnly}
                          </span>
                        )}
                      </div>
                    )}
                    <span
                      title={item.fileName}
                      className={`shrink-0 border px-2 py-0.5 font-mono-tabular text-[10px] font-semibold tracking-wider whitespace-nowrap ${
                        isWhiteboard
                          ? 'border-[#CBD5E1] bg-[#F8FAFC] text-[#475569]'
                          : 'border-[var(--border-main)] bg-[var(--bg-surface)] text-[var(--text-secondary)]'
                      }`}
                    >
                      {getFileFormatLabel(item.extension, settings.lang)}
                    </span>
                  </div>
                </div>
              );
            })()}

            <div className="flex flex-1 min-h-0 overflow-hidden">
              {(viewMode === 'edit' || viewMode === 'split') && (
                <div
                  ref={editWrapperRef}
                  className={`flex flex-1 min-w-0 flex-col ${
                    viewMode === 'split'
                      ? isWhiteboard
                        ? 'border-r border-[#D1D5DB]'
                        : 'border-r border-[var(--border-main)]'
                      : ''
                  }`}
                >
                  <Suspense
                    fallback={
                      <div className="flex flex-1 items-center justify-center font-mono-tabular text-xs text-[var(--text-muted)]">
                        LOADING EDITOR...
                      </div>
                    }
                  >
                    {isMdVisualMode ? (
                      <LazyMarkdownVisualEditor
                        ref={mdEditorRef}
                        itemId={item.id}
                        categoryName={item.categoryName}
                        value={item.body}
                        documentTitle={item.title}
                        suppressDuplicateTitle={!isVertical}
                        fontSize={settings.fontSize}
                        fontWeight={settings.fontWeight ?? 400}
                        lineHeight={settings.lineHeight}
                        inkOpacity={settings.inkOpacity ?? 100}
                        fontClass={editorFontClass}
                        isWhiteboard={isWhiteboard}
                        highlightQuery={effectiveHighlightQuery}
                        showInactiveSelectionHighlight={findScope === 'selection'}
                        writingDirection={writingDirection}
                        placeholder={dict.editorPlaceholder}
                        jumpToStartTitle={dict.jumpToStartTitle}
                        jumpToEndTitle={dict.jumpToEndTitle}
                        mediaRemoveTitle={dict.mdMediaRemoveTitle}
                        checklistToggleTitle={dict.mdChecklistToggleTitle}
                        codeBlockDefaultLabel={dict.codeBlockDefaultLabel}
                        codeBlockSelectLabel={dict.codeBlockSelectBtn}
                        codeBlockSelectTitle={dict.codeBlockSelectTitle}
                        codeBlockCopyLabel={dict.codeBlockCopyBtn}
                        codeBlockCopiedLabel={dict.codeBlockCopiedBtn}
                        resolveMediaUrl={resolveMediaUrl}
                        onStatusNotify={onStatusNotify}
                        onChangeBody={(nextBody) => pushHistoryAndApply(nextBody)}
                        onPasteMediaFiles={processMediaFiles}
                        onUndo={performUndo}
                        onRedo={performRedo}
                        onSelectionInfoChange={setMdSelectionInfo}
                      />
                    ) : (
                      <LazyVisualTextEditor
                        ref={bodyEditorRef}
                        itemId={item.id}
                        value={item.body}
                        marks={visualMarks}
                        fontSize={settings.fontSize}
                        fontWeight={settings.fontWeight ?? 400}
                        lineHeight={settings.lineHeight}
                        inkOpacity={settings.inkOpacity ?? 100}
                        fontClass={editorFontClass}
                        isWhiteboard={isWhiteboard}
                        highlightQuery={effectiveHighlightQuery}
                        showInactiveSelectionHighlight={findScope === 'selection'}
                        writingDirection={writingDirection}
                        placeholder={dict.editorPlaceholder}
                        jumpToStartTitle={dict.jumpToStartTitle}
                        jumpToEndTitle={dict.jumpToEndTitle}
                        onChangeBody={(nextBody) => pushHistoryAndApply(nextBody)}
                        onPasteMediaFiles={processMediaFiles}
                        onUndo={performUndo}
                        onRedo={performRedo}
                        onSelectionInfoChange={setSelectionInfo}
                      />
                    )}
                  </Suspense>
                </div>
              )}

              {(viewMode === 'preview' || viewMode === 'split') && (
                <div className="flex flex-1 min-w-0 min-h-0 flex-col overflow-hidden">
                  {/* Fixed Archive Toolbar (outside scroll container so text never bleeds underneath) */}
                  {archiveDoc && (
                    <div
                      className={`no-print flex shrink-0 flex-wrap items-center justify-between gap-2 border-b px-4 py-2 text-[11px] ${
                        isWhiteboard
                          ? 'border-[#E2E8F0] bg-[#F8FAFC] text-[#334155]'
                          : 'border-[var(--border-main)] bg-[var(--bg-panel)] text-[var(--text-secondary)]'
                      }`}
                    >
                      <div className="flex min-w-0 flex-wrap items-center gap-3">
                        {archiveDoc.savedAt && (
                          <span className="font-mono-tabular whitespace-nowrap">
                            <span className="opacity-70">
                              {dict.archiveSavedAt}:{' '}
                            </span>
                            <strong
                              className={
                                isWhiteboard
                                  ? 'text-[#0F172A]'
                                  : 'text-[var(--text-primary)]'
                              }
                            >
                              {archiveDoc.savedAt}
                            </strong>
                          </span>
                        )}
                        <span className="font-mono-tabular whitespace-nowrap">
                          <strong
                            className={
                              isWhiteboard
                                ? 'text-[#0F172A]'
                                : 'text-[var(--text-primary)]'
                            }
                          >
                            {threadFilter.trim()
                              ? `${visibleArchiveTurns.length} / ${archiveDoc.turns.length}`
                              : archiveDoc.turns.length}
                          </strong>{' '}
                          {dict.archiveTurnsUnit}
                        </span>
                        {archiveDoc.sourceUrl && (
                          <a
                            href={archiveDoc.sourceUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            title={archiveDoc.sourceUrl}
                            className="inline-flex items-center gap-1 font-medium text-[var(--accent)] hover:text-[var(--accent-hover)] hover:underline whitespace-nowrap"
                          >
                            <span>{dict.archiveSourceUrl}</span>
                            <ExternalLink className="h-3 w-3 shrink-0" />
                          </a>
                        )}
                      </div>

                      <div className="flex shrink-0 items-center gap-1.5">
                        <div
                          className={`flex h-7 items-center border px-2 ${
                            isWhiteboard
                              ? 'border-[#CBD5E1] bg-white'
                              : 'border-[var(--border-main)] bg-[var(--bg-input)]'
                          }`}
                        >
                          <Search className="mr-1.5 h-3 w-3 shrink-0 opacity-60" />
                          <input
                            type="text"
                            value={threadFilter}
                            onChange={(e) => setThreadFilter(e.target.value)}
                            placeholder={dict.archiveFilterPlaceholder}
                            aria-label={dict.archiveFilterPlaceholder}
                            className={`w-32 sm:w-40 bg-transparent text-[11px] focus:outline-none ${
                              isWhiteboard
                                ? 'text-[#0F172A] placeholder-[#94A3B8]'
                                : 'text-[var(--text-primary)] placeholder-[var(--text-muted)]'
                            }`}
                          />
                          {threadFilter && (
                            <button
                              type="button"
                              onClick={() => setThreadFilter('')}
                              title={dict.archiveClearFilter}
                              aria-label={dict.archiveClearFilter}
                              className="ml-1 opacity-60 hover:opacity-100"
                            >
                              <X className="h-3 w-3" />
                            </button>
                          )}
                        </div>

                        <button
                          type="button"
                          onClick={handleToggleAllTurns}
                          disabled={visibleArchiveTurns.length === 0}
                          className={`h-7 border px-2.5 text-[11px] font-medium transition-colors whitespace-nowrap disabled:opacity-40 ${
                            isWhiteboard
                              ? 'border-[#CBD5E1] bg-white text-[#0F172A] hover:bg-[#F1F5F9]'
                              : 'border-[var(--border-main)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-elevated)]'
                          }`}
                        >
                          {allTurnsCollapsed
                            ? dict.archiveExpandAll
                            : dict.archiveCollapseAll}
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Independent Preview Body + Independent TOC Side Column */}
                  <div
                    ref={previewSplitContainerRef}
                    className="flex flex-1 min-h-0 flex-row overflow-hidden"
                  >
                    {tocOpen && tocSide === 'left' && (
                      <>
                        <PreviewTocPanel
                          mode={
                            archiveDoc
                              ? 'archive'
                              : (item.extension === 'md' || isTxtAsMarkdown) &&
                                !isHtmlPreview
                              ? 'markdown'
                              : 'empty'
                          }
                          side="left"
                          width={effectiveTocWidth}
                          fontSize={settings.tocFontSize ?? 13}
                          turns={visibleArchiveTurns}
                          totalArchiveTurns={archiveDoc?.turns.length}
                          isArchiveFiltered={Boolean(threadFilter.trim())}
                          headings={markdownHeadings}
                          activeId={activeTocId}
                          speechState={speechState}
                          speechTocId={speechTocId}
                          showReadButtons={settings.tocShowReadButtons ?? true}
                          whiteboardMode={isWhiteboard}
                          dict={dict}
                          onChangeSide={handleChangeTocSide}
                          onChangeFontSize={(size) =>
                            onUpdateSettings({ tocFontSize: size })
                          }
                          onToggleReadButtons={() =>
                            onUpdateSettings({
                              tocShowReadButtons: !(
                                settings.tocShowReadButtons ?? true
                              ),
                            })
                          }
                          onSelectTurn={handleSelectArchiveTurn}
                          onSelectHeading={handleSelectMarkdownHeading}
                          onPlayFromTurn={handlePlayFromArchiveTurn}
                          onPlayFromHeading={handlePlayFromMarkdownHeading}
                          onDeleteArchiveTurns={handleDeleteArchiveTurns}
                          onMoveArchiveTurn={handleMoveArchiveTurn}
                          onClose={handleCloseToc}
                        />
                        <div
                          role="separator"
                          aria-orientation="vertical"
                          title={dict.tocResizeTitle}
                          onPointerDown={startTocResize}
                          onDoubleClick={handleResetTocWidth}
                          className={`no-print relative w-px shrink-0 cursor-col-resize transition-colors after:absolute after:inset-y-0 after:-left-1.5 after:-right-1.5 after:content-[''] hover:bg-[var(--accent)] ${
                            isResizingToc
                              ? 'bg-[var(--accent)]'
                              : isWhiteboard
                              ? 'bg-[#CBD5E1]'
                              : 'bg-[var(--border-main)]'
                          }`}
                        />
                      </>
                    )}
                    <div
                      className={`relative flex-1 min-w-0 min-h-0 overflow-hidden ${
                        isResizingToc ? 'pointer-events-none select-none' : ''
                      }`}
                    >
                      <div
                        ref={previewScrollRef}
                        style={{
                          writingMode:
                            isVertical && !isHtmlPreview && !isAiArchive
                              ? 'vertical-rl'
                              : 'horizontal-tb',
                          textOrientation:
                            isVertical && !isHtmlPreview && !isAiArchive
                              ? 'mixed'
                              : undefined,
                        }}
                        onScroll={(e) => {
                          if (
                            !isHtmlPreview &&
                            !isAiArchive &&
                            isVertical &&
                            e.currentTarget.scrollTop !== 0
                          ) {
                            e.currentTarget.scrollTop = 0;
                          }
                        }}
                        onWheel={(e) => {
                          if (
                            isHtmlPreview ||
                            isAiArchive ||
                            !isVertical ||
                            e.ctrlKey ||
                            e.metaKey ||
                            e.shiftKey
                          ) {
                            return;
                          }
                          if (
                            Math.abs(e.deltaY) > Math.abs(e.deltaX) &&
                            e.deltaY !== 0
                          ) {
                            const el = e.currentTarget;
                            if (el.scrollWidth > el.clientWidth) {
                              e.preventDefault();
                              el.scrollLeft -= e.deltaY;
                            }
                          }
                        }}
                        className={`h-full w-full ${
                          isHtmlPreview
                            ? 'overflow-hidden p-0'
                            : isVertical && !isAiArchive
                            ? 'overflow-x-auto overflow-y-hidden p-6'
                            : 'overflow-y-auto overflow-x-hidden p-6'
                        } ${
                          isWhiteboard
                            ? 'bg-[#FFFFFF] text-[#000000]'
                            : 'bg-[var(--bg-preview)] text-[var(--text-primary)]'
                        }`}
                      >
                        <div
                          ref={previewContentRef}
                          onClick={handlePreviewClick}
                          className={
                            isHtmlPreview
                              ? 'h-full w-full'
                              : isVertical && !isAiArchive
                              ? 'h-full cursor-pointer'
                              : 'cursor-pointer'
                          }
                        >
                          {archiveDoc ? (
                            <AiSearchArchivePreview
                              document={archiveDoc}
                              visibleTurns={visibleArchiveTurns}
                              categoryName={item.categoryName}
                              whiteboardMode={isWhiteboard}
                              fontSize={settings.fontSize}
                              fontWeight={settings.fontWeight ?? 400}
                              lineHeight={settings.lineHeight}
                              inkOpacity={settings.inkOpacity ?? 100}
                              fontFamily={settings.fontFamily}
                              writingDirection={writingDirection}
                              highlightQuery={effectiveHighlightQuery}
                              threadFilter={threadFilter}
                              activeTocId={activeTocId}
                              collapsedTurns={collapsedTurns}
                              onToggleTurn={handleToggleSingleTurn}
                              dict={dict}
                              resolveMediaUrl={resolveMediaUrl}
                              onExpandMedia={(src, kind, caption) =>
                                setLightbox({ src, kind, caption })
                              }
                              onStatusNotify={onStatusNotify}
                            />
                          ) : (
                            <MarkdownPreview
                              content={item.body}
                              extension={item.extension}
                              categoryName={item.categoryName}
                              documentTitle={item.title}
                              suppressDuplicateTitle={suppressMdDuplicateTitle}
                              whiteboardMode={isWhiteboard}
                              fontSize={settings.fontSize}
                              fontWeight={settings.fontWeight ?? 400}
                              lineHeight={settings.lineHeight}
                              inkOpacity={settings.inkOpacity ?? 100}
                              fontFamily={settings.fontFamily}
                              writingDirection={writingDirection}
                              visualMarks={visualMarks}
                              highlightQuery={effectiveHighlightQuery}
                              dict={dict}
                              resolveMediaUrl={resolveMediaUrl}
                              onToggleChecklistLine={handleToggleChecklistLine}
                              onExpandMedia={(src, kind, caption) =>
                                setLightbox({ src, kind, caption })
                              }
                            />
                          )}
                        </div>
                      </div>
                      {!isHtmlPreview && (
                        <ScrollJumpButtons
                          isVertical={isVertical && !isAiArchive}
                          isWhiteboard={isWhiteboard}
                          state={previewScrollState}
                          onJumpStart={jumpPreviewToStart}
                          onJumpEnd={jumpPreviewToEnd}
                          startTitle={dict.jumpToStartTitle}
                          endTitle={dict.jumpToEndTitle}
                        />
                      )}
                    </div>

                    {tocOpen && tocSide === 'right' && (
                      <>
                        <div
                          role="separator"
                          aria-orientation="vertical"
                          title={dict.tocResizeTitle}
                          onPointerDown={startTocResize}
                          onDoubleClick={handleResetTocWidth}
                          className={`no-print relative w-px shrink-0 cursor-col-resize transition-colors after:absolute after:inset-y-0 after:-left-1.5 after:-right-1.5 after:content-[''] hover:bg-[var(--accent)] ${
                            isResizingToc
                              ? 'bg-[var(--accent)]'
                              : isWhiteboard
                              ? 'bg-[#CBD5E1]'
                              : 'bg-[var(--border-main)]'
                          }`}
                        />
                        <PreviewTocPanel
                          mode={
                            archiveDoc
                              ? 'archive'
                              : (item.extension === 'md' || isTxtAsMarkdown) &&
                                !isHtmlPreview
                              ? 'markdown'
                              : 'empty'
                          }
                          side="right"
                          width={effectiveTocWidth}
                          fontSize={settings.tocFontSize ?? 13}
                          turns={visibleArchiveTurns}
                          totalArchiveTurns={archiveDoc?.turns.length}
                          isArchiveFiltered={Boolean(threadFilter.trim())}
                          headings={markdownHeadings}
                          activeId={activeTocId}
                          speechState={speechState}
                          speechTocId={speechTocId}
                          showReadButtons={settings.tocShowReadButtons ?? true}
                          whiteboardMode={isWhiteboard}
                          dict={dict}
                          onChangeSide={handleChangeTocSide}
                          onChangeFontSize={(size) =>
                            onUpdateSettings({ tocFontSize: size })
                          }
                          onToggleReadButtons={() =>
                            onUpdateSettings({
                              tocShowReadButtons: !(
                                settings.tocShowReadButtons ?? true
                              ),
                            })
                          }
                          onSelectTurn={handleSelectArchiveTurn}
                          onSelectHeading={handleSelectMarkdownHeading}
                          onPlayFromTurn={handlePlayFromArchiveTurn}
                          onPlayFromHeading={handlePlayFromMarkdownHeading}
                          onDeleteArchiveTurns={handleDeleteArchiveTurns}
                          onMoveArchiveTurn={handleMoveArchiveTurn}
                          onClose={handleCloseToc}
                        />
                      </>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Collapsible Category Media Asset Strip */}
        {displayMedia.length > 0 && (
          <div className="no-print shrink-0 border-t border-[var(--border-strong)] bg-[var(--bg-panel)] px-4 py-1.5">
            <button
              type="button"
              onClick={() => setMediaStripOpen((v) => !v)}
              title={dict.toggleMediaStripTitle}
              className="flex w-full items-center justify-between py-0.5 text-left hover:text-[var(--text-primary)]"
            >
              <span className="flex items-center gap-1.5 text-[11px] font-semibold text-[var(--text-secondary)]">
                {mediaStripOpen ? (
                  <ChevronDown className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" />
                ) : (
                  <ChevronRight className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" />
                )}
                <span>
                  {noteMedia.length > 0
                    ? `${dict.attachedMedia} (${noteMedia.length})`
                    : `${dict.categoryMedia} (${categoryMedia.length})`}
                </span>
              </span>
              <span className="font-mono-tabular text-[11px] text-[var(--text-muted)]">
                {item.categoryName}/assets/
              </span>
            </button>
            {mediaStripOpen && (
              <div className="mt-1.5 flex gap-2.5 overflow-x-auto pb-1">
              {displayMedia.map((media) => (
                <div
                  key={media.relativePath}
                  className="group relative flex w-36 shrink-0 flex-col overflow-hidden border border-[var(--border-main)] bg-[var(--bg-surface)]"
                >
                  <button
                    type="button"
                    onClick={() =>
                      setLightbox({
                        src: media.objectUrl,
                        kind: media.kind,
                        caption: media.fileName,
                      })
                    }
                    className="relative h-16 w-full overflow-hidden bg-black"
                  >
                    {media.kind === 'video' ? (
                      <div className="flex h-full w-full items-center justify-center bg-black">
                        <video
                          src={media.objectUrl}
                          preload="metadata"
                          className="h-full w-full object-cover opacity-80"
                        />
                        <span className="absolute inset-0 flex items-center justify-center bg-black/40">
                          <Film className="h-5 w-5 text-white" />
                        </span>
                      </div>
                    ) : (
                      <img
                        src={media.objectUrl}
                        alt={media.fileName}
                        loading="lazy"
                        decoding="async"
                        referrerPolicy="no-referrer"
                        className="h-full w-full object-cover"
                      />
                    )}
                  </button>
                  {confirmDeleteMediaPath === media.relativePath ? (
                    <div className="flex items-center gap-1 border-t border-[var(--border-main)] bg-[var(--bg-panel)] px-1.5 py-1">
                      <button
                        type="button"
                        onClick={async () => {
                          await onDeleteMediaAsset(media.relativePath);
                          setConfirmDeleteMediaPath(null);
                        }}
                        className="flex-1 bg-[#DC2626] px-1.5 py-0.5 text-[10px] font-semibold text-white hover:bg-[#EF4444] whitespace-nowrap"
                      >
                        {dict.deleteBtn}
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteMediaPath(null)}
                        className="flex-1 border border-[var(--border-main)] bg-[var(--bg-surface)] px-1.5 py-0.5 text-[10px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] whitespace-nowrap"
                      >
                        {dict.cancelBtn}
                      </button>
                    </div>
                  ) : (
                    <div className="flex items-center justify-between gap-1 border-t border-[var(--border-main)] px-1.5 py-1">
                      <span
                        title={media.fileName}
                        className="min-w-0 flex-1 truncate font-mono-tabular text-[10px] text-[var(--text-secondary)]"
                      >
                        {media.fileName}
                      </span>
                      {viewMode !== 'preview' && (
                        <button
                          type="button"
                          onClick={() =>
                            insertAtCursor(
                              `\n![${media.fileName}](${media.relativePath})\n`
                            )
                          }
                          className="shrink-0 text-[10px] font-medium text-[var(--accent)] hover:text-[var(--accent-hover)] whitespace-nowrap"
                        >
                          {dict.insertLink}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() =>
                          setConfirmDeleteMediaPath(media.relativePath)
                        }
                        title={dict.deleteMediaTitle}
                        aria-label={dict.deleteMediaTitle}
                        className="shrink-0 p-0.5 text-[var(--text-muted)] transition-colors hover:text-[#DC2626]"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  )}
                </div>
              ))}
              </div>
            )}
          </div>
        )}

        {/* Overwrite Save Confirmation Banner */}
        {overwriteNotice && (
          <div
            key={overwriteNotice.seq}
            role="status"
            aria-live="polite"
            className={`no-print pointer-events-none absolute bottom-14 right-3 z-40 flex items-center gap-2 border px-3.5 py-2 shadow-lg ${
              overwriteNotice.isError
                ? 'border-[#DC2626] bg-[var(--bg-panel)] text-[var(--text-primary)]'
                : 'border-[#16A34A] bg-[var(--bg-panel)] text-[var(--text-primary)]'
            }`}
          >
            {overwriteNotice.isError ? (
              <AlertCircle className="h-3.5 w-3.5 shrink-0 text-[#DC2626]" />
            ) : (
              <Check className="h-3.5 w-3.5 shrink-0 text-[#16A34A]" />
            )}
            <span className="text-xs font-semibold tracking-wide whitespace-nowrap">
              {overwriteNotice.isError
                ? dict.overwriteErrorNotice
                : dict.overwrittenNotice}
            </span>
            <span className="max-w-[200px] truncate border-l border-[var(--border-main)] pl-2 font-mono-tabular text-[11px] text-[var(--text-muted)]">
              {overwriteNotice.fileName}
            </span>
          </div>
        )}

        {/* Bottom 6-Button Action Bar (COPY / CLEAR / PRINT / OPEN / OVERWRITE / SAVE AS) */}
        <div className="no-print grid grid-cols-6 gap-2 border-t border-[var(--border-strong)] bg-[var(--bg-panel)] px-3 py-2">
          <button
            type="button"
            onClick={handleCopy}
            className="flex items-center justify-center gap-1.5 border border-[var(--border-main)] bg-[var(--bg-surface)] py-2 font-mono-tabular text-[11px] font-semibold text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--bg-elevated)] whitespace-nowrap"
          >
            {copied ? (
              <Check className="h-3.5 w-3.5 text-[#16A34A]" />
            ) : (
              <Copy className="h-3.5 w-3.5" />
            )}
            <span>{copied ? dict.copiedBtn : dict.bottomCopy}</span>
          </button>

          <button
            type="button"
            onClick={handleClearBody}
            className="flex items-center justify-center gap-1.5 border border-[var(--border-main)] bg-[var(--bg-surface)] py-2 font-mono-tabular text-[11px] font-semibold text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--bg-elevated)] whitespace-nowrap"
          >
            <Eraser className="h-3.5 w-3.5" />
            <span>{dict.bottomClear}</span>
          </button>

          <button
            type="button"
            onClick={handlePrint}
            className="flex items-center justify-center gap-1.5 border border-[var(--border-main)] bg-[var(--bg-surface)] py-2 font-mono-tabular text-[11px] font-semibold text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--bg-elevated)] whitespace-nowrap"
          >
            <Printer className="h-3.5 w-3.5" />
            <span>{dict.bottomPrint}</span>
          </button>

          <button
            type="button"
            onClick={onOpenStandaloneFile}
            className="flex items-center justify-center gap-1.5 border border-[var(--border-main)] bg-[var(--bg-surface)] py-2 font-mono-tabular text-[11px] font-semibold text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--bg-elevated)] whitespace-nowrap"
          >
            <Upload className="h-3.5 w-3.5" />
            <span>{dict.bottomOpen}</span>
          </button>

          <button
            type="button"
            disabled={overwriting}
            onClick={async () => {
              if (overwriting) return;
              setOverwriting(true);
              try {
                await onOverwriteSave();
              } finally {
                setOverwriting(false);
              }
            }}
            className={`flex items-center justify-center gap-1.5 border px-1.5 py-2 font-mono-tabular text-[11px] font-semibold transition-colors whitespace-nowrap disabled:opacity-60 ${
              overwriteNotice && !overwriteNotice.isError
                ? 'border-[#16A34A] bg-[var(--bg-elevated)] text-[var(--text-primary)]'
                : 'border-[var(--border-main)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-elevated)]'
            }`}
          >
            {overwriteNotice && !overwriteNotice.isError ? (
              <Check className="h-3.5 w-3.5 shrink-0 text-[#16A34A]" />
            ) : (
              <Save className="h-3.5 w-3.5 shrink-0" />
            )}
            <span className="truncate">
              {overwriteNotice && !overwriteNotice.isError
                ? dict.overwrittenBtn
                : dict.bottomOverwrite}
            </span>
          </button>

          <button
            type="button"
            onClick={onSaveAs}
            className="flex items-center justify-center gap-1.5 border border-[var(--border-main)] bg-[var(--bg-surface)] py-2 font-mono-tabular text-[11px] font-semibold text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--bg-elevated)] whitespace-nowrap"
          >
            <FolderOpen className="h-3.5 w-3.5" />
            <span>{dict.bottomSaveAs}</span>
          </button>
        </div>

        {/* Lightbox Modal for Enlarged Image / Video Playback */}
        {lightbox && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-6"
            onClick={() => setLightbox(null)}
          >
            <div
              className="flex max-h-[90vh] max-w-5xl flex-col border border-[var(--border-strong)] bg-[var(--bg-panel)]"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between border-b border-[var(--border-main)] px-4 py-2.5">
                <span className="truncate font-mono-tabular text-xs text-[var(--text-primary)]">
                  {lightbox.caption}
                </span>
                <button
                  type="button"
                  onClick={() => setLightbox(null)}
                  className="ml-4 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div className="flex items-center justify-center overflow-auto bg-black p-4">
                {lightbox.kind === 'video' ? (
                  <video
                    src={lightbox.src}
                    controls
                    autoPlay
                    className="max-h-[75vh] max-w-full"
                  />
                ) : (
                  <img
                    src={lightbox.src}
                    alt={lightbox.caption}
                    referrerPolicy="no-referrer"
                    className="max-h-[75vh] max-w-full object-contain"
                  />
                )}
              </div>
            </div>
          </div>
        )}

        {printModalOpen && (
          <Suspense fallback={null}>
            <LazyPrintPreviewModal
              isOpen={printModalOpen}
              onClose={() => setPrintModalOpen(false)}
              text={item.body}
              documentTitle={
                item.title || stripExtension(item.fileName) || 'SOLID STOCK DOCUMENT'
              }
              defaultFontFamily={
                settings.fontFamily === 'sans'
                  ? PRINT_FONT_OPTIONS[1].value
                  : settings.fontFamily === 'serif'
                  ? PRINT_FONT_OPTIONS[2].value
                  : settings.fontFamily === 'mono'
                  ? PRINT_FONT_OPTIONS[4].value
                  : PRINT_FONT_OPTIONS[0].value
              }
              setStatusText={onStatusNotify}
              extension={item.extension}
              visualMarks={visualMarks}
              initialContentMode={viewMode === 'edit' ? 'raw' : 'rich'}
              mediaUrlMap={printMediaMap}
            />
          </Suspense>
        )}
      </main>
    );
  }
);

EditorPane.displayName = 'EditorPane';
