// Serves the decrypted prototype files from the browser's own Cache (written by play/index.html after the team password unlocked them).
// Nothing here ever fetches from the network for /play/run/*: the site itself only holds ciphertext.
var BASE = new URL('./', self.location.href).href, RUN = BASE + 'run/';
function canon(p) { return p.split('/').map(function (s) { try { return encodeURIComponent(decodeURIComponent(s)); } catch (x) { return s; } }).join('/'); }
self.addEventListener('install', function () { self.skipWaiting(); });
self.addEventListener('activate', function (e) { e.waitUntil(self.clients.claim()); });
// The page asks which games are open in tabs before it removes unpacked files of other games (index.html makeRoom, P-19032).
self.addEventListener('message', function (e) {
  if (!e.data || e.data.ask !== 'open-games' || !e.ports[0]) return;
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (tabs) {
    e.ports[0].postMessage(tabs.filter(function (tab) { return tab.url.indexOf(RUN) === 0; }).map(function (tab) { return tab.url.slice(RUN.length).split('/')[0]; }));
  }));
});
self.addEventListener('fetch', function (e) {
  // The page stores files under encodeURIComponent'd segments ('@' -> %40) but the browser requests a literal '@' (enemy_goblin@2x.json): without canonicalising,
  // every file whose name has @ , + $ & = : ... missed the cache -> 404 -> the game silently fell back to its old art (WordDefense 2026-10-02). canon() makes both sides equal.
  var u = new URL(e.request.url), key = u.origin + canon(u.pathname);
  if (key.indexOf(RUN) !== 0) return;
  if (key.charAt(key.length - 1) === '/') key += 'index.html';
  e.respondWith(caches.open('pf-run').then(function (c) { return c.match(key); }).then(function (r) { if (!r) return r; var h = new Headers(r.headers); h.set('Cache-Control', 'no-store'); return new Response(r.body, { status: r.status, headers: h }); }).then(function (r) {
    // A navigation that misses (iOS evicted the cache, a shared link, a restored tab) goes back to the space page, which relaunches the game (#run=<id>);
    // a plain-text 404 here left the visitor stuck (2026-11-26). Gate: run_404_selftest.js.
    if (!r && e.request.mode === 'navigate') { var id = key.slice(RUN.length).split('/')[0]; return Response.redirect(BASE + '#run=' + id, 302); }
    return r || new Response('Not unlocked on this device: open the team page and press Play.', { status: 404, headers: { 'Content-Type': 'text/plain' } }); }));
});
