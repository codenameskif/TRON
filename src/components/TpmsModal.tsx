import React, { useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Bluetooth,
  CheckCircle2,
  Disc,
  Gauge,
  RefreshCw,
  Sliders,
  Wrench,
  X,
} from 'lucide-react';
import { TPMS_WHEEL_KEYS, obdManager } from '../services/obdService';
import type { ObdStateSnapshot, Prefs, TpmsObdProfile, TpmsUnit, TpmsWheelPid } from '../types/launcher';
import { TPMS_OBD_PRESETS } from '../utils/storage';
import { NumericInput } from './NumericInput';
import { SegmentedSwitch } from './SegmentedSwitch';

interface TpmsModalProps {
  open: boolean;
  prefs: Prefs;
  obd: ObdStateSnapshot;
  onClose: () => void;
  onUpdatePrefs: (updater: (prev: Prefs) => Prefs) => void;
  onOpenTelemetry: () => void;
  onToast: (msg: string, opts?: { sev?: 'bad' | 'warn' | 'ok' | 'info' }) => void;
}

const WHEEL_META = [
  { idx: 0, short: 'ПЛ', label: 'Переднее левое', side: 'left', axle: 'front' },
  { idx: 1, short: 'ПП', label: 'Переднее правое', side: 'right', axle: 'front' },
  { idx: 2, short: 'ЗЛ', label: 'Заднее левое', side: 'left', axle: 'rear' },
  { idx: 3, short: 'ЗП', label: 'Заднее правое', side: 'right', axle: 'rear' },
] as const;

type WheelHealth = 'ok' | 'warn' | 'bad' | 'none';

export function formatTpmsPressure(barVal: number | null, unit: TpmsUnit): string {
  if (barVal == null || !Number.isFinite(barVal)) return '—';
  if (unit === 'psi') return `${Math.round(barVal * 14.5038)}`;
  if (unit === 'kpa') return `${Math.round(barVal * 100)}`;
  return barVal.toFixed(1);
}

export function tpmsUnitText(unit: TpmsUnit): string {
  if (unit === 'psi') return 'PSI';
  if (unit === 'kpa') return 'кПа';
  return 'бар';
}

const MiniSparkline: React.FC<{ data: number[]; stroke: string }> = ({ data, stroke }) => {
  if (data.length < 2) return null;
  const min = Math.min(...data) - 0.1;
  const max = Math.max(...data) + 0.1;
  const span = max - min || 1;
  const pts = data
    .slice(-24)
    .map((v, i, arr) => `${((i / Math.max(1, arr.length - 1)) * 100).toFixed(1)},${(20 - ((v - min) / span) * 16).toFixed(1)}`)
    .join(' ');
  return (
    <svg viewBox="0 0 100 22" className="w-full h-5 mt-1.5" aria-hidden="true">
      <polyline fill="none" stroke={stroke} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" points={pts} />
    </svg>
  );
};

export const TpmsModal: React.FC<TpmsModalProps> = ({
  open,
  prefs,
  obd,
  onClose,
  onUpdatePrefs,
  onOpenTelemetry,
  onToast,
}) => {
  const [selectedWheel, setSelectedWheel] = useState<number>(0);
  const [probing, setProbing] = useState(false);
  const [showCustomPids, setShowCustomPids] = useState(false);
  const [showManualForm, setShowManualForm] = useState(false);
  const [manualInputs, setManualInputs] = useState<[number, number, number, number]>([2.2, 2.2, 2.2, 2.2]);
  const [pidDraft, setPidDraft] = useState<[TpmsWheelPid, TpmsWheelPid, TpmsWheelPid, TpmsWheelPid]>(
    prefs.tpms.wheelPids
  );

  useEffect(() => {
    if (!open) return;
    setManualInputs(
      prefs.tpmsManual.values.map((v) => (v !== null ? Number(v.toFixed(1)) : 2.2)) as [number, number, number, number]
    );
    setPidDraft(prefs.tpms.wheelPids.map((x) => ({ ...x })) as [TpmsWheelPid, TpmsWheelPid, TpmsWheelPid, TpmsWheelPid]);
    setShowCustomPids(prefs.tpms.obdProfile === 'custom');
  }, [open, prefs.tpmsManual.values, prefs.tpms.wheelPids, prefs.tpms.obdProfile]);

  useEffect(() => {
    if (open && obd.tx && obd.tpmsSupported === null) {
      obdManager.pollTpmsNow().catch(() => {});
    }
  }, [open, obd.tx, obd.tpmsSupported]);

  if (!open) return null;

  const { unit, minBar, maxBar, obdProfile } = prefs.tpms;
  const unitLabel = tpmsUnitText(unit);

  const wheels = WHEEL_META.map((meta) => {
    const obdKey = TPMS_WHEEL_KEYS[meta.idx];
    const hasObdVal = obd.tx && obdManager.isFresh(obdKey) && obd.v[obdKey] != null;
    const obdVal = hasObdVal ? (obd.v[obdKey] as number) : null;
    const manualVal = prefs.tpmsManual.values[meta.idx];
    const barVal = obdVal ?? manualVal;
    const source: 'obd' | 'manual' | 'none' = obdVal !== null ? 'obd' : manualVal !== null ? 'manual' : 'none';

    let health: WheelHealth = 'none';
    let statusText = 'Нет данных';
    if (barVal !== null) {
      if (barVal < minBar - 0.3) {
        health = 'bad';
        statusText = 'Критично низкое';
      } else if (barVal < minBar) {
        health = 'warn';
        statusText = 'Понижено';
      } else if (barVal > maxBar) {
        health = 'warn';
        statusText = 'Повышено';
      } else {
        health = 'ok';
        statusText = 'Норма';
      }
    }

    const hist = hasObdVal ? obd.h[obdKey] || [] : [];
    const mm = hasObdVal ? obd.mm[obdKey] : undefined;

    return {
      ...meta,
      obdKey,
      barVal,
      source,
      health,
      statusText,
      hist,
      mm,
    };
  });

  const obdHasAnyWheel = wheels.some((w) => w.source === 'obd');
  const worstHealth: WheelHealth = wheels.some((w) => w.health === 'bad')
    ? 'bad'
    : wheels.some((w) => w.health === 'warn')
    ? 'warn'
    : wheels.some((w) => w.health === 'ok')
    ? 'ok'
    : 'none';

  const healthColor = (h: WheelHealth) => {
    if (h === 'bad') return 'var(--bad)';
    if (h === 'warn') return 'var(--warn)';
    if (h === 'ok') return 'var(--ok)';
    return 'var(--dim)';
  };

  const healthBadgeClass = (h: WheelHealth) => {
    if (h === 'bad') return 'text-[var(--bad)]';
    if (h === 'warn') return 'text-[var(--warn)]';
    if (h === 'ok') return 'text-[var(--ok)]';
    return 'text-[var(--muted)]';
  };

  const handlePollNow = async () => {
    if (!obd.tx) {
      onToast('Сначала подключите OBD-адаптер', { sev: 'warn' });
      return;
    }
    setProbing(true);
    try {
      const ok = await obdManager.pollTpmsNow();
      if (ok) onToast('Данные TPMS по OBD обновлены', { sev: 'ok' });
      else onToast('ЭБУ не ответил на запросы TPMS — проверьте профиль PID', { sev: 'warn' });
    } finally {
      setProbing(false);
    }
  };

  const handleSelectProfile = (p: TpmsObdProfile) => {
    onUpdatePrefs((prev) => ({
      ...prev,
      tpms: {
        ...prev.tpms,
        obdProfile: p,
        wheelPids:
          p === 'toyota'
            ? (TPMS_OBD_PRESETS.toyota.map((x) => ({ ...x })) as typeof prev.tpms.wheelPids)
            : p === 'hyundai'
            ? (TPMS_OBD_PRESETS.hyundai.map((x) => ({ ...x })) as typeof prev.tpms.wheelPids)
            : prev.tpms.wheelPids,
      },
    }));
    setShowCustomPids(p === 'custom');
    if (obd.tx) {
      setTimeout(() => {
        obdManager.pollTpmsNow().catch(() => {});
      }, 150);
    }
  };

  const handleSaveCustomPids = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = pidDraft.map((wp) => ({
      header: wp.header.trim().toUpperCase(),
      cmd: wp.cmd.replace(/\s+/g, '').toUpperCase(),
      formula: wp.formula.trim() || 'A*0.01',
    })) as [TpmsWheelPid, TpmsWheelPid, TpmsWheelPid, TpmsWheelPid];
    onUpdatePrefs((prev) => ({
      ...prev,
      tpms: {
        ...prev.tpms,
        obdProfile: 'custom',
        wheelPids: cleaned,
      },
    }));
    onToast('PID датчиков TPMS сохранены', { sev: 'ok' });
    if (obd.tx) {
      setTimeout(() => {
        obdManager.pollTpmsNow().catch(() => {});
      }, 150);
    }
  };

  const handleSaveManual = (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = manualInputs.map((n) => (Number.isFinite(n) && n >= 0.5 && n <= 5 ? n : null)) as [
      number | null,
      number | null,
      number | null,
      number | null,
    ];
    onUpdatePrefs((p) => ({ ...p, tpmsManual: { values: parsed, updatedAt: Date.now() } }));
    onToast('Замер давления сохранён', { sev: 'ok' });
    setShowManualForm(false);
  };

  const activeWheel = wheels[selectedWheel] || wheels[0];

  const renderWheelCard = (w: (typeof wheels)[number]) => {
    const isSel = selectedWheel === w.idx;
    const fillPct =
      w.barVal !== null
        ? Math.min(100, Math.max(8, ((w.barVal - (minBar - 0.6)) / (maxBar + 0.6 - (minBar - 0.6))) * 100))
        : 0;
    const barColor = healthColor(w.health);
    return (
      <button
        key={w.idx}
        type="button"
        onClick={() => setSelectedWheel(w.idx)}
        className={`w-full p-3.5 rounded-2xl bg-[var(--panel2)] border text-left transition-all active:scale-[0.98] ${
          isSel ? 'border-[var(--blue)] ring-1 ring-[var(--blue)]' : 'border-[var(--bd)] hover:border-[var(--blue)]/60'
        }`}
      >
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-medium text-[var(--muted)] truncate">{w.label}</span>
          <span className="text-xs text-[var(--muted)] shrink-0">
            {w.source === 'obd' ? 'OBD' : w.source === 'manual' ? 'Вручную' : '—'}
          </span>
        </div>

        <div className="flex items-baseline justify-between gap-2 mt-1.5">
          <div className="flex items-baseline gap-1.5">
            <b
              className="text-2xl md:text-3xl font-bold tabular-nums leading-none"
              style={{ color: w.health === 'bad' ? 'var(--bad)' : w.health === 'warn' ? 'var(--warn)' : 'var(--text)' }}
            >
              {formatTpmsPressure(w.barVal, unit)}
            </b>
            <span className="text-xs text-[var(--muted)]">{unitLabel}</span>
          </div>
          <span className={`text-xs font-medium ${healthBadgeClass(w.health)}`}>{w.statusText}</span>
        </div>

        <div className="mt-2.5 h-1.5 rounded-full bg-[var(--track)] overflow-hidden">
          <div
            className="h-full rounded-full transition-all duration-300"
            style={{ width: `${fillPct}%`, backgroundColor: barColor }}
          />
        </div>

        {w.hist.length > 1 && <MiniSparkline data={w.hist} stroke={barColor} />}
      </button>
    );
  };

  return (
    <div
      className="anim-backdrop fixed inset-0 z-50 bg-black/75 grid place-items-center p-3 md:p-5"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Монитор давления в шинах TPMS"
        className="anim-modal w-full max-w-5xl max-h-full rounded-3xl bg-[var(--panel)] border border-[var(--bd)] shadow-2xl flex flex-col overflow-hidden"
      >
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 md:px-6 py-3.5 bg-[var(--bg)] border-b border-[var(--bd)] shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-2xl bg-[var(--panel2)] border border-[var(--bd)] grid place-items-center shrink-0">
              <Disc className="w-5 h-5 text-[var(--blue)]" />
            </div>
            <div className="min-w-0">
              <h3 className="text-base md:text-lg font-semibold truncate">Давление в шинах (TPMS)</h3>
              <div className="flex items-center gap-2 text-xs text-[var(--muted)] truncate">
                {obdHasAnyWheel ? (
                  <span className="text-[var(--ok)] font-medium">
                    {obd.tpmsSource || 'OBD ЭБУ активен'}
                  </span>
                ) : obd.tx ? (
                  <span className="text-[var(--warn)] font-medium">
                    OBD подключён · TPMS по OBD не обнаружен
                  </span>
                ) : (
                  <span>OBD не подключён · Ручные замеры</span>
                )}
                <span aria-hidden="true">·</span>
                <span className="tabular-nums">
                  Норма {formatTpmsPressure(minBar, unit)}–{formatTpmsPressure(maxBar, unit)} {unitLabel}
                </span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 ml-auto">
            {/* Unit Switcher */}
            <SegmentedSwitch
              ariaLabel="Единицы давления"
              size="sm"
              value={unit}
              onChange={(u: TpmsUnit) => onUpdatePrefs((p) => ({ ...p, tpms: { ...p.tpms, unit: u } }))}
              className="min-w-[172px]"
              options={[
                { value: 'bar' as TpmsUnit, label: 'бар' },
                { value: 'psi' as TpmsUnit, label: 'PSI' },
                { value: 'kpa' as TpmsUnit, label: 'кПа' },
              ]}
            />

            <button
              type="button"
              onClick={onClose}
              aria-label="Закрыть"
              className="grid place-items-center min-w-[44px] min-h-[44px] rounded-xl bg-[var(--panel2)] border border-[var(--bd)] hover:border-[var(--blue)] transition-colors"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 min-h-0 overflow-y-auto scroll-smooth p-4 md:p-6">
          <div className="grid grid-cols-1 lg:grid-cols-[1.25fr_0.95fr] gap-5 items-start">
            {/* Left: 4-Wheel Car Visualization */}
            <div className="p-4 md:p-5 rounded-3xl bg-[var(--bg)] border border-[var(--bd)] space-y-4">
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-semibold">Схема колёс автомобиля</span>
                <span className={`text-xs font-medium ${healthBadgeClass(worstHealth)}`}>
                  {worstHealth === 'bad'
                    ? 'Есть критичное отклонение'
                    : worstHealth === 'warn'
                    ? 'Требуется подкачка / проверка'
                    : worstHealth === 'ok'
                    ? 'Все колёса в норме'
                    : 'Ожидание данных'}
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-[1fr_170px_1fr] gap-3 items-center">
                {/* Left Side Wheels (FL, RL) */}
                <div className="flex flex-col gap-3 sm:gap-6">
                  {renderWheelCard(wheels[0])}
                  {renderWheelCard(wheels[2])}
                </div>

                {/* Top-down Car Chassis SVG */}
                <div className="hidden sm:flex flex-col items-center justify-center py-2">
                  <svg viewBox="0 0 200 280" className="w-full max-w-[168px] h-auto" aria-hidden="true">
                    {/* Axles */}
                    <line x1="28" y1="68" x2="172" y2="68" stroke="var(--track)" strokeWidth="4" strokeLinecap="round" />
                    <line x1="28" y1="212" x2="172" y2="212" stroke="var(--track)" strokeWidth="4" strokeLinecap="round" />
                    <line x1="100" y1="68" x2="100" y2="212" stroke="var(--track)" strokeWidth="3" strokeDasharray="5 5" />

                    {/* Side mirrors */}
                    <rect x="33" y="84" width="12" height="7" rx="3" fill="var(--car2)" />
                    <rect x="155" y="84" width="12" height="7" rx="3" fill="var(--car2)" />

                    {/* Car Body */}
                    <rect
                      x="44"
                      y="22"
                      width="112"
                      height="236"
                      rx="36"
                      fill="var(--car4)"
                      stroke="var(--car2)"
                      strokeWidth="2.5"
                    />
                    {/* Headlight accents */}
                    <path d="M56 30 Q68 25 78 28" stroke="var(--blue)" strokeWidth="3" strokeLinecap="round" fill="none" opacity="0.8" />
                    <path d="M122 28 Q132 25 144 30" stroke="var(--blue)" strokeWidth="3" strokeLinecap="round" fill="none" opacity="0.8" />
                    {/* Windshield & Rear Glass */}
                    <rect x="57" y="64" width="86" height="48" rx="14" fill="var(--car1)" opacity="0.7" />
                    <rect x="60" y="182" width="80" height="32" rx="10" fill="var(--car1)" opacity="0.55" />
                    {/* Cabin Roof */}
                    <rect x="62" y="118" width="76" height="58" rx="12" fill="var(--car3)" opacity="0.35" />

                    {/* 4 Interactive Wheel Pads */}
                    {(
                      [
                        [20, 44, 0],
                        [162, 44, 1],
                        [20, 188, 2],
                        [162, 188, 3],
                      ] as [number, number, number][]
                    ).map(([x, y, idx]) => {
                      const w = wheels[idx];
                      const c = healthColor(w.health);
                      const isSel = selectedWheel === idx;
                      return (
                        <g key={idx} className="cursor-pointer" onClick={() => setSelectedWheel(idx)}>
                          <rect
                            x={x}
                            y={y}
                            width="18"
                            height="46"
                            rx="6"
                            fill={c}
                            stroke={isSel ? '#ffffff' : 'transparent'}
                            strokeWidth={isSel ? 2.5 : 0}
                          />
                        </g>
                      );
                    })}
                  </svg>
                </div>

                {/* Right Side Wheels (FR, RR) */}
                <div className="flex flex-col gap-3 sm:gap-6">
                  {renderWheelCard(wheels[1])}
                  {renderWheelCard(wheels[3])}
                </div>
              </div>

              {/* Selected Wheel Detail Strip */}
              <div className="p-3.5 rounded-2xl bg-[var(--panel2)] border border-[var(--bd)] flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <Gauge className="w-4 h-4 text-[var(--blue)] shrink-0" />
                  <div className="min-w-0">
                    <span className="text-xs text-[var(--muted)] block">Выбранное колесо</span>
                    <b className="text-sm font-semibold">{activeWheel.label}</b>
                  </div>
                </div>
                <div className="flex items-center gap-4 text-xs tabular-nums">
                  <div>
                    <span className="text-[var(--muted)] block">Давление</span>
                    <b className="text-sm font-semibold">
                      {formatTpmsPressure(activeWheel.barVal, unit)} {activeWheel.barVal !== null ? unitLabel : ''}
                    </b>
                  </div>
                  {activeWheel.mm && (
                    <div>
                      <span className="text-[var(--muted)] block">За сессию (OBD)</span>
                      <b className="text-sm font-semibold">
                        {formatTpmsPressure(activeWheel.mm.min, unit)} – {formatTpmsPressure(activeWheel.mm.max, unit)} {unitLabel}
                      </b>
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Right: OBD Connection, Profile & Settings */}
            <div className="space-y-4">
              {/* OBD TPMS Status & Actions */}
              <div className="p-4 rounded-2xl bg-[var(--panel2)] border border-[var(--bd)] space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Activity className="w-4 h-4 text-[var(--blue)] shrink-0" />
                    <span className="text-sm font-semibold">Источник данных OBD-II</span>
                  </div>
                  <span className="text-xs text-[var(--muted)] truncate max-w-[160px]">
                    {obd.tx ? (obd.demo ? 'Демо ELM327' : obd.name || 'ELM327') : 'Не подключён'}
                  </span>
                </div>

                {!obd.tx ? (
                  <div className="space-y-2.5">
                    <p className="text-xs text-[var(--muted)] leading-relaxed">
                      Подключите адаптер ELM327 по Bluetooth, чтобы получать давление в каждом колесе напрямую из ЭБУ автомобиля (если поддерживается).
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenTelemetry();
                      }}
                      className="w-full flex items-center justify-center gap-1.5 min-h-[44px] px-3 py-2 rounded-xl bg-[var(--blue)] text-[var(--onb)] text-xs sm:text-sm font-medium"
                    >
                      <Bluetooth className="w-4 h-4" />
                      <span>Подключить OBD</span>
                    </button>
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {obd.tpmsSupported ? (
                      <div className="p-3 rounded-xl bg-[var(--field)] border border-[var(--ok)]/40 flex items-center gap-2.5 text-xs">
                        <CheckCircle2 className="w-4 h-4 text-[var(--ok)] shrink-0" />
                        <span>
                          Датчики TPMS отвечают по OBD ({obd.tpmsSource || 'активно'}). Значения обновляются автоматически.
                        </span>
                      </div>
                    ) : (
                      <div className="p-3 rounded-xl bg-[var(--field)] border border-[var(--warn)]/40 flex items-start gap-2.5 text-xs">
                        <AlertTriangle className="w-4 h-4 text-[var(--warn)] shrink-0 mt-0.5" />
                        <span className="leading-relaxed">
                          Стандартные PID TPMS в этом авто не ответили. Выберите профиль марки ниже или укажите PID вашего авто вручную — либо используйте ручной замер.
                        </span>
                      </div>
                    )}

                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={handlePollNow}
                        disabled={probing}
                        className="flex-1 min-h-[44px] flex items-center justify-center gap-2 px-3.5 py-2 rounded-xl bg-[var(--blue)] text-[var(--onb)] text-xs sm:text-sm font-medium disabled:opacity-60"
                      >
                        <RefreshCw className={`w-4 h-4 ${probing ? 'animate-spin' : ''}`} />
                        <span>{probing ? 'Опрос ЭБУ…' : 'Опросить датчики'}</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* OBD TPMS Profile Selector */}
              <div className="p-4 rounded-2xl bg-[var(--panel2)] border border-[var(--bd)] space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Sliders className="w-4 h-4 text-[var(--blue)] shrink-0" />
                    <span className="text-sm font-semibold">Профиль OBD TPMS</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowCustomPids((v) => !v)}
                    className="min-h-[44px] px-2.5 rounded-lg text-xs font-medium text-[var(--blue)] hover:bg-[var(--field)] transition-colors"
                  >
                    {showCustomPids ? 'Скрыть PID' : 'Настроить PID'}
                  </button>
                </div>

                <SegmentedSwitch
                  ariaLabel="Профиль OBD TPMS"
                  fullWidth
                  size="sm"
                  value={obdProfile}
                  onChange={(k: TpmsObdProfile) => handleSelectProfile(k)}
                  options={[
                    { value: 'auto' as TpmsObdProfile, label: 'Авто' },
                    { value: 'toyota' as TpmsObdProfile, label: 'Toyota', title: 'Toyota / Lexus' },
                    { value: 'hyundai' as TpmsObdProfile, label: 'Hyundai', title: 'Hyundai / Kia' },
                    { value: 'custom' as TpmsObdProfile, label: 'Свои PID' },
                  ]}
                />

                {showCustomPids && (
                  <form onSubmit={handleSaveCustomPids} className="space-y-2.5 pt-2 border-t border-[var(--bd)]">
                    <p className="text-xs text-[var(--muted)] leading-relaxed">
                      Укажите Header (напр. 750), команду PID (напр. 2110) и формулу в барах с байтами A, B, C, D.
                    </p>
                    <div className="space-y-2">
                      {WHEEL_META.map((m, i) => (
                        <div key={m.idx} className="grid grid-cols-[44px_64px_76px_1fr] gap-1.5 items-center">
                          <span className="text-xs font-semibold text-[var(--muted)]">{m.short}</span>
                          <input
                            value={pidDraft[i].header}
                            onChange={(e) => {
                              const next = pidDraft.map((x) => ({ ...x })) as typeof pidDraft;
                              next[i].header = e.target.value;
                              setPidDraft(next);
                            }}
                            placeholder="750"
                            className="px-2 py-1.5 rounded-lg bg-[var(--field)] border border-[var(--bd)] text-xs font-mono uppercase"
                          />
                          <input
                            value={pidDraft[i].cmd}
                            onChange={(e) => {
                              const next = pidDraft.map((x) => ({ ...x })) as typeof pidDraft;
                              next[i].cmd = e.target.value;
                              setPidDraft(next);
                            }}
                            placeholder="2110"
                            className="px-2 py-1.5 rounded-lg bg-[var(--field)] border border-[var(--bd)] text-xs font-mono uppercase"
                          />
                          <input
                            value={pidDraft[i].formula}
                            onChange={(e) => {
                              const next = pidDraft.map((x) => ({ ...x })) as typeof pidDraft;
                              next[i].formula = e.target.value;
                              setPidDraft(next);
                            }}
                            placeholder="A*1.373/100"
                            className="px-2 py-1.5 rounded-lg bg-[var(--field)] border border-[var(--bd)] text-xs font-mono"
                          />
                        </div>
                      ))}
                    </div>
                    <button
                      type="submit"
                      className="w-full min-h-[44px] py-2.5 rounded-xl bg-[var(--blue)] text-[var(--onb)] text-xs font-semibold"
                    >
                      Сохранить PID и опросить
                    </button>
                  </form>
                )}
              </div>

              {/* Target Norm Range + Manual Override */}
              <div className="p-4 rounded-2xl bg-[var(--panel2)] border border-[var(--bd)] space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Wrench className="w-4 h-4 text-[var(--blue)] shrink-0" />
                    <span className="text-sm font-semibold">Норма и ручной замер</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowManualForm((v) => !v)}
                    className="min-h-[44px] px-2.5 rounded-lg text-xs font-medium text-[var(--blue)] hover:bg-[var(--field)] transition-colors"
                  >
                    {showManualForm ? 'Скрыть ввод' : 'Ввести вручную'}
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <label className="p-2.5 rounded-xl bg-[var(--field)] border border-[var(--bd)] block">
                    <span className="text-xs text-[var(--muted)] block">Мин. норма (бар)</span>
                    <NumericInput
                      value={minBar}
                      min={1.2}
                      max={3.0}
                      fallback={1.9}
                      allowDecimal={true}
                      clearZeroOnFocus={false}
                      ariaLabel="Минимальная норма давления"
                      onCommit={(val) =>
                        onUpdatePrefs((p) => ({
                          ...p,
                          tpms: { ...p.tpms, minBar: val, maxBar: Math.max(val + 0.2, p.tpms.maxBar) },
                        }))
                      }
                      className="w-full bg-transparent text-sm font-bold tabular-nums outline-none mt-0.5"
                    />
                  </label>
                  <label className="p-2.5 rounded-xl bg-[var(--field)] border border-[var(--bd)] block">
                    <span className="text-xs text-[var(--muted)] block">Макс. норма (бар)</span>
                    <NumericInput
                      value={maxBar}
                      min={Math.min(4.0, Number((minBar + 0.2).toFixed(1)))}
                      max={4.2}
                      fallback={2.6}
                      allowDecimal={true}
                      clearZeroOnFocus={false}
                      ariaLabel="Максимальная норма давления"
                      onCommit={(val) =>
                        onUpdatePrefs((p) => ({
                          ...p,
                          tpms: { ...p.tpms, maxBar: val },
                        }))
                      }
                      className="w-full bg-transparent text-sm font-bold tabular-nums outline-none mt-0.5"
                    />
                  </label>
                </div>

                {showManualForm && (
                  <form onSubmit={handleSaveManual} className="space-y-2.5 pt-2 border-t border-[var(--bd)]">
                    <div className="grid grid-cols-2 gap-2">
                      {WHEEL_META.map((m, idx) => (
                        <label key={m.idx} className="p-2.5 rounded-xl bg-[var(--field)] border border-[var(--bd)] block">
                          <span className="text-xs text-[var(--muted)] block">{m.label} (бар)</span>
                          <NumericInput
                            value={manualInputs[idx]}
                            min={0.5}
                            max={5.0}
                            fallback={2.2}
                            allowDecimal={true}
                            clearZeroOnFocus={false}
                            ariaLabel={`${m.label} давление в барах`}
                            onCommit={(val) => {
                              setManualInputs((prev) => {
                                const next = [...prev] as [number, number, number, number];
                                next[idx] = val;
                                return next;
                              });
                            }}
                            className="w-full bg-transparent text-sm font-bold tabular-nums outline-none mt-0.5"
                          />
                        </label>
                      ))}
                    </div>
                    <button
                      type="submit"
                      className="w-full min-h-[44px] py-2.5 rounded-xl bg-[var(--blue)] text-[var(--onb)] text-xs font-semibold"
                    >
                      Сохранить ручной замер
                    </button>
                  </form>
                )}

                {!showManualForm && prefs.tpmsManual.updatedAt && (
                  <p className="text-xs text-[var(--muted)]">
                    Последний ручной замер: {new Date(prefs.tpmsManual.updatedAt).toLocaleDateString('ru-RU')}
                  </p>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
