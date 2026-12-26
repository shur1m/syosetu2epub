import fs from 'fs';
import os from 'os';
import path from 'path';

export interface AppPaths {
  dataDir: string;
  libraryDbPath: string;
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
    settingsPath: path.join(dataDir, 'settings.json'),
    cacheRootDir: path.join(dataDir, 'cache'),
    coversDir: path.join(dataDir, 'covers'),
    booksDir: path.join(dataDir, 'books'),
  };
}

export function ensureAppDirs(paths: AppPaths): void {
  fs.mkdirSync(paths.dataDir, { recursive: true });
  fs.mkdirSync(paths.cacheRootDir, { recursive: true });
  fs.mkdirSync(paths.coversDir, { recursive: true });
  fs.mkdirSync(paths.booksDir, { recursive: true });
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
