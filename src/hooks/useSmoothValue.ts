import { useEffect, useRef, useState } from 'react';
import { areEffectsDisabled } from '../utils/perf';

export function shortestAngleDelta(fromDeg: number, toDeg: number): number {
  return ((((toDeg - fromDeg) % 360) + 540) % 360) - 180;
}

interface SmoothOptions {
  /** Exponential smoothing time constant in ms (higher = smoother/slower) */
  tauMs?: number;
  /** Snap threshold to stop RAF loop cleanly when settled */
  epsilon?: number;
  /** When false, snaps directly to target without running RAF */
  enabled?: boolean;
}

/**
 * Frame-rate-independent exponential interpolation for scalar telemetry (e.g., speed, RPM).
 */
const isCoarsePointer = (): boolean =>
  typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches;

export function useSmoothNumber(target: number, options: SmoothOptions = {}): number {
  const { tauMs = 145, epsilon = 0.03, enabled = true } = options;
  const active = enabled && !areEffectsDisabled();
  const safeTarget = Number.isFinite(target) ? target : 0;

  const [value, setValue] = useState(safeTarget);
  const currentRef = useRef(safeTarget);
  const targetRef = useRef(safeTarget);
  const rafRef = useRef<number | null>(null);
  const lastTsRef = useRef<number | null>(null);
  const lastEmitTsRef = useRef<number>(0);

  targetRef.current = safeTarget;

  useEffect(() => {
    if (!active) {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      lastTsRef.current = null;
      currentRef.current = safeTarget;
      setValue(safeTarget);
      return;
    }

    if (Math.abs(targetRef.current - currentRef.current) <= epsilon) {
      currentRef.current = targetRef.current;
      setValue(targetRef.current);
      return;
    }

    if (rafRef.current !== null) return;

    const minEmitMs = isCoarsePointer() ? 32 : 0;

    const step = (ts: number) => {
      const prevTs = lastTsRef.current ?? ts;
      lastTsRef.current = ts;
      const dt = Math.min(64, Math.max(1, ts - prevTs));
      const diff = targetRef.current - currentRef.current;

      if (Math.abs(diff) <= epsilon) {
        currentRef.current = targetRef.current;
        lastEmitTsRef.current = ts;
        setValue(targetRef.current);
        rafRef.current = null;
        lastTsRef.current = null;
        return;
      }

      const alpha = 1 - Math.exp(-dt / Math.max(16, tauMs));
      const next = currentRef.current + diff * alpha;
      currentRef.current = next;
      if (minEmitMs === 0 || ts - lastEmitTsRef.current >= minEmitMs) {
        lastEmitTsRef.current = ts;
        setValue(next);
      }
      rafRef.current = requestAnimationFrame(step);
    };

    rafRef.current = requestAnimationFrame(step);
  }, [safeTarget, tauMs, epsilon, active]);

  useEffect(() => {
    return () => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, []);

  return value;
}

/**
 * Continuous unwrapped shortest-path angular interpolation for compass / heading (0..360 deg).
 * Prevents 359 <-> 1 degree full-circle spins and smooths noisy sensor/GPS updates at 60 FPS.
 */
export function useSmoothAngle(targetDeg: number | null, options: SmoothOptions = {}): number {
  const { tauMs = 190, epsilon = 0.05, enabled = true } = options;
  const active = enabled && !areEffectsDisabled();
  const hasValidTarget = targetDeg !== null && Number.isFinite(targetDeg);
  const normalizedTarget = hasValidTarget ? (((targetDeg as number) % 360) + 360) % 360 : 0;

  const [unwrapped, setUnwrapped] = useState(normalizedTarget);
  const currentRef = useRef(normalizedTarget);
  const targetRef = useRef(normalizedTarget);
  const hadFixRef = useRef(hasValidTarget);
  const rafRef = useRef<number | null>(null);
  const lastTsRef = useRef<number | null>(null);
  const lastEmitTsRef = useRef<number>(0);

  useEffect(() => {
    if (!hasValidTarget) {
      hadFixRef.current = false;
      return;
    }

    // Snap immediately on very first valid fix or when animation disabled
    if (!hadFixRef.current || !active) {
      hadFixRef.current = true;
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      lastTsRef.current = null;
      currentRef.current = normalizedTarget;
      targetRef.current = normalizedTarget;
      setUnwrapped(normalizedTarget);
      return;
    }

    const delta = shortestAngleDelta(currentRef.current, normalizedTarget);
    targetRef.current = currentRef.current + delta;

    if (Math.abs(delta) <= epsilon) {
      currentRef.current = targetRef.current;
      setUnwrapped(targetRef.current);
      return;
    }

    if (rafRef.current !== null) return;

    const minEmitMs = isCoarsePointer() ? 32 : 0;

    const step = (ts: number) => {
      const prevTs = lastTsRef.current ?? ts;
      lastTsRef.current = ts;
      const dt = Math.min(64, Math.max(1, ts - prevTs));
      const diff = targetRef.current - currentRef.current;

      if (Math.abs(diff) <= epsilon) {
        currentRef.current = targetRef.current;
        lastEmitTsRef.current = ts;
        setUnwrapped(targetRef.current);
        rafRef.current = null;
        lastTsRef.current = null;
        return;
      }

      const alpha = 1 - Math.exp(-dt / Math.max(16, tauMs));
      const next = currentRef.current + diff * alpha;
      currentRef.current = next;
      if (minEmitMs === 0 || ts - lastEmitTsRef.current >= minEmitMs) {
        lastEmitTsRef.current = ts;
        setUnwrapped(next);
      }
      rafRef.current = requestAnimationFrame(step);
    };

    rafRef.current = requestAnimationFrame(step);
  }, [hasValidTarget, normalizedTarget, tauMs, epsilon, active]);

  useEffect(() => {
    return () => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, []);

  return unwrapped;
}
