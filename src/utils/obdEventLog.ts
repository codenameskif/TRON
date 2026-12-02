import type { ObdEventLogEntry, ObdThresholdKey, TempUnit } from '../types/launcher';
import { convTemp, pad2, tempUnitLabel } from './format';

export const OBD_EVENT_LOG_KEY = 'hu_obd_events_v1';
export const MAX_OBD_EVENT_REPORTS = 3;

export const OBD_THRESHOLD_TO_PID: Record<ObdThresholdKey, string> = {
  coolant: 'tmp',
  voltage: 'volt',
  rpm: 'rpm',
  load: 'load',
  iat: 'iat',
  fuel: 'fuel',
  stft: 'stft',
  ltft: 'ltft',
  oil: 'oil',
};

export function getObdEventTitle(
  key: ObdThresholdKey,
  severity: 'warn' | 'bad',
  direction: 'high' | 'low' | 'abs'
): string {
  switch (key) {
    case 'coolant':
      return severity === 'bad' ? 'критический перегрев двигателя' : 'повышенная температура';
    case 'voltage':
      if (direction === 'low') {
        return severity === 'bad' ? 'критический разряд АКБ' : 'пониженное напряжение';
      }
      return severity === 'bad' ? 'перезаряд АКБ' : 'повышенное напряжение';
    case 'rpm':
      return severity === 'bad' ? 'критические обороты двигателя' : 'высокие обороты двигателя';
    case 'load':
      return severity === 'bad' ? 'перегрузка двигателя' : 'высокая нагрузка двигателя';
    case 'iat':
      return severity === 'bad' ? 'перегрев воздуха на впуске' : 'повышенная температура впуска';
    case 'fuel':
      return severity === 'bad' ? 'критический остаток топлива' : 'низкий уровень топлива';
    case 'stft':
      return 'отклонение краткосрочной коррекции смеси';
    case 'ltft':
      return 'отклонение долгосрочной коррекции смеси';
    case 'oil':
      return severity === 'bad' ? 'перегрев моторного масла' : 'повышенная температура масла';
  }
}

export function getObdEventMetricLabel(key: ObdThresholdKey): string {
  switch (key) {
    case 'coolant':
      return 'Охлаждающая жидкость';
    case 'voltage':
      return 'Аккумулятор';
    case 'rpm':
      return 'RPM';
    case 'load':
      return 'Нагрузка двигателя';
    case 'iat':
      return 'Впускной воздух';
    case 'fuel':
      return 'Топливо';
    case 'stft':
      return 'Краткосрочная коррекция топлива';
    case 'ltft':
      return 'Долгосрочная коррекция топлива';
    case 'oil':
      return 'Моторное масло';
  }
}

export function formatObdEventValue(
  key: ObdThresholdKey,
  value: number,
  tempUnit: TempUnit = 'c'
): string {
  switch (key) {
    case 'coolant':
    case 'iat':
    case 'oil':
      return `${Math.round(convTemp(value, tempUnit))} ${tempUnitLabel(tempUnit)}`;
    case 'voltage':
      return `${value.toFixed(1).replace('.', ',')} V`;
    case 'rpm':
      return `${Math.round(value).toLocaleString('ru-RU').replace(/\u00a0/g, ' ')} rpm`;
    case 'load':
    case 'fuel':
      return `${Math.round(value)} %`;
    case 'stft':
    case 'ltft':
      return `${value > 0 ? '+' : ''}${value.toFixed(1).replace('.', ',')} %`;
  }
}

function pluralRu(n: number, one: string, few: string, many: string): string {
  const mod100 = Math.abs(n) % 100;
  const mod10 = mod100 % 10;
  if (mod100 > 10 && mod100 < 20) return many;
  if (mod10 === 1) return one;
  if (mod10 >= 2 && mod10 <= 4) return few;
  return many;
}

export function formatObdEventDuration(durationSec: number): string {
  const total = Math.max(1, Math.round(durationSec));
  if (total < 60) {
    return `${total} ${pluralRu(total, 'секунда', 'секунды', 'секунд')}`;
  }
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  const minPart = `${mins} ${pluralRu(mins, 'минута', 'минуты', 'минут')}`;
  if (secs === 0) return minPart;
  return `${minPart} ${secs} ${pluralRu(secs, 'секунда', 'секунды', 'секунд')}`;
}

export function formatObdEventDate(ts: number): string {
  const d = new Date(ts);
  return `${pad2(d.getDate())}.${pad2(d.getMonth() + 1)}.${d.getFullYear()}`;
}

export function formatObdEventTime(ts: number): string {
  const d = new Date(ts);
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

export function normalizeObdEventLog(raw: unknown): ObdEventLogEntry[] {
  if (!Array.isArray(raw)) return [];
  const out: ObdEventLogEntry[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const x = item as Partial<ObdEventLogEntry>;
    if (
      typeof x.id !== 'string' ||
      typeof x.metricKey !== 'string' ||
      !(x.metricKey in OBD_THRESHOLD_TO_PID) ||
      typeof x.startedAt !== 'number' ||
      typeof x.triggerValue !== 'number' ||
      typeof x.peakValue !== 'number'
    ) {
      continue;
    }
    const endedAt = typeof x.endedAt === 'number' && x.endedAt >= x.startedAt ? x.endedAt : x.startedAt;
    const durationSec =
      typeof x.durationSec === 'number' && x.durationSec >= 1
        ? Math.round(x.durationSec)
        : Math.max(1, Math.round((endedAt - x.startedAt) / 1000));
    const severity: 'warn' | 'bad' = x.severity === 'bad' ? 'bad' : 'warn';
    const direction: 'high' | 'low' | 'abs' =
      x.direction === 'low' || x.direction === 'abs' ? x.direction : 'high';
    out.push({
      id: x.id,
      metricKey: x.metricKey as ObdThresholdKey,
      startedAt: x.startedAt,
      endedAt,
      durationSec,
      triggerValue: x.triggerValue,
      peakValue: x.peakValue,
      severity,
      direction,
      eventLabel:
        typeof x.eventLabel === 'string' && x.eventLabel.trim()
          ? x.eventLabel.trim()
          : getObdEventTitle(x.metricKey as ObdThresholdKey, severity, direction),
      active: false,
    });
    if (out.length >= MAX_OBD_EVENT_REPORTS) break;
  }
  return out;
}

export function loadObdEventLog(): ObdEventLogEntry[] {
  try {
    const raw = localStorage.getItem(OBD_EVENT_LOG_KEY);
    if (!raw) return [];
    return normalizeObdEventLog(JSON.parse(raw));
  } catch {
    return [];
  }
}

export function saveObdEventLog(entries: ObdEventLogEntry[]): void {
  try {
    const trimmed = entries.slice(0, MAX_OBD_EVENT_REPORTS).map((e) => ({ ...e, active: false }));
    localStorage.setItem(OBD_EVENT_LOG_KEY, JSON.stringify(trimmed));
  } catch {
    // ignore storage errors
  }
}

export function clearObdEventLog(): void {
  try {
    localStorage.removeItem(OBD_EVENT_LOG_KEY);
  } catch {
    // ignore
  }
}
