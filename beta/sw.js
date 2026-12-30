/* Modern Taekwondo: tiny service worker.
   Always asks the internet first, so a new version you upload shows up straight away.
   Only if the phone is offline does it use the last copy it saved. */
const CACHE = 'mt-shell-v13-19';
self.addEventListener('install', function(e){ self.skipWaiting(); });
self.addEventListener('activate', function(e){ e.waitUntil(self.clients.claim()); });
self.addEventListener('fetch', function(e){
  const r = e.request;
  if (r.method !== 'GET' || new URL(r.url).origin !== self.location.origin) return;
  e.respondWith(
    fetch(r).then(function(res){
      if (res && res.ok) { const copy = res.clone(); caches.open(CACHE).then(function(c){ c.put(r, copy); }); }
      return res;
    }).catch(function(){ return caches.match(r).then(function(m){ return m || caches.match('./index.html'); }); })
  );
});

/* phone notifications */
self.addEventListener('push', function(e){
  let m = {}; try { m = e.data.json(); } catch (_) {}
  e.waitUntil(self.registration.showNotification(m.title || 'Modern Taekwondo', { body: m.body || '', icon: 'icon-192.png', badge: 'icon-192.png', tag: m.tag || undefined, data: { hash: m.hash || '' } }));
});
self.addEventListener('notificationclick', function(e){
  e.notification.close();
  const to = (e.notification.data && e.notification.data.hash) || '';
  const url = self.registration.scope + 'index.html' + (to ? '?go=' + encodeURIComponent(to) : '');
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function(list){
    const w = list.filter(function(c){ return c.url.indexOf(self.registration.scope) === 0 && c.url.indexOf('speed-kicks') < 0; })[0];
    if (w) { w.postMessage({ type: 'mt-go', to: to }); return w.focus(); }
    return self.clients.openWindow(url);
  }));
});
