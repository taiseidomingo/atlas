import test from "node:test";
import assert from "node:assert/strict";
import { PositionFilter, accuracyLevel } from "@/lib/positionFilter";

/** Repeatable noise: a small seeded generator, normally distributed. */
function noise(seed: number) {
  const next = () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return (seed + 1) / 4294967297;
  };
  return () => Math.sqrt(-2 * Math.log(next())) * Math.cos(2 * Math.PI * next());
}

test("accuracy is graded by its size, not by GPS being on", () => {
  assert.equal(accuracyLevel(3), "high");
  assert.equal(accuracyLevel(10), "high");
  assert.equal(accuracyLevel(11), "moderate");
  assert.equal(accuracyLevel(25), "moderate");
  assert.equal(accuracyLevel(26), "low");
});

test("a noisy walk comes out smoother and closer to the truth", () => {
  const n = noise(7);
  const f = new PositionFilter();
  let raw = 0;
  let filtered = 0;
  let count = 0;
  for (let s = 0; s <= 60; s++) {
    const truth = { u: s * 1.2, v: 0 };
    const r = { u: truth.u + n() * 5, v: truth.v + n() * 5 };
    f.fix({ ...r, accuracy: 8, t: s * 1000 });
    if (s < 10) continue;
    raw += Math.hypot(r.u - truth.u, r.v - truth.v);
    filtered += Math.hypot(f.position!.u - truth.u, f.position!.v - truth.v);
    count++;
  }
  assert.ok(filtered / count < 0.7 * (raw / count), `${filtered / count} vs ${raw / count}`);
});

test("standing still, the marker settles instead of wandering", () => {
  const n = noise(3);
  const f = new PositionFilter();
  let travelled = 0;
  let before = { u: 0, v: 0 };
  for (let s = 0; s <= 60; s++) {
    f.velocity(0, 0, 0.1, s * 1000);
    f.fix({ u: n() * 5, v: n() * 5, accuracy: 8, t: s * 1000 });
    if (s > 20) travelled += Math.hypot(f.position!.u - before.u, f.position!.v - before.v);
    before = f.position!;
  }
  assert.ok(travelled / 40 < 0.5, `${travelled / 40} m per second`);
  assert.ok(Math.hypot(before.u, before.v) < 3);
});

test("a sudden impossible jump is ignored", () => {
  const f = new PositionFilter();
  for (let s = 0; s < 10; s++) f.fix({ u: s, v: 0, accuracy: 6, t: s * 1000 });
  assert.equal(f.fix({ u: 150, v: 90, accuracy: 6, t: 10000 }), "rejected");
  assert.ok(f.position!.u < 15);
  assert.equal(f.fix({ u: 11, v: 0, accuracy: 6, t: 11000 }), "accepted");
});

test("if the new place keeps being reported, it is believed", () => {
  const f = new PositionFilter();
  for (let s = 0; s < 10; s++) f.fix({ u: 0, v: 0, accuracy: 6, t: s * 1000 });
  const results = [0, 1, 2].map((i) => f.fix({ u: 100 + i, v: 50, accuracy: 6, t: 10000 + i * 1000 }));
  assert.deepEqual(results, ["rejected", "rejected", "reset"]);
  assert.ok(Math.abs(f.position!.u - 102) < 1);
});

test("a vague Wi-Fi or cell reading does not disturb a good GPS position", () => {
  const f = new PositionFilter();
  for (let s = 0; s < 10; s++) f.fix({ u: 20, v: 5, accuracy: 5, t: s * 1000 });
  f.fix({ u: 60, v: 40, accuracy: 80, t: 10000 });
  assert.ok(Math.hypot(f.position!.u - 20, f.position!.v - 5) < 1);
  assert.ok(f.accuracy(10000) <= 10);
});

test("steps and compass carry the position through a GPS gap", () => {
  const f = new PositionFilter();
  for (let s = 0; s < 10; s++) f.fix({ u: s * 1.2, v: 0, accuracy: 5, t: s * 1000 });
  for (let s = 10; s < 18; s++) f.velocity(1.2, 0, 0.5, s * 1000);
  assert.ok(Math.abs(f.position!.u - 17 * 1.2) < 4, String(f.position!.u));
});

test("without GPS or sensors the marker stops, and the stated error grows", () => {
  const f = new PositionFilter();
  for (let s = 0; s < 10; s++) f.fix({ u: s * 1.2, v: 0, accuracy: 5, t: s * 1000 });
  const fresh = f.accuracy(9000);
  f.predict(60000);
  assert.ok(f.position!.u < 25, String(f.position!.u));
  assert.ok(f.accuracy(60000) > fresh + 15);
});

test("no position before the first reading", () => {
  const f = new PositionFilter();
  f.predict(1000);
  f.velocity(1, 1, 0.5, 2000);
  assert.equal(f.position, null);
});

test("a good satellite fix replaces a vague first estimate at once", () => {
  const f = new PositionFilter();
  f.fix({ u: 60, v: 40, accuracy: 100, t: 0 });
  f.fix({ u: 20, v: 5, accuracy: 6, t: 1000 });
  assert.ok(Math.hypot(f.position!.u - 20, f.position!.v - 5) < 3);
  assert.ok(f.accuracy(1000) <= 6);
});

test("standing still between spaced-out readings does not inflate the error", () => {
  const f = new PositionFilter();
  f.fix({ u: 0, v: 0, accuracy: 6, t: 0 });
  for (let s = 1; s <= 20; s++) f.velocity(0, 0, 0.1, s * 1000);
  assert.ok(f.accuracy(20000) <= 6);
});

test("after a long silence the next reading is taken as it is", () => {
  const f = new PositionFilter();
  f.fix({ u: 2000, v: 2000, accuracy: 8, t: 0 });
  assert.equal(f.fix({ u: 40, v: 0, accuracy: 8, t: 60000 }), "reset");
  assert.ok(Math.abs(f.position!.u - 40) < 1);
});
