/**
 * What the accelerometer, gyroscope and compass say about a walking user:
 * are they walking or standing, how fast, and which way they face. The phone
 * may be held any way, so only the strength of the acceleration is used.
 */

const STEP_LENGTH_M = 0.7;
const STEP_RISE = 1; // m/s² above gravity that marks a step
const STEP_RESET = 0.2;
const MIN_STEP_MS = 280;
const MAX_STEP_MS = 1200;
const STEPS_TO_WALK = 4; // a few in rhythm, so one jolt is not a walk

export class StepDetector {
  private gravity = 9.81;
  private level = 0;
  private armed = true;
  private steps: number[] = [];
  private lastT = -Infinity;
  private firstT = 0;
  /** Recent movement strength, a running average of the deviation. */
  private shake = 1;

  /** @param strength length of the acceleration vector including gravity, m/s² */
  add(strength: number, t: number): void {
    const dt = t - this.lastT;
    if (dt <= 0) return;
    if (dt > 1000) {
      this.firstT = t;
      this.gravity = strength;
      this.level = 0;
      this.shake = 1;
      this.steps = [];
    }
    const step = Math.min(dt, 100);
    this.lastT = t;
    this.gravity += (strength - this.gravity) * (step / 1500);
    this.level += (strength - this.gravity - this.level) * Math.min(1, step / 50);
    this.shake += (Math.abs(this.level) - this.shake) * (step / 800);

    if (this.armed && this.level > STEP_RISE) {
      this.armed = false;
      const since = t - (this.steps[this.steps.length - 1] ?? -Infinity);
      if (since < MIN_STEP_MS) return;
      if (since > MAX_STEP_MS) this.steps = [];
      this.steps.push(t);
      if (this.steps.length > 8) this.steps.shift();
    } else if (this.level < STEP_RESET) {
      this.armed = true;
    }
  }

  walking(t: number): boolean {
    return this.steps.length >= STEPS_TO_WALK && t - this.steps[this.steps.length - 1] < 1500;
  }

  /** Standing: the sensor is running and has been quiet for a while. */
  still(t: number): boolean {
    return t - this.lastT < 1000 && t - this.firstT > 2000 && !this.walking(t) && this.shake < 0.25;
  }

  /** Walking speed in m/s from the step rhythm; 0 when not walking. */
  speed(t: number): number {
    if (!this.walking(t)) return 0;
    const span = this.steps[this.steps.length - 1] - this.steps[0];
    return Math.min(2.2, (STEP_LENGTH_M * (this.steps.length - 1) * 1000) / span);
  }
}

/** Signed turn from a to b in degrees, between -180 and 180. */
export function angleDifference(a: number, b: number): number {
  return ((((b - a) % 360) + 540) % 360) - 180;
}

const RAD = Math.PI / 180;

/**
 * Direction the user faces, in degrees clockwise, from a device orientation.
 * Adds the direction of the phone's top edge (phone flat) and of its back
 * (phone upright), so there is no jump between the two ways of holding it.
 */
export function deviceHeading(alpha: number, beta: number, gamma: number): number {
  const [a, b, g] = [alpha * RAD, beta * RAD, gamma * RAD];
  const east =
    -Math.cos(b) * Math.sin(a) - (Math.cos(a) * Math.sin(g) + Math.sin(a) * Math.sin(b) * Math.cos(g));
  const north =
    Math.cos(b) * Math.cos(a) - (Math.sin(a) * Math.sin(g) - Math.cos(a) * Math.sin(b) * Math.cos(g));
  return (Math.atan2(east, north) / RAD + 360) % 360;
}

const COMPASS_GAIN = 0.05; // compass corrects slowly while the gyro follows turns
const COMPASS_ONLY_GAIN = 0.2;
const BAD_COMPASS_DEG = 45;

/**
 * Heading from the gyroscope (smooth, but with no idea where north is) and
 * the compass (knows north, but is thrown off by metal and magnets). The
 * result is checked against the direction the user actually travels.
 */
export class HeadingFilter {
  value: number | null = null;
  private gyro: number | null = null;
  private disagreement: number | null = null;
  private uncalibrated = false;

  /** Relative heading from the gyroscope; only its changes matter. */
  turn(heading: number): void {
    if (this.value !== null && this.gyro !== null) {
      this.value = (this.value + angleDifference(this.gyro, heading) + 360) % 360;
    }
    this.gyro = heading;
  }

  /** @param errorDeg the compass's own error estimate, if the phone gives one */
  compass(heading: number, errorDeg: number | null): void {
    this.uncalibrated = errorDeg !== null && (errorDeg < 0 || errorDeg > BAD_COMPASS_DEG);
    if (this.value === null) {
      this.value = heading;
      return;
    }
    const gain = this.gyro === null ? COMPASS_ONLY_GAIN : COMPASS_GAIN;
    this.value = (this.value + gain * angleDifference(this.value, heading) + 360) % 360;
  }

  /** Direction of travel according to GPS, while walking. */
  course(heading: number): void {
    if (this.value === null) return;
    const off = Math.abs(angleDifference(this.value, heading));
    this.disagreement = this.disagreement === null ? off : this.disagreement * 0.75 + off * 0.25;
  }

  get trust(): "unknown" | "good" | "bad" {
    if (this.uncalibrated) return "bad";
    if (this.disagreement === null) return "unknown";
    return this.disagreement < BAD_COMPASS_DEG ? "good" : "bad";
  }
}
