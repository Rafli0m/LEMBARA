import { loadPdfEngine } from './parser'
import { firstOfSpread, splitText } from './paging.mjs'
import { getBookFile, getBookSection } from './storage'
import type { Detail, Limit, Section, Spot, Word } from './types'

export type Leaf = Limit & {
  text: string
  image?: string
  textOnly?: boolean
  words?: Word[]
  ratio?: number
}
export type Layout = {
  width: number
  height: number
  count: number
  font: number
  line: number
  family?: string
}
export type Spread = { pages: Leaf[]; prev: Spot | null; next: Spot | null }

type PdfPage = {
  getViewport: (v: { scale: number }) => { width: number; height: number }
  getOperatorList: () => Promise<{ fnArray: number[] }>
  render: (v: unknown) => { promise: Promise<void>; cancel: () => void }
  cleanup: () => void
}

type PageBitmap = { url: string; textOnly: boolean }

type PdfTask = {
  promise: Promise<{ getPage: (num: number) => Promise<PdfPage> }>
  destroy: () => Promise<void>
}

function revokeIfBlob(url?: string) {
  if (url && url.startsWith('blob:')) URL.revokeObjectURL(url)
}

async function isTextOnlyPage(page: PdfPage, canvas: HTMLCanvasElement, text: string) {
  if (!text.trim()) return false

  try {
    // Warna asli ilustrasi vektor dan sampul tetap dipertahankan.
    const sample = document.createElement('canvas')
    sample.width = sample.height = 48
    const ctx = sample.getContext('2d', { willReadFrequently: true })
    if (!ctx) return false
    ctx.drawImage(canvas, 0, 0, sample.width, sample.height)
    const { data } = ctx.getImageData(0, 0, sample.width, sample.height)
    for (let i = 0; i < data.length; i += 4) {
      if (Math.max(data[i], data[i + 1], data[i + 2]) - Math.min(data[i], data[i + 1], data[i + 2]) > 24) {
        return false
      }
    }

    // PDF pindai dengan OCR dan ilustrasi hitam-putih juga merupakan gambar.
    const { OPS } = await loadPdfEngine()
    const { fnArray } = await page.getOperatorList()
    const imageOps = new Set(
      Object.entries(OPS)
        .filter(([name]) => name.startsWith('paint') && name.includes('Image'))
        .map(([, code]) => code),
    )
    return !fnArray.some((code) => imageOps.has(code))
  } catch {
    return false
  }
}

export class EngineReader {
  cache = new Map<number, Section>()
  bitmaps = new Map<number, PageBitmap>()
  inflightSections = new Map<number, Promise<Section>>()
  inflightBitmaps = new Map<number, Promise<PageBitmap | undefined>>()
  prefetchTimer: number | null = null
  pdf?: Promise<PdfTask | null>
  controller = new AbortController()

  constructor(public book: Detail) {
    if (book.format === 'pdf') {
      this.pdf = (async () => {
        const stored = await getBookFile(book.id)
        if (!stored || this.controller.signal.aborted) return null
        const [lib, ab] = await Promise.all([loadPdfEngine(), stored.blob.arrayBuffer()])
        if (this.controller.signal.aborted) return null
        return lib.getDocument({
          data: new Uint8Array(ab),
          isEvalSupported: false,
          cMapUrl: '/pdfjs/cmaps/',
          cMapPacked: true,
          standardFontDataUrl: '/pdfjs/standard_fonts/',
          wasmUrl: '/pdfjs/wasm/',
        }) as unknown as PdfTask
      })().catch(() => null)
    }
  }

  private storeSection(num: number, item: Section) {
    if (this.cache.size >= 16) this.cache.delete(this.cache.keys().next().value!)
    this.cache.set(num, item)
    return item
  }

  private storeBitmap(num: number, bitmap: PageBitmap) {
    if (this.bitmaps.size >= 14) {
      const oldestKey = this.bitmaps.keys().next().value!
      revokeIfBlob(this.bitmaps.get(oldestKey)?.url)
      this.bitmaps.delete(oldestKey)
    }
    this.bitmaps.set(num, bitmap)
    return bitmap
  }

  destroy() {
    if (this.prefetchTimer !== null) {
      window.clearTimeout(this.prefetchTimer)
      this.prefetchTimer = null
    }
    this.controller.abort()
    this.pdf?.then((p) => p?.destroy()).catch(() => {})
    for (const bitmap of this.bitmaps.values()) revokeIfBlob(bitmap.url)
    this.cache.clear()
    this.bitmaps.clear()
    this.inflightSections.clear()
    this.inflightBitmaps.clear()
  }

  async section(num: number): Promise<Section> {
    const cached = this.cache.get(num)
    if (cached) {
      this.cache.delete(num)
      this.cache.set(num, cached)
      return cached
    }
    const existing = this.inflightSections.get(num)
    if (existing) return existing
    const req = (async () => {
      const item = await getBookSection(this.book.id, num)
      if (!item) throw new Error('Halaman tidak ditemukan di penyimpanan lokal.')
      return this.storeSection(num, item)
    })().finally(() => {
      this.inflightSections.delete(num)
    })
    this.inflightSections.set(num, req)
    return req
  }

  async picture(num: number, signal: AbortSignal): Promise<PageBitmap | undefined> {
    const cached = this.bitmaps.get(num)
    if (cached) {
      this.bitmaps.delete(num)
      this.bitmaps.set(num, cached)
      return cached
    }
    const existing = this.inflightBitmaps.get(num)
    if (existing) {
      const bitmap = await existing
      signal.throwIfAborted()
      return bitmap
    }
    const job = (async () => {
      const task = await this.pdf
      if (!task) return undefined
      const page = await (await task.promise).getPage(num)
      if (this.controller.signal.aborted) return undefined
      const rect = page.getViewport({ scale: 1 })
      const dpr = typeof window !== 'undefined' ? Math.min(window.devicePixelRatio || 1, 2) : 1
      const targetPx = Math.round(1320 * Math.min(1.25, Math.max(1, dpr * 0.85)))
      const viewport = page.getViewport({ scale: targetPx / Math.max(rect.width, rect.height) })
      const canvas = document.createElement('canvas')
      canvas.width = Math.round(viewport.width)
      canvas.height = Math.round(viewport.height)
      const ctx = canvas.getContext('2d')
      if (ctx) {
        ctx.fillStyle = '#ffffff'
        ctx.fillRect(0, 0, canvas.width, canvas.height)
      }
      const render = page.render({ canvas, canvasContext: ctx, viewport })
      const cancel = () => render.cancel()
      this.controller.signal.addEventListener('abort', cancel, { once: true })
      try {
        await render.promise
        const section = await this.section(num)
        const textOnly = await isTextOnlyPage(page, canvas, section.body)
        const blob = await new Promise<Blob | null>((resolve) =>
          canvas.toBlob(resolve, 'image/webp', 0.88),
        )
        const url = blob ? URL.createObjectURL(blob) : canvas.toDataURL('image/webp', 0.88)
        if (typeof Image !== 'undefined') {
          const img = new Image()
          img.src = url
          await img.decode().catch(() => {})
        }
        if (this.controller.signal.aborted) {
          revokeIfBlob(url)
          return undefined
        }
        return this.storeBitmap(num, { url, textOnly })
      } finally {
        this.controller.signal.removeEventListener('abort', cancel)
        page.cleanup()
        canvas.width = 0
        canvas.height = 0
      }
    })().finally(() => {
      this.inflightBitmaps.delete(num)
    })
    this.inflightBitmaps.set(num, job)
    const result = await job
    signal.throwIfAborted()
    return result
  }

  private schedulePrefetch(nums: number[], pdf: boolean) {
    if (this.prefetchTimer !== null) window.clearTimeout(this.prefetchTimer)
    const list = [...new Set(nums.filter((n) => n >= 1 && n <= this.book.total))]
    if (!list.length) return
    this.prefetchTimer = window.setTimeout(async () => {
      this.prefetchTimer = null
      for (const n of list) {
        if (this.controller.signal.aborted) return
        try {
          await this.section(n)
          if (pdf && !this.controller.signal.aborted) {
            await this.picture(n, this.controller.signal)
          }
        } catch {
          // Abaikan kesalahan prefetch latar belakang.
        }
      }
    }, 80)
  }

  async spread(
    spot: Spot,
    layout: Layout,
    signal: AbortSignal,
    backwards = false,
    prefetch = true,
  ): Promise<Spread> {
    const pages: Leaf[] = []
    const { total, format, lengths } = this.book
    const pdf = format === 'pdf'
    if (pdf) {
      const first = firstOfSpread(spot.num, layout.count)
      const pageNums: number[] = []
      for (let i = 0; i < layout.count && first + i <= total; i++) pageNums.push(first + i)
      const loaded = await Promise.all(
        pageNums.map(async (n) => {
          const [s, bitmap] = await Promise.all([this.section(n), this.picture(n, signal)])
          signal.throwIfAborted()
          const stop = Array.from(s.body).length
          return {
            num: n,
            anchor: 0,
            stop,
            text: s.body,
            words: s.words,
            ratio: s.width && s.height ? s.width / s.height : 0.7,
            image: bitmap?.url,
            textOnly: bitmap?.textOnly,
          }
        }),
      )
      pages.push(...loaded)
      const a = pages[0],
        b = pages.at(-1)!
      const prev = a.num > 1 ? { num: Math.max(1, a.num - layout.count), anchor: 0 } : null
      const next = b.num < total ? { num: b.num + 1, anchor: 0 } : null
      if (prefetch && !signal.aborted) {
        const upcoming: number[] = []
        if (next) {
          for (let i = 0; i < layout.count; i++) upcoming.push(next.num + i)
        }
        if (prev) {
          const pf = firstOfSpread(prev.num, layout.count)
          for (let i = 0; i < layout.count; i++) upcoming.push(pf + i)
        }
        this.schedulePrefetch(upcoming, true)
      }
      return { pages, prev, next }
    }

    const probe = document.createElement('div')
    probe.className = 'prose-page'
    Object.assign(probe.style, {
      width: layout.width + 'px',
      height: layout.height + 'px',
      fontSize: layout.font + 'px',
      lineHeight: String(layout.line),
      fontFamily: layout.family || '',
      position: 'fixed',
      left: '-20000px',
      top: 0,
      visibility: 'hidden',
    })
    document.body.append(probe)
    const fits = (s: string) => {
      probe.textContent = s
      return probe.scrollHeight <= probe.clientHeight
    }
    let num = spot.num
    let anchor = spot.anchor
    try {
      for (let i = 0; i < layout.count && num >= 1 && num <= total; i++) {
        signal.throwIfAborted()
        const s = await this.section(num)
        const chars = Array.from(s.body)
        let stop = chars.length
        if (backwards) {
          stop = anchor
          anchor = splitText(chars, stop, fits, true)
          pages.unshift({ num, anchor, stop, text: chars.slice(anchor, stop).join('') })
          if (!anchor) {
            num--
            anchor = lengths[num - 1]
          }
        } else {
          stop = splitText(chars, anchor, fits)
          pages.push({ num, anchor, stop, text: chars.slice(anchor, stop).join('') })
          anchor = stop
          if (stop === chars.length) {
            num++
            anchor = 0
          }
        }
      }
      const a = pages[0],
        b = pages.at(-1)!
      const prev = a.anchor
        ? { num: a.num, anchor: a.anchor }
        : a.num > 1
          ? { num: a.num - 1, anchor: lengths[a.num - 2] }
          : null
      const next =
        b.stop < lengths[b.num - 1]
          ? { num: b.num, anchor: b.stop }
          : b.num < total
            ? { num: b.num + 1, anchor: 0 }
            : null
      if (prefetch && !signal.aborted) {
        this.schedulePrefetch(
          [next?.num, prev?.num].filter((n): n is number => typeof n === 'number'),
          false,
        )
      }
      return { pages, prev, next }
    } finally {
      probe.remove()
    }
  }
}
