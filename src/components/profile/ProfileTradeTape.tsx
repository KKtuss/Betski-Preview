import { Send } from 'lucide-react'
import { motion } from 'framer-motion'
import type { ProfileTrade } from '../../data/profileMock'
import { clamp } from '../../utils/math'
import { buildTradeSparkline } from '../../utils/profileChart'
import { formatUsd, formatUsdSigned } from '../../utils/profileFormat'
import { onProfileMarketThumbError } from '../../utils/profileThumbnails'
import { getDisplayThumbnailUrl } from '../../utils/thumbnailProxy'
import './ProfileTradeTape.css'

export type ProfileHistoryRow = {
  pairId: string
  market: string
  marketId?: string
  thumbnailUrl?: string
  outcome: 'YES' | 'NO'
  buyPrice: number
  sellPrice: number
  pnlUsd: number
  closedMs: number
}

export type ProfileLpActivity = {
  id: string
  timestamp: string
  timestampMs: number
  market: string
  thumbnailUrl?: string
  kind: 'add' | 'remove' | 'fee'
  usd: number
}

type ProfileTradeTapeProps = {
  tapeView: 'activity' | 'history'
  onTapeViewChange: (view: 'activity' | 'history') => void
  windowedTrades: ProfileTrade[]
  historyRows: ProfileHistoryRow[]
  lpActivity?: ProfileLpActivity[]
  onShareTrade?: (trade: {
    marketId?: string
    title: string
    side: 'YES' | 'NO'
    entry: number
    exit: number
    pnlUsd: number
    pnlPct: number
    chart: { value: number; timestamp: number }[]
    thumbnailUrls?: string[]
    thumbnailSrc?: string
    thumbnailFallbackSrc?: string
  }) => void
}

const ProfileTradeTape = ({
  tapeView,
  onTapeViewChange,
  windowedTrades,
  historyRows,
  lpActivity = [],
  onShareTrade
}: ProfileTradeTapeProps) => {
  const activity = [
    ...windowedTrades.map((trade) => ({ at: trade.timestampMs, trade, lp: null as ProfileLpActivity | null })),
    ...lpActivity.map((row) => ({ at: row.timestampMs, trade: null as ProfileTrade | null, lp: row }))
  ].sort((a, b) => b.at - a.at)
  const lpLabel = (kind: ProfileLpActivity['kind']) => (kind === 'add' ? 'ADD' : kind === 'remove' ? 'OUT' : 'FEE')

  return (
  <div className="profile-last-trades">
    <div className="profile-tape-head">
      <div className="profile-section-title">Activity</div>
      <div className="profile-tape-tabs" role="tablist" aria-label="Activity views">
        <motion.div
          className="profile-tape-tabs-thumb"
          animate={{ x: tapeView === 'activity' ? '0%' : '100%' }}
          transition={{ type: 'spring', stiffness: 380, damping: 32 }}
        />
        <button
          type="button"
          role="tab"
          aria-selected={tapeView === 'activity'}
          className={`profile-tape-tab ${tapeView === 'activity' ? 'active' : ''}`}
          onClick={() => onTapeViewChange('activity')}
        >
          Feed
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tapeView === 'history'}
          className={`profile-tape-tab ${tapeView === 'history' ? 'active' : ''}`}
          onClick={() => onTapeViewChange('history')}
        >
          History
        </button>
      </div>
    </div>
    <div className="profile-trades-list">
      {tapeView === 'activity' ? (
        <>
          <div className="profile-trade-row profile-trade-row--activity profile-trade-header">
            <div className="profile-trade-time">Time</div>
            <div className="profile-trade-thumb-spacer" aria-hidden />
            <div className="profile-trade-market">Market</div>
            <div className="profile-trade-price">Price</div>
            <div className="profile-trade-size">Size</div>
            <div className="profile-trade-type-col">Type</div>
          </div>
          {activity.map((item) =>
            item.trade ? (
            <div key={item.trade.id} className="profile-trade-row profile-trade-row--activity">
              <div className="profile-trade-time">{item.trade.timestamp}</div>
              <div className="profile-trade-thumb-wrap">
                <img
                  className="profile-trade-thumb"
                  src={getDisplayThumbnailUrl(item.trade.thumbnailUrl)}
                  alt=""
                  loading="lazy"
                  referrerPolicy="no-referrer"
                  onError={onProfileMarketThumbError}
                />
              </div>
              <div className="profile-trade-market-stack">
                <div className="profile-trade-market profile-trade-market--feed">{item.trade.market}</div>
                <div className={`profile-trade-market-side ${item.trade.outcome === 'YES' ? 'yes' : 'no'}`}>{item.trade.outcome}</div>
              </div>
              <div className={`profile-trade-price ${item.trade.side}`}>{item.trade.price.toFixed(3)}</div>
              <div className="profile-trade-size">{formatUsd(item.trade.sizeUsd)}</div>
              <div className={`profile-trade-type-col profile-trade-type ${item.trade.side}`}>{item.trade.side.toUpperCase()}</div>
            </div>
            ) : item.lp ? (
            <div key={item.lp.id} className="profile-trade-row profile-trade-row--activity">
              <div className="profile-trade-time">{item.lp.timestamp}</div>
              <div className="profile-trade-thumb-wrap">
                {item.lp.thumbnailUrl ? (
                  <img
                    className="profile-trade-thumb"
                    src={getDisplayThumbnailUrl(item.lp.thumbnailUrl)}
                    alt=""
                    loading="lazy"
                    referrerPolicy="no-referrer"
                    onError={onProfileMarketThumbError}
                  />
                ) : null}
              </div>
              <div className="profile-trade-market-stack">
                <div className="profile-trade-market profile-trade-market--feed">{item.lp.market}</div>
                <div className="profile-trade-market-side lp">LP</div>
              </div>
              <div className="profile-trade-price">—</div>
              <div className="profile-trade-size">{formatUsd(item.lp.usd)}</div>
              <div className="profile-trade-type-col profile-trade-type lp">{lpLabel(item.lp.kind)}</div>
            </div>
            ) : null
          )}
        </>
      ) : (
        <>
          <div className="profile-trade-row profile-trade-row--history profile-trade-header">
            <div className="profile-trade-thumb-spacer" aria-hidden />
            <div className="profile-trade-market">Trade</div>
            <div className="profile-trade-outcome">Side</div>
            <div className="profile-trade-price">Buy</div>
            <div className="profile-trade-price">Sell</div>
            <div className="profile-trade-pnl">PnL</div>
            <div className="profile-trade-share" aria-hidden />
          </div>
          {historyRows.map((row, idx) => (
            <div key={`${row.market}-${row.closedMs}-${idx}`} className="profile-trade-row profile-trade-row--history">
              <div className="profile-trade-thumb-wrap">
                <img
                  className="profile-trade-thumb"
                  src={getDisplayThumbnailUrl(row.thumbnailUrl)}
                  alt=""
                  loading="lazy"
                  referrerPolicy="no-referrer"
                  onError={onProfileMarketThumbError}
                />
              </div>
              <div className="profile-trade-market">{row.market}</div>
              <div className={`profile-trade-outcome ${row.outcome === 'YES' ? 'yes' : 'no'}`}>{row.outcome}</div>
              <div className="profile-trade-price">{row.buyPrice.toFixed(3)}</div>
              <div className="profile-trade-price">{row.sellPrice.toFixed(3)}</div>
              <div className={`profile-trade-pnl ${row.pnlUsd >= 0 ? 'pos' : 'neg'}`}>{formatUsdSigned(row.pnlUsd)}</div>
              <div className="profile-trade-share">
                <button
                  type="button"
                  className="profile-trade-share-btn"
                  aria-label={`Share trade PnL: ${row.market}, ${formatUsdSigned(row.pnlUsd)}`}
                  title="Share trade PnL"
                  onClick={() => {
                    const { series } = buildTradeSparkline(row.buyPrice, row.sellPrice, 900_000 + idx * 97)
                    const now = Date.now()
                    const chart = series.map((v, i) => ({
                      value: clamp(v * 100, 1, 99),
                      timestamp: now - (series.length - 1 - i) * 60_000
                    }))
                    const pnlPct = row.buyPrice === 0 ? 0 : ((row.sellPrice - row.buyPrice) / row.buyPrice) * 100
                    onShareTrade?.({
                      marketId: row.marketId,
                      title: row.market,
                      side: row.outcome,
                      entry: row.buyPrice,
                      exit: row.sellPrice,
                      pnlUsd: row.pnlUsd,
                      pnlPct,
                      chart,
                      thumbnailSrc: getDisplayThumbnailUrl(row.thumbnailUrl)
                    })
                  }}
                >
                  <Send size={14} />
                </button>
              </div>
            </div>
          ))}
        </>
      )}
    </div>
  </div>
  )
}

export default ProfileTradeTape
