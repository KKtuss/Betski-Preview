import type { DataPoint } from '../types/chart'
import { mulberry32 } from './random'

export type CoherentHighlightTrade = {
  chart: DataPoint[]
  buyPrice: number
  sellPrice: number
  buyMs: number
  sellMs: number
  entrySizeUsd: number
  exitSizeUsd: number
  pnlUsd: number
  pnlPct: number
  outcome: 'YES' | 'NO'
  /** YES-side cents at entry/exit (pre-flip), for debugging. */
  entryCents: number
  exitCents: number
}

type SimulateOpts = {
  seed: number
  outcome: 'YES' | 'NO'
  /** Prefer a winning swing for podium demos. */
  preferWin?: boolean
  entryNotionalUsd?: number
  /** Minimum |exit-entry| in cents on the traded side. */
  minMoveCents?: number
}

const hashSeed = (value: string) => {
  let h = 2166136261
  for (let i = 0; i < value.length; i++) {
    h ^= value.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return Math.abs(h) >>> 0
}

/**
 * Pick entry/exit as real prints on a YES market tape (like a backend would).
 * NO trades use the same YES path flipped to NO prices (100¢ - yes).
 * No reshape needed — pins sit on the path.
 */
export const simulateCoherentHighlightFromChart = (
  chart: DataPoint[],
  opts: SimulateOpts
): CoherentHighlightTrade | null => {
  if (chart.length < 12) return null

  const rng = mulberry32(opts.seed >>> 0)
  const preferWin = opts.preferWin !== false
  const minMove = opts.minMoveCents ?? 10
  const outcome = opts.outcome

  // Score candidate holds on the YES tape, then map to the traded side.
  type Cand = { buyIdx: number; sellIdx: number; sideDelta: number; range: number }
  const cands: Cand[] = []
  const n = chart.length
  const spans = [
    Math.max(6, Math.floor(n * 0.08)),
    Math.max(8, Math.floor(n * 0.14)),
    Math.max(10, Math.floor(n * 0.22)),
    Math.max(12, Math.floor(n * 0.32))
  ]

  for (const span of spans) {
    if (span >= n - 2) continue
    const step = Math.max(1, Math.floor(span / 4))
    for (let buyIdx = 1; buyIdx + span < n - 1; buyIdx += step) {
      const sellIdx = buyIdx + span
      const yesBuy = chart[buyIdx].value
      const yesSell = chart[sellIdx].value
      // Traded-side delta: YES profits when YES rises; NO when YES falls.
      const sideDelta = outcome === 'YES' ? yesSell - yesBuy : yesBuy - yesSell
      let minV = yesBuy
      let maxV = yesBuy
      for (let i = buyIdx; i <= sellIdx; i++) {
        const v = chart[i].value
        if (v < minV) minV = v
        if (v > maxV) maxV = v
      }
      cands.push({ buyIdx, sellIdx, sideDelta, range: maxV - minV })
    }
  }

  if (cands.length === 0) return null

  const eligible = cands.filter((c) => Math.abs(c.sideDelta) >= minMove)
  const pool = eligible.length > 0 ? eligible : cands

  pool.sort((a, b) => {
    if (preferWin) {
      // Big wins first; among losses, smaller losses.
      const aw = a.sideDelta
      const bw = b.sideDelta
      if (aw !== bw) return bw - aw
    } else {
      if (Math.abs(a.sideDelta) !== Math.abs(b.sideDelta)) {
        return Math.abs(b.sideDelta) - Math.abs(a.sideDelta)
      }
    }
    return b.range - a.range
  })

  // Pick among top few so demos vary by seed.
  const top = pool.slice(0, Math.min(8, pool.length))
  const pick = top[Math.floor(rng() * top.length)] ?? pool[0]

  const yesBuy = chart[pick.buyIdx].value
  const yesSell = chart[pick.sellIdx].value
  const entryCents = outcome === 'YES' ? yesBuy : 100 - yesBuy
  const exitCents = outcome === 'YES' ? yesSell : 100 - yesSell

  const buyPrice = Number((entryCents / 100).toFixed(3))
  const sellPrice = Number((exitCents / 100).toFixed(3))
  const entrySizeUsd = Math.round(opts.entryNotionalUsd ?? 800 + rng() * 2200)
  const shares = entrySizeUsd / Math.max(buyPrice, 0.01)
  const exitSizeUsd = Math.round(shares * sellPrice)
  const pnlUsd = exitSizeUsd - entrySizeUsd
  const pnlPct = buyPrice === 0 ? 0 : ((sellPrice - buyPrice) / buyPrice) * 100

  // Keep the full tape — celebration sparkline windows with inset lead/trail.
  return {
    chart,
    buyPrice,
    sellPrice,
    buyMs: chart[pick.buyIdx].timestamp,
    sellMs: chart[pick.sellIdx].timestamp,
    entrySizeUsd,
    exitSizeUsd,
    pnlUsd,
    pnlPct,
    outcome,
    entryCents,
    exitCents
  }
}

export const coherentHighlightSeed = (pairId: string, marketId?: string) =>
  hashSeed(`${pairId}|${marketId ?? ''}|coherent-v1`)
