export type ArchiveInline =
  | { type: 'text'; text: string }
  | { type: 'strong'; children: ArchiveInline[] }
  | { type: 'em'; children: ArchiveInline[] }
  | { type: 'del'; children: ArchiveInline[] }
  | { type: 'code'; text: string }
  | { type: 'link'; href: string; children: ArchiveInline[] }
  | { type: 'br' };

export interface ArchiveListItem {
  inlines: ArchiveInline[];
  nestedLists: Array<{ ordered: boolean; items: ArchiveListItem[] }>;
}

export interface ArchiveImageItem {
  src: string;
  alt: string;
  caption?: string;
}

export type ArchiveBlock =
  | { type: 'heading'; level: 1 | 2 | 3 | 4 | 5 | 6; inlines: ArchiveInline[] }
  | { type: 'paragraph'; inlines: ArchiveInline[] }
  | { type: 'list'; ordered: boolean; items: ArchiveListItem[] }
  | {
      type: 'table';
      headers: ArchiveInline[][];
      rows: Array<Array<{ inlines: ArchiveInline[]; isHeader?: boolean }>>;
    }
  | { type: 'blockquote'; blocks: ArchiveBlock[] }
  | { type: 'prompt'; title: string; rawText: string; blocks: ArchiveBlock[] }
  | { type: 'code'; language: string; code: string }
  | { type: 'images'; images: ArchiveImageItem[] }
  | { type: 'hr' };

export interface AiSearchArchiveTurn {
  id: string;
  sourceIndex: number;
  turnNumber: number;
  timestamp?: string;
  userBlocks: ArchiveBlock[];
  userText: string;
  aiBlocks: ArchiveBlock[];
  aiText: string;
  searchText: string;
}

export interface AiSearchArchiveDocument {
  title: string;
  savedAt: string | null;
  sourceUrl: string | null;
  turns: AiSearchArchiveTurn[];
}

export interface MarkdownHeadingItem {
  id: string;
  lineIndex: number;
  level: 1 | 2 | 3;
  text: string;
}

const ARCHIVE_MARKER = 'SOLID AI SEARCH ARCHIVER';
const ARCH_TURN_TAG_REGEX = /<article\b[^>]*\bclass\s*=\s*(?:"[^"]*\barch-turn\b[^"]*"|'[^']*\barch-turn\b[^']*')/i;

export function isAiSearchArchiveHtml(content: string): boolean {
  if (!content) return false;
  return content.includes(ARCHIVE_MARKER) && ARCH_TURN_TAG_REGEX.test(content);
}

export function cleanAiSearchArchiveTitle(rawTitle: string): string {
  const trimmed = rawTitle.trim();
  if (!trimmed) return '';
  const cleaned = trimmed
    .replace(/\s*[-–—|]\s*SOLID\s+AI\s+SEARCH\s+ARCHIVER(?:\s+ARCHIVE)?\s*$/i, '')
    .replace(/\s*[-–—|]\s*SOLID\s+AI\s+SEARCH\s+ARCHIVE\s*$/i, '')
    .replace(/\s*[-–—|]\s*ARCHIVE\s*$/i, '')
    .trim();
  return cleaned || trimmed;
}

function isSafeHttpUrl(raw: string): boolean {
  const trimmed = raw.trim();
  return /^https?:\/\//i.test(trimmed);
}

function isSafeLinkHref(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return false;
  return (
    /^https?:\/\//i.test(trimmed) ||
    /^mailto:/i.test(trimmed) ||
    trimmed.startsWith('#')
  );
}

function isSafeImageSrc(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return false;
  if (/^(javascript|vbscript):/i.test(trimmed)) return false;
  return (
    /^https?:\/\//i.test(trimmed) ||
    /^data:image\/(png|jpe?g|gif|webp|avif|bmp);/i.test(trimmed) ||
    /^blob:/i.test(trimmed) ||
    trimmed.startsWith('assets/') ||
    trimmed.startsWith('./assets/')
  );
}

function normalizeInlineText(raw: string): string {
  return raw.replace(/\r\n?/g, '\n').replace(/[ \t]+/g, ' ');
}

function isIgnoredElement(el: Element): boolean {
  const tag = el.tagName.toUpperCase();
  if (
    tag === 'SCRIPT' ||
    tag === 'STYLE' ||
    tag === 'NOSCRIPT' ||
    tag === 'IFRAME' ||
    tag === 'OBJECT' ||
    tag === 'EMBED' ||
    tag === 'BUTTON' ||
    tag === 'SVG'
  ) {
    return true;
  }
  const cls = typeof el.className === 'string' ? el.className : '';
  if (/\b(arch-copy-btn|copy-btn)\b/i.test(cls)) {
    return true;
  }
  return false;
}

function extractInlines(node: Node): ArchiveInline[] {
  const out: ArchiveInline[] = [];

  const walk = (cur: Node) => {
    if (cur.nodeType === Node.TEXT_NODE) {
      const val = cur.nodeValue ?? '';
      const norm = normalizeInlineText(val);
      if (norm) {
        out.push({ type: 'text', text: norm });
      }
      return;
    }

    if (cur.nodeType !== Node.ELEMENT_NODE) return;
    const el = cur as Element;
    if (isIgnoredElement(el)) return;

    const tag = el.tagName.toUpperCase();
    if (tag === 'BR') {
      out.push({ type: 'br' });
      return;
    }
    if (tag === 'IMG') {
      // Standalone images inside paragraphs are extracted as image blocks; if mixed inline, keep alt if present
      const alt = el.getAttribute('alt')?.trim();
      if (alt) {
        out.push({ type: 'text', text: `[${alt}]` });
      }
      return;
    }
    if (tag === 'CODE') {
      const codeText = (el.textContent ?? '').trim();
      if (codeText) {
        out.push({ type: 'code', text: codeText });
      }
      return;
    }
    if (tag === 'STRONG' || tag === 'B') {
      const children = extractChildrenInlines(el);
      if (children.length > 0) {
        out.push({ type: 'strong', children });
      }
      return;
    }
    if (tag === 'EM' || tag === 'I') {
      const children = extractChildrenInlines(el);
      if (children.length > 0) {
        out.push({ type: 'em', children });
      }
      return;
    }
    if (tag === 'DEL' || tag === 'S' || tag === 'STRIKE') {
      const children = extractChildrenInlines(el);
      if (children.length > 0) {
        out.push({ type: 'del', children });
      }
      return;
    }
    if (tag === 'A') {
      const href = el.getAttribute('href')?.trim() ?? '';
      const children = extractChildrenInlines(el);
      if (children.length > 0) {
        if (isSafeLinkHref(href)) {
          out.push({ type: 'link', href, children });
        } else {
          out.push(...children);
        }
      }
      return;
    }

    for (const child of Array.from(el.childNodes)) {
      walk(child);
    }
  };

  walk(node);
  return mergeAdjacentTextInlines(out);
}

function extractChildrenInlines(parent: Element): ArchiveInline[] {
  const out: ArchiveInline[] = [];
  for (const child of Array.from(parent.childNodes)) {
    out.push(...extractInlines(child));
  }
  return mergeAdjacentTextInlines(out);
}

function mergeAdjacentTextInlines(list: ArchiveInline[]): ArchiveInline[] {
  const merged: ArchiveInline[] = [];
  for (const item of list) {
    const prev = merged[merged.length - 1];
    if (item.type === 'text' && prev && prev.type === 'text') {
      prev.text += item.text;
    } else {
      merged.push(item);
    }
  }
  // Trim leading whitespace on first text and trailing whitespace on last text
  if (merged.length > 0 && merged[0].type === 'text') {
    merged[0].text = merged[0].text.replace(/^\s+/, '');
    if (!merged[0].text) merged.shift();
  }
  if (merged.length > 0 && merged[merged.length - 1].type === 'text') {
    const last = merged[merged.length - 1] as { type: 'text'; text: string };
    last.text = last.text.replace(/\s+$/, '');
    if (!last.text) merged.pop();
  }
  return merged;
}

export function inlinesToPlainText(inlines: ArchiveInline[]): string {
  return inlines
    .map((node) => {
      switch (node.type) {
        case 'text':
        case 'code':
          return node.text;
        case 'br':
          return '\n';
        case 'strong':
        case 'em':
        case 'del':
        case 'link':
          return inlinesToPlainText(node.children);
      }
    })
    .join('');
}

function collectImagesFromElement(el: Element): ArchiveImageItem[] {
  const imgs: ArchiveImageItem[] = [];
  const imgNodes = el.tagName.toUpperCase() === 'IMG'
    ? [el]
    : Array.from(el.querySelectorAll('img'));

  for (const img of imgNodes) {
    const src = (img.getAttribute('src') || img.getAttribute('data-src') || '').trim();
    if (!isSafeImageSrc(src)) continue;
    const alt = (img.getAttribute('alt') || '').trim();
    const fig = img.closest('figure');
    const figCap = fig?.querySelector('figcaption')?.textContent?.trim();
    imgs.push({
      src,
      alt,
      caption: figCap || alt || undefined,
    });
  }
  return imgs;
}

function isImageOnlyContainer(el: Element): boolean {
  const imgs = el.querySelectorAll('img');
  if (imgs.length === 0) return false;
  const clone = el.cloneNode(true) as Element;
  clone.querySelectorAll('img, figcaption, button, script, style').forEach((n) => n.remove());
  return (clone.textContent ?? '').trim().length === 0;
}

function extractLanguageFromCodeEl(codeContainer: Element, preEl: Element | null): string {
  const explicitAttr =
    codeContainer.getAttribute('data-lang') ||
    codeContainer.getAttribute('data-language') ||
    preEl?.getAttribute('data-lang') ||
    preEl?.getAttribute('data-language');
  if (explicitAttr?.trim()) return explicitAttr.trim();

  const langLabelEl = codeContainer.querySelector(
    '.arch-code-lang, .code-lang, .lang, .arch-code-header span'
  );
  if (langLabelEl?.textContent?.trim()) {
    const txt = langLabelEl.textContent.trim();
    if (!/コピー|copy/i.test(txt)) {
      return txt;
    }
  }

  const codeChild = preEl?.querySelector('code') || codeContainer.querySelector('code');
  const cls = `${preEl?.className ?? ''} ${codeChild?.className ?? ''}`;
  const match = cls.match(/(?:language|lang)-([a-zA-Z0-9_+#.-]+)/i);
  if (match) return match[1];
  return '';
}

function extractCodeText(preEl: Element): string {
  const clone = preEl.cloneNode(true) as Element;
  clone.querySelectorAll('button, .arch-copy-btn, .copy-btn').forEach((b) => b.remove());
  const codeChild = clone.querySelector('code');
  return (codeChild ? codeChild.textContent : clone.textContent ?? '').replace(/^\n+|\n+$/g, '');
}

function isPromptCardElement(el: Element): boolean {
  const tag = el.tagName.toUpperCase();
  const cls = typeof el.className === 'string' ? el.className : '';
  if (/\b(arch-prompt|arch-prompt-card|prompt-card|prompt-box|arch-system-prompt)\b/i.test(cls)) {
    return true;
  }
  if (tag === 'DETAILS') {
    const sumText = el.querySelector('summary')?.textContent?.trim() ?? '';
    if (/プロンプト|prompt/i.test(sumText)) return true;
  }
  const headerEl = el.querySelector(
    ':scope > .arch-prompt-head, :scope > .arch-prompt-title, :scope > .prompt-title, :scope > header, :scope > summary'
  );
  if (headerEl && /プロンプトの中身|プロンプト|prompt/i.test(headerEl.textContent ?? '')) {
    return true;
  }
  return false;
}

function isCodeBlockContainer(el: Element): boolean {
  const tag = el.tagName.toUpperCase();
  if (tag === 'PRE') return true;
  const cls = typeof el.className === 'string' ? el.className : '';
  if (/\b(arch-code|arch-code-block|code-block|code-wrap|code-container)\b/i.test(cls)) {
    return Boolean(el.querySelector('pre'));
  }
  return false;
}

function isImageGridContainer(el: Element): boolean {
  const tag = el.tagName.toUpperCase();
  if (tag === 'IMG' || tag === 'FIGURE') {
    return collectImagesFromElement(el).length > 0;
  }
  const cls = typeof el.className === 'string' ? el.className : '';
  if (/\b(arch-images|arch-img-grid|arch-gallery|image-grid|arch-media)\b/i.test(cls)) {
    return collectImagesFromElement(el).length > 0;
  }
  if ((tag === 'P' || tag === 'DIV' || tag === 'SPAN') && isImageOnlyContainer(el)) {
    return collectImagesFromElement(el).length > 0;
  }
  return false;
}

function extractListItems(listEl: Element): ArchiveListItem[] {
  const items: ArchiveListItem[] = [];
  for (const child of Array.from(listEl.children)) {
    if (child.tagName.toUpperCase() !== 'LI') continue;
    const nestedLists: Array<{ ordered: boolean; items: ArchiveListItem[] }> = [];
    const inlineParts: ArchiveInline[] = [];

    for (const liChild of Array.from(child.childNodes)) {
      if (liChild.nodeType === Node.ELEMENT_NODE) {
        const subEl = liChild as Element;
        const subTag = subEl.tagName.toUpperCase();
        if (subTag === 'UL' || subTag === 'OL') {
          nestedLists.push({
            ordered: subTag === 'OL',
            items: extractListItems(subEl),
          });
          continue;
        }
      }
      inlineParts.push(...extractInlines(liChild));
    }

    items.push({
      inlines: mergeAdjacentTextInlines(inlineParts),
      nestedLists,
    });
  }
  return items;
}

function extractTableBlock(tableEl: Element): ArchiveBlock | null {
  const headers: ArchiveInline[][] = [];
  const rows: Array<Array<{ inlines: ArchiveInline[]; isHeader?: boolean }>> = [];

  const theadRows = Array.from(tableEl.querySelectorAll(':scope > thead > tr'));
  const tbodyRows = Array.from(tableEl.querySelectorAll(':scope > tbody > tr'));
  const directRows = Array.from(tableEl.querySelectorAll(':scope > tr'));

  if (theadRows.length > 0) {
    const firstHeaderCells = Array.from(theadRows[0].querySelectorAll(':scope > th, :scope > td'));
    firstHeaderCells.forEach((cell) => {
      headers.push(extractChildrenInlines(cell));
    });
    for (let r = 1; r < theadRows.length; r++) {
      const cells = Array.from(theadRows[r].querySelectorAll(':scope > th, :scope > td'));
      rows.push(
        cells.map((c) => ({
          inlines: extractChildrenInlines(c),
          isHeader: c.tagName.toUpperCase() === 'TH',
        }))
      );
    }
  }

  const bodyRowEls = tbodyRows.length > 0 ? tbodyRows : directRows;
  bodyRowEls.forEach((tr, rowIdx) => {
    const cells = Array.from(tr.querySelectorAll(':scope > th, :scope > td'));
    if (cells.length === 0) return;
    if (
      headers.length === 0 &&
      rowIdx === 0 &&
      cells.every((c) => c.tagName.toUpperCase() === 'TH')
    ) {
      cells.forEach((c) => headers.push(extractChildrenInlines(c)));
      return;
    }
    rows.push(
      cells.map((c) => ({
        inlines: extractChildrenInlines(c),
        isHeader: c.tagName.toUpperCase() === 'TH',
      }))
    );
  });

  if (headers.length === 0 && rows.length === 0) return null;
  return { type: 'table', headers, rows };
}

function extractBlocksFromContainer(container: Element): ArchiveBlock[] {
  const blocks: ArchiveBlock[] = [];
  let inlineBuffer: ArchiveInline[] = [];

  const flushInlineBuffer = () => {
    const merged = mergeAdjacentTextInlines(inlineBuffer);
    inlineBuffer = [];
    if (merged.length > 0 && inlinesToPlainText(merged).trim()) {
      blocks.push({ type: 'paragraph', inlines: merged });
    }
  };

  for (const child of Array.from(container.childNodes)) {
    if (child.nodeType === Node.TEXT_NODE) {
      const norm = normalizeInlineText(child.nodeValue ?? '');
      if (norm.trim()) {
        inlineBuffer.push({ type: 'text', text: norm });
      }
      continue;
    }
    if (child.nodeType !== Node.ELEMENT_NODE) continue;
    const el = child as Element;
    if (isIgnoredElement(el)) continue;

    const tag = el.tagName.toUpperCase();

    // Prompt Card
    if (isPromptCardElement(el)) {
      flushInlineBuffer();
      const titleEl = el.querySelector(
        ':scope > summary, :scope > .arch-prompt-head, :scope > .arch-prompt-title, :scope > .prompt-title, :scope > header'
      );
      const rawTitle = titleEl?.textContent?.replace(/コピー|copy/gi, '').trim() || 'プロンプトの中身';
      const clone = el.cloneNode(true) as Element;
      clone
        .querySelectorAll(
          ':scope > summary, :scope > .arch-prompt-head, :scope > .arch-prompt-title, :scope > .prompt-title, :scope > header, button, .arch-copy-btn, .copy-btn'
        )
        .forEach((n) => n.remove());
      const bodyBlocks = extractBlocksFromContainer(clone);
      const rawText = (clone.textContent ?? '').trim() || blocksToPlainText(bodyBlocks);
      if (rawText || bodyBlocks.length > 0) {
        blocks.push({
          type: 'prompt',
          title: rawTitle,
          rawText,
          blocks:
            bodyBlocks.length > 0
              ? bodyBlocks
              : rawText
              ? [{ type: 'paragraph', inlines: [{ type: 'text', text: rawText }] }]
              : [],
        });
      }
      continue;
    }

    // Code block
    if (isCodeBlockContainer(el)) {
      flushInlineBuffer();
      const preEl = tag === 'PRE' ? el : el.querySelector('pre');
      if (preEl) {
        const language = extractLanguageFromCodeEl(el, preEl);
        const code = extractCodeText(preEl);
        blocks.push({ type: 'code', language, code });
      }
      continue;
    }

    // Image grid / standalone image
    if (isImageGridContainer(el)) {
      flushInlineBuffer();
      const images = collectImagesFromElement(el);
      if (images.length > 0) {
        // Merge consecutive image blocks into a single grid if previous block was images
        const prev = blocks[blocks.length - 1];
        if (prev && prev.type === 'images') {
          prev.images.push(...images);
        } else {
          blocks.push({ type: 'images', images });
        }
      }
      continue;
    }

    // Headings
    const hMatch = tag.match(/^H([1-6])$/);
    if (hMatch) {
      flushInlineBuffer();
      const level = Number(hMatch[1]) as 1 | 2 | 3 | 4 | 5 | 6;
      const inlines = extractChildrenInlines(el);
      if (inlines.length > 0 && inlinesToPlainText(inlines).trim()) {
        blocks.push({ type: 'heading', level, inlines });
      }
      continue;
    }

    // Horizontal rule
    if (tag === 'HR') {
      flushInlineBuffer();
      blocks.push({ type: 'hr' });
      continue;
    }

    // Lists
    if (tag === 'UL' || tag === 'OL') {
      flushInlineBuffer();
      const items = extractListItems(el);
      if (items.length > 0) {
        blocks.push({ type: 'list', ordered: tag === 'OL', items });
      }
      continue;
    }

    // Table
    if (tag === 'TABLE') {
      flushInlineBuffer();
      const table = extractTableBlock(el);
      if (table) blocks.push(table);
      continue;
    }

    // Blockquote
    if (tag === 'BLOCKQUOTE') {
      flushInlineBuffer();
      const innerBlocks = extractBlocksFromContainer(el);
      if (innerBlocks.length > 0) {
        blocks.push({ type: 'blockquote', blocks: innerBlocks });
      }
      continue;
    }

    // Paragraph
    if (tag === 'P') {
      flushInlineBuffer();
      const imgs = collectImagesFromElement(el);
      const inlines = extractChildrenInlines(el);
      if (inlines.length > 0 && inlinesToPlainText(inlines).trim()) {
        blocks.push({ type: 'paragraph', inlines });
      }
      if (imgs.length > 0) {
        blocks.push({ type: 'images', images: imgs });
      }
      continue;
    }

    // Details (non-prompt)
    if (tag === 'DETAILS') {
      flushInlineBuffer();
      const sumText = el.querySelector('summary')?.textContent?.trim() || '詳細';
      const clone = el.cloneNode(true) as Element;
      clone.querySelectorAll(':scope > summary, button').forEach((n) => n.remove());
      const innerBlocks = extractBlocksFromContainer(clone);
      const rawText = (clone.textContent ?? '').trim() || blocksToPlainText(innerBlocks);
      blocks.push({
        type: 'prompt',
        title: sumText,
        rawText,
        blocks: innerBlocks,
      });
      continue;
    }

    // Generic block containers (DIV, SECTION, ARTICLE, MAIN, ASIDE, HEADER, FOOTER)
    if (
      tag === 'DIV' ||
      tag === 'SECTION' ||
      tag === 'ARTICLE' ||
      tag === 'MAIN' ||
      tag === 'ASIDE' ||
      tag === 'HEADER' ||
      tag === 'FOOTER'
    ) {
      flushInlineBuffer();
      blocks.push(...extractBlocksFromContainer(el));
      continue;
    }

    // Inline elements directly under container
    inlineBuffer.push(...extractInlines(el));
  }

  flushInlineBuffer();
  return blocks;
}

export function blocksToPlainText(blocks: ArchiveBlock[]): string {
  const parts: string[] = [];
  for (const b of blocks) {
    switch (b.type) {
      case 'heading':
      case 'paragraph':
        parts.push(inlinesToPlainText(b.inlines));
        break;
      case 'list': {
        const walkList = (items: ArchiveListItem[], prefix: string) => {
          items.forEach((it, idx) => {
            const marker = b.ordered ? `${idx + 1}. ` : '・';
            const line = inlinesToPlainText(it.inlines).trim();
            if (line) parts.push(`${prefix}${marker}${line}`);
            for (const sub of it.nestedLists) {
              walkList(sub.items, `${prefix}  `);
            }
          });
        };
        walkList(b.items, '');
        break;
      }
      case 'table':
        if (b.headers.length > 0) {
          parts.push(b.headers.map((h) => inlinesToPlainText(h)).join(' | '));
        }
        for (const row of b.rows) {
          parts.push(row.map((c) => inlinesToPlainText(c.inlines)).join(' | '));
        }
        break;
      case 'blockquote':
        parts.push(blocksToPlainText(b.blocks));
        break;
      case 'prompt':
        if (b.rawText) parts.push(b.rawText);
        break;
      case 'code':
        if (b.code) parts.push(b.code);
        break;
      case 'images':
      case 'hr':
        break;
    }
  }
  return parts.filter((p) => p.trim().length > 0).join('\n');
}

function classifyRoleText(raw: string): 'user' | 'ai' | null {
  const t = raw.trim();
  if (!t) return null;
  if (/自分の書き込み|ユーザー|質問|あなた|^user$|^you$|^human$/i.test(t)) {
    return 'user';
  }
  if (/AIの回答|AI回答|アシスタント|^AI$|^assistant$|^model$|^gemini$|^claude$|^chatgpt$/i.test(t)) {
    return 'ai';
  }
  return null;
}

function extractSectionWithoutRoleLabel(sectionEl: Element): ArchiveBlock[] {
  const clone = sectionEl.cloneNode(true) as Element;
  clone.querySelectorAll('button, .arch-copy-btn, .copy-btn').forEach((b) => b.remove());
  const roleHeader = clone.querySelector(
    ':scope > .arch-role, :scope > .arch-label, :scope > .arch-role-label, :scope > .arch-who, :scope > .arch-sender, :scope > .role-label'
  );
  if (roleHeader) {
    roleHeader.remove();
  } else {
    const firstChild = clone.firstElementChild;
    if (firstChild && classifyRoleText(firstChild.textContent ?? '') !== null) {
      firstChild.remove();
    }
  }
  return extractBlocksFromContainer(clone);
}

function extractTurnContent(articleEl: Element, index: number): AiSearchArchiveTurn {
  const turnNumAttr =
    articleEl.getAttribute('data-turn') ||
    articleEl.querySelector('.arch-turn-num, .turn-num')?.textContent?.match(/\d+/)?.[0];
  const turnNumber = turnNumAttr ? Number(turnNumAttr) || index + 1 : index + 1;
  const id = articleEl.getAttribute('id')?.trim() || `arch-turn-${turnNumber}-${index}`;

  const timestamp =
    articleEl
      .querySelector('.arch-turn-time, .turn-time, time')
      ?.textContent?.trim() || undefined;

  let userEl = articleEl.querySelector(
    '.arch-user, .arch-query, .arch-question, .arch-msg-user, [data-role="user"], [data-author="user"]'
  );
  let aiEl = articleEl.querySelector(
    '.arch-ai, .arch-answer, .arch-response, .arch-assistant, .arch-msg-ai, [data-role="assistant"], [data-role="ai"], [data-author="ai"], [data-author="assistant"]'
  );

  if (!userEl && !aiEl) {
    const candidateRoot = articleEl.querySelector('.arch-turn-body') ?? articleEl;
    const children = Array.from(candidateRoot.children).filter((ch) => {
      const cls = typeof ch.className === 'string' ? ch.className : '';
      if (/\b(arch-turn-head|arch-turn-header|arch-turn-meta)\b/i.test(cls)) {
        return false;
      }
      if (ch.tagName.toUpperCase() === 'HEADER' || ch.tagName.toUpperCase() === 'BUTTON') {
        return false;
      }
      return true;
    });

    for (const ch of children) {
      const cls = typeof ch.className === 'string' ? ch.className : '';
      const labelEl = ch.querySelector(
        ':scope > .arch-role, :scope > .arch-label, :scope > .arch-role-label, :scope > .arch-who, :scope > h2, :scope > h3, :scope > h4'
      );
      const roleFromLabel = labelEl ? classifyRoleText(labelEl.textContent ?? '') : null;
      if (roleFromLabel === 'user' || /\b(user|query|human)\b/i.test(cls)) {
        if (!userEl) userEl = ch;
      } else if (roleFromLabel === 'ai' || /\b(ai|answer|assistant|response|model)\b/i.test(cls)) {
        if (!aiEl) aiEl = ch;
      }
    }

    if (!userEl && !aiEl && children.length >= 2) {
      userEl = children[0];
      aiEl = children[1];
    } else if (!userEl && !aiEl && children.length === 1) {
      aiEl = children[0];
    }
  }

  const userBlocks = userEl ? extractSectionWithoutRoleLabel(userEl) : [];
  const aiBlocks = aiEl ? extractSectionWithoutRoleLabel(aiEl) : [];

  // Fallback if article had direct text/blocks outside recognized user/ai wrappers
  if (userBlocks.length === 0 && aiBlocks.length === 0) {
    const clone = articleEl.cloneNode(true) as Element;
    clone
      .querySelectorAll('.arch-turn-head, .arch-turn-header, .arch-turn-meta, button')
      .forEach((n) => n.remove());
    aiBlocks.push(...extractBlocksFromContainer(clone));
  }

  const userText = blocksToPlainText(userBlocks).trim();
  const aiText = blocksToPlainText(aiBlocks).trim();
  const searchText = [userText, aiText].filter(Boolean).join('\n').toLowerCase();

  return {
    id,
    sourceIndex: index,
    turnNumber,
    timestamp,
    userBlocks,
    userText,
    aiBlocks,
    aiText,
    searchText,
  };
}

export function parseAiSearchArchive(rawHtml: string): AiSearchArchiveDocument | null {
  if (!isAiSearchArchiveHtml(rawHtml) || typeof DOMParser === 'undefined') {
    return null;
  }

  try {
    const parser = new DOMParser();
    const doc = parser.parseFromString(rawHtml, 'text/html');

    // Remove all scripts immediately from parsed DOM
    doc.querySelectorAll('script, noscript').forEach((s) => s.remove());

    const turnElements = Array.from(doc.querySelectorAll('article.arch-turn'));
    if (turnElements.length === 0) return null;

    // Extract title
    const rawTitleTag = doc.querySelector('title')?.textContent?.trim() ?? '';
    const headerTitleEl = doc.querySelector('.arch-title, header h1, .arch-header h1');
    const rawHeaderTitle = headerTitleEl?.textContent?.trim() ?? '';
    const title =
      cleanAiSearchArchiveTitle(rawTitleTag || rawHeaderTitle) || 'AI Search Archive';

    // Extract metadata from header/outside turns
    let savedAt: string | null = null;
    let sourceUrl: string | null = null;

    const headerScope =
      doc.querySelector('.arch-header, header, .arch-meta') ?? doc.body;

    const explicitDateEl = doc.querySelector(
      '.arch-saved, .arch-date, .arch-time, [data-saved-at], meta[name="saved-at"]'
    );
    if (explicitDateEl) {
      savedAt =
        explicitDateEl.getAttribute('data-saved-at') ||
        explicitDateEl.getAttribute('content') ||
        explicitDateEl.textContent?.replace(/^(?:保存日時|Saved(?:\s+at)?)\s*[:：]\s*/i, '').trim() ||
        null;
    }

    if (!savedAt && headerScope) {
      const metaNodes = Array.from(
        headerScope.querySelectorAll('span, div, p, li, time')
      );
      for (const el of metaNodes) {
        if (el.closest('article.arch-turn')) continue;
        const txt = (el.textContent ?? '').trim();
        if (!txt || txt.length > 80) continue;
        const labeledMatch = txt.match(/^(?:保存日時|アーカイブ日時|Saved(?:\s+at)?)\s*[:：]\s*(.+)$/i);
        if (labeledMatch) {
          savedAt = labeledMatch[1].trim();
          break;
        }
        if (
          el.tagName.toUpperCase() === 'TIME' ||
          /^\d{4}[-/年]\d{1,2}[-/月]\d{1,2}(?:日)?(?:\s+\d{1,2}:\d{2}(?::\d{2})?)?$/.test(txt)
        ) {
          savedAt = txt;
          break;
        }
      }
    }

    const metaSourceUrl = doc
      .querySelector('meta[name="source-url"], [data-source-url], [data-url]')
      ?.getAttribute('content') ||
      doc.querySelector('[data-source-url]')?.getAttribute('data-source-url') ||
      doc.querySelector('[data-url]')?.getAttribute('data-url');

    if (metaSourceUrl && isSafeHttpUrl(metaSourceUrl)) {
      sourceUrl = metaSourceUrl.trim();
    } else if (headerScope) {
      const links = Array.from(headerScope.querySelectorAll('a[href]'));
      for (const a of links) {
        if (a.closest('article.arch-turn')) continue;
        const href = a.getAttribute('href')?.trim() ?? '';
        if (isSafeHttpUrl(href)) {
          sourceUrl = href;
          break;
        }
      }
    }

    const turns = turnElements.map((el, idx) => extractTurnContent(el, idx));

    return {
      title,
      savedAt,
      sourceUrl,
      turns,
    };
  } catch {
    return null;
  }
}

export function extractAiSearchArchivePreviewText(rawHtml: string): string {
  if (typeof DOMParser !== 'undefined') {
    const startMatch = rawHtml.match(ARCH_TURN_TAG_REGEX);
    if (startMatch && startMatch.index !== undefined) {
      const startIdx = startMatch.index;
      const closeIdx = rawHtml.indexOf('</article>', startIdx);
      const rawEnd =
        closeIdx !== -1
          ? closeIdx + '</article>'.length
          : Math.min(rawHtml.length, startIdx + 131072);
      const turnSlice = rawHtml
        .slice(startIdx, Math.min(rawEnd, startIdx + 262144))
        .replace(/data:image\/[^"'\s>]+/gi, 'data:image/png;base64,');

      try {
        const parser = new DOMParser();
        const doc = parser.parseFromString(turnSlice, 'text/html');
        const firstArticle = doc.querySelector('article.arch-turn');
        if (firstArticle) {
          const first = extractTurnContent(firstArticle, 0);
          const cleanLine = (s: string) => s.replace(/\s+/g, ' ').trim();
          const userSnippet = cleanLine(first.userText);
          const aiSnippet = cleanLine(first.aiText);

          let combined = '';
          if (userSnippet && aiSnippet && userSnippet.length < 40) {
            combined = `${userSnippet} — ${aiSnippet}`;
          } else {
            combined = userSnippet || aiSnippet;
          }

          if (combined) {
            return combined.length > 160 ? `${combined.slice(0, 157)}...` : combined;
          }
        }
      } catch {
        // Fall through to lightweight fallback
      }
    }
  }

  const startIdx = rawHtml.search(ARCH_TURN_TAG_REGEX);
  const boundedSlice =
    startIdx !== -1
      ? rawHtml.slice(startIdx, startIdx + 65536)
      : rawHtml.slice(0, 65536);

  // Fallback without DOMParser or empty first turn
  const stripped = boundedSlice
    .replace(/data:image\/[^"'\s>]+/gi, ' ')
    .replace(/<script\b[^>]*>[\s\S]*?<\/script\s*>/gi, ' ')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style\s*>/gi, ' ')
    .replace(/<header\b[^>]*>[\s\S]*?<\/header\s*>/gi, ' ')
    .replace(/<button\b[^>]*>[\s\S]*?<\/button\s*>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/SOLID\s+AI\s+SEARCH\s+ARCHIVER(?:\s*\/\/\s*LIGHTWEIGHT\s+OFFLINE\s+VIEW)?/gi, ' ')
    .replace(/自分の書き込み|AIの回答|プロンプトの中身|TURN\s*\d+/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  return stripped ? stripped.slice(0, 160) : 'AI検索アーカイブ';
}

export function isStandaloneArchiveTimestamp(raw: string): boolean {
  const text = raw.normalize('NFKC').replace(/\s+/g, ' ').trim();
  if (!text || text.length > 48) return false;

  if (
    /^\d{4}年\d{1,2}月\d{1,2}日(?:\s*[(（][日月火水木金土](?:曜日)?[)）]|\s+[日月火水木金土](?:曜日)?)?(?:\s+(?:午前|午後)?\d{1,2}:\d{2}(?::\d{2})?(?:\s*[AP]M)?)?$/i.test(
      text
    )
  ) {
    return true;
  }

  if (
    /^\d{1,2}月\d{1,2}日(?:\s*[(（][日月火水木金土](?:曜日)?[)）]|\s+[日月火水木金土](?:曜日)?)?(?:\s+(?:午前|午後)?\d{1,2}:\d{2}(?::\d{2})?(?:\s*[AP]M)?)?$/i.test(
      text
    )
  ) {
    return true;
  }

  if (
    /^\d{4}[-/.]\d{1,2}[-/.]\d{1,2}(?:[T\s]+(?:午前|午後)?\d{1,2}:\d{2}(?::\d{2})?(?:\s*[AP]M)?Z?)?$/i.test(
      text
    )
  ) {
    return true;
  }

  if (
    /^\d{1,2}[-/]\d{1,2}\s+(?:午前|午後)?\d{1,2}:\d{2}(?::\d{2})?(?:\s*[AP]M)?$/i.test(
      text
    )
  ) {
    return true;
  }

  if (
    /^(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)[a-z]*\s+\d{1,2},?\s+\d{4}(?:,?\s+\d{1,2}:\d{2}(?::\d{2})?(?:\s*[AP]M)?)?$/i.test(
      text
    ) ||
    /^\d{1,2}\s+(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)[a-z]*\s+\d{4}(?:,?\s+\d{1,2}:\d{2}(?::\d{2})?(?:\s*[AP]M)?)?$/i.test(
      text
    )
  ) {
    return true;
  }

  if (
    /^(?:(?:午前|午後|AM|PM)\s*)?\d{1,2}:\d{2}(?::\d{2})?(?:\s*[AP]M)?$/i.test(
      text
    )
  ) {
    return true;
  }

  if (
    /^(?:今日|昨日|Today|Yesterday)(?:\s+at)?\s+(?:午前|午後)?\d{1,2}:\d{2}(?::\d{2})?(?:\s*[AP]M)?$/i.test(
      text
    )
  ) {
    return true;
  }

  return false;
}

export function stripStandaloneArchiveTimestamps(text: string): string {
  if (!text) return '';
  return text
    .split(/\r?\n/)
    .filter((line) => !isStandaloneArchiveTimestamp(line))
    .join('\n')
    .trim();
}

export function extractAiSearchArchiveReadableText(rawHtml: string): string {
  const parsed = parseAiSearchArchive(rawHtml);
  if (parsed && parsed.turns.length > 0) {
    const sections: string[] = [];
    for (const turn of parsed.turns) {
      const userBody = stripStandaloneArchiveTimestamps(turn.userText);
      const aiBody = stripStandaloneArchiveTimestamps(turn.aiText);
      if (userBody) sections.push(userBody);
      if (aiBody) sections.push(aiBody);
    }
    return sections.join('\n\n').trim();
  }
  return extractAiSearchArchivePreviewText(rawHtml);
}

function cleanMarkdownHeadingText(raw: string): string {
  return raw
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

export function extractMarkdownHeadings(
  markdown: string,
  options?: { suppressDuplicateTitle?: boolean; documentTitle?: string }
): MarkdownHeadingItem[] {
  if (!markdown) return [];
  const lines = markdown.split(/\r?\n/);
  const headings: MarkdownHeadingItem[] = [];
  let inCodeBlock = false;
  let skippedDuplicateFirstH1 = false;
  const normalizedDocTitle = options?.documentTitle
    ? cleanMarkdownHeadingText(options.documentTitle)
    : '';

  let firstNonEmptyIdx = 0;
  while (firstNonEmptyIdx < lines.length && !lines[firstNonEmptyIdx].trim()) {
    firstNonEmptyIdx++;
  }

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (line.trimStart().startsWith('```')) {
      inCodeBlock = !inCodeBlock;
      continue;
    }
    if (inCodeBlock) continue;

    const match = line.match(/^(#{1,3})\s+(.+)$/);
    if (!match) continue;

    const level = match[1].length as 1 | 2 | 3;
    const text = cleanMarkdownHeadingText(match[2]);
    if (!text) continue;

    if (
      options?.suppressDuplicateTitle &&
      !skippedDuplicateFirstH1 &&
      i === firstNonEmptyIdx &&
      level === 1 &&
      normalizedDocTitle &&
      text === normalizedDocTitle
    ) {
      skippedDuplicateFirstH1 = true;
      continue;
    }

    headings.push({
      id: `md-h-${i}`,
      lineIndex: i,
      level,
      text,
    });
  }

  return headings;
}

function replaceFirstNumberInElement(
  doc: Document,
  el: Element,
  nextNum: number
): boolean {
  const walker = doc.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  let node = walker.nextNode();
  while (node) {
    const val = node.nodeValue ?? '';
    if (/\d+/.test(val)) {
      node.nodeValue = val.replace(/\d+/, String(nextNum));
      return true;
    }
    node = walker.nextNode();
  }
  return false;
}

function renumberArchiveDocument(doc: Document): void {
  const remaining = Array.from(doc.querySelectorAll('article.arch-turn'));
  const pendingIds: Array<{ el: Element; nextId: string }> = [];

  remaining.forEach((el, idx) => {
    const newNum = idx + 1;
    if (el.hasAttribute('data-turn')) {
      el.setAttribute('data-turn', String(newNum));
    }

    const curId = el.getAttribute('id') ?? '';
    const idMatch = curId.match(/^(arch-turn-|turn-)(\d+)$/i);
    if (idMatch) {
      pendingIds.push({ el, nextId: `${idMatch[1]}${newNum}` });
      el.removeAttribute('id');
    }

    const numEl = el.querySelector('.arch-turn-num, .turn-num');
    if (numEl) {
      replaceFirstNumberInElement(doc, numEl, newNum);
    } else {
      const headBadges = el.querySelectorAll(
        '.arch-turn-head span, .arch-turn-header span, .arch-turn-head button, .arch-turn-header button'
      );
      for (const badge of Array.from(headBadges)) {
        const txt = (badge.textContent ?? '').trim();
        if (/^(?:TURN\s*|#)\d+$/i.test(txt)) {
          replaceFirstNumberInElement(doc, badge, newNum);
          break;
        }
      }
    }
  });

  for (const item of pendingIds) {
    item.el.setAttribute('id', item.nextId);
  }

  const totalCount = remaining.length;
  const countAttrEls = Array.from(doc.querySelectorAll('[data-turn-count]'));
  for (const el of countAttrEls) {
    if (el.closest('article.arch-turn')) continue;
    el.setAttribute('data-turn-count', String(totalCount));
    if (el.children.length === 0 && /\d+/.test(el.textContent ?? '')) {
      replaceFirstNumberInElement(doc, el, totalCount);
    }
  }

  const headerScopes = Array.from(
    doc.querySelectorAll('header, .arch-header, .arch-meta, .arch-stats')
  );
  for (const scope of headerScopes) {
    if (scope.closest('article.arch-turn')) continue;
    const candidates = Array.from(scope.querySelectorAll('*'));
    for (const el of candidates) {
      if (el.closest('article.arch-turn')) continue;
      if (el.children.length > 0) continue;
      const trimmed = (el.textContent ?? '').trim();
      if (!trimmed) continue;
      const isExplicitClass = /\b(arch-turn-count|turn-count)\b/i.test(
        typeof el.className === 'string' ? el.className : ''
      );
      if (
        /^(?:ターン\s*[:：]\s*)\d+$/.test(trimmed) ||
        /^\d+\s*(?:ターン|turns?)$/i.test(trimmed) ||
        (isExplicitClass && /^\d+$/.test(trimmed))
      ) {
        replaceFirstNumberInElement(doc, el, totalCount);
      }
    }
  }
}

function serializeHtmlArchiveDocument(doc: Document, originalHtml: string): string {
  const doctypeMatch = originalHtml.match(/^\s*(<!DOCTYPE[^>]*>\s*)/i);
  const doctype = doctypeMatch ? doctypeMatch[1] : '<!DOCTYPE html>\n';
  return `${doctype}${doc.documentElement.outerHTML}`;
}

export function deleteArchiveTurnsByIndices(
  rawHtml: string,
  indicesToDelete: number[]
): string | null {
  if (!isAiSearchArchiveHtml(rawHtml) || typeof DOMParser === 'undefined') {
    return null;
  }
  const uniqueIndices = Array.from(
    new Set(indicesToDelete.filter((n) => Number.isInteger(n) && n >= 0))
  );
  if (uniqueIndices.length === 0) return null;

  try {
    const parser = new DOMParser();
    const doc = parser.parseFromString(rawHtml, 'text/html');
    const turnElements = Array.from(doc.querySelectorAll('article.arch-turn'));
    if (turnElements.length <= 1) return null;

    const validToRemove = uniqueIndices.filter((i) => i < turnElements.length);
    if (validToRemove.length === 0) return null;
    if (turnElements.length - validToRemove.length < 1) return null;

    for (const idx of validToRemove) {
      turnElements[idx].remove();
    }

    renumberArchiveDocument(doc);
    return serializeHtmlArchiveDocument(doc, rawHtml);
  } catch {
    return null;
  }
}

export function moveArchiveTurnByIndex(
  rawHtml: string,
  fromIndex: number,
  toIndex: number
): string | null {
  if (!isAiSearchArchiveHtml(rawHtml) || typeof DOMParser === 'undefined') {
    return null;
  }
  if (
    !Number.isInteger(fromIndex) ||
    !Number.isInteger(toIndex) ||
    fromIndex === toIndex
  ) {
    return null;
  }

  try {
    const parser = new DOMParser();
    const doc = parser.parseFromString(rawHtml, 'text/html');
    const turnElements = Array.from(doc.querySelectorAll('article.arch-turn'));
    if (
      fromIndex < 0 ||
      fromIndex >= turnElements.length ||
      toIndex < 0 ||
      toIndex >= turnElements.length
    ) {
      return null;
    }

    const movingEl = turnElements[fromIndex];
    const targetEl = turnElements[toIndex];
    const parent = targetEl.parentNode;
    if (!parent) return null;

    if (toIndex < fromIndex) {
      parent.insertBefore(movingEl, targetEl);
    } else {
      parent.insertBefore(movingEl, targetEl.nextSibling);
    }

    renumberArchiveDocument(doc);
    return serializeHtmlArchiveDocument(doc, rawHtml);
  } catch {
    return null;
  }
}
