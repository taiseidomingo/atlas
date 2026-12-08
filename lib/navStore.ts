"use client";

import { useSyncExternalStore } from "react";

/**
 * Shared navigation state: what the map shows (start, destination, focused
 * place) and the "pick your starting point" mode. The chatbot and the map
 * page both read and write it, so a chatbot answer moves the real map and a
 * tap on the map continues the conversation.
 */

export interface NavState {
  start: string | null;
  dest: string | null;
  /** Place to fly to and highlight (changes nonce on every request). */
  /** mode "mine": the signed-in teacher's claimed room ("Your room"). */
  focus: { id: string; nonce: number; mode?: "place" | "context" | "mine" } | null;
  /** Bumped whenever the map should frame the whole route. */
  routeNonce: number;
  /** "Tap your current location on the map" mode. */
  picking: boolean;
  /** Place tapped while picking, waiting for the user to confirm. */
  candidate: string | null;
  /** The user wants their current location as the start ("Use My Current Location"). */
  follow: boolean;
  /** The start shown now came from their location and moves with them. */
  live: boolean;
  /** Which end is a position from GPS, live or not. It must not leave the device. */
  located: "start" | "dest" | null;
}

let state: NavState = {
  start: null,
  dest: null,
  focus: null,
  routeNonce: 0,
  picking: false,
  candidate: null,
  follow: false,
  live: false,
  located: null,
};
let nonce = 0;

/** A start chosen any other way ends following the user's location. */
const FIXED = { follow: false, live: false } as const;

const listeners = new Set<() => void>();
const confirmListeners = new Set<(startId: string) => void>();

function set(patch: Partial<NavState>) {
  const before = state;
  state = { ...state, ...patch };
  // Another place at that end: no longer the user's position.
  if (!patch.located && before.located && state[before.located] !== before[before.located]) state.located = null;
  listeners.forEach((l) => l());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getNav(): NavState {
  return state;
}

export function useNav(): NavState {
  return useSyncExternalStore(subscribe, getNav, getNav);
}

/** Called with the start id when the user confirms a starting point on the map. */
export function onStartConfirmed(listener: (startId: string) => void) {
  confirmListeners.add(listener);
  return () => {
    confirmListeners.delete(listener);
  };
}

export const nav = {
  setStart(id: string | null) {
    const both = !!id && !!state.dest && id !== state.dest;
    set({
      ...FIXED,
      start: id,
      dest: id && id === state.dest ? null : state.dest,
      picking: false,
      candidate: null,
      routeNonce: both ? state.routeNonce + 1 : state.routeNonce,
      // No destination yet: show where the user is.
      focus: id && !both ? { id, nonce: ++nonce } : state.focus,
    });
  },
  /** The user's location may set the start from now on, until they choose one. */
  followLocation() {
    const answered = state.live && state.picking;
    set({ follow: true, candidate: null, picking: state.picking && !answered });
    if (answered && state.start) confirmListeners.forEach((l) => l(state.start!));
  },
  /** The route stays, from the last place the user was seen. */
  stopFollowing() {
    set(FIXED);
  },
  /** The user's location, as a spot on the walkways. Ignored unless wanted. */
  setLiveStart(id: string) {
    if (!state.follow || id === state.dest || state.candidate) return;
    if (state.live && state.start === id) return;
    if (state.live) {
      // Walking: the map must not jump around with every few metres.
      set({ start: id, located: "start" });
      return;
    }
    const answered = state.picking;
    set({
      start: id,
      live: true,
      located: "start",
      picking: false,
      focus: null,
      routeNonce: state.dest ? state.routeNonce + 1 : state.routeNonce,
    });
    if (answered) confirmListeners.forEach((l) => l(id));
  },
  setDest(id: string | null) {
    const both = !!id && !!state.start && id !== state.start;
    const atStart = !!id && id === state.start;
    set({
      dest: id,
      start: atStart ? null : state.start,
      live: state.live && !atStart,
      routeNonce: both ? state.routeNonce + 1 : state.routeNonce,
    });
  },
  swap() {
    const located = state.located && (state.located === "start" ? "dest" : "start");
    set({ ...FIXED, start: state.dest, dest: state.start, located, routeNonce: state.routeNonce + 1 });
  },
  /** Fly to a place and highlight it. */
  showPlace(id: string, mode?: "place" | "mine") {
    set({ focus: { id, nonce: ++nonce, mode }, picking: false, candidate: null });
  },
  /** Show a route and frame it. */
  showRoute(start: string, dest: string) {
    const stillLive = state.live && start === state.start && start !== dest;
    set({
      ...(stillLive ? {} : FIXED),
      start,
      dest,
      focus: null,
      picking: false,
      candidate: null,
      routeNonce: state.routeNonce + 1,
    });
  },
  /** Ask the user to tap their starting point; the destination stays marked. */
  beginPick(destination: string | null) {
    set({
      dest: destination ?? state.dest,
      // Show the campus around the destination, where starting points are tapped.
      focus: destination ? { id: destination, nonce: ++nonce, mode: "context" } : state.focus,
      picking: true,
      candidate: null,
    });
  },
  pick(id: string) {
    if (!state.picking) return;
    set({ candidate: id });
  },
  confirmPick() {
    const id = state.candidate;
    if (!id) return;
    const dest = id === state.dest ? null : state.dest;
    set({
      ...FIXED,
      start: id,
      dest,
      picking: false,
      candidate: null,
      // With a destination the route is framed; without one, the start is.
      focus: dest ? null : { id, nonce: ++nonce },
      routeNonce: dest ? state.routeNonce + 1 : state.routeNonce,
    });
    confirmListeners.forEach((l) => l(id));
  },
  cancelPick() {
    set({ picking: false, candidate: null });
  },
  clear() {
    // A live start stays: it is where the user is, not a choice to undo.
    set({ start: state.live ? state.start : null, dest: null, focus: null, picking: false, candidate: null });
  },
};
