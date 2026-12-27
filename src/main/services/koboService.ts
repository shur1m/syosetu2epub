import { execFile } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import type { SqlJsStatic } from 'sql.js';
import { promisify } from 'util';
import {
  ExportFormat,
  KoboBookEntry,
  KoboDevice,
  KoboProgressSyncResult,
  NovelRecord,
  ReadingStatus,
} from '../../shared/types';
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
    // Lazy-load sql.js so startup never pays its module load cost unless a Kobo is synced
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const mod = require('sql.js');
    const initSqlJs = mod.default || mod;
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
  return sqlJsPromise!;
}

async function pathExistsAsync(targetPath: string): Promise<boolean> {
  try {
    await fs.promises.access(targetPath);
    return true;
  } catch {
    return false;
  }
}

export function extractChapterFromBookmark(
  chapterIdBookmarked?: string,
  novel?: NovelRecord,
  chapterTitleById?: Map<string, string>
): number | undefined {
  if (!chapterIdBookmarked) return undefined;
  const raw = chapterIdBookmarked.trim();
  if (!raw) return undefined;

  // Match Syosetu2EPUB desktop (OEBPS/ch_42.xhtml) and legacy Python CLI (OEBPS/42.xhtml)
  // Also handles KEPUB (!!OEBPS/ch_42.xhtml#kobo.5.1) and EPUB (#(12)OEBPS/ch_42.xhtml)
  const fileMatch = /(?:^|[!/#(])(?:OEBPS\/|Text\/)?(?:ch_|chapter[_-]?)?(\d+)\.x?html?(?:$|[#?])/i.exec(
    raw
  );
  if (fileMatch) {
    const parsed = Number(fileMatch[1]);
    if (Number.isInteger(parsed) && parsed > 0) {
      return parsed;
    }
  }

  // Fallback: match Kobo chapter row Title against novel.chapters
  if (novel && chapterTitleById && novel.chapters.length > 0) {
    const baseId = raw.split('#')[0];
    const koboChTitle = chapterTitleById.get(raw) || chapterTitleById.get(baseId);
    if (koboChTitle) {
      const norm = (s: string) => s.normalize('NFKC').replace(/[\s\u3000]+/g, '').toLowerCase();
      const target = norm(koboChTitle);
      const found = novel.chapters.find((c) => norm(c.title) === target);
      if (found) return found.index;
    }
  }

  return undefined;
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

async function inspectKoboMountAsync(
  mountPath: string,
  isCustomPath = false
): Promise<KoboDevice | null> {
  try {
    if (!(await pathExistsAsync(mountPath))) return null;
    const koboDir = path.join(mountPath, '.kobo');
    const dbPath = path.join(koboDir, 'KoboReader.sqlite');
    const versionPath = path.join(koboDir, 'version');

    const [hasKoboDir, hasDatabase, hasVersion] = await Promise.all([
      pathExistsAsync(koboDir),
      pathExistsAsync(dbPath),
      pathExistsAsync(versionPath),
    ]);

    if (!isCustomPath && !hasKoboDir && !hasDatabase && !hasVersion) {
      return null;
    }

    let serial: string | undefined;
    let firmwareVersion: string | undefined;
    let model: string | undefined;

    if (hasVersion) {
      try {
        const raw = (await fs.promises.readFile(versionPath, 'utf-8')).trim();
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
      if (typeof fs.promises.statfs === 'function') {
        const stat = await fs.promises.statfs(mountPath);
        totalBytes = Number(stat.blocks) * Number(stat.bsize);
        freeBytes = Number(stat.bavail) * Number(stat.bsize);
      }
    } catch {
      // statfs may not be available on every virtual filesystem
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
    const candidates: Array<{ mountPath: string; isCustom: boolean }> = [];
    const seenPaths = new Set<string>();

    const queueCandidate = (candidatePath: string, isCustom = false) => {
      const normalized = path.resolve(candidatePath);
      if (seenPaths.has(normalized)) return;
      seenPaths.add(normalized);
      candidates.push({ mountPath: normalized, isCustom });
    };

    // 1. Check user-configured custom mount path (useful for custom mount points or testing)
    const customPath = this.store.getSettings().koboCustomMountPath?.trim();
    if (customPath && (await pathExistsAsync(customPath))) {
      queueCandidate(customPath, true);
    }

    // 2. Platform-specific USB mount discovery (all async to avoid blocking main event loop)
    if (process.platform === 'darwin') {
      const volumesDir = '/Volumes';
      try {
        const entries = await fs.promises.readdir(volumesDir);
        for (const entry of entries) {
          queueCandidate(path.join(volumesDir, entry));
        }
      } catch {
        // ignore permission errors or missing dir
      }
    } else if (process.platform === 'win32') {
      // Scan mounted drive letters D:\ through Z:\ concurrently
      const driveChecks = Array.from({ length: 23 }, (_, i) => `${String.fromCharCode(68 + i)}:\\`);
      const hits = await Promise.all(
        driveChecks.map(async (drive) =>
          (await pathExistsAsync(path.join(drive, '.kobo'))) ? drive : null
        )
      );
      for (const drive of hits) {
        if (drive) queueCandidate(drive);
      }
    } else {
      // Linux mount locations
      const user = os.userInfo().username;
      const roots = [`/media/${user}`, `/run/media/${user}`, '/media', '/mnt'];
      await Promise.all(
        roots.map(async (root) => {
          try {
            const entries = await fs.promises.readdir(root);
            for (const entry of entries) {
              queueCandidate(path.join(root, entry));
            }
          } catch {
            // ignore missing/inaccessible mount roots
          }
        })
      );
    }

    const inspected = await Promise.all(
      candidates.map((c) => inspectKoboMountAsync(c.mountPath, c.isCustom))
    );
    return inspected.filter((dev): dev is KoboDevice => dev !== null);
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
        availableCols.has('ChapterIDBookmarked')
          ? 'ChapterIDBookmarked'
          : 'NULL AS ChapterIDBookmarked',
      ];

      const whereParts: string[] = [];
      if (availableCols.has('ContentType')) {
        whereParts.push("(ContentType = '6' OR ContentType = 6)");
      }
      if (availableCols.has('IsDownloaded')) {
        whereParts.push("(IsDownloaded IS NULL OR IsDownloaded = 'true' OR IsDownloaded = 1)");
      }
      const whereClause = whereParts.length > 0 ? `WHERE ${whereParts.join(' AND ')}` : '';

      const res = db.exec(`SELECT ${selectCols.join(', ')} FROM content ${whereClause}`);
      if (res.length === 0) return [];

      // Optional chapter title lookup map (ContentType = 9 / 899) for non-standard chapter filenames
      const chapterTitleById = new Map<string, string>();
      if (availableCols.has('ContentType')) {
        try {
          const chRes = db.exec(
            "SELECT ContentID, Title FROM content WHERE ContentType = '9' OR ContentType = 9 OR ContentType = '899' OR ContentType = 899"
          );
          if (chRes.length > 0) {
            for (const chRow of chRes[0].values) {
              const cid = String(chRow[0] || '');
              const ctitle = String(chRow[1] || '').trim();
              if (cid && ctitle) chapterTitleById.set(cid, ctitle);
            }
          }
        } catch {
          // ignore if chapter rows are unavailable
        }
      }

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
        const chapterIdBookmarked = row[7] ? String(row[7]) : undefined;

        let filePath: string | undefined;
        if (contentId.startsWith('file:///mnt/onboard/')) {
          try {
            filePath = decodeURIComponent(contentId.replace('file:///mnt/onboard/', ''));
          } catch {
            filePath = contentId.replace('file:///mnt/onboard/', '');
          }
        }

        const matched = this.matchNovel(library, { contentId, title, author, filePath });
        const detectedChapter = extractChapterFromBookmark(
          chapterIdBookmarked,
          matched,
          chapterTitleById
        );

        entries.push({
          contentId,
          title,
          author,
          percentRead,
          readStatus,
          dateLastRead,
          timeSpentSeconds,
          chapterIdBookmarked,
          detectedChapter,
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
    koboBook: { contentId?: string; title: string; author: string; filePath?: string }
  ): NovelRecord | undefined {
    const norm = (s: string) =>
      s
        .normalize('NFKC')
        .toLowerCase()
        .replace(/[\s\u3000\-_~～〜:：!！?？「」『』【】()（）\[\]・.,。、/\\]+/g, '');

    const kTitle = norm(koboBook.title);
    const kPath = koboBook.filePath ? koboBook.filePath.replace(/\\/g, '/').toLowerCase() : '';
    const kCid = (koboBook.contentId || '').toLowerCase();

    // 1. Direct synced relative path match
    if (kPath) {
      const byPath = library.find(
        (n) => n.koboSync?.filePath && n.koboSync.filePath.replace(/\\/g, '/').toLowerCase() === kPath
      );
      if (byPath) return byPath;
    }

    // 2. Series code embedded in ContentID or filePath (e.g., n4830bu)
    if (kPath || kCid) {
      const byCode = library.find((n) => {
        const code = n.seriesCode.toLowerCase();
        const re = new RegExp(`(^|[^a-z0-9])${code}([^a-z0-9]|$)`);
        return re.test(kPath) || re.test(kCid);
      });
      if (byCode) return byCode;
    }

    // 3. Exact NFKC-normalized title match (handles fullwidth vs halfwidth, punctuation differences)
    if (kTitle) {
      const byTitle = library.find(
        (n) => norm(n.customTitle || n.title) === kTitle || norm(n.title) === kTitle
      );
      if (byTitle) return byTitle;
    }

    // 4. Filename basename match (supports books sideloaded via legacy CLI or Calibre)
    if (kPath) {
      const base = path
        .basename(kPath)
        .replace(/\.kepub\.epub$/i, '')
        .replace(/\.epub$/i, '')
        // Strip trailing " - Author" pattern common in Calibre exports
        .replace(/\s*-\s*[^-]+$/, (m) => (koboBook.author && m.includes(koboBook.author) ? '' : m));
      const normBase = norm(base);
      if (normBase.length >= 4) {
        const byFile = library.find((n) => {
          const nCustom = norm(sanitizeFilename(n.customTitle || n.title));
          const nOrig = norm(sanitizeFilename(n.title));
          return (
            nCustom === normBase ||
            nOrig === normBase ||
            (normBase.length >= 10 && (nCustom.startsWith(normBase) || normBase.startsWith(nCustom)))
          );
        });
        if (byFile) return byFile;
      }
    }

    // 5. Prefix match on long Japanese titles (e.g., subtitle trimmed on Kobo)
    if (kTitle.length >= 10) {
      const byPrefix = library.find((n) => {
        const nTitle = norm(n.title);
        const nCustom = norm(n.customTitle || n.title);
        return (
          nTitle.startsWith(kTitle) ||
          kTitle.startsWith(nTitle) ||
          nCustom.startsWith(kTitle) ||
          kTitle.startsWith(nCustom)
        );
      });
      if (byPrefix) return byPrefix;
    }

    return undefined;
  }

  public async syncProgressFromKobo(mountPath: string): Promise<KoboProgressSyncResult> {
    const koboBooks = await this.readKoboBooks(mountPath);
    const updatedNovels: KoboProgressSyncResult['updatedNovels'] = [];

    // Group by matchedSeriesCode and pick the most relevant / most recently read Kobo entry
    const bestBySeries = new Map<string, KoboBookEntry>();
    for (const entry of koboBooks) {
      if (!entry.matchedSeriesCode) continue;
      const novel = this.store.getNovel(entry.matchedSeriesCode);
      const existing = bestBySeries.get(entry.matchedSeriesCode);
      if (!existing) {
        bestBySeries.set(entry.matchedSeriesCode, entry);
      } else {
        const score = (e: KoboBookEntry): number => {
          let s = 0;
          if (e.dateLastRead) s += 1000;
          if (e.readStatus === 2) s += 300;
          else if (e.readStatus === 1) s += 200;
          if (e.percentRead > 0) s += e.percentRead;
          if (e.detectedChapter) s += 50;
          if (
            novel?.koboSync?.filePath &&
            e.filePath &&
            e.filePath.toLowerCase() === novel.koboSync.filePath.toLowerCase()
          ) {
            s += 40;
          }
          return s;
        };

        const existingDate = existing.dateLastRead || '';
        const candidateDate = entry.dateLastRead || '';
        if (
          (candidateDate && existingDate && candidateDate > existingDate) ||
          (!candidateDate && !existingDate && score(entry) > score(existing)) ||
          (candidateDate && !existingDate)
        ) {
          bestBySeries.set(entry.matchedSeriesCode, entry);
        }
      }
    }

    const matchedBooks = bestBySeries.size;

    for (const [seriesCode, entry] of bestBySeries.entries()) {
      const novel = this.store.getNovel(seriesCode);
      if (!novel) continue;

      const prevPercent = novel.readingPercent;
      const prevChapter = novel.currentChapter;
      const koboHasProgress =
        entry.readStatus > 0 ||
        entry.percentRead > 0 ||
        Boolean(entry.dateLastRead) ||
        Boolean(entry.detectedChapter && entry.detectedChapter > 0);

      // Use syncedChapters if available when estimating from %, otherwise cached/remote chapters
      const koboTotalChapters = Math.max(
        novel.koboSync?.syncedChapters || 0,
        novel.builtChapters || 0,
        novel.cachedChapters || 0,
        novel.totalRemoteChapters || 0,
        1
      );
      const libraryTotalChapters = Math.max(novel.cachedChapters, novel.totalRemoteChapters, 1);

      // Don't wipe out existing desktop reading progress if the Kobo copy is completely untouched/unread;
      // instead push desktop progress into KoboReader.sqlite so opening the book resumes where you left off.
      if (!koboHasProgress && (novel.currentChapter > 0 || novel.readingPercent > 0)) {
        const format: ExportFormat = entry.filePath?.endsWith('.kepub.epub')
          ? 'kepub'
          : novel.koboSync?.format || 'epub';
        let pushedPct = entry.percentRead;
        let pushedStatus = entry.readStatus;
        let pushedDate = entry.dateLastRead;

        if (entry.filePath && novel.currentChapter > 0) {
          const pushed = await this.updateKoboDatabaseEntry({
            mountPath,
            relPath: entry.filePath,
            novel,
            format,
            forceWriteProgress: true,
          });
          if (pushed) {
            pushedPct = pushed.percentRead;
            pushedStatus = pushed.readStatus;
            pushedDate = pushed.dateLastRead;
          }
        }

        this.store.patchNovel(
          novel.seriesCode,
          {
            koboSync: {
              filePath: entry.filePath || novel.koboSync?.filePath || '',
              format,
              syncedAt: novel.koboSync?.syncedAt || new Date().toISOString(),
              syncedChapters:
                novel.koboSync?.syncedChapters || novel.builtChapters || novel.cachedChapters,
              koboPercentRead: pushedPct,
              koboReadStatus: pushedStatus,
              koboDateLastRead: pushedDate,
            },
          },
          { deferPersist: true }
        );
        continue;
      }

      let newStatus: ReadingStatus = novel.readingStatus;
      let newChapter = novel.currentChapter;
      let newPercent = entry.percentRead;

      if (entry.readStatus === 2 || entry.percentRead >= 99) {
        newChapter = entry.detectedChapter
          ? Math.max(entry.detectedChapter, koboTotalChapters)
          : koboTotalChapters;
        newPercent = Math.min(100, Math.round((newChapter / libraryTotalChapters) * 100));
        newStatus =
          novel.publicationStatus === 'ongoing' && novel.totalRemoteChapters > newChapter
            ? 'reading'
            : 'completed';
      } else {
        if (entry.detectedChapter && entry.detectedChapter > 0) {
          newChapter = Math.min(libraryTotalChapters, entry.detectedChapter);
          newPercent =
            entry.percentRead > 0 && koboTotalChapters === libraryTotalChapters
              ? entry.percentRead
              : Math.min(100, Math.round((newChapter / libraryTotalChapters) * 100));
        } else {
          newChapter = Math.min(
            libraryTotalChapters,
            Math.max(0, Math.round((entry.percentRead / 100) * koboTotalChapters))
          );
          newPercent =
            koboTotalChapters === libraryTotalChapters
              ? entry.percentRead
              : Math.min(100, Math.round((newChapter / libraryTotalChapters) * 100));
        }
        if (entry.readStatus === 1 || newPercent > 0 || newChapter > 0) {
          newStatus = 'reading';
        }
      }

      const progressChanged =
        newPercent !== prevPercent ||
        newChapter !== prevChapter ||
        newStatus !== novel.readingStatus;

      this.store.patchNovel(
        novel.seriesCode,
        {
          readingPercent: newPercent,
          currentChapter: newChapter,
          readingStatus: newStatus,
          lastReadAt: entry.dateLastRead || novel.lastReadAt || new Date().toISOString(),
          koboSync: {
            filePath: entry.filePath || novel.koboSync?.filePath || '',
            format: entry.filePath?.endsWith('.kepub.epub')
              ? 'kepub'
              : novel.koboSync?.format || 'epub',
            syncedAt: novel.koboSync?.syncedAt || new Date().toISOString(),
            syncedChapters:
              novel.koboSync?.syncedChapters || novel.builtChapters || novel.cachedChapters,
            koboPercentRead: entry.percentRead,
            koboReadStatus: entry.readStatus,
            koboDateLastRead: entry.dateLastRead,
          },
        },
        { deferPersist: true }
      );

      if (progressChanged) {
        updatedNovels.push({
          seriesCode: novel.seriesCode,
          title: novel.customTitle || novel.title,
          previousPercent: prevPercent,
          newPercent,
          newChapter,
          newStatus,
        });
      }
    }

    await this.store.flushPersistAsync();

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

        // Ensure freshly built ebook exists (also rebuild if cover, title, or format options changed)
        let sourcePath = format === 'kepub' ? novel.kepubPath : novel.epubPath;
        const sourceExists = Boolean(sourcePath && fs.existsSync(sourcePath));
        const coverNewerThanBuild = Boolean(
          sourceExists &&
            novel.coverPath &&
            fs.existsSync(novel.coverPath) &&
            fs.statSync(novel.coverPath).mtimeMs > fs.statSync(sourcePath!).mtimeMs
        );
        const metaUpdatedSinceBuild = Boolean(
          !novel.lastBuiltAt || novel.updatedAt > novel.lastBuiltAt
        );
        const needsRebuild =
          !sourceExists ||
          novel.builtChapters < novel.cachedChapters ||
          coverNewerThanBuild ||
          metaUpdatedSinceBuild;

        if (needsRebuild) {
          const { buildEbook } = await import('./epubBuilder');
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

        // Preserve (or initialize) reading progress in KoboReader.sqlite and update ___FileSize
        // so Kobo does not treat the updated file as a brand-new unread book and reset to page 1.
        const dbSyncResult = await this.updateKoboDatabaseEntry({
          mountPath,
          relPath: destRelPath,
          fileSize: data.length,
          novel: refreshedNovel,
          format,
        });

        this.store.patchNovel(seriesCode, {
          koboSync: {
            ...refreshedNovel.koboSync,
            filePath: destRelPath,
            format,
            syncedAt: new Date().toISOString(),
            syncedChapters: refreshedNovel.builtChapters || refreshedNovel.cachedChapters,
            ...(dbSyncResult
              ? {
                  koboPercentRead: dbSyncResult.percentRead,
                  koboReadStatus: dbSyncResult.readStatus,
                  koboDateLastRead: dbSyncResult.dateLastRead,
                }
              : {}),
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

  /**
   * Safely updates an existing book row in KoboReader.sqlite:
   * - Updates `___FileSize` when replacing a file so Kobo Nickel does not wipe reading progress on eject.
   * - Preserves Kobo's exact sentence-level `ChapterIDBookmarked` when Kobo is already at the same chapter,
   *   or writes the desktop app's `currentChapter` / `___PercentRead` / `ReadStatus` when Kobo is unread
   *   or the user updated the chapter in the desktop app.
   */
  private async updateKoboDatabaseEntry(params: {
    mountPath: string;
    relPath: string;
    fileSize?: number;
    novel: NovelRecord;
    format: ExportFormat;
    forceWriteProgress?: boolean;
  }): Promise<{ percentRead: number; readStatus: number; dateLastRead?: string } | null> {
    const { mountPath, relPath, fileSize, novel, format, forceWriteProgress } = params;
    const dbPath = path.join(mountPath, '.kobo', 'KoboReader.sqlite');
    if (!fs.existsSync(dbPath)) {
      return null;
    }

    // Safety guard: do not modify if an uncheckpointed non-empty WAL exists
    const walPath = `${dbPath}-wal`;
    try {
      if (fs.existsSync(walPath) && fs.statSync(walPath).size > 0) {
        return null;
      }
    } catch {
      // ignore stat errors
    }

    const dbBuffer = fs.readFileSync(dbPath);
    const SQL = await getSqlJs();
    const db = new SQL.Database(new Uint8Array(dbBuffer));

    try {
      const pragmaRes = db.exec('PRAGMA table_info(content)');
      const availableCols = new Set<string>();
      if (pragmaRes.length > 0) {
        for (const row of pragmaRes[0].values) {
          if (typeof row[1] === 'string') {
            availableCols.add(row[1]);
          }
        }
      }
      if (!availableCols.has('ContentID')) {
        return null;
      }

      const selectCols = [
        'ContentID',
        availableCols.has('ChapterIDBookmarked')
          ? 'ChapterIDBookmarked'
          : 'NULL AS ChapterIDBookmarked',
        availableCols.has('___PercentRead') ? '___PercentRead' : '0 AS ___PercentRead',
        availableCols.has('ReadStatus') ? 'ReadStatus' : '0 AS ReadStatus',
        availableCols.has('DateLastRead') ? 'DateLastRead' : 'NULL AS DateLastRead',
      ];
      const typeFilter = availableCols.has('ContentType')
        ? "WHERE (ContentType = '6' OR ContentType = 6)"
        : '';

      const res = db.exec(`SELECT ${selectCols.join(', ')} FROM content ${typeFilter}`);
      if (res.length === 0) return null;

      const targetNorm = relPath.replace(/\\/g, '/').toLowerCase();
      let matchedRow: {
        contentId: string;
        bookmark?: string;
        percentRead: number;
        readStatus: number;
        dateLastRead?: string;
      } | null = null;
      let kepubBookmarkUsesPrefix: boolean | null = null;

      for (const row of res[0].values) {
        const cid = String(row[0] || '');
        const bm = row[1] ? String(row[1]) : undefined;
        if (
          kepubBookmarkUsesPrefix === null &&
          bm &&
          cid.toLowerCase().endsWith('.kepub.epub')
        ) {
          kepubBookmarkUsesPrefix = bm.includes('!!');
        }
        if (!cid.startsWith('file:///mnt/onboard/')) continue;
        const rawRel = cid.slice('file:///mnt/onboard/'.length);
        let decodedRel = rawRel;
        try {
          decodedRel = decodeURIComponent(rawRel);
        } catch {
          // keep raw
        }
        if (
          rawRel.replace(/\\/g, '/').toLowerCase() === targetNorm ||
          decodedRel.replace(/\\/g, '/').toLowerCase() === targetNorm
        ) {
          matchedRow = {
            contentId: cid,
            bookmark: bm,
            percentRead: Math.max(0, Math.min(100, Math.round(Number(row[2] || 0)))),
            readStatus: Number(row[3] || 0),
            dateLastRead: row[4] ? String(row[4]) : undefined,
          };
        }
      }

      if (!matchedRow) {
        return null;
      }

      const updates: string[] = [];
      const values: Array<string | number | null> = [];

      if (fileSize !== undefined && availableCols.has('___FileSize')) {
        updates.push('___FileSize = ?');
        values.push(fileSize);
      }

      const existingChapter = extractChapterFromBookmark(matchedRow.bookmark, novel);
      const shouldWriteProgress =
        novel.currentChapter > 0 &&
        (Boolean(forceWriteProgress) ||
          !matchedRow.bookmark ||
          matchedRow.readStatus === 0 ||
          (existingChapter !== undefined && existingChapter !== novel.currentChapter));

      let resultPercent = matchedRow.percentRead;
      let resultStatus = matchedRow.readStatus;
      let resultDate = matchedRow.dateLastRead;

      if (shouldWriteProgress) {
        const totalChapters = Math.max(
          novel.builtChapters || 0,
          novel.cachedChapters || 0,
          novel.totalRemoteChapters || 0,
          1
        );
        const targetChapter = Math.max(1, Math.min(novel.currentChapter, totalChapters));
        const pct = Math.max(1, Math.min(100, Math.round((targetChapter / totalChapters) * 100)));
        const readStatus = novel.readingStatus === 'completed' || pct >= 100 ? 2 : 1;
        const dateLastRead = novel.lastReadAt || new Date().toISOString();

        // Check if Kobo already has a ContentType=9 row for this chapter to match its exact ContentID
        let chapterContentId: string | undefined;
        if (availableCols.has('BookID') && availableCols.has('ContentType')) {
          try {
            const stmt = db.prepare(
              "SELECT ContentID FROM content WHERE BookID = ? AND (ContentType = '9' OR ContentType = 9)"
            );
            stmt.bind([matchedRow.contentId]);
            const targetPattern = new RegExp(`(?:^|[!/#(])(?:OEBPS/|Text/)?ch_${targetChapter}\\.xhtml(?:$|-)`, 'i');
            while (stmt.step()) {
              const chRow = stmt.get();
              const chCid = String(chRow[0] || '');
              if (targetPattern.test(chCid)) {
                chapterContentId = chCid;
                break;
              }
            }
            stmt.free();
          } catch {
            // ignore chapter row lookup errors
          }
        }

        let bookmarkStr: string;
        if (format === 'kepub') {
          const usePrefix = kepubBookmarkUsesPrefix !== false;
          if (chapterContentId) {
            bookmarkStr = `${chapterContentId.replace(/-\d+$/, '')}#kobo.0.1`;
          } else if (usePrefix) {
            bookmarkStr = `${matchedRow.contentId}!!OEBPS/ch_${targetChapter}.xhtml#kobo.0.1`;
          } else {
            bookmarkStr = `OEBPS/ch_${targetChapter}.xhtml#kobo.0.1`;
          }
        } else {
          bookmarkStr = chapterContentId || `OEBPS/ch_${targetChapter}.xhtml`;
        }

        if (availableCols.has('ChapterIDBookmarked')) {
          updates.push('ChapterIDBookmarked = ?');
          values.push(bookmarkStr);
        }
        if (availableCols.has('___PercentRead')) {
          updates.push('___PercentRead = ?');
          values.push(pct);
        }
        if (availableCols.has('ReadStatus')) {
          updates.push('ReadStatus = ?');
          values.push(readStatus);
        }
        if (availableCols.has('DateLastRead')) {
          updates.push('DateLastRead = ?');
          values.push(dateLastRead);
        }
        if (availableCols.has('ReadStateSynced')) {
          updates.push('ReadStateSynced = ?');
          values.push('false');
        }
        if (format === 'epub' && availableCols.has('AdobeLocation')) {
          updates.push('AdobeLocation = ?');
          values.push(null);
        }

        resultPercent = pct;
        resultStatus = readStatus;
        resultDate = dateLastRead;
      }

      if (updates.length > 0) {
        values.push(matchedRow.contentId);
        db.run(`UPDATE content SET ${updates.join(', ')} WHERE ContentID = ?`, values);

        const exported = Buffer.from(db.export());
        const tmpPath = `${dbPath}.${process.pid}.${Date.now()}.tmp`;
        const fd = fs.openSync(tmpPath, 'w');
        try {
          fs.writeSync(fd, exported);
          fs.fsyncSync(fd);
        } finally {
          fs.closeSync(fd);
        }
        fs.renameSync(tmpPath, dbPath);
      }

      return {
        percentRead: resultPercent,
        readStatus: resultStatus,
        dateLastRead: resultDate,
      };
    } catch {
      return null;
    } finally {
      db.close();
    }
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
