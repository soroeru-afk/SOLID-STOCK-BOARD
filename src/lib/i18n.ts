import { AppLanguage, ItemStatus } from '../types/workspace';

export interface UiDictionary {
  // Header
  searchPlaceholder: string;
  clearSearch: string;
  searchScopeAll: string;
  searchScopeCategory: string;
  searchScopeAllTitle: string;
  searchScopeCategoryTitle: string;
  globalSearchTitle: string;
  searchHitsLabel: string;
  searchPrevHitTitle: string;
  searchNextHitTitle: string;
  searchTitleMatchOnly: string;
  fontSizeAria: string;
  sizePrefix: string;
  fontPrefix: string;
  themeSwitcherTitle: string;
  themeCycleTitle: string;
  themeMenuOpenAria: string;
  openFolder: string;
  folderConnected: string;
  folderSwitchTitle: string;
  folderDisconnectBtn: string;
  folderDisconnectTitle: string;
  folderReconnectMsgPrefix: string;
  folderReconnectMsgSuffix: string;
  folderReconnectBtn: string;
  workspaceModeSubheading: string;
  workspaceModeVirtual: string;
  workspaceModeFsaPrefix: string;
  workspaceDisconnectAction: string;
  workspaceModeHint: string;
  newItem: string;
  reloadApp: string;
  reloadAppTitle: string;
  fullscreenEnter: string;
  fullscreenExit: string;
  openInNewTab: string;
  close: string;

  // Categories
  categoriesTitle: string;
  newCategoryTitle: string;
  newCategoryLabel: string;
  newCategoryPlaceholder: string;
  newSubcategoryTitle: string;
  newSubcategoryLabel: string;
  newSubcategoryPlaceholder: string;
  expandSubcategoriesTitle: string;
  createBtn: string;
  noCategories: string;
  deleteCategoryTitle: string;
  deleteBtn: string;
  cancelBtn: string;
  categoryRequiredError: string;
  createFailedError: string;
  selectAllCategoriesTitle: string;
  moveCatTopTitle: string;
  moveCatUpTitle: string;
  moveCatDownTitle: string;
  moveCatBottomTitle: string;
  deleteSelectedCategoriesTitle: string;
  renameCategoryTitle: string;
  saveCategoryNameTitle: string;
  dragCategoryTitle: string;
  selectModeBtn: string;
  selectModeTitle: string;
  catViewList: string;
  catViewTree: string;
  catViewPulldown: string;
  catViewListTitle: string;
  catViewTreeTitle: string;
  catViewPulldownTitle: string;
  catPulldownAria: string;
  expandAllCats: string;
  collapseAllCats: string;
  noItemsInCat: string;
  newCategoryParentLabel: string;
  newCategoryRootOption: string;
  moveCategoryBtn: string;
  moveCategoryTitle: string;
  moveCategoryModalTitle: string;
  moveCategorySourceLabel: string;
  moveCategoryTargetLabel: string;
  moveCategoryRootOption: string;
  moveCategoryCurrentBadge: string;
  moveCategoryCollisionBadge: string;
  moveCategoryIntoHint: string;
  moveCategoryDropRootHint: string;
  dropTargetRootHint: string;
  dropTargetCatPrefix: string;
  dropTargetIntoBadge: string;
  renumberCategoriesBtn: string;
  renumberingBtn: string;
  renumberCategoriesTitle: string;

  // Item List
  unselected: string;
  sortAria: string;
  sortManual: string;
  sortUpdated: string;
  sortUpdatedAsc: string;
  sortTitle: string;
  sortTitleDesc: string;
  sortStatus: string;
  newFileInCatTitle: string;
  selectAllTitle: string;
  moveTopTitle: string;
  moveUpTitle: string;
  moveDownTitle: string;
  moveBottomTitle: string;
  deleteSelectedTitle: string;
  deleteSelectedConfirm: string;
  editTitleTitle: string;
  saveTitleTitle: string;
  cancelEditTitle: string;
  batchMarkTitle: string;
  batchMarkCountSuffix: string;
  moveToCategoryBtn: string;
  moveToCategoryTitle: string;
  moveItemModalTitle: string;
  moveTargetCategoryLabel: string;
  moveConfirmBtn: string;
  movingConfirmBtn: string;
  moveSelectedTargetPrefix: string;
  moveSelectPrompt: string;
  noOtherCategories: string;
  copyItemTitle: string;
  copySelectedBtn: string;
  copySelectedTitle: string;
  copyToCategoryBtn: string;
  copyToCategoryTitle: string;
  copyItemModalTitle: string;
  copyTargetCategoryLabel: string;
  copyConfirmBtn: string;
  copyingConfirmBtn: string;
  createShortcutBtn: string;
  createShortcutTitle: string;
  shortcutModalTitle: string;
  shortcutTargetCategoryLabel: string;
  shortcutConfirmBtn: string;
  creatingShortcutConfirmBtn: string;
  shortcutBadge: string;
  shortcutAlreadyExistsBadge: string;
  shortcutBrokenTitle: string;
  shortcutBrokenDesc: string;
  jumpToShortcutSourceTitle: string;
  deleteShortcutTitle: string;
  moveShortcutModalTitle: string;
  noShortcutTargetCategories: string;
  selectedCountSuffix: string;
  activeOpenLabel: string;
  filterAll: string;
  statusMap: Record<ItemStatus, string>;
  selectCategoryPrompt: string;
  noMatchingFiles: string;
  noFilesInFolder: string;
  createNewIdea: string;

  // Editor
  emptyTitle: string;
  emptyDesc: string;
  dropToSaveTitle: string;
  dropToSaveTarget: string;
  dropTextFilesTitle: string;
  dropTextFilesHint: string;
  dropFolderOrFilesHint: string;
  dropTargetCategoryPrefix: string;
  dropMediaOrTextTitle: string;
  titlePlaceholder: string;
  titleAria: string;
  statusAria: string;
  undoBtn: string;
  undoTitle: string;
  redoBtn: string;
  redoTitle: string;
  whiteboardBtn: string;
  whiteboardTitle: string;
  viewSplit: string;
  viewEdit: string;
  viewPreview: string;
  writingHorizontal: string;
  writingVertical: string;
  writingDirectionTitle: string;
  jumpToStartTitle: string;
  jumpToEndTitle: string;
  copyBtn: string;
  copiedBtn: string;
  deleteConfirmBtn: string;
  deleteFileTitle: string;
  h1Label: string;
  h2Label: string;
  bulletLabel: string;
  checkLabel: string;
  codeLabel: string;
  addMediaLabel: string;
  savingMedia: string;
  mediaDropHint: string;
  editorPlaceholder: string;
  attachedMedia: string;
  categoryMedia: string;
  insertLink: string;
  deleteMediaTitle: string;
  openExternalUrl: string;
  enlarge: string;
  loadingMedia: string;
  mediaNotFound: string;
  toggleMediaStripTitle: string;
  visualBoldLabel: string;
  visualBoldTitle: string;
  visualLargeLabel: string;
  visualLargeTitle: string;
  visualClearLabel: string;
  visualClearTitle: string;
  mdModeVisual: string;
  mdModeSource: string;
  mdModeVisualTitle: string;
  mdModeSourceTitle: string;
  mdBoldTitle: string;
  mdClearTitle: string;
  mdH1Title: string;
  mdH2Title: string;
  mdBulletTitle: string;
  mdCheckTitle: string;
  mdCodeTitle: string;
  mdMediaRemoveTitle: string;
  mdChecklistToggleTitle: string;

  // Bottom Square Action Bar
  bottomCopy: string;
  bottomClear: string;
  bottomPrint: string;
  bottomOpen: string;
  bottomOverwrite: string;
  overwrittenBtn: string;
  overwrittenNotice: string;
  overwriteErrorNotice: string;
  bottomSaveAs: string;

  // Control Panel
  controlPanelTitle: string;
  openControlPanel: string;
  closeControlPanel: string;
  dragGripTitle: string;
  secStatus: string;
  charsUnit: string;
  linesUnit: string;
  secTheme: string;
  whiteboardOn: string;
  whiteboardOff: string;
  secTransform: string;
  secCleaner: string;
  cleanHtml: string;
  cleanMd: string;
  cleanWhitespace: string;
  cleanAll: string;
  cleanChat: string;
  cleanChatShort: string;
  cleanChatTitle: string;
  cleanChatBlockedTitle: string;
  cleanChatBlockedNotice: string;
  cleanToMd: string;
  cleanToMdShort: string;
  cleanToMdTitle: string;
  cleanHtmlProtectedTitle: string;
  cleanHtmlProtectedNotice: string;
  codeBlockDefaultLabel: string;
  codeBlockSelectBtn: string;
  codeBlockSelectTitle: string;
  codeBlockCopyBtn: string;
  codeBlockCopiedBtn: string;
  secHistory: string;
  secFindReplace: string;
  findPlaceholder: string;
  replacePlaceholder: string;
  findNextBtn: string;
  replaceBtn: string;
  replaceAllBtn: string;
  clearFindBtn: string;
  foundNotice: string;
  notFoundNotice: string;
  replacedOneNotice: string;
  replacedCountSuffix: string;
  findScopeLabel: string;
  findScopeAll: string;
  findScopeSelection: string;
  findScopeAllTitle: string;
  findScopeSelectionTitle: string;
  findSelectionEmptyNotice: string;
  findSelectionActiveHint: string;
  findSelectionMissingHint: string;
  secTypography: string;
  fontFamilyLabel: string;
  fontSizeLabel: string;
  fontWeightLabel: string;
  lineHeightLabel: string;
  inkOpacityLabel: string;
  categoryFontSizeLabel: string;
  itemTitleFontSizeLabel: string;
  tocFontSizeLabel: string;
  tocWidthLabel: string;
  fontMono: string;
  fontSans: string;
  fontSerif: string;
  fontMeiryo: string;
  secBackup: string;
  backupExportAll: string;
  backupExporting: string;
  backupCompareImport: string;
  backupComparing: string;
  backupHint: string;
  clearWorkspaceSubheading: string;
  clearWorkspaceBtn: string;
  clearWorkspaceConfirmMsg: string;
  clearWorkspaceConfirmBtn: string;
  clearWorkspaceHint: string;
  secSettings: string;
  settingsTabMarks: string;
  settingsTabAudio: string;
  settingsTabBackup: string;
  markColorSubheading: string;
  toggleSectionTitle: string;

  // Audio / Speech Settings & Controls
  audioEngineLabel: string;
  audioChecking: string;
  audioConnected: string;
  audioDisconnected: string;
  audioRecheckBtn: string;
  audioVoiceLabel: string;
  audioTestPlay: string;
  audioTestStop: string;
  audioSpeedLabel: string;
  audioVolumeLabel: string;
  audioPitchLabel: string;
  audioResetCurrentVoice: string;
  audioResetAllVoices: string;
  speechSampleText: string;
  speechPlayBtn: string;
  speechPauseBtn: string;
  speechResumeBtn: string;
  speechStopBtn: string;
  speechPlayTitle: string;
  speechPauseTitle: string;
  speechResumeTitle: string;
  speechStopTitle: string;
  speechVoiceSelectAria: string;
  speechLocalUnreachableNotice: string;
  speechPlayFromTocTitle: string;
  audioDualVoiceSectionLabel: string;
  audioDualVoiceToggleTitle: string;
  audioDualVoiceOn: string;
  audioDualVoiceOff: string;
  audioUserVoiceLabel: string;
  audioAiVoiceLabel: string;
  audioVoiceUseDefault: string;
  audioSwapRoleVoicesTitle: string;
  audioDualVoiceHint: string;
  audioTestDualPlay: string;
  speechUserSampleText: string;
  speechAiSampleText: string;

  // Marks & Pins
  markBtn: string;
  markCurrentPrefix: string;
  markNone: string;
  markClear: string;
  markSetTitle: string;
  secMarkColors: string;
  markAllMono: string;
  markResetColors: string;
  markMonoTitle: string;
  markMonoColorTitle: string;
  markMonoByThemeLabel: string;
  markMonoThemePickTitle: string;
  markMonoThemeResetTitle: string;
  markColorTitle: string;
  markResetOneTitle: string;

  // Backup Compare & Merge Modal
  backupModalTitle: string;
  backupSourceLabel: string;
  backupExportedAtLabel: string;
  backupMissingCats: string;
  backupMissingItems: string;
  backupMissingMedia: string;
  backupConflictItems: string;
  backupIdenticalTotal: string;
  backupFilterAll: string;
  backupFilterMissing: string;
  backupFilterConflict: string;
  backupFilterIdentical: string;
  backupSelectMissingOnly: string;
  backupSelectMissingAndConflict: string;
  backupClearSelection: string;
  backupCreateEmptyCats: string;
  backupBadgeMissing: string;
  backupBadgeConflict: string;
  backupBadgeIdentical: string;
  backupBadgeDir: string;
  backupBadgeItem: string;
  backupBadgeMedia: string;
  backupIncomingNewer: string;
  backupCurrentNewer: string;
  backupNothingToShow: string;
  backupSelectionSummaryPrefix: string;
  backupExecuteBtn: string;
  backupExecutingBtn: string;

  // Save As Modal
  saveAsModalTitle: string;
  saveAsFormatLabel: string;
  saveAsFilenameLabel: string;
  saveAsTimestampLabel: string;
  saveAsTxtHint: string;
  saveAsSubmit: string;

  // New Item Modal
  modalTitle: string;
  modalTitleLabel: string;
  modalTitlePlaceholder: string;
  modalCategoryLabel: string;
  modalFormatLabel: string;
  modalAutoCategory: string;
  modalSubmit: string;

  // TOC & AI Search Archive
  tocBtn: string;
  tocBtnTitle: string;
  tocTitle: string;
  tocCloseTitle: string;
  tocSideLeft: string;
  tocSideRight: string;
  tocSideLeftTitle: string;
  tocSideRightTitle: string;
  tocFontSizeDecreaseTitle: string;
  tocFontSizeIncreaseTitle: string;
  tocResizeTitle: string;
  tocEmptyArchive: string;
  tocEmptyMarkdown: string;
  tocEmptyGeneric: string;
  archiveSavedAt: string;
  archiveTurnsUnit: string;
  archiveSourceUrl: string;
  archiveFilterPlaceholder: string;
  archiveClearFilter: string;
  archiveExpandAll: string;
  archiveCollapseAll: string;
  archiveUserLabel: string;
  archiveAiLabel: string;
  archivePromptDefaultTitle: string;
  archiveCopyBtn: string;
  archiveCopiedBtn: string;
  archiveCodeLabel: string;
  archiveNoMatchingTurns: string;
  archiveTurnPrefix: string;
  archiveToggleTurnTitle: string;
  tocPlayFromHereTitle: string;
  tocToggleReadButtonsTitle: string;
  tocEditBtn: string;
  tocEditDoneBtn: string;
  tocEditTitle: string;
  tocSelectAll: string;
  tocDeselectAll: string;
  tocDeleteSelected: string;
  tocDeleteSelectedTitle: string;
  tocDeleteAfter: string;
  tocDeleteAfterTitle: string;
  tocMoveUpTitle: string;
  tocMoveDownTitle: string;
  tocDeleteOneTitle: string;
  tocMinOneTurnNotice: string;
}

const JA: UiDictionary = {
  searchPlaceholder: 'タイトル・本文・ファイル名で検索',
  clearSearch: '検索をクリア',
  searchScopeAll: '全体',
  searchScopeCategory: 'カテゴリ',
  searchScopeAllTitle: 'すべてのカテゴリを対象に検索',
  searchScopeCategoryTitle: '現在選択中のカテゴリ内のみ検索',
  globalSearchTitle: '全体検索',
  searchHitsLabel: '一致',
  searchPrevHitTitle: '前の一致箇所へ移動',
  searchNextHitTitle: '次の一致箇所へ移動',
  searchTitleMatchOnly: 'タイトル一致',
  fontSizeAria: '文字サイズ',
  sizePrefix: 'SIZE',
  fontPrefix: 'FONT',
  themeSwitcherTitle: 'テーマ切り替え',
  themeCycleTitle: 'クリックでテーマをトグル切替 (BLACK / GRAY / MONO)',
  themeMenuOpenAria: 'テーマ一覧を開く',
  openFolder: '作業フォルダを開く',
  folderConnected: '作業フォルダ接続中',
  folderSwitchTitle: 'クリックして別の作業フォルダを選択',
  folderDisconnectBtn: '解除',
  folderDisconnectTitle: '作業フォルダの接続を解除して通常のブラウザ保存へ戻す（フォルダ内のファイルは削除されません）',
  folderReconnectMsgPrefix: '前回の作業フォルダ',
  folderReconnectMsgSuffix: 'との接続を継続するには「再接続する」を押してください。',
  folderReconnectBtn: '再接続する',
  workspaceModeSubheading: '作業ワークスペース',
  workspaceModeVirtual: '通常保存（ブラウザ内ローカル）',
  workspaceModeFsaPrefix: '作業フォルダ接続中',
  workspaceDisconnectAction: '接続を解除して通常保存へ戻る',
  workspaceModeHint: '作業フォルダ接続中は選択フォルダ内のファイルを直接読み書きします。解除するとブラウザ内保存データへ戻ります。',
  newItem: '新規作成',
  reloadApp: 'アプリ全体を再読み込み',
  reloadAppTitle: '編集内容を保存してアプリ全体を再読み込み',
  fullscreenEnter: 'フルスクリーン表示',
  fullscreenExit: 'フルスクリーン解除',
  openInNewTab: '別タブで開く',
  close: '閉じる',

  categoriesTitle: 'カテゴリ',
  newCategoryTitle: '新規カテゴリフォルダを作成',
  newCategoryLabel: '新規カテゴリーフォルダ名',
  newCategoryPlaceholder: '例: 新規企画',
  newSubcategoryTitle: 'このカテゴリ内にサブカテゴリを作成',
  newSubcategoryLabel: '新規サブカテゴリ名',
  newSubcategoryPlaceholder: '例: 実験案',
  expandSubcategoriesTitle: 'サブカテゴリを開く / 閉じる',
  createBtn: '作成',
  noCategories: 'サブフォルダがありません。右上の「＋」から作成できます。',
  deleteCategoryTitle: 'カテゴリフォルダを削除',
  deleteBtn: '削除',
  cancelBtn: '取消',
  categoryRequiredError: 'フォルダ名を入力してください',
  createFailedError: '作成に失敗しました',
  selectAllCategoriesTitle: 'すべてのカテゴリを選択 / 解除',
  moveCatTopTitle: 'カテゴリを一番上へ移動',
  moveCatUpTitle: 'カテゴリを1つ上へ移動',
  moveCatDownTitle: 'カテゴリを1つ下へ移動',
  moveCatBottomTitle: 'カテゴリを一番下へ移動',
  deleteSelectedCategoriesTitle: '選択したカテゴリを削除',
  renameCategoryTitle: 'カテゴリ名を編集',
  saveCategoryNameTitle: 'カテゴリ名を保存',
  dragCategoryTitle: 'ドラッグして並び替え・他カテゴリへ移動',
  selectModeBtn: 'SELECT',
  selectModeTitle: '複数選択モードを切り替え',
  catViewList: 'LIST',
  catViewTree: 'TREE',
  catViewPulldown: 'DROP',
  catViewListTitle: 'リスト表示に切り替え',
  catViewTreeTitle: 'ツリー表示に切り替え（カテゴリ配下のメモを展開）',
  catViewPulldownTitle: 'プルダウン表示に切り替え',
  catPulldownAria: 'カテゴリを選択（プルダウン）',
  expandAllCats: 'すべて開く',
  collapseAllCats: 'すべて閉じる',
  noItemsInCat: 'メモはありません',
  newCategoryParentLabel: '作成先（親カテゴリ）',
  newCategoryRootOption: '最上位（ルート）',
  moveCategoryBtn: 'MOVE',
  moveCategoryTitle: '選択したカテゴリを別カテゴリ・最上位へ移動',
  moveCategoryModalTitle: 'カテゴリの移動先を選択',
  moveCategorySourceLabel: '移動対象',
  moveCategoryTargetLabel: '移動先の親カテゴリ',
  moveCategoryRootOption: '最上位（ルート）へ移動',
  moveCategoryCurrentBadge: '現在地',
  moveCategoryCollisionBadge: '同名あり',
  moveCategoryIntoHint: 'この中へ移動',
  moveCategoryDropRootHint: 'ここにドロップで最上位（ルート）へ移動',
  dropTargetRootHint: '追加先: 最上位（ルート）に新規作成',
  dropTargetCatPrefix: '追加先',
  dropTargetIntoBadge: 'この中へ追加',
  renumberCategoriesBtn: '連番更新',
  renumberingBtn: '更新中...',
  renumberCategoriesTitle: '最上位カテゴリの先頭番号を現在の並び順で 01_ から一括で付け直す',

  unselected: '未選択',
  sortAria: '並び替え',
  sortManual: '手動順',
  sortUpdated: '日付順（新）',
  sortUpdatedAsc: '日付順（古）',
  sortTitle: '名前順 ↑',
  sortTitleDesc: '名前順 ↓',
  sortStatus: 'ステータス順',
  newFileInCatTitle: 'このカテゴリに新規ファイルを作成',
  selectAllTitle: 'すべて選択 / 解除',
  moveTopTitle: '一番上へ移動',
  moveUpTitle: '1つ上へ移動',
  moveDownTitle: '1つ下へ移動',
  moveBottomTitle: '一番下へ移動',
  deleteSelectedTitle: '選択した項目を削除',
  deleteSelectedConfirm: '削除確定',
  editTitleTitle: 'タイトルを編集',
  saveTitleTitle: 'タイトルを保存',
  cancelEditTitle: '編集をキャンセル',
  batchMarkTitle: '選択中のメモのマークを一括変更',
  batchMarkCountSuffix: '件',
  moveToCategoryBtn: 'MOVE',
  moveToCategoryTitle: '選択したメモを別カテゴリへ移動',
  moveItemModalTitle: 'ファイルの移動先を選択',
  moveTargetCategoryLabel: '移動先カテゴリ',
  moveConfirmBtn: '移動',
  movingConfirmBtn: '移動中...',
  moveSelectedTargetPrefix: '移動先',
  moveSelectPrompt: '移動先を選択してください',
  noOtherCategories: '移動先の他カテゴリがありません',
  copyItemTitle: 'このカテゴリ内でメモを複製',
  copySelectedBtn: 'COPY',
  copySelectedTitle: '選択したメモを現在のカテゴリ内で複製',
  copyToCategoryBtn: 'COPY→',
  copyToCategoryTitle: '選択したメモを別カテゴリへコピー移動（元ファイルも保持）',
  copyItemModalTitle: 'コピー移動先のカテゴリを選択',
  copyTargetCategoryLabel: 'コピー先のカテゴリ',
  copyConfirmBtn: 'コピー移動',
  copyingConfirmBtn: 'コピー中...',
  createShortcutBtn: 'LINK',
  createShortcutTitle: '別カテゴリにこのメモのショートカットを作成',
  shortcutModalTitle: 'ショートカットの作成先を選択',
  shortcutTargetCategoryLabel: 'ショートカットの作成先カテゴリ',
  shortcutConfirmBtn: '作成',
  creatingShortcutConfirmBtn: '作成中...',
  shortcutBadge: 'SHORTCUT',
  shortcutAlreadyExistsBadge: '作成済',
  shortcutBrokenTitle: '参照元ファイルが見つかりません',
  shortcutBrokenDesc: '元のファイルが削除または移動された可能性があります。',
  jumpToShortcutSourceTitle: '元のファイルのカテゴリへ移動',
  deleteShortcutTitle: 'ショートカットを削除（元ファイルは削除されません）',
  moveShortcutModalTitle: 'ショートカットの移動先を選択',
  noShortcutTargetCategories: 'ショートカットを作成できる他カテゴリがありません',
  selectedCountSuffix: '件選択中',
  activeOpenLabel: '表示中',
  filterAll: 'すべて',
  statusMap: {
    未着手: '未着手',
    作業中: '作業中',
    完了: '完了',
  },
  selectCategoryPrompt: '左カラムからカテゴリを選択してください。',
  noMatchingFiles: '条件に一致するファイルが見つかりません。',
  noFilesInFolder: 'このフォルダにはまだファイルがありません。',
  createNewIdea: '新規アイデアを作成',

  emptyTitle: 'アイテムが選択されていません',
  emptyDesc:
    '中央カラムからノートを選択するか、新しいアイデアを作成してください。画像や動画の貼り付け（Ctrl+V / ドラッグ＆ドロップ）にも対応しています。',
  dropToSaveTitle: '画像・動画をドロップして保存',
  dropToSaveTarget: '保存先',
  dropTextFilesTitle: 'テキストファイルをドロップして追加',
  dropTextFilesHint: '対応形式: .txt / .md / .json / .html などのテキストファイル',
  dropFolderOrFilesHint: 'フォルダをドロップでカテゴリ追加（ファイルは一覧へ追加）',
  dropTargetCategoryPrefix: '追加先カテゴリ',
  dropMediaOrTextTitle: 'メディア保存 / テキストファイル追加',
  titlePlaceholder: 'タイトルを入力...',
  titleAria: 'タイトル',
  statusAria: 'ステータス',
  undoBtn: '戻る',
  undoTitle: '元に戻す (Undo)',
  redoBtn: '進む',
  redoTitle: 'やり直す (Redo)',
  whiteboardBtn: '白板',
  whiteboardTitle: 'エディタ部分の白地/テーマ地を切り替え（ホワイトボードモード）',
  viewSplit: '分割',
  viewEdit: '編集',
  viewPreview: 'プレビュー',
  writingHorizontal: '横',
  writingVertical: '縦',
  writingDirectionTitle: '横書き / 縦書きを切り替え（エディタ・プレビュー共通）',
  jumpToStartTitle: '一番前（先頭）へ移動',
  jumpToEndTitle: '一番後ろ（末尾）へ移動',
  copyBtn: 'コピー',
  copiedBtn: 'コピー完了',
  deleteConfirmBtn: '削除確定',
  deleteFileTitle: 'ファイルを削除',
  h1Label: 'H1',
  h2Label: 'H2',
  bulletLabel: '箇条書き',
  checkLabel: 'チェック',
  codeLabel: 'コード',
  addMediaLabel: '画像・動画を追加',
  savingMedia: '保存中...',
  mediaDropHint: 'Ctrl+V またはドラッグ＆ドロップでメディア保存',
  editorPlaceholder:
    'ここにテキストを入力してください（画像・動画はCtrl+Vまたはドラッグ＆ドロップで保存可能）',
  attachedMedia: '添付メディア',
  categoryMedia: 'カテゴリ内メディア',
  insertLink: '挿入',
  deleteMediaTitle: 'このメディアを削除',
  openExternalUrl: '外部リンクを開く',
  enlarge: '拡大表示',
  loadingMedia: 'メディアを読み込み中...',
  mediaNotFound: '見つかりません',
  toggleMediaStripTitle: 'カテゴリー内メディアの表示 / 非表示を切り替え',
  visualBoldLabel: '太字',
  visualBoldTitle: '選択文字を見た目だけ太字にする（保存ファイルはプレーンテキストのまま）',
  visualLargeLabel: '大',
  visualLargeTitle: '選択文字を見た目だけ大きくする（保存ファイルはプレーンテキストのまま）',
  visualClearLabel: '解除',
  visualClearTitle: '選択範囲（未選択時は全体）の見た目書式を解除',
  mdModeVisual: 'ビジュアル',
  mdModeSource: 'ソース',
  mdModeVisualTitle: '記号（# / - / **）を隠して見た目どおりに編集',
  mdModeSourceTitle: 'Markdown記号（# / - / **）をそのまま表示して編集',
  mdBoldTitle: '選択文字を太字にする（Ctrl+B / 保存時は ** で記録）',
  mdClearTitle: '選択範囲または現在行の書式・見出し・箇条書きを解除',
  mdH1Title: '現在行の見出し1 (H1) を切り替え',
  mdH2Title: '現在行の見出し2 (H2) を切り替え',
  mdBulletTitle: '現在行の箇条書きを切り替え',
  mdCheckTitle: '現在行のチェックリストを切り替え',
  mdCodeTitle: 'コードブロックを切り替え / 挿入',
  mdMediaRemoveTitle: 'このメディア行を削除',
  mdChecklistToggleTitle: 'クリックして完了状態を切り替え',

  bottomCopy: 'コピー',
  bottomClear: 'クリア',
  bottomPrint: '印刷',
  bottomOpen: 'ファイルを開く',
  bottomOverwrite: '上書き保存',
  overwrittenBtn: '上書きしました',
  overwrittenNotice: '上書きしました',
  overwriteErrorNotice: '上書き保存に失敗しました',
  bottomSaveAs: '別名保存',

  controlPanelTitle: 'CONTROL PANEL',
  openControlPanel: '編集ツールパネルを開く',
  closeControlPanel: 'パネルを閉じる',
  dragGripTitle: 'ドラッグして項目を並び替え',
  secStatus: '01. ステータス',
  charsUnit: '文字',
  linesUnit: '行',
  secTheme: '02. テーマ切替',
  whiteboardOn: '白板 ON',
  whiteboardOff: '白板 OFF',
  secTransform: '02. テキスト変換',
  secCleaner: '03. テキスト整形',
  cleanHtml: 'HTML除去',
  cleanMd: 'MD除去',
  cleanWhitespace: '空白・改行整理',
  cleanAll: '一括クリーン',
  cleanChat: 'CHAT（チャットログ整形）',
  cleanChatShort: 'CHAT',
  cleanChatTitle: '選択範囲（未選択時は全文）のチャットログを読みやすく整形（Undo対応）',
  cleanChatBlockedTitle: 'すでにMarkdown形式のためCHAT整形は無効です（MD化を戻す場合は「戻る」をご利用ください）',
  cleanChatBlockedNotice: 'Markdown形式にはCHAT整形を実行できません（元に戻す場合は「戻る」をご利用ください）',
  cleanToMd: '目次付きMD変換',
  cleanToMdShort: 'MD化',
  cleanToMdTitle: '選択範囲（未選択時は全文）の通常テキストを、目次が付くMarkdown形式に変換（Undo対応）',
  cleanHtmlProtectedTitle: 'HTML形式ファイルのため無効（HTMLレイアウト保護のため変換できません）',
  cleanHtmlProtectedNotice: 'HTMLデータ保護のため変換を実行できません',
  codeBlockDefaultLabel: 'PROMPT / CODE',
  codeBlockSelectBtn: '選択',
  codeBlockSelectTitle: '枠内のテキストをすべて選択',
  codeBlockCopyBtn: 'コピー',
  codeBlockCopiedBtn: 'コピー済',
  secHistory: '04. 履歴・区切り線',
  secFindReplace: '05. 検索・置換',
  findPlaceholder: '検索文字列...',
  replacePlaceholder: '置換後の文字列...',
  findNextBtn: '次へ',
  replaceBtn: '置換',
  replaceAllBtn: '全置換',
  clearFindBtn: 'クリア',
  foundNotice: '検出',
  notFoundNotice: '該当なし',
  replacedOneNotice: '1件置換',
  replacedCountSuffix: '件置換',
  findScopeLabel: '範囲',
  findScopeAll: '全体',
  findScopeSelection: '選択範囲',
  findScopeAllTitle: 'ノート本文全体を対象に検索・置換',
  findScopeSelectionTitle: 'エディタで選択した範囲内のみを対象に検索・置換',
  findSelectionEmptyNotice: '範囲未選択',
  findSelectionActiveHint: '選択範囲内のみ対象',
  findSelectionMissingHint: 'エディタで範囲を選択してください',
  secTypography: '06. 文字設定',
  fontFamilyLabel: 'フォント種類',
  fontSizeLabel: '文字サイズ',
  fontWeightLabel: '文字の太さ',
  lineHeightLabel: '行間',
  inkOpacityLabel: '文字の濃さ',
  categoryFontSizeLabel: 'カテゴリ文字サイズ',
  itemTitleFontSizeLabel: 'タイトル文字サイズ',
  tocFontSizeLabel: '目次文字サイズ',
  tocWidthLabel: '目次パネル幅',
  fontMono: '等幅',
  fontSans: 'ゴシック',
  fontSerif: '明朝',
  fontMeiryo: 'メイリオ',
  secBackup: '08. バックアップ / 同期',
  backupExportAll: '全体エクスポート',
  backupExporting: '書き出し中...',
  backupCompareImport: '比較インポート',
  backupComparing: '比較解析中...',
  backupHint: '全カテゴリ・メモ・画像動画を1つのJSONに保存し、他PCデータと差分比較して不足分を取り込めます。',
  clearWorkspaceSubheading: 'データリセット',
  clearWorkspaceBtn: '全データをクリア',
  clearWorkspaceConfirmMsg: '読み込み中の全データと表示状態をクリアしますか？（PC上の実ファイルは削除されません）',
  clearWorkspaceConfirmBtn: 'クリア実行',
  clearWorkspaceHint: '現在のフォルダ接続とブラウザ内データを初期化します。PC上の実ファイルは削除されず、「作業フォルダを開く」から新しく読み込み直せます。',
  secSettings: '07. 設定',
  settingsTabMarks: 'カラー設定',
  settingsTabAudio: '音声設定',
  settingsTabBackup: 'システム設定',
  markColorSubheading: 'マークカラー',
  toggleSectionTitle: '折りたたみ / 展開',

  audioEngineLabel: 'LOCAL EDGE-TTS (127.0.0.1:5055)',
  audioChecking: '確認中...',
  audioConnected: '接続OK',
  audioDisconnected: '未接続',
  audioRecheckBtn: '再確認',
  audioVoiceLabel: '読み上げボイス',
  audioTestPlay: '再生テスト',
  audioTestStop: '停止',
  audioSpeedLabel: 'SPEED (RATE)',
  audioVolumeLabel: 'VOLUME',
  audioPitchLabel: 'PITCH',
  audioResetCurrentVoice: '現在のボイスを初期設定',
  audioResetAllVoices: '全ボイス初期設定',
  speechSampleText: 'これはソリッド・ストック・ボードの音声読み上げテストです。設定した速度、音程、音量で再生されます。',
  speechPlayBtn: '再生',
  speechPauseBtn: '一時停止',
  speechResumeBtn: '再開',
  speechStopBtn: '停止',
  speechPlayTitle: 'ノート本文を先頭から読み上げ（プレビューはクリック位置から再生 / Spaceで一時停止）',
  speechPauseTitle: '読み上げを一時停止（Space）',
  speechResumeTitle: '読み上げを再開（Space）',
  speechStopTitle: '読み上げを停止',
  speechVoiceSelectAria: '読み上げボイスを選択',
  speechLocalUnreachableNotice: 'LOCAL EDGE-TTS (127.0.0.1:5055) に接続できません',
  speechPlayFromTocTitle: '選択中の目次項目から読み上げ（Spaceで一時停止）',
  audioDualVoiceSectionLabel: 'アーカイブ役割別ボイス',
  audioDualVoiceToggleTitle: '自分の書き込みとAIの回答で声を変えて読み上げ',
  audioDualVoiceOn: 'ON',
  audioDualVoiceOff: 'OFF',
  audioUserVoiceLabel: '自分の書き込み',
  audioAiVoiceLabel: 'AIの回答',
  audioVoiceUseDefault: '通常ボイス（共通）',
  audioSwapRoleVoicesTitle: '自分の書き込みとAIの回答のボイスを入れ替え',
  audioDualVoiceHint: '各ボイスの速度・音量・音程は上の読み上げボイス選択から個別に調整できます。',
  audioTestDualPlay: '役割ボイスで対話テスト',
  speechUserSampleText: '自分の書き込みの音声です。',
  speechAiSampleText: 'AIの回答の音声です。設定した別の声で読み上げます。',

  markBtn: 'マーク',
  markCurrentPrefix: '現在',
  markNone: 'なし',
  markClear: 'マークを解除',
  markSetTitle: 'マーク・ピン留めを設定',
  secMarkColors: '07. マークアイコン色設定',
  markAllMono: '全単色',
  markResetColors: '初期色',
  markMonoTitle: '単色切替',
  markMonoColorTitle: '全単色モードの色を選択',
  markMonoByThemeLabel: '単色（テーマ別）',
  markMonoThemePickTitle: 'このテーマの単色カラーを選択',
  markMonoThemeResetTitle: 'このテーマの単色を初期色に戻す',
  markColorTitle: 'アイコン色を選択',
  markResetOneTitle: '初期色に戻す',

  backupModalTitle: '全体データの比較・差分インポート',
  backupSourceLabel: '出力元',
  backupExportedAtLabel: '出力日時',
  backupMissingCats: '不足カテゴリ',
  backupMissingItems: '不足メモ',
  backupMissingMedia: '不足メディア',
  backupConflictItems: '差分あり',
  backupIdenticalTotal: '一致済',
  backupFilterAll: 'すべて',
  backupFilterMissing: '不足のみ',
  backupFilterConflict: '差分あり',
  backupFilterIdentical: '一致',
  backupSelectMissingOnly: '不足のみ選択',
  backupSelectMissingAndConflict: '不足＋差分も上書き',
  backupClearSelection: '選択解除',
  backupCreateEmptyCats: '空の不足カテゴリも作成する',
  backupBadgeMissing: '不足・追加',
  backupBadgeConflict: '差分あり',
  backupBadgeIdentical: '一致',
  backupBadgeDir: 'カテゴリ',
  backupBadgeItem: 'メモ',
  backupBadgeMedia: 'メディア',
  backupIncomingNewer: '取込側が新しい',
  backupCurrentNewer: '現在側が新しい',
  backupNothingToShow: '該当する項目はありません。',
  backupSelectionSummaryPrefix: '実行予定',
  backupExecuteBtn: '選択分を取り込む',
  backupExecutingBtn: '取り込み中...',

  saveAsModalTitle: '別名で保存 (エクスポート)',
  saveAsFormatLabel: '保存形式',
  saveAsFilenameLabel: 'ファイル名',
  saveAsTimestampLabel: '日時プレフィックス (YYYYMMDD_HHMM_) を付与',
  saveAsTxtHint: 'Square Editor・Log Viewer 互換の標準テキスト（.txt）で書き出します。',
  saveAsSubmit: '保存する',

  modalTitle: '新規アイデア・メモ作成',
  modalTitleLabel: 'タイトル（ファイル名にも使用）',
  modalTitlePlaceholder: '例: 動画生成フロー改善案',
  modalCategoryLabel: '保存先カテゴリ',
  modalFormatLabel: 'ファイル形式',
  modalAutoCategory: '未整理（自動作成）',
  modalSubmit: '作成する',

  tocBtn: '目次',
  tocBtnTitle: '目次サイドパネルを開く / 閉じる',
  tocTitle: '目次',
  tocCloseTitle: '目次パネルを閉じる',
  tocSideLeft: '左',
  tocSideRight: '右',
  tocSideLeftTitle: '目次パネルを左サイドに表示',
  tocSideRightTitle: '目次パネルを右サイドに表示',
  tocFontSizeDecreaseTitle: '目次の文字を小さくする',
  tocFontSizeIncreaseTitle: '目次の文字を大きくする',
  tocResizeTitle: 'ドラッグで目次の幅を調整（ダブルクリックで初期幅に戻す）',
  tocEmptyArchive: '表示できるターンがありません。',
  tocEmptyMarkdown: '見出し（# / ## / ###）がありません。',
  tocEmptyGeneric: 'このドキュメントには目次項目がありません。',
  archiveSavedAt: '保存日時',
  archiveTurnsUnit: 'ターン',
  archiveSourceUrl: '元URL',
  archiveFilterPlaceholder: 'スレッド内絞込...',
  archiveClearFilter: '絞込をクリア',
  archiveExpandAll: 'すべて開く',
  archiveCollapseAll: 'すべて折りたたむ',
  archiveUserLabel: '自分の書き込み',
  archiveAiLabel: 'AIの回答',
  archivePromptDefaultTitle: 'プロンプトの中身',
  archiveCopyBtn: 'コピー',
  archiveCopiedBtn: 'コピー済',
  archiveCodeLabel: 'コード',
  archiveNoMatchingTurns: '絞り込み条件に一致するターンがありません。',
  archiveTurnPrefix: 'TURN',
  archiveToggleTurnTitle: 'このターンを折りたたむ / 展開する',
  tocPlayFromHereTitle: 'この項目から読み上げを開始',
  tocToggleReadButtonsTitle: '目次ごとの読み上げボタンを表示 / 非表示',
  tocEditBtn: '目次編集',
  tocEditDoneBtn: '編集終了',
  tocEditTitle: '目次のターン単位で削除・並び替えを行う',
  tocSelectAll: '全選択',
  tocDeselectAll: '解除',
  tocDeleteSelected: '削除',
  tocDeleteSelectedTitle: 'チェックしたターンを削除（最低1件は残ります）',
  tocDeleteAfter: '以降削除',
  tocDeleteAfterTitle: '選択中（またはチェック中）のターン以降を末尾まで削除',
  tocMoveUpTitle: '1つ上へ移動',
  tocMoveDownTitle: '1つ下へ移動',
  tocDeleteOneTitle: 'このターンを削除',
  tocMinOneTurnNotice: '最低1ターン残す必要があります',
};

const EN: UiDictionary = {
  searchPlaceholder: 'Search title, content, filename',
  clearSearch: 'Clear search',
  searchScopeAll: 'ALL',
  searchScopeCategory: 'CAT',
  searchScopeAllTitle: 'Search across all categories',
  searchScopeCategoryTitle: 'Search within selected category only',
  globalSearchTitle: 'ALL CATEGORIES',
  searchHitsLabel: 'HITS',
  searchPrevHitTitle: 'Previous match',
  searchNextHitTitle: 'Next match',
  searchTitleMatchOnly: 'Title match',
  fontSizeAria: 'Font Size',
  sizePrefix: 'SIZE',
  fontPrefix: 'FONT',
  themeSwitcherTitle: 'THEME SWITCH',
  themeCycleTitle: 'Click to toggle theme (BLACK / GRAY / MONO)',
  themeMenuOpenAria: 'Open theme list',
  openFolder: 'OPEN FOLDER',
  folderConnected: 'FOLDER LINKED',
  folderSwitchTitle: 'Click to switch work folder',
  folderDisconnectBtn: 'UNLINK',
  folderDisconnectTitle: 'Disconnect work folder and return to browser storage (files on disk are not deleted)',
  folderReconnectMsgPrefix: 'Previous work folder',
  folderReconnectMsgSuffix: 'is saved. Click Reconnect to continue using it.',
  folderReconnectBtn: 'Reconnect',
  workspaceModeSubheading: 'WORKSPACE STORAGE',
  workspaceModeVirtual: 'Browser Local Storage',
  workspaceModeFsaPrefix: 'Linked Folder',
  workspaceDisconnectAction: 'Unlink & Return to Browser Storage',
  workspaceModeHint: 'When linked, edits write directly to the selected folder. Unlinking returns to browser-local storage without deleting any files.',
  newItem: 'NEW FILE',
  reloadApp: 'Reload App',
  reloadAppTitle: 'Save pending edits and reload entire app',
  fullscreenEnter: 'Fullscreen',
  fullscreenExit: 'Exit Fullscreen',
  openInNewTab: 'Open in New Tab',
  close: 'Close',

  categoriesTitle: 'CATEGORIES',
  newCategoryTitle: 'Create new category folder',
  newCategoryLabel: 'New Category Folder Name',
  newCategoryPlaceholder: 'e.g. New Ideas',
  newSubcategoryTitle: 'Create subcategory inside this folder',
  newSubcategoryLabel: 'New Subcategory Name',
  newSubcategoryPlaceholder: 'e.g. Experiments',
  expandSubcategoriesTitle: 'Expand / Collapse subcategories',
  createBtn: 'Create',
  noCategories: 'No subfolders found. Click "+" above to create one.',
  deleteCategoryTitle: 'Delete category folder',
  deleteBtn: 'Delete',
  cancelBtn: 'Cancel',
  categoryRequiredError: 'Please enter a folder name',
  createFailedError: 'Failed to create folder',
  selectAllCategoriesTitle: 'Select All / Deselect Categories',
  moveCatTopTitle: 'Move Category to Top',
  moveCatUpTitle: 'Move Category Up',
  moveCatDownTitle: 'Move Category Down',
  moveCatBottomTitle: 'Move Category to Bottom',
  deleteSelectedCategoriesTitle: 'Delete Selected Categories',
  renameCategoryTitle: 'Rename Category',
  saveCategoryNameTitle: 'Save Category Name',
  dragCategoryTitle: 'Drag to reorder or move into another category',
  selectModeBtn: 'SELECT',
  selectModeTitle: 'Toggle multi-select mode',
  catViewList: 'LIST',
  catViewTree: 'TREE',
  catViewPulldown: 'DROP',
  catViewListTitle: 'Switch to List View',
  catViewTreeTitle: 'Switch to Tree View (expandable notes)',
  catViewPulldownTitle: 'Switch to Pulldown View',
  catPulldownAria: 'Select category pulldown',
  expandAllCats: 'EXPAND ALL',
  collapseAllCats: 'COLLAPSE ALL',
  noItemsInCat: 'No notes',
  newCategoryParentLabel: 'Create In (Parent)',
  newCategoryRootOption: 'Top Level (Root)',
  moveCategoryBtn: 'MOVE',
  moveCategoryTitle: 'Move selected category to another parent or root',
  moveCategoryModalTitle: 'Move Category Destination',
  moveCategorySourceLabel: 'Moving',
  moveCategoryTargetLabel: 'Destination Parent',
  moveCategoryRootOption: 'Move to Top Level (Root)',
  moveCategoryCurrentBadge: 'Current',
  moveCategoryCollisionBadge: 'Name Exists',
  moveCategoryIntoHint: 'Move Inside',
  moveCategoryDropRootHint: 'Drop here to move to Top Level (Root)',
  dropTargetRootHint: 'Target: Top Level (Root)',
  dropTargetCatPrefix: 'Target',
  dropTargetIntoBadge: 'Add Inside',
  renumberCategoriesBtn: 'RENUMBER',
  renumberingBtn: 'UPDATING...',
  renumberCategoriesTitle: 'Renumber top-level categories sequentially from 01_ in current order',

  unselected: 'Unselected',
  sortAria: 'Sort items',
  sortManual: 'Manual',
  sortUpdated: 'Date (New)',
  sortUpdatedAsc: 'Date (Old)',
  sortTitle: 'Name ↑',
  sortTitleDesc: 'Name ↓',
  sortStatus: 'Status',
  newFileInCatTitle: 'Create new file in this category',
  selectAllTitle: 'Select All / Deselect',
  moveTopTitle: 'Move to Top',
  moveUpTitle: 'Move Up',
  moveDownTitle: 'Move Down',
  moveBottomTitle: 'Move to Bottom',
  deleteSelectedTitle: 'Delete Selected',
  deleteSelectedConfirm: 'Confirm',
  editTitleTitle: 'Edit Title',
  saveTitleTitle: 'Save Title',
  cancelEditTitle: 'Cancel Edit',
  batchMarkTitle: 'Batch change mark for selected notes',
  batchMarkCountSuffix: ' selected',
  moveToCategoryBtn: 'MOVE',
  moveToCategoryTitle: 'Move selected note(s) to another category',
  moveItemModalTitle: 'Select Destination Category',
  moveTargetCategoryLabel: 'Move to Category',
  moveConfirmBtn: 'MOVE',
  movingConfirmBtn: 'MOVING...',
  moveSelectedTargetPrefix: 'Target',
  moveSelectPrompt: 'Select a destination',
  noOtherCategories: 'No other categories available',
  copyItemTitle: 'Duplicate note in this category',
  copySelectedBtn: 'COPY',
  copySelectedTitle: 'Duplicate selected note(s) in current category',
  copyToCategoryBtn: 'COPY→',
  copyToCategoryTitle: 'Copy selected note(s) to another category (keeps original)',
  copyItemModalTitle: 'Select Copy Destination Category',
  copyTargetCategoryLabel: 'Copy to Category',
  copyConfirmBtn: 'COPY TO',
  copyingConfirmBtn: 'COPYING...',
  createShortcutBtn: 'LINK',
  createShortcutTitle: 'Create shortcut to note(s) in another category',
  shortcutModalTitle: 'Select Shortcut Destination',
  shortcutTargetCategoryLabel: 'Create Shortcut In',
  shortcutConfirmBtn: 'CREATE',
  creatingShortcutConfirmBtn: 'CREATING...',
  shortcutBadge: 'SHORTCUT',
  shortcutAlreadyExistsBadge: 'EXISTS',
  shortcutBrokenTitle: 'Source note not found',
  shortcutBrokenDesc: 'The original file may have been moved or deleted externally.',
  jumpToShortcutSourceTitle: 'Open original file in its category',
  deleteShortcutTitle: 'Remove shortcut (original file is kept)',
  moveShortcutModalTitle: 'Select Shortcut Move Destination',
  noShortcutTargetCategories: 'No other categories available for shortcut',
  selectedCountSuffix: ' selected',
  activeOpenLabel: 'OPEN',
  filterAll: 'ALL',
  statusMap: {
    未着手: 'TODO',
    作業中: 'WIP',
    完了: 'DONE',
  },
  selectCategoryPrompt: 'Select a category from the left column.',
  noMatchingFiles: 'No matching files found.',
  noFilesInFolder: 'No files in this folder yet.',
  createNewIdea: 'New Idea',

  emptyTitle: 'No Item Selected',
  emptyDesc:
    'Select a note from the middle column or create a new item. You can also paste (Ctrl+V) or drag & drop images and videos.',
  dropToSaveTitle: 'Drop Media to Save',
  dropToSaveTarget: 'Target',
  dropTextFilesTitle: 'Drop Text Files to Add',
  dropTextFilesHint: 'Supported: .txt / .md / .json / .html and plain text files',
  dropFolderOrFilesHint: 'Drop folder to add as category (or drop files)',
  dropTargetCategoryPrefix: 'Target Category',
  dropMediaOrTextTitle: 'Drop Media to Save or Text Files to Import',
  titlePlaceholder: 'Enter title...',
  titleAria: 'Title',
  statusAria: 'Status',
  undoBtn: 'UNDO',
  undoTitle: 'Undo',
  redoBtn: 'REDO',
  redoTitle: 'Redo',
  whiteboardBtn: 'BOARD',
  whiteboardTitle: 'Toggle Whiteboard mode (black text on white canvas)',
  viewSplit: 'SPLIT',
  viewEdit: 'EDIT',
  viewPreview: 'PREVIEW',
  writingHorizontal: 'HOR',
  writingVertical: 'VER',
  writingDirectionTitle: 'Toggle Horizontal / Vertical writing mode (Editor & Preview)',
  jumpToStartTitle: 'Jump to Start',
  jumpToEndTitle: 'Jump to End',
  copyBtn: 'COPY',
  copiedBtn: 'COPIED',
  deleteConfirmBtn: 'CONFIRM',
  deleteFileTitle: 'Delete file',
  h1Label: 'H1',
  h2Label: 'H2',
  bulletLabel: 'List',
  checkLabel: 'Check',
  codeLabel: 'Code',
  addMediaLabel: 'Add Media',
  savingMedia: 'Saving...',
  mediaDropHint: 'Paste (Ctrl+V) or drag & drop images/videos',
  editorPlaceholder:
    'Type text here... (Paste or drag & drop images/videos to save in assets/)',
  attachedMedia: 'ATTACHED MEDIA',
  categoryMedia: 'FOLDER MEDIA',
  insertLink: 'INSERT',
  deleteMediaTitle: 'Delete media file',
  openExternalUrl: 'Open URL',
  enlarge: 'EXPAND',
  loadingMedia: 'Loading media...',
  mediaNotFound: 'Not found',
  toggleMediaStripTitle: 'Show / Hide Category Media',
  visualBoldLabel: 'BOLD',
  visualBoldTitle: 'Visually bold selected text (saved file stays plain text)',
  visualLargeLabel: 'LARGE',
  visualLargeTitle: 'Visually enlarge selected text (saved file stays plain text)',
  visualClearLabel: 'CLEAR',
  visualClearTitle: 'Clear visual formatting on selection (or all if none selected)',
  mdModeVisual: 'VISUAL',
  mdModeSource: 'SOURCE',
  mdModeVisualTitle: 'Edit cleanly without raw Markdown symbols (#, -, **)',
  mdModeSourceTitle: 'Edit raw Markdown source symbols directly',
  mdBoldTitle: 'Toggle bold (**text**) on selection (Ctrl+B)',
  mdClearTitle: 'Clear inline formatting or reset block to plain paragraph',
  mdH1Title: 'Toggle Heading 1 on current line',
  mdH2Title: 'Toggle Heading 2 on current line',
  mdBulletTitle: 'Toggle bullet list on current line',
  mdCheckTitle: 'Toggle checklist on current line',
  mdCodeTitle: 'Toggle or insert code block',
  mdMediaRemoveTitle: 'Remove media block',
  mdChecklistToggleTitle: 'Click to toggle checked state',

  bottomCopy: 'COPY',
  bottomClear: 'CLEAR',
  bottomPrint: 'PRINT',
  bottomOpen: 'OPEN',
  bottomOverwrite: 'OVERWRITE',
  overwrittenBtn: 'OVERWRITTEN',
  overwrittenNotice: 'Overwritten',
  overwriteErrorNotice: 'Failed to overwrite',
  bottomSaveAs: 'SAVE AS',

  controlPanelTitle: 'CONTROL PANEL',
  openControlPanel: 'Open Control Panel',
  closeControlPanel: 'Close Panel',
  dragGripTitle: 'Drag to reorder section',
  secStatus: '01. STATUS',
  charsUnit: 'CHARS',
  linesUnit: 'LINES',
  secTheme: '02. THEME BANK',
  whiteboardOn: 'BOARD ON',
  whiteboardOff: 'BOARD OFF',
  secTransform: '02. TRANSFORM ENGINE',
  secCleaner: '03. CLEANER',
  cleanHtml: 'STRIP HTML',
  cleanMd: 'STRIP MD',
  cleanWhitespace: 'TIDY SPACE',
  cleanAll: 'CLEAN ALL',
  cleanChat: 'CHAT (FORMAT LOG)',
  cleanChatShort: 'CHAT',
  cleanChatTitle: 'Format copied chat log for selection or entire note (Undoable)',
  cleanChatBlockedTitle: 'CHAT format is disabled on Markdown documents (use Undo to revert TO MD)',
  cleanChatBlockedNotice: 'CHAT format cannot run on Markdown documents (use Undo to revert)',
  cleanToMd: 'TO MD (HEADINGS & TOC)',
  cleanToMdShort: 'TO MD',
  cleanToMdTitle: 'Convert plain text in selection or entire note into structured Markdown with headings for TOC (Undoable)',
  cleanHtmlProtectedTitle: 'Disabled on HTML files (protected to preserve HTML layout)',
  cleanHtmlProtectedNotice: 'Conversion is blocked on HTML files to preserve layout',
  codeBlockDefaultLabel: 'PROMPT / CODE',
  codeBlockSelectBtn: 'SELECT',
  codeBlockSelectTitle: 'Select all text inside this box',
  codeBlockCopyBtn: 'COPY',
  codeBlockCopiedBtn: 'COPIED',
  secHistory: '04. LINE & DIVIDERS',
  secFindReplace: '05. FIND / REPLACE',
  findPlaceholder: 'Find text...',
  replacePlaceholder: 'Replace with...',
  findNextBtn: 'NEXT',
  replaceBtn: 'REP',
  replaceAllBtn: 'ALL',
  clearFindBtn: 'CLR',
  foundNotice: 'FOUND',
  notFoundNotice: 'NONE',
  replacedOneNotice: '1 REPLACED',
  replacedCountSuffix: ' REPLACED',
  findScopeLabel: 'SCOPE',
  findScopeAll: 'ALL',
  findScopeSelection: 'SELECTION',
  findScopeAllTitle: 'Find & replace across the entire note',
  findScopeSelectionTitle: 'Find & replace only within the selected text range',
  findSelectionEmptyNotice: 'NO SEL',
  findSelectionActiveHint: 'Scoped to selection',
  findSelectionMissingHint: 'Select text in editor first',
  secTypography: '06. TYPOGRAPHY',
  fontFamilyLabel: 'FONT FAMILY',
  fontSizeLabel: 'FONT SIZE',
  fontWeightLabel: 'FONT WEIGHT',
  lineHeightLabel: 'LINE HEIGHT',
  inkOpacityLabel: 'INK OPACITY',
  categoryFontSizeLabel: 'CATEGORY SIZE',
  itemTitleFontSizeLabel: 'TITLE SIZE',
  tocFontSizeLabel: 'OUTLINE SIZE',
  tocWidthLabel: 'OUTLINE WIDTH',
  fontMono: 'MONO',
  fontSans: 'GOTHIC',
  fontSerif: 'MINCHO',
  fontMeiryo: 'MEIRYO',
  secBackup: '08. BACKUP & SYNC',
  backupExportAll: 'EXPORT ALL',
  backupExporting: 'EXPORTING...',
  backupCompareImport: 'COMPARE IMPORT',
  backupComparing: 'ANALYZING...',
  backupHint: 'Export all categories, notes, and media as JSON, or compare with another PC backup to merge missing items.',
  clearWorkspaceSubheading: 'WORKSPACE RESET',
  clearWorkspaceBtn: 'CLEAR ALL DATA',
  clearWorkspaceConfirmMsg: 'Clear all loaded workspace data and cached state? (Files on your PC are never deleted.)',
  clearWorkspaceConfirmBtn: 'CONFIRM CLEAR',
  clearWorkspaceHint: 'Clears the active folder mount and browser-cached data without deleting files on disk. You can then open a new Work Folder from scratch.',
  secSettings: '07. SETTINGS',
  settingsTabMarks: 'COLOR',
  settingsTabAudio: 'AUDIO',
  settingsTabBackup: 'SYSTEM',
  markColorSubheading: 'MARK COLOR',
  toggleSectionTitle: 'Collapse / Expand',

  audioEngineLabel: 'LOCAL EDGE-TTS (127.0.0.1:5055)',
  audioChecking: 'CHECKING...',
  audioConnected: 'CONNECTED',
  audioDisconnected: 'OFFLINE',
  audioRecheckBtn: 'CHECK',
  audioVoiceLabel: 'VOICE',
  audioTestPlay: 'TEST PLAY',
  audioTestStop: 'STOP',
  audioSpeedLabel: 'SPEED (RATE)',
  audioVolumeLabel: 'VOLUME',
  audioPitchLabel: 'PITCH',
  audioResetCurrentVoice: 'RESET CURRENT VOICE',
  audioResetAllVoices: 'RESET ALL VOICES',
  speechSampleText: 'This is a speech synthesis test for Solid Stock Board at the configured speed, pitch, and volume.',
  speechPlayBtn: 'READ',
  speechPauseBtn: 'PAUSE',
  speechResumeBtn: 'RESUME',
  speechStopBtn: 'STOP',
  speechPlayTitle: 'Read note aloud (click in preview to read from position / Space to pause)',
  speechPauseTitle: 'Pause reading (Space)',
  speechResumeTitle: 'Resume reading (Space)',
  speechStopTitle: 'Stop reading',
  speechVoiceSelectAria: 'Select speech voice',
  speechLocalUnreachableNotice: 'LOCAL EDGE-TTS (127.0.0.1:5055) UNREACHABLE',
  speechPlayFromTocTitle: 'Read aloud from selected outline item (Space to pause)',
  audioDualVoiceSectionLabel: 'ARCHIVE ROLE VOICES',
  audioDualVoiceToggleTitle: 'Use separate voices for My Prompt and AI Response',
  audioDualVoiceOn: 'ON',
  audioDualVoiceOff: 'OFF',
  audioUserVoiceLabel: 'My Prompt',
  audioAiVoiceLabel: 'AI Response',
  audioVoiceUseDefault: 'Default Voice',
  audioSwapRoleVoicesTitle: 'Swap user and AI voices',
  audioDualVoiceHint: 'Adjust speed, volume, and pitch per voice in the selector above.',
  audioTestDualPlay: 'TEST ROLE DIALOGUE',
  speechUserSampleText: 'This is the voice for your prompt.',
  speechAiSampleText: 'This is the AI response voice.',

  markBtn: 'MARK',
  markCurrentPrefix: 'Current',
  markNone: 'None',
  markClear: 'Clear Mark',
  markSetTitle: 'Set Mark / Pin',
  secMarkColors: '07. MARK ICON COLORS',
  markAllMono: 'ALL MONO',
  markResetColors: 'RESET',
  markMonoTitle: 'Toggle Monochrome',
  markMonoColorTitle: 'Pick Monochrome Color',
  markMonoByThemeLabel: 'MONO BY THEME',
  markMonoThemePickTitle: 'Pick monochrome color for this theme',
  markMonoThemeResetTitle: 'Reset this theme monochrome color',
  markColorTitle: 'Pick Icon Color',
  markResetOneTitle: 'Reset to Default',

  backupModalTitle: 'Compare & Merge Workspace Backup',
  backupSourceLabel: 'Source',
  backupExportedAtLabel: 'Exported',
  backupMissingCats: 'Missing Folders',
  backupMissingItems: 'Missing Notes',
  backupMissingMedia: 'Missing Media',
  backupConflictItems: 'Modified',
  backupIdenticalTotal: 'Matched',
  backupFilterAll: 'ALL',
  backupFilterMissing: 'MISSING',
  backupFilterConflict: 'DIFF',
  backupFilterIdentical: 'MATCHED',
  backupSelectMissingOnly: 'Missing Only',
  backupSelectMissingAndConflict: 'Missing + Overwrite Diff',
  backupClearSelection: 'Clear',
  backupCreateEmptyCats: 'Also create empty missing categories',
  backupBadgeMissing: 'MISSING',
  backupBadgeConflict: 'DIFF',
  backupBadgeIdentical: 'MATCHED',
  backupBadgeDir: 'FOLDER',
  backupBadgeItem: 'NOTE',
  backupBadgeMedia: 'MEDIA',
  backupIncomingNewer: 'Backup is newer',
  backupCurrentNewer: 'Local is newer',
  backupNothingToShow: 'No items match this filter.',
  backupSelectionSummaryPrefix: 'Queue',
  backupExecuteBtn: 'Apply Import',
  backupExecutingBtn: 'Importing...',

  saveAsModalTitle: 'Save As (Export File)',
  saveAsFormatLabel: 'Format',
  saveAsFilenameLabel: 'File Name',
  saveAsTimestampLabel: 'Include Date & Time Prefix (YYYYMMDD_HHMM_)',
  saveAsTxtHint: 'Exports clean UTF-8 plain text (.txt) compatible with Square Editor & Log Viewer.',
  saveAsSubmit: 'Save File',

  modalTitle: 'Create New Item',
  modalTitleLabel: 'Title (also used as filename)',
  modalTitlePlaceholder: 'e.g. Video Workflow Spec',
  modalCategoryLabel: 'Target Category',
  modalFormatLabel: 'File Format',
  modalAutoCategory: 'Unsorted (Auto-create)',
  modalSubmit: 'Create',

  tocBtn: 'TOC',
  tocBtnTitle: 'Toggle Table of Contents side panel',
  tocTitle: 'OUTLINE',
  tocCloseTitle: 'Close outline panel',
  tocSideLeft: 'L',
  tocSideRight: 'R',
  tocSideLeftTitle: 'Dock outline panel on left side',
  tocSideRightTitle: 'Dock outline panel on right side',
  tocFontSizeDecreaseTitle: 'Decrease outline font size',
  tocFontSizeIncreaseTitle: 'Increase outline font size',
  tocResizeTitle: 'Drag to resize outline width (double-click to reset)',
  tocEmptyArchive: 'No turns to display.',
  tocEmptyMarkdown: 'No headings (# / ## / ###) found.',
  tocEmptyGeneric: 'No outline items in this document.',
  archiveSavedAt: 'Saved',
  archiveTurnsUnit: 'turns',
  archiveSourceUrl: 'Source URL',
  archiveFilterPlaceholder: 'Filter thread...',
  archiveClearFilter: 'Clear filter',
  archiveExpandAll: 'Expand all',
  archiveCollapseAll: 'Collapse all',
  archiveUserLabel: 'My Prompt',
  archiveAiLabel: 'AI Response',
  archivePromptDefaultTitle: 'Prompt Content',
  archiveCopyBtn: 'Copy',
  archiveCopiedBtn: 'Copied',
  archiveCodeLabel: 'Code',
  archiveNoMatchingTurns: 'No turns match the filter.',
  archiveTurnPrefix: 'TURN',
  archiveToggleTurnTitle: 'Collapse / Expand turn',
  tocPlayFromHereTitle: 'Read aloud from this item',
  tocToggleReadButtonsTitle: 'Show / Hide read-aloud buttons in outline',
  tocEditBtn: 'EDIT',
  tocEditDoneBtn: 'DONE',
  tocEditTitle: 'Delete or reorder turns from outline',
  tocSelectAll: 'All',
  tocDeselectAll: 'None',
  tocDeleteSelected: 'Delete',
  tocDeleteSelectedTitle: 'Delete checked turns (at least 1 must remain)',
  tocDeleteAfter: 'Cut After',
  tocDeleteAfterTitle: 'Delete from selected or checked turn to end',
  tocMoveUpTitle: 'Move turn up',
  tocMoveDownTitle: 'Move turn down',
  tocDeleteOneTitle: 'Delete this turn',
  tocMinOneTurnNotice: 'At least 1 turn must remain',
};

export function getDict(lang: AppLanguage): UiDictionary {
  return lang === 'en' ? EN : JA;
}
