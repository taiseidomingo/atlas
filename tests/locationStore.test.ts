import test, { afterEach, beforeEach, mock } from "node:test";
import assert from "node:assert/strict";
import { fromLocal, mapToLocal } from "@/lib/geo";
import { buildingOfNode } from "@/lib/mapData";
import { getNav, nav } from "@/lib/navStore";
import { getLocation, liveLocation, sensingPlan, subscribeLocation } from "@/lib/locationStore";
import { OUTSIDE_TEXT } from "@/lib/locationText";

/** Stand-in for the phone's location service and page events. */
class FakePhone extends EventTarget {
  watches = new Map<number, [PositionCallback, PositionErrorCallback, PositionOptions]>();
  polls: [PositionCallback, PositionErrorCallback, PositionOptions][] = [];
  hidden = false;
  private id = 0;
  watchPosition = (ok: PositionCallback, fail: PositionErrorCallback, o: PositionOptions) => {
    this.watches.set(++this.id, [ok, fail, o]);
    return this.id;
  };
  clearWatch = (id: number) => void this.watches.delete(id);
  getCurrentPosition = (ok: PositionCallback, fail: PositionErrorCallback, o: PositionOptions) =>
    void this.polls.push([ok, fail, o]);

  at(u: number, v: number, accuracy: number) {
    const { lat, lng } = fromLocal(u, v);
    const position = {
      coords: { latitude: lat, longitude: lng, accuracy, heading: null, speed: null },
      timestamp: Date.now(),
    } as unknown as GeolocationPosition;
    [...this.watches.values()].forEach(([ok]) => ok(position));
    this.polls.splice(0).forEach(([ok]) => ok(position));
  }
  fail(code: number) {
    const e = { code, message: "" } as GeolocationPositionError;
    [...this.watches.values()].forEach(([, fail]) => fail(e));
    this.polls.splice(0).forEach(([, fail]) => fail(e));
  }
  /** One reading a second. */
  stay(seconds: number, u: number, v: number, accuracy: number) {
    for (let i = 0; i < seconds; i++) {
      this.at(u, v, accuracy);
      mock.timers.tick(1000);
    }
  }
  show(visible: boolean) {
    this.hidden = !visible;
    this.dispatchEvent(new Event("visibilitychange"));
  }
}

let phone: FakePhone;
const road = mapToLocal(3800, 2404);

beforeEach(() => {
  mock.timers.enable({ apis: ["setInterval", "setTimeout", "Date"], now: 1_000_000 });
  phone = new FakePhone();
  const win = new EventTarget() as EventTarget & { isSecureContext: boolean };
  win.isSecureContext = true;
  Object.defineProperty(globalThis, "navigator", { value: { geolocation: phone }, configurable: true });
  Object.defineProperty(globalThis, "window", { value: win, configurable: true });
  Object.defineProperty(globalThis, "document", { value: phone, configurable: true });
  nav.setStart(null);
  nav.setDest(null);
});
afterEach(() => {
  liveLocation.disable();
  mock.timers.reset();
});

test("nothing is read until the user asks", () => {
  assert.equal(phone.watches.size + phone.polls.length, 0);
  liveLocation.enable();
  assert.equal(phone.watches.size, 1);
  assert.equal([...phone.watches.values()][0][2].enableHighAccuracy, true);
  assert.equal(getLocation().level, "searching");
});

test("on campus: Point A is filled in, only B is left to choose", () => {
  liveLocation.enable();
  phone.stay(1, road.u, road.v, 6);
  assert.equal(getLocation().fence, "verifying");
  assert.equal(getNav().start, null);
  phone.stay(3, road.u, road.v, 6);
  assert.equal(getLocation().fence, "inside");
  assert.equal(getLocation().level, "high");
  assert.ok(getLocation().point);
  assert.ok(getNav().start && !buildingOfNode(getNav().start!));
  assert.equal(getNav().live, true);
});

test("walking moves Point A along", () => {
  liveLocation.enable();
  nav.setDest("Gate 1");
  const from = mapToLocal(1800, 2404);
  phone.stay(4, from.u, from.v, 5);
  const first = getNav().start;
  for (let s = 0; s < 35; s++) phone.stay(1, from.u + s * 1.3, from.v, 5);
  assert.notEqual(getNav().start, first);
  assert.equal(getNav().live, true);
});

test("outside campus: explained, and no start is set", () => {
  liveLocation.enable();
  phone.at(3000, 2000, 30);
  assert.equal(getLocation().fence, "outside");
  assert.equal(getLocation().notice?.text, OUTSIDE_TEXT);
  assert.equal(getLocation().point, null);
  assert.equal(getNav().start, null);
});

test("outside campus it checks rarely, then switches on by itself on arrival", () => {
  liveLocation.enable();
  phone.at(3000, 2000, 30);
  assert.equal(phone.watches.size, 0);
  mock.timers.tick(61_000);
  assert.equal(phone.polls.length, 1);
  phone.at(road.u, road.v, 8);
  for (let i = 0; i < 4; i++) {
    mock.timers.tick(1000);
    phone.at(road.u, road.v, 8);
  }
  assert.equal(getLocation().fence, "inside");
  assert.equal(getLocation().notice?.kind, "entered");
  assert.ok(getNav().live);
});

test("leaving campus pauses the live start and keeps the route", () => {
  liveLocation.enable();
  nav.setDest("Gate 1");
  phone.stay(4, road.u, road.v, 6);
  const start = getNav().start;
  for (let s = 0; s < 60; s++) phone.stay(1, -2 - s * 1.2, 0, 6);
  assert.equal(getLocation().fence, "outside");
  assert.equal(getLocation().notice?.kind, "left");
  assert.equal(getNav().dest, "Gate 1");
  assert.ok(getNav().start && start);
});

test("a poor reading is shown as poor and never becomes the start", () => {
  liveLocation.enable();
  phone.stay(10, road.u, road.v, 60);
  assert.equal(getLocation().level, "low");
  assert.equal(getNav().start, null);
});

test("refused permission is reported and everything stops; trying again works", () => {
  liveLocation.enable();
  phone.fail(1);
  assert.equal(getLocation().problem, "denied");
  assert.equal(getLocation().on, false);
  assert.equal(phone.watches.size, 0);
  liveLocation.enable();
  assert.equal(getLocation().problem, null);
  assert.equal(phone.watches.size, 1);
});

test("no service: unavailable, and it recovers when a reading arrives", () => {
  liveLocation.enable();
  phone.fail(2);
  assert.equal(getLocation().level, "unavailable");
  phone.stay(4, road.u, road.v, 6);
  assert.equal(getLocation().level, "high");
});

test("a slow first fix is still searching, not failure", () => {
  liveLocation.enable();
  mock.timers.tick(20_000);
  phone.fail(3);
  assert.equal(getLocation().level, "searching");
  mock.timers.tick(40_000);
  assert.equal(getLocation().level, "unavailable");
});

test("losing the signal is admitted", () => {
  liveLocation.enable();
  phone.stay(4, road.u, road.v, 6);
  mock.timers.tick(50_000);
  assert.equal(getLocation().level, "low");
  mock.timers.tick(30_000);
  assert.equal(getLocation().level, "unavailable");
});

test("nothing runs while the app is in the background", () => {
  liveLocation.enable();
  phone.stay(4, road.u, road.v, 6);
  phone.show(false);
  assert.equal(phone.watches.size, 0);
  mock.timers.tick(30_000);
  assert.equal(phone.watches.size + phone.polls.length, 0);
  phone.show(true);
  assert.equal(phone.watches.size, 1);
});

test("switching off stops readings and removes the marker", () => {
  liveLocation.enable();
  phone.stay(4, road.u, road.v, 6);
  liveLocation.disable();
  assert.equal(phone.watches.size, 0);
  assert.equal(getLocation().point, null);
  assert.equal(getNav().live, false);
});

test("a start picked by hand stays, and one tap returns to the location", () => {
  liveLocation.enable();
  phone.stay(4, road.u, road.v, 6);
  nav.setStart("Benches");
  phone.stay(10, road.u, road.v, 6);
  assert.equal(getNav().start, "Benches");
  liveLocation.enable();
  assert.equal(getNav().live, true);
  assert.notEqual(getNav().start, "Benches");
});

test("phones without location, or insecure pages, get a clear reason", () => {
  Object.defineProperty(globalThis, "navigator", { value: {}, configurable: true });
  liveLocation.enable();
  assert.equal(getLocation().problem, "unsupported");
  (globalThis.window as unknown as { isSecureContext: boolean }).isSecureContext = false;
  liveLocation.enable();
  assert.equal(getLocation().problem, "insecure");
});

test("battery: full rate on a route, slow checks at rest or away", () => {
  const base = { fence: "inside" as const, distance: -20, navigating: false, restingMs: 0 };
  assert.deepEqual(sensingPlan({ ...base, navigating: true, restingMs: 90_000 }), { mode: "watch", maximumAge: 0 });
  assert.deepEqual(sensingPlan(base), { mode: "watch", maximumAge: 3000 });
  assert.equal(sensingPlan({ ...base, restingMs: 60_000 }).mode, "poll");
  assert.deepEqual(sensingPlan({ ...base, fence: "outside", distance: 2000 }), {
    mode: "poll",
    every: 60_000,
    precise: false,
  });
  assert.equal(sensingPlan({ ...base, fence: "outside", distance: 20 }).mode, "watch");
});

test("the map goes to the user when the location is found or asked for again", () => {
  liveLocation.enable();
  const before = getLocation().center;
  phone.stay(4, road.u, road.v, 6);
  assert.equal(getLocation().center, before + 1);
  phone.stay(10, road.u, road.v, 6);
  assert.equal(getLocation().center, before + 1, "not on every reading");
  liveLocation.enable();
  assert.equal(getLocation().center, before + 2);
  assert.equal(getNav().focus, null, "no pin is left behind where the user was");
});

test("closing a message keeps the location running", () => {
  liveLocation.enable();
  phone.at(3000, 2000, 30);
  liveLocation.dismissNotice();
  assert.equal(getLocation().notice, null);
  assert.equal(getLocation().on, true);
});

test("the permission message can be closed", () => {
  liveLocation.enable();
  phone.fail(1);
  liveLocation.dismissNotice();
  assert.equal(getLocation().problem, null);
});

test("leaving the map page stops readings; coming back resumes them", () => {
  const leave = subscribeLocation(() => {});
  liveLocation.enable();
  phone.stay(5, road.u, road.v, 6);
  leave();
  assert.equal(phone.watches.size, 0);
  const again = subscribeLocation(() => {});
  assert.equal(phone.watches.size, 1);
  assert.equal(getNav().live, true);
  again();
});
