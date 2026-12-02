import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  CloudSun,
  Compass,
  Gauge,
  LayoutGrid,
  Map as MapIcon,
  Music,
  Phone,
  PinOff,
  Plus,
  Route,
  Settings,
  Sliders,
  Smartphone,
} from 'lucide-react';
import type { AndroidAppInfo } from '../services/androidBridge';
import type { AppId, BuiltinAppId, MapSettingsConfig, MusicSettingsConfig } from '../types/launcher';
import { getQuickMapOption } from '../utils/externalMaps';
import { getQuickMusicLabel } from '../utils/externalMusic';
import { APP_CATALOG, isBuiltinAppId } from '../utils/storage';

interface AppDockProps {
  dock: (AppId | null)[];
  activeApp: AppId | 'home';
  drivingOn: boolean;
  vertical?: boolean;
  androidApps?: AndroidAppInfo[];
  androidAppCache?: Record<string, { label: string; icon?: string }>;
  mapSettings?: MapSettingsConfig;
  musicSettings?: MusicSettingsConfig;
  onSettingsClick: () => void;
  onRunApp: (id: AppId, androidMeta?: AndroidAppInfo) => void;
  onReplaceSlot: (slot: number, id: AppId, androidMeta?: AndroidAppInfo) => void;
  onUnpinSlot: (slot: number) => void;
  onConfigureQuickLaunch?: (id: 'map' | 'media') => void;
}

export function renderAppIcon(id: AppId, className = 'w-7 h-7 lg:w-8 lg:h-8', customIcon?: string) {
  if (id.startsWith('pkg:')) {
    if (customIcon) {
      return <img src={customIcon} alt="" className={`${className} object-contain rounded-lg`} />;
    }
    return <Smartphone className={className} />;
  }
  switch (id as BuiltinAppId) {
    case 'map':
      return <MapIcon className={className} />;
    case 'apps':
      return <LayoutGrid className={className} />;
    case 'phone':
      return <Phone className={className} />;
    case 'tel':
      return <Gauge className={className} />;
    case 'trip':
      return <Route className={className} />;
    case 'roadtrip':
      return <Compass className={className} />;
    case 'media':
      return <Music className={className} />;
    case 'wx':
      return <CloudSun className={className} />;
    case 'set':
      return <Settings className={className} />;
    default:
      return <Compass className={className} />;
  }
}

export const AppDock: React.FC<AppDockProps> = ({
  dock,
  activeApp,
  drivingOn,
  vertical = false,
  androidApps = [],
  androidAppCache = {},
  mapSettings,
  musicSettings,
  onSettingsClick,
  onRunApp,
  onReplaceSlot,
  onUnpinSlot,
  onConfigureQuickLaunch,
}) => {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const [quickMenu, setQuickMenu] = useState<{
    slot: number;
    appId: AppId;
    left: number;
    top?: number;
    bottom?: number;
  } | null>(null);
  const [pickerSlot, setPickerSlot] = useState<number | null>(null);
  const lpTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lpFired = useRef(false);
  const lpOrigin = useRef<{ x: number; y: number } | null>(null);

  const resolveAppMeta = (id: AppId): { n: string; d: string; ok?: boolean; icon?: string } => {
    if (isBuiltinAppId(id)) {
      const base = APP_CATALOG[id];
      if (id === 'map' && mapSettings) {
        return { ...base, n: `Карты · ${getQuickMapOption(mapSettings.quickMapApp).label}` };
      }
      if (id === 'media') {
        return { ...base, n: `Музыка · ${getQuickMusicLabel(musicSettings)}` };
      }
      return base;
    }
    const pkg = id.slice(4);
    const live = androidApps.find((a) => a.packageName === pkg);
    const cached = androidAppCache[pkg];
    return {
      n: live?.label || cached?.label || pkg,
      d: pkg,
      ok: true,
      icon: live?.icon || cached?.icon,
    };
  };

  const openMenuForButton = (btn: HTMLElement, slot: number, appId: AppId) => {
    const r = btn.getBoundingClientRect();
    const w = 240;
    if (vertical) {
      const left = Math.max(8, Math.min(window.innerWidth - w - 8, r.right + 10));
      const top = Math.max(8, Math.min(window.innerHeight - 210, r.top));
      setQuickMenu({ slot, appId, left, top });
      return;
    }
    const left = Math.max(8, Math.min(window.innerWidth - w - 8, r.left + r.width / 2 - w / 2));
    const bottom = window.innerHeight - r.top + 10;
    setQuickMenu({ slot, appId, left, bottom });
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setQuickMenu(null);
        setPickerSlot(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const availableBuiltinForPicker: BuiltinAppId[] =
    pickerSlot !== null
      ? (Object.keys(APP_CATALOG) as BuiltinAppId[]).filter((k) => k !== 'set' && (k === dock[pickerSlot] || !dock.includes(k)))
      : [];

  const availableAndroidForPicker: AndroidAppInfo[] =
    pickerSlot !== null
      ? androidApps.filter((a) => {
          const ref: AppId = `pkg:${a.packageName}`;
          return ref === dock[pickerSlot] || !dock.includes(ref);
        })
      : [];

  const settingsButton = (
    <button
      onClick={() => {
        if (drivingOn) return;
        onSettingsClick();
      }}
      aria-label="Настройки"
      title="Настройки"
      className={`${
        vertical ? 'flex-[0_0_calc(100%/7)] min-h-[46px] w-full' : 'flex-[0_0_calc(100%/7)] h-14 lg:h-16'
      } grid place-items-center rounded-xl transition-all active:scale-95 ${
        activeApp === 'set' ? 'text-[var(--blue)]' : 'text-[var(--nv)] hover:text-[var(--text)] hover:bg-[var(--panel2)]/50'
      }`}
    >
      <Settings className={vertical ? 'w-6 h-6 lg:w-7 lg:h-7' : 'w-6 h-6 sm:w-7 sm:h-7 lg:w-8 lg:h-8'} />
    </button>
  );

  return (
    <>
      <nav
        className={`cockpit-dock order-last panel-surface anim-slide-up anim-delay-2 select-none ${
          vertical
            ? 'flex flex-col items-center px-1.5 py-2 w-[70px] lg:w-[76px] h-full min-h-0'
            : 'flex items-center px-2 py-1.5 min-h-[74px] lg:min-h-[78px]'
        }`}
        aria-label="Приложения"
      >
        {!vertical && (
          <>
            {settingsButton}
            <div aria-hidden="true" className="w-px h-8 bg-[var(--psep)]/75 mx-1 shrink-0 rounded-full" />
          </>
        )}

        <div
          ref={scrollRef}
          onWheel={(e) => {
            if (!vertical && e.deltaY && !e.deltaX && scrollRef.current) {
              scrollRef.current.scrollLeft += e.deltaY;
            }
          }}
          className={
            vertical
              ? 'flex-1 min-h-0 w-full flex flex-col overflow-y-auto no-scrollbar snap-y'
              : 'flex-1 min-w-0 flex overflow-x-auto no-scrollbar snap-x'
          }
        >
          {dock.map((appId, slot) => {
            if (!appId) {
              return (
                <button
                  key={`add-${slot}`}
                  onClick={() => setPickerSlot(slot)}
                  aria-label="Добавить программу"
                  className={`${
                    vertical ? 'flex-[0_0_calc(100%/6)] min-h-[46px] w-full' : 'flex-[0_0_calc(100%/6)] h-14 lg:h-16'
                  } snap-start grid place-items-center rounded-xl text-[var(--muted)] hover:text-[var(--text)] transition-colors`}
                >
                  <span className="p-1.5 rounded-full border-2 border-dashed border-[var(--dim)]">
                    <Plus className="w-5 h-5" />
                  </span>
                </button>
              );
            }
            const info = resolveAppMeta(appId);
            const isActive = activeApp === appId;
            return (
              <button
                key={`${appId}-${slot}`}
                aria-label={info.n}
                title={`${info.n} (удерживайте для настройки)`}
                onPointerDown={(e) => {
                  if (e.button > 0) return;
                  lpFired.current = false;
                  lpOrigin.current = { x: e.clientX, y: e.clientY };
                  const target = e.currentTarget;
                  lpTimer.current = setTimeout(() => {
                    lpFired.current = true;
                    if (navigator.vibrate) navigator.vibrate(15);
                    openMenuForButton(target, slot, appId);
                  }, 520);
                }}
                onPointerMove={(e) => {
                  if (!lpOrigin.current || !lpTimer.current) return;
                  if (Math.hypot(e.clientX - lpOrigin.current.x, e.clientY - lpOrigin.current.y) > 10) {
                    clearTimeout(lpTimer.current);
                    lpTimer.current = null;
                    lpOrigin.current = null;
                  }
                }}
                onPointerUp={() => {
                  lpOrigin.current = null;
                  if (lpTimer.current) clearTimeout(lpTimer.current);
                }}
                onPointerCancel={() => {
                  lpOrigin.current = null;
                  if (lpTimer.current) clearTimeout(lpTimer.current);
                }}
                onContextMenu={(e) => {
                  e.preventDefault();
                  lpOrigin.current = null;
                  if (lpTimer.current) clearTimeout(lpTimer.current);
                  lpFired.current = true;
                  openMenuForButton(e.currentTarget, slot, appId);
                }}
                onClick={() => {
                  if (lpFired.current) {
                    lpFired.current = false;
                    return;
                  }
                  if (drivingOn && !info.ok) return;
                  onRunApp(appId);
                }}
                className={`${
                  vertical ? 'flex-[0_0_calc(100%/6)] min-h-[46px] w-full' : 'flex-[0_0_calc(100%/6)] h-14 lg:h-16'
                } snap-start grid place-items-center rounded-xl transition-all active:scale-95 ${
                  isActive ? 'text-[var(--blue)]' : 'text-[var(--nv)] hover:text-[var(--text)] hover:bg-[var(--panel2)]/50'
                }`}
              >
                {renderAppIcon(
                  appId,
                  vertical ? 'w-6 h-6 lg:w-7 lg:h-7' : 'w-6 h-6 sm:w-7 sm:h-7 lg:w-8 lg:h-8',
                  info.icon
                )}
              </button>
            );
          })}
        </div>

        {vertical && (
          <>
            <div aria-hidden="true" className="w-7 h-px bg-[var(--psep)]/75 my-1 shrink-0 rounded-full" />
            {settingsButton}
          </>
        )}
      </nav>

      {/* Long-press / Context menu */}
      {quickMenu && (
        <>
          <div className="fixed inset-0 z-40" onClick={() => setQuickMenu(null)} />
          <div
            role="menu"
            style={
              quickMenu.top !== undefined
                ? { left: quickMenu.left, top: quickMenu.top }
                : { left: quickMenu.left, bottom: quickMenu.bottom }
            }
            className="anim-popover fixed z-50 w-60 p-1.5 rounded-2xl bg-[var(--panel)] border border-[var(--bd)] shadow-2xl flex flex-col"
          >
            <div className="px-3.5 py-2 text-xs text-[var(--muted)] truncate">{resolveAppMeta(quickMenu.appId).n}</div>
            {onConfigureQuickLaunch && (quickMenu.appId === 'media' || quickMenu.appId === 'map') && (
              <button
                role="menuitem"
                onClick={() => {
                  const target = quickMenu.appId as 'map' | 'media';
                  setQuickMenu(null);
                  onConfigureQuickLaunch(target);
                }}
                className="flex items-center gap-3 px-3.5 py-3 rounded-xl text-sm hover:bg-[var(--panel2)] text-left"
              >
                {quickMenu.appId === 'media' ? (
                  <Music className="w-4 h-4 text-[var(--blue)]" />
                ) : (
                  <MapIcon className="w-4 h-4 text-[var(--blue)]" />
                )}
                {quickMenu.appId === 'media' ? 'Какой плеер открывать' : 'Какую карту открывать'}
              </button>
            )}
            <button
              role="menuitem"
              onClick={() => {
                const s = quickMenu.slot;
                setQuickMenu(null);
                setPickerSlot(s);
              }}
              className="flex items-center gap-3 px-3.5 py-3 rounded-xl text-sm hover:bg-[var(--panel2)] text-left"
            >
              <Sliders className="w-4 h-4 text-[var(--muted)]" />
              Сменить приложение
            </button>
            <button
              role="menuitem"
              onClick={() => {
                const s = quickMenu.slot;
                setQuickMenu(null);
                onUnpinSlot(s);
              }}
              className="flex items-center gap-3 px-3.5 py-3 rounded-xl text-sm hover:bg-[var(--panel2)] text-left"
            >
              <PinOff className="w-4 h-4 text-[var(--muted)]" />
              Открепить
            </button>
          </div>
        </>
      )}

      {/* App Picker Dialog */}
      {pickerSlot !== null && (
        <div
          className="anim-backdrop fixed inset-0 z-50 bg-black/60 grid place-items-center p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setPickerSlot(null);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Выбор программы"
            className="anim-modal w-full max-w-md max-h-full overflow-y-auto p-5 rounded-3xl bg-[var(--panel)] border border-[var(--bd)] shadow-2xl flex flex-col gap-2"
          >
            <h4 className="text-lg font-semibold mb-1">
              {dock[pickerSlot] ? 'Сменить приложение' : 'Добавить программу'}
            </h4>
            {availableBuiltinForPicker.length === 0 && availableAndroidForPicker.length === 0 ? (
              <p className="text-sm text-[var(--muted)] py-4 text-center">Все приложения уже закреплены в доке.</p>
            ) : (
              <>
                {availableBuiltinForPicker.map((k) => {
                  const cur = dock[pickerSlot] === k;
                  return (
                    <button
                      key={k}
                      onClick={() => {
                        const s = pickerSlot;
                        setPickerSlot(null);
                        onReplaceSlot(s, k);
                      }}
                      className={`flex items-center gap-3.5 p-3 rounded-2xl bg-[var(--panel2)] text-left hover:opacity-90 ${
                        cur ? 'ring-2 ring-[var(--blue)]' : ''
                      }`}
                    >
                      <span className="text-[var(--blue)]">{renderAppIcon(k, 'w-6 h-6')}</span>
                      <div className="flex-1 min-w-0">
                        <b className="block text-sm font-semibold">{APP_CATALOG[k].n}</b>
                        <small className="block text-xs text-[var(--muted)] truncate">{APP_CATALOG[k].d}</small>
                      </div>
                      {cur && <Check className="w-5 h-5 text-[var(--blue)]" />}
                    </button>
                  );
                })}
                {availableAndroidForPicker.length > 0 && (
                  <>
                    <div className="text-xs uppercase tracking-wider text-[var(--muted)] pt-2 pb-0.5">
                      Приложения Android
                    </div>
                    {availableAndroidForPicker.map((app) => {
                      const ref: AppId = `pkg:${app.packageName}`;
                      const cur = dock[pickerSlot] === ref;
                      return (
                        <button
                          key={ref}
                          onClick={() => {
                            const s = pickerSlot;
                            setPickerSlot(null);
                            onReplaceSlot(s, ref, app);
                          }}
                          className={`flex items-center gap-3.5 p-3 rounded-2xl bg-[var(--panel2)] text-left hover:opacity-90 ${
                            cur ? 'ring-2 ring-[var(--blue)]' : ''
                          }`}
                        >
                          {renderAppIcon(ref, 'w-7 h-7', app.icon)}
                          <div className="flex-1 min-w-0">
                            <b className="block text-sm font-semibold truncate">{app.label}</b>
                            <small className="block text-xs text-[var(--muted)] truncate font-mono">
                              {app.packageName}
                            </small>
                          </div>
                          {cur && <Check className="w-5 h-5 text-[var(--blue)]" />}
                        </button>
                      );
                    })}
                  </>
                )}
              </>
            )}
            <button
              onClick={() => setPickerSlot(null)}
              className="mt-2 py-3 rounded-xl bg-[var(--field)] border border-[var(--bd)] text-sm font-medium"
            >
              Отмена
            </button>
          </div>
        </div>
      )}
    </>
  );
};
