import React, { useEffect, useRef } from 'react';
import { areEffectsDisabled } from '../utils/perf';

export type VisualizerVariant =
  | 'spectrum'
  | 'wave'
  | 'compact'
  | 'aurora'
  | 'silk'
  | 'pulse'
  | 'mono';

interface MusicVisualizerProps {
  playing: boolean;
  isExternal?: boolean;
  trackKey?: string;
  getFrequencyData?: (out: Uint8Array<ArrayBuffer>) => boolean;
  variant?: VisualizerVariant;
  barCount?: number;
  monoColor?: string;
  className?: string;
}

function hashSeed(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) % 10000;
}

function drawRoundedBar(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x, y + h);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h);
  ctx.closePath();
  ctx.fill();
}

function drawFullRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
  ctx.fill();
}

function traceSmoothCurve(
  ctx: CanvasRenderingContext2D,
  pts: { x: number; y: number }[],
  connectFromExisting = false
) {
  if (pts.length < 2) return;
  if (connectFromExisting) {
    ctx.lineTo(pts[0].x, pts[0].y);
  } else {
    ctx.moveTo(pts[0].x, pts[0].y);
  }
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i];
    const p1 = pts[i + 1];
    const mx = (p0.x + p1.x) * 0.5;
    const my = (p0.y + p1.y) * 0.5;
    ctx.quadraticCurveTo(p0.x, p0.y, mx, my);
  }
  const last = pts[pts.length - 1];
  ctx.lineTo(last.x, last.y);
}

export const MusicVisualizer: React.FC<MusicVisualizerProps> = ({
  playing,
  isExternal = false,
  trackKey = 'idle',
  getFrequencyData,
  variant = 'spectrum',
  barCount,
  monoColor = '#1c202a',
  className = '',
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const playingRef = useRef(playing);
  const externalRef = useRef(isExternal);
  const getFreqRef = useRef(getFrequencyData);
  const seedRef = useRef(hashSeed(trackKey || 'idle'));
  const monoColorRef = useRef(monoColor);

  playingRef.current = playing;
  externalRef.current = isExternal;
  getFreqRef.current = getFrequencyData;
  seedRef.current = hashSeed(trackKey || 'idle');
  monoColorRef.current = monoColor;
  const wakeLoopRef = useRef<(() => void) | null>(null);

  const defaultCount =
    variant === 'compact'
      ? 14
      : variant === 'mono'
      ? 44
      : variant === 'pulse'
      ? 48
      : variant === 'aurora' || variant === 'silk'
      ? 36
      : variant === 'wave'
      ? 34
      : 28;
  const count = barCount ?? defaultCount;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const fftBuf = new Uint8Array(new ArrayBuffer(64));
    const levels = new Float32Array(count).fill(0.08);
    const peaks = new Float32Array(count).fill(0.08);
    const echoLevels = new Float32Array(count).fill(0.12);

    const isCoarsePointer =
      typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches;
    const targetFrameMs = isCoarsePointer && variant === 'compact' ? 32 : isCoarsePointer ? 24 : 0;

    let width = 0;
    let height = 0;
    let dpr = 1;
    let rafId = 0;
    let lastDrawTs = 0;
    let mutedColor = '#8a8fa3';

    const syncThemeColors = () => {
      const style = getComputedStyle(canvas);
      const muted = style.getPropertyValue('--muted').trim();
      if (muted) mutedColor = muted;
    };

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      dpr = Math.min(window.devicePixelRatio || 1, isCoarsePointer ? 1.5 : 2);
      width = Math.max(1, Math.floor(rect.width));
      height = Math.max(1, Math.floor(rect.height));
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      syncThemeColors();
    };

    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(canvas);

    const mo = new MutationObserver(syncThemeColors);
    mo.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme', 'style'],
    });

    const reducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    let running = true;
    const startTs = performance.now();

    const bandHue = (idx: number) => {
      const frac = count > 1 ? idx / (count - 1) : 0.5;
      return Math.round(10 + frac * 284);
    };

    const wakeLoop = () => {
      if (!running || rafId !== 0) return;
      lastDrawTs = 0;
      rafId = requestAnimationFrame(renderFrame);
    };
    wakeLoopRef.current = wakeLoop;

    const renderFrame = (now: number) => {
      if (!running) return;
      if (width <= 1 || height <= 1) {
        rafId = 0;
        return;
      }
      if (targetFrameMs > 0 && lastDrawTs > 0 && now - lastDrawTs < targetFrameMs) {
        rafId = requestAnimationFrame(renderFrame);
        return;
      }
      lastDrawTs = now;

      const effectsOff = areEffectsDisabled();
      const isPlaying = playingRef.current && !effectsOff;
      const t = (now - startTs) / 1000;
      const seed = seedRef.current * 0.017;

      let hasLiveFft = false;
      if (isPlaying && !externalRef.current && getFreqRef.current?.(fftBuf)) {
        let energy = 0;
        for (let k = 0; k < 28; k++) energy += fftBuf[k];
        if (energy > 24) hasLiveFft = true;
      }

      const maxFftIdx = 44;
      for (let i = 0; i < count; i++) {
        const restWave = 0.05 + 0.025 * Math.sin(i * 0.68);
        let target = restWave;

        if (isPlaying) {
          const norm = i / Math.max(1, count - 1);
          if (reducedMotion) {
            target = 0.25 + 0.35 * Math.abs(Math.sin(i * 0.8 + seed));
          } else if (hasLiveFft) {
            const idxF = Math.pow(norm, 1.25) * maxFftIdx;
            const lo = Math.floor(idxF);
            const hi = Math.min(maxFftIdx, lo + 1);
            const frac = idxF - lo;
            const rawVal = fftBuf[lo] * (1 - frac) + fftBuf[hi] * frac;
            const trebleComp = 0.92 + norm * 0.52;
            target = Math.max(0.08, Math.min(1, (rawVal / 255) * trebleComp));
          } else {
            const kickEnv = Math.pow(0.5 + 0.5 * Math.sin(t * 6.2 + seed), 3);
            const snareEnv = Math.pow(0.5 + 0.5 * Math.sin(t * 3.1 + 1.55 + seed), 4);
            const bassBand =
              Math.exp(-Math.pow((norm - 0.14) / 0.16, 2)) * (0.34 + 0.56 * kickEnv);
            const midBand1 =
              Math.exp(-Math.pow((norm - 0.37) / 0.18, 2)) *
              (0.28 + 0.54 * (0.5 + 0.5 * Math.sin(t * 4.7 + norm * 9 + seed)));
            const midBand2 =
              Math.exp(-Math.pow((norm - 0.6) / 0.18, 2)) * (0.26 + 0.54 * snareEnv);
            const highBand =
              Math.exp(-Math.pow((norm - 0.84) / 0.2, 2)) *
              (0.22 + 0.52 * Math.pow(0.5 + 0.5 * Math.cos(t * 9.4 - i * 1.4), 2));
            const ripple = 0.16 * (0.5 + 0.5 * Math.sin(t * 11.2 + i * 1.9 + seed));
            const globalGroove = 0.72 + 0.28 * Math.sin(t * 2.1 + seed);
            target = Math.max(
              0.09,
              Math.min(
                0.96,
                (0.1 + bassBand + midBand1 + midBand2 + highBand + ripple) * globalGroove
              )
            );
          }
        }

        const rate = target > levels[i] ? 0.42 : 0.16;
        levels[i] += (target - levels[i]) * rate;
        echoLevels[i] += (levels[i] - echoLevels[i]) * 0.08;
        if (levels[i] > peaks[i]) {
          peaks[i] = levels[i];
        } else {
          peaks[i] = Math.max(levels[i], peaks[i] - 0.007);
        }
      }

      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.clearRect(0, 0, width, height);

      if (variant === 'aurora') {
        // Luminous Aurora Peaks + Mirror Reflection + Peak Light Rays
        const horizonY = Math.round(height * 0.64);
        const upMax = Math.max(16, horizonY - 12);
        const downMax = Math.max(10, height - horizonY - 6);
        const stepX = width / Math.max(1, count - 1);

        const upPts: { x: number; y: number }[] = [];
        const downPts: { x: number; y: number }[] = [];

        for (let i = 0; i < count; i++) {
          const x = i * stepX;
          const edgeTaper =
            i === 0 || i === count - 1 ? 0.25 : Math.sin((i / (count - 1)) * Math.PI);
          const env = 0.35 + 0.65 * Math.pow(edgeTaper, 0.35);
          const amp = levels[i] * env;
          upPts.push({ x, y: horizonY - Math.max(2, amp * upMax) });
          downPts.push({ x, y: horizonY + Math.max(1.5, amp * downMax * 0.85) });
        }

        const horizGrad = ctx.createLinearGradient(0, 0, width, 0);
        horizGrad.addColorStop(0, '#ff4d6d');
        horizGrad.addColorStop(0.28, '#fb923c');
        horizGrad.addColorStop(0.55, '#22d3ee');
        horizGrad.addColorStop(0.8, '#818cf8');
        horizGrad.addColorStop(1, '#e879f9');

        // Upper glowing mountain silhouette fill
        ctx.save();
        ctx.beginPath();
        ctx.moveTo(0, horizonY);
        traceSmoothCurve(ctx, upPts, true);
        ctx.lineTo(width, horizonY);
        ctx.closePath();
        const fillGrad = ctx.createLinearGradient(0, 0, width, 0);
        fillGrad.addColorStop(0, isPlaying ? 'rgba(255,77,109,0.45)' : 'rgba(255,77,109,0.14)');
        fillGrad.addColorStop(0.28, isPlaying ? 'rgba(251,146,60,0.45)' : 'rgba(251,146,60,0.14)');
        fillGrad.addColorStop(0.55, isPlaying ? 'rgba(34,211,238,0.5)' : 'rgba(34,211,238,0.15)');
        fillGrad.addColorStop(0.82, isPlaying ? 'rgba(129,140,248,0.45)' : 'rgba(129,140,248,0.14)');
        fillGrad.addColorStop(1, isPlaying ? 'rgba(232,121,249,0.45)' : 'rgba(232,121,249,0.14)');
        ctx.fillStyle = fillGrad;
        ctx.fill();
        ctx.restore();

        // Crisp luminous peak contour stroke
        ctx.save();
        ctx.beginPath();
        traceSmoothCurve(ctx, upPts);
        ctx.strokeStyle = horizGrad;
        ctx.lineWidth = isPlaying ? 2.2 : 1.3;
        ctx.globalAlpha = isPlaying ? 0.96 : 0.4;
        ctx.stroke();
        ctx.restore();

        // Reflected wave below horizon
        ctx.save();
        ctx.beginPath();
        ctx.moveTo(0, horizonY);
        traceSmoothCurve(ctx, downPts, true);
        ctx.lineTo(width, horizonY);
        ctx.closePath();
        ctx.fillStyle = fillGrad;
        ctx.globalAlpha = isPlaying ? 0.45 : 0.16;
        ctx.fill();
        ctx.restore();

        // Vertical light rays & crest sparks on high peaks
        if (isPlaying) {
          for (let i = 2; i < count - 2; i += 2) {
            const amp = levels[i];
            if (amp < 0.42) continue;
            const pt = upPts[i];
            const rayH = Math.min(pt.y - 4, 18 + amp * 34);
            if (rayH <= 4) continue;
            const hue = bandHue(i);
            const rayGrad = ctx.createLinearGradient(0, pt.y, 0, pt.y - rayH);
            rayGrad.addColorStop(0, `hsla(${hue}, 95%, 72%, 0.55)`);
            rayGrad.addColorStop(1, 'transparent');
            ctx.strokeStyle = rayGrad;
            ctx.lineWidth = 1.2;
            ctx.beginPath();
            ctx.moveTo(pt.x, pt.y);
            ctx.lineTo(pt.x, pt.y - rayH);
            ctx.stroke();

            ctx.fillStyle = `hsla(${hue}, 100%, 85%, ${Math.min(0.9, amp)})`;
            ctx.beginPath();
            ctx.arc(pt.x, pt.y - rayH * 0.65, 1.4, 0, Math.PI * 2);
            ctx.fill();
          }
        }

        // Luminous horizon axis
        ctx.save();
        ctx.globalAlpha = isPlaying ? 0.55 : 0.22;
        ctx.fillStyle = horizGrad;
        ctx.fillRect(0, horizonY - 0.5, width, 1.2);
        ctx.restore();
      } else if (variant === 'silk') {
        // Multi-Layered Neon Silk Ribbons (balanced symmetrically around horizontal midline)
        const midY = Math.round(height * 0.52);
        const maxSwing = Math.max(16, height * 0.42);
        const stepX = width / Math.max(1, count - 1);

        const layers = [
          {
            speed: 1.4,
            freq: 0.24,
            ampScale: 0.72,
            c1: '#3b82f6',
            c2: '#a855f7',
            c3: '#06b6d4',
            alpha: 0.36,
          },
          {
            speed: -1.9,
            freq: 0.33,
            ampScale: 0.86,
            c1: '#a855f7',
            c2: '#f43f5e',
            c3: '#2dd4bf',
            alpha: 0.48,
          },
          {
            speed: 2.3,
            freq: 0.42,
            ampScale: 1.0,
            c1: '#60a5fa',
            c2: '#ec4899',
            c3: '#34d399',
            alpha: 0.88,
          },
        ];

        // Subtle level baseline
        const baseGrad = ctx.createLinearGradient(0, 0, width, 0);
        baseGrad.addColorStop(0, 'transparent');
        baseGrad.addColorStop(0.15, '#60a5fa');
        baseGrad.addColorStop(0.5, '#ec4899');
        baseGrad.addColorStop(0.85, '#34d399');
        baseGrad.addColorStop(1, 'transparent');
        ctx.save();
        ctx.globalAlpha = isPlaying ? 0.22 : 0.12;
        ctx.fillStyle = baseGrad;
        ctx.fillRect(0, midY - 0.5, width, 1);
        ctx.restore();

        layers.forEach((layer, li) => {
          const upPts: { x: number; y: number }[] = [];
          const lowPts: { x: number; y: number }[] = [];
          for (let i = 0; i < count; i++) {
            const x = i * stepX;
            const norm = i / Math.max(1, count - 1);
            const env = Math.pow(Math.sin(norm * Math.PI), 0.55);
            const phaseA = t * layer.speed + i * layer.freq + li * 1.4 + seed;
            const phaseB = t * (layer.speed * 0.82) - i * (layer.freq * 0.9) + li * 2.1 + seed;
            const modA = isPlaying ? 0.45 + 0.55 * Math.sin(phaseA) : 0.35 + 0.2 * Math.sin(i * layer.freq + li);
            const modB = isPlaying ? 0.38 + 0.48 * Math.cos(phaseB) : 0.28 + 0.18 * Math.cos(i * layer.freq + li);
            const upAmp = levels[i] * layer.ampScale * modA * env;
            const lowAmp = levels[i] * layer.ampScale * modB * env * 0.72;
            upPts.push({
              x,
              y: Math.max(6, Math.min(height - 6, midY - upAmp * maxSwing)),
            });
            lowPts.push({
              x,
              y: Math.max(6, Math.min(height - 6, midY + lowAmp * maxSwing)),
            });
          }

          const strokeGrad = ctx.createLinearGradient(0, 0, width, 0);
          strokeGrad.addColorStop(0, layer.c1);
          strokeGrad.addColorStop(0.5, layer.c2);
          strokeGrad.addColorStop(1, layer.c3);

          // Closed luminous silk ribbon between upper & lower wave splines
          ctx.save();
          ctx.beginPath();
          traceSmoothCurve(ctx, upPts, false);
          traceSmoothCurve(ctx, [...lowPts].reverse(), true);
          ctx.closePath();
          ctx.fillStyle = strokeGrad;
          ctx.globalAlpha = isPlaying ? layer.alpha * 0.22 : 0.07;
          ctx.fill();
          ctx.restore();

          // Luminous upper silk crest
          ctx.save();
          ctx.beginPath();
          traceSmoothCurve(ctx, upPts, false);
          ctx.strokeStyle = strokeGrad;
          ctx.lineWidth = li === 2 ? 2.3 : 1.5;
          ctx.globalAlpha = isPlaying ? layer.alpha : layer.alpha * 0.35;
          ctx.stroke();
          ctx.restore();

          // Softer lower companion edge
          ctx.save();
          ctx.beginPath();
          traceSmoothCurve(ctx, lowPts, false);
          ctx.strokeStyle = strokeGrad;
          ctx.lineWidth = li === 2 ? 1.5 : 1.0;
          ctx.globalAlpha = isPlaying ? layer.alpha * 0.55 : layer.alpha * 0.22;
          ctx.stroke();
          ctx.restore();
        });
      } else if (variant === 'pulse') {
        // Symmetric Centerline Neon Pulse Bars + Echo Layer
        const midY = height * 0.5;
        const maxHalfH = Math.max(8, midY - 6);
        const gap = Math.max(2.5, width * 0.01);
        const barW = Math.max(2, Math.min(4.5, (width - gap * (count - 1)) / count));
        const totalW = count * barW + (count - 1) * gap;
        const startX = (width - totalW) * 0.5;
        const radius = barW / 2;

        // Glowing centerline axis
        const axisGrad = ctx.createLinearGradient(startX, 0, startX + totalW, 0);
        axisGrad.addColorStop(0, 'rgba(250,204,21,0.15)');
        axisGrad.addColorStop(0.18, '#facc15');
        axisGrad.addColorStop(0.48, '#ec4899');
        axisGrad.addColorStop(0.78, '#22d3ee');
        axisGrad.addColorStop(1, 'rgba(34,211,238,0.15)');

        ctx.save();
        ctx.globalAlpha = isPlaying ? 0.72 : 0.28;
        ctx.fillStyle = axisGrad;
        ctx.fillRect(startX, midY - 0.75, totalW, 1.5);
        ctx.restore();

        for (let i = 0; i < count; i++) {
          const x = startX + i * (barW + gap);
          const norm = i / Math.max(1, count - 1);
          // Smooth studio waveform taper toward left/right edges
          const envelope = 0.28 + 0.72 * Math.pow(Math.sin(norm * Math.PI), 0.45);
          const hue = Math.round(42 - norm * 16 + (norm > 0.3 ? (norm - 0.3) * 235 : 0));
          const resolvedHue =
            norm < 0.25
              ? Math.round(42 - norm * 45) // amber -> coral
              : norm < 0.55
              ? Math.round(355 - (norm - 0.25) * 145) // coral -> magenta -> violet
              : Math.round(280 - (norm - 0.55) * 200); // violet -> electric cyan

          // Soft tall echo layer behind
          const echoHalf = Math.max(2, Math.min(maxHalfH, echoLevels[i] * envelope * maxHalfH * 1.08));
          ctx.globalAlpha = isPlaying ? 0.24 : 0.08;
          ctx.fillStyle = `hsl(${(resolvedHue + 360) % 360}, 85%, 60%)`;
          drawFullRoundedRect(ctx, x, midY - echoHalf, barW, echoHalf * 2, radius);

          // Crisp vivid foreground pulse bar
          const fgHalf = Math.max(2, levels[i] * envelope * maxHalfH * 0.88);
          const fgGrad = ctx.createLinearGradient(0, midY - fgHalf, 0, midY + fgHalf);
          const hNorm = (resolvedHue + 360) % 360;
          fgGrad.addColorStop(0, `hsl(${hNorm}, 95%, 68%)`);
          fgGrad.addColorStop(0.5, `hsl(${(hNorm + 14) % 360}, 100%, 78%)`);
          fgGrad.addColorStop(1, `hsl(${hNorm}, 95%, 68%)`);

          ctx.globalAlpha = isPlaying ? 0.95 : 0.34;
          ctx.fillStyle = fgGrad;
          drawFullRoundedRect(ctx, x, midY - fgHalf, barW, fgHalf * 2, radius);
          void hue;
        }
      } else if (variant === 'wave') {
        // Mirrored Horizon Spectrum Bars
        const gap = Math.max(3, width * 0.011);
        const barW = Math.max(2.5, (width - gap * (count - 1)) / count);
        const radius = Math.min(5, barW / 2);
        const horizonY = Math.round(height * 0.67);
        const upMax = Math.max(12, horizonY - 8);
        const downMax = Math.max(8, height - horizonY - 4);

        ctx.globalAlpha = isPlaying ? 0.22 : 0.12;
        ctx.fillStyle = mutedColor;
        ctx.fillRect(0, horizonY, width, 1);

        for (let i = 0; i < count; i++) {
          const x = i * (barW + gap);
          const hue = bandHue(i);
          const amp = levels[i];
          const upH = Math.max(3, amp * upMax);
          const downH = Math.max(2, amp * downMax * 0.85);
          const topY = horizonY - upH;

          if (isPlaying) {
            const upGrad = ctx.createLinearGradient(0, horizonY, 0, topY);
            upGrad.addColorStop(0, `hsl(${hue}, 80%, 46%)`);
            upGrad.addColorStop(0.55, `hsl(${(hue + 14) % 360}, 92%, 58%)`);
            upGrad.addColorStop(1, `hsl(${(hue + 26) % 360}, 98%, 72%)`);
            ctx.globalAlpha = 0.96;
            ctx.fillStyle = upGrad;
          } else {
            ctx.globalAlpha = 0.32;
            ctx.fillStyle = `hsl(${hue}, 40%, 54%)`;
          }
          drawRoundedBar(ctx, x, topY, barW, upH, radius);

          const refGrad = ctx.createLinearGradient(0, horizonY + 2, 0, horizonY + 2 + downH);
          refGrad.addColorStop(
            0,
            isPlaying ? `hsla(${hue}, 88%, 58%, 0.42)` : `hsla(${hue}, 38%, 54%, 0.14)`
          );
          refGrad.addColorStop(1, 'transparent');
          ctx.globalAlpha = 1;
          ctx.fillStyle = refGrad;
          ctx.beginPath();
          const refR = Math.min(radius, downH / 2);
          ctx.moveTo(x, horizonY + 2);
          ctx.lineTo(x + barW, horizonY + 2);
          ctx.lineTo(x + barW, horizonY + 2 + downH - refR);
          ctx.quadraticCurveTo(x + barW, horizonY + 2 + downH, x + barW - refR, horizonY + 2 + downH);
          ctx.lineTo(x + refR, horizonY + 2 + downH);
          ctx.quadraticCurveTo(x, horizonY + 2 + downH, x, horizonY + 2 + downH - refR);
          ctx.closePath();
          ctx.fill();

          if (isPlaying) {
            const peakY = Math.max(2, horizonY - peaks[i] * upMax - 4);
            ctx.globalAlpha = 0.92;
            ctx.fillStyle = `hsl(${(hue + 22) % 360}, 100%, 82%)`;
            drawRoundedBar(ctx, x, peakY, barW, 2.5, 1.25);
          }
        }
      } else if (variant === 'mono') {
        // High-contrast Monochrome Studio Soundwave Lines
        const midY = height * 0.5;
        const maxHalfH = Math.max(8, midY - 6);
        const gap = Math.max(3, (width * 0.45) / Math.max(1, count));
        const barW = Math.max(1.6, Math.min(2.4, (width - gap * (count - 1)) / count));
        const totalW = count * barW + (count - 1) * gap;
        const startX = (width - totalW) * 0.5;
        const radius = barW / 2;

        ctx.fillStyle = monoColorRef.current;
        for (let i = 0; i < count; i++) {
          const x = startX + i * (barW + gap);
          const norm = i / Math.max(1, count - 1);
          const envelope = 0.25 + 0.75 * Math.pow(Math.sin(norm * Math.PI), 0.38);
          const halfH = Math.max(
            3,
            (isPlaying ? levels[i] : 0.22 + 0.14 * Math.abs(Math.sin(i * 0.8 + seed))) *
              envelope *
              maxHalfH
          );
          ctx.globalAlpha = isPlaying ? 0.88 : 0.45;
          drawFullRoundedRect(ctx, x, midY - halfH, barW, halfH * 2, radius);
        }
      } else {
        // Spectrum or Compact bar equalizer with per-band vivid gradients
        const gap = variant === 'compact' ? Math.max(2, width * 0.025) : Math.max(3, width * 0.011);
        const barW = Math.max(2.5, (width - gap * (count - 1)) / count);
        const radius = Math.min(5, barW / 2);

        for (let i = 0; i < count; i++) {
          const x = i * (barW + gap);
          const minH = variant === 'compact' ? 2.5 : 3.5;
          const bh = Math.max(minH, levels[i] * (height - (variant === 'compact' ? 2 : 8)));
          const y = height - bh;
          const hue = bandHue(i);

          if (isPlaying) {
            const barGrad = ctx.createLinearGradient(0, height, 0, y);
            barGrad.addColorStop(0, `hsl(${hue}, 82%, 48%)`);
            barGrad.addColorStop(0.65, `hsl(${(hue + 14) % 360}, 90%, 58%)`);
            barGrad.addColorStop(1, `hsl(${(hue + 24) % 360}, 95%, 70%)`);
            ctx.globalAlpha = 0.94;
            ctx.fillStyle = barGrad;
          } else {
            ctx.globalAlpha = 0.3;
            ctx.fillStyle = `hsl(${hue}, 38%, 55%)`;
          }
          drawRoundedBar(ctx, x, y, barW, bh, radius);

          if (variant === 'spectrum' && isPlaying) {
            const py = Math.max(1, height - peaks[i] * (height - 8) - 3);
            ctx.globalAlpha = 0.88;
            ctx.fillStyle = `hsl(${(hue + 20) % 360}, 98%, 78%)`;
            drawRoundedBar(ctx, x, py, barW, 2, 1);
          }
        }
      }

      ctx.restore();

      let settled = !isPlaying;
      if (settled) {
        for (let i = 0; i < count; i++) {
          const restWave = 0.05 + 0.025 * Math.sin(i * 0.68);
          if (Math.abs(levels[i] - restWave) > 0.004 || Math.abs(peaks[i] - restWave) > 0.004) {
            settled = false;
            break;
          }
        }
      }

      if (settled) {
        rafId = 0;
      } else {
        rafId = requestAnimationFrame(renderFrame);
      }
    };

    const onResizeWake = () => {
      resize();
      wakeLoop();
    };
    ro.disconnect();
    const roWake = new ResizeObserver(onResizeWake);
    roWake.observe(canvas);

    const onThemeWake = () => {
      syncThemeColors();
      wakeLoop();
    };
    mo.disconnect();
    const moWake = new MutationObserver(onThemeWake);
    moWake.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme', 'data-effects', 'style'],
    });

    rafId = requestAnimationFrame(renderFrame);

    return () => {
      running = false;
      wakeLoopRef.current = null;
      if (rafId) cancelAnimationFrame(rafId);
      roWake.disconnect();
      moWake.disconnect();
    };
  }, [count, variant]);

  useEffect(() => {
    wakeLoopRef.current?.();
  }, [playing, trackKey, monoColor]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className={`block w-full h-full ${className}`}
    />
  );
};
