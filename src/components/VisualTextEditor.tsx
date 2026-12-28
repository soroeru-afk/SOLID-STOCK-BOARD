import React, {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { VisualTextMark, WritingDirection } from '../types/workspace';
import { buildVisualSegments, getSelectionVisualState } from '../lib/visualMarks';
import { findMatchRanges } from '../lib/searchHighlight';
import {
  hasGeminiCollapsibleMarker,
  normalizeGeminiCollapsibleBlocks,
} from '../lib/textTools';
import { ScrollJumpButtons, useScrollEdgeState } from './ScrollJumpButtons';

export interface VisualTextEditorHandle {
  focus: () => void;
  getSelection: () => { start: number; end: number };
  setSelection: (
    start: number,
    end: number,
    scrollIntoView?: boolean,
    focus?: boolean
  ) => void;
}

export interface EditorSelectionInfo {
  hasSelection: boolean;
  activeBold: boolean;
  activeLarge: boolean;
}

interface VisualTextEditorProps {
  itemId: string;
  value: string;
  marks: VisualTextMark[];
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
  onChangeBody: (nextBody: string) => void;
  onPasteMediaFiles: (files: File[]) => Promise<void>;
  onUndo: () => void;
  onRedo: () => void;
  onSelectionInfoChange?: (info: EditorSelectionInfo) => void;
}

interface TextSliceEntry {
  node: Text;
  start: number;
  end: number;
}

function collectDomTextInfo(root: HTMLElement): {
  text: string;
  entries: TextSliceEntry[];
} {
  let out = '';
  const entries: TextSliceEntry[] = [];

  const walk = (parent: Node, isRootChild: boolean) => {
    const children = Array.from(parent.childNodes);
    for (let i = 0; i < children.length; i++) {
      const node = children[i];
      if (node.nodeType === Node.TEXT_NODE) {
        const val = node.nodeValue ?? '';
        const start = out.length;
        out += val;
        entries.push({
          node: node as Text,
          start,
          end: out.length,
        });
      } else if (node.nodeType === Node.ELEMENT_NODE) {
        const el = node as HTMLElement;
        if (el.tagName === 'BR') {
          if (el.dataset.sentinel === 'true') {
            continue;
          }
          out += '\n';
          continue;
        }
        const isBlock =
          el.tagName === 'DIV' || el.tagName === 'P' || el.tagName === 'LI';
        if (isBlock && isRootChild && out.length > 0 && !out.endsWith('\n')) {
          out += '\n';
        }
        walk(el, false);
      }
    }
  };

  walk(root, true);
  return { text: out, entries };
}

function resolveBoundaryOffset(
  root: HTMLElement,
  targetContainer: Node,
  targetOffset: number
): number {
  let count = 0;
  let found = false;

  const walk = (parent: Node, isRootChild: boolean) => {
    if (found) return;
    const children = Array.from(parent.childNodes);
    for (let i = 0; i < children.length; i++) {
      if (parent === targetContainer && i === targetOffset) {
        found = true;
        return;
      }
      const node = children[i];
      if (node === targetContainer) {
        if (node.nodeType === Node.TEXT_NODE) {
          const val = node.nodeValue ?? '';
          count += Math.min(targetOffset, val.length);
          found = true;
          return;
        }
      }
      if (node.nodeType === Node.TEXT_NODE) {
        count += (node.nodeValue ?? '').length;
      } else if (node.nodeType === Node.ELEMENT_NODE) {
        const el = node as HTMLElement;
        if (el.tagName === 'BR') {
          if (el.dataset.sentinel !== 'true') {
            count += 1;
          }
          continue;
        }
        const isBlock =
          el.tagName === 'DIV' || el.tagName === 'P' || el.tagName === 'LI';
        if (isBlock && isRootChild && count > 0) {
          count += 1;
        }
        walk(el, false);
        if (found) return;
      }
    }
    if (parent === targetContainer && targetOffset >= children.length) {
      found = true;
    }
  };

  walk(root, true);
  return count;
}

function getDomSelectionOffsets(root: HTMLElement): {
  start: number;
  end: number;
} | null {
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0) return null;
  const range = sel.getRangeAt(0);
  if (!root.contains(range.startContainer) || !root.contains(range.endContainer)) {
    return null;
  }
  const a = resolveBoundaryOffset(root, range.startContainer, range.startOffset);
  const b = resolveBoundaryOffset(root, range.endContainer, range.endOffset);
  return a <= b ? { start: a, end: b } : { start: b, end: a };
}

function findDomPoint(
  root: HTMLElement,
  entries: TextSliceEntry[],
  totalLen: number,
  target: number
): { node: Node; offset: number } {
  const clamped = Math.max(0, Math.min(totalLen, target));
  if (entries.length === 0) {
    return { node: root, offset: 0 };
  }

  for (const entry of entries) {
    if (clamped >= entry.start && clamped <= entry.end) {
      return {
        node: entry.node,
        offset: clamped - entry.start,
      };
    }
  }

  const last = entries[entries.length - 1];
  return {
    node: last.node,
    offset: last.node.length,
  };
}

function setDomSelectionOffsets(
  root: HTMLElement,
  start: number,
  end: number,
  scrollIntoView = false,
  isVertical = false
): void {
  const { text, entries } = collectDomTextInfo(root);
  const s = Math.max(0, Math.min(text.length, start));
  const e = Math.max(s, Math.min(text.length, end));
  const startPt = findDomPoint(root, entries, text.length, s);
  const endPt = findDomPoint(root, entries, text.length, e);

  const range = document.createRange();
  range.setStart(startPt.node, startPt.offset);
  range.setEnd(endPt.node, endPt.offset);

  const sel = window.getSelection();
  if (!sel) return;
  sel.removeAllRanges();
  sel.addRange(range);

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

export const VisualTextEditor = forwardRef<
  VisualTextEditorHandle,
  VisualTextEditorProps
>(
  (
    {
      itemId,
      value,
      marks,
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
      start: number;
      end: number;
      scrollIntoView?: boolean;
      forceFocus?: boolean;
    } | null>(null);
    const lastSelectionRef = useRef<{ start: number; end: number }>({
      start: 0,
      end: 0,
    });
    const [editorFocused, setEditorFocused] = useState(false);
    const [inactiveSelRange, setInactiveSelRange] = useState<{
      start: number;
      end: number;
    } | null>(null);

    const latestValueRef = useRef(value);
    latestValueRef.current = value;
    const latestMarksRef = useRef(marks);
    latestMarksRef.current = marks;
    const latestItemIdRef = useRef(itemId);
    latestItemIdRef.current = itemId;

    const emitSelectionInfo = useCallback(
      (sel: { start: number; end: number }) => {
        if (!onSelectionInfoChange) return;
        if (sel.start >= sel.end) {
          onSelectionInfoChange({
            hasSelection: false,
            activeBold: false,
            activeLarge: false,
          });
          return;
        }
        const state = getSelectionVisualState(
          latestMarksRef.current,
          sel.start,
          sel.end
        );
        onSelectionInfoChange({
          hasSelection: true,
          activeBold: state.activeBold,
          activeLarge: state.activeLarge,
        });
      },
      [onSelectionInfoChange]
    );

    const syncDom = useCallback(
      (force = false) => {
        const el = editableRef.current;
        const itemSwitched = prevItemIdRef.current !== itemId;
        if (itemSwitched) {
          composingRef.current = false;
        }
        if (!el || composingRef.current) return;

        const rawScopeSel =
          showInactiveSelectionHighlight && !editorFocused
            ? inactiveSelRange
            : null;
        const activeScopeHighlight =
          rawScopeSel &&
          Math.max(0, Math.min(value.length, rawScopeSel.start)) <
            Math.max(0, Math.min(value.length, rawScopeSel.end))
            ? {
                start: Math.max(0, Math.min(value.length, rawScopeSel.start)),
                end: Math.max(0, Math.min(value.length, rawScopeSel.end)),
              }
            : null;

        const sig = JSON.stringify({
          value,
          marks,
          fontSize,
          highlightQuery: highlightQuery.trim().toLowerCase(),
          isWhiteboard,
          activeScopeHighlight,
        });

        const currentInfo = collectDomTextInfo(el);
        if (
          !force &&
          !itemSwitched &&
          domSigRef.current === sig &&
          currentInfo.text === value
        ) {
          if (pendingSelectionRef.current) {
            const p = pendingSelectionRef.current;
            pendingSelectionRef.current = null;
            if (p.forceFocus || document.activeElement === el) {
              if (p.forceFocus) el.focus({ preventScroll: true });
              setDomSelectionOffsets(
                el,
                p.start,
                p.end,
                p.scrollIntoView,
                isVertical
              );
              lastSelectionRef.current = { start: p.start, end: p.end };
              emitSelectionInfo({ start: p.start, end: p.end });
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
        const segments = buildVisualSegments(value, marks);
        const hitRanges = findMatchRanges(value, highlightQuery);
        const hitClass = isWhiteboard
          ? 'ssb-search-hit ssb-search-hit-wb'
          : 'ssb-search-hit ssb-search-hit-dark';
        const largePx = Math.round(fontSize * 1.35);

        const appendWithHits = (
          parent: Node,
          text: string,
          segStart: number
        ) => {
          const segEnd = segStart + text.length;
          if (segStart >= segEnd) return;
          if (hitRanges.length === 0 && !activeScopeHighlight) {
            parent.appendChild(document.createTextNode(text));
            return;
          }

          const cuts = new Set<number>([segStart, segEnd]);
          for (const hr of hitRanges) {
            if (hr.end <= segStart) continue;
            if (hr.start >= segEnd) break;
            cuts.add(Math.max(segStart, hr.start));
            cuts.add(Math.min(segEnd, hr.end));
          }
          if (
            activeScopeHighlight &&
            activeScopeHighlight.end > segStart &&
            activeScopeHighlight.start < segEnd
          ) {
            cuts.add(Math.max(segStart, activeScopeHighlight.start));
            cuts.add(Math.min(segEnd, activeScopeHighlight.end));
          }

          const sortedCuts = Array.from(cuts).sort((a, b) => a - b);
          for (let i = 0; i < sortedCuts.length - 1; i++) {
            const a = sortedCuts[i];
            const b = sortedCuts[i + 1];
            if (a >= b) continue;

            const sliceText = text.slice(a - segStart, b - segStart);
            const hitIdx = hitRanges.findIndex(
              (hr) => hr.start <= a && b <= hr.end
            );
            const inScope = Boolean(
              activeScopeHighlight &&
                a >= activeScopeHighlight.start &&
                b <= activeScopeHighlight.end
            );

            let node: Node = document.createTextNode(sliceText);
            if (hitIdx !== -1) {
              const hitSpan = document.createElement('span');
              hitSpan.dataset.searchHit = 'true';
              hitSpan.dataset.hitIndex = String(hitIdx);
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

        let segOffset = 0;
        for (const seg of segments) {
          if (!seg.bold && !seg.large) {
            appendWithHits(frag, seg.text, segOffset);
          } else {
            const span = document.createElement('span');
            span.dataset.visual = 'true';
            if (seg.bold) {
              span.style.fontWeight = '700';
            }
            if (seg.large) {
              span.style.fontSize = `${largePx}px`;
            }
            appendWithHits(span, seg.text, segOffset);
            frag.appendChild(span);
          }
          segOffset += seg.text.length;
        }

        if (value === '' || value.endsWith('\n')) {
          const br = document.createElement('br');
          br.dataset.sentinel = 'true';
          frag.appendChild(br);
        }

        el.replaceChildren(frag);
        domSigRef.current = sig;
        el.scrollTop = prevScrollTop;
        el.scrollLeft = prevScrollLeft;

        if (itemSwitched) {
          pendingSelectionRef.current = null;
          lastSelectionRef.current = { start: 0, end: 0 };
          setInactiveSelRange(null);
          emitSelectionInfo({ start: 0, end: 0 });
        } else if (pendingSelectionRef.current) {
          const p = pendingSelectionRef.current;
          pendingSelectionRef.current = null;
          if (p.forceFocus || document.activeElement === el) {
            if (p.forceFocus) el.focus({ preventScroll: true });
            setDomSelectionOffsets(
              el,
              p.start,
              p.end,
              p.scrollIntoView,
              isVertical
            );
            lastSelectionRef.current = { start: p.start, end: p.end };
            emitSelectionInfo({ start: p.start, end: p.end });
          }
        } else if (document.activeElement !== el) {
          const s = Math.max(0, Math.min(value.length, lastSelectionRef.current.start));
          const e = Math.max(s, Math.min(value.length, lastSelectionRef.current.end));
          if (s !== lastSelectionRef.current.start || e !== lastSelectionRef.current.end) {
            lastSelectionRef.current = { start: s, end: e };
            setInactiveSelRange({ start: s, end: e });
            emitSelectionInfo({ start: s, end: e });
          }
        }
        requestAnimationFrame(measureScroll);
      },
      [
        value,
        marks,
        fontSize,
        highlightQuery,
        showInactiveSelectionHighlight,
        editorFocused,
        inactiveSelRange,
        isWhiteboard,
        itemId,
        isVertical,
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
        if (document.activeElement !== el) return;
        const offsets = getDomSelectionOffsets(el);
        if (!offsets) return;
        lastSelectionRef.current = offsets;
        emitSelectionInfo(offsets);
      };
      document.addEventListener('selectionchange', handleSelectionChange);
      return () =>
        document.removeEventListener('selectionchange', handleSelectionChange);
    }, [emitSelectionInfo]);

    useEffect(() => {
      if (showInactiveSelectionHighlight && !editorFocused) {
        const len = latestValueRef.current.length;
        const s = Math.max(0, Math.min(len, lastSelectionRef.current.start));
        const e = Math.max(s, Math.min(len, lastSelectionRef.current.end));
        setInactiveSelRange({ start: s, end: e });
      }
    }, [showInactiveSelectionHighlight, editorFocused]);

    useImperativeHandle(
      ref,
      () => ({
        focus() {
          editableRef.current?.focus();
        },
        getSelection() {
          const el = editableRef.current;
          if (el && document.activeElement === el) {
            const live = getDomSelectionOffsets(el);
            if (live) {
              lastSelectionRef.current = live;
              return live;
            }
          }
          const len = latestValueRef.current.length;
          const s = Math.max(0, Math.min(len, lastSelectionRef.current.start));
          const e = Math.max(s, Math.min(len, lastSelectionRef.current.end));
          return { start: s, end: e };
        },
        setSelection(
          start: number,
          end: number,
          scrollIntoView = false,
          focus = true
        ) {
          const len = latestValueRef.current.length;
          const s = Math.max(0, Math.min(len, start));
          const e = Math.max(s, Math.min(len, end));
          lastSelectionRef.current = { start: s, end: e };
          setInactiveSelRange({ start: s, end: e });
          emitSelectionInfo({ start: s, end: e });
          pendingSelectionRef.current = {
            start: s,
            end: e,
            scrollIntoView,
            forceFocus: focus,
          };
          const el = editableRef.current;
          if (el && !composingRef.current) {
            const cur = collectDomTextInfo(el).text;
            if (cur === latestValueRef.current) {
              if (focus || document.activeElement === el) {
                pendingSelectionRef.current = null;
                if (focus) el.focus({ preventScroll: true });
                setDomSelectionOffsets(el, s, e, scrollIntoView, isVertical);
              } else {
                pendingSelectionRef.current = null;
              }
            }
          }
        },
      }),
      [emitSelectionInfo, isVertical]
    );

    const commitFromDom = () => {
      if (prevItemIdRef.current !== latestItemIdRef.current) return;
      const el = editableRef.current;
      if (!el) return;
      const { text } = collectDomTextInfo(el);
      const sel = getDomSelectionOffsets(el) ?? {
        start: text.length,
        end: text.length,
      };
      lastSelectionRef.current = sel;
      pendingSelectionRef.current = sel;
      if (text !== latestValueRef.current) {
        onChangeBody(text);
      } else {
        syncDom(true);
      }
      emitSelectionInfo(sel);
    };

    const handleInput = () => {
      if (composingRef.current) return;
      commitFromDom();
    };

    const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
      if (e.nativeEvent.isComposing || composingRef.current) return;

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
      }

      if (e.key === 'Enter') {
        e.preventDefault();
        const el = editableRef.current;
        if (!el) return;
        const cur = latestValueRef.current;
        const sel = getDomSelectionOffsets(el) ?? lastSelectionRef.current;
        const nextText =
          cur.slice(0, sel.start) + '\n' + cur.slice(sel.end);
        const caret = sel.start + 1;
        lastSelectionRef.current = { start: caret, end: caret };
        pendingSelectionRef.current = {
          start: caret,
          end: caret,
          scrollIntoView: true,
        };
        onChangeBody(nextText);
      }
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
      const cur = latestValueRef.current;
      const sel =
        (el ? getDomSelectionOffsets(el) : null) ?? lastSelectionRef.current;
      const nextText = cur.slice(0, sel.start) + pasted + cur.slice(sel.end);
      const caret = sel.start + pasted.length;
      lastSelectionRef.current = { start: caret, end: caret };
      pendingSelectionRef.current = {
        start: caret,
        end: caret,
        scrollIntoView: true,
      };
      onChangeBody(nextText);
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
          onInput={handleInput}
          onFocus={() => setEditorFocused(true)}
          onBlur={() => {
            setEditorFocused(false);
            setInactiveSelRange(lastSelectionRef.current);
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
          onPaste={handlePaste}
          style={writingStyle}
          className={`h-full w-full p-5 whitespace-pre-wrap break-words focus:outline-none ${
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

VisualTextEditor.displayName = 'VisualTextEditor';
