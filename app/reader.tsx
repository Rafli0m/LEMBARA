'use client'
import { useCallback, useEffect, useEffectEvent, useRef, useState } from 'react'
import {
  ArrowLeft,
  Bookmark,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  CloudRain,
  Eye,
  EyeOff,
  Flame,
  Headphones,
  LampDesk,
  List,
  Maximize2,
  Minimize2,
  Moon,
  Settings2,
  Sparkles,
  Sun,
  SunMedium,
  Volume2,
  VolumeX,
  Wind,
  X,
} from 'lucide-react'
import { getAmbientEngine, type AmbientKind } from '@/lib/ambient'
import { canTurn, fraction, same } from '@/lib/paging.mjs'
import { EngineReader, type Layout, type Spread } from '@/lib/reader'
import {
  loadDailyReading,
  recordPageTurn,
  updateDailyGoal,
  type DailyReading,
} from '@/lib/session'
import {
  addMark,
  getBookDetail,
  listMarks,
  removeMark,
  updateBookPosition,
} from '@/lib/storage'
import type { Detail, Mark, Position, Spot } from '@/lib/types'
import { Cover, Logo, locationOf, reason } from './common'
import { Paper, TurnLeaf } from './fold'
import { Chat } from './panels'

type Props = {
  id: string
  skipCover?: boolean
  offline: boolean
  close: () => void
}

type Panel = 'Daftar isi' | 'Penanda' | 'Suasana' | 'Pengaturan' | 'Tanya Aksa'
type Theme = 'paper' | 'sepia' | 'night'
type Scene = 'wood' | 'library' | 'rain' | 'minimal'
type FontStyle = 'serif' | 'classic' | 'sans'

type Pref = {
  mode: string
  font: number
  line: number
  fontFamily: FontStyle
  simple: boolean
  dark: boolean
  theme: Theme
  scene: Scene
  lamp: boolean
  pageSound: boolean
  soundVolume: number
  reduce: boolean
  zoom: number
}

const FONT_STACKS: Record<FontStyle, { label: string; sample: string; css: string }> = {
  serif: { label: 'Serif Klasik', sample: 'Aa', css: "Georgia, 'Times New Roman', serif" },
  classic: { label: 'Buku Elegan', sample: 'Aa', css: "'Palatino Linotype', 'Book Antiqua', Palatino, serif" },
  sans: { label: 'Sans Modern', sample: 'Aa', css: "'Segoe UI', system-ui, Arial, sans-serif" },
}

const SCENES: { id: Scene; label: string; desc: string }[] = [
  { id: 'wood', label: 'Meja Kayu', desc: 'Serat kayu hangat' },
  { id: 'library', label: 'Perpustakaan', desc: 'Ruang baca hijau' },
  { id: 'rain', label: 'Hujan Sore', desc: 'Rintik tenang' },
  { id: 'minimal', label: 'Polos Tenang', desc: 'Fokus bersih' },
]

const AMBIENTS: { id: AmbientKind; label: string; icon: React.ReactNode }[] = [
  { id: 'off', label: 'Mati', icon: <VolumeX size={15} /> },
  { id: 'rain', label: 'Hujan', icon: <CloudRain size={15} /> },
  { id: 'hearth', label: 'Perapian', icon: <Flame size={15} /> },
  { id: 'breeze', label: 'Angin', icon: <Wind size={15} /> },
]

const defaults: Pref = {
  mode: 'Otomatis',
  font: 19,
  line: 1.65,
  fontFamily: 'serif',
  simple: false,
  dark: false,
  theme: 'paper',
  scene: 'wood',
  lamp: true,
  pageSound: true,
  soundVolume: 0.35,
  reduce: false,
  zoom: 1,
}

const themes: { id: Theme; label: string; icon: React.ReactNode }[] = [
  { id: 'paper', label: 'Kertas', icon: <Sun size={15} /> },
  { id: 'sepia', label: 'Sepia', icon: <SunMedium size={15} /> },
  { id: 'night', label: 'Malam', icon: <Moon size={15} /> },
]

const RAIN_DROPS = Array.from({ length: 24 }, (_, i) => ({
  left: ((i * 37 + 11) % 96) + 2,
  delay: ((i * 0.43) % 2.4).toFixed(2) + 's',
  duration: (1.35 + ((i * 19) % 10) * 0.14).toFixed(2) + 's',
  opacity: (0.16 + ((i * 7) % 5) * 0.05).toFixed(2),
}))

function safeParse<T>(raw: string | null, fallback: T): T {
  if (!raw) return fallback
  try {
    return JSON.parse(raw) as T
  } catch {
    return fallback
  }
}

function readLocal(key: string) {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

export default function Reader({ id, skipCover, offline, close }: Props) {
  const [book, setBook] = useState<Detail>()
  const [issue, setIssue] = useState('')

  const load = useCallback(async () => {
    try {
      const data = await getBookDetail(id)
      if (!data) {
        setBook(undefined)
        setIssue('Buku tidak ditemukan di penyimpanan perangkat ini.')
        return
      }
      setBook(data)
      setIssue('')
    } catch (e) {
      setIssue(reason(e))
    }
  }, [id])

  useEffect(() => {
    void load()
  }, [load])

  if (!book) {
    return (
      <div className="reader-splash">
        <Logo />
        {issue ? (
          <>
            <p role="alert">{issue}</p>
            <button className="secondary" onClick={() => void load()}>
              Coba lagi
            </button>
          </>
        ) : (
          <p>Menyiapkan ruang baca…</p>
        )}
        <button className="link" onClick={close}>
          Kembali ke rak
        </button>
      </div>
    )
  }

  return <OpenBook key={book.id} book={book} skipCover={skipCover} offline={offline} close={close} />
}

function OpenBook({
  book,
  skipCover,
  offline,
  close,
}: {
  book: Detail
  skipCover?: boolean
  offline: boolean
  close: () => void
}) {
  const settingsKey = 'lembara:local:prefs'
  const [pref, setPref] = useState<Pref>(() => {
    const stored = safeParse<Partial<Pref>>(readLocal(settingsKey), {})
    const theme: Theme =
      stored.theme === 'paper' || stored.theme === 'sepia' || stored.theme === 'night'
        ? stored.theme
        : stored.dark
          ? 'night'
          : 'paper'
    const scene: Scene =
      stored.scene === 'wood' ||
      stored.scene === 'library' ||
      stored.scene === 'rain' ||
      stored.scene === 'minimal'
        ? stored.scene
        : 'wood'
    const fontFamily: FontStyle =
      stored.fontFamily === 'serif' || stored.fontFamily === 'classic' || stored.fontFamily === 'sans'
        ? stored.fontFamily
        : 'serif'
    return { ...defaults, ...stored, theme, dark: theme === 'night', scene, fontFamily }
  })

  const [savedPos, setSavedPos] = useState<Position | null>(book.position)
  const [opened, setOpened] = useState(Boolean(book.position || skipCover))
  const [opening, setOpening] = useState(false)
  const [layout, setLayout] = useState<Layout>()
  const [frame, setFrame] = useState<Spread>()
  const [active, setActive] = useState(0)
  const [panel, setPanel] = useState<Panel>()
  const [returnTo, setReturnTo] = useState<Spot>()
  const [busy, setBusy] = useState(false)
  const [issue, setIssue] = useState('')
  const [turn, setTurn] = useState<{
    dir: 1 | -1
    next: Spread | null
    animate?: { from: number; to: number; ms: number; commit: boolean }
  } | null>(null)
  const [marks, setMarks] = useState<Mark[]>([])
  const [zen, setZen] = useState(false)
  const [full, setFull] = useState(false)
  const [edgeHover, setEdgeHover] = useState<-1 | 0 | 1>(0)
  const [ambient, setAmbient] = useState<AmbientKind>('off')
  const [daily, setDaily] = useState<DailyReading>(() => loadDailyReading())
  const [sessionMins, setSessionMins] = useState(0)
  const [cheer, setCheer] = useState('')
  const [scrubNum, setScrubNum] = useState<number | null>(null)

  const engine = useRef<EngineReader | null>(null)
  const spot = useRef<Spot>(book.position ?? { num: 1, anchor: 0 })
  const stage = useRef<HTMLDivElement>(null)
  const spreadRef = useRef<HTMLDivElement>(null)
  const leafRef = useRef<HTMLDivElement>(null)
  const shadowRef = useRef<HTMLDivElement>(null)
  const abort = useRef<AbortController | null>(null)
  const drag = useRef<{ x: number; y: number; dx: number; edge: number; pointer: number } | null>(null)
  const dragFetch = useRef<{ dir: 1 | -1; promise: Promise<Spread> } | null>(null)
  const dragP = useRef(0)
  const locked = useRef(false)
  const runningAnim = useRef<Animation | null>(null)
  const sessionTurns = useRef(0)
  const lastTrackedNum = useRef<number | null>(book.position?.num ?? null)
  const cheerTimer = useRef<number | null>(null)
  const pageSoundRef = useRef(pref.pageSound)

  useEffect(() => {
    pageSoundRef.current = pref.pageSound
  }, [pref.pageSound])

  const pdf = book.format === 'pdf'
  const leaf = frame?.pages[active]
  const fontCss = FONT_STACKS[pref.fontFamily].css

  const showCheer = useCallback((message: string) => {
    setCheer(message)
    if (cheerTimer.current) window.clearTimeout(cheerTimer.current)
    cheerTimer.current = window.setTimeout(() => setCheer(''), 4200)
  }, [])

  useEffect(() => {
    return () => {
      if (cheerTimer.current) window.clearTimeout(cheerTimer.current)
      getAmbientEngine().setAmbient('off')
    }
  }, [])

  // Timer sesi baca (berhenti otomatis saat tab tidak aktif).
  useEffect(() => {
    if (!opened) return
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        setSessionMins((m) => m + 1)
      }
    }, 60_000)
    return () => window.clearInterval(timer)
  }, [opened])

  const minimal = useCallback(
    () => pref.reduce || pref.simple || matchMedia('(prefers-reduced-motion: reduce)').matches,
    [pref.reduce, pref.simple],
  )

  function change(v: Partial<Pref>) {
    const next: Pref = { ...pref, ...v }
    if ('theme' in v && v.theme) next.dark = v.theme === 'night'
    else if ('dark' in v) next.theme = v.dark ? 'night' : next.theme === 'night' ? 'paper' : next.theme
    setPref(next)
    if ('soundVolume' in v && v.soundVolume !== undefined) {
      getAmbientEngine().setVolume(v.soundVolume)
    }
    try {
      localStorage.setItem(settingsKey, JSON.stringify(next))
    } catch {
      // Abaikan kegagalan kuota penyimpanan lokal.
    }
  }

  function selectAmbient(next: AmbientKind) {
    setAmbient(next)
    getAmbientEngine().setAmbient(next, pref.soundVolume)
  }

  const commit = useCallback(
    (spread: Spread, index: number, userTurned = false) => {
      const page = spread.pages[index]
      setFrame(spread)
      setActive(index)
      spot.current = { num: page.num, anchor: page.anchor }
      void updateBookPosition(book.id, { num: page.num, anchor: page.anchor, stop: page.stop }).then(
        (pos) => {
          if (pos) setSavedPos(pos)
        },
      )
      if (userTurned && lastTrackedNum.current !== page.num) {
        lastTrackedNum.current = page.num
        sessionTurns.current += 1
        setDaily((prev) => {
          const { next, hitGoal } = recordPageTurn(prev)
          if (hitGoal) {
            showCheer(`Target baca hari ini tercapai (${next.pages}/${next.goal} hal)!`)
          } else if (
            page.num === book.total &&
            fraction(page.num, page.stop, book.total, book.lengths[page.num - 1] ?? 0) === 100
          ) {
            showCheer(`Selamat! Kamu telah menyelesaikan "${book.title}"!`)
          } else if (sessionTurns.current > 0 && sessionTurns.current % 10 === 0) {
            showCheer(`${sessionTurns.current} halaman terlewati di sesi ini — tetap nikmati ceritanya!`)
          }
          return next
        })
      } else if (lastTrackedNum.current === null) {
        lastTrackedNum.current = page.num
      }
    },
    [book.id, book.lengths, book.title, book.total, showCheer],
  )

  const angleFor = useCallback((dir: 1 | -1, p: number, single: boolean) => {
    if (single) return dir > 0 ? p * -110 : (1 - p) * -110
    return dir > 0 ? p * -180 : p * 180
  }, [])

  const setP = useCallback(
    (p: number, dir: 1 | -1 = 1, single = false) => {
      dragP.current = p
      if (leafRef.current) {
        leafRef.current.style.transform = `translateZ(1px) rotateY(${angleFor(dir, p, single)}deg)`
      }
      if (shadowRef.current) {
        shadowRef.current.style.opacity = String(Math.max(0, 1 - p * 1.15) * 0.65)
      }
    },
    [angleFor],
  )

  const reset = useCallback(() => {
    abort.current?.abort()
    runningAnim.current?.cancel()
    runningAnim.current = null
    drag.current = null
    dragFetch.current = null
    locked.current = false
    setBusy(false)
    dragP.current = 0
    setTurn(null)
  }, [])

  useEffect(() => {
    const e = new EngineReader(book)
    engine.current = e
    return () => {
      e.destroy()
      reset()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [book.id, book.version, reset])

  useEffect(() => {
    const onFull = () => setFull(Boolean(document.fullscreenElement))
    document.addEventListener('fullscreenchange', onFull)
    return () => document.removeEventListener('fullscreenchange', onFull)
  }, [])

  useEffect(() => {
    const area = stage.current!
    const measure = () => {
      const padX = area.clientWidth >= 900 ? 124 : 28
      const padY = 58
      const w = Math.max(140, area.clientWidth - padX)
      const h = Math.max(200, area.clientHeight - padY)
      const count = pref.simple
        ? 1
        : pref.mode === 'Dua'
          ? 2
          : pref.mode === 'Satu'
            ? 1
            : area.clientWidth >= 820
              ? 2
              : 1
      const width = Math.floor(
        pdf && pref.zoom === 0
          ? w / count
          : Math.min(w / count, h * (pdf ? 0.69 : 0.76)) * (pdf && !pref.simple ? pref.zoom : 1),
      )
      const height = Math.floor(pdf && !pref.simple ? Math.round(width * 1.445) : h)
      const next: Layout = {
        width: Math.max(100, width),
        height,
        count,
        font: pref.font,
        line: pref.line,
        family: fontCss,
      }
      setLayout((old) =>
        old &&
        old.width === next.width &&
        old.height === next.height &&
        old.count === count &&
        old.font === next.font &&
        old.line === next.line &&
        old.family === next.family
          ? old
          : next,
      )
    }
    const observer = new ResizeObserver(measure)
    observer.observe(area)
    measure()
    return () => observer.disconnect()
  }, [pref, pdf, fontCss])

  const load = useCallback(
    async (dest: Spot) => {
      if (!layout || !engine.current) return
      reset()
      setIssue('')
      locked.current = true
      setBusy(true)
      const ctrl = (abort.current = new AbortController())
      try {
        const spread = await engine.current.spread(dest, layout, ctrl.signal)
        if (!ctrl.signal.aborted) {
          commit(
            spread,
            Math.max(
              0,
              spread.pages.findIndex((p) => same(p, dest)),
            ),
            false,
          )
        }
      } catch (err) {
        if (!ctrl.signal.aborted) setIssue(reason(err))
      } finally {
        if (!ctrl.signal.aborted) {
          locked.current = false
          setBusy(false)
        }
      }
    },
    [layout, commit, reset],
  )

  const pagination = pdf ? layout?.count : layout
  const reloadSpread = useEffectEvent(() => {
    void load(spot.current)
  })
  useEffect(() => {
    if (opened && pagination) reloadSpread()
  }, [opened, pagination, book.id, book.version])

  const loadMarks = useCallback(async () => {
    setMarks(await listMarks(book.id))
  }, [book.id])

  useEffect(() => {
    void loadMarks()
  }, [loadMarks])

  useEffect(() => {
    if (panel === 'Penanda') void loadMarks()
  }, [panel, loadMarks])

  function navigate(dest: Spot) {
    spot.current = { num: dest.num, anchor: dest.anchor }
    setPanel(undefined)
    void load(dest)
  }

  const finishTurn = useCallback(
    (dir: 1 | -1, next: Spread | null, fromP: number, cancel: boolean) => {
      if (cancel || !next) {
        if (minimal() || fromP <= 0.01) {
          reset()
          return
        }
        const ms = Math.max(160, Math.round(fromP * 250))
        setTurn((t) => (t ? { ...t, animate: { from: fromP, to: 0, ms, commit: false } } : null))
        return
      }
      if (pageSoundRef.current) getAmbientEngine().playPageFlip()
      if (minimal()) {
        commit(next, 0, true)
        reset()
        stage.current?.scrollTo(0, 0)
        return
      }
      const ms = Math.max(220, Math.round((1 - fromP) * 460))
      setTurn({ dir, next, animate: { from: fromP, to: 1, ms, commit: true } })
    },
    [commit, minimal, reset],
  )

  useEffect(() => {
    if (!turn?.animate || !leafRef.current) return
    const { from, to, ms, commit: shouldCommit } = turn.animate
    const single = (layout?.count || 1) === 1
    const fromDeg = angleFor(turn.dir, from, single)
    const toDeg = angleFor(turn.dir, to, single)
    const el = leafRef.current
    const easing = shouldCommit ? 'cubic-bezier(0.32, 0.04, 0.18, 1)' : 'cubic-bezier(0.22, 1, 0.36, 1)'
    const keyframes: Keyframe[] = single
      ? [
          {
            transform: `translateZ(1px) rotateY(${fromDeg}deg)`,
            opacity: turn.dir > 0 ? 1 - Math.max(0, (from - 0.65) / 0.35) : Math.min(1, from / 0.3 + 0.15),
          },
          {
            transform: `translateZ(1px) rotateY(${toDeg}deg)`,
            opacity: turn.dir > 0 ? (to > 0.5 ? 0 : 1) : to > 0.5 ? 1 : 0,
          },
        ]
      : [
          { transform: `translateZ(1px) rotateY(${fromDeg}deg)` },
          { transform: `translateZ(1px) rotateY(${toDeg}deg)` },
        ]
    const anim = el.animate(keyframes, { duration: ms, easing, fill: 'forwards' })
    runningAnim.current = anim
    const sh = shadowRef.current?.animate(
      [
        { opacity: Math.max(0, 1 - from * 1.15) * 0.65 },
        { opacity: Math.max(0, 1 - to * 1.15) * 0.65 },
      ],
      { duration: ms, easing, fill: 'forwards' },
    )
    let alive = true
    void anim.finished
      .then(() => {
        if (!alive) return
        if (shouldCommit && turn.next) {
          commit(turn.next, 0, true)
          stage.current?.scrollTo(0, 0)
        }
        reset()
      })
      .catch(() => {})
    return () => {
      alive = false
      anim.cancel()
      sh?.cancel()
    }
  }, [turn?.animate, turn?.dir, turn?.next, layout?.count, angleFor, commit, reset])

  const flip = useCallback(
    async (dir: number, amount = 0, cancel = false) => {
      if (locked.current || !layout || !frame || !engine.current) return
      const d: 1 | -1 = dir > 0 ? 1 : -1
      const dest = d > 0 ? frame.next : frame.prev
      locked.current = true
      setIssue('')
      setEdgeHover(0)
      if (cancel || !dest) {
        finishTurn(d, null, amount, true)
        return
      }
      const ctrl = (abort.current = new AbortController())
      const slowTimer = window.setTimeout(() => {
        if (!ctrl.signal.aborted) setBusy(true)
      }, 120)
      try {
        const next =
          dragFetch.current && dragFetch.current.dir === d
            ? await dragFetch.current.promise
            : await engine.current.spread(dest, layout, ctrl.signal, !pdf && d < 0)
        window.clearTimeout(slowTimer)
        if (ctrl.signal.aborted) return
        setBusy(false)
        finishTurn(d, next, amount, false)
      } catch (err) {
        window.clearTimeout(slowTimer)
        if (!ctrl.signal.aborted) {
          setIssue(reason(err))
          reset()
        }
      }
    },
    [finishTurn, frame, layout, pdf, reset],
  )

  const touch = useRef<{ id: number; x: number; y: number } | null>(null)
  const turnHandlers = {
    onPointerDown(e: React.PointerEvent<HTMLButtonElement>) {
      if (e.isPrimary && e.pointerType === 'touch') {
        touch.current = { id: e.pointerId, x: e.clientX, y: e.clientY }
      }
    },
    onPointerCancel() {
      touch.current = null
    },
    onPointerUp(e: React.PointerEvent<HTMLButtonElement>) {
      const start = touch.current
      touch.current = null
      if (start?.id === e.pointerId && Math.hypot(e.clientX - start.x, e.clientY - start.y) <= 12) {
        void flip(Number(e.currentTarget.value))
      }
    },
    onClick(e: React.MouseEvent<HTMLButtonElement>) {
      if ((e.nativeEvent as PointerEvent).pointerType !== 'touch') {
        void flip(Number(e.currentTarget.value))
      }
    },
  }

  const flipRef = useRef(flip)
  useEffect(() => {
    flipRef.current = flip
  }, [flip])

  useEffect(() => {
    function keydown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        setPanel(undefined)
        setZen(false)
        return
      }
      if (!opened || /INPUT|SELECT|TEXTAREA/.test((e.target as HTMLElement).tagName)) return
      if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
        e.preventDefault()
        void flipRef.current(e.key === 'ArrowRight' ? 1 : -1)
      } else if (e.key.toLowerCase() === 'f' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault()
        setZen((z) => !z)
      }
    }
    window.addEventListener('keydown', keydown)
    return () => window.removeEventListener('keydown', keydown)
  }, [opened])

  const currentMark = leaf ? marks.find((m) => m.num === leaf.num) : undefined

  async function toggleQuickBookmark() {
    if (!leaf) return
    if (currentMark) {
      await removeMark(currentMark.id)
      await loadMarks()
      showCheer(`Penanda di ${locationOf(book, leaf.num).toLowerCase()} dihapus.`)
    } else {
      await addMark(book.id, locationOf(book, leaf.num), leaf.num, leaf.anchor)
      await loadMarks()
      showCheer(`${locationOf(book, leaf.num)} ditandai! Buka panel Penanda untuk menambah kutipan.`)
    }
  }

  const controls = (name: Panel, icon: React.ReactNode, badge?: boolean) => (
    <button
      className={'icon relative' + (badge ? ' is-lit' : '')}
      disabled={!leaf && name !== 'Suasana'}
      title={name}
      aria-label={name}
      aria-pressed={panel === name}
      onClick={() => {
        setZen(false)
        setPanel(panel === name ? undefined : name)
      }}
    >
      {icon}
      {badge && <i className="tool-dot" aria-hidden="true" />}
    </button>
  )

  const w = layout?.width || 1
  const count = layout?.count || 1
  const moving = !!turn && !!frame
  const from = turn ? (turn.dir > 0 ? count - 1 : 0) : 0
  const pct = leaf ? fraction(leaf.num, leaf.stop, book.total, book.lengths[leaf.num - 1] ?? 0) : 0
  const leftThickness = Math.max(2, Math.min(10, Math.round((pct / 100) * 9) + 2))
  const rightThickness = Math.max(2, Math.min(10, Math.round(((100 - pct) / 100) * 9) + 2))
  const themeClass = pref.theme === 'night' ? 'night' : pref.theme === 'sepia' ? 'warm-sepia' : 'paper'
  const sceneClass = `scene-${pref.scene}${pref.lamp ? ' has-lamp' : ''}`
  const dailyPct = Math.min(100, Math.round((daily.pages / Math.max(1, daily.goal)) * 100))

  const activePosition: Position | null = leaf
    ? {
        num: leaf.num,
        anchor: leaf.anchor,
        stop: leaf.stop,
        revision: savedPos?.revision ?? 1,
        furthest: Math.max(savedPos?.furthest ?? 0, leaf.num),
        far_offset: savedPos?.far_offset ?? leaf.stop,
      }
    : savedPos

  const displayScrub = scrubNum ?? leaf?.num ?? 1
  const scrubPct = Math.round(((displayScrub - 1) / Math.max(1, book.total - 1)) * 100)

  return (
    <main
      className={`reader ${themeClass} ${sceneClass}${zen ? ' zen' : ''}${pref.simple ? ' simple-mode' : ''}`}
    >
      {pref.scene === 'rain' && !pref.reduce && (
        <div className="rain-layer" aria-hidden="true">
          {RAIN_DROPS.map((d, i) => (
            <i
              key={i}
              style={
                {
                  left: d.left + '%',
                  animationDelay: d.delay,
                  animationDuration: d.duration,
                  opacity: d.opacity,
                } as React.CSSProperties
              }
            />
          ))}
        </div>
      )}
      {pref.lamp && <div className="lamp-glow" aria-hidden="true" />}

      <header className="readhead">
        <div className="head-left">
          <button className="icon" aria-label="Kembali ke rak" title="Kembali ke rak" onClick={close}>
            <ArrowLeft />
          </button>
          <div className="head-title">
            <strong className="truncate">{book.title}</strong>
            {leaf && (
              <small>
                {locationOf(book, leaf.num)} dari {book.total}
                {sessionMins > 0 ? ` · ${sessionMins} mnt` : ''}
              </small>
            )}
          </div>
        </div>
        <div className="head-tools">
          <div className="theme-pills" role="group" aria-label="Tema baca">
            {themes.map((t) => (
              <button
                key={t.id}
                type="button"
                title={t.label}
                aria-label={'Tema ' + t.label}
                aria-pressed={pref.theme === t.id}
                onClick={() => change({ theme: t.id })}
              >
                {t.icon}
              </button>
            ))}
          </div>
          <div className="tool-group">
            {controls('Suasana', <Headphones />, ambient !== 'off')}
            {controls('Daftar isi', <List />)}
            <button
              className={'icon' + (currentMark ? ' mark-active' : '')}
              disabled={!leaf}
              title={currentMark ? 'Halaman ini sudah ditandai' : 'Tandai halaman ini'}
              aria-label="Penanda cepat"
              aria-pressed={Boolean(currentMark)}
              onClick={() => void toggleQuickBookmark()}
            >
              <Bookmark fill={currentMark ? 'currentColor' : 'none'} />
            </button>
            {controls('Penanda', <Sparkles />, marks.length > 0)}
            {controls('Pengaturan', <Settings2 />)}
            <button
              className="icon focus-btn"
              disabled={!leaf}
              title={zen ? 'Tampilkan kontrol (F)' : 'Mode fokus (F)'}
              aria-label={zen ? 'Keluar mode fokus' : 'Mode fokus'}
              aria-pressed={zen}
              onClick={() => {
                setPanel(undefined)
                setZen((z) => !z)
              }}
            >
              {zen ? <Eye /> : <EyeOff />}
            </button>
            {document.fullscreenEnabled && (
              <button
                className="icon full"
                title="Layar penuh"
                aria-label="Layar penuh"
                onClick={() =>
                  document.fullscreenElement
                    ? document.exitFullscreen()
                    : document.documentElement.requestFullscreen()
                }
              >
                {full ? <Minimize2 /> : <Maximize2 />}
              </button>
            )}
          </div>
          <button
            className="ask"
            disabled={!leaf}
            aria-label="Tanya Aksa"
            aria-pressed={panel === 'Tanya Aksa'}
            onClick={() => {
              setZen(false)
              setPanel(panel === 'Tanya Aksa' ? undefined : 'Tanya Aksa')
            }}
          >
            <img src="/avatar.webp" alt="" />
            <span>Tanya Aksa</span>
          </button>
        </div>
      </header>

      {cheer && (
        <div className="reader-cheer" role="status" aria-live="polite">
          <img src="/avatar.webp" width={22} height={22} alt="" />
          <span>{cheer}</span>
          <button type="button" aria-label="Tutup pesan" onClick={() => setCheer('')}>
            <X size={13} />
          </button>
        </div>
      )}

      {zen && (
        <button
          type="button"
          className="zen-exit"
          aria-label="Tampilkan kontrol"
          onClick={() => setZen(false)}
        >
          <Eye size={16} />
          <span>Tampilkan kontrol</span>
        </button>
      )}

      <div className="reading-space">
        <section className="read-area">
          <div
            className="stage"
            ref={stage}
            onDoubleClick={(e) => {
              if (e.target === stage.current && opened) setZen((z) => !z)
            }}
          >
            {opened && frame?.prev && !pref.simple && (
              <button
                type="button"
                className="side-turn prev"
                disabled={busy}
                aria-label="Halaman sebelumnya"
                value={-1}
                {...turnHandlers}
              >
                <ChevronLeft size={22} />
              </button>
            )}

            {!opened ? (
              <div className="closed-wrap">
                <button
                  className={'closed ' + (opening ? 'opening' : '')}
                  disabled={opening}
                  aria-label="Buka sampul"
                  onClick={() => {
                    setOpening(true)
                    if (pageSoundRef.current) getAmbientEngine().playPageFlip()
                    setTimeout(() => setOpened(true), minimal() ? 0 : 720)
                  }}
                >
                  <span className="closed-interior" aria-hidden="true">
                    <strong>{book.title}</strong>
                    <small>{book.author || book.format.toUpperCase()}</small>
                  </span>
                  <span className="closed-leaf">
                    <span className="closed-front">
                      <Cover book={book} />
                    </span>
                    <span className="closed-back" aria-hidden="true">
                      <Logo />
                    </span>
                  </span>
                </button>
                <p className="closed-hint">Ketuk sampul untuk membuka buku</p>
              </div>
            ) : !frame || !layout ? (
              <div className="reader-loading">
                <p>{issue || 'Menata lembaran buku…'}</p>
              </div>
            ) : (
              <div
                className={'book-casing ' + (pref.simple ? 'plain-case' : '') + (count === 2 ? ' dual' : ' single')}
                style={
                  {
                    '--stack-l': leftThickness + 'px',
                    '--stack-r': rightThickness + 'px',
                  } as React.CSSProperties
                }
              >
                <div
                  ref={spreadRef}
                  className={
                    'spread ' +
                    (pref.simple ? 'plain ' : '') +
                    (moving ? 'is-turning ' : '') +
                    (edgeHover === 1 && frame.next ? 'peek-next ' : '') +
                    (edgeHover === -1 && frame.prev ? 'peek-prev ' : '')
                  }
                  style={{
                    width: w * count,
                    height: layout.height,
                    touchAction:
                      pref.simple || (pdf && (pref.zoom > 1 || pref.zoom === 0))
                        ? 'auto'
                        : 'pan-y pinch-zoom',
                  }}
                  onPointerLeave={() => {
                    if (!drag.current) setEdgeHover(0)
                  }}
                  onPointerDown={(e) => {
                    if (
                      locked.current ||
                      pref.simple ||
                      !e.isPrimary ||
                      e.button !== 0 ||
                      (pdf && pref.zoom > 1)
                    ) {
                      drag.current = null
                      return
                    }
                    const r = e.currentTarget.getBoundingClientRect()
                    const x = e.clientX - r.left
                    const edge =
                      x < Math.min(54, w * 0.16) ? -1 : x > r.width - Math.min(54, w * 0.16) ? 1 : 0
                    if (!edge && (e.pointerType === 'mouse' || window.getSelection()?.toString())) return
                    if (edge) e.preventDefault()
                    e.currentTarget.setPointerCapture(e.pointerId)
                    drag.current = { x: e.clientX, y: e.clientY, dx: 0, edge, pointer: e.pointerId }
                    dragFetch.current = null
                  }}
                  onPointerMove={(e) => {
                    const d = drag.current
                    if (!d) {
                      if (e.pointerType === 'mouse' && !pref.simple && !locked.current && !(pdf && pref.zoom > 1)) {
                        const r = e.currentTarget.getBoundingClientRect()
                        const x = e.clientX - r.left
                        const zone = Math.min(60, w * 0.18)
                        setEdgeHover(x < zone ? -1 : x > r.width - zone ? 1 : 0)
                      }
                      return
                    }
                    if (d.pointer !== e.pointerId || locked.current) return
                    if (!d.edge && window.getSelection()?.toString()) {
                      drag.current = null
                      return
                    }
                    const dx = e.clientX - d.x
                    if (!d.dx && Math.abs(e.clientY - d.y) > Math.max(8, Math.abs(dx))) {
                      drag.current = null
                      return
                    }
                    if (Math.abs(dx) < 5 && !d.dx) return
                    const dir: 1 | -1 = (d.edge || -Math.sign(dx)) > 0 ? 1 : -1
                    const dest = dir > 0 ? frame.next : frame.prev
                    d.dx = dir * dx < 0 ? dx : 0
                    if (!minimal() && dest && d.dx) {
                      const p = Math.min(0.94, Math.abs(d.dx) / (w * 1.08))
                      setP(p, dir, count === 1)
                      if (!dragFetch.current && layout && engine.current) {
                        const ctrl = (abort.current = new AbortController())
                        const promise = engine.current.spread(dest, layout, ctrl.signal, !pdf && dir < 0, false)
                        dragFetch.current = { dir, promise }
                        setTurn({ dir, next: null })
                        requestAnimationFrame(() => setP(dragP.current, dir, count === 1))
                        void promise
                          .then((next) => {
                            if (!ctrl.signal.aborted)
                              setTurn((cur) => (cur && cur.dir === dir ? { ...cur, next } : cur))
                          })
                          .catch(() => {})
                      }
                    }
                  }}
                  onPointerCancel={() => {
                    drag.current = null
                    setEdgeHover(0)
                    reset()
                  }}
                  onPointerUp={(e) => {
                    const d = drag.current
                    drag.current = null
                    if (!d || locked.current || d.pointer !== e.pointerId) return
                    if (Math.abs(e.clientX - d.x) < 5 && d.edge) {
                      void flip(d.edge)
                      return
                    }
                    if (d.dx) void flip(-Math.sign(d.dx), dragP.current, !canTurn(d.dx, w))
                    else reset()
                  }}
                >
                  {Array.from({ length: count }, (_, i) => {
                    const page = frame.pages[i]
                    const revealUnder = moving && (count === 2 ? from === i : turn.dir > 0)
                    return (
                      <article
                        className={'sheet ' + (count === 2 ? (i ? 'right' : 'left') : 'solo')}
                        key={i}
                        aria-label={page ? locationOf(book, page.num) : 'Kosong'}
                      >
                        <Paper
                          leaf={revealUnder ? (turn.next?.pages[i] ?? page) : page}
                          font={pref.font}
                          line={pref.line}
                          family={fontCss}
                          simple={pref.simple}
                          selectable={!moving}
                        />
                        {i === active && !moving && (
                          <i className="ribbon" key={'r-' + page?.num + '-' + page?.anchor} />
                        )}
                        {revealUnder && <div ref={shadowRef} className="turn-under-shadow" />}
                      </article>
                    )
                  })}
                  {count === 2 && !pref.simple && <div className="spine-gutter" aria-hidden="true" />}
                  {!pref.simple && !moving && frame.next && <i className="corner-curl next" aria-hidden="true" />}
                  {!pref.simple && !moving && frame.prev && <i className="corner-curl prev" aria-hidden="true" />}
                  {moving && frame.pages[from] && (
                    <TurnLeaf
                      leafRef={leafRef}
                      front={
                        count === 1 && turn.dir < 0
                          ? (turn.next?.pages[0] ?? frame.pages[0])
                          : frame.pages[from]
                      }
                      back={count === 2 ? turn.next?.pages[1 - from] : undefined}
                      direction={turn.dir}
                      single={count === 1}
                      font={pref.font}
                      line={pref.line}
                      family={fontCss}
                    />
                  )}
                </div>
              </div>
            )}

            {opened && frame?.next && !pref.simple && (
              <button
                type="button"
                className="side-turn next"
                disabled={busy}
                aria-label="Halaman berikutnya"
                value={1}
                {...turnHandlers}
              >
                <ChevronRight size={22} />
              </button>
            )}
          </div>

          {opened && (
            <footer className="readfoot">
              <div className="foot-dock">
                {book.total > 1 ? (
                  <div className="foot-scrubber">
                    {scrubNum !== null && (
                      <span className="scrub-tip" style={{ left: `${Math.min(92, Math.max(8, scrubPct))}%` }}>
                        {locationOf(book, scrubNum)} · {scrubPct}%
                      </span>
                    )}
                    <input
                      type="range"
                      aria-label={'Lompat cepat ' + (pdf ? 'halaman' : 'bab')}
                      min={1}
                      max={book.total}
                      value={displayScrub}
                      onChange={(e) => setScrubNum(Number(e.target.value))}
                      onPointerUp={() => {
                        if (scrubNum !== null) {
                          const target = scrubNum
                          setScrubNum(null)
                          if (target !== leaf?.num) navigate({ num: target, anchor: 0 })
                        }
                      }}
                      onKeyUp={(e) => {
                        if (scrubNum !== null && ['ArrowLeft', 'ArrowRight', 'Home', 'End', 'Enter'].includes(e.key)) {
                          const target = scrubNum
                          setScrubNum(null)
                          if (target !== leaf?.num) navigate({ num: target, anchor: 0 })
                        }
                      }}
                    />
                  </div>
                ) : (
                  <div className="foot-track" aria-hidden="true">
                    <span style={{ width: pct + '%' }} />
                  </div>
                )}

                <div className="foot-nav">
                  <button
                    className="icon"
                    disabled={busy || !frame?.prev}
                    aria-label="Sebelumnya"
                    value={-1}
                    {...turnHandlers}
                  >
                    <ChevronLeft />
                  </button>
                  <div className="page-pills">
                    {frame?.pages.map((p, i) => (
                      <button
                        key={i}
                        className="pagepick"
                        aria-pressed={i === active}
                        disabled={busy}
                        onClick={() => commit(frame, i, false)}
                      >
                        {locationOf(book, p.num)}
                        {!pdf && ' · ' + (p.anchor + 1)}
                      </button>
                    ))}
                  </div>
                  <button
                    className="icon"
                    disabled={busy || !frame?.next}
                    aria-label="Berikutnya"
                    value={1}
                    {...turnHandlers}
                  >
                    <ChevronRight />
                  </button>
                  {leaf && <small className="pct-badge">{pct}%</small>}
                </div>
                <div className="status" aria-live="polite">
                  {issue ? (
                    <>
                      <span role="alert">{issue}</span>
                      <button className="link" onClick={() => void load(spot.current)}>
                        Coba lagi
                      </button>
                    </>
                  ) : (
                    <small className="session-foot">
                      {busy ? (
                        'Menata halaman…'
                      ) : (
                        <>
                          <Clock size={12} />
                          <span>
                            Hari ini {daily.pages}/{daily.goal} hal
                            {sessionMins > 0 ? ` · Sesi ${sessionMins} mnt` : ''}
                            {ambient !== 'off' ? ` · Suara ${AMBIENTS.find((a) => a.id === ambient)?.label}` : ''}
                          </span>
                        </>
                      )}
                    </small>
                  )}
                  {returnTo && (
                    <button
                      className="return-pill"
                      onClick={() => {
                        navigate(returnTo)
                        setReturnTo(undefined)
                      }}
                    >
                      Kembali ke bacaan
                    </button>
                  )}
                </div>
              </div>
            </footer>
          )}
        </section>

        {panel && (
          <>
            <div className="side-scrim" onClick={() => setPanel(undefined)} aria-hidden="true" />
            <aside className="side" role="complementary" aria-label={panel}>
              <div className="side-head">
                <h3 className="row">
                  {panel === 'Tanya Aksa' && <img src="/avatar.webp" width="38" alt="Aksa" />}
                  {panel === 'Suasana'
                    ? 'Suasana & Suara'
                    : panel === 'Penanda'
                      ? 'Penanda & Kutipan'
                      : panel}
                </h3>
                <button className="icon" aria-label="Tutup panel" onClick={() => setPanel(undefined)}>
                  <X />
                </button>
              </div>
              <div className="side-body">
                {panel === 'Suasana' && (
                  <div className="grid gap-5">
                    <div>
                      <span className="setting-label">Suasana meja baca</span>
                      <div className="scene-grid" role="group" aria-label="Pilihan suasana meja">
                        {SCENES.map((s) => (
                          <button
                            key={s.id}
                            type="button"
                            className={'scene-card scene-opt-' + s.id}
                            aria-pressed={pref.scene === s.id}
                            onClick={() => change({ scene: s.id })}
                          >
                            <span className="scene-preview" aria-hidden="true" />
                            <strong>{s.label}</strong>
                            <small>{s.desc}</small>
                          </button>
                        ))}
                      </div>
                    </div>

                    <label className="row between setting-toggle-row">
                      <span className="row">
                        <LampDesk size={17} />
                        Lampu baca hangat
                      </span>
                      <input
                        type="checkbox"
                        checked={pref.lamp}
                        onChange={(e) => change({ lamp: e.target.checked })}
                      />
                    </label>

                    <div className="drawer-divider" />

                    <div className="grid gap-3">
                      <span className="setting-label">Suara relaksasi (100% offline)</span>
                      <div className="ambient-grid" role="group" aria-label="Suara latar">
                        {AMBIENTS.map((a) => (
                          <button
                            key={a.id}
                            type="button"
                            className="ambient-pill"
                            aria-pressed={ambient === a.id}
                            onClick={() => selectAmbient(a.id)}
                          >
                            {a.icon}
                            <span>{a.label}</span>
                          </button>
                        ))}
                      </div>
                      {ambient !== 'off' && (
                        <label className="grid gap-1">
                          <span className="row between">
                            <small className="row">
                              <Volume2 size={14} /> Volume suara
                            </small>
                            <small>{Math.round(pref.soundVolume * 100)}%</small>
                          </span>
                          <input
                            type="range"
                            min={0.05}
                            max={1}
                            step={0.05}
                            value={pref.soundVolume}
                            onChange={(e) => change({ soundVolume: Number(e.target.value) })}
                          />
                        </label>
                      )}
                      <label className="row between setting-toggle-row">
                        <span>Efek suara balik halaman</span>
                        <input
                          type="checkbox"
                          checked={pref.pageSound}
                          onChange={(e) => change({ pageSound: e.target.checked })}
                        />
                      </label>
                    </div>

                    <div className="drawer-divider" />

                    <div className="daily-card">
                      <div className="row between">
                        <strong>Target baca hari ini</strong>
                        <small>
                          {daily.pages}/{daily.goal} hal
                          {daily.streak > 0 ? ` · ${daily.streak} hari beruntun` : ''}
                        </small>
                      </div>
                      <div className="daily-bar" aria-hidden="true">
                        <span style={{ width: dailyPct + '%' }} />
                      </div>
                      <div className="row between">
                        <small>Target harian</small>
                        <div className="goal-pills">
                          {[5, 10, 15, 25, 40].map((g) => (
                            <button
                              key={g}
                              type="button"
                              aria-pressed={daily.goal === g}
                              onClick={() => setDaily((cur) => updateDailyGoal(cur, g))}
                            >
                              {g}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                {panel === 'Daftar isi' && (
                  <>
                    <form
                      className="grid gap-3 pb-3"
                      onSubmit={(e) => {
                        e.preventDefault()
                        navigate({ num: Number(new FormData(e.currentTarget).get('num')), anchor: 0 })
                      }}
                    >
                      <label>
                        Lompat ke {pdf ? 'halaman' : 'bab'} (1–{book.total})
                        <input required type="number" name="num" min={1} max={book.total} />
                      </label>
                      <button className="primary">Buka</button>
                    </form>
                    {book.toc.map((item, i) => (
                      <button
                        className={'toc' + (leaf && item.num === leaf.num ? ' current' : '')}
                        key={i}
                        onClick={() => navigate({ num: item.num, anchor: 0 })}
                      >
                        <span>{item.label}</span>
                        <small>{item.num}</small>
                      </button>
                    ))}
                  </>
                )}

                {panel === 'Pengaturan' && (
                  <div className="grid gap-5">
                    <div>
                      <span className="setting-label">Tema ruang baca</span>
                      <div className="theme-cards" role="group" aria-label="Pilihan tema">
                        {themes.map((t) => (
                          <button
                            key={t.id}
                            type="button"
                            className={'theme-card ' + (t.id === 'sepia' ? 'warm-sepia' : t.id)}
                            aria-pressed={pref.theme === t.id}
                            onClick={() => change({ theme: t.id })}
                          >
                            {t.icon}
                            <span>{t.label}</span>
                          </button>
                        ))}
                      </div>
                    </div>
                    <label>
                      Tampilan halaman
                      <select value={pref.mode} onChange={(e) => change({ mode: e.target.value })}>
                        {['Otomatis', 'Satu', 'Dua'].map((m) => (
                          <option key={m}>{m}</option>
                        ))}
                      </select>
                    </label>
                    {!pdf || pref.simple ? (
                      <>
                        <div>
                          <span className="setting-label">Jenis huruf baca</span>
                          <div className="font-cards" role="group" aria-label="Pilihan jenis huruf">
                            {(Object.keys(FONT_STACKS) as FontStyle[]).map((key) => (
                              <button
                                key={key}
                                type="button"
                                className="font-card"
                                aria-pressed={pref.fontFamily === key}
                                onClick={() => change({ fontFamily: key })}
                              >
                                <span style={{ fontFamily: FONT_STACKS[key].css }}>
                                  {FONT_STACKS[key].sample}
                                </span>
                                <small>{FONT_STACKS[key].label}</small>
                              </button>
                            ))}
                          </div>
                        </div>
                        <label>
                          Ukuran huruf · {pref.font}px
                          <input
                            type="range"
                            min="14"
                            max="30"
                            value={pref.font}
                            onChange={(e) => change({ font: +e.target.value })}
                          />
                        </label>
                        <label>
                          Spasi baris · {pref.line}
                          <input
                            type="range"
                            min="1.2"
                            max="2"
                            step=".1"
                            value={pref.line}
                            onChange={(e) => change({ line: +e.target.value })}
                          />
                        </label>
                      </>
                    ) : (
                      <label>
                        Zoom PDF
                        <select value={pref.zoom} onChange={(e) => change({ zoom: +e.target.value })}>
                          {[0, 0.8, 1, 1.25, 1.5, 2].map((n) => (
                            <option value={n} key={n}>
                              {n ? n * 100 + '%' : 'Pas ke lebar'}
                            </option>
                          ))}
                        </select>
                      </label>
                    )}
                    {(['simple', 'dark', 'reduce'] as const).map((k, i) => (
                      <label className="row setting-check" key={k}>
                        <input
                          type="checkbox"
                          checked={pref[k]}
                          onChange={(e) => change({ [k]: e.target.checked })}
                        />
                        {['Mode teks sederhana', 'Tema gelap', 'Minim gerak'][i]}
                      </label>
                    ))}
                  </div>
                )}

                {panel === 'Penanda' && (
                  <>
                    <form
                      className="grid gap-3 pb-4"
                      onSubmit={async (e) => {
                        e.preventDefault()
                        if (!leaf) return
                        const f = e.currentTarget
                        const fd = new FormData(f)
                        const name = String(fd.get('name') ?? '').trim()
                        const note = String(fd.get('note') ?? '').trim()
                        if (!name) return
                        await addMark(book.id, name, leaf.num, leaf.anchor, note)
                        f.reset()
                        await loadMarks()
                      }}
                    >
                      <label>
                        Nama penanda
                        <input
                          name="name"
                          maxLength={80}
                          required
                          placeholder={'Misal: ' + (leaf ? locationOf(book, leaf.num) + ' favorit' : 'Bagian favorit')}
                        />
                      </label>
                      <label>
                        Catatan atau kutipan (opsional)
                        <textarea
                          name="note"
                          rows={2}
                          maxLength={320}
                          placeholder="Tulis kalimat berkesan atau catatan kecilmu…"
                        />
                      </label>
                      <button className="primary" disabled={!leaf}>
                        <Check size={16} />
                        Simpan penanda &amp; catatan
                      </button>
                    </form>
                    {!marks.length && (
                      <p className="mt-2">
                        Belum ada penanda atau kutipan tersimpan. Ketuk ikon pita di atas untuk menandai cepat.
                      </p>
                    )}
                    <div className="mark-list">
                      {marks.map((m) => (
                        <div className="mark-item" key={m.id}>
                          <div className="row between">
                            <button className="mark-go" onClick={() => navigate(m)}>
                              <strong>{m.name}</strong>
                              <small>{locationOf(book, m.num)}</small>
                            </button>
                            <button
                              className="icon"
                              aria-label={'Hapus ' + m.name}
                              onClick={async () => {
                                await removeMark(m.id)
                                await loadMarks()
                              }}
                            >
                              <X size={16} />
                            </button>
                          </div>
                          {m.note && <blockquote className="mark-quote">“{m.note}”</blockquote>}
                        </div>
                      ))}
                    </div>
                  </>
                )}

                {panel === 'Tanya Aksa' && activePosition && (
                  <Chat
                    book={book}
                    position={activePosition}
                    offline={offline}
                    go={(dest) => {
                      setReturnTo(spot.current)
                      navigate(dest)
                    }}
                  />
                )}
              </div>
            </aside>
          </>
        )}
      </div>
    </main>
  )
}
