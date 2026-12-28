import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import ReactMarkdown, { type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { Check, ExternalLink, Film, Image as ImageIcon, Square } from 'lucide-react';
import {
  EditorFontFamily,
  SupportedExtension,
  VisualTextMark,
  WritingDirection,
} from '../types/workspace';
import {
  detectStandaloneMediaUrl,
  extractYouTubeId,
  extractYouTubeLinksFromText,
  isVideoPath,
  looksLikeHtmlContent,
  looksLikeMarkdownText,
  parseYouTubeLink,
  preprocessCjkEmphasis,
  sanitizeHtmlForPreview,
  YouTubeLinkMatch,
} from '../lib/markdown';
import { buildVisualSegments } from '../lib/visualMarks';
import {
  findMatchRanges,
  highlightHtmlDocumentMatches,
  renderHighlightedText,
} from '../lib/searchHighlight';
import { UiDictionary } from '../lib/i18n';
import { YouTubeEmbedCard } from './YouTubeEmbedCard';

interface MarkdownPreviewProps {
  content: string;
  extension: SupportedExtension;
  categoryName: string;
  documentTitle?: string;
  suppressDuplicateTitle?: boolean;
  whiteboardMode: boolean;
  fontSize: number;
  fontWeight?: number;
  lineHeight: number;
  inkOpacity?: number;
  fontFamily: EditorFontFamily;
  writingDirection?: WritingDirection;
  visualMarks?: VisualTextMark[];
  highlightQuery?: string;
  dict: UiDictionary;
  resolveMediaUrl: (
    categoryName: string,
    relativePath: string
  ) => Promise<string | null>;
  onToggleChecklistLine?: (lineIndex: number) => void;
  onExpandMedia?: (src: string, kind: 'image' | 'video', caption: string) => void;
}

interface PreviewCodeBlockFrameProps {
  lang: string;
  codeBoxClass: string;
  borderClass: string;
  mutedColor: string;
  whiteboardMode: boolean;
  isVertical: boolean;
  dict: UiDictionary;
  children: React.ReactNode;
}

const PreviewCodeBlockFrame: React.FC<PreviewCodeBlockFrameProps> = ({
  lang,
  codeBoxClass,
  borderClass,
  mutedColor,
  whiteboardMode,
  isVertical,
  dict,
  children,
}) => {
  const preRef = useRef<HTMLPreElement | null>(null);
  const [copied, setCopied] = useState(false);

  const getPlainText = () => {
    const raw = preRef.current?.textContent ?? '';
    return raw.replace(/\r?\n$/, '');
  };

  const handleSelectAll = () => {
    const pre = preRef.current;
    if (!pre || typeof window === 'undefined') return;
    const sel = window.getSelection();
    if (!sel) return;
    const range = document.createRange();
    range.selectNodeContents(pre);
    sel.removeAllRanges();
    sel.addRange(range);
  };

  const handleCopy = async () => {
    const text = getPlainText();
    if (!text) return;
    const markDone = () => {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    };
    try {
      await navigator.clipboard.writeText(text);
      markDone();
    } catch {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
      markDone();
    }
  };

  const isPromptBlock = ['prompt', 'text', 'plaintext'].includes(
    lang.trim().toLowerCase()
  );

  const frameStyleClass = isPromptBlock
    ? whiteboardMode
      ? 'border-[#94A3B8] border-l-[3px] border-l-[#B45309] bg-[#F1F5F9] text-[#0F172A]'
      : 'border-[var(--border-strong)] border-l-[3px] border-l-[var(--accent)] bg-[color-mix(in_srgb,var(--accent)_7%,var(--bg-code))] text-[var(--text-primary)]'
    : codeBoxClass;
  const headerClass = isPromptBlock
    ? whiteboardMode
      ? 'border-[#CBD5E1] bg-[#E2E8F0]'
      : 'border-[var(--border-main)] bg-[color-mix(in_srgb,var(--accent)_11%,var(--bg-surface))]'
    : whiteboardMode
    ? `${borderClass} bg-[#F1F5F9]`
    : `${borderClass} bg-[var(--bg-surface)]`;
  const labelToneClass = isPromptBlock
    ? whiteboardMode
      ? 'text-[#92400E]'
      : 'text-[var(--accent)]'
    : mutedColor;
  const btnCls = whiteboardMode
    ? 'border-[#CBD5E1] bg-white/60 text-[#475569] hover:border-[#64748B] hover:text-[#0F172A]'
    : 'border-[var(--border-main)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]';

  return (
    <div className={`my-3 overflow-hidden border ${frameStyleClass}`}>
      <div
        className={`flex items-center justify-between gap-2 border-b ${headerClass} px-3 py-1 select-none`}
      >
        <span
          className={`truncate font-mono-tabular text-[10px] font-semibold uppercase tracking-wider ${labelToneClass}`}
        >
          {lang ? lang.toUpperCase() : dict.codeBlockDefaultLabel}
        </span>
        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            onClick={handleSelectAll}
            title={dict.codeBlockSelectTitle}
            className={`border px-1.5 py-0.5 text-[10px] font-medium transition-colors ${btnCls}`}
          >
            {dict.codeBlockSelectBtn}
          </button>
          <button
            type="button"
            onClick={handleCopy}
            className={`border px-1.5 py-0.5 text-[10px] font-medium transition-colors ${
              copied
                ? 'border-[var(--accent)] text-[var(--accent)]'
                : btnCls
            }`}
          >
            {copied ? dict.codeBlockCopiedBtn : dict.codeBlockCopyBtn}
          </button>
        </div>
      </div>
      <pre
        ref={preRef}
        className={`p-3.5 font-mono-tabular text-[0.88em] leading-relaxed ${
          isVertical || isPromptBlock
            ? 'whitespace-pre-wrap break-words'
            : 'overflow-x-auto'
        }`}
      >
        {children}
      </pre>
    </div>
  );
};

interface MediaBlockProps {
  src: string;
  alt: string;
  categoryName: string;
  whiteboardMode: boolean;
  dict: UiDictionary;
  resolveMediaUrl: (
    categoryName: string,
    relativePath: string
  ) => Promise<string | null>;
  onExpandMedia?: (src: string, kind: 'image' | 'video', caption: string) => void;
}

const LocalMediaRenderer: React.FC<MediaBlockProps> = ({
  src,
  alt,
  categoryName,
  whiteboardMode,
  dict,
  resolveMediaUrl,
  onExpandMedia,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [shouldLoad, setShouldLoad] = useState<boolean>(
    () => typeof IntersectionObserver === 'undefined'
  );
  const [resolvedUrl, setResolvedUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [errored, setErrored] = useState(false);

  const isLocalAsset =
    src.startsWith('assets/') || src.startsWith('./assets/');
  const isVideo = isVideoPath(src);

  useEffect(() => {
    setShouldLoad(typeof IntersectionObserver === 'undefined');
    setResolvedUrl(null);
    setLoading(true);
    setErrored(false);
  }, [src, categoryName]);

  useEffect(() => {
    if (shouldLoad) return;
    const el = containerRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') {
      setShouldLoad(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setShouldLoad(true);
          observer.disconnect();
        }
      },
      { rootMargin: '400px 0px' }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [shouldLoad, src, categoryName]);

  useEffect(() => {
    if (!shouldLoad) return;
    let active = true;
    setLoading(true);
    setErrored(false);

    if (isLocalAsset) {
      resolveMediaUrl(categoryName, src)
        .then((url) => {
          if (!active) return;
          setResolvedUrl(url);
          if (!url) setErrored(true);
          setLoading(false);
        })
        .catch(() => {
          if (!active) return;
          setErrored(true);
          setLoading(false);
        });
    } else {
      setResolvedUrl(src);
      setLoading(false);
    }

    return () => {
      active = false;
    };
  }, [shouldLoad, src, categoryName, isLocalAsset, resolveMediaUrl]);

  const isExternalHttp =
    src.startsWith('https://') || src.startsWith('http://');

  const frameBorder = whiteboardMode
    ? 'border-[#CBD5E1] bg-[#F8FAFC]'
    : 'border-[var(--border-main)] bg-[var(--bg-surface)]';
  const captionText = whiteboardMode ? 'text-[#475569]' : 'text-[var(--text-secondary)]';
  const borderSep = whiteboardMode ? 'border-[#CBD5E1]' : 'border-[var(--border-main)]';

  if (!shouldLoad || loading) {
    return (
      <div
        ref={containerRef}
        className={`my-3 flex h-44 items-center justify-center border ${frameBorder} text-xs ${captionText}`}
      >
        {dict.loadingMedia}
      </div>
    );
  }

  if (errored || !resolvedUrl) {
    return (
      <div className={`my-3 flex items-center gap-2 border ${frameBorder} px-3 py-2.5 text-xs ${captionText}`}>
        {isVideo ? (
          <Film className="h-4 w-4 shrink-0" />
        ) : (
          <ImageIcon className="h-4 w-4 shrink-0" />
        )}
        <span className="min-w-0 flex-1 truncate font-mono-tabular">{src}</span>
        {isExternalHttp && (
          <a
            href={src}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex shrink-0 items-center gap-1 font-medium text-[var(--accent)] hover:underline whitespace-nowrap"
          >
            <span>{dict.openExternalUrl}</span>
            <ExternalLink className="h-3 w-3" />
          </a>
        )}
        <span className="shrink-0 opacity-70">{dict.mediaNotFound}</span>
      </div>
    );
  }

  if (isVideo) {
    return (
      <figure
        style={{ writingMode: 'horizontal-tb' }}
        className={`my-3 max-w-full overflow-hidden border ${frameBorder}`}
      >
        <video
          src={resolvedUrl}
          controls
          playsInline
          preload="metadata"
          className="max-h-80 w-full bg-black object-contain"
          onError={() => setErrored(true)}
        />
        <figcaption className={`flex items-center justify-between gap-2 border-t ${borderSep} px-3 py-1.5 text-[11px] ${captionText}`}>
          <span className="min-w-0 flex-1 truncate font-mono-tabular">{alt || src}</span>
          <div className="flex shrink-0 items-center gap-2.5">
            {isExternalHttp && (
              <a
                href={src}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 font-medium text-[var(--text-secondary)] hover:text-[var(--accent)] whitespace-nowrap"
              >
                <span>{dict.openExternalUrl}</span>
                <ExternalLink className="h-3 w-3" />
              </a>
            )}
            {onExpandMedia && (
              <button
                type="button"
                onClick={() => onExpandMedia(resolvedUrl, 'video', alt || src)}
                className="shrink-0 font-medium text-[#D97706] hover:text-[#F59E0B] whitespace-nowrap"
              >
                {dict.enlarge}
              </button>
            )}
          </div>
        </figcaption>
      </figure>
    );
  }

  return (
    <figure
      style={{ writingMode: 'horizontal-tb' }}
      className={`my-3 max-w-full overflow-hidden border ${frameBorder}`}
    >
      <button
        type="button"
        onClick={() => onExpandMedia?.(resolvedUrl, 'image', alt || src)}
        className="block w-full cursor-zoom-in text-left"
      >
        <img
          src={resolvedUrl}
          alt={alt || src}
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          className="max-h-80 w-full bg-black/5 object-contain"
          onError={() => setErrored(true)}
        />
      </button>
      <figcaption className={`flex items-center justify-between gap-2 border-t ${borderSep} px-3 py-1.5 text-[11px] ${captionText}`}>
        <span className="min-w-0 flex-1 truncate font-mono-tabular">{alt || src}</span>
        <div className="flex shrink-0 items-center gap-2.5">
          {isExternalHttp && (
            <a
              href={src}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 font-medium text-[var(--text-secondary)] hover:text-[var(--accent)] whitespace-nowrap"
            >
              <span>{dict.openExternalUrl}</span>
              <ExternalLink className="h-3 w-3" />
            </a>
          )}
          {onExpandMedia && (
            <button
              type="button"
              onClick={() => onExpandMedia(resolvedUrl, 'image', alt || src)}
              className="shrink-0 font-medium text-[#D97706] hover:text-[#F59E0B] whitespace-nowrap"
            >
              {dict.enlarge}
            </button>
          )}
        </div>
      </figcaption>
    </figure>
  );
};

interface HastNode {
  type: string;
  tagName?: string;
  value?: string;
  properties?: Record<string, unknown>;
  children?: HastNode[];
  position?: {
    start?: {
      line?: number;
    };
  };
}

export function slugifyHeading(raw: string): string {
  return raw
    .normalize('NFC')
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\p{M}\s_-]/gu, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function extractHastText(node: HastNode | undefined): string {
  if (!node) return '';
  if (node.type === 'text' && typeof node.value === 'string') {
    return node.value;
  }
  if (Array.isArray(node.children)) {
    return node.children.map((child) => extractHastText(child)).join('');
  }
  return '';
}

function extractHastYouTubeLinks(node: HastNode | undefined): YouTubeLinkMatch[] {
  if (!node) return [];
  const out: YouTubeLinkMatch[] = [];
  const seenIds = new Set<string>();

  const visit = (cur: HastNode, insideCode: boolean) => {
    const nextInsideCode =
      insideCode ||
      (cur.type === 'element' &&
        (cur.tagName === 'code' || cur.tagName === 'pre'));

    if (cur.type === 'element' && cur.tagName === 'a') {
      const href =
        typeof cur.properties?.href === 'string' ? cur.properties.href.trim() : '';
      if (href) {
        const parsed = parseYouTubeLink(href);
        if (parsed && !seenIds.has(parsed.videoId)) {
          seenIds.add(parsed.videoId);
          out.push(parsed);
        }
      }
    }

    if (!nextInsideCode && cur.type === 'text' && typeof cur.value === 'string') {
      for (const yt of extractYouTubeLinksFromText(cur.value)) {
        if (!seenIds.has(yt.videoId)) {
          seenIds.add(yt.videoId);
          out.push(yt);
        }
      }
    }

    if (Array.isArray(cur.children)) {
      for (const child of cur.children) {
        visit(child, nextInsideCode);
      }
    }
  };

  visit(node, false);
  return out;
}

function hasClassName(node: HastNode | undefined, targetClass: string): boolean {
  const cls = node?.properties?.className;
  if (Array.isArray(cls)) {
    return cls.includes(targetClass);
  }
  if (typeof cls === 'string') {
    return cls.split(/\s+/).includes(targetClass);
  }
  return false;
}

function findTaskCheckboxInput(node: HastNode | undefined): HastNode | null {
  if (!node || !Array.isArray(node.children)) return null;
  for (const child of node.children) {
    if (
      child.type === 'element' &&
      child.tagName === 'input' &&
      child.properties?.type === 'checkbox'
    ) {
      return child;
    }
    if (child.type === 'element' && child.tagName === 'p') {
      const nested = findTaskCheckboxInput(child);
      if (nested) return nested;
    }
  }
  return null;
}

function createStripSentinelPlugin(sentinel: string | null) {
  return () => (tree: HastNode) => {
    if (!sentinel) return;
    const walk = (node: HastNode) => {
      if (!Array.isArray(node.children)) return;
      const nextChildren: HastNode[] = [];
      for (const child of node.children) {
        if (child.type === 'text' && typeof child.value === 'string') {
          const cleaned = child.value.includes(sentinel)
            ? child.value.split(sentinel).join('')
            : child.value;
          if (cleaned.length > 0) {
            child.value = cleaned;
            nextChildren.push(child);
          }
        } else {
          walk(child);
          nextChildren.push(child);
        }
      }
      node.children = nextChildren;
    };
    walk(tree);
  };
}

function createHeadingSlugAndCodePlugin() {
  const HEADING_TAGS = new Set(['h1', 'h2', 'h3', 'h4', 'h5', 'h6']);
  return () => (tree: HastNode) => {
    const slugCounts = new Map<string, number>();
    let headingCounter = 0;

    const walk = (node: HastNode) => {
      if (node.type === 'element' && node.tagName && HEADING_TAGS.has(node.tagName)) {
        headingCounter += 1;
        const text = extractHastText(node);
        const lineNum = node.position?.start?.line;
        const base =
          slugifyHeading(text) ||
          (typeof lineNum === 'number'
            ? `section-${lineNum - 1}`
            : `section-${headingCounter}`);
        const count = slugCounts.get(base) ?? 0;
        slugCounts.set(base, count + 1);
        const uniqueId = count === 0 ? base : `${base}-${count}`;

        node.properties = node.properties ?? {};
        node.properties.id = uniqueId;
        if (typeof lineNum === 'number') {
          node.properties['data-md-heading-line'] = lineNum - 1;
        }
      }

      if (node.type === 'element' && node.tagName === 'pre' && Array.isArray(node.children)) {
        for (const child of node.children) {
          if (child.type === 'element' && child.tagName === 'code') {
            child.properties = child.properties ?? {};
            child.properties['data-code-block'] = 'true';
          }
        }
      }

      if (Array.isArray(node.children)) {
        for (const child of node.children) {
          walk(child);
        }
      }
    };

    walk(tree);
  };
}

function createSearchHighlightPlugin(query: string, whiteboardMode: boolean) {
  const trimmed = query.trim();
  const hitClass = whiteboardMode
    ? 'ssb-search-hit ssb-search-hit-wb'
    : 'ssb-search-hit ssb-search-hit-dark';
  const SKIP_TAGS = new Set(['mark', 'script', 'style', 'noscript']);

  return () => (tree: HastNode) => {
    if (!trimmed) return;

    const walk = (node: HastNode) => {
      if (node.type === 'element' && node.tagName && SKIP_TAGS.has(node.tagName)) {
        return;
      }
      if (!Array.isArray(node.children)) return;

      const nextChildren: HastNode[] = [];
      for (const child of node.children) {
        if (child.type === 'text' && typeof child.value === 'string') {
          const ranges = findMatchRanges(child.value, trimmed);
          if (ranges.length === 0) {
            nextChildren.push(child);
            continue;
          }
          let cursor = 0;
          for (const r of ranges) {
            if (r.start > cursor) {
              nextChildren.push({
                type: 'text',
                value: child.value.slice(cursor, r.start),
              });
            }
            nextChildren.push({
              type: 'element',
              tagName: 'mark',
              properties: {
                className: hitClass,
                'data-search-hit': 'true',
              },
              children: [
                {
                  type: 'text',
                  value: child.value.slice(r.start, r.end),
                },
              ],
            });
            cursor = r.end;
          }
          if (cursor < child.value.length) {
            nextChildren.push({
              type: 'text',
              value: child.value.slice(cursor),
            });
          }
        } else {
          walk(child);
          nextChildren.push(child);
        }
      }
      node.children = nextChildren;
    };

    walk(tree);
  };
}

function normalizeHeadingForCompare(text: string): string {
  return text
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

export const MarkdownPreview: React.FC<MarkdownPreviewProps> = ({
  content,
  extension,
  categoryName,
  documentTitle = '',
  suppressDuplicateTitle = false,
  whiteboardMode,
  fontSize,
  fontWeight = 400,
  lineHeight,
  inkOpacity = 100,
  fontFamily,
  writingDirection = 'horizontal',
  visualMarks = [],
  highlightQuery = '',
  dict,
  resolveMediaUrl,
  onToggleChecklistLine,
  onExpandMedia,
}) => {
  const previewRootRef = useRef<HTMLDivElement | null>(null);

  const isVertical = writingDirection === 'vertical';
  const normalizedOpacity = Math.min(100, Math.max(30, inkOpacity));
  const customInkActive = normalizedOpacity < 100;
  const resolvedInkColor = customInkActive
    ? whiteboardMode
      ? `rgba(17, 24, 39, ${normalizedOpacity / 100})`
      : `color-mix(in srgb, var(--text-primary) ${normalizedOpacity}%, transparent)`
    : undefined;
  const fontClass =
    fontFamily === 'mono'
      ? 'font-mono-tabular'
      : fontFamily === 'serif'
      ? 'font-serif-jp'
      : fontFamily === 'meiryo'
      ? 'font-meiryo'
      : '';
  const bodyColor = customInkActive
    ? 'text-[var(--ink-color)]'
    : whiteboardMode
    ? 'text-[#111827]'
    : 'text-[var(--text-primary)]';
  const mutedColor = whiteboardMode ? 'text-[#64748B]' : 'text-[var(--text-muted)]';
  const borderClass = whiteboardMode ? 'border-[#CBD5E1]' : 'border-[var(--border-main)]';
  const codeBoxClass = whiteboardMode
    ? 'border-[#CBD5E1] bg-[#F8FAFC] text-[#0F172A]'
    : 'border-[var(--border-main)] bg-[var(--bg-code)] text-[var(--text-primary)]';

  const textStyle: React.CSSProperties = {
    fontSize: `${fontSize}px`,
    fontWeight,
    lineHeight,
    writingMode: isVertical ? 'vertical-rl' : undefined,
    textOrientation: isVertical ? 'mixed' : undefined,
    ...(resolvedInkColor
      ? ({ '--ink-color': resolvedInkColor } as React.CSSProperties)
      : {}),
  };

  const scrollToAnchor = useCallback((rawHash: string) => {
    const root = previewRootRef.current;
    if (!root || !rawHash) return;
    let decoded = rawHash;
    try {
      decoded = decodeURIComponent(rawHash);
    } catch {
      decoded = rawHash;
    }

    const candidates = Array.from(root.querySelectorAll<HTMLElement>('[id]'));
    const exact = candidates.find(
      (el) => el.id === decoded || el.id === rawHash
    );
    const normalizedTarget = slugifyHeading(decoded);
    const targetEl =
      exact ||
      (normalizedTarget
        ? candidates.find(
            (el) =>
              el.id === normalizedTarget ||
              slugifyHeading(el.id) === normalizedTarget
          )
        : undefined);

    if (!targetEl) return;
    targetEl.scrollIntoView({
      behavior: 'smooth',
      block: 'start',
      inline: 'nearest',
    });
  }, []);

  const shouldRenderAsHtml =
    extension === 'html' ||
    ((extension === 'txt' || extension === 'md') && looksLikeHtmlContent(content));

  const injectLazyImageAttributes = useCallback((rawHtml: string): string => {
    if (!rawHtml || !rawHtml.includes('<img') && !rawHtml.includes('<IMG')) {
      return rawHtml;
    }
    const lower = rawHtml.toLowerCase();
    let cursor = 0;
    let idx = lower.indexOf('<img', cursor);
    if (idx === -1) return rawHtml;

    const parts: string[] = [];
    while (idx !== -1) {
      const nextChar = rawHtml[idx + 4];
      if (nextChar && !/[\s/>]/.test(nextChar)) {
        idx = lower.indexOf('<img', idx + 4);
        continue;
      }
      const gt = rawHtml.indexOf('>', idx + 4);
      if (gt === -1) break;

      const headEdge = lower.slice(idx, Math.min(gt, idx + 256));
      const tailEdge = gt - idx > 256 ? lower.slice(Math.max(idx, gt - 256), gt) : '';
      const hasLoading = /\bloading\s*=/.test(headEdge) || /\bloading\s*=/.test(tailEdge);
      const hasDecoding = /\bdecoding\s*=/.test(headEdge) || /\bdecoding\s*=/.test(tailEdge);

      if (!hasLoading || !hasDecoding) {
        const attrs = `${!hasLoading ? ' loading="lazy"' : ''}${!hasDecoding ? ' decoding="async"' : ''}`;
        parts.push(rawHtml.slice(cursor, idx + 4), attrs);
        cursor = idx + 4;
      }
      idx = lower.indexOf('<img', gt + 1);
    }

    if (parts.length === 0) return rawHtml;
    parts.push(rawHtml.slice(cursor));
    return parts.join('');
  }, []);

  const isTxtAsMarkdown =
    extension === 'txt' &&
    !shouldRenderAsHtml &&
    visualMarks.length === 0 &&
    looksLikeMarkdownText(content);

  const { processedContent, suppressedOnly, emphasisSentinel } = useMemo(() => {
    if (
      shouldRenderAsHtml ||
      extension === 'json' ||
      (extension === 'txt' && !isTxtAsMarkdown)
    ) {
      return {
        processedContent: content,
        suppressedOnly: false,
        emphasisSentinel: null as string | null,
      };
    }

    let next = content;
    let onlySuppressed = false;

    if (suppressDuplicateTitle && content.trim()) {
      const lines = content.split(/\r?\n/);
      let firstNonEmpty = 0;
      while (firstNonEmpty < lines.length && !lines[firstNonEmpty].trim()) {
        firstNonEmpty++;
      }
      if (firstNonEmpty < lines.length) {
        const h1Match = lines[firstNonEmpty].match(/^#\s+(.+)$/);
        if (h1Match) {
          const normalizedH1 = normalizeHeadingForCompare(h1Match[1]);
          const normalizedTitle = normalizeHeadingForCompare(documentTitle);
          if (normalizedTitle && normalizedH1 === normalizedTitle) {
            lines[firstNonEmpty] = '';
            next = lines.join('\n');
            onlySuppressed = !next.trim();
          }
        }
      }
    }

    if (!next.trim()) {
      return {
        processedContent: next,
        suppressedOnly: onlySuppressed,
        emphasisSentinel: null as string | null,
      };
    }

    const { text, sentinel } = preprocessCjkEmphasis(next);
    return {
      processedContent: text,
      suppressedOnly: onlySuppressed,
      emphasisSentinel: sentinel,
    };
  }, [
    content,
    documentTitle,
    extension,
    shouldRenderAsHtml,
    suppressDuplicateTitle,
  ]);

  const remarkPlugins = useMemo(
    () =>
      [[remarkGfm, { singleTilde: false }]] as NonNullable<
        React.ComponentProps<typeof ReactMarkdown>['remarkPlugins']
      >,
    []
  );

  const rehypePlugins = useMemo(() => {
    const plugins: unknown[] = [];
    if (emphasisSentinel) {
      plugins.push(createStripSentinelPlugin(emphasisSentinel));
    }
    plugins.push(createHeadingSlugAndCodePlugin());
    if (highlightQuery.trim()) {
      plugins.push(createSearchHighlightPlugin(highlightQuery, whiteboardMode));
    }
    return plugins as NonNullable<
      React.ComponentProps<typeof ReactMarkdown>['rehypePlugins']
    >;
  }, [emphasisSentinel, highlightQuery, whiteboardMode]);

  const markdownComponents = useMemo<Components>(() => {
    const makeHeading = (
      Tag: 'h1' | 'h2' | 'h3' | 'h4' | 'h5' | 'h6',
      cls: string
    ) => {
      const HeadingComponent = ({
        node: _node,
        children,
        className: _className,
        ...rest
      }: React.ComponentPropsWithoutRef<'h1'> & { node?: HastNode }) => (
        <Tag {...rest} className={`${cls} scroll-mt-3`}>
          {children}
        </Tag>
      );
      return HeadingComponent;
    };

    const linkClass = `underline underline-offset-2 transition-colors ${
      whiteboardMode
        ? 'text-[#0F172A] decoration-[#64748B] hover:text-[#B45309]'
        : 'text-[var(--text-primary)] decoration-[var(--text-muted)] hover:text-[var(--accent)]'
    }`;

    return {
      h1: makeHeading(
        'h1',
        `mt-4 mb-2 border-b ${borderClass} pb-1.5 text-[1.3em] font-bold ${bodyColor}`
      ),
      h2: makeHeading('h2', `mt-3.5 mb-1.5 text-[1.12em] font-semibold ${bodyColor}`),
      h3: makeHeading('h3', `mt-3 mb-1 text-[1em] font-semibold ${bodyColor}`),
      h4: makeHeading('h4', `mt-3 mb-1 text-[1em] font-semibold ${bodyColor}`),
      h5: makeHeading('h5', `mt-2.5 mb-1 text-[0.95em] font-semibold ${bodyColor}`),
      h6: makeHeading('h6', `mt-2.5 mb-1 text-[0.92em] font-semibold ${bodyColor}`),
      p: ({ node, children }) => {
        const hastNode = node as unknown as HastNode | undefined;
        const elementChildren = (hastNode?.children ?? []).filter(
          (c) => !(c.type === 'text' && (!c.value || !c.value.trim()))
        );
        if (
          elementChildren.length === 1 &&
          elementChildren[0].type === 'element' &&
          elementChildren[0].tagName === 'img'
        ) {
          return <>{children}</>;
        }

        const plainText = extractHastText(hastNode).trim();
        if (plainText && !/\s/.test(plainText)) {
          const standalone = detectStandaloneMediaUrl(plainText);
          if (standalone) {
            if (standalone.kind === 'youtube') {
              return (
                <YouTubeEmbedCard
                  videoId={standalone.videoId}
                  url={standalone.url}
                  whiteboardMode={whiteboardMode}
                  dict={dict}
                />
              );
            }
            return (
              <LocalMediaRenderer
                alt=""
                src={standalone.url}
                categoryName={categoryName}
                whiteboardMode={whiteboardMode}
                dict={dict}
                resolveMediaUrl={resolveMediaUrl}
                onExpandMedia={onExpandMedia}
              />
            );
          }
        }

        const hasImgChild = (hastNode?.children ?? []).some(
          (c) => c.type === 'element' && c.tagName === 'img'
        );
        const ytLinks = extractHastYouTubeLinks(hastNode);

        return (
          <>
            {hasImgChild ? (
              <div className={`my-2 ${bodyColor}`}>{children}</div>
            ) : (
              <p className={`my-2 ${bodyColor}`}>{children}</p>
            )}
            {ytLinks.map((yt) => (
              <YouTubeEmbedCard
                key={`p-yt-${yt.videoId}`}
                videoId={yt.videoId}
                url={yt.url}
                startSeconds={yt.startSeconds}
                whiteboardMode={whiteboardMode}
                dict={dict}
              />
            ))}
          </>
        );
      },
      a: ({ node: _node, href, children }) => {
        const rawHref = (href ?? '').trim();
        if (rawHref.startsWith('#')) {
          return (
            <a
              href={rawHref}
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                scrollToAnchor(rawHref.slice(1));
              }}
              className={linkClass}
            >
              {children}
            </a>
          );
        }

        const isSafeExternal =
          /^https?:\/\//i.test(rawHref) || /^mailto:/i.test(rawHref);
        if (isSafeExternal) {
          return (
            <a
              href={rawHref}
              target="_blank"
              rel="noopener noreferrer"
              className={linkClass}
            >
              {children}
            </a>
          );
        }

        return (
          <span className="font-mono-tabular opacity-75">
            {children}
            {rawHref ? ` (${rawHref})` : ''}
          </span>
        );
      },
      img: ({ node: _node, src, alt }) => {
        const mediaSrc = (src ?? '').trim();
        const mediaAlt = alt ?? '';
        if (!mediaSrc) return null;
        const ytId = extractYouTubeId(mediaSrc);
        if (ytId) {
          return (
            <YouTubeEmbedCard
              videoId={ytId}
              url={mediaSrc}
              alt={mediaAlt}
              whiteboardMode={whiteboardMode}
              dict={dict}
            />
          );
        }
        return (
          <LocalMediaRenderer
            alt={mediaAlt}
            src={mediaSrc}
            categoryName={categoryName}
            whiteboardMode={whiteboardMode}
            dict={dict}
            resolveMediaUrl={resolveMediaUrl}
            onExpandMedia={onExpandMedia}
          />
        );
      },
      pre: ({ node, children }) => {
        const hastNode = node as unknown as HastNode | undefined;
        let lang = '';
        const codeChild = hastNode?.children?.find(
          (c) => c.type === 'element' && c.tagName === 'code'
        );
        const codeCls = codeChild?.properties?.className;
        if (Array.isArray(codeCls)) {
          const langClass = codeCls.find(
            (c): c is string => typeof c === 'string' && c.startsWith('language-')
          );
          if (langClass) lang = langClass.slice('language-'.length);
        } else if (typeof codeCls === 'string' && codeCls.startsWith('language-')) {
          lang = codeCls.slice('language-'.length);
        }

        return (
          <PreviewCodeBlockFrame
            lang={lang}
            codeBoxClass={codeBoxClass}
            borderClass={borderClass}
            mutedColor={mutedColor}
            whiteboardMode={whiteboardMode}
            isVertical={isVertical}
            dict={dict}
          >
            {children}
          </PreviewCodeBlockFrame>
        );
      },
      code: ({ node, children, className: _className, ...rest }) => {
        const hastNode = node as unknown as HastNode | undefined;
        const isBlockCode =
          hastNode?.properties?.['data-code-block'] === 'true' ||
          (rest as Record<string, unknown>)['data-code-block'] === 'true';
        if (isBlockCode) {
          return <code>{children}</code>;
        }
        return (
          <code
            className={`border px-1.5 py-0.5 font-mono-tabular text-[0.85em] ${
              whiteboardMode
                ? 'border-[#CBD5E1] bg-[#F1F5F9] text-[#0F172A]'
                : 'border-[var(--border-main)] bg-[var(--bg-surface)] text-[var(--text-primary)]'
            }`}
          >
            {children}
          </code>
        );
      },
      blockquote: ({ children }) => (
        <blockquote
          className={`my-3 border px-4 py-2.5 [&>p]:my-1 [&>p:first-child]:mt-0 [&>p:last-child]:mb-0 ${
            whiteboardMode
              ? 'border-[#CBD5E1] bg-[#F8FAFC] text-[#475569]'
              : 'border-[var(--border-main)] bg-[var(--bg-surface)] text-[var(--text-secondary)]'
          }`}
        >
          {children}
        </blockquote>
      ),
      hr: () => <hr className={`my-4 border-0 border-t ${borderClass}`} />,
      ul: ({ node, children }) => {
        const hastNode = node as unknown as HastNode | undefined;
        const isTaskList = hasClassName(hastNode, 'contains-task-list');
        return (
          <ul
            className={`my-2 ${
              isTaskList ? 'space-y-0.5 pl-0 list-none' : 'space-y-1 pl-5 list-disc'
            } ${bodyColor}`}
          >
            {children}
          </ul>
        );
      },
      ol: ({ children }) => (
        <ol className={`my-2 space-y-1 pl-5 list-decimal ${bodyColor}`}>
          {children}
        </ol>
      ),
      li: ({ node, children }) => {
        const hastNode = node as unknown as HastNode | undefined;
        if (hasClassName(hastNode, 'task-list-item')) {
          const checkboxInput = findTaskCheckboxInput(hastNode);
          const checked = Boolean(checkboxInput?.properties?.checked);
          const lineIndex =
            typeof hastNode?.position?.start?.line === 'number'
              ? hastNode.position.start.line - 1
              : -1;
          const ytLinks = extractHastYouTubeLinks(hastNode);

          return (
            <li className="list-none my-1">
              <div
                className={`flex w-full items-start gap-2.5 px-1 py-1 text-left transition-colors ${
                  whiteboardMode ? 'hover:bg-[#F1F5F9]' : 'hover:bg-[var(--bg-hover)]'
                }`}
              >
                <button
                  type="button"
                  role="checkbox"
                  aria-checked={checked}
                  onClick={() => {
                    if (lineIndex >= 0) onToggleChecklistLine?.(lineIndex);
                  }}
                  className={`mt-1 flex h-4 w-4 shrink-0 items-center justify-center border ${
                    checked
                      ? 'border-[#D97706] bg-[#D97706] text-[#090B0E]'
                      : whiteboardMode
                      ? 'border-[#64748B] bg-white text-transparent'
                      : 'border-[var(--border-strong)] bg-[var(--bg-input)] text-transparent'
                  }`}
                >
                  {checked ? (
                    <Check className="h-3 w-3 stroke-[2.5]" />
                  ) : (
                    <Square className="h-3 w-3 opacity-0" />
                  )}
                </button>
                <span
                  onClick={(e) => {
                    if ((e.target as HTMLElement | null)?.closest('a')) return;
                    if (lineIndex >= 0) onToggleChecklistLine?.(lineIndex);
                  }}
                  className={`min-w-0 flex-1 cursor-pointer [&>p]:inline [&>p]:m-0 ${
                    checked ? `${mutedColor} line-through` : bodyColor
                  }`}
                >
                  {children}
                </span>
              </div>
              {ytLinks.map((yt) => (
                <YouTubeEmbedCard
                  key={`chk-yt-${lineIndex}-${yt.videoId}`}
                  videoId={yt.videoId}
                  url={yt.url}
                  startSeconds={yt.startSeconds}
                  whiteboardMode={whiteboardMode}
                  dict={dict}
                />
              ))}
            </li>
          );
        }

        const hasDirectParagraph = (hastNode?.children ?? []).some(
          (c) => c.type === 'element' && c.tagName === 'p'
        );
        const ytLinks = hasDirectParagraph ? [] : extractHastYouTubeLinks(hastNode);

        return (
          <li>
            {children}
            {ytLinks.map((yt) => (
              <YouTubeEmbedCard
                key={`li-yt-${yt.videoId}`}
                videoId={yt.videoId}
                url={yt.url}
                startSeconds={yt.startSeconds}
                whiteboardMode={whiteboardMode}
                dict={dict}
              />
            ))}
          </li>
        );
      },
      input: ({ type, ...rest }) => {
        if (type === 'checkbox') {
          return null;
        }
        return <input type={type} {...rest} />;
      },
      strong: ({ children }) => (
        <strong
          className={`font-semibold ${
            customInkActive
              ? 'text-inherit'
              : whiteboardMode
              ? 'text-black'
              : 'text-[var(--text-primary)]'
          }`}
        >
          {children}
        </strong>
      ),
      em: ({ children }) => <em className="italic">{children}</em>,
      del: ({ children }) => <del className="line-through opacity-75">{children}</del>,
      table: ({ children }) => (
        <div className={`my-3 max-w-full overflow-x-auto border ${borderClass}`}>
          <table className="w-full border-collapse text-left text-[0.92em]">
            {children}
          </table>
        </div>
      ),
      thead: ({ children }) => (
        <thead
          className={
            whiteboardMode
              ? 'bg-[#F1F5F9] text-[#0F172A]'
              : 'bg-[var(--bg-elevated)] text-[var(--text-primary)]'
          }
        >
          {children}
        </thead>
      ),
      tbody: ({ children }) => <tbody>{children}</tbody>,
      tr: ({ children }) => (
        <tr className={`border-t first:border-t-0 ${borderClass}`}>
          {children}
        </tr>
      ),
      th: ({ children, style }) => (
        <th
          style={style}
          className={`border-b border-r last:border-r-0 px-3 py-1.5 font-semibold ${borderClass}`}
        >
          {children}
        </th>
      ),
      td: ({ children, style }) => (
        <td
          style={style}
          className={`border-r last:border-r-0 px-3 py-1.5 align-top ${borderClass}`}
        >
          {children}
        </td>
      ),
    };
  }, [
    whiteboardMode,
    borderClass,
    bodyColor,
    codeBoxClass,
    mutedColor,
    customInkActive,
    isVertical,
    categoryName,
    dict,
    resolveMediaUrl,
    onToggleChecklistLine,
    onExpandMedia,
    scrollToAnchor,
  ]);

  const sanitizedHtml = useMemo(() => {
    if (!shouldRenderAsHtml || !content.trim()) return '';
    return injectLazyImageAttributes(sanitizeHtmlForPreview(content));
  }, [shouldRenderAsHtml, content, injectLazyImageAttributes]);

  const highlightedHtml = useMemo(() => {
    if (!sanitizedHtml) return '';
    if (!highlightQuery.trim()) return sanitizedHtml;
    return highlightHtmlDocumentMatches(sanitizedHtml, highlightQuery);
  }, [sanitizedHtml, highlightQuery]);

  const htmlSrcDoc = useMemo(() => {
    if (!shouldRenderAsHtml || !highlightedHtml) return '';
    const resolvedFontFamily =
      fontFamily === 'mono'
        ? "'IBM Plex Mono', 'Noto Sans JP', ui-monospace, monospace"
        : fontFamily === 'serif'
        ? "'Noto Serif JP', Georgia, serif"
        : fontFamily === 'meiryo'
        ? "'Meiryo', 'メイリオ', 'Hiragino Kaku Gothic ProN', sans-serif"
        : "'Plus Jakarta Sans', 'Noto Sans JP', system-ui, sans-serif";

    const alpha = normalizedOpacity / 100;
    const baseBg = whiteboardMode ? '#FFFFFF' : '#0F1216';
    const baseText = whiteboardMode
      ? `rgba(17, 24, 39, ${alpha})`
      : `rgba(236, 239, 244, ${alpha})`;
    const baseMuted = whiteboardMode ? '#64748B' : '#A3ACB9';
    const baseBorder = whiteboardMode ? '#CBD5E1' : '#2E3440';
    const baseCodeBg = whiteboardMode ? '#F1F5F9' : '#1B202A';

    const baseStyleTag = `<style id="ssb-preview-base">
      html, body {
        margin: 0;
        padding: 0;
        background: ${baseBg};
        color: ${baseText};
        font-family: ${resolvedFontFamily};
        font-size: ${fontSize}px;
        font-weight: ${fontWeight};
        line-height: ${lineHeight};
        ${isVertical ? 'writing-mode: vertical-rl; text-orientation: mixed;' : ''}
      }
      body {
        padding: 24px;
        box-sizing: border-box;
        word-break: break-word;
      }
      img, video, svg { max-width: 100%; height: auto; }
      table { border-collapse: collapse; max-width: 100%; }
      th, td { border: 1px solid ${baseBorder}; padding: 6px 10px; }
      pre, code { background: ${baseCodeBg}; padding: 2px 5px; }
      pre { padding: 12px; overflow-x: auto; }
      blockquote { border-left: 3px solid ${baseBorder}; margin: 12px 0; padding: 6px 14px; color: ${baseMuted}; }
      hr { border: 0; border-top: 1px solid ${baseBorder}; margin: 16px 0; }
      a { color: #D97706; }
      mark.ssb-search-hit {
        background: ${whiteboardMode ? 'rgba(217, 119, 6, 0.16)' : 'rgba(245, 158, 11, 0.20)'};
        color: inherit;
        box-shadow: inset 0 -1px 0 ${whiteboardMode ? 'rgba(217, 119, 6, 0.34)' : 'rgba(245, 158, 11, 0.38)'};
        border-radius: 1px;
      }
      ::-webkit-scrollbar { width: 5px; height: 5px; }
      ::-webkit-scrollbar-track { background: ${whiteboardMode ? '#F5F6F7' : '#0F1216'}; }
      ::-webkit-scrollbar-thumb { background: ${whiteboardMode ? '#DCDFE4' : '#262C36'}; border-radius: 0px; }
      ::-webkit-scrollbar-thumb:hover { background: ${whiteboardMode ? '#C4C9D0' : '#363F4E'}; }
    </style>`;

    const headProbe = highlightedHtml.slice(0, 4096);
    if (/<head\b[^>]*>/i.test(headProbe)) {
      return highlightedHtml.replace(/<head\b[^>]*>/i, (m) => `${m}\n${baseStyleTag}`);
    }
    if (/<html\b[^>]*>/i.test(headProbe)) {
      return highlightedHtml.replace(
        /<html\b[^>]*>/i,
        (m) => `${m}\n<head><meta charset="utf-8" />${baseStyleTag}</head>`
      );
    }
    return `<!DOCTYPE html><html><head><meta charset="utf-8" />${baseStyleTag}</head><body>${highlightedHtml}</body></html>`;
  }, [
    shouldRenderAsHtml,
    highlightedHtml,
    fontFamily,
    fontSize,
    fontWeight,
    lineHeight,
    normalizedOpacity,
    isVertical,
    whiteboardMode,
  ]);

  if (shouldRenderAsHtml) {
    if (!content.trim()) {
      return (
        <div className="p-6">
          <p className={`text-sm ${mutedColor}`} style={textStyle}>
            HTMLを入力すると、ここにプレビューが表示されます。
          </p>
        </div>
      );
    }

    return (
      <iframe
        title="HTML Preview"
        sandbox=""
        srcDoc={htmlSrcDoc}
        className="block h-full w-full border-0"
      />
    );
  }

  if (extension === 'json') {
    let formatted = content;
    let valid = true;
    try {
      formatted = JSON.stringify(JSON.parse(content), null, 2);
    } catch {
      valid = false;
    }
    return (
      <div className={`space-y-3 ${isVertical ? 'h-full' : ''} ${fontClass}`} style={textStyle}>
        {!valid && (
          <div className="border border-[#D97706]/50 bg-[#D97706]/10 px-3 py-2 text-xs text-[#D97706]">
            JSON構文が未完成のため、編集中の生テキストを表示しています。
          </div>
        )}
        <pre
          className={`border p-4 font-mono-tabular text-[0.9em] ${
            isVertical
              ? 'whitespace-pre-wrap break-words'
              : 'overflow-x-auto'
          } ${codeBoxClass}`}
          style={resolvedInkColor ? { color: resolvedInkColor } : undefined}
        >
          {renderHighlightedText(formatted, highlightQuery, whiteboardMode)}
        </pre>
      </div>
    );
  }

  if (extension === 'txt' && !isTxtAsMarkdown) {
    if (!content) {
      return (
        <pre
          className={`whitespace-pre-wrap break-words ${isVertical ? 'h-full' : ''} ${fontClass} ${bodyColor}`}
          style={textStyle}
        >
          内容がまだありません。
        </pre>
      );
    }

    const txtLines = content.split('\n');
    const txtNodes: React.ReactNode[] = [];
    let textBuffer: string[] = [];
    let bufferStartOffset = 0;
    let currentOffset = 0;

    const flushTextBuffer = (keySuffix: number) => {
      if (textBuffer.length === 0) return;
      const joined = textBuffer.join('\n');
      const bufferEndOffset = bufferStartOffset + joined.length;
      const localMarks = visualMarks
        .filter((m) => m.end > bufferStartOffset && m.start < bufferEndOffset)
        .map((m) => ({
          ...m,
          start: Math.max(0, m.start - bufferStartOffset),
          end: Math.min(joined.length, m.end - bufferStartOffset),
        }));
      const segments = buildVisualSegments(joined, localMarks);
      const hitRanges = findMatchRanges(joined, highlightQuery);
      const hitClass = whiteboardMode
        ? 'ssb-search-hit ssb-search-hit-wb'
        : 'ssb-search-hit ssb-search-hit-dark';
      const largePx = Math.round(fontSize * 1.35);

      const renderSegWithHits = (segText: string, segStart: number) => {
        if (hitRanges.length === 0) return segText;
        const segEnd = segStart + segText.length;
        const nodes: React.ReactNode[] = [];
        let cursor = segStart;
        hitRanges.forEach((hr, hIdx) => {
          if (hr.end <= cursor || hr.start >= segEnd) return;
          const overlapStart = Math.max(cursor, hr.start);
          const overlapEnd = Math.min(segEnd, hr.end);
          if (overlapStart > cursor) {
            nodes.push(segText.slice(cursor - segStart, overlapStart - segStart));
          }
          nodes.push(
            <mark
              key={`h-${segStart}-${hIdx}`}
              data-search-hit="true"
              className={hitClass}
            >
              {segText.slice(overlapStart - segStart, overlapEnd - segStart)}
            </mark>
          );
          cursor = overlapEnd;
        });
        if (cursor < segEnd) {
          nodes.push(segText.slice(cursor - segStart));
        }
        return nodes.length > 0 ? nodes : segText;
      };

      let segCursor = 0;
      txtNodes.push(
        <pre
          key={`txt-${keySuffix}`}
          className={`whitespace-pre-wrap break-words ${fontClass} ${bodyColor}`}
          style={textStyle}
        >
          {segments.map((seg, segIdx) => {
            const segStart = segCursor;
            segCursor += seg.text.length;
            const segContent = renderSegWithHits(seg.text, segStart);
            return !seg.bold && !seg.large ? (
              <React.Fragment key={segIdx}>{segContent}</React.Fragment>
            ) : (
              <span
                key={segIdx}
                style={{
                  fontWeight: seg.bold ? 700 : undefined,
                  fontSize: seg.large ? `${largePx}px` : undefined,
                }}
              >
                {segContent}
              </span>
            );
          })}
        </pre>
      );
      const bufferYt = extractYouTubeLinksFromText(joined);
      bufferYt.forEach((yt) => {
        txtNodes.push(
          <YouTubeEmbedCard
            key={`txt-yt-inline-${keySuffix}-${yt.videoId}`}
            videoId={yt.videoId}
            url={yt.url}
            startSeconds={yt.startSeconds}
            whiteboardMode={whiteboardMode}
            dict={dict}
          />
        );
      });
      textBuffer = [];
    };

    txtLines.forEach((line, idx) => {
      const cleanLine = line.replace(/\r$/, '');
      const mdMediaMatch = cleanLine.trim().match(/^!\[([^\]]*)\]\(([^)]+)\)$/);
      if (mdMediaMatch) {
        flushTextBuffer(idx);
        const mediaAlt = mdMediaMatch[1];
        const mediaSrc = mdMediaMatch[2].trim();
        const ytId = extractYouTubeId(mediaSrc);
        if (ytId) {
          txtNodes.push(
            <YouTubeEmbedCard
              key={`txt-yt-${idx}`}
              videoId={ytId}
              url={mediaSrc}
              alt={mediaAlt}
              whiteboardMode={whiteboardMode}
              dict={dict}
            />
          );
        } else {
          txtNodes.push(
            <LocalMediaRenderer
              key={`txt-media-${idx}`}
              alt={mediaAlt}
              src={mediaSrc}
              categoryName={categoryName}
              whiteboardMode={whiteboardMode}
              dict={dict}
              resolveMediaUrl={resolveMediaUrl}
              onExpandMedia={onExpandMedia}
            />
          );
        }
        currentOffset += line.length + 1;
        return;
      }

      const standalone = detectStandaloneMediaUrl(cleanLine);
      if (standalone) {
        flushTextBuffer(idx);
        if (standalone.kind === 'youtube') {
          txtNodes.push(
            <YouTubeEmbedCard
              key={`txt-yt-url-${idx}`}
              videoId={standalone.videoId}
              url={standalone.url}
              whiteboardMode={whiteboardMode}
              dict={dict}
            />
          );
        } else {
          txtNodes.push(
            <LocalMediaRenderer
              key={`txt-url-${idx}`}
              alt=""
              src={standalone.url}
              categoryName={categoryName}
              whiteboardMode={whiteboardMode}
              dict={dict}
              resolveMediaUrl={resolveMediaUrl}
              onExpandMedia={onExpandMedia}
            />
          );
        }
        currentOffset += line.length + 1;
        return;
      }

      if (textBuffer.length === 0) {
        bufferStartOffset = currentOffset;
      }
      textBuffer.push(line);
      currentOffset += line.length + 1;
    });

    flushTextBuffer(txtLines.length);

    return (
      <div
        className={`space-y-1 ${isVertical ? 'h-full' : ''} ${fontClass}`}
        style={textStyle}
      >
        {txtNodes}
      </div>
    );
  }

  if (!content.trim()) {
    return (
      <p className={`text-sm ${isVertical ? 'h-full' : ''} ${mutedColor}`} style={textStyle}>
        エディタに入力するか、画像・動画をドラッグ＆ドロップしてください。
      </p>
    );
  }

  if (suppressedOnly) {
    return (
      <div
        className={`space-y-0.5 ${isVertical ? 'h-full' : ''} ${fontClass}`}
        style={textStyle}
      />
    );
  }

  return (
    <div
      ref={previewRootRef}
      className={`space-y-0.5 ${isVertical ? 'h-full' : ''} ${fontClass}`}
      style={textStyle}
    >
      <ReactMarkdown
        remarkPlugins={remarkPlugins}
        rehypePlugins={rehypePlugins}
        components={markdownComponents}
      >
        {processedContent}
      </ReactMarkdown>
    </div>
  );
};
