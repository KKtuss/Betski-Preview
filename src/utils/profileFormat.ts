export const formatUsd = (value: number) => {
  const abs = Math.abs(value)
  if (abs >= 1_000_000) return `${value < 0 ? '-' : ''}$${(abs / 1_000_000).toFixed(2)}M`
  if (abs >= 1_000) return `${value < 0 ? '-' : ''}$${(abs / 1_000).toFixed(1)}K`
  return `${value < 0 ? '-' : ''}$${abs.toFixed(0)}`
}

/** Contract price stored as 0–1, shown in cents like Positions (14¢). */
export const formatCents = (price01: number) => `${Math.round(price01 * 100)}¢`

/** Activity timestamps are HH:MM:SS — trim seconds for ticket density. */
export const formatClockHm = (timestamp: string) =>
  timestamp.length >= 5 ? timestamp.slice(0, 5) : timestamp

export const formatUsdSigned = (value: number) => {
  const abs = Math.abs(value)
  const base = abs >= 1_000_000
    ? `$${(abs / 1_000_000).toFixed(2)}M`
    : abs >= 1_000
      ? `$${(abs / 1_000).toFixed(1)}K`
      : `$${abs.toFixed(0)}`
  return `${value >= 0 ? '+' : '-'}${base}`
}

/** Compact hold duration — single unit only (m / h / d). */
export const formatHoldDuration = (ms: number) => {
  const totalMin = Math.max(0, Math.round(ms / 60_000))
  if (totalMin < 1) return '<1m'
  if (totalMin < 60) return `${totalMin}m`
  const totalHours = Math.round(ms / 3_600_000)
  if (totalHours < 24) return `${Math.max(1, totalHours)}h`
  const totalDays = Math.round(ms / 86_400_000)
  return `${Math.max(1, totalDays)}d`
}
