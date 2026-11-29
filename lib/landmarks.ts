import { campusGraph } from "./graph";
import { buildingOfNode, buildings } from "./mapData";
import type { BuildingId } from "./mapData";

/**
 * Outdoor places can share a name (two "Comfort Room"s). They are told
 * apart by the building closest to them ("near the HM Building"), not by
 * their names.
 */

const outdoorNodes = campusGraph.nodes.filter((n) => n.kind !== "junction" && !buildingOfNode(n.id));

/** Building whose footprint is closest to an outdoor place. */
export function nearestBuilding(id: string): BuildingId | null {
  const n = outdoorNodes.find((m) => m.id === id);
  if (!n) return null;
  let best: BuildingId | null = null;
  let bestD = Infinity;
  for (const b of buildings) {
    const r = b.rect;
    const dx = Math.max(r.x - n.x, 0, n.x - (r.x + r.w));
    const dy = Math.max(r.y - n.y, 0, n.y - (r.y + r.h));
    const d = Math.hypot(dx, dy);
    if (d < bestD) {
      bestD = d;
      best = b.id;
    }
  }
  return best;
}

/** True when another outdoor place is shown with the same name. */
export function sharesOutdoorName(id: string, nameOf: (id: string, fallback: string) => string): boolean {
  const self = outdoorNodes.find((m) => m.id === id);
  if (!self) return false;
  const name = nameOf(id, self.name).trim().toLowerCase();
  return outdoorNodes.some((m) => m.id !== id && nameOf(m.id, m.name).trim().toLowerCase() === name);
}
