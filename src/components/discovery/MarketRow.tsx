import { motion } from 'framer-motion'
import { memo } from 'react'
import type { Batch } from '../../types/discovery'
import { formatDiscoveryTitle, formatHoldDuration } from '../../utils/discoveryFormat'
import { formatCompactUsd } from '../../utils/formatCompact'
import { BatchPreviewCards } from './BatchPreviewCards'
import { DiscoverySparkline } from './DiscoverySparkline'
import { FriendBuysChip } from './FriendBuysChip'
import { TradeActions, type OnExecuteTrade } from './TradeActions'
import { useExpiryCountdown } from './useExpiryCountdown'
import DiscoveryCountdown from './DiscoveryCountdown'
import { ViralityMetricIcons } from '../shared/ViralityMetricIcons'

const ROW_ITEM_VARIANTS = {
  hidden: { opacity: 0, y: 10 },
  show: { opacity: 1, y: 0, transition: { duration: 0.22, ease: 'easeOut' } }
}

/** -------------------------------------------------------------------------
 * Market (Batch) row — extracted so it can be reused both in the dedicated
 * Markets table and interleaved with Wagers in the "Both" view.
 * --------------------------------------------------------------------- */
const MarketRow = ({
  batch,
  quickBuyUsd,
  onOpenMarket,
  onExecuteTrade,
  onViewProfile
}: {
  batch: Batch
  quickBuyUsd: number
  onOpenMarket?: (marketId: string) => void
  onExecuteTrade?: OnExecuteTrade
  onViewProfile?: (handle: string) => void
}) => {
  // Derive the change from the same series the sparkline draws so the number,
  // its color, and the chart's direction/color always agree (green + up when
  // the window closed higher, red + down when it closed lower).
  const firstValue = batch.chart[0]?.value ?? batch.yesOdds
  const lastValue = batch.chart[batch.chart.length - 1]?.value ?? batch.yesOdds
  const priceChange = lastValue - firstValue
  const expiry = useExpiryCountdown(batch.resolutionTimestamp)
  const titleTime = expiry.isClose || expiry.isEnded ? expiry.liveLabel : batch.timeLeftLabel
  const expiresSub = expiry.isEnded ? 'closed' : expiry.isClose ? 'left' : batch.timeLeftLabel

  return (
  <motion.div
    className="discovery-row discovery-row--grid discovery-row--clickable"
    variants={ROW_ITEM_VARIANTS}
    role="row"
    tabIndex={0}
    onClick={() => onOpenMarket?.(batch.id)}
    onKeyDown={(e) => {
      if (e.key === 'Enter') onOpenMarket?.(batch.id)
    }}
  >
    <div className="discovery-td discovery-td--market" role="cell">
      <BatchPreviewCards items={batch.previews} />
      <div className="discovery-info">
        <div className="discovery-title-row">
          <div className="discovery-batch-name">{formatDiscoveryTitle(batch.name)}</div>
        </div>
        <div className="discovery-subtext">
          <span className={`discovery-time-left${expiry.isClose || expiry.isEnded ? ' is-live' : ''}`}>
            {titleTime}
          </span>
          <span className="discovery-dot">•</span>
          <ViralityMetricIcons
            metrics={batch.virality}
            className="virality-metric-icons--compact discovery-metric-icons"
            size={10}
          />
          <span className="discovery-dot">•</span>
          <span className="discovery-related">
            <span className="discovery-related-long">
              {Math.max(7, 6 + Math.floor(batch.volume / 2500))} related markets
            </span>
            <span className="discovery-related-short">
              {Math.max(7, 6 + Math.floor(batch.volume / 2500))} mkts
            </span>
          </span>
        </div>
        <FriendBuysChip buys={batch.friendBuys} onViewProfile={onViewProfile} />
      </div>
    </div>

    <div className="discovery-td discovery-td--metrics" role="cell">
      <div className="discovery-td discovery-td--spark">
        <DiscoverySparkline data={batch.chart} />
      </div>
      <div className="discovery-td discovery-td--price">
        <div className="discovery-price-block">
          <motion.div
            key={`price-${batch.id}`}
            className="discovery-price-main"
            initial={false}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.25 }}
          >
            {batch.yesOdds.toFixed(1)}¢
          </motion.div>
          <motion.div
            key={`pc-${batch.id}`}
            className={`discovery-price-change ${priceChange >= 0 ? 'positive' : 'negative'}`}
            initial={false}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.25 }}
          >
            {priceChange >= 0 ? '+' : ''}{priceChange.toFixed(1)}¢
          </motion.div>
          <div className="discovery-price-line">
            <motion.div
              className="discovery-price-fill"
              animate={{ width: `${batch.yesOdds}%` }}
              transition={{ duration: 0.6, ease: [0.22, 1, 0.36, 1] }}
            />
          </div>
        </div>
      </div>
    </div>

    <div className="discovery-td discovery-td--vol" role="cell">
      <motion.div
        key={`vol-${batch.id}`}
        className="discovery-td-main"
        initial={false}
        animate={{ opacity: 1 }}
        transition={{ duration: 0.3 }}
      >
        {formatCompactUsd(batch.volume24h)}
      </motion.div>
      <div className="discovery-td-sub">24h vol</div>
    </div>

    <div className="discovery-td discovery-td--holders" role="cell">
      <motion.div
        key={`hol-${batch.id}`}
        className="discovery-td-main"
        initial={false}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.3 }}
      >
        {batch.holders.toLocaleString()}
      </motion.div>
      <div className="discovery-td-sub">holders</div>
    </div>

    <div className="discovery-td discovery-td--top10" role="cell">
      <div className="discovery-td-main">{batch.top10WinRate}%</div>
      <div className="discovery-td-sub">win rate</div>
    </div>

    <div className="discovery-td discovery-td--hold" role="cell">
      <div className="discovery-td-main">{formatHoldDuration(batch.avgHoldMinutes)}</div>
      <div className="discovery-td-sub">avg hold</div>
    </div>

    <div className="discovery-td discovery-td--expires" role="cell">
      <div className={`discovery-td-main${expiry.isClose || expiry.isEnded ? ' discovery-td-main--countdown' : ''}`}>
        {expiry.isClose || expiry.isEnded ? (
          <DiscoveryCountdown id={batch.id} expiry={expiry} />
        ) : (
          batch.resolutionDateLabel
        )}
      </div>
      <div className="discovery-td-sub">{expiresSub}</div>
    </div>

    <div className="discovery-td discovery-td--action" role="cell" onClick={(e) => e.stopPropagation()}>
      <TradeActions
        yesPrice={batch.yesOdds}
        noPrice={batch.noOdds}
        amountUsd={quickBuyUsd}
        marketId={batch.id}
        marketName={batch.name}
        thumbnailUrls={batch.previews.map((p) => p.thumbnailUrl).filter(Boolean)}
        onExecuteTrade={onExecuteTrade}
        labelStyle="arrows"
      />
    </div>
  </motion.div>
  )
}

export default memo(MarketRow)
