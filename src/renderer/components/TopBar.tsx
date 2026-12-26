import React from 'react';
import { LayoutGrid, List, Plus, RefreshCw, Search } from 'lucide-react';
import { useI18n } from '../i18n/I18nContext';

export type SortKey = 'updated' | 'lastRead' | 'title' | 'author' | 'progress' | 'chapters';
export type ViewMode = 'grid' | 'list';

interface TopBarProps {
  searchQuery: string;
  onSearchChange: (q: string) => void;
  sortKey: SortKey;
  onSortChange: (sort: SortKey) => void;
  viewMode: ViewMode;
  onViewModeChange: (mode: ViewMode) => void;
  isCheckingUpdates: boolean;
  onCheckAllUpdates: () => void;
  onOpenAddModal: () => void;
  isDiscoverView: boolean;
}

export const TopBar: React.FC<TopBarProps> = ({
  searchQuery,
  onSearchChange,
  sortKey,
  onSortChange,
  viewMode,
  onViewModeChange,
  isCheckingUpdates,
  onCheckAllUpdates,
  onOpenAddModal,
  isDiscoverView,
}) => {
  const { language, setLanguage, t } = useI18n();

  return (
    <header className="topbar">
      {!isDiscoverView ? (
        <div className="search-box">
          <Search size={15} />
          <input
            id="library-search-input"
            type="search"
            className="search-input"
            placeholder={t('topbar.searchPlaceholder')}
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
          />
        </div>
      ) : (
        <div style={{ flex: 1 }} />
      )}

      <div className="topbar-controls">
        {!isDiscoverView && (
          <>
            <select
              id="library-sort-select"
              className="select-compact"
              value={sortKey}
              onChange={(e) => onSortChange(e.target.value as SortKey)}
              aria-label={t('topbar.sort.updated')}
            >
              <option value="updated">{t('topbar.sort.updated')}</option>
              <option value="lastRead">{t('topbar.sort.lastRead')}</option>
              <option value="title">{t('topbar.sort.title')}</option>
              <option value="author">{t('topbar.sort.author')}</option>
              <option value="progress">{t('topbar.sort.progress')}</option>
              <option value="chapters">{t('topbar.sort.chapters')}</option>
            </select>

            <div className="segmented" role="group" aria-label={t('topbar.viewGrid')}>
              <button
                type="button"
                id="btn-view-grid"
                className={viewMode === 'grid' ? 'active' : ''}
                onClick={() => onViewModeChange('grid')}
                title={t('topbar.viewGrid')}
              >
                <LayoutGrid size={15} />
              </button>
              <button
                type="button"
                id="btn-view-list"
                className={viewMode === 'list' ? 'active' : ''}
                onClick={() => onViewModeChange('list')}
                title={t('topbar.viewList')}
              >
                <List size={15} />
              </button>
            </div>
          </>
        )}

        {/* Instant EN / 日本語 UI Switcher */}
        <div className="lang-toggle" role="group" aria-label={t('topbar.switchLang')}>
          <button
            type="button"
            id="btn-lang-en"
            className={language === 'en' ? 'active' : ''}
            onClick={() => setLanguage('en')}
          >
            EN
          </button>
          <button
            type="button"
            id="btn-lang-ja"
            className={language === 'ja' ? 'active' : ''}
            onClick={() => setLanguage('ja')}
          >
            日本語
          </button>
        </div>

        <button
          type="button"
          id="btn-check-updates"
          className="btn"
          disabled={isCheckingUpdates}
          onClick={onCheckAllUpdates}
        >
          <RefreshCw size={14} className={isCheckingUpdates ? 'spin' : ''} />
          <span>{isCheckingUpdates ? t('topbar.checking') : t('topbar.checkUpdates')}</span>
        </button>

        <button
          type="button"
          id="btn-add-novel"
          className="btn btn-primary"
          onClick={onOpenAddModal}
        >
          <Plus size={15} />
          <span>{t('topbar.addNovel')}</span>
        </button>
      </div>
    </header>
  );
};
