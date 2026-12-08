/**
 * Real-world coordinates of the campus, and the conversion between GPS and
 * the hand-drawn campus map. Everything here is plain data and arithmetic,
 * so it works with no connection.
 *
 * Gates, buildings and the boundary come from OpenStreetMap (relation
 * 13298936, © OpenStreetMap contributors, ODbL).
 *
 * The campus map is a schematic: its buildings are in the right order but not
 * to scale (the Old Building is about 47 m deep and drawn as if it were 19 m).
 * One rotate-and-scale therefore can't place a GPS point correctly. Instead a
 * position is measured in metres from Gate 2, along the road to Gate 1 (u)
 * and across it, positive to the east (v), then looked up in a grid of
 * building edges whose place is known both on the ground and on the map.
 */

export interface LatLng {
  lat: number;
  lng: number;
}
/** Metres from Gate 2: u toward Gate 1, v across the road to the east. */
export interface LocalPoint {
  u: number;
  v: number;
}
export interface MapPoint {
  x: number;
  y: number;
}

const GATE_1: LatLng = { lat: 14.4289005, lng: 120.9469637 };
const GATE_2: LatLng = { lat: 14.4282365, lng: 120.9466377 };

/** Campus outline as [lat, lng] corners; the last one joins the first. */
export const CAMPUS_BOUNDARY: readonly (readonly [number, number])[] = [
  [14.4289454, 120.9477962], [14.4286320, 120.9474596], [14.4287055, 120.9473555],
  [14.4288866, 120.9469938], [14.4289005, 120.9469637], [14.4290523, 120.9466373],
  [14.4290186, 120.9466218], [14.4287458, 120.9464960], [14.4284752, 120.9463713],
  [14.4284701, 120.9463689], [14.4284175, 120.9463447], [14.4284099, 120.9463412],
  [14.4283643, 120.9463201], [14.4283586, 120.9463175], [14.4283254, 120.9463934],
  [14.4282365, 120.9466377], [14.4282207, 120.9466796], [14.4281826, 120.9468063],
  [14.4281220, 120.9470275], [14.4281148, 120.9470835], [14.4281213, 120.9471492],
  [14.4281405, 120.9473094], [14.4282511, 120.9473351], [14.4282454, 120.9473615],
  [14.4282327, 120.9474195], [14.4282296, 120.9474336], [14.4282008, 120.9475658],
  [14.4281985, 120.9475752], [14.4282142, 120.9475874], [14.4283165, 120.9477722],
  [14.4284460, 120.9478856], [14.4285233, 120.9479331], [14.4286078, 120.9479540],
  [14.4286863, 120.9479499], [14.4287629, 120.9479271], [14.4288870, 120.9478439],
];

const M_PER_DEG_LAT = 110574;
const M_PER_DEG_LNG = 111320 * Math.cos((GATE_2.lat * Math.PI) / 180);

const road = {
  e: (GATE_1.lng - GATE_2.lng) * M_PER_DEG_LNG,
  n: (GATE_1.lat - GATE_2.lat) * M_PER_DEG_LAT,
};
const roadLength = Math.hypot(road.e, road.n);
const along = { e: road.e / roadLength, n: road.n / roadLength };

/** Compass direction of the road from Gate 2 to Gate 1, in degrees. */
export const ROAD_BEARING = (Math.atan2(along.e, along.n) * 180) / Math.PI;

export function toLocal(lat: number, lng: number): LocalPoint {
  const e = (lng - GATE_2.lng) * M_PER_DEG_LNG;
  const n = (lat - GATE_2.lat) * M_PER_DEG_LAT;
  return { u: e * along.e + n * along.n, v: e * along.n - n * along.e };
}

export function fromLocal(u: number, v: number): LatLng {
  const e = u * along.e + v * along.n;
  const n = u * along.n - v * along.e;
  return { lat: GATE_2.lat + n / M_PER_DEG_LAT, lng: GATE_2.lng + e / M_PER_DEG_LNG };
}

type Knots = readonly (readonly [metres: number, units: number])[];

const NEW_BUILDING: Knots = [[-3, 1236], [11.4, 1784], [77.6, 6136], [82, 6556]];
const CTMO_GYM_SMART: Knots = [[-1, 1400], [26.5, 2664], [72, 5568], [81.4, 6500]];
const OLD_BUILDING: Knots = [[0, 1236], [12.3, 2380], [74, 5792], [81.4, 6556]];

/** Rows from west (top of the map) to east; x positions along each row. */
const ROWS: readonly { v: number; y: number; x: Knots }[] = [
  { v: -39, y: 96, x: NEW_BUILDING },
  { v: -21, y: 1220, x: NEW_BUILDING },
  { v: -18, y: 1452, x: CTMO_GYM_SMART },
  { v: -2, y: 2352, x: CTMO_GYM_SMART },
  { v: 0, y: 2402, x: [[0, 1236], [26.5, 2664], [72, 5568], [81.4, 6556]] },
  { v: 3, y: 2508, x: OLD_BUILDING },
  { v: 50, y: 3732, x: OLD_BUILDING },
  { v: 54, y: 3830, x: OLD_BUILDING },
  // The east section is not drawn: it is squeezed into the bottom of the map.
  { v: 112, y: 4480, x: [[0, 1236], [36, 2400], [125, 6400]] },
];

/** The drawn part of the campus map. */
const DRAWN = { x0: 1120, y0: 24, x1: 6900, y1: 4492 };

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

/** Straight-line interpolation, continuing the end segments outward. */
function interpolate(at: number, xs: (i: number) => number, ys: (i: number) => number, count: number) {
  let i = 0;
  while (i < count - 2 && at > xs(i + 1)) i++;
  return ys(i) + ((at - xs(i)) / (xs(i + 1) - xs(i))) * (ys(i + 1) - ys(i));
}

const onRow = (k: Knots, u: number) => interpolate(u, (i) => k[i][0], (i) => k[i][1], k.length);

function rawX(u: number, v: number): number {
  const at = clamp(v, ROWS[0].v, ROWS[ROWS.length - 1].v);
  return interpolate(at, (i) => ROWS[i].v, (i) => onRow(ROWS[i].x, u), ROWS.length);
}
const rawY = (v: number) => interpolate(v, (i) => ROWS[i].v, (i) => ROWS[i].y, ROWS.length);

export function localToMap(u: number, v: number): MapPoint {
  return { x: clamp(rawX(u, v), DRAWN.x0, DRAWN.x1), y: clamp(rawY(v), DRAWN.y0, DRAWN.y1) };
}

export function toMapPoint(lat: number, lng: number): MapPoint {
  const { u, v } = toLocal(lat, lng);
  return localToMap(u, v);
}

/** Where a spot on the campus map is on the ground. */
export function mapToLocal(x: number, y: number): LocalPoint {
  const v = interpolate(y, (i) => ROWS[i].y, (i) => ROWS[i].v, ROWS.length);
  let lo = -200;
  let hi = 300;
  // x always grows with u, so halving the range finds the one match.
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2;
    if (rawX(mid, v) < x) lo = mid;
    else hi = mid;
  }
  return { u: (lo + hi) / 2, v };
}

/** Map units per metre around a position, for drawing the accuracy area. */
export function unitsPerMeter(u: number, v: number): MapPoint {
  const reach = 8;
  return {
    x: (rawX(u + reach, v) - rawX(u - reach, v)) / (2 * reach),
    y: (rawY(v + reach) - rawY(v - reach)) / (2 * reach),
  };
}

const ring = CAMPUS_BOUNDARY.map(([lat, lng]) => toLocal(lat, lng));

/** Metres to the campus boundary: negative inside, positive outside. */
export function distanceToCampusLocal({ u, v }: LocalPoint): number {
  let inside = false;
  let nearest = Infinity;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[j];
    const b = ring[i];
    if (a.v > v !== b.v > v && u < ((b.u - a.u) * (v - a.v)) / (b.v - a.v) + a.u) inside = !inside;
    const du = b.u - a.u;
    const dv = b.v - a.v;
    const t = clamp(((u - a.u) * du + (v - a.v) * dv) / (du * du + dv * dv), 0, 1);
    nearest = Math.min(nearest, Math.hypot(u - a.u - t * du, v - a.v - t * dv));
  }
  return inside ? -nearest : nearest;
}

export function distanceToCampus(lat: number, lng: number): number {
  return distanceToCampusLocal(toLocal(lat, lng));
}
