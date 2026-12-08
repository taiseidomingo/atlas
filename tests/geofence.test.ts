import test from "node:test";
import assert from "node:assert/strict";
import { Geofence } from "@/lib/geofence";

function feed(f: Geofence, readings: [distance: number, accuracy: number][], from = 0, step = 1000) {
  readings.forEach(([distance, accuracy], i) => f.update({ distance, accuracy, t: from + i * step }));
  return f.state;
}

test("a single reading inside is not enough to confirm", () => {
  const f = new Geofence();
  assert.equal(f.state, "unknown");
  assert.equal(feed(f, [[-20, 8]]), "verifying");
  assert.equal(feed(f, [[-20, 8], [-19, 8]], 1000), "inside");
});

test("poor readings keep verifying instead of blocking", () => {
  assert.equal(feed(new Geofence(), Array(10).fill([5, 40])), "verifying");
  assert.equal(feed(new Geofence(), Array(10).fill([-5, 60])), "verifying");
});

test("someone clearly elsewhere is told straight away", () => {
  assert.equal(feed(new Geofence(), [[5000, 500]]), "outside");
});

test("someone just outside is confirmed outside after several readings", () => {
  const f = new Geofence();
  assert.equal(feed(f, [[18, 8], [18, 8]]), "verifying");
  assert.equal(feed(f, Array(8).fill([18, 8]), 2000, 1500), "outside");
});

test("New Building, on the edge: readings wandering over the line stay inside", () => {
  const f = new Geofence();
  feed(f, [[-6, 10], [-5, 10], [-6, 10]]);
  assert.equal(feed(f, [[4, 12], [9, 14], [-2, 10], [11, 15], [8, 12], [10, 12], [9, 11]], 3000), "inside");
});

test("one wild reading does not end the session", () => {
  const f = new Geofence();
  feed(f, [[-20, 8], [-20, 8], [-20, 8]]);
  assert.equal(feed(f, [[300, 10], [-20, 8], [-21, 8]], 3000), "inside");
});

test("really leaving is noticed, and coming back too", () => {
  const f = new Geofence();
  feed(f, [[-20, 8], [-20, 8], [-20, 8]]);
  assert.equal(feed(f, [[15, 8], [20, 8], [25, 8]], 3000), "inside");
  assert.equal(feed(f, [[30, 8], [35, 8], [40, 8], [45, 8], [50, 8], [55, 8]], 6000, 1500), "outside");
  assert.equal(feed(f, [[-5, 8], [-8, 8]], 20000), "outside");
  assert.equal(feed(f, [[-10, 8]], 22000), "inside");
});
