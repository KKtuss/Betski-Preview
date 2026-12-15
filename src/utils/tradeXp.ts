/**
 * Demo XP from a closed trade — placeholder until the live XP ledger lands.
 * Tuned so podium wins read as meaningful gains toward lootbox unlocks.
 */
export const estimateTradeXp = (opts: {
  entrySizeUsd?: number
  pnlUsd: number
  pnlPct?: number
  holdMs?: number
}): number => {
  const notional = Math.max(0, opts.entrySizeUsd ?? 250)
  const base = Math.round(18 + Math.sqrt(notional) * 2.1)
  const absPnl = Math.abs(opts.pnlUsd)
  const pct = Math.abs(opts.pnlPct ?? 0)
  const pnlBonus =
    opts.pnlUsd >= 0
      ? Math.round(Math.min(220, absPnl * 0.045 + pct * 0.4))
      : Math.round(Math.min(36, absPnl * 0.012))
  const holdH = Math.max(0, (opts.holdMs ?? 0) / 3_600_000)
  const holdBonus = Math.round(Math.min(48, holdH * 1.15))
  return Math.max(12, base + pnlBonus + holdBonus)
}

export const formatXpGained = (xp: number) => `+${Math.round(xp).toLocaleString('en-US')}`
