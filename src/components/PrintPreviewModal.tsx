import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  Columns2,
  Eye,
  FileCode2,
  FileText,
  Maximize2,
  Printer,
  RotateCcw,
  Square,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { SupportedExtension, VisualTextMark } from '../types/workspace';
import { kvGet, kvSet, STORAGE_KEYS } from '../lib/kvStore';
import {
  buildRichPrintBlocks,
  extractMediaPathsFromContent,
  MediaSize,
  paginateRichBlocksToColumns,
  RICH_CONTENT_CSS,
} from '../lib/printRichRenderer';

export type PrintContentMode = 'rich' | 'raw';

export interface PrintPreviewModalProps {
  isOpen: boolean;
  onClose: () => void;
  text: string;
  documentTitle: string;
  defaultFontFamily: string;
  setStatusText?: (msg: string) => void;
  extension?: SupportedExtension;
  visualMarks?: VisualTextMark[];
  initialContentMode?: PrintContentMode;
  mediaUrlMap?: Record<string, string>;
}

export type PrintOrientation = 'portrait' | 'landscape';
export type PrintFontWeight = '400' | '500' | '700';

export interface PrintSettings {
  orientation: PrintOrientation;
  marginMm: number;
  columns: 1 | 2;
  fontSizePt: number;
  lineHeight: number;
  fontWeight: PrintFontWeight;
  fontFamily: string;
  showHeader: boolean;
  showPageNumbers: boolean;
  showFrame: boolean;
  showGuides: boolean;
}

export const PRINT_FONT_OPTIONS = [
  {
    label: 'MEIRYO (ゴシック)',
    value: "'Meiryo', 'メイリオ', 'Yu Gothic UI', sans-serif",
  },
  {
    label: 'YU GOTHIC (游ゴシック)',
    value: "'Yu Gothic', '游ゴシック', 'Hiragino Kaku Gothic ProN', sans-serif",
  },
  {
    label: 'YU MINCHO (游明朝)',
    value: "'Yu Mincho', '游明朝', 'Noto Serif JP', serif",
  },
  {
    label: 'MS GOTHIC (等幅ゴシック)',
    value: "'MS Gothic', 'ＭＳ ゴシック', monospace",
  },
  {
    label: 'CONSOLAS (等幅英字)',
    value: "'Consolas', 'IBM Plex Mono', monospace",
  },
] as const;

const MM_TO_PX = 96 / 25.4;
const HEADER_HEIGHT_MM = 9.5;
const FOOTER_HEIGHT_MM = 6.5;
const FRAME_PADDING_MM = 4;
const COLUMN_GAP_MM = 8;
const MAX_PRINT_PAGES = 50;

const DEFAULT_SETTINGS: PrintSettings = {
  orientation: 'portrait',
  marginMm: 15,
  columns: 1,
  fontSizePt: 10.5,
  lineHeight: 1.55,
  fontWeight: '400',
  fontFamily: PRINT_FONT_OPTIONS[0].value,
  showHeader: true,
  showPageNumbers: true,
  showFrame: false,
  showGuides: true,
};

function clamp(val: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, val));
}

function resolveInitialFontFamily(defaultFontFamily: string): string {
  if (!defaultFontFamily) return PRINT_FONT_OPTIONS[0].value;
  const exact = PRINT_FONT_OPTIONS.find((opt) => opt.value === defaultFontFamily);
  if (exact) return exact.value;
  const lower = defaultFontFamily.toLowerCase();
  if (lower.includes('mincho') || lower.includes('serif')) {
    return PRINT_FONT_OPTIONS[2].value;
  }
  if (
    lower.includes('consolas') ||
    lower.includes('ibm plex mono') ||
    lower === 'mono'
  ) {
    return PRINT_FONT_OPTIONS[4].value;
  }
  if (lower.includes('ms gothic')) {
    return PRINT_FONT_OPTIONS[3].value;
  }
  if (
    lower.includes('yu gothic') ||
    lower.includes('gothic') ||
    lower === 'sans'
  ) {
    return PRINT_FONT_OPTIONS[1].value;
  }
  return PRINT_FONT_OPTIONS[0].value;
}

function sanitizeLoadedSettings(
  raw: unknown,
  fallbackFontFamily: string
): PrintSettings {
  if (!raw || typeof raw !== 'object') {
    return {
      ...DEFAULT_SETTINGS,
      fontFamily: resolveInitialFontFamily(fallbackFontFamily),
    };
  }
  const obj = raw as Partial<PrintSettings>;
  const validFonts = new Set<string>(PRINT_FONT_OPTIONS.map((o) => o.value));
  const orientation: PrintOrientation =
    obj.orientation === 'landscape' ? 'landscape' : 'portrait';
  const columns: 1 | 2 = obj.columns === 2 ? 2 : 1;
  const fontWeight: PrintFontWeight =
    obj.fontWeight === '500' || obj.fontWeight === '700'
      ? obj.fontWeight
      : '400';

  return {
    orientation,
    marginMm:
      typeof obj.marginMm === 'number' && Number.isFinite(obj.marginMm)
        ? Math.round(clamp(obj.marginMm, 5, 30))
        : DEFAULT_SETTINGS.marginMm,
    columns,
    fontSizePt:
      typeof obj.fontSizePt === 'number' && Number.isFinite(obj.fontSizePt)
        ? Math.round(clamp(obj.fontSizePt, 5.5, 22) * 4) / 4
        : DEFAULT_SETTINGS.fontSizePt,
    lineHeight:
      typeof obj.lineHeight === 'number' && Number.isFinite(obj.lineHeight)
        ? Math.round(clamp(obj.lineHeight, 1.05, 2.4) * 20) / 20
        : DEFAULT_SETTINGS.lineHeight,
    fontWeight,
    fontFamily:
      typeof obj.fontFamily === 'string' && validFonts.has(obj.fontFamily)
        ? obj.fontFamily
        : resolveInitialFontFamily(fallbackFontFamily),
    showHeader:
      typeof obj.showHeader === 'boolean'
        ? obj.showHeader
        : DEFAULT_SETTINGS.showHeader,
    showPageNumbers:
      typeof obj.showPageNumbers === 'boolean'
        ? obj.showPageNumbers
        : DEFAULT_SETTINGS.showPageNumbers,
    showFrame:
      typeof obj.showFrame === 'boolean'
        ? obj.showFrame
        : DEFAULT_SETTINGS.showFrame,
    showGuides:
      typeof obj.showGuides === 'boolean'
        ? obj.showGuides
        : DEFAULT_SETTINGS.showGuides,
  };
}

function loadPrintSettings(defaultFontFamily: string): PrintSettings {
  try {
    const raw = kvGet(STORAGE_KEYS.PRINT_SETTINGS);
    if (!raw) {
      return {
        ...DEFAULT_SETTINGS,
        fontFamily: resolveInitialFontFamily(defaultFontFamily),
      };
    }
    return sanitizeLoadedSettings(JSON.parse(raw), defaultFontFamily);
  } catch {
    return {
      ...DEFAULT_SETTINGS,
      fontFamily: resolveInitialFontFamily(defaultFontFamily),
    };
  }
}

interface ColumnGeometry {
  sheetWidthMm: number;
  sheetHeightMm: number;
  sheetWidthPx: number;
  sheetHeightPx: number;
  colWidthMm: number;
  colWidthPx: number;
  colHeightPx: number;
}

function getColumnGeometryPx(
  settings: Pick<
    PrintSettings,
    'orientation' | 'marginMm' | 'columns' | 'showHeader' | 'showFrame'
  >,
  includeFooter: boolean
): ColumnGeometry {
  const sheetWidthMm = settings.orientation === 'portrait' ? 210 : 297;
  const sheetHeightMm = settings.orientation === 'portrait' ? 297 : 210;
  const frameInsetMm = settings.showFrame ? FRAME_PADDING_MM * 2 + 0.7 : 0;
  const headerMm = settings.showHeader ? HEADER_HEIGHT_MM + 3 : 0;
  const footerMm = includeFooter ? FOOTER_HEIGHT_MM : 0;

  const innerWidthMm = Math.max(
    40,
    sheetWidthMm - settings.marginMm * 2 - frameInsetMm
  );
  const innerHeightMm = Math.max(
    40,
    sheetHeightMm - settings.marginMm * 2 - frameInsetMm - headerMm - footerMm
  );
  const colWidthMm =
    settings.columns === 2
      ? (innerWidthMm - COLUMN_GAP_MM) / 2
      : innerWidthMm;

  return {
    sheetWidthMm,
    sheetHeightMm,
    sheetWidthPx: sheetWidthMm * MM_TO_PX,
    sheetHeightPx: sheetHeightMm * MM_TO_PX,
    colWidthMm,
    colWidthPx: colWidthMm * MM_TO_PX,
    colHeightPx: innerHeightMm * MM_TO_PX,
  };
}

interface PaginationResult {
  chunks: string[];
  exceededLimit: boolean;
}

function paginateTextToColumns(
  text: string,
  params: {
    colWidthPx: number;
    colHeightPx: number;
    fontFamily: string;
    fontSizePt: number;
    lineHeight: number;
    fontWeight: PrintFontWeight;
    maxColumns?: number;
  }
): PaginationResult {
  const normalized = text.replace(/\r\n/g, '\n');
  if (normalized.length === 0) {
    return { chunks: [''], exceededLimit: false };
  }

  const maxColumns = params.maxColumns ?? MAX_PRINT_PAGES * 2;
  const safeHeightPx = Math.max(16, params.colHeightPx - 6);

  const probe = document.createElement('div');
  probe.style.position = 'fixed';
  probe.style.left = '-99999px';
  probe.style.top = '0';
  probe.style.visibility = 'hidden';
  probe.style.pointerEvents = 'none';
  probe.style.boxSizing = 'border-box';
  probe.style.width = `${params.colWidthPx}px`;
  probe.style.fontFamily = params.fontFamily;
  probe.style.fontSize = `${params.fontSizePt}pt`;
  probe.style.lineHeight = String(params.lineHeight);
  probe.style.fontWeight = params.fontWeight;
  probe.style.whiteSpace = 'pre-wrap';
  probe.style.wordBreak = 'break-word';
  probe.style.overflowWrap = 'anywhere';
  probe.style.margin = '0';
  probe.style.padding = '0';
  probe.style.border = '0';
  document.body.appendChild(probe);

  const chunks: string[] = [];
  let exceededLimit = false;
  let cursor = 0;

  try {
    while (cursor < normalized.length) {
      if (chunks.length >= maxColumns) {
        exceededLimit = true;
        break;
      }

      const remaining = normalized.slice(cursor);
      probe.textContent = remaining;
      if (probe.getBoundingClientRect().height <= safeHeightPx) {
        chunks.push(remaining);
        cursor = normalized.length;
        break;
      }

      let low = 1;
      let high = remaining.length;
      let best = 1;

      while (low <= high) {
        const mid = (low + high) >> 1;
        probe.textContent = remaining.slice(0, mid);
        const h = probe.getBoundingClientRect().height;
        if (h <= safeHeightPx) {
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
      if (advance <= 0) {
        advance = 1;
      }

      chunks.push(sliceText);
      cursor += advance;
    }
  } finally {
    probe.remove();
  }

  if (chunks.length === 0) {
    chunks.push('');
  }

  return { chunks, exceededLimit };
}

function groupColumnsIntoPages(chunks: string[], columns: 1 | 2): string[][] {
  if (columns === 1) {
    return chunks.map((chunk) => [chunk]);
  }
  const pages: string[][] = [];
  for (let i = 0; i < chunks.length; i += 2) {
    pages.push([chunks[i] ?? '', chunks[i + 1] ?? '']);
  }
  return pages.length > 0 ? pages : [['', '']];
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatPt(pt: number): string {
  return pt.toFixed(2).replace(/\.?0+$/, '');
}

function formatDateToday(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}/${m}/${d}`;
}

export const PrintPreviewModal: React.FC<PrintPreviewModalProps> = ({
  isOpen,
  onClose,
  text,
  documentTitle,
  defaultFontFamily,
  setStatusText,
  extension = 'md',
  visualMarks = [],
  initialContentMode = 'rich',
  mediaUrlMap = {},
}) => {
  const [settings, setSettings] = useState<PrintSettings>(() =>
    loadPrintSettings(defaultFontFamily)
  );
  const [contentMode, setContentMode] = useState<PrintContentMode>(
    initialContentMode
  );
  const [headerTitle, setHeaderTitle] = useState<string>(
    () => documentTitle || 'SOLID STOCK DOCUMENT'
  );
  const [zoomMode, setZoomMode] = useState<'auto' | number>('auto');
  const [autoScale, setAutoScale] = useState<number>(0.75);
  const [fitNotice, setFitNotice] = useState<string | null>(null);
  const [pages, setPages] = useState<string[][]>([['']]);
  const [exceededLimit, setExceededLimit] = useState<boolean>(false);
  const [mediaSizeMap, setMediaSizeMap] = useState<Record<string, MediaSize>>(
    {}
  );

  const previewStageRef = useRef<HTMLDivElement | null>(null);

  // Sync default title and initial content mode when modal opens
  useEffect(() => {
    if (isOpen) {
      setHeaderTitle(documentTitle || 'SOLID STOCK DOCUMENT');
      setContentMode(initialContentMode);
      setFitNotice(null);
    }
  }, [isOpen, documentTitle, initialContentMode]);

  // Preload natural image dimensions so rich pagination reserves exact image heights
  useEffect(() => {
    if (!isOpen || contentMode !== 'rich') return;
    const rawPaths = extractMediaPathsFromContent(text);
    const urlsToMeasure = new Set<string>();

    for (const p of rawPaths) {
      const normalized = p.replace(/^\.\//, '');
      const resolved =
        mediaUrlMap[p] ||
        mediaUrlMap[normalized] ||
        (p.startsWith('http://') || p.startsWith('https://') || p.startsWith('data:')
          ? p
          : '');
      if (resolved && !mediaSizeMap[resolved]) {
        urlsToMeasure.add(resolved);
      }
    }

    if (urlsToMeasure.size === 0) return;

    let cancelled = false;
    urlsToMeasure.forEach((url) => {
      const img = new Image();
      img.referrerPolicy = 'no-referrer';
      img.onload = () => {
        if (cancelled || !img.naturalWidth || !img.naturalHeight) return;
        setMediaSizeMap((prev) => {
          if (
            prev[url]?.width === img.naturalWidth &&
            prev[url]?.height === img.naturalHeight
          ) {
            return prev;
          }
          return {
            ...prev,
            [url]: { width: img.naturalWidth, height: img.naturalHeight },
          };
        });
      };
      img.src = url;
    });

    return () => {
      cancelled = true;
    };
  }, [isOpen, contentMode, text, mediaUrlMap, mediaSizeMap]);

  // Persist print settings on every change
  const updateSettings = useCallback((patch: Partial<PrintSettings>) => {
    setSettings((prev) => {
      const next = { ...prev, ...patch };
      kvSet(STORAGE_KEYS.PRINT_SETTINGS, JSON.stringify(next));
      return next;
    });
  }, []);

  // Esc key to close modal
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown, { capture: true });
    return () =>
      window.removeEventListener('keydown', handleKeyDown, { capture: true });
  }, [isOpen, onClose]);

  const baseGeometry = useMemo(
    () => getColumnGeometryPx(settings, false),
    [settings]
  );

  // Observe preview stage size for AUTO zoom calculation
  useEffect(() => {
    if (!isOpen) return;
    const el = previewStageRef.current;
    if (!el) return;

    const recalcScale = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const availW = Math.max(120, rect.width - 64);
      const availH = Math.max(120, rect.height - 88);
      const nextScale = clamp(
        Math.min(
          availW / baseGeometry.sheetWidthPx,
          availH / baseGeometry.sheetHeightPx
        ),
        0.25,
        1.05
      );
      setAutoScale(nextScale);
    };

    recalcScale();
    const ro = new ResizeObserver(recalcScale);
    ro.observe(el);
    return () => ro.disconnect();
  }, [isOpen, baseGeometry.sheetWidthPx, baseGeometry.sheetHeightPx]);

  // Helper to paginate current content under given geometry & typography
  const runPagination = useCallback(
    (params: {
      includeFooter: boolean;
      fontSizePt: number;
      lineHeight: number;
      maxColumns: number;
    }): PaginationResult => {
      const geom = getColumnGeometryPx(settings, params.includeFooter);

      if (contentMode === 'raw') {
        return paginateTextToColumns(text, {
          colWidthPx: geom.colWidthPx,
          colHeightPx: geom.colHeightPx,
          fontFamily: settings.fontFamily,
          fontSizePt: params.fontSizePt,
          lineHeight: params.lineHeight,
          fontWeight: settings.fontWeight,
          maxColumns: params.maxColumns,
        });
      }

      const maxMediaHeightPx = Math.max(64, geom.colHeightPx - 44);
      const { blocks } = buildRichPrintBlocks({
        content: text,
        extension,
        visualMarks,
        mediaUrlMap,
        mediaSizeMap,
        maxMediaHeightPx,
      });

      return paginateRichBlocksToColumns(blocks, {
        colWidthPx: geom.colWidthPx,
        colHeightPx: geom.colHeightPx,
        fontFamily: settings.fontFamily,
        fontSizePt: params.fontSizePt,
        lineHeight: params.lineHeight,
        fontWeight: settings.fontWeight,
        maxColumns: params.maxColumns,
      });
    },
    [
      contentMode,
      extension,
      mediaSizeMap,
      mediaUrlMap,
      settings,
      text,
      visualMarks,
    ]
  );

  // Two-pass pagination: pass 1 without footer, pass 2 with footer if multi-page & footer enabled
  useLayoutEffect(() => {
    if (!isOpen) return;

    const maxCols = MAX_PRINT_PAGES * settings.columns;
    const res1 = runPagination({
      includeFooter: false,
      fontSizePt: settings.fontSizePt,
      lineHeight: settings.lineHeight,
      maxColumns: maxCols,
    });

    const pageCount1 = Math.max(
      1,
      Math.ceil(res1.chunks.length / settings.columns)
    );

    if (pageCount1 > 1 && settings.showPageNumbers) {
      const res2 = runPagination({
        includeFooter: true,
        fontSizePt: settings.fontSizePt,
        lineHeight: settings.lineHeight,
        maxColumns: maxCols,
      });
      setPages(groupColumnsIntoPages(res2.chunks, settings.columns));
      setExceededLimit(res2.exceededLimit);
    } else {
      setPages(groupColumnsIntoPages(res1.chunks, settings.columns));
      setExceededLimit(res1.exceededLimit);
    }
  }, [isOpen, settings, runPagination]);

  const handleAutoFitPages = (targetPages: number) => {
    const maxCols = targetPages * settings.columns;
    const includeFooter = targetPages > 1 && settings.showPageNumbers;

    const testFit = (pt: number, lh: number) => {
      const res = runPagination({
        includeFooter,
        fontSizePt: pt,
        lineHeight: lh,
        maxColumns: maxCols,
      });
      const fits = !res.exceededLimit && res.chunks.length <= maxCols;
      const actualPages = Math.max(
        1,
        Math.ceil(res.chunks.length / settings.columns)
      );
      return { fits, actualPages };
    };

    const searchMaxPt = (
      minPt: number,
      maxPt: number,
      lh: number
    ): { pt: number; actualPages: number } | null => {
      let low = Math.round(minPt * 4);
      let high = Math.round(maxPt * 4);
      let bestStep: number | null = null;
      let bestActualPages = targetPages;

      for (let iter = 0; iter < 12 && low <= high; iter++) {
        const mid = (low + high) >> 1;
        const pt = mid * 0.25;
        const result = testFit(pt, lh);
        if (result.fits) {
          bestStep = mid;
          bestActualPages = result.actualPages;
          low = mid + 1;
        } else {
          high = mid - 1;
        }
      }

      if (bestStep === null) return null;
      return { pt: bestStep * 0.25, actualPages: bestActualPages };
    };

    // Stage 1: Keep current lineHeight, maximize fontSizePt in 6.0..16.0pt
    const stage1 = searchMaxPt(6.0, 16.0, settings.lineHeight);
    if (stage1) {
      updateSettings({ fontSizePt: stage1.pt });
      if (targetPages > 1 && stage1.actualPages < targetPages) {
        setFitNotice(
          `文字量に余裕があるため ${stage1.actualPages}枚 に収まりました（${formatPt(
            stage1.pt
          )}pt）`
        );
      } else {
        setFitNotice(
          `A4 ${stage1.actualPages}枚 にフィットしました（${formatPt(
            stage1.pt
          )}pt）`
        );
      }
      return;
    }

    // Stage 2: Line-height tightening fallback
    const candidateLineHeights = [1.45, 1.35, 1.25, 1.18].filter(
      (lh) => lh < settings.lineHeight - 0.01
    );
    for (const lh of candidateLineHeights) {
      const stage2 = searchMaxPt(5.5, 14.0, lh);
      if (stage2) {
        updateSettings({ fontSizePt: stage2.pt, lineHeight: lh });
        setFitNotice(
          `行間 ${lh.toFixed(2)} / ${formatPt(
            stage2.pt
          )}pt に調整して ${stage2.actualPages}枚 にフィットしました`
        );
        return;
      }
    }

    // Stage 3: Minimum settings fallback
    updateSettings({ fontSizePt: 5.5, lineHeight: 1.2 });
    setFitNotice(
      '最小設定（5.5pt / 行間 1.20）でも収まりきらないため、枚数を増やすか2段組・横向きをお試しください。'
    );
  };

  const handleReset = () => {
    const resetState: PrintSettings = {
      ...DEFAULT_SETTINGS,
      fontFamily: resolveInitialFontFamily(defaultFontFamily),
    };
    setSettings(resetState);
    kvSet(STORAGE_KEYS.PRINT_SETTINGS, JSON.stringify(resetState));
    setHeaderTitle(documentTitle || 'SOLID STOCK DOCUMENT');
    setZoomMode('auto');
    setFitNotice(null);
  };

  const handlePrint = () => {
    const resolvedTitle =
      headerTitle.trim() || documentTitle || 'SOLID STOCK DOCUMENT';
    const dateStr = formatDateToday();
    const charCount = text.length.toLocaleString();
    const totalPages = pages.length;
    const sheetWidthMm = settings.orientation === 'portrait' ? 210 : 297;
    const sheetHeightMm = settings.orientation === 'portrait' ? 297 : 210;
    const showFooter = totalPages > 1 && settings.showPageNumbers;

    const renderColHtml = (colContent: string) => {
      if (contentMode === 'rich') {
        return `<div class="print-sheet-col-rich print-rich-root">${colContent}</div>`;
      }
      return `<div class="print-sheet-col-text">${escapeHtml(colContent)}</div>`;
    };

    const sheetsHtml = pages
      .map((cols, pageIdx) => {
        const isLast = pageIdx === totalPages - 1;
        const headerMeta =
          pageIdx === 0
            ? `${dateStr} / ${charCount} chars`
            : `${dateStr} / PAGE ${pageIdx + 1} / ${totalPages}`;

        const headerHtml = settings.showHeader
          ? `<div class="print-sheet-header">
               <div class="print-sheet-title">${escapeHtml(resolvedTitle)}</div>
               <div class="print-sheet-meta">${escapeHtml(headerMeta)}</div>
             </div>`
          : '';

        const bodyHtml =
          settings.columns === 2
            ? `<div class="print-sheet-cols-2">
                 ${renderColHtml(cols[0] ?? '')}
                 <div class="print-sheet-col-gap"></div>
                 ${renderColHtml(cols[1] ?? '')}
               </div>`
            : `<div class="print-sheet-cols-1">
                 ${renderColHtml(cols[0] ?? '')}
               </div>`;

        const footerHtml = showFooter
          ? `<div class="print-sheet-footer">${pageIdx + 1} / ${totalPages}</div>`
          : '';

        return `<section class="print-sheet${isLast ? ' is-last' : ''}">
          <div class="print-sheet-frame${settings.showFrame ? ' has-frame' : ''}">
            ${headerHtml}
            <div class="print-sheet-body" style="padding-top:${
              settings.showHeader ? '3mm' : '0'
            };">
              ${bodyHtml}
            </div>
            ${footerHtml}
          </div>
        </section>`;
      })
      .join('');

    const printHtml = `<!doctype html>
<html lang="ja">
<head>
<meta charset="UTF-8" />
<title>${escapeHtml(resolvedTitle)}</title>
<style>
  @page {
    size: A4 ${settings.orientation};
    margin: 0;
  }
  * {
    box-sizing: border-box;
    -webkit-print-color-adjust: exact;
    print-color-adjust: exact;
  }
  html, body {
    margin: 0;
    padding: 0;
    background: #ffffff;
    color: #111111;
    font-family: ${settings.fontFamily};
  }
  .print-sheet {
    width: ${sheetWidthMm}mm;
    height: ${(sheetHeightMm - 0.6).toFixed(2)}mm;
    padding: ${settings.marginMm}mm;
    background: #ffffff;
    color: #111111;
    overflow: hidden;
    break-after: page;
    page-break-after: always;
  }
  .print-sheet.is-last {
    break-after: auto;
    page-break-after: auto;
  }
  .print-sheet-frame {
    width: 100%;
    height: 100%;
    display: flex;
    flex-direction: column;
  }
  .print-sheet-frame.has-frame {
    border: 0.7pt solid #111111;
    padding: ${FRAME_PADDING_MM}mm;
  }
  .print-sheet-header {
    display: flex;
    align-items: flex-end;
    justify-content: space-between;
    gap: 12px;
    height: ${HEADER_HEIGHT_MM}mm;
    padding-bottom: 1.5mm;
    border-bottom: 0.8pt solid #111111;
    flex-shrink: 0;
  }
  .print-sheet-title {
    font-size: 8.5pt;
    font-weight: 700;
    color: #111111;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .print-sheet-meta {
    font-size: 7.5pt;
    color: #444444;
    white-space: nowrap;
    flex-shrink: 0;
  }
  .print-sheet-body {
    flex: 1 1 auto;
    min-height: 0;
    overflow: hidden;
  }
  .print-sheet-cols-1 {
    width: 100%;
    height: 100%;
  }
  .print-sheet-cols-2 {
    display: grid;
    grid-template-columns: minmax(0, 1fr) ${COLUMN_GAP_MM}mm minmax(0, 1fr);
    width: 100%;
    height: 100%;
  }
  .print-sheet-col-gap {
    position: relative;
    height: 100%;
  }
  .print-sheet-col-gap::after {
    content: '';
    position: absolute;
    top: 0;
    bottom: 0;
    left: 50%;
    width: 0.25mm;
    transform: translateX(-50%);
    background: #cccccc;
  }
  .print-sheet-col-text {
    font-family: ${settings.fontFamily};
    font-size: ${settings.fontSizePt}pt;
    line-height: ${settings.lineHeight};
    font-weight: ${settings.fontWeight};
    white-space: pre-wrap;
    word-break: break-word;
    overflow-wrap: anywhere;
    color: #111111;
    margin: 0;
    padding: 0;
  }
  .print-sheet-col-rich {
    font-family: ${settings.fontFamily};
    font-size: ${settings.fontSizePt}pt;
    line-height: ${settings.lineHeight};
    font-weight: ${settings.fontWeight};
    color: #111111;
    margin: 0;
    padding: 0;
  }
  .print-sheet-footer {
    display: flex;
    align-items: flex-end;
    justify-content: center;
    height: ${FOOTER_HEIGHT_MM}mm;
    font-size: 7.5pt;
    color: #555555;
    flex-shrink: 0;
  }
  ${contentMode === 'rich' ? RICH_CONTENT_CSS : ''}
</style>
</head>
<body>${sheetsHtml}</body>
</html>`;

    const iframe = document.createElement('iframe');
    iframe.style.position = 'fixed';
    iframe.style.right = '0';
    iframe.style.bottom = '0';
    iframe.style.width = '0';
    iframe.style.height = '0';
    iframe.style.border = '0';
    iframe.style.visibility = 'hidden';
    document.body.appendChild(iframe);

    const cleanup = () => {
      try {
        iframe.remove();
      } catch {
        // Ignore cleanup errors
      }
    };

    const doc = iframe.contentDocument || iframe.contentWindow?.document;
    if (!doc || !iframe.contentWindow) {
      cleanup();
      return;
    }

    doc.open();
    doc.write(printHtml);
    doc.close();

    setStatusText?.(
      `PRINT DIALOG (${totalPages}P / ${
        contentMode === 'rich' ? 'PREVIEW' : 'RAW'
      })`
    );

    const triggerPrint = () => {
      const win = iframe.contentWindow;
      if (!win) {
        cleanup();
        return;
      }
      win.addEventListener('afterprint', cleanup, { once: true });
      win.focus();
      win.print();
      window.setTimeout(cleanup, 60000);
    };

    const imgs = Array.from(doc.querySelectorAll('img')).filter(
      (img) => !img.complete
    );
    if (imgs.length === 0) {
      window.setTimeout(triggerPrint, 120);
    } else {
      let printed = false;
      const done = () => {
        if (printed) return;
        printed = true;
        window.setTimeout(triggerPrint, 80);
      };
      Promise.all(
        imgs.map(
          (img) =>
            new Promise<void>((res) => {
              img.addEventListener('load', () => res(), { once: true });
              img.addEventListener('error', () => res(), { once: true });
            })
        )
      ).then(done);
      window.setTimeout(done, 2000);
    }
  };

  if (!isOpen) return null;

  const effectiveScale = zoomMode === 'auto' ? autoScale : zoomMode;
  const zoomPercent = Math.round(effectiveScale * 100);
  const modeLabel =
    contentMode === 'rich' ? 'プレビュー書式' : '生テキスト (RAW)';
  const specText = `A4 ${
    settings.orientation === 'portrait' ? '縦 210×297mm' : '横 297×210mm'
  } / ${settings.columns}段組 / ${modeLabel} / MONOCHROME`;
  const resolvedTitle =
    headerTitle.trim() || documentTitle || 'SOLID STOCK DOCUMENT';
  const dateStr = formatDateToday();
  const charCountStr = text.length.toLocaleString();
  const totalPages = pages.length;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="A4 PRINT STUDIO"
      className="print-modal-backdrop"
      onClick={onClose}
    >
      {contentMode === 'rich' && <style>{RICH_CONTENT_CSS}</style>}

      <div
        className="print-modal-window"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Header */}
        <header className="print-modal-header">
          <div className="print-modal-title-group">
            <div className="print-modal-title">
              <Printer className="h-4 w-4 text-[var(--accent)]" />
              <span>A4 PRINT STUDIO</span>
            </div>
            <span className="print-modal-spec">{specText}</span>
          </div>

          <div className="print-modal-header-actions">
            <div className="print-page-badge">
              TOTAL: {totalPages} {totalPages === 1 ? 'PAGE' : 'PAGES'}
              {exceededLimit ? '+' : ''} (A4 {totalPages}枚・スクロールで全ページ確認)
            </div>

            <div className="print-zoom-group">
              <button
                type="button"
                title="縮小"
                aria-label="縮小"
                disabled={effectiveScale <= 0.25}
                onClick={() =>
                  setZoomMode(
                    Math.round(clamp(effectiveScale - 0.1, 0.25, 2.0) * 100) /
                      100
                  )
                }
                className="print-zoom-btn"
              >
                <ZoomOut className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                title="自動フィット倍率に戻す"
                onClick={() => setZoomMode('auto')}
                className="print-zoom-btn print-zoom-label"
              >
                {zoomMode === 'auto' ? `AUTO (${zoomPercent}%)` : `${zoomPercent}%`}
              </button>
              <button
                type="button"
                title="拡大"
                aria-label="拡大"
                disabled={effectiveScale >= 2.0}
                onClick={() =>
                  setZoomMode(
                    Math.round(clamp(effectiveScale + 0.1, 0.25, 2.0) * 100) /
                      100
                  )
                }
                className="print-zoom-btn"
              >
                <ZoomIn className="h-3.5 w-3.5" />
              </button>
            </div>

            <button
              type="button"
              onClick={onClose}
              title="閉じる (Esc)"
              aria-label="閉じる"
              className="print-close-btn"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </header>

        {/* Body: Left Controls + Right Preview Stage */}
        <div className="print-modal-body">
          {/* Left Controls Pane */}
          <aside className="print-controls-pane">
            <div className="print-controls-scroll">
              {/* 00 PRINT SOURCE MODE */}
              <section className="print-section">
                <div className="print-section-head">
                  <span className="print-section-title">
                    00 PRINT SOURCE (印刷内容)
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setContentMode('rich');
                      setFitNotice(null);
                    }}
                    className={`print-btn ${
                      contentMode === 'rich' ? 'is-active' : ''
                    }`}
                  >
                    <Eye className="h-3 w-3 shrink-0" />
                    <span>プレビュー表示</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setContentMode('raw');
                      setFitNotice(null);
                    }}
                    className={`print-btn ${
                      contentMode === 'raw' ? 'is-active' : ''
                    }`}
                  >
                    <FileCode2 className="h-3 w-3 shrink-0" />
                    <span>生テキスト</span>
                  </button>
                </div>
              </section>

              {/* 01 AUTO FIT */}
              <section className="print-section">
                <div className="print-section-head">
                  <span className="print-section-title">
                    01 AUTO FIT (枚数指定)
                  </span>
                  <span className="print-section-value">
                    現在 {totalPages}枚
                  </span>
                </div>

                <button
                  type="button"
                  onClick={() => handleAutoFitPages(1)}
                  className="print-btn is-primary w-full"
                >
                  <Maximize2 className="h-3.5 w-3.5 shrink-0" />
                  <span>A4 1枚にフィット</span>
                </button>

                <div className="mt-1.5 grid grid-cols-3 gap-1.5">
                  {[2, 3, 4].map((p) => (
                    <button
                      key={p}
                      type="button"
                      onClick={() => handleAutoFitPages(p)}
                      className="print-btn"
                    >
                      {p}枚フィット
                    </button>
                  ))}
                </div>

                {fitNotice && (
                  <div className="print-fit-notice">{fitNotice}</div>
                )}
              </section>

              {/* 02 ORIENTATION / LAYOUT */}
              <section className="print-section">
                <div className="print-section-head">
                  <span className="print-section-title">
                    02 ORIENTATION / LAYOUT
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => updateSettings({ orientation: 'portrait' })}
                    className={`print-btn ${
                      settings.orientation === 'portrait' ? 'is-active' : ''
                    }`}
                  >
                    A4 縦 (PORTRAIT)
                  </button>
                  <button
                    type="button"
                    onClick={() => updateSettings({ orientation: 'landscape' })}
                    className={`print-btn ${
                      settings.orientation === 'landscape' ? 'is-active' : ''
                    }`}
                  >
                    A4 横 (LANDSCAPE)
                  </button>
                </div>

                <div className="mt-1.5 grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => updateSettings({ columns: 1 })}
                    className={`print-btn ${
                      settings.columns === 1 ? 'is-active' : ''
                    }`}
                  >
                    <Square className="h-3 w-3 shrink-0" />
                    <span>1段組</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => updateSettings({ columns: 2 })}
                    className={`print-btn ${
                      settings.columns === 2 ? 'is-active' : ''
                    }`}
                  >
                    <Columns2 className="h-3 w-3 shrink-0" />
                    <span>2段組</span>
                  </button>
                </div>
              </section>

              {/* 03 MARGIN */}
              <section className="print-section">
                <div className="print-section-head">
                  <span className="print-section-title">03 MARGIN</span>
                  <span className="print-section-value">
                    {settings.marginMm} mm
                  </span>
                </div>

                <div className="mb-2 grid grid-cols-3 gap-1.5">
                  {[
                    { label: '狭 (8mm)', val: 8 },
                    { label: '標準 (15mm)', val: 15 },
                    { label: '広 (22mm)', val: 22 },
                  ].map((preset) => (
                    <button
                      key={preset.val}
                      type="button"
                      onClick={() => updateSettings({ marginMm: preset.val })}
                      className={`print-btn ${
                        settings.marginMm === preset.val ? 'is-active' : ''
                      }`}
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>

                <input
                  type="range"
                  aria-label="余白 (mm)"
                  min={5}
                  max={30}
                  step={1}
                  value={settings.marginMm}
                  onChange={(e) =>
                    updateSettings({ marginMm: Number(e.target.value) })
                  }
                  className="square-slider w-full"
                />
              </section>

              {/* 04 TYPOGRAPHY */}
              <section className="print-section">
                <div className="print-section-head">
                  <span className="print-section-title">04 TYPOGRAPHY</span>
                </div>

                <div className="space-y-2.5">
                  <div>
                    <div className="print-field-row">
                      <span className="print-field-label">FONT SIZE</span>
                      <span className="print-section-value">
                        {formatPt(settings.fontSizePt)} pt
                      </span>
                    </div>
                    <input
                      type="range"
                      aria-label="フォントサイズ (pt)"
                      min={5.5}
                      max={22}
                      step={0.25}
                      value={settings.fontSizePt}
                      onChange={(e) =>
                        updateSettings({ fontSizePt: Number(e.target.value) })
                      }
                      className="square-slider w-full"
                    />
                  </div>

                  <div>
                    <div className="print-field-row">
                      <span className="print-field-label">LINE HEIGHT</span>
                      <span className="print-section-value">
                        {settings.lineHeight.toFixed(2)}
                      </span>
                    </div>
                    <input
                      type="range"
                      aria-label="行間"
                      min={1.05}
                      max={2.4}
                      step={0.05}
                      value={settings.lineHeight}
                      onChange={(e) =>
                        updateSettings({ lineHeight: Number(e.target.value) })
                      }
                      className="square-slider w-full"
                    />
                  </div>

                  <div className="grid grid-cols-3 gap-1.5">
                    {(
                      [
                        { label: '標準', val: '400' },
                        { label: '中太', val: '500' },
                        { label: '太字', val: '700' },
                      ] as const
                    ).map((w) => (
                      <button
                        key={w.val}
                        type="button"
                        onClick={() => updateSettings({ fontWeight: w.val })}
                        className={`print-btn ${
                          settings.fontWeight === w.val ? 'is-active' : ''
                        }`}
                      >
                        {w.label}
                      </button>
                    ))}
                  </div>

                  <select
                    aria-label="印刷フォント"
                    value={settings.fontFamily}
                    onChange={(e) =>
                      updateSettings({ fontFamily: e.target.value })
                    }
                    className="print-select"
                  >
                    {PRINT_FONT_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>
              </section>

              {/* 05 PRINT OPTIONS */}
              <section className="print-section">
                <div className="print-section-head">
                  <span className="print-section-title">05 PRINT OPTIONS</span>
                </div>

                <div className="space-y-2">
                  <label className="print-check-row">
                    <input
                      type="checkbox"
                      checked={settings.showHeader}
                      onChange={(e) =>
                        updateSettings({ showHeader: e.target.checked })
                      }
                    />
                    <span>ヘッダー印字 (タイトル・日付)</span>
                  </label>

                  {settings.showHeader && (
                    <input
                      type="text"
                      aria-label="ヘッダータイトル"
                      value={headerTitle}
                      onChange={(e) => setHeaderTitle(e.target.value)}
                      placeholder="SOLID STOCK DOCUMENT"
                      className="print-input"
                    />
                  )}

                  <label className="print-check-row">
                    <input
                      type="checkbox"
                      checked={settings.showPageNumbers}
                      onChange={(e) =>
                        updateSettings({ showPageNumbers: e.target.checked })
                      }
                    />
                    <span>ページ番号を印字 (複数ページ時)</span>
                  </label>

                  <label className="print-check-row">
                    <input
                      type="checkbox"
                      checked={settings.showFrame}
                      onChange={(e) =>
                        updateSettings({ showFrame: e.target.checked })
                      }
                    />
                    <span>外枠ラインを印字する</span>
                  </label>

                  <label className="print-check-row">
                    <input
                      type="checkbox"
                      checked={settings.showGuides}
                      onChange={(e) =>
                        updateSettings({ showGuides: e.target.checked })
                      }
                    />
                    <span>余白ガイド線を表示 (プレビューのみ)</span>
                  </label>
                </div>
              </section>
            </div>

            {/* Bottom Fixed Actions */}
            <div className="print-controls-footer">
              <button
                type="button"
                onClick={handlePrint}
                className="print-btn is-primary w-full"
              >
                <Printer className="h-3.5 w-3.5 shrink-0" />
                <span>PRINT / PDF 保存 ({totalPages}P)</span>
              </button>

              <button
                type="button"
                onClick={handleReset}
                className="print-btn w-full"
              >
                <RotateCcw className="h-3.5 w-3.5 shrink-0" />
                <span>RESET</span>
              </button>

              <div className="print-footer-hint">
                <FileText className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span>
                  印刷画面の「送信先」からプリンター印刷または「PDFに保存」を選べます（倍率:
                  デフォルト推奨）。
                </span>
              </div>
            </div>
          </aside>

          {/* Right Live Preview Stage */}
          <div ref={previewStageRef} className="print-preview-stage">
            <div className="print-pages-stack">
              {pages.map((cols, pageIdx) => {
                const scaledWidth = baseGeometry.sheetWidthPx * effectiveScale;
                const scaledHeight = baseGeometry.sheetHeightPx * effectiveScale;
                const headerMeta =
                  pageIdx === 0
                    ? `${dateStr} / ${charCountStr} chars`
                    : `${dateStr} / PAGE ${pageIdx + 1} / ${totalPages}`;
                const showFooter = totalPages > 1 && settings.showPageNumbers;

                const renderPreviewColumn = (colContent: string) => {
                  if (contentMode === 'rich') {
                    return (
                      <div
                        className="print-rich-root"
                        style={{
                          fontFamily: settings.fontFamily,
                          fontSize: `${settings.fontSizePt}pt`,
                          lineHeight: settings.lineHeight,
                          fontWeight: settings.fontWeight,
                        }}
                        dangerouslySetInnerHTML={{ __html: colContent }}
                      />
                    );
                  }
                  return (
                    <div
                      className="print-a4-col-text"
                      style={{
                        fontFamily: settings.fontFamily,
                        fontSize: `${settings.fontSizePt}pt`,
                        lineHeight: settings.lineHeight,
                        fontWeight: settings.fontWeight,
                      }}
                    >
                      {colContent}
                    </div>
                  );
                };

                return (
                  <div key={pageIdx} className="print-page-wrapper">
                    <div className="print-page-label">
                      PAGE {pageIdx + 1} / {totalPages}
                    </div>

                    <div
                      className="print-paper-scale-box"
                      style={{
                        width: `${scaledWidth}px`,
                        height: `${scaledHeight}px`,
                      }}
                    >
                      <div
                        className="print-a4-paper"
                        style={{
                          width: `${baseGeometry.sheetWidthPx}px`,
                          height: `${baseGeometry.sheetHeightPx}px`,
                          padding: `${settings.marginMm}mm`,
                          transform: `scale(${effectiveScale})`,
                          fontFamily: settings.fontFamily,
                        }}
                      >
                        <div className="print-a4-inner">
                          {settings.showGuides && (
                            <div className="print-a4-guides" />
                          )}

                          <div
                            className={`print-a4-frame${
                              settings.showFrame ? ' has-frame' : ''
                            }`}
                          >
                            {settings.showHeader && (
                              <div className="print-a4-header">
                                <div className="print-a4-header-title">
                                  {resolvedTitle}
                                </div>
                                <div className="print-a4-header-meta">
                                  {headerMeta}
                                </div>
                              </div>
                            )}

                            <div
                              className="print-a4-body"
                              style={{
                                paddingTop: settings.showHeader ? '3mm' : '0',
                              }}
                            >
                              {settings.columns === 2 ? (
                                <div className="print-a4-columns-2">
                                  {renderPreviewColumn(cols[0] ?? '')}
                                  <div className="print-a4-column-gap" />
                                  {renderPreviewColumn(cols[1] ?? '')}
                                </div>
                              ) : (
                                <div className="print-a4-columns-1">
                                  {renderPreviewColumn(cols[0] ?? '')}
                                </div>
                              )}
                            </div>

                            {showFooter && (
                              <div className="print-a4-footer">
                                {pageIdx + 1} / {totalPages}
                              </div>
                            )}
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
