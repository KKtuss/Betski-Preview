import { motion } from 'framer-motion'
import { getDisplayThumbnailUrl } from '../../utils/thumbnailProxy'
import { buildHighlightTradeSparkline } from '../../utils/profileChart'
import { formatUsdSigned } from '../../utils/profileFormat'
import { onProfileMarketThumbError } from '../../utils/profileThumbnails'
import { Sparkline } from '../shared/Sparkline'
import './ProfileHighlightsGrid.css'

export type ProfileHighlightDeckClip = {
  thumbnailUrl: string
  videoUrl?: string
  sourceUrl?: string
}

export type ProfileHighlightRow = {
  /** Stable trade-pair id — celebration nav must key off this, not title. */
  pairId?: string
  displayTitle: string
  marketId?: string
  thumbnailUrl?: string
  /** Up to 5 trend preview thumbs for the deck stack. */
  thumbnailUrls?: string[]
  /** Optional live clips for celebration deck (muted loop when videoUrl resolves). */
  deckClips?: ProfileHighlightDeckClip[]
  buyPrice: number
  sellPrice: number
  buyMs?: number
  sellMs?: number
  /** Notional size at entry / exit (USD). */
  entrySizeUsd?: number
  exitSizeUsd?: number
  pnlUsd: number
  /** Return vs entry odds; falls back to price delta if omitted. */
  pnlPct?: number
  outcome?: 'YES' | 'NO'
  /** XP awarded for closing this trade (lootbox progression). */
  xpGained?: number
  /** Market YES chart (cents). Windowed + side-adjusted in the sparkline builder. */
  chart?: { value: number; timestamp: number }[]
}

type ProfileHighlightsGridProps = {
  rows: ProfileHighlightRow[]
  /** Future PnL celebration entry point — place is 1-based rank. */
  onSelectHighlight?: (row: ProfileHighlightRow, place: number) => void
}

const formatOdds = (price: number) => `${(price * 100).toFixed(1)}¢`

/** Visual podium slots: #2 left, #1 center, #3 right. */
const PODIUM_SLOT_ORDER = [1, 0, 2] as const

/** Leaderboard reveal: bronze first, gold lands last. */
const REVEAL_DELAY_S: Record<number, number> = { 3: 0.05, 2: 0.16, 1: 0.3 }
const REVEAL_SPRING = { type: 'spring' as const, stiffness: 320, damping: 26 }

/** Deck offsets: each deeper card shifts up + right (wireframe stack). */
const DECK_STEP_X = 3.5
const DECK_STEP_Y = -3.5

const resolveThumbs = (row: ProfileHighlightRow): string[] => {
  const list = (row.thumbnailUrls ?? []).map((url) => getDisplayThumbnailUrl(url)).filter(Boolean)
  const seed = list[0] ?? getDisplayThumbnailUrl(row.thumbnailUrl)
  if (!seed) return []
  const base = list.length > 0 ? list : [seed]
  if (base.length >= 5) return base.slice(0, 5)
  return Array.from({ length: 5 }, (_, i) => base[i % base.length])
}

const ProfileHighlightsGrid = ({ rows, onSelectHighlight }: ProfileHighlightsGridProps) => {
  const podium = PODIUM_SLOT_ORDER.map((rankIndex) => {
    const row = rows[rankIndex]
    if (!row) return null
    return { row, place: rankIndex + 1 }
  }).filter((slot): slot is { row: ProfileHighlightRow; place: number } => slot != null)

  return (
    <div className="profile-highlights-panel">
      <div className="profile-highlights-head">
        <div className="profile-section-title">Highlights</div>
      </div>
      {rows.length === 0 ? (
        <div className="profile-highlights-empty">No closed trades yet</div>
      ) : (
        <div
          className={`profile-highlights-podium profile-highlights-podium--stage profile-highlights-podium--count-${podium.length}`}
          role="list"
        >
          {podium.map(({ row, place }) => {
            const thumbs = resolveThumbs(row)
            const side = row.outcome ?? 'YES'
            const { series, buyIdx, sellIdx } = buildHighlightTradeSparkline({
              chart: row.chart,
              buyPrice: row.buyPrice,
              sellPrice: row.sellPrice,
              buyMs: row.buyMs ?? Date.now() - 2 * 60 * 60 * 1000,
              sellMs: row.sellMs ?? Date.now(),
              outcome: side,
              seed: 42011 + place * 997 + (row.marketId?.length ?? 0) * 13
            })
            const isPositive = row.pnlUsd >= 0
            const chartW = 112
            const chartH = 36

            return (
              <motion.div
                key={`${row.pairId ?? row.displayTitle}-${place}`}
                className={`profile-highlight-stage profile-highlight-stage--place-${place}`}
                style={{ height: '100%', minHeight: 0 }}
                initial={{ opacity: 0, y: 26 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ ...REVEAL_SPRING, delay: REVEAL_DELAY_S[place] ?? 0 }}
              >
                <button
                  type="button"
                  className={`profile-highlight-card profile-highlight-card--place-${place}`}
                  role="listitem"
                  aria-label={`Place ${place}: ${row.displayTitle}, Side ${side}, ${formatUsdSigned(row.pnlUsd)}`}
                  onClick={() => onSelectHighlight?.(row, place)}
                >
                  <div className="profile-highlight-deck" aria-hidden="true">
                    {thumbs.map((url, i) => {
                      const isFront = i === thumbs.length - 1
                      // Front stays put; deeper cards peek up + right (wireframe deck).
                      const peek = thumbs.length - 1 - i
                      return (
                        <div
                          key={`${url}-${i}`}
                          className={`profile-highlight-deck-card${isFront ? ' is-front' : ''}`}
                          style={{
                            zIndex: i + 1,
                            transform: `translate(${peek * DECK_STEP_X}px, ${peek * DECK_STEP_Y}px)`
                          }}
                        >
                          <img
                            src={getDisplayThumbnailUrl(url)}
                            alt=""
                            loading="lazy"
                            referrerPolicy="no-referrer"
                            onError={onProfileMarketThumbError}
                          />
                          <div
                            className={`profile-highlight-deck-shade${isFront ? ' is-front' : ' is-stack'}`}
                          />
                        </div>
                      )
                    })}
                  </div>

                  {place === 1 ? (
                    <div className="profile-highlight-crown" aria-hidden="true">
                      <svg
                        className="profile-highlight-crown-icon"
                        viewBox="0 0 24 6"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2.2"
                        strokeLinecap="round"
                      >
                        <path d="M3 3h18" />
                      </svg>
                    </div>
                  ) : null}

                  <div className="profile-highlight-face">
                    <div className="profile-highlight-face-head">
                      <h3 className="profile-highlight-title">{row.displayTitle}</h3>
                    </div>

                    <div
                      className={`profile-highlight-pnl${isPositive ? ' is-pos' : ' is-neg'}`}
                    >
                      <span className="profile-highlight-pnl-usd">
                        {formatUsdSigned(row.pnlUsd)}
                      </span>
                    </div>

                    <div className="profile-highlight-face-spacer" />

                    <div className="profile-highlight-prices">
                      <div className="profile-highlight-price-col">
                        <span className="profile-highlight-price-label">Entry price</span>
                        <span className="profile-highlight-price-value">{formatOdds(row.buyPrice)}</span>
                      </div>
                      <div className="profile-highlight-price-col profile-highlight-price-col--exit">
                        <span className="profile-highlight-price-label">Exit price</span>
                        <span className="profile-highlight-price-value">{formatOdds(row.sellPrice)}</span>
                      </div>
                    </div>

                    <div className="profile-highlight-chart">
                      <Sparkline
                        series={series}
                        buyIdx={buyIdx}
                        sellIdx={sellIdx}
                        width={chartW}
                        height={chartH}
                        padX={2}
                        padY={2}
                        isPositive={isPositive}
                        gradientId={`highlightSpark-${place}`}
                        markerStyle="pin"
                      />
                    </div>
                  </div>
                </button>

                <div className="profile-highlight-podium-base" aria-hidden="true">
                  <div className="profile-highlight-podium-block">
                    <div className="profile-highlight-podium-face profile-highlight-podium-face--top" />
                    <div className="profile-highlight-podium-face profile-highlight-podium-face--front">
                      <span className="profile-highlight-podium-place">{place}</span>
                    </div>
                    <div className="profile-highlight-podium-face profile-highlight-podium-face--right" />
                  </div>
                </div>
              </motion.div>
            )
          })}
        </div>
      )}
    </div>
  )
}

export default ProfileHighlightsGrid
