import { fraction } from './paging.mjs'
import type { Book, Detail, Limit, Mark, Message, Position, Section } from './types'

const DB_NAME = 'lembara-local-v1'
const DB_VERSION = 1

export interface InstallPromptEvent extends Event {
  readonly platforms: string[]
  readonly userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>
  prompt(): Promise<void>
}

export function storageSupported(): boolean {
  return typeof window !== 'undefined' && typeof indexedDB !== 'undefined'
}

export function isStandaloneApp(): boolean {
  if (typeof window === 'undefined') return false
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    window.matchMedia('(display-mode: minimal-ui)').matches ||
    Boolean((navigator as Navigator & { standalone?: boolean }).standalone)
  )
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB'
  if (bytes < 1024 * 1024) return Math.max(1, Math.round(bytes / 1024)) + ' KB'
  return (bytes / (1024 * 1024)).toFixed(1).replace('.', ',') + ' MB'
}

export async function registerOfflineWorker(): Promise<boolean> {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return false
  try {
    const workers = navigator.serviceWorker
    const reg = await workers
      .register('/sw.js', { scope: '/', updateViaCache: 'none' })
      .catch(() => workers.getRegistration())
    if (!reg) return false
    const active =
      reg.active ??
      (await Promise.race([
        workers.ready.then((registration) => registration.active),
        new Promise<null>((resolve) => setTimeout(() => resolve(null), 20000)),
      ]))
    if (!active) return false
    const urls = Array.from(document.querySelectorAll('script[src], link[rel="stylesheet"][href]'))
      .map((el) => el.getAttribute('src') || el.getAttribute('href'))
      .filter((url) => url?.startsWith('/_next/static/'))
    return await new Promise<boolean>((resolve) => {
      const channel = new MessageChannel()
      const finish = (ready: boolean) => {
        clearTimeout(timer)
        channel.port1.close()
        resolve(ready)
      }
      const timer = setTimeout(() => finish(false), 15000)
      channel.port1.onmessage = (event) => finish(event.data?.ready === true)
      active.postMessage({ type: 'WARM_SHELL', urls }, [channel.port2])
    })
  } catch {
    return false
  }
}

type StoredFile = { id: string; blob: Blob; fileName: string; mime: string }
type StoredCover = { id: string; blob: Blob }
type StoredSection = { bookId: string; num: number; section: Section }

let dbPromise: Promise<IDBDatabase> | null = null

function openDb(): Promise<IDBDatabase> {
  if (!storageSupported()) {
    return Promise.reject(new Error('Penyimpanan lokal IndexedDB tidak didukung di browser ini.'))
  }
  if (dbPromise) return dbPromise
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION)
    req.onupgradeneeded = () => {
      const db = req.result
      if (!db.objectStoreNames.contains('books')) {
        db.createObjectStore('books', { keyPath: 'id' })
      }
      if (!db.objectStoreNames.contains('files')) {
        db.createObjectStore('files', { keyPath: 'id' })
      }
      if (!db.objectStoreNames.contains('covers')) {
        db.createObjectStore('covers', { keyPath: 'id' })
      }
      if (!db.objectStoreNames.contains('sections')) {
        const sections = db.createObjectStore('sections', { keyPath: ['bookId', 'num'] })
        sections.createIndex('by_book', 'bookId', { unique: false })
      }
      if (!db.objectStoreNames.contains('marks')) {
        const marks = db.createObjectStore('marks', { keyPath: 'id' })
        marks.createIndex('by_book', 'bookId', { unique: false })
      }
      if (!db.objectStoreNames.contains('chats')) {
        const chats = db.createObjectStore('chats', { keyPath: 'id' })
        chats.createIndex('by_book', 'bookId', { unique: false })
      }
    }
    req.onsuccess = () => {
      const db = req.result
      db.onclose = () => {
        dbPromise = null
      }
      resolve(db)
    }
    req.onerror = () => {
      dbPromise = null
      reject(req.error ?? new Error('Gagal membuka penyimpanan lokal browser.'))
    }
  })
  return dbPromise
}

function reqPromise<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error ?? new Error('Operasi penyimpanan gagal.'))
  })
}

function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve()
    tx.onabort = () => reject(tx.error ?? new Error('Transaksi penyimpanan dibatalkan.'))
    tx.onerror = () => reject(tx.error ?? new Error('Transaksi penyimpanan gagal.'))
  })
}

export async function listBooks(): Promise<Book[]> {
  if (!storageSupported()) return []
  const db = await openDb()
  const tx = db.transaction('books', 'readonly')
  const items = (await reqPromise(tx.objectStore('books').getAll())) as Detail[]
  return items
    .map(({ toc: _toc, lengths: _lengths, ...book }) => {
      void _toc
      void _lengths
      return book
    })
    .sort((a, b) => {
      const ta = a.updated ? Date.parse(a.updated) : a.addedAt
      const tb = b.updated ? Date.parse(b.updated) : b.addedAt
      return tb - ta
    })
}

export async function getBookDetail(id: string): Promise<Detail | null> {
  if (!storageSupported() || !id) return null
  const db = await openDb()
  const tx = db.transaction('books', 'readonly')
  return ((await reqPromise(tx.objectStore('books').get(id))) as Detail | undefined) ?? null
}

export async function getBookCover(id: string): Promise<Blob | null> {
  if (!storageSupported() || !id) return null
  const db = await openDb()
  const tx = db.transaction('covers', 'readonly')
  const rec = (await reqPromise(tx.objectStore('covers').get(id))) as StoredCover | undefined
  return rec?.blob ?? null
}

export async function getBookFile(id: string): Promise<StoredFile | null> {
  if (!storageSupported() || !id) return null
  const db = await openDb()
  const tx = db.transaction('files', 'readonly')
  return ((await reqPromise(tx.objectStore('files').get(id))) as StoredFile | undefined) ?? null
}

export async function getBookSection(bookId: string, num: number): Promise<Section | null> {
  if (!storageSupported() || !bookId) return null
  const db = await openDb()
  const tx = db.transaction('sections', 'readonly')
  const rec = (await reqPromise(tx.objectStore('sections').get([bookId, num]))) as
    | StoredSection
    | undefined
  return rec?.section ?? null
}

export async function getBookSectionsUpTo(bookId: string, maxNum: number): Promise<Section[]> {
  if (!storageSupported() || !bookId || maxNum < 1) return []
  const db = await openDb()
  const tx = db.transaction('sections', 'readonly')
  const range = IDBKeyRange.bound([bookId, 1], [bookId, maxNum])
  const recs = (await reqPromise(tx.objectStore('sections').getAll(range))) as StoredSection[]
  return recs.map((r) => r.section).sort((a, b) => a.num - b.num)
}

export async function saveImportedBook(payload: {
  detail: Detail
  fileBlob: Blob
  fileName: string
  mime: string
  coverBlob: Blob | null
  sections: Section[]
}): Promise<Detail> {
  const db = await openDb()
  // Tulis section per batch agar tidak membebani memori transaksi pada buku tebal.
  const batchSize = 40
  for (let i = 0; i < payload.sections.length; i += batchSize) {
    const tx = db.transaction('sections', 'readwrite')
    const store = tx.objectStore('sections')
    for (const section of payload.sections.slice(i, i + batchSize)) {
      store.put({ bookId: payload.detail.id, num: section.num, section } satisfies StoredSection)
    }
    await txDone(tx)
  }

  const tx = db.transaction(['books', 'files', 'covers'], 'readwrite')
  tx.objectStore('books').put(payload.detail)
  tx.objectStore('files').put({
    id: payload.detail.id,
    blob: payload.fileBlob,
    fileName: payload.fileName,
    mime: payload.mime,
  } satisfies StoredFile)
  if (payload.coverBlob) {
    tx.objectStore('covers').put({ id: payload.detail.id, blob: payload.coverBlob } satisfies StoredCover)
  }
  await txDone(tx)
  return payload.detail
}

export async function updateBookMeta(
  id: string,
  changes: { title?: string; author?: string; coverBlob?: Blob | null },
): Promise<Detail | null> {
  const db = await openDb()
  const tx = db.transaction(['books', 'covers'], 'readwrite')
  const bookStore = tx.objectStore('books')
  const current = (await reqPromise(bookStore.get(id))) as Detail | undefined
  if (!current) {
    await txDone(tx)
    return null
  }
  const next: Detail = {
    ...current,
    title: changes.title !== undefined ? changes.title.trim() || current.title : current.title,
    author: changes.author !== undefined ? changes.author.trim() : current.author,
    cover: changes.coverBlob !== undefined ? Boolean(changes.coverBlob) : current.cover,
    version: current.version + 1,
  }
  bookStore.put(next)
  if (changes.coverBlob !== undefined) {
    if (changes.coverBlob) {
      tx.objectStore('covers').put({ id, blob: changes.coverBlob } satisfies StoredCover)
    } else {
      tx.objectStore('covers').delete(id)
    }
  }
  await txDone(tx)
  return next
}

export async function updateBookPosition(id: string, limit: Limit): Promise<Position | null> {
  const db = await openDb()
  const tx = db.transaction('books', 'readwrite')
  const store = tx.objectStore('books')
  const current = (await reqPromise(store.get(id))) as Detail | undefined
  if (!current) {
    await txDone(tx)
    return null
  }
  const prev = current.position
  const revision = (prev?.revision ?? 0) + 1
  const furthest = prev ? Math.max(prev.furthest, limit.num) : limit.num
  const far_offset =
    prev && prev.furthest > limit.num
      ? prev.far_offset
      : prev && prev.furthest === limit.num
        ? Math.max(prev.far_offset, limit.stop)
        : limit.stop
  const nextPos: Position = { ...limit, revision, furthest, far_offset }
  const len = current.lengths[limit.num - 1] ?? 0
  const percent = fraction(limit.num, limit.stop, current.total, len)
  store.put({
    ...current,
    position: nextPos,
    percent,
    updated: new Date().toISOString(),
  } satisfies Detail)
  await txDone(tx)
  return nextPos
}

export async function deleteBook(id: string): Promise<void> {
  if (!storageSupported() || !id) return
  const db = await openDb()
  const tx = db.transaction(['books', 'files', 'covers', 'sections', 'marks', 'chats'], 'readwrite')
  tx.objectStore('books').delete(id)
  tx.objectStore('files').delete(id)
  tx.objectStore('covers').delete(id)
  tx.objectStore('sections').delete(IDBKeyRange.bound([id, 0], [id, Number.MAX_SAFE_INTEGER]))

  const marks = (await reqPromise(
    tx.objectStore('marks').index('by_book').getAllKeys(IDBKeyRange.only(id)),
  )) as string[]
  for (const key of marks) tx.objectStore('marks').delete(key)

  const chats = (await reqPromise(
    tx.objectStore('chats').index('by_book').getAllKeys(IDBKeyRange.only(id)),
  )) as string[]
  for (const key of chats) tx.objectStore('chats').delete(key)

  await txDone(tx)
}

export async function clearAllBooks(): Promise<void> {
  if (!storageSupported()) return
  const db = await openDb()
  const tx = db.transaction(['books', 'files', 'covers', 'sections', 'marks', 'chats'], 'readwrite')
  for (const name of ['books', 'files', 'covers', 'sections', 'marks', 'chats']) {
    tx.objectStore(name).clear()
  }
  await txDone(tx)
}

export async function listMarks(bookId: string): Promise<Mark[]> {
  if (!storageSupported() || !bookId) return []
  const db = await openDb()
  const tx = db.transaction('marks', 'readonly')
  const items = (await reqPromise(
    tx.objectStore('marks').index('by_book').getAll(IDBKeyRange.only(bookId)),
  )) as Mark[]
  return items.sort((a, b) => a.num - b.num || a.anchor - b.anchor)
}

export async function addMark(
  bookId: string,
  name: string,
  num: number,
  anchor: number,
  note?: string,
): Promise<Mark> {
  const db = await openDb()
  const cleanNote = note?.trim()
  const item: Mark = {
    id: crypto.randomUUID(),
    bookId,
    name: name.trim(),
    ...(cleanNote ? { note: cleanNote } : {}),
    num,
    anchor,
    createdAt: Date.now(),
  }
  const tx = db.transaction('marks', 'readwrite')
  tx.objectStore('marks').put(item)
  await txDone(tx)
  return item
}

export async function removeMark(id: string): Promise<void> {
  const db = await openDb()
  const tx = db.transaction('marks', 'readwrite')
  tx.objectStore('marks').delete(id)
  await txDone(tx)
}

export async function listMessages(bookId: string, maxLimitNum: number): Promise<Message[]> {
  if (!storageSupported() || !bookId) return []
  const db = await openDb()
  const tx = db.transaction('chats', 'readonly')
  const items = (await reqPromise(
    tx.objectStore('chats').index('by_book').getAll(IDBKeyRange.only(bookId)),
  )) as Message[]
  return items
    .filter((m) => m.limitNum <= maxLimitNum)
    .sort((a, b) => a.createdAt - b.createdAt)
}

export async function saveMessage(
  msg: Omit<Message, 'id' | 'createdAt'>,
): Promise<Message> {
  const db = await openDb()
  const item: Message = {
    ...msg,
    id: crypto.randomUUID(),
    createdAt: Date.now(),
  }
  const tx = db.transaction('chats', 'readwrite')
  tx.objectStore('chats').put(item)
  await txDone(tx)
  return item
}

export async function clearMessages(bookId: string): Promise<void> {
  const db = await openDb()
  const tx = db.transaction('chats', 'readwrite')
  const keys = (await reqPromise(
    tx.objectStore('chats').index('by_book').getAllKeys(IDBKeyRange.only(bookId)),
  )) as string[]
  for (const key of keys) tx.objectStore('chats').delete(key)
  await txDone(tx)
}

export async function estimateStorage(): Promise<{ used: number; quota: number } | null> {
  if (typeof navigator === 'undefined' || !navigator.storage?.estimate) return null
  try {
    const est = await navigator.storage.estimate()
    return { used: est.usage ?? 0, quota: est.quota ?? 0 }
  } catch {
    return null
  }
}
