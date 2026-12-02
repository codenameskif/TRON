export interface AndroidAppInfo {
  packageName: string;
  label: string;
  icon?: string;
}

export interface AndroidDeviceStatus {
  wifi?: boolean;
  wifiEnabled?: boolean;
  wifiConnected?: boolean;
  wifiLevel?: number;
  bluetooth?: boolean;
  btConnected?: boolean;
  networkType?: string;
  gsmConnected?: boolean;
  gsmLevel?: number;
  gsmType?: string;
  gsmOperator?: string;
  cellularData?: boolean;
  dataActive?: boolean;
  hotspot?: boolean;
  gpsEnabled?: boolean;
  batteryPct?: number;
}

export interface ExternalMediaSessionState {
  hasPermission: boolean;
  hasSession: boolean;
  isMusicActive: boolean;
  playing: boolean;
  packageName?: string;
  appLabel?: string;
  title?: string;
  artist?: string;
  album?: string;
  art?: string;
  durationSec: number;
  positionSec: number;
}

export interface AndroidLauncherBridge {
  getInstalledApps?: () => string;
  launchApp?: (packageName: string) => boolean;
  openSystemSettings?: () => void;
  openWifiSettings?: () => void;
  openBluetoothSettings?: () => void;
  openHotspotSettings?: () => void;
  openNetworkSettings?: () => void;
  openHomeChooser?: () => void;
  setBrightness?: (percent: number) => void;
  setVolume?: (percent: number) => void;
  getDeviceStatus?: () => string;
  getAppVersion?: () => string;
  getActiveMediaState?: () => string;
  controlActiveMedia?: (action: string) => boolean;
  seekActiveMedia?: (positionSec: number) => boolean;
  openActiveMediaApp?: () => boolean;
  openMediaListenerSettings?: () => boolean;
  canInstallPackages?: () => boolean;
  openInstallUnknownAppsSettings?: () => boolean;
  startApkUpdateDownload?: (apkUrl: string, versionLabel?: string) => boolean;
  getApkUpdateStatus?: () => string;
  openExternalUrl?: (url: string) => boolean;
}

declare global {
  interface Window {
    AndroidLauncher?: AndroidLauncherBridge;
  }
}

export function isAndroidApk(): boolean {
  return typeof window !== 'undefined' && Boolean(window.AndroidLauncher);
}

export function getAndroidAppVersion(): string | null {
  if (!isAndroidApk() || !window.AndroidLauncher?.getAppVersion) return null;
  try {
    const raw = window.AndroidLauncher.getAppVersion();
    const trimmed = typeof raw === 'string' ? raw.trim() : '';
    return trimmed || null;
  } catch {
    return null;
  }
}

export function normalizeAndroidIcon(raw?: string): string | undefined {
  if (!raw || typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  if (trimmed.startsWith('data:image/')) return trimmed;
  return `data:image/png;base64,${trimmed}`;
}

export function getInstalledAndroidApps(): AndroidAppInfo[] {
  if (!isAndroidApk() || !window.AndroidLauncher?.getInstalledApps) return [];
  try {
    const raw = window.AndroidLauncher.getInstalledApps() as unknown;
    const parsed = typeof raw === 'string' ? (JSON.parse(raw) as unknown) : raw;
    if (!Array.isArray(parsed)) return [];
    const list: AndroidAppInfo[] = [];
    for (const item of parsed) {
      if (!item || typeof item !== 'object') continue;
      const obj = item as Partial<AndroidAppInfo>;
      if (!obj.packageName || !obj.label) continue;
      list.push({
        packageName: String(obj.packageName),
        label: String(obj.label),
        icon: normalizeAndroidIcon(obj.icon),
      });
    }
    return list.sort((a, b) => a.label.localeCompare(b.label, 'ru'));
  } catch {
    return [];
  }
}

export function launchAndroidApp(packageName: string): boolean {
  if (!isAndroidApk() || !window.AndroidLauncher?.launchApp) return false;
  try {
    return Boolean(window.AndroidLauncher.launchApp(packageName));
  } catch {
    return false;
  }
}

export function openAndroidSystemSettings(): boolean {
  if (!isAndroidApk() || !window.AndroidLauncher?.openSystemSettings) return false;
  try {
    window.AndroidLauncher.openSystemSettings();
    return true;
  } catch {
    return false;
  }
}

export function openAndroidWifiSettings(): boolean {
  if (!isAndroidApk()) return false;
  try {
    if (window.AndroidLauncher?.openWifiSettings) {
      window.AndroidLauncher.openWifiSettings();
      return true;
    }
  } catch {
    // fallback below
  }
  return openAndroidSystemSettings();
}

export function openAndroidBluetoothSettings(): boolean {
  if (!isAndroidApk()) return false;
  try {
    if (window.AndroidLauncher?.openBluetoothSettings) {
      window.AndroidLauncher.openBluetoothSettings();
      return true;
    }
  } catch {
    // fallback below
  }
  return openAndroidSystemSettings();
}

export function openAndroidHotspotSettings(): boolean {
  if (!isAndroidApk()) return false;
  try {
    if (window.AndroidLauncher?.openHotspotSettings) {
      window.AndroidLauncher.openHotspotSettings();
      return true;
    }
  } catch {
    // fallback below
  }
  return openAndroidSystemSettings();
}

export function openAndroidNetworkSettings(): boolean {
  if (!isAndroidApk()) return false;
  try {
    if (window.AndroidLauncher?.openNetworkSettings) {
      window.AndroidLauncher.openNetworkSettings();
      return true;
    }
  } catch {
    // fallback below
  }
  return openAndroidSystemSettings();
}

export function openAndroidHomeChooser(): boolean {
  if (!isAndroidApk() || !window.AndroidLauncher?.openHomeChooser) return false;
  try {
    window.AndroidLauncher.openHomeChooser();
    return true;
  } catch {
    return false;
  }
}

export function syncAndroidBrightness(percent: number): void {
  if (!isAndroidApk() || !window.AndroidLauncher?.setBrightness) return;
  try {
    window.AndroidLauncher.setBrightness(Math.min(100, Math.max(10, Math.round(percent))));
  } catch {
    // ignore
  }
}

export function syncAndroidVolume(percent: number): void {
  if (!isAndroidApk() || !window.AndroidLauncher?.setVolume) return;
  try {
    window.AndroidLauncher.setVolume(Math.min(100, Math.max(0, Math.round(percent))));
  } catch {
    // ignore
  }
}

export function getAndroidDeviceStatus(): AndroidDeviceStatus | null {
  if (!isAndroidApk() || !window.AndroidLauncher?.getDeviceStatus) return null;
  try {
    const raw = window.AndroidLauncher.getDeviceStatus();
    if (!raw) return null;
    return JSON.parse(raw) as AndroidDeviceStatus;
  } catch {
    return null;
  }
}

export function getExternalMediaState(): ExternalMediaSessionState | null {
  if (!isAndroidApk() || !window.AndroidLauncher?.getActiveMediaState) return null;
  try {
    const raw = window.AndroidLauncher.getActiveMediaState();
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<ExternalMediaSessionState> & {
      durationMs?: number;
      positionMs?: number;
    };
    const artRaw = typeof parsed.art === 'string' ? parsed.art.trim() : '';
    const art = artRaw
      ? artRaw.startsWith('data:image/') || artRaw.startsWith('http') || artRaw.startsWith('blob:')
        ? artRaw
        : `data:image/jpeg;base64,${artRaw}`
      : undefined;
    const durationSec =
      typeof parsed.durationSec === 'number' && Number.isFinite(parsed.durationSec)
        ? parsed.durationSec
        : typeof parsed.durationMs === 'number' && Number.isFinite(parsed.durationMs) && parsed.durationMs > 0
        ? parsed.durationMs / 1000
        : 0;
    const positionSec =
      typeof parsed.positionSec === 'number' && Number.isFinite(parsed.positionSec)
        ? parsed.positionSec
        : typeof parsed.positionMs === 'number' && Number.isFinite(parsed.positionMs) && parsed.positionMs >= 0
        ? parsed.positionMs / 1000
        : 0;
    const hasMeta = Boolean(parsed.title || parsed.artist);
    return {
      hasPermission: Boolean(parsed.hasPermission),
      hasSession: Boolean(parsed.hasSession || hasMeta),
      isMusicActive: Boolean(parsed.isMusicActive || parsed.playing),
      playing: Boolean(parsed.playing),
      packageName: parsed.packageName || undefined,
      appLabel: parsed.appLabel || undefined,
      title: parsed.title || undefined,
      artist: parsed.artist || undefined,
      album: parsed.album || undefined,
      art,
      durationSec,
      positionSec,
    };
  } catch {
    return null;
  }
}

export function controlExternalMedia(action: 'toggle' | 'play' | 'pause' | 'next' | 'prev'): boolean {
  if (!isAndroidApk() || !window.AndroidLauncher?.controlActiveMedia) return false;
  try {
    return Boolean(window.AndroidLauncher.controlActiveMedia(action));
  } catch {
    return false;
  }
}

export function seekExternalMedia(positionSec: number): boolean {
  if (!isAndroidApk() || !window.AndroidLauncher?.seekActiveMedia) return false;
  try {
    return Boolean(window.AndroidLauncher.seekActiveMedia(Math.max(0, positionSec)));
  } catch {
    return false;
  }
}

export function openExternalMediaApp(): boolean {
  if (!isAndroidApk() || !window.AndroidLauncher?.openActiveMediaApp) return false;
  try {
    return Boolean(window.AndroidLauncher.openActiveMediaApp());
  } catch {
    return false;
  }
}

export interface AndroidMediaBridgeCapabilities {
  isApk: boolean;
  hasGetActiveMediaState: boolean;
  hasOpenMediaListenerSettings: boolean;
  hasOpenSystemSettings: boolean;
}

export function getAndroidMediaBridgeCapabilities(): AndroidMediaBridgeCapabilities {
  const apk = isAndroidApk();
  return {
    isApk: apk,
    hasGetActiveMediaState: Boolean(apk && window.AndroidLauncher?.getActiveMediaState),
    hasOpenMediaListenerSettings: Boolean(apk && window.AndroidLauncher?.openMediaListenerSettings),
    hasOpenSystemSettings: Boolean(apk && window.AndroidLauncher?.openSystemSettings),
  };
}

export function openExternalMediaListenerSettingsDetailed(): { opened: boolean; usedFallback: boolean } {
  if (!isAndroidApk()) return { opened: false, usedFallback: false };
  try {
    if (window.AndroidLauncher?.openMediaListenerSettings) {
      const ok = Boolean(window.AndroidLauncher.openMediaListenerSettings());
      if (ok) return { opened: true, usedFallback: false };
    }
  } catch {
    // fallback below
  }
  const fallbackOk = openAndroidSystemSettings();
  return { opened: fallbackOk, usedFallback: fallbackOk };
}

export function openExternalMediaListenerSettings(): boolean {
  return openExternalMediaListenerSettingsDetailed().opened;
}

export type AndroidApkUpdateState =
  | 'idle'
  | 'permission_required'
  | 'downloading'
  | 'verifying'
  | 'installing'
  | 'error';

export interface AndroidApkUpdateStatus {
  state: AndroidApkUpdateState;
  progress: number;
  downloadedBytes: number;
  totalBytes: number;
  version?: string;
  error?: string;
}

export function hasNativeApkUpdater(): boolean {
  return Boolean(
    isAndroidApk() &&
      window.AndroidLauncher?.startApkUpdateDownload &&
      window.AndroidLauncher?.getApkUpdateStatus
  );
}

export function canInstallAndroidPackages(): boolean {
  if (!isAndroidApk()) return false;
  try {
    if (window.AndroidLauncher?.canInstallPackages) {
      return Boolean(window.AndroidLauncher.canInstallPackages());
    }
    return true;
  } catch {
    return false;
  }
}

export function openInstallUnknownAppsSettings(): boolean {
  if (!isAndroidApk()) return false;
  try {
    if (window.AndroidLauncher?.openInstallUnknownAppsSettings) {
      return Boolean(window.AndroidLauncher.openInstallUnknownAppsSettings());
    }
  } catch {
    // fallback below
  }
  return openAndroidSystemSettings();
}

export function startNativeApkUpdate(apkUrl: string, versionLabel = ''): boolean {
  if (!isAndroidApk() || !window.AndroidLauncher?.startApkUpdateDownload) return false;
  try {
    return Boolean(window.AndroidLauncher.startApkUpdateDownload(apkUrl, versionLabel));
  } catch {
    return false;
  }
}

export function getNativeApkUpdateStatus(): AndroidApkUpdateStatus | null {
  if (!isAndroidApk() || !window.AndroidLauncher?.getApkUpdateStatus) return null;
  try {
    const raw = window.AndroidLauncher.getApkUpdateStatus();
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<AndroidApkUpdateStatus>;
    const validStates: AndroidApkUpdateState[] = [
      'idle',
      'permission_required',
      'downloading',
      'verifying',
      'installing',
      'error',
    ];
    const state = validStates.includes(parsed.state as AndroidApkUpdateState)
      ? (parsed.state as AndroidApkUpdateState)
      : 'idle';
    return {
      state,
      progress:
        typeof parsed.progress === 'number' && Number.isFinite(parsed.progress)
          ? Math.max(0, Math.min(100, Math.round(parsed.progress)))
          : 0,
      downloadedBytes:
        typeof parsed.downloadedBytes === 'number' && Number.isFinite(parsed.downloadedBytes)
          ? Math.max(0, parsed.downloadedBytes)
          : 0,
      totalBytes:
        typeof parsed.totalBytes === 'number' && Number.isFinite(parsed.totalBytes)
          ? Math.max(0, parsed.totalBytes)
          : 0,
      version: typeof parsed.version === 'string' && parsed.version.trim() ? parsed.version.trim() : undefined,
      error: typeof parsed.error === 'string' && parsed.error.trim() ? parsed.error.trim() : undefined,
    };
  } catch {
    return null;
  }
}

export function openExternalBrowserUrl(url: string): boolean {
  if (!isAndroidApk() || !window.AndroidLauncher?.openExternalUrl) return false;
  try {
    return Boolean(window.AndroidLauncher.openExternalUrl(url));
  } catch {
    return false;
  }
}

