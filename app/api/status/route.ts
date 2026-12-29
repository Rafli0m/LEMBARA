import { NextResponse } from 'next/server'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET() {
  const apiKey = process.env.GEMINI_API_KEY?.trim()
  const model = (process.env.GEMINI_MODEL?.trim() || 'gemini-3.1-flash-lite').replace(/[^a-zA-Z0-9._-]/g, '')
  const configured = Boolean(apiKey)
  const requiresCode = Boolean(process.env.AKSA_ACCESS_CODE?.trim())

  return NextResponse.json(
    {
      configured,
      ready: configured,
      model: configured ? model : undefined,
      label: configured ? `Gemini · ${model}` : 'Gemini belum diatur',
      requiresCode,
    },
    {
      headers: {
        'Cache-Control': 'no-store, max-age=0',
      },
    },
  )
}
