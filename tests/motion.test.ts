import test from "node:test";
import assert from "node:assert/strict";
import { HeadingFilter, StepDetector, angleDifference, deviceHeading } from "@/lib/motion";

/** Feed `seconds` of accelerometer strength at 50 readings a second. */
function feed(d: StepDetector, from: number, seconds: number, signal: (s: number) => number) {
  for (let i = 0; i < seconds * 50; i++) d.add(signal(i / 50), from + i * 20);
  return from + seconds * 1000;
}
const walk = (s: number) => 9.81 + 2.5 * Math.sin(2 * Math.PI * 1.8 * s);
const held = (s: number) => 9.81 + 0.1 * Math.sin(2 * Math.PI * 7 * s);

test("walking is detected with a walking pace", () => {
  const d = new StepDetector();
  const t = feed(d, 0, 6, walk);
  assert.equal(d.walking(t), true);
  assert.equal(d.still(t), false);
  assert.ok(d.speed(t) > 1 && d.speed(t) < 1.6, String(d.speed(t)));
});

test("a phone held still counts as standing", () => {
  const d = new StepDetector();
  const t = feed(d, 0, 6, held);
  assert.equal(d.walking(t), false);
  assert.equal(d.still(t), true);
  assert.equal(d.speed(t), 0);
});

test("taking the phone out of a pocket is not walking", () => {
  const d = new StepDetector();
  let t = feed(d, 0, 3, held);
  t = feed(d, t, 0.5, (s) => 9.81 + 6 * Math.sin(2 * Math.PI * 2 * s));
  t = feed(d, t, 1, held);
  assert.equal(d.walking(t), false);
});

test("stopping is noticed within a few seconds", () => {
  const d = new StepDetector();
  const t = feed(d, 0, 6, walk);
  assert.equal(d.walking(feed(d, t, 3, held)), false);
});

test("without sensor data it claims neither walking nor standing", () => {
  const d = new StepDetector();
  assert.equal(d.still(1000), false);
  assert.equal(d.walking(1000), false);
  // Sensor went silent: old readings prove nothing.
  const t = feed(d, 0, 6, held);
  assert.equal(d.still(t + 10000), false);
});

test("angles wrap around north", () => {
  assert.equal(angleDifference(350, 10), 20);
  assert.equal(angleDifference(10, 350), -20);
});

test("heading is read with the phone flat, tilted or upright", () => {
  // alpha grows counter-clockwise, so alpha 270 is facing east.
  assert.ok(Math.abs(angleDifference(deviceHeading(270, 0, 0), 90)) < 1);
  assert.ok(Math.abs(angleDifference(deviceHeading(270, 45, 0), 90)) < 1);
  assert.ok(Math.abs(angleDifference(deviceHeading(270, 89, 0), 90)) < 1);
});

test("gyro turns are followed at once, compass noise is not", () => {
  const h = new HeadingFilter();
  h.turn(100);
  h.compass(90, null);
  h.turn(190);
  assert.ok(Math.abs(angleDifference(h.value!, 180)) < 1);
  h.compass(240, null);
  assert.ok(Math.abs(angleDifference(h.value!, 180)) < 10);
});

test("a compass that disagrees with the direction of travel is not trusted", () => {
  const h = new HeadingFilter();
  h.compass(90, null);
  assert.equal(h.trust, "unknown");
  for (let i = 0; i < 6; i++) h.course(95);
  assert.equal(h.trust, "good");
  for (let i = 0; i < 8; i++) h.course(230);
  assert.equal(h.trust, "bad");
  for (let i = 0; i < 12; i++) h.course(92);
  assert.equal(h.trust, "good");
});

test("a compass that reports itself uncalibrated is not trusted", () => {
  const h = new HeadingFilter();
  h.compass(90, 60);
  assert.equal(h.trust, "bad");
  h.compass(90, 10);
  assert.equal(h.trust, "unknown");
});
