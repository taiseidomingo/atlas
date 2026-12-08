import test, { beforeEach } from "node:test";
import assert from "node:assert/strict";
import { getNav, nav, onStartConfirmed } from "@/lib/navStore";

beforeEach(() => {
  nav.setStart(null);
  nav.setDest(null);
  nav.clear();
});

test("the detected location becomes Point A, and choosing B completes the route", () => {
  nav.followLocation();
  nav.setLiveStart("C1");
  assert.equal(getNav().start, "C1");
  assert.equal(getNav().live, true);
  const frames = getNav().routeNonce;
  nav.setDest("Gate 1");
  assert.equal(getNav().start, "C1");
  assert.equal(getNav().live, true);
  assert.equal(getNav().routeNonce, frames + 1);
});

test("Point A follows the user without moving the map view each time", () => {
  nav.followLocation();
  nav.setDest("Gate 1");
  nav.setLiveStart("C1");
  const { routeNonce, focus } = getNav();
  nav.setLiveStart("C2");
  assert.equal(getNav().start, "C2");
  assert.equal(getNav().routeNonce, routeNonce);
  assert.equal(getNav().focus, focus);
});

test("GPS never overwrites a start chosen by hand", () => {
  nav.followLocation();
  nav.setLiveStart("C1");
  nav.setStart("Gate 2");
  assert.equal(getNav().live, false);
  nav.setLiveStart("C2");
  assert.equal(getNav().start, "Gate 2");
  nav.followLocation();
  nav.setLiveStart("C2");
  assert.equal(getNav().start, "C2");
});

test("picking a start on the map also takes over from GPS", () => {
  nav.followLocation();
  nav.setLiveStart("C1");
  nav.beginPick(null);
  nav.setLiveStart("C2");
  assert.equal(getNav().picking, true, "moving must not cancel the pick");
  nav.pick("Benches");
  nav.confirmPick();
  nav.setLiveStart("C3");
  assert.equal(getNav().start, "Benches");
});

test("using the location while asked 'where are you now?' answers the question", () => {
  const confirmed: string[] = [];
  const off = onStartConfirmed((id) => confirmed.push(id));
  nav.beginPick("Gate 1");
  nav.followLocation();
  nav.setLiveStart("C1");
  off();
  assert.equal(getNav().picking, false);
  assert.equal(getNav().dest, "Gate 1");
  assert.deepEqual(confirmed, ["C1"]);
});

test("standing at the destination keeps the destination", () => {
  nav.followLocation();
  nav.setDest("Gate 1");
  nav.setLiveStart("C1");
  nav.setLiveStart("Gate 1");
  assert.equal(getNav().dest, "Gate 1");
  assert.notEqual(getNav().start, "Gate 1");
});

test("a route from the live start keeps following, one from elsewhere does not", () => {
  nav.followLocation();
  nav.setLiveStart("C1");
  nav.setLiveStart("C2");
  nav.showRoute("C2", "Gate 1");
  assert.equal(getNav().start, "C2");
  assert.equal(getNav().live, true);
  nav.showRoute("Gate 2", "Gate 1");
  assert.equal(getNav().start, "Gate 2");
  assert.equal(getNav().live, false);
});

test("ending the route keeps the live start for the next one", () => {
  nav.followLocation();
  nav.setLiveStart("C1");
  nav.setDest("Gate 1");
  nav.clear();
  assert.equal(getNav().dest, null);
  assert.equal(getNav().start, "C1");
  assert.equal(getNav().live, true);
});

test("switching the location off leaves the route where it was", () => {
  nav.followLocation();
  nav.setLiveStart("C1");
  nav.setDest("Gate 1");
  nav.stopFollowing();
  assert.equal(getNav().start, "C1");
  assert.equal(getNav().live, false);
  nav.setLiveStart("C2");
  assert.equal(getNav().start, "C1");
});

test("swapping A and B turns the start into a fixed place", () => {
  nav.followLocation();
  nav.setLiveStart("C1");
  nav.setDest("Gate 1");
  nav.swap();
  nav.setLiveStart("C2");
  assert.equal(getNav().start, "Gate 1");
  assert.equal(getNav().dest, "C1");
});

test("asking for the location again during a pick answers with it", () => {
  nav.followLocation();
  nav.setLiveStart("C1");
  nav.beginPick("Gate 1");
  nav.followLocation();
  assert.equal(getNav().picking, false);
  assert.equal(getNav().start, "C1");
  assert.equal(getNav().live, true);
});

test("a late GPS fix does not snatch away a spot the user just tapped", () => {
  nav.followLocation();
  nav.beginPick(null);
  nav.pick("Benches");
  nav.setLiveStart("C1");
  assert.equal(getNav().candidate, "Benches");
  nav.confirmPick();
  assert.equal(getNav().start, "Benches");
});

test("choosing the location after tapping a spot drops the tapped spot", () => {
  nav.beginPick("Gate 1");
  nav.pick("Benches");
  nav.followLocation();
  nav.setLiveStart("C1");
  assert.equal(getNav().start, "C1");
  assert.equal(getNav().picking, false);
});
