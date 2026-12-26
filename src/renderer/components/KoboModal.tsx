import React, { useEffect, useState } from 'react';
import {
  ArrowUpFromLine,
  CheckCircle2,
  FolderOpen,
  HardDrive,
  Loader2,
  RefreshCw,
  Send,
  Tablet,
  X,
} from 'lucide-react';
import {
  AppSettings,
  ExportFormat,
  KoboBookEntry,
  KoboDevice,
  NovelRecord,
} from '../../shared/types';

interface KoboModalProps {
  devices: KoboDevice[];
  novels: NovelRecord[];
  settings: AppSettings;
  onClose: () => void;
  onRescan: () => Promise<void>;
  onLoadKoboBooks: (mountPath: string) => Promise<KoboBookEntry[]>;
  onSendBooks: (seriesCodes: string[], mountPath: string, format: ExportFormat) => Promise<void>;
  onSyncProgress: (mountPath: string) => Promise<void>;
  onEject: (mountPath: string) => Promise<void>;
  onPickCustomMount: () => Promise<void>;
}

function formatGb(bytes?: number): string {
  if (!bytes || bytes <= 0) return '—';
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(1)} GB`;
}

export const KoboModal: React.FC<KoboModalProps> = ({
  devices,
  novels,
  settings,
  onClose,
  onRescan,
  onLoadKoboBooks,
  onSendBooks,
  onSyncProgress,
  onEject,
  onPickCustomMount,
}) => {
  const [selectedMount, setSelectedMount] = useState<string>(devices[0]?.mountPath || '');
  const [koboBooks, setKoboBooks] = useState<KoboBookEntry[]>([]);
  const [loadingBooks, setLoadingBooks] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [sendFormat, setSendFormat] = useState<ExportFormat>(
    settings.koboPreferKepub ? 'kepub' : 'epub'
  );
  const [selectedToSend, setSelectedToSend] = useState<Set<string>>(new Set());

  const activeDevice = devices.find((d) => d.mountPath === selectedMount) || devices[0];

  useEffect(() => {
    if (devices.length > 0 && !devices.some((d) => d.mountPath === selectedMount)) {
      setSelectedMount(devices[0].mountPath);
    }
  }, [devices, selectedMount]);

  useEffect(() => {
    if (!activeDevice) {
      setKoboBooks([]);
      return;
    }
    let cancelled = false;
    setLoadingBooks(true);
    onLoadKoboBooks(activeDevice.mountPath)
      .then((books) => {
        if (!cancelled) setKoboBooks(books);
      })
      .finally(() => {
        if (!cancelled) setLoadingBooks(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeDevice?.mountPath]);

  const downloadedNovels = novels.filter((n) => n.cachedChapters > 0);
  const outdatedOnKobo = downloadedNovels.filter(
    (n) => n.koboSync?.filePath && (n.koboSync.syncedChapters || 0) < n.cachedChapters
  );

  const usedPercent =
    activeDevice?.totalBytes && activeDevice?.freeBytes
      ? Math.round(
          ((activeDevice.totalBytes - activeDevice.freeBytes) / activeDevice.totalBytes) * 100
        )
      : 0;

  const toggleSelect = (code: string) => {
    setSelectedToSend((prev) => {
      const next = new Set(prev);
      if (next.has(code)) next.delete(code);
      else next.add(code);
      return next;
    });
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal modal-lg"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
      >
        <div className="modal-header">
          <h2>
            <Tablet size={18} />
            Kobo USB Manager
          </h2>
          <div className="row-gap">
            <button
              type="button"
              className="btn btn-sm"
              onClick={async () => {
                setBusyAction('rescan');
                await onRescan();
                setBusyAction(null);
              }}
            >
              <RefreshCw size={13} className={busyAction === 'rescan' ? 'spin' : ''} />
              Rescan USB
            </button>
            <button type="button" className="icon-btn" aria-label="Close Kobo Manager" onClick={onClose}>
              <X size={16} />
            </button>
          </div>
        </div>

        <div className="modal-body">
          {!activeDevice ? (
            <div className="empty-state" style={{ padding: '36px 20px' }}>
              <div className="empty-icon">
                <Tablet size={26} />
              </div>
              <h3>No Kobo eReader Detected</h3>
              <p>
                Connect your Kobo to your Mac or Windows PC with a USB data cable and tap{' '}
                <strong>Connect</strong> on your Kobo screen. It will appear automatically.
              </p>
              <div className="row-gap">
                <button type="button" className="btn btn-primary" onClick={onRescan}>
                  <RefreshCw size={14} />
                  Scan Again
                </button>
                <button type="button" className="btn" onClick={onPickCustomMount}>
                  <FolderOpen size={14} />
                  Select Kobo Folder Manually
                </button>
              </div>
            </div>
          ) : (
            <>
              {/* Device Info Card */}
              <div className="section-card">
                <div className="row-between">
                  <div className="row-gap">
                    <span className="status-dot online" />
                    <div>
                      <strong style={{ fontSize: 15 }}>{activeDevice.name}</strong>
                      <div className="muted" style={{ fontSize: 12 }}>
                        {activeDevice.mountPath}
                        {activeDevice.firmwareVersion ? ` · Firmware ${activeDevice.firmwareVersion}` : ''}
                      </div>
                    </div>
                  </div>

                  <div className="row-gap">
                    {activeDevice.hasDatabase && (
                      <button
                        type="button"
                        id="btn-kobo-sync-progress"
                        className="btn btn-sm"
                        disabled={busyAction !== null}
                        onClick={async () => {
                          setBusyAction('sync');
                          await onSyncProgress(activeDevice.mountPath);
                          const books = await onLoadKoboBooks(activeDevice.mountPath);
                          setKoboBooks(books);
                          setBusyAction(null);
                        }}
                      >
                        {busyAction === 'sync' ? (
                          <Loader2 size={13} className="spin" />
                        ) : (
                          <RefreshCw size={13} />
                        )}
                        Sync Reading Progress
                      </button>
                    )}

                    <button
                      type="button"
                      id="btn-kobo-eject"
                      className="btn btn-sm btn-danger"
                      disabled={busyAction !== null}
                      onClick={async () => {
                        setBusyAction('eject');
                        await onEject(activeDevice.mountPath);
                        setBusyAction(null);
                      }}
                    >
                      <ArrowUpFromLine size={13} />
                      Safely Eject
                    </button>
                  </div>
                </div>

                {activeDevice.totalBytes && (
                  <div style={{ marginTop: 4 }}>
                    <div className="progress-row" style={{ marginBottom: 4 }}>
                      <span className="row-gap" style={{ gap: 5 }}>
                        <HardDrive size={12} />
                        Storage ({usedPercent}% used)
                      </span>
                      <span>
                        {formatGb(activeDevice.freeBytes)} free of {formatGb(activeDevice.totalBytes)}
                      </span>
                    </div>
                    <div className="progress-bar" style={{ height: 6 }}>
                      <div className="progress-fill" style={{ width: `${usedPercent}%` }} />
                    </div>
                  </div>
                )}
              </div>

              {/* Quick Send Section */}
              <div className="section-card">
                <div className="row-between">
                  <div className="section-card-title">Send Books to Kobo</div>
                  <div className="row-gap">
                    <select
                      className="select-compact"
                      style={{ height: 28, fontSize: 12 }}
                      value={sendFormat}
                      onChange={(e) => setSendFormat(e.target.value as ExportFormat)}
                    >
                      <option value="kepub">KEPUB (.kepub.epub) — Recommended</option>
                      <option value="epub">Standard EPUB (.epub)</option>
                    </select>
                    {outdatedOnKobo.length > 0 && (
                      <button
                        type="button"
                        className="btn btn-sm btn-success"
                        disabled={busyAction !== null}
                        onClick={async () => {
                          setBusyAction('send-outdated');
                          await onSendBooks(
                            outdatedOnKobo.map((n) => n.seriesCode),
                            activeDevice.mountPath,
                            sendFormat
                          );
                          setBusyAction(null);
                        }}
                      >
                        <Send size={13} />
                        Update {outdatedOnKobo.length} Outdated
                      </button>
                    )}
                  </div>
                </div>

                <div style={{ maxHeight: 248, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 5, paddingBottom: 4 }}>
                  {downloadedNovels.length === 0 ? (
                    <div className="muted">Download chapters for a novel first to send it to Kobo.</div>
                  ) : (
                    downloadedNovels.map((novel) => {
                      const onDevice = Boolean(novel.koboSync?.filePath);
                      const needsUpdate =
                        onDevice && (novel.koboSync?.syncedChapters || 0) < novel.cachedChapters;
                      return (
                        <label
                          key={novel.seriesCode}
                          className="row-between"
                          style={{
                            padding: '6px 8px',
                            borderRadius: 6,
                            background: 'var(--bg-surface)',
                            border: '1px solid var(--border-subtle)',
                            cursor: 'pointer',
                          }}
                        >
                          <div className="row-gap" style={{ minWidth: 0 }}>
                            <input
                              type="checkbox"
                              checked={selectedToSend.has(novel.seriesCode)}
                              onChange={() => toggleSelect(novel.seriesCode)}
                            />
                            <div style={{ minWidth: 0 }}>
                              <div
                                style={{
                                  fontFamily: 'var(--font-serif)',
                                  fontWeight: 600,
                                  fontSize: 13,
                                  whiteSpace: 'nowrap',
                                  overflow: 'hidden',
                                  textOverflow: 'ellipsis',
                                }}
                              >
                                {novel.customTitle || novel.title}
                              </div>
                              <div className="muted" style={{ fontSize: 11.5 }}>
                                {novel.cachedChapters} chapters cached
                              </div>
                            </div>
                          </div>
                          <div>
                            {needsUpdate ? (
                              <span className="badge badge-soft-ochre">
                                Update ({novel.koboSync?.syncedChapters} → {novel.cachedChapters} ch)
                              </span>
                            ) : onDevice ? (
                              <span className="badge badge-soft-matcha">
                                <CheckCircle2 size={11} />
                                Synced
                              </span>
                            ) : (
                              <span className="badge badge-soft-neutral">Not on Kobo</span>
                            )}
                          </div>
                        </label>
                      );
                    })
                  )}
                </div>

                <div className="row-between">
                  <span className="muted" style={{ fontSize: 12 }}>
                    Target folder: <span className="mono">{settings.koboSubfolderTemplate || 'Syosetu'}</span>
                  </span>
                  <button
                    type="button"
                    id="btn-kobo-send-selected"
                    className="btn btn-primary btn-sm"
                    disabled={selectedToSend.size === 0 || busyAction !== null}
                    onClick={async () => {
                      setBusyAction('send');
                      await onSendBooks(Array.from(selectedToSend), activeDevice.mountPath, sendFormat);
                      setSelectedToSend(new Set());
                      setBusyAction(null);
                    }}
                  >
                    {busyAction === 'send' ? <Loader2 size={13} className="spin" /> : <Send size={13} />}
                    Send Selected ({selectedToSend.size})
                  </button>
                </div>
              </div>

              {/* Books detected in KoboReader.sqlite */}
              {activeDevice.hasDatabase && (
                <div className="section-card">
                  <div className="section-card-title">
                    <span>Detected in Kobo Database ({koboBooks.length})</span>
                    {loadingBooks && <Loader2 size={12} className="spin" />}
                  </div>
                  {koboBooks.length === 0 ? (
                    <div className="muted">No sideloaded books found in KoboReader.sqlite yet.</div>
                  ) : (
                    <div style={{ maxHeight: 180, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 6 }}>
                      {koboBooks.slice(0, 40).map((kb) => (
                        <div key={kb.contentId} className="row-between" style={{ fontSize: 12.5 }}>
                          <span
                            style={{
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              whiteSpace: 'nowrap',
                              maxWidth: '58%',
                            }}
                            title={kb.filePath || kb.title}
                          >
                            {kb.title}
                          </span>
                          <div className="row-gap" style={{ gap: 6 }}>
                            {kb.matchedSeriesCode && (
                              <span className="badge badge-soft-indigo">Matched</span>
                            )}
                            {kb.detectedChapter && (
                              <span className="badge badge-soft-neutral mono">
                                Ch. {kb.detectedChapter}
                              </span>
                            )}
                            <span className="mono" style={{ fontSize: 12, minWidth: 34, textAlign: 'right' }}>
                              {kb.readStatus === 2 ? '100%' : `${kb.percentRead}%`}
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </div>

        <div className="modal-footer">
          <button type="button" className="btn" onClick={onClose}>
            Done
          </button>
        </div>
      </div>
    </div>
  );
};
