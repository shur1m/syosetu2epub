import React from 'react';
import {
  ArrowUpFromLine,
  BookOpen,
  BookMarked,
  CheckCircle2,
  Clock,
  Compass,
  DownloadCloud,
  FolderHeart,
  Library,
  PauseCircle,
  RefreshCw,
  Settings,
  Tablet,
} from 'lucide-react';
import { KoboDevice, NovelRecord } from '../../shared/types';
import { useI18n } from '../i18n/I18nContext';

export type NavFilter =
  | 'all'
  | 'reading'
  | 'unread'
  | 'completed'
  | 'on_hold'
  | 'updates'
  | 'on_kobo'
  | 'discover'
  | `shelf:${string}`;

interface SidebarProps {
  novels: NovelRecord[];
  activeFilter: NavFilter;
  onSelectFilter: (filter: NavFilter) => void;
  koboDevices: KoboDevice[];
  onOpenKobo: () => void;
  onQuickSyncKoboProgress: (mountPath: string) => void;
  isSyncingKobo: boolean;
  onQuickEjectKobo: (mountPath: string) => void;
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

export const Sidebar: React.FC<SidebarProps> = ({
  novels,
  activeFilter,
  onSelectFilter,
  koboDevices,
  onOpenKobo,
  onQuickSyncKoboProgress,
  isSyncingKobo,
  onQuickEjectKobo,
  onOpenSettings,
  isMac,
}) => {
  const { t } = useI18n();

  const counts = {
    all: novels.length,
    reading: novels.filter((n) => n.readingStatus === 'reading').length,
    unread: novels.filter((n) => n.readingStatus === 'unread').length,
    completed: novels.filter((n) => n.readingStatus === 'completed').length,
    on_hold: novels.filter((n) => n.readingStatus === 'on_hold' || n.readingStatus === 'dropped').length,
    updates: novels.filter((n) => n.totalRemoteChapters > n.cachedChapters).length,
    on_kobo: novels.filter((n) => Boolean(n.koboSync?.filePath)).length,
  };

  const shelfCounts = new Map<string, number>();
  for (const n of novels) {
    for (const shelf of n.shelves) {
      shelfCounts.set(shelf, (shelfCounts.get(shelf) || 0) + 1);
    }
  }
  const shelves = Array.from(shelfCounts.entries()).sort((a, b) => a[0].localeCompare(b[0]));
  const primaryKobo = koboDevices[0];
  const freeAmt = formatBytesAmount(primaryKobo?.freeBytes);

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
              id="nav-discover"
              className={`nav-item ${activeFilter === 'discover' ? 'active' : ''}`}
              onClick={() => onSelectFilter('discover')}
            >
              <Compass size={16} />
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
              id="nav-unread"
              className={`nav-item ${activeFilter === 'unread' ? 'active' : ''}`}
              onClick={() => onSelectFilter('unread')}
            >
              <Clock size={16} />
              <span>{t('nav.unread')}</span>
              <span className="nav-count">{counts.unread}</span>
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
};
