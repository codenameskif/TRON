import { isAndroidApk, launchAndroidApp } from '../services/androidBridge';
import type { MusicSettingsConfig, QuickMusicAppTarget } from '../types/launcher';

export interface QuickMusicAppOption {
  id: QuickMusicAppTarget;
  label: string;
  shortLabel: string;
  hint: string;
  androidPackage?: string;
  url?: string;
}

export const QUICK_MUSIC_APPS: QuickMusicAppOption[] = [
  {
    id: 'builtin',
    label: 'Встроенный плеер',
    shortLabel: 'Встроенный',
    hint: 'Воспроизведение локальных аудиофайлов в лаунчере',
  },
  {
    id: 'yandex',
    label: 'Яндекс Музыка',
    shortLabel: 'Яндекс Музыка',
    hint: 'Приложение Android или веб-плеер',
    androidPackage: 'ru.yandex.music',
    url: 'https://music.yandex.ru/',
  },
  {
    id: 'spotify',
    label: 'Spotify',
    shortLabel: 'Spotify',
    hint: 'Приложение Android или веб-плеер',
    androidPackage: 'com.spotify.music',
    url: 'https://open.spotify.com/',
  },
  {
    id: 'youtube_music',
    label: 'YouTube Music',
    shortLabel: 'YT Music',
    hint: 'Приложение Android или веб-плеер',
    androidPackage: 'com.google.android.apps.youtube.music',
    url: 'https://music.youtube.com/',
  },
  {
    id: 'vk_music',
    label: 'VK Музыка',
    shortLabel: 'VK Музыка',
    hint: 'Приложение Android или веб-плеер',
    androidPackage: 'com.vkontakte.android',
    url: 'https://vk.com/audio',
  },
  {
    id: 'apple_music',
    label: 'Apple Music',
    shortLabel: 'Apple Music',
    hint: 'Приложение Android или веб-плеер',
    androidPackage: 'com.apple.android.music',
    url: 'https://music.apple.com/',
  },
  {
    id: 'custom',
    label: 'Своё приложение',
    shortLabel: 'Своё (APK)',
    hint: 'Любой установленный Android-плеер или радио',
  },
];

export function getQuickMusicOption(id?: QuickMusicAppTarget): QuickMusicAppOption {
  return QUICK_MUSIC_APPS.find((x) => x.id === id) || QUICK_MUSIC_APPS[0];
}

export function getQuickMusicLabel(musicSettings?: MusicSettingsConfig): string {
  const target = musicSettings?.quickMusicApp || 'builtin';
  if (target === 'custom') {
    return musicSettings?.customLabel?.trim() || musicSettings?.customPackageName?.trim() || 'Своё приложение';
  }
  return getQuickMusicOption(target).label;
}

function triggerExternalLink(url: string): void {
  const a = document.createElement('a');
  a.href = url;
  a.target = '_blank';
  a.rel = 'noopener noreferrer';
  a.click();
}

export interface LaunchQuickMusicResult {
  handled: boolean;
  useBuiltin?: boolean;
  needSetup?: boolean;
  ok: boolean;
  label: string;
  message?: string;
}

export function launchQuickMusicApp(musicSettings?: MusicSettingsConfig): LaunchQuickMusicResult {
  const target = musicSettings?.quickMusicApp || 'builtin';
  const opt = getQuickMusicOption(target);

  if (target === 'builtin') {
    return {
      handled: false,
      useBuiltin: true,
      ok: true,
      label: opt.shortLabel,
    };
  }

  if (target === 'custom') {
    const pkg = musicSettings?.customPackageName?.trim();
    const label = musicSettings?.customLabel?.trim() || pkg || 'Своё приложение';
    if (!pkg) {
      return {
        handled: true,
        needSetup: true,
        ok: false,
        label,
        message: 'Выберите приложение для кнопки «Музыка» в настройках',
      };
    }
    if (isAndroidApk() && launchAndroidApp(pkg)) {
      return {
        handled: true,
        ok: true,
        label,
        message: `Запуск: ${label}`,
      };
    }
    return {
      handled: true,
      ok: false,
      label,
      message: isAndroidApk()
        ? `Не удалось запустить ${label} (${pkg})`
        : 'Запуск выбранного APK доступен в Android-оболочке',
    };
  }

  if (isAndroidApk() && opt.androidPackage && launchAndroidApp(opt.androidPackage)) {
    return {
      handled: true,
      ok: true,
      label: opt.shortLabel,
      message: `Запуск: ${opt.label}`,
    };
  }

  if (opt.url) {
    triggerExternalLink(opt.url);
    return {
      handled: true,
      ok: true,
      label: opt.shortLabel,
      message: `Открыто: ${opt.label}`,
    };
  }

  return {
    handled: false,
    useBuiltin: true,
    ok: true,
    label: opt.shortLabel,
  };
}
