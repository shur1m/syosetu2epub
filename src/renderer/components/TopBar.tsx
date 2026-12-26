import React from 'react';
import { LayoutGrid, List, Plus, RefreshCw, Search } from 'lucide-react';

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
}) => {
  return (
    <header className="topbar">
      <div className="search-box">
        <Search size={15} />
        <input
          id="library-search-input"
          type="search"
          className="search-input"
          placeholder="Search title, author, code, tag…"
          value={searchQuery}
          onChange={(e) => onSearchChange(e.target.value)}
        />
      </div>

      <div className="topbar-controls">
        <select
          id="library-sort-select"
          className="select-compact"
          value={sortKey}
          onChange={(e) => onSortChange(e.target.value as SortKey)}
          aria-label="Sort books"
        >
          <option value="updated">Sort: Recently Updated</option>
          <option value="lastRead">Sort: Recently Read</option>
          <option value="title">Sort: Title</option>
          <option value="author">Sort: Author</option>
          <option value="progress">Sort: Reading Progress</option>
          <option value="chapters">Sort: Chapter Count</option>
        </select>

        <div className="segmented" role="group" aria-label="View mode">
          <button
            type="button"
            id="btn-view-grid"
            className={viewMode === 'grid' ? 'active' : ''}
            onClick={() => onViewModeChange('grid')}
            title="Bookshelf Grid"
          >
            <LayoutGrid size={15} />
          </button>
          <button
            type="button"
            id="btn-view-list"
            className={viewMode === 'list' ? 'active' : ''}
            onClick={() => onViewModeChange('list')}
            title="Table List"
          >
            <List size={15} />
          </button>
        </div>

        <button
          type="button"
          id="btn-check-updates"
          className="btn"
          disabled={isCheckingUpdates}
          onClick={onCheckAllUpdates}
          title="Check all novels on Syosetu for new chapters"
        >
          <RefreshCw size={14} className={isCheckingUpdates ? 'spin' : ''} />
          <span>{isCheckingUpdates ? 'Checking…' : 'Check Updates'}</span>
        </button>

        <button
          type="button"
          id="btn-add-novel"
          className="btn btn-primary"
          onClick={onOpenAddModal}
        >
          <Plus size={15} />
          <span>Add Novel</span>
        </button>
      </div>
    </header>
  );
};
