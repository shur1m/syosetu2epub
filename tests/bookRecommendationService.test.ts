import fs from 'fs';
import os from 'os';
import path from 'path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  BookRecommendationService,
  parseBunshunAwardListHtml,
  parseHontaiYearHtml,
  parseTohanBestsellersHtml,
  parseWikipediaAwardHtml,
} from '../src/main/services/bookRecommendationService';
import { BookmeterService } from '../src/main/services/bookmeterService';
import { LibraryStore } from '../src/main/services/libraryStore';
import { SyosetuDiscoveryService } from '../src/main/services/syosetuDiscoveryService';

const tempDirs: string[] = [];

function createTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'syosetu-recs-test-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('Japanese book recommendation parsers', () => {
  it('parses Hontai (本屋大賞) year page entries', () => {
    const html = `
      <ul>
        <li class="book-box">2位419.5点 熟柿 佐藤正午（著） KADOKAWA</li>
        <li class="book-box">3位404.5点 PRIZE―プライズ― 村山由佳（著） 文藝春秋</li>
      </ul>
    `;
    const items = parseHontaiYearHtml(html, '2026年');
    expect(items).toHaveLength(2);
    expect(items[0].title).toBe('熟柿');
    expect(items[0].author).toBe('佐藤正午');
    expect(items[0].publisher).toBe('KADOKAWA');
    expect(items[0].awardBadge).toContain('本屋大賞 2026年 2位');
  });

  it('parses Bunshun Naoki/Akutagawa official list HTML and skips empty winners', () => {
    const html = `
      <dl>
        <dt><span class="no">回</span><span class="year">受賞年</span></dt>
        <dd><span class="name">受賞者</span><span class="title">受賞作</span></dd>
        <dt><span class="no">175</span><span class="year">2026上</span></dt>
        <dd><span class="name"><a href="175.html">朝倉かすみ</a></span><span class="title">けんぐゎい</span><span class="magazine">光文社</span></dd>
        <dt><span class="no">173</span><span class="year">2025上</span></dt>
        <dd><span class="name">なし</span><span class="title"></span></dd>
      </dl>
    `;
    const items = parseBunshunAwardListHtml(html, 'naoki');
    expect(items).toHaveLength(1);
    expect(items[0].title).toBe('けんぐゎい');
    expect(items[0].author).toBe('朝倉かすみ');
    expect(items[0].awardBadge).toBe('第175回 直木賞 (2026上)');
  });

  it('parses Tohan bestsellers HTML and filters out calendars/年賀状', () => {
    const html = `
      <div>
        <h3 class="ttl-cmn-04">あっという間にかんたん年賀状 2027年版</h3>
        <p class="txt-s-02">編集部</p>
      </div>
      <div>
        <h3 class="ttl-cmn-04">カフネ</h3>
        <p class="txt-s-02">阿部暁子／著</p>
        <p class="txt-s-02">講談社</p>
        <a href="https://www.e-hon.ne.jp/bec/SA/Detail?refISBN=978-4-06-535026-3">detail</a>
      </div>
    `;
    const items = parseTohanBestsellersHtml(html);
    expect(items).toHaveLength(1);
    expect(items[0].title).toBe('カフネ');
    expect(items[0].author).toBe('阿部暁子');
    expect(items[0].isbn).toBe('9784065350263');
  });

  it('parses Japanese Wikipedia award wikitables newest-first', () => {
    const html = `
      <table class="wikitable">
        <tr><th>年</th><th>作品名</th><th>著者</th></tr>
        <tr><td>2022年</td><td>『黒牢城』[1]</td><td>米澤穂信</td></tr>
        <tr><td>2023年</td><td>『方舟』</td><td>夕木春央</td></tr>
      </table>
    `;
    const items = parseWikipediaAwardHtml(html, {
      sourceId: 'wiki_mystery',
      sourceLabel: 'このミス',
      reason: 'このミステリーがすごい！注目作',
    });
    expect(items).toHaveLength(2);
    expect(items[0].title).toBe('方舟');
    expect(items[0].author).toBe('夕木春央');
    expect(items[1].title).toBe('黒牢城');
  });
});

describe('BookRecommendationService pagination, shuffle, and dismissal', () => {
  it('excludes owned, dismissed, and previously shown items and supports pagination', async () => {
    const dir = createTempDir();
    const store = new LibraryStore(dir);
    const mockFetch = async (url: string) => {
      if (url.includes('bunshun.co.jp/shinkoukai/award/naoki')) {
        const html = `
          <dl>
            <dt><span class="no">175</span><span class="year">2026上</span></dt>
            <dd><span class="name">著者A</span><span class="title">作品A</span><span class="magazine">出版社A</span></dd>
            <dt><span class="no">174</span><span class="year">2025下</span></dt>
            <dd><span class="name">著者B</span><span class="title">作品B</span><span class="magazine">出版社B</span></dd>
            <dt><span class="no">172</span><span class="year">2024下</span></dt>
            <dd><span class="name">著者C</span><span class="title">作品C</span><span class="magazine">出版社C</span></dd>
            <dt><span class="no">171</span><span class="year">2024上</span></dt>
            <dd><span class="name">著者D</span><span class="title">作品D</span><span class="magazine">出版社D</span></dd>
            <dt><span class="no">170</span><span class="year">2023下</span></dt>
            <dd><span class="name">著者E</span><span class="title">作品E</span><span class="magazine">出版社E</span></dd>
          </dl>
        `;
        return new Response(html, { status: 200 });
      }
      if (url.includes('bookmeter.com/search')) {
        return new Response('<html></html>', { status: 200 });
      }
      return new Response('<html></html>', { status: 200 });
    };

    const bmService = new BookmeterService(store, { fetchImpl: mockFetch, pageDelayMs: 0 });
    const recService = new BookRecommendationService(bmService, { fetchImpl: mockFetch });

    const page1 = await recService.getRecommendations({
      category: 'awards',
      page: 1,
      limit: 4,
      seed: 1,
    });
    expect(page1.items).toHaveLength(4);
    expect(page1.hasMore).toBe(true);

    const dismissedId = page1.items[0].id;
    const pageAfterDismiss = await recService.getRecommendations({
      category: 'awards',
      page: 1,
      limit: 4,
      seed: 2,
      dismissedIds: [dismissedId],
    });
    expect(pageAfterDismiss.items.some((i) => i.id === dismissedId)).toBe(false);
  });
});

describe('SyosetuDiscoveryService upgraded recommendations', () => {
  it('supports mode, seed rotation, excludeCodes, and attaches recommendation reasons', async () => {
    const dir = createTempDir();
    const store = new LibraryStore(dir);
    const mockFetch = async () => {
      const payload = [
        { allcount: 50 },
        {
          ncode: 'n1111aa',
          title: '完結名作ファンタジー',
          writer: '作者1',
          story: 'あらすじ1',
          genre: 201,
          keyword: 'ファンタジー 完結',
          novel_type: 1,
          end: 0,
          general_all_no: 80,
          length: 200000,
          global_point: 90000,
          fav_novel_cnt: 30000,
          review_cnt: 50,
        },
        {
          ncode: 'n2222bb',
          title: '別の名作',
          writer: '作者2',
          story: 'あらすじ2',
          genre: 201,
          keyword: '異世界 魔法',
          novel_type: 1,
          end: 0,
          general_all_no: 120,
          length: 400000,
          global_point: 80000,
          fav_novel_cnt: 25000,
          review_cnt: 30,
        },
      ];
      return new Response(JSON.stringify(payload), { status: 200 });
    };

    const service = new SyosetuDiscoveryService(store, { fetchImpl: mockFetch });
    const res = await service.getPersonalizedRecommendations({
      site: 'ncode',
      mode: 'completed_gems',
      page: 1,
      seed: 2,
      excludeCodes: ['n1111aa'],
    });

    expect(res.items.some((i) => i.seriesCode === 'n1111aa')).toBe(false);
    expect(res.items.some((i) => i.seriesCode === 'n2222bb')).toBe(true);
    expect(res.items[0].reason).toBeTruthy();
    expect(res.mode).toBe('completed_gems');
  });
});
