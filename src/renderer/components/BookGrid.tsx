import React from 'react';
import { Check, Tablet } from 'lucide-react';
import { NovelRecord } from '../../shared/types';
import { getCoverTheme } from '../utils/coverRenderer';

interface BookGridProps {
  novels: NovelRecord[];
  coverMap: Record<string, string>;
  selectedCode: string | null;
  checkedCodes: Set<string>;
  onSelect: (seriesCode: string) => void;
  onToggleCheck: (seriesCode: string) => void;
}

export const BookGrid: React.FC<BookGridProps> = ({
  novels,
  coverMap,
  selectedCode,
  checkedCodes,
  onSelect,
  onToggleCheck,
}) => {
  return (
    <div className="book-grid">
      {novels.map((novel) => {
        const displayTitle = novel.customTitle || novel.title;
        const coverUrl = coverMap[novel.seriesCode];
        const theme = getCoverTheme(novel.coverPalette);
        const newChapters = Math.max(0, novel.totalRemoteChapters - novel.cachedChapters);
        const isOnKobo = Boolean(novel.koboSync?.filePath);
        const koboNeedsUpdate =
          isOnKobo && (novel.koboSync?.syncedChapters || 0) < novel.cachedChapters;
        const isSelected = selectedCode === novel.seriesCode;
        const isChecked = checkedCodes.has(novel.seriesCode);
        const totalDenom = Math.max(novel.cachedChapters, novel.totalRemoteChapters, 1);

        return (
          <article
            key={novel.seriesCode}
            className={`book-card ${isSelected ? 'selected' : ''}`}
            onClick={() => onSelect(novel.seriesCode)}
          >
            <div className="book-cover-frame">
              {coverUrl ? (
                <img className="book-cover-img" src={coverUrl} alt={displayTitle} />
              ) : (
                <div
                  className="book-cover-fallback"
                  style={{
                    background: `linear-gradient(155deg, ${theme.bgTop}, ${theme.bgBottom})`,
                    color: theme.text,
                  }}
                >
                  <div className="cover-kicker" style={{ color: theme.accent }}>
                    SYOSETU
                  </div>
                  <div className="cover-title">{displayTitle}</div>
                  <div className="cover-author" style={{ color: theme.subtext }}>
                    {novel.author}
                  </div>
                </div>
              )}

              <div className="cover-badges">
                <button
                  type="button"
                  aria-label={`Select ${displayTitle}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    onToggleCheck(novel.seriesCode);
                  }}
                  style={{
                    pointerEvents: 'auto',
                    width: 22,
                    height: 22,
                    borderRadius: 6,
                    border: isChecked ? 'none' : '1.5px solid rgba(255,255,255,0.75)',
                    background: isChecked ? 'var(--accent-indigo)' : 'rgba(18,17,15,0.38)',
                    color: '#fff',
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    padding: 0,
                  }}
                >
                  {isChecked && <Check size={13} strokeWidth={3} />}
                </button>

                <div style={{ display: 'flex', flexDirection: 'column', gap: 4, alignItems: 'flex-end' }}>
                  {newChapters > 0 && (
                    <span className="badge badge-update">+{newChapters} new</span>
                  )}
                  {isOnKobo && (
                    <span
                      className={`badge ${koboNeedsUpdate ? 'badge-kobo-stale' : 'badge-kobo'}`}
                      title={
                        koboNeedsUpdate
                          ? 'Newer chapters cached than on Kobo'
                          : 'Synced on Kobo'
                      }
                    >
                      <Tablet size={10} />
                      {koboNeedsUpdate ? 'Update Kobo' : 'Kobo'}
                    </span>
                  )}
                </div>
              </div>
            </div>

            <div className="book-card-body">
              <div className="book-card-title" title={displayTitle}>
                {displayTitle}
              </div>
              <div className="book-card-author">{novel.author}</div>

              <div className="book-card-footer">
                <div className="progress-row">
                  <span>
                    Ch. {novel.currentChapter}/{totalDenom}
                  </span>
                  <span>{novel.readingPercent}%</span>
                </div>
                <div className="progress-bar">
                  <div
                    className={`progress-fill ${novel.readingStatus === 'completed' ? 'done' : ''}`}
                    style={{ width: `${Math.min(100, novel.readingPercent)}%` }}
                  />
                </div>
              </div>
            </div>
          </article>
        );
      })}
    </div>
  );
};
