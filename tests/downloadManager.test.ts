import fs from 'fs';
import os from 'os';
import path from 'path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DownloadManager } from '../src/main/services/downloadManager';
import { LibraryStore } from '../src/main/services/libraryStore';
import { DownloadTaskProgress } from '../src/shared/types';

describe('DownloadManager addNovel progress lifecycle', () => {
  let tmpDir: string;
  let store: LibraryStore;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'syosetu-dl-test-'));
    store = new LibraryStore(tmpDir);
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('emits a consistent normalized seriesCode and taskId from fetching_toc through done', async () => {
    const fakeClient = {
      setRequestDelay: vi.fn(),
      fetchNovelToc: vi.fn(async (_input, _hint, _signal, onPage) => {
        onPage?.(1, 1);
        return {
          seriesCode: 'n9999zz',
          sourceSite: 'novel18' as const,
          url: 'https://novel18.syosetu.com/n9999zz/',
          title: 'テスト小説',
          author: 'テスト作者',
          synopsis: 'あらすじ',
          publicationStatus: 'ongoing' as const,
          isShortStory: false,
          chapters: [{ index: 1, title: '第一話', url: 'https://novel18.syosetu.com/n9999zz/1/' }],
        };
      }),
    };

    const manager = new DownloadManager(store, fakeClient as any);
    const events: DownloadTaskProgress[] = [];
    manager.onProgress((p) => events.push(p));

    await manager.addNovel({
      urlOrCode: 'https://novel18.syosetu.com/n9999zz/',
      downloadMode: 'metadata_only',
    });

    expect(events.length).toBeGreaterThanOrEqual(3);
    const taskIds = new Set(events.map((e) => e.taskId));
    const seriesCodes = new Set(events.map((e) => e.seriesCode));
    expect(taskIds.size).toBe(1);
    expect([...seriesCodes]).toEqual(['n9999zz']);
    expect(events[0].phase).toBe('fetching_toc');
    expect(events[events.length - 1].phase).toBe('done');
  });

  it('emits terminal error progress when fetchNovelToc throws so the toast does not stick', async () => {
    const fakeClient = {
      setRequestDelay: vi.fn(),
      fetchNovelToc: vi.fn(async () => {
        throw new Error('HTTP 404 Not Found');
      }),
    };

    const manager = new DownloadManager(store, fakeClient as any);
    const events: DownloadTaskProgress[] = [];
    manager.onProgress((p) => events.push(p));

    await expect(
      manager.addNovel({
        urlOrCode: 'https://novel18.syosetu.com/n1111aa/',
        downloadMode: 'all',
      })
    ).rejects.toThrow('HTTP 404 Not Found');

    expect(events.length).toBe(2);
    expect(events[0].phase).toBe('fetching_toc');
    expect(events[1].phase).toBe('error');
    expect(events[0].taskId).toBe(events[1].taskId);
    expect(events[0].seriesCode).toBe('n1111aa');
    expect(events[1].seriesCode).toBe('n1111aa');
  });

  it('continueDownload(all_new) only downloads chapters after the highest cached chapter', async () => {
    const fetchedIndices: number[] = [];
    const chapters = Array.from({ length: 5 }, (_, i) => ({
      index: i + 1,
      title: `第${i + 1}話`,
      url: `https://ncode.syosetu.com/n2222bb/${i + 1}/`,
    }));

    const fakeClient = {
      setRequestDelay: vi.fn(),
      fetchNovelToc: vi.fn(async () => ({
        seriesCode: 'n2222bb',
        sourceSite: 'ncode' as const,
        url: 'https://ncode.syosetu.com/n2222bb/',
        title: '連載小説',
        author: '作者',
        synopsis: '',
        publicationStatus: 'ongoing' as const,
        isShortStory: false,
        chapters,
      })),
      fetchOrLoadChapterHtml: vi.fn(async ({ chapterIndex, cachePath }) => {
        fetchedIndices.push(chapterIndex);
        fs.mkdirSync(path.dirname(cachePath), { recursive: true });
        fs.writeFileSync(
          cachePath,
          `<div class="p-novel__text"><p>本文 ${chapterIndex}</p></div>`,
          'utf-8'
        );
        return { html: `<p>本文 ${chapterIndex}</p>`, fromCache: false };
      }),
      parseChapterHtml: vi.fn((html: string, title: string) => ({
        title,
        prefaceHtml: '',
        bodyHtml: html,
        afterwordHtml: '',
        imageUrls: [],
      })),
    };

    const manager = new DownloadManager(store, fakeClient as any);
    // Initial download of chapters 1..3
    await manager.addNovel({
      urlOrCode: 'n2222bb',
      downloadMode: 'first_n',
      firstN: 3,
    });
    expect(fetchedIndices).toEqual([1, 2, 3]);

    // Continue with all_new -> should ONLY fetch chapters 4 and 5, never 1..3
    fetchedIndices.length = 0;
    const progressEvents: DownloadTaskProgress[] = [];
    manager.onProgress((p) => progressEvents.push(p));

    const updated = await manager.continueDownload({
      seriesCode: 'n2222bb',
      mode: 'all_new',
    });

    expect(fetchedIndices).toEqual([4, 5]);
    expect(updated.cachedChapters).toBe(5);
    const dlEvents = progressEvents.filter((e) => e.phase === 'downloading');
    expect(dlEvents.map((e) => `${e.current}/${e.total}`)).toEqual(['1/2', '2/2']);
  });

  it('continueDownload(more_n) continues after the highest cached chapter even if earlier chapters are uncached', async () => {
    const fetchedIndices: number[] = [];
    const chapters = Array.from({ length: 8 }, (_, i) => ({
      index: i + 1,
      title: `第${i + 1}話`,
      url: `https://ncode.syosetu.com/n3333cc/${i + 1}/`,
    }));

    const fakeClient = {
      setRequestDelay: vi.fn(),
      fetchNovelToc: vi.fn(async () => ({
        seriesCode: 'n3333cc',
        sourceSite: 'ncode' as const,
        url: 'https://ncode.syosetu.com/n3333cc/',
        title: '途中から読む小説',
        author: '作者',
        synopsis: '',
        publicationStatus: 'ongoing' as const,
        isShortStory: false,
        chapters,
      })),
      fetchOrLoadChapterHtml: vi.fn(async ({ chapterIndex, cachePath }) => {
        fetchedIndices.push(chapterIndex);
        fs.mkdirSync(path.dirname(cachePath), { recursive: true });
        fs.writeFileSync(
          cachePath,
          `<div class="p-novel__text"><p>本文 ${chapterIndex}</p></div>`,
          'utf-8'
        );
        return { html: `<p>本文 ${chapterIndex}</p>`, fromCache: false };
      }),
      parseChapterHtml: vi.fn((html: string, title: string) => ({
        title,
        prefaceHtml: '',
        bodyHtml: html,
        afterwordHtml: '',
        imageUrls: [],
      })),
    };

    const manager = new DownloadManager(store, fakeClient as any);
    // Download range 3..4
    await manager.addNovel({
      urlOrCode: 'n3333cc',
      downloadMode: 'range',
      minChapter: 3,
      maxChapter: 4,
    });
    expect(fetchedIndices).toEqual([3, 4]);

    // Continue +2 more -> should fetch 5 and 6 (NOT 1 and 2!)
    fetchedIndices.length = 0;
    await manager.continueDownload({
      seriesCode: 'n3333cc',
      mode: 'more_n',
      moreCount: 2,
    });
    expect(fetchedIndices).toEqual([5, 6]);

    // Continue +10 more -> should fetch 7 and 8
    fetchedIndices.length = 0;
    await manager.continueDownload({
      seriesCode: 'n3333cc',
      mode: 'more_n',
      moreCount: 10,
    });
    expect(fetchedIndices).toEqual([7, 8]);

    // Continue again when already at chapter 8 -> should download 0 chapters (never restart at 1)
    fetchedIndices.length = 0;
    await manager.continueDownload({
      seriesCode: 'n3333cc',
      mode: 'more_n',
      moreCount: 10,
    });
    expect(fetchedIndices).toEqual([]);
  });

  it('persists partial progress when a download fails mid-way and resumes only missing chapters on continueDownload(all_new)', async () => {
    const fetchedIndices: number[] = [];
    const chapters = Array.from({ length: 6 }, (_, i) => ({
      index: i + 1,
      title: `第${i + 1}話`,
      url: `https://ncode.syosetu.com/n4444dd/${i + 1}/`,
    }));

    let failOnChapter3 = true;
    const fakeClient = {
      setRequestDelay: vi.fn(),
      fetchNovelToc: vi.fn(async () => ({
        seriesCode: 'n4444dd',
        sourceSite: 'ncode' as const,
        url: 'https://ncode.syosetu.com/n4444dd/',
        title: '中断テスト小説',
        author: '作者',
        synopsis: '',
        publicationStatus: 'ongoing' as const,
        isShortStory: false,
        chapters,
      })),
      fetchOrLoadChapterHtml: vi.fn(async ({ chapterIndex, cachePath }) => {
        if (failOnChapter3 && chapterIndex === 3) {
          throw new Error('HTTP 429 Too Many Requests');
        }
        fetchedIndices.push(chapterIndex);
        fs.mkdirSync(path.dirname(cachePath), { recursive: true });
        fs.writeFileSync(
          cachePath,
          `<div class="p-novel__text"><p>本文 ${chapterIndex}</p></div>`,
          'utf-8'
        );
        return { html: `<p>本文 ${chapterIndex}</p>`, fromCache: false };
      }),
      parseChapterHtml: vi.fn((html: string, title: string) => ({
        title,
        prefaceHtml: '',
        bodyHtml: html,
        afterwordHtml: '',
        imageUrls: [],
      })),
    };

    const manager = new DownloadManager(store, fakeClient as any);
    await expect(
      manager.addNovel({
        urlOrCode: 'n4444dd',
        downloadMode: 'all',
      })
    ).rejects.toThrow('HTTP 429');

    // Reload store from disk to simulate reopening the app
    const reopenedStore = new LibraryStore(tmpDir);
    const afterReopen = reopenedStore.getNovel('n4444dd');
    expect(afterReopen).not.toBeNull();
    expect(afterReopen!.cachedChapters).toBeGreaterThan(0);
    expect(afterReopen!.cachedChapters).toBeLessThan(6);
    const alreadyCached = new Set(afterReopen!.chapters.filter((c) => c.cached).map((c) => c.index));
    expect(alreadyCached.has(3)).toBe(false);

    // Resume with all_new -> must fetch chapter 3 and any other missing chapters, NEVER re-fetching already cached ones
    failOnChapter3 = false;
    fetchedIndices.length = 0;
    const reopenedManager = new DownloadManager(reopenedStore, fakeClient as any);
    const finished = await reopenedManager.continueDownload({
      seriesCode: 'n4444dd',
      mode: 'all_new',
    });

    expect(finished.cachedChapters).toBe(6);
    expect(fetchedIndices).toContain(3);
    for (const idx of alreadyCached) {
      expect(fetchedIndices).not.toContain(idx);
    }
  });

  it('checkAllUpdates skips novels marked as read (readingStatus === "completed")', async () => {
    const checkedUrls: string[] = [];
    const fakeClient = {
      setRequestDelay: vi.fn(),
      fetchNovelToc: vi.fn(async (input: string) => {
        checkedUrls.push(input);
        const code = input.includes('n5555ee')
          ? 'n5555ee'
          : input.includes('n6666ff')
            ? 'n6666ff'
            : 'n7777gg';
        return {
          seriesCode: code,
          sourceSite: 'ncode' as const,
          url: `https://ncode.syosetu.com/${code}/`,
          title: `小説 ${code}`,
          author: '作者',
          synopsis: '',
          publicationStatus: 'ongoing' as const,
          isShortStory: false,
          chapters: [{ index: 1, title: '第一話', url: `https://ncode.syosetu.com/${code}/1/` }],
        };
      }),
    };

    const manager = new DownloadManager(store, fakeClient as any);
    await manager.addNovel({ urlOrCode: 'n5555ee', downloadMode: 'metadata_only' });
    await manager.addNovel({ urlOrCode: 'n6666ff', downloadMode: 'metadata_only' });
    await manager.addNovel({ urlOrCode: 'n7777gg', downloadMode: 'metadata_only' });

    store.patchNovel('n5555ee', { readingStatus: 'completed' });
    store.patchNovel('n6666ff', { readingStatus: 'reading' });
    store.patchNovel('n7777gg', { readingStatus: 'stacked' });

    checkedUrls.length = 0;
    const results = await manager.checkAllUpdates();

    expect(results.map((r) => r.seriesCode).sort()).toEqual(['n6666ff', 'n7777gg']);
    expect(checkedUrls).not.toContain('https://ncode.syosetu.com/n5555ee/');
    expect(checkedUrls).toHaveLength(2);
  });

  it('checkAllUpdates returns empty array and does not fetch when all novels are marked as read', async () => {
    const fakeClient = {
      setRequestDelay: vi.fn(),
      fetchNovelToc: vi.fn(async () => ({
        seriesCode: 'n8888hh',
        sourceSite: 'ncode' as const,
        url: 'https://ncode.syosetu.com/n8888hh/',
        title: '読了小説',
        author: '作者',
        synopsis: '',
        publicationStatus: 'completed' as const,
        isShortStory: false,
        chapters: [{ index: 1, title: '第一話', url: 'https://ncode.syosetu.com/n8888hh/1/' }],
      })),
    };

    const manager = new DownloadManager(store, fakeClient as any);
    await manager.addNovel({ urlOrCode: 'n8888hh', downloadMode: 'metadata_only' });
    store.patchNovel('n8888hh', { readingStatus: 'completed' });

    fakeClient.fetchNovelToc.mockClear();
    const events: DownloadTaskProgress[] = [];
    manager.onProgress((p) => events.push(p));

    const results = await manager.checkAllUpdates();

    expect(results).toEqual([]);
    expect(fakeClient.fetchNovelToc).not.toHaveBeenCalled();
    expect(events).toEqual([]);
  });
});


