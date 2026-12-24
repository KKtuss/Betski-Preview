const MS_MINUTE = 60_000
const MS_HOUR = 60 * MS_MINUTE
const MS_DAY = 24 * MS_HOUR
const MS_WEEK = 7 * MS_DAY
const MS_MONTH = 30 * MS_DAY
/** Reject a rounded unit when it would drift too far from the real close. */
const MAX_WINDOW_REL_ERROR = 0.2

/** User-facing title: `2x virality` → `2x more viral`. */
export const formatMarketDisplayName = (name: string): string =>
  (typeof name === 'string' ? name : '')
    .replace(/(\d+(?:\.\d+)?)x\s+in\s+virality/gi, '$1x more viral')
    .replace(/(\d+(?:\.\d+)?)x\s+virality/gi, '$1x more viral')

/** Canonical bundle title (also migrates legacy `Nx virality` saved catalogs). */
export const normalizeBundleMarketName = (name: string): string => formatMarketDisplayName(name)

/** Strip a pasted full market title down to the trend / content name. */
export const extractTrendName = (raw: string): string =>
  raw
    .replace(
      /\s*(?:going\s+|having\s+a\s+)?\d+(?:\.\d+)?x(?:\s+in)?(?:\s+regain)?(?:\s+in)?\s+(?:virality|more viral)\b.*$/i,
      ''
    )
    .replace(/\s*\?+\s*$/, '')
    .replace(/\s+/g, ' ')
    .trim()

export const formatMarketMultiplier = (goal: number, start: number, fallback: number): string => {
  const ratio = start > 0 ? goal / start : fallback
  const n = Number.isFinite(ratio) && ratio > 0 ? ratio : fallback
  const rounded = n >= 10 ? Math.round(n) : Math.round(n * 10) / 10
  const shown = Math.max(1, Number.isFinite(rounded) ? rounded : fallback)
  const text = Number.isInteger(shown) ? String(shown) : shown.toFixed(1).replace(/\.0$/, '')
  return `${text}x`
}

const isEndOfWeek = (date: Date) => {
  const day = date.getDay()
  const hour = date.getHours()
  return day === 0 || (day === 6 && hour >= 12) || (day === 5 && hour >= 18)
}

const isEndOfMonth = (date: Date) => {
  const lastDate = new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate()
  return date.getDate() >= lastDate - 1
}

const plural = (n: number, unit: string) => (n === 1 ? `in 1 ${unit}` : `in ${n} ${unit}s`)

const tryUnit = (diff: number, ms: number, unit: string): string | null => {
  const n = Math.max(1, Math.round(diff / ms))
  const err = Math.abs(diff - n * ms) / diff
  return err <= MAX_WINDOW_REL_ERROR ? plural(n, unit) : null
}

/** Duration / EOW / EOM phrase that always matches the actual close time. */
export const formatMarketWindow = (resolutionTimestamp: number, now: number = Date.now()): string => {
  const diff = resolutionTimestamp - now
  if (!Number.isFinite(resolutionTimestamp) || !Number.isFinite(diff)) return 'pick a close time'
  if (diff <= 0) return 'now'

  const end = new Date(resolutionTimestamp)
  const nowDate = new Date(now)
  const endOfCurrentWeek = new Date(nowDate)
  const daysUntilSunday = (7 - endOfCurrentWeek.getDay()) % 7
  endOfCurrentWeek.setDate(endOfCurrentWeek.getDate() + daysUntilSunday)
  endOfCurrentWeek.setHours(23, 59, 59, 999)
  const endOfCurrentMonth = new Date(nowDate.getFullYear(), nowDate.getMonth() + 1, 0, 23, 59, 59, 999)

  if (
    isEndOfWeek(end) &&
    resolutionTimestamp <= endOfCurrentWeek.getTime() &&
    diff >= 12 * MS_HOUR
  ) {
    return 'before EOW'
  }
  if (
    isEndOfMonth(end) &&
    resolutionTimestamp <= endOfCurrentMonth.getTime() &&
    diff >= 2 * MS_DAY
  ) {
    return 'before EOM'
  }

  if (diff < 90 * MS_MINUTE) return plural(Math.max(1, Math.round(diff / MS_MINUTE)), 'minute')
  if (diff < 36 * MS_HOUR) return plural(Math.max(1, Math.round(diff / MS_HOUR)), 'hour')
  return tryUnit(diff, MS_MONTH, 'month') || tryUnit(diff, MS_WEEK, 'week') || plural(Math.max(1, Math.round(diff / MS_DAY)), 'day')
}

export const buildMarketName = ({
  trend,
  multiplierLabel,
  windowLabel,
  metricLabel = 'more viral'
}: {
  trend: string
  multiplierLabel: string
  windowLabel: string
  metricLabel?: string
}): string => {
  const content = extractTrendName(trend) || 'Untitled'
  const metric = metricLabel.trim() || 'more viral'
  const name = `${content} going ${multiplierLabel} ${metric} ${windowLabel}`
  return /[?？]\s*$/.test(name) ? name : `${name} ?`
}
