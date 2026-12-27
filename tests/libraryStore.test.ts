import fs from 'fs';
import os from 'os';
import path from 'path';
import { afterEach, describe, expect, it } from 'vitest';
import { createDefaultBuildOptions, LibraryStore } from '../src/main/services/libraryStore';
import { NovelRecord } from '../src/shared/types';

const tmpDirs: string[] = [];

function makeTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'syosetu-lib-test-'));
  tmpDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tmpDirs.length > 0) {
    fs.rmSync(tmpDirs.pop()!, { recursive: true, force: true });
  }
});

describe('LibraryStore', () => {
  it('persists novels, updates reading progress coherently, and reloads from disk', () => {
    const dir = makeTempDir();
    const store = new LibraryStore(dir);
    const now = new Date().toISOString();

    const novel: NovelRecord = {
      seriesCode: 'n1111aa',
      sourceSite: 'ncode',
      url: 'https://ncode.syosetu.com/n1111aa/',
      title: 'テスト小説',
      author: '作者A',
      synopsis: '',
      tags: [],
      shelves: ['Fantasy'],
      publicationStatus: 'completed',
      isShortStory: false,
      totalRemoteChapters: 10,
      cachedChapters: 0,
      builtChapters: 0,
      chapters: Array.from({ length: 10 }, (_, i) => ({
        index: i + 1,
        title: `第${i + 1}話`,
        cached: false,
      })),
      readingStatus: 'unread',
      currentChapter: 0,
      readingPercent: 0,
      notes: '',
      coverPalette: 'indigo',
      buildOptions: createDefaultBuildOptions(store.getSettings()),
      addedAt: now,
      updatedAt: now,
    };

    store.upsertNovel(novel);

    // Updating currentChapter should compute percentage and transition unread -> reading
    const mid = store.patchNovel('n1111aa', { currentChapter: 5 });
    expect(mid.readingPercent).toBe(50);
    expect(mid.readingStatus).toBe('reading');

    // Reaching final chapter of a completed series transitions to completed
    const done = store.patchNovel('n1111aa', { currentChapter: 10 });
    expect(done.readingPercent).toBe(100);
    expect(done.readingStatus).toBe('completed');

    // Reload from disk in a fresh LibraryStore instance
    const reloaded = new LibraryStore(dir);
    const fetched = reloaded.getNovel('n1111aa');
    expect(fetched?.currentChapter).toBe(10);
    expect(fetched?.readingStatus).toBe('completed');
    expect(fetched?.shelves).toEqual(['Fantasy']);
  });

  it('imports legacy Python CLI novels.json and cached HTML chapters', () => {
    const appDir = makeTempDir();
    const legacyDir = makeTempDir();

    fs.writeFileSync(
      path.join(legacyDir, 'novels.json'),
      JSON.stringify({
        n8888zz: {
          title: 'レガシー小説',
          link: 'https://ncode.syosetu.com/n8888zz/',
        },
      }),
      'utf-8'
    );

    const legacyCache = path.join(legacyDir, 'books', 'cache', 'n8888zz');
    fs.mkdirSync(legacyCache, { recursive: true });
    fs.writeFileSync(path.join(legacyCache, '1.html'), '<html><body>ch1</body></html>');
    fs.writeFileSync(path.join(legacyCache, '2.html'), '<html><body>ch2</body></html>');

    const store = new LibraryStore(appDir);
    const result = store.importLegacyCliLibrary(legacyDir);

    expect(result.importedCount).toBe(1);
    expect(result.skippedCount).toBe(0);

    const imported = store.getNovel('n8888zz');
    expect(imported).not.toBeNull();
    expect(imported?.title).toBe('レガシー小説');
    expect(imported?.cachedChapters).toBe(2);
    expect(imported?.chapters.map((c) => c.index)).toEqual([1, 2]);
  });

  it('exports and imports reading lists without EPUBs or local machine paths, preserving local files on merge', () => {
    const srcDir = makeTempDir();
    const dstDir = makeTempDir();
    const backupPath = path.join(makeTempDir(), 'reading-list.json');

    const srcStore = new LibraryStore(srcDir);
    const now = new Date().toISOString();
    srcStore.upsertNovel({
      seriesCode: 'n4444dd',
      sourceSite: 'ncode',
      url: 'https://ncode.syosetu.com/n4444dd/',
      title: '読書中のWeb小説',
      author: '作者A',
      synopsis: 'あらすじ',
      tags: ['異世界'],
      shelves: ['お気に入り'],
      publicationStatus: 'ongoing',
      isShortStory: false,
      totalRemoteChapters: 50,
      cachedChapters: 20,
      builtChapters: 20,
      chapters: [
        { index: 1, title: '第1話', cached: true },
        { index: 2, title: '第2話', cached: true },
      ],
      readingStatus: 'reading',
      currentChapter: 15,
      readingPercent: 30,
      rating: 5,
      notes: '15話まで読んだ',
      coverPath: '/Users/me/cover.png',
      coverPalette: 'indigo',
      epubPath: '/Users/me/book.epub',
      kepubPath: '/Users/me/book.kepub.epub',
      buildOptions: createDefaultBuildOptions(srcStore.getSettings()),
      addedAt: now,
      updatedAt: now,
    });

    const bmBooks = [
      {
        bookId: '21401982',
        title: '成瀬は天下を取りにいく',
        author: '宮島未奈',
        url: 'https://bookmeter.com/books/21401982',
        shelf: 'read' as const,
        review: '最高だった',
        syncedAt: now,
      },
    ];

    srcStore.exportBackupJson(backupPath, bmBooks);

    // Inspect exported JSON: must NOT contain local EPUB/cover paths or claim chapters are cached
    const rawBackup = JSON.parse(fs.readFileSync(backupPath, 'utf-8'));
    expect(rawBackup.includesEpubs).toBe(false);
    expect(rawBackup.novels).toHaveLength(1);
    expect(rawBackup.novels[0].epubPath).toBeUndefined();
    expect(rawBackup.novels[0].kepubPath).toBeUndefined();
    expect(rawBackup.novels[0].coverPath).toBeUndefined();
    expect(rawBackup.novels[0].cachedChapters).toBe(0);
    expect(rawBackup.novels[0].readingStatus).toBe('reading');
    expect(rawBackup.novels[0].currentChapter).toBe(15);
    expect(rawBackup.novels[0].notes).toBe('15話まで読んだ');
    expect(rawBackup.bookmeterBooks).toHaveLength(1);

    // Import into a fresh store
    const dstStore = new LibraryStore(dstDir);
    const firstImport = dstStore.importBackupJson(backupPath);
    expect(firstImport.importedNovels).toBe(1);
    expect(firstImport.updatedNovels).toBe(0);
    expect(firstImport.bookmeterBooks).toHaveLength(1);

    const restored = dstStore.getNovel('n4444dd');
    expect(restored?.readingStatus).toBe('reading');
    expect(restored?.currentChapter).toBe(15);
    expect(restored?.readingPercent).toBe(30);
    expect(restored?.rating).toBe(5);
    expect(restored?.notes).toBe('15話まで読んだ');
    expect(restored?.epubPath).toBeUndefined();

    // Give the destination novel a local EPUB path, then re-import -> local EPUB path must be preserved
    dstStore.patchNovel('n4444dd', { epubPath: '/local/new-machine.epub', currentChapter: 1 });
    const secondImport = dstStore.importBackupJson(backupPath);
    expect(secondImport.importedNovels).toBe(0);
    expect(secondImport.updatedNovels).toBe(1);
    const merged = dstStore.getNovel('n4444dd');
    expect(merged?.epubPath).toBe('/local/new-machine.epub');
    expect(merged?.currentChapter).toBe(15);
  });

  it('stores chapter caches in chapters_cache (separate from Chromium Cache/) and migrates legacy cache folders without touching Cache_Data', () => {
    const appDir = makeTempDir();

    // Simulate Chromium's Cache/Cache_Data coexisting with old app cache/<seriesCode>
    const legacyCacheRoot = path.join(appDir, 'cache');
    const chromiumCacheData = path.join(legacyCacheRoot, 'Cache_Data');
    const legacyNovelCache = path.join(legacyCacheRoot, 'n7777xx');
    const legacyNovelImages = path.join(legacyNovelCache, 'images');
    fs.mkdirSync(chromiumCacheData, { recursive: true });
    fs.mkdirSync(legacyNovelImages, { recursive: true });
    fs.writeFileSync(path.join(chromiumCacheData, 'index'), 'chromium-cache-data');
    fs.writeFileSync(path.join(legacyNovelCache, '1.html'), '<p>ch1</p>', 'utf-8');
    fs.writeFileSync(path.join(legacyNovelCache, '2.html'), '<p>ch2</p>', 'utf-8');
    fs.writeFileSync(path.join(legacyNovelCache, '3.html'), '', 'utf-8'); // 0-byte corrupt file
    fs.writeFileSync(path.join(legacyNovelImages, 'img1.jpg'), 'fakejpg');

    const store = new LibraryStore(appDir);
    const paths = store.getLibraryPaths();
    expect(path.basename(paths.cacheRootDir)).toBe('chapters_cache');

    // Migrated files should be in chapters_cache/n7777xx
    expect(fs.existsSync(path.join(paths.cacheRootDir, 'n7777xx', '1.html'))).toBe(true);
    expect(fs.existsSync(path.join(paths.cacheRootDir, 'n7777xx', '2.html'))).toBe(true);
    expect(fs.existsSync(path.join(paths.cacheRootDir, 'n7777xx', '3.html'))).toBe(false);
    expect(fs.existsSync(path.join(paths.cacheRootDir, 'n7777xx', 'images', 'img1.jpg'))).toBe(true);

    // Chromium's Cache_Data must remain untouched
    expect(fs.existsSync(path.join(chromiumCacheData, 'index'))).toBe(true);

    // Zero-byte files should not count as cached
    fs.writeFileSync(path.join(paths.cacheRootDir, 'n7777xx', '4.html'), '', 'utf-8');
    const now = new Date().toISOString();
    const novel = store.upsertNovel({
      seriesCode: 'n7777xx',
      sourceSite: 'ncode',
      url: 'https://ncode.syosetu.com/n7777xx/',
      title: 'テスト',
      author: '作者',
      synopsis: '',
      tags: [],
      shelves: [],
      publicationStatus: 'ongoing',
      isShortStory: false,
      totalRemoteChapters: 4,
      cachedChapters: 0,
      builtChapters: 0,
      chapters: [1, 2, 3, 4].map((index) => ({ index, title: `第${index}話`, cached: false })),
      readingStatus: 'stacked',
      currentChapter: 0,
      readingPercent: 0,
      notes: '',
      coverPalette: 'indigo',
      buildOptions: createDefaultBuildOptions(store.getSettings()),
      addedAt: now,
      updatedAt: now,
    });
    expect(novel.cachedChapters).toBe(2);
    expect(novel.chapters.filter((c) => c.cached).map((c) => c.index)).toEqual([1, 2]);
  });

  it('clears cached chapters and built EPUB/KEPUB files while preserving the novel entry and reading progress', () => {
    const appDir = makeTempDir();
    const store = new LibraryStore(appDir);
    const paths = store.getLibraryPaths();
    const now = new Date().toISOString();

    const novelCacheDir = path.join(paths.cacheRootDir, 'n5555ee');
    const imagesDir = path.join(novelCacheDir, 'images');
    fs.mkdirSync(imagesDir, { recursive: true });
    fs.writeFileSync(path.join(novelCacheDir, '1.html'), '<p>ch1</p>', 'utf-8');
    fs.writeFileSync(path.join(novelCacheDir, '2.html'), '<p>ch2</p>', 'utf-8');
    fs.writeFileSync(path.join(imagesDir, 'fig1.png'), 'pngdata');

    const epubPath = path.join(paths.booksDir, 'test.epub');
    const kepubPath = path.join(paths.booksDir, 'test.kepub.epub');
    const orphanedTitleEpub = path.join(paths.booksDir, 'キャッシュ削除テスト.epub');
    const orphanedRangeKepub = path.join(paths.booksDir, 'キャッシュ削除テスト (1-2).kepub.epub');
    const legacyCacheDir = path.join(paths.dataDir, 'cache', 'n5555ee');
    const coverPath = path.join(paths.coversDir, 'n5555ee.png');
    fs.mkdirSync(legacyCacheDir, { recursive: true });
    fs.writeFileSync(path.join(legacyCacheDir, '1.html'), '<p>legacy</p>', 'utf-8');
    fs.writeFileSync(epubPath, 'epubdata');
    fs.writeFileSync(kepubPath, 'kepubdata');
    fs.writeFileSync(orphanedTitleEpub, 'old-epubdata');
    fs.writeFileSync(orphanedRangeKepub, 'range-kepubdata');
    fs.writeFileSync(coverPath, 'coverdata');

    store.upsertNovel({
      seriesCode: 'n5555ee',
      sourceSite: 'ncode',
      url: 'https://ncode.syosetu.com/n5555ee/',
      title: 'キャッシュ削除テスト',
      author: '作者B',
      synopsis: 'あらすじ',
      tags: ['ファンタジー'],
      shelves: ['お気に入り'],
      publicationStatus: 'ongoing',
      isShortStory: false,
      totalRemoteChapters: 10,
      cachedChapters: 2,
      builtChapters: 2,
      chapters: [
        { index: 1, title: '第1話', cached: true },
        { index: 2, title: '第2話', cached: true },
      ],
      readingStatus: 'reading',
      currentChapter: 2,
      readingPercent: 20,
      rating: 4,
      notes: 'とても面白い',
      coverPath,
      coverPalette: 'matcha',
      epubPath,
      kepubPath,
      buildOptions: createDefaultBuildOptions(store.getSettings()),
      addedAt: now,
      lastDownloadedAt: now,
      lastBuiltAt: now,
      updatedAt: now,
    });

    const cleared = store.clearNovelCache('n5555ee');

    // Cache directory (including legacy cache) and all built ebook files should be deleted
    expect(fs.existsSync(novelCacheDir)).toBe(false);
    expect(fs.existsSync(legacyCacheDir)).toBe(false);
    expect(fs.existsSync(epubPath)).toBe(false);
    expect(fs.existsSync(kepubPath)).toBe(false);
    expect(fs.existsSync(orphanedTitleEpub)).toBe(false);
    expect(fs.existsSync(orphanedRangeKepub)).toBe(false);

    // Cover image and library entry metadata should be preserved
    expect(fs.existsSync(coverPath)).toBe(true);
    expect(cleared.cachedChapters).toBe(0);
    expect(cleared.builtChapters).toBe(0);
    expect(cleared.epubPath).toBeUndefined();
    expect(cleared.kepubPath).toBeUndefined();
    expect(cleared.lastDownloadedAt).toBeUndefined();
    expect(cleared.lastBuiltAt).toBeUndefined();
    expect(cleared.chapters.every((ch) => !ch.cached)).toBe(true);
    expect(cleared.readingStatus).toBe('reading');
    expect(cleared.currentChapter).toBe(2);
    expect(cleared.readingPercent).toBe(20);
    expect(cleared.notes).toBe('とても面白い');
    expect(cleared.shelves).toEqual(['お気に入り']);

    // Verify persisted state on reload
    const reloaded = new LibraryStore(appDir).getNovel('n5555ee');
    expect(reloaded?.cachedChapters).toBe(0);
    expect(reloaded?.epubPath).toBeUndefined();
    expect(reloaded?.kepubPath).toBeUndefined();
    expect(reloaded?.currentChapter).toBe(2);
  });

  it('returns lightweight summaries without chapters[] and reconciles external disk changes asynchronously', async () => {
    const appDir = makeTempDir();
    const store = new LibraryStore(appDir);
    const paths = store.getLibraryPaths();
    const now = new Date().toISOString();

    const cacheDir = path.join(paths.cacheRootDir, 'n6666ff');
    fs.mkdirSync(cacheDir, { recursive: true });
    fs.writeFileSync(path.join(cacheDir, '1.html'), '<p>ch1</p>', 'utf-8');
    fs.writeFileSync(path.join(cacheDir, '3.html'), '<p>ch3</p>', 'utf-8');

    store.upsertNovel({
      seriesCode: 'n6666ff',
      sourceSite: 'ncode',
      url: 'https://ncode.syosetu.com/n6666ff/',
      title: 'サマリーテスト',
      author: '作者C',
      synopsis: '',
      tags: [],
      shelves: [],
      publicationStatus: 'ongoing',
      isShortStory: false,
      totalRemoteChapters: 5,
      cachedChapters: 0,
      builtChapters: 0,
      chapters: [1, 2, 3, 4, 5].map((index) => ({ index, title: `第${index}話`, cached: false })),
      readingStatus: 'stacked',
      currentChapter: 0,
      readingPercent: 0,
      notes: '',
      coverPath: path.join(paths.coversDir, 'n6666ff.jpg'),
      coverPalette: 'indigo',
      buildOptions: createDefaultBuildOptions(store.getSettings()),
      addedAt: now,
      updatedAt: now,
    });

    const summaries = store.listNovelSummaries((n) =>
      n.coverPath ? `syosetu-cover://local/${path.basename(n.coverPath)}` : undefined
    );
    expect(summaries).toHaveLength(1);
    expect(summaries[0].chapters).toEqual([]);
    expect(summaries[0].chapterCount).toBe(5);
    expect(summaries[0].cachedChapters).toBe(2);
    expect(summaries[0].highestCachedChapter).toBe(3);
    expect(summaries[0].coverUrl).toBe('syosetu-cover://local/n6666ff.jpg');

    // Full getNovel still returns full chapter metadata
    const full = store.getNovel('n6666ff');
    expect(full?.chapters).toHaveLength(5);
    expect(full?.chapters.filter((c) => c.cached).map((c) => c.index)).toEqual([1, 3]);

    // Simulate external filesystem change (chapter 4 added on disk outside the app)
    fs.writeFileSync(path.join(cacheDir, '4.html'), '<p>ch4</p>', 'utf-8');
    const changed = await store.reconcileAllCachedCountsAsync();
    expect(changed).toBe(true);
    expect(store.getNovel('n6666ff')?.cachedChapters).toBe(3);
    expect(store.getNovel('n6666ff')?.highestCachedChapter).toBe(4);

    // Second run with no disk changes should return false
    const changedAgain = await store.reconcileAllCachedCountsAsync();
    expect(changedAgain).toBe(false);
  });

  it('boots via library-index.json fast path in deferLoad mode and falls back if library.json changes externally', async () => {
    const appDir = makeTempDir();
    const writer = new LibraryStore(appDir);
    const paths = writer.getLibraryPaths();
    const now = new Date().toISOString();

    writer.upsertNovel({
      seriesCode: 'n9000aa',
      sourceSite: 'ncode',
      url: 'https://ncode.syosetu.com/n9000aa/',
      title: '高速起動テスト',
      author: '作者D',
      synopsis: '',
      tags: ['テスト'],
      shelves: ['お気に入り'],
      publicationStatus: 'ongoing',
      isShortStory: false,
      totalRemoteChapters: 120,
      cachedChapters: 0,
      builtChapters: 0,
      chapters: Array.from({ length: 120 }, (_, i) => ({
        index: i + 1,
        title: `第${i + 1}話`,
        cached: false,
      })),
      readingStatus: 'reading',
      currentChapter: 12,
      readingPercent: 10,
      notes: '',
      coverPath: path.join(paths.coversDir, 'n9000aa.jpg'),
      coverUpdatedAt: 1700000000000,
      coverPalette: 'indigo',
      buildOptions: createDefaultBuildOptions(writer.getSettings()),
      addedAt: now,
      updatedAt: now,
    });

    // Persisting should have written library-index.json alongside library.json
    expect(fs.existsSync(paths.libraryIndexPath)).toBe(true);

    // Boot a deferred store and load summaries via fast index without parsing full library.json
    const fastStore = new LibraryStore(appDir, { deferLoad: true });
    expect(fastStore.isFullLoaded()).toBe(false);
    await fastStore.initSummariesAsync();
    expect(fastStore.isFullLoaded()).toBe(false);

    const summaries = fastStore.listNovelSummaries();
    expect(summaries).toHaveLength(1);
    expect(summaries[0].seriesCode).toBe('n9000aa');
    expect(summaries[0].chapters).toEqual([]);
    expect(summaries[0].chapterCount).toBe(120);
    expect(summaries[0].coverUpdatedAt).toBe(1700000000000);

    // On-demand full load populates chapters[]
    await fastStore.ensureFullLoadedAsync();
    expect(fastStore.isFullLoaded()).toBe(true);
    expect(fastStore.getNovel('n9000aa')?.chapters).toHaveLength(120);

    // Simulate external modification to library.json (index becomes stale)
    const rawDb = JSON.parse(fs.readFileSync(paths.libraryDbPath, 'utf-8'));
    rawDb.novels.n9000aa.title = '外部編集タイトル';
    fs.writeFileSync(paths.libraryDbPath, JSON.stringify(rawDb), 'utf-8');

    const staleStore = new LibraryStore(appDir, { deferLoad: true });
    await staleStore.initSummariesAsync();
    expect(staleStore.isFullLoaded()).toBe(true);
    expect(staleStore.listNovelSummaries()[0].title).toBe('外部編集タイトル');
  });

  it('batches deferred patchNovel calls and flushes asynchronously', async () => {
    const appDir = makeTempDir();
    const store = new LibraryStore(appDir);
    const now = new Date().toISOString();

    for (const code of ['n1000aa', 'n2000bb']) {
      store.upsertNovel({
        seriesCode: code,
        sourceSite: 'ncode',
        url: `https://ncode.syosetu.com/${code}/`,
        title: `作品 ${code}`,
        author: '作者',
        synopsis: '',
        tags: [],
        shelves: [],
        publicationStatus: 'ongoing',
        isShortStory: false,
        totalRemoteChapters: 20,
        cachedChapters: 20,
        builtChapters: 20,
        chapters: Array.from({ length: 20 }, (_, i) => ({
          index: i + 1,
          title: `第${i + 1}話`,
          cached: true,
        })),
        readingStatus: 'stacked',
        currentChapter: 0,
        readingPercent: 0,
        notes: '',
        coverPalette: 'matcha',
        buildOptions: createDefaultBuildOptions(store.getSettings()),
        addedAt: now,
        updatedAt: now,
      });
    }

    store.patchNovel('n1000aa', { currentChapter: 8 }, { deferPersist: true });
    store.patchNovel('n2000bb', { currentChapter: 15 }, { deferPersist: true });
    await store.flushPersistAsync();

    const reloaded = new LibraryStore(appDir);
    expect(reloaded.getNovel('n1000aa')?.currentChapter).toBe(8);
    expect(reloaded.getNovel('n2000bb')?.currentChapter).toBe(15);
  });
});

