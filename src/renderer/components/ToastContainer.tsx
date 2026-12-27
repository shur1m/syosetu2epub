import React from 'react';
import { Loader2, X } from 'lucide-react';
import { DownloadTaskProgress } from '../../shared/types';
import { useI18n } from '../i18n/I18nContext';

export interface ToastMessage {
  id: string;
  kind: 'info' | 'success' | 'error';
  title: string;
  detail?: string;
}

interface ToastContainerProps {
  activeDownloads: DownloadTaskProgress[];
  toasts: ToastMessage[];
  onCancelDownload: (seriesCode: string) => void;
  onDismissToast: (id: string) => void;
}

export const ToastContainer: React.FC<ToastContainerProps> = ({
  activeDownloads,
  toasts,
  onCancelDownload,
  onDismissToast,
}) => {
  const { t } = useI18n();
  if (activeDownloads.length === 0 && toasts.length === 0) return null;

  return (
    <div className="toast-stack" aria-live="polite">
      {activeDownloads.map((dl) => {
        const pct = dl.total > 0 ? Math.min(100, Math.round((dl.current / dl.total) * 100)) : 0;
        return (
          <div key={dl.taskId} className="toast-card info">
            <div className="toast-row">
              <div className="row-gap" style={{ minWidth: 0 }}>
                <Loader2 size={14} className="spin" style={{ flexShrink: 0 }} />
                <strong
                  style={{
                    fontFamily: 'var(--font-serif)',
                    fontSize: 13,
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {dl.title}
                </strong>
              </div>
              <button
                type="button"
                className="btn btn-xs btn-ghost"
                onClick={() => onCancelDownload(dl.seriesCode)}
              >
                {t('toast.cancel')}
              </button>
            </div>
            <div className="muted" style={{ fontSize: 11.5 }}>
              {dl.message}
            </div>
            <div className="progress-bar">
              <div className="progress-fill" style={{ width: `${pct}%` }} />
            </div>
          </div>
        );
      })}

      {toasts.map((toast) => (
        <div key={toast.id} className={`toast-card ${toast.kind}`}>
          <div className="toast-row">
            <div>
              <div style={{ fontWeight: 600, fontSize: 13 }}>{toast.title}</div>
              {toast.detail && (
                <div className="muted" style={{ fontSize: 12, marginTop: 2 }}>
                  {toast.detail}
                </div>
              )}
            </div>
            <button
              type="button"
              className="icon-btn"
              style={{ width: 22, height: 22 }}
              onClick={() => onDismissToast(toast.id)}
            >
              <X size={13} />
            </button>
          </div>
        </div>
      ))}
    </div>
  );
};
