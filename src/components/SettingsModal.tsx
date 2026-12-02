import React, { useRef, useState } from 'react';
import {
  Activity,
  ArrowUpDown,
  Bell,
  Bluetooth,
  BookOpen,
  Car,
  CarBattery,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  CircleGauge,
  CloudSun,
  Contrast,
  Cpu,
  Disc,
  Download,
  Droplets,
  ExternalLink,
  Eye,
  EyeOff,
  Flame,
  FolderOpen,
  Fuel,
  Gauge,
  GripVertical,
  HardDrive,
  Info,
  KeyRound,
  Lock,
  Map as MapIcon,
  MapPin,
  Music,
  Navigation,
  Palette,
  Plus,
  Radio,
  RefreshCw,
  RotateCcw,
  Search,
  Settings,
  Shield,
  Signal,
  Smartphone,
  Thermometer,
  ThermometerSnowflake,
  Trash2,
  Upload,
  Volume2,
  Wand2,
  Wifi,
  Wind,
  Wrench,
  X,
} from 'lucide-react';
import {
  type AndroidAppInfo,
  type ExternalMediaSessionState,
  getAndroidMediaBridgeCapabilities,
  isAndroidApk,
  openAndroidHomeChooser,
  openAndroidSystemSettings,
  openExternalMediaListenerSettingsDetailed,
} from '../services/androidBridge';
import type {
  CityCoord,
  CustomMaintenanceItem,
  EffectsMode,
  FontFamilyKey,
  FontSizeIdx,
  MaintenanceIconId,
  MaintenanceTimeUnit,
  MaintenanceTrackMode,
  MapColorMode,
  MapProviderMode,
  OsmTileSource,
  Prefs,
  StatusBarIconId,
  ThemeMode,
  TimeFormatMode,
  TireCountryCode,
} from '../types/launcher';
import { QUICK_MAP_APPS, getQuickMapOption } from '../utils/externalMaps';
import { QUICK_MUSIC_APPS, getQuickMusicLabel, getQuickMusicOption } from '../utils/externalMusic';
import {
  MAINTENANCE_PRESETS,
  MONTHS_SHORT_RU,
  TIRE_COUNTRY_RULES,
  VALID_MAINT_ICONS,
  daysInMonth,
  evaluateCustomMaintenanceItem,
  evaluateTireSchedule,
  normalizeTireConfig,
} from '../utils/maintenance';
import {
  DEFAULT_OFFLINE_RASTER_URL,
  clearOfflinePmtiles,
  clearOfflineTilesCache,
  downloadOfflineAreaTiles,
  enumerateAreaTiles,
  getOfflineCacheMeta,
  getOfflineTilesStats,
  saveOfflinePmtilesFile,
  type OfflineCacheRegionMeta,
} from '../utils/offlineMapService';
import {
  ACCENTS,
  DEFAULT_STATUS_BAR_HIDDEN_ICONS,
  DEFAULT_STATUS_BAR_ICON_ORDER,
  FONT_SCALE_PRESETS,
  normalizeStatusBarConfig,
} from '../utils/storage';
import { DEFAULT_CITY, searchCities } from '../utils/weather';
import { classifyFps, measureFps } from '../utils/perf';
import { playSpeedLimitBeep, primeAlertAudio } from '../utils/soundAlert';
import { MaintenanceIcon } from './MaintenanceIcon';
import { getEnvGoogleMapsApiKey, isValidMapsApiKey } from './MapPanel';
import { NumericInput } from './NumericInput';
import { SegmentedSwitch } from './SegmentedSwitch';
import {
  APP_NAME,
  GITHUB_RELEASES_URL,
  GITHUB_REPO_SLUG,
  GITHUB_REPO_URL,
  type GitHubUpdateInfo,
  checkGitHubUpdate,
  formatBytesRu,
  getCurrentAppVersion,
  loadCachedGitHubUpdate,
  refreshWebAppServiceWorker,
} from '../utils/githubUpdate';

export type SettingsCategory = 'view' | 'bar' | 'wx' | 'media' | 'maint' | 'safe' | 'apk';

type MaintWizardStep = 'preset' | 'customTitle' | 'icon' | 'mode' | 'mileage' | 'time' | 'date';

interface MaintWizardDraft {
  editingId: string | null;
  step: MaintWizardStep;
  title: string;
  icon: MaintenanceIconId;
  mode: MaintenanceTrackMode;
  intervalKm: number;
  lastOdo: number;
  intervalTime: number;
  timeUnit: MaintenanceTimeUnit;
  lastDay: number;
  lastMonth: number;
  lastYear: number;
}

type StatusIconGroup = 'system' | 'obd';

const STATUS_ICON_META: Record<StatusBarIconId, { label: string; group: StatusIconGroup; icon: React.ReactNode }> = {
  fuel: { label: 'Уровень топлива', group: 'obd', icon: <Fuel className="w-5 h-5 shrink-0" /> },
  coolant: { label: 'Температура ОЖ', group: 'obd', icon: <Thermometer className="w-5 h-5 shrink-0" /> },
  voltage: { label: 'Напряжение АКБ', group: 'obd', icon: <CarBattery className="w-5 h-5 shrink-0" /> },
  rpm: { label: 'Обороты двигателя', group: 'obd', icon: <Gauge className="w-5 h-5 shrink-0" /> },
  speed: { label: 'Скорость (ЭБУ)', group: 'obd', icon: <CircleGauge className="w-5 h-5 shrink-0" /> },
  oilTemp: { label: 'Температура масла', group: 'obd', icon: <Droplets className="w-5 h-5 shrink-0" /> },
  oilPress: { label: 'Давление масла', group: 'obd', icon: <Activity className="w-5 h-5 shrink-0" /> },
  cons: { label: 'Мгновенный расход', group: 'obd', icon: <Flame className="w-5 h-5 shrink-0" /> },
  load: { label: 'Нагрузка двигателя', group: 'obd', icon: <Cpu className="w-5 h-5 shrink-0" /> },
  iat: { label: 'Температура впуска', group: 'obd', icon: <Wind className="w-5 h-5 shrink-0" /> },
  outTemp: { label: 'За бортом (ЭБУ)', group: 'obd', icon: <ThermometerSnowflake className="w-5 h-5 shrink-0" /> },
  weather: { label: 'Погода', group: 'system', icon: <CloudSun className="w-5 h-5 shrink-0" /> },
  maint: { label: 'Статус обслуживания', group: 'system', icon: <Wrench className="w-5 h-5 shrink-0" /> },
  data: { label: 'Передача данных', group: 'system', icon: <ArrowUpDown className="w-5 h-5 shrink-0" /> },
  gsm: { label: 'Сеть GSM', group: 'system', icon: <Signal className="w-5 h-5 shrink-0" /> },
  wifi: { label: 'WiFi', group: 'system', icon: <Wifi className="w-5 h-5 shrink-0" /> },
  bt: { label: 'Bluetooth', group: 'system', icon: <Bluetooth className="w-5 h-5 shrink-0" /> },
  gps: { label: 'GPS', group: 'system', icon: <MapPin className="w-5 h-5 shrink-0" /> },
  hotspot: { label: 'Точка доступа', group: 'system', icon: <Radio className="w-5 h-5 shrink-0" /> },
  alerts: { label: 'Уведомления', group: 'system', icon: <Bell className="w-5 h-5 shrink-0" /> },
  wakelock: { label: 'Экран активен', group: 'system', icon: <Lock className="w-5 h-5 shrink-0" /> },
  theme: { label: 'Смена темы', group: 'system', icon: <Contrast className="w-5 h-5 shrink-0" /> },
};

interface SettingsModalProps {
  open: boolean;
  prefs: Prefs;
  initialCat?: SettingsCategory;
  gpsActive: boolean;
  activeCity?: CityCoord;
  gpsCoords?: { lat: number; lon: number } | null;
  androidApps?: AndroidAppInfo[];
  androidAppsCount?: number;
  externalMedia?: ExternalMediaSessionState | null;
  onClose: () => void;
  onUpdatePrefs: (updater: (prev: Prefs) => Prefs) => void;
  onRefreshWeather: () => void;
  onStartDrivingTest: () => void;
  onRefreshAndroidApps?: () => void;
  onGrantMediaAccess?: () => void;
  onToast: (msg: string, opts?: { sev?: 'bad' | 'warn' | 'ok' | 'info' }) => void;
}

const SETTINGS_CATS: { id: SettingsCategory; label: string; icon: React.ReactNode }[] = [
  { id: 'view', label: 'Внешний вид', icon: <Palette className="w-4 h-4" /> },
  { id: 'bar', label: 'Строка состояния', icon: <Bell className="w-4 h-4" /> },
  { id: 'wx', label: 'Карта и погода', icon: <CloudSun className="w-4 h-4" /> },
  { id: 'media', label: 'Музыка', icon: <Music className="w-4 h-4" /> },
  { id: 'maint', label: 'Обслуживание', icon: <Car className="w-4 h-4" /> },
  { id: 'safe', label: 'Безопасность', icon: <Shield className="w-4 h-4" /> },
  { id: 'apk', label: 'О программе', icon: <Info className="w-4 h-4" /> },
];

const ToggleRow: React.FC<{ label: string; hint?: string; checked: boolean; onChange: (v: boolean) => void }> =
  React.memo(({ label, hint, checked, onChange }) => (
    <label className="flex items-center justify-between gap-3 p-3.5 rounded-2xl bg-[var(--panel2)] cursor-pointer">
      <div className="min-w-0">
        <b className="block text-sm font-medium">{label}</b>
        {hint && <small className="block text-xs text-[var(--muted)]">{hint}</small>}
      </div>
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="w-5 h-5 accent-[var(--blue)] shrink-0"
      />
    </label>
  ));

export const SettingsModal: React.FC<SettingsModalProps> = React.memo(({
  open,
  prefs,
  initialCat = 'view',
  gpsActive,
  activeCity,
  gpsCoords,
  androidApps = [],
  externalMedia,
  onClose,
  onUpdatePrefs,
  onRefreshWeather,
  onStartDrivingTest,
  onRefreshAndroidApps,
  onGrantMediaAccess,
  onToast,
}) => {
  const [cat, setCat] = useState<SettingsCategory>(initialCat);
  const [barSubCat, setBarSubCat] = useState<'general' | 'icons'>('general');
  const [iconEditMode, setIconEditMode] = useState(false);
  const [dragIconId, setDragIconId] = useState<StatusBarIconId | null>(null);
  const dragHoldTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const dragStartRef = useRef<{ x: number; y: number; id: StatusBarIconId } | null>(null);
  const dragActiveRef = useRef<StatusBarIconId | null>(null);
  const suppressNextClickRef = useRef(false);
  const [cityQuery, setCityQuery] = useState('');
  const [cityResults, setCityResults] = useState<CityCoord[]>([]);
  const [citySearching, setCitySearching] = useState(false);
  const [histTitle, setHistTitle] = useState('');
  const [histNote, setHistNote] = useState('');
  const [apiKeyInput, setApiKeyInput] = useState(prefs.map.apiKey);
  const [showApiKey, setShowApiKey] = useState(false);
  const [showKeyGuide, setShowKeyGuide] = useState(false);
  const [needsReloadForMaps, setNeedsReloadForMaps] = useState(false);
  const [osmOrsKeyInput, setOsmOrsKeyInput] = useState(prefs.map.osmOrsApiKey);
  const [showOsmOrsKey, setShowOsmOrsKey] = useState(false);
  const [osmCustomUrlInput, setOsmCustomUrlInput] = useState(prefs.map.osmCustomTileUrl);
  const [osmTileKeyInput, setOsmTileKeyInput] = useState(prefs.map.osmTileApiKey);
  const [showOsmTileKey, setShowOsmTileKey] = useState(false);
  const [showOsmGuide, setShowOsmGuide] = useState(false);
  const [showAdvancedMap, setShowAdvancedMap] = useState(false);
  const [showOfflineInfo, setShowOfflineInfo] = useState(false);
  const [musicAppQuery, setMusicAppQuery] = useState('');
  const [maintWizard, setMaintWizard] = useState<MaintWizardDraft | null>(null);
  const [selectedCustomId, setSelectedCustomId] = useState<string | null>(null);
  const [offlineRadiusKm, setOfflineRadiusKm] = useState<5 | 15 | 25>(15);
  const [offlineCacheStats, setOfflineCacheStats] = useState<{ count: number; bytes: number }>({ count: 0, bytes: 0 });
  const [offlineCacheMeta, setOfflineCacheMeta] = useState<OfflineCacheRegionMeta | null>(null);
  const [offlineDlProgress, setOfflineDlProgress] = useState<{ done: number; total: number } | null>(null);
  const offlineAbortRef = useRef<AbortController | null>(null);
  const offlineMapInputRef = useRef<HTMLInputElement | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const contentScrollRef = useRef<HTMLDivElement | null>(null);
  const [fpsTesting, setFpsTesting] = useState(false);
  const currentAppVersion = React.useMemo(() => getCurrentAppVersion(), []);
  const [updateInfo, setUpdateInfo] = useState<GitHubUpdateInfo | null>(() => loadCachedGitHubUpdate());
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [updateError, setUpdateError] = useState<string | null>(null);
  const [refreshingWeb, setRefreshingWeb] = useState(false);

  const wasOpenRef = useRef(open);

  const handleCheckGitHubUpdates = React.useCallback(
    async (silent = false) => {
      if (checkingUpdate) return;
      setCheckingUpdate(true);
      setUpdateError(null);
      try {
        const info = await checkGitHubUpdate(currentAppVersion);
        setUpdateInfo(info);
        if (!silent) {
          if (info.hasUpdate) {
            onToast(`Доступно обновление ${info.latestVersion}`, { sev: 'ok' });
          } else if (info.source === 'commit') {
            onToast('Репозиторий проверен: публичных релизов пока нет', { sev: 'info' });
          } else {
            onToast(`Установлена актуальная версия (${currentAppVersion})`, { sev: 'ok' });
          }
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Не удалось проверить обновления с GitHub';
        setUpdateError(msg);
        if (!silent) onToast(msg, { sev: 'warn' });
      } finally {
        setCheckingUpdate(false);
      }
    },
    [checkingUpdate, currentAppVersion, onToast]
  );

  React.useEffect(() => {
    if (!open || cat !== 'apk') return;
    const stale = !updateInfo || Date.now() - updateInfo.checkedAt > 30 * 60 * 1000;
    if (stale) {
      void handleCheckGitHubUpdates(true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, cat]);

  const refreshOfflineStats = React.useCallback(() => {
    getOfflineTilesStats().then(setOfflineCacheStats);
    getOfflineCacheMeta().then(setOfflineCacheMeta);
  }, []);

  React.useEffect(() => {
    if (open && !wasOpenRef.current) {
      setCat(initialCat);
      setApiKeyInput(prefs.map.apiKey);
      setOsmOrsKeyInput(prefs.map.osmOrsApiKey);
      setOsmCustomUrlInput(prefs.map.osmCustomTileUrl);
      setOsmTileKeyInput(prefs.map.osmTileApiKey);
      setMaintWizard(null);
      setSelectedCustomId(null);
    }
    wasOpenRef.current = open;
  }, [
    open,
    initialCat,
    prefs.map.apiKey,
    prefs.map.osmOrsApiKey,
    prefs.map.osmCustomTileUrl,
    prefs.map.osmTileApiKey,
  ]);

  React.useEffect(() => {
    if (!open || cat !== 'wx') return;
    const t = setTimeout(() => {
      refreshOfflineStats();
    }, 120);
    return () => clearTimeout(t);
  }, [open, cat, refreshOfflineStats]);

  React.useEffect(() => {
    if (!open) return;
    const el = contentScrollRef.current;
    if (!el) return;
    const prevBehavior = el.style.scrollBehavior;
    el.style.scrollBehavior = 'auto';
    el.scrollTop = 0;
    el.style.scrollBehavior = prevBehavior;
  }, [open, cat, barSubCat]);

  React.useEffect(() => {
    if (!open || cat !== 'bar' || barSubCat !== 'icons') {
      if (dragHoldTimerRef.current) {
        clearTimeout(dragHoldTimerRef.current);
        dragHoldTimerRef.current = null;
      }
      dragStartRef.current = null;
      dragActiveRef.current = null;
      setDragIconId(null);
      setIconEditMode(false);
    }
  }, [open, cat, barSubCat]);

  if (!open) return null;

  const setField = <K extends keyof Prefs>(key: K, val: Prefs[K]) => {
    onUpdatePrefs((p) => ({ ...p, [key]: val }));
  };

  const handleCitySearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cityQuery.trim()) return;
    setCitySearching(true);
    const { results, offline } = await searchCities(cityQuery.trim());
    setCityResults(results);
    setCitySearching(false);
    if (offline) onToast('Поиск выполнен по оффлайн-базе городов', { sev: 'info' });
  };

  const handleExportJson = () => {
    const blob = new Blob([JSON.stringify(prefs, null, 2)], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `autodash-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    onToast('Резервная копия сохранена', { sev: 'ok' });
  };

  const handleImportJson = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (!f) return;
    try {
      const txt = await f.text();
      const parsed = JSON.parse(txt) as Partial<Prefs>;
      if (!parsed || typeof parsed !== 'object' || !parsed.m || !parsed.st) {
        onToast('Некорректный файл резервной копии', { sev: 'bad' });
        return;
      }
      onUpdatePrefs((prev) => ({
        ...prev,
        ...parsed,
        st: normalizeStatusBarConfig({ ...prev.st, ...parsed.st }),
        m: { ...prev.m, ...parsed.m },
      }));
      onToast('Настройки и история ТО восстановлены', { sev: 'ok' });
    } catch {
      onToast('Не удалось прочитать JSON-файл', { sev: 'bad' });
    } finally {
      e.target.value = '';
    }
  };

  const addMaintRecord = (e: React.FormEvent) => {
    e.preventDefault();
    if (!histTitle.trim()) return;
    onUpdatePrefs((p) => ({
      ...p,
      m: {
        ...p.m,
        history: [
          {
            id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            date: Date.now(),
            odo: Math.round(p.m.odo),
            title: histTitle.trim(),
            note: histNote.trim(),
          },
          ...p.m.history,
        ],
      },
    }));
    setHistTitle('');
    setHistNote('');
    onToast('Запись добавлена в журнал ТО', { sev: 'ok' });
  };

  const openAddMaintWizard = () => {
    const today = new Date();
    setMaintWizard({
      editingId: null,
      step: 'preset',
      title: '',
      icon: 'wrench',
      mode: 'mileage',
      intervalKm: 15000,
      lastOdo: Math.round(prefs.m.odo),
      intervalTime: 12,
      timeUnit: 'months',
      lastDay: today.getDate(),
      lastMonth: today.getMonth() + 1,
      lastYear: today.getFullYear(),
    });
  };

  const openEditMaintWizard = (item: CustomMaintenanceItem) => {
    const d = new Date(item.lastDateTs || Date.now());
    setSelectedCustomId(null);
    setMaintWizard({
      editingId: item.id,
      step: 'mode',
      title: item.title,
      icon: item.icon,
      mode: item.mode,
      intervalKm: item.intervalKm || 15000,
      lastOdo: item.lastOdo ?? Math.round(prefs.m.odo),
      intervalTime: item.intervalTime || 12,
      timeUnit: item.timeUnit || 'months',
      lastDay: d.getDate(),
      lastMonth: d.getMonth() + 1,
      lastYear: d.getFullYear(),
    });
  };

  const saveMaintWizard = (draft: MaintWizardDraft) => {
    const title = draft.title.trim() || 'Обслуживание';
    const maxD = daysInMonth(draft.lastYear, draft.lastMonth);
    const safeDay = Math.min(Math.max(1, draft.lastDay), maxD);
    const lastDateTs = new Date(draft.lastYear, draft.lastMonth - 1, safeDay, 12, 0, 0).getTime();

    const nextItem: CustomMaintenanceItem = {
      id: draft.editingId || `cm_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
      title,
      icon: draft.icon,
      mode: draft.mode,
      intervalKm: Math.max(100, Math.round(draft.intervalKm || 10000)),
      lastOdo: Math.max(0, Math.round(draft.lastOdo ?? prefs.m.odo)),
      intervalTime: Math.max(1, Math.round(draft.intervalTime || 12)),
      timeUnit: draft.timeUnit,
      lastDateTs,
    };

    onUpdatePrefs((p) => {
      const list = p.m.customItems || [];
      const exists = list.some((x) => x.id === nextItem.id);
      return {
        ...p,
        m: {
          ...p.m,
          customItems: exists ? list.map((x) => (x.id === nextItem.id ? nextItem : x)) : [...list, nextItem],
        },
      };
    });
    setMaintWizard(null);
    onToast(draft.editingId ? `Обновлено: ${title}` : `Добавлено: ${title}`, { sev: 'ok' });
  };

  const cats = SETTINGS_CATS;
  const apkActive = isAndroidApk();

  const activeCat = cats.find((x) => x.id === cat);

  return (
    <div
      className="anim-backdrop fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-2 md:p-5"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Настройки"
        className="anim-modal w-full max-w-5xl h-[92dvh] max-h-full rounded-3xl bg-[var(--panel)] border border-[var(--bd)] shadow-2xl flex flex-col overflow-hidden"
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-[var(--bd)] shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <Settings className="w-6 h-6 text-[var(--blue)] shrink-0" />
            <div className="min-w-0">
              <h3 className="text-lg font-semibold truncate">Настройки</h3>
              <span className="text-xs text-[var(--muted)] truncate block">
                {activeCat?.label || 'Параметры лаунчера'}
              </span>
            </div>
          </div>

          <button
            onClick={onClose}
            aria-label="Закрыть настройки"
            className="grid place-items-center w-10 h-10 rounded-xl bg-[var(--panel2)] hover:opacity-80 shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body: Sidebar + Scrollable Content */}
        <div className="flex-1 min-h-0 flex flex-col md:flex-row overflow-hidden">
          <aside className="md:w-60 bg-[var(--bg)]/60 border-b md:border-b-0 md:border-r border-[var(--bd)] flex flex-col shrink-0">
            <nav
              aria-label="Разделы настроек"
              className="p-2.5 md:p-3 flex md:flex-col gap-1.5 overflow-x-auto md:overflow-y-auto md:flex-1 no-scrollbar"
            >
              {cats.map((c) => (
                <button
                  key={c.id}
                  onClick={() => setCat(c.id)}
                  className={`flex items-center gap-2.5 min-h-[44px] px-3.5 py-2.5 rounded-xl text-sm font-medium whitespace-nowrap transition-colors ${
                    cat === c.id
                      ? 'bg-[var(--blue)] text-[var(--onb)] shadow-sm'
                      : 'text-[var(--muted)] hover:bg-[var(--panel)] hover:text-[var(--text)]'
                  }`}
                >
                  {c.icon}
                  {c.label}
                </button>
              ))}
            </nav>
          </aside>

          {/* Main Content */}
          <div className="flex-1 flex flex-col min-w-0 min-h-0 bg-[var(--panel)]">
            <div className="hidden md:flex items-center gap-2.5 px-6 py-3.5 border-b border-[var(--bd)] shrink-0">
              <span className="text-[var(--blue)]">{activeCat?.icon}</span>
              <h4 className="text-base font-semibold">{activeCat?.label}</h4>
            </div>

            <div ref={contentScrollRef} className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-4 md:p-6">
              <div className="max-w-3xl mx-auto space-y-4 pb-4">
            {cat === 'view' && (
              <>
                <div className="p-4 rounded-2xl bg-[var(--panel2)] space-y-2">
                  <div className="flex justify-between text-sm">
                    <span>Яркость экрана</span>
                    <b className="tabular-nums">{prefs.bri}%</b>
                  </div>
                  <input
                    type="range"
                    min={30}
                    max={100}
                    value={prefs.bri}
                    onChange={(e) => setField('bri', Number(e.target.value))}
                    className="w-full accent-[var(--blue)]"
                  />
                </div>

                <ToggleRow
                  label="Автояркость по времени суток"
                  hint="Снижает яркость в вечерние и ночные часы"
                  checked={prefs.abri}
                  onChange={(v) => setField('abri', v)}
                />

                <div className="p-4 rounded-2xl bg-[var(--panel2)] space-y-2">
                  <label className="block text-sm font-medium">Имя водителя в приветствии</label>
                  <input
                    value={prefs.name}
                    maxLength={24}
                    onChange={(e) => setField('name', e.target.value)}
                    placeholder="Например: Алексей"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-[var(--field)] border border-[var(--bd)] text-sm"
                  />
                </div>

                <div className="p-4 rounded-2xl bg-[var(--panel2)] space-y-2.5">
                  <span className="block text-sm font-medium">Тема оформления</span>
                  <SegmentedSwitch
                    ariaLabel="Тема оформления"
                    fullWidth
                    value={prefs.theme}
                    onChange={(v) => setField('theme', v as ThemeMode)}
                    options={[
                      { value: 'dark', label: 'Тёмная' },
                      { value: 'light', label: 'Светлая' },
                      { value: 'auto', label: 'Авто' },
                    ]}
                  />
                </div>

                <div className="p-4 rounded-2xl bg-[var(--panel2)] space-y-2.5">
                  <span className="block text-sm font-medium">Акцентный цвет</span>
                  <div className="flex flex-wrap gap-2.5">
                    {ACCENTS.map(([name, hex], i) => (
                      <button
                        key={hex}
                        onClick={() => setField('acc', i)}
                        title={name}
                        aria-label={name}
                        className={`w-9 h-9 rounded-full transition-transform ${
                          prefs.acc === i ? 'ring-2 ring-white ring-offset-2 ring-offset-[var(--panel2)] scale-110' : ''
                        }`}
                        style={{ background: hex }}
                      />
                    ))}
                  </div>
                </div>

                <div className="p-4 rounded-2xl bg-[var(--panel2)] space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-medium">Размер шрифта</span>
                    <span className="text-xs font-medium text-[var(--blue)] tabular-nums">
                      {FONT_SCALE_PRESETS[prefs.fs]?.label ?? 'Мелкий'} · {FONT_SCALE_PRESETS[prefs.fs]?.pct ?? '85%'}
                    </span>
                  </div>
                  <SegmentedSwitch
                    ariaLabel="Размер шрифта"
                    fullWidth
                    value={prefs.fs}
                    onChange={(v) => setField('fs', v as FontSizeIdx)}
                    options={FONT_SCALE_PRESETS.map((preset) => ({
                      value: preset.idx,
                      label: preset.short,
                      sub: preset.pct,
                    }))}
                  />
                  <div className="p-3 rounded-xl bg-[var(--field)] border border-[var(--bd)] flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <b className="block text-sm font-semibold truncate">Пример интерфейса AutoDash</b>
                      <span className="block text-xs text-[var(--muted)] truncate">
                        Подписи меню, уведомления и подсказки маршрута
                      </span>
                    </div>
                    <span className="text-base font-bold tabular-nums shrink-0 text-[var(--blue)]">
                      64 км/ч
                    </span>
                  </div>
                </div>

                <div className="p-4 rounded-2xl bg-[var(--panel2)] space-y-2.5">
                  <span className="block text-sm font-medium">Шрифт интерфейса</span>
                  <SegmentedSwitch
                    ariaLabel="Шрифт интерфейса"
                    fullWidth
                    value={prefs.ff}
                    onChange={(v) => setField('ff', v as FontFamilyKey)}
                    options={[
                      { value: 'oswald', label: 'Oswald' },
                      { value: 'google', label: 'DM Sans' },
                      { value: 'noto', label: 'Noto Sans' },
                    ]}
                  />
                </div>

                <ToggleRow
                  label="Не выключать экран в поездке (Wake Lock)"
                  hint="Удерживает экран активным при открытом лаунчере"
                  checked={prefs.wakeLock}
                  onChange={(v) => setField('wakeLock', v)}
                />

                <div className="space-y-2.5 pt-1">
                  <h5 className="text-xs font-semibold uppercase tracking-wider text-[var(--muted)] px-1">
                    Производительность
                  </h5>
                  <div className="rounded-2xl bg-[var(--panel2)] divide-y divide-[var(--bd)] overflow-hidden">
                    <div className="p-4 flex flex-wrap items-center justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0 flex-1">
                        <div className="w-10 h-10 rounded-xl bg-[var(--field)] grid place-items-center text-[var(--muted)] shrink-0">
                          <Wand2 className="w-5 h-5" />
                        </div>
                        <div className="min-w-0">
                          <b className="block text-sm font-semibold">Эффекты</b>
                          <small className="block text-xs text-[var(--muted)]">
                            «Выключены» убирают размытие, свечение, анимации и тени текста
                          </small>
                        </div>
                      </div>
                      <SegmentedSwitch
                        ariaLabel="Режим эффектов"
                        size="sm"
                        value={prefs.effects || 'auto'}
                        onChange={(v) => setField('effects', v as EffectsMode)}
                        className="shrink-0"
                        options={[
                          { value: 'auto', label: 'Авто' },
                          { value: 'on', label: 'Вкл' },
                          { value: 'off', label: 'Выкл' },
                        ]}
                      />
                    </div>

                    <div className="p-4 flex flex-wrap items-center justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0 flex-1">
                        <div className="w-10 h-10 rounded-xl bg-[var(--field)] grid place-items-center text-[var(--muted)] shrink-0">
                          <Gauge className="w-5 h-5" />
                        </div>
                        <div className="min-w-0">
                          <b className="block text-sm font-semibold">Проверка скорости</b>
                          <p className="text-xs text-[var(--muted)] leading-relaxed">
                            «Авто» замеряет частоту кадров и предложит отключить эффекты, если устройство тормозит.
                            {prefs.lastFps != null && (
                              <>
                                {' '}
                                <strong className="font-semibold text-[var(--text)]">
                                  Последний замер: {prefs.lastFps} кадров/с ({classifyFps(prefs.lastFps).label}).
                                </strong>
                              </>
                            )}
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={fpsTesting}
                        onClick={async () => {
                          setFpsTesting(true);
                          const fps = await measureFps(1200);
                          setFpsTesting(false);
                          const res = classifyFps(fps);
                          onUpdatePrefs((p) => ({ ...p, lastFps: fps }));
                          onToast(`Замер: ${fps} кадров/с (${res.label})`, {
                            sev: res.low ? 'warn' : 'ok',
                          });
                        }}
                        className="px-4 py-2.5 rounded-xl bg-[var(--field)] hover:brightness-110 border border-[var(--bd)] text-xs font-semibold uppercase tracking-wider transition-colors disabled:opacity-60 shrink-0"
                      >
                        {fpsTesting ? 'Замер…' : 'Проверить'}
                      </button>
                    </div>

                    {prefs.lastFps != null && classifyFps(prefs.lastFps).low && prefs.effects !== 'off' && (
                      <div className="px-4 py-3 bg-[#f5c02e]/10 flex flex-wrap items-center justify-between gap-2.5">
                        <span className="text-xs text-[#f5c02e] font-medium">
                          Низкая частота кадров ({prefs.lastFps} кадров/с). Рекомендуется отключить эффекты для плавности.
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            setField('effects', 'off');
                            onToast('Эффекты отключены', { sev: 'ok' });
                          }}
                          className="px-3 py-1.5 rounded-lg bg-[#f5c02e] text-[#141720] text-xs font-semibold shrink-0 hover:brightness-105"
                        >
                          Отключить эффекты
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              </>
            )}

            {cat === 'bar' && (() => {
              const iconOrder = prefs.st.iconOrder?.length ? prefs.st.iconOrder : DEFAULT_STATUS_BAR_ICON_ORDER;
              const hiddenSet = new Set<StatusBarIconId>(prefs.st.hiddenIcons || []);

              const toggleBarIcon = (id: StatusBarIconId) => {
                onUpdatePrefs((p) => {
                  const curHidden = new Set<StatusBarIconId>(p.st.hiddenIcons || []);
                  const nextVisible = curHidden.has(id);
                  if (nextVisible) curHidden.delete(id);
                  else curHidden.add(id);
                  return {
                    ...p,
                    st: {
                      ...p.st,
                      hiddenIcons: Array.from(curHidden),
                      ...(id === 'alerts' ? { bl: nextVisible ? 1 : 0 } : {}),
                      ...(id === 'wakelock' ? { wk: nextVisible ? 1 : 0 } : {}),
                      ...(id === 'theme' ? { th: nextVisible ? 1 : 0 } : {}),
                      ...(id === 'wifi' ? { wf: nextVisible ? 0 : 2 } : {}),
                      ...(id === 'bt' ? { bt: nextVisible ? 0 : 2 } : {}),
                      ...(id === 'data' ? { md: nextVisible ? 1 : 2 } : {}),
                      ...(id === 'hotspot' ? { hs: nextVisible ? 0 : 1 } : {}),
                    },
                  };
                });
              };

              const moveBarIcon = (fromId: StatusBarIconId, toId: StatusBarIconId) => {
                if (fromId === toId) return;
                onUpdatePrefs((p) => {
                  const list = (p.st.iconOrder?.length ? p.st.iconOrder : DEFAULT_STATUS_BAR_ICON_ORDER).slice();
                  const fromIdx = list.indexOf(fromId);
                  const toIdx = list.indexOf(toId);
                  if (fromIdx < 0 || toIdx < 0) return p;
                  const [item] = list.splice(fromIdx, 1);
                  list.splice(toIdx, 0, item);
                  return {
                    ...p,
                    st: {
                      ...p.st,
                      iconOrder: list,
                    },
                  };
                });
              };

              const clearDragHandlers = () => {
                if (dragHoldTimerRef.current) {
                  clearTimeout(dragHoldTimerRef.current);
                  dragHoldTimerRef.current = null;
                }
                dragStartRef.current = null;
                dragActiveRef.current = null;
                setDragIconId(null);
              };

              const handleIconPointerDown = (id: StatusBarIconId, e: React.PointerEvent) => {
                if (!iconEditMode) return;
                if (e.button !== 0 && e.pointerType === 'mouse') return;
                clearDragHandlers();
                dragStartRef.current = { x: e.clientX, y: e.clientY, id };

                dragHoldTimerRef.current = setTimeout(() => {
                  dragActiveRef.current = id;
                  setDragIconId(id);
                  suppressNextClickRef.current = true;
                }, 120);

                const cleanupListeners = () => {
                  window.removeEventListener('pointermove', onMove);
                  window.removeEventListener('pointerup', onUp);
                  window.removeEventListener('pointercancel', onUp);
                };

                const onMove = (ev: PointerEvent) => {
                  const start = dragStartRef.current;
                  if (!start) return;
                  if (!dragActiveRef.current) {
                    const dist = Math.hypot(ev.clientX - start.x, ev.clientY - start.y);
                    if (dist > 5) {
                      if (dragHoldTimerRef.current) {
                        clearTimeout(dragHoldTimerRef.current);
                        dragHoldTimerRef.current = null;
                      }
                      dragActiveRef.current = start.id;
                      setDragIconId(start.id);
                      suppressNextClickRef.current = true;
                    }
                  }
                  if (dragActiveRef.current) {
                    const el = document.elementFromPoint(ev.clientX, ev.clientY);
                    const targetEl = el?.closest('[data-sb-icon-id]') as HTMLElement | null;
                    const overId = targetEl?.dataset.sbIconId as StatusBarIconId | undefined;
                    if (overId && overId !== dragActiveRef.current) {
                      moveBarIcon(dragActiveRef.current, overId);
                    }
                  }
                };

                const onUp = () => {
                  cleanupListeners();
                  const wasDragging = Boolean(dragActiveRef.current);
                  clearDragHandlers();
                  if (wasDragging) {
                    setTimeout(() => {
                      suppressNextClickRef.current = false;
                    }, 80);
                  }
                };

                window.addEventListener('pointermove', onMove);
                window.addEventListener('pointerup', onUp);
                window.addEventListener('pointercancel', onUp);
              };

              return (
              <>
                <SegmentedSwitch
                  ariaLabel="Подкатегории строки состояния"
                  fullWidth
                  size="sm"
                  value={barSubCat}
                  onChange={(v) => setBarSubCat(v as 'general' | 'icons')}
                  options={[
                    { value: 'general', label: 'Дата и время' },
                    { value: 'icons', label: 'Настройка значков' },
                  ]}
                />

                {barSubCat === 'general' ? (
                  <>
                    <div className="p-4 rounded-2xl bg-[var(--panel2)] flex flex-wrap items-center justify-between gap-3">
                      <span className="text-sm font-medium">Формат времени</span>
                      <SegmentedSwitch
                        ariaLabel="Формат времени"
                        value={prefs.tf}
                        onChange={(v) => setField('tf', v as TimeFormatMode)}
                        className="min-w-[216px]"
                        options={[
                          { value: 'auto', label: 'Авто' },
                          { value: '24', label: '24ч' },
                          { value: '12', label: '12ч' },
                        ]}
                      />
                    </div>

                    <div className="p-4 rounded-2xl bg-[var(--panel2)] space-y-2.5">
                      <span className="block text-sm font-medium">Отображение даты</span>
                      <SegmentedSwitch
                        ariaLabel="Отображение даты"
                        fullWidth
                        size="sm"
                        value={prefs.st.dt}
                        onChange={(v) => onUpdatePrefs((p) => ({ ...p, st: { ...p.st, dt: Number(v) } }))}
                        options={[
                          { value: 0, label: 'Дата и день' },
                          { value: 1, label: 'Только день' },
                          { value: 2, label: 'Только дата' },
                          { value: 3, label: 'Скрыть' },
                        ]}
                      />
                    </div>

                    <ToggleRow
                      label="Показывать часы"
                      checked={!!prefs.st.clk}
                      onChange={(v) => onUpdatePrefs((p) => ({ ...p, st: { ...p.st, clk: v ? 1 : 0 } }))}
                    />
                    <ToggleRow
                      label="Секунды в часах"
                      checked={!!prefs.st.sc}
                      onChange={(v) => onUpdatePrefs((p) => ({ ...p, st: { ...p.st, sc: v ? 1 : 0 } }))}
                    />
                    <ToggleRow
                      label="Название города рядом с погодой"
                      checked={!!prefs.st.wc}
                      onChange={(v) => onUpdatePrefs((p) => ({ ...p, st: { ...p.st, wc: v ? 1 : 0 } }))}
                    />
                  </>
                ) : (
                  <div className="space-y-4">
                    <div className="grid grid-cols-2 gap-2.5">
                      <button
                        type="button"
                        onClick={() => {
                          clearDragHandlers();
                          setIconEditMode((v) => !v);
                        }}
                        className={`inline-flex items-center justify-center gap-2 min-h-[48px] px-4 py-3 rounded-2xl text-sm font-semibold transition-colors ${
                          iconEditMode
                            ? 'bg-[var(--blue)] text-[var(--onb)] shadow-sm'
                            : 'bg-[var(--panel2)] border border-[var(--bd)] text-[var(--text)] hover:border-[var(--blue)]'
                        }`}
                      >
                        {iconEditMode ? (
                          <>
                            <Check className="w-4 h-4" />
                            Готово
                          </>
                        ) : (
                          <>
                            <ArrowUpDown className="w-4 h-4" />
                            Порядок
                          </>
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          clearDragHandlers();
                          setIconEditMode(false);
                          onUpdatePrefs((p) => ({
                            ...p,
                            st: {
                              ...p.st,
                              iconOrder: DEFAULT_STATUS_BAR_ICON_ORDER.slice(),
                              hiddenIcons: DEFAULT_STATUS_BAR_HIDDEN_ICONS.slice(),
                              hs: 1,
                              bl: 1,
                              wk: 0,
                              th: 1,
                              wf: 0,
                              bt: 0,
                              md: 1,
                            },
                          }));
                          onToast('Порядок и состав значков сброшены', { sev: 'info' });
                        }}
                        className="inline-flex items-center justify-center gap-2 min-h-[48px] px-4 py-3 rounded-2xl bg-[var(--panel2)] border border-[var(--bd)] text-sm font-medium text-[var(--muted)] hover:text-[var(--text)] transition-colors"
                      >
                        <RotateCcw className="w-4 h-4" />
                        Сбросить
                      </button>
                    </div>

                    {(() => {
                      const activeOrder = iconOrder.filter((id) => !hiddenSet.has(id) && STATUS_ICON_META[id]);
                      const systemIds = iconOrder.filter((id) => STATUS_ICON_META[id]?.group === 'system');
                      const obdIds = iconOrder.filter((id) => STATUS_ICON_META[id]?.group === 'obd');

                      const renderIconGroup = (title: string, ids: StatusBarIconId[]) => {
                        const enabledCount = ids.filter((id) => !hiddenSet.has(id)).length;
                        return (
                          <div className="space-y-2.5">
                            <div className="flex items-center justify-between px-1">
                              <h5 className="text-xs font-semibold uppercase tracking-wider text-[var(--muted)]">
                                {title}
                              </h5>
                              <span className="text-xs text-[var(--muted)] tabular-nums">
                                {enabledCount} / {ids.length}
                              </span>
                            </div>
                            <div
                              className={`grid grid-cols-2 sm:grid-cols-3 gap-2.5 select-none ${
                                iconEditMode ? 'touch-none' : 'touch-pan-y'
                              }`}
                            >
                              {ids.map((id) => {
                                const meta = STATUS_ICON_META[id];
                                if (!meta) return null;
                                const enabled = !hiddenSet.has(id);
                                const isDragging = dragIconId === id;
                                return (
                                  <button
                                    key={id}
                                    type="button"
                                    data-sb-icon-id={id}
                                    onPointerDown={(e) => handleIconPointerDown(id, e)}
                                    onClick={() => {
                                      if (suppressNextClickRef.current || iconEditMode) return;
                                      toggleBarIcon(id);
                                    }}
                                    aria-pressed={enabled}
                                    className={`flex items-center gap-3 min-h-[64px] px-4 py-3 rounded-2xl border text-left transition-all ${
                                      iconEditMode ? 'cursor-grab active:cursor-grabbing' : 'cursor-pointer'
                                    } ${
                                      isDragging
                                        ? 'scale-[1.04] ring-2 ring-[var(--blue)] shadow-2xl z-10 bg-[var(--panel2)] border-[var(--blue)] text-[var(--text)]'
                                        : enabled
                                        ? `bg-[var(--panel2)] ${
                                            iconEditMode ? 'border-dashed border-[var(--blue)]/55' : 'border-[var(--bd)]'
                                          } text-[var(--text)] hover:brightness-105`
                                        : `bg-[var(--bg)]/75 ${
                                            iconEditMode ? 'border-dashed border-[var(--bd)]/70' : 'border-transparent'
                                          } text-[var(--dim)] opacity-70 hover:opacity-90`
                                    }`}
                                  >
                                    <span className={enabled ? 'text-[var(--text)]' : 'text-[var(--dim)]'}>
                                      {meta.icon}
                                    </span>
                                    <span className="flex-1 min-w-0 text-xs sm:text-sm font-medium leading-tight">
                                      {meta.label}
                                    </span>
                                    {iconEditMode && (
                                      <GripVertical className="w-4 h-4 shrink-0 text-[var(--muted)]" />
                                    )}
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        );
                      };

                      return (
                        <div className="space-y-5">
                          <div className="p-3 rounded-2xl bg-[var(--bg)]/70 border border-[var(--bd)] space-y-2">
                            <div className="flex items-center justify-between text-[0.7rem] uppercase tracking-wider text-[var(--muted)]">
                              <span>Текущий порядок в строке</span>
                              <span className="tabular-nums">{activeOrder.length} активн.</span>
                            </div>
                            {activeOrder.length > 0 ? (
                              <div className="flex items-center gap-3 overflow-x-auto no-scrollbar py-0.5 text-[var(--text)]">
                                {activeOrder.map((id) => (
                                  <span
                                    key={id}
                                    title={STATUS_ICON_META[id].label}
                                    className="inline-flex items-center shrink-0 opacity-90"
                                  >
                                    {STATUS_ICON_META[id].icon}
                                  </span>
                                ))}
                              </div>
                            ) : (
                              <p className="text-xs text-[var(--dim)]">Все значки скрыты</p>
                            )}
                          </div>

                          {renderIconGroup('Системные', systemIds)}
                          {renderIconGroup('OBD показатели', obdIds)}
                        </div>
                      );
                    })()}

                    <p className="text-xs text-[var(--muted)] px-1">
                      Нажмите на карточку, чтобы включить или скрыть значок в строке состояния. Для изменения порядка нажмите кнопку «Порядок».
                    </p>
                  </div>
                )}
              </>
              );
            })()}

            {cat === 'wx' && (() => {
              const envKey = getEnvGoogleMapsApiKey();
              const hasEnvKey = isValidMapsApiKey(envKey);
              const hasUserKey = isValidMapsApiKey(prefs.map.apiKey);
              const googleSdkLoaded = Boolean(
                typeof window !== 'undefined' && (window as unknown as { google?: { maps?: unknown } }).google?.maps
              );

              const handleSaveApiKey = (e: React.FormEvent) => {
                e.preventDefault();
                const cleaned = apiKeyInput.trim();
                if (cleaned && cleaned.length < 12) {
                  onToast('Ключ выглядит слишком коротким — проверьте формат AIza…', { sev: 'warn' });
                  return;
                }
                onUpdatePrefs((p) => ({
                  ...p,
                  map: {
                    ...p.map,
                    apiKey: cleaned,
                    provider: cleaned && p.map.provider === 'leaflet' ? 'auto' : p.map.provider,
                  },
                }));
                if (googleSdkLoaded) {
                  setNeedsReloadForMaps(true);
                  onToast('API-ключ сохранён. Нажмите «Перезагрузить», чтобы применить.', { sev: 'ok' });
                } else {
                  onToast(cleaned ? 'Google Maps API-ключ сохранён' : 'Пользовательский ключ удалён', { sev: 'ok' });
                }
              };

              const handleResetApiKey = () => {
                setApiKeyInput('');
                onUpdatePrefs((p) => ({
                  ...p,
                  map: { ...p.map, apiKey: '' },
                }));
                if (googleSdkLoaded) {
                  setNeedsReloadForMaps(true);
                }
                onToast(
                  hasEnvKey ? 'Восстановлен встроенный ключ окружения' : 'Пользовательский ключ удалён',
                  { sev: 'info' }
                );
              };

              const simpleModeValue =
                prefs.map.provider === 'offline' || prefs.map.offlinePreferEvenOnline
                  ? 'offline'
                  : (hasUserKey || hasEnvKey) && prefs.map.provider === 'google'
                  ? 'google'
                  : prefs.map.osmTileSource === 'carto' || prefs.map.osmTileSource === 'custom'
                  ? 'carto'
                  : 'vector';

              return (
              <>
                {/* Main Map Style & Day/Night Card (Zero API keys needed) */}
                <div className="p-4 rounded-2xl bg-[var(--panel2)] space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <MapIcon className="w-4 h-4 text-[var(--blue)] shrink-0" />
                      <span className="text-sm font-semibold">Карта на главном экране</span>
                    </div>
                    <span className="text-xs text-[var(--muted)]">
                      {simpleModeValue === 'offline'
                        ? prefs.map.offlineFile
                          ? `Офлайн · ${prefs.map.offlineFile.name}`
                          : `Офлайн-кэш (${offlineCacheStats.count})`
                        : simpleModeValue === 'google'
                        ? 'Google Карты'
                        : simpleModeValue === 'carto'
                        ? '2D Классика (ArcGIS)'
                        : '3D Вектор (бесплатно)'}
                    </span>
                  </div>

                  <SegmentedSwitch
                    ariaLabel="Режим карты"
                    fullWidth
                    size="sm"
                    value={simpleModeValue}
                    onChange={(mode: string) => {
                      if (mode === 'vector') {
                        onUpdatePrefs((p) => ({
                          ...p,
                          map: {
                            ...p.map,
                            provider: 'auto',
                            osmTileSource: 'openfreemap',
                            offlinePreferEvenOnline: false,
                          },
                        }));
                      } else if (mode === 'carto') {
                        onUpdatePrefs((p) => ({
                          ...p,
                          map: {
                            ...p.map,
                            provider: 'leaflet',
                            osmTileSource: 'carto',
                            offlinePreferEvenOnline: false,
                          },
                        }));
                      } else if (mode === 'offline') {
                        if (!prefs.map.offlineFile && offlineCacheStats.count === 0) {
                          onToast('Выберите файл .pmtiles или скачайте область ниже', { sev: 'info' });
                        }
                        onUpdatePrefs((p) => ({
                          ...p,
                          map: { ...p.map, provider: 'offline', offlinePreferEvenOnline: true },
                        }));
                      } else if (mode === 'google') {
                        if (!hasUserKey && !hasEnvKey) {
                          setShowAdvancedMap(true);
                          onToast('Введите платный Google Maps API-ключ в разделе «Дополнительно» ниже', {
                            sev: 'warn',
                          });
                          return;
                        }
                        onUpdatePrefs((p) => ({
                          ...p,
                          map: { ...p.map, provider: 'google', offlinePreferEvenOnline: false },
                        }));
                      }
                    }}
                    options={[
                      { value: 'vector', label: '3D Вектор' },
                      { value: 'carto', label: '2D Карта' },
                      { value: 'offline', label: 'Офлайн' },
                      ...(hasUserKey || hasEnvKey ? [{ value: 'google', label: 'Google' }] : []),
                    ]}
                  />

                  <div className="space-y-2 pt-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs text-[var(--muted)] font-medium">Ночной режим карты</span>
                      <span className="text-xs text-[var(--muted)]">
                        {prefs.map.colorMode === 'dark'
                          ? 'Всегда тёмная'
                          : prefs.map.colorMode === 'light'
                          ? 'Всегда светлая'
                          : 'Как тема интерфейса'}
                      </span>
                    </div>
                    <SegmentedSwitch
                      ariaLabel="Ночной режим карты"
                      fullWidth
                      size="sm"
                      value={(prefs.map.colorMode ?? 'auto') as MapColorMode}
                      onChange={(k: MapColorMode) =>
                        onUpdatePrefs((p) => ({ ...p, map: { ...p.map, colorMode: k } }))
                      }
                      options={[
                        { value: 'auto' as MapColorMode, label: 'Авто' },
                        { value: 'dark' as MapColorMode, label: 'Ночь' },
                        { value: 'light' as MapColorMode, label: 'День' },
                      ]}
                    />
                  </div>

                  {simpleModeValue === 'vector' && (
                    <ToggleRow
                      label="3D-перспектива и объёмные здания"
                      hint="Наклон камеры по курсу движения и 3D-дома (без API-ключей)"
                      checked={prefs.map.view3D ?? true}
                      onChange={(v) =>
                        onUpdatePrefs((p) => ({ ...p, map: { ...p.map, view3D: v } }))
                      }
                    />
                  )}
                </div>

                {/* Offline Map Section */}
                {(() => {
                  const targetCity = activeCity || prefs.wc || prefs.wa || DEFAULT_CITY;
                  const targetLat = gpsCoords?.lat ?? targetCity.la;
                  const targetLon = gpsCoords?.lon ?? targetCity.lo;
                  const targetLabel = gpsCoords ? 'Текущая GPS-позиция' : targetCity.n;
                  const estTiles = enumerateAreaTiles(targetLat, targetLon, offlineRadiusKm, 9, 15).length;
                  const hasLegacyCache =
                    offlineCacheStats.count > 0 && (!offlineCacheMeta || offlineCacheMeta.source === 'carto');

                  const handlePickOfflineFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
                    const file = e.target.files?.[0];
                    e.target.value = '';
                    if (!file) return;
                    const lower = file.name.toLowerCase();
                    if (lower.endsWith('.map')) {
                      onToast(
                        'Формат Mapsforge (.map) требует нативного Java-движка. Выберите файл .pmtiles или скачайте область ниже.',
                        { sev: 'warn' }
                      );
                      setShowOfflineInfo(true);
                      return;
                    }
                    try {
                      const { meta, persisted } = await saveOfflinePmtilesFile(file);
                      onUpdatePrefs((p) => ({
                        ...p,
                        map: {
                          ...p.map,
                          offlineFile: meta,
                          offlinePreferEvenOnline: true,
                        },
                      }));
                      onToast(
                        persisted
                          ? `Офлайн-карта «${meta.name}» подключена и сохранена`
                          : `Офлайн-карта «${meta.name}» подключена на текущую сессию`,
                        { sev: 'ok' }
                      );
                    } catch {
                      onToast('Не удалось прочитать файл карты — нужен корректный архив .pmtiles', { sev: 'bad' });
                    }
                  };

                  const handleDownloadRegion = async () => {
                    if (offlineAbortRef.current) return;
                    const ac = new AbortController();
                    offlineAbortRef.current = ac;
                    setOfflineDlProgress({ done: 0, total: estTiles });

                    let urlTemplate = DEFAULT_OFFLINE_RASTER_URL;
                    if (
                      prefs.map.osmTileSource === 'custom' &&
                      prefs.map.osmCustomTileUrl.includes('{z}') &&
                      prefs.map.osmCustomTileUrl.includes('{x}') &&
                      prefs.map.osmCustomTileUrl.includes('{y}')
                    ) {
                      urlTemplate = prefs.map.osmCustomTileUrl.replace(
                        /\{apiKey\}|\{apikey\}/g,
                        encodeURIComponent(prefs.map.osmTileApiKey)
                      );
                    }

                    const res = await downloadOfflineAreaTiles({
                      lat: targetLat,
                      lon: targetLon,
                      radiusKm: offlineRadiusKm,
                      tileUrlTemplate: urlTemplate,
                      forceReplaceOld: hasLegacyCache,
                      signal: ac.signal,
                      onProgress: ({ done, total }) => setOfflineDlProgress({ done, total }),
                    });

                    offlineAbortRef.current = null;
                    setOfflineDlProgress(null);
                    refreshOfflineStats();
                    if (ac.signal.aborted) {
                      onToast(`Загрузка остановлена (сохранено ${res.downloaded})`, { sev: 'info' });
                    } else {
                      onToast(`Скачано ${res.downloaded} тайлов вокруг точки «${targetLabel}»`, {
                        sev: res.failed > res.downloaded ? 'warn' : 'ok',
                      });
                    }
                  };

                  return (
                    <div className="p-4 rounded-2xl bg-[var(--panel2)] space-y-3.5">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <HardDrive className="w-4 h-4 text-[var(--blue)] shrink-0" />
                          <span className="text-sm font-semibold">Офлайн-карта (без интернета)</span>
                        </div>
                        <button
                          type="button"
                          onClick={() => setShowOfflineInfo(true)}
                          className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--blue)] hover:underline"
                        >
                          <Info className="w-3.5 h-3.5" />
                          <span>Инструкция</span>
                        </button>
                      </div>

                      {hasLegacyCache && (
                        <div className="p-3 rounded-xl bg-[#f5b041]/10 border border-[#f5b041]/40 text-xs text-[var(--text)] leading-relaxed">
                          Старый кэш ({offlineCacheStats.count} тайлов) мог загрузиться с устаревшего сервера (OSM/CARTO). Нажмите <b>«Скачать»</b>, чтобы заменить его рабочими картами без API-ключей.
                        </div>
                      )}

                      <div className="p-3 rounded-xl bg-[var(--field)] border border-[var(--bd)] space-y-2.5">
                        <div>
                          <span className="block text-xs sm:text-sm font-medium">Скачать область вокруг авто (2D кэш)</span>
                          <small className="text-xs text-[var(--muted)]">
                            Центр: {targetLabel} · В кэше: {offlineCacheStats.count} тайлов (
                            {(offlineCacheStats.bytes / (1024 * 1024)).toFixed(1)} МБ)
                          </small>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          <SegmentedSwitch
                            ariaLabel="Радиус офлайн-карты"
                            fullWidth
                            size="sm"
                            disabled={Boolean(offlineDlProgress)}
                            value={offlineRadiusKm}
                            onChange={(km) => setOfflineRadiusKm(km as 5 | 15 | 25)}
                            className="flex-1 min-w-[180px]"
                            options={[
                              { value: 5, label: '5 км' },
                              { value: 15, label: '15 км' },
                              { value: 25, label: '25 км' },
                            ]}
                          />

                          {offlineDlProgress ? (
                            <button
                              type="button"
                              onClick={() => offlineAbortRef.current?.abort()}
                              className="px-3.5 py-2 min-h-[38px] rounded-xl bg-[#ff5a5f] text-white text-xs font-medium shrink-0"
                            >
                              Отмена ({offlineDlProgress.done}/{offlineDlProgress.total})
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={handleDownloadRegion}
                              className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[38px] rounded-xl bg-[var(--blue)] text-[var(--onb)] text-xs font-medium shrink-0"
                            >
                              <Download className="w-3.5 h-3.5" />
                              <span>{hasLegacyCache ? 'Обновить кэш' : `Скачать (~${estTiles})`}</span>
                            </button>
                          )}

                          {offlineCacheStats.count > 0 && !offlineDlProgress && (
                            <button
                              type="button"
                              onClick={async () => {
                                await clearOfflineTilesCache();
                                refreshOfflineStats();
                                onToast('Офлайн-кэш карты очищен', { sev: 'info' });
                              }}
                              aria-label="Очистить кэш карты"
                              className="p-2 min-h-[38px] min-w-[38px] grid place-items-center rounded-xl bg-[var(--panel2)] text-[#ff5a5f] hover:opacity-80"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </div>

                        {offlineDlProgress && (
                          <div className="h-1.5 rounded-full bg-[var(--panel2)] overflow-hidden">
                            <div
                              className="h-full bg-[var(--blue)] transition-all"
                              style={{
                                width: `${Math.min(100, Math.round((offlineDlProgress.done / Math.max(1, offlineDlProgress.total)) * 100))}%`,
                              }}
                            />
                          </div>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2.5 p-3 rounded-xl bg-[var(--field)] border border-[var(--bd)]">
                        <div className="min-w-0 flex-1">
                          <b className="block text-xs sm:text-sm font-medium truncate">
                            {prefs.map.offlineFile ? prefs.map.offlineFile.name : 'Файл офлайн-карты (.pmtiles)'}
                          </b>
                          <span className="block text-xs text-[var(--muted)] mt-0.5">
                            {prefs.map.offlineFile
                              ? `${(prefs.map.offlineFile.size / (1024 * 1024)).toFixed(1)} МБ · ${
                                  prefs.map.offlineFile.tileType === 'mvt' ? 'Векторная' : 'Растровая'
                                } · z${prefs.map.offlineFile.minZoom}–${prefs.map.offlineFile.maxZoom}`
                              : 'Опционально: загрузка карты региона одним файлом с USB'}
                          </span>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <input
                            ref={offlineMapInputRef}
                            type="file"
                            accept=".pmtiles,.map"
                            onChange={handlePickOfflineFile}
                            className="hidden"
                          />
                          <button
                            type="button"
                            onClick={() => offlineMapInputRef.current?.click()}
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] rounded-xl bg-[var(--panel2)] text-[var(--text)] border border-[var(--bd)] text-xs font-medium hover:opacity-90"
                          >
                            <FolderOpen className="w-3.5 h-3.5" />
                            <span>{prefs.map.offlineFile ? 'Заменить' : 'Выбрать файл'}</span>
                          </button>
                          {prefs.map.offlineFile && (
                            <button
                              type="button"
                              onClick={async () => {
                                await clearOfflinePmtiles();
                                onUpdatePrefs((p) => ({
                                  ...p,
                                  map: { ...p.map, offlineFile: null },
                                }));
                                onToast('Файл офлайн-карты удалён', { sev: 'info' });
                              }}
                              aria-label="Удалить файл офлайн-карты"
                              className="p-2 min-h-[40px] min-w-[40px] grid place-items-center rounded-xl bg-[var(--panel2)] text-[#ff5a5f] hover:opacity-80"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      </div>

                      <p className="text-xs text-[var(--muted)] leading-relaxed">
                        При наличии интернета используется онлайн-карта 3D, а при обрыве связи автоматически включается скачанный офлайн-кэш или файл .pmtiles.
                      </p>
                    </div>
                  );
                })()}

                {/* Quick Map Button Selector */}
                <div className="p-4 rounded-2xl bg-[var(--panel2)] space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Navigation className="w-4 h-4 text-[var(--blue)] shrink-0" />
                      <span className="text-sm font-semibold">Внешний навигатор для кнопки «Карты»</span>
                    </div>
                    <span className="text-xs text-[var(--muted)] truncate">
                      {getQuickMapOption(prefs.map.quickMapApp).label}
                    </span>
                  </div>

                  <SegmentedSwitch
                    ariaLabel="Быстрая кнопка Карты"
                    fullWidth
                    size="sm"
                    value={prefs.map.quickMapApp}
                    onChange={(id) => {
                      const opt = getQuickMapOption(id);
                      onUpdatePrefs((p) => ({ ...p, map: { ...p.map, quickMapApp: id } }));
                      onToast(`Быстрая кнопка «Карты»: ${opt.label}`, { sev: 'info' });
                    }}
                    options={QUICK_MAP_APPS.map((opt) => ({
                      value: opt.id,
                      label: opt.label,
                      title: opt.label,
                    }))}
                  />
                </div>

                {/* Collapsed Advanced / Custom API Keys Section */}
                <div className="rounded-2xl bg-[var(--panel2)] overflow-hidden">
                  <button
                    type="button"
                    onClick={() => setShowAdvancedMap((v) => !v)}
                    aria-expanded={showAdvancedMap}
                    className="w-full flex items-center justify-between gap-3 p-4 text-left hover:bg-[var(--field)]/40 transition-colors"
                  >
                    <div className="flex items-center gap-2">
                      <KeyRound className="w-4 h-4 text-[var(--muted)] shrink-0" />
                      <div>
                        <span className="block text-sm font-medium">Дополнительно: свои ключи API и URL тайлов</span>
                        <small className="text-xs text-[var(--muted)]">
                          Необязательно — только если нужен Google Maps API, OpenRouteService или свой сервер карт
                        </small>
                      </div>
                    </div>
                    {showAdvancedMap ? <ChevronUp className="w-4 h-4 shrink-0" /> : <ChevronDown className="w-4 h-4 shrink-0" />}
                  </button>

                  {showAdvancedMap && (
                    <div className="px-4 pb-4 space-y-4 border-t border-[var(--bd)]/50 pt-3.5">
                      {/* Custom Tile URL */}
                      <div className="space-y-2">
                        <span className="block text-xs text-[var(--muted)] font-medium">Источник растровых тайлов (2D режим)</span>
                        <SegmentedSwitch
                          ariaLabel="Источник тайлов"
                          fullWidth
                          size="sm"
                          value={prefs.map.osmTileSource}
                          onChange={(k: OsmTileSource) =>
                            onUpdatePrefs((p) => ({ ...p, map: { ...p.map, osmTileSource: k } }))
                          }
                          options={[
                            { value: 'openfreemap' as OsmTileSource, label: 'OpenFreeMap 3D' },
                            { value: 'carto' as OsmTileSource, label: 'ArcGIS 2D' },
                            { value: 'custom' as OsmTileSource, label: 'Свой URL' },
                          ]}
                        />

                        {prefs.map.osmTileSource === 'custom' && (
                          <form
                            onSubmit={(e) => {
                              e.preventDefault();
                              const cleanedUrl = osmCustomUrlInput.trim();
                              if (cleanedUrl && (!cleanedUrl.includes('{z}') || !cleanedUrl.includes('{x}') || !cleanedUrl.includes('{y}'))) {
                                onToast('Шаблон URL должен содержать {z}, {x} и {y}', { sev: 'warn' });
                                return;
                              }
                              onUpdatePrefs((p) => ({
                                ...p,
                                map: {
                                  ...p.map,
                                  osmCustomTileUrl: cleanedUrl,
                                  osmTileApiKey: osmTileKeyInput.trim(),
                                },
                              }));
                              onToast('Свой источник тайлов сохранён', { sev: 'ok' });
                            }}
                            className="space-y-2 p-3 rounded-xl bg-[var(--field)] border border-[var(--bd)]"
                          >
                            <input
                              value={osmCustomUrlInput}
                              onChange={(e) => setOsmCustomUrlInput(e.target.value)}
                              placeholder="https://api.maptiler.com/maps/streets-v2/256/{z}/{x}/{y}.png?key={apiKey}"
                              spellCheck={false}
                              className="w-full px-3 py-2 rounded-xl bg-[var(--panel2)] border border-[var(--bd)] text-xs font-mono outline-none focus:border-[var(--blue)]"
                            />
                            <div className="flex flex-wrap sm:flex-nowrap gap-2">
                              <div className="flex-1 min-w-[180px] flex items-center gap-1.5 px-3 rounded-xl bg-[var(--panel2)] border border-[var(--bd)]">
                                <input
                                  type={showOsmTileKey ? 'text' : 'password'}
                                  value={osmTileKeyInput}
                                  onChange={(e) => setOsmTileKeyInput(e.target.value)}
                                  placeholder="API-ключ провайдера тайлов (необязательно)"
                                  autoComplete="off"
                                  spellCheck={false}
                                  className="w-full py-2 bg-transparent text-xs font-mono outline-none placeholder:font-sans placeholder:text-[var(--muted)]"
                                />
                                <button
                                  type="button"
                                  onClick={() => setShowOsmTileKey((v) => !v)}
                                  className="p-1 text-[var(--muted)] hover:text-[var(--text)]"
                                >
                                  {showOsmTileKey ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                                </button>
                              </div>
                              <button
                                type="submit"
                                className="px-3.5 py-2 rounded-xl bg-[var(--blue)] text-[var(--onb)] text-xs font-medium shrink-0"
                              >
                                Применить
                              </button>
                            </div>
                          </form>
                        )}
                      </div>

                      {/* OpenRouteService API Key */}
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          const cleaned = osmOrsKeyInput.trim();
                          onUpdatePrefs((p) => ({
                            ...p,
                            map: { ...p.map, osmOrsApiKey: cleaned },
                          }));
                          onToast(
                            cleaned
                              ? 'OpenRouteService API-ключ сохранён'
                              : 'Ключ OpenRouteService удалён (используется бесплатный OSRM/Photon)',
                            { sev: 'ok' }
                          );
                        }}
                        className="space-y-2 pt-2 border-t border-[var(--bd)]/60"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <label htmlFor="osm-ors-key-input" className="text-xs font-medium text-[var(--muted)]">
                            OpenRouteService API-ключ (альтернатива OSRM)
                          </label>
                          {(prefs.map.osmOrsApiKey || osmOrsKeyInput) && (
                            <button
                              type="button"
                              onClick={() => {
                                setOsmOrsKeyInput('');
                                onUpdatePrefs((p) => ({ ...p, map: { ...p.map, osmOrsApiKey: '' } }));
                                onToast('Ключ OpenRouteService очищен', { sev: 'info' });
                              }}
                              className="text-xs text-[#ff5a5f] hover:underline"
                            >
                              Очистить
                            </button>
                          )}
                        </div>
                        <div className="flex flex-wrap sm:flex-nowrap gap-2">
                          <div className="flex-1 min-w-[180px] flex items-center gap-1.5 px-3 rounded-xl bg-[var(--field)] border border-[var(--bd)]">
                            <input
                              id="osm-ors-key-input"
                              type={showOsmOrsKey ? 'text' : 'password'}
                              value={osmOrsKeyInput}
                              onChange={(e) => setOsmOrsKeyInput(e.target.value)}
                              placeholder="Токен OpenRouteService (необязательно)"
                              autoComplete="off"
                              spellCheck={false}
                              className="w-full py-2 bg-transparent text-xs font-mono outline-none placeholder:font-sans placeholder:text-[var(--muted)]"
                            />
                            <button
                              type="button"
                              onClick={() => setShowOsmOrsKey((v) => !v)}
                              className="p-1 text-[var(--muted)] hover:text-[var(--text)]"
                            >
                              {showOsmOrsKey ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                            </button>
                          </div>
                          <button
                            type="submit"
                            className="px-3.5 py-2 rounded-xl bg-[var(--blue)] text-[var(--onb)] text-xs font-medium shrink-0"
                          >
                            Сохранить
                          </button>
                        </div>
                      </form>

                      {/* Google Maps API Key */}
                      <form onSubmit={handleSaveApiKey} className="space-y-2 pt-2 border-t border-[var(--bd)]/60">
                        <div className="flex items-center justify-between gap-2">
                          <label htmlFor="gmaps-api-key-input" className="text-xs font-medium text-[var(--muted)]">
                            Google Maps API-ключ (платный API Google)
                          </label>
                          {(prefs.map.apiKey || apiKeyInput) && (
                            <button
                              type="button"
                              onClick={handleResetApiKey}
                              className="text-xs text-[#ff5a5f] hover:underline"
                            >
                              Очистить
                            </button>
                          )}
                        </div>
                        <div className="flex flex-wrap sm:flex-nowrap gap-2">
                          <div className="flex-1 min-w-[180px] flex items-center gap-1.5 px-3 rounded-xl bg-[var(--field)] border border-[var(--bd)]">
                            <input
                              id="gmaps-api-key-input"
                              type={showApiKey ? 'text' : 'password'}
                              value={apiKeyInput}
                              onChange={(e) => setApiKeyInput(e.target.value)}
                              placeholder="AIzaSy..."
                              autoComplete="off"
                              spellCheck={false}
                              className="w-full py-2 bg-transparent text-xs font-mono outline-none placeholder:font-sans placeholder:text-[var(--muted)]"
                            />
                            <button
                              type="button"
                              onClick={() => setShowApiKey((v) => !v)}
                              className="p-1 text-[var(--muted)] hover:text-[var(--text)]"
                            >
                              {showApiKey ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                            </button>
                          </div>
                          <button
                            type="submit"
                            className="px-3.5 py-2 rounded-xl bg-[var(--blue)] text-[var(--onb)] text-xs font-medium shrink-0"
                          >
                            Сохранить
                          </button>
                        </div>
                        {needsReloadForMaps && (
                          <div className="flex items-center justify-between gap-2 p-2 rounded-xl bg-[var(--field)] text-xs">
                            <span>Для применения ключа Google Карт обновите страницу.</span>
                            <button
                              type="button"
                              onClick={() => window.location.reload()}
                              className="px-2.5 py-1 rounded-lg bg-[var(--blue)] text-[var(--onb)] font-medium"
                            >
                              Перезагрузить
                            </button>
                          </div>
                        )}
                      </form>

                      <div className="flex flex-wrap gap-3 pt-1 text-xs">
                        <button
                          type="button"
                          onClick={() => setShowKeyGuide((v) => !v)}
                          className="text-[var(--blue)] hover:underline inline-flex items-center gap-1"
                        >
                          <BookOpen className="w-3.5 h-3.5" />
                          <span>Справка: ключ Google Карт</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setShowOsmGuide((v) => !v)}
                          className="text-[var(--blue)] hover:underline inline-flex items-center gap-1"
                        >
                          <BookOpen className="w-3.5 h-3.5" />
                          <span>Справка: OpenRouteService / MapTiler</span>
                        </button>
                      </div>

                      {showKeyGuide && (
                        <div className="p-3 rounded-xl bg-[var(--field)] border border-[var(--bd)] text-xs text-[var(--muted)] leading-relaxed">
                          Для Google Карт требуется проект с биллингом в Google Cloud Console и включёнными Maps JavaScript API, Places API (New) и Routes API. Если ключ не задан, автоматически используется бесплатная карта OpenFreeMap 3D.
                        </div>
                      )}
                      {showOsmGuide && (
                        <div className="p-3 rounded-xl bg-[var(--field)] border border-[var(--bd)] text-xs text-[var(--muted)] leading-relaxed">
                          Бесплатный токен OpenRouteService (openrouteservice.org) даёт до 2 000 маршрутов в сутки. Без токена поиск работает через Photon/Nominatim, а маршруты — через публичный OSRM.
                        </div>
                      )}
                    </div>
                  )}
                </div>

                <ToggleRow
                  label="Автоследование за автомобилем"
                  hint="Удерживает центр карты на текущей GPS-позиции"
                  checked={prefs.map.followCarDefault}
                  onChange={(v) => onUpdatePrefs((p) => ({ ...p, map: { ...p.map, followCarDefault: v } }))}
                />

                <ToggleRow
                  label="Показывать погоду на панели"
                  checked={prefs.wxOn}
                  onChange={(v) => setField('wxOn', v)}
                />

                <div className="p-4 rounded-2xl bg-[var(--panel2)] flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <span className="block text-sm font-medium">Единицы температуры</span>
                    <small className="text-xs text-[var(--muted)]">Применяется везде в интерфейсе</small>
                  </div>
                  <SegmentedSwitch
                    ariaLabel="Единицы температуры"
                    value={prefs.wu}
                    onChange={(k) => setField('wu', k as 'c' | 'f')}
                    className="min-w-[148px]"
                    options={[
                      { value: 'c', label: '°C' },
                      { value: 'f', label: '°F' },
                    ]}
                  />
                </div>

                <div className="p-4 rounded-2xl bg-[var(--panel2)] space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-medium">Город для прогноза</span>
                    <div className="flex items-center gap-2">
                      {prefs.wc && gpsActive && (
                        <button
                          onClick={() => {
                            setField('wc', null);
                            onToast('Используется город по GPS', { sev: 'info' });
                          }}
                          className="text-xs text-[var(--blue)] hover:underline"
                        >
                          Сбросить на GPS
                        </button>
                      )}
                      <button
                        onClick={onRefreshWeather}
                        className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[var(--field)] text-xs font-medium"
                      >
                        <RefreshCw className="w-3.5 h-3.5" /> Обновить
                      </button>
                    </div>
                  </div>
                  <form onSubmit={handleCitySearch} className="flex gap-2">
                    <input
                      value={cityQuery}
                      onChange={(e) => setCityQuery(e.target.value)}
                      placeholder="Поиск города (например: Алматы, Москва)..."
                      className="flex-1 px-3.5 py-2.5 rounded-xl bg-[var(--field)] border border-[var(--bd)] text-sm"
                    />
                    <button
                      type="submit"
                      disabled={citySearching}
                      className="px-4 py-2.5 rounded-xl bg-[var(--blue)] text-[var(--onb)] text-sm font-medium"
                    >
                      {citySearching ? '...' : 'Найти'}
                    </button>
                  </form>
                  {cityResults.length > 0 && (
                    <div className="space-y-1.5">
                      {cityResults.map((c) => (
                        <button
                          key={`${c.n}-${c.la}`}
                          onClick={() => {
                            setField('wc', c);
                            setCityResults([]);
                            setCityQuery('');
                            onToast(`Город: ${c.n}`, { sev: 'ok' });
                          }}
                          className="w-full p-2.5 rounded-xl bg-[var(--field)] hover:border-[var(--blue)] border border-transparent text-left text-sm flex justify-between"
                        >
                          <b>{c.n}</b>
                          <span className="text-xs text-[var(--muted)]">{c.s || `${c.la.toFixed(2)}, ${c.lo.toFixed(2)}`}</span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="p-4 rounded-2xl bg-[var(--panel2)] space-y-1.5">
                    <label className="block text-sm font-medium">Объём бака (литры)</label>
                    <NumericInput
                      value={prefs.tankLiters}
                      min={20}
                      max={200}
                      fallback={55}
                      ariaLabel="Объём бака (литры)"
                      onCommit={(val) => setField('tankLiters', val)}
                      className="w-full px-3.5 py-2 rounded-xl bg-[var(--field)] border border-[var(--bd)] text-sm tabular-nums"
                    />
                  </div>
                  <div className="p-4 rounded-2xl bg-[var(--panel2)] space-y-1.5">
                    <label className="block text-sm font-medium">Цена топлива за 1 л</label>
                    <NumericInput
                      value={prefs.fuelPrice}
                      min={0}
                      max={10000}
                      fallback={0}
                      ariaLabel="Цена топлива за 1 л"
                      onCommit={(val) => setField('fuelPrice', val)}
                      className="w-full px-3.5 py-2 rounded-xl bg-[var(--field)] border border-[var(--bd)] text-sm tabular-nums"
                    />
                  </div>
                </div>
              </>
              );
            })()}

            {cat === 'media' && (() => {
              const musicCfg = prefs.music || { quickMusicApp: 'builtin' as const, interceptSystemMedia: true };
              const interceptEnabled = musicCfg.interceptSystemMedia !== false;
              const selectedLabel = getQuickMusicLabel(musicCfg);
              const q = musicAppQuery.trim().toLowerCase();
              const filteredApps = q
                ? androidApps.filter(
                    (a) =>
                      a.label.toLowerCase().includes(q) || a.packageName.toLowerCase().includes(q)
                  )
                : androidApps;

              return (
                <>
                  <div className="p-4 rounded-2xl bg-[var(--panel2)] space-y-3">
                    <div className="flex items-center gap-2">
                      <Radio className="w-4 h-4 text-[var(--blue)] shrink-0" />
                      <span className="text-sm font-semibold">
                        Перехват любой музыки и радио
                      </span>
                    </div>

                    <ToggleRow
                      label="Встроить внешний звук в плеер AutoDash"
                      hint="Автоматически отображает обложку, название, артиста и управление из Яндекс Музыки, Spotify, VK, YouTube Music, Poweramp, AIMP, радио и Bluetooth"
                      checked={interceptEnabled}
                      onChange={(v) => {
                        onUpdatePrefs((p) => ({
                          ...p,
                          music: {
                            ...(p.music || { quickMusicApp: 'builtin' }),
                            interceptSystemMedia: v,
                          },
                        }));
                        onToast(v ? 'Перехват медиа включён' : 'Перехват медиа выключен', { sev: 'info' });
                      }}
                    />

                    {interceptEnabled && (
                      apkActive ? (
                        externalMedia?.hasPermission ? (
                          <div className="p-3 rounded-xl bg-[var(--field)] border border-[var(--bd)] space-y-1.5">
                            <div className="flex items-center justify-between gap-2 text-xs">
                              <span className="flex items-center gap-1.5 text-[var(--ok)] font-medium">
                                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                                Доступ к медиасессиям разрешён
                              </span>
                              {externalMedia.hasSession && (
                                <span className="text-[var(--blue)] font-medium truncate max-w-[45%]">
                                  {externalMedia.appLabel || externalMedia.packageName}
                                </span>
                              )}
                            </div>
                            <p className="text-xs text-[var(--muted)] truncate">
                              {externalMedia.hasSession
                                ? `Сейчас: ${externalMedia.title || 'Без названия'}${externalMedia.artist ? ` — ${externalMedia.artist}` : ''}`
                                : 'Запустите любой плеер или радио — трек появится в AutoDash автоматически.'}
                            </p>
                          </div>
                        ) : (() => {
                          const bridgeCaps = getAndroidMediaBridgeCapabilities();
                          return (
                            <div className="p-3 rounded-xl bg-[var(--warn)]/10 border border-[var(--warn)]/35 space-y-2.5">
                              <p className="text-xs text-[var(--text)] leading-relaxed">
                                Для перехвата музыки, радио и обложек нужен не обычный переключатель «Показывать уведомления», а системный доступ{' '}
                                <b className="font-semibold">Особые разрешения → Доступ к уведомлениям</b> (NotificationListenerService) для AutoDash.
                              </p>
                              <p className="text-[0.7rem] text-[var(--muted)] leading-relaxed">
                                На Android 13+ / HyperOS (Xiaomi, Poco) при установке APK вручную переключатель может быть серым: откройте{' '}
                                <b className="font-medium text-[var(--text)]">О приложении → ⋮ (вверху справа) → Разрешить ограниченные настройки</b>, затем включите «Доступ к уведомлениям».
                              </p>
                              {(!bridgeCaps.hasGetActiveMediaState || !bridgeCaps.hasOpenMediaListenerSettings) && (
                                <p className="text-[0.7rem] text-[var(--muted)] leading-relaxed">
                                  В установленной нативной оболочке APK{' '}
                                  {!bridgeCaps.hasGetActiveMediaState
                                    ? 'отсутствует сервис перехвата медиасессий (getActiveMediaState / NotificationListenerService)'
                                    : 'нет прямого вызова openMediaListenerSettings — кнопка открывает общие настройки приложения'}
                                  . Без обновления APK-оболочки перехват работать не будет.
                                </p>
                              )}
                              <button
                                type="button"
                                onClick={() => {
                                  if (onGrantMediaAccess) {
                                    onGrantMediaAccess();
                                    return;
                                  }
                                  const res = openExternalMediaListenerSettingsDetailed();
                                  if (res.opened) {
                                    onToast(
                                      res.usedFallback
                                        ? 'В APK нет прямого перехода: откройте Настройки → Особые разрешения → Доступ к уведомлениям'
                                        : 'Включите AutoDash в «Особые разрешения → Доступ к уведомлениям»',
                                      { sev: res.usedFallback ? 'warn' : 'info' }
                                    );
                                  }
                                }}
                                className="w-full sm:w-auto px-3.5 py-2 rounded-xl bg-[var(--blue)] text-[var(--onb)] text-xs font-semibold flex items-center justify-center gap-1.5"
                              >
                                <Shield className="w-3.5 h-3.5" />
                                Выдать доступ к уведомлениям
                              </button>
                            </div>
                          );
                        })()
                      ) : (
                        <p className="text-xs text-[var(--muted)] leading-relaxed">
                          В браузере/PWA перехват других приложений ограничен песочницей — работают локальные аудиофайлы и аппаратные кнопки медиа. В Android APK плеер перехватывает любые музыкальные и радио-приложения.
                        </p>
                      )
                    )}
                  </div>

                  <div className="p-4 rounded-2xl bg-[var(--panel2)] space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <Music className="w-4 h-4 text-[var(--blue)] shrink-0" />
                        <span className="text-sm font-semibold truncate">
                          Приложение для кнопки «Музыка»
                        </span>
                      </div>
                      <span className="text-xs font-medium text-[var(--blue)] truncate shrink-0 max-w-[45%]">
                        {selectedLabel}
                      </span>
                    </div>

                    <p className="text-xs text-[var(--muted)] leading-relaxed">
                      Выберите, какой плеер или музыкальный сервис открывать при нажатии на иконку ноты в нижней панели.
                    </p>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {QUICK_MUSIC_APPS.map((opt) => {
                        const active = musicCfg.quickMusicApp === opt.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => {
                              onUpdatePrefs((p) => ({
                                ...p,
                                music: {
                                  ...(p.music || { quickMusicApp: 'builtin' }),
                                  quickMusicApp: opt.id,
                                },
                              }));
                              onToast(`Кнопка «Музыка»: ${opt.label}`, { sev: 'info' });
                            }}
                            className={`flex items-center justify-between gap-2.5 p-3 rounded-xl border text-left transition-colors ${
                              active
                                ? 'bg-[var(--blue)]/14 border-[var(--blue)] text-[var(--text)]'
                                : 'bg-[var(--field)] border-[var(--bd)] hover:border-[var(--blue)]/50 text-[var(--text)]'
                            }`}
                          >
                            <div className="min-w-0">
                              <b className="block text-sm font-semibold truncate">{opt.label}</b>
                              <small className="block text-[0.7rem] text-[var(--muted)] truncate">
                                {opt.hint}
                              </small>
                            </div>
                            {active && <CheckCircle2 className="w-4 h-4 text-[var(--blue)] shrink-0" />}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {musicCfg.quickMusicApp === 'custom' && (
                    <div className="p-4 rounded-2xl bg-[var(--panel2)] space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-semibold">Выбор приложения Android (APK)</span>
                        {apkActive && onRefreshAndroidApps && (
                          <button
                            type="button"
                            onClick={() => {
                              onRefreshAndroidApps();
                              onToast('Список приложений обновлён', { sev: 'ok' });
                            }}
                            className="px-2.5 py-1.5 rounded-lg bg-[var(--field)] border border-[var(--bd)] text-xs font-medium flex items-center gap-1.5"
                          >
                            <RefreshCw className="w-3.5 h-3.5" />
                            Обновить
                          </button>
                        )}
                      </div>

                      {androidApps.length > 0 ? (
                        <>
                          <div className="relative">
                            <Search className="w-4 h-4 text-[var(--muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                            <input
                              value={musicAppQuery}
                              onChange={(e) => setMusicAppQuery(e.target.value)}
                              placeholder="Поиск приложения или пакета..."
                              className="w-full pl-9 pr-3 py-2 rounded-xl bg-[var(--field)] border border-[var(--bd)] text-sm"
                            />
                          </div>
                          <div className="max-h-64 overflow-y-auto space-y-1.5 pr-1">
                            {filteredApps.length === 0 ? (
                              <p className="text-xs text-[var(--muted)] py-3 text-center">Ничего не найдено</p>
                            ) : (
                              filteredApps.map((app) => {
                                const selected = musicCfg.customPackageName === app.packageName;
                                return (
                                  <button
                                    key={app.packageName}
                                    type="button"
                                    onClick={() => {
                                      onUpdatePrefs((p) => ({
                                        ...p,
                                        music: {
                                          ...(p.music || { quickMusicApp: 'custom' }),
                                          quickMusicApp: 'custom',
                                          customPackageName: app.packageName,
                                          customLabel: app.label,
                                        },
                                      }));
                                      onToast(`Выбрано: ${app.label}`, { sev: 'ok' });
                                    }}
                                    className={`w-full flex items-center gap-3 p-2.5 rounded-xl border text-left transition-colors ${
                                      selected
                                        ? 'bg-[var(--blue)]/14 border-[var(--blue)]'
                                        : 'bg-[var(--field)] border-[var(--bd)] hover:border-[var(--blue)]/50'
                                    }`}
                                  >
                                    {app.icon ? (
                                      <img
                                        src={app.icon}
                                        alt=""
                                        className="w-8 h-8 rounded-lg object-contain shrink-0"
                                      />
                                    ) : (
                                      <Smartphone className="w-6 h-6 text-[var(--muted)] shrink-0" />
                                    )}
                                    <div className="min-w-0 flex-1">
                                      <b className="block text-sm font-medium truncate">{app.label}</b>
                                      <small className="block text-[0.7rem] text-[var(--muted)] font-mono truncate">
                                        {app.packageName}
                                      </small>
                                    </div>
                                    {selected && <CheckCircle2 className="w-4 h-4 text-[var(--blue)] shrink-0" />}
                                  </button>
                                );
                              })
                            )}
                          </div>
                        </>
                      ) : (
                        <div className="space-y-2">
                          <p className="text-xs text-[var(--muted)]">
                            {apkActive
                              ? 'Список приложений пуст. Нажмите «Обновить» или введите package name вручную.'
                              : 'В браузерной версии список Android-приложений недоступен. Вы можете указать package name заранее для APK:'}
                          </p>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            <input
                              value={musicCfg.customLabel || ''}
                              maxLength={64}
                              onChange={(e) =>
                                onUpdatePrefs((p) => ({
                                  ...p,
                                  music: {
                                    ...(p.music || { quickMusicApp: 'custom' }),
                                    quickMusicApp: 'custom',
                                    customLabel: e.target.value,
                                  },
                                }))
                              }
                              placeholder="Название (например: Poweramp)"
                              className="px-3 py-2 rounded-xl bg-[var(--field)] border border-[var(--bd)] text-sm"
                            />
                            <input
                              value={musicCfg.customPackageName || ''}
                              maxLength={128}
                              onChange={(e) =>
                                onUpdatePrefs((p) => ({
                                  ...p,
                                  music: {
                                    ...(p.music || { quickMusicApp: 'custom' }),
                                    quickMusicApp: 'custom',
                                    customPackageName: e.target.value.trim(),
                                  },
                                }))
                              }
                              placeholder="Пакет (com.maxmpz.audioplayer)"
                              className="px-3 py-2 rounded-xl bg-[var(--field)] border border-[var(--bd)] text-sm font-mono"
                            />
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  {musicCfg.quickMusicApp !== 'builtin' && musicCfg.quickMusicApp !== 'custom' && (
                    <div className="p-3.5 rounded-2xl bg-[var(--panel2)] text-xs text-[var(--muted)] flex items-center justify-between gap-2">
                      <span>
                        В Android APK запустится установленное приложение ({getQuickMusicOption(musicCfg.quickMusicApp).androidPackage}), в браузере откроется веб-версия.
                      </span>
                    </div>
                  )}
                </>
              );
            })()}

            {cat === 'maint' && (() => {
              const oilLeft = Math.max(0, Math.round(prefs.m.oilAt + prefs.m.oi - prefs.m.odo));
              const svcLeft = Math.max(0, Math.round(prefs.m.toAt + prefs.m.si - prefs.m.odo));
              const tireCfg = normalizeTireConfig(prefs.m.tireConfig);
              const tireSched = evaluateTireSchedule(tireCfg);
              const customItems = prefs.m.customItems || [];
              const updateTireCfg = (patch: Partial<typeof tireCfg>) => {
                onUpdatePrefs((p) => ({
                  ...p,
                  m: {
                    ...p.m,
                    tireConfig: { ...normalizeTireConfig(p.m.tireConfig), ...patch },
                  },
                }));
              };

              return (
              <>
                {/* Odometer + Oil + TO intervals */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="p-3.5 rounded-2xl bg-[var(--panel2)] space-y-1.5">
                    <label className="text-xs text-[var(--muted)] block">Текущий пробег (км)</label>
                    <NumericInput
                      value={Math.round(prefs.m.odo)}
                      min={0}
                      max={2000000}
                      fallback={0}
                      ariaLabel="Текущий пробег (км)"
                      onCommit={(val) =>
                        onUpdatePrefs((p) => ({ ...p, m: { ...p.m, odo: val } }))
                      }
                      className="w-full px-3 py-2 rounded-xl bg-[var(--field)] border border-[var(--bd)] text-sm font-bold tabular-nums"
                    />
                  </div>
                  <div className="p-3.5 rounded-2xl bg-[var(--panel2)] space-y-1.5">
                    <label className="text-xs text-[var(--muted)] block">Интервал масла (км)</label>
                    <NumericInput
                      value={prefs.m.oi}
                      min={3000}
                      max={20000}
                      fallback={10000}
                      ariaLabel="Интервал масла (км)"
                      onCommit={(val) =>
                        onUpdatePrefs((p) => ({
                          ...p,
                          m: { ...p.m, oi: val },
                        }))
                      }
                      className="w-full px-3 py-2 rounded-xl bg-[var(--field)] border border-[var(--bd)] text-sm font-bold tabular-nums"
                    />
                  </div>
                  <div className="p-3.5 rounded-2xl bg-[var(--panel2)] space-y-1.5">
                    <label className="text-xs text-[var(--muted)] block">Интервал ТО (км)</label>
                    <NumericInput
                      value={prefs.m.si}
                      min={5000}
                      max={20000}
                      fallback={10000}
                      ariaLabel="Интервал ТО (км)"
                      onCommit={(val) =>
                        onUpdatePrefs((p) => ({
                          ...p,
                          m: { ...p.m, si: val },
                        }))
                      }
                      className="w-full px-3 py-2 rounded-xl bg-[var(--field)] border border-[var(--bd)] text-sm font-bold tabular-nums"
                    />
                  </div>
                </div>

                {/* Quick reset actions for Oil & TO */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={() => {
                      onUpdatePrefs((p) => ({
                        ...p,
                        m: {
                          ...p.m,
                          oilAt: Math.round(p.m.odo),
                          history: [
                            {
                              id: `${Date.now()}`,
                              date: Date.now(),
                              odo: Math.round(p.m.odo),
                              title: 'Замена масла',
                              note: `Интервал ${p.m.oi} км`,
                            },
                            ...p.m.history,
                          ],
                        },
                      }));
                      onToast('Замену масла отметили', { sev: 'ok' });
                    }}
                    className="p-3.5 rounded-2xl bg-[var(--panel2)] border border-[var(--bd)] hover:border-[var(--blue)] flex items-center justify-between gap-3 text-left transition-colors"
                  >
                    <div className="min-w-0">
                      <b className="block text-sm font-semibold">Замену масла сделал</b>
                      <small className="text-xs text-[var(--muted)] tabular-nums">
                        Следующая через {oilLeft.toLocaleString('ru-RU')} км (было на {Math.round(prefs.m.oilAt).toLocaleString('ru-RU')} км)
                      </small>
                    </div>
                    <ChevronRight className="w-4 h-4 text-[var(--muted)] shrink-0" />
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      onUpdatePrefs((p) => ({
                        ...p,
                        m: {
                          ...p.m,
                          toAt: Math.round(p.m.odo),
                          history: [
                            {
                              id: `${Date.now()}`,
                              date: Date.now(),
                              odo: Math.round(p.m.odo),
                              title: 'Плановое ТО',
                              note: `Интервал ${p.m.si} км`,
                            },
                            ...p.m.history,
                          ],
                        },
                      }));
                      onToast('Плановое ТО отмечено', { sev: 'ok' });
                    }}
                    className="p-3.5 rounded-2xl bg-[var(--panel2)] border border-[var(--bd)] hover:border-[var(--blue)] flex items-center justify-between gap-3 text-left transition-colors"
                  >
                    <div className="min-w-0">
                      <b className="block text-sm font-semibold">Плановое ТО прошёл</b>
                      <small className="text-xs text-[var(--muted)] tabular-nums">
                        Следующее через {svcLeft.toLocaleString('ru-RU')} км (было на {Math.round(prefs.m.toAt).toLocaleString('ru-RU')} км)
                      </small>
                    </div>
                    <ChevronRight className="w-4 h-4 text-[var(--muted)] shrink-0" />
                  </button>
                </div>

                {/* Seasonal Tires Section */}
                <div className="space-y-2.5">
                  <span className="block text-[0.7rem] uppercase tracking-wider font-semibold text-[var(--muted)] px-1">
                    Сезонная резина
                  </span>
                  <div className="p-4 rounded-2xl bg-[var(--panel2)] space-y-3.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="w-9 h-9 rounded-xl bg-[var(--field)] grid place-items-center shrink-0">
                          <Disc className="w-5 h-5 text-[var(--blue)]" />
                        </div>
                        <div className="min-w-0">
                          <b className="block text-sm font-semibold">Установленная резина</b>
                          <small className="text-xs text-[var(--muted)] block truncate">
                            {tireSched.inWinterPeriod ? 'Сейчас зимний сезон' : 'Сейчас летний сезон'} · смена до {tireSched.nextTransitionLabel}
                          </small>
                        </div>
                      </div>
                      <SegmentedSwitch
                        ariaLabel="Текущая резина"
                        value={prefs.m.tire}
                        onChange={(v) => {
                          onUpdatePrefs((p) => ({
                            ...p,
                            m: { ...p.m, tire: v as 0 | 1, tireAt: Math.round(p.m.odo), tireTs: Date.now() },
                          }));
                          onToast(v === 1 ? 'Выбрана зимняя резина' : 'Выбрана летняя резина', { sev: 'ok' });
                        }}
                        options={[
                          { value: 1, label: 'Зимняя' },
                          { value: 0, label: 'Летняя' },
                        ]}
                      />
                    </div>

                    <div className="space-y-2">
                      <span className="block text-xs font-medium text-[var(--muted)]">Настройка дат смены резины</span>
                      <SegmentedSwitch
                        ariaLabel="Режим правил смены резины"
                        fullWidth
                        value={tireCfg.ruleMode}
                        onChange={(v) => updateTireCfg({ ruleMode: v as 'country' | 'custom' })}
                        options={[
                          { value: 'country', label: 'По закону страны' },
                          { value: 'custom', label: 'Своя дата' },
                        ]}
                      />
                    </div>

                    {tireCfg.ruleMode === 'country' ? (
                      <div className="space-y-2.5">
                        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                          {TIRE_COUNTRY_RULES.map((rule) => {
                            const active = tireCfg.country === rule.code;
                            return (
                              <button
                                key={rule.code}
                                type="button"
                                onClick={() => updateTireCfg({ country: rule.code as TireCountryCode })}
                                className={`px-3 py-2.5 rounded-xl border text-left transition-colors ${
                                  active
                                    ? 'bg-[var(--blue)]/15 border-[var(--blue)] text-[var(--text)]'
                                    : 'bg-[var(--field)] border-[var(--bd)] text-[var(--muted)] hover:text-[var(--text)]'
                                }`}
                              >
                                <b className="block text-xs font-semibold truncate">{rule.name}</b>
                                <small className="block text-[0.6875rem] opacity-80 tabular-nums">
                                  Зима {rule.winterStartDay} {MONTHS_SHORT_RU[rule.winterStartMonth - 1]} – {rule.summerStartDay}{' '}
                                  {MONTHS_SHORT_RU[rule.summerStartMonth - 1]}
                                </small>
                              </button>
                            );
                          })}
                        </div>
                        <div className="px-3 py-2 rounded-xl bg-[var(--field)] text-xs text-[var(--muted)]">
                          {TIRE_COUNTRY_RULES.find((r) => r.code === tireCfg.country)?.lawNote}
                        </div>
                      </div>
                    ) : (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div className="p-3 rounded-xl bg-[var(--field)] border border-[var(--bd)] space-y-2">
                          <span className="block text-xs font-medium text-[var(--muted)]">Переход на зимнюю</span>
                          <div className="grid grid-cols-2 gap-2">
                            <div className="flex flex-col items-center">
                              <button
                                type="button"
                                onClick={() => {
                                  const maxD = daysInMonth(2025, tireCfg.winterStartMonth);
                                  const nextD = tireCfg.winterStartDay >= maxD ? 1 : tireCfg.winterStartDay + 1;
                                  updateTireCfg({ winterStartDay: nextD });
                                }}
                                aria-label="День зимней (плюс)"
                                className="p-1 text-[var(--muted)] hover:text-[var(--text)]"
                              >
                                <ChevronUp className="w-4 h-4" />
                              </button>
                              <b className="text-base tabular-nums">{tireCfg.winterStartDay}</b>
                              <button
                                type="button"
                                onClick={() => {
                                  const maxD = daysInMonth(2025, tireCfg.winterStartMonth);
                                  const nextD = tireCfg.winterStartDay <= 1 ? maxD : tireCfg.winterStartDay - 1;
                                  updateTireCfg({ winterStartDay: nextD });
                                }}
                                aria-label="День зимней (минус)"
                                className="p-1 text-[var(--muted)] hover:text-[var(--text)]"
                              >
                                <ChevronDown className="w-4 h-4" />
                              </button>
                            </div>
                            <div className="flex flex-col items-center">
                              <button
                                type="button"
                                onClick={() => {
                                  const nextM = tireCfg.winterStartMonth >= 12 ? 1 : tireCfg.winterStartMonth + 1;
                                  const safeD = Math.min(tireCfg.winterStartDay, daysInMonth(2025, nextM));
                                  updateTireCfg({ winterStartMonth: nextM, winterStartDay: safeD });
                                }}
                                aria-label="Месяц зимней (плюс)"
                                className="p-1 text-[var(--muted)] hover:text-[var(--text)]"
                              >
                                <ChevronUp className="w-4 h-4" />
                              </button>
                              <b className="text-base">{MONTHS_SHORT_RU[tireCfg.winterStartMonth - 1]}</b>
                              <button
                                type="button"
                                onClick={() => {
                                  const nextM = tireCfg.winterStartMonth <= 1 ? 12 : tireCfg.winterStartMonth - 1;
                                  const safeD = Math.min(tireCfg.winterStartDay, daysInMonth(2025, nextM));
                                  updateTireCfg({ winterStartMonth: nextM, winterStartDay: safeD });
                                }}
                                aria-label="Месяц зимней (минус)"
                                className="p-1 text-[var(--muted)] hover:text-[var(--text)]"
                              >
                                <ChevronDown className="w-4 h-4" />
                              </button>
                            </div>
                          </div>
                        </div>

                        <div className="p-3 rounded-xl bg-[var(--field)] border border-[var(--bd)] space-y-2">
                          <span className="block text-xs font-medium text-[var(--muted)]">Переход на летнюю</span>
                          <div className="grid grid-cols-2 gap-2">
                            <div className="flex flex-col items-center">
                              <button
                                type="button"
                                onClick={() => {
                                  const maxD = daysInMonth(2025, tireCfg.summerStartMonth);
                                  const nextD = tireCfg.summerStartDay >= maxD ? 1 : tireCfg.summerStartDay + 1;
                                  updateTireCfg({ summerStartDay: nextD });
                                }}
                                aria-label="День летней (плюс)"
                                className="p-1 text-[var(--muted)] hover:text-[var(--text)]"
                              >
                                <ChevronUp className="w-4 h-4" />
                              </button>
                              <b className="text-base tabular-nums">{tireCfg.summerStartDay}</b>
                              <button
                                type="button"
                                onClick={() => {
                                  const maxD = daysInMonth(2025, tireCfg.summerStartMonth);
                                  const nextD = tireCfg.summerStartDay <= 1 ? maxD : tireCfg.summerStartDay - 1;
                                  updateTireCfg({ summerStartDay: nextD });
                                }}
                                aria-label="День летней (минус)"
                                className="p-1 text-[var(--muted)] hover:text-[var(--text)]"
                              >
                                <ChevronDown className="w-4 h-4" />
                              </button>
                            </div>
                            <div className="flex flex-col items-center">
                              <button
                                type="button"
                                onClick={() => {
                                  const nextM = tireCfg.summerStartMonth >= 12 ? 1 : tireCfg.summerStartMonth + 1;
                                  const safeD = Math.min(tireCfg.summerStartDay, daysInMonth(2025, nextM));
                                  updateTireCfg({ summerStartMonth: nextM, summerStartDay: safeD });
                                }}
                                aria-label="Месяц летней (плюс)"
                                className="p-1 text-[var(--muted)] hover:text-[var(--text)]"
                              >
                                <ChevronUp className="w-4 h-4" />
                              </button>
                              <b className="text-base">{MONTHS_SHORT_RU[tireCfg.summerStartMonth - 1]}</b>
                              <button
                                type="button"
                                onClick={() => {
                                  const nextM = tireCfg.summerStartMonth <= 1 ? 12 : tireCfg.summerStartMonth - 1;
                                  const safeD = Math.min(tireCfg.summerStartDay, daysInMonth(2025, nextM));
                                  updateTireCfg({ summerStartMonth: nextM, summerStartDay: safeD });
                                }}
                                aria-label="Месяц летней (минус)"
                                className="p-1 text-[var(--muted)] hover:text-[var(--text)]"
                              >
                                <ChevronDown className="w-4 h-4" />
                              </button>
                            </div>
                          </div>
                        </div>
                      </div>
                    )}

                    <label className="flex items-center justify-between gap-3 pt-1 cursor-pointer">
                      <div className="min-w-0">
                        <b className="block text-sm font-medium">Учитывать температуру по погоде</b>
                        <small className="block text-xs text-[var(--muted)]">
                          Подскажет переобуться раньше при похолодании ≤ +5 °C или потеплении ≥ +10 °C
                        </small>
                      </div>
                      <input
                        type="checkbox"
                        checked={tireCfg.useWeatherHints}
                        onChange={(e) => updateTireCfg({ useWeatherHints: e.target.checked })}
                        className="w-5 h-5 accent-[var(--blue)] shrink-0"
                      />
                    </label>
                  </div>
                </div>

                {/* Other Custom Maintenance Section (matches reference video) */}
                <div className="space-y-2.5">
                  <span className="block text-[0.7rem] uppercase tracking-wider font-semibold text-[var(--muted)] px-1">
                    Другое обслуживание
                  </span>
                  <div className="rounded-2xl bg-[var(--panel2)] divide-y divide-[var(--bd)] overflow-hidden">
                    {customItems.map((item) => {
                      const ev = evaluateCustomMaintenanceItem(item, prefs.m.odo);
                      const color =
                        ev.sev === 'bad' ? '#ff5a5f' : ev.sev === 'warn' ? '#f5b82e' : 'var(--blue)';
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => setSelectedCustomId(item.id)}
                          className="w-full px-4 py-3 flex items-center justify-between gap-3 hover:bg-[var(--field)]/60 transition-colors text-left"
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <div className="w-10 h-10 rounded-xl bg-[var(--field)] grid place-items-center shrink-0">
                              <MaintenanceIcon icon={item.icon} className="w-5 h-5" style={{ color }} />
                            </div>
                            <div className="min-w-0">
                              <b className="block text-sm font-semibold truncate">{item.title}</b>
                              <small className="block text-xs text-[var(--muted)] truncate">{ev.subtitle}</small>
                            </div>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <span
                              className="text-sm font-semibold tabular-nums"
                              style={{
                                color: ev.sev === 'bad' ? '#ff5a5f' : ev.sev === 'warn' ? '#f5b82e' : 'var(--muted)',
                              }}
                            >
                              {ev.dueText}
                            </span>
                            <ChevronRight className="w-4 h-4 text-[var(--muted)]" />
                          </div>
                        </button>
                      );
                    })}

                    <button
                      type="button"
                      onClick={openAddMaintWizard}
                      className="w-full px-4 py-3.5 flex items-center justify-between gap-3 hover:bg-[var(--field)]/60 transition-colors text-left"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-10 h-10 rounded-xl bg-[var(--blue)]/20 text-[var(--blue)] grid place-items-center shrink-0">
                          <Plus className="w-5 h-5" />
                        </div>
                        <div className="min-w-0">
                          <b className="block text-sm font-semibold">Добавить обслуживание</b>
                          <small className="block text-xs text-[var(--muted)] truncate">
                            Фильтры, свечи, тормоза, ремень, ОСАГО... Напоминает по пробегу, по времени или что наступит раньше
                          </small>
                        </div>
                      </div>
                      <ChevronRight className="w-4 h-4 text-[var(--muted)] shrink-0" />
                    </button>
                  </div>
                </div>

                {/* On Home Screen Toggle */}
                <div className="space-y-2.5">
                  <span className="block text-[0.7rem] uppercase tracking-wider font-semibold text-[var(--muted)] px-1">
                    На главном экране
                  </span>
                  <ToggleRow
                    label="Обслуживание на главном экране"
                    hint="В верхнем виджете показываются 2 ближайших по срочности параметра (масло, ТО, резина, другое). Напоминания всё равно появляются, даже если выключено."
                    checked={prefs.m.showNearestOnHome !== false}
                    onChange={(v) =>
                      onUpdatePrefs((p) => ({
                        ...p,
                        m: { ...p.m, showNearestOnHome: v },
                      }))
                    }
                  />
                </div>

                {/* History log */}
                <form onSubmit={addMaintRecord} className="p-4 rounded-2xl bg-[var(--panel2)] space-y-2.5">
                  <span className="block text-sm font-semibold">Журнал обслуживания</span>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <input
                      value={histTitle}
                      onChange={(e) => setHistTitle(e.target.value)}
                      placeholder="Работа (напр. Замена свечей и фильтров)"
                      className="px-3 py-2 rounded-xl bg-[var(--field)] border border-[var(--bd)] text-sm"
                    />
                    <input
                      value={histNote}
                      onChange={(e) => setHistNote(e.target.value)}
                      placeholder="Масло/детали/стоимость (необяз.)"
                      className="px-3 py-2 rounded-xl bg-[var(--field)] border border-[var(--bd)] text-sm"
                    />
                  </div>
                  <button
                    type="submit"
                    className="px-4 py-2 rounded-xl bg-[var(--blue)] text-[var(--onb)] text-xs font-medium flex items-center gap-1.5"
                  >
                    <Plus className="w-3.5 h-3.5" /> Добавить запись (на {Math.round(prefs.m.odo).toLocaleString('ru-RU')} км)
                  </button>
                </form>

                {prefs.m.history.length > 0 && (
                  <div className="space-y-1.5">
                    {prefs.m.history.map((item) => (
                      <div key={item.id} className="p-3 rounded-xl bg-[var(--panel2)] flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <b className="block text-sm truncate">{item.title}</b>
                          <small className="text-xs text-[var(--muted)]">
                            {new Date(item.date).toLocaleDateString('ru-RU')} · {item.odo.toLocaleString('ru-RU')} км
                            {item.note ? ` · ${item.note}` : ''}
                          </small>
                        </div>
                        <button
                          onClick={() =>
                            onUpdatePrefs((p) => ({
                              ...p,
                              m: { ...p.m, history: p.m.history.filter((x) => x.id !== item.id) },
                            }))
                          }
                          className="p-2 text-[var(--muted)] hover:text-[#ff5a5f]"
                          aria-label="Удалить запись"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                {/* Backup Export / Import */}
                <div className="p-4 rounded-2xl bg-[var(--panel2)] flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <b className="block text-sm">Резервная копия настроек и истории ТО</b>
                    <small className="text-xs text-[var(--muted)]">Сохраните JSON-файл при смене устройства или браузера</small>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      onClick={handleExportJson}
                      className="px-3.5 py-2 rounded-xl bg-[var(--field)] border border-[var(--bd)] text-xs font-medium flex items-center gap-1.5"
                    >
                      <Download className="w-3.5 h-3.5" /> Экспорт
                    </button>
                    <button
                      onClick={() => fileRef.current?.click()}
                      className="px-3.5 py-2 rounded-xl bg-[var(--blue)] text-[var(--onb)] text-xs font-medium flex items-center gap-1.5"
                    >
                      <Upload className="w-3.5 h-3.5" /> Импорт
                    </button>
                    <input ref={fileRef} type="file" accept="application/json" onChange={handleImportJson} className="hidden" />
                  </div>
                </div>
              </>
              );
            })()}

            {cat === 'safe' && (
              <>
                <ToggleRow
                  label="Автоматический режим вождения"
                  hint="Упрощает интерфейс и скрывает сложные разделы на скорости"
                  checked={!!prefs.drv}
                  onChange={(v) => setField('drv', v ? 1 : 0)}
                />

                <div className="p-4 rounded-2xl bg-[var(--panel2)] space-y-2.5">
                  <span className="block text-sm font-medium">Порог включения по скорости</span>
                  <SegmentedSwitch
                    ariaLabel="Порог включения по скорости"
                    fullWidth
                    value={prefs.drvT}
                    onChange={(v) => setField('drvT', v as 20 | 30 | 40)}
                    options={[
                      { value: 20, label: '20 км/ч' },
                      { value: 30, label: '30 км/ч' },
                      { value: 40, label: '40 км/ч' },
                    ]}
                  />
                </div>

                <ToggleRow
                  label="Оповещение о превышении скорости"
                  hint={`Звуковой сигнал (beep) при превышении ${prefs.speedLimitKmh ?? 60} км/ч в режиме вождения`}
                  checked={prefs.speedBeepOn !== false}
                  onChange={(v) => {
                    setField('speedBeepOn', v);
                    if (v) {
                      primeAlertAudio();
                      playSpeedLimitBeep();
                    }
                  }}
                />

                <div className="p-4 rounded-2xl bg-[var(--panel2)] space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <span className="block text-sm font-medium">Порог скорости для оповещения</span>
                      <small className="text-xs text-[var(--muted)]">
                        При превышении этого значения в режиме вождения звучит сигнал
                      </small>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <NumericInput
                        value={prefs.speedLimitKmh ?? 60}
                        min={20}
                        max={220}
                        fallback={60}
                        ariaLabel="Порог скорости для оповещения (км/ч)"
                        onCommit={(val) => setField('speedLimitKmh', val)}
                        className="w-20 px-3 py-1.5 rounded-xl bg-[var(--field)] border border-[var(--bd)] text-sm font-bold text-right tabular-nums"
                      />
                      <span className="text-xs text-[var(--muted)]">км/ч</span>
                    </div>
                  </div>

                  <SegmentedSwitch
                    ariaLabel="Быстрый выбор порога скорости"
                    fullWidth
                    value={prefs.speedLimitKmh ?? 60}
                    onChange={(v) => setField('speedLimitKmh', Number(v))}
                    options={[
                      { value: 50, label: '50 км/ч' },
                      { value: 60, label: '60 км/ч' },
                      { value: 65, label: '65 км/ч' },
                      { value: 70, label: '70 км/ч' },
                    ]}
                  />

                  <div className="flex items-center justify-between gap-3 pt-1">
                    <span className="text-xs text-[var(--muted)]">
                      Проверить громкость и тон сигнала (beep)
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        primeAlertAudio();
                        playSpeedLimitBeep();
                      }}
                      className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[var(--blue)] text-[var(--onb)] text-sm font-medium shrink-0"
                    >
                      <Volume2 className="w-4 h-4 shrink-0" />
                      Проверить сигнал
                    </button>
                  </div>
                </div>

                <div className="p-4 rounded-2xl bg-[var(--panel2)] flex items-center justify-between gap-3">
                  <div>
                    <b className="block text-sm">Проверка режима вождения</b>
                    <small className="text-xs text-[var(--muted)]">
                      Откроет экран движения; для выхода удерживайте «Снять блок» 1.5 с
                    </small>
                  </div>
                  <button
                    onClick={() => {
                      onClose();
                      primeAlertAudio();
                      onStartDrivingTest();
                    }}
                    className="px-4 py-2.5 rounded-xl bg-[var(--blue)] text-[var(--onb)] text-sm font-medium shrink-0"
                  >
                    Проверить
                  </button>
                </div>
              </>
            )}

            {cat === 'apk' && (
              <>
                <div className="p-4 rounded-2xl bg-[var(--panel2)] border border-[var(--bd)] flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-11 h-11 rounded-2xl bg-[var(--blue)]/15 text-[var(--blue)] grid place-items-center shrink-0">
                      <Info className="w-5 h-5" />
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <b className="text-base font-semibold tracking-tight">{APP_NAME}</b>
                        <span className="px-2 py-0.5 rounded-md bg-[var(--field)] border border-[var(--bd)] text-xs font-medium tabular-nums text-[var(--text)]">
                          v{currentAppVersion}
                        </span>
                        <span className="px-2 py-0.5 rounded-md bg-[var(--field)] text-xs text-[var(--muted)]">
                          {isAndroidApk() ? 'Android APK' : 'Веб / PWA'}
                        </span>
                      </div>
                      <small className="block text-xs text-[var(--muted)] mt-0.5">
                        Автомобильный лаунчер с OBD-II телеметрией, навигацией и аудиоплеером
                      </small>
                    </div>
                  </div>

                  <a
                    href={GITHUB_REPO_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[var(--field)] border border-[var(--bd)] hover:border-[var(--blue)] text-xs font-medium text-[var(--text)] transition-colors shrink-0"
                  >
                    <span>GitHub · {GITHUB_REPO_SLUG}</span>
                    <ExternalLink className="w-3.5 h-3.5 text-[var(--muted)]" />
                  </a>
                </div>

                <div className="p-4 rounded-2xl bg-[var(--panel2)] border border-[var(--bd)] space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <b className="block text-sm font-semibold">Обновление с GitHub</b>
                      <small className="block text-xs text-[var(--muted)]">
                        {updateInfo
                          ? `Последняя проверка: ${new Date(updateInfo.checkedAt).toLocaleString('ru-RU', {
                              day: '2-digit',
                              month: '2-digit',
                              hour: '2-digit',
                              minute: '2-digit',
                            })}`
                          : `Репозиторий ${GITHUB_REPO_SLUG}`}
                      </small>
                    </div>
                    <button
                      type="button"
                      disabled={checkingUpdate}
                      onClick={() => void handleCheckGitHubUpdates(false)}
                      className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[var(--blue)] text-[var(--onb)] text-xs sm:text-sm font-medium disabled:opacity-60 transition shrink-0"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${checkingUpdate ? 'animate-spin' : ''}`} />
                      {checkingUpdate ? 'Проверка...' : 'Проверить обновления'}
                    </button>
                  </div>

                  {updateError && (
                    <div className="p-3 rounded-xl bg-[#ff5a5f]/12 border border-[#ff5a5f]/30 text-xs text-[#ff5a5f]">
                      {updateError}
                    </div>
                  )}

                  {updateInfo && (
                    <div className="p-3.5 rounded-xl bg-[var(--field)] border border-[var(--bd)] space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          {updateInfo.hasUpdate ? (
                            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md bg-[#35d66b]/18 text-[#1faa55] dark:text-[#35d66b] text-xs font-semibold">
                              Доступна новая версия {updateInfo.latestVersion}
                            </span>
                          ) : updateInfo.source === 'commit' ? (
                            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md bg-[var(--blue)]/15 text-[var(--blue)] text-xs font-semibold">
                              {updateInfo.releaseName || updateInfo.latestVersion}
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md bg-[#35d66b]/15 text-[#1faa55] dark:text-[#35d66b] text-xs font-semibold">
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              Актуальная версия ({updateInfo.latestVersion})
                            </span>
                          )}
                        </div>
                        {updateInfo.publishedAt && (
                          <span className="text-[0.6875rem] text-[var(--muted)] tabular-nums">
                            {new Date(updateInfo.publishedAt).toLocaleDateString('ru-RU')}
                          </span>
                        )}
                      </div>

                      {updateInfo.notes && (
                        <div className="text-xs text-[var(--muted)] leading-relaxed whitespace-pre-line max-h-32 overflow-y-auto pr-1">
                          {updateInfo.notes}
                        </div>
                      )}

                      <div className="flex flex-wrap items-center gap-2 pt-0.5">
                        {updateInfo.apkDownloadUrl && (
                          <a
                            href={updateInfo.apkDownloadUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            download={updateInfo.apkFileName}
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[var(--blue)] text-[var(--onb)] text-xs font-medium"
                          >
                            <Download className="w-3.5 h-3.5" />
                            Скачать APK
                            {updateInfo.apkSizeBytes ? ` (${formatBytesRu(updateInfo.apkSizeBytes)})` : ''}
                          </a>
                        )}
                        <a
                          href={updateInfo.htmlUrl || GITHUB_RELEASES_URL}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[var(--panel)] border border-[var(--bd)] hover:border-[var(--blue)] text-xs font-medium text-[var(--text)] transition-colors"
                        >
                          <span>{updateInfo.source === 'commit' ? 'Открыть на GitHub' : 'Страница релиза'}</span>
                          <ExternalLink className="w-3.5 h-3.5 text-[var(--muted)]" />
                        </a>
                        {!isAndroidApk() && (
                          <button
                            type="button"
                            disabled={refreshingWeb}
                            onClick={async () => {
                              setRefreshingWeb(true);
                              await refreshWebAppServiceWorker();
                              window.location.reload();
                            }}
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[var(--panel)] border border-[var(--bd)] hover:border-[var(--blue)] text-xs font-medium text-[var(--text)] transition-colors"
                          >
                            <RefreshCw className={`w-3.5 h-3.5 ${refreshingWeb ? 'animate-spin' : ''}`} />
                            Обновить веб-приложение
                          </button>
                        )}
                      </div>
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <button
                    onClick={() => {
                      if (!openAndroidHomeChooser()) {
                        onToast('Доступно только внутри собранного Android APK', { sev: 'info' });
                      }
                    }}
                    className="p-4 rounded-2xl bg-[var(--panel2)] border border-[var(--bd)] hover:border-[var(--blue)] text-left transition-colors"
                  >
                    <b className="block text-sm font-semibold">Выбрать лаунчером по умолчанию</b>
                    <small className="block text-xs text-[var(--muted)] mt-1">
                      Откроет системное окно Android для назначения TRON главным экраном (Home).
                    </small>
                  </button>

                  <button
                    onClick={() => {
                      if (!openAndroidSystemSettings()) {
                        onToast('Доступно только внутри собранного Android APK', { sev: 'info' });
                      }
                    }}
                    className="p-4 rounded-2xl bg-[var(--panel2)] border border-[var(--bd)] hover:border-[var(--blue)] text-left transition-colors"
                  >
                    <b className="block text-sm font-semibold">Системные настройки Android</b>
                    <small className="block text-xs text-[var(--muted)] mt-1">
                      Быстрый переход в Wi-Fi, Bluetooth и параметры головного устройства.
                    </small>
                  </button>
                </div>
              </>
            )}
              </div>
            </div>
          </div>
        </div>
      </div>

      {showOfflineInfo && (
        <div
          className="anim-backdrop fixed inset-0 z-[70] bg-black/75 flex items-center justify-center p-4"
          onClick={() => setShowOfflineInfo(false)}
        >
          <div
            className="anim-modal w-full max-w-md max-h-full overflow-y-auto no-scrollbar rounded-3xl bg-[var(--panel)] border border-[var(--bd)] shadow-2xl p-5 sm:p-6 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex flex-col items-center text-center">
              <h3 className="text-lg font-semibold">Офлайн-карта</h3>
              <div className="w-10 h-1 rounded-full bg-[#ff514d] mt-1.5" />
            </div>

            <div className="space-y-3 text-xs sm:text-sm leading-relaxed text-[var(--text)]">
              <p>
                <b>1. Вариант с файлом (.pmtiles):</b> на компьютере или телефоне подготовьте или скачайте карту нужной страны/области в формате{' '}
                <code className="px-1.5 py-0.5 rounded bg-[var(--field)] text-[var(--text)]">.pmtiles</code>{' '}
                (OpenStreetMap /{' '}
                <a
                  href="https://maps.protomaps.com/builds/"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-[var(--blue)] underline"
                >
                  maps.protomaps.com/builds
                </a>
                ).
              </p>

              <p>
                <b>2. Перенос на магнитолу:</b> скопируйте файл{' '}
                <code className="px-1.5 py-0.5 rounded bg-[var(--field)] text-[var(--text)]">.pmtiles</code> на USB-накопитель или в папку{' '}
                <b>Download</b> устройства.
              </p>

              <p>
                <b>3. Подключение:</b> в <b>Настройках → Карта и погода → Офлайн-карта</b> нажмите{' '}
                <b>«Файл карты»</b> и выберите его.
              </p>

              <p className="text-[var(--muted)]">
                Альтернативно можно нажать <b>«Скачать»</b> прямо в этом разделе — карта вокруг текущего города сохранится в память устройства без ПК.
              </p>

              <p className="text-[var(--muted)]">
                При включённой опции «Использовать офлайн-карту даже с интернетом» она работает на главном экране всегда. Чтобы обновить файл, просто замените его.
              </p>
            </div>

            <button
              type="button"
              onClick={() => setShowOfflineInfo(false)}
              className="w-full py-3.5 rounded-2xl bg-[var(--blue)] text-[var(--onb)] font-semibold text-sm sm:text-base active:scale-[0.99] transition-transform"
            >
              ОК
            </button>
          </div>
        </div>
      )}

      {/* Existing Custom Maintenance Item Action Modal */}
      {selectedCustomId && (() => {
        const item = (prefs.m.customItems || []).find((x) => x.id === selectedCustomId);
        if (!item) return null;
        const ev = evaluateCustomMaintenanceItem(item, prefs.m.odo);
        const color = ev.sev === 'bad' ? '#ff5a5f' : ev.sev === 'warn' ? '#f5b82e' : 'var(--blue)';
        return (
          <div
            className="anim-backdrop fixed inset-0 z-[70] bg-black/75 flex items-center justify-center p-3 sm:p-4"
            onClick={() => setSelectedCustomId(null)}
          >
            <div
              className="anim-modal w-full max-w-md max-h-full rounded-3xl bg-[var(--panel)] border border-[var(--bd)] shadow-2xl flex flex-col overflow-hidden"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="px-5 pt-5 pb-3 flex items-center gap-3 shrink-0 border-b border-[var(--bd)]">
                <div className="w-10 h-10 rounded-xl bg-[var(--field)] grid place-items-center shrink-0">
                  <MaintenanceIcon icon={item.icon} className="w-5 h-5" style={{ color }} />
                </div>
                <div className="min-w-0 flex-1">
                  <h4 className="text-base font-semibold truncate">{item.title}</h4>
                  <span className="text-xs text-[var(--muted)] block truncate">{ev.subtitle}</span>
                </div>
                <span className="text-sm font-bold tabular-nums shrink-0" style={{ color }}>
                  {ev.dueText}
                </span>
              </div>

              <div className="p-5 flex-1 min-h-0 overflow-y-auto no-scrollbar space-y-2.5">
                <button
                  type="button"
                  onClick={() => {
                    const nowTs = Date.now();
                    onUpdatePrefs((p) => ({
                      ...p,
                      m: {
                        ...p.m,
                        customItems: (p.m.customItems || []).map((ci) =>
                          ci.id === item.id ? { ...ci, lastOdo: Math.round(p.m.odo), lastDateTs: nowTs } : ci
                        ),
                        history: [
                          {
                            id: `${nowTs}`,
                            date: nowTs,
                            odo: Math.round(p.m.odo),
                            title: item.title,
                            note: ev.subtitle,
                          },
                          ...p.m.history,
                        ],
                      },
                    }));
                    setSelectedCustomId(null);
                    onToast(`${item.title}: выполнено`, { sev: 'ok' });
                  }}
                  className="w-full py-3.5 px-4 rounded-2xl bg-[var(--blue)] text-[var(--onb)] font-semibold text-sm flex items-center justify-center gap-2"
                >
                  <CheckCircle2 className="w-4 h-4" /> Выполнено сейчас
                </button>

                <button
                  type="button"
                  onClick={() => openEditMaintWizard(item)}
                  className="w-full py-3 px-4 rounded-2xl bg-[var(--panel2)] border border-[var(--bd)] hover:border-[var(--blue)] text-sm font-medium transition-colors"
                >
                  Изменить интервал и значок
                </button>

                <button
                  type="button"
                  onClick={() => {
                    onUpdatePrefs((p) => ({
                      ...p,
                      m: {
                        ...p.m,
                        customItems: (p.m.customItems || []).filter((x) => x.id !== item.id),
                      },
                    }));
                    setSelectedCustomId(null);
                    onToast(`Удалено: ${item.title}`, { sev: 'info' });
                  }}
                  className="w-full py-3 px-4 rounded-2xl bg-[var(--panel2)] text-[#ff5a5f] text-sm font-medium flex items-center justify-center gap-2"
                >
                  <Trash2 className="w-4 h-4" /> Удалить
                </button>
              </div>

              <div className="px-5 py-3.5 border-t border-[var(--bd)] shrink-0">
                <button
                  type="button"
                  onClick={() => setSelectedCustomId(null)}
                  className="w-full py-3 rounded-2xl bg-[var(--panel2)] text-sm font-semibold"
                >
                  Отмена
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Multi-Step Add / Edit Custom Maintenance Wizard Modal */}
      {maintWizard && (() => {
        const draft = maintWizard;
        const maxYear = new Date().getFullYear() + 1;
        const maxDayForMonth = daysInMonth(draft.lastYear, draft.lastMonth);

        const advanceAfterMode = (nextMode: MaintenanceTrackMode) => {
          setMaintWizard((prev) =>
            prev
              ? {
                  ...prev,
                  mode: nextMode,
                  step: nextMode === 'time' ? 'time' : 'mileage',
                }
              : null
          );
        };

        const modalTitle =
          draft.step === 'preset'
            ? 'Добавить обслуживание'
            : draft.step === 'customTitle'
            ? 'Название обслуживания'
            : draft.step === 'icon'
            ? 'Выберите значок'
            : draft.step === 'time'
            ? 'Как часто?'
            : draft.step === 'date'
            ? 'Когда было в последний раз?'
            : draft.title || 'Обслуживание';

        return (
          <div
            className="anim-backdrop fixed inset-0 z-[70] bg-black/75 flex items-center justify-center p-3 sm:p-4"
            onClick={() => setMaintWizard(null)}
          >
            <div
              className="anim-modal w-full max-w-md max-h-full rounded-3xl bg-[var(--panel)] border border-[var(--bd)] shadow-2xl flex flex-col overflow-hidden"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="px-5 py-4 border-b border-[var(--bd)] text-center shrink-0">
                <h4 className="text-base sm:text-lg font-semibold truncate">{modalTitle}</h4>
              </div>

              <div className="flex-1 min-h-0 overflow-y-auto no-scrollbar">
                {draft.step === 'preset' && (
                  <div className="divide-y divide-[var(--bd)]">
                    {MAINTENANCE_PRESETS.map((preset) => (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() =>
                          setMaintWizard((prev) =>
                            prev
                              ? {
                                  ...prev,
                                  step: 'icon',
                                  title: preset.title,
                                  icon: preset.icon,
                                  mode: preset.defaultMode,
                                  intervalKm: preset.defaultKm ?? 15000,
                                  intervalTime: preset.defaultTime ?? 12,
                                  timeUnit: preset.defaultUnit ?? 'months',
                                }
                              : null
                          )
                        }
                        className="w-full px-5 py-3.5 text-left text-sm font-medium hover:bg-[var(--panel2)] transition-colors"
                      >
                        {preset.title}
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={() =>
                        setMaintWizard((prev) =>
                          prev ? { ...prev, step: 'customTitle', title: '' } : null
                        )
                      }
                      className="w-full px-5 py-3.5 text-left text-sm font-medium text-[var(--blue)] hover:bg-[var(--panel2)] transition-colors"
                    >
                      Другое (введите название)
                    </button>
                  </div>
                )}

                {draft.step === 'customTitle' && (
                  <div className="p-5 space-y-3">
                    <label className="text-xs text-[var(--muted)] block">Введите название работы или расхода</label>
                    <input
                      autoFocus
                      value={draft.title}
                      onChange={(e) =>
                        setMaintWizard((prev) => (prev ? { ...prev, title: e.target.value } : null))
                      }
                      placeholder="Например: Масло в АКПП"
                      maxLength={48}
                      className="w-full px-3.5 py-3 rounded-2xl bg-[var(--panel2)] border border-[var(--bd)] text-sm font-medium"
                    />
                  </div>
                )}

                {draft.step === 'icon' && (
                  <div className="p-5 grid grid-cols-4 gap-2.5">
                    {VALID_MAINT_ICONS.map((ic) => {
                      const active = draft.icon === ic;
                      return (
                        <button
                          key={ic}
                          type="button"
                          onClick={() =>
                            setMaintWizard((prev) => (prev ? { ...prev, icon: ic, step: 'mode' } : null))
                          }
                          aria-label={ic}
                          className={`aspect-square rounded-2xl grid place-items-center border transition-colors ${
                            active
                              ? 'bg-[var(--blue)] text-[var(--onb)] border-[var(--blue)]'
                              : 'bg-[var(--panel2)] text-[var(--text)] border-[var(--bd)] hover:border-[var(--blue)]'
                          }`}
                        >
                          <MaintenanceIcon icon={ic} className="w-6 h-6" />
                        </button>
                      );
                    })}
                  </div>
                )}

                {draft.step === 'mode' && (
                  <div className="divide-y divide-[var(--bd)]">
                    {(
                      [
                        { id: 'mileage', label: 'По пробегу' },
                        { id: 'time', label: 'По времени' },
                        { id: 'both', label: 'Что наступит раньше' },
                      ] as { id: MaintenanceTrackMode; label: string }[]
                    ).map((opt) => {
                      const active = draft.mode === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => advanceAfterMode(opt.id)}
                          className="w-full px-5 py-4 flex items-center justify-between gap-3 hover:bg-[var(--panel2)] transition-colors text-left"
                        >
                          <span className="text-sm font-medium">{opt.label}</span>
                          <span
                            className={`w-5 h-5 rounded-full border-2 grid place-items-center shrink-0 ${
                              active ? 'border-[var(--blue)]' : 'border-[var(--muted)]'
                            }`}
                          >
                            {active && <span className="w-2.5 h-2.5 rounded-full bg-[var(--blue)]" />}
                          </span>
                        </button>
                      );
                    })}
                    {draft.editingId && (
                      <button
                        type="button"
                        onClick={() =>
                          setMaintWizard((prev) => (prev ? { ...prev, step: 'icon' } : null))
                        }
                        className="w-full px-5 py-3.5 flex items-center justify-between gap-3 hover:bg-[var(--panel2)] transition-colors text-left text-xs text-[var(--blue)] font-medium"
                      >
                        <span>Сменить значок</span>
                        <MaintenanceIcon icon={draft.icon} className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                )}

                {draft.step === 'mileage' && (
                  <div className="p-5 space-y-4">
                    <div className="space-y-1.5">
                      <label className="text-xs text-[var(--muted)] block">Интервал (км)</label>
                      <NumericInput
                        value={draft.intervalKm}
                        min={100}
                        max={500000}
                        fallback={10000}
                        ariaLabel="Интервал в километрах"
                        onCommit={(val) =>
                          setMaintWizard((prev) => (prev ? { ...prev, intervalKm: val } : null))
                        }
                        className="w-full px-3.5 py-2.5 rounded-2xl bg-[var(--panel2)] border border-[var(--bd)] text-base font-bold tabular-nums"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label className="text-xs text-[var(--muted)] block">Пробег при последнем обслуживании (км)</label>
                      <NumericInput
                        value={draft.lastOdo}
                        min={0}
                        max={2000000}
                        fallback={Math.round(prefs.m.odo)}
                        ariaLabel="Пробег последнего обслуживания"
                        onCommit={(val) =>
                          setMaintWizard((prev) => (prev ? { ...prev, lastOdo: val } : null))
                        }
                        className="w-full px-3.5 py-2.5 rounded-2xl bg-[var(--panel2)] border border-[var(--bd)] text-base font-bold tabular-nums"
                      />
                    </div>
                  </div>
                )}

                {draft.step === 'time' && (
                  <div className="p-5 space-y-4">
                    <NumericInput
                      value={draft.intervalTime}
                      min={1}
                      max={3650}
                      fallback={12}
                      ariaLabel="Периодичность"
                      onCommit={(val) =>
                        setMaintWizard((prev) => (prev ? { ...prev, intervalTime: val } : null))
                      }
                      className="w-full px-4 py-3 rounded-2xl bg-[var(--panel2)] border border-[var(--bd)] text-lg font-bold tabular-nums"
                    />
                    <div className="grid grid-cols-3 gap-2">
                      {(
                        [
                          { id: 'days', label: 'Дни' },
                          { id: 'weeks', label: 'Недели' },
                          { id: 'months', label: 'Месяцы' },
                        ] as { id: MaintenanceTimeUnit; label: string }[]
                      ).map((u) => {
                        const active = draft.timeUnit === u.id;
                        return (
                          <button
                            key={u.id}
                            type="button"
                            onClick={() =>
                              setMaintWizard((prev) => (prev ? { ...prev, timeUnit: u.id } : null))
                            }
                            className={`py-2.5 px-2 rounded-xl border text-xs sm:text-sm font-medium flex items-center justify-center gap-1.5 transition-colors ${
                              active
                                ? 'bg-[var(--blue)]/15 border-[var(--blue)] text-[var(--text)]'
                                : 'bg-[var(--panel2)] border-[var(--bd)] text-[var(--muted)]'
                            }`}
                          >
                            <span
                              className={`w-3.5 h-3.5 rounded-full border-2 grid place-items-center shrink-0 ${
                                active ? 'border-[var(--blue)]' : 'border-[var(--muted)]'
                              }`}
                            >
                              {active && <span className="w-1.5 h-1.5 rounded-full bg-[var(--blue)]" />}
                            </span>
                            {u.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {draft.step === 'date' && (
                  <div className="p-5 grid grid-cols-3 gap-3 text-center">
                    {/* Day */}
                    <div className="p-3 rounded-2xl bg-[var(--panel2)] flex flex-col items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          setMaintWizard((prev) =>
                            prev
                              ? { ...prev, lastDay: prev.lastDay >= maxDayForMonth ? 1 : prev.lastDay + 1 }
                              : null
                          )
                        }
                        aria-label="День плюс"
                        className="p-1.5 rounded-xl hover:bg-[var(--field)]"
                      >
                        <ChevronUp className="w-5 h-5" />
                      </button>
                      <b className="text-2xl font-bold tabular-nums">{Math.min(draft.lastDay, maxDayForMonth)}</b>
                      <button
                        type="button"
                        onClick={() =>
                          setMaintWizard((prev) =>
                            prev
                              ? { ...prev, lastDay: prev.lastDay <= 1 ? maxDayForMonth : prev.lastDay - 1 }
                              : null
                          )
                        }
                        aria-label="День минус"
                        className="p-1.5 rounded-xl hover:bg-[var(--field)]"
                      >
                        <ChevronDown className="w-5 h-5" />
                      </button>
                    </div>

                    {/* Month */}
                    <div className="p-3 rounded-2xl bg-[var(--panel2)] flex flex-col items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          setMaintWizard((prev) => {
                            if (!prev) return null;
                            const nextM = prev.lastMonth >= 12 ? 1 : prev.lastMonth + 1;
                            const safeD = Math.min(prev.lastDay, daysInMonth(prev.lastYear, nextM));
                            return { ...prev, lastMonth: nextM, lastDay: safeD };
                          })
                        }
                        aria-label="Месяц плюс"
                        className="p-1.5 rounded-xl hover:bg-[var(--field)]"
                      >
                        <ChevronUp className="w-5 h-5" />
                      </button>
                      <b className="text-2xl font-bold">{MONTHS_SHORT_RU[draft.lastMonth - 1]}</b>
                      <button
                        type="button"
                        onClick={() =>
                          setMaintWizard((prev) => {
                            if (!prev) return null;
                            const nextM = prev.lastMonth <= 1 ? 12 : prev.lastMonth - 1;
                            const safeD = Math.min(prev.lastDay, daysInMonth(prev.lastYear, nextM));
                            return { ...prev, lastMonth: nextM, lastDay: safeD };
                          })
                        }
                        aria-label="Месяц минус"
                        className="p-1.5 rounded-xl hover:bg-[var(--field)]"
                      >
                        <ChevronDown className="w-5 h-5" />
                      </button>
                    </div>

                    {/* Year */}
                    <div className="p-3 rounded-2xl bg-[var(--panel2)] flex flex-col items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          setMaintWizard((prev) => {
                            if (!prev) return null;
                            const nextY = Math.min(maxYear, prev.lastYear + 1);
                            const safeD = Math.min(prev.lastDay, daysInMonth(nextY, prev.lastMonth));
                            return { ...prev, lastYear: nextY, lastDay: safeD };
                          })
                        }
                        aria-label="Год плюс"
                        className="p-1.5 rounded-xl hover:bg-[var(--field)]"
                      >
                        <ChevronUp className="w-5 h-5" />
                      </button>
                      <b className="text-2xl font-bold tabular-nums">{draft.lastYear}</b>
                      <button
                        type="button"
                        onClick={() =>
                          setMaintWizard((prev) => {
                            if (!prev) return null;
                            const nextY = Math.max(1990, prev.lastYear - 1);
                            const safeD = Math.min(prev.lastDay, daysInMonth(nextY, prev.lastMonth));
                            return { ...prev, lastYear: nextY, lastDay: safeD };
                          })
                        }
                        aria-label="Год минус"
                        className="p-1.5 rounded-xl hover:bg-[var(--field)]"
                      >
                        <ChevronDown className="w-5 h-5" />
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* Footer buttons */}
              <div className="px-5 py-3.5 border-t border-[var(--bd)] shrink-0 flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => setMaintWizard(null)}
                  className="flex-1 py-3 rounded-2xl bg-[var(--panel2)] text-sm font-semibold"
                >
                  Отмена
                </button>

                {draft.step === 'customTitle' && (
                  <button
                    type="button"
                    disabled={!draft.title.trim()}
                    onClick={() =>
                      setMaintWizard((prev) => (prev ? { ...prev, step: 'icon' } : null))
                    }
                    className="flex-1 py-3 rounded-2xl bg-[var(--blue)] text-[var(--onb)] text-sm font-semibold disabled:opacity-40"
                  >
                    Далее
                  </button>
                )}

                {draft.step === 'mileage' && (
                  <button
                    type="button"
                    onClick={() => {
                      if (draft.mode === 'both') {
                        setMaintWizard((prev) => (prev ? { ...prev, step: 'time' } : null));
                      } else {
                        saveMaintWizard(draft);
                      }
                    }}
                    className="flex-1 py-3 rounded-2xl bg-[var(--blue)] text-[var(--onb)] text-sm font-semibold"
                  >
                    {draft.mode === 'both' ? 'Далее' : 'Сохранить'}
                  </button>
                )}

                {draft.step === 'time' && (
                  <button
                    type="button"
                    onClick={() =>
                      setMaintWizard((prev) => (prev ? { ...prev, step: 'date' } : null))
                    }
                    className="flex-1 py-3 rounded-2xl bg-[var(--blue)] text-[var(--onb)] text-sm font-semibold"
                  >
                    Сохранить
                  </button>
                )}

                {draft.step === 'date' && (
                  <button
                    type="button"
                    onClick={() => saveMaintWizard(draft)}
                    className="flex-1 py-3 rounded-2xl bg-[var(--blue)] text-[var(--onb)] text-sm font-semibold"
                  >
                    Сохранить
                  </button>
                )}
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
});
