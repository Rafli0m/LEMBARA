import { getBookSectionsUpTo } from './storage'
import type { Detail, Message, ModelInfo, Position } from './types'

export type Passage = {
  num: number
  label: string
  text: string
}

const STOPWORDS = new Set([
  'yang', 'dan', 'di', 'ke', 'dari', 'pada', 'untuk', 'dengan', 'adalah', 'ini', 'itu',
  'apa', 'siapa', 'dimana', 'kapan', 'mengapa', 'bagaimana', 'bisa', 'akan', 'sudah', 'telah',
  'tidak', 'ada', 'atau', 'juga', 'dalam', 'oleh', 'sebagai', 'saya', 'aku', 'kamu', 'dia',
  'mereka', 'kita', 'nya', 'tersebut', 'sampai', 'sini', 'sejauh', 'the', 'and', 'for', 'with',
  'that', 'this', 'from', 'what', 'who', 'where', 'when', 'how', 'about', 'into',
])

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 2 && !STOPWORDS.has(w))
}

function clipText(text: string, maxChars: number): string {
  if (text.length <= maxChars) return text
  return text.slice(0, maxChars).trimEnd() + '…'
}

// Pilih potongan bacaan secara ketat HANYA sampai posisi baca aktif (anti-spoiler).
export async function buildSafePassages(
  book: Detail,
  position: Position,
  question: string,
): Promise<Passage[]> {
  const sections = await getBookSectionsUpTo(book.id, position.num)
  const bounded = sections
    .map((s) => {
      let text = s.body
      if (s.num === position.num && book.format === 'epub' && position.stop >= 0) {
        const chars = Array.from(s.body)
        text = chars.slice(0, Math.min(chars.length, position.stop)).join('')
      }
      return { num: s.num, label: s.label, text: text.trim() }
    })
    .filter((s) => s.text.length > 0)

  if (!bounded.length) return []

  const totalBudget = 12000
  const allCombinedLength = bounded.reduce((sum, s) => sum + s.text.length, 0)
  if (allCombinedLength <= totalBudget) {
    return bounded
  }

  const lowerQ = question.toLowerCase()
  const isOverview = /ringkas|rangkum|tokoh|karakter|terakhir|sejauh ini|alur|cerita|summary|recap/.test(lowerQ)
  const queryTerms = new Set(tokenize(question))
  const chosen = new Map<number, Passage>()
  let used = 0

  const addPassage = (item: Passage, maxLen: number) => {
    if (chosen.has(item.num) || used >= totalBudget) return
    const text = clipText(item.text, Math.min(maxLen, totalBudget - used))
    if (!text) return
    chosen.set(item.num, { num: item.num, label: item.label, text })
    used += text.length
  }

  // Selalu sertakan bagian paling akhir yang sedang dibaca untuk konteks terbaru.
  const recent = bounded.slice(-2).reverse()
  for (const r of recent) addPassage(r, 3200)

  if (isOverview) {
    const sampleCount = Math.min(8, bounded.length)
    for (let i = 0; i < sampleCount; i++) {
      const idx = Math.floor((i * (bounded.length - 1)) / Math.max(1, sampleCount - 1))
      addPassage(bounded[idx], 2200)
    }
  } else if (queryTerms.size > 0) {
    const scored = bounded
      .map((item) => {
        const lower = item.text.toLowerCase()
        let score = 0
        for (const term of queryTerms) {
          const hits = lower.split(term).length - 1
          if (hits > 0) score += 3 + Math.min(hits, 4)
        }
        // Sedikit bonus untuk bagian lebih baru.
        score += (item.num / Math.max(1, position.num)) * 0.5
        return { item, score }
      })
      .sort((a, b) => b.score - a.score)

    for (const { item } of scored.slice(0, 8)) {
      addPassage(item, 2400)
    }
  }

  // Lengkapi dengan sampel merata jika anggaran masih cukup.
  if (used < totalBudget * 0.6) {
    const step = Math.max(1, Math.floor(bounded.length / 6))
    for (let i = 0; i < bounded.length && used < totalBudget; i += step) {
      addPassage(bounded[i], 2000)
    }
  }

  return Array.from(chosen.values()).sort((a, b) => a.num - b.num)
}

export async function fetchAksaStatus(signal?: AbortSignal): Promise<ModelInfo> {
  const res = await fetch('/api/status', { cache: 'no-store', signal })
  if (!res.ok) throw new Error('Status Aksa tidak tersedia.')
  return (await res.json()) as ModelInfo
}

export async function askAksa(params: {
  book: Detail
  position: Position
  question: string
  history: Message[]
  accessCode?: string
  signal?: AbortSignal
}): Promise<{ answer: string; refs: (Position['num'] extends number ? { num: number; anchor: number; stop: number } : never)[] }> {
  const passages = await buildSafePassages(params.book, params.position, params.question)
  if (!passages.length) {
    throw new Error('Tidak ada teks pada bagian yang sudah kamu baca untuk dianalisis Aksa.')
  }

  const res = await fetch('/api/ask', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal: params.signal,
    body: JSON.stringify({
      bookTitle: params.book.title,
      format: params.book.format,
      limitNum: params.position.num,
      question: params.question,
      accessCode: params.accessCode || undefined,
      history: params.history.slice(-4).map((m) => ({ question: m.question, answer: m.answer })),
      passages,
    }),
  })

  const data = (await res.json().catch(() => ({}))) as {
    answer?: string
    refs?: number[]
    error?: string
  }

  if (!res.ok) {
    throw new Error(data.error || 'Aksa belum bisa menjawab saat ini.')
  }

  const validNums = new Set(passages.map((p) => p.num))
  const refs = (data.refs ?? [])
    .filter((n) => Number.isInteger(n) && n >= 1 && n <= params.position.num && validNums.has(n))
    .slice(0, 5)
    .map((num) => ({
      num,
      anchor: 0,
      stop: params.book.lengths[num - 1] ?? 0,
    }))

  return {
    answer: data.answer?.trim() || 'Maaf, aku belum menemukan cukup bukti pada bagian yang sudah kamu baca.',
    refs,
  }
}
