import fs from 'fs';
import JSZip from 'jszip';
import os from 'os';
import path from 'path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  computeCoverCropRect,
  readImageDimensions,
} from '../src/main/services/coverService';
import { buildEbook, transformChapterFragment } from '../src/main/services/epubBuilder';
import { resolveAppPaths, ensureAppDirs, getChapterCachePath } from '../src/main/services/paths';
import { NovelRecord } from '../src/shared/types';

const tmpDirs: string[] = [];

function makeTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'syosetu-epub-test-'));
  tmpDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tmpDirs.length > 0) {
    const dir = tmpDirs.pop()!;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

function createSampleNovel(coverPath?: string): NovelRecord {
  const now = new Date().toISOString();
  return {
    seriesCode: 'n4242ab',
    sourceSite: 'ncode',
    url: 'https://ncode.syosetu.com/n4242ab/',
    title: '星降る図書館の司書',
    author: '星野光',
    synopsis: '星空の下にある不思議な図書館の物語。',
    tags: ['ファンタジー'],
    shelves: ['Favorites'],
    publicationStatus: 'ongoing',
    isShortStory: false,
    totalRemoteChapters: 2,
    cachedChapters: 2,
    builtChapters: 0,
    chapters: [
      { index: 1, title: '第1話　扉を開く', arc: '第一部　序章', cached: true },
      { index: 2, title: '第2話　星の本棚', arc: '第一部　序章', cached: true },
    ],
    readingStatus: 'reading',
    currentChapter: 1,
    readingPercent: 50,
    notes: '',
    coverPath,
    coverPalette: 'indigo',
    buildOptions: {
      writingDirection: 'vertical',
      spacingMode: 'smart',
      includePreface: true,
      includeAfterword: true,
      autoTateChuYoko: true,
      preferredFormat: 'kepub',
    },
    addedAt: now,
    updatedAt: now,
  };
}

describe('epubBuilder', () => {
  it('transforms smart/compact spacing, tate-chu-yoko, ruby preservation, and koboSpan wrapping', () => {
    const html = `
      <p id="L1">第12話の始まり！？</p>
      <p id="L2"><br></p>
      <p id="L3"><br></p>
      <p id="L4"><ruby>図書館<rt>としょかん</rt></ruby>は静かだった。夜が明ける。</p>
    `;

    const kepubOut = transformChapterFragment({
      rawHtml: html,
      spacingMode: 'smart',
      autoTateChuYoko: true,
      isVertical: true,
      isKepub: true,
      imagePathMap: new Map(),
      spanCounter: { paragraph: 0 },
    });

    expect(kepubOut).toContain('<span class="tcy">12</span>');
    expect(kepubOut).toContain('<span class="tcy">!?</span>');
    expect(kepubOut).toContain('class="koboSpan"');
    expect(kepubOut).toContain('<ruby>図書館<rt>としょかん</rt></ruby>');
    // Smart spacing collapses 2 consecutive blank <p><br/></p> into 1
    const emptyPMatches = kepubOut.match(/<p>\s*<br \/>\s*<\/p>/g) || [];
    expect(emptyPMatches.length).toBe(1);

    const compactOut = transformChapterFragment({
      rawHtml: html,
      spacingMode: 'compact',
      autoTateChuYoko: false,
      isVertical: false,
      isKepub: false,
      imagePathMap: new Map(),
      spanCounter: { paragraph: 0 },
    });

    expect(compactOut).not.toContain('<br');
    expect(compactOut).not.toContain('koboSpan');
  });

  it('builds a spec-compliant KEPUB with uncompressed mimetype first, Kobo cover metadata, and arc TOC', async () => {
    const dir = makeTempDir();
    const paths = resolveAppPaths(dir);
    ensureAppDirs(paths);

    // Create a minimal valid 1x1 PNG cover
    const pngBase64 =
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
    const coverPath = path.join(paths.coversDir, 'n4242ab.png');
    fs.writeFileSync(coverPath, Buffer.from(pngBase64, 'base64'));

    const ch1Path = getChapterCachePath(paths, 'n4242ab', 1);
    const ch2Path = getChapterCachePath(paths, 'n4242ab', 2);
    fs.mkdirSync(path.dirname(ch1Path), { recursive: true });
    fs.writeFileSync(
      ch1Path,
      `<h1 class="p-novel__title">第1話　扉を開く</h1>
       <div class="js-novel-text p-novel__text p-novel__text--preface"><p>ようこそ。</p></div>
       <div class="js-novel-text p-novel__text"><p>15歳の少年は扉を開いた。</p></div>
       <div class="js-novel-text p-novel__text p-novel__text--afterword"><p>また次回。</p></div>`,
      'utf-8'
    );
    fs.writeFileSync(
      ch2Path,
      `<h1 class="p-novel__title">第2話　星の本棚</h1>
       <div class="js-novel-text p-novel__text"><p>星明かりが本棚を照らす。</p></div>`,
      'utf-8'
    );

    const novel = createSampleNovel(coverPath);
    const res = await buildEbook({
      novel,
      paths,
      format: 'kepub',
    });

    expect(res.outputPath.endsWith('.kepub.epub')).toBe(true);
    expect(res.chapterCount).toBe(2);
    expect(res.hasCover).toBe(true);
    expect(fs.existsSync(res.outputPath)).toBe(true);

    const rawBuf = fs.readFileSync(res.outputPath);
    // EPUB3 spec check: first local file header in ZIP is uncompressed "mimetype"
    expect(rawBuf.subarray(30, 38).toString('ascii')).toBe('mimetype');
    expect(rawBuf.subarray(38, 58).toString('ascii')).toBe('application/epub+zip');

    const zip = await JSZip.loadAsync(rawBuf);
    const opf = await zip.file('OEBPS/content.opf')!.async('string');
    const coverXhtml = await zip.file('OEBPS/cover.xhtml')!.async('string');
    const navXhtml = await zip.file('OEBPS/nav.xhtml')!.async('string');
    const tocNcx = await zip.file('OEBPS/toc.ncx')!.async('string');
    const ch1Xhtml = await zip.file('OEBPS/ch_1.xhtml')!.async('string');

    expect(opf).toContain('properties="cover-image"');
    expect(opf).toContain('<meta name="cover" content="cover-image" />');
    expect(opf).toContain('page-progression-direction="rtl"');
    expect(opf).toContain('<dc:description>星空の下にある不思議な図書館の物語。</dc:description>');
    expect(coverXhtml).toContain('images/cover.png');
    expect(navXhtml).toContain('第一部　序章');
    expect(tocNcx).toContain('第一部　序章');
    expect(ch1Xhtml).toContain('id="book-columns"');
    expect(ch1Xhtml).toContain('class="koboSpan"');
    expect(ch1Xhtml).toContain('<span class="tcy">15</span>');
    expect(ch1Xhtml).toContain('前書き');
    expect(ch1Xhtml).toContain('後書き');
  });

  it('builds horizontal standard EPUB without preface/afterword when toggled off', async () => {
    const dir = makeTempDir();
    const paths = resolveAppPaths(dir);
    ensureAppDirs(paths);

    const ch1Path = getChapterCachePath(paths, 'n4242ab', 1);
    fs.mkdirSync(path.dirname(ch1Path), { recursive: true });
    fs.writeFileSync(
      ch1Path,
      `<h1 class="p-novel__title">第1話</h1>
       <div class="js-novel-text p-novel__text p-novel__text--preface"><p>前書き非表示テスト</p></div>
       <div class="js-novel-text p-novel__text"><p>本文のみ表示テスト。</p></div>`,
      'utf-8'
    );

    const novel = createSampleNovel();
    novel.chapters = [{ index: 1, title: '第1話', cached: true }];
    const res = await buildEbook({
      novel,
      paths,
      format: 'epub',
      options: {
        writingDirection: 'horizontal',
        includePreface: false,
        includeAfterword: false,
      },
    });

    expect(res.outputPath.endsWith('.epub')).toBe(true);
    expect(res.outputPath.endsWith('.kepub.epub')).toBe(false);

    const zip = await JSZip.loadAsync(fs.readFileSync(res.outputPath));
    const opf = await zip.file('OEBPS/content.opf')!.async('string');
    const ch1 = await zip.file('OEBPS/ch_1.xhtml')!.async('string');

    expect(opf).toContain('page-progression-direction="ltr"');
    expect(ch1).toContain('class="horizontal"');
    expect(ch1).not.toContain('前書き非表示テスト');
    expect(ch1).not.toContain('koboSpan');
  });

  it('formats KEPUB titlepage cleanly without horizontal overflow and matches actual cover dimensions', async () => {
    const dir = makeTempDir();
    const paths = resolveAppPaths(dir);
    ensureAppDirs(paths);

    // 1x1 PNG cover (actual dimensions 1x1, not 800x1200)
    const pngBase64 =
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
    const coverPath = path.join(paths.coversDir, 'n4242ab.png');
    fs.writeFileSync(coverPath, Buffer.from(pngBase64, 'base64'));

    const ch1Path = getChapterCachePath(paths, 'n4242ab', 1);
    fs.mkdirSync(path.dirname(ch1Path), { recursive: true });
    fs.writeFileSync(
      ch1Path,
      `<h1 class="p-novel__title">第1話</h1><div class="js-novel-text"><p>本文テスト。</p></div>`,
      'utf-8'
    );

    const novel = createSampleNovel(coverPath);
    novel.chapters = [{ index: 1, title: '第1話', cached: true }];
    novel.synopsis =
      '\n第一段落のあらすじ。\n\n\n第二段落：https://example.com/very-long-unbroken-url-that-must-wrap\n';

    const res = await buildEbook({ novel, paths, format: 'kepub' });
    const zip = await JSZip.loadAsync(fs.readFileSync(res.outputPath));

    const titlepageXhtml = await zip.file('OEBPS/titlepage.xhtml')!.async('string');
    const titlepageCss = await zip.file('OEBPS/titlepage.css')!.async('string');
    const coverXhtml = await zip.file('OEBPS/cover.xhtml')!.async('string');
    const navXhtml = await zip.file('OEBPS/nav.xhtml')!.async('string');

    // KEPUB pagination wrappers & koboSpan on titlepage and nav
    expect(titlepageXhtml).toContain('id="book-columns"');
    expect(titlepageXhtml).toContain('id="book-inner"');
    expect(titlepageXhtml).toContain('class="koboSpan"');
    expect(navXhtml).toContain('id="book-columns"');

    // Synopsis split into paragraphs with collapsed blank lines
    expect(titlepageXhtml).toContain('第一段落のあらすじ。');
    expect(titlepageXhtml).toContain('<p class="synopsis-spacer"><br /></p>');
    expect(titlepageXhtml).toContain('https://example.com/very-long-unbroken-url-that-must-wrap');

    // Titlepage CSS avoids body % padding and pre-wrap overflow
    expect(titlepageCss).toContain('-webkit-writing-mode: horizontal-tb;');
    expect(titlepageCss).toContain('padding: 0;');
    expect(titlepageCss).toContain('overflow-wrap: break-word;');
    expect(titlepageCss).not.toContain('padding: 8% 10%');
    expect(titlepageCss).not.toContain('white-space: pre-wrap');

    // Cover SVG uses actual image dimensions (1x1) rather than hardcoded 800x1200
    expect(coverXhtml).toContain('viewBox="0 0 1 1"');
    expect(coverXhtml).toContain('width="1" height="1"');
  });

  it('computes vertical crop for overly tall covers and reads image header dimensions', () => {
    // Standard 2:3 cover needs no crop
    expect(computeCoverCropRect(800, 1200)).toBeNull();
    // Square or wide cover needs no crop
    expect(computeCoverCropRect(1000, 1000)).toBeNull();
    // Tall 9:16 phone image (1080x1920, ratio 1.78) gets cropped to 1080x1620 (ratio 1.5)
    const crop = computeCoverCropRect(1080, 1920);
    expect(crop).not.toBeNull();
    expect(crop!.width).toBe(1080);
    expect(crop!.height).toBe(1620);
    expect(crop!.x).toBe(0);
    expect(crop!.y).toBe(Math.round((1920 - 1620) * 0.35));

    // PNG header dimension reading
    const pngBuf = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
      'base64'
    );
    expect(readImageDimensions(pngBuf, '.png')).toEqual({ width: 1, height: 1 });

    // SVG viewBox dimension reading
    const svgBuf = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 900"></svg>');
    expect(readImageDimensions(svgBuf, '.svg')).toEqual({ width: 600, height: 900 });
  });
});
