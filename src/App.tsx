import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppDock } from './components/AppDock';
import { AppsDrawerModal } from './components/AppsDrawerModal';
import { Dialogs, type ActiveDialogKind } from './components/Dialogs';
import { DrivingMode } from './components/DrivingMode';
import { MaintenanceCard, type BlockBannerItem } from './components/MaintenanceCard';
import { MapPanel, type MapRoadStatus } from './components/MapPanel';
import { AlertMessageIcon } from './components/NotificationTicker';
import { PdfReportModal } from './components/PdfReportModal';
import { RoadTripModal } from './components/RoadTripModal';
import { SettingsModal, type SettingsCategory } from './components/SettingsModal';
import { StatusBar, type StatusBarConnectionState } from './components/StatusBar';
import { TelemetryModal } from './components/TelemetryModal';
import { TpmsModal } from './components/TpmsModal';
import { WidgetPanel } from './components/WidgetPanel';
import { useCarAudio } from './hooks/useCarAudio';
import { useWakeLock } from './hooks/useWakeLock';
import {
  type AndroidAppInfo,
  type AndroidDeviceStatus,
  getAndroidDeviceStatus,
  getInstalledAndroidApps,
  isAndroidApk,
  launchAndroidApp,
  openAndroidBluetoothSettings,
  openAndroidHotspotSettings,
  openAndroidNetworkSettings,
  openAndroidWifiSettings,
  openExternalMediaListenerSettingsDetailed,
  syncAndroidBrightness,
} from './services/androidBridge';
import { obdManager } from './services/obdService';
import type { AlertItem, AppId, BuiltinAppId, CityCoord, CustomPidDef, ObdEventLogEntry, ObdThresholdKey, Prefs, TripState, WeatherData } from './types/launcher';
import { fmtDeg, fmtKm, fmtTime, fmtWind, getGreeting, getGreetingIconKey, hexLuminance } from './utils/format';
import { launchQuickMapApp } from './utils/externalMaps';
import { launchQuickMusicApp } from './utils/externalMusic';
import { CircularKalmanFilter, ScalarKalmanFilter, shortestAngleDiffDeg } from './utils/kalmanFilter';
import { evaluateCustomMaintenanceItem } from './utils/maintenance';
import {
  MAX_OBD_EVENT_REPORTS,
  OBD_THRESHOLD_TO_PID,
  clearObdEventLog,
  getObdEventTitle,
  loadObdEventLog,
  saveObdEventLog,
} from './utils/obdEventLog';
import { evaluateObdMetricLevel, normalizeObdThresholds } from './utils/obdThresholds';
import { classifyFps, measureFps } from './utils/perf';
import { ACCENTS, FONTS, FONT_SCALE_PRESETS, loadPrefs, loadTrip, normalizeDock, savePrefs, saveTrip } from './utils/storage';
import {
  DEFAULT_CITY,
  WX_CACHE_KEY,
  fetchOpenMeteo,
  getCachedGpsCity,
  getCachedWeather,
  getDrivingWeatherStatus,
  getTireInfo,
  getWeatherDayNightInfo,
  getWeatherView,
  getWeatherWarnings,
  resolveCityFromCoords,
} from './utils/weather';

interface WarmupState {
  mode: 'idle' | 'warm' | 'done';
  tempC: number | null;
  doneAt: number;
  offAt: number;
  armed: boolean;
}

interface NetworkInformationLike extends EventTarget {
  type?: string;
  effectiveType?: string;
}

function getWebConnection(): NetworkInformationLike | null {
  if (typeof navigator === 'undefined') return null;
  const nav = navigator as Navigator & {
    connection?: NetworkInformationLike;
    mozConnection?: NetworkInformationLike;
    webkitConnection?: NetworkInformationLike;
  };
  return nav.connection || nav.mozConnection || nav.webkitConnection || null;
}

export default function App() {
  const [prefs, setPrefs] = useState<Prefs>(() => loadPrefs());
  const [now, setNow] = useState<Date>(() => new Date());
  const [sysDark, setSysDark] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.matchMedia('(prefers-color-scheme: dark)').matches : true
  );
  const [wx, setWx] = useState<WeatherData | null>(() => getCachedWeather(prefs.wc || prefs.wa || DEFAULT_CITY));
  const [wxFailed, setWxFailed] = useState(false);

  const [gpsPos, setGpsPos] = useState<{
    lat: number;
    lon: number;
    heading: number | null;
    live: boolean;
    speedKmh: number;
    ts: number;
  } | null>(null);
  const [sensorHeading, setSensorHeading] = useState<number | null>(null);

  const [obdTick, setObdTick] = useState(0);
  const [obdEventLog, setObdEventLog] = useState<ObdEventLogEntry[]>(() => loadObdEventLog());
  const obdEventLogRef = useRef<ObdEventLogEntry[]>(obdEventLog);
  obdEventLogRef.current = obdEventLog;
  const activeObdEpisodesRef = useRef<
    Partial<
      Record<
        ObdThresholdKey,
        {
          id: string;
          startedAt: number;
          triggerValue: number;
          peakValue: number;
          severity: 'warn' | 'bad';
          direction: 'high' | 'low' | 'abs';
          lastCommittedSec: number;
        }
      >
    >
  >({});
  const [trip, setTrip] = useState<TripState>(() => loadTrip());
  const [warmup, setWarmup] = useState<WarmupState>({
    mode: 'idle',
    tempC: null,
    doneAt: 0,
    offAt: 0,
    armed: false,
  });

  const [drivingOn, setDrivingOn] = useState(false);
  const [drivingTest, setDrivingTest] = useState(false);
  const [passengerSuppress, setPassengerSuppress] = useState(false);

  const [telemetryOpen, setTelemetryOpen] = useState(false);
  const [telemetryTab, setTelemetryTab] = useState<'live' | 'dtc' | 'custom' | 'log'>('live');
  const [tpmsOpen, setTpmsOpen] = useState(false);
  const [pdfReportOpen, setPdfReportOpen] = useState(false);
  const [roadTripOpen, setRoadTripOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsCat, setSettingsCat] = useState<SettingsCategory>('view');
  const [appsOpen, setAppsOpen] = useState(false);
  const [androidApps, setAndroidApps] = useState<AndroidAppInfo[]>(() => getInstalledAndroidApps());
  const [activeDialog, setActiveDialog] = useState<ActiveDialogKind>(null);
  const [androidStatus, setAndroidStatus] = useState<AndroidDeviceStatus | null>(() => getAndroidDeviceStatus());
  const [gmpQuotaExceeded, setGmpQuotaExceeded] = useState(false);
  const [mapExpanded, setMapExpanded] = useState(false);
  const [musicExpanded, setMusicExpanded] = useState(false);

  const [toast, setToast] = useState<{
    id: number;
    msg: string;
    sub?: string;
    lines?: { label?: string; text: string }[];
    sev: 'bad' | 'warn' | 'ok' | 'info';
    ic?: string;
    targetAlert?: AlertItem;
    target?: 'alerts' | 'telemetry' | 'wx';
  } | null>(null);
  const [blockBanner, setBlockBanner] = useState<BlockBannerItem | null>(null);
  const blockBannerTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const blockBannerIdRef = useRef(0);
  const prevRoadSigRef = useRef<string | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const toastIdRef = useRef(0);
  const briefingTimersRef = useRef<ReturnType<typeof setTimeout>[]>([]);
  const briefingActiveRef = useRef(true);
  const seenAlertKeysRef = useRef<Set<string>>(new Set());
  const alertToastsReadyRef = useRef(false);
  const [alertToastsReady, setAlertToastsReady] = useState(false);
  const [isLandscapeDock, setIsLandscapeDock] = useState<boolean>(() =>
    typeof window !== 'undefined'
      ? window.matchMedia('(min-width: 1024px), (orientation: landscape) and (min-width: 600px)').matches
      : true
  );

  const [online, setOnline] = useState<boolean>(() => (typeof navigator !== 'undefined' ? navigator.onLine : true));
  const [webNetInfo, setWebNetInfo] = useState<{ type?: string; effectiveType?: string } | null>(() => {
    const conn = getWebConnection();
    return conn ? { type: conn.type, effectiveType: conn.effectiveType } : null;
  });
  const [webBtAvailable, setWebBtAvailable] = useState<boolean>(false);
  const [autoLowFps, setAutoLowFps] = useState<boolean>(() =>
    prefs.lastFps != null ? classifyFps(prefs.lastFps).low : false
  );

  const prefsRef = useRef(prefs);
  prefsRef.current = prefs;
  const telemetryOpenRef = useRef(telemetryOpen);
  telemetryOpenRef.current = telemetryOpen;
  const tpmsOpenRef = useRef(tpmsOpen);
  tpmsOpenRef.current = tpmsOpen;
  const drivingActiveRef = useRef(drivingOn || drivingTest);
  drivingActiveRef.current = drivingOn || drivingTest;

  const drvHighSince = useRef<number>(0);
  const drvLowSince = useRef<number>(0);
  const tripSaveTick = useRef(0);

  const audio = useCarAudio({
    interceptSystemMedia: prefs.music?.interceptSystemMedia !== false,
  });
  const wakeLock = useWakeLock(prefs.wakeLock);

  const cancelStartupBriefing = useCallback(() => {
    if (briefingTimersRef.current.length > 0) {
      briefingTimersRef.current.forEach((t) => clearTimeout(t));
      briefingTimersRef.current = [];
    }
    briefingActiveRef.current = false;
  }, []);

  const showBlockBanner = useCallback(
    (
      item: Omit<BlockBannerItem, 'id'>,
      opts?: {
        durationMs?: number;
        isBriefing?: boolean;
      }
    ) => {
      if (!opts?.isBriefing) {
        cancelStartupBriefing();
        if (!alertToastsReadyRef.current) {
          alertToastsReadyRef.current = true;
          setAlertToastsReady(true);
        }
      }
      const id = ++blockBannerIdRef.current;
      setBlockBanner({ ...item, id });
      if (blockBannerTimer.current) clearTimeout(blockBannerTimer.current);
      blockBannerTimer.current = setTimeout(() => {
        setBlockBanner((cur) => (cur?.id === id ? null : cur));
      }, opts?.durationMs ?? (item.sev === 'bad' || item.sev === 'warn' ? 6000 : 5000));
    },
    [cancelStartupBriefing]
  );

  const showToast = useCallback(
    (
      msg: string,
      opts?: {
        sev?: 'bad' | 'warn' | 'ok' | 'info';
        ic?: string;
        sub?: string;
        lines?: { label?: string; text: string }[];
        durationMs?: number;
        targetAlert?: AlertItem;
        target?: 'alerts' | 'telemetry' | 'wx';
        isBriefing?: boolean;
      }
    ) => {
      if (!opts?.isBriefing) {
        cancelStartupBriefing();
        if (!alertToastsReadyRef.current) {
          alertToastsReadyRef.current = true;
          setAlertToastsReady(true);
        }
      }
      const sev = opts?.sev || 'info';
      const id = ++toastIdRef.current;
      setToast({
        id,
        msg,
        sub: opts?.sub,
        lines: opts?.lines,
        sev,
        ic: opts?.ic,
        targetAlert: opts?.targetAlert,
        target: opts?.target,
      });
      if (toastTimer.current) clearTimeout(toastTimer.current);
      toastTimer.current = setTimeout(() => {
        setToast((cur) => (cur?.id === id ? null : cur));
      }, opts?.durationMs ?? (sev === 'bad' || sev === 'warn' ? 4200 : 3000));
    },
    [cancelStartupBriefing]
  );

  const updatePrefs = useCallback((updater: (prev: Prefs) => Prefs) => {
    setPrefs((prev) => {
      const next = updater(prev);
      savePrefs(next);
      return next;
    });
  }, []);

  // Update app-level clock only on minute boundaries (StatusBarClock handles 1s display locally)
  useEffect(() => {
    let timerId: ReturnType<typeof setTimeout> | null = null;
    const scheduleMinute = () => {
      const d = new Date();
      setNow(d);
      const msToNextMin = (60 - d.getSeconds()) * 1000 - d.getMilliseconds() + 50;
      timerId = setTimeout(scheduleMinute, Math.max(1000, msToNextMin));
    };
    const d0 = new Date();
    const firstDelay = (60 - d0.getSeconds()) * 1000 - d0.getMilliseconds() + 50;
    timerId = setTimeout(scheduleMinute, Math.max(1000, firstDelay));
    const onVis = () => {
      if (document.visibilityState === 'visible') setNow(new Date());
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      if (timerId) clearTimeout(timerId);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, []);

  // Responsive layout listener for left-edge vertical dock in landscape
  useEffect(() => {
    const mq = window.matchMedia('(min-width: 1024px), (orientation: landscape) and (min-width: 600px)');
    const sync = () => setIsLandscapeDock(mq.matches);
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, []);

  // System theme watcher
  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = (e: MediaQueryListEvent) => setSysDark(e.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  const weatherDayNight = useMemo(() => getWeatherDayNightInfo(wx, now.getTime()), [wx, now]);
  const resolvedTheme: 'dark' | 'light' =
    prefs.theme === 'auto'
      ? weatherDayNight
        ? weatherDayNight.isDay
          ? 'light'
          : 'dark'
        : sysDark
        ? 'dark'
        : 'light'
      : prefs.theme;

  const effectiveEffectsOff =
    prefs.effects === 'off' || (prefs.effects !== 'on' && autoLowFps);

  // Apply theme, accent, font size, font family CSS vars & performance effects flag
  useEffect(() => {
    const root = document.documentElement;
    root.dataset.theme = resolvedTheme;
    root.dataset.effects = effectiveEffectsOff ? 'off' : 'on';
    root.classList.toggle('dark', resolvedTheme === 'dark');
    const accentHex = ACCENTS[prefs.acc]?.[1] || ACCENTS[0][1];
    root.style.setProperty('--blue', accentHex);
    root.style.setProperty('--onb', hexLuminance(accentHex) > 0.28 ? '#141720' : '#ffffff');
    root.style.setProperty('--fs', String(FONT_SCALE_PRESETS[prefs.fs]?.scale ?? 1));
    const ff = FONTS[prefs.ff] || FONTS.oswald;
    root.style.setProperty('--ff', `'${ff}', 'DM Sans', system-ui, sans-serif`);
  }, [resolvedTheme, effectiveEffectsOff, prefs.acc, prefs.fs, prefs.ff]);

  const hasFullscreenModal =
    settingsOpen ||
    telemetryOpen ||
    appsOpen ||
    roadTripOpen ||
    tpmsOpen ||
    pdfReportOpen ||
    drivingOn ||
    drivingTest;

  useEffect(() => {
    document.documentElement.dataset.modalOpen = hasFullscreenModal ? 'true' : 'false';
  }, [hasFullscreenModal]);

  // Sync autoLowFps when user manually updates lastFps or switches back to auto
  useEffect(() => {
    if (prefs.lastFps != null) {
      setAutoLowFps(classifyFps(prefs.lastFps).low);
    }
  }, [prefs.lastFps]);

  // Background FPS benchmark on startup when Effects mode is "Авто"
  useEffect(() => {
    if (prefs.effects && prefs.effects !== 'auto') return;
    let cancelled = false;
    const timer = setTimeout(async () => {
      if (cancelled || document.visibilityState !== 'visible') return;
      const fps = await measureFps(1100);
      if (cancelled) return;
      const { low } = classifyFps(fps);
      setAutoLowFps(low);
      updatePrefs((p) => (p.lastFps === fps ? p : { ...p, lastFps: fps }));
      if (low && !briefingActiveRef.current) {
        showToast(`Низкий FPS (${fps} кадров/с) — эффекты упрощены`, { sev: 'info' });
      }
    }, 2800);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // OBD manager initialization & subscription
  useEffect(() => {
    const unsub = obdManager.subscribe(() => setObdTick((x) => x + 1));
    obdManager.init({
      onToast: showToast,
      onSaveObd: (obdInfo) => updatePrefs((p) => ({ ...p, obd: obdInfo })),
      onSpeedOdo: (_spd, odoKm) => {
        if (odoKm != null && odoKm > 0) {
          updatePrefs((p) => (Math.abs(p.m.odo - odoKm) > 0.5 ? { ...p, m: { ...p.m, odo: odoKm } } : p));
        }
      },
      getContext: () => ({
        telemetryOpen: telemetryOpenRef.current,
        tpmsModalOpen: tpmsOpenRef.current,
        activeWidget: prefsRef.current.wd.w,
        drivingOn: drivingActiveRef.current,
        customPids: prefsRef.current.customPids,
        savedObd: prefsRef.current.obd,
        tempUnit: prefsRef.current.wu,
        tpmsConfig: prefsRef.current.tpms,
        thresholds: prefsRef.current.obdThresholds,
        obdAlertsOn: prefsRef.current.obdAlertsOn !== false,
      }),
    });
    const onVis = () => obdManager.onVisibilityChange();
    document.addEventListener('visibilitychange', onVis);
    return () => {
      unsub();
      obdManager.destroy();
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [showToast, updatePrefs]);

  // Geolocation watcher with Kalman smoothing for incoming GPS speed & heading
  useEffect(() => {
    if (!('geolocation' in navigator)) return;
    const speedKalman = new ScalarKalmanFilter({
      processNoisePerSec: 18,
      measurementNoise: 8,
      initialCovariance: 16,
      resetGapSec: 10,
    });
    const headingKalman = new CircularKalmanFilter({
      processNoisePerSec: 36,
      measurementNoise: 20,
      initialCovariance: 36,
      resetGapSec: 10,
    });

    const watchId = navigator.geolocation.watchPosition(
      (pos) => {
        const nowMs = Date.now();
        const rawSpd = pos.coords.speed != null && Number.isFinite(pos.coords.speed) ? pos.coords.speed * 3.6 : 0;
        const measuredSpd = rawSpd < 2 ? 0 : rawSpd;
        const filteredSpd = speedKalman.update(measuredSpd, nowMs, rawSpd < 2 ? 4 : 8);
        const spdKmh = measuredSpd === 0 && filteredSpd < 0.6 ? 0 : Math.max(0, filteredSpd);
        if (spdKmh === 0) speedKalman.reset(0);

        let smoothGpsHeading: number | null = null;
        if (pos.coords.heading != null && Number.isFinite(pos.coords.heading)) {
          // GPS heading fluctuates heavily at very low speeds; raise R when nearly stationary
          const headingNoise = measuredSpd < 4 ? 64 : 20;
          smoothGpsHeading = headingKalman.update(pos.coords.heading, nowMs, headingNoise);
        } else {
          headingKalman.reset();
        }

        setGpsPos((prev) => {
          const lat = pos.coords.latitude;
          const lon = pos.coords.longitude;
          if (
            prev &&
            prev.live &&
            prev.speedKmh === 0 &&
            spdKmh === 0 &&
            Math.abs(prev.lat - lat) < 0.000018 &&
            Math.abs(prev.lon - lon) < 0.000018 &&
            (smoothGpsHeading == null ||
              prev.heading == null ||
              Math.abs(shortestAngleDiffDeg(prev.heading, smoothGpsHeading)) < 1.5) &&
            nowMs - prev.ts < 3000
          ) {
            return prev;
          }
          return {
            lat,
            lon,
            heading: smoothGpsHeading,
            live: true,
            speedKmh: spdKmh,
            ts: nowMs,
          };
        });
      },
      () => {
        speedKalman.reset();
        headingKalman.reset();
        setGpsPos((prev) => (prev ? { ...prev, live: false } : null));
      },
      { enableHighAccuracy: true, maximumAge: 3000, timeout: 10000 }
    );
    return () => navigator.geolocation.clearWatch(watchId);
  }, []);

  // Decay stale GPS speed to 0 after 4.1s without re-rendering App every second
  useEffect(() => {
    if (!gpsPos || gpsPos.speedKmh <= 0) return;
    const elapsed = Date.now() - gpsPos.ts;
    const waitMs = Math.max(50, 4100 - elapsed);
    const id = setTimeout(() => {
      setGpsPos((prev) => (prev && Date.now() - prev.ts > 4000 && prev.speedKmh > 0 ? { ...prev, speedKmh: 0 } : prev));
    }, waitMs);
    return () => clearTimeout(id);
  }, [gpsPos]);

  const gpsHeadingActiveRef = useRef(false);
  gpsHeadingActiveRef.current = gpsPos?.heading != null;

  // Device compass heading fallback for stationary compass widget (throttled for mobile 60-100Hz sensors)
  useEffect(() => {
    const sensorKalman = new CircularKalmanFilter({
      processNoisePerSec: 28,
      measurementNoise: 32,
      initialCovariance: 40,
      resetGapSec: 8,
    });
    let lastEmitted: number | null = null;
    let lastEmitTs = 0;

    const onOrient = (e: DeviceOrientationEvent) => {
      if (gpsHeadingActiveRef.current) return;
      const nowMs = Date.now();
      if (nowMs - lastEmitTs < 200) return;
      const webkitHdg = (e as DeviceOrientationEvent & { webkitCompassHeading?: number }).webkitCompassHeading;
      let rawDeg: number | null = null;
      if (typeof webkitHdg === 'number' && Number.isFinite(webkitHdg)) {
        rawDeg = webkitHdg;
      } else if (typeof e.alpha === 'number' && Number.isFinite(e.alpha)) {
        rawDeg = (360 - e.alpha) % 360;
      }
      if (rawDeg === null) return;

      const filtered = sensorKalman.update(rawDeg, nowMs);
      if (lastEmitted === null || Math.abs(shortestAngleDiffDeg(lastEmitted, filtered)) >= 1.0) {
        lastEmitted = filtered;
        lastEmitTs = nowMs;
        setSensorHeading(filtered);
      }
    };
    window.addEventListener('deviceorientation', onOrient);
    return () => window.removeEventListener('deviceorientation', onOrient);
  }, []);

  // Online / Offline, Web NetworkInformation/Bluetooth, Android device status & GMP quota listeners
  useEffect(() => {
    let lastStatusJson = '';
    const refreshAndroidStatus = () => {
      const st = getAndroidDeviceStatus();
      if (!st) return;
      const serialized = JSON.stringify(st);
      if (serialized === lastStatusJson) return;
      lastStatusJson = serialized;
      setAndroidStatus(st);
    };
    const updateWebNet = () => {
      const conn = getWebConnection();
      setWebNetInfo(conn ? { type: conn.type, effectiveType: conn.effectiveType } : null);
    };
    const refreshWebBt = () => {
      const nav = navigator as Navigator & {
        bluetooth?: { getAvailability?: () => Promise<boolean> };
      };
      if (nav.bluetooth?.getAvailability) {
        nav.bluetooth
          .getAvailability()
          .then((avail) => setWebBtAvailable(Boolean(avail)))
          .catch(() => {
            // ignore
          });
      }
    };
    const onOn = () => {
      setOnline(true);
      updateWebNet();
      refreshAndroidStatus();
    };
    const onOff = () => {
      setOnline(false);
      updateWebNet();
      refreshAndroidStatus();
    };
    const onGmpQuota = () => setGmpQuotaExceeded(true);
    const onFocus = () => {
      refreshAndroidStatus();
      refreshWebBt();
    };
    const onVis = () => {
      if (document.visibilityState === 'visible') {
        refreshAndroidStatus();
        refreshWebBt();
        setAndroidApps(getInstalledAndroidApps());
      }
    };

    refreshAndroidStatus();
    updateWebNet();
    refreshWebBt();

    const webConn = getWebConnection();
    webConn?.addEventListener?.('change', updateWebNet);
    window.addEventListener('online', onOn);
    window.addEventListener('offline', onOff);
    window.addEventListener('gmp-quota-exceeded', onGmpQuota);
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onVis);
    const statusTimer = isAndroidApk()
      ? setInterval(() => {
          if (document.visibilityState === 'visible') refreshAndroidStatus();
        }, 2000)
      : null;
    return () => {
      webConn?.removeEventListener?.('change', updateWebNet);
      window.removeEventListener('online', onOn);
      window.removeEventListener('offline', onOff);
      window.removeEventListener('gmp-quota-exceeded', onGmpQuota);
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onVis);
      if (statusTimer) clearInterval(statusTimer);
    };
  }, []);

  // Global Escape key handler for overlays
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (pdfReportOpen) setPdfReportOpen(false);
      else if (activeDialog) setActiveDialog(null);
      else if (tpmsOpen) setTpmsOpen(false);
      else if (telemetryOpen) setTelemetryOpen(false);
      else if (appsOpen) setAppsOpen(false);
      else if (settingsOpen) setSettingsOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [pdfReportOpen, activeDialog, tpmsOpen, telemetryOpen, appsOpen, settingsOpen]);

  // Weather loading & refresh
  const gpsWeatherLat = gpsPos?.live ? Math.round(gpsPos.lat * 20) / 20 : null;
  const gpsWeatherLon = gpsPos?.live ? Math.round(gpsPos.lon * 20) / 20 : null;
  const [gpsCity, setGpsCity] = useState<CityCoord | null>(() =>
    gpsWeatherLat !== null && gpsWeatherLon !== null ? getCachedGpsCity(gpsWeatherLat, gpsWeatherLon) : null
  );

  useEffect(() => {
    if (gpsWeatherLat === null || gpsWeatherLon === null) return;
    const cached = getCachedGpsCity(gpsWeatherLat, gpsWeatherLon);
    if (cached) {
      setGpsCity(cached);
      return;
    }
    let cancelled = false;
    resolveCityFromCoords(gpsWeatherLat, gpsWeatherLon).then((resolved) => {
      if (cancelled || !resolved) return;
      setGpsCity(resolved);
      setWx((prev) => {
        if (!prev || Math.abs(prev.la - resolved.la) >= 0.08 || Math.abs(prev.lo - resolved.lo) >= 0.08) return prev;
        if (prev.city === resolved.n) return prev;
        const next = { ...prev, city: resolved.n };
        try {
          localStorage.setItem(WX_CACHE_KEY, JSON.stringify(next));
        } catch {
          // ignore
        }
        return next;
      });
    });
    return () => {
      cancelled = true;
    };
  }, [gpsWeatherLat, gpsWeatherLon]);

  const activeCity = useMemo(() => {
    if (prefs.wc) return prefs.wc;
    if (gpsWeatherLat !== null && gpsWeatherLon !== null) {
      if (
        gpsCity &&
        Math.abs(gpsCity.la - gpsWeatherLat) < 0.08 &&
        Math.abs(gpsCity.lo - gpsWeatherLon) < 0.08
      ) {
        return { ...gpsCity, la: gpsWeatherLat, lo: gpsWeatherLon };
      }
      return { n: 'По GPS', la: gpsWeatherLat, lo: gpsWeatherLon };
    }
    return prefs.wa || DEFAULT_CITY;
  }, [prefs.wc, prefs.wa, gpsWeatherLat, gpsWeatherLon, gpsCity]);

  const activeCityRef = useRef(activeCity);
  activeCityRef.current = activeCity;

  const refreshWeather = useCallback(
    async (silent = false) => {
      if (!prefs.wxOn) return;
      try {
        const target = activeCityRef.current;
        const data = await fetchOpenMeteo(target);
        const latestName = activeCityRef.current.n;
        const finalData =
          latestName && latestName !== data.city && Math.abs(activeCityRef.current.la - data.la) < 0.08 && Math.abs(activeCityRef.current.lo - data.lo) < 0.08
            ? { ...data, city: latestName }
            : data;
        setWx(finalData);
        setWxFailed(false);
        try {
          localStorage.setItem(WX_CACHE_KEY, JSON.stringify(finalData));
        } catch {
          // ignore
        }
        if (!silent) showToast('Погода обновлена', { sev: 'ok', ic: 'check' });
      } catch {
        setWxFailed(true);
        if (!silent) showToast('Не удалось обновить погоду', { sev: 'warn' });
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [activeCity.la, activeCity.lo, prefs.wxOn, showToast]
  );

  useEffect(() => {
    if (!prefs.wxOn) return;
    refreshWeather(true);
    const id = setInterval(() => refreshWeather(true), 25 * 60 * 1000);
    return () => clearInterval(id);
  }, [refreshWeather, prefs.wxOn]);

  // Effective Speed (OBD priority, else GPS with 4s decay)
  const obd = obdManager.state;
  const speedKmh = useMemo(() => {
    if (obdManager.isSpeedLive() && obd.v.spd != null) return Math.max(0, obd.v.spd);
    if (gpsPos && Date.now() - gpsPos.ts <= 4000) return Math.max(0, gpsPos.speedKmh);
    return 0;
  }, [obd.v.spd, gpsPos]);

  const tripInputsRef = useRef({ speedKmh: 0, rpm: obd.v.rpm, maf: obd.v.maf, obdOdo: obd.obdOdo });
  tripInputsRef.current = { speedKmh, rpm: obd.v.rpm, maf: obd.v.maf, obdOdo: obd.obdOdo };

  // Trip computer 1s accumulator + GPS odometer increment when OBD odometer absent
  useEffect(() => {
    const id = setInterval(() => {
      const { speedKmh: spd, rpm: rawRpm, maf: rawMaf, obdOdo } = tripInputsRef.current;
      const dtKm = spd / 3600;
      const rpm = obdManager.isFresh('rpm') ? (rawRpm ?? 0) : 0;
      const maf = obdManager.isFresh('maf') ? (rawMaf ?? null) : null;
      // Stoichiometric gasoline fuel flow approx: (MAF g/s / 14.7) / 740 g/L
      const fuelSecL = maf != null ? maf / (14.7 * 740) : spd > 3 ? (dtKm * 8.5) / 100 : rpm >= 300 ? 0.00025 : 0;
      const movingOrRunning = spd >= 2 || rpm >= 300;
      if (dtKm === 0 && !movingOrRunning && fuelSecL === 0) return;

      setTrip((prev) => {
        const next: TripState = {
          ...prev,
          distanceKm: prev.distanceKm + dtKm,
          durationSec: movingOrRunning ? prev.durationSec + 1 : prev.durationSec,
          idleSec: spd < 2 && rpm >= 300 ? prev.idleSec + 1 : prev.idleSec,
          maxSpeed: Math.max(prev.maxSpeed, spd),
          fuelUsedL: prev.fuelUsedL + fuelSecL,
        };
        tripSaveTick.current++;
        if (tripSaveTick.current >= 15) {
          tripSaveTick.current = 0;
          saveTrip(next);
        }
        return next;
      });

      if (dtKm > 0 && !obdOdo) {
        updatePrefs((p) => ({ ...p, m: { ...p.m, odo: p.m.odo + dtKm } }));
      }
    }, 1000);
    return () => clearInterval(id);
  }, [updatePrefs]);

  // Engine Warm-up State Machine
  useEffect(() => {
    const freshTmp = obdManager.isFresh('tmp') ? (obd.v.tmp as number) : null;
    const tNow = Date.now();
    const T_READY = 80;
    const T_COLD = 70;
    const HOLD_MS = 15000;
    const STOP_MS = 8000;

    setWarmup((prev) => {
      if (freshTmp == null) {
        if (prev.mode === 'idle') return prev;
        const offAt = prev.offAt || tNow;
        if (tNow - offAt >= STOP_MS) return { mode: 'idle', tempC: null, doneAt: 0, offAt: 0, armed: false };
        return { ...prev, offAt };
      }

      if (freshTmp < T_COLD) {
        return { mode: 'warm', tempC: freshTmp, doneAt: 0, offAt: 0, armed: true };
      }
      if (freshTmp < T_READY && prev.armed) {
        return { ...prev, mode: 'warm', tempC: freshTmp, offAt: 0 };
      }
      if (freshTmp >= T_READY && prev.armed) {
        const doneAt = prev.mode === 'done' && prev.doneAt ? prev.doneAt : tNow;
        if (tNow - doneAt >= HOLD_MS) {
          return { mode: 'idle', tempC: freshTmp, doneAt: 0, offAt: 0, armed: false };
        }
        return { mode: 'done', tempC: freshTmp, doneAt, offAt: 0, armed: true };
      }
      if (prev.tempC === freshTmp && prev.offAt === 0) return prev;
      return { ...prev, tempC: freshTmp, offAt: 0 };
    });
  }, [obd.v.tmp, obd.ts.tmp]);

  // Auto-clear passenger unlock suppression after 60s so driving mode can re-arm on long drives
  useEffect(() => {
    if (!passengerSuppress) return;
    const id = setTimeout(() => {
      setPassengerSuppress(false);
    }, 60_000);
    return () => clearTimeout(id);
  }, [passengerSuppress]);

  // Automatic Driving Mode trigger with timer-backed hysteresis
  useEffect(() => {
    if (!prefs.drv) {
      setDrivingOn(false);
      setPassengerSuppress(false);
      drvHighSince.current = 0;
      drvLowSince.current = 0;
      return;
    }
    const t = Date.now();
    if (speedKmh >= prefs.drvT) {
      drvLowSince.current = 0;
      if (!drvHighSince.current) drvHighSince.current = t;
      if (!passengerSuppress && !drivingOn) {
        const remaining = Math.max(0, 2000 - (t - drvHighSince.current));
        const timer = setTimeout(() => {
          setSettingsOpen(false);
          setTelemetryOpen(false);
          setAppsOpen(false);
          setRoadTripOpen(false);
          setTpmsOpen(false);
          setPdfReportOpen(false);
          setActiveDialog(null);
          setDrivingOn(true);
        }, remaining);
        return () => clearTimeout(timer);
      }
    } else if (speedKmh < 5) {
      drvHighSince.current = 0;
      if (drivingOn || passengerSuppress) {
        if (!drvLowSince.current) drvLowSince.current = t;
        const remaining = Math.max(0, 3000 - (t - drvLowSince.current));
        const timer = setTimeout(() => {
          setDrivingOn(false);
          setPassengerSuppress(false);
        }, remaining);
        return () => clearTimeout(timer);
      } else {
        drvLowSince.current = 0;
      }
    } else {
      drvHighSince.current = 0;
      drvLowSince.current = 0;
    }
  }, [speedKmh, prefs.drv, prefs.drvT, passengerSuppress, drivingOn]);

  // Combined alerts list
  const alerts: AlertItem[] = useMemo(() => {
    const out: AlertItem[] = [];
    if (wx) {
      const v = getWeatherView(wx);
      out.push(...getWeatherWarnings(v.cur, v.soon));
    }
    const oilLeft = Math.max(0, Math.round(prefs.m.oilAt + prefs.m.oi - prefs.m.odo));
    const svcLeft = Math.max(0, Math.round(prefs.m.toAt + prefs.m.si - prefs.m.odo));
    if (oilLeft === 0) {
      out.push({ sev: 'bad', ic: 'oil', t: 'Пора менять масло', s: 'Интервал замены масла истёк', src: 'sv', k: 'oil' });
    } else if (oilLeft < 1000) {
      out.push({ sev: 'warn', ic: 'oil', t: 'Скоро замена масла', s: `Осталось ${oilLeft} км`, src: 'sv', k: 'oil' });
    }
    if (svcLeft === 0) {
      out.push({ sev: 'bad', ic: 'wrench', t: 'Пора на плановое ТО', s: 'Плановый интервал обслуживания истёк', src: 'sv', k: 'svc' });
    } else if (svcLeft < 1000) {
      out.push({ sev: 'warn', ic: 'wrench', t: 'Скоро плановое ТО', s: `Осталось ${svcLeft} км`, src: 'sv', k: 'svc' });
    }
    const tire = getTireInfo(prefs.m, wx, prefs.wu);
    if (tire.lvl !== 'ok') {
      out.push({ sev: tire.lvl, ic: 'tire', t: tire.short || 'Сезонная смена шин', s: tire.hint, src: 'tr' });
    }
    for (const item of prefs.m.customItems || []) {
      const ev = evaluateCustomMaintenanceItem(item, prefs.m.odo);
      if (ev.sev === 'bad') {
        out.push({
          sev: 'bad',
          ic: 'wrench',
          t: `${item.title}: пора!`,
          s: ev.subtitle,
          src: 'sv',
          k: `custom:${item.id}`,
        });
      } else if (ev.sev === 'warn') {
        out.push({
          sev: 'warn',
          ic: 'wrench',
          t: `Скоро: ${item.title}`,
          s: `Осталось ${ev.dueText}`,
          src: 'sv',
          k: `custom:${item.id}`,
        });
      }
    }
    out.push(...obdManager.getAlerts(prefs.wu, prefs.obdThresholds, prefs.obdAlertsOn !== false));
    const prio = { bad: 0, warn: 1, info: 2, ok: 3 };
    return out.sort((a, b) => prio[a.sev] - prio[b.sev]);
  }, [
    wx,
    prefs.m,
    prefs.wu,
    prefs.obdAlertsOn,
    prefs.obdThresholds,
    obd.v.tmp,
    obd.v.volt,
    obd.v.rpm,
    obd.v.load,
    obd.v.iat,
    obd.v.fuel,
    obd.v.oil,
    obd.v.stft,
    obd.v.ltft,
    obd.v.oilp,
    obd.mil,
    obd.tx,
  ]);

  // Record OBD deviation events when master alert toggle is active (strictly capped at 3 latest reports)
  useEffect(() => {
    const alertsOn = prefs.obdAlertsOn !== false;
    const obdActive = obd.tx || obd.demo;
    const nowMs = Date.now();

    if (!alertsOn || !obdActive) {
      const activeKeys = Object.keys(activeObdEpisodesRef.current) as ObdThresholdKey[];
      if (activeKeys.length > 0) {
        const finalized = obdEventLogRef.current.map((entry) => {
          const ep = activeObdEpisodesRef.current[entry.metricKey];
          if (ep && ep.id === entry.id) {
            const durationSec = Math.max(1, Math.round((nowMs - ep.startedAt) / 1000));
            return { ...entry, endedAt: nowMs, durationSec, active: false };
          }
          return entry.active ? { ...entry, active: false } : entry;
        });
        activeObdEpisodesRef.current = {};
        obdEventLogRef.current = finalized;
        setObdEventLog(finalized);
        saveObdEventLog(finalized);
      }
      return;
    }

    const th = normalizeObdThresholds(prefs.obdThresholds);
    let nextLog = obdEventLogRef.current.slice(0, MAX_OBD_EVENT_REPORTS);
    let logChanged = false;

    for (const key of Object.keys(OBD_THRESHOLD_TO_PID) as ObdThresholdKey[]) {
      const pidKey = OBD_THRESHOLD_TO_PID[key];
      const fresh = obdManager.isFresh(pidKey);
      const val = fresh ? obd.v[pidKey] : null;
      const activeEp = activeObdEpisodesRef.current[key];

      if (val === null || val === undefined || !Number.isFinite(val)) {
        continue;
      }

      const lvl = evaluateObdMetricLevel(key, val, th, true);

      if (lvl !== 'ok') {
        const direction: 'high' | 'low' | 'abs' =
          key === 'fuel'
            ? 'low'
            : key === 'voltage' && val <= th.voltage.lowWarn
            ? 'low'
            : key === 'stft' || key === 'ltft'
            ? 'abs'
            : 'high';

        if (!activeEp) {
          const id = `${key}_${nowMs}`;
          activeObdEpisodesRef.current[key] = {
            id,
            startedAt: nowMs,
            triggerValue: val,
            peakValue: val,
            severity: lvl,
            direction,
            lastCommittedSec: 1,
          };
          const newEntry: ObdEventLogEntry = {
            id,
            metricKey: key,
            startedAt: nowMs,
            endedAt: nowMs,
            durationSec: 1,
            triggerValue: val,
            peakValue: val,
            severity: lvl,
            direction,
            eventLabel: getObdEventTitle(key, lvl, direction),
            active: true,
          };
          nextLog = [newEntry, ...nextLog.filter((item) => item.id !== id)].slice(0, MAX_OBD_EVENT_REPORTS);
          logChanged = true;
        } else {
          const nextPeak =
            direction === 'low'
              ? Math.min(activeEp.peakValue, val)
              : direction === 'abs'
              ? Math.abs(val) > Math.abs(activeEp.peakValue)
                ? val
                : activeEp.peakValue
              : Math.max(activeEp.peakValue, val);
          const nextSeverity: 'warn' | 'bad' =
            activeEp.severity === 'bad' || lvl === 'bad' ? 'bad' : 'warn';
          const durationSec = Math.max(1, Math.round((nowMs - activeEp.startedAt) / 1000));

          if (
            nextPeak !== activeEp.peakValue ||
            nextSeverity !== activeEp.severity ||
            durationSec !== activeEp.lastCommittedSec ||
            direction !== activeEp.direction
          ) {
            activeEp.peakValue = nextPeak;
            activeEp.severity = nextSeverity;
            activeEp.direction = direction;
            activeEp.lastCommittedSec = durationSec;

            nextLog = nextLog.map((item) =>
              item.id === activeEp.id
                ? {
                    ...item,
                    endedAt: nowMs,
                    durationSec,
                    peakValue: nextPeak,
                    severity: nextSeverity,
                    direction,
                    eventLabel: getObdEventTitle(key, nextSeverity, direction),
                    active: true,
                  }
                : item
            );
            logChanged = true;
          }
        }
      } else if (activeEp) {
        const durationSec = Math.max(1, Math.round((nowMs - activeEp.startedAt) / 1000));
        nextLog = nextLog.map((item) =>
          item.id === activeEp.id
            ? {
                ...item,
                endedAt: nowMs,
                durationSec,
                active: false,
              }
            : item
        );
        delete activeObdEpisodesRef.current[key];
        logChanged = true;
      }
    }

    if (logChanged) {
      const trimmed = nextLog.slice(0, MAX_OBD_EVENT_REPORTS);
      obdEventLogRef.current = trimmed;
      setObdEventLog(trimmed);
      saveObdEventLog(trimmed);
    }
  }, [obdTick, obd.tx, obd.demo, prefs.obdAlertsOn, prefs.obdThresholds, obd.v]);

  const handleClearObdEventLog = useCallback(() => {
    activeObdEpisodesRef.current = {};
    obdEventLogRef.current = [];
    setObdEventLog([]);
    clearObdEventLog();
    showToast('Журнал событий очищен', { sev: 'info' });
  }, [showToast]);

  const handleToggleTheme = (e: React.MouseEvent) => {
    const solarStatus = getWeatherDayNightInfo(wx, Date.now());
    const solarTheme: 'dark' | 'light' | null = solarStatus ? (solarStatus.isDay ? 'light' : 'dark') : null;
    const nextVisualTheme: 'dark' | 'light' = resolvedTheme === 'dark' ? 'light' : 'dark';
    const nextThemePref = solarTheme && solarTheme === nextVisualTheme ? 'auto' : nextVisualTheme;

    const applyThemePref = () => updatePrefs((p) => ({ ...p, theme: nextThemePref }));
    const docWithVt = document as Document & { startViewTransition?: (cb: () => void) => { finished: Promise<void> } };
    if (docWithVt.startViewTransition && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      const r = e.currentTarget.getBoundingClientRect();
      const x = r.left + r.width / 2;
      const y = r.top + r.height / 2;
      const maxR = Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y));
      document.documentElement.classList.add('vt');
      const vt = docWithVt.startViewTransition(applyThemePref);
      vt.finished.finally(() => document.documentElement.classList.remove('vt'));
      document.documentElement.animate(
        { clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${maxR}px at ${x}px ${y}px)`] },
        { duration: 420, easing: 'ease-out', pseudoElement: '::view-transition-new(root)' }
      );
    } else {
      applyThemePref();
    }

    if (solarStatus && nextThemePref === 'auto') {
      const timeHint =
        nextVisualTheme === 'dark' && solarStatus.sunsetTs
          ? ` (после заката ${fmtTime(new Date(solarStatus.sunsetTs), prefs.tf)})`
          : nextVisualTheme === 'light' && solarStatus.sunriseTs
          ? ` (после рассвета ${fmtTime(new Date(solarStatus.sunriseTs), prefs.tf)})`
          : ' · по данным погоды';
      showToast(`${nextVisualTheme === 'dark' ? 'Ночной режим' : 'Дневной режим'}${timeHint}`, { sev: 'info' });
    } else {
      showToast(nextVisualTheme === 'dark' ? 'Ночной режим включён' : 'Дневной режим включён', { sev: 'info' });
    }
  };

  const refreshAndroidAppsList = useCallback(() => {
    setAndroidApps(getInstalledAndroidApps());
  }, []);

  const settingsGpsCoords = useMemo(
    () => (gpsPos ? { lat: gpsPos.lat, lon: gpsPos.lon } : null),
    [gpsPos?.lat, gpsPos?.lon]
  );

  const handleCloseSettings = useCallback(() => {
    setSettingsOpen(false);
  }, []);

  const handleRefreshWeatherManual = useCallback(() => {
    refreshWeather(false);
  }, [refreshWeather]);

  const handleStartDrivingTest = useCallback(() => {
    setDrivingTest(true);
  }, []);

  const handleGrantMediaAccess = useCallback(() => {
    const res = openExternalMediaListenerSettingsDetailed();
    if (!res.opened) {
      audio.grantMediaAccess();
      showToast('Перехват системного аудио доступен в Android APK', { sev: 'info' });
      return;
    }
    if (res.usedFallback) {
      showToast(
        'В текущей сборке APK нет прямого перехода: откройте Настройки → Особые разрешения → Доступ к уведомлениям',
        { sev: 'warn' }
      );
      return;
    }
    showToast('Включите AutoDash в «Особые разрешения → Доступ к уведомлениям»', { sev: 'info' });
  }, [audio.grantMediaAccess, showToast]);

  const handleRunApp = (id: AppId) => {
    if (id === ('home' as unknown as AppId)) return;
    if (id.startsWith('pkg:')) {
      const pkg = id.slice(4);
      if (!launchAndroidApp(pkg)) {
        showToast('Запуск сторонних APK доступен в Android-оболочке', { sev: 'info' });
      }
      return;
    }
    switch (id as BuiltinAppId) {
      case 'apps':
        setSettingsOpen(false);
        setTelemetryOpen(false);
        refreshAndroidAppsList();
        setAppsOpen(true);
        break;
      case 'tel':
        setAppsOpen(false);
        setTelemetryTab('live');
        setTelemetryOpen(true);
        break;
      case 'set':
        setAppsOpen(false);
        setSettingsCat('view');
        setSettingsOpen(true);
        break;
      case 'wx':
        setActiveDialog('wx');
        break;
      case 'trip':
        setActiveDialog('trip');
        break;
      case 'roadtrip':
        setAppsOpen(false);
        setSettingsOpen(false);
        setActiveDialog(null);
        setRoadTripOpen(true);
        break;
      case 'media': {
        setAppsOpen(false);
        setSettingsOpen(false);
        const res = launchQuickMusicApp(prefs.music);
        if (!res.handled || res.useBuiltin) {
          audio.toggle();
          break;
        }
        if (!res.ok && res.needSetup) {
          setSettingsCat('media');
          setSettingsOpen(true);
        }
        if (res.message) {
          showToast(res.message, { sev: res.ok ? 'info' : 'warn' });
        }
        break;
      }
      case 'phone': {
        const a = document.createElement('a');
        a.href = 'tel:';
        a.click();
        break;
      }
      case 'map': {
        setAppsOpen(false);
        setSettingsOpen(false);
        const coords = gpsPos ? { lat: gpsPos.lat, lon: gpsPos.lon } : { lat: activeCity.la, lon: activeCity.lo };
        const res = launchQuickMapApp(prefs.map, coords);
        if (res.handled) {
          if (res.message) {
            showToast(res.message, { sev: res.ok ? 'info' : 'warn' });
          }
          break;
        }
        const el = document.querySelector('[aria-label="Карта"]');
        el?.scrollIntoView({ behavior: 'smooth' });
        showToast('Карта активна', { sev: 'info' });
        break;
      }
    }
  };

  const fuelPct = obdManager.isFresh('fuel') ? (obd.v.fuel as number) : null;
  const coolantC = obdManager.isFresh('tmp') ? (obd.v.tmp as number) : null;
  const voltage = obdManager.isFresh('volt') ? (obd.v.volt as number) : null;
  const obdStatusMetrics = {
    fuel: fuelPct,
    coolant: coolantC,
    voltage,
    rpm: obdManager.isFresh('rpm') ? (obd.v.rpm as number) : null,
    speed: obdManager.isFresh('spd') ? (obd.v.spd as number) : null,
    oilTemp: obdManager.isFresh('oil') ? (obd.v.oil as number) : null,
    oilPress: obdManager.isFresh('oilp') ? (obd.v.oilp as number) : null,
    cons: obdManager.isFresh('cons') ? (obd.v.cons as number) : null,
    load: obdManager.isFresh('load') ? (obd.v.load as number) : null,
    iat: obdManager.isFresh('iat') ? (obd.v.iat as number) : null,
    outTemp: obdManager.isFresh('out') ? (obd.v.out as number) : null,
  };

  const roadStatus: MapRoadStatus = useMemo(() => {
    if (!wx) {
      return {
        sev: 'info',
        ic: 'cloud',
        t: 'Дорожная обстановка',
        s: prefs.wxOn ? 'Прогноз не загружен · нажмите для обновления' : 'Погода отключена в настройках',
      };
    }
    const v = getWeatherView(wx);
    const drv = getDrivingWeatherStatus(v.cur, v.soon);
    const alertText = (drv.roadAlert || '').toLowerCase();
    const ic =
      v.cur.c >= 95
        ? 'thunder'
        : alertText.includes('гололёд') || alertText.includes('наледь')
        ? 'ice'
        : alertText.includes('снег')
        ? 'snow'
        : alertText.includes('дожд') || alertText.includes('мокрая') || alertText.includes('ливень')
        ? 'rain'
        : alertText.includes('туман')
        ? 'fog'
        : alertText.includes('ветер')
        ? 'wind'
        : drv.sev === 'bad' || drv.sev === 'warn'
        ? 'alert'
        : 'road';
    return {
      sev: drv.sev,
      ic,
      t: drv.roadAlert || 'Дорога безопасна',
      s: `${drv.condition} · ${fmtDeg(v.cur.t, prefs.wu)} · ветер ${fmtWind(v.cur.w)}`,
    };
  }, [wx, prefs.wu, prefs.wxOn]);

  const systemsBriefing = useMemo(() => {
    const oilLeft = Math.max(0, Math.round(prefs.m.oilAt + prefs.m.oi - prefs.m.odo));
    const svcLeft = Math.max(0, Math.round(prefs.m.toAt + prefs.m.si - prefs.m.odo));
    const tire = getTireInfo(prefs.m, wx, prefs.wu);
    const customEvals = (prefs.m.customItems || []).map((item) => ({
      item,
      ev: evaluateCustomMaintenanceItem(item, prefs.m.odo),
    }));
    const hasCustomBad = customEvals.some((x) => x.ev.sev === 'bad');
    const hasCustomWarn = customEvals.some((x) => x.ev.sev === 'warn');
    const urgentCustom = customEvals.find((x) => x.ev.sev === 'bad') || customEvals.find((x) => x.ev.sev === 'warn');

    const obdConnected = Boolean(obd.tx || obd.demo);
    const hasTelemetry = voltage != null || coolantC != null || fuelPct != null;
    const telLine = hasTelemetry
      ? [
          voltage != null ? `АКБ ${voltage.toFixed(1)} В` : null,
          coolantC != null ? `ОЖ ${fmtDeg(coolantC, prefs.wu)}` : null,
          fuelPct != null ? `Бак ${Math.round(fuelPct)}%` : null,
          obd.mil ? 'Check Engine!' : null,
        ]
          .filter(Boolean)
          .join(' · ')
      : 'Датчики OBD активны · ошибок нет';

    const maintLine = [
      `Масло: ${oilLeft === 0 ? 'пора!' : fmtKm(oilLeft)}`,
      `ТО: ${svcLeft === 0 ? 'пора!' : fmtKm(svcLeft)}`,
      `Шины: ${tire.lvl !== 'ok' ? tire.dueText : tire.label}`,
      ...(urgentCustom ? [`${urgentCustom.item.title}: ${urgentCustom.ev.dueText}`] : []),
    ].join(' · ');

    const obdAlertsOn = prefs.obdAlertsOn !== false;
    const voltLvl = evaluateObdMetricLevel('voltage', voltage, prefs.obdThresholds, obdAlertsOn);
    const coolLvl = evaluateObdMetricLevel('coolant', coolantC, prefs.obdThresholds, obdAlertsOn);
    const fuelLvl = evaluateObdMetricLevel('fuel', fuelPct, prefs.obdThresholds, obdAlertsOn);
    const obdBad = obd.mil || voltLvl === 'bad' || coolLvl === 'bad' || fuelLvl === 'bad';
    const obdWarn = voltLvl === 'warn' || coolLvl === 'warn' || fuelLvl === 'warn';
    const obdSev: 'bad' | 'warn' | 'ok' = obdBad ? 'bad' : obdWarn ? 'warn' : 'ok';

    const maintBad = oilLeft === 0 || svcLeft === 0 || tire.lvl === 'bad' || hasCustomBad;
    const maintWarn = oilLeft < 1000 || svcLeft < 1000 || tire.lvl === 'warn' || hasCustomWarn;
    const maintSev: 'bad' | 'warn' | 'ok' = maintBad ? 'bad' : maintWarn ? 'warn' : 'ok';

    return {
      obdConnected,
      obdSev,
      telLine,
      maintSev,
      maintLine,
    };
  }, [prefs.m, prefs.wu, prefs.obdAlertsOn, prefs.obdThresholds, wx, voltage, coolantC, fuelPct, obd.mil, obd.tx, obd.demo]);

  const briefingSnapshotRef = useRef({
    roadStatus,
    systemsBriefing,
    alerts,
  });
  briefingSnapshotRef.current = {
    roadStatus,
    systemsBriefing,
    alerts,
  };

  // Startup briefing inside the top maintenance/notification block:
  // 1) Greeting -> 2) OBD systems check (only if connected) -> 3) Tracked params -> 4) Road status -> Warmup / Widget
  useEffect(() => {
    const d = new Date();
    briefingActiveRef.current = true;

    const scheduleStep = (delayMs: number, fn: () => void) => {
      const t = setTimeout(() => {
        if (!briefingActiveRef.current) return;
        fn();
      }, delayMs);
      briefingTimersRef.current.push(t);
    };

    const finishBriefing = () => {
      briefingActiveRef.current = false;
      setBlockBanner(null);
      const snap = briefingSnapshotRef.current;
      snap.alerts
        .filter((a) => a.sev === 'bad' || a.sev === 'warn')
        .forEach((a) => seenAlertKeysRef.current.add(`${a.src}:${a.k || a.t}:${a.sev}`));
      prevRoadSigRef.current = `${snap.roadStatus.sev}|${snap.roadStatus.t}`;
      alertToastsReadyRef.current = true;
      setAlertToastsReady(true);
    };

    const showRoadStep = (delayMs: number) => {
      scheduleStep(delayMs, () => {
        const snap = briefingSnapshotRef.current;
        showBlockBanner(
          {
            sev: snap.roadStatus.sev,
            ic: snap.roadStatus.ic,
            title: snap.roadStatus.t,
            sub: snap.roadStatus.s,
            target: 'wx',
          },
          { durationMs: 4500, isBriefing: true }
        );
        scheduleStep(4550, finishBriefing);
      });
    };

    const showMaintStep = (delayMs: number) => {
      scheduleStep(delayMs, () => {
        const snap = briefingSnapshotRef.current;
        showBlockBanner(
          {
            sev: snap.systemsBriefing.maintSev,
            ic: snap.systemsBriefing.maintSev === 'ok' ? 'check' : 'alert',
            title: 'Отслеживаемые параметры',
            sub: snap.systemsBriefing.maintLine,
            target: 'maint',
          },
          { durationMs: 4500, isBriefing: true }
        );
        showRoadStep(4550);
      });
    };

    scheduleStep(250, () => {
      showBlockBanner(
        {
          sev: 'info',
          ic: getGreetingIconKey(d),
          title: getGreeting(prefsRef.current.name, d),
          sub: 'Запуск бортовых систем · удачной поездки',
        },
        { durationMs: 4000, isBriefing: true }
      );
    });

    scheduleStep(4300, () => {
      const snap = briefingSnapshotRef.current;
      if (snap.systemsBriefing.obdConnected) {
        showBlockBanner(
          {
            sev: snap.systemsBriefing.obdSev,
            ic: 'systems',
            title: 'Проверка систем OBD-II',
            sub: snap.systemsBriefing.telLine,
            target: 'telemetry',
          },
          { durationMs: 4200, isBriefing: true }
        );
        showMaintStep(4250);
      } else {
        // Skip OBD systems check when OBD is not connected
        showBlockBanner(
          {
            sev: snap.systemsBriefing.maintSev,
            ic: snap.systemsBriefing.maintSev === 'ok' ? 'check' : 'alert',
            title: 'Отслеживаемые параметры',
            sub: snap.systemsBriefing.maintLine,
            target: 'maint',
          },
          { durationMs: 4500, isBriefing: true }
        );
        showRoadStep(4550);
      }
    });

    return () => {
      cancelStartupBriefing();
      if (blockBannerTimer.current) clearTimeout(blockBannerTimer.current);
    };
  }, [showBlockBanner, cancelStartupBriefing]);

  // Cancel remaining startup briefing if user opens a modal/fullscreen view
  useEffect(() => {
    if (hasFullscreenModal && briefingActiveRef.current) {
      cancelStartupBriefing();
      setBlockBanner(null);
      prevRoadSigRef.current = `${briefingSnapshotRef.current.roadStatus.sev}|${briefingSnapshotRef.current.roadStatus.t}`;
      alertToastsReadyRef.current = true;
      setAlertToastsReady(true);
    }
  }, [hasFullscreenModal, cancelStartupBriefing]);

  // Surface road condition changes inside the maintenance/notification block
  useEffect(() => {
    const sig = `${roadStatus.sev}|${roadStatus.t}`;
    if (!alertToastsReady || !alertToastsReadyRef.current) return;
    if (prevRoadSigRef.current === null) {
      prevRoadSigRef.current = sig;
      return;
    }
    if (prevRoadSigRef.current === sig) return;
    prevRoadSigRef.current = sig;
    showBlockBanner(
      {
        sev: roadStatus.sev,
        ic: roadStatus.ic,
        title: roadStatus.t,
        sub: roadStatus.s,
        target: 'wx',
      },
      { durationMs: 6000 }
    );
  }, [roadStatus, alertToastsReady, showBlockBanner]);

  // Surface newly triggered warnings/critical alerts inside the maintenance/notification block
  useEffect(() => {
    const activeWarnings = alerts.filter((a) => a.sev === 'bad' || a.sev === 'warn');
    const activeKeys = new Set(activeWarnings.map((a) => `${a.src}:${a.k || a.t}:${a.sev}`));
    // Prune resolved alerts so they can notify again if they reoccur
    for (const k of Array.from(seenAlertKeysRef.current)) {
      if (!activeKeys.has(k)) seenAlertKeysRef.current.delete(k);
    }
    if (!alertToastsReady || !alertToastsReadyRef.current) return;
    const unseen = activeWarnings.filter((a) => !seenAlertKeysRef.current.has(`${a.src}:${a.k || a.t}:${a.sev}`));
    if (unseen.length === 0) return;
    activeWarnings.forEach((a) => seenAlertKeysRef.current.add(`${a.src}:${a.k || a.t}:${a.sev}`));
    const top = unseen[0];
    showBlockBanner(
      {
        sev: top.sev,
        ic: top.ic,
        title: top.t,
        sub: unseen.length > 1 ? `${top.s} · ещё ${unseen.length - 1}` : top.s,
        targetAlert: unseen.length === 1 ? top : undefined,
        target: unseen.length > 1 ? 'alerts' : undefined,
      },
      { durationMs: 6500 }
    );
  }, [alerts, alertToastsReady, showBlockBanner]);

  const navigateNotificationTarget = useCallback(
    (targetAlert?: AlertItem, target?: 'alerts' | 'telemetry' | 'wx' | 'maint') => {
      if (targetAlert) {
        if (targetAlert.src === 'wx') setActiveDialog('wx');
        else if (targetAlert.src === 'tr') setActiveDialog('tire');
        else if (targetAlert.src === 'sv') {
          if (targetAlert.k === 'svc') setActiveDialog('svc');
          else if (targetAlert.k && targetAlert.k.startsWith('custom:')) {
            setActiveDialog(targetAlert.k as ActiveDialogKind);
          } else {
            setActiveDialog('oil');
          }
        } else if (targetAlert.src === 'obd') {
          if (targetAlert.k === 'tpms') {
            setTpmsOpen(true);
          } else {
            setTelemetryTab(targetAlert.k === 'dtc' ? 'dtc' : 'live');
            setTelemetryOpen(true);
          }
        } else {
          setActiveDialog('alerts');
        }
        return;
      }
      if (target === 'telemetry') {
        setTelemetryTab('live');
        setTelemetryOpen(true);
      } else if (target === 'wx') {
        if (!wx) refreshWeather(false);
        else setActiveDialog('wx');
      } else if (target === 'alerts') {
        setActiveDialog('alerts');
      } else if (target === 'maint') {
        setSettingsCat('maint');
        setSettingsOpen(true);
      }
    },
    [wx, refreshWeather]
  );

  const handleBannerClick = useCallback(() => {
    if (!blockBanner) return;
    const { targetAlert, target } = blockBanner;
    setBlockBanner(null);
    if (blockBannerTimer.current) clearTimeout(blockBannerTimer.current);
    if (briefingActiveRef.current) {
      cancelStartupBriefing();
      const snap = briefingSnapshotRef.current;
      snap.alerts
        .filter((a) => a.sev === 'bad' || a.sev === 'warn')
        .forEach((a) => seenAlertKeysRef.current.add(`${a.src}:${a.k || a.t}:${a.sev}`));
      prevRoadSigRef.current = `${snap.roadStatus.sev}|${snap.roadStatus.t}`;
      alertToastsReadyRef.current = true;
      setAlertToastsReady(true);
    }
    navigateNotificationTarget(targetAlert, target);
  }, [blockBanner, cancelStartupBriefing, navigateNotificationTarget]);

  const handleToastAction = useCallback(() => {
    if (!toast) return;
    const { targetAlert, target } = toast;
    setToast(null);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    navigateNotificationTarget(targetAlert, target);
  }, [toast, navigateNotificationTarget]);

  const isNight = weatherDayNight ? !weatherDayNight.isDay : now.getHours() >= 21 || now.getHours() < 6;
  const effectiveBri = prefs.abri && isNight ? Math.min(prefs.bri, 65) : prefs.bri;
  const dimOpacity = Math.max(0, Math.min(0.7, ((100 - effectiveBri) / 100) * 0.72));

  useEffect(() => {
    syncAndroidBrightness(effectiveBri);
  }, [effectiveBri]);

  const activeApp: AppId | 'home' = telemetryOpen
    ? 'tel'
    : roadTripOpen
    ? 'roadtrip'
    : appsOpen
    ? 'apps'
    : settingsOpen
    ? 'set'
    : activeDialog === 'wx'
    ? 'wx'
    : activeDialog === 'trip'
    ? 'trip'
    : 'home';

  const headingDeg = gpsPos?.heading ?? sensorHeading;
  const headingSource: 'gps' | 'sensor' | 'none' =
    gpsPos?.heading != null ? 'gps' : sensorHeading != null ? 'sensor' : 'none';

  const statusConn: StatusBarConnectionState = useMemo(() => {
    const webType = webNetInfo?.type;
    const eff = webNetInfo?.effectiveType;
    const webCell =
      eff === '4g' ? 'LTE' : eff === '3g' ? '3G' : eff === '2g' || eff === 'slow-2g' ? '2G' : '';
    const webNetLabel = !online
      ? 'Оффлайн'
      : webType === 'wifi'
      ? 'Wi-Fi'
      : webType === 'ethernet'
      ? 'ETH'
      : webCell || 'LTE';

    if (androidStatus) {
      const wfConnected = Boolean(androidStatus.wifiConnected ?? androidStatus.networkType === 'Wi-Fi');
      const wfEnabled = Boolean(androidStatus.wifiEnabled ?? androidStatus.wifi ?? wfConnected);
      const gsmConn = Boolean(androidStatus.gsmConnected);
      const net = androidStatus.networkType || (online ? 'LTE' : 'Оффлайн');
      const dataOn = androidStatus.dataActive ?? net !== 'Оффлайн';
      const btActive = Boolean(androidStatus.bluetooth || obd.tx || obd.demo);
      const btConn = Boolean(androidStatus.btConnected || obd.tx || obd.demo);
      return {
        wf: wfEnabled || wfConnected,
        wifiEnabled: wfEnabled,
        wifiConnected: wfConnected,
        wifiLevel: androidStatus.wifiLevel ?? (wfConnected ? 4 : 0),
        bt: btActive,
        btConnected: btConn,
        md: dataOn,
        dataActive: dataOn,
        cellularData: androidStatus.cellularData ?? gsmConn,
        gsmConnected: gsmConn,
        gsmLevel: androidStatus.gsmLevel ?? (gsmConn ? 3 : -1),
        gsmType: androidStatus.gsmType || '',
        gsmOperator: androidStatus.gsmOperator || '',
        hs: Boolean(androidStatus.hotspot),
        net,
        gpsLive: Boolean(gpsPos?.live),
        gpsEnabled: androidStatus.gpsEnabled ?? (typeof navigator !== 'undefined' && 'geolocation' in navigator),
      };
    }

    const isWebWifi = online && webType === 'wifi';
    const isWebCellular = online && webType === 'cellular';
    const btAvail = webBtAvailable || obd.tx || obd.demo;
    const btConn = obd.tx || obd.demo;
    return {
      wf: isWebWifi || (online && webType !== 'cellular' && webType !== 'ethernet'),
      wifiEnabled: online && webType !== 'cellular',
      wifiConnected: isWebWifi || (online && !webType),
      wifiLevel: online ? (eff === '4g' ? 4 : eff === '3g' ? 3 : 2) : 0,
      bt: btAvail,
      btConnected: btConn,
      md: online,
      dataActive: online,
      cellularData: isWebCellular,
      gsmConnected: isWebCellular,
      gsmLevel: isWebCellular ? (eff === '4g' ? 4 : eff === '3g' ? 3 : 2) : -1,
      gsmType: isWebCellular ? webCell || 'LTE' : '',
      gsmOperator: '',
      hs: false,
      net: webNetLabel,
      gpsLive: Boolean(gpsPos?.live),
      gpsEnabled: typeof navigator !== 'undefined' && 'geolocation' in navigator,
    };
  }, [androidStatus, online, webNetInfo, webBtAvailable, obd.tx, obd.demo, gpsPos?.live]);

  return (
    <div className="cockpit-shell min-h-dvh flex flex-col bg-[var(--bg)] text-[var(--text)]">

      {/* Screen brightness dim layer (kept below DrivingMode & critical HUD alerts) */}
      {dimOpacity > 0.01 && !drivingOn && !drivingTest && (
        <div
          className="fixed inset-0 z-[80] bg-black pointer-events-none transition-opacity duration-300"
          style={{ opacity: dimOpacity }}
        />
      )}

      {gmpQuotaExceeded && (
        <div className="bg-amber-50 border-b border-amber-200 text-amber-900 px-4 py-2.5 text-xs md:text-sm text-center sticky top-0 z-50 shadow-sm">
          <span>
            Google Maps Platform quota reached. If you are the app owner, visit{' '}
            <a
              href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
              target="_blank"
              rel="noopener noreferrer"
              className="underline font-semibold text-amber-950 hover:text-amber-800"
            >
              maps developer site
            </a>{' '}
            for instructions to update your account.
          </span>
        </div>
      )}

      <StatusBar
        prefs={prefs}
        now={now}
        wx={wx}
        cityLabel={activeCity.n}
        fuelPct={fuelPct}
        coolantC={coolantC}
        voltage={voltage}
        obdMetrics={obdStatusMetrics}
        alerts={alerts}
        wakeActive={wakeLock.active}
        wakeSupported={wakeLock.supported}
        conn={statusConn}
        onOpenWeather={() => setActiveDialog('wx')}
        onOpenAlerts={() => setActiveDialog('alerts')}
        onOpenTelemetry={() => {
          setAppsOpen(false);
          setSettingsOpen(false);
          setTelemetryTab('live');
          setTelemetryOpen(true);
        }}
        onOpenMaint={() => setActiveDialog('oil')}
        onToggleTheme={handleToggleTheme}
        onToggleWakeLock={() => {
          updatePrefs((p) => {
            const next = !p.wakeLock;
            showToast(next ? 'Экран не будет выключаться' : 'Автоотключение экрана разрешено', { sev: 'info' });
            return { ...p, wakeLock: next };
          });
        }}
        onClickWifi={() => {
          if (!openAndroidWifiSettings()) {
            showToast(
              statusConn.wifiConnected
                ? `Wi-Fi подключён (${statusConn.wifiLevel ?? 4}/4)`
                : statusConn.wifiEnabled
                ? 'Wi-Fi включён, нет подключения'
                : 'Wi-Fi отключён (настройка доступна в Android APK)',
              { sev: statusConn.wifiConnected ? 'ok' : 'info' }
            );
          }
        }}
        onClickBluetooth={() => {
          if (!openAndroidBluetoothSettings()) {
            setAppsOpen(false);
            setSettingsOpen(false);
            setTelemetryTab('live');
            setTelemetryOpen(true);
            showToast('Открыто подключение OBD-II / Bluetooth', { sev: 'info' });
          }
        }}
        onClickHotspot={() => {
          if (!openAndroidHotspotSettings()) {
            showToast('Управление точкой доступа доступно в системных настройках Android APK', { sev: 'info' });
          }
        }}
        onClickNetwork={() => {
          if (!openAndroidNetworkSettings()) {
            const gsmDetail = statusConn.gsmConnected
              ? ` · GSM${statusConn.gsmOperator ? ` ${statusConn.gsmOperator}` : ''} (${Math.max(0, statusConn.gsmLevel ?? 0)}/4)`
              : '';
            showToast(
              statusConn.dataActive
                ? `Передача данных: ${statusConn.net}${gsmDetail}`
                : 'Устройство не в сети',
              { sev: statusConn.dataActive ? 'ok' : 'warn' }
            );
          }
        }}
        onClickGps={() => {
          showToast(
            statusConn.gpsLive
              ? 'GPS сигнал зафиксирован'
              : statusConn.gpsEnabled
              ? 'GPS включён: поиск спутников'
              : 'Нет GPS-сигнала',
            { sev: statusConn.gpsLive ? 'ok' : 'info' }
          );
        }}
      />

      {/* Main Dashboard Grid */}
      {(() => {
        const isMusicExpanded = prefs.wd.w === 'music' && musicExpanded;
        const isAnyExpanded = mapExpanded || isMusicExpanded;
        return (
      <main
        className={`cockpit-grid cockpit-underlay flex-1 min-h-0 px-3 pt-3 pb-3 grid grid-cols-1 ${
          isAnyExpanded ? 'grid-rows-[1fr_auto]' : 'grid-rows-[auto_1fr_auto]'
        } gap-3`}
      >
        {/* Left Edge (or Bottom on narrow portrait): App Dock */}
        <AppDock
          vertical={isLandscapeDock}
          dock={prefs.dock}
          activeApp={activeApp}
          drivingOn={drivingOn}
          androidApps={androidApps}
          androidAppCache={prefs.androidAppCache}
          mapSettings={prefs.map}
          musicSettings={prefs.music}
          onSettingsClick={() => handleRunApp('set')}
          onRunApp={handleRunApp}
          onConfigureQuickLaunch={(target) => {
            setAppsOpen(false);
            if (target === 'media') refreshAndroidAppsList();
            setSettingsCat(target === 'media' ? 'media' : 'wx');
            setSettingsOpen(true);
          }}
          onReplaceSlot={(slot, appId, androidMeta) => {
            updatePrefs((p) => {
              const next = p.dock.slice();
              next[slot] = appId;
              const nextCache = { ...(p.androidAppCache || {}) };
              if (androidMeta) {
                nextCache[androidMeta.packageName] = {
                  label: androidMeta.label,
                  icon: androidMeta.icon,
                };
              }
              return { ...p, dock: normalizeDock(next), androidAppCache: nextCache };
            });
          }}
          onUnpinSlot={(slot) => {
            updatePrefs((p) => {
              const next = p.dock.slice();
              next.splice(slot, 1);
              return { ...p, dock: normalizeDock(next) };
            });
          }}
        />

        {/* Widgets Column: Maintenance + Main Widget (hidden when map is expanded to full width) */}
        {!mapExpanded && (
          <div className={`flex flex-col gap-3 min-h-0 min-w-0 ${isMusicExpanded ? 'cockpit-panel-expanded' : ''}`}>
            {!isMusicExpanded && (
              <MaintenanceCard
                m={prefs.m}
                wx={wx}
                wu={prefs.wu}
                warmupState={warmup.mode}
                warmupTempC={warmup.tempC}
                banner={blockBanner}
                onBannerClick={handleBannerClick}
                onDismissWarmup={() => setWarmup((w) => ({ ...w, mode: 'idle', armed: false }))}
                onOpenOil={() => setActiveDialog('oil')}
                onOpenSvc={() => setActiveDialog('svc')}
                onOpenTire={() => setActiveDialog('tire')}
                onOpenCustomItem={(id) => setActiveDialog(`custom:${id}`)}
              />
            )}

            <WidgetPanel
              prefs={prefs}
              now={now}
              speedKmh={speedKmh}
              obd={obd}
              trip={trip}
              wx={wx}
              headingDeg={headingDeg}
              headingSource={headingSource}
              expanded={isMusicExpanded}
              onToggleExpand={() => {
                setMapExpanded(false);
                setMusicExpanded((v) => !v);
              }}
              music={{
                currentTrack: audio.currentTrack,
                playing: audio.playing,
                currentTime: audio.currentTime,
                duration: audio.duration,
                progressPct: audio.progressPct,
                needsMediaPermission:
                  isAndroidApk() && prefs.music?.interceptSystemMedia !== false && !audio.hasMediaPermission,
                onTogglePlay: audio.toggle,
                onPrev: audio.prev,
                onNext: audio.next,
                onSeekRatio: audio.seekToRatio,
                onPickFiles: () => audio.pickFiles(false),
                onOpenSourceApp: audio.openSourceApp,
                onGrantMediaAccess: handleGrantMediaAccess,
                getFrequencyData: audio.getFrequencyData,
              }}
              onSelectWidget={(kind, skin) => {
                if (kind !== 'music') setMusicExpanded(false);
                updatePrefs((p) => ({
                  ...p,
                  wd: {
                    ...p.wd,
                    w: kind,
                    s: skin ? { ...p.wd.s, [kind]: skin } : p.wd.s,
                  },
                }));
              }}
              onResetTrip={() => {
                const fresh: TripState = {
                  distanceKm: 0,
                  durationSec: 0,
                  idleSec: 0,
                  maxSpeed: 0,
                  fuelUsedL: 0,
                  startedAt: Date.now(),
                };
                setTrip(fresh);
                saveTrip(fresh);
                showToast('Счётчик поездки сброшен', { sev: 'ok' });
              }}
              onOpenTpmsModal={() => setTpmsOpen(true)}
              onOpenWeather={() => setActiveDialog('wx')}
              onOpenTelemetry={() => {
                setTelemetryTab('live');
                setTelemetryOpen(true);
              }}
              onOpenPdfReport={() => setPdfReportOpen(true)}
            />
          </div>
        )}

        {/* Right Column (or Full Width when expanded): Live Map */}
        {!isMusicExpanded && (
        <MapPanel
          theme={resolvedTheme}
          city={activeCity}
          gpsPos={gpsPos}
          speedKmh={speedKmh}
          shortcuts={prefs.mapShortcuts}
          mapSettings={prefs.map}
          roadStatus={roadStatus}
          expanded={mapExpanded}
          onToggleExpand={() => {
            setMusicExpanded(false);
            setMapExpanded((v) => !v);
          }}
          onTapRoadStatus={() => {
            if (!wx) refreshWeather(false);
            else setActiveDialog('wx');
          }}
          onUpdateMapSettings={(next) => updatePrefs((p) => ({ ...p, map: next }))}
          onUpdateShortcuts={(next) => updatePrefs((p) => ({ ...p, mapShortcuts: next }))}
          onToast={showToast}
        />
        )}
      </main>
        );
      })()}

      {/* Fullscreen Driving Mode */}
      <DrivingMode
        open={drivingOn || drivingTest}
        isTest={drivingTest && !drivingOn}
        speedKmh={speedKmh}
        speedBeepOn={prefs.speedBeepOn}
        speedLimitKmh={prefs.speedLimitKmh}
        obd={obd}
        now={now}
        tf={prefs.tf}
        wu={prefs.wu}
        wx={wx}
        music={{
          playing: audio.playing,
          muted: audio.muted,
          onToggleMute: audio.toggleMute,
          onTogglePlay: audio.toggle,
          onPrev: audio.prev,
          onNext: audio.next,
        }}
        onOpenMap={() => {
          setDrivingTest(false);
          setPassengerSuppress(true);
          setDrivingOn(false);
          const coords = gpsPos ? { lat: gpsPos.lat, lon: gpsPos.lon } : { lat: activeCity.la, lon: activeCity.lo };
          const res = launchQuickMapApp(prefs.map, coords);
          if (res.handled && res.message) {
            showToast(res.message, { sev: res.ok ? 'info' : 'warn' });
          }
        }}
        onUnlockPassenger={() => {
          const wasRealDriving = drivingOn;
          setDrivingTest(false);
          setDrivingOn(false);
          if (wasRealDriving) {
            setPassengerSuppress(true);
            showToast('Разблокировано на 60 с', { sev: 'info' });
          } else {
            setPassengerSuppress(false);
            showToast('Тест завершён', { sev: 'info' });
          }
        }}
        onExitTest={() => setDrivingTest(false)}
      />

      {/* Telemetry & OBD Modal */}
      {telemetryOpen && (
        <TelemetryModal
          open={telemetryOpen}
          prefs={prefs}
          obd={obd}
          speedKmh={speedKmh}
          initialTab={telemetryTab}
          onClose={() => setTelemetryOpen(false)}
          onAddCustomPid={(cp: Omit<CustomPidDef, 'id' | 'enabled'>) => {
            updatePrefs((p) => ({
              ...p,
              customPids: [
                ...p.customPids,
                { ...cp, id: `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`, enabled: true },
              ],
            }));
          }}
          onToggleCustomPid={(id) => {
            updatePrefs((p) => ({
              ...p,
              customPids: p.customPids.map((x) => (x.id === id ? { ...x, enabled: !x.enabled } : x)),
            }));
          }}
          onDeleteCustomPid={(id) => {
            updatePrefs((p) => ({
              ...p,
              customPids: p.customPids.filter((x) => x.id !== id),
            }));
          }}
          onOpenTpms={() => {
            setTelemetryOpen(false);
            setTpmsOpen(true);
          }}
          onOpenPdfReport={() => setPdfReportOpen(true)}
          onToast={showToast}
        />
      )}

      {/* Dedicated TPMS Modal */}
      {tpmsOpen && (
        <TpmsModal
          open={tpmsOpen}
          prefs={prefs}
          obd={obd}
          onClose={() => setTpmsOpen(false)}
          onUpdatePrefs={updatePrefs}
          onOpenTelemetry={() => {
            setTelemetryTab('live');
            setTelemetryOpen(true);
          }}
          onToast={showToast}
        />
      )}

      {/* Vehicle Health PDF Report Modal */}
      {pdfReportOpen && (
        <PdfReportModal
          open={pdfReportOpen}
          prefs={prefs}
          obd={obd}
          trip={trip}
          onClose={() => setPdfReportOpen(false)}
          onToast={showToast}
        />
      )}

      {/* All Apps Drawer (Builtin + Installed Android APK Apps) */}
      {appsOpen && (
        <AppsDrawerModal
          open={appsOpen}
          dock={prefs.dock}
          androidApps={androidApps}
          onClose={() => setAppsOpen(false)}
          onRunBuiltin={(id) => handleRunApp(id)}
          onTogglePinApp={(id, androidMeta) => {
            updatePrefs((p) => {
              const next = p.dock.slice();
              const existingIdx = next.indexOf(id);
              const nextCache = { ...(p.androidAppCache || {}) };
              if (existingIdx >= 0) {
                next.splice(existingIdx, 1);
                showToast('Убрано из дока', { sev: 'info' });
              } else {
                const emptyIdx = next.indexOf(null);
                if (emptyIdx >= 0) next[emptyIdx] = id;
                else next.push(id);
                if (androidMeta) {
                  nextCache[androidMeta.packageName] = {
                    label: androidMeta.label,
                    icon: androidMeta.icon,
                  };
                }
                showToast('Закреплено в доке', { sev: 'ok' });
              }
              return { ...p, dock: normalizeDock(next), androidAppCache: nextCache };
            });
          }}
          onOpenApkSettings={() => {
            setSettingsCat('apk');
            setSettingsOpen(true);
          }}
          onRefreshApps={refreshAndroidAppsList}
          onToast={showToast}
        />
      )}

      {/* Settings Modal */}
      {settingsOpen && (
        <SettingsModal
          open={settingsOpen}
          prefs={prefs}
          initialCat={settingsCat}
          gpsActive={!!gpsPos?.live}
          activeCity={activeCity}
          gpsCoords={settingsGpsCoords}
          androidApps={androidApps}
          androidAppsCount={androidApps.length}
          externalMedia={audio.externalState}
          onClose={handleCloseSettings}
          onUpdatePrefs={updatePrefs}
          onRefreshWeather={handleRefreshWeatherManual}
          onStartDrivingTest={handleStartDrivingTest}
          onRefreshAndroidApps={refreshAndroidAppsList}
          onGrantMediaAccess={handleGrantMediaAccess}
          obdEventLog={obdEventLog}
          onClearObdEventLog={handleClearObdEventLog}
          onToast={showToast}
        />
      )}

      {/* Quick Dialogs */}
      {activeDialog && (
        <Dialogs
          dialog={activeDialog}
          prefs={prefs}
          wx={wx}
          wxFailed={wxFailed}
          alerts={alerts}
          obdEventLog={obdEventLog}
          onClearObdEventLog={handleClearObdEventLog}
          trip={trip}
          fuelPct={fuelPct}
          onClose={() => setActiveDialog(null)}
          onRefreshWeather={() => refreshWeather(false)}
          onUpdatePrefs={updatePrefs}
          onResetTrip={() => {
            const fresh: TripState = {
              distanceKm: 0,
              durationSec: 0,
              idleSec: 0,
              maxSpeed: 0,
              fuelUsedL: 0,
              startedAt: Date.now(),
            };
            setTrip(fresh);
            saveTrip(fresh);
          }}
          onOpenTelemetryDtc={() => {
            setTelemetryTab('dtc');
            setTelemetryOpen(true);
          }}
          onOpenTpms={() => {
            setActiveDialog(null);
            setTpmsOpen(true);
          }}
          onOpenMaintSettings={() => {
            setActiveDialog(null);
            setSettingsCat('maint');
            setSettingsOpen(true);
          }}
          onOpenRoadTrip={() => setRoadTripOpen(true)}
          onSelectDialog={(d) => setActiveDialog(d)}
          onToast={showToast}
        />
      )}

      {/* Pre-Trip Long-Distance Helper Modal */}
      {roadTripOpen && (
        <RoadTripModal
          open={roadTripOpen}
          prefs={prefs}
          obd={obd}
          trip={trip}
          wx={wx}
          wxFailed={wxFailed}
          fuelPct={fuelPct}
          voltage={voltage}
          coolantC={coolantC}
          onClose={() => setRoadTripOpen(false)}
          onUpdatePrefs={updatePrefs}
          onRefreshWeather={() => refreshWeather(false)}
          onOpenMaintenance={() => {
            setRoadTripOpen(false);
            setSettingsCat('maint');
            setSettingsOpen(true);
          }}
          onOpenTelemetryDtc={() => {
            setRoadTripOpen(false);
            setTelemetryTab('dtc');
            setTelemetryOpen(true);
          }}
          onOpenTelemetryLive={() => {
            setRoadTripOpen(false);
            setTelemetryTab('live');
            setTelemetryOpen(true);
          }}
          onOpenTpms={() => {
            setRoadTripOpen(false);
            setTpmsOpen(true);
          }}
          onOpenTires={() => {
            setRoadTripOpen(false);
            setActiveDialog('tire');
          }}
          onOpenOfflineMaps={() => {
            setRoadTripOpen(false);
            setSettingsCat('wx');
            setSettingsOpen(true);
          }}
          onToast={showToast}
        />
      )}

      {/* Centered HUD Notification */}
      {toast && (() => {
        const isInteractive = Boolean(toast.targetAlert || toast.target);
        const hasRichBody = Boolean(toast.ic || (toast.lines && toast.lines.length > 0));
        const sevIconClasses =
          toast.sev === 'bad'
            ? 'text-[#ff5b5b] bg-[#ff5b5b]/15'
            : toast.sev === 'warn'
            ? 'text-[#f5c02e] bg-[#f5c02e]/15'
            : toast.sev === 'ok'
            ? 'text-[#34c759] bg-[#34c759]/15'
            : 'text-[var(--blue)] bg-[var(--blue)]/15';

        const inner = hasRichBody ? (
          <>
            {toast.ic && (
              <span
                className={`shrink-0 w-11 h-11 rounded-xl grid place-items-center ${sevIconClasses}`}
              >
                <AlertMessageIcon ic={toast.ic} className="w-6 h-6" />
              </span>
            )}
            <div className="min-w-0 flex-1">
              <div className="text-base sm:text-lg font-semibold tracking-tight leading-snug text-white">
                {toast.msg}
              </div>
              {toast.lines && toast.lines.length > 0 ? (
                <div className="flex flex-col gap-1 mt-1.5">
                  {toast.lines.map((line, i) => (
                    <div
                      key={i}
                      className="text-xs sm:text-sm leading-snug text-white/80 flex items-baseline gap-2"
                    >
                      {line.label && (
                        <span className="shrink-0 text-[10px] font-semibold uppercase tracking-wider text-white/50">
                          {line.label}
                        </span>
                      )}
                      <span className="min-w-0">{line.text}</span>
                    </div>
                  ))}
                </div>
              ) : (
                toast.sub && (
                  <div className="text-xs sm:text-sm text-white/75 leading-snug mt-0.5">
                    {toast.sub}
                  </div>
                )
              )}
            </div>
          </>
        ) : (
          <>
            <span className="text-lg md:text-xl font-semibold tracking-tight leading-snug text-white">
              {toast.msg}
            </span>
            {toast.sub && (
              <span className="text-xs sm:text-sm text-white/75 leading-snug">
                {toast.sub}
              </span>
            )}
          </>
        );

        const cardCls = hasRichBody
          ? 'hud-toast anim-toast min-w-[280px] max-w-[min(92vw,500px)] px-6 py-4 rounded-2xl shadow-2xl flex items-center gap-4 text-left'
          : 'hud-toast anim-toast min-w-[260px] max-w-[min(90vw,440px)] min-h-[116px] px-8 py-6 rounded-2xl shadow-2xl flex flex-col items-center justify-center text-center gap-1';

        return (
          <div
            role="status"
            aria-live="polite"
            className="fixed inset-0 z-[85] flex items-center justify-center p-6 pointer-events-none"
          >
            {isInteractive ? (
              <button
                type="button"
                key={toast.id}
                onClick={handleToastAction}
                className={`${cardCls} pointer-events-auto cursor-pointer hover:brightness-110 transition-[filter]`}
              >
                {inner}
              </button>
            ) : (
              <div key={toast.id} className={cardCls}>
                {inner}
              </div>
            )}
          </div>
        );
      })()}
    </div>
  );
}
