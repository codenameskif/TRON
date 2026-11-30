import React from 'react';
import {
  LayoutGrid,
  Pin,
  PinOff,
  RefreshCw,
  Smartphone,
  X,
} from 'lucide-react';
import {
  type AndroidAppInfo,
  isAndroidApk,
  launchAndroidApp,
  openAndroidHomeChooser,
} from '../services/androidBridge';
import type { AppId, BuiltinAppId } from '../types/launcher';
import { APP_CATALOG } from '../utils/storage';
import { renderAppIcon } from './AppDock';

interface AppsDrawerModalProps {
  open: boolean;
  dock: (AppId | null)[];
  androidApps: AndroidAppInfo[];
  onClose: () => void;
  onRunBuiltin: (id: BuiltinAppId) => void;
  onTogglePinApp: (id: AppId, androidMeta?: AndroidAppInfo) => void;
  onOpenApkSettings: () => void;
  onRefreshApps?: () => void;
  onToast: (msg: string, opts?: { sev?: 'bad' | 'warn' | 'ok' | 'info' }) => void;
}

const BUILTIN_IDS: BuiltinAppId[] = ['map', 'tel', 'trip', 'roadtrip', 'media', 'wx', 'phone', 'set'];

export const AppsDrawerModal: React.FC<AppsDrawerModalProps> = ({
  open,
  dock,
  androidApps,
  onClose,
  onRunBuiltin,
  onTogglePinApp,
  onOpenApkSettings,
  onRefreshApps,
  onToast,
}) => {
  const apkActive = isAndroidApk();

  if (!open) return null;

  return (
    <div
      className="anim-backdrop fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-2 md:p-5"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Все приложения"
        className="anim-modal w-full max-w-5xl h-[92dvh] max-h-full rounded-3xl bg-[var(--panel)] border border-[var(--bd)] shadow-2xl flex flex-col overflow-hidden"
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-[var(--bd)] shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <LayoutGrid className="w-6 h-6 text-[var(--blue)] shrink-0" />
            <div className="min-w-0">
              <h3 className="text-lg font-semibold truncate">Все приложения</h3>
              <span className="text-xs text-[var(--muted)] truncate block">
                Модули AutoDash{apkActive ? ` и приложения Android (${androidApps.length})` : ''}
              </span>
            </div>
          </div>

          <button
            onClick={onClose}
            aria-label="Закрыть приложения"
            className="grid place-items-center w-10 h-10 rounded-xl bg-[var(--panel2)] hover:opacity-80 shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 min-h-0 overflow-y-auto scroll-smooth p-4 md:p-6">
          <div className="space-y-6 pb-4">
            {/* Built-in Launcher Modules */}
            <section className="space-y-3">
              <h4 className="text-xs uppercase tracking-wider text-[var(--muted)] font-semibold">
                Модули AutoDash
              </h4>
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
                {BUILTIN_IDS.map((id) => {
                  const info = APP_CATALOG[id];
                  const pinned = dock.includes(id);
                  return (
                    <div
                      key={id}
                      className="group relative p-3.5 rounded-2xl bg-[var(--panel2)] border border-[var(--bd)] hover:border-[var(--blue)]/70 transition-colors flex items-center gap-3"
                    >
                      <button
                        onClick={() => {
                          onClose();
                          onRunBuiltin(id);
                        }}
                        className="flex items-center gap-3 flex-1 min-w-0 text-left"
                      >
                        <span className="w-11 h-11 rounded-xl bg-[var(--panel)] border border-[var(--bd)] grid place-items-center text-[var(--blue)] shrink-0">
                          {renderAppIcon(id, 'w-6 h-6')}
                        </span>
                        <div className="min-w-0 flex-1">
                          <b className="block text-sm font-semibold truncate">{info.n}</b>
                          <span className="block text-[0.6875rem] text-[var(--muted)] truncate">{info.d}</span>
                        </div>
                      </button>
                      {id !== 'set' && (
                        <button
                          onClick={() => onTogglePinApp(id)}
                          title={pinned ? 'Убрать из дока' : 'Закрепить в доке'}
                          aria-label={pinned ? 'Убрать из дока' : 'Закрепить в доке'}
                          className={`grid place-items-center min-w-[40px] min-h-[40px] rounded-xl shrink-0 transition-colors ${
                            pinned
                              ? 'bg-[var(--blue)] text-[var(--onb)] shadow-sm'
                              : 'text-[var(--muted)] hover:bg-[var(--panel)] hover:text-[var(--text)]'
                          }`}
                        >
                          {pinned ? <PinOff className="w-4 h-4" /> : <Pin className="w-4 h-4" />}
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>

            {/* Installed Android Apps */}
            <section className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="text-xs uppercase tracking-wider text-[var(--muted)] font-semibold">
                  Установленные приложения Android {apkActive ? `(${androidApps.length})` : ''}
                </h4>
                {apkActive && (
                  <div className="flex items-center gap-3">
                    {onRefreshApps && (
                      <button
                        type="button"
                        onClick={() => {
                          onRefreshApps();
                          onToast('Список приложений обновлён', { sev: 'info' });
                        }}
                        className="flex items-center gap-1 text-xs text-[var(--muted)] hover:text-[var(--text)] font-medium"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        Обновить
                      </button>
                    )}
                    <button
                      onClick={() => openAndroidHomeChooser()}
                      className="text-xs text-[var(--blue)] hover:underline font-medium"
                    >
                      Сделать лаунчером по умолчанию
                    </button>
                  </div>
                )}
              </div>

              {!apkActive ? (
                <div className="p-5 rounded-2xl bg-[var(--panel2)] border border-[var(--bd)] flex flex-wrap items-center justify-between gap-4">
                  <div className="flex items-start gap-3 min-w-0">
                    <Smartphone className="w-6 h-6 text-[var(--blue)] shrink-0 mt-0.5" />
                    <div>
                      <div className="text-sm font-semibold">Ожидание Android APK-оболочки</div>
                      <div className="text-xs text-[var(--muted)] mt-1 max-w-2xl leading-relaxed">
                        При запуске внутри собранного Android APK здесь автоматически появятся все установленные на магнитоле программы (навигаторы, музыка, радио, диагностика) с возможностью запуска и закрепления в нижнем доке.
                      </div>
                    </div>
                  </div>
                  <button
                    onClick={() => {
                      onClose();
                      onOpenApkSettings();
                    }}
                    className="px-4 py-2.5 rounded-xl bg-[var(--blue)] text-[var(--onb)] text-xs md:text-sm font-medium shrink-0"
                  >
                    Инструкция по сборке APK
                  </button>
                </div>
              ) : androidApps.length === 0 ? (
                <div className="p-5 rounded-2xl bg-[var(--panel2)] border border-[var(--bd)] text-sm text-[var(--muted)] text-center">
                  Приложения не найдены. Убедитесь, что в AndroidManifest.xml добавлено разрешение QUERY_ALL_PACKAGES.
                </div>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
                  {androidApps.map((app) => {
                    const dockId: AppId = `pkg:${app.packageName}`;
                    const pinned = dock.includes(dockId);
                    return (
                      <div
                        key={app.packageName}
                        className="p-3.5 rounded-2xl bg-[var(--panel2)] border border-[var(--bd)] hover:border-[var(--blue)]/70 transition-colors flex items-center gap-3"
                      >
                        <button
                          onClick={() => {
                            const ok = launchAndroidApp(app.packageName);
                            if (!ok) onToast(`Не удалось запустить ${app.label}`, { sev: 'warn' });
                          }}
                          className="flex items-center gap-3 flex-1 min-w-0 text-left"
                        >
                          <span className="w-11 h-11 rounded-xl bg-[var(--panel)] border border-[var(--bd)] grid place-items-center overflow-hidden shrink-0">
                            {app.icon ? (
                              <img src={app.icon} alt="" className="w-9 h-9 object-contain" />
                            ) : (
                              <Smartphone className="w-6 h-6 text-[var(--blue)]" />
                            )}
                          </span>
                          <div className="min-w-0 flex-1">
                            <b className="block text-sm font-semibold truncate">{app.label}</b>
                            <span className="block text-[0.6875rem] text-[var(--muted)] truncate font-mono">
                              {app.packageName}
                            </span>
                          </div>
                        </button>
                        <button
                          onClick={() => onTogglePinApp(dockId, app)}
                          title={pinned ? 'Убрать из дока' : 'Закрепить в доке'}
                          aria-label={pinned ? 'Убрать из дока' : 'Закрепить в доке'}
                          className={`grid place-items-center min-w-[40px] min-h-[40px] rounded-xl shrink-0 transition-colors ${
                            pinned
                              ? 'bg-[var(--blue)] text-[var(--onb)] shadow-sm'
                              : 'text-[var(--muted)] hover:bg-[var(--panel)] hover:text-[var(--text)]'
                          }`}
                        >
                          {pinned ? <PinOff className="w-4 h-4" /> : <Pin className="w-4 h-4" />}
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          </div>
        </div>
      </div>
    </div>
  );
};
