import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bluetooth,
  CheckCircle2,
  Download,
  FileText,
  Info,
  Loader2,
  RefreshCw,
  Share2,
  ShieldAlert,
  X,
} from 'lucide-react';
import { obdManager } from '../services/obdService';
import type { ObdStateSnapshot, Prefs, TripState } from '../types/launcher';
import { convTemp, tempUnitLabel } from '../utils/format';
import {
  type GeneratedPdfReport,
  canSystemSharePdfFile,
  generateVehiclePdfReport,
  savePdfBlob,
  shareVehiclePdf,
} from '../utils/pdfReport';

interface PdfReportModalProps {
  open: boolean;
  prefs: Prefs;
  obd: ObdStateSnapshot;
  trip?: TripState;
  onClose: () => void;
  onToast: (msg: string, opts?: { sev?: 'bad' | 'warn' | 'ok' | 'info' }) => void;
}

export const PdfReportModal: React.FC<PdfReportModalProps> = ({
  open,
  prefs,
  obd,
  trip,
  onClose,
  onToast,
}) => {
  const [report, setReport] = useState<GeneratedPdfReport | null>(null);
  const [building, setBuilding] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const latestInputRef = useRef({ prefs, trip });
  latestInputRef.current = { prefs, trip };

  const buildReport = useCallback(async () => {
    setBuilding(true);
    setError(null);
    try {
      const { prefs: curPrefs, trip: curTrip } = latestInputRef.current;
      const next = await generateVehiclePdfReport({
        prefs: curPrefs,
        trip: curTrip,
        obd: obdManager.state,
      });
      setReport(next);
    } catch (e) {
      const msg = (e as Error)?.message || 'Не удалось сформировать PDF-отчёт';
      setError(msg);
      onToast(msg, { sev: 'bad' });
    } finally {
      setBuilding(false);
    }
  }, [onToast]);

  useEffect(() => {
    if (!open) return;
    buildReport();
  }, [open, buildReport]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const summary = report?.summary;
  const tu = prefs.wu;
  const tuLbl = tempUnitLabel(tu);
  const systemShareSupported = report ? canSystemSharePdfFile(report.file) : false;
  const fileSizeKb = report ? Math.max(1, Math.round(report.blob.size / 1024)) : 0;

  const statusTone =
    summary?.status === 'ok'
      ? {
          bg: 'bg-[var(--ok)]/12',
          border: 'border-[var(--ok)]/35',
          text: 'text-[var(--ok)]',
          Icon: CheckCircle2,
        }
      : summary?.status === 'warn'
      ? {
          bg: 'bg-[var(--warn)]/12',
          border: 'border-[var(--warn)]/35',
          text: 'text-[var(--warn)]',
          Icon: AlertTriangle,
        }
      : summary?.status === 'bad'
      ? {
          bg: 'bg-[var(--bad)]/12',
          border: 'border-[var(--bad)]/35',
          text: 'text-[var(--bad)]',
          Icon: ShieldAlert,
        }
      : {
          bg: 'bg-[var(--panel2)]',
          border: 'border-[var(--bd)]',
          text: 'text-[var(--muted)]',
          Icon: Info,
        };

  const handleSave = () => {
    if (!report) return;
    savePdfBlob(report.blob, report.filename);
    onToast(`PDF-отчёт сохранён: ${report.filename}`, { sev: 'ok' });
  };

  const handleShare = async () => {
    if (!report || sharing) return;
    setSharing(true);
    try {
      const res = await shareVehiclePdf(report);
      if (res.status === 'shared') {
        onToast('PDF-отчёт передан в системное меню', { sev: 'ok' });
      } else if (res.status === 'fallback-saved') {
        onToast(
          res.reason === 'blocked'
            ? 'Системное меню ограничено в этом окне — PDF сохранён на устройство'
            : 'Системная отправка файлов не поддерживается браузером — PDF сохранён',
          { sev: 'info' }
        );
      }
    } finally {
      setSharing(false);
    }
  };

  const StatusIcon = statusTone.Icon;

  return (
    <div
      className="anim-backdrop fixed inset-0 z-[60] bg-black/75 grid place-items-center p-3 sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="PDF-отчёт о состоянии автомобиля"
        className="anim-modal w-full max-w-xl max-h-full overflow-y-auto no-scrollbar rounded-3xl bg-[var(--panel)] border border-[var(--bd)] shadow-2xl p-5 space-y-4"
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-[var(--blue)]/15 text-[var(--blue)] grid place-items-center shrink-0">
              <FileText className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3 className="text-base sm:text-lg font-semibold truncate">PDF-отчёт о состоянии авто</h3>
              <p className="text-xs text-[var(--muted)] truncate">
                На основе последних данных obdManager
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={buildReport}
              disabled={building}
              title="Обновить данные из obdManager"
              aria-label="Обновить данные отчёта"
              className="grid place-items-center w-11 h-11 rounded-xl bg-[var(--panel2)] hover:opacity-80 disabled:opacity-50"
            >
              <RefreshCw className={`w-4 h-4 ${building ? 'animate-spin text-[var(--blue)]' : ''}`} />
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Закрыть окно PDF-отчёта"
              className="grid place-items-center w-11 h-11 rounded-xl bg-[var(--panel2)] hover:opacity-80"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Loading / Error / Summary */}
        {building && !report ? (
          <div className="py-12 flex flex-col items-center justify-center gap-3 text-[var(--muted)]">
            <Loader2 className="w-7 h-7 animate-spin text-[var(--blue)]" />
            <span className="text-sm">Формирую PDF-отчёт с данными OBD-II…</span>
          </div>
        ) : error ? (
          <div className="p-4 rounded-2xl bg-[var(--bad)]/15 border border-[var(--bad)]/35 text-sm text-[var(--bad)] space-y-3">
            <p>{error}</p>
            <button
              type="button"
              onClick={buildReport}
              className="min-h-[44px] px-4 py-2 rounded-xl bg-[var(--bad)] text-white text-xs font-semibold"
            >
              Повторить
            </button>
          </div>
        ) : (
          summary && (
            <>
              {/* Overall Health Card */}
              <div className={`p-4 rounded-2xl border ${statusTone.bg} ${statusTone.border} space-y-2`}>
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <StatusIcon className={`w-5 h-5 shrink-0 ${statusTone.text}`} />
                    <b className={`text-sm sm:text-base font-semibold truncate ${statusTone.text}`}>
                      {summary.statusLabel}
                    </b>
                  </div>
                  <span className="px-2 py-0.5 rounded-md bg-[var(--panel)]/80 text-xs text-[var(--muted)] shrink-0">
                    {summary.connectionLabel}
                  </span>
                </div>
                <p className="text-xs text-[var(--text)]/90 leading-relaxed">{summary.statusDetail}</p>

                {summary.status === 'empty' && !obd.tx && (
                  <div className="pt-1.5 flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => obdManager.start(prefs.obd ? 'known' : 'new')}
                      className="min-h-[44px] px-3.5 py-2 rounded-xl bg-[var(--blue)] text-[var(--onb)] text-xs font-medium flex items-center gap-1.5"
                    >
                      <Bluetooth className="w-3.5 h-3.5" />
                      Подключить OBD
                    </button>
                  </div>
                )}
              </div>

              {/* Quick Snapshot Grid */}
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                <div className="p-3 rounded-2xl bg-[var(--panel2)]">
                  <span className="text-xs text-[var(--muted)] block">Авто / VIN</span>
                  <b className="text-xs sm:text-sm font-semibold block truncate mt-0.5">{summary.vehicleName}</b>
                  <span className="text-xs font-mono text-[var(--muted)] block truncate">
                    {summary.vin}
                  </span>
                </div>

                <div className="p-3 rounded-2xl bg-[var(--panel2)]">
                  <span className="text-xs text-[var(--muted)] block">Бортсеть · ОЖ</span>
                  <b className="text-sm sm:text-base font-bold tabular-nums block mt-0.5">
                    {summary.voltage !== null ? `${summary.voltage.toFixed(1)} В` : '—'}
                    {' · '}
                    {summary.coolantC !== null ? `${Math.round(convTemp(summary.coolantC, tu))}${tuLbl}` : '—'}
                  </b>
                  <span className="text-xs text-[var(--muted)] block">
                    Топливо: {summary.fuelPct !== null ? `${Math.round(summary.fuelPct)}%` : '—'}
                  </span>
                </div>

                <div className="p-3 rounded-2xl bg-[var(--panel2)] col-span-2 sm:col-span-1">
                  <span className="text-xs text-[var(--muted)] block">Диагностика ЭБУ</span>
                  <b className="text-sm sm:text-base font-bold tabular-nums block mt-0.5">
                    PID: {summary.collectedPidCount} · DTC: {summary.dtcCount}
                  </b>
                  <span
                    className={`text-xs font-medium block ${
                      summary.milOn ? 'text-[var(--bad)]' : 'text-[var(--muted)]'
                    }`}
                  >
                    MIL: {obd.mil ? (obd.mil.on ? 'Горит' : 'Не горит') : 'Нет данных'}
                  </span>
                </div>
              </div>

              {/* File Info */}
              {report && (
                <div className="px-3.5 py-2.5 rounded-2xl bg-[var(--panel2)] border border-[var(--bd)] flex items-center justify-between gap-2 text-xs">
                  <div className="min-w-0 flex items-center gap-2">
                    <FileText className="w-4 h-4 text-[var(--blue)] shrink-0" />
                    <span className="font-mono truncate">{report.filename}</span>
                  </div>
                  <span className="text-[var(--muted)] tabular-nums shrink-0">{fileSizeKb} КБ · A4 PDF</span>
                </div>
              )}

              {/* Actions */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={handleSave}
                  disabled={!report || building}
                  className="py-3 px-4 rounded-xl bg-[var(--panel2)] border border-[var(--bd)] hover:border-[var(--blue)] text-sm font-semibold flex items-center justify-center gap-2 disabled:opacity-50 transition-colors"
                >
                  <Download className="w-4 h-4 text-[var(--blue)]" />
                  Сохранить PDF
                </button>
                <button
                  type="button"
                  onClick={handleShare}
                  disabled={!report || building || sharing}
                  className="py-3 px-4 rounded-xl bg-[var(--blue)] text-[var(--onb)] text-sm font-semibold flex items-center justify-center gap-2 hover:opacity-90 disabled:opacity-50 transition-opacity"
                >
                  {sharing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Share2 className="w-4 h-4" />}
                  {systemShareSupported ? 'Отправить (системное меню)' : 'Поделиться / Сохранить'}
                </button>
              </div>
            </>
          )
        )}
      </div>
    </div>
  );
};
