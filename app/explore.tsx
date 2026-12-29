'use client'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowLeft,
  BookOpen,
  BookmarkPlus,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Compass,
  ExternalLink,
  Globe,
  Info,
  LoaderCircle,
  Play,
  Search,
  Sparkles,
  WifiOff,
  X,
} from 'lucide-react'
import {
  CATALOG_CATEGORIES,
  type CatalogBook,
  type CatalogCategory,
  type CatalogShelf,
  type CatalogSource,
} from '@/lib/catalog'
import type { ImportProgress } from '@/lib/parser'
import { getBookCover } from '@/lib/storage'
import type { Book } from '@/lib/types'
import { Dialog, Ornament } from './common'

type LangFilter = 'all' | 'id' | 'en'
type SourceFilter = 'all' | CatalogSource

type Props = {
  books: Book[]
  header: React.ReactNode
  banner?: React.ReactNode
  globalError?: string
  onRetryGlobal?: () => void
  offline: boolean
  busyId: string | null
  busyState: ImportProgress | null
  errorMessage: string
  errorExternalUrl?: string
  onClearError: () => void
  onReadCatalog: (item: CatalogBook, openImmediately: boolean) => void
  onOpenExisting: (bookId: string) => void
}

const SOURCE_OPTIONS: [SourceFilter, string][] = [
  ['all', 'Semua sumber'],
  ['wikimedia', 'Novel Indonesia PDF'],
  ['budi', 'BUDI Badan Bahasa'],
  ['sibi', 'SIBI Kemendikdasmen'],
  ['archive', 'Internet Archive PDF'],
  ['openstax', 'OpenStax PDF'],
]

const coverTones = ['#674330', '#365749', '#704447', '#365267', '#6b5a35', '#665071']

function CatalogCover({ item, priority = false }: { item: CatalogBook; priority?: boolean }) {
  const [imgFailed, setImgFailed] = useState(false)
  const [imgLoaded, setImgLoaded] = useState(false)
  const useImg = Boolean(item.coverUrl) && !imgFailed
  const tone =
    coverTones[
      Array.from(item.catalogId).reduce((sum, char) => sum + char.charCodeAt(0), 0) % coverTones.length
    ]

  return (
    <span className="cover nf-cover">
      <span className="cloth" style={{ background: `linear-gradient(150deg, ${tone}, #211b16)` }}>
        <BookOpen />
        <strong>{item.title}</strong>
        <Ornament />
        <small>{item.author}</small>
      </span>
      {useImg && (
        <img
          src={item.coverUrl!}
          alt={'Sampul ' + item.title}
          loading={priority ? 'eager' : 'lazy'}
          className={'exp-cover-img' + (imgLoaded ? ' loaded' : '')}
          onLoad={() => setImgLoaded(true)}
          onError={() => setImgFailed(true)}
        />
      )}
    </span>
  )
}

function LocalMiniCover({ book }: { book: Book }) {
  const [url, setUrl] = useState<string | null>(null)
  useEffect(() => {
    if (!book.cover) return
    let active = true
    let objectUrl = ''
    void getBookCover(book.id).then((blob) => {
      if (!active || !blob) return
      const u = URL.createObjectURL(blob)
      objectUrl = u
      setUrl(u)
    })
    return () => {
      active = false
      if (objectUrl) URL.revokeObjectURL(objectUrl)
    }
  }, [book.id, book.cover])

  return (
    <span className="cover nf-cover">
      <span className="cloth">
        <BookOpen />
        <strong>{book.title}</strong>
        <Ornament />
        <small>{book.author || 'Koleksi lokal'}</small>
      </span>
      {url && <img src={url} alt={'Sampul ' + book.title} className="exp-cover-img loaded" />}
    </span>
  )
}

type ShelfRowProps = {
  title: string
  subtitle?: string
  onSeeAll?: () => void
  children: React.ReactNode
}

function ShelfRow({ title, subtitle, onSeeAll, children }: ShelfRowProps) {
  const trackRef = useRef<HTMLDivElement>(null)
  const [canLeft, setCanLeft] = useState(false)
  const [canRight, setCanRight] = useState(true)

  const syncArrows = useCallback(() => {
    const el = trackRef.current
    if (!el) return
    setCanLeft(el.scrollLeft > 12)
    setCanRight(el.scrollLeft + el.clientWidth < el.scrollWidth - 12)
  }, [])

  useEffect(() => {
    syncArrows()
    const el = trackRef.current
    if (!el) return
    const ro = new ResizeObserver(syncArrows)
    ro.observe(el)
    return () => ro.disconnect()
  }, [syncArrows, children])

  function slide(dir: -1 | 1) {
    const el = trackRef.current
    if (!el) return
    const step = Math.max(320, Math.round(el.clientWidth * 0.78))
    el.scrollBy({ left: dir * step, behavior: 'smooth' })
  }

  return (
    <section className="nf-row" aria-label={title}>
      <div className="nf-row-head">
        <div className="nf-row-titles">
          <h2>{title}</h2>
          {subtitle && <small>{subtitle}</small>}
        </div>
        {onSeeAll && (
          <button type="button" className="nf-see-all" onClick={onSeeAll}>
            Lihat semua
            <ChevronRight size={15} />
          </button>
        )}
      </div>

      <div className="nf-track-wrap">
        {canLeft && (
          <button
            type="button"
            className="nf-arrow left"
            aria-label={'Geser kiri ' + title}
            onClick={() => slide(-1)}
          >
            <ChevronLeft size={24} />
          </button>
        )}
        <div ref={trackRef} className="nf-track" onScroll={syncArrows}>
          {children}
        </div>
        {canRight && (
          <button
            type="button"
            className="nf-arrow right"
            aria-label={'Geser kanan ' + title}
            onClick={() => slide(1)}
          >
            <ChevronRight size={24} />
          </button>
        )}
      </div>
    </section>
  )
}

export function Jelajahi({
  books,
  header,
  banner,
  globalError,
  onRetryGlobal,
  offline,
  busyId,
  busyState,
  errorMessage,
  errorExternalUrl,
  onClearError,
  onReadCatalog,
  onOpenExisting,
}: Props) {
  const [queryInput, setQueryInput] = useState('')
  const [activeQuery, setActiveQuery] = useState('')
  const [lang, setLang] = useState<LangFilter>('all')
  const [source, setSource] = useState<SourceFilter>('all')
  const [category, setCategory] = useState<CatalogCategory>('Populer')
  const [forceGrid, setForceGrid] = useState(false)

  const [shelves, setShelves] = useState<CatalogShelf[]>([])
  const [featuredPool, setFeaturedPool] = useState<CatalogBook[]>([])
  const [featuredIdx, setFeaturedIdx] = useState(0)
  const [loadingShelves, setLoadingShelves] = useState(true)

  const [items, setItems] = useState<CatalogBook[]>([])
  const [page, setPage] = useState(1)
  const [hasMore, setHasMore] = useState(false)
  const [totalEstimate, setTotalEstimate] = useState(0)
  const [loadingGrid, setLoadingGrid] = useState(false)
  const [loadingMore, setLoadingMore] = useState(false)

  const [fetchError, setFetchError] = useState('')
  const [preview, setPreview] = useState<CatalogBook | null>(null)
  const reqSeq = useRef(0)

  const isBrowseMode = !forceGrid && !activeQuery && source === 'all' && category === 'Populer'

  const savedMap = useMemo(() => {
    const map = new Map<string, Book>()
    for (const b of books) {
      if (b.sourceId) map.set(b.sourceId, b)
    }
    return map
  }, [books])

  const localRecent = useMemo(() => {
    const stamp = (b: Book) => (b.updated ? Date.parse(b.updated) || b.addedAt : b.addedAt)
    return [...books].sort((a, b) => stamp(b) - stamp(a)).slice(0, 10)
  }, [books])

  const loadShelves = useCallback(
    async (nextLang: LangFilter) => {
      const seq = ++reqSeq.current
      if (offline) {
        setShelves([])
        setFeaturedPool([])
        setLoadingShelves(false)
        setFetchError('')
        return
      }
      setLoadingShelves(true)
      setFetchError('')
      try {
        const res = await fetch('/api/catalog?mode=shelves&lang=' + encodeURIComponent(nextLang))
        if (!res.ok) throw new Error('Katalog PDF belum dapat dihubungi.')
        const data = (await res.json()) as {
          featured?: CatalogBook | null
          shelves?: CatalogShelf[]
        }
        if (seq !== reqSeq.current) return
        const nextShelves = data.shelves ?? []
        setShelves(nextShelves)

        const pool: CatalogBook[] = []
        const seen = new Set<string>()
        if (data.featured) {
          pool.push(data.featured)
          seen.add(data.featured.catalogId)
        }
        for (const s of nextShelves) {
          for (const b of s.items) {
            if (b.coverUrl && !seen.has(b.catalogId)) {
              pool.push(b)
              seen.add(b.catalogId)
              if (pool.length >= 4) break
            }
          }
          if (pool.length >= 4) break
        }
        setFeaturedPool(pool)
        setFeaturedIdx(0)
      } catch (err) {
        if (seq !== reqSeq.current) return
        setFetchError(err instanceof Error ? err.message : 'Gagal memuat katalog online. Coba lagi.')
      } finally {
        if (seq === reqSeq.current) setLoadingShelves(false)
      }
    },
    [offline],
  )

  const loadGrid = useCallback(
    async (
      nextPage: number,
      append: boolean,
      q: string,
      nextLang: LangFilter,
      nextSource: SourceFilter,
      nextCat: CatalogCategory,
    ) => {
      const seq = ++reqSeq.current
      if (offline) {
        setItems([])
        setHasMore(false)
        setLoadingGrid(false)
        setLoadingMore(false)
        setFetchError('')
        return
      }

      if (append) setLoadingMore(true)
      else {
        setLoadingGrid(true)
        setItems([])
        setHasMore(false)
        setTotalEstimate(0)
      }
      setFetchError('')

      try {
        const params = new URLSearchParams({
          q,
          lang: nextLang,
          source: nextSource,
          category: nextCat,
          page: String(nextPage),
        })
        const res = await fetch('/api/catalog?' + params.toString())
        const data = (await res.json().catch(() => null)) as {
          items?: CatalogBook[]
          hasMore?: boolean
          totalEstimate?: number
          error?: string
        } | null
        if (!res.ok || !data) throw new Error(data?.error || 'Katalog online belum dapat dihubungi.')
        if (seq !== reqSeq.current) return
        const incoming = data.items ?? []
        setItems((prev) => {
          if (!append) return incoming
          const seen = new Set(prev.map((x) => x.catalogId))
          return [...prev, ...incoming.filter((x) => !seen.has(x.catalogId))]
        })
        setPage(nextPage)
        setHasMore(Boolean(data.hasMore))
        if (typeof data.totalEstimate === 'number') setTotalEstimate(data.totalEstimate)
      } catch (err) {
        if (seq !== reqSeq.current) return
        setFetchError(err instanceof Error ? err.message : 'Gagal memuat katalog online. Coba lagi.')
      } finally {
        if (seq === reqSeq.current) {
          setLoadingGrid(false)
          setLoadingMore(false)
        }
      }
    },
    [offline],
  )

  useEffect(() => {
    if (isBrowseMode) {
      void loadShelves(lang)
    } else {
      void loadGrid(1, false, activeQuery, lang, source, category)
    }
  }, [isBrowseMode, activeQuery, lang, source, category, loadShelves, loadGrid])

  const featured = featuredPool[featuredIdx] ?? featuredPool[0] ?? null
  const featuredExisting = featured ? savedMap.get(featured.catalogId) : undefined
  const featuredBusy = featured ? busyId === featured.catalogId : false
  const exactTotal = source === 'wikimedia' || source === 'openstax'
  const catalogTitle =
    source === 'wikimedia'
      ? 'Novel Indonesia'
      : source !== 'all'
        ? (SOURCE_OPTIONS.find(([id]) => id === source)?.[1] ?? 'Jelajahi')
        : activeQuery
          ? 'Hasil pencarian'
          : 'Jelajahi'

  function resetToNetflixRows() {
    setQueryInput('')
    setActiveQuery('')
    setSource('all')
    setCategory('Populer')
    setForceGrid(false)
  }

  function renderPosterCard(item: CatalogBook, rank?: number, gridMode = false) {
    const existing = savedMap.get(item.catalogId)
    const isBusy = busyId === item.catalogId
    const langTag = item.language === 'id' ? 'ID' : item.language === 'en' ? 'EN' : 'INT'
    const ribbonLabel = item.pages ? `${langTag} · PDF · ${item.pages} hal` : `${langTag} · PDF`

    return (
      <article
        key={item.catalogId}
        className={'nf-card' + (gridMode ? ' in-grid' : '') + (isBusy ? ' is-busy' : '')}
      >
        <div className="nf-poster">
          <button
            type="button"
            className="nf-poster-hit"
            onClick={() => setPreview(item)}
            aria-label={'Detail ' + item.title}
          >
            <CatalogCover item={item} />
          </button>

          {rank !== undefined && (
            <span className="nf-top-badge" aria-label={'Peringkat ' + rank}>
              <small>TOP</small>
              <strong>{rank}</strong>
            </span>
          )}

          {existing && (
            <span className="nf-owned-badge">
              <Check size={11} /> Di Rak
            </span>
          )}

          <span className="nf-ribbon">{ribbonLabel}</span>
        </div>

        <div className="nf-meta">
          <small className="nf-src">
            <Globe size={11} /> {item.sourceLabel}
          </small>
          <button type="button" className="nf-title" onClick={() => setPreview(item)}>
            {item.title}
          </button>
          <small className="nf-sub">
            {item.author}
            {item.year ? ` · ${item.year}` : ''}
          </small>
        </div>

        <div className="nf-card-actions">
          {isBusy && busyState ? (
            <div className="nf-busy-bar">
              <small>
                {busyState.stage} · {busyState.percent}%
              </small>
              <div className="nf-busy-track">
                <span style={{ width: busyState.percent + '%' }} />
              </div>
            </div>
          ) : existing ? (
            <button
              type="button"
              className="nf-quick-btn primary"
              onClick={() => onOpenExisting(existing.id)}
            >
              <Play size={13} fill="currentColor" />
              {existing.position ? 'Lanjut' : 'Baca'}
            </button>
          ) : (
            <>
              <button
                type="button"
                className="nf-quick-btn primary"
                disabled={Boolean(busyId) || offline}
                onClick={() => onReadCatalog(item, true)}
              >
                <Play size={13} fill="currentColor" />
                Baca
              </button>
              <button
                type="button"
                className="nf-quick-icon"
                title="Simpan ke Rak Buku"
                aria-label={'Simpan ' + item.title + ' ke rak'}
                disabled={Boolean(busyId) || offline}
                onClick={() => onReadCatalog(item, false)}
              >
                <BookmarkPlus size={14} />
              </button>
              <button
                type="button"
                className="nf-quick-icon"
                title="Lihat sinopsis"
                aria-label={'Sinopsis ' + item.title}
                onClick={() => setPreview(item)}
              >
                <Info size={14} />
              </button>
            </>
          )}
        </div>
      </article>
    )
  }

  return (
    <div className="nf-shell">
      <section className="room-banner nf-banner" aria-label="Jelajahi katalog PDF Lembara">
        {isBrowseMode && !offline && featured?.coverUrl && (
          <div className="nf-hero-bg" aria-hidden="true">
            <img src={featured.coverUrl} alt="" />
          </div>
        )}
        <div className="nf-banner-top">
          {header}
          {banner}
        </div>

        {isBrowseMode && !offline ? (
          <div className="nf-hero-inner">
            {loadingShelves && !featured ? (
              <div className="nf-hero-skel">
                <i className="w-44 h-4" />
                <i className="w-96 h-10" />
                <i className="w-80 h-4" />
                <i className="w-56 h-11 rounded-full mt-2" />
              </div>
            ) : featured ? (
              <>
                <div className="nf-hero-copy">
                  <span className="nf-hero-kicker">
                    <Sparkles size={13} />
                    Pilihan Lembara
                  </span>
                  <h1>{featured.title}</h1>
                  <p className="nf-hero-by">
                    <strong>{featured.author}</strong>
                    <span>·</span>
                    <span>{featured.sourceLabel}</span>
                    <span>·</span>
                    <span>
                      {featured.language === 'id'
                        ? 'Indonesia'
                        : featured.language === 'en'
                          ? 'Inggris'
                          : 'Internasional'}{' '}
                      · PDF
                    </span>
                  </p>
                  <p className="nf-hero-desc">{featured.description}</p>

                  {featuredBusy && busyState ? (
                    <div className="nf-hero-prog">
                      <div className="row between">
                        <small>{busyState.stage}</small>
                        <strong>{busyState.percent}%</strong>
                      </div>
                      <div className="nf-busy-track">
                        <span style={{ width: busyState.percent + '%' }} />
                      </div>
                    </div>
                  ) : (
                    <div className="nf-hero-actions">
                      {featuredExisting ? (
                        <button
                          type="button"
                          className="nf-btn-play"
                          onClick={() => onOpenExisting(featuredExisting.id)}
                        >
                          <Play size={17} fill="currentColor" />
                          {featuredExisting.position ? 'Lanjut baca' : 'Baca sekarang'}
                        </button>
                      ) : (
                        <button
                          type="button"
                          className="nf-btn-play"
                          disabled={Boolean(busyId) || offline}
                          onClick={() => onReadCatalog(featured, true)}
                        >
                          <Play size={17} fill="currentColor" />
                          Baca PDF sekarang
                        </button>
                      )}
                      <button
                        type="button"
                        className="nf-btn-glass"
                        onClick={() => setPreview(featured)}
                      >
                        <Info size={17} />
                        Info &amp; Sinopsis
                      </button>
                      {!featuredExisting && (
                        <button
                          type="button"
                          className="nf-btn-glass icon-only"
                          title="Simpan ke Rak Buku"
                          aria-label="Simpan pilihan unggulan ke rak"
                          disabled={Boolean(busyId) || offline}
                          onClick={() => onReadCatalog(featured, false)}
                        >
                          <BookmarkPlus size={18} />
                        </button>
                      )}
                    </div>
                  )}

                  {featuredPool.length > 1 && (
                    <div className="nf-hero-dots" role="tablist" aria-label="Ganti sorotan buku">
                      {featuredPool.map((b, i) => (
                        <button
                          key={b.catalogId}
                          type="button"
                          role="tab"
                          aria-selected={featuredIdx === i}
                          aria-label={'Sorot ' + b.title}
                          onClick={() => setFeaturedIdx(i)}
                        />
                      ))}
                    </div>
                  )}
                </div>

                <div className="nf-hero-art">
                  {featuredPool
                    .filter((book) => book.catalogId !== featured.catalogId)
                    .slice(0, 2)
                    .map((book, i) => (
                      <button
                        key={book.catalogId}
                        type="button"
                        className={'nf-hero-side ' + (i === 0 ? 'left' : 'right')}
                        aria-label={'Sorot ' + book.title}
                        onClick={() => setFeaturedIdx(featuredPool.indexOf(book))}
                      >
                        <CatalogCover item={book} priority />
                      </button>
                    ))}
                  <button
                    type="button"
                    className="nf-hero-book"
                    onClick={() => setPreview(featured)}
                    aria-label={'Detail ' + featured.title}
                  >
                    <CatalogCover key={featured.catalogId} item={featured} priority />
                  </button>
                </div>
              </>
            ) : (
              <div className="nf-hero-copy">
                <span className="nf-hero-kicker">
                  <Compass size={15} /> Katalog PDF
                </span>
                <h1>Temukan bacaan berikutnya</h1>
                <p className="nf-hero-desc">
                  Cari buku berdasarkan judul, penulis, atau sumber katalog.
                </p>
              </div>
            )}
          </div>
        ) : (
          <div className="banner-title nf-compact-head">
            <div className="banner-copy">
              <span className="banner-kicker">Katalog buku PDF lengkap</span>
              <h1>{catalogTitle}</h1>
            </div>
            <div className="banner-stats" aria-label="Ringkasan katalog PDF">
              <div className="banner-stat">
                <strong>
                  {exactTotal
                    ? loadingGrid
                      ? '…'
                      : `${totalEstimate.toLocaleString('id-ID')} buku`
                    : '5 Sumber'}
                </strong>
                <small>{exactTotal ? 'Koleksi tersedia' : 'BUDI · SIBI · IA · Novel · OpenStax'}</small>
              </div>
              <div className="banner-stat">
                <strong>100% PDF</strong>
                <small>Baca penuh offline</small>
              </div>
            </div>
          </div>
        )}
      </section>

      <main className="nf-body">
        {globalError && (
          <div className="nf-alert" role="alert">
            <span>{globalError}</span>
            {onRetryGlobal && (
              <button type="button" className="nf-alert-link" onClick={onRetryGlobal}>
                Coba lagi
              </button>
            )}
          </div>
        )}
        {offline && (
          <div className="nf-offline-note" role="status">
            <WifiOff size={17} />
            <span>
              Kamu sedang offline. Menjelajah katalog online memerlukan internet, namun buku di{' '}
              <b>Rak Buku</b> tetap siap dibaca.
            </span>
          </div>
        )}

        {errorMessage && (
          <div className="nf-alert" role="alert">
            <div className="exp-alert-copy">
              <span>{errorMessage}</span>
              {errorExternalUrl && (
                <a
                  href={errorExternalUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="nf-alert-link"
                >
                  Buka situs resmi <ExternalLink size={13} />
                </a>
              )}
            </div>
            <button
              type="button"
              className="nf-alert-close"
              aria-label="Tutup pesan"
              onClick={onClearError}
            >
              <X size={16} />
            </button>
          </div>
        )}

        <section className="nf-toolbar" aria-label="Pencarian dan filter katalog PDF">
          <form
            className="nf-search-row"
            onSubmit={(e) => {
              e.preventDefault()
              setActiveQuery(queryInput.trim())
            }}
          >
            <div className="nf-search">
              <Search size={18} />
              <input
                aria-label="Cari buku PDF di seluruh katalog"
                placeholder="Cari judul, penulis, atau topik…"
                value={queryInput}
                onChange={(e) => setQueryInput(e.target.value)}
              />
              {queryInput && (
                <button
                  type="button"
                  className="nf-clear"
                  aria-label="Hapus pencarian"
                  onClick={() => {
                    setQueryInput('')
                    setActiveQuery('')
                  }}
                >
                  <X size={15} />
                </button>
              )}
            </div>

            <div className="nf-controls">
              <button
                type="submit"
                className="nf-search-btn"
                disabled={loadingGrid || loadingShelves || offline}
              >
                {loadingGrid || loadingShelves ? (
                  <LoaderCircle className="animate-spin" size={16} />
                ) : (
                  <Search size={16} />
                )}
                Cari
              </button>

              <div className="nf-segment" role="group" aria-label="Bahasa buku">
                {(
                  [
                    ['all', 'Semua'],
                    ['id', 'Indonesia'],
                    ['en', 'Inggris'],
                  ] as [LangFilter, string][]
                ).map(([code, label]) => (
                  <button
                    key={code}
                    type="button"
                    aria-pressed={lang === code}
                    onClick={() => setLang(code)}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
          </form>

          <div className="nf-filter-rows">
            <div className="nf-chips" role="group" aria-label="Kategori katalog">
              <span className="nf-filter-label">Kategori</span>
              {CATALOG_CATEGORIES.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  className="nf-chip"
                  aria-pressed={category === cat && (!isBrowseMode || cat === 'Populer')}
                  onClick={() => {
                    setCategory(cat)
                    setForceGrid(cat !== 'Populer')
                  }}
                >
                  {cat}
                </button>
              ))}
            </div>

            <div className="nf-source-row" role="group" aria-label="Sumber katalog PDF">
              <span className="nf-filter-label">Sumber</span>
              {SOURCE_OPTIONS.map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  className="nf-src-chip"
                  aria-pressed={source === id}
                  onClick={() => {
                    setSource(id)
                    setForceGrid(id !== 'all')
                    if (id === 'wikimedia') {
                      setLang('id')
                      setCategory('Sastra & Novel')
                    }
                  }}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        </section>

        {fetchError && (
          <div className="nf-alert" role="alert">
            <span>{fetchError}</span>
            <button
              type="button"
              className="nf-alert-link"
              onClick={() =>
                isBrowseMode
                  ? void loadShelves(lang)
                  : void loadGrid(1, false, activeQuery, lang, source, category)
              }
            >
              Muat ulang
            </button>
          </div>
        )}

        {isBrowseMode ? (
          <div className="nf-shelves">
            {localRecent.length > 0 && (
              <ShelfRow
                title="Lanjutkan Membaca di Rakmu"
                subtitle="Koleksi lokal tersimpan 100% offline di perangkat ini"
              >
                {localRecent.map((book) => (
                  <article key={book.id} className="nf-card nf-local-card">
                    <div className="nf-poster">
                      <button
                        type="button"
                        className="nf-poster-hit"
                        onClick={() => onOpenExisting(book.id)}
                        aria-label={'Lanjutkan membaca ' + book.title}
                      >
                        <LocalMiniCover book={book} />
                      </button>
                      <span className="nf-owned-badge">
                        {book.percent > 0 ? `${book.percent}%` : 'Siap baca'}
                      </span>
                      <span className="nf-ribbon local">
                        {book.format.toUpperCase()} · {book.total}{' '}
                        {book.format === 'pdf' ? 'hal' : 'bab'}
                      </span>
                    </div>
                    <div className="nf-local-prog">
                      <span style={{ width: Math.max(4, book.percent) + '%' }} />
                    </div>
                    <div className="nf-meta">
                      <button
                        type="button"
                        className="nf-title"
                        onClick={() => onOpenExisting(book.id)}
                      >
                        {book.title}
                      </button>
                      <small className="nf-sub">{book.author || 'Koleksi Pribadi'}</small>
                    </div>
                    <div className="nf-card-actions">
                      <button
                        type="button"
                        className="nf-quick-btn primary"
                        onClick={() => onOpenExisting(book.id)}
                      >
                        <Play size={13} fill="currentColor" />{' '}
                        {book.position ? 'Lanjutkan' : 'Buka buku'}
                      </button>
                    </div>
                  </article>
                ))}
              </ShelfRow>
            )}

            {loadingShelves
              ? Array.from({ length: 3 }, (_, r) => (
                  <section key={r} className="nf-row" aria-busy="true">
                    <div className="nf-row-head">
                      <i className="nf-skel-heading" />
                    </div>
                    <div className="nf-track">
                      {Array.from({ length: 7 }, (_, c) => (
                        <div key={c} className="nf-card nf-skel-card">
                          <div className="nf-skel-poster" />
                          <i className="w-4/5 h-3.5 mt-2" />
                          <i className="w-1/2 h-2.5 mt-1" />
                        </div>
                      ))}
                    </div>
                  </section>
                ))
              : shelves.map((shelf) => (
                  <ShelfRow
                    key={shelf.id}
                    title={shelf.title}
                    subtitle={shelf.subtitle}
                    onSeeAll={() => {
                      if (shelf.seeAll.lang) setLang(shelf.seeAll.lang)
                      setSource(shelf.seeAll.source ?? 'all')
                      setCategory(shelf.seeAll.category ?? 'Populer')
                      setForceGrid(true)
                      window.scrollTo({ top: 0, behavior: 'smooth' })
                    }}
                  >
                    {shelf.items.map((item, idx) =>
                      renderPosterCard(item, shelf.ranked ? idx + 1 : undefined, false),
                    )}
                  </ShelfRow>
                ))}
          </div>
        ) : (
          <section className="nf-grid-section">
            <div className="nf-grid-bar">
              <button type="button" className="nf-back-rows" onClick={resetToNetflixRows}>
                <ArrowLeft size={15} />
                Kembali ke baris kategori
              </button>
              <small>
                {loadingGrid
                  ? 'Memuat katalog PDF…'
                  : activeQuery
                    ? `Menampilkan ${items.length} buku PDF untuk “${activeQuery}”`
                    : `Menampilkan ${items.length} buku PDF${exactTotal ? ` dari ${totalEstimate.toLocaleString('id-ID')}` : totalEstimate > 100 ? ` dari ±${totalEstimate.toLocaleString('id-ID')}` : ''} · Halaman ${page}`}
              </small>
            </div>

            {loadingGrid ? (
              <div className="nf-grid" aria-busy="true" aria-label="Memuat katalog PDF">
                {Array.from({ length: 12 }, (_, i) => (
                  <div key={i} className="nf-card in-grid nf-skel-card">
                    <div className="nf-skel-poster" />
                    <i className="w-4/5 h-3.5 mt-2" />
                    <i className="w-1/2 h-2.5 mt-1" />
                  </div>
                ))}
              </div>
            ) : !items.length ? (
              <div className="nf-no-match">
                <Compass size={30} />
                <p>
                  Belum ditemukan buku PDF lengkap yang cocok untuk “{activeQuery || category}”. Coba
                  kata kunci lain atau ubah filter bahasa/sumber.
                </p>
                <button type="button" className="nf-btn-glass" onClick={resetToNetflixRows}>
                  Kembali ke baris kategori
                </button>
              </div>
            ) : (
              <>
                <div className="nf-grid">
                  {items.map((item) => renderPosterCard(item, undefined, true))}
                </div>

                {hasMore && !offline && (
                  <div className="exp-more-wrap">
                    <button
                      type="button"
                      className="nf-btn-glass exp-more-btn"
                      disabled={loadingMore}
                      onClick={() => void loadGrid(page + 1, true, activeQuery, lang, source, category)}
                    >
                      {loadingMore ? (
                        <>
                          <LoaderCircle className="animate-spin" size={17} />
                          Memuat buku berikutnya…
                        </>
                      ) : (
                        <>
                          <ChevronDown size={18} />
                          Muat lebih banyak PDF
                        </>
                      )}
                    </button>
                  </div>
                )}
              </>
            )}
          </section>
        )}
      </main>

      {preview && (
        <Dialog title={preview.title} close={() => !busyId && setPreview(null)}>
          <div className="exp-modal">
            <div className="exp-modal-top">
              <div className="exp-modal-cover">
                <CatalogCover key={preview.catalogId} item={preview} priority />
              </div>
              <div className="exp-modal-meta">
                <strong>{preview.author}</strong>
                <small>
                  {preview.language === 'id'
                    ? 'Bahasa Indonesia'
                    : preview.language === 'en'
                      ? 'Bahasa Inggris'
                      : 'Internasional'}
                  {preview.year ? ` · ${preview.year}` : ''}
                  {preview.pages ? ` · ${preview.pages} halaman` : ''} · PDF
                </small>
                <small className="exp-source">
                  <Globe size={12} /> {preview.sourceLabel}
                </small>
              </div>
            </div>
            <p className="exp-modal-desc">{preview.description}</p>
            {busyId === preview.catalogId && busyState && (
              <div className="exp-progress">
                <div className="row between">
                  <small>{busyState.stage}</small>
                  <strong>{busyState.percent}%</strong>
                </div>
                <div className="rak-bar">
                  <span style={{ width: busyState.percent + '%' }} />
                </div>
              </div>
            )}
            <div className="exp-modal-actions">
              {savedMap.has(preview.catalogId) ? (
                <button
                  type="button"
                  className="primary"
                  onClick={() => {
                    const saved = savedMap.get(preview.catalogId)!
                    setPreview(null)
                    onOpenExisting(saved.id)
                  }}
                >
                  <BookOpen size={17} />
                  Buka di ruang baca
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    className="primary"
                    disabled={Boolean(busyId) || offline}
                    onClick={() => onReadCatalog(preview, true)}
                  >
                    <BookOpen size={17} />
                    {busyId === preview.catalogId ? 'Menyiapkan PDF…' : 'Baca PDF sekarang'}
                  </button>
                  <button
                    type="button"
                    className="secondary"
                    disabled={Boolean(busyId) || offline}
                    onClick={() => onReadCatalog(preview, false)}
                  >
                    <BookmarkPlus size={17} />
                    Simpan ke Rak
                  </button>
                </>
              )}
            </div>
          </div>
        </Dialog>
      )}
    </div>
  )
}
