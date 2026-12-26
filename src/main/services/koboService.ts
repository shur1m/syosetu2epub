import { execFile } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import initSqlJs, { SqlJsStatic } from 'sql.js';
import { promisify } from 'util';
import {
  ExportFormat,
  KoboBookEntry,
  KoboDevice,
  KoboProgressSyncResult,
  NovelRecord,
  ReadingStatus,
} from '../../shared/types';
import { buildEbook } from './epubBuilder';
import { LibraryStore } from './libraryStore';
import { sanitizeFilename } from './paths';

const execFileAsync = promisify(execFile);

// Known Kobo model suffix codes from .kobo/version
const KOBO_MODEL_MAP: Record<string, string> = {
  '00000000-0000-0000-0000-000000000371': 'Kobo Aura H2O',
  '00000000-0000-0000-0000-000000000373': 'Kobo Aura ONE',
  '00000000-0000-0000-0000-000000000374': 'Kobo Aura H2O Edition 2',
  '00000000-0000-0000-0000-000000000376': 'Kobo Clara HD',
  '00000000-0000-0000-0000-000000000377': 'Kobo Forma',
  '00000000-0000-0000-0000-000000000380': 'Kobo Forma 32GB',
  '00000000-0000-0000-0000-000000000382': 'Kobo Nia',
  '00000000-0000-0000-0000-000000000384': 'Kobo Libra H2O',
  '00000000-0000-0000-0000-000000000386': 'Kobo Clara 2E',
  '00000000-0000-0000-0000-000000000387': 'Kobo Elipsa',
  '00000000-0000-0000-0000-000000000388': 'Kobo Libra 2',
  '00000000-0000-0000-0000-000000000383': 'Kobo Sage',
  '00000000-0000-0000-0000-000000000389': 'Kobo Elipsa 2E',
  '00000000-0000-0000-0000-000000000390': 'Kobo Libra Colour',
  '00000000-0000-0000-0000-000000000391': 'Kobo Clara BW',
  '00000000-0000-0000-0000-000000000393': 'Kobo Clara Colour',
};

let sqlJsPromise: Promise<SqlJsStatic> | null = null;

async function getSqlJs(): Promise<SqlJsStatic> {
  if (!sqlJsPromise) {
    sqlJsPromise = initSqlJs({
      locateFile: (file: string) => {
        try {
          const resolved = require.resolve(`sql.js/dist/${file}`);
          const unpacked = resolved.replace('app.asar', 'app.asar.unpacked');
          if (fs.existsSync(unpacked)) return unpacked;
          return resolved;
        } catch {
          return file;
        }
      },
    });
  }
  return sqlJsPromise;
}

export function formatKoboSubfolder(template: string, novel: NovelRecord): string {
  const cleanedTemplate = (template || 'Syosetu').trim();
  const rendered = cleanedTemplate
    .replace(/\{author\}/gi, sanitizeFilename(novel.author || 'Unknown', 60))
    .replace(/\{title\}/gi, sanitizeFilename(novel.customTitle || novel.title, 80))
    .replace(/\{code\}/gi, sanitizeFilename(novel.seriesCode, 30))
    .replace(/\{shelf\}/gi, sanitizeFilename(novel.shelves[0] || 'Library', 40));

  const segments = rendered
    .split(/[\\/]+/)
    .map((s) => sanitizeFilename(s, 80))
    .filter((s) => s && s !== '.' && s !== '..');

  return segments.join('/');
}

function inspectKoboMount(mountPath: string, isCustomPath = false): KoboDevice | null {
  try {
    if (!fs.existsSync(mountPath)) return null;
    const koboDir = path.join(mountPath, '.kobo');
    const dbPath = path.join(koboDir, 'KoboReader.sqlite');
    const versionPath = path.join(koboDir, 'version');

    const hasKoboDir = fs.existsSync(koboDir);
    const hasDatabase = fs.existsSync(dbPath);
    const hasVersion = fs.existsSync(versionPath);

    if (!isCustomPath && !hasKoboDir && !hasDatabase && !hasVersion) {
      return null;
    }

    let serial: string | undefined;
    let firmwareVersion: string | undefined;
    let model: string | undefined;

    if (hasVersion) {
      try {
        const raw = fs.readFileSync(versionPath, 'utf-8').trim();
        const parts = raw.split(',');
        if (parts.length >= 1 && parts[0]) serial = parts[0].trim();
        if (parts.length >= 3 && parts[2]) firmwareVersion = parts[2].trim();
        if (parts.length >= 6 && parts[5]) {
          const modelCode = parts[5].trim();
          model = KOBO_MODEL_MAP[modelCode] || `Kobo eReader (${modelCode.slice(-4)})`;
        }
      } catch {
        // ignore version parse failure
      }
    }

    let totalBytes: number | undefined;
    let freeBytes: number | undefined;
    try {
      const stat = fs.statfsSync(mountPath);
      totalBytes = Number(stat.blocks) * Number(stat.bsize);
      freeBytes = Number(stat.bavail) * Number(stat.bsize);
    } catch {
      // statfsSync may not be available on every virtual filesystem
    }

    const volumeName = path.basename(mountPath) || mountPath;
    return {
      id: serial || mountPath,
      name: model || (volumeName === 'KOBOeReader' ? 'Kobo eReader' : volumeName),
      mountPath,
      model,
      serial,
      firmwareVersion,
      totalBytes,
      freeBytes,
      isCustomPath,
      hasDatabase,
    };
  } catch {
    return null;
  }
}

export class KoboService {
  private store: LibraryStore;

  constructor(store: LibraryStore) {
    this.store = store;
  }

  public async detectDevices(): Promise<KoboDevice[]> {
    const found: KoboDevice[] = [];
    const seenPaths = new Set<string>();

    const tryAdd = (candidatePath: string, isCustom = false) => {
      const normalized = path.resolve(candidatePath);
      if (seenPaths.has(normalized)) return;
      const dev = inspectKoboMount(normalized, isCustom);
      if (dev) {
        seenPaths.add(normalized);
        found.push(dev);
      }
    };

    // 1. Check user-configured custom mount path (useful for custom mount points or testing)
    const customPath = this.store.getSettings().koboCustomMountPath?.trim();
    if (customPath && fs.existsSync(customPath)) {
      tryAdd(customPath, true);
    }

    // 2. Platform-specific USB mount discovery
    if (process.platform === 'darwin') {
      const volumesDir = '/Volumes';
      if (fs.existsSync(volumesDir)) {
        try {
          for (const entry of fs.readdirSync(volumesDir)) {
            tryAdd(path.join(volumesDir, entry));
          }
        } catch {
          // ignore permission errors
        }
      }
    } else if (process.platform === 'win32') {
      // Scan mounted drive letters D:\ through Z:\
      for (let code = 68; code <= 90; code++) {
        const drive = `${String.fromCharCode(code)}:\\`;
        try {
          if (fs.existsSync(path.join(drive, '.kobo'))) {
            tryAdd(drive);
          }
        } catch {
          // ignore inaccessible drives
        }
      }
    } else {
      // Linux mount locations
      const user = os.userInfo().username;
      const roots = [`/media/${user}`, `/run/media/${user}`, '/media', '/mnt'];
      for (const root of roots) {
        if (!fs.existsSync(root)) continue;
        try {
          for (const entry of fs.readdirSync(root)) {
            tryAdd(path.join(root, entry));
          }
        } catch {
          // ignore
        }
      }
    }

    return found;
  }

  public async readKoboBooks(mountPath: string): Promise<KoboBookEntry[]> {
    const dbPath = path.join(mountPath, '.kobo', 'KoboReader.sqlite');
    if (!fs.existsSync(dbPath)) {
      return [];
    }

    // Read a snapshot copy into memory so we NEVER lock or modify KoboReader.sqlite
    const dbBuffer = fs.readFileSync(dbPath);
    const SQL = await getSqlJs();
    const db = new SQL.Database(new Uint8Array(dbBuffer));

    try {
      // Discover available columns for cross-firmware safety
      const pragmaRes = db.exec('PRAGMA table_info(content)');
      const availableCols = new Set<string>();
      if (pragmaRes.length > 0) {
        for (const row of pragmaRes[0].values) {
          if (typeof row[1] === 'string') {
            availableCols.add(row[1]);
          }
        }
      }

      if (!availableCols.has('ContentID') || !availableCols.has('Title')) {
        return [];
      }

      const selectCols = [
        'ContentID',
        'Title',
        availableCols.has('Attribution') ? 'Attribution' : "'' AS Attribution",
        availableCols.has('___PercentRead') ? '___PercentRead' : '0 AS ___PercentRead',
        availableCols.has('ReadStatus') ? 'ReadStatus' : '0 AS ReadStatus',
        availableCols.has('DateLastRead') ? 'DateLastRead' : 'NULL AS DateLastRead',
        availableCols.has('TimeSpentReading') ? 'TimeSpentReading' : '0 AS TimeSpentReading',
      ];

      const whereClause = availableCols.has('ContentType')
        ? "WHERE ContentType = '6' OR ContentType = 6"
        : '';

      const res = db.exec(`SELECT ${selectCols.join(', ')} FROM content ${whereClause}`);
      if (res.length === 0) return [];

      const library = this.store.listNovels();
      const entries: KoboBookEntry[] = [];

      for (const row of res[0].values) {
        const contentId = String(row[0] || '');
        const title = String(row[1] || '').trim();
        const author = String(row[2] || '').trim();
        const percentRead = Math.max(0, Math.min(100, Math.round(Number(row[3] || 0))));
        const readStatus = Number(row[4] || 0);
        const dateLastRead = row[5] ? String(row[5]) : undefined;
        const timeSpentSeconds = row[6] ? Number(row[6]) : undefined;

        let filePath: string | undefined;
        if (contentId.startsWith('file:///mnt/onboard/')) {
          filePath = decodeURIComponent(contentId.replace('file:///mnt/onboard/', ''));
        }

        const matched = this.matchNovel(library, { title, author, filePath });

        entries.push({
          contentId,
          title,
          author,
          percentRead,
          readStatus,
          dateLastRead,
          timeSpentSeconds,
          filePath,
          matchedSeriesCode: matched?.seriesCode,
        });
      }

      return entries;
    } finally {
      db.close();
    }
  }

  private matchNovel(
    library: NovelRecord[],
    koboBook: { title: string; author: string; filePath?: string }
  ): NovelRecord | undefined {
    const norm = (s: string) => s.toLowerCase().replace(/[\s\u3000\-_]+/g, '');
    const kTitle = norm(koboBook.title);
    const kPath = koboBook.filePath ? koboBook.filePath.replace(/\\/g, '/').toLowerCase() : '';

    // 1. Direct synced relative path match
    if (kPath) {
      const byPath = library.find(
        (n) => n.koboSync?.filePath && n.koboSync.filePath.replace(/\\/g, '/').toLowerCase() === kPath
      );
      if (byPath) return byPath;
    }

    // 2. Exact normalized title match
    if (kTitle) {
      const byTitle = library.find(
        (n) => norm(n.customTitle || n.title) === kTitle || norm(n.title) === kTitle
      );
      if (byTitle) return byTitle;
    }

    // 3. Filename basename match
    if (kPath) {
      const base = path
        .basename(kPath)
        .replace(/\.kepub\.epub$/i, '')
        .replace(/\.epub$/i, '');
      const normBase = norm(base);
      const byFile = library.find(
        (n) => norm(sanitizeFilename(n.customTitle || n.title)) === normBase
      );
      if (byFile) return byFile;
    }

    return undefined;
  }

  public async syncProgressFromKobo(mountPath: string): Promise<KoboProgressSyncResult> {
    const koboBooks = await this.readKoboBooks(mountPath);
    const updatedNovels: KoboProgressSyncResult['updatedNovels'] = [];
    let matchedBooks = 0;

    for (const entry of koboBooks) {
      if (!entry.matchedSeriesCode) continue;
      matchedBooks += 1;

      const novel = this.store.getNovel(entry.matchedSeriesCode);
      if (!novel) continue;

      const prevPercent = novel.readingPercent;
      const denom = Math.max(novel.builtChapters || novel.cachedChapters, novel.totalRemoteChapters, 1);

      let newStatus: ReadingStatus = novel.readingStatus;
      let newPercent = entry.percentRead;
      if (entry.readStatus === 2 || entry.percentRead >= 99) {
        newPercent = 100;
        newStatus =
          novel.publicationStatus === 'ongoing' && novel.totalRemoteChapters > novel.cachedChapters
            ? 'reading'
            : 'completed';
      } else if (entry.readStatus === 1 || entry.percentRead > 0) {
        newStatus = 'reading';
      }

      const estimatedChapter = Math.min(
        denom,
        Math.max(0, Math.round((newPercent / 100) * denom))
      );

      const shouldUpdateProgress =
        newPercent !== novel.readingPercent ||
        newStatus !== novel.readingStatus ||
        (entry.dateLastRead && entry.dateLastRead !== novel.koboSync?.koboDateLastRead);

      this.store.patchNovel(novel.seriesCode, {
        readingPercent: newPercent,
        currentChapter: estimatedChapter,
        readingStatus: newStatus,
        lastReadAt: entry.dateLastRead || novel.lastReadAt || new Date().toISOString(),
        koboSync: {
          filePath: entry.filePath || novel.koboSync?.filePath || '',
          format: entry.filePath?.endsWith('.kepub.epub') ? 'kepub' : novel.koboSync?.format || 'epub',
          syncedAt: novel.koboSync?.syncedAt || new Date().toISOString(),
          syncedChapters: novel.koboSync?.syncedChapters || novel.builtChapters || novel.cachedChapters,
          koboPercentRead: entry.percentRead,
          koboReadStatus: entry.readStatus,
          koboDateLastRead: entry.dateLastRead,
        },
      });

      if (shouldUpdateProgress) {
        updatedNovels.push({
          seriesCode: novel.seriesCode,
          title: novel.customTitle || novel.title,
          previousPercent: prevPercent,
          newPercent,
          newChapter: estimatedChapter,
          newStatus,
        });
      }
    }

    return {
      updatedNovels,
      totalBooksOnKobo: koboBooks.length,
      matchedBooks,
    };
  }

  public async sendToKobo(
    seriesCodes: string[],
    mountPath: string,
    explicitFormat?: ExportFormat
  ): Promise<{
    sent: Array<{ seriesCode: string; destinationPath: string }>;
    errors: Array<{ seriesCode: string; error: string }>;
  }> {
    if (!fs.existsSync(mountPath)) {
      throw new Error(`Kobo mount path is not accessible: ${mountPath}`);
    }

    const settings = this.store.getSettings();
    const paths = this.store.getLibraryPaths();
    const sent: Array<{ seriesCode: string; destinationPath: string }> = [];
    const errors: Array<{ seriesCode: string; error: string }> = [];

    for (const seriesCode of seriesCodes) {
      try {
        const novel = this.store.getNovel(seriesCode);
        if (!novel) {
          errors.push({ seriesCode, error: 'Novel not found in library.' });
          continue;
        }
        if (novel.cachedChapters === 0) {
          errors.push({ seriesCode, error: 'No downloaded chapters yet. Download chapters first.' });
          continue;
        }

        const format: ExportFormat =
          explicitFormat ||
          (settings.koboPreferKepub ? 'kepub' : novel.buildOptions.preferredFormat || 'epub');

        // Ensure freshly built ebook exists
        let sourcePath = format === 'kepub' ? novel.kepubPath : novel.epubPath;
        const needsRebuild =
          !sourcePath ||
          !fs.existsSync(sourcePath) ||
          novel.builtChapters < novel.cachedChapters;

        if (needsRebuild) {
          const built = await buildEbook({
            novel,
            paths,
            format,
            downloadMissingImages: false,
          });
          sourcePath = built.outputPath;
          this.store.patchNovel(seriesCode, {
            builtChapters: built.chapterCount,
            lastBuiltAt: new Date().toISOString(),
            ...(format === 'kepub' ? { kepubPath: built.outputPath } : { epubPath: built.outputPath }),
          });
        }

        const refreshedNovel = this.store.getNovel(seriesCode)!;
        const subfolder = formatKoboSubfolder(settings.koboSubfolderTemplate, refreshedNovel);
        const targetDir = subfolder ? path.join(mountPath, subfolder) : mountPath;
        fs.mkdirSync(targetDir, { recursive: true });

        const displayTitle = refreshedNovel.customTitle || refreshedNovel.title;
        const ext = format === 'kepub' ? '.kepub.epub' : '.epub';
        const fileName = `${sanitizeFilename(displayTitle, 100)}${ext}`;
        const destAbsPath = path.join(targetDir, fileName);
        const destRelPath = path.relative(mountPath, destAbsPath).replace(/\\/g, '/');

        // Remove stale previous file on Kobo if path/format changed to avoid duplicates
        if (refreshedNovel.koboSync?.filePath && refreshedNovel.koboSync.filePath !== destRelPath) {
          const oldAbsPath = path.join(mountPath, refreshedNovel.koboSync.filePath);
          if (fs.existsSync(oldAbsPath)) {
            try {
              fs.unlinkSync(oldAbsPath);
            } catch {
              // ignore cleanup errors
            }
          }
        }

        // Write and fsync to flush USB write buffers cleanly
        const data = fs.readFileSync(sourcePath!);
        const fd = fs.openSync(destAbsPath, 'w');
        try {
          fs.writeSync(fd, data);
          fs.fsyncSync(fd);
        } finally {
          fs.closeSync(fd);
        }

        this.store.patchNovel(seriesCode, {
          koboSync: {
            ...refreshedNovel.koboSync,
            filePath: destRelPath,
            format,
            syncedAt: new Date().toISOString(),
            syncedChapters: refreshedNovel.builtChapters || refreshedNovel.cachedChapters,
          },
        });

        sent.push({ seriesCode, destinationPath: destAbsPath });
      } catch (err) {
        errors.push({
          seriesCode,
          error: err instanceof Error ? err.message : String(err),
        });
      }
    }

    return { sent, errors };
  }

  public async ejectDevice(mountPath: string): Promise<{ success: boolean; message: string }> {
    const customPath = this.store.getSettings().koboCustomMountPath?.trim();
    if (customPath && path.resolve(customPath) === path.resolve(mountPath)) {
      return {
        success: true,
        message: 'All files have been flushed to the custom Kobo folder. Safe to disconnect.',
      };
    }

    try {
      if (process.platform === 'darwin') {
        try {
          await execFileAsync('diskutil', ['eject', mountPath], { timeout: 15000 });
          return {
            success: true,
            message: 'Kobo safely ejected! Your Kobo will now import the new books.',
          };
        } catch {
          await execFileAsync('hdiutil', ['detach', mountPath], { timeout: 15000 });
          return {
            success: true,
            message: 'Kobo volume detached safely. You can unplug USB now.',
          };
        }
      }

      if (process.platform === 'win32') {
        // Extract drive letter like "E:"
        const match = /^([A-Za-z]:)/.exec(mountPath);
        if (!match) {
          return { success: false, message: `Invalid Windows drive path: ${mountPath}` };
        }
        const drive = match[1];
        const psScript = `$driveEject = New-Object -comObject Shell.Application; $item = $driveEject.Namespace(17).ParseName('${drive}'); if ($item) { $item.InvokeVerb('Eject'); Start-Sleep -Milliseconds 1200; Write-Output 'OK' } else { Write-Error 'Drive not found' }`;
        await execFileAsync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', psScript], {
          timeout: 15000,
        });
        return {
          success: true,
          message: `Kobo (${drive}) safely ejected! Wait for your Kobo to begin importing.`,
        };
      }

      // Linux fallback
      try {
        await execFileAsync('sync', [], { timeout: 5000 });
        await execFileAsync('umount', [mountPath], { timeout: 15000 });
        return {
          success: true,
          message: 'Kobo safely unmounted. You can unplug USB now.',
        };
      } catch (err) {
        return {
          success: false,
          message: `Could not unmount ${mountPath} automatically (${err instanceof Error ? err.message : String(err)}). Please eject from your system file manager.`,
        };
      }
    } catch (err) {
      return {
        success: false,
        message: `Failed to eject Kobo: ${err instanceof Error ? err.message : String(err)}. Make sure no files on the Kobo are open.`,
      };
    }
  }
}
