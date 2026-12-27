import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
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
  scrollContainerRef?: React.RefObject<HTMLElement>;
  onSelect: (seriesCode: string) => void;
  onSelectBookmeter: (bookId: string) => void;
  onToggleCheck: (seriesCode: string) => void;
}

const EAGER_ROW_COUNT = 18;
const VIRTUALIZE_THRESHOLD = 45;
const DEFAULT_ROW_HEIGHT = 69;
const OVERSCAN_ROWS = 8;

const STATUS_META: Record<NovelRecord['readingStatus'], { key: TranslationKey; cls: string }> = {
  reading: { key: 'status.reading', cls: 'badge-soft-indigo' },
  completed: { key: 'status.completed', cls: 'badge-soft-matcha' },
  stacked: { key: 'status.stacked', cls: 'badge-soft-ochre' },
  wish: { key: 'status.wish', cls: 'badge-soft-neutral' },
  unread: { key: 'status.stacked', cls: 'badge-soft-ochre' },
  on_hold: { key: 'status.on_hold', cls: 'badge-soft-ochre' },
  dropped: { key: 'status.dropped', cls: 'badge-soft-vermilion' },
};

const NovelRow: React.FC<{
  novel: NovelRecord;
  coverUrl?: string;
  isSelected: boolean;
  isChecked: boolean;
  eagerImage: boolean;
  onSelect: (seriesCode: string) => void;
  onToggleCheck: (seriesCode: string) => void;
}> = React.memo(function NovelRow({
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

  return (
    <tr
      className={isSelected ? 'selected' : ''}
      onClick={() => onSelect(novel.seriesCode)}
    >
      <td onClick={(e) => e.stopPropagation()}>
        <input
          type="checkbox"
          checked={isChecked}
          onChange={() => onToggleCheck(novel.seriesCode)}
          aria-label={displayTitle}
        />
      </td>
      <td>
        <div className="row-gap" style={{ gap: 11 }}>
          {coverUrl ? (
            <img
              className="mini-cover"
              src={coverUrl}
              alt=""
              width={32}
              height={48}
              loading={eagerImage ? 'eager' : 'lazy'}
              decoding="async"
            />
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
});

const BookmeterRow: React.FC<{
  book: BookmeterBook;
  isSelected: boolean;
  eagerImage: boolean;
  onSelect: (bookId: string) => void;
}> = React.memo(function BookmeterRow({ book, isSelected, eagerImage, onSelect }) {
  const { t } = useI18n();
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
      className={isSelected ? 'selected' : ''}
      onClick={() => onSelect(book.bookId)}
    >
      <td />
      <td>
        <div className="row-gap" style={{ gap: 11 }}>
          {book.coverUrl ? (
            <img
              className="mini-cover"
              src={book.coverUrl}
              alt=""
              width={32}
              height={48}
              loading={eagerImage ? 'eager' : 'lazy'}
              decoding="async"
            />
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
});

export const BookList: React.FC<BookListProps> = React.memo(function BookList({
  novels,
  bookmeterBooks,
  coverMap,
  selectedCode,
  selectedBookmeterId,
  checkedCodes,
  scrollContainerRef,
  onSelect,
  onSelectBookmeter,
  onToggleCheck,
}) {
  const { t } = useI18n();
  const totalItems = novels.length + bookmeterBooks.length;
  const shouldVirtualize = totalItems > VIRTUALIZE_THRESHOLD;

  const wrapRef = useRef<HTMLDivElement>(null);
  const tbodyRef = useRef<HTMLTableSectionElement>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const [viewportHeight, setViewportHeight] = useState(760);
  const [tbodyOffsetTop, setTbodyOffsetTop] = useState(120);
  const [rowHeight, setRowHeight] = useState(DEFAULT_ROW_HEIGHT);

  const hasBatchBar = checkedCodes.size > 0;

  useEffect(() => {
    if (!shouldVirtualize) return;
    const wrapEl = wrapRef.current;
    const scrollEl =
      scrollContainerRef?.current || (wrapEl?.closest('.library-pane') as HTMLElement | null);
    if (!wrapEl || !scrollEl) return;

    const measure = () => {
      const nextViewportHeight = scrollEl.clientHeight;
      if (nextViewportHeight <= 0 || wrapEl.clientWidth <= 0) return;
      const targetEl = tbodyRef.current || wrapEl;
      const targetRect = targetEl.getBoundingClientRect();
      const scrollRect = scrollEl.getBoundingClientRect();
      setViewportHeight(nextViewportHeight);
      setTbodyOffsetTop(Math.max(0, targetRect.top - scrollRect.top + scrollEl.scrollTop));
      setScrollTop(scrollEl.scrollTop);
    };

    measure();

    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(measure);
      ro.observe(scrollEl);
    }

    let rafId = 0;
    const onScroll = () => {
      if (rafId) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = 0;
        setScrollTop(scrollEl.scrollTop);
      });
    };

    scrollEl.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      scrollEl.removeEventListener('scroll', onScroll);
      if (rafId) window.cancelAnimationFrame(rafId);
      ro?.disconnect();
    };
  }, [shouldVirtualize, scrollContainerRef, hasBatchBar]);

  useLayoutEffect(() => {
    if (!shouldVirtualize || !tbodyRef.current) return;
    const dataRow = tbodyRef.current.querySelector('tr:not([data-spacer="true"])') as HTMLElement | null;
    if (!dataRow) return;
    const measured = Math.round(dataRow.getBoundingClientRect().height);
    if (measured >= 44 && measured <= 140) {
      setRowHeight((prev) => (Math.abs(prev - measured) <= 2 ? prev : measured));
    }
  }, [shouldVirtualize, totalItems]);

  let rowsNode: React.ReactNode;
  if (!shouldVirtualize) {
    rowsNode = (
      <>
        {novels.map((novel, idx) => (
          <NovelRow
            key={`syosetu-${novel.seriesCode}`}
            novel={novel}
            coverUrl={coverMap[novel.seriesCode] ?? novel.coverUrl}
            isSelected={selectedCode === novel.seriesCode}
            isChecked={checkedCodes.has(novel.seriesCode)}
            eagerImage={idx < EAGER_ROW_COUNT}
            onSelect={onSelect}
            onToggleCheck={onToggleCheck}
          />
        ))}

        {bookmeterBooks.map((book, idx) => (
          <BookmeterRow
            key={`bm-${book.bookId}`}
            book={book}
            isSelected={selectedBookmeterId === book.bookId}
            eagerImage={novels.length + idx < EAGER_ROW_COUNT}
            onSelect={onSelectBookmeter}
          />
        ))}
      </>
    );
  } else {
    const relativeScrollTop = Math.max(0, scrollTop - tbodyOffsetTop);
    const startIndex = Math.max(0, Math.floor(relativeScrollTop / rowHeight) - OVERSCAN_ROWS);
    const endIndex = Math.min(
      totalItems,
      Math.ceil((relativeScrollTop + viewportHeight) / rowHeight) + OVERSCAN_ROWS
    );
    const topSpacer = startIndex * rowHeight;
    const bottomSpacer = Math.max(0, (totalItems - endIndex) * rowHeight);

    const visibleRows: React.ReactNode[] = [];
    for (let idx = startIndex; idx < endIndex; idx++) {
      if (idx < novels.length) {
        const novel = novels[idx];
        visibleRows.push(
          <NovelRow
            key={`syosetu-${novel.seriesCode}`}
            novel={novel}
            coverUrl={coverMap[novel.seriesCode] ?? novel.coverUrl}
            isSelected={selectedCode === novel.seriesCode}
            isChecked={checkedCodes.has(novel.seriesCode)}
            eagerImage={idx < EAGER_ROW_COUNT}
            onSelect={onSelect}
            onToggleCheck={onToggleCheck}
          />
        );
      } else {
        const book = bookmeterBooks[idx - novels.length];
        if (!book) continue;
        visibleRows.push(
          <BookmeterRow
            key={`bm-${book.bookId}`}
            book={book}
            isSelected={selectedBookmeterId === book.bookId}
            eagerImage={idx < EAGER_ROW_COUNT}
            onSelect={onSelectBookmeter}
          />
        );
      }
    }

    rowsNode = (
      <>
        {topSpacer > 0 && (
          <tr data-spacer="true" aria-hidden="true">
            <td colSpan={6} style={{ height: topSpacer, padding: 0, border: 'none' }} />
          </tr>
        )}
        {visibleRows}
        {bottomSpacer > 0 && (
          <tr data-spacer="true" aria-hidden="true">
            <td colSpan={6} style={{ height: bottomSpacer, padding: 0, border: 'none' }} />
          </tr>
        )}
      </>
    );
  }

  return (
    <div ref={wrapRef} className="book-table-wrap">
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
        <tbody ref={tbodyRef}>{rowsNode}</tbody>
      </table>
    </div>
  );
});
