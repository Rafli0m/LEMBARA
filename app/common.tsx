'use client'
import { useEffect, useRef, useState } from 'react'
import { BookOpen, X } from 'lucide-react'
import { getBookCover } from '@/lib/storage'
import type { Book } from '@/lib/types'

export function Logo() {
  return (
    <span className="logo">
      <svg viewBox="0 0 50 44" width="46" aria-hidden="true" fill="currentColor">
        <path d="M6 10Q16 11 23.5 20V38Q16 31 6 30ZM44 10Q34 11 26.5 20V38Q34 31 44 30Z" />
        <path d="M1 16v19q11 0 21 6Q12 33 4 33V16zm48 0v19q-11 0-21 6 10-8 18-8V16z" />
        <path fill="#ba5631" d="M25 0Q25 8 17 9Q25 10 25 18Q26 10 33 9Q26 8 25 0" />
      </svg>
      Lembara
    </span>
  )
}

export function Ornament() {
  return (
    <div className="ornament" aria-hidden="true">
      <i />✦<i />
    </div>
  )
}

export function Dialog({
  title,
  close,
  children,
}: {
  title: string
  close: () => void
  children: React.ReactNode
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const d = ref.current!
    d.showModal()
    return () => d.close()
  }, [])
  return (
    <dialog
      ref={ref}
      aria-label={title}
      onCancel={close}
      onClick={(e) => {
        if (e.target === ref.current) close()
      }}
    >
      <div className="dialog-inner">
        <div className="row between">
          <h2>{title}</h2>
          <button className="icon" aria-label="Tutup" onClick={close}>
            <X />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  )
}

export function Cover({ book }: { book: Book }) {
  const [blobUrl, setBlobUrl] = useState<string | null>(null)

  useEffect(() => {
    if (!book.cover) {
      setBlobUrl(null)
      return
    }
    let alive = true
    let created: string | null = null
    void getBookCover(book.id).then((blob) => {
      if (!alive || !blob) return
      created = URL.createObjectURL(blob)
      setBlobUrl(created)
    })
    return () => {
      alive = false
      if (created) URL.revokeObjectURL(created)
    }
  }, [book.id, book.cover, book.version])

  return (
    <span className="cover">
      {blobUrl ? (
        <img src={blobUrl} alt={'Sampul ' + book.title} loading="lazy" />
      ) : (
        <span className="cloth">
          <BookOpen />
          <strong>{book.title}</strong>
          <Ornament />
          <small>{book.author}</small>
        </span>
      )}
    </span>
  )
}

export function locationOf(book: Book, num: number) {
  return (book.format === 'pdf' ? 'Halaman ' : 'Bab ') + num
}

export function reason(err: unknown): string {
  if (err instanceof Error && err.message) return err.message
  return 'Terjadi kesalahan. Coba lagi.'
}
