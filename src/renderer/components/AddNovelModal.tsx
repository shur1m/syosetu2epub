import React, { useState } from 'react';
import { Download, Loader2, Search, X } from 'lucide-react';
import { AddNovelRequest, AppSettings, ExportFormat, NovelPreview } from '../../shared/types';

interface AddNovelModalProps {
  settings: AppSettings;
  onClose: () => void;
  onPreview: (urlOrCode: string, siteHint: 'ncode' | 'novel18') => Promise<NovelPreview>;
  onAdd: (req: AddNovelRequest) => Promise<void>;
}

export const AddNovelModal: React.FC<AddNovelModalProps> = ({
  settings,
  onClose,
  onPreview,
  onAdd,
}) => {
  const [urlOrCode, setUrlOrCode] = useState('');
  const [siteHint, setSiteHint] = useState<'ncode' | 'novel18'>('ncode');
  const [preview, setPreview] = useState<NovelPreview | null>(null);
  const [isLoadingPreview, setIsLoadingPreview] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [downloadMode, setDownloadMode] = useState<AddNovelRequest['downloadMode']>('all');
  const [firstN, setFirstN] = useState<number>(20);
  const [minChapter, setMinChapter] = useState<number>(1);
  const [maxChapter, setMaxChapter] = useState<number>(50);
  const [writingDirection, setWritingDirection] = useState<'vertical' | 'horizontal'>(
    settings.defaultWritingDirection
  );
  const [preferredFormat, setPreferredFormat] = useState<ExportFormat>(settings.defaultExportFormat);

  const handleFetchPreview = async () => {
    if (!urlOrCode.trim()) return;
    setError(null);
    setIsLoadingPreview(true);
    try {
      const res = await onPreview(urlOrCode.trim(), siteHint);
      setPreview(res);
      setMaxChapter(Math.min(50, res.totalChapters || 1));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setPreview(null);
    } finally {
      setIsLoadingPreview(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!urlOrCode.trim()) return;
    setError(null);
    setIsSubmitting(true);
    try {
      await onAdd({
        urlOrCode: urlOrCode.trim(),
        sourceSiteHint: siteHint,
        downloadMode,
        firstN: downloadMode === 'first_n' ? firstN : undefined,
        minChapter: downloadMode === 'range' ? minChapter : undefined,
        maxChapter: downloadMode === 'range' ? maxChapter : undefined,
        buildOptions: {
          writingDirection,
          preferredFormat,
        },
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
        <div className="modal-header">
          <h2>Add Syosetu Novel</h2>
          <button type="button" className="icon-btn" onClick={onClose}>
            <X size={16} />
          </button>
        </div>

        <form onSubmit={handleSubmit}>
          <div className="modal-body">
            <div className="field">
              <label htmlFor="add-novel-url">Syosetu URL or Novel Code</label>
              <div className="row-gap">
                <input
                  id="add-novel-url"
                  type="text"
                  className="input"
                  autoFocus
                  placeholder="https://ncode.syosetu.com/n4830bu/ or n4830bu"
                  value={urlOrCode}
                  onChange={(e) => setUrlOrCode(e.target.value)}
                />
                <button
                  type="button"
                  id="btn-fetch-preview"
                  className="btn"
                  disabled={isLoadingPreview || !urlOrCode.trim()}
                  onClick={handleFetchPreview}
                >
                  {isLoadingPreview ? <Loader2 size={14} className="spin" /> : <Search size={14} />}
                  Preview
                </button>
              </div>
              <div className="row-gap" style={{ marginTop: 4 }}>
                <span className="muted" style={{ fontSize: 12 }}>
                  Default site for bare codes:
                </span>
                <label className="row-gap" style={{ gap: 4, fontSize: 12 }}>
                  <input
                    type="radio"
                    checked={siteHint === 'ncode'}
                    onChange={() => setSiteHint('ncode')}
                  />
                  ncode.syosetu.com
                </label>
                <label className="row-gap" style={{ gap: 4, fontSize: 12 }}>
                  <input
                    type="radio"
                    checked={siteHint === 'novel18'}
                    onChange={() => setSiteHint('novel18')}
                  />
                  novel18.syosetu.com (R18)
                </label>
              </div>
            </div>

            {error && (
              <div
                style={{
                  padding: '10px 12px',
                  borderRadius: 8,
                  background: 'var(--accent-vermilion-soft)',
                  color: 'var(--accent-vermilion)',
                  fontSize: 13,
                }}
              >
                {error}
              </div>
            )}

            {preview && (
              <div className="section-card">
                <div className="row-between">
                  <strong style={{ fontFamily: 'var(--font-serif)', fontSize: 15 }}>
                    {preview.title}
                  </strong>
                  <span className="badge badge-soft-indigo">{preview.totalChapters} chapters</span>
                </div>
                <div className="muted" style={{ fontSize: 12.5 }}>
                  Author: {preview.author} · Code: <span className="mono">{preview.seriesCode}</span>
                  {preview.alreadyInLibrary && (
                    <span className="badge badge-soft-ochre" style={{ marginLeft: 8 }}>
                      Already in Library
                    </span>
                  )}
                </div>
                {preview.synopsis && (
                  <div
                    style={{
                      fontSize: 12.5,
                      color: 'var(--ink-secondary)',
                      maxHeight: 84,
                      overflowY: 'auto',
                      lineHeight: 1.55,
                    }}
                  >
                    {preview.synopsis}
                  </div>
                )}
              </div>
            )}

            <div className="field">
              <label>Initial Download Scope</label>
              <select
                className="select-compact"
                value={downloadMode}
                onChange={(e) => setDownloadMode(e.target.value as AddNovelRequest['downloadMode'])}
              >
                <option value="all">Download all chapters &amp; build ebook</option>
                <option value="first_n">Download first N chapters (continue later)</option>
                <option value="range">Download custom chapter range</option>
                <option value="metadata_only">Track in library only (download chapters later)</option>
              </select>
            </div>

            {downloadMode === 'first_n' && (
              <div className="field">
                <label>Number of initial chapters</label>
                <input
                  type="number"
                  min={1}
                  className="input"
                  value={firstN}
                  onChange={(e) => setFirstN(Math.max(1, parseInt(e.target.value, 10) || 10))}
                />
              </div>
            )}

            {downloadMode === 'range' && (
              <div className="grid-2">
                <div className="field">
                  <label>Start Chapter</label>
                  <input
                    type="number"
                    min={1}
                    className="input"
                    value={minChapter}
                    onChange={(e) => setMinChapter(Math.max(1, parseInt(e.target.value, 10) || 1))}
                  />
                </div>
                <div className="field">
                  <label>End Chapter</label>
                  <input
                    type="number"
                    min={1}
                    className="input"
                    value={maxChapter}
                    onChange={(e) => setMaxChapter(Math.max(1, parseInt(e.target.value, 10) || 1))}
                  />
                </div>
              </div>
            )}

            <div className="grid-2">
              <div className="field">
                <label>Output Format</label>
                <select
                  className="select-compact"
                  value={preferredFormat}
                  onChange={(e) => setPreferredFormat(e.target.value as ExportFormat)}
                >
                  <option value="kepub">KEPUB (Recommended for Kobo)</option>
                  <option value="epub">Standard EPUB3</option>
                </select>
              </div>
              <div className="field">
                <label>Writing Direction</label>
                <select
                  className="select-compact"
                  value={writingDirection}
                  onChange={(e) => setWritingDirection(e.target.value as 'vertical' | 'horizontal')}
                >
                  <option value="vertical">Vertical (縦書き, RTL)</option>
                  <option value="horizontal">Horizontal (横書き, LTR)</option>
                </select>
              </div>
            </div>
          </div>

          <div className="modal-footer">
            <button type="button" className="btn" onClick={onClose}>
              Cancel
            </button>
            <button
              type="submit"
              id="btn-confirm-add-novel"
              className="btn btn-primary"
              disabled={isSubmitting || !urlOrCode.trim()}
            >
              {isSubmitting ? <Loader2 size={14} className="spin" /> : <Download size={14} />}
              {downloadMode === 'metadata_only' ? 'Add to Library' : 'Download & Build'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
