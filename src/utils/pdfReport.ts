import { jsPDF } from 'jspdf';
import {
  PIDS,
  TPMS_WHEEL_KEYS,
  URGENCY_LABELS,
  dtcText,
  dtcUrgency,
  obdManager,
} from '../services/obdService';
import type { AlertItem, ObdStateSnapshot, Prefs, TempUnit, TripState } from '../types/launcher';
import { convTemp, fmtDuration, fmtKm, pad2, tempUnitLabel } from './format';

export type VehicleOverallStatus = 'ok' | 'warn' | 'bad' | 'empty';

export interface VehicleHealthSummary {
  status: VehicleOverallStatus;
  statusLabel: string;
  statusDetail: string;
  generatedAt: number;
  vehicleName: string;
  vin: string;
  adapterName: string;
  connectionLabel: string;
  protocolLabel: string;
  collectedPidCount: number;
  freshPidCount: number;
  dtcCount: number;
  milOn: boolean;
  alerts: AlertItem[];
  voltage: number | null;
  coolantC: number | null;
  fuelPct: number | null;
  rpm: number | null;
  speedKmh: number | null;
  odoKm: number | null;
}

export interface GeneratedPdfReport {
  blob: Blob;
  file: File;
  filename: string;
  summary: VehicleHealthSummary;
}

let fontCachePromise: Promise<{ regular: string; bold: string }> | null = null;

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  const parts: string[] = [];
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, Math.min(i + chunkSize, bytes.length));
    parts.push(String.fromCharCode(...slice));
  }
  return btoa(parts.join(''));
}

async function loadPdfFonts(): Promise<{ regular: string; bold: string }> {
  if (!fontCachePromise) {
    fontCachePromise = (async () => {
      const [regRes, boldRes] = await Promise.all([
        fetch('/fonts/NotoSans-Regular.ttf'),
        fetch('/fonts/NotoSans-Bold.ttf'),
      ]);
      if (!regRes.ok || !boldRes.ok) {
        throw new Error('Не удалось загрузить шрифты для PDF');
      }
      const [regBuf, boldBuf] = await Promise.all([regRes.arrayBuffer(), boldRes.arrayBuffer()]);
      return {
        regular: arrayBufferToBase64(regBuf),
        bold: arrayBufferToBase64(boldBuf),
      };
    })().catch((err) => {
      fontCachePromise = null;
      throw err;
    });
  }
  return fontCachePromise;
}

function getLatestPidValue(obd: ObdStateSnapshot, key: string): number | null {
  const val = obd.v[key];
  return val != null && Number.isFinite(val) ? val : null;
}

function formatPidValue(raw: number | null, dec: number, isTemp?: boolean, sg?: boolean, tu: TempUnit = 'c'): string {
  if (raw == null || !Number.isFinite(raw)) return '—';
  const val = isTemp ? convTemp(raw, tu) : raw;
  return `${sg && val > 0 ? '+' : ''}${val.toFixed(dec)}`;
}

function dtcSubsystemName(code: string): string {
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
      return 'ЭБУ';
  }
}

function assessPidHealth(key: string, val: number | null): { text: string; tone: 'ok' | 'warn' | 'bad' | 'muted' } {
  if (val == null) return { text: 'Нет данных', tone: 'muted' };
  switch (key) {
    case 'tmp':
      if (val > 105) return { text: 'Перегрев', tone: 'bad' };
      if (val < 60) return { text: 'Прогрев', tone: 'warn' };
      return { text: 'Норма', tone: 'ok' };
    case 'volt':
      if (val < 11.5 || val > 15.1) return { text: val > 15.1 ? 'Перезаряд' : 'Разряд', tone: 'bad' };
      if (val < 12.1) return { text: 'Низкое', tone: 'warn' };
      return { text: 'Норма', tone: 'ok' };
    case 'oil':
      if (val > 125) return { text: 'Высокая', tone: 'bad' };
      if (val < 60) return { text: 'Холодное', tone: 'warn' };
      return { text: 'Норма', tone: 'ok' };
    case 'fuel':
      if (val < 10) return { text: 'Критически мало', tone: 'bad' };
      if (val < 18) return { text: 'Низкий уровень', tone: 'warn' };
      return { text: 'Норма', tone: 'ok' };
    case 'stft':
    case 'ltft':
      if (Math.abs(val) > 15) return { text: 'Отклонение', tone: 'bad' };
      if (Math.abs(val) > 10) return { text: 'Смещение', tone: 'warn' };
      return { text: 'Норма', tone: 'ok' };
    default:
      return { text: 'Зафиксировано', tone: 'ok' };
  }
}

export function buildVehicleHealthSummary(
  prefs: Prefs,
  obd: ObdStateSnapshot = obdManager.state
): VehicleHealthSummary {
  const tu = prefs.wu;
  const alerts = obdManager.getAlerts(tu);

  const collectedPidCount = PIDS.reduce((acc, p) => (getLatestPidValue(obd, p.k) !== null ? acc + 1 : acc), 0);
  const freshPidCount = PIDS.reduce((acc, p) => (obdManager.isFresh(p.k) ? acc + 1 : acc), 0);

  const dtcList = obd.dtc ? [...obd.dtc.st, ...obd.dtc.pe, ...obd.dtc.pm] : [];
  const dtcCount = dtcList.length || (obd.mil?.on ? obd.mil.n : 0);
  const milOn = Boolean(obd.mil?.on);

  const voltage = getLatestPidValue(obd, 'volt');
  const coolantC = getLatestPidValue(obd, 'tmp');
  const fuelPct = getLatestPidValue(obd, 'fuel');
  const rpm = getLatestPidValue(obd, 'rpm');
  const speedKmh = getLatestPidValue(obd, 'spd');
  const odoRaw = getLatestPidValue(obd, 'odo');
  const odoKm = odoRaw != null && odoRaw > 0 ? Math.round(odoRaw) : Math.round(prefs.m.odo);

  const hasSevereDtc = dtcList.some((code) => dtcUrgency(code)[0] >= 2);
  const hasBadAlert = alerts.some((a) => a.sev === 'bad');
  const hasWarnAlert = alerts.some((a) => a.sev === 'warn');

  const ltft = getLatestPidValue(obd, 'ltft');
  const hasAnyObdData = collectedPidCount > 0 || Boolean(obd.vin) || obd.dtc !== null || obd.mil !== null || obd.tx || obd.demo;

  let status: VehicleOverallStatus = 'ok';
  let statusLabel = 'Системы в норме';
  let statusDetail = 'Критических отклонений и активных неисправностей по данным OBD-II не выявлено.';

  if (!hasAnyObdData) {
    status = 'empty';
    statusLabel = 'Нет данных OBD-II';
    statusDetail = 'Адаптер не подключался в текущей сессии. В отчёт включены параметры ТО и профиль авто.';
  } else if (hasBadAlert || hasSevereDtc || (coolantC !== null && coolantC > 105) || (voltage !== null && (voltage < 11.5 || voltage > 15.1))) {
    status = 'bad';
    statusLabel = 'Требуется срочное внимание';
    statusDetail = 'Обнаружены критические показатели или серьёзные коды неисправностей.';
  } else if (hasWarnAlert || milOn || dtcCount > 0 || (ltft !== null && Math.abs(ltft) > 12)) {
    status = 'warn';
    statusLabel = 'Рекомендуется проверка';
    statusDetail = 'Выявлены предупреждения ЭБУ, активные коды DTC или отклонения параметров.';
  }

  const connectionLabel = obd.demo
    ? 'Демо-эмулятор ELM327'
    : obd.tx
    ? 'Подключён (онлайн)'
    : hasAnyObdData
    ? 'Отключён (последние данные)'
    : 'Не подключён';

  const protocolLabel = obd.can === true ? 'CAN (ISO 15765)' : obd.can === false ? 'K-Line / ISO 9141' : 'Автоопределение';

  return {
    status,
    statusLabel,
    statusDetail,
    generatedAt: Date.now(),
    vehicleName: prefs.name || 'Мой автомобиль',
    vin: obd.vin || 'Не получен',
    adapterName: obd.name || prefs.obd?.name || 'Не выбран',
    connectionLabel,
    protocolLabel,
    collectedPidCount,
    freshPidCount,
    dtcCount,
    milOn,
    alerts,
    voltage,
    coolantC,
    fuelPct,
    rpm,
    speedKmh,
    odoKm,
  };
}

export async function generateVehiclePdfReport(opts: {
  prefs: Prefs;
  trip?: TripState;
  obd?: ObdStateSnapshot;
}): Promise<GeneratedPdfReport> {
  const obd = opts.obd ?? obdManager.state;
  const prefs = opts.prefs;
  const trip = opts.trip;
  const tu = prefs.wu;
  const tuLbl = tempUnitLabel(tu);

  const summary = buildVehicleHealthSummary(prefs, obd);
  const fonts = await loadPdfFonts();

  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
    compress: true,
  });

  doc.addFileToVFS('NotoSans-Regular.ttf', fonts.regular);
  doc.addFont('NotoSans-Regular.ttf', 'NotoSans', 'normal');
  doc.addFileToVFS('NotoSans-Bold.ttf', fonts.bold);
  doc.addFont('NotoSans-Bold.ttf', 'NotoSans', 'bold');
  doc.setFont('NotoSans', 'normal');

  const pageW = 210;
  const pageH = 297;
  const margin = 14;
  const contentW = pageW - margin * 2;
  let y = 0;

  const COLORS = {
    dark: [28, 30, 39] as [number, number, number],
    panel: [243, 245, 250] as [number, number, number],
    panelAlt: [249, 250, 253] as [number, number, number],
    border: [216, 221, 232] as [number, number, number],
    text: [24, 28, 40] as [number, number, number],
    muted: [98, 106, 126] as [number, number, number],
    blue: [46, 123, 255] as [number, number, number],
    green: [26, 158, 76] as [number, number, number],
    greenBg: [232, 248, 238] as [number, number, number],
    warn: [204, 128, 12] as [number, number, number],
    warnBg: [255, 246, 228] as [number, number, number],
    bad: [216, 54, 62] as [number, number, number],
    badBg: [254, 236, 238] as [number, number, number],
    white: [255, 255, 255] as [number, number, number],
  };

  const ensureSpace = (neededMm: number) => {
    if (y + neededMm > pageH - 16) {
      doc.addPage();
      y = 16;
    }
  };

  const drawSectionTitle = (title: string, subtitle?: string) => {
    ensureSpace(14);
    doc.setFillColor(...COLORS.blue);
    doc.rect(margin, y, 2.2, 5.2, 'F');
    doc.setFont('NotoSans', 'bold');
    doc.setFontSize(11);
    doc.setTextColor(...COLORS.text);
    doc.text(title, margin + 4.5, y + 4.1);
    if (subtitle) {
      doc.setFont('NotoSans', 'normal');
      doc.setFontSize(8.5);
      doc.setTextColor(...COLORS.muted);
      doc.text(subtitle, pageW - margin, y + 4.1, { align: 'right' });
    }
    y += 7.5;
  };

  const statusPalette =
    summary.status === 'ok'
      ? { fg: COLORS.green, bg: COLORS.greenBg }
      : summary.status === 'warn'
      ? { fg: COLORS.warn, bg: COLORS.warnBg }
      : summary.status === 'bad'
      ? { fg: COLORS.bad, bg: COLORS.badBg }
      : { fg: COLORS.muted, bg: COLORS.panel };

  // === TOP HEADER BANNER ===
  doc.setFillColor(...COLORS.dark);
  doc.rect(0, 0, pageW, 36, 'F');
  doc.setFillColor(...COLORS.blue);
  doc.rect(0, 34.5, pageW, 1.5, 'F');

  doc.setFont('NotoSans', 'bold');
  doc.setFontSize(15);
  doc.setTextColor(...COLORS.white);
  doc.text('AutoDash · Отчёт о состоянии автомобиля', margin, 13);

  doc.setFont('NotoSans', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(186, 194, 214);
  doc.text(`${summary.vehicleName}  ·  VIN: ${summary.vin}`, margin, 20.5);

  const dateStr = new Date(summary.generatedAt).toLocaleString('ru-RU', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
  doc.setFontSize(8.5);
  doc.text(`Сформирован: ${dateStr}`, margin, 28);
  doc.text(`Адаптер: ${summary.adapterName} (${summary.connectionLabel})`, pageW - margin, 28, { align: 'right' });

  y = 42;

  // === OVERALL CONDITION CARD ===
  const detailLines = doc.splitTextToSize(summary.statusDetail, contentW - 58);
  const verdictH = Math.max(19, 11 + detailLines.length * 4.2);
  doc.setFillColor(...statusPalette.bg);
  doc.setDrawColor(...statusPalette.fg);
  doc.setLineWidth(0.35);
  doc.roundedRect(margin, y, contentW, verdictH, 2.5, 2.5, 'FD');

  doc.setFillColor(...statusPalette.fg);
  doc.circle(margin + 6.5, y + 7.2, 2.2, 'F');

  doc.setFont('NotoSans', 'bold');
  doc.setFontSize(11.5);
  doc.setTextColor(...statusPalette.fg);
  doc.text(summary.statusLabel, margin + 11.5, y + 8.3);

  doc.setFont('NotoSans', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(...COLORS.text);
  doc.text(detailLines, margin + 11.5, y + 13.5);

  // Right MIL & Protocol pills inside status card
  doc.setFont('NotoSans', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(...(summary.milOn ? COLORS.bad : COLORS.text));
  doc.text(
    `Check Engine: ${obd.mil ? (obd.mil.on ? `ГОРИТ (${obd.mil.n})` : 'Не горит') : 'Нет данных'}`,
    pageW - margin - 4,
    y + 8,
    { align: 'right' }
  );
  doc.setFont('NotoSans', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(...COLORS.muted);
  doc.text(`Протокол: ${summary.protocolLabel}`, pageW - margin - 4, y + 13.5, { align: 'right' });
  doc.text(
    `PIDs: ${summary.collectedPidCount} · Ошибки: ${summary.dtcCount}`,
    pageW - margin - 4,
    y + 18,
    { align: 'right' }
  );

  y += verdictH + 6;

  // === KEY INDICATORS (4 CARDS) ===
  const kpiGap = 3;
  const kpiW = (contentW - kpiGap * 3) / 4;
  const kpiH = 20;
  const kpiCards = [
    {
      label: 'Бортсеть (АКБ)',
      value: summary.voltage !== null ? `${summary.voltage.toFixed(1)} В` : '—',
      sub: assessPidHealth('volt', summary.voltage).text,
      tone: assessPidHealth('volt', summary.voltage).tone,
    },
    {
      label: 'Охлаждение (ОЖ)',
      value: summary.coolantC !== null ? `${Math.round(convTemp(summary.coolantC, tu))} ${tuLbl}` : '—',
      sub: assessPidHealth('tmp', summary.coolantC).text,
      tone: assessPidHealth('tmp', summary.coolantC).tone,
    },
    {
      label: 'Топливо в баке',
      value: summary.fuelPct !== null ? `${Math.round(summary.fuelPct)} %` : '—',
      sub: assessPidHealth('fuel', summary.fuelPct).text,
      tone: assessPidHealth('fuel', summary.fuelPct).tone,
    },
    {
      label: 'Пробег / Обороты',
      value: summary.odoKm != null ? `${summary.odoKm.toLocaleString('ru-RU')} км` : '—',
      sub: summary.rpm !== null ? `${Math.round(summary.rpm)} об/мин` : 'Двигатель выкл/нет',
      tone: 'muted' as const,
    },
  ];

  kpiCards.forEach((c, idx) => {
    const x = margin + idx * (kpiW + kpiGap);
    doc.setFillColor(...COLORS.panel);
    doc.setDrawColor(...COLORS.border);
    doc.setLineWidth(0.25);
    doc.roundedRect(x, y, kpiW, kpiH, 2, 2, 'FD');

    doc.setFont('NotoSans', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(...COLORS.muted);
    doc.text(c.label, x + 3, y + 5.2);

    doc.setFont('NotoSans', 'bold');
    doc.setFontSize(12);
    doc.setTextColor(...COLORS.text);
    doc.text(c.value, x + 3, y + 12.2);

    const subCol =
      c.tone === 'bad'
        ? COLORS.bad
        : c.tone === 'warn'
        ? COLORS.warn
        : c.tone === 'ok'
        ? COLORS.green
        : COLORS.muted;
    doc.setFont('NotoSans', 'bold');
    doc.setFontSize(7.5);
    doc.setTextColor(...subCol);
    doc.text(c.sub, x + 3, y + 17.2);
  });

  y += kpiH + 7;

  // === ACTIVE ALERTS & DIAGNOSTIC WARNINGS ===
  if (summary.alerts.length > 0) {
    drawSectionTitle('Активные предупреждения OBD-II', `Всего: ${summary.alerts.length}`);
    for (const al of summary.alerts) {
      const descLines = doc.splitTextToSize(`${al.t}: ${al.s}`, contentW - 14);
      const boxH = Math.max(9, 4.5 + descLines.length * 4);
      ensureSpace(boxH + 2);
      const isBad = al.sev === 'bad';
      doc.setFillColor(...(isBad ? COLORS.badBg : COLORS.warnBg));
      doc.setDrawColor(...(isBad ? COLORS.bad : COLORS.warn));
      doc.setLineWidth(0.25);
      doc.roundedRect(margin, y, contentW, boxH, 1.8, 1.8, 'FD');

      doc.setFillColor(...(isBad ? COLORS.bad : COLORS.warn));
      doc.circle(margin + 4.5, y + boxH / 2, 1.4, 'F');

      doc.setFont('NotoSans', 'normal');
      doc.setFontSize(8.5);
      doc.setTextColor(...COLORS.text);
      doc.text(descLines, margin + 8.5, y + 5.5);
      y += boxH + 2;
    }
    y += 3;
  }

  // === DTC FAULT CODES ===
  drawSectionTitle(
    'Коды неисправностей (DTC)',
    obd.dtc ? `Проверено: ${new Date(obd.dtc.at).toLocaleTimeString('ru-RU')}` : 'Не сканировались'
  );

  if (!obd.dtc) {
    ensureSpace(11);
    doc.setFillColor(...COLORS.panel);
    doc.setDrawColor(...COLORS.border);
    doc.roundedRect(margin, y, contentW, 10, 1.8, 1.8, 'FD');
    doc.setFont('NotoSans', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(...COLORS.muted);
    doc.text(
      'Полное сканирование кодов DTC (Mode 03 / 07 / 0A) в этом сеансе не запускалось.',
      margin + 4,
      y + 6.3
    );
    y += 14;
  } else {
    const dtcGroups = [
      { mode: 'Mode 03 · Сохранённые', list: obd.dtc.st },
      { mode: 'Mode 07 · Ожидающие', list: obd.dtc.pe },
      { mode: 'Mode 0A · Постоянные', list: obd.dtc.pm },
    ].filter((g) => g.list.length > 0);

    if (dtcGroups.length === 0) {
      ensureSpace(11);
      doc.setFillColor(...COLORS.greenBg);
      doc.setDrawColor(...COLORS.green);
      doc.roundedRect(margin, y, contentW, 10, 1.8, 1.8, 'FD');
      doc.setFont('NotoSans', 'bold');
      doc.setFontSize(8.5);
      doc.setTextColor(...COLORS.green);
      doc.text('Коды неисправностей отсутствуют (ошибок ЭБУ не обнаружено).', margin + 4, y + 6.3);
      y += 14;
    } else {
      for (const grp of dtcGroups) {
        for (const code of grp.list) {
          const [urgIdx, advice] = dtcUrgency(code);
          const titleStr = `${code} — ${dtcText(code)}`;
          const titleLines = doc.splitTextToSize(titleStr, contentW - 44);
          const adviceLines = doc.splitTextToSize(`Рекомендация: ${advice}`, contentW - 10);
          const cardH = 8 + titleLines.length * 4 + adviceLines.length * 3.8;
          ensureSpace(cardH + 2.5);

          const urgFg = urgIdx >= 3 ? COLORS.bad : urgIdx === 2 ? COLORS.warn : COLORS.blue;
          const urgBg = urgIdx >= 3 ? COLORS.badBg : urgIdx === 2 ? COLORS.warnBg : COLORS.panel;

          doc.setFillColor(...COLORS.panelAlt);
          doc.setDrawColor(...COLORS.border);
          doc.setLineWidth(0.25);
          doc.roundedRect(margin, y, contentW, cardH, 1.8, 1.8, 'FD');

          // Left accent bar
          doc.setFillColor(...urgFg);
          doc.rect(margin, y, 1.8, cardH, 'F');

          doc.setFont('NotoSans', 'bold');
          doc.setFontSize(9.5);
          doc.setTextColor(...COLORS.text);
          doc.text(titleLines, margin + 4.5, y + 5.3);

          // Urgency badge on top right
          const urgLabel = URGENCY_LABELS[urgIdx];
          doc.setFillColor(...urgBg);
          doc.roundedRect(pageW - margin - 38, y + 2, 35, 5.2, 1.2, 1.2, 'F');
          doc.setFont('NotoSans', 'bold');
          doc.setFontSize(7.2);
          doc.setTextColor(...urgFg);
          doc.text(urgLabel, pageW - margin - 20.5, y + 5.5, { align: 'center' });

          doc.setFont('NotoSans', 'normal');
          doc.setFontSize(7.5);
          doc.setTextColor(...COLORS.muted);
          const metaY = y + 5.5 + titleLines.length * 4;
          doc.text(`${grp.mode}  ·  ${dtcSubsystemName(code)}`, margin + 4.5, metaY);

          doc.setFontSize(8);
          doc.setTextColor(...COLORS.text);
          doc.text(adviceLines, margin + 4.5, metaY + 4.2);

          y += cardH + 2.5;
        }
      }
      y += 2;
    }
  }

  // === FREEZE FRAME ===
  if (obd.ff && !obd.ff.none && obd.ff.code && obd.ff.vals?.length) {
    drawSectionTitle(`Стоп-кадр (Freeze Frame · ${obd.ff.code})`, 'Mode 02');
    const cols = 3;
    const cellW = (contentW - 4) / cols;
    const rows = Math.ceil(obd.ff.vals.length / cols);
    for (let r = 0; r < rows; r++) {
      ensureSpace(13);
      for (let c = 0; c < cols; c++) {
        const item = obd.ff.vals[r * cols + c];
        if (!item) continue;
        const x = margin + c * (cellW + 2);
        doc.setFillColor(...COLORS.panel);
        doc.setDrawColor(...COLORS.border);
        doc.roundedRect(x, y, cellW, 11, 1.5, 1.5, 'FD');
        doc.setFont('NotoSans', 'normal');
        doc.setFontSize(7.3);
        doc.setTextColor(...COLORS.muted);
        doc.text(item[0], x + 2.5, y + 4.3);
        doc.setFont('NotoSans', 'bold');
        doc.setFontSize(9);
        doc.setTextColor(...COLORS.text);
        doc.text(item[1], x + 2.5, y + 9.2);
      }
      y += 12.5;
    }
    y += 3;
  }

  // === READINESS MONITORS ===
  if (obd.rdy && obd.rdy.items.length > 0) {
    drawSectionTitle('Мониторы самодиагностики (Mode 01 PID 01)', obd.rdy.dz ? 'Дизель' : 'Бензин');
    const colW = (contentW - 3) / 2;
    const rows = Math.ceil(obd.rdy.items.length / 2);
    for (let r = 0; r < rows; r++) {
      ensureSpace(8);
      for (let c = 0; c < 2; c++) {
        const it = obd.rdy.items[r * 2 + c];
        if (!it) continue;
        const x = margin + c * (colW + 3);
        doc.setFillColor(...COLORS.panelAlt);
        doc.setDrawColor(...COLORS.border);
        doc.roundedRect(x, y, colW, 6.8, 1.2, 1.2, 'FD');
        doc.setFont('NotoSans', 'normal');
        doc.setFontSize(7.8);
        doc.setTextColor(...COLORS.text);
        doc.text(it.n, x + 2.5, y + 4.5);
        doc.setFont('NotoSans', 'bold');
        doc.setTextColor(...(it.rdy ? COLORS.green : COLORS.warn));
        doc.text(it.rdy ? 'Готово' : 'Не завершён', x + colW - 2.5, y + 4.5, { align: 'right' });
      }
      y += 7.8;
    }
    y += 3.5;
  }

  // === TPMS TIRE PRESSURE ===
  const wheelLabels = ['Переднее левое (ПЛ)', 'Переднее правое (ПП)', 'Заднее левое (ЗЛ)', 'Заднее правое (ЗП)'];
  const tpmsValues = TPMS_WHEEL_KEYS.map((k, idx) => {
    const obdVal = getLatestPidValue(obd, k);
    const manVal = prefs.tpmsManual.values[idx];
    return {
      label: wheelLabels[idx],
      bar: obdVal ?? manVal,
      source: obdVal !== null ? 'OBD-II' : manVal !== null ? 'Вручную' : '—',
    };
  });
  if (tpmsValues.some((w) => w.bar !== null)) {
    drawSectionTitle(
      'Давление в шинах (TPMS)',
      `Норма: ${prefs.tpms.minBar.toFixed(1)}–${prefs.tpms.maxBar.toFixed(1)} бар`
    );
    ensureSpace(16);
    const wGap = 2.5;
    const wCard = (contentW - wGap * 3) / 4;
    tpmsValues.forEach((w, idx) => {
      const x = margin + idx * (wCard + wGap);
      const isBad = w.bar !== null && w.bar < prefs.tpms.minBar - 0.3;
      const isWarn = w.bar !== null && !isBad && (w.bar < prefs.tpms.minBar || w.bar > prefs.tpms.maxBar);
      doc.setFillColor(...(isBad ? COLORS.badBg : isWarn ? COLORS.warnBg : COLORS.panel));
      doc.setDrawColor(...(isBad ? COLORS.bad : isWarn ? COLORS.warn : COLORS.border));
      doc.roundedRect(x, y, wCard, 15, 1.5, 1.5, 'FD');

      doc.setFont('NotoSans', 'normal');
      doc.setFontSize(7.2);
      doc.setTextColor(...COLORS.muted);
      doc.text(w.label, x + 2.5, y + 4.5);

      doc.setFont('NotoSans', 'bold');
      doc.setFontSize(10.5);
      doc.setTextColor(...(isBad ? COLORS.bad : isWarn ? COLORS.warn : COLORS.text));
      doc.text(w.bar !== null ? `${w.bar.toFixed(1)} бар` : '—', x + 2.5, y + 10.2);

      doc.setFont('NotoSans', 'normal');
      doc.setFontSize(6.8);
      doc.setTextColor(...COLORS.muted);
      doc.text(w.source, x + 2.5, y + 13.5);
    });
    y += 19;
  }

  // === FULL OBD-II TELEMETRY TABLE ===
  drawSectionTitle('Показатели датчиков OBD-II', `Получено: ${summary.collectedPidCount} из ${PIDS.length}`);

  const drawTelemetryTableHeader = () => {
    ensureSpace(12);
    doc.setFillColor(...COLORS.dark);
    doc.rect(margin, y, contentW, 6.8, 'F');
    doc.setFont('NotoSans', 'bold');
    doc.setFontSize(7.8);
    doc.setTextColor(...COLORS.white);
    doc.text('Параметр', margin + 2.5, y + 4.6);
    doc.text('Значение', margin + 92, y + 4.6, { align: 'right' });
    doc.text('Мин / Макс (сессия)', margin + 136, y + 4.6, { align: 'right' });
    doc.text('Статус', pageW - margin - 2.5, y + 4.6, { align: 'right' });
    y += 6.8;
  };

  drawTelemetryTableHeader();

  const pidRows = PIDS.map((p) => {
    const raw = getLatestPidValue(obd, p.k);
    const valStr = raw !== null ? `${formatPidValue(raw, p.dec, p.isTemp, p.sg, tu)} ${p.isTemp ? tuLbl : p.u}` : '—';
    const mm = obd.mm[p.k];
    const mmStr = mm
      ? `${formatPidValue(mm.min, p.dec, p.isTemp, p.sg, tu)} / ${formatPidValue(mm.max, p.dec, p.isTemp, p.sg, tu)}`
      : '—';
    const health = assessPidHealth(p.k, raw);
    const fresh = obdManager.isFresh(p.k);
    const statusText = raw === null ? 'Нет данных' : fresh ? health.text : `${health.text} (кэш)`;
    return { name: p.n, valStr, mmStr, statusText, tone: health.tone, hasVal: raw !== null };
  });

  // Sort populated PIDs first so the most useful telemetry appears immediately at top
  const sortedRows = [...pidRows.filter((r) => r.hasVal), ...pidRows.filter((r) => !r.hasVal)];

  sortedRows.forEach((row, idx) => {
    if (y + 6.4 > pageH - 16) {
      doc.addPage();
      y = 16;
      drawTelemetryTableHeader();
    }
    doc.setFillColor(...(idx % 2 === 0 ? COLORS.white : COLORS.panelAlt));
    doc.setDrawColor(...COLORS.border);
    doc.setLineWidth(0.15);
    doc.rect(margin, y, contentW, 6.2, 'FD');

    doc.setFont('NotoSans', 'normal');
    doc.setFontSize(7.9);
    doc.setTextColor(...(row.hasVal ? COLORS.text : COLORS.muted));
    doc.text(row.name, margin + 2.5, y + 4.3);

    doc.setFont('NotoSans', row.hasVal ? 'bold' : 'normal');
    doc.text(row.valStr, margin + 92, y + 4.3, { align: 'right' });

    doc.setFont('NotoSans', 'normal');
    doc.setTextColor(...COLORS.muted);
    doc.text(row.mmStr, margin + 136, y + 4.3, { align: 'right' });

    const stCol =
      row.tone === 'bad'
        ? COLORS.bad
        : row.tone === 'warn'
        ? COLORS.warn
        : row.tone === 'ok'
        ? COLORS.green
        : COLORS.muted;
    doc.setFont('NotoSans', row.hasVal ? 'bold' : 'normal');
    doc.setTextColor(...stCol);
    doc.text(row.statusText, pageW - margin - 2.5, y + 4.3, { align: 'right' });

    y += 6.2;
  });

  // === CUSTOM PIDS ===
  const enabledCustom = prefs.customPids.filter((cp) => cp.enabled);
  if (enabledCustom.length > 0) {
    y += 5;
    drawSectionTitle('Пользовательские PID', `Активно: ${enabledCustom.length}`);
    enabledCustom.forEach((cp, idx) => {
      ensureSpace(7);
      const raw = getLatestPidValue(obd, `cp_${cp.id}`);
      const valStr = raw !== null ? `${raw.toFixed(cp.decimals)} ${cp.unit}` : '—';
      doc.setFillColor(...(idx % 2 === 0 ? COLORS.white : COLORS.panelAlt));
      doc.setDrawColor(...COLORS.border);
      doc.rect(margin, y, contentW, 6.4, 'FD');

      doc.setFont('NotoSans', 'normal');
      doc.setFontSize(8);
      doc.setTextColor(...COLORS.text);
      doc.text(`${cp.name} (${cp.cmd})`, margin + 2.5, y + 4.4);

      doc.setFont('NotoSans', 'bold');
      doc.text(valStr, pageW - margin - 2.5, y + 4.4, { align: 'right' });
      y += 6.4;
    });
  }

  // === MAINTENANCE & TRIP SUMMARY ===
  y += 5;
  drawSectionTitle('Техническое обслуживание и поездка');
  ensureSpace(22);

  const oilLeft = Math.max(0, Math.round(prefs.m.oilAt + prefs.m.oi - prefs.m.odo));
  const svcLeft = Math.max(0, Math.round(prefs.m.toAt + prefs.m.si - prefs.m.odo));
  const avgCons =
    trip && trip.distanceKm > 0.3 && trip.fuelUsedL > 0
      ? `${((trip.fuelUsedL / trip.distanceKm) * 100).toFixed(1)} л/100км`
      : '—';

  const maintItems = [
    ['Текущий одометр', fmtKm(prefs.m.odo)],
    ['До замены масла', oilLeft ? fmtKm(oilLeft) : 'Пора менять'],
    ['До планового ТО', svcLeft ? fmtKm(svcLeft) : 'Пора на ТО'],
    ['Сезонная резина', prefs.m.tire === 1 ? 'Зимняя' : 'Летняя'],
    ['Поездка (дистанция)', trip ? `${trip.distanceKm.toFixed(1)} км` : '—'],
    ['Время / ср. расход', trip ? `${fmtDuration(trip.durationSec)} · ${avgCons}` : '—'],
  ];

  const mColW = (contentW - 3) / 2;
  for (let i = 0; i < maintItems.length; i += 2) {
    ensureSpace(7.5);
    for (let j = 0; j < 2; j++) {
      const item = maintItems[i + j];
      if (!item) continue;
      const x = margin + j * (mColW + 3);
      doc.setFillColor(...COLORS.panel);
      doc.setDrawColor(...COLORS.border);
      doc.roundedRect(x, y, mColW, 6.8, 1.2, 1.2, 'FD');
      doc.setFont('NotoSans', 'normal');
      doc.setFontSize(7.8);
      doc.setTextColor(...COLORS.muted);
      doc.text(item[0], x + 2.5, y + 4.5);
      doc.setFont('NotoSans', 'bold');
      doc.setTextColor(...COLORS.text);
      doc.text(item[1], x + mColW - 2.5, y + 4.5, { align: 'right' });
    }
    y += 7.8;
  }

  // === PAGE FOOTERS ===
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    doc.setDrawColor(...COLORS.border);
    doc.setLineWidth(0.2);
    doc.line(margin, pageH - 11, pageW - margin, pageH - 11);

    doc.setFont('NotoSans', 'normal');
    doc.setFontSize(7.3);
    doc.setTextColor(...COLORS.muted);
    doc.text(
      `AutoDash OBD-II · TX: ${obd.n.tx} · RX: ${obd.n.ok} · Таймауты: ${obd.n.to}`,
      margin,
      pageH - 6.8
    );
    doc.text(`Страница ${p} из ${totalPages}`, pageW - margin, pageH - 6.8, { align: 'right' });
  }

  const d = new Date(summary.generatedAt);
  const filename = `AutoDash-OBD-${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}_${pad2(d.getHours())}-${pad2(d.getMinutes())}.pdf`;
  const blob = doc.output('blob');
  const file = new File([blob], filename, { type: 'application/pdf', lastModified: summary.generatedAt });

  return { blob, file, filename, summary };
}

export function savePdfBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export function canSystemSharePdfFile(file: File): boolean {
  if (typeof navigator === 'undefined' || typeof navigator.share !== 'function') return false;
  if (typeof navigator.canShare !== 'function') return false;
  try {
    return navigator.canShare({ files: [file] });
  } catch {
    return false;
  }
}

export type SharePdfResult =
  | { status: 'shared' }
  | { status: 'cancelled' }
  | { status: 'fallback-saved'; reason: 'unsupported' | 'blocked' };

export async function shareVehiclePdf(report: GeneratedPdfReport): Promise<SharePdfResult> {
  const { file, blob, filename, summary } = report;
  const shareTitle = `Отчёт о состоянии авто · ${summary.vehicleName}`;
  const shareText = `${summary.statusLabel}. VIN: ${summary.vin}. Ошибки DTC: ${summary.dtcCount}.`;

  if (canSystemSharePdfFile(file)) {
    try {
      await navigator.share({
        title: shareTitle,
        text: shareText,
        files: [file],
      });
      return { status: 'shared' };
    } catch (err) {
      const name = (err as { name?: string })?.name;
      if (name === 'AbortError') {
        return { status: 'cancelled' };
      }
      savePdfBlob(blob, filename);
      return { status: 'fallback-saved', reason: 'blocked' };
    }
  }

  savePdfBlob(blob, filename);
  return { status: 'fallback-saved', reason: 'unsupported' };
}
