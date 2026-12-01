import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  CarBattery,
  Check,
  Disc3,
  Droplets,
  ExternalLink,
  FileText,
  Flame,
  FolderOpen,
  Fuel,
  Gauge,
  LayoutGrid,
  Leaf,
  Maximize2,
  Minimize2,
  Navigation,
  Pause,
  Play,
  Radio,
  RotateCcw,
  SkipBack,
  SkipForward,
  SlidersHorizontal,
  Sparkles,
  Thermometer,
  Wind,
} from 'lucide-react';
import { TPMS_WHEEL_KEYS, obdManager } from '../services/obdService';
import { useSmoothAngle, useSmoothNumber } from '../hooks/useSmoothValue';
import type { AudioTrack, ObdChartPidKey, ObdStateSnapshot, Prefs, TripState, WeatherData, WidgetKind } from '../types/launcher';
import { resetEcoStats, updateAndGetEcoStats } from '../utils/ecoAnalyzer';
import { convTemp, fmtDeg, fmtDuration, fmtHour, fmtTime, fmtTrackTime, fmtWind, tempUnitLabel } from '../utils/format';
import { OBD_CHART_PID_KEYS, WIDGET_CATALOG, normalizeObdChartPid } from '../utils/storage';
import { getWeatherView, weatherCodeToInfo } from '../utils/weather';
import { MusicVisualizer, type VisualizerVariant } from './MusicVisualizer';
import { formatTpmsPressure, tpmsUnitText } from './TpmsModal';
import { WxIcon } from './WxIcon';

interface WidgetPanelProps {
  prefs: Prefs;
  now: Date;
  speedKmh: number;
  obd: ObdStateSnapshot;
  trip: TripState;
  wx: WeatherData | null;
  headingDeg: number | null;
  headingSource: 'gps' | 'sensor' | 'none';
  music: {
    currentTrack: AudioTrack | null;
    playing: boolean;
    currentTime: number;
    duration: number;
    progressPct: number;
    needsMediaPermission?: boolean;
    onOpenSourceApp?: () => void;
    onGrantMediaAccess?: () => void;
    onTogglePlay: () => void;
    onPrev: () => void;
    onNext: () => void;
    onSeekRatio: (ratio: number) => void;
    onPickFiles: () => void;
    getFrequencyData?: (out: Uint8Array<ArrayBuffer>) => boolean;
  };
  expanded?: boolean;
  onToggleExpand?: () => void;
  onSelectWidget: (kind: WidgetKind, skin?: string) => void;
  onSelectChartPid?: (pid: ObdChartPidKey) => void;
  onResetTrip: () => void;
  onOpenTpmsModal: () => void;
  onOpenWeather: () => void;
  onOpenTelemetry: () => void;
  onOpenPdfReport?: () => void;
}

const WIDGET_ORDER: WidgetKind[] = ['speed', 'rpm', 'trip', 'car', 'eco', 'weather', 'music', 'compass', 'tpms', 'oil'];
const SMAX = 240;
const SA0 = -225;
const SSW = 270;
const NA = 135;

function cardinalRu(deg: number): string {
  const dirs = ['С', 'СВ', 'В', 'ЮВ', 'Ю', 'ЮЗ', 'З', 'СЗ'];
  return dirs[Math.round((((deg % 360) + 360) % 360) / 45) % 8];
}

function spt(a: number, r: number): [number, number] {
  const rad = (a * Math.PI) / 180;
  return [100 + r * Math.cos(rad), 100 + r * Math.sin(rad)];
}

function sarc(v: number, r = 85): string {
  const clamped = Math.max(0, Math.min(SMAX, v));
  const a = SA0 + (SSW * clamped) / SMAX;
  const [x0, y0] = spt(SA0, r);
  const [x1, y1] = spt(a, r);
  const large = (SSW * clamped) / SMAX > 180 ? 1 : 0;
  return `M${x0.toFixed(2)} ${y0.toFixed(2)}A${r} ${r} 0 ${large} 1 ${x1.toFixed(2)} ${y1.toFixed(2)}`;
}

function npt(f: number, r: number): [number, number] {
  const a = ((NA + 270 * f) * Math.PI) / 180;
  return [200 + r * Math.cos(a), 190 + r * Math.sin(a)];
}

function narc(f: number, r: number, f0 = 0): string {
  const a = npt(f0, r);
  const b = npt(f, r);
  const large = 270 * (f - f0) > 180 ? 1 : 0;
  return `M${a[0].toFixed(1)} ${a[1].toFixed(1)}A${r} ${r} 0 ${large} 1 ${b[0].toFixed(1)} ${b[1].toFixed(1)}`;
}

function speedTag(spd: number): { cls: string; text: string } {
  if (spd >= 110) return { cls: 'bg-[rgba(255,90,95,0.18)] text-[#ff5a5f]', text: 'Высокая' };
  if (spd >= 60) return { cls: 'bg-[rgba(245,166,35,0.18)] text-[#f5a623]', text: 'Средняя' };
  return { cls: 'bg-[rgba(76,195,111,0.18)] text-[#4cc36f]', text: 'Норма' };
}

const AreaSpark: React.FC<{ data: number[]; className?: string }> = ({ data, className }) => {
  const vs = data.filter((x) => Number.isFinite(x));
  if (vs.length < 2) return null;
  const lo = Math.min(...vs);
  const hi = Math.max(...vs);
  const rg = hi - lo || 1;
  const linePath = vs
    .map(
      (x, j) =>
        `${j ? 'L' : 'M'}${((j * 200) / (vs.length - 1)).toFixed(1)} ${(55 - ((x - lo) / rg) * 48).toFixed(1)}`
    )
    .join('');
  const areaPath = `${linePath}L200 60L0 60Z`;

  return (
    <svg
      viewBox="0 0 200 60"
      preserveAspectRatio="none"
      className={className || 'absolute left-0 right-0 bottom-0 w-full h-[55%] pointer-events-none'}
      aria-hidden="true"
    >
      <path d={areaPath} fill="#7c6cf0" fillOpacity="0.2" />
      <path
        d={linePath}
        fill="none"
        stroke="#7c6cf0"
        strokeWidth="2.5"
        vectorEffect="non-scaling-stroke"
        strokeLinejoin="round"
        strokeLinecap="round"
      />
    </svg>
  );
};

const SpeedRuler: React.FC<{ speed: number }> = ({ speed }) => {
  const v = Math.max(0, Math.min(240, speed));
  const blueEnd = Math.min(v, 200);
  const redEnd = Math.max(200, v);
  const ticks = Array.from({ length: 25 }, (_, i) => i * 10);

  return (
    <svg
      viewBox="0 0 240 16"
      preserveAspectRatio="none"
      className="w-full h-[1.1rem] mt-1 block shrink-0 text-[var(--muted)]"
      aria-hidden="true"
    >
      {ticks.map((val) => {
        const major = val % 50 === 0;
        const red = val >= 200;
        return (
          <line
            key={val}
            x1={val}
            x2={val}
            y1={major ? 0 : 3}
            y2={7}
            stroke={red ? '#ff5a5f' : 'currentColor'}
            strokeOpacity={red || major ? 0.9 : 0.45}
            strokeWidth={major ? 2 : 1}
            vectorEffect="non-scaling-stroke"
          />
        );
      })}
      <line x1="0" x2="240" y1="12" y2="12" stroke="var(--track)" strokeWidth="4" vectorEffect="non-scaling-stroke" />
      <line x1="0" x2={blueEnd} y1="12" y2="12" stroke="#4f8bff" strokeWidth="4" vectorEffect="non-scaling-stroke" />
      {redEnd > 200 && (
        <line x1="200" x2={redEnd} y1="12" y2="12" stroke="#ff5a5f" strokeWidth="4" vectorEffect="non-scaling-stroke" />
      )}
    </svg>
  );
};

const FuelTankWave: React.FC<{ fuelPct: number | null }> = ({ fuelPct }) => {
  const clamped = fuelPct !== null ? Math.max(0, Math.min(100, fuelPct)) : null;
  const offsetY = (100 * (1 - (clamped ?? 0) / 100)).toFixed(1);

  return (
    <span className="relative flex-1 min-h-[2.6rem] mt-1 block rounded-xl overflow-hidden isolate bg-[var(--track)]">
      <svg
        viewBox="0 0 200 100"
        preserveAspectRatio="none"
        role="img"
        aria-label="Уровень топлива"
        className="wfuel absolute inset-0 w-full h-full block"
      >
        <g className="wfb">
          <g className="wfl" style={{ transform: `translateY(${offsetY}px)` }}>
            <path className="wfw wfw-b" d="M0 0Q50 -9 100 0T200 0T300 0T400 0V260H0Z" fill="#f5a623" />
            <path className="wfw" d="M0 0Q50 -9 100 0T200 0T300 0T400 0V260H0Z" fill="#f5a623" />
          </g>
        </g>
      </svg>
      <span
        className="absolute inset-0 grid place-items-center text-xl md:text-2xl font-bold text-[var(--text)] tabular-nums pointer-events-none"
        style={{ textShadow: '0 1px 3px rgba(0, 0, 0, 0.35)' }}
      >
        {clamped !== null ? `${Math.round(clamped)}%` : '—'}
      </span>
    </span>
  );
};

interface NeonDialProps {
  valueText: string;
  unit: string;
  caption: string;
  maxLabel: string;
  fraction: number;
  redThreshold?: number;
  tickCount: number;
  majorStep: number;
  gradId: string;
}

const NeonDial: React.FC<NeonDialProps> = ({
  valueText,
  unit,
  caption,
  maxLabel,
  fraction,
  redThreshold = 0,
  tickCount,
  majorStep,
  gradId,
}) => {
  const f = Math.max(0, Math.min(1, fraction || 0));
  const valueArc = f > 0.003 ? narc(f, 140) : '';
  const knob = npt(f, 140);

  let minorPath = '';
  let majorPath = '';
  let redPath = '';
  for (let i = 0; i <= tickCount; i++) {
    const tf = i / tickCount;
    const isMajor = i % majorStep === 0;
    const p = npt(tf, isMajor ? 104 : 112);
    const q = npt(tf, 122);
    const seg = `M${p[0].toFixed(1)} ${p[1].toFixed(1)}L${q[0].toFixed(1)} ${q[1].toFixed(1)}`;
    if (redThreshold > 0 && tf >= redThreshold) redPath += seg;
    else if (isMajor) majorPath += seg;
    else minorPath += seg;
  }

  return (
    <svg viewBox="0 0 400 360" className="flex-1 min-h-0 w-full" role="img" aria-label={caption}>
      <defs>
        <linearGradient id={gradId} x1="0" y1="1" x2="1" y2="0">
          <stop offset="0" stopColor="#22d3ee" />
          <stop offset="1" stopColor="#4f8bff" />
        </linearGradient>
      </defs>
      <path d={narc(1, 140)} fill="none" stroke="var(--track)" strokeWidth="14" strokeLinecap="round" />
      {redThreshold > 0 && (
        <path d={narc(1, 158, redThreshold)} fill="none" stroke="#e5484d" strokeWidth="4" strokeLinecap="round" />
      )}
      {minorPath && <path d={minorPath} stroke="var(--dim)" strokeWidth="2" strokeLinecap="round" />}
      {majorPath && <path d={majorPath} stroke="var(--muted)" strokeWidth="4" strokeLinecap="round" />}
      {redPath && <path d={redPath} stroke="#e5484d" strokeWidth="3" strokeLinecap="round" />}
      {valueArc && (
        <path
          d={valueArc}
          fill="none"
          stroke={`url(#${gradId})`}
          strokeWidth="18"
          strokeLinecap="round"
          style={{
            filter: 'drop-shadow(0 0 10px rgba(56, 189, 248, 0.35))',
          }}
        />
      )}
      <circle cx={knob[0].toFixed(1)} cy={knob[1].toFixed(1)} r="20" fill="#7c6cf0" fillOpacity="0.4" />
      <circle cx={knob[0].toFixed(1)} cy={knob[1].toFixed(1)} r="9" fill="var(--text)" />
      <text
        x="200"
        y="206"
        textAnchor="middle"
        fontSize="76"
        fontWeight="600"
        fill="var(--text)"
        className="tabular-nums"
      >
        {valueText}
      </text>
      <text x="200" y="246" textAnchor="middle" fontSize="26" letterSpacing="4" fill="var(--muted)">
        {unit}
      </text>
      <text x="142" y="300" textAnchor="middle" fontSize="22" fill="var(--muted)">
        0
      </text>
      <text x="258" y="300" textAnchor="middle" fontSize="22" fill="var(--muted)">
        {maxLabel}
      </text>
      <text x="200" y="346" textAnchor="middle" fontSize="24" letterSpacing="6" fill="var(--muted)">
        {caption}
      </text>
    </svg>
  );
};

function renderPreviewSvg(key: string): React.ReactNode {
  switch (key) {
    case 'speed.classic':
      return (
        <svg viewBox="0 0 120 80" className="w-full h-full" aria-hidden="true">
          <circle cx="60" cy="42" r="30" fill="none" stroke="var(--track)" strokeWidth="4" />
          <path d="M28 58A34 34 0 0 1 60 8" fill="none" stroke="#4cc36f" strokeWidth="4" strokeLinecap="round" />
          <path d="M60 42 78 24" stroke="var(--text)" strokeWidth="3" strokeLinecap="round" />
          <circle cx="60" cy="42" r="4" fill="var(--text)" />
        </svg>
      );
    case 'speed.neon':
      return (
        <svg viewBox="0 0 120 80" className="w-full h-full" aria-hidden="true">
          <path d="M36 68A34 34 0 1 1 84 68" fill="none" stroke="var(--track)" strokeWidth="6" strokeLinecap="round" />
          <path d="M36 68A34 34 0 0 1 36 20" fill="none" stroke="#22d3ee" strokeWidth="6" strokeLinecap="round" />
          <text x="60" y="50" textAnchor="middle" fontSize="20" fontWeight="600" fill="var(--text)">
            63
          </text>
        </svg>
      );
    case 'speed.arc':
      return (
        <svg viewBox="0 0 120 80" className="w-full h-full" aria-hidden="true">
          <path d="M20 62A40 40 0 0 1 100 62" fill="none" stroke="var(--track)" strokeWidth="6" strokeLinecap="round" />
          <path d="M20 62A40 40 0 0 1 38 28" fill="none" stroke="#4cc36f" strokeWidth="6" strokeLinecap="round" />
          <text x="60" y="62" textAnchor="middle" fontSize="20" fontWeight="600" fill="var(--text)">
            60
          </text>
        </svg>
      );
    case 'speed.digit':
      return (
        <svg viewBox="0 0 120 80" className="w-full h-full" aria-hidden="true">
          <text x="60" y="48" textAnchor="middle" fontSize="34" fontWeight="600" fill="var(--text)">
            60
          </text>
          <rect x="16" y="60" width="88" height="5" rx="2.5" fill="var(--track)" />
          <rect x="16" y="60" width="40" height="5" rx="2.5" fill="#4cc36f" />
        </svg>
      );
    case 'rpm.neon':
      return (
        <svg viewBox="0 0 120 80" className="w-full h-full" aria-hidden="true">
          <path d="M36 68A34 34 0 1 1 84 68" fill="none" stroke="var(--track)" strokeWidth="6" strokeLinecap="round" />
          <path d="M36 68A34 34 0 0 1 36 20" fill="none" stroke="#22d3ee" strokeWidth="6" strokeLinecap="round" />
          <text x="60" y="50" textAnchor="middle" fontSize="15" fontWeight="600" fill="var(--text)">
            2915
          </text>
        </svg>
      );
    case 'rpm.digit':
      return (
        <svg viewBox="0 0 120 80" className="w-full h-full" aria-hidden="true">
          <text x="60" y="48" textAnchor="middle" fontSize="26" fontWeight="600" fill="var(--text)">
            2915
          </text>
          <rect x="16" y="60" width="88" height="5" rx="2.5" fill="var(--track)" />
          <rect x="16" y="60" width="40" height="5" rx="2.5" fill="#4cc36f" />
        </svg>
      );
    case 'trip.cards':
      return (
        <svg viewBox="0 0 120 80" className="w-full h-full" aria-hidden="true">
          <g fill="var(--track)">
            <rect x="10" y="10" width="48" height="24" rx="6" />
            <rect x="62" y="10" width="48" height="24" rx="6" />
            <rect x="10" y="40" width="48" height="24" rx="6" />
            <rect x="62" y="40" width="48" height="24" rx="6" />
          </g>
          <text x="34" y="26" textAnchor="middle" fontSize="10" fill="var(--text)">
            18.4
          </text>
          <text x="86" y="26" textAnchor="middle" fontSize="10" fill="var(--text)">
            0:24
          </text>
        </svg>
      );
    case 'trip.compact':
      return (
        <svg viewBox="0 0 120 80" className="w-full h-full" aria-hidden="true">
          <rect x="10" y="10" width="100" height="28" rx="6" fill="var(--track)" />
          <rect x="10" y="44" width="48" height="24" rx="6" fill="var(--track)" />
          <rect x="62" y="44" width="48" height="24" rx="6" fill="var(--track)" />
          <text x="38" y="29" textAnchor="middle" fontSize="13" fontWeight="600" fill="var(--text)">
            18.4 км
          </text>
        </svg>
      );
    case 'car.grid':
      return (
        <svg viewBox="0 0 120 80" className="w-full h-full" aria-hidden="true">
          <rect x="10" y="12" width="48" height="26" rx="6" fill="var(--track)" />
          <rect x="62" y="12" width="48" height="26" rx="6" fill="var(--track)" />
          <rect x="64" y="25" width="44" height="11" rx="3" fill="#f5a623" opacity="0.8" />
          <rect x="10" y="42" width="48" height="26" rx="6" fill="var(--track)" />
          <path d="M10 62 L24 55 L40 58 L58 48 V68 H10 Z" fill="#7c6cf0" opacity="0.35" />
          <rect x="62" y="42" width="48" height="26" rx="6" fill="var(--track)" />
          <path d="M62 63 L78 58 L94 52 L110 47 V68 H62 Z" fill="#7c6cf0" opacity="0.35" />
        </svg>
      );
    case 'car.six':
      return (
        <svg viewBox="0 0 120 80" className="w-full h-full" aria-hidden="true">
          <g fill="var(--track)">
            <rect x="10" y="8" width="48" height="20" rx="5" />
            <rect x="62" y="8" width="48" height="20" rx="5" />
            <rect x="10" y="32" width="48" height="20" rx="5" />
            <rect x="62" y="32" width="48" height="20" rx="5" />
            <rect x="10" y="56" width="48" height="20" rx="5" />
            <rect x="62" y="56" width="48" height="20" rx="5" />
          </g>
          <rect x="64" y="18" width="44" height="8" rx="2" fill="#f5a623" opacity="0.85" />
        </svg>
      );
    case 'car.list':
      return (
        <svg viewBox="0 0 120 80" className="w-full h-full" aria-hidden="true">
          <g fill="var(--track)">
            <rect x="12" y="10" width="96" height="12" rx="4" />
            <rect x="12" y="26" width="96" height="12" rx="4" />
            <rect x="12" y="42" width="96" height="12" rx="4" />
            <rect x="12" y="58" width="96" height="12" rx="4" />
          </g>
        </svg>
      );
    case 'eco.gauge':
      return (
        <svg viewBox="0 0 120 80" className="w-full h-full" aria-hidden="true">
          <path d="M40.1 58.7A26 26 0 1 1 79.9 58.7" fill="none" stroke="var(--track)" strokeWidth="6" strokeLinecap="round" />
          <path d="M40.1 58.7A26 26 0 1 1 84.6 50.6" fill="none" stroke="#35d66b" strokeWidth="6" strokeLinecap="round" />
          <text x="60" y="48" textAnchor="middle" fontSize="20" fontWeight="600" fill="var(--text)">
            92
          </text>
          <rect x="30" y="68" width="60" height="4" rx="2" fill="var(--track)" />
          <rect x="54" y="67" width="12" height="6" rx="3" fill="#35d66b" />
        </svg>
      );
    case 'eco.cards':
      return (
        <svg viewBox="0 0 120 80" className="w-full h-full" aria-hidden="true">
          <rect x="10" y="10" width="100" height="28" rx="6" fill="var(--track)" />
          <text x="34" y="29" textAnchor="middle" fontSize="14" fontWeight="600" fill="#35d66b">
            92
          </text>
          <path d="M56 30 L72 22 L88 25 L104 16" fill="none" stroke="#35d66b" strokeWidth="2.5" strokeLinecap="round" />
          <rect x="10" y="44" width="48" height="24" rx="6" fill="var(--track)" />
          <rect x="16" y="58" width="32" height="4" rx="2" fill="#35d66b" />
          <rect x="62" y="44" width="48" height="24" rx="6" fill="var(--track)" />
          <rect x="68" y="58" width="28" height="4" rx="2" fill="#22b8e8" />
        </svg>
      );
    case 'weather.hours':
      return (
        <svg viewBox="0 0 120 80" className="w-full h-full" aria-hidden="true">
          <text x="60" y="30" textAnchor="middle" fontSize="24" fontWeight="500" fill="var(--text)">
            24°
          </text>
          <g fill="#9aa3b8">
            <circle cx="24" cy="58" r="5" />
            <circle cx="48" cy="58" r="5" />
            <circle cx="72" cy="58" r="5" />
            <circle cx="96" cy="58" r="5" />
          </g>
        </svg>
      );
    case 'weather.days':
      return (
        <svg viewBox="0 0 120 80" className="w-full h-full" aria-hidden="true">
          <text x="60" y="28" textAnchor="middle" fontSize="22" fontWeight="500" fill="var(--text)">
            24°
          </text>
          <g fill="var(--track)">
            <rect x="18" y="42" width="84" height="5" rx="2.5" />
            <rect x="18" y="54" width="84" height="5" rx="2.5" />
            <rect x="18" y="66" width="84" height="5" rx="2.5" />
          </g>
        </svg>
      );
    case 'music.cover':
      return (
        <svg viewBox="0 0 120 80" className="w-full h-full" aria-hidden="true">
          <rect x="14" y="12" width="32" height="32" rx="7" fill="var(--track)" />
          <circle cx="30" cy="28" r="8" fill="var(--blue)" fillOpacity="0.28" />
          <circle cx="30" cy="28" r="3" fill="var(--blue)" />
          <rect x="52" y="14" width="52" height="5" rx="2.5" fill="var(--text)" fillOpacity="0.75" />
          <rect x="52" y="24" width="34" height="3.5" rx="1.75" fill="var(--muted)" />
          <g fill="var(--blue)" fillOpacity="0.85">
            <rect x="52" y="36" width="4" height="8" rx="1.5" />
            <rect x="58" y="33" width="4" height="11" rx="1.5" />
            <rect x="64" y="38" width="4" height="6" rx="1.5" />
            <rect x="70" y="31" width="4" height="13" rx="1.5" />
            <rect x="76" y="35" width="4" height="9" rx="1.5" />
            <rect x="82" y="37" width="4" height="7" rx="1.5" />
          </g>
          <circle cx="42" cy="63" r="3.5" fill="var(--muted)" />
          <circle cx="60" cy="63" r="6.5" fill="var(--blue)" />
          <circle cx="78" cy="63" r="3.5" fill="var(--muted)" />
        </svg>
      );
    case 'music.orbital':
      return (
        <svg viewBox="0 0 120 80" className="w-full h-full" aria-hidden="true">
          <defs>
            <linearGradient id="prev-orb-bg" x1="0" y1="0" x2="0.6" y2="1">
              <stop offset="0%" stopColor="#8b522e" stopOpacity="0.85" />
              <stop offset="100%" stopColor="#1e1714" stopOpacity="0.9" />
            </linearGradient>
          </defs>
          <rect x="6" y="4" width="108" height="72" rx="10" fill="url(#prev-orb-bg)" />
          <path
            d="M 44 50 A 21 21 0 1 1 76 50"
            fill="none"
            stroke="rgba(255,255,255,0.22)"
            strokeWidth="2.8"
            strokeLinecap="round"
          />
          <path
            d="M 44 50 A 21 21 0 1 1 73 19"
            fill="none"
            stroke="#fbbf24"
            strokeWidth="2.8"
            strokeLinecap="round"
          />
          <circle cx="73" cy="19" r="2.4" fill="#fef3c7" />
          <circle cx="60" cy="34" r="14" fill="rgba(255,255,255,0.18)" />
          <circle cx="44" cy="65" r="2.5" fill="rgba(255,255,255,0.65)" />
          <circle cx="60" cy="65" r="5.5" fill="#ffffff" />
          <circle cx="76" cy="65" r="2.5" fill="rgba(255,255,255,0.65)" />
        </svg>
      );
    case 'music.viz':
      return (
        <svg viewBox="0 0 120 80" className="w-full h-full" aria-hidden="true">
          <defs>
            <linearGradient id="prev-aurora-spec" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stopColor="#ff4d6d" />
              <stop offset="30%" stopColor="#fb923c" />
              <stop offset="60%" stopColor="#22d3ee" />
              <stop offset="100%" stopColor="#e879f9" />
            </linearGradient>
          </defs>
          <rect x="16" y="10" width="16" height="16" rx="4" fill="var(--track)" />
          <rect x="36" y="12" width="44" height="4.5" rx="2.25" fill="var(--text)" fillOpacity="0.78" />
          <rect x="36" y="20" width="28" height="3" rx="1.5" fill="var(--muted)" />
          <line x1="12" y1="45" x2="108" y2="45" stroke="url(#prev-aurora-spec)" strokeOpacity="0.45" strokeWidth="1" />
          <path
            d="M12 45 Q24 31 36 39 T60 24 T84 34 T108 45 Z"
            fill="url(#prev-aurora-spec)"
            fillOpacity="0.38"
          />
          <path
            d="M12 45 Q24 31 36 39 T60 24 T84 34 T108 45"
            fill="none"
            stroke="url(#prev-aurora-spec)"
            strokeWidth="2"
            strokeLinecap="round"
          />
          <path
            d="M12 45 Q24 52 36 48 T60 56 T84 51 T108 45 Z"
            fill="url(#prev-aurora-spec)"
            fillOpacity="0.18"
          />
          <line x1="60" y1="12" x2="60" y2="24" stroke="#22d3ee" strokeOpacity="0.7" strokeWidth="1" />
          <circle cx="42" cy="66" r="3.5" fill="var(--muted)" />
          <circle cx="60" cy="66" r="6.5" fill="var(--blue)" />
          <circle cx="78" cy="66" r="3.5" fill="var(--muted)" />
        </svg>
      );
    case 'music.pulse':
      return (
        <svg viewBox="0 0 120 80" className="w-full h-full" aria-hidden="true">
          <rect x="14" y="8" width="92" height="34" rx="7" fill="#f1f5f9" />
          <g fill="#1e293b">
            <rect x="24" y="21" width="2" height="8" rx="1" />
            <rect x="30" y="18" width="2" height="14" rx="1" />
            <rect x="36" y="15" width="2" height="20" rx="1" />
            <rect x="42" y="19" width="2" height="12" rx="1" />
            <rect x="48" y="14" width="2" height="22" rx="1" />
            <rect x="54" y="17" width="2" height="16" rx="1" />
            <rect x="60" y="13" width="2" height="24" rx="1" />
            <rect x="66" y="18" width="2" height="14" rx="1" />
            <rect x="72" y="15" width="2" height="20" rx="1" />
            <rect x="78" y="19" width="2" height="12" rx="1" />
            <rect x="84" y="16" width="2" height="18" rx="1" />
            <rect x="90" y="21" width="2" height="8" rx="1" />
          </g>
          <rect x="16" y="47" width="40" height="4" rx="2" fill="var(--text)" fillOpacity="0.82" />
          <line x1="16" y1="56" x2="104" y2="56" stroke="var(--text)" strokeOpacity="0.35" strokeWidth="1.2" />
          <circle cx="44" cy="56" r="2.2" fill="#ffffff" />
          <circle cx="44" cy="68" r="3" fill="var(--muted)" />
          <circle cx="60" cy="68" r="5.5" fill="#ffffff" />
          <circle cx="76" cy="68" r="3" fill="var(--muted)" />
        </svg>
      );
    case 'music.vinyl':
      return (
        <svg viewBox="0 0 120 80" className="w-full h-full" aria-hidden="true">
          <circle cx="38" cy="40" r="24" fill="#181b24" stroke="var(--bd)" strokeWidth="2" />
          <circle cx="38" cy="40" r="18" fill="none" stroke="rgba(255,255,255,0.12)" strokeWidth="1" />
          <circle cx="38" cy="40" r="13" fill="none" stroke="rgba(255,255,255,0.1)" strokeWidth="1" />
          <circle cx="38" cy="40" r="8" fill="var(--blue)" />
          <circle cx="38" cy="40" r="2" fill="#181b24" />
          <path d="M58 18 L54 36" stroke="var(--muted)" strokeWidth="2.5" strokeLinecap="round" />
          <rect x="70" y="20" width="38" height="5" rx="2.5" fill="var(--text)" fillOpacity="0.75" />
          <rect x="70" y="30" width="26" height="3.5" rx="1.75" fill="var(--muted)" />
          <circle cx="76" cy="54" r="3.5" fill="var(--muted)" />
          <circle cx="89" cy="54" r="6" fill="var(--blue)" />
          <circle cx="102" cy="54" r="3.5" fill="var(--muted)" />
        </svg>
      );
    case 'music.mini':
      return (
        <svg viewBox="0 0 120 80" className="w-full h-full" aria-hidden="true">
          <defs>
            <linearGradient id="prev-grad-card" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#db2777" />
              <stop offset="100%" stopColor="#ea580c" />
            </linearGradient>
          </defs>
          <rect x="8" y="6" width="104" height="68" rx="10" fill="url(#prev-grad-card)" />
          <rect x="30" y="18" width="60" height="6" rx="3" fill="#ffffff" />
          <rect x="40" y="28" width="40" height="3.5" rx="1.75" fill="rgba(255,255,255,0.75)" />
          <line x1="20" y1="44" x2="100" y2="44" stroke="rgba(255,255,255,0.35)" strokeWidth="2" strokeLinecap="round" />
          <line x1="20" y1="44" x2="54" y2="44" stroke="#ffffff" strokeWidth="2" strokeLinecap="round" />
          <circle cx="54" cy="44" r="3" fill="#ffffff" />
          <circle cx="44" cy="60" r="3" fill="rgba(255,255,255,0.8)" />
          <circle cx="60" cy="60" r="6" fill="#ffffff" />
          <circle cx="76" cy="60" r="3" fill="rgba(255,255,255,0.8)" />
        </svg>
      );
    case 'compass.dial':
      return (
        <svg viewBox="0 0 120 80" className="w-full h-full" aria-hidden="true">
          <circle cx="60" cy="44" r="30" fill="none" stroke="var(--track)" strokeWidth="3" />
          <path d="M60 8l-4 8h8Z" fill="#ff5a5f" />
          <text x="60" y="50" textAnchor="middle" fontSize="16" fill="var(--text)">
            0°
          </text>
        </svg>
      );
    case 'compass.digit':
      return (
        <svg viewBox="0 0 120 80" className="w-full h-full" aria-hidden="true">
          <text x="60" y="42" textAnchor="middle" fontSize="30" fontWeight="600" fill="var(--text)">
            0°
          </text>
          <text x="60" y="64" textAnchor="middle" fontSize="14" fill="var(--muted)">
            С
          </text>
        </svg>
      );
    case 'tpms.car':
      return (
        <svg viewBox="0 0 120 80" className="w-full h-full" aria-hidden="true">
          <rect x="46" y="8" width="28" height="64" rx="12" fill="var(--track)" />
          <text x="20" y="26" textAnchor="middle" fontSize="13" fill="var(--text)">
            2.6
          </text>
          <text x="100" y="26" textAnchor="middle" fontSize="13" fill="var(--text)">
            2.6
          </text>
          <text x="20" y="64" textAnchor="middle" fontSize="13" fill="var(--text)">
            2.6
          </text>
          <text x="100" y="64" textAnchor="middle" fontSize="13" fill="var(--text)">
            2.6
          </text>
        </svg>
      );
    case 'tpms.list':
      return (
        <svg viewBox="0 0 120 80" className="w-full h-full" aria-hidden="true">
          <g fill="var(--track)">
            <rect x="10" y="12" width="48" height="26" rx="6" />
            <rect x="62" y="12" width="48" height="26" rx="6" />
            <rect x="10" y="42" width="48" height="26" rx="6" />
            <rect x="62" y="42" width="48" height="26" rx="6" />
          </g>
          <text x="34" y="30" textAnchor="middle" fontSize="13" fill="var(--text)">
            2.6
          </text>
          <text x="86" y="30" textAnchor="middle" fontSize="13" fill="var(--text)">
            2.6
          </text>
          <text x="34" y="60" textAnchor="middle" fontSize="13" fill="var(--text)">
            2.6
          </text>
          <text x="86" y="60" textAnchor="middle" fontSize="13" fill="var(--text)">
            2.6
          </text>
        </svg>
      );
    case 'oil.chart':
      return (
        <svg viewBox="0 0 120 80" className="w-full h-full" aria-hidden="true">
          <line x1="12" y1="60" x2="108" y2="60" stroke="#ff5a5f" strokeOpacity="0.45" strokeDasharray="3 3" strokeWidth="1.2" />
          <path d="M12 52 L32 42 L52 46 L72 28 L92 34 L108 24 V66 H12 Z" fill="#35d66b" fillOpacity="0.18" />
          <path d="M12 52 L32 42 L52 46 L72 28 L92 34 L108 24" fill="none" stroke="#35d66b" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
          <circle cx="108" cy="24" r="3" fill="#35d66b" />
          <text x="14" y="22" fontSize="13" fontWeight="600" fill="var(--text)">
            2.8 бар
          </text>
        </svg>
      );
    case 'oil.gauge':
      return (
        <svg viewBox="0 0 120 80" className="w-full h-full" aria-hidden="true">
          <text x="14" y="24" fontSize="14" fontWeight="600" fill="var(--text)">
            2.8 бар
          </text>
          <rect x="14" y="32" width="92" height="7" rx="3.5" fill="var(--track)" />
          <rect x="14" y="32" width="46" height="7" rx="3.5" fill="#35d66b" />
          <path d="M14 64 L36 56 L58 60 L82 48 L106 52" fill="none" stroke="#35d66b" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    default:
      return null;
  }
}

const SmoothClockDisplay: React.FC<{
  now: Date;
  tf: Prefs['tf'];
  className?: string;
}> = ({ now, tf, className = '' }) => {
  const formatted = fmtTime(now, tf, false);
  const [timePart, period] = formatted.split(' ');
  const colonDim = now.getSeconds() % 2 === 1;

  return (
    <span className={`inline-flex items-baseline whitespace-nowrap ${className}`}>
      {timePart.split('').map((ch, idx) =>
        ch === ':' ? (
          <span
            key={`sep-${idx}`}
            className={`inline-block transition-opacity duration-500 ${colonDim ? 'opacity-45' : 'opacity-100'}`}
          >
            :
          </span>
        ) : (
          <span key={`${idx}-${ch}`} className="anim-digit-tick">
            {ch}
          </span>
        )
      )}
      {period && (
        <span className="ml-1.5 text-sm sm:text-base font-medium text-[var(--muted)] tracking-normal">
          {period}
        </span>
      )}
    </span>
  );
};

export const WidgetPanel: React.FC<WidgetPanelProps> = ({
  prefs,
  now,
  speedKmh,
  obd,
  trip,
  wx,
  headingDeg,
  headingSource,
  music,
  expanded = false,
  onToggleExpand,
  onSelectWidget,
  onSelectChartPid,
  onResetTrip,
  onOpenTpmsModal,
  onOpenWeather,
  onOpenTelemetry,
  onOpenPdfReport,
}) => {
  const [menuOpen, setMenuOpen] = useState(false);
  const [pickerMode, setPickerMode] = useState<'widget' | 'skin' | null>(null);
  const [pendingSelection, setPendingSelection] = useState<string>('');
  const [ecoResetTick, setEcoResetTick] = useState(0);
  const [vizStyle, setVizStyle] = useState<'aurora' | 'silk' | 'pulse' | 'wave'>(() => {
    try {
      const saved = localStorage.getItem('autodash.vizStyle');
      if (saved === 'silk' || saved === 'pulse' || saved === 'wave' || saved === 'aurora') {
        return saved;
      }
    } catch {
      // ignore storage errors
    }
    return 'aurora';
  });
  const [gradThemeIdx, setGradThemeIdx] = useState<number>(() => {
    try {
      const saved = Number(localStorage.getItem('autodash.gradThemeIdx'));
      if (Number.isFinite(saved) && saved >= 0 && saved < 4) return saved;
    } catch {
      // ignore storage errors
    }
    return 0;
  });
  const [studioLightStage, setStudioLightStage] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('autodash.studioLightStage');
      if (saved === '0') return false;
    } catch {
      // ignore storage errors
    }
    return true;
  });

  const cycleVizStyle = () => {
    setVizStyle((prev) => {
      const next =
        prev === 'aurora' ? 'silk' : prev === 'silk' ? 'pulse' : prev === 'pulse' ? 'wave' : 'aurora';
      try {
        localStorage.setItem('autodash.vizStyle', next);
      } catch {
        // ignore storage errors
      }
      return next;
    });
  };

  const cycleGradTheme = () => {
    setGradThemeIdx((prev) => {
      const next = (prev + 1) % 4;
      try {
        localStorage.setItem('autodash.gradThemeIdx', String(next));
      } catch {
        // ignore storage errors
      }
      return next;
    });
  };

  const toggleStudioStage = () => {
    setStudioLightStage((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('autodash.studioLightStage', next ? '1' : '0');
      } catch {
        // ignore storage errors
      }
      return next;
    });
  };

  const ecoStats = useMemo(() => {
    void ecoResetTick;
    return updateAndGetEcoStats(obd, speedKmh);
  }, [obd, obd.last, obd.ts.spd, speedKmh, ecoResetTick]);

  const kind = prefs.wd.w;
  const skin = prefs.wd.s[kind] || WIDGET_CATALOG[kind].s[0][0];

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMenuOpen(false);
        setPickerMode(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const obdFresh = (k: string) => (obd.tx || obd.demo) && obd.v[k] != null && Date.now() - (obd.ts[k] || 0) < 15000;
  const valOrNull = (k: string): number | null => (obdFresh(k) ? (obd.v[k] as number) : null);

  const rawSpd = Math.max(0, Math.min(SMAX, speedKmh));
  const smoothSpeed = useSmoothNumber(rawSpd, {
    tauMs: 145,
    epsilon: 0.03,
    enabled: kind === 'speed' || kind === 'car',
  });
  const spd = Math.round(smoothSpeed);

  const rawRpm = Math.max(0, valOrNull('rpm') ?? 0);
  const smoothRpm = useSmoothNumber(rawRpm, {
    tauMs: 120,
    epsilon: 5,
    enabled: kind === 'rpm',
  });
  const rpm = Math.round(smoothRpm);

  const smoothCompassDeg = useSmoothAngle(headingDeg, {
    tauMs: 190,
    epsilon: 0.05,
    enabled: kind === 'compass',
  });

  const nowMinuteKey = `${now.getFullYear()}-${now.getMonth()}-${now.getDate()}-${now.getHours()}-${now.getMinutes()}`;
  const wxView = useMemo(() => (wx ? getWeatherView(wx) : null), [wx, nowMinuteKey]);
  const rawWeatherTemp = wxView ? convTemp(wxView.cur.t, prefs.wu) : 0;
  const smoothWeatherTemp = useSmoothNumber(rawWeatherTemp, {
    tauMs: 280,
    epsilon: 0.05,
    enabled: kind === 'weather' && Boolean(wxView),
  });
  const roundedWeatherTemp = Math.round(smoothWeatherTemp);

  const tmpC = valOrNull('tmp');
  const oilC = valOrNull('oil');
  const volt = valOrNull('volt');
  const fuelPct = valOrNull('fuel');
  const stft = valOrNull('stft');
  const ltft = valOrNull('ltft');
  const tuLabel = tempUnitLabel(prefs.wu);

  const chartPid: ObdChartPidKey = normalizeObdChartPid(prefs.wd.chartPid);
  const rawChartPidVal = valOrNull(chartPid);
  const chartIsTemp = chartPid === 'tmp' || chartPid === 'oil' || chartPid === 'iat';
  const chartTargetDisplayVal =
    rawChartPidVal !== null ? (chartIsTemp ? convTemp(rawChartPidVal, prefs.wu) : rawChartPidVal) : 0;

  const smoothChartVal = useSmoothNumber(chartTargetDisplayVal, {
    tauMs: 140,
    epsilon: chartPid === 'oilp' || chartPid === 'volt' ? 0.01 : chartPid === 'rpm' ? 5 : 0.2,
    enabled: kind === 'oil' && rawChartPidVal !== null,
  });

  const renderHeader = (title: string, right?: React.ReactNode) => (
    <div className="flex items-center justify-between gap-2 shrink-0 min-h-[1.6rem]">
      <span className="text-[var(--muted)] text-base font-normal tracking-tight">{title}</span>
      {right}
    </div>
  );

  const renderSpeed = () => {
    const tag = speedTag(spd);
    const pct = Math.min(1, Math.max(0, smoothSpeed / SMAX));

    if (skin === 'neon') {
      return (
        <div className="flex-1 min-h-0 flex flex-col">
          <NeonDial
            valueText={String(spd)}
            unit="KM/H"
            caption="SPEED"
            maxLabel="240"
            fraction={pct}
            tickCount={48}
            majorStep={8}
            gradId="wng-speed"
          />
        </div>
      );
    }

    if (skin === 'arc') {
      return (
        <div className="flex-1 min-h-0 flex flex-col gap-1.5">
          {renderHeader('Скорость', <span key={tag.text} className={`anim-data-fade text-xs font-semibold px-2.5 py-0.5 rounded-md ${tag.cls}`}>{tag.text}</span>)}
          <svg viewBox="0 0 200 135" className="flex-1 min-h-0 w-full" role="img" aria-label="Скорость">
            <defs>
              <linearGradient id="speed-arc-gg" gradientUnits="userSpaceOnUse" x1="25" y1="0" x2="175" y2="0">
                <stop offset="0" stopColor="#4cc36f" />
                <stop offset="0.5" stopColor="#f5a623" />
                <stop offset="1" stopColor="#ff5a5f" />
              </linearGradient>
            </defs>
            <path d="M25 115A75 75 0 0 1 175 115" fill="none" stroke="var(--track)" strokeWidth="10" strokeLinecap="round" />
            {smoothSpeed > 0.3 && (
              <path
                d={`M25 115A75 75 0 0 1 ${(100 + 75 * Math.cos(((180 + 180 * pct) * Math.PI) / 180)).toFixed(2)} ${(115 + 75 * Math.sin(((180 + 180 * pct) * Math.PI) / 180)).toFixed(2)}`}
                fill="none"
                stroke="url(#speed-arc-gg)"
                strokeWidth="10"
                strokeLinecap="round"
              />
            )}
            <text x="100" y="100" textAnchor="middle" fontSize="44" fontWeight="600" fill="var(--text)" className="tabular-nums">
              {spd}
            </text>
            <text x="100" y="124" textAnchor="middle" fontSize="12" fill="var(--muted)">
              км/ч
            </text>
          </svg>
        </div>
      );
    }

    if (skin === 'digit') {
      return (
        <div className="flex-1 min-h-0 flex flex-col gap-1.5">
          {renderHeader('Скорость', <span key={tag.text} className={`anim-data-fade text-xs font-semibold px-2.5 py-0.5 rounded-md ${tag.cls}`}>{tag.text}</span>)}
          <div className="flex-1 flex flex-col items-center justify-center gap-1">
            <b className="text-7xl md:text-[5.5rem] font-semibold leading-none tabular-nums">{spd}</b>
            <small className="text-lg text-[var(--muted)]">км/ч</small>
          </div>
          <div className="h-2.5 bg-[var(--track)] rounded-full overflow-hidden shrink-0">
            <i
              className="block h-full bg-[var(--green)] rounded-full"
              style={{ width: `${(pct * 100).toFixed(2)}%` }}
            />
          </div>
        </div>
      );
    }

    // Classic analog dial (matching reference screenshot)
    const ticks = Array.from({ length: 25 }, (_, i) => i * 10);
    const needleDeg = (SSW * smoothSpeed) / SMAX - SSW / 2;

    return (
      <div className="flex-1 min-h-0 flex flex-col gap-1">
        {renderHeader('Скорость', <span key={tag.text} className={`anim-data-fade text-xs font-semibold px-2.5 py-0.5 rounded-md ${tag.cls}`}>{tag.text}</span>)}
        <svg viewBox="0 0 200 175" className="flex-1 min-h-0 w-full overflow-visible" role="img" aria-label="Спидометр">
          <defs>
            <linearGradient id="speed-classic-gg" gradientUnits="userSpaceOnUse" x1="15" y1="0" x2="185" y2="0">
              <stop offset="0" stopColor="#4cc36f" />
              <stop offset="0.5" stopColor="#f5a623" />
              <stop offset="1" stopColor="#ff5a5f" />
            </linearGradient>
          </defs>
          <path d={sarc(SMAX)} fill="none" stroke="var(--track)" strokeWidth="8" strokeLinecap="round" />
          {smoothSpeed > 0.3 && (
            <path d={sarc(smoothSpeed)} fill="none" stroke="url(#speed-classic-gg)" strokeWidth="8" strokeLinecap="round" />
          )}
          <circle cx="100" cy="100" r="72" fill="var(--bg)" stroke="var(--bd)" strokeWidth="1.5" />
          <circle cx="100" cy="100" r="30" fill="none" stroke="var(--bd)" strokeWidth="1" strokeDasharray="2 3" />
          {ticks.map((v) => {
            const major = v % 40 === 0;
            const a = SA0 + (SSW * v) / SMAX;
            const [x0, y0] = spt(a, 68);
            const [x1, y1] = spt(a, major ? 58 : 63);
            const [tx, ty] = major ? spt(a, 45) : [0, 0];
            return (
              <g key={v}>
                <line
                  x1={x0}
                  y1={y0}
                  x2={x1}
                  y2={y1}
                  stroke={v >= 200 ? '#ff5a5f' : major ? 'var(--text)' : 'var(--muted)'}
                  strokeWidth={major ? 2 : 1}
                  strokeLinecap="round"
                />
                {major && (
                  <text x={tx} y={ty + 3.5} textAnchor="middle" fontSize="10" fill="var(--muted)" className="tabular-nums">
                    {v}
                  </text>
                )}
              </g>
            );
          })}
          <text x="100" y="134" textAnchor="middle" fontSize="9" fill="var(--muted)">
            км/ч
          </text>
          <g style={{ transformOrigin: '100px 100px', transform: `rotate(${needleDeg.toFixed(2)}deg)` }}>
            <polygon points="98,104 100,36 102,104" fill="var(--text)" />
            <polygon points="98.8,104 101.2,104 100.8,118 99.2,118" fill="var(--muted)" />
          </g>
          <circle cx="100" cy="100" r="9" fill="var(--panel2)" stroke="var(--text)" strokeWidth="2" />
          <circle cx="100" cy="100" r="3" fill="var(--text)" />
        </svg>
        <div className="text-center text-2xl font-semibold tabular-nums leading-tight shrink-0">
          <span>{spd}</span>{' '}
          <small className="text-base font-medium text-[var(--muted)]">км/ч</small>
        </div>
      </div>
    );
  };

  const renderRpm = () => {
    const pct = Math.min(1, Math.max(0, smoothRpm / 8000));
    const hasRpm = obdFresh('rpm');
    const redline = rpm >= 6000;

    if (skin === 'digit') {
      return (
        <div className="flex-1 min-h-0 flex flex-col gap-1.5">
          {renderHeader('Обороты')}
          <div className="flex-1 flex flex-col items-center justify-center gap-1">
            <b className={`text-6xl md:text-7xl font-semibold leading-none tabular-nums ${redline ? 'text-[#ff5a5f]' : ''}`}>
              {hasRpm ? rpm.toLocaleString('ru-RU') : '—'}
            </b>
            <small className="text-lg text-[var(--muted)]">об/мин</small>
            {!obd.tx && !obd.demo && (
              <button onClick={onOpenTelemetry} className="text-xs text-[var(--blue)] hover:underline mt-2">
                Подключить OBD-II
              </button>
            )}
          </div>
          <div className="h-2.5 bg-[var(--track)] rounded-full overflow-hidden shrink-0">
            <i
              className="block h-full rounded-full"
              style={{
                width: `${(pct * 100).toFixed(2)}%`,
                background: redline ? '#ff5a5f' : 'var(--green)',
              }}
            />
          </div>
        </div>
      );
    }

    return (
      <div className="flex-1 min-h-0 flex flex-col relative">
        <NeonDial
          valueText={hasRpm ? String(rpm) : '—'}
          unit="RPM"
          caption="ENGINE"
          maxLabel="8k"
          fraction={pct}
          redThreshold={0.8125}
          tickCount={40}
          majorStep={5}
          gradId="wng-rpm"
        />
        {!obd.tx && !obd.demo && (
          <button
            onClick={onOpenTelemetry}
            className="absolute top-1 right-1 text-[0.6875rem] px-2 py-0.5 rounded-md bg-[var(--panel2)] text-[var(--muted)] hover:text-[var(--blue)]"
          >
            OBD-II
          </button>
        )}
      </div>
    );
  };

  const renderTrip = () => {
    const avgSpd = trip.durationSec > 10 ? trip.distanceKm / (trip.durationSec / 3600) : 0;
    const avgCons = trip.distanceKm > 0.3 && trip.fuelUsedL > 0 ? (trip.fuelUsedL / trip.distanceKm) * 100 : null;
    const estFuelLeft = fuelPct !== null ? (prefs.tankLiters * fuelPct) / 100 : null;
    const rangeKm = estFuelLeft !== null ? Math.round((estFuelLeft / Math.max(4, avgCons ?? 8.5)) * 100) : null;

    const resetBtn = (
      <button
        onClick={onResetTrip}
        aria-label="Сбросить поездку"
        className="flex items-center gap-1 text-xs text-[var(--muted)] hover:text-[var(--text)] px-2 py-1 rounded-lg bg-[var(--panel2)]"
      >
        <RotateCcw className="w-3.5 h-3.5" />
        Сброс
      </button>
    );

    if (skin === 'compact') {
      return (
        <div className="flex-1 min-h-0 flex flex-col gap-2">
          {renderHeader('Поездка', resetBtn)}
          <div className="flex items-center justify-between p-4 rounded-2xl bg-[var(--panel2)]">
            <div>
              <b className="text-4xl md:text-5xl font-semibold tabular-nums leading-none">{trip.distanceKm.toFixed(1)} км</b>
              <div className="text-xs text-[var(--muted)] mt-1.5">
                Время {fmtDuration(trip.durationSec)} · Ср. {Math.round(avgSpd)} км/ч
              </div>
            </div>
          </div>
          <div className="flex-1 grid grid-cols-2 gap-2">
            <div className="p-3.5 rounded-2xl bg-[var(--panel2)] flex flex-col justify-between">
              <small className="text-xs text-[var(--muted)]">Расход</small>
              <b className="text-2xl font-medium tabular-nums">
                {avgCons !== null ? `${avgCons.toFixed(1)} л/100` : '—'}
              </b>
            </div>
            <div className="p-3.5 rounded-2xl bg-[var(--panel2)] flex flex-col justify-between">
              <small className="text-xs text-[var(--muted)]">Запас хода</small>
              <b className="text-2xl font-medium tabular-nums">{rangeKm !== null ? `${rangeKm} км` : '—'}</b>
            </div>
          </div>
        </div>
      );
    }

    return (
      <div className="flex-1 min-h-0 flex flex-col gap-2">
        {renderHeader('Поездка', resetBtn)}
        <div className="flex-1 grid grid-cols-2 grid-rows-2 gap-2 min-h-0">
          <div className="p-3.5 rounded-2xl bg-[var(--panel2)] flex flex-col justify-between">
            <small className="text-xs text-[var(--muted)]">Пробег поездки</small>
            <b key={trip.distanceKm.toFixed(1)} className="anim-data-fade text-2xl font-medium tabular-nums">
              {trip.distanceKm.toFixed(1)} км
            </b>
          </div>
          <div className="p-3.5 rounded-2xl bg-[var(--panel2)] flex flex-col justify-between">
            <small className="text-xs text-[var(--muted)]">Время · простой</small>
            <div>
              <b className="block text-2xl font-medium tabular-nums leading-tight">{fmtDuration(trip.durationSec)}</b>
              <small className="text-[0.6875rem] text-[var(--muted)] tabular-nums">простой {fmtDuration(trip.idleSec)}</small>
            </div>
          </div>
          <div className="p-3.5 rounded-2xl bg-[var(--panel2)] flex flex-col justify-between">
            <small className="text-xs text-[var(--muted)]">Средняя · макс.</small>
            <div>
              <b className="block text-2xl font-medium tabular-nums leading-tight">{Math.round(avgSpd)} км/ч</b>
              <small className="text-[0.6875rem] text-[var(--muted)] tabular-nums">макс. {Math.round(trip.maxSpeed)} км/ч</small>
            </div>
          </div>
          <div className="p-3.5 rounded-2xl bg-[var(--panel2)] flex flex-col justify-between">
            <small className="text-xs text-[var(--muted)]">Расход · запас</small>
            <div>
              <b className="block text-2xl font-medium tabular-nums leading-tight">
                {avgCons !== null ? `${avgCons.toFixed(1)} л` : '— л/100'}
              </b>
              <small className="text-[0.6875rem] text-[var(--muted)] tabular-nums">
                {rangeKm !== null ? `запас ~${rangeKm} км` : `${trip.fuelUsedL.toFixed(2)} л всего`}
              </small>
            </div>
          </div>
        </div>
      </div>
    );
  };

  const renderCar = () => {
    const tmpVal = tmpC !== null ? String(Math.round(convTemp(tmpC, prefs.wu))) : '—';
    const voltVal = volt !== null ? volt.toFixed(1) : '—';
    const fuelVal = fuelPct !== null ? `${Math.round(fuelPct)}%` : '—';
    const stftVal = stft !== null ? `${stft > 0 ? '+' : ''}${stft.toFixed(1)}` : '—';
    const ltftVal = ltft !== null ? `${ltft > 0 ? '+' : ''}${ltft.toFixed(1)}` : '—';
    const oilVal = oilC !== null ? String(Math.round(convTemp(oilC, prefs.wu))) : '—';

    if (skin === 'list') {
      const listRows = [
        { k: 'spd', label: 'Скорость', val: String(spd), unit: 'км/ч', hist: obd.h.spd || [], warn: false },
        { k: 'fuel', label: 'Топливо', val: fuelPct !== null ? String(Math.round(fuelPct)) : '—', unit: '%', hist: obd.h.fuel || [], warn: fuelPct !== null && fuelPct < 15 },
        { k: 'volt', label: 'Аккумулятор', val: voltVal, unit: 'В', hist: obd.h.volt || [], warn: volt !== null && (volt < 11.8 || volt > 15) },
        { k: 'tmp', label: 'Температура ОЖ', val: tmpVal, unit: tuLabel, hist: obd.h.tmp || [], warn: tmpC !== null && tmpC > 105 },
        { k: 'stft', label: 'Коррекция смеси, краткосрочная', val: stftVal, unit: '%', hist: obd.h.stft || [], warn: false },
        { k: 'ltft', label: 'Коррекция смеси, долгосрочная', val: ltftVal, unit: '%', hist: obd.h.ltft || [], warn: ltft !== null && Math.abs(ltft) > 15 },
      ];
      const pdfBtn = onOpenPdfReport ? (
        <button
          type="button"
          onClick={onOpenPdfReport}
          title="PDF-отчёт о состоянии авто"
          className="flex items-center gap-1 text-xs text-[var(--muted)] hover:text-[var(--blue)] px-2 py-1 rounded-lg bg-[var(--panel2)] transition-colors"
        >
          <FileText className="w-3.5 h-3.5" />
          PDF
        </button>
      ) : undefined;
      return (
        <div className="flex-1 min-h-0 flex flex-col gap-2">
          {renderHeader('Состояние авто', pdfBtn)}
          <div className="flex-1 min-h-0 flex flex-col gap-2">
            {listRows.map((r) => (
              <button
                key={r.k}
                type="button"
                onClick={onOpenTelemetry}
                className="relative overflow-hidden flex-1 flex items-center justify-between gap-3 px-3.5 py-2 rounded-2xl bg-[var(--panel2)] text-left hover:brightness-105 transition"
              >
                <span className="relative text-xs md:text-[0.8125rem] text-[var(--muted)] truncate flex-1">{r.label}</span>
                <div className="relative w-16 h-6 shrink-0">
                  <AreaSpark data={r.hist} className="w-full h-full" />
                </div>
                <b key={r.val} className={`anim-data-fade relative text-base md:text-lg font-medium tabular-nums shrink-0 ${r.warn ? 'text-[var(--warm)]' : ''}`}>
                  {r.val} <small className="text-xs font-normal text-[var(--muted)]">{r.unit}</small>
                </b>
              </button>
            ))}
          </div>
        </div>
      );
    }

    const isSix = skin === 'six';
    const padCls = isSix ? 'px-3 py-2' : 'px-3.5 py-3';
    const valCls = isSix ? 'text-2xl md:text-[1.65rem]' : 'text-2xl md:text-3xl';
    const lblCls = isSix ? 'text-[0.75rem] leading-[1.15]' : 'text-[0.8125rem] leading-[1.2]';

    const sparkTiles = [
      {
        k: 'volt',
        label: 'Аккумулятор',
        val: voltVal,
        unit: 'В',
        hist: obd.h.volt || [],
        warn: volt !== null && (volt < 11.8 || volt > 15),
      },
      {
        k: 'tmp',
        label: 'Температура ОЖ',
        val: tmpVal,
        unit: tuLabel,
        hist: obd.h.tmp || [],
        warn: tmpC !== null && tmpC > 105,
      },
      ...(isSix
        ? [
            {
              k: 'stft',
              label: 'Коррекция смеси, краткосрочная',
              val: stftVal,
              unit: '%',
              hist: obd.h.stft || [],
              warn: false,
            },
            {
              k: 'ltft',
              label: 'Коррекция смеси, долгосрочная',
              val: ltftVal,
              unit: '%',
              hist: obd.h.ltft || [],
              warn: ltft !== null && Math.abs(ltft) > 15,
            },
          ]
        : []),
    ];

    // Unused oilVal fallback only if needed in tooltip
    void oilVal;
    void fuelVal;

    const pdfBtn = onOpenPdfReport ? (
      <button
        type="button"
        onClick={onOpenPdfReport}
        title="PDF-отчёт о состоянии авто"
        className="flex items-center gap-1 text-xs text-[var(--muted)] hover:text-[var(--blue)] px-2 py-1 rounded-lg bg-[var(--panel2)] transition-colors"
      >
        <FileText className="w-3.5 h-3.5" />
        PDF
      </button>
    ) : undefined;

    return (
      <div className="flex-1 min-h-0 flex flex-col gap-2">
        {renderHeader('Состояние авто', pdfBtn)}
        <div
          className={`flex-1 min-h-0 grid grid-cols-2 ${
            isSix ? 'grid-rows-3 gap-1.5' : 'grid-rows-2 gap-2'
          }`}
        >
          {/* Tile 1: Speed with ruler */}
          <button
            type="button"
            onClick={onOpenTelemetry}
            className={`relative overflow-hidden rounded-2xl bg-[var(--panel2)] ${padCls} flex flex-col justify-start text-left hover:brightness-105 transition`}
          >
            <small className={`relative text-[var(--muted)] ${lblCls}`}>Скорость</small>
            <b className={`relative mt-auto font-medium tabular-nums leading-none ${valCls}`}>
              <span>{spd}</span>{' '}
              <small className="text-xs font-normal text-[var(--muted)]">км/ч</small>
            </b>
            <SpeedRuler speed={smoothSpeed} />
          </button>

          {/* Tile 2: Fuel with animated orange wave */}
          <button
            type="button"
            onClick={onOpenTelemetry}
            className={`relative overflow-hidden rounded-2xl bg-[var(--panel2)] ${padCls} flex flex-col justify-start text-left hover:brightness-105 transition`}
          >
            <small className={`relative text-[var(--muted)] ${lblCls}`}>Топливо</small>
            <FuelTankWave fuelPct={fuelPct} />
          </button>

          {/* Tiles 3..6: Sparkline area charts behind bold values */}
          {sparkTiles.map((tile) => (
            <button
              key={tile.k}
              type="button"
              onClick={onOpenTelemetry}
              className={`relative overflow-hidden rounded-2xl bg-[var(--panel2)] ${padCls} flex flex-col justify-start text-left hover:brightness-105 transition`}
            >
              <AreaSpark data={tile.hist} />
              <small className={`relative text-[var(--muted)] ${lblCls}`}>{tile.label}</small>
              <b key={tile.val} className={`anim-data-fade relative mt-auto font-medium tabular-nums leading-tight ${valCls} ${tile.warn ? 'text-[var(--warm)]' : ''}`}>
                <span>{tile.val}</span>{' '}
                <small className="text-xs font-normal text-[var(--muted)]">{tile.unit}</small>
              </b>
            </button>
          ))}
        </div>
      </div>
    );
  };

  const renderEco = () => {
    const scorePct = Math.max(0, Math.min(1, ecoStats.score / 100));
    const barColor = (val: number) => (val >= 80 ? '#35d66b' : val >= 60 ? '#f5a623' : '#ff5a5f');
    const ecoActions = (
      <div className="flex items-center gap-1.5">
        <span
          key={ecoStats.statusLabel}
          className="anim-data-fade text-xs font-semibold px-2.5 py-0.5 rounded-md"
          style={{
            color: ecoStats.statusColor,
            backgroundColor:
              ecoStats.hasData
                ? ecoStats.score >= 75
                  ? 'rgba(53,214,107,0.16)'
                  : ecoStats.score >= 55
                  ? 'rgba(245,166,35,0.16)'
                  : 'rgba(255,90,95,0.16)'
                : 'var(--panel2)',
          }}
        >
          {ecoStats.statusLabel}
        </span>
        {ecoStats.samples > 0 && (
          <button
            type="button"
            onClick={() => {
              resetEcoStats();
              setEcoResetTick((t) => t + 1);
            }}
            aria-label="Сбросить эко-рейтинг"
            title="Сбросить статистику поездки"
            className="grid place-items-center w-7 h-7 rounded-lg bg-[var(--panel2)] text-[var(--muted)] hover:text-[var(--text)] transition"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
        )}
      </div>
    );

    if (skin === 'cards') {
      const hist = ecoStats.history;
      const sparkPath =
        hist.length >= 2
          ? hist
              .map(
                (v, i) =>
                  `${i ? 'L' : 'M'}${((i * 200) / (hist.length - 1)).toFixed(1)} ${(56 - (v / 100) * 44).toFixed(1)}`
              )
              .join('')
          : '';
      const accelTrend =
        ecoStats.currentAccelMs2 > 0.3
          ? 'Разгон'
          : ecoStats.currentAccelMs2 < -0.3
          ? 'Торможение'
          : 'Ровный ход';

      return (
        <div className="flex-1 min-h-0 flex flex-col gap-2">
          {renderHeader('Эко-рейтинг', ecoActions)}

          {/* Hero summary card with sparkline */}
          <div className="relative overflow-hidden rounded-2xl bg-[var(--panel2)] px-3.5 py-3 flex items-center justify-between gap-3 shrink-0">
            {sparkPath && (
              <svg
                viewBox="0 0 200 60"
                preserveAspectRatio="none"
                className="absolute inset-x-0 bottom-0 w-full h-[65%] pointer-events-none opacity-80"
                aria-hidden="true"
              >
                <path d={`${sparkPath}L200 60L0 60Z`} fill={ecoStats.statusColor} fillOpacity="0.14" />
                <path
                  d={sparkPath}
                  fill="none"
                  stroke={ecoStats.statusColor}
                  strokeWidth="2.2"
                  vectorEffect="non-scaling-stroke"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            )}
            <div className="relative flex items-baseline gap-1.5 shrink-0">
              <Leaf className="w-5 h-5 self-center shrink-0" style={{ color: ecoStats.statusColor }} />
              <b className="text-4xl font-semibold tabular-nums leading-none">
                {ecoStats.hasData ? ecoStats.score : '—'}
              </b>
              <small className="text-xs text-[var(--muted)]">/ 100</small>
            </div>
            <div className="relative text-right min-w-0">
              <span className="block text-xs text-[var(--text)] font-medium leading-snug line-clamp-2">
                {ecoStats.tip}
              </span>
            </div>
          </div>

          {/* 2x2 breakdown */}
          <div className="flex-1 min-h-0 grid grid-cols-2 grid-rows-2 gap-2">
            <div className="rounded-2xl bg-[var(--panel2)] px-3.5 py-2.5 flex flex-col justify-between">
              <div className="flex items-center justify-between gap-1">
                <small className="text-xs text-[var(--muted)]">Плавность разгона</small>
                <b className="text-lg font-semibold tabular-nums">{ecoStats.hasData ? `${ecoStats.accelScore}%` : '—'}</b>
              </div>
              <div className="h-1.5 rounded-full bg-[var(--track)] overflow-hidden">
                <div
                  className="h-full rounded-full transition-all duration-300"
                  style={{ width: `${ecoStats.accelScore}%`, backgroundColor: barColor(ecoStats.accelScore) }}
                />
              </div>
              <span className="text-[0.6875rem] text-[var(--muted)] tabular-nums truncate">
                Резких: {ecoStats.harshAccels} · пик +{ecoStats.peakAccelMs2.toFixed(1)} м/с²
              </span>
            </div>

            <div className="rounded-2xl bg-[var(--panel2)] px-3.5 py-2.5 flex flex-col justify-between">
              <div className="flex items-center justify-between gap-1">
                <small className="text-xs text-[var(--muted)]">Плавность тормож.</small>
                <b className="text-lg font-semibold tabular-nums">{ecoStats.hasData ? `${ecoStats.brakeScore}%` : '—'}</b>
              </div>
              <div className="h-1.5 rounded-full bg-[var(--track)] overflow-hidden">
                <div
                  className="h-full rounded-full transition-all duration-300"
                  style={{ width: `${ecoStats.brakeScore}%`, backgroundColor: barColor(ecoStats.brakeScore) }}
                />
              </div>
              <span className="text-[0.6875rem] text-[var(--muted)] tabular-nums truncate">
                Резких: {ecoStats.harshBrakes} · пик −{ecoStats.peakBrakeMs2.toFixed(1)} м/с²
              </span>
            </div>

            <button
              type="button"
              onClick={onOpenTelemetry}
              className="rounded-2xl bg-[var(--panel2)] px-3.5 py-2.5 flex flex-col justify-between text-left hover:brightness-105 transition"
            >
              <small className="text-xs text-[var(--muted)]">Обороты · дроссель</small>
              <b className="text-xl font-medium tabular-nums leading-tight">
                {ecoStats.rpm !== null ? Math.round(ecoStats.rpm).toLocaleString('ru-RU') : '—'}{' '}
                <small className="text-xs font-normal text-[var(--muted)]">об/мин</small>
              </b>
              <span className="text-[0.6875rem] text-[var(--muted)] tabular-nums truncate">
                Дроссель: {ecoStats.throttlePct !== null ? `${Math.round(ecoStats.throttlePct)}%` : '—'} · Нагр.:{' '}
                {ecoStats.loadPct !== null ? `${Math.round(ecoStats.loadPct)}%` : '—'}
              </span>
            </button>

            <button
              type="button"
              onClick={onOpenTelemetry}
              className="rounded-2xl bg-[var(--panel2)] px-3.5 py-2.5 flex flex-col justify-between text-left hover:brightness-105 transition"
            >
              <small className="text-xs text-[var(--muted)]">Динамика ({accelTrend})</small>
              <b className="text-xl font-medium tabular-nums leading-tight">
                {ecoStats.currentAccelMs2 > 0.05 ? '+' : ''}
                {ecoStats.currentAccelMs2.toFixed(1)}{' '}
                <small className="text-xs font-normal text-[var(--muted)]">м/с²</small>
              </b>
              <span className="text-[0.6875rem] text-[var(--muted)] tabular-nums truncate">
                {ecoStats.consL100 !== null
                  ? `Расход: ${ecoStats.consL100.toFixed(1)} л/100`
                  : ecoStats.isLiveObd
                  ? `Оценка стабильности: ${ecoStats.cruiseScore}%`
                  : 'Нет данных'}
              </span>
            </button>
          </div>
        </div>
      );
    }

    // Default 'gauge' skin
    const r = 82;
    const startAngle = 140;
    const sweep = 260;
    const ptAt = (frac: number): [number, number] => {
      const rad = ((startAngle + sweep * frac) * Math.PI) / 180;
      return [110 + r * Math.cos(rad), 102 + r * Math.sin(rad)];
    };
    const arcPath = (frac: number) => {
      const f = Math.max(0.001, Math.min(1, frac));
      const [x0, y0] = ptAt(0);
      const [x1, y1] = ptAt(f);
      const large = sweep * f > 180 ? 1 : 0;
      return `M${x0.toFixed(1)} ${y0.toFixed(1)}A${r} ${r} 0 ${large} 1 ${x1.toFixed(1)} ${y1.toFixed(1)}`;
    };
    const [dotX, dotY] = ptAt(ecoStats.hasData ? scorePct : 0);
    const gRatio = Math.max(0, Math.min(100, 50 + (ecoStats.currentAccelMs2 / 3.5) * 50));
    const gColor =
      ecoStats.currentAccelMs2 < -2.6 || ecoStats.currentAccelMs2 > 2.5
        ? '#ff5a5f'
        : ecoStats.currentAccelMs2 < -1.4 || ecoStats.currentAccelMs2 > 1.5
        ? '#f5a623'
        : '#35d66b';

    return (
      <div className="flex-1 min-h-0 flex flex-col gap-1.5">
        {renderHeader('Эко-рейтинг', ecoActions)}

        <div className="relative flex-1 min-h-0 flex flex-col items-center justify-center">
          <svg viewBox="0 0 220 176" className="flex-1 min-h-0 w-full max-h-[195px]" role="img" aria-label="Эко-рейтинг вождения">
            <defs>
              <linearGradient id="eco-arc-grad" x1="0%" y1="100%" x2="100%" y2="0%">
                <stop offset="0%" stopColor="#ff5a5f" />
                <stop offset="48%" stopColor="#f5a623" />
                <stop offset="100%" stopColor="#35d66b" />
              </linearGradient>
            </defs>
            <path d={arcPath(1)} fill="none" stroke="var(--track)" strokeWidth="13" strokeLinecap="round" />
            {ecoStats.hasData && scorePct > 0.01 && (
              <path
                d={arcPath(scorePct)}
                fill="none"
                stroke="url(#eco-arc-grad)"
                strokeWidth="13"
                strokeLinecap="round"
                style={{ transition: 'd 0.25s ease-out' }}
              />
            )}
            {ecoStats.hasData && (
              <>
                <circle cx={dotX.toFixed(1)} cy={dotY.toFixed(1)} r="9.5" fill={ecoStats.statusColor} fillOpacity="0.28" />
                <circle cx={dotX.toFixed(1)} cy={dotY.toFixed(1)} r="5" fill="var(--text)" />
              </>
            )}
            <text
              x="110"
              y="108"
              textAnchor="middle"
              fontSize="48"
              fontWeight="600"
              fill="var(--text)"
              className="tabular-nums"
            >
              {ecoStats.hasData ? ecoStats.score : '—'}
            </text>
            <text x="110" y="130" textAnchor="middle" fontSize="11" letterSpacing="1.5" fill="var(--muted)">
              {ecoStats.hasData ? 'ИЗ 100 БАЛЛОВ' : 'НЕТ ДАННЫХ OBD'}
            </text>
          </svg>
        </div>

        {/* Live Smoothness / Acceleration-Braking Balance Strip */}
        <div className="px-3 py-2 rounded-xl bg-[var(--panel2)] space-y-1 shrink-0">
          <div className="flex items-center justify-between text-[0.6875rem] text-[var(--muted)] tabular-nums">
            <span>Тормож.</span>
            <span className="font-medium text-[var(--text)]">
              {ecoStats.currentAccelMs2 > 0.05 ? '+' : ''}
              {ecoStats.currentAccelMs2.toFixed(1)} м/с²
            </span>
            <span>Разгон</span>
          </div>
          <div className="relative h-2 rounded-full bg-[var(--track)] overflow-hidden">
            <div className="absolute left-1/2 top-0 bottom-0 w-px bg-[var(--bd)] -translate-x-1/2" />
            <div
              className="absolute top-0 bottom-0 w-3.5 rounded-full -translate-x-1/2 transition-all duration-150"
              style={{ left: `${gRatio.toFixed(1)}%`, backgroundColor: gColor }}
            />
          </div>
        </div>

        {/* Accel / Brake sub-scores */}
        <div className="grid grid-cols-2 gap-2 shrink-0">
          <div className="px-3 py-2 rounded-xl bg-[var(--panel2)] space-y-1">
            <div className="flex items-center justify-between text-xs">
              <span className="text-[var(--muted)]">Разгон</span>
              <b className="tabular-nums font-semibold">{ecoStats.hasData ? `${ecoStats.accelScore}%` : '—'}</b>
            </div>
            <div className="h-1.5 rounded-full bg-[var(--track)] overflow-hidden">
              <div
                className="h-full rounded-full transition-all duration-300"
                style={{ width: `${ecoStats.accelScore}%`, backgroundColor: barColor(ecoStats.accelScore) }}
              />
            </div>
          </div>

          <div className="px-3 py-2 rounded-xl bg-[var(--panel2)] space-y-1">
            <div className="flex items-center justify-between text-xs">
              <span className="text-[var(--muted)]">Торможение</span>
              <b className="tabular-nums font-semibold">{ecoStats.hasData ? `${ecoStats.brakeScore}%` : '—'}</b>
            </div>
            <div className="h-1.5 rounded-full bg-[var(--track)] overflow-hidden">
              <div
                className="h-full rounded-full transition-all duration-300"
                style={{ width: `${ecoStats.brakeScore}%`, backgroundColor: barColor(ecoStats.brakeScore) }}
              />
            </div>
          </div>
        </div>

        {ecoStats.isLiveObd && (
          <p className="text-[0.6875rem] text-[var(--muted)] text-center truncate shrink-0">{ecoStats.tip}</p>
        )}
      </div>
    );
  };

  const renderWeather = () => {
    if (!wx || !wxView) {
      return (
        <div className="flex-1 min-h-0 flex flex-col">
          {renderHeader('Погода')}
          <div className="flex-1 flex flex-col items-center justify-center gap-3 text-center">
            <SmoothClockDisplay
              now={now}
              tf={prefs.tf}
              className="text-4xl sm:text-5xl font-medium tabular-nums leading-none tracking-tight text-[var(--text)]"
            />
            <span className="text-sm text-[var(--muted)]">Нет данных о погоде</span>
            <button onClick={onOpenWeather} className="px-4 py-2 rounded-xl bg-[var(--blue)] text-[var(--onb)] text-sm font-medium">
              Открыть погоду
            </button>
          </div>
        </div>
      );
    }

    const v = wxView;
    const info = weatherCodeToInfo(v.cur.c, v.cur.day, v.cur.w);
    const tempPrefix = roundedWeatherTemp < 0 ? '−' : '';
    const tempDigits = String(Math.abs(roundedWeatherTemp));

    return (
      <div className="flex-1 min-h-0 flex flex-col gap-2 cursor-pointer" onClick={onOpenWeather} role="button" tabIndex={0}>
        {renderHeader('Погода', <span className="text-sm text-[var(--muted)] truncate max-w-[55%]">{wx.city}</span>)}
        <div className="flex-1 flex items-center justify-center gap-3.5 sm:gap-5 px-1">
          <div className="flex items-baseline justify-center min-w-0">
            <SmoothClockDisplay
              now={now}
              tf={prefs.tf}
              className="text-4xl sm:text-5xl md:text-[3.35rem] font-medium tabular-nums leading-none tracking-tight text-[var(--text)]"
            />
          </div>

          <span className="h-11 sm:h-12 w-px bg-[var(--bd)] shrink-0" aria-hidden="true" />

          <div className="flex items-center gap-2.5 sm:gap-3.5 min-w-0">
            <WxIcon key={info[0]} kind={info[0]} strokeWidth={1.75} className="anim-value-swap w-11 h-11 sm:w-14 sm:h-14 shrink-0" />
            <b className="text-4xl sm:text-5xl md:text-[3.35rem] font-medium tabular-nums leading-none whitespace-nowrap">
              {tempPrefix}
              {tempDigits}
              {tuLabel}
            </b>
          </div>
        </div>
        <div key={info[1]} className="anim-value-swap flex items-center justify-center gap-3 text-xs sm:text-sm text-[var(--muted)]">
          <span className="truncate">{info[1]}</span>
          <span className="inline-flex items-center gap-1 tabular-nums shrink-0">
            <Wind className="w-3.5 h-3.5 text-[#7dd3fc]" />
            {fmtWind(v.cur.w)}
          </span>
          <span className="inline-flex items-center gap-1 tabular-nums shrink-0">
            <Droplets className="w-3.5 h-3.5 text-[#60a5fa]" />
            {v.cur.h}%
          </span>
        </div>

        <div className="grid grid-cols-4 gap-1.5 mt-1 shrink-0">
          {skin === 'days'
            ? v.days.slice(0, 4).map((d) => {
                const di = weatherCodeToInfo(d.c, true);
                const dt = new Date(d.d + 'T12:00:00');
                const label =
                  d.d === v.today
                    ? 'Сегодня'
                    : dt.toLocaleDateString('ru-RU', { weekday: 'short' });
                const dayTemp = fmtDeg(d.hi, prefs.wu);
                return (
                  <div key={d.d} className="flex flex-col items-center gap-1.5 py-1 transition-all duration-300">
                    <span className="text-xs text-[var(--muted)] capitalize whitespace-nowrap">{label}</span>
                    <WxIcon key={di[0]} kind={di[0]} className="anim-value-swap w-7 h-7" />
                    <b key={dayTemp} className="anim-value-swap text-base font-semibold tabular-nums">
                      {dayTemp}
                    </b>
                  </div>
                );
              })
            : v.hours.slice(0, 4).map((h) => {
                const hi = weatherCodeToInfo(h.c, h.day);
                const hourTemp = fmtDeg(h.t, prefs.wu);
                return (
                  <div key={h.ts} className="flex flex-col items-center gap-1.5 py-1 transition-all duration-300">
                    <span className="text-xs text-[var(--muted)] tabular-nums whitespace-nowrap">
                      {fmtHour(h.h, prefs.tf)}
                    </span>
                    <WxIcon key={hi[0]} kind={hi[0]} className="anim-value-swap w-7 h-7" />
                    <b key={hourTemp} className="anim-value-swap text-base font-semibold tabular-nums">
                      {hourTemp}
                    </b>
                  </div>
                );
              })}
        </div>
      </div>
    );
  };

  const renderMusic = () => {
    const tr = music.currentTrack;
    const isExternal = Boolean(tr?.isExternal);
    const trackSeed = tr?.id || tr?.title || 'idle';
    const subTitleText = tr
      ? [tr.artist, tr.album].filter(Boolean).join(' · ') || (isExternal ? 'Музыка / Радио' : 'Локальный файл')
      : music.needsMediaPermission
      ? 'Нажмите «Перехват» для музыки и радио или выберите треки'
      : 'Нажмите на обложку, чтобы выбрать аудиофайлы';

    const handleArtworkClick = () => {
      if (isExternal && music.onOpenSourceApp) {
        music.onOpenSourceApp();
      } else {
        music.onPickFiles();
      }
    };

    const progressBar = (
      <div className="w-full shrink-0">
        <div
          onClick={(e) => {
            if (!music.duration) return;
            const rect = e.currentTarget.getBoundingClientRect();
            music.onSeekRatio((e.clientX - rect.left) / rect.width);
          }}
          role="slider"
          aria-label="Перемотка трека"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(music.progressPct)}
          className="py-2 cursor-pointer group"
        >
          <div className="relative h-1.5 group-hover:h-2 rounded-full bg-[var(--pgt)] transition-all">
            <div
              className="h-full rounded-full bg-[var(--blue)] transition-[width] duration-150"
              style={{ width: `${music.progressPct.toFixed(1)}%` }}
            />
            {music.duration > 0 && (
              <span
                aria-hidden="true"
                className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-3 h-3 rounded-full bg-white shadow-md ring-2 ring-[var(--blue)]/60 transition-[left,transform] duration-150 group-hover:scale-125 pointer-events-none"
                style={{ left: `${Math.min(100, Math.max(0, music.progressPct)).toFixed(1)}%` }}
              />
            )}
          </div>
        </div>
        <div className="flex justify-between text-[0.7rem] text-[var(--tt)] tabular-nums leading-none">
          <span>{fmtTrackTime(music.currentTime)}</span>
          <span>{fmtTrackTime(music.duration)}</span>
        </div>
      </div>
    );

    const controls = (
      <div className="w-full grid grid-cols-[1fr_auto_1fr] items-center shrink-0">
        <div aria-hidden="true" />
        <div className={`flex items-center justify-center ${expanded ? 'gap-6 sm:gap-8' : 'gap-4 sm:gap-5'}`}>
          <button
            type="button"
            onClick={music.onPrev}
            aria-label="Назад"
            className="w-11 h-11 rounded-full grid place-items-center text-[var(--pt)] hover:bg-[var(--panel2)]/80 active:scale-95 transition"
          >
            <SkipBack className={expanded ? 'w-6 h-6 fill-current' : 'w-5 h-5 fill-current'} />
          </button>
          <button
            type="button"
            onClick={music.onTogglePlay}
            aria-label={music.playing ? 'Пауза' : 'Играть'}
            className="w-13 h-13 sm:w-14 sm:h-14 grid place-items-center rounded-full bg-[var(--blue)] text-[var(--onb)] shadow-lg hover:brightness-110 active:scale-95 transition"
          >
            {music.playing ? (
              <Pause className="w-6 h-6 fill-current" />
            ) : (
              <Play className="w-6 h-6 fill-current ml-0.5" />
            )}
          </button>
          <button
            type="button"
            onClick={music.onNext}
            aria-label="Вперёд"
            className="w-11 h-11 rounded-full grid place-items-center text-[var(--pt)] hover:bg-[var(--panel2)]/80 active:scale-95 transition"
          >
            <SkipForward className="w-6 h-6 fill-current" />
          </button>
        </div>
        <div className="justify-self-end">
          <button
            type="button"
            onClick={handleArtworkClick}
            title={isExternal ? `Открыть ${tr?.sourceApp || 'приложение'}` : 'Выбрать треки с устройства'}
            aria-label={isExternal ? 'Открыть приложение плеера' : 'Выбрать музыку'}
            className="w-11 h-11 rounded-xl grid place-items-center text-[var(--muted)] hover:text-[var(--text)] hover:bg-[var(--panel2)]/70 active:scale-95 transition"
          >
            {isExternal ? <ExternalLink className="w-4 h-4" /> : <FolderOpen className="w-4 h-4" />}
          </button>
        </div>
      </div>
    );

    const renderInterceptButton = (tone: 'default' | 'dark' | 'light' = 'default') => {
      if (!music.needsMediaPermission || !music.onGrantMediaAccess) return null;
      const cls =
        tone === 'light'
          ? 'bg-[#f97316]/15 text-[#c2410c] hover:bg-[#f97316]/25'
          : tone === 'dark'
          ? 'bg-white/15 text-white hover:bg-white/25'
          : 'bg-[var(--blue)]/15 text-[var(--blue)] hover:bg-[var(--blue)]/25';
      return (
        <button
          type="button"
          onClick={music.onGrantMediaAccess}
          title="Выдать доступ к уведомлениям (Особые разрешения) для перехвата музыки и радио"
          className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-medium transition-colors shrink-0 ${cls}`}
        >
          <Radio className="w-3.5 h-3.5 shrink-0" />
          Перехват
        </button>
      );
    };

    const musicHeader = (
      <div className="flex items-center justify-between gap-2 shrink-0 min-h-[2.25rem]">
        <div className="flex items-center gap-2 min-w-0">
          <span className="text-[var(--muted)] text-base font-normal tracking-tight shrink-0">Музыка</span>
          {isExternal && (
            <>
              <span className="text-[var(--dim)] text-xs shrink-0" aria-hidden="true">·</span>
              <button
                type="button"
                onClick={() => music.onOpenSourceApp?.()}
                className="inline-flex items-center gap-1 text-xs font-medium text-[var(--blue)] hover:underline truncate min-w-0"
                title={`Открыть ${tr?.sourceApp || 'плеер'}`}
              >
                <Radio className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">{tr?.sourceApp || 'Внешний плеер'}</span>
              </button>
            </>
          )}
          {renderInterceptButton('default')}
        </div>

        {onToggleExpand && (
          <button
            type="button"
            onClick={onToggleExpand}
            aria-label={expanded ? 'Свернуть плеер' : 'Развернуть плеер на всю ширину'}
            title={expanded ? 'Свернуть плеер' : 'На всю ширину экрана'}
            className={`flex items-center gap-2 px-3.5 h-9 rounded-xl border border-[var(--bd)]/50 text-xs md:text-sm font-medium shadow-sm transition-colors shrink-0 ${
              expanded
                ? 'bg-[var(--blue)] text-[var(--onb)]'
                : 'bg-[var(--panel2)] text-[var(--text)] hover:opacity-90'
            }`}
          >
            {expanded ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
            <span>{expanded ? 'Свернуть' : 'На всю ширину'}</span>
          </button>
        )}
      </div>
    );

    const renderCoverArt = (sizeCls: string, radiusCls = 'rounded-2xl') => (
      <button
        type="button"
        onClick={handleArtworkClick}
        className={`${sizeCls} ${radiusCls} shrink-0 overflow-hidden relative shadow-lg hover:scale-[1.02] active:scale-[0.98] transition-transform`}
        style={{
          background: tr?.art
            ? undefined
            : 'radial-gradient(circle at 35% 30%, color-mix(in srgb, var(--blue) 45%, #1f2433), #161923 72%)',
        }}
        aria-label={isExternal ? 'Открыть приложение плеера' : 'Выбрать музыку'}
      >
        {tr?.art ? (
          <img
            src={tr.art}
            alt={tr.title}
            className="w-full h-full object-cover"
            referrerPolicy="no-referrer"
          />
        ) : (
          <span className="w-full h-full grid place-items-center text-white/65">
            <Disc3 className={`${expanded ? 'w-16 h-16' : 'w-9 h-9'} ${music.playing ? 'anim-vinyl-spin' : ''}`} />
          </span>
        )}
      </button>
    );

    // Skin 2: Orbital Ring — Warm atmospheric gradient, centered cover inside 270deg golden ring, crisp white Play button
    if (skin === 'orbital') {
      const pct = Math.max(0, Math.min(1, music.progressPct / 100));
      const r = 88;
      const startDeg = 135;
      const sweepDeg = 270;
      const arcLen = 2 * Math.PI * r * (sweepDeg / 360);
      const degToPt = (deg: number) => {
        const rad = (deg * Math.PI) / 180;
        return { x: 100 + r * Math.cos(rad), y: 100 + r * Math.sin(rad) };
      };
      const startPt = degToPt(startDeg);
      const endPt = degToPt(startDeg + sweepDeg);
      const dotPt = degToPt(startDeg + sweepDeg * pct);
      const ringPath = `M ${startPt.x.toFixed(2)} ${startPt.y.toFixed(2)} A ${r} ${r} 0 1 1 ${endPt.x.toFixed(2)} ${endPt.y.toFixed(2)}`;

      const handleRingSeek = (e: React.MouseEvent<SVGSVGElement>) => {
        if (!music.duration) return;
        const rect = e.currentTarget.getBoundingClientRect();
        const cx = rect.left + rect.width / 2;
        const cy = rect.top + rect.height / 2;
        let deg = (Math.atan2(e.clientY - cy, e.clientX - cx) * 180) / Math.PI;
        if (deg < 0) deg += 360;
        const rel = (deg - startDeg + 360) % 360;
        if (rel <= sweepDeg) {
          music.onSeekRatio(rel / sweepDeg);
        } else {
          music.onSeekRatio(rel > 315 ? 0 : 1);
        }
      };

      const orbitalPalettes = [
        'linear-gradient(160deg, #8c522e 0%, #462b1c 48%, #1d1512 100%)', // Terracotta copper
        'linear-gradient(160deg, #436456 0%, #273b35 50%, #151e1c 100%)', // Forest sage
        'linear-gradient(160deg, #355464 0%, #21343e 50%, #141c21 100%)', // Deep ocean slate
      ];
      let seedHash = 0;
      for (let i = 0; i < trackSeed.length; i++) seedHash = (seedHash * 31 + trackSeed.charCodeAt(i)) | 0;
      const orbBg = orbitalPalettes[Math.abs(seedHash) % orbitalPalettes.length];

      const ringBoxSize = expanded ? 'w-38 h-38 sm:w-44 sm:h-44' : 'w-30 h-30 sm:w-34 sm:h-34';
      const innerArtSize = expanded ? 'w-28 h-28 sm:w-32 sm:h-32' : 'w-21 h-21 sm:w-24 sm:h-24';

      const orbitalDial = (
        <div className={`relative ${ringBoxSize} shrink-0 grid place-items-center`}>
          <svg
            viewBox="0 0 200 200"
            onClick={handleRingSeek}
            className="absolute inset-0 w-full h-full cursor-pointer"
            role="slider"
            aria-label="Перемотка трека по дуге"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(music.progressPct)}
          >
            <defs>
              <linearGradient id="orbital-arc-grad" x1="0%" y1="100%" x2="100%" y2="0%">
                <stop offset="0%" stopColor="#f59e0b" />
                <stop offset="60%" stopColor="#fcd34d" />
                <stop offset="100%" stopColor="#fef3c7" />
              </linearGradient>
            </defs>
            <path
              d={ringPath}
              fill="none"
              stroke="rgba(255,255,255,0.22)"
              strokeWidth="4"
              strokeLinecap="round"
            />
            <path
              d={ringPath}
              fill="none"
              stroke="url(#orbital-arc-grad)"
              strokeWidth="4.6"
              strokeLinecap="round"
              strokeDasharray={arcLen}
              strokeDashoffset={arcLen * (1 - pct)}
              style={{ transition: 'stroke-dashoffset 160ms linear' }}
            />
            {music.duration > 0 && (
              <circle
                cx={dotPt.x}
                cy={dotPt.y}
                r="5.5"
                fill="#fef3c7"
                stroke="#f59e0b"
                strokeWidth="2"
              />
            )}
          </svg>
          {renderCoverArt(innerArtSize, 'rounded-full')}
        </div>
      );

      return (
        <div className="flex-1 min-h-0 flex flex-col gap-1.5 relative text-white">
          <div
            aria-hidden="true"
            className="absolute -inset-6 pointer-events-none transition-[background] duration-700"
            style={{ background: orbBg }}
          />
          {tr?.art && (
            <div
              aria-hidden="true"
              className="absolute -inset-6 opacity-[0.14] blur-2xl scale-110 pointer-events-none bg-center bg-cover"
              style={{ backgroundImage: `url("${tr.art}")` }}
            />
          )}
          <div className="relative z-10 flex-1 min-h-0 flex flex-col justify-between gap-1.5">
            <div className="flex items-center justify-between gap-2 shrink-0 min-h-[2.25rem]">
              <div className="flex items-center gap-2 min-w-0">
                <span className="text-white/70 text-base font-normal tracking-tight shrink-0">Музыка</span>
                {isExternal && (
                  <>
                    <span className="text-white/35 text-xs shrink-0" aria-hidden="true">·</span>
                    <button
                      type="button"
                      onClick={() => music.onOpenSourceApp?.()}
                      className="inline-flex items-center gap-1 text-xs font-medium text-[#fcd34d] hover:underline truncate min-w-0"
                    >
                      <Radio className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">{tr?.sourceApp || 'Плеер'}</span>
                    </button>
                  </>
                )}
                {renderInterceptButton('dark')}
              </div>
              {onToggleExpand && (
                <button
                  type="button"
                  onClick={onToggleExpand}
                  aria-label={expanded ? 'Свернуть плеер' : 'Развернуть плеер на всю ширину'}
                  className="flex items-center gap-2 px-3.5 h-9 rounded-xl bg-white/15 hover:bg-white/25 text-white text-xs md:text-sm font-medium backdrop-blur-md transition shrink-0"
                >
                  {expanded ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
                  <span>{expanded ? 'Свернуть' : 'На всю ширину'}</span>
                </button>
              )}
            </div>

            <div className="flex-1 min-h-0 flex flex-col items-center justify-evenly gap-1 max-w-2xl w-full mx-auto">
              <div key={trackSeed} className="anim-data-fade text-center min-w-0 max-w-full px-3">
                <b className={`block ${expanded ? 'text-xl sm:text-2xl' : 'text-base sm:text-lg'} font-semibold truncate leading-tight text-white`}>
                  {tr ? tr.title : 'Нет трека'}
                </b>
                <span className="block text-xs sm:text-sm text-white/70 truncate mt-0.5">
                  {subTitleText}
                </span>
                <div className="mt-1 inline-flex items-center gap-2 text-xs text-[#fcd34d]/90 tabular-nums">
                  <span>{fmtTrackTime(music.currentTime)}</span>
                  <span className="text-white/35">|</span>
                  <span>{fmtTrackTime(music.duration)}</span>
                </div>
              </div>

              {orbitalDial}
            </div>

            <div className="w-full max-w-xl mx-auto grid grid-cols-[1fr_auto_1fr] items-center shrink-0 pt-0.5">
              <div aria-hidden="true" />
              <div className={`flex items-center justify-center ${expanded ? 'gap-7 sm:gap-9' : 'gap-4 sm:gap-6'}`}>
                <button
                  type="button"
                  onClick={music.onPrev}
                  aria-label="Назад"
                  className="w-11 h-11 rounded-full grid place-items-center text-white/90 hover:bg-white/15 active:scale-95 transition"
                >
                  <SkipBack className="w-5 h-5 fill-current" />
                </button>
                <button
                  type="button"
                  onClick={music.onTogglePlay}
                  aria-label={music.playing ? 'Пауза' : 'Играть'}
                  className="w-13 h-13 sm:w-14 sm:h-14 grid place-items-center rounded-full bg-white text-[#1d1715] shadow-xl hover:scale-[1.03] active:scale-95 transition"
                >
                  {music.playing ? (
                    <Pause className="w-6 h-6 fill-current" />
                  ) : (
                    <Play className="w-6 h-6 fill-current ml-0.5" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={music.onNext}
                  aria-label="Вперёд"
                  className="w-11 h-11 rounded-full grid place-items-center text-white/90 hover:bg-white/15 active:scale-95 transition"
                >
                  <SkipForward className="w-5 h-5 fill-current" />
                </button>
              </div>
              <div className="justify-self-end">
                <button
                  type="button"
                  onClick={handleArtworkClick}
                  title={isExternal ? `Открыть ${tr?.sourceApp || 'приложение'}` : 'Выбрать треки'}
                  aria-label="Источник музыки"
                  className="w-11 h-11 rounded-xl grid place-items-center text-[#fcd34d]/85 hover:bg-white/15 active:scale-95 transition"
                >
                  {isExternal ? <ExternalLink className="w-4 h-4" /> : <FolderOpen className="w-4 h-4" />}
                </button>
              </div>
            </div>
          </div>
        </div>
      );
    }

    // Skin 3: Luminous Aurora / Silk / Neon Pulse / Spectrum Visualizer
    if (skin === 'viz') {
      const vizLabel =
        vizStyle === 'aurora'
          ? 'Аврора'
          : vizStyle === 'silk'
          ? 'Шёлк'
          : vizStyle === 'pulse'
          ? 'Импульс'
          : 'Спектр';
      const vizVariant: VisualizerVariant = vizStyle;

      return (
        <div className="flex-1 min-h-0 flex flex-col gap-2 relative">
          {tr?.art && (
            <div
              aria-hidden="true"
              className="absolute -inset-4 opacity-[0.12] blur-2xl scale-110 pointer-events-none bg-center bg-cover"
              style={{ backgroundImage: `url("${tr.art}")` }}
            />
          )}
          <div className="relative z-10 flex-1 min-h-0 flex flex-col gap-2">
            {musicHeader}
            <div
              className={`flex-1 min-h-0 flex flex-col justify-between min-w-0 ${
                expanded ? 'max-w-4xl w-full mx-auto gap-3 px-2 sm:px-4 pt-1 pb-0.5' : 'gap-2.5'
              }`}
            >
              <div className="flex items-center justify-between gap-3 min-w-0 shrink-0">
                <div key={trackSeed} className="anim-data-fade flex items-center gap-3.5 min-w-0 flex-1">
                  {renderCoverArt(expanded ? 'w-16 h-16 sm:w-18 sm:h-18' : 'w-12 h-12 sm:w-14 sm:h-14', 'rounded-2xl')}
                  <div className="min-w-0 flex-1">
                    <b className={`block ${expanded ? 'text-xl sm:text-2xl' : 'text-base sm:text-lg'} font-semibold truncate leading-tight`}>
                      {tr ? tr.title : 'Нет трека'}
                    </b>
                    <span className="block text-xs sm:text-sm text-[var(--muted)] truncate mt-0.5">
                      {subTitleText}
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={cycleVizStyle}
                  title="Переключить стиль визуализации"
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs font-medium text-[var(--muted)] hover:text-[var(--text)] hover:bg-[var(--panel2)]/70 transition shrink-0"
                >
                  <Sparkles className="w-3.5 h-3.5 text-[var(--blue)]" />
                  <span>{vizLabel}</span>
                </button>
              </div>

              <div
                onClick={cycleVizStyle}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    cycleVizStyle();
                  }
                }}
                aria-label={`Стиль визуализации: ${vizLabel}. Нажмите для смены`}
                title="Нажмите, чтобы сменить эффект визуализации"
                className={`relative flex-1 ${expanded ? 'min-h-[120px]' : 'min-h-[76px]'} flex flex-col overflow-hidden cursor-pointer`}
              >
                <MusicVisualizer
                  playing={music.playing}
                  isExternal={isExternal}
                  trackKey={trackSeed}
                  getFrequencyData={music.getFrequencyData}
                  variant={vizVariant}
                  barCount={vizVariant === 'pulse' ? (expanded ? 58 : 36) : expanded ? 44 : 28}
                />
              </div>

              <div className="space-y-2 shrink-0">
                {progressBar}
                {controls}
              </div>
            </div>
          </div>
        </div>
      );
    }

    // Skin 4: Studio Monochrome — High-contrast Waveform Card + Thin Hairline Seek + White Transport
    if (skin === 'pulse') {
      const stageCls = studioLightStage
        ? 'bg-[#f1f4f9] text-[#141720] shadow-inner'
        : 'bg-[#13161f] text-white border border-white/10';
      const waveColor = studioLightStage ? '#1a1e29' : '#f1f5f9';

      return (
        <div className="flex-1 min-h-0 flex flex-col gap-2 relative">
          <div
            aria-hidden="true"
            className="absolute -inset-6 pointer-events-none"
            style={{ background: 'linear-gradient(180deg, #252a34 0%, #1c2029 100%)' }}
          />
          <div className="relative z-10 flex-1 min-h-0 flex flex-col justify-between gap-2 text-white">
            <div className="flex items-center justify-between gap-2 shrink-0 min-h-[2.25rem]">
              <div className="flex items-center gap-2 min-w-0">
                <button
                  type="button"
                  onClick={toggleStudioStage}
                  title="Переключить светлую/тёмную сцену"
                  className="px-3 h-9 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-medium text-white/85 transition-colors shrink-0"
                >
                  {studioLightStage ? 'Светлая сцена' : 'Тёмная сцена'}
                </button>
                {isExternal && (
                  <button
                    type="button"
                    onClick={() => music.onOpenSourceApp?.()}
                    className="inline-flex items-center gap-1 text-xs font-medium text-white/90 hover:underline truncate min-w-0"
                  >
                    <Radio className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">{tr?.sourceApp || 'Плеер'}</span>
                  </button>
                )}
                {renderInterceptButton('dark')}
              </div>
              {onToggleExpand && (
                <button
                  type="button"
                  onClick={onToggleExpand}
                  aria-label={expanded ? 'Свернуть плеер' : 'Развернуть плеер на всю ширину'}
                  className="flex items-center gap-2 px-3.5 h-9 rounded-xl bg-white/15 hover:bg-white/25 text-white text-xs md:text-sm font-medium transition shrink-0"
                >
                  {expanded ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
                  <span>{expanded ? 'Свернуть' : 'На всю ширину'}</span>
                </button>
              )}
            </div>

            <div className={`flex-1 min-h-0 flex flex-col justify-between gap-2.5 ${expanded ? 'max-w-4xl w-full mx-auto px-2 sm:px-4' : ''}`}>
              {/* Stark high-contrast monochrome soundwave stage */}
              <div
                onClick={toggleStudioStage}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    toggleStudioStage();
                  }
                }}
                title="Нажмите, чтобы сменить фон волны"
                className={`relative flex-1 ${expanded ? 'min-h-[115px]' : 'min-h-[78px]'} rounded-2xl px-4 py-2 overflow-hidden flex items-center cursor-pointer transition-colors ${stageCls}`}
              >
                <MusicVisualizer
                  playing={music.playing}
                  isExternal={isExternal}
                  trackKey={trackSeed}
                  getFrequencyData={music.getFrequencyData}
                  variant="mono"
                  monoColor={waveColor}
                  barCount={expanded ? 58 : 36}
                />
              </div>

              {/* Left-aligned title + right utility icon */}
              <div className="flex items-center justify-between gap-3 min-w-0 shrink-0">
                <div key={trackSeed} className="anim-data-fade min-w-0 flex-1">
                  <b className={`block ${expanded ? 'text-xl sm:text-2xl' : 'text-base sm:text-lg'} font-semibold truncate leading-tight text-white`}>
                    {tr ? tr.title : 'Нет трека'}
                  </b>
                  <span className="block text-xs sm:text-sm text-white/60 truncate mt-0.5">
                    {subTitleText}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={handleArtworkClick}
                  title={isExternal ? `Открыть ${tr?.sourceApp || 'приложение'}` : 'Выбрать треки с устройства'}
                  aria-label="Выбрать источник музыки"
                  className="w-10 h-10 rounded-xl grid place-items-center text-white/75 hover:text-white hover:bg-white/10 transition shrink-0"
                >
                  {isExternal ? <ExternalLink className="w-4 h-4" /> : <FolderOpen className="w-4 h-4" />}
                </button>
              </div>

              {/* 1px Crisp Hairline Seek Track */}
              <div className="w-full shrink-0">
                <div
                  onClick={(e) => {
                    if (!music.duration) return;
                    const rect = e.currentTarget.getBoundingClientRect();
                    music.onSeekRatio((e.clientX - rect.left) / rect.width);
                  }}
                  role="slider"
                  aria-label="Перемотка трека"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={Math.round(music.progressPct)}
                  className="py-2 cursor-pointer group"
                >
                  <div className="relative h-[2px] rounded-full bg-white/25">
                    <div
                      className="h-full rounded-full bg-white transition-[width] duration-150"
                      style={{ width: `${music.progressPct.toFixed(1)}%` }}
                    />
                    {music.duration > 0 && (
                      <span
                        aria-hidden="true"
                        className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-2.5 h-2.5 rounded-full bg-white shadow transition-[left,transform] duration-150 group-hover:scale-125 pointer-events-none"
                        style={{ left: `${Math.min(100, Math.max(0, music.progressPct)).toFixed(1)}%` }}
                      />
                    )}
                  </div>
                </div>
                <div className="flex justify-between text-[0.7rem] text-white/55 tabular-nums leading-none">
                  <span>{fmtTrackTime(music.currentTime)}</span>
                  <span>{fmtTrackTime(music.duration)}</span>
                </div>
              </div>

              {/* Crisp White Centered Transport */}
              <div className={`flex items-center justify-center ${expanded ? 'gap-8 sm:gap-10' : 'gap-6'} shrink-0`}>
                <button
                  type="button"
                  onClick={music.onPrev}
                  aria-label="Назад"
                  className="w-11 h-11 rounded-full grid place-items-center text-white/90 hover:bg-white/10 active:scale-95 transition"
                >
                  <SkipBack className="w-5 h-5 fill-current" />
                </button>
                <button
                  type="button"
                  onClick={music.onTogglePlay}
                  aria-label={music.playing ? 'Пауза' : 'Играть'}
                  className="w-13 h-13 sm:w-14 sm:h-14 grid place-items-center rounded-full bg-white text-[#1a1f29] shadow-lg hover:scale-[1.03] active:scale-95 transition"
                >
                  {music.playing ? (
                    <Pause className="w-6 h-6 fill-current" />
                  ) : (
                    <Play className="w-6 h-6 fill-current ml-0.5" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={music.onNext}
                  aria-label="Вперёд"
                  className="w-11 h-11 rounded-full grid place-items-center text-white/90 hover:bg-white/10 active:scale-95 transition"
                >
                  <SkipForward className="w-5 h-5 fill-current" />
                </button>
              </div>
            </div>
          </div>
        </div>
      );
    }

    // Skin 3: Spinning Vinyl Turntable
    if (skin === 'vinyl') {
      const discSize = expanded ? 'w-44 h-44 sm:w-56 sm:h-56' : 'w-28 h-28 sm:w-32 sm:h-32';
      const labelSize = expanded ? 'w-18 h-18 sm:w-22 sm:h-22' : 'w-11 h-11 sm:w-12 sm:h-12';

      const turntable = (
        <div className="relative shrink-0 grid place-items-center p-1.5">
          <button
            type="button"
            onClick={handleArtworkClick}
            aria-label={isExternal ? 'Открыть приложение плеера' : 'Выбрать музыку'}
            className={`${discSize} relative rounded-full shadow-xl grid place-items-center anim-vinyl-spin cursor-pointer hover:brightness-105 transition-[filter]`}
            style={{
              animationPlayState: music.playing ? 'running' : 'paused',
              background:
                'repeating-radial-gradient(circle, #141720 0px, #141720 2px, #1d212e 3px, #151822 5px)',
              boxShadow: 'inset 0 0 0 2px rgba(255,255,255,0.08), 0 10px 28px rgba(0,0,0,0.4)',
            }}
          >
            {/* Specular turntable sheen */}
            <span
              aria-hidden="true"
              className="absolute inset-0 rounded-full pointer-events-none"
              style={{
                background:
                  'conic-gradient(from 40deg, transparent 0deg, rgba(255,255,255,0.12) 28deg, transparent 62deg, transparent 180deg, rgba(255,255,255,0.09) 212deg, transparent 245deg)',
              }}
            />
            {/* Center label */}
            <span
              className={`${labelSize} relative rounded-full overflow-hidden border-2 border-[#0e1017] grid place-items-center shadow-md`}
              style={{
                background: tr?.art
                  ? undefined
                  : 'linear-gradient(135deg, var(--blue), #22d3ee)',
              }}
            >
              {tr?.art ? (
                <img
                  src={tr.art}
                  alt={tr.title}
                  className="w-full h-full object-cover"
                  referrerPolicy="no-referrer"
                />
              ) : (
                <Disc3 className="w-5 h-5 text-white/85" />
              )}
              <span
                aria-hidden="true"
                className="absolute w-2.5 h-2.5 rounded-full bg-[#141720] ring-2 ring-white/35"
              />
            </span>
          </button>

          {/* Pivoted Tonearm */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute top-1 right-1 origin-[85%_15%] transition-transform duration-500 ease-out"
            style={{
              transform: music.playing ? 'rotate(14deg)' : 'rotate(-16deg)',
            }}
          >
            <svg width={expanded ? '56' : '38'} height={expanded ? '96' : '64'} viewBox="0 0 40 68">
              <circle cx="32" cy="8" r="6" fill="var(--panel2)" stroke="var(--muted)" strokeWidth="1.8" />
              <path
                d="M32 8 L22 44 L14 57"
                fill="none"
                stroke="#cbd5e1"
                strokeWidth="2.6"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <rect x="9" y="54" width="8" height="5" rx="1.5" transform="rotate(30 13 56)" fill="var(--blue)" />
            </svg>
          </div>
        </div>
      );

      return (
        <div className="flex-1 min-h-0 flex flex-col gap-2">
          {musicHeader}
          <div
            className={`flex-1 min-h-0 flex ${
              expanded ? 'flex-col md:flex-row items-center justify-center gap-6 md:gap-10 px-2' : 'flex-col justify-center gap-3'
            } min-w-0`}
          >
            {expanded ? (
              <>
                {turntable}
                <div className="w-full max-w-xl flex-1 min-w-0 flex flex-col justify-center gap-4">
                  <div key={trackSeed} className="anim-data-fade min-w-0">
                    <b className="block text-2xl sm:text-3xl font-semibold truncate leading-tight">
                      {tr ? tr.title : 'Нет трека'}
                    </b>
                    <span className="block text-sm text-[var(--muted)] truncate mt-1">{subTitleText}</span>
                  </div>
                  <div className="h-14 py-1 overflow-hidden">
                    <MusicVisualizer
                      playing={music.playing}
                      isExternal={isExternal}
                      trackKey={trackSeed}
                      getFrequencyData={music.getFrequencyData}
                      variant="spectrum"
                      barCount={34}
                    />
                  </div>
                  {progressBar}
                  {controls}
                </div>
              </>
            ) : (
              <>
                <div key={trackSeed} className="anim-data-fade flex items-center gap-3.5 min-w-0">
                  {turntable}
                  <div className="min-w-0 flex-1 flex flex-col gap-2">
                    <div className="min-w-0">
                      <b className="block text-base sm:text-lg font-semibold truncate leading-tight">
                        {tr ? tr.title : 'Нет трека'}
                      </b>
                      <span className="block text-xs text-[var(--muted)] truncate mt-0.5">{subTitleText}</span>
                    </div>
                    <div className="h-7 py-0.5 overflow-hidden">
                      <MusicVisualizer
                        playing={music.playing}
                        isExternal={isExternal}
                        trackKey={trackSeed}
                        getFrequencyData={music.getFrequencyData}
                        variant="compact"
                        barCount={16}
                      />
                    </div>
                  </div>
                </div>
                {progressBar}
                {controls}
              </>
            )}
          </div>
        </div>
      );
    }

    // Skin 6: Gradient Typography Player — Full-bleed gradient card, bold centered title, no cover box, crisp slider
    if (skin === 'mini') {
      const gradThemes = [
        {
          name: 'Закат',
          bg: 'linear-gradient(135deg, #be185d 0%, #c2410c 100%)',
          isLight: false,
          playText: '#db2777',
          fillBg: 'linear-gradient(90deg, #38bdf8 0%, #ffffff 100%)',
          dotColor: '#ffffff',
        },
        {
          name: 'Фиолет',
          bg: 'linear-gradient(135deg, #581c87 0%, #2e1065 55%, #172554 100%)',
          isLight: false,
          playText: '#6d28d9',
          fillBg: 'linear-gradient(90deg, #a78bfa 0%, #fb923c 100%)',
          dotColor: '#ffffff',
        },
        {
          name: 'Полночь',
          bg: 'linear-gradient(145deg, #1e1b4b 0%, #0f172a 100%)',
          isLight: false,
          playText: '#1e1b4b',
          fillBg: '#818cf8',
          dotColor: '#ffffff',
        },
        {
          name: 'Светлый',
          bg: 'linear-gradient(145deg, #f1f5f9 0%, #e2e8f0 100%)',
          isLight: true,
          playText: '#ffffff',
          fillBg: '#f97316',
          dotColor: '#f97316',
        },
      ];
      const theme = gradThemes[gradThemeIdx % gradThemes.length];
      const fgPrimary = theme.isLight ? 'text-[#111827]' : 'text-white';
      const fgMuted = theme.isLight ? 'text-[#4b5563]' : 'text-white/75';
      const fgSubtle = theme.isLight ? 'text-[#6b7280]' : 'text-white/65';
      const trackBg = theme.isLight ? 'bg-black/12' : 'bg-white/25';

      return (
        <div className={`flex-1 min-h-0 flex flex-col gap-2 relative ${fgPrimary}`}>
          <div
            aria-hidden="true"
            className="absolute -inset-6 pointer-events-none transition-[background] duration-500"
            style={{ background: theme.bg }}
          />
          <div className="relative z-10 flex-1 min-h-0 flex flex-col justify-between gap-2">
            <div className="flex items-center justify-between gap-2 shrink-0 min-h-[2.25rem]">
              <div className="flex items-center gap-2 min-w-0">
                <button
                  type="button"
                  onClick={cycleGradTheme}
                  title="Сменить палитру градиента"
                  className={`px-3 h-9 rounded-xl text-xs font-medium transition-colors shrink-0 ${
                    theme.isLight
                      ? 'bg-black/8 hover:bg-black/14 text-[#111827]'
                      : 'bg-white/15 hover:bg-white/25 text-white'
                  }`}
                >
                  {theme.name}
                </button>
                {isExternal && (
                  <button
                    type="button"
                    onClick={() => music.onOpenSourceApp?.()}
                    className={`inline-flex items-center gap-1 text-xs font-medium hover:underline truncate min-w-0 ${fgPrimary}`}
                  >
                    <Radio className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">{tr?.sourceApp || 'Плеер'}</span>
                  </button>
                )}
                {renderInterceptButton(theme.isLight ? 'light' : 'dark')}
              </div>
              {onToggleExpand && (
                <button
                  type="button"
                  onClick={onToggleExpand}
                  aria-label={expanded ? 'Свернуть плеер' : 'Развернуть плеер на всю ширину'}
                  className={`flex items-center gap-2 px-3.5 h-9 rounded-xl text-xs md:text-sm font-medium transition shrink-0 ${
                    theme.isLight
                      ? 'bg-black/8 hover:bg-black/14 text-[#111827]'
                      : 'bg-white/18 hover:bg-white/28 text-white'
                  }`}
                >
                  {expanded ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
                  <span>{expanded ? 'Свернуть' : 'На всю ширину'}</span>
                </button>
              )}
            </div>

            <div className={`flex-1 min-h-0 flex flex-col justify-center ${expanded ? 'gap-5 max-w-3xl w-full mx-auto px-2 sm:px-4' : 'gap-3.5'} min-w-0`}>
              <div key={trackSeed} className="anim-data-fade text-center min-w-0 px-2">
                <b className={`block ${expanded ? 'text-3xl sm:text-4xl' : 'text-xl sm:text-2xl'} font-bold truncate leading-tight`}>
                  {tr ? tr.title : 'Нет трека'}
                </b>
                <span className={`block text-xs sm:text-sm ${fgMuted} truncate mt-1`}>
                  {subTitleText}
                </span>
              </div>

              {/* Gradient Slider */}
              <div className="w-full shrink-0">
                <div
                  onClick={(e) => {
                    if (!music.duration) return;
                    const rect = e.currentTarget.getBoundingClientRect();
                    music.onSeekRatio((e.clientX - rect.left) / rect.width);
                  }}
                  role="slider"
                  aria-label="Перемотка трека"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={Math.round(music.progressPct)}
                  className="py-2 cursor-pointer group"
                >
                  <div className={`relative h-1.5 group-hover:h-2 rounded-full ${trackBg} transition-all`}>
                    <div
                      className="h-full rounded-full transition-[width] duration-150"
                      style={{ width: `${music.progressPct.toFixed(1)}%`, background: theme.fillBg }}
                    />
                    {music.duration > 0 && (
                      <span
                        aria-hidden="true"
                        className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-3.5 h-3.5 rounded-full shadow-md transition-[left,transform] duration-150 group-hover:scale-125 pointer-events-none"
                        style={{
                          left: `${Math.min(100, Math.max(0, music.progressPct)).toFixed(1)}%`,
                          backgroundColor: theme.dotColor,
                        }}
                      />
                    )}
                  </div>
                </div>
                <div className={`flex justify-between text-xs ${fgSubtle} tabular-nums leading-none`}>
                  <span>{fmtTrackTime(music.currentTime)}</span>
                  <span>{fmtTrackTime(music.duration)}</span>
                </div>
              </div>

              {/* Centered Gradient Deck Controls */}
              <div className="w-full grid grid-cols-[1fr_auto_1fr] items-center shrink-0">
                <div aria-hidden="true" />
                <div className={`flex items-center justify-center ${expanded ? 'gap-7 sm:gap-9' : 'gap-5'}`}>
                  <button
                    type="button"
                    onClick={music.onPrev}
                    aria-label="Назад"
                    className={`w-11 h-11 rounded-full grid place-items-center transition active:scale-95 ${
                      theme.isLight ? 'text-[#111827] hover:bg-black/8' : 'text-white hover:bg-white/15'
                    }`}
                  >
                    <SkipBack className="w-5 h-5 fill-current" />
                  </button>
                  <button
                    type="button"
                    onClick={music.onTogglePlay}
                    aria-label={music.playing ? 'Пауза' : 'Играть'}
                    className="w-13 h-13 sm:w-14 sm:h-14 grid place-items-center rounded-full shadow-xl hover:scale-[1.04] active:scale-95 transition"
                    style={{
                      backgroundColor: theme.isLight ? '#f97316' : '#ffffff',
                      color: theme.playText,
                    }}
                  >
                    {music.playing ? (
                      <Pause className="w-6 h-6 fill-current" />
                    ) : (
                      <Play className="w-6 h-6 fill-current ml-0.5" />
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={music.onNext}
                    aria-label="Вперёд"
                    className={`w-11 h-11 rounded-full grid place-items-center transition active:scale-95 ${
                      theme.isLight ? 'text-[#111827] hover:bg-black/8' : 'text-white hover:bg-white/15'
                    }`}
                  >
                    <SkipForward className="w-5 h-5 fill-current" />
                  </button>
                </div>
                <div className="justify-self-end">
                  <button
                    type="button"
                    onClick={handleArtworkClick}
                    title={isExternal ? `Открыть ${tr?.sourceApp || 'приложение'}` : 'Выбрать треки с устройства'}
                    aria-label="Источник музыки"
                    className={`w-11 h-11 rounded-xl grid place-items-center transition active:scale-95 ${
                      theme.isLight ? 'text-[#4b5563] hover:bg-black/8' : 'text-white/80 hover:bg-white/15'
                    }`}
                  >
                    {isExternal ? <ExternalLink className="w-4 h-4" /> : <FolderOpen className="w-4 h-4" />}
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      );
    }

    // Skin 1 (Default): Cover Art + Live Spectrum
    return (
      <div className="flex-1 min-h-0 flex flex-col gap-2 relative">
        {tr?.art && (
          <div
            aria-hidden="true"
            className="absolute -inset-4 opacity-[0.13] blur-2xl scale-110 pointer-events-none bg-center bg-cover"
            style={{ backgroundImage: `url("${tr.art}")` }}
          />
        )}
        <div className="relative z-10 flex-1 min-h-0 flex flex-col gap-2">
          {musicHeader}
          {expanded ? (
            <div className="flex-1 min-h-0 flex flex-col md:flex-row items-center justify-center gap-6 md:gap-10 px-2 min-w-0">
              {renderCoverArt('w-44 h-44 sm:w-56 sm:h-56', 'rounded-3xl')}
              <div className="w-full max-w-xl flex-1 min-w-0 flex flex-col justify-center gap-4">
                <div key={trackSeed} className="anim-data-fade min-w-0">
                  <b className="block text-2xl sm:text-3xl font-semibold truncate leading-tight">
                    {tr ? tr.title : 'Нет трека'}
                  </b>
                  <span className="block text-sm text-[var(--muted)] truncate mt-1">{subTitleText}</span>
                </div>
                <div className="h-16 sm:h-20 py-1 overflow-hidden">
                  <MusicVisualizer
                    playing={music.playing}
                    isExternal={isExternal}
                    trackKey={trackSeed}
                    getFrequencyData={music.getFrequencyData}
                    variant="spectrum"
                    barCount={36}
                  />
                </div>
                {progressBar}
                {controls}
              </div>
            </div>
          ) : (
            <div className="flex-1 min-h-0 flex flex-col justify-center gap-3 min-w-0">
              <div key={trackSeed} className="anim-data-fade flex items-center gap-3.5 min-w-0">
                {renderCoverArt('w-20 h-20 sm:w-22 sm:h-22', 'rounded-2xl')}
                <div className="min-w-0 flex-1 flex flex-col gap-1.5">
                  <div className="min-w-0">
                    <b className="block text-base sm:text-lg font-semibold truncate leading-tight">
                      {tr ? tr.title : 'Нет трека'}
                    </b>
                    <span className="block text-xs text-[var(--muted)] truncate mt-0.5">{subTitleText}</span>
                  </div>
                  <div className="h-7 py-0.5 overflow-hidden">
                    <MusicVisualizer
                      playing={music.playing}
                      isExternal={isExternal}
                      trackKey={trackSeed}
                      getFrequencyData={music.getFrequencyData}
                      variant="spectrum"
                      barCount={18}
                    />
                  </div>
                </div>
              </div>
              {progressBar}
              {controls}
            </div>
          )}
        </div>
      </div>
    );
  };

  const renderCompass = () => {
    const hdg = ((Math.round(smoothCompassDeg) % 360) + 360) % 360;
    const card = cardinalRu(hdg);
    const srcTxt = headingSource === 'gps' ? 'GPS' : headingSource === 'sensor' ? 'датчик' : 'нет данных';

    if (skin === 'digit') {
      return (
        <div className="flex-1 min-h-0 flex flex-col">
          {renderHeader('Компас', <span className="text-xs text-[var(--muted)]">{srcTxt}</span>)}
          <div className="flex-1 flex flex-col items-center justify-center gap-1">
            <b className="text-7xl md:text-8xl font-semibold tabular-nums leading-none">{hdg}°</b>
            <small className="text-xl text-[var(--muted)] mt-1">{card}</small>
          </div>
        </div>
      );
    }

    const ticks = Array.from({ length: 12 }, (_, i) => {
      const a = (i * Math.PI) / 6;
      const r = i % 3 ? 72 : 66;
      return {
        x1: (100 + 80 * Math.sin(a)).toFixed(1),
        y1: (100 - 80 * Math.cos(a)).toFixed(1),
        x2: (100 + r * Math.sin(a)).toFixed(1),
        y2: (100 - r * Math.cos(a)).toFixed(1),
      };
    });

    return (
      <div className="flex-1 min-h-0 flex flex-col gap-1">
        {renderHeader(
          'Компас',
          <span className="flex items-center gap-1 text-xs text-[var(--muted)]">
            <Navigation className="w-3 h-3 text-[var(--blue)]" />
            {card} · {srcTxt}
          </span>
        )}
        <svg viewBox="0 0 200 200" className="flex-1 min-h-0 w-full" role="img" aria-label="Компас">
          <circle cx="100" cy="100" r="86" fill="none" stroke="var(--bd)" strokeWidth="2" />
          <g style={{ transformOrigin: '100px 100px', transform: `rotate(${(-smoothCompassDeg).toFixed(2)}deg)` }}>
            {ticks.map((t, i) => (
              <line key={i} x1={t.x1} y1={t.y1} x2={t.x2} y2={t.y2} stroke="var(--muted)" strokeWidth="2" />
            ))}
            <g fontSize="16" fontWeight="600" textAnchor="middle" fill="var(--muted)">
              <text x="100" y="58" fill="#ff5a5f">
                С
              </text>
              <text x="146" y="106">
                В
              </text>
              <text x="100" y="152">
                Ю
              </text>
              <text x="54" y="106">
                З
              </text>
            </g>
          </g>
          <path d="M100 4l-8 14h16Z" fill="#ff5a5f" />
          <text x="100" y="112" textAnchor="middle" fontSize="30" fontWeight="600" fill="var(--text)" className="tabular-nums">
            {hdg}°
          </text>
        </svg>
      </div>
    );
  };

  const renderTpms = () => {
    const labels = ['Пер. лев.', 'Пер. прав.', 'Зад. лев.', 'Зад. прав.'];
    const { minBar, maxBar, unit } = prefs.tpms;
    const unitLbl = tpmsUnitText(unit);
    const obdVals = TPMS_WHEEL_KEYS.map((k) => (obd.tx && obdManager.isFresh(k) && obd.v[k] != null ? (obd.v[k] as number) : null));
    const hasObd = obdVals.some((v) => v !== null);
    const vals = labels.map((_, idx) => obdVals[idx] ?? prefs.tpmsManual.values[idx]);
    const isBad = (v: number | null) => v !== null && v < minBar - 0.3;
    const isWarn = (v: number | null) => v !== null && (v < minBar || v > maxBar);
    const wheelColor = (v: number | null) => (isBad(v) ? '#ff5a5f' : isWarn(v) ? '#f5b82e' : 'var(--blue)');

    if (skin === 'list') {
      return (
        <div className="flex-1 min-h-0 flex flex-col gap-2">
          {renderHeader('TPMS', <span className="text-xs text-[var(--muted)]">{unitLbl}</span>)}
          <div className="flex-1 grid grid-cols-2 grid-rows-2 gap-2 min-h-0">
            {labels.map((lb, idx) => (
              <button
                key={lb}
                type="button"
                onClick={onOpenTpmsModal}
                className="rounded-2xl bg-[var(--panel2)] px-3.5 py-3 flex flex-col justify-center gap-1 text-left hover:brightness-105 transition"
              >
                <small className="text-xs text-[var(--muted)]">{lb}</small>
                <b
                  className={`text-2xl md:text-3xl font-medium tabular-nums ${
                    isBad(vals[idx]) ? 'text-[var(--warm)]' : isWarn(vals[idx]) ? 'text-[#f5b82e]' : ''
                  }`}
                >
                  {vals[idx] !== null ? formatTpmsPressure(vals[idx], unit) : '—'}
                </b>
              </button>
            ))}
          </div>
          <button type="button" onClick={onOpenTpmsModal} className="text-xs text-[var(--blue)] hover:underline shrink-0 text-center">
            {hasObd ? 'OBD TPMS активен · подробнее' : 'Открыть панель TPMS'}
          </button>
        </div>
      );
    }

    return (
      <div className="flex-1 min-h-0 flex flex-col gap-1">
        {renderHeader('TPMS', <span className="text-xs text-[var(--muted)]">{unitLbl}</span>)}
        <div className="flex-1 min-h-0 grid grid-cols-[1fr_auto_1fr] items-center gap-2">
          <div className="flex flex-col justify-around h-[80%] text-center">
            {[0, 2].map((idx) => (
              <button key={idx} type="button" onClick={onOpenTpmsModal} className="hover:opacity-80">
                <b
                  className={`text-2xl md:text-3xl font-medium tabular-nums ${
                    isBad(vals[idx]) ? 'text-[var(--warm)]' : isWarn(vals[idx]) ? 'text-[#f5b82e]' : ''
                  }`}
                >
                  {vals[idx] !== null ? formatTpmsPressure(vals[idx], unit) : '—'}
                </b>
                <span className="block text-[0.6875rem] text-[var(--muted)]">{labels[idx]}</span>
              </button>
            ))}
          </div>

          <button type="button" onClick={onOpenTpmsModal} className="h-full max-h-[210px] flex items-center justify-center">
            <svg viewBox="0 0 60 120" className="h-full max-h-[200px] w-auto" aria-hidden="true">
              <rect x="12" y="6" width="36" height="108" rx="16" fill="var(--panel2)" stroke="var(--bd)" strokeWidth="2" />
              <path d="M18 34q12-7 24 0l-2 15H20z" fill="var(--car3)" />
              <rect x="19" y="56" width="22" height="24" rx="4" fill="var(--car4)" />
              <path d="M20 88h20l2 9q-12 4-24 0z" fill="var(--car3)" />
              <rect x="6" y="22" width="6" height="16" rx="2" fill={wheelColor(vals[0])} />
              <rect x="48" y="22" width="6" height="16" rx="2" fill={wheelColor(vals[1])} />
              <rect x="6" y="82" width="6" height="16" rx="2" fill={wheelColor(vals[2])} />
              <rect x="48" y="82" width="6" height="16" rx="2" fill={wheelColor(vals[3])} />
            </svg>
          </button>

          <div className="flex flex-col justify-around h-[80%] text-center">
            {[1, 3].map((idx) => (
              <button key={idx} type="button" onClick={onOpenTpmsModal} className="hover:opacity-80">
                <b
                  className={`text-2xl md:text-3xl font-medium tabular-nums ${
                    isBad(vals[idx]) ? 'text-[var(--warm)]' : isWarn(vals[idx]) ? 'text-[#f5b82e]' : ''
                  }`}
                >
                  {vals[idx] !== null ? formatTpmsPressure(vals[idx], unit) : '—'}
                </b>
                <span className="block text-[0.6875rem] text-[var(--muted)]">{labels[idx]}</span>
              </button>
            ))}
          </div>
        </div>
        <button type="button" onClick={onOpenTpmsModal} className="text-xs text-[var(--blue)] hover:underline shrink-0 text-center">
          {hasObd
            ? `OBD TPMS активен (${unitLbl}) · подробнее`
            : prefs.tpmsManual.updatedAt
            ? `Замер от ${new Date(prefs.tpmsManual.updatedAt).toLocaleDateString('ru-RU')} · панель TPMS`
            : `Открыть панель TPMS (${unitLbl})`}
        </button>
      </div>
    );
  };

  const renderOil = () => {
    const liveRpm = valOrNull('rpm');
    const isConnected = obd.tx || obd.demo;

    interface ChartMeta {
      title: string;
      short: string;
      unit: string;
      decimals: number;
      minY: number;
      maxY: number;
      ticks: number[];
      safeRange?: [number, number];
      warnLine?: number;
      normHint: string;
      icon: React.ReactNode;
      emptyHint: string;
      tickFmt?: (n: number) => string;
      evalStatus: (v: number) => { text: string; cls: string; color: string };
    }

    const buildMeta = (): ChartMeta => {
      switch (chartPid) {
        case 'tmp': {
          const minC = -10;
          const maxC = 130;
          const ticksC = [0, 40, 80, 120];
          const toDisp = (c: number) => convTemp(c, prefs.wu);
          return {
            title: 'Температура ОЖ',
            short: 'Т° ОЖ',
            unit: tuLabel,
            decimals: 0,
            minY: toDisp(minC),
            maxY: toDisp(maxC),
            ticks: ticksC.map((t) => Math.round(toDisp(t))),
            safeRange: [toDisp(75), toDisp(102)],
            warnLine: toDisp(105),
            normHint: `Норма ${Math.round(toDisp(82))}–${Math.round(toDisp(98))}${tuLabel}`,
            icon: <Thermometer className="w-5 h-5" />,
            emptyHint: 'ЭБУ не передаёт температуру ОЖ',
            evalStatus: (v) =>
              v > 105
                ? { text: 'Перегрев', cls: 'bg-[rgba(255,90,95,0.18)] text-[#ff5a5f]', color: '#ff5a5f' }
                : v < 60
                ? { text: 'Прогрев', cls: 'bg-[rgba(74,168,255,0.18)] text-[#4aa8ff]', color: '#4aa8ff' }
                : { text: 'Норма', cls: 'bg-[rgba(53,214,107,0.16)] text-[#35d66b]', color: '#35d66b' },
          };
        }
        case 'rpm':
          return {
            title: 'Обороты двигателя',
            short: 'Обороты',
            unit: 'об/мин',
            decimals: 0,
            minY: 0,
            maxY: 7000,
            ticks: [0, 2000, 4000, 6000],
            tickFmt: (n) => (n === 0 ? '0' : `${Math.round(n / 1000)}k`),
            safeRange: [650, 4500],
            warnLine: 6000,
            normHint: 'ХХ 650–900 · Красная 6k',
            icon: <Gauge className="w-5 h-5" />,
            emptyHint: 'ЭБУ не передаёт обороты двигателя',
            evalStatus: (v) =>
              v >= 6000
                ? { text: 'Красная зона', cls: 'bg-[rgba(255,90,95,0.18)] text-[#ff5a5f]', color: '#ff5a5f' }
                : v < 350
                ? { text: 'Двигатель выкл.', cls: 'bg-[rgba(245,166,35,0.16)] text-[#f5a623]', color: '#f5a623' }
                : v > 4500
                ? { text: 'Высокие', cls: 'bg-[rgba(245,166,35,0.16)] text-[#f5a623]', color: '#f5a623' }
                : { text: 'Норма', cls: 'bg-[rgba(53,214,107,0.16)] text-[#35d66b]', color: '#35d66b' },
          };
        case 'volt':
          return {
            title: 'Напряжение бортсети',
            short: 'Бортсеть',
            unit: 'В',
            decimals: 1,
            minY: 9,
            maxY: 16,
            ticks: [10, 12, 14, 16],
            safeRange: [12.6, 14.8],
            warnLine: 11.8,
            normHint: 'Норма 13.5–14.6 В',
            icon: <CarBattery className="w-5 h-5" />,
            emptyHint: 'Адаптер не передаёт напряжение АКБ',
            evalStatus: (v) =>
              v < 11.8
                ? { text: 'Низкое', cls: 'bg-[rgba(255,90,95,0.18)] text-[#ff5a5f]', color: '#ff5a5f' }
                : v > 15.0
                ? { text: 'Перезаряд', cls: 'bg-[rgba(255,90,95,0.18)] text-[#ff5a5f]', color: '#ff5a5f' }
                : v < 12.4
                ? { text: 'Слабый заряд', cls: 'bg-[rgba(245,166,35,0.16)] text-[#f5a623]', color: '#f5a623' }
                : { text: 'Норма', cls: 'bg-[rgba(53,214,107,0.16)] text-[#35d66b]', color: '#35d66b' },
          };
        case 'oil': {
          const toDisp = (c: number) => convTemp(c, prefs.wu);
          return {
            title: 'Температура масла',
            short: 'Т° масла',
            unit: tuLabel,
            decimals: 0,
            minY: toDisp(0),
            maxY: toDisp(150),
            ticks: [0, 40, 80, 120].map((t) => Math.round(toDisp(t))),
            safeRange: [toDisp(75), toDisp(115)],
            warnLine: toDisp(125),
            normHint: `Норма ${Math.round(toDisp(80))}–${Math.round(toDisp(110))}${tuLabel}`,
            icon: <Flame className="w-5 h-5" />,
            emptyHint: 'ЭБУ не передаёт температуру масла (PID 5C)',
            evalStatus: (v) =>
              v > 125
                ? { text: 'Перегрев', cls: 'bg-[rgba(255,90,95,0.18)] text-[#ff5a5f]', color: '#ff5a5f' }
                : v < 65
                ? { text: 'Прогрев', cls: 'bg-[rgba(74,168,255,0.18)] text-[#4aa8ff]', color: '#4aa8ff' }
                : { text: 'Норма', cls: 'bg-[rgba(53,214,107,0.16)] text-[#35d66b]', color: '#35d66b' },
          };
        }
        case 'load':
          return {
            title: 'Нагрузка двигателя',
            short: 'Нагрузка',
            unit: '%',
            decimals: 0,
            minY: 0,
            maxY: 100,
            ticks: [0, 25, 50, 75, 100],
            safeRange: [0, 80],
            warnLine: 90,
            normHint: 'Норма 15–75%',
            icon: <Activity className="w-5 h-5" />,
            emptyHint: 'ЭБУ не передаёт нагрузку двигателя',
            evalStatus: (v) =>
              v > 90
                ? { text: 'Пиковая', cls: 'bg-[rgba(255,90,95,0.18)] text-[#ff5a5f]', color: '#ff5a5f' }
                : v > 75
                ? { text: 'Высокая', cls: 'bg-[rgba(245,166,35,0.16)] text-[#f5a623]', color: '#f5a623' }
                : { text: 'Норма', cls: 'bg-[rgba(53,214,107,0.16)] text-[#35d66b]', color: '#35d66b' },
          };
        case 'map':
          return {
            title: 'Давление во впуске',
            short: 'Впуск MAP',
            unit: 'кПа',
            decimals: 0,
            minY: 0,
            maxY: 250,
            ticks: [0, 50, 100, 150, 200],
            safeRange: [25, 110],
            warnLine: 215,
            normHint: 'ХХ 25–45 кПа · Буст >100',
            icon: <Wind className="w-5 h-5" />,
            emptyHint: 'ЭБУ не передаёт давление во впуске (MAP)',
            evalStatus: (v) =>
              v > 215
                ? { text: 'Высокое', cls: 'bg-[rgba(245,166,35,0.16)] text-[#f5a623]', color: '#f5a623' }
                : { text: 'Норма', cls: 'bg-[rgba(53,214,107,0.16)] text-[#35d66b]', color: '#35d66b' },
          };
        case 'spd':
          return {
            title: 'Скорость по ЭБУ',
            short: 'Скорость',
            unit: 'км/ч',
            decimals: 0,
            minY: 0,
            maxY: 200,
            ticks: [0, 50, 100, 150, 200],
            safeRange: [0, 110],
            warnLine: 130,
            normHint: 'Город ≤60 · Трасса ≤110',
            icon: <Navigation className="w-5 h-5" />,
            emptyHint: 'ЭБУ не передаёт скорость (PID 0D)',
            evalStatus: (v) =>
              v > 130
                ? { text: 'Высокая', cls: 'bg-[rgba(245,166,35,0.16)] text-[#f5a623]', color: '#f5a623' }
                : v < 1
                ? { text: 'Стоянка', cls: 'bg-[rgba(74,168,255,0.16)] text-[#4aa8ff]', color: '#4aa8ff' }
                : { text: 'Движение', cls: 'bg-[rgba(53,214,107,0.16)] text-[#35d66b]', color: '#35d66b' },
          };
        case 'fuel':
          return {
            title: 'Топливо в баке',
            short: 'Топливо',
            unit: '%',
            decimals: 0,
            minY: 0,
            maxY: 100,
            ticks: [0, 25, 50, 75, 100],
            safeRange: [20, 100],
            warnLine: 15,
            normHint: 'Резерв <15%',
            icon: <Fuel className="w-5 h-5" />,
            emptyHint: 'ЭБУ не передаёт уровень топлива (PID 2F)',
            evalStatus: (v) =>
              v < 15
                ? { text: 'Мало топлива', cls: 'bg-[rgba(255,90,95,0.18)] text-[#ff5a5f]', color: '#ff5a5f' }
                : v < 25
                ? { text: 'Низкий', cls: 'bg-[rgba(245,166,35,0.16)] text-[#f5a623]', color: '#f5a623' }
                : { text: 'Норма', cls: 'bg-[rgba(53,214,107,0.16)] text-[#35d66b]', color: '#35d66b' },
          };
        case 'iat': {
          const toDisp = (c: number) => convTemp(c, prefs.wu);
          return {
            title: 'Воздух на впуске',
            short: 'Т° впуска',
            unit: tuLabel,
            decimals: 0,
            minY: toDisp(-20),
            maxY: toDisp(80),
            ticks: [-20, 0, 25, 50, 75].map((t) => Math.round(toDisp(t))),
            safeRange: [toDisp(-5), toDisp(45)],
            warnLine: toDisp(55),
            normHint: `Норма ${Math.round(toDisp(0))}–${Math.round(toDisp(45))}${tuLabel}`,
            icon: <Wind className="w-5 h-5" />,
            emptyHint: 'ЭБУ не передаёт температуру впуска (PID 0F)',
            evalStatus: (v) =>
              v > 55
                ? { text: 'Горячий воздух', cls: 'bg-[rgba(245,166,35,0.16)] text-[#f5a623]', color: '#f5a623' }
                : { text: 'Норма', cls: 'bg-[rgba(53,214,107,0.16)] text-[#35d66b]', color: '#35d66b' },
          };
        }
        case 'oilp':
        default:
          return {
            title: 'Давление масла',
            short: 'Масло (бар)',
            unit: 'бар',
            decimals: 2,
            minY: 0,
            maxY: 6.0,
            ticks: [0, 2, 4, 6],
            safeRange: [1.0, 5.0],
            warnLine: 0.8,
            normHint: 'Норма 1.5–4.5 бар',
            icon: <Droplets className="w-5 h-5" />,
            emptyHint: 'ЭБУ не передаёт давление масла · добавьте PID в Телеметрии',
            evalStatus: (v) => {
              const stopped = liveRpm !== null && liveRpm < 300 && v < 0.35;
              if (stopped) {
                return { text: 'Двигатель выкл.', cls: 'bg-[rgba(245,166,35,0.16)] text-[#f5a623]', color: '#f5a623' };
              }
              if (v < 0.85) {
                return { text: 'Низкое', cls: 'bg-[rgba(255,90,95,0.18)] text-[#ff5a5f]', color: '#ff5a5f' };
              }
              if (v > 5.8) {
                return { text: 'Высокое', cls: 'bg-[rgba(245,166,35,0.16)] text-[#f5a623]', color: '#f5a623' };
              }
              return { text: 'Норма', cls: 'bg-[rgba(53,214,107,0.16)] text-[#35d66b]', color: '#35d66b' };
            },
          };
      }
    };

    const meta = buildMeta();
    const rawSeries = (obd.h[chartPid] || []).filter((x) => Number.isFinite(x));
    const displaySeries = chartIsTemp ? rawSeries.map((v) => convTemp(v, prefs.wu)) : rawSeries;
    const hasData = rawChartPidVal !== null;
    const evalRes = hasData ? meta.evalStatus(rawChartPidVal) : null;
    const strokeColor = evalRes?.color || 'var(--blue)';
    const statusBadge = !isConnected
      ? { text: 'Нет OBD', cls: 'bg-[var(--panel2)] text-[var(--muted)]' }
      : !hasData
      ? { text: 'Ожидание PID', cls: 'bg-[var(--panel2)] text-[var(--muted)]' }
      : { text: evalRes!.text, cls: evalRes!.cls };

    const mmRaw = obd.mm[chartPid];
    const fmtMetric = (v: number) =>
      meta.decimals === 0 ? Math.round(v).toLocaleString('ru-RU') : v.toFixed(meta.decimals);

    const minDisp = mmRaw ? fmtMetric(chartIsTemp ? convTemp(mmRaw.min, prefs.wu) : mmRaw.min) : '—';
    const maxDisp = mmRaw ? fmtMetric(chartIsTemp ? convTemp(mmRaw.max, prefs.wu) : mmRaw.max) : '—';
    const avgRaw =
      displaySeries.length > 0 ? displaySeries.reduce((acc, v) => acc + v, 0) / displaySeries.length : null;
    const avgDisp = avgRaw !== null ? fmtMetric(avgRaw) : '—';
    const displayValue = hasData ? fmtMetric(smoothChartVal) : '—';
    const oilTempStr = chartPid === 'oilp' && oilC !== null ? `${Math.round(convTemp(oilC, prefs.wu))} ${tuLabel}` : null;

    // Chart geometry
    const W = 320;
    const H = 128;
    const padL = 28;
    const padR = 8;
    const padT = 10;
    const padB = 14;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;

    const minY = displaySeries.length ? Math.min(meta.minY, Math.floor(Math.min(...displaySeries))) : meta.minY;
    const maxY =
      chartPid === 'oilp'
        ? Math.max(6.0, displaySeries.length ? Math.ceil(Math.max(...displaySeries, 5.5) * 2) / 2 : 6.0)
        : chartPid === 'rpm'
        ? Math.max(7000, displaySeries.length ? Math.ceil(Math.max(...displaySeries, 6500) / 1000) * 1000 : 7000)
        : displaySeries.length
        ? Math.max(meta.maxY, Math.ceil(Math.max(...displaySeries)))
        : meta.maxY;
    const ySpan = Math.max(0.001, maxY - minY);
    const yAt = (v: number) => padT + plotH - Math.max(0, Math.min(1, (v - minY) / ySpan)) * plotH;

    const pts = displaySeries.map((v, i) => ({
      x: displaySeries.length > 1 ? padL + (i / (displaySeries.length - 1)) * plotW : padL + plotW,
      y: yAt(v),
    }));

    let linePath = '';
    if (pts.length >= 2) {
      linePath = `M${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`;
      for (let i = 1; i < pts.length; i++) {
        const p0 = pts[i - 1];
        const p1 = pts[i];
        const cx = ((p0.x + p1.x) / 2).toFixed(1);
        linePath += ` C${cx} ${p0.y.toFixed(1)}, ${cx} ${p1.y.toFixed(1)}, ${p1.x.toFixed(1)} ${p1.y.toFixed(1)}`;
      }
    }
    const areaPath =
      pts.length >= 2
        ? `${linePath} L${pts[pts.length - 1].x.toFixed(1)} ${(padT + plotH).toFixed(1)} L${pts[0].x.toFixed(1)} ${(padT + plotH).toFixed(1)} Z`
        : '';
    const lastPt = pts[pts.length - 1];
    const safeTopY = meta.safeRange ? yAt(meta.safeRange[1]) : null;
    const safeBotY = meta.safeRange ? yAt(meta.safeRange[0]) : null;
    const warnY = meta.warnLine !== undefined ? yAt(meta.warnLine) : null;
    const gridTicks = meta.ticks.filter((t) => t >= minY - 0.1 && t <= maxY + 0.1);
    const gradId = `obd-chart-grad-${chartPid}`;

    const chartBox = (
      <div className="relative flex-1 min-h-[60px] min-w-0 rounded-2xl bg-[var(--panel2)] px-2.5 py-1.5 flex flex-col overflow-hidden">
        <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="w-full h-full block" role="img" aria-label={`График: ${meta.title}`}>
          <defs>
            <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={strokeColor} stopOpacity="0.34" />
              <stop offset="100%" stopColor={strokeColor} stopOpacity="0.02" />
            </linearGradient>
          </defs>

          {safeTopY !== null && safeBotY !== null && (
            <rect
              x={padL}
              y={Math.min(safeTopY, safeBotY)}
              width={plotW}
              height={Math.max(0, Math.abs(safeBotY - safeTopY))}
              fill="#35d66b"
              fillOpacity="0.06"
            />
          )}

          {gridTicks.map((tick) => {
            const gy = yAt(tick);
            const label = meta.tickFmt ? meta.tickFmt(tick) : String(tick);
            return (
              <g key={tick}>
                <line
                  x1={padL}
                  y1={gy}
                  x2={W - padR}
                  y2={gy}
                  stroke="var(--bd)"
                  strokeWidth="1"
                  strokeOpacity="0.55"
                />
                <text x={padL - 4} y={gy + 3} textAnchor="end" fontSize="9" fill="var(--muted)" className="tabular-nums">
                  {label}
                </text>
              </g>
            );
          })}

          {warnY !== null && (
            <line
              x1={padL}
              y1={warnY}
              x2={W - padR}
              y2={warnY}
              stroke="#ff5a5f"
              strokeOpacity="0.5"
              strokeWidth="1.2"
              strokeDasharray="4 3"
            />
          )}

          {areaPath && <path d={areaPath} fill={`url(#${gradId})`} />}
          {linePath && (
            <path
              d={linePath}
              fill="none"
              stroke={strokeColor}
              strokeWidth="2.4"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          )}
          {lastPt && (
            <>
              <circle cx={lastPt.x} cy={lastPt.y} r="6.5" fill={strokeColor} fillOpacity="0.26" />
              <circle cx={lastPt.x} cy={lastPt.y} r="3.2" fill={strokeColor} />
            </>
          )}
        </svg>

        {pts.length < 2 && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 px-4 text-center bg-[var(--panel2)]/65 backdrop-blur-[1px]">
            <span className="text-xs text-[var(--muted)]">
              {!isConnected
                ? 'Подключите OBD-II для отображения графика'
                : hasData
                ? 'Накопление точек для графика…'
                : meta.emptyHint}
            </span>
            <button
              type="button"
              onClick={onOpenTelemetry}
              className="px-3 py-1.5 rounded-xl bg-[var(--blue)] text-[var(--onb)] text-xs font-medium hover:brightness-110 transition"
            >
              {!isConnected ? 'Подключить OBD-II' : 'Открыть Телеметрию'}
            </button>
          </div>
        )}
      </div>
    );

    const gaugePct = hasData ? Math.max(0, Math.min(100, ((smoothChartVal - minY) / ySpan) * 100)) : 0;

    const PARAM_TABS: { id: ObdChartPidKey; label: string }[] = [
      { id: 'oilp', label: 'Масло' },
      { id: 'tmp', label: 'Т° ОЖ' },
      { id: 'rpm', label: 'Обороты' },
      { id: 'volt', label: 'Бортсеть' },
      { id: 'oil', label: 'Т° масла' },
      { id: 'load', label: 'Нагрузка' },
      { id: 'map', label: 'Впуск' },
      { id: 'spd', label: 'Скорость' },
      { id: 'fuel', label: 'Топливо' },
      { id: 'iat', label: 'Воздух' },
    ];

    const secondaryContext =
      chartPid === 'rpm' || chartPid === 'spd'
        ? liveRpm !== null && chartPid !== 'rpm'
          ? `${Math.round(liveRpm).toLocaleString('ru-RU')} об/мин`
          : `${displaySeries.length}/60 точек`
        : liveRpm !== null
        ? `${Math.round(liveRpm).toLocaleString('ru-RU')} об/мин`
        : `${displaySeries.length}/60 точек`;

    return (
      <div className="flex-1 min-h-0 min-w-0 flex flex-col gap-1.5">
        {renderHeader(
          meta.title,
          <span key={statusBadge.text} className={`anim-data-fade text-xs font-semibold px-2.5 py-0.5 rounded-md ${statusBadge.cls}`}>
            {statusBadge.text}
          </span>
        )}

        {/* Two-column body: Left vertical parameter list + Right reading & chart */}
        <div className="flex-1 min-h-0 min-w-0 flex gap-2">
          {/* Left vertical OBD-II parameter selector */}
          <div
            className="w-[4.65rem] sm:w-[4.85rem] shrink-0 min-h-0 overflow-y-auto no-scrollbar flex flex-col gap-1.5"
            role="tablist"
            aria-orientation="vertical"
            aria-label="Параметр OBD-II"
          >
            {PARAM_TABS.filter((tab) => OBD_CHART_PID_KEYS.includes(tab.id)).map((tab) => {
              const active = tab.id === chartPid;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => onSelectChartPid?.(tab.id)}
                  className={`w-full min-h-[2.35rem] px-2 py-2.5 rounded-xl text-[0.6875rem] sm:text-[0.72rem] font-medium text-left flex items-center shrink-0 transition-colors ${
                    active
                      ? 'bg-[var(--blue)] text-[var(--onb)]'
                      : 'bg-[var(--panel2)] text-[var(--muted)] hover:text-[var(--text)]'
                  }`}
                >
                  <span className="truncate">{tab.label}</span>
                </button>
              );
            })}
          </div>

          {/* Right column: Hero reading, optional gauge bar, chart & stats */}
          <div key={chartPid} className="anim-data-fade flex-1 min-w-0 min-h-0 flex flex-col gap-1.5">
            {/* Hero reading row */}
            <div className="flex items-center justify-between gap-2 px-3 py-1.5 rounded-2xl bg-[var(--panel2)] shrink-0 min-w-0">
              <div className="flex items-center gap-2 min-w-0">
                <span
                  className="grid place-items-center w-8 h-8 rounded-xl shrink-0"
                  style={{ backgroundColor: 'var(--track)', color: strokeColor }}
                >
                  {meta.icon}
                </span>
                <div className="flex items-baseline gap-1.5 min-w-0">
                  <b
                    className="text-2xl sm:text-3xl font-semibold tabular-nums leading-none"
                    style={{ color: hasData ? undefined : 'var(--muted)' }}
                  >
                    {displayValue}
                  </b>
                  <span className="text-xs sm:text-sm text-[var(--muted)] font-medium truncate">{meta.unit}</span>
                </div>
              </div>

              <button
                type="button"
                onClick={onOpenTelemetry}
                className="text-right shrink-0 hover:opacity-80 transition"
                title="Открыть полную телеметрию OBD-II"
              >
                <span className="block text-[0.65rem] text-[var(--muted)]">
                  {obd.demo ? 'Демо OBD-II' : isConnected ? 'OBD-II live' : 'Нет связи'}
                </span>
                <b className="text-xs font-medium text-[var(--text)] tabular-nums">{secondaryContext}</b>
              </button>
            </div>

            {/* Optional horizontal gauge bar for 'gauge' skin */}
            {skin === 'gauge' && (
              <div className="px-3 py-1.5 rounded-xl bg-[var(--panel2)] space-y-1 shrink-0">
                <div className="relative h-2 rounded-full bg-[var(--track)] overflow-hidden">
                  <div
                    className="h-full rounded-full transition-[width] duration-150"
                    style={{ width: `${gaugePct.toFixed(1)}%`, backgroundColor: strokeColor }}
                  />
                </div>
                <div className="flex justify-between text-[0.625rem] text-[var(--muted)] tabular-nums">
                  <span>{`${Math.round(minY)} ${meta.unit}`}</span>
                  <span>{meta.normHint}</span>
                  <span>{`${Math.round(maxY)} ${meta.unit}`}</span>
                </div>
              </div>
            )}

            {/* Real-time chart */}
            {chartBox}

            {/* Bottom stats strip */}
            <div className="grid grid-cols-3 gap-1.5 shrink-0">
              <div className="px-2.5 py-1 rounded-xl bg-[var(--panel2)] min-w-0">
                <small className="block text-[0.65rem] text-[var(--muted)] truncate">Минимум</small>
                <b className="text-xs sm:text-sm font-medium tabular-nums truncate block">
                  {minDisp !== '—' ? `${minDisp} ${meta.unit}` : '—'}
                </b>
              </div>
              <div className="px-2.5 py-1 rounded-xl bg-[var(--panel2)] min-w-0">
                <small className="block text-[0.65rem] text-[var(--muted)] truncate">Максимум</small>
                <b className="text-xs sm:text-sm font-medium tabular-nums truncate block">
                  {maxDisp !== '—' ? `${maxDisp} ${meta.unit}` : '—'}
                </b>
              </div>
              <div className="px-2.5 py-1 rounded-xl bg-[var(--panel2)] min-w-0">
                <small className="block text-[0.65rem] text-[var(--muted)] truncate">{oilTempStr ? 'Т° масла' : 'Среднее'}</small>
                <b className="text-xs sm:text-sm font-medium tabular-nums truncate block">
                  {oilTempStr || (avgDisp !== '—' ? `${avgDisp} ${meta.unit}` : `${displaySeries.length} / 60`)}
                </b>
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  };

  const openPicker = (mode: 'widget' | 'skin') => {
    setMenuOpen(false);
    setPendingSelection(mode === 'skin' ? skin : kind);
    setPickerMode(mode);
  };

  const confirmPicker = () => {
    if (!pickerMode) return;
    if (pickerMode === 'skin') {
      onSelectWidget(kind, pendingSelection);
    } else {
      onSelectWidget(pendingSelection as WidgetKind);
    }
    setPickerMode(null);
  };

  return (
    <>
      <section
        className={`cockpit-panel-widget panel-surface anim-slide-up anim-delay-1 flex-1 min-h-[290px] min-w-0 flex flex-col px-4 pt-3.5 pb-3.5 relative overflow-hidden ${
          expanded ? 'cockpit-panel-expanded' : ''
        }`}
        aria-label="Виджет приборной панели"
      >
        {/* Top-center 3-dot menu trigger matching original launcher */}
        <button
          type="button"
          onClick={() => setMenuOpen((v) => !v)}
          aria-label="Меню виджета"
          aria-haspopup="true"
          aria-expanded={menuOpen}
          className="absolute top-0 left-1/2 -translate-x-1/2 z-20 flex items-center gap-1.5 px-7 py-2.5 cursor-pointer group"
        >
          <i className="w-1.5 h-1.5 rounded-full bg-[var(--muted)] group-hover:bg-[var(--text)] transition-colors" />
          <i className="w-1.5 h-1.5 rounded-full bg-[var(--muted)] group-hover:bg-[var(--text)] transition-colors" />
          <i className="w-1.5 h-1.5 rounded-full bg-[var(--muted)] group-hover:bg-[var(--text)] transition-colors" />
        </button>

        {menuOpen && (
          <>
            <div className="fixed inset-0 z-30" onClick={() => setMenuOpen(false)} />
            <div
              role="menu"
              className="anim-popover absolute top-9 left-1/2 -translate-x-1/2 z-40 min-w-[235px] p-1.5 rounded-2xl bg-[var(--pbg)] border border-[var(--bd)] shadow-2xl backdrop-blur-xl flex flex-col"
            >
              <button
                role="menuitem"
                onClick={() => openPicker('skin')}
                className="flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium hover:bg-[var(--panel2)] text-left"
              >
                <SlidersHorizontal className="w-[18px] h-[18px] text-[var(--blue)] shrink-0" />
                Настроить виджет
              </button>
              <button
                role="menuitem"
                onClick={() => openPicker('widget')}
                className="flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium hover:bg-[var(--panel2)] text-left"
              >
                <LayoutGrid className="w-[18px] h-[18px] text-[#f5a623] shrink-0" />
                Выбрать виджет
              </button>
            </div>
          </>
        )}

        <div key={`${kind}-${skin}`} className="anim-widget-enter flex-1 min-h-0 flex flex-col">
          {kind === 'speed' && renderSpeed()}
          {kind === 'rpm' && renderRpm()}
          {kind === 'trip' && renderTrip()}
          {kind === 'car' && renderCar()}
          {kind === 'eco' && renderEco()}
          {kind === 'weather' && renderWeather()}
          {kind === 'music' && renderMusic()}
          {kind === 'compass' && renderCompass()}
          {kind === 'tpms' && renderTpms()}
          {kind === 'oil' && renderOil()}
        </div>
      </section>

      {pickerMode && (
        <div
          className="anim-backdrop fixed inset-0 z-50 bg-black/55 backdrop-blur-sm grid place-items-center p-2.5 sm:p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setPickerMode(null);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label={pickerMode === 'skin' ? `Вид виджета «${WIDGET_CATALOG[kind].n}»` : 'Выберите виджет'}
            className={`anim-modal w-full ${
              pickerMode === 'widget' ? 'max-w-4xl' : 'max-w-3xl'
            } max-h-full p-4 sm:p-5 rounded-3xl bg-[var(--panel)] border border-[var(--bd)] shadow-2xl flex flex-col gap-2.5 sm:gap-3 text-center overflow-hidden`}
          >
            <div className="shrink-0">
              <h4 className="text-lg sm:text-xl font-semibold leading-tight">
                {pickerMode === 'skin' ? `Вид виджета «${WIDGET_CATALOG[kind].n}»` : 'Выберите виджет'}
              </h4>
              <p className="text-xs sm:text-sm text-[var(--muted)] mt-0.5">
                {pickerMode === 'skin'
                  ? 'Выберите оформление виджета'
                  : 'Нажмите на виджет, которым нужно заменить текущий'}
              </p>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto no-scrollbar">
              <div
                className={`grid gap-2 sm:gap-2.5 ${
                  pickerMode === 'widget' ? 'grid-cols-2 sm:grid-cols-5' : 'grid-cols-2 sm:grid-cols-3'
                }`}
              >
                {pickerMode === 'skin'
                  ? WIDGET_CATALOG[kind].s.map(([skId, skName]) => {
                      const active = pendingSelection === skId;
                      return (
                        <button
                          key={skId}
                          type="button"
                          onClick={() => setPendingSelection(skId)}
                          className={`flex flex-col gap-1.5 h-28 sm:h-32 p-2.5 sm:p-3 text-left rounded-2xl bg-[var(--panel2)] border-2 transition ${
                            active ? 'border-[var(--blue)]' : 'border-transparent hover:border-[var(--bd)]'
                          }`}
                        >
                          <div className="flex-1 min-h-0 w-full flex items-center justify-center overflow-hidden">
                            {renderPreviewSvg(`${kind}.${skId}`)}
                          </div>
                          <div className="flex items-center justify-between gap-1 shrink-0">
                            <b className="text-xs sm:text-sm font-medium text-[var(--chipt)] truncate">{skName}</b>
                            {active && <Check className="w-4 h-4 text-[var(--blue)] shrink-0" />}
                          </div>
                        </button>
                      );
                    })
                  : WIDGET_ORDER.map((wk) => {
                      const wkSkin = prefs.wd.s[wk] || WIDGET_CATALOG[wk].s[0][0];
                      const active = pendingSelection === wk;
                      return (
                        <button
                          key={wk}
                          type="button"
                          onClick={() => setPendingSelection(wk)}
                          className={`flex flex-col gap-1.5 h-24 sm:h-[clamp(6.5rem,24dvh,8.5rem)] p-2.5 sm:p-3 text-left rounded-2xl bg-[var(--panel2)] border-2 transition ${
                            active ? 'border-[var(--blue)]' : 'border-transparent hover:border-[var(--bd)]'
                          }`}
                        >
                          <div className="flex-1 min-h-0 w-full flex items-center justify-center overflow-hidden">
                            {renderPreviewSvg(`${wk}.${wkSkin}`)}
                          </div>
                          <div className="flex items-center justify-between gap-1 shrink-0">
                            <b className="text-xs sm:text-sm font-medium text-[var(--chipt)] truncate">{WIDGET_CATALOG[wk].n}</b>
                            {active && <Check className="w-4 h-4 text-[var(--blue)] shrink-0" />}
                          </div>
                        </button>
                      );
                    })}
              </div>
            </div>

            <div className="flex items-center justify-center gap-3 shrink-0 pt-0.5">
              <button
                type="button"
                onClick={() => setPickerMode(null)}
                className="px-6 py-2.5 rounded-2xl bg-[var(--panel2)] border border-[var(--bd)] text-sm font-medium"
              >
                Отмена
              </button>
              <button
                type="button"
                onClick={confirmPicker}
                className="min-w-[12rem] sm:min-w-[14rem] px-6 py-2.5 rounded-2xl bg-[var(--blue)] text-[var(--onb)] text-sm sm:text-base font-semibold"
              >
                OK
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
