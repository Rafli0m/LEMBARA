import { NextResponse } from 'next/server'
import {
  BUDI_ALLOWED_HOSTS,
  OPENSTAX_ALLOWED_HOSTS,
  WIKIMEDIA_ALLOWED_HOSTS,
  fetchSafePublic,
  SIBI_ALLOWED_HOSTS,
  validateBudiAssetUrl,
  validateOpenStaxAssetUrl,
  validateWikimediaAssetUrl,
  validateSibiUrl,
} from '@/lib/catalog-security'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const MAX_COVER_BYTES = 5 * 1024 * 1024

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url)
  const source = searchParams.get('source') || 'archive'
  const id = (searchParams.get('id') ?? '').trim()

  let targetUrl = ''
  let allowedHosts: Set<string> | undefined

  if (source === 'archive') {
    if (!/^[a-zA-Z0-9._-]{2,120}$/.test(id) || id.includes('..')) {
      return new NextResponse(null, { status: 400 })
    }
    targetUrl = `https://archive.org/services/img/${encodeURIComponent(id)}`
  } else if (source === 'sibi') {
    const valid = validateSibiUrl(id, 'image')
    if (!valid) return new NextResponse(null, { status: 400 })
    targetUrl = valid.toString()
    allowedHosts = SIBI_ALLOWED_HOSTS
  } else if (source === 'budi') {
    const valid = validateBudiAssetUrl(id, 'image')
    if (!valid) return new NextResponse(null, { status: 400 })
    targetUrl = valid.toString()
    allowedHosts = BUDI_ALLOWED_HOSTS
  } else if (source === 'openstax') {
    const valid = validateOpenStaxAssetUrl(id, 'image')
    if (!valid) return new NextResponse(null, { status: 400 })
    targetUrl = valid.toString()
    allowedHosts = OPENSTAX_ALLOWED_HOSTS
  } else if (source === 'wikimedia') {
    const valid = validateWikimediaAssetUrl(id, 'image')
    if (!valid) return new NextResponse(null, { status: 400 })
    targetUrl = valid.toString()
    allowedHosts = WIKIMEDIA_ALLOWED_HOSTS
  } else {
    return new NextResponse(null, { status: 400 })
  }

  try {
    const res = allowedHosts
      ? await fetchSafePublic(targetUrl, {
          timeoutMs: 10000,
          allowedHosts,
          headers: { 'User-Agent': 'LembaraReader/1.0' },
        })
      : await fetch(targetUrl, {
          signal: AbortSignal.timeout(10000),
          headers: { 'User-Agent': 'LembaraReader/1.0' },
        })
    if (!res || !res.ok) return new NextResponse(null, { status: 404 })
    const ct = res.headers.get('content-type') || 'image/jpeg'
    if (!ct.startsWith('image/')) return new NextResponse(null, { status: 404 })
    const ab = await res.arrayBuffer()
    if (ab.byteLength < 250 || ab.byteLength > MAX_COVER_BYTES) {
      return new NextResponse(null, { status: 404 })
    }
    return new NextResponse(ab, {
      status: 200,
      headers: {
        'Content-Type': ct,
        'Cache-Control': 'public, max-age=604800, s-maxage=604800',
        'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; img-src data:; sandbox",
        'X-Content-Type-Options': 'nosniff',
      },
    })
  } catch {
    return new NextResponse(null, { status: 504 })
  }
}
