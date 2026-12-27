import fs from 'fs';
import os from 'os';
import path from 'path';
import initSqlJs from 'sql.js';
import { afterEach, describe, expect, it } from 'vitest';
import {
  extractChapterFromBookmark,
  formatKoboSubfolder,
  KoboService,
} from '../src/main/services/koboService';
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

  it('extracts exact chapter numbers from KEPUB, standard EPUB, legacy CLI EPUB, and chapter title bookmarks', () => {
    expect(
      extractChapterFromBookmark(
        'file:///mnt/onboard/Syosetu/Book.kepub.epub!!OEBPS/ch_142.xhtml#kobo.12.3'
      )
    ).toBe(142);

    expect(
      extractChapterFromBookmark('file:///mnt/onboard/LegacyBook.epub#(8)OEBPS/37.xhtml')
    ).toBe(37);

    const mockNovel = {
      chapters: [
        { index: 1, title: 'プロローグ', cached: true },
        { index: 2, title: '第2話　旅の始まり', cached: true },
      ],
    } as NovelRecord;
    const chapterTitles = new Map([
      ['file:///mnt/onboard/Other.epub!!Text/section_b.xhtml', '第2話 旅の始まり'],
    ]);
    expect(
      extractChapterFromBookmark(
        'file:///mnt/onboard/Other.epub!!Text/section_b.xhtml#p1',
        mockNovel,
        chapterTitles
      )
    ).toBe(2);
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
    fs.writeFileSync(
      ch1Path,
      '<h1 class="p-novel__title">第1話</h1><div class="js-novel-text"><p>テスト本文1</p></div>'
    );
    fs.writeFileSync(
      ch2Path,
      '<h1 class="p-novel__title">第2話</h1><div class="js-novel-text"><p>テスト本文2</p></div>'
    );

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
        TimeSpentReading INTEGER,
        ChapterIDBookmarked TEXT,
        IsDownloaded TEXT
      );
    `);
    db.run(
      `INSERT INTO content VALUES (?, '6', ?, ?, 50, 1, '2026-12-26T18:00:00Z', 1200, ?, 'true')`,
      [
        `file:///mnt/onboard/${encodeURI(afterSend.koboSync!.filePath)}`,
        'コボ同期テスト物語',
        'テスト著者',
        `file:///mnt/onboard/${encodeURI(afterSend.koboSync!.filePath)}!!OEBPS/ch_1.xhtml#kobo.2.1`,
      ]
    );
    fs.writeFileSync(path.join(koboDotDir, 'KoboReader.sqlite'), Buffer.from(db.export()));
    db.close();

    // 4. Sync reading progress from Kobo back to LibraryStore
    const syncRes = await koboService.syncProgressFromKobo(fakeKoboMount);
    expect(syncRes.matchedBooks).toBe(1);
    expect(syncRes.updatedNovels).toHaveLength(1);
    expect(syncRes.updatedNovels[0].newPercent).toBe(50);
    expect(syncRes.updatedNovels[0].newChapter).toBe(1);

    const afterSync = store.getNovel('n5555kk')!;
    expect(afterSync.readingPercent).toBe(50);
    expect(afterSync.currentChapter).toBe(1);
    expect(afterSync.readingStatus).toBe('reading');

    // 5. Eject custom mount safely
    const ejectRes = await koboService.ejectDevice(fakeKoboMount);
    expect(ejectRes.success).toBe(true);
  });

  it('syncs pre-existing Kobo books via NFKC title matching, prefers most recently read duplicate, and preserves app progress over untouched Kobo copies', async () => {
    const appDir = makeTempDir();
    const fakeKoboMount = makeTempDir();
    const koboDotDir = path.join(fakeKoboMount, '.kobo');
    fs.mkdirSync(koboDotDir, { recursive: true });

    const store = new LibraryStore(appDir);
    const now = new Date().toISOString();

    // Book 1: Never sent from this app (no koboSync), fullwidth Japanese title in library
    store.upsertNovel({
      seriesCode: 'n2267be',
      sourceSite: 'ncode',
      url: 'https://ncode.syosetu.com/n2267be/',
      title: 'Ｒｅ：ゼロから始める異世界生活',
      author: '鼠色猫',
      synopsis: '',
      tags: [],
      shelves: [],
      publicationStatus: 'ongoing',
      isShortStory: false,
      totalRemoteChapters: 100,
      cachedChapters: 100,
      builtChapters: 100,
      chapters: Array.from({ length: 100 }, (_, i) => ({
        index: i + 1,
        title: `第${i + 1}話`,
        cached: true,
      })),
      readingStatus: 'unread',
      currentChapter: 0,
      readingPercent: 0,
      notes: '',
      coverPalette: 'vermilion',
      buildOptions: createDefaultBuildOptions(store.getSettings()),
      addedAt: now,
      updatedAt: now,
    });

    // Book 2: Already has progress in desktop app, untouched copy on Kobo should NOT reset it to 0
    store.upsertNovel({
      seriesCode: 'n4830bu',
      sourceSite: 'ncode',
      url: 'https://ncode.syosetu.com/n4830bu/',
      title: '本好きの下剋上',
      author: '香月美夜',
      synopsis: '',
      tags: [],
      shelves: [],
      publicationStatus: 'completed',
      isShortStory: false,
      totalRemoteChapters: 100,
      cachedChapters: 100,
      builtChapters: 100,
      chapters: Array.from({ length: 100 }, (_, i) => ({
        index: i + 1,
        title: `第${i + 1}話`,
        cached: true,
      })),
      readingStatus: 'reading',
      currentChapter: 45,
      readingPercent: 45,
      notes: '',
      coverPalette: 'indigo',
      buildOptions: createDefaultBuildOptions(store.getSettings()),
      addedAt: now,
      updatedAt: now,
    });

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
        TimeSpentReading INTEGER,
        ChapterIDBookmarked TEXT,
        IsDownloaded TEXT
      );
    `);

    // Older copy of Re:Zero (halfwidth "Re:ゼロ") at chapter 20
    db.run(
      `INSERT INTO content VALUES (?, '6', ?, ?, 20, 1, '2026-10-01T10:00:00Z', 600, ?, 'true')`,
      [
        'file:///mnt/onboard/OldBooks/ReZero.epub',
        'Re:ゼロから始める異世界生活',
        '鼠色猫',
        'file:///mnt/onboard/OldBooks/ReZero.epub#(4)OEBPS/20.xhtml',
      ]
    );
    // Newer copy of Re:Zero read more recently at exact chapter 73
    db.run(
      `INSERT INTO content VALUES (?, '6', ?, ?, 71, 1, '2026-12-25T21:00:00Z', 4200, ?, 'true')`,
      [
        'file:///mnt/onboard/Calibre/ReZero.kepub.epub',
        'Re:ゼロから始める異世界生活',
        '鼠色猫',
        'file:///mnt/onboard/Calibre/ReZero.kepub.epub!!OEBPS/ch_73.xhtml#kobo.9.1',
      ]
    );
    // Untouched/unread copy of Honzuki on Kobo
    db.run(
      `INSERT INTO content VALUES (?, '6', ?, ?, 0, 0, NULL, 0, NULL, 'true')`,
      ['file:///mnt/onboard/Syosetu/本好きの下剋上.epub', '本好きの下剋上', '香月美夜']
    );

    fs.writeFileSync(path.join(koboDotDir, 'KoboReader.sqlite'), Buffer.from(db.export()));
    db.close();

    const koboService = new KoboService(store);
    const res = await koboService.syncProgressFromKobo(fakeKoboMount);

    expect(res.matchedBooks).toBe(2);
    expect(res.updatedNovels).toHaveLength(1);
    expect(res.updatedNovels[0].seriesCode).toBe('n2267be');
    expect(res.updatedNovels[0].newChapter).toBe(73);

    const rezero = store.getNovel('n2267be')!;
    expect(rezero.currentChapter).toBe(73);
    expect(rezero.readingPercent).toBe(71);
    expect(rezero.readingStatus).toBe('reading');

    // Honzuki kept its desktop reading progress (Ch. 45 / 45%)
    const honzuki = store.getNovel('n4830bu')!;
    expect(honzuki.currentChapter).toBe(45);
    expect(honzuki.readingPercent).toBe(45);
    expect(honzuki.readingStatus).toBe('reading');
  });

  it('automatically rebuilds and packages a newly set book cover into the KEPUB sent to Kobo', async () => {
    const { default: JSZip } = await import('jszip');
    const appDir = makeTempDir();
    const fakeKoboMount = makeTempDir();
    fs.mkdirSync(path.join(fakeKoboMount, '.kobo'), { recursive: true });

    const store = new LibraryStore(appDir);
    store.updateSettings({
      koboCustomMountPath: fakeKoboMount,
      koboPreferKepub: true,
    });

    const paths = store.getLibraryPaths();
    const ch1Path = getChapterCachePath(paths, 'n7777cc', 1);
    fs.mkdirSync(path.dirname(ch1Path), { recursive: true });
    fs.writeFileSync(
      ch1Path,
      '<h1 class="p-novel__title">第1話</h1><div class="js-novel-text"><p>表紙テスト本文</p></div>'
    );

    const now = new Date().toISOString();
    store.upsertNovel({
      seriesCode: 'n7777cc',
      sourceSite: 'ncode',
      url: 'https://ncode.syosetu.com/n7777cc/',
      title: '表紙埋め込みテスト',
      author: '著者',
      synopsis: '',
      tags: [],
      shelves: [],
      publicationStatus: 'completed',
      isShortStory: false,
      totalRemoteChapters: 1,
      cachedChapters: 1,
      builtChapters: 0,
      chapters: [{ index: 1, title: '第1話', cached: true }],
      readingStatus: 'unread',
      currentChapter: 0,
      readingPercent: 0,
      notes: '',
      coverPalette: 'indigo',
      buildOptions: createDefaultBuildOptions(store.getSettings()),
      addedAt: now,
      updatedAt: now,
    });

    const koboService = new KoboService(store);

    // First send without cover
    const firstSend = await koboService.sendToKobo(['n7777cc'], fakeKoboMount);
    const firstZip = await JSZip.loadAsync(fs.readFileSync(firstSend.sent[0].destinationPath));
    expect(firstZip.file('OEBPS/cover.xhtml')).toBeNull();

    // Now set a cover image AFTER the ebook was already built (without manual rebuild)
    const pngBase64 =
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
    const coverPath = path.join(paths.coversDir, 'n7777cc.png');
    fs.writeFileSync(coverPath, Buffer.from(pngBase64, 'base64'));
    await new Promise((r) => setTimeout(r, 15));
    store.patchNovel('n7777cc', { coverPath });

    // Resend to Kobo — should automatically rebuild with the new cover embedded!
    const secondSend = await koboService.sendToKobo(['n7777cc'], fakeKoboMount);
    const secondZip = await JSZip.loadAsync(fs.readFileSync(secondSend.sent[0].destinationPath));
    expect(secondZip.file('OEBPS/cover.xhtml')).not.toBeNull();
    expect(secondZip.file('OEBPS/images/cover.png')).not.toBeNull();
    const opf = await secondZip.file('OEBPS/content.opf')!.async('string');
    expect(opf).toContain('properties="cover-image"');
    expect(opf).toContain('<meta name="cover" content="cover-image" />');
  });

  it('preserves Kobo reading position and updates ___FileSize when resending an updated book, and pushes desktop progress when changed', async () => {
    const { default: JSZip } = await import('jszip');
    const appDir = makeTempDir();
    const fakeKoboMount = makeTempDir();
    const koboDotDir = path.join(fakeKoboMount, '.kobo');
    fs.mkdirSync(koboDotDir, { recursive: true });

    const store = new LibraryStore(appDir);
    store.updateSettings({
      koboCustomMountPath: fakeKoboMount,
      koboSubfolderTemplate: 'Syosetu/{author}',
      koboPreferKepub: true,
    });

    const paths = store.getLibraryPaths();
    for (const ch of [1, 2, 3]) {
      const chPath = getChapterCachePath(paths, 'n9999pp', ch);
      fs.mkdirSync(path.dirname(chPath), { recursive: true });
      fs.writeFileSync(
        chPath,
        `<h1 class="p-novel__title">第${ch}話</h1><div class="js-novel-text"><p>本文${ch}</p></div>`
      );
    }

    const now = new Date().toISOString();
    store.upsertNovel({
      seriesCode: 'n9999pp',
      sourceSite: 'ncode',
      url: 'https://ncode.syosetu.com/n9999pp/',
      title: '進捗保持テスト',
      author: '著者P',
      synopsis: '',
      tags: [],
      shelves: [],
      publicationStatus: 'ongoing',
      isShortStory: false,
      totalRemoteChapters: 3,
      cachedChapters: 3,
      builtChapters: 0,
      chapters: [1, 2, 3].map((i) => ({ index: i, title: `第${i}話`, cached: true })),
      readingStatus: 'reading',
      currentChapter: 2,
      readingPercent: 67,
      notes: '',
      coverPalette: 'indigo',
      buildOptions: createDefaultBuildOptions(store.getSettings()),
      addedAt: now,
      updatedAt: now,
    });

    const koboService = new KoboService(store);

    // 1. Initial send (book not yet in KoboReader.sqlite): verify KEPUB start-reading landmark points to ch_2
    const initialSend = await koboService.sendToKobo(['n9999pp'], fakeKoboMount);
    expect(initialSend.errors).toEqual([]);
    const destPath = initialSend.sent[0].destinationPath;
    const initialZip = await JSZip.loadAsync(fs.readFileSync(destPath));
    const initialOpf = await initialZip.file('OEBPS/content.opf')!.async('string');
    const initialNav = await initialZip.file('OEBPS/nav.xhtml')!.async('string');
    expect(initialOpf).toContain('<reference type="text" title="本文" href="ch_2.xhtml" />');
    expect(initialNav).toContain('epub:type="bodymatter" href="ch_2.xhtml"');

    // 2. Simulate Kobo importing the book and user reading to exact sentence #kobo.12.3 in ch_2
    const relPath = store.getNovel('n9999pp')!.koboSync!.filePath;
    const bookContentId = `file:///mnt/onboard/${relPath}`;
    const exactBookmark = `${bookContentId}!!OEBPS/ch_2.xhtml#kobo.12.3`;
    const SQL = await initSqlJs();
    const db = new SQL.Database();
    db.run(`
      CREATE TABLE content (
        ContentID TEXT PRIMARY KEY,
        ContentType TEXT,
        BookID TEXT,
        Title TEXT,
        Attribution TEXT,
        ___FileSize INTEGER,
        ___PercentRead INTEGER,
        ReadStatus INTEGER,
        DateLastRead TEXT,
        TimeSpentReading INTEGER,
        ChapterIDBookmarked TEXT,
        ReadStateSynced TEXT,
        IsDownloaded TEXT
      );
    `);
    db.run(
      `INSERT INTO content VALUES (?, '6', NULL, ?, ?, 1234, 67, 1, '2026-12-26T18:00:00Z', 900, ?, 'true', 'true')`,
      [bookContentId, '進捗保持テスト', '著者P', exactBookmark]
    );
    const dbPath = path.join(koboDotDir, 'KoboReader.sqlite');
    fs.writeFileSync(dbPath, Buffer.from(db.export()));
    db.close();

    // 3. Add chapter 4 and resend to Kobo (desktop still at chapter 2):
    //    ___FileSize should update to new file size, while exact sentence bookmark #kobo.12.3 is preserved!
    const ch4Path = getChapterCachePath(paths, 'n9999pp', 4);
    fs.writeFileSync(
      ch4Path,
      '<h1 class="p-novel__title">第4話</h1><div class="js-novel-text"><p>新着エピソード本文4</p></div>'
    );
    store.patchNovel('n9999pp', {
      totalRemoteChapters: 4,
      chapters: [1, 2, 3, 4].map((i) => ({ index: i, title: `第${i}話`, cached: true })),
    });

    const resend = await koboService.sendToKobo(['n9999pp'], fakeKoboMount);
    expect(resend.errors).toEqual([]);
    const newSize = fs.statSync(destPath).size;

    const dbAfterResend = new SQL.Database(new Uint8Array(fs.readFileSync(dbPath)));
    const rowAfterResend = dbAfterResend.exec(
      "SELECT ___FileSize, ChapterIDBookmarked, ReadStatus FROM content WHERE ContentType = '6'"
    )[0].values[0];
    dbAfterResend.close();
    expect(rowAfterResend[0]).toBe(newSize);
    expect(rowAfterResend[1]).toBe(exactBookmark);
    expect(rowAfterResend[2]).toBe(1);

    // 4. User manually changes progress in desktop app to chapter 3 and resends:
    //    KoboReader.sqlite should now point to ch_3#kobo.0.1!
    store.patchNovel('n9999pp', { currentChapter: 3 });
    await koboService.sendToKobo(['n9999pp'], fakeKoboMount);

    const dbAfterJump = new SQL.Database(new Uint8Array(fs.readFileSync(dbPath)));
    const rowAfterJump = dbAfterJump.exec(
      "SELECT ChapterIDBookmarked, ___PercentRead, ReadStatus, ReadStateSynced FROM content WHERE ContentType = '6'"
    )[0].values[0];
    dbAfterJump.close();
    expect(rowAfterJump[0]).toBe(`${bookContentId}!!OEBPS/ch_3.xhtml#kobo.0.1`);
    expect(rowAfterJump[1]).toBe(75);
    expect(rowAfterJump[2]).toBe(1);
    expect(rowAfterJump[3]).toBe('false');
  });
});
