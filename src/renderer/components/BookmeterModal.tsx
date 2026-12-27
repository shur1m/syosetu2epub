import React, { useState } from 'react';
import {
  BookMarked,
  BookOpen,
  CheckCircle2,
  ExternalLink,
  Heart,
  Layers,
  Loader2,
  LogIn,
  LogOut,
  RefreshCw,
  X,
} from 'lucide-react';
import { BookmeterAccountStatus } from '../../shared/types';
import { useI18n } from '../i18n/I18nContext';

interface BookmeterModalProps {
  status: BookmeterAccountStatus | null;
  autoSync: boolean;
  isSyncing: boolean;
  onClose: () => void;
  onSync: (userId?: string) => Promise<void>;
  onSignIn: () => Promise<void>;
  onSignOut: () => Promise<void>;
  onToggleAutoSync: (enabled: boolean) => Promise<void>;
  onOpenExternal: (url: string) => void;
}

export const BookmeterModal: React.FC<BookmeterModalProps> = ({
  status,
  autoSync,
  isSyncing,
  onClose,
  onSync,
  onSignIn,
  onSignOut,
  onToggleAutoSync,
  onOpenExternal,
}) => {
  const { t } = useI18n();
  const [userIdInput, setUserIdInput] = useState(status?.userId || '');
  const [signingIn, setSigningIn] = useState(false);
  const [error, setError] = useState<string | null>(null);

  React.useEffect(() => {
    if (status?.userId && !userIdInput) {
      setUserIdInput(status.userId);
    }
  }, [status?.userId]);

  const handleSyncClick = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await onSync(userIdInput.trim() || undefined);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleSignInClick = async () => {
    setError(null);
    setSigningIn(true);
    try {
      await onSignIn();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSigningIn(false);
    }
  };

  const counts = status?.counts || { read: 0, reading: 0, stacked: 0, wish: 0 };
  const lastSyncedFormatted = status?.lastSyncedAt
    ? new Date(status.lastSyncedAt).toLocaleString()
    : null;

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal modal-lg"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        id="bookmeter-modal"
      >
        <div className="modal-header">
          <h2>
            <BookMarked size={18} color="var(--accent-matcha)" />
            {t('bm.modalTitle')}
          </h2>
          <button type="button" className="icon-btn" aria-label={t('drawer.cancel')} onClick={onClose}>
            <X size={16} />
          </button>
        </div>

        <div className="modal-body">
          {/* Account & Sync Form */}
          <form className="section-card" onSubmit={handleSyncClick}>
            <div className="section-card-title">
              <span>{t('bm.accountSection')}</span>
              <span
                className={`badge ${
                  status?.isSignedIn
                    ? 'badge-soft-matcha'
                    : status?.userId
                    ? 'badge-soft-indigo'
                    : 'badge-soft-neutral'
                }`}
              >
                {status?.isSignedIn
                  ? t('bm.signedIn')
                  : status?.userId
                  ? t('bm.publicOnly')
                  : t('bm.notConnected')}
              </span>
            </div>

            {status?.userId && (
              <div className="row-between" style={{ flexWrap: 'wrap' }}>
                <div>
                  <div style={{ fontWeight: 600, fontSize: 14 }}>
                    {status.userName || `User #${status.userId}`}{' '}
                    <span className="mono muted" style={{ fontSize: 12 }}>
                      (ID: {status.userId})
                    </span>
                  </div>
                  <div className="muted" style={{ fontSize: 12 }}>
                    {lastSyncedFormatted
                      ? t('bm.lastSynced', { time: lastSyncedFormatted })
                      : t('bm.neverSynced')}
                  </div>
                </div>
                <button
                  type="button"
                  className="btn btn-xs"
                  onClick={() => onOpenExternal(`https://bookmeter.com/users/${status.userId}`)}
                >
                  <ExternalLink size={12} />
                  {t('bm.openProfile')}
                </button>
              </div>
            )}

            <div className="field">
              <label htmlFor="bookmeter-user-id-input">{t('bm.userIdLabel')}</label>
              <div className="row-gap">
                <input
                  id="bookmeter-user-id-input"
                  type="text"
                  className="input"
                  placeholder={t('bm.userIdPlaceholder')}
                  value={userIdInput}
                  onChange={(e) => setUserIdInput(e.target.value)}
                />
                <button
                  type="submit"
                  id="btn-bm-modal-sync"
                  className="btn btn-primary"
                  disabled={isSyncing || (!userIdInput.trim() && !status?.userId)}
                >
                  {isSyncing ? (
                    <Loader2 size={14} className="spin" />
                  ) : (
                    <RefreshCw size={14} />
                  )}
                  {isSyncing ? t('bm.syncing') : t('bm.syncNow')}
                </button>
              </div>
              <span className="muted" style={{ fontSize: 11.5 }}>
                {t('bm.userIdHint')}
              </span>
            </div>

            {error && (
              <div
                style={{
                  padding: '9px 12px',
                  borderRadius: 8,
                  background: 'var(--accent-vermilion-soft)',
                  color: 'var(--accent-vermilion)',
                  fontSize: 12.5,
                }}
              >
                {error}
              </div>
            )}

            <div className="row-between" style={{ flexWrap: 'wrap', paddingTop: 4 }}>
              <div className="muted" style={{ fontSize: 12, flex: '1 1 260px' }}>
                {t('bm.signInHint')}
              </div>
              {status?.isSignedIn ? (
                <button
                  type="button"
                  id="btn-bm-sign-out"
                  className="btn btn-sm btn-danger"
                  onClick={onSignOut}
                >
                  <LogOut size={13} />
                  {t('bm.signOutBtn')}
                </button>
              ) : (
                <button
                  type="button"
                  id="btn-bm-sign-in"
                  className="btn btn-sm btn-success"
                  disabled={signingIn}
                  onClick={handleSignInClick}
                >
                  {signingIn ? <Loader2 size={13} className="spin" /> : <LogIn size={13} />}
                  {t('bm.signInBtn')}
                </button>
              )}
            </div>
          </form>

          {/* Auto-sync toggle */}
          <div className="section-card">
            <label className="toggle-row">
              <span>
                {t('bm.autoSyncTitle')}
                <small>{t('bm.autoSyncSub')}</small>
              </span>
              <input
                id="toggle-bm-autosync"
                type="checkbox"
                checked={autoSync}
                onChange={(e) => onToggleAutoSync(e.target.checked)}
              />
            </label>
          </div>

          {/* 4-Shelf Synced Summary */}
          <div className="section-card">
            <div className="section-card-title">{t('bm.shelfCountsTitle')}</div>
            <div className="bm-shelf-stats-grid">
              <div className="bm-stat-pill">
                <BookOpen size={15} color="var(--accent-indigo)" />
                <div>
                  <div className="bm-stat-value">{counts.reading}</div>
                  <div className="bm-stat-label">{t('nav.reading')}</div>
                </div>
              </div>
              <div className="bm-stat-pill">
                <CheckCircle2 size={15} color="var(--accent-matcha)" />
                <div>
                  <div className="bm-stat-value">{counts.read}</div>
                  <div className="bm-stat-label">{t('nav.completed')}</div>
                </div>
              </div>
              <div className="bm-stat-pill">
                <Layers size={15} color="var(--accent-ochre)" />
                <div>
                  <div className="bm-stat-value">{counts.stacked}</div>
                  <div className="bm-stat-label">{t('nav.stacked')}</div>
                </div>
              </div>
              <div className="bm-stat-pill">
                <Heart size={15} color="var(--accent-vermilion)" />
                <div>
                  <div className="bm-stat-value">{counts.wish}</div>
                  <div className="bm-stat-label">{t('nav.wish')}</div>
                </div>
              </div>
            </div>
          </div>
        </div>

        <div className="modal-footer">
          <button type="button" className="btn btn-primary" onClick={onClose}>
            {t('koboModal.done')}
          </button>
        </div>
      </div>
    </div>
  );
};
