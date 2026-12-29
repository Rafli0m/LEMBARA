'use client'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Send, WifiOff } from 'lucide-react'
import { askAksa, fetchAksaStatus } from '@/lib/aksa'
import { clearMessages, listMessages, saveMessage } from '@/lib/storage'
import type { Detail, Message, ModelInfo, Position, Spot } from '@/lib/types'
import { locationOf, reason } from './common'

const ACCESS_CODE_KEY = 'lembara:aksa:code'

type Props = {
  book: Detail
  position: Position
  offline: boolean
  go: (spot: Spot) => void
}

export function Chat({ book, position, offline, go }: Props) {
  const [messages, setMessages] = useState<Message[]>([])
  const [model, setModel] = useState<ModelInfo>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [question, setQuestion] = useState('')
  const [accessCode, setAccessCode] = useState(() => {
    try {
      return localStorage.getItem(ACCESS_CODE_KEY) ?? ''
    } catch {
      return ''
    }
  })
  const request = useRef<AbortController | null>(null)
  const end = useRef<HTMLDivElement>(null)

  const loadHistory = useCallback(async () => {
    const items = await listMessages(book.id, position.num)
    setMessages(items)
  }, [book.id, position.num])

  const loadStatus = useCallback(async () => {
    if (offline) {
      setModel({ configured: false, ready: false, label: 'Sedang offline' })
      return
    }
    try {
      setModel(await fetchAksaStatus())
    } catch {
      setModel({ configured: false, ready: false, label: 'Server AI tidak terjangkau' })
    }
  }, [offline])

  useEffect(() => {
    void loadHistory()
    void loadStatus()
    return () => request.current?.abort()
  }, [loadHistory, loadStatus])

  const lastMessage = messages.at(-1)?.id
  useEffect(() => {
    end.current?.scrollIntoView({ block: 'nearest' })
  }, [lastMessage, busy])

  const ready = !offline && Boolean(model?.ready) && book.hasText

  async function ask(q: string) {
    const trimmed = q.trim()
    if (!trimmed || busy || !ready) return
    const ctrl = (request.current = new AbortController())
    setBusy(true)
    setError('')
    setQuestion(trimmed)
    try {
      const result = await askAksa({
        book,
        position,
        question: trimmed,
        history: messages,
        accessCode: model?.requiresCode ? accessCode : undefined,
        signal: ctrl.signal,
      })
      if (ctrl.signal.aborted) return
      const saved = await saveMessage({
        bookId: book.id,
        question: trimmed,
        answer: result.answer,
        refs: result.refs,
        limitNum: position.num,
      })
      setMessages((old) => [...old, saved])
      setQuestion('')
    } catch (err) {
      if (!ctrl.signal.aborted) setError(reason(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="chat">
      <small>
        {model?.label || 'Memeriksa Aksa…'} · Batas baca: {locationOf(book, position.num)}
      </small>
      {offline ? (
        <div className="offline-card">
          <small className="row">
            <WifiOff size={15} />
            Tanya Aksa membutuhkan koneksi internet ke Gemini API. Riwayat lama tetap bisa dibaca di bawah.
          </small>
        </div>
      ) : !book.hasText ? (
        <div className="offline-card">
          <small>
            PDF ini tidak memiliki lapisan teks (kemungkinan hasil pindai/gambar), jadi Aksa belum bisa membaca isinya.
          </small>
        </div>
      ) : model && !model.configured ? (
        <div className="offline-card">
          <small>
            Tanya Aksa belum aktif. Tambahkan <code>GEMINI_API_KEY</code> di pengaturan Environment Variables Vercel (atau <code>.env.local</code>) untuk mengaktifkan Aksa dengan Gemini API.
          </small>
        </div>
      ) : null}

      {model?.requiresCode && !offline && (
        <label>
          Kode akses Aksa
          <input
            type="password"
            value={accessCode}
            placeholder="Masukkan kode akses"
            onChange={(e) => {
              const v = e.target.value
              setAccessCode(v)
              try {
                if (v) localStorage.setItem(ACCESS_CODE_KEY, v)
                else localStorage.removeItem(ACCESS_CODE_KEY)
              } catch {
                // Abaikan error penyimpanan kode.
              }
            }}
          />
        </label>
      )}

      <div className="history">
        <p className="bubble">
          Hai, aku Aksa. Aku hanya membaca sampai {locationOf(book, position.num).toLowerCase()} supaya bebas spoiler. Bagian mana yang ingin kamu ingat lagi?
        </p>
        {messages.map((m) => (
          <div key={m.id}>
            <p className="bubble mine">{m.question}</p>
            <div className="bubble">
              {m.answer}
              {m.refs.length > 0 && (
                <div>
                  {m.refs.map((r) => (
                    <button className="citation" key={r.num + '-' + r.anchor} onClick={() => go(r)}>
                      {locationOf(book, r.num)}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        ))}
        {busy && (
          <p className="typing" role="status">
            Aksa sedang membaca…
          </p>
        )}
        <div ref={end} />
      </div>

      {error && (
        <div>
          <p role="alert">{error}</p>
          <button className="link" onClick={() => void loadStatus()}>
            Periksa ulang
          </button>
        </div>
      )}

      {ready && (
        <div className="suggest">
          {[
            'Apa yang terjadi terakhir kali?',
            'Siapa tokoh utama sejauh ini?',
            'Ringkas sampai sini',
          ].map((q) => (
            <button disabled={busy} key={q} onClick={() => void ask(q)}>
              {q}
            </button>
          ))}
        </div>
      )}

      <form
        className="row"
        onSubmit={(e) => {
          e.preventDefault()
          void ask(question)
        }}
      >
        <input
          className="w-full"
          aria-label="Pertanyaan"
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          placeholder={ready ? 'Tanya tentang buku ini…' : 'Tanya Aksa belum tersedia'}
          maxLength={500}
          disabled={!ready || busy}
        />
        <button className="primary" aria-label="Kirim" disabled={!ready || busy || !question.trim()}>
          <Send size={17} />
        </button>
      </form>

      {!!messages.length && (
        <button
          className="danger"
          disabled={busy}
          onClick={async () => {
            if (confirm('Hapus riwayat tanya jawab buku ini?')) {
              await clearMessages(book.id)
              setMessages([])
            }
          }}
        >
          Hapus riwayat
        </button>
      )}
    </div>
  )
}
