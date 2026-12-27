import type * as CheerioType from 'cheerio';
import type JSZipType from 'jszip';

let cheerioCache: typeof CheerioType | null = null;
let jsZipCache: typeof JSZipType | null = null;

/**
 * Lazily loads cheerio on first HTML parse rather than synchronously at app startup
 * (~200ms+ cold require cost, even higher inside packaged Electron ASAR).
 */
export function getCheerio(): typeof CheerioType {
  if (!cheerioCache) {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    cheerioCache = require('cheerio') as typeof CheerioType;
  }
  return cheerioCache;
}

/**
 * Lazily loads JSZip on first EPUB/KEPUB build rather than at app startup.
 */
export function getJSZip(): typeof JSZipType {
  if (!jsZipCache) {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const mod = require('jszip');
    jsZipCache = (mod.default || mod) as typeof JSZipType;
  }
  return jsZipCache;
}
