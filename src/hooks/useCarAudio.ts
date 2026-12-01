import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  type ExternalMediaSessionState,
  controlExternalMedia,
  getExternalMediaState,
  isAndroidApk,
  openExternalMediaApp,
  openExternalMediaListenerSettings,
  seekExternalMedia,
  syncAndroidVolume,
} from '../services/androidBridge';
import type { AudioTrack } from '../types/launcher';

const VOLUME_STORAGE_KEY = 'hu_vol_v1';

function loadSavedVolume(): { volume: number; muted: boolean } {
  try {
    const raw = localStorage.getItem(VOLUME_STORAGE_KEY);
    if (!raw) return { volume: 85, muted: false };
    const parsed = JSON.parse(raw) as { volume?: number; muted?: boolean };
    const volume =
      typeof parsed.volume === 'number' && Number.isFinite(parsed.volume)
        ? Math.min(100, Math.max(0, Math.round(parsed.volume)))
        : 85;
    return { volume, muted: Boolean(parsed.muted) };
  } catch {
    return { volume: 85, muted: false };
  }
}

/** Lightweight ID3v2 / filename tag reader so MP3 artist, title & cover art display cleanly offline */
async function parseAudioFile(file: File): Promise<AudioTrack> {
  const baseName = file.name.replace(/\.[^.]+$/, '');
  const parts = baseName.split(/\s+-\s+/);
  let artist = parts.length > 1 ? parts[0].trim() : '';
  let title = parts.length > 1 ? parts.slice(1).join(' - ').trim() : baseName;
  let album = '';
  let art: string | undefined;

  try {
    const slice = file.slice(0, Math.min(file.size, 512 * 1024));
    const buf = await slice.arrayBuffer();
    const dv = new DataView(buf);
    if (dv.byteLength > 10 && dv.getUint8(0) === 0x49 && dv.getUint8(1) === 0x44 && dv.getUint8(2) === 0x33) {
      const ver = dv.getUint8(3);
      const size =
        ((dv.getUint8(6) & 0x7f) << 21) |
        ((dv.getUint8(7) & 0x7f) << 14) |
        ((dv.getUint8(8) & 0x7f) << 7) |
        (dv.getUint8(9) & 0x7f);
      let pos = 10;
      const end = Math.min(buf.byteLength, 10 + size);
      const decodeText = (bytes: Uint8Array): string => {
        if (!bytes.length) return '';
        const enc = bytes[0];
        const body = bytes.slice(1);
        if (enc === 1 || enc === 2) {
          return new TextDecoder(enc === 1 ? 'utf-16' : 'utf-16be').decode(body).replace(/\0/g, '').trim();
        }
        return new TextDecoder(enc === 3 ? 'utf-8' : 'windows-1251').decode(body).replace(/\0/g, '').trim();
      };
      while (pos + 10 <= end && ver >= 3) {
        const id = String.fromCharCode(dv.getUint8(pos), dv.getUint8(pos + 1), dv.getUint8(pos + 2), dv.getUint8(pos + 3));
        const fSize =
          ver === 4
            ? ((dv.getUint8(pos + 4) & 0x7f) << 21) |
              ((dv.getUint8(pos + 5) & 0x7f) << 14) |
              ((dv.getUint8(pos + 6) & 0x7f) << 7) |
              (dv.getUint8(pos + 7) & 0x7f)
            : dv.getUint32(pos + 4);
        pos += 10;
        if (fSize <= 0 || pos + fSize > end) break;
        const frameBytes = new Uint8Array(buf, pos, fSize);
        if (id === 'TIT2') {
          const v = decodeText(frameBytes);
          if (v) title = v;
        } else if (id === 'TPE1') {
          const v = decodeText(frameBytes);
          if (v) artist = v;
        } else if (id === 'TALB') {
          const v = decodeText(frameBytes);
          if (v) album = v;
        } else if (id === 'APIC' && !art) {
          let i = 1;
          while (i < frameBytes.length && frameBytes[i] !== 0) i++;
          const mime = new TextDecoder('ascii').decode(frameBytes.slice(1, i)) || 'image/jpeg';
          i += 2; // skip null + pic type
          const enc = frameBytes[0];
          if (enc === 1 || enc === 2) {
            while (i + 1 < frameBytes.length && !(frameBytes[i] === 0 && frameBytes[i + 1] === 0)) i += 2;
            i += 2;
          } else {
            while (i < frameBytes.length && frameBytes[i] !== 0) i++;
            i += 1;
          }
          if (i < frameBytes.length) {
            const imgBlob = new Blob([frameBytes.slice(i)], { type: mime });
            art = URL.createObjectURL(imgBlob);
          }
        }
        pos += fSize;
      }
    }
  } catch {
    // ignore tag parse failures
  }

  return {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    title,
    artist,
    album,
    url: URL.createObjectURL(file),
    art,
  };
}

export function useCarAudio(options?: { interceptSystemMedia?: boolean }) {
  const interceptEnabled = options?.interceptSystemMedia !== false;
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const sourceConnectedRef = useRef(false);
  const [queue, setQueue] = useState<AudioTrack[]>([]);
  const [idx, setIdx] = useState(-1);
  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [shuffle, setShuffle] = useState(false);
  const [repeat, setRepeat] = useState<'none' | 'all' | 'one'>('all');
  const [{ volume, muted }, setVolState] = useState(() => loadSavedVolume());
  const [extMedia, setExtMedia] = useState<ExternalMediaSessionState | null>(() =>
    interceptEnabled && isAndroidApk() ? getExternalMediaState() : null
  );

  const ensureAnalyser = useCallback(() => {
    const audio = audioRef.current;
    if (!audio || typeof window === 'undefined') return;
    try {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      if (!audioCtxRef.current) {
        audioCtxRef.current = new AudioCtx();
      }
      const ctx = audioCtxRef.current;
      if (!analyserRef.current) {
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 128;
        analyser.smoothingTimeConstant = 0.78;
        analyserRef.current = analyser;
      }
      if (!sourceConnectedRef.current && analyserRef.current) {
        const src = ctx.createMediaElementSource(audio);
        src.connect(analyserRef.current);
        analyserRef.current.connect(ctx.destination);
        sourceConnectedRef.current = true;
      }
      if (ctx.state === 'suspended') {
        ctx.resume().catch(() => {});
      }
    } catch {
      // Fall back to unrouted HTMLAudioElement playback if Web Audio is restricted
    }
  }, []);

  const queueRef = useRef(queue);
  const idxRef = useRef(idx);
  const shuffleRef = useRef(shuffle);
  const repeatRef = useRef(repeat);
  queueRef.current = queue;
  idxRef.current = idx;
  shuffleRef.current = shuffle;
  repeatRef.current = repeat;

  const lastExtJsonRef = useRef<string>('');

  const refreshExternalMedia = useCallback(() => {
    if (!interceptEnabled || !isAndroidApk()) {
      if (lastExtJsonRef.current !== '') {
        lastExtJsonRef.current = '';
        setExtMedia(null);
      }
      return;
    }
    const next = getExternalMediaState();
    const serialized = next ? JSON.stringify(next) : '';
    if (serialized === lastExtJsonRef.current) return;
    lastExtJsonRef.current = serialized;
    setExtMedia(next);
  }, [interceptEnabled]);

  useEffect(() => {
    if (!interceptEnabled || !isAndroidApk()) {
      setExtMedia(null);
      return;
    }
    refreshExternalMedia();
    const id = setInterval(() => {
      if (document.visibilityState === 'visible') {
        refreshExternalMedia();
      }
    }, 900);
    const onFocus = () => {
      if (document.visibilityState === 'visible') {
        refreshExternalMedia();
      }
    };
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onFocus);
    return () => {
      clearInterval(id);
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onFocus);
    };
  }, [interceptEnabled, refreshExternalMedia]);

  const revokeTracks = useCallback((tracks: AudioTrack[]) => {
    tracks.forEach((t) => {
      if (t.url.startsWith('blob:')) URL.revokeObjectURL(t.url);
      if (t.art && t.art.startsWith('blob:')) URL.revokeObjectURL(t.art);
    });
  }, []);

  const loadTrack = useCallback((targetIdx: number, autoplay = true) => {
    const q = queueRef.current;
    const t = q[targetIdx];
    const audio = audioRef.current;
    if (!t || !audio) return;
    setIdx(targetIdx);
    idxRef.current = targetIdx;
    audio.src = t.url;
    setCurrentTime(0);
    setDuration(0);
    if ('mediaSession' in navigator) {
      try {
        navigator.mediaSession.metadata = new MediaMetadata({
          title: t.title,
          artist: t.artist || 'AutoDash Плеер',
          album: t.album || '',
          artwork: t.art ? [{ src: t.art, sizes: '512x512' }] : [],
        });
      } catch {
        // ignore
      }
    }
    if (autoplay) {
      if (interceptEnabled && isAndroidApk()) {
        const curExt = getExternalMediaState();
        if (curExt?.playing) controlExternalMedia('pause');
      }
      ensureAnalyser();
      audio.play().catch(() => {});
    }
  }, [ensureAnalyser, interceptEnabled]);

  const step = useCallback(
    (delta: number) => {
      const q = queueRef.current;
      if (!q.length) return;
      if (repeatRef.current === 'one' && delta > 0) {
        const audio = audioRef.current;
        if (audio) {
          audio.currentTime = 0;
          audio.play().catch(() => {});
        }
        return;
      }
      if (shuffleRef.current && q.length > 1) {
        let nextIdx = idxRef.current;
        while (nextIdx === idxRef.current) nextIdx = Math.floor(Math.random() * q.length);
        loadTrack(nextIdx, true);
        return;
      }
      const next = (idxRef.current + delta + q.length) % q.length;
      loadTrack(next, true);
    },
    [loadTrack]
  );

  useEffect(() => {
    const audio = new Audio();
    audio.preload = 'metadata';
    audioRef.current = audio;

    const onPlay = () => {
      setPlaying(true);
      if ('mediaSession' in navigator) navigator.mediaSession.playbackState = 'playing';
    };
    const onPause = () => {
      setPlaying(false);
      if ('mediaSession' in navigator) navigator.mediaSession.playbackState = 'paused';
    };
    const onMeta = () => {
      setDuration(Number.isFinite(audio.duration) ? audio.duration : 0);
    };
    const onTime = () => {
      setCurrentTime(audio.currentTime || 0);
      if ('mediaSession' in navigator && audio.duration && Number.isFinite(audio.duration)) {
        try {
          navigator.mediaSession.setPositionState({
            duration: audio.duration,
            playbackRate: audio.playbackRate,
            position: Math.min(audio.currentTime, audio.duration),
          });
        } catch {
          // ignore
        }
      }
    };
    const onEnded = () => step(1);

    audio.addEventListener('play', onPlay);
    audio.addEventListener('pause', onPause);
    audio.addEventListener('loadedmetadata', onMeta);
    audio.addEventListener('timeupdate', onTime);
    audio.addEventListener('ended', onEnded);

    if ('mediaSession' in navigator) {
      const bind = (action: MediaSessionAction, fn: MediaSessionActionHandler) => {
        try {
          navigator.mediaSession.setActionHandler(action, fn);
        } catch {
          // ignore
        }
      };
      bind('play', () => audio.play());
      bind('pause', () => audio.pause());
      bind('previoustrack', () => step(-1));
      bind('nexttrack', () => step(1));
      bind('seekto', (d) => {
        if (d.seekTime != null) audio.currentTime = d.seekTime;
      });
    }

    return () => {
      audio.pause();
      audio.src = '';
      audio.removeEventListener('play', onPlay);
      audio.removeEventListener('pause', onPause);
      audio.removeEventListener('loadedmetadata', onMeta);
      audio.removeEventListener('timeupdate', onTime);
      audio.removeEventListener('ended', onEnded);
      revokeTracks(queueRef.current);
      if (audioCtxRef.current && audioCtxRef.current.state !== 'closed') {
        audioCtxRef.current.close().catch(() => {});
        audioCtxRef.current = null;
        analyserRef.current = null;
        sourceConnectedRef.current = false;
      }
    };
  }, [revokeTracks, step]);

  useEffect(() => {
    const audio = audioRef.current;
    const effectiveVol = muted ? 0 : volume;
    if (audio) {
      audio.muted = muted;
      audio.volume = Math.min(1, Math.max(0, effectiveVol / 100));
    }
    syncAndroidVolume(effectiveVol);
    try {
      localStorage.setItem(VOLUME_STORAGE_KEY, JSON.stringify({ volume, muted }));
    } catch {
      // ignore
    }
  }, [volume, muted]);

  const setVolume = useCallback((pct: number) => {
    const clamped = Math.min(100, Math.max(0, Math.round(pct)));
    setVolState({ volume: clamped, muted: clamped === 0 });
  }, []);

  const toggleMute = useCallback(() => {
    setVolState((prev) => {
      if (prev.muted || prev.volume === 0) {
        return { volume: prev.volume > 0 ? prev.volume : 60, muted: false };
      }
      return { ...prev, muted: true };
    });
  }, []);

  const pickFiles = useCallback(
    (append = false) => {
      const inp = document.createElement('input');
      inp.type = 'file';
      inp.accept = 'audio/*';
      inp.multiple = true;
      inp.onchange = async () => {
        if (!inp.files || !inp.files.length) return;
        const parsed = await Promise.all([...inp.files].map(parseAudioFile));
        if (!append) {
          revokeTracks(queueRef.current);
          queueRef.current = parsed;
          setQueue(parsed);
          loadTrack(0, true);
        } else {
          const wasEmpty = queueRef.current.length === 0;
          const nextQ = [...queueRef.current, ...parsed];
          queueRef.current = nextQ;
          setQueue(nextQ);
          if (wasEmpty) loadTrack(0, true);
        }
      };
      inp.click();
    },
    [loadTrack, revokeTracks]
  );

  const localCurrentTrack = idx >= 0 && idx < queue.length ? queue[idx] : null;

  const useExternal = Boolean(
    interceptEnabled &&
      !playing &&
      extMedia &&
      (extMedia.hasSession || (extMedia.isMusicActive && !localCurrentTrack))
  );

  const externalTrack: AudioTrack | null = useMemo(() => {
    if (!useExternal || !extMedia) return null;
    if (extMedia.hasSession) {
      return {
        id: `ext:${extMedia.packageName || 'sys'}:${extMedia.title || extMedia.appLabel || 'media'}`,
        title: extMedia.title || extMedia.appLabel || 'Внешний плеер',
        artist: extMedia.artist || extMedia.appLabel || 'Музыка / Радио',
        album: extMedia.album || '',
        url: '',
        art: extMedia.art,
        duration: extMedia.durationSec,
        isExternal: true,
        sourceApp: extMedia.appLabel || extMedia.packageName || 'Android',
        sourcePackage: extMedia.packageName,
      };
    }
    return {
      id: 'ext:active-audio',
      title: 'Системное аудио / Радио',
      artist: 'Выдайте доступ к уведомлениям для названий',
      album: '',
      url: '',
      isExternal: true,
      sourceApp: 'Android Audio',
    };
  }, [useExternal, extMedia]);

  const effectiveTrack = useExternal ? externalTrack : localCurrentTrack;
  const effectivePlaying = useExternal ? Boolean(extMedia?.playing) : playing;
  const effectiveTime = useExternal ? extMedia?.positionSec || 0 : currentTime;
  const effectiveDuration = useExternal ? extMedia?.durationSec || 0 : duration;
  const effectiveProgressPct =
    effectiveDuration > 0 ? Math.min(100, (effectiveTime / effectiveDuration) * 100) : 0;

  const toggle = useCallback(() => {
    if (useExternal) {
      const ok = controlExternalMedia('toggle');
      setTimeout(refreshExternalMedia, 140);
      return ok;
    }
    const audio = audioRef.current;
    if (!audio || !queueRef.current.length) {
      if (interceptEnabled && isAndroidApk() && extMedia?.isMusicActive) {
        const ok = controlExternalMedia('toggle');
        setTimeout(refreshExternalMedia, 140);
        return ok;
      }
      pickFiles(false);
      return false;
    }
    if (audio.paused) {
      if (interceptEnabled && isAndroidApk() && extMedia?.playing) {
        controlExternalMedia('pause');
      }
      ensureAnalyser();
      audio.play().catch(() => {});
    } else {
      audio.pause();
    }
    return true;
  }, [ensureAnalyser, extMedia?.isMusicActive, extMedia?.playing, interceptEnabled, pickFiles, refreshExternalMedia, useExternal]);

  const prev = useCallback(() => {
    if (useExternal) {
      controlExternalMedia('prev');
      setTimeout(refreshExternalMedia, 180);
      return;
    }
    step(-1);
  }, [refreshExternalMedia, step, useExternal]);

  const next = useCallback(() => {
    if (useExternal) {
      controlExternalMedia('next');
      setTimeout(refreshExternalMedia, 180);
      return;
    }
    step(1);
  }, [refreshExternalMedia, step, useExternal]);

  const seekToRatio = useCallback(
    (ratio: number) => {
      const r = Math.max(0, Math.min(1, ratio));
      if (useExternal) {
        if (effectiveDuration > 0) {
          seekExternalMedia(r * effectiveDuration);
          setTimeout(refreshExternalMedia, 140);
        }
        return;
      }
      const audio = audioRef.current;
      if (!audio || !audio.duration || !Number.isFinite(audio.duration)) return;
      audio.currentTime = r * audio.duration;
      setCurrentTime(audio.currentTime);
    },
    [effectiveDuration, refreshExternalMedia, useExternal]
  );

  const removeTrack = useCallback(
    (trackId: string) => {
      const q = queueRef.current;
      const rIdx = q.findIndex((t) => t.id === trackId);
      if (rIdx < 0) return;
      const removed = q[rIdx];
      revokeTracks([removed]);
      const next = q.filter((t) => t.id !== trackId);
      queueRef.current = next;
      setQueue(next);
      if (!next.length) {
        if (audioRef.current) {
          audioRef.current.pause();
          audioRef.current.src = '';
        }
        setIdx(-1);
        setCurrentTime(0);
        setDuration(0);
      } else if (rIdx === idxRef.current) {
        loadTrack(Math.min(rIdx, next.length - 1), playing);
      } else if (rIdx < idxRef.current) {
        setIdx(idxRef.current - 1);
      }
    },
    [loadTrack, playing, revokeTracks]
  );

  const getFrequencyData = useCallback((out: Uint8Array<ArrayBuffer>): boolean => {
    const analyser = analyserRef.current;
    if (!analyser || audioCtxRef.current?.state !== 'running') return false;
    try {
      analyser.getByteFrequencyData(out);
      return true;
    } catch {
      return false;
    }
  }, []);

  return {
    queue,
    idx,
    currentTrack: effectiveTrack,
    playing: effectivePlaying,
    currentTime: effectiveTime,
    duration: effectiveDuration,
    progressPct: effectiveProgressPct,
    shuffle,
    repeat,
    volume,
    muted,
    isExternal: useExternal,
    externalState: extMedia,
    hasMediaPermission: extMedia ? extMedia.hasPermission : false,
    setVolume,
    toggleMute,
    setShuffle,
    cycleRepeat: () => setRepeat((r) => (r === 'all' ? 'one' : r === 'one' ? 'none' : 'all')),
    pickFiles,
    toggle,
    prev,
    next,
    playIndex: (i: number) => loadTrack(i, true),
    seekToRatio,
    removeTrack,
    openSourceApp: openExternalMediaApp,
    grantMediaAccess: openExternalMediaListenerSettings,
    refreshExternalMedia,
    getFrequencyData,
  };
}
