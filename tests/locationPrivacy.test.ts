import test, { beforeEach } from "node:test";
import assert from "node:assert/strict";
import { handleChat } from "@/lib/chatEngine";
import type { ChatRequest, ChatResponse } from "@/lib/chatTypes";
import { getNav, nav } from "@/lib/navStore";
import { buildPlaceIndex } from "@/lib/placeSearch";
import type { NameLookup } from "@/lib/routeGuide";

// The app promises "Your location stays on this device". The real assistant
// code answers here; only the network between it and the app is replaced.

// The chat listens to the map only in a browser.
Object.defineProperty(globalThis, "window", { value: new EventTarget(), configurable: true });
const { chat } = await import("@/lib/chatStore");

const HERE = "Gate 2"; // where the GPS says the user is
const names: NameLookup = { place: (_, f) => f, building: (_, f) => f, floor: (_, __, f) => f };
const deps = { index: buildPlaceIndex(names), names, professor: () => null };
let sent: string[] = [];
let last: ChatResponse | null = null;

const settle = async () => {
  for (let i = 0; i < 5; i++) await new Promise((r) => setImmediate(r));
};

beforeEach(() => {
  sent = [];
  last = null;
  globalThis.fetch = async (_url, init) => {
    const body = String(init?.body);
    sent.push(body);
    last = handleChat(JSON.parse(body) as ChatRequest, deps);
    return Response.json(last);
  };
  nav.setStart(null);
  nav.setDest(null);
  chat.reset();
  nav.followLocation();
  nav.setLiveStart(HERE);
});

const assertNotSent = () => {
  assert.ok(sent.length > 0, "a request was made");
  for (const body of sent) assert.ok(!body.includes(HERE), body);
};

test("Directions from a place card: the server never learns where the user is", async () => {
  chat.directionsTo("Canteen area", "Canteen area");
  await settle();
  assertNotSent();
  assert.deepEqual([getNav().start, getNav().dest, getNav().live], [HERE, "Canteen area", true]);
  assert.equal(getNav().picking, false);
});

test("asking in the chat: same", async () => {
  chat.send("How do I get to the canteen area?");
  await settle();
  assertNotSent();
  assert.deepEqual([getNav().start, getNav().dest, getNav().live], [HERE, "Canteen area", true]);
  assert.match(last!.reply, /current location/);
});

test("after switching the location off, the last position still stays private", async () => {
  nav.stopFollowing();
  chat.send("How do I get to the canteen area?");
  await settle();
  assertNotSent();
  assert.deepEqual([getNav().start, getNav().dest], [HERE, "Canteen area"]);
});

test("a route swapped to lead back here does not reveal it either", async () => {
  nav.setDest("Canteen area");
  nav.swap();
  chat.send("hello");
  await settle();
  assertNotSent();
  assert.equal(getNav().dest, HERE);
});

test("answering 'where are you?' with the location is settled on the phone", async () => {
  nav.setStart(null);
  chat.send("How do I get to the canteen area?");
  await settle();
  assert.equal(getNav().picking, true);
  nav.followLocation();
  nav.setLiveStart(HERE);
  await settle();
  assert.equal(sent.length, 1);
  assertNotSent();
  assert.deepEqual([getNav().start, getNav().dest, getNav().live], [HERE, "Canteen area", true]);
});

test("a start chosen by hand works with the assistant as before", async () => {
  nav.setStart("Gate 1");
  chat.send("How do I get to the canteen area?");
  await settle();
  assert.ok(sent[0].includes("Gate 1"));
  assert.equal(last!.route?.startId, "Gate 1");
  assert.equal(getNav().start, "Gate 1");
});
