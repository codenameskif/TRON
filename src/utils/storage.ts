import type {
  AppId,
  BuiltinAppId,
  CurrencyCode,
  CustomPidDef,
  LanguageCode,
  MapShortcut,
  MapShortcutIcon,
  Prefs,
  RoadTripChecklistItem,
  RoadTripConfig,
  StatusBarConfig,
  StatusBarIconId,
  TpmsConfig,
  TpmsWheelPid,
  TripState,
  WidgetKind,
} from '../types/launcher';
import {
  createDefaultTireConfig,
  normalizeCustomMaintenanceItems,
  normalizeTireConfig,
} from './maintenance';
import { createDefaultObdThresholds, normalizeObdThresholds } from './obdThresholds';

export const DEFAULT_STATUS_BAR_ICON_ORDER: StatusBarIconId[] = [
  'fuel',
  'coolant',
  'voltage',
  'alerts',
  'weather',
  'theme',
  'wifi',
  'bt',
  'data',
  'gsm',
  'rpm',
  'speed',
  'oilTemp',
  'oilPress',
  'cons',
  'load',
  'iat',
  'outTemp',
  'maint',
  'gps',
  'hotspot',
  'wakelock',
];

export const DEFAULT_STATUS_BAR_HIDDEN_ICONS: StatusBarIconId[] = [
  'rpm',
  'speed',
  'oilTemp',
  'oilPress',
  'cons',
  'load',
  'iat',
  'outTemp',
  'maint',
  'gps',
  'hotspot',
  'wakelock',
];

export function normalizeStatusBarConfig(raw?: Partial<StatusBarConfig>): StatusBarConfig {
  const base = {
    clk: raw?.clk ?? 1,
    sc: raw?.sc ?? 0,
    dt: raw?.dt ?? 0,
    wf: raw?.wf ?? 0,
    bt: raw?.bt ?? 0,
    md: raw?.md ?? 1,
    hs: raw?.hs ?? 1,
    bl: raw?.bl ?? 1,
    wc: raw?.wc ?? 0,
    th: raw?.th ?? 1,
    wk: raw?.wk ?? 0,
  };

  const validSet = new Set<StatusBarIconId>(DEFAULT_STATUS_BAR_ICON_ORDER);
  const defaultHiddenSet = new Set<StatusBarIconId>(DEFAULT_STATUS_BAR_HIDDEN_ICONS);
  const savedOrderSet = new Set<StatusBarIconId>();
  const order: StatusBarIconId[] = [];
  if (Array.isArray(raw?.iconOrder)) {
    for (const item of raw.iconOrder) {
      if (validSet.has(item as StatusBarIconId) && !order.includes(item as StatusBarIconId)) {
        order.push(item as StatusBarIconId);
        savedOrderSet.add(item as StatusBarIconId);
      }
    }
  }
  for (const defId of DEFAULT_STATUS_BAR_ICON_ORDER) {
    if (!order.includes(defId)) order.push(defId);
  }

  let hidden: StatusBarIconId[];
  if (Array.isArray(raw?.hiddenIcons)) {
    const hiddenSet = new Set<StatusBarIconId>(
      raw.hiddenIcons.filter((id): id is StatusBarIconId => validSet.has(id as StatusBarIconId))
    );
    // Keep newly added default-hidden icons hidden when migrating older saved configs
    for (const defId of DEFAULT_STATUS_BAR_ICON_ORDER) {
      if (!savedOrderSet.has(defId) && defaultHiddenSet.has(defId)) {
        hiddenSet.add(defId);
      }
    }
    hidden = Array.from(hiddenSet);
  } else {
    const legacyHidden = new Set<StatusBarIconId>(DEFAULT_STATUS_BAR_HIDDEN_ICONS);
    if (base.wf === 2) legacyHidden.add('wifi');
    if (base.bt === 2) legacyHidden.add('bt');
    if (base.md === 2) legacyHidden.add('data');
    if (base.hs === 1) legacyHidden.add('hotspot');
    if (!base.bl) legacyHidden.add('alerts');
    if (!base.wk) legacyHidden.add('wakelock');
    if (!base.th) legacyHidden.add('theme');
    hidden = Array.from(legacyHidden);
  }

  return {
    ...base,
    iconOrder: order,
    hiddenIcons: hidden,
  };
}

export const PREFS_KEY = 'hu_prefs_v2';
export const TRIP_KEY = 'hu_trip_v1';

export const ACCENTS: [string, string][] = [
  ['Синий', '#2e7bff'],
  ['Голубой', '#22b8e8'],
  ['Бирюзовый', '#14c2a3'],
  ['Зелёный', '#3ccf6e'],
  ['Лайм', '#a4d62b'],
  ['Жёлтый', '#f5b82e'],
  ['Оранжевый', '#ff8a2b'],
  ['Красный', '#ef4444'],
  ['Розовый', '#ec4899'],
  ['Фиолетовый', '#8b5cf6'],
];

export const FONTS = {
  oswald: 'Oswald',
  google: 'DM Sans',
  noto: 'Noto Sans Display',
} as const;

export const FONT_SCALE_PRESETS = [
  { idx: 0 as const, scale: 0.85, short: 'S', pct: '85%', label: 'Мелкий' },
  { idx: 1 as const, scale: 1, short: 'M', pct: '100%', label: 'Обычный' },
  { idx: 2 as const, scale: 1.15, short: 'L', pct: '115%', label: 'Крупный' },
  { idx: 3 as const, scale: 1.28, short: 'XL', pct: '128%', label: 'Максимум' },
] as const;

export const CURRENCY_OPTIONS: { code: CurrencyCode; symbol: string; name: string }[] = [
  { code: 'RUB', symbol: '₽', name: 'Рубль' },
  { code: 'KZT', symbol: '₸', name: 'Тенге' },
  { code: 'BYN', symbol: 'Br', name: 'Бел. рубль' },
  { code: 'UAH', symbol: '₴', name: 'Гривна' },
  { code: 'UZS', symbol: 'сум', name: 'Сум' },
  { code: 'KGS', symbol: 'с', name: 'Сом' },
  { code: 'USD', symbol: '$', name: 'Доллар' },
  { code: 'EUR', symbol: '€', name: 'Евро' },
];

export function getCurrencySymbol(code?: CurrencyCode): string {
  const found = CURRENCY_OPTIONS.find((c) => c.code === code);
  return found ? found.symbol : '₽';
}

export const LANGUAGE_OPTIONS: { code: LanguageCode; label: string; sub: string }[] = [
  { code: 'auto', label: 'Автоматически', sub: 'Автоматически: язык системы' },
  { code: 'ru', label: 'Русский', sub: 'Русский интерфейс' },
  { code: 'en', label: 'English', sub: 'English interface' },
  { code: 'kk', label: 'Қазақша', sub: 'Қазақша интерфейс' },
  { code: 'uk', label: 'Українська', sub: 'Український інтерфейс' },
];

export const AUTO_BACKUP_KEY = 'hu_autobackup_v1';

export interface AutoBackupSnapshot {
  savedAt: number;
  prefs: Prefs;
  trip: TripState;
}

export function loadAutoBackupMeta(): { savedAt: number } | null {
  try {
    const raw = localStorage.getItem(AUTO_BACKUP_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<AutoBackupSnapshot>;
    if (typeof parsed?.savedAt === 'number' && parsed?.prefs) {
      return { savedAt: parsed.savedAt };
    }
    return null;
  } catch {
    return null;
  }
}

export function writeAutoBackupSnapshot(prefs: Prefs, trip?: TripState): { savedAt: number } | null {
  try {
    const snap: AutoBackupSnapshot = {
      savedAt: Date.now(),
      prefs,
      trip: trip ?? loadTrip(),
    };
    localStorage.setItem(AUTO_BACKUP_KEY, JSON.stringify(snap));
    return { savedAt: snap.savedAt };
  } catch {
    return null;
  }
}

export const APP_CATALOG: Record<BuiltinAppId, { n: string; d: string; ok?: boolean }> = {
  map: { n: 'Карты', d: 'Навигация, позиция и поиск маршрута', ok: true },
  apps: { n: 'Приложения', d: 'Все модули и программы Android', ok: true },
  phone: { n: 'Телефон', d: 'Быстрый вызов и звонки', ok: true },
  tel: { n: 'Телеметрия и OBD', d: 'Диагностика, ошибки, кастомные PID' },
  trip: { n: 'Бортовой компьютер', d: 'Поездка, расход, запас хода', ok: true },
  roadtrip: { n: 'Дальняя дорога', d: 'Чек-лист, погода и готовность авто', ok: true },
  media: { n: 'Музыка', d: 'Быстрый запуск плеера или музыки', ok: true },
  wx: { n: 'Погода', d: 'Прогноз и дорожные предупреждения' },
  set: { n: 'Настройки', d: 'Экран, тема, погода, о программе' },
};

export const WIDGET_CATALOG: Record<WidgetKind, { n: string; s: [string, string][] }> = {
  speed: { n: 'Скорость', s: [['classic', 'Классика'], ['neon', 'Неон'], ['arc', 'Дуга'], ['digit', 'Цифры']] },
  rpm: { n: 'Обороты', s: [['neon', 'Неон'], ['digit', 'Цифры']] },
  trip: { n: 'Поездка', s: [['cards', 'Карточки'], ['compact', 'Компактный'], ['fuel', 'Топливо и расход']] },
  car: { n: 'Состояние авто', s: [['grid', 'Сетка'], ['list', 'Список'], ['six', '6 показателей']] },
  eco: { n: 'Эко-рейтинг', s: [['gauge', 'Шкала'], ['cards', 'Детальный']] },
  weather: { n: 'Погода', s: [['hours', 'По часам'], ['days', 'По дням']] },
  music: {
    n: 'Музыка',
    s: [
      ['cover', 'Классика'],
      ['orbital', 'Орбита'],
      ['mini', 'Градиент'],
      ['pulse', 'Студия'],
      ['viz', 'Аврора'],
      ['vinyl', 'Винил'],
    ],
  },
  compass: { n: 'Компас', s: [['dial', 'Циферблат'], ['digit', 'Цифры']] },
  tpms: { n: 'TPMS', s: [['car', 'Схема авто'], ['list', 'Список']] },
};

export const DEFAULT_CUSTOM_PID_PRESETS: Omit<CustomPidDef, 'id' | 'enabled'>[] = [
  { name: 'Температура АКПП (ATF)', header: '7E1', cmd: '221E1C', formula: 'A-40', unit: '°C', decimals: 0, max: 140 },
  { name: 'Давление масла (ЭБУ)', header: '7E0', cmd: '221470', formula: '(A*256+B)*0.01', unit: 'бар', decimals: 2, max: 7 },
  { name: 'Давление в шине ПЛ (TPMS)', header: '750', cmd: '2110', formula: 'A*1.373/100', unit: 'бар', decimals: 1, max: 3.5 },
  { name: 'Уровень заряда гибрида / SoC', header: '7E4', cmd: '220105', formula: 'A*100/255', unit: '%', decimals: 1, max: 100 },
  { name: 'Давление топлива (Rail)', header: '', cmd: '0123', formula: '(A*256+B)*10', unit: 'кПа', decimals: 0, max: 200000 },
];

export const TPMS_OBD_PRESETS: Record<'toyota' | 'hyundai', [TpmsWheelPid, TpmsWheelPid, TpmsWheelPid, TpmsWheelPid]> = {
  toyota: [
    { header: '750', cmd: '2110', formula: 'A*1.373/100' },
    { header: '750', cmd: '2110', formula: 'B*1.373/100' },
    { header: '750', cmd: '2110', formula: 'C*1.373/100' },
    { header: '750', cmd: '2110', formula: 'D*1.373/100' },
  ],
  hyundai: [
    { header: '7A0', cmd: '22C00B', formula: 'A*0.01379' },
    { header: '7A0', cmd: '22C00B', formula: 'B*0.01379' },
    { header: '7A0', cmd: '22C00B', formula: 'C*0.01379' },
    { header: '7A0', cmd: '22C00B', formula: 'D*0.01379' },
  ],
};

export function createDefaultTpmsConfig(): TpmsConfig {
  return {
    unit: 'bar',
    minBar: 1.9,
    maxBar: 2.6,
    obdProfile: 'auto',
    wheelPids: TPMS_OBD_PRESETS.toyota.map((x) => ({ ...x })) as TpmsConfig['wheelPids'],
  };
}

export const DOCK_DEFAULT: (AppId | null)[] = ['map', 'apps', 'tel', 'media', 'wx', null];

export const DEFAULT_MAP_SHORTCUTS: MapShortcut[] = [
  { id: 'home', label: 'Домой', icon: 'home', lat: null, lng: null },
  { id: 'work', label: 'Работа', icon: 'work', lat: null, lng: null },
  { id: 'wash', label: 'Мойка', icon: 'wash', lat: null, lng: null, searchQuery: 'автомойка' },
  { id: 'fuel', label: 'Заправка', icon: 'fuel', lat: null, lng: null, searchQuery: 'АЗС заправка' },
];

const VALID_SHORTCUT_ICONS: MapShortcutIcon[] = ['home', 'work', 'wash', 'fuel', 'pin'];

export function normalizeMapShortcuts(raw?: unknown): MapShortcut[] {
  if (!Array.isArray(raw) || raw.length === 0) {
    return DEFAULT_MAP_SHORTCUTS.map((s) => ({ ...s }));
  }
  const out: MapShortcut[] = [];
  for (const item of raw.slice(0, 6)) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Partial<MapShortcut>;
    const id = String(obj.id || `sc_${out.length}`).slice(0, 32);
    const label = String(obj.label || 'Точка').trim().slice(0, 18) || 'Точка';
    const icon: MapShortcutIcon = VALID_SHORTCUT_ICONS.includes(obj.icon as MapShortcutIcon)
      ? (obj.icon as MapShortcutIcon)
      : 'pin';
    const lat = typeof obj.lat === 'number' && Number.isFinite(obj.lat) ? obj.lat : null;
    const lng = typeof obj.lng === 'number' && Number.isFinite(obj.lng) ? obj.lng : null;
    out.push({
      id,
      label,
      icon,
      placeName: obj.placeName ? String(obj.placeName).slice(0, 64) : undefined,
      address: obj.address ? String(obj.address).slice(0, 140) : undefined,
      lat,
      lng,
      searchQuery: obj.searchQuery ? String(obj.searchQuery).slice(0, 64) : undefined,
    });
  }
  return out.length > 0 ? out : DEFAULT_MAP_SHORTCUTS.map((s) => ({ ...s }));
}

export const DEFAULT_ROAD_TRIP_CHECKLIST: RoadTripChecklistItem[] = [
  { id: 'rt_fuel', label: 'Топлива хватит до следующей АЗС с запасом', checked: false, hintKey: 'fuel' },
  { id: 'rt_fluids', label: 'Масло и ОЖ по меткам, омывайка', checked: false, hintKey: 'fluids' },
  { id: 'rt_tires', label: 'Давление в шинах, запаска и домкрат', checked: false, hintKey: 'tires' },
  { id: 'rt_docs', label: 'Документы: права, СТС, ОСАГО', checked: false, hintKey: 'docs' },
  { id: 'rt_safety', label: 'Аптечка, огнетушитель, знак аварийной остановки', checked: false, hintKey: 'safety' },
  { id: 'rt_offline', label: 'Вода, телефон заряжен, карта скачана офлайн', checked: false, hintKey: 'offline' },
];

export function createDefaultRoadTripConfig(): RoadTripConfig {
  return {
    plannedDistanceKm: 400,
    manualFuelPct: null,
    checklist: DEFAULT_ROAD_TRIP_CHECKLIST.map((x) => ({ ...x })),
  };
}

export function normalizeRoadTripConfig(raw?: Partial<RoadTripConfig>): RoadTripConfig {
  const def = createDefaultRoadTripConfig();
  if (!raw || typeof raw !== 'object') return def;
  const plannedDistanceKm =
    typeof raw.plannedDistanceKm === 'number' && Number.isFinite(raw.plannedDistanceKm)
      ? Math.min(10000, Math.max(20, Math.round(raw.plannedDistanceKm)))
      : def.plannedDistanceKm;
  const manualFuelPct =
    typeof raw.manualFuelPct === 'number' && Number.isFinite(raw.manualFuelPct)
      ? Math.min(100, Math.max(0, Math.round(raw.manualFuelPct)))
      : null;

  const validHintKeys = new Set<RoadTripChecklistItem['hintKey']>([
    'fuel',
    'fluids',
    'tires',
    'docs',
    'safety',
    'offline',
  ]);
  let checklist: RoadTripChecklistItem[] = [];
  if (Array.isArray(raw.checklist) && raw.checklist.length > 0) {
    const seen = new Set<string>();
    for (const item of raw.checklist.slice(0, 24)) {
      if (!item || typeof item !== 'object') continue;
      const id = String(item.id || `rt_${checklist.length}`).slice(0, 40);
      const label = String(item.label || '').trim().slice(0, 140);
      if (!label || seen.has(id)) continue;
      seen.add(id);
      const hk = validHintKeys.has(item.hintKey) ? item.hintKey : undefined;
      checklist.push({
        id,
        label,
        checked: Boolean(item.checked),
        custom: Boolean(item.custom),
        hintKey: hk,
      });
    }
  }
  if (checklist.length === 0) {
    checklist = def.checklist;
  }
  return { plannedDistanceKm, manualFuelPct, checklist };
}

export function isBuiltinAppId(id: string): id is BuiltinAppId {
  return Object.prototype.hasOwnProperty.call(APP_CATALOG, id);
}

export function normalizeDock(arr?: (AppId | null)[]): (AppId | null)[] {
  const seen = new Set<AppId>();
  const raw = Array.isArray(arr) ? arr : DOCK_DEFAULT;
  const cleaned: (AppId | null)[] = raw.map((k) => {
    const valid =
      typeof k === 'string' &&
      k !== 'set' &&
      (isBuiltinAppId(k) || (k.startsWith('pkg:') && k.length > 4));
    if (k && valid && !seen.has(k)) {
      seen.add(k);
      return k;
    }
    return null;
  });
  let n = cleaned.length;
  while (n > 0 && !cleaned[n - 1]) n--;
  cleaned.length = Math.max(4, n + 1);
  for (let i = 0; i < cleaned.length; i++) {
    if (cleaned[i] === undefined) cleaned[i] = null;
  }
  return cleaned;
}

export function createDefaultPrefs(): Prefs {
  return {
    theme: 'dark',
    effects: 'auto',
    lastFps: null,
    acc: 0,
    bri: 100,
    abri: false,
    name: '',
    fs: 0,
    ff: 'oswald',
    drv: 1,
    drvT: 20,
    speedBeepOn: true,
    speedLimitKmh: 60,
    dock: DOCK_DEFAULT.slice(),
    tf: 'auto',
    st: normalizeStatusBarConfig(),
    m: {
      odo: 0,
      oilAt: 0,
      toAt: 0,
      tire: 1,
      tireAt: 0,
      oi: 10000,
      si: 10000,
      tireConfig: createDefaultTireConfig(),
      customItems: [],
      showNearestOnHome: true,
      history: [],
    },
    obd: null,
    wxOn: true,
    wu: 'c',
    wc: null,
    wa: null,
    wd: {
      w: 'speed',
      s: {
        speed: 'classic',
        rpm: 'neon',
        trip: 'cards',
        car: 'grid',
        eco: 'gauge',
        weather: 'hours',
        music: 'cover',
        compass: 'dial',
        tpms: 'car',
      },
    },
    wakeLock: true,
    tankLiters: 55,
    fuelPrice: 245,
    currency: 'RUB',
    obdAlertsOn: true,
    obdThresholds: createDefaultObdThresholds(),
    customPids: [],
    tpmsManual: { values: [null, null, null, null], updatedAt: null },
    tpms: createDefaultTpmsConfig(),
    mapShortcuts: DEFAULT_MAP_SHORTCUTS.map((s) => ({ ...s })),
    map: {
      provider: 'auto',
      colorMode: 'auto',
      view3D: true,
      openFreeMapMigrated: true,
      quickMapApp: 'google',
      apiKey: '',
      trafficDefault: true,
      followCarDefault: true,
      osmTileSource: 'openfreemap',
      osmCustomTileUrl: '',
      osmTileApiKey: '',
      osmOrsApiKey: '',
      offlinePreferEvenOnline: false,
      offlineFile: null,
    },
    music: {
      quickMusicApp: 'builtin',
      interceptSystemMedia: true,
    },
    roadTrip: createDefaultRoadTripConfig(),
    lang: 'auto',
    autoBackup: false,
  };
}

export function loadPrefs(): Prefs {
  const def = createDefaultPrefs();
  try {
    const raw = localStorage.getItem(PREFS_KEY) || localStorage.getItem('hu_prefs_v1');
    if (!raw) return def;
    const parsed = JSON.parse(raw);
    const merged: Prefs = {
      ...def,
      ...parsed,
      st: normalizeStatusBarConfig(parsed.st),
      m: {
        ...def.m,
        ...(parsed.m || {}),
        tireConfig: normalizeTireConfig(parsed.m?.tireConfig),
        customItems: normalizeCustomMaintenanceItems(parsed.m?.customItems),
        showNearestOnHome:
          parsed.m?.showNearestOnHome !== undefined ? Boolean(parsed.m.showNearestOnHome) : true,
        history: Array.isArray(parsed.m?.history) ? parsed.m.history : [],
      },
      wd: {
        w: Object.prototype.hasOwnProperty.call(WIDGET_CATALOG, parsed.wd?.w) ? parsed.wd.w : def.wd.w,
        s: { ...def.wd.s, ...(parsed.wd?.s || {}) },
      },
      obdAlertsOn: parsed.obdAlertsOn !== false,
      obdThresholds: normalizeObdThresholds(parsed.obdThresholds),
      customPids: Array.isArray(parsed.customPids) ? parsed.customPids : [],
      tpmsManual: parsed.tpmsManual?.values ? parsed.tpmsManual : def.tpmsManual,
      tpms: (() => {
        const rawTpms = parsed.tpms as Partial<TpmsConfig> | undefined;
        const unit = rawTpms?.unit === 'psi' || rawTpms?.unit === 'kpa' ? rawTpms.unit : 'bar';
        const obdProfile =
          rawTpms?.obdProfile === 'toyota' || rawTpms?.obdProfile === 'hyundai' || rawTpms?.obdProfile === 'custom'
            ? rawTpms.obdProfile
            : 'auto';
        const minBar =
          typeof rawTpms?.minBar === 'number' && Number.isFinite(rawTpms.minBar)
            ? Math.min(3.5, Math.max(1.0, rawTpms.minBar))
            : def.tpms.minBar;
        const maxBar =
          typeof rawTpms?.maxBar === 'number' && Number.isFinite(rawTpms.maxBar)
            ? Math.min(4.5, Math.max(minBar + 0.2, rawTpms.maxBar))
            : def.tpms.maxBar;
        const wheelPids =
          Array.isArray(rawTpms?.wheelPids) && rawTpms.wheelPids.length === 4
            ? (rawTpms.wheelPids.map((wp, idx) => ({
                header: typeof wp?.header === 'string' ? wp.header.trim().slice(0, 8) : def.tpms.wheelPids[idx].header,
                cmd: typeof wp?.cmd === 'string' ? wp.cmd.trim().slice(0, 12) : def.tpms.wheelPids[idx].cmd,
                formula:
                  typeof wp?.formula === 'string' && wp.formula.trim()
                    ? wp.formula.trim().slice(0, 64)
                    : def.tpms.wheelPids[idx].formula,
              })) as TpmsConfig['wheelPids'])
            : def.tpms.wheelPids;
        return { unit, minBar, maxBar, obdProfile, wheelPids };
      })(),
      mapShortcuts: normalizeMapShortcuts(parsed.mapShortcuts),
      map: {
        provider:
          parsed.map?.provider === 'google' || parsed.map?.provider === 'leaflet' || parsed.map?.provider === 'offline'
            ? parsed.map.provider
            : 'auto',
        colorMode:
          parsed.map?.colorMode === 'dark' || parsed.map?.colorMode === 'light'
            ? parsed.map.colorMode
            : 'auto',
        view3D: typeof parsed.map?.view3D === 'boolean' ? parsed.map.view3D : true,
        openFreeMapMigrated: true,
        quickMapApp:
          parsed.map?.quickMapApp === 'google' ||
          parsed.map?.quickMapApp === 'waze' ||
          parsed.map?.quickMapApp === 'yandex' ||
          parsed.map?.quickMapApp === '2gis'
            ? parsed.map.quickMapApp
            : 'google',
        apiKey: typeof parsed.map?.apiKey === 'string' ? parsed.map.apiKey.trim().slice(0, 128) : '',
        trafficDefault: typeof parsed.map?.trafficDefault === 'boolean' ? parsed.map.trafficDefault : true,
        followCarDefault: typeof parsed.map?.followCarDefault === 'boolean' ? parsed.map.followCarDefault : true,
        osmTileSource: (() => {
          const rawSrc = parsed.map?.osmTileSource;
          if (!parsed.map?.openFreeMapMigrated && (rawSrc === 'osm' || !rawSrc)) {
            return 'openfreemap';
          }
          return rawSrc === 'openfreemap' || rawSrc === 'carto' || rawSrc === 'osm' || rawSrc === 'custom'
            ? rawSrc
            : 'openfreemap';
        })(),
        osmCustomTileUrl:
          typeof parsed.map?.osmCustomTileUrl === 'string' ? parsed.map.osmCustomTileUrl.trim().slice(0, 300) : '',
        osmTileApiKey:
          typeof parsed.map?.osmTileApiKey === 'string' ? parsed.map.osmTileApiKey.trim().slice(0, 128) : '',
        osmOrsApiKey:
          typeof parsed.map?.osmOrsApiKey === 'string' ? parsed.map.osmOrsApiKey.trim().slice(0, 160) : '',
        offlinePreferEvenOnline: Boolean(parsed.map?.offlinePreferEvenOnline),
        offlineFile:
          parsed.map?.offlineFile && typeof parsed.map.offlineFile.name === 'string'
            ? parsed.map.offlineFile
            : null,
      },
      music: {
        quickMusicApp:
          parsed.music?.quickMusicApp === 'builtin' ||
          parsed.music?.quickMusicApp === 'yandex' ||
          parsed.music?.quickMusicApp === 'spotify' ||
          parsed.music?.quickMusicApp === 'youtube_music' ||
          parsed.music?.quickMusicApp === 'vk_music' ||
          parsed.music?.quickMusicApp === 'apple_music' ||
          parsed.music?.quickMusicApp === 'custom'
            ? parsed.music.quickMusicApp
            : 'builtin',
        customPackageName:
          typeof parsed.music?.customPackageName === 'string'
            ? parsed.music.customPackageName.trim().slice(0, 128)
            : undefined,
        customLabel:
          typeof parsed.music?.customLabel === 'string'
            ? parsed.music.customLabel.trim().slice(0, 64)
            : undefined,
        interceptSystemMedia:
          parsed.music?.interceptSystemMedia !== undefined
            ? Boolean(parsed.music.interceptSystemMedia)
            : true,
      },
      roadTrip: normalizeRoadTripConfig(parsed.roadTrip),
      androidAppCache:
        parsed.androidAppCache && typeof parsed.androidAppCache === 'object' ? parsed.androidAppCache : {},
    };
    if (!['dark', 'light', 'auto'].includes(merged.theme)) merged.theme = 'dark';
    if (!['auto', 'on', 'off'].includes(merged.effects as string)) merged.effects = 'auto';
    merged.lastFps =
      typeof parsed.lastFps === 'number' && Number.isFinite(parsed.lastFps)
        ? Math.max(1, Math.min(240, Math.round(parsed.lastFps)))
        : null;
    merged.acc = ACCENTS[merged.acc] ? merged.acc | 0 : 0;
    merged.bri = Math.min(100, Math.max(30, Number(merged.bri) || 100));
    merged.name = String(merged.name || '').slice(0, 24);
    merged.fs = [0, 1, 2, 3].includes(merged.fs) ? merged.fs : 0;
    if (!FONTS[merged.ff]) merged.ff = 'oswald';
    merged.dock = normalizeDock(merged.dock);
    merged.drv = merged.drv ? 1 : 0;
    if (![20, 30, 40].includes(merged.drvT)) merged.drvT = 20;
    merged.speedBeepOn = parsed.speedBeepOn !== undefined ? Boolean(parsed.speedBeepOn) : true;
    merged.speedLimitKmh =
      typeof parsed.speedLimitKmh === 'number' && Number.isFinite(parsed.speedLimitKmh)
        ? Math.min(220, Math.max(20, Math.round(parsed.speedLimitKmh)))
        : 60;
    if (!['auto', '24', '12'].includes(merged.tf)) merged.tf = 'auto';
    merged.wu = merged.wu === 'f' ? 'f' : 'c';
    merged.tankLiters = Math.min(200, Math.max(20, Number(merged.tankLiters) || 55));
    merged.fuelPrice = Math.max(0, Number(merged.fuelPrice) || 0);
    merged.currency = CURRENCY_OPTIONS.some((c) => c.code === parsed.currency) ? parsed.currency : 'RUB';
    merged.lang = LANGUAGE_OPTIONS.some((l) => l.code === parsed.lang) ? parsed.lang : 'auto';
    merged.autoBackup = Boolean(parsed.autoBackup);
    merged.m.oi = Math.min(20000, Math.max(3000, Number(merged.m.oi) || 10000));
    merged.m.si = Math.min(20000, Math.max(5000, Number(merged.m.si) || 10000));
    return merged;
  } catch {
    return def;
  }
}

let pendingPrefsWrite: Prefs | null = null;
let prefsWriteTimer: ReturnType<typeof setTimeout> | null = null;
let pendingTripWrite: TripState | null = null;
let tripWriteTimer: ReturnType<typeof setTimeout> | null = null;
let flushListenersBound = false;

export function flushPendingStorage(): void {
  if (prefsWriteTimer !== null) {
    clearTimeout(prefsWriteTimer);
    prefsWriteTimer = null;
  }
  if (pendingPrefsWrite) {
    try {
      localStorage.setItem(PREFS_KEY, JSON.stringify(pendingPrefsWrite));
      if (pendingPrefsWrite.autoBackup) {
        writeAutoBackupSnapshot(pendingPrefsWrite);
      }
    } catch {
      // ignore quota errors
    }
    pendingPrefsWrite = null;
  }
  if (tripWriteTimer !== null) {
    clearTimeout(tripWriteTimer);
    tripWriteTimer = null;
  }
  if (pendingTripWrite) {
    try {
      localStorage.setItem(TRIP_KEY, JSON.stringify(pendingTripWrite));
    } catch {
      // ignore
    }
    pendingTripWrite = null;
  }
}

function ensureFlushListeners(): void {
  if (flushListenersBound || typeof window === 'undefined') return;
  flushListenersBound = true;
  window.addEventListener('pagehide', flushPendingStorage);
  window.addEventListener('beforeunload', flushPendingStorage);
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') {
        flushPendingStorage();
      }
    });
  }
}

export function savePrefs(p: Prefs, immediate = false): void {
  ensureFlushListeners();
  pendingPrefsWrite = p;
  if (immediate) {
    flushPendingStorage();
    return;
  }
  if (prefsWriteTimer !== null) return;
  prefsWriteTimer = setTimeout(() => {
    prefsWriteTimer = null;
    if (!pendingPrefsWrite) return;
    const snapshot = pendingPrefsWrite;
    pendingPrefsWrite = null;
    try {
      localStorage.setItem(PREFS_KEY, JSON.stringify(snapshot));
      if (snapshot.autoBackup) {
        writeAutoBackupSnapshot(snapshot);
      }
    } catch {
      // ignore quota errors
    }
  }, 320);
}

export function loadTrip(): TripState {
  if (pendingTripWrite) return pendingTripWrite;
  const def: TripState = {
    distanceKm: 0,
    durationSec: 0,
    idleSec: 0,
    maxSpeed: 0,
    fuelUsedL: 0,
    startedAt: Date.now(),
  };
  try {
    const raw = localStorage.getItem(TRIP_KEY);
    if (!raw) return def;
    return { ...def, ...JSON.parse(raw) };
  } catch {
    return def;
  }
}

export function saveTrip(t: TripState, immediate = false): void {
  ensureFlushListeners();
  pendingTripWrite = t;
  if (immediate) {
    flushPendingStorage();
    return;
  }
  if (tripWriteTimer !== null) return;
  tripWriteTimer = setTimeout(() => {
    tripWriteTimer = null;
    if (!pendingTripWrite) return;
    const snapshot = pendingTripWrite;
    pendingTripWrite = null;
    try {
      localStorage.setItem(TRIP_KEY, JSON.stringify(snapshot));
    } catch {
      // ignore
    }
  }, 320);
}
