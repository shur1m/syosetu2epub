import fs from 'fs';
import os from 'os';
import path from 'path';
import { afterEach, describe, expect, it } from 'vitest';
import { createDefaultBuildOptions, LibraryStore } from '../src/main/services/libraryStore';
import {
  buildSyosetuApiUrl,
  SyosetuDiscoveryService,
} from '../src/main/services/syosetuDiscoveryService';
import { translate, TRANSLATIONS } from '../src/renderer/i18n/translations';

const tmpDirs: string[] = [];

function makeTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'syosetu-discover-test-'));
  tmpDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tmpDirs.length > 0) {
    fs.rmSync(tmpDirs.pop()!, { recursive: true, force: true });
  }
});

describe('SyosetuDiscoveryService', () => {
  it('builds official Syosetu and Novel18 API URLs with genre, popularity, tags, exclusions, and pagination', () => {
    const url = buildSyosetuApiUrl({
      site: 'ncode',
      genres: [201, 304],
      order: 'monthlypoint',
      novelType: 'er',
      word: '異世界転生',
      notword: 'ハーレム',
      tagsOnly: true,
      minLength: 100000,
      maxLength: 500000,
      isTensei: true,
      excludeGore: true,
      page: 2,
      limit: 20,
    });

    const parsed = new URL(url);
    expect(parsed.origin + parsed.pathname).toBe('https://api.syosetu.com/novelapi/api/');
    expect(parsed.searchParams.get('out')).toBe('json');
    expect(parsed.searchParams.get('genre')).toBe('201-304');
    expect(parsed.searchParams.get('order')).toBe('monthlypoint');
    expect(parsed.searchParams.get('type')).toBe('er');
    expect(parsed.searchParams.get('word')).toBe('異世界転生');
    expect(parsed.searchParams.get('notword')).toBe('ハーレム');
    expect(parsed.searchParams.get('keyword')).toBe('1');
    expect(parsed.searchParams.get('minlen')).toBe('100000');
    expect(parsed.searchParams.get('maxlen')).toBe('500000');
    expect(parsed.searchParams.get('istensei')).toBe('1');
    expect(parsed.searchParams.get('notzankoku')).toBe('1');
    expect(parsed.searchParams.get('st')).toBe('21');
    expect(parsed.searchParams.get('lim')).toBe('20');

    const r18Url = buildSyosetuApiUrl({
      site: 'novel18',
      nocGenres: [1, 4],
      order: 'favnovelcnt',
    });
    const parsedR18 = new URL(r18Url);
    expect(parsedR18.origin + parsedR18.pathname).toBe('https://api.syosetu.com/novel18api/api/');
    expect(parsedR18.searchParams.get('nocgenre')).toBe('1-4');
  });

  it('parses Syosetu API JSON responses, marks owned books, caches identical queries, and generates personalized recommendations', async () => {
    const dir = makeTempDir();
    const store = new LibraryStore(dir);
    const now = new Date().toISOString();

    store.upsertNovel({
      seriesCode: 'n4830bu',
      sourceSite: 'ncode',
      url: 'https://ncode.syosetu.com/n4830bu/',
      title: '本好きの下剋上',
      author: '香月美夜',
      synopsis: '',
      tags: ['ファンタジー', '異世界転生'],
      shelves: [],
      publicationStatus: 'completed',
      isShortStory: false,
      totalRemoteChapters: 677,
      cachedChapters: 677,
      builtChapters: 677,
      chapters: [],
      readingStatus: 'completed',
      currentChapter: 677,
      readingPercent: 100,
      rating: 5,
      notes: '',
      coverPalette: 'indigo',
      buildOptions: createDefaultBuildOptions(store.getSettings()),
      addedAt: now,
      updatedAt: now,
    });

    let fetchCalls = 0;
    const mockFetch = async () => {
      fetchCalls += 1;
      const body = [
        { allcount: 2 },
        {
          ncode: 'N4830BU',
          title: '本好きの下剋上',
          writer: '香月美夜',
          story: '本の物語',
          biggenre: 2,
          genre: 201,
          keyword: 'ファンタジー 異世界転生',
          novel_type: 1,
          end: 0,
          general_all_no: 677,
          length: 4400000,
          global_point: 1120000,
          fav_novel_cnt: 438000,
          review_cnt: 1200,
          general_lastup: '2017-03-12 12:00:00',
        },
        {
          ncode: 'N6316BN',
          title: '転生したらスライムだった件',
          writer: '伏瀬',
          story: 'スライム転生',
          biggenre: 2,
          genre: 201,
          keyword: '異世界転生 ファンタジー 建国',
          novel_type: 1,
          end: 0,
          general_all_no: 304,
          length: 1620000,
          global_point: 1024000,
          fav_novel_cnt: 412000,
          review_cnt: 940,
          general_lastup: '2024-11-10 18:00:00',
        },
      ];
      return new Response(JSON.stringify(body), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    };

    const service = new SyosetuDiscoveryService(store, { fetchImpl: mockFetch });

    // Search marks n4830bu as owned and n6316bn as not owned
    const searchRes = await service.search({ genres: [201], order: 'hyoka' });
    expect(searchRes.totalCount).toBe(2);
    expect(searchRes.items[0].alreadyInLibrary).toBe(true);
    expect(searchRes.items[1].alreadyInLibrary).toBe(false);
    expect(searchRes.items[1].tags).toEqual(['異世界転生', 'ファンタジー', '建国']);
    expect(fetchCalls).toBe(1);

    // Identical query hits 5-min cache
    await service.search({ genres: [201], order: 'hyoka' });
    expect(fetchCalls).toBe(1);

    // Personalized recommendations infer genre 201 + tags and exclude already-owned n4830bu
    const recs = await service.getPersonalizedRecommendations();
    expect(recs.basedOnGenres).toContain(201);
    expect(recs.basedOnTags).toContain('ファンタジー');
    expect(recs.items.some((i) => i.seriesCode === 'n4830bu')).toBe(false);
    expect(recs.items.some((i) => i.seriesCode === 'n6316bn')).toBe(true);
  });
});

describe('EN/JA i18n dictionary', () => {
  it('has complete, non-empty key parity between English and Japanese and interpolates variables', () => {
    const enKeys = Object.keys(TRANSLATIONS.en).sort();
    const jaKeys = Object.keys(TRANSLATIONS.ja).sort();
    expect(jaKeys).toEqual(enKeys);

    for (const k of enKeys as Array<keyof typeof TRANSLATIONS.en>) {
      expect(TRANSLATIONS.en[k].trim().length).toBeGreaterThan(0);
      expect(TRANSLATIONS.ja[k].trim().length).toBeGreaterThan(0);
    }

    expect(translate('en', 'badge.newChapters', { count: 5 })).toBe('+5 new');
    expect(translate('ja', 'badge.newChapters', { count: 5 })).toBe('+5話 新着');
  });
});
