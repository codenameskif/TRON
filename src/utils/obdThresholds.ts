import type { ObdAlertThresholds, ObdThresholdKey, TempUnit } from '../types/launcher';
import { convTemp, tempUnitLabel } from './format';

export interface ObdThresholdFieldMeta {
  key: ObdThresholdKey;
  label: string;
  mode: 'high' | 'low' | 'abs' | 'range';
  unit: string;
  isTemp?: boolean;
  min: number;
  max: number;
  step: number;
  decimals: number;
  hint: string;
}

export const OBD_THRESHOLD_ITEMS: ObdThresholdFieldMeta[] = [
  {
    key: 'coolant',
    label: 'Охлаждающая жидкость',
    mode: 'high',
    unit: '°C',
    isTemp: true,
    min: 70,
    max: 135,
    step: 1,
    decimals: 0,
    hint: 'Сигнал при нагреве охлаждающей жидкости выше порога',
  },
  {
    key: 'voltage',
    label: 'Аккумулятор',
    mode: 'range',
    unit: 'V',
    min: 9.0,
    max: 18.0,
    step: 0.1,
    decimals: 1,
    hint: 'Сигнал при повышенном (перезаряд) или пониженном напряжении бортсети',
  },
  {
    key: 'rpm',
    label: 'RPM',
    mode: 'high',
    unit: 'rpm',
    min: 2000,
    max: 9000,
    step: 100,
    decimals: 0,
    hint: 'Сигнал при превышении заданных оборотов двигателя',
  },
  {
    key: 'load',
    label: 'Нагрузка двигателя',
    mode: 'high',
    unit: '%',
    min: 50,
    max: 105,
    step: 1,
    decimals: 0,
    hint: 'Расчётная нагрузка на двигатель по данным ЭБУ',
  },
  {
    key: 'iat',
    label: 'Впускной воздух',
    mode: 'high',
    unit: '°C',
    isTemp: true,
    min: 20,
    max: 110,
    step: 1,
    decimals: 0,
    hint: 'Сигнал при высокой температуре воздуха на впуске',
  },
  {
    key: 'fuel',
    label: 'Топливо',
    mode: 'low',
    unit: '%',
    min: 2,
    max: 40,
    step: 1,
    decimals: 0,
    hint: 'Сигнал при снижении остатка топлива в баке ниже порога',
  },
  {
    key: 'stft',
    label: 'Краткосрочная коррекция топлива',
    mode: 'abs',
    unit: '%',
    min: 5,
    max: 40,
    step: 1,
    decimals: 0,
    hint: 'Отклонение STFT в плюс или минус сверх допустимого диапазона',
  },
  {
    key: 'ltft',
    label: 'Долгосрочная коррекция топлива',
    mode: 'abs',
    unit: '%',
    min: 5,
    max: 40,
    step: 1,
    decimals: 0,
    hint: 'Отклонение LTFT в плюс или минус сверх допустимого диапазона',
  },
  {
    key: 'oil',
    label: 'Моторное масло',
    mode: 'high',
    unit: '°C',
    isTemp: true,
    min: 80,
    max: 165,
    step: 1,
    decimals: 0,
    hint: 'Сигнал при перегреве моторного масла (PID 5C)',
  },
];

export function createDefaultObdThresholds(): ObdAlertThresholds {
  return {
    coolant: { enabled: true, warn: 100, crit: 106 },
    voltage: { enabled: true, highWarn: 15.2, highCrit: 15.8, lowWarn: 12.6, lowCrit: 11.8 },
    rpm: { enabled: true, warn: 5200, crit: 6000 },
    load: { enabled: true, warn: 92, crit: 101 },
    iat: { enabled: true, warn: 60, crit: 75 },
    fuel: { enabled: true, warn: 15, crit: 8 },
    stft: { enabled: true, warn: 15, crit: 25 },
    ltft: { enabled: true, warn: 10, crit: 20 },
    oil: { enabled: true, warn: 125, crit: 135 },
  };
}

function clampNum(v: unknown, min: number, max: number, fallback: number, decimals = 0): number {
  const n = typeof v === 'number' && Number.isFinite(v) ? v : Number(v);
  if (!Number.isFinite(n)) return fallback;
  const clamped = Math.min(max, Math.max(min, n));
  const factor = Math.pow(10, decimals);
  return Math.round(clamped * factor) / factor;
}

export function normalizeObdThresholds(raw?: Partial<ObdAlertThresholds>): ObdAlertThresholds {
  const def = createDefaultObdThresholds();
  if (!raw || typeof raw !== 'object') return def;

  const normHigh = (
    src: { warn?: unknown; crit?: unknown } | undefined,
    d: { enabled: boolean; warn: number; crit: number },
    min: number,
    max: number
  ) => {
    const warn = clampNum(src?.warn, min, max, d.warn, 0);
    const crit = Math.max(warn, clampNum(src?.crit, min, max, d.crit, 0));
    return { enabled: true, warn, crit };
  };

  const normLow = (
    src: { warn?: unknown; crit?: unknown } | undefined,
    d: { enabled: boolean; warn: number; crit: number },
    min: number,
    max: number
  ) => {
    const warn = clampNum(src?.warn, min, max, d.warn, 0);
    const crit = Math.min(warn, clampNum(src?.crit, min, max, d.crit, 0));
    return { enabled: true, warn, crit };
  };

  const vRaw = raw.voltage;
  const highWarn = clampNum(vRaw?.highWarn, 13.0, 18.0, def.voltage.highWarn, 1);
  const highCrit = Math.max(highWarn, clampNum(vRaw?.highCrit, 13.0, 18.0, def.voltage.highCrit, 1));
  const lowWarn = clampNum(vRaw?.lowWarn, 9.0, 13.5, def.voltage.lowWarn, 1);
  const lowCrit = Math.min(lowWarn, clampNum(vRaw?.lowCrit, 9.0, 13.5, def.voltage.lowCrit, 1));

  return {
    coolant: normHigh(raw.coolant, def.coolant, 70, 135),
    voltage: {
      enabled: true,
      highWarn,
      highCrit,
      lowWarn,
      lowCrit,
    },
    rpm: normHigh(raw.rpm, def.rpm, 2000, 9000),
    load: normHigh(raw.load, def.load, 50, 105),
    iat: normHigh(raw.iat, def.iat, 20, 110),
    fuel: normLow(raw.fuel, def.fuel, 2, 40),
    stft: normHigh(raw.stft, def.stft, 5, 40),
    ltft: normHigh(raw.ltft, def.ltft, 5, 40),
    oil: normHigh(raw.oil, def.oil, 80, 165),
  };
}

function fmtRuDecimal(val: number, decimals: number): string {
  if (decimals === 0) {
    return Math.round(val).toLocaleString('ru-RU').replace(/\u00a0/g, ' ');
  }
  return val.toFixed(decimals).replace('.', ',');
}

export function formatObdThresholdSummary(
  key: ObdThresholdKey,
  thresholds: ObdAlertThresholds,
  tempUnit: TempUnit = 'c',
  showValuesWhenDisabled = false
): string {
  const cfg = thresholds[key];
  if (!cfg.enabled && !showValuesWhenDisabled) return 'Выкл';

  switch (key) {
    case 'coolant':
    case 'iat':
    case 'oil': {
      const c = thresholds[key];
      const w = Math.round(convTemp(c.warn, tempUnit));
      const cr = Math.round(convTemp(c.crit, tempUnit));
      return `${w} / ${cr} ${tempUnitLabel(tempUnit)}`;
    }
    case 'voltage': {
      const v = thresholds.voltage;
      return `${fmtRuDecimal(v.highWarn, 1)} / ${fmtRuDecimal(v.highCrit, 1)} V · < ${fmtRuDecimal(v.lowWarn, 1)} / ${fmtRuDecimal(v.lowCrit, 1)} V`;
    }
    case 'rpm':
      return `${fmtRuDecimal(thresholds.rpm.warn, 0)} / ${fmtRuDecimal(thresholds.rpm.crit, 0)} rpm`;
    case 'load':
      return `${thresholds.load.warn} / ${thresholds.load.crit} %`;
    case 'fuel':
      return `< ${thresholds.fuel.warn} / ${thresholds.fuel.crit} %`;
    case 'stft':
      return `±${thresholds.stft.warn} / ±${thresholds.stft.crit} %`;
    case 'ltft':
      return `±${thresholds.ltft.warn} / ±${thresholds.ltft.crit} %`;
  }
}

export type ThresholdSeverity = 'ok' | 'warn' | 'bad';

export function evaluateObdMetricLevel(
  key: ObdThresholdKey,
  value: number | null | undefined,
  thresholds?: ObdAlertThresholds,
  alertsEnabled = true
): ThresholdSeverity {
  if (!alertsEnabled) return 'ok';
  if (value === null || value === undefined || !Number.isFinite(value)) return 'ok';
  const cfgAll = thresholds ?? createDefaultObdThresholds();
  const cfg = cfgAll[key];
  if (!cfg || !cfg.enabled) return 'ok';

  switch (key) {
    case 'coolant':
    case 'rpm':
    case 'load':
    case 'iat':
    case 'oil': {
      const c = cfgAll[key];
      if (value >= c.crit) return 'bad';
      if (value >= c.warn) return 'warn';
      return 'ok';
    }
    case 'fuel': {
      const c = cfgAll.fuel;
      if (value <= c.crit) return 'bad';
      if (value <= c.warn) return 'warn';
      return 'ok';
    }
    case 'stft':
    case 'ltft': {
      const c = cfgAll[key];
      const absV = Math.abs(value);
      if (absV >= c.crit) return 'bad';
      if (absV >= c.warn) return 'warn';
      return 'ok';
    }
    case 'voltage': {
      const v = cfgAll.voltage;
      if (value >= v.highCrit || value <= v.lowCrit) return 'bad';
      if (value >= v.highWarn || value <= v.lowWarn) return 'warn';
      return 'ok';
    }
  }
}

export function areObdThresholdsDefault(thresholds: ObdAlertThresholds): boolean {
  const def = createDefaultObdThresholds();
  return JSON.stringify(thresholds) === JSON.stringify(def);
}
