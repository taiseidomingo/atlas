# Live location, campus geofence and offline navigation: design

Approved 2026-12-07 (whole OpenStreetMap outline, including the east section).

**Why.** Campus internet is slow and unstable. A student should be able to open the map, have their
position become Point A, choose Point B and get a route, with no connection.

**Goals.** "Use My Current Location" fills Point A from GPS, only inside the real campus boundary, with
honest accuracy, and everything needed for that works offline after one online visit.

**Non-goals.** Indoor or floor positioning, background tracking, offline assistant / logins / room claims,
changing the app's displayed walking distances.

**Must never happen.** A poor reading silently becomes Point A; someone on campus is blocked because of one
bad reading; the manual A/B flow stops working; a position leaves the phone for routing.

## Approaches
1. **Web location + service worker (chosen).** Same code in browser and app shell, the installed APK gets it
   when the site is deployed, logins keep working. Needs one online visit first.
2. Native Capacitor plugins: better settings links, but a new APK for everyone and no benefit to the website.
3. Bundle the site in the APK: offline from install, but breaks the shared-origin cookies and API.

## Behaviour
- **Coordinates.** `lib/geo.ts`: campus ring and gates from OpenStreetMap (relation 13298936; ODbL, so credit
  is shown). The map is a schematic, so GPS is converted to metres along / across the Gate 2 to Gate 1 road and
  then through a grid of matched building edges. The east section is not drawn on the map: people there are
  shown at its nearest edge.
- **Position.** Kalman filter (position + velocity) over GPS/fused readings weighted by reported accuracy;
  steps + compass give a velocity hint, no movement gives zero velocity. Impossible jumps are ignored until
  repeated. The compass is only used while it agrees with the direction of travel.
- **Accuracy.** High up to 10 m, Moderate up to 25 m, Low above; plus Searching and Unavailable. Low readings
  never set or move Point A.
- **Geofence.** Unknown/verifying, inside, outside. Entering takes 3 agreeing reliable readings, leaving takes
  4 over at least 8 s; readings whose error circle crosses the line count for neither.
- **Point A.** Snapped to the nearest walkway; follows the user until they choose a start themselves.
  Leaving campus pauses it (route stays) and returning resumes it.
- **Battery / privacy.** Nothing runs until asked; stops when the page is hidden; polls slowly when resting
  without a route or off campus.
- **Offline.** Service worker saves the pages, code, map images and room names; only missing files are
  downloaded; a menu item forces an update. Status chip: Online, Weak Connection, Offline Mode.
