export type Spot = { num: number; anchor: number }
export type Limit = Spot & { stop: number }
export type Position = Limit & { revision: number; furthest: number; far_offset: number }

export type Book = {
  id: string
  sourceId?: string
  title: string
  author: string
  format: 'pdf' | 'epub'
  total: number
  cover: boolean
  fileName: string
  bytes: number
  hasText: boolean
  position: Position | null
  percent: number
  addedAt: number
  updated: string | null
  version: number
}

export type Word = [number, number, number, number, string]

export type Section = {
  num: number
  body: string
  label: string
  width: number
  height: number
  words: Word[]
}

export type Detail = Book & {
  toc: { num: number; label: string }[]
  lengths: number[]
}

export type Mark = Spot & {
  id: string
  bookId: string
  name: string
  note?: string
  createdAt: number
}

export type Message = {
  id: string
  bookId: string
  question: string
  answer: string
  refs: (Spot & { stop: number })[]
  limitNum: number
  createdAt: number
}

export type ModelInfo = {
  configured: boolean
  ready: boolean
  label: string
  model?: string
  requiresCode?: boolean
}
