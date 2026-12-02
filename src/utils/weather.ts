import type { AlertItem, CityCoord, MaintenanceConfig, TempUnit, WeatherData } from '../types/launcher';
import { convTemp, fmtTime, fmtWind, tempUnitLabel } from './format';
import { evaluateTireSchedule, formatRemainingDaysRu } from './maintenance';

export const WX_CACHE_KEY = 'hu_wx_v1';
export const DEFAULT_CITY: CityCoord = { n: 'Атырау', la: 47.11, lo: 51.92 };

export const OFFLINE_CITIES: [string, number, number, string][] = [
  ['Атырау', 47.11, 51.92, 'Казахстан'],
  ['Кульсары', 46.97, 54.02, 'Казахстан'],
  ['Астана', 51.17, 71.43, 'Казахстан'],
  ['Алматы', 43.24, 76.89, 'Казахстан'],
  ['Шымкент', 42.32, 69.59, 'Казахстан'],
  ['Актобе', 50.28, 57.21, 'Казахстан'],
  ['Актау', 43.65, 51.15, 'Казахстан'],
  ['Уральск', 51.23, 51.37, 'Казахстан'],
  ['Костанай', 53.21, 63.63, 'Казахстан'],
  ['Караганда', 49.8, 73.09, 'Казахстан'],
  ['Павлодар', 52.29, 76.97, 'Казахстан'],
  ['Семей', 50.43, 80.26, 'Казахстан'],
  ['Усть-Каменогорск', 49.95, 82.61, 'Казахстан'],
  ['Кызылорда', 44.85, 65.51, 'Казахстан'],
  ['Тараз', 42.9, 71.37, 'Казахстан'],
  ['Москва', 55.76, 37.62, 'Россия'],
  ['Санкт-Петербург', 59.94, 30.31, 'Россия'],
  ['Самара', 53.2, 50.15, 'Россия'],
  ['Астрахань', 46.35, 48.04, 'Россия'],
  ['Ташкент', 41.3, 69.24, 'Узбекистан'],
  ['Бишкек', 42.87, 74.59, 'Кыргызстан'],
  ['Баку', 40.41, 49.87, 'Азербайджан'],
  ['Стамбул', 41.01, 28.98, 'Турция'],
  ['Дубай', 25.2, 55.27, 'ОАЭ'],
  ['Берлин', 52.52, 13.4, 'Германия'],
  ['Лондон', 51.51, -0.13, 'Великобритания'],
  ['Нью-Йорк', 40.71, -74.01, 'США'],
  ['Пекин', 39.9, 116.41, 'Китай'],
];

export type WxIconKey =
  | 'sun'
  | 'mn'
  | 'pc'
  | 'cm'
  | 'cl'
  | 'fg'
  | 'dz'
  | 'rn'
  | 'hr'
  | 'sr'
  | 'mr'
  | 'fr'
  | 'sn'
  | 'hs'
  | 'th'
  | 'wd';

export function weatherCodeToInfo(c: number, isDay: boolean, windMs?: number): [WxIconKey, string] {
  const isWindy = windMs !== undefined && windMs >= 13;
  if (c === 0) return [isWindy ? 'wd' : isDay ? 'sun' : 'mn', isWindy ? 'Ясно · ветрено' : 'Ясно'];
  if (c === 1) return [isWindy ? 'wd' : isDay ? 'pc' : 'cm', isWindy ? 'Малооблачно · ветрено' : 'Малооблачно'];
  if (c === 2) return [isDay ? 'pc' : 'cm', 'Переменная облачность'];
  if (c === 3) return [isWindy ? 'wd' : 'cl', isWindy ? 'Пасмурно · ветрено' : 'Пасмурно'];
  if (c === 45 || c === 48) return ['fg', 'Туман'];
  if (c >= 51 && c <= 55) return ['dz', 'Морось'];
  if (c === 56 || c === 57 || c === 66 || c === 67) return ['fr', 'Ледяной дождь'];
  if (c >= 61 && c <= 63) return [windMs !== undefined && windMs >= 11 ? 'hr' : 'rn', 'Дождь'];
  if (c === 65) return ['hr', 'Сильный дождь'];
  if (c >= 71 && c <= 73) return ['sn', 'Снег'];
  if (c === 75 || c === 77 || c === 85 || c === 86) return ['hs', c === 77 ? 'Снежные зёрна' : 'Снегопад'];
  if (c === 80 || c === 81) return [windMs !== undefined && windMs >= 11 ? 'hr' : isDay ? 'sr' : 'mr', 'Ливень'];
  if (c === 82) return ['hr', 'Сильный ливень'];
  if (c === 96 || c === 99) return ['fr', 'Гроза с градом'];
  if (c >= 95) return ['th', 'Гроза'];
  return ['cl', 'Облачно'];
}

export interface DrivingWeatherStatus {
  condition: string;
  roadAlert: string | null;
  sev: 'bad' | 'warn' | 'ok';
}

export function getDrivingWeatherStatus(
  cur: WeatherData['cur'],
  soon: WeatherData['hours'] = []
): DrivingWeatherStatus {
  const [, condition] = weatherCodeToInfo(cur.c, cur.day);
  const c = cur.c;
  const isRainCode = (k: number) => (k >= 51 && k <= 65) || (k >= 80 && k <= 82);
  const isFreezingCode = (k: number) => k === 56 || k === 57 || k === 66 || k === 67;
  const isSnowCode = (k: number) => (k >= 71 && k <= 77) || k === 85 || k === 86;
  const isFogCode = (k: number) => k === 45 || k === 48;

  if (c >= 95) {
    return { condition, roadAlert: 'Осторожно: гроза и ливень', sev: 'bad' };
  }
  if (isFreezingCode(c) || (isRainCode(c) && cur.t <= 1)) {
    return { condition, roadAlert: 'Осторожно: возможен гололёд', sev: 'bad' };
  }
  if (isSnowCode(c)) {
    return { condition, roadAlert: 'Осторожно: снег, скользкая дорога', sev: 'warn' };
  }
  if (isRainCode(c)) {
    return {
      condition,
      roadAlert: c >= 80 || c === 65 ? 'Осторожно: ливень, мокрая дорога' : 'Осторожно: мокрая дорога',
      sev: 'warn',
    };
  }
  if (isFogCode(c)) {
    return { condition, roadAlert: 'Туман · снижена видимость', sev: 'warn' };
  }
  if (cur.w >= 15) {
    return { condition, roadAlert: 'Осторожно: сильный боковой ветер', sev: 'bad' };
  }

  // Check immediate upcoming hour(s) or near-zero temperature
  const nextHour = soon[0];
  if (nextHour) {
    if (isFreezingCode(nextHour.c) || (isRainCode(nextHour.c) && nextHour.t <= 1)) {
      return { condition, roadAlert: 'Скоро осадки · возможен гололёд', sev: 'warn' };
    }
    if (isSnowCode(nextHour.c)) {
      return { condition, roadAlert: 'Ожидается снег', sev: 'warn' };
    }
    if (isRainCode(nextHour.c)) {
      return { condition, roadAlert: 'Ожидается дождь · мокрая дорога', sev: 'warn' };
    }
  }
  if (cur.t <= 2) {
    return { condition, roadAlert: 'Около нуля · возможна наледь', sev: 'warn' };
  }

  return { condition, roadAlert: null, sev: 'ok' };
}

const isNear = (a: { la: number; lo: number }, b: { la: number; lo: number }) =>
  Math.abs(a.la - b.la) < 0.3 && Math.abs(a.lo - b.lo) < 0.3;

export function getCachedWeather(city: CityCoord): WeatherData | null {
  try {
    const raw = localStorage.getItem(WX_CACHE_KEY);
    if (!raw) return null;
    const W = JSON.parse(raw) as WeatherData;
    if (W && W.cur && Array.isArray(W.hours) && Array.isArray(W.days) && isNear(W, city) && Date.now() - W.at < 864e5) {
      return W;
    }
  } catch {
    // ignore
  }
  return null;
}

export async function fetchJson<T>(url: string, ms = 9000): Promise<T> {
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(), ms);
  try {
    const r = await fetch(url, { signal: ac.signal });
    if (!r.ok) throw new Error(String(r.status));
    return (await r.json()) as T;
  } finally {
    clearTimeout(t);
  }
}

export function getWeatherView(W: WeatherData) {
  const now = Date.now();
  let cur = W.cur;
  if (now - W.at > 40 * 6e4) {
    const past = W.hours.filter((h) => h.ts <= now);
    const h = past[past.length - 1];
    if (h) cur = { ...cur, t: h.t, c: h.c, day: h.day };
  }
  const fut = W.hours.filter((h) => h.ts > now);
  const today = new Date(now + W.off * 1000).toISOString().slice(0, 10);
  return {
    cur,
    hours: fut.slice(0, 7),
    soon: fut.slice(0, 12),
    days: W.days.filter((d) => d.d >= today).slice(0, 5),
    today,
  };
}

export interface WeatherDayNightInfo {
  isDay: boolean;
  period: 'day' | 'night';
  sunriseTs?: number;
  sunsetTs?: number;
  nextTransitionTs?: number;
  source: 'sun' | 'weather';
}

export function getWeatherDayNightInfo(W: WeatherData | null, atMs = Date.now()): WeatherDayNightInfo | null {
  if (!W) return null;
  const offMs = (W.off || 0) * 1000;
  const localDay = new Date(atMs + offMs).toISOString().slice(0, 10);
  const dayEntry = W.days.find((d) => d.d === localDay);

  if (dayEntry?.sr != null && dayEntry?.ss != null) {
    const isDay = atMs >= dayEntry.sr && atMs < dayEntry.ss;
    let nextTransitionTs: number | undefined;
    if (atMs < dayEntry.sr) {
      nextTransitionTs = dayEntry.sr;
    } else if (atMs < dayEntry.ss) {
      nextTransitionTs = dayEntry.ss;
    } else {
      const nextDay = W.days.find((d) => d.d > localDay && d.sr != null);
      nextTransitionTs = nextDay?.sr;
    }
    return {
      isDay,
      period: isDay ? 'day' : 'night',
      sunriseTs: dayEntry.sr,
      sunsetTs: dayEntry.ss,
      nextTransitionTs,
      source: 'sun',
    };
  }

  const past = W.hours.filter((h) => h.ts <= atMs);
  const latestHour = past[past.length - 1];
  const isDay = latestHour && Math.abs(atMs - W.at) > 40 * 60_000 ? latestHour.day : W.cur.day;
  return {
    isDay,
    period: isDay ? 'day' : 'night',
    source: 'weather',
  };
}

export function getWeatherWarnings(cur: WeatherData['cur'], soon: WeatherData['hours']): AlertItem[] {
  const hs = [{ c: cur.c, t: cur.t }, ...soon];
  const minT = Math.min(...hs.map((x) => x.t));
  const has = (fn: (code: number) => boolean) => hs.some((x) => fn(x.c));
  const rain = (k: number) => (k >= 51 && k <= 65) || (k >= 80 && k <= 82);
  const out: AlertItem[] = [];
  const ice = has((k) => k === 56 || k === 57 || k === 66 || k === 67) || (has(rain) && minT <= 1);

  if (has((k) => k >= 95)) {
    out.push({ sev: 'bad', ic: 'thunder', t: 'Гроза', s: 'Возможны грозы: снизьте скорость и держите дистанцию', src: 'wx' });
  }
  if (ice) {
    out.push({ sev: 'bad', ic: 'ice', t: 'Возможен гололёд', s: 'Осадки при температуре около нуля, дорога может быть скользкой', src: 'wx' });
  }
  if (has((k) => (k >= 71 && k <= 77) || k === 85 || k === 86)) {
    out.push({ sev: 'warn', ic: 'snow', t: 'Снег', s: 'Снижены видимость и сцепление с дорогой', src: 'wx' });
  }
  if (has(rain) && !ice) {
    out.push({ sev: 'warn', ic: 'rain', t: 'Дождь', s: 'Мокрая дорога, увеличьте дистанцию', src: 'wx' });
  }
  if (has((k) => k === 45 || k === 48)) {
    out.push({ sev: 'warn', ic: 'fog', t: 'Туман', s: 'Видимость снижена', src: 'wx' });
  }
  if (cur.w >= 15) {
    out.push({ sev: 'bad', ic: 'wind', t: 'Сильный ветер', s: `${fmtWind(cur.w)}: держите руль крепче`, src: 'wx' });
  } else if (cur.w >= 10) {
    out.push({ sev: 'warn', ic: 'wind', t: 'Порывистый ветер', s: fmtWind(cur.w), src: 'wx' });
  }
  return out;
}

export function formatWeatherUpdated(W: WeatherData, failed: boolean): string {
  const m = Math.floor((Date.now() - W.at) / 6e4);
  const t = new Date(W.at);
  const hm = fmtTime(t, '24');
  if (failed || !navigator.onLine) {
    const same = t.toDateString() === new Date().toDateString();
    return `нет связи · данные от ${same ? '' : t.toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' }) + ' '}${hm}`;
  }
  if (m < 1) return 'обновлено только что';
  if (m < 60) return `обновлено ${m} мин назад`;
  return `обновлено ${Math.floor(m / 60)} ч назад`;
}

export function getTireInfo(m: MaintenanceConfig, wx: WeatherData | null, wu: TempUnit) {
  const sched = evaluateTireSchedule(m.tireConfig);
  const inWin = sched.inWinterPeriod;
  const w = !!m.tire;
  const useWeather = m.tireConfig?.useWeatherHints !== false;

  let cur: number | null = null;
  let mean: number | null = null;
  let soon: number | null = null;
  let streak = 0;

  if (wx && useWeather) {
    try {
      const v = getWeatherView(wx);
      cur = v.cur.t;
      const ds = wx.days.filter((d) => d.d <= v.today).map((d) => (d.hi + d.lo) / 2);
      if (ds.length) mean = ds[ds.length - 1];
      if (v.soon.length) soon = v.soon.reduce((a, h) => a + h.t, 0) / v.soon.length;
      const ok = w ? (x: number) => x > 10 : (x: number) => x < 7;
      for (let i = ds.length - 1; i >= 0 && ok(ds[i]); i--) streak++;
    } catch {
      // ignore
    }
  }

  let lvl: 'ok' | 'warn' | 'bad' = 'ok';
  let hint: string;
  let short = '';
  const thrWinter = Math.round(convTemp(7, wu));
  const thrSummer = Math.round(convTemp(10, wu));
  const u = tempUnitLabel(wu);

  if (!w) {
    // Currently on summer tires
    if (inWin) {
      lvl = 'bad';
      hint = `Зимний период (${sched.winterDateText} – ${sched.summerDateText}) — смените резину на зимнюю`;
      short = 'Сезон зимней резины · пора менять';
    } else if (sched.daysToWinterStart <= 14) {
      lvl = 'warn';
      hint = `До обязательной смены на зимнюю (${sched.winterDateText}) осталось ${sched.daysToWinterStart} дн.`;
      short = `До смены ${formatRemainingDaysRu(sched.daysToWinterStart)}`;
    } else if (useWeather && streak >= 3) {
      lvl = 'bad';
      hint = `Среднесуточная ниже +${thrWinter} ${u} три дня подряд — пора менять резину на зимнюю`;
      short = 'Холодно · пора на зимнюю резину';
    } else if (useWeather && ((mean !== null && mean < 7) || (soon !== null && soon < 7))) {
      lvl = 'warn';
      hint = `Среднесуточная ниже +${thrWinter} ${u} — готовьтесь менять резину на зимнюю`;
      short = 'Холодает · пора готовить зимнюю резину';
    } else {
      hint = `Летняя резина · до зимнего сезона (${sched.winterDateText}) ${sched.daysToWinterStart} дн.`;
    }
  } else {
    // Currently on winter tires
    if (!inWin) {
      lvl = sched.daysToWinterStart > 60 ? 'warn' : 'ok';
      if (sched.daysToWinterStart <= 14) {
        hint = `До зимнего сезона (${sched.winterDateText}) ${sched.daysToWinterStart} дн. · можно оставаться на зимней`;
        lvl = 'ok';
      } else if (useWeather && streak >= 3) {
        lvl = 'warn';
        hint = `Летний период с ${sched.summerDateText}, среднесуточная выше +${thrSummer} ${u} — пора менять резину на летнюю`;
        short = 'Тепло · пора на летнюю резину';
      } else {
        lvl = 'warn';
        hint = `С ${sched.summerDateText} действует летний сезон — смените резину на летнюю`;
        short = 'Летний сезон · пора на летнюю';
      }
    } else if (sched.daysToSummerStart <= 14) {
      lvl = 'warn';
      hint = `До перехода на летнюю резину (${sched.summerDateText}) осталось ${sched.daysToSummerStart} дн.`;
      short = `До летней ${formatRemainingDaysRu(sched.daysToSummerStart)}`;
    } else {
      hint = `Зимний сезон до ${sched.summerDateText} (осталось ${sched.daysToSummerStart} дн.)`;
    }
  }

  const daysLeft = w
    ? !inWin
      ? lvl === 'ok'
        ? sched.daysToSummerStart
        : 0
      : sched.daysToSummerStart
    : inWin
    ? 0
    : sched.daysToWinterStart;
  const pct =
    lvl === 'bad'
      ? 0
      : !w && inWin
      ? 0
      : w && !inWin
      ? lvl === 'ok'
        ? 95
        : 10
      : sched.periodProgressPct;

  const meta: string[] = [];
  if (m.tireTs) meta.push(`Отмечено ${new Date(m.tireTs).toLocaleDateString('ru-RU')}`);
  meta.push(sched.ruleLabel);
  if (cur !== null) {
    const tv = convTemp(cur, wu);
    meta.push(`сейчас ~${tv > 0 ? '+' : tv < 0 ? '−' : ''}${Math.abs(tv).toFixed(1)} ${u}`);
  }
  const kmOnSet = Math.max(0, Math.round(m.odo - m.tireAt));
  const dueText =
    lvl === 'bad'
      ? 'Пора!'
      : daysLeft <= 21
      ? `${formatRemainingDaysRu(daysLeft)}`
      : m.tire
      ? 'Зимняя'
      : 'Летняя';

  return {
    lvl,
    hint,
    short: short || `${kmOnSet.toLocaleString('ru-RU')} км на комплекте`,
    meta: meta.join(' · '),
    w,
    label: m.tire ? 'Зимняя' : 'Летняя',
    daysLeft,
    pct,
    dueText,
    nextDateText: sched.nextTransitionLabel,
    ruleLabel: sched.ruleLabel,
    inWinterPeriod: inWin,
  };
}

export async function fetchOpenMeteo(c: CityCoord): Promise<WeatherData> {
  interface ApiResp {
    utc_offset_seconds?: number;
    current: {
      time: string;
      temperature_2m: number;
      apparent_temperature: number;
      relative_humidity_2m: number;
      wind_speed_10m: number;
      weather_code: number;
      is_day: number;
    };
    hourly: {
      time: string[];
      temperature_2m: number[];
      weather_code: number[];
      is_day: number[];
      precipitation?: number[];
      wind_speed_10m?: number[];
      relative_humidity_2m?: number[];
    };
    daily: {
      time: string[];
      temperature_2m_min: number[];
      temperature_2m_max: number[];
      weather_code: number[];
      sunrise?: string[];
      sunset?: string[];
    };
  }
  const j = await fetchJson<ApiResp>(
    `https://api.open-meteo.com/v1/forecast?latitude=${c.la}&longitude=${c.lo}&current=temperature_2m,apparent_temperature,relative_humidity_2m,wind_speed_10m,weather_code,is_day&hourly=temperature_2m,weather_code,is_day,precipitation,wind_speed_10m,relative_humidity_2m&daily=weather_code,temperature_2m_max,temperature_2m_min,sunrise,sunset&wind_speed_unit=ms&timezone=auto&past_days=3&forecast_days=6`,
    9000
  );
  const cu = j.current;
  const hr = j.hourly;
  const off = j.utc_offset_seconds || 0;
  const ts = (s: string) => Date.parse((s.length === 16 ? `${s}:00` : s) + 'Z') - off * 1000;
  let i0 = 0;
  while (i0 + 1 < hr.time.length && hr.time[i0 + 1] <= cu.time) i0++;
  const W: WeatherData = {
    city: c.n,
    la: c.la,
    lo: c.lo,
    off,
    at: Date.now(),
    cur: {
      t: cu.temperature_2m,
      fl: cu.apparent_temperature,
      h: cu.relative_humidity_2m,
      w: cu.wind_speed_10m,
      c: cu.weather_code,
      day: !!cu.is_day,
    },
    hours: hr.time.slice(i0, i0 + 48).map((t, k) => ({
      ts: ts(t),
      h: +t.slice(11, 13),
      t: hr.temperature_2m[i0 + k],
      c: hr.weather_code[i0 + k],
      day: !!hr.is_day[i0 + k],
      p: hr.precipitation?.[i0 + k],
      w: hr.wind_speed_10m?.[i0 + k],
      hmd: hr.relative_humidity_2m?.[i0 + k],
    })),
    days: j.daily.time.map((d, k) => ({
      d,
      lo: j.daily.temperature_2m_min[k],
      hi: j.daily.temperature_2m_max[k],
      c: j.daily.weather_code[k],
      sr: j.daily.sunrise?.[k] ? ts(j.daily.sunrise[k]) : undefined,
      ss: j.daily.sunset?.[k] ? ts(j.daily.sunset[k]) : undefined,
    })),
  };
  try {
    localStorage.setItem(WX_CACHE_KEY, JSON.stringify(W));
  } catch {
    // ignore
  }
  return W;
}

export async function searchCities(query: string): Promise<{ results: CityCoord[]; offline: boolean }> {
  try {
    interface GeoResp {
      results?: { name: string; latitude: number; longitude: number; admin1?: string; country?: string }[];
    }
    const j = await fetchJson<GeoResp>(
      `https://geocoding-api.open-meteo.com/v1/search?count=6&format=json&language=ru&name=${encodeURIComponent(query)}`,
      7000
    );
    return {
      offline: false,
      results: (j.results || []).map((x) => ({
        n: x.name,
        la: x.latitude,
        lo: x.longitude,
        s: [x.admin1, x.country].filter(Boolean).join(', '),
      })),
    };
  } catch {
    const ql = query.toLowerCase();
    return {
      offline: true,
      results: OFFLINE_CITIES.filter((c) => c[0].toLowerCase().includes(ql)).map((c) => ({
        n: c[0],
        la: c[1],
        lo: c[2],
        s: c[3],
      })),
    };
  }
}

const GPS_CITY_CACHE_KEY = 'hu_gps_city_v1';

interface GpsCityCacheEntry extends CityCoord {
  at: number;
}

function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function getCachedGpsCity(lat: number, lon: number): CityCoord | null {
  try {
    const raw = localStorage.getItem(GPS_CITY_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as GpsCityCacheEntry;
    if (
      parsed &&
      typeof parsed.n === 'string' &&
      parsed.n &&
      Date.now() - (parsed.at || 0) < 12 * 3600_000 &&
      haversineKm(lat, lon, parsed.la, parsed.lo) <= 8
    ) {
      return { n: parsed.n, la: lat, lo: lon, s: parsed.s };
    }
  } catch {
    // ignore
  }
  return null;
}

function findNearestOfflineCity(lat: number, lon: number, maxKm = 65): CityCoord | null {
  let best: CityCoord | null = null;
  let bestDist = maxKm;
  for (const [n, cla, clo, s] of OFFLINE_CITIES) {
    const dist = haversineKm(lat, lon, cla, clo);
    if (dist <= bestDist) {
      bestDist = dist;
      best = { n, la: lat, lo: lon, s };
    }
  }
  return best;
}

export async function resolveCityFromCoords(lat: number, lon: number): Promise<CityCoord | null> {
  const cached = getCachedGpsCity(lat, lon);
  if (cached) return cached;

  try {
    interface NomRevResp {
      name?: string;
      address?: {
        city?: string;
        town?: string;
        village?: string;
        municipality?: string;
        hamlet?: string;
        state?: string;
        country?: string;
      };
    }
    const j = await fetchJson<NomRevResp>(
      `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lon}&accept-language=ru&zoom=10`,
      6500
    );
    const addr = j.address || {};
    const cityName =
      addr.city || addr.town || addr.village || addr.municipality || addr.hamlet || j.name || addr.state;
    if (cityName) {
      const sub = [addr.state, addr.country].filter((x): x is string => Boolean(x && x !== cityName)).join(', ');
      const resolved: GpsCityCacheEntry = { n: cityName, la: lat, lo: lon, s: sub || undefined, at: Date.now() };
      try {
        localStorage.setItem(GPS_CITY_CACHE_KEY, JSON.stringify(resolved));
      } catch {
        // ignore
      }
      return { n: resolved.n, la: lat, lo: lon, s: resolved.s };
    }
  } catch {
    // fallback to offline city lookup
  }

  return findNearestOfflineCity(lat, lon);
}

