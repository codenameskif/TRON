import { useEffect, useRef, useState } from 'react';

interface WakeLockSentinelLike {
  released: boolean;
  release: () => Promise<void>;
  addEventListener: (type: string, fn: () => void) => void;
}

export function useWakeLock(enabled: boolean) {
  const [active, setActive] = useState(false);
  const sentinelRef = useRef<WakeLockSentinelLike | null>(null);
  const supported = typeof navigator !== 'undefined' && 'wakeLock' in navigator;

  useEffect(() => {
    if (!supported) return;
    let cancelled = false;

    const requestLock = async () => {
      if (!enabled || document.visibilityState !== 'visible') {
        if (sentinelRef.current && !sentinelRef.current.released) {
          try {
            await sentinelRef.current.release();
          } catch {
            // ignore
          }
        }
        sentinelRef.current = null;
        if (!cancelled) setActive(false);
        return;
      }
      try {
        const nav = navigator as unknown as { wakeLock: { request: (type: 'screen') => Promise<WakeLockSentinelLike> } };
        const s = await nav.wakeLock.request('screen');
        if (cancelled) {
          s.release().catch(() => {});
          return;
        }
        sentinelRef.current = s;
        setActive(true);
        s.addEventListener('release', () => {
          if (!cancelled) setActive(false);
        });
      } catch {
        if (!cancelled) setActive(false);
      }
    };

    requestLock();
    const onVis = () => {
      if (document.visibilityState === 'visible' && enabled) requestLock();
    };
    document.addEventListener('visibilitychange', onVis);

    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', onVis);
      if (sentinelRef.current && !sentinelRef.current.released) {
        sentinelRef.current.release().catch(() => {});
      }
      sentinelRef.current = null;
    };
  }, [enabled, supported]);

  return { supported, active };
}
