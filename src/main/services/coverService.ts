import fs from 'fs';
import path from 'path';
import { CoverPalette } from '../../shared/types';
import { AppPaths, ensureAppDirs } from './paths';

const SUPPORTED_EXTS: Record<string, string> = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
};

export interface PaletteColors {
  bgTop: string;
  bgBottom: string;
  accent: string;
  text: string;
  subtext: string;
  frame: string;
}

export const COVER_PALETTES: Record<CoverPalette, PaletteColors> = {
  indigo: {
    bgTop: '#1d2d44',
    bgBottom: '#0f1a2a',
    accent: '#d9a441',
    text: '#f5f1e8',
    subtext: '#c7d2df',
    frame: 'rgba(217, 164, 65, 0.45)',
  },
  vermilion: {
    bgTop: '#8e2d24',
    bgBottom: '#4e1612',
    accent: '#f0c987',
    text: '#faf5ec',
    subtext: '#e8cfc8',
    frame: 'rgba(240, 201, 135, 0.45)',
  },
  matcha: {
    bgTop: '#2f4b3c',
    bgBottom: '#1a2d23',
    accent: '#d8c28a',
    text: '#f4f2ea',
    subtext: '#c5d6cb',
    frame: 'rgba(216, 194, 138, 0.45)',
  },
  sumi: {
    bgTop: '#262523',
    bgBottom: '#141312',
    accent: '#c8553d',
    text: '#f5f2eb',
    subtext: '#beb8ad',
    frame: 'rgba(245, 242, 235, 0.28)',
  },
  plum: {
    bgTop: '#4a2540',
    bgBottom: '#281223',
    accent: '#e2b788',
    text: '#faf3f7',
    subtext: '#dcc2d4',
    frame: 'rgba(226, 183, 136, 0.45)',
  },
  ochre: {
    bgTop: '#e8dcc8',
    bgBottom: '#d6c4a5',
    accent: '#8c3b2b',
    text: '#231f1b',
    subtext: '#574d42',
    frame: 'rgba(140, 59, 43, 0.4)',
  },
};

export const MAX_COVER_ASPECT_RATIO = 1.5; // Standard 2:3 ebook cover ratio (prevents overly tall covers on Kobo)
export const MAX_COVER_WIDTH = 1000;
export const MAX_COVER_HEIGHT = 1500;

export interface ImageDimensions {
  width: number;
  height: number;
}

export interface CoverCropRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface NormalizedCover {
  buffer: Buffer;
  ext: string;
  mime: string;
  width: number;
  height: number;
}

/**
 * Computes a vertical crop rectangle if an image is taller than maxAspectRatio (height / width).
 * Biases slightly toward the upper portion (35% from top) so titles and faces are preserved.
 */
export function computeCoverCropRect(
  width: number,
  height: number,
  maxAspectRatio = MAX_COVER_ASPECT_RATIO
): CoverCropRect | null {
  if (width <= 0 || height <= 0) return null;
  if (height / width <= maxAspectRatio + 0.01) return null;
  const targetHeight = Math.max(1, Math.round(width * maxAspectRatio));
  const y = Math.max(0, Math.round((height - targetHeight) * 0.35));
  return {
    x: 0,
    y: Math.min(y, Math.max(0, height - targetHeight)),
    width,
    height: targetHeight,
  };
}

/**
 * Reads pixel dimensions from PNG, JPEG, GIF, WebP, or SVG buffers without external dependencies.
 */
export function readImageDimensions(buf: Buffer, ext: string): ImageDimensions | null {
  if (!buf || buf.length < 8) return null;
  const lowerExt = ext.toLowerCase();

  // PNG: 8-byte signature + IHDR chunk (width @ 16, height @ 20)
  if (
    buf.length >= 24 &&
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47
  ) {
    const width = buf.readUInt32BE(16);
    const height = buf.readUInt32BE(20);
    if (width > 0 && height > 0) return { width, height };
  }

  // GIF: GIF87a / GIF89a (width @ 6, height @ 8 LE)
  if (
    buf.length >= 10 &&
    buf[0] === 0x47 &&
    buf[1] === 0x49 &&
    buf[2] === 0x46
  ) {
    const width = buf.readUInt16LE(6);
    const height = buf.readUInt16LE(8);
    if (width > 0 && height > 0) return { width, height };
  }

  // JPEG: SOI (FF D8) followed by marker segments; SOF0..SOF3/5..7/9..11/13..15 contain height/width
  if (buf[0] === 0xff && buf[1] === 0xd8) {
    let offset = 2;
    while (offset + 4 < buf.length) {
      if (buf[offset] !== 0xff) {
        offset += 1;
        continue;
      }
      while (offset < buf.length && buf[offset] === 0xff) {
        offset += 1;
      }
      if (offset >= buf.length) break;
      const marker = buf[offset];
      offset += 1;
      if (marker === 0xd9 || marker === 0xda) break; // EOI or SOS
      if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue; // standalone markers
      if (offset + 2 > buf.length) break;
      const segLen = buf.readUInt16BE(offset);
      if (segLen < 2 || offset + segLen > buf.length) break;
      const isSof =
        (marker >= 0xc0 && marker <= 0xc3) ||
        (marker >= 0xc5 && marker <= 0xc7) ||
        (marker >= 0xc9 && marker <= 0xcb) ||
        (marker >= 0xcd && marker <= 0xcf);
      if (isSof && offset + 7 < buf.length) {
        const height = buf.readUInt16BE(offset + 3);
        const width = buf.readUInt16BE(offset + 5);
        if (width > 0 && height > 0) return { width, height };
      }
      offset += segLen;
    }
  }

  // WebP: RIFF....WEBP
  if (
    buf.length >= 30 &&
    buf.toString('ascii', 0, 4) === 'RIFF' &&
    buf.toString('ascii', 8, 12) === 'WEBP'
  ) {
    const chunk = buf.toString('ascii', 12, 16);
    if (chunk === 'VP8 ' && buf.length >= 30) {
      const width = buf.readUInt16LE(26) & 0x3fff;
      const height = buf.readUInt16LE(28) & 0x3fff;
      if (width > 0 && height > 0) return { width, height };
    } else if (chunk === 'VP8L' && buf.length >= 25) {
      const bits = buf.readUInt32LE(21);
      const width = (bits & 0x3fff) + 1;
      const height = ((bits >> 14) & 0x3fff) + 1;
      if (width > 0 && height > 0) return { width, height };
    } else if (chunk === 'VP8X' && buf.length >= 30) {
      const width = 1 + buf[24] + (buf[25] << 8) + (buf[26] << 16);
      const height = 1 + buf[27] + (buf[28] << 8) + (buf[29] << 16);
      if (width > 0 && height > 0) return { width, height };
    }
  }

  // SVG: parse viewBox or width/height
  if (lowerExt === '.svg' || buf.subarray(0, 256).toString('utf-8').includes('<svg')) {
    const text = buf.subarray(0, 2048).toString('utf-8');
    const vbMatch = /viewBox\s*=\s*["']\s*[\d.-]+\s+[\d.-]+\s+([\d.]+)\s+([\d.]+)\s*["']/i.exec(text);
    if (vbMatch) {
      const width = Math.round(Number(vbMatch[1]));
      const height = Math.round(Number(vbMatch[2]));
      if (width > 0 && height > 0) return { width, height };
    }
    const wMatch = /\bwidth\s*=\s*["']\s*([\d.]+)/i.exec(text);
    const hMatch = /\bheight\s*=\s*["']\s*([\d.]+)/i.exec(text);
    if (wMatch && hMatch) {
      const width = Math.round(Number(wMatch[1]));
      const height = Math.round(Number(hMatch[1]));
      if (width > 0 && height > 0) return { width, height };
    }
  }

  return null;
}

/**
 * Normalizes a cover image for EPUB/KEPUB embedding:
 * - Uses Electron's nativeImage when available to crop overly tall covers (height/width > 1.5),
 *   downscale oversized images, and convert WebP (unsupported by Kobo Nickel) to JPEG.
 * - Always returns accurate pixel dimensions for cover.xhtml's SVG viewBox.
 */
export function normalizeCoverForEbook(buf: Buffer, rawExt: string): NormalizedCover {
  let ext = (rawExt || '.jpg').toLowerCase();
  if (ext === '.jpeg') ext = '.jpg';

  if (ext !== '.svg') {
    try {
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const electron = require('electron');
      const nativeImage = electron?.nativeImage;
      if (nativeImage && typeof nativeImage.createFromBuffer === 'function') {
        let img = nativeImage.createFromBuffer(buf);
        if (img && !img.isEmpty()) {
          let size = img.getSize();
          let modified = false;

          if (size.width > 0 && size.height > 0) {
            const crop = computeCoverCropRect(size.width, size.height, MAX_COVER_ASPECT_RATIO);
            if (crop) {
              img = img.crop(crop);
              size = img.getSize();
              modified = true;
            }

            if (size.width > MAX_COVER_WIDTH || size.height > MAX_COVER_HEIGHT) {
              const scale = Math.min(MAX_COVER_WIDTH / size.width, MAX_COVER_HEIGHT / size.height);
              img = img.resize({
                width: Math.max(1, Math.round(size.width * scale)),
                height: Math.max(1, Math.round(size.height * scale)),
                quality: 'best',
              });
              size = img.getSize();
              modified = true;
            }

            if (ext === '.webp') {
              const jpegBuf = img.toJPEG(90);
              return {
                buffer: jpegBuf,
                ext: '.jpg',
                mime: 'image/jpeg',
                width: size.width,
                height: size.height,
              };
            }

            if (modified) {
              const outBuf = ext === '.png' ? img.toPNG() : img.toJPEG(90);
              return {
                buffer: outBuf,
                ext: ext === '.png' ? '.png' : '.jpg',
                mime: ext === '.png' ? 'image/png' : 'image/jpeg',
                width: size.width,
                height: size.height,
              };
            }

            return {
              buffer: buf,
              ext,
              mime: getMimeTypeForPath(`cover${ext}`),
              width: size.width,
              height: size.height,
            };
          }
        }
      }
    } catch {
      // Running outside Electron (e.g. unit tests) — fall through to header dimension parsing
    }
  }

  const dims = readImageDimensions(buf, ext) || { width: 800, height: 1200 };
  return {
    buffer: buf,
    ext,
    mime: getMimeTypeForPath(`cover${ext}`),
    width: dims.width,
    height: dims.height,
  };
}

export function getMimeTypeForPath(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase();
  return SUPPORTED_EXTS[ext] || 'image/jpeg';
}

export function extFromMime(mime: string): string {
  const lower = mime.toLowerCase();
  if (lower.includes('png')) return '.png';
  if (lower.includes('webp')) return '.webp';
  if (lower.includes('svg')) return '.svg';
  return '.jpg';
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function generateTypographicCoverSvg(
  title: string,
  author: string,
  seriesCode: string,
  palette: CoverPalette
): string {
  const colors = COVER_PALETTES[palette] || COVER_PALETTES.indigo;
  // Break long title into lines (up to 4 lines of ~12 chars for crisp layout)
  const chars = Array.from(title.trim());
  const lines: string[] = [];
  const charsPerLine = chars.length > 26 ? 13 : 10;
  for (let i = 0; i < chars.length && lines.length < 5; i += charsPerLine) {
    lines.push(chars.slice(i, i + charsPerLine).join(''));
  }
  if (chars.length > charsPerLine * 5 && lines.length === 5) {
    lines[4] = lines[4].slice(0, -1) + '…';
  }

  const fontSize = lines.length >= 4 ? 46 : lines.length === 3 ? 52 : 58;
  const lineHeight = Math.round(fontSize * 1.45);
  const blockStartY = 380 - Math.round(((lines.length - 1) * lineHeight) / 2);

  const titleSvg = lines
    .map(
      (line, idx) =>
        `<text x="400" y="${blockStartY + idx * lineHeight}" text-anchor="middle" fill="${colors.text}" font-family="'Hiragino Mincho ProN', 'Yu Mincho', 'Noto Serif JP', Georgia, serif" font-size="${fontSize}" font-weight="600" letter-spacing="3">${escapeXml(line)}</text>`
    )
    .join('\n  ');

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="800" height="1200" viewBox="0 0 800 1200">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="0.3" y2="1">
      <stop offset="0%" stop-color="${colors.bgTop}" />
      <stop offset="100%" stop-color="${colors.bgBottom}" />
    </linearGradient>
  </defs>
  <rect width="800" height="1200" fill="url(#bg)" />
  <rect x="44" y="44" width="712" height="1112" fill="none" stroke="${colors.frame}" stroke-width="2" />
  <rect x="58" y="58" width="684" height="1084" fill="none" stroke="${colors.frame}" stroke-width="1" stroke-dasharray="4 6" />
  <line x1="280" y1="150" x2="520" y2="150" stroke="${colors.accent}" stroke-width="2" />
  <text x="400" y="128" text-anchor="middle" fill="${colors.accent}" font-family="system-ui, sans-serif" font-size="20" letter-spacing="8">SYOSETU EDITION</text>
  ${titleSvg}
  <line x1="340" y1="860" x2="460" y2="860" stroke="${colors.accent}" stroke-width="2" />
  <text x="400" y="925" text-anchor="middle" fill="${colors.subtext}" font-family="'Hiragino Mincho ProN', 'Yu Mincho', 'Noto Serif JP', Georgia, serif" font-size="30" letter-spacing="4">${escapeXml(author)}</text>
  <text x="400" y="1090" text-anchor="middle" fill="${colors.subtext}" opacity="0.65" font-family="ui-monospace, monospace" font-size="20" letter-spacing="4">${escapeXml(seriesCode.toUpperCase())}</text>
</svg>`;
}

export class CoverService {
  private removePreviousCovers(paths: AppPaths, seriesCode: string): void {
    if (!fs.existsSync(paths.coversDir)) return;
    for (const ext of Object.keys(SUPPORTED_EXTS)) {
      const candidate = path.join(paths.coversDir, `${seriesCode}${ext}`);
      if (fs.existsSync(candidate)) {
        try {
          fs.unlinkSync(candidate);
        } catch {
          // ignore
        }
      }
    }
  }

  public saveCoverFromFile(paths: AppPaths, seriesCode: string, sourceFilePath: string): string {
    if (!fs.existsSync(sourceFilePath)) {
      throw new Error(`Cover image file does not exist: ${sourceFilePath}`);
    }
    const ext = path.extname(sourceFilePath).toLowerCase();
    if (!SUPPORTED_EXTS[ext]) {
      throw new Error(`Unsupported cover image format "${ext}". Use JPG, PNG, WebP, or SVG.`);
    }
    ensureAppDirs(paths);
    this.removePreviousCovers(paths, seriesCode);

    const destPath = path.join(paths.coversDir, `${seriesCode}${ext === '.jpeg' ? '.jpg' : ext}`);
    fs.copyFileSync(sourceFilePath, destPath);
    return destPath;
  }

  public saveCoverFromDataUrl(paths: AppPaths, seriesCode: string, dataUrl: string): string {
    const match = /^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/.exec(dataUrl.trim());
    if (!match) {
      throw new Error('Invalid image data URL.');
    }
    const mime = match[1];
    const buffer = Buffer.from(match[2], 'base64');
    const ext = extFromMime(mime);

    ensureAppDirs(paths);
    this.removePreviousCovers(paths, seriesCode);

    const destPath = path.join(paths.coversDir, `${seriesCode}${ext}`);
    fs.writeFileSync(destPath, buffer);
    return destPath;
  }

  public async saveCoverFromUrl(paths: AppPaths, seriesCode: string, imageUrl: string): Promise<string> {
    const response = await fetch(imageUrl, {
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36',
      },
      redirect: 'follow',
    });
    if (!response.ok) {
      throw new Error(`Failed to fetch cover image (HTTP ${response.status}).`);
    }
    const contentType = response.headers.get('content-type') || 'image/jpeg';
    if (!contentType.startsWith('image/')) {
      throw new Error(`URL did not return an image (content-type: ${contentType}).`);
    }
    const buffer = Buffer.from(await response.arrayBuffer());
    const ext = extFromMime(contentType);

    ensureAppDirs(paths);
    this.removePreviousCovers(paths, seriesCode);

    const destPath = path.join(paths.coversDir, `${seriesCode}${ext}`);
    fs.writeFileSync(destPath, buffer);
    return destPath;
  }

  public saveGeneratedSvgCover(
    paths: AppPaths,
    seriesCode: string,
    title: string,
    author: string,
    palette: CoverPalette
  ): string {
    ensureAppDirs(paths);
    this.removePreviousCovers(paths, seriesCode);
    const svg = generateTypographicCoverSvg(title, author, seriesCode, palette);
    const destPath = path.join(paths.coversDir, `${seriesCode}.svg`);
    fs.writeFileSync(destPath, svg, 'utf-8');
    return destPath;
  }

  public removeCover(paths: AppPaths, seriesCode: string): void {
    this.removePreviousCovers(paths, seriesCode);
  }

  public readCoverAsDataUrl(coverPath?: string): string | null {
    if (!coverPath || !fs.existsSync(coverPath)) return null;
    const mime = getMimeTypeForPath(coverPath);
    const buf = fs.readFileSync(coverPath);
    return `data:${mime};base64,${buf.toString('base64')}`;
  }
}
