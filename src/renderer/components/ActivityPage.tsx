import React from 'react';
import {
  Activity,
  AlertCircle,
  BookMarked,
  BookOpen,
  CheckCircle2,
  Download,
  FolderInput,
  Loader2,
  Package,
  RefreshCw,
  Tablet,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import { DownloadTaskProgress } from '../../shared/types';
import { useI18n } from '../i18n/I18nContext';
import { TranslationKey } from '../i18n/translations';

export type ActivityTaskKind =
  | 'download'
  | 'build'
  | 'update_check'
  | 'bookmeter'
  | 'kobo'
  | 'import';

export interface ActivityTask {
  id: string;
  kind: ActivityTaskKind;
  title: string;
  detail?: string;
  status: 'running' | 'done' | 'error' | 'cancelled';
  phase?: DownloadTaskProgress['phase'];
  current?: number;
  total?: number;
  indeterminate?: boolean;
  seriesCode?: string;
  cancellable?: boolean;
  startedAt: number;
  finishedAt?: number;
  error?: string;
}

interface ActivityPageProps {
  tasks: ActivityTask[];
  ownedCodes: Set<string>;
  onCancelDownload: (seriesCode: string) => void;
  onOpenInLibrary: (seriesCode: string) => void;
  onDismissTask: (id: string) => void;
  onClearFinished: () => void;
}

const KIND_LABEL_KEY: Record<ActivityTaskKind, TranslationKey> = {
  download: 'activity.kind.download',
  build: 'activity.kind.build',
  update_check: 'activity.kind.updateCheck',
  bookmeter: 'activity.kind.bookmeter',
  kobo: 'activity.kind.kobo',
  import: 'activity.kind.import',
};

function renderKindIcon(kind: ActivityTaskKind) {
  switch (kind) {
    case 'download':
      return <Download size={15} />;
    case 'build':
      return <Package size={15} />;
    case 'update_check':
      return <RefreshCw size={15} />;
    case 'bookmeter':
      return <BookMarked size={15} />;
    case 'kobo':
      return <Tablet size={15} />;
    case 'import':
      return <FolderInput size={15} />;
  }
}

function formatTimeStamp(ts: number): string {
  try {
    return new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  } catch {
    return '';
  }
}

export const ActivityPage: React.FC<ActivityPageProps> = ({
  tasks,
  ownedCodes,
  onCancelDownload,
  onOpenInLibrary,
  onDismissTask,
  onClearFinished,
}) => {
  const { t } = useI18n();

  const runningTasks = tasks
    .filter((task) => task.status === 'running')
    .sort((a, b) => b.startedAt - a.startedAt);
  const finishedTasks = tasks
    .filter((task) => task.status !== 'running')
    .sort((a, b) => (b.finishedAt || b.startedAt) - (a.finishedAt || a.startedAt));

  const getPhaseLabel = (phase?: DownloadTaskProgress['phase']): string | null => {
    if (!phase) return null;
    if (phase === 'fetching_toc') return t('activity.phase.fetchingToc');
    if (phase === 'downloading') return t('activity.phase.downloading');
    if (phase === 'building') return t('activity.phase.building');
    return null;
  };

  return (
    <main className="discover-pane activity-pane">
      <div className="library-header" style={{ flexWrap: 'wrap' }}>
        <div>
          <h1 className="library-heading">{t('activity.title')}</h1>
          <div className="library-subtitle" role="status" aria-live="polite">
            {runningTasks.length > 0
              ? t('activity.subtitleActive', { count: runningTasks.length })
              : t('activity.subtitleIdle')}
          </div>
        </div>

        {finishedTasks.length > 0 && (
          <button
            type="button"
            id="btn-clear-finished-activity"
            className="btn btn-sm"
            onClick={onClearFinished}
          >
            <Trash2 size={13} />
            {t('activity.clearFinished')}
          </button>
        )}
      </div>

      {/* Active Downloads & Ongoing Requests */}
      <section className="activity-section" aria-label={t('activity.activeSection')}>
        <div className="activity-section-header">
          <div className="row-gap">
            <Activity size={16} style={{ color: 'var(--accent-indigo)' }} />
            <h2>{t('activity.activeSection')}</h2>
            <span className={`badge ${runningTasks.length > 0 ? 'badge-soft-indigo' : ''}`}>
              {runningTasks.length}
            </span>
          </div>
        </div>

        {runningTasks.length === 0 ? (
          <div className="activity-empty-card">
            <div className="empty-icon" style={{ marginBottom: 10 }}>
              <CheckCircle2 size={22} />
            </div>
            <h3>{t('activity.emptyTitle')}</h3>
            <p>{t('activity.emptyBody')}</p>
          </div>
        ) : (
          <div className="activity-list">
            {runningTasks.map((task) => {
              const hasDeterminate =
                !task.indeterminate &&
                typeof task.total === 'number' &&
                task.total > 0 &&
                typeof task.current === 'number';
              const clampedCurrent = hasDeterminate
                ? Math.min(task.total!, Math.max(0, task.current!))
                : 0;
              const pct = hasDeterminate
                ? Math.min(100, Math.round((clampedCurrent / task.total!) * 100))
                : null;
              const phaseLabel = getPhaseLabel(task.phase);
              const canOpenNovel = Boolean(task.seriesCode && ownedCodes.has(task.seriesCode));

              return (
                <article key={task.id} className="activity-card is-running">
                  <div className="activity-card-top">
                    <div className="activity-card-title-row">
                      <span className="activity-kind-icon" aria-hidden="true">
                        {renderKindIcon(task.kind)}
                      </span>
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div className="activity-title-line">
                          <strong className="activity-task-title">{task.title}</strong>
                          <span className="badge badge-soft-indigo">
                            {t(KIND_LABEL_KEY[task.kind])}
                          </span>
                          {phaseLabel && (
                            <span className="badge badge-soft-ochre">{phaseLabel}</span>
                          )}
                        </div>
                        {task.detail && (
                          <div className="activity-task-detail">{task.detail}</div>
                        )}
                      </div>
                    </div>

                    <div className="activity-card-actions">
                      {canOpenNovel && task.seriesCode && (
                        <button
                          type="button"
                          className="btn btn-xs"
                          onClick={() => onOpenInLibrary(task.seriesCode!)}
                        >
                          <BookOpen size={12} />
                          {t('discover.openInLibrary')}
                        </button>
                      )}
                      {task.cancellable && task.seriesCode && (
                        <button
                          type="button"
                          className="btn btn-xs btn-danger"
                          onClick={() => onCancelDownload(task.seriesCode!)}
                        >
                          <X size={12} />
                          {t('toast.cancel')}
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="activity-progress-wrap">
                    <div className="activity-progress-meta">
                      <span className="row-gap" style={{ gap: 6 }}>
                        <Loader2 size={12} className="spin" />
                        <span>
                          {hasDeterminate
                            ? `${clampedCurrent} / ${task.total}`
                            : t('activity.inProgress')}
                        </span>
                      </span>
                      <span className="mono">
                        {pct !== null ? `${pct}%` : formatTimeStamp(task.startedAt)}
                      </span>
                    </div>
                    {hasDeterminate ? (
                      <progress
                        className="activity-progress"
                        max={task.total}
                        value={clampedCurrent}
                        aria-label={`${task.title}: ${pct}%`}
                      />
                    ) : (
                      <progress
                        className="activity-progress"
                        aria-label={`${task.title}: ${t('activity.inProgress')}`}
                      />
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* Recently Finished */}
      {finishedTasks.length > 0 && (
        <section className="activity-section" aria-label={t('activity.recentSection')}>
          <div className="activity-section-header">
            <div className="row-gap">
              <h2>{t('activity.recentSection')}</h2>
              <span className="badge">{finishedTasks.length}</span>
            </div>
          </div>

          <div className="activity-list">
            {finishedTasks.map((task) => {
              const canOpenNovel = Boolean(task.seriesCode && ownedCodes.has(task.seriesCode));
              return (
                <article key={task.id} className={`activity-card is-${task.status}`}>
                  <div className="activity-card-top">
                    <div className="activity-card-title-row">
                      <span className={`activity-status-icon is-${task.status}`} aria-hidden="true">
                        {task.status === 'done' ? (
                          <CheckCircle2 size={16} />
                        ) : task.status === 'error' ? (
                          <AlertCircle size={16} />
                        ) : (
                          <XCircle size={16} />
                        )}
                      </span>
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div className="activity-title-line">
                          <strong className="activity-task-title">{task.title}</strong>
                          <span className="badge">{t(KIND_LABEL_KEY[task.kind])}</span>
                          <span
                            className={`badge ${
                              task.status === 'done'
                                ? 'badge-soft-matcha'
                                : task.status === 'error'
                                ? 'badge-soft-vermilion'
                                : 'badge-soft-ochre'
                            }`}
                          >
                            {task.status === 'done'
                              ? t('activity.status.done')
                              : task.status === 'error'
                              ? t('activity.status.error')
                              : t('activity.status.cancelled')}
                          </span>
                          {task.finishedAt && (
                            <span className="muted mono" style={{ fontSize: 11 }}>
                              {formatTimeStamp(task.finishedAt)}
                            </span>
                          )}
                        </div>
                        {(task.error || task.detail) && (
                          <div
                            className={`activity-task-detail ${
                              task.status === 'error' ? 'is-error' : ''
                            }`}
                          >
                            {task.error || task.detail}
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="activity-card-actions">
                      {canOpenNovel && task.seriesCode && (
                        <button
                          type="button"
                          className="btn btn-xs"
                          onClick={() => onOpenInLibrary(task.seriesCode!)}
                        >
                          <BookOpen size={12} />
                          {t('discover.openInLibrary')}
                        </button>
                      )}
                      <button
                        type="button"
                        className="icon-btn"
                        style={{ width: 24, height: 24 }}
                        aria-label={t('activity.dismiss')}
                        onClick={() => onDismissTask(task.id)}
                      >
                        <X size={13} />
                      </button>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      )}
    </main>
  );
};
