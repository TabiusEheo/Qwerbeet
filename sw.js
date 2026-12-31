// Querbeet als App. Grundregel: Vor jedem Start wird die kleine version.json gefragt.
//  - gespeicherte Seite ist aktuell  -> sofort aus dem Speicher (die große Seite wird nicht jedes Mal neu geladen)
//  - es gibt eine neuere Version     -> neue Seite aus dem Netz, nie die alte
//  - 3D-Bretter (Ordner teile/)    -> einmal geladen, dann aus dem Speicher; der Dateiname ändert sich mit dem Inhalt
//  - kein Netz                       -> gespeicherte Seite (alles an einem Gerät läuft auch offline)
const V = 'c42c07114d', VOR = 'qwerbeet-', C = VOR + V, SEITE = './index.html', TEILE = ["basis-c95612ff.js","kern-95f70f6a.js","alpin-55dd3bb8.js","halle-607bd66b.js","wald-fa630051.js","burg-bb097f02.js","vulkan-ae087d97.js","bahnhof-36e9705c.js","casino-b3a0ccfb.js","geist-3909b5a2.js","weltraum-0cab42a8.js","torte-2e5d388d.js","lagune-026bf0f2.js"], ALT = [], CT = VOR + 'teile';
const KLEIN = ['./manifest.webmanifest', './icon-180.png', './icon-192.png', './icon-512.png', './icon-maskable-512.png'];

// Kennung aus dem Seitenkopf lesen (nur die ersten Kilobyte, nicht die ganze Seite)
async function kennung(res) {
  const r = res.clone().body.getReader(), d = new TextDecoder(); let s = '';
  try {
    while (s.length < 8000) {
      const { value, done } = await r.read(); if (done) break;
      s += d.decode(value, { stream: true });
      const m = s.slice(0, 8000).match(/name="qb-version" content="([^"]+)"/); if (m) return m[1];
    }
  } catch (e) {} finally { r.cancel().catch(() => {}); }
  return '';
}
// Seite holen und prüfen, dass wirklich die gewünschte Version ankommt; Zwischenspeicher des Webservers umgehen
async function holen(v) {
  let letzte = null;
  // Beim ersten Besuch liegt genau die gerade geladene Adresse schon im Speicher des Browsers: die zuerst fragen, sonst kommt die große Seite zweimal
  const f = await self.clients.matchAll({ includeUncontrolled: true, type: 'window' }).catch(() => []), voll = f.some(c => c.url.split(/[?#]/)[0].endsWith('/index.html'));
  for (const u of [voll ? SEITE : './', SEITE + '?v=' + encodeURIComponent(v || Date.now())]) {
    try {
      const res = await fetch(u, { cache: 'no-cache', credentials: 'same-origin' });
      if (!res.ok) continue;
      const k = await kennung(res);
      if (letzte) letzte.res.body && letzte.res.body.cancel().catch(() => {});
      letzte = { res, k };
      if (!v || k === v) return letzte;
    } catch (e) {}
  }
  return letzte;
}
const gespeichert = v => caches.match(SEITE, { cacheName: VOR + v });
async function irgendeine() {
  for (const n of [C, ...(await caches.keys()).filter(k => k.startsWith(VOR) && k !== C)]) { const c = await caches.open(n), m = (await c.match(SEITE)) || (await c.match('./')); if (m) return m; }
  return null;
}

// Start über einen Schnellzugriff: Chrome fragt sonst die große Seite nebenbei noch einmal aus dem Netz ab
self.addEventListener('install', e => { try { e.addRoutes && e.addRoutes({ condition: { requestMode: 'navigate' }, source: 'fetch-event' }); } catch (x) {} });
// Zuletzt benutzte Fassung merken: ohne Netz startet genau diese, nicht die eines noch alten Service Workers
const M = './zuletzt', merken = v => v && caches.open(CT).then(c => c.put(M, new Response(v))).catch(() => {}), zuletzt = () => caches.match(M, { cacheName: CT }).then(r => r ? r.text() : '').catch(() => '');
self.addEventListener('install', e => e.waitUntil((async () => {
  const c = await caches.open(C);
  await Promise.allSettled(KLEIN.map(f => c.add(new Request(f, { cache: 'no-cache' }))));
  if (!(await c.match(SEITE))) { const x = await holen(V); if (x && x.k === V) await c.put(SEITE, x.res).catch(() => {}); }
  await self.skipWaiting();
})()));

self.addEventListener('activate', e => e.waitUntil((async () => {
  // Alte Fassungen löschen, aber nur die eigenen und erst, wenn die neue sicher gespeichert ist
  if (await gespeichert(V)) await Promise.all((await caches.keys()).filter(k => k.startsWith(VOR) && k !== C && k !== CT).map(k => caches.delete(k)));
  if (await gespeichert(V)) {
    // Teile dieser und der vorigen Fassung behalten (vielleicht spielt noch ein Tab mit der vorigen); beschädigten Speicher neu anlegen
    const c = await caches.open(CT).catch(() => caches.delete(CT).then(() => caches.open(CT))).catch(() => null);
    if (c) for (const r of await c.keys()) if (!r.url.endsWith('/zuletzt') && ![...TEILE, ...ALT].includes(r.url.split('/').pop())) await c.delete(r);
  }
  if (await gespeichert(V)) await merken(V);
  await self.clients.claim();
})()));

async function seite(e) {
  let v = '';
  try {
    const ab = new AbortController(), uhr = setTimeout(() => ab.abort(), 5000);   // AbortSignal.timeout fehlt in älteren Safari-Versionen
    const a = await fetch('./version.json?t=' + Date.now(), { cache: 'no-store', signal: ab.signal });
    if (a.ok) v = String((await a.json()).v || '');
    clearTimeout(uhr);
  } catch (x) {}
  const z = v || await zuletzt(), da = (z && await gespeichert(z)) || (!v && await gespeichert(V));
  if (da) { if (v) e.waitUntil(merken(v)); return da; }
  const x = await holen(v);
  if (x) {
    if (x.k) { const kopie = x.res.clone(); e.waitUntil(caches.open(VOR + x.k).then(c => c.put(SEITE, kopie)).then(() => merken(x.k)).catch(() => {})); }
    return x.res;
  }
  return (await irgendeine()) || Response.error();
}

// Teil eines 3D-Bretts: gespeicherte Datei oder aus dem Netz holen und merken (nur echte Skripte, keine Fehlerseiten).
// Mit ?n=… fragt die Seite nach einem Fehlschlag noch einmal: dann gilt die gespeicherte Datei als verdächtig und wird ersetzt.
async function teil(r, u) {
  const c = await caches.open(CT).catch(() => null), da = c && await c.match(u.pathname).catch(() => null); if (da && !u.search) return da;
  let x; try { x = await fetch(r); } catch (f) { if (da) return da; throw f; }
  if (c && x.ok && /javascript/.test(x.headers.get('content-type') || '')) await c.put(u.pathname, x.clone()).catch(() => {});
  return x;
}

self.addEventListener('fetch', e => {
  const r = e.request; if (r.method !== 'GET') return;
  const u = new URL(r.url); if (u.origin !== location.origin) return;
  if (u.pathname.endsWith('/version.json') || u.pathname.endsWith('/sw.js')) return;
  if (r.mode === 'navigate') { const p = new URL(self.registration.scope).pathname; if (u.pathname === p || u.pathname === p + 'index.html') e.respondWith(seite(e)); return; }
  if (/\/teile\/[a-z]+-[0-9a-f]{8}\.js$/.test(u.pathname)) { e.respondWith(teil(r, u)); return; }
  if (KLEIN.some(f => u.pathname.endsWith(f.slice(1)))) e.respondWith(caches.match(r, { ignoreSearch: true }).then(m => m || fetch(r)));
});
