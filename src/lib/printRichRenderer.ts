import { SupportedExtension, VisualTextMark } from '../types/workspace';
import {
  detectStandaloneMediaUrl,
  extractYouTubeId,
  isVideoPath,
  looksLikeHtmlContent,
  looksLikeMarkdownText,
  sanitizeHtmlForPreview,
} from './markdown';
import { buildVisualSegments } from './visualMarks';

export interface MediaSize {
  width: number;
  height: number;
}

export interface RichPrintBlock {
  id: string;
  kind:
    | 'heading'
    | 'paragraph'
    | 'code'
    | 'quote'
    | 'checklist'
    | 'ul-item'
    | 'ol-item'
    | 'hr'
    | 'spacer'
    | 'media'
    | 'txt-block'
    | 'html-block';
  html: string;
  // Used for splitting a single oversized text block across columns/pages
  splitText?: string;
  splitMeta?: {
    kind: 'paragraph' | 'code' | 'quote' | 'ul-item' | 'ol-item' | 'checklist' | 'txt-block';
    olNumber?: number;
    checked?: boolean;
    lang?: string;
    visualMarks?: VisualTextMark[];
  };
}

export const RICH_CONTENT_CSS = `
  .print-rich-root {
    color: #111111;
    word-break: break-word;
    overflow-wrap: anywhere;
  }
  .print-rich-root * {
    box-sizing: border-box;
  }
  .print-rich-h1 {
    margin: 0.9em 0 0.45em;
    padding-bottom: 0.25em;
    border-bottom: 0.8pt solid #222222;
    font-size: 1.3em;
    font-weight: 700;
    line-height: 1.35;
    color: #111111;
  }
  .print-rich-h2 {
    margin: 0.8em 0 0.35em;
    font-size: 1.12em;
    font-weight: 700;
    line-height: 1.4;
    color: #111111;
  }
  .print-rich-h3 {
    margin: 0.65em 0 0.25em;
    font-size: 1.0em;
    font-weight: 700;
    line-height: 1.4;
    color: #111111;
  }
  .print-rich-root > :first-child {
    margin-top: 0 !important;
  }
  .print-rich-p {
    margin: 0.22em 0;
    white-space: pre-wrap;
  }
  .print-rich-spacer {
    height: 0.55em;
  }
  .print-rich-hr {
    border: 0;
    border-top: 0.7pt solid #888888;
    margin: 0.7em 0;
  }
  .print-rich-inline-code {
    border: 0.5pt solid #bbbbbb;
    background: #f3f4f6;
    padding: 0.05em 0.3em;
    font-family: 'Consolas', 'IBM Plex Mono', monospace;
    font-size: 0.88em;
    color: #111111;
  }
  .print-rich-link {
    color: #111111;
    text-decoration: underline;
    text-underline-offset: 2px;
  }
  .print-rich-code-box {
    margin: 0.55em 0;
    border: 0.6pt solid #888888;
    background: #f8f9fa;
  }
  .print-rich-code-lang {
    border-bottom: 0.5pt solid #cccccc;
    padding: 0.2em 0.6em;
    font-family: 'Consolas', 'IBM Plex Mono', monospace;
    font-size: 0.78em;
    color: #444444;
    background: #efefef;
  }
  .print-rich-code-pre {
    margin: 0;
    padding: 0.55em 0.7em;
    font-family: 'Consolas', 'IBM Plex Mono', 'MS Gothic', monospace;
    font-size: 0.86em;
    line-height: 1.45;
    white-space: pre-wrap;
    word-break: break-word;
    overflow-wrap: anywhere;
    color: #111111;
  }
  .print-rich-quote {
    margin: 0.45em 0;
    border: 0.5pt solid #bbbbbb;
    border-left: 2pt solid #444444;
    background: #f8f9fa;
    padding: 0.4em 0.75em;
    color: #333333;
  }
  .print-rich-quote p {
    margin: 0.15em 0;
  }
  .print-rich-check {
    display: flex;
    align-items: flex-start;
    gap: 0.45em;
    margin: 0.2em 0;
  }
  .print-rich-check-box {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 0.95em;
    height: 0.95em;
    margin-top: 0.28em;
    border: 0.8pt solid #111111;
    background: #ffffff;
    flex-shrink: 0;
  }
  .print-rich-check-box.is-checked {
    background: #111111;
    color: #ffffff;
  }
  .print-rich-check-text.is-checked {
    color: #555555;
    text-decoration: line-through;
  }
  .print-rich-ul {
    margin: 0.14em 0;
    padding-left: 1.4em;
    list-style-type: disc;
  }
  .print-rich-ol {
    margin: 0.14em 0;
    padding-left: 1.6em;
    list-style-type: decimal;
  }
  .print-rich-ul li,
  .print-rich-ol li {
    margin: 0.08em 0;
  }
  .print-rich-figure {
    margin: 0.5em 0;
    border: 0.6pt solid #999999;
    background: #ffffff;
    overflow: hidden;
  }
  .print-rich-figure-img-wrap {
    display: flex;
    align-items: center;
    justify-content: center;
    background: #fafafa;
    padding: 2mm;
  }
  .print-rich-figure-img {
    display: block;
    max-width: 100%;
    height: auto;
    object-fit: contain;
  }
  .print-rich-figure-cap {
    border-top: 0.5pt solid #cccccc;
    padding: 0.25em 0.55em;
    font-family: 'Consolas', 'IBM Plex Mono', monospace;
    font-size: 0.78em;
    color: #444444;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .print-rich-media-placeholder {
    margin: 0.45em 0;
    border: 0.6pt dashed #888888;
    background: #f8f9fa;
    padding: 0.35em 0.6em;
    font-family: 'Consolas', 'IBM Plex Mono', monospace;
    font-size: 0.82em;
    color: #333333;
  }
  .print-rich-txt-pre {
    margin: 0;
    white-space: pre-wrap;
    word-break: break-word;
    overflow-wrap: anywhere;
    font-family: inherit;
    font-size: inherit;
    line-height: inherit;
    font-weight: inherit;
  }
  .print-rich-html-block {
    margin: 0.25em 0;
  }
  .print-rich-html-block img,
  .print-rich-html-block svg {
    max-width: 100%;
    height: auto;
  }
  .print-rich-html-block table {
    border-collapse: collapse;
    max-width: 100%;
    margin: 0.4em 0;
  }
  .print-rich-html-block th,
  .print-rich-html-block td {
    border: 0.6pt solid #666666;
    padding: 0.25em 0.5em;
  }
  .print-rich-html-block pre,
  .print-rich-html-block code {
    background: #f3f4f6;
    border: 0.5pt solid #cccccc;
    padding: 0.1em 0.3em;
  }
  .print-rich-html-block pre {
    padding: 0.45em 0.6em;
    white-space: pre-wrap;
    word-break: break-word;
  }
  .print-rich-html-block blockquote {
    border-left: 2pt solid #666666;
    margin: 0.4em 0;
    padding: 0.25em 0.65em;
    color: #333333;
  }
`;

export function escapeHtmlText(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function renderInlineMarkdownHtml(text: string): string {
  const regex = /(`[^`]+`|\*\*[^*]+\*\*|\*[^*]+\*|\[[^\]]+\]\(([^)]+)\))/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  const parts: string[] = [];

  while ((match = regex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      parts.push(escapeHtmlText(text.slice(lastIndex, match.index)));
    }
    const raw = match[0];
    if (raw.startsWith('`') && raw.endsWith('`')) {
      parts.push(
        `<code class="print-rich-inline-code">${escapeHtmlText(
          raw.slice(1, -1)
        )}</code>`
      );
    } else if (raw.startsWith('**') && raw.endsWith('**')) {
      parts.push(
        `<strong style="font-weight:700;">${escapeHtmlText(
          raw.slice(2, -2)
        )}</strong>`
      );
    } else if (raw.startsWith('*') && raw.endsWith('*')) {
      parts.push(
        `<em style="font-style:italic;">${escapeHtmlText(
          raw.slice(1, -1)
        )}</em>`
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
          parts.push(
            `<span class="print-rich-link">${escapeHtmlText(label)}</span>`
          );
        } else {
          parts.push(
            `<span>${escapeHtmlText(label)} (${escapeHtmlText(url)})</span>`
          );
        }
      } else {
        parts.push(escapeHtmlText(raw));
      }
    }
    lastIndex = match.index + raw.length;
  }

  if (lastIndex < text.length) {
    parts.push(escapeHtmlText(text.slice(lastIndex)));
  }

  return parts.join('');
}

function buildMediaBlockHtml(
  src: string,
  alt: string,
  mediaUrlMap: Record<string, string>,
  mediaSizeMap: Record<string, MediaSize>,
  maxMediaHeightPx: number
): string {
  const ytId = extractYouTubeId(src);
  if (ytId) {
    return `<div class="print-rich-media-placeholder">[YOUTUBE] ${escapeHtmlText(
      alt || src
    )}</div>`;
  }

  if (isVideoPath(src)) {
    return `<div class="print-rich-media-placeholder">[VIDEO] ${escapeHtmlText(
      alt || src
    )}</div>`;
  }

  const normalizedKey = src.replace(/^\.\//, '');
  const resolved = mediaUrlMap[src] || mediaUrlMap[normalizedKey] || (
    src.startsWith('http://') || src.startsWith('https://') || src.startsWith('data:')
      ? src
      : ''
  );

  if (!resolved) {
    return `<div class="print-rich-media-placeholder">[IMAGE] ${escapeHtmlText(
      alt || src
    )}</div>`;
  }

  const dim = mediaSizeMap[resolved];
  const maxH = Math.max(60, Math.round(maxMediaHeightPx));
  const aspectStyle =
    dim && dim.width > 0 && dim.height > 0
      ? `aspect-ratio: ${dim.width} / ${dim.height};`
      : '';
  const caption = alt || src;

  return `<figure class="print-rich-figure">
    <div class="print-rich-figure-img-wrap">
      <img class="print-rich-figure-img" src="${escapeHtmlText(
        resolved
      )}" alt="${escapeHtmlText(caption)}" style="max-height:${maxH}px;${aspectStyle}" />
    </div>
    <figcaption class="print-rich-figure-cap">${escapeHtmlText(
      caption
    )}</figcaption>
  </figure>`;
}

function buildCheckBoxHtml(checked: boolean, textHtml: string): string {
  const boxIcon = checked
    ? `<svg viewBox="0 0 12 12" width="9" height="9" fill="none" stroke="currentColor" stroke-width="2"><polyline points="2,6.5 4.8,9.2 10,3"/></svg>`
    : '';
  return `<div class="print-rich-check">
    <span class="print-rich-check-box${checked ? ' is-checked' : ''}">${boxIcon}</span>
    <span class="print-rich-check-text${checked ? ' is-checked' : ''}">${textHtml}</span>
  </div>`;
}

function buildTxtBlockHtml(text: string, marks: VisualTextMark[]): string {
  if (!text) return `<pre class="print-rich-txt-pre">&nbsp;</pre>`;
  const segments = buildVisualSegments(text, marks);
  const inner = segments
    .map((seg) => {
      const escaped = escapeHtmlText(seg.text);
      if (!seg.bold && !seg.large) return escaped;
      const styles: string[] = [];
      if (seg.bold) styles.push('font-weight:700');
      if (seg.large) styles.push('font-size:1.35em');
      return `<span style="${styles.join(';')}">${escaped}</span>`;
    })
    .join('');
  return `<pre class="print-rich-txt-pre">${inner}</pre>`;
}

function stripStylesAndScriptsFromHtml(rawHtml: string): {
  extractedStyles: string;
  bodyHtml: string;
} {
  const sanitized = sanitizeHtmlForPreview(rawHtml);
  const styleMatches: string[] = [];
  const withoutStyle = sanitized.replace(
    /<style\b[^>]*>([\s\S]*?)<\/style\s*>/gi,
    (_m, cssBody: string) => {
      styleMatches.push(cssBody);
      return '';
    }
  );
  // Strip iframe/video interactive tags for clean paper print
  const cleaned = withoutStyle
    .replace(/<iframe\b[^>]*>[\s\S]*?<\/iframe\s*>/gi, '')
    .replace(/<iframe\b[^>]*\/?>/gi, '');
  return {
    extractedStyles: styleMatches.join('\n'),
    bodyHtml: cleaned,
  };
}

export function extractMediaPathsFromContent(content: string): string[] {
  const paths = new Set<string>();
  const lines = content.split(/\r?\n/);
  for (const line of lines) {
    const clean = line.trim();
    const mdMatch = clean.match(/^!\[[^\]]*\]\(([^)]+)\)$/);
    if (mdMatch) {
      const src = mdMatch[1].trim();
      if (src) paths.add(src);
      continue;
    }
    const standalone = detectStandaloneMediaUrl(clean);
    if (standalone && standalone.kind === 'image') {
      paths.add(standalone.url);
    }
  }
  return Array.from(paths);
}

export function buildRichPrintBlocks(params: {
  content: string;
  extension: SupportedExtension;
  visualMarks: VisualTextMark[];
  mediaUrlMap: Record<string, string>;
  mediaSizeMap: Record<string, MediaSize>;
  maxMediaHeightPx: number;
}): { blocks: RichPrintBlock[]; extraCss: string } {
  const {
    content,
    extension,
    visualMarks,
    mediaUrlMap,
    mediaSizeMap,
    maxMediaHeightPx,
  } = params;

  const shouldRenderAsHtml =
    extension === 'html' ||
    ((extension === 'txt' || extension === 'md') &&
      looksLikeHtmlContent(content));

  if (shouldRenderAsHtml) {
    if (!content.trim()) {
      return {
        blocks: [
          {
            id: 'empty-html',
            kind: 'paragraph',
            html: `<p class="print-rich-p" style="color:#666666;">HTMLドキュメントは空です。</p>`,
          },
        ],
        extraCss: '',
      };
    }

    const { bodyHtml } = stripStylesAndScriptsFromHtml(content);
    try {
      const parser = new DOMParser();
      const parsedDoc = parser.parseFromString(bodyHtml, 'text/html');
      const bodyEl = parsedDoc.body;

      // Remove residual unsafe nodes
      bodyEl
        .querySelectorAll('script, style, link, meta, iframe, object, embed')
        .forEach((el) => el.remove());

      // Unwrap single root container div/main/section/article so long pages paginate smoothly
      let container: Element = bodyEl;
      while (
        container.children.length === 1 &&
        container.textContent?.trim() &&
        /^(DIV|MAIN|SECTION|ARTICLE)$/i.test(container.children[0].tagName) &&
        container.children[0].children.length > 1
      ) {
        container = container.children[0];
      }

      const blocks: RichPrintBlock[] = [];
      let idx = 0;
      for (const node of Array.from(container.childNodes)) {
        if (node.nodeType === Node.TEXT_NODE) {
          const t = node.textContent ?? '';
          if (t.trim()) {
            blocks.push({
              id: `html-txt-${idx++}`,
              kind: 'html-block',
              html: `<div class="print-rich-html-block">${escapeHtmlText(t)}</div>`,
              splitText: t,
              splitMeta: { kind: 'paragraph' },
            });
          }
        } else if (node.nodeType === Node.ELEMENT_NODE) {
          const el = node as Element;
          const outer = el.outerHTML;
          if (!outer.trim()) continue;
          blocks.push({
            id: `html-el-${idx++}`,
            kind: 'html-block',
            html: `<div class="print-rich-html-block">${outer}</div>`,
            splitText: el.textContent ?? undefined,
            splitMeta: { kind: 'paragraph' },
          });
        }
      }

      if (blocks.length === 0) {
        blocks.push({
          id: 'html-fallback',
          kind: 'html-block',
          html: `<div class="print-rich-html-block">${bodyEl.innerHTML}</div>`,
        });
      }

      return { blocks, extraCss: '' };
    } catch {
      return {
        blocks: [
          {
            id: 'html-raw',
            kind: 'html-block',
            html: `<div class="print-rich-html-block">${sanitizeHtmlForPreview(
              content
            )}</div>`,
          },
        ],
        extraCss: '',
      };
    }
  }

  if (extension === 'json') {
    let formatted = content;
    try {
      formatted = JSON.stringify(JSON.parse(content), null, 2);
    } catch {
      // Keep raw JSON text
    }
    return {
      blocks: [
        {
          id: 'json-code',
          kind: 'code',
          html: `<div class="print-rich-code-box"><pre class="print-rich-code-pre"><code>${escapeHtmlText(
            formatted
          )}</code></pre></div>`,
          splitText: formatted,
          splitMeta: { kind: 'code' },
        },
      ],
      extraCss: '',
    };
  }

  const isTxtAsMarkdown =
    extension === 'txt' &&
    !shouldRenderAsHtml &&
    visualMarks.length === 0 &&
    looksLikeMarkdownText(content);

  if (extension === 'txt' && !isTxtAsMarkdown) {
    if (!content) {
      return {
        blocks: [
          {
            id: 'txt-empty',
            kind: 'paragraph',
            html: `<p class="print-rich-p" style="color:#666666;">内容がまだありません。</p>`,
          },
        ],
        extraCss: '',
      };
    }

    const lines = content.split('\n');
    const blocks: RichPrintBlock[] = [];
    let buffer: string[] = [];
    let bufferStartOffset = 0;
    let currentOffset = 0;
    let blockIdx = 0;

    const flushTxtBuffer = () => {
      if (buffer.length === 0) return;
      const joined = buffer.join('\n');
      const bufferEndOffset = bufferStartOffset + joined.length;
      const localMarks = visualMarks
        .filter((m) => m.end > bufferStartOffset && m.start < bufferEndOffset)
        .map((m) => ({
          ...m,
          start: Math.max(0, m.start - bufferStartOffset),
          end: Math.min(joined.length, m.end - bufferStartOffset),
        }));

      blocks.push({
        id: `txt-${blockIdx++}`,
        kind: 'txt-block',
        html: buildTxtBlockHtml(joined, localMarks),
        splitText: joined,
        splitMeta: { kind: 'txt-block', visualMarks: localMarks },
      });
      buffer = [];
    };

    for (const line of lines) {
      const cleanLine = line.replace(/\r$/, '');
      const mdMediaMatch = cleanLine.trim().match(/^!\[([^\]]*)\]\(([^)]+)\)$/);
      if (mdMediaMatch) {
        flushTxtBuffer();
        const mediaAlt = mdMediaMatch[1];
        const mediaSrc = mdMediaMatch[2].trim();
        blocks.push({
          id: `txt-media-${blockIdx++}`,
          kind: 'media',
          html: buildMediaBlockHtml(
            mediaSrc,
            mediaAlt,
            mediaUrlMap,
            mediaSizeMap,
            maxMediaHeightPx
          ),
        });
        currentOffset += line.length + 1;
        continue;
      }

      const standalone = detectStandaloneMediaUrl(cleanLine);
      if (standalone) {
        flushTxtBuffer();
        blocks.push({
          id: `txt-url-${blockIdx++}`,
          kind: 'media',
          html: buildMediaBlockHtml(
            standalone.url,
            '',
            mediaUrlMap,
            mediaSizeMap,
            maxMediaHeightPx
          ),
        });
        currentOffset += line.length + 1;
        continue;
      }

      if (buffer.length === 0) {
        bufferStartOffset = currentOffset;
      }
      buffer.push(line);
      currentOffset += line.length + 1;
    }

    flushTxtBuffer();

    return { blocks, extraCss: '' };
  }

  // Markdown (.md)
  const lines = content.split(/\r?\n/);
  const blocks: RichPrintBlock[] = [];
  let i = 0;
  let blockIdx = 0;

  while (i < lines.length) {
    const line = lines[i];

    // Code block
    if (line.trimStart().startsWith('```')) {
      const lang = line.trim().slice(3).trim();
      const codeLines: string[] = [];
      i++;
      while (i < lines.length && !lines[i].trimStart().startsWith('```')) {
        codeLines.push(lines[i]);
        i++;
      }
      i++;
      const codeStr = codeLines.join('\n');
      const langHeader = lang
        ? `<div class="print-rich-code-lang">${escapeHtmlText(lang)}</div>`
        : '';
      blocks.push({
        id: `md-code-${blockIdx++}`,
        kind: 'code',
        html: `<div class="print-rich-code-box">${langHeader}<pre class="print-rich-code-pre"><code>${escapeHtmlText(
          codeStr
        )}</code></pre></div>`,
        splitText: codeStr,
        splitMeta: { kind: 'code', lang },
      });
      continue;
    }

    // Markdown media ![alt](src)
    const mediaMatch = line.trim().match(/^!\[([^\]]*)\]\(([^)]+)\)$/);
    if (mediaMatch) {
      const mediaAlt = mediaMatch[1];
      const mediaSrc = mediaMatch[2].trim();
      blocks.push({
        id: `md-media-${blockIdx++}`,
        kind: 'media',
        html: buildMediaBlockHtml(
          mediaSrc,
          mediaAlt,
          mediaUrlMap,
          mediaSizeMap,
          maxMediaHeightPx
        ),
      });
      i++;
      continue;
    }

    // Standalone media URL
    const standaloneMedia = detectStandaloneMediaUrl(line);
    if (standaloneMedia) {
      blocks.push({
        id: `md-url-${blockIdx++}`,
        kind: 'media',
        html: buildMediaBlockHtml(
          standaloneMedia.url,
          '',
          mediaUrlMap,
          mediaSizeMap,
          maxMediaHeightPx
        ),
      });
      i++;
      continue;
    }

    // Heading
    const hMatch = line.match(/^(#{1,4})\s+(.+)$/);
    if (hMatch) {
      const level = hMatch[1].length;
      const text = hMatch[2];
      const cls =
        level === 1
          ? 'print-rich-h1'
          : level === 2
          ? 'print-rich-h2'
          : 'print-rich-h3';
      blocks.push({
        id: `md-h-${blockIdx++}`,
        kind: 'heading',
        html: `<div class="${cls}">${renderInlineMarkdownHtml(text)}</div>`,
        splitText: text,
        splitMeta: { kind: 'paragraph' },
      });
      i++;
      continue;
    }

    // Horizontal rule
    if (/^---+$/.test(line.trim())) {
      blocks.push({
        id: `md-hr-${blockIdx++}`,
        kind: 'hr',
        html: `<hr class="print-rich-hr" />`,
      });
      i++;
      continue;
    }

    // Blockquote (collect consecutive quote lines, or one block per quote group)
    if (line.startsWith('> ')) {
      const quoteLines: string[] = [];
      while (i < lines.length && lines[i].startsWith('> ')) {
        quoteLines.push(lines[i].slice(2));
        i++;
      }
      const joinedQuote = quoteLines.join('\n');
      const quoteHtml = quoteLines
        .map((q) => `<p>${renderInlineMarkdownHtml(q)}</p>`)
        .join('');
      blocks.push({
        id: `md-bq-${blockIdx++}`,
        kind: 'quote',
        html: `<blockquote class="print-rich-quote">${quoteHtml}</blockquote>`,
        splitText: joinedQuote,
        splitMeta: { kind: 'quote' },
      });
      continue;
    }

    // Checklist item
    const checkMatch = line.match(/^(\s*)[-*]\s+\[([ xX])\]\s+(.*)$/);
    if (checkMatch) {
      const checked = checkMatch[2].toLowerCase() === 'x';
      const label = checkMatch[3];
      blocks.push({
        id: `md-chk-${blockIdx++}`,
        kind: 'checklist',
        html: buildCheckBoxHtml(checked, renderInlineMarkdownHtml(label)),
        splitText: label,
        splitMeta: { kind: 'checklist', checked },
      });
      i++;
      continue;
    }

    // Unordered list item (split per item so long lists paginate cleanly)
    const ulMatch = line.match(/^(\s*)[-*]\s+(.+)$/);
    if (ulMatch) {
      const itemText = ulMatch[2];
      blocks.push({
        id: `md-ul-${blockIdx++}`,
        kind: 'ul-item',
        html: `<ul class="print-rich-ul"><li>${renderInlineMarkdownHtml(
          itemText
        )}</li></ul>`,
        splitText: itemText,
        splitMeta: { kind: 'ul-item' },
      });
      i++;
      continue;
    }

    // Ordered list item
    const olMatch = line.match(/^\s*(\d+)\.\s+(.+)$/);
    if (olMatch) {
      const num = Number(olMatch[1]) || 1;
      const itemText = olMatch[2];
      blocks.push({
        id: `md-ol-${blockIdx++}`,
        kind: 'ol-item',
        html: `<ol class="print-rich-ol" start="${num}"><li>${renderInlineMarkdownHtml(
          itemText
        )}</li></ol>`,
        splitText: itemText,
        splitMeta: { kind: 'ol-item', olNumber: num },
      });
      i++;
      continue;
    }

    // Blank spacer
    if (!line.trim()) {
      blocks.push({
        id: `md-sp-${blockIdx++}`,
        kind: 'spacer',
        html: `<div class="print-rich-spacer"></div>`,
      });
      i++;
      continue;
    }

    // Paragraph
    blocks.push({
      id: `md-p-${blockIdx++}`,
      kind: 'paragraph',
      html: `<p class="print-rich-p">${renderInlineMarkdownHtml(line)}</p>`,
      splitText: line,
      splitMeta: { kind: 'paragraph' },
    });
    i++;
  }

  if (blocks.length === 0) {
    blocks.push({
      id: 'md-empty',
      kind: 'paragraph',
      html: `<p class="print-rich-p" style="color:#666666;">テキストがありません。</p>`,
    });
  }

  return { blocks, extraCss: '' };
}

function buildFragmentHtmlForSplit(
  textSlice: string,
  meta: NonNullable<RichPrintBlock['splitMeta']>,
  isFirstSlice: boolean
): string {
  switch (meta.kind) {
    case 'code': {
      const langHeader =
        isFirstSlice && meta.lang
          ? `<div class="print-rich-code-lang">${escapeHtmlText(meta.lang)}</div>`
          : '';
      return `<div class="print-rich-code-box">${langHeader}<pre class="print-rich-code-pre"><code>${escapeHtmlText(
        textSlice
      )}</code></pre></div>`;
    }
    case 'quote': {
      const ps = textSlice
        .split('\n')
        .map((q) => `<p>${renderInlineMarkdownHtml(q)}</p>`)
        .join('');
      return `<blockquote class="print-rich-quote">${ps}</blockquote>`;
    }
    case 'ul-item':
      return isFirstSlice
        ? `<ul class="print-rich-ul"><li>${renderInlineMarkdownHtml(
            textSlice
          )}</li></ul>`
        : `<p class="print-rich-p" style="padding-left:1.4em;">${renderInlineMarkdownHtml(
            textSlice
          )}</p>`;
    case 'ol-item':
      return isFirstSlice
        ? `<ol class="print-rich-ol" start="${
            meta.olNumber ?? 1
          }"><li>${renderInlineMarkdownHtml(textSlice)}</li></ol>`
        : `<p class="print-rich-p" style="padding-left:1.6em;">${renderInlineMarkdownHtml(
            textSlice
          )}</p>`;
    case 'checklist':
      return isFirstSlice
        ? buildCheckBoxHtml(
            Boolean(meta.checked),
            renderInlineMarkdownHtml(textSlice)
          )
        : `<p class="print-rich-p" style="padding-left:1.4em;">${renderInlineMarkdownHtml(
            textSlice
          )}</p>`;
    case 'txt-block':
      return buildTxtBlockHtml(textSlice, meta.visualMarks ?? []);
    default:
      return `<p class="print-rich-p">${renderInlineMarkdownHtml(
        textSlice
      )}</p>`;
  }
}

export function paginateRichBlocksToColumns(
  blocks: RichPrintBlock[],
  params: {
    colWidthPx: number;
    colHeightPx: number;
    fontFamily: string;
    fontSizePt: number;
    lineHeight: number;
    fontWeight: string;
    maxColumns?: number;
  }
): { chunks: string[]; exceededLimit: boolean } {
  if (blocks.length === 0) {
    return { chunks: [''], exceededLimit: false };
  }

  const maxColumns = params.maxColumns ?? 100;
  const safeHeightPx = Math.max(16, params.colHeightPx - 6);

  const wrapper = document.createElement('div');
  wrapper.style.position = 'fixed';
  wrapper.style.left = '-99999px';
  wrapper.style.top = '0';
  wrapper.style.visibility = 'hidden';
  wrapper.style.pointerEvents = 'none';
  wrapper.style.boxSizing = 'border-box';
  wrapper.style.width = `${params.colWidthPx}px`;

  const styleEl = document.createElement('style');
  styleEl.textContent = RICH_CONTENT_CSS;
  wrapper.appendChild(styleEl);

  const probe = document.createElement('div');
  probe.className = 'print-rich-root';
  probe.style.width = `${params.colWidthPx}px`;
  probe.style.fontFamily = params.fontFamily;
  probe.style.fontSize = `${params.fontSizePt}pt`;
  probe.style.lineHeight = String(params.lineHeight);
  probe.style.fontWeight = params.fontWeight;
  probe.style.margin = '0';
  probe.style.padding = '0';
  wrapper.appendChild(probe);

  document.body.appendChild(wrapper);

  const chunks: string[] = [];
  let exceededLimit = false;
  let currentHtml = '';

  const pushOversizedBlock = (block: RichPrintBlock): boolean => {
    const rawText = block.splitText;
    const meta = block.splitMeta;
    if (!rawText || !meta || rawText.length <= 1) {
      chunks.push(block.html);
      return chunks.length < maxColumns;
    }

    let cursor = 0;
    let isFirst = true;
    while (cursor < rawText.length) {
      if (chunks.length >= maxColumns) {
        exceededLimit = true;
        return false;
      }

      const remaining = rawText.slice(cursor);
      const subMarks =
        meta.kind === 'txt-block' && meta.visualMarks
          ? meta.visualMarks
              .filter((m) => m.end > cursor)
              .map((m) => ({
                ...m,
                start: Math.max(0, m.start - cursor),
                end: Math.min(remaining.length, m.end - cursor),
              }))
          : undefined;
      const sliceMeta = subMarks ? { ...meta, visualMarks: subMarks } : meta;

      probe.innerHTML = buildFragmentHtmlForSplit(remaining, sliceMeta, isFirst);
      if (probe.getBoundingClientRect().height <= safeHeightPx) {
        // Put final remainder into currentHtml so following blocks can share the column
        currentHtml = probe.innerHTML;
        return true;
      }

      let low = 1;
      let high = remaining.length;
      let best = 1;
      while (low <= high) {
        const mid = (low + high) >> 1;
        probe.innerHTML = buildFragmentHtmlForSplit(
          remaining.slice(0, mid),
          sliceMeta,
          isFirst
        );
        if (probe.getBoundingClientRect().height <= safeHeightPx) {
          best = mid;
          low = mid + 1;
        } else {
          high = mid - 1;
        }
      }

      const sliceText = remaining.slice(0, best);
      let advance = best;
      if (advance < remaining.length && remaining[advance] === '\n') {
        advance += 1;
      }
      if (advance <= 0) advance = 1;

      chunks.push(buildFragmentHtmlForSplit(sliceText, sliceMeta, isFirst));
      cursor += advance;
      isFirst = false;
    }
    return true;
  };

  try {
    for (let idx = 0; idx < blocks.length; idx++) {
      const block = blocks[idx];

      if (chunks.length >= maxColumns) {
        exceededLimit = true;
        break;
      }

      // Skip leading spacers at the top of a column
      if (!currentHtml && block.kind === 'spacer') {
        continue;
      }

      const candidate = currentHtml + block.html;
      probe.innerHTML = candidate;
      const height = probe.getBoundingClientRect().height;

      if (height <= safeHeightPx) {
        currentHtml = candidate;
        continue;
      }

      // Block does not fit in current column
      if (currentHtml) {
        chunks.push(currentHtml);
        currentHtml = '';

        if (chunks.length >= maxColumns) {
          exceededLimit = true;
          break;
        }

        if (block.kind === 'spacer') {
          continue;
        }

        probe.innerHTML = block.html;
        if (probe.getBoundingClientRect().height <= safeHeightPx) {
          currentHtml = block.html;
          continue;
        }
      }

      // Fits neither with previous content nor alone on a fresh column -> split if possible
      const cont = pushOversizedBlock(block);
      if (!cont) break;
    }

    if (currentHtml) {
      if (chunks.length >= maxColumns) {
        exceededLimit = true;
      } else {
        chunks.push(currentHtml);
      }
    }
  } finally {
    wrapper.remove();
  }

  if (chunks.length === 0) {
    chunks.push('');
  }

  return { chunks, exceededLimit };
}
