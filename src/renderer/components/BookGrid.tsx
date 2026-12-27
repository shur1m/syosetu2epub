import React, { useState } from 'react';
import { BookMarked, Check, MessageSquareText, Tablet } from 'lucide-react';
import { BookmeterBook, NovelRecord } from '../../shared/types';
import { useI18n } from '../i18n/I18nContext';
import { getCoverTheme } from '../utils/coverRenderer';
import { getBookmeterShelfBadgeClass, hasNewChaptersUpdate } from '../utils/shelfMapping';

interface BookGridProps {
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

const EAGER_IMAGE_COUNT = 12;

const NovelCard: React.FC<{
  novel: NovelRecord;
  coverUrl?: string;
  isSelected: boolean;
  isChecked: boolean;
  eagerImage: boolean;
  onSelect: (seriesCode: string) => void;
  onToggleCheck: (seriesCode: string) => void;
}> = React.memo(function NovelCard({
  novel,
  coverUrl,
  isSelected,
  isChecked,
  eagerImage,
  onSelect,
  onToggleCheck,
}) {
  const { t } = useI18n();
  const displayTitle = novel.customTitle || novel.title;
  const theme = getCoverTheme(novel.coverPalette);
  const newChapters = hasNewChaptersUpdate(novel)
    ? Math.max(0, novel.totalRemoteChapters - novel.cachedChapters)
    : 0;
  const isOnKobo = Boolean(novel.koboSync?.filePath);
  const koboNeedsUpdate =
    isOnKobo && (novel.koboSync?.syncedChapters || 0) < novel.cachedChapters;
  const totalDenom = Math.max(novel.cachedChapters, novel.totalRemoteChapters, 1);

  return (
    <article
      className={`book-card ${isSelected ? 'selected' : ''}`}
      onClick={() => onSelect(novel.seriesCode)}
    >
      <div className="book-cover-frame">
        {coverUrl ? (
          <img
            className="book-cover-img"
            src={coverUrl}
            alt={displayTitle}
            loading={eagerImage ? 'eager' : 'lazy'}
            decoding="async"
          />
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
            aria-label={displayTitle}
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
              background: isChecked ? 'var(--accent-indigo)' : 'rgba(18,17,15,0.45)',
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
              <span className="badge badge-update">
                {t('badge.newChapters', { count: newChapters })}
              </span>
            )}
            {isOnKobo && (
              <span className={`badge ${koboNeedsUpdate ? 'badge-kobo-stale' : 'badge-kobo'}`}>
                <Tablet size={10} />
                {koboNeedsUpdate ? t('badge.updateKobo') : t('badge.kobo')}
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
              {t('card.chapterProgress', { current: novel.currentChapter, total: totalDenom })}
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
});

const BookmeterCard: React.FC<{
  book: BookmeterBook;
  isSelected: boolean;
  eagerImage: boolean;
  onSelect: (bookId: string) => void;
}> = React.memo(function BookmeterCard({ book, isSelected, eagerImage, onSelect }) {
  const { t } = useI18n();
  const [imgFailed, setImgFailed] = useState(false);

  const shelfLabelKey =
    book.shelf === 'read'
      ? 'nav.completed'
      : book.shelf === 'reading'
      ? 'nav.reading'
      : book.shelf === 'stacked'
      ? 'nav.stacked'
      : 'nav.wish';

  return (
    <article
      className={`book-card bookmeter-card ${isSelected ? 'selected' : ''}`}
      onClick={() => onSelect(book.bookId)}
    >
      <div className="book-cover-frame">
        {book.coverUrl && !imgFailed ? (
          <img
            className="book-cover-img"
            src={book.coverUrl}
            alt={book.title}
            loading={eagerImage ? 'eager' : 'lazy'}
            decoding="async"
            onError={() => setImgFailed(true)}
          />
        ) : (
          <div
            className="book-cover-fallback"
            style={{
              background: 'linear-gradient(155deg, #2d5a40, #1b3627)',
              color: '#f5f2e9',
            }}
          >
            <div className="cover-kicker" style={{ color: '#a8d5ba' }}>
              BOOKMETER
            </div>
            <div className="cover-title">{book.title}</div>
            <div className="cover-author" style={{ color: '#cbe6d4' }}>
              {book.author}
            </div>
          </div>
        )}

        <div className="cover-badges">
          <span className="badge badge-kobo" style={{ pointerEvents: 'none' }}>
            <BookMarked size={10} />
            {t('bm.sourceBadge')}
          </span>
          <span
            className={`badge ${getBookmeterShelfBadgeClass(book.shelf)}`}
            style={{ background: 'rgba(20, 22, 26, 0.86)', color: '#fff' }}
          >
            {t(shelfLabelKey)}
          </span>
        </div>
      </div>

      <div className="book-card-body">
        <div className="book-card-title" title={book.title}>
          {book.title}
        </div>
        <div className="book-card-author">{book.author}</div>

        <div className="book-card-footer">
          <div className="progress-row">
            <span>{book.pageCount ? t('bm.pages', { count: book.pageCount }) : t('bm.sourceBadge')}</span>
            {book.review && (
              <span title={t('bm.hasReview')} style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                <MessageSquareText size={11} />
              </span>
            )}
          </div>
        </div>
      </div>
    </article>
  );
});

export const BookGrid: React.FC<BookGridProps> = React.memo(function BookGrid({
  novels,
  bookmeterBooks,
  coverMap,
  selectedCode,
  selectedBookmeterId,
  checkedCodes,
  onSelect,
  onSelectBookmeter,
  onToggleCheck,
}) {
  return (
    <div className="book-grid">
      {novels.map((novel, idx) => (
        <NovelCard
          key={`syosetu-${novel.seriesCode}`}
          novel={novel}
          coverUrl={coverMap[novel.seriesCode]}
          isSelected={selectedCode === novel.seriesCode}
          isChecked={checkedCodes.has(novel.seriesCode)}
          eagerImage={idx < EAGER_IMAGE_COUNT}
          onSelect={onSelect}
          onToggleCheck={onToggleCheck}
        />
      ))}

      {bookmeterBooks.map((book, idx) => (
        <BookmeterCard
          key={`bm-${book.bookId}`}
          book={book}
          isSelected={selectedBookmeterId === book.bookId}
          eagerImage={novels.length + idx < EAGER_IMAGE_COUNT}
          onSelect={onSelectBookmeter}
        />
      ))}
    </div>
  );
});
