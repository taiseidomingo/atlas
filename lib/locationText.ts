import type { LocationState } from "./locationStore";

/** Everything the app says about the user's location, in one place. */

export const OUTSIDE_TEXT =
  "You are currently outside the campus area. This navigation feature is only available within the campus premises. " +
  "Please enter the campus to use your current location as your starting point.";
export const VERIFYING_TEXT = "Verifying your campus location...";
export const LEFT_TEXT =
  "You have left the campus, so your live location is paused. Your route stays on the map and continues when you return.";
export const ENTERED_TEXT = "Welcome to campus! Your current location is now your starting point.";

export interface LocationStatus {
  title: string;
  detail: string;
  tone: "good" | "fair" | "bad" | "wait";
}

/** How to switch location back on, for the device the app is running on. */
export function settingsHelp(platform: "native" | "android" | "ios" | "other"): string {
  switch (platform) {
    case "native":
      return "Open your phone's Settings, then Apps > ATLAS > Permissions > Location, and choose “Allow only while using the app”.";
    case "android":
      return "Tap the icon beside the web address, then Permissions > Location > Allow. Also check that Location is on in your phone's settings.";
    case "ios":
      return "Open Settings > Privacy & Security > Location Services, choose your browser, and select “While Using the App”.";
    default:
      return "Click the icon beside the web address and allow Location for this site.";
  }
}

export function accuracyText(meters: number): string {
  return `Location accuracy: ±${Math.max(1, Math.round(meters))} meters`;
}

export function locationStatus(s: LocationState): LocationStatus | null {
  switch (s.problem) {
    case "denied":
      return {
        title: "Location access is off",
        detail: "ATLAS needs your location to use it as your starting point. You can still choose a start yourself.",
        tone: "bad",
      };
    case "unsupported":
      return { title: "Location Unavailable", detail: "This device or browser can't share its location.", tone: "bad" };
    case "insecure":
      return { title: "Location Unavailable", detail: "Location only works on the secure (https) ATLAS site.", tone: "bad" };
  }
  if (!s.on) return null;
  if (s.fence === "outside") return { title: "Outside campus", detail: OUTSIDE_TEXT, tone: "bad" };
  if (s.level === "unavailable") {
    return {
      title: "Location Unavailable",
      detail: "Your device can't find its position right now. Check that Location is on and move to an open area.",
      tone: "bad",
    };
  }
  if (s.level === "searching" || s.accuracy === null) {
    return { title: "Searching for Location", detail: "This can take a moment without internet.", tone: "wait" };
  }
  const accuracy = accuracyText(s.accuracy);
  if (s.level === "low") {
    return {
      title: "Low Accuracy",
      detail: `${accuracy}. ${
        s.fence === "inside" ? "Your starting point won't move until the signal improves." : VERIFYING_TEXT
      } Try an open area away from walls.`,
      tone: "bad",
    };
  }
  if (s.fence !== "inside") return { title: VERIFYING_TEXT, detail: accuracy, tone: "wait" };
  return {
    title: s.level === "high" ? "High Accuracy" : "Moderate Accuracy",
    detail: `Inside campus. ${accuracy}`,
    tone: s.level === "high" ? "good" : "fair",
  };
}
