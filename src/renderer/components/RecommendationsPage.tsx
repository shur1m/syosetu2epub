import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Award,
  Bookmark,
  BookMarked,
  BookOpen,
  Check,
  CheckCircle2,
  Download,
  ExternalLink,
  Heart,
  Layers,
  Loader2,
  Plus,
  RotateCcw,
  Shuffle,
  Sparkles,
  TrendingUp,
  X,
} from 'lucide-react';
import {
  BookmeterBook,
  BookmeterSearchItem,
  BookmeterShelf,
  BookRecommendationCategory,
  BookRecommendationFeedResult,
  BookRecommendationItem,
  BookRecommendationRequest,
  DiscoverNovelItem,
  PersonalizedRecommendationResult,
  SyosetuRecommendationMode,
  SyosetuRecommendationRequest,
} from '../../shared/types';
import { useI18n } from '../i18n/I18nContext';
import { getGenreLabel, TranslationKey } from '../i18n/translations';

interface RecommendationsPageProps {
  isActive?: boolean;
  ownedCodes: Set<string>;
  bookmeterShelfById: Map<string, BookmeterShelf>;
  onLoadBookRecommendations: (
    req?: BookRecommendationRequest
  ) => Promise<BookRecommendationFeedResult>;
  onResolveBookmeterBook: (title: string, author?: string) => Promise<BookmeterSearchItem | null>;
  onSetBookmeterShelf: (
    book: BookmeterSearchItem | BookmeterBook,
    shelf: BookmeterShelf
  ) => Promise<void>;
  onLoadSyosetuRecommendations: (
    req?: SyosetuRecommendationRequest
  ) => Promise<PersonalizedRecommendationResult>;
  onQuickAddSyosetu: (item: DiscoverNovelItem, mode: 'metadata_only' | 'all') => Promise<void>;
  onOpenInLibrary: (seriesCode: string) => void;
  onOpenExternal: (url: string) => void;
}

type RecTab = 'books' | 'syosetu';

const DISMISSED_BOOKS_KEY = 'syosetu2epub:dismissedBookRecs';
const DISMISSED_SYOSETU_KEY = 'syosetu2epub:dismissedSyosetuRecs';

function loadDismissedSet(key: string): Set<string> {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) return new Set(parsed.map(String));
  } catch {
    // ignore storage errors
  }
  return new Set();
}

function saveDismissedSet(key: string, set: Set<string>): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(Array.from(set).slice(-300)));
  } catch {
    // ignore storage errors
  }
}

const BOOK_CATEGORIES: Array<{ id: BookRecommendationCategory; labelKey: TranslationKey }> = [
  { id: 'mix', labelKey: 'recs.bookCat.mix' },
  { id: 'for_you', labelKey: 'recs.bookCat.forYou' },
  { id: 'awards', labelKey: 'recs.bookCat.awards' },
  { id: 'bestsellers', labelKey: 'recs.bookCat.bestsellers' },
  { id: 'trending_wish', labelKey: 'recs.bookCat.trendingWish' },
  { id: 'bunko', labelKey: 'recs.bookCat.bunko' },
  { id: 'light_novel', labelKey: 'recs.bookCat.lightNovel' },
  { id: 'mystery_sf', labelKey: 'recs.bookCat.mysterySf' },
];

const SYOSETU_MODES: Array<{ id: SyosetuRecommendationMode; labelKey: TranslationKey }> = [
  { id: 'mix', labelKey: 'recs.syosetuMode.mix' },
  { id: 'for_you', labelKey: 'recs.syosetuMode.forYou' },
  { id: 'completed_gems', labelKey: 'recs.syosetuMode.completedGems' },
  { id: 'rising', labelKey: 'recs.syosetuMode.rising' },
  { id: 'same_author', labelKey: 'recs.syosetuMode.sameAuthor' },
  { id: 'long_reads', labelKey: 'recs.syosetuMode.longReads' },
  { id: 'short_stories', labelKey: 'recs.syosetuMode.shortStories' },
];

export const RecommendationsPage: React.FC<RecommendationsPageProps> = ({
  isActive = true,
  ownedCodes,
  bookmeterShelfById,
  onLoadBookRecommendations,
  onResolveBookmeterBook,
  onSetBookmeterShelf,
  onLoadSyosetuRecommendations,
  onQuickAddSyosetu,
  onOpenInLibrary,
  onOpenExternal,
}) => {
  const { language, t } = useI18n();
  const [activeTab, setActiveTab] = useState<RecTab>('books');

  // Dismissed sets persisted in localStorage
  const [dismissedBooks, setDismissedBooks] = useState<Set<string>>(() =>
    loadDismissedSet(DISMISSED_BOOKS_KEY)
  );
  const [dismissedSyosetu, setDismissedSyosetu] = useState<Set<string>>(() =>
    loadDismissedSet(DISMISSED_SYOSETU_KEY)
  );

  // Normal Books state
  const [bookCategory, setBookCategory] = useState<BookRecommendationCategory>('mix');
  const [bookSeed, setBookSeed] = useState<number>(1);
  const [bookPage, setBookPage] = useState<number>(1);
  const [bookItems, setBookItems] = useState<BookRecommendationItem[]>([]);
  const [bookHasMore, setBookHasMore] = useState<boolean>(false);
  const [bookBasedOnAuthors, setBookBasedOnAuthors] = useState<string[]>([]);
  const [bookActiveSources, setBookActiveSources] = useState<string[]>([]);
  const [loadingBooks, setLoadingBooks] = useState<boolean>(false);
  const [loadingMoreBooks, setLoadingMoreBooks] = useState<boolean>(false);
  const [bookError, setBookError] = useState<string | null>(null);
  const [busyBookIds, setBusyBookIds] = useState<Set<string>>(new Set());
  const seenBookIdsRef = useRef<Set<string>>(new Set());

  // Syosetu state
  const [syosetuSite, setSyosetuSite] = useState<'ncode' | 'novel18'>('ncode');
  const [syosetuMode, setSyosetuMode] = useState<SyosetuRecommendationMode>('mix');
  const [syosetuSeed, setSyosetuSeed] = useState<number>(0);
  const [syosetuPage, setSyosetuPage] = useState<number>(1);
  const [syosetuItems, setSyosetuItems] = useState<DiscoverNovelItem[]>([]);
  const [syosetuHasMore, setSyosetuHasMore] = useState<boolean>(false);
  const [syosetuBasedOnTags, setSyosetuBasedOnTags] = useState<string[]>([]);
  const [syosetuBasedOnAuthors, setSyosetuBasedOnAuthors] = useState<string[]>([]);
  const [loadingSyosetu, setLoadingSyosetu] = useState<boolean>(false);
  const [loadingMoreSyosetu, setLoadingMoreSyosetu] = useState<boolean>(false);
  const [syosetuError, setSyosetuError] = useState<string | null>(null);
  const [busySeries, setBusySeries] = useState<Set<string>>(new Set());
  const [expandedCards, setExpandedCards] = useState<Set<string>>(new Set());
  const seenSyosetuCodesRef = useRef<Set<string>>(new Set());

  const sentinelRef = useRef<HTMLDivElement | null>(null);

  const fetchBooks = useCallback(
    async (opts: {
      category: BookRecommendationCategory;
      page: number;
      seed: number;
      append: boolean;
      excludeIds?: string[];
      dismissed?: Set<string>;
    }) => {
      if (opts.append) setLoadingMoreBooks(true);
      else setLoadingBooks(true);
      setBookError(null);

      try {
        const res = await onLoadBookRecommendations({
          category: opts.category,
          page: opts.page,
          limit: 12,
          seed: opts.seed,
          excludeIds: opts.excludeIds,
          dismissedIds: Array.from(opts.dismissed ?? dismissedBooks),
        });

        setBookBasedOnAuthors(res.basedOnAuthors);
        setBookHasMore(res.hasMore);
        setBookPage(res.page);

        if (opts.append) {
          setBookItems((prev) => {
            const existing = new Set(prev.map((i) => i.id));
            const merged = [...prev, ...res.items.filter((i) => !existing.has(i.id))];
            setBookActiveSources(Array.from(new Set(merged.map((i) => i.sourceLabel))));
            return merged;
          });
        } else {
          setBookItems(res.items);
          setBookActiveSources(res.activeSources);
        }

        for (const item of res.items) {
          seenBookIdsRef.current.add(item.id);
        }
      } catch (err) {
        setBookError(err instanceof Error ? err.message : String(err));
      } finally {
        setLoadingBooks(false);
        setLoadingMoreBooks(false);
      }
    },
    [onLoadBookRecommendations, dismissedBooks]
  );

  const fetchSyosetu = useCallback(
    async (opts: {
      site: 'ncode' | 'novel18';
      mode: SyosetuRecommendationMode;
      page: number;
      seed: number;
      append: boolean;
      excludeCodes?: string[];
      dismissed?: Set<string>;
    }) => {
      if (opts.append) setLoadingMoreSyosetu(true);
      else setLoadingSyosetu(true);
      setSyosetuError(null);

      try {
        const res = await onLoadSyosetuRecommendations({
          site: opts.site,
          mode: opts.mode,
          page: opts.page,
          limit: 12,
          seed: opts.seed,
          excludeCodes: opts.excludeCodes,
          dismissedCodes: Array.from(opts.dismissed ?? dismissedSyosetu),
        });

        setSyosetuBasedOnTags(res.basedOnTags || []);
        setSyosetuBasedOnAuthors(res.basedOnAuthors || []);
        setSyosetuHasMore(Boolean(res.hasMore));
        setSyosetuPage(res.page || opts.page);

        if (opts.append) {
          setSyosetuItems((prev) => {
            const existing = new Set(prev.map((i) => i.seriesCode));
            return [...prev, ...res.items.filter((i) => !existing.has(i.seriesCode))];
          });
        } else {
          setSyosetuItems(res.items);
        }

        for (const item of res.items) {
          seenSyosetuCodesRef.current.add(item.seriesCode);
        }
      } catch (err) {
        setSyosetuError(err instanceof Error ? err.message : String(err));
      } finally {
        setLoadingSyosetu(false);
        setLoadingMoreSyosetu(false);
      }
    },
    [onLoadSyosetuRecommendations, dismissedSyosetu]
  );

  // Initial load for books tab
  useEffect(() => {
    fetchBooks({ category: bookCategory, page: 1, seed: bookSeed, append: false });
  }, []);

  // Lazy-load syosetu tab on first switch
  useEffect(() => {
    if (activeTab === 'syosetu' && syosetuItems.length === 0 && !loadingSyosetu && !syosetuError) {
      fetchSyosetu({
        site: syosetuSite,
        mode: syosetuMode,
        page: 1,
        seed: syosetuSeed,
        append: false,
      });
    }
  }, [activeTab]);

  // Infinite scroll observer (paused when view is hidden off-screen)
  useEffect(() => {
    const node = sentinelRef.current;
    if (!isActive || !node || typeof IntersectionObserver === 'undefined') return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries[0]?.isIntersecting) return;
        if (activeTab === 'books') {
          if (bookHasMore && !loadingBooks && !loadingMoreBooks) {
            fetchBooks({
              category: bookCategory,
              page: bookPage + 1,
              seed: bookSeed,
              append: true,
            });
          }
        } else {
          if (syosetuHasMore && !loadingSyosetu && !loadingMoreSyosetu) {
            fetchSyosetu({
              site: syosetuSite,
              mode: syosetuMode,
              page: syosetuPage + 1,
              seed: syosetuSeed,
              append: true,
              excludeCodes: syosetuItems.map((i) => i.seriesCode),
            });
          }
        }
      },
      { rootMargin: '220px' }
    );

    observer.observe(node);
    return () => observer.disconnect();
  }, [
    isActive,
    activeTab,
    bookCategory,
    bookHasMore,
    bookPage,
    bookSeed,
    loadingBooks,
    loadingMoreBooks,
    fetchBooks,
    syosetuSite,
    syosetuMode,
    syosetuHasMore,
    syosetuPage,
    syosetuSeed,
    syosetuItems,
    loadingSyosetu,
    loadingMoreSyosetu,
    fetchSyosetu,
  ]);

  const handleSelectBookCategory = (cat: BookRecommendationCategory) => {
    setBookCategory(cat);
    seenBookIdsRef.current.clear();
    fetchBooks({ category: cat, page: 1, seed: bookSeed, append: false });
  };

  const handleGenerateNewBooks = () => {
    const nextSeed = bookSeed + 1 + Math.floor(Math.random() * 5);
    setBookSeed(nextSeed);
    const exclude = Array.from(seenBookIdsRef.current);
    // Keep exclusion bounded so the user never hits a dead end
    const boundedExclude = exclude.length > 60 ? bookItems.map((i) => i.id) : exclude;
    if (exclude.length > 60) {
      seenBookIdsRef.current = new Set(boundedExclude);
    }
    fetchBooks({
      category: bookCategory,
      page: 1,
      seed: nextSeed,
      append: false,
      excludeIds: boundedExclude,
    });
  };

  const handleDismissBook = (id: string) => {
    const next = new Set(dismissedBooks);
    next.add(id);
    setDismissedBooks(next);
    saveDismissedSet(DISMISSED_BOOKS_KEY, next);
    setBookItems((prev) => prev.filter((item) => item.id !== id));
  };

  const handleResetDismissedBooks = () => {
    const empty = new Set<string>();
    setDismissedBooks(empty);
    saveDismissedSet(DISMISSED_BOOKS_KEY, empty);
    seenBookIdsRef.current.clear();
    fetchBooks({
      category: bookCategory,
      page: 1,
      seed: bookSeed,
      append: false,
      dismissed: empty,
    });
  };

  const handleSetBookShelf = async (item: BookRecommendationItem, shelf: BookmeterShelf) => {
    setBusyBookIds((prev) => new Set(prev).add(item.id));
    try {
      let target: BookmeterSearchItem;
      if (item.bookId) {
        target = {
          bookId: item.bookId,
          title: item.title,
          author: item.author,
          coverUrl: item.coverUrl,
          pageCount: item.pageCount,
          url: item.url,
          registrationsCount: item.registrationsCount,
          reviewsCount: item.reviewsCount,
          currentShelf: item.currentShelf,
        };
      } else {
        const resolved = await onResolveBookmeterBook(item.title, item.author);
        if (!resolved) {
          onOpenExternal(item.url);
          return;
        }
        target = resolved;
        setBookItems((prev) =>
          prev.map((b) =>
            b.id === item.id
              ? {
                  ...b,
                  bookId: resolved.bookId,
                  coverUrl: b.coverUrl || resolved.coverUrl,
                  url: resolved.url,
                  pageCount: b.pageCount || resolved.pageCount,
                  registrationsCount: b.registrationsCount ?? resolved.registrationsCount,
                  reviewsCount: b.reviewsCount ?? resolved.reviewsCount,
                }
              : b
          )
        );
      }
      await onSetBookmeterShelf(target, shelf);
    } finally {
      setBusyBookIds((prev) => {
        const next = new Set(prev);
        next.delete(item.id);
        return next;
      });
    }
  };

  const handleSelectSyosetuMode = (mode: SyosetuRecommendationMode) => {
    setSyosetuMode(mode);
    seenSyosetuCodesRef.current.clear();
    fetchSyosetu({
      site: syosetuSite,
      mode,
      page: 1,
      seed: syosetuSeed,
      append: false,
    });
  };

  const handleSelectSyosetuSite = (site: 'ncode' | 'novel18') => {
    setSyosetuSite(site);
    seenSyosetuCodesRef.current.clear();
    fetchSyosetu({
      site,
      mode: syosetuMode,
      page: 1,
      seed: syosetuSeed,
      append: false,
    });
  };

  const handleGenerateNewSyosetu = () => {
    const nextSeed = syosetuSeed + 1 + Math.floor(Math.random() * 4);
    setSyosetuSeed(nextSeed);
    const exclude = Array.from(seenSyosetuCodesRef.current);
    const boundedExclude = exclude.length > 60 ? syosetuItems.map((i) => i.seriesCode) : exclude;
    if (exclude.length > 60) {
      seenSyosetuCodesRef.current = new Set(boundedExclude);
    }
    fetchSyosetu({
      site: syosetuSite,
      mode: syosetuMode,
      page: 1,
      seed: nextSeed,
      append: false,
      excludeCodes: boundedExclude,
    });
  };

  const handleDismissSyosetu = (seriesCode: string) => {
    const next = new Set(dismissedSyosetu);
    next.add(seriesCode);
    setDismissedSyosetu(next);
    saveDismissedSet(DISMISSED_SYOSETU_KEY, next);
    setSyosetuItems((prev) => prev.filter((item) => item.seriesCode !== seriesCode));
  };

  const handleResetDismissedSyosetu = () => {
    const empty = new Set<string>();
    setDismissedSyosetu(empty);
    saveDismissedSet(DISMISSED_SYOSETU_KEY, empty);
    seenSyosetuCodesRef.current.clear();
    fetchSyosetu({
      site: syosetuSite,
      mode: syosetuMode,
      page: 1,
      seed: syosetuSeed,
      append: false,
      dismissed: empty,
    });
  };

  const handleAddSyosetuAction = async (
    item: DiscoverNovelItem,
    mode: 'metadata_only' | 'all'
  ) => {
    setBusySeries((prev) => new Set(prev).add(item.seriesCode));
    try {
      await onQuickAddSyosetu(item, mode);
    } finally {
      setBusySeries((prev) => {
        const next = new Set(prev);
        next.delete(item.seriesCode);
        return next;
      });
    }
  };

  const formatCharCount = (chars: number) => {
    if (language === 'ja') {
      const man = Math.max(1, Math.round(chars / 10000));
      return t('discover.chars', { count: man.toLocaleString() });
    }
    const k = Math.max(1, Math.round(chars / 1000));
    return t('discover.chars', { count: k.toLocaleString() });
  };

  const formatCompactNumber = (num: number) => {
    if (num >= 1000000) return `${(num / 1000000).toFixed(1)}M`;
    if (num >= 1000) return `${(num / 1000).toFixed(1)}k`;
    return String(num);
  };

  const renderBookCard = (item: BookRecommendationItem) => {
    const activeShelf = (item.bookId ? bookmeterShelfById.get(item.bookId) : undefined) || item.currentShelf;
    const isBusy = busyBookIds.has(item.id);
    const isExpanded = expandedCards.has(item.id);
    const isAward =
      item.sourceId === 'hontai' ||
      item.sourceId === 'naoki' ||
      item.sourceId === 'akutagawa' ||
      item.sourceId === 'wiki_mystery' ||
      item.sourceId === 'wiki_sf' ||
      item.sourceId === 'wiki_ranobe' ||
      item.sourceId === 'wiki_literary';

    const shelfButtons: Array<{
      id: BookmeterShelf;
      label: string;
      icon: React.ReactNode;
    }> = [
      { id: 'reading', label: t('discover.bmShelfReading'), icon: <BookOpen size={11} /> },
      { id: 'read', label: t('discover.bmShelfRead'), icon: <CheckCircle2 size={11} /> },
      { id: 'stacked', label: t('discover.bmShelfStacked'), icon: <Layers size={11} /> },
      { id: 'wish', label: t('discover.bmShelfWish'), icon: <Heart size={11} /> },
    ];

    return (
      <article key={item.id} className="discover-card rec-card">
        <div className="row-between" style={{ alignItems: 'center', gap: 6 }}>
          <div className="row-gap" style={{ flexWrap: 'wrap', gap: 5, minWidth: 0 }}>
            {item.awardBadge ? (
              <span className={`badge ${isAward ? 'badge-soft-ochre' : 'badge-soft-indigo'}`}>
                {isAward && <Award size={10} />}
                {item.awardBadge}
              </span>
            ) : (
              <span className="badge badge-soft-neutral">{item.sourceLabel}</span>
            )}
          </div>
          <div className="row-gap" style={{ gap: 2, flexShrink: 0 }}>
            <button
              type="button"
              className="icon-btn"
              style={{ width: 24, height: 24 }}
              title={t('bm.openBook')}
              onClick={() => onOpenExternal(item.url)}
            >
              <ExternalLink size={12} />
            </button>
            <button
              type="button"
              className="icon-btn"
              style={{ width: 24, height: 24 }}
              title={t('recs.dismiss')}
              onClick={() => handleDismissBook(item.id)}
            >
              <X size={12} />
            </button>
          </div>
        </div>

        <div className="row-gap" style={{ alignItems: 'flex-start', gap: 12 }}>
          <div className="bm-discover-thumb">
            {item.coverUrl ? (
              <img src={item.coverUrl} alt={item.title} />
            ) : (
              <div className="bm-discover-thumb-fallback">{item.title.slice(0, 2)}</div>
            )}
          </div>
          <div style={{ minWidth: 0, flex: 1 }}>
            <h3 className="discover-card-title">{item.title}</h3>
            <div className="muted" style={{ fontSize: 12, marginTop: 2 }}>
              {item.author}
              {item.publisher ? ` · ${item.publisher}` : ''}
            </div>
            {item.reason && (
              <div className="rec-reason-line">
                <Sparkles size={11} />
                <span>{item.reason}</span>
              </div>
            )}
            <div className="discover-stats" style={{ marginTop: 6 }}>
              {item.pageCount && <span>{t('bm.pages', { count: item.pageCount })}</span>}
              {item.registrationsCount !== undefined && item.registrationsCount > 0 && (
                <span>
                  {t('bm.registrations', { count: formatCompactNumber(item.registrationsCount) })}
                </span>
              )}
              {item.reviewsCount !== undefined && item.reviewsCount > 0 && (
                <span>
                  {t('bm.reviewsCount', { count: formatCompactNumber(item.reviewsCount) })}
                </span>
              )}
            </div>
          </div>
        </div>

        {item.synopsis && (
          <div
            className={`discover-card-synopsis ${isExpanded ? 'expanded' : ''}`}
            style={{ cursor: 'pointer' }}
            onClick={() =>
              setExpandedCards((prev) => {
                const next = new Set(prev);
                if (next.has(item.id)) next.delete(item.id);
                else next.add(item.id);
                return next;
              })
            }
          >
            {item.synopsis}
          </div>
        )}

        <div className="discover-card-footer" style={{ flexWrap: 'wrap', gap: 5 }}>
          {shelfButtons.map((sb) => (
            <button
              key={sb.id}
              type="button"
              className={`btn btn-xs ${activeShelf === sb.id ? 'btn-primary' : ''}`}
              style={{ flex: '1 1 auto' }}
              disabled={isBusy}
              onClick={() => handleSetBookShelf(item, sb.id)}
            >
              {isBusy && !item.bookId ? <Loader2 size={11} className="spin" /> : sb.icon}
              {sb.label}
            </button>
          ))}
        </div>
      </article>
    );
  };

  const renderSyosetuCard = (item: DiscoverNovelItem) => {
    const isOwned = ownedCodes.has(item.seriesCode) || item.alreadyInLibrary;
    const isBusy = busySeries.has(item.seriesCode);
    const isExpanded = expandedCards.has(item.seriesCode);
    const genreName = getGenreLabel(item.genreCode, language, item.sourceSite);

    return (
      <article key={item.seriesCode} className="discover-card rec-card">
        <div className="row-between" style={{ alignItems: 'center', gap: 6 }}>
          <div className="row-gap" style={{ flexWrap: 'wrap', gap: 5, minWidth: 0 }}>
            {item.reason && (
              <span className="badge badge-soft-ochre">
                <Sparkles size={10} />
                {item.reason}
              </span>
            )}
          </div>
          <div className="row-gap" style={{ gap: 2, flexShrink: 0 }}>
            <button
              type="button"
              className="icon-btn"
              style={{ width: 24, height: 24 }}
              title={t('drawer.openSyosetu')}
              onClick={() => onOpenExternal(item.url)}
            >
              <ExternalLink size={12} />
            </button>
            <button
              type="button"
              className="icon-btn"
              style={{ width: 24, height: 24 }}
              title={t('recs.dismiss')}
              onClick={() => handleDismissSyosetu(item.seriesCode)}
            >
              <X size={12} />
            </button>
          </div>
        </div>

        <div>
          <h3 className="discover-card-title">{item.title}</h3>
          <div className="muted" style={{ fontSize: 12, marginTop: 2 }}>
            {item.author} · <span className="mono">{item.seriesCode}</span>
          </div>
        </div>

        <div className="row-gap" style={{ flexWrap: 'wrap', gap: 5 }}>
          <span className="badge badge-soft-indigo">{genreName}</span>
          {item.publicationStatus === 'completed' && (
            <span className="badge badge-soft-matcha">{t('pub.completed')}</span>
          )}
          {item.publicationStatus === 'ongoing' && (
            <span className="badge badge-soft-neutral">{t('pub.ongoing')}</span>
          )}
          {item.isShortStory && (
            <span className="badge badge-soft-ochre">{t('pub.short_story')}</span>
          )}
          {isOwned && (
            <span className="badge badge-soft-matcha">
              <Check size={10} />
              {t('discover.inLibrary')}
            </span>
          )}
        </div>

        <div className="discover-stats">
          <span>
            <BookOpen size={11} style={{ verticalAlign: '-1px', marginRight: 3 }} />
            {t('discover.chapters', { count: item.totalChapters })}
          </span>
          <span>{formatCharCount(item.charCount)}</span>
          <span>
            <Bookmark size={11} style={{ verticalAlign: '-1px', marginRight: 2 }} />
            {t('discover.bookmarks', { count: formatCompactNumber(item.bookmarks) })}
          </span>
          <span>
            <TrendingUp size={11} style={{ verticalAlign: '-1px', marginRight: 2 }} />
            {t('discover.points', { count: formatCompactNumber(item.globalPoints) })}
          </span>
        </div>

        {item.synopsis && (
          <div
            className={`discover-card-synopsis ${isExpanded ? 'expanded' : ''}`}
            style={{ cursor: 'pointer' }}
            onClick={() =>
              setExpandedCards((prev) => {
                const next = new Set(prev);
                if (next.has(item.seriesCode)) next.delete(item.seriesCode);
                else next.add(item.seriesCode);
                return next;
              })
            }
          >
            {item.synopsis}
          </div>
        )}

        {item.tags.length > 0 && (
          <div className="chip-wrap" style={{ gap: 4 }}>
            {item.tags.slice(0, 5).map((tag) => (
              <span key={tag} className="discover-tag-btn" style={{ cursor: 'default' }}>
                #{tag}
              </span>
            ))}
          </div>
        )}

        <div className="discover-card-footer">
          {isOwned ? (
            <button
              type="button"
              className="btn btn-xs"
              style={{ width: '100%' }}
              onClick={() => onOpenInLibrary(item.seriesCode)}
            >
              <Check size={12} />
              {t('discover.openInLibrary')}
            </button>
          ) : (
            <>
              <button
                type="button"
                className="btn btn-xs"
                style={{ flex: 1 }}
                disabled={isBusy}
                onClick={() => handleAddSyosetuAction(item, 'metadata_only')}
              >
                <Plus size={12} />
                {t('discover.trackOnly')}
              </button>
              <button
                type="button"
                className="btn btn-xs btn-primary"
                style={{ flex: 1 }}
                disabled={isBusy}
                onClick={() => handleAddSyosetuAction(item, 'all')}
              >
                {isBusy ? <Loader2 size={12} className="spin" /> : <Download size={12} />}
                {t('discover.downloadNow')}
              </button>
            </>
          )}
        </div>
      </article>
    );
  };

  return (
    <main className="discover-pane" id="recommendations-page">
      <div className="library-header" style={{ marginBottom: 0, flexWrap: 'wrap' }}>
        <div>
          <h1 className="library-heading" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Sparkles size={22} color="var(--accent-ochre)" />
            {t('recs.title')}
          </h1>
          <div className="library-subtitle">{t('recs.subtitle')}</div>
        </div>

        <div className="segmented" role="tablist" aria-label={t('recs.title')}>
          <button
            type="button"
            id="recs-tab-books"
            role="tab"
            aria-selected={activeTab === 'books'}
            className={activeTab === 'books' ? 'active' : ''}
            onClick={() => setActiveTab('books')}
          >
            <BookMarked size={13} style={{ marginRight: 5, verticalAlign: '-2px' }} />
            {t('recs.tabBooks')}
          </button>
          <button
            type="button"
            id="recs-tab-syosetu"
            role="tab"
            aria-selected={activeTab === 'syosetu'}
            className={activeTab === 'syosetu' ? 'active' : ''}
            onClick={() => setActiveTab('syosetu')}
          >
            <BookOpen size={13} style={{ marginRight: 5, verticalAlign: '-2px' }} />
            {t('recs.tabSyosetu')}
          </button>
        </div>
      </div>

      {activeTab === 'books' ? (
        <>
          <section className="discover-filter-card">
            <div className="row-between" style={{ flexWrap: 'wrap', gap: 10 }}>
              <div style={{ minWidth: 0 }}>
                <div style={{ fontWeight: 700, fontSize: 15, display: 'flex', alignItems: 'center', gap: 7 }}>
                  <Award size={16} color="var(--accent-matcha)" />
                  {t('recs.booksPanelTitle')}
                </div>
                <div className="muted" style={{ fontSize: 12, marginTop: 2 }}>
                  {bookBasedOnAuthors.length > 0
                    ? t('recs.booksBasedOn', { authors: bookBasedOnAuthors.join(' / ') })
                    : t('recs.booksFallback')}
                </div>
              </div>

              <div className="row-gap" style={{ flexWrap: 'wrap' }}>
                {dismissedBooks.size > 0 && (
                  <button
                    type="button"
                    className="btn btn-xs btn-ghost"
                    onClick={handleResetDismissedBooks}
                  >
                    <RotateCcw size={12} />
                    {t('recs.resetDismissed', { count: dismissedBooks.size })}
                  </button>
                )}
                <button
                  type="button"
                  id="btn-generate-book-recs"
                  className="btn btn-sm btn-primary"
                  disabled={loadingBooks || loadingMoreBooks}
                  onClick={handleGenerateNewBooks}
                >
                  <Shuffle size={13} className={loadingBooks ? 'spin' : ''} />
                  {t('recs.generateNew')}
                </button>
              </div>
            </div>

            <div className="chip-wrap" role="group" aria-label={t('recs.booksPanelTitle')}>
              {BOOK_CATEGORIES.map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  id={`recs-book-cat-${cat.id}`}
                  className={`filter-chip ${bookCategory === cat.id ? 'active' : ''}`}
                  disabled={loadingBooks}
                  onClick={() => handleSelectBookCategory(cat.id)}
                >
                  {t(cat.labelKey)}
                </button>
              ))}
            </div>

            {bookActiveSources.length > 0 && (
              <div className="muted" style={{ fontSize: 11.5 }}>
                {t('recs.sourcesLabel')}: {bookActiveSources.join(' · ')}
              </div>
            )}
          </section>

          {bookError && (
            <div
              className="section-card"
              style={{ borderColor: 'var(--accent-vermilion)', color: 'var(--accent-vermilion)' }}
            >
              <strong>{t('discover.bmError')}</strong>
              <div style={{ fontSize: 13 }}>{bookError}</div>
            </div>
          )}

          {loadingBooks ? (
            <div className="empty-state" style={{ padding: '56px 20px' }}>
              <Loader2 size={28} className="spin" color="var(--accent-matcha)" />
              <p style={{ marginTop: 12 }}>{t('recs.loadingBooks')}</p>
            </div>
          ) : bookItems.length === 0 ? (
            <div className="empty-state" style={{ padding: '48px 20px' }}>
              <p>{t('recs.empty')}</p>
              <button
                type="button"
                className="btn btn-primary"
                style={{ marginTop: 10 }}
                onClick={handleGenerateNewBooks}
              >
                <Shuffle size={14} />
                {t('recs.generateNew')}
              </button>
            </div>
          ) : (
            <>
              <div className="discover-grid">{bookItems.map(renderBookCard)}</div>

              <div className="rec-load-more-bar" ref={sentinelRef}>
                {loadingMoreBooks ? (
                  <div className="row-gap muted">
                    <Loader2 size={15} className="spin" />
                    <span>{t('recs.loadingMore')}</span>
                  </div>
                ) : (
                  <div className="row-gap" style={{ flexWrap: 'wrap', justifyContent: 'center' }}>
                    {bookHasMore && (
                      <button
                        type="button"
                        id="btn-load-more-books"
                        className="btn"
                        onClick={() =>
                          fetchBooks({
                            category: bookCategory,
                            page: bookPage + 1,
                            seed: bookSeed,
                            append: true,
                          })
                        }
                      >
                        {t('recs.loadMore')}
                      </button>
                    )}
                    <button
                      type="button"
                      className="btn btn-primary"
                      onClick={handleGenerateNewBooks}
                    >
                      <Shuffle size={14} />
                      {t('recs.generateNew')}
                    </button>
                  </div>
                )}
              </div>
            </>
          )}
        </>
      ) : (
        <>
          <section className="discover-filter-card">
            <div className="row-between" style={{ flexWrap: 'wrap', gap: 10 }}>
              <div style={{ minWidth: 0 }}>
                <div style={{ fontWeight: 700, fontSize: 15, display: 'flex', alignItems: 'center', gap: 7 }}>
                  <Sparkles size={16} color="var(--accent-ochre)" />
                  {t('recs.syosetuPanelTitle')}
                </div>
                <div className="muted" style={{ fontSize: 12, marginTop: 2 }}>
                  {syosetuBasedOnTags.length > 0
                    ? t('recs.syosetuBasedOn', {
                        tags: syosetuBasedOnTags.join(' / '),
                        authors:
                          syosetuBasedOnAuthors.length > 0
                            ? ` · ${syosetuBasedOnAuthors.slice(0, 2).join(' / ')}`
                            : '',
                      })
                    : t('discover.forYouFallback')}
                </div>
              </div>

              <div className="row-gap" style={{ flexWrap: 'wrap' }}>
                <div className="segmented">
                  <button
                    type="button"
                    id="recs-syosetu-site-ncode"
                    className={syosetuSite === 'ncode' ? 'active' : ''}
                    disabled={loadingSyosetu}
                    onClick={() => handleSelectSyosetuSite('ncode')}
                  >
                    {t('discover.siteGeneral')}
                  </button>
                  <button
                    type="button"
                    id="recs-syosetu-site-novel18"
                    className={syosetuSite === 'novel18' ? 'active' : ''}
                    disabled={loadingSyosetu}
                    onClick={() => handleSelectSyosetuSite('novel18')}
                  >
                    {t('discover.siteR18')}
                  </button>
                </div>

                {dismissedSyosetu.size > 0 && (
                  <button
                    type="button"
                    className="btn btn-xs btn-ghost"
                    onClick={handleResetDismissedSyosetu}
                  >
                    <RotateCcw size={12} />
                    {t('recs.resetDismissed', { count: dismissedSyosetu.size })}
                  </button>
                )}

                <button
                  type="button"
                  id="btn-generate-syosetu-recs"
                  className="btn btn-sm btn-primary"
                  disabled={loadingSyosetu || loadingMoreSyosetu}
                  onClick={handleGenerateNewSyosetu}
                >
                  <Shuffle size={13} className={loadingSyosetu ? 'spin' : ''} />
                  {t('recs.generateNew')}
                </button>
              </div>
            </div>

            <div className="chip-wrap" role="group" aria-label={t('recs.syosetuPanelTitle')}>
              {SYOSETU_MODES.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  id={`recs-syosetu-mode-${m.id}`}
                  className={`filter-chip ${syosetuMode === m.id ? 'active' : ''}`}
                  disabled={loadingSyosetu}
                  onClick={() => handleSelectSyosetuMode(m.id)}
                >
                  {t(m.labelKey)}
                </button>
              ))}
            </div>
          </section>

          {syosetuError && (
            <div
              className="section-card"
              style={{ borderColor: 'var(--accent-vermilion)', color: 'var(--accent-vermilion)' }}
            >
              <strong>{t('discover.error')}</strong>
              <div style={{ fontSize: 13 }}>{syosetuError}</div>
            </div>
          )}

          {loadingSyosetu ? (
            <div className="empty-state" style={{ padding: '56px 20px' }}>
              <Loader2 size={28} className="spin" color="var(--accent-indigo)" />
              <p style={{ marginTop: 12 }}>{t('recs.loadingSyosetu')}</p>
            </div>
          ) : syosetuItems.length === 0 ? (
            <div className="empty-state" style={{ padding: '48px 20px' }}>
              <p>{t('recs.empty')}</p>
              <button
                type="button"
                className="btn btn-primary"
                style={{ marginTop: 10 }}
                onClick={handleGenerateNewSyosetu}
              >
                <Shuffle size={14} />
                {t('recs.generateNew')}
              </button>
            </div>
          ) : (
            <>
              <div className="discover-grid">{syosetuItems.map(renderSyosetuCard)}</div>

              <div className="rec-load-more-bar" ref={sentinelRef}>
                {loadingMoreSyosetu ? (
                  <div className="row-gap muted">
                    <Loader2 size={15} className="spin" />
                    <span>{t('recs.loadingMore')}</span>
                  </div>
                ) : (
                  <div className="row-gap" style={{ flexWrap: 'wrap', justifyContent: 'center' }}>
                    {syosetuHasMore && (
                      <button
                        type="button"
                        id="btn-load-more-syosetu"
                        className="btn"
                        onClick={() =>
                          fetchSyosetu({
                            site: syosetuSite,
                            mode: syosetuMode,
                            page: syosetuPage + 1,
                            seed: syosetuSeed,
                            append: true,
                            excludeCodes: syosetuItems.map((i) => i.seriesCode),
                          })
                        }
                      >
                        {t('recs.loadMore')}
                      </button>
                    )}
                    <button
                      type="button"
                      className="btn btn-primary"
                      onClick={handleGenerateNewSyosetu}
                    >
                      <Shuffle size={14} />
                      {t('recs.generateNew')}
                    </button>
                  </div>
                )}
              </div>
            </>
          )}
        </>
      )}
    </main>
  );
};
