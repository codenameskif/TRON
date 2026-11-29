import { setWorkerUrl } from 'maplibre-gl';
import maplibreWorkerCode from 'maplibre-gl/dist/maplibre-gl-worker.mjs?raw';

let initializedWorkerUrl: string | null = null;

/**
 * Loads MapLibre's self-contained worker bundle via an in-memory Blob URL
 * (or data URL in opaque-origin iframes) so Vite dev-server transforms,
 * proxy redirects, and `.vite/deps` pre-bundling never break worker creation.
 */
export function ensureMapLibreWorkerUrl(): string {
  if (initializedWorkerUrl) return initializedWorkerUrl;
  if (typeof window === 'undefined') return '';

  if (globalThis.origin === 'null') {
    initializedWorkerUrl = `data:text/javascript;charset=utf-8,${encodeURIComponent(maplibreWorkerCode)}`;
  } else if (typeof Blob !== 'undefined' && typeof URL !== 'undefined') {
    const blob = new Blob([maplibreWorkerCode], { type: 'text/javascript' });
    initializedWorkerUrl = URL.createObjectURL(blob);
  }

  if (initializedWorkerUrl) {
    setWorkerUrl(initializedWorkerUrl);
  }
  return initializedWorkerUrl || '';
}
