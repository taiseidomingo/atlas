"use client";

import { useSyncExternalStore } from "react";
import {
  ROAD_BEARING,
  distanceToCampusLocal,
  localToMap,
  toLocal,
  unitsPerMeter,
  type LocalPoint,
  type MapPoint,
} from "./geo";
import { Geofence, type FenceState } from "./geofence";
import { ENTERED_TEXT, LEFT_TEXT, OUTSIDE_TEXT } from "./locationText";
import { HeadingFilter, StepDetector, deviceHeading } from "./motion";
import { getNav, nav } from "./navStore";
import { PositionFilter, USABLE_ACCURACY_M, accuracyLevel, type AccuracyLevel } from "./positionFilter";
import { snapToPath, type Snap } from "./snap";

/**
 * "Use My Current Location": reads the phone's location and motion sensors,
 * checks the campus boundary, and keeps Point A on the user through
 * ./navStore. All of it happens on the device; the position is never sent
 * anywhere. Nothing runs until the user asks, or while the map is not on screen.
 */

export interface LocationState {
  on: boolean;
  problem: null | "denied" | "unsupported" | "insecure";
  level: AccuracyLevel | "searching" | "unavailable";
  /** Estimated error radius in metres. */
  accuracy: number | null;
  fence: FenceState;
  /** The user on the campus map; null when unknown or off campus. */
  point: MapPoint | null;
  /** Accuracy area in map units (the map is stretched, so not a circle). */
  radius: MapPoint | null;
  /** Nearest spot on a walkway. */
  foot: MapPoint | null;
  /** Direction faced, clockwise from the top of the map; null if not trusted. */
  facing: number | null;
  /** Standing at the destination (outdoor places only). */
  arrived: boolean;
  notice: { kind: "outside" | "left" | "entered"; text: string } | null;
  /** Grows whenever the map should move to the user. */
  center: number;
}

const OFF: LocationState = {
  on: false,
  problem: null,
  level: "searching",
  accuracy: null,
  fence: "unknown",
  point: null,
  radius: null,
  foot: null,
  facing: null,
  arrived: false,
  notice: null,
  center: 0,
};

let state: LocationState = OFF;
const listeners = new Set<() => void>();

function set(patch: Partial<LocationState>) {
  const next = { ...state, ...patch };
  // Most ticks change nothing visible: don't redraw for them.
  if (JSON.stringify(next) === JSON.stringify(state)) return;
  state = next;
  listeners.forEach((l) => l());
}

export const getLocation = () => state;

/** Readings stop when the last one leaves, as when the map page is closed. */
export function subscribeLocation(listener: () => void) {
  listeners.add(listener);
  onMap = true;
  pauseOrResume();
  return () => {
    listeners.delete(listener);
    onMap = listeners.size > 0;
    pauseOrResume();
  };
}

export function useLocation(): LocationState {
  return useSyncExternalStore(subscribeLocation, getLocation, () => OFF);
}

/** Re-renders only when the map should move to the user. */
export function useLocationCenter(): number {
  return useSyncExternalStore(subscribeLocation, () => state.center, () => 0);
}

// ---- how hard to listen ---------------------------------------------------

export type SensingPlan =
  | { mode: "watch"; maximumAge: number }
  | { mode: "poll"; every: number; precise: boolean };

/** Full rate on a route; occasional checks when resting or away from campus. */
export function sensingPlan(s: {
  fence: FenceState;
  distance: number;
  navigating: boolean;
  restingMs: number;
}): SensingPlan {
  if (s.fence === "outside" && s.distance > 40) {
    return s.distance > 300
      ? { mode: "poll", every: 60_000, precise: false }
      : { mode: "poll", every: 15_000, precise: true };
  }
  if (s.navigating) return { mode: "watch", maximumAge: 0 };
  if (s.fence === "inside" && s.restingMs >= 45_000) return { mode: "poll", every: 20_000, precise: true };
  return { mode: "watch", maximumAge: 3000 };
}

// ---- session ----------------------------------------------------------------

const SEARCH_MS = 45_000; // searching this long without a fix: say so
const LOST_MS = 70_000;
const FORGET_MS = 120_000; // hidden this long: start over
const RESNAP_M = 4; // walk this far before Point A may move

let filter = new PositionFilter();
let fence = new Geofence();
let steps = new StepDetector();
let heading = new HeadingFilter();
let distance = 0;
let lastFix = 0;
let runningSince = 0;
let hiddenAt = 0;
let onMap = true;
let stillSince: number | null = null;
let serviceDown = false;
let courseFrom: (LocalPoint & { t: number }) | null = null;
let snapped: { at: LocalPoint; dest: string | null; snap: Snap } | null = null;

let plan: SensingPlan | null = null;
let watch: number | null = null;
let poll: ReturnType<typeof setInterval> | null = null;
let ticker: ReturnType<typeof setInterval> | null = null;
/** Grows with every stop, so late answers to old requests are ignored. */
let session = 0;

function forget() {
  filter = new PositionFilter();
  fence = new Geofence();
  steps = new StepDetector();
  heading = new HeadingFilter();
  distance = 0;
  lastFix = 0;
  stillSince = null;
  serviceDown = false;
  courseFrom = null;
  snapped = null;
}

function listen(next: SensingPlan) {
  if (JSON.stringify(next) === JSON.stringify(plan)) return;
  silence();
  plan = next;
  const mine = session;
  const ok: PositionCallback = (p) => mine === session && onReading(p);
  const fail: PositionErrorCallback = (e) => mine === session && onFailure(e);
  const geo = navigator.geolocation;
  if (next.mode === "watch") {
    watch = geo.watchPosition(ok, fail, {
      enableHighAccuracy: true,
      maximumAge: next.maximumAge,
      timeout: 20_000,
    });
  } else {
    poll = setInterval(
      () => geo.getCurrentPosition(ok, fail, { enableHighAccuracy: next.precise, maximumAge: 0, timeout: 14_000 }),
      next.every,
    );
  }
}

function silence() {
  if (watch !== null) navigator.geolocation.clearWatch(watch);
  if (poll !== null) clearInterval(poll);
  watch = null;
  poll = null;
  plan = null;
}

function start() {
  runningSince = Date.now();
  window.addEventListener("devicemotion", onMotion);
  window.addEventListener("deviceorientation", onOrientation);
  window.addEventListener("deviceorientationabsolute", onOrientation as EventListener);
  ticker = setInterval(tick, 1000);
  listen({ mode: "watch", maximumAge: 0 });
}

function stop() {
  session++;
  silence();
  if (ticker !== null) clearInterval(ticker);
  ticker = null;
  if (typeof window === "undefined") return;
  window.removeEventListener("devicemotion", onMotion);
  window.removeEventListener("deviceorientation", onOrientation);
  window.removeEventListener("deviceorientationabsolute", onOrientation as EventListener);
}

function pauseOrResume() {
  if (!state.on) return;
  if (document.hidden || !onMap) {
    if (ticker !== null) hiddenAt = Date.now();
    stop();
  } else if (ticker === null) {
    if (Date.now() - hiddenAt > FORGET_MS) forget();
    start();
  }
}

// ---- readings -------------------------------------------------------------

function onReading({ coords }: GeolocationPosition) {
  const t = Date.now();
  const here = toLocal(coords.latitude, coords.longitude);
  serviceDown = false;
  distance = distanceToCampusLocal(here);
  const result = filter.fix({ ...here, accuracy: coords.accuracy, t });
  if (result !== "rejected") {
    lastFix = t;
    checkCompass(here, coords, t);
    const before = fence.state;
    const after = fence.update({ distance, accuracy: coords.accuracy, t });
    if (after !== before) onFenceChange(before, after);
  }
  publish(t);
}

function onFailure(e: GeolocationPositionError) {
  if (e.code === 1) {
    stop();
    forget();
    nav.stopFollowing();
    set({ ...OFF, problem: "denied", center: state.center });
    return;
  }
  // 2: no location service right now. 3: just slow, keep waiting.
  if (e.code === 2) serviceDown = true;
  publish(Date.now());
}

function onFenceChange(before: FenceState, after: FenceState) {
  if (after === "outside") {
    set({
      notice: before === "inside" ? { kind: "left", text: LEFT_TEXT } : { kind: "outside", text: OUTSIDE_TEXT },
    });
  } else if (after === "inside") {
    set({ notice: before === "outside" && getNav().follow ? { kind: "entered", text: ENTERED_TEXT } : null });
  }
}

/** Compare the compass with the way the user really goes. */
function checkCompass(here: LocalPoint, coords: GeolocationCoordinates, t: number) {
  if (typeof coords.heading === "number" && !Number.isNaN(coords.heading) && (coords.speed ?? 0) > 0.7) {
    heading.course(coords.heading);
    return;
  }
  if (!courseFrom || t - courseFrom.t > 30_000) {
    courseFrom = { ...here, t };
    return;
  }
  const du = here.u - courseFrom.u;
  const dv = here.v - courseFrom.v;
  if (Math.hypot(du, dv) < Math.max(12, 1.5 * coords.accuracy)) return;
  if (steps.walking(t)) heading.course((ROAD_BEARING + (Math.atan2(dv, du) * 180) / Math.PI + 360) % 360);
  courseFrom = { ...here, t };
}

function onMotion(e: DeviceMotionEvent) {
  const a = e.accelerationIncludingGravity;
  if (a?.x == null || a.y == null || a.z == null) return;
  steps.add(Math.hypot(a.x, a.y, a.z), Date.now());
}

function onOrientation(e: DeviceOrientationEvent & { webkitCompassHeading?: number; webkitCompassAccuracy?: number }) {
  if (e.alpha == null || e.beta == null || e.gamma == null) return;
  const screenAngle = window.screen?.orientation?.angle ?? 0;
  const facing = (deviceHeading(e.alpha, e.beta, e.gamma) + screenAngle) % 360;
  if (e.type === "deviceorientationabsolute" || e.absolute) {
    heading.compass(facing, null);
    return;
  }
  heading.turn(facing);
  if (typeof e.webkitCompassHeading === "number") {
    heading.compass((e.webkitCompassHeading + screenAngle) % 360, e.webkitCompassAccuracy ?? null);
  }
}

function tick() {
  const t = Date.now();
  const still = steps.still(t);
  stillSince = still ? stillSince ?? t : null;
  if (still) {
    filter.velocity(0, 0, 0.1, t);
  } else if (steps.walking(t) && heading.value !== null && heading.trust !== "bad") {
    const direction = ((heading.value - ROAD_BEARING) * Math.PI) / 180;
    const speed = steps.speed(t);
    filter.velocity(
      speed * Math.cos(direction),
      speed * Math.sin(direction),
      heading.trust === "good" ? 0.5 : 1,
      t,
    );
  } else {
    filter.predict(t);
  }
  publish(t);
}

// ---- results ----------------------------------------------------------------

function publish(t: number) {
  if (ticker === null) return;
  const here = filter.position;
  const { dest, live } = getNav();
  listen(
    sensingPlan({
      fence: fence.state,
      distance,
      navigating: live && !!dest,
      restingMs: stillSince === null ? 0 : t - stillSince,
    }),
  );

  if (!here) {
    set({ level: serviceDown || t - runningSince > SEARCH_MS ? "unavailable" : "searching", accuracy: null });
    return;
  }

  const accuracy = filter.accuracy(t);
  const lost = plan?.mode === "watch" && t - Math.max(lastFix, runningSince) > LOST_MS;
  const level = lost ? "unavailable" : accuracyLevel(accuracy);
  const inside = fence.state === "inside";
  const nearby = inside || (fence.state === "verifying" && distance < 30);

  let found = false;
  // Point A moves only on a position good enough to start from.
  if (inside && !lost && accuracy <= USABLE_ACCURACY_M) {
    const moved = snapped ? Math.hypot(here.u - snapped.at.u, here.v - snapped.at.v) : Infinity;
    if (!snapped || moved > RESNAP_M || snapped.dest !== dest) {
      snapped = { at: here, dest, snap: snapToPath(here, dest) };
    }
    nav.setLiveStart(snapped.snap.nodeId);
    // With a destination the whole route is framed instead.
    found = !live && getNav().live && !dest;
  }

  const point = nearby ? localToMap(here.u, here.v) : null;
  const scale = unitsPerMeter(here.u, here.v);
  set({
    level,
    accuracy: Math.round(accuracy),
    fence: fence.state,
    point: point && { x: Math.round(point.x), y: Math.round(point.y) },
    radius: point && { x: Math.round(scale.x * accuracy), y: Math.round(scale.y * accuracy) },
    foot: inside && snapped ? snapped.snap.foot : null,
    facing:
      heading.value !== null && heading.trust !== "bad"
        ? // The map's right-hand side points along the road.
          Math.round((heading.value - ROAD_BEARING + 90 + 360) % 360)
        : null,
    arrived: inside && !!dest && snapped?.snap.nodeId === dest,
    center: state.center + (found ? 1 : 0),
  });
}

// ---- actions ----------------------------------------------------------------

/** iPhones only share motion data after asking; must run inside the tap. */
function askForMotion() {
  for (const name of ["DeviceMotionEvent", "DeviceOrientationEvent"] as const) {
    const type = (globalThis as Record<string, unknown>)[name] as
      | { requestPermission?: () => Promise<string> }
      | undefined;
    // Without it the app still works, on GPS alone.
    type?.requestPermission?.().catch(() => {});
  }
}

export const liveLocation = {
  /** "Use My Current Location": start, or return to it after a manual start. */
  enable() {
    if (window.isSecureContext === false) return set({ ...OFF, problem: "insecure" });
    if (!navigator.geolocation) return set({ ...OFF, problem: "unsupported" });
    nav.followLocation();
    if (state.on) {
      if (fence.state === "outside") set({ notice: { kind: "outside", text: OUTSIDE_TEXT } });
      const { center } = state;
      publish(Date.now());
      if (state.point && state.center === center) set({ center: center + 1 });
      return;
    }
    forget();
    onMap = true;
    set({ ...OFF, on: true, center: state.center });
    document.addEventListener("visibilitychange", pauseOrResume);
    askForMotion();
    start();
  },
  disable() {
    stop();
    forget();
    if (typeof document !== "undefined") document.removeEventListener("visibilitychange", pauseOrResume);
    nav.stopFollowing();
    set({ ...OFF, center: state.center });
  },
  dismissNotice() {
    set({ notice: null, problem: null });
  },
};
