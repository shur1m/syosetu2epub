import type * as cheerio from 'cheerio';
import fs from 'fs';
import path from 'path';
import {
  ChapterMeta,
  ExportFormat,
  NovelBuildOptions,
  NovelRecord,
  SpacingMode,
} from '../../shared/types';
import { getMimeTypeForPath, normalizeCoverForEbook } from './coverService';
import { getCheerio, getJSZip } from './lazyDeps';
import {
  AppPaths,
  ensureAppDirs,
  getChapterCachePath,
  getNovelImagesCacheDir,
  sanitizeFilename,
} from './paths';
import { SyosetuClient } from './syosetuClient';

export interface BuildEbookParams {
  novel: NovelRecord;
  paths: AppPaths;
  format: ExportFormat;
  options?: Partial<NovelBuildOptions>;
  outputPath?: string;
  client?: SyosetuClient;
  downloadMissingImages?: boolean;
  onProgress?: (current: number, total: number, message: string) => void;
}

export interface BuildEbookResult {
  outputPath: string;
  format: ExportFormat;
  chapterCount: number;
  imageCount: number;
  hasCover: boolean;
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function hashShort(input: string): string {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36);
}

/**
 * Cleans Syosetu HTML fragments into valid XHTML for EPUB3/KEPUB readers.
 * Handles spacingMode (original, smart, compact), auto tate-chu-yoko in vertical mode,
 * image rewriting, and KEPUB koboSpan sentence wrapping.
 */
export function transformChapterFragment(params: {
  rawHtml: string;
  spacingMode: SpacingMode;
  autoTateChuYoko: boolean;
  isVertical: boolean;
  isKepub: boolean;
  imagePathMap: Map<string, string>; // normalized remote url -> relative epub path (e.g. "images/img_1.jpg")
  spanCounter: { paragraph: number };
}): string {
  const { rawHtml, spacingMode, autoTateChuYoko, isVertical, isKepub, imagePathMap, spanCounter } = params;
  if (!rawHtml || !rawHtml.trim()) return '';

  const $ = getCheerio().load(`<div id="__root__">${rawHtml}</div>`, { xml: false });
  const root = $('#__root__');

  // Remove script/style/iframe if any
  root.find('script, style, iframe, noscript').remove();

  // Rewrite links
  root.find('a').each((_, el) => {
    const a = $(el);
    const href = a.attr('href');
    if (href && href.startsWith('//')) {
      a.attr('href', `https:${href}`);
    }
  });

  // Rewrite images to local EPUB paths
  root.find('img').each((_, el) => {
    const img = $(el);
    const rawSrc = img.attr('src') || '';
    const normalized = rawSrc.startsWith('//') ? `https:${rawSrc}` : rawSrc;
    const localHref = imagePathMap.get(normalized);
    if (localHref) {
      img.attr('src', localHref);
      if (!img.attr('alt')) {
        img.attr('alt', '挿絵');
      }
      img.removeAttr('loading');
      img.removeAttr('srcset');
    } else {
      img.remove();
    }
  });

  // Handle spacing mode
  if (spacingMode === 'compact') {
    root.find('br').remove();
    root.find('p').each((_, el) => {
      const p = $(el);
      if (p.find('img').length === 0 && p.text().replace(/[\s\u3000\u00a0]/g, '').length === 0) {
        p.remove();
      }
    });
  } else if (spacingMode === 'smart') {
    let consecutiveEmpty = 0;
    root.children('p').each((_, el) => {
      const p = $(el);
      const isEmpty =
        p.find('img').length === 0 && p.text().replace(/[\s\u3000\u00a0]/g, '').length === 0;
      if (isEmpty) {
        consecutiveEmpty += 1;
        if (consecutiveEmpty > 1) {
          p.remove();
        }
      } else {
        consecutiveEmpty = 0;
      }
    });
  }

  // Strip Syosetu inline id attributes like id="L12" so Kobo/EPUB IDs stay clean and unique
  root.find('p').removeAttr('id');

  // Auto Tate-chu-yoko (縦中横) for 2-digit numbers & !?/!! in vertical mode
  if (autoTateChuYoko && isVertical) {
    applyTateChuYoko($, root[0]);
  }

  // Wrap text segments in Kobo koboSpan elements for KEPUB format
  if (isKepub) {
    applyKoboSpans($, root[0], spanCounter);
  }

  // Serialize to strict XHTML (self-closing <br/>, <hr/>, <img/>, proper XML entities)
  const serialized = serializeNodeToXhtml(root[0]);
  return serialized;
}

function applyTateChuYoko($: cheerio.CheerioAPI, node: any): void {
  if (!node || !node.children) return;
  const tagName = (node.name || '').toLowerCase();
  // Never transform inside ruby/rt/code/pre or existing .tcy
  if (tagName === 'rt' || tagName === 'rp' || tagName === 'code' || tagName === 'pre') {
    return;
  }
  if (node.attribs?.class && String(node.attribs.class).includes('tcy')) {
    return;
  }

  const children = [...node.children];
  for (const child of children) {
    if (child.type === 'text' && typeof child.data === 'string') {
      const text: string = child.data;
      // Match standalone 2-digit ASCII numbers or 2-character !?/!!/！？/！！ pairs
      const regex = /(?<![0-9A-Za-z])(\d{2})(?![0-9A-Za-z])|([!?！？]{2})/g;
      if (regex.test(text)) {
        const replaced = text.replace(
          /(?<![0-9A-Za-z])(\d{2})(?![0-9A-Za-z])|([!?！？]{2})/g,
          (match) => {
            const normalized = match.replace(/！/g, '!').replace(/？/g, '?');
            return `<span class="tcy">${escapeXml(normalized)}</span>`;
          }
        );
        $(child).replaceWith(replaced);
      }
    } else if (child.type === 'tag') {
      applyTateChuYoko($, child);
    }
  }
}

function applyKoboSpans(
  $: cheerio.CheerioAPI,
  rootNode: any,
  counter: { paragraph: number }
): void {
  const blockTags = new Set(['p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'li', 'blockquote', 'div']);

  const wrapBlock = (blockNode: any) => {
    counter.paragraph += 1;
    const pIdx = counter.paragraph;
    let segIdx = 0;

    const visitInline = (node: any) => {
      if (!node || !node.children) return;
      const children = [...node.children];
      for (const child of children) {
        if (child.type === 'text' && typeof child.data === 'string') {
          const text: string = child.data;
          if (text.trim().length === 0) continue;
          // Split by Japanese/Western sentence terminators while keeping punctuation
          const sentences = text.match(/[^。！？.!?\n]+[。！？.!?\n]*|[。！？.!?]+/g) || [text];
          const html = sentences
            .map((seg) => {
              if (seg.length === 0) return '';
              segIdx += 1;
              return `<span class="koboSpan" id="kobo.${pIdx}.${segIdx}">${escapeXml(seg)}</span>`;
            })
            .join('');
          $(child).replaceWith(html);
        } else if (child.type === 'tag') {
          const tag = (child.name || '').toLowerCase();
          // Keep ruby and tcy elements intact inside a single koboSpan
          if (tag === 'ruby' || (child.attribs?.class && String(child.attribs.class).includes('tcy'))) {
            segIdx += 1;
            const inner = serializeSingleTagToXhtml(child);
            $(child).replaceWith(`<span class="koboSpan" id="kobo.${pIdx}.${segIdx}">${inner}</span>`);
          } else if (tag === 'img') {
            segIdx += 1;
            const inner = serializeSingleTagToXhtml(child);
            $(child).replaceWith(`<span class="koboSpan" id="kobo.${pIdx}.${segIdx}">${inner}</span>`);
          } else if (tag !== 'br' && tag !== 'hr') {
            visitInline(child);
          }
        }
      }
    };

    visitInline(blockNode);
  };

  const walk = (node: any) => {
    if (!node || !node.children) return;
    for (const child of [...node.children]) {
      if (child.type === 'tag') {
        const tag = (child.name || '').toLowerCase();
        const hasBlockChildren = (child.children || []).some(
          (c: any) => c.type === 'tag' && blockTags.has((c.name || '').toLowerCase())
        );
        if (blockTags.has(tag) && !hasBlockChildren) {
          wrapBlock(child);
        } else {
          walk(child);
        }
      }
    }
  };

  walk(rootNode);
}

const VOID_ELEMENTS = new Set([
  'area',
  'base',
  'br',
  'col',
  'embed',
  'hr',
  'img',
  'input',
  'link',
  'meta',
  'param',
  'source',
  'track',
  'wbr',
]);

function serializeSingleTagToXhtml(node: any): string {
  const tag = (node.name || '').toLowerCase();
  if (!tag) return '';
  const attrs = Object.entries(node.attribs || {})
    .filter(([k]) => /^[a-zA-Z_:][a-zA-Z0-9_.:-]*$/.test(k))
    .map(([k, v]) => ` ${k}="${escapeXml(String(v))}"`)
    .join('');

  if (VOID_ELEMENTS.has(tag)) {
    return `<${tag}${attrs} />`;
  }
  const inner = (node.children || []).map(serializeAnyNodeToXhtml).join('');
  return `<${tag}${attrs}>${inner}</${tag}>`;
}

function serializeAnyNodeToXhtml(node: any): string {
  if (!node) return '';
  if (node.type === 'text') {
    return escapeXml(String(node.data || '').replace(/\u00a0/g, '&#160;'));
  }
  if (node.type === 'tag') {
    return serializeSingleTagToXhtml(node);
  }
  return '';
}

function serializeNodeToXhtml(rootNode: any): string {
  return (rootNode.children || []).map(serializeAnyNodeToXhtml).join('\n');
}

const EPUB_STYLE_CSS = `@charset "UTF-8";
@namespace "http://www.w3.org/1999/xhtml";
@namespace epub "http://www.idpf.org/2007/ops";

@page {
  margin: 3% 4%;
}

html {
  -ms-writing-mode: tb-rl;
  -epub-writing-mode: vertical-rl;
  -webkit-writing-mode: vertical-rl;
  writing-mode: vertical-rl;
  font-family: "Hiragino Mincho ProN", "Yu Mincho", "Noto Serif JP", serif;
  line-height: 1.85;
  text-align: justify;
}

html.horizontal {
  -ms-writing-mode: lr-tb;
  -epub-writing-mode: horizontal-tb;
  -webkit-writing-mode: horizontal-tb;
  writing-mode: horizontal-tb;
}

body {
  margin: 0;
  padding: 0;
  text-justify: inter-ideograph;
  word-wrap: break-word;
  overflow-wrap: break-word;
}

h1, h2, h3, h4 {
  font-weight: bold;
  color: inherit;
}

h2.chapter-heading {
  font-size: 1.35em;
  margin-block-start: 0.8em;
  margin-block-end: 1.4em;
  page-break-after: avoid;
}

p {
  margin: 0;
  text-indent: 0;
}

hr.section-sep {
  border: none;
  margin: 1.2em;
}

aside.author-note {
  font-size: 0.9em;
  opacity: 0.88;
  margin-block: 1em;
  padding-inline: 0.6em;
  border-inline-start: 2px solid #999;
}

aside.author-note .note-label {
  font-size: 0.82em;
  font-weight: bold;
  opacity: 0.7;
  margin-block-end: 0.4em;
}

img {
  width: auto;
  height: auto;
  max-width: 100%;
  max-height: 92vh;
  display: block;
  margin: 0.8em auto;
}

rt {
  font-size: 0.55em;
}

.tcy {
  -epub-text-combine: horizontal;
  -webkit-text-combine: horizontal;
  -ms-text-combine-horizontal: all;
  text-combine-horizontal: all;
  text-combine-upright: all;
}

em {
  font-style: normal;
  -epub-text-emphasis-style: filled sesame;
  text-emphasis-style: filled sesame;
}

nav#toc ol {
  list-style-type: none;
  padding: 0;
}

nav#toc li.arc-item > span {
  font-weight: bold;
  display: inline-block;
  margin-block-start: 0.8em;
}

nav#toc ol.arc-chapters {
  padding-inline-start: 1.2em;
}
`;

const TITLEPAGE_CSS = `@charset "UTF-8";
@namespace "http://www.w3.org/1999/xhtml";
@namespace epub "http://www.idpf.org/2007/ops";

@page {
  margin: 3% 4%;
}

html {
  -ms-writing-mode: lr-tb;
  -epub-writing-mode: horizontal-tb;
  -webkit-writing-mode: horizontal-tb;
  writing-mode: horizontal-tb;
  direction: ltr;
  font-family: "Hiragino Mincho ProN", "Yu Mincho", "Noto Serif JP", serif;
}
body {
  margin: 0;
  padding: 0;
  text-align: center;
  line-height: 1.65;
  word-wrap: break-word;
  overflow-wrap: break-word;
}
.titlepage {
  box-sizing: border-box;
  width: 100%;
  max-width: 100%;
  margin: 0;
  padding: 0.8em 0.4em;
}
.titlepage-maintitle {
  font-size: 1.35em;
  font-weight: bold;
  line-height: 1.4;
  margin: 0.4em 0 0.5em;
  word-wrap: break-word;
  overflow-wrap: break-word;
}
.titlepage-creator {
  font-size: 0.95em;
  margin: 0.4em 0 1em;
  color: #555;
}
.titlepage-synopsis {
  box-sizing: border-box;
  width: 100%;
  max-width: 100%;
  text-align: left;
  font-size: 0.88em;
  line-height: 1.75;
  margin: 1em 0 0;
  padding-top: 0.9em;
  border-top: 1px solid #bbb;
  word-wrap: break-word;
  overflow-wrap: break-word;
  word-break: break-word;
}
.titlepage-synopsis p {
  margin: 0 0 0.6em;
  text-indent: 0;
}
.titlepage-synopsis p.synopsis-spacer {
  margin: 0 0 0.4em;
}
.titlepage-synopsis p:last-child {
  margin-bottom: 0;
}
.titlepage-meta {
  margin-top: 1.4em;
  font-size: 0.78em;
  color: #777;
}
`;

const COVER_CSS = `@charset "UTF-8";
@page {
  margin: 0;
  padding: 0;
}
html, body {
  margin: 0;
  padding: 0;
  width: 100%;
  height: 100%;
  overflow: hidden;
  text-align: center;
}
div.cover-wrap {
  width: 100%;
  height: 100%;
  margin: 0;
  padding: 0;
  text-align: center;
}
svg {
  display: block;
  width: 100%;
  height: 100%;
}
img.cover-img {
  max-width: 100%;
  max-height: 100%;
  width: auto;
  height: auto;
}
`;

export async function buildEbook(params: BuildEbookParams): Promise<BuildEbookResult> {
  const { novel, paths, format, client, downloadMissingImages = false, onProgress } = params;
  const opts: NovelBuildOptions = {
    ...novel.buildOptions,
    ...(params.options || {}),
  };

  ensureAppDirs(paths);
  const displayTitle = (novel.customTitle || novel.title).trim();
  const isVertical = opts.writingDirection === 'vertical';
  const htmlClass = isVertical ? '' : 'horizontal';
  const pageDirection = isVertical ? 'rtl' : 'ltr';
  const isKepub = format === 'kepub';

  const minCh = opts.minChapter && opts.minChapter > 0 ? opts.minChapter : 1;
  const maxCh = opts.maxChapter && opts.maxChapter > 0 ? opts.maxChapter : Number.MAX_SAFE_INTEGER;

  // Determine which cached chapters exist in the requested range
  const targetChapters: ChapterMeta[] = novel.chapters
    .filter((ch) => ch.index >= minCh && ch.index <= maxCh)
    .filter((ch) => fs.existsSync(getChapterCachePath(paths, novel.seriesCode, ch.index)))
    .sort((a, b) => a.index - b.index);

  if (targetChapters.length === 0) {
    throw new Error('No cached chapters available in the selected range to build the ebook.');
  }

  const JSZip = getJSZip();
  const zip = new JSZip();

  // 1. EPUB3 SPEC: mimetype MUST be first entry and UNCOMPRESSED (STORE)
  zip.file('mimetype', 'application/epub+zip', { compression: 'STORE' });

  // 2. META-INF/container.xml
  zip.file(
    'META-INF/container.xml',
    `<?xml version="1.0" encoding="utf-8"?>
<container xmlns="urn:oasis:names:tc:opendocument:xmlns:container" version="1.0">
  <rootfiles>
    <rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml" />
  </rootfiles>
</container>
`
  );

  // 3. Stylesheets
  zip.file('OEBPS/style.css', EPUB_STYLE_CSS);
  zip.file('OEBPS/titlepage.css', TITLEPAGE_CSS);

  const manifestItems: string[] = [
    `<item media-type="text/css" href="titlepage.css" id="_titlepage.css" />`,
    `<item media-type="text/css" href="style.css" id="_style.css" />`,
  ];
  const spineItems: string[] = [];
  const guideItems: string[] = [];

  // 4. Cover handling (EPUB3 properties="cover-image" + EPUB2/Kobo <meta name="cover">)
  let hasCover = false;
  let coverMetaTag = '';
  if (novel.coverPath && fs.existsSync(novel.coverPath)) {
    const rawExt = path.extname(novel.coverPath).toLowerCase() || '.jpg';
    const rawCoverBuf = fs.readFileSync(novel.coverPath);
    const normalizedCover = normalizeCoverForEbook(rawCoverBuf, rawExt);
    const coverHref = `images/cover${normalizedCover.ext}`;

    zip.file(`OEBPS/${coverHref}`, normalizedCover.buffer);
    zip.file('OEBPS/cover.css', COVER_CSS);

    const coverXhtml = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="ja" lang="ja">
  <head>
    <meta charset="utf-8" />
    <title>${escapeXml(displayTitle)}</title>
    <link rel="stylesheet" href="cover.css" type="text/css" />
  </head>
  <body epub:type="cover">
    <div class="cover-wrap">
      <svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" version="1.1" width="100%" height="100%" viewBox="0 0 ${normalizedCover.width} ${normalizedCover.height}" preserveAspectRatio="xMidYMid meet">
        <image width="${normalizedCover.width}" height="${normalizedCover.height}" xlink:href="${coverHref}" />
      </svg>
    </div>
  </body>
</html>
`;
    zip.file('OEBPS/cover.xhtml', coverXhtml);

    manifestItems.push(`<item media-type="text/css" href="cover.css" id="_cover.css" />`);
    manifestItems.push(
      `<item media-type="${normalizedCover.mime}" href="${coverHref}" id="cover-image" properties="cover-image" />`
    );
    manifestItems.push(
      `<item media-type="application/xhtml+xml" href="cover.xhtml" id="_cover.xhtml" properties="svg" />`
    );
    spineItems.push(`<itemref idref="_cover.xhtml" linear="yes" />`);
    guideItems.push(`<reference type="cover" title="表紙" href="cover.xhtml" />`);
    coverMetaTag = `<meta name="cover" content="cover-image" />`;
    hasCover = true;
  }

  // 5. Title page & nav/toc placeholders
  manifestItems.push(
    `<item media-type="application/xhtml+xml" href="titlepage.xhtml" id="_titlepage.xhtml" />`,
    `<item media-type="application/xhtml+xml" href="nav.xhtml" id="_nav.xhtml" properties="nav" />`,
    `<item media-type="application/x-dtbncx+xml" href="toc.ncx" id="_toc.ncx" />`
  );
  spineItems.push(`<itemref idref="_titlepage.xhtml" />`, `<itemref idref="_nav.xhtml" />`);
  guideItems.push(
    `<reference type="titlepage" title="扉" href="titlepage.xhtml" />`,
    `<reference type="toc" title="目次" href="nav.xhtml" />`
  );

  const rangeLabel =
    minCh > 1 || maxCh < novel.totalRemoteChapters
      ? `収録範囲: 第${targetChapters[0].index}話 〜 第${targetChapters[targetChapters.length - 1].index}話`
      : `全${targetChapters.length}話収録`;

  const synopsisParagraphs = (novel.synopsis || '')
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => line.trim())
    .reduce<string[]>((acc, line) => {
      if (line.length === 0) {
        if (acc.length > 0 && acc[acc.length - 1] !== '') {
          acc.push('');
        }
      } else {
        acc.push(line);
      }
      return acc;
    }, []);
  while (synopsisParagraphs.length > 0 && synopsisParagraphs[synopsisParagraphs.length - 1] === '') {
    synopsisParagraphs.pop();
  }

  let titleSpanPara = 0;
  const wrapTitleText = (text: string): string => {
    const escaped = escapeXml(text);
    if (!isKepub) return escaped;
    titleSpanPara += 1;
    return `<span class="koboSpan" id="kobo.${titleSpanPara}.1">${escaped}</span>`;
  };

  const synopsisBlock =
    synopsisParagraphs.length > 0
      ? `<div class="titlepage-synopsis">\n${synopsisParagraphs
          .map((line) =>
            line === ''
              ? '        <p class="synopsis-spacer"><br /></p>'
              : `        <p>${wrapTitleText(line)}</p>`
          )
          .join('\n')}\n      </div>`
      : '';

  const titleSection = `<section class="titlepage" epub:type="titlepage" title="扉">
      <h1 class="titlepage-maintitle" epub:type="title">${wrapTitleText(displayTitle)}</h1>
      <p class="titlepage-creator">${wrapTitleText(`作者: ${novel.author}`)}</p>
      ${synopsisBlock}
      <p class="titlepage-meta">${wrapTitleText(`${rangeLabel} ・ ${novel.seriesCode}`)}</p>
    </section>`;

  const titleBodyInner = isKepub
    ? `<div id="book-columns"><div id="book-inner">\n    ${titleSection}\n    </div></div>`
    : titleSection;

  const titlePageXhtml = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="ja" lang="ja">
  <head>
    <meta charset="utf-8" />
    <link rel="stylesheet" href="titlepage.css" type="text/css" />
    <title>${escapeXml(displayTitle)}</title>
  </head>
  <body class="frontmatter" epub:type="frontmatter">
    ${titleBodyInner}
  </body>
</html>
`;
  zip.file('OEBPS/titlepage.xhtml', titlePageXhtml);

  // 6. Process Chapters & Embedded Illustrations
  const parserClient = client || new SyosetuClient();
  const imagesCacheDir = getNovelImagesCacheDir(paths, novel.seriesCode);
  const includedImages = new Map<string, { href: string; mime: string; id: string }>();
  let imageSeq = 0;

  const firstChapterFile = `ch_${targetChapters[0].index}.xhtml`;
  const resumeChapter =
    novel.currentChapter > 0
      ? targetChapters.find((c) => c.index === novel.currentChapter)
      : undefined;
  const startChapterFile = resumeChapter ? `ch_${resumeChapter.index}.xhtml` : firstChapterFile;
  guideItems.push(`<reference type="text" title="本文" href="${startChapterFile}" />`);
  guideItems.push(`<reference type="text" title="本文" href="${firstChapterFile}" />`);

  // Structure TOC with optional Arc grouping
  interface TocGroup {
    arc?: string;
    chapters: Array<{ index: number; file: string; title: string }>;
  }
  const tocGroups: TocGroup[] = [];

  for (let i = 0; i < targetChapters.length; i++) {
    const chMeta = targetChapters[i];
    onProgress?.(i + 1, targetChapters.length, `Building chapter ${i + 1}/${targetChapters.length}: ${chMeta.title}`);

    const cachePath = getChapterCachePath(paths, novel.seriesCode, chMeta.index);
    const rawHtml = fs.readFileSync(cachePath, 'utf-8');
    const parsed = parserClient.parseChapterHtml(rawHtml, chMeta.title);
    const chapterTitle = parsed.title || chMeta.title;
    const chapterFile = `ch_${chMeta.index}.xhtml`;

    // Resolve images for this chapter
    const chapterImgMap = new Map<string, string>();
    for (const imgUrl of parsed.imageUrls) {
      if (includedImages.has(imgUrl)) {
        chapterImgMap.set(imgUrl, includedImages.get(imgUrl)!.href);
        continue;
      }

      const key = hashShort(imgUrl);
      // Look for cached image in imagesCacheDir
      let cachedImgPath: string | null = null;
      if (fs.existsSync(imagesCacheDir)) {
        for (const ext of ['.jpg', '.png', '.webp', '.gif']) {
          const candidate = path.join(imagesCacheDir, `${key}${ext}`);
          if (fs.existsSync(candidate)) {
            cachedImgPath = candidate;
            break;
          }
        }
      }

      let imgBuffer: Buffer | null = null;
      let imgExt = '.jpg';
      let imgMime = 'image/jpeg';

      if (cachedImgPath) {
        imgBuffer = fs.readFileSync(cachedImgPath);
        imgExt = path.extname(cachedImgPath).toLowerCase();
        imgMime = getMimeTypeForPath(cachedImgPath);
      } else if (downloadMissingImages) {
        try {
          const fetched = await parserClient.fetchBinary(imgUrl);
          imgBuffer = fetched.buffer;
          imgMime = fetched.contentType.split(';')[0].trim() || 'image/jpeg';
          imgExt = imgMime.includes('png')
            ? '.png'
            : imgMime.includes('webp')
            ? '.webp'
            : imgMime.includes('gif')
            ? '.gif'
            : '.jpg';
          fs.mkdirSync(imagesCacheDir, { recursive: true });
          fs.writeFileSync(path.join(imagesCacheDir, `${key}${imgExt}`), imgBuffer);
        } catch {
          // Skip broken remote image gracefully
        }
      }

      if (imgBuffer) {
        imageSeq += 1;
        const href = `images/img_${imageSeq}${imgExt}`;
        const id = `_img_${imageSeq}`;
        zip.file(`OEBPS/${href}`, imgBuffer);
        manifestItems.push(`<item media-type="${imgMime}" href="${href}" id="${id}" />`);
        includedImages.set(imgUrl, { href, mime: imgMime, id });
        chapterImgMap.set(imgUrl, href);
      }
    }

    const spanCounter = { paragraph: 0 };
    const sections: string[] = [];

    if (opts.includePreface && parsed.prefaceHtml.trim()) {
      const prefaceBody = transformChapterFragment({
        rawHtml: parsed.prefaceHtml,
        spacingMode: opts.spacingMode,
        autoTateChuYoko: opts.autoTateChuYoko,
        isVertical,
        isKepub,
        imagePathMap: chapterImgMap,
        spanCounter,
      });
      if (prefaceBody.trim()) {
        sections.push(
          `<aside class="author-note preface"><p class="note-label">前書き</p>${prefaceBody}</aside><hr class="section-sep" />`
        );
      }
    }

    const mainBody = transformChapterFragment({
      rawHtml: parsed.bodyHtml,
      spacingMode: opts.spacingMode,
      autoTateChuYoko: opts.autoTateChuYoko,
      isVertical,
      isKepub,
      imagePathMap: chapterImgMap,
      spanCounter,
    });
    sections.push(`<section class="chapter-body">${mainBody}</section>`);

    if (opts.includeAfterword && parsed.afterwordHtml.trim()) {
      const afterwordBody = transformChapterFragment({
        rawHtml: parsed.afterwordHtml,
        spacingMode: opts.spacingMode,
        autoTateChuYoko: opts.autoTateChuYoko,
        isVertical,
        isKepub,
        imagePathMap: chapterImgMap,
        spanCounter,
      });
      if (afterwordBody.trim()) {
        sections.push(
          `<hr class="section-sep" /><aside class="author-note afterword"><p class="note-label">後書き</p>${afterwordBody}</aside>`
        );
      }
    }

    const headingHtml = isKepub
      ? `<h2 class="chapter-heading" id="toc_index_1"><span class="koboSpan" id="kobo.0.1">${escapeXml(chapterTitle)}</span></h2>`
      : `<h2 class="chapter-heading" id="toc_index_1">${escapeXml(chapterTitle)}</h2>`;

    const bodyInner = `${headingHtml}\n${sections.join('\n')}`;
    const wrappedBody = isKepub
      ? `<div id="book-columns"><div id="book-inner">\n${bodyInner}\n</div></div>`
      : bodyInner;

    const chapterXhtml = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="ja" lang="ja"${htmlClass ? ` class="${htmlClass}"` : ''}>
  <head>
    <meta charset="utf-8" />
    <link rel="stylesheet" href="style.css" type="text/css" />
    <title>${escapeXml(chapterTitle)}</title>
  </head>
  <body class="bodymatter" epub:type="bodymatter">
    ${wrappedBody}
  </body>
</html>
`;

    zip.file(`OEBPS/${chapterFile}`, chapterXhtml);
    const itemId = `_ch_${chMeta.index}`;
    manifestItems.push(`<item media-type="application/xhtml+xml" href="${chapterFile}" id="${itemId}" />`);
    spineItems.push(`<itemref idref="${itemId}" />`);

    const lastGroup = tocGroups[tocGroups.length - 1];
    if (!lastGroup || lastGroup.arc !== chMeta.arc) {
      tocGroups.push({
        arc: chMeta.arc,
        chapters: [{ index: chMeta.index, file: chapterFile, title: chapterTitle }],
      });
    } else {
      lastGroup.chapters.push({ index: chMeta.index, file: chapterFile, title: chapterTitle });
    }
  }

  // 7. Build nav.xhtml (EPUB3) and toc.ncx (EPUB2 / Kobo TOC)
  const navListHtml = tocGroups
    .map((group) => {
      const items = group.chapters
        .map((c) => `<li><a href="${c.file}">${escapeXml(c.title)}</a></li>`)
        .join('\n');
      if (group.arc) {
        return `<li class="arc-item"><span>${escapeXml(group.arc)}</span><ol class="arc-chapters">\n${items}\n</ol></li>`;
      }
      return items;
    })
    .join('\n');

  const navInner = `<nav id="toc" class="toc" epub:type="toc">
      <h2>目次</h2>
      <ol>
        ${navListHtml}
      </ol>
    </nav>
    <nav id="landmarks" class="landmarks" epub:type="landmarks" hidden="hidden">
      <h2>ガイド</h2>
      <ol>
        ${hasCover ? '<li><a epub:type="cover" href="cover.xhtml"><span>表紙</span></a></li>' : ''}
        <li><a epub:type="titlepage" href="titlepage.xhtml"><span>扉</span></a></li>
        <li><a epub:type="toc" href="nav.xhtml"><span>目次</span></a></li>
        <li><a epub:type="bodymatter" href="${startChapterFile}"><span>本文</span></a></li>
      </ol>
    </nav>`;

  const navBodyInner = isKepub
    ? `<div id="book-columns"><div id="book-inner">\n    ${navInner}\n    </div></div>`
    : navInner;

  const navXhtml = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="ja" lang="ja"${htmlClass ? ` class="${htmlClass}"` : ''}>
  <head>
    <meta charset="utf-8" />
    <link rel="stylesheet" href="style.css" type="text/css" />
    <title>目次 - ${escapeXml(displayTitle)}</title>
  </head>
  <body class="frontmatter" epub:type="frontmatter">
    ${navBodyInner}
  </body>
</html>
`;
  zip.file('OEBPS/nav.xhtml', navXhtml);

  let playOrder = 0;
  const hasArcs = tocGroups.some((g) => Boolean(g.arc));
  const ncxNavPoints = tocGroups
    .map((group, gIdx) => {
      if (group.arc) {
        playOrder += 1;
        const arcOrder = playOrder;
        const firstSrc = group.chapters[0].file;
        const childPoints = group.chapters
          .map((c) => {
            playOrder += 1;
            return `<navPoint id="toc_${c.index}" playOrder="${playOrder}"><navLabel><text>${escapeXml(c.title)}</text></navLabel><content src="${c.file}" /></navPoint>`;
          })
          .join('\n');
        return `<navPoint id="arc_${gIdx + 1}" playOrder="${arcOrder}"><navLabel><text>${escapeXml(group.arc)}</text></navLabel><content src="${firstSrc}" />\n${childPoints}\n</navPoint>`;
      }
      return group.chapters
        .map((c) => {
          playOrder += 1;
          return `<navPoint id="toc_${c.index}" playOrder="${playOrder}"><navLabel><text>${escapeXml(c.title)}</text></navLabel><content src="${c.file}" /></navPoint>`;
        })
        .join('\n');
    })
    .join('\n');

  const tocNcx = `<?xml version="1.0" encoding="UTF-8"?>
<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1" xml:lang="ja">
  <head>
    <meta name="dtb:uid" content="syosetu-${escapeXml(novel.seriesCode)}" />
    <meta name="dtb:depth" content="${hasArcs ? 2 : 1}" />
    <meta name="dtb:generator" content="Syosetu2EPUB Desktop" />
    <meta name="dtb:totalPageCount" content="0" />
    <meta name="dtb:maxPageNumber" content="0" />
  </head>
  <docTitle><text>${escapeXml(displayTitle)}</text></docTitle>
  <navMap>
    ${ncxNavPoints}
  </navMap>
</ncx>
`;
  zip.file('OEBPS/toc.ncx', tocNcx);

  // 8. Build OEBPS/content.opf
  const modifiedIso = new Date().toISOString().split('.')[0] + 'Z';
  const subjectTags = [...new Set([...novel.tags, ...novel.shelves])]
    .filter(Boolean)
    .map((t) => `<dc:subject>${escapeXml(t)}</dc:subject>`)
    .join('\n    ');
  const descriptionTag = novel.synopsis
    ? `<dc:description>${escapeXml(novel.synopsis)}</dc:description>`
    : '';

  const contentOpf = `<?xml version="1.0" encoding="UTF-8"?>
<package xmlns="http://www.idpf.org/2007/opf" unique-identifier="identifier0" version="3.0" prefix="ibooks: http://vocabulary.itunes.apple.com/rdf/ibooks/vocabulary-extensions-1.0/">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:identifier id="identifier0">syosetu-${escapeXml(novel.seriesCode)}</dc:identifier>
    <dc:title id="title0">${escapeXml(displayTitle)}</dc:title>
    <dc:creator id="creator0">${escapeXml(novel.author)}</dc:creator>
    <dc:language>ja</dc:language>
    <dc:source>${escapeXml(novel.url)}</dc:source>
    ${descriptionTag}
    ${subjectTags}
    <meta property="dcterms:modified">${modifiedIso}</meta>
    <meta property="ibooks:specified-fonts">true</meta>
    ${coverMetaTag}
  </metadata>
  <manifest>
    ${manifestItems.join('\n    ')}
  </manifest>
  <spine page-progression-direction="${pageDirection}" toc="_toc.ncx">
    ${spineItems.join('\n    ')}
  </spine>
  <guide>
    ${guideItems.join('\n    ')}
  </guide>
</package>
`;
  zip.file('OEBPS/content.opf', contentOpf);

  // 9. Write final archive
  const ext = isKepub ? '.kepub.epub' : '.epub';
  const safeBase = sanitizeFilename(displayTitle);
  const rangeSuffix =
    params.options?.minChapter || params.options?.maxChapter
      ? ` (${targetChapters[0].index}-${targetChapters[targetChapters.length - 1].index})`
      : '';
  const finalOutputPath =
    params.outputPath || path.join(paths.booksDir, `${safeBase}${rangeSuffix}${ext}`);

  fs.mkdirSync(path.dirname(finalOutputPath), { recursive: true });
  const zipBuffer = await zip.generateAsync({
    type: 'nodebuffer',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
  });
  fs.writeFileSync(finalOutputPath, zipBuffer);

  return {
    outputPath: finalOutputPath,
    format,
    chapterCount: targetChapters.length,
    imageCount: imageSeq,
    hasCover,
  };
}
