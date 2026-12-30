// Serves the decrypted prototype files from the browser's own Cache (written by play/index.html after the team password unlocked them).
// Nothing here ever fetches from the network for /play/run/*: the site itself only holds ciphertext.
var BASE = new URL('./', self.location.href).href, RUN = BASE + 'run/';
function canon(p) { return p.split('/').map(function (s) { try { return encodeURIComponent(decodeURIComponent(s)); } catch (x) { return s; } }).join('/'); }
self.addEventListener('install', function () { self.skipWaiting(); });
self.addEventListener('activate', function (e) { e.waitUntil(self.clients.claim()); });
// The page asks which games are open in tabs before it removes other games, and whether this worker knows packs (index.html, P-19032).
self.addEventListener('message', function (e) {
  if (!e.data || !e.ports[0]) return;
  if (e.data.ask === 'format') e.ports[0].postMessage('pack');
  if (e.data.ask !== 'open-games') return;
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (tabs) {
    e.ports[0].postMessage(tabs.filter(function (tab) { return tab.url.indexOf(RUN) === 0; }).map(function (tab) { return tab.url.slice(RUN.length).split('/')[0]; }));
  }));
});
// A game is one cache entry, <prefix>__pack (format: pfcrypto.js pack). Its files are cut out of that blob; the last two opened packs stay in memory.
var opened = new Map(), MIME = { html: 'text/html', js: 'text/javascript', mjs: 'text/javascript', css: 'text/css', json: 'application/json', png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp', svg: 'image/svg+xml', mp3: 'audio/mpeg', ogg: 'audio/ogg', wav: 'audio/wav', woff2: 'font/woff2', glb: 'model/gltf-binary', wasm: 'application/wasm' };
function readPack(blob) {
  return blob.slice(0, 4).arrayBuffer().then(function (head) {
    var headerBytes = new DataView(head).getUint32(0, true);
    return blob.slice(4, 4 + headerBytes).text().then(function (text) {
      var files = new Map(), offset = 4 + headerBytes;
      JSON.parse(text).forEach(function (entry) {
        var type = entry.t || MIME[entry.p.split('.').pop().toLowerCase()] || 'application/octet-stream';
        files.set(entry.p.split('/').map(encodeURIComponent).join('/'), { from: offset, to: offset + entry.n, type: type }); offset += entry.n;
      });
      return { blob: blob, files: files };
    });
  });
}
function packOf(prefix) {
  var known = opened.get(prefix);
  if (known) return known;
  var reading = caches.match(prefix + '__pack', { cacheName: 'pf-pack' }).then(function (kept) { return kept ? kept.blob().then(readPack) : null; });
  opened.set(prefix, reading);
  if (opened.size > 2) opened.delete(opened.keys().next().value);
  reading.then(function (pack) { if (!pack) opened.delete(prefix); }, function () { opened.delete(prefix); });
  return reading;
}
function fromPack(key, isNavigation) {
  var parts = key.slice(RUN.length).split('/'), prefix = RUN + parts.slice(0, 2).join('/') + '/';
  if (isNavigation) opened.delete(prefix);   // a page load always reads what the browser really holds now
  return packOf(prefix).then(function (pack) {
    var file = pack && pack.files.get(parts.slice(2).join('/'));
    return file ? new Response(pack.blob.slice(file.from, file.to), { headers: { 'Content-Type': file.type, 'Content-Length': String(file.to - file.from), 'Cache-Control': 'no-store' } }) : null;
  }).catch(function () { return null; });
}
self.addEventListener('fetch', function (e) {
  // The page stores files under encodeURIComponent'd segments ('@' -> %40) but the browser requests a literal '@' (enemy_goblin@2x.json): without canonicalising,
  // every file whose name has @ , + $ & = : ... missed the cache -> 404 -> the game silently fell back to its old art (WordDefense 2026-10-02). canon() makes both sides equal.
  var u = new URL(e.request.url), key = u.origin + canon(u.pathname);
  if (key.indexOf(RUN) !== 0) return;
  if (key.charAt(key.length - 1) === '/') key += 'index.html';
  e.respondWith(fromPack(key, e.request.mode === 'navigate').then(function (r) {
    // A navigation that misses (iOS evicted the cache, a shared link, a restored tab) goes back to the space page, which relaunches the game (#run=<id>);
    // a plain-text 404 here left the visitor stuck (2026-11-26). Gate: run_404_selftest.js.
    if (!r && e.request.mode === 'navigate') { var id = key.slice(RUN.length).split('/')[0]; return Response.redirect(BASE + '#run=' + id, 302); }
    return r || new Response('Not unlocked on this device: open the team page and press Play.', { status: 404, headers: { 'Content-Type': 'text/plain' } }); }));
});
