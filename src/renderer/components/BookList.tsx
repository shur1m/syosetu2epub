import React from 'react';
import { Tablet } from 'lucide-react';
import { NovelRecord } from '../../shared/types';
import { useI18n } from '../i18n/I18nContext';
import { TranslationKey } from '../i18n/translations';
import { getCoverTheme } from '../utils/coverRenderer';

interface BookListProps {
  novels: NovelRecord[];
  coverMap: Record<string, string>;
  selectedCode: string | null;
  checkedCodes: Set<string>;
  onSelect: (seriesCode: string) => void;
  onToggleCheck: (seriesCode: string) => void;
}

const STATUS_META: Record<NovelRecord['readingStatus'], { key: TranslationKey; cls: string }> = {
  reading: { key: 'status.reading', cls: 'badge-soft-indigo' },
  unread: { key: 'status.unread', cls: 'badge-soft-neutral' },
  completed: { key: 'status.completed', cls: 'badge-soft-matcha' },
  on_hold: { key: 'status.on_hold', cls: 'badge-soft-ochre' },
  dropped: { key: 'status.dropped', cls: 'badge-soft-vermilion' },
};

export const BookList: React.FC<BookListProps> = ({
  novels,
  coverMap,
  selectedCode,
  checkedCodes,
  onSelect,
  onToggleCheck,
}) => {
  const { t } = useI18n();

  return (
    <div className="book-table-wrap">
      <table className="book-table">
        <thead>
          <tr>
            <th style={{ width: 34 }} />
            <th>{t('table.book')}</th>
            <th>{t('table.status')}</th>
            <th>{t('table.progress')}</th>
            <th>{t('table.chapters')}</th>
            <th>{t('table.kobo')}</th>
          </tr>
        </thead>
        <tbody>
          {novels.map((novel) => {
            const displayTitle = novel.customTitle || novel.title;
            const coverUrl = coverMap[novel.seriesCode];
            const theme = getCoverTheme(novel.coverPalette);
            const st = STATUS_META[novel.readingStatus];
            const newCh = Math.max(0, novel.totalRemoteChapters - novel.cachedChapters);
            const isSelected = selectedCode === novel.seriesCode;

            return (
              <tr
                key={novel.seriesCode}
                className={isSelected ? 'selected' : ''}
                onClick={() => onSelect(novel.seriesCode)}
              >
                <td onClick={(e) => e.stopPropagation()}>
                  <input
                    type="checkbox"
                    checked={checkedCodes.has(novel.seriesCode)}
                    onChange={() => onToggleCheck(novel.seriesCode)}
                    aria-label={displayTitle}
                  />
                </td>
                <td>
                  <div className="row-gap" style={{ gap: 11 }}>
                    {coverUrl ? (
                      <img className="mini-cover" src={coverUrl} alt="" />
                    ) : (
                      <div
                        className="mini-cover"
                        style={{
                          background: `linear-gradient(155deg, ${theme.bgTop}, ${theme.bgBottom})`,
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          color: theme.text,
                          fontSize: 11,
                          fontFamily: 'var(--font-serif)',
                        }}
                      >
                        {displayTitle.slice(0, 1)}
                      </div>
                    )}
                    <div style={{ minWidth: 0 }}>
                      <div
                        style={{
                          fontFamily: 'var(--font-serif)',
                          fontWeight: 600,
                          color: 'var(--ink-primary)',
                        }}
                      >
                        {displayTitle}
                      </div>
                      <div className="muted" style={{ fontSize: 12 }}>
                        {novel.author} · <span className="mono">{novel.seriesCode}</span>
                      </div>
                    </div>
                  </div>
                </td>
                <td>
                  <span className={`badge ${st.cls}`}>{t(st.key)}</span>
                </td>
                <td style={{ minWidth: 130 }}>
                  <div className="progress-row" style={{ marginBottom: 4 }}>
                    <span>{t('card.chapterShort', { current: novel.currentChapter })}</span>
                    <span>{novel.readingPercent}%</span>
                  </div>
                  <div className="progress-bar">
                    <div
                      className={`progress-fill ${novel.readingStatus === 'completed' ? 'done' : ''}`}
                      style={{ width: `${Math.min(100, novel.readingPercent)}%` }}
                    />
                  </div>
                </td>
                <td>
                  <div>
                    <strong>{novel.cachedChapters}</strong> / {novel.totalRemoteChapters}
                  </div>
                  {newCh > 0 && (
                    <span className="badge badge-soft-vermilion" style={{ marginTop: 2 }}>
                      {t('badge.newChapters', { count: newCh })}
                    </span>
                  )}
                </td>
                <td>
                  {novel.koboSync?.filePath ? (
                    <span className="badge badge-soft-matcha">
                      <Tablet size={11} />
                      {novel.koboSync.format.toUpperCase()} ({novel.koboSync.syncedChapters})
                    </span>
                  ) : (
                    <span className="muted">—</span>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
};
