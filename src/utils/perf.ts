export function areEffectsDisabled(): boolean {
  if (typeof document === 'undefined') return false;
  return document.documentElement.dataset.effects === 'off';
}

export function classifyFps(fps: number): { label: string; low: boolean } {
  if (fps >= 50) return { label: 'плавно', low: false };
  if (fps >= 38) return { label: 'нормально', low: false };
  return { label: 'низкий FPS', low: true };
}

export function measureFps(durationMs = 1200): Promise<number> {
  if (typeof window === 'undefined' || typeof requestAnimationFrame !== 'function') {
    return Promise.resolve(60);
  }
  return new Promise((resolve) => {
    let frames = 0;
    let startTs = 0;
    let lastTs = 0;
    let rafId = 0;
    let finished = false;

    const finish = (fps: number) => {
      if (finished) return;
      finished = true;
      if (rafId) cancelAnimationFrame(rafId);
      document.removeEventListener('visibilitychange', onVis);
      resolve(Math.max(1, Math.min(240, Math.round(fps))));
    };

    const onVis = () => {
      if (document.visibilityState !== 'visible') {
        finish(frames > 0 && lastTs > startTs ? (frames * 1000) / (lastTs - startTs) : 60);
      }
    };
    document.addEventListener('visibilitychange', onVis);

    const step = (ts: number) => {
      if (finished) return;
      if (!startTs) {
        startTs = ts;
        lastTs = ts;
        rafId = requestAnimationFrame(step);
        return;
      }
      const delta = ts - lastTs;
      lastTs = ts;
      // Ignore single-frame stall > 350ms (e.g. tab switch)
      if (delta <= 350) {
        frames += 1;
      }
      const elapsed = ts - startTs;
      if (elapsed >= durationMs) {
        const fps = elapsed > 0 ? (frames * 1000) / elapsed : 60;
        finish(fps);
        return;
      }
      rafId = requestAnimationFrame(step);
    };

    rafId = requestAnimationFrame(step);
  });
}
