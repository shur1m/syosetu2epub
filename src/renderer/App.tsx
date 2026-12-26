import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { BookPlus, FolderInput, Send, X } from 'lucide-react';
import {
  AddNovelRequest,
  AppSettings,
  DownloadTaskProgress,
  ExportFormat,
  KoboDevice,
  NovelRecord,
} from '../shared/types';
import { getDesktopApi } from './api/client';
import { AddNovelModal } from './components/AddNovelModal';
import { BookDetailDrawer } from './components/BookDetailDrawer';
import { BookGrid } from './components/BookGrid';
import { BookList } from './components/BookList';
import { KoboModal } from './components/KoboModal';
import { ReaderModal } from './components/ReaderModal';
import { SettingsModal } from './components/SettingsModal';
import { NavFilter, Sidebar } from './components/Sidebar';
import { ToastContainer, ToastMessage } from './components/ToastContainer';
import { SortKey, TopBar, ViewMode } from './components/TopBar';

const FILTER_TITLES: Record<string, string> = {
  all: 'All Books',
  reading: 'Currently Reading',
  unread: 'Plan to Read',
  completed: 'Completed',
  on_hold: 'On Hold & Dropped',
  updates: 'New Chapters Available',
  on_kobo: 'Synced on Kobo',
};

export const App: React.FC = () => {
  const api = useMemo(() => getDesktopApi(), []);

  const [novels, setNovels] = useState<NovelRecord[]>([]);
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [koboDevices, setKoboDevices] = useState<KoboDevice[]>([]);
  const [coverMap, setCoverMap] = useState<Record<string, string>>({});
  const [platform, setPlatform] = useState<string>('darwin');

  const [activeFilter, setActiveFilter] = useState<NavFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [sortKey, setSortKey] = useState<SortKey>('updated');
  const [viewMode, setViewMode] = useState<ViewMode>('grid');
  const [selectedCode, setSelectedCode] = useState<string | null>(null);
  const [checkedCodes, setCheckedCodes] = useState<Set<string>>(new Set());

  const [showAddModal, setShowAddModal] = useState(false);
  const [showKoboModal, setShowKoboModal] = useState(false);
  const [showSettingsModal, setShowSettingsModal] = useState(false);
  const [readerState, setReaderState] = useState<{ seriesCode: string; chapterIndex: number } | null>(
    null
  );

  const [isCheckingUpdates, setIsCheckingUpdates] = useState(false);
  const [isSyncingKobo, setIsSyncingKobo] = useState(false);
  const [activeDownloads, setActiveDownloads] = useState<Record<string, DownloadTaskProgress>>({});
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const pushToast = useCallback((kind: ToastMessage['kind'], title: string, detail?: string) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setToasts((prev) => [...prev.slice(-3), { id, kind, title, detail }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 5200);
  }, []);

  const refreshCovers = useCallback(
    async (list: NovelRecord[]) => {
      const next: Record<string, string> = {};
      await Promise.all(
        list.map(async (n) => {
          if (n.coverPath) {
            const dataUrl = await api.getCoverDataUrl(n.seriesCode);
            if (dataUrl) next[n.seriesCode] = dataUrl;
          }
        })
      );
      setCoverMap(next);
    },
    [api]
  );

  const refreshLibrary = useCallback(async () => {
    const list = await api.getLibrary();
    setNovels(list);
    await refreshCovers(list);
  }, [api, refreshCovers]);

  useEffect(() => {
    let mounted = true;
    (async () => {
      const [lib, cfg, devs, info] = await Promise.all([
        api.getLibrary(),
        api.getSettings(),
        api.detectKoboDevices(),
        api.getAppInfo(),
      ]);
      if (!mounted) return;
      setNovels(lib);
      setSettings(cfg);
      setKoboDevices(devs);
      setPlatform(info.platform);
      await refreshCovers(lib);
    })();

    const unsubProgress = api.onDownloadProgress((prog) => {
      setActiveDownloads((prev) => {
        const next = { ...prev };
        if (prog.phase === 'done' || prog.phase === 'error' || prog.phase === 'cancelled') {
          delete next[prog.seriesCode];
        } else {
          next[prog.seriesCode] = prog;
        }
        return next;
      });
    });

    const unsubLib = api.onLibraryChanged(() => {
      refreshLibrary();
    });

    const unsubKobo = api.onKoboStatusChanged((devs) => {
      setKoboDevices(devs);
    });

    const unsubKoboSynced = api.onKoboProgressSynced(({ deviceName, result }) => {
      refreshLibrary();
      if (result.updatedNovels.length > 0) {
        pushToast(
          'success',
          `Auto-synced from ${deviceName}`,
          result.updatedNovels
            .map((u) => `${u.title}: Ch. ${u.newChapter} (${u.newPercent}%)`)
            .slice(0, 3)
            .join(', ')
        );
      }
    });

    const onAddEvent = () => setShowAddModal(true);
    const onSettingsEvent = () => setShowSettingsModal(true);
    const onKoboEvent = () => setShowKoboModal(true);
    window.addEventListener('app:addNovel', onAddEvent);
    window.addEventListener('app:openSettings', onSettingsEvent);
    window.addEventListener('app:openKobo', onKoboEvent);

    return () => {
      mounted = false;
      unsubProgress();
      unsubLib();
      unsubKobo();
      unsubKoboSynced();
      window.removeEventListener('app:addNovel', onAddEvent);
      window.removeEventListener('app:openSettings', onSettingsEvent);
      window.removeEventListener('app:openKobo', onKoboEvent);
    };
  }, [api, refreshLibrary, refreshCovers, pushToast]);

  // Apply theme attribute
  useEffect(() => {
    const theme = settings?.theme || 'system';
    const apply = () => {
      const dark =
        theme === 'dark' ||
        (theme === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
      document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light');
    };
    apply();
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    mq.addEventListener('change', apply);
    return () => mq.removeEventListener('change', apply);
  }, [settings?.theme]);

  const filteredNovels = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const filtered = novels.filter((n) => {
      if (activeFilter === 'reading' && n.readingStatus !== 'reading') return false;
      if (activeFilter === 'unread' && n.readingStatus !== 'unread') return false;
      if (activeFilter === 'completed' && n.readingStatus !== 'completed') return false;
      if (
        activeFilter === 'on_hold' &&
        n.readingStatus !== 'on_hold' &&
        n.readingStatus !== 'dropped'
      ) {
        return false;
      }
      if (activeFilter === 'updates' && n.totalRemoteChapters <= n.cachedChapters) return false;
      if (activeFilter === 'on_kobo' && !n.koboSync?.filePath) return false;
      if (activeFilter.startsWith('shelf:')) {
        const shelfName = activeFilter.slice(6);
        if (!n.shelves.includes(shelfName)) return false;
      }

      if (q) {
        const haystack = [
          n.title,
          n.customTitle || '',
          n.author,
          n.seriesCode,
          ...n.tags,
          ...n.shelves,
        ]
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });

    return [...filtered].sort((a, b) => {
      switch (sortKey) {
        case 'title':
          return (a.customTitle || a.title).localeCompare(b.customTitle || b.title, 'ja');
        case 'author':
          return a.author.localeCompare(b.author, 'ja');
        case 'progress':
          return b.readingPercent - a.readingPercent;
        case 'chapters':
          return b.totalRemoteChapters - a.totalRemoteChapters;
        case 'lastRead':
          return (b.lastReadAt || '').localeCompare(a.lastReadAt || '');
        case 'updated':
        default:
          return b.updatedAt.localeCompare(a.updatedAt);
      }
    });
  }, [novels, activeFilter, searchQuery, sortKey]);

  const selectedNovel = useMemo(
    () => novels.find((n) => n.seriesCode === selectedCode) || null,
    [novels, selectedCode]
  );

  const handleCheckAllUpdates = async () => {
    if (novels.length === 0) return;
    setIsCheckingUpdates(true);
    try {
      const results = await api.checkAllUpdates();
      const updated = results.filter((r) => r.newChapters > 0);
      const errors = results.filter((r) => r.error);
      await refreshLibrary();
      if (updated.length > 0) {
        pushToast(
          'success',
          `${updated.length} novel(s) have new chapters`,
          updated.map((u) => `${u.title} (+${u.newChapters})`).slice(0, 3).join(', ')
        );
      } else if (errors.length > 0) {
        pushToast('error', `Checked with ${errors.length} error(s)`, errors[0].error);
      } else {
        pushToast('info', 'All novels are up to date');
      }
    } catch (err) {
      pushToast('error', 'Update check failed', err instanceof Error ? err.message : String(err));
    } finally {
      setIsCheckingUpdates(false);
    }
  };

  const handleAddNovel = async (req: AddNovelRequest) => {
    const added = await api.addNovel(req);
    await refreshLibrary();
    setSelectedCode(added.seriesCode);
    pushToast('success', 'Novel ready', `${added.customTitle || added.title} (${added.cachedChapters} ch)`);
  };

  const handleContinueDownload = async (
    seriesCode: string,
    mode: 'all_new' | 'more_n' | 'range',
    opts?: { moreCount?: number; minChapter?: number; maxChapter?: number }
  ) => {
    try {
      const updated = await api.continueDownload({
        seriesCode,
        mode,
        moreCount: opts?.moreCount,
        minChapter: opts?.minChapter,
        maxChapter: opts?.maxChapter,
      });
      await refreshLibrary();
      pushToast(
        'success',
        'Download & build complete',
        `${updated.customTitle || updated.title} — ${updated.cachedChapters} chapters cached`
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg !== 'Cancelled') {
        pushToast('error', 'Download failed', msg);
      } else {
        pushToast('info', 'Download cancelled');
      }
    }
  };

  const handleSendBooksToKobo = async (
    seriesCodes: string[],
    mountPath: string,
    format?: ExportFormat
  ) => {
    try {
      const res = await api.sendToKobo(seriesCodes, mountPath, format);
      await refreshLibrary();
      if (res.sent.length > 0) {
        pushToast(
          'success',
          `Sent ${res.sent.length} book(s) to Kobo`,
          'Remember to click Eject before unplugging USB.'
        );
      }
      if (res.errors.length > 0) {
        pushToast('error', `${res.errors.length} transfer(s) failed`, res.errors[0].error);
      }
    } catch (err) {
      pushToast('error', 'Kobo transfer failed', err instanceof Error ? err.message : String(err));
    }
  };

  const handleEjectKobo = async (mountPath: string) => {
    const res = await api.ejectKobo(mountPath);
    const devs = await api.detectKoboDevices();
    setKoboDevices(devs);
    pushToast(res.success ? 'success' : 'error', res.success ? 'Kobo Ejected' : 'Eject Failed', res.message);
  };

  const handleSyncKoboProgress = async (mountPath: string) => {
    setIsSyncingKobo(true);
    try {
      const res = await api.syncProgressFromKobo(mountPath);
      await refreshLibrary();
      if (res.updatedNovels.length > 0) {
        pushToast(
          'success',
          `Synced progress for ${res.updatedNovels.length} book(s)`,
          res.updatedNovels
            .map((u) => `${u.title}: Ch. ${u.newChapter} (${u.newPercent}%)`)
            .slice(0, 3)
            .join(', ')
        );
      } else {
        pushToast(
          'info',
          'Kobo reading progress is already up to date',
          `Matched ${res.matchedBooks} of ${res.totalBooksOnKobo} books on Kobo.`
        );
      }
    } catch (err) {
      pushToast('error', 'Progress sync failed', err instanceof Error ? err.message : String(err));
    } finally {
      setIsSyncingKobo(false);
    }
  };

  const handleImportCli = async () => {
    try {
      const res = await api.importLegacyCliLibrary();
      await refreshLibrary();
      if (res.importedCount > 0) {
        pushToast(
          'success',
          `Imported ${res.importedCount} novel(s) from CLI`,
          res.skippedCount > 0 ? `${res.skippedCount} already in library.` : undefined
        );
      } else if (res.skippedCount > 0) {
        pushToast('info', 'All CLI novels are already in your library');
      }
    } catch (err) {
      pushToast('error', 'CLI import failed', err instanceof Error ? err.message : String(err));
    }
  };

  const toggleCheck = (code: string) => {
    setCheckedCodes((prev) => {
      const next = new Set(prev);
      if (next.has(code)) next.delete(code);
      else next.add(code);
      return next;
    });
  };

  const heading = activeFilter.startsWith('shelf:')
    ? `Shelf: ${activeFilter.slice(6)}`
    : FILTER_TITLES[activeFilter] || 'Library';

  return (
    <div className="app-shell">
      <Sidebar
        novels={novels}
        activeFilter={activeFilter}
        onSelectFilter={setActiveFilter}
        koboDevices={koboDevices}
        onOpenKobo={() => setShowKoboModal(true)}
        onQuickSyncKoboProgress={handleSyncKoboProgress}
        isSyncingKobo={isSyncingKobo}
        onQuickEjectKobo={handleEjectKobo}
        onOpenSettings={() => setShowSettingsModal(true)}
        isMac={platform === 'darwin'}
      />

      <div className="main-area">
        <TopBar
          searchQuery={searchQuery}
          onSearchChange={setSearchQuery}
          sortKey={sortKey}
          onSortChange={setSortKey}
          viewMode={viewMode}
          onViewModeChange={setViewMode}
          isCheckingUpdates={isCheckingUpdates}
          onCheckAllUpdates={handleCheckAllUpdates}
          onOpenAddModal={() => setShowAddModal(true)}
        />

        <div className="workspace-body">
          <main className="library-pane">
            <div className="library-header">
              <div>
                <h1 className="library-heading">{heading}</h1>
                <div className="library-subtitle">
                  {filteredNovels.length} {filteredNovels.length === 1 ? 'book' : 'books'}
                  {novels.length > 0 &&
                    ` · ${novels.reduce((sum, n) => sum + n.cachedChapters, 0).toLocaleString()} chapters cached`}
                </div>
              </div>
            </div>

            {checkedCodes.size > 0 && (
              <div className="batch-bar">
                <strong>{checkedCodes.size} selected</strong>
                {koboDevices[0] && (
                  <button
                    type="button"
                    className="btn btn-sm btn-success"
                    onClick={async () => {
                      await handleSendBooksToKobo(Array.from(checkedCodes), koboDevices[0].mountPath);
                      setCheckedCodes(new Set());
                    }}
                  >
                    <Send size={13} />
                    Send Selected to {koboDevices[0].name}
                  </button>
                )}
                <button
                  type="button"
                  className="btn btn-sm btn-ghost"
                  style={{ marginLeft: 'auto' }}
                  onClick={() => setCheckedCodes(new Set())}
                >
                  <X size={13} />
                  Clear Selection
                </button>
              </div>
            )}

            {filteredNovels.length === 0 ? (
              <div className="empty-state">
                <div className="empty-icon">
                  <BookPlus size={26} />
                </div>
                <h3>{novels.length === 0 ? 'Your Syosetu Shelf is Empty' : 'No Matching Books'}</h3>
                <p>
                  {novels.length === 0
                    ? 'Add a web novel from ncode.syosetu.com or novel18.syosetu.com to track chapters, customize covers, build KEPUBs, and sync to your Kobo.'
                    : 'Try clearing your search or choosing another filter from the sidebar.'}
                </p>
                {novels.length === 0 && (
                  <div className="row-gap">
                    <button
                      type="button"
                      className="btn btn-primary"
                      onClick={() => setShowAddModal(true)}
                    >
                      <BookPlus size={15} />
                      Add First Novel
                    </button>
                    <button type="button" className="btn" onClick={handleImportCli}>
                      <FolderInput size={15} />
                      Import CLI Library
                    </button>
                  </div>
                )}
              </div>
            ) : viewMode === 'grid' ? (
              <BookGrid
                novels={filteredNovels}
                coverMap={coverMap}
                selectedCode={selectedCode}
                checkedCodes={checkedCodes}
                onSelect={setSelectedCode}
                onToggleCheck={toggleCheck}
              />
            ) : (
              <BookList
                novels={filteredNovels}
                coverMap={coverMap}
                selectedCode={selectedCode}
                checkedCodes={checkedCodes}
                onSelect={setSelectedCode}
                onToggleCheck={toggleCheck}
              />
            )}
          </main>

          {selectedNovel && (
            <BookDetailDrawer
              novel={selectedNovel}
              coverUrl={coverMap[selectedNovel.seriesCode]}
              koboDevices={koboDevices}
              isDownloading={Boolean(activeDownloads[selectedNovel.seriesCode])}
              onClose={() => setSelectedCode(null)}
              onUpdateMeta={async (code, patch) => {
                await api.updateNovelMeta(code, patch);
                await refreshLibrary();
              }}
              onContinueDownload={handleContinueDownload}
              onCheckUpdates={async (code) => {
                const res = await api.checkNovelUpdates(code);
                await refreshLibrary();
                if (res.error) {
                  pushToast('error', 'Check failed', res.error);
                } else if (res.newChapters > 0) {
                  pushToast('success', `${res.newChapters} new chapter(s) found`, res.title);
                } else {
                  pushToast('info', 'Up to date', `${res.title} (${res.newTotal} chapters)`);
                }
              }}
              onRebuild={async (code, fmt, range) => {
                try {
                  const res = await api.rebuildEbook(code, fmt, range);
                  await refreshLibrary();
                  pushToast('success', `Rebuilt ${fmt.toUpperCase()}`, res.outputPath);
                } catch (err) {
                  pushToast('error', 'Rebuild failed', err instanceof Error ? err.message : String(err));
                }
              }}
              onExportAs={async (code, fmt, range) => {
                try {
                  const res = await api.exportEbookAs(code, fmt, range);
                  if (res.outputPath) {
                    pushToast('success', `Exported ${fmt.toUpperCase()}`, res.outputPath);
                  }
                } catch (err) {
                  pushToast('error', 'Export failed', err instanceof Error ? err.message : String(err));
                }
              }}
              onSendToKobo={(code, mount, fmt) => handleSendBooksToKobo([code], mount, fmt)}
              onSyncKoboProgress={handleSyncKoboProgress}
              onPickCover={async (code) => {
                const updated = await api.pickCoverImage(code);
                if (updated) {
                  await refreshLibrary();
                  pushToast('success', 'Book cover updated', 'Rebuild or resend to Kobo to embed the new cover.');
                }
              }}
              onSetCoverDataUrl={async (code, dataUrl) => {
                await api.setCoverFromDataUrl(code, dataUrl);
                await refreshLibrary();
                pushToast('success', 'Book cover updated');
              }}
              onSetCoverUrl={async (code, url) => {
                try {
                  await api.setCoverFromUrl(code, url);
                  await refreshLibrary();
                  pushToast('success', 'Cover downloaded & saved');
                } catch (err) {
                  pushToast('error', 'Could not fetch cover', err instanceof Error ? err.message : String(err));
                }
              }}
              onRemoveCover={async (code) => {
                await api.removeCover(code);
                await refreshLibrary();
                pushToast('info', 'Cover removed');
              }}
              onRevealFile={(p) => api.revealInFolder(p)}
              onOpenExternal={(u) => api.openExternalUrl(u)}
              onOpenReader={(code, chIdx) => setReaderState({ seriesCode: code, chapterIndex: chIdx })}
              onDelete={async (code, deleteFiles) => {
                await api.deleteNovel(code, deleteFiles);
                setSelectedCode(null);
                await refreshLibrary();
                pushToast('info', 'Book removed from library');
              }}
            />
          )}
        </div>
      </div>

      {showAddModal && settings && (
        <AddNovelModal
          settings={settings}
          onClose={() => setShowAddModal(false)}
          onPreview={(u, h) => api.previewNovel(u, h)}
          onAdd={handleAddNovel}
        />
      )}

      {showKoboModal && settings && (
        <KoboModal
          devices={koboDevices}
          novels={novels}
          settings={settings}
          onClose={() => setShowKoboModal(false)}
          onRescan={async () => {
            const devs = await api.detectKoboDevices();
            setKoboDevices(devs);
          }}
          onLoadKoboBooks={(m) => api.getKoboBooks(m)}
          onSendBooks={handleSendBooksToKobo}
          onSyncProgress={handleSyncKoboProgress}
          onEject={handleEjectKobo}
          onPickCustomMount={async () => {
            const folder = await api.pickFolder('Select Mounted Kobo Drive / Folder');
            if (folder) {
              const updated = await api.updateSettings({ koboCustomMountPath: folder });
              setSettings(updated);
              const devs = await api.detectKoboDevices();
              setKoboDevices(devs);
            }
          }}
        />
      )}

      {showSettingsModal && settings && (
        <SettingsModal
          settings={settings}
          onClose={() => setShowSettingsModal(false)}
          onSave={async (patch) => {
            const updated = await api.updateSettings(patch);
            setSettings(updated);
            await refreshLibrary();
            pushToast('success', 'Settings saved');
          }}
          onPickFolder={(title) => api.pickFolder(title)}
          onImportCliLibrary={handleImportCli}
          onExportBackup={async () => {
            const res = await api.exportLibraryBackup();
            if (res.outputPath) {
              pushToast('success', 'Library backup exported', res.outputPath);
            }
          }}
        />
      )}

      {readerState && (
        (() => {
          const target = novels.find((n) => n.seriesCode === readerState.seriesCode);
          if (!target) return null;
          return (
            <ReaderModal
              novel={target}
              initialChapter={readerState.chapterIndex}
              onClose={() => setReaderState(null)}
              onLoadChapter={(c, idx) => api.getChapterContent(c, idx)}
              onMarkReadThrough={async (c, idx) => {
                await api.updateNovelMeta(c, { currentChapter: idx });
                await refreshLibrary();
                pushToast('success', `Marked read through Chapter ${idx}`);
              }}
            />
          );
        })()
      )}

      <ToastContainer
        activeDownloads={Object.values(activeDownloads)}
        toasts={toasts}
        onCancelDownload={(code) => api.cancelDownload(code)}
        onDismissToast={(id) => setToasts((prev) => prev.filter((t) => t.id !== id))}
      />
    </div>
  );
};
