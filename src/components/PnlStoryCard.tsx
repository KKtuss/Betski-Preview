import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { buildSparklineFromValues, TRADE_PIN_LAYOUT } from '../charts/data/transformChartData'
import { getMarketById } from '../data/marketCatalog'
import type { ShareTradePayload } from '../types/layoutShare'
import { estimateTradeXp, formatXpGained } from '../utils/tradeXp'
import { formatHoldDuration, formatUsd, formatUsdSigned } from '../utils/profileFormat'
import { buildCelebrationTradeSparkline } from '../utils/profileChart'
import { onProfileMarketThumbError } from '../utils/profileThumbnails'
import { extractUpstreamThumbnailUrl, getDisplayThumbnailUrl } from '../utils/thumbnailProxy'
import { onAvatarError } from '../utils/avatarUrl'
import './profile/PnlCelebrationOverlay.css'
import './PnlStoryCard.css'

const STAGE_W = 360
const CHART_W = 300
const CHART_H = 140
const CHART_PAD_TOP = 20
const CHART_PAD_BOTTOM = 56
const DECK_COUNT = 5
const DECK_STEP_X = 8
const DECK_STEP_Y = -8
const USD_LINE = 78
const PCT_LINE = 34

type PnlStoryCardProps = {
  trade: ShareTradePayload
  traderHandle: string
  traderAvatar: string
  onOpen?: () => void
}

const formatOdds = (price: number) => `${(price * 100).toFixed(1)}¢`

const formatUsdAbs = (value: number) => {
  const abs = Math.abs(value)
  if (abs >= 1_000_000) return `$${(abs / 1_000_000).toFixed(2)}M`
  if (abs >= 1_000) return `$${(abs / 1_000).toFixed(1)}K`
  return `$${abs.toFixed(0)}`
}

const formatPnlPctAbs = (pnlPct: number) => `${Math.abs(pnlPct).toFixed(1)}%`

const hashSeed = (value: string) => {
  let hash = 0
  for (let i = 0; i < value.length; i++) hash = (hash * 31 + value.charCodeAt(i)) | 0
  return Math.abs(hash) || 1
}

/** Older shares stored cents. The highlight card speaks 0–1. */
const toProb = (price: number) => (price > 1.5 ? price / 100 : price)

const toCentChart = (chart: ShareTradePayload['chart']) => {
  if (chart.length === 0) return chart
  const max = Math.max(...chart.map((point) => point.value))
  if (max <= 1.5) return chart.map((point) => ({ ...point, value: point.value * 100 }))
  return chart
}

const isPageLink = (url: string) => {
  if (url.startsWith('/api/') || url.startsWith('blob:')) return false
  return /(?:^|\/\/)(?:[\w-]+\.)?(?:tiktok\.com|instagram\.com|youtube\.com|youtu\.be)\//i.test(url)
}

/** Older shares stored the whole tape and not the fill times. Pick the swing that matches entry and exit. */
export const inferHoldWindow = (
  points: { value: number; timestamp: number }[],
  entryCents: number,
  exitCents: number
) => {
  if (points.length < 8) return null
  const step = Math.max(1, Math.floor(points.length / 280))
  let best: { buy: number; sell: number; score: number } | null = null
  for (let i = 0; i < points.length; i += step) {
    const entryMiss = Math.abs(points[i].value - entryCents)
    if (entryMiss > 3.5) continue
    for (let j = i + step; j < points.length; j += step) {
      const span = points[j].timestamp - points[i].timestamp
      if (span < 20 * 60 * 1000 || span > 21 * 24 * 60 * 60 * 1000) continue
      const exitMiss = Math.abs(points[j].value - exitCents)
      if (exitMiss > 3.5) continue
      const score = entryMiss + exitMiss
      if (!best || score < best.score) best = { buy: i, sell: j, score }
    }
  }
  if (!best) return null
  return { buyMs: points[best.buy].timestamp, sellMs: points[best.sell].timestamp }
}

const charWidthMod = (char: string) => {
  if (char === '.') return ' is-dot'
  if (!/\d/.test(char)) return ' is-affix'
  return ''
}

const SettledGlyphs = ({
  chars,
  tone,
  lineH
}: {
  chars: string
  tone: 'usd' | 'pct'
  lineH: number
}) => (
  <>
    {Array.from(chars).map((ch, i) => {
      const widthMod = charWidthMod(ch)
      if (!/\d/.test(ch)) {
        return (
          <span
            key={`${tone}-${i}`}
            className={`pnl-celeb-pnl-char pnl-celeb-pnl-char--${tone}${widthMod}`}
            style={{ height: lineH, lineHeight: `${lineH}px` }}
          >
            {ch}
          </span>
        )
      }
      return (
        <div
          key={`${tone}-${i}`}
          className={`pnl-celeb-pnl-digit-reel pnl-celeb-pnl-digit-reel--${tone} is-settled`}
          style={{ height: lineH }}
        >
          <div className={`pnl-celeb-pnl-digit pnl-celeb-pnl-digit--${tone}`} style={{ height: lineH }}>
            {ch}
          </div>
        </div>
      )
    })}
  </>
)

const PnlStoryCard = ({ trade, traderHandle, traderAvatar, onOpen }: PnlStoryCardProps) => {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '')
  const shellRef = useRef<HTMLDivElement>(null)
  const [scale, setScale] = useState(1)
  const [videoSrc, setVideoSrc] = useState<string | undefined>()

  const entry = toProb(trade.entry)
  const exit = toProb(trade.exit)
  const isWin = trade.pnlUsd >= 0
  const side = trade.side
  const chart = useMemo(() => toCentChart(trade.chart ?? []), [trade.chart])

  const covers = useMemo(() => {
    const previews = trade.marketId ? getMarketById(trade.marketId)?.previews ?? [] : []
    const stored = [trade.thumbnailSrc, ...(trade.thumbnailUrls ?? [])].filter(
      (url): url is string => Boolean(url)
    )
    const fromCatalog = previews.map((preview) => preview.thumbnailUrl).filter(Boolean)
    const raw = stored.length > 0 ? stored : fromCatalog
    const seen = new Set<string>()
    const unique: string[] = []
    for (const url of raw) {
      const key = extractUpstreamThumbnailUrl(url)
      if (!key || seen.has(key)) continue
      seen.add(key)
      unique.push(url)
    }
    if (unique.length === 0) return []
    return Array.from({ length: DECK_COUNT }, (_, i) => {
      const src = unique[i % unique.length]
      return { raw: src, poster: getDisplayThumbnailUrl(src) }
    }).filter((clip) => clip.poster)
  }, [trade.thumbnailSrc, trade.thumbnailUrls, trade.marketId])

  const frontRaw = covers[covers.length - 1]?.raw
  const matchedPreview = useMemo(() => {
    const previews = trade.marketId ? getMarketById(trade.marketId)?.previews ?? [] : []
    if (previews.length === 0) return undefined
    const frontKey = frontRaw ? extractUpstreamThumbnailUrl(frontRaw) : ''
    const matched = previews.find(
      (preview) => extractUpstreamThumbnailUrl(preview.thumbnailUrl) === frontKey
    )
    if (matched) return matched
    if (trade.previewSourceUrl || trade.videoUrl) return undefined
    return previews[0]
  }, [trade.marketId, trade.thumbnailSrc, trade.thumbnailUrls, frontRaw])
  const sourceUrl = trade.previewSourceUrl || matchedPreview?.sourceUrl
  const directVideo =
    trade.videoUrl && !isPageLink(trade.videoUrl)
      ? trade.videoUrl
      : matchedPreview?.videoUrl && !isPageLink(matchedPreview.videoUrl)
        ? matchedPreview.videoUrl
        : undefined

  useEffect(() => {
    if (directVideo) {
      setVideoSrc(directVideo)
      return
    }
    if (!sourceUrl) {
      setVideoSrc(undefined)
      return
    }
    let cancelled = false
    void fetch(`/api/link-preview?url=${encodeURIComponent(sourceUrl)}`)
      .then(async (res) => {
        if (!res.ok) return null
        const data = (await res.json()) as { videoUrl?: string | null }
        return data.videoUrl || null
      })
      .then((url) => {
        if (!cancelled && url) setVideoSrc(url)
      })
      .catch(() => {
        // Cover image stays up when the clip cannot be resolved.
      })
    return () => {
      cancelled = true
    }
  }, [directVideo, sourceUrl])

  const inferredHold = useMemo(() => {
    if (trade.buyMs != null && trade.sellMs != null) return null
    return inferHoldWindow(chart, entry * 100, exit * 100)
  }, [trade.buyMs, trade.sellMs, chart, entry, exit])
  const holdStart = trade.buyMs ?? inferredHold?.buyMs
  const holdEnd = trade.sellMs ?? inferredHold?.sellMs
  const holdMs = holdStart != null && holdEnd != null ? Math.max(0, holdEnd - holdStart) : null
  const holdLabel = holdMs != null ? formatHoldDuration(holdMs) : '—'

  const xpGained =
    typeof trade.xpGained === 'number' && Number.isFinite(trade.xpGained)
      ? Math.round(trade.xpGained)
      : estimateTradeXp({
          entrySizeUsd: trade.entrySizeUsd,
          pnlUsd: trade.pnlUsd,
          pnlPct: trade.pnlPct,
          holdMs: holdMs ?? 0
        })

  const spark = useMemo(() => {
    const spanBuy = trade.buyMs ?? inferredHold?.buyMs ?? chart[0]?.timestamp ?? 0
    const spanSell = trade.sellMs ?? inferredHold?.sellMs ?? chart[chart.length - 1]?.timestamp ?? spanBuy
    return buildCelebrationTradeSparkline({
      chart,
      buyPrice: entry,
      sellPrice: exit,
      buyMs: spanBuy,
      sellMs: spanSell,
      outcome: side,
      seed: hashSeed(`${trade.title}|${trade.entry}|${trade.exit}|${trade.pnlUsd}`)
    })
  }, [chart, entry, exit, trade.buyMs, trade.sellMs, inferredHold, side, trade.title, trade.entry, trade.exit, trade.pnlUsd])

  const exitPotential = useMemo(() => {
    const entryCents = entry * 100
    const exitCents = exit * 100
    const peak = Math.max(spark.peakValue, entryCents, exitCents)
    const available = peak - entryCents
    if (available <= 0.05) {
      return { pct: exitCents >= entryCents ? 100 : 0, entry: entryCents, exit: exitCents, peak }
    }
    const captured = Math.max(0, exitCents - entryCents)
    return {
      pct: Math.max(0, Math.min(100, (captured / available) * 100)),
      entry: entryCents,
      exit: exitCents,
      peak
    }
  }, [entry, exit, spark.peakValue])

  const paths = useMemo(
    () =>
      buildSparklineFromValues(spark.series, CHART_W, CHART_H, {
        paddingX: 0,
        paddingTop: CHART_PAD_TOP,
        paddingBottom: CHART_PAD_BOTTOM,
        areaBottomY: CHART_H,
        pinSlots: { buyIdx: spark.buyIdx, sellIdx: spark.sellIdx }
      }),
    [spark.series, spark.buyIdx, spark.sellIdx]
  )

  const clampPointIndex = (idx: number) => {
    if (paths.points.length === 0) return -1
    if (!Number.isFinite(idx)) return paths.points.length - 1
    return Math.max(0, Math.min(paths.points.length - 1, Math.round(idx)))
  }
  const buyPoint = paths.points[clampPointIndex(spark.buyIdx)]
  const sellPoint = paths.points[clampPointIndex(spark.sellIdx)]
  const entryLeft = `${TRADE_PIN_LAYOUT.entryFrac * 100}%`
  const exitLeft = `${TRADE_PIN_LAYOUT.exitFrac * 100}%`
  const entryTop = `${((buyPoint?.y ?? CHART_H / 2) / CHART_H) * 100}%`
  const exitTop = `${((sellPoint?.y ?? CHART_H / 2) / CHART_H) * 100}%`
  const stroke = isWin ? `url(#pnlStoryStroke-${uid})` : '#ff4d4d'
  const sign = isWin ? '+' : '-'
  const handle = traderHandle.replace(/^@/, '')

  useLayoutEffect(() => {
    const node = shellRef.current
    if (!node) return
    const measure = () => {
      const width = node.clientWidth
      if (width > 0) setScale(width / STAGE_W)
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(node)
    return () => observer.disconnect()
  }, [])

  return (
    <div
      ref={shellRef}
      className={`pnl-story${isWin ? ' is-win' : ' is-loss'}${onOpen ? ' is-openable' : ''}`}
      role={onOpen ? 'button' : undefined}
      tabIndex={onOpen ? 0 : undefined}
      onClick={onOpen}
      onKeyDown={
        onOpen
          ? (event) => {
              if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault()
                onOpen()
              }
            }
          : undefined
      }
      aria-label={`${trade.title}, ${side}, ${formatUsdSigned(trade.pnlUsd)}`}
    >
      <div
        className="pnl-story-fit"
        style={{ transform: `scale(${scale})` }}
      >
        <div className={`pnl-celeb-stage is-color-revealed${isWin ? ' is-win' : ' is-loss'}`}>
          <div className="pnl-celeb-stage-punch">
            <div className="pnl-celeb-deck" aria-hidden>
              {(covers.length > 0 ? covers : [{ raw: '', poster: '' }]).map((clip, i, list) => {
                const peek = list.length - 1 - i
                const isFront = i === list.length - 1
                const poster = clip.poster
                return (
                  <div
                    key={`${clip.raw || 'blank'}-${i}`}
                    className={`pnl-celeb-deck-card${isFront ? ' is-front' : ''}${poster ? '' : ' is-blank'}`}
                    style={{
                      zIndex: i + 1,
                      opacity: isFront ? 1 : Math.max(0.28, 0.55 - peek * 0.1),
                      transform: `translate(${peek * DECK_STEP_X}px, ${peek * DECK_STEP_Y}px)`
                    }}
                  >
                    {poster ? (
                      <img
                        src={poster}
                        alt=""
                        draggable={false}
                        referrerPolicy="no-referrer"
                        onError={onProfileMarketThumbError}
                      />
                    ) : null}
                    {poster && isFront && videoSrc ? (
                      <video
                        src={videoSrc}
                        poster={poster}
                        muted
                        loop
                        playsInline
                        autoPlay
                        preload="metadata"
                        onError={(event) => {
                          event.currentTarget.style.display = 'none'
                        }}
                      />
                    ) : null}
                    <div className={`pnl-celeb-deck-shade${isFront ? ' is-front' : ' is-stack'}`} />
                  </div>
                )
              })}
            </div>

            <div className="pnl-celeb-front-ride">
              <div className="pnl-celeb-face">
                <div className="pnl-celeb-head">
                  <h2 className="pnl-celeb-title">{trade.title}</h2>
                  <span className={`pnl-celeb-side pnl-celeb-side--${side.toLowerCase()}`}>
                    Side: {side}
                  </span>
                </div>

                <div className="pnl-celeb-pnl-wrap">
                  <div
                    className={`pnl-celeb-pnl is-landed${isWin ? ' is-pos' : ' is-neg'}`}
                    aria-label={`${formatUsdSigned(trade.pnlUsd)} (${sign}${formatPnlPctAbs(trade.pnlPct)})`}
                  >
                    <div className="pnl-celeb-pnl-row pnl-celeb-pnl-row--usd">
                      <span className="pnl-celeb-pnl-sign">{sign}</span>
                      <SettledGlyphs chars={formatUsdAbs(trade.pnlUsd)} tone="usd" lineH={USD_LINE} />
                    </div>
                    <div className="pnl-celeb-pnl-row pnl-celeb-pnl-row--pct">
                      <span className="pnl-celeb-pnl-sign pnl-celeb-pnl-sign--pct">{sign}</span>
                      <SettledGlyphs chars={formatPnlPctAbs(trade.pnlPct)} tone="pct" lineH={PCT_LINE} />
                    </div>
                  </div>
                </div>

                <div className="pnl-celeb-meta">
                  <span className="pnl-celeb-meta-label pnl-celeb-meta-hold-label">Held</span>
                  <span className="pnl-celeb-meta-label pnl-celeb-meta-exit-label">Exit potential</span>
                  <span className="pnl-celeb-meta-label pnl-celeb-meta-xp-label">XP gained</span>
                  <span className="pnl-celeb-meta-value pnl-celeb-meta-hold-value">{holdLabel}</span>
                  <div className="pnl-celeb-exit-stack">
                    <span className="pnl-celeb-meta-value pnl-celeb-meta-exit-pct">
                      {Math.round(exitPotential.pct)}%
                    </span>
                    <div className="pnl-celeb-exit-track" aria-hidden>
                      <div
                        className={`pnl-celeb-exit-fill${exitPotential.pct >= 85 ? ' is-hot' : ''}`}
                        style={{ width: `${exitPotential.pct}%` }}
                      />
                    </div>
                  </div>
                  <span className={`pnl-celeb-meta-value pnl-celeb-xp-value${isWin ? ' is-pos' : ''}`}>
                    {formatXpGained(xpGained)}
                  </span>
                  <div className="pnl-celeb-exit-gauge-note">
                    Peak {exitPotential.peak.toFixed(1)}¢ · exited {exitPotential.exit.toFixed(1)}¢
                  </div>
                </div>

                <div className="pnl-celeb-prices">
                  <div className="pnl-celeb-price-col" style={{ left: entryLeft, transform: 'translateX(-50%)' }}>
                    <span className="pnl-celeb-price-label">Entry price</span>
                    <span className="pnl-celeb-price-value">{formatOdds(entry)}</span>
                    {typeof trade.entrySizeUsd === 'number' ? (
                      <span className="pnl-celeb-price-size">{formatUsd(trade.entrySizeUsd)}</span>
                    ) : null}
                  </div>
                  <div
                    className="pnl-celeb-price-col pnl-celeb-price-col--exit"
                    style={{ left: exitLeft, transform: 'translateX(-50%)' }}
                  >
                    <span className="pnl-celeb-price-label">Exit price</span>
                    <span className="pnl-celeb-price-value">{formatOdds(exit)}</span>
                    {typeof trade.exitSizeUsd === 'number' ? (
                      <span className="pnl-celeb-price-size">{formatUsd(trade.exitSizeUsd)}</span>
                    ) : null}
                  </div>
                </div>

                <div className="pnl-celeb-chart">
                  <svg className="pnl-celeb-chart-svg" viewBox={`0 0 ${CHART_W} ${CHART_H}`} preserveAspectRatio="none" aria-hidden>
                    <defs>
                      <linearGradient id={`pnlStoryStroke-${uid}`} x1="0" y1="0" x2="1" y2="0">
                        <stop offset="0%" stopColor="#ff528c" />
                        <stop offset="100%" stopColor="#ff8f32" />
                      </linearGradient>
                      <linearGradient id={`pnlStoryFill-${uid}`} x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor={isWin ? '#ff8f32' : '#ff4d4d'} stopOpacity={isWin ? 0.28 : 0.22} />
                        <stop offset="100%" stopColor={isWin ? '#ff528c' : '#ff4d4d'} stopOpacity="0" />
                      </linearGradient>
                    </defs>
                    {paths.areaPath ? <path d={paths.areaPath} fill={`url(#pnlStoryFill-${uid})`} /> : null}
                    {paths.linePath ? (
                      <path
                        d={paths.linePath}
                        fill="none"
                        stroke={stroke}
                        strokeWidth="2.4"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        vectorEffect="non-scaling-stroke"
                      />
                    ) : null}
                  </svg>
                  <div className="pnl-celeb-pin pnl-celeb-pin--in" style={{ left: entryLeft, top: entryTop }} aria-hidden>
                    <div className="pnl-celeb-pin-inner">
                      <div className="pnl-celeb-pin-stack">
                        <svg className="pnl-celeb-pin-chevron" viewBox="0 0 14 10">
                          <path d="M2.5 2.5 L7 7.2 L11.5 2.5" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
                        </svg>
                        <span className="pnl-celeb-pin-stem" />
                      </div>
                      <span className="pnl-celeb-pin-dot" />
                    </div>
                  </div>
                  <div className="pnl-celeb-pin pnl-celeb-pin--out" style={{ left: exitLeft, top: exitTop }} aria-hidden>
                    <div className="pnl-celeb-pin-inner">
                      <div className="pnl-celeb-pin-stack">
                        <svg className="pnl-celeb-pin-chevron" viewBox="0 0 14 10">
                          <path d="M2.5 7.2 L7 2.5 L11.5 7.2" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
                        </svg>
                        <span className="pnl-celeb-pin-stem" />
                      </div>
                      <span className="pnl-celeb-pin-dot" />
                    </div>
                  </div>
                </div>

                <div className="pnl-celeb-footer">
                  <div className="pnl-celeb-trader">
                    <div className="pnl-celeb-trader-avatar">
                      <img src={traderAvatar} alt="" draggable={false} referrerPolicy="no-referrer" onError={onAvatarError} />
                    </div>
                    <span className="pnl-celeb-trader-name">@{handle}</span>
                  </div>
                  <div className="pnl-celeb-brand" aria-hidden>
                    <span className="pnl-celeb-brand-mark" />
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}

export default PnlStoryCard
