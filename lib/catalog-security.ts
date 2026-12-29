import { lookup } from 'node:dns/promises'
import { isIP } from 'node:net'

export const SIBI_ALLOWED_HOSTS = new Set([
  'files.cloudapp.web.id',
  'static-sc.cloudapp.web.id',
  'static.buku.kemdikbud.go.id',
  'static.buku.kemendikdasmen.go.id',
  'buku.kemdikbud.go.id',
  'buku.kemendikdasmen.go.id',
])

export const BUDI_ALLOWED_HOSTS = new Set(['budi.kemendikdasmen.go.id'])
export const OPENSTAX_ALLOWED_HOSTS = new Set(['assets.openstax.org'])
export const WIKIMEDIA_ALLOWED_HOSTS = new Set(['upload.wikimedia.org', 'thumb.wikimedia.org'])

export function validateWikimediaAssetUrl(raw: string, kind: 'image' | 'pdf'): URL | null {
  if (!raw || raw.length > 1200 || /[\r\n\0]/.test(raw)) return null
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    return null
  }
  if (url.protocol !== 'https:' || url.username || url.password || url.port) return null
  if (!WIKIMEDIA_ALLOWED_HOSTS.has(url.hostname)) return null
  if (!url.pathname.startsWith('/wikipedia/commons/')) return null
  if (kind === 'pdf' && (url.hostname !== 'upload.wikimedia.org' || !/\.pdf$/i.test(url.pathname))) {
    return null
  }
  if (kind === 'image' && !/\.(png|jpe?g|webp|gif)$/i.test(url.pathname)) return null
  url.search = ''
  url.hash = ''
  return url
}

export function validateOpenStaxAssetUrl(raw: string, kind: 'image' | 'pdf'): URL | null {
  if (!raw || raw.length > 500 || /[\r\n\0]/.test(raw)) return null
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    return null
  }
  if (url.protocol !== 'https:' || url.username || url.password || url.port) return null
  if (!OPENSTAX_ALLOWED_HOSTS.has(url.hostname.toLowerCase())) return null
  if (!url.pathname.startsWith('/oscms-prodcms/media/')) return null
  if (kind === 'pdf' && !/\.pdf$/i.test(url.pathname)) return null
  if (kind === 'image' && !/\.(png|jpe?g|webp|gif|svg)$/i.test(url.pathname)) return null
  return url
}

export function validateBudiAssetUrl(raw: string, kind: 'image' | 'pdf'): URL | null {
  if (!raw || raw.length > 500 || /[\r\n\0]/.test(raw)) return null
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    return null
  }
  if (url.protocol !== 'https:') return null
  if (url.username || url.password) return null
  if (!BUDI_ALLOWED_HOSTS.has(url.hostname.toLowerCase())) return null
  if (url.pathname.includes('..')) return null
  if (kind === 'image') {
    if (!url.pathname.startsWith('/storage/image/')) return null
    if (!/\.(png|jpe?g|webp|gif)$/i.test(url.pathname)) return null
  } else {
    if (!url.pathname.startsWith('/storage/content/')) return null
    if (!/\.pdf$/i.test(url.pathname)) return null
  }
  return url
}

export function validateSibiUrl(raw: string, kind: 'pdf' | 'image'): URL | null {
  if (!raw || raw.length > 500 || /[\r\n\0]/.test(raw)) return null
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    return null
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null
  if (url.username || url.password) return null
  const host = url.hostname.toLowerCase()
  if (!SIBI_ALLOWED_HOSTS.has(host)) return null
  if (url.pathname.includes('..')) return null
  if (kind === 'pdf' && !/\.pdf$/i.test(url.pathname)) return null
  if (kind === 'image' && !/\.(png|jpe?g|webp|gif)$/i.test(url.pathname)) return null
  // Migrasi domain resmi Kemdikbud -> CDN aktif SIBI Kemendikdasmen agar seluruh 958 buku & sampul terbaca mulus.
  if (host === 'static.buku.kemdikbud.go.id' || host === 'static.buku.kemendikdasmen.go.id') {
    url.protocol = 'https:'
    url.hostname = 'static-sc.cloudapp.web.id'
  }
  return url
}

function isPrivateIpv4(ip: string): boolean {
  const parts = ip.split('.').map(Number)
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return true
  }
  const [a, b] = parts
  if (a === 0 || a === 10 || a === 127) return true
  if (a === 100 && b >= 64 && b <= 127) return true // CGNAT
  if (a === 169 && b === 254) return true // link-local / cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true
  if (a === 192 && b === 168) return true
  if (a === 192 && b === 0) return true
  if (a === 198 && (b === 18 || b === 19)) return true
  if (a >= 224) return true // multicast / reserved
  return false
}

export function isPrivateIp(ip: string): boolean {
  const clean = ip.trim().toLowerCase()
  const v = isIP(clean)
  if (v === 4) return isPrivateIpv4(clean)
  if (v === 6) {
    if (clean === '::' || clean === '::1') return true
    if (clean.startsWith('fc') || clean.startsWith('fd')) return true // ULA
    if (clean.startsWith('fe8') || clean.startsWith('fe9') || clean.startsWith('fea') || clean.startsWith('feb')) {
      return true // link-local
    }
    if (clean.startsWith('::ffff:')) {
      return isPrivateIpv4(clean.slice(7))
    }
    return false
  }
  return true
}

export async function isSafePublicUrl(
  raw: string,
  allowedHosts?: Set<string>,
): Promise<URL | null> {
  if (!raw || raw.length > 1200 || /[\r\n\0]/.test(raw)) return null
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    return null
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null
  if (url.username || url.password) return null
  if (url.port && url.port !== '80' && url.port !== '443') return null

  const host = url.hostname.toLowerCase()
  if (!host || host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) {
    return null
  }
  if (allowedHosts && !allowedHosts.has(host)) return null

  if (isIP(host)) {
    return isPrivateIp(host) ? null : url
  }

  try {
    const records = await lookup(host, { all: true })
    if (!records.length) return null
    if (records.some((r) => isPrivateIp(r.address))) return null
    return url
  } catch {
    return null
  }
}

export async function fetchSafePublic(
  rawUrl: string,
  opts: {
    timeoutMs?: number
    maxRedirects?: number
    headers?: Record<string, string>
    allowedHosts?: Set<string>
  } = {},
): Promise<Response | null> {
  const timeoutMs = opts.timeoutMs ?? 25000
  const maxRedirects = opts.maxRedirects ?? 5
  const deadline = Date.now() + timeoutMs
  let current = rawUrl

  for (let hop = 0; hop <= maxRedirects; hop++) {
    const safeUrl = await isSafePublicUrl(current, opts.allowedHosts)
    if (!safeUrl) return null
    const remaining = Math.max(1500, deadline - Date.now())
    const res = await fetch(safeUrl.toString(), {
      redirect: 'manual',
      signal: AbortSignal.timeout(remaining),
      headers: opts.headers ?? { 'User-Agent': 'LembaraReader/1.0' },
    })

    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers.get('location')
      if (!loc) return null
      try {
        current = new URL(loc, safeUrl).toString()
      } catch {
        return null
      }
      continue
    }
    return res
  }

  return null
}
