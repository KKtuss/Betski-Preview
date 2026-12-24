import type { Batch, BatchPreviewItem, FriendBuy, OpenBet, Wager } from '../types/discovery'
import { clamp } from '../utils/math'
import { seedViralityTrack } from '../utils/viralityTrack'
import { buildMarketHistory, getWindowStartValue } from '../utils/marketHistory'
import { mulberry32 } from '../utils/random'
import { buildWagerPromotion, getPromotionBand } from '../utils/wagerPromotion'
import { mergeWagerLedger } from '../utils/wagerFills'
import { localBundleClipUrl, localStemVideoUrl } from './localStemVideos'
import { FRIENDSKI_PROFILES } from './profileRegistry'

export { mulberry32 } from '../utils/random'

/** Default volume at which a wager promotes to a full Market. The creation
 *  form no longer exposes this, so new wagers use a sensible fixed target. */
export const DEFAULT_PROMOTION_THRESHOLD = 5000

/** Pool of friends used to populate "friends bought here" indicators. */
const FRIENDS: { handle: string; avatar: string }[] = FRIENDSKI_PROFILES.map((p) => ({
  handle: p.handle,
  avatar: p.avatar
}))

export const buildFriendBuys = (
  rng: () => number,
  yesBias: number,
  lineOdds?: number[]
): FriendBuy[] => {
  // ~55% of batches surface at least one friend; rarer to have 2-3.
  const roll = rng()
  const count = roll < 0.45 ? 0 : roll < 0.78 ? 1 : roll < 0.93 ? 2 : 3
  if (count === 0) return []

  // Shuffle a copy of FRIENDS deterministically.
  const pool = [...FRIENDS]
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1))
    ;[pool[i], pool[j]] = [pool[j], pool[i]]
  }

  return pool.slice(0, count).map((f) => {
    // Trade sides correlate loosely with the batch's YES odds.
    const side: 'YES' | 'NO' = rng() < clamp(yesBias / 100, 0.2, 0.85) ? 'YES' : 'NO'
    const amountUsd = Math.round(25 + rng() * 750)
    // Price each friend paid is anchored on the current implied price
    // of their side, jittered to reflect that they entered at slightly
    // different moments.
    const baseOdds = side === 'YES' ? yesBias : 100 - yesBias
    const jitter = (rng() - 0.5) * 18
    const oddsAt = lineOdds?.length
      ? lineOdds[Math.floor(rng() * lineOdds.length)]
      : Math.round(clamp(baseOdds + jitter, 1, 99))
    const mins = Math.floor(rng() * 220) + 2
    const ago = mins < 60 ? `${mins}m ago` : `${Math.floor(mins / 60)}h ago`
    return { ...f, side, amountUsd, oddsAt, ago }
  })
}

export const formatResolutionDate = (timestamp: number) => {
  const date = new Date(timestamp)
  const day = date.toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: '2-digit'
  })
  const time = date.toLocaleTimeString(undefined, {
    hour: 'numeric',
    minute: '2-digit'
  })
  return `${day}, ${time}`
}

const buildChart = (seed: number, now: number, resolutionTimestamp: number) =>
  buildMarketHistory({ seed, now, resolutionTimestamp })

export const getRandomPhoneThumbnailUrl = (index: number) => {
  return `https://picsum.photos/360/640?random=${1000 + index}`
}

const SEEDED_MARKETS: {
  name: string
  hoursUntilResolution: number
  resolutionTimestamp?: number
  links: string[]
  /** When set, `1.mp4`, `2.mp4`, … in Stems/Videos/<folder> play in link order. */
  clipsFolder?: string
  /** When set, virality goal and metric mix are seeded from this instead of the batch id. */
  viralitySeed?: string
}[] = [
  {
    name: 'Triple T going 10x more viral before EOM ?',
    hoursUntilResolution: 14 * 24,
    links: [
      'https://www.tiktok.com/@loofy_e/video/7642847747623685407?q=TRIPLE%20T&t=1781573353873',
      'https://www.tiktok.com/@supremeralph23/video/7649442298119474446?q=TRIPLE%20T&t=1781573353873',
      'https://www.tiktok.com/@fabianmosele/video/7651007310243908877?q=TRIPLE%20T&t=1781573353873',
      'https://www.tiktok.com/@zyrix.aep/video/7623076562589453581?q=TRIPLE%20T&t=1781573353873',
      'https://www.tiktok.com/@noxaasht/video/7644457251595406613?q=TRIPLE%20T&t=1781573353873'
    ]
  },
  {
    name: 'Dah Bih Gahh going 2x in virality in 3 days ?',
    hoursUntilResolution: 3,
    links: [
      'https://www.tiktok.com/@overtime/video/7648273286291393805?q=Dat%20Bih%20Gah&t=1781573587281',
      'https://www.tiktok.com/@santacruzmedicinals/video/7650610293256604959?q=Dah%20Bih%20Gah&t=1781573406314',
      'https://www.tiktok.com/@staxburgerco/video/7649317710169410836?q=Dah%20Bih%20Gah&t=1781573406314',
      'https://www.tiktok.com/@jasontheween/video/7647299186693508382?q=Dah%20Bih%20Gah&t=1781573406314',
      'https://www.tiktok.com/@greenscreens4memes/video/7646413082302057749?q=Dat%20Bih%20Gah&t=1781573587281'
    ]
  },
  {
    name: 'Fiona the hippo going 5x more viral in 2 months ?',
    hoursUntilResolution: 60 * 24,
    links: [
      'https://www.tiktok.com/@norx815/video/7709993886445341965',
      'https://www.tiktok.com/@bbcnews/video/7710025676815977750',
      'https://www.tiktok.com/@mndiaye_97/video/7710283423444651278',
      'https://www.tiktok.com/@mndiaye_97/video/7710283423444651278',
      'https://www.tiktok.com/@xorachelcorinne/video/7710025298355522846'
    ]
  },
  {
    name: 'Huang EDITS going 2x more viral before EOW ?',
    hoursUntilResolution: 5 * 24,
    links: [
      'https://www.tiktok.com/@edits/video/7707653054258105606',
      'https://www.tiktok.com/@symmaxxer/video/7706990837858880781',
      'https://www.tiktok.com/@edits/video/7711383802752404744',
      'https://www.tiktok.com/@edits/video/7707941875851775240',
      'https://www.tiktok.com/@anuk_36/video/7711428497234873633'
    ]
  },
  {
    name: 'Drooling cat going 2x more viral before EOM ?',
    hoursUntilResolution: 14 * 24,
    links: [
      'https://www.tiktok.com/@droolingcatsol/video/7651156114339384589?q=drooling%20cat&t=1781574080921',
      'https://www.tiktok.com/@martin_raventiktok/video/7649633058563394849?q=drooling%20cat&t=1781574080921',
      'https://www.tiktok.com/@bako0ooo/video/7650698235962592525?q=drooling%20cat&t=1781574080921',
      'https://www.tiktok.com/@benjaminscabin/video/7649752728926768404?q=drooling%20cat&t=1781574080921',
      'https://www.tiktok.com/@maqaroon/video/7651669765236296982?q=drooling%20cat&t=1781574080921'
    ]
  },
  {
    name: 'Pord going 2x more viral before EOW ?',
    hoursUntilResolution: 5 * 24,
    clipsFolder: 'Pord',
    viralitySeed: 'pord',
    links: [
      'https://www.instagram.com/reel/DgyAUNMBi-e/',
      'https://www.instagram.com/reel/DgxgC_xhme2/',
      'https://www.tiktok.com/@bestiee.k/video/7716032316056997143',
      'https://www.instagram.com/reel/Dgqjy93RhFr/',
      'https://www.tiktok.com/@scatmuncher95/video/7716193597955132694'
    ]
  },
  {
    name: 'Learning Chinese going 3x more viral before EOW ?',
    hoursUntilResolution: 5 * 24,
    clipsFolder: 'Learning Chinese',
    viralitySeed: 'learning-chinese',
    links: [
      'https://www.tiktok.com/@xixi_learnschinese/video/7720285460039306509',
      'https://www.tiktok.com/@chinese.speed/video/7716740031494229269',
      'https://www.instagram.com/reel/DNyLPpBYlh9/',
      'https://www.instagram.com/reel/Dev_NsbP_1a/',
      'https://www.instagram.com/reel/DcpE4-upuBT/'
    ]
  },
  {
    name: 'Clavicular going 3x more viral in 48 hours ?',
    hoursUntilResolution: 48,
    clipsFolder: 'Clav latest IG content',
    viralitySeed: 'clavicular',
    links: [
      'https://www.instagram.com/reel/DhGv2gHInHW/',
      'https://www.instagram.com/reel/DhFwJOaxe43/',
      'https://www.instagram.com/reel/DhEzc7PR_wD/',
      'https://www.instagram.com/reel/DRg1lJvjgZK/',
      'https://www.instagram.com/reel/DhBZFmQTD6e/'
    ]
  },
  {
    name: 'Please Sir a Hamburger going 2x more viral before EOW ?',
    hoursUntilResolution: 5 * 24,
    viralitySeed: 'please-sir-a-hamburger',
    links: [
      'https://www.tiktok.com/@drop.vfx/video/7718830412507712807',
      'https://www.tiktok.com/@favelle238/video/7719243985448881415',
      'https://www.tiktok.com/@airdays/video/7717768049159589134',
      'https://www.tiktok.com/@duolingo/video/7719551936734694670',
      'https://www.tiktok.com/@mistermainer/video/7719613629733063967'
    ]
  },
  {
    name: 'Crane Climbing going 4x more viral before EOW ?',
    hoursUntilResolution: 5 * 24,
    viralitySeed: 'crane-climbing',
    links: [
      'https://www.instagram.com/reel/DaYHuCoq6qB/',
      'https://www.instagram.com/reel/Dgddn4WBjQh/',
      'https://www.instagram.com/reel/DdWtg30omHr/',
      'https://www.instagram.com/reel/DXUatdjDOB4/',
      'https://www.instagram.com/reel/Da0qxunqryZ/'
    ]
  },
  {
    name: '3dDamien going 3x more viral before EOW ?',
    hoursUntilResolution: 5 * 24,
    viralitySeed: '3ddamien',
    links: [
      'https://www.tiktok.com/@3dmultiverse.off/video/7720396938897640737',
      'https://www.tiktok.com/@3dmultiverse.off/video/7721335196599045415',
      'https://www.tiktok.com/@3dmultiverse.off/video/7721167365156670759',
      'https://www.tiktok.com/@3dmultiverse.off/video/7720735876535291169',
      'https://www.tiktok.com/@3dmultiverse.off/video/7720062568164822311'
    ]
  },
]

export const buildBatches = (): Batch[] => {
  const now = Date.now()
  let globalPreviewIndex = 0

  return SEEDED_MARKETS.map((market, index) => {
    const rng = mulberry32(90000 + index * 777)
    const resolutionTimestamp = market.resolutionTimestamp ?? now + market.hoursUntilResolution * 60 * 60 * 1000
    const hours = Math.max(1, Math.round((resolutionTimestamp - now) / (60 * 60 * 1000)))
    const previews: BatchPreviewItem[] = market.links.map((sourceUrl, i) => {
      globalPreviewIndex += 1
      const volume = Math.round(40 + rng() * 3_200)
      return {
        id: `batch-${index + 1}-vid-${i + 1}`,
        thumbnailUrl: getRandomPhoneThumbnailUrl(globalPreviewIndex),
        sourceUrl,
        videoUrl: (market.clipsFolder ? localBundleClipUrl(market.clipsFolder, i + 1) : undefined) ?? localStemVideoUrl(sourceUrl),
        volume
      }
    })
    const volume = previews.reduce((sum, v) => sum + v.volume, 0)
    const volume24h = Math.round(volume * (0.35 + rng() * 0.8))
    // More realistic holder counts for a growing app
    const holders = Math.round(120 + rng() * 4_800)
    const top10WinRate = Math.round(48 + rng() * 30)
    // Avg hold duration (minutes): faster for short-expiry batches, slower for long-expiry.
    const avgHoldMinutes = Math.round(
      clamp(18 + rng() * 210 + hours * (rng() * 1.4 + 0.35), 12, 900)
    )

    const chart = buildChart(index + 1, now, resolutionTimestamp)
    const startVal = getWindowStartValue(chart, now, 24 * 60 * 60 * 1000)
    const endVal = chart[chart.length - 1].value
    // Use the actual chart end value for the displayed odds to ensure sync
    const yes = Math.round(endVal)
    const no = 100 - yes
    const priceChange = endVal - startVal

    const friendBuys = buildFriendBuys(rng, yes)
    const createdAtTimestamp = chart[0]?.timestamp ?? now - Math.round(hours * 0.45) * 60 * 60 * 1000
    const id = `batch-${index + 1}`

    return {
      id,
      name: market.name,
      yesOdds: yes,
      noOdds: no,
      resolutionTimestamp,
      resolutionDateLabel: formatResolutionDate(resolutionTimestamp),
      timeLeftLabel: hours >= 48 ? `${Math.round(hours / 24)}d` : `${hours}h`,
      volume,
      volume24h,
      holders,
      top10WinRate,
      avgHoldMinutes,
      chart,
      previews,
      priceChange,
      friendBuys,
      createdAtTimestamp,
      virality: seedViralityTrack(market.viralitySeed ?? id, market.name)
    }
  })
}

export const formatTimeLeftFromTimestamp = (resolutionTimestamp: number, now: number = Date.now()) => {
  const diffMs = resolutionTimestamp - now
  if (diffMs <= 0) return '0h'
  const hours = diffMs / (60 * 60 * 1000)
  if (hours > 48) return `${Math.round(hours / 24)}d`
  if (hours >= 1) return `${Math.round(hours)}h`
  const mins = Math.max(1, Math.round(diffMs / (60 * 1000)))
  return `${mins}m`
}

const WAGER_CREATOR_HANDLES = [
  'BenBetski', 'moggorrr', 'Anonski', 'MarkDiTob', 'DeskWhale', 'ClipQueen',
  'CryptoKiwi', 'NovaTape', 'ViralVince'
]

const WAGER_SPECS: {
  name: string
  hoursUntilResolution?: number
  resolutionTimestamp?: number
  links?: string[]
  /** When set, `1.mp4`, `2.mp4`, … in Stems/Videos/<folder> play in link order. */
  clipsFolder?: string
}[] = [
  {
    name: 'Doomsday going 3x more viral before EOW ?',
    hoursUntilResolution: 5 * 24,
    links: [
      'https://www.instagram.com/reel/DhC8M56R1HG/',
      'https://www.instagram.com/reel/DhLOlYzipeR/',
      'https://www.tiktok.com/@oliverr5hit/video/7720124513907756301',
      'https://www.tiktok.com/@specia1izt/video/7719894332181859606',
      'https://www.tiktok.com/@alphabetonthemanhole/video/7720609699959213325'
    ]
  },
  {
    name: 'Robrun going 3x more viral before EOW ?',
    hoursUntilResolution: 5 * 24,
    clipsFolder: 'robrun',
    links: [
      'https://www.tiktok.com/@mawjb/video/7716710516734889246',
      'https://www.tiktok.com/@snoopyposts1/video/7716899421845376259',
      'https://www.tiktok.com/@angeloniquanlive/video/7709037283915140366',
      'https://www.instagram.com/reel/DfxfQAQBJkC/',
      'https://www.instagram.com/reel/DflODzWtkoT/'
    ]
  },
  {
    name: 'French protests going 3x more viral in 36 hours ?',
    hoursUntilResolution: 36,
    links: [
      'https://www.tiktok.com/@casawi.magazine/video/7697918112196300065',
      'https://www.tiktok.com/@kulturlesite/video/7697632111397784865',
      'https://www.tiktok.com/@li4_jg/video/7695018723542912289',
      'https://www.tiktok.com/@acerbic243/video/7699232950272970005',
      'https://www.tiktok.com/@taky0ti/video/7698099128559078678?q=french%20protest&t=1794846115677'
    ]
  },
  {
    name: 'One more lawn going 4x more viral before EOW ?',
    hoursUntilResolution: 5 * 24,
    clipsFolder: 'One More Lawn',
    links: [
      'https://www.tiktok.com/@kidshadoe/video/7721139569084665119',
      'https://www.tiktok.com/@onemorelawngame/video/7714960872224853268',
      'https://www.tiktok.com/@itsjmarr/video/7718717402107628830',
      'https://www.instagram.com/reel/Dfx8UAzgqto/',
      'https://www.instagram.com/reel/Dg51975ySOe/'
    ]
  },
  {
    name: 'Ruff House going 2x more viral before EOW ?',
    hoursUntilResolution: 5 * 24,
    links: [
      'https://www.tiktok.com/@omarcameup/video/7711095789887458574',
      'https://www.tiktok.com/@omarcameup/video/7720018999886564622',
      'https://www.tiktok.com/@omarcameup/video/7706222099999870222',
      'https://www.tiktok.com/@omarcameup/video/7705165589051870477',
      'https://www.tiktok.com/@omarcameup/video/7712980933812538638'
    ]
  }
]

/** Generate a set of open bets scattered across the 1-99 range,
 *  clustered around a consensus center with natural volume falloff. */
export const buildOpenBets = (totalPool: number, consensus: number, rng: () => number): OpenBet[] => {
  if (totalPool <= 0) return []
  // Generate 7-15 open bets, concentrated near consensus
  const count = Math.max(7, Math.round(7 + rng() * 8))
  const bets: OpenBet[] = []
  const weights: number[] = []

  for (let i = 0; i < count; i++) {
    // Spread bets from tight to wide around the consensus
    const t = count === 1 ? 0 : (i / (count - 1)) * 2 - 1 // -1 to 1
    const spread = t * (25 + rng() * 30) // ±25-55 from center
    const jitter = (rng() - 0.5) * 8
    const yesOdds = Math.round(clamp(consensus + spread + jitter, 3, 97))
    // Skip if duplicate
    if (bets.some(b => b.yesOdds === yesOdds)) continue
    const dist = Math.abs(yesOdds - consensus)
    const w = Math.exp(-(dist * dist) / 200) * (0.3 + rng() * 0.9)
    weights.push(w)
    bets.push({ yesOdds, volume: 0 })
  }

  // Distribute volume
  const wSum = weights.reduce((a, b) => a + b, 0) || 1
  let remaining = totalPool
  for (let i = 0; i < bets.length; i++) {
    const alloc = i === bets.length - 1
      ? remaining
      : Math.round((weights[i] / wSum) * totalPool)
    bets[i].volume = Math.max(10, alloc)
    remaining -= bets[i].volume
  }

  bets.sort((a, b) => a.yesOdds - b.yesOdds)
  return bets.filter(b => b.volume > 0)
}

export const buildWagers = (): Wager[] => {
  const now = Date.now()
  return WAGER_SPECS.map((spec, index) => {
    const rng = mulberry32(50000 + index * 613)
    const hours = spec.hoursUntilResolution ?? Math.round(6 + rng() * 240)
    const resolutionTimestamp = spec.resolutionTimestamp ?? now + hours * 60 * 60 * 1000
    const createdHoursAgo = Math.round(rng() * 120)
    const createdAtTimestamp = now - createdHoursAgo * 60 * 60 * 1000

    const promotionThreshold = Math.round((7500 + rng() * 12500) / 500) * 500
    const fillRatio = clamp(0.25 + rng() * 0.65, 0.2, 0.9)
    const pool = Math.round(promotionThreshold * fillRatio)

    // Pick a consensus center for this wager (where most bets cluster)
    const consensus = Math.round(clamp(20 + rng() * 60, 15, 85))
    const openBets = buildOpenBets(pool, consensus, rng)
    // Use volume-weighted consensus for friend-buy bias
    const consensusYes = consensusYesFromBets(openBets)

    const previewCount = spec.links?.length ?? 3
    const previews: BatchPreviewItem[] = Array.from({ length: previewCount }, (_, i) => ({
      id: `wager-${index + 1}-vid-${i + 1}`,
      thumbnailUrl: getRandomPhoneThumbnailUrl(5000 + index * 11 + i),
      sourceUrl: spec.links?.[i],
      videoUrl:
        (spec.clipsFolder ? localBundleClipUrl(spec.clipsFolder, i + 1) : undefined) ??
        localStemVideoUrl(spec.links?.[i]),
      volume: Math.round(20 + rng() * 600)
    }))

    const friendBuys = buildFriendBuys(rng, consensusYes, openBets.map((b) => b.yesOdds))
    const creatorHandle = WAGER_CREATOR_HANDLES[index % WAGER_CREATOR_HANDLES.length]
    const id = `wager-${index + 1}`

    return {
      id,
      name: spec.name,
      question: spec.name,
      openBets,
      pool: openBets.reduce((s, b) => s + b.volume, 0),
      promotionThreshold,
      createdAtTimestamp,
      resolutionTimestamp,
      resolutionDateLabel: formatResolutionDate(resolutionTimestamp),
      timeLeftLabel: formatTimeLeftFromTimestamp(resolutionTimestamp, now),
      previews,
      friendBuys,
      creatorHandle,
      virality: seedViralityTrack(id, spec.name)
    }
  })
}

/** Volume-weighted average YES odds across all open bets. */
export const consensusYesFromBets = (bets: OpenBet[]): number => {
  const total = bets.reduce((s, b) => s + b.volume, 0)
  if (total <= 0) return 50
  return bets.reduce((s, b) => s + b.yesOdds * b.volume, 0) / total
}

export const promoteWagerToBatch = (wager: Wager, rng: () => number): Batch => {
  // The market opens on the heaviest line of the band that bonded it, not on
  // the book-wide average — that is the only price the crowd actually agreed on.
  const band = getPromotionBand(wager.openBets)
  const openOdds = clamp(band.peakOdds, 2, 98)
  const now = Date.now()
  // Newborn market: one print at the open. Fake history made the chart look
  // like it had already been trading before the bond.
  const series = [{ timestamp: now, value: openOdds }]
  const yes = Math.round(openOdds)
  const no = 100 - yes
  const volume = wager.pool
  const volume24h = Math.round(band.volume)
  const holders = Math.round(40 + rng() * 320)
  const top10WinRate = Math.round(50 + rng() * 28)
  const avgHoldMinutes = Math.round(25 + rng() * 240)

  return {
    // Same id as the wager it grew out of, so positions, trades, notifications
    // and the market the user is watching all keep resolving across the swap.
    id: wager.id,
    name: wager.name,
    yesOdds: yes,
    noOdds: no,
    resolutionTimestamp: wager.resolutionTimestamp,
    resolutionDateLabel: wager.resolutionDateLabel,
    timeLeftLabel: formatTimeLeftFromTimestamp(wager.resolutionTimestamp),
    volume,
    volume24h,
    holders,
    top10WinRate,
    avgHoldMinutes,
    chart: series,
    previews: wager.previews,
    priceChange: 0,
    friendBuys: wager.friendBuys,
    virality: wager.virality ?? seedViralityTrack(wager.id, wager.name),
    createdAtTimestamp: now,
    promotedFrom: buildWagerPromotion(wager, band, mergeWagerLedger(wager, wager.fills))
  }
}
