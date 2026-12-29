import { NextResponse } from 'next/server'
import { z } from 'zod'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

const AskSchema = z.object({
  bookTitle: z.string().trim().min(1).max(200),
  format: z.enum(['pdf', 'epub']),
  limitNum: z.number().int().min(1).max(20000),
  question: z.string().trim().min(1).max(500),
  accessCode: z.string().trim().max(120).optional(),
  history: z
    .array(
      z.object({
        question: z.string().max(500),
        answer: z.string().max(2500),
      }),
    )
    .max(6)
    .default([]),
  passages: z
    .array(
      z.object({
        num: z.number().int().min(1).max(20000),
        label: z.string().max(150),
        text: z.string().min(1).max(6000),
      }),
    )
    .min(1)
    .max(16),
})

// Pembatas laju sederhana per IP pada instance serverless.
const rateBuckets = new Map<string, number[]>()
const WINDOW_MS = 60_000
const MAX_PER_MINUTE = 20

function checkRate(ip: string): boolean {
  const now = Date.now()
  const list = (rateBuckets.get(ip) ?? []).filter((t) => now - t < WINDOW_MS)
  if (list.length >= MAX_PER_MINUTE) {
    rateBuckets.set(ip, list)
    return false
  }
  list.push(now)
  rateBuckets.set(ip, list)
  if (rateBuckets.size > 500) {
    for (const [k, times] of rateBuckets) {
      if (!times.some((t) => now - t < WINDOW_MS)) rateBuckets.delete(k)
    }
  }
  return true
}

function clientIp(req: Request): string {
  const fwd = req.headers.get('x-forwarded-for')
  if (fwd) return fwd.split(',')[0].trim()
  return req.headers.get('x-real-ip') || 'local'
}

export async function POST(req: Request) {
  const apiKey = process.env.GEMINI_API_KEY?.trim()
  if (!apiKey) {
    return NextResponse.json(
      { error: 'Tanya Aksa belum aktif. Tambahkan GEMINI_API_KEY di Environment Variables Vercel atau .env.local.' },
      { status: 503, headers: { 'Cache-Control': 'no-store' } },
    )
  }

  if (!checkRate(clientIp(req))) {
    return NextResponse.json(
      { error: 'Terlalu banyak pertanyaan dalam satu menit. Tunggu sebentar lalu coba lagi.' },
      { status: 429, headers: { 'Cache-Control': 'no-store' } },
    )
  }

  let parsed: z.infer<typeof AskSchema>
  try {
    const body = await req.json()
    parsed = AskSchema.parse(body)
  } catch {
    return NextResponse.json(
      { error: 'Format pertanyaan tidak valid.' },
      { status: 400, headers: { 'Cache-Control': 'no-store' } },
    )
  }

  const requiredCode = process.env.AKSA_ACCESS_CODE?.trim()
  if (requiredCode && parsed.accessCode !== requiredCode) {
    return NextResponse.json(
      { error: 'Kode akses Aksa diperlukan atau tidak sesuai.' },
      { status: 403, headers: { 'Cache-Control': 'no-store' } },
    )
  }

  // Pastikan setiap potongan benar-benar berada di batas <= limitNum (anti-spoiler).
  const safePassages = parsed.passages.filter((p) => p.num <= parsed.limitNum)
  if (!safePassages.length) {
    return NextResponse.json(
      { error: 'Belum ada potongan teks yang valid sampai posisi baca saat ini.' },
      { status: 400, headers: { 'Cache-Control': 'no-store' } },
    )
  }

  const unit = parsed.format === 'pdf' ? 'Halaman' : 'Bab'
  const contextText = safePassages
    .map((p) => `[${unit} ${p.num} · ${p.label}]\n${p.text}`)
    .join('\n\n---\n\n')
    .slice(0, 26000)

  const historyText = parsed.history.length
    ? '\nPercakapan sebelumnya (hanya untuk memahami rujukan kata ganti, bukan sumber fakta utama):\n' +
      parsed.history.map((h) => `Pembaca: ${h.question}\nAksa: ${h.answer}`).join('\n')
    : ''

  const systemInstruction = [
    'Kamu adalah Aksa (Aksara), asisten baca pribadi di Lembara.',
    'Jawablah dalam bahasa Indonesia yang hangat, ringkas, dan jelas.',
    'ATURAN ANTI-SPOILER KETAT:',
    `1. Pembaca baru membaca buku "${parsed.bookTitle}" sampai ${unit} ${parsed.limitNum}.`,
    '2. Kamu HANYA boleh menjawab berdasarkan potongan teks buku yang diberikan di bawah ini.',
    '3. Jangan pernah menebak, mengarang, atau membocorkan kejadian di luar potongan teks yang diberikan, bahkan jika kamu mengenal buku tersebut dari pengetahuan umum.',
    '4. Jika bukti pada potongan teks belum cukup untuk menjawab, katakan dengan jujur bahwa informasi tersebut belum muncul sampai posisi baca saat ini.',
    '5. Kembalikan JSON dengan field "answer" (teks jawaban) dan "refs" (daftar nomor halaman/bab integer dari potongan yang benar-benar mendukung jawabanmu, maksimal 5).',
  ].join('\n')

  const userPrompt = [
    `Judul buku: ${parsed.bookTitle}`,
    `Batas baca aktif: ${unit} ${parsed.limitNum}`,
    historyText,
    '\nPotongan buku yang sudah dibaca:',
    contextText,
    '\nPertanyaan pembaca:',
    parsed.question,
  ].join('\n')

  const primaryModel = (process.env.GEMINI_MODEL?.trim() || 'gemini-3.1-flash-lite').replace(/[^a-zA-Z0-9._-]/g, '')
  const candidates = [...new Set([primaryModel, 'gemini-3.5-flash', 'gemini-3.5-flash-lite'])]

  const buildBody = (model: string) => {
    const useNoThinking = !model.includes('3.5-flash-lite')
    return JSON.stringify({
      systemInstruction: { parts: [{ text: systemInstruction }] },
      contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
      generationConfig: {
        temperature: 0.25,
        maxOutputTokens: 1200,
        ...(useNoThinking ? { thinkingConfig: { thinkingBudget: 0 } } : {}),
        responseMimeType: 'application/json',
        responseSchema: {
          type: 'OBJECT',
          properties: {
            answer: { type: 'STRING' },
            refs: { type: 'ARRAY', items: { type: 'INTEGER' } },
          },
          required: ['answer', 'refs'],
        },
      },
    })
  }

  let geminiRes: Response | null = null
  let usedModel = primaryModel
  let hadTimeout = false

  for (let i = 0; i < candidates.length; i++) {
    const model = candidates[i]
    usedModel = model
    const timeoutMs = i === 0 ? 22000 : 15000
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`
    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': apiKey,
        },
        signal: AbortSignal.timeout(timeoutMs),
        body: buildBody(model),
      })
      geminiRes = res
      if (res.ok) break
      if (![400, 404, 429, 503].includes(res.status)) break
    } catch (err) {
      geminiRes = null
      if (err instanceof Error && err.name === 'TimeoutError') hadTimeout = true
    }
  }

  if (!geminiRes || !geminiRes.ok) {
    if (!geminiRes) {
      return NextResponse.json(
        {
          error: hadTimeout
            ? 'Permintaan ke Gemini melewati batas waktu. Coba lagi sebentar lagi.'
            : 'Gagal menghubungi Gemini API.',
        },
        { status: 504, headers: { 'Cache-Control': 'no-store' } },
      )
    }
    const statusCode = geminiRes.status
    const errBody = await geminiRes.text().catch(() => '')
    const status = statusCode === 429 ? 429 : 502
    const msg =
      statusCode === 429
        ? 'Kuota Gemini API sedang penuh. Coba lagi beberapa saat lagi.'
        : statusCode === 401 || statusCode === 403
          ? 'GEMINI_API_KEY tidak valid atau belum memiliki akses ke model ' + usedModel + '.'
          : 'Layanan Gemini API belum merespons (' + statusCode + ').'
    if (process.env.NODE_ENV !== 'production') {
      console.error('Gemini API error:', statusCode, errBody.slice(0, 300))
    }
    return NextResponse.json({ error: msg }, { status, headers: { 'Cache-Control': 'no-store' } })
  }

  try {
    const payload = (await geminiRes.json()) as {
      candidates?: { content?: { parts?: { text?: string; thought?: boolean }[] } }[]
    }
    const parts = payload.candidates?.[0]?.content?.parts ?? []
    const rawText = parts
      .filter((p) => !p.thought && typeof p.text === 'string')
      .map((p) => p.text ?? '')
      .join('')
      .trim()

    if (!rawText) {
      return NextResponse.json(
        { error: 'Aksa tidak menerima jawaban dari model. Coba ulangi pertanyaanmu.' },
        { status: 502, headers: { 'Cache-Control': 'no-store' } },
      )
    }

    let answer = rawText
    let refs: number[] = []
    const stripped = rawText.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim()
    const jsonCandidate =
      stripped.startsWith('{') && stripped.endsWith('}')
        ? stripped
        : (stripped.match(/\{[\s\S]*\}/)?.[0] ?? stripped)

    try {
      const obj = JSON.parse(jsonCandidate) as { answer?: unknown; refs?: unknown }
      if (typeof obj.answer === 'string' && obj.answer.trim()) answer = obj.answer.trim()
      if (Array.isArray(obj.refs)) {
        const allowed = new Set(safePassages.map((p) => p.num))
        refs = [...new Set(obj.refs.map(Number).filter((n) => Number.isInteger(n) && allowed.has(n)))].slice(0, 5)
      }
    } catch {
      // Jika model mengembalikan teks biasa, bersihkan sisa pembungkus markdown.
      answer = stripped
    }

    return NextResponse.json({ answer, refs, model: usedModel }, { headers: { 'Cache-Control': 'no-store' } })
  } catch {
    return NextResponse.json(
      { error: 'Gagal membaca jawaban dari Gemini API.' },
      { status: 502, headers: { 'Cache-Control': 'no-store' } },
    )
  }
}
