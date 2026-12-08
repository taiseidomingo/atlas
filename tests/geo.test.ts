import test from "node:test";
import assert from "node:assert/strict";
import {
  CAMPUS_BOUNDARY,
  distanceToCampus,
  fromLocal,
  localToMap,
  mapToLocal,
  toLocal,
  toMapPoint,
  unitsPerMeter,
} from "@/lib/geo";
import { routingNodeById } from "@/lib/routingGraph";
import { buildingById, type BuildingId } from "@/lib/mapData";

// Surveyed in OpenStreetMap, independent of the conversion under test.
const GATE_1 = { lat: 14.4289005, lng: 120.9469637 };
const GATE_2 = { lat: 14.4282365, lng: 120.9466377 };
/** Real building centres (OpenStreetMap footprints). */
const CENTRES: [BuildingId, number, number][] = [
  ["new", 14.428725, 120.946555],
  ["gym", 14.428682, 120.946711],
  ["ctmo", 14.428388, 120.94661],
  ["old", 14.428476, 120.94705],
];

test("both gates land on their gates on the map", () => {
  for (const [id, g] of [["Gate 1", GATE_1], ["Gate 2", GATE_2]] as const) {
    const p = toMapPoint(g.lat, g.lng);
    const n = routingNodeById.get(id)!;
    assert.ok(Math.hypot(p.x - n.x, p.y - n.y) < 250, `${id}: ${p.x},${p.y}`);
  }
});

test("standing in the middle of a building shows that building", () => {
  for (const [id, lat, lng] of CENTRES) {
    const p = toMapPoint(lat, lng);
    const r = buildingById[id].rect;
    assert.ok(p.x > r.x && p.x < r.x + r.w && p.y > r.y && p.y < r.y + r.h, `${id}: ${p.x},${p.y}`);
  }
});

test("map and real positions convert back and forth", () => {
  for (const p of [{ x: 1568, y: 2408 }, { x: 5870, y: 3000 }, { x: 4000, y: 1403 }, { x: 2235, y: 3833 }]) {
    const l = mapToLocal(p.x, p.y);
    const q = localToMap(l.u, l.v);
    assert.ok(Math.hypot(p.x - q.x, p.y - q.y) < 1, JSON.stringify({ p, q }));
  }
  const g = fromLocal(40, 10);
  const l = toLocal(g.lat, g.lng);
  assert.ok(Math.abs(l.u - 40) < 0.01 && Math.abs(l.v - 10) < 0.01);
});

test("moving on the ground never moves the marker backwards", () => {
  for (let v = -40; v <= 110; v += 5) {
    for (let u = -5; u < 125; u++) assert.ok(localToMap(u + 1, v).x >= localToMap(u, v).x);
  }
  for (let v = -45; v < 115; v++) assert.ok(localToMap(40, v + 1).y >= localToMap(40, v).y);
});

test("positions far past the drawing stay on its edge", () => {
  const p = localToMap(500, 500);
  assert.ok(p.x <= 6900 && p.y <= 4492);
});

test("metres are scaled to the map where the user is", () => {
  const s = unitsPerMeter(40, 0);
  assert.ok(s.x > 45 && s.x < 90, String(s.x));
  assert.ok(s.y > 10 && s.y < 90, String(s.y));
});

test("the boundary is the real outline, not a radius", () => {
  assert.ok(CAMPUS_BOUNDARY.length > 20);
  for (const [, lat, lng] of CENTRES) assert.ok(distanceToCampus(lat, lng) < 0);
  // East section behind the Old Building is campus.
  assert.ok(distanceToCampus(14.4286, 120.9477) < 0);
  // The lot in the notch north of it is closer to the middle but outside.
  assert.ok(distanceToCampus(14.42885, 120.9474) > 0);
  // Aguinaldo Highway bus stop, about 140 m west.
  const stop = distanceToCampus(14.4283212, 120.9450065);
  assert.ok(stop > 120 && stop < 160, String(stop));
});
