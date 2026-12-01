const CACHE = 'financas-v8';
const ASSETS = [
  '/',
  '/index.html',
  '/icons/icon.png',
  '/icons/icon-192.png',
  'https://cdn.jsdelivr.net/npm/react@18/umd/react.production.min.js',
  'https://cdn.jsdelivr.net/npm/react-dom@18/umd/react-dom.production.min.js',
  'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/dist/umd/supabase.js'
];

self.addEventListener('install', e => {
  e.waitUntil(
    caches.open(CACHE)
      .then(c => c.addAll(ASSETS))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);

  // Supabase API — sempre rede, nunca cacheia dados do usuário
  if (url.hostname.includes('supabase.co')) return;

  // CDN (React, ReactDOM, Supabase JS) — cache-first
  if (url.hostname.includes('jsdelivr.net')) {
    e.respondWith(
      caches.match(e.request).then(cached => {
        if (cached) return cached;
        return fetch(e.request).then(res => {
          const clone = res.clone();
          caches.open(CACHE).then(c => c.put(e.request, clone));
          return res;
        });
      })
    );
    return;
  }

  // App shell — network-first, fallback para cache
  e.respondWith(
    fetch(e.request)
      .catch(() => caches.match(e.request).then(r => r || caches.match('/index.html')))
  );
});

self.addEventListener('push', e => {
  if (!e.data) return;
  const data = e.data.json();
  e.waitUntil(
    self.registration.showNotification(data.title, {
      body: data.body,
      icon: data.icon || '/icons/icon-192.png',
      // ícone pequeno da barra de status: o Android usa só o formato (branco com fundo transparente)
      badge: '/icons/badge-96.png',
      tag: data.tag,
      renotify: true,
      data: { url: data.url || '/', id: data.id || null },
    })
  );
});

// Toque na notificação: leva para o aviso no app (que marca como lido e abre a funcionalidade).
// Se o app já está aberto, traz para frente e avisa a página; senão abre no endereço do aviso.
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const { url = '/', id = null } = e.notification.data || {};
  e.waitUntil((async () => {
    const wins = await clients.matchAll({ type: 'window', includeUncontrolled: true });
    const win = wins.find(w => new URL(w.url).origin === self.location.origin);
    if (win) {
      await win.focus();
      if (id) win.postMessage({ type: 'notif-open', id });
      return;
    }
    await clients.openWindow(url);
  })());
});
