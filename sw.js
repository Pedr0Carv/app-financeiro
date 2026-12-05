const CACHE = 'app-financeiro-v2';

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));

// Só as telas do app passam por aqui; requisições ao Supabase vão direto para a rede
self.addEventListener('fetch', e => {
  if (e.request.mode !== 'navigate') return;
  e.respondWith(
    fetch(e.request)
      .then(resp => {
        const copia = resp.clone();
        caches.open(CACHE).then(c => c.put(e.request, copia));
        return resp;
      })
      .catch(() => caches.match(e.request, { ignoreSearch: true }))
  );
});

// Aviso enviado pela rotina diária do servidor, mesmo com o app fechado
self.addEventListener('push', e => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch { d = { corpo: e.data?.text() }; }
  e.waitUntil(self.registration.showNotification(d.titulo || 'Pei!', {
    body: d.corpo || '', icon: 'icon-192.png', badge: 'badge-96.png', tag: d.tag || undefined, renotify: !!d.tag, data: { aba: d.aba || 'resumo' }
  }));
});

// Toque na notificação: abre o app na aba certa (ou traz a janela aberta para frente)
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const aba = e.notification.data?.aba || 'resumo';
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(lista => {
    const c = lista[0];
    if (c) { c.postMessage({ aba }); return c.focus(); }
    return self.clients.openWindow('./?aba=' + aba);
  }));
});
