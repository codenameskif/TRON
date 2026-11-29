import React from 'react';
import {
  ArrowUpDown,
  Bell,
  Bluetooth,
  BluetoothConnected,
  BluetoothOff,
  CarBattery,
  Contrast,
  Fuel,
  GlobeOff,
  Lock,
  MapPin,
  Radio,
  Signal,
  SignalHigh,
  SignalLow,
  SignalMedium,
  SignalZero,
  Thermometer,
  Wifi,
  WifiHigh,
  WifiLow,
  WifiOff,
  WifiZero,
  Wrench,
} from 'lucide-react';
import type { AlertItem, Prefs, StatusBarIconId, WeatherData } from '../types/launcher';
import { convTemp, fmtDeg, fmtTime, tempUnitLabel } from '../utils/format';
import { DEFAULT_STATUS_BAR_ICON_ORDER } from '../utils/storage';
import { evaluateCustomMaintenanceItem } from '../utils/maintenance';
import { getTireInfo, getWeatherView, weatherCodeToInfo } from '../utils/weather';
import { WxIcon } from './WxIcon';

export interface StatusBarConnectionState {
  wf: boolean;
  wifiEnabled?: boolean;
  wifiConnected?: boolean;
  wifiLevel?: number;
  bt: boolean;
  btConnected?: boolean;
  md: boolean;
  dataActive?: boolean;
  cellularData?: boolean;
  gsmConnected?: boolean;
  gsmLevel?: number;
  gsmType?: string;
  gsmOperator?: string;
  hs: boolean;
  net: string;
  gpsLive?: boolean;
  gpsEnabled?: boolean;
}

interface StatusBarProps {
  prefs: Prefs;
  now: Date;
  wx: WeatherData | null;
  cityLabel: string;
  fuelPct: number | null;
  coolantC: number | null;
  voltage: number | null;
  alerts: AlertItem[];
  wakeActive: boolean;
  wakeSupported: boolean;
  conn: StatusBarConnectionState;
  onOpenWeather: () => void;
  onOpenAlerts: () => void;
  onOpenTelemetry?: () => void;
  onOpenMaint?: () => void;
  onToggleTheme: (e: React.MouseEvent) => void;
  onToggleWakeLock: () => void;
  onClickWifi: () => void;
  onClickBluetooth: () => void;
  onClickHotspot: () => void;
  onClickNetwork: () => void;
  onClickGps?: () => void;
}

const WifiSignalIcon: React.FC<{ enabled: boolean; connected: boolean; level?: number; className?: string }> = ({
  enabled,
  connected,
  level = 4,
  className = 'w-5 h-5',
}) => {
  if (!enabled && !connected) return <WifiOff className={className} />;
  if (!connected) return <WifiZero className={className} />;
  if (level >= 3) return <Wifi className={className} />;
  if (level === 2) return <WifiHigh className={className} />;
  if (level === 1) return <WifiLow className={className} />;
  return <WifiZero className={className} />;
};

const GsmSignalIcon: React.FC<{ connected: boolean; level?: number; className?: string }> = ({
  connected,
  level = -1,
  className = 'w-5 h-5',
}) => {
  if (!connected || level < 0) return <GlobeOff className={className} />;
  if (level >= 4) return <Signal className={className} />;
  if (level === 3) return <SignalHigh className={className} />;
  if (level === 2) return <SignalMedium className={className} />;
  if (level === 1) return <SignalLow className={className} />;
  return <SignalZero className={className} />;
};

export const StatusBar: React.FC<StatusBarProps> = ({
  prefs,
  now,
  wx,
  cityLabel,
  fuelPct,
  coolantC,
  voltage,
  alerts,
  wakeActive,
  wakeSupported,
  conn,
  onOpenWeather,
  onOpenAlerts,
  onOpenTelemetry,
  onOpenMaint,
  onToggleTheme,
  onToggleWakeLock,
  onClickWifi,
  onClickBluetooth,
  onClickHotspot,
  onClickNetwork,
  onClickGps,
}) => {
  const st = prefs.st;
  const iso = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  const weekday = now.toLocaleDateString('ru-RU', { weekday: 'long' });

  const dateTimeParts: string[] = [];
  if (st.dt === 0 || st.dt === 2) dateTimeParts.push(iso);
  if (st.dt === 0 || st.dt === 1) dateTimeParts.push(weekday);
  if (st.clk) dateTimeParts.push(fmtTime(now, prefs.tf, !!st.sc));

  const wxView = wx ? getWeatherView(wx) : null;
  const wxInfo = wxView ? weatherCodeToInfo(wxView.cur.c, wxView.cur.day) : null;

  const hasBadAlert = alerts.some((a) => a.sev === 'bad');
  const alertState = hasBadAlert ? 'bad' : alerts.length ? 'warn' : null;

  const oilLeft = Math.max(0, Math.round(prefs.m.oilAt + prefs.m.oi - prefs.m.odo));
  const svcLeft = Math.max(0, Math.round(prefs.m.toAt + prefs.m.si - prefs.m.odo));
  const tireInfo = getTireInfo(prefs.m, wx, prefs.wu);
  const customSevs = (prefs.m.customItems || []).map((item) => evaluateCustomMaintenanceItem(item, prefs.m.odo).sev);
  const maintSev: 'bad' | 'warn' | 'ok' =
    oilLeft === 0 || svcLeft === 0 || tireInfo.lvl === 'bad' || customSevs.includes('bad')
      ? 'bad'
      : oilLeft < 1000 || svcLeft < 1000 || tireInfo.lvl === 'warn' || customSevs.includes('warn')
      ? 'warn'
      : 'ok';

  const iconOrder = st.iconOrder?.length ? st.iconOrder : DEFAULT_STATUS_BAR_ICON_ORDER;
  const hiddenSet = new Set<StatusBarIconId>(st.hiddenIcons || []);

  const wifiEnabled = conn.wifiEnabled ?? conn.wf;
  const wifiConnected = conn.wifiConnected ?? conn.wf;
  const wifiLevel = conn.wifiLevel ?? (wifiConnected ? 4 : 0);

  const gsmConnected = conn.gsmConnected ?? (conn.md && conn.net !== 'Wi-Fi' && conn.net !== 'Оффлайн');
  const gsmLevel = conn.gsmLevel ?? (gsmConnected ? 3 : -1);
  const dataEnabled = conn.cellularData ?? conn.md;
  const dataOnline = conn.dataActive ?? conn.md;

  const renderIconItem = (id: StatusBarIconId): React.ReactNode => {
    switch (id) {
      case 'weather':
        if (!prefs.wxOn) return null;
        return (
          <button
            key={id}
            type="button"
            onClick={onOpenWeather}
            aria-label="Погода"
            className="flex items-center gap-1.5 min-h-[38px] px-2 rounded-xl hover:bg-[var(--panel2)] transition-colors whitespace-nowrap shrink-0"
          >
            <WxIcon kind={wxInfo ? wxInfo[0] : 'cl'} className="w-5 h-5 md:w-6 md:h-6 shrink-0" />
            <span className="text-sm md:text-base tabular-nums font-medium text-[var(--text)]">
              {wxView ? fmtDeg(wxView.cur.t, prefs.wu, true) : '—'}
            </span>
            {!!st.wc && (
              <span className="text-xs md:text-sm text-[var(--muted)] hidden sm:inline truncate max-w-[110px]">
                {wx ? wx.city : cityLabel}
              </span>
            )}
          </button>
        );

      case 'fuel':
        return (
          <button
            key={id}
            type="button"
            onClick={onOpenTelemetry}
            title="Уровень топлива (OBD)"
            className="flex items-center gap-1 min-h-[38px] px-1.5 rounded-xl hover:bg-[var(--panel2)] transition-colors text-xs md:text-sm text-[var(--muted)] tabular-nums whitespace-nowrap shrink-0"
          >
            <Fuel className="w-4 h-4 shrink-0" />
            <b className={`font-medium ${fuelPct !== null && fuelPct < 15 ? 'text-[#ff5a5f]' : 'text-[var(--text)]'}`}>
              {fuelPct !== null ? `${Math.round(fuelPct)}%` : '—%'}
            </b>
          </button>
        );

      case 'coolant':
        return (
          <button
            key={id}
            type="button"
            onClick={onOpenTelemetry}
            title="Температура ОЖ (OBD)"
            className="flex items-center gap-1 min-h-[38px] px-1.5 rounded-xl hover:bg-[var(--panel2)] transition-colors text-xs md:text-sm text-[var(--muted)] tabular-nums whitespace-nowrap shrink-0"
          >
            <Thermometer className="w-4 h-4 shrink-0" />
            <b className={`font-medium ${coolantC !== null && coolantC > 105 ? 'text-[#ff5a5f]' : 'text-[var(--text)]'}`}>
              {coolantC !== null ? `${Math.round(convTemp(coolantC, prefs.wu))}${tempUnitLabel(prefs.wu)}` : '—°'}
            </b>
          </button>
        );

      case 'voltage':
        return (
          <button
            key={id}
            type="button"
            onClick={onOpenTelemetry}
            title="Напряжение бортсети"
            className="flex items-center gap-1 min-h-[38px] px-1.5 rounded-xl hover:bg-[var(--panel2)] transition-colors text-xs md:text-sm text-[var(--muted)] tabular-nums whitespace-nowrap shrink-0"
          >
            <CarBattery className="w-4 h-4 shrink-0" />
            <b
              className={`font-medium ${
                voltage !== null && (voltage < 11.8 || voltage > 15) ? 'text-[#ff5a5f]' : 'text-[var(--text)]'
              }`}
            >
              {voltage !== null ? `${voltage.toFixed(1)}В` : '—В'}
            </b>
          </button>
        );

      case 'maint':
        return (
          <button
            key={id}
            type="button"
            onClick={onOpenMaint || onOpenAlerts}
            title={`ТО: масло ${oilLeft} км · сервис ${svcLeft} км`}
            aria-label="Статус обслуживания"
            className="relative grid place-items-center min-w-[38px] min-h-[38px] rounded-xl hover:bg-[var(--panel2)] transition-colors shrink-0"
          >
            <Wrench
              className={`w-4 h-4 ${
                maintSev === 'bad'
                  ? 'text-[#ff5a5f]'
                  : maintSev === 'warn'
                  ? 'text-[#f5c02e]'
                  : 'text-[#34c759]'
              }`}
            />
          </button>
        );

      case 'gps': {
        const gpsOn = Boolean(conn.gpsLive || conn.gpsEnabled);
        return (
          <button
            key={id}
            type="button"
            onClick={onClickGps}
            title={
              conn.gpsLive
                ? 'GPS: сигнал зафиксирован'
                : conn.gpsEnabled
                ? 'GPS включён: поиск спутников'
                : 'GPS отключён или нет сигнала'
            }
            aria-label="GPS"
            className={`grid place-items-center min-w-[38px] min-h-[38px] rounded-xl hover:bg-[var(--panel2)] active:scale-95 transition-colors shrink-0 ${
              conn.gpsLive ? 'text-[#34c759]' : gpsOn ? 'text-[var(--text)]' : 'text-[var(--dim)]'
            }`}
          >
            <MapPin className="w-[18px] h-[18px]" />
          </button>
        );
      }

      case 'gsm':
        return (
          <button
            key={id}
            type="button"
            onClick={onClickNetwork}
            title={
              gsmConnected
                ? `GSM${conn.gsmOperator ? ` (${conn.gsmOperator})` : ''}: сигнал ${Math.max(0, gsmLevel)}/4`
                : 'GSM: нет сети или SIM-карты'
            }
            aria-label="GSM"
            className={`flex items-center gap-0.5 min-h-[38px] px-1.5 rounded-xl hover:bg-[var(--panel2)] active:scale-95 transition-colors shrink-0 ${
              gsmConnected && gsmLevel > 0 ? 'text-[var(--text)]' : 'text-[var(--dim)]'
            }`}
          >
            <GsmSignalIcon connected={gsmConnected} level={gsmLevel} className="w-[18px] h-[18px]" />
            {gsmConnected && conn.gsmType && (
              <span className="text-[0.65rem] font-semibold tracking-tight leading-none text-[var(--muted)]">
                {conn.gsmType}
              </span>
            )}
          </button>
        );

      case 'data':
        return (
          <button
            key={id}
            type="button"
            onClick={onClickNetwork}
            title={
              dataOnline
                ? `Передача данных активна: ${conn.net}`
                : dataEnabled
                ? 'Передача данных в ожидании'
                : 'Передача данных отключена'
            }
            aria-label={`Передача данных: ${conn.net}`}
            className={`flex items-center gap-1 min-h-[38px] px-2 rounded-xl hover:bg-[var(--panel2)] active:scale-95 transition-colors text-xs md:text-sm font-medium whitespace-nowrap shrink-0 ${
              dataOnline ? 'text-[var(--text)]' : 'text-[var(--dim)]'
            }`}
          >
            <ArrowUpDown className={`w-3.5 h-3.5 shrink-0 ${dataOnline ? 'text-[var(--blue)]' : 'text-[var(--dim)]'}`} />
            <span>{conn.net}</span>
          </button>
        );

      case 'wifi':
        return (
          <button
            key={id}
            type="button"
            onClick={onClickWifi}
            title={
              wifiConnected
                ? `Wi-Fi подключён (${wifiLevel}/4)`
                : wifiEnabled
                ? 'Wi-Fi включён, нет подключения'
                : 'Wi-Fi выключен'
            }
            aria-label="Wi-Fi"
            className={`grid place-items-center min-w-[38px] min-h-[38px] rounded-xl hover:bg-[var(--panel2)] active:scale-95 transition-colors shrink-0 ${
              wifiConnected ? 'text-[var(--text)]' : wifiEnabled ? 'text-[var(--muted)]' : 'text-[var(--dim)]'
            }`}
          >
            <WifiSignalIcon enabled={wifiEnabled} connected={wifiConnected} level={wifiLevel} className="w-[18px] h-[18px]" />
          </button>
        );

      case 'bt':
        return (
          <button
            key={id}
            type="button"
            onClick={onClickBluetooth}
            title={
              conn.btConnected
                ? 'Bluetooth подключён'
                : conn.bt
                ? 'Bluetooth включён'
                : 'Bluetooth выключен'
            }
            aria-label="Bluetooth"
            className={`grid place-items-center min-w-[38px] min-h-[38px] rounded-xl hover:bg-[var(--panel2)] active:scale-95 transition-colors shrink-0 ${
              conn.btConnected ? 'text-[var(--blue)]' : conn.bt ? 'text-[var(--text)]' : 'text-[var(--dim)]'
            }`}
          >
            {!conn.bt ? (
              <BluetoothOff className="w-[18px] h-[18px]" />
            ) : conn.btConnected ? (
              <BluetoothConnected className="w-[18px] h-[18px]" />
            ) : (
              <Bluetooth className="w-[18px] h-[18px]" />
            )}
          </button>
        );

      case 'hotspot':
        return (
          <button
            key={id}
            type="button"
            onClick={onClickHotspot}
            title={conn.hs ? 'Точка доступа включена' : 'Точка доступа выключена'}
            aria-label="Точка доступа"
            className={`grid place-items-center min-w-[38px] min-h-[38px] rounded-xl hover:bg-[var(--panel2)] active:scale-95 transition-colors shrink-0 ${
              conn.hs ? 'text-[var(--blue)]' : 'text-[var(--dim)]'
            }`}
          >
            <Radio className="w-[18px] h-[18px]" />
          </button>
        );

      case 'alerts':
        return (
          <button
            key={id}
            type="button"
            onClick={onOpenAlerts}
            aria-label={alerts.length ? `Предупреждения: ${alerts.length}` : 'Предупреждений нет'}
            className="relative grid place-items-center min-w-[38px] min-h-[38px] rounded-xl hover:bg-[var(--panel2)] transition-colors text-[var(--text)] shrink-0"
          >
            <Bell className="w-[18px] h-[18px]" />
            {alertState && (
              <span
                className="absolute top-2 right-2 w-2 h-2 rounded-full"
                style={{
                  background: alertState === 'bad' ? '#ff4545' : '#f5c02e',
                  boxShadow: `0 0 8px ${alertState === 'bad' ? '#ff4545' : '#f5c02e'}`,
                }}
              />
            )}
          </button>
        );

      case 'wakelock':
        if (!wakeSupported) return null;
        return (
          <button
            key={id}
            type="button"
            onClick={onToggleWakeLock}
            title={prefs.wakeLock ? 'Экран не гаснет (Wake Lock активен)' : 'Разрешить автоотключение экрана'}
            aria-label="Запретить выключение экрана"
            className={`grid place-items-center min-w-[38px] min-h-[38px] rounded-xl hover:bg-[var(--panel2)] transition-colors shrink-0 ${
              prefs.wakeLock ? (wakeActive ? 'text-[var(--blue)]' : 'text-[var(--text)]') : 'text-[var(--dim)]'
            }`}
          >
            <Lock className="w-4 h-4" />
          </button>
        );

      case 'theme':
        return (
          <button
            key={id}
            type="button"
            onClick={onToggleTheme}
            aria-label="Сменить тему"
            className="grid place-items-center min-w-[38px] min-h-[38px] rounded-xl hover:bg-[var(--panel2)] transition-colors text-[var(--text)] shrink-0"
          >
            <Contrast className="w-[18px] h-[18px]" />
          </button>
        );

      default:
        return null;
    }
  };

  return (
    <header
      className="anim-slide-down fixed top-0 left-0 right-0 z-40 flex flex-nowrap items-center justify-between gap-x-3 px-3.5 md:px-5 min-h-[3rem] py-1"
      role="group"
      aria-label="Строка состояния"
    >
      {dateTimeParts.length > 0 && (
        <span className="text-sm md:text-lg font-medium tracking-tight tabular-nums whitespace-nowrap text-[var(--text)] shrink-0">
          {dateTimeParts.join(' ')}
        </span>
      )}

      <div className="flex items-center gap-1 md:gap-1.5 ml-auto min-w-0 overflow-x-auto no-scrollbar">
        {iconOrder.filter((id) => !hiddenSet.has(id)).map((id) => renderIconItem(id))}
      </div>
    </header>
  );
};
