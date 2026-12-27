import React from 'react';
import {
  Activity,
  ArrowUpFromLine,
  BookOpen,
  BookMarked,
  CheckCircle2,
  DownloadCloud,
  FolderHeart,
  Heart,
  Layers,
  Library,
  Loader2,
  PauseCircle,
  RefreshCw,
  Search,
  Settings,
  Sparkles,
  Tablet,
} from 'lucide-react';
import { BookmeterAccountStatus, BookmeterBook, KoboDevice, NovelRecord } from '../../shared/types';
import { useI18n } from '../i18n/I18nContext';
import { getNovelCanonicalShelf, hasNewChaptersUpdate } from '../utils/shelfMapping';

export type NavFilter =
  | 'all'
  | 'reading'
  | 'completed'
  | 'stacked'
  | 'wish'
  | 'on_hold'
  | 'updates'
  | 'on_kobo'
  | 'activity'
  | 'recommendations'
  | 'discover'
  | `shelf:${string}`;

interface SidebarProps {
  novels: NovelRecord[];
  bookmeterBooks: BookmeterBook[];
  bookmeterStatus: BookmeterAccountStatus | null;
  activeFilter: NavFilter;
  onSelectFilter: (filter: NavFilter) => void;
  activeActivityCount: number;
  koboDevices: KoboDevice[];
  onOpenKobo: () => void;
  onQuickSyncKoboProgress: (mountPath: string) => void;
  isSyncingKobo: boolean;
  onQuickEjectKobo: (mountPath: string) => void;
  onOpenBookmeter: () => void;
  onQuickSyncBookmeter: () => void;
  isSyncingBookmeter: boolean;
  onOpenSettings: () => void;
  isMac: boolean;
}

function formatBytesAmount(bytes?: number): string {
  if (!bytes || bytes <= 0) return '';
  const gb = bytes / (1024 * 1024 * 1024);
  if (gb >= 1) return `${gb.toFixed(1)} GB`;
  const mb = bytes / (1024 * 1024);
  return `${Math.round(mb)} MB`;
}

export const Sidebar: React.FC<SidebarProps> = React.memo(function Sidebar({
  novels,
  bookmeterBooks,
  bookmeterStatus,
  activeFilter,
  onSelectFilter,
  activeActivityCount,
  koboDevices,
  onOpenKobo,
  onQuickSyncKoboProgress,
  isSyncingKobo,
  onQuickEjectKobo,
  onOpenBookmeter,
  onQuickSyncBookmeter,
  isSyncingBookmeter,
  onOpenSettings,
  isMac,
}) {
  const { t } = useI18n();

  const { counts, shelves } = React.useMemo(() => {
    const novelShelfCounts = {
      reading: 0,
      read: 0,
      stacked: 0,
      wish: 0,
    };
    let onHold = 0;
    let updates = 0;
    let onKobo = 0;
    const shelfMap = new Map<string, number>();

    for (let i = 0; i < novels.length; i++) {
      const n = novels[i];
      const shelf = getNovelCanonicalShelf(n);
      if (shelf) novelShelfCounts[shelf]++;
      if (n.readingStatus === 'on_hold' || n.readingStatus === 'dropped') onHold++;
      if (hasNewChaptersUpdate(n)) updates++;
      if (n.koboSync?.filePath) onKobo++;
      for (let j = 0; j < n.shelves.length; j++) {
        const s = n.shelves[j];
        shelfMap.set(s, (shelfMap.get(s) || 0) + 1);
      }
    }

    const bmShelfCounts = {
      reading: 0,
      read: 0,
      stacked: 0,
      wish: 0,
    };
    for (let i = 0; i < bookmeterBooks.length; i++) {
      const s = bookmeterBooks[i].shelf;
      if (s in bmShelfCounts) bmShelfCounts[s]++;
    }

    return {
      counts: {
        all: novels.length + bookmeterBooks.length,
        reading: novelShelfCounts.reading + bmShelfCounts.reading,
        completed: novelShelfCounts.read + bmShelfCounts.read,
        stacked: novelShelfCounts.stacked + bmShelfCounts.stacked,
        wish: novelShelfCounts.wish + bmShelfCounts.wish,
        on_hold: onHold,
        updates,
        on_kobo: onKobo,
      },
      shelves: Array.from(shelfMap.entries()).sort((a, b) => a[0].localeCompare(b[0])),
    };
  }, [novels, bookmeterBooks]);

  const primaryKobo = koboDevices[0];
  const freeAmt = formatBytesAmount(primaryKobo?.freeBytes);
  const bmConnected = Boolean(bookmeterStatus?.userId || bookmeterStatus?.isSignedIn);

  return (
    <aside className="sidebar" aria-label={t('nav.section.library')}>
      <div className={`sidebar-drag-header ${isMac ? 'is-mac' : ''}`}>
        <div className="brand-mark" aria-hidden="true">
          書
        </div>
        <div>
          <div className="brand-title">Syosetu2EPUB</div>
          <div className="brand-sub">{t('app.subtitle')}</div>
        </div>
      </div>

      <div className="sidebar-scroll">
        <div>
          <div className="nav-section-label">{t('nav.section.discover')}</div>
          <div className="nav-list">
            <button
              type="button"
              id="nav-recommendations"
              className={`nav-item ${activeFilter === 'recommendations' ? 'active' : ''}`}
              onClick={() => onSelectFilter('recommendations')}
            >
              <Sparkles size={16} />
              <span>{t('nav.recommendations')}</span>
            </button>
            <button
              type="button"
              id="nav-discover"
              className={`nav-item ${activeFilter === 'discover' ? 'active' : ''}`}
              onClick={() => onSelectFilter('discover')}
            >
              <Search size={16} />
              <span>{t('nav.discover')}</span>
            </button>
          </div>
        </div>

        <div>
          <div className="nav-section-label">{t('nav.section.library')}</div>
          <div className="nav-list">
            <button
              type="button"
              id="nav-all"
              className={`nav-item ${activeFilter === 'all' ? 'active' : ''}`}
              onClick={() => onSelectFilter('all')}
            >
              <Library size={16} />
              <span>{t('nav.all')}</span>
              <span className="nav-count">{counts.all}</span>
            </button>

            <button
              type="button"
              id="nav-reading"
              className={`nav-item ${activeFilter === 'reading' ? 'active' : ''}`}
              onClick={() => onSelectFilter('reading')}
            >
              <BookOpen size={16} />
              <span>{t('nav.reading')}</span>
              <span className="nav-count">{counts.reading}</span>
            </button>

            <button
              type="button"
              id="nav-completed"
              className={`nav-item ${activeFilter === 'completed' ? 'active' : ''}`}
              onClick={() => onSelectFilter('completed')}
            >
              <CheckCircle2 size={16} />
              <span>{t('nav.completed')}</span>
              <span className="nav-count">{counts.completed}</span>
            </button>

            <button
              type="button"
              id="nav-stacked"
              className={`nav-item ${activeFilter === 'stacked' ? 'active' : ''}`}
              onClick={() => onSelectFilter('stacked')}
            >
              <Layers size={16} />
              <span>{t('nav.stacked')}</span>
              <span className="nav-count">{counts.stacked}</span>
            </button>

            <button
              type="button"
              id="nav-wish"
              className={`nav-item ${activeFilter === 'wish' ? 'active' : ''}`}
              onClick={() => onSelectFilter('wish')}
            >
              <Heart size={16} />
              <span>{t('nav.wish')}</span>
              <span className="nav-count">{counts.wish}</span>
            </button>

            <button
              type="button"
              id="nav-on-hold"
              className={`nav-item ${activeFilter === 'on_hold' ? 'active' : ''}`}
              onClick={() => onSelectFilter('on_hold')}
            >
              <PauseCircle size={16} />
              <span>{t('nav.onHold')}</span>
              <span className="nav-count">{counts.on_hold}</span>
            </button>
          </div>
        </div>

        <div>
          <div className="nav-section-label">{t('nav.section.sync')}</div>
          <div className="nav-list">
            <button
              type="button"
              id="nav-activity"
              className={`nav-item ${activeFilter === 'activity' ? 'active' : ''}`}
              onClick={() => onSelectFilter('activity')}
            >
              {activeActivityCount > 0 ? (
                <Loader2 size={16} className="spin" style={{ color: 'var(--accent-indigo)' }} />
              ) : (
                <Activity size={16} />
              )}
              <span>{t('nav.activity')}</span>
              <span className={`nav-count ${activeActivityCount > 0 ? 'active-progress' : ''}`}>
                {activeActivityCount}
              </span>
            </button>

            <button
              type="button"
              id="nav-updates"
              className={`nav-item ${activeFilter === 'updates' ? 'active' : ''}`}
              onClick={() => onSelectFilter('updates')}
            >
              <DownloadCloud size={16} />
              <span>{t('nav.updates')}</span>
              <span className={`nav-count ${counts.updates > 0 ? 'alert' : ''}`}>
                {counts.updates}
              </span>
            </button>

            <button
              type="button"
              id="nav-on-kobo"
              className={`nav-item ${activeFilter === 'on_kobo' ? 'active' : ''}`}
              onClick={() => onSelectFilter('on_kobo')}
            >
              <BookMarked size={16} />
              <span>{t('nav.onKobo')}</span>
              <span className="nav-count">{counts.on_kobo}</span>
            </button>
          </div>
        </div>

        {shelves.length > 0 && (
          <div>
            <div className="nav-section-label">{t('nav.section.shelves')}</div>
            <div className="nav-list">
              {shelves.map(([shelf, count]) => {
                const key: NavFilter = `shelf:${shelf}`;
                return (
                  <button
                    key={shelf}
                    type="button"
                    className={`nav-item ${activeFilter === key ? 'active' : ''}`}
                    onClick={() => onSelectFilter(key)}
                  >
                    <FolderHeart size={15} />
                    <span
                      style={{
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {shelf}
                    </span>
                    <span className="nav-count">{count}</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>

      <div className="sidebar-footer">
        {/* Bookmeter Widget */}
        <div className={`kobo-card ${bmConnected ? 'connected' : ''}`}>
          <div className="kobo-card-header">
            <span className={`status-dot ${bmConnected ? 'online' : ''}`} />
            <BookMarked
              size={14}
              style={{ color: bmConnected ? 'var(--accent-matcha)' : 'var(--ink-muted)' }}
            />
            <span className="kobo-card-title">{t('bm.title')}</span>
            {bmConnected && (
              <span
                className={`badge ${
                  bookmeterStatus?.isSignedIn ? 'badge-soft-matcha' : 'badge-soft-indigo'
                }`}
                style={{ marginLeft: 'auto', fontSize: 9.5, padding: '1px 5px' }}
              >
                {bookmeterStatus?.isSignedIn ? t('bm.signedIn') : t('bm.publicOnly')}
              </span>
            )}
          </div>
          <div className="kobo-card-meta">
            {bmConnected
              ? t('bm.booksSynced', { count: bookmeterBooks.length })
              : t('bm.connectHint')}
          </div>
          <div className="kobo-card-actions">
            {bmConnected && (
              <button
                type="button"
                id="btn-sidebar-sync-bm"
                className="btn btn-xs btn-primary"
                style={{ flex: 1 }}
                disabled={isSyncingBookmeter}
                onClick={onQuickSyncBookmeter}
              >
                <RefreshCw size={11} className={isSyncingBookmeter ? 'spin' : ''} />
                {isSyncingBookmeter ? t('bm.syncing') : t('bm.syncNow')}
              </button>
            )}
            <button
              type="button"
              id="btn-open-bookmeter"
              className="btn btn-xs"
              style={bmConnected ? undefined : { flex: 1 }}
              onClick={onOpenBookmeter}
            >
              {bmConnected ? t('bm.manage') : t('bm.connect')}
            </button>
          </div>
        </div>

        {/* Kobo Widget */}
        <div className={`kobo-card ${primaryKobo ? 'connected' : ''}`}>
          <div className="kobo-card-header">
            <span className={`status-dot ${primaryKobo ? 'online' : ''}`} />
            <Tablet size={15} style={{ color: primaryKobo ? 'var(--accent-matcha)' : 'var(--ink-muted)' }} />
            <span className="kobo-card-title">
              {primaryKobo ? primaryKobo.name : t('kobo.noneConnected')}
            </span>
          </div>
          <div className="kobo-card-meta">
            {primaryKobo
              ? freeAmt
                ? t('kobo.freeSpace', { amount: freeAmt })
                : primaryKobo.mountPath
              : t('kobo.connectHint')}
          </div>
          {primaryKobo && primaryKobo.hasDatabase && (
            <button
              type="button"
              id="btn-sidebar-sync-kobo"
              className="btn btn-xs btn-primary"
              style={{ width: '100%', marginBottom: 6 }}
              disabled={isSyncingKobo}
              onClick={() => onQuickSyncKoboProgress(primaryKobo.mountPath)}
            >
              <RefreshCw size={12} className={isSyncingKobo ? 'spin' : ''} />
              {isSyncingKobo ? t('kobo.syncing') : t('kobo.syncProgress')}
            </button>
          )}
          <div className="kobo-card-actions">
            <button
              type="button"
              id="btn-open-kobo"
              className="btn btn-xs"
              style={{ flex: 1 }}
              onClick={onOpenKobo}
            >
              {primaryKobo ? t('kobo.manage') : t('kobo.setup')}
            </button>
            {primaryKobo && (
              <button
                type="button"
                id="btn-sidebar-eject"
                className="btn btn-xs btn-danger"
                title={t('koboModal.safeEject')}
                onClick={() => onQuickEjectKobo(primaryKobo.mountPath)}
              >
                <ArrowUpFromLine size={13} />
                {t('kobo.eject')}
              </button>
            )}
          </div>
        </div>

        <button
          type="button"
          id="btn-open-settings"
          className="nav-item"
          onClick={onOpenSettings}
        >
          <Settings size={16} />
          <span>{t('nav.settings')}</span>
        </button>
      </div>
    </aside>
  );
});
