import { app, BrowserWindow, dialog, ipcMain, Menu, nativeTheme, protocol, session, shell } from 'electron';
import fs from 'fs';
import path from 'path';
import {
  AddNovelRequest,
  AppSettings,
  BookmeterAccountStatus,
  BookmeterBook,
  BookmeterSearchItem,
  BookmeterShelf,
  BookRecommendationRequest,
  ContinueDownloadRequest,
  CoverPalette,
  DiscoverQuery,
  DownloadTaskProgress,
  ExportFormat,
  KoboDevice,
  NovelRecord,
  SyosetuRecommendationRequest,
  ThemeMode,
} from '../shared/types';
import { BookmeterService } from './services/bookmeterService';
import { BookRecommendationService } from './services/bookRecommendationService';
import { CoverService, getMimeTypeForPath } from './services/coverService';
import { DownloadManager } from './services/downloadManager';
import { KoboService } from './services/koboService';
import { LibraryStore } from './services/libraryStore';
import { migrateLegacyChapterCacheAsync, sanitizeFilename } from './services/paths';
import { SyosetuDiscoveryService } from './services/syosetuDiscoveryService';

const BOOKMETER_PARTITION = 'persist:bookmeter';
const COVER_PROTOCOL = 'syosetu-cover';

protocol.registerSchemesAsPrivileged([
  {
    scheme: COVER_PROTOCOL,
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
    },
  },
]);

let mainWindow: BrowserWindow | null = null;
let store: LibraryStore;
let coverService: CoverService;
let downloadManager: DownloadManager;
let koboService: KoboService;
let discoveryService: SyosetuDiscoveryService;
let bookmeterService: BookmeterService;
let bookRecommendationService: BookRecommendationService;
let koboPollTimer: NodeJS.Timeout | null = null;
let koboStartTimer: NodeJS.Timeout | null = null;
let bookmeterSyncTimer: NodeJS.Timeout | null = null;
let bookmeterStartTimer: NodeJS.Timeout | null = null;
let reconcileTimer: NodeJS.Timeout | null = null;
let fullLoadWarmTimer: NodeJS.Timeout | null = null;
let legacyMigrateTimer: NodeJS.Timeout | null = null;
let lastKoboSignature = '';
let lastKoboDevices: KoboDevice[] | null = null;
let lastKoboScanAt = 0;
let koboPollInFlight: Promise<KoboDevice[]> | null = null;

const coverVersionMap = new Map<string, number>();

function bumpCoverVersion(seriesCode: string): number {
  const version = Date.now();
  coverVersionMap.set(seriesCode, version);
  return version;
}

function buildCoverUrlForNovel(novel: NovelRecord): string | undefined {
  if (!novel.coverPath) return undefined;
  const fileName = path.basename(novel.coverPath);
  if (!fileName) return undefined;
  const version = coverVersionMap.get(novel.seriesCode) ?? novel.coverUpdatedAt ?? 1;
  return `${COVER_PROTOCOL}://local/${encodeURIComponent(fileName)}?v=${version}`;
}

function withCoverUrl<T extends NovelRecord | null>(novel: T): T {
  if (!novel) return novel;
  const coverUrl = buildCoverUrlForNovel(novel);
  if (novel.coverUrl === coverUrl) return novel;
  return { ...novel, coverUrl };
}

function registerCoverProtocol(): void {
  protocol.handle(COVER_PROTOCOL, async (request) => {
    try {
      const parsed = new URL(request.url);
      const rawName = decodeURIComponent(parsed.pathname.replace(/^\/+/, ''));
      const safeName = path.basename(rawName);
      if (!safeName || safeName !== rawName || safeName.includes('..')) {
        return new Response('Forbidden', { status: 403 });
      }
      const coversDir = path.resolve(store.getLibraryPaths().coversDir);
      const filePath = path.resolve(coversDir, safeName);
      if (!filePath.startsWith(coversDir + path.sep)) {
        return new Response('Forbidden', { status: 403 });
      }
      const data = await fs.promises.readFile(filePath);
      const mime = getMimeTypeForPath(filePath);
      return new Response(data, {
        status: 200,
        headers: {
          'Content-Type': mime,
          'Cache-Control': 'public, max-age=31536000, immutable',
        },
      });
    } catch {
      return new Response('Not Found', { status: 404 });
    }
  });
}

function getWindowBackgroundColor(theme: ThemeMode): string {
  const effective =
    theme === 'system' ? (nativeTheme.shouldUseDarkColors ? 'dark' : 'light') : theme;
  switch (effective) {
    case 'dark':
      return '#151412';
    case 'aizome':
      return '#0f1520';
    case 'eink':
      return '#f7f7f5';
    case 'matcha':
      return '#f1f4ec';
    case 'sakura':
      return '#faf4f2';
    case 'light':
    default:
      return '#f5f1e8';
  }
}

function notifyLibraryChanged(): void {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('event:libraryChanged');
  }
}

function notifyBookmeterChanged(): void {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('event:bookmeterChanged');
  }
}

// Coalesce high-frequency progress updates per task so rapid chapter downloads/builds
// do not flood IPC and force 30-100 React re-renders per second.
const PROGRESS_THROTTLE_MS = 100;
const progressThrottleState = new Map<
  string,
  {
    lastSentAt: number;
    lastPhase: DownloadTaskProgress['phase'];
    pending?: DownloadTaskProgress;
    timer?: NodeJS.Timeout;
  }
>();

function sendDownloadProgress(progress: DownloadTaskProgress): void {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  const key = progress.taskId || progress.seriesCode;
  const isTerminal =
    progress.phase === 'done' || progress.phase === 'error' || progress.phase === 'cancelled';
  const state = progressThrottleState.get(key);
  const now = Date.now();

  if (isTerminal) {
    if (state?.timer) clearTimeout(state.timer);
    progressThrottleState.delete(key);
    mainWindow.webContents.send('event:downloadProgress', progress);
    return;
  }

  if (!state || state.lastPhase !== progress.phase || now - state.lastSentAt >= PROGRESS_THROTTLE_MS) {
    if (state?.timer) clearTimeout(state.timer);
    progressThrottleState.set(key, { lastSentAt: now, lastPhase: progress.phase });
    mainWindow.webContents.send('event:downloadProgress', progress);
    return;
  }

  state.pending = progress;
  if (!state.timer) {
    const delay = Math.max(16, PROGRESS_THROTTLE_MS - (now - state.lastSentAt));
    state.timer = setTimeout(() => {
      const current = progressThrottleState.get(key);
      if (!current) return;
      current.timer = undefined;
      const latest = current.pending;
      current.pending = undefined;
      if (latest && mainWindow && !mainWindow.isDestroyed()) {
        current.lastSentAt = Date.now();
        current.lastPhase = latest.phase;
        mainWindow.webContents.send('event:downloadProgress', latest);
      }
    }, delay);
  }
}

async function getBookmeterCookieHeader(): Promise<string> {
  const ses = session.fromPartition(BOOKMETER_PARTITION);
  const cookies = await ses.cookies.get({ url: 'https://bookmeter.com' });
  return cookies.map((c) => `${c.name}=${c.value}`).join('; ');
}

async function openBookmeterLoginWindow(): Promise<BookmeterAccountStatus> {
  return new Promise((resolve) => {
    const loginWin = new BrowserWindow({
      width: 520,
      height: 740,
      parent: mainWindow || undefined,
      modal: false,
      title: 'Sign in to Bookmeter (読書メーター)',
      webPreferences: {
        partition: BOOKMETER_PARTITION,
        contextIsolation: true,
        nodeIntegration: false,
      },
    });

    let settled = false;

    const checkSignedIn = async () => {
      if (settled) return;
      try {
        const cookieHeader = await getBookmeterCookieHeader();
        if (!cookieHeader) return;
        const profile = await bookmeterService.detectSignedInProfile(cookieHeader);
        if (profile?.userId) {
          settled = true;
          bookmeterService.setSessionAccount({
            userId: profile.userId,
            userName: profile.userName,
            avatarUrl: profile.avatarUrl,
            isSignedIn: true,
          });
          if (!loginWin.isDestroyed()) {
            loginWin.close();
          }
          try {
            await bookmeterService.syncShelves(profile.userId, cookieHeader);
          } catch {
            // Keep signed-in status even if initial shelf sync fails
          }
          notifyBookmeterChanged();
          resolve(bookmeterService.getStatus());
        }
      } catch {
        // ignore transient navigation checks
      }
    };

    loginWin.webContents.on('did-navigate', (_e, url) => {
      if (url.includes('bookmeter.com') && !url.includes('/login')) {
        checkSignedIn();
      }
    });
    loginWin.webContents.on('did-finish-load', () => {
      const current = loginWin.webContents.getURL();
      if (current.includes('bookmeter.com') && !current.includes('/login')) {
        checkSignedIn();
      }
    });

    loginWin.on('closed', async () => {
      if (!settled) {
        settled = true;
        // Final check in case user signed in right before closing
        try {
          const cookieHeader = await getBookmeterCookieHeader();
          const profile = await bookmeterService.detectSignedInProfile(cookieHeader);
          if (profile?.userId) {
            bookmeterService.setSessionAccount({
              userId: profile.userId,
              userName: profile.userName,
              avatarUrl: profile.avatarUrl,
              isSignedIn: true,
            });
            notifyBookmeterChanged();
          }
        } catch {
          // ignore
        }
        resolve(bookmeterService.getStatus());
      }
    });

    loginWin.loadURL('https://bookmeter.com/login');
  });
}

async function pushBookmeterShelfViaBrowser(params: {
  bookId: string;
  shelf: BookmeterShelf;
  review?: string;
  userId?: string;
}): Promise<{ syncedToRemote: boolean; requiresSignIn?: boolean; message: string }> {
  const { bookId, shelf, review, userId } = params;
  const bookUrl = `https://bookmeter.com/books/${bookId}`;

  return new Promise((resolve) => {
    let finished = false;
    const win = new BrowserWindow({
      show: false,
      width: 1120,
      height: 860,
      webPreferences: {
        partition: BOOKMETER_PARTITION,
        contextIsolation: true,
        nodeIntegration: false,
      },
    });

    const done = (result: {
      syncedToRemote: boolean;
      requiresSignIn?: boolean;
      message: string;
    }) => {
      if (finished) return;
      finished = true;
      clearTimeout(hardTimer);
      if (!win.isDestroyed()) {
        win.destroy();
      }
      resolve(result);
    };

    const hardTimer = setTimeout(() => {
      done({
        syncedToRemote: false,
        requiresSignIn: false,
        message: 'Saved locally (Bookmeter page timed out).',
      });
    }, 20000);

    win.webContents.once('did-fail-load', (_e, _code, desc) => {
      done({
        syncedToRemote: false,
        requiresSignIn: false,
        message: `Saved locally (could not load Bookmeter: ${desc}).`,
      });
    });

    win.webContents.once('did-finish-load', async () => {
      try {
        const currentUrl = win.webContents.getURL();
        if (currentUrl.includes('/login')) {
          done({
            syncedToRemote: false,
            requiresSignIn: true,
            message: 'Saved locally (Bookmeter session expired — please sign in again).',
          });
          return;
        }

        const script = `
          (async () => {
            const bookId = ${JSON.stringify(String(bookId))};
            const shelf = ${JSON.stringify(shelf)};
            const reviewText = ${JSON.stringify((review || '').trim())};
            let userId = ${JSON.stringify(userId || '')};

            // 1. Resolve signed-in user ID from Bookmeter's own Vue helper or header profile link
            try {
              const cur = window.BMFront?.Helpers?.CurrentUserHelper?.currentUser?.();
              if (cur && cur.id) userId = String(cur.id);
            } catch {}
            if (!userId) {
              const userLink = document.querySelector('a[href^="/users/"]');
              if (userLink) {
                const m = /\\/users\\/(\\d+)/.exec(userLink.getAttribute('href') || '');
                if (m) userId = m[1];
              }
            }

            const hasLoginLink = Boolean(
              document.querySelector('a[href="/login"], a[href*="/login?"], .logout_header')
            );
            const csrfToken =
              document.querySelector('meta[name="csrf-token"]')?.getAttribute('content') ||
              document.querySelector('input[name="authenticity_token"]')?.getAttribute('value') ||
              '';

            if (!userId || !csrfToken || (hasLoginLink && !document.querySelector('a[href^="/users/"]'))) {
              return { status: 'not_signed_in' };
            }

            const getRegId = (st, s) => {
              if (!st || typeof st !== 'object') return null;
              if (Array.isArray(st[s + '_book_ids']) && st[s + '_book_ids'].length > 0) {
                return st[s + '_book_ids'][0];
              }
              return st[s + '_book_id'] ?? null;
            };

            const fetchStatus = async () => {
              const r = await fetch(
                '/users/' + userId + '/books?book_ids=' + encodeURIComponent(JSON.stringify([Number(bookId)])),
                {
                  credentials: 'include',
                  headers: {
                    Accept: 'application/json',
                    'X-Requested-With': 'XMLHttpRequest',
                  },
                }
              );
              if (r.status === 401 || r.status === 403 || (r.url && r.url.includes('/login'))) {
                return { notSignedIn: true };
              }
              if (!r.ok) return { errorStatus: r.status };
              const data = await r.json();
              return { statusObj: (data && (data[bookId] || data[Number(bookId)])) || {} };
            };

            const wait = (ms) => new Promise((r) => setTimeout(r, ms));

            const sendRequest = async (url, method, bodyStr) => {
              const res = await fetch(url, {
                method,
                credentials: 'include',
                headers: {
                  'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
                  Accept: 'application/json',
                  'X-CSRF-Token': csrfToken,
                  'X-Requested-With': 'XMLHttpRequest',
                },
                body: bodyStr,
              });
              if (res.status === 401 || res.status === 403 || (res.url && res.url.includes('/login'))) {
                return { notSignedIn: true, status: res.status };
              }
              const text = await res.text().catch(() => '');
              return { ok: res.ok, status: res.status, text };
            };

            // 2. Check current registration status on Bookmeter so we never toggle off an already-registered shelf
            const before = await fetchStatus();
            if (before.notSignedIn) {
              return { status: 'not_signed_in' };
            }
            const currentStatus = before.statusObj || {};
            const existingRegId = getRegId(currentStatus, shelf);

            if (shelf !== 'read') {
              if (existingRegId != null) {
                return { status: 'ok', alreadyRegistered: true };
              }

              // Matches Bookmeter's toggleBookStatus in pc.js:
              // POST /users/:userId/books/:shelf with data { book: { book_id } } and X-CSRF-Token header
              const primaryUrl = '/users/' + userId + '/books/' + shelf;
              const primaryBody = new URLSearchParams({ 'book[book_id]': bookId }).toString();
              let resp = await sendRequest(primaryUrl, 'POST', primaryBody);
              if (resp.notSignedIn) return { status: 'not_signed_in' };

              // Fallback: if page has an explicit <a data-type="<shelf>" data-method="post"> link, try its exact href
              if (!resp.ok) {
                const actionLink = document.querySelector(
                  'a[data-type="' + shelf + '"][data-method="post"]'
                );
                const linkHref = actionLink?.getAttribute('href');
                if (linkHref) {
                  const linkResp = await sendRequest(linkHref, 'POST', '');
                  if (linkResp.notSignedIn) return { status: 'not_signed_in' };
                  if (linkResp.ok) resp = linkResp;
                }
              }

              if (!resp.ok) {
                return {
                  status: 'http_error',
                  code: resp.status,
                  detail: '[' + shelf + ' -> ' + primaryUrl + '] ' + (resp.text || '').slice(0, 140),
                };
              }
              return { status: 'ok' };
            }

            // 3. Handle "read" shelf (and optional review) using Bookmeter's exact read_book parameters
            if (existingRegId != null && !reviewText) {
              return { status: 'ok', alreadyRegistered: true };
            }

            const readForm =
              document.querySelector('form[data-creation-path]') ||
              document.querySelector('form[data-update-path]');
            const creationPath =
              readForm?.getAttribute('data-creation-path') || '/users/' + userId + '/books/read';
            const updatePathBase =
              readForm?.getAttribute('data-update-path') || '/read_books/';

            const now = new Date();
            const todayStr = [
              now.getFullYear(),
              String(now.getMonth() + 1).padStart(2, '0'),
              String(now.getDate()).padStart(2, '0'),
            ].join('/');

            const isUpdate = existingRegId != null;
            const targetUrl = isUpdate
              ? (updatePathBase.endsWith('/') ? updatePathBase + existingRegId : updatePathBase + '/' + existingRegId)
              : creationPath;
            const targetMethod = isUpdate ? 'PATCH' : 'POST';

            const buildReadBody = (unknownDate) => {
              const params = new URLSearchParams();
              params.set('utf8', '✓');
              params.set('authenticity_token', csrfToken);
              params.set('read_book[book_id]', bookId);
              params.set('read_book[is_reviewed]', '0');
              params.set('read_book[read_at]', unknownDate ? '' : todayStr);
              params.set('read_book[read_at_unknown]', unknownDate ? '1' : '0');
              params.set('read_book[review]', reviewText);
              params.set('read_book[review_is_netabare]', '0');
              return params.toString();
            };

            let bodyStr = buildReadBody(false);
            let resp = await sendRequest(targetUrl, targetMethod, bodyStr);
            if (resp.notSignedIn) {
              return { status: 'not_signed_in' };
            }

            // If date validation failed (e.g. timezone/clock skew), retry with read_at_unknown=1
            if (resp.status === 400) {
              const retryBody = buildReadBody(true);
              const retryResp = await sendRequest(targetUrl, targetMethod, retryBody);
              if (retryResp.notSignedIn) return { status: 'not_signed_in' };
              if (retryResp.ok) {
                resp = retryResp;
                bodyStr = retryBody;
              }
            }

            if (!resp.ok) {
              const safeDebug = Array.from(new URLSearchParams(bodyStr).entries())
                .filter(([k]) => k !== 'authenticity_token' && k !== 'read_book[review]')
                .map(([k, v]) => k + '=' + v)
                .join('&');
              return {
                status: 'http_error',
                code: resp.status,
                detail:
                  '[' + targetMethod + ' ' + targetUrl + ' ' + safeDebug + '] ' +
                  (resp.text || '').slice(0, 140),
              };
            }

            const after = await fetchStatus();
            if (after.statusObj && getRegId(after.statusObj, 'read') != null) {
              return { status: 'ok', verified: true };
            }
            return { status: 'ok' };
          })()
        `;

        const outcome = await win.webContents.executeJavaScript(script, true);
        if (outcome?.status === 'ok') {
          done({
            syncedToRemote: true,
            requiresSignIn: false,
            message: 'Synced to your Bookmeter account.',
          });
        } else if (outcome?.status === 'not_signed_in') {
          done({
            syncedToRemote: false,
            requiresSignIn: true,
            message: 'Saved locally (Bookmeter session expired — please sign in again).',
          });
        } else {
          const detail =
            outcome?.status === 'http_error'
              ? `HTTP ${outcome.code}${outcome.detail ? `: ${outcome.detail}` : ''}`
              : outcome?.status || 'unknown';
          done({
            syncedToRemote: false,
            requiresSignIn: false,
            message: `Saved locally (Bookmeter did not confirm update: ${detail}).`,
          });
        }
      } catch (err) {
        done({
          syncedToRemote: false,
          requiresSignIn: false,
          message: `Saved locally (Bookmeter sync error: ${
            err instanceof Error ? err.message : String(err)
          }).`,
        });
      }
    });

    win.loadURL(bookUrl).catch((err) => {
      done({
        syncedToRemote: false,
        requiresSignIn: false,
        message: `Saved locally (could not open Bookmeter: ${
          err instanceof Error ? err.message : String(err)
        }).`,
      });
    });
  });
}

function startBookmeterAutoSync(): void {
  const runAutoSync = async () => {
    try {
      const settings = store.getSettings();
      if (!settings.bookmeterAutoSync) return;
      await bookmeterService.ready();
      const status = bookmeterService.getStatus();
      if (!status.userId) return;
      await bookmeterService.syncShelves(status.userId);
      notifyBookmeterChanged();
    } catch {
      // ignore background auto-sync errors
    }
  };

  bookmeterStartTimer = setTimeout(runAutoSync, 8000);
  bookmeterSyncTimer = setInterval(runAutoSync, 30 * 60 * 1000);
}

function createWindow(): void {
  const isMac = process.platform === 'darwin';
  const iconPath = path.join(app.getAppPath(), 'resources', 'icon.png');
  const hasIcon = fs.existsSync(iconPath);

  if (isMac && !app.isPackaged && hasIcon && app.dock) {
    app.dock.setIcon(iconPath);
  }

  const initialBg = getWindowBackgroundColor(store.getSettings().theme);

  mainWindow = new BrowserWindow({
    width: 1320,
    height: 860,
    minWidth: 960,
    minHeight: 640,
    show: false,
    title: 'Syosetu2EPUB',
    backgroundColor: initialBg,
    ...(!isMac && hasIcon ? { icon: iconPath } : {}),
    ...(isMac
      ? {
          titleBarStyle: 'hiddenInset',
          trafficLightPosition: { x: 16, y: 18 },
        }
      : {}),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  let shown = false;
  const revealWindow = () => {
    if (shown || !mainWindow || mainWindow.isDestroyed()) return;
    shown = true;
    mainWindow.show();
  };
  mainWindow.once('ready-to-show', revealWindow);
  const showFallback = setTimeout(revealWindow, 1500);
  mainWindow.once('closed', () => clearTimeout(showFallback));

  const devUrl = process.env.VITE_DEV_SERVER_URL || (!app.isPackaged ? 'http://localhost:5173' : '');
  if (devUrl && !app.isPackaged) {
    mainWindow.loadURL(devUrl).catch(() => {
      mainWindow?.loadFile(path.resolve(__dirname, '../../renderer/index.html'));
    });
  } else {
    mainWindow.loadFile(path.resolve(__dirname, '../../renderer/index.html'));
  }

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

function buildAppMenu(): void {
  const isMac = process.platform === 'darwin';
  const template: Electron.MenuItemConstructorOptions[] = [
    ...(isMac
      ? [
          {
            label: app.name,
            submenu: [
              { role: 'about' as const },
              { type: 'separator' as const },
              {
                label: 'Settings…',
                accelerator: 'Cmd+,',
                click: () => mainWindow?.webContents.executeJavaScript('window.dispatchEvent(new CustomEvent("app:openSettings"))'),
              },
              { type: 'separator' as const },
              { role: 'hide' as const },
              { role: 'hideOthers' as const },
              { role: 'unhide' as const },
              { type: 'separator' as const },
              { role: 'quit' as const },
            ],
          },
        ]
      : []),
    {
      label: 'File',
      submenu: [
        {
          label: 'Add Novel…',
          accelerator: 'CmdOrCtrl+N',
          click: () => mainWindow?.webContents.executeJavaScript('window.dispatchEvent(new CustomEvent("app:addNovel"))'),
        },
        {
          label: 'Check All for Updates',
          accelerator: 'CmdOrCtrl+Shift+U',
          click: () => mainWindow?.webContents.executeJavaScript('window.dispatchEvent(new CustomEvent("app:checkUpdates"))'),
        },
        { type: 'separator' },
        {
          label: 'Open Kobo Manager',
          accelerator: 'CmdOrCtrl+K',
          click: () => mainWindow?.webContents.executeJavaScript('window.dispatchEvent(new CustomEvent("app:openKobo"))'),
        },
        { type: 'separator' },
        isMac ? { role: 'close' } : { role: 'quit' },
      ],
    },
    {
      label: 'Edit',
      submenu: [
        { role: 'undo' },
        { role: 'redo' },
        { type: 'separator' },
        { role: 'cut' },
        { role: 'copy' },
        { role: 'paste' },
        { role: 'selectAll' },
      ],
    },
    {
      label: 'View',
      submenu: [
        { role: 'reload' },
        { role: 'forceReload' },
        { role: 'toggleDevTools' },
        { type: 'separator' },
        { role: 'resetZoom' },
        { role: 'zoomIn' },
        { role: 'zoomOut' },
        { type: 'separator' },
        { role: 'togglefullscreen' },
      ],
    },
    {
      label: 'Window',
      submenu: [{ role: 'minimize' }, { role: 'zoom' }, ...(isMac ? [{ role: 'front' as const }] : [])],
    },
  ];

  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

let connectedKoboMounts = new Set<string>();

function detectKoboDevicesDeduped(allowCached = false): Promise<KoboDevice[]> {
  if (allowCached && lastKoboDevices && Date.now() - lastKoboScanAt < 2500) {
    return Promise.resolve(lastKoboDevices);
  }
  if (!koboPollInFlight) {
    koboPollInFlight = koboService
      .detectDevices()
      .then((devices) => {
        lastKoboDevices = devices;
        lastKoboScanAt = Date.now();
        return devices;
      })
      .finally(() => {
        koboPollInFlight = null;
      });
  }
  return koboPollInFlight;
}

function startKoboPolling(): void {
  const poll = async () => {
    // Skip background polling while window is minimized or hidden
    if (mainWindow && !mainWindow.isDestroyed() && (mainWindow.isMinimized() || !mainWindow.isVisible())) {
      return;
    }
    try {
      const devices = await detectKoboDevicesDeduped();
      const sig = JSON.stringify(
        devices.map((d) => `${d.mountPath}:${d.freeBytes || 0}:${d.hasDatabase}`)
      );
      const currentMounts = new Set(devices.map((d) => d.mountPath));
      const newlyConnected = devices.filter((d) => !connectedKoboMounts.has(d.mountPath));
      connectedKoboMounts = currentMounts;

      if (sig !== lastKoboSignature) {
        lastKoboSignature = sig;
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('event:koboStatus', devices);
        }
      }

      // Auto-sync reading progress from each newly connected Kobo
      if (newlyConnected.length > 0 && store.getSettings().autoSyncKoboProgressOnConnect) {
        await store.ensureFullLoadedAsync();
        for (const dev of newlyConnected) {
          if (dev.hasDatabase) {
            try {
              const result = await koboService.syncProgressFromKobo(dev.mountPath);
              if (result.updatedNovels.length > 0) {
                notifyLibraryChanged();
              }
              if (mainWindow && !mainWindow.isDestroyed() && result.matchedBooks > 0) {
                mainWindow.webContents.send('event:koboProgressSynced', {
                  deviceName: dev.name,
                  result,
                });
              }
            } catch {
              // ignore background sync error
            }
          }
        }
      }
    } catch {
      // ignore polling errors
    }
  };

  koboStartTimer = setTimeout(() => {
    poll();
    koboPollTimer = setInterval(poll, 6000);
  }, 2500);
}

function registerIpcHandlers(): void {
  // Library
  ipcMain.handle('library:list', async () => {
    await store.initSummariesAsync();
    return store.listNovelSummaries(buildCoverUrlForNovel);
  });
  ipcMain.handle('library:get', async (_e, seriesCode: string) => {
    await store.ensureFullLoadedAsync();
    return withCoverUrl(store.getNovel(seriesCode));
  });
  ipcMain.handle('library:preview', async (_e, urlOrCode: string, sourceSiteHint?: 'ncode' | 'novel18') => {
    await store.ensureFullLoadedAsync();
    return downloadManager.previewNovel(urlOrCode, sourceSiteHint);
  });
  ipcMain.handle('library:add', async (_e, req: AddNovelRequest) => {
    await store.ensureFullLoadedAsync();
    try {
      return withCoverUrl(await downloadManager.addNovel(req));
    } finally {
      notifyLibraryChanged();
    }
  });
  ipcMain.handle('library:continue', async (_e, req: ContinueDownloadRequest) => {
    await store.ensureFullLoadedAsync();
    try {
      return withCoverUrl(await downloadManager.continueDownload(req));
    } finally {
      notifyLibraryChanged();
    }
  });
  ipcMain.handle('library:cancel', (_e, seriesCode: string) => {
    downloadManager.cancelDownload(seriesCode);
  });
  ipcMain.handle('library:checkOne', async (_e, seriesCode: string) => {
    await store.ensureFullLoadedAsync();
    const res = await downloadManager.checkNovelUpdates(seriesCode);
    notifyLibraryChanged();
    return res;
  });
  ipcMain.handle('library:checkAll', async () => {
    await store.ensureFullLoadedAsync();
    const res = await downloadManager.checkAllUpdates();
    notifyLibraryChanged();
    return res;
  });
  ipcMain.handle('library:updateMeta', async (_e, seriesCode: string, patch: Partial<NovelRecord>) => {
    await store.ensureFullLoadedAsync();
    const res = withCoverUrl(store.patchNovel(seriesCode, patch));
    notifyLibraryChanged();
    return res;
  });
  ipcMain.handle('library:clearCache', async (_e, seriesCode: string) => {
    await store.ensureFullLoadedAsync();
    downloadManager.cancelDownload(seriesCode);
    const res = withCoverUrl(store.clearNovelCache(seriesCode));
    notifyLibraryChanged();
    return res;
  });
  ipcMain.handle('library:delete', async (_e, seriesCode: string, deleteFiles: boolean) => {
    await store.ensureFullLoadedAsync();
    store.deleteNovel(seriesCode, deleteFiles);
    notifyLibraryChanged();
  });

  // Ebook Building & Export
  ipcMain.handle(
    'ebook:rebuild',
    async (
      _e,
      seriesCode: string,
      format?: ExportFormat,
      customRange?: { minChapter?: number; maxChapter?: number }
    ) => {
      await store.ensureFullLoadedAsync();
      const novel = store.getNovel(seriesCode);
      if (!novel) throw new Error(`Novel "${seriesCode}" not found.`);
      const fmt = format || novel.buildOptions.preferredFormat;
      const displayTitle = novel.customTitle || novel.title;
      const taskId = `rebuild-${seriesCode}-${Date.now()}`;
      sendDownloadProgress({
        taskId,
        seriesCode,
        title: displayTitle,
        phase: 'building',
        current: 0,
        total: Math.max(1, novel.cachedChapters),
        message: `Rebuilding ${fmt.toUpperCase()}…`,
      });
      try {
        const { buildEbook } = await import('./services/epubBuilder');
        const result = await buildEbook({
          novel,
          paths: store.getLibraryPaths(),
          format: fmt,
          options: customRange ? { minChapter: customRange.minChapter, maxChapter: customRange.maxChapter } : undefined,
          downloadMissingImages: true,
          onProgress: (cur, tot, msg) => {
            sendDownloadProgress({
              taskId,
              seriesCode,
              title: displayTitle,
              phase: 'building',
              current: cur,
              total: tot,
              message: msg,
            });
          },
        });
        const updated = withCoverUrl(
          store.patchNovel(seriesCode, {
            builtChapters: customRange ? novel.builtChapters : result.chapterCount,
            lastBuiltAt: new Date().toISOString(),
            ...(fmt === 'kepub' ? { kepubPath: result.outputPath } : { epubPath: result.outputPath }),
          })
        );
        sendDownloadProgress({
          taskId,
          seriesCode,
          title: displayTitle,
          phase: 'done',
          current: result.chapterCount,
          total: result.chapterCount,
          message: `Rebuilt ${result.chapterCount} chapters (${fmt.toUpperCase()}).`,
        });
        notifyLibraryChanged();
        return { outputPath: result.outputPath, novel: updated };
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        sendDownloadProgress({
          taskId,
          seriesCode,
          title: displayTitle,
          phase: 'error',
          current: 0,
          total: 1,
          message: `Error: ${msg}`,
          error: msg,
        });
        throw err;
      }
    }
  );

  ipcMain.handle(
    'ebook:exportAs',
    async (
      _e,
      seriesCode: string,
      format: ExportFormat,
      customRange?: { minChapter?: number; maxChapter?: number }
    ) => {
      await store.ensureFullLoadedAsync();
      const novel = store.getNovel(seriesCode);
      if (!novel) throw new Error(`Novel "${seriesCode}" not found.`);
      const ext = format === 'kepub' ? '.kepub.epub' : '.epub';
      const defaultName = `${sanitizeFilename(novel.customTitle || novel.title)}${ext}`;

      const saveRes = await dialog.showSaveDialog(mainWindow!, {
        title: `Export ${format.toUpperCase()}`,
        defaultPath: path.join(app.getPath('downloads'), defaultName),
        filters: [
          {
            name: format === 'kepub' ? 'Kobo EPUB (*.kepub.epub)' : 'EPUB Ebook (*.epub)',
            extensions: ['epub'],
          },
        ],
      });

      if (saveRes.canceled || !saveRes.filePath) {
        return { outputPath: null };
      }

      const displayTitle = novel.customTitle || novel.title;
      const taskId = `export-${seriesCode}-${Date.now()}`;
      sendDownloadProgress({
        taskId,
        seriesCode,
        title: displayTitle,
        phase: 'building',
        current: 0,
        total: Math.max(1, novel.cachedChapters),
        message: `Exporting ${format.toUpperCase()}…`,
      });

      try {
        const { buildEbook } = await import('./services/epubBuilder');
        const result = await buildEbook({
          novel,
          paths: store.getLibraryPaths(),
          format,
          options: customRange ? { minChapter: customRange.minChapter, maxChapter: customRange.maxChapter } : undefined,
          outputPath: saveRes.filePath,
          downloadMissingImages: true,
          onProgress: (cur, tot, msg) => {
            sendDownloadProgress({
              taskId,
              seriesCode,
              title: displayTitle,
              phase: 'building',
              current: cur,
              total: tot,
              message: msg,
            });
          },
        });
        sendDownloadProgress({
          taskId,
          seriesCode,
          title: displayTitle,
          phase: 'done',
          current: result.chapterCount,
          total: result.chapterCount,
          message: `Exported ${result.chapterCount} chapters (${format.toUpperCase()}).`,
        });
        return { outputPath: result.outputPath };
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        sendDownloadProgress({
          taskId,
          seriesCode,
          title: displayTitle,
          phase: 'error',
          current: 0,
          total: 1,
          message: `Error: ${msg}`,
          error: msg,
        });
        throw err;
      }
    }
  );

  ipcMain.handle('shell:reveal', (_e, filePath: string) => {
    if (filePath && fs.existsSync(filePath)) {
      shell.showItemInFolder(filePath);
    }
  });

  ipcMain.handle('shell:openExternal', (_e, url: string) => {
    if (url && /^https?:\/\//i.test(url)) {
      return shell.openExternal(url);
    }
  });

  // Covers
  ipcMain.handle('cover:pick', async (_e, seriesCode: string) => {
    await store.ensureFullLoadedAsync();
    const picked = await dialog.showOpenDialog(mainWindow!, {
      title: 'Select Book Cover Image',
      properties: ['openFile'],
      filters: [{ name: 'Images', extensions: ['jpg', 'jpeg', 'png', 'webp', 'svg'] }],
    });
    if (picked.canceled || picked.filePaths.length === 0) return null;
    const savedPath = coverService.saveCoverFromFile(
      store.getLibraryPaths(),
      seriesCode,
      picked.filePaths[0]
    );
    const version = bumpCoverVersion(seriesCode);
    const updated = withCoverUrl(
      store.patchNovel(seriesCode, { coverPath: savedPath, coverUpdatedAt: version })
    );
    notifyLibraryChanged();
    return updated;
  });

  ipcMain.handle('cover:setPath', async (_e, seriesCode: string, filePath: string) => {
    await store.ensureFullLoadedAsync();
    const savedPath = coverService.saveCoverFromFile(store.getLibraryPaths(), seriesCode, filePath);
    const version = bumpCoverVersion(seriesCode);
    const updated = withCoverUrl(
      store.patchNovel(seriesCode, { coverPath: savedPath, coverUpdatedAt: version })
    );
    notifyLibraryChanged();
    return updated;
  });

  ipcMain.handle('cover:setDataUrl', async (_e, seriesCode: string, dataUrl: string) => {
    await store.ensureFullLoadedAsync();
    const savedPath = coverService.saveCoverFromDataUrl(store.getLibraryPaths(), seriesCode, dataUrl);
    const version = bumpCoverVersion(seriesCode);
    const updated = withCoverUrl(
      store.patchNovel(seriesCode, { coverPath: savedPath, coverUpdatedAt: version })
    );
    notifyLibraryChanged();
    return updated;
  });

  ipcMain.handle('cover:setUrl', async (_e, seriesCode: string, imageUrl: string) => {
    await store.ensureFullLoadedAsync();
    const savedPath = await coverService.saveCoverFromUrl(store.getLibraryPaths(), seriesCode, imageUrl);
    const version = bumpCoverVersion(seriesCode);
    const updated = withCoverUrl(
      store.patchNovel(seriesCode, { coverPath: savedPath, coverUpdatedAt: version })
    );
    notifyLibraryChanged();
    return updated;
  });

  ipcMain.handle('cover:generate', async (_e, seriesCode: string, palette: CoverPalette) => {
    await store.ensureFullLoadedAsync();
    const novel = store.getNovel(seriesCode);
    if (!novel) throw new Error(`Novel "${seriesCode}" not found.`);
    const savedPath = coverService.saveGeneratedSvgCover(
      store.getLibraryPaths(),
      seriesCode,
      novel.customTitle || novel.title,
      novel.author,
      palette
    );
    const version = bumpCoverVersion(seriesCode);
    const updated = withCoverUrl(
      store.patchNovel(seriesCode, {
        coverPath: savedPath,
        coverPalette: palette,
        coverUpdatedAt: version,
      })
    );
    notifyLibraryChanged();
    return updated;
  });

  ipcMain.handle('cover:remove', async (_e, seriesCode: string) => {
    await store.ensureFullLoadedAsync();
    coverService.removeCover(store.getLibraryPaths(), seriesCode);
    const version = bumpCoverVersion(seriesCode);
    const updated = withCoverUrl(
      store.patchNovel(seriesCode, { coverPath: undefined, coverUpdatedAt: version })
    );
    notifyLibraryChanged();
    return updated;
  });

  ipcMain.handle('cover:getDataUrl', async (_e, seriesCode: string) => {
    await store.ensureFullLoadedAsync();
    const novel = store.getNovel(seriesCode);
    return coverService.readCoverAsDataUrl(novel?.coverPath);
  });

  // Reader
  ipcMain.handle('reader:getChapter', async (_e, seriesCode: string, chapterIndex: number) => {
    await store.ensureFullLoadedAsync();
    return downloadManager.getChapterContent(seriesCode, chapterIndex);
  });

  // Discovery & Recommendations
  ipcMain.handle('discover:search', async (_e, query: DiscoverQuery) => {
    await store.initSummariesAsync();
    return discoveryService.search(query);
  });
  ipcMain.handle(
    'discover:recommendations',
    async (_e, reqOrSite?: 'ncode' | 'novel18' | SyosetuRecommendationRequest) => {
      await store.ensureFullLoadedAsync();
      return discoveryService.getPersonalizedRecommendations(reqOrSite);
    }
  );
  ipcMain.handle('books:recommendations', async (_e, req?: BookRecommendationRequest) => {
    await bookmeterService.ready();
    return bookRecommendationService.getRecommendations(req);
  });
  ipcMain.handle('books:resolveBookmeter', (_e, title: string, author?: string) =>
    bookRecommendationService.resolveBookmeterBook(title, author)
  );

  // Bookmeter (読書メーター)
  ipcMain.handle('bookmeter:status', async () => {
    await bookmeterService.ready();
    return bookmeterService.getStatus();
  });
  ipcMain.handle('bookmeter:books', async () => {
    await bookmeterService.ready();
    return bookmeterService.listBooks();
  });
  ipcMain.handle('bookmeter:sync', async (_e, userId?: string) => {
    const res = await bookmeterService.syncShelves(userId);
    notifyBookmeterChanged();
    return res;
  });
  ipcMain.handle('bookmeter:signIn', () => openBookmeterLoginWindow());
  ipcMain.handle('bookmeter:signOut', async () => {
    await bookmeterService.ready();
    const ses = session.fromPartition(BOOKMETER_PARTITION);
    await ses.clearStorageData({ storages: ['cookies'] });
    const status = bookmeterService.setSessionAccount({ isSignedIn: false });
    notifyBookmeterChanged();
    return status;
  });
  ipcMain.handle('bookmeter:search', async (_e, keyword: string, page?: number) => {
    await bookmeterService.ready();
    return bookmeterService.searchBooks(keyword, page);
  });
  ipcMain.handle('bookmeter:recommendations', () => bookmeterService.getRecommendations());
  ipcMain.handle(
    'bookmeter:setShelf',
    async (
      _e,
      book: BookmeterSearchItem | BookmeterBook,
      shelf: BookmeterShelf,
      review?: string
    ) => {
      const res = await bookmeterService.setBookShelf(book, shelf, review);
      notifyBookmeterChanged();
      return res;
    }
  );
  ipcMain.handle('bookmeter:remove', async (_e, bookId: string) => {
    await bookmeterService.ready();
    bookmeterService.removeBook(bookId);
    notifyBookmeterChanged();
  });

  // Kobo
  ipcMain.handle('kobo:detect', () => detectKoboDevicesDeduped(true));
  ipcMain.handle('kobo:books', async (_e, mountPath: string) => {
    await store.ensureFullLoadedAsync();
    return koboService.readKoboBooks(mountPath);
  });
  ipcMain.handle(
    'kobo:send',
    async (_e, seriesCodes: string[], mountPath: string, format?: ExportFormat) => {
      await store.ensureFullLoadedAsync();
      const res = await koboService.sendToKobo(seriesCodes, mountPath, format);
      notifyLibraryChanged();
      return res;
    }
  );
  ipcMain.handle('kobo:syncProgress', async (_e, mountPath: string) => {
    await store.ensureFullLoadedAsync();
    const res = await koboService.syncProgressFromKobo(mountPath);
    notifyLibraryChanged();
    return res;
  });
  ipcMain.handle('kobo:eject', async (_e, mountPath: string) => {
    const res = await koboService.ejectDevice(mountPath);
    // Refresh device list immediately after eject
    const devices: KoboDevice[] = await detectKoboDevicesDeduped(false);
    lastKoboSignature = JSON.stringify(
      devices.map((d) => `${d.mountPath}:${d.freeBytes || 0}:${d.hasDatabase}`)
    );
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('event:koboStatus', devices);
    }
    return res;
  });

  // Settings & Utilities
  ipcMain.handle('settings:get', () => store.getSettings());
  ipcMain.handle('settings:update', (_e, patch: Partial<AppSettings>) => {
    const prevDir = store.getSettings().libraryDir;
    const updated = store.updateSettings(patch);
    // Only reload library when libraryDir actually changed; theme/language/preference changes do not affect novels
    if (patch.libraryDir && patch.libraryDir !== prevDir) {
      notifyLibraryChanged();
    }
    return updated;
  });
  ipcMain.handle('dialog:pickFolder', async (_e, title?: string) => {
    const res = await dialog.showOpenDialog(mainWindow!, {
      title: title || 'Select Folder',
      properties: ['openDirectory', 'createDirectory'],
    });
    if (res.canceled || res.filePaths.length === 0) return null;
    return res.filePaths[0];
  });
  ipcMain.handle('library:importCli', async (_e, folderPath?: string) => {
    await store.ensureFullLoadedAsync();
    let targetDir = folderPath;
    if (!targetDir) {
      const picked = await dialog.showOpenDialog(mainWindow!, {
        title: 'Select Legacy syosetu2epub Folder (containing novels.json)',
        properties: ['openDirectory'],
      });
      if (picked.canceled || picked.filePaths.length === 0) {
        return { importedCount: 0, skippedCount: 0, importedTitles: [] };
      }
      targetDir = picked.filePaths[0];
    }
    const result = store.importLegacyCliLibrary(targetDir);
    notifyLibraryChanged();
    return result;
  });
  ipcMain.handle('library:exportBackup', async () => {
    await Promise.all([store.ensureFullLoadedAsync(), bookmeterService.ready()]);
    const dateStamp = new Date().toISOString().slice(0, 10);
    const saveRes = await dialog.showSaveDialog(mainWindow!, {
      title: 'Export Reading List Backup (JSON)',
      defaultPath: path.join(app.getPath('documents'), `syosetu2epub-library-${dateStamp}.json`),
      filters: [{ name: 'JSON', extensions: ['json'] }],
    });
    if (saveRes.canceled || !saveRes.filePath) {
      return { outputPath: null };
    }
    store.exportBackupJson(saveRes.filePath, bookmeterService.listBooks());
    return { outputPath: saveRes.filePath };
  });
  ipcMain.handle('library:importBackup', async (_e, filePath?: string) => {
    await Promise.all([store.ensureFullLoadedAsync(), bookmeterService.ready()]);
    let targetPath = filePath;
    if (!targetPath) {
      const picked = await dialog.showOpenDialog(mainWindow!, {
        title: 'Import Reading List Backup (JSON)',
        properties: ['openFile'],
        filters: [{ name: 'JSON', extensions: ['json'] }],
      });
      if (picked.canceled || picked.filePaths.length === 0) {
        return {
          canceled: true,
          importedNovels: 0,
          updatedNovels: 0,
          importedBookmeter: 0,
          updatedBookmeter: 0,
        };
      }
      targetPath = picked.filePaths[0];
    }

    const novelRes = store.importBackupJson(targetPath);
    const bmRes =
      novelRes.bookmeterBooks.length > 0
        ? bookmeterService.importBooks(novelRes.bookmeterBooks)
        : { imported: 0, updated: 0 };

    if (novelRes.importedNovels > 0 || novelRes.updatedNovels > 0) {
      notifyLibraryChanged();
    }
    if (bmRes.imported > 0 || bmRes.updated > 0) {
      notifyBookmeterChanged();
    }

    return {
      importedNovels: novelRes.importedNovels,
      updatedNovels: novelRes.updatedNovels,
      importedBookmeter: bmRes.imported,
      updatedBookmeter: bmRes.updated,
    };
  });
  ipcMain.handle('app:info', () => ({
    version: app.getVersion(),
    platform: process.platform,
    isElectron: true,
  }));
}

app.whenReady().then(() => {
  // Defer heavy disk reads (library.json, bookmeter.json, legacy cache migration)
  // so BrowserWindow is created and shown immediately without blocking startup.
  store = new LibraryStore(undefined, { deferLoad: true });
  coverService = new CoverService();
  downloadManager = new DownloadManager(store);
  koboService = new KoboService(store);
  discoveryService = new SyosetuDiscoveryService(store);
  bookmeterService = new BookmeterService(store, {
    cookieProvider: getBookmeterCookieHeader,
    remoteShelfPusher: pushBookmeterShelfViaBrowser,
    deferLoad: true,
  });
  bookRecommendationService = new BookRecommendationService(bookmeterService);

  downloadManager.onProgress((progress) => {
    sendDownloadProgress(progress);
  });

  registerCoverProtocol();
  registerIpcHandlers();
  buildAppMenu();
  createWindow();

  // Start async loading of fast summary index & Bookmeter store in parallel with renderer boot
  void store.initSummariesAsync().catch(() => {});
  void bookmeterService.initAsync().catch(() => {});

  // Warm full chapter metadata asynchronously once initial paint settles
  fullLoadWarmTimer = setTimeout(() => {
    void store.ensureFullLoadedAsync().catch(() => {});
  }, 1800);

  // Defer background I/O tasks until after the window has launched and rendered
  startKoboPolling();
  startBookmeterAutoSync();

  legacyMigrateTimer = setTimeout(() => {
    void migrateLegacyChapterCacheAsync(store.getLibraryPaths()).catch(() => {});
  }, 4000);

  reconcileTimer = setTimeout(() => {
    store
      .reconcileAllCachedCountsAsync()
      .then((changed) => {
        if (changed) notifyLibraryChanged();
      })
      .catch(() => {
        // ignore background reconciliation errors
      });
  }, 6000);

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (koboStartTimer) {
    clearTimeout(koboStartTimer);
    koboStartTimer = null;
  }
  if (koboPollTimer) {
    clearInterval(koboPollTimer);
    koboPollTimer = null;
  }
  if (bookmeterStartTimer) {
    clearTimeout(bookmeterStartTimer);
    bookmeterStartTimer = null;
  }
  if (bookmeterSyncTimer) {
    clearInterval(bookmeterSyncTimer);
    bookmeterSyncTimer = null;
  }
  if (reconcileTimer) {
    clearTimeout(reconcileTimer);
    reconcileTimer = null;
  }
  if (fullLoadWarmTimer) {
    clearTimeout(fullLoadWarmTimer);
    fullLoadWarmTimer = null;
  }
  if (legacyMigrateTimer) {
    clearTimeout(legacyMigrateTimer);
    legacyMigrateTimer = null;
  }
  for (const state of progressThrottleState.values()) {
    if (state.timer) clearTimeout(state.timer);
  }
  progressThrottleState.clear();
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
