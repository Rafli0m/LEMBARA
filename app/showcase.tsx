'use client'
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  ChevronLeft,
  ChevronRight,
  CloudUpload,
  Compass,
  Ellipsis,
  HardDrive,
} from 'lucide-react'
import { formatBytes } from '@/lib/storage'
import type { Book } from '@/lib/types'
import { Cover, Logo, Ornament, locationOf } from './common'

const filters = [
  { label: 'Semua buku', match: () => true },
  { label: 'Sedang dibaca', match: (b: Book) => Boolean(b.position) && b.percent < 100 },
  { label: 'Belum dibaca', match: (b: Book) => !b.position },
  { label: 'Selesai', match: (b: Book) => b.percent === 100 },
]

const shortLabels: Record<string, string> = {
  'Semua buku': 'Semua',
  'Sedang dibaca': 'Dibaca',
  'Belum dibaca': 'Belum',
  Selesai: 'Tamat',
}

const edges = {
  a: [0.105, 0.212, 0.319, 0.424, 0.564, 0.645, 0.755, 0.875, 1],
  b: [0.088, 0.179, 0.244, 0.321, 0.424, 0.498, 0.577, 0.65, 0.714, 0.82, 0.9, 1],
}

function DecorativeBooks({ side }: { side: 'a' | 'b' }) {
  const panel = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const element = panel.current!
    const observer = new ResizeObserver(([{ contentRect }]) => {
      const { width, height } = contentRect
      if (!width || !height) return
      const ideal = width / height / (side === 'a' ? 1.58 : 2.16)
      const portion = edges[side].reduce((a, b) => (Math.abs(b - ideal) < Math.abs(a - ideal) ? b : a))
      element.style.setProperty('--art-width', 100 / portion + '%')
    })
    observer.observe(element)
    return () => observer.disconnect()
  }, [side])
  return <div ref={panel} className={'bindings binding-' + side} aria-hidden="true" />
}

function Bookends({
  children,
  place = 50,
  empty = false,
}: {
  children: React.ReactNode
  place?: number
  empty?: boolean
}) {
  return (
    <div className={'ledge' + (empty ? ' bare' : '')}>
      <div className="volumes" style={{ '--place': place + '%' } as React.CSSProperties}>
        <DecorativeBooks side="a" />
        <div className="binding-focus">{children}</div>
        <DecorativeBooks side="b" />
      </div>
    </div>
  )
}

function ShelfEdge({
  labels,
  current,
  choose,
}: {
  labels: string[]
  current: number
  choose: (i: number) => void
}) {
  return (
    <div className="shelf-edge">
      <div className="shelf-tabs" role="group" aria-label="Pilihan rak">
        {labels.map((label, i) => (
          <button
            key={label}
            aria-label={label}
            aria-pressed={i === current}
            onClick={(e) => {
              choose(i)
              if (
                e.currentTarget.parentElement!.scrollWidth > e.currentTarget.parentElement!.clientWidth
              ) {
                e.currentTarget.scrollIntoView({
                  block: 'nearest',
                  inline: 'center',
                  behavior: matchMedia('(prefers-reduced-motion: reduce)').matches
                    ? 'instant'
                    : 'smooth',
                })
              }
            }}
          >
            <span>{label}</span>
            <span className="short-label">{shortLabels[label] ?? label}</span>
          </button>
        ))}
      </div>
    </div>
  )
}

export function filteredBooks(books: Book[], index: number) {
  return books.filter((b) => filters[index]?.match(b) ?? true)
}

const colors = ['#793329', '#26463f', '#6c4432', '#27344e', '#872f46', '#4f5933', '#84532f']

function bookTone(id: string) {
  let h = 0
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) | 0
  return Math.abs(h)
}

function ShelfBook({
  book,
  selected,
  lifted,
  select,
  hoverSelect,
  inspect,
  details,
  registerCover,
}: {
  book: Book
  selected: boolean
  lifted: boolean
  select: () => void
  hoverSelect: (x: number, y: number) => void
  inspect: (el: HTMLElement) => void
  details: () => void
  registerCover: (el: HTMLElement | null) => void
}) {
  const tone = bookTone(book.id)
  const coverRef = useRef<HTMLButtonElement>(null)
  const hoverTimer = useRef<number | null>(null)
  const enterPos = useRef<{ x: number; y: number } | null>(null)

  useEffect(() => {
    registerCover(coverRef.current)
    return () => {
      registerCover(null)
      if (hoverTimer.current) window.clearTimeout(hoverTimer.current)
    }
  }, [registerCover])

  return (
    <div
      className={
        'shelf-slot' + (selected ? ' is-selected featured-book' : '') + (lifted ? ' is-lifted' : '')
      }
      style={
        {
          '--cloth': colors[tone % colors.length],
          '--spine-h': 80 + (tone % 17) + '%',
        } as React.CSSProperties
      }
      onPointerMove={(e) => {
        if (e.pointerType !== 'mouse' || selected || lifted) return
        if (!enterPos.current) {
          enterPos.current = { x: e.clientX, y: e.clientY }
          return
        }
        if (
          !hoverTimer.current &&
          Math.hypot(e.clientX - enterPos.current.x, e.clientY - enterPos.current.y) >= 3
        ) {
          const { clientX, clientY } = e
          hoverTimer.current = window.setTimeout(() => {
            hoverTimer.current = null
            hoverSelect(clientX, clientY)
          }, 110)
        }
      }}
      onPointerLeave={() => {
        enterPos.current = null
        if (hoverTimer.current) {
          window.clearTimeout(hoverTimer.current)
          hoverTimer.current = null
        }
      }}
    >
      <div className="book-3d">
        <button
          type="button"
          className="face-spine library-spine"
          onClick={select}
          aria-label={'Pilih ' + book.title}
          title={book.title}
          tabIndex={selected ? -1 : 0}
        >
          <span aria-hidden>✦</span>
          <strong>{book.title}</strong>
          <small>{book.format.toUpperCase()}</small>
        </button>

        <div className="face-pages" aria-hidden="true" />

        <div className="face-front">
          <button
            ref={coverRef}
            type="button"
            className="frontispiece"
            tabIndex={selected ? 0 : -1}
            onClick={() => {
              if (!selected) select()
              else if (coverRef.current) inspect(coverRef.current)
            }}
            title={book.title}
          >
            <Cover book={book} />
            <span className="cover-offline-badge" title="Tersimpan lokal di perangkat">
              <HardDrive size={12} />
              Offline
            </span>
            <span className="front-label">
              <BookOpen size={16} />
              {book.position ? 'Lanjut baca' : 'Buka buku'}
            </span>
          </button>
          {selected && (
            <button
              type="button"
              className="cover-menu"
              aria-label="Opsi buku pilihan"
              onClick={(e) => {
                e.stopPropagation()
                details()
              }}
            >
              <Ellipsis size={19} />
            </button>
          )}
        </div>
      </div>
    </div>
  )
}

type StagePhase = 'lifting' | 'centering' | 'open' | 'closing' | 'returning'
type FlipCoords = {
  shelfDx: number
  shelfDy: number
  shelfScale: number
  centerDx: number
  centerDy: number
}

function BookStage({
  book,
  sourceRect,
  getShelfRect,
  openReader,
  openDetails,
  onClosed,
}: {
  book: Book
  sourceRect: DOMRect
  getShelfRect: () => DOMRect | null
  openReader: () => void
  openDetails: () => void
  onClosed: () => void
}) {
  const reduced =
    typeof window !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches
  const [phase, setPhase] = useState<StagePhase>(reduced ? 'open' : 'lifting')
  const [coords, setCoords] = useState<FlipCoords>({
    shelfDx: 0,
    shelfDy: 0,
    shelfScale: 0.65,
    centerDx: 0,
    centerDy: 0,
  })
  const shellRef = useRef<HTMLDivElement>(null)
  const timers = useRef<number[]>([])
  const closingRef = useRef(false)

  const clearTimers = useCallback(() => {
    for (const t of timers.current) window.clearTimeout(t)
    timers.current = []
  }, [])

  const measureFrom = useCallback((rect: DOMRect): FlipCoords | null => {
    const el = shellRef.current
    if (!el) return null
    const base = el.getBoundingClientRect()
    if (!base.width || !base.height) return null
    return {
      shelfDx: rect.left + rect.width / 2 - (base.left + base.width / 2),
      shelfDy: rect.top + rect.height / 2 - (base.top + base.height / 2),
      shelfScale: rect.width / base.width,
      centerDx: window.innerWidth / 2 - (base.left + base.width / 2),
      centerDy: window.innerHeight / 2 - (base.top + base.height / 2),
    }
  }, [])

  useLayoutEffect(() => {
    if (reduced) return
    const next = measureFrom(sourceRect)
    if (next) setCoords(next)
    let raf2 = 0
    const raf1 = requestAnimationFrame(() => {
      raf2 = requestAnimationFrame(() => {
        setPhase('centering')
        timers.current.push(window.setTimeout(() => setPhase('open'), 380))
      })
    })
    return () => {
      cancelAnimationFrame(raf1)
      cancelAnimationFrame(raf2)
      clearTimers()
    }
  }, [sourceRect, measureFrom, reduced, clearTimers])

  const closeStage = useCallback(() => {
    if (closingRef.current) return
    closingRef.current = true
    clearTimers()
    if (reduced) {
      onClosed()
      return
    }
    const fresh = getShelfRect()
    if (fresh) {
      const next = measureFrom(fresh)
      if (next) setCoords(next)
    }
    setPhase('closing')
    timers.current.push(
      window.setTimeout(() => {
        setPhase('returning')
        timers.current.push(window.setTimeout(onClosed, 390))
      }, 460),
    )
  }, [clearTimers, getShelfRect, measureFrom, onClosed, reduced])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        closeStage()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [closeStage])

  const tone = bookTone(book.id)
  const shellStyle: React.CSSProperties =
    phase === 'lifting' || phase === 'returning'
      ? {
          transform: `translate3d(${coords.shelfDx}px, ${coords.shelfDy}px, 0) scale(${coords.shelfScale})`,
        }
      : phase === 'centering' || phase === 'closing'
        ? {
            transform: `translate3d(${coords.centerDx}px, ${coords.centerDy}px, 0) scale(1.03)`,
          }
        : {
            transform: 'translate3d(0, 0, 0) scale(1)',
          }

  return (
    <div
      className={'book-stage phase-' + phase}
      role="dialog"
      aria-modal="true"
      aria-label={book.title}
      onClick={(e) => {
        if (e.target === e.currentTarget) closeStage()
      }}
    >
      <div className="stage-backdrop" onClick={closeStage} />
      <div className="stage-top">
        <button type="button" className="stage-back" aria-label="Kembali ke rak" onClick={closeStage}>
          <ArrowLeft size={20} />
          <span>Kembali</span>
        </button>
        <div className="stage-top-actions">
          <button type="button" className="stage-pill" onClick={openDetails}>
            <Ellipsis size={16} />
            <span>Detail</span>
          </button>
        </div>
      </div>

      <div
        className="stage-body"
        onClick={(e) => {
          if (e.target === e.currentTarget) closeStage()
        }}
      >
        <div className="stage-spread-slot">
          <div className="stage-book-anchor" ref={shellRef}>
            <div
              className="stage-book-shell"
              style={
                {
                  ...shellStyle,
                  '--cloth': colors[tone % colors.length],
                } as React.CSSProperties
              }
            >
              <div
                className="stage-interior"
                onClick={openReader}
                role="button"
                tabIndex={0}
                aria-label={'Buka isi ' + book.title}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault()
                    openReader()
                  }
                }}
              >
                <div className="stage-title-page">
                  <small className="stage-kicker">
                    {book.format.toUpperCase()} · {book.total}{' '}
                    {book.format === 'pdf' ? 'halaman' : 'bab'}
                  </small>
                  <h3>{book.title}</h3>
                  <Ornament />
                  <p className="stage-page-author">{book.author || 'Koleksi lokal'}</p>
                  {book.position ? (
                    <p className="stage-page-note">
                      Terakhir dibaca di {locationOf(book, book.position.num).toLowerCase()} (
                      {book.percent}%)
                    </p>
                  ) : (
                    <p className="stage-page-note">Ketuk halaman ini untuk mulai membaca.</p>
                  )}
                  <span className="stage-page-num">1</span>
                </div>
              </div>

              <div className="stage-cover-leaf">
                <div className="stage-cover-front">
                  <Cover book={book} />
                </div>
                <div className="stage-cover-back">
                  <div className="stage-endpaper">
                    <div className="stage-colophon">
                      <Logo />
                      <small>Perpustakaan offline</small>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>

        <aside className="stage-info">
          <small className="stage-meta">
            {book.format.toUpperCase()} · {book.total} {book.format === 'pdf' ? 'halaman' : 'bab'} ·{' '}
            {formatBytes(book.bytes)}
          </small>
          <h2>{book.title}</h2>
          <p className="stage-author">{book.author || 'Penulis belum diisi'}</p>

          {book.position && (
            <div className="stage-progress">
              <div className="row between">
                <small>{locationOf(book, book.position.num)}</small>
                <small>{book.percent}%</small>
              </div>
              <progress value={book.percent} max={100} />
            </div>
          )}

          <div className="stage-actions">
            <button type="button" className="stage-cta" onClick={openReader}>
              <BookOpen size={17} />
              {book.position ? 'Lanjut baca' : 'Mulai baca'}
            </button>
            <button type="button" className="stage-ghost" onClick={openDetails}>
              Detail buku
            </button>
          </div>
          <div className="stage-offline">
            <small className="row stage-offline-ok">
              <HardDrive size={15} />
              Tersimpan di perangkat · siap dibaca offline kapan saja
            </small>
          </div>
        </aside>
      </div>
    </div>
  )
}

type Props = {
  initialBook?: string
  books: Book[]
  readerName: string
  open: (id: string, skipCover?: boolean) => void
  details: (book: Book) => void
  upload: () => void
  explore: () => void
  header: React.ReactNode
  banner?: React.ReactNode
  filter: number
  setFilter: (v: number) => void
}

export function Showcase({
  initialBook,
  books,
  readerName,
  open,
  details,
  upload,
  explore,
  header,
  banner,
  filter,
  setFilter,
}: Props) {
  const [selected, setSelected] = useState<string | undefined>(initialBook)
  const [narrow, setNarrow] = useState(false)
  const [stage, setStage] = useState<{ id: string; rect: DOMRect } | null>(null)
  const touch = useRef<number | null>(null)
  const coverEls = useRef(new Map<string, HTMLElement>())
  const lastHover = useRef<{ x: number; y: number; at: number }>({ x: -1, y: -1, at: 0 })

  useEffect(() => {
    const media = window.matchMedia('(max-width: 1050px)')
    const update = () => setNarrow(media.matches)
    update()
    media.addEventListener('change', update)
    return () => media.removeEventListener('change', update)
  }, [])

  const items = filteredBooks(books, filter)
  const current = items.find((b) => b.id === selected) ?? items[0]
  const idx = items.indexOf(current)
  const length = items.length

  function step(direction: number) {
    if (length > 1 && !stage) setSelected(items[(idx + direction + length) % length].id)
  }

  const limit = narrow ? 3 : 7
  const start = Math.max(0, Math.min(idx - Math.floor(limit / 2), length - limit))
  const position = current?.position
  const stageBook = stage ? books.find((b) => b.id === stage.id) : undefined

  return (
    <section
      className={'library-scene home-scene' + (stageBook ? ' stage-active' : '')}
      aria-label="Perpustakaan pribadi"
    >
      {header}
      {banner}
      <main className="home-content">
        <div className="home-intro">
          <div className="home-greeting">
            <span className="home-greeting-dot" /> Halo, {readerName}!
          </div>
          <h1>
            Kisah apa yang ingin <em>kamu baca hari ini?</em>
          </h1>
          <p>
            Temukan cerita baru, simpan buku favoritmu, dan nikmati waktu membaca di ruang yang terasa
            seperti milikmu sendiri.
          </p>
          <div className="home-actions">
            {current ? (
              <button className="home-primary" onClick={() => open(current.id, true)}>
                <BookOpen size={20} /> {position ? 'Lanjut baca' : 'Mulai membaca'}{' '}
                <ArrowRight size={18} />
              </button>
            ) : (
              <button className="home-primary" onClick={explore}>
                <Compass size={20} /> Jelajahi katalog <ArrowRight size={18} />
              </button>
            )}
            {current ? (
              <button className="home-secondary" onClick={explore}>
                <Compass size={18} /> Temukan buku
              </button>
            ) : (
              <button className="home-secondary" onClick={upload}>
                <CloudUpload size={18} /> Tambah buku
              </button>
            )}
          </div>
          <div className="home-summary">
            <div>
              <BookOpen size={19} />
              <span>
                <strong>{books.length ? `${books.length} buku` : 'PDF & EPUB'}</strong>
                <small>{books.length ? 'Di rak pribadimu' : 'Koleksi pribadi'}</small>
              </span>
            </div>
            <div>
              <HardDrive size={19} />
              <span>
                <strong>Baca offline</strong>
                <small>Tersimpan di perangkat</small>
              </span>
            </div>
          </div>
        </div>
        <section className="home-shelf" aria-label="Rak pribadi">
          <div className="home-shelf-head">
            <div>
              <small>Perpustakaanmu</small>
              <h2>{current ? 'Rak pribadi' : 'Teman membaca baru'}</h2>
            </div>
            {books.length > 0 && (
              <span className="home-shelf-count">
                <BookOpen size={15} /> {books.length} buku
              </span>
            )}
          </div>
          {current && (
            <div className="selection-info" aria-live="polite">
              <span>{current.title}</span>
              {position ? (
                <small>
                  {locationOf(current, position.num)} dari {current.total} · {current.percent}%
                </small>
              ) : (
                <small>{current.author || 'Koleksi pribadimu'}</small>
              )}
            </div>
          )}
          <div
            className="turntable"
            role="group"
            aria-label="Buku pilihan"
            onKeyDown={(e) => {
              if (stage) return
              if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
                e.preventDefault()
                step(e.key === 'ArrowLeft' ? -1 : 1)
              }
            }}
            onTouchStart={(e) => {
              if (stage) return
              touch.current = e.touches.length === 1 ? e.touches[0].clientX : null
            }}
            onTouchEnd={(e) => {
              if (touch.current !== null && !stage) {
                const dx = e.changedTouches[0].clientX - touch.current
                if (Math.abs(dx) > 60) step(dx < 0 ? 1 : -1)
              }
              touch.current = null
            }}
          >
            {length > 1 && (
              <button className="step prev" aria-label="Buku sebelumnya" onClick={() => step(-1)}>
                <ChevronLeft />
              </button>
            )}
            <Bookends empty={!current} place={50}>
              {current ? (
                items.slice(start, start + limit).map((book) => (
                  <ShelfBook
                    key={book.id}
                    book={book}
                    selected={book === current}
                    lifted={stage?.id === book.id}
                    select={() => setSelected(book.id)}
                    hoverSelect={(x, y) => {
                      const now = performance.now()
                      const prev = lastHover.current
                      if (now - prev.at < 420 && Math.hypot(x - prev.x, y - prev.y) < 18) return
                      lastHover.current = { x, y, at: now }
                      setSelected(book.id)
                    }}
                    inspect={(el) => setStage({ id: book.id, rect: el.getBoundingClientRect() })}
                    details={() => details(book)}
                    registerCover={(el) => {
                      if (el) coverEls.current.set(book.id, el)
                      else coverEls.current.delete(book.id)
                    }}
                  />
                ))
              ) : (
                <div className="home-empty-art">
                  <img
                    className="home-welcome-book"
                    src="/gerbang-lembara.webp"
                    alt="Sampul buku Lembara"
                  />
                  <img className="home-welcome-aksa" src="/baca.webp" alt="Aksa sedang membaca" />
                </div>
              )}
            </Bookends>
            {length > 1 && (
              <button className="step next" aria-label="Buku berikutnya" onClick={() => step(1)}>
                <ChevronRight />
              </button>
            )}
          </div>
          {books.length ? (
            <ShelfEdge
              labels={filters.map((f) => f.label)}
              current={filter}
              choose={(n) => {
                setSelected(undefined)
                setFilter(n)
              }}
            />
          ) : (
            <div className="shelf-edge blank-edge">
              <span>Rakmu siap diisi dengan kisah pertamamu.</span>
            </div>
          )}
          {books.length > 0 && !current && (
            <button className="home-empty-filter" onClick={() => setFilter(0)}>
              Lihat semua buku <ArrowRight size={15} />
            </button>
          )}
        </section>
      </main>
      {stage && stageBook && (
        <BookStage
          key={stageBook.id}
          book={stageBook}
          sourceRect={stage.rect}
          getShelfRect={() => coverEls.current.get(stageBook.id)?.getBoundingClientRect() ?? null}
          openReader={() => {
            setStage(null)
            open(stageBook.id, true)
          }}
          openDetails={() => {
            setStage(null)
            details(stageBook)
          }}
          onClosed={() => setStage(null)}
        />
      )}
    </section>
  )
}
