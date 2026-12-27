import fs from 'fs';
import {
  AddNovelRequest,
  ChapterContentView,
  ContinueDownloadRequest,
  DownloadTaskProgress,
  ExportFormat,
  NovelPreview,
  NovelRecord,
  UpdateCheckResult,
} from '../../shared/types';
import { createDefaultBuildOptions, LibraryStore, pickDeterministicPalette } from './libraryStore';
import { getChapterCachePath, isChapterCached } from './paths';
import { parseSyosetuUrl, sleep, SyosetuClient } from './syosetuClient';

export type ProgressListener = (progress: DownloadTaskProgress) => void;

export class DownloadManager {
  private store: LibraryStore;
  private client: SyosetuClient;
  private activeControllers: Map<string, AbortController> = new Map();
  private listeners: Set<ProgressListener> = new Set();

  constructor(store: LibraryStore, client?: SyosetuClient) {
    this.store = store;
    this.client = client || new SyosetuClient({ requestDelayMs: store.getSettings().requestDelayMs });
  }

  public onProgress(listener: ProgressListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private emit(progress: DownloadTaskProgress): void {
    for (const listener of this.listeners) {
      try {
        listener(progress);
      } catch {
        // ignore listener errors
      }
    }
  }

  public cancelDownload(seriesCode: string): void {
    const controller = this.activeControllers.get(seriesCode);
    if (controller) {
      controller.abort();
      this.activeControllers.delete(seriesCode);
    }
  }

  public async previewNovel(
    urlOrCode: string,
    sourceSiteHint?: 'ncode' | 'novel18'
  ): Promise<NovelPreview> {
    this.client.setRequestDelay(this.store.getSettings().requestDelayMs);
    const toc = await this.client.fetchNovelToc(urlOrCode, sourceSiteHint);
    const existing = this.store.getNovel(toc.seriesCode);

    return {
      seriesCode: toc.seriesCode,
      sourceSite: toc.sourceSite,
      url: toc.url,
      title: toc.title,
      author: toc.author,
      synopsis: toc.synopsis,
      publicationStatus: toc.publicationStatus,
      isShortStory: toc.isShortStory,
      totalChapters: toc.chapters.length,
      chapters: toc.chapters,
      alreadyInLibrary: Boolean(existing),
    };
  }

  public async addNovel(req: AddNovelRequest): Promise<NovelRecord> {
    const settings = this.store.getSettings();
    this.client.setRequestDelay(settings.requestDelayMs);

    const taskId = `add-${Date.now()}`;
    const controller = new AbortController();

    let resolvedSeriesCode = req.urlOrCode;
    try {
      resolvedSeriesCode = parseSyosetuUrl(req.urlOrCode, req.sourceSiteHint).seriesCode;
    } catch {
      // Keep raw input; fetchNovelToc will throw a descriptive validation error inside try/catch
    }
    let resolvedTitle = req.urlOrCode;

    this.activeControllers.set(resolvedSeriesCode, controller);

    try {
      this.emit({
        taskId,
        seriesCode: resolvedSeriesCode,
        title: resolvedTitle,
        phase: 'fetching_toc',
        current: 0,
        total: 1,
        message: 'Fetching novel table of contents…',
      });

      const toc = await this.client.fetchNovelToc(
        req.urlOrCode,
        req.sourceSiteHint,
        controller.signal,
        (page, totalPages) => {
          this.emit({
            taskId,
            seriesCode: resolvedSeriesCode,
            title: resolvedTitle,
            phase: 'fetching_toc',
            current: page,
            total: totalPages,
            message: `Fetching table of contents (page ${page}/${totalPages})…`,
          });
        }
      );

      if (toc.seriesCode !== resolvedSeriesCode) {
        this.activeControllers.delete(resolvedSeriesCode);
        resolvedSeriesCode = toc.seriesCode;
        this.activeControllers.set(resolvedSeriesCode, controller);
      }
      resolvedTitle = toc.title;

      const existing = this.store.getNovel(toc.seriesCode);
      const now = new Date().toISOString();
      const buildOptions = {
        ...createDefaultBuildOptions(settings),
        ...(existing?.buildOptions || {}),
        ...(req.buildOptions || {}),
      };

      let novel: NovelRecord = {
        seriesCode: toc.seriesCode,
        sourceSite: toc.sourceSite,
        url: toc.url,
        title: toc.title,
        customTitle: existing?.customTitle,
        author: toc.author,
        synopsis: toc.synopsis,
        tags: existing?.tags || [],
        shelves: existing?.shelves || [],
        publicationStatus: toc.publicationStatus,
        isShortStory: toc.isShortStory,
        totalRemoteChapters: toc.chapters.length,
        cachedChapters: existing?.cachedChapters || 0,
        builtChapters: existing?.builtChapters || 0,
        chapters: toc.chapters,
        readingStatus:
          existing?.readingStatus ||
          req.initialReadingStatus ||
          (req.downloadMode === 'metadata_only' ? 'wish' : 'stacked'),
        currentChapter: existing?.currentChapter || 0,
        readingPercent: existing?.readingPercent || 0,
        rating: existing?.rating,
        notes: existing?.notes || '',
        coverPath: existing?.coverPath,
        coverPalette: existing?.coverPalette || pickDeterministicPalette(toc.seriesCode),
        epubPath: existing?.epubPath,
        kepubPath: existing?.kepubPath,
        buildOptions,
        koboSync: existing?.koboSync,
        addedAt: existing?.addedAt || now,
        lastCheckedAt: now,
        lastDownloadedAt: existing?.lastDownloadedAt,
        lastBuiltAt: existing?.lastBuiltAt,
        lastReadAt: existing?.lastReadAt,
        updatedAt: now,
      };

      novel = this.store.upsertNovel(novel);

      if (req.downloadMode === 'metadata_only') {
        this.emit({
          taskId,
          seriesCode: novel.seriesCode,
          title: novel.customTitle || novel.title,
          phase: 'done',
          current: 1,
          total: 1,
          message: 'Added to library (metadata only).',
        });
        return novel;
      }

      // Compute chapter range to download
      let minCh = 1;
      let maxCh = toc.chapters.length;
      if (req.downloadMode === 'first_n' && req.firstN && req.firstN > 0) {
        maxCh = Math.min(toc.chapters.length, req.firstN);
      } else if (req.downloadMode === 'range') {
        minCh = Math.max(1, req.minChapter || 1);
        maxCh = Math.min(toc.chapters.length, req.maxChapter || toc.chapters.length);
      }

      return await this.downloadAndBuildChapters({
        novel,
        minChapter: minCh,
        maxChapter: maxCh,
        format: buildOptions.preferredFormat,
        preloadedShortStoryHtml: toc.shortStoryHtml,
        controller,
        taskId,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.emit({
        taskId,
        seriesCode: resolvedSeriesCode,
        title: resolvedTitle,
        phase: msg === 'Cancelled' ? 'cancelled' : 'error',
        current: 0,
        total: 1,
        message: msg === 'Cancelled' ? 'Download cancelled.' : `Error: ${msg}`,
        error: msg,
      });
      throw err;
    } finally {
      this.activeControllers.delete(resolvedSeriesCode);
    }
  }

  public async continueDownload(req: ContinueDownloadRequest): Promise<NovelRecord> {
    const existing = this.store.getNovel(req.seriesCode);
    if (!existing) {
      throw new Error(`Novel "${req.seriesCode}" not found.`);
    }

    const settings = this.store.getSettings();
    this.client.setRequestDelay(settings.requestDelayMs);
    const taskId = `dl-${req.seriesCode}-${Date.now()}`;
    const controller = new AbortController();
    this.activeControllers.set(req.seriesCode, controller);

    try {
      this.emit({
        taskId,
        seriesCode: existing.seriesCode,
        title: existing.customTitle || existing.title,
        phase: 'fetching_toc',
        current: 0,
        total: 1,
        message: 'Checking latest chapter list on Syosetu…',
      });

      const toc = await this.client.fetchNovelToc(
        existing.url,
        existing.sourceSite,
        controller.signal,
        (page, totalPages) => {
          this.emit({
            taskId,
            seriesCode: existing.seriesCode,
            title: existing.customTitle || existing.title,
            phase: 'fetching_toc',
            current: page,
            total: totalPages,
            message: `Checking chapter list (page ${page}/${totalPages})…`,
          });
        }
      );

      const novel = this.store.patchNovel(existing.seriesCode, {
        title: toc.title,
        author: toc.author,
        synopsis: toc.synopsis || existing.synopsis,
        publicationStatus: toc.publicationStatus,
        isShortStory: toc.isShortStory,
        totalRemoteChapters: toc.chapters.length,
        chapters: toc.chapters,
        lastCheckedAt: new Date().toISOString(),
      });

      const lowestCachedIndex = novel.chapters.reduce(
        (min, ch) => (ch.cached && (min === 0 || ch.index < min) ? ch.index : min),
        0
      );
      const highestCachedIndex = novel.chapters.reduce(
        (max, ch) => (ch.cached && ch.index > max ? ch.index : max),
        0
      );

      let minCh = highestCachedIndex + 1;
      let maxCh = novel.totalRemoteChapters;

      if (req.mode === 'all_new') {
        // Fill any gaps after the first cached chapter as well as all newer chapters,
        // without re-downloading chapters before a range download or any already-cached files.
        const startFloor = lowestCachedIndex > 0 ? lowestCachedIndex : 1;
        const uncached = novel.chapters.filter((c) => c.index >= startFloor && !c.cached);
        if (uncached.length > 0) {
          minCh = uncached[0].index;
          maxCh = uncached[uncached.length - 1].index;
        } else {
          // Already up to date; skip downloading and just rebuild
          minCh = 1;
          maxCh = 0;
        }
      } else if (req.mode === 'more_n') {
        const more = Math.max(1, req.moreCount || 10);
        const uncachedAfter = novel.chapters
          .filter((c) => c.index > highestCachedIndex && !c.cached)
          .slice(0, more);
        if (uncachedAfter.length > 0) {
          minCh = uncachedAfter[0].index;
          maxCh = uncachedAfter[uncachedAfter.length - 1].index;
        } else {
          // No newer uncached chapters left; skip downloading and just rebuild
          minCh = 1;
          maxCh = 0;
        }
      } else if (req.mode === 'range') {
        minCh = Math.max(1, req.minChapter || 1);
        maxCh = Math.min(novel.totalRemoteChapters, req.maxChapter || novel.totalRemoteChapters);
      }

      return await this.downloadAndBuildChapters({
        novel,
        minChapter: minCh,
        maxChapter: maxCh,
        format: req.rebuildFormat || novel.buildOptions.preferredFormat,
        preloadedShortStoryHtml: toc.shortStoryHtml,
        controller,
        taskId,
        buildAllCached: req.mode !== 'range',
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.emit({
        taskId,
        seriesCode: existing.seriesCode,
        title: existing.customTitle || existing.title,
        phase: msg === 'Cancelled' ? 'cancelled' : 'error',
        current: 0,
        total: 1,
        message: msg === 'Cancelled' ? 'Download cancelled.' : `Error: ${msg}`,
        error: msg,
      });
      throw err;
    } finally {
      this.activeControllers.delete(req.seriesCode);
    }
  }

  private async downloadAndBuildChapters(params: {
    novel: NovelRecord;
    minChapter: number;
    maxChapter: number;
    format: ExportFormat;
    preloadedShortStoryHtml?: string;
    controller: AbortController;
    taskId: string;
    buildAllCached?: boolean;
  }): Promise<NovelRecord> {
    const {
      novel,
      minChapter,
      maxChapter,
      format,
      preloadedShortStoryHtml,
      controller,
      taskId,
      buildAllCached = true,
    } = params;

    const settings = this.store.getSettings();
    const paths = this.store.getLibraryPaths();
    const displayTitle = novel.customTitle || novel.title;

    // Only download chapters in the requested range that are not already cached on disk
    const targets =
      minChapter <= maxChapter
        ? novel.chapters.filter(
            (c) =>
              c.index >= minChapter &&
              c.index <= maxChapter &&
              !isChapterCached(paths, novel.seriesCode, c.index)
          )
        : [];
    let downloadedNow = 0;
    let completedCount = 0;

    if (targets.length > 0) {
      const concurrency = novel.isShortStory ? 1 : 4;
      const perWorkerDelayMs = Math.min(settings.requestDelayMs, 150);
      let cursor = 0;

      const worker = async () => {
        while (cursor < targets.length) {
          if (controller.signal.aborted) {
            throw new Error('Cancelled');
          }
          const idx = cursor++;
          const ch = targets[idx];
          const cachePath = getChapterCachePath(paths, novel.seriesCode, ch.index);

          const res = await this.client.fetchOrLoadChapterHtml({
            baseUrl: novel.url,
            chapterIndex: ch.index,
            cachePath,
            isShortStory: novel.isShortStory,
            preloadedShortStoryHtml,
            signal: controller.signal,
          });

          if (!res.fromCache) {
            downloadedNow += 1;
          }
          completedCount += 1;

          this.emit({
            taskId,
            seriesCode: novel.seriesCode,
            title: displayTitle,
            phase: 'downloading',
            current: completedCount,
            total: targets.length,
            message: `Downloading ${completedCount}/${targets.length}: ${ch.title}`,
          });

          if (!res.fromCache && cursor < targets.length && perWorkerDelayMs > 0) {
            await sleep(perWorkerDelayMs, controller.signal);
          }
        }
      };

      try {
        await Promise.all(
          Array.from({ length: Math.min(concurrency, targets.length) }, () => worker())
        );
      } finally {
        // Persist partial download progress even if cancelled or interrupted mid-way
        if (downloadedNow > 0) {
          this.store.patchNovel(novel.seriesCode, {
            lastDownloadedAt: new Date().toISOString(),
          });
        }
      }
    }

    const refreshed =
      this.store.getNovel(novel.seriesCode) ||
      this.store.patchNovel(novel.seriesCode, {
        lastDownloadedAt: downloadedNow > 0 ? new Date().toISOString() : novel.lastDownloadedAt,
      });

    this.emit({
      taskId,
      seriesCode: novel.seriesCode,
      title: displayTitle,
      phase: 'building',
      current: 0,
      total: refreshed.cachedChapters,
      message: `Building ${format.toUpperCase()}…`,
    });

    const { buildEbook } = await import('./epubBuilder');
    const buildRes = await buildEbook({
      novel: refreshed,
      paths,
      format,
      options: buildAllCached
        ? { minChapter: undefined, maxChapter: undefined }
        : { minChapter, maxChapter },
      client: this.client,
      downloadMissingImages: true,
      onProgress: (cur, tot, msg) => {
        this.emit({
          taskId,
          seriesCode: novel.seriesCode,
          title: displayTitle,
          phase: 'building',
          current: cur,
          total: tot,
          message: msg,
        });
      },
    });

    const finalNovel = this.store.patchNovel(novel.seriesCode, {
      builtChapters: buildRes.chapterCount,
      lastBuiltAt: new Date().toISOString(),
      ...(format === 'kepub'
        ? { kepubPath: buildRes.outputPath }
        : { epubPath: buildRes.outputPath }),
    });

    this.emit({
      taskId,
      seriesCode: novel.seriesCode,
      title: displayTitle,
      phase: 'done',
      current: buildRes.chapterCount,
      total: buildRes.chapterCount,
      message: `Ready! Built ${buildRes.chapterCount} chapters (${format.toUpperCase()}).`,
    });

    return finalNovel;
  }

  public async checkNovelUpdates(seriesCode: string): Promise<UpdateCheckResult> {
    const existing = this.store.getNovel(seriesCode);
    if (!existing) {
      throw new Error(`Novel "${seriesCode}" not found.`);
    }

    const previousTotal = existing.totalRemoteChapters;
    try {
      this.client.setRequestDelay(this.store.getSettings().requestDelayMs);
      const toc = await this.client.fetchNovelToc(existing.url, existing.sourceSite);
      const newTotal = toc.chapters.length;

      this.store.patchNovel(seriesCode, {
        title: toc.title,
        author: toc.author,
        synopsis: toc.synopsis || existing.synopsis,
        publicationStatus: toc.publicationStatus,
        isShortStory: toc.isShortStory,
        totalRemoteChapters: newTotal,
        chapters: toc.chapters,
        lastCheckedAt: new Date().toISOString(),
      });

      return {
        seriesCode,
        title: existing.customTitle || toc.title,
        previousTotal,
        newTotal,
        newChapters: Math.max(0, newTotal - existing.cachedChapters),
      };
    } catch (err) {
      return {
        seriesCode,
        title: existing.customTitle || existing.title,
        previousTotal,
        newTotal: previousTotal,
        newChapters: 0,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  }

  public async checkAllUpdates(): Promise<UpdateCheckResult[]> {
    const novels = this.store.listNovels().filter((n) => n.readingStatus !== 'completed');
    const results: UpdateCheckResult[] = [];
    if (novels.length === 0) return results;

    const delay = Math.max(300, this.store.getSettings().requestDelayMs);
    const taskId = `check-all-${Date.now()}`;

    this.emit({
      taskId,
      seriesCode: '__check_all__',
      title: 'Checking for Updates',
      phase: 'fetching_toc',
      current: 0,
      total: novels.length,
      message: `Checking 0/${novels.length} novels…`,
    });

    try {
      for (let i = 0; i < novels.length; i++) {
        const novel = novels[i];
        const title = novel.customTitle || novel.title;
        this.emit({
          taskId,
          seriesCode: '__check_all__',
          title: 'Checking for Updates',
          phase: 'fetching_toc',
          current: i,
          total: novels.length,
          message: `Checking ${i + 1}/${novels.length}: ${title}`,
        });

        const res = await this.checkNovelUpdates(novel.seriesCode);
        results.push(res);

        this.emit({
          taskId,
          seriesCode: '__check_all__',
          title: 'Checking for Updates',
          phase: 'fetching_toc',
          current: i + 1,
          total: novels.length,
          message: `Checked ${i + 1}/${novels.length}: ${title}`,
        });

        if (i < novels.length - 1) {
          await sleep(delay);
        }
      }

      const updatedCount = results.filter((r) => r.newChapters > 0).length;
      this.emit({
        taskId,
        seriesCode: '__check_all__',
        title: 'Checking for Updates',
        phase: 'done',
        current: novels.length,
        total: novels.length,
        message:
          updatedCount > 0
            ? `Found updates for ${updatedCount} novel(s).`
            : `Checked ${novels.length} novel(s) — all up to date.`,
      });
      return results;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.emit({
        taskId,
        seriesCode: '__check_all__',
        title: 'Checking for Updates',
        phase: 'error',
        current: results.length,
        total: novels.length,
        message: `Error: ${msg}`,
        error: msg,
      });
      throw err;
    }
  }

  public getChapterContent(seriesCode: string, chapterIndex: number): ChapterContentView {
    const novel = this.store.getNovel(seriesCode);
    if (!novel) {
      throw new Error(`Novel "${seriesCode}" not found.`);
    }
    const paths = this.store.getLibraryPaths();
    const cachePath = getChapterCachePath(paths, seriesCode, chapterIndex);
    if (!fs.existsSync(cachePath)) {
      throw new Error(`Chapter ${chapterIndex} is not downloaded yet.`);
    }

    const html = fs.readFileSync(cachePath, 'utf-8');
    const chMeta = novel.chapters.find((c) => c.index === chapterIndex);
    const parsed = this.client.parseChapterHtml(html, chMeta?.title || `第${chapterIndex}話`);

    return {
      seriesCode,
      chapterIndex,
      title: parsed.title,
      arc: chMeta?.arc,
      totalCachedChapters: novel.cachedChapters,
      prefaceHtml: parsed.prefaceHtml || undefined,
      bodyHtml: parsed.bodyHtml,
      afterwordHtml: parsed.afterwordHtml || undefined,
    };
  }
}
