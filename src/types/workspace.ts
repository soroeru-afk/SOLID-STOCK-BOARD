export type ItemStatus = '未着手' | '作業中' | '完了';

export type SupportedExtension = 'md' | 'txt' | 'json' | 'html';

export type SortOption =
  | 'manual'
  | 'title_asc'
  | 'title_desc'
  | 'updated_desc'
  | 'updated_asc'
  | 'status_order';

export type MoveDirection = 'top' | 'up' | 'down' | 'bottom';

export type EditorViewMode = 'split' | 'edit' | 'preview';

export type SaveState = 'saved' | 'saving' | 'dirty' | 'error';

export type AppTheme = 'black' | 'gray' | 'mono' | 'paper';

export type AppLanguage = 'ja' | 'en';

export type EditorFontFamily = 'mono' | 'sans' | 'serif' | 'meiryo';

export type WritingDirection = 'horizontal' | 'vertical';

export type MarkId =
  | 'pin'
  | 'star'
  | 'check'
  | 'sparkle'
  | 'idea'
  | 'warn'
  | 'flag'
  | 'bookmark'
  | 'fire'
  | 'bolt'
  | 'clock'
  | 'lock';

export interface VisualTextMark {
  start: number;
  end: number;
  bold?: boolean;
  large?: boolean;
}

export interface EditorSettings {
  theme: AppTheme;
  lang: AppLanguage;
  whiteboardMode: boolean;
  fontSize: number;
  fontWeight: number;
  lineHeight: number;
  inkOpacity?: number;
  fontFamily: EditorFontFamily;
  categoryFontSize?: number;
  itemTitleFontSize?: number;
  tocFontSize?: number;
  tocWidth?: number;
  tocShowReadButtons?: boolean;
  writingDirection?: WritingDirection;
  showControlPanel: boolean;
  markColors?: Partial<Record<MarkId, string>>;
  markMono?: Partial<Record<MarkId, boolean>>;
  monoMarkColor?: string;
  monoMarkColorsByTheme?: Partial<Record<AppTheme, string>>;
  speechVoice?: string;
  archiveDualVoice?: boolean;
  archiveUserVoice?: string;
  archiveAiVoice?: string;
  voiceRates?: Record<string, number>;
  voicePitches?: Record<string, number>;
  voiceVolumes?: Record<string, number>;
  mdEditMode?: 'visual' | 'source';
}

export interface CategoryEntry {
  name: string;
  itemCount: number;
}

export interface WorkspaceItem {
  id: string;
  categoryName: string;
  fileName: string;
  extension: SupportedExtension;
  title: string;
  status: ItemStatus;
  body: string;
  rawContent: string;
  previewText: string;
  updatedAt: number;
}

export interface MediaAsset {
  relativePath: string;
  fileName: string;
  mimeType: string;
  kind: 'image' | 'video';
  objectUrl: string;
  size: number;
}

export interface ItemShortcut {
  id: string;
  categoryName: string;
  sourceCategoryName: string;
  sourceFileName: string;
  createdAt: number;
}

export interface ItemListEntry {
  listKey: string;
  orderToken: string;
  item: WorkspaceItem;
  shortcut?: ItemShortcut;
  isBrokenShortcut?: boolean;
}

export interface WorkspaceBackend {
  mode: 'fsa' | 'virtual';
  rootName: string;
  listCategories: () => Promise<CategoryEntry[]>;
  readCategoryOrder?: () => Promise<string[] | null>;
  writeCategoryOrder?: (orderedNames: string[]) => Promise<void>;
  readShortcuts?: () => Promise<ItemShortcut[] | null>;
  writeShortcuts?: (shortcuts: ItemShortcut[]) => Promise<void>;
  createCategory: (name: string) => Promise<void>;
  renameCategory: (oldName: string, newName: string) => Promise<string>;
  deleteCategory: (name: string) => Promise<void>;
  listItems: (categoryName: string) => Promise<WorkspaceItem[]>;
  saveItem: (
    categoryName: string,
    item: WorkspaceItem,
    previousFileName?: string
  ) => Promise<WorkspaceItem>;
  deleteItem: (categoryName: string, fileName: string) => Promise<void>;
  saveMediaAsset: (
    categoryName: string,
    file: Blob,
    suggestedName?: string
  ) => Promise<Omit<MediaAsset, 'objectUrl'>>;
  resolveMediaUrl: (
    categoryName: string,
    relativePath: string
  ) => Promise<string | null>;
  listCategoryMedia: (categoryName: string) => Promise<MediaAsset[]>;
  deleteMediaAsset: (
    categoryName: string,
    relativePath: string
  ) => Promise<void>;
  importItemRaw: (
    categoryName: string,
    fileName: string,
    rawContent: string,
    updatedAt: number
  ) => Promise<void>;
  importMediaAssetExact: (
    categoryName: string,
    relativePath: string,
    blob: Blob,
    mimeType?: string
  ) => Promise<void>;
}
