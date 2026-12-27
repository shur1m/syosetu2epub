import React, {
  lazy,
  startTransition,
  Suspense,
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { BookMarked, BookPlus, Compass, FolderInput, Loader2, Send, X } from 'lucide-react';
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
import type { ActivityTask, ActivityTaskKind } from './components/ActivityPage';
import { BookGrid } from './components/BookGrid';
import { NavFilter, Sidebar } from './components/Sidebar';
import { ToastContainer, ToastMessage } from './components/ToastContainer';
import { SortKey, TopBar, ViewMode } from './components/TopBar';
import { I18nProvider } from './i18n/I18nContext';
import { translate, TranslationKey } from './i18n/translations';
import { getNovelCanonicalShelf, hasNewChaptersUpdate } from './utils/shelfMapping';

// Code-split secondary views, drawers, table view, and modals so initial startup only parses the core library grid
const ActivityPage = lazy(() =>
  import('./components/ActivityPage').then((m) => ({ default: m.ActivityPage }))
);
const AddNovelModal = lazy(() =>
  import('./components/AddNovelModal').then((m) => ({ default: m.AddNovelModal }))
);
const BookDetailDrawer = lazy(() =>
  import('./components/BookDetailDrawer').then((m) => ({ default: m.BookDetailDrawer }))
);
const BookList = lazy(() =>
  import('./components/BookList').then((m) => ({ default: m.BookList }))
);
const BookmeterDetailDrawer = lazy(() =>
  import('./components/BookmeterDetailDrawer').then((m) => ({ default: m.BookmeterDetailDrawer }))
);
const BookmeterModal = lazy(() =>
  import('./components/BookmeterModal').then((m) => ({ default: m.BookmeterModal }))
);
const DiscoverPage = lazy(() =>
  import('./components/DiscoverPage').then((m) => ({ default: m.DiscoverPage }))
);
const KoboModal = lazy(() =>
  import('./components/KoboModal').then((m) => ({ default: m.KoboModal }))
);
const ReaderModal = lazy(() =>
  import('./components/ReaderModal').then((m) => ({ default: m.ReaderModal }))
);
const RecommendationsPage = lazy(() =>
  import('./components/RecommendationsPage').then((m) => ({ default: m.RecommendationsPage }))
);
const SettingsModal = lazy(() =>
  import('./components/SettingsModal').then((m) => ({ default: m.SettingsModal }))
);

type SourceFilter = 'all' | 'syosetu' | 'bookmeter';

const JA_COLLATOR = new Intl.Collator('ja');

function compareIsoDesc(a?: string, b?: string): number {
  const sa = a || '';
  const sb = b || '';
  if (sb > sa) return 1;
  if (sb < sa) return -1;
  return 0;
}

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
const SKELETON_SLOTS = Array.from({ length: 12 }, (_, i) => i);

const BookGridSkeleton: React.FC = () => (
  <div className="book-grid" aria-busy="true" aria-label="Loading books">
    {SKELETON_SLOTS.map((idx) => (
      <div key={idx} className="book-card book-card-skeleton" aria-hidden="true">
        <div className="book-cover-frame skeleton-pulse" />
        <div className="book-card-body">
          <div className="skeleton-line" style={{ width: '88%', height: 14 }} />
          <div className="skeleton-line" style={{ width: '62%', height: 11, marginTop: 4 }} />
          <div className="book-card-footer">
            <div className="skeleton-line" style={{ width: '48%', height: 10 }} />
            <div className="skeleton-line" style={{ width: '100%', height: 4 }} />
          </div>
        </div>
      </div>
    ))}
  </div>
);

const ViewSuspenseFallback: React.FC = () => (
  <div
    className="row-gap"
    style={{ flex: 1, justifyContent: 'center', alignItems: 'center', color: 'var(--ink-muted)' }}
  >
    <Loader2 size={18} className="spin" />
  </div>
);

export const App: React.FC = () => {
  const api = useMemo(() => getDesktopApi(), []);
  const libraryPaneRef = useRef<HTMLElement>(null);

  const [novels, setNovels] = useState<NovelRecord[]>([]);
  const [bookmeterBooks, setBookmeterBooks] = useState<BookmeterBook[]>([]);
  const [isInitialLoading, setIsInitialLoading] = useState(true);
  const [bookmeterStatus, setBookmeterStatus] = useState<BookmeterAccountStatus | null>(null);
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [koboDevices, setKoboDevices] = useState<KoboDevice[]>([]);
  const [coverMap, setCoverMap] = useState<Record<string, string>>({});
  const [platform, setPlatform] = useState<string>('darwin');

  const [activeFilter, setActiveFilter] = useState<NavFilter>('all');
  const [visitedExploreViews, setVisitedExploreViews] = useState<
    Record<'discover' | 'recommendations' | 'activity', boolean>
  >({
    discover: false,
    recommendations: false,
    activity: false,
  });
  const [sourceFilter, setSourceFilter] = useState<SourceFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const deferredSearchQuery = useDeferredValue(searchQuery);
  const [sortKey, setSortKey] = useState<SortKey>('updated');
  const [viewMode, setViewMode] = useState<ViewMode>('grid');
  const [selectedCode, setSelectedCode] = useState<string | null>(null);
  const [selectedNovelDetail, setSelectedNovelDetail] = useState<NovelRecord | null>(null);
  const [selectedBookmeterId, setSelectedBookmeterId] = useState<string | null>(null);
  const [checkedCodes, setCheckedCodes] = useState<Set<string>>(new Set());

  const [showAddModal, setShowAddModal] = useState(false);
  const [showKoboModal, setShowKoboModal] = useState(false);
  const [showBookmeterModal, setShowBookmeterModal] = useState(false);
  const [showSettingsModal, setShowSettingsModal] = useState(false);
  const [readerState, setReaderState] = useState<{ seriesCode: string; chapterIndex: number } | null>(
    null
  );
  const [readerNovelDetail, setReaderNovelDetail] = useState<NovelRecord | null>(null);

  const [isCheckingUpdates, setIsCheckingUpdates] = useState(false);
  const [isSyncingKobo, setIsSyncingKobo] = useState(false);
  const [isSyncingBookmeter, setIsSyncingBookmeter] = useState(false);
  const [activityTasks, setActivityTasks] = useState<Record<string, ActivityTask>>({});
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const language: AppLanguage = settings?.language || 'en';
  const languageRef = useRef<AppLanguage>(language);
  languageRef.current = language;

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

  const applyCoverUrlsFromList = useCallback(
    (list: NovelRecord[]) => {
      const next: Record<string, string> = {};
      const needDataUrl: NovelRecord[] = [];

      for (let i = 0; i < list.length; i++) {
        const n = list[i];
        if (n.coverUrl) {
          // Direct syosetu-cover:// protocol URL from Electron main process (zero IPC overhead)
          next[n.seriesCode] = n.coverUrl;
        } else if (n.coverPath) {
          needDataUrl.push(n);
        }
      }

      setCoverMap((prev) => {
        const prevKeys = Object.keys(prev);
        const nextKeys = Object.keys(next);
        if (prevKeys.length === nextKeys.length) {
          let identical = true;
          for (let i = 0; i < nextKeys.length; i++) {
            const k = nextKeys[i];
            if (prev[k] !== next[k]) {
              identical = false;
              break;
            }
          }
          if (identical) return prev;
        }
        return next;
      });

      if (needDataUrl.length > 0) {
        void Promise.all(
          needDataUrl.map(async (n) => {
            const dataUrl = await api.getCoverDataUrl(n.seriesCode);
            return dataUrl ? ([n.seriesCode, dataUrl] as const) : null;
          })
        ).then((pairs) => {
          const patch: Record<string, string> = {};
          let any = false;
          for (const pair of pairs) {
            if (pair) {
              patch[pair[0]] = pair[1];
              any = true;
            }
          }
          if (any) {
            setCoverMap((prev) => ({ ...prev, ...patch }));
          }
        });
      }
    },
    [api]
  );

  const libraryRefreshInFlightRef = useRef<Promise<void> | null>(null);
  const libraryRefreshTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const libraryRefreshPendingRef = useRef(false);

  const refreshLibrary = useCallback(async () => {
    if (libraryRefreshInFlightRef.current) {
      libraryRefreshPendingRef.current = true;
      return libraryRefreshInFlightRef.current;
    }
    const run = (async () => {
      const list = await api.getLibrary();
      startTransition(() => {
        setNovels(list);
        applyCoverUrlsFromList(list);
      });
    })().finally(() => {
      libraryRefreshInFlightRef.current = null;
      if (libraryRefreshPendingRef.current) {
        libraryRefreshPendingRef.current = false;
        void refreshLibrary();
      }
    });
    libraryRefreshInFlightRef.current = run;
    return run;
  }, [api, applyCoverUrlsFromList]);

  const scheduleLibraryRefresh = useCallback(() => {
    if (libraryRefreshTimerRef.current) return;
    libraryRefreshTimerRef.current = setTimeout(() => {
      libraryRefreshTimerRef.current = null;
      void refreshLibrary();
    }, 40);
  }, [refreshLibrary]);

  // Apply a single-novel mutation immediately to local state so clicks feel instant
  const applyNovelUpdate = useCallback((updated: NovelRecord) => {
    const summary: NovelRecord = {
      ...updated,
      chapters: updated.chapters.length > 0 ? [] : updated.chapters,
      chapterCount: updated.chapterCount ?? updated.chapters.length,
      highestCachedChapter:
        updated.highestCachedChapter ??
        (updated.chapters.length > 0
          ? updated.chapters.reduce((max, ch) => (ch.cached && ch.index > max ? ch.index : max), 0)
          : updated.cachedChapters),
    };
    setNovels((prev) => {
      const idx = prev.findIndex((n) => n.seriesCode === updated.seriesCode);
      if (idx < 0) return [summary, ...prev];
      const next = prev.slice();
      next[idx] = summary;
      return next;
    });
    if (updated.coverUrl) {
      setCoverMap((prev) =>
        prev[updated.seriesCode] === updated.coverUrl
          ? prev
          : { ...prev, [updated.seriesCode]: updated.coverUrl! }
      );
    } else if (!updated.coverPath) {
      setCoverMap((prev) => {
        if (!(updated.seriesCode in prev)) return prev;
        const next = { ...prev };
        delete next[updated.seriesCode];
        return next;
      });
    }
    if (updated.chapters.length > 0) {
      setSelectedNovelDetail((prev) =>
        prev && prev.seriesCode === updated.seriesCode ? updated : prev
      );
      setReaderNovelDetail((prev) =>
        prev && prev.seriesCode === updated.seriesCode ? updated : prev
      );
    }
  }, []);

  const bookmeterRefreshTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const refreshBookmeter = useCallback(async () => {
    const [bmStatus, bmBooks] = await Promise.all([
      api.getBookmeterStatus(),
      api.getBookmeterBooks(),
    ]);
    startTransition(() => {
      setBookmeterStatus(bmStatus);
      setBookmeterBooks(bmBooks);
    });
  }, [api]);

  const scheduleBookmeterRefresh = useCallback(() => {
    if (bookmeterRefreshTimerRef.current) return;
    bookmeterRefreshTimerRef.current = setTimeout(() => {
      bookmeterRefreshTimerRef.current = null;
      void refreshBookmeter();
    }, 40);
  }, [refreshBookmeter]);

  useEffect(() => {
    let mounted = true;
    let novelsDone = false;
    let bookmeterDone = false;
    const maybeFinishInitialLoad = () => {
      if (mounted && novelsDone && bookmeterDone) {
        setIsInitialLoading(false);
      }
    };

    // 1. Load tiny shell settings & app info immediately so theme/language/layout settle on frame 1
    void Promise.all([api.getSettings(), api.getAppInfo()])
      .then(([cfg, info]) => {
        if (!mounted) return;
        setSettings(cfg);
        setPlatform(info.platform);
      })
      .catch(() => {});

    // 2. Load Syosetu library summaries independently (fast index path) and apply covers synchronously
    void api
      .getLibrary()
      .then((lib) => {
        if (!mounted) return;
        novelsDone = true;
        setNovels(lib);
        applyCoverUrlsFromList(lib);
        if (lib.length > 0 || bookmeterDone) {
          setIsInitialLoading(false);
        }
      })
      .catch(() => {
        novelsDone = true;
        maybeFinishInitialLoad();
      });

    // 3. Load Bookmeter status & books independently in a non-blocking transition
    void api
      .getBookmeterStatus()
      .then((bmStatus) => {
        if (mounted) setBookmeterStatus(bmStatus);
      })
      .catch(() => {});

    void api
      .getBookmeterBooks()
      .then((bmBooks) => {
        if (!mounted) return;
        bookmeterDone = true;
        startTransition(() => {
          setBookmeterBooks(bmBooks);
          if (bmBooks.length > 0 || novelsDone) {
            setIsInitialLoading(false);
          }
        });
      })
      .catch(() => {
        bookmeterDone = true;
        maybeFinishInitialLoad();
      });

    // 4. Defer Kobo USB scan until after initial paint settles
    const koboInitTimer = setTimeout(() => {
      api
        .detectKoboDevices()
        .then((devs) => {
          if (mounted) setKoboDevices(devs);
        })
        .catch(() => {});
    }, 600);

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
      scheduleLibraryRefresh();
    });

    const unsubKobo = api.onKoboStatusChanged((devs) => {
      setKoboDevices(devs);
    });

    const unsubBookmeter = api.onBookmeterChanged(() => {
      scheduleBookmeterRefresh();
    });

    const unsubKoboSynced = api.onKoboProgressSynced(({ deviceName, result }) => {
      scheduleLibraryRefresh();
      if (result.updatedNovels.length > 0) {
        pushToast(
          'success',
          translate(languageRef.current, 'toast.autoSyncedKobo', { device: deviceName }),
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
      clearTimeout(koboInitTimer);
      if (libraryRefreshTimerRef.current) clearTimeout(libraryRefreshTimerRef.current);
      if (bookmeterRefreshTimerRef.current) clearTimeout(bookmeterRefreshTimerRef.current);
      unsubProgress();
      unsubLib();
      unsubKobo();
      unsubBookmeter();
      unsubKoboSynced();
      window.removeEventListener('app:addNovel', onAddEvent);
      window.removeEventListener('app:openSettings', onSettingsEvent);
      window.removeEventListener('app:openKobo', onKoboEvent);
    };
  }, [
    api,
    scheduleLibraryRefresh,
    applyCoverUrlsFromList,
    scheduleBookmeterRefresh,
    pushToast,
    pruneFinishedTasks,
  ]);

  useEffect(() => {
    const theme = settings?.theme || 'system';
    try {
      window.localStorage.setItem('syosetu2epub:theme', theme);
    } catch {
      // ignore storage errors
    }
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

  const selectedNovelSummary = useMemo(
    () => (selectedCode ? novels.find((n) => n.seriesCode === selectedCode) || null : null),
    [novels, selectedCode]
  );

  // Fetch full novel record (including chapters[]) on demand when opening the detail drawer
  useEffect(() => {
    if (!selectedCode) {
      setSelectedNovelDetail(null);
      return;
    }
    let cancelled = false;
    api
      .getNovel(selectedCode)
      .then((full) => {
        if (!cancelled && full) {
          setSelectedNovelDetail(full);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [api, selectedCode, selectedNovelSummary?.updatedAt]);

  const readerNovelSummary = useMemo(
    () => (readerState ? novels.find((n) => n.seriesCode === readerState.seriesCode) || null : null),
    [novels, readerState]
  );

  // Fetch full novel record (including chapters[]) on demand when opening the reader modal
  useEffect(() => {
    if (!readerState) {
      setReaderNovelDetail(null);
      return;
    }
    let cancelled = false;
    api
      .getNovel(readerState.seriesCode)
      .then((full) => {
        if (!cancelled && full) {
          setReaderNovelDetail(full);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [api, readerState?.seriesCode, readerNovelSummary?.updatedAt]);

  const selectedNovel = useMemo(() => {
    if (!selectedNovelSummary) return null;
    if (selectedNovelDetail && selectedNovelDetail.seriesCode === selectedNovelSummary.seriesCode) {
      return {
        ...selectedNovelSummary,
        chapters: selectedNovelDetail.chapters,
      };
    }
    return selectedNovelSummary;
  }, [selectedNovelSummary, selectedNovelDetail]);

  const readerNovel = useMemo(() => {
    if (!readerNovelSummary) return null;
    if (readerNovelDetail && readerNovelDetail.seriesCode === readerNovelSummary.seriesCode) {
      return {
        ...readerNovelSummary,
        chapters: readerNovelDetail.chapters,
      };
    }
    return readerNovelSummary;
  }, [readerNovelSummary, readerNovelDetail]);

  const ownedCodes = useMemo(() => new Set(novels.map((n) => n.seriesCode)), [novels]);
  const bookmeterShelfById = useMemo(() => {
    const map = new Map<string, BookmeterShelf>();
    for (const b of bookmeterBooks) {
      map.set(b.bookId, b.shelf);
    }
    return map;
  }, [bookmeterBooks]);

  const hasSearchQuery = deferredSearchQuery.trim().length > 0;

  // Build normalized search indexes lazily only when the user is actively searching
  const novelSearchIndex = useMemo(() => {
    if (!hasSearchQuery) return null;
    const map = new Map<string, string>();
    for (let i = 0; i < novels.length; i++) {
      const n = novels[i];
      map.set(
        n.seriesCode,
        [n.title, n.customTitle || '', n.author, n.seriesCode, ...n.tags, ...n.shelves]
          .join(' ')
          .toLowerCase()
      );
    }
    return map;
  }, [novels, hasSearchQuery]);

  const bookmeterSearchIndex = useMemo(() => {
    if (!hasSearchQuery) return null;
    const map = new Map<string, string>();
    for (let i = 0; i < bookmeterBooks.length; i++) {
      const b = bookmeterBooks[i];
      map.set(b.bookId, [b.title, b.author, b.bookId, b.review || ''].join(' ').toLowerCase());
    }
    return map;
  }, [bookmeterBooks, hasSearchQuery]);

  const totalCachedChapters = useMemo(
    () => novels.reduce((sum, n) => sum + n.cachedChapters, 0),
    [novels]
  );

  const isSharedShelfFilter = SHARED_SHELF_FILTERS.has(activeFilter);

  const filteredNovels = useMemo(() => {
    if (isSharedShelfFilter && sourceFilter === 'bookmeter') return [];
    const q = deferredSearchQuery.trim().toLowerCase();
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

      if (q && novelSearchIndex) {
        const haystack = novelSearchIndex.get(n.seriesCode) || '';
        if (!haystack.includes(q)) return false;
      }
      return true;
    });

    if (sortKey === 'updated') {
      return filtered.sort((a, b) => compareIsoDesc(a.updatedAt, b.updatedAt));
    }

    return filtered.sort((a, b) => {
      switch (sortKey) {
        case 'title':
          return JA_COLLATOR.compare(a.customTitle || a.title, b.customTitle || b.title);
        case 'author':
          return JA_COLLATOR.compare(a.author, b.author);
        case 'progress':
          return b.readingPercent - a.readingPercent;
        case 'chapters':
          return b.totalRemoteChapters - a.totalRemoteChapters;
        case 'lastRead':
          return compareIsoDesc(a.lastReadAt, b.lastReadAt);
        default:
          return compareIsoDesc(a.updatedAt, b.updatedAt);
      }
    });
  }, [
    novels,
    novelSearchIndex,
    activeFilter,
    sourceFilter,
    isSharedShelfFilter,
    deferredSearchQuery,
    sortKey,
  ]);

  const filteredBookmeterBooks = useMemo(() => {
    if (!isSharedShelfFilter) return [];
    if (sourceFilter === 'syosetu') return [];
    const q = deferredSearchQuery.trim().toLowerCase();
    const filtered = bookmeterBooks.filter((b) => {
      if (activeFilter === 'reading' && b.shelf !== 'reading') return false;
      if (activeFilter === 'completed' && b.shelf !== 'read') return false;
      if (activeFilter === 'stacked' && b.shelf !== 'stacked') return false;
      if (activeFilter === 'wish' && b.shelf !== 'wish') return false;
      if (q && bookmeterSearchIndex) {
        const haystack = bookmeterSearchIndex.get(b.bookId) || '';
        if (!haystack.includes(q)) return false;
      }
      return true;
    });

    if (sortKey === 'updated') {
      return filtered.sort((a, b) => compareIsoDesc(a.syncedAt, b.syncedAt));
    }

    return filtered.sort((a, b) => {
      switch (sortKey) {
        case 'title':
          return JA_COLLATOR.compare(a.title, b.title);
        case 'author':
          return JA_COLLATOR.compare(a.author, b.author);
        case 'chapters':
          return (b.pageCount || 0) - (a.pageCount || 0);
        default:
          return compareIsoDesc(a.syncedAt, b.syncedAt);
      }
    });
  }, [
    bookmeterBooks,
    bookmeterSearchIndex,
    activeFilter,
    sourceFilter,
    isSharedShelfFilter,
    deferredSearchQuery,
    sortKey,
  ]);

  // Reset scroll to top when switching filters, sort order, source filter, or search
  useEffect(() => {
    if (libraryPaneRef.current) {
      libraryPaneRef.current.scrollTop = 0;
    }
  }, [activeFilter, sourceFilter, sortKey, deferredSearchQuery, viewMode]);

  const selectedBookmeterBook = useMemo(
    () =>
      selectedBookmeterId
        ? bookmeterBooks.find((b) => b.bookId === selectedBookmeterId) || null
        : null,
    [bookmeterBooks, selectedBookmeterId]
  );

  const handleSelectFilter = useCallback((f: NavFilter) => {
    startTransition(() => {
      setActiveFilter(f);
      if (f === 'discover' || f === 'recommendations' || f === 'activity') {
        setVisitedExploreViews((prev) => (prev[f] ? prev : { ...prev, [f]: true }));
        setSelectedCode(null);
        setSelectedBookmeterId(null);
      }
    });
  }, []);

  const handleSourceFilterChange = useCallback((next: SourceFilter) => {
    startTransition(() => {
      setSourceFilter(next);
    });
  }, []);

  const handleSortChange = useCallback((next: SortKey) => {
    startTransition(() => {
      setSortKey(next);
    });
  }, []);

  const handleViewModeChange = useCallback((next: ViewMode) => {
    startTransition(() => {
      setViewMode(next);
    });
  }, []);

  const handleSelectNovel = useCallback((code: string) => {
    setSelectedBookmeterId(null);
    setSelectedCode(code);
  }, []);

  const handleSelectBookmeter = useCallback((bookId: string) => {
    setSelectedCode(null);
    setSelectedBookmeterId(bookId);
  }, []);

  const handleOpenInLibrary = useCallback((code: string) => {
    setActiveFilter('all');
    setSelectedBookmeterId(null);
    setSelectedCode(code);
  }, []);

  const handleOpenAddModal = useCallback(() => setShowAddModal(true), []);
  const handleOpenKoboModal = useCallback(() => setShowKoboModal(true), []);
  const handleOpenBookmeterModal = useCallback(() => setShowBookmeterModal(true), []);
  const handleOpenSettingsModal = useCallback(() => setShowSettingsModal(true), []);
  const handleOpenExternal = useCallback((u: string) => api.openExternalUrl(u), [api]);

  const handleCheckAllUpdates = useCallback(async () => {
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
  }, [novels.length, api, refreshLibrary, pushToast, t]);

  const handleAddNovel = useCallback(
    async (req: AddNovelRequest) => {
      try {
        const added = await api.addNovel(req);
        applyNovelUpdate(added);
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
    },
    [api, applyNovelUpdate, pushToast, t]
  );

  const handleQuickAddFromDiscover = useCallback(
    async (item: DiscoverNovelItem, mode: 'metadata_only' | 'all') => {
      try {
        let added = await api.addNovel({
          urlOrCode: item.url,
          sourceSiteHint: item.sourceSite,
          downloadMode: mode,
          initialReadingStatus: mode === 'metadata_only' ? 'wish' : 'stacked',
        });
        if (item.tags.length > 0) {
          added = await api.updateNovelMeta(added.seriesCode, {
            tags: Array.from(new Set([...added.tags, ...item.tags])),
          });
        }
        applyNovelUpdate(added);
        pushToast(
          'success',
          mode === 'metadata_only' ? t('toast.novelSaved') : t('toast.novelReady'),
          item.title
        );
      } catch (err) {
        pushToast('error', t('toast.downloadFailed'), err instanceof Error ? err.message : String(err));
      }
    },
    [api, applyNovelUpdate, pushToast, t]
  );

  const handleSyncBookmeter = useCallback(
    async (userId?: string) => {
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
        const cfg = await api.getSettings();
        setSettings(cfg);
        pushToast('success', t('toast.bmSynced', { count: res.totalSynced }));
      } catch (err) {
        pushToast('error', t('toast.bmSyncFailed'), err instanceof Error ? err.message : String(err));
        throw err;
      } finally {
        setIsSyncingBookmeter(false);
      }
    },
    [api, trackRequest, pushToast, t]
  );

  const handleQuickSyncBookmeter = useCallback(() => {
    handleSyncBookmeter().catch(() => {});
  }, [handleSyncBookmeter]);

  const handleSignInBookmeter = useCallback(async () => {
    const status = await api.signInBookmeter();
    setBookmeterStatus(status);
    await refreshBookmeter();
    const cfg = await api.getSettings();
    setSettings(cfg);
    if (status.isSignedIn) {
      pushToast('success', t('toast.bmSignedIn'), status.userName || status.userId);
    }
  }, [api, refreshBookmeter, pushToast, t]);

  const handleSignOutBookmeter = useCallback(async () => {
    const status = await api.signOutBookmeter();
    setBookmeterStatus(status);
    pushToast('info', t('toast.bmSignedOut'));
  }, [api, pushToast, t]);

  const handleSetBookmeterShelf = useCallback(
    async (book: BookmeterSearchItem | BookmeterBook, shelf: BookmeterShelf, review?: string) => {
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
          }
        }

        pushToast(res.syncedToRemote ? 'success' : 'info', t('toast.bmShelfUpdated'), res.message);
      } catch (err) {
        pushToast('error', t('toast.bmSyncFailed'), err instanceof Error ? err.message : String(err));
      }
    },
    [api, trackRequest, pushToast, t]
  );

  const handleRemoveBookmeterBook = useCallback(
    async (bookId: string) => {
      await api.removeBookmeterBook(bookId);
      setSelectedBookmeterId((prev) => (prev === bookId ? null : prev));
      pushToast('info', t('toast.bmRemoved'));
    },
    [api, pushToast, t]
  );

  const handleContinueDownload = useCallback(
    async (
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
        applyNovelUpdate(updated);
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
    },
    [api, applyNovelUpdate, pushToast, t]
  );

  const handleSendBooksToKobo = useCallback(
    async (seriesCodes: string[], mountPath: string, format?: ExportFormat) => {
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
        if (res.sent.length > 0) {
          pushToast('success', t('toast.sentKobo', { count: res.sent.length }), t('toast.ejectReminder'));
        }
        if (res.errors.length > 0) {
          pushToast('error', t('toast.koboTransferFailed'), res.errors[0].error);
        }
      } catch (err) {
        pushToast('error', t('toast.koboTransferFailed'), err instanceof Error ? err.message : String(err));
      }
    },
    [api, trackRequest, pushToast, t]
  );

  const handleEjectKobo = useCallback(
    async (mountPath: string) => {
      const res = await api.ejectKobo(mountPath);
      const devs = await api.detectKoboDevices();
      setKoboDevices(devs);
      pushToast(
        res.success ? 'success' : 'error',
        res.success ? t('toast.koboEjected') : t('toast.ejectFailed'),
        res.message
      );
    },
    [api, pushToast, t]
  );

  const handleSyncKoboProgress = useCallback(
    async (mountPath: string) => {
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
    },
    [api, trackRequest, pushToast, t]
  );

  const handleImportCli = useCallback(async () => {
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
      if (res.importedCount > 0) {
        pushToast('success', t('toast.cliImported', { count: res.importedCount }));
      } else if (res.skippedCount > 0) {
        pushToast('info', t('toast.cliAllImported'));
      }
    } catch (err) {
      pushToast('error', t('toast.updateCheckFailed'), err instanceof Error ? err.message : String(err));
    }
  }, [api, trackRequest, pushToast, t]);

  const toggleCheck = useCallback((code: string) => {
    setCheckedCodes((prev) => {
      const next = new Set(prev);
      if (next.has(code)) next.delete(code);
      else next.add(code);
      return next;
    });
  }, []);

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

  const isSelectedNovelDownloading = useMemo(() => {
    if (!selectedNovel) return false;
    return activityTaskList.some(
      (task) =>
        task.status === 'running' &&
        task.seriesCode === selectedNovel.seriesCode &&
        (task.kind === 'download' || task.kind === 'build')
    );
  }, [activityTaskList, selectedNovel]);

  return (
    <I18nProvider language={language} onChangeLanguage={handleLanguageChange}>
      <div className="app-shell">
        <Sidebar
          novels={novels}
          bookmeterBooks={bookmeterBooks}
          bookmeterStatus={bookmeterStatus}
          activeFilter={activeFilter}
          onSelectFilter={handleSelectFilter}
          activeActivityCount={activeActivityCount}
          koboDevices={koboDevices}
          onOpenKobo={handleOpenKoboModal}
          onQuickSyncKoboProgress={handleSyncKoboProgress}
          isSyncingKobo={isSyncingKobo}
          onQuickEjectKobo={handleEjectKobo}
          onOpenBookmeter={handleOpenBookmeterModal}
          onQuickSyncBookmeter={handleQuickSyncBookmeter}
          isSyncingBookmeter={isSyncingBookmeter}
          onOpenSettings={handleOpenSettingsModal}
          isMac={platform === 'darwin'}
        />

        <div className="main-area">
          <TopBar
            searchQuery={searchQuery}
            onSearchChange={setSearchQuery}
            sortKey={sortKey}
            onSortChange={handleSortChange}
            viewMode={viewMode}
            onViewModeChange={handleViewModeChange}
            isCheckingUpdates={isCheckingUpdates}
            onCheckAllUpdates={handleCheckAllUpdates}
            onOpenAddModal={handleOpenAddModal}
            isDiscoverView={isExploreView}
            activeTheme={settings?.theme || 'system'}
            onChangeTheme={handleThemeChange}
          />

          <div className="workspace-body">
            {/* Cached Activity View (mounted lazily on first visit, hidden via content-visibility) */}
            {visitedExploreViews.activity && (
              <div
                className={`view-pane-host ${isActivityView ? '' : 'is-view-hidden'}`}
                aria-hidden={!isActivityView}
                {...(!isActivityView ? ({ inert: '' } as any) : {})}
              >
                <Suspense fallback={<ViewSuspenseFallback />}>
                  <ActivityPage
                    tasks={activityTaskList}
                    ownedCodes={ownedCodes}
                    onCancelDownload={(code) => api.cancelDownload(code)}
                    onOpenInLibrary={handleOpenInLibrary}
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
                </Suspense>
              </div>
            )}

            {/* Cached Recommendations View */}
            {visitedExploreViews.recommendations && (
              <div
                className={`view-pane-host ${isRecommendationsView ? '' : 'is-view-hidden'}`}
                aria-hidden={!isRecommendationsView}
                {...(!isRecommendationsView ? ({ inert: '' } as any) : {})}
              >
                <Suspense fallback={<ViewSuspenseFallback />}>
                  <RecommendationsPage
                    isActive={isRecommendationsView}
                    ownedCodes={ownedCodes}
                    bookmeterShelfById={bookmeterShelfById}
                    onLoadBookRecommendations={(req) => api.getBookRecommendations(req)}
                    onResolveBookmeterBook={(title, author) => api.resolveBookmeterBook(title, author)}
                    onSetBookmeterShelf={handleSetBookmeterShelf}
                    onLoadSyosetuRecommendations={(req) => api.getPersonalizedRecommendations(req)}
                    onQuickAddSyosetu={handleQuickAddFromDiscover}
                    onOpenInLibrary={handleOpenInLibrary}
                    onOpenExternal={handleOpenExternal}
                  />
                </Suspense>
              </div>
            )}

            {/* Cached Discover View */}
            {visitedExploreViews.discover && (
              <div
                className={`view-pane-host ${isDiscoverView ? '' : 'is-view-hidden'}`}
                aria-hidden={!isDiscoverView}
                {...(!isDiscoverView ? ({ inert: '' } as any) : {})}
              >
                <Suspense fallback={<ViewSuspenseFallback />}>
                  <DiscoverPage
                    ownedCodes={ownedCodes}
                    bookmeterShelfById={bookmeterShelfById}
                    onSearch={(q) => api.discoverSearch(q)}
                    onQuickAdd={handleQuickAddFromDiscover}
                    onOpenInLibrary={handleOpenInLibrary}
                    onSearchBookmeter={(kw, p) => api.searchBookmeter(kw, p)}
                    onSetBookmeterShelf={handleSetBookmeterShelf}
                    onOpenExternal={handleOpenExternal}
                  />
                </Suspense>
              </div>
            )}

            {/* Primary Library View (kept mounted so returning from Explore views is instant) */}
            <div
              className={`view-pane-host ${!isExploreView ? '' : 'is-view-hidden'}`}
              aria-hidden={isExploreView}
              {...(isExploreView ? ({ inert: '' } as any) : {})}
            >
              <main className="library-pane" ref={libraryPaneRef}>
                <div className="library-header" style={{ flexWrap: 'wrap' }}>
                  <div>
                    <h1 className="library-heading">{heading}</h1>
                    <div className="library-subtitle">
                      {isInitialLoading && totalLibraryItems === 0
                        ? t('library.loading')
                        : isSharedShelfFilter && bookmeterBooks.length > 0
                        ? t('heading.statsCombined', {
                            books: totalDisplayed,
                            unit: totalDisplayed === 1 ? t('unit.book') : t('unit.books'),
                            web: filteredNovels.length,
                            bm: filteredBookmeterBooks.length,
                          })
                        : t('heading.stats', {
                            books: filteredNovels.length,
                            unit: filteredNovels.length === 1 ? t('unit.book') : t('unit.books'),
                            chapters: totalCachedChapters.toLocaleString(),
                          })}
                    </div>
                  </div>

                  {isSharedShelfFilter && (
                    <div className="source-tabs" role="group" aria-label="Source filter">
                      <button
                        type="button"
                        id="source-filter-all"
                        className={sourceFilter === 'all' ? 'active' : ''}
                        onClick={() => handleSourceFilterChange('all')}
                      >
                        {t('library.sourceAll')}
                      </button>
                      <button
                        type="button"
                        id="source-filter-web"
                        className={sourceFilter === 'syosetu' ? 'active' : ''}
                        onClick={() => handleSourceFilterChange('syosetu')}
                      >
                        {t('library.sourceWeb')}
                      </button>
                      <button
                        type="button"
                        id="source-filter-bookmeter"
                        className={sourceFilter === 'bookmeter' ? 'active' : ''}
                        onClick={() => handleSourceFilterChange('bookmeter')}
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

                {isInitialLoading && totalLibraryItems === 0 ? (
                  <BookGridSkeleton />
                ) : totalDisplayed === 0 ? (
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
                          onClick={handleOpenAddModal}
                        >
                          <BookPlus size={15} />
                          {t('empty.addFirst')}
                        </button>
                        <button
                          type="button"
                          className="btn"
                          onClick={handleOpenBookmeterModal}
                        >
                          <BookMarked size={15} />
                          {t('empty.connectBookmeter')}
                        </button>
                        <button
                          type="button"
                          className="btn"
                          onClick={() => handleSelectFilter('discover')}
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
                    scrollContainerRef={libraryPaneRef}
                    onSelect={handleSelectNovel}
                    onSelectBookmeter={handleSelectBookmeter}
                    onToggleCheck={toggleCheck}
                  />
                ) : (
                  <Suspense fallback={<ViewSuspenseFallback />}>
                    <BookList
                      novels={filteredNovels}
                      bookmeterBooks={filteredBookmeterBooks}
                      coverMap={coverMap}
                      selectedCode={selectedCode}
                      selectedBookmeterId={selectedBookmeterId}
                      checkedCodes={checkedCodes}
                      scrollContainerRef={libraryPaneRef}
                      onSelect={handleSelectNovel}
                      onSelectBookmeter={handleSelectBookmeter}
                      onToggleCheck={toggleCheck}
                    />
                  </Suspense>
                )}
              </main>

              {selectedNovel && (
                <Suspense fallback={null}>
                  <BookDetailDrawer
                    novel={selectedNovel}
                    coverUrl={coverMap[selectedNovel.seriesCode]}
                    koboDevices={koboDevices}
                    isDownloading={isSelectedNovelDownloading}
                    onClose={() => setSelectedCode(null)}
                    onUpdateMeta={async (code, patch) => {
                      const updated = await api.updateNovelMeta(code, patch);
                      applyNovelUpdate(updated);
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
                        if (res.novel) applyNovelUpdate(res.novel);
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
                        applyNovelUpdate(updated);
                        pushToast('success', t('toast.coverUpdated'), t('toast.coverRebuildHint'));
                      }
                    }}
                    onSetCoverDataUrl={async (code, dataUrl) => {
                      const updated = await api.setCoverFromDataUrl(code, dataUrl);
                      applyNovelUpdate(updated);
                      pushToast('success', t('toast.coverUpdated'));
                    }}
                    onSetCoverUrl={async (code, url) => {
                      try {
                        const updated = await api.setCoverFromUrl(code, url);
                        applyNovelUpdate(updated);
                        pushToast('success', t('toast.coverUpdated'));
                      } catch (err) {
                        pushToast('error', t('toast.downloadFailed'), err instanceof Error ? err.message : String(err));
                      }
                    }}
                    onRemoveCover={async (code) => {
                      const updated = await api.removeCover(code);
                      applyNovelUpdate(updated);
                      pushToast('info', t('toast.coverRemoved'));
                    }}
                    onRevealFile={(p) => api.revealInFolder(p)}
                    onOpenExternal={handleOpenExternal}
                    onOpenReader={(code, chIdx) =>
                      setReaderState({ seriesCode: code, chapterIndex: chIdx })
                    }
                    onClearCache={async (code) => {
                      try {
                        const updated = await api.clearNovelCache(code);
                        applyNovelUpdate(updated);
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
                      setNovels((prev) => prev.filter((n) => n.seriesCode !== code));
                      pushToast('info', t('toast.bookRemoved'));
                    }}
                  />
                </Suspense>
              )}

              {selectedBookmeterBook && (
                <Suspense fallback={null}>
                  <BookmeterDetailDrawer
                    book={selectedBookmeterBook}
                    isSignedIn={Boolean(bookmeterStatus?.isSignedIn)}
                    onClose={() => setSelectedBookmeterId(null)}
                    onUpdateShelf={handleSetBookmeterShelf}
                    onRemove={handleRemoveBookmeterBook}
                    onOpenExternal={handleOpenExternal}
                  />
                </Suspense>
              )}
            </div>
          </div>
        </div>

        <Suspense fallback={null}>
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
              onOpenExternal={handleOpenExternal}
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
                const prevDir = settings.libraryDir;
                const updated = await api.updateSettings(patch);
                setSettings(updated);
                if (patch.libraryDir && patch.libraryDir !== prevDir) {
                  await refreshLibrary();
                  await refreshBookmeter();
                }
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
              onOpenBookmeter={handleOpenBookmeterModal}
            />
          )}

          {readerState && readerNovel && (
            <ReaderModal
              novel={readerNovel}
              initialChapter={readerState.chapterIndex}
              onClose={() => setReaderState(null)}
              onLoadChapter={(c, idx) => api.getChapterContent(c, idx)}
              onMarkReadThrough={async (c, idx) => {
                const updated = await api.updateNovelMeta(c, { currentChapter: idx });
                applyNovelUpdate(updated);
                pushToast('success', t('toast.markedRead', { chapter: idx }));
              }}
            />
          )}
        </Suspense>

        <ToastContainer
          toasts={toasts}
          onDismissToast={(id) => setToasts((prev) => prev.filter((item) => item.id !== id))}
        />
      </div>
    </I18nProvider>
  );
};
