import { detectStandaloneMediaUrl } from './markdown';

export type MdBlockType =
  | 'p'
  | 'h1'
  | 'h2'
  | 'h3'
  | 'h4'
  | 'ul'
  | 'ol'
  | 'check'
  | 'quote'
  | 'hr'
  | 'code'
  | 'media';

export interface MdBlock {
  type: MdBlockType;
  content: string;
  indent?: number;
  checked?: boolean;
  olNumber?: number;
  lang?: string;
  mediaAlt?: string;
  mediaSrc?: string;
}

export interface MdInlineToken {
  text: string;
  bold?: boolean;
  italic?: boolean;
  code?: boolean;
  linkHref?: string;
}

const INLINE_REGEX = /(`[^`]+`|\*\*[^*]+\*\*|\*[^*]+\*|\[[^\]]+\]\(([^)]+)\))/g;

export function parseInlineTokens(text: string): MdInlineToken[] {
  if (!text) return [];
  const tokens: MdInlineToken[] = [];
  INLINE_REGEX.lastIndex = 0;
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = INLINE_REGEX.exec(text)) !== null) {
    if (match.index > lastIndex) {
      tokens.push({ text: text.slice(lastIndex, match.index) });
    }
    const raw = match[0];
    if (raw.startsWith('`') && raw.endsWith('`') && raw.length >= 2) {
      tokens.push({ text: raw.slice(1, -1), code: true });
    } else if (raw.startsWith('**') && raw.endsWith('**') && raw.length >= 4) {
      tokens.push({ text: raw.slice(2, -2), bold: true });
    } else if (raw.startsWith('*') && raw.endsWith('*') && raw.length >= 2) {
      tokens.push({ text: raw.slice(1, -1), italic: true });
    } else if (raw.startsWith('[')) {
      const linkMatch = raw.match(/^\[([^\]]+)\]\(([^)]+)\)$/);
      if (linkMatch) {
        tokens.push({ text: linkMatch[1], linkHref: linkMatch[2].trim() });
      } else {
        tokens.push({ text: raw });
      }
    }
    lastIndex = match.index + raw.length;
  }

  if (lastIndex < text.length) {
    tokens.push({ text: text.slice(lastIndex) });
  }

  return tokens;
}

function sameTokenStyle(a: MdInlineToken, b: MdInlineToken): boolean {
  return (
    Boolean(a.bold) === Boolean(b.bold) &&
    Boolean(a.italic) === Boolean(b.italic) &&
    Boolean(a.code) === Boolean(b.code) &&
    (a.linkHref ?? '') === (b.linkHref ?? '')
  );
}

export function mergeAdjacentTokens(tokens: MdInlineToken[]): MdInlineToken[] {
  const out: MdInlineToken[] = [];
  for (const tok of tokens) {
    if (!tok.text) continue;
    const prev = out[out.length - 1];
    if (prev && sameTokenStyle(prev, tok) && !tok.linkHref) {
      prev.text += tok.text;
    } else {
      out.push({ ...tok });
    }
  }
  return out;
}

export function serializeInlineTokens(tokens: MdInlineToken[]): string {
  const merged = mergeAdjacentTokens(tokens);
  return merged
    .map((tok) => {
      if (!tok.text) return '';
      if (tok.linkHref) {
        return `[${tok.text}](${tok.linkHref})`;
      }
      if (tok.code) {
        return `\`${tok.text}\``;
      }
      if (tok.bold) {
        return `**${tok.text}**`;
      }
      if (tok.italic) {
        return `*${tok.text}*`;
      }
      return tok.text;
    })
    .join('');
}

export function getInlineVisibleText(content: string): string {
  return parseInlineTokens(content)
    .map((t) => t.text)
    .join('');
}

export function getSelectionBoldState(
  content: string,
  selStart: number,
  selEnd: number
): boolean {
  if (selStart >= selEnd) return false;
  const tokens = parseInlineTokens(content);
  let cursor = 0;
  let coveredAny = false;

  for (const tok of tokens) {
    const tStart = cursor;
    const tEnd = cursor + tok.text.length;
    cursor = tEnd;
    if (tEnd <= selStart || tStart >= selEnd) continue;
    coveredAny = true;
    if (!tok.bold) return false;
  }
  return coveredAny;
}

function splitTokensAtRange(
  tokens: MdInlineToken[],
  selStart: number,
  selEnd: number
): Array<{ token: MdInlineToken; inRange: boolean }> {
  const result: Array<{ token: MdInlineToken; inRange: boolean }> = [];
  let cursor = 0;

  for (const tok of tokens) {
    const len = tok.text.length;
    const tStart = cursor;
    const tEnd = cursor + len;
    cursor = tEnd;

    if (tEnd <= selStart || tStart >= selEnd) {
      result.push({ token: { ...tok }, inRange: false });
      continue;
    }

    const beforeLen = Math.max(0, selStart - tStart);
    const afterStart = Math.min(len, selEnd - tStart);

    if (beforeLen > 0) {
      result.push({
        token: { ...tok, text: tok.text.slice(0, beforeLen) },
        inRange: false,
      });
    }
    if (afterStart > beforeLen) {
      result.push({
        token: { ...tok, text: tok.text.slice(beforeLen, afterStart) },
        inRange: true,
      });
    }
    if (afterStart < len) {
      result.push({
        token: { ...tok, text: tok.text.slice(afterStart) },
        inRange: false,
      });
    }
  }

  return result;
}

export function toggleInlineBoldRange(
  content: string,
  selStart: number,
  selEnd: number
): string {
  if (selStart >= selEnd) return content;
  const targetBold = !getSelectionBoldState(content, selStart, selEnd);
  const tokens = parseInlineTokens(content);
  const split = splitTokensAtRange(tokens, selStart, selEnd);
  const rebuilt: MdInlineToken[] = split.map(({ token, inRange }) => {
    if (!inRange) return token;
    if (token.linkHref || token.code) return token;
    return {
      text: token.text,
      bold: targetBold || undefined,
      italic: targetBold ? undefined : token.italic,
    };
  });
  return serializeInlineTokens(rebuilt);
}

export function clearInlineFormatRange(
  content: string,
  selStart: number,
  selEnd: number
): string {
  const tokens = parseInlineTokens(content);
  if (selStart >= selEnd) {
    return serializeInlineTokens(
      tokens.map((t) =>
        t.linkHref ? t : { text: t.text }
      )
    );
  }
  const split = splitTokensAtRange(tokens, selStart, selEnd);
  return serializeInlineTokens(
    split.map(({ token, inRange }) =>
      !inRange || token.linkHref ? token : { text: token.text }
    )
  );
}

export function transformInlineTextRange(
  content: string,
  selStart: number,
  selEnd: number,
  fn: (text: string) => string
): { nextContent: string; nextEnd: number } {
  const tokens = parseInlineTokens(content);
  const split = splitTokensAtRange(tokens, selStart, selEnd);
  let delta = 0;
  const rebuilt = split.map(({ token, inRange }) => {
    if (!inRange) return token;
    const converted = fn(token.text);
    delta += converted.length - token.text.length;
    return { ...token, text: converted };
  });
  return {
    nextContent: serializeInlineTokens(rebuilt),
    nextEnd: Math.max(selStart, selEnd + delta),
  };
}

export function findVisibleInlineMatches(
  content: string,
  selStart: number,
  selEnd: number,
  query: string
): Array<{ start: number; end: number }> {
  if (!query || selStart >= selEnd) return [];
  const vis = getInlineVisibleText(content);
  const clampedStart = Math.max(0, Math.min(vis.length, selStart));
  const clampedEnd = Math.max(clampedStart, Math.min(vis.length, selEnd));
  if (clampedStart >= clampedEnd) return [];
  const slice = vis.slice(clampedStart, clampedEnd);
  const lowerSlice = slice.toLowerCase();
  const lowerQ = query.toLowerCase();
  if (!lowerQ) return [];
  const matches: Array<{ start: number; end: number }> = [];
  let from = 0;
  while (from <= lowerSlice.length - lowerQ.length) {
    const idx = lowerSlice.indexOf(lowerQ, from);
    if (idx === -1) break;
    matches.push({
      start: clampedStart + idx,
      end: clampedStart + idx + lowerQ.length,
    });
    from = idx + lowerQ.length;
  }
  return matches;
}

export function applyVisibleInlineReplacements(
  content: string,
  replacements: Array<{ start: number; end: number; replaceWith: string }>
): { nextContent: string; delta: number } {
  if (replacements.length === 0) {
    return { nextContent: content, delta: 0 };
  }
  const tokens = parseInlineTokens(content);
  const spans: Array<{ token: MdInlineToken; vStart: number; vEnd: number }> = [];
  let cursor = 0;
  for (const tok of tokens) {
    const vStart = cursor;
    const vEnd = cursor + tok.text.length;
    spans.push({ token: { ...tok }, vStart, vEnd });
    cursor = vEnd;
  }

  let totalDelta = 0;
  const sorted = [...replacements].sort((a, b) => a.start - b.start);

  for (let rIdx = sorted.length - 1; rIdx >= 0; rIdx--) {
    const rep = sorted[rIdx];
    totalDelta += rep.replaceWith.length - (rep.end - rep.start);

    const overlapIndices: number[] = [];
    for (let i = 0; i < spans.length; i++) {
      const sp = spans[i];
      if (sp.vEnd > rep.start && sp.vStart < rep.end) {
        overlapIndices.push(i);
      }
    }
    if (overlapIndices.length === 0) continue;

    const firstIdx = overlapIndices[0];
    const lastIdx = overlapIndices[overlapIndices.length - 1];
    const firstSpan = spans[firstIdx];
    const lastSpan = spans[lastIdx];

    if (firstIdx === lastIdx) {
      const localStart = rep.start - firstSpan.vStart;
      const localEnd = rep.end - firstSpan.vStart;
      firstSpan.token = {
        ...firstSpan.token,
        text:
          firstSpan.token.text.slice(0, localStart) +
          rep.replaceWith +
          firstSpan.token.text.slice(localEnd),
      };
    } else {
      const prefixLen = Math.max(0, rep.start - firstSpan.vStart);
      const suffixStart = Math.max(0, rep.end - lastSpan.vStart);
      const headText =
        firstSpan.token.text.slice(0, prefixLen) + rep.replaceWith;
      const tailText = lastSpan.token.text.slice(suffixStart);

      firstSpan.token = { ...firstSpan.token, text: headText };
      lastSpan.token = { ...lastSpan.token, text: tailText };
      if (lastIdx - firstIdx > 1) {
        spans.splice(firstIdx + 1, lastIdx - firstIdx - 1);
      }
    }
  }

  return {
    nextContent: serializeInlineTokens(spans.map((s) => s.token)),
    delta: totalDelta,
  };
}

export function replaceVisibleInlineRange(
  content: string,
  selStart: number,
  selEnd: number,
  findQuery: string,
  replaceWith: string
): { nextContent: string; nextEnd: number; count: number } {
  const matches = findVisibleInlineMatches(
    content,
    selStart,
    selEnd,
    findQuery
  );
  if (matches.length === 0) {
    return { nextContent: content, nextEnd: selEnd, count: 0 };
  }
  const { nextContent, delta } = applyVisibleInlineReplacements(
    content,
    matches.map((m) => ({
      start: m.start,
      end: m.end,
      replaceWith,
    }))
  );
  return {
    nextContent,
    nextEnd: Math.max(selStart, selEnd + delta),
    count: matches.length,
  };
}

export function splitContentAtVisibleOffset(
  content: string,
  offset: number
): [string, string] {
  if (!content) return ['', ''];
  const tokens = parseInlineTokens(content);
  const split = splitTokensAtRange(tokens, 0, Math.max(0, offset));
  const before: MdInlineToken[] = [];
  const after: MdInlineToken[] = [];
  for (const item of split) {
    if (item.inRange) before.push(item.token);
    else after.push(item.token);
  }
  return [serializeInlineTokens(before), serializeInlineTokens(after)];
}

export function sliceContentVisibleRange(
  content: string,
  selStart: number,
  selEnd: number
): string {
  if (!content || selStart >= selEnd) return '';
  const tokens = parseInlineTokens(content);
  const split = splitTokensAtRange(tokens, selStart, selEnd);
  return serializeInlineTokens(
    split.filter((item) => item.inRange).map((item) => item.token)
  );
}

export function parseMarkdownToBlocks(markdown: string): MdBlock[] {
  if (!markdown) {
    return [{ type: 'p', content: '' }];
  }

  const lines = markdown.split(/\r?\n/);
  const blocks: MdBlock[] = [];
  const olCounters = new Map<number, number>();
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];

    if (line.trimStart().startsWith('```')) {
      olCounters.clear();
      const lang = line.trim().slice(3).trim();
      const codeLines: string[] = [];
      i++;
      while (i < lines.length && !lines[i].trimStart().startsWith('```')) {
        codeLines.push(lines[i]);
        i++;
      }
      if (i < lines.length) i++;
      blocks.push({
        type: 'code',
        lang,
        content: codeLines.join('\n'),
      });
      continue;
    }

    const mediaMatch = line.trim().match(/^!\[([^\]]*)\]\(([^)]+)\)$/);
    if (mediaMatch) {
      olCounters.clear();
      blocks.push({
        type: 'media',
        content: line.trim(),
        mediaAlt: mediaMatch[1],
        mediaSrc: mediaMatch[2].trim(),
      });
      i++;
      continue;
    }

    const standalone = detectStandaloneMediaUrl(line);
    if (standalone) {
      olCounters.clear();
      blocks.push({
        type: 'media',
        content: line.trim(),
        mediaAlt: standalone.kind === 'youtube' ? 'YouTube' : '',
        mediaSrc: standalone.url,
      });
      i++;
      continue;
    }

    if (/^---+$/.test(line.trim())) {
      olCounters.clear();
      blocks.push({ type: 'hr', content: '' });
      i++;
      continue;
    }

    const hMatch = line.match(/^(#{1,4})\s+(.*)$/);
    if (hMatch) {
      olCounters.clear();
      const level = hMatch[1].length;
      const type = (`h${level}`) as MdBlockType;
      blocks.push({ type, content: hMatch[2] });
      i++;
      continue;
    }

    const checkMatch = line.match(/^(\s*)[-*]\s+\[([ xX])\]\s*(.*)$/);
    if (checkMatch) {
      olCounters.clear();
      const indent = Math.min(
        6,
        Math.floor(checkMatch[1].replace(/\t/g, '  ').length / 2)
      );
      blocks.push({
        type: 'check',
        indent,
        checked: checkMatch[2].toLowerCase() === 'x',
        content: checkMatch[3],
      });
      i++;
      continue;
    }

    const ulMatch = line.match(/^(\s*)[-*]\s+(.*)$/);
    if (ulMatch) {
      olCounters.clear();
      const indent = Math.min(
        6,
        Math.floor(ulMatch[1].replace(/\t/g, '  ').length / 2)
      );
      blocks.push({
        type: 'ul',
        indent,
        content: ulMatch[2],
      });
      i++;
      continue;
    }

    const olMatch = line.match(/^(\s*)(\d+)\.\s+(.*)$/);
    if (olMatch) {
      const indent = Math.min(
        6,
        Math.floor(olMatch[1].replace(/\t/g, '  ').length / 2)
      );
      for (const k of Array.from(olCounters.keys())) {
        if (k > indent) olCounters.delete(k);
      }
      const nextNum = (olCounters.get(indent) ?? 0) + 1;
      olCounters.set(indent, nextNum);
      blocks.push({
        type: 'ol',
        indent,
        olNumber: nextNum,
        content: olMatch[3],
      });
      i++;
      continue;
    }

    const quoteMatch = line.match(/^>\s?(.*)$/);
    if (quoteMatch) {
      olCounters.clear();
      blocks.push({
        type: 'quote',
        content: quoteMatch[1],
      });
      i++;
      continue;
    }

    olCounters.clear();
    blocks.push({ type: 'p', content: line });
    i++;
  }

  return blocks.length > 0 ? blocks : [{ type: 'p', content: '' }];
}

export function serializeBlocksToMarkdown(blocks: MdBlock[]): string {
  if (blocks.length === 0) return '';
  const olCounters = new Map<number, number>();
  const lines: string[] = [];

  for (const block of blocks) {
    if (block.type !== 'ol') {
      olCounters.clear();
    }

    switch (block.type) {
      case 'h1':
        lines.push(`# ${block.content}`);
        break;
      case 'h2':
        lines.push(`## ${block.content}`);
        break;
      case 'h3':
        lines.push(`### ${block.content}`);
        break;
      case 'h4':
        lines.push(`#### ${block.content}`);
        break;
      case 'ul': {
        const pad = '  '.repeat(Math.max(0, block.indent ?? 0));
        lines.push(`${pad}- ${block.content}`);
        break;
      }
      case 'ol': {
        const indent = Math.max(0, block.indent ?? 0);
        for (const k of Array.from(olCounters.keys())) {
          if (k > indent) olCounters.delete(k);
        }
        const num = (olCounters.get(indent) ?? 0) + 1;
        olCounters.set(indent, num);
        const pad = '  '.repeat(indent);
        lines.push(`${pad}${num}. ${block.content}`);
        break;
      }
      case 'check': {
        const pad = '  '.repeat(Math.max(0, block.indent ?? 0));
        const box = block.checked ? 'x' : ' ';
        lines.push(`${pad}- [${box}] ${block.content}`);
        break;
      }
      case 'quote':
        lines.push(`> ${block.content}`);
        break;
      case 'hr':
        lines.push('---');
        break;
      case 'code': {
        const lang = block.lang?.trim() ?? '';
        lines.push(`\`\`\`${lang}\n${block.content}\n\`\`\``);
        break;
      }
      case 'media':
        lines.push(block.content);
        break;
      case 'p':
      default:
        lines.push(block.content);
        break;
    }
  }

  return lines.join('\n');
}

export function recomputeOlNumbers(blocks: MdBlock[]): MdBlock[] {
  const olCounters = new Map<number, number>();
  return blocks.map((b) => {
    if (b.type !== 'ol') {
      olCounters.clear();
      return b;
    }
    const indent = Math.max(0, b.indent ?? 0);
    for (const k of Array.from(olCounters.keys())) {
      if (k > indent) olCounters.delete(k);
    }
    const num = (olCounters.get(indent) ?? 0) + 1;
    olCounters.set(indent, num);
    return { ...b, olNumber: num };
  });
}

export interface BlockShortcutMatch {
  type: MdBlockType;
  indent?: number;
  checked?: boolean;
  nextContent: string;
  nextCaretOffset: number;
}

export function detectBlockShortcut(
  rawContent: string,
  caretOffset: number
): BlockShortcutMatch | null {
  const hMatch = rawContent.match(/^(#{1,4})\s(.*)$/);
  if (hMatch) {
    const prefixLen = hMatch[1].length + 1;
    if (caretOffset >= prefixLen) {
      return {
        type: (`h${hMatch[1].length}`) as MdBlockType,
        nextContent: hMatch[2],
        nextCaretOffset: caretOffset - prefixLen,
      };
    }
  }

  const checkMatch = rawContent.match(/^(\s*)(?:[-*]\s+\[([ xX])\]|\[\s?\])\s(.*)$/);
  if (checkMatch) {
    const fullPrefixLen = rawContent.length - checkMatch[3].length;
    if (caretOffset >= fullPrefixLen) {
      const indent = Math.min(
        6,
        Math.floor(checkMatch[1].replace(/\t/g, '  ').length / 2)
      );
      return {
        type: 'check',
        indent,
        checked: (checkMatch[2] ?? '').toLowerCase() === 'x',
        nextContent: checkMatch[3],
        nextCaretOffset: caretOffset - fullPrefixLen,
      };
    }
  }

  const ulMatch = rawContent.match(/^(\s*)[-*]\s(.*)$/);
  if (ulMatch && !/^(\s*)[-*]\s+\[/.test(rawContent)) {
    const fullPrefixLen = rawContent.length - ulMatch[2].length;
    if (caretOffset >= fullPrefixLen) {
      const indent = Math.min(
        6,
        Math.floor(ulMatch[1].replace(/\t/g, '  ').length / 2)
      );
      return {
        type: 'ul',
        indent,
        nextContent: ulMatch[2],
        nextCaretOffset: caretOffset - fullPrefixLen,
      };
    }
  }

  const olMatch = rawContent.match(/^(\s*)\d+\.\s(.*)$/);
  if (olMatch) {
    const fullPrefixLen = rawContent.length - olMatch[2].length;
    if (caretOffset >= fullPrefixLen) {
      const indent = Math.min(
        6,
        Math.floor(olMatch[1].replace(/\t/g, '  ').length / 2)
      );
      return {
        type: 'ol',
        indent,
        nextContent: olMatch[2],
        nextCaretOffset: caretOffset - fullPrefixLen,
      };
    }
  }

  const quoteMatch = rawContent.match(/^>\s(.*)$/);
  if (quoteMatch) {
    if (caretOffset >= 2) {
      return {
        type: 'quote',
        nextContent: quoteMatch[1],
        nextCaretOffset: caretOffset - 2,
      };
    }
  }

  return null;
}

export function splitSuppressedTitlePrefix(
  blocks: MdBlock[],
  documentTitle: string,
  suppressDuplicateTitle: boolean
): { prefixBlocks: MdBlock[]; visibleBlocks: MdBlock[] } {
  if (!suppressDuplicateTitle || blocks.length === 0) {
    return { prefixBlocks: [], visibleBlocks: blocks };
  }

  const normalizedTitle = getInlineVisibleText(documentTitle)
    .replace(/\s+/g, ' ')
    .trim();
  if (!normalizedTitle) {
    return { prefixBlocks: [], visibleBlocks: blocks };
  }

  let firstIdx = 0;
  while (
    firstIdx < blocks.length &&
    blocks[firstIdx].type === 'p' &&
    blocks[firstIdx].content.trim() === ''
  ) {
    firstIdx++;
  }
  if (firstIdx >= blocks.length) {
    return { prefixBlocks: [], visibleBlocks: blocks };
  }

  const firstBlock = blocks[firstIdx];
  if (firstBlock.type !== 'h1') {
    return { prefixBlocks: [], visibleBlocks: blocks };
  }

  const normalizedH1 = getInlineVisibleText(firstBlock.content)
    .replace(/\s+/g, ' ')
    .trim();
  if (normalizedH1 !== normalizedTitle) {
    return { prefixBlocks: [], visibleBlocks: blocks };
  }

  let cutIdx = firstIdx + 1;
  while (
    cutIdx < blocks.length &&
    blocks[cutIdx].type === 'p' &&
    blocks[cutIdx].content.trim() === ''
  ) {
    cutIdx++;
  }

  const prefixBlocks = blocks.slice(0, cutIdx);
  const rest = blocks.slice(cutIdx);
  return {
    prefixBlocks,
    visibleBlocks: rest.length > 0 ? rest : [{ type: 'p', content: '' }],
  };
}

export function mergePrefixAndVisibleBlocks(
  prefixBlocks: MdBlock[],
  visibleBlocks: MdBlock[]
): MdBlock[] {
  if (prefixBlocks.length === 0) return visibleBlocks;
  const lastPrefix = prefixBlocks[prefixBlocks.length - 1];
  const isSingleEmptyVisible =
    visibleBlocks.length === 1 &&
    visibleBlocks[0].type === 'p' &&
    visibleBlocks[0].content === '';
  if (
    isSingleEmptyVisible &&
    lastPrefix?.type === 'p' &&
    lastPrefix.content === ''
  ) {
    return prefixBlocks;
  }
  return [...prefixBlocks, ...visibleBlocks];
}

