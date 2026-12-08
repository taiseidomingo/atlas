/*
 * Keeps ATLAS usable with a weak connection or none.
 *
 * The map pages, their code, the floor plans and the room names are saved on
 * the device the first time the app is opened online. Routing and GPS already
 * run on the device, so with these files the whole map works offline.
 * Logins, room claims and the assistant always go to the server.
 */

const FILES = "atlas-files-v1"; // code, styles and images: names change with their content
const PAGES = "atlas-pages-v1"; // the pages, the room names and the save record
const MAP_PAGES = ["/", "/navigation"];
const NAMES = "/api/admin/names";
const RECORD = "/__offline-record";

const NETWORK_WAIT_MS = 4000; // then use the saved copy
const CHECK_AFTER_MS = 24 * 60 * 60 * 1000;

self.addEventListener("install", (event) => event.waitUntil(self.skipWaiting()));
self.addEventListener("activate", (event) =>
  event.waitUntil(
    (async () => {
      for (const name of await caches.keys()) {
        if (name.startsWith("atlas-") && name !== FILES && name !== PAGES) await caches.delete(name);
      }
      await self.clients.claim();
    })(),
  ),
);

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin) return;
  if (url.pathname.startsWith("/_next/static/")) event.respondWith(file(request));
  else if (url.pathname === NAMES) event.respondWith(names(event));
  else if (request.mode === "navigate" && !/\.\w+$/.test(url.pathname)) event.respondWith(page(request, url.pathname));
});

/** The server's answer, unless it fails or a saved copy is ready sooner. */
async function freshOrSaved(request, saved) {
  const network = fetch(request);
  if (!saved) return network;
  let timer;
  const patience = new Promise((resolve) => {
    timer = setTimeout(() => resolve(null), NETWORK_WAIT_MS);
  });
  const answer = await Promise.race([network.catch(() => null), patience]);
  clearTimeout(timer);
  return answer && answer.status < 500 ? answer : saved;
}

async function file(request) {
  const saved = await (await caches.open(FILES)).match(request.url);
  return saved || fetch(request);
}

async function page(request, pathname) {
  const saved = MAP_PAGES.includes(pathname) ? await (await caches.open(PAGES)).match(pathname) : undefined;
  try {
    return await freshOrSaved(request, saved);
  } catch {
    return offlinePage(MAP_PAGES.includes(pathname));
  }
}

async function names(event) {
  const pages = await caches.open(PAGES);
  const answer = await freshOrSaved(event.request, await pages.match(NAMES));
  if (answer.ok) event.waitUntil(saveNames(pages, answer.clone()));
  return answer;
}

/** Only the public names: an admin's editing list stays off the device. */
async function saveNames(pages, answer) {
  const data = await answer.json();
  await pages.put(
    NAMES,
    new Response(JSON.stringify({ names: data.names }), { headers: { "Content-Type": "application/json" } }),
  );
}

// Status 200 on purpose: the Android app replaces error pages with its own.
function offlinePage(isMap) {
  const text = isMap
    ? "Open ATLAS once with internet to save the campus map. After that it works offline."
    : "This page needs internet. The campus map and directions still work.";
  const link = isMap ? "" : '<a href="/navigation">Open the campus map</a>';
  return new Response(
    `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>ATLAS | Offline</title><style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#f4f7fd;color:#0f172a;font-family:system-ui,sans-serif;text-align:center}
div{padding:24px;max-width:340px}p{color:#64748b;line-height:1.5}a,button{display:inline-block;margin:4px;padding:12px 20px;border:0;border-radius:12px;background:#2433c4;color:#fff;font:600 16px system-ui,sans-serif;text-decoration:none}
button{background:#e3e7f1;color:#0b1233}</style><div><h1>You're offline</h1><p>${text}</p>${link}<button onclick="location.reload()">Try again</button></div></html>`,
    { headers: { "Content-Type": "text/html; charset=utf-8" } },
  );
}

// ---- saving the map -----------------------------------------------------------

let saving = null;

self.addEventListener("message", (event) => {
  if (!event.data || event.data.type !== "save") return;
  const reply = (message) => event.ports[0] && event.ports[0].postMessage(message);
  saving = saving || save(event.data, reply).finally(() => (saving = null));
  event.waitUntil(
    saving.then(reply, async () => {
      const record = await savedRecord();
      reply({ state: "failed", savedAt: record ? record.savedAt : null });
    }),
  );
});

const savedRecord = async () => (await (await caches.open(PAGES)).match(RECORD))?.json();

const FILE_URL = /\/_next\/static\/[\w\-.~%/[\]]+\.\w+(?:\?dpl=[\w-]+)?/g;

async function save({ have = [], force = false }, reply) {
  const files = await caches.open(FILES);
  const pages = await caches.open(PAGES);

  const record = await savedRecord();
  if (record && !force && Date.now() - record.savedAt < CHECK_AFTER_MS) {
    const current = await Promise.all(have.map((url) => files.match(url)));
    if (current.every(Boolean)) return { state: "saved", savedAt: record.savedAt };
  }
  reply({ state: "saving" });

  const download = async (url, options) => {
    const answer = await fetch(url, options);
    if (!answer.ok) throw new Error(`${answer.status} ${url}`);
    return answer;
  };

  const fresh = await Promise.all(MAP_PAGES.map((path) => download(path, { cache: "no-store" })));
  const wanted = new Set();
  let found = [];
  for (const answer of fresh) found.push(...((await answer.clone().text()).match(FILE_URL) || []));

  // Files named in the pages must all arrive. Code and styles name further
  // files (floor plans, fonts); one of those missing is not worth failing for.
  for (let required = true; found.length > 0; required = false) {
    const batch = [...new Set(found)].filter((url) => !wanted.has(url));
    batch.forEach((url) => wanted.add(url));
    found = [];
    await Promise.all(
      batch.map(async (url) => {
        let answer = await files.match(url);
        if (!answer) {
          try {
            answer = await download(url);
          } catch (error) {
            if (required || !error.message.startsWith("404")) throw error;
            return;
          }
          await files.put(url, answer.clone());
        }
        if (/\.(js|css)(\?|$)/.test(url)) found.push(...((await answer.text()).match(FILE_URL) || []));
      }),
    );
  }
  await saveNames(pages, await download(NAMES, { cache: "no-store" }));

  // Everything is here: switch to the new pages, then drop files they don't use.
  await Promise.all(MAP_PAGES.map((path, i) => pages.put(path, fresh[i])));
  const savedAt = Date.now();
  await pages.put(RECORD, new Response(JSON.stringify({ savedAt })));
  const keep = new Set([...wanted].map((url) => new URL(url, self.location.origin).href));
  for (const request of await files.keys()) {
    if (!keep.has(request.url)) await files.delete(request.url);
  }
  return { state: "saved", savedAt };
}
