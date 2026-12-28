import { SupportedExtension } from '../types/workspace';
import {
  extractAiSearchArchiveReadableText,
  isAiSearchArchiveHtml,
} from './aiSearchArchive';
import { looksLikeHtmlContent, looksLikeMarkdownText } from './markdown';

export const LOCAL_EDGE_TTS_BASE_URL = 'http://127.0.0.1:5055';

export interface TtsVoiceOption {
  id: string;
  label: string;
  voiceName: string;
  voiceURI?: string;
  isLocal: boolean;
  shortLabel?: string;
}

export interface VoiceParameters {
  rate: number;
  pitch: number;
  volume: number;
}

export interface TextChunkWithOffset {
  text: string;
  startOffset: number;
  endOffset: number;
}

export interface PlayLocalEdgeTtsOptions {
  text: string;
  voiceId: string;
  speed: number;
  pitch: number;
  volume: number;
  baseOffset?: number;
  onChunkStart?: (startOffset: number, endOffset: number) => void;
  onChunkEnd?: (endOffset: number) => void;
  onComplete?: () => void;
  onError?: (error: Error) => void;
}

export interface LocalEdgeTtsSegmentInput {
  text: string;
  voiceId: string;
  speed: number;
  pitch: number;
  volume: number;
  baseOffset?: number;
}

export interface PlayLocalEdgeTtsSegmentsOptions {
  segments: LocalEdgeTtsSegmentInput[];
  resolveVolume?: (voiceId: string, fallbackVolume: number) => number;
  onChunkStart?: (startOffset: number, endOffset: number, voiceId: string) => void;
  onChunkEnd?: (endOffset: number) => void;
  onComplete?: () => void;
  onError?: (error: Error) => void;
}

export const LOCAL_EDGE_VOICE_OPTIONS: TtsVoiceOption[] = [
  {
    id: 'local:ja-JP-NanamiNeural',
    label: '七海 (Local Edge-TTS)',
    voiceName: 'ja-JP-NanamiNeural',
    isLocal: true,
    shortLabel: '七海',
  },
  {
    id: 'local:ja-JP-KeitaNeural',
    label: '啓太 (Local Edge-TTS)',
    voiceName: 'ja-JP-KeitaNeural',
    isLocal: true,
    shortLabel: '啓太',
  },
];

export function isLocalEdgeVoiceId(voiceId: string | undefined | null): boolean {
  return Boolean(voiceId && voiceId.startsWith('local:'));
}

export function extractEdgeVoiceName(voiceId: string): string {
  return voiceId.startsWith('local:')
    ? voiceId.slice('local:'.length)
    : voiceId;
}

export function getVoicePreset(voiceId: string, label?: string): VoiceParameters {
  if (voiceId === 'local:ja-JP-NanamiNeural') {
    return { rate: 1.25, pitch: 1.2, volume: 0.6 };
  }
  if (voiceId === 'local:ja-JP-KeitaNeural') {
    return { rate: 1.15, pitch: 0.75, volume: 0.65 };
  }
  const combined = `${voiceId} ${label ?? ''}`;
  if (/ichiro|一郎|イチロー/i.test(combined)) {
    return { rate: 2.0, pitch: 1.3, volume: 1.0 };
  }
  if (/haruka|遥|ハルカ/i.test(combined)) {
    return { rate: 1.6, pitch: 1.4, volume: 1.0 };
  }
  if (/google/i.test(combined)) {
    return { rate: 1.2, pitch: 1.1, volume: 1.0 };
  }
  return { rate: 1.0, pitch: 1.0, volume: 1.0 };
}

export function resolveVoiceParams(
  voiceId: string,
  voiceRates?: Record<string, number>,
  voicePitches?: Record<string, number>,
  voiceVolumes?: Record<string, number>,
  label?: string
): VoiceParameters {
  const preset = getVoicePreset(voiceId, label);
  return {
    rate:
      typeof voiceRates?.[voiceId] === 'number'
        ? voiceRates[voiceId]
        : preset.rate,
    pitch:
      typeof voicePitches?.[voiceId] === 'number'
        ? voicePitches[voiceId]
        : preset.pitch,
    volume:
      typeof voiceVolumes?.[voiceId] === 'number'
        ? voiceVolumes[voiceId]
        : preset.volume,
  };
}

function getBrowserVoiceTier(name: string): number {
  if (/ichiro|一郎|イチロー/i.test(name)) return 0;
  if (/haruka|遥|ハルカ/i.test(name)) return 1;
  if (/nanami/i.test(name)) return 2;
  if (/keita/i.test(name)) return 3;
  return 4;
}

function formatBrowserVoiceDisplayName(name: string): {
  label: string;
  shortLabel?: string;
} {
  if (/ichiro|一郎|イチロー/i.test(name)) {
    return { label: 'イチロー', shortLabel: 'イチロー' };
  }
  if (/haruka|遥|ハルカ/i.test(name)) {
    return { label: '遥', shortLabel: '遥' };
  }
  return { label: name };
}

export function extractBrowserVoiceOptions(
  voices: SpeechSynthesisVoice[]
): TtsVoiceOption[] {
  const filtered = voices.filter((v) => {
    const lang = (v.lang || '').toLowerCase();
    if (!lang.startsWith('ja')) return false;
    const identity = `${v.name} ${v.voiceURI}`;
    if (/ayumi|あゆみ|sayaka|さやか/i.test(identity)) return false;
    return true;
  });

  const sorted = [...filtered].sort((a, b) => {
    const tierA = getBrowserVoiceTier(a.name);
    const tierB = getBrowserVoiceTier(b.name);
    if (tierA !== tierB) return tierA - tierB;
    return a.name.localeCompare(b.name, 'ja');
  });

  const seen = new Set<string>();
  const result: TtsVoiceOption[] = [];
  for (const v of sorted) {
    const key = v.voiceURI || v.name;
    const id = `browser:${key}`;
    if (seen.has(id)) continue;
    seen.add(id);
    const display = formatBrowserVoiceDisplayName(v.name);
    result.push({
      id,
      label: display.label,
      shortLabel: display.shortLabel,
      voiceName: v.name,
      voiceURI: v.voiceURI,
      isLocal: false,
    });
  }
  return result;
}

export function formatEdgeTtsRate(speed: number): string {
  const clampedSpeed = Number.isFinite(speed) ? Math.max(0.5, Math.min(3.0, speed)) : 1.0;
  const pct = Math.max(-50, Math.min(100, Math.round((clampedSpeed - 1.0) * 100)));
  return `${pct >= 0 ? '+' : ''}${pct}%`;
}

export function formatEdgeTtsPitch(pitch: number): string {
  const clampedPitch = Number.isFinite(pitch) ? Math.max(0, Math.min(2.0, pitch)) : 1.0;
  const hz = Math.max(-40, Math.min(40, Math.round((clampedPitch - 1.0) * 40)));
  return `${hz >= 0 ? '+' : ''}${hz}Hz`;
}

function splitLongSpanByComma(
  source: string,
  startOffset: number,
  endOffset: number,
  maxLength: number
): TextChunkWithOffset[] {
  const results: TextChunkWithOffset[] = [];
  const subRegex = /[^、,，]+[、,，]*/g;
  let match: RegExpExecArray | null;
  let currentStart = -1;
  let currentEnd = -1;

  const flushCurrent = () => {
    if (currentStart >= 0 && currentEnd > currentStart) {
      const slice = source.slice(currentStart, currentEnd);
      const leadTrim = slice.length - slice.trimStart().length;
      const trailTrim = slice.length - slice.trimEnd().length;
      const trimmedStart = currentStart + leadTrim;
      const trimmedEnd = currentEnd - trailTrim;
      if (trimmedEnd > trimmedStart) {
        results.push({
          text: source.slice(trimmedStart, trimmedEnd),
          startOffset: trimmedStart,
          endOffset: trimmedEnd,
        });
      }
    }
    currentStart = -1;
    currentEnd = -1;
  };

  subRegex.lastIndex = 0;
  const segment = source.slice(startOffset, endOffset);
  while ((match = subRegex.exec(segment)) !== null) {
    const absStart = startOffset + match.index;
    const absEnd = absStart + match[0].length;
    if (currentStart < 0) {
      currentStart = absStart;
      currentEnd = absEnd;
    } else if (absEnd - currentStart <= maxLength) {
      currentEnd = absEnd;
    } else {
      flushCurrent();
      currentStart = absStart;
      currentEnd = absEnd;
    }
  }
  flushCurrent();

  // Handle extreme single run without commas exceeding maxLength
  const finalChunks: TextChunkWithOffset[] = [];
  for (const ch of results) {
    if (ch.text.length <= maxLength) {
      finalChunks.push(ch);
    } else {
      for (let pos = 0; pos < ch.text.length; pos += maxLength) {
        const piece = ch.text.slice(pos, pos + maxLength);
        const lead = piece.length - piece.trimStart().length;
        const trail = piece.length - piece.trimEnd().length;
        const s = ch.startOffset + pos + lead;
        const e = ch.startOffset + pos + piece.length - trail;
        if (e > s) {
          finalChunks.push({
            text: source.slice(s, e),
            startOffset: s,
            endOffset: e,
          });
        }
      }
    }
  }
  return finalChunks;
}

export function splitTextChunksWithOffsets(
  text: string,
  maxChunkLength = 220
): TextChunkWithOffset[] {
  if (!text) return [];
  const chunks: TextChunkWithOffset[] = [];

  // 1. Paragraph split on newline runs
  const lineRegex = /[^\n]+/g;
  let lineMatch: RegExpExecArray | null;
  while ((lineMatch = lineRegex.exec(text)) !== null) {
    const paraStart = lineMatch.index;
    const paraText = lineMatch[0];

    // 2. Sentence split right after [。！？!?]+
    const sentenceRegex = /[^。！？!?]+(?:[。！？!?]+)?/g;
    let sentMatch: RegExpExecArray | null;
    while ((sentMatch = sentenceRegex.exec(paraText)) !== null) {
      const rawSent = sentMatch[0];
      const lead = rawSent.length - rawSent.trimStart().length;
      const trail = rawSent.length - rawSent.trimEnd().length;
      const sentStart = paraStart + sentMatch.index + lead;
      const sentEnd = paraStart + sentMatch.index + rawSent.length - trail;
      if (sentEnd <= sentStart) continue;

      if (sentEnd - sentStart > maxChunkLength) {
        // 3. Split chunks > 220 chars at commas [、,，]+
        chunks.push(
          ...splitLongSpanByComma(text, sentStart, sentEnd, maxChunkLength)
        );
      } else {
        chunks.push({
          text: text.slice(sentStart, sentEnd),
          startOffset: sentStart,
          endOffset: sentEnd,
        });
      }
    }
  }

  return chunks;
}

export async function checkLocalEdgeTtsHealth(): Promise<boolean> {
  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), 2500);
  try {
    const res = await fetch(`${LOCAL_EDGE_TTS_BASE_URL}/health`, {
      method: 'GET',
      signal: controller.signal,
    });
    return res.status === 200;
  } catch {
    return false;
  } finally {
    window.clearTimeout(timeoutId);
  }
}

export function buildReadableTextFromItem(
  body: string,
  extension: SupportedExtension
): string {
  if (!body.trim()) return '';
  if (extension === 'html' || (isAiSearchArchiveHtml(body) && looksLikeHtmlContent(body))) {
    if (isAiSearchArchiveHtml(body)) {
      return extractAiSearchArchiveReadableText(body);
    }
    return body
      .replace(/<script\b[^>]*>[\s\S]*?<\/script\s*>/gi, ' ')
      .replace(/<style\b[^>]*>[\s\S]*?<\/style\s*>/gi, ' ')
      .replace(/<\/(p|div|li|h[1-6]|blockquote|tr|section|article|header|footer)>/gi, '\n')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<[^>]+>/g, ' ')
      .replace(/&nbsp;/gi, ' ')
      .replace(/&lt;/gi, '<')
      .replace(/&gt;/gi, '>')
      .replace(/&amp;/gi, '&')
      .replace(/&quot;/gi, '"')
      .replace(/&#39;/gi, "'")
      .replace(/[ \t]{2,}/g, ' ')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }
  if (extension === 'md' || (extension === 'txt' && looksLikeMarkdownText(body))) {
    return body
      .replace(/```[\s\S]*?```/g, (block) =>
        block.replace(/^```[^\n]*\n?/, '').replace(/\n?```$/, '')
      )
      .replace(/!\[([^\]]*)\]\([^)]+\)/g, '$1')
      .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
      .replace(/^#{1,6}\s+/gm, '')
      .replace(/^>\s?/gm, '')
      .replace(/^[-*]\s+\[[ xX]\]\s+/gm, '')
      .replace(/^[-*]\s+/gm, '')
      .replace(/[*_`~]/g, '')
      .trim();
  }
  return body.trim();
}

// ============================================================================
// Singleton Web Audio API Playback Engine for Local Edge-TTS
// ============================================================================

let sharedAudioContext: AudioContext | null = null;
let sharedGainNode: GainNode | null = null;
let activeSourceNode: AudioBufferSourceNode | null = null;
let activeAbortController: AbortController | null = null;

let currentSessionId = 0;
let enginePlaying = false;
let enginePaused = false;
let currentVolume = 1.0;

let pauseResolver: (() => void) | null = null;

const playingSubscribers = new Set<(playing: boolean) => void>();
const pauseSubscribers = new Set<(paused: boolean) => void>();

function notifyPlayingState(playing: boolean): void {
  enginePlaying = playing;
  for (const cb of playingSubscribers) {
    try {
      cb(playing);
    } catch {
      // Ignore subscriber errors
    }
  }
}

function notifyPauseState(paused: boolean): void {
  enginePaused = paused;
  for (const cb of pauseSubscribers) {
    try {
      cb(paused);
    } catch {
      // Ignore subscriber errors
    }
  }
}

export function subscribeLocalEdgeTtsState(
  cb: (playing: boolean) => void
): () => void {
  playingSubscribers.add(cb);
  cb(enginePlaying);
  return () => {
    playingSubscribers.delete(cb);
  };
}

export function subscribeLocalEdgeTtsPauseState(
  cb: (paused: boolean) => void
): () => void {
  pauseSubscribers.add(cb);
  cb(enginePaused);
  return () => {
    pauseSubscribers.delete(cb);
  };
}

export function isLocalEdgeTtsPlaying(): boolean {
  return enginePlaying;
}

export function isLocalEdgeTtsPaused(): boolean {
  return enginePaused;
}

function ensureAudioGraph(): { ctx: AudioContext; gain: GainNode } {
  if (!sharedAudioContext || sharedAudioContext.state === 'closed') {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext })
        .webkitAudioContext;
    sharedAudioContext = new AudioCtx();
    sharedGainNode = sharedAudioContext.createGain();
    sharedGainNode.gain.setValueAtTime(
      currentVolume,
      sharedAudioContext.currentTime
    );
    sharedGainNode.connect(sharedAudioContext.destination);
  }
  if (!sharedGainNode) {
    sharedGainNode = sharedAudioContext.createGain();
    sharedGainNode.gain.setValueAtTime(
      currentVolume,
      sharedAudioContext.currentTime
    );
    sharedGainNode.connect(sharedAudioContext.destination);
  }
  return { ctx: sharedAudioContext, gain: sharedGainNode };
}

export function updateLocalEdgeTtsVolume(volume: number): void {
  const clamped = Math.max(0, Math.min(1, Number.isFinite(volume) ? volume : 1));
  currentVolume = clamped;
  if (sharedAudioContext && sharedGainNode && sharedAudioContext.state !== 'closed') {
    try {
      sharedGainNode.gain.setValueAtTime(clamped, sharedAudioContext.currentTime);
    } catch {
      sharedGainNode.gain.value = clamped;
    }
  }
}

async function waitIfPaused(sessionId: number): Promise<boolean> {
  if (sessionId !== currentSessionId) return false;
  if (!enginePaused) return true;
  await new Promise<void>((resolve) => {
    pauseResolver = resolve;
  });
  return sessionId === currentSessionId;
}

export function stopLocalEdgeTts(): void {
  currentSessionId += 1;

  if (activeAbortController) {
    try {
      activeAbortController.abort();
    } catch {
      // Ignore abort errors
    }
    activeAbortController = null;
  }

  if (activeSourceNode) {
    try {
      activeSourceNode.onended = null;
      activeSourceNode.stop();
      activeSourceNode.disconnect();
    } catch {
      // Ignore already-stopped node
    }
    activeSourceNode = null;
  }

  if (pauseResolver) {
    const resolve = pauseResolver;
    pauseResolver = null;
    resolve();
  }

  if (sharedAudioContext && sharedAudioContext.state === 'suspended') {
    void sharedAudioContext.resume().catch(() => undefined);
  }

  if (enginePaused) notifyPauseState(false);
  if (enginePlaying) notifyPlayingState(false);
}

export async function pauseLocalEdgeTts(): Promise<void> {
  if (!enginePlaying || enginePaused) return;
  notifyPauseState(true);
  if (sharedAudioContext && sharedAudioContext.state === 'running') {
    try {
      await sharedAudioContext.suspend();
    } catch {
      // Ignore suspend error
    }
  }
}

export async function resumeLocalEdgeTts(): Promise<void> {
  if (!enginePlaying || !enginePaused) return;
  if (sharedAudioContext && sharedAudioContext.state === 'suspended') {
    try {
      await sharedAudioContext.resume();
    } catch {
      // Ignore resume error
    }
  }
  notifyPauseState(false);
  if (pauseResolver) {
    const resolve = pauseResolver;
    pauseResolver = null;
    resolve();
  }
}

async function fetchAndDecodeChunk(
  chunkText: string,
  voiceName: string,
  rateStr: string,
  pitchStr: string,
  ctx: AudioContext,
  signal: AbortSignal
): Promise<AudioBuffer> {
  const res = await fetch(`${LOCAL_EDGE_TTS_BASE_URL}/tts`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      text: chunkText,
      voice: voiceName,
      rate: rateStr,
      pitch: pitchStr,
    }),
    signal,
  });

  if (!res.ok) {
    throw new Error(`Edge-TTS HTTP ${res.status}`);
  }

  const arrayBuffer = await res.arrayBuffer();
  if (signal.aborted) {
    throw new DOMException('Aborted', 'AbortError');
  }
  return await ctx.decodeAudioData(arrayBuffer.slice(0));
}

function playDecodedBuffer(
  buffer: AudioBuffer,
  ctx: AudioContext,
  gain: GainNode,
  sessionId: number
): Promise<void> {
  return new Promise((resolve) => {
    if (sessionId !== currentSessionId) {
      resolve();
      return;
    }
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(gain);
    activeSourceNode = source;

    source.onended = () => {
      if (activeSourceNode === source) {
        activeSourceNode = null;
      }
      try {
        source.disconnect();
      } catch {
        // Ignore disconnect errors
      }
      resolve();
    };

    try {
      source.start(0);
    } catch {
      if (activeSourceNode === source) {
        activeSourceNode = null;
      }
      resolve();
    }
  });
}

interface PreparedEdgeTtsChunk {
  text: string;
  voiceId: string;
  voiceName: string;
  rateStr: string;
  pitchStr: string;
  volume: number;
  absStart: number;
  absEnd: number;
}

export async function playLocalEdgeTtsSegments(
  options: PlayLocalEdgeTtsSegmentsOptions
): Promise<void> {
  stopLocalEdgeTts();

  const queue: PreparedEdgeTtsChunk[] = [];
  for (const seg of options.segments) {
    if (!seg.text || !seg.text.trim()) continue;
    const baseOffset = seg.baseOffset ?? 0;
    const voiceName = extractEdgeVoiceName(seg.voiceId);
    const rateStr = formatEdgeTtsRate(seg.speed);
    const pitchStr = formatEdgeTtsPitch(seg.pitch);
    const pieces = splitTextChunksWithOffsets(seg.text);
    for (const ch of pieces) {
      queue.push({
        text: ch.text,
        voiceId: seg.voiceId,
        voiceName,
        rateStr,
        pitchStr,
        volume: seg.volume,
        absStart: baseOffset + ch.startOffset,
        absEnd: baseOffset + ch.endOffset,
      });
    }
  }

  if (queue.length === 0) {
    options.onComplete?.();
    return;
  }

  const sessionId = currentSessionId;
  const controller = new AbortController();
  activeAbortController = controller;

  const { ctx, gain } = ensureAudioGraph();
  if (ctx.state === 'suspended') {
    try {
      await ctx.resume();
    } catch {
      // Continue safely
    }
  }
  const initialVol = options.resolveVolume
    ? options.resolveVolume(queue[0].voiceId, queue[0].volume)
    : queue[0].volume;
  updateLocalEdgeTtsVolume(initialVol);

  if (sessionId !== currentSessionId) return;

  notifyPauseState(false);
  notifyPlayingState(true);

  let nextBufferPromise: Promise<AudioBuffer> | null = fetchAndDecodeChunk(
    queue[0].text,
    queue[0].voiceName,
    queue[0].rateStr,
    queue[0].pitchStr,
    ctx,
    controller.signal
  );

  try {
    for (let i = 0; i < queue.length; i++) {
      if (sessionId !== currentSessionId) return;

      const stillActiveBeforeFetch = await waitIfPaused(sessionId);
      if (!stillActiveBeforeFetch) return;

      const currentPromise = nextBufferPromise!;
      if (i + 1 < queue.length) {
        const nxt = queue[i + 1];
        nextBufferPromise = fetchAndDecodeChunk(
          nxt.text,
          nxt.voiceName,
          nxt.rateStr,
          nxt.pitchStr,
          ctx,
          controller.signal
        );
        nextBufferPromise.catch(() => undefined);
      } else {
        nextBufferPromise = null;
      }

      const audioBuffer = await currentPromise;
      if (sessionId !== currentSessionId) return;

      const stillActiveBeforePlay = await waitIfPaused(sessionId);
      if (!stillActiveBeforePlay) return;

      const chunk = queue[i];
      const liveVol = options.resolveVolume
        ? options.resolveVolume(chunk.voiceId, chunk.volume)
        : chunk.volume;
      updateLocalEdgeTtsVolume(liveVol);

      options.onChunkStart?.(chunk.absStart, chunk.absEnd, chunk.voiceId);

      await playDecodedBuffer(audioBuffer, ctx, gain, sessionId);
      if (sessionId !== currentSessionId) return;

      options.onChunkEnd?.(chunk.absEnd);
    }

    if (sessionId === currentSessionId) {
      if (activeAbortController === controller) {
        activeAbortController = null;
      }
      notifyPauseState(false);
      notifyPlayingState(false);
      options.onComplete?.();
    }
  } catch (err) {
    if (sessionId !== currentSessionId) return;
    if (err instanceof DOMException && err.name === 'AbortError') {
      return;
    }
    stopLocalEdgeTts();
    options.onError?.(err instanceof Error ? err : new Error(String(err)));
  }
}

export async function playLocalEdgeTtsQueue(
  options: PlayLocalEdgeTtsOptions
): Promise<void> {
  return playLocalEdgeTtsSegments({
    segments: [
      {
        text: options.text,
        voiceId: options.voiceId,
        speed: options.speed,
        pitch: options.pitch,
        volume: options.volume,
        baseOffset: options.baseOffset,
      },
    ],
    onChunkStart: options.onChunkStart
      ? (startOffset, endOffset) => options.onChunkStart?.(startOffset, endOffset)
      : undefined,
    onChunkEnd: options.onChunkEnd,
    onComplete: options.onComplete,
    onError: options.onError,
  });
}
