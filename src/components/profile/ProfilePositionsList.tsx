import { useState } from 'react'
import type { MarketId } from '../../data/appStore'
import { TrendingUp } from 'lucide-react'
import VsMark from '../icons/VsMark'
import { formatUsd, formatUsdSigned } from '../../utils/profileFormat'
import { onProfileMarketThumbError } from '../../utils/profileThumbnails'
import { getDisplayThumbnailUrl } from '../../utils/thumbnailProxy'
import { LOOTBOX_LOCK_REST_SRC } from '../../data/profileLootboxes'
import './ProfilePositionsList.css'

export type ProfilePosition = {
  id: string
  marketId?: MarketId
  market: string
  side: 'YES' | 'NO'
  kind: 'wager' | 'pool' | 'lp'
  buyUsd: number
  pnlUsd: number
  pnlPct: number
  priceCents: number
  /** Wager pool progress toward promotion; omitted on live markets. */
  toMarketPct?: number
  thumbnailUrl?: string
  /** Bonded market the user can still fund as an LP. */
  canProvideLiquidity?: boolean
  bandLabel?: string
  sharePct?: number
  feesUsd?: number
}

type ProfilePositionsListProps = {
  positions: ProfilePosition[]
  onOpenMarket?: (marketId: MarketId) => void
  onProvideLiquidity?: (marketId: MarketId) => void
  onClearPositions?: () => void
}

const PositionRow = ({
  p,
  locked,
  onOpenMarket,
  onProvideLiquidity
}: {
  p: ProfilePosition
  locked: boolean
  onOpenMarket?: (marketId: MarketId) => void
  onProvideLiquidity?: (marketId: MarketId) => void
}) => (
  <div
    className={`profile-position-row${p.marketId && onOpenMarket ? ' profile-position-row--clickable' : ''}`}
    role={p.marketId && onOpenMarket ? 'button' : undefined}
    tabIndex={p.marketId && onOpenMarket ? 0 : undefined}
    onClick={() => p.marketId && onOpenMarket?.(p.marketId)}
    onKeyDown={(e) => {
      if (e.key === 'Enter' && p.marketId) onOpenMarket?.(p.marketId)
    }}
  >
    <div className="profile-position-top">
      <div className="profile-position-thumb-wrap">
        {getDisplayThumbnailUrl(p.thumbnailUrl) ? (
        <img
          className="profile-position-thumb"
          src={getDisplayThumbnailUrl(p.thumbnailUrl)}
          alt=""
          loading="lazy"
          onError={onProfileMarketThumbError}
        />
        ) : null}
      </div>
      <div className="profile-position-left">
        <div className="profile-position-title">{p.market}</div>
        <div className="profile-position-sub">
          {p.kind === 'lp' ? (
            <span className="profile-position-side lp">LP</span>
          ) : (
            <span className={`profile-position-side ${p.side === 'YES' ? 'yes' : 'no'}`}>{p.side}</span>
          )}
          <span
            className={`profile-position-kind is-${p.kind}`}
            aria-label={p.kind === 'wager' ? 'Wager' : p.kind === 'lp' ? 'LP' : 'Market'}
            title={p.kind === 'wager' ? 'Wager' : p.kind === 'lp' ? 'LP' : 'Market'}
          >
            {p.kind === 'wager' ? (
              <VsMark />
            ) : (
              <TrendingUp size={15} strokeWidth={2.4} />
            )}
          </span>
        </div>
        {p.canProvideLiquidity && p.marketId && onProvideLiquidity ? (
          <button
            type="button"
            className="profile-position-lp-btn"
            onClick={(event) => {
              event.stopPropagation()
              onProvideLiquidity(p.marketId!)
            }}
          >
            Provide liquidity
          </button>
        ) : null}
      </div>
      {locked ? (
        <div className="profile-position-waiting">Waiting</div>
      ) : (
        <div className={`profile-position-pnl ${p.pnlPct >= 0 ? 'pos' : 'neg'}`}>
          {p.pnlPct >= 0 ? '+' : ''}
          {p.pnlPct.toFixed(1)}%
        </div>
      )}
    </div>
    <div className="profile-position-bottom">
      <div className="profile-position-meta">
        {locked ? (
          <>
            <div className="profile-position-meta-item">
              <span className="profile-position-meta-label">Locked</span>
              <span className="profile-position-meta-value">{formatUsd(p.buyUsd)}</span>
            </div>
            <div className="profile-position-meta-item">
              <span className="profile-position-meta-label">Line</span>
              <span className="profile-position-meta-value">{`${Math.round(p.priceCents)}¢`}</span>
            </div>
            <div className="profile-position-meta-item">
              <span className="profile-position-meta-label">To market</span>
              <span className="profile-position-meta-value profile-position-meta-value--to-market">
                {p.toMarketPct != null ? `${p.toMarketPct}%` : '—'}
              </span>
            </div>
          </>
        ) : p.kind === 'lp' ? (
          <>
            <div className="profile-position-meta-item">
              <span className="profile-position-meta-label">Liquidity</span>
              <span className="profile-position-meta-value">{formatUsd(p.buyUsd)}</span>
            </div>
            <div className="profile-position-meta-item">
              <span className="profile-position-meta-label">Share</span>
              <span className="profile-position-meta-value">{p.sharePct != null ? `${p.sharePct.toFixed(1)}%` : '—'}</span>
            </div>
            <div className="profile-position-meta-item">
              <span className="profile-position-meta-label">Fees</span>
              <span className="profile-position-meta-value">{formatUsd(p.feesUsd ?? 0)}</span>
            </div>
          </>
        ) : (
          <>
            <div className="profile-position-meta-item">
              <span className="profile-position-meta-label">Buy</span>
              <span className="profile-position-meta-value">{formatUsd(p.buyUsd)}</span>
            </div>
            <div className="profile-position-meta-item">
              <span className="profile-position-meta-label">PnL</span>
              <span className={`profile-position-meta-value ${p.pnlUsd >= 0 ? 'pos' : 'neg'}`}>
                {formatUsdSigned(p.pnlUsd)}
              </span>
            </div>
            <div className="profile-position-meta-item">
              <span className="profile-position-meta-label">Price</span>
              <span className="profile-position-meta-value">{`${Math.round(p.priceCents)}¢`}</span>
            </div>
          </>
        )}
      </div>
    </div>
  </div>
)

const ProfilePositionsList = ({ positions, onOpenMarket, onProvideLiquidity, onClearPositions }: ProfilePositionsListProps) => {
  const [lockedView, setLockedView] = useState(false)
  const live = positions.filter((p) => p.kind !== 'wager')
  const locked = positions.filter((p) => p.kind === 'wager')
  const rows = lockedView ? locked : live

  return (
    <div className="profile-side-panel">
      <div className="profile-positions-head">
        <div className="profile-section-title">{lockedView ? 'Locked' : 'Positions'}</div>
        <div className="profile-positions-head-actions">
          {onClearPositions ? (
            <button
              type="button"
              className="profile-positions-dev-clear"
              onClick={onClearPositions}
              title="Debug: clear your open positions and buy/sell history"
            >
              DEV clear
            </button>
          ) : null}
          <button
            type="button"
            className={`profile-positions-lock-btn${lockedView ? ' is-on' : ''}`}
            onClick={() => setLockedView((open) => !open)}
            aria-pressed={lockedView}
            aria-label={lockedView ? 'Show open positions' : 'Show locked wager funds'}
            title={lockedView ? 'Show open positions' : 'Funds locked until the wager becomes a market'}
          >
            <span
              className="profile-positions-lock-img"
              style={{ ['--lock-mask' as string]: `url("${LOOTBOX_LOCK_REST_SRC}")` }}
              aria-hidden
            />
          </button>
        </div>
      </div>
      <div className="profile-positions">
        {rows.length === 0 ? (
          <div className="profile-positions-empty">
            {lockedView
              ? 'No funds locked in wagers. Stakes stay locked until the wager becomes a market.'
              : 'No open positions'}
          </div>
        ) : (
          rows.map((p) => (
            <PositionRow
              key={p.id}
              p={p}
              locked={lockedView}
              onOpenMarket={onOpenMarket}
              onProvideLiquidity={onProvideLiquidity}
            />
          ))
        )}
      </div>
    </div>
  )
}

export default ProfilePositionsList
