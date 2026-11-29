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
}

declare global {
  interface Window {
    AndroidLauncher?: AndroidLauncherBridge;
  }
}

export function isAndroidApk(): boolean {
  return typeof window !== 'undefined' && Boolean(window.AndroidLauncher);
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
