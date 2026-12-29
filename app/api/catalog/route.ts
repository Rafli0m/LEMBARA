import { NextResponse } from 'next/server'
import type {
  CatalogBook,
  CatalogCategory,
  CatalogShelf,
  CatalogSource,
} from '@/lib/catalog'
import {
  validateBudiAssetUrl,
  validateOpenStaxAssetUrl,
  validateSibiUrl,
  validateWikimediaAssetUrl,
} from '@/lib/catalog-security'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 30

const BUDI_TYPE_DIGITAL = '2fd97285-08d0-4d81-83f2-582f0e8b0f36'
const BUDI_TYPE_KOMIK = '31ba455c-c9c7-4a3c-a2b1-62915546eaba'

const BUDI_THEME: Partial<Record<CatalogCategory, string>> = {
  'Sastra & Novel': '32b102a9-8d3b-4f75-af0f-f6743220b2f9', // Cerita Rakyat
  Petualangan: '108fe09d-e4e5-4f27-a5d2-2de0b3369f69', // Petualangan
  Sejarah: '2045520c-9c82-4202-b6e9-348b65858372', // Tokoh Indonesia
  'Sains & Teknologi': '0f6205de-aa89-4d14-b572-ac81951a80c1', // Alam dan Lingkungan
  Filsafat: '485cb3c8-25de-46b4-b360-be8504a77c6f', // Seni dan Budaya
}

const BUDI_KEYWORD: Partial<Record<CatalogCategory, string>> = {
  Misteri: 'misteri',
  'Fiksi Ilmiah': 'sains',
}

const SIBI_TOPIC: Record<CatalogCategory, string> = {
  Populer: '',
  'Sastra & Novel': 'Bahasa',
  Petualangan: 'Cerita',
  Misteri: 'Misteri',
  Filsafat: 'Pendidikan',
  'Sains & Teknologi': 'Ilmu',
  Sejarah: 'Sejarah',
  'Fiksi Ilmiah': 'IPA',
}

const TOPIC_EN: Record<CatalogCategory, string> = {
  Populer: '',
  'Sastra & Novel': 'fiction OR novel OR literature',
  Petualangan: 'adventure',
  Misteri: 'detective OR mystery',
  Filsafat: 'philosophy',
  'Sains & Teknologi': 'science OR technology',
  Sejarah: 'history',
  'Fiksi Ilmiah': 'science fiction',
}

const TOPIC_ID: Record<CatalogCategory, string> = {
  Populer: '',
  'Sastra & Novel': 'novel OR sastra OR cerita',
  Petualangan: 'petualangan OR kisah OR hikayat',
  Misteri: 'misteri OR detektif',
  Filsafat: 'filsafat OR pemikiran',
  'Sains & Teknologi': 'sains OR ilmu OR komputer OR matematika OR fisika',
  Sejarah: 'sejarah OR nusantara OR indonesia',
  'Fiksi Ilmiah': 'fiksi ilmiah OR antariksa',
}

function decodeHtml(str: string): string {
  return str
    .replaceAll('&amp;', '&')
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&quot;', '"')
    .replaceAll('&#39;', "'")
    .replaceAll('&#039;', "'")
    .replaceAll('&apos;', "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/\s+/g, ' ')
    .trim()
}

function cleanText(val: unknown, maxLen = 240): string {
  const raw = Array.isArray(val) ? val.join(', ') : typeof val === 'string' ? val : ''
  const stripped = decodeHtml(raw.replace(/<[^>]+>/g, ' '))
  if (stripped.length <= maxLen) return stripped
  return stripped.slice(0, maxLen).trimEnd() + '…'
}

// ============================================================
// 1. BUDI Badan Bahasa (Kemendikdasmen RI) — 100% PDF Cerita, Fiksi & Komik Indonesia
// ============================================================
function parseBudiCards(
  html: string,
  category: CatalogCategory,
  fallbackKind?: 'digital' | 'komik',
): CatalogBook[] {
  const items: CatalogBook[] = []
  const seen = new Set<string>()
  const blocks = html.split(/<a\s+href="https:\/\/budi\.kemendikdasmen\.go\.id\/baca\//i)

  for (let i = 1; i < blocks.length; i++) {
    const chunk = blocks[i].slice(0, 2600)
    const linkMatch = chunk.match(/^(digital|komik)\/([a-z0-9-]+)"/i)
    if (!linkMatch) continue
    const kind = (linkMatch[1].toLowerCase() as 'digital' | 'komik') || fallbackKind || 'digital'
    const slug = linkMatch[2].toLowerCase()
    const sourceKey = `${kind}/${slug}`
    const catalogId = `budi:${sourceKey}`
    if (seen.has(catalogId)) continue

    const titleMatch = chunk.match(/class="book-title[^"]*">([\s\S]*?)<\/h\d>/i)
    const title = titleMatch ? cleanText(titleMatch[1], 180) : ''
    if (!title) continue

    const imgMatch = chunk.match(/<img[^>]+src="([^"]+)"/i)
    const validImg = imgMatch?.[1] ? validateBudiAssetUrl(imgMatch[1].trim(), 'image') : null

    const authorMatch = chunk.match(/<b>Penulis:<\/b>(?:<br\s*\/?>|\s)*([^<]+)/i)
    const themeMatch = chunk.match(/<b>Tema:<\/b>(?:<br\s*\/?>|\s)*([^<]+)/i)
    const levelMatch = chunk.match(/class="book-jenjang"[^>]*>[\s\S]*?<\/i>\s*([^<]+)/i)

    const author = authorMatch ? cleanText(authorMatch[1], 100) : 'Badan Bahasa RI'
    const theme = themeMatch ? cleanText(themeMatch[1], 60) : ''
    const level = levelMatch ? cleanText(levelMatch[1], 40) : ''
    const kindLabel = kind === 'komik' ? 'Komik Sastra PDF' : 'Buku Cerita Digital PDF'
    const bits = [kindLabel, level ? `Jenjang ${level}` : '', theme ? `Tema ${theme}` : ''].filter(
      Boolean,
    )

    seen.add(catalogId)
    items.push({
      catalogId,
      source: 'budi',
      sourceKey,
      title,
      author,
      language: 'id',
      format: 'pdf',
      categories: [category],
      description: `${bits.join(' · ')}. Buku resmi lengkap dari Badan Pengembangan dan Pembinaan Bahasa Kemendikdasmen RI, siap dibaca penuh dalam format PDF.`,
      coverUrl: validImg
        ? '/api/catalog/cover?source=budi&id=' + encodeURIComponent(validImg.toString())
        : null,
      sourceLabel: kind === 'komik' ? 'BUDI · Komik Sastra' : 'BUDI Badan Bahasa',
      accent: kind === 'komik' ? '#6a2d36' : '#1f4e45',
      externalUrl: `https://budi.kemendikdasmen.go.id/baca/${sourceKey}`,
    })
  }
  return items
}

async function fetchBudiList(opts: {
  q?: string
  tipe?: string
  theme?: string
  page?: number
  category?: CatalogCategory
}): Promise<{ items: CatalogBook[]; hasMore: boolean }> {
  const page = opts.page ?? 1
  const params = new URLSearchParams()
  if (opts.tipe) params.set('tipe', opts.tipe)
  if (opts.theme) params.set('theme', opts.theme)
  if (opts.q) params.set('katakunci', opts.q)

  let url = ''
  if (page === 1) {
    url = 'https://budi.kemendikdasmen.go.id/buku' + (params.toString() ? '?' + params.toString() : '')
  } else {
    params.set('offset', String((page - 1) * 12))
    url = 'https://budi.kemendikdasmen.go.id/buku/load-more?' + params.toString()
  }

  const res = await fetch(url, {
    signal: AbortSignal.timeout(10000),
    headers: {
      'User-Agent': 'LembaraReader/1.0',
      'X-Requested-With': page > 1 ? 'XMLHttpRequest' : '',
    },
  })
  if (!res.ok) return { items: [], hasMore: false }
  const txt = await res.text()
  let html = txt
  if (txt.trim().startsWith('{')) {
    try {
      const parsed = JSON.parse(txt) as { html?: string }
      html = parsed.html ?? ''
    } catch {
      html = ''
    }
  }
  const items = parseBudiCards(
    html,
    opts.category ?? 'Populer',
    opts.tipe === BUDI_TYPE_KOMIK ? 'komik' : 'digital',
  )
  return { items, hasMore: items.length >= 6 }
}

async function queryBudi(
  q: string,
  category: CatalogCategory,
  page: number,
): Promise<{ items: CatalogBook[]; hasMore: boolean }> {
  if (q) {
    const [dig, kom] = await Promise.all([
      fetchBudiList({ q, tipe: BUDI_TYPE_DIGITAL, page, category }).catch(() => ({
        items: [] as CatalogBook[],
        hasMore: false,
      })),
      page === 1
        ? fetchBudiList({ q, tipe: BUDI_TYPE_KOMIK, page: 1, category }).catch(() => ({
            items: [] as CatalogBook[],
            hasMore: false,
          }))
        : Promise.resolve({ items: [] as CatalogBook[], hasMore: false }),
    ])
    const items = dedupeBooks([dig.items, kom.items], 24)
    return { items, hasMore: dig.hasMore }
  }

  const theme = BUDI_THEME[category]
  const kw = BUDI_KEYWORD[category]
  const [dig, kom] = await Promise.all([
    fetchBudiList({ q: kw, tipe: BUDI_TYPE_DIGITAL, theme, page, category }).catch(() => ({
      items: [] as CatalogBook[],
      hasMore: false,
    })),
    fetchBudiList({ q: kw, tipe: BUDI_TYPE_KOMIK, theme, page, category }).catch(() => ({
      items: [] as CatalogBook[],
      hasMore: false,
    })),
  ])
  const items = dedupeBooks([dig.items, kom.items], 24)
  if (!items.length && (theme || kw) && page === 1) {
    return fetchBudiList({ tipe: BUDI_TYPE_DIGITAL, page: 1, category }).catch(() => ({
      items: [] as CatalogBook[],
      hasMore: false,
    }))
  }
  return { items, hasMore: dig.hasMore || kom.hasMore }
}

// ============================================================
// 2. SIBI / Buku Kemendikdasmen — 100% PDF Resmi Pemerintah RI
// ============================================================
type SibiItem = {
  id?: string | number
  slug?: string
  title?: string
  description?: string
  type?: string
  image?: string
  attachment?: string
  writer?: string
  publisher?: string
  level?: string
  class?: string
  category?: string
}

type SibiPayload = {
  totalSize?: number
  results?: SibiItem[]
}

async function fetchSibiEndpoint(
  endpoint: 'getNonTextBooks' | 'getTextBooks',
  titleQuery: string,
  page: number,
  limit: number,
): Promise<{ items: SibiItem[]; total: number }> {
  const params = new URLSearchParams({
    limit: String(limit),
    page: String(page),
  })
  if (titleQuery) params.set('title', titleQuery)
  const url = `https://api.buku.kemendikdasmen.go.id/api/catalogue/${endpoint}?${params.toString()}`
  const res = await fetch(url, {
    signal: AbortSignal.timeout(9000),
    headers: { 'User-Agent': 'LembaraReader/1.0' },
  })
  if (!res.ok) return { items: [], total: 0 }
  const data = (await res.json()) as SibiPayload
  return {
    items: Array.isArray(data.results) ? data.results : [],
    total: Number(data.totalSize ?? 0),
  }
}

function mapSibiRows(rows: SibiItem[], category: CatalogCategory): CatalogBook[] {
  const items: CatalogBook[] = []
  const seen = new Set<string>()
  for (const row of rows) {
    const id = String(row.id ?? '').trim()
    const title = cleanText(row.title, 180)
    const pdfUrl = row.attachment ? validateSibiUrl(row.attachment, 'pdf') : null
    if (!id || !title || !pdfUrl) continue
    const cid = 'sibi:' + id
    if (seen.has(cid)) continue
    seen.add(cid)

    const imgUrl = row.image ? validateSibiUrl(row.image, 'image') : null
    const author = cleanText(row.writer, 110) || cleanText(row.publisher, 90) || 'Pusat Perbukuan'
    const metaBits = [
      row.category === 'buku_teks' ? 'Buku Teks' : 'Buku Nonteks',
      row.level ? `Jenjang ${row.level}` : '',
      row.class ? `Kelas ${row.class}` : '',
      row.publisher || 'Kemendikdasmen',
    ].filter(Boolean)
    const desc =
      cleanText(row.description, 240) ||
      `${metaBits.join(' · ')}. Buku PDF resmi terbuka Kemendikdasmen RI, 100% utuh dan siap dibaca offline.`

    items.push({
      catalogId: cid,
      source: 'sibi',
      sourceKey: pdfUrl.toString(),
      title,
      author,
      language: 'id',
      format: 'pdf',
      categories: [category],
      description: desc,
      coverUrl: imgUrl
        ? '/api/catalog/cover?source=sibi&id=' + encodeURIComponent(imgUrl.toString())
        : null,
      sourceLabel: 'SIBI Kemendikdasmen',
      accent: '#1b4a3b',
      externalUrl: row.slug
        ? `https://buku.kemendikdasmen.go.id/katalog/${encodeURIComponent(row.slug)}`
        : 'https://buku.kemendikdasmen.go.id',
    })
  }
  return items
}

async function querySibiByType(
  endpoint: 'getNonTextBooks' | 'getTextBooks',
  titleQuery: string,
  page: number,
  limit: number,
  category: CatalogCategory = 'Populer',
): Promise<CatalogBook[]> {
  const res = await fetchSibiEndpoint(endpoint, titleQuery, page, limit).catch(() => ({
    items: [] as SibiItem[],
    total: 0,
  }))
  return mapSibiRows(res.items, category)
}

async function querySibi(
  q: string,
  category: CatalogCategory,
  page: number,
  fullCount: boolean,
): Promise<{ items: CatalogBook[]; total: number; hasMore: boolean }> {
  const titleQuery = q || SIBI_TOPIC[category]
  const nonTextLimit = fullCount ? 36 : 24
  const textLimit = fullCount ? 16 : 10

  let [nonText, textBooks] = await Promise.all([
    fetchSibiEndpoint('getNonTextBooks', titleQuery, page, nonTextLimit).catch(() => ({
      items: [] as SibiItem[],
      total: 0,
    })),
    fetchSibiEndpoint('getTextBooks', titleQuery, page, textLimit).catch(() => ({
      items: [] as SibiItem[],
      total: 0,
    })),
  ])

  if (!q && titleQuery && nonText.items.length + textBooks.items.length === 0) {
    ;[nonText, textBooks] = await Promise.all([
      fetchSibiEndpoint('getNonTextBooks', '', page, nonTextLimit).catch(() => ({
        items: [] as SibiItem[],
        total: 0,
      })),
      fetchSibiEndpoint('getTextBooks', '', page, textLimit).catch(() => ({
        items: [] as SibiItem[],
        total: 0,
      })),
    ])
  }

  const interleaved: SibiItem[] = []
  const maxLen = Math.max(nonText.items.length, textBooks.items.length)
  for (let i = 0; i < maxLen; i++) {
    if (nonText.items[i]) interleaved.push(nonText.items[i])
    if (textBooks.items[i]) interleaved.push(textBooks.items[i])
  }

  const items = mapSibiRows(interleaved, category)
  const total = nonText.total + textBooks.total
  const hasMore = page * textLimit < textBooks.total || page * nonTextLimit < nonText.total
  return { items, total, hasMore }
}

// ============================================================
// 3. Internet Archive (100% PDF Penuh >= 50 Halaman, Bebas EPUB/Fanfiction/Pamflet)
// ============================================================
type IaDoc = {
  identifier?: string
  title?: string | string[]
  creator?: string | string[]
  description?: string | string[]
  language?: string | string[]
  imagecount?: number | string
}

async function queryInternetArchivePdf(
  q: string,
  lang: 'all' | 'id' | 'en',
  category: CatalogCategory,
  page: number,
  rows: number,
): Promise<{ items: CatalogBook[]; total: number; hasMore: boolean }> {
  const clauses = [
    'mediatype:texts',
    '(format:"Text PDF" OR format:"Image Container PDF")',
    'imagecount:[50 TO 2000]',
    'item_size:[450000 TO 90000000]',
    'NOT collection:inlibrary',
    'NOT collection:printdisabled',
    'NOT collection:savefanfiction',
    'NOT identifier:savefanfiction*',
    'NOT subject:pamphlet',
    'NOT access-restricted-item:true',
  ]

  if (lang === 'id') {
    clauses.push('(language:ind OR language:Indonesian OR language:id)')
  } else if (lang === 'en') {
    clauses.push('(language:eng OR language:English)')
  }

  const safeQ = q.replace(/["()\\:*?[\]{}]/g, ' ').replace(/\s+/g, ' ').trim()
  if (safeQ) {
    clauses.push(`(title:(${safeQ}) OR creator:(${safeQ}) OR subject:(${safeQ}) OR (${safeQ}))`)
  } else if (category !== 'Populer') {
    const topicExpr = lang === 'id' ? TOPIC_ID[category] : TOPIC_EN[category]
    if (topicExpr) clauses.push(`(subject:(${topicExpr}) OR title:(${topicExpr}))`)
  }

  const params = new URLSearchParams()
  params.set('q', clauses.join(' AND '))
  for (const field of ['identifier', 'title', 'creator', 'description', 'language', 'imagecount']) {
    params.append('fl[]', field)
  }
  params.append('sort[]', 'downloads desc')
  params.set('rows', String(rows))
  params.set('page', String(page))
  params.set('output', 'json')

  const url = 'https://archive.org/advancedsearch.php?' + params.toString()
  const res = await fetch(url, {
    signal: AbortSignal.timeout(11000),
    headers: { 'User-Agent': 'LembaraReader/1.0' },
  })
  if (!res.ok) return { items: [], total: 0, hasMore: false }
  const data = (await res.json()) as { response?: { numFound?: number; docs?: IaDoc[] } }
  const total = data.response?.numFound ?? 0
  const docs = data.response?.docs ?? []

  const items: CatalogBook[] = []
  for (const doc of docs) {
    const id = doc.identifier?.trim()
    const title = cleanText(doc.title, 180)
    if (!id || !title || /^savefanfiction/i.test(id)) continue
    const author = cleanText(doc.creator, 100) || 'Internet Archive'
    const pages = Number(doc.imagecount ?? 0) || undefined
    const desc =
      cleanText(doc.description, 260) ||
      `Buku PDF lengkap${pages ? ` (${pages} halaman)` : ''} dari koleksi terbuka Internet Archive (${author}). Siap dibaca penuh dan disimpan offline.`
    const rawLang = cleanText(doc.language, 40).toLowerCase()
    const detectedLang: 'id' | 'en' | 'other' =
      rawLang.includes('ind') || rawLang === 'id'
        ? 'id'
        : rawLang.includes('eng') || rawLang === 'en'
          ? 'en'
          : lang === 'id'
            ? 'id'
            : lang === 'en'
              ? 'en'
              : 'other'

    items.push({
      catalogId: 'ia:' + id,
      source: 'archive',
      sourceKey: id,
      title,
      author,
      language: detectedLang,
      format: 'pdf',
      pages,
      categories: [category],
      description: desc,
      coverUrl: '/api/catalog/cover?source=archive&id=' + encodeURIComponent(id),
      sourceLabel: 'Internet Archive PDF',
      accent: '#2b3e4f',
      externalUrl: `https://archive.org/details/${encodeURIComponent(id)}`,
    })
  }

  return {
    items,
    total,
    hasMore: page * rows < total && items.length > 0,
  }
}

// OpenStax — buku pelajaran dengan lisensi terbuka dan URL PDF resmi.
type OpenStaxRow = {
  id?: number
  meta?: { slug?: string; locale?: string }
  title?: string
  book_state?: string
  description?: string
  cover_url?: string
  publish_date?: string
  pdf_url?: string
  license_url?: string
  authors?: { value?: { name?: string } }[]
  book_subjects?: { subject_name?: string }[]
  book_categories?: { subject_category?: string }[]
}

async function fetchOpenStaxPage(offset: number) {
  const params = new URLSearchParams({
    type: 'books.Book',
    fields:
      'title,book_state,description,cover_url,publish_date,authors,pdf_url,license_url,book_subjects,book_categories',
    limit: '100',
    offset: String(offset),
  })
  const response = await fetch('https://openstax.org/apps/cms/api/v2/pages/?' + params, {
    headers: { Accept: 'application/json', 'User-Agent': 'LembaraReader/1.0' },
    signal: AbortSignal.timeout(12000),
    next: { revalidate: 3600 },
  })
  if (!response.ok) throw new Error('Katalog OpenStax belum dapat dihubungi.')
  const data = (await response.json()) as { meta?: { total_count?: number }; items?: OpenStaxRow[] }
  if (!Array.isArray(data.items)) throw new Error('Respons katalog OpenStax tidak valid.')
  return { items: data.items, total: Number(data.meta?.total_count) || data.items.length }
}

async function queryOpenStax(
  q: string,
  lang: 'all' | 'id' | 'en',
  category: CatalogCategory,
  page: number,
  rows: number,
): Promise<{ items: CatalogBook[]; total: number; hasMore: boolean }> {
  const first = await fetchOpenStaxPage(0)
  const rest = await Promise.all(
    Array.from({ length: Math.max(0, Math.ceil(first.total / 100) - 1) }, (_, i) =>
      fetchOpenStaxPage((i + 1) * 100),
    ),
  )
  const books = [first, ...rest].flatMap((result) => result.items)
  const matches: CatalogBook[] = []
  const terms = q.toLowerCase().split(/\s+/).filter(Boolean)
  for (const book of books) {
    const pdf = book.pdf_url && validateOpenStaxAssetUrl(book.pdf_url, 'pdf')
    const title = cleanText(book.title, 180)
    if (!book.id || !title || book.book_state !== 'live' || !pdf) continue
    if (!/^https:\/\/creativecommons\.org\/licenses\//i.test(book.license_url ?? '')) continue

    const locale = book.meta?.locale?.toLowerCase().split('-')[0]
    const language = locale === 'id' ? 'id' : locale === 'en' ? 'en' : 'other'
    if (lang !== 'all' && lang !== language) continue

    const author =
      cleanText(book.authors?.map((a) => a.value?.name).filter(Boolean).join(', '), 110) || 'OpenStax'
    const description = cleanText(book.description, 260)
    const topics = [
      ...(book.book_subjects ?? []).map((subject) => subject.subject_name),
      ...(book.book_categories ?? []).map((subject) => subject.subject_category),
    ].join(' ')

    const categories: CatalogCategory[] = ['Populer']
    if (
      /science|math|tech|computer|physics|chemistry|biology|health|nursing|statistics|engineering|anatomy|calculus/i.test(topics)
    ) {
      categories.push('Sains & Teknologi')
    }
    if (/history/i.test(topics)) categories.push('Sejarah')
    if (/philosophy|ethics/i.test(topics)) categories.push('Filsafat')
    if (/writing|literature/i.test(topics)) categories.push('Sastra & Novel')
    if (terms.length) {
      const searchable = [title, author, description, topics].join(' ').toLowerCase()
      if (!terms.every((term) => searchable.includes(term))) continue
    } else if (!categories.includes(category)) continue

    const cover = book.cover_url && validateOpenStaxAssetUrl(book.cover_url, 'image')
    const slug = book.meta?.slug ?? ''
    matches.push({
      catalogId: `openstax:${book.id}`,
      source: 'openstax',
      sourceKey: pdf.toString(),
      title,
      author,
      language,
      format: 'pdf',
      categories,
      description:
        description || 'Buku pelajaran berlisensi terbuka dari OpenStax, tersedia dalam format PDF lengkap.',
      coverUrl: cover
        ? '/api/catalog/cover?source=openstax&id=' + encodeURIComponent(cover.toString())
        : null,
      sourceLabel: 'OpenStax PDF',
      accent: '#235b65',
      year: Number(book.publish_date?.slice(0, 4)) || undefined,
      externalUrl: /^[a-z0-9-]+$/i.test(slug)
        ? 'https://openstax.org/details/books/' + slug
        : 'https://openstax.org/subjects',
    })
  }
  const offset = (page - 1) * rows
  return {
    items: matches.slice(offset, offset + rows),
    total: matches.length,
    hasMore: offset + rows < matches.length,
  }
}

type WikimediaImageInfo = {
  url?: string
  thumburl?: string
  mime?: string
  size?: number
  pagecount?: number
  extmetadata?: Record<string, { value?: string }>
}

type WikimediaPage = {
  pageid?: number
  title: string
  imageinfo?: WikimediaImageInfo[]
  categories?: { title: string }[]
}

type WikimediaResult = {
  query?: { pages?: WikimediaPage[] }
  continue?: Record<string, string>
  error?: { info?: string }
}

const NOVEL_FILES = [
  'File:Si Djamin dan si Djohan.pdf',
  'File:Melati van Agam, novel, 1923.pdf',
  'File:Gila Mentega.pdf',
  'File:Sorga Ka Toedjoe novelisation.pdf',
]

async function fetchWikimediaCatalog(
  host: 'commons.wikimedia.org' | 'id.wikisource.org',
  query: Record<string, string>,
) {
  const params = new URLSearchParams({ action: 'query', format: 'json', formatversion: '2', ...query })
  const response = await fetch(`https://${host}/w/api.php?${params}`, {
    headers: { Accept: 'application/json', 'User-Agent': 'LembaraReader/1.0' },
    signal: AbortSignal.timeout(10000),
    next: { revalidate: 3600 },
  })
  if (!response.ok) throw new Error('Katalog Wikimedia belum dapat dihubungi.')
  const data = (await response.json()) as WikimediaResult
  if (data.error || !data.query) throw new Error('Respons katalog Wikimedia tidak valid.')
  return data
}

const WIKIMEDIA_FILE_FIELDS = {
  prop: 'imageinfo',
  iiprop: 'url|mime|size|extmetadata',
  iiurlwidth: '320',
  iiextmetadatafilter: 'LicenseShortName|Artist|ObjectName|DateTimeOriginal|ImageDescription',
}

async function fetchWikimediaNovelFiles() {
  const [roman, index] = await Promise.all([
    fetchWikimediaCatalog('commons.wikimedia.org', {
      ...WIKIMEDIA_FILE_FIELDS,
      generator: 'categorymembers',
      gcmtitle: 'Category:Cerita roman',
      gcmtype: 'file',
      gcmlimit: '50',
    }).catch(() => null),
    fetchWikimediaCatalog('id.wikisource.org', {
      generator: 'categorymembers',
      gcmtitle: 'Kategori:Novel',
      gcmnamespace: '102',
      gcmlimit: '50',
      prop: 'categories',
      cllimit: '500',
    }).catch(() => null),
  ])

  const incomplete = new Set<string>()
  const indexedFiles: string[] = []
  for (const entry of index?.query?.pages ?? []) {
    if (!/^Indeks:.*\.pdf$/i.test(entry.title)) continue
    const filename = entry.title.replace(/^Indeks:/i, 'File:')
    if (entry.categories?.some((category) =>
      category.title === 'Kategori:Ekstrak dan kompilasi' || category.title === 'Kategori:Buku untuk dibetulkan',
    )) {
      incomplete.add(filename)
    } else {
      indexedFiles.push(filename)
    }
  }
  const files = [...new Set([
    ...NOVEL_FILES,
    ...indexedFiles,
  ])]
  const filePages = await Promise.all(
    Array.from({ length: Math.ceil(files.length / 50) }, (_, i) =>
      fetchWikimediaCatalog('commons.wikimedia.org', {
        ...WIKIMEDIA_FILE_FIELDS,
        titles: files.slice(i * 50, (i + 1) * 50).join('|'),
      }).catch(() => null),
    ),
  )
  if (!roman && filePages.every((page) => !page)) {
    throw new Error('Katalog novel Indonesia belum dapat dihubungi.')
  }

  const romanPages = [...(roman?.query?.pages ?? [])]
  let continuation = roman?.continue
  while (continuation) {
    const nextPage = await fetchWikimediaCatalog('commons.wikimedia.org', {
      ...WIKIMEDIA_FILE_FIELDS,
      generator: 'categorymembers',
      gcmtitle: 'Category:Cerita roman',
      gcmtype: 'file',
      gcmlimit: '50',
      ...continuation,
    })
    romanPages.push(...(nextPage.query?.pages ?? []))
    continuation = nextPage.continue
  }

  const additional = filePages.flatMap((page) => page?.query?.pages ?? [])
  return [
    ...NOVEL_FILES.flatMap((title) => additional.filter((page) => page.title === title)),
    ...romanPages,
    ...additional,
  ].filter((page) => !incomplete.has(page.title))
}

function modernSpelling(value: string) {
  const substitutions: Record<string, string> = {
    oe: 'u', dj: 'j', tj: 'c', nj: 'ny', sj: 'sy', ch: 'kh', j: 'y',
  }
  return value.replace(/oe|dj|tj|nj|sj|ch|j/g, (part) => substitutions[part])
}

async function queryWikimediaNovels(
  q: string,
  lang: 'all' | 'id' | 'en',
  category: CatalogCategory,
  page: number,
  rows: number,
): Promise<{ items: CatalogBook[]; total: number; hasMore: boolean }> {
  if (lang === 'en' || (!q && category !== 'Populer' && category !== 'Sastra & Novel')) {
    return { items: [], total: 0, hasMore: false }
  }
  const files = await fetchWikimediaNovelFiles()
  const matches: CatalogBook[] = []
  const seen = new Set<string>()
  const terms = q.toLowerCase().split(/\s+/).filter(Boolean)
  for (const file of files) {
    const info = file.imageinfo?.[0]
    const pdf = info?.url && validateWikimediaAssetUrl(info.url, 'pdf')
    if (!file.pageid || !info || !pdf || info.mime !== 'application/pdf') continue
    if (!info.size || info.size > 100 * 1024 * 1024 || !info.pagecount) continue
    const meta = info.extmetadata ?? {}
    const license = meta.LicenseShortName?.value ?? ''
    if (!/^(public domain|cc0|cc by(?:-sa)?\b)/i.test(license)) continue

    const title = cleanText(meta.ObjectName?.value || file.title.replace(/^File:|\.pdf$/gi, ''), 180)
    if (!title) continue
    const titleKey = title.toLowerCase().replace(/^tjerita roman\s+/, '').trim()
    if (seen.has(titleKey)) continue
    const author = cleanText(meta.Artist?.value, 110) || 'Pengarang tidak diketahui'
    const description = cleanText(meta.ImageDescription?.value, 230)
    const searchable = [title, author, description].join(' ').toLowerCase()
    const spelling = modernSpelling(searchable)
    if (!terms.every((term) => searchable.includes(term) || spelling.includes(term))) continue

    const cover = info.thumburl && validateWikimediaAssetUrl(info.thumburl, 'image')
    const year = Number(meta.DateTimeOriginal?.value?.match(/\b(?:18|19|20)\d{2}\b/)?.[0]) || undefined
    seen.add(titleKey)
    matches.push({
      catalogId: `wikimedia:${file.pageid}`,
      source: 'wikimedia',
      sourceKey: pdf.toString(),
      title,
      author,
      language: 'id',
      format: 'pdf',
      categories: ['Populer', 'Sastra & Novel'],
      description: (description ? description + ' · ' : '') + `Novel/roman klasik dari Wikimedia Commons (${license}).`,
      coverUrl: cover
        ? '/api/catalog/cover?source=wikimedia&id=' + encodeURIComponent(cover.toString())
        : null,
      sourceLabel: 'Novel Indonesia · Wikimedia',
      accent: '#624436',
      pages: info.pagecount,
      year,
      externalUrl: 'https://commons.wikimedia.org/wiki/Special:Redirect/page/' + file.pageid,
    })
  }
  const offset = (page - 1) * rows
  return {
    items: matches.slice(offset, offset + rows),
    total: matches.length,
    hasMore: offset + rows < matches.length,
  }
}

function dedupeBooks(lists: CatalogBook[][], limit = 14): CatalogBook[] {
  const out: CatalogBook[] = []
  const seen = new Set<string>()
  const maxLen = Math.max(0, ...lists.map((l) => l.length))
  for (let i = 0; i < maxLen && out.length < limit; i++) {
    for (const list of lists) {
      const item = list[i]
      if (!item || seen.has(item.catalogId)) continue
      seen.add(item.catalogId)
      out.push(item)
      if (out.length >= limit) break
    }
  }
  return out
}

async function buildNetflixPdfShelves(
  lang: 'all' | 'id' | 'en',
): Promise<{ featured: CatalogBook | null; shelves: CatalogShelf[] }> {
  const emptyTotal = { items: [] as CatalogBook[], total: 0, hasMore: false }
  const emptySimple = { items: [] as CatalogBook[], hasMore: false }

  if (lang === 'en') {
    const [iaPop, iaFic, iaSci, iaHist, iaAdv, openStax] = await Promise.all([
      queryInternetArchivePdf('', 'en', 'Populer', 1, 14).catch(() => emptyTotal),
      queryInternetArchivePdf('', 'en', 'Sastra & Novel', 1, 14).catch(() => emptyTotal),
      queryInternetArchivePdf('', 'en', 'Sains & Teknologi', 1, 14).catch(() => emptyTotal),
      queryInternetArchivePdf('', 'en', 'Sejarah', 1, 14).catch(() => emptyTotal),
      queryInternetArchivePdf('', 'en', 'Petualangan', 1, 14).catch(() => emptyTotal),
      queryOpenStax('', 'en', 'Populer', 1, 14).catch(() => emptyTotal),
    ])

    const rawShelves: CatalogShelf[] = [
      {
        id: 'top-en',
        title: 'Top 10 Buku PDF Dunia Populer',
        subtitle: '100% PDF penuh (≥ 50 halaman) dari Internet Archive',
        ranked: true,
        seeAll: { source: 'archive', category: 'Populer', lang: 'en' },
        items: iaPop.items.slice(0, 10),
      },
      {
        id: 'openstax-books',
        title: 'Buku Pelajaran Terbuka OpenStax',
        subtitle: 'Buku berlisensi Creative Commons dalam PDF lengkap',
        seeAll: { source: 'openstax', category: 'Populer', lang },
        items: openStax.items,
      },
      {
        id: 'en-fic',
        title: 'Novel & Sastra Klasik (PDF Penuh)',
        subtitle: 'Karya fiksi utuh dalam format PDF',
        seeAll: { source: 'archive', category: 'Sastra & Novel', lang: 'en' },
        items: iaFic.items,
      },
      {
        id: 'en-adv',
        title: 'Petualangan & Kisah Epik (PDF)',
        subtitle: 'Bacaan petualangan lintas zaman',
        seeAll: { source: 'archive', category: 'Petualangan', lang: 'en' },
        items: iaAdv.items,
      },
      {
        id: 'en-sci',
        title: 'Sains, Teknologi & Pengetahuan (PDF)',
        subtitle: 'Buku ilmiah & teknologi lengkap',
        seeAll: { source: 'archive', category: 'Sains & Teknologi', lang: 'en' },
        items: iaSci.items,
      },
      {
        id: 'en-hist',
        title: 'Sejarah & Arsip Dunia (PDF)',
        subtitle: 'Sejarah peradaban dalam format PDF asli',
        seeAll: { source: 'archive', category: 'Sejarah', lang: 'en' },
        items: iaHist.items,
      },
    ]
    const shelves = rawShelves.filter((s) => s.items.length > 0)
    const featured = iaFic.items[0] || iaPop.items[0] || openStax.items[0] || null
    return { featured, shelves }
  }

  // Bahasa Indonesia atau Semua — fokus utama BUDI Badan Bahasa + SIBI Kemendikdasmen + IA Full PDF!
  const [
    budiDigital,
    budiKomik,
    budiPetualangan,
    sibiNonText,
    sibiText1,
    sibiText2,
    iaFic,
    iaExtra,
    openStax,
    novels,
  ] = await Promise.all([
    fetchBudiList({ tipe: BUDI_TYPE_DIGITAL, page: 1, category: 'Populer' }).catch(() => emptySimple),
    fetchBudiList({ tipe: BUDI_TYPE_KOMIK, page: 1, category: 'Sastra & Novel' }).catch(
      () => emptySimple,
    ),
    fetchBudiList({
      tipe: BUDI_TYPE_DIGITAL,
      theme: BUDI_THEME.Petualangan,
      page: 1,
      category: 'Petualangan',
    }).catch(() => emptySimple),
    querySibiByType('getNonTextBooks', '', 1, 45, 'Populer'),
    querySibiByType('getTextBooks', '', 1, 16, 'Populer'),
    querySibiByType('getTextBooks', '', 2, 16, 'Sains & Teknologi'),
    queryInternetArchivePdf('', lang === 'id' ? 'id' : 'en', 'Sastra & Novel', 1, 14).catch(
      () => emptyTotal,
    ),
    queryInternetArchivePdf('', lang === 'id' ? 'id' : 'all', 'Sejarah', 1, 14).catch(
      () => emptyTotal,
    ),
    queryOpenStax('', lang, 'Populer', 1, 14).catch(() => emptyTotal),
    queryWikimediaNovels('', lang, 'Sastra & Novel', 1, 14).catch(() => emptyTotal),
  ])

  const sibiResmi = dedupeBooks([sibiNonText, sibiText1], 14)
  const top10 = dedupeBooks([budiDigital.items, budiKomik.items, sibiResmi, iaFic.items], 10)

  const rawShelves: CatalogShelf[] = [
    {
      id: 'novel-indonesia',
      title: 'Novel & Roman Klasik Indonesia',
      subtitle: 'Sastra berbahasa Indonesia dan Melayu lama dalam PDF lengkap',
      seeAll: { source: 'wikimedia', category: 'Sastra & Novel', lang: 'id' },
      items: novels.items,
    },
    {
      id: 'top-10',
      title: lang === 'id' ? 'Top 10 Buku PDF Indonesia Lengkap' : 'Top 10 PDF Pilihan untuk Dibaca Penuh',
      subtitle: '100% format PDF resmi & utuh dari halaman pertama hingga akhir',
      ranked: true,
      seeAll: { source: 'all', category: 'Populer', lang },
      items: top10,
    },
    {
      id: 'openstax-books',
      title: 'Buku Pelajaran Terbuka OpenStax',
      subtitle: 'Buku berlisensi Creative Commons dalam PDF lengkap',
      seeAll: { source: 'openstax', category: 'Populer', lang },
      items: openStax.items,
    },
    {
      id: 'budi-cerita',
      title: 'Cerita, Fiksi & Sastra Indonesia (BUDI Badan Bahasa)',
      subtitle: 'Buku cerita digital resmi Kemendikdasmen RI bergambar penuh',
      seeAll: { source: 'budi', category: 'Populer', lang: 'id' },
      items: budiDigital.items,
    },
    {
      id: 'budi-komik',
      title: 'Komik Sastra & Cerita Rakyat Nusantara (BUDI)',
      subtitle: 'Komik sastra klasik & legenda daerah dalam PDF penuh warna',
      seeAll: { source: 'budi', category: 'Sastra & Novel', lang: 'id' },
      items: budiKomik.items,
    },
    {
      id: 'sibi-resmi',
      title: 'Koleksi Resmi Indonesia (SIBI Kemendikdasmen)',
      subtitle: 'Buku bacaan & buku teks resmi Kemendikdasmen RI',
      seeAll: { source: 'sibi', category: 'Populer', lang: 'id' },
      items: sibiResmi,
    },
    {
      id: 'budi-petualangan',
      title: 'Petualangan & Kisah Nusantara (BUDI PDF)',
      subtitle: 'Petualangan seru dari berbagai penjuru Indonesia',
      seeAll: { source: 'budi', category: 'Petualangan', lang: 'id' },
      items: budiPetualangan.items,
    },
    {
      id: 'sibi-sains',
      title: 'Sains, Pelajaran & Pengetahuan (SIBI PDF)',
      subtitle: 'Buku pelajaran & referensi resmi PDF utuh',
      seeAll: { source: 'sibi', category: 'Sains & Teknologi', lang: 'id' },
      items: sibiText2,
    },
    {
      id: 'ia-pdf',
      title:
        lang === 'id'
          ? 'Arsip Buku PDF Indonesia (≥ 50 Halaman)'
          : 'Novel & Arsip Buku PDF Dunia (≥ 50 Halaman)',
      subtitle: 'Koleksi buku PDF asli lengkap dari Internet Archive',
      seeAll: { source: 'archive', category: 'Sastra & Novel', lang },
      items: dedupeBooks([iaFic.items, iaExtra.items], 14),
    },
  ]

  const shelves = rawShelves.filter((s) => s.items.length > 0)
  const featured =
    novels.items.find((b) => Boolean(b.coverUrl)) ||
    budiDigital.items.find((b) => Boolean(b.coverUrl)) ||
    budiKomik.items.find((b) => Boolean(b.coverUrl)) ||
    sibiResmi.find((b) => Boolean(b.coverUrl)) ||
    top10[0] ||
    openStax.items[0] ||
    novels.items[0] ||
    null

  return { featured, shelves }
}

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url)
  const mode = searchParams.get('mode') ?? ''
  const q = (searchParams.get('q') ?? '').trim().slice(0, 120)
  const lang = (searchParams.get('lang') ?? 'all') as 'all' | 'id' | 'en'
  const source = (searchParams.get('source') ?? 'all') as 'all' | CatalogSource
  const category = (searchParams.get('category') ?? 'Populer') as CatalogCategory
  const page = Math.max(1, Math.min(50, Number(searchParams.get('page') || '1') || 1))

  if (mode === 'shelves') {
    const data = await buildNetflixPdfShelves(lang)
    return NextResponse.json(data, {
      headers: {
        'Cache-Control': 'public, s-maxage=3600, stale-while-revalidate=86400',
      },
    })
  }

  const wantsBudi = (source === 'all' || source === 'budi') && lang !== 'en'
  const wantsSibi = (source === 'all' || source === 'sibi') && lang !== 'en'
  const wantsArchive = source === 'all' || source === 'archive'
  const wantsOpenStax = source === 'all' || source === 'openstax'
  const wantsNovels = (source === 'all' || source === 'wikimedia') && lang !== 'en'

  const emptyTotal = { items: [] as CatalogBook[], total: 0, hasMore: false }
  const emptySimple = { items: [] as CatalogBook[], hasMore: false }

  const [budiRes, sibiRes, iaRes, openStaxRes, novelsRes] = await Promise.all([
    wantsBudi
      ? queryBudi(q, category, page).catch(() => emptySimple)
      : Promise.resolve(emptySimple),
    wantsSibi
      ? querySibi(q, category, page, source === 'sibi').catch(() => emptyTotal)
      : Promise.resolve(emptyTotal),
    wantsArchive
      ? queryInternetArchivePdf(q, lang, category, page, source === 'archive' ? 24 : 12).catch(
          () => emptyTotal,
        )
      : Promise.resolve(emptyTotal),
    wantsOpenStax
      ? queryOpenStax(
          q,
          lang,
          category,
          page,
          source === 'openstax' ? 24 : lang === 'en' ? 12 : 7,
        ).catch(() => (source === 'openstax' ? null : emptyTotal))
      : Promise.resolve(emptyTotal),
    wantsNovels
      ? queryWikimediaNovels(q, lang, category, page, source === 'wikimedia' ? 24 : 5).catch(
          () => (source === 'wikimedia' ? null : emptyTotal),
        )
      : Promise.resolve(emptyTotal),
  ])

  if (!openStaxRes) {
    return NextResponse.json(
      { error: 'Katalog OpenStax belum dapat dihubungi. Coba lagi.' },
      { status: 502 },
    )
  }
  if (!novelsRes) {
    return NextResponse.json(
      { error: 'Katalog novel Indonesia belum dapat dihubungi. Coba lagi.' },
      { status: 502 },
    )
  }
  const merged = dedupeBooks([novelsRes.items, budiRes.items, sibiRes.items, iaRes.items, openStaxRes.items], 28)
  const hasMore = budiRes.hasMore || sibiRes.hasMore || iaRes.hasMore || openStaxRes.hasMore || novelsRes.hasMore
  const totalEstimate =
    sibiRes.total + iaRes.total + openStaxRes.total + novelsRes.total + (wantsBudi ? 1500 : 0)

  return NextResponse.json(
    {
      items: merged,
      page,
      hasMore,
      totalEstimate,
    },
    {
      headers: {
        'Cache-Control': 'public, s-maxage=3600, stale-while-revalidate=86400',
      },
    },
  )
}
