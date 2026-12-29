import type { Detail, Section, Word } from './types'

export type ImportProgress = {
  stage: string
  percent: number
}

export type ParsedBook = {
  detail: Detail
  fileBlob: Blob
  fileName: string
  mime: string
  coverBlob: Blob | null
  sections: Section[]
}

const MAX_BYTES = 100 * 1024 * 1024 // 100 MB per berkas di browser

type PdfTextItem = {
  str?: string
  hasEOL?: boolean
  width?: number
  height?: number
  transform?: number[]
}

type PdfOutlineItem = {
  title?: string
  dest?: string | unknown[] | null
  items?: PdfOutlineItem[]
}

type PdfDoc = {
  numPages: number
  getMetadata: () => Promise<{ info?: Record<string, unknown> }>
  getOutline: () => Promise<PdfOutlineItem[] | null>
  getDestination: (dest: string) => Promise<unknown[] | null>
  getPageIndex: (ref: unknown) => Promise<number>
  getPage: (num: number) => Promise<{
    getViewport: (opts: { scale: number }) => { width: number; height: number; transform: number[] }
    getTextContent: () => Promise<{ items: PdfTextItem[] }>
    render: (opts: unknown) => { promise: Promise<void> }
    cleanup: () => void
  }>
}

type PdfTask = {
  promise: Promise<PdfDoc>
  destroy: () => Promise<void>
}

type PdfEngine = {
  GlobalWorkerOptions: { workerSrc: string }
  OPS: Record<string, number>
  getDocument: (opts: unknown) => PdfTask
}

let cachedPdfEngine: Promise<PdfEngine> | null = null

export async function loadPdfEngine(): Promise<PdfEngine> {
  if (!cachedPdfEngine) {
    cachedPdfEngine = (async () => {
      const src = '/pdfjs/build/pdf.min.mjs'
      const mod = (await import(/* webpackIgnore: true */ src)) as PdfEngine
      mod.GlobalWorkerOptions.workerSrc = '/pdfjs/build/pdf.worker.min.mjs'
      return mod
    })().catch((err) => {
      cachedPdfEngine = null
      throw err
    })
  }
  return cachedPdfEngine
}

function cleanFileTitle(name: string): string {
  return name
    .replace(/\.(pdf|epub)$/i, '')
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 200) || 'Buku Tanpa Judul'
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v))
}

async function parsePdf(
  file: File,
  onProgress: (p: ImportProgress) => void,
): Promise<ParsedBook> {
  onProgress({ stage: 'Membaca berkas PDF…', percent: 4 })
  const buffer = await file.arrayBuffer()
  const bytes = new Uint8Array(buffer)
  const header = new TextDecoder('latin1').decode(bytes.subarray(0, 1024))
  if (!header.includes('%PDF-')) {
    throw new Error('Berkas ini bukan PDF yang valid.')
  }

  const lib = await loadPdfEngine()
  const task = lib.getDocument({
    data: bytes.slice(),
    isEvalSupported: false,
    cMapUrl: '/pdfjs/cmaps/',
    cMapPacked: true,
    standardFontDataUrl: '/pdfjs/standard_fonts/',
    wasmUrl: '/pdfjs/wasm/',
  })

  try {
    const doc = await task.promise
    const total = doc.numPages
    if (!total || total < 1) throw new Error('PDF tidak memiliki halaman.')

    const meta = await doc.getMetadata().catch(() => ({ info: undefined }))
    const info = meta.info ?? {}
    const metaTitle = typeof info.Title === 'string' ? info.Title.trim() : ''
    const metaAuthor = typeof info.Author === 'string' ? info.Author.trim() : ''

    // Render halaman pertama menjadi sampul WebP ringan.
    onProgress({ stage: 'Membuat sampul…', percent: 8 })
    let coverBlob: Blob | null = null
    try {
      const firstPage = await doc.getPage(1)
      const baseVp = firstPage.getViewport({ scale: 1 })
      const scale = Math.min(1.6, 520 / Math.max(1, baseVp.width))
      const vp = firstPage.getViewport({ scale })
      const canvas = document.createElement('canvas')
      canvas.width = Math.max(1, Math.round(vp.width))
      canvas.height = Math.max(1, Math.round(vp.height))
      const ctx = canvas.getContext('2d')
      if (ctx) {
        ctx.fillStyle = '#ffffff'
        ctx.fillRect(0, 0, canvas.width, canvas.height)
        await firstPage.render({ canvas, canvasContext: ctx, viewport: vp }).promise
        coverBlob = await new Promise<Blob | null>((resolve) =>
          canvas.toBlob((b) => resolve(b), 'image/webp', 0.85),
        )
        if (!coverBlob) {
          coverBlob = await new Promise<Blob | null>((resolve) =>
            canvas.toBlob((b) => resolve(b), 'image/png'),
          )
        }
      }
      firstPage.cleanup()
      canvas.width = 0
      canvas.height = 0
    } catch {
      coverBlob = null
    }

    // Ambil daftar isi PDF bila tersedia.
    const toc: { num: number; label: string }[] = []
    try {
      const outline = await doc.getOutline()
      const walk = async (items: PdfOutlineItem[], depth = 0) => {
        for (const item of items) {
          if (toc.length >= 250) return
          const label = (item.title ?? '').replace(/\s+/g, ' ').trim()
          if (label && item.dest) {
            try {
              const dest = typeof item.dest === 'string' ? await doc.getDestination(item.dest) : item.dest
              if (Array.isArray(dest) && dest[0]) {
                const idx = await doc.getPageIndex(dest[0])
                if (idx >= 0 && idx < total) {
                  toc.push({ num: idx + 1, label: (depth ? '· '.repeat(Math.min(depth, 2)) : '') + label })
                }
              }
            } catch {
              // Abaikan tujuan outline yang rusak.
            }
          }
          if (item.items?.length) await walk(item.items, depth + 1)
        }
      }
      if (outline?.length) await walk(outline)
    } catch {
      // Abaikan kegagalan outline PDF.
    }

    const sections: Section[] = []
    const lengths: number[] = []
    let hasText = false

    for (let num = 1; num <= total; num++) {
      const page = await doc.getPage(num)
      const vp = page.getViewport({ scale: 1 })
      const width = Math.max(1, Math.round(vp.width))
      const height = Math.max(1, Math.round(vp.height))
      const textContent = await page.getTextContent().catch(() => ({ items: [] as PdfTextItem[] }))
      const tx = vp.transform
      const words: Word[] = []
      const parts: string[] = []

      for (const item of textContent.items) {
        const raw = item.str ?? ''
        const trimmed = raw.trim()
        if (trimmed) {
          parts.push(raw)
          if (item.hasEOL) parts.push('\n')
          else if (!raw.endsWith(' ')) parts.push(' ')

          if (item.transform && item.transform.length >= 6 && words.length < 1800) {
            const [, , , , ix, iy] = item.transform
            const px = tx[0] * ix + tx[2] * iy + tx[4]
            const py = tx[1] * ix + tx[3] * iy + tx[5]
            const fontH =
              Math.hypot(item.transform[2], item.transform[3]) ||
              Math.hypot(item.transform[0], item.transform[1]) ||
              item.height ||
              12
            const wNorm = clamp01((item.width ?? fontH * trimmed.length * 0.5) / vp.width)
            const hNorm = clamp01(fontH / vp.height)
            const xNorm = clamp01(px / vp.width)
            const yNorm = clamp01((py - fontH) / vp.height)
            if (wNorm > 0 && hNorm > 0) {
              words.push([
                Number(xNorm.toFixed(4)),
                Number(yNorm.toFixed(4)),
                Number(wNorm.toFixed(4)),
                Number(hNorm.toFixed(4)),
                trimmed,
              ])
            }
          }
        } else if (item.hasEOL) {
          parts.push('\n')
        }
      }

      const body = parts
        .join('')
        .replace(/[ \t]+\n/g, '\n')
        .replace(/\n{3,}/g, '\n\n')
        .trim()
      if (body.length > 0) hasText = true

      sections.push({
        num,
        body,
        label: 'Halaman ' + num,
        width,
        height,
        words,
      })
      lengths.push(Array.from(body).length)
      page.cleanup()

      if (num === total || num % 5 === 0) {
        onProgress({
          stage: `Menyiapkan halaman ${num}/${total}…`,
          percent: Math.min(96, 10 + Math.round((num / total) * 85)),
        })
        await new Promise((r) => setTimeout(r, 0))
      }
    }

    const finalToc = toc.length
      ? toc
      : Array.from({ length: Math.min(total, 200) }, (_, i) => ({
          num: i + 1,
          label: 'Halaman ' + (i + 1),
        }))

    const id = crypto.randomUUID()
    const detail: Detail = {
      id,
      title: metaTitle || cleanFileTitle(file.name),
      author: metaAuthor,
      format: 'pdf',
      total,
      cover: Boolean(coverBlob),
      fileName: file.name,
      bytes: file.size,
      hasText,
      position: null,
      percent: 0,
      addedAt: Date.now(),
      updated: null,
      version: 1,
      toc: finalToc,
      lengths,
    }

    return {
      detail,
      fileBlob: new Blob([buffer], { type: 'application/pdf' }),
      fileName: file.name,
      mime: 'application/pdf',
      coverBlob,
      sections,
    }
  } catch (err) {
    if (err instanceof Error && /password/i.test(err.message)) {
      throw new Error('PDF yang dilindungi kata sandi/DRM belum didukung.')
    }
    throw err
  } finally {
    await task.destroy().catch(() => {})
  }
}

// --- Pembaca ZIP & EPUB murni browser tanpa dependensi eksternal ---

type ZipEntry = {
  name: string
  method: number
  compSize: number
  uncompSize: number
  localOffset: number
}

function parseZipDirectory(bytes: Uint8Array): Map<string, ZipEntry> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  let eocd = -1
  const minOffset = Math.max(0, bytes.length - 65557)
  for (let i = bytes.length - 22; i >= minOffset; i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocd = i
      break
    }
  }
  if (eocd < 0) throw new Error('Berkas EPUB rusak atau bukan arsip ZIP yang valid.')

  const entryCount = view.getUint16(eocd + 10, true)
  const cdOffset = view.getUint32(eocd + 16, true)
  if (entryCount > 6000 || cdOffset >= bytes.length) {
    throw new Error('Struktur berkas EPUB tidak valid atau terlalu kompleks.')
  }

  const decoder = new TextDecoder('utf-8')
  const map = new Map<string, ZipEntry>()
  let pos = cdOffset

  for (let i = 0; i < entryCount && pos + 46 <= bytes.length; i++) {
    if (view.getUint32(pos, true) !== 0x02014b50) break
    const method = view.getUint16(pos + 10, true)
    const compSize = view.getUint32(pos + 20, true)
    const uncompSize = view.getUint32(pos + 24, true)
    const nameLen = view.getUint16(pos + 28, true)
    const extraLen = view.getUint16(pos + 30, true)
    const commentLen = view.getUint16(pos + 32, true)
    const localOffset = view.getUint32(pos + 42, true)
    const rawName = decoder.decode(bytes.subarray(pos + 46, pos + 46 + nameLen))
    const normalized = rawName.replaceAll('\\', '/').replace(/^\/+/, '')
    map.set(normalized, { name: normalized, method, compSize, uncompSize, localOffset })
    pos += 46 + nameLen + extraLen + commentLen
  }
  return map
}

async function readZipEntry(bytes: Uint8Array, entry: ZipEntry): Promise<Uint8Array> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const off = entry.localOffset
  if (off + 30 > bytes.length || view.getUint32(off, true) !== 0x04034b50) {
    throw new Error('Entri arsip EPUB rusak: ' + entry.name)
  }
  const nameLen = view.getUint16(off + 26, true)
  const extraLen = view.getUint16(off + 28, true)
  const start = off + 30 + nameLen + extraLen
  const end = start + entry.compSize
  if (end > bytes.length) throw new Error('Ukuran entri EPUB tidak valid: ' + entry.name)
  const slice = bytes.subarray(start, end)
  if (entry.method === 0) return slice.slice()
  if (entry.method === 8) {
    if (typeof DecompressionStream === 'undefined') {
      throw new Error('Browser ini belum mendukung dekompresi EPUB (DecompressionStream).')
    }
    const stream = new Blob([slice.slice()]).stream().pipeThrough(new DecompressionStream('deflate-raw'))
    const ab = await new Response(stream).arrayBuffer()
    return new Uint8Array(ab)
  }
  throw new Error('Metode kompresi EPUB tidak didukung (' + entry.method + ').')
}

function resolveZipPath(baseDir: string, href: string): string {
  const clean = href.split('#')[0].split('?')[0]
  try {
    const u = new URL(clean, 'https://epub.local/' + (baseDir ? baseDir + '/' : ''))
    return u.pathname.replace(/^\/+/, '')
  } catch {
    return (baseDir ? baseDir + '/' : '') + clean
  }
}

function findEntry(entries: Map<string, ZipEntry>, target: string): ZipEntry | undefined {
  const direct = entries.get(target)
  if (direct) return direct
  try {
    const decoded = decodeURIComponent(target)
    if (entries.has(decoded)) return entries.get(decoded)
  } catch {
    // Abaikan decode error.
  }
  const lower = target.toLowerCase()
  for (const [key, val] of entries) {
    if (key.toLowerCase() === lower) return val
  }
  return undefined
}

function parseXml(text: string): Document {
  const parser = new DOMParser()
  const xml = parser.parseFromString(text, 'application/xml')
  if (xml.getElementsByTagName('parsererror').length > 0) {
    return parser.parseFromString(text, 'text/html')
  }
  return xml
}

function extractReadableText(xhtml: string): { text: string; heading: string } {
  // Bersihkan blok <style> dan <script> (termasuk pembungkus CDATA pada EPUB Wikisource) sebelum parsing DOM.
  const sanitized = xhtml
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, '')
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '')
  const parser = new DOMParser()
  let doc = parser.parseFromString(sanitized, 'application/xhtml+xml')
  if (doc.getElementsByTagName('parsererror').length > 0 || !doc.body) {
    doc = parser.parseFromString(sanitized, 'text/html')
  }
  const root = doc.body ?? doc.documentElement
  if (!root) return { text: '', heading: '' }

  for (const el of Array.from(
    root.querySelectorAll(
      'script, style, noscript, iframe, object, embed, svg, .noprint, .ws-noexport, .mw-editsection',
    ),
  )) {
    el.remove()
  }

  const hEl = root.querySelector('h1, h2, h3')
  const heading = (hEl?.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 120)

  const blockTags = new Set([
    'P', 'DIV', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6',
    'LI', 'BLOCKQUOTE', 'PRE', 'SECTION', 'ARTICLE', 'TR', 'DT', 'DD', 'FIGCAPTION',
  ])

  const chunks: string[] = []
  const walk = (node: Node) => {
    if (node.nodeType === Node.TEXT_NODE) {
      const val = (node.textContent ?? '').replace(/\s+/g, ' ')
      if (val) chunks.push(val)
      return
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return
    const el = node as Element
    const tag = el.tagName.toUpperCase()
    if (tag === 'BR') {
      chunks.push('\n')
      return
    }
    const isBlock = blockTags.has(tag)
    if (isBlock) chunks.push('\n\n')
    for (const child of Array.from(el.childNodes)) walk(child)
    if (isBlock) chunks.push('\n\n')
  }
  walk(root)

  const text = chunks
    .join('')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n[ \t]+/g, '\n')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim()

  return { text, heading }
}

async function parseEpub(
  file: File,
  onProgress: (p: ImportProgress) => void,
): Promise<ParsedBook> {
  onProgress({ stage: 'Membuka arsip EPUB…', percent: 5 })
  const buffer = await file.arrayBuffer()
  const bytes = new Uint8Array(buffer)
  const entries = parseZipDirectory(bytes)

  if (findEntry(entries, 'META-INF/encryption.xml')) {
    const encBytes = await readZipEntry(bytes, findEntry(entries, 'META-INF/encryption.xml')!)
    const encText = new TextDecoder('utf-8').decode(encBytes)
    if (!encText.includes('http://www.idpf.org/2008/embedding') && encText.includes('EncryptedData')) {
      throw new Error('EPUB ber-DRM/terenkripsi tidak dapat dibaca.')
    }
  }

  const containerEntry = findEntry(entries, 'META-INF/container.xml')
  if (!containerEntry) throw new Error('Berkas META-INF/container.xml tidak ditemukan di EPUB.')
  const containerXml = parseXml(new TextDecoder('utf-8').decode(await readZipEntry(bytes, containerEntry)))
  const rootfile =
    containerXml.getElementsByTagNameNS('*', 'rootfile')[0] ?? containerXml.querySelector('rootfile')
  const opfPath = rootfile?.getAttribute('full-path')?.replace(/^\/+/, '')
  if (!opfPath) throw new Error('Dokumen paket OPF tidak ditemukan di EPUB.')

  const opfEntry = findEntry(entries, opfPath)
  if (!opfEntry) throw new Error('Berkas OPF EPUB tidak ditemukan: ' + opfPath)
  const opfDir = opfPath.includes('/') ? opfPath.slice(0, opfPath.lastIndexOf('/')) : ''
  const opfXml = parseXml(new TextDecoder('utf-8').decode(await readZipEntry(bytes, opfEntry)))

  const titleEl = opfXml.getElementsByTagNameNS('*', 'title')[0] ?? opfXml.querySelector('title')
  const creatorEl = opfXml.getElementsByTagNameNS('*', 'creator')[0] ?? opfXml.querySelector('creator')
  const title = (titleEl?.textContent ?? '').replace(/\s+/g, ' ').trim() || cleanFileTitle(file.name)
  const author = (creatorEl?.textContent ?? '').replace(/\s+/g, ' ').trim()

  type ManifestItem = { id: string; href: string; fullPath: string; mediaType: string; properties: string }
  const manifest = new Map<string, ManifestItem>()
  const itemEls = Array.from(opfXml.getElementsByTagNameNS('*', 'item'))
  for (const el of itemEls) {
    const id = el.getAttribute('id') ?? ''
    const href = el.getAttribute('href') ?? ''
    if (!id || !href) continue
    manifest.set(id, {
      id,
      href,
      fullPath: resolveZipPath(opfDir, href),
      mediaType: el.getAttribute('media-type') ?? '',
      properties: el.getAttribute('properties') ?? '',
    })
  }

  // Cari sampul EPUB.
  onProgress({ stage: 'Memuat sampul dan daftar isi…', percent: 12 })
  let coverItem: ManifestItem | undefined
  for (const item of manifest.values()) {
    if (item.properties.split(/\s+/).includes('cover-image')) {
      coverItem = item
      break
    }
  }
  if (!coverItem) {
    const metas = Array.from(opfXml.getElementsByTagNameNS('*', 'meta'))
    const coverMeta = metas.find((m) => m.getAttribute('name') === 'cover')
    const coverId = coverMeta?.getAttribute('content')
    if (coverId && manifest.has(coverId)) coverItem = manifest.get(coverId)
  }
  if (!coverItem) {
    for (const item of manifest.values()) {
      if (item.mediaType.startsWith('image/') && /cover/i.test(item.id + ' ' + item.href)) {
        coverItem = item
        break
      }
    }
  }

  let coverBlob: Blob | null = null
  if (coverItem) {
    const entry = findEntry(entries, coverItem.fullPath)
    if (entry) {
      const imgBytes = await readZipEntry(bytes, entry).catch(() => null)
      if (imgBytes?.length) {
        const copy = new Uint8Array(imgBytes.byteLength)
        copy.set(imgBytes)
        coverBlob = new Blob([copy], { type: coverItem.mediaType || 'image/jpeg' })
      }
    }
  }

  // Peta judul bab dari NAV (EPUB 3) atau NCX (EPUB 2).
  const tocByPath = new Map<string, string>()
  const navItem = Array.from(manifest.values()).find((m) => m.properties.split(/\s+/).includes('nav'))
  if (navItem) {
    const navEntry = findEntry(entries, navItem.fullPath)
    if (navEntry) {
      try {
        const navDir = navItem.fullPath.includes('/')
          ? navItem.fullPath.slice(0, navItem.fullPath.lastIndexOf('/'))
          : ''
        const navDoc = parseXml(new TextDecoder('utf-8').decode(await readZipEntry(bytes, navEntry)))
        const navs = Array.from(navDoc.getElementsByTagNameNS('*', 'nav'))
        const tocNav =
          navs.find((n) => (n.getAttribute('epub:type') ?? n.getAttribute('type') ?? '').includes('toc')) ??
          navs[0]
        if (tocNav) {
          for (const a of Array.from(tocNav.getElementsByTagNameNS('*', 'a'))) {
            const href = a.getAttribute('href')
            const label = (a.textContent ?? '').replace(/\s+/g, ' ').trim()
            if (href && label) {
              const target = resolveZipPath(navDir, href)
              if (!tocByPath.has(target)) tocByPath.set(target, label)
            }
          }
        }
      } catch {
        // Abaikan kegagalan parsing nav.
      }
    }
  }

  if (!tocByPath.size) {
    const spineEl = opfXml.getElementsByTagNameNS('*', 'spine')[0]
    const ncxId = spineEl?.getAttribute('toc')
    const ncxItem =
      (ncxId ? manifest.get(ncxId) : undefined) ??
      Array.from(manifest.values()).find((m) => m.mediaType === 'application/x-dtbncx+xml')
    if (ncxItem) {
      const ncxEntry = findEntry(entries, ncxItem.fullPath)
      if (ncxEntry) {
        try {
          const ncxDir = ncxItem.fullPath.includes('/')
            ? ncxItem.fullPath.slice(0, ncxItem.fullPath.lastIndexOf('/'))
            : ''
          const ncxDoc = parseXml(new TextDecoder('utf-8').decode(await readZipEntry(bytes, ncxEntry)))
          for (const point of Array.from(ncxDoc.getElementsByTagNameNS('*', 'navPoint'))) {
            const textEl = point.getElementsByTagNameNS('*', 'text')[0]
            const contentEl = point.getElementsByTagNameNS('*', 'content')[0]
            const label = (textEl?.textContent ?? '').replace(/\s+/g, ' ').trim()
            const src = contentEl?.getAttribute('src')
            if (src && label) {
              const target = resolveZipPath(ncxDir, src)
              if (!tocByPath.has(target)) tocByPath.set(target, label)
            }
          }
        } catch {
          // Abaikan kegagalan parsing NCX.
        }
      }
    }
  }

  const spineRefs = Array.from(opfXml.getElementsByTagNameNS('*', 'itemref'))
    .map((el) => el.getAttribute('idref'))
    .filter((id): id is string => Boolean(id))

  if (!spineRefs.length) throw new Error('Daftar urutan bab (spine) EPUB kosong.')

  const decoder = new TextDecoder('utf-8')
  const sections: Section[] = []
  const lengths: number[] = []
  const toc: { num: number; label: string }[] = []

  for (let i = 0; i < spineRefs.length; i++) {
    const item = manifest.get(spineRefs[i])
    if (!item) continue
    // Lewati halaman navigasi TOC, halaman judul tipis, dan halaman kredit teknis ekspor Wikisource jika buku punya banyak bab,
    // agar pembaca langsung masuk ke isi cerita/bab utama tanpa mengira buku hanya berisi daftar bab.
    const props = item.properties.split(/\s+/)
    if (
      spineRefs.length >= 4 &&
      (props.includes('nav') || /(^|\/)(nav|about|title)\.xhtml$/i.test(item.fullPath))
    ) {
      continue
    }
    const entry = findEntry(entries, item.fullPath)
    if (!entry) continue
    const rawText = decoder.decode(await readZipEntry(bytes, entry))
    if (spineRefs.length >= 4 && /MediaWiki:Wsexport_about/i.test(rawText)) continue
    const { text, heading } = extractReadableText(rawText)
    if (!text) continue
    // Lewati halaman indeks daftar isi murni di awal EPUB (mis. c0_*.xhtml Wikisource) karena Lembara sudah punya panel Daftar Isi sendiri.
    if (
      spineRefs.length >= 4 &&
      sections.length === 0 &&
      text.length < 2400 &&
      (/(^|\/)c0_/.test(item.fullPath) ||
        /^(daftar isi|contents|table of contents|bab\s*\(tidak ada)/im.test(text) ||
        /diekspor dari wikisource/i.test(text))
    ) {
      continue
    }

    const num = sections.length + 1
    const label = tocByPath.get(item.fullPath) || heading || 'Bab ' + num
    sections.push({
      num,
      body: text,
      label,
      width: 0,
      height: 0,
      words: [],
    })
    lengths.push(Array.from(text).length)
    toc.push({ num, label })

    if (i === spineRefs.length - 1 || i % 4 === 0) {
      onProgress({
        stage: `Mengurai bab ${num}…`,
        percent: Math.min(96, 15 + Math.round(((i + 1) / spineRefs.length) * 80)),
      })
      await new Promise((r) => setTimeout(r, 0))
    }
  }

  if (!sections.length) {
    throw new Error('EPUB ini tidak memiliki teks yang bisa dibaca (mungkin hanya gambar atau ber-DRM).')
  }

  const id = crypto.randomUUID()
  const detail: Detail = {
    id,
    title,
    author,
    format: 'epub',
    total: sections.length,
    cover: Boolean(coverBlob),
    fileName: file.name,
    bytes: file.size,
    hasText: true,
    position: null,
    percent: 0,
    addedAt: Date.now(),
    updated: null,
    version: 1,
    toc,
    lengths,
  }

  return {
    detail,
    fileBlob: new Blob([buffer], { type: 'application/epub+zip' }),
    fileName: file.name,
    mime: 'application/epub+zip',
    coverBlob,
    sections,
  }
}

export type ParseOverrides = {
  sourceId?: string
  title?: string
  author?: string
  coverBlob?: Blob | null
}

export async function parseBookFile(
  file: File,
  onProgress: (p: ImportProgress) => void,
  overrides?: ParseOverrides,
): Promise<ParsedBook> {
  if (file.size <= 0) throw new Error('Berkas kosong.')
  if (file.size > MAX_BYTES) {
    throw new Error('Ukuran berkas melebihi batas 100 MB untuk penyimpanan browser.')
  }
  const lower = file.name.toLowerCase()
  let parsed: ParsedBook
  if (lower.endsWith('.pdf') || file.type === 'application/pdf') {
    parsed = await parsePdf(file, onProgress)
  } else if (lower.endsWith('.epub') || file.type === 'application/epub+zip') {
    parsed = await parseEpub(file, onProgress)
  } else {
    throw new Error('Format tidak didukung. Pilih berkas PDF atau EPUB tanpa DRM.')
  }
  if (overrides) {
    if (overrides.sourceId) parsed.detail.sourceId = overrides.sourceId
    if (overrides.title?.trim()) parsed.detail.title = overrides.title.trim()
    if (overrides.author?.trim()) parsed.detail.author = overrides.author.trim()
    if (!parsed.coverBlob && overrides.coverBlob) {
      parsed.coverBlob = overrides.coverBlob
      parsed.detail.cover = true
    }
  }
  return parsed
}
