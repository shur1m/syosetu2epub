import React from 'react';
import { BookMarked, Tablet } from 'lucide-react';
import { BookmeterBook, NovelRecord } from '../../shared/types';
import { useI18n } from '../i18n/I18nContext';
import { TranslationKey } from '../i18n/translations';
import { getCoverTheme } from '../utils/coverRenderer';
import { getBookmeterShelfBadgeClass, hasNewChaptersUpdate } from '../utils/shelfMapping';

interface BookListProps {
  novels: NovelRecord[];
  bookmeterBooks: BookmeterBook[];
  coverMap: Record<string, string>;
  selectedCode: string | null;
  selectedBookmeterId: string | null;
  checkedCodes: Set<string>;
  onSelect: (seriesCode: string) => void;
  onSelectBookmeter: (bookId: string) => void;
  onToggleCheck: (seriesCode: string) => void;
}

const STATUS_META: Record<NovelRecord['readingStatus'], { key: TranslationKey; cls: string }> = {
  reading: { key: 'status.reading', cls: 'badge-soft-indigo' },
  completed: { key: 'status.completed', cls: 'badge-soft-matcha' },
  stacked: { key: 'status.stacked', cls: 'badge-soft-ochre' },
  wish: { key: 'status.wish', cls: 'badge-soft-neutral' },
  unread: { key: 'status.stacked', cls: 'badge-soft-ochre' },
  on_hold: { key: 'status.on_hold', cls: 'badge-soft-ochre' },
  dropped: { key: 'status.dropped', cls: 'badge-soft-vermilion' },
};

export const BookList: React.FC<BookListProps> = ({
  novels,
  bookmeterBooks,
  coverMap,
  selectedCode,
  selectedBookmeterId,
  checkedCodes,
  onSelect,
  onSelectBookmeter,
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
            const effectiveStatus =
              novel.readingStatus === 'unread'
                ? novel.cachedChapters > 0
                  ? 'stacked'
                  : 'wish'
                : novel.readingStatus;
            const st = STATUS_META[effectiveStatus];
            const newCh = hasNewChaptersUpdate(novel)
              ? Math.max(0, novel.totalRemoteChapters - novel.cachedChapters)
              : 0;
            const isSelected = selectedCode === novel.seriesCode;

            return (
              <tr
                key={`syosetu-${novel.seriesCode}`}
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

          {bookmeterBooks.map((book) => {
            const isSelected = selectedBookmeterId === book.bookId;
            const shelfLabelKey: TranslationKey =
              book.shelf === 'read'
                ? 'nav.completed'
                : book.shelf === 'reading'
                ? 'nav.reading'
                : book.shelf === 'stacked'
                ? 'nav.stacked'
                : 'nav.wish';

            return (
              <tr
                key={`bm-${book.bookId}`}
                className={isSelected ? 'selected' : ''}
                onClick={() => onSelectBookmeter(book.bookId)}
              >
                <td />
                <td>
                  <div className="row-gap" style={{ gap: 11 }}>
                    {book.coverUrl ? (
                      <img className="mini-cover" src={book.coverUrl} alt="" />
                    ) : (
                      <div
                        className="mini-cover"
                        style={{
                          background: 'linear-gradient(155deg, #2d5a40, #1b3627)',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          color: '#f5f2e9',
                          fontSize: 11,
                          fontFamily: 'var(--font-serif)',
                        }}
                      >
                        {book.title.slice(0, 1)}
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
                        {book.title}
                      </div>
                      <div className="muted" style={{ fontSize: 12 }}>
                        {book.author}
                      </div>
                    </div>
                  </div>
                </td>
                <td>
                  <span className={`badge ${getBookmeterShelfBadgeClass(book.shelf)}`}>
                    {t(shelfLabelKey)}
                  </span>
                </td>
                <td>
                  <span className="muted">{book.review ? t('bm.hasReview') : '—'}</span>
                </td>
                <td>
                  <span className="muted">
                    {book.pageCount ? t('bm.pages', { count: book.pageCount }) : '—'}
                  </span>
                </td>
                <td>
                  <span className="badge badge-soft-matcha">
                    <BookMarked size={11} />
                    {t('bm.sourceBadge')}
                  </span>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
};
