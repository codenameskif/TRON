import React from 'react';
import { CheckCircle2, Disc, Droplets, Flame, Wrench } from 'lucide-react';
import type { MaintenanceConfig, TempUnit, WeatherData } from '../types/launcher';
import { convTemp, fmtKm, tempUnitLabel } from '../utils/format';
import { getTireInfo } from '../utils/weather';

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
  const oilColor = oilExpired ? '#ff5a5f' : oilWarn ? '#f0a030' : 'var(--blue)';
  const svcColor = svcExpired ? '#ff5a5f' : svcWarn ? '#f0a030' : 'var(--blue)';
  const tire = getTireInfo(m, wx, wu);

  const isWarmupActive = warmupState !== 'idle';
  const warmupDone = warmupState === 'done';
  const warmupPct = warmupDone || warmupTempC === null ? 100 : Math.max(0, Math.min(100, (warmupTempC / 80) * 100));
  const clipRight = `${(100 - warmupPct).toFixed(1)}%`;

  return (
    <div
      className="panel-surface anim-slide-up anim-delay-1 relative flex items-center gap-1 p-1.5 min-h-[72px] overflow-hidden shrink-0"
      role="group"
      aria-label="Обслуживание"
    >
      {/* Oil */}
      <button
        onClick={onOpenOil}
        title={`Замена масла: осталось ${fmtKm(oilLeft)} из ${fmtKm(oilInterval)}`}
        aria-label="Замена масла"
        className={`flex-1 min-w-0 flex items-center gap-2.5 px-2.5 py-1.5 min-h-[60px] rounded-xl hover:bg-[var(--panel2)] active:scale-[0.98] transition-all duration-300 ${
          isWarmupActive ? 'opacity-0 -translate-y-4 pointer-events-none' : 'opacity-100'
        }`}
      >
        <div className="relative w-10 h-10 shrink-0">
          <svg className="w-full h-full -rotate-90" viewBox="0 0 44 44" aria-hidden="true">
            <circle cx="22" cy="22" r="19" fill="none" stroke="var(--track)" strokeWidth="4" pathLength={100} />
            <circle
              cx="22"
              cy="22"
              r="19"
              fill="none"
              stroke={oilColor}
              strokeWidth="4"
              strokeLinecap="round"
              pathLength={100}
              strokeDasharray={`${oilPct.toFixed(1)} 100`}
              className="transition-all duration-500"
            />
          </svg>
          <Droplets
            className="w-5 h-5 absolute inset-0 m-auto transition-colors duration-300"
            style={{ color: oilColor }}
          />
        </div>
        <div className="flex flex-col flex-1 text-left min-w-0 leading-tight gap-1">
          <div className="flex items-center justify-between gap-1">
            <span className="text-[0.6875rem] uppercase tracking-wider text-[var(--muted)]">Масло</span>
            <span
              className="text-[0.625rem] font-medium tabular-nums"
              style={{ color: oilExpired || oilWarn ? oilColor : 'var(--muted)' }}
            >
              {Math.round(oilPct)}%
            </span>
          </div>
          <b
            className="text-sm md:text-base font-medium tabular-nums truncate"
            style={oilExpired ? { color: '#ff5a5f' } : undefined}
          >
            {oilLeft ? fmtKm(oilLeft) : 'Пора'}
          </b>
          <div
            role="progressbar"
            aria-label="Остаток ресурса до замены масла"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(oilPct)}
            className="w-full h-1.5 rounded-full bg-[var(--track)] overflow-hidden"
          >
            <div
              className="h-full rounded-full transition-all duration-500"
              style={{
                width: `${oilPct.toFixed(1)}%`,
                backgroundColor: oilColor,
              }}
            />
          </div>
        </div>
      </button>

      {/* Scheduled service */}
      <button
        onClick={onOpenSvc}
        title={`Плановое ТО: осталось ${fmtKm(svcLeft)} из ${fmtKm(svcInterval)}`}
        aria-label="Плановое ТО"
        className={`flex-1 min-w-0 flex items-center gap-2.5 px-2.5 py-1.5 min-h-[60px] rounded-xl hover:bg-[var(--panel2)] active:scale-[0.98] transition-all duration-300 ${
          isWarmupActive ? 'opacity-0 -translate-y-4 pointer-events-none' : 'opacity-100'
        }`}
      >
        <div className="relative w-10 h-10 shrink-0">
          <svg className="w-full h-full -rotate-90" viewBox="0 0 44 44" aria-hidden="true">
            <circle cx="22" cy="22" r="19" fill="none" stroke="var(--track)" strokeWidth="4" pathLength={100} />
            <circle
              cx="22"
              cy="22"
              r="19"
              fill="none"
              stroke={svcColor}
              strokeWidth="4"
              strokeLinecap="round"
              pathLength={100}
              strokeDasharray={`${svcPct.toFixed(1)} 100`}
              className="transition-all duration-500"
            />
          </svg>
          <Wrench
            className="w-5 h-5 absolute inset-0 m-auto transition-colors duration-300"
            style={{ color: svcColor }}
          />
        </div>
        <div className="flex flex-col flex-1 text-left min-w-0 leading-tight gap-1">
          <div className="flex items-center justify-between gap-1">
            <span className="text-[0.6875rem] uppercase tracking-wider text-[var(--muted)]">ТО</span>
            <span
              className="text-[0.625rem] font-medium tabular-nums"
              style={{ color: svcExpired || svcWarn ? svcColor : 'var(--muted)' }}
            >
              {Math.round(svcPct)}%
            </span>
          </div>
          <b
            className="text-sm md:text-base font-medium tabular-nums truncate"
            style={svcExpired ? { color: '#ff5a5f' } : undefined}
          >
            {svcLeft ? fmtKm(svcLeft) : 'Пора'}
          </b>
          <div
            role="progressbar"
            aria-label="Остаток ресурса до планового ТО"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(svcPct)}
            className="w-full h-1.5 rounded-full bg-[var(--track)] overflow-hidden"
          >
            <div
              className="h-full rounded-full transition-all duration-500"
              style={{
                width: `${svcPct.toFixed(1)}%`,
                backgroundColor: svcColor,
              }}
            />
          </div>
        </div>
      </button>

      {/* Tires */}
      <button
        onClick={onOpenTire}
        title={tire.short}
        aria-label="Замена резины"
        className={`flex-1 min-w-0 flex items-center gap-2.5 px-2.5 min-h-[56px] rounded-xl hover:bg-[var(--panel2)] active:scale-[0.98] transition-all duration-300 ${
          isWarmupActive ? 'opacity-0 -translate-y-4 pointer-events-none' : 'opacity-100'
        }`}
      >
        <div className="relative w-10 h-10 shrink-0 grid place-items-center">
          <Disc
            className={`w-8 h-8 ${
              tire.lvl === 'bad' ? 'text-[#ff5a5f]' : tire.lvl === 'warn' ? 'text-[#f0a030]' : 'text-[var(--blue)]'
            }`}
          />
        </div>
        <div className="flex flex-col text-left min-w-0 leading-tight">
          <span className="text-[0.6875rem] uppercase tracking-wider text-[var(--muted)]">Резина</span>
          <b className="text-sm md:text-base font-medium truncate">{tire.label}</b>
        </div>
      </button>

      {/* Engine Warm-up Thermal Overlay */}
      <button
        onClick={onDismissWarmup}
        aria-hidden={!isWarmupActive}
        tabIndex={isWarmupActive ? 0 : -1}
        aria-label="Прогрев двигателя. Нажмите, чтобы скрыть"
        className={`absolute inset-1.5 rounded-xl overflow-hidden flex items-center gap-3 px-4 text-white bg-[#1f2a47] transition-all duration-300 ${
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
