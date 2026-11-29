import React, { useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CarBattery,
  CheckCircle2,
  CloudFog,
  CloudLightning,
  CloudOff,
  CloudRain,
  CloudSnow,
  Disc,
  Droplets,
  Info,
  Moon,
  ShieldCheck,
  Sun,
  Sunrise,
  Sunset,
  Thermometer,
  ThermometerSnowflake,
  Wind,
  Wrench,
} from 'lucide-react';
import type { AlertItem } from '../types/launcher';

export interface TickerBriefingItem {
  sev: 'bad' | 'warn' | 'ok' | 'info';
  ic: string;
  t: string;
  s?: string;
  lines?: { t: string; s?: string }[];
  target?: 'alerts' | 'telemetry' | 'wx';
}

interface NotificationTickerProps {
  alerts: AlertItem[];
  hasWeather: boolean;
  briefingItem?: TickerBriefingItem | null;
  roadStatus?: TickerBriefingItem | null;
  flashMessage: { sev: 'bad' | 'warn' | 'ok' | 'info'; ic: string; t: string; s?: string } | null;
  onTap: (firstAlert?: AlertItem, target?: 'alerts' | 'telemetry' | 'wx') => void;
}

export const AlertMessageIcon: React.FC<{ ic: string; className?: string }> = ({
  ic,
  className = 'w-7 h-7',
}) => {
  switch (ic) {
    case 'greeting-morning':
      return <Sunrise className={className} />;
    case 'greeting-day':
      return <Sun className={className} />;
    case 'greeting-evening':
      return <Sunset className={className} />;
    case 'greeting-night':
      return <Moon className={className} />;
    case 'systems':
      return <Activity className={className} />;
    case 'thunder':
      return <CloudLightning className={className} />;
    case 'ice':
      return <ThermometerSnowflake className={className} />;
    case 'snow':
      return <CloudSnow className={className} />;
    case 'rain':
      return <CloudRain className={className} />;
    case 'fog':
      return <CloudFog className={className} />;
    case 'wind':
      return <Wind className={className} />;
    case 'bolt':
    case 'battery':
      return <CarBattery className={className} />;
    case 'temp':
      return <Thermometer className={className} />;
    case 'oil':
      return <Droplets className={className} />;
    case 'wrench':
      return <Wrench className={className} />;
    case 'tire':
      return <Disc className={className} />;
    case 'alert':
      return <AlertTriangle className={className} />;
    case 'check':
      return <CheckCircle2 className={className} />;
    case 'road':
      return <ShieldCheck className={className} />;
    case 'cloud':
      return <CloudOff className={className} />;
    default:
      return <Info className={className} />;
  }
};

export const NotificationTicker: React.FC<NotificationTickerProps> = ({
  alerts,
  hasWeather,
  briefingItem,
  roadStatus,
  flashMessage,
  onTap,
}) => {
  const [scrambleText, setScrambleText] = useState<string>('');

  const topAlert = alerts[0];
  const display: {
    sev: 'bad' | 'warn' | 'ok' | 'info';
    ic: string;
    lines: { t: string; s?: string }[];
    tapAlert?: AlertItem;
    tapTarget?: 'alerts' | 'telemetry' | 'wx';
  } = flashMessage
    ? {
        sev: flashMessage.sev,
        ic: flashMessage.ic,
        lines: [{ t: flashMessage.t, s: flashMessage.s || '' }],
      }
    : briefingItem
    ? {
        sev: briefingItem.sev,
        ic: briefingItem.ic,
        lines:
          briefingItem.lines && briefingItem.lines.length > 0
            ? briefingItem.lines
            : [{ t: briefingItem.t, s: briefingItem.s || '' }],
        tapTarget: briefingItem.target,
      }
    : alerts.length > 0
    ? {
        sev: topAlert.sev,
        ic: topAlert.ic,
        lines:
          alerts.length >= 2
            ? alerts.slice(0, 2).map((a, idx) => ({
                t: a.t,
                s: idx === 1 && alerts.length > 2 ? `${a.s} · +${alerts.length - 2}` : a.s,
              }))
            : [
                { t: topAlert.t, s: topAlert.s },
                ...(roadStatus ? [{ t: roadStatus.t, s: roadStatus.s || '' }] : []),
              ],
        tapAlert: topAlert,
      }
    : roadStatus
    ? {
        sev: roadStatus.sev,
        ic: roadStatus.ic,
        lines:
          roadStatus.lines && roadStatus.lines.length > 0
            ? roadStatus.lines
            : [{ t: roadStatus.t, s: roadStatus.s || '' }],
        tapTarget: roadStatus.target,
      }
    : hasWeather
    ? {
        sev: 'ok',
        ic: 'road',
        lines: [{ t: 'Дорога безопасна', s: 'Погодных и технических предупреждений нет' }],
        tapTarget: 'wx',
      }
    : {
        sev: 'info',
        ic: 'cloud',
        lines: [{ t: 'Дорожная обстановка', s: 'Прогноз не загружен · нажмите для обновления' }],
        tapTarget: 'wx',
      };

  const primaryTitle = display.lines[0]?.t || '';

  useEffect(() => {
    const glyphs = 'АБВГДЕЖЗИКЛМНОПРСТУФХЦЧШЭЮЯ0123456789';
    let step = 0;
    const total = Math.min(18, Math.max(8, primaryTitle.length));
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setScrambleText(primaryTitle);
      return;
    }
    const id = setInterval(() => {
      step++;
      if (step >= total) {
        clearInterval(id);
        setScrambleText(primaryTitle);
        return;
      }
      const reveal = Math.floor((primaryTitle.length * step) / total);
      let out = '';
      for (let i = 0; i < primaryTitle.length; i++) {
        const c = primaryTitle[i];
        out += i < reveal || /\s/.test(c) ? c : glyphs[Math.floor(Math.random() * glyphs.length)];
      }
      setScrambleText(out);
    }, 28);
    return () => clearInterval(id);
  }, [primaryTitle]);

  const colorClass =
    display.sev === 'bad'
      ? 'text-[#ff5b5b]'
      : display.sev === 'warn'
      ? 'text-[#f5c02e]'
      : display.sev === 'ok'
      ? 'text-[#34c759]'
      : 'text-[var(--blue)]';

  return (
    <button
      onClick={() => onTap(display.tapAlert, display.tapTarget)}
      className="panel-surface anim-slide-up anim-delay-3 w-full min-h-[74px] lg:min-h-[78px] px-4 py-2.5 flex items-center gap-3.5 text-left hover:bg-[var(--panel2)]/70 transition-colors overflow-hidden"
      aria-label="Уведомления"
    >
      <span key={display.ic} className={`anim-value-swap shrink-0 ${colorClass}`}>
        <AlertMessageIcon ic={display.ic} className="w-7 h-7" />
      </span>
      <div className="min-w-0 flex-1 flex flex-col gap-0.5">
        {display.lines.map((line, i) => (
          <div
            key={`${i}-${line.t}`}
            className={`flex items-baseline gap-2 min-w-0 whitespace-nowrap overflow-hidden ${i > 0 ? 'anim-fade-in' : ''}`}
          >
            <b className="text-sm lg:text-base font-semibold text-[var(--text)] truncate">
              {i === 0 ? scrambleText || line.t : line.t}
            </b>
            {line.s && <span className="text-xs lg:text-sm text-[var(--muted)] truncate">{line.s}</span>}
          </div>
        ))}
      </div>
    </button>
  );
};
