import {
  DiscoverNovelItem,
  DiscoverQuery,
  DiscoverSearchResult,
  PersonalizedRecommendationResult,
  PublicationStatus,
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
    const ownedCodes = new Set(this.store.listNovels().map((n) => n.seriesCode.toLowerCase()));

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
    site: 'ncode' | 'novel18' = 'ncode'
  ): Promise<PersonalizedRecommendationResult> {
    const targetSite: 'ncode' | 'novel18' = site === 'novel18' ? 'novel18' : 'ncode';
    const library = this.store.listNovels();
    const ownedCodes = new Set(library.map((n) => n.seriesCode.toLowerCase()));

    // Prefer novels matching the requested site when inferring taste; fall back to full library if none
    const siteLibrary = library.filter((n) => n.sourceSite === targetSite);
    const tasteSource = siteLibrary.length > 0 ? siteLibrary : library;

    // Score tags and inferred genres from user's favorite / active / completed books
    const tagWeights = new Map<string, number>();
    const genreWeights = new Map<number, number>();

    const ignoredGenericTags = new Set(['完結', '書籍化', 'R15', 'R18', '残酷な描写あり']);

    for (const novel of tasteSource) {
      if (novel.readingStatus === 'dropped') continue;
      let weight = 1;
      if (novel.rating && novel.rating >= 4) weight += novel.rating - 2;
      if (novel.readingStatus === 'completed') weight += 2;
      if (novel.readingStatus === 'reading') weight += 1.5;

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

    const basedOnTags = Array.from(tagWeights.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .map(([tag]) => tag);

    const basedOnGenres =
      targetSite === 'ncode'
        ? Array.from(genreWeights.entries())
            .sort((a, b) => b[1] - a[1])
            .slice(0, 2)
            .map(([g]) => g)
        : [];

    // Query API tailored to user taste (or popular monthly picks if library is fresh)
    let candidates: DiscoverNovelItem[] = [];
    if (basedOnGenres.length > 0 || basedOnTags.length > 0) {
      const useTagQuery = targetSite === 'novel18' || basedOnGenres.length === 0;
      const res = await this.search({
        site: targetSite,
        genres: targetSite === 'ncode' && basedOnGenres.length > 0 ? basedOnGenres : undefined,
        word: useTagQuery && basedOnTags.length > 0 ? basedOnTags[0] : undefined,
        tagsOnly: useTagQuery && basedOnTags.length > 0,
        order: 'monthlypoint',
        limit: 20,
      });
      candidates = res.items.filter((item) => !ownedCodes.has(item.seriesCode));
    }

    // Fallback to top weekly rankings if tailored query had too few unread items
    if (candidates.length < 6) {
      const fallback = await this.search({
        site: targetSite,
        order: 'weeklypoint',
        limit: 16,
      });
      const existing = new Set(candidates.map((c) => c.seriesCode));
      for (const item of fallback.items) {
        if (!ownedCodes.has(item.seriesCode) && !existing.has(item.seriesCode)) {
          candidates.push(item);
          existing.add(item.seriesCode);
        }
      }
    }

    return {
      basedOnTags,
      basedOnGenres,
      items: candidates.slice(0, 12),
    };
  }
}
