import React, { useEffect, useState } from 'react';
import {
  AlignLeft,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Loader2,
  Minus,
  Plus,
  X,
} from 'lucide-react';
import { ChapterContentView, NovelRecord } from '../../shared/types';

interface ReaderModalProps {
  novel: NovelRecord;
  initialChapter: number;
  onClose: () => void;
  onLoadChapter: (seriesCode: string, chapterIndex: number) => Promise<ChapterContentView>;
  onMarkReadThrough: (seriesCode: string, chapterIndex: number) => Promise<void>;
}

export const ReaderModal: React.FC<ReaderModalProps> = ({
  novel,
  initialChapter,
  onClose,
  onLoadChapter,
  onMarkReadThrough,
}) => {
  const [chapterIndex, setChapterIndex] = useState<number>(initialChapter);
  const [content, setContent] = useState<ChapterContentView | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [vertical, setVertical] = useState<boolean>(novel.buildOptions.writingDirection === 'vertical');
  const [fontSize, setFontSize] = useState<number>(17);

  const cachedIndices = novel.chapters
    .filter((c) => c.cached)
    .map((c) => c.index)
    .sort((a, b) => a - b);

  const currentPos = cachedIndices.indexOf(chapterIndex);
  const prevChapter = currentPos > 0 ? cachedIndices[currentPos - 1] : null;
  const nextChapter =
    currentPos >= 0 && currentPos < cachedIndices.length - 1 ? cachedIndices[currentPos + 1] : null;

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    onLoadChapter(novel.seriesCode, chapterIndex)
      .then((res) => {
        if (!cancelled) setContent(res);
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : String(err));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [novel.seriesCode, chapterIndex]);

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal modal-reader"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
      >
        <div className="modal-header">
          <div style={{ minWidth: 0 }}>
            <h2 style={{ fontFamily: 'var(--font-serif)', fontSize: 15 }}>
              {content?.title || `Chapter ${chapterIndex}`}
            </h2>
            <div className="muted" style={{ fontSize: 12 }}>
              {novel.customTitle || novel.title} · Ch. {chapterIndex} / {novel.totalRemoteChapters}
            </div>
          </div>

          <div className="row-gap">
            <button
              type="button"
              className="btn btn-xs"
              onClick={() => setVertical((v) => !v)}
              title="Toggle vertical/horizontal reading"
            >
              <AlignLeft size={12} />
              {vertical ? '縦書き Vertical' : '横書き Horizontal'}
            </button>

            <div className="segmented">
              <button
                type="button"
                title="Decrease font size"
                onClick={() => setFontSize((s) => Math.max(13, s - 1))}
              >
                <Minus size={12} />
              </button>
              <button
                type="button"
                title="Increase font size"
                onClick={() => setFontSize((s) => Math.min(26, s + 1))}
              >
                <Plus size={12} />
              </button>
            </div>

            <button
              type="button"
              id="btn-reader-mark-read"
              className="btn btn-xs btn-success"
              onClick={() => onMarkReadThrough(novel.seriesCode, chapterIndex)}
            >
              <CheckCircle2 size={12} />
              Mark Read Here
            </button>

            <button type="button" className="icon-btn" aria-label="Close Reader" onClick={onClose}>
              <X size={16} />
            </button>
          </div>
        </div>

        <div
          className={`reader-surface ${vertical ? 'vertical' : ''}`}
          style={{ fontSize }}
        >
          {loading ? (
            <div className="row-gap" style={{ justifyContent: 'center', padding: 40 }}>
              <Loader2 size={20} className="spin" />
              <span>Loading chapter…</span>
            </div>
          ) : error ? (
            <div style={{ color: 'var(--accent-vermilion)', padding: 20 }}>{error}</div>
          ) : content ? (
            <>
              <h3>{content.title}</h3>
              {content.prefaceHtml && (
                <div
                  className="author-note-preview"
                  dangerouslySetInnerHTML={{ __html: content.prefaceHtml }}
                />
              )}
              <div dangerouslySetInnerHTML={{ __html: content.bodyHtml }} />
              {content.afterwordHtml && (
                <div
                  className="author-note-preview"
                  dangerouslySetInnerHTML={{ __html: content.afterwordHtml }}
                />
              )}
            </>
          ) : null}
        </div>

        <div className="modal-footer" style={{ justifyContent: 'space-between' }}>
          <button
            type="button"
            className="btn btn-sm"
            disabled={prevChapter === null}
            onClick={() => prevChapter !== null && setChapterIndex(prevChapter)}
          >
            <ChevronLeft size={14} />
            Previous Chapter
          </button>

          <span className="muted" style={{ fontSize: 12 }}>
            {novel.currentChapter >= chapterIndex
              ? `Read (progress at Ch. ${novel.currentChapter})`
              : `Current progress: Ch. ${novel.currentChapter}`}
          </span>

          <button
            type="button"
            className="btn btn-sm"
            disabled={nextChapter === null}
            onClick={() => nextChapter !== null && setChapterIndex(nextChapter)}
          >
            Next Chapter
            <ChevronRight size={14} />
          </button>
        </div>
      </div>
    </div>
  );
};
