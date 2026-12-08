import type { LocalPoint } from "./geo";

/**
 * Turns jumpy location readings into a steady position.
 *
 * A Kalman filter tracks position and walking velocity in metres. Each
 * reading pulls the estimate by an amount set by its reported accuracy, so
 * satellite fixes (a few metres) lead and Wi-Fi / cell estimates (tens of
 * metres) only help when there is nothing better. Step and compass data
 * arrive as velocity hints (see ./motion).
 */

export type AccuracyLevel = "high" | "moderate" | "low";

export const HIGH_ACCURACY_M = 10;
/** Above this a position is shown but never used as a starting point. */
export const USABLE_ACCURACY_M = 25;

export function accuracyLevel(meters: number): AccuracyLevel {
  return meters <= HIGH_ACCURACY_M ? "high" : meters <= USABLE_ACCURACY_M ? "moderate" : "low";
}

export interface Fix extends LocalPoint {
  /** Reported error radius in metres. */
  accuracy: number;
  t: number;
}

const ACCEL_NOISE = 0.6; // m/s², how quickly a walker changes pace or direction
const MAX_SPEED = 3; // m/s, a run
const HINT_MS = 2000; // how long a velocity hint stays current
const COAST_MS = 3000; // how long to keep moving with neither readings nor hints
const STALE_MS = 30000; // after this long the old position says little about the new one
const DRIFT_M_PER_S = 0.5; // growth of the stated error without readings

export class PositionFilter {
  private u = 0;
  private v = 0;
  private vu = 0;
  private vv = 0;
  // Covariance of position and velocity; the same for both directions.
  private pp = 0;
  private pv = 0;
  private vvar = 0;
  private t = 0;
  private started = false;
  private lastFix = 0;
  private lastHint = -Infinity;
  private lastStill = -Infinity;
  private shown = 0;
  private refused: Fix[] = [];

  get position(): LocalPoint | null {
    return this.started ? { u: this.u, v: this.v } : null;
  }

  /**
   * Error radius to show: the phone's own figure, growing while it is silent
   * unless the user is known to be standing still.
   */
  accuracy(t: number): number {
    const silent = t - Math.max(this.lastFix, this.lastStill) - COAST_MS;
    return this.shown + (Math.max(0, silent) / 1000) * DRIFT_M_PER_S;
  }

  predict(t: number): void {
    if (!this.started) return;
    let dt = (t - this.t) / 1000;
    if (dt <= 0) return;
    this.t = t;
    if (t - this.lastFix > COAST_MS && t - this.lastHint > HINT_MS) {
      // Nothing says the user is still walking: let the marker come to rest.
      const keep = Math.exp(-dt);
      this.vu *= keep;
      this.vv *= keep;
      dt = Math.min(dt, 1);
    }
    this.u += this.vu * dt;
    this.v += this.vv * dt;
    const q = ACCEL_NOISE * ACCEL_NOISE;
    this.pp += 2 * dt * this.pv + dt * dt * this.vvar + (q * dt ** 4) / 4;
    this.pv += dt * this.vvar + (q * dt ** 3) / 2;
    this.vvar += q * dt * dt;
  }

  fix(f: Fix): "accepted" | "rejected" | "reset" {
    if (!this.started) {
      this.restart(f);
      return "accepted";
    }
    this.predict(f.t);
    const known = this.accuracy(f.t);
    // A vague estimate right after good ones adds nothing.
    if (f.accuracy > 30 && f.accuracy > 3 * known && f.t - this.lastFix < 10000) return "rejected";

    const sigma = Math.max(3, f.accuracy) / 1.4;
    const r = sigma * sigma;
    const s = this.pp + r;
    const du = f.u - this.u;
    const dv = f.v - this.v;
    if (Math.hypot(du, dv) > 3 * Math.sqrt(s) + 3) return this.refuse(f);

    this.refused = [];
    const kp = this.pp / s;
    const kv = this.pv / s;
    this.u += kp * du;
    this.v += kp * dv;
    this.vu += kv * du;
    this.vv += kv * dv;
    this.vvar -= kv * this.pv;
    this.pv *= 1 - kp;
    // GPS errors last for minutes, so never become certain of the position.
    this.pp = Math.max(2, this.pp * (1 - kp));
    this.limitSpeed();
    this.lastFix = f.t;
    // Better readings count at once, worse ones gradually.
    this.shown = f.accuracy < known ? f.accuracy : (known + f.accuracy) / 2;
    return "accepted";
  }

  /** The user is moving at this velocity (m/s); sigma is how sure that is. */
  velocity(vu: number, vv: number, sigma: number, t: number): void {
    if (!this.started) return;
    this.lastHint = t;
    this.predict(t);
    if (vu === 0 && vv === 0) this.lastStill = t;
    const s = this.vvar + sigma * sigma;
    const du = vu - this.vu;
    const dv = vv - this.vv;
    const kp = this.pv / s;
    const kv = this.vvar / s;
    this.u += kp * du;
    this.v += kp * dv;
    this.vu += kv * du;
    this.vv += kv * dv;
    this.pp -= kp * this.pv;
    this.pv *= 1 - kv;
    this.vvar *= 1 - kv;
    this.limitSpeed();
  }

  /** Too far to have walked. Believed only if it keeps being reported. */
  private refuse(f: Fix): "rejected" | "reset" {
    if (f.t - this.lastFix > STALE_MS) {
      this.restart(f);
      return "reset";
    }
    const last = this.refused[this.refused.length - 1];
    if (last && Math.hypot(f.u - last.u, f.v - last.v) > Math.max(15, 2 * f.accuracy)) this.refused = [];
    this.refused.push(f);
    if (this.refused.length < 3) return "rejected";
    this.restart(f);
    return "reset";
  }

  private restart(f: Fix): void {
    this.started = true;
    this.u = f.u;
    this.v = f.v;
    this.vu = this.vv = this.pv = 0;
    this.pp = (Math.max(3, f.accuracy) / 1.4) ** 2;
    this.vvar = 1;
    this.t = this.lastFix = f.t;
    this.shown = f.accuracy;
    this.refused = [];
  }

  private limitSpeed(): void {
    const speed = Math.hypot(this.vu, this.vv);
    if (speed > MAX_SPEED) {
      this.vu *= MAX_SPEED / speed;
      this.vv *= MAX_SPEED / speed;
    }
  }
}
