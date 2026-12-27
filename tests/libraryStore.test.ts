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
});

