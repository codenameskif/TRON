import React, { useEffect, useRef } from 'react';
import {
  LngLatBounds,
  Map as MapLibreMap,
  Marker,
  addProtocol,
  type LayerSpecification,
  type MapMouseEvent,
  type StyleSpecification,
} from 'maplibre-gl';
import { Protocol, type PMTiles } from 'pmtiles';
import type { OfflineMapFileMeta } from '../types/launcher';
import { ensureMapLibreWorkerUrl } from '../utils/maplibreWorker';
import { computeOsmRoute } from '../utils/osmService';

let protocolRegistered = false;
const sharedProtocol = new Protocol();

function ensurePmtilesProtocol() {
  if (protocolRegistered) return;
  addProtocol('pmtiles', sharedProtocol.tile);
  protocolRegistered = true;
}

function buildOfflineVectorStyle(
  sourceUrl: string,
  meta: OfflineMapFileMeta,
  theme: 'dark' | 'light'
): StyleSpecification {
  const isDark = theme === 'dark';
  const layerSet = new Set(meta.vectorLayers);
  const has = (name: string) => layerSet.size === 0 || layerSet.has(name);

  const cBg = isDark ? '#181b24' : '#eef1f6';
  const cWater = isDark ? '#1c3252' : '#aad3df';
  const cPark = isDark ? '#1d2d28' : '#d6ead2';
  const cLand = isDark ? '#1f232e' : '#e6e9ef';
  const cBuild = isDark ? '#272c3a' : '#d8dde6';
  const cMinor = isDark ? '#32384a' : '#ffffff';
  const cMajor = isDark ? '#4a5572' : '#f7d685';
  const cHwy = isDark ? '#2e7bff' : '#f29f4b';
  const cBound = isDark ? '#4d556e' : '#b2b9c7';

  const layers: LayerSpecification[] = [
    {
      id: 'bg',
      type: 'background',
      paint: { 'background-color': cBg },
    },
  ];

  // Protomaps schema layers
  if (has('earth')) {
    layers.push({
      id: 'pm-earth',
      type: 'fill',
      source: 'offline',
      'source-layer': 'earth',
      paint: { 'fill-color': cBg },
    });
  }
  if (has('landuse')) {
    layers.push({
      id: 'pm-landuse',
      type: 'fill',
      source: 'offline',
      'source-layer': 'landuse',
      paint: { 'fill-color': cLand, 'fill-opacity': 0.7 },
    });
  }
  if (has('landcover')) {
    layers.push({
      id: 'omt-landcover',
      type: 'fill',
      source: 'offline',
      'source-layer': 'landcover',
      paint: { 'fill-color': cPark, 'fill-opacity': 0.55 },
    });
  }
  if (has('parks') || has('park')) {
    const srcLayer = layerSet.has('park') ? 'park' : 'parks';
    layers.push({
      id: 'pm-parks',
      type: 'fill',
      source: 'offline',
      'source-layer': srcLayer,
      paint: { 'fill-color': cPark, 'fill-opacity': 0.75 },
    });
  }
  if (has('water')) {
    layers.push({
      id: 'pm-water',
      type: 'fill',
      source: 'offline',
      'source-layer': 'water',
      paint: { 'fill-color': cWater },
    });
  }
  if (has('waterway')) {
    layers.push({
      id: 'omt-waterway',
      type: 'line',
      source: 'offline',
      'source-layer': 'waterway',
      paint: { 'line-color': cWater, 'line-width': 2 },
    });
  }
  if (has('buildings') || has('building')) {
    const srcLayer = layerSet.has('building') ? 'building' : 'buildings';
    layers.push({
      id: 'pm-buildings',
      type: 'fill',
      source: 'offline',
      'source-layer': srcLayer,
      minzoom: 13,
      paint: { 'fill-color': cBuild, 'fill-opacity': 0.85 },
    });
  }
  if (has('boundaries') || has('boundary')) {
    const srcLayer = layerSet.has('boundary') ? 'boundary' : 'boundaries';
    layers.push({
      id: 'pm-boundaries',
      type: 'line',
      source: 'offline',
      'source-layer': srcLayer,
      paint: { 'line-color': cBound, 'line-width': 1, 'line-dasharray': [3, 2] },
    });
  }

  if (has('roads')) {
    layers.push(
      {
        id: 'pm-roads-minor',
        type: 'line',
        source: 'offline',
        'source-layer': 'roads',
        filter: ['!', ['in', ['get', 'kind'], ['literal', ['highway', 'major_road']]]],
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': cMinor,
          'line-width': ['interpolate', ['linear'], ['zoom'], 10, 0.7, 15, 3],
        },
      },
      {
        id: 'pm-roads-major',
        type: 'line',
        source: 'offline',
        'source-layer': 'roads',
        filter: ['==', ['get', 'kind'], 'major_road'],
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': cMajor,
          'line-width': ['interpolate', ['linear'], ['zoom'], 7, 0.8, 15, 5],
        },
      },
      {
        id: 'pm-roads-highway',
        type: 'line',
        source: 'offline',
        'source-layer': 'roads',
        filter: ['==', ['get', 'kind'], 'highway'],
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': cHwy,
          'line-width': ['interpolate', ['linear'], ['zoom'], 6, 1.2, 15, 6.5],
        },
      }
    );
  }

  if (has('transportation')) {
    layers.push(
      {
        id: 'omt-roads-minor',
        type: 'line',
        source: 'offline',
        'source-layer': 'transportation',
        filter: ['!', ['in', ['get', 'class'], ['literal', ['motorway', 'trunk', 'primary']]]],
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': cMinor,
          'line-width': ['interpolate', ['linear'], ['zoom'], 10, 0.7, 15, 3],
        },
      },
      {
        id: 'omt-roads-major',
        type: 'line',
        source: 'offline',
        'source-layer': 'transportation',
        filter: ['in', ['get', 'class'], ['literal', ['primary', 'trunk']]],
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': cMajor,
          'line-width': ['interpolate', ['linear'], ['zoom'], 7, 1, 15, 5],
        },
      },
      {
        id: 'omt-roads-motorway',
        type: 'line',
        source: 'offline',
        'source-layer': 'transportation',
        filter: ['==', ['get', 'class'], 'motorway'],
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': cHwy,
          'line-width': ['interpolate', ['linear'], ['zoom'], 6, 1.2, 15, 6.5],
        },
      }
    );
  }

  return {
    version: 8,
    sources: {
      offline: {
        type: 'vector',
        url: sourceUrl,
      },
    },
    layers,
  };
}

export interface OfflineRouteTarget {
  name: string;
  lat: number;
  lng: number;
}

export interface OfflineRouteSummary {
  distanceMeters: number;
  durationMillis: number;
}

export const OfflineVectorMap: React.FC<{
  pmtiles: PMTiles;
  meta: OfflineMapFileMeta;
  theme: 'dark' | 'light';
  activeLat: number;
  activeLon: number;
  heading: number;
  followCar: boolean;
  onUserDrag: () => void;
  recenterSignal: number;
  zoomRequest?: { seq: number; delta: 1 | -1 } | null;
  destination: OfflineRouteTarget | null;
  pickMode: boolean;
  onPickLocation?: (lat: number, lng: number) => void;
  orsApiKey?: string;
  expanded?: boolean;
  onRouteSummary?: (summary: OfflineRouteSummary | null) => void;
  onRouteError?: (err: string | null) => void;
}> = ({
  pmtiles,
  meta,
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
  orsApiKey,
  expanded,
  onRouteSummary,
  onRouteError,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const carMarkerRef = useRef<Marker | null>(null);
  const destMarkerRef = useRef<Marker | null>(null);
  const pickRef = useRef({ pickMode, onPickLocation });
  pickRef.current = { pickMode, onPickLocation };

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    ensureMapLibreWorkerUrl();
    ensurePmtilesProtocol();
    sharedProtocol.add(pmtiles);
    const sourceUrl = `pmtiles://${pmtiles.source.getKey()}`;
    const style = buildOfflineVectorStyle(sourceUrl, meta, theme);

    const isCoarsePointer =
      typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches;

    const map = new MapLibreMap({
      container: el,
      style,
      center: [activeLon, activeLat],
      zoom: Math.min(Math.max(13, meta.minZoom), meta.maxZoom || 16),
      fadeDuration: isCoarsePointer ? 0 : 150,
      pixelRatio: Math.min(window.devicePixelRatio || 1, isCoarsePointer ? 1.15 : 2),
      attributionControl: false,
    });
    mapRef.current = map;

    const carEl = document.createElement('div');
    carEl.style.width = '60px';
    carEl.style.height = '60px';
    carEl.style.display = 'grid';
    carEl.style.placeItems = 'center';
    carEl.style.pointerEvents = 'none';
    carEl.innerHTML = `<svg width="60" height="60" viewBox="0 0 68 68" style="overflow:visible;">
      <circle cx="34" cy="34" r="19" fill="rgba(16, 28, 56, 0.35)" stroke="rgba(125, 185, 255, 0.7)" stroke-width="1.5"/>
      <path d="M34 15 L47.5 45.5 L34 39.5 L20.5 45.5 Z" fill="#0c3288" transform="translate(0, 2.8)"/>
      <path d="M34 13 L20.5 44 L34 37.5 Z" fill="#68b0ff"/>
      <path d="M34 13 L47.5 44 L34 37.5 Z" fill="#1e63e8"/>
      <path d="M34 13 L47.5 44 L34 37.5 L20.5 44 Z" fill="none" stroke="#ffffff" stroke-width="1.8" stroke-linejoin="round"/>
    </svg>`;
    carMarkerRef.current = new Marker({
      element: carEl,
      rotationAlignment: 'map',
      pitchAlignment: 'map',
      rotation: heading,
      subpixelPositioning: true,
    })
      .setLngLat([activeLon, activeLat])
      .addTo(map);

    map.on('dragstart', onUserDrag);
    map.on('click', (e: MapMouseEvent) => {
      if (pickRef.current.pickMode && pickRef.current.onPickLocation) {
        pickRef.current.onPickLocation(e.lngLat.lat, e.lngLat.lng);
      }
    });

    let resizeRaf = 0;
    const ro = new ResizeObserver(() => {
      if (resizeRaf) cancelAnimationFrame(resizeRaf);
      resizeRaf = requestAnimationFrame(() => {
        resizeRaf = 0;
        map.resize();
      });
    });
    ro.observe(el);

    return () => {
      if (resizeRaf) cancelAnimationFrame(resizeRaf);
      ro.disconnect();
      carMarkerRef.current?.remove();
      destMarkerRef.current?.remove();
      map.remove();
      mapRef.current = null;
      carMarkerRef.current = null;
      destMarkerRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pmtiles, meta.updatedAt, theme]);

  useEffect(() => {
    const marker = carMarkerRef.current;
    const map = mapRef.current;
    if (!marker || !map) return;
    marker.setLngLat([activeLon, activeLat]).setRotation(heading);
    if (followCar && !destination) {
      map.easeTo({ center: [activeLon, activeLat], duration: 350 });
    }
  }, [activeLat, activeLon, heading, followCar, destination]);

  useEffect(() => {
    if (recenterSignal > 0 && mapRef.current) {
      mapRef.current.easeTo({ center: [activeLon, activeLat], zoom: 14.5, duration: 400 });
    }
  }, [recenterSignal, activeLat, activeLon]);

  useEffect(() => {
    if (!zoomRequest || !mapRef.current) return;
    const map = mapRef.current;
    const nextZoom = Math.max(2, Math.min(18, map.getZoom() + zoomRequest.delta));
    map.easeTo({ zoom: nextZoom, duration: 240 });
  }, [zoomRequest]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const rafId = requestAnimationFrame(() => map.resize());
    const timerId = setTimeout(() => map.resize(), 120);
    return () => {
      cancelAnimationFrame(rafId);
      clearTimeout(timerId);
    };
  }, [expanded]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const cleanupRoute = () => {
      destMarkerRef.current?.remove();
      destMarkerRef.current = null;
      if (map.getLayer('offline-route-line')) map.removeLayer('offline-route-line');
      if (map.getSource('offline-route')) map.removeSource('offline-route');
    };

    if (!destination) {
      cleanupRoute();
      onRouteSummary?.(null);
      onRouteError?.(null);
      return;
    }

    onRouteError?.(null);
    cleanupRoute();
    const pinEl = document.createElement('div');
    pinEl.style.width = '24px';
    pinEl.style.height = '24px';
    pinEl.style.borderRadius = '9999px';
    pinEl.style.background = '#ff514d';
    pinEl.style.border = '2px solid #ffffff';
    pinEl.style.boxShadow = '0 4px 10px rgba(0,0,0,0.45)';
    destMarkerRef.current = new Marker({ element: pinEl })
      .setLngLat([destination.lng, destination.lat])
      .addTo(map);

    const applyGeoJson = (coords: [number, number][], dashed: boolean) => {
      const render = () => {
        if (!mapRef.current) return;
        if (map.getLayer('offline-route-line')) map.removeLayer('offline-route-line');
        if (map.getSource('offline-route')) map.removeSource('offline-route');
        map.addSource('offline-route', {
          type: 'geojson',
          data: {
            type: 'Feature',
            properties: {},
            geometry: { type: 'LineString', coordinates: coords },
          },
        });
        map.addLayer({
          id: 'offline-route-line',
          type: 'line',
          source: 'offline-route',
          paint: {
            'line-color': '#2e7bff',
            'line-width': 4.5,
            ...(dashed ? { 'line-dasharray': [2, 1.5] } : {}),
          },
        });
      };
      if (map.isStyleLoaded()) render();
      else map.once('load', render);
    };

    applyGeoJson(
      [
        [activeLon, activeLat],
        [destination.lng, destination.lat],
      ],
      true
    );

    const bounds = new LngLatBounds([activeLon, activeLat], [activeLon, activeLat]);
    bounds.extend([destination.lng, destination.lat]);
    map.fitBounds(bounds, { padding: 64, duration: 400 });

    let cancelled = false;
    computeOsmRoute(activeLat, activeLon, destination.lat, destination.lng, orsApiKey).then((res) => {
      if (cancelled) return;
      if (!res) {
        onRouteError?.('Маршрут по прямой (нет связи с сервером маршрутизации)');
        return;
      }
      onRouteError?.(null);
      applyGeoJson(
        res.coords.map(([la, lo]) => [lo, la]),
        false
      );
      onRouteSummary?.({
        distanceMeters: res.distanceMeters,
        durationMillis: res.durationMillis,
      });
    });

    return () => {
      cancelled = true;
      cleanupRoute();
      onRouteError?.(null);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [destination, orsApiKey]);

  return (
    <div
      ref={containerRef}
      className={`absolute inset-0 z-0 ${theme === 'dark' ? 'map-night-shift' : ''} ${pickMode ? 'cursor-crosshair' : ''}`}
    />
  );
};
