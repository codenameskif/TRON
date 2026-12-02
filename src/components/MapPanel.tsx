import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  APILoadingStatus,
  APIProvider,
  AdvancedMarker,
  Map as GoogleMap,
  useApiLoadingStatus,
  useMap,
  useMapsLibrary,
} from '@vis.gl/react-google-maps';
import L from 'leaflet';
import { leafletRasterLayer, type PMTiles } from 'pmtiles';
import {
  Check,
  Crosshair,
  ExternalLink,
  HardDrive,
  Loader2,
  LocateFixed,
  MapPin,
  Maximize2,
  Minimize2,
  Minus,
  Navigation,
  Pencil,
  Plus,
  Route,
  Search,
  TrafficCone,
  X,
} from 'lucide-react';
import type { CityCoord, MapColorMode, MapSettingsConfig, MapShortcut, OfflineMapFileMeta } from '../types/launcher';
import { getQuickMapOption, launchQuickMapApp } from '../utils/externalMaps';
import {
  DEFAULT_OFFLINE_RASTER_URL,
  OFFLINE_MAP_CHANGED_EVENT,
  getActiveOfflinePmtiles,
  getOfflineCacheMeta,
  getOfflineTileWithFallback,
  getOfflineTilesStats,
  resolveTileUrl,
  type OfflineCacheRegionMeta,
} from '../utils/offlineMapService';
import { computeOsmRoute, searchOsmPlaces, type OsmPlaceResult } from '../utils/osmService';
import { MapShortcutModal, getShortcutAccent, renderShortcutIcon } from './MapShortcutModal';
import { AlertMessageIcon } from './NotificationTicker';
import { OfflineVectorMap } from './OfflineVectorMap';
import { OpenFreeVectorMap } from './OpenFreeVectorMap';

export interface MapRoadStatus {
  sev: 'bad' | 'warn' | 'ok' | 'info';
  ic: string;
  t: string;
  s?: string;
}

interface MapPanelProps {
  theme: 'dark' | 'light';
  city: CityCoord;
  gpsPos: { lat: number; lon: number; heading: number | null; live: boolean } | null;
  speedKmh: number;
  shortcuts: MapShortcut[];
  mapSettings: MapSettingsConfig;
  roadStatus?: MapRoadStatus | null;
  onTapRoadStatus?: () => void;
  onUpdateMapSettings?: (next: MapSettingsConfig) => void;
  onUpdateShortcuts: (next: MapShortcut[]) => void;
  onToast?: (msg: string, opts?: { sev?: 'bad' | 'warn' | 'ok' | 'info' }) => void;
  expanded?: boolean;
  onToggleExpand?: () => void;
}

interface RouteTarget {
  shortcutId?: string;
  name: string;
  address?: string;
  lat: number;
  lng: number;
}

interface RouteSummary {
  distanceMeters: number;
  durationMillis: number;
}

export function getEnvGoogleMapsApiKey(): string {
  return (
    (import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined) ||
    ((globalThis as { GOOGLE_MAPS_API_KEY?: string }).GOOGLE_MAPS_API_KEY ?? '')
  ).trim();
}

export function isValidMapsApiKey(key?: string): boolean {
  const k = (key ?? '').trim();
  return Boolean(k && k.startsWith('AIza') && k.length >= 20);
}

function isQuotaError(err: unknown): boolean {
  const msg = String((err as { message?: string; status?: string })?.message || err || '');
  const status = String((err as { status?: string })?.status || '');
  return (
    status === 'RESOURCE_EXHAUSTED' ||
    status === 'OVER_QUERY_LIMIT' ||
    msg.includes('RESOURCE_EXHAUSTED') ||
    msg.includes('OVER_QUERY_LIMIT') ||
    msg.includes('429')
  );
}

function haversineMeters(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

/** Editable quick-destination strip at bottom of map */
const MapShortcutsStrip: React.FC<{
  shortcuts: MapShortcut[];
  activeShortcutId?: string;
  searchingId: string | null;
  editMode: boolean;
  roadStatus?: MapRoadStatus | null;
  onTapRoadStatus?: () => void;
  onToggleEditMode: () => void;
  onTapShortcut: (s: MapShortcut) => void;
  onAddShortcut: () => void;
}> = ({
  shortcuts,
  activeShortcutId,
  searchingId,
  editMode,
  roadStatus,
  onTapRoadStatus,
  onToggleEditMode,
  onTapShortcut,
  onAddShortcut,
}) => {
  const roadColorClass =
    roadStatus?.sev === 'bad'
      ? 'text-[var(--bad)]'
      : roadStatus?.sev === 'warn'
      ? 'text-[var(--warn)]'
      : roadStatus?.sev === 'ok'
      ? 'text-[var(--ok)]'
      : 'text-[var(--blue)]';

  return (
    <div className="anim-slide-up anim-delay-2 absolute bottom-3.5 left-3 right-[66px] z-10 flex flex-col gap-1.5 pointer-events-none">
      {roadStatus && (
        <button
          type="button"
          onClick={onTapRoadStatus}
          title={roadStatus.s ? `${roadStatus.t} — ${roadStatus.s}` : roadStatus.t}
          className="pointer-events-auto self-start max-w-full min-h-[44px] inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-[var(--fl2)] border border-[var(--bd)]/50 shadow-md hover:border-[var(--blue)]/60 transition-colors text-left"
        >
          <span className={`shrink-0 ${roadColorClass}`}>
            <AlertMessageIcon ic={roadStatus.ic} className="w-4 h-4" />
          </span>
          <span className="min-w-0 flex items-baseline gap-1.5 overflow-hidden">
            <b className="text-xs font-semibold text-[var(--text)] truncate shrink-0 max-w-[200px] sm:max-w-none">
              {roadStatus.t}
            </b>
            {roadStatus.s && (
              <span className="text-xs text-[var(--muted)] truncate hidden sm:inline">
                {roadStatus.s}
              </span>
            )}
          </span>
        </button>
      )}
      <div className="pointer-events-auto flex items-center gap-1.5 overflow-x-auto no-scrollbar py-0.5 pr-1">
      {shortcuts.map((s) => {
        const isActive = activeShortcutId === s.id;
        const isBusy = searchingId === s.id;
        const accent = getShortcutAccent(s.icon);
        const hasCoords = s.lat != null && s.lng != null;
        const subText = hasCoords
          ? s.placeName || 'Сохранено'
          : s.searchQuery
          ? 'Рядом'
          : 'Задать';

        return (
          <button
            key={s.id}
            type="button"
            onClick={() => onTapShortcut(s)}
            title={s.address || s.placeName || s.label}
            className={`group relative shrink-0 min-h-[44px] flex items-center gap-2 px-2.5 py-1.5 rounded-xl border shadow-md transition-colors active:scale-95 ${
              isActive
                ? 'bg-[var(--blue)] text-[var(--onb)] border-[var(--blue)]'
                : editMode
                ? 'bg-[var(--pbg)] text-[var(--text)] border-dashed border-[var(--blue)]/80 hover:border-[var(--blue)]'
                : 'bg-[var(--fl2)] text-[var(--text)] border-[var(--bd)]/50 hover:border-[var(--blue)]/60'
            }`}
          >
            <span
              className="w-7 h-7 rounded-lg grid place-items-center shrink-0 transition-colors"
              style={{
                backgroundColor: isActive ? 'rgba(255,255,255,0.22)' : `${accent}22`,
                color: isActive ? 'inherit' : accent,
              }}
            >
              {isBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : renderShortcutIcon(s.icon, 'w-3.5 h-3.5')}
            </span>

            <span className="text-left min-w-0 max-w-[118px]">
              <b className="block text-xs font-semibold leading-tight truncate">{s.label}</b>
              <span
                className={`block text-xs leading-tight truncate mt-0.5 ${
                  isActive ? 'opacity-85' : 'text-[var(--muted)]'
                }`}
              >
                {subText}
              </span>
            </span>

            {editMode && (
              <span className="ml-0.5 w-4 h-4 rounded-full bg-[var(--blue)] text-[var(--onb)] grid place-items-center shrink-0">
                <Pencil className="w-2.5 h-2.5" />
              </span>
            )}
          </button>
        );
      })}

      {editMode && shortcuts.length < 6 && (
        <button
          type="button"
          onClick={onAddShortcut}
          title="Добавить свой виджет"
          aria-label="Добавить виджет на карту"
          className="shrink-0 grid place-items-center w-11 h-11 rounded-xl bg-[var(--fl2)] border border-dashed border-[var(--blue)] text-[var(--blue)] shadow-md hover:bg-[var(--blue)]/10 transition-colors"
        >
          <Plus className="w-4 h-4" />
        </button>
      )}

      <button
        type="button"
        onClick={onToggleEditMode}
        title={editMode ? 'Завершить редактирование' : 'Редактировать виджеты на карте'}
        aria-label={editMode ? 'Готово' : 'Редактировать виджеты'}
        className={`shrink-0 grid place-items-center w-11 h-11 rounded-xl border shadow-md transition-colors ${
          editMode
            ? 'bg-[var(--blue)] text-[var(--onb)] border-[var(--blue)]'
            : 'bg-[var(--fl2)] text-[var(--ico2)] border-[var(--bd)]/50 hover:text-[var(--text)]'
        }`}
      >
        {editMode ? <Check className="w-4 h-4" /> : <Pencil className="w-4 h-4" />}
      </button>
      </div>
    </div>
  );
};

/** Fallback Leaflet map used when offline, in CARTO/Custom raster mode, or when WebGL/Google Maps is unavailable */
const LeafletFallbackMap: React.FC<{
  theme: 'dark' | 'light';
  activeLat: number;
  activeLon: number;
  heading: number;
  followCar: boolean;
  onUserDrag: () => void;
  recenterSignal: number;
  zoomRequest?: { seq: number; delta: 1 | -1 } | null;
  destination: RouteTarget | null;
  pickMode: boolean;
  onPickLocation?: (lat: number, lng: number) => void;
  mapSettings?: MapSettingsConfig;
  expanded?: boolean;
  offlineRasterArchive?: { pmtiles: PMTiles; meta: OfflineMapFileMeta } | null;
  offlinePreferCache?: boolean;
  onSwitchOnline?: () => void;
  onRouteSummary?: (summary: RouteSummary | null) => void;
  onRouteError?: (err: string | null) => void;
}> = ({
  theme,
  activeLat,
  activeLon,
  heading,
  followCar,
  onUserDrag,
  recenterSignal,
  zoomRequest,
  destination,
  pickMode,
  onPickLocation,
  mapSettings,
  expanded,
  offlineRasterArchive,
  offlinePreferCache,
  onSwitchOnline,
  onRouteSummary,
  onRouteError,
}) => {
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const tileRef = useRef<L.Layer | null>(null);
  const prevTileTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const markerRef = useRef<L.Marker | null>(null);
  const destMarkerRef = useRef<L.Marker | null>(null);
  const routeLineRef = useRef<L.Polyline | null>(null);
  const pickRef = useRef({ pickMode, onPickLocation });
  pickRef.current = { pickMode, onPickLocation };
  const [offlineEmptyNotice, setOfflineEmptyNotice] = useState(false);

  useEffect(() => {
    const el = mapContainerRef.current;
    if (!el || mapRef.current) return;

    const map = L.map(el, {
      center: [activeLat, activeLon],
      zoom: 14,
      zoomControl: false,
      attributionControl: true,
    });
    mapRef.current = map;

    const icon = L.divIcon({
      className: 'autodash-car-pin',
      html: `<div style="width:32px;height:32px;display:grid;place-items:center;transform:rotate(${heading}deg);transition:transform 0.3s ease;">
        <svg width="28" height="28" viewBox="0 0 24 24" fill="var(--blue)" stroke="#ffffff" stroke-width="2">
          <path d="M12 2L4.5 20.29l.71.71L12 18l6.79 3 .71-.71z"/>
        </svg>
      </div>`,
      iconSize: [32, 32],
      iconAnchor: [16, 16],
    });
    markerRef.current = L.marker([activeLat, activeLon], { icon }).addTo(map);
    map.on('dragstart', onUserDrag);
    map.on('click', (e: L.LeafletMouseEvent) => {
      if (pickRef.current.pickMode && pickRef.current.onPickLocation) {
        pickRef.current.onPickLocation(e.latlng.lat, e.latlng.lng);
      }
    });

    let resizeRaf = 0;
    const ro = new ResizeObserver(() => {
      if (resizeRaf) cancelAnimationFrame(resizeRaf);
      resizeRaf = requestAnimationFrame(() => {
        resizeRaf = 0;
        map.invalidateSize();
      });
    });
    ro.observe(el);

    return () => {
      if (resizeRaf) cancelAnimationFrame(resizeRaf);
      ro.disconnect();
      if (prevTileTimerRef.current) clearTimeout(prevTileTimerRef.current);
      map.remove();
      mapRef.current = null;
      markerRef.current = null;
      destMarkerRef.current = null;
      routeLineRef.current = null;
      tileRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const osmSource = mapSettings?.osmTileSource ?? 'openfreemap';
  const osmCustomUrl = mapSettings?.osmCustomTileUrl ?? '';
  const osmTileKey = mapSettings?.osmTileApiKey ?? '';
  const isOfflineRasterArchive = Boolean(
    offlineRasterArchive && offlineRasterArchive.meta.tileType === 'raster' && offlinePreferCache
  );
  const hasCustomUrl = Boolean(
    osmSource === 'custom' &&
      osmCustomUrl.includes('{z}') &&
      osmCustomUrl.includes('{x}') &&
      osmCustomUrl.includes('{y}')
  );
  const usesNativeDarkTiles = false;
  const applyDarkTileFilter = theme === 'dark' && !usesNativeDarkTiles;

  // For ArcGIS/OSM, offline cache, PMTiles, and custom URLs, Day/Night toggles CSS filter instantaneously without reloading tiles.
  const tileUrlThemeKey = 'fixed';

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (prevTileTimerRef.current) {
      clearTimeout(prevTileTimerRef.current);
      prevTileTimerRef.current = null;
    }

    const oldLayer = tileRef.current;
    setOfflineEmptyNotice(false);

    const swapLayer = (nextLayer: L.Layer) => {
      tileRef.current = nextLayer.addTo(map);
      if (!oldLayer) return;

      let cleaned = false;
      const cleanupOld = () => {
        if (cleaned) return;
        cleaned = true;
        if (prevTileTimerRef.current) {
          clearTimeout(prevTileTimerRef.current);
          prevTileTimerRef.current = null;
        }
        if (mapRef.current && mapRef.current.hasLayer(oldLayer)) {
          mapRef.current.removeLayer(oldLayer);
        }
      };

      (nextLayer as L.GridLayer).once?.('load', cleanupOld);
      prevTileTimerRef.current = setTimeout(cleanupOld, 1200);
    };

    if (isOfflineRasterArchive && offlineRasterArchive) {
      const layer = leafletRasterLayer(offlineRasterArchive.pmtiles, {
        maxZoom: offlineRasterArchive.meta.maxZoom || 18,
        attribution: '© OpenStreetMap · Офлайн-карта',
      }) as L.Layer;
      swapLayer(layer);
      return;
    }

    let url = DEFAULT_OFFLINE_RASTER_URL;
    let subdomains: string[] = [];
    let attribution = '© Esri · OpenStreetMap';

    if (osmSource === 'osm') {
      url = 'https://{s}.tile.openstreetmap.fr/osmfr/{z}/{x}/{y}.png';
      subdomains = ['a', 'b', 'c'];
      attribution = '© OpenStreetMap';
    }

    if (hasCustomUrl) {
      url = osmCustomUrl.replace(/\{apiKey\}|\{apikey\}/g, encodeURIComponent(osmTileKey));
      subdomains = osmCustomUrl.includes('{s}') ? ['a', 'b', 'c'] : [];
      attribution = '© OpenStreetMap';
    }

    const shouldTryOfflineCache =
      Boolean(offlinePreferCache) ||
      (typeof navigator !== 'undefined' && !navigator.onLine);

    let tileHits = 0;
    let tileMisses = 0;

    const OfflineFirstLayer = L.GridLayer.extend({
      createTile: function (coords: L.Coords, done: L.DoneCallback) {
        const wrapper = document.createElement('div') as HTMLDivElement & {
          _objUrl?: string;
          _aborted?: boolean;
        };
        wrapper.style.width = '256px';
        wrapper.style.height = '256px';
        wrapper.style.overflow = 'hidden';

        const loadLiveTile = () => {
          if (wrapper._aborted) return;
          if (typeof navigator !== 'undefined' && !navigator.onLine) {
            tileMisses += 1;
            if (tileHits === 0 && tileMisses >= 4) {
              setOfflineEmptyNotice(true);
            }
            done(undefined, wrapper);
            return;
          }
          const img = document.createElement('img');
          img.alt = '';
          img.setAttribute('role', 'presentation');
          img.style.width = '256px';
          img.style.height = '256px';
          img.style.display = 'block';
          img.onload = () => {
            tileHits += 1;
            setOfflineEmptyNotice(false);
            done(undefined, wrapper);
          };
          img.onerror = () => done(undefined, wrapper);
          img.src = resolveTileUrl(url, coords.z, coords.x, coords.y, subdomains.length ? subdomains : ['a']);
          wrapper.appendChild(img);
        };

        if (!shouldTryOfflineCache) {
          loadLiveTile();
          return wrapper;
        }

        getOfflineTileWithFallback(coords.z, coords.x, coords.y)
          .then((result) => {
            if (wrapper._aborted) return;
            if (!result) {
              loadLiveTile();
              return;
            }

            if (result.crop) {
              const canvas = document.createElement('canvas');
              canvas.width = 256;
              canvas.height = 256;
              canvas.style.width = '256px';
              canvas.style.height = '256px';
              canvas.style.display = 'block';

              const objUrl = URL.createObjectURL(result.blob);
              wrapper._objUrl = objUrl;
              const tmp = new Image();
              tmp.onload = () => {
                if (!wrapper._aborted) {
                  const ctx = canvas.getContext('2d');
                  if (ctx && result.crop) {
                    const sx = result.crop.sxRatio * tmp.width;
                    const sy = result.crop.syRatio * tmp.height;
                    const sw = result.crop.sizeRatio * tmp.width;
                    const sh = result.crop.sizeRatio * tmp.height;
                    ctx.drawImage(tmp, sx, sy, sw, sh, 0, 0, 256, 256);
                  }
                  wrapper.appendChild(canvas);
                  tileHits += 1;
                  setOfflineEmptyNotice(false);
                }
                URL.revokeObjectURL(objUrl);
                wrapper._objUrl = undefined;
                done(undefined, wrapper);
              };
              tmp.onerror = () => {
                URL.revokeObjectURL(objUrl);
                wrapper._objUrl = undefined;
                loadLiveTile();
              };
              tmp.src = objUrl;
              return;
            }

            const objUrl = URL.createObjectURL(result.blob);
            wrapper._objUrl = objUrl;
            const img = document.createElement('img');
            img.alt = '';
            img.setAttribute('role', 'presentation');
            img.style.width = '256px';
            img.style.height = '256px';
            img.style.display = 'block';
            img.onload = () => {
              tileHits += 1;
              setOfflineEmptyNotice(false);
              done(undefined, wrapper);
            };
            img.onerror = () => {
              URL.revokeObjectURL(objUrl);
              wrapper._objUrl = undefined;
              loadLiveTile();
            };
            img.src = objUrl;
            wrapper.appendChild(img);
          })
          .catch(() => {
            loadLiveTile();
          });

        return wrapper;
      },
      _removeTile: function (key: string) {
        const entry = (
          this as unknown as {
            _tiles: Record<
              string,
              { el: HTMLDivElement & { _objUrl?: string; _aborted?: boolean }; coords: L.Coords }
            >;
          }
        )._tiles?.[key];
        if (entry?.el) {
          entry.el._aborted = true;
          if (entry.el._objUrl) {
            URL.revokeObjectURL(entry.el._objUrl);
          }
        }
        (L.GridLayer.prototype as unknown as { _removeTile: (k: string) => void })._removeTile.call(this, key);
      },
    });

    const nextLayer = new (OfflineFirstLayer as unknown as new (opts: L.GridLayerOptions) => L.Layer)({
      maxZoom: 19,
      attribution,
    });
    swapLayer(nextLayer);
  }, [tileUrlThemeKey, hasCustomUrl, osmCustomUrl, osmTileKey, isOfflineRasterArchive, offlineRasterArchive, offlinePreferCache]);

  useEffect(() => {
    const map = mapRef.current;
    const marker = markerRef.current;
    if (!map || !marker) return;
    marker.setLatLng([activeLat, activeLon]);
    const el = marker.getElement()?.firstElementChild as HTMLElement | null;
    if (el) el.style.transform = `rotate(${heading}deg)`;
    if (followCar && !destination) map.panTo([activeLat, activeLon], { animate: true, duration: 0.4 });
  }, [activeLat, activeLon, heading, followCar, destination]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (destMarkerRef.current) {
      map.removeLayer(destMarkerRef.current);
      destMarkerRef.current = null;
    }
    if (routeLineRef.current) {
      map.removeLayer(routeLineRef.current);
      routeLineRef.current = null;
    }
    if (!destination) {
      onRouteSummary?.(null);
      onRouteError?.(null);
      return;
    }

    let cancelled = false;
    onRouteSummary?.(null);
    onRouteError?.(null);

    const pinIcon = L.divIcon({
      className: 'autodash-dest-pin',
      html: `<div style="width:26px;height:26px;border-radius:9999px;background:#ff514d;border:2px solid #fff;box-shadow:0 4px 10px rgba(0,0,0,0.45);"></div>`,
      iconSize: [26, 26],
      iconAnchor: [13, 13],
    });
    destMarkerRef.current = L.marker([destination.lat, destination.lng], { icon: pinIcon }).addTo(map);

    routeLineRef.current = L.polyline(
      [
        [activeLat, activeLon],
        [destination.lat, destination.lng],
      ],
      { color: '#2e7bff', weight: 4, dashArray: '8 6', opacity: 0.85 }
    ).addTo(map);
    map.fitBounds(routeLineRef.current.getBounds(), { padding: [50, 90] });

    computeOsmRoute(activeLat, activeLon, destination.lat, destination.lng, mapSettings?.osmOrsApiKey).then((res) => {
      if (cancelled || !mapRef.current) return;
      if (!res) {
        onRouteError?.('Маршрут по прямой (нет связи с сервером маршрутизации)');
        return;
      }
      onRouteError?.(null);
      if (routeLineRef.current) {
        mapRef.current.removeLayer(routeLineRef.current);
      }
      routeLineRef.current = L.polyline(res.coords, {
        color: '#2e7bff',
        weight: 5,
        opacity: 0.92,
      }).addTo(mapRef.current);
      mapRef.current.fitBounds(routeLineRef.current.getBounds(), { padding: [50, 90] });
      onRouteSummary?.({
        distanceMeters: res.distanceMeters,
        durationMillis: res.durationMillis,
      });
    });

    return () => {
      cancelled = true;
      onRouteError?.(null);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [destination, mapSettings?.osmOrsApiKey]);

  useEffect(() => {
    if (recenterSignal > 0 && mapRef.current) {
      mapRef.current.setView([activeLat, activeLon], 15, { animate: true });
    }
  }, [recenterSignal, activeLat, activeLon]);

  useEffect(() => {
    if (!zoomRequest || !mapRef.current) return;
    if (zoomRequest.delta > 0) mapRef.current.zoomIn();
    else mapRef.current.zoomOut();
  }, [zoomRequest]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const rafId = requestAnimationFrame(() => map.invalidateSize({ animate: false }));
    const timerId = setTimeout(() => map.invalidateSize({ animate: false }), 120);
    return () => {
      cancelAnimationFrame(rafId);
      clearTimeout(timerId);
    };
  }, [expanded]);

  return (
    <div className="absolute inset-0 z-0">
      <div
        ref={mapContainerRef}
        className={`w-full h-full ${applyDarkTileFilter ? 'leaflet-dark-tiles' : ''} ${
          theme === 'dark' ? 'map-night-shift' : ''
        } ${pickMode ? 'cursor-crosshair' : ''}`}
      />
      {offlineEmptyNotice && (
        <div className="pointer-events-auto absolute inset-0 z-[5] grid place-items-center p-6 bg-[var(--bg)]/80">
          <div className="max-w-xs rounded-2xl bg-[var(--pbg)] border border-[var(--pbd)] px-4 py-3.5 text-center shadow-xl space-y-2">
            <p className="text-xs md:text-sm font-medium text-[var(--text)]">
              Для этой области нет сохранённых офлайн-тайлов
            </p>
            <p className="text-xs text-[var(--muted)]">
              Скачайте область в «Настройки → Карты» или перейдите на онлайн-карту.
            </p>
            {onSwitchOnline && (
              <button
                type="button"
                onClick={onSwitchOnline}
                className="px-3.5 py-1.5 rounded-xl bg-[var(--blue)] text-[var(--onb)] text-xs font-medium"
              >
                Включить онлайн-карту
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

/** Traffic overlay + camera follow controller + modern Routes API polyline renderer + markers */
const GoogleMapOverlays: React.FC<{
  activeLat: number;
  activeLon: number;
  heading: number;
  followCar: boolean;
  recenterSignal: number;
  zoomRequest?: { seq: number; delta: 1 | -1 } | null;
  showTraffic: boolean;
  destination: RouteTarget | null;
  shortcuts: MapShortcut[];
  onSelectShortcutPin: (s: MapShortcut) => void;
  onRouteSummary: (summary: RouteSummary | null) => void;
  onRouteError: (err: string | null) => void;
}> = ({
  activeLat,
  activeLon,
  heading,
  followCar,
  recenterSignal,
  zoomRequest,
  showTraffic,
  destination,
  shortcuts,
  onSelectShortcutPin,
  onRouteSummary,
  onRouteError,
}) => {
  const map = useMap();
  const mapsLib = useMapsLibrary('maps');
  const routesLib = useMapsLibrary('routes');
  const trafficLayerRef = useRef<google.maps.TrafficLayer | null>(null);
  const routePolylinesRef = useRef<google.maps.Polyline[]>([]);

  // Follow car camera
  useEffect(() => {
    if (!map || !followCar || destination) return;
    map.panTo({ lat: activeLat, lng: activeLon });
  }, [map, activeLat, activeLon, followCar, destination]);

  // Explicit recenter button press
  useEffect(() => {
    if (!map || recenterSignal === 0) return;
    map.panTo({ lat: activeLat, lng: activeLon });
    map.setZoom(15);
  }, [map, recenterSignal, activeLat, activeLon]);

  // Explicit +/- zoom button press
  useEffect(() => {
    if (!map || !zoomRequest) return;
    const cur = map.getZoom() ?? 14;
    map.setZoom(Math.max(2, Math.min(20, cur + zoomRequest.delta)));
  }, [map, zoomRequest]);

  // Traffic layer toggle
  useEffect(() => {
    if (!map || !mapsLib) return;
    if (!trafficLayerRef.current) {
      trafficLayerRef.current = new mapsLib.TrafficLayer();
    }
    trafficLayerRef.current.setMap(showTraffic ? map : null);
    return () => {
      trafficLayerRef.current?.setMap(null);
    };
  }, [map, mapsLib, showTraffic]);

  // Routes API v2 modern SDK route calculation & rendering
  useEffect(() => {
    routePolylinesRef.current.forEach((p) => p.setMap(null));
    routePolylinesRef.current = [];

    if (!map || !routesLib || !destination) {
      onRouteSummary(null);
      onRouteError(null);
      return;
    }

    let cancelled = false;
    onRouteError(null);

    const request = {
      origin: { lat: activeLat, lng: activeLon },
      destination: { lat: destination.lat, lng: destination.lng },
      travelMode: 'DRIVING' as const,
      fields: ['path', 'distanceMeters', 'durationMillis', 'viewport'],
    };

    const RouteCls = routesLib.Route as unknown as {
      computeRoutes: (req: typeof request) => Promise<{
        routes?: Array<{
          distanceMeters?: number;
          durationMillis?: number;
          viewport?: google.maps.LatLngBounds;
          createPolylines: () => google.maps.Polyline[];
        }>;
      }>;
    };

    RouteCls.computeRoutes(request)
      .then((response) => {
        if (cancelled) return;
        const primaryRoute = response.routes?.[0];
        if (!primaryRoute) {
          onRouteSummary(null);
          onRouteError('Маршрут не найден');
          return;
        }
        const polylines = primaryRoute.createPolylines();
        polylines.forEach((poly) => {
          poly.setOptions({
            strokeColor: '#2e7bff',
            strokeOpacity: 0.92,
            strokeWeight: 6,
          });
          poly.setMap(map);
        });
        routePolylinesRef.current = polylines;

        if (primaryRoute.viewport) {
          map.fitBounds(primaryRoute.viewport, { top: 70, right: 40, bottom: 120, left: 40 });
        }
        onRouteSummary({
          distanceMeters: primaryRoute.distanceMeters ?? 0,
          durationMillis: primaryRoute.durationMillis ?? 0,
        });
      })
      .catch((err) => {
        if (cancelled) return;
        if (isQuotaError(err)) {
          window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
        }
        onRouteSummary(null);
        onRouteError('Не удалось построить маршрут');
      });

    return () => {
      cancelled = true;
      routePolylinesRef.current.forEach((p) => p.setMap(null));
      routePolylinesRef.current = [];
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, routesLib, destination]);

  return (
    <>
      <AdvancedMarker position={{ lat: activeLat, lng: activeLon }} zIndex={50}>
        <div
          style={{
            width: 34,
            height: 34,
            display: 'grid',
            placeItems: 'center',
            transform: `rotate(${heading}deg)`,
            transition: 'transform 0.3s ease',
            filter: 'drop-shadow(0 2px 6px rgba(0,0,0,0.5))',
          }}
        >
          <svg width="30" height="30" viewBox="0 0 24 24" fill="var(--blue)" stroke="#ffffff" strokeWidth="2">
            <path d="M12 2L4.5 20.29l.71.71L12 18l6.79 3 .71-.71z" />
          </svg>
        </div>
      </AdvancedMarker>

      {/* Pinned shortcut pins on map */}
      {shortcuts
        .filter((s) => s.lat != null && s.lng != null && destination?.shortcutId !== s.id)
        .map((s) => (
          <AdvancedMarker
            key={s.id}
            position={{ lat: s.lat!, lng: s.lng! }}
            zIndex={35}
            title={s.placeName || s.label}
            onClick={() => onSelectShortcutPin(s)}
          >
            <div
              className="flex items-center gap-1 px-2.5 py-1 rounded-full border border-white/80 text-white text-xs font-semibold shadow-lg cursor-pointer"
              style={{ backgroundColor: getShortcutAccent(s.icon) }}
            >
              {renderShortcutIcon(s.icon, 'w-3 h-3')}
              <span>{s.label}</span>
            </div>
          </AdvancedMarker>
        ))}

      {destination && (
        <AdvancedMarker position={{ lat: destination.lat, lng: destination.lng }} zIndex={45} title={destination.name}>
          <div className="w-8 h-8 rounded-full bg-[#ff514d] border-2 border-white shadow-lg grid place-items-center text-white">
            <MapPin className="w-4 h-4" />
          </div>
        </AdvancedMarker>
      )}
    </>
  );
};

/** Place search overlay powered by Places API (New) AutocompleteSuggestion + Place.fetchFields */
const PlaceSearchBox: React.FC<{
  activeLat: number;
  activeLon: number;
  speedKmh?: number;
  onSelectPlace: (target: RouteTarget) => void;
  onClose: () => void;
}> = ({ activeLat, activeLon, speedKmh = 0, onSelectPlace, onClose }) => {
  const placesLib = useMapsLibrary('places');
  const [query, setQuery] = useState('');
  const [suggestions, setSuggestions] = useState<google.maps.places.AutocompleteSuggestion[]>([]);
  const [loading, setLoading] = useState(false);
  const sessionTokenRef = useRef<google.maps.places.AutocompleteSessionToken | null>(null);

  useEffect(() => {
    if (!placesLib) return;
    const trimmed = query.trim();
    if (!trimmed) {
      setSuggestions([]);
      return;
    }

    const timer = setTimeout(async () => {
      if (!sessionTokenRef.current) {
        sessionTokenRef.current = new placesLib.AutocompleteSessionToken();
      }
      setLoading(true);
      try {
        const res = await placesLib.AutocompleteSuggestion.fetchAutocompleteSuggestions({
          input: trimmed,
          sessionToken: sessionTokenRef.current,
          locationBias: {
            center: { lat: activeLat, lng: activeLon },
            radius: 50000,
          },
        });
        setSuggestions(res.suggestions || []);
      } catch (err) {
        if (isQuotaError(err)) {
          window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
        }
        setSuggestions([]);
      } finally {
        setLoading(false);
      }
    }, 260);

    return () => clearTimeout(timer);
  }, [placesLib, query, activeLat, activeLon]);

  const handlePick = async (s: google.maps.places.AutocompleteSuggestion) => {
    if (!s.placePrediction) return;
    try {
      const place = s.placePrediction.toPlace();
      await place.fetchFields({ fields: ['displayName', 'formattedAddress', 'location'] });
      sessionTokenRef.current = null;
      const loc = place.location;
      if (loc) {
        onSelectPlace({
          name: place.displayName || s.placePrediction.text.text,
          address: place.formattedAddress || undefined,
          lat: loc.lat(),
          lng: loc.lng(),
        });
        onClose();
      }
    } catch (err) {
      if (isQuotaError(err)) {
        window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
      }
    }
  };

  return (
    <div className="pointer-events-auto anim-popover w-full sm:w-80 rounded-2xl bg-[var(--pbg)] border border-[var(--pbd)] shadow-2xl overflow-hidden">
      {speedKmh >= 10 && (
        <div className="px-3.5 py-2 bg-[var(--warn)]/15 border-b border-[var(--warn)]/30 text-xs font-medium text-[var(--warn)]">
          Ввод адреса во время движения небезопасен
        </div>
      )}
      <div className="flex items-center gap-2 px-3 py-1.5 border-b border-[var(--psep)]">
        <Search className="w-4 h-4 text-[var(--muted)] shrink-0" />
        <input
          autoFocus
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Куда едем? Поиск адреса или места…"
          className="flex-1 min-h-[38px] bg-transparent text-sm outline-none placeholder:text-[var(--muted)]"
        />
        <button
          onClick={onClose}
          aria-label="Закрыть поиск"
          className="min-w-[44px] min-h-[44px] -mr-1.5 grid place-items-center rounded-xl hover:bg-[var(--panel2)]"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {loading && <div className="px-3.5 py-2.5 text-xs text-[var(--muted)]">Поиск…</div>}

      {!loading && suggestions.length > 0 && (
        <ul className="max-h-48 overflow-y-auto divide-y divide-[var(--psep)]/40">
          {suggestions.map((s, idx) => (
            <li key={idx}>
              <button
                onClick={() => handlePick(s)}
                className="w-full text-left px-3.5 py-2.5 text-xs md:text-sm hover:bg-[var(--panel2)] transition-colors"
              >
                {s.placePrediction?.text.text}
              </button>
            </li>
          ))}
        </ul>
      )}

      {!loading && query.trim().length > 1 && suggestions.length === 0 && (
        <div className="px-3.5 py-2.5 text-xs text-[var(--muted)]">Ничего не найдено</div>
      )}
    </div>
  );
};

const GoogleMapsInsideProvider: React.FC<{
  theme: 'dark' | 'light';
  city: CityCoord;
  gpsPos: { lat: number; lon: number; heading: number | null; live: boolean } | null;
  speedKmh: number;
  shortcuts: MapShortcut[];
  mapSettings: MapSettingsConfig;
  defaultShowTraffic: boolean;
  defaultFollowCar: boolean;
  expanded?: boolean;
  roadStatus?: MapRoadStatus | null;
  onTapRoadStatus?: () => void;
  onUpdateShortcuts: (next: MapShortcut[]) => void;
  onToast?: (msg: string, opts?: { sev?: 'bad' | 'warn' | 'ok' | 'info' }) => void;
}> = ({
  theme,
  city,
  gpsPos,
  speedKmh,
  shortcuts,
  mapSettings,
  defaultShowTraffic,
  defaultFollowCar,
  expanded,
  roadStatus,
  onTapRoadStatus,
  onUpdateShortcuts,
  onToast,
}) => {
  const apiStatus = useApiLoadingStatus();
  const placesLib = useMapsLibrary('places');
  const [followCar, setFollowCar] = useState(defaultFollowCar);
  const [recenterSignal, setRecenterSignal] = useState(0);
  const [zoomRequest, setZoomRequest] = useState<{ seq: number; delta: 1 | -1 } | null>(null);
  const [showTraffic, setShowTraffic] = useState(defaultShowTraffic);

  useEffect(() => {
    setShowTraffic(defaultShowTraffic);
  }, [defaultShowTraffic]);

  useEffect(() => {
    setFollowCar(defaultFollowCar);
  }, [defaultFollowCar]);
  const [searchOpen, setSearchOpen] = useState(false);
  const [destination, setDestination] = useState<RouteTarget | null>(null);
  const [routeSummary, setRouteSummary] = useState<RouteSummary | null>(null);
  const [routeError, setRouteError] = useState<string | null>(null);

  const [editMode, setEditMode] = useState(false);
  const [editingDraft, setEditingDraft] = useState<MapShortcut | null>(null);
  const [editingIsNew, setEditingIsNew] = useState(false);
  const [pickingOnMap, setPickingOnMap] = useState(false);
  const [searchingShortcutId, setSearchingShortcutId] = useState<string | null>(null);

  const activeLat = gpsPos?.lat ?? city.la;
  const activeLon = gpsPos?.lon ?? city.lo;
  const heading = gpsPos?.heading ?? 0;

  const googleFailed =
    apiStatus === APILoadingStatus.FAILED || apiStatus === APILoadingStatus.AUTH_FAILURE;

  useEffect(() => {
    if (apiStatus === APILoadingStatus.AUTH_FAILURE) {
      window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
    }
  }, [apiStatus]);

  const handleRecenter = useCallback(() => {
    setFollowCar(true);
    setRecenterSignal((n) => n + 1);
  }, []);

  const handleZoom = useCallback((delta: 1 | -1) => {
    setZoomRequest((prev) => ({ seq: (prev?.seq ?? 0) + 1, delta }));
  }, []);

  const openEditorFor = (shortcut: MapShortcut, isNew = false) => {
    setSearchOpen(false);
    setPickingOnMap(false);
    setEditingIsNew(isNew);
    setEditingDraft({ ...shortcut });
  };

  const handleTapShortcut = async (s: MapShortcut) => {
    if (editMode) {
      openEditorFor(s, false);
      return;
    }

    if (s.lat != null && s.lng != null) {
      setSearchOpen(false);
      setFollowCar(false);
      setDestination({
        shortcutId: s.id,
        name: s.placeName || s.label,
        address: s.address,
        lat: s.lat,
        lng: s.lng,
      });
      return;
    }

    // Nearby auto-search via Places API (New) if configured with searchQuery
    if (s.searchQuery && !googleFailed && placesLib) {
      setSearchingShortcutId(s.id);
      try {
        const res = await placesLib.Place.searchByText({
          textQuery: s.searchQuery,
          fields: ['displayName', 'formattedAddress', 'location'],
          locationBias: {
            center: { lat: activeLat, lng: activeLon },
            radius: 15000,
          },
          maxResultCount: 1,
          rankPreference: 'DISTANCE',
        });
        const nearest = res.places?.[0];
        if (nearest?.location) {
          setFollowCar(false);
          setDestination({
            shortcutId: s.id,
            name: nearest.displayName || s.label,
            address: nearest.formattedAddress || undefined,
            lat: nearest.location.lat(),
            lng: nearest.location.lng(),
          });
          onToast?.(`Ближайшее: ${nearest.displayName || s.label}`, { sev: 'info' });
        } else {
          onToast?.(`Ничего не найдено по запросу «${s.searchQuery}»`, { sev: 'warn' });
          openEditorFor(s, false);
        }
      } catch (err) {
        if (isQuotaError(err)) {
          window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
        }
        onToast?.('Не удалось найти место рядом — задайте точку вручную', { sev: 'warn' });
        openEditorFor(s, false);
      } finally {
        setSearchingShortcutId(null);
      }
      return;
    }

    // Unconfigured shortcut -> open editor right away
    openEditorFor(s, false);
  };

  const handleAddShortcut = () => {
    const newItem: MapShortcut = {
      id: `sc_${Date.now().toString(36)}`,
      label: 'Место',
      icon: 'pin',
      lat: null,
      lng: null,
    };
    openEditorFor(newItem, true);
  };

  const handleSaveDraft = () => {
    if (!editingDraft) return;
    const cleaned: MapShortcut = {
      ...editingDraft,
      label: editingDraft.label.trim().slice(0, 18) || 'Точка',
      searchQuery: editingDraft.searchQuery?.trim() || undefined,
    };
    if (editingIsNew) {
      onUpdateShortcuts([...shortcuts, cleaned].slice(0, 6));
    } else {
      onUpdateShortcuts(shortcuts.map((x) => (x.id === cleaned.id ? cleaned : x)));
    }
    if (destination?.shortcutId === cleaned.id) {
      if (cleaned.lat != null && cleaned.lng != null) {
        setDestination({
          shortcutId: cleaned.id,
          name: cleaned.placeName || cleaned.label,
          address: cleaned.address,
          lat: cleaned.lat,
          lng: cleaned.lng,
        });
      } else {
        setDestination(null);
      }
    }
    setEditingDraft(null);
    setEditingIsNew(false);
    onToast?.(`Виджет «${cleaned.label}» сохранён`, { sev: 'ok' });
  };

  const handleDeleteDraft = () => {
    if (!editingDraft || shortcuts.length <= 1) return;
    const next = shortcuts.filter((x) => x.id !== editingDraft.id);
    onUpdateShortcuts(next);
    if (destination?.shortcutId === editingDraft.id) {
      setDestination(null);
    }
    setEditingDraft(null);
    setEditingIsNew(false);
    onToast?.(`Виджет «${editingDraft.label}» удалён`, { sev: 'info' });
  };

  const handlePickedLocation = (lat: number, lng: number) => {
    setPickingOnMap(false);
    setEditingDraft((prev) =>
      prev
        ? {
            ...prev,
            lat: Number(lat.toFixed(6)),
            lng: Number(lng.toFixed(6)),
            placeName: prev.placeName || prev.label,
            address: `${lat.toFixed(5)}, ${lng.toFixed(5)}`,
          }
        : null
    );
    onToast?.('Точка выбрана на карте', { sev: 'ok' });
  };

  return (
    <>
      {googleFailed ? (
        <LeafletFallbackMap
          theme={theme}
          activeLat={activeLat}
          activeLon={activeLon}
          heading={heading}
          followCar={followCar}
          onUserDrag={() => setFollowCar(false)}
          recenterSignal={recenterSignal}
          zoomRequest={zoomRequest}
          destination={destination}
          pickMode={pickingOnMap}
          expanded={expanded}
          onPickLocation={handlePickedLocation}
        />
      ) : (
        <div className={`absolute inset-0 z-0 ${theme === 'dark' ? 'map-night-shift' : ''} ${pickingOnMap ? 'cursor-crosshair' : ''}`}>
          <GoogleMap
            style={{ width: '100%', height: '100%' }}
            defaultCenter={{ lat: activeLat, lng: activeLon }}
            defaultZoom={14}
            mapId="DEMO_MAP_ID"
            colorScheme={theme === 'dark' ? 'DARK' : 'LIGHT'}
            gestureHandling="greedy"
            disableDefaultUI={true}
            clickableIcons={!pickingOnMap}
            internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
            onDragstart={() => setFollowCar(false)}
            onClick={(e) => {
              if (!pickingOnMap || !e.detail.latLng) return;
              handlePickedLocation(e.detail.latLng.lat, e.detail.latLng.lng);
            }}
          >
            <GoogleMapOverlays
              activeLat={activeLat}
              activeLon={activeLon}
              heading={heading}
              followCar={followCar}
              recenterSignal={recenterSignal}
              zoomRequest={zoomRequest}
              showTraffic={showTraffic}
              destination={destination}
              shortcuts={shortcuts}
              onSelectShortcutPin={(s) => handleTapShortcut(s)}
              onRouteSummary={setRouteSummary}
              onRouteError={setRouteError}
            />
          </GoogleMap>
        </div>
      )}

      {/* Top Left City / GPS / Search & contextual route/search banners */}
      <div className="anim-slide-down anim-delay-1 absolute top-3.5 left-3.5 right-3.5 z-20 flex flex-col items-start gap-2 pointer-events-none">
        <div className="pointer-events-auto flex items-center gap-2 flex-wrap max-w-[calc(100%-112px)]">
          <div className="flex items-center gap-2 bg-[var(--float)] min-h-[44px] px-3.5 rounded-xl border border-[var(--bd)]/50 shadow-sm">
            <MapPin className="w-4 h-4 text-[#ff514d] shrink-0" />
            <span className="text-sm md:text-base font-medium truncate max-w-[140px]">{city.n}</span>
            {gpsPos?.live && (
              <span className="text-xs text-[var(--muted)] tabular-nums flex items-center gap-1 whitespace-nowrap shrink-0">
                <Navigation className="w-3 h-3 text-[var(--blue)] shrink-0" />
                {Math.round(speedKmh)} км/ч
              </span>
            )}
          </div>

          {!googleFailed && !pickingOnMap && (
            <button
              onClick={() => setSearchOpen((v) => !v)}
              title="Найти место и построить маршрут"
              aria-label="Поиск маршрута"
              className={`flex items-center gap-1.5 min-h-[44px] px-3 rounded-xl border border-[var(--bd)]/50 shadow-sm text-xs md:text-sm font-medium transition-colors ${
                searchOpen || destination
                  ? 'bg-[var(--blue)] text-[var(--onb)]'
                  : 'bg-[var(--fl2)] text-[var(--text)] hover:opacity-90'
              }`}
            >
              <Search className="w-4 h-4" />
              <span className="hidden sm:inline">Маршрут</span>
            </button>
          )}
        </div>

        {/* Pick-on-map instruction banner */}
        {pickingOnMap && editingDraft && (
          <div className="pointer-events-auto anim-popover flex items-center gap-2.5 bg-[var(--blue)] text-[var(--onb)] px-3.5 py-2 rounded-xl shadow-xl max-w-full">
            <Crosshair className="w-4 h-4 shrink-0" />
            <span className="text-xs md:text-sm font-medium">
              Нажмите на карту, чтобы выбрать точку для «{editingDraft.label}»
            </span>
            <button
              type="button"
              onClick={() => setPickingOnMap(false)}
              className="ml-auto min-h-[44px] px-3 rounded-lg bg-black/20 text-xs font-semibold hover:bg-black/30"
            >
              Отмена
            </button>
          </div>
        )}

        {/* Places Search Popover */}
        {searchOpen && !googleFailed && !pickingOnMap && (
          <PlaceSearchBox
            activeLat={activeLat}
            activeLon={activeLon}
            speedKmh={speedKmh}
            onSelectPlace={(target) => {
              setDestination(target);
              setFollowCar(false);
            }}
            onClose={() => setSearchOpen(false)}
          />
        )}

        {/* Route Summary Banner */}
        {destination && !pickingOnMap && (
          <div className="pointer-events-auto anim-popover flex items-center gap-2 bg-[var(--pbg)] px-3.5 py-2 rounded-xl border border-[var(--pbd)] shadow-lg max-w-[min(360px,100%)]">
            <Route className="w-4 h-4 text-[var(--blue)] shrink-0" />
            <div className="min-w-0 flex-1">
              <b className="block text-xs font-semibold truncate">{destination.name}</b>
              <span className="block text-xs text-[var(--muted)] tabular-nums">
                {googleFailed
                  ? `~${(haversineMeters(activeLat, activeLon, destination.lat, destination.lng) / 1000).toFixed(1)} км (по прямой)`
                  : routeError
                  ? routeError
                  : routeSummary
                  ? `${(routeSummary.distanceMeters / 1000).toFixed(1)} км · ${Math.max(1, Math.round(routeSummary.durationMillis / 60000))} мин`
                  : 'Расчёт маршрута…'}
              </span>
            </div>
            <button
              type="button"
              onClick={() => {
                const res = launchQuickMapApp(mapSettings, {
                  lat: destination.lat,
                  lon: destination.lng,
                  label: destination.name,
                });
                if (res.message) onToast?.(res.message, { sev: res.ok ? 'info' : 'warn' });
              }}
              title={`Открыть в ${getQuickMapOption(mapSettings.quickMapApp).label}`}
              aria-label={`Открыть в ${getQuickMapOption(mapSettings.quickMapApp).label}`}
              className="flex items-center gap-1 min-h-[44px] px-2.5 rounded-xl bg-[var(--blue)] text-[var(--onb)] text-xs font-semibold shrink-0 hover:opacity-90"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              <span>{getQuickMapOption(mapSettings.quickMapApp).shortLabel}</span>
            </button>
            <button
              onClick={() => {
                setDestination(null);
                setRouteSummary(null);
                setRouteError(null);
                handleRecenter();
              }}
              aria-label="Сбросить маршрут"
              className="min-w-[44px] min-h-[44px] -mr-1.5 grid place-items-center rounded-xl hover:bg-[var(--panel2)] text-[var(--muted)] hover:text-[var(--text)]"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}
      </div>

      {/* Quick Editable Map Widgets (Домой / Работа / Мойка / Заправка) */}
      {!pickingOnMap && (
        <MapShortcutsStrip
          shortcuts={shortcuts}
          activeShortcutId={destination?.shortcutId}
          searchingId={searchingShortcutId}
          editMode={editMode}
          roadStatus={roadStatus}
          onTapRoadStatus={onTapRoadStatus}
          onToggleEditMode={() => setEditMode((v) => !v)}
          onTapShortcut={handleTapShortcut}
          onAddShortcut={handleAddShortcut}
        />
      )}

      {/* Zoom +/-, Traffic toggle & Center GPS */}
      <div className="anim-slide-up anim-delay-2 absolute bottom-7 right-3 z-10 flex flex-col gap-2 transition-all">
        <div className="flex flex-col rounded-xl bg-[var(--fl2)] border border-[var(--bd)]/50 shadow-md overflow-hidden">
          <button
            type="button"
            onClick={() => handleZoom(1)}
            title="Приблизить карту"
            aria-label="Приблизить карту"
            className="grid place-items-center w-11 h-11 text-[var(--ico2)] hover:text-[var(--text)] hover:bg-[var(--panel2)]/50 active:scale-95 transition-colors border-b border-[var(--bd)]/40"
          >
            <Plus className="w-5 h-5" />
          </button>
          <button
            type="button"
            onClick={() => handleZoom(-1)}
            title="Отдалить карту"
            aria-label="Отдалить карту"
            className="grid place-items-center w-11 h-11 text-[var(--ico2)] hover:text-[var(--text)] hover:bg-[var(--panel2)]/50 active:scale-95 transition-colors"
          >
            <Minus className="w-5 h-5" />
          </button>
        </div>

        {!googleFailed && (
          <button
            onClick={() => setShowTraffic((v) => !v)}
            title={showTraffic ? 'Скрыть пробки' : 'Показать пробки'}
            aria-label="Слой пробок"
            className={`grid place-items-center w-11 h-11 rounded-xl bg-[var(--fl2)] border border-[var(--bd)]/50 shadow-md transition-colors ${
              showTraffic ? 'text-[var(--ok)]' : 'text-[var(--ico2)] hover:text-[var(--text)]'
            }`}
          >
            <TrafficCone className="w-5 h-5" />
          </button>
        )}

        <button
          onClick={handleRecenter}
          title="Центрировать на автомобиле"
          aria-label="Центрировать карту на текущем положении"
          className={`grid place-items-center w-11 h-11 rounded-xl bg-[var(--fl2)] border border-[var(--bd)]/50 shadow-md transition-colors ${
            followCar ? 'text-[var(--blue)]' : 'text-[var(--ico2)] hover:text-[var(--text)]'
          }`}
        >
          <LocateFixed className="w-5 h-5" />
        </button>
      </div>

      {/* Shortcut Edit Modal */}
      {editingDraft && !pickingOnMap && (
        <MapShortcutModal
          draft={editingDraft}
          isNew={editingIsNew}
          canDelete={shortcuts.length > 1}
          googlePlacesEnabled={!googleFailed}
          activeLat={activeLat}
          activeLon={activeLon}
          onChangeDraft={setEditingDraft}
          onStartPickOnMap={() => setPickingOnMap(true)}
          onSave={handleSaveDraft}
          onDelete={handleDeleteDraft}
          onClose={() => {
            setEditingDraft(null);
            setEditingIsNew(false);
          }}
        />
      )}
    </>
  );
};

/** OSM place search overlay (OpenRouteService when key set, else Nominatim) */
const OsmPlaceSearchBox: React.FC<{
  activeLat: number;
  activeLon: number;
  speedKmh?: number;
  orsApiKey?: string;
  onSelectPlace: (target: RouteTarget) => void;
  onClose: () => void;
}> = ({ activeLat, activeLon, speedKmh = 0, orsApiKey, onSelectPlace, onClose }) => {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<OsmPlaceResult[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      setResults([]);
      return;
    }
    let cancelled = false;
    const timer = setTimeout(async () => {
      setLoading(true);
      const found = await searchOsmPlaces(trimmed, activeLat, activeLon, orsApiKey);
      if (!cancelled) {
        setResults(found);
        setLoading(false);
      }
    }, 350);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query, activeLat, activeLon, orsApiKey]);

  return (
    <div className="pointer-events-auto anim-popover w-full sm:w-80 rounded-2xl bg-[var(--pbg)] border border-[var(--pbd)] shadow-2xl overflow-hidden">
      {speedKmh >= 10 && (
        <div className="px-3.5 py-2 bg-[var(--warn)]/15 border-b border-[var(--warn)]/30 text-xs font-medium text-[var(--warn)]">
          Ввод адреса во время движения небезопасен
        </div>
      )}
      <div className="flex items-center gap-2 px-3 py-1.5 border-b border-[var(--psep)]">
        <Search className="w-4 h-4 text-[var(--muted)] shrink-0" />
        <input
          autoFocus
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Куда едем? Поиск в OpenStreetMap…"
          className="flex-1 min-h-[38px] bg-transparent text-sm outline-none placeholder:text-[var(--muted)]"
        />
        <button
          onClick={onClose}
          aria-label="Закрыть поиск"
          className="min-w-[44px] min-h-[44px] -mr-1.5 grid place-items-center rounded-xl hover:bg-[var(--panel2)]"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {loading && <div className="px-3.5 py-2.5 text-xs text-[var(--muted)]">Поиск…</div>}

      {!loading && results.length > 0 && (
        <ul className="max-h-48 overflow-y-auto divide-y divide-[var(--psep)]/40">
          {results.map((r, idx) => (
            <li key={idx}>
              <button
                onClick={() => {
                  onSelectPlace({
                    name: r.name,
                    address: r.address,
                    lat: r.lat,
                    lng: r.lng,
                  });
                  onClose();
                }}
                className="w-full text-left px-3.5 py-2.5 text-xs md:text-sm hover:bg-[var(--panel2)] transition-colors"
              >
                <span className="block font-medium truncate">{r.name}</span>
                {r.address && <span className="block text-xs text-[var(--muted)] truncate">{r.address}</span>}
              </button>
            </li>
          ))}
        </ul>
      )}

      {!loading && query.trim().length > 1 && results.length === 0 && (
        <div className="px-3.5 py-2.5 text-xs text-[var(--muted)]">Ничего не найдено</div>
      )}
    </div>
  );
};

const OfflineLeafletShell: React.FC<{
  theme: 'dark' | 'light';
  city: CityCoord;
  gpsPos: { lat: number; lon: number; heading: number | null; live: boolean } | null;
  speedKmh: number;
  shortcuts: MapShortcut[];
  mapSettings: MapSettingsConfig;
  expanded?: boolean;
  offlineArchive: { pmtiles: PMTiles; meta: OfflineMapFileMeta } | null;
  offlineTilesCount: number;
  offlineCacheMeta: OfflineCacheRegionMeta | null;
  isOfflineActive: boolean;
  isOnline: boolean;
  useOpenFreeVector: boolean;
  view3D: boolean;
  onFallbackToRaster: () => void;
  onSwitchOnline?: () => void;
  roadStatus?: MapRoadStatus | null;
  onTapRoadStatus?: () => void;
  onUpdateShortcuts: (next: MapShortcut[]) => void;
  onToast?: (msg: string, opts?: { sev?: 'bad' | 'warn' | 'ok' | 'info' }) => void;
}> = ({
  theme,
  city,
  gpsPos,
  speedKmh,
  shortcuts,
  mapSettings,
  expanded,
  offlineArchive,
  offlineTilesCount,
  offlineCacheMeta,
  isOfflineActive,
  isOnline,
  useOpenFreeVector,
  view3D,
  onFallbackToRaster,
  onSwitchOnline,
  roadStatus,
  onTapRoadStatus,
  onUpdateShortcuts,
  onToast,
}) => {
  const [followCar, setFollowCar] = useState(mapSettings.followCarDefault);
  const [recenterSignal, setRecenterSignal] = useState(0);
  const [zoomRequest, setZoomRequest] = useState<{ seq: number; delta: 1 | -1 } | null>(null);

  useEffect(() => {
    setFollowCar(mapSettings.followCarDefault);
  }, [mapSettings.followCarDefault]);

  const [searchOpen, setSearchOpen] = useState(false);
  const [destination, setDestination] = useState<RouteTarget | null>(null);
  const [routeSummary, setRouteSummary] = useState<RouteSummary | null>(null);
  const [routeError, setRouteError] = useState<string | null>(null);
  const [editMode, setEditMode] = useState(false);
  const [editingDraft, setEditingDraft] = useState<MapShortcut | null>(null);
  const [editingIsNew, setEditingIsNew] = useState(false);
  const [pickingOnMap, setPickingOnMap] = useState(false);
  const [searchingShortcutId, setSearchingShortcutId] = useState<string | null>(null);

  const activeLat = gpsPos?.lat ?? city.la;
  const activeLon = gpsPos?.lon ?? city.lo;
  const heading = gpsPos?.heading ?? 0;

  const openEditorFor = (s: MapShortcut, isNew = false) => {
    setSearchOpen(false);
    setPickingOnMap(false);
    setEditingIsNew(isNew);
    setEditingDraft({ ...s });
  };

  const handleTapShortcut = async (s: MapShortcut) => {
    if (editMode) {
      openEditorFor(s, false);
      return;
    }
    if (s.lat != null && s.lng != null) {
      setSearchOpen(false);
      setFollowCar(false);
      setDestination({
        shortcutId: s.id,
        name: s.placeName || s.label,
        address: s.address,
        lat: s.lat,
        lng: s.lng,
      });
      return;
    }
    if (s.searchQuery) {
      setSearchingShortcutId(s.id);
      const found = await searchOsmPlaces(s.searchQuery, activeLat, activeLon, mapSettings.osmOrsApiKey);
      setSearchingShortcutId(null);
      const nearest = found[0];
      if (nearest) {
        setFollowCar(false);
        setDestination({
          shortcutId: s.id,
          name: nearest.name || s.label,
          address: nearest.address,
          lat: nearest.lat,
          lng: nearest.lng,
        });
        onToast?.(`Найдено: ${nearest.name}`, { sev: 'info' });
        return;
      }
      onToast?.(`Ничего не найдено по запросу «${s.searchQuery}»`, { sev: 'warn' });
    }
    openEditorFor(s, false);
  };

  const handleSaveDraft = () => {
    if (!editingDraft) return;
    const cleaned: MapShortcut = {
      ...editingDraft,
      label: editingDraft.label.trim().slice(0, 18) || 'Точка',
      searchQuery: editingDraft.searchQuery?.trim() || undefined,
    };
    if (editingIsNew) {
      onUpdateShortcuts([...shortcuts, cleaned].slice(0, 6));
    } else {
      onUpdateShortcuts(shortcuts.map((x) => (x.id === cleaned.id ? cleaned : x)));
    }
    setEditingDraft(null);
    setEditingIsNew(false);
    onToast?.(`Виджет «${cleaned.label}» сохранён`, { sev: 'ok' });
  };

  const handleDeleteDraft = () => {
    if (!editingDraft || shortcuts.length <= 1) return;
    onUpdateShortcuts(shortcuts.filter((x) => x.id !== editingDraft.id));
    if (destination?.shortcutId === editingDraft.id) setDestination(null);
    setEditingDraft(null);
    setEditingIsNew(false);
    onToast?.(`Виджет «${editingDraft.label}» удалён`, { sev: 'info' });
  };

  const handlePicked = (lat: number, lng: number) => {
    setPickingOnMap(false);
    setEditingDraft((prev) =>
      prev
        ? {
            ...prev,
            lat: Number(lat.toFixed(6)),
            lng: Number(lng.toFixed(6)),
            placeName: prev.placeName || prev.label,
            address: `${lat.toFixed(5)}, ${lng.toFixed(5)}`,
          }
        : null
    );
    onToast?.('Точка выбрана на карте', { sev: 'ok' });
  };

  const useVectorOffline = Boolean(isOfflineActive && offlineArchive && offlineArchive.meta.tileType === 'mvt');

  return (
    <>
      {useVectorOffline && offlineArchive ? (
        <OfflineVectorMap
          pmtiles={offlineArchive.pmtiles}
          meta={offlineArchive.meta}
          theme={theme}
          activeLat={activeLat}
          activeLon={activeLon}
          heading={heading}
          followCar={followCar}
          onUserDrag={() => setFollowCar(false)}
          recenterSignal={recenterSignal}
          zoomRequest={zoomRequest}
          destination={destination}
          pickMode={pickingOnMap}
          orsApiKey={mapSettings.osmOrsApiKey}
          expanded={expanded}
          onRouteSummary={setRouteSummary}
          onRouteError={setRouteError}
          onPickLocation={handlePicked}
        />
      ) : useOpenFreeVector ? (
        <OpenFreeVectorMap
          theme={theme}
          view3D={view3D}
          activeLat={activeLat}
          activeLon={activeLon}
          heading={heading}
          speedKmh={speedKmh}
          gpsLive={Boolean(gpsPos?.live)}
          followCar={followCar}
          onUserDrag={() => setFollowCar(false)}
          recenterSignal={recenterSignal}
          zoomRequest={zoomRequest}
          destination={destination}
          pickMode={pickingOnMap}
          orsApiKey={mapSettings.osmOrsApiKey}
          expanded={expanded}
          onRouteSummary={setRouteSummary}
          onRouteError={setRouteError}
          onPickLocation={handlePicked}
          onFallbackToRaster={onFallbackToRaster}
        />
      ) : (
        <LeafletFallbackMap
          theme={theme}
          activeLat={activeLat}
          activeLon={activeLon}
          heading={heading}
          followCar={followCar}
          onUserDrag={() => setFollowCar(false)}
          recenterSignal={recenterSignal}
          zoomRequest={zoomRequest}
          destination={destination}
          pickMode={pickingOnMap}
          mapSettings={mapSettings}
          expanded={expanded}
          offlineRasterArchive={offlineArchive}
          offlinePreferCache={isOfflineActive}
          onSwitchOnline={onSwitchOnline}
          onRouteSummary={setRouteSummary}
          onRouteError={setRouteError}
          onPickLocation={handlePicked}
        />
      )}

      <div className="anim-slide-down anim-delay-1 absolute top-3.5 left-3.5 right-3.5 z-20 flex flex-col items-start gap-2 pointer-events-none">
        <div className="pointer-events-auto flex items-center gap-2 flex-wrap max-w-[calc(100%-112px)]">
          <div className="flex items-center gap-2 bg-[var(--float)] min-h-[44px] px-3.5 rounded-xl border border-[var(--bd)]/50 shadow-sm">
            <MapPin className="w-4 h-4 text-[#ff514d] shrink-0" />
            <span className="text-sm md:text-base font-medium truncate max-w-[140px]">{city.n}</span>
            {gpsPos?.live && (
              <span className="text-xs text-[var(--muted)] tabular-nums flex items-center gap-1 whitespace-nowrap shrink-0">
                <Navigation className="w-3 h-3 text-[var(--blue)] shrink-0" />
                {Math.round(speedKmh)} км/ч
              </span>
            )}
          </div>

          {(isOfflineActive || offlineTilesCount > 0) && (
            <div
              title={
                offlineArchive
                  ? `Офлайн-файл: ${offlineArchive.meta.name}`
                  : offlineCacheMeta
                  ? `В кэше ${offlineTilesCount} тайлов (${offlineCacheMeta.radiusKm} км)`
                  : `В офлайн-кэше ${offlineTilesCount} тайлов`
              }
              className={`hidden sm:flex items-center gap-1.5 min-h-[44px] px-3 rounded-xl border shadow-sm text-xs font-medium ${
                isOfflineActive
                  ? 'bg-[var(--fl2)] border-[var(--ok)]/50 text-[var(--ok)]'
                  : 'bg-[var(--fl2)] border-[var(--bd)]/50 text-[var(--muted)]'
              }`}
            >
              <HardDrive className="w-3.5 h-3.5 shrink-0" />
              <span>{offlineArchive && isOfflineActive ? 'Офлайн-карта' : `Кэш ${offlineTilesCount}`}</span>
              {isOfflineActive && isOnline && onSwitchOnline && (
                <button
                  type="button"
                  onClick={onSwitchOnline}
                  title="Переключиться обратно на онлайн-карту 3D"
                  className="ml-1 min-h-[36px] px-2.5 py-1 rounded-lg bg-[var(--blue)] text-[var(--onb)] text-xs font-semibold hover:opacity-90"
                >
                  Онлайн
                </button>
              )}
            </div>
          )}

          {!pickingOnMap && (
            <button
              onClick={() => setSearchOpen((v) => !v)}
              title="Найти место и построить маршрут"
              aria-label="Поиск маршрута"
              className={`flex items-center gap-1.5 min-h-[44px] px-3 rounded-xl border border-[var(--bd)]/50 shadow-sm text-xs md:text-sm font-medium transition-colors ${
                searchOpen || destination
                  ? 'bg-[var(--blue)] text-[var(--onb)]'
                  : 'bg-[var(--fl2)] text-[var(--text)] hover:opacity-90'
              }`}
            >
              <Search className="w-4 h-4" />
              <span className="hidden sm:inline">Маршрут</span>
            </button>
          )}
        </div>

        {pickingOnMap && editingDraft && (
          <div className="pointer-events-auto anim-popover flex items-center gap-2.5 bg-[var(--blue)] text-[var(--onb)] px-3.5 py-2 rounded-xl shadow-xl max-w-full">
            <Crosshair className="w-4 h-4 shrink-0" />
            <span className="text-xs md:text-sm font-medium">
              Нажмите на карту, чтобы выбрать точку для «{editingDraft.label}»
            </span>
            <button
              type="button"
              onClick={() => setPickingOnMap(false)}
              className="ml-auto min-h-[44px] px-3 rounded-lg bg-black/20 text-xs font-semibold hover:bg-black/30"
            >
              Отмена
            </button>
          </div>
        )}

        {searchOpen && !pickingOnMap && (
          <OsmPlaceSearchBox
            activeLat={activeLat}
            activeLon={activeLon}
            speedKmh={speedKmh}
            orsApiKey={mapSettings.osmOrsApiKey}
            onSelectPlace={(target) => {
              setDestination(target);
              setFollowCar(false);
            }}
            onClose={() => setSearchOpen(false)}
          />
        )}

        {destination && !pickingOnMap && (
          <div className="pointer-events-auto anim-popover flex items-center gap-2 bg-[var(--pbg)] px-3.5 py-2 rounded-xl border border-[var(--pbd)] shadow-lg max-w-[min(360px,100%)]">
            <Route className="w-4 h-4 text-[var(--blue)] shrink-0" />
            <div className="min-w-0 flex-1">
              <b className="block text-xs font-semibold truncate">{destination.name}</b>
              <span className="block text-xs text-[var(--muted)] tabular-nums">
                {routeSummary
                  ? `${(routeSummary.distanceMeters / 1000).toFixed(1)} км · ${Math.max(1, Math.round(routeSummary.durationMillis / 60000))} мин`
                  : routeError
                  ? `${routeError} (~${(haversineMeters(activeLat, activeLon, destination.lat, destination.lng) / 1000).toFixed(1)} км)`
                  : `~${(haversineMeters(activeLat, activeLon, destination.lat, destination.lng) / 1000).toFixed(1)} км (по прямой)`}
              </span>
            </div>
            <button
              type="button"
              onClick={() => {
                const res = launchQuickMapApp(mapSettings, {
                  lat: destination.lat,
                  lon: destination.lng,
                  label: destination.name,
                });
                if (res.message) onToast?.(res.message, { sev: res.ok ? 'info' : 'warn' });
              }}
              title={`Открыть в ${getQuickMapOption(mapSettings.quickMapApp).label}`}
              aria-label={`Открыть в ${getQuickMapOption(mapSettings.quickMapApp).label}`}
              className="flex items-center gap-1 min-h-[44px] px-2.5 rounded-xl bg-[var(--blue)] text-[var(--onb)] text-xs font-semibold shrink-0 hover:opacity-90"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              <span>{getQuickMapOption(mapSettings.quickMapApp).shortLabel}</span>
            </button>
            <button
              onClick={() => {
                setDestination(null);
                setRouteSummary(null);
                setRouteError(null);
                setFollowCar(true);
                setRecenterSignal((n) => n + 1);
              }}
              aria-label="Сбросить маршрут"
              className="min-w-[44px] min-h-[44px] -mr-1.5 grid place-items-center rounded-xl hover:bg-[var(--panel2)] text-[var(--muted)] hover:text-[var(--text)]"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}
      </div>

      {!pickingOnMap && (
        <MapShortcutsStrip
          shortcuts={shortcuts}
          activeShortcutId={destination?.shortcutId}
          searchingId={searchingShortcutId}
          editMode={editMode}
          roadStatus={roadStatus}
          onTapRoadStatus={onTapRoadStatus}
          onToggleEditMode={() => setEditMode((v) => !v)}
          onTapShortcut={handleTapShortcut}
          onAddShortcut={() =>
            openEditorFor({ id: `sc_${Date.now().toString(36)}`, label: 'Место', icon: 'pin', lat: null, lng: null }, true)
          }
        />
      )}

      <div className="anim-slide-up anim-delay-2 absolute bottom-7 right-3 z-10 flex flex-col gap-2">
        <div className="flex flex-col rounded-xl bg-[var(--fl2)] border border-[var(--bd)]/50 shadow-md overflow-hidden">
          <button
            type="button"
            onClick={() => setZoomRequest((prev) => ({ seq: (prev?.seq ?? 0) + 1, delta: 1 }))}
            title="Приблизить карту"
            aria-label="Приблизить карту"
            className="grid place-items-center w-11 h-11 text-[var(--ico2)] hover:text-[var(--text)] hover:bg-[var(--panel2)]/50 active:scale-95 transition-colors border-b border-[var(--bd)]/40"
          >
            <Plus className="w-5 h-5" />
          </button>
          <button
            type="button"
            onClick={() => setZoomRequest((prev) => ({ seq: (prev?.seq ?? 0) + 1, delta: -1 }))}
            title="Отдалить карту"
            aria-label="Отдалить карту"
            className="grid place-items-center w-11 h-11 text-[var(--ico2)] hover:text-[var(--text)] hover:bg-[var(--panel2)]/50 active:scale-95 transition-colors"
          >
            <Minus className="w-5 h-5" />
          </button>
        </div>

        <button
          onClick={() => {
            setFollowCar(true);
            setRecenterSignal((n) => n + 1);
          }}
          title="Центрировать на автомобиле"
          aria-label="Центрировать карту на текущем положении"
          className={`grid place-items-center w-11 h-11 rounded-xl bg-[var(--fl2)] border border-[var(--bd)]/50 shadow-md transition-colors ${
            followCar ? 'text-[var(--blue)]' : 'text-[var(--ico2)] hover:text-[var(--text)]'
          }`}
        >
          <LocateFixed className="w-5 h-5" />
        </button>
      </div>

      {editingDraft && !pickingOnMap && (
        <MapShortcutModal
          draft={editingDraft}
          isNew={editingIsNew}
          canDelete={shortcuts.length > 1}
          googlePlacesEnabled={false}
          osmOrsApiKey={mapSettings.osmOrsApiKey}
          activeLat={activeLat}
          activeLon={activeLon}
          onChangeDraft={setEditingDraft}
          onStartPickOnMap={() => setPickingOnMap(true)}
          onSave={handleSaveDraft}
          onDelete={handleDeleteDraft}
          onClose={() => {
            setEditingDraft(null);
            setEditingIsNew(false);
          }}
        />
      )}
    </>
  );
};

export const MapPanel: React.FC<MapPanelProps> = ({
  theme,
  city,
  gpsPos,
  speedKmh,
  shortcuts,
  mapSettings,
  roadStatus,
  onTapRoadStatus,
  onUpdateMapSettings,
  onUpdateShortcuts,
  onToast,
  expanded = false,
  onToggleExpand,
}) => {
  const [providerFailed, setProviderFailed] = useState(false);
  const [vectorFailed, setVectorFailed] = useState(false);
  const [offlineArchive, setOfflineArchive] = useState<{ pmtiles: PMTiles; meta: OfflineMapFileMeta } | null>(null);
  const [offlineTilesCount, setOfflineTilesCount] = useState(0);
  const [offlineCacheMeta, setOfflineCacheMeta] = useState<OfflineCacheRegionMeta | null>(null);

  const colorMode: MapColorMode = mapSettings.colorMode ?? 'auto';
  const effectiveTheme: 'dark' | 'light' =
    colorMode === 'dark' ? 'dark' : colorMode === 'light' ? 'light' : theme;

  useEffect(() => {
    let alive = true;
    const syncOffline = () => {
      getActiveOfflinePmtiles().then((res) => {
        if (alive) setOfflineArchive(res);
      });
      getOfflineTilesStats().then((stats) => {
        if (alive) setOfflineTilesCount(stats.count);
      });
      getOfflineCacheMeta().then((meta) => {
        if (alive) setOfflineCacheMeta(meta);
      });
    };
    syncOffline();
    window.addEventListener(OFFLINE_MAP_CHANGED_EVENT, syncOffline);
    return () => {
      alive = false;
      window.removeEventListener(OFFLINE_MAP_CHANGED_EVENT, syncOffline);
    };
  }, [mapSettings.offlineFile?.updatedAt]);

  const hasOfflineSource = Boolean(offlineArchive) || offlineTilesCount > 0;
  const isOfflineOnline = typeof navigator === 'undefined' ? true : navigator.onLine;
  const isOfflineActive =
    mapSettings.provider === 'offline' ||
    (mapSettings.offlinePreferEvenOnline && hasOfflineSource) ||
    (!isOfflineOnline && hasOfflineSource);

  const effectiveApiKey = mapSettings.apiKey.trim() || getEnvGoogleMapsApiKey();
  const hasApiKey = isValidMapsApiKey(effectiveApiKey);
  const useGoogleMaps =
    !isOfflineActive &&
    mapSettings.provider !== 'leaflet' &&
    mapSettings.provider !== 'offline' &&
    hasApiKey &&
    !providerFailed;

  const osmSource = mapSettings.osmTileSource ?? 'openfreemap';
  const useOpenFreeVector =
    !useGoogleMaps &&
    !isOfflineActive &&
    osmSource === 'openfreemap' &&
    isOfflineOnline &&
    !vectorFailed;
  const view3D = mapSettings.view3D ?? true;

  useEffect(() => {
    setProviderFailed(false);
    setVectorFailed(false);
  }, [effectiveApiKey, mapSettings.provider, mapSettings.osmTileSource]);

  const handleSwitchOnline = () => {
    if (!onUpdateMapSettings) return;
    onUpdateMapSettings({
      ...mapSettings,
      provider: 'auto',
      osmTileSource: 'openfreemap',
      offlinePreferEvenOnline: false,
    });
    setVectorFailed(false);
    onToast?.('Включена онлайн-карта 3D', { sev: 'info' });
  };

  const handleToggleView3D = () => {
    if (!onUpdateMapSettings) return;
    const next3D = !view3D;
    onUpdateMapSettings({ ...mapSettings, view3D: next3D });
    onToast?.(next3D ? 'Включён 3D-вид карты' : 'Включён плоский 2D-вид карты', { sev: 'info' });
  };

  return (
    <section
      className={`cockpit-panel-map panel-surface anim-slide-up anim-delay-1 relative overflow-hidden min-h-[360px] h-full bg-[var(--bg)] ${
        expanded ? 'cockpit-map-expanded' : ''
      }`}
      aria-label="Карта"
    >
      {/* Subtle offline vector fallback grid behind map */}
      <div
        className="absolute inset-0 opacity-30 pointer-events-none"
        style={{
          backgroundImage:
            'linear-gradient(to right, var(--bd) 1px, transparent 1px), linear-gradient(to bottom, var(--bd) 1px, transparent 1px)',
          backgroundSize: '42px 42px',
        }}
      />

      {useGoogleMaps ? (
        <APIProvider
          key={effectiveApiKey}
          apiKey={effectiveApiKey}
          language="ru"
          region="RU"
          onError={() => setProviderFailed(true)}
        >
          <GoogleMapsInsideProvider
            theme={effectiveTheme}
            city={city}
            gpsPos={gpsPos}
            speedKmh={speedKmh}
            shortcuts={shortcuts}
            mapSettings={mapSettings}
            defaultShowTraffic={mapSettings.trafficDefault}
            defaultFollowCar={mapSettings.followCarDefault}
            expanded={expanded}
            roadStatus={roadStatus}
            onTapRoadStatus={onTapRoadStatus}
            onUpdateShortcuts={onUpdateShortcuts}
            onToast={onToast}
          />
        </APIProvider>
      ) : (
        <OfflineLeafletShell
          theme={effectiveTheme}
          city={city}
          gpsPos={gpsPos}
          speedKmh={speedKmh}
          shortcuts={shortcuts}
          mapSettings={mapSettings}
          expanded={expanded}
          offlineArchive={offlineArchive}
          offlineTilesCount={offlineTilesCount}
          offlineCacheMeta={offlineCacheMeta}
          isOfflineActive={isOfflineActive}
          isOnline={isOfflineOnline}
          useOpenFreeVector={useOpenFreeVector}
          view3D={view3D}
          onFallbackToRaster={() => setVectorFailed(true)}
          onSwitchOnline={onUpdateMapSettings ? handleSwitchOnline : undefined}
          roadStatus={roadStatus}
          onTapRoadStatus={onTapRoadStatus}
          onUpdateShortcuts={onUpdateShortcuts}
          onToast={onToast}
        />
      )}

      {/* Top Right Map 3D & Full-Width Expand Toggles */}
      <div className="anim-slide-down anim-delay-1 absolute top-3.5 right-3.5 z-10 flex items-center gap-2">
        {onUpdateMapSettings && useOpenFreeVector && (
          <button
            type="button"
            onClick={handleToggleView3D}
            aria-label={view3D ? 'Переключить на 2D-карту' : 'Переключить на 3D-перспективу'}
            title={view3D ? 'Режим 3D-перспективы (нажмите для 2D)' : 'Плоский 2D-режим (нажмите для 3D)'}
            className={`flex items-center justify-center px-3 min-w-[44px] h-11 rounded-xl border border-[var(--bd)]/50 bg-[var(--fl2)] shadow-sm text-xs font-bold tracking-wide transition-colors hover:opacity-90 ${
              view3D ? 'text-[var(--blue)]' : 'text-[var(--muted)] hover:text-[var(--text)]'
            }`}
          >
            {view3D ? '3D' : '2D'}
          </button>
        )}

        <button
          type="button"
          onClick={onToggleExpand}
          aria-label={expanded ? 'Свернуть карту' : 'Развернуть карту на всю ширину'}
          title={expanded ? 'Свернуть карту' : 'На всю ширину экрана'}
          className={`grid place-items-center w-11 h-11 rounded-xl border border-[var(--bd)]/50 shadow-sm transition-colors ${
            expanded
              ? 'bg-[var(--blue)] text-[var(--onb)]'
              : 'bg-[var(--fl2)] text-[var(--text)] hover:opacity-90'
          }`}
        >
          {expanded ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
        </button>
      </div>
    </section>
  );
};
