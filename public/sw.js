/* buuur service worker — bewust minimaal: Web Push, klik-afhandeling en een
   offline-scherm. Géén asset-caching, zodat een nieuwe deploy nooit oude bundles
   blijft serveren: het enige dat we bewaren is /offline.html. */

const OFFLINE_CACHE = 'buuur-offline-v1'
const OFFLINE_URL = '/offline.html'

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    try {
      const cache = await caches.open(OFFLINE_CACHE)
      await cache.add(new Request(OFFLINE_URL, { cache: 'reload' }))
    } catch { /* zonder offline-scherm werkt de rest gewoon */ }
    await self.skipWaiting()
  })())
})

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys()
    await Promise.all(keys.filter((k) => k.startsWith('buuur-offline-') && k !== OFFLINE_CACHE).map((k) => caches.delete(k)))
    await self.clients.claim()
  })())
})

// Alleen paginanavigatie: lukt het netwerk niet, dan het offline-scherm in
// plaats van de foutpagina van de browser. Al het andere gaat ongemoeid door.
self.addEventListener('fetch', (event) => {
  if (event.request.mode !== 'navigate') return
  event.respondWith((async () => {
    try {
      return await fetch(event.request)
    } catch (err) {
      const cached = await caches.match(OFFLINE_URL)
      if (cached) return cached
      throw err
    }
  })())
})

self.addEventListener('push', (event) => {
  let data = {}
  try { data = event.data ? event.data.json() : {} } catch { data = { body: event.data?.text() } }
  const title = data.title || 'Nieuw bericht'
  const options = {
    body: data.body || '',
    icon: '/icon-192.png',
    badge: '/icon-192.png',
    tag: data.tag || 'buuur-chat',
    renotify: true,
    data: { url: data.url || '/' },
  }
  event.waitUntil((async () => {
    await self.registration.showNotification(title, options)
    // App icon badge while the app is closed: the push carries the number of
    // unread chat messages. Open, the app keeps the badge up to date itself.
    try {
      const n = Number(data.badge)
      if (Number.isFinite(n) && 'setAppBadge' in self.navigator) {
        if (n > 0) await self.navigator.setAppBadge(n)
        else await self.navigator.clearAppBadge?.()
      }
    } catch { /* no badge on this device */ }
  })())
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const url = event.notification.data?.url || '/'
  event.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
    // Hergebruik een open tab van dezelfde origin als die er is.
    const target = new URL(url, self.location.origin)
    for (const c of all) {
      try {
        if (new URL(c.url).origin === target.origin) {
          await c.focus()
          if ('navigate' in c) await c.navigate(target.href)
          return
        }
      } catch { /* volgende */ }
    }
    await self.clients.openWindow(target.href)
  })())
})
