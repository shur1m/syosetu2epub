import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { BookMarked, BookPlus, Compass, FolderInput, Send, X } from 'lucide-react';
import {
  AddNovelRequest,
  AppLanguage,
  AppSettings,
  BookmeterAccountStatus,
  BookmeterBook,
  BookmeterSearchItem,
  BookmeterShelf,
  DiscoverNovelItem,
  ExportFormat,
  KoboDevice,
  NovelRecord,
  ThemeMode,
} from '../shared/types';
import { getDesktopApi } from './api/client';
import { ActivityPage, ActivityTask, ActivityTaskKind } from './components/ActivityPage';
import { AddNovelModal } from './components/AddNovelModal';
import { BookDetailDrawer } from './components/BookDetailDrawer';
import { BookGrid } from './components/BookGrid';
import { BookList } from './components/BookList';
import { BookmeterDetailDrawer } from './components/BookmeterDetailDrawer';
import { BookmeterModal } from './components/BookmeterModal';
import { DiscoverPage } from './components/DiscoverPage';
import { KoboModal } from './components/KoboModal';
import { ReaderModal } from './components/ReaderModal';
import { RecommendationsPage } from './components/RecommendationsPage';
import { SettingsModal } from './components/SettingsModal';
import { NavFilter, Sidebar } from './components/Sidebar';
import { ToastContainer, ToastMessage } from './components/ToastContainer';
import { SortKey, TopBar, ViewMode } from './components/TopBar';
import { I18nProvider } from './i18n/I18nContext';
import { translate, TranslationKey } from './i18n/translations';
import { getNovelCanonicalShelf, hasNewChaptersUpdate } from './utils/shelfMapping';

type SourceFilter = 'all' | 'syosetu' | 'bookmeter';

const FILTER_HEADING_KEYS: Record<string, TranslationKey> = {
  all: 'heading.all',
  reading: 'heading.reading',
  completed: 'heading.completed',
  stacked: 'heading.stacked',
  wish: 'heading.wish',
  on_hold: 'heading.on_hold',
  updates: 'heading.updates',
  on_kobo: 'heading.on_kobo',
};

const SHARED_SHELF_FILTERS = new Set<string>(['all', 'reading', 'completed', 'stacked', 'wish']);

export const App: React.FC = () => {
  const api = useMemo(() => getDesktopApi(), []);

  const [novels, setNovels] = useState<NovelRecord[]>([]);
  const [bookmeterBooks, setBookmeterBooks] = useState<BookmeterBook[]>([]);
  const [bookmeterStatus, setBookmeterStatus] = useState<BookmeterAccountStatus | null>(null);
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [koboDevices, setKoboDevices] = useState<KoboDevice[]>([]);
  const [coverMap, setCoverMap] = useState<Record<string, string>>({});
  const [platform, setPlatform] = useState<string>('darwin');

  const [activeFilter, setActiveFilter] = useState<NavFilter>('all');
  const [sourceFilter, setSourceFilter] = useState<SourceFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [sortKey, setSortKey] = useState<SortKey>('updated');
  const [viewMode, setViewMode] = useState<ViewMode>('grid');
  const [selectedCode, setSelectedCode] = useState<string | null>(null);
  const [selectedBookmeterId, setSelectedBookmeterId] = useState<string | null>(null);
  const [checkedCodes, setCheckedCodes] = useState<Set<string>>(new Set());

  const [showAddModal, setShowAddModal] = useState(false);
  const [showKoboModal, setShowKoboModal] = useState(false);
  const [showBookmeterModal, setShowBookmeterModal] = useState(false);
  const [showSettingsModal, setShowSettingsModal] = useState(false);
  const [readerState, setReaderState] = useState<{ seriesCode: string; chapterIndex: number } | null>(
    null
  );

  const [isCheckingUpdates, setIsCheckingUpdates] = useState(false);
  const [isSyncingKobo, setIsSyncingKobo] = useState(false);
  const [isSyncingBookmeter, setIsSyncingBookmeter] = useState(false);
  const [activityTasks, setActivityTasks] = useState<Record<string, ActivityTask>>({});
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const language: AppLanguage = settings?.language || 'en';
  const t = useCallback(
    (key: TranslationKey, vars?: Record<string, string | number>) => translate(language, key, vars),
    [language]
  );

  const handleLanguageChange = useCallback(
    async (nextLang: AppLanguage) => {
      setSettings((prev) => (prev ? { ...prev, language: nextLang } : prev));
      try {
        const updated = await api.updateSettings({ language: nextLang });
        setSettings(updated);
      } catch {
        // ignore
      }
    },
    [api]
  );

  const handleThemeChange = useCallback(
    async (nextTheme: ThemeMode) => {
      setSettings((prev) => (prev ? { ...prev, theme: nextTheme } : prev));
      try {
        const updated = await api.updateSettings({ theme: nextTheme });
        setSettings(updated);
      } catch {
        // ignore
      }
    },
    [api]
  );

  useEffect(() => {
    document.documentElement.lang = language;
  }, [language]);

  const pushToast = useCallback((kind: ToastMessage['kind'], title: string, detail?: string) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setToasts((prev) => [...prev.slice(-3), { id, kind, title, detail }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((item) => item.id !== id));
    }, 5200);
  }, []);

  const pruneFinishedTasks = useCallback((map: Record<string, ActivityTask>) => {
    const entries = Object.entries(map);
    const finished = entries
      .filter(([, task]) => task.status !== 'running')
      .sort((a, b) => (b[1].finishedAt || b[1].startedAt) - (a[1].finishedAt || a[1].startedAt));
    if (finished.length <= 25) return map;
    const keepIds = new Set(finished.slice(0, 25).map(([id]) => id));
    const next: Record<string, ActivityTask> = {};
    for (const [id, task] of entries) {
      if (task.status === 'running' || keepIds.has(id)) {
        next[id] = task;
      }
    }
    return next;
  }, []);

  const trackRequest = useCallback(
    async <T,>(
      opts: {
        kind: ActivityTaskKind;
        title: string;
        detail?: string;
        seriesCode?: string;
        successDetail?: (res: T) => string | undefined;
      },
      fn: () => Promise<T>
    ): Promise<T> => {
      const id = `req-${opts.kind}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const startedAt = Date.now();
      setActivityTasks((prev) => ({
        ...prev,
        [id]: {
          id,
          kind: opts.kind,
          title: opts.title,
          detail: opts.detail,
          status: 'running',
          indeterminate: true,
          seriesCode: opts.seriesCode,
          cancellable: false,
          startedAt,
        },
      }));
      try {
        const res = await fn();
        setActivityTasks((prev) => {
          const existing = prev[id];
          if (!existing) return prev;
          return pruneFinishedTasks({
            ...prev,
            [id]: {
              ...existing,
              status: 'done',
              indeterminate: false,
              current: 1,
              total: 1,
              detail: opts.successDetail ? opts.successDetail(res) ?? existing.detail : existing.detail,
              finishedAt: Date.now(),
            },
          });
        });
        return res;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        setActivityTasks((prev) => {
          const existing = prev[id];
          if (!existing) return prev;
          return pruneFinishedTasks({
            ...prev,
            [id]: {
              ...existing,
              status: msg === 'Cancelled' ? 'cancelled' : 'error',
              indeterminate: false,
              error: msg,
              finishedAt: Date.now(),
            },
          });
        });
        throw err;
      }
    },
    [pruneFinishedTasks]
  );

  const refreshCovers = useCallback(
    async (list: NovelRecord[]) => {
      const next: Record<string, string> = {};
      await Promise.all(
        list.map(async (n) => {
          if (n.coverPath) {
            const dataUrl = await api.getCoverDataUrl(n.seriesCode);
            if (dataUrl) next[n.seriesCode] = dataUrl;
          }
        })
      );
      setCoverMap(next);
    },
    [api]
  );

  const refreshLibrary = useCallback(async () => {
    const list = await api.getLibrary();
    setNovels(list);
    await refreshCovers(list);
  }, [api, refreshCovers]);

  const refreshBookmeter = useCallback(async () => {
    const [bmStatus, bmBooks] = await Promise.all([
      api.getBookmeterStatus(),
      api.getBookmeterBooks(),
    ]);
    setBookmeterStatus(bmStatus);
    setBookmeterBooks(bmBooks);
  }, [api]);

  useEffect(() => {
    let mounted = true;
    (async () => {
      const [lib, cfg, devs, info, bmStatus, bmBooks] = await Promise.all([
        api.getLibrary(),
        api.getSettings(),
        api.detectKoboDevices(),
        api.getAppInfo(),
        api.getBookmeterStatus(),
        api.getBookmeterBooks(),
      ]);
      if (!mounted) return;
      setNovels(lib);
      setSettings(cfg);
      setKoboDevices(devs);
      setPlatform(info.platform);
      setBookmeterStatus(bmStatus);
      setBookmeterBooks(bmBooks);
      await refreshCovers(lib);
    })();

    const unsubProgress = api.onDownloadProgress((prog) => {
      const key = prog.taskId || prog.seriesCode;
      const isTerminal =
        prog.phase === 'done' || prog.phase === 'error' || prog.phase === 'cancelled';
      const isCheckAll =
        prog.seriesCode === '__check_all__' || prog.taskId.startsWith('check-all-');
      const isBuildOnly =
        prog.taskId.startsWith('rebuild-') || prog.taskId.startsWith('export-');
      const kind: ActivityTaskKind = isCheckAll
        ? 'update_check'
        : isBuildOnly
        ? 'build'
        : 'download';
      const indeterminate =
        !isTerminal && prog.phase === 'fetching_toc' && prog.total <= 1 && prog.current === 0;

      setActivityTasks((prev) => {
        const existing = prev[key];
        const nextTask: ActivityTask = {
          id: key,
          kind,
          title: prog.title,
          detail: prog.message,
          status: isTerminal ? (prog.phase as 'done' | 'error' | 'cancelled') : 'running',
          phase: prog.phase,
          current: prog.current,
          total: prog.total,
          indeterminate,
          seriesCode: isCheckAll ? undefined : prog.seriesCode,
          cancellable: kind === 'download' && !isTerminal,
          startedAt: existing?.startedAt || Date.now(),
          finishedAt: isTerminal ? Date.now() : undefined,
          error: prog.error,
        };
        const updated = { ...prev, [key]: nextTask };
        return isTerminal ? pruneFinishedTasks(updated) : updated;
      });
    });

    const unsubLib = api.onLibraryChanged(() => {
      refreshLibrary();
    });

    const unsubKobo = api.onKoboStatusChanged((devs) => {
      setKoboDevices(devs);
    });

    const unsubBookmeter = api.onBookmeterChanged(() => {
      refreshBookmeter();
    });

    const unsubKoboSynced = api.onKoboProgressSynced(({ deviceName, result }) => {
      refreshLibrary();
      if (result.updatedNovels.length > 0) {
        pushToast(
          'success',
          translate(settings?.language || 'en', 'toast.autoSyncedKobo', { device: deviceName }),
          result.updatedNovels
            .map((u) => `${u.title}: ${u.newChapter} (${u.newPercent}%)`)
            .slice(0, 3)
            .join(', ')
        );
      }
    });

    const onAddEvent = () => setShowAddModal(true);
    const onSettingsEvent = () => setShowSettingsModal(true);
    const onKoboEvent = () => setShowKoboModal(true);
    window.addEventListener('app:addNovel', onAddEvent);
    window.addEventListener('app:openSettings', onSettingsEvent);
    window.addEventListener('app:openKobo', onKoboEvent);

    return () => {
      mounted = false;
      unsubProgress();
      unsubLib();
      unsubKobo();
      unsubBookmeter();
      unsubKoboSynced();
      window.removeEventListener('app:addNovel', onAddEvent);
      window.removeEventListener('app:openSettings', onSettingsEvent);
      window.removeEventListener('app:openKobo', onKoboEvent);
    };
  }, [api, refreshLibrary, refreshCovers, refreshBookmeter, pushToast, pruneFinishedTasks]);

  useEffect(() => {
    const theme = settings?.theme || 'system';
    const apply = () => {
      if (theme === 'system') {
        const dark = window.matchMedia('(prefers-color-scheme: dark)').matches;
        document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light');
      } else {
        document.documentElement.setAttribute('data-theme', theme);
      }
    };
    apply();
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    mq.addEventListener('change', apply);
    return () => mq.removeEventListener('change', apply);
  }, [settings?.theme]);

  const ownedCodes = useMemo(() => new Set(novels.map((n) => n.seriesCode)), [novels]);
  const bookmeterShelfById = useMemo(() => {
    const map = new Map<string, BookmeterShelf>();
    for (const b of bookmeterBooks) {
      map.set(b.bookId, b.shelf);
    }
    return map;
  }, [bookmeterBooks]);

  const isSharedShelfFilter = SHARED_SHELF_FILTERS.has(activeFilter);

  const filteredNovels = useMemo(() => {
    if (isSharedShelfFilter && sourceFilter === 'bookmeter') return [];
    const q = searchQuery.trim().toLowerCase();
    const filtered = novels.filter((n) => {
      const canonical = getNovelCanonicalShelf(n);
      if (activeFilter === 'reading' && canonical !== 'reading') return false;
      if (activeFilter === 'completed' && canonical !== 'read') return false;
      if (activeFilter === 'stacked' && canonical !== 'stacked') return false;
      if (activeFilter === 'wish' && canonical !== 'wish') return false;
      if (
        activeFilter === 'on_hold' &&
        n.readingStatus !== 'on_hold' &&
        n.readingStatus !== 'dropped'
      ) {
        return false;
      }
      if (activeFilter === 'updates' && !hasNewChaptersUpdate(n)) return false;
      if (activeFilter === 'on_kobo' && !n.koboSync?.filePath) return false;
      if (activeFilter.startsWith('shelf:')) {
        const shelfName = activeFilter.slice(6);
        if (!n.shelves.includes(shelfName)) return false;
      }

      if (q) {
        const haystack = [
          n.title,
          n.customTitle || '',
          n.author,
          n.seriesCode,
          ...n.tags,
          ...n.shelves,
        ]
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });

    return [...filtered].sort((a, b) => {
      switch (sortKey) {
        case 'title':
          return (a.customTitle || a.title).localeCompare(b.customTitle || b.title, 'ja');
        case 'author':
          return a.author.localeCompare(b.author, 'ja');
        case 'progress':
          return b.readingPercent - a.readingPercent;
        case 'chapters':
          return b.totalRemoteChapters - a.totalRemoteChapters;
        case 'lastRead':
          return (b.lastReadAt || '').localeCompare(a.lastReadAt || '');
        case 'updated':
        default:
          return b.updatedAt.localeCompare(a.updatedAt);
      }
    });
  }, [novels, activeFilter, sourceFilter, isSharedShelfFilter, searchQuery, sortKey]);

  const filteredBookmeterBooks = useMemo(() => {
    if (!isSharedShelfFilter) return [];
    if (sourceFilter === 'syosetu') return [];
    const q = searchQuery.trim().toLowerCase();
    const filtered = bookmeterBooks.filter((b) => {
      if (activeFilter === 'reading' && b.shelf !== 'reading') return false;
      if (activeFilter === 'completed' && b.shelf !== 'read') return false;
      if (activeFilter === 'stacked' && b.shelf !== 'stacked') return false;
      if (activeFilter === 'wish' && b.shelf !== 'wish') return false;
      if (q) {
        const haystack = [b.title, b.author, b.bookId, b.review || ''].join(' ').toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });

    return [...filtered].sort((a, b) => {
      switch (sortKey) {
        case 'title':
          return a.title.localeCompare(b.title, 'ja');
        case 'author':
          return a.author.localeCompare(b.author, 'ja');
        case 'chapters':
          return (b.pageCount || 0) - (a.pageCount || 0);
        case 'updated':
        default:
          return (b.syncedAt || '').localeCompare(a.syncedAt || '');
      }
    });
  }, [bookmeterBooks, activeFilter, sourceFilter, isSharedShelfFilter, searchQuery, sortKey]);

  const selectedNovel = useMemo(
    () => novels.find((n) => n.seriesCode === selectedCode) || null,
    [novels, selectedCode]
  );

  const selectedBookmeterBook = useMemo(
    () => bookmeterBooks.find((b) => b.bookId === selectedBookmeterId) || null,
    [bookmeterBooks, selectedBookmeterId]
  );

  const handleCheckAllUpdates = async () => {
    if (novels.length === 0) return;
    setIsCheckingUpdates(true);
    try {
      const results = await api.checkAllUpdates();
      const updated = results.filter((r) => r.newChapters > 0);
      const errors = results.filter((r) => r.error);
      await refreshLibrary();
      if (updated.length > 0) {
        pushToast(
          'success',
          t('toast.updatesFound', { count: updated.length }),
          updated.map((u) => `${u.title} (+${u.newChapters})`).slice(0, 3).join(', ')
        );
      } else if (errors.length > 0) {
        pushToast('error', t('toast.checkErrors', { count: errors.length }), errors[0].error);
      } else {
        pushToast('info', t('toast.allUpToDate'));
      }
    } catch (err) {
      pushToast('error', t('toast.updateCheckFailed'), err instanceof Error ? err.message : String(err));
    } finally {
      setIsCheckingUpdates(false);
    }
  };

  const handleAddNovel = async (req: AddNovelRequest) => {
    try {
      const added = await api.addNovel(req);
      await refreshLibrary();
      if (req.downloadMode === 'metadata_only') {
        setActiveFilter('all');
        setSelectedBookmeterId(null);
        setSelectedCode(added.seriesCode);
      }
      pushToast(
        'success',
        req.downloadMode === 'metadata_only' ? t('toast.novelSaved') : t('toast.novelReady'),
        `${added.customTitle || added.title}`
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (req.downloadMode === 'metadata_only') {
        throw err;
      }
      if (msg !== 'Cancelled') {
        pushToast('error', t('toast.downloadFailed'), msg);
      } else {
        pushToast('info', t('toast.downloadCancelled'));
      }
    }
  };

  const handleQuickAddFromDiscover = async (
    item: DiscoverNovelItem,
    mode: 'metadata_only' | 'all'
  ) => {
    try {
      const added = await api.addNovel({
        urlOrCode: item.url,
        sourceSiteHint: item.sourceSite,
        downloadMode: mode,
        initialReadingStatus: mode === 'metadata_only' ? 'wish' : 'stacked',
      });
      if (item.tags.length > 0) {
        await api.updateNovelMeta(added.seriesCode, {
          tags: Array.from(new Set([...added.tags, ...item.tags])),
        });
      }
      await refreshLibrary();
      pushToast(
        'success',
        mode === 'metadata_only' ? t('toast.novelSaved') : t('toast.novelReady'),
        item.title
      );
    } catch (err) {
      pushToast('error', t('toast.downloadFailed'), err instanceof Error ? err.message : String(err));
    }
  };

  const handleSyncBookmeter = async (userId?: string) => {
    setIsSyncingBookmeter(true);
    try {
      const res = await trackRequest(
        {
          kind: 'bookmeter',
          title: t('bm.syncNow'),
          detail: t('bm.syncing'),
          successDetail: (r) => t('toast.bmSynced', { count: r.totalSynced }),
        },
        () => api.syncBookmeter(userId)
      );
      await refreshBookmeter();
      const cfg = await api.getSettings();
      setSettings(cfg);
      pushToast('success', t('toast.bmSynced', { count: res.totalSynced }));
    } catch (err) {
      pushToast('error', t('toast.bmSyncFailed'), err instanceof Error ? err.message : String(err));
      throw err;
    } finally {
      setIsSyncingBookmeter(false);
    }
  };

  const handleSignInBookmeter = async () => {
    const status = await api.signInBookmeter();
    setBookmeterStatus(status);
    await refreshBookmeter();
    const cfg = await api.getSettings();
    setSettings(cfg);
    if (status.isSignedIn) {
      pushToast('success', t('toast.bmSignedIn'), status.userName || status.userId);
    }
  };

  const handleSignOutBookmeter = async () => {
    const status = await api.signOutBookmeter();
    setBookmeterStatus(status);
    pushToast('info', t('toast.bmSignedOut'));
  };

  const handleSetBookmeterShelf = async (
    book: BookmeterSearchItem | BookmeterBook,
    shelf: BookmeterShelf,
    review?: string
  ) => {
    try {
      let res = await trackRequest(
        {
          kind: 'bookmeter',
          title: book.title,
          detail: t('toast.bmShelfUpdated'),
          successDetail: (r) => r.message,
        },
        () => api.setBookmeterBookShelf(book, shelf, review)
      );
      await refreshBookmeter();

      if (res.requiresSignIn) {
        pushToast('info', t('toast.bmSignInRequired'));
        const status = await api.signInBookmeter();
        setBookmeterStatus(status);
        const cfg = await api.getSettings();
        setSettings(cfg);
        if (status.isSignedIn) {
          res = await trackRequest(
            {
              kind: 'bookmeter',
              title: book.title,
              detail: t('toast.bmShelfUpdated'),
              successDetail: (r) => r.message,
            },
            () => api.setBookmeterBookShelf(book, shelf, review)
          );
          await refreshBookmeter();
        }
      }

      pushToast(res.syncedToRemote ? 'success' : 'info', t('toast.bmShelfUpdated'), res.message);
    } catch (err) {
      pushToast('error', t('toast.bmSyncFailed'), err instanceof Error ? err.message : String(err));
    }
  };

  const handleRemoveBookmeterBook = async (bookId: string) => {
    await api.removeBookmeterBook(bookId);
    if (selectedBookmeterId === bookId) setSelectedBookmeterId(null);
    await refreshBookmeter();
    pushToast('info', t('toast.bmRemoved'));
  };

  const handleContinueDownload = async (
    seriesCode: string,
    mode: 'all_new' | 'more_n' | 'range',
    opts?: { moreCount?: number; minChapter?: number; maxChapter?: number }
  ) => {
    try {
      const updated = await api.continueDownload({
        seriesCode,
        mode,
        moreCount: opts?.moreCount,
        minChapter: opts?.minChapter,
        maxChapter: opts?.maxChapter,
      });
      await refreshLibrary();
      pushToast(
        'success',
        t('toast.downloadComplete'),
        `${updated.customTitle || updated.title} (${updated.cachedChapters})`
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg !== 'Cancelled') {
        pushToast('error', t('toast.downloadFailed'), msg);
      } else {
        pushToast('info', t('toast.downloadCancelled'));
      }
    }
  };

  const handleSendBooksToKobo = async (
    seriesCodes: string[],
    mountPath: string,
    format?: ExportFormat
  ) => {
    try {
      const res = await trackRequest(
        {
          kind: 'kobo',
          title: t('koboModal.sendSection'),
          detail: t('batch.selected', { count: seriesCodes.length }),
          seriesCode: seriesCodes.length === 1 ? seriesCodes[0] : undefined,
          successDetail: (r) => t('toast.sentKobo', { count: r.sent.length }),
        },
        () => api.sendToKobo(seriesCodes, mountPath, format)
      );
      await refreshLibrary();
      if (res.sent.length > 0) {
        pushToast('success', t('toast.sentKobo', { count: res.sent.length }), t('toast.ejectReminder'));
      }
      if (res.errors.length > 0) {
        pushToast('error', t('toast.koboTransferFailed'), res.errors[0].error);
      }
    } catch (err) {
      pushToast('error', t('toast.koboTransferFailed'), err instanceof Error ? err.message : String(err));
    }
  };

  const handleEjectKobo = async (mountPath: string) => {
    const res = await api.ejectKobo(mountPath);
    const devs = await api.detectKoboDevices();
    setKoboDevices(devs);
    pushToast(res.success ? 'success' : 'error', res.success ? t('toast.koboEjected') : t('toast.ejectFailed'), res.message);
  };

  const handleSyncKoboProgress = async (mountPath: string) => {
    setIsSyncingKobo(true);
    try {
      const res = await trackRequest(
        {
          kind: 'kobo',
          title: t('kobo.syncProgress'),
          detail: t('kobo.syncing'),
          successDetail: (r) =>
            r.updatedNovels.length > 0
              ? t('toast.syncedProgress', { count: r.updatedNovels.length })
              : t('toast.progressUpToDate'),
        },
        () => api.syncProgressFromKobo(mountPath)
      );
      await refreshLibrary();
      if (res.updatedNovels.length > 0) {
        pushToast(
          'success',
          t('toast.syncedProgress', { count: res.updatedNovels.length }),
          res.updatedNovels
            .map((u) => `${u.title}: ${t('card.chapterShort', { current: u.newChapter })} (${u.newPercent}%)`)
            .slice(0, 3)
            .join(', ')
        );
      } else {
        pushToast(
          'info',
          t('toast.progressUpToDate'),
          t('toast.matchedKoboBooks', { matched: res.matchedBooks, total: res.totalBooksOnKobo })
        );
      }
    } catch (err) {
      pushToast('error', t('toast.progressSyncFailed'), err instanceof Error ? err.message : String(err));
    } finally {
      setIsSyncingKobo(false);
    }
  };

  const handleImportCli = async () => {
    try {
      const res = await trackRequest(
        {
          kind: 'import',
          title: t('empty.importCli'),
          successDetail: (r) =>
            r.importedCount > 0
              ? t('toast.cliImported', { count: r.importedCount })
              : t('toast.cliAllImported'),
        },
        () => api.importLegacyCliLibrary()
      );
      await refreshLibrary();
      if (res.importedCount > 0) {
        pushToast('success', t('toast.cliImported', { count: res.importedCount }));
      } else if (res.skippedCount > 0) {
        pushToast('info', t('toast.cliAllImported'));
      }
    } catch (err) {
      pushToast('error', t('toast.updateCheckFailed'), err instanceof Error ? err.message : String(err));
    }
  };

  const toggleCheck = (code: string) => {
    setCheckedCodes((prev) => {
      const next = new Set(prev);
      if (next.has(code)) next.delete(code);
      else next.add(code);
      return next;
    });
  };

  const activityTaskList = useMemo(() => Object.values(activityTasks), [activityTasks]);
  const activeActivityCount = useMemo(
    () => activityTaskList.filter((task) => task.status === 'running').length,
    [activityTaskList]
  );

  const isRecommendationsView = activeFilter === 'recommendations';
  const isDiscoverView = activeFilter === 'discover';
  const isActivityView = activeFilter === 'activity';
  const isExploreView = isDiscoverView || isRecommendationsView || isActivityView;
  const heading = activeFilter.startsWith('shelf:')
    ? t('heading.shelf', { name: activeFilter.slice(6) })
    : t(FILTER_HEADING_KEYS[activeFilter] || 'heading.all');

  const totalDisplayed = filteredNovels.length + filteredBookmeterBooks.length;
  const totalLibraryItems = novels.length + bookmeterBooks.length;

  return (
    <I18nProvider language={language} onChangeLanguage={handleLanguageChange}>
      <div className="app-shell">
        <Sidebar
          novels={novels}
          bookmeterBooks={bookmeterBooks}
          bookmeterStatus={bookmeterStatus}
          activeFilter={activeFilter}
          onSelectFilter={(f) => {
            setActiveFilter(f);
            if (f === 'discover' || f === 'recommendations' || f === 'activity') {
              setSelectedCode(null);
              setSelectedBookmeterId(null);
            }
          }}
          activeActivityCount={activeActivityCount}
          koboDevices={koboDevices}
          onOpenKobo={() => setShowKoboModal(true)}
          onQuickSyncKoboProgress={handleSyncKoboProgress}
          isSyncingKobo={isSyncingKobo}
          onQuickEjectKobo={handleEjectKobo}
          onOpenBookmeter={() => setShowBookmeterModal(true)}
          onQuickSyncBookmeter={() => {
            handleSyncBookmeter().catch(() => {});
          }}
          isSyncingBookmeter={isSyncingBookmeter}
          onOpenSettings={() => setShowSettingsModal(true)}
          isMac={platform === 'darwin'}
        />

        <div className="main-area">
          <TopBar
            searchQuery={searchQuery}
            onSearchChange={setSearchQuery}
            sortKey={sortKey}
            onSortChange={setSortKey}
            viewMode={viewMode}
            onViewModeChange={setViewMode}
            isCheckingUpdates={isCheckingUpdates}
            onCheckAllUpdates={handleCheckAllUpdates}
            onOpenAddModal={() => setShowAddModal(true)}
            isDiscoverView={isExploreView}
            activeTheme={settings?.theme || 'system'}
            onChangeTheme={handleThemeChange}
          />

          <div className="workspace-body">
            {isActivityView ? (
              <ActivityPage
                tasks={activityTaskList}
                ownedCodes={ownedCodes}
                onCancelDownload={(code) => api.cancelDownload(code)}
                onOpenInLibrary={(code) => {
                  setActiveFilter('all');
                  setSelectedBookmeterId(null);
                  setSelectedCode(code);
                }}
                onDismissTask={(id) =>
                  setActivityTasks((prev) => {
                    const next = { ...prev };
                    delete next[id];
                    return next;
                  })
                }
                onClearFinished={() =>
                  setActivityTasks((prev) => {
                    const next: Record<string, ActivityTask> = {};
                    for (const [id, task] of Object.entries(prev)) {
                      if (task.status === 'running') next[id] = task;
                    }
                    return next;
                  })
                }
              />
            ) : isRecommendationsView ? (
              <RecommendationsPage
                ownedCodes={ownedCodes}
                bookmeterShelfById={bookmeterShelfById}
                onLoadBookRecommendations={(req) => api.getBookRecommendations(req)}
                onResolveBookmeterBook={(title, author) => api.resolveBookmeterBook(title, author)}
                onSetBookmeterShelf={(book, shelf) => handleSetBookmeterShelf(book, shelf)}
                onLoadSyosetuRecommendations={(req) => api.getPersonalizedRecommendations(req)}
                onQuickAddSyosetu={handleQuickAddFromDiscover}
                onOpenInLibrary={(code) => {
                  setActiveFilter('all');
                  setSelectedBookmeterId(null);
                  setSelectedCode(code);
                }}
                onOpenExternal={(u) => api.openExternalUrl(u)}
              />
            ) : isDiscoverView ? (
              <DiscoverPage
                ownedCodes={ownedCodes}
                bookmeterShelfById={bookmeterShelfById}
                onSearch={(q) => api.discoverSearch(q)}
                onQuickAdd={handleQuickAddFromDiscover}
                onOpenInLibrary={(code) => {
                  setActiveFilter('all');
                  setSelectedBookmeterId(null);
                  setSelectedCode(code);
                }}
                onSearchBookmeter={(kw, p) => api.searchBookmeter(kw, p)}
                onSetBookmeterShelf={(book, shelf) => handleSetBookmeterShelf(book, shelf)}
                onOpenExternal={(u) => api.openExternalUrl(u)}
              />
            ) : (
              <>
                <main className="library-pane">
                  <div className="library-header" style={{ flexWrap: 'wrap' }}>
                    <div>
                      <h1 className="library-heading">{heading}</h1>
                      <div className="library-subtitle">
                        {isSharedShelfFilter && bookmeterBooks.length > 0
                          ? t('heading.statsCombined', {
                              books: totalDisplayed,
                              unit: totalDisplayed === 1 ? t('unit.book') : t('unit.books'),
                              web: filteredNovels.length,
                              bm: filteredBookmeterBooks.length,
                            })
                          : t('heading.stats', {
                              books: filteredNovels.length,
                              unit: filteredNovels.length === 1 ? t('unit.book') : t('unit.books'),
                              chapters: novels
                                .reduce((sum, n) => sum + n.cachedChapters, 0)
                                .toLocaleString(),
                            })}
                      </div>
                    </div>

                    {isSharedShelfFilter && (
                      <div className="segmented" role="group" aria-label="Source filter">
                        <button
                          type="button"
                          id="source-filter-all"
                          className={sourceFilter === 'all' ? 'active' : ''}
                          onClick={() => setSourceFilter('all')}
                        >
                          {t('library.sourceAll')}
                        </button>
                        <button
                          type="button"
                          id="source-filter-web"
                          className={sourceFilter === 'syosetu' ? 'active' : ''}
                          onClick={() => setSourceFilter('syosetu')}
                        >
                          {t('library.sourceWeb')}
                        </button>
                        <button
                          type="button"
                          id="source-filter-bookmeter"
                          className={sourceFilter === 'bookmeter' ? 'active' : ''}
                          onClick={() => setSourceFilter('bookmeter')}
                        >
                          {t('library.sourceBookmeter')}
                        </button>
                      </div>
                    )}
                  </div>

                  {checkedCodes.size > 0 && (
                    <div className="batch-bar">
                      <strong>{t('batch.selected', { count: checkedCodes.size })}</strong>
                      {koboDevices[0] && (
                        <button
                          type="button"
                          className="btn btn-sm btn-success"
                          onClick={async () => {
                            await handleSendBooksToKobo(
                              Array.from(checkedCodes),
                              koboDevices[0].mountPath
                            );
                            setCheckedCodes(new Set());
                          }}
                        >
                          <Send size={13} />
                          {t('batch.sendToKobo', { device: koboDevices[0].name })}
                        </button>
                      )}
                      <button
                        type="button"
                        className="btn btn-sm btn-ghost"
                        style={{ marginLeft: 'auto' }}
                        onClick={() => setCheckedCodes(new Set())}
                      >
                        <X size={13} />
                        {t('batch.clear')}
                      </button>
                    </div>
                  )}

                  {totalDisplayed === 0 ? (
                    <div className="empty-state">
                      <div className="empty-icon">
                        <BookPlus size={26} />
                      </div>
                      <h3>
                        {totalLibraryItems === 0 ? t('empty.libraryTitle') : t('empty.noMatchTitle')}
                      </h3>
                      <p>{totalLibraryItems === 0 ? t('empty.libraryBody') : t('empty.noMatchBody')}</p>
                      {totalLibraryItems === 0 && (
                        <div className="row-gap" style={{ flexWrap: 'wrap', justifyContent: 'center' }}>
                          <button
                            type="button"
                            className="btn btn-primary"
                            onClick={() => setShowAddModal(true)}
                          >
                            <BookPlus size={15} />
                            {t('empty.addFirst')}
                          </button>
                          <button
                            type="button"
                            className="btn"
                            onClick={() => setShowBookmeterModal(true)}
                          >
                            <BookMarked size={15} />
                            {t('empty.connectBookmeter')}
                          </button>
                          <button
                            type="button"
                            className="btn"
                            onClick={() => setActiveFilter('discover')}
                          >
                            <Compass size={15} />
                            {t('empty.browseDiscover')}
                          </button>
                          <button type="button" className="btn" onClick={handleImportCli}>
                            <FolderInput size={15} />
                            {t('empty.importCli')}
                          </button>
                        </div>
                      )}
                    </div>
                  ) : viewMode === 'grid' ? (
                    <BookGrid
                      novels={filteredNovels}
                      bookmeterBooks={filteredBookmeterBooks}
                      coverMap={coverMap}
                      selectedCode={selectedCode}
                      selectedBookmeterId={selectedBookmeterId}
                      checkedCodes={checkedCodes}
                      onSelect={(code) => {
                        setSelectedBookmeterId(null);
                        setSelectedCode(code);
                      }}
                      onSelectBookmeter={(bookId) => {
                        setSelectedCode(null);
                        setSelectedBookmeterId(bookId);
                      }}
                      onToggleCheck={toggleCheck}
                    />
                  ) : (
                    <BookList
                      novels={filteredNovels}
                      bookmeterBooks={filteredBookmeterBooks}
                      coverMap={coverMap}
                      selectedCode={selectedCode}
                      selectedBookmeterId={selectedBookmeterId}
                      checkedCodes={checkedCodes}
                      onSelect={(code) => {
                        setSelectedBookmeterId(null);
                        setSelectedCode(code);
                      }}
                      onSelectBookmeter={(bookId) => {
                        setSelectedCode(null);
                        setSelectedBookmeterId(bookId);
                      }}
                      onToggleCheck={toggleCheck}
                    />
                  )}
                </main>

                {selectedNovel && (
                  <BookDetailDrawer
                    novel={selectedNovel}
                    coverUrl={coverMap[selectedNovel.seriesCode]}
                    koboDevices={koboDevices}
                    isDownloading={activityTaskList.some(
                      (task) =>
                        task.status === 'running' &&
                        task.seriesCode === selectedNovel.seriesCode &&
                        (task.kind === 'download' || task.kind === 'build')
                    )}
                    onClose={() => setSelectedCode(null)}
                    onUpdateMeta={async (code, patch) => {
                      await api.updateNovelMeta(code, patch);
                      await refreshLibrary();
                    }}
                    onContinueDownload={handleContinueDownload}
                    onCheckUpdates={async (code) => {
                      const targetTitle = selectedNovel.customTitle || selectedNovel.title;
                      const res = await trackRequest(
                        {
                          kind: 'update_check',
                          title: targetTitle,
                          detail: t('drawer.checkUpdates'),
                          seriesCode: code,
                          successDetail: (r) =>
                            r.newChapters > 0
                              ? t('badge.newChapters', { count: r.newChapters })
                              : t('toast.allUpToDate'),
                        },
                        () => api.checkNovelUpdates(code)
                      );
                      await refreshLibrary();
                      if (res.error) {
                        pushToast('error', t('toast.updateCheckFailed'), res.error);
                      } else if (res.newChapters > 0) {
                        pushToast('success', t('toast.updatesFound', { count: 1 }), `${res.title} (+${res.newChapters})`);
                      } else {
                        pushToast('info', t('toast.allUpToDate'), res.title);
                      }
                    }}
                    onRebuild={async (code, fmt, range) => {
                      try {
                        const res = await api.rebuildEbook(code, fmt, range);
                        await refreshLibrary();
                        pushToast('success', t('toast.rebuilt', { format: fmt.toUpperCase() }), res.outputPath);
                      } catch (err) {
                        pushToast('error', t('toast.downloadFailed'), err instanceof Error ? err.message : String(err));
                      }
                    }}
                    onExportAs={async (code, fmt, range) => {
                      try {
                        const res = await api.exportEbookAs(code, fmt, range);
                        if (res.outputPath) {
                          pushToast('success', t('toast.exported', { format: fmt.toUpperCase() }), res.outputPath);
                        }
                      } catch (err) {
                        pushToast('error', t('toast.downloadFailed'), err instanceof Error ? err.message : String(err));
                      }
                    }}
                    onSendToKobo={(code, mount, fmt) => handleSendBooksToKobo([code], mount, fmt)}
                    onSyncKoboProgress={handleSyncKoboProgress}
                    onPickCover={async (code) => {
                      const updated = await api.pickCoverImage(code);
                      if (updated) {
                        await refreshLibrary();
                        pushToast('success', t('toast.coverUpdated'), t('toast.coverRebuildHint'));
                      }
                    }}
                    onSetCoverDataUrl={async (code, dataUrl) => {
                      await api.setCoverFromDataUrl(code, dataUrl);
                      await refreshLibrary();
                      pushToast('success', t('toast.coverUpdated'));
                    }}
                    onSetCoverUrl={async (code, url) => {
                      try {
                        await api.setCoverFromUrl(code, url);
                        await refreshLibrary();
                        pushToast('success', t('toast.coverUpdated'));
                      } catch (err) {
                        pushToast('error', t('toast.downloadFailed'), err instanceof Error ? err.message : String(err));
                      }
                    }}
                    onRemoveCover={async (code) => {
                      await api.removeCover(code);
                      await refreshLibrary();
                      pushToast('info', t('toast.coverRemoved'));
                    }}
                    onRevealFile={(p) => api.revealInFolder(p)}
                    onOpenExternal={(u) => api.openExternalUrl(u)}
                    onOpenReader={(code, chIdx) =>
                      setReaderState({ seriesCode: code, chapterIndex: chIdx })
                    }
                    onClearCache={async (code) => {
                      try {
                        await api.clearNovelCache(code);
                        await refreshLibrary();
                        pushToast('info', t('toast.cacheCleared'));
                      } catch (err) {
                        pushToast(
                          'error',
                          t('drawer.clearCacheAndEpub'),
                          err instanceof Error ? err.message : String(err)
                        );
                      }
                    }}
                    onDelete={async (code, deleteFiles) => {
                      await api.deleteNovel(code, deleteFiles);
                      setSelectedCode(null);
                      await refreshLibrary();
                      pushToast('info', t('toast.bookRemoved'));
                    }}
                  />
                )}

                {selectedBookmeterBook && (
                  <BookmeterDetailDrawer
                    book={selectedBookmeterBook}
                    isSignedIn={Boolean(bookmeterStatus?.isSignedIn)}
                    onClose={() => setSelectedBookmeterId(null)}
                    onUpdateShelf={handleSetBookmeterShelf}
                    onRemove={handleRemoveBookmeterBook}
                    onOpenExternal={(u) => api.openExternalUrl(u)}
                  />
                )}
              </>
            )}
          </div>
        </div>

        {showAddModal && settings && (
          <AddNovelModal
            settings={settings}
            onClose={() => setShowAddModal(false)}
            onPreview={(u, h) => api.previewNovel(u, h)}
            onAdd={handleAddNovel}
          />
        )}

        {showBookmeterModal && settings && (
          <BookmeterModal
            status={bookmeterStatus}
            autoSync={settings.bookmeterAutoSync}
            isSyncing={isSyncingBookmeter}
            onClose={() => setShowBookmeterModal(false)}
            onSync={handleSyncBookmeter}
            onSignIn={handleSignInBookmeter}
            onSignOut={handleSignOutBookmeter}
            onToggleAutoSync={async (enabled) => {
              const updated = await api.updateSettings({ bookmeterAutoSync: enabled });
              setSettings(updated);
              await refreshBookmeter();
            }}
            onOpenExternal={(u) => api.openExternalUrl(u)}
          />
        )}

        {showKoboModal && settings && (
          <KoboModal
            devices={koboDevices}
            novels={novels}
            settings={settings}
            onClose={() => setShowKoboModal(false)}
            onRescan={async () => {
              const devs = await api.detectKoboDevices();
              setKoboDevices(devs);
            }}
            onLoadKoboBooks={(m) => api.getKoboBooks(m)}
            onSendBooks={handleSendBooksToKobo}
            onSyncProgress={handleSyncKoboProgress}
            onEject={handleEjectKobo}
            onPickCustomMount={async () => {
              const folder = await api.pickFolder(t('koboModal.selectManual'));
              if (folder) {
                const updated = await api.updateSettings({ koboCustomMountPath: folder });
                setSettings(updated);
                const devs = await api.detectKoboDevices();
                setKoboDevices(devs);
              }
            }}
          />
        )}

        {showSettingsModal && settings && (
          <SettingsModal
            settings={settings}
            onClose={() => setShowSettingsModal(false)}
            onSave={async (patch) => {
              const updated = await api.updateSettings(patch);
              setSettings(updated);
              await refreshLibrary();
              await refreshBookmeter();
              pushToast('success', translate(updated.language, 'toast.settingsSaved'));
            }}
            onPickFolder={(title) => api.pickFolder(title)}
            onImportCliLibrary={handleImportCli}
            onExportBackup={async () => {
              const res = await api.exportLibraryBackup();
              if (res.outputPath) {
                pushToast('success', t('toast.backupExported'), res.outputPath);
              }
            }}
            onImportBackup={async () => {
              try {
                const res = await api.importLibraryBackup();
                if (res.canceled) return;
                await refreshLibrary();
                await refreshBookmeter();
                const novelsTotal = res.importedNovels + res.updatedNovels;
                const bmTotal = res.importedBookmeter + res.updatedBookmeter;
                pushToast(
                  'success',
                  t('toast.backupImported'),
                  t('toast.backupImportDetail', { novels: novelsTotal, bookmeter: bmTotal })
                );
              } catch (err) {
                pushToast(
                  'error',
                  t('toast.backupImportFailed'),
                  err instanceof Error ? err.message : String(err)
                );
              }
            }}
            onOpenBookmeter={() => setShowBookmeterModal(true)}
          />
        )}

        {readerState &&
          (() => {
            const target = novels.find((n) => n.seriesCode === readerState.seriesCode);
            if (!target) return null;
            return (
              <ReaderModal
                novel={target}
                initialChapter={readerState.chapterIndex}
                onClose={() => setReaderState(null)}
                onLoadChapter={(c, idx) => api.getChapterContent(c, idx)}
                onMarkReadThrough={async (c, idx) => {
                  await api.updateNovelMeta(c, { currentChapter: idx });
                  await refreshLibrary();
                  pushToast('success', t('toast.markedRead', { chapter: idx }));
                }}
              />
            );
          })()}

        <ToastContainer
          toasts={toasts}
          onDismissToast={(id) => setToasts((prev) => prev.filter((item) => item.id !== id))}
        />
      </div>
    </I18nProvider>
  );
};
