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
        <button
          type="button"
          className="brand-logo-btn"
          onClick={() => onSelectFilter('all')}
          title="Syosetu2EPUB"
          aria-label="Syosetu2EPUB"
        >
          <svg
            className="brand-logo-svg"
            viewBox="0 0 1024 1024"
            width="30"
            height="30"
            aria-hidden="true"
          >
            <path
              d="M 640.59 100.00 C 722.19 100.00, 763.00 100.00, 799.79 112.14 C 842.87 127.82, 896.18 181.13, 911.86 224.21 C 924.00 261.00, 924.00 301.81, 924.00 383.41 L 924.00 640.59 C 924.00 722.19, 924.00 763.00, 911.86 799.79 C 896.18 842.87, 842.87 896.18, 799.79 911.86 C 763.00 924.00, 722.19 924.00, 640.59 924.00 L 383.41 924.00 C 301.81 924.00, 261.00 924.00, 224.21 911.86 C 181.13 896.18, 127.82 842.87, 112.14 799.79 C 100.00 763.00, 100.00 722.19, 100.00 640.59 L 100.00 383.41 C 100.00 301.81, 100.00 261.00, 112.14 224.21 C 127.82 181.13, 181.13 127.82, 224.21 112.14 C 261.00 100.00, 301.81 100.00, 383.41 100.00 Z"
              fill="var(--accent-indigo)"
            />
            <text
              x="509"
              y="514"
              textAnchor="middle"
              dominantBaseline="central"
              fill="var(--on-primary)"
              fontFamily="var(--font-serif)"
              fontSize="475"
              fontWeight="600"
            >
              書
            </text>
          </svg>
        </button>
      </div>

      <div className="sidebar-scroll">
        <div>
          <div className="nav-list">
            <button
              type="button"
              id="nav-all"
              className={`nav-item ${activeFilter === 'all' ? 'active' : ''}`}
              onClick={() => onSelectFilter('all')}
            >
              <Library size={15} />
              <span>{t('nav.all')}</span>
              <span className="nav-count">{counts.all}</span>
            </button>

            <button
              type="button"
              id="nav-reading"
              className={`nav-item ${activeFilter === 'reading' ? 'active' : ''}`}
              onClick={() => onSelectFilter('reading')}
            >
              <BookOpen size={15} />
              <span>{t('nav.reading')}</span>
              <span className="nav-count">{counts.reading}</span>
            </button>

            <button
              type="button"
              id="nav-completed"
              className={`nav-item ${activeFilter === 'completed' ? 'active' : ''}`}
              onClick={() => onSelectFilter('completed')}
            >
              <CheckCircle2 size={15} />
              <span>{t('nav.completed')}</span>
              <span className="nav-count">{counts.completed}</span>
            </button>

            <button
              type="button"
              id="nav-stacked"
              className={`nav-item ${activeFilter === 'stacked' ? 'active' : ''}`}
              onClick={() => onSelectFilter('stacked')}
            >
              <Layers size={15} />
              <span>{t('nav.stacked')}</span>
              <span className="nav-count">{counts.stacked}</span>
            </button>

            <button
              type="button"
              id="nav-wish"
              className={`nav-item ${activeFilter === 'wish' ? 'active' : ''}`}
              onClick={() => onSelectFilter('wish')}
            >
              <Heart size={15} />
              <span>{t('nav.wish')}</span>
              <span className="nav-count">{counts.wish}</span>
            </button>

            <button
              type="button"
              id="nav-on-hold"
              className={`nav-item ${activeFilter === 'on_hold' ? 'active' : ''}`}
              onClick={() => onSelectFilter('on_hold')}
            >
              <PauseCircle size={15} />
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
              id="nav-updates"
              className={`nav-item ${activeFilter === 'updates' ? 'active' : ''}`}
              onClick={() => onSelectFilter('updates')}
            >
              <DownloadCloud size={15} />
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
              <BookMarked size={15} />
              <span>{t('nav.onKobo')}</span>
              <span className="nav-count">{counts.on_kobo}</span>
            </button>

            <button
              type="button"
              id="nav-activity"
              className={`nav-item ${activeFilter === 'activity' ? 'active' : ''}`}
              onClick={() => onSelectFilter('activity')}
            >
              {activeActivityCount > 0 ? (
                <Loader2 size={15} className="spin" style={{ color: 'var(--accent-indigo)' }} />
              ) : (
                <Activity size={15} />
              )}
              <span>{t('nav.activity')}</span>
              {activeActivityCount > 0 && (
                <span className="nav-count active-progress">{activeActivityCount}</span>
              )}
            </button>
          </div>
        </div>

        <div>
          <div className="nav-section-label">{t('nav.section.discover')}</div>
          <div className="nav-list">
            <button
              type="button"
              id="nav-discover"
              className={`nav-item ${activeFilter === 'discover' ? 'active' : ''}`}
              onClick={() => onSelectFilter('discover')}
            >
              <Search size={15} />
              <span>{t('nav.discover')}</span>
            </button>
            <button
              type="button"
              id="nav-recommendations"
              className={`nav-item ${activeFilter === 'recommendations' ? 'active' : ''}`}
              onClick={() => onSelectFilter('recommendations')}
            >
              <Sparkles size={15} />
              <span>{t('nav.recommendations')}</span>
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
                    <FolderHeart size={14} />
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
        {/* Compact Kobo status row */}
        <div className="sidebar-status-row">
          <button
            type="button"
            id="btn-open-kobo"
            className="sidebar-status-main"
            onClick={onOpenKobo}
            title={
              primaryKobo
                ? freeAmt
                  ? `${primaryKobo.name} — ${t('kobo.freeSpace', { amount: freeAmt })}`
                  : primaryKobo.name
                : t('kobo.connectHint')
            }
          >
            <span className={`status-dot ${primaryKobo ? 'online' : ''}`} />
            <Tablet size={13} className="sidebar-status-icon" />
            <span className="sidebar-status-label">
              {primaryKobo ? primaryKobo.name : t('kobo.noneConnected')}
            </span>
          </button>
          {primaryKobo && (
            <div className="sidebar-status-actions">
              {primaryKobo.hasDatabase && (
                <button
                  type="button"
                  id="btn-sidebar-sync-kobo"
                  className="sidebar-mini-btn"
                  disabled={isSyncingKobo}
                  title={isSyncingKobo ? t('kobo.syncing') : t('kobo.syncProgress')}
                  aria-label={t('kobo.syncProgress')}
                  onClick={() => onQuickSyncKoboProgress(primaryKobo.mountPath)}
                >
                  <RefreshCw size={12} className={isSyncingKobo ? 'spin' : ''} />
                </button>
              )}
              <button
                type="button"
                id="btn-sidebar-eject"
                className="sidebar-mini-btn danger"
                title={t('koboModal.safeEject')}
                aria-label={t('kobo.eject')}
                onClick={() => onQuickEjectKobo(primaryKobo.mountPath)}
              >
                <ArrowUpFromLine size={12} />
              </button>
            </div>
          )}
        </div>

        {/* Compact Bookmeter status row */}
        <div className="sidebar-status-row">
          <button
            type="button"
            id="btn-open-bookmeter"
            className="sidebar-status-main"
            onClick={onOpenBookmeter}
            title={
              bmConnected
                ? t('bm.booksSynced', { count: bookmeterBooks.length })
                : t('bm.connectHint')
            }
          >
            <span className={`status-dot ${bmConnected ? 'online' : ''}`} />
            <BookMarked size={13} className="sidebar-status-icon" />
            <span className="sidebar-status-label">{t('bm.title')}</span>
            {bmConnected && <span className="sidebar-status-meta">{bookmeterBooks.length}</span>}
          </button>
          {bmConnected && (
            <div className="sidebar-status-actions">
              <button
                type="button"
                id="btn-sidebar-sync-bm"
                className="sidebar-mini-btn"
                disabled={isSyncingBookmeter}
                title={isSyncingBookmeter ? t('bm.syncing') : t('bm.syncNow')}
                aria-label={t('bm.syncNow')}
                onClick={onQuickSyncBookmeter}
              >
                <RefreshCw size={12} className={isSyncingBookmeter ? 'spin' : ''} />
              </button>
            </div>
          )}
        </div>

        <button
          type="button"
          id="btn-open-settings"
          className="nav-item sidebar-settings-btn"
          onClick={onOpenSettings}
        >
          <Settings size={14} />
          <span>{t('nav.settings')}</span>
        </button>
      </div>
    </aside>
  );
});
