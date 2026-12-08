import { getNav, nav } from "./navStore";

/** Directions worked out on this device, for when the assistant can't be reached. */
export function directionsOnDevice(placeId: string): "route" | "pick" {
  const { start, live } = getNav();
  if (start && start !== placeId) {
    nav.showRoute(start, placeId);
    return "route";
  }
  if (live) {
    // Standing at that very spot: the next reading sets the start again.
    nav.setDest(placeId);
    return "route";
  }
  nav.beginPick(placeId);
  return "pick";
}
