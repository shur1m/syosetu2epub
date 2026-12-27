import {
  AddNovelRequest,
  AppSettings,
  BookmeterAccountStatus,
  BookmeterBook,
  BookmeterSearchItem,
  BookmeterShelf,
  BookRecommendationItem,
  BookRecommendationRequest,
  ChapterContentView,
  ContinueDownloadRequest,
  CoverPalette,
  DesktopAPI,
  DiscoverNovelItem,
  DiscoverQuery,
  DownloadTaskProgress,
  ExportFormat,
  KoboBookEntry,
  KoboDevice,
  NovelRecord,
  SyosetuRecommendationRequest,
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
  const bookmeterListeners = new Set<() => void>();

  let settings: AppSettings = {
    language: 'en',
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
    bookmeterUserId: '1048291',
    bookmeterAutoSync: true,
  };

  let bookmeterSignedIn = true;
  let bookmeterBooks: BookmeterBook[] = [
    {
      bookId: '21401982',
      title: '成瀬は天下を取りにいく',
      author: '宮島未奈',
      pageCount: 208,
      url: 'https://bookmeter.com/books/21401982',
      shelf: 'read',
      readDate: now,
      review: '爽快で読後感が最高だった。続編も読みたい！',
      registrationsCount: 48200,
      reviewsCount: 16400,
      syncedAt: now,
      pushedToRemote: true,
    },
    {
      bookId: '19842105',
      title: 'プロジェクト・ヘイル・メアリー 上',
      author: 'アンディ・ウィアー',
      pageCount: 368,
      url: 'https://bookmeter.com/books/19842105',
      shelf: 'reading',
      registrationsCount: 29400,
      reviewsCount: 9800,
      syncedAt: now,
      pushedToRemote: true,
    },
    {
      bookId: '17543210',
      title: '三体',
      author: '劉慈欣',
      pageCount: 448,
      url: 'https://bookmeter.com/books/17543210',
      shelf: 'stacked',
      registrationsCount: 54100,
      reviewsCount: 18900,
      syncedAt: now,
      pushedToRemote: true,
    },
    {
      bookId: '22014833',
      title: '成瀬は信じた道をいく',
      author: '宮島未奈',
      pageCount: 216,
      url: 'https://bookmeter.com/books/22014833',
      shelf: 'wish',
      registrationsCount: 31500,
      reviewsCount: 11200,
      syncedAt: now,
      pushedToRemote: true,
    },
  ];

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
      readingStatus: 'stacked',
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
    clearNovelCache: async (code) => {
      const idx = novels.findIndex((n) => n.seriesCode === code);
      if (idx < 0) throw new Error('Not found');
      const cur = novels[idx];
      const cleared: NovelRecord = {
        ...cur,
        cachedChapters: 0,
        builtChapters: 0,
        chapters: cur.chapters.map((ch) => ({ ...ch, cached: false })),
        epubPath: undefined,
        kepubPath: undefined,
        lastDownloadedAt: undefined,
        lastBuiltAt: undefined,
        updatedAt: new Date().toISOString(),
      };
      novels[idx] = cleared;
      notifyLib();
      return cleared;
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
    discoverSearch: async (query: DiscoverQuery) => {
      const owned = new Set(novels.map((n) => n.seriesCode));
      const catalog: Omit<DiscoverNovelItem, 'alreadyInLibrary'>[] = [
        {
          seriesCode: 'n6316bn',
          sourceSite: 'ncode',
          url: 'https://ncode.syosetu.com/n6316bn/',
          title: '転生したらスライムだった件',
          author: '伏瀬',
          synopsis:
            '突然通り魔に刺されて死んでしまった三上悟。気がつくと異世界でスライムに転生していた！ユニークスキル『大賢者』と『捕食者』を手に、魔物たちの国を築いていく異世界ファンタジー。',
          genreCode: 201,
          bigGenreCode: 2,
          tags: ['異世界転生', 'ファンタジー', '建国', 'チート', '完結'],
          publicationStatus: 'completed',
          isShortStory: false,
          totalChapters: 304,
          charCount: 1620000,
          globalPoints: 1024000,
          bookmarks: 412000,
          reviews: 940,
          weeklyPoints: 28500,
          lastUpdatedAt: '2024-11-10 18:00:00',
        },
        {
          seriesCode: 'n9636x',
          sourceSite: 'ncode',
          url: 'https://ncode.syosetu.com/n9636x/',
          title: '薬屋のひとりごと',
          author: '日向夏',
          synopsis:
            '花街で薬師をしていた少女・猫猫（マオマオ）は、ある日人さらいに遭い後宮へ売られてしまう。毒と薬への異常な執着心と知識を武器に、後宮で起きる不可解な事件を次々と解き明かしていく。',
          genreCode: 304,
          bigGenreCode: 3,
          tags: ['ミステリー', '推理', '中華風', '後宮', '書籍化'],
          publicationStatus: 'ongoing',
          isShortStory: false,
          totalChapters: 418,
          charCount: 1480000,
          globalPoints: 892000,
          bookmarks: 365000,
          reviews: 820,
          weeklyPoints: 34200,
          lastUpdatedAt: '2026-12-20 20:00:00',
        },
        {
          seriesCode: 'n7975cr',
          sourceSite: 'ncode',
          url: 'https://ncode.syosetu.com/n7975cr/',
          title: '蜘蛛ですが、なにか？',
          author: '馬場翁',
          synopsis:
            '女子高生だったはずの「私」は突然ファンタジー世界の蜘蛛の魔物に転生してしまった。しかも生まれた場所は凶悪な魔物だらけの超危険ダンジョン！知恵とスキルを駆使して生き延びろ！',
          genreCode: 201,
          bigGenreCode: 2,
          tags: ['異世界転生', 'ダンジョン', '女主人公', 'モンスター転生', '完結'],
          publicationStatus: 'completed',
          isShortStory: false,
          totalChapters: 597,
          charCount: 1850000,
          globalPoints: 765000,
          bookmarks: 298000,
          reviews: 610,
          weeklyPoints: 19400,
          lastUpdatedAt: '2022-01-28 19:00:00',
        },
        {
          seriesCode: 'n1576cu',
          sourceSite: 'ncode',
          url: 'https://ncode.syosetu.com/n1576cu/',
          title: '悪役令嬢なのでラスボスを飼ってみました',
          author: '永瀬さらさ',
          synopsis:
            '婚約破棄の瞬間に前世の記憶を取り戻した公爵令嬢アイリーン。破滅ルートを回避するため、彼女は乙女ゲームのラスボスである魔王クロードにプロポーズすることを決意する！',
          genreCode: 101,
          bigGenreCode: 1,
          tags: ['異世界転生', '悪役令嬢', '婚約破棄', '恋愛', 'ハッピーエンド'],
          publicationStatus: 'completed',
          isShortStory: false,
          totalChapters: 148,
          charCount: 420000,
          globalPoints: 520000,
          bookmarks: 184000,
          reviews: 410,
          weeklyPoints: 16800,
          lastUpdatedAt: '2025-08-12 12:00:00',
        },
        {
          seriesCode: 'n2710db',
          sourceSite: 'ncode',
          url: 'https://ncode.syosetu.com/n2710db/',
          title: 'とんでもスキルで異世界放浪メシ',
          author: '江口連',
          synopsis:
            '異世界召喚に巻き込まれた平凡なサラリーマン・ムコーダ。彼の固有スキル『ネットスーパー』で取り寄せた現代の調味料と料理に惹かれ、伝説の魔獣フェルが従魔になってしまう。',
          genreCode: 201,
          bigGenreCode: 2,
          tags: ['異世界転移', 'グルメ', '料理', 'ほのぼの', 'チート'],
          publicationStatus: 'ongoing',
          isShortStory: false,
          totalChapters: 685,
          charCount: 2140000,
          globalPoints: 938000,
          bookmarks: 392000,
          reviews: 730,
          weeklyPoints: 41500,
          lastUpdatedAt: '2026-12-24 19:00:00',
        },
        {
          seriesCode: 'n3289ds',
          sourceSite: 'ncode',
          url: 'https://ncode.syosetu.com/n3289ds/',
          title: '異世界のんびり農家',
          author: '内藤騎之介',
          synopsis:
            '闘病の末に命を落とした青年は、神様から『万能農具』を授かり異世界の森で第二の人生を始める。畑を耕すうちに吸血鬼やエルフ、ドラゴンまで集まり、やがて賑やかな村になっていく。',
          genreCode: 201,
          bigGenreCode: 2,
          tags: ['異世界転移', 'スローライフ', '農業', '日常', 'ほのぼの'],
          publicationStatus: 'ongoing',
          isShortStory: false,
          totalChapters: 882,
          charCount: 2350000,
          globalPoints: 810000,
          bookmarks: 334000,
          reviews: 520,
          weeklyPoints: 31800,
          lastUpdatedAt: '2026-12-25 18:00:00',
        },
        {
          seriesCode: 'n8611bv',
          sourceSite: 'ncode',
          url: 'https://ncode.syosetu.com/n8611bv/',
          title: '痛いのは嫌なので防御力に極振りしたいと思います。',
          author: '夕蜜柑',
          synopsis:
            '友人に誘われてVRMMOを始めたメイプル。痛いのが嫌だという理由だけでステータスを防御力に全振りした結果、あらゆる攻撃を無効化する最凶の初心者プレイヤーが誕生した！',
          genreCode: 401,
          bigGenreCode: 4,
          tags: ['VRMMO', 'VRゲーム', '女主人公', 'コメディー', 'ほのぼの'],
          publicationStatus: 'ongoing',
          isShortStory: false,
          totalChapters: 520,
          charCount: 1520000,
          globalPoints: 742000,
          bookmarks: 289000,
          reviews: 560,
          weeklyPoints: 22900,
          lastUpdatedAt: '2026-12-18 17:00:00',
        },
        {
          seriesCode: 'n4830bu',
          sourceSite: 'ncode',
          url: 'https://ncode.syosetu.com/n4830bu/',
          title: '本好きの下剋上　～司書になるためには手段を選んでいられません～',
          author: '香月美夜',
          synopsis:
            '幼い頃から本が大好きな女子大生が異世界に転生。本が手に入らないなら自分で作ればいいと決意し、紙づくりから印刷技術まで切り拓くビブリア・ファンタジー。',
          genreCode: 201,
          bigGenreCode: 2,
          tags: ['ファンタジー', '異世界転生', '書籍化', '完結'],
          publicationStatus: 'completed',
          isShortStory: false,
          totalChapters: 677,
          charCount: 4450000,
          globalPoints: 1120000,
          bookmarks: 438000,
          reviews: 1240,
          weeklyPoints: 27400,
          lastUpdatedAt: '2017-03-12 12:00:00',
        },
      ];

      let list = catalog.map((item) => ({ ...item, alreadyInLibrary: owned.has(item.seriesCode) }));

      if (query.genres && query.genres.length > 0) {
        list = list.filter((i) => query.genres!.includes(i.genreCode));
      }
      if (query.novelType === 'er') {
        list = list.filter((i) => i.publicationStatus === 'completed');
      } else if (query.novelType === 'r') {
        list = list.filter((i) => i.publicationStatus === 'ongoing');
      } else if (query.novelType === 't') {
        list = list.filter((i) => i.isShortStory);
      }
      if (query.isTensei) {
        list = list.filter((i) => i.tags.some((t) => t.includes('転生')));
      }
      if (query.isTenni) {
        list = list.filter((i) => i.tags.some((t) => t.includes('転移')));
      }
      if (query.word?.trim()) {
        const w = query.word.trim().toLowerCase();
        list = list.filter((i) =>
          `${i.title} ${i.author} ${i.synopsis} ${i.tags.join(' ')}`.toLowerCase().includes(w)
        );
      }
      if (query.notword?.trim()) {
        const nw = query.notword.trim().toLowerCase();
        list = list.filter(
          (i) => !`${i.title} ${i.synopsis} ${i.tags.join(' ')}`.toLowerCase().includes(nw)
        );
      }
      if (query.minLength) {
        list = list.filter((i) => i.charCount >= query.minLength!);
      }
      if (query.maxLength) {
        list = list.filter((i) => i.charCount <= query.maxLength!);
      }

      const order = query.order || 'weeklypoint';
      list.sort((a, b) => {
        if (order === 'hyoka') return b.globalPoints - a.globalPoints;
        if (order === 'favnovelcnt') return b.bookmarks - a.bookmarks;
        if (order === 'reviewcnt') return b.reviews - a.reviews;
        if (order === 'lengthdesc') return b.charCount - a.charCount;
        if (order === 'lengthasc') return a.charCount - b.charCount;
        if (order === 'new') return b.lastUpdatedAt.localeCompare(a.lastUpdatedAt);
        return (b.weeklyPoints || 0) - (a.weeklyPoints || 0);
      });

      return {
        totalCount: list.length,
        page: query.page || 1,
        limit: query.limit || 24,
        items: list,
      };
    },
    getPersonalizedRecommendations: async (
      reqOrSite: 'ncode' | 'novel18' | SyosetuRecommendationRequest = 'ncode'
    ) => {
      const req: SyosetuRecommendationRequest =
        typeof reqOrSite === 'string' ? { site: reqOrSite } : reqOrSite || {};
      const site = req.site === 'novel18' ? 'novel18' : 'ncode';
      const owned = new Set(novels.map((n) => n.seriesCode));
      const excluded = new Set([...(req.excludeCodes || []), ...(req.dismissedCodes || [])]);
      const base = await createBrowserPreviewApi().discoverSearch({
        site,
        order: 'weeklypoint',
        limit: 20,
      });
      const items = base.items
        .filter((i) => !owned.has(i.seriesCode) && !excluded.has(i.seriesCode))
        .map((i, idx) => ({
          ...i,
          reason:
            idx % 2 === 0 ? '好みのタグ「ファンタジー」に一致' : '完結済みの高評価名作',
          reasonKind: (idx % 2 === 0 ? 'tag' : 'completed_gem') as 'tag' | 'completed_gem',
        }));
      return {
        basedOnTags: ['ファンタジー', '異世界転生', 'VRMMO'],
        basedOnGenres: site === 'novel18' ? [] : [201, 401],
        basedOnAuthors: ['蒼井ミコト'],
        mode: req.mode || 'mix',
        page: req.page || 1,
        hasMore: false,
        items: items.slice(0, req.limit || 12),
      };
    },
    getBookRecommendations: async (req: BookRecommendationRequest = {}) => {
      const mockItems: BookRecommendationItem[] = [
        {
          id: 'bm:21988102',
          bookId: '21988102',
          title: 'カフネ',
          author: '阿部暁子',
          publisher: '講談社',
          pageCount: 288,
          url: 'https://bookmeter.com/books/21988102',
          registrationsCount: 27800,
          reviewsCount: 9500,
          sourceId: 'hontai',
          sourceLabel: '本屋大賞',
          awardBadge: '本屋大賞 2025年 大賞',
          reason: '全国の書店員が選んだ注目作',
        },
        {
          id: 'bm:20714511',
          bookId: '20714511',
          title: '方舟',
          author: '夕木春央',
          publisher: '講談社',
          pageCount: 304,
          url: 'https://bookmeter.com/books/20714511',
          registrationsCount: 38900,
          reviewsCount: 14100,
          sourceId: 'wiki_mystery',
          sourceLabel: 'このミス',
          awardBadge: 'このミス 2023',
          reason: 'このミステリーがすごい！注目作',
        },
        {
          id: 'bm:18502911',
          bookId: '18502911',
          title: 'コンビニ人間',
          author: '村田沙耶香',
          publisher: '文藝春秋',
          pageCount: 162,
          url: 'https://bookmeter.com/books/18502911',
          registrationsCount: 92400,
          reviewsCount: 28700,
          sourceId: 'akutagawa',
          sourceLabel: '芥川賞',
          awardBadge: '第155回 芥川賞',
          reason: '純文学の登竜門・芥川賞受賞作',
        },
        {
          id: 'bm:20987412',
          bookId: '20987412',
          title: '変な家',
          author: '雨穴',
          publisher: '飛鳥新社',
          pageCount: 240,
          url: 'https://bookmeter.com/books/20987412',
          registrationsCount: 64200,
          reviewsCount: 21300,
          sourceId: 'tohan',
          sourceLabel: 'トーハン',
          awardBadge: 'トーハン 週間ベストセラー',
          reason: '日本の書店で今売れている話題作',
        },
      ];
      const excluded = new Set([...(req.excludeIds || []), ...(req.dismissedIds || [])]);
      const items = mockItems
        .filter((i) => !excluded.has(i.id))
        .map((i) => ({
          ...i,
          currentShelf: i.bookId
            ? bookmeterBooks.find((b) => b.bookId === i.bookId)?.shelf
            : undefined,
        }));
      return {
        category: req.category || 'mix',
        page: req.page || 1,
        hasMore: false,
        basedOnAuthors: ['宮島未奈', 'アンディ・ウィアー'],
        activeSources: ['本屋大賞', 'このミス', '芥川賞', 'トーハン'],
        items,
      };
    },
    resolveBookmeterBook: async (title: string, author?: string) => ({
      bookId: String(Math.abs(title.length * 100003 + (author?.length || 1) * 97)),
      title,
      author: author || '不明',
      url: `https://bookmeter.com/search?keyword=${encodeURIComponent(title)}`,
    }),
    getBookmeterStatus: async (): Promise<BookmeterAccountStatus> => {
      const counts: Record<BookmeterShelf, number> = { read: 0, reading: 0, stacked: 0, wish: 0 };
      for (const b of bookmeterBooks) counts[b.shelf] += 1;
      return {
        userId: settings.bookmeterUserId,
        userName: settings.bookmeterUserId ? '読書好きユーザー' : undefined,
        isSignedIn: bookmeterSignedIn,
        autoSync: settings.bookmeterAutoSync,
        lastSyncedAt: now,
        counts,
      };
    },
    getBookmeterBooks: async () => [...bookmeterBooks],
    syncBookmeter: async (userId?: string) => {
      if (userId) settings = { ...settings, bookmeterUserId: userId.replace(/^.*users\//, '').replace(/\D.*/, '') };
      const counts: Record<BookmeterShelf, number> = { read: 0, reading: 0, stacked: 0, wish: 0 };
      for (const b of bookmeterBooks) counts[b.shelf] += 1;
      bookmeterListeners.forEach((cb) => cb());
      return {
        status: {
          userId: settings.bookmeterUserId,
          userName: '読書好きユーザー',
          isSignedIn: bookmeterSignedIn,
          autoSync: settings.bookmeterAutoSync,
          lastSyncedAt: new Date().toISOString(),
          counts,
        },
        totalSynced: bookmeterBooks.length,
        counts,
      };
    },
    signInBookmeter: async () => {
      bookmeterSignedIn = true;
      if (!settings.bookmeterUserId) settings = { ...settings, bookmeterUserId: '1048291' };
      const counts: Record<BookmeterShelf, number> = { read: 0, reading: 0, stacked: 0, wish: 0 };
      for (const b of bookmeterBooks) counts[b.shelf] += 1;
      bookmeterListeners.forEach((cb) => cb());
      return {
        userId: settings.bookmeterUserId,
        userName: '読書好きユーザー',
        isSignedIn: true,
        autoSync: settings.bookmeterAutoSync,
        lastSyncedAt: new Date().toISOString(),
        counts,
      };
    },
    signOutBookmeter: async () => {
      bookmeterSignedIn = false;
      const counts: Record<BookmeterShelf, number> = { read: 0, reading: 0, stacked: 0, wish: 0 };
      for (const b of bookmeterBooks) counts[b.shelf] += 1;
      bookmeterListeners.forEach((cb) => cb());
      return {
        userId: settings.bookmeterUserId,
        userName: '読書好きユーザー',
        isSignedIn: false,
        autoSync: settings.bookmeterAutoSync,
        lastSyncedAt: now,
        counts,
      };
    },
    searchBookmeter: async (keyword: string, page = 1) => {
      const bmCatalog: BookmeterSearchItem[] = [
        {
          bookId: '21401982',
          title: '成瀬は天下を取りにいく',
          author: '宮島未奈',
          pageCount: 208,
          url: 'https://bookmeter.com/books/21401982',
          registrationsCount: 48200,
          reviewsCount: 16400,
        },
        {
          bookId: '22014833',
          title: '成瀬は信じた道をいく',
          author: '宮島未奈',
          pageCount: 216,
          url: 'https://bookmeter.com/books/22014833',
          registrationsCount: 31500,
          reviewsCount: 11200,
        },
        {
          bookId: '20714511',
          title: '方舟',
          author: '夕木春央',
          pageCount: 304,
          url: 'https://bookmeter.com/books/20714511',
          registrationsCount: 38900,
          reviewsCount: 14100,
        },
        {
          bookId: '21988102',
          title: 'カフネ',
          author: '阿部暁子',
          pageCount: 288,
          url: 'https://bookmeter.com/books/21988102',
          registrationsCount: 27800,
          reviewsCount: 9500,
        },
        {
          bookId: '18502911',
          title: 'コンビニ人間',
          author: '村田沙耶香',
          pageCount: 162,
          url: 'https://bookmeter.com/books/18502911',
          registrationsCount: 92400,
          reviewsCount: 28700,
        },
        {
          bookId: '20987412',
          title: '変な家',
          author: '雨穴',
          pageCount: 240,
          url: 'https://bookmeter.com/books/20987412',
          registrationsCount: 64200,
          reviewsCount: 21300,
        },
      ];
      const q = keyword.trim().toLowerCase();
      const filtered = q
        ? bmCatalog.filter((b) => `${b.title} ${b.author}`.toLowerCase().includes(q))
        : bmCatalog;
      return {
        query: keyword,
        page,
        items: filtered.map((item) => ({
          ...item,
          currentShelf: bookmeterBooks.find((b) => b.bookId === item.bookId)?.shelf,
        })),
      };
    },
    getBookmeterRecommendations: async () => {
      const bmRecs: BookmeterSearchItem[] = [
        {
          bookId: '20714511',
          title: '方舟',
          author: '夕木春央',
          pageCount: 304,
          url: 'https://bookmeter.com/books/20714511',
          registrationsCount: 38900,
          reviewsCount: 14100,
        },
        {
          bookId: '21988102',
          title: 'カフネ',
          author: '阿部暁子',
          pageCount: 288,
          url: 'https://bookmeter.com/books/21988102',
          registrationsCount: 27800,
          reviewsCount: 9500,
        },
        {
          bookId: '18502911',
          title: 'コンビニ人間',
          author: '村田沙耶香',
          pageCount: 162,
          url: 'https://bookmeter.com/books/18502911',
          registrationsCount: 92400,
          reviewsCount: 28700,
        },
        {
          bookId: '20987412',
          title: '変な家',
          author: '雨穴',
          pageCount: 240,
          url: 'https://bookmeter.com/books/20987412',
          registrationsCount: 64200,
          reviewsCount: 21300,
        },
      ];
      return {
        basedOnAuthors: ['宮島未奈', 'アンディ・ウィアー'],
        items: bmRecs.map((item) => ({
          ...item,
          currentShelf: bookmeterBooks.find((b) => b.bookId === item.bookId)?.shelf,
        })),
      };
    },
    setBookmeterBookShelf: async (book, shelf, review) => {
      const updated: BookmeterBook = {
        bookId: book.bookId,
        title: book.title,
        author: book.author,
        coverUrl: book.coverUrl,
        pageCount: book.pageCount,
        url: book.url,
        shelf,
        review: review !== undefined ? review : 'review' in book ? book.review : undefined,
        readDate: shelf === 'read' ? new Date().toISOString() : undefined,
        registrationsCount: book.registrationsCount,
        reviewsCount: book.reviewsCount,
        syncedAt: new Date().toISOString(),
        pushedToRemote: bookmeterSignedIn,
      };
      bookmeterBooks = [updated, ...bookmeterBooks.filter((b) => b.bookId !== book.bookId)];
      bookmeterListeners.forEach((cb) => cb());
      return {
        book: updated,
        syncedToRemote: bookmeterSignedIn,
        message: bookmeterSignedIn
          ? 'Synced to your Bookmeter account.'
          : 'Saved locally. Sign in to Bookmeter to push updates.',
      };
    },
    removeBookmeterBook: async (bookId) => {
      bookmeterBooks = bookmeterBooks.filter((b) => b.bookId !== bookId);
      bookmeterListeners.forEach((cb) => cb());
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
    exportLibraryBackup: async () => ({ outputPath: '/Documents/syosetu2epub-library.json' }),
    importLibraryBackup: async () => ({
      importedNovels: 0,
      updatedNovels: 0,
      importedBookmeter: 0,
      updatedBookmeter: 0,
    }),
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
    onBookmeterChanged: (cb) => {
      bookmeterListeners.add(cb);
      return () => bookmeterListeners.delete(cb);
    },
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
