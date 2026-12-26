import fs from 'fs';
import os from 'os';
import path from 'path';
import initSqlJs from 'sql.js';
import { afterEach, describe, expect, it } from 'vitest';
import { formatKoboSubfolder, KoboService } from '../src/main/services/koboService';
import { createDefaultBuildOptions, LibraryStore } from '../src/main/services/libraryStore';
import { getChapterCachePath } from '../src/main/services/paths';
import { NovelRecord } from '../src/shared/types';

const tmpDirs: string[] = [];

function makeTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'syosetu-kobo-test-'));
  tmpDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tmpDirs.length > 0) {
    fs.rmSync(tmpDirs.pop()!, { recursive: true, force: true });
  }
});

describe('KoboService', () => {
  it('sanitizes and renders Kobo destination subfolder templates safely for FAT32', () => {
    const now = new Date().toISOString();
    const novel = {
      seriesCode: 'n1234ab',
      title: 'Title: With / Bad * Chars?',
      author: 'Author:A/B',
      shelves: ['Sci-Fi'],
      addedAt: now,
      updatedAt: now,
    } as NovelRecord;

    expect(formatKoboSubfolder('Syosetu/{author}', novel)).toBe('Syosetu/Author_A_B');
    expect(formatKoboSubfolder('{shelf}/{code}', novel)).toBe('Sci-Fi/n1234ab');
  });

  it('detects a mounted Kobo volume, transfers KEPUB cleanly, and syncs reading progress from KoboReader.sqlite', async () => {
    const appDir = makeTempDir();
    const fakeKoboMount = makeTempDir();

    // Create simulated Kobo .kobo directory with version file and KoboReader.sqlite
    const koboDotDir = path.join(fakeKoboMount, '.kobo');
    fs.mkdirSync(koboDotDir, { recursive: true });
    fs.writeFileSync(
      path.join(koboDotDir, 'version'),
      'N428340099999,4.9.77,4.41.23145,4.9.77,4.9.77,00000000-0000-0000-0000-000000000390',
      'utf-8'
    );

    const store = new LibraryStore(appDir);
    store.updateSettings({
      koboCustomMountPath: fakeKoboMount,
      koboSubfolderTemplate: 'Syosetu/{author}',
      koboPreferKepub: true,
    });

    const paths = store.getLibraryPaths();
    const ch1Path = getChapterCachePath(paths, 'n5555kk', 1);
    const ch2Path = getChapterCachePath(paths, 'n5555kk', 2);
    fs.mkdirSync(path.dirname(ch1Path), { recursive: true });
    fs.writeFileSync(ch1Path, '<h1 class="p-novel__title">第1話</h1><div class="js-novel-text"><p>テスト本文1</p></div>');
    fs.writeFileSync(ch2Path, '<h1 class="p-novel__title">第2話</h1><div class="js-novel-text"><p>テスト本文2</p></div>');

    const now = new Date().toISOString();
    store.upsertNovel({
      seriesCode: 'n5555kk',
      sourceSite: 'ncode',
      url: 'https://ncode.syosetu.com/n5555kk/',
      title: 'コボ同期テスト物語',
      author: 'テスト著者',
      synopsis: '同期テスト',
      tags: [],
      shelves: [],
      publicationStatus: 'completed',
      isShortStory: false,
      totalRemoteChapters: 2,
      cachedChapters: 2,
      builtChapters: 0,
      chapters: [
        { index: 1, title: '第1話', cached: true },
        { index: 2, title: '第2話', cached: true },
      ],
      readingStatus: 'unread',
      currentChapter: 0,
      readingPercent: 0,
      notes: '',
      coverPalette: 'matcha',
      buildOptions: createDefaultBuildOptions(store.getSettings()),
      addedAt: now,
      updatedAt: now,
    });

    const koboService = new KoboService(store);

    // 1. Detect simulated Kobo device & verify model/firmware parsing
    const devices = await koboService.detectDevices();
    expect(devices.length).toBeGreaterThanOrEqual(1);
    const dev = devices.find((d) => d.mountPath === path.resolve(fakeKoboMount))!;
    expect(dev.model).toBe('Kobo Libra Colour');
    expect(dev.firmwareVersion).toBe('4.41.23145');

    // 2. Send book to Kobo as KEPUB
    const transfer = await koboService.sendToKobo(['n5555kk'], fakeKoboMount);
    expect(transfer.errors).toEqual([]);
    expect(transfer.sent).toHaveLength(1);
    expect(transfer.sent[0].destinationPath.endsWith('.kepub.epub')).toBe(true);
    expect(fs.existsSync(transfer.sent[0].destinationPath)).toBe(true);

    const afterSend = store.getNovel('n5555kk')!;
    expect(afterSend.koboSync?.filePath).toBe('Syosetu/テスト著者/コボ同期テスト物語.kepub.epub');
    expect(afterSend.koboSync?.syncedChapters).toBe(2);

    // 3. Create a real SQLite KoboReader.sqlite recording 50% read progress on Kobo
    const SQL = await initSqlJs();
    const db = new SQL.Database();
    db.run(`
      CREATE TABLE content (
        ContentID TEXT PRIMARY KEY,
        ContentType TEXT,
        Title TEXT,
        Attribution TEXT,
        ___PercentRead INTEGER,
        ReadStatus INTEGER,
        DateLastRead TEXT,
        TimeSpentReading INTEGER
      );
    `);
    db.run(
      `INSERT INTO content VALUES (?, '6', ?, ?, 50, 1, '2026-12-26T18:00:00Z', 1200)`,
      [
        `file:///mnt/onboard/${encodeURI(afterSend.koboSync!.filePath)}`,
        'コボ同期テスト物語',
        'テスト著者',
      ]
    );
    fs.writeFileSync(path.join(koboDotDir, 'KoboReader.sqlite'), Buffer.from(db.export()));
    db.close();

    // 4. Sync reading progress from Kobo back to LibraryStore
    const syncRes = await koboService.syncProgressFromKobo(fakeKoboMount);
    expect(syncRes.matchedBooks).toBe(1);
    expect(syncRes.updatedNovels).toHaveLength(1);
    expect(syncRes.updatedNovels[0].newPercent).toBe(50);

    const afterSync = store.getNovel('n5555kk')!;
    expect(afterSync.readingPercent).toBe(50);
    expect(afterSync.currentChapter).toBe(1);
    expect(afterSync.readingStatus).toBe('reading');

    // 5. Eject custom mount safely
    const ejectRes = await koboService.ejectDevice(fakeKoboMount);
    expect(ejectRes.success).toBe(true);
  });
});
