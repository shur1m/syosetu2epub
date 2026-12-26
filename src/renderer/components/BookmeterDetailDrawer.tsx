import React, { useEffect, useState } from 'react';
import {
  BookOpen,
  CheckCircle2,
  ExternalLink,
  Heart,
  Layers,
  Loader2,
  Save,
  Trash2,
  X,
} from 'lucide-react';
import { BookmeterBook, BookmeterShelf } from '../../shared/types';
import { useI18n } from '../i18n/I18nContext';
import { getBookmeterShelfBadgeClass } from '../utils/shelfMapping';

interface BookmeterDetailDrawerProps {
  book: BookmeterBook;
  isSignedIn: boolean;
  onClose: () => void;
  onUpdateShelf: (book: BookmeterBook, shelf: BookmeterShelf, review?: string) => Promise<void>;
  onRemove: (bookId: string) => Promise<void>;
  onOpenExternal: (url: string) => void;
}

const SHELF_OPTIONS: Array<{
  id: BookmeterShelf;
  labelKey: 'nav.reading' | 'nav.completed' | 'nav.stacked' | 'nav.wish';
  icon: React.ReactNode;
}> = [
  { id: 'reading', labelKey: 'nav.reading', icon: <BookOpen size={13} /> },
  { id: 'read', labelKey: 'nav.completed', icon: <CheckCircle2 size={13} /> },
  { id: 'stacked', labelKey: 'nav.stacked', icon: <Layers size={13} /> },
  { id: 'wish', labelKey: 'nav.wish', icon: <Heart size={13} /> },
];

export const BookmeterDetailDrawer: React.FC<BookmeterDetailDrawerProps> = ({
  book,
  isSignedIn,
  onClose,
  onUpdateShelf,
  onRemove,
  onOpenExternal,
}) => {
  const { t } = useI18n();
  const [shelf, setShelf] = useState<BookmeterShelf>(book.shelf);
  const [review, setReview] = useState<string>(book.review || '');
  const [saving, setSaving] = useState(false);
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setShelf(book.shelf);
    setReview(book.review || '');
    setImgFailed(false);
  }, [book.bookId, book.shelf, book.review]);

  const handleSave = async () => {
    setSaving(true);
    try {
      await onUpdateShelf(book, shelf, review.trim() || undefined);
    } finally {
      setSaving(false);
    }
  };

  return (
    <aside className="detail-drawer" id="bookmeter-detail-drawer" aria-label={book.title}>
      <div className="drawer-header">
        <span className="mono muted" style={{ fontSize: 12 }}>
          bookmeter.com/books/{book.bookId}
        </span>
        <div className="row-gap" style={{ gap: 4 }}>
          <button
            type="button"
            className="icon-btn"
            title={t('bm.openBook')}
            onClick={() => onOpenExternal(book.url)}
          >
            <ExternalLink size={15} />
          </button>
          <button
            type="button"
            id="btn-close-bm-drawer"
            className="icon-btn"
            aria-label={t('drawer.close')}
            onClick={onClose}
          >
            <X size={16} />
          </button>
        </div>
      </div>

      <div className="drawer-scroll">
        <div className="detail-hero">
          <div className="detail-cover-box">
            <div className="detail-cover-drop" style={{ cursor: 'default' }}>
              {book.coverUrl && !imgFailed ? (
                <img
                  className="book-cover-img"
                  src={book.coverUrl}
                  alt={book.title}
                  onError={() => setImgFailed(true)}
                />
              ) : (
                <div
                  className="book-cover-fallback"
                  style={{
                    background: 'linear-gradient(155deg, #2d5a40, #1b3627)',
                    color: '#f5f2e9',
                    padding: '12px 10px',
                  }}
                >
                  <div className="cover-kicker" style={{ color: '#a8d5ba', fontSize: 7.5, marginTop: 4 }}>
                    BOOKMETER
                  </div>
                  <div className="cover-title" style={{ fontSize: 11.5 }}>
                    {book.title}
                  </div>
                  <div className="cover-author" style={{ color: '#cbe6d4', fontSize: 9.5 }}>
                    {book.author}
                  </div>
                </div>
              )}
            </div>
          </div>

          <div className="detail-meta">
            <h2 className="detail-title">{book.title}</h2>
            <div className="detail-author">{book.author}</div>

            <div className="detail-badges">
              <span className="badge badge-soft-matcha">{t('bm.sourceBadge')}</span>
              <span className={`badge ${getBookmeterShelfBadgeClass(book.shelf)}`}>
                {t(
                  book.shelf === 'read'
                    ? 'nav.completed'
                    : book.shelf === 'reading'
                    ? 'nav.reading'
                    : book.shelf === 'stacked'
                    ? 'nav.stacked'
                    : 'nav.wish'
                )}
              </span>
              {book.pageCount && (
                <span className="badge badge-soft-neutral">
                  {t('bm.pages', { count: book.pageCount })}
                </span>
              )}
            </div>

            {(book.registrationsCount || book.reviewsCount) && (
              <div className="muted" style={{ fontSize: 11.5, marginTop: 4 }}>
                {book.registrationsCount
                  ? t('bm.registrations', { count: book.registrationsCount.toLocaleString() })
                  : ''}
                {book.registrationsCount && book.reviewsCount ? ' · ' : ''}
                {book.reviewsCount
                  ? t('bm.reviewsCount', { count: book.reviewsCount.toLocaleString() })
                  : ''}
              </div>
            )}

            <div style={{ marginTop: 'auto', paddingTop: 8 }}>
              <button
                type="button"
                className="btn btn-xs"
                onClick={() => onOpenExternal(book.url)}
              >
                <ExternalLink size={12} />
                {t('bm.openBook')}
              </button>
            </div>
          </div>
        </div>

        {/* 4-Shelf Switcher + Review Push */}
        <div className="section-card">
          <div className="section-card-title">
            <span>{t('bm.shelfLabel')}</span>
            <span className={`badge ${isSignedIn ? 'badge-soft-matcha' : 'badge-soft-neutral'}`}>
              {isSignedIn ? t('bm.signedIn') : t('bm.publicOnly')}
            </span>
          </div>

          <div className="bm-shelf-btn-grid">
            {SHELF_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                className={`btn btn-sm ${shelf === opt.id ? 'btn-primary' : ''}`}
                onClick={() => setShelf(opt.id)}
              >
                {opt.icon}
                {t(opt.labelKey)}
              </button>
            ))}
          </div>

          <div className="field" style={{ marginTop: 4 }}>
            <label htmlFor="bm-review-textarea">{t('bm.reviewLabel')}</label>
            <textarea
              id="bm-review-textarea"
              className="textarea"
              rows={4}
              placeholder={t('bm.reviewPlaceholder')}
              value={review}
              onChange={(e) => setReview(e.target.value)}
            />
          </div>

          <div className="muted" style={{ fontSize: 11.5, lineHeight: 1.5 }}>
            {isSignedIn ? t('bm.pushSignedInNote') : t('bm.pushLocalOnlyNote')}
          </div>

          <button
            type="button"
            id="btn-bm-save-push"
            className="btn btn-primary btn-sm"
            disabled={saving}
            onClick={handleSave}
          >
            {saving ? <Loader2 size={13} className="spin" /> : <Save size={13} />}
            {isSignedIn ? t('bm.saveAndPush') : t('bm.saveLocal')}
          </button>
        </div>

        <div style={{ marginTop: 'auto', paddingTop: 6 }}>
          <button
            type="button"
            className="btn btn-sm btn-danger"
            style={{ width: '100%' }}
            onClick={() => onRemove(book.bookId)}
          >
            <Trash2 size={13} />
            {t('bm.removeBook')}
          </button>
        </div>
      </div>
    </aside>
  );
};
