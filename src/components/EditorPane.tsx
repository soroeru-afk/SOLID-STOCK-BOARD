import React, {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from 'react';
import {
  Bold,
  Bookmark,
  Check,
  CheckSquare,
  ChevronDown,
  ChevronRight,
  Code2,
  Copy,
  Eraser,
  Film,
  FolderOpen,
  Heading1,
  Heading2,
  ImagePlus,
  List,
  MessageSquare,
  Plus,
  Printer,
  RemoveFormatting,
  RotateCcw,
  RotateCw,
  Save,
  Trash2,
  Type,
  Upload,
  X,
} from 'lucide-react';
import {
  EditorSettings,
  EditorViewMode,
  ItemStatus,
  MarkId,
  MediaAsset,
  VisualTextMark,
  WorkspaceItem,
} from '../types/workspace';
import { MarkdownPreview } from './MarkdownPreview';
import {
  EditorSelectionInfo,
  VisualTextEditor,
  VisualTextEditorHandle,
} from './VisualTextEditor';
import { ScrollJumpButtons, useScrollEdgeState } from './ScrollJumpButtons';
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
  isImagePath,
  isSupportedTextFile,
  isVideoPath,
} from '../lib/markdown';
import {
  cleanAllText,
  cleanWhitespaceAndBreaks,
  formatChatLog,
  stripHtmlTags,
  stripMarkdownSyntax,
  toggleCase,
  toggleHalfFullWidth,
  toggleHiraganaKatakana,
} from '../lib/textTools';
import { UiDictionary } from '../lib/i18n';

export interface EditorPaneHandle {
  insertDivider: (divider: string) => void;
  transformText: (mode: 'case' | 'width' | 'kana') => void;
  cleanText: (mode: 'html' | 'md' | 'whitespace' | 'all' | 'chat') => void;
  findNext: (query: string) => boolean;
  replaceOne: (findQuery: string, replaceWith: string) => boolean;
  replaceAll: (findQuery: string, replaceWith: string) => number;
  undo: () => void;
  redo: () => void;
}

interface EditorPaneProps {
  dict: UiDictionary;
  item: WorkspaceItem | null;
  categoryMedia: MediaAsset[];
  viewMode: EditorViewMode;
  settings: EditorSettings;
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
  onSaveAs: () => Promise<void>;
  hasCategory: boolean;
  isLoadingWorkspace?: boolean;
  canUndo: boolean;
  canRedo: boolean;
  onHistoryChange: (canUndo: boolean, canRedo: boolean) => void;
  onStatusNotify: (msg: string) => void;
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
      onSaveAs,
      hasCategory,
      isLoadingWorkspace = false,
      canUndo,
      canRedo,
      onHistoryChange,
      onStatusNotify,
    },
    ref
  ) => {
    const bodyEditorRef = useRef<VisualTextEditorHandle | null>(null);
    const previewScrollRef = useRef<HTMLDivElement | null>(null);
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

    const [dragMode, setDragMode] = useState<'none' | 'media' | 'text' | 'both'>(
      'none'
    );
    const [copied, setCopied] = useState(false);
    const [markMenuOpen, setMarkMenuOpen] = useState(false);
    const [mediaStripOpen, setMediaStripOpen] = useState(false);
    const [selectionInfo, setSelectionInfo] = useState<EditorSelectionInfo>({
      hasSelection: false,
      activeBold: false,
      activeLarge: false,
    });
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
      if (historyRef.current.itemId !== item.id) {
        historyRef.current = {
          itemId: item.id,
          stack: [{ body: item.body, marks: visualMarksRef.current }],
          index: 0,
        };
        searchCursorRef.current = 0;
        setMarkMenuOpen(false);
        setConfirmDeleteMediaPath(null);
        setSelectionInfo({
          hasSelection: false,
          activeBold: false,
          activeLarge: false,
        });
        onHistoryChange(false, false);
      }
    }, [item?.id, item?.body, onHistoryChange]);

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

    useImperativeHandle(ref, () => ({
      insertDivider(divider: string) {
        insertAtCursor(divider);
        onStatusNotify('DIVIDER INSERTED');
      },

      transformText(mode: 'case' | 'width' | 'kana') {
        if (!item) return;
        const el = bodyEditorRef.current;
        const fn =
          mode === 'case'
            ? toggleCase
            : mode === 'width'
            ? toggleHalfFullWidth
            : toggleHiraganaKatakana;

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

      cleanText(mode: 'html' | 'md' | 'whitespace' | 'all' | 'chat') {
        runCleanText(mode);
      },

      findNext(query: string): boolean {
        if (!item || !query) return false;
        const body = item.body;
        const lowerBody = body.toLowerCase();
        const lowerQuery = query.toLowerCase();
        let idx = lowerBody.indexOf(lowerQuery, searchCursorRef.current);
        if (idx === -1) {
          idx = lowerBody.indexOf(lowerQuery, 0);
        }
        if (idx === -1) return false;
        searchCursorRef.current = idx + query.length;
        bodyEditorRef.current?.setSelection(idx, idx + query.length, true);
        onStatusNotify(`FIND: ${query}`);
        return true;
      },

      replaceOne(findQuery: string, replaceWith: string): boolean {
        if (!item || !findQuery) return false;
        const el = bodyEditorRef.current;
        const body = item.body;
        const sel = el?.getSelection();
        if (el && sel && sel.start !== sel.end) {
          const selected = body.slice(sel.start, sel.end);
          if (selected.toLowerCase() === findQuery.toLowerCase()) {
            const next =
              body.slice(0, sel.start) + replaceWith + body.slice(sel.end);
            el.setSelection(
              sel.start,
              sel.start + replaceWith.length,
              true
            );
            pushHistoryAndApply(next);
            onStatusNotify('REPLACED: 1');
            return true;
          }
        }
        const idx = body.toLowerCase().indexOf(findQuery.toLowerCase());
        if (idx === -1) return false;
        const next =
          body.slice(0, idx) + replaceWith + body.slice(idx + findQuery.length);
        el?.setSelection(idx, idx + replaceWith.length, true);
        pushHistoryAndApply(next);
        onStatusNotify('REPLACED: 1');
        return true;
      },

      replaceAll(findQuery: string, replaceWith: string): number {
        if (!item || !findQuery) return 0;
        const escaped = findQuery.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const regex = new RegExp(escaped, 'gi');
        const matches = item.body.match(regex);
        const count = matches ? matches.length : 0;
        if (count === 0) return 0;
        const next = item.body.replace(regex, replaceWith);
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

    const writingDirection = settings.writingDirection ?? 'horizontal';
    const isVertical = writingDirection === 'vertical';
    const {
      state: previewScrollState,
      jumpToStart: jumpPreviewToStart,
      jumpToEnd: jumpPreviewToEnd,
    } = useScrollEdgeState(previewScrollRef, isVertical, [
      item?.id,
      item?.body,
      viewMode,
      settings.fontSize,
      settings.fontWeight,
      settings.lineHeight,
      settings.fontFamily,
    ]);

    if (!item) {
      return (
        <main
          className="relative flex flex-1 min-w-0 flex-col bg-[var(--bg-app)]"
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
      mode: 'html' | 'md' | 'whitespace' | 'all' | 'chat'
    ) => {
      if (mode === 'chat') {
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
      window.print();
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
        : '';

    return (
      <main
        className="relative flex flex-1 min-w-0 flex-col bg-[var(--bg-app)]"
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
                  { id: 'edit', label: dict.viewEdit },
                  { id: 'split', label: dict.viewSplit },
                  { id: 'preview', label: dict.viewPreview },
                ] as const
              ).map((mode) => (
                <button
                  key={mode.id}
                  type="button"
                  onClick={() => onChangeViewMode(mode.id)}
                  className={`flex h-full items-center px-2.5 text-[11px] font-medium transition-colors whitespace-nowrap ${
                    viewMode === mode.id
                      ? 'bg-[var(--btn-primary-bg)] text-[var(--btn-primary-text)]'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {mode.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Markdown Formatting & Media Toolbar (h-9 = 36px aligned with ItemListPane Row 2) */}
        {viewMode !== 'preview' && (
          <div className="no-print flex h-9 shrink-0 items-center justify-between gap-2 overflow-x-auto border-b border-[var(--border-strong)] bg-[var(--bg-panel)] px-3">
            <div className="flex shrink-0 items-center gap-1 whitespace-nowrap">
              {item.extension === 'md' && (
                <>
                  <button
                    type="button"
                    onClick={() => insertAtCursor('\n# Heading\n')}
                    className="flex items-center gap-1 border border-transparent px-2 py-1 text-[11px] text-[var(--text-secondary)] hover:border-[var(--border-main)] hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)] transition-colors"
                  >
                    <Heading1 className="h-3.5 w-3.5" />
                    <span>{dict.h1Label}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => insertAtCursor('\n## Subheading\n')}
                    className="flex items-center gap-1 border border-transparent px-2 py-1 text-[11px] text-[var(--text-secondary)] hover:border-[var(--border-main)] hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)] transition-colors"
                  >
                    <Heading2 className="h-3.5 w-3.5" />
                    <span>{dict.h2Label}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => insertAtCursor('\n- Item\n')}
                    className="flex items-center gap-1 border border-transparent px-2 py-1 text-[11px] text-[var(--text-secondary)] hover:border-[var(--border-main)] hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)] transition-colors"
                  >
                    <List className="h-3.5 w-3.5" />
                    <span>{dict.bulletLabel}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => insertAtCursor('\n- [ ] Task\n')}
                    className="flex items-center gap-1 border border-transparent px-2 py-1 text-[11px] text-[var(--text-secondary)] hover:border-[var(--border-main)] hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)] transition-colors"
                  >
                    <CheckSquare className="h-3.5 w-3.5" />
                    <span>{dict.checkLabel}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => insertAtCursor('\n```\n\n```\n', 5)}
                    className="flex items-center gap-1 border border-transparent px-2 py-1 text-[11px] text-[var(--text-secondary)] hover:border-[var(--border-main)] hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)] transition-colors"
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

              <span className="mx-1 h-4 w-px bg-[var(--border-main)]" />

              <button
                type="button"
                disabled={!item.body}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => runCleanText('chat')}
                title={dict.cleanChatTitle}
                className="flex items-center gap-1 border border-[var(--border-main)] bg-[var(--bg-surface)] px-2 py-1 text-[11px] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)] transition-colors whitespace-nowrap disabled:opacity-35"
              >
                <MessageSquare className="h-3 w-3 text-[var(--accent)]" />
                <span>{dict.cleanChatShort}</span>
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
            className={`flex flex-1 min-h-0 flex-col overflow-hidden border ${
              isWhiteboard
                ? 'border-[var(--border-main)] bg-white text-[#000000]'
                : 'border-[var(--border-main)] bg-[var(--bg-input)] text-[var(--text-primary)]'
            }`}
          >
            {/* Prominent Document Title Header Inside Canvas */}
            <div
              className={`shrink-0 border-b px-5 pt-3.5 pb-2.5 ${
                isWhiteboard
                  ? 'border-[#E5E7EB] bg-white'
                  : 'border-[var(--border-main)] bg-[var(--bg-input)]'
              }`}
            >
              <input
                type="text"
                aria-label={dict.titleAria}
                value={item.title}
                onChange={(e) => onUpdateDraft({ title: e.target.value })}
                placeholder={dict.titlePlaceholder}
                style={{
                  fontSize: `${Math.max(18, settings.fontSize + 5)}px`,
                }}
                className={`w-full border-0 bg-transparent p-0 font-bold tracking-tight focus:outline-none ${editorFontClass} ${
                  isWhiteboard
                    ? 'text-[#000000] placeholder-[#9CA3AF]'
                    : 'text-[var(--text-primary)] placeholder-[var(--text-muted)]'
                }`}
              />
            </div>

            <div className="flex flex-1 min-h-0 overflow-hidden">
              {(viewMode === 'edit' || viewMode === 'split') && (
                <div
                  className={`flex flex-1 min-w-0 flex-col ${
                    viewMode === 'split'
                      ? isWhiteboard
                        ? 'border-r border-[#D1D5DB]'
                        : 'border-r border-[var(--border-main)]'
                      : ''
                  }`}
                >
                  <VisualTextEditor
                    ref={bodyEditorRef}
                    itemId={item.id}
                    value={item.body}
                    marks={visualMarks}
                    fontSize={settings.fontSize}
                    fontWeight={settings.fontWeight ?? 400}
                    lineHeight={settings.lineHeight}
                    fontClass={editorFontClass}
                    isWhiteboard={isWhiteboard}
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
                </div>
              )}

              {(viewMode === 'preview' || viewMode === 'split') && (
                <div className="relative flex-1 min-w-0 overflow-hidden">
                  <div
                    ref={previewScrollRef}
                    onWheel={(e) => {
                      if (!isVertical || e.ctrlKey || e.metaKey || e.shiftKey) return;
                      if (Math.abs(e.deltaY) > Math.abs(e.deltaX) && e.deltaY !== 0) {
                        const el = e.currentTarget;
                        if (el.scrollWidth > el.clientWidth) {
                          e.preventDefault();
                          el.scrollLeft -= e.deltaY;
                        }
                      }
                    }}
                    className={`h-full w-full p-6 ${
                      isVertical
                        ? 'overflow-x-auto overflow-y-hidden'
                        : 'overflow-y-auto overflow-x-hidden'
                    } ${
                      isWhiteboard
                        ? 'bg-[#FFFFFF] text-[#000000]'
                        : 'bg-[var(--bg-panel)] text-[var(--text-primary)]'
                    }`}
                  >
                    <MarkdownPreview
                      content={item.body}
                      extension={item.extension}
                      categoryName={item.categoryName}
                      whiteboardMode={isWhiteboard}
                      fontSize={settings.fontSize}
                      fontWeight={settings.fontWeight ?? 400}
                      lineHeight={settings.lineHeight}
                      fontFamily={settings.fontFamily}
                      writingDirection={writingDirection}
                      visualMarks={visualMarks}
                      dict={dict}
                      resolveMediaUrl={resolveMediaUrl}
                      onToggleChecklistLine={handleToggleChecklistLine}
                      onExpandMedia={(src, kind, caption) =>
                        setLightbox({ src, kind, caption })
                      }
                    />
                  </div>
                  <ScrollJumpButtons
                    isVertical={isVertical}
                    isWhiteboard={isWhiteboard}
                    state={previewScrollState}
                    onJumpStart={jumpPreviewToStart}
                    onJumpEnd={jumpPreviewToEnd}
                    startTitle={dict.jumpToStartTitle}
                    endTitle={dict.jumpToEndTitle}
                  />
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
            onClick={onOverwriteSave}
            className="flex items-center justify-center gap-1.5 border border-[var(--border-main)] bg-[var(--bg-surface)] py-2 font-mono-tabular text-[11px] font-semibold text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--bg-elevated)] whitespace-nowrap"
          >
            <Save className="h-3.5 w-3.5" />
            <span>{dict.bottomOverwrite}</span>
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
      </main>
    );
  }
);

EditorPane.displayName = 'EditorPane';
