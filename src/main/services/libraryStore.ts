import fs from 'fs';
import path from 'path';
import {
  AppSettings,
  BookmeterBook,
  CliImportResult,
  CoverPalette,
  NovelBuildOptions,
  NovelRecord,
} from '../../shared/types';
import {
  AppPaths,
  ensureAppDirs,
  getDefaultLibraryDir,
  getNovelCacheDir,
  migrateLegacyChapterCache,
  resolveAppPaths,
  sanitizeFilename,
} from './paths';

const PALETTES: CoverPalette[] = ['indigo', 'vermilion', 'matcha', 'sumi', 'plum', 'ochre'];

export function pickDeterministicPalette(seed: string): CoverPalette {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return PALETTES[hash % PALETTES.length];
}

export function createDefaultSettings(libraryDir?: string): AppSettings {
  return {
    language: 'en',
    theme: 'system',
    libraryDir: libraryDir || getDefaultLibraryDir(),
    defaultWritingDirection: 'vertical',
    defaultSpacingMode: 'smart',
    defaultIncludePreface: true,
    defaultIncludeAfterword: true,
    defaultAutoTateChuYoko: true,
    defaultExportFormat: 'kepub',
    requestDelayMs: 100,
    koboSubfolderTemplate: 'Syosetu/{author}',
    koboPreferKepub: true,
    koboCustomMountPath: '',
    autoSyncKoboProgressOnConnect: true,
    bookmeterUserId: '',
    bookmeterAutoSync: true,
  };
}

export function createDefaultBuildOptions(settings: AppSettings): NovelBuildOptions {
  return {
    writingDirection: settings.defaultWritingDirection,
    spacingMode: settings.defaultSpacingMode,
    includePreface: settings.defaultIncludePreface,
    includeAfterword: settings.defaultIncludeAfterword,
    autoTateChuYoko: settings.defaultAutoTateChuYoko,
    preferredFormat: settings.defaultExportFormat,
  };
}

interface LibraryFileSchema {
  version: number;
  novels: Record<string, NovelRecord>;
}

export class LibraryStore {
  private configPaths: AppPaths;
  private settings: AppSettings;
  private novels: Map<string, NovelRecord> = new Map();
  private cachedDirState: Map<string, { mtimeMs: number | null; cachedIndices: Set<number> }> =
    new Map();
  private ensuredDirs: Set<string> = new Set();

  constructor(configBaseDir?: string) {
    this.configPaths = resolveAppPaths(configBaseDir);
    this.ensureDirsCached(this.configPaths);
    this.settings = this.loadSettingsFromDisk();
    const libPaths = this.getLibraryPaths();
    this.ensureDirsCached(libPaths);
    migrateLegacyChapterCache(libPaths);
    this.loadLibraryFromDisk();
  }

  private ensureDirsCached(paths: AppPaths): void {
    if (this.ensuredDirs.has(paths.dataDir)) return;
    ensureAppDirs(paths);
    this.ensuredDirs.add(paths.dataDir);
  }

  public getConfigPaths(): AppPaths {
    return this.configPaths;
  }

  public getLibraryPaths(): AppPaths {
    return resolveAppPaths(this.settings.libraryDir);
  }

  public getSettings(): AppSettings {
    return { ...this.settings };
  }

  public updateSettings(patch: Partial<AppSettings>): AppSettings {
    const prevDir = this.settings.libraryDir;
    this.settings = {
      ...this.settings,
      ...patch,
    };
    this.saveSettingsToDisk();
    const libPaths = this.getLibraryPaths();
    this.ensureDirsCached(libPaths);
    if (patch.libraryDir && patch.libraryDir !== prevDir) {
      migrateLegacyChapterCache(libPaths);
      this.cachedDirState.clear();
      this.loadLibraryFromDisk();
    }
    return this.getSettings();
  }

  private loadSettingsFromDisk(): AppSettings {
    const defaults = createDefaultSettings(this.configPaths.dataDir);
    if (!fs.existsSync(this.configPaths.settingsPath)) {
      this.writeJsonAtomic(this.configPaths.settingsPath, defaults, true);
      return defaults;
    }
    try {
      const raw = fs.readFileSync(this.configPaths.settingsPath, 'utf-8');
      const parsed = JSON.parse(raw) as Partial<AppSettings>;
      return { ...defaults, ...parsed };
    } catch {
      return defaults;
    }
  }

  private saveSettingsToDisk(): void {
    this.writeJsonAtomic(this.configPaths.settingsPath, this.settings, true);
  }

  private normalizeNovelRecord(novel: NovelRecord): NovelRecord {
    const chapters = Array.isArray(novel.chapters) ? novel.chapters : [];
    let highestCachedChapter = 0;
    for (let i = 0; i < chapters.length; i++) {
      const ch = chapters[i];
      if (ch.cached && ch.index > highestCachedChapter) {
        highestCachedChapter = ch.index;
      }
    }
    if (highestCachedChapter === 0 && novel.cachedChapters > 0 && chapters.length === 0) {
      highestCachedChapter = novel.cachedChapters;
    }

    return {
      ...novel,
      chapters,
      chapterCount: chapters.length,
      highestCachedChapter,
      buildOptions: {
        ...createDefaultBuildOptions(this.settings),
        ...(novel.buildOptions || {}),
      },
      coverPalette: novel.coverPalette || pickDeterministicPalette(novel.seriesCode),
      tags: Array.isArray(novel.tags) ? novel.tags : [],
      shelves: Array.isArray(novel.shelves) ? novel.shelves : [],
      notes: typeof novel.notes === 'string' ? novel.notes : '',
    };
  }

  private loadLibraryFromDisk(): void {
    this.novels.clear();
    this.cachedDirState.clear();
    const paths = this.getLibraryPaths();
    if (!fs.existsSync(paths.libraryDbPath)) {
      return;
    }
    try {
      const raw = fs.readFileSync(paths.libraryDbPath, 'utf-8');
      const parsed = JSON.parse(raw) as LibraryFileSchema;
      if (parsed && parsed.novels && typeof parsed.novels === 'object') {
        for (const [code, rec] of Object.entries(parsed.novels)) {
          // Trust persisted chapter cache flags on startup to avoid blocking with
          // thousands of synchronous statSync calls; async reconciliation runs after startup.
          this.novels.set(code, this.normalizeNovelRecord(rec));
        }
      }
    } catch {
      // Leave empty if corrupt; backup could be inspected manually
    }
  }

  private persistLibrary(): void {
    const paths = this.getLibraryPaths();
    this.ensureDirsCached(paths);
    const payload: LibraryFileSchema = {
      version: 2,
      novels: Object.fromEntries(this.novels.entries()),
    };
    this.writeJsonAtomic(paths.libraryDbPath, payload, false);
  }

  private writeJsonAtomic(filePath: string, data: unknown, pretty = false): void {
    const dir = path.dirname(filePath);
    if (!this.ensuredDirs.has(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmpPath, pretty ? JSON.stringify(data, null, 2) : JSON.stringify(data), 'utf-8');
    fs.renameSync(tmpPath, filePath);
  }

  private readCachedIndicesForNovel(seriesCode: string, force = false): Set<number> {
    const paths = this.getLibraryPaths();
    const cacheDir = getNovelCacheDir(paths, seriesCode);

    let dirMtimeMs: number | null = null;
    try {
      dirMtimeMs = fs.statSync(cacheDir).mtimeMs;
    } catch {
      dirMtimeMs = null;
    }

    const prev = this.cachedDirState.get(seriesCode);
    if (!force && prev && prev.mtimeMs === dirMtimeMs) {
      return prev.cachedIndices;
    }

    const cachedIndices = new Set<number>();
    if (dirMtimeMs !== null) {
      try {
        for (const file of fs.readdirSync(cacheDir)) {
          const match = /^(\d+)\.html$/.exec(file);
          if (match) {
            try {
              if (fs.statSync(path.join(cacheDir, file)).size > 0) {
                cachedIndices.add(Number(match[1]));
              }
            } catch {
              // ignore unreadable file
            }
          }
        }
      } catch {
        // ignore unreadable dir
      }
    }

    this.cachedDirState.set(seriesCode, { mtimeMs: dirMtimeMs, cachedIndices });
    return cachedIndices;
  }

  private applyCachedIndices(novel: NovelRecord, cachedIndices: Set<number>): NovelRecord {
    let highestCachedChapter = 0;
    const updatedChapters = (novel.chapters || []).map((ch) => {
      const cached = cachedIndices.has(ch.index);
      if (cached && ch.index > highestCachedChapter) {
        highestCachedChapter = ch.index;
      }
      return ch.cached === cached ? ch : { ...ch, cached };
    });
    if (highestCachedChapter === 0 && cachedIndices.size > 0) {
      for (const idx of cachedIndices) {
        if (idx > highestCachedChapter) highestCachedChapter = idx;
      }
    }

    return {
      ...novel,
      cachedChapters: cachedIndices.size,
      chapters: updatedChapters,
      chapterCount: updatedChapters.length,
      highestCachedChapter,
      buildOptions: {
        ...createDefaultBuildOptions(this.settings),
        ...(novel.buildOptions || {}),
      },
      coverPalette: novel.coverPalette || pickDeterministicPalette(novel.seriesCode),
      tags: Array.isArray(novel.tags) ? novel.tags : [],
      shelves: Array.isArray(novel.shelves) ? novel.shelves : [],
      notes: typeof novel.notes === 'string' ? novel.notes : '',
    };
  }

  public reconcileCachedCounts(novel: NovelRecord, options?: { force?: boolean }): NovelRecord {
    const cachedIndices = this.readCachedIndicesForNovel(novel.seriesCode, options?.force);
    return this.applyCachedIndices(novel, cachedIndices);
  }

  /**
   * Reconciles cached chapter counts across all novels asynchronously without blocking the event loop.
   * Returns true if any novel's cached state changed on disk.
   */
  public async reconcileAllCachedCountsAsync(): Promise<boolean> {
    const paths = this.getLibraryPaths();
    const seriesCodes = Array.from(this.novels.keys());
    let anyChanged = false;

    for (const code of seriesCodes) {
      const existing = this.novels.get(code);
      if (!existing) continue;

      const cacheDir = getNovelCacheDir(paths, code);
      let dirMtimeMs: number | null = null;
      try {
        const st = await fs.promises.stat(cacheDir);
        dirMtimeMs = st.mtimeMs;
      } catch {
        dirMtimeMs = null;
      }

      const cachedIndices = new Set<number>();
      if (dirMtimeMs !== null) {
        try {
          const files = await fs.promises.readdir(cacheDir);
          const BATCH = 32;
          for (let i = 0; i < files.length; i += BATCH) {
            const slice = files.slice(i, i + BATCH);
            await Promise.all(
              slice.map(async (file) => {
                const match = /^(\d+)\.html$/.exec(file);
                if (!match) return;
                try {
                  const st = await fs.promises.stat(path.join(cacheDir, file));
                  if (st.size > 0) {
                    cachedIndices.add(Number(match[1]));
                  }
                } catch {
                  // ignore
                }
              })
            );
          }
        } catch {
          // ignore
        }
      }

      this.cachedDirState.set(code, { mtimeMs: dirMtimeMs, cachedIndices });

      // Re-fetch latest in-memory record in case it was mutated while awaiting I/O
      const latest = this.novels.get(code);
      if (!latest) continue;

      let changed = latest.cachedChapters !== cachedIndices.size;
      if (!changed) {
        for (const ch of latest.chapters) {
          if (ch.cached !== cachedIndices.has(ch.index)) {
            changed = true;
            break;
          }
        }
      }

      if (changed) {
        this.novels.set(code, this.applyCachedIndices(latest, cachedIndices));
        anyChanged = true;
      }

      // Yield between novels so IPC & UI stay responsive
      await new Promise<void>((resolve) => setImmediate(resolve));
    }

    if (anyChanged) {
      this.persistLibrary();
    }
    return anyChanged;
  }

  public listNovels(): NovelRecord[] {
    return Array.from(this.novels.values()).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  /**
   * Returns lightweight NovelRecord summaries (without full `chapters[]` arrays)
   * to keep IPC serialization fast for large libraries.
   */
  public listNovelSummaries(
    getCoverUrl?: (novel: NovelRecord) => string | undefined
  ): NovelRecord[] {
    const list = this.listNovels();
    return list.map((novel) => ({
      ...novel,
      chapters: [],
      chapterCount: novel.chapterCount ?? novel.chapters.length,
      highestCachedChapter: novel.highestCachedChapter ?? novel.cachedChapters,
      ...(getCoverUrl ? { coverUrl: getCoverUrl(novel) } : {}),
    }));
  }

  public getNovel(seriesCode: string): NovelRecord | null {
    return this.novels.get(seriesCode) || null;
  }

  public upsertNovel(novel: NovelRecord): NovelRecord {
    const now = new Date().toISOString();
    const record: NovelRecord = {
      ...novel,
      updatedAt: now,
    };
    const reconciled = this.reconcileCachedCounts(record, { force: true });
    this.novels.set(reconciled.seriesCode, reconciled);
    this.persistLibrary();
    return reconciled;
  }

  public patchNovel(seriesCode: string, patch: Partial<NovelRecord>): NovelRecord {
    const existing = this.novels.get(seriesCode);
    if (!existing) {
      throw new Error(`Novel "${seriesCode}" not found in library.`);
    }

    const merged: NovelRecord = {
      ...existing,
      ...patch,
      seriesCode: existing.seriesCode,
      buildOptions: patch.buildOptions
        ? { ...existing.buildOptions, ...patch.buildOptions }
        : existing.buildOptions,
      updatedAt: new Date().toISOString(),
    };

    // Only rescan chapter cache on disk when chapters or download timestamps change
    const shouldReconcileDisk =
      patch.chapters !== undefined ||
      patch.lastDownloadedAt !== undefined ||
      patch.cachedChapters !== undefined;

    const baseRecord = shouldReconcileDisk
      ? this.reconcileCachedCounts(merged, { force: true })
      : this.normalizeNovelRecord(merged);

    // Keep currentChapter, readingPercent, and readingStatus coherent
    const denom = Math.max(baseRecord.cachedChapters, baseRecord.totalRemoteChapters, 1);
    if (patch.currentChapter !== undefined && patch.readingPercent === undefined) {
      baseRecord.currentChapter = Math.max(0, Math.min(patch.currentChapter, denom));
      baseRecord.readingPercent = Math.round((baseRecord.currentChapter / denom) * 100);
      if (baseRecord.currentChapter > 0) {
        baseRecord.lastReadAt = new Date().toISOString();
      }
      if (patch.readingStatus === undefined) {
        if (baseRecord.currentChapter === 0) {
          if (baseRecord.readingStatus === 'reading') {
            baseRecord.readingStatus = baseRecord.cachedChapters > 0 ? 'stacked' : 'wish';
          }
        } else if (
          baseRecord.totalRemoteChapters > 0 &&
          baseRecord.currentChapter >= baseRecord.totalRemoteChapters &&
          baseRecord.publicationStatus !== 'ongoing'
        ) {
          baseRecord.readingStatus = 'completed';
        } else if (
          baseRecord.readingStatus === 'unread' ||
          baseRecord.readingStatus === 'stacked' ||
          baseRecord.readingStatus === 'wish'
        ) {
          baseRecord.readingStatus = 'reading';
        }
      }
    } else if (patch.readingPercent !== undefined && patch.currentChapter === undefined) {
      baseRecord.readingPercent = Math.max(0, Math.min(100, Math.round(patch.readingPercent)));
      baseRecord.currentChapter = Math.round((baseRecord.readingPercent / 100) * denom);
    }

    if (patch.readingStatus === 'completed' && baseRecord.readingPercent < 100) {
      baseRecord.readingPercent = 100;
      baseRecord.currentChapter = Math.max(
        baseRecord.cachedChapters,
        baseRecord.totalRemoteChapters
      );
      baseRecord.lastReadAt = new Date().toISOString();
    } else if (
      (patch.readingStatus === 'unread' ||
        patch.readingStatus === 'stacked' ||
        patch.readingStatus === 'wish') &&
      patch.currentChapter === undefined
    ) {
      baseRecord.currentChapter = 0;
      baseRecord.readingPercent = 0;
    }

    this.novels.set(seriesCode, baseRecord);
    this.persistLibrary();
    return baseRecord;
  }

  private removeNovelFiles(existing: NovelRecord, includeCover: boolean): void {
    const paths = this.getLibraryPaths();
    const seriesCode = existing.seriesCode;

    // 1. Remove canonical chapter cache directory (<libraryDir>/chapters_cache/<seriesCode>)
    const cacheDir = getNovelCacheDir(paths, seriesCode);
    if (fs.existsSync(cacheDir)) {
      fs.rmSync(cacheDir, { recursive: true, force: true });
    }

    // 2. Remove any surviving legacy cache directory (<libraryDir>/cache/<seriesCode>)
    if (seriesCode && seriesCode !== 'Cache_Data' && seriesCode !== 'index-dir') {
      const legacyCacheDir = path.join(paths.dataDir, 'cache', seriesCode);
      if (
        path.resolve(legacyCacheDir).toLowerCase() !== path.resolve(cacheDir).toLowerCase() &&
        fs.existsSync(legacyCacheDir)
      ) {
        try {
          fs.rmSync(legacyCacheDir, { recursive: true, force: true });
        } catch {
          // ignore
        }
      }
    }

    // 3. Collect all built EPUB / KEPUB paths (recorded paths + matching files in booksDir)
    const ebookPaths = new Set<string>();
    for (const recorded of [existing.epubPath, existing.kepubPath]) {
      if (recorded) ebookPaths.add(recorded);
    }

    const baseNames = new Set<string>();
    for (const rawTitle of [existing.title, existing.customTitle]) {
      if (!rawTitle || !rawTitle.trim()) continue;
      baseNames.add(rawTitle.trim());
      baseNames.add(sanitizeFilename(rawTitle));
    }

    for (const base of baseNames) {
      ebookPaths.add(path.join(paths.booksDir, `${base}.epub`));
      ebookPaths.add(path.join(paths.booksDir, `${base}.kepub.epub`));
    }

    if (fs.existsSync(paths.booksDir)) {
      try {
        for (const entry of fs.readdirSync(paths.booksDir)) {
          for (const base of baseNames) {
            if (
              entry.startsWith(`${base} (`) &&
              / \(\d+-\d+\)(?:\.kepub)?\.epub$/i.test(entry)
            ) {
              ebookPaths.add(path.join(paths.booksDir, entry));
            }
          }
        }
      } catch {
        // ignore directory read errors
      }
    }

    for (const file of ebookPaths) {
      if (file && fs.existsSync(file)) {
        try {
          fs.unlinkSync(file);
        } catch {
          // ignore
        }
      }
    }

    // 4. Optionally remove cover image (only when deleting the book from the library)
    if (includeCover && existing.coverPath && fs.existsSync(existing.coverPath)) {
      try {
        fs.unlinkSync(existing.coverPath);
      } catch {
        // ignore
      }
    }
  }

  public clearNovelCache(seriesCode: string): NovelRecord {
    const existing = this.novels.get(seriesCode);
    if (!existing) {
      throw new Error(`Novel "${seriesCode}" not found in library.`);
    }

    this.removeNovelFiles(existing, false);

    const updated: NovelRecord = {
      ...existing,
      cachedChapters: 0,
      builtChapters: 0,
      epubPath: undefined,
      kepubPath: undefined,
      lastDownloadedAt: undefined,
      lastBuiltAt: undefined,
      updatedAt: new Date().toISOString(),
    };

    this.cachedDirState.delete(seriesCode);
    const reconciled = this.reconcileCachedCounts(updated, { force: true });
    this.novels.set(seriesCode, reconciled);
    this.persistLibrary();
    return reconciled;
  }

  public deleteNovel(seriesCode: string, deleteFiles: boolean): void {
    const existing = this.novels.get(seriesCode);
    if (!existing) return;

    this.novels.delete(seriesCode);
    this.cachedDirState.delete(seriesCode);
    this.persistLibrary();

    if (deleteFiles) {
      this.removeNovelFiles(existing, true);
    }
  }

  /**
   * Imports novels from the legacy Python CLI (novels.json + books/cache/<code>/*.html + books/*.epub).
   */
  public importLegacyCliLibrary(legacyDir: string): CliImportResult {
    const registryPath = path.join(legacyDir, 'novels.json');
    if (!fs.existsSync(registryPath)) {
      throw new Error(`No novels.json found in ${legacyDir}`);
    }

    const raw = fs.readFileSync(registryPath, 'utf-8');
    const registry = JSON.parse(raw) as Record<string, { title?: string; link?: string }>;
    const paths = this.getLibraryPaths();
    ensureAppDirs(paths);

    let importedCount = 0;
    let skippedCount = 0;
    const importedTitles: string[] = [];

    for (const [seriesCode, entry] of Object.entries(registry)) {
      if (this.novels.has(seriesCode)) {
        skippedCount += 1;
        continue;
      }

      const link = (entry.link || `https://ncode.syosetu.com/${seriesCode}/`).trim();
      const sourceSite = link.includes('novel18.syosetu.com') ? 'novel18' : 'ncode';
      const title = (entry.title || seriesCode).trim();

      // Copy cached chapter HTML files if present
      const legacyCacheDir = path.join(legacyDir, 'books', 'cache', seriesCode);
      const targetCacheDir = getNovelCacheDir(paths, seriesCode);
      const cachedNumbers: number[] = [];

      if (fs.existsSync(legacyCacheDir)) {
        fs.mkdirSync(targetCacheDir, { recursive: true });
        for (const filename of fs.readdirSync(legacyCacheDir)) {
          const m = /^(\d+)\.html$/.exec(filename);
          if (m) {
            fs.copyFileSync(
              path.join(legacyCacheDir, filename),
              path.join(targetCacheDir, filename)
            );
            cachedNumbers.push(Number(m[1]));
          }
        }
      }
      cachedNumbers.sort((a, b) => a - b);

      // Copy existing epub if present
      let epubPath: string | undefined;
      const legacyEpub = path.join(legacyDir, 'books', `${title}.epub`);
      if (fs.existsSync(legacyEpub)) {
        const destEpub = path.join(paths.booksDir, `${title}.epub`);
        fs.copyFileSync(legacyEpub, destEpub);
        epubPath = destEpub;
      }

      const now = new Date().toISOString();
      const chapters = cachedNumbers.map((idx) => ({
        index: idx,
        title: `第${idx}話`,
        cached: true,
      }));

      const record: NovelRecord = {
        seriesCode,
        sourceSite,
        url: link.endsWith('/') ? link : `${link}/`,
        title,
        author: 'Unknown',
        synopsis: '',
        tags: [],
        shelves: [],
        publicationStatus: 'unknown',
        isShortStory: false,
        totalRemoteChapters: cachedNumbers.length,
        cachedChapters: cachedNumbers.length,
        builtChapters: epubPath ? cachedNumbers.length : 0,
        chapters,
        readingStatus: 'unread',
        currentChapter: 0,
        readingPercent: 0,
        notes: '',
        coverPalette: pickDeterministicPalette(seriesCode),
        epubPath,
        buildOptions: createDefaultBuildOptions(this.settings),
        addedAt: now,
        lastDownloadedAt: cachedNumbers.length > 0 ? now : undefined,
        lastBuiltAt: epubPath ? now : undefined,
        updatedAt: now,
      };

      this.novels.set(seriesCode, record);
      importedCount += 1;
      importedTitles.push(title);
    }

    if (importedCount > 0) {
      this.persistLibrary();
    }

    return { importedCount, skippedCount, importedTitles };
  }

  public exportBackupJson(outputPath: string, bookmeterBooks: BookmeterBook[] = []): void {
    const portableNovels = this.listNovels().map((novel) => {
      const { epubPath: _e, kepubPath: _k, coverPath: _c, koboSync: _ks, ...rest } = novel;
      return {
        ...rest,
        cachedChapters: 0,
        builtChapters: 0,
        chapters: (novel.chapters || []).map((ch) => ({
          index: ch.index,
          title: ch.title,
          arc: ch.arc,
          publishedAt: ch.publishedAt,
          cached: false,
        })),
      };
    });

    const payload = {
      exportedAt: new Date().toISOString(),
      version: 3,
      includesEpubs: false,
      novels: portableNovels,
      bookmeterBooks,
    };
    this.writeJsonAtomic(outputPath, payload, true);
  }

  public importBackupJson(inputPath: string): {
    importedNovels: number;
    updatedNovels: number;
    bookmeterBooks: BookmeterBook[];
  } {
    if (!fs.existsSync(inputPath)) {
      throw new Error(`Backup file not found: ${inputPath}`);
    }
    let parsed: any;
    try {
      parsed = JSON.parse(fs.readFileSync(inputPath, 'utf-8'));
    } catch {
      throw new Error('Selected file is not valid JSON.');
    }

    const rawNovels: any[] = Array.isArray(parsed?.novels)
      ? parsed.novels
      : parsed?.novels && typeof parsed.novels === 'object'
      ? Object.values(parsed.novels)
      : [];

    const rawBookmeter: BookmeterBook[] = Array.isArray(parsed?.bookmeterBooks)
      ? parsed.bookmeterBooks.filter((b: any) => b && typeof b.bookId === 'string' && typeof b.title === 'string')
      : [];

    if (rawNovels.length === 0 && rawBookmeter.length === 0) {
      throw new Error('No Syosetu novels or Bookmeter books found in this backup file.');
    }

    let importedNovels = 0;
    let updatedNovels = 0;
    const now = new Date().toISOString();

    for (const item of rawNovels) {
      if (!item || typeof item.seriesCode !== 'string' || !item.seriesCode.trim()) continue;
      const seriesCode = item.seriesCode.trim().toLowerCase();
      const existing = this.novels.get(seriesCode);

      if (existing) {
        // Merge reading status, progress, notes, ratings, tags, shelves while keeping local EPUBs & cached chapters
        const mergedTags = Array.from(
          new Set([
            ...(existing.tags || []),
            ...(Array.isArray(item.tags) ? item.tags.filter((t: unknown) => typeof t === 'string') : []),
          ])
        );
        const mergedShelves = Array.from(
          new Set([
            ...(existing.shelves || []),
            ...(Array.isArray(item.shelves)
              ? item.shelves.filter((s: unknown) => typeof s === 'string')
              : []),
          ])
        );

        const patched: NovelRecord = {
          ...existing,
          customTitle: item.customTitle ?? existing.customTitle,
          readingStatus: item.readingStatus || existing.readingStatus,
          currentChapter:
            typeof item.currentChapter === 'number' ? item.currentChapter : existing.currentChapter,
          readingPercent:
            typeof item.readingPercent === 'number' ? item.readingPercent : existing.readingPercent,
          rating: typeof item.rating === 'number' ? item.rating : existing.rating,
          notes: typeof item.notes === 'string' && item.notes.trim() ? item.notes : existing.notes,
          tags: mergedTags,
          shelves: mergedShelves,
          lastReadAt: item.lastReadAt || existing.lastReadAt,
          updatedAt: now,
        };
        this.novels.set(seriesCode, this.reconcileCachedCounts(patched));
        updatedNovels += 1;
      } else {
        const sourceSite = item.sourceSite === 'novel18' ? 'novel18' : 'ncode';
        const fallbackUrl =
          sourceSite === 'novel18'
            ? `https://novel18.syosetu.com/${seriesCode}/`
            : `https://ncode.syosetu.com/${seriesCode}/`;
        const chapters = Array.isArray(item.chapters)
          ? item.chapters
              .filter((c: any) => c && typeof c.index === 'number')
              .map((c: any) => ({
                index: c.index,
                title: String(c.title || `第${c.index}話`),
                arc: typeof c.arc === 'string' ? c.arc : undefined,
                publishedAt: typeof c.publishedAt === 'string' ? c.publishedAt : undefined,
                cached: false,
              }))
          : [];

        const record: NovelRecord = {
          seriesCode,
          sourceSite,
          url: typeof item.url === 'string' && item.url.trim() ? item.url : fallbackUrl,
          title: String(item.title || seriesCode),
          customTitle: typeof item.customTitle === 'string' ? item.customTitle : undefined,
          author: String(item.author || 'Unknown'),
          synopsis: typeof item.synopsis === 'string' ? item.synopsis : '',
          tags: Array.isArray(item.tags) ? item.tags.filter((t: unknown) => typeof t === 'string') : [],
          shelves: Array.isArray(item.shelves)
            ? item.shelves.filter((s: unknown) => typeof s === 'string')
            : [],
          publicationStatus: item.publicationStatus || 'unknown',
          isShortStory: Boolean(item.isShortStory),
          totalRemoteChapters:
            typeof item.totalRemoteChapters === 'number' ? item.totalRemoteChapters : chapters.length,
          cachedChapters: 0,
          builtChapters: 0,
          chapters,
          readingStatus: item.readingStatus || 'wish',
          currentChapter: typeof item.currentChapter === 'number' ? item.currentChapter : 0,
          readingPercent: typeof item.readingPercent === 'number' ? item.readingPercent : 0,
          rating: typeof item.rating === 'number' ? item.rating : undefined,
          notes: typeof item.notes === 'string' ? item.notes : '',
          coverPalette: item.coverPalette || pickDeterministicPalette(seriesCode),
          buildOptions: {
            ...createDefaultBuildOptions(this.settings),
            ...(item.buildOptions && typeof item.buildOptions === 'object' ? item.buildOptions : {}),
          },
          addedAt: typeof item.addedAt === 'string' ? item.addedAt : now,
          lastCheckedAt: typeof item.lastCheckedAt === 'string' ? item.lastCheckedAt : undefined,
          lastReadAt: typeof item.lastReadAt === 'string' ? item.lastReadAt : undefined,
          updatedAt: now,
        };

        this.novels.set(seriesCode, this.reconcileCachedCounts(record));
        importedNovels += 1;
      }
    }

    if (importedNovels > 0 || updatedNovels > 0) {
      this.persistLibrary();
    }

    return { importedNovels, updatedNovels, bookmeterBooks: rawBookmeter };
  }
}
