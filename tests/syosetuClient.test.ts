import { describe, expect, it } from 'vitest';
import { parseSyosetuUrl, SyosetuClient } from '../src/main/services/syosetuClient';

describe('SyosetuClient', () => {
  it('parses full URLs, chapter URLs, bare codes, and novel18 links', () => {
    expect(parseSyosetuUrl('https://ncode.syosetu.com/n4830bu/')).toEqual({
      seriesCode: 'n4830bu',
      sourceSite: 'ncode',
      baseUrl: 'https://ncode.syosetu.com/n4830bu',
    });

    expect(parseSyosetuUrl('https://ncode.syosetu.com/n4830bu/12/')).toEqual({
      seriesCode: 'n4830bu',
      sourceSite: 'ncode',
      baseUrl: 'https://ncode.syosetu.com/n4830bu',
    });

    expect(parseSyosetuUrl('https://novel18.syosetu.com/n9999zz/')).toEqual({
      seriesCode: 'n9999zz',
      sourceSite: 'novel18',
      baseUrl: 'https://novel18.syosetu.com/n9999zz',
    });

    expect(parseSyosetuUrl('N1234AB', 'ncode')).toEqual({
      seriesCode: 'n1234ab',
      sourceSite: 'ncode',
      baseUrl: 'https://ncode.syosetu.com/n1234ab',
    });

    expect(() => parseSyosetuUrl('https://example.com/foo')).toThrow();
  });

  it('parses modern Syosetu TOC with arcs, synopsis, dates, and pagination', () => {
    const html = `
      <html><body>
        <div class="p-novel__title">テスト異世界物語</div>
        <div class="p-novel__author">作者：<a href="/user/1">山田太郎</a></div>
        <div id="novel_ex">これはあらすじのテストです。</div>
        <div class="c-announce">連載中(全200部分)</div>
        <div class="p-eplist">
          <div class="p-eplist__chapter-title">第一章　旅立ち</div>
          <div class="p-eplist__sublist">
            <a href="/n1234ab/1/" class="p-eplist__subtitle">第1話　朝</a>
            <div class="p-eplist__update">2025/01/01 10:00<span title="2025/01/02 12:00 改稿">（改）</span></div>
          </div>
          <div class="p-eplist__sublist">
            <a href="/n1234ab/2/" class="p-eplist__subtitle">第2話　昼</a>
            <div class="p-eplist__update">2025/01/03 10:00</div>
          </div>
        </div>
        <a class="c-pager__item--last" href="/n1234ab/?p=3">最後へ</a>
      </body></html>
    `;

    const client = new SyosetuClient({ requestDelayMs: 0 });
    const parsed = client.parseTocPage(html, parseSyosetuUrl('n1234ab'));

    expect(parsed.title).toBe('テスト異世界物語');
    expect(parsed.author).toBe('山田太郎');
    expect(parsed.synopsis).toBe('これはあらすじのテストです。');
    expect(parsed.publicationStatus).toBe('ongoing');
    expect(parsed.isShortStory).toBe(false);
    expect(parsed.tocPageCount).toBe(3);
    expect(parsed.chapters).toHaveLength(2);
    expect(parsed.chapters[0]).toMatchObject({
      index: 1,
      title: '第1話　朝',
      arc: '第一章　旅立ち',
      publishedAt: '2025/01/01 10:00',
      updatedAt: '2025/01/02 12:00',
    });
  });

  it('detects single-page short stories (短編)', () => {
    const html = `
      <html><body>
        <h1 class="p-novel__title">雨の日の短編</h1>
        <div class="p-novel__author">作者：佐藤花子</div>
        <div class="js-novel-text p-novel__text"><p>静かな雨が降っていた。</p></div>
      </body></html>
    `;
    const client = new SyosetuClient({ requestDelayMs: 0 });
    const parsed = client.parseTocPage(html, parseSyosetuUrl('n7777aa'));

    expect(parsed.isShortStory).toBe(true);
    expect(parsed.publicationStatus).toBe('short_story');
    expect(parsed.chapters).toHaveLength(1);
    expect(parsed.chapters[0].title).toBe('雨の日の短編');
  });

  it('extracts preface, main body, afterword, and protocol-relative images from chapter HTML', () => {
    const chapterHtml = `
      <html><body>
        <h1 class="p-novel__title">第1話　出会い</h1>
        <div class="js-novel-text p-novel__text p-novel__text--preface"><p>前書きです。</p></div>
        <div class="js-novel-text p-novel__text">
          <p>本文の<ruby>漢字<rt>かんじ</rt></ruby>です。</p>
          <p><img src="//img.syosetu.com/sample.jpg" /></p>
        </div>
        <div class="js-novel-text p-novel__text p-novel__text--afterword"><p>後書きです。</p></div>
      </body></html>
    `;
    const client = new SyosetuClient({ requestDelayMs: 0 });
    const parsed = client.parseChapterHtml(chapterHtml, 'Fallback');

    expect(parsed.title).toBe('第1話　出会い');
    expect(parsed.prefaceHtml).toContain('前書きです');
    expect(parsed.bodyHtml).toContain('<ruby>漢字<rt>かんじ</rt></ruby>');
    expect(parsed.afterwordHtml).toContain('後書きです');
    expect(parsed.imageUrls).toEqual(['https://img.syosetu.com/sample.jpg']);
  });
});
