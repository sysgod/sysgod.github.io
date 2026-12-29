// The service worker of a studio service page: opens without a network, shows notifications. It keeps only the files of this page;
// answers of the services never pass through it, so nobody's documents lie in this cache.
// Shared file: change it in Tools/ServiceKit/page, then page_files.mjs copy.
const CACHE = "studio-page-1";
// The whole page of one version (files.json, made at publishing). One page of files from two versions does not start, so a version is used only
// when every file of it lies here and is the right one.
const READY = "whole-and-checked";
const AT_ONCE = 6;
const FOLDER = new URL("./", self.location.href).href;
// The three pages of the studio share one address and with it all caches: each touches its own only.
const WHOLE = `studio-whole:${FOLDER}:`;

// A bundled file is named after its content (page_bundle.mjs): what lies here under that name is right for ever, so the site is not asked at all.
const NAMED_BY_CONTENT = /\/page-[0-9A-Z]{8}\.(?:js|css)$/;

// Every file is asked for with a time stamp (?t=...): without cutting it off the cache would grow with every visit and never be found again.
const keyOf = url => url.split("?")[0].split("#")[0];

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", event => event.waitUntil(self.clients.claim()));

const shortHash = async bytes => [...new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))].slice(0, 8)
  .map(byte => byte.toString(16).padStart(2, "0")).join("");

async function keepWhole({ version, files }) {
  const name = WHOLE + version;
  const cache = await caches.open(name);
  if (!await cache.match(FOLDER + READY)) {
    const queue = Object.entries(files);
    await Promise.all(Array.from({ length: AT_ONCE }, async () => {
      for (let next = queue.shift(); next; next = queue.shift()) {
        const [file, hash] = next;
        if (await cache.match(FOLDER + file)) {
          continue;
        }
        const received = await fetch(`${FOLDER}${file}?v=${hash}`);
        const bytes = await received.clone().arrayBuffer();
        if (received.status !== 200 || await shortHash(bytes) !== hash) {
          throw new Error(`${file}: the site does not give this version yet`);   // the next visit goes on from here
        }
        await cache.put(FOLDER + file, received);
      }
    }));
    await cache.put(FOLDER + READY, new Response(String(Date.now())));
  }
  const common = await caches.open(CACHE);
  const outdated = (await common.keys()).filter(({ url }) => url.startsWith(FOLDER) && NAMED_BY_CONTENT.test(url) && !files[url.slice(FOLDER.length)]);
  await Promise.all(outdated.map(request => common.delete(request)));
  const older = (await caches.keys()).filter(other => other.startsWith(WHOLE) && other !== name);
  await Promise.all(older.map(other => caches.delete(other)));
}

async function fromWhole(address) {
  for (const name of (await caches.keys()).filter(other => other.startsWith(WHOLE)).reverse()) {
    const cache = await caches.open(name);
    if (await cache.match(FOLDER + READY)) {
      return cache.match(address === FOLDER ? `${FOLDER}index.html` : address);
    }
  }
  return null;
}

self.addEventListener("message", event => {
  if (event.data?.keepWhole && event.source?.url.startsWith(FOLDER)) {
    event.waitUntil(keepWhole(event.data.keepWhole).then(() => event.source.postMessage({ whole: event.data.keepWhole.version }),
      error => event.source.postMessage({ whole: "", problem: error.message })));
  }
});

async function answer(request) {
  const cache = await caches.open(CACHE);
  if (NAMED_BY_CONTENT.test(keyOf(request.url))) {
    const same = await cache.match(keyOf(request.url)) || await fromWhole(keyOf(request.url));
    if (same) {
      return same;
    }
  }
  try {
    const fresh = await fetch(request);
    // A part of a film (206) cannot be kept, and a full disk must not take the answer away from the page.
    if (fresh.status === 200) {
      await cache.put(keyOf(request.url), fresh.clone()).catch(() => {});
    }
    return fresh;
  } catch (error) {
    const kept = await fromWhole(keyOf(request.url)) || await cache.match(keyOf(request.url));
    if (kept) {
      return kept;
    }
    throw error;
  }
}

self.addEventListener("fetch", event => {
  // The service may stand on the same address as its page (a PC, a domain of its own): its answers are never kept here.
  const isPage = event.request.url.startsWith(FOLDER) && !event.request.url.startsWith(`${FOLDER}v1/`);
  if (event.request.method === "GET" && isPage) {
    event.respondWith(answer(event.request));
  }
});

self.addEventListener("push", event => {
  let message = {};
  try {
    message = event.data.json();
  } catch {
    // An empty push still has to show something, or the browser takes the permission away.
  }
  event.waitUntil(self.registration.showNotification(message.title || "Студия",
    { body: message.body || "", tag: message.tag || undefined, icon: "icon-192.png", data: { link: message.link || "" } }));
});

self.addEventListener("notificationclick", event => {
  event.notification.close();
  const wanted = new URL(event.notification.data?.link || "", FOLDER).href;
  // A notification opens this page only, whatever its text says.
  const target = wanted.startsWith(FOLDER) ? wanted : FOLDER;
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    const open = windows.find(candidate => candidate.url.startsWith(FOLDER));
    if (open) {
      await open.navigate(target).catch(() => {});
      await open.focus();
    } else {
      await self.clients.openWindow(target);
    }
  })());
});
