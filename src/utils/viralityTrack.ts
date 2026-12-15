import type { ViralityMetricKind, ViralityMetricBounds, ViralityTrack } from '../types/discovery'
import { mulberry32 } from './random'
import { clamp } from './math'

export type ViralitySource = {
  id: string
  name: string
  virality?: ViralityTrack
  createdAtTimestamp?: number
  resolutionTimestamp: number
}

export type ResolvedViralityMetric = ViralityMetricBounds & {
  current: number
}

export type ResolvedVirality = ViralityTrack & {
  current: number
  multiplier: number
  progress: number
  byMetric: Partial<Record<ViralityMetricKind, ResolvedViralityMetric>>
}

const hashId = (value: string) =>
  value.split('').reduce((hash, char) => (hash * 31 + char.charCodeAt(0)) | 0, 0)

export const parseViralityMultiplier = (name: string) => {
  const match = name.match(/(\d+(?:\.\d+)?)\s*x/i)
  const n = match ? Number(match[1]) : NaN
  return Number.isFinite(n) && n > 1 ? n : 3
}

export const VIRALITY_METRIC_KINDS: ViralityMetricKind[] = ['views', 'likes', 'shares', 'comments']

export const VIRALITY_METRIC_LABELS: Record<ViralityMetricKind, string> = {
  views: 'views',
  likes: 'likes',
  shares: 'shares',
  comments: 'comments'
}

/** Percent weights for a combined virality score. Renormalized across selected metrics. */
export const DEFAULT_VIRALITY_MIX: Record<ViralityMetricKind, number> = {
  views: 88,
  likes: 9,
  shares: 2,
  comments: 1
}

export const availableViralityMetrics = (metrics: ViralityMetricKind[]): ViralityMetricKind[] => {
  const unique = VIRALITY_METRIC_KINDS.filter((m) => metrics.includes(m))
  return unique.length > 0 ? unique : [...VIRALITY_METRIC_KINDS]
}

export const formatViralityMetrics = (metrics: ViralityMetricKind[]) => {
  const unique = availableViralityMetrics(metrics)
  if (unique.length === VIRALITY_METRIC_KINDS.length) return 'combined'
  if (unique.length === 1) return VIRALITY_METRIC_LABELS[unique[0]]
  if (unique.length === 2) return `${VIRALITY_METRIC_LABELS[unique[0]]} + ${VIRALITY_METRIC_LABELS[unique[1]]}`
  return unique.map((m) => VIRALITY_METRIC_LABELS[m]).join(' + ')
}

/** 0–1 mix weights that sum to 1 across the selected metrics. */
export const viralityMixWeights = (
  metrics: ViralityMetricKind[],
  mix?: Partial<Record<ViralityMetricKind, number>>
) => {
  const raw = metrics.map((m) => {
    const n = mix?.[m]
    return typeof n === 'number' && n > 0 ? n : DEFAULT_VIRALITY_MIX[m]
  })
  const sum = raw.reduce((a, b) => a + b, 0) || 1
  return Object.fromEntries(metrics.map((m, i) => [m, raw[i] / sum])) as Record<ViralityMetricKind, number>
}

/** Combined score: Σ (base metric × mix weight). */
export const weightedViralityValue = (
  metrics: ViralityMetricKind[],
  mix: Partial<Record<ViralityMetricKind, number>> | undefined,
  valueFor: (metric: ViralityMetricKind) => number
) => {
  const weights = viralityMixWeights(metrics, mix)
  return metrics.reduce((sum, m) => sum + valueFor(m) * (weights[m] ?? 0), 0)
}

export const roundWeightedViralityValue = (
  metrics: ViralityMetricKind[],
  mix: Partial<Record<ViralityMetricKind, number>> | undefined,
  valueFor: (metric: ViralityMetricKind) => number
) => Math.max(0, Math.round(weightedViralityValue(metrics, mix, valueFor)))

const liveCount = (start: number, goal: number, t: number, pace: number) =>
  Math.round(start + (goal - start) * Math.min(0.97, t * pace))

const splitCombined = (
  start: number,
  goal: number,
  metrics: ViralityMetricKind[],
  mix?: Partial<Record<ViralityMetricKind, number>>
): Record<ViralityMetricKind, ViralityMetricBounds> => {
  const weights = viralityMixWeights(metrics, mix)
  const bounds = {} as Record<ViralityMetricKind, ViralityMetricBounds>
  metrics.forEach((m) => {
    const metricStart = Math.max(1, Math.round(start * weights[m]))
    const metricGoal = Math.max(metricStart + 1, Math.round(goal * weights[m]))
    bounds[m] = { start: metricStart, goal: metricGoal }
  })
  return bounds
}

export const seedViralityTrack = (id: string, name: string): ViralityTrack => {
  const rng = mulberry32(Math.abs(hashId(id)) || 1)
  const multiplier = parseViralityMultiplier(name)
  const viewsStart = Math.round((120_000 + rng() * 2_400_000) / 1_000) * 1_000
  const viewsGoal = Math.max(viewsStart + 1_000, Math.round(viewsStart * multiplier))
  const allByMetric: Record<ViralityMetricKind, ViralityMetricBounds> = {
    views: { start: viewsStart, goal: viewsGoal },
    likes: {
      start: Math.max(1, Math.round(viewsStart * (0.055 + rng() * 0.05))),
      goal: Math.max(2, Math.round(viewsGoal * (0.055 + rng() * 0.05)))
    },
    shares: {
      start: Math.max(1, Math.round(viewsStart * (0.012 + rng() * 0.012))),
      goal: Math.max(2, Math.round(viewsGoal * (0.012 + rng() * 0.012)))
    },
    comments: {
      start: Math.max(1, Math.round(viewsStart * (0.004 + rng() * 0.008))),
      goal: Math.max(2, Math.round(viewsGoal * (0.004 + rng() * 0.008)))
    }
  }
  VIRALITY_METRIC_KINDS.forEach((m) => {
    const row = allByMetric[m]
    row.goal = Math.max(row.start + 1, Math.round(row.start * multiplier))
  })

  // Varied contract shapes so discovery rows don't all show every logo.
  const METRIC_PRESETS: ViralityMetricKind[][] = [
    ['views'],
    ['likes'],
    ['views', 'likes'],
    ['views', 'shares'],
    ['likes', 'comments'],
    ['views', 'likes', 'shares'],
    ['views', 'likes', 'comments'],
    ['views', 'likes', 'shares', 'comments'],
    ['shares'],
    ['views', 'comments'],
    ['likes', 'shares'],
    ['views', 'likes', 'shares', 'comments']
  ]
  const metrics = METRIC_PRESETS[Math.abs(hashId(id)) % METRIC_PRESETS.length]
  const byMetric = Object.fromEntries(metrics.map((m) => [m, allByMetric[m]])) as Record<
    ViralityMetricKind,
    ViralityMetricBounds
  >
  const mix = Object.fromEntries(metrics.map((m) => [m, DEFAULT_VIRALITY_MIX[m]])) as Record<
    ViralityMetricKind,
    number
  >
  const start = Math.max(
    1,
    roundWeightedViralityValue(metrics, mix, (m) => byMetric[m].start)
  )
  const goal = Math.max(start + 1, Math.round(start * multiplier))
  return {
    metrics,
    start,
    goal,
    byMetric,
    mix
  }
}

export const resolveViralityTrack = (
  source: ViralitySource,
  now: number = Date.now()
): ResolvedVirality => {
  const base = source.virality ?? seedViralityTrack(source.id, source.name)
  const storedByMetric = Boolean(
    base.byMetric && VIRALITY_METRIC_KINDS.some((kind) => base.byMetric?.[kind])
  )
  // Legacy tracks were views-only with no per-metric breakdown — treat as combined.
  const metrics = storedByMetric
    ? availableViralityMetrics(base.metrics)
    : [...VIRALITY_METRIC_KINDS]
  const created = source.createdAtTimestamp ?? now - 5 * 24 * 60 * 60 * 1000
  const span = Math.max(1, source.resolutionTimestamp - created)
  const t = clamp((now - created) / span, 0, 1)
  const rng = mulberry32(Math.abs(hashId(source.id)) || 1)
  const pace = 0.32 + rng() * 0.5
  const fallback = splitCombined(
    Math.max(1, base.start),
    Math.max(base.start + 1, base.goal),
    metrics,
    base.mix
  )
  const byMetric: Partial<Record<ViralityMetricKind, ResolvedViralityMetric>> = {}
  for (const m of metrics) {
    const bounds = storedByMetric && base.byMetric?.[m] ? base.byMetric[m] : fallback[m]
    const metricStart = Math.max(1, bounds.start)
    const metricGoal = Math.max(metricStart + 1, bounds.goal)
    const metricPace = clamp(pace * (0.86 + ((Math.abs(hashId(`${source.id}:${m}`)) % 28) / 100)), 0.2, 0.95)
    const current = liveCount(metricStart, metricGoal, t, metricPace)
    byMetric[m] = { start: metricStart, goal: metricGoal, current }
  }
  const mix = base.mix
  const start = storedByMetric
    ? Math.max(
        1,
        roundWeightedViralityValue(metrics, mix, (m) => byMetric[m]?.start ?? 0)
      )
    : Math.max(1, base.start)
  const current = storedByMetric
    ? roundWeightedViralityValue(metrics, mix, (m) => byMetric[m]?.current ?? 0)
    : liveCount(start, Math.max(start + 1, base.goal), t, pace)
  const goal = storedByMetric
    ? Math.max(
        start + 1,
        roundWeightedViralityValue(metrics, mix, (m) => byMetric[m]?.goal ?? 0)
      )
    : Math.max(start + 1, base.goal)
  const safeStart = Math.max(1, start)
  const safeGoal = Math.max(safeStart + 1, goal)
  const progress = clamp((current - safeStart) / (safeGoal - safeStart), 0, 1)
  return {
    metrics,
    start: safeStart,
    goal: safeGoal,
    current,
    multiplier: safeGoal / safeStart,
    progress,
    byMetric,
    mix: base.mix
  }
}
