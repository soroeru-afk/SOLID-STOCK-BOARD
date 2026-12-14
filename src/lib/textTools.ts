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

  let inFencePre = false;
  const trimmedLines = work.split('\n').map((rawLine) => {
    const t = rawLine.trim();
    if (/^```/.test(t)) {
      inFencePre = !inFencePre;
      return t;
    }
    return inFencePre ? rawLine.replace(/[ \t]+$/g, '') : t;
  });

  // (2) 引用・注釈番号の結合（+1 / [1] 等の単独行を直前の非空行末尾へ半角スペース挟みで連結）
  const step2: string[] = [];
  for (const line of trimmedLines) {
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
  for (let i = 0; i < step2.length; i++) {
    const line = step2[i];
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
  let inCodeBlock = false;

  for (const line of step3) {
    if (/^```/.test(line.trim())) {
      if (!inCodeBlock) {
        if (
          prevContentKind !== null &&
          step4.length > 0 &&
          step4[step4.length - 1] !== ''
        ) {
          step4.push('');
        }
        step4.push(line);
        inCodeBlock = true;
        prevContentKind = 'codefence';
      } else {
        step4.push(line);
        inCodeBlock = false;
        prevContentKind = 'codefence';
      }
      continue;
    }

    if (inCodeBlock) {
      step4.push(line);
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
