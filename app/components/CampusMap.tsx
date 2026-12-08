"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
} from "react";
import styles from "./CampusMap.module.css";
import ZoomPan, {
  useMapScale,
  type Insets,
  type MapFrame,
  type MapWidth,
  type MapToggle,
  type ZoomTarget,
} from "./ZoomPan";
import { FixedStartOnly, UserLocationMarker } from "./LocationUI";
import { getLocation, useLocationCenter } from "@/lib/locationStore";
import campusMap01 from "../assets/ATLAS-map-01.png";
import campusMap02 from "../assets/ATLAS-map-02.png";
import campusMap03 from "../assets/ATLAS-map-03.png";
import campusMap05 from "../assets/ATLAS-map-05.png";
import campusMap06 from "../assets/ATLAS-map-06.png";
import campusMap07 from "../assets/ATLAS-map-07.png";
import campusMap08 from "../assets/ATLAS-map-08.png";
import campusMap09 from "../assets/ATLAS-map-09.png";
import campusMap10 from "../assets/ATLAS-map-10.png";
import campusMap11 from "../assets/ATLAS-map-11.png";
import campusMap04 from "../assets/ATLAS-map-04.png";
import campusMap12 from "../assets/ATLAS-map-12.png";
import campusMap13 from "../assets/ATLAS-map-13.png";
import campusMap14 from "../assets/ATLAS-map-14.png";
import campusMap15 from "../assets/ATLAS-map-15.png";
import campusMap16 from "../assets/ATLAS-map-16.png";
import { campusGraph } from "@/lib/graph";
import { routingGraph, routingNodeById } from "@/lib/routingGraph";
import { computePath } from "@/lib/routeGuide";
import {
  buildingById,
  buildingOfNode,
  buildings,
  campusShapes,
  CAMPUS_VIEWBOX,
  planPoint,
  planRect,
  planViewBox,
} from "@/lib/mapData";
import type { BuildingId, CampusShape, PlanRoom, Rect } from "@/lib/mapData";
import {
  buildingDisplayName,
  buildingNameKey,
  displayName,
  fitMapLabel,
  floorDisplayName,
  floorNameKey,
  syntheticRoomNameKey,
} from "@/lib/locationNames";
import { useMobileUi } from "@/lib/useMobileUi";

type Phase = "campus" | "in" | "building" | "out";
type Pt = { x: number; y: number };
type BuilderPoint = {
  id: number;
  mapKey: string;
  label: string;
  x: number;
  y: number;
  displayX: number;
  displayY: number;
};
type BuilderCoordinates = {
  x: number;
  y: number;
  displayX: number;
  displayY: number;
};
type AdminNameItem = {
  id: string;
  kind: "building" | "floor" | "room" | "area";
  name: string;
  fallbackName: string;
  context: string;
  buildingId?: BuildingId;
  floor?: number;
  nodeId?: string;
};

const nodeById = routingNodeById;

const indoorImages: Record<
  string,
  { src: string; width: number; height: number; rotate?: boolean }
> = {
  "old-1": { src: campusMap02.src, width: 1365, height: 768 },
  "old-2": { src: campusMap03.src, width: 1365, height: 768 },
  "old-3": { src: campusMap04.src, width: 1365, height: 768 },
  ctmo: { src: campusMap07.src, width: 1365, height: 768 },
  gym: { src: campusMap08.src, width: 1365, height: 768 },
  "cl-n": { src: campusMap06.src, width: 1365, height: 768 },
  "cl-s": { src: campusMap05.src, width: 1365, height: 768 },
  "hm-1": { src: campusMap09.src, width: 1365, height: 768 },
  "hm-2": { src: campusMap10.src, width: 1365, height: 768 },
  "hm-3": { src: campusMap11.src, width: 1365, height: 768 },
};

function rotateOldRect(rect: Rect): Rect {
  return {
    x: 1365 - (rect.y + rect.h),
    y: rect.x,
    w: rect.h,
    h: rect.w,
  };
}

function hotspotRect(
  xPercent: number,
  yPercent: number,
  widthPercent: number,
  heightPercent: number,
  mapWidth = 1365,
  mapHeight = 768,
): Rect {
  return {
    x: (xPercent / 100) * mapWidth,
    y: (yPercent / 100) * mapHeight,
    w: (widthPercent / 100) * mapWidth,
    h: (heightPercent / 100) * mapHeight,
  };
}

function imageRoomRect(
  buildingId: BuildingId,
  floorNumber: number,
  roomId: string,
): Rect | null {
  if (buildingId === "ctmo") {
    const xPercent: Record<string, number> = {
      "ctmo-1": 13.7,
      "ctmo-2": 28.4,
      "ctmo-3": 43.0,
      "ctmo-gad": 57.6,
      "ctmo-res": 72.2,
    };
    return xPercent[roomId] === undefined
      ? null
      : hotspotRect(xPercent[roomId], 19.7, 14.1, 58.0);
  }
  if (buildingId === "cl-n" || buildingId === "cl-s") {
    const north = buildingId === "cl-n";
    if (roomId === "stairs") {
      return hotspotRect(north ? 92.3 : 92.7, north ? 48.2 : 46.9, 6.6, 18.9);
    }
    const start = north ? 5 : 1;
    const roomNumber = Number(roomId.split("-").pop());
    if (!Number.isInteger(roomNumber)) return null;
    const index = roomNumber - start;
    const xPercent = (north ? 3.7 : 4.1) + (3 - index) * 20.9;
    return hotspotRect(xPercent, north ? 27.9 : 26.7, 20.0, 38.0);
  }
  if (buildingId === "hm" && floorNumber >= 1 && floorNumber <= 3) {
    if (roomId === `stairs-${floorNumber}`) {
      const stairCoordinates: Record<number, [number, number]> = {
        1: [65.3, 60.7],
        2: [66.4, 67.8],
        3: [64.9, 67.8],
      };
      return hotspotRect(
        stairCoordinates[floorNumber][0],
        stairCoordinates[floorNumber][1],
        23.2,
        25.8,
      );
    }
    const number = Number(roomId.split("-").pop());
    const index = (number % 100) - 1;
    const floorCoordinates: Record<
      number,
      { left: number; right: number; y: number }
    > = {
      1: { left: 10.0, right: 50.3, y: 6.9 },
      2: { left: 11.2, right: 51.4, y: 14.1 },
      3: { left: 9.6, right: 49.7, y: 14.1 },
    };
    const coordinates = floorCoordinates[floorNumber];
    return hotspotRect(
      index === 0 ? coordinates.right : coordinates.left,
      coordinates.y,
      38.8,
      47.7,
    );
  }
  if (buildingId === "gym") {
    const gymRooms: Record<string, [number, number, number, number]> = {
      stage: [19.4, 19.7, 61.1, 35.0],
      cr: [19.4, 61.4, 14.9, 17.3],
      dmst: [34.9, 61.2, 14.9, 17.3],
      osd: [50.3, 61.3, 14.9, 17.3],
      fitting: [65.7, 61.0, 14.9, 17.3],
    };
    const rect = gymRooms[roomId];
    return rect ? hotspotRect(rect[0], rect[1], rect[2], rect[3]) : null;
  }
  if (
    buildingId === "old" &&
    floorNumber === 2 &&
    (roomId === "cl-n" || roomId === "cl-s")
  ) {
    return rotateOldRect(
      roomId === "cl-n"
        ? { x: 52, y: 326, w: 130, h: 105 }
        : { x: 52, y: 955, w: 130, h: 108 },
    );
  }
  if (buildingId === "old" && floorNumber === 2) {
    const rooms: Record<string, Rect> = {
      "function-ext": { x: 20, y: 615, w: 32, h: 150 },
      function: { x: 52, y: 440, w: 200, h: 325 },
      faculty: { x: 509, y: 326, w: 84, h: 250 },
      library: { x: 660, y: 326, w: 87, h: 410 },
      stock1: { x: 686, y: 738, w: 61, h: 58 },
      stock2: { x: 686, y: 802, w: 61, h: 56 },
      classroom: { x: 686, y: 863, w: 61, h: 100 },
      org: { x: 576, y: 964, w: 171, h: 100 },
    };
    const rect = rooms[roomId];
    return rect ? rotateOldRect(rect) : null;
  }
  if (buildingId === "old" && floorNumber === 1) {
    const rooms: Record<string, Rect> = {
      chemistry: { x: 181, y: 280, w: 97, h: 115 },
      health: { x: 280, y: 280, w: 102, h: 115 },
      biology: { x: 385, y: 280, w: 102, h: 115 },
      clinic: { x: 552, y: 280, w: 71, h: 110 },
      "student-gov": { x: 647, y: 389, w: 88, h: 58 },
      "stock-a": { x: 40, y: 730, w: 89, h: 57 },
      "stock-b": { x: 40, y: 514, w: 89, h: 57 },
      "stock-c": { x: 131, y: 729, w: 52, h: 114 },
      "stock-d": { x: 130, y: 459, w: 51, h: 111 },
      "stock-e": { x: 633, y: 333, w: 102, h: 52 },
      "stock-f": { x: 633, y: 276, w: 102, h: 55 },
      "rm-119": { x: 182, y: 459, w: 99, h: 52 },
      "rm-118": { x: 182, y: 514, w: 99, h: 55 },
      "rm-115": { x: 339, y: 459, w: 101, h: 57 },
      "rm-114": { x: 339, y: 518, w: 101, h: 55 },
      tv: { x: 440, y: 459, w: 53, h: 114 },
      radio: { x: 440, y: 731, w: 53, h: 114 },
      "hm-lab": { x: 9, y: 584, w: 171, h: 126 },
      "rm-117": { x: 184, y: 730, w: 101, h: 57 },
      "rm-116": { x: 184, y: 790, w: 101, h: 54 },
      "rm-112": { x: 339, y: 731, w: 101, h: 57 },
      "rm-113": { x: 339, y: 790, w: 101, h: 54 },
      "rm-107": { x: 181, y: 907, w: 53, h: 112 },
      "rm-106": { x: 237, y: 907, w: 53, h: 112 },
      "rm-105": { x: 293, y: 907, w: 96, h: 112 },
      "faculty-1f": { x: 392, y: 907, w: 104, h: 112 },
      "cr-a": { x: 495, y: 971, w: 59, h: 47 },
      "cr-b": { x: 519, y: 909, w: 36, h: 59 },
      "cr-c": { x: 491, y: 280, w: 59, h: 62 },
      ms: { x: 555, y: 390, w: 73, h: 58 },
      ocd: { x: 620, y: 495, w: 31, h: 39 },
      security: { x: 620, y: 765, w: 31, h: 42 },
      conference: { x: 558, y: 852, w: 74, h: 167 },
      supply: { x: 637, y: 894, w: 52, h: 125 },
      multimedia: { x: 692, y: 852, w: 43, h: 167 },
    };
    const rect = rooms[roomId];
    return rect ? rotateOldRect(rect) : null;
  }
  return null;
}

// Largest campus label size, in 8000-wide campus viewBox units (~15px on a
// typical desktop map).
const CAMPUS_LABEL_MAX = 110;
const CAMPUS_LABEL_SCALE = 1.5;

/**
 * Campus overview drawn like the floor plans: a light "slab" for the
 * grounds, white walkways, and rounded colour-coded tiles for every place.
 */
export type CampusTone = "building" | "facility" | "food" | "cr" | "green" | "gate" | "service";
export const CAMPUS_TONE_LABEL: Record<CampusTone, string> = {
  building: "Building",
  facility: "Facility",
  food: "Food",
  cr: "Comfort room",
  green: "Seating area",
  gate: "Gate",
  service: "Service area",
};
function campusTone(type: string, label: string, buildingId?: BuildingId): CampusTone {
  if (/gate/i.test(type)) return "gate";
  if (buildingId && buildingId !== "gym") return "building";
  const t = `${type} ${label}`.toLowerCase();
  if (/canteen|food/.test(t)) return "food";
  if (/comfort|\bcr\b/.test(t)) return "cr";
  if (/bench|seat/.test(t)) return "green";
  if (/maint/.test(t)) return "service";
  return "facility";
}
/** Grounds area that holds every campus place (the "slab"). */
const CAMPUS_CONTENT: Rect = { x: 1120, y: 24, w: 5780, h: 4468 };
/** Rounded-corner radius of campus tiles, in campus units. */
const CAMPUS_TILE_R = 34;

/**
 * Old Building footprint: one eight-sided outline (main block plus the
 * south wing between the two CL buildings). It stays 28 units clear of
 * CL 5-8 and CL 1-4 so they read as the separate buildings they are.
 */
const OLD_BUILDING_GAP = 28;
const OLD_BUILDING_OUTLINE: Pt[] = [
  { x: 2380, y: 2508 },
  { x: 5792, y: 2508 },
  { x: 5792, y: 3244 - OLD_BUILDING_GAP },
  { x: 5300 - OLD_BUILDING_GAP, y: 3244 - OLD_BUILDING_GAP },
  { x: 5300 - OLD_BUILDING_GAP, y: 3732 },
  { x: 2868 + OLD_BUILDING_GAP, y: 3732 },
  { x: 2868 + OLD_BUILDING_GAP, y: 3244 - OLD_BUILDING_GAP },
  { x: 2380, y: 3244 - OLD_BUILDING_GAP },
];

/** Closed SVG path through a polygon's corners, each corner rounded. */
function roundedPath(pts: Pt[], r: number): string {
  const n = pts.length;
  let d = "";
  for (let i = 0; i < n; i++) {
    const prev = pts[(i - 1 + n) % n];
    const at = pts[i];
    const next = pts[(i + 1) % n];
    const l1 = Math.hypot(at.x - prev.x, at.y - prev.y);
    const l2 = Math.hypot(next.x - at.x, next.y - at.y);
    const rr = Math.min(r, l1 / 2, l2 / 2);
    const a = { x: at.x + ((prev.x - at.x) * rr) / l1, y: at.y + ((prev.y - at.y) * rr) / l1 };
    const b = { x: at.x + ((next.x - at.x) * rr) / l2, y: at.y + ((next.y - at.y) * rr) / l2 };
    d += `${i === 0 ? "M" : "L"}${a.x} ${a.y} Q${at.x} ${at.y} ${b.x} ${b.y} `;
  }
  return `${d}Z`;
}

/** Outdoor walkway segments (from the routing graph), in campus units. */
let campusWalkCache: [Pt, Pt][] | null = null;
function campusWalkways(): [Pt, Pt][] {
  if (campusWalkCache) return campusWalkCache;
  const outdoor = (id: string) => !buildingOfNode(id) || isCampusAnchored(id);
  const segs: [Pt, Pt][] = [];
  for (const e of routingGraph.edges) {
    if (!outdoor(e.from) || !outdoor(e.to)) continue;
    const a = nodeById.get(e.from);
    const c = nodeById.get(e.to);
    if (!a || !c) continue;
    if (a.kind !== "junction" && c.kind !== "junction") continue;
    segs.push([
      { x: a.x, y: a.y },
      { x: c.x, y: c.y },
    ]);
  }
  campusWalkCache = segs;
  return segs;
}

function shortName(name: string): string {
  return name.replace(/ \((New|Old) Building\)$/, "");
}

function scaleOldRect(rect: Rect): Rect {
  return {
    x: (rect.x / 8000) * 1365,
    y: (rect.y / 4500) * 768,
    w: (rect.w / 8000) * 1365,
    h: (rect.h / 4500) * 768,
  };
}

// Single-floor buildings have one image keyed by building id; multi-floor
// buildings are keyed "<building>-<floor>".
const SINGLE_IMAGE_BUILDINGS = new Set<BuildingId>([
  "ctmo",
  "cl-n",
  "cl-s",
  "gym",
]);

function indoorImageFor(buildingId: BuildingId, floor: number) {
  return (
    indoorImages[
      SINGLE_IMAGE_BUILDINGS.has(buildingId)
        ? buildingId
        : `${buildingId}-${floor}`
    ] ?? null
  );
}

// Graph coordinates are in the 8000x4500 image space. Floors drawn from a
// floor-plan image use a 1365x768 viewBox, so scale them to match the image.
// Floors without an image are drawn in the 8000x4500 plan space directly.
function nodePoint(
  buildingId: BuildingId,
  floor: number,
  x: number,
  y: number,
): Pt {
  if (buildingId === "new" || !indoorImageFor(buildingId, floor)) {
    return planPoint(x, y);
  }
  return { x: (x / 8000) * 1365, y: (y / 4500) * 768 };
}

function isCampusAnchored(id: string): boolean {
  return id.endsWith("-ENTRANCE");
}

function isSelectableNode(id: string): boolean {
  const n = nodeById.get(id);
  return !!n && (n.kind === "entrance" || n.kind === "gate");
}

export function buildSelectGroups(names: Record<string, string> = {}) {
  const groups: { label: string; options: { id: string; name: string }[] }[] =
    [];
  const outdoor = campusGraph.nodes.filter(
    (n) =>
      !buildingOfNode(n.id) && (n.kind === "entrance" || n.kind === "gate"),
  );
  groups.push({
    label: "Campus",
    options: outdoor.map((n) => ({
      id: n.id,
      name: displayName(names, n.id, n.name),
    })),
  });
  buildings.forEach((b) => {
    b.floors.forEach((f) => {
      const options = campusGraph.nodes
        .filter(
          (n) =>
            buildingOfNode(n.id) === b.id &&
            n.floor === f.floor &&
            (n.kind === "entrance" || n.kind === "gate"),
        )
        .map((n) => ({
          id: n.id,
          name: displayName(names, n.id, shortName(n.name)),
        }));
      if (options.length > 0) {
        groups.push({
          label: `${buildingDisplayName(
            names,
            b.id,
            b.name,
          )}, ${floorDisplayName(names, b.id, f.floor, f.name)}`,
          options,
        });
      }
    });
  });
  return groups;
}

export const selectGroups = buildSelectGroups();

function zoomTransform(id: BuildingId): string {
  const r = buildingById[id].rect;
  const k = Math.min(
    CAMPUS_VIEWBOX.w / (r.w * 1.35),
    CAMPUS_VIEWBOX.h / (r.h * 1.35),
    3,
  );
  const cx = (r.x + r.w / 2) / CAMPUS_VIEWBOX.w;
  const cy = (r.y + r.h / 2) / CAMPUS_VIEWBOX.h;
  return `translate(${-k * (cx - 0.5) * 100}%, ${
    -k * (cy - 0.5) * 100
  }%) scale(${k})`;
}

// Marker height on screen, in CSS pixels, whatever the zoom level.
const PIN_PX = 40;
// Phones: smaller markers so they don't hide the rooms around them.
const PIN_PX_MOBILE = 30;
// Phones: route tags (floor change, exit) drawn at this fraction of full size.
const TAG_SCALE_MOBILE = 0.82;
// Marker drawing height in its own units (see the path below).
const PIN_UNITS = 32;

/**
 * Map marker that keeps the same on-screen size at every zoom level:
 * its scale is divided by the viewport's --zoom variable.
 */
function Pin({
  x,
  y,
  color,
  label,
  viewBoxWidth,
  pulse,
  ring,
  title,
}: {
  x: number;
  y: number;
  color: string;
  label: string;
  viewBoxWidth: number;
  pulse?: boolean;
  ring?: boolean;
  title?: string;
}) {
  const { baseWidth } = useMapScale();
  const mobile = useMobileUi();
  const k =
    (mobile ? PIN_PX_MOBILE : PIN_PX) / PIN_UNITS / Math.max(0.0001, baseWidth / viewBoxWidth);
  return (
    <g transform={`translate(${x} ${y})`} pointerEvents="none">
      <g
        className={styles.pin}
        style={{ transform: `scale(calc(${k.toFixed(4)} / var(--zoom, 1)))` }}
      >
        {ring && <circle r={11} className={styles.pinRing} style={{ fill: color, stroke: color }} />}
        <ellipse cx={0} cy={0} rx={5} ry={2} fill="rgba(15,23,42,0.28)" />
        <g className={pulse ? styles.pinBob : undefined}>
          <path
            d="M0 0 C -3 -8 -11 -13 -11 -21 A 11 11 0 1 1 11 -21 C 11 -13 3 -8 0 0 Z"
            fill={color}
            stroke="#ffffff"
            strokeWidth={2}
          />
          <circle cy={-21} r={7.2} fill="#ffffff" opacity={0.22} />
          <text
            y={-17.4}
            textAnchor="middle"
            fontSize={label.length > 1 ? 8.5 : 11}
            fontWeight={800}
            fill="#ffffff"
          >
            {label}
          </text>
        </g>
        {title && <title>{title}</title>}
      </g>
    </g>
  );
}

/**
 * A route path: a thin white edge, the route colour, and small dots that
 * flow from the start (A) toward the destination (B). Stroke widths are in
 * screen pixels (non-scaling) and set in CSS, so the line stays slim at
 * every zoom level and never hides the rooms and hallways under it.
 */
function RouteLine({ points }: { points: Pt[] }) {
  if (points.length < 2) return null;
  const d = points.map((p) => `${p.x},${p.y}`).join(" ");
  return (
    <g pointerEvents="none">
      <polyline points={d} className={styles.routeCasing} vectorEffect="non-scaling-stroke" />
      <polyline points={d} className={styles.route} vectorEffect="non-scaling-stroke" />
      <polyline points={d} className={styles.routeFlow} vectorEffect="non-scaling-stroke" />
    </g>
  );
}

/**
 * Small route marker (floor change, exit, entrance) that keeps the same
 * on-screen size at every zoom level. Tappable when it leads somewhere.
 */
function Tag({
  x,
  y,
  label,
  tone,
  viewBoxWidth,
  onClick,
  lift = 0,
}: {
  x: number;
  y: number;
  label: string;
  tone: "up" | "down" | "exit" | "enter" | "mine";
  viewBoxWidth: number;
  onClick?: () => void;
  /** Screen pixels to raise the tag (e.g. to sit above a pin). */
  lift?: number;
}) {
  const { baseWidth } = useMapScale();
  const mobile = useMobileUi();
  // 1 unit inside the marker = 1 CSS pixel at zoom 1 (a bit less on phones).
  const k = (mobile ? TAG_SCALE_MOBILE : 1) / Math.max(0.0001, baseWidth / viewBoxWidth);
  const w = label.length * 7.4 + 22;
  return (
    <g
      transform={`translate(${x} ${y})`}
      className={`${styles.tag} ${styles[`tag_${tone}`]} ${onClick ? styles.tagLink : ""}`}
      pointerEvents={onClick ? undefined : "none"}
      onClick={(e) => {
        if (!onClick) return;
        e.stopPropagation();
        onClick();
      }}
      role={onClick ? "button" : undefined}
      tabIndex={onClick ? 0 : undefined}
      aria-label={onClick ? `Go: ${label}` : label}
      onKeyDown={(e) => {
        if (onClick && (e.key === "Enter" || e.key === " ")) {
          e.preventDefault();
          onClick();
        }
      }}
    >
      <g style={{ transform: `scale(calc(${k.toFixed(4)} / var(--zoom, 1)))` }}>
        <g transform={lift ? `translate(0 ${-lift})` : undefined}>
          <rect x={-w / 2} y={-38} width={w} height={26} rx={13} />
          <path d="M-6 -12 L0 -4 L6 -12 Z" />
          <text y={-21} textAnchor="middle" dominantBaseline="central">
            {label}
          </text>
        </g>
      </g>
    </g>
  );
}

/**
 * "Has floor plans" badge in the top-right corner of a campus building,
 * the same size on screen at every zoom level.
 */
function EnterBadge({ x, y, tile }: { x: number; y: number; tile: number }) {
  const { baseWidth } = useMapScale();
  const k = 1 / Math.max(0.0001, baseWidth / CAMPUS_VIEWBOX.w);
  // Never wider than ~a quarter of the tile, so it can't cover the label
  // when the whole map is shown small.
  const cap = (tile * 0.26) / 30;
  return (
    <g transform={`translate(${x} ${y})`} pointerEvents="none" className={styles.enterBadge}>
      <g style={{ transform: `scale(min(calc(${k.toFixed(4)} / var(--zoom, 1)), ${cap.toFixed(4)}))` }}>
        <circle cx={-15} cy={15} r={10.5} />
        <path d="M-15 9.5 -20.5 12.3 -15 15.1 -9.5 12.3Z M-20.5 15.6 -15 18.4 -9.5 15.6" />
      </g>
    </g>
  );
}

/**
 * How large the map is drawn (content width in CSS pixels) for each kind of
 * view. Navigation-focused: places and routes are shown close up; the whole
 * campus only when asked for ("whole map" button).
 */
const MAP_WIDTH = {
  // Area around a spot (choosing a start): a few blocks in view.
  campusDefault: { px: 1100, perScreen: 1.35 },
  // A searched place / professor's office / start point: close enough to
  // read, far enough to see what is around it.
  campusPlace: { px: 1250, perScreen: 1.5 },
  // Short routes get this close; long ones zoom out just enough to fit.
  campusRouteMax: { px: 1300, perScreen: 1.4 },
  // Opening view: the whole campus, but never so small that labels can't
  // be read (phones show the middle of campus and pan from there).
  campusOverviewMin: { px: 860, perScreen: 0 },
};

/** The whole campus grounds as map fractions (the opening view). */
const CAMPUS_BOX = {
  x0: CAMPUS_CONTENT.x / CAMPUS_VIEWBOX.w,
  y0: CAMPUS_CONTENT.y / CAMPUS_VIEWBOX.h,
  x1: (CAMPUS_CONTENT.x + CAMPUS_CONTENT.w) / CAMPUS_VIEWBOX.w,
  y1: (CAMPUS_CONTENT.y + CAMPUS_CONTENT.h) / CAMPUS_VIEWBOX.h,
};

/**
 * Indoor zoom in screen pixels per original map unit (the 8000-wide sheet),
 * the same physical scale on every floor of every building.
 */
const INDOOR_PX_PER_UNIT = {
  max: 0.15, // default view on large screens (never below the floor's readable scale)
  place: 0.14, // a searched / tapped room
  routeMax: 0.16, // short indoor routes get this close
};

/** Bounding box (as map fractions) around points, padded for markers. */
function boxAround(pts: Pt[], size: { w: number; h: number }) {
  const xs = pts.map((p) => p.x / size.w);
  const ys = pts.map((p) => p.y / size.h);
  return {
    x0: Math.min(...xs) - 0.05,
    // Markers stand above their point, so leave more room on top.
    y0: Math.min(...ys) - 0.08,
    x1: Math.max(...xs) + 0.05,
    y1: Math.max(...ys) + 0.035,
  };
}

/** Where a place's marker goes on the campus overview. */
function pinPosCampus(id: string): Pt | null {
  const n = nodeById.get(id);
  if (!n) return null;
  const b = buildingOfNode(id);
  if (b) {
    const r = buildingById[b].rect;
    return { x: r.x + r.w / 2, y: r.y + r.h / 2 };
  }
  return { x: n.x, y: n.y };
}

/** Size of the floor-plan drawing for a building floor. */
function floorViewSize(b: BuildingId, f: number) {
  const img = indoorImageFor(b, f);
  return img ? { w: img.width, h: img.height } : { w: CAMPUS_VIEWBOX.w, h: CAMPUS_VIEWBOX.h };
}

/**
 * Where a place sits: a building floor (with its point in that floor's
 * drawing) or the campus overview (with its point as map fractions).
 */
function placeView(id: string):
  | { building: BuildingId; floor: number; p: Pt }
  | { building: null; floor: null; fx: number; fy: number }
  | null {
  const n = nodeById.get(id);
  if (!n) return null;
  const b = buildingOfNode(id);
  if (b && !isCampusAnchored(id)) {
    const f = n.floor ?? 1;
    return { building: b, floor: f, p: nodePoint(b, f, n.x, n.y) };
  }
  const p = pinPosCampus(id);
  if (!p) return null;
  return { building: null, floor: null, fx: p.x / CAMPUS_VIEWBOX.w, fy: p.y / CAMPUS_VIEWBOX.h };
}

// ---------------------------------------------------------------------------
// Indoor floor plans
// ---------------------------------------------------------------------------

/** A room's rectangle in its floor drawing's units (null if not drawn). */
function roomRect(b: BuildingId, f: number, room: PlanRoom): Rect | null {
  if (!indoorImageFor(b, f)) return planRect(room);
  return b === "old" ? scaleOldRect(room) : imageRoomRect(b, f, room.id);
}

/** Drawing units per original 8000-wide map unit, to size things alike on every floor. */
function unitsPerMapUnit(b: BuildingId, f: number): number {
  return floorViewSize(b, f).w / CAMPUS_VIEWBOX.w;
}

const contentCache = new Map<string, Rect>();

/**
 * The part of a floor drawing that actually has rooms and walkways on it,
 * padded a little. Showing only this (instead of the whole 16:9 sheet)
 * removes the empty margins around long, thin buildings.
 */
function floorContent(b: BuildingId, f: number): Rect {
  const key = `${b}:${f}`;
  const cached = contentCache.get(key);
  if (cached) return cached;
  const size = floorViewSize(b, f);
  const xs: number[] = [];
  const ys: number[] = [];
  const plan = buildingById[b].floors.find((fl) => fl.floor === f);
  plan?.rooms.forEach((room) => {
    const r = roomRect(b, f, room);
    if (!r) return;
    xs.push(r.x, r.x + r.w);
    ys.push(r.y, r.y + r.h);
  });
  routingGraph.nodes.forEach((n) => {
    if (buildingOfNode(n.id) !== b || (n.floor ?? 1) !== f || isCampusAnchored(n.id)) return;
    const p = nodePoint(b, f, n.x, n.y);
    xs.push(p.x);
    ys.push(p.y);
  });
  let rect: Rect = { x: 0, y: 0, w: size.w, h: size.h };
  if (xs.length > 1) {
    const pad = Math.max(size.w, size.h) * 0.03;
    const x0 = Math.max(0, Math.min(...xs) - pad);
    const y0 = Math.max(0, Math.min(...ys) - pad);
    const x1 = Math.min(size.w, Math.max(...xs) + pad);
    const y1 = Math.min(size.h, Math.max(...ys) + pad);
    rect = { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
  }
  contentCache.set(key, rect);
  return rect;
}

/**
 * How a floor is shown: cropped to its content and, on portrait screens,
 * turned a quarter turn clockwise so long buildings run down the screen.
 * A rotation keeps every proportion, distance and room position intact.
 */
interface IndoorDisplay {
  crop: Rect;
  rotated: boolean;
  /** Size of the displayed drawing (after rotation). */
  w: number;
  h: number;
  /** SVG transform from drawing units to displayed units. */
  transform: string;
}

function indoorDisplay(b: BuildingId, f: number, rotated: boolean): IndoorDisplay {
  const crop = floorContent(b, f);
  return rotated
    ? {
        crop,
        rotated,
        w: crop.h,
        h: crop.w,
        transform: `matrix(0 1 -1 0 ${crop.y + crop.h} ${-crop.x})`,
      }
    : { crop, rotated, w: crop.w, h: crop.h, transform: `translate(${-crop.x} ${-crop.y})` };
}

function toDisplay(d: IndoorDisplay, p: Pt): Pt {
  return d.rotated
    ? { x: d.crop.y + d.crop.h - p.y, y: p.x - d.crop.x }
    : { x: p.x - d.crop.x, y: p.y - d.crop.y };
}

export type RoomCategory =
  | "classroom"
  | "lab"
  | "office"
  | "facility"
  | "cr"
  | "stairs"
  | "storage"
  | "other";

export const CATEGORY_LABEL: Record<RoomCategory, string> = {
  classroom: "Classroom",
  lab: "Laboratory",
  office: "Office",
  facility: "Facility",
  cr: "Comfort room",
  stairs: "Stairs / elevator",
  storage: "Storage",
  other: "Other",
};

/** Room category from the existing room type and name (no new data). */
export function roomCategory(type: string, name: string): RoomCategory {
  const t = `${type} ${name}`.toLowerCase();
  if (/stair|elevator|\bexit\b|walkway/.test(t)) return "stairs";
  if (/comfort|\bcr\b|toilet|restroom/.test(t)) return "cr";
  if (/\blab\b|laborator/.test(t)) return "lab";
  if (/storage|stock|stockroom/.test(t)) return "storage";
  if (/classroom|lecture|^room\b|\brm\b|\broom \d|\bcl \d|\bhm \d/.test(t)) return "classroom";
  if (
    /office|dept|department|registrar|cashier|guidance|osas|dean|admission|security|discipline|faculty|csg|\bido\b|\bmis\b|research|development|services|alumni|management|military|sports/.test(
      t,
    )
  )
    return "office";
  if (/library|hall|conference|multimedia|radio|\btv\b|clinic|kitchen|fitting|stage|smart|learning|gym/.test(t))
    return "facility";
  return "other";
}

/** Short floor label for floor buttons ("1F", "2.1F"). */
function floorShort(names: Record<string, string>, b: BuildingId, f: number): string {
  const custom = names[floorNameKey(b, f)];
  if (custom) return custom;
  if (b === "old") return f === 1 ? "1F" : f === 2 ? "2.1F" : f === 3 ? "2.2F" : `${f}F`;
  return `${f}F`;
}

/**
 * Default indoor zoom for a floor (px per map unit): enough that a typical
 * room is ~46px on its short side, so dense floors open closer than
 * floors with a few large rooms.
 */
const readableCache = new Map<string, number>();
function readableScale(b: BuildingId, f: number): number {
  const key = `${b}:${f}`;
  const cached = readableCache.get(key);
  if (cached) return cached;
  const u = unitsPerMapUnit(b, f);
  const plan = buildingById[b].floors.find((fl) => fl.floor === f);
  const sides = (plan?.rooms ?? [])
    .map((room) => roomRect(b, f, room))
    .filter((r): r is Rect => !!r)
    .map((r) => Math.min(r.w, r.h) / u)
    .sort((x, y) => x - y);
  const median = sides.length ? sides[Math.floor(sides.length / 2)] : 600;
  const k = Math.min(0.2, Math.max(0.085, 46 / median));
  readableCache.set(key, k);
  return k;
}

/** Walkway segments of one floor (from the routing graph), in drawing units. */
const hallwayCache = new Map<string, [Pt, Pt][]>();
function floorHallways(b: BuildingId, f: number): [Pt, Pt][] {
  const key = `${b}:${f}`;
  const cached = hallwayCache.get(key);
  if (cached) return cached;
  const on = (id: string) => {
    const n = nodeById.get(id);
    return !!n && buildingOfNode(id) === b && (n.floor ?? 1) === f && !isCampusAnchored(id);
  };
  const segs: [Pt, Pt][] = [];
  for (const e of routingGraph.edges) {
    if (!on(e.from) || !on(e.to)) continue;
    const a = nodeById.get(e.from)!;
    const c = nodeById.get(e.to)!;
    // Room-to-door links are drawn as part of the room, not as hallway.
    if (a.kind !== "junction" && c.kind !== "junction") continue;
    segs.push([nodePoint(b, f, a.x, a.y), nodePoint(b, f, c.x, c.y)]);
  }
  hallwayCache.set(key, segs);
  return segs;
}

export type MapFocus =
  | { kind: "campus" }
  | { kind: "building"; id: BuildingId; floor?: number };

export interface RouteSummary {
  distance: number;
  legs: { label: string; building: BuildingId | null; floor: number | null }[];
}

export type AdminMapTool = "names" | "nodes";

interface CampusMapProps {
  start?: string | null;
  dest?: string | null;
  onStartChange?: (id: string | null) => void;
  onDestChange?: (id: string | null) => void;
  hideSidebar?: boolean;
  focus?: (MapFocus & { nonce: number }) | null;
  onViewChange?: (view: "campus" | BuildingId) => void;
  onRoute?: (route: RouteSummary | null) => void;
  onSelect?: (id: string | null) => void;
  /** Floor shown inside a building (null on the campus overview). */
  onFloorChange?: (floor: number | null) => void;
  onNamesChange?: (names: Record<string, string>) => void;
  /** Admin tool to open on load (from the admin dashboard). Ignored for non-admins. */
  initialAdminTool?: AdminMapTool | null;
  /** Fly to this place and highlight it (new nonce = new request). */
  focusPlace?: { id: string; nonce: number; mode?: "place" | "context" | "mine" } | null;
  /** Screen edges covered by the page's own overlays (tabs, bottom bars). */
  insets?: Partial<Insets>;
  /** The page has its own building switcher (with a way back to campus). */
  hideBackButton?: boolean;
  /** Full-screen toggle for the map controls (the page owns the layout). */
  fullScreen?: MapToggle;
  /** Bumped to frame the whole route. */
  routeNonce?: number;
  /** "Tap your current location" mode: taps report places via onPick. */
  picking?: boolean;
  onPick?: (id: string) => void;
  /**
   * Browsing a category: campus tiles that hold none of it fade back.
   * Buildings by id, outdoor places by node id.
   */
  emphasis?: { buildings: Set<string>; nodes: Set<string> } | null;
}

export default function CampusMap({
  start,
  dest,
  onStartChange,
  onDestChange,
  hideSidebar = false,
  focus,
  onViewChange,
  onRoute,
  onSelect,
  onFloorChange,
  onNamesChange,
  initialAdminTool = null,
  focusPlace = null,
  routeNonce = 0,
  picking = false,
  onPick,
  insets: pageInsets,
  hideBackButton = false,
  fullScreen,
  emphasis = null,
}: CampusMapProps = {}) {
  const [zoomTarget, setZoomTarget] = useState<ZoomTarget | null>(null);
  const [highlightId, setHighlightId] = useState<string | null>(null);
  // A teacher's claimed room, opened from the Teacher Portal ("Your room").
  const [mineId, setMineId] = useState<string | null>(null);
  const [locateNote, setLocateNote] = useState<string | null>(null);
  const targetNonce = useRef(0);
  // Map area size, to choose portrait (rotated) or landscape floor plans.
  const stageRef = useRef<HTMLDivElement>(null);
  const [stageSize, setStageSize] = useState({ w: 0, h: 0 });
  const [rotatePref, setRotatePref] = useState<"auto" | "on" | "off">("auto");
  const [legendOpen, setLegendOpen] = useState(false);
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setStageSize({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const [phase, setPhase] = useState<Phase>("campus");
  const [zoomed, setZoomed] = useState(false);
  const [buildingId, setBuildingId] = useState<BuildingId>("new");
  const [floor, setFloor] = useState(1);
  const [startState, setStartState] = useState<string | null>(null);
  const [destState, setDestState] = useState<string | null>(null);
  const startId = start !== undefined ? start : startState;
  const destId = dest !== undefined ? dest : destState;
  const setStartId = onStartChange ?? setStartState;
  const setDestId = onDestChange ?? setDestState;
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [claims, setClaims] = useState<Record<string, string>>({});
  const [roomNames, setRoomNames] = useState<Record<string, string>>({});
  const [managedItems, setManagedItems] = useState<AdminNameItem[]>([]);
  const [selectedManagedId, setSelectedManagedId] = useState<string | null>(
    null,
  );
  const [nameSearch, setNameSearch] = useState("");
  const [nameSaving, setNameSaving] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);
  const [roomEditingMode, setRoomEditingMode] = useState(false);
  const [editingRoomId, setEditingRoomId] = useState<string | null>(null);
  const [editingRoomName, setEditingRoomName] = useState("");
  const [editingRoomOriginalName, setEditingRoomOriginalName] = useState("");
  const [roomNameError, setRoomNameError] = useState("");
  const [builderMode, setBuilderMode] = useState(false);
  const [builderPoints, setBuilderPoints] = useState<BuilderPoint[]>([]);
  const [builderCursor, setBuilderCursor] = useState<
    (BuilderCoordinates & { mapKey: string }) | null
  >(null);
  const appliedFocus = useRef<number | null>(null);
  const timers = useRef<number[]>([]);

  const after = useCallback((ms: number, fn: () => void) => {
    timers.current.push(window.setTimeout(fn, ms));
  }, []);

  const clearTimers = useCallback(() => {
    timers.current.forEach((t) => window.clearTimeout(t));
    timers.current = [];
  }, []);

  useEffect(() => clearTimers, [clearTimers]);

  const enterBuilding = useCallback(
    (id: BuildingId, targetFloor = 1) => {
      clearTimers();
      setBuildingId(id);
      setFloor(targetFloor);
      setPhase("in");
      after(40, () => setZoomed(true));
      after(760, () => setPhase("building"));
    },
    [after, clearTimers],
  );

  const backToCampus = useCallback(() => {
    clearTimers();
    setPhase("out");
    after(40, () => setZoomed(false));
    after(760, () => setPhase("campus"));
  }, [after, clearTimers]);

  const showLocation = useCallback(
    (id: BuildingId | null, targetFloor?: number) => {
      if (id === null) {
        if (phase === "building") backToCampus();
        return;
      }
      if (phase === "building") {
        setBuildingId(id);
        setFloor(targetFloor ?? 1);
      } else if (phase === "campus") {
        enterBuilding(id, targetFloor ?? 1);
      }
    },
    [backToCampus, enterBuilding, phase],
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && phase === "building") backToCampus();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [phase, backToCampus]);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/teacher/session")
      .then((r) => r.json())
      .then((data) => {
        if (!cancelled) setIsAdmin(data.admin === true);
      })
      .catch(() => {
        if (!cancelled) setIsAdmin(false);
      });
    fetch("/api/rooms/claim")
      .then((r) => r.json())
      .then((data) => {
        if (cancelled || !Array.isArray(data.reservations)) return;
        const next: Record<string, string> = {};
        data.reservations.forEach(
          (r: { nodeId: string; professor: string }) => {
            next[r.nodeId] = r.professor;
          },
        );
        setClaims(next);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [selectedId]);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/admin/names")
      .then((response) => (response.ok ? response.json() : null))
      .then((data) => {
        if (cancelled || !data) return;
        if (data.names && typeof data.names === "object")
          setRoomNames(data.names);
        if (Array.isArray(data.items)) setManagedItems(data.items);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [isAdmin]);

  const clearPins = useCallback(() => {
    setStartId(null);
    setDestId(null);
    setSelectedId(null);
  }, [setStartId, setDestId, setSelectedId]);

  const swapPins = useCallback(() => {
    setStartId(destId);
    setDestId(startId);
  }, [destId, startId, setStartId, setDestId]);

  const route = useMemo(() => computePath(startId, destId), [startId, destId]);

  const routeIds = useMemo(() => route?.path ?? [], [route]);

  const legs = useMemo(() => {
    const result: {
      key: string;
      label: string;
      building: BuildingId | null;
      floor: number | null;
    }[] = [];
    routeIds.forEach((id) => {
      const n = nodeById.get(id);
      if (!n) return;
      const b = buildingOfNode(id);
      const key = b ? `${b}:${n.floor}` : "outside";
      if (result.length > 0 && result[result.length - 1].key === key) return;
      let label = "Walk outdoors";
      if (b) {
        const plan = buildingById[b].floors.find((f) => f.floor === n.floor);
        label = `${buildingDisplayName(
          roomNames,
          b,
          buildingById[b].name,
        )}, ${floorDisplayName(
          roomNames,
          b,
          n.floor ?? 1,
          plan?.name ?? `Floor ${n.floor}`,
        )}`;
      }
      result.push({
        key,
        label,
        building: b,
        floor: b ? n.floor ?? 1 : null,
      });
    });
    return result;
  }, [routeIds, roomNames]);

  const campusRoute = useMemo(() => {
    const startBuilding = startId ? buildingOfNode(startId) : null;
    const destinationBuilding = destId ? buildingOfNode(destId) : null;
    if (startBuilding !== null && startBuilding === destinationBuilding) {
      return [];
    }

    const pts: Pt[] = [];
    let lastLocationKey: string | null = null;
    const push = (key: string, p: Pt) => {
      const last = pts[pts.length - 1];
      if (
        !last ||
        lastLocationKey !== key ||
        last.x !== p.x ||
        last.y !== p.y
      ) {
        pts.push(p);
        lastLocationKey = key;
      }
    };
    routeIds.forEach((id) => {
      const n = nodeById.get(id);
      if (!n) return;
      const b = buildingOfNode(id);
      if (b) {
        push(`building:${b}`, buildingById[b].door);
      } else {
        push(`outside:${id}`, { x: n.x, y: n.y });
      }
    });
    return pts;
  }, [routeIds, startId, destId]);

  const indoorRoute = useMemo(() => {
    const lines: Pt[][] = [];
    let current: Pt[] = [];
    routeIds.forEach((id) => {
      const n = nodeById.get(id);
      // Building entrance nodes (e.g. "CL-N-ENTRANCE") sit on the campus map,
      // so they are not drawn on the indoor floor; the indoor line starts at
      // the walkway point they connect to.
      const matches =
        !!n &&
        !isCampusAnchored(id) &&
        buildingOfNode(id) === buildingId &&
        n.floor === floor;
      if (matches && n) {
        current.push(nodePoint(buildingId, floor, n.x, n.y));
      } else if (current.length > 0) {
        lines.push(current);
        current = [];
      }
    });
    if (current.length > 0) lines.push(current);
    return lines;
  }, [routeIds, buildingId, floor]);

  useEffect(() => {
    if (!focus || appliedFocus.current === focus.nonce) return;
    const timer = setTimeout(() => {
      appliedFocus.current = focus.nonce;
      if (focus.kind === "campus") {
        clearTimers();
        setZoomed(false);
        setPhase("campus");
      } else {
        clearTimers();
        setBuildingId(focus.id);
        setFloor(focus.floor ?? 1);
        setPhase("in");
        setZoomed(true);
        after(760, () => setPhase("building"));
      }
    }, 0);
    return () => clearTimeout(timer);
  }, [focus, phase, after, clearTimers]);

  useEffect(() => {
    onFloorChange?.(phase === "building" ? floor : null);
  }, [phase, floor, onFloorChange]);

  useEffect(() => {
    onViewChange?.(
      phase === "building" || phase === "in" ? buildingId : "campus",
    );
  }, [phase, buildingId, onViewChange]);

  useEffect(() => {
    onRoute?.(
      route
        ? {
            distance: route.distance,
            legs: legs.map((l) => ({
              label: l.label,
              building: l.building,
              floor: l.floor,
            })),
          }
        : null,
    );
  }, [route, legs, onRoute]);

  const hasPins = !!startId || !!destId;
  const building = buildingById[buildingId];
  const plan =
    building.floors.find((f) => f.floor === floor) ?? building.floors[0];
  const indoorImage =
    phase === "building" || phase === "out"
      ? indoorImageFor(buildingId, floor)
      : null;

  const pinKind = (id: string | undefined) =>
    id && id === startId ? "start" : id && id === destId ? "dest" : null;

  /** Rotate a floor a quarter turn on portrait screens (long buildings). */
  const shouldRotate = useCallback(
    (b: BuildingId, f: number) => {
      // Admin tools work in the drawing's own coordinates.
      if (builderMode || roomEditingMode) return false;
      if (rotatePref !== "auto") return rotatePref === "on";
      const c = floorContent(b, f);
      return stageSize.h > stageSize.w * 1.05 && c.w > c.h * 1.15;
    },
    [builderMode, roomEditingMode, rotatePref, stageSize.w, stageSize.h],
  );
  const displayOf = useCallback(
    (b: BuildingId, f: number) => indoorDisplay(b, f, shouldRotate(b, f)),
    [shouldRotate],
  );
  const floorKey = useCallback(
    (b: BuildingId, f: number) => `b:${b}:${f}${shouldRotate(b, f) ? ":r" : ""}`,
    [shouldRotate],
  );
  /** Indoor zoom (px per map unit) as a content width for one floor display. */
  const indoorWidth = useCallback(
    (b: BuildingId, f: number, pxPerUnit: number) => {
      const d = displayOf(b, f);
      return { px: (d.w / unitsPerMapUnit(b, f)) * pxPerUnit, perScreen: 0 };
    },
    [displayOf],
  );

  // ---- fly-to and route framing -------------------------------------------

  /** Switch to the campus overview or a building floor (animated). */
  const goToView = useCallback(
    (building: BuildingId | null, targetFloor: number | null) => {
      if (!building) {
        if (phase !== "campus") backToCampus();
        return;
      }
      if (phase === "building" && buildingId === building) {
        setFloor(targetFloor ?? 1);
      } else if (phase === "building") {
        setBuildingId(building);
        setFloor(targetFloor ?? 1);
      } else {
        enterBuilding(building, targetFloor ?? 1);
      }
    },
    [phase, buildingId, backToCampus, enterBuilding],
  );

  /**
   * The navigation-focused view of one map: the route on it, else the
   * place being looked at / destination / start on it, else its rooms at a
   * readable size.
   */
  const navFrame = useCallback(
    (b: BuildingId | null, f: number | null): MapFrame => {
      const ids = [highlightId, destId, startId].filter((id): id is string => !!id);
      if (!b) {
        if (route && campusRoute.length > 1) {
          const pts = [...campusRoute];
          [startId, destId].forEach((id) => {
            const p = id ? pinPosCampus(id) : null;
            if (p) pts.push(p);
          });
          return { kind: "box", box: boxAround(pts, CAMPUS_VIEWBOX), maxWidth: MAP_WIDTH.campusRouteMax };
        }
        for (const id of ids) {
          const p = pinPosCampus(id);
          if (p) {
            return {
              kind: "point",
              fx: p.x / CAMPUS_VIEWBOX.w,
              fy: p.y / CAMPUS_VIEWBOX.h,
              width: MAP_WIDTH.campusPlace,
            };
          }
        }
        return {
          kind: "box",
          box: CAMPUS_BOX,
          maxWidth: { px: 100000, perScreen: 0 },
          minWidth: MAP_WIDTH.campusOverviewMin,
        };
      }
      const floorNo = f ?? 1;
      const d = displayOf(b, floorNo);
      const size = { w: d.w, h: d.h };
      const onFloor = (id: string) => {
        const n = nodeById.get(id);
        return !!n && buildingOfNode(id) === b && (n.floor ?? 1) === floorNo && !isCampusAnchored(id);
      };
      const at = (id: string) => {
        const n = nodeById.get(id)!;
        return toDisplay(d, nodePoint(b, floorNo, n.x, n.y));
      };
      const routePts = (route?.path ?? []).filter(onFloor).map(at);
      if (routePts.length > 1) {
        return {
          kind: "box",
          box: boxAround(routePts, size),
          maxWidth: indoorWidth(b, floorNo, INDOOR_PX_PER_UNIT.routeMax),
        };
      }
      const here = ids.find(onFloor);
      if (here) {
        const p = at(here);
        return {
          kind: "point",
          fx: p.x / size.w,
          fy: p.y / size.h,
          width: indoorWidth(b, floorNo, INDOOR_PX_PER_UNIT.place),
        };
      }
      // The floor filling the screen (no empty margins), never too small to read.
      return {
        kind: "cover",
        fx: 0.5,
        fy: 0.5,
        alignTop: d.rotated,
        minWidth: indoorWidth(b, floorNo, readableScale(b, floorNo)),
        maxWidth: indoorWidth(b, floorNo, Math.max(readableScale(b, floorNo), INDOOR_PX_PER_UNIT.max)),
      };
    },
    [highlightId, destId, startId, route, campusRoute, displayOf, indoorWidth],
  );

  // A chatbot answer or search result: fly to the place and highlight it.
  // "context" (choosing a start): show the area around it on the campus map.
  const appliedPlace = useRef<number | null>(null);
  useEffect(() => {
    if (!focusPlace || appliedPlace.current === focusPlace.nonce) return;
    const context = focusPlace.mode === "context";
    const v = context ? null : placeView(focusPlace.id);
    const p = context ? pinPosCampus(focusPlace.id) : null;
    if (!v && !p) return;
    // Marked as applied only when it runs: a re-render in between cancels
    // the timer, and the effect then schedules it again.
    const timer = setTimeout(() => {
      appliedPlace.current = focusPlace.nonce;
      setMineId(focusPlace.mode === "mine" ? focusPlace.id : null);
      if (v && v.building) {
        // Inside a building: switch to its floor and zoom to the room.
        const d = displayOf(v.building, v.floor);
        const q = toDisplay(d, v.p);
        setHighlightId(focusPlace.id);
        goToView(v.building, v.floor);
        setZoomTarget({
          key: floorKey(v.building, v.floor),
          nonce: ++targetNonce.current,
          frame: {
            kind: "point",
            fx: q.x / d.w,
            fy: q.y / d.h,
            width: indoorWidth(
              v.building,
              v.floor,
              Math.max(INDOOR_PX_PER_UNIT.place, readableScale(v.building, v.floor)),
            ),
          },
        });
      } else if (v) {
        setHighlightId(focusPlace.id);
        goToView(null, null);
        setZoomTarget({
          key: "campus",
          nonce: ++targetNonce.current,
          frame: { kind: "point", fx: v.fx, fy: v.fy, width: MAP_WIDTH.campusPlace },
        });
      } else if (p) {
        goToView(null, null);
        setZoomTarget({
          key: "campus",
          nonce: ++targetNonce.current,
          frame: {
            kind: "point",
            fx: p.x / CAMPUS_VIEWBOX.w,
            fy: p.y / CAMPUS_VIEWBOX.h,
            width: MAP_WIDTH.campusDefault,
          },
        });
      }
    }, 0);
    return () => clearTimeout(timer);
  }, [focusPlace, goToView, displayOf, floorKey, indoorWidth]);

  useEffect(() => {
    if (!focusPlace) {
      const timer = setTimeout(() => {
        setHighlightId(null);
        setMineId(null);
      }, 0);
      return () => clearTimeout(timer);
    }
  }, [focusPlace]);

  // ---- locate button: bring the pinned places into view ----------------------
  useEffect(() => {
    if (!locateNote) return;
    const timer = setTimeout(() => setLocateNote(null), 2800);
    return () => clearTimeout(timer);
  }, [locateNote]);

  const locatePins = useCallback(() => {
    const ids = [...new Set([mineId, highlightId, selectedId, destId, startId])].filter(
      (id): id is string => !!id && nodeById.has(id),
    );
    const indoorOf = (id: string) => {
      const b = buildingOfNode(id);
      return b && !isCampusAnchored(id) ? { b, f: nodeById.get(id)!.floor ?? 1 } : null;
    };
    const frameFor = (pts: Pt[], size: { w: number; h: number }, width: MapWidth): MapFrame =>
      pts.length === 1
        ? { kind: "point", fx: pts[0].x / size.w, fy: pts[0].y / size.h, width }
        : { kind: "box", box: boxAround(pts, size), maxWidth: width };

    // Inside a building: pins on this floor, else another floor of it.
    if (phase === "building") {
      const here = ids.filter((id) => indoorOf(id)?.b === buildingId);
      if (here.length > 0) {
        const f = here.some((id) => indoorOf(id)!.f === floor) ? floor : indoorOf(here[0])!.f;
        const d = displayOf(buildingId, f);
        const pts = here
          .filter((id) => indoorOf(id)!.f === f)
          .map((id) => {
            const n = nodeById.get(id)!;
            return toDisplay(d, nodePoint(buildingId, f, n.x, n.y));
          });
        if (f !== floor) setFloor(f);
        setZoomTarget({
          key: floorKey(buildingId, f),
          nonce: ++targetNonce.current,
          frame: frameFor(pts, { w: d.w, h: d.h }, indoorWidth(buildingId, f, INDOOR_PX_PER_UNIT.place)),
        });
        return;
      }
    }

    // Campus: every pin (rooms show at their building) plus the route.
    const pts: Pt[] = ids.map(pinPosCampus).filter((p): p is Pt => !!p);
    if (route && campusRoute.length > 1) pts.push(...campusRoute);
    const { point } = getLocation();
    if (pts.length === 0 && point) pts.push(point);
    if (pts.length === 0) {
      setLocateNote("Nothing pinned yet. Search or tap a place to pin it.");
      return;
    }
    if (phase !== "campus") goToView(null, null);
    setZoomTarget({
      key: "campus",
      nonce: ++targetNonce.current,
      frame: frameFor(pts, CAMPUS_VIEWBOX, MAP_WIDTH.campusPlace),
    });
  }, [
    mineId,
    highlightId,
    selectedId,
    destId,
    startId,
    phase,
    buildingId,
    floor,
    displayOf,
    floorKey,
    indoorWidth,
    route,
    campusRoute,
    goToView,
  ]);

  // "Use My Current Location": move to the blue dot.
  const center = useLocationCenter();
  const appliedCenter = useRef(center);
  useEffect(() => {
    if (appliedCenter.current === center) return;
    const timer = setTimeout(() => {
      appliedCenter.current = center;
      const { point } = getLocation();
      if (!point) return;
      goToView(null, null);
      setZoomTarget({
        key: "campus",
        nonce: ++targetNonce.current,
        frame: {
          kind: "point",
          fx: point.x / CAMPUS_VIEWBOX.w,
          fy: point.y / CAMPUS_VIEWBOX.h,
          width: MAP_WIDTH.campusPlace,
        },
      });
    }, 0);
    return () => clearTimeout(timer);
  }, [center, goToView]);

  // A new route: frame it - the campus part, or the start floor for routes
  // that stay inside one building. Short routes are shown close up, long
  // ones zoom out only as far as needed.
  const appliedRoute = useRef(routeNonce);
  useEffect(() => {
    if (appliedRoute.current === routeNonce || !startId || !destId) return;
    if (!route) return;
    const startBuilding = buildingOfNode(startId);
    const sameBuilding = startBuilding !== null && startBuilding === buildingOfNode(destId);
    const b = sameBuilding ? startBuilding : null;
    const f = b ? nodeById.get(startId)?.floor ?? 1 : null;
    const timer = setTimeout(() => {
      appliedRoute.current = routeNonce;
      setHighlightId(null);
      goToView(b, f);
      setZoomTarget({
        key: b && f ? floorKey(b, f) : "campus",
        nonce: ++targetNonce.current,
        frame: navFrame(b, f),
      });
    }, 0);
    return () => clearTimeout(timer);
  }, [routeNonce, route, startId, destId, goToView, navFrame, floorKey]);

  // ---- "tap your current location" -----------------------------------------

  /** Map point under a click, in the SVG's own units. */
  const svgPoint = (event: ReactMouseEvent<SVGSVGElement>): Pt | null => {
    // Floor plans are drawn inside a cropped / rotated group: read the point
    // in that group's (the drawing's) own units.
    const root = event.currentTarget.querySelector<SVGGElement>("[data-plan-root]");
    const matrix = (root ?? event.currentTarget).getScreenCTM();
    if (!matrix) return null;
    const p = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
    return { x: p.x, y: p.y };
  };

  /** Nearest walkable point to a tap on open ground (campus or current floor). */
  const nearestWalkable = (p: Pt, indoor: boolean): string | null => {
    let best: string | null = null;
    let bestD = Infinity;
    for (const n of routingGraph.nodes) {
      const b = buildingOfNode(n.id);
      let q: Pt;
      if (indoor) {
        if (b !== buildingId || n.floor !== floor || isCampusAnchored(n.id)) continue;
        q = nodePoint(buildingId, floor, n.x, n.y);
      } else {
        if (b) continue;
        q = { x: n.x, y: n.y };
      }
      const d = Math.hypot(q.x - p.x, q.y - p.y);
      if (d < bestD) {
        bestD = d;
        best = n.id;
      }
    }
    return best;
  };

  const onGroundClick = (event: ReactMouseEvent<SVGSVGElement>, indoor: boolean) => {
    if (!picking || builderMode) return;
    const target = event.target as Element;
    if (target.closest("[role=button]")) return;
    const p = svgPoint(event);
    if (!p) return;
    const id = nearestWalkable(p, indoor);
    if (id) onPick?.(id);
  };

  // Selecting a place only highlights it; the page then offers
  // "Set as start" / "Set as destination" for it.
  const pick = (id: string) => {
    if (picking) {
      onPick?.(id);
      return;
    }
    setSelectedId(id);
    // Notify even when the same place is tapped again, so a dismissed
    // action card can be reopened.
    onSelect?.(id);
  };

  const selectManagedLocation = (
    id: string,
    fallbackName: string,
    location?: {
      buildingId?: BuildingId;
      floor?: number;
      nodeId?: string;
      kind?: AdminNameItem["kind"];
    },
  ) => {
    if (!isAdmin || !roomEditingMode) return;
    const current = managedItems.find((item) => item.id === id);
    const name = roomNames[id] ?? current?.name ?? fallbackName;
    if (
      editingRoomId &&
      editingRoomId !== id &&
      editingRoomName !== editingRoomOriginalName &&
      !window.confirm("Discard unsaved name changes?")
    )
      return;

    setSelectedManagedId(id);
    setEditingRoomId(id);
    setEditingRoomName(name);
    setEditingRoomOriginalName(name);
    setRoomNameError("");

    const buildingTarget = location?.buildingId ?? current?.buildingId;
    const floorTarget = location?.floor ?? current?.floor;
    if (location?.kind === "building" || current?.kind === "building") {
      setSelectedId(null);
      if (phase !== "campus") backToCampus();
      return;
    }
    if (buildingTarget) {
      setSelectedId(location?.nodeId ?? current?.nodeId ?? null);
      if (phase === "campus" || phase === "out" || phase === "in") {
        enterBuilding(buildingTarget, floorTarget ?? 1);
      } else {
        setBuildingId(buildingTarget);
        setFloor(floorTarget ?? 1);
      }
    } else {
      setSelectedId(location?.nodeId ?? current?.nodeId ?? id);
    }
  };

  const selectManagedItem = (item: AdminNameItem) => {
    selectManagedLocation(item.id, item.name, {
      buildingId: item.buildingId,
      floor: item.floor,
      nodeId: item.nodeId,
      kind: item.kind,
    });
  };

  const onShapeClick = (shape: CampusShape) => {
    if (builderMode) return;
    if (phase !== "campus") return;
    if (isAdmin && roomEditingMode) {
      if (shape.buildingId) {
        const buildingData = buildings.find(
          (candidate) => candidate.id === shape.buildingId,
        );
        const matchingRoomId = shape.id === "gym-stage" ? "stage" : shape.id;
        const match = buildingData?.floors
          .map((candidate) => ({
            floor: candidate.floor,
            room: candidate.rooms.find((room) => room.id === matchingRoomId),
          }))
          .find((entry) => !!entry.room);
        if (match?.room) {
          const id =
            match.room.nodeId ??
            syntheticRoomNameKey(shape.buildingId, match.floor, match.room.id);
          selectManagedLocation(id, shape.label.replace(/\n/g, " "), {
            buildingId: shape.buildingId,
            floor: match.floor,
            nodeId: match.room.nodeId,
            kind: "room",
          });
        } else {
          const fallback = buildingData?.name ?? shape.label;
          selectManagedLocation(buildingNameKey(shape.buildingId), fallback, {
            buildingId: shape.buildingId,
            kind: "building",
          });
        }
      } else {
        const representedBuilding = buildings.find(
          (candidate) => candidate.id === shape.id,
        );
        if (representedBuilding) {
          selectManagedLocation(
            buildingNameKey(representedBuilding.id),
            representedBuilding.name,
            {
              buildingId: representedBuilding.id,
              kind: "building",
            },
          );
        } else if (shape.nodeId) {
          selectManagedLocation(shape.nodeId, shape.label, {
            nodeId: shape.nodeId,
            kind: "area",
          });
        }
      }
      return;
    }
    if (shape.buildingId) {
      enterBuilding(shape.buildingId);
      return;
    }
    if (shape.nodeId) pick(shape.nodeId);
  };

  const selectNode = (id: string) => {
    if (isSelectableNode(id)) pick(id);
  };

  const cancelRoomNameEdit = useCallback(() => {
    setEditingRoomId(null);
    setEditingRoomName("");
    setEditingRoomOriginalName("");
    setRoomNameError("");
  }, []);

  const exitRoomEditingMode = useCallback((): boolean => {
    if (
      editingRoomName !== editingRoomOriginalName &&
      editingRoomId &&
      !window.confirm("You have unsaved room name changes. Leave editing mode?")
    ) {
      return false;
    }
    cancelRoomNameEdit();
    setRoomEditingMode(false);
    return true;
  }, [
    cancelRoomNameEdit,
    editingRoomId,
    editingRoomName,
    editingRoomOriginalName,
  ]);

  const toggleNameEditor = () => {
    if (roomEditingMode) {
      exitRoomEditingMode();
      return;
    }
    setBuilderMode(false);
    setRoomEditingMode(true);
    setNameSearch("");
    const previousItem = managedItems.find(
      (item) => item.id === selectedManagedId,
    );
    if (previousItem) {
      const savedName = roomNames[previousItem.id] ?? previousItem.name;
      setEditingRoomId(previousItem.id);
      setEditingRoomName(savedName);
      setEditingRoomOriginalName(savedName);
      setRoomNameError("");
    }
  };

  // Deep link from the admin dashboard: open the requested tool once the
  // session confirms the viewer is an admin.
  const appliedAdminTool = useRef(false);
  useEffect(() => {
    if (!isAdmin || !initialAdminTool || appliedAdminTool.current) return;
    appliedAdminTool.current = true;
    const timer = setTimeout(() => {
      if (initialAdminTool === "nodes") setBuilderMode(true);
      else setRoomEditingMode(true);
    }, 0);
    return () => clearTimeout(timer);
  }, [isAdmin, initialAdminTool]);

  useEffect(() => {
    if (!roomEditingMode) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      exitRoomEditingMode();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [roomEditingMode, exitRoomEditingMode]);

  const saveRoomNameEdit = async () => {
    if (!isAdmin || !editingRoomId || nameSaving) return;
    const name = editingRoomName.trim();
    if (!name) return setRoomNameError("Name cannot be empty.");
    if (name.length > 100)
      return setRoomNameError("Names must be 100 characters or fewer.");
    setNameSaving(true);
    setRoomNameError("");
    try {
      const response = await fetch("/api/admin/names", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: editingRoomId, name }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        setRoomNameError(data.error ?? "Could not save this name.");
        return;
      }
      const updatedNames =
        data.names && typeof data.names === "object"
          ? (data.names as Record<string, string>)
          : { ...roomNames, [editingRoomId]: name };
      setRoomNames(updatedNames);
      onNamesChange?.(updatedNames);
      if (Array.isArray(data.items)) setManagedItems(data.items);
      setEditingRoomName(name);
      setEditingRoomOriginalName(name);
    } catch {
      setRoomNameError("Could not reach the server. Please try again.");
    } finally {
      setNameSaving(false);
    }
  };

  useEffect(() => {
    onSelect?.(selectedId);
  }, [selectedId, onSelect]);

  const vb = planViewBox(plan.bounds);
  const indoorViewBox = indoorImage
    ? {
        x: 0,
        y: 0,
        w: indoorImage.rotate ? indoorImage.height : indoorImage.width,
        h: indoorImage.rotate ? indoorImage.width : indoorImage.height,
      }
    : vb;
  const campusViewBox = { x: 0, y: 0, ...CAMPUS_VIEWBOX };
  const activeViewBox = phase === "campus" ? campusViewBox : indoorViewBox;
  const activeMapKey = phase === "campus" ? "campus" : `${buildingId}-${floor}`;

  const builderCoordinatesFromEvent = (
    event: ReactMouseEvent<SVGSVGElement>,
    viewBox: Rect,
  ): BuilderCoordinates | null => {
    const root = event.currentTarget.querySelector<SVGGElement>("[data-plan-root]");
    const matrix = (root ?? event.currentTarget).getScreenCTM();
    let displayX: number;
    let displayY: number;
    if (matrix) {
      const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(
        matrix.inverse(),
      );
      displayX = point.x;
      displayY = point.y;
    } else {
      const bounds = event.currentTarget.getBoundingClientRect();
      if (bounds.width === 0 || bounds.height === 0) return null;
      const scale = Math.min(
        bounds.width / viewBox.w,
        bounds.height / viewBox.h,
      );
      const offsetX = (bounds.width - viewBox.w * scale) / 2;
      const offsetY = (bounds.height - viewBox.h * scale) / 2;
      displayX = viewBox.x + (event.clientX - bounds.left - offsetX) / scale;
      displayY = viewBox.y + (event.clientY - bounds.top - offsetY) / scale;
    }
    return {
      x: Number(displayX.toFixed(1)),
      y: Number(displayY.toFixed(1)),
      displayX: Number(displayX.toFixed(1)),
      displayY: Number(displayY.toFixed(1)),
    };
  };

  const updateBuilderCursor = (
    event: ReactMouseEvent<SVGSVGElement>,
    mapKey: string,
    viewBox: Rect,
  ) => {
    if (!builderMode) return;
    const coordinates = builderCoordinatesFromEvent(event, viewBox);
    if (!coordinates) return;
    setBuilderCursor({ mapKey, ...coordinates });
  };

  const addBuilderPoint = (
    event: ReactMouseEvent<SVGSVGElement>,
    mapKey: string,
    viewBox: Rect,
  ) => {
    if (!builderMode) return;
    const coordinates = builderCoordinatesFromEvent(event, viewBox);
    if (!coordinates) return;
    setBuilderPoints((points) => [
      ...points,
      {
        id: points.length + 1,
        mapKey,
        label:
          phase === "campus"
            ? "Campus"
            : `${currentBuildingName}, ${currentFloorName}`,
        ...coordinates,
      },
    ]);
  };

  const builderText = builderPoints
    .map(
      (point) =>
        `${point.id}. ${point.label}: x: ${point.x}, y: ${point.y}` +
        (point.mapKey.startsWith("old-")
          ? ` (display x: ${point.displayX}, y: ${point.displayY})`
          : ""),
    )
    .join("\n");
  const currentBuildingName = buildingDisplayName(
    roomNames,
    buildingId,
    building.name,
  );
  const currentFloorName = floorDisplayName(
    roomNames,
    buildingId,
    floor,
    plan.name,
  );
  const phaseLabel =
    phase === "building" || phase === "out" || phase === "in"
      ? `${currentBuildingName} · ${currentFloorName}`
      : "Campus overview";
  const visibleManagedItems = managedItems.filter((item) =>
    `${item.name} ${item.context} ${item.id}`
      .toLowerCase()
      .includes(nameSearch.trim().toLowerCase()),
  );
  const selectedManagedItem = managedItems.find(
    (item) => item.id === selectedManagedId,
  );
  const locationSelectGroups = useMemo(
    () => buildSelectGroups(roomNames),
    [roomNames],
  );

  // ---- indoor view values -------------------------------------------------
  const indoorD = displayOf(buildingId, floor);
  const unitScale = unitsPerMapUnit(buildingId, floor);
  const hallW = 150 * unitScale;
  const hallways = phase === "building" || phase === "out" ? floorHallways(buildingId, floor) : [];
  const narrow = stageSize.w > 0 && stageSize.w < 520;
  const floorCategories = [
    ...new Set(
      plan.rooms.map((room) =>
        roomCategory(
          room.type,
          displayName(roomNames, room.nodeId ?? syntheticRoomNameKey(buildingId, floor, room.id), room.label),
        ),
      ),
    ),
  ];
  // Legend wording: a category's own room type when every room of it on
  // this floor shares one ("CL Laboratory Room"), else the category name.
  const floorCategoryLabel = (c: RoomCategory): string => {
    const types = new Set(
      plan.rooms
        .filter(
          (room) =>
            roomCategory(
              room.type,
              displayName(roomNames, room.nodeId ?? syntheticRoomNameKey(buildingId, floor, room.id), room.label),
            ) === c,
        )
        .map((room) => room.type),
    );
    return types.size === 1 ? [...types][0] : CATEGORY_LABEL[c];
  };
  const floorHasClaimable = plan.rooms.some((room) => !!room.nodeId && !!nodeById.get(room.nodeId)?.claimable);

  // Which floors of this building the route uses, and where it starts / ends.
  const routeFloors = new Set<number>();
  route?.path.forEach((id) => {
    const n = nodeById.get(id);
    if (n && buildingOfNode(id) === buildingId && !isCampusAnchored(id)) routeFloors.add(n.floor ?? 1);
  });
  const floorOfHere = (id: string | null | undefined) => {
    const n = id ? nodeById.get(id) : null;
    return n && buildingOfNode(id!) === buildingId && !isCampusAnchored(id!) ? n.floor ?? 1 : null;
  };
  const startFloor = floorOfHere(startId);
  const destFloor = floorOfHere(destId);

  // Floor changes / exits on this floor of the route, as tappable markers.
  const floorTags: {
    key: string;
    at: Pt;
    label: string;
    tone: "up" | "down" | "exit" | "enter";
    go?: { building: BuildingId | null; floor: number };
  }[] = [];
  if (route && phase === "building") {
    const here = (id: string) => {
      const n = nodeById.get(id);
      return !!n && buildingOfNode(id) === buildingId && n.floor === floor && !isCampusAnchored(id);
    };
    const path = route.path;
    for (let i = 0; i < path.length - 1; i++) {
      const a = path[i];
      const c = path[i + 1];
      const na = nodeById.get(a)!;
      const nc = nodeById.get(c)!;
      const bc = buildingOfNode(c);
      if (here(a) && !here(c)) {
        const at = nodePoint(buildingId, floor, na.x, na.y);
        if (bc === buildingId && !isCampusAnchored(c)) {
          const up = (nc.floor ?? 1) > floor;
          const to = nc.floor ?? 1;
          floorTags.push({
            key: `t${i}`,
            at,
            label: `${up ? "↑" : "↓"} ${floorShort(roomNames, buildingId, to)}`,
            tone: up ? "up" : "down",
            go: { building: buildingId, floor: to },
          });
        } else if (bc && bc !== buildingId) {
          const to = nc.floor ?? 1;
          floorTags.push({
            key: `t${i}`,
            at,
            label: `→ ${buildingDisplayName(roomNames, bc, buildingById[bc].name)}`,
            tone: "exit",
            go: { building: bc, floor: to },
          });
        } else {
          floorTags.push({ key: `t${i}`, at, label: "Exit ↗", tone: "exit", go: { building: null, floor: 1 } });
        }
      }
    }
    // Where the route comes in from outside.
    for (let i = 1; i < path.length; i++) {
      const a = path[i - 1];
      const c = path[i];
      if (!here(a) && here(c) && (buildingOfNode(a) !== buildingId || isCampusAnchored(a))) {
        const nc = nodeById.get(c)!;
        floorTags.push({
          key: `e${i}`,
          at: nodePoint(buildingId, floor, nc.x, nc.y),
          label: "Entrance",
          tone: "enter",
        });
      }
    }
  }

  return (
    <div className={styles.root}>
      {isAdmin && (
        <section className={styles.builderPanel} aria-label="Admin map tools">
          <div className={styles.builderActions}>
            <span className={styles.adminBadge}>Admin tools</span>
            <button
              type="button"
              className={styles.builderButton}
              aria-pressed={roomEditingMode}
              onClick={toggleNameEditor}
            >
              {roomEditingMode ? "Close name editor" : "Edit location names"}
            </button>
            <button
              type="button"
              className={styles.builderButton}
              aria-pressed={builderMode}
              onClick={() => {
                if (!builderMode && roomEditingMode && !exitRoomEditingMode())
                  return;
                setBuilderMode((active) => !active);
              }}
            >
              {builderMode ? "Stop node builder" : "Build map nodes"}
            </button>
            {builderMode && (
              <span className={styles.builderHint}>
                Move the cursor to preview coordinates, then click once per
                node.
              </span>
            )}
            {builderMode && builderCursor && (
              <span className={styles.builderCursor}>
                Cursor: x {builderCursor.x}, y {builderCursor.y}
              </span>
            )}
            {builderPoints.length > 0 && (
              <button
                type="button"
                className={styles.builderClear}
                onClick={() => setBuilderPoints([])}
              >
                Clear coordinates
              </button>
            )}
          </div>
          {builderPoints.length > 0 && (
            <pre className={styles.builderOutput} aria-live="polite">
              {builderText}
            </pre>
          )}
        </section>
      )}
      <div
        className={`${styles.layout} ${hideSidebar ? styles.noSidebar : ""} ${
          isAdmin && roomEditingMode ? styles.layoutWithEditor : ""
        }`}
      >
        {isAdmin && roomEditingMode && (
          <aside
            className={styles.adminEditor}
            aria-label="Location name editor"
          >
            <div className={styles.editorHeader}>
              <div>
                <strong>Manage map names</strong>
                <span>Buildings, floors, rooms and campus areas</span>
              </div>
              <button
                type="button"
                className={styles.editorClose}
                onClick={() => exitRoomEditingMode()}
                aria-label="Close name editor"
                title="Close name editor"
              >
                ×
              </button>
            </div>
            <input
              className={styles.editorSearch}
              value={nameSearch}
              onChange={(event) => setNameSearch(event.target.value)}
              placeholder="Search locations…"
              aria-label="Search locations"
            />
            <div
              className={styles.editorList}
              role="listbox"
              aria-label="Available locations"
            >
              {visibleManagedItems.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  role="option"
                  aria-selected={selectedManagedId === item.id}
                  className={`${styles.editorItem} ${
                    selectedManagedId === item.id ? styles.editorItemActive : ""
                  }`}
                  onClick={() => selectManagedItem(item)}
                  disabled={nameSaving}
                >
                  <span className={styles.editorItemTop}>
                    <span className={styles.editorKind}>{item.kind}</span>
                    <span className={styles.editorItemName}>{item.name}</span>
                  </span>
                  <span className={styles.editorContext}>{item.context}</span>
                </button>
              ))}
              {visibleManagedItems.length === 0 && (
                <p className={styles.editorEmpty}>No matching locations.</p>
              )}
            </div>
            <div className={styles.editorForm}>
              <div className={styles.editorFormHeading}>
                <strong>
                  {selectedManagedItem
                    ? "Edit selected name"
                    : "Select a location"}
                </strong>
                {selectedManagedItem && <span>{selectedManagedItem.kind}</span>}
              </div>
              <label
                className={styles.editorLabel}
                htmlFor="atlas-managed-name"
              >
                Current name
              </label>
              <input
                id="atlas-managed-name"
                className={styles.editorInput}
                value={editingRoomId ? editingRoomName : ""}
                onChange={(event) => setEditingRoomName(event.target.value)}
                disabled={!editingRoomId || nameSaving}
                maxLength={100}
                placeholder="Select a building, floor or room above"
                onKeyDown={(event) => {
                  if (event.key === "Enter") saveRoomNameEdit();
                  if (event.key === "Escape") {
                    const savedName = selectedManagedId
                      ? roomNames[selectedManagedId] ??
                        selectedManagedItem?.name ??
                        ""
                      : "";
                    setEditingRoomName(savedName);
                    setEditingRoomOriginalName(savedName);
                    setRoomNameError("");
                  }
                }}
              />
              <div className={styles.editorButtons}>
                <button
                  type="button"
                  className={styles.editorSave}
                  onClick={saveRoomNameEdit}
                  disabled={
                    !editingRoomId ||
                    nameSaving ||
                    !editingRoomName.trim() ||
                    editingRoomName.trim() === editingRoomOriginalName
                  }
                >
                  {nameSaving ? "Saving…" : "Save name"}
                </button>
                <button
                  type="button"
                  className={styles.editorCancel}
                  disabled={!editingRoomId || nameSaving}
                  onClick={() => {
                    const savedName = selectedManagedId
                      ? roomNames[selectedManagedId] ??
                        selectedManagedItem?.name ??
                        ""
                      : "";
                    setEditingRoomName(savedName);
                    setEditingRoomOriginalName(savedName);
                    setRoomNameError("");
                  }}
                >
                  Cancel
                </button>
              </div>
              {roomNameError && (
                <p className={styles.editorError} role="alert">
                  {roomNameError}
                </p>
              )}
              <p className={styles.editorHint}>
                Selecting an item also highlights its location on the map.
              </p>
            </div>
          </aside>
        )}
        <div
          className={styles.stage}
          ref={stageRef}
          style={
            {
              "--map-inset-top": `${pageInsets?.top ?? 0}px`,
              "--map-inset-left": `${pageInsets?.left ?? 0}px`,
            } as React.CSSProperties
          }
        >
          <div className={styles.srOnly} aria-live="polite">
            {phaseLabel}
          </div>

          <ZoomPan
            resetKey={
              phase === "campus"
                ? "campus"
                : phase === "building"
                ? floorKey(buildingId, floor)
                : null
            }
            target={zoomTarget}
            home={phase === "campus" ? navFrame(null, null) : navFrame(buildingId, floor)}
            aspect={phase === "building" || phase === "out" ? indoorD.w / indoorD.h : 16 / 9}
            insets={{
              // Inside a building the back button sits under the tabs.
              top: (pageInsets?.top ?? 0) + (phase === "building" && !hideBackButton ? 50 : 0),
              bottom: pageInsets?.bottom ?? 0,
              // Map controls on the right; floor rail on the left (they float
              // over the map on narrow phones, so only part is kept clear).
              right: (pageInsets?.right ?? 0) + (narrow ? 36 : 60),
              left:
                (pageInsets?.left ?? 0) +
                (phase === "building" && building.floors.length > 1 ? (narrow ? 58 : 72) : 0),
            }}
            onLocate={locatePins}
            fitFrame={
              phase === "campus"
                ? { kind: "box", box: CAMPUS_BOX, maxWidth: { px: 100000, perScreen: 0 } }
                : { kind: "box", box: { x0: 0, y0: 0, x1: 1, y1: 1 }, maxWidth: { px: 100000, perScreen: 0 } }
            }
            fullScreen={fullScreen}
            legend={
              phase === "campus" || phase === "building"
                ? { active: legendOpen, toggle: () => setLegendOpen((o) => !o) }
                : undefined
            }
          >
            <div
              className={`${styles.campusLayer} ${
                phase === "out" ? styles.fast : ""
              } ${picking ? styles.picking : ""}`}
              style={{
                transform: zoomed ? zoomTransform(buildingId) : "none",
                opacity: zoomed ? 0 : 1,
                pointerEvents: phase === "campus" ? "auto" : "none",
              }}
            >
              <svg
                viewBox={`0 0 ${CAMPUS_VIEWBOX.w} ${CAMPUS_VIEWBOX.h}`}
                className={styles.svg}
                role="img"
                aria-label="Campus map"
                onClick={(event) => {
                  onGroundClick(event, false);
                  addBuilderPoint(event, "campus", {
                    x: 0,
                    y: 0,
                    ...CAMPUS_VIEWBOX,
                  });
                }}
                onMouseMove={(event) =>
                  updateBuilderCursor(event, "campus", {
                    x: 0,
                    y: 0,
                    ...CAMPUS_VIEWBOX,
                  })
                }
                onMouseLeave={() => setBuilderCursor(null)}
              >
                {/* Grounds, then walkways, then places (same look as the floor plans). */}
                <rect
                  x={CAMPUS_CONTENT.x}
                  y={CAMPUS_CONTENT.y}
                  width={CAMPUS_CONTENT.w}
                  height={CAMPUS_CONTENT.h}
                  rx={120}
                  className={styles.campusSlab}
                  pointerEvents="none"
                />
                {builderMode ? (
                  // Admin tracing works on the original drawing.
                  <image
                    href={campusMap01.src}
                    x="0"
                    y="0"
                    width={CAMPUS_VIEWBOX.w}
                    height={CAMPUS_VIEWBOX.h}
                    preserveAspectRatio="none"
                    pointerEvents="none"
                    opacity={0.5}
                  />
                ) : (
                  <g pointerEvents="none">
                    {campusWalkways().map(([a, b], i) => (
                      <line
                        key={`we${i}`}
                        x1={a.x}
                        y1={a.y}
                        x2={b.x}
                        y2={b.y}
                        strokeWidth={118}
                        className={styles.hallEdge}
                      />
                    ))}
                    {campusWalkways().map(([a, b], i) => (
                      <line
                        key={`wf${i}`}
                        x1={a.x}
                        y1={a.y}
                        x2={b.x}
                        y2={b.y}
                        strokeWidth={92}
                        className={styles.hallFill}
                      />
                    ))}
                  </g>
                )}
                <g className={styles.campusTiles}>
                {campusShapes.map((s) => {
                  const representedBuildingId =
                    s.buildingId ??
                    buildings.find((candidate) => candidate.id === s.id)?.id;
                  const buildingData = representedBuildingId
                    ? buildings.find(
                        (candidate) => candidate.id === representedBuildingId,
                      )
                    : undefined;
                  const matchingRoomId = s.id === "gym-stage" ? "stage" : s.id;
                  const matchingRoom = buildingData?.floors
                    .map((candidate) => ({
                      floor: candidate.floor,
                      room: candidate.rooms.find(
                        (room) => room.id === matchingRoomId,
                      ),
                    }))
                    .find((entry) => !!entry.room);
                  const shapeRoomKey =
                    matchingRoom?.room && representedBuildingId
                      ? matchingRoom.room.nodeId ??
                        syntheticRoomNameKey(
                          representedBuildingId,
                          matchingRoom.floor,
                          matchingRoom.room.id,
                        )
                      : undefined;
                  const shapeManagedId =
                    shapeRoomKey ??
                    (representedBuildingId
                      ? buildingNameKey(representedBuildingId)
                      : s.nodeId);
                  const shapeName =
                    shapeRoomKey && matchingRoom?.room
                      ? displayName(roomNames, shapeRoomKey, s.label)
                      : representedBuildingId
                      ? displayName(
                          roomNames,
                          buildingNameKey(representedBuildingId),
                          s.label,
                        )
                      : displayName(roomNames, s.nodeId, s.label);
                  const shapeClipId = `campus-label-${s.id}`.replace(
                    /[^a-zA-Z0-9_-]/g,
                    "-",
                  );
                  const shapeLabelLayout = fitMapLabel(
                    shapeName,
                    s.vertical ? s.h : s.w,
                    s.vertical ? s.w : s.h,
                    CAMPUS_LABEL_MAX,
                    CAMPUS_LABEL_SCALE,
                  );
                  const kind = pinKind(s.nodeId);
                  const selectable = !!s.nodeId || !!s.buildingId;
                  const tone = campusTone(s.type, s.label, representedBuildingId);
                  const isSel =
                    (selectedId && selectedId === s.nodeId) ||
                    (highlightId && highlightId === s.nodeId) ||
                    (roomEditingMode &&
                      shapeManagedId &&
                      selectedManagedId === shapeManagedId);
                  const faded =
                    !!emphasis &&
                    !(representedBuildingId && emphasis.buildings.has(representedBuildingId)) &&
                    !(s.nodeId && emphasis.nodes.has(s.nodeId));
                  const holdsMine =
                    !!mineId && !!representedBuildingId && buildingOfNode(mineId) === representedBuildingId;
                  const cls = [
                    styles.campusTile,
                    styles[`ct_${tone}`],
                    representedBuildingId === "cl-n" || representedBuildingId === "cl-s" ? styles.ct_annex : "",
                    holdsMine ? styles.tileMine : "",
                    faded ? styles.faded : "",
                    isSel ? styles.roomSelected : "",
                    kind === "start" ? styles.roomStart : "",
                    kind === "dest" ? styles.roomDest : "",
                  ].join(" ");
                  const cx = s.x + s.w / 2;
                  const cy = s.y + s.h / 2;
                  const enterable = !!representedBuildingId && s.id !== "gym-stage";
                  return (
                    <g
                      key={s.id}
                      className={`${styles.roomGroup} ${selectable ? styles.hoverable : ""}`}
                      onClick={() => onShapeClick(s)}
                      role={selectable ? "button" : undefined}
                      tabIndex={selectable ? 0 : undefined}
                      aria-label={
                        selectable ? `${shapeName}, select` : undefined
                      }
                      onKeyDown={(e) => {
                        if (
                          selectable &&
                          (e.key === "Enter" || e.key === " ")
                        ) {
                          e.preventDefault();
                          onShapeClick(s);
                        }
                      }}
                    >
                      <rect
                        x={s.x}
                        y={s.y}
                        width={s.w}
                        height={s.h}
                        rx={Math.min(CAMPUS_TILE_R, s.w / 3, s.h / 3)}
                        className={cls}
                      />
                      {enterable && <EnterBadge x={s.x + s.w} y={s.y} tile={Math.min(s.w, s.h)} />}
                      <defs>
                        <clipPath
                          id={shapeClipId}
                          clipPathUnits="userSpaceOnUse"
                        >
                          {/* The clip is applied in the text's own (rotated)
                              frame, so vertical shapes swap width/height. */}
                          <rect
                            x={cx - (s.vertical ? s.h : s.w) / 2 + 4}
                            y={cy - (s.vertical ? s.w : s.h) / 2 + 4}
                            width={Math.max(1, (s.vertical ? s.h : s.w) - 8)}
                            height={Math.max(1, (s.vertical ? s.w : s.h) - 8)}
                          />
                        </clipPath>
                      </defs>
                      <text
                        clipPath={`url(#${shapeClipId})`}
                        x={cx}
                        y={cy}
                        // The map images carry no text, so every shape shows
                        // its saved name, or its default name when none is saved.
                        className={styles.label}
                        fontSize={shapeLabelLayout.fontSize}
                        textAnchor="middle"
                        dominantBaseline="central"
                        transform={
                          s.vertical ? `rotate(-90 ${cx} ${cy})` : undefined
                        }
                      >
                        {shapeLabelLayout.lines.map((line, index) => (
                          <tspan
                            key={index}
                            x={cx}
                            dy={
                              index === 0
                                ? -(
                                    (shapeLabelLayout.lines.length - 1) *
                                    shapeLabelLayout.fontSize *
                                    0.58
                                  )
                                : shapeLabelLayout.fontSize * 1.16
                            }
                          >
                            {line}
                          </tspan>
                        ))}
                      </text>
                      <title>{shapeName}</title>
                    </g>
                  );
                })}

                {buildings
                  .filter((b) => b.id === "old" || b.id === "new")
                  .map((b) => {
                    const cx = b.rect.x + b.rect.w / 2;
                    const cy = b.rect.y + b.rect.h / 2;
                    const buildingLabel = buildingDisplayName(
                      roomNames,
                      b.id,
                      b.name,
                    );
                    const buildingClipId = `building-label-${b.id}`;
                    // Horizontal label, kept within the building footprint.
                    const buildingLabelLayout = fitMapLabel(
                      buildingLabel,
                      b.rect.w,
                      b.rect.h,
                      CAMPUS_LABEL_MAX * 1.4,
                      CAMPUS_LABEL_SCALE,
                    );
                    const outline =
                      b.id === "old"
                        ? roundedPath(OLD_BUILDING_OUTLINE, CAMPUS_TILE_R * 1.4)
                        : null;
                    const holdsMine = !!mineId && buildingOfNode(mineId) === b.id;
                    const buildingSelected =
                      roomEditingMode && selectedManagedId === buildingNameKey(b.id);
                    const buildingKind =
                      startId === b.entranceId ? "start" : destId === b.entranceId ? "dest" : null;
                    return (
                      <g
                        key={b.id}
                        className={`${styles.roomGroup} ${styles.hoverable}`}
                        onClick={() => {
                          if (builderMode || phase !== "campus") return;
                          if (isAdmin && roomEditingMode) {
                            selectManagedLocation(
                              buildingNameKey(b.id),
                              buildingDisplayName(roomNames, b.id, b.name),
                              {
                                buildingId: b.id,
                                kind: "building",
                              },
                            );
                          } else {
                            enterBuilding(b.id);
                          }
                        }}
                        role="button"
                        tabIndex={0}
                        aria-label={`${buildingDisplayName(
                          roomNames,
                          b.id,
                          b.name,
                        )}, open floor plans`}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault();
                            if (phase === "campus") {
                              if (isAdmin && roomEditingMode) {
                                selectManagedLocation(
                                  buildingNameKey(b.id),
                                  buildingDisplayName(roomNames, b.id, b.name),
                                  {
                                    buildingId: b.id,
                                    kind: "building",
                                  },
                                );
                              } else {
                                enterBuilding(b.id);
                              }
                            }
                          }
                        }}
                      >
                        {(() => {
                          const tileCls = [
                            styles.campusTile,
                            styles.ct_building,
                            holdsMine ? styles.tileMine : "",
                            emphasis && !emphasis.buildings.has(b.id) ? styles.faded : "",
                            buildingSelected ? styles.roomSelected : "",
                            buildingKind === "start" ? styles.roomStart : "",
                            buildingKind === "dest" ? styles.roomDest : "",
                          ].join(" ");
                          // One continuous footprint (the Old Building's
                          // eight sides), never split into separate blocks.
                          return outline ? (
                            <path d={outline} className={tileCls} />
                          ) : (
                            <rect
                              x={b.rect.x}
                              y={b.rect.y}
                              width={b.rect.w}
                              height={b.rect.h}
                              rx={CAMPUS_TILE_R * 1.4}
                              className={tileCls}
                            />
                          );
                        })()}
                        <EnterBadge x={b.rect.x + b.rect.w} y={b.rect.y} tile={b.id === "old" ? 700 : Math.min(b.rect.w, b.rect.h)} />
                        <defs>
                          <clipPath
                            id={buildingClipId}
                            clipPathUnits="userSpaceOnUse"
                          >
                            <rect
                              x={b.rect.x + 4}
                              y={b.rect.y + 4}
                              width={Math.max(1, b.rect.w - 8)}
                              height={Math.max(1, b.rect.h - 8)}
                            />
                          </clipPath>
                        </defs>
                        <text
                          clipPath={`url(#${buildingClipId})`}
                          x={cx}
                          y={cy}
                          className={styles.label}
                          fontSize={buildingLabelLayout.fontSize}
                          textAnchor="middle"
                          dominantBaseline="central"
                        >
                          {buildingLabelLayout.lines.map((line, index) => (
                            <tspan
                              key={index}
                              x={cx}
                              dy={
                                index === 0
                                  ? -(
                                      (buildingLabelLayout.lines.length - 1) *
                                      buildingLabelLayout.fontSize *
                                      0.58
                                    )
                                  : buildingLabelLayout.fontSize * 1.16
                              }
                            >
                              {line}
                            </tspan>
                          ))}
                        </text>
                        <text
                          x={cx}
                          y={b.rect.y + b.rect.h - 14}
                          className={styles.imageLabelHidden}
                          fontSize={8}
                          textAnchor="middle"
                        >
                          Tap to enter
                        </text>
                        <title>{`${buildingDisplayName(
                          roomNames,
                          b.id,
                          b.name,
                        )}: click to see the floor plans`}</title>
                      </g>
                    );
                  })}
                </g>

                <RouteLine points={campusRoute} />

                {highlightId &&
                  highlightId !== startId &&
                  highlightId !== destId &&
                  (() => {
                    const p = pinPosCampus(highlightId);
                    const mine = mineId === highlightId;
                    return p ? (
                      <>
                        <Pin
                          x={p.x}
                          y={p.y}
                          color={mine ? "#0d9488" : "#4f46e5"}
                          label="★"
                          viewBoxWidth={CAMPUS_VIEWBOX.w}
                          ring
                          pulse
                          title={mine ? "Your claimed room" : undefined}
                        />
                        {mine && (
                          <Tag x={p.x} y={p.y} label="Your room" tone="mine" viewBoxWidth={CAMPUS_VIEWBOX.w} lift={36} />
                        )}
                      </>
                    ) : null;
                  })()}
                {destId &&
                  (() => {
                    const p = pinPosCampus(destId);
                    return p ? (
                      <Pin
                        x={p.x}
                        y={p.y}
                        color="#dc2626"
                        label="B"
                        viewBoxWidth={CAMPUS_VIEWBOX.w}
                        ring={highlightId === destId || picking}
                        pulse
                        title="Destination"
                      />
                    ) : null;
                  })()}
                <FixedStartOnly>
                  {startId &&
                    (() => {
                      const p = pinPosCampus(startId);
                      return p ? (
                        <Pin
                          x={p.x}
                          y={p.y}
                          color="#16a34a"
                          label="A"
                          viewBoxWidth={CAMPUS_VIEWBOX.w}
                          ring={picking}
                          title="Starting point"
                        />
                      ) : null;
                    })()}
                </FixedStartOnly>

                <UserLocationMarker />
                {builderMode &&
                  builderPoints
                    .filter((point) => point.mapKey === "campus")
                    .map((point) => (
                      <g key={`builder-${point.id}`} pointerEvents="none">
                        <circle
                          cx={point.displayX}
                          cy={point.displayY}
                          r={4}
                          fill="#f97316"
                          stroke="#ffffff"
                          strokeWidth={2}
                        />
                        <text
                          x={point.displayX + 7}
                          y={point.displayY - 7}
                          className={styles.builderMarkerLabel}
                        >
                          {point.id}
                        </text>
                      </g>
                    ))}
              </svg>
            </div>

            {(phase === "building" || phase === "out") && (
              <div
                className={`${styles.indoorLayer} ${
                  phase === "out" ? styles.indoorExit : styles.indoorEnter
                } ${picking ? styles.picking : ""}`}
              >
                <svg
                  key={`${buildingId}-${floor}-${indoorD.rotated ? "r" : "n"}`}
                  viewBox={`0 0 ${indoorD.w} ${indoorD.h}`}
                  className={`${styles.svg} ${styles.floorSvg}`}
                  role="img"
                  aria-label={`${currentBuildingName}, ${currentFloorName} floor plan`}
                  onClick={(event) => {
                    onGroundClick(event, true);
                    addBuilderPoint(event, activeMapKey, activeViewBox);
                  }}
                  onMouseMove={(event) =>
                    updateBuilderCursor(event, activeMapKey, activeViewBox)
                  }
                  onMouseLeave={() => setBuilderCursor(null)}
                >
                  {/* Everything below is in the floor drawing's own units;
                      the group crops (and on portrait screens rotates) it. */}
                  <g data-plan-root transform={indoorD.transform}>
                    <rect
                      x={indoorD.crop.x}
                      y={indoorD.crop.y}
                      width={indoorD.crop.w}
                      height={indoorD.crop.h}
                      rx={40 * unitScale}
                      className={styles.floorSlab}
                    />
                    {indoorImage && (
                      <image
                        href={indoorImage.src}
                        x="0"
                        y="0"
                        width={indoorImage.width}
                        height={indoorImage.height}
                        preserveAspectRatio="none"
                        pointerEvents="none"
                        className={styles.planImage}
                      />
                    )}
                    {!indoorImage &&
                      plan.open.map((o, i) => {
                        const r = planRect(o);
                        return (
                          <rect
                            key={i}
                            x={r.x}
                            y={r.y}
                            width={r.w}
                            height={r.h}
                            rx={14}
                            className={styles.openArea}
                          />
                        );
                      })}

                    {/* Hallways, drawn from the walkable-path data. */}
                    <g className={styles.hallways} pointerEvents="none">
                      {hallways.map(([a, b], i) => (
                        <line
                          key={`c${i}`}
                          x1={a.x}
                          y1={a.y}
                          x2={b.x}
                          y2={b.y}
                          strokeWidth={hallW + 26 * unitScale}
                          className={styles.hallEdge}
                        />
                      ))}
                      {hallways.map(([a, b], i) => (
                        <line
                          key={`f${i}`}
                          x1={a.x}
                          y1={a.y}
                          x2={b.x}
                          y2={b.y}
                          strokeWidth={hallW}
                          className={styles.hallFill}
                        />
                      ))}
                    </g>

                    {plan.rooms.map((room: PlanRoom) => {
                      const r = roomRect(buildingId, floor, room);
                      if (!r) return null;
                      const managedRoomId =
                        room.nodeId ?? syntheticRoomNameKey(buildingId, floor, room.id);
                      const displayRoomName = displayName(roomNames, managedRoomId, room.label);
                      const category = roomCategory(room.type, displayRoomName);
                      // Labels stay upright: on a rotated floor they are
                      // turned back and fitted to the rotated room.
                      const labelLayout = fitMapLabel(
                        displayRoomName,
                        indoorD.rotated ? r.h : r.w,
                        indoorD.rotated ? r.w : r.h,
                        // Same physical cap on every floor (~200 map units).
                        200 * unitScale,
                        2.6,
                      );
                      const lines = labelLayout.lines;
                      const fs = labelLayout.fontSize;
                      const roomClipId = `room-label-${buildingId}-${floor}-${room.id}`.replace(
                        /[^a-zA-Z0-9_-]/g,
                        "-",
                      );
                      const selectable =
                        roomEditingMode ||
                        (!!room.nodeId &&
                          (isSelectableNode(room.nodeId) || !!room.openBuildingId));
                      const kind = pinKind(room.nodeId);
                      const claimable = !!room.nodeId && !!nodeById.get(room.nodeId)?.claimable;
                      const occupied = claimable && !!claims[room.nodeId!];
                      const isSel =
                        (selectedId && selectedId === room.nodeId) ||
                        (highlightId && highlightId === room.nodeId) ||
                        (roomEditingMode && selectedManagedId === managedRoomId);
                      const cls = [
                        styles.indoorRoom,
                        styles[`cat_${category}`],
                        room.placeholder ? styles.placeholder : "",
                        selectable ? styles.hoverable : "",
                        isSel ? styles.roomSelected : "",
                        kind === "start" ? styles.roomStart : "",
                        kind === "dest" ? styles.roomDest : "",
                      ].join(" ");
                      const cx = r.x + r.w / 2;
                      const cy = r.y + r.h / 2;
                      const activate = () => {
                        if (builderMode) return;
                        if (isAdmin && roomEditingMode) {
                          selectManagedLocation(managedRoomId, displayRoomName, {
                            buildingId,
                            floor,
                            nodeId: room.nodeId,
                            kind: "room",
                          });
                          return;
                        }
                        if (room.openBuildingId) {
                          enterBuilding(room.openBuildingId, room.openFloor ?? 1);
                        } else if (room.nodeId) {
                          selectNode(room.nodeId);
                        }
                      };
                      const badgeR = Math.min(r.w, r.h) * 0.09;
                      return (
                        <g
                          key={room.id}
                          className={styles.roomGroup}
                          onClick={activate}
                          role={selectable ? "button" : undefined}
                          tabIndex={selectable ? 0 : undefined}
                          aria-label={
                            selectable
                              ? `${displayRoomName.replace("\n", " ")}, ${CATEGORY_LABEL[category]}${
                                  occupied ? ", occupied" : ""
                                }`
                              : undefined
                          }
                          onKeyDown={(e) => {
                            if (selectable && (e.key === "Enter" || e.key === " ")) {
                              e.preventDefault();
                              activate();
                            }
                          }}
                        >
                          <rect
                            x={r.x}
                            y={r.y}
                            width={r.w}
                            height={r.h}
                            rx={Math.min(72 * unitScale, Math.min(r.w, r.h) * 0.12)}
                            className={cls}
                            vectorEffect="non-scaling-stroke"
                          />
                          {category === "stairs" && (
                            <rect
                              x={r.x}
                              y={r.y}
                              width={r.w}
                              height={r.h}
                              fill="url(#atlas-stairs)"
                              pointerEvents="none"
                            />
                          )}
                          <defs>
                            <clipPath id={roomClipId}>
                              <rect
                                x={r.x + 8 * unitScale}
                                y={r.y + 8 * unitScale}
                                width={Math.max(1, r.w - 16 * unitScale)}
                                height={Math.max(1, r.h - 16 * unitScale)}
                              />
                            </clipPath>
                          </defs>
                          <g clipPath={`url(#${roomClipId})`} pointerEvents="none">
                            <g transform={indoorD.rotated ? `rotate(-90 ${cx} ${cy})` : undefined}>
                              {lines.map((line, i) => (
                                <text
                                  key={i}
                                  x={cx}
                                  y={cy + (i - (lines.length - 1) / 2) * fs * 1.18}
                                  fontSize={fs}
                                  textAnchor="middle"
                                  dominantBaseline="central"
                                  className={
                                    category === "storage" || room.placeholder
                                      ? styles.roomTextDark
                                      : styles.roomText
                                  }
                                >
                                  {line}
                                </text>
                              ))}
                            </g>
                          </g>
                          {occupied && (
                            <circle
                              cx={r.x + r.w - badgeR * 1.6}
                              cy={r.y + badgeR * 1.6}
                              r={badgeR}
                              className={styles.occupiedDot}
                              pointerEvents="none"
                            />
                          )}
                          {displayRoomName && (
                            <title>
                              {displayRoomName} · {CATEGORY_LABEL[category]}
                              {claimable ? ` · ${occupied ? "Occupied" : "Available"}` : ""}
                            </title>
                          )}
                        </g>
                      );
                    })}

                    {indoorRoute.map((line, i) => (
                      <RouteLine key={i} points={line} />
                    ))}

                    {builderMode &&
                      builderPoints
                        .filter((point) => point.mapKey === activeMapKey)
                        .map((point) => (
                          <g key={`builder-${point.id}`} pointerEvents="none">
                            <circle
                              cx={point.displayX}
                              cy={point.displayY}
                              r={10}
                              fill="#f97316"
                              stroke="#ffffff"
                              strokeWidth={3}
                            />
                            <text
                              x={point.displayX}
                              y={point.displayY}
                              textAnchor="middle"
                              dominantBaseline="central"
                              className={styles.builderMarkerLabel}
                            >
                              {point.id}
                            </text>
                          </g>
                        ))}
                  </g>

                  <defs>
                    <pattern
                      id="atlas-stairs"
                      patternUnits="userSpaceOnUse"
                      width={40 * unitScale}
                      height={40 * unitScale}
                    >
                      <rect width={40 * unitScale} height={14 * unitScale} fill="rgba(255,255,255,0.22)" />
                    </pattern>
                  </defs>

                  {/* Floor changes and exits along the route (tap to follow). */}
                  {floorTags.map((t) => {
                    const q = toDisplay(indoorD, t.at);
                    return (
                      <Tag
                        key={t.key}
                        x={q.x}
                        y={q.y}
                        label={t.label}
                        tone={t.tone}
                        viewBoxWidth={indoorD.w}
                        onClick={
                          t.go
                            ? () => {
                                const g = t.go!;
                                if (!g.building) backToCampus();
                                else if (g.building === buildingId) setFloor(g.floor);
                                else {
                                  setBuildingId(g.building);
                                  setFloor(g.floor);
                                }
                              }
                            : undefined
                        }
                      />
                    );
                  })}

                  {[
                    {
                      id: highlightId !== startId && highlightId !== destId ? highlightId : null,
                      color: highlightId && highlightId === mineId ? "#0d9488" : "#4f46e5",
                      label: "★",
                      pulse: true,
                      ring: true,
                    },
                    { id: destId, color: "#dc2626", label: "B", pulse: true, ring: picking },
                    { id: startId, color: "#16a34a", label: "A", pulse: false, ring: picking },
                  ].map((pin) => {
                    if (!pin.id) return null;
                    const n = nodeById.get(pin.id);
                    if (!n || buildingOfNode(pin.id) !== buildingId || n.floor !== floor) return null;
                    const q = toDisplay(indoorD, nodePoint(buildingId, floor, n.x, n.y));
                    return (
                      <Pin
                        key={pin.label}
                        x={q.x}
                        y={q.y}
                        color={pin.color}
                        label={pin.label}
                        viewBoxWidth={indoorD.w}
                        pulse={pin.pulse}
                        ring={pin.ring}
                      />
                    );
                  })}
                  {mineId &&
                    (() => {
                      const n = nodeById.get(mineId);
                      if (!n || buildingOfNode(mineId) !== buildingId || n.floor !== floor) return null;
                      const q = toDisplay(indoorD, nodePoint(buildingId, floor, n.x, n.y));
                      return (
                        <Tag x={q.x} y={q.y} label="Your room" tone="mine" viewBoxWidth={indoorD.w} lift={36} />
                      );
                    })()}
                </svg>

                {plan.note && <div className={styles.note}>{plan.note}</div>}
              </div>
            )}
          </ZoomPan>

          {phase === "building" && (
            <>
              {!hideBackButton && (
              <button
                type="button"
                className={styles.backBtn}
                onClick={() => {
                  if (roomEditingMode && !exitRoomEditingMode()) return;
                  backToCampus();
                }}
              >
                <span aria-hidden="true">&larr;</span>{" "}
                <span className={styles.backLong}>Back to Campus Overview</span>
                <span className={styles.backShort}>Campus</span>
              </button>
              )}
              {(buildingId === "cl-n" || buildingId === "cl-s") && (
                <button
                  type="button"
                  className={`${styles.backBtn} ${styles.backBtnSecond}`}
                  onClick={() => {
                    if (roomEditingMode && !exitRoomEditingMode()) return;
                    setBuildingId("old");
                    setFloor(2);
                  }}
                >
                  <span aria-hidden="true">&larr;</span> Old Building, 2.1F
                </button>
              )}
              {building.floors.length > 1 && (
                <div
                  className={`${styles.floorRail} ${hideBackButton ? styles.floorRailHigh : ""}`}
                  role="group"
                  aria-label={`${currentBuildingName} floors`}
                >
                  {[...building.floors]
                    .sort((a, b) => b.floor - a.floor)
                    .map((f) => {
                      const label = floorDisplayName(roomNames, buildingId, f.floor, f.name);
                      const marks = [
                        routeFloors.has(f.floor) ? "route" : "",
                        startFloor === f.floor ? "start" : "",
                        destFloor === f.floor ? "dest" : "",
                      ].filter(Boolean);
                      return (
                        <button
                          key={f.floor}
                          type="button"
                          className={`${styles.floorBtn} ${
                            f.floor === floor ? styles.floorActive : ""
                          } ${routeFloors.has(f.floor) ? styles.floorOnRoute : ""}`}
                          aria-pressed={f.floor === floor}
                          aria-label={`${label}${marks.includes("dest") ? ", destination" : ""}${
                            marks.includes("start") ? ", start" : ""
                          }${marks.includes("route") ? ", on your route" : ""}`}
                          title={label}
                          onClick={() => {
                            if (
                              roomEditingMode &&
                              editingRoomName !== editingRoomOriginalName &&
                              editingRoomId &&
                              !window.confirm("You have unsaved room name changes. Change floor?")
                            ) {
                              return;
                            }
                            setFloor(f.floor);
                          }}
                        >
                          {floorShort(roomNames, buildingId, f.floor)}
                          {(marks.includes("dest") || marks.includes("start")) && (
                            <span
                              className={`${styles.floorMark} ${
                                marks.includes("dest") ? styles.floorMarkDest : styles.floorMarkStart
                              }`}
                              aria-hidden="true"
                            />
                          )}
                        </button>
                      );
                    })}
                </div>
              )}
              {legendOpen && (
                <div className={styles.legend} role="dialog" aria-label="Map legend">
                  <strong>Legend</strong>
                  <ul>
                    {floorCategories.map((c) => (
                      <li key={c}>
                        <span className={`${styles.swatch} ${styles[`sw_${c}`]}`} aria-hidden="true" />
                        {floorCategoryLabel(c)}
                      </li>
                    ))}
                    <li>
                      <span className={`${styles.swatch} ${styles.sw_hall}`} aria-hidden="true" />
                      Hallway
                    </li>
                    {floorHasClaimable && (
                      <li>
                        <span className={styles.swatchDot} aria-hidden="true" />
                        Occupied (room claim)
                      </li>
                    )}
                    {mineId && (
                      <li>
                        <span className={styles.legendMine} aria-hidden="true" />
                        Your room
                      </li>
                    )}
                  </ul>
                  <button
                    type="button"
                    className={styles.legendOption}
                    aria-pressed={indoorD.rotated}
                    onClick={() => setRotatePref(indoorD.rotated ? "off" : "on")}
                  >
                    Turn floor plan to fit
                    <span aria-hidden="true">{indoorD.rotated ? "On" : "Off"}</span>
                  </button>
                </div>
              )}
            </>
          )}
          {locateNote && (
            <div className={styles.locateNote} role="status">
              {locateNote}
            </div>
          )}
          {phase === "campus" && legendOpen && (
            <div className={styles.legend} role="dialog" aria-label="Map legend">
              <strong>Legend</strong>
              <ul>
                {(Object.keys(CAMPUS_TONE_LABEL) as CampusTone[]).map((c) => (
                  <li key={c}>
                    <span className={`${styles.swatch} ${styles[`swc_${c}`]}`} aria-hidden="true" />
                    {CAMPUS_TONE_LABEL[c]}
                  </li>
                ))}
                <li>
                  <span className={`${styles.swatch} ${styles.sw_hall}`} aria-hidden="true" />
                  Walkway
                </li>
                <li>
                  <span className={styles.swatchBadge} aria-hidden="true" />
                  Has floor plans
                </li>
                {mineId && (
                  <li>
                    <span className={styles.legendMine} aria-hidden="true" />
                    Your room
                  </li>
                )}
              </ul>
            </div>
          )}

          {hasPins && !hideSidebar && phase !== "in" && phase !== "out" && (
            <button
              type="button"
              className={styles.clearBtn}
              onClick={clearPins}
            >
              Clear Pins
            </button>
          )}
        </div>

        {!hideSidebar && (
          <aside className={styles.sidebar}>
            <section className={styles.card}>
              <h2 className={styles.cardTitle}>Route</h2>
              <label className={styles.field}>
                <span
                  className={`${styles.dot} ${styles.dotStart}`}
                  aria-hidden="true"
                />
                <span className={styles.fieldLabel}>From</span>
                <select
                  value={startId ?? ""}
                  onChange={(e) => setStartId(e.target.value || null)}
                  className={styles.select}
                >
                  <option value="">Choose a start point</option>
                  {locationSelectGroups.map((g) => (
                    <optgroup key={g.label} label={g.label}>
                      {g.options.map((o) => (
                        <option key={o.id} value={o.id}>
                          {o.name}
                        </option>
                      ))}
                    </optgroup>
                  ))}
                </select>
              </label>
              <label className={styles.field}>
                <span
                  className={`${styles.dot} ${styles.dotDest}`}
                  aria-hidden="true"
                />
                <span className={styles.fieldLabel}>To</span>
                <select
                  value={destId ?? ""}
                  onChange={(e) => setDestId(e.target.value || null)}
                  className={styles.select}
                >
                  <option value="">Choose a destination</option>
                  {locationSelectGroups.map((g) => (
                    <optgroup key={g.label} label={g.label}>
                      {g.options.map((o) => (
                        <option key={o.id} value={o.id}>
                          {o.name}
                        </option>
                      ))}
                    </optgroup>
                  ))}
                </select>
              </label>

              <div className={styles.rowBtns}>
                <button
                  type="button"
                  className={styles.ghostBtn}
                  onClick={swapPins}
                  disabled={!startId && !destId}
                >
                  Swap
                </button>
                <button
                  type="button"
                  className={styles.ghostBtn}
                  onClick={clearPins}
                  disabled={!hasPins && !selectedId}
                >
                  Clear Pins
                </button>
              </div>

              {startId && destId && !route && (
                <p className={styles.warn}>
                  No walkable route was found between these two places.
                </p>
              )}

              {route && (
                <div className={styles.result}>
                  <div className={styles.distance}>
                    <strong>{Math.round(route.distance)} m</strong>
                    <span>
                      {" "}
                      about {Math.max(1, Math.round(route.distance / 78))} min
                      walk
                    </span>
                  </div>
                  <ol className={styles.legs}>
                    {legs.map((leg, i) => (
                      <li key={`${leg.key}-${i}`}>
                        <span>{leg.label}</span>
                        <button
                          type="button"
                          className={styles.linkBtn}
                          onClick={() =>
                            showLocation(leg.building, leg.floor ?? undefined)
                          }
                          disabled={phase === "in" || phase === "out"}
                        >
                          Show
                        </button>
                      </li>
                    ))}
                  </ol>
                </div>
              )}

              {!startId && !destId && (
                <p className={styles.hint}>
                  Click a gate or room on the map, or choose from the lists
                  above. Click a building to see its floors.
                </p>
              )}
            </section>
          </aside>
        )}
      </div>
    </div>
  );
}
