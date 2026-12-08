/**
 * Decides whether the user is on campus from a series of GPS readings, so a
 * single bad one can neither let someone in nor throw them out. Distances are
 * metres to the campus boundary, negative inside (see ./geo).
 */

export type FenceState = "unknown" | "verifying" | "inside" | "outside";

export interface FenceReading {
  distance: number;
  /** Reported error radius in metres. */
  accuracy: number;
  t: number;
}

const ENTER_READINGS = 3;
const LEAVE_READINGS = 4;
const LEAVE_MS = 8000;

export class Geofence {
  state: FenceState = "unknown";
  private inCount = 0;
  private outCount = 0;
  private outSince = 0;

  update({ distance, accuracy, t }: FenceReading): FenceState {
    const isIn = (distance <= 0 && accuracy <= 20) || distance <= -accuracy / 2;
    // Beyond the error radius, plus a little for how the outline was drawn.
    const isOut = distance > Math.max(10, accuracy);

    if (this.state === "unknown") this.state = "verifying";
    if (isIn) {
      this.outCount = 0;
      if (++this.inCount >= ENTER_READINGS) this.state = "inside";
    } else if (isOut) {
      this.inCount = 0;
      if (this.outCount++ === 0) this.outSince = t;
      // No doubt at all (kilometres away): say so without making them wait.
      const obvious = this.state === "verifying" && distance > 3 * Math.max(30, accuracy);
      if (obvious || (this.outCount >= LEAVE_READINGS && t - this.outSince >= LEAVE_MS)) {
        this.state = "outside";
      }
    }
    // Anything else could be either side of the line: no evidence.
    return this.state;
  }
}
