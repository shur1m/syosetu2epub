import React, { useState } from 'react';
import { Check, MessageSquareText, Tablet } from 'lucide-react';
import { BookmeterBook, NovelRecord } from '../../shared/types';
import { useI18n } from '../i18n/I18nContext';
import { getCoverTheme } from '../utils/coverRenderer';
import { hasNewChaptersUpdate } from '../utils/shelfMapping';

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
      className={`book-card ${isSelected ? 'selected' : ''} ${isChecked ? 'is-checked' : ''}`}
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

        <button
          type="button"
          className="cover-check-btn"
          aria-label={displayTitle}
          onClick={(e) => {
            e.stopPropagation();
            onToggleCheck(novel.seriesCode);
          }}
        >
          {isChecked && <Check size={12} strokeWidth={3} />}
        </button>

        {newChapters > 0 && (
          <span
            className="cover-update-dot"
            title={t('badge.newChapters', { count: newChapters })}
            aria-label={t('badge.newChapters', { count: newChapters })}
          />
        )}

        {novel.readingPercent > 0 && (
          <div className="cover-progress-hairline" aria-hidden="true">
            <div
              className={`cover-progress-fill ${novel.readingStatus === 'completed' ? 'done' : ''}`}
              style={{ width: `${Math.min(100, novel.readingPercent)}%` }}
            />
          </div>
        )}
      </div>

      <div className="book-card-body">
        <div className="book-card-title" title={displayTitle}>
          {displayTitle}
        </div>
        <div className="book-card-meta-row">
          <span className="book-card-author">{novel.author}</span>
          <span className="book-card-stat" title={t('card.chapterProgress', { current: novel.currentChapter, total: totalDenom })}>
            {isOnKobo && (
              <Tablet
                size={11}
                className={`meta-kobo-icon ${koboNeedsUpdate ? 'stale' : ''}`}
                aria-label={koboNeedsUpdate ? t('badge.updateKobo') : t('badge.kobo')}
              />
            )}
            <span>{novel.readingPercent}%</span>
          </span>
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
      </div>

      <div className="book-card-body">
        <div className="book-card-title" title={book.title}>
          {book.title}
        </div>
        <div className="book-card-meta-row">
          <span className="book-card-author">{book.author}</span>
          <span className="book-card-stat">
            {book.review && (
              <MessageSquareText size={11} aria-label={t('bm.hasReview')} />
            )}
            <span>{book.pageCount ? t('bm.pages', { count: book.pageCount }) : t('bm.sourceBadge')}</span>
          </span>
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
