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
});
