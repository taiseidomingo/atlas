"use client";

import { useSyncExternalStore } from "react";

/**
 * How good the connection to the ATLAS server is. "Connected to Wi-Fi" says
 * little on campus, so a tiny file is fetched now and then and timed.
 */

export type Connection = "online" | "weak" | "offline";

export const CONNECTION_LABEL: Record<Connection, string> = {
  online: "Online",
  weak: "Weak Connection",
  offline: "Offline Mode",
};

const SLOW_MS = 1500;
const GIVE_UP_MS = 5000;
/** An answer older than this is checked again when a screen opens. */
const STALE_MS = 5000;

export function classifyConnection(s: {
  onLine: boolean;
  check: { ok: boolean; ms: number } | null;
  effectiveType?: string;
}): Connection {
  if (!s.onLine || (s.check && !s.check.ok)) return "offline";
  if (s.check && s.check.ms > SLOW_MS) return "weak";
  return s.effectiveType === "2g" || s.effectiveType === "slow-2g" ? "weak" : "online";
}

/** Wait before the next check; null when the device has no network at all. */
export function nextCheckMs(s: { onLine: boolean; failures: number }): number | null {
  if (!s.onLine) return null;
  return s.failures === 0 ? 60_000 : Math.min(240_000, 15_000 * 2 ** (s.failures - 1));
}

let status: Connection = "online";
let failures = 0;
let timer: ReturnType<typeof setTimeout> | undefined;
let checking = false;
let checkedAt = 0;
const listeners = new Set<() => void>();

function set(next: Connection) {
  if (next === status) return;
  status = next;
  listeners.forEach((l) => l());
}

export const getConnection = () => status;

const networkInfo = () => (navigator as Navigator & { connection?: EventTarget & { effectiveType?: string } }).connection;

async function ping() {
  const started = performance.now();
  const ok = await fetch("/ping.txt", { cache: "no-store", signal: AbortSignal.timeout(GIVE_UP_MS) })
    .then((r) => r.ok)
    .catch(() => false);
  return { ok, ms: performance.now() - started };
}

async function check() {
  clearTimeout(timer);
  if (checking || document.hidden) return;
  checkedAt = Date.now();
  let result: { ok: boolean; ms: number } | null = null;
  if (navigator.onLine) {
    checking = true;
    result = await ping();
    // One slow reply may just be a busy phone.
    if (result.ok && result.ms > SLOW_MS && status !== "weak") result = await ping();
    checking = false;
    failures = result.ok ? 0 : failures + 1;
  }
  if (listeners.size === 0) return;
  set(classifyConnection({ onLine: navigator.onLine, check: result, effectiveType: networkInfo()?.effectiveType }));
  const wait = nextCheckMs({ onLine: navigator.onLine, failures });
  if (wait !== null) timer = setTimeout(check, wait);
}

/** The network changed, the page came back, or a request failed: look again now. */
export function recheckConnection() {
  failures = 0;
  void check();
}

/** Checks run only while something is listening. */
export function subscribeConnection(listener: () => void) {
  listeners.add(listener);
  if (listeners.size === 1) {
    window.addEventListener("online", recheckConnection);
    window.addEventListener("offline", recheckConnection);
    document.addEventListener("visibilitychange", recheckConnection);
    networkInfo()?.addEventListener?.("change", recheckConnection);
    void check();
  } else if (Date.now() - checkedAt > STALE_MS) {
    void check();
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size > 0) return;
    clearTimeout(timer);
    window.removeEventListener("online", recheckConnection);
    window.removeEventListener("offline", recheckConnection);
    document.removeEventListener("visibilitychange", recheckConnection);
    networkInfo()?.removeEventListener?.("change", recheckConnection);
  };
}

export function useConnection(): Connection {
  return useSyncExternalStore(subscribeConnection, getConnection, () => "online");
}
