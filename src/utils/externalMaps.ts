import { isAndroidApk, launchAndroidApp } from '../services/androidBridge';
import type { MapSettingsConfig, QuickMapAppTarget } from '../types/launcher';

export interface QuickMapAppOption {
  id: QuickMapAppTarget;
  label: string;
  shortLabel: string;
  androidPackage?: string;
  buildUrl: (coords?: { lat: number; lon: number; label?: string }) => string;
}

export const QUICK_MAP_APPS: QuickMapAppOption[] = [
  {
    id: 'google',
    label: 'Google Карты',
    shortLabel: 'Google Карты',
    androidPackage: 'com.google.android.apps.maps',
    buildUrl: (c) =>
      c
        ? `https://www.google.com/maps/search/?api=1&query=${c.lat},${c.lon}`
        : 'https://maps.google.com/',
  },
  {
    id: 'waze',
    label: 'Waze',
    shortLabel: 'Waze',
    androidPackage: 'com.waze',
    buildUrl: (c) =>
      c
        ? `https://waze.com/ul?ll=${c.lat},${c.lon}&navigate=yes`
        : 'https://waze.com/ul',
  },
  {
    id: 'yandex',
    label: 'Яндекс Карты',
    shortLabel: 'Яндекс Карты',
    androidPackage: 'ru.yandex.yandexmaps',
    buildUrl: (c) =>
      c
        ? `https://yandex.ru/maps/?pt=${c.lon},${c.lat}&z=15&l=map`
        : 'https://yandex.ru/maps/',
  },
  {
    id: '2gis',
    label: '2ГИС',
    shortLabel: '2ГИС',
    androidPackage: 'ru.dublgis.dgismobile',
    buildUrl: (c) =>
      c
        ? `https://2gis.ru/geo/${c.lon},${c.lat}`
        : 'https://2gis.ru/',
  },
];

export function getQuickMapOption(id: QuickMapAppTarget): QuickMapAppOption {
  return QUICK_MAP_APPS.find((x) => x.id === id) || QUICK_MAP_APPS[0];
}

function triggerExternalLink(url: string): void {
  const a = document.createElement('a');
  a.href = url;
  if (url.startsWith('http://') || url.startsWith('https://')) {
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
  }
  a.click();
}

export interface LaunchQuickMapResult {
  handled: boolean;
  ok: boolean;
  label: string;
  message?: string;
}

export function launchQuickMapApp(
  mapSettings: MapSettingsConfig,
  coords?: { lat: number; lon: number; label?: string }
): LaunchQuickMapResult {
  const target = mapSettings.quickMapApp || 'google';
  const opt = getQuickMapOption(target);

  // Inside Android APK: prefer launching the native installed app directly
  if (isAndroidApk() && opt.androidPackage && launchAndroidApp(opt.androidPackage)) {
    return {
      handled: true,
      ok: true,
      label: opt.shortLabel,
      message: `Запуск: ${opt.label}`,
    };
  }

  // Browser / PWA / Deep link fallback
  const url = opt.buildUrl(coords);
  triggerExternalLink(url);
  return {
    handled: true,
    ok: true,
    label: opt.shortLabel,
    message: `Открыто: ${opt.label}`,
  };
}
