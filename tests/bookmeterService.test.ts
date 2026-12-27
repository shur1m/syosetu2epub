import fs from 'fs';
import os from 'os';
import path from 'path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  BookmeterService,
  parseBookmeterBooksHtml,
  parseBookmeterShelfJson,
  parseBookmeterUserId,
} from '../src/main/services/bookmeterService';
import { LibraryStore } from '../src/main/services/libraryStore';
import { getNovelCanonicalShelf } from '../src/renderer/utils/shelfMapping';
import { NovelRecord } from '../src/shared/types';

function createMockResponse(
  body: string | unknown,
  options: { status?: number; contentType?: string } = {}
): Response {
  const status = options.status ?? 200;
  const isJson = typeof body !== 'string';
  const contentType = options.contentType ?? (isJson ? 'application/json; charset=utf-8' : 'text/html; charset=utf-8');
  const text = isJson ? JSON.stringify(body) : body;
  return new Response(text, {
    status,
    headers: { 'content-type': contentType },
  });
}

describe('Bookmeter parsers & helpers', () => {
  it('parses Bookmeter user IDs from numbers and profile URLs', () => {
    expect(parseBookmeterUserId('123456')).toBe('123456');
    expect(parseBookmeterUserId('  9876543  ')).toBe('9876543');
    expect(parseBookmeterUserId('https://bookmeter.com/users/424242/books/read')).toBe('424242');
    expect(() => parseBookmeterUserId('')).toThrow();
    expect(() => parseBookmeterUserId('https://example.com/foo')).toThrow();
  });

  it('parses Bookmeter shelf JSON resources across formats', () => {
    const syncedAt = '2026-12-26T12:00:00.000Z';
    const payload = {
      resources: [
        {
          book: {
            id: 21401982,
            title: '成瀬は天下を取りにいく',
            author: { name: '宮島未奈' },
            image_url: '//cdn.bookmeter.com/cover1.jpg',
            page: 208,
            registration_count: 48200,
            reviews_count: 16400,
          },
          created_at: '2026-10-01',
          contents: 'とても面白かった！',
        },
        {
          book: {
            id: 17543210,
            title: '三体',
            authors: [{ name: '劉慈欣' }, { name: '大森望' }],
            image_url: '/assets/noimage.png',
            page: 448,
          },
        },
      ],
    };

    const books = parseBookmeterShelfJson(payload, 'read', syncedAt);
    expect(books).toHaveLength(2);
    expect(books[0]).toMatchObject({
      bookId: '21401982',
      title: '成瀬は天下を取りにいく',
      author: '宮島未奈',
      coverUrl: 'https://cdn.bookmeter.com/cover1.jpg',
      pageCount: 208,
      shelf: 'read',
      review: 'とても面白かった！',
      registrationsCount: 48200,
      reviewsCount: 16400,
    });
    expect(books[1].author).toBe('劉慈欣, 大森望');
    expect(books[1].coverUrl).toBeUndefined();
  });

  it('parses Bookmeter search & ranking HTML book lists', () => {
    const html = `
      <ul class="book-list">
        <li class="group__book">
          <div class="book__thumbnail">
            <a href="/books/19842105"><img src="https://cdn.bookmeter.com/phm.jpg" /></a>
          </div>
          <div class="detail__title"><a href="/books/19842105">プロジェクト・ヘイル・メアリー 上</a></div>
          <div class="detail__authors"><a href="/search?keyword=test">アンディ・ウィアー</a></div>
          <div class="detail__page">368ページ</div>
          <div class="detail__registration-count">29,400</div>
          <div class="detail__review-count">9,800</div>
        </li>
      </ul>
    `;
    const items = parseBookmeterBooksHtml(html);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      bookId: '19842105',
      title: 'プロジェクト・ヘイル・メアリー 上',
      author: 'アンディ・ウィアー',
      coverUrl: 'https://cdn.bookmeter.com/phm.jpg',
      pageCount: 368,
      registrationsCount: 29400,
      reviewsCount: 9800,
      url: 'https://bookmeter.com/books/19842105',
    });
  });

  it('parses live Bookmeter partial search and monthly ranking HTML markup', () => {
    const partialHtml = `
      <span id="contents">
        <div class="books book-list book-list--grid">
          <ul class="book-list__group">
            <li class="group__book">
              <div class="book__thumbnail">
                <div class="thumbnail__cover">
                  <a href="/books/23367705"><img alt="夏帆　The Tale of KAHO" src="https://m.media-amazon.com/images/I/31XY129V1hL._SL500_.jpg" /></a>
                </div>
              </div>
              <div class="book__detail">
                <div class="detail__title"><a href="/books/23367705">夏帆　The Tale of KAHO</a></div>
                <ul class="detail__authors"><li><a href="/search?author=test">村上春樹</a></li></ul>
                <div class="detail__page">352</div>
                <dl class="detail__options"><dt class="options__title">登録</dt><dd class="options__item">6000</dd></dl>
              </div>
            </li>
          </ul>
        </div>
      </span>
    `;
    const searchItems = parseBookmeterBooksHtml(partialHtml);
    expect(searchItems).toHaveLength(1);
    expect(searchItems[0]).toMatchObject({
      bookId: '23367705',
      title: '夏帆　The Tale of KAHO',
      author: '村上春樹',
      coverUrl: 'https://m.media-amazon.com/images/I/31XY129V1hL._SL500_.jpg',
      pageCount: 352,
      registrationsCount: 6000,
    });

    const rankingHtml = `
      <ul class="ranking__list">
        <li class="list__book">
          <div class="book__cover"><a href="/books/23581382"><img src="https://m.media-amazon.com/images/I/41YKaxma-AL._SL500_.jpg" /></a></div>
          <div class="book__detail">
            <div class="detail__title"><a href="/books/23581382">カフネ</a></div>
            <ul class="detail__authors"><li><a href="/search?author=a">阿部 暁子</a></li></ul>
            <dl class="detail__options"><dt class="options__title">登録</dt><dd class="options__item">2212</dd></dl>
          </div>
        </li>
      </ul>
    `;
    const rankingItems = parseBookmeterBooksHtml(rankingHtml);
    expect(rankingItems).toHaveLength(1);
    expect(rankingItems[0]).toMatchObject({
      bookId: '23581382',
      title: 'カフネ',
      author: '阿部 暁子',
      registrationsCount: 2212,
    });
  });

  it('maps Syosetu web fictions cleanly to the 4 unified shelves', () => {
    const base = {
      readingStatus: 'reading',
      cachedChapters: 10,
    } as NovelRecord;

    expect(getNovelCanonicalShelf({ ...base, readingStatus: 'reading' })).toBe('reading');
    expect(getNovelCanonicalShelf({ ...base, readingStatus: 'completed' })).toBe('read');
    expect(getNovelCanonicalShelf({ ...base, readingStatus: 'stacked' })).toBe('stacked');
    expect(getNovelCanonicalShelf({ ...base, readingStatus: 'wish' })).toBe('wish');
    expect(getNovelCanonicalShelf({ ...base, readingStatus: 'unread', cachedChapters: 5 })).toBe('stacked');
    expect(getNovelCanonicalShelf({ ...base, readingStatus: 'unread', cachedChapters: 0 })).toBe('wish');
    expect(getNovelCanonicalShelf({ ...base, readingStatus: 'on_hold' })).toBeNull();
  });
});

describe('BookmeterService', () => {
  let tmpDir: string;
  let store: LibraryStore;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'syosetu-bm-test-'));
    store = new LibraryStore(tmpDir);
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('syncs all 4 shelves independently and persists to bookmeter.json', async () => {
    const fetchMock = vi.fn(async (url: string) => {
      if (url === 'https://bookmeter.com/users/555123') {
        return createMockResponse('<html><title>テスト読者の読書メーター</title><h1 class="user-header__name">テスト読者</h1></html>');
      }
      if (url.includes('/books/reading.json')) {
        return createMockResponse({
          resources: [{ book: { id: 101, title: '読書中の本', author: { name: '著者A' }, page: 300 } }],
        });
      }
      if (url.includes('/books/read.json')) {
        return createMockResponse({
          resources: [{ book: { id: 102, title: '読んだ本', author: { name: '著者B' }, page: 220 } }],
        });
      }
      if (url.includes('/books/stacked.json')) {
        // Test HTML fallback when JSON returns 404
        return createMockResponse('Not Found', { status: 404, contentType: 'text/plain' });
      }
      if (url.includes('/books/stacked?page=1')) {
        return createMockResponse(`
          <ul class="book-list">
            <li class="group__book">
              <div class="detail__title"><a href="/books/103">積読の本</a></div>
              <div class="detail__authors">著者C</div>
              <div class="detail__page">410</div>
            </li>
          </ul>
        `);
      }
      if (url.includes('/books/wish.json')) {
        return createMockResponse({
          resources: [{ book: { id: 104, title: '読みたい本', author: { name: '著者D' }, page: 180 } }],
        });
      }
      return createMockResponse({ resources: [] });
    });

    const service = new BookmeterService(store, { fetchImpl: fetchMock as any });
    const result = await service.syncShelves('https://bookmeter.com/users/555123');

    expect(result.totalSynced).toBe(4);
    expect(result.counts).toEqual({ reading: 1, read: 1, stacked: 1, wish: 1 });
    expect(result.status.userId).toBe('555123');
    expect(result.status.userName).toBe('テスト読者');

    // Verify separate persistence file & no cross-pollution of Syosetu library
    expect(store.listNovels()).toHaveLength(0);
    const reloaded = new BookmeterService(store, { fetchImpl: fetchMock as any });
    expect(reloaded.listBooks()).toHaveLength(4);
    expect(reloaded.getCounts()).toEqual({ reading: 1, read: 1, stacked: 1, wish: 1 });
  });

  it('searches Bookmeter with caching and generates author + ranking recommendations excluding owned books', async () => {
    const fetchMock = vi.fn(async (url: string) => {
      if (url.includes('/search?keyword=')) {
        return createMockResponse(`
          <ul class="book-list">
            <li class="group__book">
              <div class="detail__title"><a href="/books/102">読んだ本</a></div>
              <div class="detail__authors">宮島未奈</div>
            </li>
            <li class="group__book">
              <div class="detail__title"><a href="/books/202">続・成瀬の物語</a></div>
              <div class="detail__authors">宮島未奈</div>
              <div class="detail__page">240</div>
            </li>
          </ul>
        `);
      }
      if (url.includes('/rankings/monthly')) {
        return createMockResponse(`
          <ul class="book-list">
            <li class="group__book">
              <div class="detail__title"><a href="/books/303">今月の人気ミステリー</a></div>
              <div class="detail__authors">人気作家</div>
              <div class="detail__page">310</div>
            </li>
          </ul>
        `);
      }
      return createMockResponse('');
    });

    const service = new BookmeterService(store, { fetchImpl: fetchMock as any });
    await service.setBookShelf(
      { bookId: '102', title: '読んだ本', author: '宮島未奈', url: 'https://bookmeter.com/books/102' },
      'read'
    );

    const search1 = await service.searchBooks('宮島未奈', 1);
    expect(search1.items).toHaveLength(2);
    expect(search1.items[0].currentShelf).toBe('read');
    expect(search1.items[1].currentShelf).toBeUndefined();
    const searchUrl = String(fetchMock.mock.calls.find(([u]) => String(u).includes('/search?'))?.[0] || '');
    expect(searchUrl).toContain('partial=true');

    // Second identical search hits cache
    const callsBefore = fetchMock.mock.calls.length;
    await service.searchBooks('宮島未奈', 1);
    expect(fetchMock.mock.calls.length).toBe(callsBefore);

    const recs = await service.getRecommendations();
    expect(recs.basedOnAuthors).toContain('宮島未奈');
    expect(recs.items.map((i) => i.bookId)).toEqual(['202', '303']);
  });

  it('pushes shelf & review updates with CSRF token when signed in, and saves locally when signed out', async () => {
    const postedBodies: Array<{ url: string; body: string }> = [];
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (init?.method === 'POST') {
        postedBodies.push({ url, body: String(init.body || '') });
        return createMockResponse('OK', { status: 200 });
      }
      return createMockResponse(
        '<html><head><meta name="csrf-token" content="csrf-secret-xyz" /></head><body></body></html>'
      );
    });

    const service = new BookmeterService(store, {
      fetchImpl: fetchMock as any,
      cookieProvider: async () => '_bookmeter_session=validtoken',
    });

    // Unsigned -> local only & requiresSignIn
    const localRes = await service.setBookShelf(
      { bookId: '999', title: 'ローカル本', author: '作者', url: 'https://bookmeter.com/books/999' },
      'wish'
    );
    expect(localRes.syncedToRemote).toBe(false);
    expect(localRes.requiresSignIn).toBe(true);
    expect(postedBodies).toHaveLength(0);

    // Signed in -> two-way CSRF push
    service.setSessionAccount({ userId: '555', isSignedIn: true });
    const remoteRes = await service.setBookShelf(
      { bookId: '999', title: 'ローカル本', author: '作者', url: 'https://bookmeter.com/books/999' },
      'read',
      '素晴らしい一冊でした'
    );
    expect(remoteRes.syncedToRemote).toBe(true);
    expect(remoteRes.requiresSignIn).toBe(false);
    expect(postedBodies).toHaveLength(1);
    expect(postedBodies[0].url).toBe('https://bookmeter.com/books/999/read');
    expect(postedBodies[0].body).toContain('authenticity_token=csrf-secret-xyz');
  });

  it('sets requiresSignIn=true when Bookmeter returns HTTP 404 on shelf push', async () => {
    const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
      if (init?.method === 'POST') {
        return createMockResponse('Not Found', { status: 404, contentType: 'text/plain' });
      }
      return createMockResponse(
        '<html><head><meta name="csrf-token" content="csrf-token-404" /></head><body></body></html>'
      );
    });

    const service = new BookmeterService(store, {
      fetchImpl: fetchMock as any,
      cookieProvider: async () => '_bookmeter_session=stale',
    });
    service.setSessionAccount({ userId: '555', isSignedIn: true });

    const res = await service.setBookShelf(
      { bookId: '777', title: '期限切れの本', author: '作者', url: 'https://bookmeter.com/books/777' },
      'read'
    );
    expect(res.syncedToRemote).toBe(false);
    expect(res.requiresSignIn).toBe(true);
  });

  it('delegates shelf registration to remoteShelfPusher when provided instead of guessing POST URLs', async () => {
    const fetchMock = vi.fn();
    const pusher = vi.fn(async ({ bookId, shelf, review }) => ({
      syncedToRemote: true,
      requiresSignIn: false,
      message: `Synced ${bookId} to ${shelf} (${review || ''})`,
    }));

    const service = new BookmeterService(store, {
      fetchImpl: fetchMock as any,
      cookieProvider: async () => '_bookmeter_session=live',
      remoteShelfPusher: pusher,
    });
    service.setSessionAccount({ userId: '555', isSignedIn: true });

    const res = await service.setBookShelf(
      { bookId: '12345', title: '登録テスト本', author: '作者', url: 'https://bookmeter.com/books/12345' },
      'read',
      '面白かった'
    );

    expect(pusher).toHaveBeenCalledWith({
      bookId: '12345',
      shelf: 'read',
      review: '面白かった',
      userId: '555',
    });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(res.syncedToRemote).toBe(true);
    expect(res.requiresSignIn).toBe(false);
  });

  it('fetches ALL read books when Bookmeter clamps page size to 20 and total exceeds 500, retrying transient 503s', async () => {
    const totalRead = 625;
    const serverMaxLimit = 20;
    let transient503Injected = false;

    const fetchMock = vi.fn(async (url: string) => {
      if (url === 'https://bookmeter.com/users/777') {
        return createMockResponse('<html><title>多読家の読書メーター</title></html>');
      }
      if (url.includes('/books/read.json')) {
        const parsedUrl = new URL(url);
        const offset = Number(parsedUrl.searchParams.get('offset') || 0);
        if (offset === 200 && !transient503Injected) {
          transient503Injected = true;
          return createMockResponse('Service Unavailable', { status: 503, contentType: 'text/plain' });
        }
        const sliceLen = Math.max(0, Math.min(serverMaxLimit, totalRead - offset));
        const resources = Array.from({ length: sliceLen }, (_, idx) => {
          const id = 10000 + offset + idx;
          return {
            id: 90000 + offset + idx,
            book: { id, title: `読んだ本 ${offset + idx + 1}`, author: { name: '著者' }, page: 200 },
          };
        });
        return createMockResponse({
          resources,
          metadata: { offset, limit: serverMaxLimit, count: totalRead },
        });
      }
      return createMockResponse({ resources: [], metadata: { offset: 0, limit: 20, count: 0 } });
    });

    const service = new BookmeterService(store, {
      fetchImpl: fetchMock as any,
      pageDelayMs: 0,
    });
    const result = await service.syncShelves('777');
    expect(result.counts.read).toBe(totalRead);
    expect(result.totalSynced).toBe(totalRead);
    expect(transient503Injected).toBe(true);
  });

  it('paginates HTML shelf fallback beyond 5 pages when next-page links exist', async () => {
    const totalPages = 7;
    const perPage = 10;

    const fetchMock = vi.fn(async (url: string) => {
      if (url === 'https://bookmeter.com/users/888') {
        return createMockResponse('<html><title>HTML読者の読書メーター</title></html>');
      }
      if (url.includes('.json')) {
        return createMockResponse('Not Found', { status: 404, contentType: 'text/plain' });
      }
      if (url.includes('/books/read?page=')) {
        const page = Number(new URL(url).searchParams.get('page') || 1);
        const itemsHtml = Array.from({ length: perPage }, (_, idx) => {
          const id = page * 100 + idx;
          return `
            <li class="group__book">
              <div class="detail__title"><a href="/books/${id}">HTML本 ${id}</a></div>
              <div class="detail__authors">著者</div>
            </li>
          `;
        }).join('');
        const nextLink =
          page < totalPages
            ? `<nav class="pagination"><a rel="next" href="/users/888/books/read?page=${page + 1}">次へ</a></nav>`
            : `<nav class="pagination"><a href="/users/888/books/read?page=${page - 1}">前へ</a></nav>`;
        return createMockResponse(`<ul class="book-list">${itemsHtml}</ul>${nextLink}`);
      }
      return createMockResponse('<ul class="book-list"></ul>');
    });

    const service = new BookmeterService(store, {
      fetchImpl: fetchMock as any,
      pageDelayMs: 0,
    });
    const result = await service.syncShelves('888');
    expect(result.counts.read).toBe(totalPages * perPage);
  });

  it('supports deferLoad async startup and returns cached sorted books and counts', async () => {
    const writer = new BookmeterService(store, { pageDelayMs: 0 });
    writer.importBooks([
      {
        bookId: '1001',
        title: '古い本',
        author: '著者A',
        url: 'https://bookmeter.com/books/1001',
        shelf: 'read',
        readDate: '2025-01-10',
        syncedAt: '2025-01-10T00:00:00.000Z',
      },
      {
        bookId: '1002',
        title: '新しい本',
        author: '著者B',
        url: 'https://bookmeter.com/books/1002',
        shelf: 'reading',
        readDate: '2026-06-15',
        syncedAt: '2026-06-15T00:00:00.000Z',
      },
    ]);

    const deferred = new BookmeterService(store, { deferLoad: true, pageDelayMs: 0 });
    await deferred.ready();

    const books = deferred.listBooks();
    expect(books.map((b) => b.bookId)).toEqual(['1002', '1001']);
    expect(deferred.getCounts()).toEqual({ read: 1, reading: 1, stacked: 0, wish: 0 });
  });
});

