import React from 'react';
import {
  AlertTriangle,
  Bookmark,
  Check,
  Clock,
  Flag,
  Flame,
  Lightbulb,
  Lock,
  Pin,
  Sparkles,
  Star,
  Zap,
} from 'lucide-react';
import { AppLanguage, AppTheme, EditorSettings, MarkId } from '../types/workspace';

export interface MarkDefinition {
  id: MarkId;
  labelJa: string;
  labelEn: string;
  defaultColor: string;
}

export const MARK_DEFINITIONS: MarkDefinition[] = [
  { id: 'pin', labelJa: 'ピン留め', labelEn: 'Pin', defaultColor: '#EF4444' },
  { id: 'star', labelJa: '星', labelEn: 'Star', defaultColor: '#F59E0B' },
  { id: 'check', labelJa: 'チェック', labelEn: 'Check', defaultColor: '#10B981' },
  { id: 'sparkle', labelJa: 'スパークル', labelEn: 'Sparkle', defaultColor: '#0EA5E9' },
  { id: 'idea', labelJa: 'アイデア', labelEn: 'Idea', defaultColor: '#D97706' },
  { id: 'warn', labelJa: '注意', labelEn: 'Warning', defaultColor: '#F97316' },
  { id: 'flag', labelJa: 'フラグ', labelEn: 'Flag', defaultColor: '#EC4899' },
  { id: 'bookmark', labelJa: 'ブックマーク', labelEn: 'Bookmark', defaultColor: '#3B82F6' },
  { id: 'fire', labelJa: '炎・最優先', labelEn: 'Priority', defaultColor: '#EA580C' },
  { id: 'bolt', labelJa: '稲妻・閃き', labelEn: 'Flash', defaultColor: '#8B5CF6' },
  { id: 'clock', labelJa: '時計・保留', labelEn: 'Hold', defaultColor: '#14B8A6' },
  { id: 'lock', labelJa: '鍵・確定', labelEn: 'Locked', defaultColor: '#64748B' },
];

export const VALID_MARK_IDS = new Set<MarkId>(
  MARK_DEFINITIONS.map((m) => m.id)
);

export function getMarkDef(id: MarkId | null | undefined): MarkDefinition | null {
  if (!id) return null;
  return MARK_DEFINITIONS.find((m) => m.id === id) ?? null;
}

export function getMarkLabel(id: MarkId, lang: AppLanguage): string {
  const def = getMarkDef(id);
  if (!def) return '';
  return lang === 'en' ? def.labelEn : def.labelJa;
}

export const DEFAULT_MONO_COLOR_BY_THEME: Record<AppTheme, string> = {
  black: '#ECEFF4',
  gray: '#141414',
  mono: '#111111',
  paper: '#2B231B',
};

export function getThemeMonoMarkColor(
  settings: Pick<
    EditorSettings,
    'theme' | 'monoMarkColorsByTheme' | 'monoMarkColor'
  >,
  targetTheme?: AppTheme
): string {
  const theme = targetTheme ?? settings.theme ?? 'black';
  const byTheme = settings.monoMarkColorsByTheme?.[theme]?.trim();
  if (byTheme) return byTheme;
  if (
    !settings.monoMarkColorsByTheme &&
    !targetTheme &&
    settings.monoMarkColor?.trim()
  ) {
    return settings.monoMarkColor.trim();
  }
  return '';
}

export function resolveMarkStyle(
  id: MarkId,
  settings: Pick<
    EditorSettings,
    'theme' | 'markColors' | 'markMono' | 'monoMarkColor' | 'monoMarkColorsByTheme'
  >
): { color: string; isMono: boolean; isCustomized: boolean } {
  const def = getMarkDef(id);
  const defaultColor = def?.defaultColor ?? '#64748B';
  const isMono = Boolean(settings.markMono?.[id]);
  const customColor = settings.markColors?.[id];
  const monoColor = getThemeMonoMarkColor(settings);
  const activeColor = customColor || defaultColor;
  const isCustomized = isMono || Boolean(customColor && customColor !== defaultColor);
  return {
    color: isMono ? monoColor || 'var(--text-primary)' : activeColor,
    isMono,
    isCustomized,
  };
}

export const MarkIcon: React.FC<{
  id: MarkId;
  className?: string;
  color?: string;
}> = ({ id, className = 'h-3.5 w-3.5', color }) => {
  const style = color ? { color } : undefined;
  switch (id) {
    case 'pin':
      return <Pin className={className} style={style} />;
    case 'star':
      return <Star className={className} style={style} fill="currentColor" />;
    case 'check':
      return <Check className={className} style={style} strokeWidth={2.75} />;
    case 'sparkle':
      return <Sparkles className={className} style={style} />;
    case 'idea':
      return <Lightbulb className={className} style={style} />;
    case 'warn':
      return <AlertTriangle className={className} style={style} />;
    case 'flag':
      return <Flag className={className} style={style} fill="currentColor" />;
    case 'bookmark':
      return <Bookmark className={className} style={style} fill="currentColor" />;
    case 'fire':
      return <Flame className={className} style={style} />;
    case 'bolt':
      return <Zap className={className} style={style} fill="currentColor" />;
    case 'clock':
      return <Clock className={className} style={style} />;
    case 'lock':
      return <Lock className={className} style={style} />;
  }
};
