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
