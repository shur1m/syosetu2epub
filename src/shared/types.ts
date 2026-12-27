export type BookmeterShelf = 'read' | 'reading' | 'stacked' | 'wish';
export type ReadingStatus =
  | 'reading'
  | 'completed'
  | 'stacked'
  | 'wish'
  | 'unread'
  | 'on_hold'
  | 'dropped';
export type WritingDirection = 'vertical' | 'horizontal';
export type SpacingMode = 'original' | 'smart' | 'compact';
export type ExportFormat = 'epub' | 'kepub';
export type PublicationStatus = 'ongoing' | 'completed' | 'short_story' | 'unknown';
export type ThemeMode = 'system' | 'light' | 'dark' | 'eink' | 'matcha' | 'aizome' | 'sakura';
export type AppLanguage = 'en' | 'ja';
export type CoverPalette = 'indigo' | 'vermilion' | 'matcha' | 'sumi' | 'plum' | 'ochre';

export interface BookmeterBook {
  bookId: string;
  title: string;
  author: string;
  coverUrl?: string;
  pageCount?: number;
  url: string;
  shelf: BookmeterShelf;
  readDate?: string;
  review?: string;
  registrationsCount?: number;
  reviewsCount?: number;
  syncedAt: string;
  pushedToRemote?: boolean;
}

export interface BookmeterAccountStatus {
  userId: string;
  userName?: string;
  avatarUrl?: string;
  isSignedIn: boolean;
  autoSync: boolean;
  lastSyncedAt?: string;
  counts: Record<BookmeterShelf, number>;
}

export interface BookmeterSearchItem {
  bookId: string;
  title: string;
  author: string;
  coverUrl?: string;
  pageCount?: number;
  url: string;
  registrationsCount?: number;
  reviewsCount?: number;
  currentShelf?: BookmeterShelf;
}

export interface BookmeterSearchResult {
  query: string;
  page: number;
  items: BookmeterSearchItem[];
}

export interface BookmeterRecommendationsResult {
  basedOnAuthors: string[];
  items: BookmeterSearchItem[];
}

export type BookRecommendationCategory =
  | 'mix'
  | 'for_you'
  | 'awards'
  | 'bestsellers'
  | 'trending_wish'
  | 'bunko'
  | 'light_novel'
  | 'mystery_sf';

export type BookRecommendationSourceId =
  | 'bookmeter_author'
  | 'bookmeter_ranking'
  | 'bookmeter_wish'
  | 'hontai'
  | 'naoki'
  | 'akutagawa'
  | 'tohan'
  | 'wiki_mystery'
  | 'wiki_sf'
  | 'wiki_ranobe'
  | 'wiki_literary';

export interface BookRecommendationItem {
  id: string;
  bookId?: string;
  isbn?: string;
  title: string;
  author: string;
  publisher?: string;
  coverUrl?: string;
  pageCount?: number;
  url: string;
  registrationsCount?: number;
  reviewsCount?: number;
  currentShelf?: BookmeterShelf;
  sourceId: BookRecommendationSourceId;
  sourceLabel: string;
  awardBadge?: string;
  reason?: string;
  year?: string;
  synopsis?: string;
}

export interface BookRecommendationRequest {
  category?: BookRecommendationCategory;
  page?: number;
  limit?: number;
  seed?: number;
  excludeIds?: string[];
  dismissedIds?: string[];
}

export interface BookRecommendationFeedResult {
  category: BookRecommendationCategory;
  page: number;
  hasMore: boolean;
  basedOnAuthors: string[];
  activeSources: string[];
  items: BookRecommendationItem[];
}

export type SyosetuRecommendationMode =
  | 'mix'
  | 'for_you'
  | 'completed_gems'
  | 'rising'
  | 'same_author'
  | 'long_reads'
  | 'short_stories';

export interface SyosetuRecommendationRequest {
  site?: 'ncode' | 'novel18';
  mode?: SyosetuRecommendationMode;
  page?: number;
  limit?: number;
  seed?: number;
  excludeCodes?: string[];
  dismissedCodes?: string[];
}

export interface BookmeterSyncResult {
  status: BookmeterAccountStatus;
  totalSynced: number;
  counts: Record<BookmeterShelf, number>;
}

export interface BookmeterPushResult {
  book: BookmeterBook;
  syncedToRemote: boolean;
  requiresSignIn?: boolean;
  message: string;
}

export type DiscoverOrder =
  | 'dailypoint'
  | 'weeklypoint'
  | 'monthlypoint'
  | 'quarterpoint'
  | 'yearlypoint'
  | 'hyoka'
  | 'favnovelcnt'
  | 'reviewcnt'
  | 'weekly'
  | 'new'
  | 'lengthdesc'
  | 'lengthasc';

export type DiscoverNovelType = '' | 'er' | 'r' | 't' | 're';

export interface DiscoverQuery {
  site?: 'ncode' | 'novel18';
  word?: string;
  notword?: string;
  tagsOnly?: boolean;
  genres?: number[]; // Official Syosetu genre codes (e.g. 201, 202, 101)
  nocGenres?: number[]; // Official Novel18 nocgenre codes (1..4)
  order?: DiscoverOrder;
  novelType?: DiscoverNovelType;
  minLength?: number;
  maxLength?: number;
  isTensei?: boolean;
  isTenni?: boolean;
  excludeGore?: boolean;
  page?: number;
  limit?: number;
}

export interface DiscoverNovelItem {
  seriesCode: string;
  sourceSite: 'ncode' | 'novel18';
  url: string;
  title: string;
  author: string;
  synopsis: string;
  genreCode: number;
  bigGenreCode: number;
  tags: string[];
  publicationStatus: PublicationStatus;
  isShortStory: boolean;
  totalChapters: number;
  charCount: number;
  globalPoints: number;
  bookmarks: number;
  reviews: number;
  dailyPoints?: number;
  weeklyPoints?: number;
  monthlyPoints?: number;
  lastUpdatedAt: string;
  alreadyInLibrary: boolean;
  reason?: string;
  reasonKind?: 'tag' | 'genre' | 'author' | 'completed_gem' | 'rising' | 'long' | 'short' | 'popular';
}

export interface DiscoverSearchResult {
  totalCount: number;
  page: number;
  limit: number;
  items: DiscoverNovelItem[];
}

export interface PersonalizedRecommendationResult {
  basedOnTags: string[];
  basedOnGenres: number[];
  basedOnAuthors?: string[];
  mode?: SyosetuRecommendationMode;
  page?: number;
  hasMore?: boolean;
  items: DiscoverNovelItem[];
}

export interface ChapterMeta {
  index: number; // 1-based chapter index
  title: string;
  arc?: string;
  publishedAt?: string;
  updatedAt?: string;
  cached: boolean;
}

export interface NovelBuildOptions {
  writingDirection: WritingDirection;
  spacingMode: SpacingMode;
  includePreface: boolean;
  includeAfterword: boolean;
  autoTateChuYoko: boolean;
  preferredFormat: ExportFormat;
  minChapter?: number;
  maxChapter?: number;
}

export interface KoboSyncInfo {
  filePath: string; // Relative path inside Kobo mount
  format: ExportFormat;
  syncedAt: string;
  syncedChapters: number;
  deviceSerial?: string;
  koboPercentRead?: number;
  koboReadStatus?: number; // 0=unread, 1=reading, 2=finished
  koboDateLastRead?: string;
}

export interface NovelRecord {
  seriesCode: string; // e.g., n1234ab
  sourceSite: 'ncode' | 'novel18';
  url: string;
  title: string;
  customTitle?: string;
  author: string;
  synopsis: string;
  tags: string[];
  shelves: string[];
  publicationStatus: PublicationStatus;
  isShortStory: boolean;

  // Chapter tracking
  totalRemoteChapters: number;
  cachedChapters: number;
  builtChapters: number;
  chapters: ChapterMeta[];
  chapterCount?: number;
  highestCachedChapter?: number;

  // Reading progress
  readingStatus: ReadingStatus;
  currentChapter: number; // 0 = not started
  readingPercent: number; // 0..100
  rating?: number; // 1..5
  notes: string;

  // Files & cover
  coverPath?: string; // Absolute path to cover image file
  coverUrl?: string; // Direct renderer-accessible URL (e.g. syosetu-cover://...)
  coverUpdatedAt?: number; // Persistent cache-busting timestamp updated when cover changes
  coverPalette: CoverPalette;
  epubPath?: string;
  kepubPath?: string;

  // Per-book build options (overrides defaults)
  buildOptions: NovelBuildOptions;

  // Kobo tracking
  koboSync?: KoboSyncInfo;

  // Timestamps (ISO 8601)
  addedAt: string;
  lastCheckedAt?: string;
  lastDownloadedAt?: string;
  lastBuiltAt?: string;
  lastReadAt?: string;
  updatedAt: string;
}

export interface AppSettings {
  language: AppLanguage;
  theme: ThemeMode;
  libraryDir: string; // Where covers, cache, and built EPUBs are stored
  defaultWritingDirection: WritingDirection;
  defaultSpacingMode: SpacingMode;
  defaultIncludePreface: boolean;
  defaultIncludeAfterword: boolean;
  defaultAutoTateChuYoko: boolean;
  defaultExportFormat: ExportFormat;
  requestDelayMs: number; // Polite delay between Syosetu chapter requests
  koboSubfolderTemplate: string; // e.g. "Syosetu/{author}" or "Syosetu"
  koboPreferKepub: boolean;
  koboCustomMountPath: string; // Optional manual Kobo mount path for testing or custom mount points
  autoSyncKoboProgressOnConnect: boolean;
  bookmeterUserId: string;
  bookmeterAutoSync: boolean;
}

export interface KoboDevice {
  id: string;
  name: string;
  mountPath: string;
  model?: string;
  serial?: string;
  firmwareVersion?: string;
  totalBytes?: number;
  freeBytes?: number;
  isCustomPath?: boolean;
  hasDatabase: boolean;
}

export interface KoboBookEntry {
  contentId: string;
  title: string;
  author: string;
  percentRead: number;
  readStatus: number; // 0 unread, 1 reading, 2 finished
  dateLastRead?: string;
  timeSpentSeconds?: number;
  chapterIdBookmarked?: string;
  detectedChapter?: number;
  filePath?: string;
  matchedSeriesCode?: string;
}

export interface DownloadTaskProgress {
  taskId: string;
  seriesCode: string;
  title: string;
  phase: 'fetching_toc' | 'downloading' | 'building' | 'done' | 'error' | 'cancelled';
  current: number;
  total: number;
  message: string;
  error?: string;
}

export interface NovelPreview {
  seriesCode: string;
  sourceSite: 'ncode' | 'novel18';
  url: string;
  title: string;
  author: string;
  synopsis: string;
  publicationStatus: PublicationStatus;
  isShortStory: boolean;
  totalChapters: number;
  chapters: ChapterMeta[];
  alreadyInLibrary: boolean;
}

export interface AddNovelRequest {
  urlOrCode: string;
  sourceSiteHint?: 'ncode' | 'novel18';
  downloadMode: 'all' | 'range' | 'first_n' | 'metadata_only';
  initialReadingStatus?: ReadingStatus;
  minChapter?: number;
  maxChapter?: number;
  firstN?: number;
  buildOptions?: Partial<NovelBuildOptions>;
}

export interface ContinueDownloadRequest {
  seriesCode: string;
  mode: 'all_new' | 'more_n' | 'range';
  moreCount?: number;
  minChapter?: number;
  maxChapter?: number;
  rebuildFormat?: ExportFormat;
}

export interface UpdateCheckResult {
  seriesCode: string;
  title: string;
  previousTotal: number;
  newTotal: number;
  newChapters: number;
  error?: string;
}

export interface KoboProgressSyncResult {
  updatedNovels: Array<{
    seriesCode: string;
    title: string;
    previousPercent: number;
    newPercent: number;
    newChapter: number;
    newStatus: ReadingStatus;
  }>;
  totalBooksOnKobo: number;
  matchedBooks: number;
}

export interface ChapterContentView {
  seriesCode: string;
  chapterIndex: number;
  title: string;
  arc?: string;
  totalCachedChapters: number;
  prefaceHtml?: string;
  bodyHtml: string;
  afterwordHtml?: string;
}

export interface CliImportResult {
  importedCount: number;
  skippedCount: number;
  importedTitles: string[];
}

export interface LibraryBackupImportResult {
  canceled?: boolean;
  importedNovels: number;
  updatedNovels: number;
  importedBookmeter: number;
  updatedBookmeter: number;
}

export interface DesktopAPI {
  // Library
  getLibrary: () => Promise<NovelRecord[]>;
  getNovel: (seriesCode: string) => Promise<NovelRecord | null>;
  previewNovel: (urlOrCode: string, sourceSiteHint?: 'ncode' | 'novel18') => Promise<NovelPreview>;
  addNovel: (req: AddNovelRequest) => Promise<NovelRecord>;
  continueDownload: (req: ContinueDownloadRequest) => Promise<NovelRecord>;
  cancelDownload: (seriesCode: string) => Promise<void>;
  checkNovelUpdates: (seriesCode: string) => Promise<UpdateCheckResult>;
  checkAllUpdates: () => Promise<UpdateCheckResult[]>;
  updateNovelMeta: (seriesCode: string, patch: Partial<NovelRecord>) => Promise<NovelRecord>;
  clearNovelCache: (seriesCode: string) => Promise<NovelRecord>;
  deleteNovel: (seriesCode: string, deleteFiles: boolean) => Promise<void>;

  // Building & Export
  rebuildEbook: (seriesCode: string, format?: ExportFormat, customRange?: { minChapter?: number; maxChapter?: number }) => Promise<{ outputPath: string; novel: NovelRecord }>;
  exportEbookAs: (seriesCode: string, format: ExportFormat, customRange?: { minChapter?: number; maxChapter?: number }) => Promise<{ outputPath: string | null }>;
  revealInFolder: (filePath: string) => Promise<void>;
  openExternalUrl: (url: string) => Promise<void>;

  // Covers
  pickCoverImage: (seriesCode: string) => Promise<NovelRecord | null>;
  setCoverFromPath: (seriesCode: string, filePath: string) => Promise<NovelRecord>;
  setCoverFromDataUrl: (seriesCode: string, dataUrl: string) => Promise<NovelRecord>;
  setCoverFromUrl: (seriesCode: string, imageUrl: string) => Promise<NovelRecord>;
  generateTypographicCover: (seriesCode: string, palette: CoverPalette) => Promise<NovelRecord>;
  removeCover: (seriesCode: string) => Promise<NovelRecord>;
  getCoverDataUrl: (seriesCode: string) => Promise<string | null>;

  // Reader
  getChapterContent: (seriesCode: string, chapterIndex: number) => Promise<ChapterContentView>;

  // Discovery & Recommendations (Syosetu Official API)
  discoverSearch: (query: DiscoverQuery) => Promise<DiscoverSearchResult>;
  getPersonalizedRecommendations: (
    reqOrSite?: 'ncode' | 'novel18' | SyosetuRecommendationRequest
  ) => Promise<PersonalizedRecommendationResult>;

  // Multi-source Japanese Normal Book Recommendations
  getBookRecommendations: (
    req?: BookRecommendationRequest
  ) => Promise<BookRecommendationFeedResult>;
  resolveBookmeterBook: (title: string, author?: string) => Promise<BookmeterSearchItem | null>;

  // Bookmeter (読書メーター) — separate from web fictions
  getBookmeterStatus: () => Promise<BookmeterAccountStatus>;
  getBookmeterBooks: () => Promise<BookmeterBook[]>;
  syncBookmeter: (userId?: string) => Promise<BookmeterSyncResult>;
  signInBookmeter: () => Promise<BookmeterAccountStatus>;
  signOutBookmeter: () => Promise<BookmeterAccountStatus>;
  searchBookmeter: (keyword: string, page?: number) => Promise<BookmeterSearchResult>;
  getBookmeterRecommendations: () => Promise<BookmeterRecommendationsResult>;
  setBookmeterBookShelf: (
    book: BookmeterSearchItem | BookmeterBook,
    shelf: BookmeterShelf,
    review?: string
  ) => Promise<BookmeterPushResult>;
  removeBookmeterBook: (bookId: string) => Promise<void>;

  // Kobo
  detectKoboDevices: () => Promise<KoboDevice[]>;
  getKoboBooks: (mountPath: string) => Promise<KoboBookEntry[]>;
  sendToKobo: (seriesCodes: string[], mountPath: string, format?: ExportFormat) => Promise<{
    sent: Array<{ seriesCode: string; destinationPath: string }>;
    errors: Array<{ seriesCode: string; error: string }>;
  }>;
  syncProgressFromKobo: (mountPath: string) => Promise<KoboProgressSyncResult>;
  ejectKobo: (mountPath: string) => Promise<{ success: boolean; message: string }>;

  // Settings & Utilities
  getSettings: () => Promise<AppSettings>;
  updateSettings: (patch: Partial<AppSettings>) => Promise<AppSettings>;
  pickFolder: (title?: string) => Promise<string | null>;
  importLegacyCliLibrary: (folderPath?: string) => Promise<CliImportResult>;
  exportLibraryBackup: () => Promise<{ outputPath: string | null }>;
  importLibraryBackup: (filePath?: string) => Promise<LibraryBackupImportResult>;
  getAppInfo: () => Promise<{ version: string; platform: string; isElectron: boolean }>;

  // Events
  onDownloadProgress: (callback: (progress: DownloadTaskProgress) => void) => () => void;
  onLibraryChanged: (callback: () => void) => () => void;
  onKoboStatusChanged: (callback: (devices: KoboDevice[]) => void) => () => void;
  onKoboProgressSynced: (
    callback: (payload: { deviceName: string; result: KoboProgressSyncResult }) => void
  ) => () => void;
  onBookmeterChanged: (callback: () => void) => () => void;
}
