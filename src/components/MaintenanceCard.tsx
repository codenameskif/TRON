import React from 'react';
import { CheckCircle2, Flame } from 'lucide-react';
import type { AlertItem, MaintenanceConfig, MaintenanceIconId, TempUnit, WeatherData } from '../types/launcher';
import { convTemp, fmtKm, tempUnitLabel } from '../utils/format';
import { evaluateCustomMaintenanceItem } from '../utils/maintenance';
import { getTireInfo } from '../utils/weather';
import { MaintenanceIcon } from './MaintenanceIcon';
import { AlertMessageIcon } from './NotificationTicker';

export interface BlockBannerItem {
  id: number;
  sev: 'bad' | 'warn' | 'ok' | 'info';
  ic: string;
  title: string;
  sub?: string;
  targetAlert?: AlertItem;
  target?: 'alerts' | 'telemetry' | 'wx' | 'maint';
}

interface MaintenanceCardProps {
  m: MaintenanceConfig;
  wx: WeatherData | null;
  wu: TempUnit;
  warmupState: 'idle' | 'warm' | 'done';
  warmupTempC: number | null;
  banner?: BlockBannerItem | null;
  onBannerClick?: () => void;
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

const SHORTCUT_OK_COLORS = ['var(--blue)', '#8b5cf6', '#0284c7', 'var(--ok)'];

function getMaintenanceAccent(slot: MaintSlotItem): string {
  if (slot.sev === 'bad') return 'var(--bad)';
  if (slot.sev === 'warn') return 'var(--warn)';
  return SHORTCUT_OK_COLORS[slot.defaultRank % SHORTCUT_OK_COLORS.length];
}

function getBannerAccent(banner: BlockBannerItem): string {
  if (banner.sev === 'bad') return 'var(--bad)';
  if (banner.sev === 'warn') return 'var(--warn)';
  if (banner.ic === 'greeting-morning' || banner.ic === 'greeting-day') return 'var(--warn)';
  if (banner.ic === 'greeting-evening') return '#8b5cf6';
  if (banner.ic === 'greeting-night') return 'var(--blue)';
  if (banner.sev === 'ok') return 'var(--ok)';
  return 'var(--blue)';
}

export const MaintenanceCard: React.FC<MaintenanceCardProps> = ({
  m,
  wx,
  wu,
  warmupState,
  warmupTempC,
  banner,
  onBannerClick,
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

  const isBannerActive = Boolean(banner);
  const isWarmupActive = warmupState !== 'idle';
  const showWarmupOverlay = isWarmupActive && !isBannerActive;
  const showCards = !isWarmupActive && !isBannerActive;
  const warmupDone = warmupState === 'done';
  const warmupPct =
    warmupDone || warmupTempC === null ? 100 : Math.max(0, Math.min(100, (warmupTempC / 80) * 100));
  const clipRight = `${(100 - warmupPct).toFixed(1)}%`;
  const bannerAccent = banner ? getBannerAccent(banner) : '#2e7bff';

  return (
    <div
      className="panel-surface anim-slide-up anim-delay-1 relative flex items-center gap-2 p-2 min-h-[74px] overflow-hidden shrink-0"
      role="group"
      aria-label="Обслуживание и уведомления"
    >
      <div
        aria-hidden={!showCards}
        className={`flex items-center gap-2 w-full transition-[opacity,transform] duration-300 ${
          showCards ? 'opacity-100 translate-y-0' : 'opacity-0 -translate-y-4 pointer-events-none'
        }`}
      >
        {visibleSlots.map((slot) => {
          const accent = getMaintenanceAccent(slot);
          const pctClamped = Math.min(100, Math.max(0, slot.pct));

          return (
            <button
              key={slot.key}
              type="button"
              onClick={slot.onClick}
              title={slot.title}
              aria-label={`${slot.ariaLabel}: ${slot.valueText}`}
              tabIndex={showCards ? 0 : -1}
              className="anim-widget-enter group relative flex-1 min-w-0 flex items-center gap-2.5 px-3 py-2 min-h-[58px] rounded-xl bg-[var(--panel2)] text-[var(--text)] hover:bg-[var(--field)] active:scale-95 transition-all"
            >
              <span
                aria-hidden="true"
                className="w-11 h-11 rounded-xl grid place-items-center shrink-0 transition-colors"
                style={{
                  backgroundColor: `color-mix(in srgb, ${accent} 15%, transparent)`,
                  color: accent,
                }}
              >
                <MaintenanceIcon icon={slot.icon} className="w-[22px] h-[22px]" />
              </span>

              <div className="flex-1 min-w-0 text-left">
                <b className="block text-[0.8125rem] md:text-[0.9375rem] font-semibold leading-tight truncate">
                  {slot.label}
                </b>
                <span
                  key={slot.valueText}
                  className="anim-data-fade block text-xs md:text-[0.8125rem] leading-tight truncate mt-0.5 tabular-nums font-medium"
                  style={{ color: slot.sev !== 'ok' ? accent : 'var(--muted)' }}
                >
                  {slot.valueText}
                </span>
                <div
                  role="progressbar"
                  aria-label={slot.label}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={Math.round(pctClamped)}
                  className="mt-1.5 w-full h-[2.5px] rounded-full bg-[var(--track)] overflow-hidden"
                >
                  <div
                    className="h-full rounded-full transition-[width,background-color] duration-300"
                    style={{
                      width: `${pctClamped.toFixed(1)}%`,
                      backgroundColor: accent,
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
        type="button"
        onClick={onDismissWarmup}
        aria-hidden={!showWarmupOverlay}
        tabIndex={showWarmupOverlay ? 0 : -1}
        aria-label="Прогрев двигателя. Нажмите, чтобы скрыть"
        className={`absolute inset-1.5 z-10 rounded-xl overflow-hidden flex items-center gap-3 px-4 text-white bg-[#1f2a47] transition-all duration-300 ${
          warmupDone ? 'wrm-shine' : ''
        } ${showWarmupOverlay ? 'opacity-100 translate-y-0 pointer-events-auto' : 'opacity-0 translate-y-4 pointer-events-none'}`}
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

      {/* Briefing / Alerts / Road Status Banner Overlay */}
      <button
        type="button"
        onClick={onBannerClick}
        aria-hidden={!isBannerActive}
        tabIndex={isBannerActive ? 0 : -1}
        aria-live="polite"
        aria-label={banner ? `${banner.title}${banner.sub ? `: ${banner.sub}` : ''}` : undefined}
        className={`absolute inset-2 z-20 rounded-xl bg-[var(--panel2)] flex items-center px-3 py-2 text-left hover:bg-[var(--field)] active:scale-[0.99] transition-all duration-300 ${
          isBannerActive ? 'opacity-100 translate-y-0 pointer-events-auto' : 'opacity-0 translate-y-4 pointer-events-none'
        }`}
      >
        {banner && (
          <div key={banner.id} className="anim-widget-enter flex items-center gap-3 w-full min-w-0">
            <span
              aria-hidden="true"
              className="w-11 h-11 rounded-xl grid place-items-center shrink-0 transition-colors"
              style={{
                backgroundColor: `${bannerAccent}22`,
                color: bannerAccent,
              }}
            >
              <AlertMessageIcon ic={banner.ic} className="w-[22px] h-[22px]" />
            </span>

            <div className="flex-1 min-w-0 text-left">
              <b
                className="block text-[0.9375rem] md:text-base font-semibold leading-tight truncate"
                style={{ color: banner.sev === 'bad' ? bannerAccent : 'var(--text)' }}
              >
                {banner.title}
              </b>
              {banner.sub && (
                <span className="block text-[0.8125rem] md:text-sm leading-tight truncate mt-0.5 text-[var(--muted)]">
                  {banner.sub}
                </span>
              )}
            </div>
          </div>
        )}
      </button>
    </div>
  );
};
