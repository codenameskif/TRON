import React, { useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Bluetooth,
  CheckCircle2,
  Clipboard,
  Clock,
  Disc,
  Download,
  FileText,
  Play,
  Plus,
  RefreshCw,
  ScanSearch,
  Send,
  Trash2,
  Wrench,
  X,
} from 'lucide-react';
import {
  HERO_PIDS,
  OB_STEPS,
  PIDS,
  PID_BY_KEY,
  URGENCY_COLORS,
  URGENCY_LABELS,
  dtcText,
  dtcUrgency,
  obdManager,
} from '../services/obdService';
import type { CustomPidDef, ObdStateSnapshot, Prefs } from '../types/launcher';
import { convTemp, pad2, tempUnitLabel } from '../utils/format';
import { evaluateObdMetricLevel } from '../utils/obdThresholds';
import { DEFAULT_CUSTOM_PID_PRESETS } from '../utils/storage';
import { SegmentedSwitch } from './SegmentedSwitch';

interface TelemetryModalProps {
  open: boolean;
  prefs: Prefs;
  obd: ObdStateSnapshot;
  speedKmh: number;
  initialTab?: 'live' | 'dtc' | 'custom' | 'log';
  onClose: () => void;
  onAddCustomPid: (cp: Omit<CustomPidDef, 'id' | 'enabled'>) => void;
  onToggleCustomPid: (id: string) => void;
  onDeleteCustomPid: (id: string) => void;
  onOpenTpms?: () => void;
  onOpenPdfReport?: () => void;
  onToast: (msg: string, opts?: { sev?: 'bad' | 'warn' | 'ok' | 'info' }) => void;
}

const Sparkline: React.FC<{ data: number[] }> = ({ data }) => {
  if (data.length < 2) return null;
  const min = Math.min(...data);
  const max = Math.max(...data);
  const span = max - min || 1;
  const pts = data
    .map((v, i) => `${((i / (data.length - 1)) * 100).toFixed(1)},${(24 - ((v - min) / span) * 20).toFixed(1)}`)
    .join(' ');
  return (
    <svg viewBox="0 0 100 26" className="w-full h-6 mt-2" aria-hidden="true">
      <polyline fill="none" stroke="var(--blue)" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" points={pts} />
    </svg>
  );
};

const dtcSubsystem = (code: string): string => {
  switch (code[0]) {
    case 'P':
      return 'Двигатель / КПП';
    case 'C':
      return 'Шасси / ABS / ESP';
    case 'B':
      return 'Кузов / Безопасность';
    case 'U':
      return 'Сеть CAN';
    default:
      return 'Диагностика ЭБУ';
  }
};

export const TelemetryModal: React.FC<TelemetryModalProps> = ({
  open,
  prefs,
  obd,
  speedKmh,
  initialTab = 'live',
  onClose,
  onAddCustomPid,
  onToggleCustomPid,
  onDeleteCustomPid,
  onOpenTpms,
  onOpenPdfReport,
  onToast,
}) => {
  const [tab, setTab] = useState<'live' | 'dtc' | 'custom' | 'log'>(initialTab);
  const [rawInput, setRawInput] = useState('');
  const [newPid, setNewPid] = useState({
    name: '',
    header: '',
    cmd: '',
    formula: 'A-40',
    unit: '°C',
    decimals: 0,
    max: 150,
  });

  const bodyScrollRef = useRef<HTMLDivElement | null>(null);

  React.useEffect(() => {
    if (open) setTab(initialTab);
  }, [open, initialTab]);

  React.useEffect(() => {
    if (!open) return;
    const el = bodyScrollRef.current;
    if (el) el.scrollTop = 0;
  }, [open, tab]);

  if (!open) return null;

  const tu = prefs.wu;
  const tuLabel = tempUnitLabel(tu);
  const navBle = typeof navigator !== 'undefined' && 'bluetooth' in navigator;

  const fmtPidVal = (k: string, raw: number | null | undefined): string => {
    if (raw == null || !Number.isFinite(raw)) return '—';
    const def = PID_BY_KEY[k];
    if (!def) return String(raw);
    const val = def.isTemp ? convTemp(raw, tu) : raw;
    return `${def.sg && val > 0 ? '+' : ''}${val.toFixed(def.dec)}`;
  };

  const pidUnit = (k: string): string => {
    const def = PID_BY_KEY[k];
    if (!def) return '';
    return def.isTemp ? tuLabel : def.u;
  };

  const fmtMinMax = (k: string) => {
    const mm = obd.mm[k];
    if (!mm) return null;
    const def = PID_BY_KEY[k];
    if (!def) return null;
    const minV = def.isTemp ? convTemp(mm.min, tu) : mm.min;
    const maxV = def.isTemp ? convTemp(mm.max, tu) : mm.max;
    return `min ${minV.toFixed(def.dec)} · max ${maxV.toFixed(def.dec)}`;
  };

  const handleDownloadReport = () => {
    const txt = obdManager.exportReport(tu);
    const blob = new Blob([txt], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `obd-report-${new Date().toISOString().slice(0, 10)}.txt`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    onToast('Отчёт сохранён', { sev: 'ok' });
  };

  const handleCopyLog = async () => {
    const text = obd.log
      .map((x) => {
        const d = new Date(x.t);
        return `${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())} [${x.k}] ${x.m}`;
      })
      .join('\n');
    try {
      await navigator.clipboard.writeText(text || 'Журнал пуст');
      onToast('Журнал скопирован', { sev: 'ok' });
    } catch {
      onToast('Не удалось скопировать в буфер', { sev: 'warn' });
    }
  };

  const handleSendCmd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rawInput.trim()) return;
    const ok = await obdManager.sendRawConsole(rawInput);
    if (ok) setRawInput('');
  };

  const handleCreateCustomPid = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newPid.name.trim() || !/^[0-9A-Fa-f\s]{4,10}$/.test(newPid.cmd.trim())) {
      onToast('Проверьте название и hex-команду PID', { sev: 'warn' });
      return;
    }
    onAddCustomPid({
      name: newPid.name.trim(),
      header: newPid.header.trim().toUpperCase(),
      cmd: newPid.cmd.replace(/\s+/g, '').toUpperCase(),
      formula: newPid.formula.trim() || 'A',
      unit: newPid.unit.trim(),
      decimals: Number(newPid.decimals) || 0,
      max: Number(newPid.max) || 100,
    });
    setNewPid({ name: '', header: '', cmd: '', formula: 'A-40', unit: '°C', decimals: 0, max: 150 });
    onToast('Кастомный PID добавлен', { sev: 'ok' });
  };

  const handleScanDtc = async () => {
    setTab('dtc');
    await obdManager.readDtc();
  };

  const gridPids = PIDS.filter((p) => !HERO_PIDS.includes(p.k));
  const totalDtcCount = obd.dtc ? obd.dtc.st.length + obd.dtc.pe.length + obd.dtc.pm.length : 0;

  return (
    <div
      className="anim-backdrop fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-2 md:p-5"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Телеметрия и OBD-II"
        className="anim-modal w-full max-w-5xl h-[92dvh] max-h-full rounded-3xl bg-[var(--panel)] border border-[var(--bd)] shadow-2xl flex flex-col overflow-hidden"
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-[var(--bd)] shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <Activity className="w-6 h-6 text-[var(--blue)] shrink-0" />
            <div className="min-w-0">
              <h3 className="text-lg font-semibold truncate">Телеметрия и диагностика OBD-II</h3>
              <span className="text-xs text-[var(--muted)] truncate block">
                {obd.tx ? obd.msg || obd.name : obd.msg || 'Адаптер ELM327 BLE не подключён'}
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2 shrink-0">
            {!obd.tx ? (
              <>
                {prefs.obd && (
                  <button
                    onClick={() => obdManager.start('known')}
                    disabled={obd.busy}
                    className="min-h-[44px] px-3.5 py-2 rounded-xl bg-[var(--blue)] text-[var(--onb)] text-xs md:text-sm font-medium flex items-center gap-1.5"
                  >
                    <Bluetooth className="w-4 h-4" />
                    Подключить {prefs.obd.name}
                  </button>
                )}
                <button
                  onClick={() => obdManager.start('new')}
                  disabled={obd.busy}
                  className="min-h-[44px] px-3.5 py-2 rounded-xl bg-[var(--panel2)] border border-[var(--bd)] text-xs md:text-sm font-medium flex items-center gap-1.5"
                >
                  <Bluetooth className="w-4 h-4 text-[var(--blue)]" />
                  Выбрать адаптер
                </button>
                <button
                  onClick={() => obdManager.toggleDemo()}
                  className="min-h-[44px] px-3.5 py-2 rounded-xl bg-[var(--panel2)] border border-[var(--bd)] text-xs md:text-sm font-medium flex items-center gap-1.5"
                >
                  <Play className="w-4 h-4 text-[var(--ok)]" />
                  Демо
                </button>
              </>
            ) : (
              <button
                onClick={() => obdManager.stop()}
                className="min-h-[44px] px-3.5 py-2 rounded-xl bg-[var(--bad)]/15 text-[var(--bad)] text-xs md:text-sm font-medium"
              >
                Отключить
              </button>
            )}
            {onOpenPdfReport && (
              <button
                type="button"
                onClick={onOpenPdfReport}
                className="min-h-[44px] px-3 py-2 rounded-xl bg-[var(--panel2)] border border-[var(--bd)] hover:border-[var(--blue)] text-xs md:text-sm font-medium flex items-center gap-1.5"
                title="Сформировать PDF-отчёт о состоянии автомобиля"
              >
                <FileText className="w-4 h-4 text-[var(--blue)]" />
                <span className="hidden sm:inline">PDF-отчёт</span>
              </button>
            )}
            {onOpenTpms && (
              <button
                type="button"
                onClick={onOpenTpms}
                className="min-h-[44px] px-3 py-2 rounded-xl bg-[var(--panel2)] border border-[var(--bd)] hover:border-[var(--blue)] text-xs md:text-sm font-medium flex items-center gap-1.5"
                title="Давление в шинах (TPMS)"
              >
                <Disc className="w-4 h-4 text-[var(--blue)]" />
                <span className="hidden sm:inline">TPMS</span>
              </button>
            )}
            <button
              onClick={onClose}
              aria-label="Закрыть телеметрию"
              className="grid place-items-center w-11 h-11 rounded-xl bg-[var(--panel2)] hover:opacity-80"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Tabs */}
        <div className="flex flex-wrap items-center gap-2 px-5 py-2.5 border-b border-[var(--bd)]">
          <div className="overflow-x-auto no-scrollbar max-w-full">
            <SegmentedSwitch
              ariaLabel="Разделы телеметрии"
              size="sm"
              value={tab}
              onChange={(k) => setTab(k as typeof tab)}
              options={[
                { value: 'live', label: 'Датчики' },
                {
                  value: 'dtc',
                  label: `Ошибки${totalDtcCount > 0 ? ` (${totalDtcCount})` : obd.mil?.n ? ` (${obd.mil.n})` : ''}`,
                },
                { value: 'custom', label: `Кастомные PID (${prefs.customPids.length})` },
                { value: 'log', label: 'Журнал и отчёт' },
              ]}
            />
          </div>
          <button
            onClick={handleScanDtc}
            disabled={obd.dtcBusy}
            className="ml-auto min-h-[44px] px-3.5 py-2 rounded-xl bg-[var(--blue)] text-[var(--onb)] text-xs md:text-sm font-semibold flex items-center gap-1.5 whitespace-nowrap hover:opacity-90 disabled:opacity-60 shrink-0"
          >
            {obd.dtcBusy ? (
              <RefreshCw className="w-4 h-4 animate-spin" />
            ) : (
              <ScanSearch className="w-4 h-4" />
            )}
            {obd.dtcBusy ? 'Сканирование…' : 'Сканировать DTC'}
          </button>
        </div>

        {/* Body */}
        <div ref={bodyScrollRef} className="flex-1 overflow-y-auto p-5 space-y-5">
          {obd.step >= 0 && obd.step < 5 && (
            <div className="p-4 rounded-2xl bg-[var(--panel2)] flex flex-wrap gap-2 items-center">
              {OB_STEPS.map((st, idx) => (
                <span
                  key={st}
                  className={`px-2.5 py-1 rounded-lg text-xs ${
                    idx <= obd.step ? 'bg-[var(--blue)] text-[var(--onb)]' : 'bg-[var(--field)] text-[var(--muted)]'
                  }`}
                >
                  {idx + 1}. {st}
                </span>
              ))}
            </div>
          )}

          {!navBle && !obd.demo && (
            <div className="p-4 rounded-2xl bg-[var(--warn)]/10 border border-[var(--warn)]/30 text-sm text-[var(--text)]">
              Web Bluetooth недоступен в этом браузере (требуется Chrome по HTTPS на Android или ПК и адаптер ELM327 BLE 4.0+). Для проверки интерфейса можно использовать кнопку «Демо».
            </div>
          )}

          {tab === 'live' && (
            <>
              {/* Hero 4 cards */}
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                <div className="p-4 rounded-2xl bg-[var(--panel2)]">
                  <span className="text-xs text-[var(--muted)]">Скорость</span>
                  <div className="text-3xl font-bold tabular-nums mt-1">
                    {obd.tx ? fmtPidVal('spd', obd.v.spd ?? speedKmh) : Math.round(speedKmh)} <span className="text-sm font-normal">км/ч</span>
                  </div>
                  <Sparkline data={obd.h.spd || []} />
                </div>

                <div className="p-4 rounded-2xl bg-[var(--panel2)]">
                  <span className="text-xs text-[var(--muted)]">Обороты</span>
                  {(() => {
                    const lvl = evaluateObdMetricLevel('rpm', obd.v.rpm, prefs.obdThresholds, prefs.obdAlertsOn !== false);
                    const cls = lvl === 'bad' ? 'text-[var(--bad)]' : lvl === 'warn' ? 'text-[var(--warn)]' : '';
                    return (
                      <div className={`text-3xl font-bold tabular-nums mt-1 ${cls}`}>
                        {fmtPidVal('rpm', obd.v.rpm)} <span className="text-sm font-normal">об/мин</span>
                      </div>
                    );
                  })()}
                  <Sparkline data={obd.h.rpm || []} />
                </div>

                <div className="p-4 rounded-2xl bg-[var(--panel2)]">
                  <span className="text-xs text-[var(--muted)]">Охлаждающая жидкость</span>
                  {(() => {
                    const lvl = evaluateObdMetricLevel('coolant', obd.v.tmp, prefs.obdThresholds, prefs.obdAlertsOn !== false);
                    const cls = lvl === 'bad' ? 'text-[var(--bad)]' : lvl === 'warn' ? 'text-[var(--warn)]' : '';
                    return (
                      <div className={`text-3xl font-bold tabular-nums mt-1 ${cls}`}>
                        {fmtPidVal('tmp', obd.v.tmp)} <span className="text-sm font-normal">{tuLabel}</span>
                      </div>
                    );
                  })()}
                  <Sparkline data={obd.h.tmp || []} />
                </div>

                <div className="p-4 rounded-2xl bg-[var(--panel2)]">
                  <span className="text-xs text-[var(--muted)]">Бортсеть</span>
                  {(() => {
                    const lvl = evaluateObdMetricLevel('voltage', obd.v.volt, prefs.obdThresholds, prefs.obdAlertsOn !== false);
                    const cls = lvl === 'bad' ? 'text-[var(--bad)]' : lvl === 'warn' ? 'text-[var(--warn)]' : '';
                    return (
                      <div className={`text-3xl font-bold tabular-nums mt-1 ${cls}`}>
                        {fmtPidVal('volt', obd.v.volt)} <span className="text-sm font-normal">В</span>
                      </div>
                    );
                  })()}
                  <Sparkline data={obd.h.volt || []} />
                </div>
              </div>

              {/* Meta cards */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <div className="p-3.5 rounded-2xl bg-[var(--panel2)] flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <span className="text-xs text-[var(--muted)] block">Check Engine (MIL)</span>
                    <b className={`text-sm font-semibold ${obd.mil?.on ? 'text-[var(--bad)]' : 'text-[var(--ok)]'}`}>
                      {obd.mil ? (obd.mil.on ? `Горит · кодов: ${obd.mil.n}` : 'В норме') : '—'}
                    </b>
                  </div>
                  <button
                    onClick={handleScanDtc}
                    disabled={obd.dtcBusy}
                    className="min-h-[44px] px-3 py-1.5 rounded-xl bg-[var(--panel)] border border-[var(--bd)] hover:border-[var(--blue)] text-xs font-medium flex items-center gap-1.5 shrink-0"
                  >
                    <ScanSearch className="w-3.5 h-3.5 text-[var(--blue)]" />
                    DTC
                  </button>
                </div>
                <div className="p-3.5 rounded-2xl bg-[var(--panel2)] flex items-center justify-between">
                  <span className="text-xs text-[var(--muted)]">VIN автомобиля</span>
                  <b className="text-sm font-mono">{obd.vin || '—'}</b>
                </div>
                <div className="p-3.5 rounded-2xl bg-[var(--panel2)] flex items-center justify-between">
                  <span className="text-xs text-[var(--muted)]">Пробег по ЭБУ</span>
                  <b className="text-sm tabular-nums">{obd.v.odo != null ? `${Math.round(obd.v.odo).toLocaleString('ru-RU')} км` : '—'}</b>
                </div>
              </div>

              {/* Active custom PIDs quick view */}
              {prefs.customPids.some((c) => c.enabled) && (
                <div>
                  <h4 className="text-xs uppercase tracking-wider text-[var(--muted)] mb-2">Пользовательские PID</h4>
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                    {prefs.customPids
                      .filter((c) => c.enabled)
                      .map((cp) => {
                        const k = `cp_${cp.id}`;
                        const val = obd.v[k];
                        return (
                          <div key={cp.id} className="p-3.5 rounded-2xl bg-[var(--panel2)]">
                            <span className="text-xs text-[var(--muted)] block truncate">{cp.name}</span>
                            <b className="text-xl font-bold tabular-nums mt-1 block">
                              {val != null ? `${val.toFixed(cp.decimals)} ${cp.unit}` : '—'}
                            </b>
                            <Sparkline data={obd.h[k] || []} />
                          </div>
                        );
                      })}
                  </div>
                </div>
              )}

              {/* Standard PID grid */}
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
                {gridPids.map((p) => {
                  const val = obd.v[p.k];
                  const mm = fmtMinMax(p.k);
                  const thKey =
                    p.k === 'load' || p.k === 'iat' || p.k === 'fuel' || p.k === 'stft' || p.k === 'ltft' || p.k === 'oil'
                      ? p.k
                      : null;
                  const lvl = thKey ? evaluateObdMetricLevel(thKey, val, prefs.obdThresholds, prefs.obdAlertsOn !== false) : 'ok';
                  const cls = lvl === 'bad' ? 'text-[var(--bad)]' : lvl === 'warn' ? 'text-[var(--warn)]' : '';
                  return (
                    <div key={p.k} className="p-3.5 rounded-2xl bg-[var(--panel2)] flex flex-col justify-between">
                      <span className="text-xs text-[var(--muted)]">{p.n}</span>
                      <div className={`text-xl font-bold tabular-nums mt-1 ${cls}`}>
                        {fmtPidVal(p.k, val)} <span className="text-xs font-normal text-[var(--muted)]">{pidUnit(p.k)}</span>
                      </div>
                      {mm && <span className="text-xs text-[var(--muted)] tabular-nums mt-0.5">{mm}</span>}
                      <Sparkline data={obd.h[p.k] || []} />
                    </div>
                  );
                })}
              </div>
            </>
          )}

          {tab === 'dtc' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  onClick={() => obdManager.readDtc()}
                  disabled={obd.dtcBusy}
                  className="px-4 py-2.5 rounded-xl bg-[var(--blue)] text-[var(--onb)] text-sm font-semibold flex items-center gap-2 hover:opacity-90 disabled:opacity-50"
                >
                  {obd.dtcBusy ? (
                    <RefreshCw className="w-4 h-4 animate-spin" />
                  ) : (
                    <ScanSearch className="w-4 h-4" />
                  )}
                  {obd.dtcBusy ? 'Сканирование DTC…' : 'Сканировать DTC'}
                </button>
                <button
                  onClick={() => obdManager.readFreezeFrame()}
                  disabled={obd.ffBusy || !obd.tx}
                  className="px-4 py-2.5 rounded-xl bg-[var(--panel2)] border border-[var(--bd)] text-sm font-medium disabled:opacity-50 hover:border-[var(--blue)]"
                >
                  {obd.ffBusy ? 'Чтение стоп-кадра…' : 'Стоп-кадр (Freeze Frame)'}
                </button>
                <button
                  onClick={() => obdManager.askClearDtc(true)}
                  disabled={obd.dtcBusy || !obd.tx}
                  className="min-h-[44px] px-4 py-2.5 rounded-xl bg-[var(--bad)]/15 text-[var(--bad)] text-sm font-medium ml-auto disabled:opacity-50"
                >
                  Сбросить ошибки (04)
                </button>
              </div>

              {!obd.tx && (
                <div className="p-4 rounded-2xl bg-[var(--panel2)] border border-[var(--bd)] flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-start gap-3 min-w-0">
                    <AlertTriangle className="w-5 h-5 text-[var(--warn)] shrink-0 mt-0.5" />
                    <div>
                      <div className="text-sm font-semibold">Адаптер OBD-II не подключён</div>
                      <div className="text-xs text-[var(--muted)] mt-0.5">
                        Подключите ELM327 BLE или включите Демо-режим, чтобы выполнить сканирование кодов неисправностей (Mode 03 / 07 / 0A).
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      onClick={() => obdManager.start(prefs.obd ? 'known' : 'new')}
                      disabled={obd.busy}
                      className="min-h-[44px] px-3.5 py-2 rounded-xl bg-[var(--blue)] text-[var(--onb)] text-xs font-medium flex items-center gap-1.5"
                    >
                      <Bluetooth className="w-3.5 h-3.5" />
                      {prefs.obd ? `Подключить ${prefs.obd.name}` : 'Выбрать адаптер'}
                    </button>
                    <button
                      onClick={() => obdManager.toggleDemo()}
                      className="min-h-[44px] px-3.5 py-2 rounded-xl bg-[var(--panel)] border border-[var(--bd)] text-xs font-medium flex items-center gap-1.5 hover:border-[var(--blue)]"
                    >
                      <Play className="w-3.5 h-3.5 text-[var(--ok)]" />
                      Запустить Демо
                    </button>
                  </div>
                </div>
              )}

              {obd.clr && (
                <div className="p-4 rounded-2xl bg-[var(--bad)]/15 border border-[var(--bad)]/40 flex flex-wrap items-center justify-between gap-3">
                  <span className="text-sm">
                    Сброс удалит коды неисправностей и погасит Check Engine. Устраните причину перед сбросом.
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => obdManager.clearDtc()}
                      className="min-h-[44px] px-3.5 py-2 rounded-xl bg-[var(--bad)] text-white text-xs font-semibold"
                    >
                      Подтвердить сброс
                    </button>
                    <button
                      onClick={() => obdManager.askClearDtc(false)}
                      className="min-h-[44px] px-3.5 py-2 rounded-xl bg-[var(--panel2)] text-xs font-medium"
                    >
                      Отмена
                    </button>
                  </div>
                </div>
              )}

              {obd.dtcBusy && (
                <div className="p-5 rounded-2xl bg-[var(--panel2)] border border-[var(--blue)]/40 flex items-center gap-3.5">
                  <RefreshCw className="w-5 h-5 text-[var(--blue)] animate-spin shrink-0" />
                  <div>
                    <div className="text-sm font-semibold">Сканирование кодов неисправностей…</div>
                    <div className="text-xs text-[var(--muted)] mt-0.5">
                      Опрос сохранённых (Mode 03), ожидающих (Mode 07) и постоянных (Mode 0A) ошибок ЭБУ
                    </div>
                  </div>
                </div>
              )}

              {obd.tx && !obd.dtc && !obd.dtcBusy && (
                <div className="p-6 rounded-2xl bg-[var(--panel2)] border border-[var(--bd)] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="space-y-1">
                    <div className="text-sm font-semibold">Готово к сканированию ЭБУ</div>
                    <div className="text-xs text-[var(--muted)]">
                      Нажмите «Сканировать DTC», чтобы запросить активные, ожидающие и постоянные коды неисправностей с расшифровкой.
                    </div>
                  </div>
                  <button
                    onClick={() => obdManager.readDtc()}
                    className="px-4 py-2.5 rounded-xl bg-[var(--blue)] text-[var(--onb)] text-sm font-semibold flex items-center gap-2 shrink-0 self-start sm:self-auto"
                  >
                    <ScanSearch className="w-4 h-4" />
                    Сканировать DTC
                  </button>
                </div>
              )}

              {obd.dtc && !obd.dtcBusy && (
                <div className="space-y-4">
                  {/* Scan summary bar */}
                  <div className="p-3.5 rounded-2xl bg-[var(--panel2)] border border-[var(--bd)] flex flex-wrap items-center justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`px-2.5 py-1 rounded-lg text-xs font-semibold ${
                          totalDtcCount === 0
                            ? 'bg-[var(--ok)]/15 text-[var(--ok)]'
                            : 'bg-[var(--warn)]/15 text-[var(--warn)]'
                        }`}
                      >
                        {totalDtcCount === 0 ? 'Ошибок: 0' : `Найдено кодов: ${totalDtcCount}`}
                      </span>
                      {totalDtcCount > 0 && (
                        <>
                          <span className="px-2.5 py-1 rounded-lg bg-[var(--panel)] text-xs text-[var(--muted)]">
                            Сохранённые: <b className="text-[var(--text)]">{obd.dtc.st.length}</b>
                          </span>
                          <span className="px-2.5 py-1 rounded-lg bg-[var(--panel)] text-xs text-[var(--muted)]">
                            Ожидающие: <b className="text-[var(--text)]">{obd.dtc.pe.length}</b>
                          </span>
                          <span className="px-2.5 py-1 rounded-lg bg-[var(--panel)] text-xs text-[var(--muted)]">
                            Постоянные: <b className="text-[var(--text)]">{obd.dtc.pm.length}</b>
                          </span>
                        </>
                      )}
                    </div>
                    <span className="text-xs text-[var(--muted)] flex items-center gap-1.5 tabular-nums">
                      <Clock className="w-3.5 h-3.5" />
                      Проверено в {new Date(obd.dtc.at).toLocaleTimeString('ru-RU')}
                    </span>
                  </div>

                  {totalDtcCount === 0 ? (
                    <div className="p-5 rounded-2xl bg-[var(--ok)]/10 border border-[var(--ok)]/30 flex items-center gap-3.5">
                      <CheckCircle2 className="w-6 h-6 text-[var(--ok)] shrink-0" />
                      <div>
                        <div className="text-sm font-semibold">Коды неисправностей отсутствуют</div>
                        <div className="text-xs text-[var(--muted)] mt-0.5">
                          Сохранённых (Mode 03), ожидающих (Mode 07) и постоянных (Mode 0A) ошибок ЭБУ не обнаружено.
                        </div>
                      </div>
                    </div>
                  ) : (
                    [
                      { title: 'Сохранённые (Mode 03)', badge: 'Mode 03', list: obd.dtc.st },
                      { title: 'Ожидающие / Текущие (Mode 07)', badge: 'Mode 07', list: obd.dtc.pe },
                      { title: 'Постоянные (Mode 0A)', badge: 'Mode 0A', list: obd.dtc.pm },
                    ]
                      .filter((g) => g.list.length > 0)
                      .map((grp) => (
                        <div key={grp.title} className="space-y-2.5">
                          <div className="flex items-center justify-between">
                            <h4 className="text-xs uppercase tracking-wider text-[var(--muted)] font-semibold">
                              {grp.title}
                            </h4>
                            <span className="text-xs text-[var(--muted)] tabular-nums">{grp.list.length} шт.</span>
                          </div>
                          <div className="grid grid-cols-1 gap-2.5">
                            {grp.list.map((code) => {
                              const [urgIdx, advice] = dtcUrgency(code);
                              const urgColor = URGENCY_COLORS[urgIdx];
                              return (
                                <div
                                  key={`${grp.badge}-${code}`}
                                  className="relative overflow-hidden p-4 rounded-2xl bg-[var(--panel2)] border border-[var(--bd)] flex flex-col gap-2"
                                  style={{ borderLeftWidth: 4, borderLeftColor: urgColor }}
                                >
                                  <div className="flex flex-wrap items-center justify-between gap-2">
                                    <div className="flex flex-wrap items-center gap-2">
                                      <b
                                        className="px-2.5 py-0.5 rounded-lg text-base font-mono font-bold tracking-wide"
                                        style={{
                                          backgroundColor: `${urgColor}20`,
                                          color: urgColor,
                                        }}
                                      >
                                        {code}
                                      </b>
                                      <span className="px-2 py-0.5 rounded-md bg-[var(--panel)] border border-[var(--bd)] text-xs font-medium text-[var(--muted)]">
                                        {dtcSubsystem(code)}
                                      </span>
                                      <span className="px-2 py-0.5 rounded-md bg-[var(--panel)] text-xs font-mono text-[var(--muted)]">
                                        {grp.badge}
                                      </span>
                                    </div>
                                    <span
                                      className="px-2.5 py-1 rounded-lg text-xs font-semibold text-white shrink-0"
                                      style={{ backgroundColor: urgColor }}
                                    >
                                      {URGENCY_LABELS[urgIdx]}
                                    </span>
                                  </div>
                                  <div className="text-sm md:text-base font-semibold text-[var(--text)] leading-snug">
                                    {dtcText(code)}
                                  </div>
                                  <div className="flex items-start gap-2 text-xs text-[var(--muted)] pt-1 border-t border-[var(--bd)]/60">
                                    <Wrench className="w-3.5 h-3.5 shrink-0 mt-0.5" style={{ color: urgColor }} />
                                    <span>{advice}</span>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      ))
                  )}
                </div>
              )}

              {obd.ff && (
                <div className="p-4 rounded-2xl bg-[var(--panel2)] space-y-2">
                  <h4 className="text-sm font-semibold">
                    {obd.ff.none ? 'Стоп-кадр отсутствует' : `Стоп-кадр при ошибке ${obd.ff.code}`}
                  </h4>
                  {obd.ff.vals && (
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                      {obd.ff.vals.map(([k, v]) => (
                        <div key={k} className="p-2.5 rounded-xl bg-[var(--panel)]">
                          <span className="text-xs text-[var(--muted)] block">{k}</span>
                          <b className="text-sm tabular-nums">{v}</b>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {obd.rdy && obd.rdy.items.length > 0 && (
                <div className="p-4 rounded-2xl bg-[var(--panel2)] space-y-2">
                  <h4 className="text-sm font-semibold">Готовность систем самодиагностики (Mode 01 PID 01)</h4>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {obd.rdy.items.map((it) => (
                      <div key={it.n} className="flex items-center justify-between px-3 py-2 rounded-xl bg-[var(--panel)] text-xs">
                        <span>{it.n}</span>
                        <b className={it.rdy ? 'text-[var(--ok)]' : 'text-[var(--warn)]'}>{it.rdy ? 'Готово' : 'Не завершён'}</b>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {tab === 'custom' && (
            <div className="space-y-5">
              <div>
                <h4 className="text-sm font-semibold mb-2">Быстрые пресеты (Mode 21 / 22 / 01)</h4>
                <div className="flex flex-wrap gap-2">
                  {DEFAULT_CUSTOM_PID_PRESETS.map((pr) => (
                    <button
                      key={pr.cmd}
                      onClick={() => {
                        onAddCustomPid(pr);
                        onToast(`Добавлен: ${pr.name}`, { sev: 'ok' });
                      }}
                      className="px-3 py-2 rounded-xl bg-[var(--panel2)] hover:border-[var(--blue)] border border-[var(--bd)] text-xs font-medium flex items-center gap-1.5"
                    >
                      <Plus className="w-3.5 h-3.5 text-[var(--blue)]" />
                      {pr.name} ({pr.cmd})
                    </button>
                  ))}
                </div>
              </div>

              <form onSubmit={handleCreateCustomPid} className="p-4 rounded-2xl bg-[var(--panel2)] space-y-3">
                <h4 className="text-sm font-semibold">Добавить свой PID</h4>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <input
                    value={newPid.name}
                    onChange={(e) => setNewPid({ ...newPid, name: e.target.value })}
                    placeholder="Название (напр. Темп. CVT)"
                    className="px-3 py-2 rounded-xl bg-[var(--field)] border border-[var(--bd)] text-sm"
                  />
                  <input
                    value={newPid.header}
                    onChange={(e) => setNewPid({ ...newPid, header: e.target.value })}
                    placeholder="CAN Header (напр. 7E1, опц.)"
                    className="px-3 py-2 rounded-xl bg-[var(--field)] border border-[var(--bd)] text-sm font-mono"
                  />
                  <input
                    value={newPid.cmd}
                    onChange={(e) => setNewPid({ ...newPid, cmd: e.target.value })}
                    placeholder="Hex PID (напр. 221E1C)"
                    className="px-3 py-2 rounded-xl bg-[var(--field)] border border-[var(--bd)] text-sm font-mono"
                  />
                  <input
                    value={newPid.formula}
                    onChange={(e) => setNewPid({ ...newPid, formula: e.target.value })}
                    placeholder="Формула (A, B, C, D), напр. (A*256+B)/10"
                    className="px-3 py-2 rounded-xl bg-[var(--field)] border border-[var(--bd)] text-sm font-mono sm:col-span-2"
                  />
                  <input
                    value={newPid.unit}
                    onChange={(e) => setNewPid({ ...newPid, unit: e.target.value })}
                    placeholder="Единица (°C, бар, %)"
                    className="px-3 py-2 rounded-xl bg-[var(--field)] border border-[var(--bd)] text-sm"
                  />
                </div>
                <button type="submit" className="min-h-[44px] px-4 py-2 rounded-xl bg-[var(--blue)] text-[var(--onb)] text-sm font-medium">
                  Добавить PID в опрос
                </button>
              </form>

              {prefs.customPids.length > 0 && (
                <div className="space-y-2">
                  {prefs.customPids.map((cp) => {
                    const val = obd.v[`cp_${cp.id}`];
                    return (
                      <div key={cp.id} className="p-3.5 rounded-2xl bg-[var(--panel2)] flex items-center gap-3">
                        <input
                          type="checkbox"
                          checked={cp.enabled}
                          onChange={() => onToggleCustomPid(cp.id)}
                          className="w-5 h-5 accent-[var(--blue)] shrink-0"
                        />
                        <div className="flex-1 min-w-0">
                          <b className="block text-sm truncate">{cp.name}</b>
                          <small className="text-xs text-[var(--muted)] font-mono">
                            {cp.header ? `[${cp.header}] ` : ''}
                            {cp.cmd} · {cp.formula}
                          </small>
                        </div>
                        <b className="text-base font-bold tabular-nums">
                          {val != null ? `${val.toFixed(cp.decimals)} ${cp.unit}` : '—'}
                        </b>
                        <button
                          onClick={() => onDeleteCustomPid(cp.id)}
                          aria-label="Удалить PID"
                          className="w-11 h-11 grid place-items-center rounded-xl text-[var(--muted)] hover:text-[var(--bad)] shrink-0"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {tab === 'log' && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="min-h-[44px] flex items-center px-3 py-1.5 rounded-xl bg-[var(--panel2)] tabular-nums">
                  TX: {obd.n.tx} · RX: {obd.n.ok} · Таймауты: {obd.n.to}
                </span>
                <label className="min-h-[44px] flex items-center gap-2 px-3 py-2 rounded-xl bg-[var(--panel2)] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={obd.showPoll}
                    onChange={() => obdManager.toggleShowPoll()}
                    className="w-5 h-5 accent-[var(--blue)]"
                  />
                  Показывать фоновый опрос
                </label>
                <button
                  onClick={handleCopyLog}
                  className="min-h-[44px] px-3 py-2 rounded-xl bg-[var(--panel2)] flex items-center gap-1.5 hover:opacity-80"
                >
                  <Clipboard className="w-3.5 h-3.5" /> Копировать
                </button>
                <button
                  onClick={handleDownloadReport}
                  className="min-h-[44px] px-3 py-2 rounded-xl bg-[var(--panel2)] hover:opacity-80 flex items-center gap-1.5"
                >
                  <Download className="w-3.5 h-3.5" /> Отчёт (.txt)
                </button>
                {onOpenPdfReport && (
                  <button
                    type="button"
                    onClick={onOpenPdfReport}
                    className="min-h-[44px] px-3 py-2 rounded-xl bg-[var(--blue)] text-[var(--onb)] flex items-center gap-1.5 font-medium"
                  >
                    <FileText className="w-3.5 h-3.5" /> PDF-отчёт
                  </button>
                )}
                <button
                  onClick={() => obdManager.clearLog()}
                  className="min-h-[44px] px-3 py-2 rounded-xl bg-[var(--panel2)] text-[var(--muted)] ml-auto"
                >
                  Очистить
                </button>
              </div>

              <div className="h-64 overflow-y-auto p-3 rounded-2xl bg-black/40 border border-[var(--bd)] font-mono text-xs space-y-1">
                {obd.log
                  .filter((x) => obd.showPoll || x.s !== 'poll' || x.k === 'err')
                  .map((x, idx) => {
                    const d = new Date(x.t);
                    const col =
                      x.k === 'err' ? 'text-[var(--bad)]' : x.k === 'tx' ? 'text-[var(--blue)]' : x.k === 'mark' ? 'text-[var(--ok)]' : 'text-[var(--text)]';
                    return (
                      <div key={idx} className={col}>
                        <span className="text-[var(--muted)]">
                          {pad2(d.getHours())}:{pad2(d.getMinutes())}:{pad2(d.getSeconds())}
                        </span>{' '}
                        {x.m}
                      </div>
                    );
                  })}
                {obd.log.length === 0 && <div className="text-[var(--muted)]">Записей пока нет.</div>}
              </div>

              <form onSubmit={handleSendCmd} className="flex gap-2">
                <input
                  value={rawInput}
                  onChange={(e) => setRawInput(e.target.value)}
                  placeholder="AT-команда или запрос чтения (например: 010C, ATRV, 0902)"
                  className="flex-1 px-3.5 py-2.5 rounded-xl bg-[var(--field)] border border-[var(--bd)] text-sm font-mono"
                />
                <button
                  type="submit"
                  className="px-4 py-2.5 rounded-xl bg-[var(--blue)] text-[var(--onb)] text-sm font-medium flex items-center gap-1.5"
                >
                  <Send className="w-4 h-4" />
                  Отправить
                </button>
              </form>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
