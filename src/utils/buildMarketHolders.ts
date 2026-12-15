import type { HolderFill, MarketHolder } from '../types/holders'
import { PROFILE_SEEDS, isFriendskiHandle } from '../data/profileRegistry'
import { mulberry32 } from '../utils/random'

export const HOLDER_THESES = [
  'Format is spreading outside the original niche — stitches keep inventing new contexts.',
  'Comment velocity still climbing after the first wave. This is distribution, not a spike.',
  'Cross-platform screenshots are doing more work than the original clip now.',
  'Naming moment already happened. References travel farther than the media.',
  'Fresh audiences (sports / finance meme pages) just started picking it up.',
  'Liquidity on this side is thin — entry still looks asymmetric if it holds overnight.'
]

export const formatHoldDuration = (hours: number) => {
  if (hours < 1) return `${Math.max(1, Math.round(hours * 60))}m`
  if (hours < 48) return `${Math.round(hours)}h`
  const days = Math.floor(hours / 24)
  const remH = Math.round(hours % 24)
  return remH > 0 ? `${days}d ${remH}h` : `${days}d`
}

const clampCents = (value: number) => Math.round(Math.min(99, Math.max(1, value)))

const buildSeededFills = (
  rng: () => number,
  idPrefix: string,
  now: number,
  entryTs: number,
  entryCents: number,
  initialSizeUsd: number,
  sideOddsCents: number
): HolderFill[] => {
  const fills: HolderFill[] = [
    {
      id: `${idPrefix}-in`,
      kind: 'entry',
      timestampMs: entryTs,
      cents: entryCents,
      sizeUsd: initialSizeUsd
    }
  ]

  const span = Math.max(60_000, now - entryTs)
  const exitTs = entryTs + span * (0.38 + rng() * 0.48)
  const exitSize = Math.max(18, initialSizeUsd * (0.22 + rng() * 0.45))
  const drift = (sideOddsCents - entryCents) * (0.25 + rng() * 0.7)
  fills.push({
    id: `${idPrefix}-out`,
    kind: 'exit',
    timestampMs: Math.min(now - 20_000, exitTs),
    cents: clampCents(entryCents + drift),
    sizeUsd: exitSize
  })

  if (rng() > 0.82) {
    const span = Math.max(60_000, now - entryTs)
    const addTs = entryTs + span * (0.18 + rng() * 0.28)
    fills.push({
      id: `${idPrefix}-in-2`,
      kind: 'entry',
      timestampMs: addTs,
      cents: clampCents(entryCents + (rng() - 0.5) * 8),
      sizeUsd: Math.max(16, initialSizeUsd * (0.18 + rng() * 0.28))
    })
  }

  return fills.sort((a, b) => a.timestampMs - b.timestampMs)
}

/** Seeded ranked holders for one outcome side. */
export const buildMarketHolders = (
  marketSeed: number,
  side: 'YES' | 'NO',
  sideOddsCents: number,
  count = 10,
  now = Date.now(),
  historyStartMs?: number
): MarketHolder[] => {
  const rng = mulberry32(marketSeed * 17 + (side === 'YES' ? 91 : 53))
  const profiles = [...PROFILE_SEEDS].filter((p) => p.handle !== 'BenBetski')

  for (let i = profiles.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1))
    ;[profiles[i], profiles[j]] = [profiles[j], profiles[i]]
  }

  const spanMs = Math.max(3_600_000, now - (historyStartMs ?? now - 14 * 86_400_000))

  const holders: MarketHolder[] = profiles.slice(0, count).map((p, i) => {
    const rankBoost = (count - i) / count
    const initialSizeUsd = Math.round(80 + rng() * 900 + rankBoost * 4200)
    const entryJitter = (rng() - 0.5) * 16
    const entryCents = clampCents(sideOddsCents + entryJitter - i * 0.4)
    const changePct = (sideOddsCents - entryCents) / Math.max(entryCents, 1) * 100
    const changeUsd = initialSizeUsd * (changePct / 100)
    const holdingsUsd = Math.max(12, initialSizeUsd + changeUsd)
    const ageFrac = 0.08 + rng() * 0.72 + i * 0.012
    const entryTs = now - Math.min(spanMs * 0.92, ageFrac * spanMs)
    const hours = Math.max(0.05, (now - entryTs) / 3_600_000)
    const withThesis = rng() > 0.55
    const id = `${side.toLowerCase()}-${p.handle}-${i}`
    return {
      id,
      handle: p.handle,
      avatar: p.avatar,
      side,
      holdingsUsd,
      holdDurationLabel: formatHoldDuration(hours),
      initialSizeUsd,
      entryCents,
      changePct,
      changeUsd,
      isFriendski: isFriendskiHandle(p.handle),
      thesis: withThesis ? HOLDER_THESES[Math.floor(rng() * HOLDER_THESES.length)] : undefined,
      thesisLikes: withThesis ? Math.floor(4 + rng() * 260) : undefined,
      fills: buildSeededFills(rng, id, now, entryTs, entryCents, initialSizeUsd, sideOddsCents)
    }
  })

  return holders.sort((a, b) => b.holdingsUsd - a.holdingsUsd)
}
