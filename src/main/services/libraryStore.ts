import fs from 'fs';
import path from 'path';
import {
  AppSettings,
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
  resolveAppPaths,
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
    requestDelayMs: 450,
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

  constructor(configBaseDir?: string) {
    this.configPaths = resolveAppPaths(configBaseDir);
    ensureAppDirs(this.configPaths);
    this.settings = this.loadSettingsFromDisk();
    ensureAppDirs(this.getLibraryPaths());
    this.loadLibraryFromDisk();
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
    ensureAppDirs(this.getLibraryPaths());
    if (patch.libraryDir && patch.libraryDir !== prevDir) {
      this.loadLibraryFromDisk();
    }
    return this.getSettings();
  }

  private loadSettingsFromDisk(): AppSettings {
    const defaults = createDefaultSettings(this.configPaths.dataDir);
    if (!fs.existsSync(this.configPaths.settingsPath)) {
      this.writeJsonAtomic(this.configPaths.settingsPath, defaults);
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
    this.writeJsonAtomic(this.configPaths.settingsPath, this.settings);
  }

  private loadLibraryFromDisk(): void {
    this.novels.clear();
    const paths = this.getLibraryPaths();
    if (!fs.existsSync(paths.libraryDbPath)) {
      return;
    }
    try {
      const raw = fs.readFileSync(paths.libraryDbPath, 'utf-8');
      const parsed = JSON.parse(raw) as LibraryFileSchema;
      if (parsed && parsed.novels && typeof parsed.novels === 'object') {
        for (const [code, rec] of Object.entries(parsed.novels)) {
          const normalized = this.reconcileCachedCounts(rec);
          this.novels.set(code, normalized);
        }
      }
    } catch {
      // Leave empty if corrupt; backup could be inspected manually
    }
  }

  private persistLibrary(): void {
    const paths = this.getLibraryPaths();
    ensureAppDirs(paths);
    const payload: LibraryFileSchema = {
      version: 2,
      novels: Object.fromEntries(this.novels.entries()),
    };
    this.writeJsonAtomic(paths.libraryDbPath, payload);
  }

  private writeJsonAtomic(filePath: string, data: unknown): void {
    const dir = path.dirname(filePath);
    fs.mkdirSync(dir, { recursive: true });
    const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), 'utf-8');
    fs.renameSync(tmpPath, filePath);
  }

  public reconcileCachedCounts(novel: NovelRecord): NovelRecord {
    const paths = this.getLibraryPaths();
    const cacheDir = getNovelCacheDir(paths, novel.seriesCode);
    const cachedIndices = new Set<number>();
    if (fs.existsSync(cacheDir)) {
      for (const file of fs.readdirSync(cacheDir)) {
        const match = /^(\d+)\.html$/.exec(file);
        if (match) {
          cachedIndices.add(Number(match[1]));
        }
      }
    }

    const updatedChapters = novel.chapters.map((ch) => ({
      ...ch,
      cached: cachedIndices.has(ch.index),
    }));

    return {
      ...novel,
      cachedChapters: cachedIndices.size,
      chapters: updatedChapters,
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

  public listNovels(): NovelRecord[] {
    const result: NovelRecord[] = [];
    for (const novel of this.novels.values()) {
      result.push(this.reconcileCachedCounts(novel));
    }
    return result.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  public getNovel(seriesCode: string): NovelRecord | null {
    const existing = this.novels.get(seriesCode);
    if (!existing) return null;
    return this.reconcileCachedCounts(existing);
  }

  public upsertNovel(novel: NovelRecord): NovelRecord {
    const now = new Date().toISOString();
    const record: NovelRecord = {
      ...novel,
      updatedAt: now,
    };
    const reconciled = this.reconcileCachedCounts(record);
    this.novels.set(reconciled.seriesCode, reconciled);
    this.persistLibrary();
    return reconciled;
  }

  public patchNovel(seriesCode: string, patch: Partial<NovelRecord>): NovelRecord {
    const existing = this.getNovel(seriesCode);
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

    // Keep currentChapter, readingPercent, and readingStatus coherent
    const denom = Math.max(merged.cachedChapters, merged.totalRemoteChapters, 1);
    if (patch.currentChapter !== undefined && patch.readingPercent === undefined) {
      merged.currentChapter = Math.max(0, Math.min(patch.currentChapter, denom));
      merged.readingPercent = Math.round((merged.currentChapter / denom) * 100);
      if (merged.currentChapter > 0) {
        merged.lastReadAt = new Date().toISOString();
      }
      if (patch.readingStatus === undefined) {
        if (merged.currentChapter === 0) {
          if (merged.readingStatus === 'reading') {
            merged.readingStatus = merged.cachedChapters > 0 ? 'stacked' : 'wish';
          }
        } else if (
          merged.totalRemoteChapters > 0 &&
          merged.currentChapter >= merged.totalRemoteChapters &&
          merged.publicationStatus !== 'ongoing'
        ) {
          merged.readingStatus = 'completed';
        } else if (
          merged.readingStatus === 'unread' ||
          merged.readingStatus === 'stacked' ||
          merged.readingStatus === 'wish'
        ) {
          merged.readingStatus = 'reading';
        }
      }
    } else if (patch.readingPercent !== undefined && patch.currentChapter === undefined) {
      merged.readingPercent = Math.max(0, Math.min(100, Math.round(patch.readingPercent)));
      merged.currentChapter = Math.round((merged.readingPercent / 100) * denom);
    }

    if (patch.readingStatus === 'completed' && merged.readingPercent < 100) {
      merged.readingPercent = 100;
      merged.currentChapter = Math.max(merged.cachedChapters, merged.totalRemoteChapters);
      merged.lastReadAt = new Date().toISOString();
    } else if (
      (patch.readingStatus === 'unread' ||
        patch.readingStatus === 'stacked' ||
        patch.readingStatus === 'wish') &&
      patch.currentChapter === undefined
    ) {
      merged.currentChapter = 0;
      merged.readingPercent = 0;
    }

    const reconciled = this.reconcileCachedCounts(merged);
    this.novels.set(seriesCode, reconciled);
    this.persistLibrary();
    return reconciled;
  }

  public deleteNovel(seriesCode: string, deleteFiles: boolean): void {
    const existing = this.novels.get(seriesCode);
    if (!existing) return;

    this.novels.delete(seriesCode);
    this.persistLibrary();

    if (deleteFiles) {
      const paths = this.getLibraryPaths();
      const cacheDir = getNovelCacheDir(paths, seriesCode);
      if (fs.existsSync(cacheDir)) {
        fs.rmSync(cacheDir, { recursive: true, force: true });
      }
      if (existing.coverPath && fs.existsSync(existing.coverPath)) {
        try {
          fs.unlinkSync(existing.coverPath);
        } catch {
          // ignore
        }
      }
      for (const file of [existing.epubPath, existing.kepubPath]) {
        if (file && fs.existsSync(file)) {
          try {
            fs.unlinkSync(file);
          } catch {
            // ignore
          }
        }
      }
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

  public exportBackupJson(outputPath: string): void {
    const payload = {
      exportedAt: new Date().toISOString(),
      version: 2,
      settings: this.settings,
      novels: this.listNovels(),
    };
    this.writeJsonAtomic(outputPath, payload);
  }
}
