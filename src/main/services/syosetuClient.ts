import type * as cheerio from 'cheerio';
import fs from 'fs';
import path from 'path';
import { ChapterMeta, PublicationStatus } from '../../shared/types';
import { getCheerio } from './lazyDeps';

export interface ParsedSyosetuUrl {
  seriesCode: string;
  sourceSite: 'ncode' | 'novel18';
  baseUrl: string; // e.g., https://ncode.syosetu.com/n1234ab
}

export interface FetchedNovelToc {
  seriesCode: string;
  sourceSite: 'ncode' | 'novel18';
  url: string;
  title: string;
  author: string;
  synopsis: string;
  publicationStatus: PublicationStatus;
  isShortStory: boolean;
  chapters: ChapterMeta[];
  shortStoryHtml?: string;
}

export interface ParsedChapterContent {
  title: string;
  prefaceHtml: string;
  bodyHtml: string;
  afterwordHtml: string;
  imageUrls: string[];
}

const DEFAULT_HEADERS: Record<string, string> = {
  'User-Agent':
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36',
  Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
  'Accept-Language': 'ja,en-US;q=0.9,en;q=0.8',
  Cookie: 'over18=yes',
};

export function parseSyosetuUrl(
  input: string,
  sourceSiteHint: 'ncode' | 'novel18' = 'ncode'
): ParsedSyosetuUrl {
  const trimmed = input.trim();
  if (!trimmed) {
    throw new Error('Please enter a Syosetu URL or novel code (e.g. n1234ab).');
  }

  // Allow direct ncode input like "n1234ab" or "N1234AB"
  if (/^n[a-z0-9]{4,10}$/i.test(trimmed)) {
    const code = trimmed.toLowerCase();
    return {
      seriesCode: code,
      sourceSite: sourceSiteHint,
      baseUrl: `https://${sourceSiteHint}.syosetu.com/${code}`,
    };
  }

  let urlObj: URL;
  try {
    urlObj = new URL(trimmed.startsWith('http') ? trimmed : `https://${trimmed}`);
  } catch {
    throw new Error(
      `Invalid Syosetu URL or code: "${trimmed}". Example: https://ncode.syosetu.com/n1234ab/`
    );
  }

  const host = urlObj.hostname.toLowerCase();
  if (!host.endsWith('.syosetu.com')) {
    throw new Error(`Unsupported host "${host}". Please use ncode.syosetu.com or novel18.syosetu.com.`);
  }

  const sourceSite: 'ncode' | 'novel18' = host.startsWith('novel18.') ? 'novel18' : 'ncode';
  const segments = urlObj.pathname.split('/').filter(Boolean);
  if (segments.length === 0) {
    throw new Error('Could not find a novel code in the URL.');
  }

  const seriesCode = segments[0].toLowerCase();
  if (!/^[a-z0-9_-]+$/i.test(seriesCode)) {
    throw new Error(`Invalid Syosetu series code "${seriesCode}".`);
  }

  return {
    seriesCode,
    sourceSite,
    baseUrl: `https://${sourceSite}.syosetu.com/${seriesCode}`,
  };
}

export function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new Error('Cancelled'));
      return;
    }
    const timer = setTimeout(() => {
      cleanup();
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      cleanup();
      reject(new Error('Cancelled'));
    };
    const cleanup = () => {
      signal?.removeEventListener('abort', onAbort);
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

export type FetchImpl = (url: string, init?: RequestInit) => Promise<Response>;

export class SyosetuClient {
  private fetchImpl: FetchImpl;
  private requestDelayMs: number;

  constructor(options?: { fetchImpl?: FetchImpl; requestDelayMs?: number }) {
    this.fetchImpl = options?.fetchImpl || ((url, init) => fetch(url, init));
    this.requestDelayMs = options?.requestDelayMs ?? 100;
  }

  public setRequestDelay(ms: number): void {
    this.requestDelayMs = Math.max(0, ms);
  }

  public async fetchHtml(url: string, signal?: AbortSignal): Promise<string> {
    const maxAttempts = 4;
    let lastError: Error | null = null;

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      if (signal?.aborted) {
        throw new Error('Cancelled');
      }

      try {
        const response = await this.fetchImpl(url, {
          headers: DEFAULT_HEADERS,
          redirect: 'follow',
          signal,
        });

        if (response.status === 429 || response.status >= 500) {
          const backoffMs = Math.min(8000, 1000 * Math.pow(2, attempt - 1));
          lastError = new Error(`HTTP ${response.status} from ${url}`);
          if (attempt < maxAttempts) {
            await sleep(backoffMs, signal);
            continue;
          }
          throw lastError;
        }

        if (!response.ok) {
          throw new Error(`HTTP ${response.status} error fetching ${url}`);
        }

        const text = await response.text();
        if (!text || text.trim().length === 0) {
          throw new Error(`Empty response received from ${url}`);
        }
        return text;
      } catch (err) {
        if (signal?.aborted || (err instanceof Error && err.name === 'AbortError')) {
          throw new Error('Cancelled');
        }
        lastError = err instanceof Error ? err : new Error(String(err));
        if (attempt < maxAttempts) {
          await sleep(800 * attempt, signal);
          continue;
        }
      }
    }

    throw lastError || new Error(`Failed to fetch ${url}`);
  }

  public async fetchBinary(url: string, signal?: AbortSignal): Promise<{ buffer: Buffer; contentType: string }> {
    const normalized = url.startsWith('//') ? `https:${url}` : url;
    const response = await this.fetchImpl(normalized, {
      headers: {
        'User-Agent': DEFAULT_HEADERS['User-Agent'],
        Cookie: 'over18=yes',
      },
      redirect: 'follow',
      signal,
    });

    if (!response.ok) {
      throw new Error(`HTTP ${response.status} fetching asset ${normalized}`);
    }

    const arrayBuffer = await response.arrayBuffer();
    const contentType = response.headers.get('content-type') || 'image/jpeg';
    return {
      buffer: Buffer.from(arrayBuffer),
      contentType,
    };
  }

  public parseTocPage(html: string, parsedUrl: ParsedSyosetuUrl): {
    title: string;
    author: string;
    synopsis: string;
    publicationStatus: PublicationStatus;
    isShortStory: boolean;
    tocPageCount: number;
    chapters: ChapterMeta[];
  } {
    const $ = getCheerio().load(html);

    const rawTitle =
      $('.p-novel__title').first().text().trim() ||
      $('.novel_title').first().text().trim() ||
      $('title').first().text().trim();

    if (!rawTitle) {
      throw new Error('Could not find novel title on page. The novel may be deleted or unavailable.');
    }

    let author = '';
    const authorEl = $('.p-novel__author, .novel_writername').first();
    if (authorEl.length > 0) {
      const linkAuthor = authorEl.find('a').first().text().trim();
      if (linkAuthor) {
        author = linkAuthor;
      } else {
        author = authorEl
          .text()
          .replace(/^作者\s*[：:]\s*/, '')
          .trim();
      }
    }
    if (!author) author = '作者不明';

    const synopsisEl = $('#novel_ex, .p-novel__summary').first();
    const synopsis = synopsisEl.length > 0 ? synopsisEl.text().trim() : '';

    // Detect pagination
    let tocPageCount = 1;
    const lastPager = $('.c-pager__item--last, .novelview_pager-last').first();
    const lastHref = lastPager.attr('href');
    if (lastHref) {
      const match = /[?&]p=(\d+)/.exec(lastHref);
      if (match) {
        tocPageCount = Math.max(1, Number(match[1]));
      }
    }

    // Parse episode list (modern & legacy Syosetu markup)
    const indexBox = $('.p-eplist, .index_box').first();
    const chapters: ChapterMeta[] = [];
    let currentArc: string | undefined;

    if (indexBox.length > 0) {
      indexBox.children().each((_, child) => {
        const el = $(child);
        const cls = el.attr('class') || '';

        if (cls.includes('chapter-title') || cls.includes('chapter_title')) {
          currentArc = el.text().trim() || undefined;
          return;
        }

        // Modern Syosetu wraps each episode in .p-eplist__sublist (or legacy dl.novel_sublist2)
        const subtitleLink = el.is('a')
          ? el
          : el.find('a.p-eplist__subtitle, .subtitle a').first();

        if (subtitleLink.length > 0) {
          const chTitle = subtitleLink.text().trim();
          const href = subtitleLink.attr('href') || '';
          const idxMatch = /\/(\d+)\/?$/.exec(href);
          const index = idxMatch ? Number(idxMatch[1]) : chapters.length + 1;

          const updateEl = el.find('.p-eplist__update, .long_update').first();
          let publishedAt: string | undefined;
          let updatedAt: string | undefined;
          if (updateEl.length > 0) {
            const revSpan = updateEl.find('span[title]').first();
            if (revSpan.length > 0) {
              updatedAt = (revSpan.attr('title') || '').replace(/改稿$/, '').trim();
            }
            const rawDateText = updateEl
              .clone()
              .children()
              .remove()
              .end()
              .text()
              .trim();
            if (rawDateText) {
              publishedAt = rawDateText;
            }
          }

          chapters.push({
            index,
            title: chTitle,
            arc: currentArc,
            publishedAt,
            updatedAt,
            cached: false,
          });
        }
      });

      // Fallback if children weren't flat
      if (chapters.length === 0) {
        indexBox.find('.p-eplist__chapter-title, .chapter_title, a.p-eplist__subtitle, .subtitle a').each((_, node) => {
          const el = $(node);
          const cls = el.attr('class') || '';
          if (cls.includes('chapter-title') || cls.includes('chapter_title')) {
            currentArc = el.text().trim() || undefined;
          } else {
            const href = el.attr('href') || '';
            const idxMatch = /\/(\d+)\/?$/.exec(href);
            const index = idxMatch ? Number(idxMatch[1]) : chapters.length + 1;
            chapters.push({
              index,
              title: el.text().trim(),
              arc: currentArc,
              cached: false,
            });
          }
        });
      }
    }

    // Detect short story (短編): no index list, but novel text is right on the main page
    const hasBodyOnMainPage = $('.js-novel-text, #novel_honbun').length > 0;
    const isShortStory = chapters.length === 0 && hasBodyOnMainPage;

    if (isShortStory) {
      chapters.push({
        index: 1,
        title: rawTitle,
        cached: false,
      });
    }

    // Detect publication status
    let publicationStatus: PublicationStatus = 'unknown';
    const fullText = $('.c-announce, .p-novel__announce, #novel_color').text();
    if (isShortStory) {
      publicationStatus = 'short_story';
    } else if (fullText.includes('完結済') || fullText.includes('完結')) {
      publicationStatus = 'completed';
    } else if (fullText.includes('連載中') || chapters.length > 0) {
      publicationStatus = 'ongoing';
    }

    return {
      title: rawTitle,
      author,
      synopsis,
      publicationStatus,
      isShortStory,
      tocPageCount,
      chapters,
    };
  }

  public async fetchNovelToc(
    urlOrCode: string,
    sourceSiteHint?: 'ncode' | 'novel18',
    signal?: AbortSignal,
    onPageProgress?: (page: number, totalPages: number) => void
  ): Promise<FetchedNovelToc> {
    const parsedUrl = parseSyosetuUrl(urlOrCode, sourceSiteHint);
    const firstPageHtml = await this.fetchHtml(`${parsedUrl.baseUrl}/`, signal);
    const first = this.parseTocPage(firstPageHtml, parsedUrl);

    onPageProgress?.(1, first.tocPageCount);

    const allChapters: ChapterMeta[] = [...first.chapters];
    let lastArc = allChapters.length > 0 ? allChapters[allChapters.length - 1].arc : undefined;

    if (first.tocPageCount > 1) {
      const pageNumbers = Array.from({ length: first.tocPageCount - 1 }, (_, i) => i + 2);
      const parsedPages = new Map<number, ChapterMeta[]>();
      const tocConcurrency = 3;
      let completedPages = 1;
      let cursor = 0;

      const worker = async () => {
        while (cursor < pageNumbers.length) {
          if (signal?.aborted) throw new Error('Cancelled');
          const p = pageNumbers[cursor++];
          const pageHtml = await this.fetchHtml(`${parsedUrl.baseUrl}/?p=${p}`, signal);
          const parsedPage = this.parseTocPage(pageHtml, parsedUrl);
          parsedPages.set(p, parsedPage.chapters);
          completedPages += 1;
          onPageProgress?.(completedPages, first.tocPageCount);
          if (this.requestDelayMs > 0 && cursor < pageNumbers.length) {
            await sleep(Math.min(this.requestDelayMs, 120), signal);
          }
        }
      };

      await Promise.all(
        Array.from({ length: Math.min(tocConcurrency, pageNumbers.length) }, () => worker())
      );

      for (const p of pageNumbers) {
        const pageChapters = parsedPages.get(p) || [];
        for (const ch of pageChapters) {
          if (!ch.arc && lastArc) {
            ch.arc = lastArc;
          } else if (ch.arc) {
            lastArc = ch.arc;
          }
          allChapters.push(ch);
        }
      }
    }

    // Ensure unique sorted by 1-based index
    const byIndex = new Map<number, ChapterMeta>();
    for (const ch of allChapters) {
      byIndex.set(ch.index, ch);
    }
    const sortedChapters = Array.from(byIndex.values()).sort((a, b) => a.index - b.index);

    return {
      seriesCode: parsedUrl.seriesCode,
      sourceSite: parsedUrl.sourceSite,
      url: `${parsedUrl.baseUrl}/`,
      title: first.title,
      author: first.author,
      synopsis: first.synopsis,
      publicationStatus: first.publicationStatus,
      isShortStory: first.isShortStory,
      chapters: sortedChapters,
      shortStoryHtml: first.isShortStory ? firstPageHtml : undefined,
    };
  }

  public async fetchOrLoadChapterHtml(options: {
    baseUrl: string;
    chapterIndex: number;
    cachePath: string;
    isShortStory?: boolean;
    preloadedShortStoryHtml?: string;
    signal?: AbortSignal;
  }): Promise<{ html: string; fromCache: boolean }> {
    const { baseUrl, chapterIndex, cachePath, isShortStory, preloadedShortStoryHtml, signal } = options;

    if (fs.existsSync(cachePath)) {
      try {
        if (fs.statSync(cachePath).size > 0) {
          return {
            html: fs.readFileSync(cachePath, 'utf-8'),
            fromCache: true,
          };
        }
      } catch {
        // Fall through to re-fetch if unreadable
      }
    }

    let html: string;
    if (isShortStory && preloadedShortStoryHtml) {
      html = preloadedShortStoryHtml;
    } else {
      const targetUrl = isShortStory ? `${baseUrl.replace(/\/$/, '')}/` : `${baseUrl.replace(/\/$/, '')}/${chapterIndex}/`;
      html = await this.fetchHtml(targetUrl, signal);
    }

    fs.mkdirSync(path.dirname(cachePath), { recursive: true });
    const tmpPath = `${cachePath}.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 7)}.tmp`;
    fs.writeFileSync(tmpPath, html, 'utf-8');
    fs.renameSync(tmpPath, cachePath);

    return { html, fromCache: false };
  }

  public parseChapterHtml(html: string, fallbackTitle: string): ParsedChapterContent {
    const $ = getCheerio().load(html);

    const title =
      $('.p-novel__title').first().text().trim() ||
      $('.novel_subtitle').first().text().trim() ||
      fallbackTitle;

    const imageUrls: string[] = [];
    const collectImages = (container: cheerio.Cheerio<any>) => {
      container.find('img').each((_, img) => {
        const src = $(img).attr('src');
        if (src) {
          const normalized = src.startsWith('//') ? `https:${src}` : src;
          imageUrls.push(normalized);
        }
      });
    };

    // Modern Syosetu distinguishes preface, main body, and afterword
    const prefaceEl = $('.p-novel__text--preface, #novel_p').first();
    const afterwordEl = $('.p-novel__text--afterword, #novel_a').first();

    let bodyEl = $('.p-novel__text')
      .filter((_, el) => {
        const cls = $(el).attr('class') || '';
        return !cls.includes('preface') && !cls.includes('afterword');
      })
      .first();

    if (bodyEl.length === 0) {
      bodyEl = $('#novel_honbun').first();
    }

    // Fallback: if neither modern nor legacy distinct containers matched, gather all .js-novel-text
    let prefaceHtml = '';
    let bodyHtml = '';
    let afterwordHtml = '';

    if (bodyEl.length > 0) {
      if (prefaceEl.length > 0) {
        collectImages(prefaceEl);
        prefaceHtml = prefaceEl.html() || '';
      }
      collectImages(bodyEl);
      bodyHtml = bodyEl.html() || '';
      if (afterwordEl.length > 0) {
        collectImages(afterwordEl);
        afterwordHtml = afterwordEl.html() || '';
      }
    } else {
      const allSections = $('.js-novel-text');
      const parts: string[] = [];
      allSections.each((_, sec) => {
        const s = $(sec);
        collectImages(s);
        parts.push(s.html() || '');
      });
      bodyHtml = parts.join('<hr/>');
    }

    return {
      title,
      prefaceHtml,
      bodyHtml,
      afterwordHtml,
      imageUrls,
    };
  }
}
