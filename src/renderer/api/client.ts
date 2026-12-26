import {
  AddNovelRequest,
  AppSettings,
  ChapterContentView,
  ContinueDownloadRequest,
  CoverPalette,
  DesktopAPI,
  DownloadTaskProgress,
  ExportFormat,
  KoboBookEntry,
  KoboDevice,
  NovelRecord,
} from '../../shared/types';
import { renderCoverCanvasDataUrl } from '../utils/coverRenderer';

declare global {
  interface Window {
    desktopApi?: DesktopAPI;
  }
}

/**
 * Provides an in-memory browser preview fallback when opened in a regular browser
 * outside Electron (e.g., during UI development or browser testing).
 */
function createBrowserPreviewApi(): DesktopAPI {
  const now = new Date().toISOString();
  const demoCovers = new Map<string, string>();
  const progressListeners = new Set<(p: DownloadTaskProgress) => void>();
  const libraryListeners = new Set<() => void>();
  const koboListeners = new Set<(d: KoboDevice[]) => void>();

  let settings: AppSettings = {
    theme: 'light',
    libraryDir: '~/Library/Application Support/Syosetu2EPUB',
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
  };

  let koboConnected = true;

  let novels: NovelRecord[] = [
    {
      seriesCode: 'n4830bu',
      sourceSite: 'ncode',
      url: 'https://ncode.syosetu.com/n4830bu/',
      title: '本好きの下剋上　～司書になるためには手段を選んでいられません～',
      author: '香月美夜',
      synopsis:
        '幼い頃から本が大好きな、ある女子大生が事故に巻き込まれ、見知らぬ世界で目を覚ました。貧しい兵士の娘マインとして転生した彼女は、本が手に入らないなら自分で作ればいいと決意する。',
      tags: ['ファンタジー', '転生', '書籍化'],
      shelves: ['Favorites', 'Fantasy'],
      publicationStatus: 'completed',
      isShortStory: false,
      totalRemoteChapters: 677,
      cachedChapters: 677,
      builtChapters: 677,
      chapters: Array.from({ length: 30 }, (_, i) => ({
        index: i + 1,
        title: `第${i + 1}話　${i < 10 ? '本のない世界' : i < 20 ? '紙づくりへの挑戦' : '神殿の図書室'}（${(i % 10) + 1}）`,
        arc: i < 10 ? '第一部　兵士の娘' : i < 20 ? '第二部　神殿の巫女見習い' : '第三部　領主の養女',
        publishedAt: '2013/09/23',
        cached: true,
      })),
      readingStatus: 'reading',
      currentChapter: 412,
      readingPercent: 61,
      rating: 5,
      notes: 'Amazing worldbuilding. Synced via KEPUB to Kobo Libra Colour.',
      coverPalette: 'indigo',
      epubPath: '/books/本好きの下剋上.epub',
      kepubPath: '/books/本好きの下剋上.kepub.epub',
      buildOptions: {
        writingDirection: 'vertical',
        spacingMode: 'smart',
        includePreface: true,
        includeAfterword: true,
        autoTateChuYoko: true,
        preferredFormat: 'kepub',
      },
      koboSync: {
        filePath: 'Syosetu/香月美夜/本好きの下剋上.kepub.epub',
        format: 'kepub',
        syncedAt: now,
        syncedChapters: 677,
        koboPercentRead: 61,
        koboReadStatus: 1,
        koboDateLastRead: now,
      },
      addedAt: now,
      lastCheckedAt: now,
      lastDownloadedAt: now,
      lastBuiltAt: now,
      lastReadAt: now,
      updatedAt: now,
    },
    {
      seriesCode: 'n2267be',
      sourceSite: 'ncode',
      url: 'https://ncode.syosetu.com/n2267be/',
      title: 'Ｒｅ：ゼロから始める異世界生活',
      author: '鼠色猫',
      synopsis:
        'コンビニからの帰り道、突如として異世界へと召喚されてしまった少年、菜月昴。頼れるものなど何一つない異世界で、無力な少年が手にした唯一の力……それは死して時間を巻き戻す《死に戻り》の力だった。',
      tags: ['異世界', 'タイムリープ'],
      shelves: ['Fantasy'],
      publicationStatus: 'ongoing',
      isShortStory: false,
      totalRemoteChapters: 642,
      cachedChapters: 628,
      builtChapters: 628,
      chapters: Array.from({ length: 24 }, (_, i) => ({
        index: i + 1,
        title: `第${i + 1}話　始まりの終わりと終わりの始まり`,
        arc: i < 12 ? '第一章　怒涛の一日' : '第二章　屋敷の一週間',
        publishedAt: '2012/04/20',
        cached: i < 20,
      })),
      readingStatus: 'reading',
      currentChapter: 590,
      readingPercent: 92,
      rating: 5,
      notes: '14 new chapters waiting to be downloaded and sent to Kobo!',
      coverPalette: 'vermilion',
      kepubPath: '/books/ReZero.kepub.epub',
      buildOptions: {
        writingDirection: 'vertical',
        spacingMode: 'smart',
        includePreface: false,
        includeAfterword: true,
        autoTateChuYoko: true,
        preferredFormat: 'kepub',
      },
      koboSync: {
        filePath: 'Syosetu/鼠色猫/ReZero.kepub.epub',
        format: 'kepub',
        syncedAt: now,
        syncedChapters: 610,
        koboPercentRead: 88,
        koboReadStatus: 1,
      },
      addedAt: now,
      lastCheckedAt: now,
      lastDownloadedAt: now,
      lastBuiltAt: now,
      lastReadAt: now,
      updatedAt: now,
    },
    {
      seriesCode: 'n6169dz',
      sourceSite: 'ncode',
      url: 'https://ncode.syosetu.com/n6169dz/',
      title: 'シャングリラ・フロンティア〜クソゲーハンター、神ゲーに挑まんとす〜',
      author: '硬梨菜',
      synopsis:
        'ディスプレイを使用するゲームが、レトロゲームに分類されるようになった、少しだけ未来の世界。クソゲーをこよなく愛する男・陽務楽郎が、総プレイヤー数3000万人の“神ゲー”『シャングリラ・フロンティア』に挑む。',
      tags: ['VRMMO', 'アクション'],
      shelves: ['Action'],
      publicationStatus: 'ongoing',
      isShortStory: false,
      totalRemoteChapters: 925,
      cachedChapters: 250,
      builtChapters: 250,
      chapters: Array.from({ length: 18 }, (_, i) => ({
        index: i + 1,
        title: `第${i + 1}話　貴方は何のためにゲームをしますか？`,
        arc: '序章',
        cached: true,
      })),
      readingStatus: 'unread',
      currentChapter: 0,
      readingPercent: 0,
      notes: '',
      coverPalette: 'matcha',
      epubPath: '/books/ShangriLa.epub',
      buildOptions: {
        writingDirection: 'vertical',
        spacingMode: 'compact',
        includePreface: true,
        includeAfterword: false,
        autoTateChuYoko: true,
        preferredFormat: 'kepub',
      },
      addedAt: now,
      lastCheckedAt: now,
      lastDownloadedAt: now,
      lastBuiltAt: now,
      updatedAt: now,
    },
    {
      seriesCode: 'n9669bk',
      sourceSite: 'ncode',
      url: 'https://ncode.syosetu.com/n9669bk/',
      title: '無職転生　- 異世界行ったら本気だす -',
      author: '理不尽な孫の手',
      synopsis:
        '34歳無職童貞のニートは無一文で家を追い出され、自分の人生が完全に詰んでいたと気付く。後悔の直後、トラックに轢かれた彼は剣と魔法の異世界に赤ん坊として転生し、「今度こそ本気で生きる」と誓う。',
      tags: ['異世界転生', '完結'],
      shelves: ['Favorites', 'Completed'],
      publicationStatus: 'completed',
      isShortStory: false,
      totalRemoteChapters: 286,
      cachedChapters: 286,
      builtChapters: 286,
      chapters: Array.from({ length: 16 }, (_, i) => ({
        index: i + 1,
        title: `第${i + 1}話　まさかの異世界`,
        arc: '第一巻　幼年期',
        cached: true,
      })),
      readingStatus: 'completed',
      currentChapter: 286,
      readingPercent: 100,
      rating: 5,
      notes: 'Finished entire web novel on Kobo!',
      coverPalette: 'ochre',
      kepubPath: '/books/MushokuTensei.kepub.epub',
      buildOptions: {
        writingDirection: 'vertical',
        spacingMode: 'smart',
        includePreface: true,
        includeAfterword: true,
        autoTateChuYoko: true,
        preferredFormat: 'kepub',
      },
      koboSync: {
        filePath: 'Syosetu/理不尽な孫の手/無職転生.kepub.epub',
        format: 'kepub',
        syncedAt: now,
        syncedChapters: 286,
        koboPercentRead: 100,
        koboReadStatus: 2,
      },
      addedAt: now,
      lastCheckedAt: now,
      lastDownloadedAt: now,
      lastBuiltAt: now,
      lastReadAt: now,
      updatedAt: now,
    },
  ];

  const notifyLib = () => libraryListeners.forEach((cb) => cb());
  const notifyKobo = () => koboListeners.forEach((cb) => cb(getDemoDevices()));

  const getDemoDevices = (): KoboDevice[] =>
    koboConnected
      ? [
          {
            id: 'N428340012345',
            name: 'Kobo Libra Colour',
            mountPath: '/Volumes/KOBOeReader',
            model: 'Kobo Libra Colour',
            serial: 'N428340012345',
            firmwareVersion: '4.41.23145',
            totalBytes: 32 * 1024 * 1024 * 1024,
            freeBytes: 24.6 * 1024 * 1024 * 1024,
            hasDatabase: true,
          },
        ]
      : [];

  return {
    getLibrary: async () => [...novels],
    getNovel: async (code) => novels.find((n) => n.seriesCode === code) || null,
    previewNovel: async (urlOrCode, hint) => {
      const code = urlOrCode.replace(/^.*syosetu\.com\//, '').replace(/\/.*$/, '') || 'n1234ab';
      return {
        seriesCode: code,
        sourceSite: hint || 'ncode',
        url: `https://${hint || 'ncode'}.syosetu.com/${code}/`,
        title: `異世界の静かな古書店 (${code})`,
        author: '文月栞',
        synopsis: '静かな路地裏にある古書店を舞台に、訪れる旅人たちと失われた物語を紡ぐファンタジー長編。',
        publicationStatus: 'ongoing',
        isShortStory: false,
        totalChapters: 42,
        chapters: Array.from({ length: 42 }, (_, i) => ({
          index: i + 1,
          title: `第${i + 1}話　古書店の朝`,
          arc: i < 20 ? '第一章　始まりの棚' : '第二章　旅人の栞',
          cached: false,
        })),
        alreadyInLibrary: novels.some((n) => n.seriesCode === code),
      };
    },
    addNovel: async (req: AddNovelRequest) => {
      const code = req.urlOrCode.replace(/^.*syosetu\.com\//, '').replace(/\/.*$/, '') || `n${Date.now().toString().slice(-4)}ab`;
      const count = req.downloadMode === 'metadata_only' ? 0 : req.downloadMode === 'first_n' ? req.firstN || 10 : 42;
      const rec: NovelRecord = {
        seriesCode: code,
        sourceSite: req.sourceSiteHint || 'ncode',
        url: `https://${req.sourceSiteHint || 'ncode'}.syosetu.com/${code}/`,
        title: `異世界の静かな古書店 (${code})`,
        author: '文月栞',
        synopsis: '静かな路地裏にある古書店を舞台に、訪れる旅人たちと失われた物語を紡ぐファンタジー長編。',
        tags: ['ファンタジー'],
        shelves: [],
        publicationStatus: 'ongoing',
        isShortStory: false,
        totalRemoteChapters: 42,
        cachedChapters: count,
        builtChapters: count,
        chapters: Array.from({ length: 42 }, (_, i) => ({
          index: i + 1,
          title: `第${i + 1}話　古書店の朝`,
          arc: i < 20 ? '第一章' : '第二章',
          cached: i < count,
        })),
        readingStatus: 'unread',
        currentChapter: 0,
        readingPercent: 0,
        notes: '',
        coverPalette: 'plum',
        kepubPath: count > 0 ? `/books/${code}.kepub.epub` : undefined,
        buildOptions: {
          writingDirection: settings.defaultWritingDirection,
          spacingMode: settings.defaultSpacingMode,
          includePreface: settings.defaultIncludePreface,
          includeAfterword: settings.defaultIncludeAfterword,
          autoTateChuYoko: settings.defaultAutoTateChuYoko,
          preferredFormat: settings.defaultExportFormat,
          ...(req.buildOptions || {}),
        },
        addedAt: new Date().toISOString(),
        lastCheckedAt: new Date().toISOString(),
        lastDownloadedAt: count > 0 ? new Date().toISOString() : undefined,
        lastBuiltAt: count > 0 ? new Date().toISOString() : undefined,
        updatedAt: new Date().toISOString(),
      };
      novels = [rec, ...novels.filter((n) => n.seriesCode !== code)];
      notifyLib();
      return rec;
    },
    continueDownload: async (req: ContinueDownloadRequest) => {
      const idx = novels.findIndex((n) => n.seriesCode === req.seriesCode);
      if (idx < 0) throw new Error('Novel not found');
      const target = novels[idx];
      const nextCount =
        req.mode === 'more_n'
          ? Math.min(target.totalRemoteChapters, target.cachedChapters + (req.moreCount || 10))
          : target.totalRemoteChapters;
      const updated: NovelRecord = {
        ...target,
        cachedChapters: nextCount,
        builtChapters: nextCount,
        lastDownloadedAt: new Date().toISOString(),
        lastBuiltAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      novels[idx] = updated;
      progressListeners.forEach((cb) =>
        cb({
          taskId: `demo-${Date.now()}`,
          seriesCode: updated.seriesCode,
          title: updated.customTitle || updated.title,
          phase: 'done',
          current: nextCount,
          total: nextCount,
          message: `Built ${nextCount} chapters (KEPUB).`,
        })
      );
      notifyLib();
      return updated;
    },
    cancelDownload: async () => {},
    checkNovelUpdates: async (code) => {
      const n = novels.find((x) => x.seriesCode === code)!;
      return {
        seriesCode: code,
        title: n.customTitle || n.title,
        previousTotal: n.totalRemoteChapters,
        newTotal: n.totalRemoteChapters,
        newChapters: Math.max(0, n.totalRemoteChapters - n.cachedChapters),
      };
    },
    checkAllUpdates: async () =>
      novels.map((n) => ({
        seriesCode: n.seriesCode,
        title: n.customTitle || n.title,
        previousTotal: n.totalRemoteChapters,
        newTotal: n.totalRemoteChapters,
        newChapters: Math.max(0, n.totalRemoteChapters - n.cachedChapters),
      })),
    updateNovelMeta: async (code, patch) => {
      const idx = novels.findIndex((n) => n.seriesCode === code);
      if (idx < 0) throw new Error('Not found');
      const cur = novels[idx];
      const denom = Math.max(cur.cachedChapters, cur.totalRemoteChapters, 1);
      const merged: NovelRecord = {
        ...cur,
        ...patch,
        buildOptions: patch.buildOptions ? { ...cur.buildOptions, ...patch.buildOptions } : cur.buildOptions,
        updatedAt: new Date().toISOString(),
      };
      if (patch.currentChapter !== undefined && patch.readingPercent === undefined) {
        merged.readingPercent = Math.round((merged.currentChapter / denom) * 100);
        if (merged.currentChapter > 0 && merged.readingStatus === 'unread') {
          merged.readingStatus = 'reading';
        }
      }
      novels[idx] = merged;
      notifyLib();
      return merged;
    },
    deleteNovel: async (code) => {
      novels = novels.filter((n) => n.seriesCode !== code);
      notifyLib();
    },
    rebuildEbook: async (code, format) => {
      const idx = novels.findIndex((n) => n.seriesCode === code);
      const n = novels[idx];
      const fmt = format || n.buildOptions.preferredFormat;
      const outputPath = `/books/${n.seriesCode}.${fmt === 'kepub' ? 'kepub.epub' : 'epub'}`;
      novels[idx] = {
        ...n,
        builtChapters: n.cachedChapters,
        lastBuiltAt: new Date().toISOString(),
        ...(fmt === 'kepub' ? { kepubPath: outputPath } : { epubPath: outputPath }),
      };
      notifyLib();
      return { outputPath, novel: novels[idx] };
    },
    exportEbookAs: async (code, format) => ({
      outputPath: `/Downloads/${code}.${format === 'kepub' ? 'kepub.epub' : 'epub'}`,
    }),
    revealInFolder: async () => {},
    openExternalUrl: async (url) => {
      window.open(url, '_blank', 'noopener,noreferrer');
    },
    pickCoverImage: async () => null,
    setCoverFromPath: async (code) => novels.find((n) => n.seriesCode === code)!,
    setCoverFromDataUrl: async (code, dataUrl) => {
      demoCovers.set(code, dataUrl);
      const idx = novels.findIndex((n) => n.seriesCode === code);
      novels[idx] = { ...novels[idx], coverPath: `memory://${code}.jpg` };
      notifyLib();
      return novels[idx];
    },
    setCoverFromUrl: async (code, url) => {
      demoCovers.set(code, url);
      const idx = novels.findIndex((n) => n.seriesCode === code);
      novels[idx] = { ...novels[idx], coverPath: url };
      notifyLib();
      return novels[idx];
    },
    generateTypographicCover: async (code, palette: CoverPalette) => {
      const idx = novels.findIndex((n) => n.seriesCode === code);
      const n = novels[idx];
      const dataUrl = renderCoverCanvasDataUrl({
        title: n.customTitle || n.title,
        author: n.author,
        seriesCode: n.seriesCode,
        palette,
      });
      demoCovers.set(code, dataUrl);
      novels[idx] = { ...n, coverPalette: palette, coverPath: `memory://${code}.jpg` };
      notifyLib();
      return novels[idx];
    },
    removeCover: async (code) => {
      demoCovers.delete(code);
      const idx = novels.findIndex((n) => n.seriesCode === code);
      novels[idx] = { ...novels[idx], coverPath: undefined };
      notifyLib();
      return novels[idx];
    },
    getCoverDataUrl: async (code) => demoCovers.get(code) || null,
    getChapterContent: async (code, chIdx): Promise<ChapterContentView> => {
      const n = novels.find((x) => x.seriesCode === code)!;
      const ch = n.chapters.find((c) => c.index === chIdx);
      return {
        seriesCode: code,
        chapterIndex: chIdx,
        title: ch?.title || `第${chIdx}話`,
        arc: ch?.arc,
        totalCachedChapters: n.cachedChapters,
        prefaceHtml: '<p>いつもお読みいただきありがとうございます。今回は静かな朝の章です。</p>',
        bodyHtml:
          '<p>　窓から差し込む柔らかな朝日が、書棚に並ぶ背表紙を淡く照らしていた。</p><p>「おはようございます、マイン」</p><p>　古い<ruby>羊皮紙<rt>ようひし</rt></ruby>の香りが漂う部屋の中で、ページをめくる音が静かに響く。物語はここから、また新しい章へと歩み出していくのだった。</p>',
        afterwordHtml: '<p>次回更新もどうぞお楽しみに！</p>',
      };
    },
    detectKoboDevices: async () => getDemoDevices(),
    getKoboBooks: async (): Promise<KoboBookEntry[]> => [
      {
        contentId: 'file:///mnt/onboard/Syosetu/香月美夜/本好きの下剋上.kepub.epub',
        title: '本好きの下剋上　～司書になるためには手段を選んでいられません～',
        author: '香月美夜',
        percentRead: 64,
        readStatus: 1,
        dateLastRead: new Date().toISOString(),
        chapterIdBookmarked: 'file:///mnt/onboard/Syosetu/香月美夜/本好きの下剋上.kepub.epub!!OEBPS/ch_433.xhtml#kobo.4.1',
        detectedChapter: 433,
        matchedSeriesCode: 'n4830bu',
      },
      {
        contentId: 'file:///mnt/onboard/Syosetu/鼠色猫/ReZero.kepub.epub',
        title: 'Ｒｅ：ゼロから始める異世界生活',
        author: '鼠色猫',
        percentRead: 95,
        readStatus: 1,
        dateLastRead: new Date().toISOString(),
        chapterIdBookmarked: 'file:///mnt/onboard/Syosetu/鼠色猫/ReZero.kepub.epub!!OEBPS/ch_610.xhtml#kobo.8.2',
        detectedChapter: 610,
        matchedSeriesCode: 'n2267be',
      },
    ],
    sendToKobo: async (codes, _mountPath, format?: ExportFormat) => {
      const sent: Array<{ seriesCode: string; destinationPath: string }> = [];
      for (const c of codes) {
        const idx = novels.findIndex((n) => n.seriesCode === c);
        if (idx >= 0) {
          const n = novels[idx];
          const fmt = format || 'kepub';
          const rel = `Syosetu/${n.author}/${n.customTitle || n.title}.${fmt === 'kepub' ? 'kepub.epub' : 'epub'}`;
          novels[idx] = {
            ...n,
            koboSync: {
              ...n.koboSync,
              filePath: rel,
              format: fmt,
              syncedAt: new Date().toISOString(),
              syncedChapters: n.cachedChapters,
            },
          };
          sent.push({ seriesCode: c, destinationPath: `/Volumes/KOBOeReader/${rel}` });
        }
      }
      notifyLib();
      return { sent, errors: [] };
    },
    syncProgressFromKobo: async () => {
      const idx = novels.findIndex((n) => n.seriesCode === 'n4830bu');
      if (idx >= 0) {
        novels[idx] = { ...novels[idx], readingPercent: 64, currentChapter: 433 };
      }
      const idx2 = novels.findIndex((n) => n.seriesCode === 'n2267be');
      if (idx2 >= 0) {
        novels[idx2] = { ...novels[idx2], readingPercent: 95, currentChapter: 610 };
      }
      notifyLib();
      return {
        updatedNovels: [
          {
            seriesCode: 'n4830bu',
            title: '本好きの下剋上',
            previousPercent: 61,
            newPercent: 64,
            newChapter: 433,
            newStatus: 'reading',
          },
          {
            seriesCode: 'n2267be',
            title: 'Ｒｅ：ゼロから始める異世界生活',
            previousPercent: 92,
            newPercent: 95,
            newChapter: 610,
            newStatus: 'reading',
          },
        ],
        totalBooksOnKobo: 2,
        matchedBooks: 2,
      };
    },
    ejectKobo: async () => {
      koboConnected = false;
      notifyKobo();
      return {
        success: true,
        message: 'Kobo Libra Colour safely ejected! Your Kobo will now import the new books.',
      };
    },
    getSettings: async () => ({ ...settings }),
    updateSettings: async (patch) => {
      settings = { ...settings, ...patch };
      return { ...settings };
    },
    pickFolder: async () => null,
    importLegacyCliLibrary: async () => ({
      importedCount: 0,
      skippedCount: 0,
      importedTitles: [],
    }),
    exportLibraryBackup: async () => ({ outputPath: '/Documents/syosetu2epub-backup.json' }),
    getAppInfo: async () => ({ version: '2.0.0', platform: 'darwin', isElectron: false }),
    onDownloadProgress: (cb) => {
      progressListeners.add(cb);
      return () => progressListeners.delete(cb);
    },
    onLibraryChanged: (cb) => {
      libraryListeners.add(cb);
      return () => libraryListeners.delete(cb);
    },
    onKoboStatusChanged: (cb) => {
      koboListeners.add(cb);
      return () => koboListeners.delete(cb);
    },
    onKoboProgressSynced: () => () => {},
  };
}

let cachedClient: DesktopAPI | null = null;

export function getDesktopApi(): DesktopAPI {
  if (window.desktopApi) {
    return window.desktopApi;
  }
  if (!cachedClient) {
    cachedClient = createBrowserPreviewApi();
  }
  return cachedClient;
}
