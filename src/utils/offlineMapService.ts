import { PMTiles, TileType, type RangeResponse, type Source } from 'pmtiles';
import type { OfflineMapFileMeta } from '../types/launcher';

const DB_NAME = 'autodash_offline_maps_v1';
const DB_VERSION = 1;
const STORE_FILES = 'files';
const STORE_TILES = 'tiles';
const PRIMARY_FILE_KEY = 'primary';
const CACHE_META_KEY = 'cache_meta';

export const OFFLINE_MAP_CHANGED_EVENT = 'autodash-offline-map-changed';

interface StoredPmtilesRecord {
  id: string;
  blob: Blob;
  meta: OfflineMapFileMeta;
}

export interface OfflineCacheRegionMeta {
  id: string;
  centerLat: number;
  centerLon: number;
  radiusKm: number;
  source: 'esri' | 'carto' | 'custom';
  updatedAt: number;
}

interface StoredTileRecord {
  key: string;
  z: number;
  x: number;
  y: number;
  blob: Blob;
  source?: string;
  cachedAt: number;
}

let sessionFallbackBlob: Blob | null = null;
let sessionFallbackMeta: OfflineMapFileMeta | null = null;

function openOfflineDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_FILES)) {
        db.createObjectStore(STORE_FILES, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_TILES)) {
        const tileStore = db.createObjectStore(STORE_TILES, { keyPath: 'key' });
        tileStore.createIndex('byZ', 'z', { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Failed to open offline map DB'));
  });
}

function idbReq<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('IndexedDB request error'));
  });
}

function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('IndexedDB transaction error'));
    tx.onabort = () => reject(tx.error || new Error('IndexedDB transaction aborted'));
  });
}

export class BlobRangeSource implements Source {
  private keyName: string;
  private blob: Blob;

  constructor(keyName: string, blob: Blob) {
    this.keyName = keyName;
    this.blob = blob;
  }

  getKey(): string {
    return this.keyName;
  }

  async getBytes(offset: number, length: number): Promise<RangeResponse> {
    const slice = this.blob.slice(offset, offset + length);
    const data = await slice.arrayBuffer();
    return { data };
  }
}

export function emitOfflineMapChanged(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(OFFLINE_MAP_CHANGED_EVENT));
  }
}

export async function saveOfflinePmtilesFile(
  file: File
): Promise<{ meta: OfflineMapFileMeta; persisted: boolean }> {
  const source = new BlobRangeSource(`local:${file.name}:${file.size}`, file);
  const pmtiles = new PMTiles(source);
  const header = await pmtiles.getHeader();
  const metadata = (await pmtiles.getMetadata().catch(() => null)) as
    | { vector_layers?: Array<{ id?: string }> }
    | null;

  const isVector = header.tileType === TileType.Mvt || header.tileType === TileType.Mlt;
  const vectorLayers = Array.isArray(metadata?.vector_layers)
    ? metadata!.vector_layers
        .map((l) => (typeof l?.id === 'string' ? l.id : ''))
        .filter(Boolean)
    : [];

  const meta: OfflineMapFileMeta = {
    name: file.name,
    size: file.size,
    tileType: isVector ? 'mvt' : 'raster',
    minZoom: header.minZoom,
    maxZoom: header.maxZoom,
    centerLat: header.centerLat,
    centerLon: header.centerLon,
    bounds: [header.minLon, header.minLat, header.maxLon, header.maxLat],
    vectorLayers,
    updatedAt: Date.now(),
  };

  sessionFallbackBlob = file;
  sessionFallbackMeta = meta;

  let persisted = false;
  try {
    const db = await openOfflineDb();
    const tx = db.transaction(STORE_FILES, 'readwrite');
    tx.objectStore(STORE_FILES).put({
      id: PRIMARY_FILE_KEY,
      blob: file,
      meta,
    } satisfies StoredPmtilesRecord);
    await txDone(tx);
    db.close();
    persisted = true;
  } catch {
    persisted = false;
  }

  emitOfflineMapChanged();
  return { meta, persisted };
}

export async function getActiveOfflinePmtiles(): Promise<{
  pmtiles: PMTiles;
  meta: OfflineMapFileMeta;
} | null> {
  if (sessionFallbackBlob && sessionFallbackMeta) {
    const key = `local-offline-map-${sessionFallbackMeta.updatedAt}`;
    return {
      pmtiles: new PMTiles(new BlobRangeSource(key, sessionFallbackBlob)),
      meta: sessionFallbackMeta,
    };
  }

  try {
    const db = await openOfflineDb();
    const tx = db.transaction(STORE_FILES, 'readonly');
    const rec = await idbReq<StoredPmtilesRecord | undefined>(
      tx.objectStore(STORE_FILES).get(PRIMARY_FILE_KEY)
    );
    db.close();
    if (!rec?.blob || !rec?.meta) return null;
    sessionFallbackBlob = rec.blob;
    sessionFallbackMeta = rec.meta;
    const key = `local-offline-map-${rec.meta.updatedAt}`;
    return {
      pmtiles: new PMTiles(new BlobRangeSource(key, rec.blob)),
      meta: rec.meta,
    };
  } catch {
    return null;
  }
}

export async function clearOfflinePmtiles(): Promise<void> {
  sessionFallbackBlob = null;
  sessionFallbackMeta = null;
  try {
    const db = await openOfflineDb();
    const tx = db.transaction(STORE_FILES, 'readwrite');
    tx.objectStore(STORE_FILES).delete(PRIMARY_FILE_KEY);
    await txDone(tx);
    db.close();
  } catch {
    // ignore
  }
  emitOfflineMapChanged();
}

export async function getOfflineCacheMeta(): Promise<OfflineCacheRegionMeta | null> {
  try {
    const db = await openOfflineDb();
    const tx = db.transaction(STORE_FILES, 'readonly');
    const rec = await idbReq<OfflineCacheRegionMeta | undefined>(
      tx.objectStore(STORE_FILES).get(CACHE_META_KEY)
    );
    db.close();
    if (rec && rec.source === 'carto') {
      // CARTO now returns "API KEY REQUIRED" watermarked PNGs; wipe old CARTO cache automatically
      await clearOfflineTilesCache();
      return null;
    }
    return rec && typeof rec.centerLat === 'number' ? rec : null;
  } catch {
    return null;
  }
}

async function saveOfflineCacheMeta(meta: OfflineCacheRegionMeta): Promise<void> {
  try {
    const db = await openOfflineDb();
    const tx = db.transaction(STORE_FILES, 'readwrite');
    tx.objectStore(STORE_FILES).put(meta);
    await txDone(tx);
    db.close();
  } catch {
    // ignore
  }
}

export async function getOfflineTileBlob(z: number, x: number, y: number): Promise<Blob | null> {
  try {
    const db = await openOfflineDb();
    const tx = db.transaction(STORE_TILES, 'readonly');
    const rec = await idbReq<StoredTileRecord | undefined>(
      tx.objectStore(STORE_TILES).get(`${z}/${x}/${y}`)
    );
    db.close();
    return rec?.blob ?? null;
  } catch {
    return null;
  }
}

export interface OfflineTileLookupResult {
  blob: Blob;
  crop: { sxRatio: number; syRatio: number; sizeRatio: number } | null;
}

/**
 * Looks up the exact cached tile (z, x, y) or falls back up to 5 parent zoom levels
 * so zoomed-in areas still display cached map detail instead of an empty black screen.
 */
export async function getOfflineTileWithFallback(
  z: number,
  x: number,
  y: number
): Promise<OfflineTileLookupResult | null> {
  try {
    const db = await openOfflineDb();
    const tx = db.transaction(STORE_TILES, 'readonly');
    const store = tx.objectStore(STORE_TILES);

    const exact = await idbReq<StoredTileRecord | undefined>(store.get(`${z}/${x}/${y}`));
    if (exact?.blob && exact.blob.size > 100) {
      db.close();
      return { blob: exact.blob, crop: null };
    }

    for (let dz = 1; dz <= 5; dz++) {
      const pz = z - dz;
      if (pz < 0) break;
      const scale = 2 ** dz;
      const px = Math.floor(x / scale);
      const py = Math.floor(y / scale);
      const parent = await idbReq<StoredTileRecord | undefined>(store.get(`${pz}/${px}/${py}`));
      if (parent?.blob && parent.blob.size > 100) {
        db.close();
        const subX = x - px * scale;
        const subY = y - py * scale;
        return {
          blob: parent.blob,
          crop: {
            sxRatio: subX / scale,
            syRatio: subY / scale,
            sizeRatio: 1 / scale,
          },
        };
      }
    }

    db.close();
    return null;
  } catch {
    return null;
  }
}

export async function putOfflineTileBlob(
  z: number,
  x: number,
  y: number,
  blob: Blob,
  source = 'esri'
): Promise<void> {
  try {
    const db = await openOfflineDb();
    const tx = db.transaction(STORE_TILES, 'readwrite');
    tx.objectStore(STORE_TILES).put({
      key: `${z}/${x}/${y}`,
      z,
      x,
      y,
      blob,
      source,
      cachedAt: Date.now(),
    } satisfies StoredTileRecord);
    await txDone(tx);
    db.close();
  } catch {
    // ignore quota errors
  }
}

export async function getOfflineTilesStats(): Promise<{ count: number; bytes: number }> {
  try {
    const db = await openOfflineDb();
    const tx = db.transaction(STORE_TILES, 'readonly');
    const store = tx.objectStore(STORE_TILES);
    let count = 0;
    let bytes = 0;
    await new Promise<void>((resolve, reject) => {
      const req = store.openCursor();
      req.onsuccess = () => {
        const cursor = req.result;
        if (!cursor) {
          resolve();
          return;
        }
        const val = cursor.value as StoredTileRecord;
        count += 1;
        bytes += val.blob?.size || 0;
        cursor.continue();
      };
      req.onerror = () => reject(req.error);
    });
    db.close();
    return { count, bytes };
  } catch {
    return { count: 0, bytes: 0 };
  }
}

export async function clearOfflineTilesCache(): Promise<void> {
  try {
    const db = await openOfflineDb();
    const tx1 = db.transaction([STORE_TILES, STORE_FILES], 'readwrite');
    tx1.objectStore(STORE_TILES).clear();
    tx1.objectStore(STORE_FILES).delete(CACHE_META_KEY);
    await txDone(tx1);
    db.close();
  } catch {
    // ignore
  }
  emitOfflineMapChanged();
}

export function lonLatToTile(lon: number, lat: number, zoom: number): { x: number; y: number } {
  const n = 2 ** zoom;
  const x = Math.max(0, Math.min(n - 1, Math.floor(((lon + 180) / 360) * n)));
  const latRad = (Math.max(-85, Math.min(85, lat)) * Math.PI) / 180;
  const y = Math.max(
    0,
    Math.min(n - 1, Math.floor(((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n))
  );
  return { x, y };
}

/**
 * Enumerates tiles across z9..z15 sorted radially from the center point at each zoom level,
 * so the car's exact surroundings are always downloaded first before the 1600-tile cap.
 */
export function enumerateAreaTiles(
  lat: number,
  lon: number,
  radiusKm: number,
  minZoom = 9,
  maxZoom = 15
): Array<{ z: number; x: number; y: number }> {
  const latDelta = radiusKm / 111.32;
  const cosLat = Math.max(0.2, Math.cos((lat * Math.PI) / 180));
  const lonDelta = radiusKm / (111.32 * cosLat);

  const minLat = lat - latDelta;
  const maxLat = lat + latDelta;
  const minLon = lon - lonDelta;
  const maxLon = lon + lonDelta;

  const list: Array<{ z: number; x: number; y: number }> = [];
  for (let z = minZoom; z <= maxZoom; z++) {
    const tl = lonLatToTile(minLon, maxLat, z);
    const br = lonLatToTile(maxLon, minLat, z);
    const center = lonLatToTile(lon, lat, z);
    const xStart = Math.min(tl.x, br.x);
    const xEnd = Math.max(tl.x, br.x);
    const yStart = Math.min(tl.y, br.y);
    const yEnd = Math.max(tl.y, br.y);

    const ring: Array<{ z: number; x: number; y: number; d2: number }> = [];
    for (let x = xStart; x <= xEnd; x++) {
      for (let y = yStart; y <= yEnd; y++) {
        const dx = x - center.x;
        const dy = y - center.y;
        ring.push({ z, x, y, d2: dx * dx + dy * dy });
      }
    }
    ring.sort((a, b) => a.d2 - b.d2);

    for (const item of ring) {
      list.push({ z: item.z, x: item.x, y: item.y });
      if (list.length >= 1600) return list;
    }
  }
  return list;
}

export function resolveTileUrl(
  template: string,
  z: number,
  x: number,
  y: number,
  subdomains: string[] = ['a', 'b', 'c', 'd']
): string {
  const s = subdomains[(x + y) % subdomains.length] || 'a';
  return template
    .replace('{s}', s)
    .replace('{z}', String(z))
    .replace('{x}', String(x))
    .replace('{y}', String(y))
    .replace('{r}', '');
}

export const DEFAULT_OFFLINE_RASTER_URL =
  'https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}';

export async function downloadOfflineAreaTiles(params: {
  lat: number;
  lon: number;
  radiusKm: number;
  tileUrlTemplate?: string;
  forceReplaceOld?: boolean;
  signal?: AbortSignal;
  onProgress?: (info: { done: number; total: number; downloaded: number; skipped: number; failed: number }) => void;
}): Promise<{ downloaded: number; skipped: number; failed: number }> {
  const tpl = params.tileUrlTemplate || DEFAULT_OFFLINE_RASTER_URL;
  const isCustom = tpl !== DEFAULT_OFFLINE_RASTER_URL;

  if (params.forceReplaceOld) {
    await clearOfflineTilesCache();
  }

  const coords = enumerateAreaTiles(params.lat, params.lon, params.radiusKm, 9, 15);
  const total = coords.length;
  let done = 0;
  let downloaded = 0;
  let skipped = 0;
  let failed = 0;
  let cursor = 0;

  const worker = async () => {
    while (cursor < coords.length) {
      if (params.signal?.aborted) return;
      const item = coords[cursor++];
      if (!params.forceReplaceOld) {
        const existing = await getOfflineTileBlob(item.z, item.x, item.y);
        if (existing) {
          skipped += 1;
          done += 1;
          params.onProgress?.({ done, total, downloaded, skipped, failed });
          continue;
        }
      }

      const url = resolveTileUrl(tpl, item.z, item.x, item.y);
      try {
        const ac = new AbortController();
        const timeout = setTimeout(() => ac.abort(), 8000);
        const onOuterAbort = () => ac.abort();
        params.signal?.addEventListener('abort', onOuterAbort, { once: true });

        const resp = await fetch(url, { signal: ac.signal });
        clearTimeout(timeout);
        params.signal?.removeEventListener('abort', onOuterAbort);

        const ctype = resp.headers.get('content-type') || '';
        const blocked = resp.headers.get('x-blocked');
        if (resp.ok && !blocked && ctype.startsWith('image/')) {
          const blob = await resp.blob();
          if (blob.size > 150) {
            await putOfflineTileBlob(item.z, item.x, item.y, blob, isCustom ? 'custom' : 'esri');
            downloaded += 1;
          } else {
            failed += 1;
          }
        } else {
          failed += 1;
        }
      } catch {
        if (!params.signal?.aborted) failed += 1;
      }
      done += 1;
      params.onProgress?.({ done, total, downloaded, skipped, failed });
    }
  };

  await Promise.all([worker(), worker(), worker(), worker()]);
  await saveOfflineCacheMeta({
    id: CACHE_META_KEY,
    centerLat: params.lat,
    centerLon: params.lon,
    radiusKm: params.radiusKm,
    source: isCustom ? 'custom' : 'esri',
    updatedAt: Date.now(),
  });
  emitOfflineMapChanged();
  return { downloaded, skipped, failed };
}
