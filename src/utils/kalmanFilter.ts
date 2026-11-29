export interface KalmanFilterConfig {
  /** Process noise variance per second (Q rate). Higher = reacts faster to real changes. */
  processNoisePerSec: number;
  /** Default measurement noise variance (R). Higher = stronger smoothing of noisy readings. */
  measurementNoise: number;
  /** Initial estimate error covariance (P0). */
  initialCovariance?: number;
  /** Max elapsed gap in seconds before covariance resets to adapt quickly after outage. */
  resetGapSec?: number;
}

export function normalizeAngleDeg(deg: number): number {
  return ((deg % 360) + 360) % 360;
}

export function shortestAngleDiffDeg(fromDeg: number, toDeg: number): number {
  return ((((toDeg - fromDeg) % 360) + 540) % 360) - 180;
}

/**
 * Time-aware 1D Kalman filter for scalar telemetry such as GPS speed (km/h).
 */
export class ScalarKalmanFilter {
  private readonly processNoisePerSec: number;
  private readonly defaultMeasurementNoise: number;
  private readonly initialCovariance: number;
  private readonly resetGapSec: number;

  private x: number | null = null;
  private p: number;
  private lastTsMs: number | null = null;

  constructor(config: KalmanFilterConfig) {
    this.processNoisePerSec = Math.max(1e-6, config.processNoisePerSec);
    this.defaultMeasurementNoise = Math.max(1e-6, config.measurementNoise);
    this.initialCovariance = Math.max(1e-3, config.initialCovariance ?? config.measurementNoise);
    this.resetGapSec = Math.max(1, config.resetGapSec ?? 12);
    this.p = this.initialCovariance;
  }

  update(measurement: number, timestampMs = Date.now(), measurementNoiseOverride?: number): number {
    if (!Number.isFinite(measurement)) {
      return this.x ?? 0;
    }

    if (this.x === null || this.lastTsMs === null) {
      this.x = measurement;
      this.p = this.initialCovariance;
      this.lastTsMs = timestampMs;
      return this.x;
    }

    const dtSec = Math.max(0.005, (timestampMs - this.lastTsMs) / 1000);
    this.lastTsMs = timestampMs;

    if (dtSec > this.resetGapSec) {
      this.x = measurement;
      this.p = this.initialCovariance;
      return this.x;
    }

    // Predict step: covariance grows proportionally with elapsed time
    this.p += this.processNoisePerSec * dtSec;

    // Update step
    const r = Math.max(1e-6, measurementNoiseOverride ?? this.defaultMeasurementNoise);
    const kalmanGain = this.p / (this.p + r);
    this.x = this.x + kalmanGain * (measurement - this.x);
    this.p = (1 - kalmanGain) * this.p;

    return this.x;
  }

  getState(): number | null {
    return this.x;
  }

  getCovariance(): number {
    return this.p;
  }

  reset(initialValue: number | null = null): void {
    this.x = initialValue;
    this.p = this.initialCovariance;
    this.lastTsMs = initialValue !== null ? Date.now() : null;
  }
}

/**
 * Time-aware circular Kalman filter for angular headings (0..360 deg).
 * Computes innovation along the shortest angular path to prevent 359 <-> 1 deg jumps.
 */
export class CircularKalmanFilter {
  private readonly processNoisePerSec: number;
  private readonly defaultMeasurementNoise: number;
  private readonly initialCovariance: number;
  private readonly resetGapSec: number;

  private xDeg: number | null = null;
  private p: number;
  private lastTsMs: number | null = null;

  constructor(config: KalmanFilterConfig) {
    this.processNoisePerSec = Math.max(1e-6, config.processNoisePerSec);
    this.defaultMeasurementNoise = Math.max(1e-6, config.measurementNoise);
    this.initialCovariance = Math.max(1e-3, config.initialCovariance ?? config.measurementNoise);
    this.resetGapSec = Math.max(1, config.resetGapSec ?? 12);
    this.p = this.initialCovariance;
  }

  update(angleDeg: number, timestampMs = Date.now(), measurementNoiseOverride?: number): number {
    if (!Number.isFinite(angleDeg)) {
      return this.xDeg ?? 0;
    }

    const z = normalizeAngleDeg(angleDeg);

    if (this.xDeg === null || this.lastTsMs === null) {
      this.xDeg = z;
      this.p = this.initialCovariance;
      this.lastTsMs = timestampMs;
      return this.xDeg;
    }

    const dtSec = Math.max(0.005, (timestampMs - this.lastTsMs) / 1000);
    this.lastTsMs = timestampMs;

    if (dtSec > this.resetGapSec) {
      this.xDeg = z;
      this.p = this.initialCovariance;
      return this.xDeg;
    }

    // Predict step
    this.p += this.processNoisePerSec * dtSec;

    // Update step using shortest-path angular innovation in [-180, +180]
    const r = Math.max(1e-6, measurementNoiseOverride ?? this.defaultMeasurementNoise);
    const kalmanGain = this.p / (this.p + r);
    const innovation = shortestAngleDiffDeg(this.xDeg, z);
    this.xDeg = normalizeAngleDeg(this.xDeg + kalmanGain * innovation);
    this.p = (1 - kalmanGain) * this.p;

    return this.xDeg;
  }

  getState(): number | null {
    return this.xDeg;
  }

  getCovariance(): number {
    return this.p;
  }

  reset(initialAngleDeg: number | null = null): void {
    this.xDeg = initialAngleDeg !== null && Number.isFinite(initialAngleDeg) ? normalizeAngleDeg(initialAngleDeg) : null;
    this.p = this.initialCovariance;
    this.lastTsMs = this.xDeg !== null ? Date.now() : null;
  }
}
