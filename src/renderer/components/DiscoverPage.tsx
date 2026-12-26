import React, { useCallback, useEffect, useState } from 'react';
import {
  Bookmark,
  BookOpen,
  Check,
  ChevronLeft,
  ChevronRight,
  Compass,
  Download,
  ExternalLink,
  Loader2,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Sparkles,
  TrendingUp,
} from 'lucide-react';
import {
  DiscoverNovelItem,
  DiscoverNovelType,
  DiscoverOrder,
  DiscoverQuery,
  DiscoverSearchResult,
  PersonalizedRecommendationResult,
} from '../../shared/types';
import { useI18n } from '../i18n/I18nContext';
import {
  DISCOVER_ORDER_OPTIONS,
  getGenreLabel,
  NOVEL18_GENRES,
  POPULAR_TAG_PRESETS,
  SYOSETU_GENRES,
} from '../i18n/translations';

interface DiscoverPageProps {
  ownedCodes: Set<string>;
  onSearch: (query: DiscoverQuery) => Promise<DiscoverSearchResult>;
  onLoadRecommendations: () => Promise<PersonalizedRecommendationResult>;
  onQuickAdd: (item: DiscoverNovelItem, mode: 'metadata_only' | 'all') => Promise<void>;
  onOpenInLibrary: (seriesCode: string) => void;
  onOpenExternal: (url: string) => void;
}

type LengthPreset = 'any' | 'short' | 'medium' | 'long' | 'epic';

function lengthRangeFromPreset(preset: LengthPreset): { minLength?: number; maxLength?: number } {
  switch (preset) {
    case 'short':
      return { maxLength: 50000 };
    case 'medium':
      return { minLength: 50000, maxLength: 300000 };
    case 'long':
      return { minLength: 300000, maxLength: 1000000 };
    case 'epic':
      return { minLength: 1000000 };
    default:
      return {};
  }
}

export const DiscoverPage: React.FC<DiscoverPageProps> = ({
  ownedCodes,
  onSearch,
  onLoadRecommendations,
  onQuickAdd,
  onOpenInLibrary,
  onOpenExternal,
}) => {
  const { language, t } = useI18n();

  // Personalized recommendations state
  const [recs, setRecs] = useState<PersonalizedRecommendationResult | null>(null);
  const [loadingRecs, setLoadingRecs] = useState(false);

  // Search filters
  const [site, setSite] = useState<'ncode' | 'novel18'>('ncode');
  const [word, setWord] = useState('');
  const [notword, setNotword] = useState('');
  const [tagsOnly, setTagsOnly] = useState(false);
  const [selectedGenres, setSelectedGenres] = useState<number[]>([]);
  const [order, setOrder] = useState<DiscoverOrder>('weeklypoint');
  const [novelType, setNovelType] = useState<DiscoverNovelType>('');
  const [lengthPreset, setLengthPreset] = useState<LengthPreset>('any');
  const [isTensei, setIsTensei] = useState(false);
  const [isTenni, setIsTenni] = useState(false);
  const [excludeGore, setExcludeGore] = useState(false);
  const [page, setPage] = useState(1);

  const [results, setResults] = useState<DiscoverSearchResult | null>(null);
  const [loadingSearch, setLoadingSearch] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [busySeries, setBusySeries] = useState<Set<string>>(new Set());
  const [expandedCards, setExpandedCards] = useState<Set<string>>(new Set());

  const loadRecs = useCallback(async () => {
    setLoadingRecs(true);
    try {
      const data = await onLoadRecommendations();
      setRecs(data);
    } catch {
      // Keep UI usable even if recommendations fail
    } finally {
      setLoadingRecs(false);
    }
  }, [onLoadRecommendations]);

  const executeSearch = useCallback(
    async (override?: Partial<DiscoverQuery> & { page?: number }) => {
      setLoadingSearch(true);
      setSearchError(null);
      try {
        const lenRange = lengthRangeFromPreset(lengthPreset);
        const activeSite = override?.site ?? site;
        const activeGenres = override?.genres ?? selectedGenres;
        const query: DiscoverQuery = {
          site: activeSite,
          word: override?.word !== undefined ? override.word : word,
          notword: override?.notword !== undefined ? override.notword : notword,
          tagsOnly: override?.tagsOnly !== undefined ? override.tagsOnly : tagsOnly,
          genres: activeSite === 'ncode' ? activeGenres : undefined,
          nocGenres: activeSite === 'novel18' ? activeGenres : undefined,
          order: override?.order ?? order,
          novelType: override?.novelType !== undefined ? override.novelType : novelType,
          minLength: lenRange.minLength,
          maxLength: lenRange.maxLength,
          isTensei: override?.isTensei !== undefined ? override.isTensei : isTensei,
          isTenni: override?.isTenni !== undefined ? override.isTenni : isTenni,
          excludeGore: override?.excludeGore !== undefined ? override.excludeGore : excludeGore,
          page: override?.page ?? page,
          limit: 24,
        };
        const res = await onSearch(query);
        setResults(res);
      } catch (err) {
        setSearchError(err instanceof Error ? err.message : String(err));
      } finally {
        setLoadingSearch(false);
      }
    },
    [
      site,
      word,
      notword,
      tagsOnly,
      selectedGenres,
      order,
      novelType,
      lengthPreset,
      isTensei,
      isTenni,
      excludeGore,
      page,
      onSearch,
    ]
  );

  // Initial load
  useEffect(() => {
    loadRecs();
    executeSearch({ page: 1 });
  }, []);

  const toggleGenre = (code: number) => {
    const next = selectedGenres.includes(code)
      ? selectedGenres.filter((g) => g !== code)
      : [...selectedGenres, code];
    setSelectedGenres(next);
    setPage(1);
    executeSearch({ genres: next, page: 1 });
  };

  const applyQuickTag = (tag: string) => {
    const tokens = word
      .split(/[\s\u3000]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    const exists = tokens.includes(tag);
    const nextTokens = exists ? tokens.filter((t) => t !== tag) : [...tokens, tag];
    const nextWord = nextTokens.join(' ');
    setWord(nextWord);
    setPage(1);
    executeSearch({ word: nextWord, page: 1 });
  };

  const handleReset = () => {
    setWord('');
    setNotword('');
    setTagsOnly(false);
    setSelectedGenres([]);
    setOrder('weeklypoint');
    setNovelType('');
    setLengthPreset('any');
    setIsTensei(false);
    setIsTenni(false);
    setExcludeGore(false);
    setPage(1);
    executeSearch({
      word: '',
      notword: '',
      tagsOnly: false,
      genres: [],
      order: 'weeklypoint',
      novelType: '',
      isTensei: false,
      isTenni: false,
      excludeGore: false,
      page: 1,
    });
  };

  const handleAddAction = async (item: DiscoverNovelItem, mode: 'metadata_only' | 'all') => {
    setBusySeries((prev) => new Set(prev).add(item.seriesCode));
    try {
      await onQuickAdd(item, mode);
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

  const genreOptions = site === 'novel18' ? NOVEL18_GENRES : SYOSETU_GENRES;

  const renderCard = (item: DiscoverNovelItem, compact = false) => {
    const isOwned = ownedCodes.has(item.seriesCode) || item.alreadyInLibrary;
    const isBusy = busySeries.has(item.seriesCode);
    const isExpanded = expandedCards.has(item.seriesCode);
    const genreName = getGenreLabel(item.genreCode, language, item.sourceSite);

    return (
      <article key={item.seriesCode} className="discover-card">
        <div className="row-between" style={{ alignItems: 'flex-start', gap: 8 }}>
          <div style={{ minWidth: 0, flex: 1 }}>
            <h3 className="discover-card-title">{item.title}</h3>
            <div className="muted" style={{ fontSize: 12, marginTop: 2 }}>
              {item.author} · <span className="mono">{item.seriesCode}</span>
            </div>
          </div>
          <button
            type="button"
            className="icon-btn"
            style={{ width: 26, height: 26, flexShrink: 0 }}
            title={t('drawer.openSyosetu')}
            onClick={() => onOpenExternal(item.url)}
          >
            <ExternalLink size={13} />
          </button>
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
            onClick={() =>
              setExpandedCards((prev) => {
                const next = new Set(prev);
                if (next.has(item.seriesCode)) next.delete(item.seriesCode);
                else next.add(item.seriesCode);
                return next;
              })
            }
            style={{ cursor: 'pointer' }}
          >
            {item.synopsis}
          </div>
        )}

        {!compact && item.tags.length > 0 && (
          <div className="chip-wrap" style={{ gap: 4 }}>
            {item.tags.slice(0, 6).map((tag) => (
              <button
                key={tag}
                type="button"
                className="discover-tag-btn"
                onClick={() => applyQuickTag(tag)}
              >
                #{tag}
              </button>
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
                onClick={() => handleAddAction(item, 'metadata_only')}
              >
                <Plus size={12} />
                {t('discover.trackOnly')}
              </button>
              <button
                type="button"
                className="btn btn-xs btn-primary"
                style={{ flex: 1 }}
                disabled={isBusy}
                onClick={() => handleAddAction(item, 'all')}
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

  const totalPages = results ? Math.min(83, Math.max(1, Math.ceil(results.totalCount / results.limit))) : 1;

  return (
    <main className="discover-pane" id="discover-page">
      <div className="library-header" style={{ marginBottom: 0 }}>
        <div>
          <h1 className="library-heading" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Compass size={22} color="var(--accent-indigo)" />
            {t('discover.title')}
          </h1>
          <div className="library-subtitle">{t('discover.subtitle')}</div>
        </div>
      </div>

      {/* Personalized For You Recommendations */}
      <section className="discover-filter-card">
        <div className="row-between">
          <div>
            <div style={{ fontWeight: 700, fontSize: 15, display: 'flex', alignItems: 'center', gap: 7 }}>
              <Sparkles size={16} color="var(--accent-ochre)" />
              {t('discover.forYouTitle')}
            </div>
            <div className="muted" style={{ fontSize: 12, marginTop: 2 }}>
              {recs && recs.basedOnTags.length > 0
                ? t('discover.forYouBasedOn', { tags: recs.basedOnTags.join(' / ') })
                : t('discover.forYouFallback')}
            </div>
          </div>
          <button
            type="button"
            className="btn btn-xs"
            disabled={loadingRecs}
            onClick={loadRecs}
          >
            <RefreshCw size={12} className={loadingRecs ? 'spin' : ''} />
            {t('discover.refreshRecs')}
          </button>
        </div>

        {loadingRecs && !recs ? (
          <div className="row-gap muted" style={{ padding: '12px 0' }}>
            <Loader2 size={15} className="spin" />
            <span>{t('discover.loading')}</span>
          </div>
        ) : recs && recs.items.length > 0 ? (
          <div className="rec-strip">{recs.items.slice(0, 6).map((item) => renderCard(item, true))}</div>
        ) : null}
      </section>

      {/* Search, Genre, Popularity, Tag Filters */}
      <section className="discover-filter-card">
        <div className="row-between" style={{ flexWrap: 'wrap' }}>
          <div style={{ fontWeight: 700, fontSize: 15 }}>{t('discover.searchSection')}</div>
          <div className="segmented">
            <button
              type="button"
              className={site === 'ncode' ? 'active' : ''}
              onClick={() => {
                setSite('ncode');
                setSelectedGenres([]);
                setPage(1);
                executeSearch({ site: 'ncode', genres: [], page: 1 });
              }}
            >
              {t('discover.siteGeneral')}
            </button>
            <button
              type="button"
              className={site === 'novel18' ? 'active' : ''}
              onClick={() => {
                setSite('novel18');
                setSelectedGenres([]);
                setPage(1);
                executeSearch({ site: 'novel18', genres: [], page: 1 });
              }}
            >
              {t('discover.siteR18')}
            </button>
          </div>
        </div>

        {/* Keyword + Exclude + Search button */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            setPage(1);
            executeSearch({ page: 1 });
          }}
          style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}
        >
          <div style={{ position: 'relative', flex: '2 1 240px' }}>
            <Search
              size={14}
              style={{
                position: 'absolute',
                left: 11,
                top: '50%',
                transform: 'translateY(-50%)',
                color: 'var(--ink-muted)',
                pointerEvents: 'none',
              }}
            />
            <input
              id="discover-keyword-input"
              type="text"
              className="input"
              style={{ paddingLeft: 32, height: 34 }}
              placeholder={t('discover.keywordPlaceholder')}
              value={word}
              onChange={(e) => setWord(e.target.value)}
            />
          </div>

          <input
            id="discover-exclude-input"
            type="text"
            className="input"
            style={{ flex: '1 1 180px', height: 34 }}
            placeholder={t('discover.excludePlaceholder')}
            value={notword}
            onChange={(e) => setNotword(e.target.value)}
          />

          <label className="row-gap" style={{ fontSize: 12.5, gap: 5, cursor: 'pointer' }}>
            <input
              type="checkbox"
              checked={tagsOnly}
              onChange={(e) => setTagsOnly(e.target.checked)}
            />
            {t('discover.tagsOnly')}
          </label>

          <button
            type="submit"
            id="btn-discover-search"
            className="btn btn-primary"
            disabled={loadingSearch}
          >
            {loadingSearch ? <Loader2 size={14} className="spin" /> : <Search size={14} />}
            {t('discover.searchBtn')}
          </button>

          <button type="button" className="btn" onClick={handleReset}>
            <RotateCcw size={13} />
            {t('discover.resetFilters')}
          </button>
        </form>

        {/* Ranking, Series Type, Length dropdowns + Content flags */}
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center' }}>
          <select
            id="discover-order-select"
            className="select-compact"
            value={order}
            aria-label={t('discover.sortLabel')}
            onChange={(e) => {
              const nextOrder = e.target.value as DiscoverOrder;
              setOrder(nextOrder);
              setPage(1);
              executeSearch({ order: nextOrder, page: 1 });
            }}
          >
            {DISCOVER_ORDER_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {language === 'ja' ? opt.ja : opt.en}
              </option>
            ))}
          </select>

          <select
            id="discover-type-select"
            className="select-compact"
            value={novelType}
            aria-label={t('discover.typeLabel')}
            onChange={(e) => {
              const nextType = e.target.value as DiscoverNovelType;
              setNovelType(nextType);
              setPage(1);
              executeSearch({ novelType: nextType, page: 1 });
            }}
          >
            <option value="">{t('discover.typeAll')}</option>
            <option value="er">{t('discover.typeCompleted')}</option>
            <option value="r">{t('discover.typeOngoing')}</option>
            <option value="t">{t('discover.typeShort')}</option>
            <option value="re">{t('discover.typeSerials')}</option>
          </select>

          <select
            id="discover-length-select"
            className="select-compact"
            value={lengthPreset}
            aria-label={t('discover.lengthLabel')}
            onChange={(e) => {
              const nextLen = e.target.value as LengthPreset;
              setLengthPreset(nextLen);
              setPage(1);
              const range = lengthRangeFromPreset(nextLen);
              executeSearch({ ...range, page: 1 });
            }}
          >
            <option value="any">{t('discover.lengthAny')}</option>
            <option value="short">{t('discover.lengthShort')}</option>
            <option value="medium">{t('discover.lengthMedium')}</option>
            <option value="long">{t('discover.lengthLong')}</option>
            <option value="epic">{t('discover.lengthEpic')}</option>
          </select>

          <label className="row-gap" style={{ fontSize: 12.5, gap: 5, cursor: 'pointer' }}>
            <input
              type="checkbox"
              checked={isTensei}
              onChange={(e) => {
                setIsTensei(e.target.checked);
                setPage(1);
                executeSearch({ isTensei: e.target.checked, page: 1 });
              }}
            />
            {t('discover.flagTensei')}
          </label>

          <label className="row-gap" style={{ fontSize: 12.5, gap: 5, cursor: 'pointer' }}>
            <input
              type="checkbox"
              checked={isTenni}
              onChange={(e) => {
                setIsTenni(e.target.checked);
                setPage(1);
                executeSearch({ isTenni: e.target.checked, page: 1 });
              }}
            />
            {t('discover.flagTenni')}
          </label>

          <label className="row-gap" style={{ fontSize: 12.5, gap: 5, cursor: 'pointer' }}>
            <input
              type="checkbox"
              checked={excludeGore}
              onChange={(e) => {
                setExcludeGore(e.target.checked);
                setPage(1);
                executeSearch({ excludeGore: e.target.checked, page: 1 });
              }}
            />
            {t('discover.flagNoGore')}
          </label>
        </div>

        {/* Genre Chips */}
        <div>
          <div className="muted" style={{ fontSize: 11.5, fontWeight: 600, marginBottom: 6 }}>
            {t('discover.genresLabel')}
          </div>
          <div className="chip-wrap">
            <button
              type="button"
              className={`filter-chip ${selectedGenres.length === 0 ? 'active' : ''}`}
              onClick={() => {
                setSelectedGenres([]);
                setPage(1);
                executeSearch({ genres: [], page: 1 });
              }}
            >
              {t('discover.allGenres')}
            </button>
            {genreOptions.map((g) => (
              <button
                key={g.code}
                type="button"
                className={`filter-chip ${selectedGenres.includes(g.code) ? 'active' : ''}`}
                onClick={() => toggleGenre(g.code)}
              >
                {language === 'ja' ? g.ja : g.en}
              </button>
            ))}
          </div>
        </div>

        {/* Quick Tag Presets */}
        <div>
          <div className="muted" style={{ fontSize: 11.5, fontWeight: 600, marginBottom: 6 }}>
            {t('discover.popularTags')}
          </div>
          <div className="chip-wrap">
            {POPULAR_TAG_PRESETS.map((preset) => {
              const active = word.split(/[\s\u3000]+/).includes(preset.tag);
              return (
                <button
                  key={preset.tag}
                  type="button"
                  className={`filter-chip ${active ? 'active' : ''}`}
                  onClick={() => applyQuickTag(preset.tag)}
                >
                  #{language === 'ja' ? preset.ja : preset.en}
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* Results Header & Grid */}
      <div className="row-between">
        <div className="muted" style={{ fontSize: 13 }}>
          {results ? t('discover.resultsCount', { count: results.totalCount.toLocaleString() }) : ''}
        </div>
        {results && results.totalCount > results.limit && (
          <div className="row-gap">
            <button
              type="button"
              className="btn btn-xs"
              disabled={page <= 1 || loadingSearch}
              onClick={() => {
                const prev = Math.max(1, page - 1);
                setPage(prev);
                executeSearch({ page: prev });
              }}
            >
              <ChevronLeft size={13} />
              {t('discover.prevPage')}
            </button>
            <span className="muted" style={{ fontSize: 12 }}>
              {t('discover.pageOf', { page })} / {totalPages}
            </span>
            <button
              type="button"
              className="btn btn-xs"
              disabled={page >= totalPages || loadingSearch}
              onClick={() => {
                const next = page + 1;
                setPage(next);
                executeSearch({ page: next });
              }}
            >
              {t('discover.nextPage')}
              <ChevronRight size={13} />
            </button>
          </div>
        )}
      </div>

      {searchError ? (
        <div
          className="section-card"
          style={{ borderColor: 'var(--accent-vermilion)', color: 'var(--accent-vermilion)' }}
        >
          <strong>{t('discover.error')}</strong>
          <div style={{ fontSize: 13 }}>{searchError}</div>
        </div>
      ) : loadingSearch ? (
        <div className="empty-state" style={{ padding: '48px 20px' }}>
          <Loader2 size={26} className="spin" color="var(--accent-indigo)" />
          <p style={{ marginTop: 12 }}>{t('discover.loading')}</p>
        </div>
      ) : results && results.items.length === 0 ? (
        <div className="empty-state" style={{ padding: '48px 20px' }}>
          <p>{t('discover.noResults')}</p>
        </div>
      ) : results ? (
        <div className="discover-grid">{results.items.map((item) => renderCard(item, false))}</div>
      ) : null}
    </main>
  );
};
