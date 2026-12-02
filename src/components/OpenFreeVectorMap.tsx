import React, { useEffect, useRef } from 'react';
import {
  LngLatBounds,
  Map as MapLibreMap,
  Marker,
  type LayerSpecification,
  type MapMouseEvent,
  type StyleSpecification,
} from 'maplibre-gl';
import { ensureMapLibreWorkerUrl } from '../utils/maplibreWorker';
import { shortestAngleDelta } from '../hooks/useSmoothValue';
import { computeOsmRoute } from '../utils/osmService';

export interface VectorRouteTarget {
  name: string;
  lat: number;
  lng: number;
}

export interface VectorRouteSummary {
  distanceMeters: number;
  durationMillis: number;
}

const OPENFREEMAP_TILEJSON = 'https://tiles.openfreemap.org/planet';
const OPENFREEMAP_GLYPHS = 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf';

function getThemePalette(theme: 'dark' | 'light') {
  const isDark = theme === 'dark';
  return {
    isDark,
    cBg: isDark ? '#13161f' : '#eef1f6',
    cLand: isDark ? '#181c28' : '#e5e9f0',
    cPark: isDark ? '#172822' : '#d5ead2',
    cWater: isDark ? '#152a45' : '#aad3df',
    cBuilding: isDark ? '#202636' : '#d6dce6',
    cBound: isDark ? '#3a4258' : '#b2b9c7',
    cCasing: isDark ? '#0b0e14' : '#cbd2de',
    cMinor: isDark ? '#2b3246' : '#ffffff',
    cSecondary: isDark ? '#3a4460' : '#fef8e2',
    cMajor: isDark ? '#51618a' : '#f7d88b',
    cMotorwayCasing: isDark ? '#112957' : '#d9822b',
    cMotorway: isDark ? '#2e7bff' : '#f3a64b',
    cText: isDark ? '#e1e6f5' : '#232836',
    cTextMuted: isDark ? '#9aa3bd' : '#535b6e',
    cHalo: isDark ? '#10131b' : '#ffffff',
  };
}

function buildOpenFreeMapStyle(theme: 'dark' | 'light'): StyleSpecification {
  const p = getThemePalette(theme);

  const labelTextExpr = [
    'coalesce',
    ['get', 'name:ru'],
    ['get', 'name:latin'],
    ['get', 'name'],
  ];

  const layers: LayerSpecification[] = [
    {
      id: 'bg',
      type: 'background',
      paint: { 'background-color': p.cBg },
    },
    {
      id: 'landuse-urban',
      type: 'fill',
      source: 'ofm',
      'source-layer': 'landuse',
      filter: ['in', ['get', 'class'], ['literal', ['residential', 'commercial', 'industrial', 'suburb']]],
      paint: { 'fill-color': p.cLand, 'fill-opacity': 0.72 },
    },
    {
      id: 'landcover-green',
      type: 'fill',
      source: 'ofm',
      'source-layer': 'landcover',
      filter: ['in', ['get', 'class'], ['literal', ['grass', 'wood', 'wetland']]],
      paint: { 'fill-color': p.cPark, 'fill-opacity': 0.55 },
    },
    {
      id: 'park-fill',
      type: 'fill',
      source: 'ofm',
      'source-layer': 'park',
      paint: { 'fill-color': p.cPark, 'fill-opacity': 0.72 },
    },
    {
      id: 'water-fill',
      type: 'fill',
      source: 'ofm',
      'source-layer': 'water',
      filter: ['!=', ['get', 'brunnel'], 'tunnel'],
      paint: { 'fill-color': p.cWater },
    },
    {
      id: 'waterway-line',
      type: 'line',
      source: 'ofm',
      'source-layer': 'waterway',
      paint: {
        'line-color': p.cWater,
        'line-width': ['interpolate', ['linear'], ['zoom'], 9, 1, 16, 4],
      },
    },
    {
      id: 'boundary-admin',
      type: 'line',
      source: 'ofm',
      'source-layer': 'boundary',
      filter: ['<=', ['get', 'admin_level'], 4],
      paint: {
        'line-color': p.cBound,
        'line-width': 1,
        'line-dasharray': [3, 2],
      },
    },
    {
      id: 'roads-minor-casing',
      type: 'line',
      source: 'ofm',
      'source-layer': 'transportation',
      minzoom: 12,
      filter: [
        'all',
        ['!=', ['get', 'brunnel'], 'tunnel'],
        ['in', ['get', 'class'], ['literal', ['minor', 'service', 'track']]],
      ],
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': p.cCasing,
        'line-width': ['interpolate', ['exponential', 1.5], ['zoom'], 12, 1.8, 16, 7.5, 19, 18],
      },
    },
    {
      id: 'roads-secondary-casing',
      type: 'line',
      source: 'ofm',
      'source-layer': 'transportation',
      minzoom: 9,
      filter: [
        'all',
        ['!=', ['get', 'brunnel'], 'tunnel'],
        ['in', ['get', 'class'], ['literal', ['secondary', 'tertiary', 'minor_construction']]],
      ],
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': p.cCasing,
        'line-width': ['interpolate', ['exponential', 1.5], ['zoom'], 9, 1.5, 15, 8.5, 19, 22],
      },
    },
    {
      id: 'roads-major-casing',
      type: 'line',
      source: 'ofm',
      'source-layer': 'transportation',
      filter: [
        'all',
        ['!=', ['get', 'brunnel'], 'tunnel'],
        ['in', ['get', 'class'], ['literal', ['primary', 'trunk']]],
      ],
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': p.cCasing,
        'line-width': ['interpolate', ['exponential', 1.5], ['zoom'], 6, 1.5, 15, 10.5, 19, 26],
      },
    },
    {
      id: 'roads-motorway-casing',
      type: 'line',
      source: 'ofm',
      'source-layer': 'transportation',
      filter: [
        'all',
        ['!=', ['get', 'brunnel'], 'tunnel'],
        ['==', ['get', 'class'], 'motorway'],
      ],
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': p.cMotorwayCasing,
        'line-width': ['interpolate', ['exponential', 1.5], ['zoom'], 5, 1.8, 15, 12.5, 19, 30],
      },
    },
    {
      id: 'roads-minor',
      type: 'line',
      source: 'ofm',
      'source-layer': 'transportation',
      minzoom: 12,
      filter: [
        'all',
        ['!=', ['get', 'brunnel'], 'tunnel'],
        ['in', ['get', 'class'], ['literal', ['minor', 'service', 'track']]],
      ],
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': p.cMinor,
        'line-width': ['interpolate', ['exponential', 1.5], ['zoom'], 12, 1, 16, 5.5, 19, 15],
      },
    },
    {
      id: 'roads-secondary',
      type: 'line',
      source: 'ofm',
      'source-layer': 'transportation',
      minzoom: 9,
      filter: [
        'all',
        ['!=', ['get', 'brunnel'], 'tunnel'],
        ['in', ['get', 'class'], ['literal', ['secondary', 'tertiary']]],
      ],
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': p.cSecondary,
        'line-width': ['interpolate', ['exponential', 1.5], ['zoom'], 9, 0.9, 15, 6.5, 19, 18.5],
      },
    },
    {
      id: 'roads-major',
      type: 'line',
      source: 'ofm',
      'source-layer': 'transportation',
      filter: [
        'all',
        ['!=', ['get', 'brunnel'], 'tunnel'],
        ['in', ['get', 'class'], ['literal', ['primary', 'trunk']]],
      ],
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': p.cMajor,
        'line-width': ['interpolate', ['exponential', 1.5], ['zoom'], 6, 1, 15, 8, 19, 22],
      },
    },
    {
      id: 'roads-motorway',
      type: 'line',
      source: 'ofm',
      'source-layer': 'transportation',
      filter: [
        'all',
        ['!=', ['get', 'brunnel'], 'tunnel'],
        ['==', ['get', 'class'], 'motorway'],
      ],
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': p.cMotorway,
        'line-width': ['interpolate', ['exponential', 1.5], ['zoom'], 5, 1.2, 15, 9.5, 19, 25],
      },
    },
    {
      id: 'buildings-3d',
      type: 'fill-extrusion',
      source: 'ofm',
      'source-layer': 'building',
      minzoom: 14,
      paint: {
        'fill-extrusion-color': p.cBuilding,
        'fill-extrusion-opacity': p.isDark ? 0.78 : 0.72,
        'fill-extrusion-height': [
          'interpolate',
          ['linear'],
          ['zoom'],
          14,
          0,
          14.8,
          ['min', ['coalesce', ['get', 'render_height'], 10], 80],
        ],
        'fill-extrusion-base': ['coalesce', ['get', 'render_min_height'], 0],
      },
    },
    {
      id: 'road-labels',
      type: 'symbol',
      source: 'ofm',
      'source-layer': 'transportation_name',
      minzoom: 13,
      layout: {
        'symbol-placement': 'line',
        'text-field': labelTextExpr as unknown as string,
        'text-font': ['Noto Sans Regular'],
        'text-size': ['interpolate', ['linear'], ['zoom'], 13, 10.5, 17, 13],
        'text-max-angle': 30,
        'symbol-spacing': 260,
      },
      paint: {
        'text-color': p.cText,
        'text-halo-color': p.cHalo,
        'text-halo-width': 1.5,
      },
    },
    {
      id: 'place-suburb',
      type: 'symbol',
      source: 'ofm',
      'source-layer': 'place',
      minzoom: 10,
      maxzoom: 15,
      filter: ['in', ['get', 'class'], ['literal', ['suburb', 'neighbourhood', 'quarter', 'village']]],
      layout: {
        'text-field': labelTextExpr as unknown as string,
        'text-font': ['Noto Sans Regular'],
        'text-size': ['interpolate', ['linear'], ['zoom'], 10, 11, 14, 13.5],
      },
      paint: {
        'text-color': p.cTextMuted,
        'text-halo-color': p.cHalo,
        'text-halo-width': 1.4,
      },
    },
    {
      id: 'place-city',
      type: 'symbol',
      source: 'ofm',
      'source-layer': 'place',
      maxzoom: 13,
      filter: ['in', ['get', 'class'], ['literal', ['city', 'town']]],
      layout: {
        'text-field': labelTextExpr as unknown as string,
        'text-font': ['Noto Sans Regular'],
        'text-size': ['interpolate', ['linear'], ['zoom'], 4, 11, 10, 15.5],
      },
      paint: {
        'text-color': p.cText,
        'text-halo-color': p.cHalo,
        'text-halo-width': 1.6,
      },
    },
  ];

  return {
    version: 8,
    sources: {
      ofm: {
        type: 'vector',
        url: OPENFREEMAP_TILEJSON,
      },
    },
    glyphs: OPENFREEMAP_GLYPHS,
    layers,
  };
}

/**
 * Recolors every layer in place via setPaintProperty so Night/Day switching
 * is instantaneous (0 ms) with zero tile clearing or network re-fetching.
 */
function applyVectorThemeColors(map: MapLibreMap, theme: 'dark' | 'light'): void {
  const p = getThemePalette(theme);
  const set = (
    id: string,
    prop: Parameters<MapLibreMap['setPaintProperty']>[1],
    val: string | number
  ) => {
    if (map.getLayer(id)) {
      map.setPaintProperty(id, prop, val);
    }
  };

  set('bg', 'background-color', p.cBg);
  set('landuse-urban', 'fill-color', p.cLand);
  set('landcover-green', 'fill-color', p.cPark);
  set('park-fill', 'fill-color', p.cPark);
  set('water-fill', 'fill-color', p.cWater);
  set('waterway-line', 'line-color', p.cWater);
  set('boundary-admin', 'line-color', p.cBound);

  set('roads-minor-casing', 'line-color', p.cCasing);
  set('roads-secondary-casing', 'line-color', p.cCasing);
  set('roads-major-casing', 'line-color', p.cCasing);
  set('roads-motorway-casing', 'line-color', p.cMotorwayCasing);

  set('roads-minor', 'line-color', p.cMinor);
  set('roads-secondary', 'line-color', p.cSecondary);
  set('roads-major', 'line-color', p.cMajor);
  set('roads-motorway', 'line-color', p.cMotorway);

  set('buildings-3d', 'fill-extrusion-color', p.cBuilding);
  set('buildings-3d', 'fill-extrusion-opacity', p.isDark ? 0.78 : 0.72);

  set('road-labels', 'text-color', p.cText);
  set('road-labels', 'text-halo-color', p.cHalo);
  set('place-suburb', 'text-color', p.cTextMuted);
  set('place-suburb', 'text-halo-color', p.cHalo);
  set('place-city', 'text-color', p.cText);
  set('place-city', 'text-halo-color', p.cHalo);
}

function applyBuildingExtrusionMode(map: MapLibreMap, is3D: boolean): void {
  if (!map.getLayer('buildings-3d')) return;
  if (is3D) {
    map.setPaintProperty('buildings-3d', 'fill-extrusion-height', [
      'interpolate',
      ['linear'],
      ['zoom'],
      14,
      0,
      14.8,
      ['min', ['coalesce', ['get', 'render_height'], 10], 80],
    ]);
    map.setPaintProperty('buildings-3d', 'fill-extrusion-base', [
      'coalesce',
      ['get', 'render_min_height'],
      0,
    ]);
  } else {
    map.setPaintProperty('buildings-3d', 'fill-extrusion-height', 0);
    map.setPaintProperty('buildings-3d', 'fill-extrusion-base', 0);
  }
}

export const OpenFreeVectorMap: React.FC<{
  theme: 'dark' | 'light';
  view3D: boolean;
  activeLat: number;
  activeLon: number;
  heading: number;
  speedKmh: number;
  gpsLive: boolean;
  followCar: boolean;
  onUserDrag: () => void;
  recenterSignal: number;
  zoomRequest?: { seq: number; delta: 1 | -1 } | null;
  destination: VectorRouteTarget | null;
  pickMode: boolean;
  onPickLocation?: (lat: number, lng: number) => void;
  orsApiKey?: string;
  expanded?: boolean;
  onRouteSummary?: (summary: VectorRouteSummary | null) => void;
  onRouteError?: (err: string | null) => void;
  onFallbackToRaster?: () => void;
}> = ({
  theme,
  view3D,
  activeLat,
  activeLon,
  heading,
  speedKmh,
  gpsLive,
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
  onFallbackToRaster,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const carMarkerRef = useRef<Marker | null>(null);
  const destMarkerRef = useRef<Marker | null>(null);
  const themeRef = useRef(theme);
  const view3DRef = useRef(view3D);
  const firstViewRenderRef = useRef(true);
  const viewTransitionUntilRef = useRef(0);
  const carHeadingCurRef = useRef(heading);
  const carHeadingTargetRef = useRef(heading);
  const carHeadingRafRef = useRef<number | null>(null);
  const carHeadingLastTsRef = useRef<number | null>(null);
  const styleReadyRef = useRef(false);
  const pickRef = useRef({ pickMode, onPickLocation });
  const fallbackRef = useRef(onFallbackToRaster);
  pickRef.current = { pickMode, onPickLocation };
  fallbackRef.current = onFallbackToRaster;
  view3DRef.current = view3D;
  themeRef.current = theme;

  const applyRouteLayers = (map: MapLibreMap, coords: [number, number][], dashed: boolean) => {
    if (map.getLayer('ofm-route-core')) map.removeLayer('ofm-route-core');
    if (map.getLayer('ofm-route-casing')) map.removeLayer('ofm-route-casing');
    if (map.getSource('ofm-route')) map.removeSource('ofm-route');

    map.addSource('ofm-route', {
      type: 'geojson',
      data: {
        type: 'Feature',
        properties: {},
        geometry: { type: 'LineString', coordinates: coords },
      },
    });

    map.addLayer({
      id: 'ofm-route-casing',
      type: 'line',
      source: 'ofm-route',
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': '#102b6b',
        'line-width': 8,
        'line-opacity': dashed ? 0.45 : 0.85,
      },
    });

    map.addLayer({
      id: 'ofm-route-core',
      type: 'line',
      source: 'ofm-route',
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': '#2e7bff',
        'line-width': 4.8,
        ...(dashed ? { 'line-dasharray': [2, 1.5] } : {}),
      },
    });
  };

  useEffect(() => {
    const el = containerRef.current;
    if (!el || mapRef.current) return;

    let map: MapLibreMap;
    try {
      ensureMapLibreWorkerUrl();
      const initialBearing = view3D && gpsLive && speedKmh > 3 ? heading : 0;
      const isCoarsePointer =
        typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches;
      map = new MapLibreMap({
        container: el,
        style: buildOpenFreeMapStyle(theme),
        center: [activeLon, activeLat],
        zoom: view3D ? 15.4 : 14.2,
        pitch: view3D ? 52 : 0,
        bearing: initialBearing,
        maxPitch: 65,
        dragRotate: true,
        touchPitch: true,
        fadeDuration: isCoarsePointer ? 0 : 150,
        pixelRatio: Math.min(window.devicePixelRatio || 1, isCoarsePointer ? 1.15 : 2),
        attributionControl: false,
      });
    } catch {
      fallbackRef.current?.();
      return;
    }
    mapRef.current = map;

    const carEl = document.createElement('div');
    carEl.style.width = '68px';
    carEl.style.height = '68px';
    carEl.style.display = 'grid';
    carEl.style.placeItems = 'center';
    carEl.style.pointerEvents = 'none';
    carEl.innerHTML = `
      <div style="position:relative;width:68px;height:68px;display:grid;place-items:center;">
        <svg width="68" height="68" viewBox="0 0 68 68" style="overflow:visible;">
          <defs>
            <radialGradient id="ofm-puck-glow" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stop-color="#3b82f6" stop-opacity="0.34"/>
              <stop offset="68%" stop-color="#2e7bff" stop-opacity="0.14"/>
              <stop offset="100%" stop-color="#2e7bff" stop-opacity="0"/>
            </radialGradient>
            <linearGradient id="ofm-beam" x1="50%" y1="100%" x2="50%" y2="0%">
              <stop offset="0%" stop-color="#60a5fa" stop-opacity="0.32"/>
              <stop offset="100%" stop-color="#60a5fa" stop-opacity="0"/>
            </linearGradient>
            <linearGradient id="ofm-wing-l" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stop-color="#8ec5ff"/>
              <stop offset="100%" stop-color="#2f7dff"/>
            </linearGradient>
            <linearGradient id="ofm-wing-r" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stop-color="#2a72f5"/>
              <stop offset="100%" stop-color="#1140ad"/>
            </linearGradient>
          </defs>
          <!-- Forward headlight / heading cone on road plane -->
          <path d="M34 34 L16 3 Q34 -3 52 3 Z" fill="url(#ofm-beam)"/>
          <!-- Ground accuracy halo & ring -->
          <circle cx="34" cy="34" r="24" fill="url(#ofm-puck-glow)"/>
          <circle cx="34" cy="34" r="19" fill="rgba(16, 28, 56, 0.35)" stroke="rgba(125, 185, 255, 0.7)" stroke-width="1.5"/>
          <!-- Soft cast shadow on road -->
          <path d="M34 17 L48 48 L34 42 L20 48 Z" fill="rgba(0, 0, 0, 0.45)" transform="translate(0, 3.5)"/>
          <!-- 3D extruded prism base edge -->
          <path d="M34 15 L47.5 45.5 L34 39.5 L20.5 45.5 Z" fill="#0c3288" stroke="#0a2466" stroke-width="1.2" stroke-linejoin="round" transform="translate(0, 2.8)"/>
          <!-- Left lit 3D facet -->
          <path d="M34 13 L20.5 44 L34 37.5 Z" fill="url(#ofm-wing-l)"/>
          <!-- Right shaded 3D facet -->
          <path d="M34 13 L47.5 44 L34 37.5 Z" fill="url(#ofm-wing-r)"/>
          <!-- Center spine highlight & crisp outer edge -->
          <path d="M34 13 L47.5 44 L34 37.5 L20.5 44 Z" fill="none" stroke="#ffffff" stroke-width="1.8" stroke-linejoin="round"/>
          <line x1="34" y1="14.5" x2="34" y2="37.5" stroke="rgba(255,255,255,0.72)" stroke-width="1.2" stroke-linecap="round"/>
        </svg>
      </div>
    `;
    carMarkerRef.current = new Marker({
      element: carEl,
      rotationAlignment: 'map',
      pitchAlignment: 'map',
      rotation: heading,
      subpixelPositioning: true,
    })
      .setLngLat([activeLon, activeLat])
      .addTo(map);

    const onStyleLoad = () => {
      styleReadyRef.current = true;
      applyVectorThemeColors(map, themeRef.current);
      applyBuildingExtrusionMode(map, view3DRef.current);
    };
    let errorCount = 0;
    const onMapError = (ev: { error?: { message?: string } }) => {
      const msg = String(ev?.error?.message || '');
      if (msg.includes('Worker')) {
        fallbackRef.current?.();
        return;
      }
      if (msg.includes('Failed to fetch') || msg.includes('404') || msg.includes('WebGL')) {
        errorCount += 1;
        if (errorCount >= 4 && !styleReadyRef.current) {
          fallbackRef.current?.();
        }
      }
    };

    map.on('style.load', onStyleLoad);
    map.on('error', onMapError);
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
      if (carHeadingRafRef.current !== null) {
        cancelAnimationFrame(carHeadingRafRef.current);
        carHeadingRafRef.current = null;
      }
      ro.disconnect();
      map.off('style.load', onStyleLoad);
      map.off('error', onMapError);
      carMarkerRef.current?.remove();
      destMarkerRef.current?.remove();
      map.remove();
      styleReadyRef.current = false;
      mapRef.current = null;
      carMarkerRef.current = null;
      destMarkerRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Instant 0ms Night/Day recolor with zero tile teardown or network re-fetch
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !styleReadyRef.current) return;
    applyVectorThemeColors(map, theme);
  }, [theme]);

  // Smoothly animate 2D <-> 3D perspective when toggled
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (firstViewRenderRef.current) {
      firstViewRenderRef.current = false;
      return;
    }
    if (styleReadyRef.current) {
      applyBuildingExtrusionMode(map, view3D);
    }
    viewTransitionUntilRef.current = Date.now() + 500;
    const nextBearing = view3D && gpsLive && speedKmh > 3 ? heading : 0;
    map.stop();
    map.easeTo({
      ...(followCar && !destination ? { center: [activeLon, activeLat] } : {}),
      pitch: view3D ? 52 : 0,
      bearing: nextBearing,
      zoom: view3D ? Math.max(map.getZoom(), 15.4) : Math.min(map.getZoom(), 14.5),
      duration: 450,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view3D]);

  // Follow car camera & smoothly interpolated heading arrow
  useEffect(() => {
    const marker = carMarkerRef.current;
    const map = mapRef.current;
    if (!marker || !map) return;
    marker.setLngLat([activeLon, activeLat]);

    const delta = shortestAngleDelta(carHeadingCurRef.current, heading);
    carHeadingTargetRef.current = carHeadingCurRef.current + delta;

    const isCoarse = typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches;
    const minSnapDeg = isCoarse ? 0.25 : 0.08;
    const minFrameMs = isCoarse ? 32 : 0;

    if (Math.abs(delta) <= minSnapDeg) {
      carHeadingCurRef.current = carHeadingTargetRef.current;
      marker.setRotation(carHeadingCurRef.current);
    } else if (carHeadingRafRef.current === null) {
      let lastRotTs = 0;
      const animateHeading = (ts: number) => {
        const m = carMarkerRef.current;
        if (!m) {
          carHeadingRafRef.current = null;
          carHeadingLastTsRef.current = null;
          return;
        }
        const prevTs = carHeadingLastTsRef.current ?? ts;
        carHeadingLastTsRef.current = ts;
        const dt = Math.min(64, Math.max(1, ts - prevTs));
        const rem = carHeadingTargetRef.current - carHeadingCurRef.current;
        if (Math.abs(rem) <= minSnapDeg) {
          carHeadingCurRef.current = carHeadingTargetRef.current;
          m.setRotation(carHeadingCurRef.current);
          carHeadingRafRef.current = null;
          carHeadingLastTsRef.current = null;
          return;
        }
        const alpha = 1 - Math.exp(-dt / 180);
        carHeadingCurRef.current += rem * alpha;
        if (minFrameMs === 0 || ts - lastRotTs >= minFrameMs) {
          lastRotTs = ts;
          m.setRotation(carHeadingCurRef.current);
        }
        carHeadingRafRef.current = requestAnimationFrame(animateHeading);
      };
      carHeadingRafRef.current = requestAnimationFrame(animateHeading);
    }

    if (followCar && !destination && Date.now() >= viewTransitionUntilRef.current) {
      const is3D = view3DRef.current;
      const curCenter = map.getCenter();
      const targetBearing = is3D && gpsLive && speedKmh > 3 ? heading : map.getBearing();
      const posDeadzone = speedKmh < 2 ? 0.000045 : 0.000018;
      const posMoved =
        Math.abs(curCenter.lat - activeLat) > posDeadzone ||
        Math.abs(curCenter.lng - activeLon) > posDeadzone;
      const bearingMoved = Math.abs(shortestAngleDelta(map.getBearing(), targetBearing)) > 1.2;
      if (posMoved || bearingMoved) {
        map.easeTo({
          center: [activeLon, activeLat],
          pitch: is3D ? 52 : 0,
          ...(is3D && gpsLive && speedKmh > 3 ? { bearing: heading } : {}),
          duration: 380,
        });
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeLat, activeLon, heading, speedKmh, gpsLive, followCar, destination]);

  // Explicit recenter trigger
  useEffect(() => {
    if (recenterSignal > 0 && mapRef.current) {
      mapRef.current.easeTo({
        center: [activeLon, activeLat],
        zoom: view3D ? 15.6 : 14.5,
        pitch: view3D ? 52 : 0,
        bearing: view3D && gpsLive && speedKmh > 3 ? heading : 0,
        duration: 420,
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recenterSignal]);

  // Explicit +/- zoom button trigger
  useEffect(() => {
    if (!zoomRequest || !mapRef.current) return;
    viewTransitionUntilRef.current = Date.now() + 280;
    const map = mapRef.current;
    const nextZoom = Math.max(2, Math.min(19.5, map.getZoom() + zoomRequest.delta));
    map.easeTo({ zoom: nextZoom, duration: 240 });
  }, [zoomRequest]);

  // Resize when expanding/collapsing full width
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

  // Destination marker & route calculation
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const cleanupRoute = () => {
      destMarkerRef.current?.remove();
      destMarkerRef.current = null;
      if (map.getLayer('ofm-route-core')) map.removeLayer('ofm-route-core');
      if (map.getLayer('ofm-route-casing')) map.removeLayer('ofm-route-casing');
      if (map.getSource('ofm-route')) map.removeSource('ofm-route');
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

    const setRouteLine = (coords: [number, number][], dashed: boolean) => {
      const draw = () => {
        if (!mapRef.current) return;
        applyRouteLayers(mapRef.current, coords, dashed);
      };
      if (styleReadyRef.current) draw();
      else map.once('style.load', draw);
    };

    setRouteLine(
      [
        [activeLon, activeLat],
        [destination.lng, destination.lat],
      ],
      true
    );

    const bounds = new LngLatBounds([activeLon, activeLat], [activeLon, activeLat]);
    bounds.extend([destination.lng, destination.lat]);
    map.fitBounds(bounds, { padding: 72, pitch: view3D ? 36 : 0, duration: 420 });

    let cancelled = false;
    computeOsmRoute(activeLat, activeLon, destination.lat, destination.lng, orsApiKey).then((res) => {
      if (cancelled) return;
      if (!res) {
        onRouteError?.('Маршрут по прямой (нет связи с сервером маршрутизации)');
        return;
      }
      onRouteError?.(null);
      const routeCoords = res.coords.map(([la, lo]): [number, number] => [lo, la]);
      setRouteLine(routeCoords, false);

      const routeBounds = new LngLatBounds(routeCoords[0], routeCoords[0]);
      for (const pt of routeCoords) routeBounds.extend(pt);
      mapRef.current?.fitBounds(routeBounds, { padding: 72, pitch: view3D ? 36 : 0, duration: 450 });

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
    <div className="absolute inset-0 z-0">
      <div
        ref={containerRef}
        className={`w-full h-full ${theme === 'dark' ? 'map-night-shift' : ''} ${pickMode ? 'cursor-crosshair' : ''}`}
      />
      <span className="pointer-events-none absolute bottom-1.5 right-2 z-[1] text-[10px] text-[var(--muted)]/75 bg-[var(--bg)]/60 px-1.5 py-0.5 rounded">
        © OpenFreeMap · OSM
      </span>
    </div>
  );
};
