import test, { beforeEach } from "node:test";
import assert from "node:assert/strict";
import { getNav, nav } from "@/lib/navStore";
import { directionsOnDevice } from "@/lib/localDirections";

beforeEach(() => {
  nav.setStart(null);
  nav.setDest(null);
});

test("with a start, directions are shown straight away", () => {
  nav.setStart("Gate 1");
  assert.equal(directionsOnDevice("Canteen area"), "route");
  assert.equal(getNav().start, "Gate 1");
  assert.equal(getNav().dest, "Canteen area");
});

test("without a start, the user is asked where they are", () => {
  assert.equal(directionsOnDevice("Canteen area"), "pick");
  assert.equal(getNav().picking, true);
  assert.equal(getNav().dest, "Canteen area");
});

test("a live start stays live", () => {
  nav.followLocation();
  nav.setLiveStart("Gate 2");
  directionsOnDevice("Canteen area");
  assert.equal(getNav().live, true);
});
