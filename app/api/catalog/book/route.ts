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
export const maxDuration = 60

const MAX_BYTES = 100 * 1024 * 1024 // 100 MB (mendukung PDF bergambar penuh BUDI & SIBI)

type ValidPdfStream = {
  stream: ReadableStream<Uint8Array>
  fileName: string
  contentLength?: string
}

async function openValidPdfStream(
  url: string,
  fallbackName: string,
  opts: {
    safePublic?: boolean
    allowedHosts?: Set<string>
    timeoutMs?: number
    headers?: Record<string, string>
  } = {},
): Promise<ValidPdfStream | null> {
  const res = opts.safePublic
    ? await fetchSafePublic(url, {
        timeoutMs: opts.timeoutMs ?? 45000,
        allowedHosts: opts.allowedHosts,
        headers: opts.headers ?? {
          'User-Agent': 'Mozilla/5.0 (compatible; LembaraReader/1.0)',
          Accept: 'application/pdf,*/*',
        },
      })
    : await fetch(url, {
        signal: AbortSignal.timeout(opts.timeoutMs ?? 45000),
        headers: opts.headers ?? { 'User-Agent': 'LembaraReader/1.0', Accept: 'application/pdf,*/*' },
      })

  if (!res || !res.ok || !res.body) return null
  const contentLengthHeader = res.headers.get('content-length')
  const len = Number(contentLengthHeader || '0')

  if (len > MAX_BYTES) {
    await res.body.cancel().catch(() => {})
    throw new Error('Ukuran berkas PDF melebihi batas 100 MB untuk penyimpanan browser.')
  }

  // Validasi header "%PDF-" dari potongan awal (~1 KB) lalu langsung streaming tanpa menahan file di RAM.
  const reader = res.body.getReader()
  const initialChunks: Uint8Array[] = []
  let got = 0
  while (got < 1024) {
    const { done, value } = await reader.read()
    if (done) break
    if (value?.byteLength) {
      initialChunks.push(value)
      got += value.byteLength
    }
  }

  if (got < 64) {
    await reader.cancel().catch(() => {})
    return null
  }

  const head = new Uint8Array(Math.min(1024, got))
  let offset = 0
  for (const chunk of initialChunks) {
    const take = Math.min(chunk.byteLength, head.byteLength - offset)
    head.set(chunk.subarray(0, take), offset)
    offset += take
    if (offset >= head.byteLength) break
  }

  const ascii = new TextDecoder('latin1').decode(head)
  if (!ascii.includes('%PDF-')) {
    await reader.cancel().catch(() => {})
    return null
  }

  const fileName = fallbackName.endsWith('.pdf') ? fallbackName : fallbackName + '.pdf'
  let streamedBytes = got

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of initialChunks) {
        controller.enqueue(chunk)
      }
    },
    async pull(controller) {
      try {
        const { done, value } = await reader.read()
        if (done) {
          controller.close()
          return
        }
        if (value?.byteLength) {
          streamedBytes += value.byteLength
          if (streamedBytes > MAX_BYTES) {
            await reader.cancel().catch(() => {})
            controller.error(new Error('Ukuran berkas PDF melebihi batas 100 MB.'))
            return
          }
          controller.enqueue(value)
        }
      } catch (err) {
        controller.error(err)
      }
    },
    cancel() {
      return reader.cancel().catch(() => {})
    },
  })

  return {
    stream,
    fileName,
    contentLength: len > 0 ? String(len) : undefined,
  }
}

async function resolveBudiPdfUrl(key: string): Promise<{ url: string; name: string } | null> {
  const match = key.match(/^(digital|komik)\/([a-z0-9-]{2,140})$/)
  if (!match) return null
  const [, kind, slug] = match
  const pageUrl = `https://budi.kemendikdasmen.go.id/bacabuku/${kind}/${slug}`
  const res = await fetchSafePublic(pageUrl, {
    timeoutMs: 12000,
    allowedHosts: BUDI_ALLOWED_HOSTS,
    headers: { 'User-Agent': 'LembaraReader/1.0' },
  })
  if (!res || !res.ok) return null
  const html = await res.text()
  const pdfMatch = html.match(/storage\/content\/[^"'\n<>]+\.pdf/i)
  if (!pdfMatch?.[0]) return null
  const rawUrl = 'https://budi.kemendikdasmen.go.id/' + encodeURI(pdfMatch[0].replace(/\\+/g, ''))
  const valid = validateBudiAssetUrl(rawUrl, 'pdf')
  if (!valid) return null
  return {
    url: valid.toString(),
    name: `${slug}.pdf`,
  }
}

type IaFileEntry = {
  name?: string
  size?: string | number
  private?: string | boolean
  format?: string
  source?: string
}

async function resolveInternetArchivePdfUrls(
  identifier: string,
): Promise<{ url: string; name: string }[]> {
  const metaRes = await fetch(
    `https://archive.org/metadata/${encodeURIComponent(identifier)}/files`,
    {
      signal: AbortSignal.timeout(12000),
      headers: { 'User-Agent': 'LembaraReader/1.0' },
    },
  )
  if (!metaRes.ok) return []
  const data = (await metaRes.json()) as { result?: IaFileEntry[] }
  const files = (data.result ?? []).filter((f) => {
    if (!f.name || f.private === true || f.private === 'true') return false
    if (/encrypted|lcp/i.test(f.name) || /encrypted/i.test(f.format ?? '')) return false
    if (!/\.pdf$/i.test(f.name) || /_bw\.pdf$/i.test(f.name)) return false
    const size = Number(f.size ?? 0)
    return size >= 80 * 1024 && size <= MAX_BYTES
  })

  // 100% PDF: prioritaskan PDF asli (source=original), lalu Text PDF / Image Container PDF.
  const scored = files
    .map((f) => {
      const isOriginal = f.source === 'original'
      const isTextPdf = /text pdf|image container pdf/i.test(f.format ?? '')
      const size = Number(f.size ?? 0)
      const priority = isOriginal ? 0 : isTextPdf ? 1 : 2
      return { f, priority, size }
    })
    .sort((a, b) => a.priority - b.priority || b.size - a.size)

  return scored.slice(0, 3).map(({ f }) => ({
    url: `https://archive.org/download/${encodeURIComponent(identifier)}/${encodeURIComponent(f.name!)}`,
    name: f.name!.replace(/[^a-zA-Z0-9._-]+/g, '-').slice(0, 80),
  }))
}

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url)
  const source = searchParams.get('source') ?? ''
  const key = (searchParams.get('key') ?? '').trim()

  const targets: { url: string; name: string }[] = []
  let useSafePublic = false
  let allowedHosts: Set<string> | undefined
  let fallbackExternalUrl: string | undefined

  if (source === 'budi') {
    if (!/^(digital|komik)\/[a-z0-9-]{2,140}$/.test(key)) {
      return NextResponse.json({ error: 'ID buku BUDI Badan Bahasa tidak valid.' }, { status: 400 })
    }
    fallbackExternalUrl = `https://budi.kemendikdasmen.go.id/baca/${key}`
    const resolved = await resolveBudiPdfUrl(key).catch(() => null)
    if (!resolved) {
      return NextResponse.json(
        {
          error: 'Berkas PDF buku BUDI ini belum tersedia untuk diunduh langsung.',
          externalUrl: fallbackExternalUrl,
        },
        { status: 404 },
      )
    }
    targets.push(resolved)
    useSafePublic = true
    allowedHosts = BUDI_ALLOWED_HOSTS
  } else if (source === 'sibi') {
    const valid = validateSibiUrl(key, 'pdf')
    if (!valid) {
      return NextResponse.json({ error: 'Tautan buku SIBI tidak valid.' }, { status: 400 })
    }
    const rawName = decodeURIComponent(valid.pathname.split('/').pop() || 'buku-sibi.pdf')
    const safeName = rawName.replace(/[^a-zA-Z0-9._-]+/g, '-').slice(0, 80)
    targets.push({ url: valid.toString(), name: safeName })
    useSafePublic = true
    allowedHosts = SIBI_ALLOWED_HOSTS
    fallbackExternalUrl = 'https://buku.kemendikdasmen.go.id'
  } else if (source === 'openstax') {
    const valid = validateOpenStaxAssetUrl(key, 'pdf')
    if (!valid) {
      return NextResponse.json({ error: 'Tautan buku OpenStax tidak valid.' }, { status: 400 })
    }
    const rawName = valid.pathname.split('/').pop() || 'openstax-book.pdf'
    const safeName = rawName.replace(/[^a-zA-Z0-9._-]+/g, '-').slice(0, 80)
    targets.push({ url: valid.toString(), name: safeName })
    useSafePublic = true
    allowedHosts = OPENSTAX_ALLOWED_HOSTS
    fallbackExternalUrl = 'https://openstax.org/subjects'
  } else if (source === 'wikimedia') {
    const valid = validateWikimediaAssetUrl(key, 'pdf')
    if (!valid) {
      return NextResponse.json({ error: 'Tautan PDF novel Wikimedia tidak valid.' }, { status: 400 })
    }
    const rawName = valid.pathname.split('/').pop() || 'novel-indonesia.pdf'
    const safeName = rawName.replace(/[^a-zA-Z0-9._-]+/g, '-').slice(0, 80)
    targets.push({ url: valid.toString(), name: safeName })
    useSafePublic = true
    allowedHosts = WIKIMEDIA_ALLOWED_HOSTS
    fallbackExternalUrl = 'https://commons.wikimedia.org/wiki/File:' + rawName
  } else if (source === 'archive') {
    if (!/^[a-zA-Z0-9._-]{2,120}$/.test(key) || key.includes('..')) {
      return NextResponse.json({ error: 'Identifier Internet Archive tidak valid.' }, { status: 400 })
    }
    fallbackExternalUrl = `https://archive.org/details/${encodeURIComponent(key)}`
    const resolved = await resolveInternetArchivePdfUrls(key).catch(() => [])
    if (!resolved.length) {
      return NextResponse.json(
        {
          error: 'Item ini tidak memiliki berkas PDF terbuka di bawah 100 MB.',
          externalUrl: fallbackExternalUrl,
        },
        { status: 404 },
      )
    }
    targets.push(...resolved)
  } else {
    return NextResponse.json({ error: 'Sumber katalog PDF tidak didukung.' }, { status: 400 })
  }

  try {
    let book: ValidPdfStream | null = null
    for (const t of targets) {
      book = await openValidPdfStream(t.url, t.name, {
        safePublic: useSafePublic,
        allowedHosts,
      }).catch((e) => {
        if (e instanceof Error && e.message.includes('100 MB')) throw e
        return null
      })
      if (book) break
    }

    if (!book) {
      return NextResponse.json(
        {
          error: 'Berkas PDF buku sedang tidak bisa diunduh. Kamu bisa membukanya di halaman resmi.',
          externalUrl: fallbackExternalUrl,
        },
        { status: 404 },
      )
    }

    const headers: Record<string, string> = {
      'Content-Type': 'application/pdf',
      'X-Lembara-Format': 'pdf',
      'Content-Disposition': `inline; filename="${book.fileName}"`,
      'Cache-Control': 'public, max-age=3600, s-maxage=86400',
    }
    if (book.contentLength) headers['Content-Length'] = book.contentLength

    return new Response(book.stream, {
      status: 200,
      headers,
    })
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Gagal mengambil berkas PDF dari katalog.'
    return NextResponse.json({ error: msg, externalUrl: fallbackExternalUrl }, { status: 502 })
  }
}
