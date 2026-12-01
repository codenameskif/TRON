import React from 'react';
import { CheckCircle2, Flame } from 'lucide-react';
import type { MaintenanceConfig, MaintenanceIconId, TempUnit, WeatherData } from '../types/launcher';
import { convTemp, fmtKm, tempUnitLabel } from '../utils/format';
import { evaluateCustomMaintenanceItem } from '../utils/maintenance';
import { getTireInfo } from '../utils/weather';
import { MaintenanceIcon } from './MaintenanceIcon';

interface MaintenanceCardProps {
  m: MaintenanceConfig;
  wx: WeatherData | null;
  wu: TempUnit;
  warmupState: 'idle' | 'warm' | 'done';
  warmupTempC: number | null;
  onDismissWarmup: () => void;
  onOpenOil: () => void;
  onOpenSvc: () => void;
  onOpenTire: () => void;
  onOpenCustomItem?: (id: string) => void;
}

interface MaintSlotItem {
  key: string;
  label: string;
  valueText: string;
  pct: number;
  sev: 'ok' | 'warn' | 'bad';
  icon: MaintenanceIconId;
  title: string;
  ariaLabel: string;
  defaultRank: number;
  subRightText: string;
  onClick: () => void;
}

export const MaintenanceCard: React.FC<MaintenanceCardProps> = ({
  m,
  wx,
  wu,
  warmupState,
  warmupTempC,
  onDismissWarmup,
  onOpenOil,
  onOpenSvc,
  onOpenTire,
  onOpenCustomItem,
}) => {
  const oilInterval = Math.max(1, m.oi || 10000);
  const svcInterval = Math.max(1, m.si || 10000);
  const oilLeft = Math.max(0, Math.round(m.oilAt + oilInterval - m.odo));
  const svcLeft = Math.max(0, Math.round(m.toAt + svcInterval - m.odo));
  const oilPct = Math.min(100, Math.max(0, (oilLeft / oilInterval) * 100));
  const svcPct = Math.min(100, Math.max(0, (svcLeft / svcInterval) * 100));
  const oilExpired = oilLeft === 0;
  const svcExpired = svcLeft === 0;
  const oilWarn = !oilExpired && (oilLeft < 1000 || oilPct < 15);
  const svcWarn = !svcExpired && (svcLeft < 1000 || svcPct < 15);
  const tire = getTireInfo(m, wx, wu);

  const oilSlot: MaintSlotItem = {
    key: 'oil',
    label: 'Масло',
    valueText: oilLeft ? fmtKm(oilLeft) : 'Пора!',
    pct: oilPct,
    sev: oilExpired ? 'bad' : oilWarn ? 'warn' : 'ok',
    icon: 'droplets',
    title: `Замена масла: осталось ${fmtKm(oilLeft)} из ${fmtKm(oilInterval)}`,
    ariaLabel: 'Замена масла',
    defaultRank: 0,
    subRightText: `${Math.round(oilPct)}%`,
    onClick: onOpenOil,
  };

  const svcSlot: MaintSlotItem = {
    key: 'svc',
    label: 'ТО',
    valueText: svcLeft ? fmtKm(svcLeft) : 'Пора!',
    pct: svcPct,
    sev: svcExpired ? 'bad' : svcWarn ? 'warn' : 'ok',
    icon: 'wrench',
    title: `Плановое ТО: осталось ${fmtKm(svcLeft)} из ${fmtKm(svcInterval)}`,
    ariaLabel: 'Плановое ТО',
    defaultRank: 1,
    subRightText: `${Math.round(svcPct)}%`,
    onClick: onOpenSvc,
  };

  const tireSlot: MaintSlotItem = {
    key: 'tire',
    label: 'Резина',
    valueText:
      tire.lvl === 'bad'
        ? 'Пора!'
        : tire.lvl === 'warn' && tire.daysLeft <= 14
        ? tire.dueText
        : tire.label,
    pct: tire.pct,
    sev: tire.lvl,
    icon: 'disc',
    title: `${tire.label} резина · ${tire.hint}`,
    ariaLabel: 'Замена резины',
    defaultRank: 2,
    subRightText: '',
    onClick: onOpenTire,
  };

  const customSlots: MaintSlotItem[] = (m.customItems || []).map((item, idx) => {
    const ev = evaluateCustomMaintenanceItem(item, m.odo);
    return {
      key: `custom_${item.id}`,
      label: item.title,
      valueText: ev.dueText,
      pct: ev.pct,
      sev: ev.sev,
      icon: item.icon,
      title: `${item.title}: ${ev.subtitle} (${ev.dueText})`,
      ariaLabel: item.title,
      defaultRank: 3 + idx,
      subRightText: `${Math.round(ev.pct)}%`,
      onClick: () => (onOpenCustomItem ? onOpenCustomItem(item.id) : onOpenSvc()),
    };
  });

  const showNearest = m.showNearestOnHome !== false;
  const sevWeight = { bad: 0, warn: 1, ok: 2 };

  const visibleSlots: MaintSlotItem[] = showNearest
    ? [oilSlot, svcSlot, tireSlot, ...customSlots]
        .sort((a, b) => {
          const ds = sevWeight[a.sev] - sevWeight[b.sev];
          if (ds !== 0) return ds;
          const dp = a.pct - b.pct;
          if (Math.abs(dp) > 1.5) return dp;
          return a.defaultRank - b.defaultRank;
        })
        .slice(0, 2)
    : [oilSlot, svcSlot];

  const isWarmupActive = warmupState !== 'idle';
  const warmupDone = warmupState === 'done';
  const warmupPct =
    warmupDone || warmupTempC === null ? 100 : Math.max(0, Math.min(100, (warmupTempC / 80) * 100));
  const clipRight = `${(100 - warmupPct).toFixed(1)}%`;

  return (
    <div
      className="panel-surface anim-slide-up anim-delay-1 relative flex items-center gap-2 p-2 min-h-[76px] overflow-hidden shrink-0"
      role="group"
      aria-label="Обслуживание"
    >
      <div
        aria-hidden={isWarmupActive}
        className={`flex items-center gap-2 w-full transition-[opacity,transform] duration-300 ${
          isWarmupActive ? 'opacity-0 -translate-y-4 pointer-events-none' : 'opacity-100 translate-y-0'
        }`}
      >
        {visibleSlots.map((slot) => {
          const color =
            slot.sev === 'bad' ? '#ff5a5f' : slot.sev === 'warn' ? '#f0a030' : 'var(--blue)';
          const pctClamped = Math.min(100, Math.max(0, slot.pct));
          const cardBg = `linear-gradient(135deg, color-mix(in srgb, ${color} 11%, var(--panel2)), color-mix(in srgb, ${color} 3%, var(--panel2)))`;

          return (
            <button
              key={slot.key}
              onClick={slot.onClick}
              title={slot.title}
              aria-label={slot.ariaLabel}
              tabIndex={isWarmupActive ? -1 : 0}
              style={{
                background: cardBg,
              }}
              className="anim-widget-enter relative flex-1 min-w-0 flex items-center gap-3 px-3.5 py-2 min-h-[62px] rounded-2xl hover:brightness-110 active:scale-[0.985] transition-transform duration-200"
            >
              <div className="relative w-11 h-11 shrink-0">
                <svg className="w-full h-full -rotate-90" viewBox="0 0 44 44" aria-hidden="true">
                  <circle
                    cx="22"
                    cy="22"
                    r="18.5"
                    fill="none"
                    stroke="var(--track)"
                    strokeWidth="3.5"
                    pathLength={100}
                  />
                  <circle
                    cx="22"
                    cy="22"
                    r="18.5"
                    fill="none"
                    stroke={color}
                    strokeWidth="4"
                    strokeLinecap="round"
                    pathLength={100}
                    strokeDasharray={`${pctClamped.toFixed(1)} 100`}
                    className="transition-all duration-500"
                  />
                </svg>
                <MaintenanceIcon
                  icon={slot.icon}
                  className="w-[18px] h-[18px] absolute inset-0 m-auto transition-colors duration-300"
                  style={{ color }}
                />
              </div>

              <div className="flex flex-col flex-1 text-left min-w-0 leading-tight gap-1">
                <div className="flex items-center justify-between gap-1.5 min-w-0">
                  <span className="text-[0.6875rem] uppercase tracking-wider font-medium text-[var(--muted)] truncate">
                    {slot.label}
                  </span>
                  {slot.subRightText && (
                    <span
                      key={slot.subRightText}
                      className="anim-data-fade text-[0.6875rem] font-semibold tabular-nums shrink-0"
                      style={{ color: slot.sev !== 'ok' ? color : 'var(--muted)' }}
                    >
                      {slot.subRightText}
                    </span>
                  )}
                </div>
                <b
                  key={slot.valueText}
                  className="anim-data-fade text-base md:text-lg font-semibold tabular-nums truncate"
                  style={slot.sev === 'bad' ? { color: '#ff5a5f' } : undefined}
                >
                  {slot.valueText}
                </b>
                <div
                  role="progressbar"
                  aria-label={slot.label}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={Math.round(pctClamped)}
                  className="w-full h-1.5 rounded-full bg-[var(--track)] overflow-hidden"
                >
                  <div
                    className="h-full rounded-full transition-[width,background-color] duration-300"
                    style={{
                      width: `${pctClamped.toFixed(1)}%`,
                      backgroundColor: color,
                    }}
                  />
                </div>
              </div>
            </button>
          );
        })}
      </div>

      {/* Engine Warm-up Thermal Overlay */}
      <button
        onClick={onDismissWarmup}
        aria-hidden={!isWarmupActive}
        tabIndex={isWarmupActive ? 0 : -1}
        aria-label="Прогрев двигателя. Нажмите, чтобы скрыть"
        className={`absolute inset-1.5 z-10 rounded-xl overflow-hidden flex items-center gap-3 px-4 text-white bg-[#1f2a47] transition-all duration-300 ${
          warmupDone ? 'wrm-shine' : ''
        } ${isWarmupActive ? 'opacity-100 translate-y-0 pointer-events-auto' : 'opacity-0 translate-y-4 pointer-events-none'}`}
      >
        <div
          className="absolute inset-0 transition-all duration-700"
          style={{
            background: warmupDone
              ? 'linear-gradient(90deg, #1f9d55, #3ccf7a)'
              : 'linear-gradient(90deg, #2e7bff 0%, #17b3e6 34%, #3fcf8e 66%, #ffb02e 100%)',
            clipPath: `inset(0 ${warmupDone ? '0%' : clipRight} 0 0)`,
          }}
        />
        <div
          className="absolute inset-x-0 bottom-0 h-2 pointer-events-none"
          style={{
            background:
              'repeating-linear-gradient(90deg, transparent 0, transparent calc(25% - 1px), rgba(255,255,255,0.3) calc(25% - 1px), rgba(255,255,255,0.3) 25%)',
          }}
        />
        <span className="relative z-10 shrink-0">
          {warmupDone ? <CheckCircle2 className="w-7 h-7" /> : <Flame className="w-7 h-7" />}
        </span>
        <b className="relative z-10 text-lg md:text-xl font-semibold tracking-wide truncate">
          {warmupDone ? 'ДВИГАТЕЛЬ ПРОГРЕТ' : 'ПРОГРЕВ'}
        </b>
        {!warmupDone && warmupTempC !== null && (
          <b className="relative z-10 text-lg md:text-xl font-semibold tabular-nums">
            {Math.round(convTemp(warmupTempC, wu))}
            {tempUnitLabel(wu)}
          </b>
        )}
        {!warmupDone && (
          <span className="relative z-10 ml-auto text-xs tracking-wider text-white/75 uppercase">Двигатель</span>
        )}
      </button>
    </div>
  );
};
