import React from 'react';
import {
  CheckCircle2,
  Disc,
  Droplets,
  Gauge,
  RefreshCw,
  RotateCcw,
  Settings,
  Thermometer,
  Wind,
  Wrench,
  X,
} from 'lucide-react';
import type { AlertItem, ObdEventLogEntry, Prefs, TripState, WeatherData } from '../types/launcher';
import { fmtDeg, fmtDuration, fmtHour, fmtKm, fmtWind } from '../utils/format';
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
import { formatWeatherUpdated, getTireInfo, getWeatherView, getWeatherWarnings, weatherCodeToInfo } from '../utils/weather';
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

  if (!dialog) return null;

  const wrap = (title: string, children: React.ReactNode, wide = false, compact = false) => (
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
        className={`anim-modal w-full ${wide ? 'max-w-xl' : 'max-w-lg'} max-h-full overflow-y-auto no-scrollbar rounded-3xl bg-[var(--panel)] border border-[var(--bd)] shadow-2xl ${
          compact ? 'px-5 py-4 space-y-2.5' : 'p-5 space-y-4'
        }`}
      >
        <div className="flex items-center justify-between gap-3">
          <h4 className={compact ? 'text-base sm:text-lg font-semibold' : 'text-lg font-semibold'}>{title}</h4>
          <button
            onClick={onClose}
            aria-label="Закрыть"
            className={`grid place-items-center rounded-xl bg-[var(--panel2)] hover:opacity-80 ${
              compact ? 'w-8 h-8' : 'w-9 h-9'
            }`}
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );

  if (dialog === 'wx') {
    const view = wx ? getWeatherView(wx) : null;
    const info = view ? weatherCodeToInfo(view.cur.c, view.cur.day, view.cur.w) : null;
    const warns = view ? getWeatherWarnings(view.cur, view.soon) : [];
    return wrap(
      wx ? `Погода · ${wx.city}` : 'Погода',
      <>
        {!wx || !view || !info ? (
          <div className="py-6 text-center space-y-3">
            <p className="text-sm text-[var(--muted)]">Прогноз ещё не загружен или нет сети.</p>
            <button
              onClick={onRefreshWeather}
              className="px-4 py-2.5 rounded-xl bg-[var(--blue)] text-[var(--onb)] text-sm font-medium inline-flex items-center gap-2"
            >
              <RefreshCw className="w-4 h-4" /> Загрузить прогноз
            </button>
          </div>
        ) : (
          <>
            <div className="flex items-center justify-between gap-3 px-4 py-2.5 rounded-2xl bg-[var(--panel2)]">
              <div className="flex items-center gap-3 min-w-0">
                <WxIcon kind={info[0]} strokeWidth={1.75} className="w-10 h-10 shrink-0" />
                <div className="min-w-0">
                  <div className="text-3xl font-bold tabular-nums leading-none">{fmtDeg(view.cur.t, prefs.wu, true)}</div>
                  <div className="text-xs sm:text-sm text-[var(--muted)] mt-0.5 truncate">{info[1]}</div>
                </div>
              </div>
              <div className="text-right text-xs text-[var(--muted)] leading-snug space-y-0.5 tabular-nums shrink-0">
                <div className="flex items-center justify-end gap-1.5">
                  <Thermometer className="w-3.5 h-3.5 text-[#f5b82e]" />
                  <span>Ощущается: {fmtDeg(view.cur.fl, prefs.wu, true)}</span>
                </div>
                <div className="flex items-center justify-end gap-1.5">
                  <Wind className="w-3.5 h-3.5 text-[#7dd3fc]" />
                  <span>Ветер: {fmtWind(view.cur.w)}</span>
                </div>
                <div className="flex items-center justify-end gap-1.5">
                  <Droplets className="w-3.5 h-3.5 text-[#60a5fa]" />
                  <span>Влажность: {view.cur.h}%</span>
                </div>
              </div>
            </div>

            {warns.length > 0 && (
              <div className="space-y-1">
                {warns.map((w, idx) => (
                  <div
                    key={idx}
                    className={`px-3 py-1.5 rounded-xl text-xs flex items-center gap-2 ${
                      w.sev === 'bad' ? 'bg-[#ff5a5f]/15 text-[#ff8286]' : 'bg-[#f5b82e]/15 text-[#ffd266]'
                    }`}
                  >
                    <AlertMessageIcon ic={w.ic} className="w-4 h-4 shrink-0" />
                    <div className="min-w-0 truncate">
                      <b className="mr-1.5">{w.t}</b>
                      <span className="opacity-90">{w.s}</span>
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div>
              <h5 className="text-[0.6875rem] uppercase tracking-wider text-[var(--muted)] mb-1.5">По часам</h5>
              <div className="grid grid-cols-7 gap-1.5">
                {view.hours.map((h) => {
                  const hi = weatherCodeToInfo(h.c, h.day);
                  return (
                    <div key={h.ts} className="py-1.5 px-1 rounded-xl bg-[var(--panel2)] flex flex-col items-center gap-0.5">
                      <span className="text-[0.6875rem] text-[var(--muted)] tabular-nums leading-tight">{fmtHour(h.h, prefs.tf)}</span>
                      <WxIcon kind={hi[0]} className="w-4 h-4 my-0.5" />
                      <b className="text-xs tabular-nums leading-tight">{fmtDeg(h.t, prefs.wu)}</b>
                    </div>
                  );
                })}
              </div>
            </div>

            <div>
              <h5 className="text-[0.6875rem] uppercase tracking-wider text-[var(--muted)] mb-1.5">Ближайшие дни</h5>
              <div className="space-y-1">
                {view.days.map((d) => {
                  const di = weatherCodeToInfo(d.c, true);
                  const dt = new Date(d.d + 'T12:00:00');
                  return (
                    <div key={d.d} className="flex items-center justify-between px-3 py-1.5 rounded-xl bg-[var(--panel2)] text-xs sm:text-sm">
                      <span className="capitalize w-32 truncate">
                        {dt.toLocaleDateString('ru-RU', { weekday: 'short', day: 'numeric', month: 'short' })}
                      </span>
                      <WxIcon kind={di[0]} className="w-4 h-4 shrink-0" />
                      <span className="tabular-nums w-20 text-right">
                        <span className="text-[var(--muted)] mr-2">{fmtDeg(d.lo, prefs.wu)}</span>
                        <b>{fmtDeg(d.hi, prefs.wu)}</b>
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="flex items-center justify-between text-xs text-[var(--muted)] pt-0.5">
              <span>{formatWeatherUpdated(wx, wxFailed)}</span>
              <button onClick={onRefreshWeather} className="text-[var(--blue)] flex items-center gap-1 font-medium py-0.5">
                <RefreshCw className="w-3.5 h-3.5" /> Обновить
              </button>
            </div>
          </>
        )}
      </>,
      true,
      true
    );
  }

  if (dialog === 'alerts') {
    return wrap(
      'Уведомления и журнал событий',
      <div className="space-y-4">
        {alerts.length === 0 ? (
          <div className="p-4 rounded-2xl bg-[#35d66b]/10 flex items-center gap-3 text-sm">
            <CheckCircle2 className="w-5 h-5 text-[#35d66b] shrink-0" />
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
                className="w-full p-3.5 rounded-2xl bg-[var(--panel2)] hover:opacity-90 flex items-start gap-3 text-left"
              >
                <span className={a.sev === 'bad' ? 'text-[#ff5a5f]' : 'text-[#f5b82e]'}>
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
              <span className="text-[0.7rem] uppercase tracking-wider font-semibold text-[var(--muted)]">
                Журнал событий ({obdEventLog.length} / {MAX_OBD_EVENT_REPORTS})
              </span>
              {onClearObdEventLog && (
                <button
                  type="button"
                  onClick={onClearObdEventLog}
                  className="text-xs font-medium text-[var(--blue)] hover:underline"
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
                            entry.severity === 'bad' ? 'bg-[#ff5a5f]' : 'bg-[#f5b82e]'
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
                        <span className="px-2 py-0.5 rounded-md bg-[#ff5a5f]/15 text-[#ff5a5f] text-[0.6875rem] font-medium">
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
                            entry.severity === 'bad' ? 'text-[#ff5a5f]' : 'text-[#f5b82e]'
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

        <div className="grid grid-cols-2 gap-2">
          <button
            onClick={() => {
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
            className="py-3 px-4 rounded-xl bg-[var(--blue)] text-[var(--onb)] text-sm font-semibold"
          >
            Отметить выполненным
          </button>
          <button
            onClick={() => {
              onUpdatePrefs((p) => ({
                ...p,
                m: { ...p.m, [isOil ? 'oilAt' : 'toAt']: (isOil ? p.m.oilAt : p.m.toAt) + 500 },
              }));
              onToast('Отложено на 500 км', { sev: 'info' });
            }}
            className="py-3 px-4 rounded-xl bg-[var(--panel2)] text-sm font-medium"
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
              info.lvl === 'bad' ? 'text-[#ff5a5f]' : info.lvl === 'warn' ? 'text-[#f5b82e]' : 'text-[#35d66b]'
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
    const color = ev.sev === 'bad' ? '#ff5a5f' : ev.sev === 'warn' ? '#f5b82e' : 'var(--blue)';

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
              <b className="block text-2xl font-bold tabular-nums" style={{ color: ev.sev === 'bad' ? '#ff5a5f' : undefined }}>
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
            className="py-3 px-4 rounded-xl bg-[var(--blue)] text-[var(--onb)] text-sm font-semibold"
          >
            Отметить выполненным
          </button>

          {onOpenMaintSettings && (
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenMaintSettings();
              }}
              className="py-3 px-4 rounded-xl bg-[var(--panel2)] border border-[var(--bd)] hover:border-[var(--blue)] text-sm font-medium flex items-center justify-center gap-2 transition-colors"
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
              <span className="text-[0.6875rem] text-[var(--muted)] tabular-nums">{prefs.fuelPrice} {curSym}/л</span>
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
            className="w-full py-3 px-4 rounded-xl bg-[var(--blue)] text-[var(--onb)] text-sm font-semibold flex items-center justify-center gap-2 hover:opacity-90"
          >
            В дальнюю дорогу
          </button>
        )}
        <button
          onClick={() => {
            onResetTrip();
            onToast('Счётчик поездки сброшен', { sev: 'ok' });
          }}
          className="w-full py-3 px-4 rounded-xl bg-[var(--panel2)] text-sm font-medium flex items-center justify-center gap-2 hover:text-[#ff5a5f]"
        >
          <RotateCcw className="w-4 h-4" /> Сбросить текущую поездку
        </button>
      </div>
    </div>
  );
};
