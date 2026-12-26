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
});
