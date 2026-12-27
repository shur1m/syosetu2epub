import React from 'react';
import { X } from 'lucide-react';

export interface ToastMessage {
  id: string;
  kind: 'info' | 'success' | 'error';
  title: string;
  detail?: string;
}

interface ToastContainerProps {
  toasts: ToastMessage[];
  onDismissToast: (id: string) => void;
}

export const ToastContainer: React.FC<ToastContainerProps> = ({
  toasts,
  onDismissToast,
}) => {
  if (toasts.length === 0) return null;

  return (
    <div className="toast-stack" aria-live="polite">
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
