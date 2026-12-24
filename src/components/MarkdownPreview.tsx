import React, { useEffect, useRef, useState } from 'react';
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
  parseYouTubeLink,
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

function renderPlainSegmentWithYouTubeLinks(
  text: string,
  whiteboardMode: boolean,
  highlightQuery: string,
  keyPrefix: string
): React.ReactNode {
  if (!/youtu\.be|youtube(?:-nocookie)?\.com/i.test(text)) {
    return renderHighlightedText(text, highlightQuery, whiteboardMode);
  }
  const urlRegex = /https?:\/\/[^\s<>()[\]"'「」『』【】、。]+/gi;
  const parts: React.ReactNode[] = [];
  let lastIdx = 0;
  let m: RegExpExecArray | null;
  let seg = 0;

  while ((m = urlRegex.exec(text)) !== null) {
    const raw = m[0];
    const cleaned = raw.replace(/[.,;:!?」』】〉》"'`)]+$/, '');
    const yt = parseYouTubeLink(cleaned);
    if (!yt) continue;

    if (m.index > lastIdx) {
      parts.push(
        <React.Fragment key={`${keyPrefix}-tx-${seg++}`}>
          {renderHighlightedText(
            text.slice(lastIdx, m.index),
            highlightQuery,
            whiteboardMode
          )}
        </React.Fragment>
      );
    }

    parts.push(
      <a
        key={`${keyPrefix}-yt-${seg++}`}
        href={cleaned}
        target="_blank"
        rel="noopener noreferrer"
        className={`underline underline-offset-2 transition-colors break-all ${
          whiteboardMode
            ? 'text-[#0F172A] decoration-[#64748B] hover:text-[#B45309]'
            : 'text-[var(--text-primary)] decoration-[var(--text-muted)] hover:text-[var(--accent)]'
        }`}
      >
        {renderHighlightedText(cleaned, highlightQuery, whiteboardMode)}
      </a>
    );

    const trailing = raw.slice(cleaned.length);
    if (trailing) {
      parts.push(
        <React.Fragment key={`${keyPrefix}-tr-${seg++}`}>
          {renderHighlightedText(trailing, highlightQuery, whiteboardMode)}
        </React.Fragment>
      );
    }
    lastIdx = m.index + raw.length;
  }

  if (lastIdx === 0) {
    return renderHighlightedText(text, highlightQuery, whiteboardMode);
  }
  if (lastIdx < text.length) {
    parts.push(
      <React.Fragment key={`${keyPrefix}-end-${seg++}`}>
        {renderHighlightedText(
          text.slice(lastIdx),
          highlightQuery,
          whiteboardMode
        )}
      </React.Fragment>
    );
  }
  return parts;
}

function extractMarkdownYouTubeLinks(text: string): YouTubeLinkMatch[] {
  if (!text || !/youtu\.be|youtube(?:-nocookie)?\.com/i.test(text)) {
    return [];
  }
  const withoutInlineCode = text.replace(/`[^`]+`/g, ' ');
  const out: YouTubeLinkMatch[] = [];
  const seenIds = new Set<string>();

  const mdLinkRegex = /\[[^\]]+\]\(([^)]+)\)/g;
  let linkMatch: RegExpExecArray | null;
  while ((linkMatch = mdLinkRegex.exec(withoutInlineCode)) !== null) {
    const parsed = parseYouTubeLink(linkMatch[1].trim());
    if (parsed && !seenIds.has(parsed.videoId)) {
      seenIds.add(parsed.videoId);
      out.push(parsed);
    }
  }

  for (const yt of extractYouTubeLinksFromText(withoutInlineCode)) {
    if (!seenIds.has(yt.videoId)) {
      seenIds.add(yt.videoId);
      out.push(yt);
    }
  }
  return out;
}

function renderInline(
  text: string,
  whiteboardMode: boolean,
  highlightQuery = '',
  customInkActive = false
): React.ReactNode[] {
  const tokens: React.ReactNode[] = [];
  const regex = /(`[^`]+`|\*\*[^*]+\*\*|\*[^*]+\*|\[[^\]]+\]\(([^)]+)\))/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let keyIdx = 0;

  while ((match = regex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      tokens.push(
        <React.Fragment key={`t-${keyIdx++}`}>
          {renderPlainSegmentWithYouTubeLinks(
            text.slice(lastIndex, match.index),
            whiteboardMode,
            highlightQuery,
            `t-${keyIdx}`
          )}
        </React.Fragment>
      );
    }
    const raw = match[0];
    if (raw.startsWith('`') && raw.endsWith('`')) {
      tokens.push(
        <code
          key={`c-${keyIdx++}`}
          className={`border px-1.5 py-0.5 font-mono-tabular text-[0.85em] ${
            whiteboardMode
              ? 'border-[#CBD5E1] bg-[#F1F5F9] text-[#0F172A]'
              : 'border-[var(--border-main)] bg-[var(--bg-surface)] text-[var(--text-primary)]'
          }`}
        >
          {renderHighlightedText(
            raw.slice(1, -1),
            highlightQuery,
            whiteboardMode
          )}
        </code>
      );
    } else if (raw.startsWith('**') && raw.endsWith('**')) {
      tokens.push(
        <strong
          key={`b-${keyIdx++}`}
          className={`font-semibold ${
            customInkActive
              ? 'text-inherit'
              : whiteboardMode
              ? 'text-black'
              : 'text-[var(--text-primary)]'
          }`}
        >
          {renderHighlightedText(
            raw.slice(2, -2),
            highlightQuery,
            whiteboardMode
          )}
        </strong>
      );
    } else if (raw.startsWith('*') && raw.endsWith('*')) {
      tokens.push(
        <em key={`i-${keyIdx++}`} className="italic">
          {renderHighlightedText(
            raw.slice(1, -1),
            highlightQuery,
            whiteboardMode
          )}
        </em>
      );
    } else if (raw.startsWith('[')) {
      const linkMatch = raw.match(/^\[([^\]]+)\]\(([^)]+)\)$/);
      if (linkMatch) {
        const label = linkMatch[1];
        const url = linkMatch[2].trim();
        const isSafeExternal =
          url.startsWith('https://') ||
          url.startsWith('http://') ||
          url.startsWith('mailto:');
        if (isSafeExternal) {
          tokens.push(
            <a
              key={`a-${keyIdx++}`}
              href={url}
              target="_blank"
              rel="noopener noreferrer"
              className={`underline underline-offset-2 transition-colors ${
                whiteboardMode
                  ? 'text-[#0F172A] decoration-[#64748B] hover:text-[#B45309]'
                  : 'text-[var(--text-primary)] decoration-[var(--text-muted)] hover:text-[var(--accent)]'
              }`}
            >
              {renderHighlightedText(label, highlightQuery, whiteboardMode)}
            </a>
          );
        } else {
          tokens.push(
            <span key={`s-${keyIdx++}`} className="font-mono-tabular opacity-75">
              {renderHighlightedText(
                `${label} (${url})`,
                highlightQuery,
                whiteboardMode
              )}
            </span>
          );
        }
      } else {
        tokens.push(
          <React.Fragment key={`r-${keyIdx++}`}>
            {renderHighlightedText(raw, highlightQuery, whiteboardMode)}
          </React.Fragment>
        );
      }
    }
    lastIndex = match.index + raw.length;
  }

  if (lastIndex < text.length) {
    tokens.push(
      <React.Fragment key={`tail-${keyIdx++}`}>
        {renderPlainSegmentWithYouTubeLinks(
          text.slice(lastIndex),
          whiteboardMode,
          highlightQuery,
          `tail-${keyIdx}`
        )}
      </React.Fragment>
    );
  }

  return tokens;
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

  const shouldRenderAsHtml =
    extension === 'html' ||
    ((extension === 'txt' || extension === 'md') && looksLikeHtmlContent(content));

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

    const sanitized = highlightHtmlDocumentMatches(
      sanitizeHtmlForPreview(content),
      highlightQuery
    );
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

    let srcDoc: string;
    if (/<head\b[^>]*>/i.test(sanitized)) {
      srcDoc = sanitized.replace(/<head\b[^>]*>/i, (m) => `${m}\n${baseStyleTag}`);
    } else if (/<html\b[^>]*>/i.test(sanitized)) {
      srcDoc = sanitized.replace(
        /<html\b[^>]*>/i,
        (m) => `${m}\n<head><meta charset="utf-8" />${baseStyleTag}</head>`
      );
    } else {
      srcDoc = `<!DOCTYPE html><html><head><meta charset="utf-8" />${baseStyleTag}</head><body>${sanitized}</body></html>`;
    }

    return (
      <iframe
        title="HTML Preview"
        sandbox=""
        srcDoc={srcDoc}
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

  if (extension === 'txt') {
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

  const lines = content.split(/\r?\n/);
  const elements: React.ReactNode[] = [];
  let i = 0;

  if (suppressDuplicateTitle) {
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
          i = firstNonEmpty + 1;
          while (i < lines.length && !lines[i].trim()) {
            i++;
          }
        }
      }
    }
  }

  while (i < lines.length) {
    const line = lines[i];

    if (line.trimStart().startsWith('```')) {
      const lang = line.trim().slice(3).trim();
      const codeLines: string[] = [];
      const startIdx = i;
      i++;
      while (i < lines.length && !lines[i].trimStart().startsWith('```')) {
        codeLines.push(lines[i]);
        i++;
      }
      i++;
      elements.push(
        <div key={`code-${startIdx}`} className={`my-3 overflow-hidden border ${codeBoxClass}`}>
          {lang && (
            <div className={`border-b ${borderClass} px-3 py-1 font-mono-tabular text-[11px] ${mutedColor}`}>
              {lang}
            </div>
          )}
          <pre
            className={`p-3.5 font-mono-tabular text-[0.88em] leading-relaxed ${
              isVertical
                ? 'whitespace-pre-wrap break-words'
                : 'overflow-x-auto'
            }`}
          >
            <code>
              {renderHighlightedText(
                codeLines.join('\n'),
                highlightQuery,
                whiteboardMode
              )}
            </code>
          </pre>
        </div>
      );
      continue;
    }

    const mediaMatch = line.trim().match(/^!\[([^\]]*)\]\(([^)]+)\)$/);
    if (mediaMatch) {
      const mediaAlt = mediaMatch[1];
      const mediaSrc = mediaMatch[2].trim();
      const ytId = extractYouTubeId(mediaSrc);
      if (ytId) {
        elements.push(
          <YouTubeEmbedCard
            key={`yt-md-${i}`}
            videoId={ytId}
            url={mediaSrc}
            alt={mediaAlt}
            whiteboardMode={whiteboardMode}
            dict={dict}
          />
        );
      } else {
        elements.push(
          <LocalMediaRenderer
            key={`media-${i}`}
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
      i++;
      continue;
    }

    const standaloneMedia = detectStandaloneMediaUrl(line);
    if (standaloneMedia) {
      if (standaloneMedia.kind === 'youtube') {
        elements.push(
          <YouTubeEmbedCard
            key={`yt-url-${i}`}
            videoId={standaloneMedia.videoId}
            url={standaloneMedia.url}
            whiteboardMode={whiteboardMode}
            dict={dict}
          />
        );
      } else {
        elements.push(
          <LocalMediaRenderer
            key={`url-media-${i}`}
            alt=""
            src={standaloneMedia.url}
            categoryName={categoryName}
            whiteboardMode={whiteboardMode}
            dict={dict}
            resolveMediaUrl={resolveMediaUrl}
            onExpandMedia={onExpandMedia}
          />
        );
      }
      i++;
      continue;
    }

    const hMatch = line.match(/^(#{1,4})\s+(.+)$/);
    if (hMatch) {
      const level = hMatch[1].length;
      const text = hMatch[2];
      const cls =
        level === 1
          ? `mt-4 mb-2 border-b ${borderClass} pb-1.5 text-[1.3em] font-bold ${bodyColor}`
          : level === 2
          ? `mt-3.5 mb-1.5 text-[1.12em] font-semibold ${bodyColor}`
          : `mt-3 mb-1 text-[1em] font-semibold ${bodyColor}`;
      elements.push(
        <div key={`h-${i}`} data-md-heading-line={i} className={cls}>
          {renderInline(text, whiteboardMode, highlightQuery, customInkActive)}
        </div>
      );
      i++;
      continue;
    }

    if (/^---+$/.test(line.trim())) {
      elements.push(<hr key={`hr-${i}`} className={`my-4 ${borderClass}`} />);
      i++;
      continue;
    }

    if (line.startsWith('> ')) {
      const quoteLines: string[] = [];
      const startIdx = i;
      while (i < lines.length && lines[i].startsWith('> ')) {
        quoteLines.push(lines[i].slice(2));
        i++;
      }
      const quoteYt = extractMarkdownYouTubeLinks(quoteLines.join('\n'));
      elements.push(
        <React.Fragment key={`bq-${startIdx}`}>
          <blockquote
            className={`my-3 border px-4 py-2.5 ${
              whiteboardMode
                ? 'border-[#CBD5E1] bg-[#F8FAFC] text-[#475569]'
                : 'border-[var(--border-main)] bg-[var(--bg-surface)] text-[var(--text-secondary)]'
            }`}
          >
            {quoteLines.map((q, idx) => (
              <p key={idx}>
                {renderInline(q, whiteboardMode, highlightQuery, customInkActive)}
              </p>
            ))}
          </blockquote>
          {quoteYt.map((yt) => (
            <YouTubeEmbedCard
              key={`bq-yt-${startIdx}-${yt.videoId}`}
              videoId={yt.videoId}
              url={yt.url}
              startSeconds={yt.startSeconds}
              whiteboardMode={whiteboardMode}
              dict={dict}
            />
          ))}
        </React.Fragment>
      );
      continue;
    }

    const checkMatch = line.match(/^(\s*)[-*]\s+\[([ xX])\]\s+(.*)$/);
    if (checkMatch) {
      const lineIdx = i;
      const checked = checkMatch[2].toLowerCase() === 'x';
      const label = checkMatch[3];
      const checkYt = extractMarkdownYouTubeLinks(label);
      elements.push(
        <React.Fragment key={`chk-${lineIdx}`}>
          <button
            type="button"
            onClick={() => onToggleChecklistLine?.(lineIdx)}
            className={`my-1 flex w-full items-start gap-2.5 px-1 py-1 text-left transition-colors ${
              whiteboardMode ? 'hover:bg-[#F1F5F9]' : 'hover:bg-[var(--bg-hover)]'
            }`}
          >
            <span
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
            </span>
            <span
              className={
                checked ? `${mutedColor} line-through` : bodyColor
              }
            >
              {renderInline(label, whiteboardMode, highlightQuery, customInkActive)}
            </span>
          </button>
          {checkYt.map((yt) => (
            <YouTubeEmbedCard
              key={`chk-yt-${lineIdx}-${yt.videoId}`}
              videoId={yt.videoId}
              url={yt.url}
              startSeconds={yt.startSeconds}
              whiteboardMode={whiteboardMode}
              dict={dict}
            />
          ))}
        </React.Fragment>
      );
      i++;
      continue;
    }

    const ulMatch = line.match(/^(\s*)[-*]\s+(.+)$/);
    if (ulMatch) {
      const startIdx = i;
      const listItems: string[] = [];
      while (i < lines.length) {
        const m = lines[i].match(/^(\s*)[-*]\s+(.+)$/);
        if (!m || /^(\s*)[-*]\s+\[[ xX]\]/.test(lines[i])) break;
        listItems.push(m[2]);
        i++;
      }
      const ulYt = extractMarkdownYouTubeLinks(listItems.join('\n'));
      elements.push(
        <React.Fragment key={`ul-${startIdx}`}>
          <ul className={`my-2 space-y-1 pl-5 list-disc ${bodyColor}`}>
            {listItems.map((itemText, idx) => (
              <li key={idx}>
                {renderInline(itemText, whiteboardMode, highlightQuery, customInkActive)}
              </li>
            ))}
          </ul>
          {ulYt.map((yt) => (
            <YouTubeEmbedCard
              key={`ul-yt-${startIdx}-${yt.videoId}`}
              videoId={yt.videoId}
              url={yt.url}
              startSeconds={yt.startSeconds}
              whiteboardMode={whiteboardMode}
              dict={dict}
            />
          ))}
        </React.Fragment>
      );
      continue;
    }

    const olMatch = line.match(/^\s*\d+\.\s+(.+)$/);
    if (olMatch) {
      const startIdx = i;
      const listItems: string[] = [];
      while (i < lines.length) {
        const m = lines[i].match(/^\s*\d+\.\s+(.+)$/);
        if (!m) break;
        listItems.push(m[1]);
        i++;
      }
      const olYt = extractMarkdownYouTubeLinks(listItems.join('\n'));
      elements.push(
        <React.Fragment key={`ol-${startIdx}`}>
          <ol className={`my-2 space-y-1 pl-5 list-decimal ${bodyColor}`}>
            {listItems.map((itemText, idx) => (
              <li key={idx}>
                {renderInline(itemText, whiteboardMode, highlightQuery, customInkActive)}
              </li>
            ))}
          </ol>
          {olYt.map((yt) => (
            <YouTubeEmbedCard
              key={`ol-yt-${startIdx}-${yt.videoId}`}
              videoId={yt.videoId}
              url={yt.url}
              startSeconds={yt.startSeconds}
              whiteboardMode={whiteboardMode}
              dict={dict}
            />
          ))}
        </React.Fragment>
      );
      continue;
    }

    if (!line.trim()) {
      elements.push(
        <div key={`sp-${i}`} className={isVertical ? 'w-2.5' : 'h-2.5'} />
      );
      i++;
      continue;
    }

    const inlineYt = extractMarkdownYouTubeLinks(line);
    elements.push(
      <React.Fragment key={`p-${i}`}>
        <p className={`my-1 ${bodyColor}`}>
          {renderInline(line, whiteboardMode, highlightQuery, customInkActive)}
        </p>
        {inlineYt.map((yt) => (
          <YouTubeEmbedCard
            key={`p-yt-${i}-${yt.videoId}`}
            videoId={yt.videoId}
            url={yt.url}
            startSeconds={yt.startSeconds}
            whiteboardMode={whiteboardMode}
            dict={dict}
          />
        ))}
      </React.Fragment>
    );
    i++;
  }

  if (elements.length === 0) {
    if (suppressDuplicateTitle && content.trim()) {
      return (
        <div
          className={`space-y-0.5 ${isVertical ? 'h-full' : ''} ${fontClass}`}
          style={textStyle}
        />
      );
    }
    return (
      <p className={`text-sm ${isVertical ? 'h-full' : ''} ${mutedColor}`} style={textStyle}>
        エディタに入力するか、画像・動画をドラッグ＆ドロップしてください。
      </p>
    );
  }

  return (
    <div
      className={`space-y-0.5 ${isVertical ? 'h-full' : ''} ${fontClass}`}
      style={textStyle}
    >
      {elements}
    </div>
  );
};
