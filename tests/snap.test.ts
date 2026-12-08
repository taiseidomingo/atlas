import test from "node:test";
import assert from "node:assert/strict";
import { mapToLocal } from "@/lib/geo";
import { snapToPath } from "@/lib/snap";
import { computePath } from "@/lib/routeGuide";
import { routingGraph, routingNodeById } from "@/lib/routingGraph";
import { buildingOfNode } from "@/lib/mapData";

test("standing on the main road snaps to the main road", () => {
  const s = snapToPath(mapToLocal(3800, 2404), null);
  assert.ok(Math.abs(s.foot.y - 2404) < 30 && Math.abs(s.foot.x - 3800) < 60, JSON.stringify(s));
  assert.ok(s.distance < 2);
});

test("the route never starts by walking back the wrong way", () => {
  // On the long walkway behind the gym, nearer its left end.
  const here = mapToLocal(3600, 1403);
  const right = routingNodeById.get(snapToPath(here, "Gate 1").nodeId)!;
  const left = routingNodeById.get(snapToPath(here, "Gate 2").nodeId)!;
  assert.ok(right.x > 3600, `toward Gate 1 from x=${right.x}`);
  assert.ok(left.x < 3600, `toward Gate 2 from x=${left.x}`);
});

test("from anywhere on campus every place can be reached", () => {
  const places = routingGraph.nodes.filter((n) => n.kind !== "junction" && !buildingOfNode(n.id));
  for (const spot of [[2000, 2404], [3900, 600], [4000, 3000], [5870, 3100], [1750, 2900], [4000, 4400]]) {
    for (const place of places) {
      const { nodeId } = snapToPath(mapToLocal(spot[0], spot[1]), place.id);
      assert.ok(nodeId === place.id || computePath(nodeId, place.id), `${spot} -> ${place.id}`);
    }
  }
});

test("the start is always outdoors", () => {
  const s = snapToPath(mapToLocal(3900, 3000), "OB-1-FACULTY");
  assert.equal(buildingOfNode(s.nodeId), null);
  assert.ok(computePath(s.nodeId, "OB-1-FACULTY"));
});
