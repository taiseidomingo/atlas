# Live Location and Offline Navigation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans. Steps use checkbox syntax.

**Goal:** GPS position becomes Point A inside the real campus boundary, and navigation works offline.

**Architecture:** Pure, tested modules (geo, geofence, filter, sensors) feed one client store
(`lib/locationStore.ts`), which writes Point A through the existing `lib/navStore.ts`. A hand-written
service worker stores the app; `lib/connection.ts` reports link quality.

**Tech Stack:** Next.js 16, React 19, Web Geolocation / DeviceMotion / DeviceOrientation, Service Worker,
`node --test` with type stripping. No new dependencies.

**Spec:** docs/superpowers/specs/2026-12-07-live-location-offline-design.md

## Global Constraints
- Outside text: "You are currently outside the campus area. This navigation feature is only available within the campus premises. Please enter the campus to use your current location as your starting point."
- Uncertain text: "Verifying your campus location..."; labels "You are Here", "Use My Current Location", "Online", "Weak Connection", "Offline Mode".
- Accuracy is shown as `±N meters`. No network call may carry a position.
- Do not commit: the user has not asked for commits.

## Review Focus
1. User at a building on the campus edge (New Building): stays inside despite 10-15 m GPS error.
2. One wild reading mid-walk: marker, Point A and geofence do not move.
3. User picks a start by hand while tracking: GPS never overwrites it.
4. Destination equals the spot the user is standing at: no crash, no lost destination.
5. New version deployed while a phone holds the old one: never a page whose code files are missing.

### Task 1: Campus coordinates (`lib/geo.ts`, `lib/geofence.ts`, `tests/`)
Produces `toLocal(lat,lng):{u,v}`, `toMapPoint(lat,lng):{x,y}`, `localToMap`, `mapToLocal`, `unitsPerMeter(u,v):{x,y}`,
`distanceToCampus(lat,lng): number` (negative inside), `class Geofence { state; update({distance,accuracy,t}) }`.
- [ ] Tests: gates land on their map nodes; New/Old/Gym/CTMO centres land in their rectangles; map->local->map round trip; signed distance; edge, single wild reading, hysteresis, far-away fast path
- [ ] Implement; `npm test` passes

### Task 2: Filter and sensors (`lib/positionFilter.ts`, `lib/motion.ts`)
Produces `class PositionFilter { fix({u,v,accuracy,t}): "accepted"|"rejected"|"reset"; velocity(vu,vv,sigma,t); predict(t); position; accuracy(t) }`,
`accuracyLevel(m)`, `class StepDetector`, `class HeadingFilter`, `deviceHeading(alpha,beta,gamma)`.
- [ ] Tests: noise reduced on a simulated walk; jump rejected then accepted if persistent; standing still settles; steps counted, shaking in hand ignored; bad compass flagged
- [ ] Implement

### Task 3: Point A (`lib/navStore.ts`, `lib/snap.ts`, `lib/locationStore.ts`)
Produces nav `follow`, `live`, `nav.followLocation()`, `nav.setLiveStart(id)`; `snapToPath(p,dest)`;
`location.enable()/disable()/dismissNotice()`, `useLocation()`.
- [ ] Tests for navStore live/manual rules, snapping, and the store driven by a fake geolocation
- [ ] Implement

### Task 4: Interface (`app/components/LocationUI.tsx`, `NavigationView.tsx`, `CampusMap.tsx`)
- [ ] Marker, accuracy ellipse, heading, connector line; button; status card; Point A label; pick bar; menu

### Task 5: Offline (`public/sw.js`, `lib/connection.ts`, `lib/offlineMap.ts`)
- [ ] Tests for connection classification and the worker's fetch/save rules
- [ ] Implement; local directions when the link is weak or down

### Task 6: Verify
- [ ] `npm test`, `tsc`, eslint, `next build`; browser with simulated GPS; server stopped; Android emulator; README
