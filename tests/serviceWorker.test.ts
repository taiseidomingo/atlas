import test, { beforeEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

/** Runs public/sw.js against an in-memory site and cache. */
const ORIGIN = "https://atlas.test";
type Handler = (e: Record<string, unknown>) => void;

let site: Map<string, { body: string; type?: string }>;
let online: boolean;
let delay: number;
let requested: string[];
let handlers: Record<string, Handler>;
let stores: Map<string, Map<string, Response>>;

const abs = (r: unknown) => new URL(typeof r === "string" ? r : (r as Request).url, ORIGIN).href;

beforeEach(() => {
  online = true;
  delay = 0;
  requested = [];
  handlers = {};
  stores = new Map();
  site = new Map([
    ["/", { body: `<script src="/_next/static/chunks/main-1.js"></script>`, type: "text/html" }],
    [
      "/navigation",
      {
        body: `<link href="/_next/static/css/a-1.css"><script src="/_next/static/chunks/main-1.js"></script><script src="/_next/static/chunks/map-1.js"></script>`,
        type: "text/html",
      },
    ],
    ["/_next/static/chunks/main-1.js", { body: `x="/_next/static/media/gone.png"` }],
    ["/_next/static/chunks/map-1.js", { body: `i={src:"/_next/static/media/floor.1a.png"}` }],
    ["/_next/static/css/a-1.css", { body: `a{}` }],
    ["/_next/static/media/floor.1a.png", { body: "PNG" }],
    ["/api/admin/names", { body: JSON.stringify({ names: { a: "Lab" }, items: ["admin only"] }), type: "application/json" }],
  ]);
  const fetch = async (r: unknown) => {
    const path = new URL(abs(r)).pathname;
    requested.push(path);
    if (delay) await new Promise((ok) => setTimeout(ok, delay));
    if (!online) throw new TypeError("Failed to fetch");
    const hit = site.get(path);
    return new Response(hit?.body ?? "not found", {
      status: hit ? 200 : 404,
      headers: { "Content-Type": hit?.type ?? "text/plain" },
    });
  };
  const caches = {
    open: async (name: string) => {
      const m = stores.get(name) ?? stores.set(name, new Map()).get(name)!;
      return {
        match: async (r: unknown) => m.get(abs(r))?.clone(),
        put: async (r: unknown, res: Response) => void m.set(abs(r), res),
        delete: async (r: unknown) => m.delete(abs(r)),
        keys: async () => [...m.keys()].map((url) => ({ url })),
      };
    },
    keys: async () => [...stores.keys()],
    delete: async (n: string) => stores.delete(n),
  };
  const self = {
    location: new URL(ORIGIN),
    addEventListener: (type: string, h: Handler) => (handlers[type] = h),
    skipWaiting: async () => {},
    clients: { claim: async () => {} },
  };
  vm.runInNewContext(readFileSync("public/sw.js", "utf8"), {
    self, caches, fetch, URL, Response, Promise, Set, JSON, Date, clearTimeout,
    // The worker's seconds pass in hundredths, so slow links test quickly.
    setTimeout: (run: () => void, ms: number) => setTimeout(run, ms / 100),
  });
});

/** What the page gets, or null when the worker leaves the request alone. */
async function get(path: string, init: { mode?: string; method?: string; headers?: Record<string, string> } = {}) {
  let answer: Promise<Response> | null = null;
  const request = {
    url: ORIGIN + path,
    method: init.method ?? "GET",
    mode: init.mode ?? "cors",
    headers: new Headers(init.headers),
  };
  handlers.fetch({ request, respondWith: (p: Promise<Response>) => (answer = p), waitUntil() {} });
  return answer ? await (answer as Promise<Response>) : null;
}
const open = (path: string) => get(path, { mode: "navigate" });

async function save(have: string[] = [], force = false) {
  let done: Promise<unknown> = Promise.resolve();
  const replies: { state: string; savedAt?: number | null }[] = [];
  handlers.message({
    data: { type: "save", have, force },
    ports: [{ postMessage: (m: { state: string }) => replies.push(m) }],
    waitUntil: (p: Promise<unknown>) => (done = p),
  });
  await done;
  return replies[replies.length - 1];
}

test("after one online visit the map opens with no connection", async () => {
  assert.equal((await save()).state, "saved");
  online = false;
  assert.match(await (await open("/navigation?to=Library"))!.text(), /map-1\.js/);
  assert.equal((await get("/_next/static/chunks/map-1.js"))!.status, 200);
  assert.equal(await (await get("/_next/static/media/floor.1a.png"))!.text(), "PNG");
});

test("online, pages come fresh from the server", async () => {
  await save();
  site.set("/navigation", { body: "new version" });
  assert.equal(await (await open("/navigation"))!.text(), "new version");
});

test("on a very slow link the saved page is used instead of waiting", async () => {
  await save();
  delay = 200;
  assert.match(await (await open("/navigation"))!.text(), /map-1\.js/);
});

test("saved files are never downloaded twice", async () => {
  await save();
  requested = [];
  await get("/_next/static/chunks/map-1.js");
  assert.equal(requested.length, 0);
  await save(["/_next/static/chunks/map-1.js"]);
  assert.equal(requested.length, 0, "already up to date");
  await save([], true);
  assert.ok(!requested.some((p) => p.startsWith("/_next/static/chunks")), requested.join());
});

test("a new version replaces the old one, files first and page last", async () => {
  await save();
  site.set("/navigation", { body: `<script src="/_next/static/chunks/map-2.js"></script>` });
  // The new page is out but one of its files can't be fetched yet.
  assert.equal((await save(["/_next/static/chunks/map-2.js"])).state, "failed");
  online = false;
  assert.match(await (await open("/navigation"))!.text(), /map-1\.js/);
  assert.equal((await get("/_next/static/chunks/map-1.js"))!.status, 200);

  online = true;
  site.set("/_next/static/chunks/map-2.js", { body: "v2" });
  assert.equal((await save(["/_next/static/chunks/map-2.js"])).state, "saved");
  online = false;
  assert.match(await (await open("/navigation"))!.text(), /map-2\.js/);
  assert.equal(await (await get("/_next/static/chunks/map-2.js"))!.text(), "v2");
  const kept = [...stores.values()].flatMap((m) => [...m.keys()]);
  assert.ok(!kept.some((u) => u.includes("map-1.js")), "old files are cleared");
});

test("a failed update still tells when the saved map is from", async () => {
  const { savedAt } = await save();
  online = false;
  const reply = await save([], true);
  assert.equal(reply.state, "failed");
  assert.equal(reply.savedAt, savedAt);
});

test("room names work offline, without the admin list", async () => {
  await save();
  online = false;
  assert.deepEqual(await (await get("/api/admin/names"))!.json(), { names: { a: "Lab" } });
});

test("renamed rooms are remembered from the latest visit", async () => {
  await save();
  site.set("/api/admin/names", { body: JSON.stringify({ names: { a: "New Lab" } }) });
  await get("/api/admin/names");
  await new Promise((r) => setTimeout(r, 5));
  online = false;
  assert.deepEqual(await (await get("/api/admin/names"))!.json(), { names: { a: "New Lab" } });
});

test("logins, claims, chat, the APK and connection checks are left alone", async () => {
  await save();
  for (const path of ["/api/teacher/session", "/api/rooms/claim", "/ping.txt", "/atlas.apk", "/sw.js"]) {
    assert.equal(await get(path), null, path);
  }
  assert.equal(await get("/api/chat", { method: "POST" }), null);
  assert.equal(await get("/api/admin/names", { method: "PATCH" }), null);
});

test("pages that need the server say so and offer the map", async () => {
  await save();
  online = false;
  const res = (await open("/teacher"))!;
  assert.equal(res.status, 200);
  assert.match(await res.text(), /href="\/navigation"/);
});

test("offline before anything was saved gives a clear page, not a crash", async () => {
  online = false;
  assert.match(await (await open("/navigation"))!.text(), /once with internet/);
  assert.equal((await save()).state, "failed");
});
