import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Map as MapIcon,
  Pause,
  Phone,
  Play,
  ShieldCheck,
  SkipBack,
  SkipForward,
  Volume1,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type { ObdStateSnapshot, TempUnit, TimeFormatMode, WeatherData } from '../types/launcher';
import { convTemp, fmtDeg, fmtTime, tempUnitLabel } from '../utils/format';
import { getDrivingWeatherStatus, getWeatherView, weatherCodeToInfo } from '../utils/weather';
import { WxIcon } from './WxIcon';

interface DrivingModeProps {
  open: boolean;
  isTest: boolean;
  speedKmh: number;
  obd: ObdStateSnapshot;
  now: Date;
  tf: TimeFormatMode;
  wu: TempUnit;
  wx: WeatherData | null;
  music: {
    playing: boolean;
    volume: number;
    muted: boolean;
    onTogglePlay: () => void;
    onPrev: () => void;
    onNext: () => void;
    onSetVolume: (pct: number) => void;
    onToggleMute: () => void;
  };
  onOpenMap: () => void;
  onUnlockPassenger: () => void;
  onExitTest: () => void;
}

export const DrivingMode: React.FC<DrivingModeProps> = ({
  open,
  isTest,
  speedKmh,
  obd,
  now,
  tf,
  wu,
  wx,
  music,
  onOpenMap,
  onUnlockPassenger,
  onExitTest,
}) => {
  const [holdPct, setHoldPct] = useState(0);
  const rafRef = useRef<number | null>(null);
  const startRef = useRef<number>(0);
  const volTrackRef = useRef<HTMLDivElement | null>(null);
  const volDraggingRef = useRef(false);

  useEffect(() => {
    if (!open) setHoldPct(0);
    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
    };
  }, [open]);

  const updateVolumeFromPointer = useCallback(
    (clientY: number) => {
      const el = volTrackRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      if (rect.height <= 0) return;
      const ratio = 1 - (clientY - rect.top) / rect.height;
      const pct = Math.round(Math.max(0, Math.min(1, ratio)) * 100);
      music.onSetVolume(pct);
    },
    [music]
  );

  if (!open) return null;

  const spd = Math.round(speedKmh);
  const rpm = obd.v.rpm != null && (obd.tx || obd.demo) ? Math.round(obd.v.rpm) : null;
  const tmpC = obd.v.tmp != null && (obd.tx || obd.demo) ? obd.v.tmp : null;
  const oilC = obd.v.oil != null && (obd.tx || obd.demo) ? obd.v.oil : null;
  const u = tempUnitLabel(wu);

  const edgeColor = spd > 110 ? '#ff4545' : spd > 70 ? '#3ccf6e' : 'var(--blue)';
  const rpmPct = rpm !== null ? Math.min(100, (rpm / 7500) * 100) : 0;

  const wxView = wx ? getWeatherView(wx) : null;
  const wxInfo = wxView ? weatherCodeToInfo(wxView.cur.c, wxView.cur.day) : null;
  const wxStatus = wxView ? getDrivingWeatherStatus(wxView.cur, wxView.soon) : null;

  const displayVol = music.muted ? 0 : music.volume;

  const startHold = () => {
    startRef.current = performance.now();
    const tick = (t: number) => {
      const p = Math.min(100, ((t - startRef.current) / 1500) * 100);
      setHoldPct(p);
      if (p >= 100) {
        if (navigator.vibrate) navigator.vibrate(25);
        onUnlockPassenger();
        return;
      }
      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
  };

  const stopHold = () => {
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    rafRef.current = null;
    setHoldPct(0);
  };

  return (
    <div
      className="anim-backdrop fixed inset-0 z-50 bg-black text-white flex flex-col justify-between gap-2 p-3.5 sm:p-5 lg:p-6 select-none overflow-hidden"
      role="dialog"
      aria-modal="true"
      aria-label="Режим вождения"
    >
      {/* Topographic background */}
      <svg
        viewBox="0 0 1200 720"
        preserveAspectRatio="none"
        className="absolute inset-0 w-full h-full pointer-events-none opacity-25"
        aria-hidden="true"
      >
        <path
          d="M-60 560 C 200 440, 420 620, 740 500 S 1060 320, 1280 430"
          fill="none"
          stroke={edgeColor}
          strokeWidth="1.5"
          className="drv-edge"
        />
        <path
          d="M-40 240 C 260 120, 480 280, 820 140 S 1120 220, 1280 120"
          fill="none"
          stroke={edgeColor}
          strokeWidth="1.2"
          opacity="0.6"
        />
        <path
          d="M 40 -20 Q 120 360, 40 740"
          fill="none"
          stroke={edgeColor}
          strokeWidth="4"
          className="drv-edge"
          style={{ filter: `drop-shadow(0 0 14px ${edgeColor})` }}
        />
        <path
          d="M 1160 -20 Q 1080 360, 1160 740"
          fill="none"
          stroke={edgeColor}
          strokeWidth="4"
          className="drv-edge"
          style={{ filter: `drop-shadow(0 0 14px ${edgeColor})` }}
        />
      </svg>

      {/* Top Strip: Clock + Weather & Road Conditions + Unlock Controls */}
      <div className="relative z-10 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 shrink-0">
        <div className="flex flex-wrap items-center gap-x-4 sm:gap-x-5 gap-y-1.5 min-w-0">
          <span className="text-4xl sm:text-5xl font-semibold tabular-nums tracking-tight leading-none">
            {fmtTime(now, tf)}
          </span>

          {wxView && wxInfo && wxStatus && (
            <div className="flex flex-wrap items-center gap-x-3.5 sm:gap-x-4 gap-y-1 min-w-0">
              <div className="flex items-baseline gap-2">
                <WxIcon kind={wxInfo[0]} className="w-7 h-7 sm:w-8 sm:h-8 self-center shrink-0" />
                <span className="text-2xl sm:text-3xl font-bold tabular-nums leading-none">
                  {fmtDeg(wxView.cur.t, wu, true)}
                </span>
                <span className="text-base sm:text-lg text-white/80 font-normal">
                  {wxStatus.condition}
                </span>
              </div>

              {wxStatus.roadAlert && (
                <div
                  className={`flex items-center gap-1.5 text-sm sm:text-base font-semibold ${
                    wxStatus.sev === 'bad' ? 'text-[#ff7b7e]' : 'text-[#ffc864]'
                  }`}
                >
                  <AlertTriangle className="w-4 h-4 sm:w-5 sm:h-5 shrink-0" />
                  <span>{wxStatus.roadAlert}</span>
                </div>
              )}
            </div>
          )}
        </div>

        <div className="flex items-center gap-2.5 sm:gap-3 ml-auto shrink-0">
          {isTest && (
            <button
              onClick={onExitTest}
              className="flex items-center gap-2.5 px-5 sm:px-6 py-3 min-h-[54px] sm:min-h-[60px] rounded-2xl bg-white/[0.08] hover:bg-white/15 border border-white/12 active:scale-[0.98] text-base sm:text-lg md:text-xl font-bold transition whitespace-nowrap"
            >
              <X className="w-5 h-5 sm:w-6 sm:h-6 shrink-0" />
              Завершить тест
            </button>
          )}
          <button
            onPointerDown={startHold}
            onPointerUp={stopHold}
            onPointerLeave={stopHold}
            onPointerCancel={stopHold}
            aria-label="Снять блокировку"
            className="relative flex items-center gap-2.5 px-5 sm:px-6 py-3 min-h-[54px] sm:min-h-[60px] rounded-2xl bg-white/[0.08] hover:bg-white/15 border border-white/12 overflow-hidden text-base sm:text-lg md:text-xl font-bold transition whitespace-nowrap"
            title="Удерживайте 1.5 секунды для снятия блокировки"
          >
            <span
              className="absolute inset-0 bg-[var(--blue)] opacity-60 transition-none"
              style={{ width: `${holdPct}%` }}
            />
            <ShieldCheck className="relative z-10 w-5 h-5 sm:w-6 sm:h-6 shrink-0" />
            <span className="relative z-10">Снять блок</span>
          </button>
        </div>
      </div>

      {/* Middle Row: Left Volume Slider + Center Speedometer (never overlaps top/bottom) */}
      <div className="relative z-10 flex-1 min-h-0 flex items-center justify-center">
        {/* Left Vertical Pill Volume Slider + External Volume Readout */}
        <div className="absolute left-1 sm:left-2.5 md:left-4 top-1/2 -translate-y-1/2 z-20 flex flex-col items-center gap-2.5">
          <div
            ref={volTrackRef}
            role="slider"
            aria-label="Регулятор громкости"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={displayVol}
            tabIndex={0}
            onKeyDown={(e) => {
              if (e.key === 'ArrowUp' || e.key === 'ArrowRight') {
                e.preventDefault();
                music.onSetVolume(displayVol + 5);
              } else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') {
                e.preventDefault();
                music.onSetVolume(displayVol - 5);
              }
            }}
            onPointerDown={(e) => {
              e.preventDefault();
              volDraggingRef.current = true;
              try {
                e.currentTarget.setPointerCapture(e.pointerId);
              } catch {
                // ignore if unsupported by WebView
              }
              updateVolumeFromPointer(e.clientY);
            }}
            onPointerMove={(e) => {
              if (!volDraggingRef.current) return;
              updateVolumeFromPointer(e.clientY);
            }}
            onPointerUp={(e) => {
              volDraggingRef.current = false;
              try {
                if (e.currentTarget.hasPointerCapture(e.pointerId)) {
                  e.currentTarget.releasePointerCapture(e.pointerId);
                }
              } catch {
                // ignore
              }
            }}
            onPointerCancel={() => {
              volDraggingRef.current = false;
            }}
            className="relative w-14 sm:w-16 h-[clamp(14rem,52vh,25rem)] rounded-full overflow-hidden cursor-pointer touch-none select-none flex flex-col items-center justify-start pt-3.5 sm:pt-4"
            style={{
              backgroundColor: 'rgba(20, 23, 32, 0.92)',
              border: '1px solid rgba(255, 255, 255, 0.16)',
              boxShadow: '0 10px 30px rgba(0, 0, 0, 0.55)',
            }}
          >
            {/* Bottom-up Volume Fill (pure CSS without color-mix for full Android WebView compatibility) */}
            <div
              className="absolute left-0 right-0 bottom-0 pointer-events-none transition-[height] duration-75"
              style={{
                height: `${displayVol}%`,
                backgroundColor: displayVol === 0 ? 'transparent' : 'var(--blue)',
                backgroundImage:
                  displayVol === 0
                    ? 'none'
                    : 'linear-gradient(to top, rgba(255, 255, 255, 0.06), rgba(255, 255, 255, 0.26))',
              }}
            >
              {displayVol > 0 && (
                <span
                  className="block w-full h-[3px]"
                  style={{ backgroundColor: 'rgba(255, 255, 255, 0.7)' }}
                />
              )}
            </div>

            {/* Top Speaker Icon (tap to mute/unmute) */}
            <button
              type="button"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={music.onToggleMute}
              aria-label={music.muted || displayVol === 0 ? 'Включить звук' : 'Убрать звук'}
              title={music.muted || displayVol === 0 ? 'Включить звук' : 'Убрать звук'}
              className={`relative z-10 w-10 h-10 grid place-items-center rounded-full transition active:scale-90 ${
                music.muted || displayVol === 0
                  ? 'text-[#ff7b7e]'
                  : 'text-white hover:bg-white/10'
              }`}
            >
              {music.muted || displayVol === 0 ? (
                <VolumeX className="w-6 h-6" />
              ) : displayVol <= 40 ? (
                <Volume1 className="w-6 h-6" />
              ) : (
                <Volume2 className="w-6 h-6" />
              )}
            </button>
          </div>

          {/* Separate Numeric Volume Readout Below Pill */}
          <span className="text-xl sm:text-2xl font-semibold tabular-nums leading-none text-white/90 pointer-events-none select-none">
            {displayVol}
          </span>
        </div>

        {/* Center Speed & Telemetry */}
        <div className="flex flex-col items-center justify-center gap-2 sm:gap-3 px-20 sm:px-28 w-full">
          <div className="text-[clamp(5.25rem,min(18vw,25vh),12rem)] font-medium leading-none tracking-tight tabular-nums">
            {spd}
          </div>
          <div className="text-base sm:text-lg md:text-xl uppercase tracking-[0.28em] text-white/70 font-medium">
            км/ч
          </div>

          {rpm !== null && (
            <div className="w-full max-w-md md:max-w-lg mt-1 flex flex-col gap-1.5">
              <div className="flex justify-between text-sm sm:text-base text-white/70 tabular-nums">
                <span>Обороты</span>
                <span>{rpm.toLocaleString('ru-RU')} об/мин</span>
              </div>
              <div className="h-2.5 rounded-full bg-white/15 overflow-hidden">
                <div
                  className="h-full transition-all duration-150 rounded-full"
                  style={{
                    width: `${rpmPct.toFixed(1)}%`,
                    background: rpm > 6000 ? '#ff5a5f' : edgeColor,
                  }}
                />
              </div>
            </div>
          )}

          {(tmpC !== null || oilC !== null) && (
            <div className="flex items-center gap-6 mt-1 text-sm sm:text-base text-white/80 tabular-nums">
              {tmpC !== null && (
                <span>
                  ОЖ:{' '}
                  <b className={tmpC > 105 ? 'text-[#ff5a5f]' : 'text-white'}>
                    {Math.round(convTemp(tmpC, wu))} {u}
                  </b>
                </span>
              )}
              {oilC !== null && (
                <span>
                  Масло:{' '}
                  <b className={oilC > 125 ? 'text-[#ff5a5f]' : 'text-white'}>
                    {Math.round(convTemp(oilC, wu))} {u}
                  </b>
                </span>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Bottom Minimalist Driving Dock: Transport Controls Only + Map & Phone */}
      <div className="relative z-10 flex justify-center shrink-0">
        <div className="w-full max-w-2xl rounded-[1.85rem] bg-white/[0.08] backdrop-blur-2xl border border-white/12 shadow-[0_14px_44px_rgba(0,0,0,0.6)] p-2.5 sm:p-3 flex flex-wrap sm:flex-nowrap items-center justify-between gap-2.5 sm:gap-3.5">
          {/* Audio Transport Controls Only (no distracting text/seekbar) */}
          <div className="flex items-center justify-center gap-2 sm:gap-2.5 flex-1 sm:flex-none">
            <button
              type="button"
              onClick={music.onPrev}
              aria-label="Предыдущий трек"
              className="w-14 h-14 sm:w-16 sm:h-15 grid place-items-center rounded-2xl bg-white/[0.08] hover:bg-white/15 active:scale-95 transition"
            >
              <SkipBack className="w-6 h-6 sm:w-7 sm:h-7 fill-current" />
            </button>
            <button
              type="button"
              onClick={music.onTogglePlay}
              aria-label={music.playing ? 'Пауза' : 'Играть'}
              className="w-16 h-14 sm:w-20 sm:h-15 grid place-items-center rounded-2xl bg-[var(--blue)] text-[var(--onb)] shadow-[0_4px_20px_rgba(46,123,255,0.42)] hover:brightness-110 active:scale-95 transition"
            >
              {music.playing ? (
                <Pause className="w-7 h-7 sm:w-8 sm:h-8 fill-current" />
              ) : (
                <Play className="w-7 h-7 sm:w-8 sm:h-8 fill-current ml-0.5" />
              )}
            </button>
            <button
              type="button"
              onClick={music.onNext}
              aria-label="Следующий трек"
              className="w-14 h-14 sm:w-16 sm:h-15 grid place-items-center rounded-2xl bg-white/[0.08] hover:bg-white/15 active:scale-95 transition"
            >
              <SkipForward className="w-6 h-6 sm:w-7 sm:h-7 fill-current" />
            </button>
          </div>

          <div className="hidden sm:block w-px h-10 bg-white/12 shrink-0" />

          {/* Quick Actions: Map & Phone */}
          <div className="flex items-center gap-2.5 flex-1 sm:flex-1 justify-end">
            <button
              type="button"
              onClick={onOpenMap}
              className="flex-1 h-14 sm:h-15 px-4 sm:px-6 rounded-2xl bg-white/[0.08] hover:bg-white/15 border border-white/12 active:scale-[0.97] flex items-center justify-center gap-2.5 text-base sm:text-lg font-bold transition whitespace-nowrap"
            >
              <MapIcon className="w-6 h-6 text-[var(--blue)] shrink-0" />
              <span>Карта</span>
            </button>
            <a
              href="tel:"
              className="flex-1 h-14 sm:h-15 px-4 sm:px-6 rounded-2xl bg-white/[0.08] hover:bg-white/15 border border-white/12 active:scale-[0.97] flex items-center justify-center gap-2.5 text-base sm:text-lg font-bold transition whitespace-nowrap"
            >
              <Phone className="w-6 h-6 text-[#35d66b] shrink-0" />
              <span>Телефон</span>
            </a>
          </div>
        </div>
      </div>
    </div>
  );
};
