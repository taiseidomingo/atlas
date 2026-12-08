import { mapToLocal, type LocalPoint, type MapPoint } from "./geo";
import { METERS_PER_PIXEL, type GraphNode } from "./graph";
import { buildingOfNode } from "./mapData";
import { computePath } from "./routeGuide";
import { routingGraph, routingNodeById } from "./routingGraph";

/**
 * Connects a GPS position to the walkways, so the existing router can start
 * from it. GPS can't tell floors apart, so only outdoor walkways are used.
 */

interface Walkway {
  a: GraphNode;
  b: GraphNode;
  /** The two ends on the ground, in metres. */
  from: LocalPoint;
  to: LocalPoint;
}

function connectedOutdoorPaths(): Walkway[] {
  const edges = routingGraph.edges.filter((e) => !buildingOfNode(e.from) && !buildingOfNode(e.to));
  const next = new Map<string, string[]>();
  const link = (a: string, b: string) => next.set(a, [...(next.get(a) ?? []), b]);
  edges.forEach((e) => {
    link(e.from, e.to);
    link(e.to, e.from);
  });
  const seen = new Set(["Gate 1"]);
  const queue = ["Gate 1"];
  while (queue.length) {
    for (const id of next.get(queue.pop()!) ?? []) {
      if (seen.has(id)) continue;
      seen.add(id);
      queue.push(id);
    }
  }
  return edges
    .filter((e) => seen.has(e.from))
    .map((e) => {
      const a = routingNodeById.get(e.from)!;
      const b = routingNodeById.get(e.to)!;
      return { a, b, from: mapToLocal(a.x, a.y), to: mapToLocal(b.x, b.y) };
    });
}

const walkways = connectedOutdoorPaths();

export interface Snap {
  /** Where the route starts. */
  nodeId: string;
  /** Nearest spot on a walkway, on the campus map. */
  foot: MapPoint;
  /** Metres from the user to that spot. */
  distance: number;
}

export function snapToPath(p: LocalPoint, destId: string | null): Snap {
  let best = walkways[0];
  let bestT = 0;
  let bestD = Infinity;
  for (const w of walkways) {
    const du = w.to.u - w.from.u;
    const dv = w.to.v - w.from.v;
    const length2 = du * du + dv * dv;
    const along = length2 === 0 ? 0 : ((p.u - w.from.u) * du + (p.v - w.from.v) * dv) / length2;
    const t = Math.min(1, Math.max(0, along));
    const d = Math.hypot(p.u - w.from.u - t * du, p.v - w.from.v - t * dv);
    if (d < bestD) {
      best = w;
      bestT = t;
      bestD = d;
    }
  }
  const { a, b } = best;
  const foot = { x: a.x + bestT * (b.x - a.x), y: a.y + bestT * (b.y - a.y) };

  // Start at the end of this walkway that is on the way, or the nearer one.
  const cost = (n: GraphNode) => {
    const walk = Math.hypot(n.x - foot.x, n.y - foot.y) * METERS_PER_PIXEL;
    if (!destId || n.id === destId) return walk;
    return walk + (computePath(n.id, destId)?.distance ?? Infinity);
  };
  return { nodeId: cost(a) <= cost(b) ? a.id : b.id, foot, distance: bestD };
}
