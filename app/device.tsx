'use client'
import { useEffect, useState } from 'react'
import {
  Check,
  Laptop,
  MonitorDown,
  Moon,
  Smartphone,
  Sun,
  SunMedium,
  Wifi,
  WifiOff,
} from 'lucide-react'

type Theme = 'paper' | 'sepia' | 'night'

const PREFS_KEY = 'lembara:local:prefs'

const THEME_OPTIONS: { id: Theme; label: string; desc: string; icon: React.ReactNode }[] = [
  { id: 'paper', label: 'Kertas', desc: 'Cerah alami', icon: <Sun size={16} /> },
  { id: 'sepia', label: 'Sepia', desc: 'Hangat sore', icon: <SunMedium size={16} /> },
  { id: 'night', label: 'Malam', desc: 'Temaram nyaman', icon: <Moon size={16} /> },
]

function readStoredTheme(): Theme {
  if (typeof window === 'undefined') return 'paper'
  try {
    const raw = localStorage.getItem(PREFS_KEY)
    if (!raw) return 'paper'
    const parsed = JSON.parse(raw) as { theme?: string; dark?: boolean }
    if (parsed.theme === 'paper' || parsed.theme === 'sepia' || parsed.theme === 'night') {
      return parsed.theme
    }
    if (parsed.dark) return 'night'
  } catch {
    // Abaikan jika localStorage tidak tersedia.
  }
  return 'paper'
}

type Props = {
  readerName: string
  onSaveName: (next: string) => void
  swReady?: boolean
  offline: boolean
  canInstall: boolean
  appInstalled: boolean
  installingApp: boolean
  onInstall: () => void
}

export function Perangkat({
  readerName,
  onSaveName,
  swReady,
  offline,
  canInstall,
  appInstalled,
  installingApp,
  onInstall,
}: Props) {
  const [nameInput, setNameInput] = useState(readerName)
  const [savedNotice, setSavedNotice] = useState(false)
  const [theme, setTheme] = useState<Theme>('paper')

  useEffect(() => {
    setNameInput(readerName)
  }, [readerName])

  useEffect(() => {
    setTheme(readStoredTheme())
  }, [])

  function pickTheme(next: Theme) {
    setTheme(next)
    try {
      const raw = localStorage.getItem(PREFS_KEY)
      const current = raw ? (JSON.parse(raw) as Record<string, unknown>) : {}
      localStorage.setItem(
        PREFS_KEY,
        JSON.stringify({ ...current, theme: next, dark: next === 'night' }),
      )
    } catch {
      // Abaikan kegagalan localStorage.
    }
  }

  return (
    <div className="dev-grid">
      <section className="dev-card dev-profile-card" aria-label="Personalisasi pembaca">
        <div className="dev-card-head">
          <div className="dev-avatar-wrap">
            <img src="/avatar.webp" alt="Aksa" />
          </div>
          <div>
            <span className="rak-kicker">PERSONALISASI</span>
            <h2>Halo, {nameInput.trim() || 'Pembaca'}!</h2>
            <p className="dev-sub">Atur sapaan di beranda dan suasana awal ruang bacamu.</p>
          </div>
        </div>

        <form
          className="dev-name-form"
          onSubmit={(e) => {
            e.preventDefault()
            const cleaned = nameInput.trim() || 'Pembaca'
            setNameInput(cleaned)
            onSaveName(cleaned)
            setSavedNotice(true)
            window.setTimeout(() => setSavedNotice(false), 2400)
          }}
        >
          <label htmlFor="dev-reader-name">Nama sapaan di beranda</label>
          <div className="dev-name-row">
            <input
              id="dev-reader-name"
              name="name"
              maxLength={32}
              value={nameInput}
              placeholder="Misal: Rafli"
              onChange={(e) => {
                setNameInput(e.target.value)
                if (savedNotice) setSavedNotice(false)
              }}
            />
            <button type="submit" className="primary dev-save-btn">
              {savedNotice ? (
                <>
                  <Check size={16} /> Tersimpan
                </>
              ) : (
                'Simpan'
              )}
            </button>
          </div>
        </form>

        <div className="dev-theme-block">
          <span className="dev-label">Tema bawaan ruang baca</span>
          <div className="dev-theme-grid" role="group" aria-label="Pilih tema bawaan ruang baca">
            {THEME_OPTIONS.map((t) => (
              <button
                key={t.id}
                type="button"
                className={'dev-theme-opt ' + t.id}
                aria-pressed={theme === t.id}
                onClick={() => pickTheme(t.id)}
              >
                <span className="dev-theme-swatch">{t.icon}</span>
                <strong>{t.label}</strong>
                <small>{t.desc}</small>
              </button>
            ))}
          </div>
        </div>
      </section>

      <section className="dev-card dev-app-card" aria-label="Aplikasi di perangkat">
        <div className="dev-app-hero">
          <img
            className="dev-app-icon"
            src="/icon-192.png"
            width={68}
            height={68}
            alt="Ikon Lembara"
          />
          <div className="dev-app-meta">
            <span className="rak-kicker">APLIKASI PERANGKAT</span>
            <h2>Lembara di Jendela Sendiri</h2>
            <div className="dev-badges">
              {appInstalled ? (
                <span className="dev-badge ok">
                  <Check size={13} /> Terpasang
                </span>
              ) : (
                <span className="dev-badge">
                  <MonitorDown size={13} /> {canInstall ? 'Siap dipasang' : 'Aplikasi Web'}
                </span>
              )}
              <span className={'dev-badge ' + (offline ? 'warn' : swReady ? 'ok' : '')}>
                {offline ? <WifiOff size={13} /> : <Wifi size={13} />}
                {offline
                  ? 'Mode offline'
                  : swReady === undefined
                    ? 'Menyiapkan offline…'
                    : swReady
                      ? 'Siap baca offline'
                      : 'Butuh HTTPS / localhost'}
              </span>
            </div>
          </div>
        </div>

        <p className="dev-desc">
          {appInstalled
            ? 'Lembara sudah terpasang di perangkat ini. Kamu bisa membukanya langsung dari desktop, Start Menu, atau layar utama kapan saja — bahkan saat tidak ada internet.'
            : 'Pasang Lembara sebagai aplikasi agar koleksi bukumu terbuka di jendela khusus tanpa bar alamat browser dan selalu siap dibaca tanpa internet.'}
        </p>

        {canInstall && !appInstalled && (
          <button
            type="button"
            className="primary rak-cta dev-install-cta"
            disabled={installingApp}
            onClick={onInstall}
          >
            <MonitorDown size={18} />
            {installingApp ? 'Menyiapkan pemasangan…' : 'Pasang aplikasi sekarang'}
          </button>
        )}

        <div className="dev-guides">
          <div className="dev-guide-item">
            <span className="dev-guide-icon">
              <Laptop size={17} />
            </span>
            <div>
              <strong>Laptop / PC (Chrome &amp; Edge)</strong>
              <small>
                Klik tombol <b>Pasang aplikasi</b> di atas atau ikon pasang di ujung kanan kolom alamat browser.
              </small>
            </div>
          </div>
          <div className="dev-guide-item">
            <span className="dev-guide-icon">
              <Smartphone size={17} />
            </span>
            <div>
              <strong>Ponsel (Android &amp; iOS)</strong>
              <small>
                Pilih menu browser → <b>Tambahkan ke Layar Utama</b> (atau tombol Bagikan di Safari).
              </small>
            </div>
          </div>
        </div>
      </section>
    </div>
  )
}
