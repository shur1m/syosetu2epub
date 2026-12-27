import { app, BrowserWindow, dialog, ipcMain, Menu, session, shell } from 'electron';
import fs from 'fs';
import path from 'path';
import {
  AddNovelRequest,
  AppSettings,
  BookmeterAccountStatus,
  BookmeterBook,
  BookmeterSearchItem,
  BookmeterShelf,
  ContinueDownloadRequest,
  CoverPalette,
  DiscoverQuery,
  ExportFormat,
  KoboDevice,
  NovelRecord,
} from '../shared/types';
import { BookmeterService } from './services/bookmeterService';
import { CoverService } from './services/coverService';
import { DownloadManager } from './services/downloadManager';
import { buildEbook } from './services/epubBuilder';
import { KoboService } from './services/koboService';
import { LibraryStore } from './services/libraryStore';
import { sanitizeFilename } from './services/paths';
import { SyosetuDiscoveryService } from './services/syosetuDiscoveryService';

const BOOKMETER_PARTITION = 'persist:bookmeter';

let mainWindow: BrowserWindow | null = null;
let store: LibraryStore;
let coverService: CoverService;
let downloadManager: DownloadManager;
let koboService: KoboService;
let discoveryService: SyosetuDiscoveryService;
let bookmeterService: BookmeterService;
let koboPollTimer: NodeJS.Timeout | null = null;
let bookmeterSyncTimer: NodeJS.Timeout | null = null;
let lastKoboSignature = '';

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
            const wait = (ms) => new Promise((r) => setTimeout(r, ms));

            // Detect signed-in user from header/profile links
            const userLink = document.querySelector('a[href^="/users/"]');
            if (!userId && userLink) {
              const m = /\\/users\\/(\\d+)/.exec(userLink.getAttribute('href') || '');
              if (m) userId = m[1];
            }
            const hasLoginLink = Boolean(document.querySelector('a[href="/login"], a[href*="/login?"]'));
            if (!userLink && hasLoginLink) {
              return { status: 'not_signed_in' };
            }

            // Only record non-GET fetch/XHR requests sent to bookmeter.com itself (ignore analytics/ads)
            const isBookmeterUrl = (rawUrl) => {
              try {
                const u = new URL(String(rawUrl || ''), location.origin);
                return u.hostname === 'bookmeter.com' || u.hostname.endsWith('.bookmeter.com');
              } catch {
                return false;
              }
            };

            const mutations = [];
            const origFetch = window.fetch;
            window.fetch = async function(...args) {
              const reqUrl = typeof args[0] === 'string' ? args[0] : (args[0] && args[0].url) || '';
              const method = ((args[1] && args[1].method) || (args[0] && args[0].method) || 'GET').toUpperCase();
              const res = await origFetch.apply(this, args);
              if (method !== 'GET' && method !== 'HEAD' && isBookmeterUrl(res.url || reqUrl)) {
                mutations.push({ url: res.url || reqUrl, method, status: res.status, ok: res.ok });
              }
              return res;
            };
            const origOpen = XMLHttpRequest.prototype.open;
            const origSend = XMLHttpRequest.prototype.send;
            XMLHttpRequest.prototype.open = function(method, url, ...rest) {
              this.__bmMethod = String(method || 'GET').toUpperCase();
              this.__bmUrl = String(url || '');
              return origOpen.call(this, method, url, ...rest);
            };
            XMLHttpRequest.prototype.send = function(...args) {
              if (this.__bmMethod && this.__bmMethod !== 'GET' && this.__bmMethod !== 'HEAD' && isBookmeterUrl(this.__bmUrl)) {
                this.addEventListener('loadend', () => {
                  mutations.push({
                    url: this.__bmUrl,
                    method: this.__bmMethod,
                    status: this.status,
                    ok: this.status >= 200 && this.status < 400,
                  });
                });
              }
              return origSend.apply(this, args);
            };

            const shelfKindFromText = (text) => {
              const t = String(text || '').replace(/\\s+/g, '');
              if (!t || t.length > 22) return null;
              if (t.includes('感想') || t.includes('レビュー') || t.includes('本棚')) return null;
              if (t.includes('読みたい')) return 'wish';
              if (t.includes('積読')) return 'stacked';
              if (t.includes('読んでる') || t.includes('読んでいる')) return 'reading';
              if (t.includes('読んだ')) return 'read';
              return null;
            };

            const isNavOrExcluded = (el) => {
              if (el.closest('header, nav, footer, .header, .global-header, .bm-header')) return true;
              if (el.tagName === 'A') {
                const href = el.getAttribute('href') || '';
                const isActionLink =
                  el.hasAttribute('data-method') ||
                  el.hasAttribute('data-remote') ||
                  href === '' ||
                  href === '#' ||
                  href.startsWith('javascript:');
                if (!isActionLink && /^\\/?(users|rankings|search|help|login|communities|events)/i.test(href)) {
                  return true;
                }
              }
              const rect = el.getBoundingClientRect();
              return rect.width === 0 && rect.height === 0;
            };

            // Find the real registration action group containing the 4 shelf buttons together
            const findShelfButton = () => {
              const allClickables = Array.from(
                document.querySelectorAll('button, [role="button"], input[type="submit"], a')
              ).filter((el) => !isNavOrExcluded(el));

              const tagged = allClickables
                .map((el) => ({
                  el,
                  kind: shelfKindFromText(
                    el.textContent || el.getAttribute('value') || el.getAttribute('aria-label') || ''
                  ),
                }))
                .filter((x) => x.kind !== null);

              // Group by nearest shared container that holds at least 3 distinct shelf kinds
              let bestGroup = null;
              let bestSize = Infinity;
              for (const item of tagged) {
                let parent = item.el.parentElement;
                for (let depth = 0; depth < 5 && parent && parent !== document.body; depth++) {
                  const inside = tagged.filter((t) => parent.contains(t.el));
                  const kinds = new Set(inside.map((t) => t.kind));
                  if (kinds.size >= 3) {
                    const descCount = parent.querySelectorAll('*').length;
                    if (descCount < bestSize) {
                      bestSize = descCount;
                      bestGroup = inside;
                    }
                    break;
                  }
                  parent = parent.parentElement;
                }
              }

              const pool = bestGroup || tagged;
              // Prefer actual <button> over <a> if multiple match
              const matches = pool.filter((t) => t.kind === shelf);
              const btnFirst = matches.find((t) => t.el.tagName === 'BUTTON' || t.el.getAttribute('role') === 'button');
              return (btnFirst || matches[0] || null)?.el || null;
            };

            const verifyOnShelfJson = async () => {
              if (!userId) return null;
              try {
                const r = await origFetch(
                  '/users/' + userId + '/books/' + shelf + '.json?offset=0&limit=30',
                  { credentials: 'include', headers: { Accept: 'application/json' } }
                );
                if (!r.ok) return null;
                const d = await r.json();
                const list = Array.isArray(d) ? d : Array.isArray(d && d.resources) ? d.resources : [];
                return list.some((it) => String((it && it.book && it.book.id) || (it && it.book_id) || (it && it.id) || '') === bookId);
              } catch {
                return null;
              }
            };

            // Wait up to 4.5s for Bookmeter's React buttons to render
            let btn = null;
            for (let i = 0; i < 30; i++) {
              btn = findShelfButton();
              if (btn) break;
              await wait(150);
            }

            if (!btn) {
              return { status: 'button_not_found' };
            }

            // Click the shelf button
            btn.click();

            // Wait up to 3.5s for either a bookmeter.com mutation OR a modal/form to open
            let modalForm = null;
            for (let i = 0; i < 24; i++) {
              await wait(150);
              if (location.pathname.includes('/login')) {
                return { status: 'not_signed_in' };
              }
              if (mutations.length > 0) {
                await wait(300);
                break;
              }
              const visibleModal = document.querySelector(
                '.modal form, [role="dialog"] form, .bm-modal form, .modal textarea, [role="dialog"] textarea'
              );
              if (visibleModal) {
                modalForm = visibleModal.closest('form') || visibleModal.closest('.modal, [role="dialog"], .bm-modal');
                break;
              }
            }

            // Handle modal/review form if it opened (either for confirmation or for 'read' review)
            if (!modalForm && shelf === 'read' && reviewText) {
              for (let i = 0; i < 10; i++) {
                const ta = document.querySelector(
                  'textarea[name*="content"], textarea[placeholder*="感想"], .modal textarea, [role="dialog"] textarea'
                );
                if (ta) {
                  modalForm = ta.closest('form') || ta.closest('.modal, [role="dialog"], .bm-modal') || ta.parentElement;
                  break;
                }
                await wait(150);
              }
            }

            if (modalForm) {
              if (shelf === 'read' && reviewText) {
                const ta = modalForm.querySelector('textarea');
                if (ta) {
                  const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set;
                  if (setter) setter.call(ta, reviewText);
                  else ta.value = reviewText;
                  ta.dispatchEvent(new Event('input', { bubbles: true }));
                  ta.dispatchEvent(new Event('change', { bubbles: true }));
                }
              }
              const submitBtn =
                modalForm.querySelector('button[type="submit"], input[type="submit"]') ||
                Array.from(modalForm.querySelectorAll('button')).find((b) =>
                  /登録|追加|投稿|保存/.test((b.textContent || '').trim())
                );
              if (submitBtn && (mutations.length === 0 || (shelf === 'read' && reviewText))) {
                const prevCount = mutations.length;
                submitBtn.click();
                for (let i = 0; i < 20; i++) {
                  await wait(150);
                  if (mutations.length > prevCount) {
                    await wait(300);
                    break;
                  }
                }
              }
            }

            if (location.pathname.includes('/login')) {
              return { status: 'not_signed_in' };
            }
            if (mutations.some((m) => m.status === 401 || m.status === 403)) {
              return { status: 'not_signed_in' };
            }

            // Ground-truth check: verify either a bookmeter.com mutation succeeded OR the book now appears in the shelf JSON
            const verifiedInShelf = await verifyOnShelfJson();
            if (verifiedInShelf === true || mutations.some((m) => m.ok)) {
              return { status: 'ok', mutations, verifiedInShelf };
            }
            if (mutations.length > 0) {
              return { status: 'http_error', code: mutations[mutations.length - 1].status, mutations };
            }
            return {
              status: 'not_confirmed',
              clickedTag: btn.tagName,
              clickedText: (btn.textContent || '').trim().slice(0, 30),
            };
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
              ? `HTTP ${outcome.code}`
              : outcome?.clickedText
              ? `${outcome.status} (${outcome.clickedTag}: "${outcome.clickedText}")`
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
      const status = bookmeterService.getStatus();
      if (!status.userId) return;
      await bookmeterService.syncShelves(status.userId);
      notifyBookmeterChanged();
    } catch {
      // ignore background auto-sync errors
    }
  };

  setTimeout(runAutoSync, 3500);
  bookmeterSyncTimer = setInterval(runAutoSync, 30 * 60 * 1000);
}

function createWindow(): void {
  const isMac = process.platform === 'darwin';

  mainWindow = new BrowserWindow({
    width: 1320,
    height: 860,
    minWidth: 960,
    minHeight: 640,
    title: 'Syosetu2EPUB',
    backgroundColor: '#f6f3ec',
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

function startKoboPolling(): void {
  const poll = async () => {
    try {
      const devices = await koboService.detectDevices();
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

  poll();
  koboPollTimer = setInterval(poll, 4000);
}

function registerIpcHandlers(): void {
  // Library
  ipcMain.handle('library:list', () => store.listNovels());
  ipcMain.handle('library:get', (_e, seriesCode: string) => store.getNovel(seriesCode));
  ipcMain.handle('library:preview', (_e, urlOrCode: string, sourceSiteHint?: 'ncode' | 'novel18') =>
    downloadManager.previewNovel(urlOrCode, sourceSiteHint)
  );
  ipcMain.handle('library:add', async (_e, req: AddNovelRequest) => {
    const res = await downloadManager.addNovel(req);
    notifyLibraryChanged();
    return res;
  });
  ipcMain.handle('library:continue', async (_e, req: ContinueDownloadRequest) => {
    const res = await downloadManager.continueDownload(req);
    notifyLibraryChanged();
    return res;
  });
  ipcMain.handle('library:cancel', (_e, seriesCode: string) => {
    downloadManager.cancelDownload(seriesCode);
  });
  ipcMain.handle('library:checkOne', async (_e, seriesCode: string) => {
    const res = await downloadManager.checkNovelUpdates(seriesCode);
    notifyLibraryChanged();
    return res;
  });
  ipcMain.handle('library:checkAll', async () => {
    const res = await downloadManager.checkAllUpdates();
    notifyLibraryChanged();
    return res;
  });
  ipcMain.handle('library:updateMeta', (_e, seriesCode: string, patch: Partial<NovelRecord>) => {
    const res = store.patchNovel(seriesCode, patch);
    notifyLibraryChanged();
    return res;
  });
  ipcMain.handle('library:delete', (_e, seriesCode: string, deleteFiles: boolean) => {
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
      const novel = store.getNovel(seriesCode);
      if (!novel) throw new Error(`Novel "${seriesCode}" not found.`);
      const fmt = format || novel.buildOptions.preferredFormat;
      const result = await buildEbook({
        novel,
        paths: store.getLibraryPaths(),
        format: fmt,
        options: customRange ? { minChapter: customRange.minChapter, maxChapter: customRange.maxChapter } : undefined,
        downloadMissingImages: true,
      });
      const updated = store.patchNovel(seriesCode, {
        builtChapters: customRange ? novel.builtChapters : result.chapterCount,
        lastBuiltAt: new Date().toISOString(),
        ...(fmt === 'kepub' ? { kepubPath: result.outputPath } : { epubPath: result.outputPath }),
      });
      notifyLibraryChanged();
      return { outputPath: result.outputPath, novel: updated };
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

      const result = await buildEbook({
        novel,
        paths: store.getLibraryPaths(),
        format,
        options: customRange ? { minChapter: customRange.minChapter, maxChapter: customRange.maxChapter } : undefined,
        outputPath: saveRes.filePath,
        downloadMissingImages: true,
      });
      return { outputPath: result.outputPath };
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
    const updated = store.patchNovel(seriesCode, { coverPath: savedPath });
    notifyLibraryChanged();
    return updated;
  });

  ipcMain.handle('cover:setPath', (_e, seriesCode: string, filePath: string) => {
    const savedPath = coverService.saveCoverFromFile(store.getLibraryPaths(), seriesCode, filePath);
    const updated = store.patchNovel(seriesCode, { coverPath: savedPath });
    notifyLibraryChanged();
    return updated;
  });

  ipcMain.handle('cover:setDataUrl', (_e, seriesCode: string, dataUrl: string) => {
    const savedPath = coverService.saveCoverFromDataUrl(store.getLibraryPaths(), seriesCode, dataUrl);
    const updated = store.patchNovel(seriesCode, { coverPath: savedPath });
    notifyLibraryChanged();
    return updated;
  });

  ipcMain.handle('cover:setUrl', async (_e, seriesCode: string, imageUrl: string) => {
    const savedPath = await coverService.saveCoverFromUrl(store.getLibraryPaths(), seriesCode, imageUrl);
    const updated = store.patchNovel(seriesCode, { coverPath: savedPath });
    notifyLibraryChanged();
    return updated;
  });

  ipcMain.handle('cover:generate', (_e, seriesCode: string, palette: CoverPalette) => {
    const novel = store.getNovel(seriesCode);
    if (!novel) throw new Error(`Novel "${seriesCode}" not found.`);
    const savedPath = coverService.saveGeneratedSvgCover(
      store.getLibraryPaths(),
      seriesCode,
      novel.customTitle || novel.title,
      novel.author,
      palette
    );
    const updated = store.patchNovel(seriesCode, { coverPath: savedPath, coverPalette: palette });
    notifyLibraryChanged();
    return updated;
  });

  ipcMain.handle('cover:remove', (_e, seriesCode: string) => {
    coverService.removeCover(store.getLibraryPaths(), seriesCode);
    const updated = store.patchNovel(seriesCode, { coverPath: undefined });
    notifyLibraryChanged();
    return updated;
  });

  ipcMain.handle('cover:getDataUrl', (_e, seriesCode: string) => {
    const novel = store.getNovel(seriesCode);
    return coverService.readCoverAsDataUrl(novel?.coverPath);
  });

  // Reader
  ipcMain.handle('reader:getChapter', (_e, seriesCode: string, chapterIndex: number) =>
    downloadManager.getChapterContent(seriesCode, chapterIndex)
  );

  // Discovery & Recommendations
  ipcMain.handle('discover:search', (_e, query: DiscoverQuery) => discoveryService.search(query));
  ipcMain.handle('discover:recommendations', (_e, site?: 'ncode' | 'novel18') =>
    discoveryService.getPersonalizedRecommendations(site)
  );

  // Bookmeter (読書メーター)
  ipcMain.handle('bookmeter:status', () => bookmeterService.getStatus());
  ipcMain.handle('bookmeter:books', () => bookmeterService.listBooks());
  ipcMain.handle('bookmeter:sync', async (_e, userId?: string) => {
    const res = await bookmeterService.syncShelves(userId);
    notifyBookmeterChanged();
    return res;
  });
  ipcMain.handle('bookmeter:signIn', () => openBookmeterLoginWindow());
  ipcMain.handle('bookmeter:signOut', async () => {
    const ses = session.fromPartition(BOOKMETER_PARTITION);
    await ses.clearStorageData({ storages: ['cookies'] });
    const status = bookmeterService.setSessionAccount({ isSignedIn: false });
    notifyBookmeterChanged();
    return status;
  });
  ipcMain.handle('bookmeter:search', (_e, keyword: string, page?: number) =>
    bookmeterService.searchBooks(keyword, page)
  );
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
  ipcMain.handle('bookmeter:remove', (_e, bookId: string) => {
    bookmeterService.removeBook(bookId);
    notifyBookmeterChanged();
  });

  // Kobo
  ipcMain.handle('kobo:detect', () => koboService.detectDevices());
  ipcMain.handle('kobo:books', (_e, mountPath: string) => koboService.readKoboBooks(mountPath));
  ipcMain.handle(
    'kobo:send',
    async (_e, seriesCodes: string[], mountPath: string, format?: ExportFormat) => {
      const res = await koboService.sendToKobo(seriesCodes, mountPath, format);
      notifyLibraryChanged();
      return res;
    }
  );
  ipcMain.handle('kobo:syncProgress', async (_e, mountPath: string) => {
    const res = await koboService.syncProgressFromKobo(mountPath);
    notifyLibraryChanged();
    return res;
  });
  ipcMain.handle('kobo:eject', async (_e, mountPath: string) => {
    const res = await koboService.ejectDevice(mountPath);
    // Refresh device list immediately after eject
    const devices: KoboDevice[] = await koboService.detectDevices();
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
    const updated = store.updateSettings(patch);
    notifyLibraryChanged();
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
  store = new LibraryStore();
  coverService = new CoverService();
  downloadManager = new DownloadManager(store);
  koboService = new KoboService(store);
  discoveryService = new SyosetuDiscoveryService(store);
  bookmeterService = new BookmeterService(store, {
    cookieProvider: getBookmeterCookieHeader,
    remoteShelfPusher: pushBookmeterShelfViaBrowser,
  });

  downloadManager.onProgress((progress) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('event:downloadProgress', progress);
    }
  });

  registerIpcHandlers();
  buildAppMenu();
  createWindow();
  startKoboPolling();
  startBookmeterAutoSync();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (koboPollTimer) {
    clearInterval(koboPollTimer);
    koboPollTimer = null;
  }
  if (bookmeterSyncTimer) {
    clearInterval(bookmeterSyncTimer);
    bookmeterSyncTimer = null;
  }
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
