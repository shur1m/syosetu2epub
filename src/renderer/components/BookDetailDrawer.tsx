import React, { useState } from 'react';
import {
  BookOpen,
  CheckCircle2,
  Download,
  ExternalLink,
  FileDown,
  FolderOpen,
  Image as ImageIcon,
  Link as LinkIcon,
  Minus,
  Plus,
  RefreshCw,
  Send,
  Sparkles,
  Star,
  Tablet,
  Trash2,
  X,
} from 'lucide-react';
import {
  CoverPalette,
  ExportFormat,
  KoboDevice,
  NovelBuildOptions,
  NovelRecord,
  ReadingStatus,
} from '../../shared/types';
import { useI18n } from '../i18n/I18nContext';
import { COVER_THEMES, getCoverTheme, renderCoverCanvasDataUrl } from '../utils/coverRenderer';
import { getNovelCanonicalShelf } from '../utils/shelfMapping';

interface BookDetailDrawerProps {
  novel: NovelRecord;
  coverUrl?: string;
  koboDevices: KoboDevice[];
  isDownloading: boolean;
  onClose: () => void;
  onUpdateMeta: (seriesCode: string, patch: Partial<NovelRecord>) => Promise<void>;
  onContinueDownload: (
    seriesCode: string,
    mode: 'all_new' | 'more_n' | 'range',
    opts?: { moreCount?: number; minChapter?: number; maxChapter?: number }
  ) => Promise<void>;
  onCheckUpdates: (seriesCode: string) => Promise<void>;
  onRebuild: (
    seriesCode: string,
    format: ExportFormat,
    range?: { minChapter?: number; maxChapter?: number }
  ) => Promise<void>;
  onExportAs: (
    seriesCode: string,
    format: ExportFormat,
    range?: { minChapter?: number; maxChapter?: number }
  ) => Promise<void>;
  onSendToKobo: (seriesCode: string, mountPath: string, format?: ExportFormat) => Promise<void>;
  onSyncKoboProgress: (mountPath: string) => Promise<void>;
  onPickCover: (seriesCode: string) => Promise<void>;
  onSetCoverDataUrl: (seriesCode: string, dataUrl: string) => Promise<void>;
  onSetCoverUrl: (seriesCode: string, imageUrl: string) => Promise<void>;
  onRemoveCover: (seriesCode: string) => Promise<void>;
  onRevealFile: (filePath: string) => Promise<void>;
  onOpenExternal: (url: string) => Promise<void>;
  onOpenReader: (seriesCode: string, chapterIndex: number) => void;
  onClearCache: (seriesCode: string) => Promise<void>;
  onDelete: (seriesCode: string, deleteFiles: boolean) => Promise<void>;
}

type DetailTab = 'chapters' | 'format' | 'details';

export const BookDetailDrawer: React.FC<BookDetailDrawerProps> = ({
  novel,
  coverUrl,
  koboDevices,
  isDownloading,
  onClose,
  onUpdateMeta,
  onContinueDownload,
  onCheckUpdates,
  onRebuild,
  onExportAs,
  onSendToKobo,
  onSyncKoboProgress,
  onPickCover,
  onSetCoverDataUrl,
  onSetCoverUrl,
  onRemoveCover,
  onRevealFile,
  onOpenExternal,
  onOpenReader,
  onClearCache,
  onDelete,
}) => {
  const { t } = useI18n();
  const [tab, setTab] = useState<DetailTab>('chapters');
  const [moreCount, setMoreCount] = useState<number>(10);
  const [rangeMin, setRangeMin] = useState<string>('1');
  const [rangeMax, setRangeMax] = useState<string>(String(Math.max(1, novel.cachedChapters)));
  const [isDraggingCover, setIsDraggingCover] = useState(false);
  const [showCoverUrlInput, setShowCoverUrlInput] = useState(false);
  const [coverUrlDraft, setCoverUrlDraft] = useState('');
  const [shelfDraft, setShelfDraft] = useState('');
  const [customTitleDraft, setCustomTitleDraft] = useState(novel.customTitle || '');
  const [notesDraft, setNotesDraft] = useState(novel.notes || '');
  const [chapterDraft, setChapterDraft] = useState(String(novel.currentChapter));
  const [confirmClearCache, setConfirmClearCache] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  React.useEffect(() => {
    setChapterDraft(String(novel.currentChapter));
  }, [novel.seriesCode, novel.currentChapter]);

  React.useEffect(() => {
    setCustomTitleDraft(novel.customTitle || '');
    setNotesDraft(novel.notes || '');
    setRangeMax(String(Math.max(1, novel.cachedChapters || novel.totalRemoteChapters)));
    setConfirmClearCache(false);
    setConfirmDelete(false);
  }, [novel.seriesCode, novel.customTitle, novel.notes, novel.cachedChapters, novel.totalRemoteChapters]);

  const displayTitle = novel.customTitle || novel.title;
  const theme = getCoverTheme(novel.coverPalette);
  const highestCachedIndex =
    novel.chapters.length > 0
      ? novel.chapters.reduce((max, ch) => (ch.cached && ch.index > max ? ch.index : max), 0)
      : novel.cachedChapters;
  const newChapters = Math.max(0, novel.totalRemoteChapters - highestCachedIndex);
  const totalDenom = Math.max(novel.cachedChapters, novel.totalRemoteChapters, 1);
  const primaryKobo = koboDevices[0];
  const koboOutdated =
    Boolean(novel.koboSync?.filePath) && (novel.koboSync?.syncedChapters || 0) < novel.cachedChapters;

  const handleCoverDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDraggingCover(false);
    const file = e.dataTransfer.files?.[0];
    if (!file || !file.type.startsWith('image/')) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        onSetCoverDataUrl(novel.seriesCode, reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleGenerateCover = async (palette: CoverPalette) => {
    const dataUrl = renderCoverCanvasDataUrl({
      title: displayTitle,
      author: novel.author,
      seriesCode: novel.seriesCode,
      palette,
    });
    await onUpdateMeta(novel.seriesCode, { coverPalette: palette });
    if (dataUrl) {
      await onSetCoverDataUrl(novel.seriesCode, dataUrl);
    }
  };

  const handleBuildOptionChange = (patch: Partial<NovelBuildOptions>) => {
    onUpdateMeta(novel.seriesCode, {
      buildOptions: {
        ...novel.buildOptions,
        ...patch,
      },
    });
  };

  const handleAddShelf = () => {
    const cleaned = shelfDraft.trim();
    if (!cleaned) return;
    const next = Array.from(new Set([...novel.shelves, cleaned]));
    onUpdateMeta(novel.seriesCode, { shelves: next });
    setShelfDraft('');
  };

  const handleRemoveShelf = (shelf: string) => {
    onUpdateMeta(novel.seriesCode, {
      shelves: novel.shelves.filter((s) => s !== shelf),
    });
  };

  const commitChapterDraft = () => {
    const trimmed = chapterDraft.trim();
    if (trimmed === '') {
      setChapterDraft(String(novel.currentChapter));
      return;
    }
    const parsed = parseInt(trimmed, 10);
    if (Number.isNaN(parsed)) {
      setChapterDraft(String(novel.currentChapter));
      return;
    }
    const clamped = Math.max(0, Math.min(totalDenom, parsed));
    setChapterDraft(String(clamped));
    if (clamped !== novel.currentChapter) {
      onUpdateMeta(novel.seriesCode, { currentChapter: clamped });
    }
  };

  const parsedRange = () => {
    const min = Math.max(1, parseInt(rangeMin, 10) || 1);
    const max = Math.max(min, parseInt(rangeMax, 10) || novel.cachedChapters || 1);
    return { minChapter: min, maxChapter: max };
  };

  return (
    <aside className="detail-drawer" aria-label={displayTitle}>
      <div className="drawer-header">
        <span className="mono muted" style={{ fontSize: 12 }}>
          {novel.sourceSite}.syosetu.com/{novel.seriesCode}
        </span>
        <div className="row-gap" style={{ gap: 4 }}>
          <button
            type="button"
            className="icon-btn"
            title={t('drawer.openSyosetu')}
            onClick={() => onOpenExternal(novel.url)}
          >
            <ExternalLink size={15} />
          </button>
          <button
            type="button"
            className="icon-btn"
            title={t('drawer.checkUpdates')}
            onClick={() => onCheckUpdates(novel.seriesCode)}
          >
            <RefreshCw size={15} />
          </button>
          <button
            type="button"
            id="btn-close-drawer"
            className="icon-btn"
            aria-label={t('drawer.close')}
            title={t('drawer.close')}
            onClick={onClose}
          >
            <X size={16} />
          </button>
        </div>
      </div>

      <div className="drawer-scroll">
        <div className="detail-hero">
          <div className="detail-cover-box">
            <div
              className={`detail-cover-drop ${isDraggingCover ? 'dragging' : ''}`}
              onDragOver={(e) => {
                e.preventDefault();
                setIsDraggingCover(true);
              }}
              onDragLeave={() => setIsDraggingCover(false)}
              onDrop={handleCoverDrop}
              onClick={() => onPickCover(novel.seriesCode)}
              title={t('drawer.setCover')}
            >
              {coverUrl ? (
                <img className="book-cover-img" src={coverUrl} alt={displayTitle} />
              ) : (
                <div
                  className="book-cover-fallback"
                  style={{
                    background: `linear-gradient(155deg, ${theme.bgTop}, ${theme.bgBottom})`,
                    color: theme.text,
                    padding: '12px 10px',
                  }}
                >
                  <div className="cover-kicker" style={{ color: theme.accent, fontSize: 7.5, marginTop: 4 }}>
                    SYOSETU
                  </div>
                  <div className="cover-title" style={{ fontSize: 11.5 }}>
                    {displayTitle}
                  </div>
                  <div className="cover-author" style={{ color: theme.subtext, fontSize: 9.5 }}>
                    {novel.author}
                  </div>
                </div>
              )}
              <div className="detail-cover-overlay">
                <ImageIcon size={18} />
                <span>{t('drawer.setCover')}</span>
                <span style={{ fontSize: 10, opacity: 0.8 }}>{t('drawer.clickOrDrop')}</span>
              </div>
            </div>

            <div className="row-gap" style={{ gap: 4, justifyContent: 'center' }}>
              <button
                type="button"
                className="btn btn-xs"
                style={{ flex: 1, padding: '0 4px' }}
                title={t('drawer.coverUrlTitle')}
                onClick={() => setShowCoverUrlInput((v) => !v)}
              >
                <LinkIcon size={11} />
                {t('drawer.url')}
              </button>
              {coverUrl && (
                <button
                  type="button"
                  className="btn btn-xs btn-danger"
                  style={{ padding: '0 6px' }}
                  title={t('drawer.removeCover')}
                  onClick={() => onRemoveCover(novel.seriesCode)}
                >
                  <X size={11} />
                </button>
              )}
            </div>
          </div>

          <div className="detail-meta">
            <h2 className="detail-title">{displayTitle}</h2>
            <div className="detail-author">{novel.author}</div>

            <div className="detail-badges">
              <span className="badge badge-soft-neutral">
                {t('drawer.chaptersCount', {
                  cached: novel.cachedChapters,
                  total: novel.totalRemoteChapters,
                })}
              </span>
              {novel.publicationStatus === 'completed' && (
                <span className="badge badge-soft-matcha">{t('pub.completed')}</span>
              )}
              {novel.publicationStatus === 'ongoing' && (
                <span className="badge badge-soft-indigo">{t('pub.ongoing')}</span>
              )}
              {newChapters > 0 && getNovelCanonicalShelf(novel) !== 'read' && (
                <span className="badge badge-soft-vermilion">
                  {t('badge.newChapters', { count: newChapters })}
                </span>
              )}
            </div>

            <div style={{ marginTop: 'auto', paddingTop: 6 }}>
              <div
                className="muted"
                style={{ fontSize: 11, marginBottom: 5, display: 'flex', alignItems: 'center', gap: 4 }}
              >
                <Sparkles size={11} />
                <span>{t('drawer.generateCover')}</span>
              </div>
              <div className="palette-row">
                {COVER_THEMES.map((th) => (
                  <button
                    key={th.id}
                    type="button"
                    className={`palette-swatch ${novel.coverPalette === th.id ? 'active' : ''}`}
                    style={{ background: `linear-gradient(135deg, ${th.bgTop}, ${th.bgBottom})` }}
                    title={th.label}
                    onClick={() => handleGenerateCover(th.id)}
                  />
                ))}
              </div>
            </div>
          </div>
        </div>

        {showCoverUrlInput && (
          <div className="section-card">
            <div className="section-card-title">{t('drawer.coverUrlTitle')}</div>
            <div className="row-gap">
              <input
                type="url"
                className="input"
                placeholder="https://example.com/cover.jpg"
                value={coverUrlDraft}
                onChange={(e) => setCoverUrlDraft(e.target.value)}
              />
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={async () => {
                  if (!coverUrlDraft.trim()) return;
                  await onSetCoverUrl(novel.seriesCode, coverUrlDraft.trim());
                  setCoverUrlDraft('');
                  setShowCoverUrlInput(false);
                }}
              >
                {t('drawer.fetch')}
              </button>
            </div>
          </div>
        )}

        {/* Reading Progress Card */}
        <div className="section-card">
          <div className="section-card-title">
            <span>{t('drawer.readingProgress')}</span>
            <div className="row-gap" style={{ gap: 8 }}>
              {primaryKobo && primaryKobo.hasDatabase && (
                <button
                  type="button"
                  id="btn-drawer-sync-kobo"
                  className="btn btn-xs"
                  style={{ textTransform: 'none', letterSpacing: 0 }}
                  onClick={() => onSyncKoboProgress(primaryKobo.mountPath)}
                >
                  <RefreshCw size={11} />
                  {t('drawer.syncKobo')}
                </button>
              )}
              <span>{novel.readingPercent}%</span>
            </div>
          </div>

          <div className="progress-bar" style={{ height: 6 }}>
            <div
              className={`progress-fill ${novel.readingStatus === 'completed' ? 'done' : ''}`}
              style={{ width: `${Math.min(100, novel.readingPercent)}%` }}
            />
          </div>

          <div className="row-between" style={{ flexWrap: 'wrap' }}>
            <select
              id="detail-reading-status"
              className="select-compact"
              style={{ height: 30 }}
              value={
                novel.readingStatus === 'unread'
                  ? novel.cachedChapters > 0
                    ? 'stacked'
                    : 'wish'
                  : novel.readingStatus
              }
              onChange={(e) =>
                onUpdateMeta(novel.seriesCode, { readingStatus: e.target.value as ReadingStatus })
              }
            >
              <option value="reading">{t('status.reading')}</option>
              <option value="completed">{t('status.completed')}</option>
              <option value="stacked">{t('status.stacked')}</option>
              <option value="wish">{t('status.wish')}</option>
              <option value="on_hold">{t('status.on_hold')}</option>
              <option value="dropped">{t('status.dropped')}</option>
            </select>

            <div className="progress-stepper">
              <button
                type="button"
                className="btn btn-xs"
                disabled={novel.currentChapter <= 0}
                onClick={() =>
                  onUpdateMeta(novel.seriesCode, {
                    currentChapter: Math.max(0, novel.currentChapter - 1),
                  })
                }
              >
                <Minus size={12} />
              </button>
              <input
                type="number"
                className="stepper-input"
                min={0}
                max={totalDenom}
                value={chapterDraft}
                onChange={(e) => setChapterDraft(e.target.value)}
                onBlur={commitChapterDraft}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    commitChapterDraft();
                    e.currentTarget.blur();
                  } else if (e.key === 'Escape') {
                    setChapterDraft(String(novel.currentChapter));
                    e.currentTarget.blur();
                  }
                }}
                aria-label={t('drawer.readingProgress')}
              />
              <button
                type="button"
                id="btn-step-chapter-up"
                className="btn btn-xs"
                disabled={novel.currentChapter >= totalDenom}
                onClick={() =>
                  onUpdateMeta(novel.seriesCode, {
                    currentChapter: Math.min(totalDenom, novel.currentChapter + 1),
                  })
                }
              >
                <Plus size={12} />
              </button>
            </div>
          </div>

          <div className="row-between">
            <div className="row-gap" style={{ gap: 2 }}>
              {[1, 2, 3, 4, 5].map((star) => (
                <button
                  key={star}
                  type="button"
                  className="icon-btn"
                  style={{ width: 24, height: 24 }}
                  onClick={() =>
                    onUpdateMeta(novel.seriesCode, {
                      rating: novel.rating === star ? undefined : star,
                    })
                  }
                >
                  <Star
                    size={14}
                    fill={(novel.rating || 0) >= star ? 'var(--accent-ochre)' : 'none'}
                    color={(novel.rating || 0) >= star ? 'var(--accent-ochre)' : 'var(--ink-muted)'}
                  />
                </button>
              ))}
            </div>

            {novel.cachedChapters > 0 && (
              <button
                type="button"
                id="btn-open-reader"
                className="btn btn-xs"
                onClick={() =>
                  onOpenReader(
                    novel.seriesCode,
                    Math.max(1, Math.min(novel.cachedChapters, novel.currentChapter || 1))
                  )
                }
              >
                <BookOpen size={12} />
                {t('drawer.readChapter', {
                  chapter: Math.max(1, Math.min(novel.cachedChapters, novel.currentChapter || 1)),
                })}
              </button>
            )}
          </div>
        </div>

        {/* Download, Build & Kobo Actions */}
        <div className="section-card">
          <div className="section-card-title">
            <span>{t('drawer.downloadSection')}</span>
            <span className="mono">{novel.buildOptions.preferredFormat.toUpperCase()}</span>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div className="row-gap">
              <button
                type="button"
                id="btn-download-all-new"
                className="btn btn-primary btn-sm"
                style={{ flex: 1 }}
                disabled={isDownloading}
                onClick={() => onContinueDownload(novel.seriesCode, 'all_new')}
              >
                <Download size={14} />
                {newChapters > 0
                  ? t('drawer.downloadNew', { count: newChapters })
                  : novel.cachedChapters === 0
                  ? t('drawer.downloadAll')
                  : t('drawer.syncAll')}
              </button>
            </div>

            <div className="row-gap">
              <span className="muted" style={{ fontSize: 12 }}>
                {t('drawer.next')}
              </span>
              <input
                type="number"
                min={1}
                max={500}
                className="stepper-input"
                style={{ width: 58, height: 28 }}
                value={moreCount}
                onChange={(e) => setMoreCount(Math.max(1, parseInt(e.target.value, 10) || 10))}
              />
              <button
                type="button"
                className="btn btn-sm"
                style={{ flex: 1 }}
                disabled={isDownloading}
                onClick={() => onContinueDownload(novel.seriesCode, 'more_n', { moreCount })}
              >
                {t('drawer.continueMore', { count: moreCount })}
              </button>
            </div>

            {primaryKobo ? (
              <button
                type="button"
                id="btn-send-kobo"
                className="btn btn-success btn-sm"
                disabled={novel.cachedChapters === 0 || isDownloading}
                onClick={() => onSendToKobo(novel.seriesCode, primaryKobo.mountPath)}
              >
                <Send size={14} />
                {koboOutdated
                  ? t('drawer.updateOnKobo', { device: primaryKobo.name, count: novel.cachedChapters })
                  : novel.koboSync?.filePath
                  ? t('drawer.resendToKobo', { device: primaryKobo.name })
                  : t('drawer.sendToKobo', { device: primaryKobo.name })}
              </button>
            ) : (
              <div className="muted" style={{ fontSize: 12, display: 'flex', alignItems: 'center', gap: 6 }}>
                <Tablet size={13} />
                <span>{t('drawer.plugInKoboHint')}</span>
              </div>
            )}

            <div className="row-gap">
              <button
                type="button"
                className="btn btn-sm"
                style={{ flex: 1 }}
                disabled={novel.cachedChapters === 0}
                onClick={() => onRebuild(novel.seriesCode, novel.buildOptions.preferredFormat)}
              >
                <RefreshCw size={13} />
                {t('drawer.rebuild')}
              </button>
              <button
                type="button"
                className="btn btn-sm"
                style={{ flex: 1 }}
                disabled={novel.cachedChapters === 0}
                onClick={() => onExportAs(novel.seriesCode, novel.buildOptions.preferredFormat)}
              >
                <FileDown size={13} />
                {t('drawer.export')}
              </button>
              {(novel.kepubPath || novel.epubPath) && (
                <button
                  type="button"
                  className="btn btn-sm"
                  title={t('drawer.revealFolder')}
                  onClick={() => onRevealFile((novel.kepubPath || novel.epubPath)!)}
                >
                  <FolderOpen size={13} />
                </button>
              )}
            </div>

            {(novel.cachedChapters > 0 || Boolean(novel.epubPath) || Boolean(novel.kepubPath)) && (
              !confirmClearCache ? (
                <button
                  type="button"
                  id="btn-clear-cache-epub"
                  className="btn btn-sm btn-danger"
                  disabled={isDownloading}
                  onClick={() => setConfirmClearCache(true)}
                >
                  <Trash2 size={13} />
                  {t('drawer.clearCacheAndEpub')}
                </button>
              ) : (
                <div className="section-card" style={{ borderColor: 'var(--accent-vermilion)' }}>
                  <div style={{ fontSize: 12, lineHeight: 1.5 }}>
                    {t('drawer.confirmClearCache', { title: displayTitle })}
                  </div>
                  <div className="row-gap">
                    <button
                      type="button"
                      id="btn-confirm-clear-cache-epub"
                      className="btn btn-xs btn-danger"
                      disabled={isDownloading}
                      onClick={async () => {
                        await onClearCache(novel.seriesCode);
                        setConfirmClearCache(false);
                      }}
                    >
                      {t('drawer.confirmClearCacheBtn')}
                    </button>
                    <button
                      type="button"
                      className="btn btn-xs btn-ghost"
                      onClick={() => setConfirmClearCache(false)}
                    >
                      {t('drawer.cancel')}
                    </button>
                  </div>
                </div>
              )
            )}
          </div>
        </div>

        {/* Tabs */}
        <div className="tabs-row" role="tablist">
          <button
            type="button"
            role="tab"
            className={`tab-btn ${tab === 'chapters' ? 'active' : ''}`}
            onClick={() => setTab('chapters')}
          >
            {t('drawer.tab.chapters', { count: novel.chapters.length })}
          </button>
          <button
            type="button"
            role="tab"
            className={`tab-btn ${tab === 'format' ? 'active' : ''}`}
            onClick={() => setTab('format')}
          >
            {t('drawer.tab.format')}
          </button>
          <button
            type="button"
            role="tab"
            className={`tab-btn ${tab === 'details' ? 'active' : ''}`}
            onClick={() => setTab('details')}
          >
            {t('drawer.tab.details')}
          </button>
        </div>

        {tab === 'chapters' && (
          <div className="chapter-list">
            {novel.chapters.length === 0 ? (
              <div className="muted" style={{ padding: 12 }}>
                {t('drawer.noChapters')}
              </div>
            ) : (
              novel.chapters.map((ch, idx) => {
                const prevArc = idx > 0 ? novel.chapters[idx - 1].arc : undefined;
                const showArc = ch.arc && ch.arc !== prevArc;
                const isRead = ch.index <= novel.currentChapter;

                return (
                  <React.Fragment key={ch.index}>
                    {showArc && <div className="chapter-arc-header">{ch.arc}</div>}
                    <div className={`chapter-row ${isRead ? 'read' : ''}`}>
                      <span className="chapter-num">#{ch.index}</span>
                      <span className="chapter-title-text" title={ch.title}>
                        {ch.title}
                      </span>
                      {ch.cached && (
                        <button
                          type="button"
                          className="btn btn-xs btn-ghost"
                          onClick={() => onOpenReader(novel.seriesCode, ch.index)}
                        >
                          <BookOpen size={12} />
                        </button>
                      )}
                      <button
                        type="button"
                        className="btn btn-xs btn-ghost"
                        onClick={() => onUpdateMeta(novel.seriesCode, { currentChapter: ch.index })}
                      >
                        <CheckCircle2
                          size={13}
                          color={isRead ? 'var(--accent-matcha)' : 'var(--ink-muted)'}
                        />
                      </button>
                    </div>
                  </React.Fragment>
                );
              })
            )}
          </div>
        )}

        {tab === 'format' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div className="field">
              <label>{t('drawer.formatLabel')}</label>
              <select
                className="select-compact"
                value={novel.buildOptions.preferredFormat}
                onChange={(e) =>
                  handleBuildOptionChange({ preferredFormat: e.target.value as ExportFormat })
                }
              >
                <option value="kepub">{t('drawer.formatKepub')}</option>
                <option value="epub">{t('drawer.formatEpub')}</option>
              </select>
            </div>

            <div className="field">
              <label>{t('drawer.directionLabel')}</label>
              <select
                className="select-compact"
                value={novel.buildOptions.writingDirection}
                onChange={(e) =>
                  handleBuildOptionChange({
                    writingDirection: e.target.value as 'vertical' | 'horizontal',
                  })
                }
              >
                <option value="vertical">{t('drawer.directionVertical')}</option>
                <option value="horizontal">{t('drawer.directionHorizontal')}</option>
              </select>
            </div>

            <div className="field">
              <label>{t('drawer.spacingLabel')}</label>
              <select
                className="select-compact"
                value={novel.buildOptions.spacingMode}
                onChange={(e) =>
                  handleBuildOptionChange({
                    spacingMode: e.target.value as 'original' | 'smart' | 'compact',
                  })
                }
              >
                <option value="smart">{t('drawer.spacingSmart')}</option>
                <option value="compact">{t('drawer.spacingCompact')}</option>
                <option value="original">{t('drawer.spacingOriginal')}</option>
              </select>
            </div>

            <label className="toggle-row">
              <span>
                {t('drawer.tcyTitle')}
                <small>{t('drawer.tcySub')}</small>
              </span>
              <input
                type="checkbox"
                checked={novel.buildOptions.autoTateChuYoko}
                onChange={(e) => handleBuildOptionChange({ autoTateChuYoko: e.target.checked })}
              />
            </label>

            <label className="toggle-row">
              <span>
                {t('drawer.prefaceTitle')}
                <small>{t('drawer.prefaceSub')}</small>
              </span>
              <input
                type="checkbox"
                checked={novel.buildOptions.includePreface}
                onChange={(e) => handleBuildOptionChange({ includePreface: e.target.checked })}
              />
            </label>

            <label className="toggle-row">
              <span>
                {t('drawer.afterwordTitle')}
                <small>{t('drawer.afterwordSub')}</small>
              </span>
              <input
                type="checkbox"
                checked={novel.buildOptions.includeAfterword}
                onChange={(e) => handleBuildOptionChange({ includeAfterword: e.target.checked })}
              />
            </label>

            <div className="section-card">
              <div className="section-card-title">{t('drawer.exportRangeTitle')}</div>
              <div className="row-gap">
                <input
                  type="number"
                  min={1}
                  className="input"
                  style={{ width: 84, padding: '6px 8px' }}
                  value={rangeMin}
                  onChange={(e) => setRangeMin(e.target.value)}
                />
                <span className="muted">{t('drawer.to')}</span>
                <input
                  type="number"
                  min={1}
                  className="input"
                  style={{ width: 84, padding: '6px 8px' }}
                  value={rangeMax}
                  onChange={(e) => setRangeMax(e.target.value)}
                />
                <button
                  type="button"
                  className="btn btn-sm"
                  style={{ flex: 1 }}
                  disabled={novel.cachedChapters === 0}
                  onClick={() =>
                    onExportAs(novel.seriesCode, novel.buildOptions.preferredFormat, parsedRange())
                  }
                >
                  {t('drawer.exportRangeBtn')}
                </button>
              </div>
            </div>
          </div>
        )}

        {tab === 'details' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div className="field">
              <label>{t('drawer.customTitleLabel')}</label>
              <div className="row-gap">
                <input
                  type="text"
                  className="input"
                  placeholder={novel.title}
                  value={customTitleDraft}
                  onChange={(e) => setCustomTitleDraft(e.target.value)}
                />
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() =>
                    onUpdateMeta(novel.seriesCode, {
                      customTitle: customTitleDraft.trim() || undefined,
                    })
                  }
                >
                  {t('drawer.save')}
                </button>
              </div>
            </div>

            <div className="field">
              <label>{t('drawer.shelvesLabel')}</label>
              <div className="row-gap" style={{ flexWrap: 'wrap', marginBottom: 4 }}>
                {novel.shelves.map((shelf) => (
                  <span key={shelf} className="badge badge-soft-indigo" style={{ gap: 5 }}>
                    {shelf}
                    <button
                      type="button"
                      style={{
                        border: 'none',
                        background: 'transparent',
                        padding: 0,
                        display: 'inline-flex',
                      }}
                      onClick={() => handleRemoveShelf(shelf)}
                    >
                      <X size={11} />
                    </button>
                  </span>
                ))}
              </div>
              <div className="row-gap">
                <input
                  type="text"
                  className="input"
                  placeholder={t('drawer.addShelfPlaceholder')}
                  value={shelfDraft}
                  onChange={(e) => setShelfDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') handleAddShelf();
                  }}
                />
                <button type="button" className="btn btn-sm" onClick={handleAddShelf}>
                  {t('drawer.add')}
                </button>
              </div>
            </div>

            {novel.synopsis && (
              <div className="field">
                <label>{t('drawer.synopsisLabel')}</label>
                <div
                  style={{
                    fontSize: 12.5,
                    lineHeight: 1.65,
                    color: 'var(--ink-secondary)',
                    background: 'var(--bg-canvas)',
                    padding: '10px 12px',
                    borderRadius: 8,
                    border: '1px solid var(--border-subtle)',
                    whiteSpace: 'pre-wrap',
                  }}
                >
                  {novel.synopsis}
                </div>
              </div>
            )}

            <div className="field">
              <label>{t('drawer.notesLabel')}</label>
              <textarea
                className="textarea"
                placeholder={t('drawer.notesPlaceholder')}
                value={notesDraft}
                onChange={(e) => setNotesDraft(e.target.value)}
                onBlur={() => {
                  if (notesDraft !== novel.notes) {
                    onUpdateMeta(novel.seriesCode, { notes: notesDraft });
                  }
                }}
              />
            </div>

            <div style={{ paddingTop: 6, borderTop: '1px solid var(--border-subtle)' }}>
              {!confirmDelete ? (
                <button
                  type="button"
                  className="btn btn-sm btn-danger"
                  onClick={() => setConfirmDelete(true)}
                >
                  <Trash2 size={13} />
                  {t('drawer.removeBook')}
                </button>
              ) : (
                <div className="section-card" style={{ borderColor: 'var(--accent-vermilion)' }}>
                  <div style={{ fontSize: 12.5, fontWeight: 600 }}>
                    {t('drawer.confirmRemove', { title: displayTitle })}
                  </div>
                  <div className="row-gap">
                    <button
                      type="button"
                      className="btn btn-xs btn-danger"
                      onClick={() => onDelete(novel.seriesCode, true)}
                    >
                      {t('drawer.deleteAndClear')}
                    </button>
                    <button
                      type="button"
                      className="btn btn-xs"
                      onClick={() => onDelete(novel.seriesCode, false)}
                    >
                      {t('drawer.keepFiles')}
                    </button>
                    <button
                      type="button"
                      className="btn btn-xs btn-ghost"
                      onClick={() => setConfirmDelete(false)}
                    >
                      {t('drawer.cancel')}
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </aside>
  );
};
