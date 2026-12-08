import test from "node:test";
import assert from "node:assert/strict";
import { classifyConnection, nextCheckMs } from "@/lib/connection";

test("the phone saying it has no network means offline", () => {
  assert.equal(classifyConnection({ onLine: false, check: { ok: true, ms: 50 } }), "offline");
});

test("connected to Wi-Fi that reaches nothing is offline too", () => {
  assert.equal(classifyConnection({ onLine: true, check: { ok: false, ms: 5000 } }), "offline");
});

test("slow replies or a 2G link are a weak connection", () => {
  assert.equal(classifyConnection({ onLine: true, check: { ok: true, ms: 2500 } }), "weak");
  assert.equal(classifyConnection({ onLine: true, check: { ok: true, ms: 300 }, effectiveType: "2g" }), "weak");
});

test("quick replies are online, also before the first check", () => {
  assert.equal(classifyConnection({ onLine: true, check: { ok: true, ms: 200 }, effectiveType: "4g" }), "online");
  assert.equal(classifyConnection({ onLine: true, check: null }), "online");
});

test("checks back off when nothing answers, and stop without a network", () => {
  const waits = [1, 2, 3, 4, 5, 6].map((failures) => nextCheckMs({ onLine: true, failures }));
  assert.deepEqual(waits, [15_000, 30_000, 60_000, 120_000, 240_000, 240_000]);
  assert.equal(nextCheckMs({ onLine: true, failures: 0 }), 60_000);
  assert.equal(nextCheckMs({ onLine: false, failures: 1 }), null);
});

test("opening the map or a failed request checks again without waiting", async (ctx) => {
  const { getConnection, recheckConnection, subscribeConnection } = await import("@/lib/connection");
  const page = Object.assign(new EventTarget(), { hidden: false });
  Object.defineProperty(globalThis, "window", { value: new EventTarget(), configurable: true });
  Object.defineProperty(globalThis, "document", { value: page, configurable: true });
  Object.defineProperty(globalThis, "navigator", { value: { onLine: true }, configurable: true });
  let up = true;
  let checks = 0;
  globalThis.fetch = async () => {
    checks++;
    if (!up) throw new TypeError("Failed to fetch");
    return new Response("ok");
  };
  const settle = () => new Promise((r) => setImmediate(r));
  const realNow = Date.now;
  const offs: (() => void)[] = [];
  ctx.after(() => {
    offs.forEach((off) => off());
    Date.now = realNow;
  });
  offs.push(subscribeConnection(() => {}));
  await settle();
  assert.equal(getConnection(), "online");

  offs.push(subscribeConnection(() => {}));
  await settle();
  assert.equal(checks, 1, "several listeners at once share one check");

  up = false;
  Date.now = () => realNow() + 10_000;
  offs.push(subscribeConnection(() => {}));
  await settle();
  assert.equal(getConnection(), "offline");

  up = true;
  recheckConnection();
  await settle();
  assert.equal(getConnection(), "online");
});

test("one slow reply is not a weak connection, two in a row are", async (ctx) => {
  const { getConnection, recheckConnection, subscribeConnection } = await import("@/lib/connection");
  const realNow = performance.now.bind(performance);
  let skipped = 0;
  performance.now = () => realNow() + skipped;
  let slowReplies = 1;
  globalThis.fetch = async () => {
    if (slowReplies-- > 0) skipped += 2000;
    return new Response("ok");
  };
  const settle = () => new Promise((r) => setImmediate(r));
  const off = subscribeConnection(() => {});
  ctx.after(() => {
    off();
    performance.now = realNow;
  });
  await settle();
  assert.equal(getConnection(), "online");

  slowReplies = 2;
  recheckConnection();
  await settle();
  assert.equal(getConnection(), "weak");
});
