import type {
  CustomMaintenanceItem,
  MaintenanceConfig,
  MaintenanceIconId,
  MaintenanceTimeUnit,
  TireCountryCode,
  TireSeasonConfig,
} from '../types/launcher';
import { fmtKm } from './format';

export interface TireCountryRule {
  code: TireCountryCode;
  name: string;
  lawNote: string;
  winterStartMonth: number;
  winterStartDay: number;
  summerStartMonth: number;
  summerStartDay: number;
}

export const TIRE_COUNTRY_RULES: TireCountryRule[] = [
  {
    code: 'ru',
    name: 'Россия',
    lawNote: 'ТР ТС 018/2011: зимние шины обязательны 1 дек – 1 мар',
    winterStartMonth: 12,
    winterStartDay: 1,
    summerStartMonth: 3,
    summerStartDay: 1,
  },
  {
    code: 'kz',
    name: 'Казахстан',
    lawNote: 'ТР ТС 018/2011: зимние шины обязательны 1 дек – 1 мар',
    winterStartMonth: 12,
    winterStartDay: 1,
    summerStartMonth: 3,
    summerStartDay: 1,
  },
  {
    code: 'by',
    name: 'Беларусь',
    lawNote: 'ПДД РБ: зимние шины обязательны 1 дек – 1 мар',
    winterStartMonth: 12,
    winterStartDay: 1,
    summerStartMonth: 3,
    summerStartDay: 1,
  },
  {
    code: 'ua',
    name: 'Украина',
    lawNote: 'Рекомендуемый зимний период: 1 ноя – 1 апр',
    winterStartMonth: 11,
    winterStartDay: 1,
    summerStartMonth: 4,
    summerStartDay: 1,
  },
  {
    code: 'eu',
    name: 'ЕС / Германия («O bis O»)',
    lawNote: 'От октября до Пасхи (рекомендуемо): 1 окт – 1 апр',
    winterStartMonth: 10,
    winterStartDay: 1,
    summerStartMonth: 4,
    summerStartDay: 1,
  },
  {
    code: 'fi',
    name: 'Скандинавия (FI / SE)',
    lawNote: 'Обязательный зимний период: 1 ноя – 1 апр',
    winterStartMonth: 11,
    winterStartDay: 1,
    summerStartMonth: 4,
    summerStartDay: 1,
  },
  {
    code: 'ca',
    name: 'Канада (Квебек)',
    lawNote: 'Обязательные зимние шины: 1 дек – 15 мар',
    winterStartMonth: 12,
    winterStartDay: 1,
    summerStartMonth: 3,
    summerStartDay: 15,
  },
];

export const MONTHS_SHORT_RU = [
  'янв',
  'фев',
  'мар',
  'апр',
  'май',
  'июн',
  'июл',
  'авг',
  'сен',
  'окт',
  'ноя',
  'дек',
] as const;

export function createDefaultTireConfig(): TireSeasonConfig {
  return {
    ruleMode: 'country',
    country: 'kz',
    winterStartMonth: 12,
    winterStartDay: 1,
    summerStartMonth: 3,
    summerStartDay: 1,
    useWeatherHints: true,
  };
}

export function normalizeTireConfig(raw?: Partial<TireSeasonConfig>): TireSeasonConfig {
  const def = createDefaultTireConfig();
  if (!raw || typeof raw !== 'object') return def;
  const country = TIRE_COUNTRY_RULES.some((r) => r.code === raw.country)
    ? (raw.country as TireCountryCode)
    : def.country;
  const ruleMode = raw.ruleMode === 'custom' ? 'custom' : 'country';
  const clampMonth = (m: unknown, fb: number) =>
    typeof m === 'number' && Number.isFinite(m) ? Math.min(12, Math.max(1, Math.round(m))) : fb;
  const clampDay = (d: unknown, fb: number) =>
    typeof d === 'number' && Number.isFinite(d) ? Math.min(31, Math.max(1, Math.round(d))) : fb;

  return {
    ruleMode,
    country,
    winterStartMonth: clampMonth(raw.winterStartMonth, def.winterStartMonth),
    winterStartDay: clampDay(raw.winterStartDay, def.winterStartDay),
    summerStartMonth: clampMonth(raw.summerStartMonth, def.summerStartMonth),
    summerStartDay: clampDay(raw.summerStartDay, def.summerStartDay),
    useWeatherHints: raw.useWeatherHints !== undefined ? Boolean(raw.useWeatherHints) : true,
  };
}

export function getTireRuleDates(cfg?: TireSeasonConfig): {
  winterMonth: number;
  winterDay: number;
  summerMonth: number;
  summerDay: number;
  ruleLabel: string;
} {
  const norm = normalizeTireConfig(cfg);
  if (norm.ruleMode === 'custom') {
    const wStr = `${norm.winterStartDay} ${MONTHS_SHORT_RU[norm.winterStartMonth - 1]}`;
    const sStr = `${norm.summerStartDay} ${MONTHS_SHORT_RU[norm.summerStartMonth - 1]}`;
    return {
      winterMonth: norm.winterStartMonth,
      winterDay: norm.winterStartDay,
      summerMonth: norm.summerStartMonth,
      summerDay: norm.summerStartDay,
      ruleLabel: `Свои даты: зима ${wStr} – ${sStr}`,
    };
  }
  const found =
    TIRE_COUNTRY_RULES.find((r) => r.code === norm.country) ||
    TIRE_COUNTRY_RULES.find((r) => r.code === 'kz') ||
    TIRE_COUNTRY_RULES[0];
  return {
    winterMonth: found.winterStartMonth,
    winterDay: found.winterStartDay,
    summerMonth: found.summerStartMonth,
    summerDay: found.summerStartDay,
    ruleLabel: `${found.name} (${found.lawNote})`,
  };
}

export function daysInMonth(year: number, month1to12: number): number {
  return new Date(year, month1to12, 0).getDate();
}

function makeLocalMidnight(year: number, month1to12: number, day: number): Date {
  const safeDay = Math.min(day, daysInMonth(year, month1to12));
  return new Date(year, month1to12 - 1, safeDay, 0, 0, 0, 0);
}

/**
 * Determines whether `now` falls inside the configured winter period and how many days
 * remain until the next seasonal transition date.
 */
export function evaluateTireSchedule(cfg?: TireSeasonConfig, now = new Date()): {
  inWinterPeriod: boolean;
  daysToWinterStart: number;
  daysToSummerStart: number;
  daysToNextTransition: number;
  nextTransitionLabel: string;
  periodProgressPct: number;
  winterDateText: string;
  summerDateText: string;
  ruleLabel: string;
} {
  const dates = getTireRuleDates(cfg);
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0);
  const y = today.getFullYear();

  const md = (m: number, d: number) => m * 100 + d;
  const curMd = md(today.getMonth() + 1, today.getDate());
  const wMd = md(dates.winterMonth, dates.winterDay);
  const sMd = md(dates.summerMonth, dates.summerDay);

  // Typical northern-hemisphere winter wraps across year boundary (e.g. Dec 1 -> Mar 1)
  const inWinterPeriod =
    wMd > sMd ? curMd >= wMd || curMd < sMd : curMd >= wMd && curMd < sMd;

  const nextOccurrence = (m: number, d: number): Date => {
    const thisY = makeLocalMidnight(y, m, d);
    if (thisY.getTime() > today.getTime()) return thisY;
    return makeLocalMidnight(y + 1, m, d);
  };
  const prevOccurrence = (m: number, d: number): Date => {
    const thisY = makeLocalMidnight(y, m, d);
    if (thisY.getTime() <= today.getTime()) return thisY;
    return makeLocalMidnight(y - 1, m, d);
  };

  const MS_DAY = 86400000;
  const nextWin = nextOccurrence(dates.winterMonth, dates.winterDay);
  const nextSum = nextOccurrence(dates.summerMonth, dates.summerDay);

  const daysToWinterStart = Math.max(0, Math.round((nextWin.getTime() - today.getTime()) / MS_DAY));
  const daysToSummerStart = Math.max(0, Math.round((nextSum.getTime() - today.getTime()) / MS_DAY));

  const targetDate = inWinterPeriod ? nextSum : nextWin;
  const startDate = inWinterPeriod
    ? prevOccurrence(dates.winterMonth, dates.winterDay)
    : prevOccurrence(dates.summerMonth, dates.summerDay);
  const totalSpanDays = Math.max(1, Math.round((targetDate.getTime() - startDate.getTime()) / MS_DAY));
  const daysLeft = Math.max(0, Math.round((targetDate.getTime() - today.getTime()) / MS_DAY));
  const periodProgressPct = Math.min(100, Math.max(0, (daysLeft / totalSpanDays) * 100));

  const winterDateText = `${dates.winterDay} ${MONTHS_SHORT_RU[dates.winterMonth - 1]}`;
  const summerDateText = `${dates.summerDay} ${MONTHS_SHORT_RU[dates.summerMonth - 1]}`;

  return {
    inWinterPeriod,
    daysToWinterStart,
    daysToSummerStart,
    daysToNextTransition: daysLeft,
    nextTransitionLabel: inWinterPeriod ? summerDateText : winterDateText,
    periodProgressPct,
    winterDateText,
    summerDateText,
    ruleLabel: dates.ruleLabel,
  };
}

export interface MaintenancePresetDef {
  id: string;
  title: string;
  icon: MaintenanceIconId;
  defaultMode: 'mileage' | 'time' | 'both';
  defaultKm?: number;
  defaultTime?: number;
  defaultUnit?: MaintenanceTimeUnit;
}

export const MAINTENANCE_PRESETS: MaintenancePresetDef[] = [
  { id: 'air_filter', title: 'Воздушный фильтр', icon: 'wind', defaultMode: 'mileage', defaultKm: 15000 },
  { id: 'fuel_filter', title: 'Топливный фильтр', icon: 'fuel', defaultMode: 'mileage', defaultKm: 30000 },
  { id: 'spark_plugs', title: 'Свечи зажигания', icon: 'zap', defaultMode: 'mileage', defaultKm: 30000 },
  { id: 'brake_pads', title: 'Тормозные колодки', icon: 'disc', defaultMode: 'mileage', defaultKm: 30000 },
  {
    id: 'brake_fluid',
    title: 'Тормозная жидкость',
    icon: 'droplets',
    defaultMode: 'both',
    defaultKm: 40000,
    defaultTime: 24,
    defaultUnit: 'months',
  },
  {
    id: 'coolant',
    title: 'Охлаждающая жидкость',
    icon: 'flame',
    defaultMode: 'both',
    defaultKm: 60000,
    defaultTime: 36,
    defaultUnit: 'months',
  },
  {
    id: 'timing_belt',
    title: 'Ремень ГРМ',
    icon: 'cog',
    defaultMode: 'both',
    defaultKm: 60000,
    defaultTime: 48,
    defaultUnit: 'months',
  },
  { id: 'tire_rotation', title: 'Ротация шин', icon: 'disc', defaultMode: 'mileage', defaultKm: 10000 },
  { id: 'alignment', title: 'Развал-схождение и балансировка', icon: 'gauge', defaultMode: 'mileage', defaultKm: 15000 },
  { id: 'battery', title: 'Проверка аккумулятора', icon: 'battery', defaultMode: 'time', defaultTime: 12, defaultUnit: 'months' },
  { id: 'ac', title: 'Кондиционер', icon: 'snowflake', defaultMode: 'time', defaultTime: 12, defaultUnit: 'months' },
  { id: 'insurance', title: 'Обязательная страховка (ОСАГО)', icon: 'shield', defaultMode: 'time', defaultTime: 12, defaultUnit: 'months' },
  { id: 'inspection', title: 'Техосмотр', icon: 'clipboard', defaultMode: 'time', defaultTime: 12, defaultUnit: 'months' },
  { id: 'wash', title: 'Мойка', icon: 'sparkles', defaultMode: 'time', defaultTime: 14, defaultUnit: 'days' },
];

export const VALID_MAINT_ICONS: MaintenanceIconId[] = [
  'wrench',
  'filter',
  'fuel',
  'flame',
  'disc',
  'droplets',
  'snowflake',
  'cog',
  'battery',
  'wind',
  'shield',
  'clipboard',
  'car',
  'gauge',
  'zap',
  'sparkles',
];

export function normalizeCustomMaintenanceItems(raw?: unknown): CustomMaintenanceItem[] {
  if (!Array.isArray(raw)) return [];
  const out: CustomMaintenanceItem[] = [];
  for (const entry of raw.slice(0, 24)) {
    if (!entry || typeof entry !== 'object') continue;
    const o = entry as Partial<CustomMaintenanceItem>;
    const title = String(o.title || '').trim().slice(0, 48);
    if (!title) continue;
    const mode = o.mode === 'mileage' || o.mode === 'time' || o.mode === 'both' ? o.mode : 'mileage';
    const icon: MaintenanceIconId = VALID_MAINT_ICONS.includes(o.icon as MaintenanceIconId)
      ? (o.icon as MaintenanceIconId)
      : 'wrench';
    const timeUnit: MaintenanceTimeUnit =
      o.timeUnit === 'days' || o.timeUnit === 'weeks' || o.timeUnit === 'months' ? o.timeUnit : 'months';
    out.push({
      id: String(o.id || `cm_${out.length}_${Date.now()}`).slice(0, 40),
      title,
      icon,
      mode,
      intervalKm:
        typeof o.intervalKm === 'number' && Number.isFinite(o.intervalKm)
          ? Math.min(500000, Math.max(100, Math.round(o.intervalKm)))
          : 10000,
      lastOdo:
        typeof o.lastOdo === 'number' && Number.isFinite(o.lastOdo) ? Math.max(0, Math.round(o.lastOdo)) : 0,
      intervalTime:
        typeof o.intervalTime === 'number' && Number.isFinite(o.intervalTime)
          ? Math.min(3650, Math.max(1, Math.round(o.intervalTime)))
          : 12,
      timeUnit,
      lastDateTs:
        typeof o.lastDateTs === 'number' && Number.isFinite(o.lastDateTs) ? o.lastDateTs : Date.now(),
    });
  }
  return out;
}

export function addTimeInterval(baseTs: number, amount: number, unit: MaintenanceTimeUnit): number {
  const d = new Date(baseTs);
  if (unit === 'days') {
    d.setDate(d.getDate() + amount);
  } else if (unit === 'weeks') {
    d.setDate(d.getDate() + amount * 7);
  } else {
    const day = d.getDate();
    d.setMonth(d.getMonth() + amount);
    if (d.getDate() < day) d.setDate(0);
  }
  return d.getTime();
}

export function formatTimeIntervalLabel(amount: number, unit: MaintenanceTimeUnit): string {
  if (unit === 'days') return `${amount} дн.`;
  if (unit === 'weeks') return `${amount} нед.`;
  return `${amount} мес.`;
}

export function formatRemainingDaysRu(days: number): string {
  if (days <= 0) return 'Пора!';
  if (days >= 60) {
    const months = Math.round(days / 30);
    return `${months} мес.`;
  }
  return `${days} дн.`;
}

export interface EvaluatedCustomItem {
  item: CustomMaintenanceItem;
  pct: number; // 0..100 remaining
  sev: 'ok' | 'warn' | 'bad';
  dueText: string; // e.g. '15 000 км' | '24 мес.' | 'Пора!'
  subtitle: string; // e.g. 'Каждые 15 000 км' | 'Каждые 40 000 км · каждые 24 мес. (что наступит раньше)'
  kmLeft: number | null;
  daysLeft: number | null;
}

export function evaluateCustomMaintenanceItem(
  item: CustomMaintenanceItem,
  currentOdo: number,
  nowMs = Date.now()
): EvaluatedCustomItem {
  const hasKm = item.mode === 'mileage' || item.mode === 'both';
  const hasTime = item.mode === 'time' || item.mode === 'both';

  let kmPct = 100;
  let kmLeft: number | null = null;
  if (hasKm) {
    const interval = Math.max(100, item.intervalKm || 10000);
    const last = Math.max(0, item.lastOdo ?? currentOdo);
    kmLeft = Math.max(0, Math.round(last + interval - currentOdo));
    kmPct = Math.min(100, Math.max(0, (kmLeft / interval) * 100));
  }

  let timePct = 100;
  let daysLeft: number | null = null;
  if (hasTime) {
    const amount = Math.max(1, item.intervalTime || 12);
    const unit: MaintenanceTimeUnit = item.timeUnit || 'months';
    const startTs = item.lastDateTs || nowMs;
    const dueTs = addTimeInterval(startTs, amount, unit);
    const totalMs = Math.max(86400000, dueTs - startTs);
    const leftMs = Math.max(0, dueTs - nowMs);
    daysLeft = Math.max(0, Math.ceil(leftMs / 86400000));
    timePct = Math.min(100, Math.max(0, (leftMs / totalMs) * 100));
  }

  let pct = 100;
  let dueText = '';
  if (item.mode === 'mileage') {
    pct = kmPct;
    dueText = kmLeft === 0 ? 'Пора!' : fmtKm(kmLeft ?? 0);
  } else if (item.mode === 'time') {
    pct = timePct;
    dueText = formatRemainingDaysRu(daysLeft ?? 0);
  } else {
    // 'both' — whichever comes first (lower remaining %)
    pct = Math.min(kmPct, timePct);
    if (kmLeft === 0 || daysLeft === 0) {
      dueText = 'Пора!';
    } else if (kmPct <= timePct) {
      dueText = fmtKm(kmLeft ?? 0);
    } else {
      dueText = formatRemainingDaysRu(daysLeft ?? 0);
    }
  }

  const isExpired = (hasKm && kmLeft === 0) || (hasTime && daysLeft === 0);
  const isWarn =
    !isExpired &&
    ((hasKm && kmLeft !== null && (kmLeft < 1000 || kmPct < 15)) ||
      (hasTime && daysLeft !== null && (daysLeft <= 14 || timePct < 15)));
  const sev: 'ok' | 'warn' | 'bad' = isExpired ? 'bad' : isWarn ? 'warn' : 'ok';

  const parts: string[] = [];
  if (hasKm) parts.push(`Каждые ${(item.intervalKm || 10000).toLocaleString('ru-RU')} км`);
  if (hasTime) {
    const lbl = formatTimeIntervalLabel(item.intervalTime || 12, item.timeUnit || 'months');
    parts.push(parts.length ? `каждые ${lbl}` : `Каждые ${lbl}`);
  }
  const subtitle =
    item.mode === 'both' ? `${parts.join(' · ')} (что наступит раньше)` : parts.join(' · ');

  return { item, pct, sev, dueText, subtitle, kmLeft, daysLeft };
}

export function describeMaintenanceSummary(m: MaintenanceConfig): string {
  const customCount = m.customItems?.length || 0;
  return customCount > 0 ? `ТО, масло, шины + ещё ${customCount}` : 'ТО, масло, шины';
}
