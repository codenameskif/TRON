import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CarBattery,
  Check,
  ChevronRight,
  Compass,
  Cpu,
  Disc,
  Droplets,
  Fuel,
  MapPin,
  Plus,
  RefreshCw,
  RotateCcw,
  Snowflake,
  ThermometerSnowflake,
  Trash2,
  Wind,
  Wrench,
  X,
} from 'lucide-react';
import type {
  ObdStateSnapshot,
  Prefs,
  RoadTripChecklistItem,
  TripState,
  WeatherData,
} from '../types/launcher';
import { convTemp, fmtDeg, fmtHour, fmtKm, fmtWind, tempUnitLabel } from '../utils/format';
import { evaluateCustomMaintenanceItem } from '../utils/maintenance';
import { evaluateObdMetricLevel } from '../utils/obdThresholds';
import {
  OFFLINE_MAP_CHANGED_EVENT,
  getActiveOfflinePmtiles,
  getOfflineTilesStats,
} from '../utils/offlineMapService';
import { createDefaultRoadTripConfig, getCurrencySymbol } from '../utils/storage';
import {
  formatWeatherUpdated,
  getDrivingWeatherStatus,
  getTireInfo,
  getWeatherView,
  getWeatherWarnings,
  weatherCodeToInfo,
} from '../utils/weather';
import { NumericInput } from './NumericInput';
import { WxIcon } from './WxIcon';

interface RoadTripModalProps {
  open: boolean;
  prefs: Prefs;
  obd: ObdStateSnapshot;
  trip: TripState;
  wx: WeatherData | null;
  wxFailed: boolean;
  fuelPct: number | null;
  voltage: number | null;
  coolantC: number | null;
  onClose: () => void;
  onUpdatePrefs: (updater: (prev: Prefs) => Prefs) => void;
  onRefreshWeather: () => void;
  onOpenMaintenance: () => void;
  onOpenTelemetryDtc: () => void;
  onOpenTelemetryLive: () => void;
  onOpenTpms: () => void;
  onOpenTires: () => void;
  onOpenOfflineMaps: () => void;
  onToast: (msg: string, opts?: { sev?: 'bad' | 'warn' | 'ok' | 'info' }) => void;
}

type CheckLevel = 'ok' | 'warn' | 'bad';

interface AutoCheckCard {
  id: string;
  title: string;
  subtitle: string;
  level: CheckLevel;
  icon: 'wrench' | 'ecu' | 'battery' | 'tire';
  onClick: () => void;
}

const RoadEmblemSvg: React.FC<{ className?: string }> = ({ className = 'w-7 h-7' }) => (
  <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
    <path d="M5.5 3.5h4.2l-.4 4.2h2.2V3.5h1v4.2h2.2l-.4-4.2h4.2l3.4 17H13.5v-4.3h-3v4.3H2.1l3.4-17Zm5.5 6.8v3.2h2v-3.2h-2Z" />
  </svg>
);

const DISTANCE_PRESETS = [250, 500, 800, 1200] as const;

const WINTER_KIT_ITEMS: Array<{ id: string; label: string }> = [
  { id: 'rt_win_scraper', label: 'Щётка, скребок, незамерзайка до −30 °C' },
  { id: 'rt_win_rescue', label: 'Буксировочный трос, лопатка, провода прикуривания' },
];

export const RoadTripModal: React.FC<RoadTripModalProps> = ({
  open,
  prefs,
  obd,
  trip,
  wx,
  wxFailed,
  fuelPct,
  voltage,
  coolantC,
  onClose,
  onUpdatePrefs,
  onRefreshWeather,
  onOpenMaintenance,
  onOpenTelemetryDtc,
  onOpenTelemetryLive,
  onOpenTpms,
  onOpenTires,
  onOpenOfflineMaps,
  onToast,
}) => {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const [addingItem, setAddingItem] = useState(false);
  const [newItemText, setNewItemText] = useState('');
  const [offlineMapInfo, setOfflineMapInfo] = useState<{ hasArchive: boolean; tilesCount: number; name?: string }>({
    hasArchive: false,
    tilesCount: 0,
  });

  useEffect(() => {
    if (!open) return;
    if (scrollRef.current) scrollRef.current.scrollTop = 0;

    let alive = true;
    const syncOffline = () => {
      Promise.all([getActiveOfflinePmtiles(), getOfflineTilesStats()])
        .then(([arch, stats]) => {
          if (!alive) return;
          setOfflineMapInfo({
            hasArchive: Boolean(arch),
            tilesCount: stats.count,
            name: arch?.meta.name,
          });
        })
        .catch(() => {});
    };
    syncOffline();
    window.addEventListener(OFFLINE_MAP_CHANGED_EVENT, syncOffline);
    return () => {
      alive = false;
      window.removeEventListener(OFFLINE_MAP_CHANGED_EVENT, syncOffline);
    };
  }, [open]);

  const rtConfig = prefs.roadTrip ?? createDefaultRoadTripConfig();
  const checklist = rtConfig.checklist;

  // TPMS summary
  const tpmsValues = useMemo(() => {
    const obdWheels = [obd.v.tpms1, obd.v.tpms2, obd.v.tpms3, obd.v.tpms4];
    const hasObdTpms = obdWheels.some((x) => typeof x === 'number' && Number.isFinite(x));
    const vals = hasObdTpms ? obdWheels : prefs.tpmsManual.values;
    const present = vals.filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
    const outOfRange = present.some((v) => v < prefs.tpms.minBar || v > prefs.tpms.maxBar);
    return { present, outOfRange };
  }, [obd.v.tpms1, obd.v.tpms2, obd.v.tpms3, obd.v.tpms4, prefs.tpmsManual.values, prefs.tpms.minBar, prefs.tpms.maxBar]);

  // Auto checks (4 cards)
  const autoChecks = useMemo<AutoCheckCard[]>(() => {
    // 1. Maintenance
    const hasCustom = (prefs.m.customItems?.length || 0) > 0;
    const maintNotSetup =
      prefs.m.odo === 0 && prefs.m.oilAt === 0 && prefs.m.toAt === 0 && !hasCustom;

    let maintCard: AutoCheckCard;
    if (maintNotSetup) {
      maintCard = {
        id: 'maint',
        title: 'Работы ТО не заведены',
        subtitle: 'Добавьте их в разделе «ТО»',
        level: 'warn',
        icon: 'wrench',
        onClick: onOpenMaintenance,
      };
    } else {
      const oilLeft = Math.max(0, Math.round(prefs.m.oilAt + prefs.m.oi - prefs.m.odo));
      const svcLeft = Math.max(0, Math.round(prefs.m.toAt + prefs.m.si - prefs.m.odo));
      const customEvals = (prefs.m.customItems || []).map((ci) => ({
        item: ci,
        ev: evaluateCustomMaintenanceItem(ci, prefs.m.odo),
      }));
      const badCustom = customEvals.find((x) => x.ev.sev === 'bad');
      const warnCustom = customEvals.find((x) => x.ev.sev === 'warn');
      const minKm = Math.min(oilLeft, svcLeft);

      if (oilLeft === 0 || svcLeft === 0 || badCustom) {
        const reason =
          oilLeft === 0
            ? 'Пора менять масло'
            : svcLeft === 0
            ? 'Пора на плановое ТО'
            : `${badCustom!.item.title}: просрочено`;
        maintCard = {
          id: 'maint',
          title: 'Требуется обслуживание',
          subtitle: reason,
          level: 'bad',
          icon: 'wrench',
          onClick: onOpenMaintenance,
        };
      } else if (minKm < 1000 || warnCustom) {
        const reason =
          minKm < 1000
            ? `Ближайшее ТО через ${fmtKm(minKm)}`
            : `${warnCustom!.item.title}: ${warnCustom!.ev.dueText}`;
        maintCard = {
          id: 'maint',
          title: 'Скоро плановое ТО',
          subtitle: reason,
          level: 'warn',
          icon: 'wrench',
          onClick: onOpenMaintenance,
        };
      } else {
        maintCard = {
          id: 'maint',
          title: 'ТО и масло в норме',
          subtitle: `Запас до ближайшего: ${fmtKm(minKm)}`,
          level: 'ok',
          icon: 'wrench',
          onClick: onOpenMaintenance,
        };
      }
    }

    // 2. Engine / DTC
    const totalDtc = obd.dtc ? obd.dtc.st.length + obd.dtc.pe.length + obd.dtc.pm.length : 0;
    let ecuCard: AutoCheckCard;
    if (totalDtc > 0 || obd.mil?.on) {
      ecuCard = {
        id: 'ecu',
        title: totalDtc > 0 ? `Ошибок двигателя: ${totalDtc}` : 'Активен индикатор MIL',
        subtitle: 'Откройте диагностику перед выездом',
        level: 'bad',
        icon: 'ecu',
        onClick: onOpenTelemetryDtc,
      };
    } else if (obd.dtc !== null) {
      ecuCard = {
        id: 'ecu',
        title: 'Ошибок двигателя нет',
        subtitle: 'По последнему чтению ЭБУ',
        level: 'ok',
        icon: 'ecu',
        onClick: onOpenTelemetryDtc,
      };
    } else if (obd.tx || obd.demo) {
      ecuCard = {
        id: 'ecu',
        title: 'ЭБУ подключён',
        subtitle: 'Нажмите, чтобы считать коды ошибок',
        level: 'warn',
        icon: 'ecu',
        onClick: onOpenTelemetryDtc,
      };
    } else {
      ecuCard = {
        id: 'ecu',
        title: 'Ошибок двигателя нет',
        subtitle: 'OBD-II не опрашивался · открыть сканер',
        level: 'ok',
        icon: 'ecu',
        onClick: onOpenTelemetryDtc,
      };
    }

    const voltLvl = evaluateObdMetricLevel('voltage', voltage, prefs.obdThresholds, prefs.obdAlertsOn !== false);
    const vCfg = prefs.obdThresholds?.voltage;
    let batteryCard: AutoCheckCard;
    if (voltage == null) {
      batteryCard = {
        id: 'battery',
        title: 'Нет замеров АКБ',
        subtitle: 'Замерьте в разделе «Телеметрия»',
        level: 'warn',
        icon: 'battery',
        onClick: onOpenTelemetryLive,
      };
    } else if (voltLvl === 'bad' && voltage > 13.5) {
      batteryCard = {
        id: 'battery',
        title: `Перезаряд АКБ · ${voltage.toFixed(1)} В`,
        subtitle: 'Проверьте регулятор генератора',
        level: 'bad',
        icon: 'battery',
        onClick: onOpenTelemetryLive,
      };
    } else if (voltLvl === 'warn' && voltage > 13.5) {
      batteryCard = {
        id: 'battery',
        title: `Повышенное напряжение · ${voltage.toFixed(1)} В`,
        subtitle: `Порог ${vCfg ? vCfg.highWarn.toFixed(1) : '15.2'} В`,
        level: 'warn',
        icon: 'battery',
        onClick: onOpenTelemetryLive,
      };
    } else if (voltLvl === 'bad') {
      batteryCard = {
        id: 'battery',
        title: `Низкий заряд АКБ · ${voltage.toFixed(1)} В`,
        subtitle: 'Зарядите батарею перед трассой',
        level: 'bad',
        icon: 'battery',
        onClick: onOpenTelemetryLive,
      };
    } else if (voltLvl === 'warn') {
      batteryCard = {
        id: 'battery',
        title: `АКБ понижен · ${voltage.toFixed(1)} В`,
        subtitle: 'Ниже нормы покоя',
        level: 'warn',
        icon: 'battery',
        onClick: onOpenTelemetryLive,
      };
    } else {
      batteryCard = {
        id: 'battery',
        title: `АКБ в норме · ${voltage.toFixed(1)} В`,
        subtitle: voltage >= 13.3 ? 'Генератор заряжает стабильно' : 'Напряжение в рабочем диапазоне',
        level: 'ok',
        icon: 'battery',
        onClick: onOpenTelemetryLive,
      };
    }

    // 4. Tires / TPMS
    const tireInfo = getTireInfo(prefs.m, wx, prefs.wu);
    let tireCard: AutoCheckCard;
    if (tpmsValues.outOfRange) {
      tireCard = {
        id: 'tire',
        title: 'Давление в шинах вне нормы',
        subtitle: `Порог ${prefs.tpms.minBar.toFixed(1)}–${prefs.tpms.maxBar.toFixed(1)} бар`,
        level: 'bad',
        icon: 'tire',
        onClick: onOpenTpms,
      };
    } else if (tireInfo.lvl === 'bad') {
      tireCard = {
        id: 'tire',
        title: `Смените резину (${tireInfo.label})`,
        subtitle: tireInfo.short,
        level: 'bad',
        icon: 'tire',
        onClick: onOpenTires,
      };
    } else if (tireInfo.lvl === 'warn') {
      tireCard = {
        id: 'tire',
        title: `Шины: ${tireInfo.label.toLowerCase()}`,
        subtitle: tireInfo.short,
        level: 'warn',
        icon: 'tire',
        onClick: onOpenTires,
      };
    } else {
      const tpmsAvg =
        tpmsValues.present.length > 0
          ? `TPMS: ${tpmsValues.present.map((v) => v.toFixed(1)).join(' / ')} бар`
          : `${tireInfo.label} · тип указан`;
      tireCard = {
        id: 'tire',
        title: 'Шины отмечены',
        subtitle: tpmsAvg,
        level: 'ok',
        icon: 'tire',
        onClick: tpmsValues.present.length > 0 ? onOpenTpms : onOpenTires,
      };
    }

    return [maintCard, ecuCard, batteryCard, tireCard];
  }, [
    prefs.m,
    prefs.wu,
    prefs.tpms.minBar,
    prefs.tpms.maxBar,
    prefs.obdThresholds,
    prefs.obdAlertsOn,
    obd.dtc,
    obd.mil,
    obd.tx,
    obd.demo,
    voltage,
    wx,
    tpmsValues,
    onOpenMaintenance,
    onOpenTelemetryDtc,
    onOpenTelemetryLive,
    onOpenTpms,
    onOpenTires,
  ]);

  if (!open) return null;

  const autoOkCount = autoChecks.filter((c) => c.level === 'ok').length;
  const autoWarnCount = autoChecks.filter((c) => c.level === 'warn').length;
  const autoBadCount = autoChecks.filter((c) => c.level === 'bad').length;
  const checkedManualCount = checklist.filter((c) => c.checked).length;
  const totalItemsCount = autoChecks.length + checklist.length;
  const readyCount = autoOkCount + checkedManualCount;
  const progressPct = totalItemsCount > 0 ? readyCount / totalItemsCount : 0;

  // Ring geometry
  const ringR = 54;
  const ringC = 2 * Math.PI * ringR;
  const dashOffset = ringC * (1 - progressPct);
  const ringColor =
    autoBadCount > 0
      ? 'var(--bad)'
      : readyCount === totalItemsCount
      ? 'var(--ok)'
      : 'var(--warn)';

  const readinessTitle =
    autoBadCount > 0
      ? 'Есть замечания'
      : readyCount === totalItemsCount
      ? 'Готов к выезду'
      : readyCount >= Math.ceil(totalItemsCount * 0.4)
      ? 'Почти готово'
      : 'Проверьте авто';

  const readinessDesc =
    autoBadCount > 0
      ? 'Устраните критические пункты перед дальней дорогой.'
      : readyCount === totalItemsCount
      ? 'Все системы в норме и чек-лист собран. Счастливого пути!'
      : 'Закройте оставшиеся пункты перед дальней дорогой.';

  // Weather view for right panel
  const wxView = wx ? getWeatherView(wx) : null;
  const wxInfo = wxView ? weatherCodeToInfo(wxView.cur.c, wxView.cur.day, wxView.cur.w) : null;
  const wxDrive = wxView ? getDrivingWeatherStatus(wxView.cur, wxView.soon) : null;
  const wxWarns = wxView ? getWeatherWarnings(wxView.cur, wxView.soon) : [];
  const todayMinMax = wxView?.days[0];

  const hourlySlots = wxView
    ? [
        {
          key: 'now',
          label: 'сейчас',
          t: wxView.cur.t,
          c: wxView.cur.c,
          day: wxView.cur.day,
          p: wxView.hours[0]?.p,
          w: wxView.cur.w,
          hmd: wxView.cur.h,
        },
        ...wxView.hours.slice(0, 5).map((h) => ({
          key: String(h.ts),
          label: fmtHour(h.h, prefs.tf),
          t: h.t,
          c: h.c,
          day: h.day,
          p: h.p,
          w: h.w,
          hmd: h.hmd,
        })),
      ]
    : [];

  const iceOrBadWarn =
    wxWarns.find((w) => w.ic === 'ice') ||
    wxWarns.find((w) => w.sev === 'bad') ||
    wxWarns[0] ||
    null;
  const isColdConditions =
    (wxView && wxView.cur.t <= 3) ||
    (wxWarns.some((w) => w.ic === 'ice' || w.ic === 'snow'));

  // Long-trip fuel & route calculator
  const effectiveFuelPct = fuelPct !== null ? fuelPct : (rtConfig.manualFuelPct ?? 65);
  const fuelIsLive = fuelPct !== null;
  const avgCons =
    trip.distanceKm > 1 && trip.fuelUsedL > 0.2
      ? Math.min(25, Math.max(4, (trip.fuelUsedL / trip.distanceKm) * 100))
      : 8.5;
  const litersInTank = (prefs.tankLiters * effectiveFuelPct) / 100;
  const rangeKm = Math.round((litersInTank / avgCons) * 100);
  const plannedKm = rtConfig.plannedDistanceKm;
  const neededLiters = Math.round((plannedKm * avgCons) / 100);
  const refuelStops = plannedKm <= rangeKm * 0.9 ? 0 : Math.ceil((plannedKm - rangeKm * 0.85) / Math.max(120, (prefs.tankLiters * 0.85 / avgCons) * 100));
  const estFuelCost = prefs.fuelPrice > 0 ? Math.round(neededLiters * prefs.fuelPrice) : null;
  const estHours = plannedKm / 85;

  const updateRt = (updater: (curr: typeof rtConfig) => typeof rtConfig) => {
    onUpdatePrefs((p) => {
      const current = p.roadTrip ?? createDefaultRoadTripConfig();
      return { ...p, roadTrip: updater(current) };
    });
  };

  const toggleChecklistItem = (id: string) => {
    updateRt((curr) => ({
      ...curr,
      checklist: curr.checklist.map((item) =>
        item.id === id ? { ...item, checked: !item.checked } : item
      ),
    }));
  };

  const resetChecklist = () => {
    updateRt((curr) => ({
      ...curr,
      checklist: curr.checklist.map((item) => ({ ...item, checked: false })),
    }));
    onToast('Чек-лист перед выездом сброшен', { sev: 'info' });
  };

  const addChecklistItem = (labelText: string, idPrefix = 'rt_usr') => {
    const clean = labelText.trim().slice(0, 140);
    if (!clean) return;
    updateRt((curr) => ({
      ...curr,
      checklist: [
        ...curr.checklist,
        {
          id: `${idPrefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
          label: clean,
          checked: false,
          custom: true,
        },
      ],
    }));
    setNewItemText('');
    setAddingItem(false);
  };

  const addWinterKit = () => {
    updateRt((curr) => {
      const existing = new Set(curr.checklist.map((x) => x.id));
      const additions = WINTER_KIT_ITEMS.filter((w) => !existing.has(w.id)).map((w) => ({
        id: w.id,
        label: w.label,
        checked: false,
        custom: true,
      }));
      if (additions.length === 0) return curr;
      return { ...curr, checklist: [...curr.checklist, ...additions] };
    });
    onToast('Добавлены зимние пункты в чек-лист', { sev: 'ok' });
  };

  const removeChecklistItem = (id: string) => {
    updateRt((curr) => ({
      ...curr,
      checklist: curr.checklist.filter((x) => x.id !== id),
    }));
  };

  const hasWinterKitAdded = WINTER_KIT_ITEMS.every((w) => checklist.some((c) => c.id === w.id));

  const getItemLiveHint = (item: RoadTripChecklistItem): { text: string; actionLabel?: string; onAction?: () => void } | null => {
    switch (item.hintKey) {
      case 'fuel':
        return {
          text: `${fuelIsLive ? 'Бак (OBD)' : 'Бак (ручн.)'}: ${Math.round(effectiveFuelPct)}% · запас ~${rangeKm} км`,
        };
      case 'fluids':
        return coolantC != null
          ? { text: `Темп. ОЖ сейчас: ${Math.round(convTemp(coolantC, prefs.wu))} ${tempUnitLabel(prefs.wu)}` }
          : null;
      case 'tires':
        return tpmsValues.present.length > 0
          ? { text: `TPMS: ${tpmsValues.present.map((v) => v.toFixed(1)).join(' / ')} бар` }
          : null;
      case 'offline':
        if (offlineMapInfo.hasArchive || offlineMapInfo.tilesCount > 0) {
          return {
            text: offlineMapInfo.hasArchive
              ? `Офлайн-карта: ${offlineMapInfo.name || 'PMTiles готов'}`
              : `В кэше ${offlineMapInfo.tilesCount} тайлов карты`,
          };
        }
        return {
          text: 'Офлайн-карта не загружена',
          actionLabel: 'Скачать',
          onAction: onOpenOfflineMaps,
        };
      default:
        return null;
    }
  };

  const renderCheckIcon = (kind: AutoCheckCard['icon']) => {
    switch (kind) {
      case 'wrench':
        return <Wrench className="w-4 h-4" />;
      case 'ecu':
        return <Cpu className="w-4 h-4" />;
      case 'battery':
        return <CarBattery className="w-4 h-4" />;
      case 'tire':
        return <Disc className="w-4 h-4" />;
    }
  };

  const levelStyles = (lvl: CheckLevel) => {
    if (lvl === 'bad') {
      return {
        badge: 'bg-[var(--bad)]/15 text-[var(--bad)] border-[var(--bad)]/30',
        card: 'border-[var(--bad)]/30 hover:border-[var(--bad)]/60',
      };
    }
    if (lvl === 'warn') {
      return {
        badge: 'bg-[var(--warn)]/15 text-[var(--warn)] border-[var(--warn)]/30',
        card: 'border-[var(--bd)] hover:border-[var(--warn)]/50',
      };
    }
    return {
      badge: 'bg-[var(--ok)]/15 text-[var(--ok)] border-[var(--ok)]/30',
      card: 'border-[var(--bd)] hover:border-[var(--ok)]/50',
    };
  };

  return (
    <div
      className="anim-backdrop fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-2 md:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Помощник перед дальней дорогой"
        className="anim-modal w-full max-w-6xl h-[93dvh] max-h-full rounded-3xl bg-[var(--panel)] border border-[var(--bd)] shadow-2xl flex flex-col overflow-hidden"
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-3 px-4 md:px-6 py-3.5 border-b border-[var(--bd)] shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <span className="w-10 h-10 rounded-xl bg-[var(--blue)]/15 text-[var(--blue)] grid place-items-center shrink-0">
              <Compass className="w-5 h-5" />
            </span>
            <div className="min-w-0">
              <h3 className="text-base md:text-lg font-semibold truncate">Подготовка к дальней дороге</h3>
              <span className="text-xs text-[var(--muted)] truncate block">
                Проверка авто, прогноз погоды и чек-лист перед выездом
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Закрыть помощник"
            className="grid place-items-center w-11 h-11 rounded-xl bg-[var(--panel2)] hover:opacity-80 shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div ref={scrollRef} className="flex-1 min-h-0 overflow-y-auto p-3.5 md:p-5 space-y-3.5">
          {/* Top Row: Readiness Ring + Fuel/Route Estimator side-by-side */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-[minmax(290px,0.88fr)_1.12fr] gap-3.5 items-stretch">
            {/* Readiness Hero Card */}
            <div className="p-4 md:p-5 rounded-2xl bg-[var(--panel2)] border border-[var(--bd)] flex flex-col items-center text-center justify-center">
              <div className="relative w-28 h-28 md:w-32 md:h-32 grid place-items-center mb-2.5">
                <svg viewBox="0 0 128 128" className="w-full h-full -rotate-90" aria-hidden="true">
                  <circle
                    cx="64"
                    cy="64"
                    r={ringR}
                    fill="none"
                    stroke="var(--bd)"
                    strokeWidth="9"
                    opacity="0.65"
                  />
                  <circle
                    cx="64"
                    cy="64"
                    r={ringR}
                    fill="none"
                    stroke={ringColor}
                    strokeWidth="9"
                    strokeLinecap="round"
                    strokeDasharray={ringC}
                    strokeDashoffset={dashOffset}
                    style={{ transition: 'stroke-dashoffset 0.35s ease, stroke 0.25s ease' }}
                  />
                </svg>
                <div className="absolute inset-0 flex flex-col items-center justify-center">
                  <RoadEmblemSvg
                    className={`w-6 h-6 mb-1 ${
                      autoBadCount > 0
                        ? 'text-[var(--bad)]'
                        : readyCount === totalItemsCount
                        ? 'text-[var(--ok)]'
                        : 'text-[var(--warn)]'
                    }`}
                  />
                  <span className="text-xs font-semibold tabular-nums text-[var(--text)]">
                    {readyCount} из {totalItemsCount}
                  </span>
                </div>
              </div>

              <h4 className="text-lg md:text-xl font-bold tracking-tight text-[var(--text)]">{readinessTitle}</h4>
              <p className="text-xs text-[var(--muted)] mt-1 max-w-[260px] leading-relaxed">{readinessDesc}</p>

              <div className="mt-3.5 flex flex-wrap items-center justify-center gap-2 text-xs font-medium">
                <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[var(--panel)] border border-[var(--bd)] text-[var(--ok)] tabular-nums">
                  <span className="w-2 h-2 rounded-full bg-[var(--ok)]" />
                  В норме {autoOkCount}
                </span>
                <span
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[var(--panel)] border border-[var(--bd)] tabular-nums ${
                    autoBadCount > 0 ? 'text-[var(--bad)]' : 'text-[var(--warn)]'
                  }`}
                >
                  <span
                    className={`w-2 h-2 rounded-full ${autoBadCount > 0 ? 'bg-[var(--bad)]' : 'bg-[var(--warn)]'}`}
                  />
                  Внимание {autoWarnCount + autoBadCount}
                </span>
              </div>
            </div>

            {/* Extended Helper: Fuel & Route Autonomy Calculator */}
            <div className="p-4 md:p-5 rounded-2xl bg-[var(--panel2)] border border-[var(--bd)] flex flex-col justify-between gap-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <Fuel className="w-4 h-4 text-[var(--blue)] shrink-0" />
                  <span className="text-sm font-semibold truncate">Расчёт трассы и АЗС</span>
                </div>
                <span className="text-xs font-bold tabular-nums text-[var(--blue)]">
                  запас ~{rangeKm} км
                </span>
              </div>

              {!fuelIsLive && (
                <div className="space-y-1">
                  <div className="flex items-center justify-between text-xs text-[var(--muted)]">
                    <span>Топливо в баке (вручную)</span>
                    <b className="text-[var(--text)] tabular-nums">
                      {Math.round(effectiveFuelPct)}% · {Math.round(litersInTank)} л
                    </b>
                  </div>
                  <input
                    type="range"
                    min={5}
                    max={100}
                    step={5}
                    value={effectiveFuelPct}
                    aria-label="Уровень топлива в баке"
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      updateRt((curr) => ({ ...curr, manualFuelPct: val }));
                    }}
                    className="w-full accent-[var(--blue)] h-3 rounded-lg cursor-pointer"
                  />
                </div>
              )}

              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs text-[var(--muted)]">Планируемый маршрут (км)</span>
                  <NumericInput
                    value={plannedKm}
                    min={20}
                    max={10000}
                    fallback={400}
                    ariaLabel="Планируемый маршрут (км)"
                    onCommit={(v) => updateRt((curr) => ({ ...curr, plannedDistanceKm: v }))}
                    className="w-20 min-h-[38px] px-2 py-1 rounded-lg bg-[var(--field)] border border-[var(--bd)] text-xs font-bold text-right tabular-nums"
                  />
                </div>
                <div className="grid grid-cols-4 gap-1.5">
                  {DISTANCE_PRESETS.map((d) => (
                    <button
                      key={d}
                      type="button"
                      onClick={() => updateRt((curr) => ({ ...curr, plannedDistanceKm: d }))}
                      className={`min-h-[42px] py-2 rounded-lg text-xs font-semibold tabular-nums transition-colors ${
                        plannedKm === d
                          ? 'bg-[var(--blue)] text-[var(--onb)]'
                          : 'bg-[var(--panel)] text-[var(--muted)] hover:text-[var(--text)]'
                      }`}
                    >
                      {d}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2 text-xs">
                <div className="p-2.5 rounded-xl bg-[var(--panel)] border border-[var(--bd)]/60">
                  <span className="block text-xs text-[var(--muted)]">Дозаправки</span>
                  <b
                    className={`block font-semibold tabular-nums ${
                      refuelStops === 0 ? 'text-[var(--ok)]' : 'text-[var(--warn)]'
                    }`}
                  >
                    {refuelStops === 0 ? 'Без АЗС' : `~${refuelStops} АЗС`}
                  </b>
                  <span className="block text-xs text-[var(--muted)] tabular-nums">
                    ~{neededLiters} л ({avgCons.toFixed(1)} л/100)
                  </span>
                </div>
                <div className="p-2.5 rounded-xl bg-[var(--panel)] border border-[var(--bd)]/60">
                  <span className="block text-xs text-[var(--muted)]">Время и бюджет</span>
                  <b className="block font-semibold tabular-nums">
                    ~{estHours >= 1 ? `${estHours.toFixed(1)} ч` : `${Math.round(estHours * 60)} мин`}
                  </b>
                  <span className="block text-xs text-[var(--muted)] tabular-nums truncate">
                    {estFuelCost !== null
                      ? `~${estFuelCost.toLocaleString('ru-RU')} ${getCurrencySymbol(prefs.currency)}`
                      : estHours >= 2.5
                      ? 'Отдых каждые 2–3 ч'
                      : 'При ~85 км/ч'}
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* Middle Row: 4 Automatic Vehicle Readiness Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
            {autoChecks.map((card) => {
              const st = levelStyles(card.level);
              return (
                <button
                  key={card.id}
                  type="button"
                  onClick={card.onClick}
                  className={`group p-3.5 rounded-2xl bg-[var(--panel2)] border ${st.card} flex items-center gap-3 text-left transition-all active:scale-[0.99] min-h-[68px]`}
                >
                  <span className={`w-10 h-10 rounded-xl border grid place-items-center shrink-0 ${st.badge}`}>
                    {renderCheckIcon(card.icon)}
                  </span>
                  <div className="min-w-0 flex-1">
                    <b className="block text-sm font-semibold text-[var(--text)] truncate">{card.title}</b>
                    <span className="block text-xs text-[var(--muted)] truncate mt-0.5">{card.subtitle}</span>
                  </div>
                  <ChevronRight className="w-4 h-4 text-[var(--muted)] opacity-50 group-hover:opacity-100 shrink-0 transition-opacity" />
                </button>
              );
            })}
          </div>

          {/* Weather & Road Condition Card */}
          <div className="p-4 rounded-2xl bg-[var(--panel2)] border border-[var(--bd)] flex flex-col justify-between gap-3.5">
                {!wx || !wxView || !wxInfo ? (
                  <div className="py-8 flex flex-col items-center justify-center text-center gap-3">
                    <p className="text-sm text-[var(--muted)]">
                      Прогноз погоды по маршруту пока не загружен или нет подключения к сети.
                    </p>
                    <button
                      type="button"
                      onClick={onRefreshWeather}
                      className="px-4 py-2.5 rounded-xl bg-[var(--blue)] text-[var(--onb)] text-sm font-medium inline-flex items-center gap-2"
                    >
                      <RefreshCw className="w-4 h-4" /> Загрузить прогноз
                    </button>
                  </div>
                ) : (
                  <>
                    {/* Weather Header */}
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <WxIcon kind={wxInfo[0]} strokeWidth={1.75} className="w-10 h-10 shrink-0" />
                        <div className="flex items-baseline gap-2.5 min-w-0">
                          <span className="text-3xl font-bold tabular-nums leading-none">
                            {fmtDeg(wxView.cur.t, prefs.wu, false)}
                          </span>
                          <div className="min-w-0">
                            <b className="block text-sm font-semibold truncate">{wxInfo[1]}</b>
                            <span className="block text-xs text-[var(--muted)] truncate">
                              {wx.city}
                              {todayMinMax
                                ? ` · от ${fmtDeg(todayMinMax.lo, prefs.wu)} до ${fmtDeg(todayMinMax.hi, prefs.wu)}`
                                : ''}
                              {` · ${formatWeatherUpdated(wx, wxFailed)}`}
                            </span>
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        {iceOrBadWarn ? (
                          <div
                            className={`px-3 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 border ${
                              iceOrBadWarn.sev === 'bad'
                                ? 'bg-[var(--bad)]/15 text-[var(--bad)] border-[var(--bad)]/30'
                                : 'bg-[var(--warn)]/12 text-[var(--warn)] border-[var(--warn)]/25'
                            }`}
                          >
                            {iceOrBadWarn.ic === 'ice' ? (
                              <ThermometerSnowflake className="w-3.5 h-3.5 shrink-0" />
                            ) : (
                              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                            )}
                            <span>
                              {iceOrBadWarn.ic === 'ice'
                                ? 'Возможен гололёд сейчас'
                                : wxDrive?.roadAlert || iceOrBadWarn.t}
                            </span>
                          </div>
                        ) : (
                          <div className="px-3 py-1.5 rounded-xl text-xs font-semibold bg-[var(--ok)]/12 text-[var(--ok)] border border-[var(--ok)]/25">
                            Дорожные условия в норме
                          </div>
                        )}
                        <button
                          type="button"
                          onClick={onRefreshWeather}
                          title="Обновить погоду"
                          aria-label="Обновить погоду"
                          className="grid place-items-center w-11 h-11 rounded-xl bg-[var(--panel)] border border-[var(--bd)] text-[var(--muted)] hover:text-[var(--text)] transition-colors"
                        >
                          <RefreshCw className="w-4 h-4" />
                        </button>
                      </div>
                    </div>

                    {/* 6-Hour Forecast Strip */}
                    <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
                      {hourlySlots.map((slot, idx) => {
                        const slotInfo = weatherCodeToInfo(slot.c, slot.day, slot.w);
                        const hasPrecip = typeof slot.p === 'number' && slot.p >= 0.05;
                        const precipLabel =
                          typeof slot.p === 'number'
                            ? hasPrecip
                              ? `${slot.p.toFixed(1)} мм`
                              : 'сухо'
                            : '—';
                        const windVal =
                          typeof slot.w === 'number' ? fmtWind(slot.w) : '—';
                        const humVal =
                          typeof slot.hmd === 'number' ? `${Math.round(slot.hmd)}%` : '—';

                        return (
                          <div
                            key={slot.key}
                            className={`px-2 py-2.5 rounded-xl border flex flex-col items-center text-center gap-1.5 ${
                              idx === 0
                                ? 'bg-[var(--panel)] border-[var(--warn)]/35'
                                : 'bg-[var(--panel)]/80 border-[var(--bd)]/60'
                            }`}
                          >
                            <span className="text-xs text-[var(--muted)] tabular-nums leading-none">
                              {slot.label}
                            </span>
                            <WxIcon kind={slotInfo[0]} className="w-6 h-6 my-0.5" />
                            <b className="text-base font-bold tabular-nums leading-none">
                              {fmtDeg(slot.t, prefs.wu)}
                            </b>

                            <div className="w-full pt-1 border-t border-[var(--bd)]/50 space-y-1 text-xs text-[var(--muted)] tabular-nums leading-none">
                              <div className="flex items-center justify-center gap-1">
                                <Droplets
                                  className={`w-3 h-3 shrink-0 ${
                                    hasPrecip ? 'text-[var(--blue)]' : 'text-[var(--muted)]/60'
                                  }`}
                                />
                                <span className={hasPrecip ? 'text-[var(--text)]' : ''}>{precipLabel}</span>
                              </div>
                              <div className="flex items-center justify-center gap-1">
                                <Wind className="w-3 h-3 text-[var(--blue)] shrink-0" />
                                <span>{windVal}</span>
                              </div>
                              <div className="flex items-center justify-center gap-1">
                                <span className="opacity-85">влажн.</span>
                                <span>{humVal}</span>
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </>
                )}
          </div>

          {/* Bottom Full-Width Checklist */}
          <section className="rounded-2xl bg-[var(--panel2)] border border-[var(--bd)] overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2.5 px-4 py-3 border-b border-[var(--bd)]">
              <div className="flex items-baseline gap-2 min-w-0">
                <h4 className="text-sm md:text-base font-semibold">Взять с собой и проверить</h4>
                <span className="text-xs text-[var(--muted)]">перед выездом</span>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {isColdConditions && !hasWinterKitAdded && (
                  <button
                    type="button"
                    onClick={addWinterKit}
                    className="min-h-[42px] px-3 py-1.5 rounded-xl bg-[var(--blue)]/12 text-[var(--blue)] border border-[var(--blue)]/25 text-xs font-medium inline-flex items-center gap-1.5 hover:opacity-90"
                  >
                    <Snowflake className="w-3.5 h-3.5" /> Зимний набор
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setAddingItem((v) => !v)}
                  className="min-h-[42px] px-3 py-1.5 rounded-xl bg-[var(--panel)] border border-[var(--bd)] text-xs font-medium inline-flex items-center gap-1.5 hover:border-[var(--blue)] transition-colors"
                >
                  <Plus className="w-3.5 h-3.5 text-[var(--blue)]" /> Добавить пункт
                </button>
                <button
                  type="button"
                  onClick={resetChecklist}
                  className="min-h-[42px] px-3 py-1.5 rounded-xl bg-[var(--panel)] border border-[var(--bd)] text-xs font-semibold uppercase tracking-wide inline-flex items-center gap-1.5 hover:text-[var(--bad)] transition-colors"
                >
                  <RotateCcw className="w-3.5 h-3.5" /> Сбросить
                </button>
              </div>
            </div>

            {addingItem && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  addChecklistItem(newItemText);
                }}
                className="px-4 py-3 border-b border-[var(--bd)] bg-[var(--panel)]/60 flex flex-wrap items-center gap-2"
              >
                <input
                  type="text"
                  value={newItemText}
                  onChange={(e) => setNewItemText(e.target.value)}
                  placeholder="Например: зарядка, термос, наличные на трассу..."
                  maxLength={140}
                  autoFocus
                  className="flex-1 min-w-[200px] px-3.5 py-2 rounded-xl bg-[var(--field)] border border-[var(--bd)] text-sm focus:outline-none focus:border-[var(--blue)]"
                />
                <button
                  type="submit"
                  className="px-4 py-2 rounded-xl bg-[var(--blue)] text-[var(--onb)] text-xs font-semibold"
                >
                  Добавить
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAddingItem(false);
                    setNewItemText('');
                  }}
                  className="px-3 py-2 rounded-xl bg-[var(--panel2)] text-xs text-[var(--muted)]"
                >
                  Отмена
                </button>
              </form>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 divide-y md:divide-y-0 md:gap-px bg-[var(--bd)]/40">
              {checklist.map((item) => {
                const liveHint = getItemLiveHint(item);
                return (
                  <div
                    key={item.id}
                    className="bg-[var(--panel2)] px-4 py-3 flex items-center gap-3 min-h-[60px] hover:bg-[var(--panel)]/50 transition-colors"
                  >
                    <button
                      type="button"
                      onClick={() => toggleChecklistItem(item.id)}
                      aria-pressed={item.checked}
                      className="flex items-center gap-3 flex-1 min-w-0 text-left py-0.5"
                    >
                      <span
                        className={`w-6 h-6 rounded-full grid place-items-center shrink-0 transition-all border ${
                          item.checked
                            ? 'bg-[#2dd4bf] border-[#2dd4bf] text-[#052e2b]'
                            : 'border-[var(--muted)]/50 bg-transparent text-transparent'
                        }`}
                      >
                        <Check className="w-3.5 h-3.5" strokeWidth={3} />
                      </span>
                      <div className="min-w-0 flex-1">
                        <span
                          className={`block text-xs md:text-sm leading-snug transition-colors ${
                            item.checked ? 'line-through text-[var(--muted)]' : 'text-[var(--text)] font-medium'
                          }`}
                        >
                          {item.label}
                        </span>
                        {liveHint && !item.checked && (
                          <span className="block text-xs text-[var(--muted)] mt-0.5 truncate tabular-nums">
                            {liveHint.text}
                          </span>
                        )}
                      </div>
                    </button>

                    {liveHint?.actionLabel && liveHint.onAction && !item.checked && (
                      <button
                        type="button"
                        onClick={liveHint.onAction}
                        className="min-h-[44px] px-3 py-1.5 rounded-lg bg-[var(--blue)]/15 text-[var(--blue)] text-xs font-semibold inline-flex items-center gap-1 shrink-0 hover:bg-[var(--blue)]/25"
                      >
                        <MapPin className="w-3.5 h-3.5" />
                        {liveHint.actionLabel}
                      </button>
                    )}

                    {item.custom && (
                      <button
                        type="button"
                        onClick={() => removeChecklistItem(item.id)}
                        aria-label="Удалить пункт"
                        title="Удалить пункт"
                        className="grid place-items-center w-11 h-11 rounded-lg text-[var(--muted)] hover:text-[var(--bad)] hover:bg-[var(--panel)] shrink-0"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
};
