import type * as cheerio from 'cheerio';
import {
  BookRecommendationCategory,
  BookRecommendationFeedResult,
  BookRecommendationItem,
  BookRecommendationRequest,
  BookRecommendationSourceId,
  BookmeterSearchItem,
} from '../../shared/types';
import { BookmeterService } from './bookmeterService';
import { getCheerio } from './lazyDeps';
import { FetchImpl } from './syosetuClient';

const DEFAULT_USER_AGENT =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36';

const SOURCE_CACHE_TTL_MS = 30 * 60 * 1000;
const RESOLVE_CACHE_TTL_MS = 60 * 60 * 1000;

const NON_BOOK_TITLE_PATTERN =
  /年賀状|家計ノート|家計簿|カレンダー|手帳|ダイアリー|シール|付録|公式ファンブック|完全攻略|パーフェクトBOOK|magazine/i;

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function seededShuffle<T>(items: T[], seed: number): T[] {
  const arr = [...items];
  const rand = mulberry32(seed);
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

export function normalizeBookTitleKey(title: string): string {
  return title
    .normalize('NFKC')
    .replace(/[『』「」【】（）()［］\[\]・、。,:：!！?？\s　\-―—]/g, '')
    .toLowerCase();
}

function makeStableId(prefix: string, title: string, author: string): string {
  const key = `${normalizeBookTitleKey(title)}::${normalizeBookTitleKey(author)}`;
  let hash = 2166136261;
  for (let i = 0; i < key.length; i++) {
    hash ^= key.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `${prefix}:${(hash >>> 0).toString(36)}`;
}

function cleanWikiText(raw: string): string {
  return raw
    .replace(/\[\d+\]|\[注\s*\d+\]|\[要出典\]/g, '')
    .replace(/[『』「」]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function cleanAuthorName(raw: string): string {
  return raw
    .replace(/（著）|\(著\)|／著|\/著|／原作|\/原作|著$/g, '')
    .replace(/\[\d+\]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Parse Japan Booksellers' Award (本屋大賞) year page HTML from hontai.or.jp.
 */
export function parseHontaiYearHtml(html: string, yearLabel: string): BookRecommendationItem[] {
  const $ = getCheerio().load(html);
  const items: BookRecommendationItem[] = [];
  const seen = new Set<string>();

  const parseBox = (el: cheerio.Cheerio<any>, defaultRank?: string) => {
    const text = el.text().replace(/\s+/g, ' ').trim();
    if (!text) return;

    const rankText =
      el.find('.rank, .num, .prize, h3, h4, strong').first().text().trim() || defaultRank || '';
    const rankMatch = /(大賞|1位|\d+位)/.exec(rankText) || /(大賞|1位|\d+位)/.exec(text);
    const rank = rankMatch ? rankMatch[1] : defaultRank || 'ノミネート';

    // Try structured title/author selectors first, then fallback to text pattern
    let title =
      el.find('.title, .book-title, h3 a, h4 a, dt').first().text().trim() || '';
    let author =
      el.find('.author, .writer, .book-author').first().text().trim() || '';
    let publisher = el.find('.publisher, .company').first().text().trim() || undefined;

    if (!title) {
      // Pattern like: "2位419.5点 熟柿 佐藤正午（著） KADOKAWA" or "大賞 成瀬は天下を取りにいく 宮島未奈（著） 新潮社"
      const cleaned = text
        .replace(/^(?:大賞|\d+位)\s*(?:[\d.]+\s*点)?\s*/, '')
        .trim();
      const authorMatch = /\s+([^\s　]+)\s*[（(]著[）)]/.exec(cleaned);
      if (authorMatch) {
        const beforeAuthor = cleaned.slice(0, authorMatch.index).trim();
        const afterAuthor = cleaned.slice(authorMatch.index + authorMatch[0].length).trim();
        title = beforeAuthor.replace(/[『』「」]/g, '').trim();
        author = cleanAuthorName(authorMatch[1]);
        if (afterAuthor && !publisher) {
          publisher = afterAuthor.split(/\s+/)[0];
        }
      }
    }

    title = title.replace(/[『』「」]/g, '').trim();
    author = cleanAuthorName(author);
    if (!title || title.length < 2) return;

    const norm = normalizeBookTitleKey(title);
    if (seen.has(norm)) return;
    seen.add(norm);

    const img = el.find('img').first().attr('src');
    const coverUrl = img && !img.includes('noimage')
      ? img.startsWith('http')
        ? img
        : `https://www.hontai.or.jp${img.startsWith('/') ? img : `/history/${img}`}`
      : undefined;

    const awardBadge = `本屋大賞 ${yearLabel} ${rank}`;
    items.push({
      id: makeStableId('hontai', title, author || '不明'),
      title,
      author: author || '不明',
      publisher,
      coverUrl,
      url: `https://bookmeter.com/search?keyword=${encodeURIComponent(title)}`,
      sourceId: 'hontai',
      sourceLabel: '本屋大賞',
      awardBadge,
      reason: '全国の書店員が選んだ注目作',
      year: yearLabel,
    });
  };

  // Winner section + ranked book-boxes
  $('.winner-box, .grand-prize, .taisho-box').each((_, el) => parseBox($(el), '大賞'));
  $('li.book-box, .book-box').each((_, el) => parseBox($(el)));

  return items;
}

/**
 * Parse Naoki Prize / Akutagawa Prize official list HTML from bunshun.co.jp/shinkoukai.
 */
export function parseBunshunAwardListHtml(
  html: string,
  award: 'naoki' | 'akutagawa'
): BookRecommendationItem[] {
  const $ = getCheerio().load(html);
  const items: BookRecommendationItem[] = [];
  const seen = new Set<string>();
  const awardName = award === 'naoki' ? '直木賞' : '芥川賞';
  const reason =
    award === 'naoki' ? '日本を代表するエンターテインメント文学賞' : '純文学の登竜門・芥川賞受賞作';

  $('dl').each((_, dl) => {
    const dts = $(dl).children('dt');
    const dds = $(dl).children('dd');
    const count = Math.min(dts.length, dds.length);
    for (let i = 0; i < count; i++) {
      const dt = dts.eq(i);
      const dd = dds.eq(i);
      const no = dt.find('.no').text().trim();
      const year = dt.find('.year').text().trim();
      if (!no || !/^\d+$/.test(no)) continue;

      const author = cleanAuthorName(dd.find('.name').text().trim());
      const title = dd.find('.title').text().replace(/[『』「」]/g, '').trim();
      const publisher = dd.find('.magazine').text().trim() || undefined;
      if (!title || !author || title === 'なし' || author === 'なし') continue;

      const norm = normalizeBookTitleKey(title);
      if (seen.has(norm)) continue;
      seen.add(norm);

      items.push({
        id: makeStableId(award, title, author),
        title,
        author,
        publisher,
        url: `https://bookmeter.com/search?keyword=${encodeURIComponent(`${title} ${author}`)}`,
        sourceId: award,
        sourceLabel: awardName,
        awardBadge: `第${no}回 ${awardName}${year ? ` (${year})` : ''}`,
        reason,
        year,
      });
    }
  });

  return items;
}

/**
 * Parse Tohan Weekly Bestsellers HTML from tohan.jp/bestsellers/.
 */
export function parseTohanBestsellersHtml(html: string): BookRecommendationItem[] {
  const $ = getCheerio().load(html);
  const items: BookRecommendationItem[] = [];
  const seen = new Set<string>();

  $('h3.ttl-cmn-04, .box-bestseller h3').each((_, heading) => {
    const h = $(heading);
    const title = h.text().trim();
    if (!title || NON_BOOK_TITLE_PATTERN.test(title)) return;

    const parent = h.parent();
    const ps = parent.find('p.txt-s-02');
    const authorRaw = ps.eq(0).text().trim();
    const publisher = ps.eq(1).text().trim() || undefined;
    const author = cleanAuthorName(authorRaw);

    const ehonHref = parent.find('a[href*="refISBN="]').attr('href') || '';
    const isbnMatch = /refISBN=([\d-]+)/.exec(ehonHref);
    const isbn = isbnMatch ? isbnMatch[1].replace(/-/g, '') : undefined;

    const norm = normalizeBookTitleKey(title);
    if (seen.has(norm)) return;
    seen.add(norm);

    items.push({
      id: makeStableId('tohan', title, author || '不明'),
      isbn,
      title,
      author: author || '不明',
      publisher,
      url: `https://bookmeter.com/search?keyword=${encodeURIComponent(title)}`,
      sourceId: 'tohan',
      sourceLabel: 'トーハン',
      awardBadge: 'トーハン 週間ベストセラー',
      reason: '日本の書店で今売れている話題作',
    });
  });

  return items;
}

/**
 * Parse Japanese Wikipedia award tables (e.g. このミステリーがすごい!, SFが読みたい!, 江戸川乱歩賞, etc.).
 */
export function parseWikipediaAwardHtml(
  html: string,
  config: {
    sourceId: BookRecommendationSourceId;
    sourceLabel: string;
    reason: string;
    maxItems?: number;
  }
): BookRecommendationItem[] {
  const $ = getCheerio().load(html);
  const items: BookRecommendationItem[] = [];
  const seen = new Set<string>();
  const maxItems = config.maxItems ?? 36;

  $('table.wikitable').each((_, table) => {
    const rows = $(table).find('tr');
    if (rows.length < 3) return;

    const headers = rows
      .first()
      .find('th')
      .map((__, th) => $(th).text().trim())
      .get();

    const titleCol = headers.findIndex((h) => /作品|タイトル|受賞作|1位|書名/.test(h));
    const authorCol = headers.findIndex((h) => /著者|作者|受賞者/.test(h));
    const yearCol = headers.findIndex((h) => /年|回/.test(h));

    if (titleCol === -1) return;

    // Collect from bottom (most recent) up so newer winners appear first
    const rowArr = rows.slice(1).toArray().reverse();
    for (const rowEl of rowArr) {
      if (items.length >= maxItems) return;
      const cells = $(rowEl).children('td, th');
      if (cells.length <= titleCol) continue;

      const rawTitle = cleanWikiText(cells.eq(titleCol).text());
      const rawAuthor =
        authorCol >= 0 && cells.length > authorCol
          ? cleanAuthorName(cleanWikiText(cells.eq(authorCol).text()))
          : '';
      const rawYear =
        yearCol >= 0 && cells.length > yearCol
          ? cleanWikiText(cells.eq(yearCol).text())
          : '';

      if (!rawTitle || rawTitle.length < 2 || /なし|該当作|中止|未定/.test(rawTitle)) continue;
      // Skip header-like or non-book cells
      if (/^\d{4}年?$/.test(rawTitle)) continue;

      const norm = normalizeBookTitleKey(rawTitle);
      if (seen.has(norm)) continue;
      seen.add(norm);

      const yearMatch = /(20\d{2}|19\d{2}|第\d+回)/.exec(rawYear);
      const yearBadge = yearMatch ? yearMatch[1] : '';

      items.push({
        id: makeStableId(config.sourceId, rawTitle, rawAuthor || '不明'),
        title: rawTitle,
        author: rawAuthor || '不明',
        url: `https://bookmeter.com/search?keyword=${encodeURIComponent(
          rawAuthor ? `${rawTitle} ${rawAuthor}` : rawTitle
        )}`,
        sourceId: config.sourceId,
        sourceLabel: config.sourceLabel,
        awardBadge: yearBadge ? `${config.sourceLabel} ${yearBadge}` : config.sourceLabel,
        reason: config.reason,
        year: yearBadge || undefined,
      });
    }
  });

  return items;
}

export class BookRecommendationService {
  private bookmeterService: BookmeterService;
  private fetchImpl: FetchImpl;
  private sourceCache = new Map<string, { expiresAt: number; items: BookRecommendationItem[] }>();
  private resolveCache = new Map<string, { expiresAt: number; item: BookmeterSearchItem | null }>();

  constructor(
    bookmeterService: BookmeterService,
    options?: {
      fetchImpl?: FetchImpl;
    }
  ) {
    this.bookmeterService = bookmeterService;
    this.fetchImpl = options?.fetchImpl || ((url, init) => fetch(url, init));
  }

  private async fetchText(url: string): Promise<string> {
    const res = await this.fetchImpl(url, {
      headers: {
        'User-Agent': DEFAULT_USER_AGENT,
        Accept: 'text/html,application/xhtml+xml,application/json,*/*',
        'Accept-Language': 'ja,en-US;q=0.9,en;q=0.8',
      },
      redirect: 'follow',
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status} for ${url}`);
    }
    return res.text();
  }

  private async cachedSource(
    key: string,
    loader: () => Promise<BookRecommendationItem[]>
  ): Promise<BookRecommendationItem[]> {
    const now = Date.now();
    const cached = this.sourceCache.get(key);
    if (cached && cached.expiresAt > now) {
      return cached.items;
    }
    try {
      const items = await loader();
      if (items.length > 0) {
        this.sourceCache.set(key, { expiresAt: now + SOURCE_CACHE_TTL_MS, items });
      }
      return items;
    } catch {
      return cached?.items || [];
    }
  }

  private async fetchHontaiBooks(): Promise<BookRecommendationItem[]> {
    return this.cachedSource('hontai', async () => {
      const indexHtml = await this.fetchText('https://www.hontai.or.jp/history/index.html');
      const $ = getCheerio().load(indexHtml);
      const yearLinks: Array<{ url: string; year: string }> = [];
      const seenYears = new Set<string>();

      $('a[href*="hontai20"]').each((_, el) => {
        const href = $(el).attr('href') || '';
        const m = /hontai(20\d{2})\.html/.exec(href);
        if (!m || seenYears.has(m[1])) return;
        seenYears.add(m[1]);
        const fullUrl = href.startsWith('http')
          ? href
          : `https://www.hontai.or.jp/history/hontai${m[1]}.html`;
        yearLinks.push({ url: fullUrl, year: `${m[1]}年` });
      });

      yearLinks.sort((a, b) => b.year.localeCompare(a.year));
      const recent = yearLinks.slice(0, 4);
      const pages = await Promise.all(
        recent.map(async (entry) => {
          try {
            const html = await this.fetchText(entry.url);
            return parseHontaiYearHtml(html, entry.year);
          } catch {
            return [];
          }
        })
      );
      return pages.flat();
    });
  }

  private async fetchBunshunAward(award: 'naoki' | 'akutagawa'): Promise<BookRecommendationItem[]> {
    return this.cachedSource(`bunshun:${award}`, async () => {
      const html = await this.fetchText(
        `https://www.bunshun.co.jp/shinkoukai/award/${award}/list.html`
      );
      return parseBunshunAwardListHtml(html, award).slice(0, 40);
    });
  }

  private async fetchTohanBestsellers(): Promise<BookRecommendationItem[]> {
    return this.cachedSource('tohan', async () => {
      const html = await this.fetchText('https://www.tohan.jp/bestsellers/');
      const items = parseTohanBestsellersHtml(html);
      // Batch-enrich with openBD if ISBNs exist
      const isbns = items.map((i) => i.isbn).filter((x): x is string => Boolean(x));
      if (isbns.length > 0) {
        try {
          const openBdText = await this.fetchText(
            `https://api.openbd.jp/v1/get?isbn=${encodeURIComponent(isbns.slice(0, 20).join(','))}`
          );
          const parsed = JSON.parse(openBdText);
          if (Array.isArray(parsed)) {
            const byIsbn = new Map<string, any>();
            for (const entry of parsed) {
              const id = entry?.summary?.isbn;
              if (id) byIsbn.set(String(id).replace(/-/g, ''), entry);
            }
            for (const item of items) {
              if (!item.isbn) continue;
              const info = byIsbn.get(item.isbn);
              if (info?.summary?.cover) {
                item.coverUrl = info.summary.cover;
              }
              const textContent = info?.onix?.CollateralDetail?.TextContent;
              if (Array.isArray(textContent) && textContent[0]?.Text) {
                item.synopsis = String(textContent[0].Text).trim().slice(0, 220);
              }
            }
          }
        } catch {
          // openBD enrichment is optional
        }
      }
      return items;
    });
  }

  private async fetchBookmeterRanking(
    rankingPath: string,
    sourceId: BookRecommendationSourceId,
    sourceLabel: string,
    reason: string,
    badge?: string
  ): Promise<BookRecommendationItem[]> {
    return this.cachedSource(`bm_rank:${rankingPath}`, async () => {
      const list = await this.bookmeterService.fetchRankingPage(rankingPath);
      return list.map((item, idx) => ({
        id: `bm:${item.bookId}`,
        bookId: item.bookId,
        title: item.title,
        author: item.author,
        coverUrl: item.coverUrl,
        pageCount: item.pageCount,
        url: item.url,
        registrationsCount: item.registrationsCount,
        reviewsCount: item.reviewsCount,
        currentShelf: item.currentShelf,
        sourceId,
        sourceLabel,
        awardBadge: badge ? `${badge} #${idx + 1}` : undefined,
        reason,
      }));
    });
  }

  private async fetchWikipediaAward(
    pageTitle: string,
    sourceId: BookRecommendationSourceId,
    sourceLabel: string,
    reason: string
  ): Promise<BookRecommendationItem[]> {
    return this.cachedSource(`wiki:${pageTitle}`, async () => {
      const apiUrl = `https://ja.wikipedia.org/w/api.php?action=parse&page=${encodeURIComponent(
        pageTitle
      )}&prop=text&format=json&redirects=1`;
      const rawJson = await this.fetchText(apiUrl);
      const parsed = JSON.parse(rawJson);
      const html = parsed?.parse?.text?.['*'];
      if (!html || typeof html !== 'string') return [];
      return parseWikipediaAwardHtml(html, {
        sourceId,
        sourceLabel,
        reason,
        maxItems: 30,
      });
    });
  }

  private getTopAuthorsFromBookmeter(): string[] {
    const books = this.bookmeterService.listBooks();
    const authorWeights = new Map<string, number>();
    for (const book of books) {
      if (!book.author || book.author === '不明') continue;
      const weight =
        book.shelf === 'read'
          ? 2.2
          : book.shelf === 'reading'
          ? 1.8
          : book.shelf === 'wish'
          ? 1.2
          : 0.7;
      authorWeights.set(book.author, (authorWeights.get(book.author) || 0) + weight);
    }
    return Array.from(authorWeights.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 14)
      .map(([author]) => author);
  }

  private async fetchAuthorPersonalizedBooks(
    authors: string[],
    seed: number,
    page: number
  ): Promise<BookRecommendationItem[]> {
    if (authors.length === 0) return [];
    const rotated = seededShuffle(authors, seed + 17);
    const offset = ((page - 1) * 2) % rotated.length;
    const selected: string[] = [];
    for (let i = 0; i < Math.min(3, rotated.length); i++) {
      selected.push(rotated[(offset + i) % rotated.length]);
    }

    const searchPage = Math.max(1, Math.floor((page - 1) / Math.max(1, Math.ceil(rotated.length / 2))) + 1);
    const batches = await Promise.all(
      selected.map(async (author) => {
        try {
          const res = await this.bookmeterService.searchBooks(author, searchPage);
          return res.items.map<BookRecommendationItem>((item) => ({
            id: `bm:${item.bookId}`,
            bookId: item.bookId,
            title: item.title,
            author: item.author,
            coverUrl: item.coverUrl,
            pageCount: item.pageCount,
            url: item.url,
            registrationsCount: item.registrationsCount,
            reviewsCount: item.reviewsCount,
            currentShelf: item.currentShelf,
            sourceId: 'bookmeter_author',
            sourceLabel: '読書メーター',
            reason: `好きな著者「${author}」の作品`,
          }));
        } catch {
          return [];
        }
      })
    );
    return batches.flat();
  }

  public async resolveBookmeterBook(
    title: string,
    author?: string
  ): Promise<BookmeterSearchItem | null> {
    const cleanTitle = title.trim();
    if (!cleanTitle) return null;
    const cleanAuthor = author && author !== '不明' ? author.trim() : '';
    const cacheKey = `${normalizeBookTitleKey(cleanTitle)}::${normalizeBookTitleKey(cleanAuthor)}`;
    const now = Date.now();
    const cached = this.resolveCache.get(cacheKey);
    if (cached && cached.expiresAt > now) {
      return cached.item;
    }

    const query = cleanAuthor ? `${cleanTitle} ${cleanAuthor}` : cleanTitle;
    try {
      let res = await this.bookmeterService.searchBooks(query, 1);
      if (res.items.length === 0 && cleanAuthor) {
        res = await this.bookmeterService.searchBooks(cleanTitle, 1);
      }
      const normTarget = normalizeBookTitleKey(cleanTitle);
      const exact =
        res.items.find((i) => normalizeBookTitleKey(i.title) === normTarget) ||
        res.items.find((i) => normalizeBookTitleKey(i.title).includes(normTarget)) ||
        res.items[0] ||
        null;

      if (this.resolveCache.size > 200) {
        const oldest = this.resolveCache.keys().next().value;
        if (oldest) this.resolveCache.delete(oldest);
      }
      this.resolveCache.set(cacheKey, { expiresAt: now + RESOLVE_CACHE_TTL_MS, item: exact });
      return exact;
    } catch {
      return null;
    }
  }

  private async enrichPageItems(items: BookRecommendationItem[]): Promise<BookRecommendationItem[]> {
    const toEnrich = items.filter((item) => !item.bookId || !item.coverUrl).slice(0, 8);
    if (toEnrich.length === 0) return items;

    await Promise.all(
      toEnrich.map(async (item) => {
        const resolved = await this.resolveBookmeterBook(item.title, item.author);
        if (!resolved) return;
        item.bookId = item.bookId || resolved.bookId;
        item.coverUrl = item.coverUrl || resolved.coverUrl;
        item.pageCount = item.pageCount || resolved.pageCount;
        item.registrationsCount = item.registrationsCount ?? resolved.registrationsCount;
        item.reviewsCount = item.reviewsCount ?? resolved.reviewsCount;
        item.url = resolved.url;
        item.currentShelf = resolved.currentShelf;
      })
    );
    return items;
  }

  private interleaveBuckets(buckets: BookRecommendationItem[][]): BookRecommendationItem[] {
    const result: BookRecommendationItem[] = [];
    const maxLen = buckets.reduce((max, b) => Math.max(max, b.length), 0);
    for (let i = 0; i < maxLen; i++) {
      for (const bucket of buckets) {
        if (i < bucket.length) {
          result.push(bucket[i]);
        }
      }
    }
    return result;
  }

  public async getRecommendations(
    req: BookRecommendationRequest = {}
  ): Promise<BookRecommendationFeedResult> {
    const category: BookRecommendationCategory = req.category || 'mix';
    const page = Math.max(1, req.page ?? 1);
    const limit = Math.max(4, Math.min(24, req.limit ?? 12));
    const seed = req.seed ?? 1;

    const ownedBooks = this.bookmeterService.listBooks();
    const ownedIds = new Set(ownedBooks.map((b) => b.bookId));
    const ownedTitleKeys = new Set(ownedBooks.map((b) => normalizeBookTitleKey(b.title)));
    const shelfById = new Map(ownedBooks.map((b) => [b.bookId, b.shelf]));

    const excludedIds = new Set([...(req.excludeIds || []), ...(req.dismissedIds || [])]);
    const topAuthors = this.getTopAuthorsFromBookmeter();

    let buckets: BookRecommendationItem[][] = [];

    switch (category) {
      case 'for_you': {
        const [authorBooks, monthly, wish] = await Promise.all([
          this.fetchAuthorPersonalizedBooks(topAuthors, seed, page),
          this.fetchBookmeterRanking(
            '/rankings/monthly',
            'bookmeter_ranking',
            '読書メーター',
            '読書メーター月間人気作',
            '月間ランキング'
          ),
          this.fetchBookmeterRanking(
            '/rankings/latest/wish_book/tankoubon',
            'bookmeter_wish',
            '読書メーター',
            '読みたい本登録が急増中',
            '話題の読みたい本'
          ),
        ]);
        buckets = [authorBooks, seededShuffle(wish, seed + 3), seededShuffle(monthly, seed + 5)];
        break;
      }

      case 'awards': {
        const [hontai, naoki, akutagawa, ranpo] = await Promise.all([
          this.fetchHontaiBooks(),
          this.fetchBunshunAward('naoki'),
          this.fetchBunshunAward('akutagawa'),
          this.fetchWikipediaAward(
            '山本周五郎賞',
            'wiki_literary',
            '山本周五郎賞',
            '優れた物語性を持つ文学賞受賞作'
          ),
        ]);
        buckets = [
          seededShuffle(hontai, seed + 11),
          seededShuffle(naoki, seed + 13),
          seededShuffle(akutagawa, seed + 19),
          seededShuffle(ranpo, seed + 23),
        ];
        break;
      }

      case 'bestsellers': {
        const [tohan, monthly, tankoubon] = await Promise.all([
          this.fetchTohanBestsellers(),
          this.fetchBookmeterRanking(
            '/rankings/monthly',
            'bookmeter_ranking',
            '読書メーター',
            '今月もっとも読まれている本',
            '月間ランキング'
          ),
          this.fetchBookmeterRanking(
            '/rankings/latest/read_book/tankoubon',
            'bookmeter_ranking',
            '読書メーター',
            '話題の単行本・小説',
            '単行本ランキング'
          ),
        ]);
        buckets = [
          seededShuffle(tohan, seed + 29),
          seededShuffle(monthly, seed + 31),
          seededShuffle(tankoubon, seed + 37),
        ];
        break;
      }

      case 'trending_wish': {
        const [wishAll, wishTankoubon, wishBunko] = await Promise.all([
          this.fetchBookmeterRanking(
            '/rankings/latest/wish_book',
            'bookmeter_wish',
            '読書メーター',
            'みんなが「読みたい」に登録中',
            '読みたい本ランキング'
          ),
          this.fetchBookmeterRanking(
            '/rankings/latest/wish_book/tankoubon',
            'bookmeter_wish',
            '読書メーター',
            '注目の単行本・新刊',
            '読みたい単行本'
          ),
          this.fetchBookmeterRanking(
            '/rankings/latest/wish_book/bunko',
            'bookmeter_wish',
            '読書メーター',
            '注目の文庫本',
            '読みたい文庫'
          ),
        ]);
        buckets = [
          seededShuffle(wishAll, seed + 41),
          seededShuffle(wishTankoubon, seed + 43),
          seededShuffle(wishBunko, seed + 47),
        ];
        break;
      }

      case 'bunko': {
        const [readBunko, wishBunko] = await Promise.all([
          this.fetchBookmeterRanking(
            '/rankings/latest/read_book/bunko',
            'bookmeter_ranking',
            '読書メーター 文庫',
            '今よく読まれている文庫本',
            '文庫ランキング'
          ),
          this.fetchBookmeterRanking(
            '/rankings/latest/wish_book/bunko',
            'bookmeter_wish',
            '読書メーター 文庫',
            '読みたい登録が急増中の文庫',
            '話題の文庫'
          ),
        ]);
        buckets = [seededShuffle(readBunko, seed + 53), seededShuffle(wishBunko, seed + 59)];
        break;
      }

      case 'light_novel': {
        const [readLn, wishLn, konorano] = await Promise.all([
          this.fetchBookmeterRanking(
            '/rankings/latest/read_book/light_novel',
            'bookmeter_ranking',
            '読書メーター ラノベ',
            '人気のライトノベル',
            'ラノベランキング'
          ),
          this.fetchBookmeterRanking(
            '/rankings/latest/wish_book/light_novel',
            'bookmeter_wish',
            '読書メーター ラノベ',
            '注目の新作ライトノベル',
            '読みたいラノベ'
          ),
          this.fetchWikipediaAward(
            'このライトノベルがすごい!',
            'wiki_ranobe',
            'このラノ',
            'このライトノベルがすごい！上位作品'
          ),
        ]);
        buckets = [
          seededShuffle(readLn, seed + 61),
          seededShuffle(konorano, seed + 67),
          seededShuffle(wishLn, seed + 71),
        ];
        break;
      }

      case 'mystery_sf': {
        const [konomys, sfAward, ranpo] = await Promise.all([
          this.fetchWikipediaAward(
            'このミステリーがすごい!',
            'wiki_mystery',
            'このミス',
            'このミステリーがすごい！国内編上位作'
          ),
          this.fetchWikipediaAward(
            '日本SF大賞',
            'wiki_sf',
            '日本SF大賞',
            '日本SF大賞 受賞作'
          ),
          this.fetchWikipediaAward(
            '江戸川乱歩賞',
            'wiki_mystery',
            '江戸川乱歩賞',
            '本格推理小説の登竜門・受賞作'
          ),
        ]);
        buckets = [
          seededShuffle(konomys, seed + 73),
          seededShuffle(sfAward, seed + 79),
          seededShuffle(ranpo, seed + 83),
        ];
        break;
      }

      case 'mix':
      default: {
        const [authorBooks, hontai, naoki, akutagawa, tohan, bmMonthly, bmWish, konomys] =
          await Promise.all([
            this.fetchAuthorPersonalizedBooks(topAuthors, seed, page),
            this.fetchHontaiBooks(),
            this.fetchBunshunAward('naoki'),
            this.fetchBunshunAward('akutagawa'),
            this.fetchTohanBestsellers(),
            this.fetchBookmeterRanking(
              '/rankings/monthly',
              'bookmeter_ranking',
              '読書メーター',
              '読書メーター月間人気作',
              '月間ランキング'
            ),
            this.fetchBookmeterRanking(
              '/rankings/latest/wish_book/tankoubon',
              'bookmeter_wish',
              '読書メーター',
              'みんなが読みたい注目作',
              '話題の読みたい本'
            ),
            this.fetchWikipediaAward(
              'このミステリーがすごい!',
              'wiki_mystery',
              'このミス',
              'このミステリーがすごい！注目作'
            ),
          ]);
        buckets = [
          authorBooks,
          seededShuffle(hontai, seed + 101),
          seededShuffle(naoki, seed + 103),
          seededShuffle(bmWish, seed + 107),
          seededShuffle(tohan, seed + 109),
          seededShuffle(bmMonthly, seed + 113),
          seededShuffle(akutagawa, seed + 127),
          seededShuffle(konomys, seed + 131),
        ];
        break;
      }
    }

    const interleaved = this.interleaveBuckets(buckets);

    // Deduplicate and filter out owned/dismissed/excluded
    const seenIds = new Set<string>();
    const seenTitles = new Set<string>();
    const filtered: BookRecommendationItem[] = [];

    for (const item of interleaved) {
      const normTitle = normalizeBookTitleKey(item.title);
      if (!normTitle) continue;
      if (item.bookId && ownedIds.has(item.bookId)) continue;
      if (ownedTitleKeys.has(normTitle)) continue;
      if (excludedIds.has(item.id) || (item.bookId && excludedIds.has(`bm:${item.bookId}`))) {
        continue;
      }
      if (seenIds.has(item.id) || seenTitles.has(normTitle)) continue;

      seenIds.add(item.id);
      seenTitles.add(normTitle);
      filtered.push({
        ...item,
        currentShelf: item.bookId ? shelfById.get(item.bookId) : item.currentShelf,
      });
    }

    const startIdx = (page - 1) * limit;
    const pageItems = filtered.slice(startIdx, startIdx + limit);
    const hasMore = startIdx + limit < filtered.length;

    await this.enrichPageItems(pageItems);

    const activeSources = Array.from(new Set(pageItems.map((i) => i.sourceLabel)));

    return {
      category,
      page,
      hasMore,
      basedOnAuthors: topAuthors.slice(0, 4),
      activeSources,
      items: pageItems,
    };
  }
}
