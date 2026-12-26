import React, { useEffect, useRef, useState } from 'react';
import {
  Bot,
  Check,
  ChevronDown,
  ChevronRight,
  Code2,
  Copy,
  FileText,
  Image as ImageIcon,
  User,
} from 'lucide-react';
import {
  AiSearchArchiveDocument,
  AiSearchArchiveTurn,
  ArchiveBlock,
  ArchiveImageItem,
  ArchiveInline,
  ArchiveListItem,
  inlinesToPlainText,
  isStandaloneArchiveTimestamp,
} from '../lib/aiSearchArchive';
import { EditorFontFamily, WritingDirection } from '../types/workspace';
import {
  extractYouTubeLinksFromText,
  parseYouTubeLink,
  YouTubeLinkMatch,
} from '../lib/markdown';
import { renderHighlightedText } from '../lib/searchHighlight';
import { UiDictionary } from '../lib/i18n';
import { YouTubeEmbedCard } from './YouTubeEmbedCard';

interface AiSearchArchivePreviewProps {
  document: AiSearchArchiveDocument;
  visibleTurns: AiSearchArchiveTurn[];
  categoryName: string;
  whiteboardMode: boolean;
  fontSize: number;
  fontWeight?: number;
  lineHeight: number;
  inkOpacity?: number;
  fontFamily: EditorFontFamily;
  writingDirection?: WritingDirection;
  highlightQuery?: string;
  threadFilter?: string;
  activeTocId?: string | null;
  collapsedTurns: Record<string, boolean>;
  onToggleTurn: (turnId: string) => void;
  dict: UiDictionary;
  resolveMediaUrl: (
    categoryName: string,
    relativePath: string
  ) => Promise<string | null>;
  onExpandMedia?: (src: string, kind: 'image' | 'video', caption: string) => void;
  onStatusNotify?: (msg: string) => void;
}

async function copyTextToClipboard(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    try {
      const tmp = document.createElement('textarea');
      tmp.value = text;
      tmp.style.position = 'fixed';
      tmp.style.opacity = '0';
      document.body.appendChild(tmp);
      tmp.select();
      const ok = document.execCommand('copy');
      document.body.removeChild(tmp);
      return ok;
    } catch {
      return false;
    }
  }
}

const ArchiveCopyButton: React.FC<{
  text: string;
  whiteboardMode: boolean;
  dict: UiDictionary;
  onStatusNotify?: (msg: string) => void;
}> = ({ text, whiteboardMode, dict, onStatusNotify }) => {
  const [copied, setCopied] = useState(false);

  return (
    <button
      type="button"
      data-tts-ignore="true"
      disabled={!text.trim()}
      onClick={async (e) => {
        e.stopPropagation();
        if (!text.trim()) return;
        const ok = await copyTextToClipboard(text);
        if (ok) {
          setCopied(true);
          onStatusNotify?.('COPIED');
          window.setTimeout(() => setCopied(false), 1800);
        }
      }}
      className={`inline-flex shrink-0 items-center gap-1 border px-2 py-0.5 font-mono-tabular text-[11px] font-medium transition-colors whitespace-nowrap disabled:opacity-40 ${
        copied
          ? whiteboardMode
            ? 'border-[#16A34A] bg-[#F0FDF4] text-[#15803D]'
            : 'border-[#16A34A] bg-[var(--bg-elevated)] text-[#22C55E]'
          : whiteboardMode
          ? 'border-[#CBD5E1] bg-white text-[#475569] hover:border-[#94A3B8] hover:text-[#0F172A]'
          : 'border-[var(--border-main)] bg-[var(--bg-input)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]'
      }`}
    >
      {copied ? (
        <Check className="h-3 w-3 shrink-0" />
      ) : (
        <Copy className="h-3 w-3 shrink-0" />
      )}
      <span>{copied ? dict.archiveCopiedBtn : dict.archiveCopyBtn}</span>
    </button>
  );
};

const ArchiveImageCard: React.FC<{
  image: ArchiveImageItem;
  categoryName: string;
  whiteboardMode: boolean;
  dict: UiDictionary;
  resolveMediaUrl: (
    categoryName: string,
    relativePath: string
  ) => Promise<string | null>;
  onExpandMedia?: (src: string, kind: 'image' | 'video', caption: string) => void;
}> = ({
  image,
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
  const [resolvedSrc, setResolvedSrc] = useState<string | null>(null);
  const [errored, setErrored] = useState(false);

  const isLocalAsset =
    image.src.startsWith('assets/') || image.src.startsWith('./assets/');

  useEffect(() => {
    setShouldLoad(typeof IntersectionObserver === 'undefined');
    setResolvedSrc(null);
    setErrored(false);
  }, [image.src, categoryName]);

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
  }, [shouldLoad, image.src, categoryName]);

  useEffect(() => {
    if (!shouldLoad) return;
    let active = true;
    setErrored(false);
    if (isLocalAsset) {
      resolveMediaUrl(categoryName, image.src)
        .then((url) => {
          if (!active) return;
          setResolvedSrc(url);
          if (!url) setErrored(true);
        })
        .catch(() => {
          if (!active) return;
          setErrored(true);
        });
    } else {
      setResolvedSrc(image.src);
    }
    return () => {
      active = false;
    };
  }, [shouldLoad, image.src, categoryName, isLocalAsset, resolveMediaUrl]);

  const cardClass = whiteboardMode
    ? 'border-[#CBD5E1] bg-[#F8FAFC]'
    : 'border-[var(--border-main)] bg-[var(--bg-surface)]';
  const mutedText = whiteboardMode ? 'text-[#64748B]' : 'text-[var(--text-muted)]';
  const captionLabel = image.caption || image.alt || image.src;

  if (!shouldLoad || (!resolvedSrc && !errored)) {
    return (
      <div
        ref={containerRef}
        data-tts-ignore="true"
        className={`flex h-28 items-center justify-center gap-2 border px-3 py-2 text-xs ${cardClass} ${mutedText}`}
      >
        <ImageIcon className="h-4 w-4 shrink-0" />
        <span className="min-w-0 truncate font-mono-tabular">
          {captionLabel}
        </span>
      </div>
    );
  }

  if (errored || !resolvedSrc) {
    return (
      <div
        data-tts-ignore="true"
        className={`flex items-center gap-2 border px-3 py-2 text-xs ${cardClass} ${mutedText}`}
      >
        <ImageIcon className="h-4 w-4 shrink-0" />
        <span className="min-w-0 flex-1 truncate font-mono-tabular">
          {captionLabel}
        </span>
        <span className="shrink-0 opacity-75">{dict.mediaNotFound}</span>
      </div>
    );
  }

  return (
    <figure
      data-tts-ignore="true"
      className={`overflow-hidden border ${cardClass}`}
    >
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          onExpandMedia?.(resolvedSrc, 'image', captionLabel);
        }}
        title={dict.enlarge}
        className="block w-full cursor-zoom-in bg-black/5 text-left"
      >
        <img
          src={resolvedSrc}
          alt={image.alt || captionLabel}
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          className="max-h-64 w-full object-contain"
          onError={() => setErrored(true)}
        />
      </button>
      <figcaption
        className={`flex items-center justify-between gap-2 border-t px-2.5 py-1 text-[11px] ${
          whiteboardMode
            ? 'border-[#CBD5E1] text-[#475569]'
            : 'border-[var(--border-main)] text-[var(--text-secondary)]'
        }`}
      >
        <span className="min-w-0 flex-1 truncate font-mono-tabular">
          {captionLabel}
        </span>
        {onExpandMedia && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onExpandMedia(resolvedSrc, 'image', captionLabel);
            }}
            className="shrink-0 font-medium text-[var(--accent)] hover:text-[var(--accent-hover)] whitespace-nowrap"
          >
            {dict.enlarge}
          </button>
        )}
      </figcaption>
    </figure>
  );
};

function renderTextWithYouTubeLinks(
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
  let match: RegExpExecArray | null;
  let seg = 0;

  while ((match = urlRegex.exec(text)) !== null) {
    const raw = match[0];
    const cleaned = raw.replace(/[.,;:!?」』】〉》"'`)]+$/, '');
    const yt = parseYouTubeLink(cleaned);
    if (!yt) continue;

    if (match.index > lastIdx) {
      parts.push(
        <React.Fragment key={`${keyPrefix}-tx-${seg++}`}>
          {renderHighlightedText(
            text.slice(lastIdx, match.index),
            highlightQuery,
            whiteboardMode
          )}
        </React.Fragment>
      );
    }

    parts.push(
      <a
        key={`${keyPrefix}-ytlink-${seg++}`}
        href={cleaned}
        target="_blank"
        rel="noopener noreferrer"
        onClick={(e) => e.stopPropagation()}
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
    lastIdx = match.index + raw.length;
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

function collectYouTubeLinksFromInlines(
  inlines: ArchiveInline[],
  seenIds: Set<string> = new Set()
): YouTubeLinkMatch[] {
  const out: YouTubeLinkMatch[] = [];
  for (const node of inlines) {
    switch (node.type) {
      case 'text': {
        for (const yt of extractYouTubeLinksFromText(node.text)) {
          if (!seenIds.has(yt.videoId)) {
            seenIds.add(yt.videoId);
            out.push(yt);
          }
        }
        break;
      }
      case 'link': {
        const ytHref = parseYouTubeLink(node.href);
        if (ytHref && !seenIds.has(ytHref.videoId)) {
          seenIds.add(ytHref.videoId);
          out.push(ytHref);
        }
        out.push(...collectYouTubeLinksFromInlines(node.children, seenIds));
        break;
      }
      case 'strong':
      case 'em':
      case 'del':
        out.push(...collectYouTubeLinksFromInlines(node.children, seenIds));
        break;
      case 'code':
      case 'br':
        break;
    }
  }
  return out;
}

function collectYouTubeLinksFromListItems(
  items: ArchiveListItem[],
  seenIds: Set<string> = new Set()
): YouTubeLinkMatch[] {
  const out: YouTubeLinkMatch[] = [];
  for (const item of items) {
    out.push(...collectYouTubeLinksFromInlines(item.inlines, seenIds));
    for (const sub of item.nestedLists) {
      out.push(...collectYouTubeLinksFromListItems(sub.items, seenIds));
    }
  }
  return out;
}

function renderArchiveInlines(
  inlines: ArchiveInline[],
  whiteboardMode: boolean,
  highlightQuery: string,
  customInkActive: boolean,
  keyPrefix: string,
  skipStandaloneTimestamps = false
): React.ReactNode {
  return inlines.map((node, idx) => {
    const key = `${keyPrefix}-${idx}`;
    switch (node.type) {
      case 'text': {
        if (skipStandaloneTimestamps) {
          const prevNode = idx > 0 ? inlines[idx - 1] : null;
          const nextNode = idx < inlines.length - 1 ? inlines[idx + 1] : null;
          const boundedBefore = !prevNode || prevNode.type === 'br';
          const boundedAfter = !nextNode || nextNode.type === 'br';
          if (node.text.includes('\n')) {
            const pieces = node.text.split(/(\r?\n)/);
            const hasTimestampLine = pieces.some(
              (part, pIdx) =>
                pIdx % 2 === 0 && isStandaloneArchiveTimestamp(part)
            );
            if (hasTimestampLine) {
              return (
                <React.Fragment key={key}>
                  {pieces.map((part, pIdx) => {
                    if (pIdx % 2 === 1) {
                      return <React.Fragment key={`${key}-nl-${pIdx}`}>{part}</React.Fragment>;
                    }
                    const isFirst = pIdx === 0;
                    const isLast = pIdx === pieces.length - 1;
                    const canIgnore =
                      (!isFirst || boundedBefore) &&
                      (!isLast || boundedAfter) &&
                      isStandaloneArchiveTimestamp(part);
                    const rendered = renderTextWithYouTubeLinks(
                      part,
                      whiteboardMode,
                      highlightQuery,
                      `${key}-ln-${pIdx}`
                    );
                    return canIgnore ? (
                      <span key={`${key}-ln-${pIdx}`} data-tts-ignore="true">
                        {rendered}
                      </span>
                    ) : (
                      <React.Fragment key={`${key}-ln-${pIdx}`}>
                        {rendered}
                      </React.Fragment>
                    );
                  })}
                </React.Fragment>
              );
            }
          } else if (
            boundedBefore &&
            boundedAfter &&
            isStandaloneArchiveTimestamp(node.text)
          ) {
            return (
              <span key={key} data-tts-ignore="true">
                {renderTextWithYouTubeLinks(
                  node.text,
                  whiteboardMode,
                  highlightQuery,
                  key
                )}
              </span>
            );
          }
        }
        return (
          <React.Fragment key={key}>
            {renderTextWithYouTubeLinks(
              node.text,
              whiteboardMode,
              highlightQuery,
              key
            )}
          </React.Fragment>
        );
      }
      case 'br':
        return <br key={key} />;
      case 'code':
        return (
          <code
            key={key}
            className={`border px-1.5 py-0.5 font-mono-tabular text-[0.86em] ${
              whiteboardMode
                ? 'border-[#CBD5E1] bg-[#F1F5F9] text-[#0F172A]'
                : 'border-[var(--border-main)] bg-[var(--bg-code)] text-[var(--text-primary)]'
            }`}
          >
            {renderHighlightedText(node.text, highlightQuery, whiteboardMode)}
          </code>
        );
      case 'strong':
        return (
          <strong
            key={key}
            className={`font-semibold ${
              customInkActive
                ? 'text-inherit'
                : whiteboardMode
                ? 'text-[#000000]'
                : 'text-[var(--text-primary)]'
            }`}
          >
            {renderArchiveInlines(
              node.children,
              whiteboardMode,
              highlightQuery,
              customInkActive,
              key
            )}
          </strong>
        );
      case 'em':
        return (
          <em key={key} className="italic">
            {renderArchiveInlines(
              node.children,
              whiteboardMode,
              highlightQuery,
              customInkActive,
              key
            )}
          </em>
        );
      case 'del':
        return (
          <del key={key} className="line-through opacity-75">
            {renderArchiveInlines(
              node.children,
              whiteboardMode,
              highlightQuery,
              customInkActive,
              key
            )}
          </del>
        );
      case 'link':
        return (
          <a
            key={key}
            href={node.href}
            target={node.href.startsWith('#') ? undefined : '_blank'}
            rel={node.href.startsWith('#') ? undefined : 'noopener noreferrer'}
            onClick={(e) => e.stopPropagation()}
            className={`underline underline-offset-2 transition-colors ${
              whiteboardMode
                ? 'text-[#0F172A] decoration-[#64748B] hover:text-[#B45309]'
                : 'text-[var(--text-primary)] decoration-[var(--text-muted)] hover:text-[var(--accent)]'
            }`}
          >
            {renderArchiveInlines(
              node.children,
              whiteboardMode,
              highlightQuery,
              customInkActive,
              key
            )}
          </a>
        );
    }
  });
}

function renderListItems(
  items: ArchiveListItem[],
  ordered: boolean,
  whiteboardMode: boolean,
  highlightQuery: string,
  customInkActive: boolean,
  bodyColor: string,
  keyPrefix: string
): React.ReactNode {
  const Tag = ordered ? 'ol' : 'ul';
  return (
    <Tag
      className={`my-2 space-y-1 pl-5 ${
        ordered ? 'list-decimal' : 'list-disc'
      } ${bodyColor}`}
    >
      {items.map((item, idx) => (
        <li key={`${keyPrefix}-li-${idx}`}>
          {renderArchiveInlines(
            item.inlines,
            whiteboardMode,
            highlightQuery,
            customInkActive,
            `${keyPrefix}-li-${idx}`
          )}
          {item.nestedLists.map((sub, subIdx) => (
            <React.Fragment key={`${keyPrefix}-sub-${idx}-${subIdx}`}>
              {renderListItems(
                sub.items,
                sub.ordered,
                whiteboardMode,
                highlightQuery,
                customInkActive,
                bodyColor,
                `${keyPrefix}-sub-${idx}-${subIdx}`
              )}
            </React.Fragment>
          ))}
        </li>
      ))}
    </Tag>
  );
}

const ArchiveBlocksRenderer: React.FC<{
  blocks: ArchiveBlock[];
  categoryName: string;
  whiteboardMode: boolean;
  highlightQuery: string;
  customInkActive: boolean;
  bodyColor: string;
  dict: UiDictionary;
  resolveMediaUrl: (
    categoryName: string,
    relativePath: string
  ) => Promise<string | null>;
  onExpandMedia?: (src: string, kind: 'image' | 'video', caption: string) => void;
  onStatusNotify?: (msg: string) => void;
  keyPrefix: string;
}> = ({
  blocks,
  categoryName,
  whiteboardMode,
  highlightQuery,
  customInkActive,
  bodyColor,
  dict,
  resolveMediaUrl,
  onExpandMedia,
  onStatusNotify,
  keyPrefix,
}) => {
  const borderClass = whiteboardMode ? 'border-[#CBD5E1]' : 'border-[var(--border-main)]';
  const mutedColor = whiteboardMode ? 'text-[#64748B]' : 'text-[var(--text-muted)]';
  const codeBoxClass = whiteboardMode
    ? 'border-[#CBD5E1] bg-[#F8FAFC] text-[#0F172A]'
    : 'border-[var(--border-main)] bg-[var(--bg-code)] text-[var(--text-primary)]';

  return (
    <div className="space-y-2.5">
      {blocks.map((block, idx) => {
        const bKey = `${keyPrefix}-b-${idx}`;
        switch (block.type) {
          case 'heading': {
            const cls =
              block.level === 1
                ? `mt-3 mb-1.5 border-b ${borderClass} pb-1 text-[1.24em] font-bold ${bodyColor}`
                : block.level === 2
                ? `mt-3 mb-1 text-[1.12em] font-semibold ${bodyColor}`
                : `mt-2.5 mb-1 text-[1em] font-semibold ${bodyColor}`;
            return (
              <div key={bKey} className={cls}>
                {renderArchiveInlines(
                  block.inlines,
                  whiteboardMode,
                  highlightQuery,
                  customInkActive,
                  bKey
                )}
              </div>
            );
          }

          case 'paragraph': {
            const ytLinks = collectYouTubeLinksFromInlines(block.inlines);
            const plainText = inlinesToPlainText(block.inlines).trim();
            const isTimestampParagraph = isStandaloneArchiveTimestamp(plainText);
            return (
              <React.Fragment key={bKey}>
                <p
                  data-tts-ignore={isTimestampParagraph ? 'true' : undefined}
                  className={`whitespace-pre-wrap break-words ${bodyColor}`}
                >
                  {renderArchiveInlines(
                    block.inlines,
                    whiteboardMode,
                    highlightQuery,
                    customInkActive,
                    bKey,
                    !isTimestampParagraph
                  )}
                </p>
                {ytLinks.length > 0 && (
                  <div className="space-y-2">
                    {ytLinks.map((yt) => (
                      <YouTubeEmbedCard
                        key={`${bKey}-yt-${yt.videoId}`}
                        videoId={yt.videoId}
                        url={yt.url}
                        startSeconds={yt.startSeconds}
                        whiteboardMode={whiteboardMode}
                        dict={dict}
                        className="max-w-[640px]"
                      />
                    ))}
                  </div>
                )}
              </React.Fragment>
            );
          }

          case 'list': {
            const ytLinks = collectYouTubeLinksFromListItems(block.items);
            return (
              <React.Fragment key={bKey}>
                {renderListItems(
                  block.items,
                  block.ordered,
                  whiteboardMode,
                  highlightQuery,
                  customInkActive,
                  bodyColor,
                  bKey
                )}
                {ytLinks.length > 0 && (
                  <div className="space-y-2">
                    {ytLinks.map((yt) => (
                      <YouTubeEmbedCard
                        key={`${bKey}-yt-${yt.videoId}`}
                        videoId={yt.videoId}
                        url={yt.url}
                        startSeconds={yt.startSeconds}
                        whiteboardMode={whiteboardMode}
                        dict={dict}
                        className="max-w-[640px]"
                      />
                    ))}
                  </div>
                )}
              </React.Fragment>
            );
          }

          case 'table':
            return (
              <div
                key={bKey}
                className={`my-2 overflow-x-auto border ${borderClass}`}
              >
                <table className="w-full border-collapse text-left text-[0.92em]">
                  {block.headers.length > 0 && (
                    <thead>
                      <tr
                        className={
                          whiteboardMode
                            ? 'bg-[#F1F5F9] text-[#0F172A]'
                            : 'bg-[var(--bg-elevated)] text-[var(--text-primary)]'
                        }
                      >
                        {block.headers.map((h, hIdx) => (
                          <th
                            key={`${bKey}-th-${hIdx}`}
                            className={`border-b border-r last:border-r-0 px-3 py-1.5 font-semibold ${borderClass}`}
                          >
                            {renderArchiveInlines(
                              h,
                              whiteboardMode,
                              highlightQuery,
                              customInkActive,
                              `${bKey}-th-${hIdx}`
                            )}
                          </th>
                        ))}
                      </tr>
                    </thead>
                  )}
                  <tbody>
                    {block.rows.map((row, rIdx) => (
                      <tr
                        key={`${bKey}-tr-${rIdx}`}
                        className={`border-t first:border-t-0 ${borderClass}`}
                      >
                        {row.map((cell, cIdx) => {
                          const CellTag = cell.isHeader ? 'th' : 'td';
                          return (
                            <CellTag
                              key={`${bKey}-td-${rIdx}-${cIdx}`}
                              className={`border-r last:border-r-0 px-3 py-1.5 align-top ${borderClass} ${
                                cell.isHeader ? 'font-semibold' : ''
                              }`}
                            >
                              {renderArchiveInlines(
                                cell.inlines,
                                whiteboardMode,
                                highlightQuery,
                                customInkActive,
                                `${bKey}-td-${rIdx}-${cIdx}`
                              )}
                            </CellTag>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            );

          case 'blockquote':
            return (
              <blockquote
                key={bKey}
                className={`my-2 border-l-2 border px-3.5 py-2 ${
                  whiteboardMode
                    ? 'border-[#CBD5E1] border-l-[#64748B] bg-[#F8FAFC] text-[#475569]'
                    : 'border-[var(--border-main)] border-l-[var(--accent)] bg-[var(--bg-surface)] text-[var(--text-secondary)]'
                }`}
              >
                <ArchiveBlocksRenderer
                  blocks={block.blocks}
                  categoryName={categoryName}
                  whiteboardMode={whiteboardMode}
                  highlightQuery={highlightQuery}
                  customInkActive={customInkActive}
                  bodyColor={bodyColor}
                  dict={dict}
                  resolveMediaUrl={resolveMediaUrl}
                  onExpandMedia={onExpandMedia}
                  onStatusNotify={onStatusNotify}
                  keyPrefix={bKey}
                />
              </blockquote>
            );

          case 'prompt':
            return (
              <div
                key={bKey}
                className={`my-2.5 border ${
                  whiteboardMode
                    ? 'border-[#CBD5E1] bg-[#F8FAFC]'
                    : 'border-[var(--border-strong)] bg-[var(--bg-elevated)]'
                }`}
              >
                <div
                  data-tts-ignore="true"
                  className={`flex items-center justify-between gap-2 border-b px-3 py-1.5 ${
                    whiteboardMode
                      ? 'border-[#CBD5E1] bg-[#F1F5F9]'
                      : 'border-[var(--border-main)] bg-[var(--bg-panel)]'
                  }`}
                >
                  <span className="flex min-w-0 items-center gap-1.5 font-mono-tabular text-[11px] font-semibold text-[var(--accent)]">
                    <FileText className="h-3.5 w-3.5 shrink-0" />
                    <span className="truncate">
                      {block.title || dict.archivePromptDefaultTitle}
                    </span>
                  </span>
                  <ArchiveCopyButton
                    text={block.rawText}
                    whiteboardMode={whiteboardMode}
                    dict={dict}
                    onStatusNotify={onStatusNotify}
                  />
                </div>
                <div className="p-3 text-[0.94em]">
                  <ArchiveBlocksRenderer
                    blocks={block.blocks}
                    categoryName={categoryName}
                    whiteboardMode={whiteboardMode}
                    highlightQuery={highlightQuery}
                    customInkActive={customInkActive}
                    bodyColor={bodyColor}
                    dict={dict}
                    resolveMediaUrl={resolveMediaUrl}
                    onExpandMedia={onExpandMedia}
                    onStatusNotify={onStatusNotify}
                    keyPrefix={bKey}
                  />
                </div>
              </div>
            );

          case 'code':
            return (
              <div
                key={bKey}
                className={`my-2.5 overflow-hidden border ${codeBoxClass}`}
              >
                <div
                  data-tts-ignore="true"
                  className={`flex items-center justify-between gap-2 border-b px-3 py-1 ${
                    whiteboardMode
                      ? 'border-[#CBD5E1] bg-[#F1F5F9]'
                      : 'border-[var(--border-main)] bg-[var(--bg-panel)]'
                  }`}
                >
                  <span
                    className={`flex items-center gap-1.5 font-mono-tabular text-[11px] ${mutedColor}`}
                  >
                    <Code2 className="h-3.5 w-3.5 shrink-0" />
                    <span>{block.language || dict.archiveCodeLabel}</span>
                  </span>
                  <ArchiveCopyButton
                    text={block.code}
                    whiteboardMode={whiteboardMode}
                    dict={dict}
                    onStatusNotify={onStatusNotify}
                  />
                </div>
                <pre className="overflow-x-auto p-3.5 font-mono-tabular text-[0.88em] leading-relaxed">
                  <code>
                    {renderHighlightedText(
                      block.code,
                      highlightQuery,
                      whiteboardMode
                    )}
                  </code>
                </pre>
              </div>
            );

          case 'images':
            return (
              <div
                key={bKey}
                className={`my-2.5 grid gap-2.5 ${
                  block.images.length === 1
                    ? 'grid-cols-1 max-w-xl'
                    : block.images.length === 2
                    ? 'grid-cols-1 sm:grid-cols-2'
                    : 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3'
                }`}
              >
                {block.images.map((img, imgIdx) => (
                  <ArchiveImageCard
                    key={`${bKey}-img-${imgIdx}`}
                    image={img}
                    categoryName={categoryName}
                    whiteboardMode={whiteboardMode}
                    dict={dict}
                    resolveMediaUrl={resolveMediaUrl}
                    onExpandMedia={onExpandMedia}
                  />
                ))}
              </div>
            );

          case 'hr':
            return <hr key={bKey} className={`my-3 ${borderClass}`} />;
        }
      })}
    </div>
  );
};

const INITIAL_TURN_BATCH = 12;
const TURN_BATCH_STEP = 12;

export const AiSearchArchivePreview: React.FC<AiSearchArchivePreviewProps> = ({
  visibleTurns,
  categoryName,
  whiteboardMode,
  fontSize,
  fontWeight = 400,
  lineHeight,
  inkOpacity = 100,
  fontFamily,
  highlightQuery = '',
  threadFilter = '',
  activeTocId = null,
  collapsedTurns,
  onToggleTurn,
  dict,
  resolveMediaUrl,
  onExpandMedia,
  onStatusNotify,
}) => {
  const activeHighlight =
    highlightQuery.trim() || threadFilter.trim();

  const [renderedCount, setRenderedCount] = useState<number>(() =>
    activeHighlight
      ? visibleTurns.length
      : Math.min(visibleTurns.length, INITIAL_TURN_BATCH)
  );

  useEffect(() => {
    if (activeHighlight) {
      setRenderedCount(visibleTurns.length);
      return;
    }
    setRenderedCount(Math.min(visibleTurns.length, INITIAL_TURN_BATCH));
  }, [visibleTurns, activeHighlight]);

  useEffect(() => {
    if (!activeTocId) return;
    const idx = visibleTurns.findIndex((t) => t.id === activeTocId);
    if (idx !== -1 && idx + 1 > renderedCount) {
      setRenderedCount(Math.min(visibleTurns.length, idx + TURN_BATCH_STEP));
    }
  }, [activeTocId, visibleTurns, renderedCount]);

  useEffect(() => {
    if (renderedCount >= visibleTurns.length) return;
    let cancelled = false;
    let timerId: number | null = null;
    const rafId = window.requestAnimationFrame(() => {
      if (cancelled) return;
      timerId = window.setTimeout(() => {
        if (cancelled) return;
        setRenderedCount((prev) =>
          Math.min(visibleTurns.length, prev + TURN_BATCH_STEP)
        );
      }, 16);
    });
    return () => {
      cancelled = true;
      window.cancelAnimationFrame(rafId);
      if (timerId !== null) window.clearTimeout(timerId);
    };
  }, [renderedCount, visibleTurns.length]);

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

  const textStyle: React.CSSProperties = {
    fontSize: `${fontSize}px`,
    fontWeight,
    lineHeight,
    ...(resolvedInkColor
      ? ({ '--ink-color': resolvedInkColor } as React.CSSProperties)
      : {}),
  };

  if (visibleTurns.length === 0) {
    return (
      <div
        data-tts-ignore="true"
        className={`border px-4 py-8 text-center text-xs ${
          whiteboardMode
            ? 'border-[#CBD5E1] bg-[#F8FAFC] text-[#64748B]'
            : 'border-[var(--border-main)] bg-[var(--bg-surface)] text-[var(--text-muted)]'
        }`}
      >
        {dict.archiveNoMatchingTurns}
      </div>
    );
  }

  const turnsToRender =
    renderedCount >= visibleTurns.length
      ? visibleTurns
      : visibleTurns.slice(0, renderedCount);

  return (
    <div className={`space-y-4 ${fontClass}`} style={textStyle}>
      {turnsToRender.map((turn) => {
        const isCollapsed = Boolean(collapsedTurns[turn.id]);
        const previewSummary = (turn.userText || turn.aiText || '')
          .replace(/\s+/g, ' ')
          .trim();

        return (
          <article
            key={turn.id}
            data-archive-turn-id={turn.id}
            className={`border ${
              whiteboardMode
                ? 'border-[#CBD5E1] bg-white'
                : 'border-[var(--border-strong)] bg-[var(--bg-preview)]'
            }`}
          >
            {/* Turn Header */}
            <div
              data-tts-ignore="true"
              className={`flex items-center justify-between gap-2 border-b px-3.5 py-2 ${
                whiteboardMode
                  ? 'border-[#E2E8F0] bg-[#F8FAFC]'
                  : 'border-[var(--border-main)] bg-[var(--bg-panel)]'
              }`}
            >
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onToggleTurn(turn.id);
                }}
                title={dict.archiveToggleTurnTitle}
                className="flex min-w-0 flex-1 items-center gap-2 text-left"
              >
                {isCollapsed ? (
                  <ChevronRight className={`h-3.5 w-3.5 shrink-0 ${mutedColor}`} />
                ) : (
                  <ChevronDown className={`h-3.5 w-3.5 shrink-0 ${mutedColor}`} />
                )}
                <span className="shrink-0 border border-[var(--accent)] px-1.5 py-0.5 font-mono-tabular text-[10px] font-bold tracking-wider text-[var(--accent)]">
                  {dict.archiveTurnPrefix} {turn.turnNumber}
                </span>
                {isCollapsed && previewSummary && (
                  <span className={`min-w-0 flex-1 truncate text-xs ${mutedColor}`}>
                    {previewSummary}
                  </span>
                )}
              </button>

              {turn.timestamp && (
                <span
                  className={`shrink-0 font-mono-tabular text-[11px] ${mutedColor}`}
                >
                  {turn.timestamp}
                </span>
              )}
            </div>

            {!isCollapsed && (
              <div className="divide-y divide-[var(--border-subtle)]">
                {/* User Message */}
                {(turn.userBlocks.length > 0 || turn.userText) && (
                  <section
                    data-tts-role="user"
                    className={`p-4 ${
                      whiteboardMode
                        ? 'bg-[#F8FAFC] border-b border-[#E2E8F0]'
                        : 'bg-[var(--bg-surface)]'
                    }`}
                  >
                    <div
                      data-tts-ignore="true"
                      className="mb-2.5 flex items-center justify-between gap-2"
                    >
                      <span
                        className={`inline-flex items-center gap-1.5 font-mono-tabular text-[11px] font-bold tracking-wide ${
                          whiteboardMode
                            ? 'text-[#0F172A]'
                            : 'text-[var(--text-primary)]'
                        }`}
                      >
                        <User className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
                        <span>{dict.archiveUserLabel}</span>
                      </span>
                      <ArchiveCopyButton
                        text={turn.userText}
                        whiteboardMode={whiteboardMode}
                        dict={dict}
                        onStatusNotify={onStatusNotify}
                      />
                    </div>
                    <ArchiveBlocksRenderer
                      blocks={turn.userBlocks}
                      categoryName={categoryName}
                      whiteboardMode={whiteboardMode}
                      highlightQuery={activeHighlight}
                      customInkActive={customInkActive}
                      bodyColor={bodyColor}
                      dict={dict}
                      resolveMediaUrl={resolveMediaUrl}
                      onExpandMedia={onExpandMedia}
                      onStatusNotify={onStatusNotify}
                      keyPrefix={`${turn.id}-user`}
                    />
                  </section>
                )}

                {/* AI Response */}
                {(turn.aiBlocks.length > 0 || turn.aiText) && (
                  <section
                    data-tts-role="ai"
                    className={`p-4 ${
                      whiteboardMode ? 'bg-white' : 'bg-[var(--bg-preview)]'
                    }`}
                  >
                    <div
                      data-tts-ignore="true"
                      className="mb-2.5 flex items-center justify-between gap-2"
                    >
                      <span
                        className={`inline-flex items-center gap-1.5 font-mono-tabular text-[11px] font-bold tracking-wide ${
                          whiteboardMode
                            ? 'text-[#334155]'
                            : 'text-[var(--text-secondary)]'
                        }`}
                      >
                        <Bot className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
                        <span>{dict.archiveAiLabel}</span>
                      </span>
                    </div>
                    <ArchiveBlocksRenderer
                      blocks={turn.aiBlocks}
                      categoryName={categoryName}
                      whiteboardMode={whiteboardMode}
                      highlightQuery={activeHighlight}
                      customInkActive={customInkActive}
                      bodyColor={bodyColor}
                      dict={dict}
                      resolveMediaUrl={resolveMediaUrl}
                      onExpandMedia={onExpandMedia}
                      onStatusNotify={onStatusNotify}
                      keyPrefix={`${turn.id}-ai`}
                    />
                  </section>
                )}
              </div>
            )}
          </article>
        );
      })}
    </div>
  );
};
