// Guarda o app no aparelho: abre na hora, mesmo com internet ruim. Dados do banco não passam por aqui.
const CACHE = 'mf-app-v1'

self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()))

self.addEventListener('fetch', (e) => {
  const req = e.request
  const url = new URL(req.url)
  if (req.method !== 'GET' || url.origin !== self.location.origin) return
  // Arquivos com hash no nome nunca mudam: usa o guardado.
  if (url.pathname.includes('/assets/')) {
    e.respondWith(caches.open(CACHE).then(async (c) => (await c.match(req)) || fetch(req).then((res) => { if (res.ok) c.put(req, res.clone()); return res })))
    return
  }
  // Página e ícones: mostra o guardado na hora e busca a versão nova para a próxima abertura.
  e.respondWith(caches.open(CACHE).then(async (c) => {
    const hit = await c.match(req, { ignoreSearch: true })
    const fresh = fetch(req).then((res) => { if (res.ok) c.put(req, res.clone()); return res }).catch(() => hit)
    if (hit) { e.waitUntil(fresh); return hit }
    return fresh
  }))
})
