import fs from 'fs';
import os from 'os';
import path from 'path';

export interface AppPaths {
  dataDir: string;
  libraryDbPath: string;
  libraryIndexPath: string;
  settingsPath: string;
  cacheRootDir: string;
  coversDir: string;
  booksDir: string;
}

export function getDefaultLibraryDir(): string {
  const home = os.homedir();
  if (process.platform === 'darwin') {
    return path.join(home, 'Library', 'Application Support', 'Syosetu2EPUB');
  }
  if (process.platform === 'win32') {
    const appData = process.env.APPDATA || path.join(home, 'AppData', 'Roaming');
    return path.join(appData, 'Syosetu2EPUB');
  }
  const xdg = process.env.XDG_DATA_HOME || path.join(home, '.local', 'share');
  return path.join(xdg, 'syosetu2epub');
}

export function resolveAppPaths(baseDir?: string): AppPaths {
  const dataDir = baseDir || getDefaultLibraryDir();
  return {
    dataDir,
    libraryDbPath: path.join(dataDir, 'library.json'),
    libraryIndexPath: path.join(dataDir, 'library-index.json'),
    settingsPath: path.join(dataDir, 'settings.json'),
    // Use "chapters_cache" instead of "cache" so it never collides with
    // Electron/Chromium's internal "Cache" directory on case-insensitive
    // filesystems (macOS APFS / Windows NTFS).
    cacheRootDir: path.join(dataDir, 'chapters_cache'),
    coversDir: path.join(dataDir, 'covers'),
    booksDir: path.join(dataDir, 'books'),
  };
}

export function isChapterCached(paths: AppPaths, seriesCode: string, chapterIndex: number): boolean {
  const cachePath = getChapterCachePath(paths, seriesCode, chapterIndex);
  try {
    return fs.existsSync(cachePath) && fs.statSync(cachePath).size > 0;
  } catch {
    return false;
  }
}

/**
 * Migrates any surviving novel chapter caches from the old `<dataDir>/cache/<seriesCode>`
 * folder (which collided with Chromium's `<userData>/Cache` on macOS/Windows) into
 * `<dataDir>/chapters_cache/<seriesCode>`.
 * Never touches Chromium's own cache files (e.g. `Cache_Data`).
 */
export function migrateLegacyChapterCache(paths: AppPaths): void {
  const legacyCacheRoot = path.join(paths.dataDir, 'cache');
  if (
    path.resolve(legacyCacheRoot).toLowerCase() === path.resolve(paths.cacheRootDir).toLowerCase() ||
    !fs.existsSync(legacyCacheRoot)
  ) {
    return;
  }

  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(legacyCacheRoot, { withFileTypes: true });
  } catch {
    return;
  }

  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    // Skip Chromium HTTP cache internals
    if (entry.name === 'Cache_Data' || entry.name === 'index-dir') continue;

    const srcDir = path.join(legacyCacheRoot, entry.name);
    let children: fs.Dirent[];
    try {
      children = fs.readdirSync(srcDir, { withFileTypes: true });
    } catch {
      continue;
    }

    const htmlFiles = children.filter((c) => c.isFile() && /^\d+\.html$/.test(c.name));
    const hasImagesDir = children.some((c) => c.isDirectory() && c.name === 'images');
    if (htmlFiles.length === 0 && !hasImagesDir) continue;

    const dstDir = path.join(paths.cacheRootDir, entry.name);
    try {
      fs.mkdirSync(dstDir, { recursive: true });
    } catch {
      continue;
    }

    for (const file of htmlFiles) {
      const srcFile = path.join(srcDir, file.name);
      const dstFile = path.join(dstDir, file.name);
      try {
        const srcStat = fs.statSync(srcFile);
        if (srcStat.size === 0) continue;
        if (!fs.existsSync(dstFile) || fs.statSync(dstFile).size === 0) {
          fs.copyFileSync(srcFile, dstFile);
        }
        fs.unlinkSync(srcFile);
      } catch {
        // ignore individual file errors
      }
    }

    if (hasImagesDir) {
      const srcImgDir = path.join(srcDir, 'images');
      const dstImgDir = path.join(dstDir, 'images');
      try {
        fs.mkdirSync(dstImgDir, { recursive: true });
        for (const img of fs.readdirSync(srcImgDir, { withFileTypes: true })) {
          if (!img.isFile()) continue;
          const srcImg = path.join(srcImgDir, img.name);
          const dstImg = path.join(dstImgDir, img.name);
          try {
            if (!fs.existsSync(dstImg) || fs.statSync(dstImg).size === 0) {
              fs.copyFileSync(srcImg, dstImg);
            }
            fs.unlinkSync(srcImg);
          } catch {
            // ignore
          }
        }
        if (fs.readdirSync(srcImgDir).length === 0) {
          fs.rmdirSync(srcImgDir);
        }
      } catch {
        // ignore
      }
    }

    try {
      if (fs.readdirSync(srcDir).length === 0) {
        fs.rmdirSync(srcDir);
      }
    } catch {
      // ignore
    }
  }
}

export async function migrateLegacyChapterCacheAsync(paths: AppPaths): Promise<void> {
  const legacyCacheRoot = path.join(paths.dataDir, 'cache');
  if (path.resolve(legacyCacheRoot).toLowerCase() === path.resolve(paths.cacheRootDir).toLowerCase()) {
    return;
  }

  let entries: fs.Dirent[];
  try {
    entries = await fs.promises.readdir(legacyCacheRoot, { withFileTypes: true });
  } catch {
    return;
  }

  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    // Skip Chromium HTTP cache internals
    if (entry.name === 'Cache_Data' || entry.name === 'index-dir') continue;

    const srcDir = path.join(legacyCacheRoot, entry.name);
    let children: fs.Dirent[];
    try {
      children = await fs.promises.readdir(srcDir, { withFileTypes: true });
    } catch {
      continue;
    }

    const htmlFiles = children.filter((c) => c.isFile() && /^\d+\.html$/.test(c.name));
    const hasImagesDir = children.some((c) => c.isDirectory() && c.name === 'images');
    if (htmlFiles.length === 0 && !hasImagesDir) continue;

    const dstDir = path.join(paths.cacheRootDir, entry.name);
    try {
      await fs.promises.mkdir(dstDir, { recursive: true });
    } catch {
      continue;
    }

    for (const file of htmlFiles) {
      const srcFile = path.join(srcDir, file.name);
      const dstFile = path.join(dstDir, file.name);
      try {
        const srcStat = await fs.promises.stat(srcFile);
        if (srcStat.size === 0) continue;
        let dstValid = false;
        try {
          dstValid = (await fs.promises.stat(dstFile)).size > 0;
        } catch {
          dstValid = false;
        }
        if (!dstValid) {
          await fs.promises.copyFile(srcFile, dstFile);
        }
        await fs.promises.unlink(srcFile);
      } catch {
        // ignore individual file errors
      }
    }

    if (hasImagesDir) {
      const srcImgDir = path.join(srcDir, 'images');
      const dstImgDir = path.join(dstDir, 'images');
      try {
        await fs.promises.mkdir(dstImgDir, { recursive: true });
        for (const img of await fs.promises.readdir(srcImgDir, { withFileTypes: true })) {
          if (!img.isFile()) continue;
          const srcImg = path.join(srcImgDir, img.name);
          const dstImg = path.join(dstImgDir, img.name);
          try {
            let dstValid = false;
            try {
              dstValid = (await fs.promises.stat(dstImg)).size > 0;
            } catch {
              dstValid = false;
            }
            if (!dstValid) {
              await fs.promises.copyFile(srcImg, dstImg);
            }
            await fs.promises.unlink(srcImg);
          } catch {
            // ignore
          }
        }
        if ((await fs.promises.readdir(srcImgDir)).length === 0) {
          await fs.promises.rmdir(srcImgDir);
        }
      } catch {
        // ignore
      }
    }

    try {
      if ((await fs.promises.readdir(srcDir)).length === 0) {
        await fs.promises.rmdir(srcDir);
      }
    } catch {
      // ignore
    }

    await new Promise<void>((resolve) => setImmediate(resolve));
  }
}

export function ensureAppDirs(paths: AppPaths): void {
  fs.mkdirSync(paths.dataDir, { recursive: true });
  fs.mkdirSync(paths.cacheRootDir, { recursive: true });
  fs.mkdirSync(paths.coversDir, { recursive: true });
  fs.mkdirSync(paths.booksDir, { recursive: true });
}

export async function ensureAppDirsAsync(paths: AppPaths): Promise<void> {
  await Promise.all([
    fs.promises.mkdir(paths.dataDir, { recursive: true }),
    fs.promises.mkdir(paths.cacheRootDir, { recursive: true }),
    fs.promises.mkdir(paths.coversDir, { recursive: true }),
    fs.promises.mkdir(paths.booksDir, { recursive: true }),
  ]);
}

export function getNovelCacheDir(paths: AppPaths, seriesCode: string): string {
  return path.join(paths.cacheRootDir, seriesCode);
}

export function getNovelImagesCacheDir(paths: AppPaths, seriesCode: string): string {
  return path.join(paths.cacheRootDir, seriesCode, 'images');
}

export function getChapterCachePath(paths: AppPaths, seriesCode: string, chapterIndex: number): string {
  return path.join(paths.cacheRootDir, seriesCode, `${chapterIndex}.html`);
}

export function sanitizeFilename(name: string, maxLen = 120): string {
  const cleaned = name
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_')
    .replace(/\s+/g, ' ')
    .replace(/\.+$/g, '')
    .trim();
  const fallback = cleaned || 'untitled';
  return fallback.slice(0, maxLen).trim() || 'untitled';
}
