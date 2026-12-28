import { ItemStatus, SupportedExtension, WorkspaceItem } from '../types/workspace';
import {
  cleanAiSearchArchiveTitle,
  extractAiSearchArchivePreviewText,
  isAiSearchArchiveHtml,
} from './aiSearchArchive';

const NATURAL_JA_COLLATOR = new Intl.Collator('ja', {
  numeric: true,
  sensitivity: 'base',
});

export function compareNaturalNames(a: string, b: string): number {
  const normA = a.normalize('NFKC');
  const normB = b.normalize('NFKC');
  const primary = NATURAL_JA_COLLATOR.compare(normA, normB);
  if (primary !== 0) return primary;
  return a.localeCompare(b, 'ja', { numeric: true });
}

export function compareWorkspaceItemsByName(
  a: Pick<WorkspaceItem, 'title' | 'fileName'>,
  b: Pick<WorkspaceItem, 'title' | 'fileName'>
): number {
  const titleCmp = compareNaturalNames(a.title, b.title);
  if (titleCmp !== 0) return titleCmp;
  return compareNaturalNames(a.fileName, b.fileName);
}

const VALID_STATUSES: ItemStatus[] = ['未着手', '作業中', '完了'];

const EXTRA_TEXT_EXTENSIONS =
  /\.(log|csv|tsv|yaml|yml|ini|conf|xml|html|htm|css|js|ts|jsx|tsx|py|sh|bat|sql)$/i;

export function getExtension(fileName: string): SupportedExtension | null {
  const lower = fileName.toLowerCase();
  if (lower.endsWith('.md')) return 'md';
  if (lower.endsWith('.txt')) return 'txt';
  if (lower.endsWith('.json')) return 'json';
  if (lower.endsWith('.html') || lower.endsWith('.htm')) return 'html';
  return null;
}

export function isSupportedTextFile(file: File): boolean {
  if (getExtension(file.name) !== null) return true;
  if (file.type.startsWith('text/')) return true;
  if (file.type === 'application/json') return true;
  if (EXTRA_TEXT_EXTENSIONS.test(file.name)) return true;
  return false;
}

export async function readTextFileSmart(file: File): Promise<string> {
  const buf = await file.arrayBuffer();
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buf);
  } catch {
    try {
      return new TextDecoder('shift_jis').decode(buf);
    } catch {
      return new TextDecoder('utf-8').decode(buf);
    }
  }
}

export function stripExtension(fileName: string): string {
  return fileName.replace(/\.(md|txt|json|html|htm)$/i, '');
}

export function sanitizeFileName(name: string, ext: SupportedExtension): string {
  const cleaned = name
    .trim()
    .replace(/[\\/:*?"<>|]/g, '_')
    .replace(/\s+/g, '_');
  const base = cleaned || `untitled_${Date.now()}`;
  const withoutExt = stripExtension(base);
  return `${withoutExt}.${ext}`;
}

export function sanitizeHtmlFileName(name: string): string {
  const cleaned = name
    .trim()
    .replace(/[\\/:*?"<>|]/g, '_')
    .replace(/\s+/g, ' ');
  const base = cleaned || `untitled_${Date.now()}`;
  const withoutExt = stripExtension(base);
  return `${withoutExt}.html`;
}

function getHtmlHeadSlice(rawHtml: string, maxChars = 65536): string {
  if (rawHtml.length <= maxChars) return rawHtml;
  const headCloseIdx = rawHtml.slice(0, 262144).search(/<\/head\s*>/i);
  if (headCloseIdx !== -1) {
    return rawHtml.slice(0, headCloseIdx + 8);
  }
  return rawHtml.slice(0, maxChars);
}

export function hasHtmlTitleTag(rawHtml: string): boolean {
  return /<title\b[^>]*>[\s\S]*?<\/title\s*>/i.test(getHtmlHeadSlice(rawHtml));
}

export function formatTimestampPrefix(date = new Date()): string {
  const yyyy = date.getFullYear();
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const dd = String(date.getDate()).padStart(2, '0');
  const hh = String(date.getHours()).padStart(2, '0');
  const min = String(date.getMinutes()).padStart(2, '0');
  return `${yyyy}${mm}${dd}_${hh}${min}_`;
}

export function buildSaveAsFileName(
  title: string,
  ext: SupportedExtension,
  includeTimestamp: boolean,
  date = new Date()
): string {
  const safeTitle = (title || 'untitled')
    .trim()
    .replace(/[\\/:*?"<>|]/g, '_');
  const withoutExt = stripExtension(safeTitle);
  const prefix = includeTimestamp ? formatTimestampPrefix(date) : '';
  return `${prefix}${withoutExt}.${ext}`;
}

function normalizeStatus(raw: string | undefined): ItemStatus {
  if (!raw) return '未着手';
  const trimmed = raw.trim().replace(/^['"]|['"]$/g, '');
  if (VALID_STATUSES.includes(trimmed as ItemStatus)) {
    return trimmed as ItemStatus;
  }
  return '未着手';
}

const PAIRED_HTML_TAG_NAMES =
  'div|p|span|section|article|main|header|footer|nav|aside|h[1-6]|ul|ol|li|table|thead|tbody|tfoot|tr|th|td|blockquote|pre|code|figure|figcaption|a|strong|em|b|i|u|s|small|mark|dl|dt|dd|form|fieldset|legend|label|button|select|option|textarea|details|summary|svg';

const PAIRED_HTML_TAG_REGEX = new RegExp(
  `<\\s*(${PAIRED_HTML_TAG_NAMES})\\b[^>]*>[\\s\\S]*?<\\s*\\/\\s*\\1\\s*>`,
  'i'
);

const OPEN_HTML_TAG_REGEX = new RegExp(
  `<\\s*(${PAIRED_HTML_TAG_NAMES})\\b[^>]*>`,
  'i'
);

export function looksLikeHtmlContent(text: string): boolean {
  if (!text || !text.includes('<')) return false;

  if (text.length <= 32768) {
    const withoutCode = text
      .replace(/```[\s\S]*?```/g, ' ')
      .replace(/`[^`\n]*`/g, ' ')
      .trim();
    if (!withoutCode || !withoutCode.includes('<')) return false;

    if (/^\s*<!doctype\s+html/i.test(withoutCode)) return true;
    if (/<\s*(html|head|body|style)\b[^>]*>/i.test(withoutCode)) return true;
    if (PAIRED_HTML_TAG_REGEX.test(withoutCode)) return true;
    if (/<\s*img\b[^>]*\bsrc\s*=/i.test(withoutCode)) return true;
    return false;
  }

  // For large documents (e.g. HTML with multi-MB embedded base64 images),
  // inspect a bounded head slice instead of running regexes over the whole payload.
  const head = text
    .slice(0, 32768)
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`[^`\n]*`/g, ' ')
    .trim();
  if (!head || !head.includes('<')) return false;

  if (/^\s*<!doctype\s+html/i.test(head)) return true;
  if (/<\s*(html|head|body|style)\b[^>]*>/i.test(head)) return true;
  if (/<\s*img\b[^>]*\bsrc\s*=/i.test(head)) return true;
  if (PAIRED_HTML_TAG_REGEX.test(head)) return true;

  const openMatch = head.match(OPEN_HTML_TAG_REGEX);
  if (openMatch) {
    const tag = openMatch[1];
    if (new RegExp(`<\\/\\s*${tag}\\s*>`, 'i').test(text)) {
      return true;
    }
  }
  return false;
}

export function looksLikeMarkdownText(text: string): boolean {
  if (!text || !text.trim()) return false;
  if (looksLikeHtmlContent(text)) return false;

  const sample = text.length > 65536 ? text.slice(0, 65536) : text;
  const lines = sample.split(/\r?\n/);

  let fenceChar: '`' | '~' | null = null;
  let fenceLen = 0;
  let h1Count = 0;
  let h2h3Count = 0;
  let listCount = 0;
  let boldCount = 0;
  let hrCount = 0;
  let fenceCount = 0;
  let closedFenceCount = 0;

  for (const rawLine of lines) {
    const line = rawLine.replace(/\r$/, '');
    const trimmed = line.trim();

    if (fenceChar) {
      const closeMatch = line.match(/^[ ]{0,3}(`{3,}|~{3,})[ \t]*$/);
      if (
        closeMatch &&
        closeMatch[1][0] === fenceChar &&
        closeMatch[1].length >= fenceLen
      ) {
        fenceChar = null;
        fenceLen = 0;
        closedFenceCount++;
      }
      continue;
    }

    const openMatch = line.match(/^[ ]{0,3}(`{3,}|~{3,})(.*)$/);
    if (openMatch) {
      const marker = openMatch[1];
      const info = openMatch[2];
      const ch = marker[0] as '`' | '~';
      if (!(ch === '`' && info.includes('`'))) {
        fenceChar = ch;
        fenceLen = marker.length;
        fenceCount++;
        continue;
      }
    }

    if (/^#{2,3}\s+[^#\s]/.test(trimmed) && /[\p{L}\p{N}]/u.test(trimmed)) {
      h2h3Count++;
    } else if (/^#\s+[^#\s]/.test(trimmed) && /[\p{L}\p{N}]/u.test(trimmed)) {
      h1Count++;
    } else if (/^(?:[-*]\s+\S|\d+\.\s+\S)/.test(trimmed)) {
      listCount++;
    } else if (trimmed === '---') {
      hrCount++;
    }

    if (/\*\*[^*\n]+\*\*/.test(line)) {
      boldCount++;
    }
  }

  if (h2h3Count >= 1 || closedFenceCount >= 1) return true;
  if (h1Count >= 1 && (listCount >= 1 || boldCount >= 1 || hrCount >= 1 || fenceCount >= 1)) {
    return true;
  }
  return false;
}

export function isHtmlDocumentForGuard(
  text: string,
  extension?: SupportedExtension
): boolean {
  if (extension === 'html') return true;
  return Boolean(text && looksLikeHtmlContent(text));
}

export function isMarkdownFormattedForChatGuard(
  text: string,
  extension?: SupportedExtension
): boolean {
  if (!text || !text.trim()) return false;
  if (looksLikeMarkdownText(text)) return true;

  const sample = text.length > 65536 ? text.slice(0, 65536) : text;
  const lines = sample.split(/\r?\n/);

  let fenceChar: '`' | '~' | null = null;
  let fenceLen = 0;
  let hasFence = false;
  let hasAtxHeading = false;
  let hasTable = false;
  let listCount = 0;
  let boldCount = 0;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].replace(/\r$/, '');
    const trimmed = line.trim();

    if (fenceChar) {
      const closeMatch = line.match(/^[ ]{0,3}(`{3,}|~{3,})[ \t]*$/);
      if (
        closeMatch &&
        closeMatch[1][0] === fenceChar &&
        closeMatch[1].length >= fenceLen
      ) {
        fenceChar = null;
        fenceLen = 0;
      }
      continue;
    }

    const openMatch = line.match(/^[ ]{0,3}(`{3,}|~{3,})(.*)$/);
    if (openMatch) {
      const marker = openMatch[1];
      const info = openMatch[2];
      const ch = marker[0] as '`' | '~';
      if (!(ch === '`' && info.includes('`'))) {
        fenceChar = ch;
        fenceLen = marker.length;
        hasFence = true;
        continue;
      }
    }

    if (/^#{1,6}\s+[^#\s]/.test(trimmed) && /[\p{L}\p{N}]/u.test(trimmed)) {
      hasAtxHeading = true;
    }
    if (
      i + 1 < lines.length &&
      /^\|?.+\|.+\|?$/.test(trimmed) &&
      /^\|?(?:\s*:?-{3,}:?\s*\|)+\s*(?::?-{3,}:?\s*\|?)?$/.test(
        lines[i + 1].trim()
      )
    ) {
      hasTable = true;
    }
    if (/^(?:[-*]\s+\S|\d+\.\s+\S)/.test(trimmed)) {
      listCount++;
    }
    if (/\*\*[^*\n]+\*\*/.test(line)) {
      boldCount++;
    }
  }

  if (hasTable || hasFence) return true;
  if (extension === 'md' && (hasAtxHeading || (listCount >= 1 && boldCount >= 1))) {
    return true;
  }
  return false;
}

export function sanitizeHtmlForPreview(rawHtml: string): string {
  return rawHtml
    .replace(/<script\b[^>]*>[\s\S]*?<\/script\s*>/gi, '')
    .replace(/<script\b[^>]*>/gi, '')
    .replace(/<(object|embed|applet)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, '')
    .replace(/<(object|embed|applet)\b[^>]*\/?>/gi, '')
    .replace(/<meta\b[^>]*http-equiv\s*=\s*["']?refresh["']?[^>]*>/gi, '')
    .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(
      /(\s(?:href|src|action|formaction|poster)\s*=\s*["']?)\s*(?:javascript|vbscript):/gi,
      '$1#'
    );
}

function decodeBasicHtmlEntities(raw: string): string {
  return raw
    .replace(/&nbsp;/gi, ' ')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'");
}

function extractHtmlSummaryText(rawHtml: string): string {
  if (!rawHtml) return '';
  const bodyMatch = rawHtml.slice(0, 524288).match(/<body\b[^>]*>/i);
  let pos =
    bodyMatch && bodyMatch.index !== undefined
      ? bodyMatch.index + bodyMatch[0].length
      : 0;

  const collectedParts: string[] = [];
  let collectedChars = 0;
  let steps = 0;
  const maxSteps = 4000;

  while (pos < rawHtml.length && collectedChars < 220 && steps < maxSteps) {
    steps++;
    const lt = rawHtml.indexOf('<', pos);
    const textChunk = lt === -1 ? rawHtml.slice(pos) : rawHtml.slice(pos, lt);
    if (textChunk) {
      const cleaned = decodeBasicHtmlEntities(textChunk)
        .replace(/\s+/g, ' ')
        .trim();
      if (cleaned) {
        collectedParts.push(cleaned);
        collectedChars += cleaned.length + 1;
      }
    }
    if (lt === -1) break;

    const gt = rawHtml.indexOf('>', lt + 1);
    if (gt === -1) break;

    // Inspect only the opening tag name (bounded slice avoids copying multi-MB attributes)
    const tagHead = rawHtml.slice(lt + 1, Math.min(gt, lt + 24)).trimStart();
    const skipMatch = tagHead.match(/^(script|style|noscript|svg|template)\b/i);
    if (skipMatch) {
      const closeTag = `</${skipMatch[1].toLowerCase()}`;
      const lowerSlice = rawHtml.slice(gt + 1, Math.min(rawHtml.length, gt + 1 + 262144)).toLowerCase();
      const closeRel = lowerSlice.indexOf(closeTag);
      if (closeRel !== -1) {
        const closeEnd = rawHtml.indexOf('>', gt + 1 + closeRel);
        pos = closeEnd !== -1 ? closeEnd + 1 : gt + 1 + closeRel + closeTag.length;
        continue;
      }
    }

    pos = gt + 1;
  }

  const joined = collectedParts.join(' ').replace(/\s+/g, ' ').trim();
  return joined.length > 160 ? `${joined.slice(0, 157)}...` : joined;
}

export function extractPreviewText(
  body: string,
  extension: SupportedExtension
): string {
  if (!body.trim()) return '内容がまだ入力されていません。';
  if (extension === 'json') {
    try {
      const parsed = JSON.parse(body);
      if (typeof parsed === 'object' && parsed !== null) {
        if (typeof parsed.summary === 'string' && parsed.summary.trim()) {
          return parsed.summary.trim();
        }
        if (typeof parsed.content === 'string' && parsed.content.trim()) {
          return parsed.content.trim().slice(0, 140);
        }
      }
    } catch {
      // Fallback to plain line scan
    }
  }

  if (extension === 'html' || looksLikeHtmlContent(body)) {
    if (isAiSearchArchiveHtml(body)) {
      return extractAiSearchArchivePreviewText(body);
    }
    const plain = extractHtmlSummaryText(body);
    return plain || 'HTMLドキュメント';
  }

  const bounded = body.length > 16384 ? body.slice(0, 16384) : body;
  const lines = bounded
    .split(/\r?\n/)
    .map((line) =>
      line
        .replace(/^#{1,6}\s+/, '')
        .replace(/^[-*]\s+\[[ xX]\]\s+/, '')
        .replace(/^[-*]\s+/, '')
        .replace(/!\[.*?\]\(.*?\)/g, '[メディア]')
        .replace(/`{1,3}/g, '')
        .trim()
    )
    .filter((line) => line.length > 0 && line !== '---');

  return lines.slice(0, 2).join(' ') || '内容がまだ入力されていません。';
}

export function parseFileContent(
  fileName: string,
  rawContent: string,
  lastModified: number
): Omit<WorkspaceItem, 'id' | 'categoryName'> {
  const extension = getExtension(fileName) ?? 'md';
  const fallbackTitle = stripExtension(fileName);
  let title = fallbackTitle;
  let status: ItemStatus = '未着手';
  let body = rawContent;
  let updatedAt = lastModified || Date.now();

  if (extension === 'md') {
    const fmMatch = rawContent.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
    if (fmMatch) {
      const frontmatter = fmMatch[1];
      body = fmMatch[2].replace(/^\r?\n/, '');
      const titleMatch = frontmatter.match(/^title:\s*(.+)$/m);
      const statusMatch = frontmatter.match(/^status:\s*(.+)$/m);
      const updatedMatch = frontmatter.match(/^updated:\s*(.+)$/m);
      if (titleMatch) {
        title = titleMatch[1].trim().replace(/^['"]|['"]$/g, '') || fallbackTitle;
      }
      if (statusMatch) {
        status = normalizeStatus(statusMatch[1]);
      }
      if (updatedMatch) {
        const parsedDate = Date.parse(updatedMatch[1].trim().replace(/^['"]|['"]$/g, ''));
        if (!Number.isNaN(parsedDate)) {
          updatedAt = parsedDate;
        }
      }
    } else {
      const h1Match = rawContent.match(/^#\s+(.+)$/m);
      if (h1Match) {
        title = h1Match[1].trim();
      }
    }
  } else if (extension === 'json') {
    try {
      const parsed = JSON.parse(rawContent);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        if (typeof parsed.title === 'string' && parsed.title.trim()) {
          title = parsed.title.trim();
        }
        if (typeof parsed.status === 'string') {
          status = normalizeStatus(parsed.status);
        }
        if (typeof parsed.updated === 'string') {
          const parsedDate = Date.parse(parsed.updated);
          if (!Number.isNaN(parsedDate)) {
            updatedAt = parsedDate;
          }
        }
      }
    } catch {
      // Keep raw JSON content editable even if malformed
    }
  } else if (extension === 'txt') {
    const txtHeaderMatch = rawContent.match(
      /^Title:\s*(.+)\r?\nStatus:\s*(.+)\r?\n---\r?\n([\s\S]*)$/
    );
    if (txtHeaderMatch) {
      title = txtHeaderMatch[1].trim() || fallbackTitle;
      status = normalizeStatus(txtHeaderMatch[2]);
      body = txtHeaderMatch[3];
    }
  } else if (extension === 'html') {
    const headSlice = getHtmlHeadSlice(rawContent);
    const titleTagMatch = headSlice.match(/<title\b[^>]*>([\s\S]*?)<\/title\s*>/i);
    if (titleTagMatch) {
      const extracted = titleTagMatch[1]
        .replace(/&lt;/gi, '<')
        .replace(/&gt;/gi, '>')
        .replace(/&quot;/gi, '"')
        .replace(/&#39;/gi, "'")
        .replace(/&amp;/gi, '&')
        .replace(/\s+/g, ' ')
        .trim();
      const cleaned = cleanAiSearchArchiveTitle(extracted);
      if (cleaned) {
        title = cleaned;
      }
    }
  }

  return {
    fileName,
    extension,
    title,
    status,
    body,
    rawContent,
    previewText: extractPreviewText(body, extension),
    updatedAt,
  };
}

export function serializeFileContent(
  extension: SupportedExtension,
  title: string,
  status: ItemStatus,
  body: string,
  updatedAt: number
): string {
  const isoDate = new Date(updatedAt).toISOString();
  const safeTitle = title.replace(/\r?\n/g, ' ').trim() || '無題';

  if (extension === 'md') {
    return `---\ntitle: ${safeTitle}\nstatus: ${status}\nupdated: ${isoDate}\n---\n\n${body}`;
  }

  if (extension === 'html') {
    const headSlice = getHtmlHeadSlice(body);
    if (/<title\b[^>]*>[\s\S]*?<\/title\s*>/i.test(headSlice)) {
      const escapedTitle = safeTitle
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
      const updatedHead = headSlice.replace(
        /(<title\b[^>]*>)[\s\S]*?(<\/title\s*>)/i,
        `$1${escapedTitle}$2`
      );
      return updatedHead + body.slice(headSlice.length);
    }
    return body;
  }

  if (extension === 'json') {
    try {
      const parsed = JSON.parse(body);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        const updatedObj = {
          ...parsed,
          title: safeTitle,
          status,
          updated: isoDate,
        };
        return JSON.stringify(updatedObj, null, 2);
      }
    } catch {
      // Preserve raw content if user is mid-edit with incomplete JSON syntax
      return body;
    }
    return body;
  }

  return `Title: ${safeTitle}\nStatus: ${status}\n---\n${body}`;
}

export function extractMediaReferences(body: string): string[] {
  const refs = new Set<string>();
  const mdImgRegex = /!\[[^\]]*\]\((assets\/[^)\s]+)\)/g;
  let match: RegExpExecArray | null;
  while ((match = mdImgRegex.exec(body)) !== null) {
    refs.add(match[1]);
  }
  const mdLinkRegex = /\[[^\]]*\]\((assets\/[^)\s]+)\)/g;
  while ((match = mdLinkRegex.exec(body)) !== null) {
    refs.add(match[1]);
  }
  return Array.from(refs);
}

export function isVideoPath(pathOrName: string): boolean {
  const clean = pathOrName.split(/[?#]/)[0];
  return /\.(mp4|webm|mov|ogg|m4v)$/i.test(clean);
}

export function isImagePath(pathOrName: string): boolean {
  const clean = pathOrName.split(/[?#]/)[0];
  return /\.(png|jpe?g|gif|webp|svg|bmp|avif)$/i.test(clean);
}

export function extractYouTubeId(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    const host = parsed.hostname.replace(/^www\./, '').toLowerCase();
    let id: string | null = null;
    if (host === 'youtu.be') {
      id = parsed.pathname.split('/').filter(Boolean)[0] ?? null;
    } else if (
      host === 'youtube.com' ||
      host === 'm.youtube.com' ||
      host === 'music.youtube.com' ||
      host === 'youtube-nocookie.com'
    ) {
      if (parsed.pathname === '/watch') {
        id = parsed.searchParams.get('v');
      } else {
        const segs = parsed.pathname.split('/').filter(Boolean);
        if (
          segs.length >= 2 &&
          (segs[0] === 'shorts' || segs[0] === 'embed' || segs[0] === 'live')
        ) {
          id = segs[1];
        }
      }
    }
    if (id && /^[a-zA-Z0-9_-]{11}$/.test(id)) {
      return id;
    }
    return null;
  } catch {
    return null;
  }
}

export interface YouTubeLinkMatch {
  videoId: string;
  url: string;
  startSeconds?: number;
}

export function parseYouTubeStartSeconds(rawUrl: string): number | undefined {
  try {
    const parsed = new URL(rawUrl.trim());
    const rawT =
      parsed.searchParams.get('t') || parsed.searchParams.get('start') || '';
    const trimmed = rawT.trim().toLowerCase();
    if (!trimmed) return undefined;
    if (/^\d+s?$/.test(trimmed)) {
      const sec = parseInt(trimmed, 10);
      return sec > 0 ? sec : undefined;
    }
    const hms = trimmed.match(/^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s?)?$/);
    if (hms && (hms[1] || hms[2] || hms[3])) {
      const sec =
        Number(hms[1] || 0) * 3600 +
        Number(hms[2] || 0) * 60 +
        Number(hms[3] || 0);
      return sec > 0 ? sec : undefined;
    }
    return undefined;
  } catch {
    return undefined;
  }
}

export function parseYouTubeLink(rawUrl: string): YouTubeLinkMatch | null {
  const videoId = extractYouTubeId(rawUrl);
  if (!videoId) return null;
  const trimmed = rawUrl.trim();
  return {
    videoId,
    url: trimmed,
    startSeconds: parseYouTubeStartSeconds(trimmed),
  };
}

export function extractYouTubeLinksFromText(text: string): YouTubeLinkMatch[] {
  if (!text || !/youtu\.be|youtube(?:-nocookie)?\.com/i.test(text)) {
    return [];
  }
  const matches: YouTubeLinkMatch[] = [];
  const seenIds = new Set<string>();
  const urlRegex = /https?:\/\/[^\s<>()[\]"'「」『』【】、。]+/gi;
  let m: RegExpExecArray | null;
  while ((m = urlRegex.exec(text)) !== null) {
    const cleaned = m[0].replace(/[.,;:!?」』】〉》"'`)]+$/, '');
    const parsed = parseYouTubeLink(cleaned);
    if (parsed && !seenIds.has(parsed.videoId)) {
      seenIds.add(parsed.videoId);
      matches.push(parsed);
    }
  }
  return matches;
}

export type StandaloneMediaMatch =
  | { kind: 'youtube'; videoId: string; url: string }
  | { kind: 'video'; url: string }
  | { kind: 'image'; url: string };

export function detectStandaloneMediaUrl(
  line: string
): StandaloneMediaMatch | null {
  const trimmed = line.trim();
  if (!trimmed || /\s/.test(trimmed)) return null;
  if (!/^https?:\/\//i.test(trimmed)) return null;

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return null;
  }

  const ytId = extractYouTubeId(trimmed);
  if (ytId) {
    return { kind: 'youtube', videoId: ytId, url: parsed.toString() };
  }

  if (isVideoPath(parsed.pathname)) {
    return { kind: 'video', url: parsed.toString() };
  }

  if (isImagePath(parsed.pathname)) {
    return { kind: 'image', url: parsed.toString() };
  }

  const formatParam = (
    parsed.searchParams.get('format') ||
    parsed.searchParams.get('ext') ||
    ''
  ).toLowerCase();
  if (/^(png|jpe?g|gif|webp|svg|bmp|avif)$/.test(formatParam)) {
    return { kind: 'image', url: parsed.toString() };
  }
  if (/^(mp4|webm|mov|ogg|m4v)$/.test(formatParam)) {
    return { kind: 'video', url: parsed.toString() };
  }

  return null;
}

const CJK_SENTINEL_CANDIDATES = [
  '\uE000',
  '\uE001',
  '\uE002',
  '\uE003',
  '\uE004',
  '\uF8FF',
];

function classifyMarkdownChar(ch: string | null): 0 | 1 | 2 {
  if (ch === null || /\s/.test(ch)) return 1;
  if (/\p{P}|\p{S}/u.test(ch)) return 2;
  return 0;
}

interface EmphasisToken {
  offset: number;
  len: number;
  remaining: number;
  nativeOpen: boolean;
  nativeClose: boolean;
  canOpen: boolean;
  canClose: boolean;
  usedAsOpener: boolean;
  usedAsCloser: boolean;
}

function collectInsertionsForScope(
  tokens: EmphasisToken[],
  sentinel: string
): Array<{ index: number; text: string }> {
  if (tokens.length < 2) return [];

  for (let i = 0; i < tokens.length; i++) {
    const closer = tokens[i];
    if (!closer.canClose || closer.remaining === 0) continue;

    let j = i - 1;
    while (j >= 0) {
      const opener = tokens[j];
      if (!opener.canOpen || opener.remaining === 0) {
        j--;
        continue;
      }

      if (
        (opener.canClose || closer.canOpen) &&
        closer.len % 3 !== 0 &&
        (opener.len + closer.len) % 3 === 0
      ) {
        j--;
        continue;
      }

      const used = opener.remaining > 1 && closer.remaining > 1 ? 2 : 1;
      opener.remaining -= used;
      closer.remaining -= used;
      opener.usedAsOpener = true;
      closer.usedAsCloser = true;

      for (let k = j + 1; k < i; k++) {
        tokens[k].remaining = 0;
      }

      if (closer.remaining === 0) {
        break;
      }
      if (opener.remaining === 0) {
        j--;
      }
    }
  }

  const insertions: Array<{ index: number; text: string }> = [];
  for (const t of tokens) {
    if (t.usedAsOpener && !t.nativeOpen) {
      insertions.push({ index: t.offset + t.len, text: sentinel });
    }
    if (t.usedAsCloser && !t.nativeClose) {
      insertions.push({ index: t.offset, text: sentinel });
    }
  }
  return insertions;
}

function processParagraphCjkEmphasis(
  paragraph: string,
  sentinel: string
): string {
  if (!paragraph.includes('*')) return paragraph;

  const scopes: EmphasisToken[][] = [[]];
  let currentScope = scopes[0];
  const pushNewScope = () => {
    if (currentScope.length > 0) {
      currentScope = [];
      scopes.push(currentScope);
    }
  };

  let idx = 0;
  const n = paragraph.length;

  while (idx < n) {
    const isLineStart = idx === 0 || paragraph[idx - 1] === '\n';
    if (isLineStart) {
      const lineEnd = paragraph.indexOf('\n', idx);
      const rawLine =
        lineEnd === -1 ? paragraph.slice(idx) : paragraph.slice(idx, lineEnd);
      const cleanLine = rawLine.replace(/\r$/, '');

      // Skip thematic break lines like *** or * * *
      if (/^[ \t]*(?:\*[ \t]*){3,}$/.test(cleanLine)) {
        pushNewScope();
        idx = lineEnd === -1 ? n : lineEnd + 1;
        continue;
      }

      // Isolate headings so emphasis doesn't cross heading boundary
      if (/^[ ]{0,3}#{1,6}(?:[ \t]|$)/.test(cleanLine)) {
        pushNewScope();
      }
    }

    const ch = paragraph[idx];

    // Backslash escape
    if (ch === '\\' && idx + 1 < n) {
      idx += 2;
      continue;
    }

    // Inline code span (`...`, ``...``, etc.)
    if (ch === '`') {
      let tickLen = 1;
      while (idx + tickLen < n && paragraph[idx + tickLen] === '`') {
        tickLen++;
      }
      let search = idx + tickLen;
      let closedAt = -1;
      while (search < n) {
        if (paragraph[search] === '`') {
          let closeLen = 1;
          while (
            search + closeLen < n &&
            paragraph[search + closeLen] === '`'
          ) {
            closeLen++;
          }
          if (closeLen === tickLen) {
            closedAt = search + closeLen;
            break;
          }
          search += closeLen;
        } else {
          search++;
        }
      }
      if (closedAt !== -1) {
        idx = closedAt;
        continue;
      }
      idx += tickLen;
      continue;
    }

    // Skip link/image URL destination: ](...)
    if (ch === ']' && paragraph[idx + 1] === '(') {
      let scan = idx + 2;
      let depth = 1;
      let valid = false;
      while (scan < n) {
        const c = paragraph[scan];
        if (c === '\\' && scan + 1 < n) {
          scan += 2;
          continue;
        }
        if (c === '(') depth++;
        else if (c === ')') {
          depth--;
          if (depth === 0) {
            valid = true;
            scan++;
            break;
          }
        } else if (c === '\n') {
          break;
        }
        scan++;
      }
      if (valid) {
        idx = scan;
        continue;
      }
    }

    // Skip autolinks like <https://...>
    if (
      ch === '<' &&
      /^<(?:https?:\/\/|mailto:)[^\s<>]+>/i.test(paragraph.slice(idx))
    ) {
      const endAngle = paragraph.indexOf('>', idx);
      if (endAngle !== -1) {
        idx = endAngle + 1;
        continue;
      }
    }

    // Skip bare URLs so asterisks inside URLs are untouched
    if (
      (ch === 'h' || ch === 'H') &&
      /^https?:\/\/[^\s<>()]+/i.test(paragraph.slice(idx))
    ) {
      const urlMatch = paragraph.slice(idx).match(/^https?:\/\/[^\s<>()]+/i);
      if (urlMatch) {
        idx += urlMatch[0].length;
        continue;
      }
    }

    // Isolate GFM table cells on pipe-delimited lines
    if (ch === '|') {
      pushNewScope();
      idx++;
      continue;
    }

    // Isolate heading boundary at newline
    if (ch === '\n') {
      const prevNl = paragraph.lastIndexOf('\n', idx - 1);
      const prevLine = paragraph.slice(prevNl + 1, idx).replace(/\r$/, '');
      if (/^[ ]{0,3}#{1,6}(?:[ \t]|$)/.test(prevLine)) {
        pushNewScope();
      }
      idx++;
      continue;
    }

    // Collect asterisk delimiter run
    if (ch === '*') {
      let len = 1;
      while (idx + len < n && paragraph[idx + len] === '*') {
        len++;
      }

      const prevChar = idx > 0 ? paragraph[idx - 1] : null;
      const nextChar = idx + len < n ? paragraph[idx + len] : null;
      const before = classifyMarkdownChar(prevChar);
      const after = classifyMarkdownChar(nextChar);

      const nativeOpen = after === 0 || (after === 2 && before !== 0);
      const nativeClose = before === 0 || (before === 2 && after !== 0);
      const canOpen = nativeOpen || (before === 0 && after === 2);
      const canClose = nativeClose || (before === 2 && after === 0);

      if (canOpen || canClose) {
        currentScope.push({
          offset: idx,
          len,
          remaining: len,
          nativeOpen,
          nativeClose,
          canOpen,
          canClose,
          usedAsOpener: false,
          usedAsCloser: false,
        });
      }

      idx += len;
      continue;
    }

    idx++;
  }

  const allInsertions: Array<{ index: number; text: string }> = [];
  for (const scope of scopes) {
    allInsertions.push(...collectInsertionsForScope(scope, sentinel));
  }

  if (allInsertions.length === 0) return paragraph;

  allInsertions.sort((a, b) => a.index - b.index);
  let out = '';
  let cursor = 0;
  for (const ins of allInsertions) {
    if (ins.index > cursor) {
      out += paragraph.slice(cursor, ins.index);
    }
    out += ins.text;
    cursor = ins.index;
  }
  if (cursor < n) {
    out += paragraph.slice(cursor);
  }
  return out;
}

export function preprocessCjkEmphasis(markdown: string): {
  text: string;
  sentinel: string | null;
} {
  if (!markdown || !markdown.includes('*')) {
    return { text: markdown, sentinel: null };
  }

  const sentinel =
    CJK_SENTINEL_CANDIDATES.find((c) => !markdown.includes(c)) ?? null;
  if (!sentinel) {
    return { text: markdown, sentinel: null };
  }

  const lines = markdown.split('\n');
  const outLines: string[] = [];
  let paragraphLines: string[] = [];
  let fenceChar: '`' | '~' | null = null;
  let fenceLen = 0;
  let changed = false;

  const flushParagraph = () => {
    if (paragraphLines.length === 0) return;
    const raw = paragraphLines.join('\n');
    const processed = processParagraphCjkEmphasis(raw, sentinel);
    if (processed !== raw) changed = true;
    outLines.push(processed);
    paragraphLines = [];
  };

  for (const line of lines) {
    const cleanLine = line.replace(/\r$/, '');

    if (fenceChar) {
      outLines.push(line);
      const closeMatch = cleanLine.match(/^[ ]{0,3}(`{3,}|~{3,})[ \t]*$/);
      if (
        closeMatch &&
        closeMatch[1][0] === fenceChar &&
        closeMatch[1].length >= fenceLen
      ) {
        fenceChar = null;
        fenceLen = 0;
      }
      continue;
    }

    const openMatch = cleanLine.match(/^[ ]{0,3}(`{3,}|~{3,})(.*)$/);
    if (openMatch) {
      const marker = openMatch[1];
      const info = openMatch[2];
      const ch = marker[0] as '`' | '~';
      if (!(ch === '`' && info.includes('`'))) {
        flushParagraph();
        fenceChar = ch;
        fenceLen = marker.length;
        outLines.push(line);
        continue;
      }
    }

    if (!cleanLine.trim()) {
      flushParagraph();
      outLines.push(line);
      continue;
    }

    paragraphLines.push(line);
  }

  flushParagraph();

  if (!changed) {
    return { text: markdown, sentinel: null };
  }
  return { text: outLines.join('\n'), sentinel };
}

const PLACEHOLDER_TITLES_LOWER = new Set([
  '新規アイデア',
  '新規ファイル',
  '無題',
  'new idea',
  'new file',
  'untitled',
]);

export function isPlaceholderTitle(title: string): boolean {
  const normalized = title.trim().replace(/\s+/g, ' ').toLowerCase();
  if (!normalized) return true;
  return PLACEHOLDER_TITLES_LOWER.has(normalized);
}

export function isSingleH1LineWithoutNewline(body: string): boolean {
  if (!body || body.includes('\n') || body.includes('\r')) return false;
  return /^#\s+/.test(body.trimStart());
}

function cleanAutoTitleCandidate(raw: string, maxLen = 80): string {
  const cleaned = raw
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/\s+#+\s*$/, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return '';
  if (cleaned.length <= maxLen) return cleaned;
  return cleaned.slice(0, maxLen).trim();
}

export function extractAutoTitleFromBody(
  body: string,
  extension: SupportedExtension
): string | null {
  if (!body || !body.trim()) return null;

  if (extension === 'html' || looksLikeHtmlContent(body)) {
    const headSlice = getHtmlHeadSlice(body);
    const titleTagMatch = headSlice.match(/<title\b[^>]*>([\s\S]*?)<\/title\s*>/i);
    if (titleTagMatch) {
      const extracted = decodeBasicHtmlEntities(titleTagMatch[1])
        .replace(/\s+/g, ' ')
        .trim();
      const cleaned = cleanAiSearchArchiveTitle(extracted);
      if (cleaned && !isPlaceholderTitle(cleaned)) {
        return cleaned.slice(0, 80).trim();
      }
    }
    const hMatch = body
      .slice(0, 131072)
      .match(/<h[12]\b[^>]*>([\s\S]*?)<\/h[12]\s*>/i);
    if (hMatch) {
      const stripped = decodeBasicHtmlEntities(
        hMatch[1].replace(/<[^>]+>/g, ' ')
      )
        .replace(/\s+/g, ' ')
        .trim();
      if (
        stripped &&
        !isPlaceholderTitle(stripped) &&
        /[\p{L}\p{N}]/u.test(stripped)
      ) {
        return stripped.slice(0, 80).trim();
      }
    }
    const summary = extractHtmlSummaryText(body);
    if (
      summary &&
      summary !== 'HTMLドキュメント' &&
      !isPlaceholderTitle(summary) &&
      /[\p{L}\p{N}]/u.test(summary)
    ) {
      return summary.slice(0, 60).trim();
    }
    return null;
  }

  if (extension === 'json') {
    try {
      const parsed = JSON.parse(body);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        if (typeof parsed.title === 'string') {
          const t = parsed.title.trim();
          if (t && !isPlaceholderTitle(t)) {
            return t.slice(0, 80).trim();
          }
        }
      }
    } catch {
      return null;
    }
    return null;
  }

  const fmMatch = body.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  let contentToScan = body;
  if (fmMatch) {
    const fmTitleMatch = fmMatch[1].match(/^title:\s*(.+)$/m);
    if (fmTitleMatch) {
      const fmTitle = fmTitleMatch[1]
        .trim()
        .replace(/^['"]|['"]$/g, '')
        .trim();
      if (fmTitle && !isPlaceholderTitle(fmTitle)) {
        return fmTitle.slice(0, 80).trim();
      }
    }
    contentToScan = fmMatch[2];
  }

  const txtHeaderMatch = contentToScan.match(
    /^Title:\s*(.+)\r?\nStatus:\s*(.+)\r?\n---\r?\n([\s\S]*)$/
  );
  if (txtHeaderMatch) {
    const headerTitle = txtHeaderMatch[1].trim();
    if (headerTitle && !isPlaceholderTitle(headerTitle)) {
      return headerTitle.slice(0, 80).trim();
    }
    contentToScan = txtHeaderMatch[3];
  }

  const lines = contentToScan.split(/\r?\n/);
  let fenceChar: '`' | '~' | null = null;
  let fenceLen = 0;
  let firstH1: string | null = null;
  let firstSubHeading: string | null = null;
  let firstPlainLine: string | null = null;

  for (const rawLine of lines) {
    const line = rawLine.replace(/\r$/, '');
    const trimmed = line.trim();

    if (fenceChar) {
      const closeMatch = line.match(/^[ ]{0,3}(`{3,}|~{3,})[ \t]*$/);
      if (
        closeMatch &&
        closeMatch[1][0] === fenceChar &&
        closeMatch[1].length >= fenceLen
      ) {
        fenceChar = null;
        fenceLen = 0;
      }
      continue;
    }

    const openMatch = line.match(/^[ ]{0,3}(`{3,}|~{3,})(.*)$/);
    if (openMatch) {
      const marker = openMatch[1];
      const info = openMatch[2];
      const ch = marker[0] as '`' | '~';
      if (!(ch === '`' && info.includes('`'))) {
        fenceChar = ch;
        fenceLen = marker.length;
        continue;
      }
    }

    if (!trimmed || /^[-=*_]{3,}$/.test(trimmed)) continue;

    const headingMatch = trimmed.match(/^(#{1,6})\s+(.+)$/);
    if (headingMatch) {
      const level = headingMatch[1].length;
      const candidate = cleanAutoTitleCandidate(headingMatch[2], 80);
      if (
        candidate &&
        !isPlaceholderTitle(candidate) &&
        /[\p{L}\p{N}]/u.test(candidate)
      ) {
        if (level === 1 && !firstH1) {
          firstH1 = candidate;
          break;
        }
        if (level >= 2 && !firstSubHeading) {
          firstSubHeading = candidate;
        }
      }
      continue;
    }

    if (/^!\[[^\]]*\]\([^)]*\)$/.test(trimmed)) {
      continue;
    }

    if (!firstPlainLine) {
      const strippedLine = trimmed
        .replace(/^>\s*/, '')
        .replace(/^[-*+]\s+\[[ xX]\]\s*/, '')
        .replace(/^[-*+]\s+/, '')
        .replace(/^\d+[.)]\s+/, '');
      const candidate = cleanAutoTitleCandidate(strippedLine, 60);
      if (
        candidate &&
        !isPlaceholderTitle(candidate) &&
        /[\p{L}\p{N}]/u.test(candidate)
      ) {
        firstPlainLine = candidate;
      }
    }
  }

  return firstH1 || firstSubHeading || firstPlainLine || null;
}

export function resolveUniqueNewFileName(
  desiredTitle: string,
  ext: SupportedExtension,
  existingNamesLower: Set<string>
): string {
  const desired =
    ext === 'html'
      ? sanitizeHtmlFileName(desiredTitle)
      : sanitizeFileName(desiredTitle, ext);
  if (!existingNamesLower.has(desired.toLowerCase())) {
    return desired;
  }
  const base = stripExtension(desired);
  const extSuffix = desired.slice(base.length) || `.${ext}`;
  let idx = 2;
  while (existingNamesLower.has(`${base}_${idx}${extSuffix}`.toLowerCase())) {
    idx += 1;
  }
  return `${base}_${idx}${extSuffix}`;
}


