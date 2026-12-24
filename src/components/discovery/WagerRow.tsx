import { useCallback, useLayoutEffect, useMemo, useRef, useState, memo } from 'react'
import { motion } from 'framer-motion'
import type { OpenBet, Wager } from '../../types/discovery'
import { formatDiscoveryTitle } from '../../utils/discoveryFormat'
import { formatCompactUsd } from '../../utils/formatCompact'
import { useHomeMobileLayout } from '../../hooks/useHomeMobileLayout'
import LiquidityStrip, {
  LiquidityFillChoicePanel,
  oddsToStripPercent,
  type LiquidityFillChoiceState
} from '../LiquidityStrip'
import { BatchPreviewCards } from './BatchPreviewCards'
import { FriendBuysChip } from './FriendBuysChip'
import { TradeActions, type OnExecuteTrade } from './TradeActions'
import { getUserLinePins } from '../../utils/wagerFills'
import { formatBandLabel, getPromotionProgress } from '../../utils/wagerPromotion'
import { clamp } from '../../utils/math'
import { useExpiryCountdown } from './useExpiryCountdown'
import DiscoveryCountdown from './DiscoveryCountdown'
import { ViralityMetricIcons } from '../shared/ViralityMetricIcons'

/** Keep a centered hint label inside the track when the thumb is near an edge. */
const clampHintLeftPct = (oddsPct: number, trackW: number, hintW: number) => {
  if (trackW <= 0 || hintW <= 0) return oddsPct
  const padPct = Math.min(49, ((hintW / 2) / trackW) * 100)
  return clamp(oddsPct, padPct, 100 - padPct)
}

/** -------------------------------------------------------------------------
 * Wager row — uses LiquidityStrip for odds selection.
 * --------------------------------------------------------------------- */
const WagerRow = ({
  wager,
  quickBuyUsd,
  onOpenMarket,
  onExecuteTrade,
  onViewProfile
}: {
  wager: Wager
  quickBuyUsd: number
  onOpenMarket?: (marketId: string) => void
  onExecuteTrade?: OnExecuteTrade
  onViewProfile?: (handle: string) => void
}) => {
  const isMobile = useHomeMobileLayout()
  // Default selected odds = the odds with the highest volume
  const initialOdds = useMemo(() => {
    if (wager.openBets.length === 0) return 50
    return wager.openBets.reduce((best, b) => b.volume > best.volume ? b : best, wager.openBets[0]).yesOdds
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wager.id])
  const [selectedOdds, setSelectedOdds] = useState(initialOdds)
  const [fillTarget, setFillTarget] = useState<OpenBet | undefined>(undefined)
  const [hoverOdds, setHoverOdds] = useState<number | null>(null)
  const [fillChoice, setFillChoice] = useState<LiquidityFillChoiceState | null>(null)

  const handleOddsSelect = (odds: number, fill?: OpenBet) => {
    setSelectedOdds(odds)
    setFillTarget(fill)
  }

  const handleFillChoiceChange = useCallback((state: LiquidityFillChoiceState | null) => {
    setFillChoice(state)
  }, [])

  const isPreview = hoverOdds !== null
  const hintOdds = hoverOdds ?? (fillTarget?.yesOdds ?? selectedOdds)
  const hoverBet = useMemo(
    () => wager.openBets.find((b) => b.yesOdds === hintOdds),
    [wager.openBets, hintOdds]
  )
  const hasNearbyOpenBets = useMemo(() => {
    if (hoverOdds === null || hoverBet) return false
    return wager.openBets.some((b) => Math.abs(b.yesOdds - hoverOdds) <= 3)
  }, [hoverOdds, hoverBet, wager.openBets])
  const hintTrackRef = useRef<HTMLDivElement>(null)
  const hintRef = useRef<HTMLDivElement>(null)
  const [hintLeftPct, setHintLeftPct] = useState(() => oddsToStripPercent(hintOdds))
  const fillChoiceOpen = fillChoice !== null
  const showFillInFooter = isMobile && fillChoiceOpen

  useLayoutEffect(() => {
    const track = hintTrackRef.current
    const hint = hintRef.current
    if (!track || !hint) return

    const sync = () => {
      const trackW = track.clientWidth
      const hintW = hint.offsetWidth
      setHintLeftPct(clampHintLeftPct(oddsToStripPercent(hintOdds), trackW, hintW))
    }

    sync()
    const ro = new ResizeObserver(sync)
    ro.observe(track)
    ro.observe(hint)
    return () => ro.disconnect()
  }, [hintOdds, fillTarget, isPreview, wager.id])

  // Promotion tracks the heaviest 5-odds window, not the book total.
  const promo = useMemo(() => getPromotionProgress(wager), [wager])
  const fillPct = clamp(promo.pct, 0, 100)
  const closeToPromo = fillPct >= 80
  const expiry = useExpiryCountdown(wager.resolutionTimestamp)
  const timeLeftText = expiry.isClose || expiry.isEnded ? expiry.liveLabel : wager.timeLeftLabel

  const renderPoolBlock = () => (
    <div
      className="discovery-pool-block"
      title={`${formatCompactUsd(promo.band.volume)} of ${formatCompactUsd(wager.pool)} sits inside ${formatBandLabel(promo.band)} — only that window counts toward the market.`}
    >
      <div className="discovery-pool-row">
        <motion.span
          key={`pool-${wager.id}-${promo.band.volume}`}
          className="discovery-pool-main"
          initial={{ opacity: 0.55, y: -2 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.25 }}
        >
          {formatCompactUsd(promo.band.volume)}
        </motion.span>
        <span className="discovery-pool-sep">/</span>
        <span className="discovery-pool-goal">{formatCompactUsd(wager.promotionThreshold)}</span>
        <span className="discovery-pool-unit">vol</span>
      </div>
      <div className="discovery-pool-bar">
        <motion.div
          className={`discovery-pool-fill ${closeToPromo ? 'is-close' : ''}`}
          animate={{ width: `${fillPct}%` }}
          transition={{ duration: 0.6, ease: [0.22, 1, 0.36, 1] }}
        />
      </div>
      <div className={`discovery-pool-hint${closeToPromo ? ' is-close' : ''}`}>
        {closeToPromo ? 'Almost a market' : `${Math.round(fillPct)}% to market`}
      </div>
    </div>
  )

  return (
    <motion.div
      className={`discovery-row discovery-row--wager discovery-row--clickable${fillChoiceOpen ? ' is-fill-choice-open' : ''}`}
      role="row"
      tabIndex={0}
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -6 }}
      transition={{ duration: 0.16 }}
      onClick={() => onOpenMarket?.(wager.id)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') onOpenMarket?.(wager.id)
      }}
    >
      <div className="discovery-td discovery-td--market" role="cell">
        <BatchPreviewCards items={wager.previews} />
        <div className="discovery-info">
          <div className="discovery-title-row discovery-title-row--wager">
            <div
              className="discovery-batch-name"
              title={`Promotes to Market once ${formatCompactUsd(wager.promotionThreshold)} stacks inside a 5-odds window`}
            >
              {formatDiscoveryTitle(wager.name)}
            </div>
          </div>
          <div className="discovery-subtext">
            <span className="discovery-related">by @{wager.creatorHandle}</span>
            <span className="discovery-dot discovery-wager-time-inline" aria-hidden>
              •
            </span>
            <span className={`discovery-wager-time-inline${expiry.isClose || expiry.isEnded ? ' is-live' : ''}`}>
              {timeLeftText}{expiry.isEnded ? '' : ' left'}
            </span>
            <span className="discovery-dot" aria-hidden>
              •
            </span>
            <ViralityMetricIcons
              metrics={wager.virality}
              className="virality-metric-icons--compact discovery-metric-icons"
              size={10}
            />
          </div>
          {/* Phone: pool sits on the friends row so the title can stay full-width. */}
          <div className="discovery-wager-footer">
            <FriendBuysChip buys={wager.friendBuys} onViewProfile={onViewProfile} />
            {!showFillInFooter && (
              <div className="discovery-pool-inline">{renderPoolBlock()}</div>
            )}
          </div>
        </div>
      </div>

      {/* Desktop pool column (hidden on phone — see .discovery-pool-inline). */}
      {!showFillInFooter && !isMobile && (
        <div className="discovery-td discovery-td--wager-pool" role="cell">
          {renderPoolBlock()}
        </div>
      )}

      <div className="discovery-td discovery-td--wager-heatmap" role="cell" onClick={(e) => e.stopPropagation()}>
        <LiquidityStrip
          wager={wager}
          selectedOdds={selectedOdds}
          onSelect={handleOddsSelect}
          onHoverChange={setHoverOdds}
          externalFillChoice={isMobile}
          onFillChoiceChange={handleFillChoiceChange}
          hideHoverTooltip
          userPins={getUserLinePins(wager)}
          promotionBand={promo.band}
        />
        {!showFillInFooter && (
          <div className="discovery-heatmap-hint-track" ref={hintTrackRef}>
            <motion.div
              ref={hintRef}
              className={`discovery-heatmap-hint ${isPreview ? 'is-preview' : ''}`}
              initial={false}
              animate={{ left: `${hintLeftPct}%` }}
              transition={{
                duration: isPreview ? 0.06 : 0.28,
                ease: [0.22, 1, 0.36, 1]
              }}
            >
              {!isPreview && fillTarget ? (
                <>
                  Filling bet at <span className="discovery-heatmap-hint-strong">{fillTarget.yesOdds}¢ YES</span>
                  <span className="discovery-heatmap-hint-sep">·</span>
                  <span className="discovery-heatmap-hint-strong">{100 - fillTarget.yesOdds}¢ NO</span>
                  <span className="discovery-heatmap-hint-fill">({formatCompactUsd(fillTarget.volume)} in pool)</span>
                </>
              ) : (
                <>
                  {isPreview && hoverBet ? 'Fill' : 'New bet at'}{' '}
                  <span className="discovery-heatmap-hint-strong">{hintOdds}¢ YES</span>
                  <span className="discovery-heatmap-hint-sep">·</span>
                  <span className="discovery-heatmap-hint-strong">{100 - hintOdds}¢ NO</span>
                  {hoverBet ? (
                    <span className="discovery-heatmap-hint-fill">
                      ({formatCompactUsd(hoverBet.volume)} placed)
                    </span>
                  ) : isPreview && hasNearbyOpenBets ? (
                    <span className="discovery-heatmap-hint-fill">· click for nearby</span>
                  ) : null}
                </>
              )}
            </motion.div>
          </div>
        )}
      </div>

      {showFillInFooter && fillChoice ? (
        <div
          className="discovery-td discovery-td--wager-fill-choice"
          role="cell"
          onClick={(e) => e.stopPropagation()}
        >
          <LiquidityFillChoicePanel
            odds={fillChoice.odds}
            nearbyBets={fillChoice.nearbyBets}
            selectFill={fillChoice.selectFill}
            selectCreate={fillChoice.selectCreate}
            variant="footer"
          />
        </div>
      ) : (
        <>
          <div className="discovery-td discovery-td--wager-expires" role="cell">
            <div className={`discovery-td-main${expiry.isClose || expiry.isEnded ? ' discovery-td-main--countdown' : ''}`}>
              {expiry.isClose || expiry.isEnded ? (
                <DiscoveryCountdown id={wager.id} expiry={expiry} />
              ) : (
                timeLeftText
              )}
            </div>
            <div className="discovery-td-sub">{expiry.isEnded ? 'closed' : 'left'}</div>
          </div>

          <div className="discovery-td discovery-td--action" role="cell" onClick={(e) => e.stopPropagation()}>
            <TradeActions
              yesPrice={selectedOdds}
              noPrice={100 - selectedOdds}
              amountUsd={quickBuyUsd}
              marketId={wager.id}
              marketName={wager.name}
              thumbnailUrls={wager.previews.map((p) => p.thumbnailUrl).filter(Boolean)}
              onExecuteTrade={onExecuteTrade}
              receipt="lock"
            />
          </div>
        </>
      )}
    </motion.div>
  )
}

export default memo(WagerRow)
