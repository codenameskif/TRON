import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Disc,
  Droplets,
  Gauge,
  RefreshCw,
  RotateCcw,
  Settings,
  Sunrise,
  Sunset,
  Thermometer,
  Wind,
  Wrench,
  X,
} from 'lucide-react';
import type { AlertItem, ObdEventLogEntry, Prefs, TripState, WeatherData } from '../types/launcher';
import { fmtDeg, fmtDuration, fmtHour, fmtKm, fmtWind, is12Hour, pad2 } from '../utils/format';
import { evaluateCustomMaintenanceItem } from '../utils/maintenance';
import {
  MAX_OBD_EVENT_REPORTS,
  formatObdEventDate,
  formatObdEventDuration,
  formatObdEventTime,
  formatObdEventValue,
  getObdEventMetricLabel,
} from '../utils/obdEventLog';
import { getCurrencySymbol } from '../utils/storage';
import {
  formatWeatherUpdated,
  getTireInfo,
  getWeatherDayNightInfo,
  getWeatherView,
  getWeatherWarnings,
  weatherCodeToInfo,
} from '../utils/weather';
import { MaintenanceIcon } from './MaintenanceIcon';
import { AlertMessageIcon } from './NotificationTicker';
import { NumericInput } from './NumericInput';
import { SegmentedSwitch } from './SegmentedSwitch';
import { WxIcon } from './WxIcon';

export type ActiveDialogKind = null | 'wx' | 'alerts' | 'oil' | 'svc' | 'tire' | 'trip' | `custom:${string}`;

interface DialogsProps {
  dialog: ActiveDialogKind;
  prefs: Prefs;
  wx: WeatherData | null;
  wxFailed: boolean;
  alerts: AlertItem[];
  obdEventLog?: ObdEventLogEntry[];
  onClearObdEventLog?: () => void;
  trip: TripState;
  fuelPct: number | null;
  onClose: () => void;
  onRefreshWeather: () => void;
  onUpdatePrefs: (updater: (prev: Prefs) => Prefs) => void;
  onResetTrip: () => void;
  onOpenTelemetryDtc: () => void;
  onOpenTpms: () => void;
  onOpenMaintSettings?: () => void;
  onOpenRoadTrip?: () => void;
  onSelectDialog: (d: ActiveDialogKind) => void;
  onToast: (msg: string, opts?: { sev?: 'bad' | 'warn' | 'ok' | 'info' }) => void;
}

export const Dialogs: React.FC<DialogsProps> = ({
  dialog,
  prefs,
  wx,
  wxFailed,
  alerts,
  obdEventLog = [],
  onClearObdEventLog,
  trip,
  fuelPct,
  onClose,
  onRefreshWeather,
  onUpdatePrefs,
  onResetTrip,
  onOpenTelemetryDtc,
  onOpenTpms,
  onOpenMaintSettings,
  onOpenRoadTrip,
  onSelectDialog,
  onToast,
}) => {

  const [confirmDone, setConfirmDone] = useState(false);

  useEffect(() => {
    setConfirmDone(false);
  }, [dialog]);

  if (!dialog) return null;

  const wrap = (
    title: string,
    children: React.ReactNode,
    wide = false,
    compact = false,
    headerExtra?: React.ReactNode,
    subtitle?: string,
    maxWidthClass?: string
  ) => (
    <div
      className="anim-backdrop fixed inset-0 z-50 bg-black/70 grid place-items-center p-3 sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={`anim-modal w-full ${maxWidthClass || (wide ? 'max-w-xl' : 'max-w-lg')} max-h-full overflow-y-auto no-scrollbar rounded-3xl bg-[var(--panel)] border border-[var(--bd)] shadow-2xl ${
          compact ? 'px-4 py-3 sm:px-5 sm:py-3.5 space-y-2.5' : 'p-5 space-y-4'
        }`}
      >
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h4 className={compact ? 'text-base sm:text-lg font-semibold truncate' : 'text-lg font-semibold truncate'}>{title}</h4>
            {subtitle && <p className="text-xs text-[var(--muted)] mt-0.5 truncate">{subtitle}</p>}
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {headerExtra}
            <button
              onClick={onClose}
              aria-label="Закрыть"
              className="grid place-items-center w-11 h-11 rounded-xl bg-[var(--panel2)] hover:opacity-80 shrink-0"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>
        {children}
      </div>
    </div>
  );

  if (dialog === 'wx') {
    const view = wx ? getWeatherView(wx) : null;
    const info = view ? weatherCodeToInfo(view.cur.c, view.cur.day, view.cur.w) : null;
    const warns = view ? getWeatherWarnings(view.cur, view.soon) : [];
    const dayNight = wx ? getWeatherDayNightInfo(wx) : null;

    const fmtCityClock = (ts?: number): string | null => {
      if (!ts || !wx) return null;
      const d = new Date(ts + (wx.off || 0) * 1000);
      const h = d.getUTCHours();
      const m = pad2(d.getUTCMinutes());
      if (is12Hour(prefs.tf)) return `${h % 12 || 12}:${m} ${h < 12 ? 'AM' : 'PM'}`;
      return `${pad2(h)}:${m}`;
    };

    const sunriseText = fmtCityClock(dayNight?.sunriseTs);
    const sunsetText = fmtCityClock(dayNight?.sunsetTs);
    const todayRange = view?.days.find((d) => d.d === view.today) || view?.days[0];
    const weekLo = view && view.days.length > 0 ? Math.min(...view.days.map((d) => d.lo)) : 0;
    const weekHi = view && view.days.length > 0 ? Math.max(...view.days.map((d) => d.hi)) : 1;
    const weekSpan = Math.max(1, weekHi - weekLo);

    const rangeBarGradient = (lo: number, hi: number): string => {
      if (hi <= 0) return 'linear-gradient(90deg, #3b82f6, #60a5fa)';
      if (lo < 0 && hi > 0) return 'linear-gradient(90deg, #38bdf8, #f5b82e)';
      if (hi >= 22) return 'linear-gradient(90deg, #f5b82e, #f97316)';
      return 'linear-gradient(90deg, #38bdf8, #34d399)';
    };

    const headerRefreshBtn = wx ? (
      <button
        onClick={onRefreshWeather}
        aria-label="Обновить прогноз"
        className="h-11 px-3.5 rounded-xl bg-[var(--panel2)] hover:opacity-85 active:scale-[0.98] transition text-[var(--blue)] inline-flex items-center gap-2 text-sm font-medium"
      >
        <RefreshCw className="w-4 h-4" />
        <span className="hidden sm:inline">Обновить</span>
      </button>
    ) : undefined;

    const hasAnyPrecip = view ? view.hours.some((h) => h.p !== undefined && h.p >= 0.1) : false;

    return wrap(
      wx ? `Погода · ${wx.city}` : 'Погода',
      <>
        {!wx || !view || !info ? (
          <div className="py-8 text-center space-y-3">
            <p className="text-sm text-[var(--muted)]">Прогноз ещё не загружен или нет сети.</p>
            <button
              onClick={onRefreshWeather}
              className="min-h-[44px] px-5 py-2.5 rounded-xl bg-[var(--blue)] text-[var(--onb)] text-sm font-medium inline-flex items-center gap-2"
            >
              <RefreshCw className="w-4 h-4" /> Загрузить прогноз
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-[1.02fr_1.14fr] gap-2.5 sm:gap-3 items-stretch">
            <div className="flex flex-col gap-2.5 sm:gap-3 min-w-0">
              <div className="rounded-2xl bg-[var(--panel2)] p-3.5 sm:p-4 flex flex-col justify-between gap-3">
                <div className="flex items-center gap-3.5 min-w-0">
                  <WxIcon kind={info[0]} strokeWidth={1.65} className="w-12 h-12 sm:w-14 sm:h-14 shrink-0" />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline gap-2.5 flex-wrap">
                      <span className="text-3xl sm:text-4xl font-bold tabular-nums leading-none tracking-tight">
                        {fmtDeg(view.cur.t, prefs.wu, true)}
                      </span>
                      <span className="text-sm sm:text-base font-medium text-[var(--text)] truncate">{info[1]}</span>
                    </div>
                    <div className="text-xs sm:text-sm text-[var(--muted)] mt-1 tabular-nums flex flex-wrap items-center gap-x-2 gap-y-0.5">
                      <span>Ощущается {fmtDeg(view.cur.fl, prefs.wu, true)}</span>
                      {todayRange && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>
                            От {fmtDeg(todayRange.lo, prefs.wu)} до {fmtDeg(todayRange.hi, prefs.wu)}
                          </span>
                        </>
                      )}
                    </div>
                  </div>
                </div>

                <div className={`grid ${sunriseText && sunsetText ? 'grid-cols-3' : 'grid-cols-2'} gap-2.5 pt-2.5 border-t border-[var(--bd)]/65`}>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1 text-xs text-[var(--muted)]">
                      <Wind className="w-3.5 h-3.5 text-[#7dd3fc] shrink-0" />
                      <span>Ветер</span>
                    </div>
                    <div className="text-xs sm:text-sm font-semibold tabular-nums mt-0.5 truncate">{fmtWind(view.cur.w)}</div>
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1 text-xs text-[var(--muted)]">
                      <Droplets className="w-3.5 h-3.5 text-[#60a5fa] shrink-0" />
                      <span>Влажность</span>
                    </div>
                    <div className="text-xs sm:text-sm font-semibold tabular-nums mt-0.5">{view.cur.h}%</div>
                  </div>
                  {sunriseText && sunsetText && (
                    <div className="min-w-0">
                      <div className="flex items-center gap-1 text-xs text-[var(--muted)]">
                        {dayNight?.isDay ? (
                          <Sunset className="w-3.5 h-3.5 text-[#f5b82e] shrink-0" />
                        ) : (
                          <Sunrise className="w-3.5 h-3.5 text-[#f5b82e] shrink-0" />
                        )}
                        <span className="truncate">Восход / Закат</span>
                      </div>
                      <div className="text-xs sm:text-sm font-semibold tabular-nums mt-0.5 truncate">
                        {sunriseText} · {sunsetText}
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {warns.length > 0 && (
                <div className={`grid grid-cols-1 ${warns.length > 1 ? 'md:grid-cols-2' : ''} gap-1.5`}>
                  {warns.map((w, idx) => (
                    <div
                      key={idx}
                      className={`px-3 py-2 rounded-xl text-xs flex items-start gap-2 ${
                        w.sev === 'bad' ? 'bg-[var(--bad)]/15 text-[var(--bad)]' : 'bg-[var(--warn)]/15 text-[var(--warn)]'
                      }`}
                    >
                      <AlertMessageIcon ic={w.ic} className="w-4 h-4 shrink-0 mt-0.5" />
                      <div className="min-w-0 leading-snug">
                        <b className="mr-1">{w.t}</b>
                        <span className="opacity-90">{w.s}</span>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              <div className="rounded-2xl bg-[var(--panel2)] p-3.5 flex-1 flex flex-col justify-between">
                <div className="flex items-center justify-between gap-2 mb-2">
                  <h5 className="text-sm font-semibold text-[var(--text)]">По часам</h5>
                  <span className="text-xs text-[var(--muted)] tabular-nums">Ближайшие {view.hours.length} ч</span>
                </div>
                <div className="grid grid-cols-7 gap-1">
                  {view.hours.map((h, idx) => {
                    const hi = weatherCodeToInfo(h.c, h.day, h.w);
                    const hasPrecip = h.p !== undefined && h.p >= 0.1;
                    return (
                      <div
                        key={h.ts}
                        className={`py-2 px-0.5 rounded-xl flex flex-col items-center gap-1 ${
                          idx === 0 ? 'bg-[var(--panel)]/80' : ''
                        }`}
                      >
                        <span className="text-[11px] sm:text-xs text-[var(--muted)] tabular-nums leading-none">
                          {fmtHour(h.h, prefs.tf)}
                        </span>
                        <WxIcon kind={hi[0]} className="w-5 h-5 sm:w-6 sm:h-6 my-0.5" />
                        <b className="text-xs sm:text-sm tabular-nums leading-none">{fmtDeg(h.t, prefs.wu)}</b>
                        {hasAnyPrecip && (
                          <span className="text-[11px] leading-none tabular-nums text-[#60a5fa] min-h-[12px]">
                            {hasPrecip ? `${h.p!.toFixed(1).replace('.', ',')}` : ''}
                          </span>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="rounded-2xl bg-[var(--panel2)] p-3.5 sm:p-4 flex flex-col min-w-0">
              <div className="flex items-center justify-between gap-2 mb-1.5">
                <h5 className="text-sm font-semibold text-[var(--text)]">Прогноз на 5 дней</h5>
                <span className="text-xs text-[var(--muted)]">Мин · Макс</span>
              </div>
              <div className="divide-y divide-[var(--bd)]/55 flex-1 flex flex-col justify-between">
                {view.days.map((d) => {
                  const di = weatherCodeToInfo(d.c, true);
                  const dt = new Date(d.d + 'T12:00:00');
                  const isToday = d.d === view.today;
                  const dayLabel = isToday
                    ? 'Сегодня'
                    : dt.toLocaleDateString('ru-RU', { weekday: 'short', day: 'numeric', month: 'short' });
                  const leftPct = ((d.lo - weekLo) / weekSpan) * 100;
                  const widthPct = Math.max(10, ((d.hi - d.lo) / weekSpan) * 100);

                  return (
                    <div
                      key={d.d}
                      className="grid grid-cols-[84px_24px_minmax(0,1fr)_auto_auto] md:grid-cols-[88px_28px_minmax(0,1fr)_minmax(32px,auto)_64px_minmax(32px,auto)] items-center gap-2 md:gap-2.5 py-2 first:pt-1.5 last:pb-0.5"
                    >
                      <span className={`text-xs sm:text-sm capitalize truncate ${isToday ? 'font-semibold text-[var(--text)]' : 'text-[var(--text)]'}`}>
                        {dayLabel}
                      </span>
                      <WxIcon kind={di[0]} className="w-6 h-6 justify-self-center" />
                      <span className="text-xs sm:text-sm text-[var(--muted)] truncate min-w-0">{di[1]}</span>
                      <span className="text-xs sm:text-sm text-[var(--muted)] tabular-nums text-right">{fmtDeg(d.lo, prefs.wu)}</span>
                      <div className="hidden md:block h-2 rounded-full bg-[var(--track)] relative overflow-hidden" aria-hidden="true">
                        <div
                          className="absolute inset-y-0 rounded-full"
                          style={{
                            left: `${leftPct}%`,
                            width: `${Math.min(100 - leftPct, widthPct)}%`,
                            background: rangeBarGradient(d.lo, d.hi),
                          }}
                        />
                      </div>
                      <span className="text-xs sm:text-sm font-semibold text-[var(--text)] tabular-nums text-right">
                        {fmtDeg(d.hi, prefs.wu)}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}
      </>,
      true,
      true,
      headerRefreshBtn,
      wx ? formatWeatherUpdated(wx, wxFailed) : undefined,
      'max-w-4xl lg:max-w-[940px]'
    );
  }

  if (dialog === 'alerts') {
    return wrap(
      'Уведомления и журнал событий',
      <div className="space-y-4">
        {alerts.length === 0 ? (
          <div className="p-4 rounded-2xl bg-[var(--ok)]/12 flex items-center gap-3 text-sm">
            <CheckCircle2 className="w-5 h-5 text-[var(--ok)] shrink-0" />
            Предупреждений по дороге, обслуживанию и ЭБУ сейчас нет.
          </div>
        ) : (
          <div className="space-y-2">
            {alerts.map((a, idx) => (
              <button
                key={idx}
                onClick={() => {
                  if (a.src === 'wx') onSelectDialog('wx');
                  else if (a.src === 'tr') onSelectDialog('tire');
                  else if (a.src === 'sv') {
                    if (a.k === 'svc') onSelectDialog('svc');
                    else if (a.k && a.k.startsWith('custom:')) onSelectDialog(a.k as ActiveDialogKind);
                    else onSelectDialog('oil');
                  } else if (a.src === 'obd') {
                    onClose();
                    if (a.k === 'tpms') onOpenTpms();
                    else onOpenTelemetryDtc();
                  }
                }}
                className="w-full min-h-[52px] p-3.5 rounded-2xl bg-[var(--panel2)] hover:opacity-90 flex items-start gap-3 text-left"
              >
                <span className={a.sev === 'bad' ? 'text-[var(--bad)]' : 'text-[var(--warn)]'}>
                  <AlertMessageIcon ic={a.ic} className="w-5 h-5" />
                </span>
                <div className="min-w-0 flex-1">
                  <b className="block text-sm font-semibold">{a.t}</b>
                  <span className="text-xs text-[var(--muted)]">{a.s}</span>
                </div>
              </button>
            ))}
          </div>
        )}

        {obdEventLog.length > 0 && (
          <div className="space-y-2 pt-1">
            <div className="flex items-center justify-between gap-2 px-1">
              <span className="text-xs uppercase tracking-wider font-semibold text-[var(--muted)]">
                Журнал событий ({obdEventLog.length} / {MAX_OBD_EVENT_REPORTS})
              </span>
              {onClearObdEventLog && (
                <button
                  type="button"
                  onClick={onClearObdEventLog}
                  className="min-h-[44px] px-2.5 text-xs font-medium text-[var(--blue)] hover:underline"
                >
                  Очистить
                </button>
              )}
            </div>
            <div className="space-y-2">
              {obdEventLog.slice(0, MAX_OBD_EVENT_REPORTS).map((entry) => {
                const peakLabel =
                  entry.direction === 'low' ? 'Минимальное значение' : 'Максимальное значение';
                return (
                  <div
                    key={entry.id}
                    className="p-3.5 rounded-2xl bg-[var(--panel2)] border border-[var(--bd)] space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span
                          className={`w-2 h-2 rounded-full shrink-0 ${
                            entry.severity === 'bad' ? 'bg-[var(--bad)]' : 'bg-[var(--warn)]'
                          }`}
                        />
                        <b className="text-xs sm:text-sm font-semibold tabular-nums">
                          {formatObdEventDate(entry.startedAt)}
                        </b>
                        <span className="text-xs tabular-nums text-[var(--muted)]">
                          {formatObdEventTime(entry.startedAt)}
                        </span>
                      </div>
                      {entry.active && (
                        <span className="px-2 py-0.5 rounded-md bg-[var(--bad)]/15 text-[var(--bad)] text-xs font-medium">
                          Идёт сейчас
                        </span>
                      )}
                    </div>
                    <ul className="space-y-0.5 text-xs text-[var(--text)]/90">
                      <li>
                        <span className="text-[var(--muted)]">- {getObdEventMetricLabel(entry.metricKey)}:</span>{' '}
                        <span className="font-medium tabular-nums">
                          {formatObdEventValue(entry.metricKey, entry.triggerValue, prefs.wu)}.
                        </span>
                      </li>
                      <li>
                        <span className="text-[var(--muted)]">- Продолжительность:</span>{' '}
                        <span className="font-medium tabular-nums">
                          {formatObdEventDuration(entry.durationSec)}.
                        </span>
                      </li>
                      <li>
                        <span className="text-[var(--muted)]">- {peakLabel}:</span>{' '}
                        <span
                          className={`font-semibold tabular-nums ${
                            entry.severity === 'bad' ? 'text-[var(--bad)]' : 'text-[var(--warn)]'
                          }`}
                        >
                          {formatObdEventValue(entry.metricKey, entry.peakValue, prefs.wu)}.
                        </span>
                      </li>
                      <li>
                        <span className="text-[var(--muted)]">- Событие:</span>{' '}
                        <span className="font-medium">{entry.eventLabel}.</span>
                      </li>
                    </ul>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    );
  }

  if (dialog === 'oil' || dialog === 'svc') {
    const isOil = dialog === 'oil';
    const lastKm = isOil ? prefs.m.oilAt : prefs.m.toAt;
    const interval = isOil ? prefs.m.oi : prefs.m.si;
    const left = Math.max(0, Math.round(lastKm + interval - prefs.m.odo));
    return wrap(
      isOil ? 'Замена масла' : 'Плановое ТО',
      <div className="space-y-4">
        <div className="p-4 rounded-2xl bg-[var(--panel2)] flex items-center justify-between">
          <div>
            <span className="text-xs text-[var(--muted)]">Осталось до замены</span>
            <b className="block text-2xl font-bold tabular-nums">{left ? fmtKm(left) : 'Пора на сервис'}</b>
          </div>
          <span className="text-xs text-[var(--muted)] tabular-nums">Пробег: {fmtKm(prefs.m.odo)}</span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          <button
            onClick={() => {
              if (!confirmDone) {
                setConfirmDone(true);
                return;
              }
              onUpdatePrefs((p) => ({
                ...p,
                m: {
                  ...p.m,
                  [isOil ? 'oilAt' : 'toAt']: Math.round(p.m.odo),
                  history: [
                    {
                      id: `${Date.now()}`,
                      date: Date.now(),
                      odo: Math.round(p.m.odo),
                      title: isOil ? 'Замена масла' : 'Плановое ТО',
                      note: `Интервал ${interval} км`,
                    },
                    ...p.m.history,
                  ],
                },
              }));
              onToast(isOil ? 'Замена масла отмечена' : 'Плановое ТО отмечено', { sev: 'ok' });
              onClose();
            }}
            className={`min-h-[46px] py-3 px-4 rounded-xl text-sm font-semibold transition-colors ${
              confirmDone ? 'bg-[var(--ok)] text-[#0a1a0e]' : 'bg-[var(--blue)] text-[var(--onb)]'
            }`}
          >
            {confirmDone ? 'Подтвердить выполнение?' : 'Отметить выполненным'}
          </button>
          <button
            onClick={() => {
              const curAt = isOil ? prefs.m.oilAt : prefs.m.toAt;
              const maxAt = Math.round(prefs.m.odo - interval + 2000);
              if (curAt >= maxAt) {
                onToast(`Отложено максимально (осталось ${fmtKm(Math.round(curAt + interval - prefs.m.odo))})`, {
                  sev: 'warn',
                });
                return;
              }
              const nextAt = Math.min(curAt + 500, maxAt);
              const nextLeft = Math.max(0, Math.round(nextAt + interval - prefs.m.odo));
              onUpdatePrefs((p) => ({
                ...p,
                m: { ...p.m, [isOil ? 'oilAt' : 'toAt']: nextAt },
              }));
              onToast(`Отложено (до замены ${fmtKm(nextLeft)})`, { sev: 'info' });
            }}
            className="min-h-[46px] py-3 px-4 rounded-xl bg-[var(--panel2)] text-sm font-medium"
          >
            Отложить на 500 км
          </button>
        </div>

        <div className="p-3.5 rounded-2xl bg-[var(--panel2)] space-y-1.5">
          <label className="text-xs text-[var(--muted)] block">Отметка пробега последней замены (км)</label>
          <NumericInput
            value={Math.round(lastKm)}
            min={0}
            max={2000000}
            fallback={0}
            ariaLabel="Отметка пробега последней замены (км)"
            onCommit={(val) =>
              onUpdatePrefs((p) => ({
                ...p,
                m: { ...p.m, [isOil ? 'oilAt' : 'toAt']: val },
              }))
            }
            className="w-full px-3 py-2 rounded-xl bg-[var(--field)] border border-[var(--bd)] text-sm font-bold tabular-nums"
          />
        </div>
      </div>
    );
  }

  if (dialog === 'tire') {
    const info = getTireInfo(prefs.m, wx, prefs.wu);
    return wrap(
      'Сезонная замена шин',
      <div className="space-y-4">
        <div className="p-4 rounded-2xl bg-[var(--panel2)] space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <b className="text-base block">Сейчас: {info.label} резина</b>
            <span className="text-xs font-medium text-[var(--muted)] tabular-nums shrink-0">
              {info.dueText} · до {info.nextDateText}
            </span>
          </div>
          <span className="text-xs text-[var(--muted)] block">{info.meta}</span>
          <span className="text-xs text-[var(--muted)] block">{info.ruleLabel}</span>
          <p
            className={`text-sm pt-1 ${
              info.lvl === 'bad' ? 'text-[var(--bad)]' : info.lvl === 'warn' ? 'text-[var(--warn)]' : 'text-[var(--ok)]'
            }`}
          >
            {info.hint}
          </p>
        </div>

        <SegmentedSwitch
          ariaLabel="Сезонная резина"
          fullWidth
          value={prefs.m.tire}
          onChange={(val) => {
            const lbl = val === 1 ? 'зимняя резина' : 'летняя резина';
            onUpdatePrefs((p) => ({
              ...p,
              m: { ...p.m, tire: val as 0 | 1, tireAt: Math.round(p.m.odo), tireTs: Date.now() },
            }));
            onToast(`Выбрана: ${lbl}`, { sev: 'ok' });
          }}
          options={[
            { value: 1, label: 'Зимняя резина' },
            { value: 0, label: 'Летняя резина' },
          ]}
        />

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => {
              onClose();
              onOpenTpms();
            }}
            className="w-full py-3 px-4 rounded-xl bg-[var(--panel2)] border border-[var(--bd)] hover:border-[var(--blue)] text-sm font-medium flex items-center justify-center gap-2 transition-colors"
          >
            <Disc className="w-4 h-4 text-[var(--blue)]" />
            Давление (TPMS)
          </button>
          {onOpenMaintSettings && (
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenMaintSettings();
              }}
              className="w-full py-3 px-4 rounded-xl bg-[var(--panel2)] border border-[var(--bd)] hover:border-[var(--blue)] text-sm font-medium flex items-center justify-center gap-2 transition-colors"
            >
              <Settings className="w-4 h-4 text-[var(--blue)]" />
              Закон / даты шин
            </button>
          )}
        </div>
      </div>
    );
  }

  if (dialog.startsWith('custom:')) {
    const itemId = dialog.slice(7);
    const item = (prefs.m.customItems || []).find((x) => x.id === itemId);
    if (!item) {
      return wrap(
        'Обслуживание',
        <div className="space-y-4">
          <p className="text-sm text-[var(--muted)]">Пункт обслуживания не найден или был удалён.</p>
          {onOpenMaintSettings && (
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenMaintSettings();
              }}
              className="w-full py-3 rounded-xl bg-[var(--blue)] text-[var(--onb)] text-sm font-semibold"
            >
              Открыть раздел «Обслуживание»
            </button>
          )}
        </div>
      );
    }

    const ev = evaluateCustomMaintenanceItem(item, prefs.m.odo);
    const color = ev.sev === 'bad' ? 'var(--bad)' : ev.sev === 'warn' ? 'var(--warn)' : 'var(--blue)';

    return wrap(
      item.title,
      <div className="space-y-4">
        <div className="p-4 rounded-2xl bg-[var(--panel2)] flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-11 h-11 rounded-2xl bg-[var(--field)] grid place-items-center shrink-0">
              <MaintenanceIcon icon={item.icon} className="w-5 h-5" style={{ color }} />
            </div>
            <div className="min-w-0">
              <span className="text-xs text-[var(--muted)] block truncate">{ev.subtitle}</span>
              <b className="block text-2xl font-bold tabular-nums" style={{ color: ev.sev === 'bad' ? 'var(--bad)' : undefined }}>
                {ev.dueText}
              </b>
            </div>
          </div>
          <span className="text-xs text-[var(--muted)] tabular-nums shrink-0">
            Пробег: {fmtKm(prefs.m.odo)}
          </span>
        </div>

        {(item.mode === 'time' || item.mode === 'both') && (
          <div className="p-3.5 rounded-2xl bg-[var(--panel2)] flex items-center justify-between text-xs text-[var(--muted)]">
            <span>Последнее выполнение</span>
            <b className="text-[var(--text)] tabular-nums">
              {item.lastDateTs ? new Date(item.lastDateTs).toLocaleDateString('ru-RU') : 'Не задана'}
              {item.mode === 'both' && item.lastOdo !== undefined ? ` · ${fmtKm(item.lastOdo)}` : ''}
            </b>
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => {
              if (!confirmDone) {
                setConfirmDone(true);
                return;
              }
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
              onToast(`${item.title}: выполнено`, { sev: 'ok' });
              onClose();
            }}
            className={`min-h-[46px] py-3 px-4 rounded-xl text-sm font-semibold transition-colors ${
              confirmDone ? 'bg-[var(--ok)] text-[#0a1a0e]' : 'bg-[var(--blue)] text-[var(--onb)]'
            }`}
          >
            {confirmDone ? 'Подтвердить выполнение?' : 'Отметить выполненным'}
          </button>

          {onOpenMaintSettings && (
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenMaintSettings();
              }}
              className="min-h-[46px] py-3 px-4 rounded-xl bg-[var(--panel2)] border border-[var(--bd)] hover:border-[var(--blue)] text-sm font-medium flex items-center justify-center gap-2 transition-colors"
            >
              <Settings className="w-4 h-4 text-[var(--blue)]" />
              Настроить в ТО
            </button>
          )}
        </div>
      </div>
    );
  }

  // 'trip' dialog
  const avgSpd = trip.durationSec > 10 ? trip.distanceKm / (trip.durationSec / 3600) : 0;
  const avgCons = trip.distanceKm > 0.3 && trip.fuelUsedL > 0 ? (trip.fuelUsedL / trip.distanceKm) * 100 : null;
  const clampedFuelPct = fuelPct !== null ? Math.max(0, Math.min(100, fuelPct)) : null;
  const estFuelLeft = clampedFuelPct !== null ? (prefs.tankLiters * clampedFuelPct) / 100 : null;
  const rangeKm = estFuelLeft !== null ? Math.round((estFuelLeft / Math.max(4, avgCons ?? 8.5)) * 100) : null;
  const tripCost = prefs.fuelPrice > 0 ? trip.fuelUsedL * prefs.fuelPrice : 0;
  const curSym = getCurrencySymbol(prefs.currency);

  return wrap(
    'Бортовой компьютер',
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-2.5">
        <div className="p-3.5 rounded-2xl bg-[var(--panel2)]">
          <span className="text-xs text-[var(--muted)]">Дистанция</span>
          <b className="block text-2xl font-bold tabular-nums">{trip.distanceKm.toFixed(2)} км</b>
        </div>
        <div className="p-3.5 rounded-2xl bg-[var(--panel2)]">
          <span className="text-xs text-[var(--muted)]">Время · простой</span>
          <b className="block text-2xl font-bold tabular-nums">{fmtDuration(trip.durationSec)}</b>
          <small className="text-xs text-[var(--muted)] tabular-nums">простой {fmtDuration(trip.idleSec)}</small>
        </div>
        <div className="p-3.5 rounded-2xl bg-[var(--panel2)]">
          <span className="text-xs text-[var(--muted)]">Скорость (ср. / макс.)</span>
          <b className="block text-xl font-bold tabular-nums">
            {Math.round(avgSpd)} / {Math.round(trip.maxSpeed)} км/ч
          </b>
        </div>
        <div className="p-3.5 rounded-2xl bg-[var(--panel2)]">
          <div className="flex items-center justify-between gap-1">
            <span className="text-xs text-[var(--muted)]">Средний расход</span>
            {prefs.fuelPrice > 0 && (
              <span className="text-xs text-[var(--muted)] tabular-nums">{prefs.fuelPrice} {curSym}/л</span>
            )}
          </div>
          <b className="block text-xl font-bold tabular-nums">{avgCons !== null ? `${avgCons.toFixed(1)} л/100` : '—'}</b>
          <small className="text-xs text-[var(--muted)] tabular-nums">
            {trip.fuelUsedL.toFixed(2)} л{tripCost > 0 ? ` · ~${Math.round(tripCost).toLocaleString('ru-RU')} ${curSym}` : ''}
          </small>
        </div>
      </div>

      <div className="p-3.5 rounded-2xl bg-[var(--panel2)] flex items-center justify-between gap-2">
        <span className="flex items-center gap-2 text-sm text-[var(--muted)]">
          <Gauge className="w-4 h-4 text-[var(--blue)] shrink-0" />
          Осталось ({clampedFuelPct !== null ? `${Math.round(clampedFuelPct)}% · ${estFuelLeft!.toFixed(1)} л` : `бак ${prefs.tankLiters} л`})
        </span>
        <b className="text-lg font-bold tabular-nums shrink-0">{rangeKm !== null ? `~${rangeKm} км` : '— км'}</b>
      </div>

      <div className={`grid gap-2 ${onOpenRoadTrip ? 'grid-cols-1 sm:grid-cols-2' : 'grid-cols-1'}`}>
        {onOpenRoadTrip && (
          <button
            type="button"
            onClick={() => {
              onClose();
              onOpenRoadTrip();
            }}
            className="w-full min-h-[46px] py-3 px-4 rounded-xl bg-[var(--blue)] text-[var(--onb)] text-sm font-semibold flex items-center justify-center gap-2 hover:opacity-90"
          >
            В дальнюю дорогу
          </button>
        )}
        <button
          onClick={() => {
            onResetTrip();
            onToast('Счётчик поездки сброшен', { sev: 'ok' });
          }}
          className="w-full min-h-[46px] py-3 px-4 rounded-xl bg-[var(--panel2)] text-sm font-medium flex items-center justify-center gap-2 hover:text-[var(--bad)]"
        >
          <RotateCcw className="w-4 h-4" /> Сбросить текущую поездку
        </button>
      </div>
    </div>
  );
};
