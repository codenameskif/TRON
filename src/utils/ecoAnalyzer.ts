import type { ObdStateSnapshot } from '../types/launcher';

export interface EcoStatsSnapshot {
  score: number;
  accelScore: number;
  brakeScore: number;
  cruiseScore: number;
  currentAccelMs2: number;
  peakAccelMs2: number;
  peakBrakeMs2: number;
  harshAccels: number;
  harshBrakes: number;
  samples: number;
  history: number[];
  hasData: boolean;
  isLiveObd: boolean;
  rpm: number | null;
  throttlePct: number | null;
  loadPct: number | null;
  consL100: number | null;
  statusLabel: string;
  statusColor: string;
  tip: string;
}

interface EcoInternalState {
  accelScore: number;
  brakeScore: number;
  cruiseScore: number;
  score: number;
  currentAccelMs2: number;
  peakAccelMs2: number;
  peakBrakeMs2: number;
  harshAccels: number;
  harshBrakes: number;
  samples: number;
  history: number[];
  lastSpd: number | null;
  lastSpdTs: number;
  lastProcessedObdTs: number;
  lastAccelSign: -1 | 0 | 1;
  inHarshAccel: boolean;
  inHarshBrake: boolean;
}

function createInitialEcoState(): EcoInternalState {
  return {
    accelScore: 100,
    brakeScore: 100,
    cruiseScore: 100,
    score: 100,
    currentAccelMs2: 0,
    peakAccelMs2: 0,
    peakBrakeMs2: 0,
    harshAccels: 0,
    harshBrakes: 0,
    samples: 0,
    history: [100],
    lastSpd: null,
    lastSpdTs: 0,
    lastProcessedObdTs: 0,
    lastAccelSign: 0,
    inHarshAccel: false,
    inHarshBrake: false,
  };
}

let ecoState: EcoInternalState = createInitialEcoState();

function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

export function resetEcoStats(): void {
  ecoState = createInitialEcoState();
}

function scoreFromInterval(
  dvMs: number,
  dtSec: number,
  rpm: number | null,
  thr: number | null,
  load: number | null,
  spdKmh: number
): void {
  const accelMs2 = dvMs / dtSec; // + acceleration, - braking
  ecoState.currentAccelMs2 = accelMs2;
  ecoState.samples += 1;

  if (accelMs2 > 0.25) {
    // Accelerating
    ecoState.peakAccelMs2 = Math.max(ecoState.peakAccelMs2, accelMs2);

    // 0..1.4 m/s^2 -> smooth (95..100); > 3.0 m/s^2 -> harsh (< 45)
    let target = 100;
    if (accelMs2 > 1.2) {
      target -= (accelMs2 - 1.2) * 26;
    }
    if (rpm !== null && rpm > 3000) {
      target -= Math.min(25, (rpm - 3000) * 0.012);
    }
    if (thr !== null && thr > 48) {
      target -= Math.min(20, (thr - 48) * 0.5);
    }
    if (load !== null && load > 80) {
      target -= Math.min(12, (load - 80) * 0.5);
    }
    target = clamp(target, 15, 100);

    const alpha = target < ecoState.accelScore ? 0.28 : 0.08;
    ecoState.accelScore = clamp(ecoState.accelScore * (1 - alpha) + target * alpha, 0, 100);

    if (accelMs2 >= 2.75 && !ecoState.inHarshAccel) {
      ecoState.harshAccels += 1;
      ecoState.inHarshAccel = true;
    } else if (accelMs2 < 2.0) {
      ecoState.inHarshAccel = false;
    }
    ecoState.inHarshBrake = false;
    ecoState.lastAccelSign = 1;
  } else if (accelMs2 < -0.25) {
    // Braking / Decelerating
    const decel = Math.abs(accelMs2);
    ecoState.peakBrakeMs2 = Math.max(ecoState.peakBrakeMs2, decel);

    // 0..1.6 m/s^2 -> smooth (94..100); > 3.2 m/s^2 -> harsh
    let target = 100;
    if (decel > 1.4) {
      target -= (decel - 1.4) * 28;
    }
    target = clamp(target, 10, 100);

    const alpha = target < ecoState.brakeScore ? 0.3 : 0.08;
    ecoState.brakeScore = clamp(ecoState.brakeScore * (1 - alpha) + target * alpha, 0, 100);

    if (decel >= 3.0 && !ecoState.inHarshBrake) {
      ecoState.harshBrakes += 1;
      ecoState.inHarshBrake = true;
    } else if (decel < 2.1) {
      ecoState.inHarshBrake = false;
    }
    ecoState.inHarshAccel = false;
    ecoState.lastAccelSign = -1;
  } else {
    // Steady cruising / stationary — slow gentle recovery
    ecoState.inHarshAccel = false;
    ecoState.inHarshBrake = false;
    ecoState.lastAccelSign = 0;

    if (spdKmh >= 5) {
      ecoState.accelScore = clamp(ecoState.accelScore * 0.985 + 100 * 0.015, 0, 100);
      ecoState.brakeScore = clamp(ecoState.brakeScore * 0.985 + 100 * 0.015, 0, 100);
    }
  }

  // Cruise & engine load efficiency score
  let cruiseTarget = 100;
  if (spdKmh >= 5) {
    if (rpm !== null && rpm > 3200) {
      cruiseTarget -= Math.min(35, (rpm - 3200) * 0.014);
    }
    if (thr !== null && thr > 55) {
      cruiseTarget -= Math.min(20, (thr - 55) * 0.45);
    }
    if (spdKmh > 115) {
      cruiseTarget -= Math.min(25, (spdKmh - 115) * 0.6);
    }
  } else if (rpm !== null && rpm > 1400) {
    // High RPM while stationary
    cruiseTarget -= Math.min(30, (rpm - 1400) * 0.012);
  }
  cruiseTarget = clamp(cruiseTarget, 20, 100);
  ecoState.cruiseScore = clamp(ecoState.cruiseScore * 0.9 + cruiseTarget * 0.1, 0, 100);

  const combined =
    ecoState.accelScore * 0.42 + ecoState.brakeScore * 0.42 + ecoState.cruiseScore * 0.16;
  ecoState.score = clamp(ecoState.score * 0.72 + combined * 0.28, 0, 100);

  const rounded = Math.round(ecoState.score);
  const lastHist = ecoState.history[ecoState.history.length - 1];
  if (ecoState.samples % 2 === 0 || lastHist !== rounded) {
    ecoState.history = [...ecoState.history.slice(-29), rounded];
  }
}

export function updateAndGetEcoStats(obd: ObdStateSnapshot, fallbackSpeedKmh: number): EcoStatsSnapshot {
  const now = Date.now();
  const isLiveObd = obd.tx || obd.demo;
  const spdFresh = isLiveObd && obd.v.spd != null && now - (obd.ts.spd || 0) < 15000;
  const spdTs = spdFresh ? obd.ts.spd || now : 0;
  const currentSpd = spdFresh ? (obd.v.spd as number) : fallbackSpeedKmh;

  const rpm = isLiveObd && obd.v.rpm != null && now - (obd.ts.rpm || 0) < 15000 ? (obd.v.rpm as number) : null;
  const throttlePct =
    isLiveObd && obd.v.thr != null && now - (obd.ts.thr || 0) < 15000 ? (obd.v.thr as number) : null;
  const loadPct =
    isLiveObd && obd.v.load != null && now - (obd.ts.load || 0) < 15000 ? (obd.v.load as number) : null;
  const consL100 =
    isLiveObd && obd.v.cons != null && now - (obd.last || 0) < 15000 ? (obd.v.cons as number) : null;

  // Bootstrap from OBD speed history if we haven't collected live samples yet
  if (ecoState.samples === 0 && isLiveObd && (obd.h.spd?.length ?? 0) >= 3) {
    const hist = obd.h.spd;
    for (let i = 1; i < hist.length; i++) {
      const dvMs = (hist[i] - hist[i - 1]) / 3.6;
      scoreFromInterval(dvMs, 1.0, rpm, throttlePct, loadPct, hist[i]);
    }
    ecoState.lastSpd = hist[hist.length - 1];
    ecoState.lastSpdTs = spdTs || now;
    ecoState.lastProcessedObdTs = spdTs;
  }

  // Process new live sample when OBD timestamp advances (or GPS speed updates while moving)
  if (spdFresh && spdTs > ecoState.lastProcessedObdTs) {
    if (ecoState.lastSpd !== null && ecoState.lastSpdTs > 0) {
      const dtSec = (spdTs - ecoState.lastSpdTs) / 1000;
      if (dtSec >= 0.15 && dtSec <= 6.0) {
        const dvMs = (currentSpd - ecoState.lastSpd) / 3.6;
        scoreFromInterval(dvMs, dtSec, rpm, throttlePct, loadPct, currentSpd);
      }
    }
    ecoState.lastSpd = currentSpd;
    ecoState.lastSpdTs = spdTs;
    ecoState.lastProcessedObdTs = spdTs;
  } else if (!isLiveObd && fallbackSpeedKmh > 0 && now - ecoState.lastSpdTs >= 900) {
    if (ecoState.lastSpd !== null && ecoState.lastSpdTs > 0) {
      const dtSec = (now - ecoState.lastSpdTs) / 1000;
      if (dtSec >= 0.4 && dtSec <= 6.0) {
        const dvMs = (fallbackSpeedKmh - ecoState.lastSpd) / 3.6;
        scoreFromInterval(dvMs, dtSec, null, null, null, fallbackSpeedKmh);
      }
    }
    ecoState.lastSpd = fallbackSpeedKmh;
    ecoState.lastSpdTs = now;
  }

  const score = Math.round(ecoState.score);
  const accelScore = Math.round(ecoState.accelScore);
  const brakeScore = Math.round(ecoState.brakeScore);
  const cruiseScore = Math.round(ecoState.cruiseScore);
  const hasData = isLiveObd || ecoState.samples > 0;

  let statusLabel = 'Ожидание OBD';
  let statusColor = 'var(--muted)';
  if (hasData) {
    if (score >= 90) {
      statusLabel = 'Идеально';
      statusColor = 'var(--ok)';
    } else if (score >= 75) {
      statusLabel = 'Отлично';
      statusColor = 'var(--ok)';
    } else if (score >= 55) {
      statusLabel = 'Умеренно';
      statusColor = 'var(--warn)';
    } else {
      statusLabel = 'Агрессивно';
      statusColor = 'var(--bad)';
    }
  }

  let tip = 'Нет данных о движении';
  if (hasData) {
    if (ecoState.samples < 3) {
      tip = 'Начните движение — анализируем разгон и торможение';
    } else if (brakeScore + 8 < accelScore && brakeScore < 80) {
      tip = 'Тормозите плавнее и заранее, используя накат';
    } else if (accelScore < 78) {
      tip = 'Разгоняйтесь мягче, удерживая обороты до 2800 об/мин';
    } else if (cruiseScore < 75) {
      tip = 'Поддерживайте ровную скорость без лишних подгазовок';
    } else if (score >= 90) {
      tip = 'Эталонная плавность: минимальный износ и расход топлива';
    } else {
      tip = 'Хороший баланс динамики и экономичности';
    }
  }

  return {
    score,
    accelScore,
    brakeScore,
    cruiseScore,
    currentAccelMs2: ecoState.currentAccelMs2,
    peakAccelMs2: ecoState.peakAccelMs2,
    peakBrakeMs2: ecoState.peakBrakeMs2,
    harshAccels: ecoState.harshAccels,
    harshBrakes: ecoState.harshBrakes,
    samples: ecoState.samples,
    history: ecoState.history,
    hasData,
    isLiveObd,
    rpm,
    throttlePct,
    loadPct,
    consL100,
    statusLabel,
    statusColor,
    tip,
  };
}
