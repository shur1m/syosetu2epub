import { contextBridge, ipcRenderer } from 'electron';
import {
  AddNovelRequest,
  AppSettings,
  BookmeterBook,
  BookmeterSearchItem,
  BookmeterShelf,
  BookRecommendationRequest,
  ContinueDownloadRequest,
  CoverPalette,
  DesktopAPI,
  DiscoverQuery,
  DownloadTaskProgress,
  ExportFormat,
  KoboDevice,
  NovelRecord,
  SyosetuRecommendationRequest,
} from '../shared/types';

const api: DesktopAPI = {
  // Library
  getLibrary: () => ipcRenderer.invoke('library:list'),
  getNovel: (seriesCode: string) => ipcRenderer.invoke('library:get', seriesCode),
  previewNovel: (urlOrCode: string, sourceSiteHint?: 'ncode' | 'novel18') =>
    ipcRenderer.invoke('library:preview', urlOrCode, sourceSiteHint),
  addNovel: (req: AddNovelRequest) => ipcRenderer.invoke('library:add', req),
  continueDownload: (req: ContinueDownloadRequest) => ipcRenderer.invoke('library:continue', req),
  cancelDownload: (seriesCode: string) => ipcRenderer.invoke('library:cancel', seriesCode),
  checkNovelUpdates: (seriesCode: string) => ipcRenderer.invoke('library:checkOne', seriesCode),
  checkAllUpdates: () => ipcRenderer.invoke('library:checkAll'),
  updateNovelMeta: (seriesCode: string, patch: Partial<NovelRecord>) =>
    ipcRenderer.invoke('library:updateMeta', seriesCode, patch),
  clearNovelCache: (seriesCode: string) => ipcRenderer.invoke('library:clearCache', seriesCode),
  deleteNovel: (seriesCode: string, deleteFiles: boolean) =>
    ipcRenderer.invoke('library:delete', seriesCode, deleteFiles),

  // Building & Export
  rebuildEbook: (
    seriesCode: string,
    format?: ExportFormat,
    customRange?: { minChapter?: number; maxChapter?: number }
  ) => ipcRenderer.invoke('ebook:rebuild', seriesCode, format, customRange),
  exportEbookAs: (
    seriesCode: string,
    format: ExportFormat,
    customRange?: { minChapter?: number; maxChapter?: number }
  ) => ipcRenderer.invoke('ebook:exportAs', seriesCode, format, customRange),
  revealInFolder: (filePath: string) => ipcRenderer.invoke('shell:reveal', filePath),
  openExternalUrl: (url: string) => ipcRenderer.invoke('shell:openExternal', url),

  // Covers
  pickCoverImage: (seriesCode: string) => ipcRenderer.invoke('cover:pick', seriesCode),
  setCoverFromPath: (seriesCode: string, filePath: string) =>
    ipcRenderer.invoke('cover:setPath', seriesCode, filePath),
  setCoverFromDataUrl: (seriesCode: string, dataUrl: string) =>
    ipcRenderer.invoke('cover:setDataUrl', seriesCode, dataUrl),
  setCoverFromUrl: (seriesCode: string, imageUrl: string) =>
    ipcRenderer.invoke('cover:setUrl', seriesCode, imageUrl),
  generateTypographicCover: (seriesCode: string, palette: CoverPalette) =>
    ipcRenderer.invoke('cover:generate', seriesCode, palette),
  removeCover: (seriesCode: string) => ipcRenderer.invoke('cover:remove', seriesCode),
  getCoverDataUrl: (seriesCode: string) => ipcRenderer.invoke('cover:getDataUrl', seriesCode),

  // Reader
  getChapterContent: (seriesCode: string, chapterIndex: number) =>
    ipcRenderer.invoke('reader:getChapter', seriesCode, chapterIndex),

  // Discovery & Recommendations
  discoverSearch: (query: DiscoverQuery) => ipcRenderer.invoke('discover:search', query),
  getPersonalizedRecommendations: (
    reqOrSite?: 'ncode' | 'novel18' | SyosetuRecommendationRequest
  ) => ipcRenderer.invoke('discover:recommendations', reqOrSite),
  getBookRecommendations: (req?: BookRecommendationRequest) =>
    ipcRenderer.invoke('books:recommendations', req),
  resolveBookmeterBook: (title: string, author?: string) =>
    ipcRenderer.invoke('books:resolveBookmeter', title, author),

  // Bookmeter
  getBookmeterStatus: () => ipcRenderer.invoke('bookmeter:status'),
  getBookmeterBooks: () => ipcRenderer.invoke('bookmeter:books'),
  syncBookmeter: (userId?: string) => ipcRenderer.invoke('bookmeter:sync', userId),
  signInBookmeter: () => ipcRenderer.invoke('bookmeter:signIn'),
  signOutBookmeter: () => ipcRenderer.invoke('bookmeter:signOut'),
  searchBookmeter: (keyword: string, page?: number) =>
    ipcRenderer.invoke('bookmeter:search', keyword, page),
  getBookmeterRecommendations: () => ipcRenderer.invoke('bookmeter:recommendations'),
  setBookmeterBookShelf: (
    book: BookmeterSearchItem | BookmeterBook,
    shelf: BookmeterShelf,
    review?: string
  ) => ipcRenderer.invoke('bookmeter:setShelf', book, shelf, review),
  removeBookmeterBook: (bookId: string) => ipcRenderer.invoke('bookmeter:remove', bookId),

  // Kobo
  detectKoboDevices: () => ipcRenderer.invoke('kobo:detect'),
  getKoboBooks: (mountPath: string) => ipcRenderer.invoke('kobo:books', mountPath),
  sendToKobo: (seriesCodes: string[], mountPath: string, format?: ExportFormat) =>
    ipcRenderer.invoke('kobo:send', seriesCodes, mountPath, format),
  syncProgressFromKobo: (mountPath: string) => ipcRenderer.invoke('kobo:syncProgress', mountPath),
  ejectKobo: (mountPath: string) => ipcRenderer.invoke('kobo:eject', mountPath),

  // Settings & Utilities
  getSettings: () => ipcRenderer.invoke('settings:get'),
  updateSettings: (patch: Partial<AppSettings>) => ipcRenderer.invoke('settings:update', patch),
  pickFolder: (title?: string) => ipcRenderer.invoke('dialog:pickFolder', title),
  importLegacyCliLibrary: (folderPath?: string) => ipcRenderer.invoke('library:importCli', folderPath),
  exportLibraryBackup: () => ipcRenderer.invoke('library:exportBackup'),
  importLibraryBackup: (filePath?: string) => ipcRenderer.invoke('library:importBackup', filePath),
  getAppInfo: () => ipcRenderer.invoke('app:info'),

  // Events
  onDownloadProgress: (callback: (progress: DownloadTaskProgress) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, progress: DownloadTaskProgress) =>
      callback(progress);
    ipcRenderer.on('event:downloadProgress', handler);
    return () => ipcRenderer.removeListener('event:downloadProgress', handler);
  },
  onLibraryChanged: (callback: () => void) => {
    const handler = () => callback();
    ipcRenderer.on('event:libraryChanged', handler);
    return () => ipcRenderer.removeListener('event:libraryChanged', handler);
  },
  onKoboStatusChanged: (callback: (devices: KoboDevice[]) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, devices: KoboDevice[]) => callback(devices);
    ipcRenderer.on('event:koboStatus', handler);
    return () => ipcRenderer.removeListener('event:koboStatus', handler);
  },
  onKoboProgressSynced: (
    callback: (payload: { deviceName: string; result: import('../shared/types').KoboProgressSyncResult }) => void
  ) => {
    const handler = (
      _event: Electron.IpcRendererEvent,
      payload: { deviceName: string; result: import('../shared/types').KoboProgressSyncResult }
    ) => callback(payload);
    ipcRenderer.on('event:koboProgressSynced', handler);
    return () => ipcRenderer.removeListener('event:koboProgressSynced', handler);
  },
  onBookmeterChanged: (callback: () => void) => {
    const handler = () => callback();
    ipcRenderer.on('event:bookmeterChanged', handler);
    return () => ipcRenderer.removeListener('event:bookmeterChanged', handler);
  },
};

contextBridge.exposeInMainWorld('desktopApi', api);
