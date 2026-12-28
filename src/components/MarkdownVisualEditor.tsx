import React, {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { WritingDirection } from '../types/workspace';
import {
  applyVisibleInlineReplacements,
  clearInlineFormatRange,
  detectBlockShortcut,
  findVisibleInlineMatches,
  getInlineVisibleText,
  getSelectionBoldState,
  MdBlock,
  MdBlockType,
  mergePrefixAndVisibleBlocks,
  parseInlineTokens,
  parseMarkdownToBlocks,
  recomputeOlNumbers,
  replaceVisibleInlineRange,
  serializeBlocksToMarkdown,
  sliceContentVisibleRange,
  splitContentAtVisibleOffset,
  splitSuppressedTitlePrefix,
  toggleInlineBoldRange,
  transformInlineTextRange,
} from '../lib/markdownVisual';
import { findMatchRanges } from '../lib/searchHighlight';
import { isVideoPath } from '../lib/markdown';
import {
  hasGeminiCollapsibleMarker,
  normalizeGeminiCollapsibleBlocks,
} from '../lib/textTools';
import { ScrollJumpButtons, useScrollEdgeState } from './ScrollJumpButtons';

export interface MarkdownVisualSelectionInfo {
  hasSelection: boolean;
  activeBold: boolean;
  activeBlockType: MdBlockType | null;
}

export interface MarkdownVisualEditorHandle {
  focus: () => void;
  toggleBlockType: (
    targetType: 'h1' | 'h2' | 'h3' | 'ul' | 'ol' | 'check' | 'code' | 'quote'
  ) => void;
  toggleBold: () => void;
  clearFormatting: () => void;
  insertMarkdown: (snippet: string) => void;
  hasTextSelection: () => boolean;
  transformSelection: (fn: (text: string) => string) => boolean;
  findNextInSelection: (query: string) => {
    found: boolean;
    index: number;
    total: number;
  };
  replaceOneInSelection: (findQuery: string, replaceWith: string) => boolean;
  replaceAllInSelection: (findQuery: string, replaceWith: string) => number;
  resetSelectionFindCursor: () => void;
}

interface MarkdownVisualEditorProps {
  itemId: string;
  categoryName: string;
  value: string;
  documentTitle?: string;
  suppressDuplicateTitle?: boolean;
  fontSize: number;
  fontWeight: number;
  lineHeight: number;
  inkOpacity?: number;
  fontClass: string;
  isWhiteboard: boolean;
  highlightQuery?: string;
  showInactiveSelectionHighlight?: boolean;
  writingDirection?: WritingDirection;
  placeholder: string;
  jumpToStartTitle?: string;
  jumpToEndTitle?: string;
  mediaRemoveTitle?: string;
  checklistToggleTitle?: string;
  codeBlockDefaultLabel?: string;
  codeBlockSelectLabel?: string;
  codeBlockSelectTitle?: string;
  codeBlockCopyLabel?: string;
  codeBlockCopiedLabel?: string;
  resolveMediaUrl: (
    categoryName: string,
    relativePath: string
  ) => Promise<string | null>;
  onStatusNotify?: (msg: string) => void;
  onChangeBody: (nextBody: string) => void;
  onPasteMediaFiles: (files: File[]) => Promise<void>;
  onUndo: () => void;
  onRedo: () => void;
  onSelectionInfoChange?: (info: MarkdownVisualSelectionInfo) => void;
}

interface BlockPoint {
  blockIdx: number;
  offset: number;
}

interface BlockSelection {
  start: BlockPoint;
  end: BlockPoint;
}

function getBlockElements(root: HTMLElement): HTMLElement[] {
  return Array.from(root.children).filter(
    (el): el is HTMLElement => el instanceof HTMLElement
  );
}

function getBlockPlainTextLength(blockEl: HTMLElement): number {
  const type = blockEl.dataset.mdType as MdBlockType | undefined;
  if (type === 'hr' || type === 'media') return 0;

  let len = 0;
  const walk = (node: Node) => {
    if (node.nodeType === Node.TEXT_NODE) {
      len += (node.nodeValue ?? '').length;
    } else if (node.nodeType === Node.ELEMENT_NODE) {
      const el = node as HTMLElement;
      if (el.dataset.mdCodeChrome === 'true') return;
      if (el.tagName === 'BR') {
        if (el.dataset.sentinel !== 'true') len += 1;
        return;
      }
      for (const child of Array.from(el.childNodes)) {
        walk(child);
      }
    }
  };
  walk(blockEl);
  return len;
}

function resolveOffsetInsideBlock(
  blockEl: HTMLElement,
  targetNode: Node,
  targetOffset: number
): number {
  const type = blockEl.dataset.mdType as MdBlockType | undefined;
  if (type === 'hr' || type === 'media') return 0;

  let count = 0;
  let found = false;

  const walk = (parent: Node) => {
    if (found) return;
    if (parent === targetNode && parent.nodeType === Node.TEXT_NODE) {
      count += Math.min(targetOffset, (parent.nodeValue ?? '').length);
      found = true;
      return;
    }
    const children = Array.from(parent.childNodes);
    for (let i = 0; i < children.length; i++) {
      if (parent === targetNode && i === targetOffset) {
        found = true;
        return;
      }
      const child = children[i];
      if (child === targetNode && child.nodeType === Node.TEXT_NODE) {
        count += Math.min(targetOffset, (child.nodeValue ?? '').length);
        found = true;
        return;
      }
      if (child.nodeType === Node.TEXT_NODE) {
        count += (child.nodeValue ?? '').length;
      } else if (child.nodeType === Node.ELEMENT_NODE) {
        const el = child as HTMLElement;
        if (el.dataset.mdCodeChrome === 'true') continue;
        if (el.tagName === 'BR') {
          if (el.dataset.sentinel !== 'true') count += 1;
          continue;
        }
        walk(el);
        if (found) return;
      }
    }
    if (parent === targetNode && targetOffset >= children.length) {
      found = true;
    }
  };

  walk(blockEl);
  return count;
}

function getBlockSelection(root: HTMLElement): BlockSelection | null {
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0) return null;
  const range = sel.getRangeAt(0);
  if (!root.contains(range.startContainer) || !root.contains(range.endContainer)) {
    return null;
  }

  const blockEls = getBlockElements(root);
  if (blockEls.length === 0) return null;

  const resolvePoint = (container: Node, offset: number): BlockPoint => {
    if (container === root) {
      const idx = Math.max(0, Math.min(blockEls.length - 1, offset));
      return {
        blockIdx: idx,
        offset: offset >= blockEls.length ? getBlockPlainTextLength(blockEls[idx]) : 0,
      };
    }
    let cur: Node | null = container;
    while (cur && cur.parentNode !== root) {
      cur = cur.parentNode;
    }
    const blockIdx = cur instanceof HTMLElement ? blockEls.indexOf(cur) : -1;
    if (blockIdx === -1) {
      return { blockIdx: 0, offset: 0 };
    }
    const blockEl = blockEls[blockIdx];
    return {
      blockIdx,
      offset: resolveOffsetInsideBlock(blockEl, container, offset),
    };
  };

  const a = resolvePoint(range.startContainer, range.startOffset);
  const b = resolvePoint(range.endContainer, range.endOffset);
  if (
    a.blockIdx < b.blockIdx ||
    (a.blockIdx === b.blockIdx && a.offset <= b.offset)
  ) {
    return { start: a, end: b };
  }
  return { start: b, end: a };
}

function findDomPointInBlock(
  blockEl: HTMLElement,
  targetOffset: number
): { node: Node; offset: number } {
  const type = blockEl.dataset.mdType as MdBlockType | undefined;
  if (type === 'hr' || type === 'media') {
    return { node: blockEl, offset: 0 };
  }

  const textNodes: Array<{ node: Text; start: number; end: number }> = [];
  let cursor = 0;

  const walk = (parent: Node) => {
    for (const child of Array.from(parent.childNodes)) {
      if (child.nodeType === Node.TEXT_NODE) {
        const val = child.nodeValue ?? '';
        textNodes.push({
          node: child as Text,
          start: cursor,
          end: cursor + val.length,
        });
        cursor += val.length;
      } else if (child.nodeType === Node.ELEMENT_NODE) {
        const el = child as HTMLElement;
        if (el.dataset.mdCodeChrome === 'true') continue;
        if (el.tagName === 'BR') {
          if (el.dataset.sentinel !== 'true') cursor += 1;
          continue;
        }
        walk(el);
      }
    }
  };
  walk(blockEl);

  if (textNodes.length === 0) {
    return { node: blockEl, offset: 0 };
  }

  const clamped = Math.max(0, Math.min(cursor, targetOffset));
  for (const entry of textNodes) {
    if (clamped >= entry.start && clamped <= entry.end) {
      return { node: entry.node, offset: clamped - entry.start };
    }
  }
  const last = textNodes[textNodes.length - 1];
  return { node: last.node, offset: last.node.length };
}

function setBlockSelection(
  root: HTMLElement,
  sel: BlockSelection,
  scrollIntoView = false,
  isVertical = false
): void {
  const blockEls = getBlockElements(root);
  if (blockEls.length === 0) return;

  const sIdx = Math.max(0, Math.min(blockEls.length - 1, sel.start.blockIdx));
  const eIdx = Math.max(0, Math.min(blockEls.length - 1, sel.end.blockIdx));
  const startPt = findDomPointInBlock(blockEls[sIdx], sel.start.offset);
  const endPt = findDomPointInBlock(blockEls[eIdx], sel.end.offset);

  const range = document.createRange();
  range.setStart(startPt.node, startPt.offset);
  range.setEnd(endPt.node, endPt.offset);

  const winSel = window.getSelection();
  if (!winSel) return;
  winSel.removeAllRanges();
  winSel.addRange(range);

  if (scrollIntoView) {
    const rect = range.getBoundingClientRect();
    const box = root.getBoundingClientRect();
    if (rect.height > 0 && box.height > 0) {
      if (isVertical) {
        if (rect.left < box.left + 20 || rect.right > box.right - 20) {
          root.scrollLeft += rect.right - box.right + box.width / 3;
        }
      } else {
        if (rect.top < box.top + 20 || rect.bottom > box.bottom - 20) {
          root.scrollTop += rect.top - box.top - box.height / 3;
        }
      }
    }
  }
}

function serializeDomInline(node: Node): string {
  if (node.nodeType === Node.TEXT_NODE) {
    return node.nodeValue ?? '';
  }
  if (node.nodeType !== Node.ELEMENT_NODE) return '';

  const el = node as HTMLElement;
  if (el.tagName === 'BR') {
    return el.dataset.sentinel === 'true' ? '' : '\n';
  }
  if (el.dataset.searchHit === 'true') {
    return Array.from(el.childNodes).map(serializeDomInline).join('');
  }

  const inner = Array.from(el.childNodes).map(serializeDomInline).join('');
  if (!inner) return '';

  const inlineKind = el.dataset.mdInline;
  if (inlineKind === 'bold' || el.tagName === 'STRONG' || el.tagName === 'B') {
    return `**${inner}**`;
  }
  if (inlineKind === 'italic' || el.tagName === 'EM' || el.tagName === 'I') {
    return `*${inner}*`;
  }
  if (inlineKind === 'code' || el.tagName === 'CODE') {
    return `\`${inner}\``;
  }
  if (inlineKind === 'link' || el.tagName === 'A') {
    const href = el.dataset.mdHref || el.getAttribute('href') || '';
    return href ? `[${inner}](${href})` : inner;
  }
  return inner;
}

function serializeCodeText(el: HTMLElement): string {
  let out = '';
  const walk = (node: Node) => {
    if (node.nodeType === Node.TEXT_NODE) {
      out += node.nodeValue ?? '';
    } else if (node.nodeType === Node.ELEMENT_NODE) {
      const child = node as HTMLElement;
      if (child.dataset.mdCodeChrome === 'true') return;
      if (child.tagName === 'BR') {
        if (child.dataset.sentinel !== 'true') out += '\n';
        return;
      }
      if (
        (child.tagName === 'DIV' || child.tagName === 'P') &&
        out.length > 0 &&
        !out.endsWith('\n')
      ) {
        out += '\n';
      }
      for (const n of Array.from(child.childNodes)) walk(n);
    }
  };
  walk(el);
  return out;
}

function collectBlocksFromDom(root: HTMLElement): MdBlock[] {
  const blocks: MdBlock[] = [];

  for (const child of Array.from(root.childNodes)) {
    if (child.nodeType === Node.TEXT_NODE) {
      const val = (child.nodeValue ?? '').replace(/\r\n?/g, '\n');
      if (val.length > 0) {
        for (const line of val.split('\n')) {
          blocks.push({ type: 'p', content: line });
        }
      }
      continue;
    }
    if (child.nodeType !== Node.ELEMENT_NODE) continue;

    const el = child as HTMLElement;
    const type = (el.dataset.mdType as MdBlockType | undefined) ?? 'p';

    if (type === 'hr') {
      blocks.push({ type: 'hr', content: '' });
      continue;
    }
    if (type === 'media') {
      blocks.push({
        type: 'media',
        content: el.dataset.mdRaw || '',
        mediaAlt: el.dataset.mdAlt || '',
        mediaSrc: el.dataset.mdSrc || '',
      });
      continue;
    }
    if (type === 'code') {
      blocks.push({
        type: 'code',
        lang: el.dataset.mdLang || '',
        content: serializeCodeText(el),
      });
      continue;
    }

    const indent = el.dataset.mdIndent
      ? Math.max(0, Math.min(6, Number(el.dataset.mdIndent) || 0))
      : undefined;
    const checked =
      type === 'check' ? el.dataset.mdChecked === 'true' : undefined;
    const rawInline = Array.from(el.childNodes)
      .map(serializeDomInline)
      .join('')
      .replace(/\r\n?/g, '\n');

    const lines = rawInline.split('\n');
    lines.forEach((line, lineIdx) => {
      if (lineIdx === 0) {
        blocks.push({
          type,
          content: line,
          ...(indent !== undefined ? { indent } : {}),
          ...(checked !== undefined ? { checked } : {}),
        });
      } else {
        blocks.push({ type: 'p', content: line });
      }
    });
  }

  return blocks.length > 0 ? recomputeOlNumbers(blocks) : [{ type: 'p', content: '' }];
}

interface NormalizedCopyRange {
  startIdx: number;
  endIdx: number;
  includeBlockSyntax: (idx: number) => boolean;
  sliceRangeForBlock: (idx: number, len: number) => { start: number; end: number };
}

function getBlockEditableLength(b: MdBlock): number {
  if (b.type === 'hr' || b.type === 'media') return 0;
  if (b.type === 'code') return b.content.length;
  return getInlineVisibleText(b.content).length;
}

interface ResolveCopyRangeOptions {
  allowEmptyBlockCopy?: boolean;
  dragStartedInGutter?: boolean;
  isTripleClick?: boolean;
}

function resolveCopyRange(
  blocks: MdBlock[],
  sel: BlockSelection,
  options: ResolveCopyRangeOptions = {}
): NormalizedCopyRange | null {
  const {
    allowEmptyBlockCopy = false,
    dragStartedInGutter = false,
    isTripleClick = false,
  } = options;
  if (blocks.length === 0) return null;
  const sIdx = Math.max(0, Math.min(blocks.length - 1, sel.start.blockIdx));
  let eIdx = Math.max(sIdx, Math.min(blocks.length - 1, sel.end.blockIdx));
  let endOffset = sel.end.offset;

  if (eIdx > sIdx && endOffset === 0) {
    const endBlock = blocks[eIdx];
    const endLen = endBlock ? getBlockEditableLength(endBlock) : 0;
    const isEndEmptyMarker =
      endLen === 0 &&
      endBlock &&
      (endBlock.type === 'ul' ||
        endBlock.type === 'ol' ||
        endBlock.type === 'check' ||
        endBlock.type === 'quote' ||
        endBlock.type === 'hr' ||
        endBlock.type === 'media');
    if (isTripleClick || !isEndEmptyMarker) {
      eIdx -= 1;
      endOffset = getBlockEditableLength(blocks[eIdx]);
    }
  }

  if (sIdx === eIdx) {
    const b = blocks[sIdx];
    if (!b) return null;
    const visLen = getBlockEditableLength(b);
    if (sel.start.offset === endOffset) {
      const isEmptyMarker =
        visLen === 0 &&
        (b.type === 'ul' ||
          b.type === 'ol' ||
          b.type === 'check' ||
          b.type === 'quote' ||
          b.type === 'hr' ||
          b.type === 'media');
      if (b.type !== 'hr' && b.type !== 'media' && !(allowEmptyBlockCopy && isEmptyMarker)) {
        return null;
      }
      return {
        startIdx: sIdx,
        endIdx: eIdx,
        includeBlockSyntax: () => true,
        sliceRangeForBlock: () => ({ start: 0, end: 0 }),
      };
    }

    const wholeBlock =
      b.type === 'hr' ||
      b.type === 'media' ||
      (sel.start.offset === 0 &&
        (endOffset >= visLen ||
          (dragStartedInGutter &&
            (b.type === 'ul' ||
              b.type === 'ol' ||
              b.type === 'check' ||
              b.type === 'quote'))));

    return {
      startIdx: sIdx,
      endIdx: eIdx,
      includeBlockSyntax: () => wholeBlock,
      sliceRangeForBlock: (_idx, len) => ({
        start: Math.max(0, Math.min(len, sel.start.offset)),
        end: Math.max(0, Math.min(len, endOffset)),
      }),
    };
  }

  return {
    startIdx: sIdx,
    endIdx: eIdx,
    includeBlockSyntax: (idx) => {
      if (idx > sIdx) return true;
      const firstBlock = blocks[sIdx];
      return (
        sel.start.offset === 0 ||
        (dragStartedInGutter &&
          Boolean(
            firstBlock &&
              (firstBlock.type === 'ul' ||
                firstBlock.type === 'ol' ||
                firstBlock.type === 'check' ||
                firstBlock.type === 'quote')
          ))
      );
    },
    sliceRangeForBlock: (idx, len) => ({
      start: idx === sIdx ? Math.max(0, Math.min(len, sel.start.offset)) : 0,
      end: idx === eIdx ? Math.max(0, Math.min(len, endOffset)) : len,
    }),
  };
}

function updateMarkerSelectionHighlight(
  root: HTMLElement | null,
  sel: BlockSelection | null,
  blocks?: MdBlock[],
  options: ResolveCopyRangeOptions = {}
): void {
  if (!root) return;
  const blockEls = getBlockElements(root);
  const parsedBlocks = blocks ?? collectBlocksFromDom(root);
  const copyRange = sel ? resolveCopyRange(parsedBlocks, sel, options) : null;

  blockEls.forEach((el, idx) => {
    const shouldHighlight =
      copyRange !== null &&
      idx >= copyRange.startIdx &&
      idx <= copyRange.endIdx &&
      copyRange.includeBlockSyntax(idx);
    if (shouldHighlight) {
      el.dataset.mdMarkerSelected = 'true';
    } else if (el.dataset.mdMarkerSelected) {
      delete el.dataset.mdMarkerSelected;
    }
  });
}

export const MarkdownVisualEditor = forwardRef<
  MarkdownVisualEditorHandle,
  MarkdownVisualEditorProps
>(
  (
    {
      itemId,
      categoryName,
      value,
      documentTitle = '',
      suppressDuplicateTitle = false,
      fontSize,
      fontWeight,
      lineHeight,
      inkOpacity = 100,
      fontClass,
      isWhiteboard,
      highlightQuery = '',
      showInactiveSelectionHighlight = false,
      writingDirection = 'horizontal',
      placeholder,
      jumpToStartTitle = '一番前へ移動',
      jumpToEndTitle = '一番後ろへ移動',
      mediaRemoveTitle = '削除',
      checklistToggleTitle = '切り替え',
      codeBlockDefaultLabel = 'PROMPT / CODE',
      codeBlockSelectLabel = '選択',
      codeBlockSelectTitle = '枠内のテキストをすべて選択',
      codeBlockCopyLabel = 'コピー',
      codeBlockCopiedLabel = 'コピー済',
      resolveMediaUrl,
      onStatusNotify,
      onChangeBody,
      onPasteMediaFiles,
      onUndo,
      onRedo,
      onSelectionInfoChange,
    },
    ref
  ) => {
    const isVertical = writingDirection === 'vertical';
    const editableRef = useRef<HTMLDivElement | null>(null);
    const {
      state: scrollState,
      measure: measureScroll,
      jumpToStart,
      jumpToEnd,
    } = useScrollEdgeState(editableRef, isVertical, [
      itemId,
      value,
      fontSize,
      fontWeight,
      lineHeight,
      fontClass,
    ]);

    const composingRef = useRef(false);
    const domSigRef = useRef<string>('');
    const prevItemIdRef = useRef<string>(itemId);
    const prevIsVerticalRef = useRef<boolean>(isVertical);
    const pendingSelectionRef = useRef<{
      sel: BlockSelection;
      scrollIntoView?: boolean;
      forceFocus?: boolean;
    } | null>(null);
    const lastSelectionRef = useRef<BlockSelection>({
      start: { blockIdx: 0, offset: 0 },
      end: { blockIdx: 0, offset: 0 },
    });
    const [editorFocused, setEditorFocused] = useState(false);
    const [inactiveSel, setInactiveSel] = useState<BlockSelection | null>(null);
    const selFindCursorRef = useRef<{ blockIdx: number; offset: number } | null>(
      null
    );
    const activeSelFindMatchRef = useRef<{
      blockIdx: number;
      start: number;
      end: number;
      query: string;
    } | null>(null);
    const pendingCheckToggleRef = useRef<{
      blockIdx: number;
      x: number;
      y: number;
    } | null>(null);
    const dragStartedInGutterRef = useRef(false);
    const tripleClickRef = useRef(false);

    const latestValueRef = useRef(value);
    latestValueRef.current = value;
    const latestTitleRef = useRef(documentTitle);
    latestTitleRef.current = documentTitle;
    const latestSuppressTitleRef = useRef(suppressDuplicateTitle);
    latestSuppressTitleRef.current = suppressDuplicateTitle;
    const latestItemIdRef = useRef(itemId);
    latestItemIdRef.current = itemId;

    const getSplitBlocks = useCallback((rawMd: string) => {
      return splitSuppressedTitlePrefix(
        parseMarkdownToBlocks(rawMd),
        latestTitleRef.current,
        latestSuppressTitleRef.current
      );
    }, []);

    const [mediaUrlMap, setMediaUrlMap] = useState<Record<string, string>>({});
    const mediaUrlMapRef = useRef<Record<string, string>>({});
    mediaUrlMapRef.current = mediaUrlMap;

    useEffect(() => {
      const blocks = parseMarkdownToBlocks(value);
      const localPaths = blocks
        .filter(
          (b) =>
            b.type === 'media' &&
            b.mediaSrc &&
            (b.mediaSrc.startsWith('assets/') || b.mediaSrc.startsWith('./assets/'))
        )
        .map((b) => b.mediaSrc!);

      if (localPaths.length === 0) return;
      let cancelled = false;
      Promise.all(
        localPaths.map(async (src) => {
          const url = await resolveMediaUrl(categoryName, src);
          return { src, url };
        })
      ).then((results) => {
        if (cancelled) return;
        setMediaUrlMap((prev) => {
          let changed = false;
          const next = { ...prev };
          for (const { src, url } of results) {
            if (url && next[src] !== url) {
              next[src] = url;
              changed = true;
            }
          }
          return changed ? next : prev;
        });
      });
      return () => {
        cancelled = true;
      };
    }, [value, categoryName, resolveMediaUrl]);

    const emitSelectionInfo = useCallback(
      (sel: BlockSelection, blocksOverride?: MdBlock[]) => {
        if (!onSelectionInfoChange) return;
        const blocks =
          blocksOverride ?? getSplitBlocks(latestValueRef.current).visibleBlocks;
        const sBlock = blocks[sel.start.blockIdx];
        const eBlock = blocks[sel.end.blockIdx];
        const hasSelection =
          sel.start.blockIdx !== sel.end.blockIdx ||
          sel.start.offset !== sel.end.offset;

        let activeBold = false;
        if (
          hasSelection &&
          sel.start.blockIdx === sel.end.blockIdx &&
          sBlock &&
          sBlock.type !== 'code' &&
          sBlock.type !== 'hr' &&
          sBlock.type !== 'media'
        ) {
          activeBold = getSelectionBoldState(
            sBlock.content,
            sel.start.offset,
            sel.end.offset
          );
        }

        const activeBlockType =
          sBlock && (!eBlock || sel.start.blockIdx === sel.end.blockIdx)
            ? sBlock.type
            : sBlock?.type ?? null;

        onSelectionInfoChange({
          hasSelection,
          activeBold,
          activeBlockType,
        });
      },
      [getSplitBlocks, onSelectionInfoChange]
    );

    const applyBlocksUpdate = useCallback(
      (
        nextBlocks: MdBlock[],
        nextSel: BlockSelection,
        scrollIntoView = false,
        focusEditor = true
      ) => {
        const normalizedVisible =
          nextBlocks.length > 0
            ? recomputeOlNumbers(nextBlocks)
            : [{ type: 'p' as const, content: '' }];
        const { prefixBlocks } = getSplitBlocks(latestValueRef.current);
        const fullBlocks = mergePrefixAndVisibleBlocks(
          prefixBlocks,
          normalizedVisible
        );
        const nextMd = serializeBlocksToMarkdown(fullBlocks);
        lastSelectionRef.current = nextSel;
        setInactiveSel(nextSel);
        pendingSelectionRef.current = {
          sel: nextSel,
          scrollIntoView,
          forceFocus: focusEditor,
        };
        emitSelectionInfo(nextSel, normalizedVisible);
        if (nextMd !== latestValueRef.current) {
          onChangeBody(nextMd);
        } else {
          // Force DOM sync if visual attributes changed without changing string
          domSigRef.current = '';
        }
      },
      [emitSelectionInfo, getSplitBlocks, onChangeBody]
    );

    const syncDom = useCallback(
      (force = false) => {
        const el = editableRef.current;
        const itemSwitched = prevItemIdRef.current !== itemId;
        if (itemSwitched) {
          composingRef.current = false;
        }
        if (!el || composingRef.current) return;

        const { visibleBlocks: blocks } = splitSuppressedTitlePrefix(
          parseMarkdownToBlocks(value),
          documentTitle,
          suppressDuplicateTitle
        );

        const getBlockVisLen = (b: MdBlock | undefined) => {
          if (!b || b.type === 'hr' || b.type === 'media') return 0;
          if (b.type === 'code') return b.content.length;
          return getInlineVisibleText(b.content).length;
        };

        let activeScopeSel: BlockSelection | null = null;
        if (
          showInactiveSelectionHighlight &&
          !editorFocused &&
          inactiveSel &&
          blocks.length > 0
        ) {
          const maxIdx = blocks.length - 1;
          const sIdx = Math.max(0, Math.min(maxIdx, inactiveSel.start.blockIdx));
          const eIdx = Math.max(sIdx, Math.min(maxIdx, inactiveSel.end.blockIdx));
          const sOff = Math.max(
            0,
            Math.min(getBlockVisLen(blocks[sIdx]), inactiveSel.start.offset)
          );
          const eOff = Math.max(
            0,
            Math.min(getBlockVisLen(blocks[eIdx]), inactiveSel.end.offset)
          );
          if (sIdx < eIdx || (sIdx === eIdx && sOff < eOff)) {
            activeScopeSel = {
              start: { blockIdx: sIdx, offset: sOff },
              end: { blockIdx: eIdx, offset: eOff },
            };
          }
        }

        const trimmedQ = highlightQuery.trim().toLowerCase();
        const sig = JSON.stringify({
          value,
          fontSize,
          trimmedQ,
          isWhiteboard,
          mediaUrlMap,
          suppressedTitle: suppressDuplicateTitle ? documentTitle : '',
          activeScopeSel,
        });

        if (!force && !itemSwitched && domSigRef.current === sig) {
          if (pendingSelectionRef.current) {
            const p = pendingSelectionRef.current;
            pendingSelectionRef.current = null;
            if (p.forceFocus || document.activeElement === el) {
              if (p.forceFocus) el.focus({ preventScroll: true });
              setBlockSelection(el, p.sel, p.scrollIntoView, isVertical);
              lastSelectionRef.current = p.sel;
              emitSelectionInfo(p.sel);
            }
          }
          return;
        }

        const directionSwitched = prevIsVerticalRef.current !== isVertical;
        const prevScrollTop =
          itemSwitched || directionSwitched || isVertical ? 0 : el.scrollTop;
        const prevScrollLeft =
          itemSwitched || directionSwitched ? 0 : el.scrollLeft;
        prevItemIdRef.current = itemId;
        prevIsVerticalRef.current = isVertical;

        const frag = document.createDocumentFragment();
        const hitClass = isWhiteboard
          ? 'ssb-search-hit ssb-search-hit-wb'
          : 'ssb-search-hit ssb-search-hit-dark';
        let globalHitCounter = 0;

        const appendHighlightedText = (
          parent: Node,
          text: string,
          visStart = 0,
          blockScope: { start: number; end: number } | null = null
        ) => {
          const visEnd = visStart + text.length;
          if (!text) return;
          const ranges = trimmedQ ? findMatchRanges(text, highlightQuery) : [];
          const hasScope = Boolean(
            blockScope && blockScope.end > visStart && blockScope.start < visEnd
          );

          if (ranges.length === 0 && !hasScope) {
            parent.appendChild(document.createTextNode(text));
            return;
          }

          const cuts = new Set<number>([0, text.length]);
          for (const hr of ranges) {
            cuts.add(Math.max(0, hr.start));
            cuts.add(Math.min(text.length, hr.end));
          }
          if (hasScope && blockScope) {
            cuts.add(Math.max(0, blockScope.start - visStart));
            cuts.add(Math.min(text.length, blockScope.end - visStart));
          }

          const sortedCuts = Array.from(cuts).sort((a, b) => a - b);
          const hitIndexByRange = new Map<number, number>();
          ranges.forEach((_, i) => {
            hitIndexByRange.set(i, globalHitCounter++);
          });

          for (let i = 0; i < sortedCuts.length - 1; i++) {
            const a = sortedCuts[i];
            const b = sortedCuts[i + 1];
            if (a >= b) continue;

            const sliceText = text.slice(a, b);
            const rIdx = ranges.findIndex((hr) => hr.start <= a && b <= hr.end);
            const inScope = Boolean(
              hasScope &&
                blockScope &&
                visStart + a >= blockScope.start &&
                visStart + b <= blockScope.end
            );

            let node: Node = document.createTextNode(sliceText);
            if (rIdx !== -1) {
              const hitSpan = document.createElement('span');
              hitSpan.dataset.searchHit = 'true';
              hitSpan.dataset.hitIndex = String(hitIndexByRange.get(rIdx) ?? 0);
              hitSpan.className = hitClass;
              hitSpan.appendChild(node);
              node = hitSpan;
            }
            if (inScope) {
              const selSpan = document.createElement('span');
              selSpan.className = 'ssb-scope-selection';
              selSpan.appendChild(node);
              node = selSpan;
            }
            parent.appendChild(node);
          }
        };

        blocks.forEach((block, idx) => {
          let blockScope: { start: number; end: number } | null = null;
          let wholeEmptyBlockScoped = false;
          if (
            activeScopeSel &&
            idx >= activeScopeSel.start.blockIdx &&
            idx <= activeScopeSel.end.blockIdx
          ) {
            const visLen = getBlockVisLen(block);
            const bStart =
              idx === activeScopeSel.start.blockIdx
                ? activeScopeSel.start.offset
                : 0;
            const bEnd =
              idx === activeScopeSel.end.blockIdx
                ? activeScopeSel.end.offset
                : visLen;
            if (bStart < bEnd) {
              blockScope = { start: bStart, end: bEnd };
            } else if (idx < activeScopeSel.end.blockIdx) {
              wholeEmptyBlockScoped = true;
            }
          }

          if (block.type === 'code') {
            const pre = document.createElement('pre');
            pre.className = 'md-vis-block';
            pre.dataset.mdIdx = String(idx);
            pre.dataset.mdType = 'code';
            if (block.lang) pre.dataset.mdLang = block.lang;
            if (wholeEmptyBlockScoped) pre.dataset.mdScopeSelected = 'true';

            const chrome = document.createElement('div');
            chrome.className = 'md-vis-code-chrome';
            chrome.contentEditable = 'false';
            chrome.dataset.mdCodeChrome = 'true';

            const labelEl = document.createElement('span');
            labelEl.className = 'md-vis-code-label';
            labelEl.textContent = block.lang
              ? block.lang.toUpperCase()
              : codeBlockDefaultLabel;
            chrome.appendChild(labelEl);

            const actionsEl = document.createElement('div');
            actionsEl.className = 'md-vis-code-actions';

            const selectBtn = document.createElement('button');
            selectBtn.type = 'button';
            selectBtn.className = 'md-vis-code-btn';
            selectBtn.dataset.mdSelectCode = String(idx);
            selectBtn.title = codeBlockSelectTitle;
            selectBtn.textContent = codeBlockSelectLabel;
            actionsEl.appendChild(selectBtn);

            const copyBtn = document.createElement('button');
            copyBtn.type = 'button';
            copyBtn.className = 'md-vis-code-btn';
            copyBtn.dataset.mdCopyCode = String(idx);
            copyBtn.textContent = codeBlockCopyLabel;
            actionsEl.appendChild(copyBtn);

            chrome.appendChild(actionsEl);
            pre.appendChild(chrome);

            if (!block.content) {
              const br = document.createElement('br');
              br.dataset.sentinel = 'true';
              pre.appendChild(br);
            } else {
              appendHighlightedText(pre, block.content, 0, blockScope);
              if (block.content.endsWith('\n')) {
                const br = document.createElement('br');
                br.dataset.sentinel = 'true';
                pre.appendChild(br);
              }
            }
            frag.appendChild(pre);
            return;
          }

          if (block.type === 'media') {
            const card = document.createElement('div');
            card.className =
              'md-vis-block my-2 flex items-center gap-2.5 border border-[var(--md-border)] bg-[var(--md-surface)] px-2.5 py-1.5 select-none';
            card.contentEditable = 'false';
            card.dataset.mdIdx = String(idx);
            card.dataset.mdType = 'media';
            card.dataset.mdRaw = block.content;
            card.dataset.mdAlt = block.mediaAlt ?? '';
            card.dataset.mdSrc = block.mediaSrc ?? '';

            const src = block.mediaSrc ?? '';
            const resolved = mediaUrlMap[src] || (src.startsWith('http') ? src : '');
            const isVid = isVideoPath(src);

            if (resolved && !isVid && !src.includes('youtu')) {
              const img = document.createElement('img');
              img.src = resolved;
              img.alt = block.mediaAlt || src;
              img.referrerPolicy = 'no-referrer';
              img.className =
                'h-9 w-9 shrink-0 border border-[var(--md-border)] object-cover bg-black/10';
              card.appendChild(img);
            } else {
              const badge = document.createElement('span');
              badge.className =
                'flex h-9 w-9 shrink-0 items-center justify-center border border-[var(--md-border)] bg-[var(--md-code-bg)] font-mono-tabular text-[10px] font-semibold text-[var(--md-muted)]';
              badge.textContent = isVid ? 'VID' : src.includes('youtu') ? 'YT' : 'IMG';
              card.appendChild(badge);
            }

            const meta = document.createElement('div');
            meta.className = 'min-w-0 flex-1';
            const titleEl = document.createElement('div');
            titleEl.className =
              'truncate text-xs font-medium text-[var(--md-fg)]';
            titleEl.textContent = block.mediaAlt || src;
            const pathEl = document.createElement('div');
            pathEl.className =
              'truncate font-mono-tabular text-[10px] text-[var(--md-muted)]';
            pathEl.textContent = src;
            meta.appendChild(titleEl);
            meta.appendChild(pathEl);
            card.appendChild(meta);

            const delBtn = document.createElement('button');
            delBtn.type = 'button';
            delBtn.dataset.mdRemoveMedia = String(idx);
            delBtn.title = mediaRemoveTitle;
            delBtn.className =
              'shrink-0 border border-[var(--md-border)] px-2 py-0.5 text-[11px] text-[var(--md-muted)] hover:border-[#DC2626] hover:text-[#DC2626]';
            delBtn.textContent = '×';
            card.appendChild(delBtn);

            frag.appendChild(card);
            return;
          }

          const div = document.createElement('div');
          div.className = 'md-vis-block';
          div.dataset.mdIdx = String(idx);
          div.dataset.mdType = block.type;
          if (wholeEmptyBlockScoped) {
            div.dataset.mdScopeSelected = 'true';
          }

          if (
            block.type === 'ul' ||
            block.type === 'ol' ||
            block.type === 'check'
          ) {
            const indent = Math.max(0, Math.min(6, block.indent ?? 0));
            div.dataset.mdIndent = String(indent);
            div.style.setProperty('--md-indent', String(indent));
            if (block.type === 'ol') {
              div.dataset.olNum = String(block.olNumber ?? 1);
            }
            if (block.type === 'check') {
              div.dataset.mdChecked = block.checked ? 'true' : 'false';
              div.title = checklistToggleTitle;
            }
          }

          if (block.type === 'hr') {
            const br = document.createElement('br');
            br.dataset.sentinel = 'true';
            div.appendChild(br);
            frag.appendChild(div);
            return;
          }

          const tokens = parseInlineTokens(block.content);
          if (tokens.length === 0) {
            const br = document.createElement('br');
            br.dataset.sentinel = 'true';
            div.appendChild(br);
          } else {
            let tokVisOffset = 0;
            for (const tok of tokens) {
              if (tok.linkHref) {
                const a = document.createElement('a');
                a.dataset.mdInline = 'link';
                a.dataset.mdHref = tok.linkHref;
                a.href = tok.linkHref;
                a.className = 'md-vis-inline-link';
                a.title = tok.linkHref;
                appendHighlightedText(a, tok.text, tokVisOffset, blockScope);
                div.appendChild(a);
              } else if (tok.code) {
                const code = document.createElement('code');
                code.dataset.mdInline = 'code';
                code.className = 'md-vis-inline-code';
                appendHighlightedText(code, tok.text, tokVisOffset, blockScope);
                div.appendChild(code);
              } else if (tok.bold) {
                const strong = document.createElement('strong');
                strong.dataset.mdInline = 'bold';
                strong.className = 'md-vis-inline-bold';
                appendHighlightedText(strong, tok.text, tokVisOffset, blockScope);
                div.appendChild(strong);
              } else if (tok.italic) {
                const em = document.createElement('em');
                em.dataset.mdInline = 'italic';
                em.className = 'md-vis-inline-italic';
                appendHighlightedText(em, tok.text, tokVisOffset, blockScope);
                div.appendChild(em);
              } else {
                appendHighlightedText(div, tok.text, tokVisOffset, blockScope);
              }
              tokVisOffset += tok.text.length;
            }
          }

          frag.appendChild(div);
        });

        el.replaceChildren(frag);
        domSigRef.current = sig;
        el.scrollTop = prevScrollTop;
        el.scrollLeft = prevScrollLeft;

        if (itemSwitched) {
          pendingSelectionRef.current = null;
          const zeroSel: BlockSelection = {
            start: { blockIdx: 0, offset: 0 },
            end: { blockIdx: 0, offset: 0 },
          };
          lastSelectionRef.current = zeroSel;
          setInactiveSel(null);
          selFindCursorRef.current = null;
          activeSelFindMatchRef.current = null;
          updateMarkerSelectionHighlight(el, null, blocks);
          emitSelectionInfo(zeroSel, blocks);
        } else if (pendingSelectionRef.current) {
          const p = pendingSelectionRef.current;
          pendingSelectionRef.current = null;
          if (p.forceFocus || document.activeElement === el) {
            if (p.forceFocus) el.focus({ preventScroll: true });
            setBlockSelection(el, p.sel, p.scrollIntoView, isVertical);
            lastSelectionRef.current = p.sel;
            updateMarkerSelectionHighlight(el, p.sel, blocks);
            emitSelectionInfo(p.sel, blocks);
          } else {
            lastSelectionRef.current = p.sel;
            emitSelectionInfo(p.sel, blocks);
          }
        } else if (document.activeElement === el) {
          updateMarkerSelectionHighlight(el, getBlockSelection(el), blocks);
        } else {
          const maxIdx = Math.max(0, blocks.length - 1);
          const cur = lastSelectionRef.current;
          const csIdx = Math.max(0, Math.min(maxIdx, cur.start.blockIdx));
          const ceIdx = Math.max(csIdx, Math.min(maxIdx, cur.end.blockIdx));
          const csOff = Math.max(0, Math.min(getBlockVisLen(blocks[csIdx]), cur.start.offset));
          const ceOff = Math.max(0, Math.min(getBlockVisLen(blocks[ceIdx]), cur.end.offset));
          if (
            csIdx !== cur.start.blockIdx ||
            ceIdx !== cur.end.blockIdx ||
            csOff !== cur.start.offset ||
            ceOff !== cur.end.offset
          ) {
            const clamped: BlockSelection = {
              start: { blockIdx: csIdx, offset: csOff },
              end: { blockIdx: ceIdx, offset: ceOff },
            };
            lastSelectionRef.current = clamped;
            setInactiveSel(clamped);
            emitSelectionInfo(clamped, blocks);
          }
        }
        requestAnimationFrame(measureScroll);
      },
      [
        value,
        documentTitle,
        suppressDuplicateTitle,
        fontSize,
        highlightQuery,
        showInactiveSelectionHighlight,
        editorFocused,
        inactiveSel,
        isWhiteboard,
        mediaUrlMap,
        itemId,
        isVertical,
        mediaRemoveTitle,
        checklistToggleTitle,
        emitSelectionInfo,
        measureScroll,
      ]
    );

    useLayoutEffect(() => {
      syncDom(false);
      const el = editableRef.current;
      if (!el) return;
      if (prevIsVerticalRef.current !== isVertical) {
        prevIsVerticalRef.current = isVertical;
        el.scrollTop = 0;
        el.scrollLeft = 0;
        requestAnimationFrame(measureScroll);
      } else if (isVertical && el.scrollTop !== 0) {
        el.scrollTop = 0;
      }
    }, [syncDom, isVertical, measureScroll]);

    useEffect(() => {
      const handleSelectionChange = () => {
        const el = editableRef.current;
        if (!el || composingRef.current) return;
        if (document.activeElement !== el) {
          updateMarkerSelectionHighlight(el, null);
          return;
        }
        const sel = getBlockSelection(el);
        if (!sel) {
          updateMarkerSelectionHighlight(el, null);
          return;
        }
        lastSelectionRef.current = sel;
        updateMarkerSelectionHighlight(el, sel, undefined, {
          dragStartedInGutter: dragStartedInGutterRef.current,
          isTripleClick: tripleClickRef.current,
        });
        emitSelectionInfo(sel);
      };
      document.addEventListener('selectionchange', handleSelectionChange);
      return () =>
        document.removeEventListener('selectionchange', handleSelectionChange);
    }, [emitSelectionInfo]);

    const getActiveSelection = useCallback((): BlockSelection => {
      const el = editableRef.current;
      if (el && document.activeElement === el) {
        const live = getBlockSelection(el);
        if (live) {
          lastSelectionRef.current = live;
          return live;
        }
      }
      return lastSelectionRef.current;
    }, []);

    const toggleBlockTypeAction = useCallback(
      (
        targetType:
          | 'h1'
          | 'h2'
          | 'h3'
          | 'ul'
          | 'ol'
          | 'check'
          | 'code'
          | 'quote'
      ) => {
        const { visibleBlocks: blocks } = getSplitBlocks(latestValueRef.current);
        const sel = getActiveSelection();
        const sIdx = Math.max(0, Math.min(blocks.length - 1, sel.start.blockIdx));
        const eIdx = Math.max(sIdx, Math.min(blocks.length - 1, sel.end.blockIdx));

        if (targetType === 'code') {
          const cur = blocks[sIdx];
          if (cur?.type === 'code') {
            const replacement = cur.content
              .split('\n')
              .map((line) => ({ type: 'p' as const, content: line }));
            const next = [
              ...blocks.slice(0, sIdx),
              ...replacement,
              ...blocks.slice(sIdx + 1),
            ];
            applyBlocksUpdate(next, {
              start: { blockIdx: sIdx, offset: 0 },
              end: { blockIdx: sIdx, offset: 0 },
            });
            return;
          }
          const selectedBlocks = blocks.slice(sIdx, eIdx + 1);
          const joined = selectedBlocks
            .map((b) => (b.type === 'code' ? b.content : getInlineVisibleText(b.content)))
            .join('\n');
          const next = [
            ...blocks.slice(0, sIdx),
            { type: 'code' as const, lang: '', content: joined },
            ...blocks.slice(eIdx + 1),
          ];
          applyBlocksUpdate(next, {
            start: { blockIdx: sIdx, offset: 0 },
            end: { blockIdx: sIdx, offset: 0 },
          });
          return;
        }

        const allAlreadyTarget = blocks
          .slice(sIdx, eIdx + 1)
          .every((b) => b.type === targetType);

        const next = blocks.map((b, idx) => {
          if (idx < sIdx || idx > eIdx) return b;
          if (b.type === 'hr' || b.type === 'media' || b.type === 'code') {
            return b;
          }
          if (allAlreadyTarget) {
            return { type: 'p' as const, content: b.content };
          }
          return {
            type: targetType,
            content: b.content,
            ...(targetType === 'ul' ||
            targetType === 'ol' ||
            targetType === 'check'
              ? { indent: b.indent ?? 0 }
              : {}),
            ...(targetType === 'check'
              ? { checked: b.checked ?? false }
              : {}),
          };
        });

        applyBlocksUpdate(next, sel);
      },
      [applyBlocksUpdate, getActiveSelection, getSplitBlocks]
    );

    const toggleBoldAction = useCallback(() => {
      const { visibleBlocks: blocks } = getSplitBlocks(latestValueRef.current);
      const sel = getActiveSelection();
      if (
        sel.start.blockIdx === sel.end.blockIdx &&
        sel.start.offset >= sel.end.offset
      ) {
        return;
      }

      if (sel.start.blockIdx === sel.end.blockIdx) {
        const b = blocks[sel.start.blockIdx];
        if (!b || b.type === 'code' || b.type === 'hr' || b.type === 'media') {
          return;
        }
        const nextContent = toggleInlineBoldRange(
          b.content,
          sel.start.offset,
          sel.end.offset
        );
        const next = blocks.map((item, idx) =>
          idx === sel.start.blockIdx ? { ...item, content: nextContent } : item
        );
        applyBlocksUpdate(next, sel);
        return;
      }

      const next = blocks.map((b, idx) => {
        if (idx < sel.start.blockIdx || idx > sel.end.blockIdx) return b;
        if (b.type === 'code' || b.type === 'hr' || b.type === 'media') return b;
        const visLen = getInlineVisibleText(b.content).length;
        const start = idx === sel.start.blockIdx ? sel.start.offset : 0;
        const end = idx === sel.end.blockIdx ? sel.end.offset : visLen;
        if (start >= end) return b;
        return { ...b, content: toggleInlineBoldRange(b.content, start, end) };
      });
      applyBlocksUpdate(next, sel);
    }, [applyBlocksUpdate, getActiveSelection, getSplitBlocks]);

    const clearFormattingAction = useCallback(() => {
      const { visibleBlocks: blocks } = getSplitBlocks(latestValueRef.current);
      const sel = getActiveSelection();
      const sIdx = Math.max(0, Math.min(blocks.length - 1, sel.start.blockIdx));
      const eIdx = Math.max(sIdx, Math.min(blocks.length - 1, sel.end.blockIdx));
      const hasRange =
        sIdx !== eIdx || sel.start.offset !== sel.end.offset;

      if (!hasRange) {
        const b = blocks[sIdx];
        if (!b || b.type === 'hr' || b.type === 'media') return;
        const nextContent =
          b.type === 'code' ? b.content : clearInlineFormatRange(b.content, 0, 0);
        const next = blocks.map((item, idx) =>
          idx === sIdx ? { type: 'p' as const, content: nextContent } : item
        );
        applyBlocksUpdate(next, sel);
        return;
      }

      const next = blocks.map((b, idx) => {
        if (idx < sIdx || idx > eIdx) return b;
        if (b.type === 'code' || b.type === 'hr' || b.type === 'media') return b;
        const visLen = getInlineVisibleText(b.content).length;
        const start = idx === sIdx ? sel.start.offset : 0;
        const end = idx === eIdx ? sel.end.offset : visLen;
        return {
          ...b,
          content: clearInlineFormatRange(b.content, start, end),
        };
      });
      applyBlocksUpdate(next, sel);
    }, [applyBlocksUpdate, getActiveSelection, getSplitBlocks]);

    const insertMarkdownAction = useCallback(
      (snippet: string) => {
        const clean = snippet.replace(/^\n+|\n+$/g, '');
        if (!clean) return;
        const { visibleBlocks: blocks } = getSplitBlocks(latestValueRef.current);
        const sel = getActiveSelection();
        const insertBlocks = parseMarkdownToBlocks(clean);
        const targetIdx = Math.max(
          0,
          Math.min(blocks.length - 1, sel.end.blockIdx)
        );
        const cur = blocks[targetIdx];

        if (
          cur &&
          cur.type === 'p' &&
          getInlineVisibleText(cur.content) === ''
        ) {
          const next = [
            ...blocks.slice(0, targetIdx),
            ...insertBlocks,
            ...blocks.slice(targetIdx + 1),
          ];
          const lastIdx = targetIdx + insertBlocks.length - 1;
          const lastBlock = next[lastIdx];
          const endOff =
            lastBlock.type === 'media' || lastBlock.type === 'hr'
              ? 0
              : getInlineVisibleText(lastBlock.content).length;
          applyBlocksUpdate(
            next,
            {
              start: { blockIdx: lastIdx, offset: endOff },
              end: { blockIdx: lastIdx, offset: endOff },
            },
            true
          );
          return;
        }

        const next = [
          ...blocks.slice(0, targetIdx + 1),
          ...insertBlocks,
          ...blocks.slice(targetIdx + 1),
        ];
        const lastIdx = targetIdx + insertBlocks.length;
        const lastBlock = next[lastIdx];
        const endOff =
          lastBlock.type === 'media' || lastBlock.type === 'hr'
            ? 0
            : getInlineVisibleText(lastBlock.content).length;
        applyBlocksUpdate(
          next,
          {
            start: { blockIdx: lastIdx, offset: endOff },
            end: { blockIdx: lastIdx, offset: endOff },
          },
          true
        );
      },
      [applyBlocksUpdate, getActiveSelection, getSplitBlocks]
    );

    useImperativeHandle(
      ref,
      () => ({
        focus() {
          editableRef.current?.focus();
        },
        toggleBlockType: toggleBlockTypeAction,
        toggleBold: toggleBoldAction,
        clearFormatting: clearFormattingAction,
        insertMarkdown: insertMarkdownAction,
        hasTextSelection() {
          const sel = getActiveSelection();
          return (
            sel.start.blockIdx !== sel.end.blockIdx ||
            sel.start.offset !== sel.end.offset
          );
        },
        transformSelection(fn: (text: string) => string): boolean {
          const sel = getActiveSelection();
          if (
            sel.start.blockIdx === sel.end.blockIdx &&
            sel.start.offset >= sel.end.offset
          ) {
            return false;
          }
          const { visibleBlocks: blocks } = getSplitBlocks(
            latestValueRef.current
          );
          let nextEndOffset = sel.end.offset;
          const next = blocks.map((b, idx) => {
            if (idx < sel.start.blockIdx || idx > sel.end.blockIdx) return b;
            if (b.type === 'hr' || b.type === 'media') return b;
            if (b.type === 'code') {
              const start = idx === sel.start.blockIdx ? sel.start.offset : 0;
              const end =
                idx === sel.end.blockIdx ? sel.end.offset : b.content.length;
              const conv = fn(b.content.slice(start, end));
              if (idx === sel.end.blockIdx) {
                nextEndOffset = start + conv.length;
              }
              return {
                ...b,
                content:
                  b.content.slice(0, start) + conv + b.content.slice(end),
              };
            }
            const visLen = getInlineVisibleText(b.content).length;
            const start = idx === sel.start.blockIdx ? sel.start.offset : 0;
            const end = idx === sel.end.blockIdx ? sel.end.offset : visLen;
            const res = transformInlineTextRange(b.content, start, end, fn);
            if (idx === sel.end.blockIdx) {
              nextEndOffset = res.nextEnd;
            }
            return { ...b, content: res.nextContent };
          });
          applyBlocksUpdate(next, {
            start: sel.start,
            end: { blockIdx: sel.end.blockIdx, offset: nextEndOffset },
          });
          return true;
        },
        resetSelectionFindCursor() {
          selFindCursorRef.current = null;
          activeSelFindMatchRef.current = null;
        },
        findNextInSelection(query: string) {
          if (!query) return { found: false, index: 0, total: 0 };
          const sel = getActiveSelection();
          if (
            sel.start.blockIdx === sel.end.blockIdx &&
            sel.start.offset >= sel.end.offset
          ) {
            return { found: false, index: 0, total: 0 };
          }
          const { visibleBlocks: blocks } = getSplitBlocks(
            latestValueRef.current
          );
          const trimmed = query.trim();
          const effectiveQ = trimmed || query;
          const lowerQ = effectiveQ.toLowerCase();
          const matches: Array<{ blockIdx: number; start: number; end: number }> =
            [];

          for (
            let idx = sel.start.blockIdx;
            idx <= Math.min(blocks.length - 1, sel.end.blockIdx);
            idx++
          ) {
            const b = blocks[idx];
            if (!b || b.type === 'hr' || b.type === 'media') continue;
            if (b.type === 'code') {
              const start = idx === sel.start.blockIdx ? sel.start.offset : 0;
              const end =
                idx === sel.end.blockIdx ? sel.end.offset : b.content.length;
              if (start >= end) continue;
              const sliceLower = b.content.slice(start, end).toLowerCase();
              let from = 0;
              while (from <= sliceLower.length - lowerQ.length) {
                const foundAt = sliceLower.indexOf(lowerQ, from);
                if (foundAt === -1) break;
                matches.push({
                  blockIdx: idx,
                  start: start + foundAt,
                  end: start + foundAt + lowerQ.length,
                });
                from = foundAt + lowerQ.length;
              }
            } else {
              const visLen = getInlineVisibleText(b.content).length;
              const start = idx === sel.start.blockIdx ? sel.start.offset : 0;
              const end = idx === sel.end.blockIdx ? sel.end.offset : visLen;
              if (start >= end) continue;
              const blockMatches = findVisibleInlineMatches(
                b.content,
                start,
                end,
                effectiveQ
              );
              for (const m of blockMatches) {
                matches.push({ blockIdx: idx, start: m.start, end: m.end });
              }
            }
          }

          if (matches.length === 0) {
            selFindCursorRef.current = null;
            activeSelFindMatchRef.current = null;
            return { found: false, index: 0, total: 0 };
          }

          const cur = selFindCursorRef.current;
          let matchIdx = 0;
          if (cur) {
            const nextIdx = matches.findIndex(
              (m) =>
                m.blockIdx > cur.blockIdx ||
                (m.blockIdx === cur.blockIdx && m.start >= cur.offset)
            );
            matchIdx = nextIdx === -1 ? 0 : nextIdx;
          }

          const target = matches[matchIdx];
          selFindCursorRef.current = {
            blockIdx: target.blockIdx,
            offset: target.end,
          };
          activeSelFindMatchRef.current = {
            blockIdx: target.blockIdx,
            start: target.start,
            end: target.end,
            query,
          };

          requestAnimationFrame(() => {
            const root = editableRef.current;
            if (!root) return;
            const blockEl = root.querySelector<HTMLElement>(
              `.md-vis-block[data-md-idx="${target.blockIdx}"]`
            );
            if (!blockEl) return;
            const hits = Array.from(
              blockEl.querySelectorAll<HTMLElement>('[data-search-hit="true"]')
            );
            const scrollEl = hits[0] ?? blockEl;
            scrollEl.scrollIntoView({
              block: 'center',
              inline: 'center',
              behavior: 'smooth',
            });
          });

          return { found: true, index: matchIdx, total: matches.length };
        },
        replaceOneInSelection(findQuery: string, replaceWith: string): boolean {
          if (!findQuery) return false;
          const sel = getActiveSelection();
          if (
            sel.start.blockIdx === sel.end.blockIdx &&
            sel.start.offset >= sel.end.offset
          ) {
            return false;
          }
          const { visibleBlocks: blocks } = getSplitBlocks(
            latestValueRef.current
          );
          const trimmed = findQuery.trim();
          const effectiveQ = trimmed || findQuery;
          const lowerQ = effectiveQ.toLowerCase();

          const matches: Array<{ blockIdx: number; start: number; end: number }> =
            [];
          for (
            let idx = sel.start.blockIdx;
            idx <= Math.min(blocks.length - 1, sel.end.blockIdx);
            idx++
          ) {
            const b = blocks[idx];
            if (!b || b.type === 'hr' || b.type === 'media') continue;
            if (b.type === 'code') {
              const start = idx === sel.start.blockIdx ? sel.start.offset : 0;
              const end =
                idx === sel.end.blockIdx ? sel.end.offset : b.content.length;
              if (start >= end) continue;
              const sliceLower = b.content.slice(start, end).toLowerCase();
              let from = 0;
              while (from <= sliceLower.length - lowerQ.length) {
                const foundAt = sliceLower.indexOf(lowerQ, from);
                if (foundAt === -1) break;
                matches.push({
                  blockIdx: idx,
                  start: start + foundAt,
                  end: start + foundAt + lowerQ.length,
                });
                from = foundAt + lowerQ.length;
              }
            } else {
              const visLen = getInlineVisibleText(b.content).length;
              const start = idx === sel.start.blockIdx ? sel.start.offset : 0;
              const end = idx === sel.end.blockIdx ? sel.end.offset : visLen;
              if (start >= end) continue;
              for (const m of findVisibleInlineMatches(
                b.content,
                start,
                end,
                effectiveQ
              )) {
                matches.push({ blockIdx: idx, start: m.start, end: m.end });
              }
            }
          }

          if (matches.length === 0) return false;

          let target = matches[0];
          const active = activeSelFindMatchRef.current;
          if (
            active &&
            (active.query.trim() || active.query).toLowerCase() === lowerQ
          ) {
            const exact = matches.find(
              (m) =>
                m.blockIdx === active.blockIdx &&
                m.start === active.start &&
                m.end === active.end
            );
            if (exact) {
              target = exact;
            }
          } else if (selFindCursorRef.current) {
            const cur = selFindCursorRef.current;
            const after = matches.find(
              (m) =>
                m.blockIdx > cur.blockIdx ||
                (m.blockIdx === cur.blockIdx && m.start >= cur.offset)
            );
            if (after) target = after;
          }

          const delta = replaceWith.length - (target.end - target.start);
          const nextEndOffset =
            target.blockIdx === sel.end.blockIdx
              ? Math.max(
                  target.blockIdx === sel.start.blockIdx ? sel.start.offset : 0,
                  sel.end.offset + delta
                )
              : sel.end.offset;

          const nextBlocks = blocks.map((b, idx) => {
            if (idx !== target.blockIdx) return b;
            if (b.type === 'code') {
              return {
                ...b,
                content:
                  b.content.slice(0, target.start) +
                  replaceWith +
                  b.content.slice(target.end),
              };
            }
            const res = applyVisibleInlineReplacements(b.content, [
              {
                start: target.start,
                end: target.end,
                replaceWith,
              },
            ]);
            return { ...b, content: res.nextContent };
          });

          const nextSel: BlockSelection = {
            start: sel.start,
            end: { blockIdx: sel.end.blockIdx, offset: nextEndOffset },
          };
          selFindCursorRef.current = {
            blockIdx: target.blockIdx,
            offset: target.start + replaceWith.length,
          };
          activeSelFindMatchRef.current = null;

          applyBlocksUpdate(nextBlocks, nextSel, false, false);
          return true;
        },
        replaceAllInSelection(findQuery: string, replaceWith: string): number {
          if (!findQuery) return 0;
          const sel = getActiveSelection();
          if (
            sel.start.blockIdx === sel.end.blockIdx &&
            sel.start.offset >= sel.end.offset
          ) {
            return 0;
          }
          const { visibleBlocks: blocks } = getSplitBlocks(
            latestValueRef.current
          );
          const escaped = findQuery.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
          const regex = new RegExp(escaped, 'gi');

          let totalCount = 0;
          let nextEndOffset = sel.end.offset;

          const nextBlocks = blocks.map((b, idx) => {
            if (idx < sel.start.blockIdx || idx > sel.end.blockIdx) return b;
            if (b.type === 'hr' || b.type === 'media') return b;
            if (b.type === 'code') {
              const start = idx === sel.start.blockIdx ? sel.start.offset : 0;
              const end =
                idx === sel.end.blockIdx ? sel.end.offset : b.content.length;
              if (start >= end) return b;
              const slice = b.content.slice(start, end);
              const matches = slice.match(regex);
              const count = matches ? matches.length : 0;
              if (count === 0) return b;
              totalCount += count;
              const replaced = slice.replace(regex, () => replaceWith);
              if (idx === sel.end.blockIdx) {
                nextEndOffset = start + replaced.length;
              }
              return {
                ...b,
                content:
                  b.content.slice(0, start) + replaced + b.content.slice(end),
              };
            }
            const visLen = getInlineVisibleText(b.content).length;
            const start = idx === sel.start.blockIdx ? sel.start.offset : 0;
            const end = idx === sel.end.blockIdx ? sel.end.offset : visLen;
            if (start >= end) return b;
            const res = replaceVisibleInlineRange(
              b.content,
              start,
              end,
              findQuery,
              replaceWith
            );
            if (res.count === 0) return b;
            totalCount += res.count;
            if (idx === sel.end.blockIdx) {
              nextEndOffset = res.nextEnd;
            }
            return { ...b, content: res.nextContent };
          });

          if (totalCount === 0) return 0;

          const nextSel: BlockSelection = {
            start: sel.start,
            end: { blockIdx: sel.end.blockIdx, offset: nextEndOffset },
          };
          selFindCursorRef.current = null;
          activeSelFindMatchRef.current = null;
          applyBlocksUpdate(nextBlocks, nextSel, false, false);
          return totalCount;
        },
      }),
      [
        applyBlocksUpdate,
        clearFormattingAction,
        getActiveSelection,
        getSplitBlocks,
        insertMarkdownAction,
        toggleBlockTypeAction,
        toggleBoldAction,
      ]
    );

    useEffect(() => {
      if (showInactiveSelectionHighlight && !editorFocused) {
        setInactiveSel(lastSelectionRef.current);
      }
    }, [showInactiveSelectionHighlight, editorFocused]);

    const commitFromDom = () => {
      if (prevItemIdRef.current !== latestItemIdRef.current) return;
      const el = editableRef.current;
      if (!el) return;

      const blocks = collectBlocksFromDom(el);
      const sel = getBlockSelection(el) ?? {
        start: { blockIdx: 0, offset: 0 },
        end: { blockIdx: 0, offset: 0 },
      };

      // Check auto-Markdown shortcut when typing space at start of a plain paragraph
      if (
        sel.start.blockIdx === sel.end.blockIdx &&
        sel.start.offset === sel.end.offset
      ) {
        const curBlock = blocks[sel.start.blockIdx];
        if (curBlock && curBlock.type === 'p') {
          const shortcut = detectBlockShortcut(
            curBlock.content,
            sel.start.offset
          );
          if (shortcut) {
            const nextBlocks = blocks.map((b, idx) =>
              idx === sel.start.blockIdx
                ? {
                    type: shortcut.type,
                    content: shortcut.nextContent,
                    ...(shortcut.indent !== undefined
                      ? { indent: shortcut.indent }
                      : {}),
                    ...(shortcut.checked !== undefined
                      ? { checked: shortcut.checked }
                      : {}),
                  }
                : b
            );
            const nextSel: BlockSelection = {
              start: {
                blockIdx: sel.start.blockIdx,
                offset: shortcut.nextCaretOffset,
              },
              end: {
                blockIdx: sel.start.blockIdx,
                offset: shortcut.nextCaretOffset,
              },
            };
            applyBlocksUpdate(nextBlocks, nextSel, true);
            syncDom(true);
            return;
          }
        }
      }

      const { prefixBlocks } = getSplitBlocks(latestValueRef.current);
      const fullBlocks = mergePrefixAndVisibleBlocks(prefixBlocks, blocks);
      const nextMd = serializeBlocksToMarkdown(fullBlocks);
      lastSelectionRef.current = sel;
      emitSelectionInfo(sel, blocks);

      if (!highlightQuery.trim()) {
        domSigRef.current = JSON.stringify({
          value: nextMd,
          fontSize,
          trimmedQ: '',
          isWhiteboard,
          mediaUrlMap: mediaUrlMapRef.current,
          suppressedTitle: latestSuppressTitleRef.current
            ? latestTitleRef.current
            : '',
          activeScopeSel: null,
        });
      } else {
        pendingSelectionRef.current = { sel };
      }

      if (nextMd !== latestValueRef.current) {
        onChangeBody(nextMd);
      } else if (highlightQuery.trim()) {
        syncDom(true);
      }
    };

    const deleteMultiBlockRange = (
      blocks: MdBlock[],
      sel: BlockSelection
    ): { nextBlocks: MdBlock[]; caret: BlockPoint } => {
      const sIdx = Math.max(0, Math.min(blocks.length - 1, sel.start.blockIdx));
      const eIdx = Math.max(sIdx, Math.min(blocks.length - 1, sel.end.blockIdx));

      if (
        sel.start.offset === 0 &&
        eIdx > sIdx &&
        sel.end.offset === 0 &&
        blocks[eIdx]?.type !== 'hr' &&
        blocks[eIdx]?.type !== 'media'
      ) {
        const nextBlocks = [...blocks.slice(0, sIdx), ...blocks.slice(eIdx)];
        return {
          nextBlocks:
            nextBlocks.length > 0 ? nextBlocks : [{ type: 'p', content: '' }],
          caret: { blockIdx: sIdx, offset: 0 },
        };
      }

      const startBlock = blocks[sIdx];
      const endBlock = blocks[eIdx];

      const beforeStr =
        startBlock.type === 'hr' || startBlock.type === 'media'
          ? ''
          : startBlock.type === 'code'
          ? startBlock.content.slice(0, sel.start.offset)
          : splitContentAtVisibleOffset(startBlock.content, sel.start.offset)[0];

      const afterStr =
        endBlock.type === 'hr' || endBlock.type === 'media'
          ? ''
          : endBlock.type === 'code'
          ? endBlock.content.slice(sel.end.offset)
          : splitContentAtVisibleOffset(endBlock.content, sel.end.offset)[1];

      const mergedType: MdBlockType =
        startBlock.type === 'hr' || startBlock.type === 'media'
          ? 'p'
          : startBlock.type;

      const mergedBlock: MdBlock = {
        ...startBlock,
        type: mergedType,
        content: beforeStr + afterStr,
      };
      const caretOffset =
        mergedType === 'code'
          ? beforeStr.length
          : getInlineVisibleText(beforeStr).length;

      const nextBlocks = [
        ...blocks.slice(0, sIdx),
        mergedBlock,
        ...blocks.slice(eIdx + 1),
      ];
      return {
        nextBlocks,
        caret: { blockIdx: sIdx, offset: caretOffset },
      };
    };

    const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
      if (
        e.nativeEvent.isComposing ||
        composingRef.current ||
        e.keyCode === 229
      ) {
        return;
      }

      const isMod = e.ctrlKey || e.metaKey;
      if (isMod && !e.altKey) {
        const lower = e.key.toLowerCase();
        if (lower === 'z' && !e.shiftKey) {
          e.preventDefault();
          onUndo();
          return;
        }
        if (lower === 'y' || (lower === 'z' && e.shiftKey)) {
          e.preventDefault();
          onRedo();
          return;
        }
        if (lower === 'b' && !e.shiftKey) {
          e.preventDefault();
          toggleBoldAction();
          return;
        }
        if (lower === 'c' && !e.shiftKey) {
          const el = editableRef.current;
          const sel = el ? getBlockSelection(el) : null;
          if (
            el &&
            sel &&
            sel.start.blockIdx === sel.end.blockIdx &&
            sel.start.offset === sel.end.offset
          ) {
            const blocks = collectBlocksFromDom(el);
            const b = blocks[sel.start.blockIdx];
            if (
              b &&
              (b.type === 'ul' ||
                b.type === 'ol' ||
                b.type === 'check' ||
                b.type === 'quote' ||
                b.type === 'hr' ||
                b.type === 'media') &&
              getBlockEditableLength(b) === 0
            ) {
              e.preventDefault();
              const md = serializeBlocksToMarkdown([b]);
              navigator.clipboard?.writeText(md).catch(() => {});
              return;
            }
          }
        }
      }

      if (!e.shiftKey && !isMod && !e.altKey && e.key.length === 1) {
        dragStartedInGutterRef.current = false;
        tripleClickRef.current = false;
      }

      const el = editableRef.current;
      if (!el) return;

      if (e.key === 'Tab') {
        const blocks = collectBlocksFromDom(el);
        const sel = getBlockSelection(el) ?? lastSelectionRef.current;
        const sIdx = Math.max(0, Math.min(blocks.length - 1, sel.start.blockIdx));
        const eIdx = Math.max(sIdx, Math.min(blocks.length - 1, sel.end.blockIdx));

        const hasList = blocks
          .slice(sIdx, eIdx + 1)
          .some((b) => b.type === 'ul' || b.type === 'ol' || b.type === 'check');

        if (hasList) {
          e.preventDefault();
          const delta = e.shiftKey ? -1 : 1;
          const next = blocks.map((b, idx) => {
            if (idx < sIdx || idx > eIdx) return b;
            if (b.type !== 'ul' && b.type !== 'ol' && b.type !== 'check') {
              return b;
            }
            const nextIndent = Math.max(0, Math.min(6, (b.indent ?? 0) + delta));
            return { ...b, indent: nextIndent };
          });
          applyBlocksUpdate(next, sel);
          return;
        }

        if (blocks[sIdx]?.type === 'code' && !e.shiftKey) {
          e.preventDefault();
          const cur = blocks[sIdx];
          const nextContent =
            cur.content.slice(0, sel.start.offset) +
            '  ' +
            cur.content.slice(sel.end.offset);
          const next = blocks.map((b, idx) =>
            idx === sIdx ? { ...b, content: nextContent } : b
          );
          const pos = sel.start.offset + 2;
          applyBlocksUpdate(next, {
            start: { blockIdx: sIdx, offset: pos },
            end: { blockIdx: sIdx, offset: pos },
          });
          return;
        }
      }

      if (e.key === 'Enter') {
        e.preventDefault();
        let blocks = collectBlocksFromDom(el);
        let sel = getBlockSelection(el) ?? lastSelectionRef.current;

        if (
          sel.start.blockIdx !== sel.end.blockIdx ||
          sel.start.offset !== sel.end.offset
        ) {
          const collapsed = deleteMultiBlockRange(blocks, sel);
          blocks = collapsed.nextBlocks;
          sel = { start: collapsed.caret, end: collapsed.caret };
        }

        const idx = Math.max(0, Math.min(blocks.length - 1, sel.start.blockIdx));
        const offset = sel.start.offset;
        const b = blocks[idx];

        if (b.type === 'code') {
          if (e.ctrlKey || e.metaKey || e.shiftKey) {
            const next = [
              ...blocks.slice(0, idx + 1),
              { type: 'p' as const, content: '' },
              ...blocks.slice(idx + 1),
            ];
            applyBlocksUpdate(
              next,
              {
                start: { blockIdx: idx + 1, offset: 0 },
                end: { blockIdx: idx + 1, offset: 0 },
              },
              true
            );
          } else {
            const nextContent =
              b.content.slice(0, offset) + '\n' + b.content.slice(offset);
            const next = blocks.map((item, i) =>
              i === idx ? { ...item, content: nextContent } : item
            );
            applyBlocksUpdate(
              next,
              {
                start: { blockIdx: idx, offset: offset + 1 },
                end: { blockIdx: idx, offset: offset + 1 },
              },
              true
            );
          }
          return;
        }

        if (b.type === 'hr' || b.type === 'media') {
          const next = [
            ...blocks.slice(0, idx + 1),
            { type: 'p' as const, content: '' },
            ...blocks.slice(idx + 1),
          ];
          applyBlocksUpdate(
            next,
            {
              start: { blockIdx: idx + 1, offset: 0 },
              end: { blockIdx: idx + 1, offset: 0 },
            },
            true
          );
          return;
        }

        if (b.type === 'p' && b.content.trim() === '---') {
          const next = [
            ...blocks.slice(0, idx),
            { type: 'hr' as const, content: '' },
            { type: 'p' as const, content: '' },
            ...blocks.slice(idx + 1),
          ];
          applyBlocksUpdate(
            next,
            {
              start: { blockIdx: idx + 1, offset: 0 },
              end: { blockIdx: idx + 1, offset: 0 },
            },
            true
          );
          return;
        }

        const fenceMatch =
          b.type === 'p' ? b.content.trim().match(/^```(\w*)$/) : null;
        if (fenceMatch) {
          const next = blocks.map((item, i) =>
            i === idx
              ? { type: 'code' as const, lang: fenceMatch[1], content: '' }
              : item
          );
          applyBlocksUpdate(
            next,
            {
              start: { blockIdx: idx, offset: 0 },
              end: { blockIdx: idx, offset: 0 },
            },
            true
          );
          return;
        }

        if (
          (b.type === 'ul' || b.type === 'ol' || b.type === 'check') &&
          getInlineVisibleText(b.content) === ''
        ) {
          const curIndent = b.indent ?? 0;
          const next = blocks.map((item, i) => {
            if (i !== idx) return item;
            if (curIndent > 0) {
              return { ...item, indent: curIndent - 1 };
            }
            return { type: 'p' as const, content: '' };
          });
          applyBlocksUpdate(
            next,
            {
              start: { blockIdx: idx, offset: 0 },
              end: { blockIdx: idx, offset: 0 },
            },
            true
          );
          return;
        }

        if (b.type === 'quote' && getInlineVisibleText(b.content) === '') {
          const next = blocks.map((item, i) =>
            i === idx ? { type: 'p' as const, content: '' } : item
          );
          applyBlocksUpdate(
            next,
            {
              start: { blockIdx: idx, offset: 0 },
              end: { blockIdx: idx, offset: 0 },
            },
            true
          );
          return;
        }

        const [before, after] = splitContentAtVisibleOffset(b.content, offset);
        const isHeading =
          b.type === 'h1' ||
          b.type === 'h2' ||
          b.type === 'h3' ||
          b.type === 'h4';

        if (isHeading && offset === 0 && after.length > 0) {
          const next = [
            ...blocks.slice(0, idx),
            { type: 'p' as const, content: '' },
            b,
            ...blocks.slice(idx + 1),
          ];
          applyBlocksUpdate(
            next,
            {
              start: { blockIdx: idx + 1, offset: 0 },
              end: { blockIdx: idx + 1, offset: 0 },
            },
            true
          );
          return;
        }

        const nextBlock: MdBlock = isHeading
          ? { type: 'p', content: after }
          : b.type === 'ul' || b.type === 'ol' || b.type === 'check'
          ? {
              type: b.type,
              indent: b.indent ?? 0,
              ...(b.type === 'check' ? { checked: false } : {}),
              content: after,
            }
          : { type: b.type, content: after };

        const next = [
          ...blocks.slice(0, idx),
          { ...b, content: before },
          nextBlock,
          ...blocks.slice(idx + 1),
        ];
        applyBlocksUpdate(
          next,
          {
            start: { blockIdx: idx + 1, offset: 0 },
            end: { blockIdx: idx + 1, offset: 0 },
          },
          true
        );
        return;
      }

      if (e.key === 'Backspace') {
        const blocks = collectBlocksFromDom(el);
        const sel = getBlockSelection(el) ?? lastSelectionRef.current;

        if (
          sel.start.blockIdx !== sel.end.blockIdx ||
          sel.start.offset !== sel.end.offset
        ) {
          if (sel.start.blockIdx !== sel.end.blockIdx) {
            e.preventDefault();
            const collapsed = deleteMultiBlockRange(blocks, sel);
            applyBlocksUpdate(
              collapsed.nextBlocks,
              { start: collapsed.caret, end: collapsed.caret },
              true
            );
          }
          return;
        }

        const idx = sel.start.blockIdx;
        const offset = sel.start.offset;
        const b = blocks[idx];
        if (!b || offset > 0) return;

        e.preventDefault();
        if (
          b.type === 'h1' ||
          b.type === 'h2' ||
          b.type === 'h3' ||
          b.type === 'h4' ||
          b.type === 'quote'
        ) {
          const next = blocks.map((item, i) =>
            i === idx ? { type: 'p' as const, content: item.content } : item
          );
          applyBlocksUpdate(next, {
            start: { blockIdx: idx, offset: 0 },
            end: { blockIdx: idx, offset: 0 },
          });
          return;
        }

        if (b.type === 'ul' || b.type === 'ol' || b.type === 'check') {
          const curIndent = b.indent ?? 0;
          const next = blocks.map((item, i) => {
            if (i !== idx) return item;
            if (curIndent > 0) return { ...item, indent: curIndent - 1 };
            return { type: 'p' as const, content: item.content };
          });
          applyBlocksUpdate(next, {
            start: { blockIdx: idx, offset: 0 },
            end: { blockIdx: idx, offset: 0 },
          });
          return;
        }

        if (b.type === 'code') {
          if (b.content === '') {
            const next = blocks.map((item, i) =>
              i === idx ? { type: 'p' as const, content: '' } : item
            );
            applyBlocksUpdate(next, {
              start: { blockIdx: idx, offset: 0 },
              end: { blockIdx: idx, offset: 0 },
            });
          } else if (idx > 0 && blocks[idx - 1].type !== 'media' && blocks[idx - 1].type !== 'hr') {
            const prev = blocks[idx - 1];
            const joinOff =
              prev.type === 'code'
                ? prev.content.length
                : getInlineVisibleText(prev.content).length;
            const next = [
              ...blocks.slice(0, idx - 1),
              { ...prev, content: prev.content + b.content },
              ...blocks.slice(idx + 1),
            ];
            applyBlocksUpdate(
              next,
              {
                start: { blockIdx: idx - 1, offset: joinOff },
                end: { blockIdx: idx - 1, offset: joinOff },
              },
              true
            );
          }
          return;
        }

        if (idx === 0) return;
        const prev = blocks[idx - 1];

        if (prev.type === 'hr' || prev.type === 'media') {
          const next = [
            ...blocks.slice(0, idx - 1),
            ...blocks.slice(idx),
          ];
          applyBlocksUpdate(
            next,
            {
              start: { blockIdx: idx - 1, offset: 0 },
              end: { blockIdx: idx - 1, offset: 0 },
            },
            true
          );
          return;
        }

        if (prev.type === 'code') {
          if (getInlineVisibleText(b.content) === '') {
            const next = [...blocks.slice(0, idx), ...blocks.slice(idx + 1)];
            applyBlocksUpdate(
              next,
              {
                start: { blockIdx: idx - 1, offset: prev.content.length },
                end: { blockIdx: idx - 1, offset: prev.content.length },
              },
              true
            );
          } else {
            const joinOff = prev.content.length;
            const next = [
              ...blocks.slice(0, idx - 1),
              { ...prev, content: prev.content + getInlineVisibleText(b.content) },
              ...blocks.slice(idx + 1),
            ];
            applyBlocksUpdate(
              next,
              {
                start: { blockIdx: idx - 1, offset: joinOff },
                end: { blockIdx: idx - 1, offset: joinOff },
              },
              true
            );
          }
          return;
        }

        const joinOff = getInlineVisibleText(prev.content).length;
        const next = [
          ...blocks.slice(0, idx - 1),
          { ...prev, content: prev.content + b.content },
          ...blocks.slice(idx + 1),
        ];
        applyBlocksUpdate(
          next,
          {
            start: { blockIdx: idx - 1, offset: joinOff },
            end: { blockIdx: idx - 1, offset: joinOff },
          },
          true
        );
        return;
      }

      if (e.key === 'Delete') {
        const blocks = collectBlocksFromDom(el);
        const sel = getBlockSelection(el) ?? lastSelectionRef.current;

        if (sel.start.blockIdx !== sel.end.blockIdx) {
          e.preventDefault();
          const collapsed = deleteMultiBlockRange(blocks, sel);
          applyBlocksUpdate(
            collapsed.nextBlocks,
            { start: collapsed.caret, end: collapsed.caret },
            true
          );
          return;
        }

        if (sel.start.offset !== sel.end.offset) return;
        const idx = sel.start.blockIdx;
        const b = blocks[idx];
        if (!b || idx >= blocks.length - 1) return;

        const visLen =
          b.type === 'code'
            ? b.content.length
            : getInlineVisibleText(b.content).length;
        if (sel.start.offset < visLen) return;

        e.preventDefault();
        const nextBlock = blocks[idx + 1];
        if (nextBlock.type === 'hr' || nextBlock.type === 'media') {
          const next = [
            ...blocks.slice(0, idx + 1),
            ...blocks.slice(idx + 2),
          ];
          applyBlocksUpdate(next, sel);
          return;
        }

        const mergedContent =
          b.type === 'code'
            ? b.content + getInlineVisibleText(nextBlock.content)
            : b.content + nextBlock.content;
        const next = [
          ...blocks.slice(0, idx),
          { ...b, content: mergedContent },
          ...blocks.slice(idx + 2),
        ];
        applyBlocksUpdate(next, sel);
      }
    };

    const handleCopy = (e: React.ClipboardEvent<HTMLDivElement>) => {
      const el = editableRef.current;
      if (!el) return;
      const sel = getBlockSelection(el);
      if (!sel) return;
      const blocks = collectBlocksFromDom(el);
      const copyRange = resolveCopyRange(blocks, sel, {
        allowEmptyBlockCopy: true,
        dragStartedInGutter: dragStartedInGutterRef.current,
        isTripleClick: tripleClickRef.current,
      });
      if (!copyRange) return;

      e.preventDefault();
      const selectedBlocks: MdBlock[] = [];
      for (let i = copyRange.startIdx; i <= copyRange.endIdx; i++) {
        const b = blocks[i];
        if (!b) continue;
        if (b.type === 'hr' || b.type === 'media') {
          selectedBlocks.push(b);
          continue;
        }
        const visLen = getBlockEditableLength(b);
        const { start, end } = copyRange.sliceRangeForBlock(i, visLen);
        const slicedContent =
          b.type === 'code'
            ? b.content.slice(start, end)
            : sliceContentVisibleRange(b.content, start, end);

        if (copyRange.includeBlockSyntax(i)) {
          selectedBlocks.push({
            ...b,
            content: slicedContent,
          });
        } else {
          selectedBlocks.push({
            type: 'p',
            content: slicedContent,
          });
        }
      }
      const mdSlice = serializeBlocksToMarkdown(selectedBlocks);
      e.clipboardData?.setData('text/plain', mdSlice);
    };

    const handleCut = (e: React.ClipboardEvent<HTMLDivElement>) => {
      const el = editableRef.current;
      if (!el) return;
      const sel = getBlockSelection(el);
      if (
        !sel ||
        (sel.start.blockIdx === sel.end.blockIdx &&
          sel.start.offset === sel.end.offset)
      ) {
        return;
      }
      handleCopy(e);
      const blocks = collectBlocksFromDom(el);
      const collapsed = deleteMultiBlockRange(blocks, sel);
      applyBlocksUpdate(
        collapsed.nextBlocks,
        { start: collapsed.caret, end: collapsed.caret },
        true
      );
    };

    const handlePaste = async (e: React.ClipboardEvent<HTMLDivElement>) => {
      const clipboardFiles: File[] = [];
      const clipItems = e.clipboardData?.items;
      if (clipItems) {
        for (let i = 0; i < clipItems.length; i++) {
          const entry = clipItems[i];
          if (entry.kind === 'file') {
            const file = entry.getAsFile();
            if (
              file &&
              (file.type.startsWith('image/') || file.type.startsWith('video/'))
            ) {
              clipboardFiles.push(file);
            }
          }
        }
      }
      if (clipboardFiles.length > 0) {
        e.preventDefault();
        await onPasteMediaFiles(clipboardFiles);
        return;
      }

      e.preventDefault();
      let pasted = (e.clipboardData?.getData('text/plain') ?? '').replace(
        /\r\n?/g,
        '\n'
      );
      if (!pasted) return;
      if (hasGeminiCollapsibleMarker(pasted)) {
        pasted = normalizeGeminiCollapsibleBlocks(pasted);
      }

      const el = editableRef.current;
      let blocks = el
        ? collectBlocksFromDom(el)
        : getSplitBlocks(latestValueRef.current).visibleBlocks;
      let sel = (el ? getBlockSelection(el) : null) ?? lastSelectionRef.current;

      if (
        sel.start.blockIdx !== sel.end.blockIdx ||
        sel.start.offset !== sel.end.offset
      ) {
        const collapsed = deleteMultiBlockRange(blocks, sel);
        blocks = collapsed.nextBlocks;
        sel = { start: collapsed.caret, end: collapsed.caret };
      }

      const idx = Math.max(0, Math.min(blocks.length - 1, sel.start.blockIdx));
      const offset = sel.start.offset;
      const b = blocks[idx];

      if (b.type === 'code') {
        let codePaste = pasted;
        const fenceSingle = pasted.match(/^```[^\n]*\n([\s\S]*)\n```$/);
        if (fenceSingle) {
          codePaste = fenceSingle[1];
        }
        const nextContent =
          b.content.slice(0, offset) + codePaste + b.content.slice(offset);
        const next = blocks.map((item, i) =>
          i === idx ? { ...item, content: nextContent } : item
        );
        const caret = offset + codePaste.length;
        applyBlocksUpdate(
          next,
          {
            start: { blockIdx: idx, offset: caret },
            end: { blockIdx: idx, offset: caret },
          },
          true
        );
        return;
      }

      const [before, after] = splitContentAtVisibleOffset(b.content, offset);
      const parsedPasted = parseMarkdownToBlocks(pasted);
      const pastedBlocks =
        parsedPasted.length > 1 &&
        parsedPasted[parsedPasted.length - 1].type === 'p' &&
        parsedPasted[parsedPasted.length - 1].content === '' &&
        pasted.endsWith('\n')
          ? parsedPasted.slice(0, -1)
          : parsedPasted;

      if (pastedBlocks.length === 1 && pastedBlocks[0].type === 'p') {
        const merged = before + pastedBlocks[0].content + after;
        const next = blocks.map((item, i) =>
          i === idx
            ? {
                ...item,
                type: b.type === 'hr' || b.type === 'media' ? 'p' : b.type,
                content: merged,
              }
            : item
        );
        const caretOff = getInlineVisibleText(
          before + pastedBlocks[0].content
        ).length;
        applyBlocksUpdate(
          next,
          {
            start: { blockIdx: idx, offset: caretOff },
            end: { blockIdx: idx, offset: caretOff },
          },
          true
        );
        return;
      }

      // Multi-block or block-prefixed paste
      const curIsEmpty =
        b.type !== 'hr' &&
        b.type !== 'media' &&
        getInlineVisibleText(b.content) === '';
      if (curIsEmpty && (b.type === 'p' || pastedBlocks[0].type !== 'p')) {
        const lastPasted = pastedBlocks[pastedBlocks.length - 1];
        const caretBlockIdx = idx + pastedBlocks.length - 1;
        const caretOff =
          lastPasted.type === 'hr' || lastPasted.type === 'media'
            ? 0
            : lastPasted.type === 'code'
            ? lastPasted.content.length
            : getInlineVisibleText(lastPasted.content).length;
        const next = [
          ...blocks.slice(0, idx),
          ...pastedBlocks,
          ...blocks.slice(idx + 1),
        ];
        applyBlocksUpdate(
          next,
          {
            start: { blockIdx: caretBlockIdx, offset: caretOff },
            end: { blockIdx: caretBlockIdx, offset: caretOff },
          },
          true
        );
        return;
      }

      const firstPasted = pastedBlocks[0];
      const lastPasted = pastedBlocks[pastedBlocks.length - 1];

      if (pastedBlocks.length === 1) {
        const inserted: MdBlock[] = [];
        if (before) inserted.push({ ...b, content: before });
        inserted.push(firstPasted);
        if (after) inserted.push({ ...b, content: after });

        const next = [
          ...blocks.slice(0, idx),
          ...inserted,
          ...blocks.slice(idx + 1),
        ];
        const pastedAt = idx + (before ? 1 : 0);
        const caretOff =
          firstPasted.type === 'hr' || firstPasted.type === 'media'
            ? 0
            : firstPasted.type === 'code'
            ? firstPasted.content.length
            : getInlineVisibleText(firstPasted.content).length;
        applyBlocksUpdate(
          next,
          {
            start: { blockIdx: pastedAt, offset: caretOff },
            end: { blockIdx: pastedAt, offset: caretOff },
          },
          true
        );
        return;
      }

      const middle = pastedBlocks.slice(1, -1);
      const headBlock: MdBlock =
        firstPasted.type === 'p'
          ? { ...b, content: before + firstPasted.content }
          : before
          ? { ...b, content: before }
          : firstPasted;

      const extraHead =
        firstPasted.type !== 'p' && before ? [firstPasted] : [];

      const canAppendAfterToLast =
        after.length > 0 &&
        lastPasted.type !== 'hr' &&
        lastPasted.type !== 'media' &&
        lastPasted.type !== 'code';

      const tailBlock: MdBlock = canAppendAfterToLast
        ? { ...lastPasted, content: lastPasted.content + after }
        : lastPasted;

      const trailingAfter =
        after.length > 0 && !canAppendAfterToLast
          ? [{ ...b, content: after }]
          : [];

      const inserted = [
        headBlock,
        ...extraHead,
        ...middle,
        tailBlock,
        ...trailingAfter,
      ];
      const next = [
        ...blocks.slice(0, idx),
        ...inserted,
        ...blocks.slice(idx + 1),
      ];
      const caretBlockIdx =
        idx + inserted.length - 1 - trailingAfter.length;
      const targetLast = next[caretBlockIdx];
      const caretOff =
        targetLast.type === 'hr' || targetLast.type === 'media'
          ? 0
          : lastPasted.type === 'code'
          ? lastPasted.content.length
          : getInlineVisibleText(lastPasted.content).length;

      applyBlocksUpdate(
        next,
        {
          start: { blockIdx: caretBlockIdx, offset: caretOff },
          end: { blockIdx: caretBlockIdx, offset: caretOff },
        },
        true
      );
    };

    const handleMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
      pendingCheckToggleRef.current = null;
      dragStartedInGutterRef.current = false;
      tripleClickRef.current = e.detail >= 3;
      const target = e.target as HTMLElement | null;
      if (!target) return;

      const selectCodeBtn = target.closest<HTMLElement>('[data-md-select-code]');
      if (selectCodeBtn) {
        e.preventDefault();
        e.stopPropagation();
        const codeIdx = Number(selectCodeBtn.dataset.mdSelectCode);
        const el = editableRef.current;
        if (!Number.isNaN(codeIdx) && el) {
          const { visibleBlocks: blocks } = getSplitBlocks(
            latestValueRef.current
          );
          const targetBlock = blocks[codeIdx];
          if (targetBlock && targetBlock.type === 'code') {
            const nextSel: BlockSelection = {
              start: { blockIdx: codeIdx, offset: 0 },
              end: { blockIdx: codeIdx, offset: targetBlock.content.length },
            };
            el.focus({ preventScroll: true });
            setBlockSelection(el, nextSel, false, isVertical);
            lastSelectionRef.current = nextSel;
            setInactiveSel(nextSel);
            emitSelectionInfo(nextSel, blocks);
          }
        }
        return;
      }

      const copyCodeBtn = target.closest<HTMLElement>('[data-md-copy-code]');
      if (copyCodeBtn) {
        e.preventDefault();
        e.stopPropagation();
        const codeIdx = Number(copyCodeBtn.dataset.mdCopyCode);
        if (!Number.isNaN(codeIdx)) {
          const { visibleBlocks: blocks } = getSplitBlocks(
            latestValueRef.current
          );
          const targetBlock = blocks[codeIdx];
          if (targetBlock && targetBlock.type === 'code') {
            const textToCopy = targetBlock.content;
            const markCopied = () => {
              copyCodeBtn.textContent = codeBlockCopiedLabel;
              copyCodeBtn.dataset.copied = 'true';
              onStatusNotify?.('COPIED CODE / PROMPT');
              window.setTimeout(() => {
                if (copyCodeBtn.isConnected) {
                  copyCodeBtn.textContent = codeBlockCopyLabel;
                  delete copyCodeBtn.dataset.copied;
                }
              }, 1600);
            };
            if (navigator.clipboard?.writeText) {
              navigator.clipboard.writeText(textToCopy).then(markCopied).catch(() => {
                const ta = document.createElement('textarea');
                ta.value = textToCopy;
                ta.style.position = 'fixed';
                ta.style.opacity = '0';
                document.body.appendChild(ta);
                ta.select();
                document.execCommand('copy');
                document.body.removeChild(ta);
                markCopied();
              });
            } else {
              const ta = document.createElement('textarea');
              ta.value = textToCopy;
              ta.style.position = 'fixed';
              ta.style.opacity = '0';
              document.body.appendChild(ta);
              ta.select();
              document.execCommand('copy');
              document.body.removeChild(ta);
              markCopied();
            }
          }
        }
        return;
      }

      if (target.closest('[data-md-code-chrome="true"]')) {
        e.preventDefault();
        e.stopPropagation();
        return;
      }

      const removeBtn = target.closest<HTMLElement>('[data-md-remove-media]');
      if (removeBtn) {
        e.preventDefault();
        e.stopPropagation();
        const removeIdx = Number(removeBtn.dataset.mdRemoveMedia);
        if (!Number.isNaN(removeIdx)) {
          const { visibleBlocks: blocks } = getSplitBlocks(
            latestValueRef.current
          );
          const next = blocks.filter((_, idx) => idx !== removeIdx);
          const focusIdx = Math.max(0, Math.min(next.length - 1, removeIdx));
          applyBlocksUpdate(
            next.length > 0 ? next : [{ type: 'p', content: '' }],
            {
              start: { blockIdx: focusIdx, offset: 0 },
              end: { blockIdx: focusIdx, offset: 0 },
            },
            true
          );
        }
        return;
      }

      const markerBlock = target.closest<HTMLElement>(
        '.md-vis-block[data-md-type="ul"], .md-vis-block[data-md-type="ol"], .md-vis-block[data-md-type="check"], .md-vis-block[data-md-type="quote"]'
      );
      if (markerBlock && e.button === 0) {
        const rect = markerBlock.getBoundingClientRect();
        const indent = Number(markerBlock.dataset.mdIndent || '0') || 0;
        const gutterPx =
          markerBlock.dataset.mdType === 'quote' ? 16 : indent * 22 + 22;
        const hitGutter = isVertical
          ? e.clientY - rect.top <= gutterPx
          : e.clientX - rect.left <= gutterPx;

        if (hitGutter) {
          dragStartedInGutterRef.current = true;
          if (markerBlock.dataset.mdType === 'check') {
            const idx = Number(markerBlock.dataset.mdIdx);
            if (!Number.isNaN(idx)) {
              pendingCheckToggleRef.current = {
                blockIdx: idx,
                x: e.clientX,
                y: e.clientY,
              };
            }
          }
          return;
        }
      }

      // Clicking empty space below blocks ensures an editable trailing paragraph
      if (e.target === editableRef.current) {
        const { visibleBlocks: blocks } = getSplitBlocks(
          latestValueRef.current
        );
        const last = blocks[blocks.length - 1];
        if (last && (last.type === 'media' || last.type === 'hr')) {
          e.preventDefault();
          const next = [...blocks, { type: 'p' as const, content: '' }];
          applyBlocksUpdate(
            next,
            {
              start: { blockIdx: next.length - 1, offset: 0 },
              end: { blockIdx: next.length - 1, offset: 0 },
            },
            true
          );
        }
      }
    };

    const handleMouseUp = (e: React.MouseEvent<HTMLDivElement>) => {
      const pending = pendingCheckToggleRef.current;
      pendingCheckToggleRef.current = null;
      if (!pending || e.button !== 0) return;

      const dist = Math.hypot(e.clientX - pending.x, e.clientY - pending.y);
      const el = editableRef.current;
      const sel = el ? getBlockSelection(el) : null;
      const isCollapsed =
        !sel ||
        (sel.start.blockIdx === sel.end.blockIdx &&
          sel.start.offset === sel.end.offset);

      if (dist < 5 && isCollapsed) {
        const { visibleBlocks: blocks } = getSplitBlocks(
          latestValueRef.current
        );
        const cur = blocks[pending.blockIdx];
        if (cur && cur.type === 'check') {
          const next = blocks.map((b, i) =>
            i === pending.blockIdx ? { ...b, checked: !b.checked } : b
          );
          applyBlocksUpdate(
            next,
            sel ?? {
              start: { blockIdx: pending.blockIdx, offset: 0 },
              end: { blockIdx: pending.blockIdx, offset: 0 },
            }
          );
        }
      }
    };

    const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
      if (!isVertical || e.ctrlKey || e.metaKey || e.shiftKey) return;
      if (Math.abs(e.deltaY) > Math.abs(e.deltaX) && e.deltaY !== 0) {
        const el = e.currentTarget;
        if (el.scrollWidth > el.clientWidth) {
          e.preventDefault();
          el.scrollLeft -= e.deltaY;
        }
      }
    };

    const normalizedOpacity = Math.min(100, Math.max(30, inkOpacity));
    const resolvedInkColor =
      normalizedOpacity < 100
        ? isWhiteboard
          ? `rgba(0, 0, 0, ${normalizedOpacity / 100})`
          : `color-mix(in srgb, var(--text-primary) ${normalizedOpacity}%, transparent)`
        : undefined;

    const writingStyle: React.CSSProperties = {
      fontSize: `${fontSize}px`,
      fontWeight,
      lineHeight,
      color: resolvedInkColor,
      caretColor: isWhiteboard ? '#000000' : 'var(--text-primary)',
      writingMode: isVertical ? 'vertical-rl' : 'horizontal-tb',
      textOrientation: isVertical ? 'mixed' : undefined,
    };

    return (
      <div className="relative h-full w-full flex-1 overflow-hidden">
        {value.length === 0 && (
          <div
            style={writingStyle}
            className={`pointer-events-none absolute inset-0 overflow-hidden p-5 whitespace-pre-wrap select-none ${fontClass} ${
              isWhiteboard ? 'text-[#888888]' : 'text-[var(--text-muted)]'
            }`}
          >
            {placeholder}
          </div>
        )}
        <div
          ref={editableRef}
          role="textbox"
          aria-multiline="true"
          contentEditable
          spellCheck={false}
          suppressContentEditableWarning
          data-whiteboard={isWhiteboard ? 'true' : undefined}
          onInput={() => {
            if (composingRef.current) return;
            commitFromDom();
          }}
          onMouseDown={handleMouseDown}
          onMouseUp={handleMouseUp}
          onFocus={() => setEditorFocused(true)}
          onBlur={() => {
            setEditorFocused(false);
            setInactiveSel(lastSelectionRef.current);
            updateMarkerSelectionHighlight(editableRef.current, null);
          }}
          onScroll={(e) => {
            if (isVertical && e.currentTarget.scrollTop !== 0) {
              e.currentTarget.scrollTop = 0;
            }
          }}
          onWheel={handleWheel}
          onCompositionStart={() => {
            composingRef.current = true;
          }}
          onCompositionEnd={() => {
            composingRef.current = false;
            if (prevItemIdRef.current === latestItemIdRef.current) {
              commitFromDom();
            }
          }}
          onKeyDown={handleKeyDown}
          onCopy={handleCopy}
          onCut={handleCut}
          onPaste={handlePaste}
          style={writingStyle}
          className={`md-vis-editor h-full w-full p-5 break-words focus:outline-none ${
            isVertical
              ? 'overflow-x-auto overflow-y-hidden'
              : 'overflow-y-auto overflow-x-hidden'
          } ${fontClass} ${
            isWhiteboard
              ? 'bg-white text-[#000000]'
              : 'bg-[var(--bg-input)] text-[var(--text-primary)]'
          }`}
        />
        <ScrollJumpButtons
          isVertical={isVertical}
          isWhiteboard={isWhiteboard}
          state={scrollState}
          onJumpStart={jumpToStart}
          onJumpEnd={jumpToEnd}
          startTitle={jumpToStartTitle}
          endTitle={jumpToEndTitle}
        />
      </div>
    );
  }
);

MarkdownVisualEditor.displayName = 'MarkdownVisualEditor';
