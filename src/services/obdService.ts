import type { AlertItem, CustomPidDef, ObdAlertThresholds, ObdLogEntry, ObdStateSnapshot, TempUnit, TpmsConfig, TpmsWheelPid, WidgetKind } from '../types/launcher';
import { convTemp, pad2, tempUnitLabel } from '../utils/format';
import { createDefaultObdThresholds, evaluateObdMetricLevel } from '../utils/obdThresholds';
import { createDefaultTpmsConfig, TPMS_OBD_PRESETS } from '../utils/storage';

export const TPMS_WHEEL_KEYS = ['tpms_fl', 'tpms_fr', 'tpms_rl', 'tpms_rr'] as const;

export interface PidDef {
  k: string;
  n: string;
  u: string;
  p: string | null;
  len: number;
  f: ((b: number[]) => number) | null;
  max: number;
  dec: number;
  fast?: boolean;
  slow?: boolean;
  sg?: boolean;
  at?: string;
  calc?: boolean;
  isTemp?: boolean;
}

const PD = (
  k: string,
  n: string,
  u: string,
  p: string | null,
  len: number,
  f: ((b: number[]) => number) | null,
  max: number,
  dec = 0,
  o: Partial<PidDef> = {}
): PidDef => ({ k, n, u, p, len, f, max, dec, ...o });

export const PIDS: PidDef[] = [
  PD('rpm', 'Обороты двигателя', 'об/мин', '0C', 2, (b) => (b[0] * 256 + b[1]) / 4, 8000, 0, { fast: true }),
  PD('spd', 'Скорость (по ЭБУ)', 'км/ч', '0D', 1, (b) => b[0], 240, 0, { fast: true }),
  PD('tmp', 'Охлаждающая жидкость', '°C', '05', 1, (b) => b[0] - 40, 120, 0, { fast: true, isTemp: true }),
  PD('volt', 'Бортсеть', 'В', null, 0, null, 16, 1, { fast: true, at: 'ATRV' }),
  PD('load', 'Нагрузка двигателя', '%', '04', 1, (b) => (b[0] * 100) / 255, 100, 0, { fast: true }),
  PD('thr', 'Положение дросселя', '%', '11', 1, (b) => (b[0] * 100) / 255, 100, 0, { fast: true }),
  PD('ped', 'Педаль газа', '%', '49', 1, (b) => (b[0] * 100) / 255, 100),
  PD('iat', 'Воздух на впуске', '°C', '0F', 1, (b) => b[0] - 40, 80, 0, { isTemp: true }),
  PD('map', 'Давление во впуске', 'кПа', '0B', 1, (b) => b[0], 250),
  PD('maf', 'Расход воздуха (ДМРВ)', 'г/с', '10', 2, (b) => (b[0] * 256 + b[1]) / 100, 100, 1),
  PD('stft', 'Коррекция смеси, краткосрочная', '%', '06', 1, (b) => ((b[0] - 128) * 100) / 128, 25, 1, { sg: true }),
  PD('ltft', 'Коррекция смеси, долгосрочная', '%', '07', 1, (b) => ((b[0] - 128) * 100) / 128, 25, 1, { sg: true }),
  PD('adv', 'Угол опережения зажигания', '°', '0E', 1, (b) => b[0] / 2 - 64, 60, 1),
  PD('o2a', 'Лямбда-зонд до катализатора', 'В', '14', 1, (b) => b[0] / 200, 1, 2),
  PD('o2b', 'Лямбда-зонд после катализатора', 'В', '15', 1, (b) => b[0] / 200, 1, 2),
  PD('cat', 'Температура катализатора', '°C', '3C', 2, (b) => (b[0] * 256 + b[1]) / 10 - 40, 900, 0, { slow: true, isTemp: true }),
  PD('baro', 'Атмосферное давление', 'кПа', '33', 1, (b) => b[0], 110, 0, { slow: true }),
  PD('fuel', 'Топливо в баке', '%', '2F', 1, (b) => (b[0] * 100) / 255, 100, 0, { slow: true }),
  PD('out', 'Температура снаружи', '°C', '46', 1, (b) => b[0] - 40, 50, 0, { slow: true, isTemp: true }),
  PD('oil', 'Температура масла', '°C', '5C', 1, (b) => b[0] - 40, 150, 0, { slow: true, isTemp: true }),
  PD('oilp', 'Давление масла', 'бар', null, 0, null, 6.5, 2, { fast: true }),
  PD('rt', 'Время работы двигателя', 'мин', '1F', 2, (b) => (b[0] * 256 + b[1]) / 60, 60, 0, { slow: true }),
  PD('odo', 'Пробег по ЭБУ', 'км', 'A6', 4, (b) => (((b[0] * 256 + b[1]) * 256 + b[2]) * 256 + b[3]) / 10, 999999, 0, { slow: true }),
  PD('cons', 'Мгновенный расход', 'л/100км', null, 0, null, 25, 1, { calc: true }),
];

export const PID_BY_KEY: Record<string, PidDef> = Object.fromEntries(PIDS.map((p) => [p.k, p]));
export const HERO_PIDS = ['spd', 'rpm', 'tmp', 'volt'];
export const OB_STEPS = ['Выбор адаптера', 'Соединение', 'Канал обмена', 'Настройка ELM327', 'Связь с авто'];
const OB_SVC: (number | string)[] = [0xfff0, 0xffe0, 0x18f0, 'e7810a71-73ae-499d-8c15-faa9aef0c3f2'];
const OB_RC = [1500, 3000, 6000, 10000, 15000, 30000];

export const DTCD: Record<string, string> = {
  P0016: 'Рассинхронизация датчиков коленвала и распредвала',
  P0100: 'ДМРВ: неисправность цепи',
  P0101: 'ДМРВ: показания вне диапазона',
  P0102: 'ДМРВ: низкий сигнал',
  P0103: 'ДМРВ: высокий сигнал',
  P0105: 'Датчик давления во впуске: цепь',
  P0106: 'Датчик давления во впуске: диапазон',
  P0110: 'Датчик температуры воздуха: цепь',
  P0112: 'Датчик температуры воздуха: низкий сигнал',
  P0113: 'Датчик температуры воздуха: высокий сигнал',
  P0115: 'Датчик температуры ОЖ: цепь',
  P0116: 'Датчик температуры ОЖ: диапазон',
  P0117: 'Датчик температуры ОЖ: низкий сигнал',
  P0118: 'Датчик температуры ОЖ: высокий сигнал',
  P0120: 'Датчик дросселя: цепь',
  P0121: 'Датчик дросселя: диапазон',
  P0122: 'Датчик дросселя: низкий сигнал',
  P0123: 'Датчик дросселя: высокий сигнал',
  P0125: 'Двигатель долго прогревается',
  P0128: 'Термостат: температура ниже нормы',
  P0130: 'Лямбда-зонд 1 (банк 1): цепь',
  P0131: 'Лямбда-зонд 1 (банк 1): низкий сигнал',
  P0132: 'Лямбда-зонд 1 (банк 1): высокий сигнал',
  P0133: 'Лямбда-зонд 1 (банк 1): медленный отклик',
  P0134: 'Лямбда-зонд 1 (банк 1): нет активности',
  P0135: 'Лямбда-зонд 1 (банк 1): подогрев',
  P0136: 'Лямбда-зонд 2 (банк 1): цепь',
  P0137: 'Лямбда-зонд 2 (банк 1): низкий сигнал',
  P0138: 'Лямбда-зонд 2 (банк 1): высокий сигнал',
  P0141: 'Лямбда-зонд 2 (банк 1): подогрев',
  P0171: 'Бедная смесь (банк 1)',
  P0172: 'Богатая смесь (банк 1)',
  P0174: 'Бедная смесь (банк 2)',
  P0175: 'Богатая смесь (банк 2)',
  P0201: 'Форсунка 1: цепь',
  P0202: 'Форсунка 2: цепь',
  P0203: 'Форсунка 3: цепь',
  P0204: 'Форсунка 4: цепь',
  P0217: 'Перегрев двигателя',
  P0218: 'Перегрев АКПП',
  P0230: 'Реле бензонасоса: цепь',
  P0300: 'Пропуски зажигания (несколько цилиндров)',
  P0301: 'Пропуски зажигания: цилиндр 1',
  P0302: 'Пропуски зажигания: цилиндр 2',
  P0303: 'Пропуски зажигания: цилиндр 3',
  P0304: 'Пропуски зажигания: цилиндр 4',
  P0305: 'Пропуски зажигания: цилиндр 5',
  P0306: 'Пропуски зажигания: цилиндр 6',
  P0325: 'Датчик детонации: цепь',
  P0327: 'Датчик детонации: низкий сигнал',
  P0335: 'Датчик коленвала: цепь',
  P0336: 'Датчик коленвала: диапазон',
  P0340: 'Датчик распредвала: цепь',
  P0341: 'Датчик распредвала: диапазон',
  P0351: 'Катушка зажигания 1: цепь',
  P0352: 'Катушка зажигания 2: цепь',
  P0353: 'Катушка зажигания 3: цепь',
  P0354: 'Катушка зажигания 4: цепь',
  P0401: 'Рециркуляция (EGR): недостаточный поток',
  P0402: 'Рециркуляция (EGR): избыточный поток',
  P0420: 'Катализатор (банк 1): эффективность ниже нормы',
  P0430: 'Катализатор (банк 2): эффективность ниже нормы',
  P0440: 'Система улавливания паров (EVAP): неисправность',
  P0441: 'EVAP: неверный поток продувки',
  P0442: 'EVAP: малая утечка',
  P0443: 'EVAP: клапан адсорбера',
  P0446: 'EVAP: клапан вентиляции',
  P0455: 'EVAP: большая утечка (проверьте крышку бака)',
  P0456: 'EVAP: очень малая утечка',
  P0500: 'Датчик скорости автомобиля',
  P0501: 'Датчик скорости: диапазон',
  P0505: 'Регулятор холостого хода: неисправность',
  P0506: 'Холостой ход ниже нормы',
  P0507: 'Холостой ход выше нормы',
  P0520: 'Датчик давления масла: цепь',
  P0521: 'Датчик давления масла: диапазон',
  P0522: 'Давление масла: низкий сигнал',
  P0524: 'Давление масла слишком низкое',
  P0562: 'Напряжение бортсети низкое',
  P0563: 'Напряжение бортсети высокое',
  P0571: 'Выключатель стоп-сигнала: цепь',
  P0601: 'Блок управления: ошибка памяти',
  P0605: 'Блок управления: ошибка ПЗУ',
  P0615: 'Реле стартера: цепь',
  P0700: 'Неисправность АКПП',
  P0705: 'Датчик положения селектора АКПП',
  P0715: 'Датчик скорости входного вала АКПП',
  P0720: 'Датчик скорости выходного вала АКПП',
  P0730: 'АКПП: неверное передаточное число',
  P0740: 'Гидротрансформатор: цепь',
  P0741: 'Гидротрансформатор: блокировка не работает',
  P0750: 'Соленоид АКПП A: неисправность',
  U0100: 'Потеряна связь с блоком двигателя',
  U0101: 'Потеряна связь с блоком АКПП',
  U0121: 'Потеряна связь с блоком ABS',
  U0140: 'Потеряна связь с блоком кузова',
  U0155: 'Потеряна связь с панелью приборов',
  C0035: 'Датчик скорости колеса: передний левый',
  C0040: 'Датчик скорости колеса: передний правый',
  C0045: 'Датчик скорости колеса: задний левый',
  C0050: 'Датчик скорости колеса: задний правый',
  B0001: 'Подушка безопасности водителя: цепь',
  B0010: 'Подушка безопасности пассажира: цепь',
};

export function dtcText(c: string): string {
  if (DTCD[c]) return DTCD[c];
  const t = c[0];
  const d = c[1];
  if (t === 'P') {
    return d === '0'
      ? 'Стандартный код двигателя или трансмиссии (SAE). Точную расшифровку смотрите в справочнике.'
      : d === '2'
      ? 'Расширенный стандартный код (двигатель, топливо, зажигание).'
      : 'Код производителя: расшифровка зависит от марки автомобиля.';
  }
  if (t === 'C') return 'Код шасси (тормоза, подвеска, рулевое).';
  if (t === 'B') return 'Код кузовной электроники.';
  return 'Код сети связи между блоками.';
}

export const URGENCY_LABELS = ['Можно ехать', 'Проверить', 'Срочно к мастеру', 'Не ехать'];
export const URGENCY_COLORS = ['#4cc36f', '#4aa8ff', '#f5a623', '#ff5a5f'];

export function dtcUrgency(c: string): [number, string] {
  if (/^P(0217|0218|052[0-4])$/.test(c)) return [3, 'Остановитесь и заглушите двигатель: риск серьёзной поломки.'];
  if (/^P03(0\d|1[0-2])$/.test(c)) {
    return [2, 'Пропуски зажигания губят катализатор. Ехать только недалеко и без нагрузки; мигающая лампа Check Engine означает остановку.'];
  }
  if (/^P04[4-5]\d$/.test(c)) return [0, 'Чаще всего негерметична крышка бака или система улавливания паров.'];
  if (c[0] === 'C') return [2, 'Тормоза, ABS или ESP могут работать с ограничением. Ехать аккуратно.'];
  if (c[0] === 'U') return [1, 'Сбой связи между блоками. Проверьте АКБ, клеммы и проводку.'];
  if (c[0] === 'B') return [1, 'Кузовная электроника. Если это подушки безопасности, они могут не сработать.'];
  return [1, 'Ехать можно, но проверьте в ближайшее время. Это общая оценка по типу кода, не диагностика.'];
}

/** Safe recursive-descent arithmetic evaluator for A, B, C, D OBD bytes (no eval) */
export function evalPidFormula(expr: string, bytes: number[]): number | null {
  const clean = expr.replace(/\s+/g, '').toUpperCase();
  if (!clean) return null;
  let pos = 0;
  const peek = () => clean[pos] || '';
  const consume = () => clean[pos++] || '';

  const vars: Record<string, number> = {
    A: bytes[0] ?? 0,
    B: bytes[1] ?? 0,
    C: bytes[2] ?? 0,
    D: bytes[3] ?? 0,
  };

  function parseExpr(): number {
    let left = parseTerm();
    while (peek() === '+' || peek() === '-') {
      const op = consume();
      const right = parseTerm();
      left = op === '+' ? left + right : left - right;
    }
    return left;
  }

  function parseTerm(): number {
    let left = parseFactor();
    while (peek() === '*' || peek() === '/') {
      const op = consume();
      const right = parseFactor();
      if (op === '/' && right === 0) return NaN;
      left = op === '*' ? left * right : left / right;
    }
    return left;
  }

  function parseFactor(): number {
    const ch = peek();
    if (ch === '-') {
      consume();
      return -parseFactor();
    }
    if (ch === '+') {
      consume();
      return parseFactor();
    }
    if (ch === '(') {
      consume();
      const val = parseExpr();
      if (peek() === ')') consume();
      return val;
    }
    if (ch in vars) {
      consume();
      return vars[ch];
    }
    let numStr = '';
    while (/[0-9.]/.test(peek())) numStr += consume();
    if (!numStr) return NaN;
    return parseFloat(numStr);
  }

  try {
    const res = parseExpr();
    return Number.isFinite(res) ? res : null;
  } catch {
    return null;
  }
}

interface BleChr {
  properties: { notify?: boolean; indicate?: boolean; write?: boolean; writeWithoutResponse?: boolean };
  startNotifications: () => Promise<void>;
  addEventListener: (ev: string, fn: (e: { target: { value: DataView } }) => void) => void;
  removeEventListener: (ev: string, fn: (e: { target: { value: DataView } }) => void) => void;
  writeValue: (d: Uint8Array) => Promise<void>;
  writeValueWithoutResponse?: (d: Uint8Array) => Promise<void>;
}
interface BleDev {
  id: string;
  name?: string;
  gatt: {
    connected: boolean;
    connect: () => Promise<{ getPrimaryServices: () => Promise<{ getCharacteristics: () => Promise<BleChr[]> }[]> }>;
    disconnect: () => void;
  };
  addEventListener: (ev: string, fn: () => void) => void;
  _tl?: boolean;
}
type NavWithBle = Navigator & {
  bluetooth?: {
    getDevices?: () => Promise<BleDev[]>;
    requestDevice: (opts: unknown) => Promise<BleDev>;
  };
};

const hx2 = (n: number) => ('0' + n.toString(16)).slice(-2).toUpperCase();
const obBytes = (h: string) => {
  const b: number[] = [];
  for (let i = 0; i + 2 <= h.length; i += 2) b.push(parseInt(h.substr(i, 2), 16));
  return b;
};
const obCode = (h4: string) => {
  const b1 = parseInt(h4.substr(0, 2), 16);
  return 'PCBU'[b1 >> 6] + ((b1 >> 4) & 3) + (b1 & 15).toString(16).toUpperCase() + h4.substr(2, 2).toUpperCase();
};

export function obMsgs(r: string): string[] {
  const L = String(r)
    .split(/[\r\n]+/)
    .map((x) => x.trim())
    .filter(Boolean);
  const out: (string | number)[] = [];
  let cur: string | null = null;
  for (let i = 0; i < L.length; i++) {
    const pf = /^[0-9A-F]:/i.test(L[i]);
    const h = L[i].replace(/^[0-9A-F]:\s*/i, '').replace(/\s+/g, '').toUpperCase();
    if (!/^[0-9A-F]+$/.test(h)) continue;
    if (/^[0-9A-F]{3}$/.test(h) && /^[0-9A-F]:/i.test(L[i + 1] || '')) continue;
    if (pf) {
      if (cur === null) {
        cur = h;
        out.push(0);
      } else {
        cur += h;
      }
      out[out.length - 1] = cur;
    } else {
      cur = null;
      out.push(h);
    }
  }
  return out.filter((x): x is string => typeof x === 'string');
}

const FFP: [string, string, string, (b: number[]) => number, number, boolean?][] = [
  ['0C', 'Обороты', 'об/мин', (b) => (b[0] * 256 + b[1]) / 4, 0],
  ['0D', 'Скорость', 'км/ч', (b) => b[0], 0],
  ['05', 'Охлаждение', '°C', (b) => b[0] - 40, 0, true],
  ['04', 'Нагрузка', '%', (b) => (b[0] * 100) / 255, 0],
  ['11', 'Дроссель', '%', (b) => (b[0] * 100) / 255, 0],
  ['0B', 'Давление впуска', 'кПа', (b) => b[0], 0],
  ['0F', 'Впуск', '°C', (b) => b[0] - 40, 0, true],
  ['06', 'Коррекция кратк.', '%', (b) => ((b[0] - 128) * 100) / 128, 1],
  ['07', 'Коррекция долг.', '%', (b) => ((b[0] - 128) * 100) / 128, 1],
];

const EMU = { t: 40, dtc: ['P0300', 'P0171'], mil: true };
function emuV() {
  const t = EMU.t;
  const sp = Math.max(0, 68 + 60 * Math.sin(t * 0.085));
  const g = [0, 9, 22, 38, 58, 86].filter((x) => sp >= x).length - 1;
  const R = [58, 33, 22, 16.5, 13, 10.8][Math.max(0, g)];
  const rpm = sp < 3 ? 820 + Math.sin(t * 3) * 30 : Math.max(900, sp * R + Math.sin(t * 5) * 40);
  const warm = Math.min(1, t / 220);
  const ld = Math.min(100, 15 + sp * 0.42 + Math.sin(t) * 4);
  const oilVis = Math.max(0.75, 1.32 - warm * 0.48);
  const oilp = Math.min(6.2, Math.max(0.85, (0.98 + (rpm / 1000) * 0.86) * oilVis + Math.sin(t * 1.4) * 0.08));
  return {
    rpm,
    spd: sp,
    tmp: 55 + warm * 37,
    load: ld,
    thr: Math.max(0, ld * 0.55 - 4),
    ped: Math.max(0, ld * 0.5 - 3),
    iat: 31 + Math.sin(t * 0.05) * 2,
    map: 35 + ld * 0.8,
    maf: 3 + sp * 0.22,
    stft: Math.sin(t * 0.4) * 2,
    ltft: 3.2,
    adv: 14 + ld * 0.12,
    o2a: 0.45 + Math.sin(t * 0.9) * 0.3,
    o2b: 0.65,
    cat: 420 + sp * 2,
    baro: 101,
    fuel: 62,
    out: 14,
    oil: 60 + warm * 38,
    oilp,
    rt: t / 6,
    odo: 48250 + t / 10,
  };
}
const EMUP: Record<string, (v: ReturnType<typeof emuV>) => number[]> = {
  '05': (v) => [v.tmp + 40],
  '04': (v) => [v.load * 2.55],
  '0B': (v) => [v.map],
  '0C': (v) => {
    const x = v.rpm * 4;
    return [x >> 8, x & 255];
  },
  '0D': (v) => [v.spd],
  '0E': (v) => [(v.adv + 64) * 2],
  '0F': (v) => [v.iat + 40],
  '10': (v) => {
    const x = v.maf * 100;
    return [x >> 8, x & 255];
  },
  '11': (v) => [v.thr * 2.55],
  '14': (v) => [v.o2a * 200, 255],
  '15': (v) => [v.o2b * 200, 255],
  '06': (v) => [v.stft * 1.28 + 128],
  '07': (v) => [v.ltft * 1.28 + 128],
  '1F': (v) => {
    const x = v.rt * 60;
    return [x >> 8, x & 255];
  },
  '2F': (v) => [v.fuel * 2.55],
  '33': (v) => [v.baro],
  '3C': (v) => {
    const x = (v.cat + 40) * 10;
    return [x >> 8, x & 255];
  },
  '46': (v) => [v.out + 40],
  '49': (v) => [v.ped * 2.55],
  '5C': (v) => [v.oil + 40],
  A6: (v) => {
    const x = Math.round(v.odo * 10);
    return [x >>> 24, (x >>> 16) & 255, (x >>> 8) & 255, x & 255];
  },
};
const emuH = (a: number[]) => a.map((x) => ('0' + (Math.round(x) & 255).toString(16)).slice(-2).toUpperCase()).join(' ');
function emuMask(base: number) {
  let m = 0;
  Object.keys(EMUP).forEach((p) => {
    const n = parseInt(p, 16);
    if (n > base && n <= base + 32) m |= 1 << (31 - (n - base - 1));
  });
  if (base < 160) m |= 1;
  return emuH([m >>> 24, (m >>> 16) & 255, (m >>> 8) & 255, m & 255]);
}
function emuDtc(list: string[], svc: string) {
  if (!list.length) return svc;
  const p = list.map((c) => {
    const t = 'PCBU'.indexOf(c[0]);
    const b1 = (t << 6) | (parseInt(c[1], 10) << 4) | parseInt(c[2], 16);
    return emuH([b1, parseInt(c.substr(3, 2), 16)]);
  });
  return `${svc} ${('0' + list.length).slice(-2)} ${p.join(' ')}`;
}
function obEmu(c: string): string {
  c = c.toUpperCase().replace(/\s/g, '');
  EMU.t += 0.35;
  const v = emuV();
  if (c === 'ATDPN') return 'A6';
  if (c === 'ATZ') return 'ELM327 v1.5';
  if (c === 'ATRV') return `${(14.1 + Math.sin(EMU.t * 0.3) * 0.15).toFixed(1)}V`;
  if (c === 'OILP') return `${v.oilp.toFixed(2)} BAR`;
  if (/^AT/.test(c)) return 'OK';
  if (c === '0100' || c === '0120' || c === '0140' || c === '0160' || c === '0180' || c === '01A0') {
    const b = parseInt(c.slice(2), 16);
    return b > 160 ? 'NO DATA' : `41 ${hx2(b)} ${emuMask(b)}`;
  }
  if (c === '0101') return `41 01 ${emuH([EMU.mil ? 128 + EMU.dtc.length : 0])} 07 E5 00`;
  if (c === '221E1C') return `62 1E 1C ${emuH([Math.round(v.oil + 36)])}`; // Custom ATF demo
  if (c === '221470') {
    const x = Math.round(v.oilp * 100);
    return `62 14 70 ${emuH([x >> 8, x & 255])}`;
  }
  if (c === '2110') {
    const fl = Math.round(161 + Math.sin(EMU.t * 0.17) * 2);
    const fr = Math.round(164 + Math.cos(EMU.t * 0.14) * 2);
    const rl = Math.round(156 + Math.sin(EMU.t * 0.12) * 2);
    const rr = Math.round(130 + Math.cos(EMU.t * 0.19) * 2);
    return `61 10 ${emuH([fl, fr, rl, rr])}`;
  }
  if (c === '22C00B') {
    const fl = Math.round(160 + Math.sin(EMU.t * 0.17) * 2);
    const fr = Math.round(163 + Math.cos(EMU.t * 0.14) * 2);
    const rl = Math.round(155 + Math.sin(EMU.t * 0.12) * 2);
    const rr = Math.round(129 + Math.cos(EMU.t * 0.19) * 2);
    return `62 C0 0B ${emuH([fl, fr, rl, rr])}`;
  }
  if (c === '220105') return '62 01 05 C8';
  if (c === '0123') return '41 23 05 DC';
  if (/^01[0-9A-F]{2}$/.test(c)) {
    const p = c.slice(2);
    return EMUP[p] ? `41 ${p} ${emuH(EMUP[p](v))}` : 'NO DATA';
  }
  if (c === '03') return emuDtc(EMU.dtc, '43');
  if (c === '07') return '47 00';
  if (c === '0A') return '4A 00';
  if (c === '04') {
    EMU.dtc = [];
    EMU.mil = false;
    return '44';
  }
  if (c === '0902') return '014\r0: 49 02 01 57 56 57\r1: 5A 5A 5A 31 4B 5A 41\r2: 4D 36 39 33 39 31 33';
  if (c === '020200') return EMU.dtc.length ? '42 02 00 03 00' : 'NO DATA';
  const f = /^02([0-9A-F]{2})00$/.exec(c);
  if (f && EMUP[f[1]] && EMU.dtc.length) return `42 ${f[1]} 00 ${emuH(EMUP[f[1]](v))}`;
  return 'NO DATA';
}

export class ObdManager {
  private txChr: BleChr | null = null;
  private rxChr: BleChr | null = null;
  private dev: BleDev | null = null;
  private buf = '';
  private wait: ((b: string) => void) | null = null;
  private abort: ((why: string) => void) | null = null;
  private q: Promise<unknown> = Promise.resolve();
  private rt: ReturnType<typeof setTimeout> | null = null;
  private dead = 0;
  private cyc = 0;
  private polling = false;
  private det = false;
  private probing = false;
  private milAt = 0;
  private listeners = new Set<() => void>();
  private notifyToast: (msg: string, opts?: { sev?: 'bad' | 'warn' | 'ok' | 'info'; ic?: string }) => void = () => {};
  private onSaveObd: (obd: { id: string; name: string } | null) => void = () => {};
  private onSpeedOdo: (speed: number, odoKm: number | null) => void = () => {};
  private getContext: () => {
    telemetryOpen: boolean;
    tpmsModalOpen?: boolean;
    activeWidget: WidgetKind;
    drivingOn: boolean;
    customPids: CustomPidDef[];
    savedObd: { id: string; name: string } | null;
    tempUnit: TempUnit;
    tpmsConfig?: TpmsConfig;
    thresholds?: ObdAlertThresholds;
    obdAlertsOn?: boolean;
  } = () => ({
    telemetryOpen: false,
    tpmsModalOpen: false,
    activeWidget: 'speed',
    drivingOn: false,
    customPids: [],
    savedObd: null,
    tempUnit: 'c',
    tpmsConfig: createDefaultTpmsConfig(),
    thresholds: createDefaultObdThresholds(),
    obdAlertsOn: true,
  });

  public state: ObdStateSnapshot = {
    tx: false,
    busy: false,
    want: false,
    demo: false,
    st: 'idle',
    msg: '',
    step: -1,
    name: '',
    vin: '',
    can: null,
    sup: null,
    v: {},
    ts: {},
    h: Object.fromEntries(PIDS.map((s) => [s.k, []])),
    mm: {},
    nr: {},
    last: 0,
    okAt: 0,
    log: [],
    showPoll: false,
    n: { tx: 0, ok: 0, to: 0, lost: 0, rc: 0 },
    dtc: null,
    dtcBusy: false,
    mil: null,
    rdy: null,
    ff: null,
    ffBusy: false,
    clr: false,
    obdOdo: false,
    tpmsSupported: null,
    tpmsSource: '',
  };

  private pollTimer: ReturnType<typeof setInterval> | null = null;

  constructor() {
    this.resetData();
  }

  public init(opts: {
    onToast: (msg: string, opts?: { sev?: 'bad' | 'warn' | 'ok' | 'info'; ic?: string }) => void;
    onSaveObd: (obd: { id: string; name: string } | null) => void;
    onSpeedOdo: (speed: number, odoKm: number | null) => void;
    getContext: () => {
      telemetryOpen: boolean;
      tpmsModalOpen?: boolean;
      activeWidget: WidgetKind;
      drivingOn: boolean;
      customPids: CustomPidDef[];
      savedObd: { id: string; name: string } | null;
      tempUnit: TempUnit;
      tpmsConfig?: TpmsConfig;
      thresholds?: ObdAlertThresholds;
      obdAlertsOn?: boolean;
    };
  }) {
    this.notifyToast = opts.onToast;
    this.onSaveObd = opts.onSaveObd;
    this.onSpeedOdo = opts.onSpeedOdo;
    this.getContext = opts.getContext;
    if (!this.pollTimer) {
      this.pollTimer = setInterval(() => this.poll(), 800);
    }
  }

  public destroy() {
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
  }

  public subscribe(fn: () => void) {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  }

  private emit() {
    this.listeners.forEach((fn) => fn());
  }

  private patch(p: Partial<ObdStateSnapshot>) {
    Object.assign(this.state, p);
    this.emit();
  }

  public isFresh(k: string): boolean {
    return (this.state.tx || this.state.demo) && this.state.v[k] != null && Date.now() - (this.state.ts[k] || 0) < 15000;
  }

  public isSpeedLive(): boolean {
    return (this.state.tx || this.state.demo) && Date.now() - (this.state.ts.spd || 0) <= 4000;
  }

  private log(k: ObdLogEntry['k'], m: string, s: 'app' | 'poll' = 'app') {
    this.state.log.push({ t: Date.now(), k, s, m: String(m).replace(/\s*[\r\n]+\s*/g, ' | ').trim() });
    if (this.state.log.length > 400) this.state.log.shift();
    this.emit();
  }

  public clearLog() {
    this.state.log = [];
    this.state.n = { tx: 0, ok: 0, to: 0, lost: this.state.n.lost, rc: this.state.n.rc };
    this.emit();
  }

  public toggleShowPoll() {
    this.state.showPoll = !this.state.showPoll;
    this.emit();
  }

  private resetData() {
    const h: Record<string, number[]> = {};
    PIDS.forEach((s) => (h[s.k] = []));
    this.state.can = null;
    this.state.sup = null;
    this.det = false;
    this.state.v = {};
    this.state.ts = {};
    this.state.nr = {};
    this.cyc = 0;
    this.state.last = 0;
    this.state.mm = {};
    this.state.h = h;
    this.state.mil = null;
    this.state.rdy = null;
    this.state.ff = null;
    this.state.vin = '';
    this.state.tpmsSupported = null;
    this.state.tpmsSource = '';
    this.polling = false;
  }

  private rawCmd(c: string, ms = 4000, src: 'app' | 'poll' = 'app'): Promise<string> {
    return new Promise((res, rej) => {
      if (!this.state.tx) return rej(new Error('Адаптер не подключён'));
      let done = false;
      const fin = () => {
        done = true;
        clearTimeout(tm);
        this.wait = null;
        this.abort = null;
      };
      const tm = setTimeout(() => {
        if (done) return;
        fin();
        this.state.n.to++;
        this.log('err', `${c} → нет ответа`, src);
        rej(new Error(`Нет ответа на ${c}`));
      }, ms);
      this.abort = (why) => {
        if (done) return;
        fin();
        rej(new Error(why || 'Связь потеряна'));
      };
      this.buf = '';
      this.state.n.tx++;
      this.log('tx', c, src);
      this.wait = (b) => {
        if (done) return;
        fin();
        const o = b.replace(/>/g, '').replace(/\r/g, '\n');
        this.state.n.ok++;
        this.state.okAt = Date.now();
        this.log('rx', `← ${o}`, src);
        res(o);
      };
      if (this.state.demo) {
        setTimeout(() => {
          if (this.wait && !done) this.wait(obEmu(c) + '\r\r>');
        }, 20 + Math.random() * 40);
        return;
      }
      if (!this.txChr) return rej(new Error('Нет канала передачи'));
      const d = new TextEncoder().encode(c + '\r');
      try {
        const w =
          this.txChr.properties.writeWithoutResponse && this.txChr.writeValueWithoutResponse
            ? this.txChr.writeValueWithoutResponse(d)
            : this.txChr.writeValue(d);
        Promise.resolve(w).catch((e) => {
          if (done) return;
          fin();
          rej(e);
        });
      } catch (e) {
        if (!done) {
          fin();
          rej(e);
        }
      }
    });
  }

  public cmd(c: string, ms = 4000, src: 'app' | 'poll' = 'app'): Promise<string> {
    const run = () => this.rawCmd(c, ms, src);
    const p = this.q.then(run, run);
    this.q = p.catch(() => {});
    return p;
  }

  private onRx = (e: { target: { value: DataView } }) => {
    this.buf += new TextDecoder().decode(e.target.value);
    if (this.buf.length > 4096) this.buf = this.buf.slice(-1024);
    if (this.buf.indexOf('>') > -1 && this.wait) {
      const w = this.wait;
      const b = this.buf;
      this.wait = null;
      this.buf = '';
      w(b);
    }
  };

  private timeout<T>(p: Promise<T>, ms: number, text: string): Promise<T> {
    return new Promise((res, rej) => {
      const k = setTimeout(() => rej(new Error(text)), ms);
      p.then(
        (v) => {
          clearTimeout(k);
          res(v);
        },
        (e) => {
          clearTimeout(k);
          rej(e);
        }
      );
    });
  }

  private async openDevice(d: BleDev, step: (s: number, m: string) => void): Promise<boolean> {
    step(1, `Соединяюсь с ${d.name || 'адаптером'}…`);
    const srv = await this.timeout(d.gatt.connect(), 15000, 'Адаптер не отвечает. Включите зажигание и подойдите ближе.');
    step(2, 'Ищу канал обмена…');
    const sv = await srv.getPrimaryServices();
    let rx: BleChr | null = null;
    let tx: BleChr | null = null;
    for (const s of sv) {
      for (const c of await s.getCharacteristics()) {
        const p = c.properties;
        if (!rx && (p.notify || p.indicate)) rx = c;
        if (!tx && (p.write || p.writeWithoutResponse)) tx = c;
      }
    }
    if (!rx || !tx) throw new Error('Не найден канал обмена. Нужен ELM327 с Bluetooth LE.');
    await rx.startNotifications();
    this.buf = '';
    if (this.rxChr) {
      try {
        this.rxChr.removeEventListener('characteristicvaluechanged', this.onRx);
      } catch {
        // ignore
      }
    }
    rx.addEventListener('characteristicvaluechanged', this.onRx);
    this.rxChr = rx;
    this.txChr = tx;
    this.state.tx = true;
    this.dev = d;
    this.dead = 0;
    if (!d._tl) {
      d._tl = true;
      d.addEventListener('gattserverdisconnected', () => this.onLost());
    }
    step(3, 'Настраиваю ELM327…');
    await this.cmd('ATZ', 4000);
    await this.cmd('ATE0');
    await this.cmd('ATL0');
    await this.cmd('ATS0');
    await this.cmd('ATH0');
    await this.cmd('ATSP0');
    step(4, 'Проверяю связь с блоком управления…');
    let warn = false;
    try {
      warn = !/4100/.test(String(await this.cmd('0100', 9000)).replace(/\s/g, ''));
    } catch {
      warn = true;
    }
    return warn;
  }

  public async start(mode: 'known' | 'new') {
    if (this.state.busy || this.state.demo || this.state.tx) return;
    const nav = navigator as NavWithBle;
    if (!nav.bluetooth) {
      this.patch({
        st: 'err',
        msg: 'Web Bluetooth недоступен в этом браузере. Нужен Chrome (Android, ПК) и адаптер ELM327 с Bluetooth LE.',
      });
      return;
    }
    const saved = this.getContext().savedObd;
    let d: BleDev | null = null;
    this.patch({ busy: true, st: 'busy', step: 0, msg: 'Выберите адаптер в списке браузера' });
    try {
      if (mode === 'known' && saved && nav.bluetooth.getDevices) {
        try {
          const list = await nav.bluetooth.getDevices();
          d = list.find((x) => x.id === saved.id) || null;
        } catch {
          // ignore
        }
      }
      if (!d) {
        const opts: { optionalServices: (number | string)[]; filters?: { name: string }[]; acceptAllDevices?: boolean } = {
          optionalServices: OB_SVC,
        };
        if (mode === 'known' && saved?.name) opts.filters = [{ name: saved.name }];
        else opts.acceptAllDevices = true;
        d = await nav.bluetooth.requestDevice(opts);
      }
      const warn = await this.openDevice(d, (step, msg) => this.patch({ step, msg }));
      const obdInfo = { id: d.id, name: d.name || 'Адаптер ELM327' };
      this.onSaveObd(obdInfo);
      this.resetData();
      this.patch({
        want: true,
        busy: false,
        name: obdInfo.name,
        st: 'ok',
        step: 5,
        msg: warn ? 'Адаптер подключён, но автомобиль не отвечает. Включите зажигание.' : obdInfo.name,
        warn,
      });
      this.log('mark', `Подключено: ${obdInfo.name}`);
      this.notifyToast('OBD подключён', { sev: 'ok', ic: 'check' });
      this.detect();
    } catch (e) {
      this.state.tx = false;
      this.txChr = null;
      this.patch({ busy: false });
      try {
        if (d?.gatt?.connected) d.gatt.disconnect();
      } catch {
        // ignore
      }
      const err = e as { name?: string; message?: string };
      if (err?.name === 'NotFoundError') {
        this.patch({ st: 'idle', step: -1, msg: 'Выбор отменён.' });
        return;
      }
      this.log('err', `Ошибка подключения: ${err?.message || e}`);
      this.patch({ st: 'err', step: -1, msg: String(err?.message || e) });
    }
  }

  private onLost() {
    const was = this.state.tx;
    this.state.tx = false;
    this.txChr = null;
    if (this.abort) this.abort('Связь потеряна');
    if (!was) return;
    this.state.n.lost++;
    this.log('mark', 'Адаптер отключился');
    this.state.obdOdo = false;
    this.onSpeedOdo(0, null);
    if (this.dev && this.state.want) {
      this.patch({ st: 'busy', step: 1, msg: 'Связь потеряна, переподключаюсь…' });
      this.notifyToast('Связь с OBD потеряна', { sev: 'warn' });
      this.retry(0);
    } else {
      this.patch({ st: 'idle', step: -1, msg: 'Адаптер отключён' });
    }
  }

  private retry(n: number, fast = false) {
    if (this.rt) clearTimeout(this.rt);
    if (this.state.tx || this.state.busy || !this.dev || !this.state.want || this.state.demo) return;
    if (n >= OB_RC.length) {
      this.patch({ st: 'err', step: -1, msg: 'Связь не восстановлена. Нажмите «Подключить».' });
      return;
    }
    this.rt = setTimeout(async () => {
      if (this.state.tx || this.state.busy || !this.state.want || !this.dev) return;
      if (document.hidden) {
        this.retry(n);
        return;
      }
      this.patch({ busy: true });
      this.log('mark', `Переподключение, попытка ${n + 1}`);
      try {
        const w = await this.openDevice(this.dev, () => {});
        this.state.n.rc++;
        this.resetData();
        this.patch({ busy: false, st: 'ok', step: 5, msg: this.state.name, warn: w });
        this.log('mark', 'Связь восстановлена');
        this.notifyToast('Связь с OBD восстановлена', { sev: 'ok', ic: 'check' });
        this.detect();
      } catch {
        this.state.tx = false;
        this.txChr = null;
        this.patch({ busy: false });
        try {
          if (this.dev.gatt.connected) this.dev.gatt.disconnect();
        } catch {
          // ignore
        }
        this.retry(n + 1);
      }
    }, fast ? 300 : OB_RC[n]);
  }

  public async probe() {
    if (this.probing || !this.state.tx || this.state.busy || this.state.demo) return;
    this.probing = true;
    try {
      await this.cmd('ATRV', 2500);
    } catch {
      if (!this.state.tx) return;
      this.log('mark', 'Адаптер не отвечает: переподключаю');
      try {
        if (this.dev) this.dev.gatt.disconnect();
      } catch {
        // ignore
      }
      if (this.state.tx) this.onLost();
    } finally {
      this.probing = false;
    }
  }

  public stop() {
    this.state.want = false;
    if (this.rt) clearTimeout(this.rt);
    if (this.state.demo) {
      this.state.demo = false;
      this.state.tx = false;
    } else {
      const d = this.dev;
      this.state.tx = false;
      this.txChr = null;
      if (this.abort) this.abort('Отключено');
      try {
        if (d?.gatt?.connected) d.gatt.disconnect();
      } catch {
        // ignore
      }
    }
    this.resetData();
    this.state.obdOdo = false;
    this.onSpeedOdo(0, null);
    this.log('mark', 'Отключено вручную');
    this.patch({ busy: false, st: 'idle', step: -1, msg: '' });
    this.notifyToast('OBD отключён');
  }

  public toggleDemo() {
    if (this.state.demo) {
      this.stop();
      return;
    }
    if (this.state.tx || this.state.busy) {
      this.notifyToast('Сначала отключите адаптер', { sev: 'warn' });
      return;
    }
    EMU.t = 40;
    EMU.dtc = ['P0300', 'P0171'];
    EMU.mil = true;
    this.resetData();
    this.patch({
      demo: true,
      want: false,
      tx: true,
      name: 'Демо-адаптер (эмулятор ELM327)',
      st: 'ok',
      step: 5,
      msg: 'Демо-адаптер (эмулятор ELM327)',
      warn: false,
    });
    this.log('mark', 'Демо-режим включён');
    this.detect();
  }

  public onVisibilityChange() {
    if (document.hidden) return;
    if (this.state.tx && !this.state.busy && !this.state.demo && Date.now() - this.state.okAt > 8000) this.probe();
    else if (!this.state.tx && this.dev && this.state.want && !this.state.busy) this.retry(0, true);
  }

  public async detect() {
    if (this.det || this.state.sup || !this.state.tx) return;
    this.det = true;
    try {
      try {
        const pr = String(await this.cmd('ATDPN', 2500))
          .replace(/\s/g, '')
          .toUpperCase()
          .replace(/^A/, '')
          .replace(/[^0-9A-C]/g, '');
        if (pr) this.state.can = /^[6-9]$/.test(pr);
      } catch {
        // ignore
      }
      const sup: Record<string, 1> = {};
      let got = false;
      for (let blk = 0; blk < 7 && this.state.tx; blk++) {
        const c = '01' + hx2(blk * 32);
        const r = await this.cmd(c, 3500);
        let any = false;
        let more = false;
        obMsgs(r).forEach((m) => {
          if (m.indexOf('41' + c.slice(2)) !== 0 || m.length < 12) return;
          any = true;
          const bits = m.substr(4, 8);
          for (let i = 0; i < 32; i++) {
            if ((parseInt(bits[Math.floor(i / 4)], 16) >> (3 - (i % 4))) & 1) sup[hx2(blk * 32 + i + 1)] = 1;
          }
          if (parseInt(bits[7], 16) & 1) more = true;
        });
        if (!any) break;
        got = true;
        if (!more) break;
      }
      if (got) this.state.sup = sup;
      await this.readMil(true);
      try {
        const r = await this.cmd('0902', 5000);
        const m = obMsgs(r).find((x) => x.indexOf('4902') === 0);
        if (m) {
          const t = obBytes(m.slice(4))
            .map((c) => (c >= 48 && c <= 90 ? String.fromCharCode(c) : ''))
            .join('');
          const v = t.slice(-17);
          if (/^[A-HJ-NPR-Z0-9]{17}$/.test(v)) this.state.vin = v;
        }
      } catch {
        // ignore
      }
    } catch {
      // ignore
    } finally {
      this.det = false;
      this.emit();
    }
  }

  public async readMil(force = false) {
    if (!this.state.tx || (!force && Date.now() - this.milAt < 15000)) return;
    this.milAt = Date.now();
    try {
      const r = await this.cmd('0101', 3000);
      const m = obMsgs(r).find((x) => x.indexOf('4101') === 0 && x.length >= 12);
      if (!m) return;
      const b = obBytes(m.slice(4));
      this.state.mil = { on: !!(b[0] & 128), n: b[0] & 127 };
      const dz = !!(b[1] & 8);
      const nm = dz
        ? ['Катализатор NMHC', 'Катализатор NOx/SCR', null, 'Давление наддува', null, 'Датчик выхлопных газов', 'Сажевый фильтр (DPF)', 'Рециркуляция (EGR/VVT)']
        : ['Катализатор', 'Подогрев катализатора', 'Пары топлива (EVAP)', 'Вторичный воздух', 'Кондиционер (хладагент)', 'Датчики кислорода', 'Подогрев датчиков кислорода', 'Рециркуляция выхлопа (EGR)'];
      const it: { n: string; rdy: boolean }[] = [];
      [
        ['Пропуски зажигания', 1, 16],
        ['Топливная система', 2, 32],
        ['Компоненты двигателя', 4, 64],
      ].forEach((x) => {
        if (b[1] & (x[1] as number)) it.push({ n: x[0] as string, rdy: !(b[1] & (x[2] as number)) });
      });
      nm.forEach((n, i) => {
        if (n && b[2] & (1 << i)) it.push({ n, rdy: !(b[3] & (1 << i)) });
      });
      this.state.rdy = { dz, items: it };
      this.emit();
    } catch {
      // ignore
    }
  }

  private async readPid(s: PidDef): Promise<number | null> {
    if (s.k === 'oilp') {
      if (!this.state.demo) return null;
      const r = await this.cmd('OILP', 2500, 'poll');
      const m = /([\d.]+)\s*BAR/i.exec(r);
      return m ? +m[1] : null;
    }
    const r = await this.cmd(s.at || `01${s.p}`, 2500, 'poll');
    if (s.at) {
      const m = /([\d.]+)\s*V/i.exec(r);
      return m ? +m[1] : null;
    }
    const pre = `41${s.p}`;
    const m = obMsgs(r).find((x) => x.indexOf(pre) === 0);
    if (!m) return null;
    const b = obBytes(m.slice(4));
    if (b.length < s.len) return null;
    const v = s.f ? s.f(b) : null;
    return v !== null && Number.isFinite(v) ? v : null;
  }

  private async readCustomPid(cp: CustomPidDef): Promise<number | null> {
    const cmdHex = cp.cmd.replace(/\s+/g, '').toUpperCase();
    if (!/^[0-9A-F]{4,8}$/.test(cmdHex)) return null;
    let changedHeader = false;
    try {
      if (cp.header.trim()) {
        await this.cmd(`ATSH${cp.header.trim().toUpperCase()}`, 2000, 'poll');
        changedHeader = true;
      }
      const r = await this.cmd(cmdHex, 2500, 'poll');
      const modeByte = parseInt(cmdHex.slice(0, 2), 16);
      const respPre = hx2(modeByte + 0x40) + cmdHex.slice(2);
      const m = obMsgs(r).find((x) => x.indexOf(respPre) === 0);
      if (!m) return null;
      const bytes = obBytes(m.slice(respPre.length));
      if (!bytes.length) return null;
      return evalPidFormula(cp.formula, bytes);
    } finally {
      if (changedHeader) {
        try {
          await this.cmd('ATSH7DF', 1500, 'poll');
        } catch {
          // ignore
        }
      }
    }
  }

  private isOilPressureCustomPid(cp: CustomPidDef): boolean {
    return /давлен.*масл|масл.*давлен|oil.*press/i.test(cp.name);
  }

  private mapCustomOilPressureFromState(customPids: CustomPidDef[]): number | null {
    for (const cp of customPids) {
      if (!cp.enabled || !this.isOilPressureCustomPid(cp)) continue;
      const raw = this.state.v[`cp_${cp.id}`];
      if (raw == null || !Number.isFinite(raw) || raw < 0) continue;
      const u = cp.unit.trim().toLowerCase();
      if (u === 'кпа' || u === 'kpa') return raw / 100;
      if (u === 'psi') return raw * 0.0689476;
      return raw;
    }
    return null;
  }

  private shouldPollPid(
    s: PidDef,
    full: boolean,
    activeWidget: WidgetKind,
    drivingOn: boolean,
    thresholds?: ObdAlertThresholds,
    obdAlertsOn = true
  ): boolean {
    if (s.calc) return false;
    if (full) return true;
    // Fixed: always poll fuel & oil in background (slow) + stft/ltft when car widget is active + maf when trip widget active!
    if (s.k === 'spd' || s.k === 'rpm' || s.k === 'tmp' || s.k === 'volt' || s.k === 'odo' || s.k === 'fuel') return true;
    if (s.k === 'oilp' && drivingOn) return true;
    if (s.k === 'oil' && (drivingOn || activeWidget === 'car' || (obdAlertsOn && thresholds?.oil.enabled && this.cyc % 6 === 0))) return true;
    if ((s.k === 'stft' || s.k === 'ltft') && (activeWidget === 'car' || (obdAlertsOn && thresholds?.[s.k].enabled && this.cyc % 6 === 0))) return true;
    if (s.k === 'maf' && (activeWidget === 'trip' || activeWidget === 'eco')) return true;
    if ((s.k === 'thr' || s.k === 'load') && activeWidget === 'eco') return true;
    if (s.k === 'load' && obdAlertsOn && thresholds?.load.enabled && this.cyc % 6 === 0) return true;
    if (s.k === 'iat' && obdAlertsOn && thresholds?.iat.enabled && this.cyc % 6 === 0) return true;
    return false;
  }

  public async poll() {
    if (this.polling || !this.state.tx || this.state.busy || this.det) return;
    this.polling = true;
    this.cyc++;
    const ctx = this.getContext();
    const full = ctx.telemetryOpen && !document.hidden;
    let tried = 0;
    let got = 0;
    let tmo = 0;
    let stall = false;
    try {
      for (const s of PIDS) {
        if (!this.state.tx) break;
        if (!this.shouldPollPid(s, full, ctx.activeWidget, ctx.drivingOn, ctx.thresholds, ctx.obdAlertsOn !== false)) continue;
        if (s.k === 'oilp' && !this.state.demo) continue;
        if (this.state.sup && s.p && !this.state.sup[s.p]) continue;
        if ((this.state.nr[s.k] || 0) >= 3 && !this.state.ts[s.k]) continue;
        if (s.slow && this.state.ts[s.k] && this.cyc % 5) continue;
        if (s.k === 'odo' && this.state.ts.odo && Date.now() - this.state.ts.odo < 60000) continue;
        let v: number | null = null;
        tried++;
        try {
          v = await this.readPid(s);
          tmo = 0;
        } catch (e) {
          if (!this.state.tx) break;
          if (/Нет ответа/.test((e as Error).message) && ++tmo >= 3) {
            stall = true;
            break;
          }
        }
        if (v !== null) got++;
        this.state.nr[s.k] = v === null ? (this.state.nr[s.k] || 0) + 1 : 0;
        this.state.v[s.k] = v;
        if (v !== null) this.storeSample(s.k, v);
      }

      // Poll enabled custom PIDs
      if (this.state.tx && (full || ctx.customPids.some((c) => c.enabled))) {
        for (const cp of ctx.customPids) {
          if (!this.state.tx || !cp.enabled) continue;
          if (this.cyc % 3 !== 0) continue;
          try {
            const val = await this.readCustomPid(cp);
            if (val !== null) {
              this.state.v[`cp_${cp.id}`] = val;
              this.storeSample(`cp_${cp.id}`, val);
              got++;
            }
          } catch {
            // ignore single custom pid error
          }
        }
        if (!this.state.demo) {
          const customOilP = this.mapCustomOilPressureFromState(ctx.customPids);
          if (customOilP !== null) {
            this.state.v.oilp = customOilP;
            this.storeSample('oilp', customOilP);
          }
        }
      }

      // Poll TPMS wheel pressures when TPMS UI is active or periodically in background
      if (this.state.tx && (ctx.tpmsModalOpen || ctx.activeWidget === 'tpms' || this.cyc % 6 === 1)) {
        const tpmsGot = await this.pollTpmsInternal(ctx);
        got += tpmsGot;
      }
    } finally {
      this.polling = false;
    }
    if (tried && !got) {
      this.dead++;
      if (this.dead >= 3) {
        this.dead = 0;
        this.probe();
      }
    } else if (got) {
      this.dead = 0;
    }
    if (stall) {
      this.dead = 0;
      this.probe();
    }

    // Calculate fuel consumption if MAF & Speed available
    let cv: number | null = null;
    if (this.state.v.spd != null && this.state.v.maf != null && this.state.v.spd >= 5) {
      cv = ((this.state.v.maf * 3600) / (14.7 * 745) / this.state.v.spd) * 100;
      if (!(cv > 0 && cv < 99)) cv = null;
    }
    this.state.v.cons = cv;
    if (cv !== null) this.storeSample('cons', cv);

    this.state.last = Date.now();
    const spd = this.isFresh('spd') ? (this.state.v.spd as number) : 0;
    let odoKm: number | null = null;
    if (!this.state.demo && this.isFresh('odo') && (this.state.v.odo as number) > 0) {
      this.state.obdOdo = true;
      odoKm = Math.round(this.state.v.odo as number);
    } else {
      this.state.obdOdo = false;
    }
    this.onSpeedOdo(spd, odoKm);
    if (full) this.readMil(false);
    this.emit();
  }

  private async readWheelPidGroup(
    wheelPids: [TpmsWheelPid, TpmsWheelPid, TpmsWheelPid, TpmsWheelPid]
  ): Promise<[number | null, number | null, number | null, number | null]> {
    const cache = new Map<string, number[] | null>();
    const results: [number | null, number | null, number | null, number | null] = [null, null, null, null];

    for (let i = 0; i < 4; i++) {
      if (!this.state.tx) break;
      const wp = wheelPids[i];
      const cmdHex = wp.cmd.replace(/\s+/g, '').toUpperCase();
      if (!/^[0-9A-F]{4,8}$/.test(cmdHex)) continue;
      const hdr = wp.header.trim().toUpperCase();
      const cacheKey = `${hdr}|${cmdHex}`;

      let bytes = cache.get(cacheKey);
      if (bytes === undefined) {
        let changedHeader = false;
        let parsed: number[] | null = null;
        try {
          if (hdr) {
            await this.cmd(`ATSH${hdr}`, 2000, 'poll');
            changedHeader = true;
          }
          const r = await this.cmd(cmdHex, 2500, 'poll');
          const modeByte = parseInt(cmdHex.slice(0, 2), 16);
          const respPre = hx2(modeByte + 0x40) + cmdHex.slice(2);
          const m = obMsgs(r).find((x) => x.indexOf(respPre) === 0);
          if (m) {
            const b = obBytes(m.slice(respPre.length));
            if (b.length > 0) parsed = b;
          }
        } catch {
          parsed = null;
        } finally {
          if (changedHeader) {
            try {
              await this.cmd('ATSH7DF', 1500, 'poll');
            } catch {
              // ignore
            }
          }
        }
        cache.set(cacheKey, parsed);
        bytes = parsed;
      }

      if (bytes && bytes.length > 0) {
        const val = evalPidFormula(wp.formula, bytes);
        if (val !== null && Number.isFinite(val) && val > 0.15 && val < 8.0) {
          results[i] = val;
        }
      }
    }
    return results;
  }

  private mapCustomTpmsFromState(customPids: CustomPidDef[]): [number | null, number | null, number | null, number | null] | null {
    const patterns = [
      /пл|перед.*лев|\bfl\b/i,
      /пп|перед.*прав|\bfr\b/i,
      /зл|зад.*лев|\brl\b/i,
      /зп|зад.*прав|\brr\b/i,
    ];
    const mapped: [number | null, number | null, number | null, number | null] = [null, null, null, null];
    let any = false;
    for (const cp of customPids) {
      if (!cp.enabled) continue;
      if (!/tpms|шин|давлен/i.test(cp.name)) continue;
      const val = this.state.v[`cp_${cp.id}`];
      if (val == null || !Number.isFinite(val) || val <= 0.15 || val >= 8.0) continue;
      const idx = patterns.findIndex((re) => re.test(cp.name));
      if (idx >= 0 && mapped[idx] === null) {
        mapped[idx] = val;
        any = true;
      }
    }
    return any ? mapped : null;
  }

  private async pollTpmsInternal(ctx: ReturnType<ObdManager['getContext']>): Promise<number> {
    if (!this.state.tx) return 0;
    const cfg = ctx.tpmsConfig || createDefaultTpmsConfig();
    let values: [number | null, number | null, number | null, number | null] = [null, null, null, null];
    let sourceLabel = '';

    const customMapped = this.mapCustomTpmsFromState(ctx.customPids);
    if (customMapped) {
      values = customMapped;
      sourceLabel = 'OBD Пользовательские PID';
    } else if (cfg.obdProfile === 'toyota') {
      values = await this.readWheelPidGroup(TPMS_OBD_PRESETS.toyota);
      if (values.some((v) => v !== null)) sourceLabel = 'OBD Toyota/Lexus (750·2110)';
    } else if (cfg.obdProfile === 'hyundai') {
      values = await this.readWheelPidGroup(TPMS_OBD_PRESETS.hyundai);
      if (values.some((v) => v !== null)) sourceLabel = 'OBD Hyundai/Kia (7A0·22C00B)';
    } else if (cfg.obdProfile === 'custom') {
      values = await this.readWheelPidGroup(cfg.wheelPids);
      if (values.some((v) => v !== null)) sourceLabel = 'OBD Свои PID';
    } else {
      // 'auto': try Toyota, then Hyundai/Kia
      values = await this.readWheelPidGroup(TPMS_OBD_PRESETS.toyota);
      if (values.some((v) => v !== null)) {
        sourceLabel = 'OBD Toyota/Lexus (750·2110)';
      } else {
        values = await this.readWheelPidGroup(TPMS_OBD_PRESETS.hyundai);
        if (values.some((v) => v !== null)) {
          sourceLabel = 'OBD Hyundai/Kia (7A0·22C00B)';
        }
      }
    }

    let got = 0;
    values.forEach((v, idx) => {
      const k = TPMS_WHEEL_KEYS[idx];
      if (v !== null) {
        this.state.v[k] = v;
        this.storeSample(k, v);
        got++;
      } else {
        this.state.v[k] = null;
      }
    });

    if (got > 0) {
      this.state.tpmsSupported = true;
      this.state.tpmsSource = sourceLabel;
    } else if (this.state.tpmsSupported !== true) {
      this.state.tpmsSupported = false;
      this.state.tpmsSource = '';
    }
    return got;
  }

  public async pollTpmsNow(): Promise<boolean> {
    if (!this.state.tx || this.state.busy) return false;
    const ctx = this.getContext();
    const got = await this.pollTpmsInternal(ctx);
    this.emit();
    return got > 0;
  }

  private storeSample(k: string, v: number) {
    this.state.ts[k] = Date.now();
    const h = this.state.h[k] || (this.state.h[k] = []);
    h.push(v);
    if (h.length > 60) h.shift();
    const m = this.state.mm[k] || (this.state.mm[k] = { min: v, max: v });
    if (v < m.min) m.min = v;
    if (v > m.max) m.max = v;
  }

  private dtcParse(r: string, svc: string): string[] {
    const codes: string[] = [];
    obMsgs(r).forEach((m) => {
      if (m.indexOf(svc) !== 0) return;
      let rest = m.slice(2);
      let cnt: number | null = null;
      if (this.state.can === true || (this.state.can == null && rest.length % 4 === 2)) {
        cnt = parseInt(rest.substr(0, 2), 16);
        rest = rest.slice(2);
      }
      let got = 0;
      for (let k = 0; k + 4 <= rest.length; k += 4) {
        if (cnt !== null && got >= cnt) break;
        const h = rest.substr(k, 4);
        if (h === '0000') continue;
        got++;
        const c = obCode(h);
        if (codes.indexOf(c) < 0) codes.push(c);
      }
    });
    return codes;
  }

  public async readDtc() {
    if (!this.state.tx) {
      this.notifyToast('Сначала подключите адаптер', { sev: 'warn' });
      return;
    }
    if (this.state.dtcBusy) return;
    this.patch({ dtcBusy: true });
    try {
      const st = this.dtcParse(await this.cmd('03', 6000), '43');
      const pe = this.dtcParse(await this.cmd('07', 6000), '47');
      let pm: string[] = [];
      try {
        pm = this.dtcParse(await this.cmd('0A', 6000), '4A');
      } catch {
        // ignore
      }
      this.state.dtc = { st, pe, pm, at: Date.now() };
      await this.readMil(true);
      const total = st.length + pe.length;
      this.notifyToast(total ? `Найдено ошибок: ${total}` : 'Ошибок не найдено', {
        sev: st.length ? 'warn' : 'ok',
        ic: st.length ? 'alert' : 'check',
      });
    } catch (e) {
      this.notifyToast(`Не удалось прочитать ошибки: ${(e as Error).message}`, { sev: 'warn' });
    }
    this.patch({ dtcBusy: false });
  }

  public askClearDtc(ask: boolean) {
    this.patch({ clr: ask });
  }

  public async clearDtc() {
    this.patch({ clr: false });
    if (!this.state.tx) return;
    this.patch({ dtcBusy: true });
    try {
      const r = await this.cmd('04', 6000);
      if (obMsgs(r).some((m) => m.indexOf('44') === 0)) {
        this.state.dtc = { st: [], pe: [], pm: [], at: Date.now() };
        this.state.ff = null;
        this.state.mil = this.state.mil ? { on: false, n: 0 } : null;
        this.state.rdy = null;
        this.notifyToast('Ошибки сброшены', { sev: 'ok', ic: 'check' });
        await this.readMil(true);
      } else {
        this.notifyToast('Блок не подтвердил сброс. Включите зажигание и повторите.', { sev: 'warn' });
      }
    } catch (e) {
      this.notifyToast(`Ошибка сброса: ${(e as Error).message}`, { sev: 'warn' });
    }
    this.patch({ dtcBusy: false });
  }

  public async readFreezeFrame() {
    if (!this.state.tx) {
      this.notifyToast('Сначала подключите адаптер', { sev: 'warn' });
      return;
    }
    if (this.state.ffBusy) return;
    this.patch({ ffBusy: true, ff: null });
    const tu = this.getContext().tempUnit;
    try {
      const m = obMsgs(await this.cmd('020200', 3500)).find((x) => x.indexOf('420200') === 0 && x.length >= 10);
      if (!m || m.substr(6, 4) === '0000') {
        this.state.ff = { none: true };
      } else {
        const code = obCode(m.substr(6, 4));
        const vals: [string, string][] = [];
        for (const f of FFP) {
          if (!this.state.tx) break;
          const mm = obMsgs(await this.cmd(`02${f[0]}00`, 3000)).find((x) => x.indexOf(`42${f[0]}00`) === 0);
          if (!mm) continue;
          const b = obBytes(mm.slice(6));
          const rawV = f[3](b);
          if (!Number.isFinite(rawV)) continue;
          const v = f[5] ? convTemp(rawV, tu) : rawV;
          const unitStr = f[5] ? tempUnitLabel(tu) : f[2];
          vals.push([f[1], `${f[4] ? (v > 0 ? '+' : '') + v.toFixed(1) : String(Math.round(v))} ${unitStr}`]);
        }
        this.state.ff = { code, vals };
      }
    } catch {
      this.state.ff = { none: true };
    }
    this.patch({ ffBusy: false });
  }

  public async sendRawConsole(rawInput: string) {
    const c = rawInput.trim().toUpperCase().replace(/\s+/g, '');
    if (!c) return false;
    if (!this.state.tx) {
      this.notifyToast('Сначала подключите адаптер', { sev: 'warn' });
      return false;
    }
    const SAFE = /^(AT(?!Z|WS|D$|PP|BRD|BRT)[A-Z0-9]*|01[0-9A-F]{2}|02[0-9A-F]{4}|03|07|0A|09[0-9A-F]{2}|2[12][0-9A-F]{2,6})$/;
    if (!SAFE.test(c)) {
      this.notifyToast('Разрешены только чтение (01, 02, 03, 07, 09, 0A, 21, 22) и AT-команды', { sev: 'warn' });
      return false;
    }
    try {
      await this.cmd(c, 5000, 'app');
      return true;
    } catch (e) {
      this.log('err', (e as Error).message);
      return false;
    }
  }

  public getAlerts(tu: TempUnit, thresholdsArg?: ObdAlertThresholds, alertsEnabledArg?: boolean): AlertItem[] {
    const a: AlertItem[] = [];
    if (!this.state.tx) return a;
    const th = thresholdsArg ?? this.getContext().thresholds ?? createDefaultObdThresholds();
    const alertsOn = alertsEnabledArg ?? (this.getContext().obdAlertsOn !== false);

    const t = this.isFresh('tmp') ? (this.state.v.tmp as number) : null;
    const v = this.isFresh('volt') ? (this.state.v.volt as number) : null;
    const oilp = this.isFresh('oilp') ? (this.state.v.oilp as number) : null;
    const rpm = this.isFresh('rpm') ? (this.state.v.rpm as number) : null;
    const loadVal = this.isFresh('load') ? (this.state.v.load as number) : null;
    const iatVal = this.isFresh('iat') ? (this.state.v.iat as number) : null;
    const fuelVal = this.isFresh('fuel') ? (this.state.v.fuel as number) : null;
    const stftVal = this.isFresh('stft') ? (this.state.v.stft as number) : null;
    const ltftVal = this.isFresh('ltft') ? (this.state.v.ltft as number) : null;
    const oilVal = this.isFresh('oil') ? (this.state.v.oil as number) : null;

    if (oilp !== null && rpm !== null && rpm >= 450 && oilp < 0.75) {
      a.push({
        sev: 'bad',
        ic: 'oil',
        t: 'Низкое давление масла',
        s: `Давление ${oilp.toFixed(2)} бар при ${Math.round(rpm)} об/мин: проверьте уровень масла`,
        src: 'obd',
        k: 'oilp',
      });
    }

    const tmpLvl = evaluateObdMetricLevel('coolant', t, th, alertsOn);
    if (tmpLvl !== 'ok' && t !== null) {
      a.push({
        sev: tmpLvl,
        ic: 'temp',
        t: tmpLvl === 'bad' ? 'Перегрев двигателя' : 'Повышенная температура ОЖ',
        s:
          tmpLvl === 'bad'
            ? `Охлаждение ${Math.round(convTemp(t, tu))} ${tempUnitLabel(tu)}: остановитесь и заглушите двигатель`
            : `Охлаждение ${Math.round(convTemp(t, tu))} ${tempUnitLabel(tu)} (порог ${Math.round(convTemp(th.coolant.warn, tu))} ${tempUnitLabel(tu)})`,
        src: 'obd',
        k: 'coolant',
      });
    }

    if (alertsOn && v !== null && th.voltage.enabled) {
      if (v >= th.voltage.highWarn) {
        const crit = v >= th.voltage.highCrit;
        a.push({
          sev: crit ? 'bad' : 'warn',
          ic: 'battery',
          t: crit ? 'Высокое напряжение АКБ' : 'Повышенное напряжение',
          s: `Бортсеть ${v.toFixed(1)} В: возможен перезаряд (порог ${crit ? th.voltage.highCrit.toFixed(1) : th.voltage.highWarn.toFixed(1)} В)`,
          src: 'obd',
          k: 'volt_high',
        });
      } else if (v <= th.voltage.lowWarn) {
        const crit = v <= th.voltage.lowCrit;
        a.push({
          sev: crit ? 'bad' : 'warn',
          ic: 'battery',
          t: crit ? 'Критический разряд АКБ' : 'Низкое напряжение АКБ',
          s: `Бортсеть ${v.toFixed(1)} В: проверьте АКБ и генератор`,
          src: 'obd',
          k: 'volt_low',
        });
      }
    }

    const rpmLvl = evaluateObdMetricLevel('rpm', rpm, th, alertsOn);
    if (rpmLvl !== 'ok' && rpm !== null) {
      a.push({
        sev: rpmLvl,
        ic: 'alert',
        t: rpmLvl === 'bad' ? 'Критические обороты двигателя' : 'Высокие обороты двигателя',
        s: `${Math.round(rpm).toLocaleString('ru-RU')} об/мин`,
        src: 'obd',
        k: 'rpm',
      });
    }

    const loadLvl = evaluateObdMetricLevel('load', loadVal, th, alertsOn);
    if (loadLvl !== 'ok' && loadVal !== null) {
      a.push({
        sev: loadLvl,
        ic: 'alert',
        t: loadLvl === 'bad' ? 'Перегрузка двигателя' : 'Высокая нагрузка двигателя',
        s: `Нагрузка ${Math.round(loadVal)}%`,
        src: 'obd',
        k: 'load',
      });
    }

    const iatLvl = evaluateObdMetricLevel('iat', iatVal, th, alertsOn);
    if (iatLvl !== 'ok' && iatVal !== null) {
      a.push({
        sev: iatLvl,
        ic: 'temp',
        t: iatLvl === 'bad' ? 'Перегрев воздуха на впуске' : 'Горячий воздух на впуске',
        s: `Впуск ${Math.round(convTemp(iatVal, tu))} ${tempUnitLabel(tu)}`,
        src: 'obd',
        k: 'iat',
      });
    }

    const fuelLvl = evaluateObdMetricLevel('fuel', fuelVal, th, alertsOn);
    if (fuelLvl !== 'ok' && fuelVal !== null) {
      a.push({
        sev: fuelLvl,
        ic: 'alert',
        t: fuelLvl === 'bad' ? 'Критический остаток топлива' : 'Мало топлива в баке',
        s: `Осталось ${Math.round(fuelVal)}%`,
        src: 'obd',
        k: 'fuel',
      });
    }

    const stftLvl = evaluateObdMetricLevel('stft', stftVal, th, alertsOn);
    if (stftLvl !== 'ok' && stftVal !== null) {
      a.push({
        sev: stftLvl,
        ic: 'alert',
        t: 'Коррекция смеси (STFT)',
        s: `Отклонение ${stftVal > 0 ? '+' : ''}${stftVal.toFixed(1)}% (порог ±${stftLvl === 'bad' ? th.stft.crit : th.stft.warn}%)`,
        src: 'obd',
        k: 'stft',
      });
    }

    const ltftLvl = evaluateObdMetricLevel('ltft', ltftVal, th, alertsOn);
    if (ltftLvl !== 'ok' && ltftVal !== null) {
      a.push({
        sev: ltftLvl,
        ic: 'alert',
        t: 'Коррекция смеси (LTFT)',
        s: `Отклонение ${ltftVal > 0 ? '+' : ''}${ltftVal.toFixed(1)}% (порог ±${ltftLvl === 'bad' ? th.ltft.crit : th.ltft.warn}%)`,
        src: 'obd',
        k: 'ltft',
      });
    }

    const oilLvl = evaluateObdMetricLevel('oil', oilVal, th, alertsOn);
    if (oilLvl !== 'ok' && oilVal !== null) {
      a.push({
        sev: oilLvl,
        ic: 'oil',
        t: oilLvl === 'bad' ? 'Перегрев моторного масла' : 'Высокая температура масла',
        s: `Масло ${Math.round(convTemp(oilVal, tu))} ${tempUnitLabel(tu)}`,
        src: 'obd',
        k: 'oil_temp',
      });
    }
    if (this.state.mil?.on) {
      a.push({
        sev: 'warn',
        ic: 'alert',
        t: 'Check Engine',
        s: `Кодов в памяти: ${this.state.mil.n}`,
        src: 'obd',
        k: 'dtc',
      });
    }
    if (this.state.tpmsSupported) {
      const cfg = this.getContext().tpmsConfig || createDefaultTpmsConfig();
      const wheelLabels = ['ПЛ', 'ПП', 'ЗЛ', 'ЗП'];
      const badWheels: string[] = [];
      TPMS_WHEEL_KEYS.forEach((k, idx) => {
        if (!this.isFresh(k)) return;
        const val = this.state.v[k] as number;
        if (val < cfg.minBar || val > cfg.maxBar) {
          badWheels.push(`${wheelLabels[idx]} ${val.toFixed(1)} бар`);
        }
      });
      if (badWheels.length > 0) {
        const crit = TPMS_WHEEL_KEYS.some((k) => this.isFresh(k) && (this.state.v[k] as number) < cfg.minBar - 0.3);
        a.push({
          sev: crit ? 'bad' : 'warn',
          ic: 'tire',
          t: 'Давление в шинах (TPMS)',
          s: badWheels.join(', '),
          src: 'obd',
          k: 'tpms',
        });
      }
    }
    return a;
  }

  public exportReport(tu: TempUnit): string {
    const lines: string[] = [];
    lines.push('=== AutoDash Диагностический отчёт OBD-II ===');
    lines.push(`Дата: ${new Date().toLocaleString('ru-RU')}`);
    lines.push(`Адаптер: ${this.state.name || 'Не подключён'}`);
    lines.push(`VIN: ${this.state.vin || 'Не получен'}`);
    lines.push(`Check Engine (MIL): ${this.state.mil ? (this.state.mil.on ? `ГОРИТ (${this.state.mil.n} кодов)` : 'Не горит') : 'Нет данных'}`);
    lines.push('');
    lines.push('--- Текущие показатели ---');
    PIDS.forEach((p) => {
      const val = this.state.v[p.k];
      if (val != null) {
        const displayVal = p.isTemp ? convTemp(val, tu) : val;
        const unit = p.isTemp ? tempUnitLabel(tu) : p.u;
        lines.push(`${p.n}: ${displayVal.toFixed(p.dec)} ${unit}`);
      }
    });
    if (this.state.dtc) {
      lines.push('');
      lines.push('--- Коды неисправностей (DTC) ---');
      const all = [...this.state.dtc.st, ...this.state.dtc.pe, ...this.state.dtc.pm];
      if (!all.length) lines.push('Ошибок нет');
      else all.forEach((c) => lines.push(`${c} — ${dtcText(c)}`));
    }
    if (this.state.ff && !this.state.ff.none && this.state.ff.code) {
      lines.push('');
      lines.push(`--- Стоп-кадр (${this.state.ff.code}) ---`);
      this.state.ff.vals?.forEach(([k, v]) => lines.push(`${k}: ${v}`));
    }
    lines.push('');
    lines.push('--- Журнал обмена (последние 60 записей) ---');
    this.state.log.slice(-60).forEach((x) => {
      const d = new Date(x.t);
      lines.push(`${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())} [${x.k}] ${x.m}`);
    });
    return lines.join('\n');
  }
}

export const obdManager = new ObdManager();
