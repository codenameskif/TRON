export type ThemeMode = 'dark' | 'light' | 'auto';
export type EffectsMode = 'auto' | 'on' | 'off';
export type FontSizeIdx = 0 | 1 | 2 | 3;
export type FontFamilyKey = 'oswald' | 'google' | 'noto';
export type TimeFormatMode = 'auto' | '24' | '12';
export type TempUnit = 'c' | 'f';
export type CurrencyCode = 'RUB' | 'KZT' | 'BYN' | 'UAH' | 'UZS' | 'KGS' | 'USD' | 'EUR';
export type LanguageCode = 'auto' | 'ru' | 'en' | 'kk' | 'uk';
export type BuiltinAppId = 'map' | 'phone' | 'tel' | 'trip' | 'roadtrip' | 'media' | 'wx' | 'set' | 'apps';
export type AppId = BuiltinAppId | `pkg:${string}`;

export type WidgetKind = 'speed' | 'rpm' | 'trip' | 'car' | 'eco' | 'weather' | 'music' | 'compass' | 'tpms';
export type WidgetSkins = Record<WidgetKind, string>;

export interface CityCoord {
  n: string;
  la: number;
  lo: number;
  s?: string;
}

export type StatusBarIconId =
  | 'fuel'
  | 'coolant'
  | 'voltage'
  | 'rpm'
  | 'speed'
  | 'oilTemp'
  | 'oilPress'
  | 'cons'
  | 'load'
  | 'iat'
  | 'outTemp'
  | 'weather'
  | 'maint'
  | 'gsm'
  | 'data'
  | 'wifi'
  | 'bt'
  | 'gps'
  | 'hotspot'
  | 'alerts'
  | 'wakelock'
  | 'theme';

export interface StatusBarConfig {
  clk: number;
  sc: number;
  dt: number; // 0: Date+Day, 1: Day, 2: Date, 3: Hidden
  wf: number; // 0: Always, 1: When on, 2: Hidden
  bt: number;
  md: number;
  hs: number;
  bl: number;
  wc: number;
  th: number;
  wk: number; // WakeLock icon
  iconOrder: StatusBarIconId[];
  hiddenIcons: StatusBarIconId[];
}

export interface MaintenanceLogEntry {
  id: string;
  date: number;
  odo: number;
  title: string;
  note: string;
}

export type MaintenanceTrackMode = 'mileage' | 'time' | 'both';
export type MaintenanceTimeUnit = 'days' | 'weeks' | 'months';
export type MaintenanceIconId =
  | 'wrench'
  | 'filter'
  | 'fuel'
  | 'flame'
  | 'disc'
  | 'droplets'
  | 'snowflake'
  | 'cog'
  | 'battery'
  | 'wind'
  | 'shield'
  | 'clipboard'
  | 'car'
  | 'gauge'
  | 'zap'
  | 'sparkles';

export interface CustomMaintenanceItem {
  id: string;
  title: string;
  icon: MaintenanceIconId;
  mode: MaintenanceTrackMode;
  intervalKm?: number;
  lastOdo?: number;
  intervalTime?: number;
  timeUnit?: MaintenanceTimeUnit;
  lastDateTs?: number;
}

export type TireRuleMode = 'country' | 'custom';
export type TireCountryCode = 'ru' | 'kz' | 'by' | 'ua' | 'eu' | 'fi' | 'ca';

export interface TireSeasonConfig {
  ruleMode: TireRuleMode;
  country: TireCountryCode;
  winterStartMonth: number; // 1..12
  winterStartDay: number;   // 1..31
  summerStartMonth: number; // 1..12
  summerStartDay: number;   // 1..31
  useWeatherHints: boolean;
}

export interface MaintenanceConfig {
  odo: number;
  oilAt: number;
  toAt: number;
  tire: 0 | 1; // 1: winter, 0: summer
  tireAt: number;
  tireTs?: number;
  oi: number;
  si: number;
  tireConfig?: TireSeasonConfig;
  customItems?: CustomMaintenanceItem[];
  showNearestOnHome?: boolean;
  history: MaintenanceLogEntry[];
}

export interface CustomPidDef {
  id: string;
  name: string;
  header: string; // e.g. '7E0' or ''
  cmd: string;    // e.g. '221001' or '010C'
  formula: string; // e.g. '(A*256+B)/4' or 'A-40'
  unit: string;
  decimals: number;
  max: number;
  enabled: boolean;
}

export type ObdThresholdKey =
  | 'coolant'
  | 'voltage'
  | 'rpm'
  | 'load'
  | 'iat'
  | 'fuel'
  | 'stft'
  | 'ltft'
  | 'oil';

export interface ObdAlertThresholds {
  coolant: { enabled: boolean; warn: number; crit: number };
  voltage: { enabled: boolean; highWarn: number; highCrit: number; lowWarn: number; lowCrit: number };
  rpm: { enabled: boolean; warn: number; crit: number };
  load: { enabled: boolean; warn: number; crit: number };
  iat: { enabled: boolean; warn: number; crit: number };
  fuel: { enabled: boolean; warn: number; crit: number };
  stft: { enabled: boolean; warn: number; crit: number };
  ltft: { enabled: boolean; warn: number; crit: number };
  oil: { enabled: boolean; warn: number; crit: number };
}

export interface ObdEventLogEntry {
  id: string;
  metricKey: ObdThresholdKey;
  startedAt: number;
  endedAt: number;
  durationSec: number;
  triggerValue: number;
  peakValue: number;
  severity: 'warn' | 'bad';
  direction: 'high' | 'low' | 'abs';
  eventLabel: string;
  active?: boolean;
}

export type TpmsUnit = 'bar' | 'psi' | 'kpa';
export type TpmsObdProfile = 'auto' | 'toyota' | 'hyundai' | 'custom';

export interface TpmsWheelPid {
  header: string;
  cmd: string;
  formula: string;
}

export interface TpmsConfig {
  unit: TpmsUnit;
  minBar: number;
  maxBar: number;
  obdProfile: TpmsObdProfile;
  wheelPids: [TpmsWheelPid, TpmsWheelPid, TpmsWheelPid, TpmsWheelPid];
}

export interface TpmsManualData {
  values: [number | null, number | null, number | null, number | null];
  updatedAt: number | null;
}

export type MapShortcutIcon = 'home' | 'work' | 'wash' | 'fuel' | 'pin';

export interface MapShortcut {
  id: string;
  label: string;
  icon: MapShortcutIcon;
  placeName?: string;
  address?: string;
  lat: number | null;
  lng: number | null;
  searchQuery?: string;
}

export type MapProviderMode = 'auto' | 'google' | 'leaflet' | 'offline';
export type MapColorMode = 'auto' | 'dark' | 'light';
export type QuickMapAppTarget = 'google' | 'waze' | 'yandex' | '2gis';
export type OsmTileSource = 'openfreemap' | 'carto' | 'osm' | 'custom';

export interface OfflineMapFileMeta {
  name: string;
  size: number;
  tileType: 'mvt' | 'raster';
  minZoom: number;
  maxZoom: number;
  centerLat: number;
  centerLon: number;
  bounds: [number, number, number, number];
  vectorLayers: string[];
  updatedAt: number;
}

export interface MapSettingsConfig {
  provider: MapProviderMode;
  colorMode?: MapColorMode;
  view3D?: boolean;
  openFreeMapMigrated?: boolean;
  quickMapApp: QuickMapAppTarget;
  apiKey: string;
  trafficDefault: boolean;
  followCarDefault: boolean;
  osmTileSource: OsmTileSource;
  osmCustomTileUrl: string;
  osmTileApiKey: string;
  osmOrsApiKey: string;
  offlinePreferEvenOnline: boolean;
  offlineFile: OfflineMapFileMeta | null;
}

export type QuickMusicAppTarget =
  | 'builtin'
  | 'yandex'
  | 'spotify'
  | 'youtube_music'
  | 'vk_music'
  | 'apple_music'
  | 'custom';

export interface MusicSettingsConfig {
  quickMusicApp: QuickMusicAppTarget;
  customPackageName?: string;
  customLabel?: string;
  interceptSystemMedia?: boolean;
}

export interface Prefs {
  theme: ThemeMode;
  effects?: EffectsMode;
  lastFps?: number | null;
  acc: number;
  bri: number;
  abri: boolean;
  name: string;
  fs: FontSizeIdx;
  ff: FontFamilyKey;
  drv: number; // 0 | 1
  drvT: 20 | 30 | 40;
  speedBeepOn: boolean;
  speedLimitKmh: number;
  dock: (AppId | null)[];
  tf: TimeFormatMode;
  st: StatusBarConfig;
  m: MaintenanceConfig;
  obd: { id: string; name: string } | null;
  wxOn: boolean;
  wu: TempUnit;
  wc: CityCoord | null;
  wa: CityCoord | null;
  wd: { w: WidgetKind; s: WidgetSkins };
  wakeLock: boolean;
  tankLiters: number;
  fuelPrice: number;
  currency: CurrencyCode;
  obdAlertsOn?: boolean;
  obdThresholds?: ObdAlertThresholds;
  customPids: CustomPidDef[];
  tpmsManual: TpmsManualData;
  tpms: TpmsConfig;
  mapShortcuts: MapShortcut[];
  map: MapSettingsConfig;
  music?: MusicSettingsConfig;
  roadTrip?: RoadTripConfig;
  androidAppCache?: Record<string, { label: string; icon?: string }>;
  lang?: LanguageCode;
  autoBackup?: boolean;
}

export interface RoadTripChecklistItem {
  id: string;
  label: string;
  checked: boolean;
  custom?: boolean;
  hintKey?: 'fuel' | 'fluids' | 'tires' | 'docs' | 'safety' | 'offline';
}

export interface RoadTripConfig {
  plannedDistanceKm: number;
  manualFuelPct: number | null;
  checklist: RoadTripChecklistItem[];
}

export interface WeatherHour {
  ts: number;
  h: number;
  t: number;
  c: number;
  day: boolean;
  p?: number;
  w?: number;
  hmd?: number;
}

export interface WeatherDay {
  d: string;
  lo: number;
  hi: number;
  c: number;
  sr?: number;
  ss?: number;
}

export interface WeatherData {
  city: string;
  la: number;
  lo: number;
  off: number;
  at: number;
  cur: {
    t: number;
    fl: number;
    h: number;
    w: number;
    c: number;
    day: boolean;
  };
  hours: WeatherHour[];
  days: WeatherDay[];
}

export interface AlertItem {
  sev: 'bad' | 'warn' | 'ok' | 'info';
  ic: string;
  t: string;
  s: string;
  src?: 'sv' | 'tr' | 'obd' | 'wx';
  k?: string;
}

export interface AudioTrack {
  id: string;
  title: string;
  artist: string;
  album: string;
  url: string;
  art?: string;
  duration?: number;
  isExternal?: boolean;
  sourceApp?: string;
  sourcePackage?: string;
}

export interface TripState {
  distanceKm: number;
  durationSec: number;
  idleSec: number;
  maxSpeed: number;
  fuelUsedL: number;
  startedAt: number;
}

export interface ObdLogEntry {
  t: number;
  k: 'tx' | 'rx' | 'err' | 'mark';
  s: 'app' | 'poll';
  m: string;
}

export interface ObdStateSnapshot {
  tx: boolean;
  busy: boolean;
  want: boolean;
  demo: boolean;
  st: 'idle' | 'busy' | 'ok' | 'err';
  msg: string;
  step: number;
  name: string;
  vin: string;
  warn?: boolean;
  can: boolean | null;
  sup: Record<string, 1> | null;
  v: Record<string, number | null>;
  ts: Record<string, number>;
  h: Record<string, number[]>;
  mm: Record<string, { min: number; max: number }>;
  nr: Record<string, number>;
  last: number;
  okAt: number;
  log: ObdLogEntry[];
  showPoll: boolean;
  n: { tx: number; ok: number; to: number; lost: number; rc: number };
  dtc: { st: string[]; pe: string[]; pm: string[]; at: number } | null;
  dtcBusy: boolean;
  mil: { on: boolean; n: number } | null;
  rdy: { dz: boolean; items: { n: string; rdy: boolean }[] } | null;
  ff: { none?: boolean; code?: string; vals?: [string, string][] } | null;
  ffBusy: boolean;
  clr: boolean;
  obdOdo: boolean;
  tpmsSupported: boolean | null;
  tpmsSource: string;
}
