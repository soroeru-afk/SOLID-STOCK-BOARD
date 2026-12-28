export function toggleCase(text: string): string {
  const hasLower = /[a-z]/.test(text);
  return hasLower ? text.toUpperCase() : text.toLowerCase();
}

export function toggleHalfFullWidth(text: string): string {
  const hasFull = /[！-～　]/.test(text);
  if (hasFull) {
    return text
      .replace(/　/g, ' ')
      .replace(/[！-～]/g, (ch) =>
        String.fromCharCode(ch.charCodeAt(0) - 0xfee0)
      );
  }
  return text
    .replace(/ /g, '　')
    .replace(/[!-~]/g, (ch) =>
      String.fromCharCode(ch.charCodeAt(0) + 0xfee0)
    );
}

export function toggleHiraganaKatakana(text: string): string {
  const hasHiragana = /[\u3041-\u3096]/.test(text);
  if (hasHiragana) {
    return text.replace(/[\u3041-\u3096]/g, (ch) =>
      String.fromCharCode(ch.charCodeAt(0) + 0x60)
    );
  }
  return text.replace(/[\u30a1-\u30f6]/g, (ch) =>
    String.fromCharCode(ch.charCodeAt(0) - 0x60)
  );
}

export function stripHtmlTags(text: string): string {
  return text
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>/gi, '\n')
    .replace(/<[^>]+>/g, '');
}

export function stripMarkdownSyntax(text: string): string {
  return text
    .replace(/^```[\s\S]*?\n|```$/gm, '')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/^>\s?/gm, '')
    .replace(/^[-*]\s+\[[ xX]\]\s+/gm, '')
    .replace(/^[-*]\s+/gm, '')
    .replace(/^\d+\.\s+/gm, '')
    .replace(/!\[([^\]]*)\]\([^)]+\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .replace(/`([^`]+)`/g, '$1');
}

export function cleanWhitespaceAndBreaks(text: string): string {
  return text
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((line) => line.replace(/[ \t]+$/g, ''))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function cleanAllText(text: string): string {
  return cleanWhitespaceAndBreaks(stripHtmlTags(text));
}

const HTML_BLOCK_TAG_RE =
  /<\/?(?:p|div|li|h[1-6]|blockquote|tr|section|article|header|footer|aside|main|nav|pre|ul|ol|dl|dt|dd|table|figure|figcaption)\b[^>]*>/gi;
const HTML_ANY_TAG_RE = /<\/?[a-zA-Z][a-zA-Z0-9:-]*(?:\s+[^<>]*)?\/?>/g;
const CITATION_ONLY_RE = /^(?:\+\d+|\[\d+\])(?:\s+(?:\+\d+|\[\d+\]))*$/;
const TIMESTAMP_ONLY_RE = /^\[?(\d{1,2}:\d{2}(?::\d{2})?)\]?$/;
const INTEGRATED_TIMESTAMP_SPEAKER_RE =
  /^\[\d{1,2}:\d{2}(?::\d{2})?\]\s+\S+[:：]/;
const SPEAKER_LINE_RE =
  /^(?:(?:User|ChatGPT|Assistant|Gemini|Claude|Copilot|Perplexity|Grok|GPT|You|Me|MGR|Manager|カオル|AI|Antigravity|Model|System|Bot|あなた|ユーザー|アシスタント|質問者|回答者)\s*[:：]|(?:You|ChatGPT|Claude|Gemini)\s+said\s*[:：]?)/i;
const BULLET_LINE_RE =
  /^(?:・|[-*•●○▪▫](?![-*])|\d{1,3}(?:\.(?!\d)|[)）]))/;
const HEADING_SUFFIXES = [
  '概要',
  'まとめ',
  'について',
  '方法',
  '原因',
  '対策',
  '手順',
  'ポイント',
  'メモ',
  '注意',
  'ヒント',
  'ステップ',
  '理由',
  '背景',
  '目的',
  '結論',
  'でした',
  'ました',
  'です',
  'さい',
];

type ChatLineKind =
  | 'empty'
  | 'speaker'
  | 'bullet'
  | 'heading'
  | 'label'
  | 'codefence'
  | 'body';

function decodeBasicHtmlEntities(text: string): string {
  return text
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'");
}

function classifyChatLine(line: string): ChatLineKind {
  if (line === '') return 'empty';
  if (/^```/.test(line)) return 'codefence';
  if (
    INTEGRATED_TIMESTAMP_SPEAKER_RE.test(line) ||
    SPEAKER_LINE_RE.test(line)
  ) {
    return 'speaker';
  }
  if (BULLET_LINE_RE.test(line)) return 'bullet';
  if (
    line.length <= 15 &&
    /[:：]/.test(line) &&
    !/^https?:\/\//i.test(line)
  ) {
    return 'label';
  }
  if (
    /^#/.test(line) ||
    (line.length <= 30 &&
      HEADING_SUFFIXES.some((suffix) => line.endsWith(suffix))) ||
    (line.length < 25 && !line.includes('。')) ||
    line.length < 15
  ) {
    return 'heading';
  }
  return 'body';
}

const GEMINI_OPEN_TOGGLE_RE =
  /^(?:[▼▽▾▸▶►▲△◁◀•*\-]+\s*)*(?:コードを開く|Show code|Expand code)\s*$/i;
const GEMINI_COPY_FOOTER_RE =
  /^(?:コードをコピー|コンテンツをコピー|プロンプトをコピー|コードは注意してご使用ください[。.]?|Copy code|Copy content|Use code with caution\.?)\s*$/i;

const GEMINI_BLOCK_HEADER_LANG_MAP: Record<string, string> = {
  テキスト: 'prompt',
  text: 'prompt',
  plaintext: 'prompt',
  'plain text': 'prompt',
  プロンプト: 'prompt',
  prompt: 'prompt',
  コード: 'code',
  code: 'code',
  markdown: 'markdown',
  md: 'markdown',
  python: 'python',
  py: 'python',
  javascript: 'javascript',
  js: 'javascript',
  typescript: 'typescript',
  ts: 'typescript',
  tsx: 'tsx',
  jsx: 'jsx',
  json: 'json',
  html: 'html',
  css: 'css',
  sql: 'sql',
  bash: 'bash',
  sh: 'bash',
  shell: 'bash',
  powershell: 'powershell',
  yaml: 'yaml',
  yml: 'yaml',
  xml: 'xml',
  csv: 'csv',
  svg: 'svg',
  go: 'go',
  rust: 'rust',
  java: 'java',
  'c++': 'cpp',
  cpp: 'cpp',
  'c#': 'csharp',
  php: 'php',
  ruby: 'ruby',
  swift: 'swift',
  kotlin: 'kotlin',
  gas: 'javascript',
  'google apps script': 'javascript',
  'apps script': 'javascript',
};

function matchGeminiCollapseToggle(trimmedLine: string): string | null {
  if (!trimmedLine) return null;
  const cleaned = trimmedLine
    .replace(/^#{1,6}\s+/, '')
    .replace(/^(?:[▼▽▾▸▶►▲△◁◀•*\-]+\s*)+/, '')
    .trim();
  const jpMatch = cleaned.match(
    /^(?:(?:(?:[▼▽▾▸▶►▲△◁◀•*\-]+\s*)*コードを開く\s+)?コードを折りたたむ)\s*(.*)$/
  );
  if (jpMatch) {
    return (jpMatch[1] ?? '').trim();
  }
  const enMatch = cleaned.match(
    /^(?:Hide code|Collapse code|Hide prompt)(?:\s+(.*))?$/i
  );
  if (enMatch) {
    return (enMatch[1] ?? '').trim();
  }
  return null;
}

function looksLikeMarkdownDocumentToUnwrap(lines: string[]): boolean {
  let hasAtxHeading = false;
  let hasTableSep = false;
  let hasTableRow = false;
  let blockCues = 0;
  let inInnerFence = false;

  for (const line of lines) {
    const t = line.trim();
    if (/^[ ]{0,3}(?:`{3,}|~{3,})/.test(t)) {
      inInnerFence = !inInnerFence;
      continue;
    }
    if (inInnerFence || !t) continue;
    if (/^#{1,6}\s+\S/.test(t)) {
      hasAtxHeading = true;
      blockCues++;
    } else if (/^\|[\s:|-]+\|$/.test(t) && t.includes('---')) {
      hasTableSep = true;
      blockCues++;
    } else if (/^\|.+\|$/.test(t)) {
      hasTableRow = true;
    } else if (/^(?:[-*+]\s+\S|\d+\.\s+\S|>\s+\S|---+$)/.test(t)) {
      blockCues++;
    }
  }
  return hasAtxHeading || (hasTableRow && hasTableSep) || blockCues >= 2;
}

function unwrapMarkdownFences(text: string): string {
  if (!text || !/^[ ]{0,3}(?:`{3,}|~{3,})/m.test(text)) return text;

  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  const out: string[] = [];
  let i = 0;

  while (i < lines.length) {
    const rawLine = lines[i];
    const openMatch = rawLine.match(/^[ ]{0,3}(`{3,}|~{3,})(.*)$/);
    if (
      openMatch &&
      !(openMatch[1][0] === '`' && openMatch[2].includes('`'))
    ) {
      const fenceChar = openMatch[1][0] as '`' | '~';
      const fenceLen = openMatch[1].length;
      const lang = openMatch[2].trim().toLowerCase();

      const inner: string[] = [];
      let j = i + 1;
      let closed = false;
      while (j < lines.length) {
        const cand = lines[j];
        const closeMatch = cand.match(/^[ ]{0,3}(`{3,}|~{3,})[ \t]*$/);
        if (
          closeMatch &&
          closeMatch[1][0] === fenceChar &&
          closeMatch[1].length >= fenceLen
        ) {
          closed = true;
          j++;
          break;
        }
        inner.push(cand);
        j++;
      }

      const prevCheckOut = [...out];
      while (
        prevCheckOut.length > 0 &&
        prevCheckOut[prevCheckOut.length - 1].trim() === ''
      ) {
        prevCheckOut.pop();
      }
      const prevHeader =
        prevCheckOut.length > 0 ? prevCheckOut[prevCheckOut.length - 1].trim() : '';
      const hasMarkdownHeaderAbove = /^(?:#{1,6}\s+)?(?:markdown|md)\s*$/i.test(
        prevHeader
      );

      const isUnwrapTarget =
        closed &&
        (lang === 'markdown' ||
          lang === 'md' ||
          ((lang === 'prompt' || lang === '') && hasMarkdownHeaderAbove)) &&
        looksLikeMarkdownDocumentToUnwrap(inner);

      if (isUnwrapTarget) {
        if (hasMarkdownHeaderAbove) {
          while (out.length > 0 && out[out.length - 1].trim() === '') {
            out.pop();
          }
          if (out.length > 0) {
            out.pop();
          }
        }
        while (out.length > 0 && out[out.length - 1].trim() === '') {
          out.pop();
        }
        const repaired = inner.map((l) =>
          l.replace(/^\*\*(\|)\*\*:\s*/, '| ')
        );
        if (out.length > 0) out.push('');
        out.push(...repaired);
        if (j < lines.length && lines[j].trim() !== '') {
          out.push('');
        }
        i = j;
        continue;
      }

      out.push(rawLine, ...inner);
      if (closed) out.push(lines[j - 1]);
      i = j;
      continue;
    }

    out.push(rawLine);
    i++;
  }

  return out.join('\n');
}

export function hasGeminiCollapsibleMarker(text: string): boolean {
  if (!text) return false;
  return text
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .some((line) => matchGeminiCollapseToggle(line.trim()) !== null);
}

export function normalizeGeminiCollapsibleBlocks(text: string): string {
  if (!text || !hasGeminiCollapsibleMarker(text)) return text;

  const lines = text.replace(/\r\n?/g, '\n').replace(/\u200B/g, '').split('\n');
  const out: string[] = [];
  let i = 0;
  let outerFenceChar: '`' | '~' | null = null;
  let outerFenceLen = 0;

  while (i < lines.length) {
    const rawLine = lines[i];
    const trimmed = rawLine.trim();

    if (outerFenceChar) {
      out.push(rawLine);
      const closeMatch = rawLine.match(/^[ ]{0,3}(`{3,}|~{3,})[ \t]*$/);
      if (
        closeMatch &&
        closeMatch[1][0] === outerFenceChar &&
        closeMatch[1].length >= outerFenceLen
      ) {
        outerFenceChar = null;
        outerFenceLen = 0;
      }
      i++;
      continue;
    }

    const openMatch = rawLine.match(/^[ ]{0,3}(`{3,}|~{3,})(.*)$/);
    if (
      openMatch &&
      !(openMatch[1][0] === '`' && openMatch[2].includes('`'))
    ) {
      outerFenceChar = openMatch[1][0] as '`' | '~';
      outerFenceLen = openMatch[1].length;
      out.push(rawLine);
      i++;
      continue;
    }

    const inlineRemainder = matchGeminiCollapseToggle(trimmed);
    if (inlineRemainder !== null) {
      let fenceLang = 'prompt';

      const trimOutTrailingNoise = () => {
        while (out.length > 0 && out[out.length - 1].trim() === '') {
          out.pop();
        }
        while (out.length > 0 && GEMINI_OPEN_TOGGLE_RE.test(out[out.length - 1].trim())) {
          out.pop();
          while (out.length > 0 && out[out.length - 1].trim() === '') {
            out.pop();
          }
        }
      };

      trimOutTrailingNoise();

      // Check if immediately preceding non-empty line is Gemini's card label (e.g. "text", "テキスト", "コード", "Python")
      if (out.length > 0) {
        const prevTrim = out[out.length - 1].trim();
        const mapped = GEMINI_BLOCK_HEADER_LANG_MAP[prevTrim.toLowerCase()];
        if (mapped) {
          fenceLang = mapped === 'code' ? '' : mapped;
          out.pop();
          trimOutTrailingNoise();
        }
      }

      const captured: string[] = [];
      if (inlineRemainder) {
        captured.push(inlineRemainder);
      }

      let j = i + 1;
      if (captured.length === 0) {
        while (j < lines.length && lines[j].trim() === '') {
          j++;
        }
      }

      let innerFenceChar: '`' | '~' | null = null;
      let innerFenceLen = 0;
      let consumedFooter = false;

      while (j < lines.length) {
        const cand = lines[j];
        const candTrim = cand.trim();

        if (innerFenceChar) {
          captured.push(cand);
          const closeMatch = cand.match(/^[ ]{0,3}(`{3,}|~{3,})[ \t]*$/);
          if (
            closeMatch &&
            closeMatch[1][0] === innerFenceChar &&
            closeMatch[1].length >= innerFenceLen
          ) {
            innerFenceChar = null;
            innerFenceLen = 0;
          }
          j++;
          continue;
        }

        const innerOpen = cand.match(/^[ ]{0,3}(`{3,}|~{3,})(.*)$/);
        if (
          innerOpen &&
          !(innerOpen[1][0] === '`' && innerOpen[2].includes('`'))
        ) {
          innerFenceChar = innerOpen[1][0] as '`' | '~';
          innerFenceLen = innerOpen[1].length;
          captured.push(cand);
          j++;
          continue;
        }

        if (GEMINI_COPY_FOOTER_RE.test(candTrim)) {
          consumedFooter = true;
          j++;
          while (
            j < lines.length &&
            (lines[j].trim() === '' || GEMINI_COPY_FOOTER_RE.test(lines[j].trim()))
          ) {
            if (GEMINI_COPY_FOOTER_RE.test(lines[j].trim())) {
              j++;
            } else {
              break;
            }
          }
          break;
        }

        if (matchGeminiCollapseToggle(candTrim) !== null) {
          // Unwind any trailing blank lines + header label belonging to the next collapsible block
          let k = captured.length - 1;
          while (k >= 0 && captured[k].trim() === '') k--;
          if (
            k >= 0 &&
            GEMINI_BLOCK_HEADER_LANG_MAP[captured[k].trim().toLowerCase()]
          ) {
            captured.length = k;
            while (j > i + 1 && lines[j - 1].trim() === '') j--;
            if (j > i + 1) j--;
          }
          break;
        }

        const prevWasBlank =
          captured.length === 0 || captured[captured.length - 1].trim() === '';
        if (
          INTEGRATED_TIMESTAMP_SPEAKER_RE.test(candTrim) ||
          SPEAKER_LINE_RE.test(candTrim) ||
          (prevWasBlank &&
            /^(?:Gemini|ChatGPT|Claude|Copilot|Perplexity|Grok|Assistant)$/i.test(
              candTrim
            ))
        ) {
          break;
        }

        captured.push(cand);
        j++;
      }

      while (captured.length > 0 && captured[0].trim() === '') {
        captured.shift();
      }
      while (captured.length > 0 && captured[captured.length - 1].trim() === '') {
        captured.pop();
      }

      if (captured.length > 0) {
        if (
          fenceLang === 'markdown' &&
          looksLikeMarkdownDocumentToUnwrap(captured)
        ) {
          if (out.length > 0 && out[out.length - 1].trim() !== '') {
            out.push('');
          }
          out.push(...captured);
          if (j < lines.length && lines[j].trim() !== '') {
            out.push('');
          }
        } else {
          let maxRun = 2;
          for (const cLine of captured) {
            const runs = cLine.match(/`+/g);
            if (runs) {
              for (const r of runs) {
                if (r.length > maxRun) maxRun = r.length;
              }
            }
          }
          const fence = '`'.repeat(Math.max(3, maxRun + 1));
          if (out.length > 0 && out[out.length - 1].trim() !== '') {
            out.push('');
          }
          out.push(`${fence}${fenceLang}`);
          out.push(...captured);
          out.push(fence);
          if (j < lines.length && lines[j].trim() !== '') {
            out.push('');
          }
        }
      } else if (consumedFooter) {
        // Nothing captured before footer
      }

      i = j;
      continue;
    }

    out.push(rawLine);
    i++;
  }

  return out.join('\n');
}

export function formatChatLog(text: string): string {
  // (1) 前処理: 改行統一・ゼロ幅スペース除去・HTMLタグ除去（ブロック要素ごとの改行保持）・各行トリム
  let work = text.replace(/\r\n?/g, '\n').replace(/\u200B/g, '');

  if (HTML_ANY_TAG_RE.test(work)) {
    HTML_ANY_TAG_RE.lastIndex = 0;
    work = work
      .replace(/<!--[\s\S]*?-->/g, '')
      .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, '')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<hr\s*\/?>/gi, '\n')
      .replace(
        /<\/(?:p|div|li|h[1-6]|blockquote|tr|dt|dd)>\s*<(?:p|div|li|h[1-6]|blockquote|tr|dt|dd)\b[^>]*>/gi,
        '\n'
      )
      .replace(HTML_BLOCK_TAG_RE, '\n')
      .replace(HTML_ANY_TAG_RE, '');
    work = decodeBasicHtmlEntities(work);
  }

  work = normalizeGeminiCollapsibleBlocks(work);

  let fenceCharPre: '`' | '~' | null = null;
  let fenceLenPre = 0;
  const trimmedLines = work.split('\n').map((rawLine) => {
    const t = rawLine.trim();
    if (fenceCharPre) {
      const closeM = rawLine.match(/^[ ]{0,3}(`{3,}|~{3,})[ \t]*$/);
      if (closeM && closeM[1][0] === fenceCharPre && closeM[1].length >= fenceLenPre) {
        fenceCharPre = null;
        fenceLenPre = 0;
        return t;
      }
      return rawLine.replace(/[ \t]+$/g, '');
    }
    const openM = rawLine.match(/^[ ]{0,3}(`{3,}|~{3,})(.*)$/);
    if (openM && !(openM[1][0] === '`' && openM[2].includes('`'))) {
      fenceCharPre = openM[1][0] as '`' | '~';
      fenceLenPre = openM[1].length;
      return t;
    }
    return t;
  });

  // (2) 引用・注釈番号の結合（+1 / [1] 等の単独行を直前の非空行末尾へ半角スペース挟みで連結）
  const step2: string[] = [];
  let fenceChar2: '`' | '~' | null = null;
  let fenceLen2 = 0;
  for (const line of trimmedLines) {
    if (fenceChar2) {
      step2.push(line);
      const closeM = line.match(/^[ ]{0,3}(`{3,}|~{3,})[ \t]*$/);
      if (closeM && closeM[1][0] === fenceChar2 && closeM[1].length >= fenceLen2) {
        fenceChar2 = null;
        fenceLen2 = 0;
      }
      continue;
    }
    const openM = line.match(/^[ ]{0,3}(`{3,}|~{3,})(.*)$/);
    if (openM && !(openM[1][0] === '`' && openM[2].includes('`'))) {
      fenceChar2 = openM[1][0] as '`' | '~';
      fenceLen2 = openM[1].length;
      step2.push(line);
      continue;
    }
    if (CITATION_ONLY_RE.test(line)) {
      let lastNonEmptyIdx = -1;
      for (let j = step2.length - 1; j >= 0; j--) {
        if (step2[j] !== '') {
          lastNonEmptyIdx = j;
          break;
        }
      }
      if (lastNonEmptyIdx !== -1) {
        step2[lastNonEmptyIdx] = `${step2[lastNonEmptyIdx]} ${line}`;
        step2.length = lastNonEmptyIdx + 1;
      } else {
        step2.push(line);
      }
    } else {
      step2.push(line);
    }
  }

  // (3) 時刻ログの1行統合（時刻のみの行 + 名前 + 本文 -> [12:34] 名前: 本文）
  const step3: string[] = [];
  let fenceChar3: '`' | '~' | null = null;
  let fenceLen3 = 0;
  for (let i = 0; i < step2.length; i++) {
    const line = step2[i];
    if (fenceChar3) {
      step3.push(line);
      const closeM = line.match(/^[ ]{0,3}(`{3,}|~{3,})[ \t]*$/);
      if (closeM && closeM[1][0] === fenceChar3 && closeM[1].length >= fenceLen3) {
        fenceChar3 = null;
        fenceLen3 = 0;
      }
      continue;
    }
    const openM = line.match(/^[ ]{0,3}(`{3,}|~{3,})(.*)$/);
    if (openM && !(openM[1][0] === '`' && openM[2].includes('`'))) {
      fenceChar3 = openM[1][0] as '`' | '~';
      fenceLen3 = openM[1].length;
      step3.push(line);
      continue;
    }
    const timeMatch = line.match(TIMESTAMP_ONLY_RE);
    if (timeMatch) {
      let nameIdx = i + 1;
      if (nameIdx < step2.length && step2[nameIdx] === '') {
        nameIdx += 1;
      }
      if (
        nameIdx < step2.length &&
        step2[nameIdx] !== '' &&
        !TIMESTAMP_ONLY_RE.test(step2[nameIdx])
      ) {
        let bodyIdx = nameIdx + 1;
        if (bodyIdx < step2.length && step2[bodyIdx] === '') {
          bodyIdx += 1;
        }
        if (
          bodyIdx < step2.length &&
          step2[bodyIdx] !== '' &&
          !TIMESTAMP_ONLY_RE.test(step2[bodyIdx])
        ) {
          const cleanName = step2[nameIdx].replace(/[:：]\s*$/, '').trim();
          if (cleanName) {
            step3.push(`[${timeMatch[1]}] ${cleanName}: ${step2[bodyIdx]}`);
            i = bodyIdx;
            continue;
          }
        }
      }
    }
    step3.push(line);
  }

  // (4) ブロック判定と空行によるメリハリ付け
  const step4: string[] = [];
  let prevContentKind: ChatLineKind | null = null;
  let fenceChar4: '`' | '~' | null = null;
  let fenceLen4 = 0;

  for (const line of step3) {
    if (fenceChar4) {
      step4.push(line);
      const closeM = line.match(/^[ ]{0,3}(`{3,}|~{3,})[ \t]*$/);
      if (closeM && closeM[1][0] === fenceChar4 && closeM[1].length >= fenceLen4) {
        fenceChar4 = null;
        fenceLen4 = 0;
        prevContentKind = 'codefence';
      }
      continue;
    }
    const openM = line.match(/^[ ]{0,3}(`{3,}|~{3,})(.*)$/);
    if (openM && !(openM[1][0] === '`' && openM[2].includes('`'))) {
      if (
        prevContentKind !== null &&
        step4.length > 0 &&
        step4[step4.length - 1] !== ''
      ) {
        step4.push('');
      }
      step4.push(line);
      fenceChar4 = openM[1][0] as '`' | '~';
      fenceLen4 = openM[1].length;
      prevContentKind = 'codefence';
      continue;
    }

    const kind = classifyChatLine(line);
    if (kind === 'empty') {
      step4.push('');
      continue;
    }

    if (
      prevContentKind !== null &&
      step4.length > 0 &&
      step4[step4.length - 1] !== ''
    ) {
      const needsBlankBefore =
        kind === 'speaker' ||
        kind === 'heading' ||
        (kind === 'bullet' && prevContentKind !== 'bullet') ||
        (kind === 'label' && prevContentKind !== 'label') ||
        (kind === 'body' &&
          (prevContentKind === 'heading' ||
            prevContentKind === 'label' ||
            prevContentKind === 'bullet' ||
            prevContentKind === 'codefence'));

      if (needsBlankBefore) {
        step4.push('');
      }
    }

    step4.push(line);
    prevContentKind = kind;
  }

  // (5) 仕上げ: 3つ以上の連続改行を2つ（空行1行分）に統一し、前後空白を除去
  return step4
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

const MD_RULE_LINE_RE =
  /^(?:[-_=~─━═・･*＊]{4,}|(?:[-*]\s*){3,})$/;
const MD_SETEXT_UNDERLINE_RE = /^(?:={3,}|-{3,}|─{3,}|━{3,}|═{3,})$/;
const MD_DECOR_MAJOR_RE = /^[■◆★◎❖]\s*(.+)$/;
const MD_DECOR_MINOR_RE = /^[▼▽▶▷◇]\s*(.+)$/;
const MD_BULLET_CHAR_RE = /^([ \t]*)(?:・|[-*•●○▪▫‣⁃](?![-*]))\s*(.+)$/;
const MD_SINGLE_BULLET_MARKER_RE = /^[●□]\s+(.+)$/;
const MD_CHECKBOX_LINE_RE = /^([ \t]*)(?:□|\[([ xX])\])\s+(.+)$/;
const MD_NUMBERED_ITEM_RE =
  /^([ \t]*)(?:\((\d{1,3})\)|（(\d{1,3})）|(\d{1,3})(?:\.(?!\d)|[)）]))\s+(.+)$/;
const MD_CIRCLED_NUMS = '①②③④⑤⑥⑦⑧⑨⑩⑪⑫⑬⑭⑮⑯⑰⑱⑲⑳';
const MD_FULL_BRACKET_TITLE_RE =
  /^(?:【([^】]{1,48})】|《([^》]{1,48})》|〔([^〕]{1,48})〕|［([^］]{1,48})］)$/;
const MD_CHAPTER_HEADING_RE =
  /^(?:第[0-9０-９一二三四五六七八九十]+[章節部編項](?:[\s:：・].*)?|(?:Chapter|Part|Section|Step|ステップ|フェーズ|Phase)\s*[0-9０-９]+(?:[\s:：.\-].*)?)$/i;
const MD_USER_SPEAKER_RE =
  /^(?:(User|You|Me|MGR|Manager|Prompt|Question|Q|あなた|ユーザー|自分|質問者|質問|プロンプト|カオル)(?:\s*(?:said|の質問))?)\s*[:：]?\s*(.*)$/i;
const MD_AI_SPEAKER_RE =
  /^(?:(ChatGPT|Assistant|Gemini|Claude|Copilot|Perplexity|Grok|GPT|AI|Antigravity|Model|Bot|Answer|A|アシスタント|回答者|回答)(?:\s*(?:said|の回答))?)\s*[:：]?\s*(.*)$/i;
const MD_GENERIC_TIMESTAMP_SPEAKER_RE =
  /^\[(\d{1,2}:\d{2}(?::\d{2})?)\]\s+([^:：\n]{1,28})[:：]\s*(.*)$/;
const MD_GREETING_RE =
  /^(?:以上(?:です)?|よろしくお願いします|よろしくお願いいたします|ありがとうございました|ありがとうございます|お疲れ様です|おつかれさまです|承知しました|了解です|確認しました)[。！!]*$/;
const MD_EXTRA_HEADING_SUFFIXES = [
  ...HEADING_SUFFIXES,
  'とは',
  '一覧',
  '詳細',
  '課題',
  '比較',
  'メリット',
  'デメリット',
  '流れ',
  'ルール',
  '前提',
  '補足',
  '参考',
  '設定',
  '確認',
  '結果',
  '構成',
  '仕様',
  '設計',
  '対応',
  '変更点',
  '修正点',
];

function stripHtmlOutsideCodeFences(text: string): string {
  if (!HTML_ANY_TAG_RE.test(text)) {
    HTML_ANY_TAG_RE.lastIndex = 0;
    return text;
  }
  HTML_ANY_TAG_RE.lastIndex = 0;

  const lines = text.split('\n');
  const out: string[] = [];
  let nonCodeBuffer: string[] = [];
  let fenceChar: '`' | '~' | null = null;
  let fenceLen = 0;

  const flushNonCode = () => {
    if (nonCodeBuffer.length === 0) return;
    let chunk = nonCodeBuffer.join('\n');
    if (HTML_ANY_TAG_RE.test(chunk)) {
      HTML_ANY_TAG_RE.lastIndex = 0;
      chunk = chunk
        .replace(/<!--[\s\S]*?-->/g, '')
        .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, '')
        .replace(/<br\s*\/?>/gi, '\n')
        .replace(/<hr\s*\/?>/gi, '\n---\n')
        .replace(
          /<\/(?:p|div|li|h[1-6]|blockquote|tr|dt|dd)>\s*<(?:p|div|li|h[1-6]|blockquote|tr|dt|dd)\b[^>]*>/gi,
          '\n'
        )
        .replace(HTML_BLOCK_TAG_RE, '\n')
        .replace(HTML_ANY_TAG_RE, '');
      chunk = decodeBasicHtmlEntities(chunk);
    } else {
      HTML_ANY_TAG_RE.lastIndex = 0;
    }
    out.push(chunk);
    nonCodeBuffer = [];
  };

  for (const line of lines) {
    const trimmed = line.trim();
    if (fenceChar) {
      out.push(line);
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
    if (openMatch && !(openMatch[1][0] === '`' && openMatch[2].includes('`'))) {
      flushNonCode();
      fenceChar = openMatch[1][0] as '`' | '~';
      fenceLen = openMatch[1].length;
      out.push(trimmed);
      continue;
    }
    nonCodeBuffer.push(line);
  }
  flushNonCode();
  return out.join('\n');
}

function normalizeIndentPrefix(rawIndent: string): string {
  if (!rawIndent) return '';
  let spaces = 0;
  for (const ch of rawIndent) {
    spaces += ch === '\t' ? 2 : 1;
  }
  const level = Math.min(3, Math.floor(spaces / 2));
  return '  '.repeat(level);
}

interface ParsedSpeakerInfo {
  role: 'user' | 'ai' | 'generic';
  label: string;
  inlineBody: string;
}

function parseSpeakerLine(
  trimmedLine: string,
  allowBareAiName: boolean
): ParsedSpeakerInfo | null {
  if (!trimmedLine) return null;

  const tsMatch = trimmedLine.match(MD_GENERIC_TIMESTAMP_SPEAKER_RE);
  if (tsMatch) {
    const label = `[${tsMatch[1]}] ${tsMatch[2].trim()}`;
    return {
      role: 'generic',
      label,
      inlineBody: tsMatch[3].trim(),
    };
  }

  const userMatch = trimmedLine.match(MD_USER_SPEAKER_RE);
  if (userMatch) {
    const hasDelimiter =
      /[:：]/.test(trimmedLine) || /\bsaid\b|の質問/i.test(trimmedLine);
    if (hasDelimiter) {
      const rawName = userMatch[1].trim();
      const label =
        rawName.toLowerCase() === 'you' ? 'あなた' : rawName;
      return {
        role: 'user',
        label,
        inlineBody: (userMatch[2] ?? '').trim(),
      };
    }
  }

  const aiMatch = trimmedLine.match(MD_AI_SPEAKER_RE);
  if (aiMatch) {
    const hasDelimiter =
      /[:：]/.test(trimmedLine) || /\bsaid\b|の回答/i.test(trimmedLine);
    const bareName =
      allowBareAiName &&
      /^(?:Gemini|ChatGPT|Claude|Copilot|Perplexity|Grok|Assistant)$/i.test(
        trimmedLine
      );
    if (hasDelimiter || bareName) {
      return {
        role: 'ai',
        label: aiMatch[1].trim(),
        inlineBody: (aiMatch[2] ?? '').trim(),
      };
    }
  }

  return null;
}

function buildConciseHeadingSummary(rawText: string, maxLen = 50): string {
  const cleaned = stripMarkdownSyntax(rawText)
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return '';
  if (cleaned.length <= maxLen) return cleaned;
  return `${cleaned.slice(0, maxLen - 1).trimEnd()}…`;
}

function parseKeyValueLine(
  trimmedLine: string
): { key: string; value: string } | null {
  if (trimmedLine.startsWith('|')) return null;
  if (/^https?:\/\//i.test(trimmedLine)) return null;
  if (/^\[\d{1,2}:\d{2}/.test(trimmedLine) || /^\d{1,2}:\d{2}/.test(trimmedLine)) {
    return null;
  }
  if (/^\*\*[^*]+\*\*/.test(trimmedLine)) return null;

  const m = trimmedLine.match(/^([^:：\n]{1,18})[:：]\s*(.+)$/);
  if (!m) return null;
  const key = m[1].trim();
  const value = m[2].trim();
  if (!key || !value) return null;
  if (/[。、()（）[\]{}<>=/\\"'`]/.test(key)) return null;
  if (/^(?:http|https|ftp|mailto|file)$/i.test(key)) return null;
  return { key, value };
}

function isListLikeLine(trimmedLine: string): boolean {
  if (!trimmedLine) return false;
  if (MD_BULLET_CHAR_RE.test(trimmedLine)) return true;
  if (MD_CHECKBOX_LINE_RE.test(trimmedLine)) return true;
  if (MD_NUMBERED_ITEM_RE.test(trimmedLine)) return true;
  if (
    trimmedLine.length >= 2 &&
    MD_CIRCLED_NUMS.includes(trimmedLine[0]) &&
    /\S/.test(trimmedLine.slice(1))
  ) {
    return true;
  }
  return false;
}

function hasNeighborListPattern(
  lines: string[],
  idx: number,
  markerKind: 'bullet' | 'checkbox' | 'numbered'
): boolean {
  const matchesKind = (line: string | undefined): boolean => {
    if (!line) return false;
    const t = line.trim();
    if (!t) return false;
    if (markerKind === 'checkbox') return MD_CHECKBOX_LINE_RE.test(t);
    if (markerKind === 'numbered') return MD_NUMBERED_ITEM_RE.test(t);
    return MD_SINGLE_BULLET_MARKER_RE.test(t) || MD_BULLET_CHAR_RE.test(t);
  };

  for (let d = -1; d <= 1; d += 2) {
    let p = idx + d;
    if (p >= 0 && p < lines.length && lines[p].trim() === '') p += d;
    if (p >= 0 && p < lines.length && matchesKind(lines[p])) {
      return true;
    }
  }
  return false;
}

function isTopicHeadingCandidate(
  trimmedLine: string,
  prevTrimmed: string,
  nextNonEmptyTrimmed: string
): boolean {
  if (!trimmedLine) return false;
  if (trimmedLine.length < 2 || trimmedLine.length > 36) return false;
  if (/^https?:\/\//i.test(trimmedLine)) return false;
  if (/^[a-zA-Z0-9_./\\-]+$/.test(trimmedLine) && /[./\\]/.test(trimmedLine)) {
    return false;
  }
  if (/^\d{1,4}[/-]\d{1,2}(?:[/-]\d{1,2})?(?:\s+\d{1,2}:\d{2})?$/.test(trimmedLine)) {
    return false;
  }
  if (MD_GREETING_RE.test(trimmedLine)) return false;
  if (/^[-*+>|]/.test(trimmedLine) || /^#{1,6}\s/.test(trimmedLine)) return false;
  if (MD_RULE_LINE_RE.test(trimmedLine)) return false;
  if (isListLikeLine(trimmedLine)) return false;
  if (/^[（(].*[）)]$/.test(trimmedLine) || /^※/.test(trimmedLine)) return false;

  // Colon at end with no value (e.g. "手順：") -> heading
  if (/^[^:：\n]{2,32}[:：]$/.test(trimmedLine)) {
    return true;
  }
  if (parseKeyValueLine(trimmedLine)) return false;

  if (/[。．、,!！]$/.test(trimmedLine)) return false;
  if (/[?？]$/.test(trimmedLine)) {
    return (
      prevTrimmed === '' &&
      trimmedLine.length <= 32 &&
      Boolean(nextNonEmptyTrimmed) &&
      (nextNonEmptyTrimmed.length >= 24 || nextNonEmptyTrimmed.includes('。'))
    );
  }

  const hasBoundaryBefore =
    prevTrimmed === '' || MD_RULE_LINE_RE.test(prevTrimmed);
  if (!hasBoundaryBefore) return false;
  if (!nextNonEmptyTrimmed) return false;

  if (
    trimmedLine.length <= 30 &&
    MD_EXTRA_HEADING_SUFFIXES.some((suffix) => trimmedLine.endsWith(suffix))
  ) {
    return true;
  }

  const commaCount = (trimmedLine.match(/[、,]/g) || []).length;
  if (commaCount > 1 || trimmedLine.includes('。')) return false;
  if (
    /(?:です|ます|した|ません|でした|ました|だ|ある|いる|ない)$/.test(
      trimmedLine
    )
  ) {
    return false;
  }

  const nextIsListOrLongProse =
    isListLikeLine(nextNonEmptyTrimmed) ||
    /^(?:`{3,}|~{3,})/.test(nextNonEmptyTrimmed) ||
    nextNonEmptyTrimmed.length >= 30 ||
    nextNonEmptyTrimmed.includes('。');
  return nextIsListOrLongProse && trimmedLine.length <= 28;
}

export function convertTextToMarkdown(text: string): string {
  if (!text || !text.trim()) return text;

  // (1) 前処理: 改行統一・ゼロ幅スペース除去・コードブロック外のHTML除去
  let work = text.replace(/\r\n?/g, '\n').replace(/\u200B/g, '');
  work = stripHtmlOutsideCodeFences(work);
  work = normalizeGeminiCollapsibleBlocks(work);
  work = unwrapMarkdownFences(work);

  // 各行のトリム（コードブロック内と箇条書き先頭インデントは保持）
  const rawLines = work.split('\n');
  const normLines: string[] = [];
  let inFencePre = false;
  let fenceCharPre: '`' | '~' | null = null;
  let fenceLenPre = 0;

  for (const rawLine of rawLines) {
    const clean = rawLine.replace(/[ \t]+$/g, '');
    if (inFencePre) {
      normLines.push(clean);
      const closeMatch = clean.match(/^[ ]{0,3}(`{3,}|~{3,})[ \t]*$/);
      if (
        closeMatch &&
        closeMatch[1][0] === fenceCharPre &&
        closeMatch[1].length >= fenceLenPre
      ) {
        inFencePre = false;
        fenceCharPre = null;
        fenceLenPre = 0;
      }
      continue;
    }

    const openMatch = clean.match(/^[ ]{0,3}(`{3,}|~{3,})(.*)$/);
    if (openMatch && !(openMatch[1][0] === '`' && openMatch[2].includes('`'))) {
      inFencePre = true;
      fenceCharPre = openMatch[1][0] as '`' | '~';
      fenceLenPre = openMatch[1].length;
      normLines.push(clean.trim());
      continue;
    }

    if (isListLikeLine(clean)) {
      const lead = clean.match(/^[ \t]*/)?.[0] ?? '';
      normLines.push(`${normalizeIndentPrefix(lead)}${clean.trim()}`);
    } else {
      normLines.push(clean.trim());
    }
  }

  // (2) 引用・注釈番号の結合（+1 / [1] 等を直前の非空行末尾へ連結）
  const step2: string[] = [];
  let inFenceS2 = false;
  let fenceCharS2: '`' | '~' | null = null;
  let fenceLenS2 = 0;
  for (const line of normLines) {
    if (inFenceS2) {
      step2.push(line);
      const closeMatch = line.match(/^[ ]{0,3}(`{3,}|~{3,})[ \t]*$/);
      if (
        closeMatch &&
        closeMatch[1][0] === fenceCharS2 &&
        closeMatch[1].length >= fenceLenS2
      ) {
        inFenceS2 = false;
        fenceCharS2 = null;
        fenceLenS2 = 0;
      }
      continue;
    }
    const openMatch = line.match(/^[ ]{0,3}(`{3,}|~{3,})(.*)$/);
    if (openMatch && !(openMatch[1][0] === '`' && openMatch[2].includes('`'))) {
      inFenceS2 = true;
      fenceCharS2 = openMatch[1][0] as '`' | '~';
      fenceLenS2 = openMatch[1].length;
      step2.push(line);
      continue;
    }

    if (CITATION_ONLY_RE.test(line.trim())) {
      let lastNonEmptyIdx = -1;
      for (let j = step2.length - 1; j >= 0; j--) {
        if (step2[j] !== '') {
          lastNonEmptyIdx = j;
          break;
        }
      }
      if (lastNonEmptyIdx !== -1) {
        step2[lastNonEmptyIdx] = `${step2[lastNonEmptyIdx]} ${line.trim()}`;
        step2.length = lastNonEmptyIdx + 1;
      } else {
        step2.push(line);
      }
    } else {
      step2.push(line);
    }
  }

  // (3) 時刻ログの1行統合（時刻のみの行 + 名前 + 本文 -> [12:34] 名前: 本文）
  const step3: string[] = [];
  let inFenceS3 = false;
  let fenceCharS3: '`' | '~' | null = null;
  let fenceLenS3 = 0;
  for (let i = 0; i < step2.length; i++) {
    const line = step2[i];
    if (inFenceS3) {
      step3.push(line);
      const closeMatch = line.match(/^[ ]{0,3}(`{3,}|~{3,})[ \t]*$/);
      if (
        closeMatch &&
        closeMatch[1][0] === fenceCharS3 &&
        closeMatch[1].length >= fenceLenS3
      ) {
        inFenceS3 = false;
        fenceCharS3 = null;
        fenceLenS3 = 0;
      }
      continue;
    }
    const openMatch = line.match(/^[ ]{0,3}(`{3,}|~{3,})(.*)$/);
    if (openMatch && !(openMatch[1][0] === '`' && openMatch[2].includes('`'))) {
      inFenceS3 = true;
      fenceCharS3 = openMatch[1][0] as '`' | '~';
      fenceLenS3 = openMatch[1].length;
      step3.push(line);
      continue;
    }

    const timeMatch = line.trim().match(TIMESTAMP_ONLY_RE);
    if (timeMatch) {
      let nameIdx = i + 1;
      if (nameIdx < step2.length && step2[nameIdx] === '') nameIdx += 1;
      if (
        nameIdx < step2.length &&
        step2[nameIdx] !== '' &&
        !TIMESTAMP_ONLY_RE.test(step2[nameIdx].trim())
      ) {
        let bodyIdx = nameIdx + 1;
        if (bodyIdx < step2.length && step2[bodyIdx] === '') bodyIdx += 1;
        if (
          bodyIdx < step2.length &&
          step2[bodyIdx] !== '' &&
          !TIMESTAMP_ONLY_RE.test(step2[bodyIdx].trim())
        ) {
          const cleanName = step2[nameIdx].replace(/[:：]\s*$/, '').trim();
          if (cleanName) {
            step3.push(`[${timeMatch[1]}] ${cleanName}: ${step2[bodyIdx].trim()}`);
            i = bodyIdx;
            continue;
          }
        }
      }
    }
    step3.push(line);
  }

  // (4) チャット形式の有無を判定（裸のAI名判定にも活用）
  let hasExplicitUserOrTsSpeaker = false;
  let explicitSpeakerCount = 0;
  let inFenceProbe = false;
  let fenceCharProbe: '`' | '~' | null = null;
  let fenceLenProbe = 0;
  for (const line of step3) {
    if (inFenceProbe) {
      const closeMatch = line.match(/^[ ]{0,3}(`{3,}|~{3,})[ \t]*$/);
      if (
        closeMatch &&
        closeMatch[1][0] === fenceCharProbe &&
        closeMatch[1].length >= fenceLenProbe
      ) {
        inFenceProbe = false;
        fenceCharProbe = null;
        fenceLenProbe = 0;
      }
      continue;
    }
    const openMatch = line.match(/^[ ]{0,3}(`{3,}|~{3,})(.*)$/);
    if (openMatch && !(openMatch[1][0] === '`' && openMatch[2].includes('`'))) {
      inFenceProbe = true;
      fenceCharProbe = openMatch[1][0] as '`' | '~';
      fenceLenProbe = openMatch[1].length;
      continue;
    }
    const sp = parseSpeakerLine(line.trim(), false);
    if (sp) {
      explicitSpeakerCount++;
      if (sp.role === 'user' || sp.role === 'generic') {
        hasExplicitUserOrTsSpeaker = true;
      }
    }
  }

  // 再スキャンして User + AI 対話モードかを決定
  let userTurnCount = 0;
  let aiTurnCount = 0;
  let genericTurnCount = 0;
  inFenceProbe = false;
  fenceCharProbe = null;
  fenceLenProbe = 0;
  for (const line of step3) {
    if (inFenceProbe) {
      const closeMatch = line.match(/^[ ]{0,3}(`{3,}|~{3,})[ \t]*$/);
      if (
        closeMatch &&
        closeMatch[1][0] === fenceCharProbe &&
        closeMatch[1].length >= fenceLenProbe
      ) {
        inFenceProbe = false;
        fenceCharProbe = null;
        fenceLenProbe = 0;
      }
      continue;
    }
    const openMatch = line.match(/^[ ]{0,3}(`{3,}|~{3,})(.*)$/);
    if (openMatch && !(openMatch[1][0] === '`' && openMatch[2].includes('`'))) {
      inFenceProbe = true;
      fenceCharProbe = openMatch[1][0] as '`' | '~';
      fenceLenProbe = openMatch[1].length;
      continue;
    }
    const sp = parseSpeakerLine(
      line.trim(),
      hasExplicitUserOrTsSpeaker || explicitSpeakerCount > 0
    );
    if (sp) {
      if (sp.role === 'user') userTurnCount++;
      else if (sp.role === 'ai') aiTurnCount++;
      else genericTurnCount++;
    }
  }

  const isUserAiDialogue = userTurnCount >= 1 && (aiTurnCount >= 1 || userTurnCount >= 2);
  const isGenericDialogue = !isUserAiDialogue && genericTurnCount >= 2;
  const isSingleAiPrefixOnly =
    !isUserAiDialogue && !isGenericDialogue && aiTurnCount === 1 && userTurnCount === 0;
  const allowBareAi = isUserAiDialogue || hasExplicitUserOrTsSpeaker;

  // (5) 構造化変換パス（ブロック単位・行単位で Markdown 要素に変換）
  const out: string[] = [];
  let inFence = false;
  let fenceChar: '`' | '~' | null = null;
  let fenceLen = 0;
  let userTurnSeq = 0;
  let circledCounter = 0;

  const findNextNonEmpty = (startIdx: number): string => {
    for (let k = startIdx; k < step3.length; k++) {
      const t = step3[k].trim();
      if (t !== '') return t;
    }
    return '';
  };

  const findPrevNonEmpty = (startIdx: number): string => {
    for (let k = startIdx; k >= 0; k--) {
      const t = step3[k].trim();
      if (t !== '') return t;
    }
    return '';
  };

  const pushBlankIfNeeded = () => {
    if (out.length > 0 && out[out.length - 1] !== '') {
      out.push('');
    }
  };

  // Document モードで先頭行が見出しになりうるかチェック
  const firstNonEmptyIdx = step3.findIndex((l) => l.trim() !== '');
  const hasAnySubSectionCue = step3.some((l, idx) => {
    const t = l.trim();
    if (!t || idx === firstNonEmptyIdx) return false;
    return (
      /^#{1,6}\s+\S/.test(t) ||
      MD_DECOR_MAJOR_RE.test(t) ||
      MD_DECOR_MINOR_RE.test(t) ||
      MD_FULL_BRACKET_TITLE_RE.test(t) ||
      MD_CHAPTER_HEADING_RE.test(t)
    );
  });

  const emitRegularLine = (
    idx: number,
    rawLine: string,
    defaultHeadingLevel: 2 | 3
  ): number => {
    const trimmed = rawLine.trim();
    if (!trimmed) {
      circledCounter = 0;
      const prevIsTableRow =
        out.length > 0 && /^\|.+\|$/.test(out[out.length - 1]);
      const nextIsTableRow =
        prevIsTableRow && /^\|.+\|$/.test(findNextNonEmpty(idx + 1));
      if (!nextIsTableRow && out.length > 0 && out[out.length - 1] !== '') {
        out.push('');
      }
      return idx;
    }

    // Setext underline check (current line + underline line immediately below)
    if (idx + 1 < step3.length) {
      const nextTrimmed = step3[idx + 1].trim();
      if (
        MD_SETEXT_UNDERLINE_RE.test(nextTrimmed) &&
        trimmed.length <= 52 &&
        !isListLikeLine(trimmed) &&
        !/^#{1,6}\s/.test(trimmed) &&
        !MD_RULE_LINE_RE.test(trimmed)
      ) {
        const prevT = idx > 0 ? step3[idx - 1].trim() : '';
        if (prevT === '' || MD_RULE_LINE_RE.test(prevT)) {
          circledCounter = 0;
          pushBlankIfNeeded();
          const lvl = '#'.repeat(defaultHeadingLevel);
          out.push(`${lvl} ${trimmed}`);
          out.push('');
          return idx + 1;
        }
      }
    }

    // Existing Markdown heading
    if (/^#{1,6}\s+\S/.test(trimmed)) {
      circledCounter = 0;
      pushBlankIfNeeded();
      out.push(trimmed);
      out.push('');
      return idx;
    }

    // Divider / Horizontal rule
    if (MD_RULE_LINE_RE.test(trimmed)) {
      circledCounter = 0;
      pushBlankIfNeeded();
      out.push('---');
      out.push('');
      return idx;
    }

    // Blockquote
    if (/^>\s?/.test(trimmed)) {
      circledCounter = 0;
      out.push(trimmed);
      return idx;
    }

    // Markdown table row
    if (/^\|.+\|$/.test(trimmed)) {
      circledCounter = 0;
      if (
        out.length > 0 &&
        out[out.length - 1] !== '' &&
        !/^\|.+\|$/.test(out[out.length - 1])
      ) {
        out.push('');
      }
      out.push(trimmed);
      return idx;
    }

    // Decorative major heading (■, ◆, ★, ◎, ❖)
    const majorDecor = trimmed.match(MD_DECOR_MAJOR_RE);
    if (majorDecor) {
      circledCounter = 0;
      pushBlankIfNeeded();
      const lvl = '#'.repeat(defaultHeadingLevel);
      out.push(`${lvl} ${majorDecor[1].trim()}`);
      out.push('');
      return idx;
    }

    // Decorative minor heading (▼, ▽, ▶, ▷, ◇)
    const minorDecor = trimmed.match(MD_DECOR_MINOR_RE);
    if (minorDecor) {
      circledCounter = 0;
      pushBlankIfNeeded();
      out.push(`### ${minorDecor[1].trim()}`);
      out.push('');
      return idx;
    }

    // Full-line bracketed title (【...】, 《...》, 〔...〕, ［...］)
    const bracketTitle = trimmed.match(MD_FULL_BRACKET_TITLE_RE);
    if (bracketTitle) {
      const inner = (
        bracketTitle[1] ??
        bracketTitle[2] ??
        bracketTitle[3] ??
        bracketTitle[4] ??
        ''
      ).trim();
      if (inner) {
        circledCounter = 0;
        pushBlankIfNeeded();
        const lvl = '#'.repeat(defaultHeadingLevel);
        out.push(`${lvl} ${inner}`);
        out.push('');
        return idx;
      }
    }

    // Explicit Chapter / Section / Step heading
    if (trimmed.length <= 52 && MD_CHAPTER_HEADING_RE.test(trimmed)) {
      circledCounter = 0;
      pushBlankIfNeeded();
      const lvl = '#'.repeat(defaultHeadingLevel);
      out.push(`${lvl} ${trimmed}`);
      out.push('');
      return idx;
    }

    // Checkbox lines (□ or [ ] / [x]) — distinguish single □ heading from □ checklist
    const chkMatch = rawLine.match(MD_CHECKBOX_LINE_RE);
    if (chkMatch) {
      const indent = normalizeIndentPrefix(chkMatch[1]);
      const state = chkMatch[2] ? chkMatch[2].toLowerCase() : ' ';
      const textPart = chkMatch[3].trim();
      const isLiteralSquareMark = trimmed.startsWith('□');
      if (
        isLiteralSquareMark &&
        !hasNeighborListPattern(step3, idx, 'checkbox') &&
        textPart.length <= 42 &&
        !textPart.endsWith('。')
      ) {
        circledCounter = 0;
        pushBlankIfNeeded();
        const lvl = '#'.repeat(defaultHeadingLevel);
        out.push(`${lvl} ${textPart}`);
        out.push('');
        return idx;
      }
      circledCounter = 0;
      if (
        out.length > 0 &&
        out[out.length - 1] !== '' &&
        !/^\s*[-*]\s/.test(out[out.length - 1])
      ) {
        out.push('');
      }
      out.push(`${indent}- [${state}] ${textPart}`);
      return idx;
    }

    // Single ● marker: if surrounded by prose and not a bullet list, treat as heading
    const singleBulletHeading = trimmed.match(MD_SINGLE_BULLET_MARKER_RE);
    if (
      singleBulletHeading &&
      trimmed.startsWith('●') &&
      !hasNeighborListPattern(step3, idx, 'bullet') &&
      singleBulletHeading[1].trim().length <= 40 &&
      !singleBulletHeading[1].trim().endsWith('。')
    ) {
      circledCounter = 0;
      pushBlankIfNeeded();
      const lvl = '#'.repeat(defaultHeadingLevel);
      out.push(`${lvl} ${singleBulletHeading[1].trim()}`);
      out.push('');
      return idx;
    }

    // Bullet lists (・, •, ○, ●, ▪, ▫, -, *)
    const bulletMatch = rawLine.match(MD_BULLET_CHAR_RE);
    if (bulletMatch) {
      circledCounter = 0;
      const indent = normalizeIndentPrefix(bulletMatch[1]);
      const itemBody = bulletMatch[2].trim();
      if (
        out.length > 0 &&
        out[out.length - 1] !== '' &&
        !/^\s*(?:[-*]|\d+\.)\s/.test(out[out.length - 1])
      ) {
        out.push('');
      }
      const kvInBullet = parseKeyValueLine(itemBody);
      out.push(
        kvInBullet
          ? `${indent}- **${kvInBullet.key}**: ${kvInBullet.value}`
          : `${indent}- ${itemBody}`
      );
      return idx;
    }

    // Circled numbers (① ② ③...)
    if (trimmed.length >= 2 && MD_CIRCLED_NUMS.includes(trimmed[0])) {
      const rest = trimmed.slice(1).trim();
      if (rest) {
        const numIdx = MD_CIRCLED_NUMS.indexOf(trimmed[0]) + 1;
        circledCounter = numIdx > 0 ? numIdx : circledCounter + 1;
        if (
          out.length > 0 &&
          out[out.length - 1] !== '' &&
          !/^\s*(?:[-*]|\d+\.)\s/.test(out[out.length - 1])
        ) {
          out.push('');
        }
        out.push(`${circledCounter}. ${rest}`);
        return idx;
      }
    }

    // Numbered line: either section heading (followed by prose/bullets) or ordered list
    const numMatch = rawLine.match(MD_NUMBERED_ITEM_RE);
    if (numMatch) {
      circledCounter = 0;
      const indent = normalizeIndentPrefix(numMatch[1]);
      const numVal = numMatch[2] ?? numMatch[3] ?? numMatch[4] ?? '1';
      const rest = numMatch[5].trim();
      const nextTrimmed = findNextNonEmpty(idx + 1);
      const isSiblingNumberedNext = MD_NUMBERED_ITEM_RE.test(nextTrimmed);
      const prevTrimmed = findPrevNonEmpty(idx - 1);
      const isSiblingNumberedPrev = MD_NUMBERED_ITEM_RE.test(prevTrimmed);

      if (
        !indent &&
        !isSiblingNumberedNext &&
        !isSiblingNumberedPrev &&
        rest.length <= 42 &&
        !rest.endsWith('。') &&
        nextTrimmed !== '' &&
        !MD_RULE_LINE_RE.test(nextTrimmed)
      ) {
        pushBlankIfNeeded();
        const lvl = '#'.repeat(defaultHeadingLevel);
        out.push(`${lvl} ${numVal}. ${rest}`);
        out.push('');
        return idx;
      }

      if (
        out.length > 0 &&
        out[out.length - 1] !== '' &&
        !/^\s*(?:[-*]|\d+\.)\s/.test(out[out.length - 1])
      ) {
        out.push('');
      }
      const kvInNum = parseKeyValueLine(rest);
      out.push(
        kvInNum
          ? `${indent}${numVal}. **${kvInNum.key}**: ${kvInNum.value}`
          : `${indent}${numVal}. ${rest}`
      );
      return idx;
    }

    circledCounter = 0;

    // Document H1 candidate on very first line
    if (
      !isUserAiDialogue &&
      !isGenericDialogue &&
      idx === firstNonEmptyIdx &&
      hasAnySubSectionCue &&
      trimmed.length <= 50 &&
      !trimmed.endsWith('。') &&
      !parseKeyValueLine(trimmed)
    ) {
      out.push(`# ${trimmed.replace(/[:：]\s*$/, '')}`);
      out.push('');
      return idx;
    }

    // Topic heading candidate
    const prevT = idx > 0 ? step3[idx - 1].trim() : '';
    const effectivePrevT =
      prevT && parseSpeakerLine(prevT, allowBareAi) ? '' : prevT;
    const nextNonEmptyT = findNextNonEmpty(idx + 1);
    if (isTopicHeadingCandidate(trimmed, effectivePrevT, nextNonEmptyT)) {
      pushBlankIfNeeded();
      const cleanedTitle = trimmed.replace(/[:：]\s*$/, '').trim();
      const lvl = '#'.repeat(defaultHeadingLevel);
      out.push(`${lvl} ${cleanedTitle}`);
      out.push('');
      return idx;
    }

    // Key-Value line formatting
    const kv = parseKeyValueLine(trimmed);
    if (kv) {
      const prevNonEmptyT = findPrevNonEmpty(idx - 1);
      const nextIsKv = Boolean(parseKeyValueLine(nextNonEmptyT));
      const prevIsKv = Boolean(parseKeyValueLine(prevNonEmptyT));
      if (prevIsKv || nextIsKv) {
        if (
          out.length > 0 &&
          out[out.length - 1] !== '' &&
          !/^\s*-\s+\*\*/.test(out[out.length - 1])
        ) {
          out.push('');
        }
        out.push(`- **${kv.key}**: ${kv.value}`);
      } else {
        pushBlankIfNeeded();
        out.push(`**${kv.key}**: ${kv.value}`);
      }
      return idx;
    }

    // Plain prose line
    if (
      out.length > 0 &&
      out[out.length - 1] !== '' &&
      (/^\s*(?:[-*]|\d+\.)\s/.test(out[out.length - 1]) ||
        /^#{1,6}\s/.test(out[out.length - 1]) ||
        out[out.length - 1] === '---')
    ) {
      out.push('');
    }
    out.push(trimmed);
    return idx;
  };

  const formatDialogueBodyLine = (rawBodyLine: string): string => {
    const t = rawBodyLine.trim();
    if (!t) return '';
    if (MD_RULE_LINE_RE.test(t)) return '---';
    const b = rawBodyLine.match(MD_BULLET_CHAR_RE);
    if (b) {
      return `${normalizeIndentPrefix(b[1])}- ${b[2].trim()}`;
    }
    const c = rawBodyLine.match(MD_CHECKBOX_LINE_RE);
    if (c) {
      const st = c[2] ? c[2].toLowerCase() : ' ';
      return `${normalizeIndentPrefix(c[1])}- [${st}] ${c[3].trim()}`;
    }
    const n = rawBodyLine.match(MD_NUMBERED_ITEM_RE);
    if (n) {
      const numVal = n[2] ?? n[3] ?? n[4] ?? '1';
      return `${normalizeIndentPrefix(n[1])}${numVal}. ${n[5].trim()}`;
    }
    return t;
  };

  for (let i = 0; i < step3.length; i++) {
    const line = step3[i];
    const trimmed = line.trim();

    if (inFence) {
      out.push(line);
      const closeMatch = line.match(/^[ ]{0,3}(`{3,}|~{3,})[ \t]*$/);
      if (
        closeMatch &&
        closeMatch[1][0] === fenceChar &&
        closeMatch[1].length >= fenceLen
      ) {
        inFence = false;
        fenceChar = null;
        fenceLen = 0;
        out.push('');
      }
      continue;
    }

    const openMatch = line.match(/^[ ]{0,3}(`{3,}|~{3,})(.*)$/);
    if (openMatch && !(openMatch[1][0] === '`' && openMatch[2].includes('`'))) {
      circledCounter = 0;
      pushBlankIfNeeded();
      inFence = true;
      fenceChar = openMatch[1][0] as '`' | '~';
      fenceLen = openMatch[1].length;
      out.push(trimmed);
      continue;
    }

    const speaker = parseSpeakerLine(trimmed, allowBareAi);
    if (speaker) {
      circledCounter = 0;
      if (isUserAiDialogue) {
        if (speaker.role === 'user') {
          userTurnSeq++;
          if (userTurnSeq > 1) {
            pushBlankIfNeeded();
            if (out[out.length - 1] !== '---') {
              out.push('---');
              out.push('');
            }
          } else {
            pushBlankIfNeeded();
          }

          // Collect user's lines until next speaker or EOF
          const userBodyLines: string[] = [];
          if (speaker.inlineBody) userBodyLines.push(speaker.inlineBody);
          let j = i + 1;
          while (j < step3.length) {
            const lookTrimmed = step3[j].trim();
            if (/^[ ]{0,3}(?:`{3,}|~{3,})/.test(step3[j])) break;
            if (parseSpeakerLine(lookTrimmed, allowBareAi)) break;
            userBodyLines.push(step3[j]);
            j++;
          }
          while (
            userBodyLines.length > 0 &&
            userBodyLines[userBodyLines.length - 1].trim() === ''
          ) {
            userBodyLines.pop();
          }
          while (userBodyLines.length > 0 && userBodyLines[0].trim() === '') {
            userBodyLines.shift();
          }

          const firstPromptLine =
            userBodyLines.find((l) => l.trim() !== '')?.trim() ?? '';
          const summary = buildConciseHeadingSummary(firstPromptLine, 52);
          out.push(
            summary
              ? `## ${userTurnSeq}. ${speaker.label}: ${summary}`
              : `## ${userTurnSeq}. ${speaker.label}`
          );
          out.push('');

          const isSingleShortLine =
            userBodyLines.length === 1 &&
            firstPromptLine.length <= 52 &&
            !isListLikeLine(firstPromptLine);
          if (!isSingleShortLine && userBodyLines.length > 0) {
            for (const uLine of userBodyLines) {
              out.push(formatDialogueBodyLine(uLine));
            }
            out.push('');
          }

          i = j - 1;
          continue;
        }

        if (speaker.role === 'ai') {
          pushBlankIfNeeded();
          out.push(`**${speaker.label}**`);
          out.push('');
          if (speaker.inlineBody) {
            emitRegularLine(i, speaker.inlineBody, 3);
          }
          continue;
        }
      }

      if (isGenericDialogue) {
        pushBlankIfNeeded();
        const msgLines: string[] = [];
        if (speaker.inlineBody) msgLines.push(speaker.inlineBody);
        let j = i + 1;
        while (j < step3.length) {
          const lookTrimmed = step3[j].trim();
          if (/^[ ]{0,3}(?:`{3,}|~{3,})/.test(step3[j])) break;
          if (parseSpeakerLine(lookTrimmed, allowBareAi)) break;
          msgLines.push(step3[j]);
          j++;
        }
        while (
          msgLines.length > 0 &&
          msgLines[msgLines.length - 1].trim() === ''
        ) {
          msgLines.pop();
        }
        while (msgLines.length > 0 && msgLines[0].trim() === '') {
          msgLines.shift();
        }

        const firstLine = msgLines.find((l) => l.trim() !== '')?.trim() ?? '';
        const summary = buildConciseHeadingSummary(firstLine, 52);
        out.push(
          summary ? `## ${speaker.label}: ${summary}` : `## ${speaker.label}`
        );
        out.push('');

        const isSingleShort =
          msgLines.length === 1 &&
          firstLine.length <= 52 &&
          !isListLikeLine(firstLine);
        if (!isSingleShort && msgLines.length > 0) {
          for (const mLine of msgLines) {
            out.push(formatDialogueBodyLine(mLine));
          }
          out.push('');
        }
        i = j - 1;
        continue;
      }

      if (isSingleAiPrefixOnly) {
        pushBlankIfNeeded();
        out.push(`**${speaker.label}**`);
        out.push('');
        if (speaker.inlineBody) {
          emitRegularLine(i, speaker.inlineBody, 2);
        }
        continue;
      }
    }

    i = emitRegularLine(i, line, isUserAiDialogue ? 3 : 2);
  }

  // (6) 見出しが1つも生成されなかった場合のフォールバック（必ず目次が付くようにする）
  let hasHeading = false;
  let inFenceCheck = false;
  let fenceCharCheck: '`' | '~' | null = null;
  let fenceLenCheck = 0;
  for (const line of out) {
    if (inFenceCheck) {
      const closeMatch = line.match(/^[ ]{0,3}(`{3,}|~{3,})[ \t]*$/);
      if (
        closeMatch &&
        closeMatch[1][0] === fenceCharCheck &&
        closeMatch[1].length >= fenceLenCheck
      ) {
        inFenceCheck = false;
        fenceCharCheck = null;
        fenceLenCheck = 0;
      }
      continue;
    }
    const openMatch = line.match(/^[ ]{0,3}(`{3,}|~{3,})(.*)$/);
    if (openMatch && !(openMatch[1][0] === '`' && openMatch[2].includes('`'))) {
      inFenceCheck = true;
      fenceCharCheck = openMatch[1][0] as '`' | '~';
      fenceLenCheck = openMatch[1].length;
      continue;
    }
    if (/^#{1,3}\s+\S/.test(line.trim())) {
      hasHeading = true;
      break;
    }
  }

  if (!hasHeading) {
    // 段落ブロックごとに先頭行または先頭フレーズから見出しを補う
    const fallbackOut: string[] = [];
    const joinedPre = out
      .join('\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
    const blocks = joinedPre.split(/\n\n+/);
    let sectionSeq = 0;

    for (let bIdx = 0; bIdx < blocks.length; bIdx++) {
      const block = blocks[bIdx].trim();
      if (!block) continue;

      const isCodeOrRule =
        /^(?:```|~~~|---$)/.test(block) || /^>/.test(block);
      if (isCodeOrRule) {
        fallbackOut.push(block);
        continue;
      }

      const bLines = block.split('\n');
      const firstLine = bLines[0].trim();

      // 最初のブロックが句点を含まない短い1行（タイトル風）ならそのまま H2 化
      if (
        bIdx === 0 &&
        bLines.length === 1 &&
        firstLine.length <= 45 &&
        !firstLine.includes('。') &&
        !isListLikeLine(firstLine)
      ) {
        fallbackOut.push(`## ${firstLine.replace(/[:：]\s*$/, '')}`);
        continue;
      }

      // ブロック数が多い場合は最大8件までに抑えて見出しを挿入
      if (sectionSeq < 8 && (blocks.length <= 8 || bIdx % Math.ceil(blocks.length / 8) === 0)) {
        sectionSeq++;
        const cleanFirst = stripMarkdownSyntax(firstLine)
          .replace(/^(?:[-*]|\d+\.)\s+/, '')
          .trim();
        const clause = cleanFirst.split(/[。！？!?\n]/)[0]?.trim() || cleanFirst;
        const headingText = buildConciseHeadingSummary(clause, 28);
        if (headingText) {
          fallbackOut.push(
            blocks.length > 1
              ? `## ${sectionSeq}. ${headingText}`
              : `## ${headingText}`
          );
        }
      }
      fallbackOut.push(block);
    }

    return fallbackOut
      .join('\n\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }

  return out
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export const TEXT_DIVIDERS: Array<{
  id: string;
  labelJa: string;
  labelEn: string;
  value: string;
}> = [
  { id: 'solid', labelJa: '── 実線', labelEn: '── SOLID', value: '\n────────────────────────\n' },
  { id: 'dotted', labelJa: '・・ 点線', labelEn: '·· DOTTED', value: '\n・・・・・・・・・・・・\n' },
  { id: 'dashed', labelJa: '-- 破線', labelEn: '-- DASHED', value: '\n------------------------\n' },
  { id: 'double', labelJa: '══ 二重', labelEn: '══ DOUBLE', value: '\n════════════════════════\n' },
  { id: 'bold', labelJa: '━━ 太線', labelEn: '━━ BOLD', value: '\n━━━━━━━━━━━━━━━━━━━━━━━━\n' },
  { id: 'wave', labelJa: '～～ 波線', labelEn: '~~ WAVE', value: '\n～～～～～～～～～～～～\n' },
];
