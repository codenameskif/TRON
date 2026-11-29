import React, { useRef, useState } from 'react';
import {
  ArrowUpDown,
  Bell,
  Bluetooth,
  BookOpen,
  Car,
  CarBattery,
  ChevronDown,
  ChevronUp,
  CloudSun,
  Contrast,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  FolderOpen,
  Fuel,
  HardDrive,
  Info,
  KeyRound,
  Lock,
  Map as MapIcon,
  MapPin,
  Navigation,
  Palette,
  Plus,
  Radio,
  RefreshCw,
  RotateCcw,
  Settings,
  Shield,
  Signal,
  Smartphone,
  Thermometer,
  Trash2,
  Upload,
  Wifi,
  Wrench,
  X,
} from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';
import {
  isAndroidApk,
  openAndroidHomeChooser,
  openAndroidSystemSettings,
} from '../services/androidBridge';
import type {
  CityCoord,
  FontFamilyKey,
  FontSizeIdx,
  MapColorMode,
  MapProviderMode,
  OsmTileSource,
  Prefs,
  StatusBarIconId,
  ThemeMode,
  TimeFormatMode,
} from '../types/launcher';
import { QUICK_MAP_APPS, getQuickMapOption } from '../utils/externalMaps';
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
import { getEnvGoogleMapsApiKey, isValidMapsApiKey } from './MapPanel';
import { NumericInput } from './NumericInput';
import { SegmentedSwitch } from './SegmentedSwitch';

export type SettingsCategory = 'view' | 'bar' | 'wx' | 'maint' | 'safe' | 'apk';

const STATUS_ICON_META: Record<StatusBarIconId, { label: string; icon: React.ReactNode }> = {
  fuel: { label: 'OBD Уровень топлива', icon: <Fuel className="w-5 h-5 shrink-0" /> },
  coolant: { label: 'OBD Температура ОЖ', icon: <Thermometer className="w-5 h-5 shrink-0" /> },
  voltage: { label: 'Напряжение', icon: <CarBattery className="w-5 h-5 shrink-0" /> },
  weather: { label: 'Погода', icon: <CloudSun className="w-5 h-5 shrink-0" /> },
  maint: { label: 'Статус обслуживания', icon: <Wrench className="w-5 h-5 shrink-0" /> },
  data: { label: 'Передача данных', icon: <ArrowUpDown className="w-5 h-5 shrink-0" /> },
  gsm: { label: 'Сеть GSM', icon: <Signal className="w-5 h-5 shrink-0" /> },
  wifi: { label: 'WiFi', icon: <Wifi className="w-5 h-5 shrink-0" /> },
  bt: { label: 'Bluetooth', icon: <Bluetooth className="w-5 h-5 shrink-0" /> },
  gps: { label: 'GPS', icon: <MapPin className="w-5 h-5 shrink-0" /> },
  hotspot: { label: 'Точка доступа', icon: <Radio className="w-5 h-5 shrink-0" /> },
  alerts: { label: 'Уведомления', icon: <Bell className="w-5 h-5 shrink-0" /> },
  wakelock: { label: 'Экран активен', icon: <Lock className="w-5 h-5 shrink-0" /> },
  theme: { label: 'Смена темы', icon: <Contrast className="w-5 h-5 shrink-0" /> },
};

interface SettingsModalProps {
  open: boolean;
  prefs: Prefs;
  initialCat?: SettingsCategory;
  gpsActive: boolean;
  activeCity?: CityCoord;
  gpsCoords?: { lat: number; lon: number } | null;
  androidAppsCount?: number;
  onClose: () => void;
  onUpdatePrefs: (updater: (prev: Prefs) => Prefs) => void;
  onRefreshWeather: () => void;
  onStartDrivingTest: () => void;
  onRefreshAndroidApps?: () => void;
  onToast: (msg: string, opts?: { sev?: 'bad' | 'warn' | 'ok' | 'info' }) => void;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  open,
  prefs,
  initialCat = 'view',
  gpsActive,
  activeCity,
  gpsCoords,
  androidAppsCount = 0,
  onClose,
  onUpdatePrefs,
  onRefreshWeather,
  onStartDrivingTest,
  onRefreshAndroidApps,
  onToast,
}) => {
  const [cat, setCat] = useState<SettingsCategory>(initialCat);
  const [barSubCat, setBarSubCat] = useState<'general' | 'icons'>('general');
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
  const [offlineRadiusKm, setOfflineRadiusKm] = useState<5 | 15 | 25>(15);
  const [offlineCacheStats, setOfflineCacheStats] = useState<{ count: number; bytes: number }>({ count: 0, bytes: 0 });
  const [offlineCacheMeta, setOfflineCacheMeta] = useState<OfflineCacheRegionMeta | null>(null);
  const [offlineDlProgress, setOfflineDlProgress] = useState<{ done: number; total: number } | null>(null);
  const offlineAbortRef = useRef<AbortController | null>(null);
  const offlineMapInputRef = useRef<HTMLInputElement | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const pwa = usePWAInstall();

  const refreshOfflineStats = React.useCallback(() => {
    getOfflineTilesStats().then(setOfflineCacheStats);
    getOfflineCacheMeta().then(setOfflineCacheMeta);
  }, []);

  React.useEffect(() => {
    if (open) {
      setCat(initialCat);
      setApiKeyInput(prefs.map.apiKey);
      setOsmOrsKeyInput(prefs.map.osmOrsApiKey);
      setOsmCustomUrlInput(prefs.map.osmCustomTileUrl);
      setOsmTileKeyInput(prefs.map.osmTileApiKey);
      refreshOfflineStats();
    }
  }, [
    open,
    initialCat,
    prefs.map.apiKey,
    prefs.map.osmOrsApiKey,
    prefs.map.osmCustomTileUrl,
    prefs.map.osmTileApiKey,
    refreshOfflineStats,
  ]);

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

  const cats: { id: SettingsCategory; label: string; icon: React.ReactNode }[] = [
    { id: 'view', label: 'Внешний вид', icon: <Palette className="w-4 h-4" /> },
    { id: 'bar', label: 'Строка состояния', icon: <Bell className="w-4 h-4" /> },
    { id: 'wx', label: 'Карта и погода', icon: <CloudSun className="w-4 h-4" /> },
    { id: 'maint', label: 'Обслуживание', icon: <Car className="w-4 h-4" /> },
    { id: 'safe', label: 'Безопасность', icon: <Shield className="w-4 h-4" /> },
    { id: 'apk', label: 'Android и APK', icon: <Smartphone className="w-4 h-4" /> },
  ];
  const apkActive = isAndroidApk();

  const ToggleRow: React.FC<{ label: string; hint?: string; checked: boolean; onChange: (v: boolean) => void }> = ({
    label,
    hint,
    checked,
    onChange,
  }) => (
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
  );

  const activeCat = cats.find((x) => x.id === cat);

  return (
    <div
      className="anim-backdrop fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-2 md:p-5"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Настройки"
        className="anim-modal w-full max-w-5xl h-[90vh] rounded-3xl bg-[var(--panel)] border border-[var(--bd)] shadow-2xl flex flex-col overflow-hidden"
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

            <div className="flex-1 min-h-0 overflow-y-auto scroll-smooth p-4 md:p-6">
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
                      {FONT_SCALE_PRESETS[prefs.fs]?.label ?? 'Обычный'} · {FONT_SCALE_PRESETS[prefs.fs]?.pct ?? '100%'}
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

                {!pwa.isInstalled && (
                  <div className="p-4 rounded-2xl bg-[var(--panel2)] flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <Smartphone className="w-5 h-5 text-[var(--blue)]" />
                      <div>
                        <b className="block text-sm">Установить как приложение (PWA)</b>
                        <small className="text-xs text-[var(--muted)]">
                          {pwa.isIOS
                            ? 'В Safari нажмите «Поделиться» → «На экран Домой»'
                            : 'Полноэкранный запуск без адресной строки и оффлайн-работа'}
                        </small>
                      </div>
                    </div>
                    {pwa.isInstallable && (
                      <button
                        onClick={() => pwa.install()}
                        className="px-4 py-2 rounded-xl bg-[var(--blue)] text-[var(--onb)] text-sm font-medium"
                      >
                        Установить
                      </button>
                    )}
                  </div>
                )}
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
                if (e.button !== 0 && e.pointerType === 'mouse') return;
                clearDragHandlers();
                dragStartRef.current = { x: e.clientX, y: e.clientY, id };

                dragHoldTimerRef.current = setTimeout(() => {
                  dragActiveRef.current = id;
                  setDragIconId(id);
                  suppressNextClickRef.current = true;
                }, 200);

                const onMove = (ev: PointerEvent) => {
                  const start = dragStartRef.current;
                  if (!start) return;
                  if (!dragActiveRef.current) {
                    const dist = Math.hypot(ev.clientX - start.x, ev.clientY - start.y);
                    if (dist > 8) {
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
                  window.removeEventListener('pointermove', onMove);
                  window.removeEventListener('pointerup', onUp);
                  window.removeEventListener('pointercancel', onUp);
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
                  <div className="space-y-3.5">
                    <div className="flex flex-wrap items-center justify-between gap-2 px-1">
                      <p className="text-sm text-[var(--text)] font-medium">
                        Настройки значков (нажмите и удерживайте для перемещения и сортировки)
                      </p>
                      <button
                        type="button"
                        onClick={() => {
                          onUpdatePrefs((p) => ({
                            ...p,
                            st: {
                              ...p.st,
                              iconOrder: DEFAULT_STATUS_BAR_ICON_ORDER.slice(),
                              hiddenIcons: DEFAULT_STATUS_BAR_HIDDEN_ICONS.slice(),
                              bl: 1,
                              wk: 1,
                              th: 1,
                              wf: 0,
                              bt: 0,
                              md: 1,
                              hs: 0,
                            },
                          }));
                          onToast('Порядок и состав значков сброшены', { sev: 'info' });
                        }}
                        className="inline-flex items-center gap-1.5 text-xs text-[var(--muted)] hover:text-[var(--text)] px-2.5 py-1.5 rounded-xl bg-[var(--panel2)] transition-colors"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        Сбросить
                      </button>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 select-none touch-none">
                      {iconOrder.map((id) => {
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
                              if (suppressNextClickRef.current) return;
                              toggleBarIcon(id);
                            }}
                            aria-pressed={enabled}
                            className={`flex items-center gap-3 min-h-[64px] px-4 py-3 rounded-2xl border text-left transition-all cursor-grab active:cursor-grabbing ${
                              isDragging
                                ? 'scale-[1.04] ring-2 ring-[var(--blue)] shadow-2xl z-10 bg-[var(--panel2)] border-[var(--blue)] text-[var(--text)]'
                                : enabled
                                ? 'bg-[var(--panel2)] border-[var(--bd)] text-[var(--text)] hover:brightness-105'
                                : 'bg-[var(--bg)]/75 border-transparent text-[var(--dim)] opacity-70 hover:opacity-90'
                            }`}
                          >
                            <span className={enabled ? 'text-[var(--text)]' : 'text-[var(--dim)]'}>{meta.icon}</span>
                            <span className="text-xs sm:text-sm font-medium leading-tight">{meta.label}</span>
                          </button>
                        );
                      })}
                    </div>

                    <p className="text-xs text-[var(--muted)] px-1">
                      Нажмите на карточку, чтобы включить или скрыть значок в строке состояния. Зажмите и перетащите карточку, чтобы изменить порядок.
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
                        ? '2D Классика (CARTO)'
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
                      { value: 'carto', label: '2D CARTO' },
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
                  const hasLegacyCache = offlineCacheStats.count > 0 && !offlineCacheMeta;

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
                          Старый кэш ({offlineCacheStats.count} тайлов) мог загрузиться с заблокированного сервера OpenStreetMap. Нажмите <b>«Скачать»</b>, чтобы автоматически заменить его рабочими картами CARTO.
                        </div>
                      )}

                      <div className="p-3 rounded-xl bg-[var(--field)] border border-[var(--bd)] space-y-2.5">
                        <div>
                          <span className="block text-xs sm:text-sm font-medium">Скачать область вокруг авто (CARTO)</span>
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
                            { value: 'carto' as OsmTileSource, label: 'CARTO 2D' },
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

            {cat === 'maint' && (
              <>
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
            )}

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

                <div className="p-4 rounded-2xl bg-[var(--panel2)] flex items-center justify-between gap-3">
                  <div>
                    <b className="block text-sm">Проверка режима вождения</b>
                    <small className="text-xs text-[var(--muted)]">
                      Откроет экран движения; для выхода удерживайте «Я пассажир» 1.5 с
                    </small>
                  </div>
                  <button
                    onClick={() => {
                      onClose();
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
                <div className="p-4 rounded-2xl bg-[var(--panel2)] flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <span
                      className={`w-3 h-3 rounded-full shrink-0 ${
                        apkActive ? 'bg-[#35d66b]' : 'bg-[#f5b82e]'
                      }`}
                    />
                    <div>
                      <b className="block text-sm">
                        {apkActive ? 'Нативный мост AndroidLauncher активен' : 'Запущено в браузере / PWA'}
                      </b>
                      <small className="text-xs text-[var(--muted)]">
                        {apkActive
                          ? `Доступно приложений Android: ${androidAppsCount}`
                          : 'Соберите проект в APK-оболочку, чтобы запускать сторонние программы и заменить рабочий стол.'}
                      </small>
                    </div>
                  </div>
                  {apkActive && onRefreshAndroidApps && (
                    <button
                      onClick={() => {
                        onRefreshAndroidApps();
                        onToast('Список приложений обновлён', { sev: 'ok' });
                      }}
                      className="px-3.5 py-2 rounded-xl bg-[var(--field)] border border-[var(--bd)] text-xs font-medium flex items-center gap-1.5"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      Обновить
                    </button>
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
                      Откроет системное окно Android для назначения AutoDash главным экраном (Home).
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

                <div className="p-4 rounded-2xl bg-[var(--panel2)] space-y-2.5">
                  <b className="block text-sm font-semibold">Сборка Android APK (Home Launcher)</b>
                  <ol className="text-xs text-[var(--muted)] space-y-1.5 list-decimal list-inside leading-relaxed">
                    <li>
                      Выполните <code className="px-1.5 py-0.5 rounded bg-[var(--field)] text-[var(--text)]">npm run build</code> — готовый веб-интерфейс соберётся в папку <code className="px-1.5 py-0.5 rounded bg-[var(--field)] text-[var(--text)]">dist/</code>.
                    </li>
                    <li>
                      В проекте добавлена готовая папка <code className="px-1.5 py-0.5 rounded bg-[var(--field)] text-[var(--text)]">android-wrapper/</code> с <code className="px-1.5 py-0.5 rounded bg-[var(--field)] text-[var(--text)]">AndroidManifest.xml</code> (<code className="px-1 py-0.5 rounded bg-[var(--field)]">CATEGORY_HOME</code>, альбомная ориентация, полноэкранный режим без системного статус-бара) и <code className="px-1.5 py-0.5 rounded bg-[var(--field)] text-[var(--text)]">MainActivity.kt</code> (WebViewAssetLoader + мост <code className="px-1 py-0.5 rounded bg-[var(--field)]">AndroidLauncher</code>).
                    </li>
                    <li>
                      Для сборки через GitHub добавлен workflow <code className="px-1.5 py-0.5 rounded bg-[var(--field)] text-[var(--text)]">.github/workflows/build-apk.yml</code>: после пуша или ручного запуска в разделе Actions готовый <code className="px-1.5 py-0.5 rounded bg-[var(--field)] text-[var(--text)]">AutoDash-debug.apk</code> доступен в артефактах сборки.
                    </li>
                    <li>
                      При локальной сборке в Android Studio выполните <code className="px-1.5 py-0.5 rounded bg-[var(--field)] text-[var(--text)]">npm run build && npm run android:sync</code> и соберите APK.
                    </li>
                    <li>
                      После установки на магнитолу нажмите кнопку «Домой» и выберите <b>AutoDash</b> всегда.
                    </li>
                  </ol>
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
          className="anim-backdrop fixed inset-0 z-[70] bg-black/65 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setShowOfflineInfo(false)}
        >
          <div
            className="anim-modal w-full max-w-md rounded-3xl bg-[var(--panel)] border border-[var(--bd)] shadow-2xl p-5 sm:p-6 space-y-4"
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
    </div>
  );
};
