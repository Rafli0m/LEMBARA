const SESSION_KEY = 'lembara:local:daily'

export type DailyReading = {
  date: string
  pages: number
  goal: number
  streak: number
  lastGoalDate: string
}

function todayKey(): string {
  const d = new Date()
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

function yesterdayKey(): string {
  const d = new Date()
  d.setDate(d.getDate() - 1)
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

export function loadDailyReading(): DailyReading {
  const today = todayKey()
  const fallback: DailyReading = { date: today, pages: 0, goal: 15, streak: 0, lastGoalDate: '' }
  if (typeof window === 'undefined') return fallback
  try {
    const raw = localStorage.getItem(SESSION_KEY)
    if (!raw) return fallback
    const parsed = JSON.parse(raw) as Partial<DailyReading>
    const goal = Number.isInteger(parsed.goal) && (parsed.goal ?? 0) >= 5 ? parsed.goal! : 15
    const lastGoalDate = typeof parsed.lastGoalDate === 'string' ? parsed.lastGoalDate : ''
    const prevStreak = Number.isInteger(parsed.streak) && (parsed.streak ?? 0) >= 0 ? parsed.streak! : 0
    const yest = yesterdayKey()
    const streak =
      parsed.date === today || lastGoalDate === today || lastGoalDate === yest ? prevStreak : 0
    if (parsed.date === today) {
      return {
        date: today,
        pages: Number.isInteger(parsed.pages) && (parsed.pages ?? 0) >= 0 ? parsed.pages! : 0,
        goal,
        streak,
        lastGoalDate,
      }
    }
    return { date: today, pages: 0, goal, streak, lastGoalDate }
  } catch {
    return fallback
  }
}

function saveDailyReading(state: DailyReading) {
  try {
    localStorage.setItem(SESSION_KEY, JSON.stringify(state))
  } catch {
    // Abaikan kegagalan localStorage.
  }
}

export function recordPageTurn(current: DailyReading): {
  next: DailyReading
  hitGoal: boolean
} {
  const today = todayKey()
  const base = current.date === today ? current : loadDailyReading()
  const pages = base.pages + 1
  const justHit = pages >= base.goal && base.lastGoalDate !== today
  const next: DailyReading = {
    ...base,
    date: today,
    pages,
    streak: justHit ? base.streak + 1 : base.streak,
    lastGoalDate: justHit ? today : base.lastGoalDate,
  }
  saveDailyReading(next)
  return { next, hitGoal: justHit }
}

export function updateDailyGoal(current: DailyReading, goal: number): DailyReading {
  const next: DailyReading = { ...current, goal }
  saveDailyReading(next)
  return next
}
