'use client'
import { useMemo, useState } from 'react'
import {
  ArrowDownWideNarrow,
  ArrowRight,
  BookOpen,
  Check,
  CloudUpload,
  Ellipsis,
  HardDrive,
  LayoutGrid,
  List,
  Plus,
  Search,
  Sparkles,
  X,
} from 'lucide-react'
import { formatBytes } from '@/lib/storage'
import type { Book } from '@/lib/types'
import { Cover, locationOf } from './common'

type StatusFilter = 'Semua' | 'Sedang dibaca' | 'Belum dibaca' | 'Selesai'
type FormatFilter = 'Semua' | 'PDF' | 'EPUB'
type SortOption = 'Terakhir dibaca' | 'Judul' | 'Progres tertinggi' | 'Baru ditambah'
type ViewMode = 'grid' | 'list'

type Props = {
  books: Book[]
  open: (id: string, skipCover?: boolean) => void
  details: (book: Book) => void
  upload: () => void
}

const STATUS_OPTIONS: StatusFilter[] = ['Semua', 'Sedang dibaca', 'Belum dibaca', 'Selesai']

function matchesStatus(book: Book, status: StatusFilter): boolean {
  if (status === 'Semua') return true
  if (status === 'Sedang dibaca') return Boolean(book.position) && book.percent < 100
  if (status === 'Belum dibaca') return !book.position
  return book.percent === 100
}

export function RakBuku({ books, open, details, upload }: Props) {
  const [query, setQuery] = useState('')
  const [status, setStatus] = useState<StatusFilter>('Semua')
  const [format, setFormat] = useState<FormatFilter>('Semua')
  const [sort, setSort] = useState<SortOption>('Terakhir dibaca')
  const [view, setView] = useState<ViewMode>('grid')

  const counts = useMemo(
    () => ({
      Semua: books.length,
      'Sedang dibaca': books.filter((b) => Boolean(b.position) && b.percent < 100).length,
      'Belum dibaca': books.filter((b) => !b.position).length,
      Selesai: books.filter((b) => b.percent === 100).length,
    }),
    [books],
  )

  const spotlight = useMemo(() => {
    const active = books.find((b) => Boolean(b.position) && b.percent < 100)
    return active ?? books[0] ?? null
  }, [books])

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    const items = books.filter((b) => {
      if (!matchesStatus(b, status)) return false
      if (format === 'PDF' && b.format !== 'pdf') return false
      if (format === 'EPUB' && b.format !== 'epub') return false
      if (q && ![b.title, b.author, b.fileName].join(' ').toLowerCase().includes(q)) return false
      return true
    })

    const sorted = [...items]
    if (sort === 'Judul') {
      sorted.sort((a, b) => a.title.localeCompare(b.title, 'id'))
    } else if (sort === 'Progres tertinggi') {
      sorted.sort((a, b) => b.percent - a.percent || b.addedAt - a.addedAt)
    } else if (sort === 'Baru ditambah') {
      sorted.sort((a, b) => b.addedAt - a.addedAt)
    }
    return sorted
  }, [books, query, status, format, sort])

  const isFiltering = Boolean(query.trim()) || status !== 'Semua' || format !== 'Semua'

  if (!books.length) {
    return (
      <section className="rak-empty">
        <div className="rak-empty-art">
          <img src="/baca.webp" alt="Aksa sedang membaca" />
        </div>
        <div className="rak-empty-copy">
          <span className="rak-kicker">PERPUSTAKAAN PRIBADI</span>
          <h2>Rak bukumu masih menunggu koleksi pertama</h2>
          <p>
            Tambahkan buku PDF atau EPUB tanpa DRM langsung dari perangkatmu. Semuanya tersimpan
            aman di browser dan siap dibaca kapan saja secara offline.
          </p>
          <div className="rak-empty-pills">
            <span>
              <BookOpen size={14} /> PDF &amp; EPUB
            </span>
            <span>
              <HardDrive size={14} /> 100% Offline
            </span>
            <span>
              <Sparkles size={14} /> Tanya Aksa
            </span>
          </div>
          <button className="primary rak-cta" onClick={upload}>
            <CloudUpload size={18} />
            Tambah buku pertamamu
          </button>
        </div>
      </section>
    )
  }

  return (
    <div className="rak-shell">
      {!isFiltering && spotlight && (
        <section className="rak-spotlight" aria-label="Lanjutkan membaca">
          <button
            type="button"
            className="rak-spot-cover"
            onClick={() => open(spotlight.id, true)}
            aria-label={'Buka ' + spotlight.title}
          >
            <Cover book={spotlight} />
          </button>
          <div className="rak-spot-body">
            <span className="rak-kicker">
              ✦ {spotlight.position && spotlight.percent < 100 ? 'LANJUTKAN MEMBACA' : 'PILIHAN DI RAKMU'}
            </span>
            <h2>{spotlight.title}</h2>
            <p className="rak-spot-meta">
              <span>{spotlight.author || 'Penulis belum diisi'}</span>
              <i>·</i>
              <span>{spotlight.format.toUpperCase()}</span>
              <i>·</i>
              <span>
                {spotlight.total} {spotlight.format === 'pdf' ? 'halaman' : 'bab'}
              </span>
              <i>·</i>
              <span>{formatBytes(spotlight.bytes)}</span>
            </p>
            <div className="rak-spot-progress">
              <div className="row between">
                <small>
                  {spotlight.position
                    ? `Terakhir di ${locationOf(spotlight, spotlight.position.num)}`
                    : 'Belum mulai dibaca'}
                </small>
                <strong>{spotlight.percent}%</strong>
              </div>
              <div className="rak-bar" aria-hidden="true">
                <span style={{ width: spotlight.percent + '%' }} />
              </div>
            </div>
            <div className="rak-spot-actions">
              <button
                type="button"
                className="primary rak-cta"
                onClick={() => open(spotlight.id, true)}
              >
                <BookOpen size={17} />
                {spotlight.position ? 'Lanjut baca' : 'Mulai baca'}
                <ArrowRight size={16} />
              </button>
              <button
                type="button"
                className="secondary"
                onClick={() => details(spotlight)}
              >
                Detail buku
              </button>
            </div>
          </div>
        </section>
      )}

      <section className="rak-toolbar" aria-label="Pencarian dan penyaringan buku">
        <div className="rak-search-row">
          <div className="rak-search">
            <Search size={18} />
            <input
              aria-label="Cari judul atau penulis"
              placeholder="Cari judul, penulis, atau nama berkas…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            {query && (
              <button
                type="button"
                className="rak-clear"
                aria-label="Hapus pencarian"
                onClick={() => setQuery('')}
              >
                <X size={15} />
              </button>
            )}
          </div>

          <div className="rak-controls">
            <div className="rak-segment" role="group" aria-label="Format buku">
              {(['Semua', 'PDF', 'EPUB'] as FormatFilter[]).map((fmt) => (
                <button
                  key={fmt}
                  type="button"
                  aria-pressed={format === fmt}
                  onClick={() => setFormat(fmt)}
                >
                  {fmt}
                </button>
              ))}
            </div>

            <label className="rak-sort">
              <ArrowDownWideNarrow size={16} />
              <select
                aria-label="Urutkan"
                value={sort}
                onChange={(e) => setSort(e.target.value as SortOption)}
              >
                <option>Terakhir dibaca</option>
                <option>Judul</option>
                <option>Progres tertinggi</option>
                <option>Baru ditambah</option>
              </select>
            </label>

            <div className="rak-view-toggle" role="group" aria-label="Tampilan rak">
              <button
                type="button"
                aria-label="Tampilan grid rak"
                title="Tampilan grid rak"
                aria-pressed={view === 'grid'}
                onClick={() => setView('grid')}
              >
                <LayoutGrid size={17} />
              </button>
              <button
                type="button"
                aria-label="Tampilan daftar"
                title="Tampilan daftar"
                aria-pressed={view === 'list'}
                onClick={() => setView('list')}
              >
                <List size={17} />
              </button>
            </div>
          </div>
        </div>

        <div className="rak-chips" role="group" aria-label="Status baca">
          {STATUS_OPTIONS.map((opt) => (
            <button
              key={opt}
              type="button"
              className="rak-chip"
              aria-pressed={status === opt}
              onClick={() => setStatus(opt)}
            >
              <span>{opt}</span>
              <small>{counts[opt]}</small>
            </button>
          ))}
        </div>
      </section>

      {!filtered.length ? (
        <div className="rak-no-match">
          <p>Tidak ada buku yang cocok dengan pencarian atau filter saat ini.</p>
          <button
            type="button"
            className="secondary"
            onClick={() => {
              setQuery('')
              setStatus('Semua')
              setFormat('Semua')
            }}
          >
            Tampilkan semua buku
          </button>
        </div>
      ) : view === 'grid' ? (
        <div className="rak-grid">
          {filtered.map((b) => {
            const done = b.percent === 100
            return (
              <article key={b.id} className="rak-card">
                <div className="rak-stage">
                  <span className="rak-fmt">{b.format.toUpperCase()}</span>
                  {done ? (
                    <span className="rak-pct done">
                      <Check size={12} /> Tamat
                    </span>
                  ) : b.percent > 0 ? (
                    <span className="rak-pct">{b.percent}%</span>
                  ) : null}
                  <button
                    type="button"
                    className="rak-cover-btn"
                    onClick={() => open(b.id)}
                  >
                    <Cover book={b} />
                    <span className="rak-hover-pill" aria-hidden="true">
                      <BookOpen size={14} />
                      {b.position ? 'Lanjut baca' : 'Buka buku'}
                    </span>
                  </button>
                  <div className="rak-wood-ledge" aria-hidden="true" />
                </div>

                <div className="rak-card-body">
                  <div className="rak-title-row">
                    <button
                      type="button"
                      className="rak-title-btn"
                      onClick={() => open(b.id)}
                    >
                      {b.title}
                    </button>
                    <button
                      type="button"
                      className="icon rak-more"
                      aria-label={'Detail ' + b.title}
                      onClick={() => details(b)}
                    >
                      <Ellipsis size={18} />
                    </button>
                  </div>
                  <small className="rak-author">{b.author || 'Koleksi lokal'}</small>

                  <div className="rak-card-foot">
                    <div className="rak-bar thin" aria-hidden="true">
                      <span
                        className={done ? 'done' : ''}
                        style={{ width: b.percent + '%' }}
                      />
                    </div>
                    <div className="row between rak-meta-line">
                      <small>
                        {b.position
                          ? `${locationOf(b, b.position.num)} / ${b.total}`
                          : `${b.total} ${b.format === 'pdf' ? 'halaman' : 'bab'}`}
                      </small>
                      <small className="rak-size">
                        <HardDrive size={11} />
                        {formatBytes(b.bytes)}
                      </small>
                    </div>
                  </div>
                </div>
              </article>
            )
          })}

          {!isFiltering && (
            <button type="button" className="rak-add-card" onClick={upload}>
              <span className="rak-add-icon">
                <Plus size={26} />
              </span>
              <strong>Tambah buku baru</strong>
              <small>PDF atau EPUB · tersimpan offline di perangkat</small>
            </button>
          )}
        </div>
      ) : (
        <div className="rak-list">
          {filtered.map((b) => {
            const done = b.percent === 100
            return (
              <article key={b.id} className="rak-list-row">
                <button
                  type="button"
                  className="rak-list-thumb"
                  onClick={() => open(b.id)}
                  aria-label={'Buka ' + b.title}
                >
                  <Cover book={b} />
                </button>
                <div className="rak-list-info">
                  <div className="rak-list-top">
                    <button
                      type="button"
                      className="rak-title-btn"
                      onClick={() => open(b.id)}
                    >
                      {b.title}
                    </button>
                    <span className="rak-fmt inline">{b.format.toUpperCase()}</span>
                  </div>
                  <small className="rak-author">
                    {b.author || 'Koleksi lokal'} · {b.total}{' '}
                    {b.format === 'pdf' ? 'halaman' : 'bab'} · {formatBytes(b.bytes)}
                  </small>
                  <div className="rak-list-prog">
                    <div className="rak-bar thin" aria-hidden="true">
                      <span className={done ? 'done' : ''} style={{ width: b.percent + '%' }} />
                    </div>
                    <small>{done ? 'Tamat 100%' : `${b.percent}%`}</small>
                  </div>
                </div>
                <div className="rak-list-actions">
                  <button
                    type="button"
                    className="secondary rak-open-sm"
                    onClick={() => open(b.id)}
                  >
                    <BookOpen size={15} />
                    {b.position ? 'Lanjut' : 'Buka'}
                  </button>
                  <button
                    type="button"
                    className="icon rak-more"
                    aria-label={'Detail ' + b.title}
                    onClick={() => details(b)}
                  >
                    <Ellipsis size={18} />
                  </button>
                </div>
              </article>
            )
          })}
        </div>
      )}
    </div>
  )
}
