import React from 'react';
import { WorkspaceItem } from '../types/workspace';

export interface MatchRange {
  start: number;
  end: number;
}

export function findMatchRanges(text: string, query: string): MatchRange[] {
  const q = query.trim();
  if (!q || !text) return [];
  const lowerText = text.toLowerCase();
  const lowerQuery = q.toLowerCase();
  const qLen = lowerQuery.length;
  const ranges: MatchRange[] = [];
  let from = 0;

  while (from <= lowerText.length - qLen) {
    const idx = lowerText.indexOf(lowerQuery, from);
    if (idx === -1) break;
    ranges.push({ start: idx, end: idx + qLen });
    from = idx + qLen;
  }

  return ranges;
}

export function renderHighlightedText(
  text: string,
  query: string,
  isWhiteboard = false
): React.ReactNode {
  const q = query.trim();
  if (!q || !text) return text;
  const ranges = findMatchRanges(text, q);
  if (ranges.length === 0) return text;

  const hitClass = isWhiteboard
    ? 'ssb-search-hit ssb-search-hit-wb'
    : 'ssb-search-hit ssb-search-hit-dark';

  const parts: React.ReactNode[] = [];
  let cursor = 0;

  ranges.forEach((r, idx) => {
    if (r.start > cursor) {
      parts.push(text.slice(cursor, r.start));
    }
    parts.push(
      <mark key={`hit-${idx}`} data-search-hit="true" className={hitClass}>
        {text.slice(r.start, r.end)}
      </mark>
    );
    cursor = r.end;
  });

  if (cursor < text.length) {
    parts.push(text.slice(cursor));
  }

  return parts;
}

export function itemMatchesSearch(
  item: Pick<WorkspaceItem, 'title' | 'fileName' | 'body'>,
  query: string
): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return (
    item.title.toLowerCase().includes(q) ||
    item.fileName.toLowerCase().includes(q) ||
    item.body.toLowerCase().includes(q)
  );
}

export function buildSearchSnippet(
  item: Pick<WorkspaceItem, 'previewText' | 'body' | 'fileName'>,
  query: string
): string {
  const q = query.trim().toLowerCase();
  if (!q) return item.previewText;

  if (item.previewText.toLowerCase().includes(q)) {
    return item.previewText;
  }

  const bodyLower = item.body.toLowerCase();
  const idx = bodyLower.indexOf(q);
  if (idx !== -1) {
    const before = 26;
    const after = 74;
    const start = Math.max(0, idx - before);
    const end = Math.min(item.body.length, idx + q.length + after);
    const rawSlice = item.body.slice(start, end).replace(/\s+/g, ' ').trim();
    const prefix = start > 0 ? '...' : '';
    const suffix = end < item.body.length ? '...' : '';
    return `${prefix}${rawSlice}${suffix}`;
  }

  if (item.fileName.toLowerCase().includes(q)) {
    return item.previewText
      ? `${item.fileName} — ${item.previewText}`
      : item.fileName;
  }

  return item.previewText;
}

export function highlightHtmlDocumentMatches(
  html: string,
  query: string
): string {
  const q = query.trim();
  if (!q || typeof DOMParser === 'undefined') return html;

  try {
    const parser = new DOMParser();
    const doc = parser.parseFromString(html, 'text/html');
    const body = doc.body;
    if (!body) return html;

    const lowerQuery = q.toLowerCase();
    const qLen = lowerQuery.length;
    const skipTags = new Set([
      'SCRIPT',
      'STYLE',
      'NOSCRIPT',
      'TEXTAREA',
      'MARK',
    ]);

    const textNodes: Text[] = [];
    const walker = doc.createTreeWalker(body, NodeFilter.SHOW_TEXT);
    let current: Node | null;
    while ((current = walker.nextNode())) {
      const parentEl = current.parentElement;
      if (parentEl && skipTags.has(parentEl.tagName)) continue;
      if (
        current.nodeValue &&
        current.nodeValue.toLowerCase().includes(lowerQuery)
      ) {
        textNodes.push(current as Text);
      }
    }

    if (textNodes.length === 0) return html;

    for (const node of textNodes) {
      const value = node.nodeValue ?? '';
      const lowerValue = value.toLowerCase();
      const frag = doc.createDocumentFragment();
      let cursor = 0;
      let idx = lowerValue.indexOf(lowerQuery, cursor);
      while (idx !== -1) {
        if (idx > cursor) {
          frag.appendChild(doc.createTextNode(value.slice(cursor, idx)));
        }
        const mark = doc.createElement('mark');
        mark.className = 'ssb-search-hit';
        mark.setAttribute('data-search-hit', 'true');
        mark.textContent = value.slice(idx, idx + qLen);
        frag.appendChild(mark);
        cursor = idx + qLen;
        idx = lowerValue.indexOf(lowerQuery, cursor);
      }
      if (cursor < value.length) {
        frag.appendChild(doc.createTextNode(value.slice(cursor)));
      }
      node.parentNode?.replaceChild(frag, node);
    }

    return doc.documentElement.outerHTML;
  } catch {
    return html;
  }
}
