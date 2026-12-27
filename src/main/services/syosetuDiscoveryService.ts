import {
  DiscoverNovelItem,
  DiscoverOrder,
  DiscoverQuery,
  DiscoverSearchResult,
  PersonalizedRecommendationResult,
  PublicationStatus,
  SyosetuRecommendationMode,
  SyosetuRecommendationRequest,
} from '../../shared/types';
import { LibraryStore } from './libraryStore';
import { FetchImpl } from './syosetuClient';

const NCODE_API_BASE = 'https://api.syosetu.com/novelapi/api/';
const NOVEL18_API_BASE = 'https://api.syosetu.com/novel18api/api/';
const CACHE_TTL_MS = 5 * 60 * 1000;

interface RawSyosetuApiEntry {
  allcount?: number;
  title?: string;
  ncode?: string;
  writer?: string;
  story?: string;
  biggenre?: number;
  genre?: number;
  nocgenre?: number;
  keyword?: string;
  novel_type?: number; // 1 = serial, 2 = short story
  end?: number; // 0 = completed, 1 = ongoing
  general_all_no?: number;
  length?: number;
  global_point?: number;
  fav_novel_cnt?: number;
  review_cnt?: number;
  daily_point?: number;
  weekly_point?: number;
  monthly_point?: number;
  general_lastup?: string;
}

const TAG_TO_GENRE_HINTS: Array<{ match: RegExp; genre: number }> = [
  { match: /異世界恋愛|悪役令嬢|婚約破棄|溺愛/i, genre: 101 },
  { match: /恋愛|ラブコメ|青春/i, genre: 102 },
  { match: /ハイファンタジー|異世界|転生|転移|魔法|ファンタジー|ダンジョン|チート/i, genre: 201 },
  { match: /ローファンタジー|現代ファンタジー|現代ダンジョン/i, genre: 202 },
  { match: /VRMMO|VRゲーム|ゲーム/i, genre: 401 },
  { match: /SF|宇宙|ロボット|空想科学/i, genre: 403 },
  { match: /推理|ミステリー|探偵/i, genre: 304 },
  { match: /ホラー|怪談|オカルト/i, genre: 305 },
  { match: /歴史|戦国|三国志/i, genre: 303 },
  { match: /アクション|バトル/i, genre: 306 },
  { match: /コメディー|コメディ|ギャグ/i, genre: 307 },
];

export function buildSyosetuApiUrl(query: DiscoverQuery): string {
  const site = query.site === 'novel18' ? 'novel18' : 'ncode';
  const base = site === 'novel18' ? NOVEL18_API_BASE : NCODE_API_BASE;
  const params = new URLSearchParams();

  params.set('out', 'json');
  const limit = Math.max(1, Math.min(50, query.limit ?? 24));
  const page = Math.max(1, query.page ?? 1);
  const start = Math.min(2000, (page - 1) * limit + 1);

  params.set('lim', String(limit));
  params.set('st', String(start));
  params.set('order', query.order || 'weeklypoint');

  // Request only needed fields for fast, lightweight JSON responses
  if (site === 'novel18') {
    params.set('of', 't-n-w-s-ng-k-nt-e-ga-l-gp-f-r-gl-dp-wp-mp');
  } else {
    params.set('of', 't-n-w-s-bg-g-k-nt-e-ga-l-gp-f-r-gl-dp-wp-mp');
  }

  if (query.word && query.word.trim()) {
    params.set('word', query.word.trim());
    if (query.tagsOnly) {
      params.set('keyword', '1');
    }
  }

  if (query.notword && query.notword.trim()) {
    params.set('notword', query.notword.trim());
  }

  if (site === 'ncode' && query.genres && query.genres.length > 0) {
    params.set('genre', query.genres.join('-'));
  } else if (site === 'novel18' && query.nocGenres && query.nocGenres.length > 0) {
    params.set('nocgenre', query.nocGenres.join('-'));
  }

  if (query.novelType) {
    params.set('type', query.novelType);
  }

  if (query.minLength && query.minLength > 0) {
    params.set('minlen', String(query.minLength));
  }
  if (query.maxLength && query.maxLength > 0) {
    params.set('maxlen', String(query.maxLength));
  }

  if (query.isTensei) {
    params.set('istensei', '1');
  }
  if (query.isTenni) {
    params.set('istenni', '1');
  }
  if (query.excludeGore) {
    params.set('notzankoku', '1');
  }

  return `${base}?${params.toString()}`;
}

export function mapRawEntryToDiscoverItem(
  raw: RawSyosetuApiEntry,
  site: 'ncode' | 'novel18',
  ownedCodes: Set<string>
): DiscoverNovelItem {
  const seriesCode = String(raw.ncode || '').toLowerCase();
  const isShortStory = raw.novel_type === 2;
  let publicationStatus: PublicationStatus = 'unknown';
  if (isShortStory) {
    publicationStatus = 'short_story';
  } else if (raw.end === 0) {
    publicationStatus = 'completed';
  } else if (raw.end === 1) {
    publicationStatus = 'ongoing';
  }

  const tags = String(raw.keyword || '')
    .split(/[\s\u3000]+/)
    .map((t) => t.trim())
    .filter(Boolean);

  return {
    seriesCode,
    sourceSite: site,
    url: `https://${site}.syosetu.com/${seriesCode}/`,
    title: String(raw.title || seriesCode),
    author: String(raw.writer || ''),
    synopsis: String(raw.story || '').trim(),
    genreCode: Number(site === 'novel18' ? raw.nocgenre || 0 : raw.genre || 0),
    bigGenreCode: Number(raw.biggenre || 0),
    tags,
    publicationStatus,
    isShortStory,
    totalChapters: Math.max(1, Number(raw.general_all_no || 1)),
    charCount: Number(raw.length || 0),
    globalPoints: Number(raw.global_point || 0),
    bookmarks: Number(raw.fav_novel_cnt || 0),
    reviews: Number(raw.review_cnt || 0),
    dailyPoints: raw.daily_point !== undefined ? Number(raw.daily_point) : undefined,
    weeklyPoints: raw.weekly_point !== undefined ? Number(raw.weekly_point) : undefined,
    monthlyPoints: raw.monthly_point !== undefined ? Number(raw.monthly_point) : undefined,
    lastUpdatedAt: String(raw.general_lastup || ''),
    alreadyInLibrary: ownedCodes.has(seriesCode),
  };
}

export class SyosetuDiscoveryService {
  private store: LibraryStore;
  private fetchImpl: FetchImpl;
  private cache = new Map<string, { expiresAt: number; payload: RawSyosetuApiEntry[] }>();

  constructor(store: LibraryStore, options?: { fetchImpl?: FetchImpl }) {
    this.store = store;
    this.fetchImpl = options?.fetchImpl || ((url, init) => fetch(url, init));
  }

  private async fetchRawApi(url: string): Promise<RawSyosetuApiEntry[]> {
    const now = Date.now();
    const cached = this.cache.get(url);
    if (cached && cached.expiresAt > now) {
      return cached.payload;
    }

    const res = await this.fetchImpl(url, {
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36',
        Accept: 'application/json',
      },
    });

    if (!res.ok) {
      throw new Error(`Syosetu API returned HTTP ${res.status}`);
    }

    const data = (await res.json()) as RawSyosetuApiEntry[];
    if (!Array.isArray(data) || data.length === 0) {
      return [{ allcount: 0 }];
    }

    // Simple bounded cache (max 40 queries)
    if (this.cache.size > 40) {
      const oldestKey = this.cache.keys().next().value;
      if (oldestKey) this.cache.delete(oldestKey);
    }
    this.cache.set(url, { expiresAt: now + CACHE_TTL_MS, payload: data });
    return data;
  }

  public async search(query: DiscoverQuery): Promise<DiscoverSearchResult> {
    const site = query.site === 'novel18' ? 'novel18' : 'ncode';
    const limit = Math.max(1, Math.min(50, query.limit ?? 24));
    const page = Math.max(1, query.page ?? 1);
    const url = buildSyosetuApiUrl({ ...query, site, limit, page });

    const data = await this.fetchRawApi(url);
    const totalCount = Number(data[0]?.allcount || 0);
    const ownedCodes = new Set(this.store.listNovelSummaries().map((n) => n.seriesCode.toLowerCase()));

    const items = data
      .slice(1)
      .filter((entry) => Boolean(entry.ncode))
      .map((entry) => mapRawEntryToDiscoverItem(entry, site, ownedCodes));

    return {
      totalCount,
      page,
      limit,
      items,
    };
  }

  public async getPersonalizedRecommendations(
    reqOrSite: 'ncode' | 'novel18' | SyosetuRecommendationRequest = 'ncode'
  ): Promise<PersonalizedRecommendationResult> {
    const req: SyosetuRecommendationRequest =
      typeof reqOrSite === 'string' ? { site: reqOrSite } : reqOrSite || {};

    const targetSite: 'ncode' | 'novel18' = req.site === 'novel18' ? 'novel18' : 'ncode';
    const mode: SyosetuRecommendationMode = req.mode || 'mix';
    const page = Math.max(1, req.page ?? 1);
    const limit = Math.max(6, Math.min(24, req.limit ?? 12));
    const seed = Math.max(0, req.seed ?? 0);

    const library = this.store.listNovelSummaries();
    const ownedCodes = new Set(library.map((n) => n.seriesCode.toLowerCase()));
    const excludedCodes = new Set([
      ...(req.excludeCodes || []).map((c) => c.toLowerCase()),
      ...(req.dismissedCodes || []).map((c) => c.toLowerCase()),
    ]);

    // Prefer novels matching the requested site when inferring taste; fall back to full library if none
    const siteLibrary = library.filter((n) => n.sourceSite === targetSite);
    const tasteSource = siteLibrary.length > 0 ? siteLibrary : library;

    // Score tags, inferred genres, and authors from user's favorite / active / completed books
    const tagWeights = new Map<string, number>();
    const genreWeights = new Map<number, number>();
    const authorWeights = new Map<string, number>();

    const ignoredGenericTags = new Set([
      '完結',
      '書籍化',
      'R15',
      'R18',
      '残酷な描写あり',
      '残酷な描写',
      'ボーイズラブ',
      'ガールズラブ',
    ]);

    for (const novel of tasteSource) {
      if (novel.readingStatus === 'dropped') continue;
      let weight = 1;
      if (novel.rating && novel.rating >= 4) weight += novel.rating - 2;
      if (novel.readingStatus === 'completed') weight += 2;
      if (novel.readingStatus === 'reading') weight += 1.5;

      const author = (novel.author || '').trim();
      if (author && author !== '不明') {
        authorWeights.set(author, (authorWeights.get(author) || 0) + weight);
      }

      for (const tag of novel.tags) {
        const cleaned = tag.trim();
        if (!cleaned || ignoredGenericTags.has(cleaned)) continue;
        tagWeights.set(cleaned, (tagWeights.get(cleaned) || 0) + weight);
        if (targetSite === 'ncode') {
          for (const hint of TAG_TO_GENRE_HINTS) {
            if (hint.match.test(cleaned)) {
              genreWeights.set(hint.genre, (genreWeights.get(hint.genre) || 0) + weight);
            }
          }
        }
      }
    }

    const allTags = Array.from(tagWeights.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 12)
      .map(([tag]) => tag);

    const allGenres =
      targetSite === 'ncode'
        ? Array.from(genreWeights.entries())
            .sort((a, b) => b[1] - a[1])
            .slice(0, 4)
            .map(([g]) => g)
        : [];

    const allAuthors = Array.from(authorWeights.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 8)
      .map(([a]) => a);

    const basedOnTags = allTags.slice(0, 3);
    const basedOnGenres = allGenres.slice(0, 2);
    const basedOnAuthors = allAuthors.slice(0, 3);

    // Deterministic rotation helpers so each seed/page explores fresh pockets of Syosetu
    const pickTag = (offset: number): string | undefined =>
      allTags.length > 0 ? allTags[(seed + page - 1 + offset) % allTags.length] : undefined;
    const pickGenres = (offset: number): number[] | undefined => {
      if (targetSite !== 'ncode' || allGenres.length === 0) return undefined;
      const g1 = allGenres[(seed + offset) % allGenres.length];
      if (allGenres.length === 1) return [g1];
      const g2 = allGenres[(seed + offset + 1) % allGenres.length];
      return g1 === g2 ? [g1] : [g1, g2];
    };
    const pickAuthor = (offset: number): string | undefined =>
      allAuthors.length > 0 ? allAuthors[(seed + page - 1 + offset) % allAuthors.length] : undefined;

    const apiPage = page + (seed % 3);
    const sortCycleForYou: DiscoverOrder[] = ['monthlypoint', 'hyoka', 'favnovelcnt', 'quarterpoint'];
    const sortCycleGems: DiscoverOrder[] = ['hyoka', 'reviewcnt', 'yearlypoint', 'favnovelcnt'];
    const sortCycleRising: DiscoverOrder[] = ['dailypoint', 'weeklypoint', 'monthlypoint'];

    const runBucket = async (
      query: DiscoverQuery,
      reason: string,
      reasonKind: NonNullable<DiscoverNovelItem['reasonKind']>,
      filterFn?: (item: DiscoverNovelItem) => boolean
    ): Promise<DiscoverNovelItem[]> => {
      try {
        const res = await this.search({ ...query, site: targetSite });
        return res.items
          .filter((item) => !ownedCodes.has(item.seriesCode) && !excludedCodes.has(item.seriesCode))
          .filter((item) => (filterFn ? filterFn(item) : true))
          .map((item) => ({ ...item, reason, reasonKind }));
      } catch {
        return [];
      }
    };

    const bucketPromises: Array<Promise<DiscoverNovelItem[]>> = [];

    if (mode === 'for_you') {
      const tag1 = pickTag(0);
      const tag2 = pickTag(2);
      const genres = pickGenres(0);
      const order1 = sortCycleForYou[seed % sortCycleForYou.length];
      const order2 = sortCycleForYou[(seed + 1) % sortCycleForYou.length];

      if (tag1) {
        bucketPromises.push(
          runBucket(
            { word: tag1, tagsOnly: true, order: order1, page: apiPage, limit: 16 },
            `好みのタグ「${tag1}」に一致`,
            'tag'
          )
        );
      }
      if (genres && genres.length > 0) {
        bucketPromises.push(
          runBucket(
            { genres, order: order2, page: apiPage, limit: 16 },
            'よく読むジャンルのおすすめ',
            'genre'
          )
        );
      }
      if (tag2 && tag2 !== tag1) {
        bucketPromises.push(
          runBucket(
            { word: tag2, tagsOnly: true, order: 'hyoka', page: page, limit: 14 },
            `好みのタグ「${tag2}」の高評価作`,
            'tag'
          )
        );
      }
    } else if (mode === 'completed_gems') {
      const genres = pickGenres(0);
      const order1 = sortCycleGems[seed % sortCycleGems.length];
      const order2 = sortCycleGems[(seed + 2) % sortCycleGems.length];
      bucketPromises.push(
        runBucket(
          {
            genres,
            novelType: 'er',
            order: order1,
            page: apiPage,
            limit: 18,
          },
          '完結済みの高評価名作',
          'completed_gem'
        )
      );
      bucketPromises.push(
        runBucket(
          {
            novelType: 'er',
            order: order2,
            page: apiPage,
            limit: 14,
          },
          '一気読みできる完結作',
          'completed_gem'
        )
      );
    } else if (mode === 'rising') {
      const genres = pickGenres(0);
      const order1 = sortCycleRising[seed % sortCycleRising.length];
      const order2 = sortCycleRising[(seed + 1) % sortCycleRising.length];
      if (genres && genres.length > 0) {
        bucketPromises.push(
          runBucket(
            { genres, order: order1, page: apiPage, limit: 16 },
            '好みのジャンルで急上昇中',
            'rising'
          )
        );
      }
      bucketPromises.push(
        runBucket(
          { order: order2, page: apiPage, limit: 18 },
          '今トレンドの注目作',
          'rising'
        )
      );
    } else if (mode === 'same_author') {
      const authorsToQuery = allAuthors.slice(0, 4);
      for (const author of authorsToQuery) {
        bucketPromises.push(
          runBucket(
            { word: author, order: 'hyoka', page, limit: 12 },
            `「${author}」先生の別作品`,
            'author',
            (item) => item.author.includes(author) || author.includes(item.author)
          )
        );
      }
    } else if (mode === 'long_reads') {
      const genres = pickGenres(0);
      const order = sortCycleGems[seed % sortCycleGems.length];
      bucketPromises.push(
        runBucket(
          { genres, minLength: 300000, order, page: apiPage, limit: 18 },
          'じっくり読める30万字以上の長編',
          'long'
        )
      );
      bucketPromises.push(
        runBucket(
          { minLength: 500000, order: 'favnovelcnt', page: apiPage, limit: 14 },
          '読み応え抜群の大作',
          'long'
        )
      );
    } else if (mode === 'short_stories') {
      const genres = pickGenres(0);
      const order = sortCycleForYou[seed % sortCycleForYou.length];
      bucketPromises.push(
        runBucket(
          { genres, novelType: 't', order, page: apiPage, limit: 18 },
          'サクッと読める人気短編',
          'short'
        )
      );
      bucketPromises.push(
        runBucket(
          { novelType: 't', order: 'hyoka', page: apiPage, limit: 14 },
          '高評価の短編作品',
          'short'
        )
      );
    } else {
      // 'mix' — balanced blend of taste, completed gems, rising, and same-author
      const tag1 = pickTag(0);
      const genres = pickGenres(0);
      const author1 = pickAuthor(0);
      const tasteOrder = sortCycleForYou[seed % sortCycleForYou.length];
      const gemOrder = sortCycleGems[seed % sortCycleGems.length];
      const risingOrder = sortCycleRising[seed % sortCycleRising.length];

      if (genres && genres.length > 0) {
        bucketPromises.push(
          runBucket(
            { genres, order: tasteOrder, page: apiPage, limit: 14 },
            'よく読むジャンルのおすすめ',
            'genre'
          )
        );
      } else if (tag1) {
        bucketPromises.push(
          runBucket(
            { word: tag1, tagsOnly: true, order: tasteOrder, page: apiPage, limit: 14 },
            `好みのタグ「${tag1}」に一致`,
            'tag'
          )
        );
      }

      if (tag1 && genres && genres.length > 0) {
        bucketPromises.push(
          runBucket(
            { word: tag1, tagsOnly: true, order: 'hyoka', page: apiPage, limit: 10 },
            `好みのタグ「${tag1}」に一致`,
            'tag'
          )
        );
      }

      bucketPromises.push(
        runBucket(
          { genres, novelType: 'er', order: gemOrder, page: apiPage, limit: 10 },
          '完結済みの高評価作',
          'completed_gem'
        )
      );

      bucketPromises.push(
        runBucket(
          { order: risingOrder, page: apiPage, limit: 10 },
          '今週の注目トレンド',
          'rising'
        )
      );

      if (author1 && page === 1) {
        bucketPromises.push(
          runBucket(
            { word: author1, order: 'hyoka', page: 1, limit: 8 },
            `「${author1}」先生の別作品`,
            'author',
            (item) => item.author.includes(author1) || author1.includes(item.author)
          )
        );
      }
    }

    const buckets = await Promise.all(bucketPromises);

    // Interleave across buckets for diversity
    const candidates: DiscoverNovelItem[] = [];
    const seen = new Set<string>();
    const maxLen = buckets.reduce((max, b) => Math.max(max, b.length), 0);

    for (let i = 0; i < maxLen; i++) {
      for (const bucket of buckets) {
        if (i < bucket.length) {
          const item = bucket[i];
          if (!seen.has(item.seriesCode)) {
            seen.add(item.seriesCode);
            candidates.push(item);
          }
        }
      }
    }

    // Fallback to top weekly rankings if tailored queries had too few unread items
    if (candidates.length < limit) {
      const fallback = await runBucket(
        {
          order: seed % 2 === 0 ? 'weeklypoint' : 'monthlypoint',
          page: apiPage,
          limit: 20,
        },
        'なろう人気ランキング',
        'popular'
      );
      for (const item of fallback) {
        if (!seen.has(item.seriesCode)) {
          seen.add(item.seriesCode);
          candidates.push(item);
        }
      }
    }

    const items = candidates.slice(0, limit);
    const hasMore = items.length >= Math.min(6, limit) && apiPage < 40;

    return {
      basedOnTags,
      basedOnGenres,
      basedOnAuthors,
      mode,
      page,
      hasMore,
      items,
    };
  }
}
