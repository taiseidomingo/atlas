"use client";

import { useSyncExternalStore } from "react";
import { getConnection, subscribeConnection } from "./connection";

/**
 * The copy of the map kept on this device (see public/sw.js, which does the
 * saving). It is made on the first online visit and refreshed by itself when
 * a new version is out; people can also ask for an update from the menu.
 */

export interface OfflineMap {
  state: "unsupported" | "none" | "saving" | "saved" | "failed";
  savedAt: number | null;
}

const NONE: OfflineMap = { state: "none", savedAt: null };
let state: OfflineMap = NONE;
const listeners = new Set<() => void>();

function set(next: Partial<OfflineMap>) {
  state = { ...state, ...next };
  listeners.forEach((l) => l());
}

export function useOfflineMap(): OfflineMap {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => {
        listeners.delete(l);
      };
    },
    () => state,
    () => NONE,
  );
}

/** Code files of the version on screen: if they are saved, so is this version. */
function loadedFiles(): string[] {
  return [...document.querySelectorAll<HTMLScriptElement>("script[src]")]
    .map((s) => new URL(s.src))
    .filter((u) => u.origin === window.location.origin && u.pathname.startsWith("/_next/static/"))
    .map((u) => u.pathname + u.search);
}

export async function saveOfflineMap(force = false) {
  if (state.state === "unsupported" || state.state === "saving") return;
  const worker = (await navigator.serviceWorker.ready).active;
  if (!worker) return;
  const { port1, port2 } = new MessageChannel();
  port1.onmessage = ({ data }: MessageEvent<OfflineMap>) => {
    set(data);
    if (data.state !== "saving") port1.close();
  };
  worker.postMessage({ type: "save", have: loadedFiles(), force }, [port2]);
}

/** Set up once per visit. Returns the cleanup. */
export function startOfflineMap(): () => void {
  // Service workers need https; and during development they would serve old code.
  if (!("serviceWorker" in navigator) || process.env.NODE_ENV !== "production") {
    set({ state: "unsupported" });
    return () => {};
  }
  let done = false;
  const saveWhenOnline = () => {
    if (done || getConnection() === "offline") return;
    done = true;
    void saveOfflineMap();
  };
  const onConnection = () => {
    if (getConnection() === "offline") done = false;
    else saveWhenOnline();
  };
  navigator.serviceWorker
    .register("/sw.js")
    .then(saveWhenOnline)
    .catch(() => set({ state: "unsupported" }));
  return subscribeConnection(onConnection);
}

export function offlineMapHint({ state: s, savedAt }: OfflineMap): string {
  const when =
    savedAt === null
      ? ""
      : new Date(savedAt).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  switch (s) {
    case "unsupported":
      return "Not available in this browser";
    case "saving":
      return "Saving the map to this device…";
    case "saved":
      return `Update (saved ${when})`;
    case "failed":
      return when ? `Couldn't update. Using the map saved ${when}` : "Couldn't save yet. Tap to try again";
    default:
      return "Save the map to use it without internet";
  }
}
