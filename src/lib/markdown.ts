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

export function hasHtmlTitleTag(rawHtml: string): boolean {
  return /<title\b[^>]*>[\s\S]*?<\/title\s*>/i.test(rawHtml);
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

export function looksLikeHtmlContent(text: string): boolean {
  const withoutCode = text
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`[^`\n]*`/g, ' ')
    .trim();
  if (!withoutCode || !withoutCode.includes('<')) return false;

  if (/^\s*<!doctype\s+html/i.test(withoutCode)) return true;
  if (/<\s*(html|head|body|style)\b[^>]*>/i.test(withoutCode)) return true;

  const pairedHtmlTagRegex =
    /<\s*(div|p|span|section|article|main|header|footer|nav|aside|h[1-6]|ul|ol|li|table|thead|tbody|tfoot|tr|th|td|blockquote|pre|code|figure|figcaption|a|strong|em|b|i|u|s|small|mark|dl|dt|dd|form|fieldset|legend|label|button|select|option|textarea|details|summary|svg)\b[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/i;
  if (pairedHtmlTagRegex.test(withoutCode)) return true;

  if (/<\s*img\b[^>]*\bsrc\s*=/i.test(withoutCode)) return true;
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

function stripHtmlForSummary(rawHtml: string): string {
  return rawHtml
    .replace(/<script\b[^>]*>[\s\S]*?<\/script\s*>/gi, ' ')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style\s*>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/[ \t]{2,}/g, ' ');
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
    const plain = stripHtmlForSummary(body)
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l.length > 0)
      .slice(0, 2)
      .join(' ');
    return plain || 'HTMLドキュメント';
  }

  const lines = body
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
    const titleTagMatch = rawContent.match(/<title\b[^>]*>([\s\S]*?)<\/title\s*>/i);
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
    if (hasHtmlTitleTag(body)) {
      const escapedTitle = safeTitle
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
      return body.replace(
        /(<title\b[^>]*>)[\s\S]*?(<\/title\s*>)/i,
        `$1${escapedTitle}$2`
      );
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
