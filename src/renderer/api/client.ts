import { DesktopAPI } from '../../shared/types';

declare global {
  interface Window {
    desktopApi?: DesktopAPI;
  }
}

const EVENT_METHODS = new Set<keyof DesktopAPI>([
  'onDownloadProgress',
  'onLibraryChanged',
  'onKoboStatusChanged',
  'onKoboProgressSynced',
  'onBookmeterChanged',
]);

let previewApiPromise: Promise<DesktopAPI> | null = null;
let lazyProxy: DesktopAPI | null = null;

function loadBrowserPreviewApi(): Promise<DesktopAPI> {
  if (!previewApiPromise) {
    previewApiPromise = import('./browserPreviewApi').then((mod) =>
      mod.createBrowserPreviewApi()
    );
  }
  return previewApiPromise;
}

/**
 * Returns the real Electron preload DesktopAPI directly when available.
 * In standalone browser preview mode, dynamically imports the ~48KB demo mock
 * so Electron production startup never parses or bundles browser-only demo data.
 */
export function getDesktopApi(): DesktopAPI {
  if (window.desktopApi) {
    return window.desktopApi;
  }

  if (!lazyProxy) {
    lazyProxy = new Proxy({} as DesktopAPI, {
      get(_target, prop: string) {
        if (EVENT_METHODS.has(prop as keyof DesktopAPI)) {
          return (cb: (...args: any[]) => void) => {
            let unsub: (() => void) | null = null;
            let disposed = false;
            loadBrowserPreviewApi().then((realApi) => {
              if (disposed) return;
              const fn = (realApi as any)[prop];
              if (typeof fn === 'function') {
                unsub = fn(cb);
              }
            });
            return () => {
              disposed = true;
              if (unsub) unsub();
            };
          };
        }
        return (...args: any[]) =>
          loadBrowserPreviewApi().then((realApi) => (realApi as any)[prop](...args));
      },
    });
  }

  return lazyProxy;
}
