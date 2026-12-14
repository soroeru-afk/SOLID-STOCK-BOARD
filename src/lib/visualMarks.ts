import { VisualTextMark } from '../types/workspace';

export interface VisualTextSegment {
  text: string;
  start: number;
  end: number;
  bold: boolean;
  large: boolean;
}

export function normalizeVisualMarks(
  marks: VisualTextMark[],
  textLength: number
): VisualTextMark[] {
  if (textLength <= 0 || marks.length === 0) return [];

  const pointsSet = new Set<number>([0, textLength]);
  const cleaned: Array<{ start: number; end: number; bold: boolean; large: boolean }> = [];

  for (const m of marks) {
    const start = Math.max(0, Math.min(textLength, Math.floor(m.start)));
    const end = Math.max(0, Math.min(textLength, Math.floor(m.end)));
    const bold = Boolean(m.bold);
    const large = Boolean(m.large);
    if (start >= end || (!bold && !large)) continue;
    pointsSet.add(start);
    pointsSet.add(end);
    cleaned.push({ start, end, bold, large });
  }

  if (cleaned.length === 0) return [];

  const points = Array.from(pointsSet).sort((a, b) => a - b);
  const slices: VisualTextMark[] = [];

  for (let i = 0; i < points.length - 1; i++) {
    const s = points[i];
    const e = points[i + 1];
    if (s >= e) continue;

    let bold = false;
    let large = false;
    for (const item of cleaned) {
      if (item.start <= s && item.end >= e) {
        if (item.bold) bold = true;
        if (item.large) large = true;
      }
    }

    if (!bold && !large) continue;

    const prev = slices[slices.length - 1];
    if (
      prev &&
      prev.end === s &&
      Boolean(prev.bold) === bold &&
      Boolean(prev.large) === large
    ) {
      prev.end = e;
    } else {
      const nextMark: VisualTextMark = { start: s, end: e };
      if (bold) nextMark.bold = true;
      if (large) nextMark.large = true;
      slices.push(nextMark);
    }
  }

  return slices;
}

export function shiftVisualMarksForEdit(
  marks: VisualTextMark[],
  oldText: string,
  newText: string
): VisualTextMark[] {
  if (marks.length === 0 || oldText === newText) {
    return normalizeVisualMarks(marks, newText.length);
  }

  const oldLen = oldText.length;
  const newLen = newText.length;
  const minLen = Math.min(oldLen, newLen);

  let prefix = 0;
  while (prefix < minLen && oldText.charCodeAt(prefix) === newText.charCodeAt(prefix)) {
    prefix += 1;
  }

  let suffix = 0;
  while (
    suffix < minLen - prefix &&
    oldText.charCodeAt(oldLen - 1 - suffix) === newText.charCodeAt(newLen - 1 - suffix)
  ) {
    suffix += 1;
  }

  const removedEnd = oldLen - suffix;
  const insertedEnd = newLen - suffix;
  const delta = newLen - oldLen;

  const nextMarks: VisualTextMark[] = [];

  for (const m of marks) {
    if (m.end <= prefix) {
      nextMarks.push({ ...m });
      continue;
    }

    if (m.start >= removedEnd) {
      nextMarks.push({
        ...m,
        start: m.start + delta,
        end: m.end + delta,
      });
      continue;
    }

    // Pure insertion strictly inside [start, end) expands the mark; at boundary `end`, keep mark fixed
    if (prefix === removedEnd) {
      if (m.start < prefix && prefix < m.end) {
        nextMarks.push({
          ...m,
          start: m.start,
          end: m.end + delta,
        });
      } else if (prefix <= m.start) {
        nextMarks.push({
          ...m,
          start: m.start + delta,
          end: m.end + delta,
        });
      } else {
        nextMarks.push({ ...m });
      }
      continue;
    }

    // Replacement/deletion overlapping the mark
    let nextStart = m.start;
    let nextEnd = m.end;

    if (m.start < prefix && m.end > removedEnd) {
      nextEnd = m.end + delta;
    } else if (m.start < prefix) {
      nextEnd = prefix;
    } else if (m.end > removedEnd) {
      nextStart = insertedEnd;
      nextEnd = m.end + delta;
    } else {
      continue;
    }

    if (nextStart < nextEnd) {
      nextMarks.push({
        ...m,
        start: nextStart,
        end: nextEnd,
      });
    }
  }

  return normalizeVisualMarks(nextMarks, newLen);
}

export function getSelectionVisualState(
  marks: VisualTextMark[],
  selStart: number,
  selEnd: number
): { activeBold: boolean; activeLarge: boolean } {
  if (selStart >= selEnd || marks.length === 0) {
    return { activeBold: false, activeLarge: false };
  }

  const normalized = normalizeVisualMarks(marks, Math.max(selEnd, ...marks.map((m) => m.end)));

  const coversAll = (attr: 'bold' | 'large'): boolean => {
    let cursor = selStart;
    for (const m of normalized) {
      if (!m[attr]) continue;
      if (m.end <= cursor) continue;
      if (m.start > cursor) return false;
      cursor = Math.max(cursor, m.end);
      if (cursor >= selEnd) return true;
    }
    return cursor >= selEnd;
  };

  return {
    activeBold: coversAll('bold'),
    activeLarge: coversAll('large'),
  };
}

export function toggleVisualMarkRange(
  marks: VisualTextMark[],
  textLength: number,
  selStart: number,
  selEnd: number,
  attr: 'bold' | 'large'
): VisualTextMark[] {
  const s = Math.max(0, Math.min(textLength, selStart));
  const e = Math.max(0, Math.min(textLength, selEnd));
  if (s >= e) return normalizeVisualMarks(marks, textLength);

  const normalized = normalizeVisualMarks(marks, textLength);
  const { activeBold, activeLarge } = getSelectionVisualState(normalized, s, e);
  const targetOn = attr === 'bold' ? !activeBold : !activeLarge;

  const points = new Set<number>([0, textLength, s, e]);
  for (const m of normalized) {
    points.add(m.start);
    points.add(m.end);
  }
  const sorted = Array.from(points).sort((a, b) => a - b);

  const rebuilt: VisualTextMark[] = [];
  for (let i = 0; i < sorted.length - 1; i++) {
    const a = sorted[i];
    const b = sorted[i + 1];
    if (a >= b) continue;

    let bold = false;
    let large = false;
    for (const m of normalized) {
      if (m.start <= a && m.end >= b) {
        if (m.bold) bold = true;
        if (m.large) large = true;
      }
    }

    if (a >= s && b <= e) {
      if (attr === 'bold') bold = targetOn;
      else large = targetOn;
    }

    if (bold || large) {
      const entry: VisualTextMark = { start: a, end: b };
      if (bold) entry.bold = true;
      if (large) entry.large = true;
      rebuilt.push(entry);
    }
  }

  return normalizeVisualMarks(rebuilt, textLength);
}

export function clearVisualMarkRange(
  marks: VisualTextMark[],
  textLength: number,
  selStart: number,
  selEnd: number
): VisualTextMark[] {
  const s = Math.max(0, Math.min(textLength, selStart));
  const e = Math.max(0, Math.min(textLength, selEnd));
  if (s >= e) return [];

  const normalized = normalizeVisualMarks(marks, textLength);
  const remaining: VisualTextMark[] = [];
  for (const m of normalized) {
    if (m.end <= s || m.start >= e) {
      remaining.push({ ...m });
      continue;
    }
    if (m.start < s) {
      remaining.push({ ...m, end: s });
    }
    if (m.end > e) {
      remaining.push({ ...m, start: e });
    }
  }
  return normalizeVisualMarks(remaining, textLength);
}

export function buildVisualSegments(
  text: string,
  marks: VisualTextMark[]
): VisualTextSegment[] {
  if (!text) return [];
  const normalized = normalizeVisualMarks(marks, text.length);
  if (normalized.length === 0) {
    return [
      {
        text,
        start: 0,
        end: text.length,
        bold: false,
        large: false,
      },
    ];
  }

  const segments: VisualTextSegment[] = [];
  let cursor = 0;

  for (const m of normalized) {
    if (m.start > cursor) {
      segments.push({
        text: text.slice(cursor, m.start),
        start: cursor,
        end: m.start,
        bold: false,
        large: false,
      });
    }
    segments.push({
      text: text.slice(m.start, m.end),
      start: m.start,
      end: m.end,
      bold: Boolean(m.bold),
      large: Boolean(m.large),
    });
    cursor = m.end;
  }

  if (cursor < text.length) {
    segments.push({
      text: text.slice(cursor),
      start: cursor,
      end: text.length,
      bold: false,
      large: false,
    });
  }

  return segments;
}
