// Service Worker for RENCO MOÇAMBIQUE - Gestão de Stock | PWA & Push Notifications
// Política anti-cache obsoleto: NUNCA faz cache de HTML, JS ou CSS da aplicação.
const CACHE_NAME = 'renco-stock-v28';
const DATA_CACHE_NAME = 'renco-stock-data-v2';

const STATIC_ASSETS = [
  '/manifest.json',
  '/manifest.webmanifest',
  '/favicon-32x32.png',
  '/app-apple-touch-icon.png',
  '/app-icon-192.png',
  '/app-icon-512.png',
  '/app-icon-maskable-512.png',
  '/favicon.ico'
];

// Install event - Ativa imediatamente a nova versão sem fazer cache de HTML/JS/CSS
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) =>
        Promise.allSettled(
          STATIC_ASSETS.map((url) =>
            cache.add(new Request(url, { cache: 'reload' })).catch((err) =>
              console.warn('[SW] Pre-cache icon failed:', url, err)
            )
          )
        )
      )
      .then(() => self.skipWaiting())
  );
});

// Activate event - Remove todas as caches obsoletas (incluindo workbox e HTML antigos), assume controlo e notifica janelas abertas
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((cacheNames) =>
        Promise.all(
          cacheNames.map((name) => {
            if (name !== CACHE_NAME && name !== DATA_CACHE_NAME) {
              console.log('[SW] Deleting obsolete cache:', name);
              return caches.delete(name);
            }
          })
        )
      )
      .then(() => self.clients.claim())
      .then(() => self.clients.matchAll({ type: 'window', includeUncontrolled: true }))
      .then((windowClients) => {
        windowClients.forEach((client) => {
          try {
            client.postMessage({ type: 'SW_UPDATED', cacheName: CACHE_NAME });
          } catch (_) {}
        });
      })
  );
});

// --- Push Notifications API & Alerta para Administrador ---
self.addEventListener('push', (event) => {
  let notificationData = {
    title: '⚠️ Nova RDA Criada (RENCO Pro)',
    body: 'Foi registada uma nova RDA num dos armazéns (Pemba, Afungi ou Maputo).',
    icon: '/app-icon-192.png',
    badge: '/favicon.ico',
    tag: 'nova-rda-alerta',
    url: '/'
  };

  try {
    if (event.data) {
      const payload = event.data.json();
      notificationData = { ...notificationData, ...payload };
    }
  } catch (err) {
    if (event.data) {
      notificationData.body = event.data.text();
    }
  }

  const options = {
    body: notificationData.body,
    icon: notificationData.icon || '/app-icon-192.png',
    badge: notificationData.badge || '/favicon.ico',
    tag: notificationData.tag || 'nova-rda-alerta',
    vibrate: [300, 100, 300, 100, 300],
    data: { url: notificationData.url || '/' },
    actions: [
      { action: 'open', title: 'Ver Sistema / RDAs' },
      { action: 'close', title: 'Dispensar' }
    ]
  };

  event.waitUntil(
    self.registration.showNotification(notificationData.title, options)
  );
});

// Listener para mensagens enviadas pela aplicação cliente (SKIP_WAITING, CLEAR_CACHES, NEW_RDA_CREATED)
self.addEventListener('message', (event) => {
  if (!event.data) return;

  if (event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
    if (event.ports && event.ports[0]) {
      event.ports[0].postMessage({ ok: true });
    }
    return;
  }

  if (event.data.type === 'CLEAR_CACHES') {
    const clearPromise = caches.keys().then((cacheNames) =>
      Promise.all(
        cacheNames.map((name) => {
          console.log('[SW] Clearing cache via CLEAR_CACHES:', name);
          return caches.delete(name);
        })
      )
    );
    event.waitUntil(
      clearPromise.then(() => {
        if (event.ports && event.ports[0]) {
          event.ports[0].postMessage({ ok: true });
        }
      })
    );
    return;
  }

  if (event.data.type === 'NEW_RDA_CREATED') {
    const { rdaNo, warehouse, requestor, description } = event.data;
    const whLabel = warehouse === 'AFUNGI' ? 'Afungi' : warehouse === 'MAPUTO' ? 'Maputo' : 'Pemba';
    const title = `⚠️ Nova RDA Criada [Armazém ${whLabel}]`;
    const body = `Nº RDA: ${rdaNo} | Solicitante: ${requestor || 'Operador'} | Descrição: ${description || 'Material'}`;

    const options = {
      body: body,
      icon: '/app-icon-192.png',
      badge: '/favicon.ico',
      tag: `rda-${rdaNo}-${warehouse}`,
      vibrate: [300, 100, 300],
      data: { url: '/' },
      actions: [
        { action: 'open', title: 'Ver RDAs' },
        { action: 'close', title: 'OK' }
      ]
    };

    event.waitUntil(
      self.registration.showNotification(title, options)
    );
  }
});

// Notificação Clicada
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  if (event.action === 'close') return;

  const urlToOpen = event.notification.data?.url || '/';
  event.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windowClients) => {
      for (let i = 0; i < windowClients.length; i++) {
        const client = windowClients[i];
        if ('focus' in client) {
          return client.focus();
        }
      }
      if (clients.openWindow) {
        return clients.openWindow(urlToOpen);
      }
    })
  );
});

// ============================================================================
// ESTRATÉGIAS DE CACHE ANTI-VERSÃO-ANTIGA:
// 1. HTML, JS, CSS, JSON e /version.json: SEMPRE REDE DIRETA (sem cache no SW)
// 2. API (/api/*): Network-First com fallback offline de dados
// 3. Ícones/imagens estáticas: Cache apenas para recursos visuais imutáveis
// ============================================================================

function handleNetworkFirstApi(request) {
  return fetch(request)
    .then((networkResponse) => {
      if (networkResponse && networkResponse.status === 200) {
        const responseToCache = networkResponse.clone();
        caches.open(DATA_CACHE_NAME).then((cache) => cache.put(request, responseToCache));
      }
      return networkResponse;
    })
    .catch(() => {
      return caches.open(DATA_CACHE_NAME).then((cache) => {
        return cache.match(request).then((cachedResponse) => {
          if (cachedResponse) {
            return cachedResponse;
          }
          return new Response(
            JSON.stringify({
              success: false,
              offline: true,
              message: 'Sem ligação à rede e sem dados guardados em cache.',
            }),
            {
              status: 503,
              headers: { 'Content-Type': 'application/json' },
            }
          );
        });
      });
    });
}

// Fetch event listener principal
self.addEventListener('fetch', (event) => {
  const request = event.request;

  if (request.method !== 'GET') {
    return;
  }

  const url = new URL(request.url);

  // NUNCA intercetar nem fazer cache de navegação HTML, bundles JS/CSS, /version.json nem módulos Vite
  if (
    request.mode === 'navigate' ||
    url.pathname === '/' ||
    url.pathname === '/index.html' ||
    url.pathname === '/version.json' ||
    url.pathname === '/service-worker.js' ||
    url.pathname === '/sw.js' ||
    url.pathname.startsWith('/@') ||
    url.pathname.startsWith('/src/') ||
    url.pathname.includes('node_modules') ||
    url.pathname.endsWith('.html') ||
    url.pathname.endsWith('.js') ||
    url.pathname.endsWith('.mjs') ||
    url.pathname.endsWith('.css') ||
    url.search.includes('v=') ||
    url.search.includes('t=')
  ) {
    return;
  }

  // API de sincronização (/api/*) - Network-First com fallback offline
  if (url.pathname.startsWith('/api/')) {
    event.respondWith(handleNetworkFirstApi(request));
    return;
  }

  // Todos os restantes pedidos vão diretamente à rede sem cache de versões antigas
});
