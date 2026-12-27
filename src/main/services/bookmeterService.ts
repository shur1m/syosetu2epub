import type * as cheerio from 'cheerio';
import fs from 'fs';
import path from 'path';
import {
  BookmeterAccountStatus,
  BookmeterBook,
  BookmeterPushResult,
  BookmeterRecommendationsResult,
  BookmeterSearchItem,
  BookmeterSearchResult,
  BookmeterShelf,
  BookmeterSyncResult,
} from '../../shared/types';
import { getCheerio } from './lazyDeps';
import { LibraryStore } from './libraryStore';
import { ensureAppDirs, ensureAppDirsAsync } from './paths';
import { FetchImpl, sleep } from './syosetuClient';

const BOOKMETER_BASE = 'https://bookmeter.com';
const BOOKMETER_SHELVES: BookmeterShelf[] = ['reading', 'read', 'stacked', 'wish'];
const SEARCH_CACHE_TTL_MS = 5 * 60 * 1000;

const DEFAULT_USER_AGENT =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36';

interface BookmeterStoreFile {
  version: number;
  userId: string;
  userName?: string;
  avatarUrl?: string;
  isSignedIn: boolean;
  lastSyncedAt?: string;
  books: Record<string, BookmeterBook>;
}

export function parseBookmeterUserId(input: string): string {
  const trimmed = input.trim();
  if (!trimmed) {
    throw new Error('Please enter a Bookmeter User ID or profile URL (e.g. 1234567).');
  }
  if (/^\d+$/.test(trimmed)) {
    return trimmed;
  }
  const match = /bookmeter\.com\/users\/(\d+)/i.exec(trimmed);
  if (match) {
    return match[1];
  }
  throw new Error(
    `Invalid Bookmeter User ID or URL: "${trimmed}". Example: https://bookmeter.com/users/1234567`
  );
}

function normalizeCoverUrl(raw?: string): string | undefined {
  if (!raw) return undefined;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.includes('noimage') || trimmed.includes('spacer')) return undefined;
  if (trimmed.startsWith('//')) return `https:${trimmed}`;
  if (trimmed.startsWith('/')) return `${BOOKMETER_BASE}${trimmed}`;
  return trimmed;
}

export function parseBookmeterShelfJson(
  payload: unknown,
  shelf: BookmeterShelf,
  syncedAt: string
): BookmeterBook[] {
  const rawList: any[] = Array.isArray(payload)
    ? payload
    : Array.isArray((payload as any)?.resources)
    ? (payload as any).resources
    : [];

  const results: BookmeterBook[] = [];
  for (const item of rawList) {
    const bookObj = item?.book || item;
    const rawId = bookObj?.id ?? item?.book_id ?? item?.id;
    if (!rawId) continue;
    const bookId = String(rawId);
    const title = String(bookObj?.title || item?.title || '').trim();
    if (!title) continue;

    let author = '';
    if (typeof bookObj?.author === 'string') {
      author = bookObj.author;
    } else if (bookObj?.author?.name) {
      author = String(bookObj.author.name);
    } else if (Array.isArray(bookObj?.authors) && bookObj.authors.length > 0) {
      author = bookObj.authors.map((a: any) => a?.name || a).filter(Boolean).join(', ');
    }

    const coverUrl = normalizeCoverUrl(
      bookObj?.image_url || bookObj?.image || bookObj?.cover_url || item?.image_url
    );
    const pageCount = Number(bookObj?.page ?? bookObj?.pages ?? item?.page ?? 0) || undefined;
    const readDate = item?.created_at || item?.read_at || undefined;
    const review = typeof item?.contents === 'string'
      ? item.contents.trim() || undefined
      : typeof item?.content === 'string'
      ? item.content.trim() || undefined
      : undefined;

    results.push({
      bookId,
      title,
      author: author.trim() || '不明',
      coverUrl,
      pageCount,
      url: `${BOOKMETER_BASE}/books/${bookId}`,
      shelf,
      readDate: readDate ? String(readDate) : undefined,
      review,
      registrationsCount: Number(bookObj?.registration_count || 0) || undefined,
      reviewsCount: Number(bookObj?.reviews_count || 0) || undefined,
      syncedAt,
      pushedToRemote: true,
    });
  }
  return results;
}

export function parseBookmeterBooksHtml(html: string): BookmeterSearchItem[] {
  const $ = getCheerio().load(html);
  const items: BookmeterSearchItem[] = [];
  const seen = new Set<string>();

  const candidates = $(
    '.book-list .group__book, li.group__book, .list__book, .book__detail-wrapper, .bm-book-card, .ranking-list__item, .book'
  );

  const extractFromEl = (el: cheerio.Cheerio<any>) => {
    const link = el.find('a[href*="/books/"]').first();
    const href = link.attr('href') || '';
    const idMatch = /\/books\/(\d+)/.exec(href);
    if (!idMatch) return;
    const bookId = idMatch[1];
    if (seen.has(bookId)) return;

    const title =
      el.find('.detail__title a, .detail__title, .book__title, h3, h2').first().text().trim() ||
      link.attr('title')?.trim() ||
      link.text().trim();
    if (!title) return;

    const authorItems = el
      .find('.detail__author li, .detail__authors li')
      .map((_, li) => $(li).text().trim())
      .get()
      .filter(Boolean);
    const author =
      authorItems.length > 0
        ? authorItems.join(', ')
        : el
            .find('.detail__author a, .detail__author, .detail__authors a, .detail__authors, .book__author, .author')
            .first()
            .text()
            .trim() || '';

    const img = el.find('img').first();
    const coverUrl = normalizeCoverUrl(img.attr('src') || img.attr('data-src'));

    const pageText = el.find('.detail__page, .book__page').first().text();
    const pageMatch = /(\d+)/.exec(pageText);
    const pageCount = pageMatch ? Number(pageMatch[1]) : undefined;

    let regText = el.find('.detail__registration-count, .book__registration').first().text();
    let revText = el.find('.detail__review-count, .book__review').first().text();
    if (!regText || !revText) {
      el.find('.detail__options dt').each((_, dt) => {
        const label = $(dt).text().trim();
        const val = $(dt).next('dd').text().trim();
        if (!val) return;
        if (!regText && label.includes('登録')) {
          regText = val;
        } else if (!revText && (label.includes('感想') || label.includes('レビュー'))) {
          revText = val;
        }
      });
    }
    const regMatch = /(\d[\d,]*)/.exec(regText);
    const registrationsCount = regMatch ? Number(regMatch[1].replace(/,/g, '')) : undefined;

    const revMatch = /(\d[\d,]*)/.exec(revText);
    const reviewsCount = revMatch ? Number(revMatch[1].replace(/,/g, '')) : undefined;

    seen.add(bookId);
    items.push({
      bookId,
      title,
      author: author || '不明',
      coverUrl,
      pageCount,
      url: `${BOOKMETER_BASE}/books/${bookId}`,
      registrationsCount,
      reviewsCount,
    });
  };

  candidates.each((_, node) => extractFromEl($(node)));

  // Broad fallback if Bookmeter updated wrapper classes
  if (items.length === 0) {
    $('a[href*="/books/"]').each((_, anchor) => {
      const a = $(anchor);
      const href = a.attr('href') || '';
      const idMatch = /^\/books\/(\d+)$/.exec(href) || /bookmeter\.com\/books\/(\d+)$/.exec(href);
      if (!idMatch) return;
      const bookId = idMatch[1];
      if (seen.has(bookId)) return;
      const title = a.text().trim() || a.find('img').attr('alt')?.trim() || '';
      if (!title || title.length < 2) return;
      const parent = a.parent().parent();
      const coverUrl = normalizeCoverUrl(
        a.find('img').attr('src') || parent.find('img').first().attr('src')
      );
      seen.add(bookId);
      items.push({
        bookId,
        title,
        author: parent.find('.detail__authors, a[href*="/search?keyword="]').first().text().trim() || '不明',
        coverUrl,
        url: `${BOOKMETER_BASE}/books/${bookId}`,
      });
    });
  }

  return items;
}

export type RemoteShelfPusher = (params: {
  bookId: string;
  shelf: BookmeterShelf;
  review?: string;
  userId?: string;
}) => Promise<{
  syncedToRemote: boolean;
  requiresSignIn?: boolean;
  message: string;
}>;

export class BookmeterService {
  private store: LibraryStore;
  private fetchImpl: FetchImpl;
  private cookieProvider?: () => Promise<string>;
  private remoteShelfPusher?: RemoteShelfPusher;
  private pageDelayMs: number;
  private state: BookmeterStoreFile;
  private loaded = false;
  private loadPromise: Promise<void> | null = null;
  private cachedSortedBooks: BookmeterBook[] | null = null;
  private cachedCounts: Record<BookmeterShelf, number> | null = null;
  private persistQueue: Promise<void> = Promise.resolve();
  private searchCache = new Map<string, { expiresAt: number; items: BookmeterSearchItem[] }>();

  constructor(
    store: LibraryStore,
    options?: {
      fetchImpl?: FetchImpl;
      cookieProvider?: () => Promise<string>;
      remoteShelfPusher?: RemoteShelfPusher;
      pageDelayMs?: number;
      deferLoad?: boolean;
    }
  ) {
    this.store = store;
    this.fetchImpl = options?.fetchImpl || ((url, init) => fetch(url, init));
    this.cookieProvider = options?.cookieProvider;
    this.remoteShelfPusher = options?.remoteShelfPusher;
    this.pageDelayMs = options?.pageDelayMs ?? 120;
    if (options?.deferLoad) {
      const settings = this.store.getSettings();
      this.state = {
        version: 1,
        userId: settings.bookmeterUserId || '',
        isSignedIn: false,
        books: {},
      };
    } else {
      this.state = this.loadFromDisk();
      this.loaded = true;
    }
  }

  private invalidateDerivedCaches(): void {
    this.cachedSortedBooks = null;
    this.cachedCounts = null;
  }

  private getDbPath(ensureDir = false): string {
    const paths = this.store.getLibraryPaths();
    if (ensureDir) ensureAppDirs(paths);
    return path.join(paths.dataDir, 'bookmeter.json');
  }

  private createFallbackState(): BookmeterStoreFile {
    const settings = this.store.getSettings();
    return {
      version: 1,
      userId: settings.bookmeterUserId || '',
      isSignedIn: false,
      books: {},
    };
  }

  private parseStateJson(raw: string): BookmeterStoreFile {
    const settings = this.store.getSettings();
    const parsed = JSON.parse(raw) as Partial<BookmeterStoreFile>;
    return {
      version: 1,
      userId: parsed.userId || settings.bookmeterUserId || '',
      userName: parsed.userName,
      avatarUrl: parsed.avatarUrl,
      isSignedIn: Boolean(parsed.isSignedIn),
      lastSyncedAt: parsed.lastSyncedAt,
      books: parsed.books && typeof parsed.books === 'object' ? parsed.books : {},
    };
  }

  private loadFromDisk(): BookmeterStoreFile {
    const fallback = this.createFallbackState();
    const dbPath = this.getDbPath(false);
    if (!fs.existsSync(dbPath)) return fallback;
    try {
      return this.parseStateJson(fs.readFileSync(dbPath, 'utf-8'));
    } catch {
      return fallback;
    }
  }

  private ensureLoadedSync(): void {
    if (this.loaded) return;
    this.state = this.loadFromDisk();
    this.loaded = true;
    this.invalidateDerivedCaches();
  }

  public async initAsync(): Promise<void> {
    if (this.loaded) return;
    if (this.loadPromise) return this.loadPromise;

    const run = (async () => {
      const dbPath = this.getDbPath(false);
      try {
        const raw = await fs.promises.readFile(dbPath, 'utf-8');
        if (!this.loaded) {
          this.state = this.parseStateJson(raw);
          this.invalidateDerivedCaches();
        }
      } catch {
        if (!this.loaded) {
          this.state = this.createFallbackState();
          this.invalidateDerivedCaches();
        }
      }
      this.loaded = true;
    })().finally(() => {
      if (this.loadPromise === run) {
        this.loadPromise = null;
      }
    });

    this.loadPromise = run;
    return run;
  }

  public ready(): Promise<void> {
    return this.initAsync();
  }

  private persist(): void {
    this.invalidateDerivedCaches();
    const dbPath = this.getDbPath(true);
    const tmp = `${dbPath}.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 7)}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(this.state), 'utf-8');
    fs.renameSync(tmp, dbPath);
  }

  private async persistAsync(): Promise<void> {
    this.invalidateDerivedCaches();
    const paths = this.store.getLibraryPaths();
    await ensureAppDirsAsync(paths);
    const dbPath = path.join(paths.dataDir, 'bookmeter.json');
    const serialized = JSON.stringify(this.state);

    const writeTask = this.persistQueue.then(async () => {
      const tmp = `${dbPath}.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 7)}.tmp`;
      await fs.promises.writeFile(tmp, serialized, 'utf-8');
      await fs.promises.rename(tmp, dbPath);
    });
    this.persistQueue = writeTask.catch(() => {});
    return writeTask;
  }

  private async getCookieHeader(explicitCookie?: string): Promise<string> {
    if (explicitCookie !== undefined) return explicitCookie;
    if (this.cookieProvider) {
      try {
        return await this.cookieProvider();
      } catch {
        return '';
      }
    }
    return '';
  }

  private buildHeaders(cookieHeader: string, accept = 'text/html,application/xhtml+xml,*/*'): Record<string, string> {
    const headers: Record<string, string> = {
      'User-Agent': DEFAULT_USER_AGENT,
      Accept: accept,
      'Accept-Language': 'ja,en-US;q=0.9,en;q=0.8',
    };
    if (cookieHeader) {
      headers.Cookie = cookieHeader;
    }
    return headers;
  }

  public getCounts(): Record<BookmeterShelf, number> {
    this.ensureLoadedSync();
    if (!this.cachedCounts) {
      const counts: Record<BookmeterShelf, number> = { read: 0, reading: 0, stacked: 0, wish: 0 };
      for (const book of Object.values(this.state.books)) {
        if (counts[book.shelf] !== undefined) {
          counts[book.shelf] += 1;
        }
      }
      this.cachedCounts = counts;
    }
    return { ...this.cachedCounts };
  }

  public getStatus(): BookmeterAccountStatus {
    this.ensureLoadedSync();
    const settings = this.store.getSettings();
    return {
      userId: this.state.userId || settings.bookmeterUserId || '',
      userName: this.state.userName,
      avatarUrl: this.state.avatarUrl,
      isSignedIn: this.state.isSignedIn,
      autoSync: Boolean(settings.bookmeterAutoSync),
      lastSyncedAt: this.state.lastSyncedAt,
      counts: this.getCounts(),
    };
  }

  public listBooks(): BookmeterBook[] {
    this.ensureLoadedSync();
    if (!this.cachedSortedBooks) {
      this.cachedSortedBooks = Object.values(this.state.books).sort((a, b) => {
        const aDate = a.readDate || a.syncedAt || '';
        const bDate = b.readDate || b.syncedAt || '';
        if (bDate > aDate) return 1;
        if (bDate < aDate) return -1;
        return 0;
      });
    }
    return this.cachedSortedBooks.slice();
  }

  public setSessionAccount(info: {
    userId?: string;
    userName?: string;
    avatarUrl?: string;
    isSignedIn: boolean;
  }): BookmeterAccountStatus {
    this.ensureLoadedSync();
    if (info.userId) {
      this.state.userId = info.userId;
      this.store.updateSettings({ bookmeterUserId: info.userId });
    }
    if (info.userName !== undefined) this.state.userName = info.userName;
    if (info.avatarUrl !== undefined) this.state.avatarUrl = info.avatarUrl;
    this.state.isSignedIn = info.isSignedIn;
    this.persist();
    return this.getStatus();
  }

  public async detectSignedInProfile(cookieHeader?: string): Promise<{
    userId?: string;
    userName?: string;
    avatarUrl?: string;
  } | null> {
    const cookie = await this.getCookieHeader(cookieHeader);
    if (!cookie) return null;

    const res = await this.fetchImpl(`${BOOKMETER_BASE}/home`, {
      headers: this.buildHeaders(cookie),
      redirect: 'follow',
    });
    if (!res.ok) return null;
    const html = await res.text();
    const $ = getCheerio().load(html);

    // Find logged-in user link /users/<id>
    const userHref =
      $('a[href^="/users/"]').first().attr('href') ||
      $('meta[property="og:url"]').attr('content') ||
      '';
    const match = /\/users\/(\d+)/.exec(userHref) || /"user_id"\s*:\s*(\d+)/.exec(html);
    if (!match) return null;

    const userId = match[1];
    const userName =
      $('.userdata-side__name, .user-header__name, .bm-user-name').first().text().trim() ||
      undefined;
    const avatarUrl = normalizeCoverUrl(
      $('.userdata-side__icon img, .user-header__icon img').first().attr('src')
    );

    return { userId, userName, avatarUrl };
  }

  public async syncShelves(
    userIdInput?: string,
    explicitCookie?: string
  ): Promise<BookmeterSyncResult> {
    await this.ready();
    const settings = this.store.getSettings();
    const rawUser = userIdInput || this.state.userId || settings.bookmeterUserId;
    if (!rawUser) {
      throw new Error('Enter your Bookmeter User ID or sign in to Bookmeter first.');
    }

    const userId = parseBookmeterUserId(rawUser);
    const cookie = await this.getCookieHeader(explicitCookie);
    const syncedAt = new Date().toISOString();

    // Fetch public profile header for display name/avatar
    try {
      const profileRes = await this.fetchImpl(`${BOOKMETER_BASE}/users/${userId}`, {
        headers: this.buildHeaders(cookie),
        redirect: 'follow',
      });
      if (profileRes.ok) {
        const html = await profileRes.text();
        const $ = getCheerio().load(html);
        const name =
          $('.userdata-side__name, .user-header__name, h1').first().text().trim() ||
          $('title').text().replace(/の読書メーター.*$/, '').trim();
        if (name) this.state.userName = name;
        const avatar = normalizeCoverUrl(
          $('.userdata-side__icon img, .user-header__icon img').first().attr('src')
        );
        if (avatar) this.state.avatarUrl = avatar;
      }
    } catch {
      // Non-fatal; continue syncing shelves
    }

    const fetchedBooks: Record<string, BookmeterBook> = {};

    for (const shelf of BOOKMETER_SHELVES) {
      const shelfBooks = await this.fetchSingleShelf(userId, shelf, cookie, syncedAt);
      for (const b of shelfBooks) {
        // Keep the latest shelf assignment if book appears in multiple lists
        fetchedBooks[b.bookId] = b;
      }
      await sleep(180);
    }

    this.state.userId = userId;
    this.state.lastSyncedAt = syncedAt;
    this.state.books = fetchedBooks;
    if (settings.bookmeterUserId !== userId) {
      this.store.updateSettings({ bookmeterUserId: userId });
    }
    await this.persistAsync();

    const status = this.getStatus();
    return {
      status,
      totalSynced: Object.keys(fetchedBooks).length,
      counts: status.counts,
    };
  }

  private async fetchWithRetry(
    url: string,
    init: RequestInit,
    maxAttempts = 3
  ): Promise<Response> {
    let lastError: unknown;
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        const res = await this.fetchImpl(url, init);
        const retryable =
          res.status === 429 ||
          res.status === 500 ||
          res.status === 502 ||
          res.status === 503 ||
          res.status === 504;
        if (!retryable || attempt === maxAttempts) {
          return res;
        }
      } catch (err) {
        lastError = err;
        if (attempt === maxAttempts) {
          throw err;
        }
      }
      if (this.pageDelayMs > 0) {
        await sleep(Math.max(400, this.pageDelayMs * 4) * attempt);
      }
    }
    throw lastError instanceof Error ? lastError : new Error('Bookmeter request failed');
  }

  private async fetchSingleShelf(
    userId: string,
    shelf: BookmeterShelf,
    cookie: string,
    syncedAt: string
  ): Promise<BookmeterBook[]> {
    const collected: BookmeterBook[] = [];
    const seen = new Set<string>();

    // 1. Try Bookmeter's paginated JSON shelf endpoint first
    let jsonWorked = false;
    const requestedLimit = 100;
    const maxJsonPages = 2000;
    let offset = 0;
    let prevSignature = '';

    for (let pageIndex = 0; pageIndex < maxJsonPages; pageIndex++) {
      const url = `${BOOKMETER_BASE}/users/${userId}/books/${shelf}.json?offset=${offset}&limit=${requestedLimit}`;
      try {
        const res = await this.fetchWithRetry(url, {
          headers: this.buildHeaders(cookie, 'application/json, text/plain, */*'),
          redirect: 'follow',
        });
        if (!res.ok) break;
        const contentType = res.headers.get('content-type') || '';
        if (!contentType.includes('json')) break;

        const data = await res.json();
        jsonWorked = true;

        const rawList: any[] = Array.isArray(data)
          ? data
          : Array.isArray((data as any)?.resources)
          ? (data as any).resources
          : [];
        if (rawList.length === 0) break;

        const signature = rawList
          .map(
            (item) =>
              `${item?.id ?? item?.book?.id ?? item?.book_id ?? ''}@${
                item?.created_at ?? item?.read_at ?? ''
              }`
          )
          .join(',');
        if (signature && signature === prevSignature) break;
        prevSignature = signature;

        const parsed = parseBookmeterShelfJson(data, shelf, syncedAt);
        for (const book of parsed) {
          if (!seen.has(book.bookId)) {
            seen.add(book.bookId);
            collected.push(book);
          }
        }

        // Advance by the actual number of records returned (Bookmeter may clamp `limit`, e.g. to 20 or 50)
        offset += rawList.length;

        const meta =
          data && typeof data === 'object' && !Array.isArray(data)
            ? (data as any).metadata
            : undefined;
        const totalCount =
          typeof meta?.count === 'number' && Number.isFinite(meta.count)
            ? meta.count
            : undefined;
        const serverLimit =
          typeof meta?.limit === 'number' && meta.limit > 0 ? meta.limit : undefined;

        if (totalCount !== undefined) {
          if (offset >= totalCount) break;
        } else if (serverLimit !== undefined && rawList.length < serverLimit) {
          break;
        }

        if (this.pageDelayMs > 0) {
          await sleep(this.pageDelayMs);
        }
      } catch {
        break;
      }
    }

    if (jsonWorked) {
      return collected;
    }

    // 2. Fallback to HTML shelf pagination (no arbitrary 5-page cap)
    const maxHtmlPages = 500;
    let prevHtmlSignature = '';
    for (let page = 1; page <= maxHtmlPages; page++) {
      const url = `${BOOKMETER_BASE}/users/${userId}/books/${shelf}?page=${page}`;
      try {
        const res = await this.fetchWithRetry(url, {
          headers: this.buildHeaders(cookie),
          redirect: 'follow',
        });
        if (!res.ok) break;
        const html = await res.text();
        const parsed = parseBookmeterBooksHtml(html);
        if (parsed.length === 0) break;

        const signature = parsed.map((b) => b.bookId).join(',');
        if (signature === prevHtmlSignature) break;
        prevHtmlSignature = signature;

        for (const item of parsed) {
          if (!seen.has(item.bookId)) {
            seen.add(item.bookId);
            collected.push({
              ...item,
              shelf,
              syncedAt,
              pushedToRemote: true,
            });
          }
        }

        const $ = getCheerio().load(html);
        const nextPagePattern = new RegExp(`[?&]page=${page + 1}(?:&|$)`);
        const hasNextLink =
          $('a[rel="next"], .pagination__item--next a, .bm-pagination__link--next').length > 0 ||
          $('a[href*="page="]').filter((_, el) => nextPagePattern.test($(el).attr('href') || ''))
            .length > 0;
        const hasAnyPagination =
          $('nav.pagination, .pagination, .bm-pagination, .pagination__item').length > 0 ||
          $('a[href*="page="]').length > 0;

        if (hasAnyPagination && !hasNextLink) break;
        if (!hasAnyPagination && page === 1) break;

        if (this.pageDelayMs > 0) {
          await sleep(this.pageDelayMs);
        }
      } catch {
        break;
      }
    }

    return collected;
  }

  public async searchBooks(
    keyword: string,
    page = 1,
    explicitCookie?: string
  ): Promise<BookmeterSearchResult> {
    const cleaned = keyword.trim();
    if (!cleaned) {
      return { query: '', page, items: [] };
    }

    const cacheKey = `${cleaned}::${page}`;
    const cached = this.searchCache.get(cacheKey);
    const now = Date.now();
    if (cached && cached.expiresAt > now) {
      return {
        query: cleaned,
        page,
        items: cached.items.map((item) => ({
          ...item,
          currentShelf: this.state.books[item.bookId]?.shelf,
        })),
      };
    }

    const cookie = await this.getCookieHeader(explicitCookie);
    const safePage = Math.max(1, page);
    const url = `${BOOKMETER_BASE}/search?keyword=${encodeURIComponent(cleaned)}&partial=true&page=${safePage}`;
    const headers = {
      ...this.buildHeaders(cookie),
      'X-Requested-With': 'XMLHttpRequest',
    };
    const res = await this.fetchWithRetry(url, {
      headers,
      redirect: 'follow',
    });

    if (!res.ok) {
      throw new Error(`Bookmeter search returned HTTP ${res.status}`);
    }

    const html = await res.text();
    let parsed = parseBookmeterBooksHtml(html);

    // Fallback if Bookmeter returns a lazy-loader shell pointing to a partial endpoint
    if (parsed.length === 0) {
      const $ = getCheerio().load(html);
      const lazyPath = $('#js-lazy-loader').attr('data-path');
      if (lazyPath) {
        const lazyUrl = new URL(lazyPath, BOOKMETER_BASE);
        lazyUrl.searchParams.set('page', String(safePage));
        const lazyRes = await this.fetchWithRetry(lazyUrl.toString(), {
          headers,
          redirect: 'follow',
        });
        if (lazyRes.ok) {
          parsed = parseBookmeterBooksHtml(await lazyRes.text());
        }
      }
    }

    if (this.searchCache.size > 40) {
      const oldest = this.searchCache.keys().next().value;
      if (oldest) this.searchCache.delete(oldest);
    }
    this.searchCache.set(cacheKey, { expiresAt: now + SEARCH_CACHE_TTL_MS, items: parsed });

    return {
      query: cleaned,
      page,
      items: parsed.map((item) => ({
        ...item,
        currentShelf: this.state.books[item.bookId]?.shelf,
      })),
    };
  }

  public async fetchRankingPage(
    rankingPath: string,
    explicitCookie?: string
  ): Promise<BookmeterSearchItem[]> {
    const normalizedPath = rankingPath.startsWith('/') ? rankingPath : `/${rankingPath}`;
    const cacheKey = `ranking::${normalizedPath}`;
    const cached = this.searchCache.get(cacheKey);
    const now = Date.now();
    if (cached && cached.expiresAt > now) {
      return cached.items.map((item) => ({
        ...item,
        currentShelf: this.state.books[item.bookId]?.shelf,
      }));
    }

    const cookie = await this.getCookieHeader(explicitCookie);
    const res = await this.fetchWithRetry(`${BOOKMETER_BASE}${normalizedPath}`, {
      headers: this.buildHeaders(cookie),
      redirect: 'follow',
    });
    if (!res.ok) {
      throw new Error(`Bookmeter ranking ${normalizedPath} returned HTTP ${res.status}`);
    }
    const html = await res.text();
    const parsed = parseBookmeterBooksHtml(html);

    if (this.searchCache.size > 60) {
      const oldest = this.searchCache.keys().next().value;
      if (oldest) this.searchCache.delete(oldest);
    }
    this.searchCache.set(cacheKey, { expiresAt: now + SEARCH_CACHE_TTL_MS * 3, items: parsed });

    return parsed.map((item) => ({
      ...item,
      currentShelf: this.state.books[item.bookId]?.shelf,
    }));
  }

  public async getRecommendations(explicitCookie?: string): Promise<BookmeterRecommendationsResult> {
    await this.ready();
    const cookie = await this.getCookieHeader(explicitCookie);
    const ownedIds = new Set(Object.keys(this.state.books));

    // Score authors from user's Read and Reading Bookmeter shelves
    const authorWeights = new Map<string, number>();
    for (const book of Object.values(this.state.books)) {
      if (!book.author || book.author === '不明') continue;
      const weight = book.shelf === 'read' ? 2 : book.shelf === 'reading' ? 1.5 : 0.5;
      authorWeights.set(book.author, (authorWeights.get(book.author) || 0) + weight);
    }
    const basedOnAuthors = Array.from(authorWeights.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .map(([author]) => author);

    const recs: BookmeterSearchItem[] = [];
    const seen = new Set<string>(ownedIds);

    // 1. Fetch other books by user's favorite Bookmeter authors
    for (const author of basedOnAuthors.slice(0, 2)) {
      try {
        const res = await this.searchBooks(author, 1, cookie);
        for (const item of res.items) {
          if (!seen.has(item.bookId)) {
            seen.add(item.bookId);
            recs.push(item);
          }
          if (recs.length >= 8) break;
        }
      } catch {
        // continue to rankings
      }
    }

    // 2. Fetch Bookmeter monthly rankings for discovery & fallback
    if (recs.length < 10) {
      try {
        const rankRes = await this.fetchImpl(`${BOOKMETER_BASE}/rankings/monthly`, {
          headers: this.buildHeaders(cookie),
          redirect: 'follow',
        });
        if (rankRes.ok) {
          const html = await rankRes.text();
          const ranked = parseBookmeterBooksHtml(html);
          for (const item of ranked) {
            if (!seen.has(item.bookId)) {
              seen.add(item.bookId);
              recs.push(item);
            }
            if (recs.length >= 12) break;
          }
        }
      } catch {
        // ignore network error if we already have author recs
      }
    }

    return {
      basedOnAuthors,
      items: recs.slice(0, 12).map((item) => ({
        ...item,
        currentShelf: this.state.books[item.bookId]?.shelf,
      })),
    };
  }

  public async setBookShelf(
    book: BookmeterSearchItem | BookmeterBook,
    shelf: BookmeterShelf,
    review?: string,
    explicitCookie?: string
  ): Promise<BookmeterPushResult> {
    await this.ready();
    const now = new Date().toISOString();
    const existing = this.state.books[book.bookId];
    const cookie = await this.getCookieHeader(explicitCookie);

    let syncedToRemote = false;
    let requiresSignIn = false;
    let message = 'Saved to local Bookmeter shelf.';

    // Attempt two-way push to bookmeter.com if signed in with session cookies
    if (cookie && (this.state.isSignedIn || explicitCookie)) {
      if (this.remoteShelfPusher && !explicitCookie) {
        try {
          const pushOutcome = await this.remoteShelfPusher({
            bookId: book.bookId,
            shelf,
            review,
            userId: this.state.userId || this.store.getSettings().bookmeterUserId || undefined,
          });
          syncedToRemote = pushOutcome.syncedToRemote;
          requiresSignIn = Boolean(pushOutcome.requiresSignIn);
          message = pushOutcome.message;
        } catch (err) {
          message = `Saved locally (could not sync with Bookmeter: ${
            err instanceof Error ? err.message : String(err)
          }).`;
        }
      } else {
      try {
        const pageRes = await this.fetchImpl(`${BOOKMETER_BASE}/books/${book.bookId}`, {
          headers: this.buildHeaders(cookie),
          redirect: 'follow',
        });
        if (pageRes.status === 401 || pageRes.status === 403 || pageRes.url?.includes('/login')) {
          requiresSignIn = true;
          message = 'Saved locally (Bookmeter session expired — please sign in again).';
        } else if (pageRes.ok) {
          const html = await pageRes.text();
          const $ = getCheerio().load(html);
          const csrfToken =
            $('meta[name="csrf-token"]').attr('content') ||
            $('input[name="authenticity_token"]').first().attr('value') ||
            '';

          if (csrfToken) {
            const body = new URLSearchParams();
            body.set('authenticity_token', csrfToken);
            if (shelf === 'read' && review !== undefined) {
              body.set('read_book[content]', review);
            }

            // Prefer the exact form action from the book page if present
            const formAction = $(`form[action*="/${shelf}"]`).first().attr('action');
            const pushUrl = formAction
              ? formAction.startsWith('http')
                ? formAction
                : `${BOOKMETER_BASE}${formAction.startsWith('/') ? '' : '/'}${formAction}`
              : `${BOOKMETER_BASE}/books/${book.bookId}/${shelf}`;

            const pushRes = await this.fetchImpl(pushUrl, {
              method: 'POST',
              headers: {
                ...this.buildHeaders(cookie, 'application/json, text/html, */*'),
                'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
                'X-CSRF-Token': csrfToken,
                'X-Requested-With': 'XMLHttpRequest',
                Referer: `${BOOKMETER_BASE}/books/${book.bookId}`,
              },
              body: body.toString(),
              redirect: 'manual',
            });

            const redirectLocation = pushRes.headers.get('location') || '';
            const redirectedToLogin =
              pushRes.status >= 300 &&
              pushRes.status < 400 &&
              redirectLocation.includes('/login');

            if (
              !redirectedToLogin &&
              (pushRes.ok || (pushRes.status >= 300 && pushRes.status < 400))
            ) {
              syncedToRemote = true;
              message = 'Synced to your Bookmeter account.';
            } else {
              if (
                redirectedToLogin ||
                pushRes.status === 401 ||
                pushRes.status === 403 ||
                pushRes.status === 404 ||
                pushRes.status === 422
              ) {
                requiresSignIn = true;
              }
              message = `Saved locally (Bookmeter returned HTTP ${pushRes.status}; please sign in again).`;
            }
          } else {
            requiresSignIn = true;
            message = 'Saved locally (Bookmeter session expired — sign in again to push updates).';
          }
        }
      } catch (err) {
        message = `Saved locally (could not reach Bookmeter: ${err instanceof Error ? err.message : String(err)}).`;
      }
      }
    } else {
      requiresSignIn = true;
      message = 'Saved locally. Sign in to Bookmeter to push changes to bookmeter.com.';
    }

    const updatedBook: BookmeterBook = {
      bookId: book.bookId,
      title: book.title,
      author: book.author,
      coverUrl: book.coverUrl || existing?.coverUrl,
      pageCount: book.pageCount || existing?.pageCount,
      url: book.url || `${BOOKMETER_BASE}/books/${book.bookId}`,
      shelf,
      readDate: shelf === 'read' ? existing?.readDate || now : existing?.readDate,
      review: review !== undefined ? review : existing?.review,
      registrationsCount: book.registrationsCount ?? existing?.registrationsCount,
      reviewsCount: book.reviewsCount ?? existing?.reviewsCount,
      syncedAt: now,
      pushedToRemote: syncedToRemote,
    };

    this.state.books[book.bookId] = updatedBook;
    await this.persistAsync();

    return {
      book: updatedBook,
      syncedToRemote,
      requiresSignIn,
      message,
    };
  }

  public removeBook(bookId: string): void {
    this.ensureLoadedSync();
    if (this.state.books[bookId]) {
      delete this.state.books[bookId];
      this.persist();
    }
  }

  public importBooks(books: BookmeterBook[]): { imported: number; updated: number } {
    this.ensureLoadedSync();
    let imported = 0;
    let updated = 0;
    const now = new Date().toISOString();
    const validShelves = new Set<BookmeterShelf>(['read', 'reading', 'stacked', 'wish']);

    for (const item of books) {
      if (!item || typeof item.bookId !== 'string' || !item.bookId.trim() || !item.title) continue;
      const bookId = item.bookId.trim();
      const shelf: BookmeterShelf = validShelves.has(item.shelf) ? item.shelf : 'wish';
      const existing = this.state.books[bookId];
      if (existing) {
        this.state.books[bookId] = {
          ...existing,
          title: item.title || existing.title,
          author: item.author || existing.author,
          coverUrl: item.coverUrl || existing.coverUrl,
          pageCount: item.pageCount ?? existing.pageCount,
          url: item.url || existing.url,
          shelf,
          readDate: item.readDate || existing.readDate,
          review: item.review !== undefined ? item.review : existing.review,
          registrationsCount: item.registrationsCount ?? existing.registrationsCount,
          reviewsCount: item.reviewsCount ?? existing.reviewsCount,
          syncedAt: item.syncedAt || now,
        };
        updated += 1;
      } else {
        this.state.books[bookId] = {
          bookId,
          title: String(item.title),
          author: String(item.author || '不明'),
          coverUrl: item.coverUrl,
          pageCount: item.pageCount,
          url: item.url || `${BOOKMETER_BASE}/books/${bookId}`,
          shelf,
          readDate: item.readDate,
          review: item.review,
          registrationsCount: item.registrationsCount,
          reviewsCount: item.reviewsCount,
          syncedAt: item.syncedAt || now,
          pushedToRemote: Boolean(item.pushedToRemote),
        };
        imported += 1;
      }
    }

    if (imported > 0 || updated > 0) {
      this.persist();
    }
    return { imported, updated };
  }
}
