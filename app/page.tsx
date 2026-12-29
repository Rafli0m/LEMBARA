'use client'
import { useCallback, useEffect, useState } from 'react'
import {
  ArrowUpRight,
  Check,
  CloudUpload,
  Compass,
  Download,
  HardDrive,
  House,
  LibraryBig,
  MonitorDown,
  Settings2,
  Trash2,
  WifiOff,
} from 'lucide-react'
import type { CatalogBook } from '@/lib/catalog'
import { parseBookFile, type ImportProgress } from '@/lib/parser'
import {
  deleteBook,
  formatBytes,
  getBookFile,
  isStandaloneApp,
  listBooks,
  registerOfflineWorker,
  saveImportedBook,
  updateBookMeta,
  type InstallPromptEvent,
} from '@/lib/storage'
import type { Book } from '@/lib/types'
import { Dialog, Logo, reason } from './common'
import { Perangkat } from './device'
import { Jelajahi } from './explore'
import Reader from './reader'
import { RakBuku } from './shelf'
import { Showcase } from './showcase'

const tabs = ['Beranda', 'Rak Buku', 'Jelajahi', 'Perangkat']
const tabIcons = [House, LibraryBig, Compass, Settings2]
const NAME_KEY = 'lembara:local:name'

type Modal = 'Tambah buku' | 'Detail buku' | 'Hapus buku' | 'Aplikasi & Offline'

export default function Home() {
  const [books, setBooks] = useState<Book[] | null>(null)
  const [tab, setTab] = useState(0)
  const [category, setCategory] = useState(0)
  const [newBook, setNewBook] = useState<string>()
  const [modal, setModal] = useState<Modal>()
  const [chosen, setChosen] = useState('')
  const [reader, setReader] = useState('')
  const [skipCover, setSkipCover] = useState(false)
  const [busy, setBusy] = useState(false)
  const [importState, setImportState] = useState<ImportProgress | null>(null)
  const [catalogBusyId, setCatalogBusyId] = useState<string | null>(null)
  const [catalogProgress, setCatalogProgress] = useState<ImportProgress | null>(null)
  const [catalogError, setCatalogError] = useState<{
    message: string
    externalUrl?: string
  } | null>(null)
  const [issue, setIssue] = useState('')
  const [error, setError] = useState('')
  const [swReady, setSwReady] = useState<boolean>()
  const [offline, setOffline] = useState(false)
  const [installPrompt, setInstallPrompt] = useState<InstallPromptEvent | null>(null)
  const [appInstalled, setAppInstalled] = useState(false)
  const [installingApp, setInstallingApp] = useState(false)
  const [readerName, setReaderName] = useState('Pembaca')

  const refresh = useCallback(async () => {
    try {
      const items = await listBooks()
      setBooks(items)
      setError('')
    } catch (e) {
      setBooks([])
      setError(reason(e))
    }
  }, [])

  function open(id: string, skip = false) {
    setNewBook(undefined)
    if (id) setCategory(0)
    setSkipCover(skip)
    window.history.replaceState(null, '', id ? '#baca/' + id : window.location.pathname)
    setReader(id)
  }

  useEffect(() => {
    try {
      const savedName = localStorage.getItem(NAME_KEY)?.trim()
      if (savedName) setReaderName(savedName)
    } catch {
      // Abaikan localStorage error.
    }
    setOffline(!navigator.onLine)
    setAppInstalled(isStandaloneApp())

    const media = window.matchMedia('(display-mode: standalone)')
    const syncDisplay = () => setAppInstalled(isStandaloneApp())
    const onBeforeInstall = (event: Event) => {
      event.preventDefault()
      setInstallPrompt(event as InstallPromptEvent)
    }
    const onAppInstalled = () => {
      setInstallPrompt(null)
      setAppInstalled(true)
    }
    const onOnline = () => setOffline(false)
    const onOffline = () => setOffline(true)

    window.addEventListener('beforeinstallprompt', onBeforeInstall)
    window.addEventListener('appinstalled', onAppInstalled)
    window.addEventListener('online', onOnline)
    window.addEventListener('offline', onOffline)
    media.addEventListener?.('change', syncDisplay)

    const id = location.hash.split('#baca/')[1]
    if (id && /^[a-f0-9-]{36}$/.test(id)) setReader(id)
    void refresh()

    let attempt = 0
    const prepare = () => {
      const n = ++attempt
      void registerOfflineWorker().then((ready) => {
        if (n === attempt) setSwReady(ready)
      })
    }
    prepare()
    window.addEventListener('online', prepare)
    navigator.serviceWorker?.addEventListener('controllerchange', prepare)

    return () => {
      attempt++
      window.removeEventListener('beforeinstallprompt', onBeforeInstall)
      window.removeEventListener('appinstalled', onAppInstalled)
      window.removeEventListener('online', onOnline)
      window.removeEventListener('offline', onOffline)
      window.removeEventListener('online', prepare)
      navigator.serviceWorker?.removeEventListener('controllerchange', prepare)
      media.removeEventListener?.('change', syncDisplay)
    }
  }, [refresh])

  function show(m?: Modal, b?: Book) {
    setIssue('')
    setImportState(null)
    setModal(m)
    if (b) setChosen(b.id)
  }

  async function handleInstallApp() {
    if (!installPrompt || installingApp) return
    setInstallingApp(true)
    try {
      await installPrompt.prompt()
      const choice = await installPrompt.userChoice
      if (choice.outcome === 'accepted') setAppInstalled(true)
    } catch {
      // Abaikan jika pemasangan dibatalkan.
    } finally {
      setInstallPrompt(null)
      setInstallingApp(false)
    }
  }

  async function importFile(file?: File) {
    if (!file || busy) return
    setBusy(true)
    setIssue('')
    setImportState({ stage: 'Memulai…', percent: 2 })
    try {
      const parsed = await parseBookFile(file, setImportState)
      setImportState({ stage: 'Menyimpan ke perangkat…', percent: 98 })
      await saveImportedBook(parsed)
      setImportState({ stage: 'Selesai', percent: 100 })
      show()
      setTab(0)
      setCategory(0)
      setNewBook(parsed.detail.id)
      await refresh()
    } catch (err) {
      setIssue(reason(err))
    } finally {
      setBusy(false)
      setImportState(null)
    }
  }

  async function importCatalogBook(item: CatalogBook, openImmediately: boolean) {
    if (catalogBusyId || busy) return
    const existing = books?.find((b) => b.sourceId === item.catalogId)
    if (existing) {
      if (openImmediately) open(existing.id, true)
      return
    }
    setCatalogBusyId(item.catalogId)
    setCatalogError(null)
    setCatalogProgress({ stage: 'Mengunduh buku…', percent: 10 })
    try {
      const bookUrl =
        '/api/catalog/book?source=' +
        encodeURIComponent(item.source) +
        '&key=' +
        encodeURIComponent(item.sourceKey)
      const [bookRes, coverBlob] = await Promise.all([
        fetch(bookUrl),
        item.coverUrl
          ? fetch(item.coverUrl)
              .then((r) => (r.ok ? r.blob() : null))
              .catch(() => null)
          : Promise.resolve(null),
      ])
      if (!bookRes.ok) {
        const errData = (await bookRes.json().catch(() => ({}))) as {
          error?: string
          externalUrl?: string
        }
        setCatalogError({
          message: errData.error || 'Buku belum bisa diunduh saat ini.',
          externalUrl: errData.externalUrl || item.externalUrl,
        })
        return
      }
      const detectedFormat =
        bookRes.headers.get('x-lembara-format') === 'pdf' ||
        bookRes.headers.get('content-type')?.includes('pdf')
          ? 'pdf'
          : 'epub'
      setCatalogProgress({
        stage: detectedFormat === 'pdf' ? 'Membaca berkas PDF…' : 'Membaca berkas EPUB…',
        percent: 38,
      })
      const blob = await bookRes.blob()
      const file = new File([blob], `${item.title}.${detectedFormat}`, {
        type: detectedFormat === 'pdf' ? 'application/pdf' : 'application/epub+zip',
      })
      const parsed = await parseBookFile(
        file,
        (p) =>
          setCatalogProgress({
            stage: p.stage,
            percent: Math.min(96, 40 + Math.round(p.percent * 0.56)),
          }),
        {
          sourceId: item.catalogId,
          title: item.title,
          author: item.author,
          coverBlob,
        },
      )
      setCatalogProgress({ stage: 'Menyimpan ke perangkat…', percent: 98 })
      await saveImportedBook(parsed)
      await refresh()
      if (openImmediately) open(parsed.detail.id, true)
    } catch (err) {
      setCatalogError({ message: reason(err), externalUrl: item.externalUrl })
    } finally {
      setCatalogBusyId(null)
      setCatalogProgress(null)
    }
  }

  async function downloadOriginal(book: Book) {
    const file = await getBookFile(book.id)
    if (!file) {
      setIssue('Berkas asli tidak ditemukan.')
      return
    }
    const url = URL.createObjectURL(file.blob)
    const a = document.createElement('a')
    a.href = url
    a.download = file.fileName || book.title + '.' + book.format
    document.body.append(a)
    a.click()
    a.remove()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  if (books === null) {
    return (
      <main className="splash">
        <Logo />
        <p>Membuka rak pribadimu…</p>
      </main>
    )
  }

  if (reader) {
    return (
      <Reader
        key={reader}
        id={reader}
        skipCover={skipCover}
        offline={offline}
        close={() => {
          open('')
          void refresh()
        }}
      />
    )
  }

  const totalBytes = books.reduce((sum, b) => sum + b.bytes, 0)
  const readingCount = books.filter((b) => Boolean(b.position) && b.percent < 100).length
  const finishedCount = books.filter((b) => b.percent === 100).length
  const selected = books.find((b) => b.id === chosen)

  function visit(index: number) {
    setNewBook(undefined)
    setTab(index)
    setError('')
    window.scrollTo({ top: 0 })
  }

  const webStatus = (
    <small role="status">
      {swReady === undefined
        ? 'Menyiapkan aplikasi untuk akses offline…'
        : swReady
          ? 'Aplikasi siap dibuka offline tanpa internet.'
          : 'Akses offline belum aktif. Muat ulang melalui HTTPS atau localhost.'}
    </small>
  )

  const header = (
    <header className="room-header">
      <button className="brand" onClick={() => visit(0)} aria-label="Beranda Lembara">
        <Logo />
      </button>
      <nav aria-label="Menu utama">
        {tabs.map((name, index) => {
          const Icon = tabIcons[index]
          return (
            <button
              key={name}
              className={tab === index ? 'chosen' : ''}
              aria-current={tab === index ? 'page' : undefined}
              onClick={() => visit(index)}
            >
              {tab !== 0 && <Icon size={16} aria-hidden="true" />}
              <span>{name}</span>
            </button>
          )
        })}
      </nav>
      <div className="room-actions">
        {installPrompt && !appInstalled && (
          <button
            className="install-header-btn"
            aria-label="Pasang aplikasi"
            title="Pasang aplikasi Lembara di perangkat ini"
            disabled={installingApp}
            onClick={() => void handleInstallApp()}
          >
            <MonitorDown size={17} />
            <span>{installingApp ? 'Menyiapkan…' : 'Pasang aplikasi'}</span>
          </button>
        )}
        <button
          className="icon relative"
          aria-label="Aplikasi & Offline"
          title={offline ? 'Mode offline aktif' : 'Status aplikasi & penyimpanan lokal'}
          onClick={() => show('Aplikasi & Offline')}
        >
          {offline ? <WifiOff /> : <HardDrive />}
          <i className={'dot ' + (offline ? 'offline-dot-on' : 'offline-dot-ready')} />
        </button>
        <button className="capsule" onClick={() => show('Tambah buku')}>
          Tambah buku
          <span>
            <ArrowUpRight />
          </span>
        </button>
      </div>
    </header>
  )

  const statusBanner = offline ? (
    <div className="offline-bar" role="status">
      <div className="offline-bar-inner">
        <span className="row">
          <WifiOff size={15} />
          Sedang offline · Semua bukumu tetap bisa ditambah dan dibaca dari perangkat
        </span>
        <div className="row">
          <button type="button" className="offline-bar-btn" onClick={() => show('Aplikasi & Offline')}>
            Penyimpanan ({books.length})
          </button>
        </div>
      </div>
    </div>
  ) : null

  return (
    <>
      {tab === 0 ? (
        <Showcase
          key={newBook}
          initialBook={newBook}
          books={books}
          readerName={readerName}
          header={header}
          banner={statusBanner}
          open={open}
          details={(b) => show('Detail buku', b)}
          upload={() => show('Tambah buku')}
          explore={() => visit(2)}
          filter={category}
          setFilter={setCategory}
        />
      ) : tab === 2 ? (
        <div className="nf-page">
          <Jelajahi
            books={books}
            header={header}
            banner={statusBanner}
            offline={offline}
            busyId={catalogBusyId}
            busyState={catalogProgress}
            errorMessage={catalogError?.message ?? ''}
            errorExternalUrl={catalogError?.externalUrl}
            onClearError={() => setCatalogError(null)}
            onReadCatalog={(item, openAfter) => void importCatalogBook(item, openAfter)}
            onOpenExisting={(id) => open(id, true)}
            globalError={error}
            onRetryGlobal={() => void refresh()}
          />
        </div>
      ) : (
        <section className="room-banner rak-banner">
          {header}
          {statusBanner}
          <div className="banner-title wrap">
            <div className="banner-copy">
              <span className="banner-kicker">
                {tab === 1 ? 'KOLEKSI LOKAL · 100% OFFLINE' : 'PENGATURAN & APLIKASI'}
              </span>
              <h1>{tabs[tab]}</h1>
            </div>
            {tab === 1 ? (
              <div className="banner-stats" aria-label="Ringkasan koleksi">
                <div className="banner-stat">
                  <strong>{books.length}</strong>
                  <small>Total buku</small>
                </div>
                <div className="banner-stat">
                  <strong>{readingCount}</strong>
                  <small>Dibaca</small>
                </div>
                <div className="banner-stat">
                  <strong>{finishedCount}</strong>
                  <small>Tamat</small>
                </div>
                <div className="banner-stat">
                  <strong>{formatBytes(totalBytes)}</strong>
                  <small>Tersimpan</small>
                </div>
              </div>
            ) : (
              <div className="banner-stats" aria-label="Ringkasan perangkat">
                <div className="banner-stat">
                  <strong>{appInstalled ? 'Terpasang' : installPrompt ? 'Siap' : 'Web'}</strong>
                  <small>Aplikasi</small>
                </div>
                <div className="banner-stat">
                  <strong>{offline ? 'Offline' : swReady ? 'Siap' : 'Memuat'}</strong>
                  <small>Akses luring</small>
                </div>
                <div className="banner-stat">
                  <strong>{books.length}</strong>
                  <small>Koleksi buku</small>
                </div>
              </div>
            )}
          </div>
        </section>
      )}

      {((tab !== 0 && tab !== 2) || (tab === 0 && error)) && (
        <main className="wrap library rak-main">
          {error && (
            <div className="row">
              <p role="alert">{error}</p>
              <button className="link" onClick={() => void refresh()}>
                Coba lagi
              </button>
            </div>
          )}

          {tab === 1 && (
            <RakBuku
              books={books}
              open={open}
              details={(b) => show('Detail buku', b)}
              upload={() => show('Tambah buku')}
            />
          )}

          {tab === 3 && (
            <Perangkat
              readerName={readerName}
              onSaveName={(val) => {
                setReaderName(val)
                try {
                  localStorage.setItem(NAME_KEY, val)
                } catch {
                  // Abaikan error penyimpanan.
                }
              }}
              swReady={swReady}
              offline={offline}
              canInstall={Boolean(installPrompt)}
              appInstalled={appInstalled}
              installingApp={installingApp}
              onInstall={() => void handleInstallApp()}
            />
          )}
        </main>
      )}

      {modal && (
        <Dialog
          title={modal}
          close={() => {
            if (!busy) show()
          }}
        >
          {issue && <p role="alert">{issue}</p>}

          {modal === 'Tambah buku' && (
            <label
              className="drop"
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault()
                void importFile(e.dataTransfer.files[0])
              }}
            >
              <CloudUpload size={38} />
              Tarik ke sini atau pilih berkas
              <small>PDF atau EPUB tanpa DRM · diproses 100% di browser (maks. 100 MB)</small>
              <input
                type="file"
                accept=".pdf,.epub,application/pdf,application/epub+zip"
                disabled={busy}
                onChange={(e) => void importFile(e.target.files?.[0])}
              />
              {busy && importState && (
                <>
                  <small>{importState.stage}</small>
                  <progress value={importState.percent} max={100} />
                  {importState.percent}%
                </>
              )}
            </label>
          )}

          {modal === 'Aplikasi & Offline' && (
            <div className="grid gap-4">
              <div className="offline-card">
                <div className="row between">
                  <strong className="row">
                    {offline ? <WifiOff size={17} /> : <HardDrive size={17} />}
                    {offline ? 'Sedang offline' : 'Penyimpanan perangkat'}
                  </strong>
                  <small>
                    {books.length} buku · {formatBytes(totalBytes)}
                  </small>
                </div>
                {webStatus}
                <small>
                  Semua bukumu tersimpan langsung di IndexedDB perangkat ini dan bisa dibuka kembali
                  kapan saja tanpa koneksi internet.
                </small>
              </div>
              <div className="offline-card">
                <div className="row between">
                  <strong className="row">
                    <MonitorDown size={17} />
                    Aplikasi di perangkat
                  </strong>
                  {appInstalled && (
                    <small className="row offline-ready-text">
                      <Check size={14} />
                      Terpasang
                    </small>
                  )}
                </div>
                {appInstalled ? (
                  <small>Lembara sudah terpasang sebagai aplikasi di perangkat ini.</small>
                ) : installPrompt ? (
                  <>
                    <small>
                      Pasang Lembara di jendela aplikasi sendiri agar bisa dibuka langsung dari desktop
                      atau Start Menu.
                    </small>
                    <button
                      type="button"
                      className="primary"
                      disabled={installingApp}
                      onClick={() => void handleInstallApp()}
                    >
                      <MonitorDown size={16} />
                      {installingApp ? 'Menyiapkan pemasangan…' : 'Pasang aplikasi'}
                    </button>
                  </>
                ) : (
                  <small>
                    Untuk memasang sebagai aplikasi, klik ikon pasang di kanan kolom alamat Chrome/Edge
                    atau menu Bagikan → Tambah ke Layar Utama (iOS/Safari).
                  </small>
                )}
              </div>
            </div>
          )}

          {selected && modal === 'Detail buku' && (
            <>
              <p>
                {selected.format.toUpperCase()} · {selected.total}{' '}
                {selected.format === 'pdf' ? 'halaman' : 'bab'} · {formatBytes(selected.bytes)}
              </p>
              <button
                className="primary"
                onClick={() => {
                  show()
                  open(selected.id)
                }}
              >
                {selected.position ? 'Lanjut baca' : 'Buka buku'}
              </button>
              <button
                type="button"
                className="secondary"
                onClick={() => void downloadOriginal(selected)}
              >
                <Download size={17} />
                Unduh file asli
              </button>
              <form
                className="grid gap-3"
                onSubmit={async (e) => {
                  e.preventDefault()
                  const fd = new FormData(e.currentTarget)
                  await updateBookMeta(selected.id, {
                    title: String(fd.get('title') ?? ''),
                    author: String(fd.get('author') ?? ''),
                  })
                  show()
                  await refresh()
                }}
              >
                <label>
                  Judul
                  <input required name="title" maxLength={200} defaultValue={selected.title} />
                </label>
                <label>
                  Penulis
                  <input name="author" maxLength={150} defaultValue={selected.author} />
                </label>
                <button className="secondary">Simpan perubahan</button>
              </form>
              <label>
                Ubah sampul
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={async (e) => {
                    const f = e.target.files?.[0]
                    if (!f) return
                    await updateBookMeta(selected.id, { coverBlob: f })
                    await refresh()
                  }}
                />
              </label>
              <button className="danger row" onClick={() => show('Hapus buku')}>
                <Trash2 size={16} />
                Hapus buku
              </button>
            </>
          )}

          {selected && modal === 'Hapus buku' && (
            <>
              <p>Hapus “{selected.title}” beserta penanda dan riwayat bacanya dari perangkat ini?</p>
              <button
                className="primary danger-bg"
                onClick={async () => {
                  await deleteBook(selected.id)
                  show()
                  await refresh()
                }}
              >
                Ya, hapus dari perangkat
              </button>
            </>
          )}
        </Dialog>
      )}
    </>
  )
}
