import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent } from 'react'
import { createPortal } from 'react-dom'
import { motion } from 'framer-motion'
import { ArrowLeft, ChevronDown, ChevronUp, Eye, GripVertical, Heart, MessageCircle, Plus, Share2, X } from 'lucide-react'
import { detectContentPlatform, resolveContentLink } from '../../utils/resolveContentLink'
import { executeTrade, CURRENT_USER_HANDLE, getWalletBalance } from '../../data/appStore'
import { formatCompactNumber } from '../../utils/formatCompact'
import {
  buildOpenBets,
  DEFAULT_PROMOTION_THRESHOLD,
  formatResolutionDate,
  formatTimeLeftFromTimestamp,
  mulberry32
} from '../../data/discoveryMock'
import {
  buildMarketName,
  extractTrendName,
  formatMarketMultiplier,
  formatMarketWindow
} from '../../utils/marketName'
import type { BatchPreviewItem, ViralityMetricKind, Wager } from '../../types/discovery'
import SlideToLock from '../shared/SlideToLock'
import { TradeAmountTicket } from '../orderbook/TradeAmountTicket'
import { playSliderClick } from '../../audio/sfx'
import { DEFAULT_VIRALITY_MIX, roundWeightedViralityValue } from '../../utils/viralityTrack'
import './CreateWagerView.css'

const mixFromRank = (count: number): number[] => {
  if (count <= 0) return []
  if (count === 1) return [100]
  if (count === 2) return [70, 30]
  if (count === 3) return [50, 30, 20]
  const weights = Array.from({ length: count }, (_, i) => count - i)
  const sum = weights.reduce((a, b) => a + b, 0)
  const raw = weights.map((w) => Math.floor((100 * w) / sum))
  raw[0] += 100 - raw.reduce((a, b) => a + b, 0)
  return raw
}

const MIN_MIX = 5
const MIN_METRIC_MIX = 1
const ODDS_MIN = 5
const ODDS_MAX = 95
/** Grip travel stays inside the track so 5¢ / 95¢ labels still fit. */
const ODDS_VISUAL_INSET = 16

const oddsToVisualPct = (odds: number) => {
  const t = (odds - ODDS_MIN) / (ODDS_MAX - ODDS_MIN)
  return ODDS_VISUAL_INSET + t * (100 - 2 * ODDS_VISUAL_INSET)
}

const visualPctToOdds = (pct: number) => {
  const t = (pct - ODDS_VISUAL_INSET) / (100 - 2 * ODDS_VISUAL_INSET)
  return Math.round(Math.min(ODDS_MAX, Math.max(ODDS_MIN, ODDS_MIN + t * (ODDS_MAX - ODDS_MIN))))
}

const applyRankMix = <T extends { importance: number }>(items: T[]): T[] => {
  const mix = mixFromRank(items.length)
  return items.map((item, i) => ({ ...item, importance: mix[i] ?? 0 }))
}

const sortLinksByMix = <T extends { id: string; importance: number }>(items: T[]): T[] =>
  [...items].sort((a, b) => b.importance - a.importance || a.id.localeCompare(b.id))

const clipLabel = (url: string, handle?: string) => {
  if (handle) return handle.replace(/^@/, '')
  try {
    const path = new URL(url).pathname.replace(/\/+$/, '')
    const last = path.split('/').filter(Boolean).pop() ?? url
    return decodeURIComponent(last).replace(/^@/, '')
  } catch {
    return url
  }
}

const VIRALITY_METRICS: ViralityMetricKind[] = ['views', 'likes', 'shares', 'comments']

const emptyMetricMix = (): Record<ViralityMetricKind, number> => ({
  views: 0,
  likes: 0,
  shares: 0,
  comments: 0
})

const allocateMetricMix = (
  keys: ViralityMetricKind[],
  seed: Partial<Record<ViralityMetricKind, number>> = {}
): Record<ViralityMetricKind, number> => {
  const next = emptyMetricMix()
  if (keys.length === 0) return { ...DEFAULT_VIRALITY_MIX }
  if (keys.length === 1) {
    next[keys[0]] = 100
    return next
  }
  const raw = keys.map((k) => {
    const seeded = seed[k]
    const base = typeof seeded === 'number' && seeded > 0 ? seeded : DEFAULT_VIRALITY_MIX[k]
    return Math.max(MIN_METRIC_MIX, base)
  })
  const sum = raw.reduce((a, b) => a + b, 0) || keys.length
  let used = 0
  keys.forEach((k, i) => {
    const last = i === keys.length - 1
    const value = last
      ? Math.max(MIN_METRIC_MIX, 100 - used)
      : Math.max(MIN_METRIC_MIX, Math.round((100 * raw[i]) / sum))
    next[k] = value
    used += value
  })
  const total = keys.reduce((s, k) => s + next[k], 0)
  if (total !== 100) {
    const bump = 100 - total
    const target = keys.reduce((best, k) => (next[k] >= next[best] ? k : best), keys[0])
    next[target] = Math.max(MIN_METRIC_MIX, next[target] + bump)
  }
  return next
}

const parseCompactCount = (raw: string): number | null => {
  const t = raw.trim().toLowerCase().replace(/,/g, '').replace(/\s+/g, '')
  if (!t) return null
  const m = t.match(/^([\d.]+)([kmb])?$/)
  if (!m) return null
  const n = Number(m[1])
  if (!Number.isFinite(n) || n < 0) return null
  const mul = m[2] === 'b' ? 1_000_000_000 : m[2] === 'm' ? 1_000_000 : m[2] === 'k' ? 1_000 : 1
  return Math.round(n * mul)
}

const pad2 = (n: number) => String(n).padStart(2, '0')
const toDatetimeLocal = (ms: number) => {
  const d = new Date(ms)
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}T${pad2(d.getHours())}:${pad2(d.getMinutes())}`
}

const CLOSE_WINDOWS = [
  { id: '1h', label: '1h', ms: 60 * 60 * 1000 },
  { id: '6h', label: '6h', ms: 6 * 60 * 60 * 1000 },
  { id: '12h', label: '12h', ms: 12 * 60 * 60 * 1000 },
  { id: '1d', label: '1d', ms: 24 * 60 * 60 * 1000 },
  { id: '3d', label: '3d', ms: 3 * 24 * 60 * 60 * 1000 },
  { id: '7d', label: '7d', ms: 7 * 24 * 60 * 60 * 1000 }
] as const

const DEFAULT_CLOSE_MS = 7 * 24 * 60 * 60 * 1000
const CLOSE_WINDOW_TOLERANCE_MS = 90_000

/** -------------------------------------------------------------------------
 * Create Wager overlay — a centered modal dialog rendered by the parent
 * Layout on top of whatever page is open (main or discovery). UI-only:
 * publishing hands the new Wager back via onPublish.
 * --------------------------------------------------------------------- */
export const CreateWagerView = ({ onClose, onPublish }: { onClose: () => void; onPublish: (w: Wager) => void }) => {
  type ViralityMetric = ViralityMetricKind
  type WagerLink = {
    id: string
    url: string
    platform: 'tiktok' | 'instagram' | 'youtube' | 'other'
    thumbnailUrl: string
    thumbnailLoading?: boolean
    views: number | null
    likes: number | null
    shares: number | null
    comments: number | null
    handle?: string
    importance: number
  }

  const [title, setTitle] = useState('')
  const [linkInput, setLinkInput] = useState('')
  const [links, setLinks] = useState<WagerLink[]>([])
  const [isAddingLink, setIsAddingLink] = useState(false)
  const [side, setSide] = useState<'yes' | 'no'>('yes')
  const [yesOdds, setYesOdds] = useState(50)
  const [buyAmount, setBuyAmount] = useState('50')
  const [goalMetrics, setGoalMetrics] = useState<Set<ViralityMetric>>(() => new Set())
  const [metricMix, setMetricMix] = useState<Record<ViralityMetric, number>>(() => ({ ...DEFAULT_VIRALITY_MIX }))
  const [metricGoalDrafts, setMetricGoalDrafts] = useState<Partial<Record<ViralityMetric | 'combined', string>>>({})
  const [goalMultiplier, setGoalMultiplier] = useState(5)
  const [resolutionAt, setResolutionAt] = useState(() => toDatetimeLocal(Date.now() + DEFAULT_CLOSE_MS))
  const [closePickerOpen, setClosePickerOpen] = useState(false)
  const [closePickerPos, setClosePickerPos] = useState<{
    top: number
    left: number
    width: number
  } | null>(null)
  const closeFieldRef = useRef<HTMLDivElement>(null)
  const closePopoverRef = useRef<HTMLDivElement>(null)

  const noOdds = 100 - yesOdds
  const yesVisualPct = oddsToVisualPct(yesOdds)
  const noVisualPct = 100 - yesVisualPct
  const seedUsd = Math.max(0, Number.parseFloat(buyAmount) || 0)
  const walletBalance = getWalletBalance()
  const lineOdds = side === 'yes' ? yesOdds : noOdds
  const potentialMultiplier = lineOdds > 0 ? 100 / lineOdds : 0
  const potentialProfit = seedUsd > 0 && lineOdds > 0 ? seedUsd * (potentialMultiplier - 1) : 0
  const potentialProfitLabel = potentialProfit.toFixed(2)
  const potentialMultiplierLabel = potentialMultiplier.toFixed(1)
  const trendName = extractTrendName(title)
  const canPublish =
    trendName.length >= 2 &&
    links.length >= 1 &&
    !isAddingLink &&
    !links.some(l => l.thumbnailLoading)

  const GOAL_MULT_MIN = 2
  const GOAL_MULT_MAX = 25
  const METRIC_META: Record<ViralityMetric, { label: string; Icon: typeof Eye }> = {
    views: { label: 'Views', Icon: Eye },
    likes: { label: 'Likes', Icon: Heart },
    shares: { label: 'Shares', Icon: Share2 },
    comments: { label: 'Comments', Icon: MessageCircle }
  }
  const isCombined = goalMetrics.size === 0
  const selectedMetrics = isCombined
    ? VIRALITY_METRICS
    : VIRALITY_METRICS.filter((m) => goalMetrics.has(m))
  const metricListLabel = isCombined
    ? 'combined'
    : selectedMetrics.map((m) => METRIC_META[m].label.toLowerCase()).join(' + ')
  const selectedMetricsKey = selectedMetrics.join(',')
  const activeMix = useMemo(
    () => allocateMetricMix(selectedMetrics, metricMix),
    [selectedMetrics, selectedMetricsKey, metricMix]
  )
  const metricMixPercents = selectedMetrics.map((m) => activeMix[m] ?? 0)
  const currentFor = (metric: ViralityMetric) =>
    links.reduce((sum, link) => sum + (link[metric] ?? 0), 0)
  const combinedCurrent = roundWeightedViralityValue(selectedMetrics, activeMix, currentFor)
  const goalFor = (metric: ViralityMetric) =>
    parseCompactCount(metricGoalDrafts[metric] ?? '') ?? Math.round(currentFor(metric) * goalMultiplier)
  const goalTarget = isCombined
    ? parseCompactCount(metricGoalDrafts.combined ?? '') ?? Math.round(combinedCurrent * goalMultiplier)
    : roundWeightedViralityValue(selectedMetrics, activeMix, goalFor)
  const parsedResolution = useMemo(() => new Date(resolutionAt).getTime(), [resolutionAt])
  const multiplierLabel = formatMarketMultiplier(goalTarget, combinedCurrent, goalMultiplier)
  const windowLabel = formatMarketWindow(parsedResolution)
  const generatedName = buildMarketName({
    trend: trendName || 'Your trend',
    multiplierLabel,
    windowLabel
  })
  const closesLabel = useMemo(() => {
    if (!Number.isFinite(parsedResolution)) return 'Pick a close time'
    return new Date(parsedResolution).toLocaleString(undefined, {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      hour: 'numeric',
      minute: '2-digit'
    })
  }, [parsedResolution])
  const closeDate = resolutionAt.slice(0, 10)
  const closeTime = resolutionAt.slice(11, 16)
  const minCloseDate = toDatetimeLocal(Date.now()).slice(0, 10)
  const activeCloseWindow = useMemo(() => {
    const target = new Date(resolutionAt).getTime()
    if (!Number.isFinite(target)) return null
    const now = Date.now()
    let best: (typeof CLOSE_WINDOWS)[number]['id'] | null = null
    let bestDiff = CLOSE_WINDOW_TOLERANCE_MS
    for (const window of CLOSE_WINDOWS) {
      const diff = Math.abs(target - (now + window.ms))
      if (diff <= bestDiff) {
        bestDiff = diff
        best = window.id
      }
    }
    return best
  }, [resolutionAt])

  const updateClosePickerPos = useCallback(() => {
    const rect = closeFieldRef.current?.getBoundingClientRect()
    if (!rect) return
    const width = Math.max(rect.width, 280)
    const estimatedHeight = 168
    const margin = 12
    const spaceBelow = window.innerHeight - rect.bottom - margin
    const spaceAbove = rect.top - margin
    const placement: 'above' | 'below' =
      spaceBelow < estimatedHeight && spaceAbove > spaceBelow ? 'above' : 'below'
    const left = Math.min(
      Math.max(rect.left, margin),
      Math.max(margin, window.innerWidth - width - margin)
    )
    setClosePickerPos({
      top: placement === 'above' ? Math.max(margin, rect.top - estimatedHeight - 6) : rect.bottom + 6,
      left,
      width
    })
  }, [])

  const applyCloseWindow = (ms: number) => {
    setResolutionAt(toDatetimeLocal(Date.now() + ms))
    setClosePickerOpen(false)
  }

  const setCloseDatePart = (date: string) => {
    if (!date) return
    setResolutionAt(`${date}T${closeTime || '12:00'}`)
  }

  const setCloseTimePart = (time: string) => {
    if (!time) return
    setResolutionAt(`${closeDate || minCloseDate}T${time}`)
  }

  useEffect(() => {
    if (!closePickerOpen) return
    updateClosePickerPos()
    const onScrollOrResize = () => updateClosePickerPos()
    window.addEventListener('resize', onScrollOrResize)
    window.addEventListener('scroll', onScrollOrResize, true)
    return () => {
      window.removeEventListener('resize', onScrollOrResize)
      window.removeEventListener('scroll', onScrollOrResize, true)
    }
  }, [closePickerOpen, updateClosePickerPos])

  useEffect(() => {
    if (!closePickerOpen) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setClosePickerOpen(false)
    }
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node | null
      if (!target) return
      if (closeFieldRef.current?.contains(target)) return
      if (closePopoverRef.current?.contains(target)) return
      const active = document.activeElement
      if (
        active instanceof HTMLInputElement &&
        closePopoverRef.current?.contains(active) &&
        (active.type === 'date' || active.type === 'time')
      ) {
        return
      }
      setClosePickerOpen(false)
    }
    window.addEventListener('keydown', onKey)
    window.addEventListener('pointerdown', onPointerDown)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('pointerdown', onPointerDown)
    }
  }, [closePickerOpen])

  const mixPercents = useMemo(
    () => (links.length ? links.map((l) => l.importance) : []),
    [links]
  )
  const dragFromRef = useRef<number | null>(null)
  const pasteRef = useRef<HTMLInputElement>(null)
  const oddsTrackRef = useRef<HTMLDivElement>(null)
  const oddsGestureRef = useRef<{
    pointerId: number
    startX: number
    dragged: boolean
    tapSide: 'yes' | 'no' | null
  } | null>(null)
  const skipOddsClickRef = useRef(false)
  const yesOddsTickRef = useRef(yesOdds)
  const mixTickRef = useRef<number | null>(null)
  const linksRef = useRef(links)
  linksRef.current = links
  const mixBarRef = useRef<HTMLDivElement>(null)
  const mixDragRef = useRef<number | null>(null)
  const metricMixBarRef = useRef<HTMLDivElement>(null)
  const metricMixDragRef = useRef<number | null>(null)
  const metricMixTickRef = useRef<number | null>(null)
  const metricMixRef = useRef(metricMix)
  metricMixRef.current = activeMix
  const selectedMetricsRef = useRef(selectedMetrics)
  selectedMetricsRef.current = selectedMetrics

  const setOddsFromClientX = (clientX: number) => {
    const el = oddsTrackRef.current
    if (!el) return
    const rect = el.getBoundingClientRect()
    if (rect.width <= 0) return
    const t = ((clientX - rect.left) / rect.width) * 100
    const next = visualPctToOdds(t)
    if (yesOddsTickRef.current !== next) {
      yesOddsTickRef.current = next
      playSliderClick()
    }
    setYesOdds(next)
  }

  const onOddsPointerDown = (e: ReactPointerEvent, tapSide: 'yes' | 'no' | null) => {
    e.preventDefault()
    e.stopPropagation()
    skipOddsClickRef.current = false
    try {
      e.currentTarget.setPointerCapture(e.pointerId)
    } catch {
      /* synthetic events / already captured */
    }
    const immediatelyDrag = tapSide === null
    oddsGestureRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      dragged: immediatelyDrag,
      tapSide,
    }
    if (immediatelyDrag) setOddsFromClientX(e.clientX)
  }

  const onOddsPointerMove = (e: ReactPointerEvent) => {
    const g = oddsGestureRef.current
    if (!g || g.pointerId !== e.pointerId) return
    if (!g.dragged && Math.abs(e.clientX - g.startX) >= 8) g.dragged = true
    if (g.dragged) setOddsFromClientX(e.clientX)
  }

  const onOddsPointerEnd = (e: ReactPointerEvent) => {
    const g = oddsGestureRef.current
    if (!g || g.pointerId !== e.pointerId) return
    if (!g.dragged && g.tapSide) setSide(g.tapSide)
    skipOddsClickRef.current = g.dragged
    oddsGestureRef.current = null
  }

  const onOddsSideClick = (next: 'yes' | 'no') => (e: ReactMouseEvent) => {
    e.preventDefault()
    if (skipOddsClickRef.current) {
      skipOddsClickRef.current = false
      return
    }
    setSide(next)
  }

  const setMixFromClientX = (clientX: number, dividerIndex: number) => {
    const el = mixBarRef.current
    if (!el) return
    const rect = el.getBoundingClientRect()
    if (rect.width <= 0) return
    const pct = ((clientX - rect.left) / rect.width) * 100
    const prev = linksRef.current
    if (dividerIndex < 0 || dividerIndex >= prev.length - 1) return
    const mix = prev.map((l) => l.importance)
    const before = mix.slice(0, dividerIndex).reduce((a, b) => a + b, 0)
    const pair = mix[dividerIndex] + mix[dividerIndex + 1]
    const left = Math.max(MIN_MIX, Math.min(pair - MIN_MIX, Math.round(pct - before)))
    if (mix[dividerIndex] === left) return
    if (mixTickRef.current !== left) {
      mixTickRef.current = left
      playSliderClick()
    }
    const next = prev.map((l, i) => {
      if (i === dividerIndex) return { ...l, importance: left }
      if (i === dividerIndex + 1) return { ...l, importance: pair - left }
      return l
    })
    linksRef.current = next
    setLinks(next)
  }

  const endMixDrag = () => {
    mixDragRef.current = null
  }

  const setMetricMixFromClientX = (clientX: number, dividerIndex: number) => {
    const el = metricMixBarRef.current
    if (!el) return
    const keys = selectedMetricsRef.current
    if (dividerIndex < 0 || dividerIndex >= keys.length - 1) return
    const rect = el.getBoundingClientRect()
    if (rect.width <= 0) return
    const pct = ((clientX - rect.left) / rect.width) * 100
    const mix = keys.map((k) => metricMixRef.current[k] ?? 0)
    const before = mix.slice(0, dividerIndex).reduce((a, b) => a + b, 0)
    const pair = mix[dividerIndex] + mix[dividerIndex + 1]
    const left = Math.max(MIN_METRIC_MIX, Math.min(pair - MIN_METRIC_MIX, Math.round(pct - before)))
    if (mix[dividerIndex] === left) return
    if (metricMixTickRef.current !== left) {
      metricMixTickRef.current = left
      playSliderClick()
    }
    const next = { ...emptyMetricMix() }
    keys.forEach((k, i) => {
      if (i === dividerIndex) next[k] = left
      else if (i === dividerIndex + 1) next[k] = pair - left
      else next[k] = mix[i] ?? 0
    })
    metricMixRef.current = next
    setMetricMix(next)
  }

  const endMetricMixDrag = () => {
    metricMixDragRef.current = null
  }

  const moveLink = (from: number, to: number) => {
    if (from === to || from < 0 || to < 0 || from >= links.length || to >= links.length) return
    setLinks((prev) => {
      const next = [...prev]
      const [item] = next.splice(from, 1)
      next.splice(to, 0, item)
      return sortLinksByMix(next)
    })
  }

  const bumpMix = (index: number, delta: number) => {
    setLinks((prev) => {
      if (prev.length < 2 || index < 0 || index >= prev.length) return prev
      const other = index === prev.length - 1 ? index - 1 : index + 1
      const a = prev[index].importance
      const b = prev[other].importance
      const take = Math.min(Math.abs(delta), delta > 0 ? b - MIN_MIX : a - MIN_MIX)
      if (take <= 0) return prev
      const signed = delta > 0 ? take : -take
      return sortLinksByMix(
        prev.map((l, i) => {
          if (i === index) return { ...l, importance: a + signed }
          if (i === other) return { ...l, importance: b - signed }
          return l
        })
      )
    })
  }

  const toggleMetric = (metric: ViralityMetric) => {
    setGoalMetrics((prev) => {
      const next = new Set(prev)
      if (next.has(metric)) next.delete(metric)
      else next.add(metric)
      return next
    })
  }

  const platformLabel = (p: WagerLink['platform']) =>
    ({ tiktok: 'TikTok', instagram: 'Instagram', youtube: 'YouTube / Shorts', other: 'Link' }[p])

  const addLink = async () => {
    const url = linkInput.trim()
    if (!url || isAddingLink) return

    const id = `lnk-${Date.now()}-${links.length}`
    const platform = detectContentPlatform(url)
    setLinks((prev) =>
      applyRankMix([
        ...prev,
        {
          id,
          url,
          platform,
          thumbnailUrl: '',
          thumbnailLoading: true,
          views: null,
          likes: null,
          shares: null,
          comments: null,
          importance: 0
        }
      ])
    )
    setLinkInput('')
    setIsAddingLink(true)

    try {
      const resolved = await resolveContentLink(url)
      setLinks(prev =>
        prev.map(l =>
          l.id === id
            ? {
                ...l,
                platform: resolved.platform,
                thumbnailUrl: resolved.thumbnailUrl,
                thumbnailLoading: false,
                views: resolved.views ?? null,
                likes: resolved.likes ?? null,
                shares: resolved.shares ?? null,
                comments: resolved.comments ?? null,
                handle: resolved.authorHandle ?? resolved.authorName
              }
            : l
        )
      )
    } catch {
      setLinks(prev =>
        prev.map(l =>
          l.id === id
            ? {
                ...l,
                thumbnailUrl: '',
                thumbnailLoading: false
              }
            : l
        )
      )
    } finally {
      setIsAddingLink(false)
    }
  }

  const removeLink = (id: string) =>
    setLinks((prev) => applyRankMix(prev.filter((l) => l.id !== id)))

  const handlePublish = () => {
    if (!canPublish) return
    const parsed = parsedResolution
    const resolutionTimestamp = Number.isFinite(parsed)
      ? parsed
      : Date.now() + 7 * 24 * 60 * 60 * 1000
    const id = `wager-new-${Date.now()}`
    const rng = mulberry32(Date.now() & 0xffffffff)
    const buy = Math.max(0, Math.round(seedUsd))
    // Rank 1 gets the largest mix share. Percents always sum to 100.
    const previews: BatchPreviewItem[] = links.map((l, i) => ({
      id: `${id}-vid-${i + 1}`,
      sourceUrl: l.url,
      thumbnailUrl: l.thumbnailUrl,
      volume: Math.max(1, Math.round((buy * mixPercents[i]) / 100))
    }))
    // Create open bets centered around the creator's chosen odds.
    const openBets = buildOpenBets(buy, yesOdds, rng)
    const marketName = buildMarketName({
      trend: trendName,
      multiplierLabel: formatMarketMultiplier(goalTarget, combinedCurrent, goalMultiplier),
      windowLabel: formatMarketWindow(resolutionTimestamp)
    })
    const goalQuestion = isCombined
      ? `Hit ${formatCompactNumber(goalTarget)} combined engagement by ${formatResolutionDate(resolutionTimestamp)}?`
      : `Hit ${formatCompactNumber(goalTarget)} ${metricListLabel} by ${formatResolutionDate(resolutionTimestamp)}?`
    const wager: Wager = {
      id,
      name: marketName,
      question: goalQuestion,
      openBets,
      pool: openBets.reduce((s, b) => s + b.volume, 0),
      promotionThreshold: DEFAULT_PROMOTION_THRESHOLD,
      createdAtTimestamp: Date.now(),
      resolutionTimestamp,
      resolutionDateLabel: formatResolutionDate(resolutionTimestamp),
      timeLeftLabel: formatTimeLeftFromTimestamp(resolutionTimestamp),
      previews,
      friendBuys: [],
      creatorHandle: CURRENT_USER_HANDLE,
      virality: (() => {
        const startScore = Math.max(1, combinedCurrent)
        const goalScore = Math.max(startScore + 1, goalTarget)
        const ratio = goalScore / startScore
        return {
          metrics: selectedMetrics,
          start: startScore,
          goal: goalScore,
          mix: Object.fromEntries(selectedMetrics.map((m) => [m, activeMix[m] ?? 0])),
          byMetric: Object.fromEntries(
            selectedMetrics.map((m) => {
              const metricStart = Math.max(1, currentFor(m) || 1)
              const metricGoal = isCombined
                ? Math.max(metricStart + 1, Math.round(metricStart * ratio))
                : Math.max(metricStart + 1, goalFor(m))
              return [m, { start: metricStart, goal: metricGoal }]
            })
          )
        }
      })()
    }
    if (buy > 0) {
      executeTrade({
        marketId: id,
        marketName,
        side: side === 'yes' ? 'long' : 'short',
        action: 'buy',
        usdAmount: buy,
        price: (side === 'yes' ? yesOdds : noOdds) / 100,
        source: 'wager',
        skipFillSfx: true
      })
    }
    onPublish(wager)
  }

  return (
    <motion.div
      className="create-wager-overlay"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.18 }}
      onClick={onClose}
    >
      <motion.div
        className="discovery-create-view create-wager-modal"
        role="dialog"
        aria-modal="true"
        aria-label="Create a wager"
        initial={{ opacity: 0, y: 14, scale: 0.98 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, y: 10, scale: 0.98 }}
        transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
        onClick={(e) => e.stopPropagation()}
        onFocusCapture={(e) => {
          const el = e.target
          if (!(el instanceof HTMLInputElement) && !(el instanceof HTMLTextAreaElement)) return
          window.setTimeout(() => {
            el.scrollIntoView({ block: 'center', inline: 'nearest' })
          }, 320)
        }}
      >
      <div className="discovery-create-head">
        <button type="button" className="betski-back discovery-back" onClick={onClose} aria-label="Close">
          <ArrowLeft size={22} strokeWidth={2.35} />
        </button>
        <div className="discovery-create-kicker">New wager</div>
      </div>

      <div className="discovery-create-body">
        <div className="discovery-create-col">
          <label className="discovery-field discovery-field--hero">
            <span className="discovery-field-label">Trend / content</span>
            <input
              className="discovery-title-input"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              onBlur={() => {
                const next = extractTrendName(title)
                if (next !== title) setTitle(next)
              }}
              placeholder="Name the content/trend"
              maxLength={80}
              aria-describedby="discovery-generated-name"
            />
          </label>
          <p
            id="discovery-generated-name"
            className={`discovery-market-name${!trendName ? ' is-placeholder' : ''}`}
            aria-live="polite"
          >
            <span className="discovery-market-name-trend">{trendName || 'Your trend'}</span>
            {' going '}
            <span className="discovery-market-name-var">{multiplierLabel}</span>
            {' more viral '}
            <span className="discovery-market-name-var">{windowLabel}</span>
            {' ?'}
          </p>
          <span className="discovery-field-hint">
            Full market name is generated from the virality goal and close time.
          </span>

          <div className="discovery-playlist-well">
            <div className="discovery-playlist-well-head">
              <span className="discovery-field-label">Playlist</span>
              <span className="discovery-field-hint discovery-field-hint--inline">
                Weight sets rank. Drag mix to set weight.
              </span>
            </div>
            <div className="discovery-link-add">
              <input
                ref={pasteRef}
                className="discovery-field-input"
                value={linkInput}
                onChange={(e) => setLinkInput(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addLink() } }}
                placeholder="Paste a TikTok, Reels, or Shorts link…"
              />
              <button
                type="button"
                className="discovery-link-add-btn"
                onClick={addLink}
                disabled={!linkInput.trim() || isAddingLink}
              >
                <Plus size={14} strokeWidth={3} />
                {isAddingLink ? 'Adding…' : 'Add'}
              </button>
            </div>

            <div className="discovery-playlist" role="list">
              {links.map((l, i) => {
                const mix = mixPercents[i] ?? 0
                return (
                  <div
                    key={l.id}
                    className="discovery-playlist-row"
                    role="listitem"
                    aria-label={`Rank ${i + 1}, ${clipLabel(l.url, l.handle)}, ${mix}% mix`}
                    onDragOver={(e) => {
                      e.preventDefault()
                    }}
                    onDrop={(e) => {
                      e.preventDefault()
                      const from = dragFromRef.current
                      if (from != null) moveLink(from, i)
                      dragFromRef.current = null
                    }}
                  >
                    <span
                      className="discovery-playlist-grip"
                      draggable
                      aria-label="Drag to reorder"
                      onDragStart={(e) => {
                        dragFromRef.current = i
                        e.dataTransfer.effectAllowed = 'move'
                        e.dataTransfer.setData('text/plain', l.id)
                      }}
                      onDragEnd={() => {
                        dragFromRef.current = null
                      }}
                    >
                      <GripVertical size={14} strokeWidth={2.4} />
                    </span>
                    <div className="discovery-playlist-move">
                      <button
                        type="button"
                        className="discovery-playlist-move-btn"
                        disabled={links.length < 2}
                        onClick={() => bumpMix(i, 5)}
                        aria-label={`Raise rank of ${clipLabel(l.url, l.handle)}`}
                      >
                        <ChevronUp size={12} strokeWidth={2.8} />
                      </button>
                      <button
                        type="button"
                        className="discovery-playlist-move-btn"
                        disabled={links.length < 2 || mix <= MIN_MIX}
                        onClick={() => bumpMix(i, -5)}
                        aria-label={`Lower rank of ${clipLabel(l.url, l.handle)}`}
                      >
                        <ChevronDown size={12} strokeWidth={2.8} />
                      </button>
                    </div>
                    <span className="discovery-playlist-rank">#{i + 1}</span>
                    <div
                      className={`discovery-link-thumb${l.thumbnailLoading ? ' is-loading' : ''}`}
                    >
                      {l.thumbnailUrl ? (
                        <img src={l.thumbnailUrl} alt="" />
                      ) : null}
                    </div>
                    <div className="discovery-playlist-meta">
                      <span className="discovery-link-platform">{platformLabel(l.platform)}</span>
                      <span className="discovery-link-url">{clipLabel(l.url, l.handle)}</span>
                      <span className="discovery-playlist-stats">
                        <span>
                          <Eye size={11} strokeWidth={2.4} aria-hidden />
                          {l.views != null ? formatCompactNumber(l.views) : '—'}
                        </span>
                        <span>
                          <Heart size={11} strokeWidth={2.4} aria-hidden />
                          {l.likes != null ? formatCompactNumber(l.likes) : '—'}
                        </span>
                        <span>
                          <Share2 size={11} strokeWidth={2.4} aria-hidden />
                          {l.shares != null ? formatCompactNumber(l.shares) : '—'}
                        </span>
                        <span>
                          <MessageCircle size={11} strokeWidth={2.4} aria-hidden />
                          {l.comments != null ? formatCompactNumber(l.comments) : '—'}
                        </span>
                      </span>
                    </div>
                    <div className="discovery-playlist-mix-ctrl">
                      <button
                        type="button"
                        className="discovery-playlist-mix-btn"
                        disabled={links.length < 2 || mix <= MIN_MIX}
                        onClick={() => bumpMix(i, -5)}
                        aria-label={`Decrease mix for ${clipLabel(l.url, l.handle)}`}
                      >
                        −
                      </button>
                      <span className="discovery-playlist-mix">{mix}%</span>
                      <button
                        type="button"
                        className="discovery-playlist-mix-btn"
                        disabled={links.length < 2}
                        onClick={() => bumpMix(i, 5)}
                        aria-label={`Increase mix for ${clipLabel(l.url, l.handle)}`}
                      >
                        +
                      </button>
                    </div>
                    <button
                      type="button"
                      className="discovery-link-remove"
                      onClick={() => removeLink(l.id)}
                      aria-label="Remove this video"
                    >
                      <X size={14} strokeWidth={3} />
                    </button>
                  </div>
                )
              })}
              {links.length === 0 && (
                <button
                  type="button"
                  className="discovery-playlist-empty"
                  onClick={() => pasteRef.current?.focus()}
                >
                  Paste a link to add the first clip.
                </button>
              )}
            </div>

            {links.length > 0 && (
              <div className="discovery-mix">
                <div className="discovery-mix-head">
                  <span>Mix</span>
                  <span className="discovery-mix-vals">{mixPercents.join(' / ')}</span>
                </div>
                <div
                  ref={mixBarRef}
                  className="discovery-mix-bar is-live"
                  role="group"
                  aria-label={`Mix ${mixPercents.join(', ')} percent. Drag dividers to change weight.`}
                  onPointerMove={(e) => {
                    if (mixDragRef.current == null) return
                    setMixFromClientX(e.clientX, mixDragRef.current)
                  }}
                  onPointerUp={endMixDrag}
                  onPointerCancel={endMixDrag}
                >
                  {mixPercents.map((pct, i) => (
                    <span
                      key={links[i]?.id ?? i}
                      className="discovery-mix-seg"
                      style={{ width: `${pct}%` }}
                    />
                  ))}
                  {mixPercents.slice(0, -1).map((_, i) => {
                    const left = mixPercents.slice(0, i + 1).reduce((a, b) => a + b, 0)
                    return (
                      <button
                        key={`mix-div-${links[i]?.id ?? i}`}
                        type="button"
                        className="discovery-mix-handle"
                        style={{ left: `${left}%` }}
                        aria-label={`Adjust mix between clip ${i + 1} and ${i + 2}`}
                        onPointerDown={(e) => {
                          e.preventDefault()
                          mixDragRef.current = i
                          mixBarRef.current?.setPointerCapture(e.pointerId)
                          setMixFromClientX(e.clientX, i)
                        }}
                      />
                    )
                  })}
                </div>
              </div>
            )}
          </div>

        </div>

        <div className="discovery-create-col discovery-create-ticket">
          <span className="discovery-field-label">Ticket</span>

          <div className="discovery-ticket-stake">
            <div className="discovery-create-meta">
            <div className="discovery-field">
              <span className="discovery-field-label">Closes</span>
              <div className="discovery-datetime" ref={closeFieldRef}>
                <button
                  type="button"
                  className={`discovery-datetime-face${closePickerOpen ? ' is-open' : ''}`}
                  aria-haspopup="dialog"
                  aria-expanded={closePickerOpen}
                  aria-label="Resolution time window"
                  onClick={() => {
                    if (closePickerOpen) {
                      setClosePickerOpen(false)
                      return
                    }
                    updateClosePickerPos()
                    setClosePickerOpen(true)
                  }}
                >
                  <span>{closesLabel}</span>
                  <ChevronDown size={16} strokeWidth={2.2} aria-hidden="true" />
                </button>
                {closePickerOpen && closePickerPos && createPortal(
                  <div
                    ref={closePopoverRef}
                    className="discovery-datetime-popover"
                    role="dialog"
                    aria-label="Pick close time"
                    style={{
                      top: closePickerPos.top,
                      left: closePickerPos.left,
                      width: closePickerPos.width
                    }}
                  >
                    <div className="discovery-datetime-windows" role="listbox" aria-label="Close time window">
                      {CLOSE_WINDOWS.map((window) => (
                        <button
                          key={window.id}
                          type="button"
                          role="option"
                          aria-selected={activeCloseWindow === window.id}
                          className={`discovery-datetime-window${activeCloseWindow === window.id ? ' is-active' : ''}`}
                          onClick={() => applyCloseWindow(window.ms)}
                        >
                          {window.label}
                        </button>
                      ))}
                    </div>
                    <div className="discovery-datetime-custom">
                      <label className="discovery-datetime-custom-field">
                        <span>Date</span>
                        <input
                          type="date"
                          value={closeDate}
                          min={minCloseDate}
                          onChange={(e) => setCloseDatePart(e.target.value)}
                        />
                      </label>
                      <label className="discovery-datetime-custom-field">
                        <span>Time</span>
                        <input
                          type="time"
                          value={closeTime}
                          step={60}
                          onChange={(e) => setCloseTimePart(e.target.value)}
                        />
                      </label>
                    </div>
                  </div>,
                  document.body
                )}
              </div>
            </div>
          </div>

          <div className="discovery-create-trade">
            <TradeAmountTicket
              className="discovery-create-amount-ticket"
              amount={buyAmount}
              onAmountChange={setBuyAmount}
              walletBalance={walletBalance}
              head={<div className="trading-form__ticket-label">Amount</div>}
            />
            <section className="trading-form__ticket trading-form__ticket--gain">
              <div className="trading-form__ticket-label">If you win</div>
              <motion.strong
                key={`${potentialProfitLabel}-${potentialMultiplierLabel}-${side}`}
                className={`trading-form__gain-value${potentialProfit >= 0 ? ' is-pos' : ' is-neg'}`}
                initial={{ scale: 0.88, opacity: 0.65 }}
                animate={{ scale: 1, opacity: 1 }}
                transition={{ type: 'spring', stiffness: 520, damping: 22 }}
              >
                +${potentialProfitLabel}
              </motion.strong>
              <span className="trading-form__gain-sub">{potentialMultiplierLabel}× payout</span>
            </section>
          </div>

          <div className="discovery-field">
            <span className="discovery-field-label">Your side</span>
            <div
              ref={oddsTrackRef}
              className={`discovery-odds-split discovery-odds-split--${side}`}
              role="slider"
              aria-valuemin={ODDS_MIN}
              aria-valuemax={ODDS_MAX}
              aria-valuenow={yesOdds}
              aria-valuetext={`${yesOdds} cents YES, ${noOdds} cents NO. Bidding ${side.toUpperCase()}.`}
              aria-label="Opening odds. Drag to set the line, tap YES or NO to pick your side."
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
                  e.preventDefault()
                  setYesOdds((v) => {
                    const next = Math.max(ODDS_MIN, v - 1)
                    if (next !== v) {
                      yesOddsTickRef.current = next
                      playSliderClick()
                    }
                    return next
                  })
                }
                if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
                  e.preventDefault()
                  setYesOdds((v) => {
                    const next = Math.min(ODDS_MAX, v + 1)
                    if (next !== v) {
                      yesOddsTickRef.current = next
                      playSliderClick()
                    }
                    return next
                  })
                }
              }}
            >
              <button
                type="button"
                className={`discovery-odds-split-yes${side === 'yes' ? ' is-selected' : ''}`}
                style={{ width: `${yesVisualPct}%` }}
                aria-pressed={side === 'yes'}
                aria-label={`Bid YES at ${yesOdds} cents`}
                onClick={onOddsSideClick('yes')}
                onPointerDown={(e) => onOddsPointerDown(e, 'yes')}
                onPointerMove={onOddsPointerMove}
                onPointerUp={onOddsPointerEnd}
                onPointerCancel={onOddsPointerEnd}
              >
                <span>YES</span>
                <strong>{yesOdds}¢</strong>
              </button>
              <button
                type="button"
                className={`discovery-odds-split-no${side === 'no' ? ' is-selected' : ''}`}
                style={{ width: `${noVisualPct}%` }}
                aria-pressed={side === 'no'}
                aria-label={`Bid NO at ${noOdds} cents`}
                onClick={onOddsSideClick('no')}
                onPointerDown={(e) => onOddsPointerDown(e, 'no')}
                onPointerMove={onOddsPointerMove}
                onPointerUp={onOddsPointerEnd}
                onPointerCancel={onOddsPointerEnd}
              >
                <span>NO</span>
                <strong>{noOdds}¢</strong>
              </button>
              <span
                className="discovery-odds-split-grip"
                style={{ left: `${yesVisualPct}%` }}
                onPointerDown={(e) => onOddsPointerDown(e, null)}
                onPointerMove={onOddsPointerMove}
                onPointerUp={onOddsPointerEnd}
                onPointerCancel={onOddsPointerEnd}
              />
            </div>
          </div>
          </div>

          <div className="discovery-field discovery-ticket-virality">
            <span className="discovery-field-label">Virality goal</span>
            <div className="discovery-goal">
              <div className="discovery-goal-metrics" role="group" aria-label="Goal metrics">
                <button
                  type="button"
                  className={`discovery-goal-metric discovery-goal-metric--combined${isCombined ? ' active' : ''}`}
                  aria-pressed={isCombined}
                  onClick={() => setGoalMetrics(new Set())}
                >
                  Combined
                </button>
                {VIRALITY_METRICS.map((m) => {
                  const { label, Icon } = METRIC_META[m]
                  const active = goalMetrics.has(m)
                  return (
                    <button
                      key={m}
                      type="button"
                      className={`discovery-goal-metric${active ? ' active' : ''}`}
                      aria-pressed={active}
                      onClick={() => toggleMetric(m)}
                    >
                      <Icon size={13} strokeWidth={2.5} />
                      {label}
                    </button>
                  )
                })}
              </div>
              <div className="discovery-metric-mix">
                <div className="discovery-mix-head">
                  <span>Mix</span>
                  <span className="discovery-mix-vals">{metricMixPercents.join(' / ')}</span>
                </div>
                <div
                  ref={metricMixBarRef}
                  className={`discovery-metric-mix-bar${selectedMetrics.length > 1 ? ' is-live' : ''}`}
                  role="group"
                  aria-label={`Virality mix ${selectedMetrics
                    .map((m) => `${METRIC_META[m].label} ${activeMix[m] ?? 0} percent`)
                    .join(', ')}${selectedMetrics.length > 1 ? '. Drag dividers to change weight.' : ''}`}
                  onPointerMove={(e) => {
                    if (metricMixDragRef.current == null) return
                    setMetricMixFromClientX(e.clientX, metricMixDragRef.current)
                  }}
                  onPointerUp={endMetricMixDrag}
                  onPointerCancel={endMetricMixDrag}
                >
                  {selectedMetrics.map((m) => (
                    <span
                      key={m}
                      className={`discovery-metric-mix-seg discovery-metric-mix-seg--${m}`}
                      style={{ width: `${activeMix[m] ?? 0}%` }}
                    />
                  ))}
                  {selectedMetrics.length > 1
                    ? selectedMetrics.slice(0, -1).map((m, i) => {
                        const left = metricMixPercents.slice(0, i + 1).reduce((a, b) => a + b, 0)
                        return (
                          <button
                            key={`metric-mix-div-${m}`}
                            type="button"
                            className="discovery-mix-handle"
                            style={{ left: `${left}%` }}
                            aria-label={`Adjust mix between ${METRIC_META[m].label} and ${METRIC_META[selectedMetrics[i + 1]].label}`}
                            onPointerDown={(e) => {
                              e.preventDefault()
                              metricMixDragRef.current = i
                              metricMixBarRef.current?.setPointerCapture(e.pointerId)
                              setMetricMixFromClientX(e.clientX, i)
                            }}
                          />
                        )
                      })
                    : null}
                </div>
                <div className="discovery-metric-mix-legend">
                  {selectedMetrics.map((m) => {
                    const { label, Icon } = METRIC_META[m]
                    return (
                      <span key={m} className={`discovery-metric-mix-legend-item discovery-metric-mix-legend-item--${m}`}>
                        <Icon size={11} strokeWidth={2.5} aria-hidden />
                        {label}
                        <em>{activeMix[m] ?? 0}%</em>
                      </span>
                    )
                  })}
                </div>
              </div>
              <div className="discovery-goal-inputs">
                {isCombined ? (
                  <label className="discovery-goal-input-row">
                    <span className="discovery-goal-input-name">Combined</span>
                    <span
                      className="discovery-goal-count discovery-goal-count--current"
                      aria-label="Current combined count from playlist"
                    >
                      {formatCompactNumber(combinedCurrent)}
                    </span>
                    <span className="discovery-goal-arrow" aria-hidden="true">→</span>
                    <input
                      type="text"
                      inputMode="decimal"
                      className="discovery-goal-count discovery-goal-count--target"
                      placeholder={formatCompactNumber(Math.round(combinedCurrent * goalMultiplier))}
                      value={metricGoalDrafts.combined ?? ''}
                      onChange={(e) =>
                        setMetricGoalDrafts((prev) => ({ ...prev, combined: e.target.value }))
                      }
                      aria-label="Combined goal"
                    />
                  </label>
                ) : (
                  selectedMetrics.map((m) => {
                    const { label, Icon } = METRIC_META[m]
                    const current = currentFor(m)
                    return (
                      <label key={m} className="discovery-goal-input-row">
                        <span className="discovery-goal-input-name">
                          <Icon size={12} strokeWidth={2.5} aria-hidden />
                          {label}
                          {selectedMetrics.length > 1 ? (
                            <em className="discovery-metric-mix-inline">{activeMix[m] ?? 0}%</em>
                          ) : null}
                        </span>
                        <span
                          className="discovery-goal-count discovery-goal-count--current"
                          aria-label={`Current ${label.toLowerCase()} from playlist`}
                        >
                          {formatCompactNumber(current)}
                        </span>
                        <span className="discovery-goal-arrow" aria-hidden="true">→</span>
                        <input
                          type="text"
                          inputMode="decimal"
                          className="discovery-goal-count discovery-goal-count--target"
                          placeholder={formatCompactNumber(Math.round(current * goalMultiplier))}
                          value={metricGoalDrafts[m] ?? ''}
                          onChange={(e) =>
                            setMetricGoalDrafts((prev) => ({ ...prev, [m]: e.target.value }))
                          }
                          aria-label={`${label} goal`}
                        />
                      </label>
                    )
                  })
                )}
              </div>
              <div className="discovery-mult-row">
                <span className="discovery-mult-val">×{goalMultiplier}</span>
                <input
                  type="range"
                  min={GOAL_MULT_MIN}
                  max={GOAL_MULT_MAX}
                  step={1}
                  value={goalMultiplier}
                  onChange={(e) => {
                    const next = Number(e.target.value)
                    if (next !== goalMultiplier) playSliderClick()
                    setGoalMultiplier(next)
                    setMetricGoalDrafts({})
                  }}
                  className="discovery-mult-slider"
                  aria-label="Virality multiplier"
                />
                <span className="discovery-mult-range">
                  {GOAL_MULT_MIN}–{GOAL_MULT_MAX}×
                </span>
              </div>
              <div className="discovery-goal-summary">
                <div className="discovery-goal-stat">
                  <span className="discovery-goal-stat-label">Current</span>
                  <span className="discovery-goal-stat-val">{formatCompactNumber(combinedCurrent)}</span>
                </div>
                <span className="discovery-goal-arrow" aria-hidden="true">→</span>
                <div className="discovery-goal-stat">
                  <span className="discovery-goal-stat-label">Goal</span>
                  <span className="discovery-goal-stat-val discovery-goal-stat-val--target">
                    {formatCompactNumber(goalTarget)}
                  </span>
                </div>
              </div>
            </div>
            <span className="discovery-field-hint">
              {links.length === 0
                ? 'Add content links to set a virality goal. Combined score is each metric times its mix, added together; the goal is that score times the multiplier.'
                : `Resolves YES if the weighted score reaches ${formatCompactNumber(goalTarget)} ${isCombined ? 'combined engagement' : metricListLabel} by the close time.`}
            </span>
          </div>
        </div>
      </div>

      <div className="discovery-create-footer">
        <p
          className={`discovery-market-name discovery-market-name--footer${!trendName ? ' is-placeholder' : ''}`}
          aria-hidden="true"
        >
          {generatedName}
        </p>
        <SlideToLock
          tone={side === 'yes' ? 'yes' : 'no'}
          label="Create wager"
          disabled={!canPublish}
          onConfirm={handlePublish}
        />
      </div>
      </motion.div>
    </motion.div>
  )
}
