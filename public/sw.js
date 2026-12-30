// İnternet varken yeni sürümü alır, yoksa telefondaki kopyayı açar.
const AD = 'gelisim-bulut-4', DOSYA = ['./', 'manifest.webmanifest', 'ikon-180.png', 'ikon-192.png', 'ikon-512.png'];
self.addEventListener('install', (e) => e.waitUntil(caches.open(AD).then((c) => c.addAll(DOSYA)).then(() => self.skipWaiting())));
self.addEventListener('activate', (e) => e.waitUntil(caches.keys().then((k) => Promise.all(k.filter((x) => x.startsWith('gelisim-') && x !== AD).map((x) => caches.delete(x)))).then(() => self.clients.claim())));
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin || u.pathname.startsWith('/api/')) return;
  const sayfa = e.request.mode === 'navigate', anahtar = sayfa ? './' : e.request;
  e.respondWith((async () => {
    const c = await caches.open(AD), eski = await c.match(anahtar);
    const ag = fetch(e.request, { cache: 'no-cache' }).then(async (r) => { if (r.ok) await c.put(anahtar, r.clone()); return r; });
    if (!eski) return ag;
    ag.catch(() => {});
    const bekle = new Promise((r) => setTimeout(() => r(eski), 2500));
    return Promise.race([ag.then((r) => (r.ok ? r : eski)).catch(() => eski), bekle]);
  })());
});
self.addEventListener('push', (e) => {
  let d = {}; try { d = e.data.json(); } catch {}
  e.waitUntil(self.registration.showNotification(d.baslik || 'Gelişim', { body: d.metin || 'Bugünkü işlerine bak.', tag: d.etiket || d.is || 'gelisim', icon: 'ikon-192.png', lang: 'tr', data: d.is || '' }));
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const is = /^(kuran|trade|yuru|dua|kitap|isler|randevu)$/.test(e.notification.data) ? e.notification.data : 'gun';
  e.waitUntil((async () => {
    const [p] = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    if (p) { p.postMessage({ git: is }); return p.focus(); }
    return self.clients.openWindow('./#' + is);
  })());
});
