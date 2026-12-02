import type { TempUnit, TimeFormatMode } from '../types/launcher';

export const pad2 = (n: number): string => String(n).padStart(2, '0');

export function is12Hour(tf: TimeFormatMode): boolean {
  if (tf === '12') return true;
  if (tf === '24') return false;
  try {
    const hc = new Intl.DateTimeFormat(undefined, { hour: 'numeric' }).resolvedOptions().hourCycle || '';
    return /h1[12]/.test(hc);
  } catch {
    return false;
  }
}

export function fmtTime(d: Date, tf: TimeFormatMode, withSeconds = false): string {
  const h = d.getHours();
  const m = pad2(d.getMinutes()) + (withSeconds ? ':' + pad2(d.getSeconds()) : '');
  if (is12Hour(tf)) {
    return `${h % 12 || 12}:${m} ${h < 12 ? 'AM' : 'PM'}`;
  }
  return `${pad2(h)}:${m}`;
}

export function fmtHour(h: number, tf: TimeFormatMode): string {
  if (is12Hour(tf)) return `${h % 12 || 12} ${h < 12 ? 'AM' : 'PM'}`;
  return `${pad2(h)}:00`;
}

export function convTemp(celsius: number, unit: TempUnit): number {
  return unit === 'f' ? (celsius * 9) / 5 + 32 : celsius;
}

export function tempUnitLabel(unit: TempUnit): string {
  return unit === 'f' ? '°F' : '°C';
}

export function fmtDeg(celsius: number, unit: TempUnit, includeUnit = false): string {
  const val = Math.round(convTemp(celsius, unit));
  const prefix = val < 0 ? '−' : '';
  return `${prefix}${Math.abs(val)}${includeUnit ? tempUnitLabel(unit) : '°'}`;
}

export function fmtKm(km: number): string {
  return `${Math.round(km).toLocaleString('ru-RU')} км`;
}

export function fmtDuration(totalSec: number): string {
  const s = Math.max(0, Math.floor(totalSec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  if (h > 0) return `${h}:${pad2(m)}:${pad2(sec)}`;
  return `${pad2(m)}:${pad2(sec)}`;
}

export function fmtTrackTime(sec: number): string {
  const s = Math.max(0, Math.round(sec || 0));
  return `${pad2(Math.floor(s / 60))}:${pad2(s % 60)}`;
}

export function fmtWind(ms: number): string {
  return `${String(Math.round(ms * 10) / 10).replace('.', ',')} м/с`;
}

export function getGreeting(name: string, now: Date = new Date()): string {
  const h = now.getHours();
  const base = h < 5 ? 'Доброй ночи' : h < 12 ? 'Доброе утро' : h < 18 ? 'Добрый день' : 'Добрый вечер';
  const trimmed = name.trim();
  return trimmed ? `${base}, ${trimmed}` : base;
}

export function getGreetingIconKey(now: Date = new Date()): string {
  const h = now.getHours();
  if (h < 5) return 'greeting-night';
  if (h < 12) return 'greeting-morning';
  if (h < 18) return 'greeting-day';
  return 'greeting-evening';
}

export function hexLuminance(hex: string): number {
  const clean = hex.replace('#', '');
  const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean;
  const n = parseInt(full, 16);
  const toLin = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  const r = toLin((n >> 16) & 255);
  const g = toLin((n >> 8) & 255);
  const b = toLin(n & 255);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

