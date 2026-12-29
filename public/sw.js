const CACHE = 'lembara-local-shell-v2'
const PRECACHE = [
  '/avatar.webp',
  '/baca.webp',
  '/ruang-baca.webp',
  '/jilid.webp',
  '/punggung.webp',
  '/gerbang-lembara.webp',
  '/grain.svg',
  '/garden.svg',
  '/serat-kayu.svg',
  '/icon.svg',
  '/icon-192.png',
  '/icon-512.png',
  '/icon-maskable-512.png',
  '/apple-touch-icon.png',
  '/manifest.webmanifest',
  '/fonts/dm-sans.woff2',
  '/fonts/playfair-display.woff2',
  '/pdfjs/build/pdf.min.mjs',
  '/pdfjs/build/pdf.worker.min.mjs',
]

function isCacheableAsset(pathname) {
  return (
    pathname.startsWith('/_next/static/') ||
    pathname.startsWith('/pdfjs/') ||
    PRECACHE.includes(pathname)
  )
}

function shellResponse(res) {
  return res.ok && !res.redirected && res.headers.get('Content-Type')?.startsWith('text/html')
}

const match = (cache, url) => cache.match(url, { ignoreVary: true })

async function cacheAsset(cache, url) {
  const cached = await match(cache, url)
  if (cached) return
  const response = await fetch(url, { credentials: 'omit', redirect: 'error' })
  if (!response.ok || response.headers.get('Content-Type')?.includes('text/html')) {
    throw new Error('Aset Lembara tidak tersedia')
  }
  await cache.put(url, response)
}

async function prepareShell(extra = []) {
  const cache = await caches.open(CACHE)
  const cached = await match(cache, '/')
  const previous = cached && (await cached.text())
  const needsUpdate = !previous || extra.some((url) => !previous.includes(url))
  const response = needsUpdate
    ? await fetch('/', { credentials: 'omit', cache: 'no-store', redirect: 'error' })
    : cached
  if (!shellResponse(response)) throw new Error('Halaman awal tidak tersedia')
  const html = needsUpdate ? await response.clone().text() : previous
  const assets = new Set(PRECACHE)
  for (const [, path] of html.matchAll(/(?:src|href)="(\/(?:_next\/static\/|icon\.svg\?)[^"]+)"/g)) {
    const url = new URL(path.replaceAll('&amp;', '&'), self.location.origin)
    if (url.origin === self.location.origin && isCacheableAsset(url.pathname)) {
      assets.add(url.pathname + url.search)
    }
  }
  if (![...assets].some((url) => url.startsWith('/_next/static/') && url.includes('.js'))) {
    throw new Error('Berkas aplikasi belum siap')
  }
  await Promise.all(Array.from(assets, (url) => cacheAsset(cache, url)))
  if (needsUpdate) await cache.put('/', response)
}

self.addEventListener('install', (event) => {
  event.waitUntil(prepareShell().then(() => self.skipWaiting()))
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys.filter((k) => k.startsWith('lembara-local-shell-') && k !== CACHE).map((k) => caches.delete(k)),
        ),
      )
      .then(() => self.clients.claim()),
  )
})

self.addEventListener('message', (event) => {
  if (event.data?.type !== 'WARM_SHELL') return
  const urls = Array.isArray(event.data.urls) ? event.data.urls : []
  const reply = (ready) => event.ports[0]?.postMessage({ ready })
  event.waitUntil(prepareShell(urls).then(() => reply(true), () => reply(false)))
})

async function navigate(request) {
  let response
  try {
    response = await fetch(request, { signal: AbortSignal.timeout(4500) })
    if (response.status < 500) return response
  } catch {
    // Saat offline atau server tidak terjangkau, pakai shell lokal.
  }
  return (
    (await match(await caches.open(CACHE), '/')) ||
    response ||
    new Response('Buka Lembara sekali lagi saat terhubung untuk menyiapkan akses offline.', {
      status: 503,
      headers: { 'Content-Type': 'text/plain; charset=utf-8' },
    })
  )
}

self.addEventListener('fetch', (event) => {
  const { request } = event
  if (request.method !== 'GET') return
  const url = new URL(request.url)
  if (url.origin !== self.location.origin) return
  if (url.pathname.startsWith('/api/')) return
  if (request.mode === 'navigate' && url.pathname === '/') {
    event.respondWith(navigate(request))
    return
  }
  if (!isCacheableAsset(url.pathname)) return
  event.respondWith(
    caches.open(CACHE).then(async (cache) => {
      const cached = await match(cache, request)
      const immutable = cached?.headers.get('Cache-Control')?.includes('immutable')
      if (cached && (immutable || PRECACHE.includes(url.pathname) || url.pathname.startsWith('/pdfjs/'))) {
        return cached
      }
      const response = await fetch(request).catch(() => null)
      if (!response || response.status >= 500) return cached || response || Response.error()
      if (response.ok && !response.redirected && !response.headers.get('Content-Type')?.includes('text/html')) {
        await cache.put(request, response.clone()).catch(() => {})
      }
      return response
    }),
  )
})
