import { useEffect, useRef, type ReactNode } from 'react'
import type { OpenBet, Wager, WagerFill } from '../../types/discovery'
import { MarketSwipeScope } from '../MarketSwipeFrame'
import WagerLiquidityPanel from '../WagerLiquidityPanel'
import { useWagerCeremony } from './WagerCeremonyProvider'

type LiquidityProps = React.ComponentProps<typeof WagerLiquidityPanel>

type CeremonyOrderbookProps = {
  selectedMarketId: string
  marketHopKey: string
  marketNavDir: -1 | 1
  panelNavStyle: 'swipe' | 'fade'
  isWagerMarket: boolean
  liveWager: Wager | undefined
  activeMode: NonNullable<LiquidityProps['activeMode']>
  wagerSelectedOdds: number
  wagerFillTarget?: OpenBet | null
  wagerFills: WagerFill[]
  focusFillId?: string
  focusHandle?: string
  focusSide?: 'YES' | 'NO'
  walletBalance: number
  wagerFillAmount: number | null
  compact: boolean
  onBack: () => void
  onSelectSide: (side: 'yes' | 'no') => void
  onExecuteTrade: NonNullable<LiquidityProps['onExecuteTrade']>
  shareTargets: NonNullable<LiquidityProps['shareTargets']>
  onShareWager: NonNullable<LiquidityProps['onShareWager']>
  marketPanel: ReactNode
}

/** Right column: keep fill + market panels mounted; toggle visibility on bond. */
const CeremonyOrderbook = ({
  selectedMarketId,
  marketHopKey,
  marketNavDir,
  panelNavStyle,
  isWagerMarket,
  liveWager,
  activeMode,
  wagerSelectedOdds,
  wagerFillTarget,
  wagerFills,
  focusFillId,
  focusHandle,
  focusSide,
  walletBalance,
  wagerFillAmount,
  compact,
  onBack,
  onSelectSide,
  onExecuteTrade,
  shareTargets,
  onShareWager,
  marketPanel
}: CeremonyOrderbookProps) => {
  const ceremony = useWagerCeremony()
  const frozenWager = ceremony.subject?.wager
  const displayWager =
    liveWager ?? (ceremony.holdWagerSides ? frozenWager : undefined)

  const wagerKeepAliveRef = useRef<Wager | null>(null)
  if (displayWager && displayWager.id === selectedMarketId) {
    wagerKeepAliveRef.current = displayWager
  }
  useEffect(() => {
    wagerKeepAliveRef.current = null
  }, [selectedMarketId])

  const keepaliveWager =
    wagerKeepAliveRef.current?.id === selectedMarketId ? wagerKeepAliveRef.current : null
  const fillWager = displayWager ?? keepaliveWager

  const showWagerFill =
    Boolean(fillWager) &&
    activeMode !== 'share' &&
    ((isWagerMarket && Boolean(liveWager)) || ceremony.holdWagerSides)

  const marketMountedRef = useRef(false)
  if (!showWagerFill || ceremony.hasCommitted || ceremony.phase === 'payoff') {
    marketMountedRef.current = true
  }
  useEffect(() => {
    marketMountedRef.current = false
  }, [selectedMarketId])

  const mountFill = Boolean(fillWager) && activeMode !== 'share'
  const mountMarket = !showWagerFill || marketMountedRef.current

  return (
    <MarketSwipeScope
      marketId={selectedMarketId}
      hopKey={marketHopKey}
      dir={marketNavDir}
      style={panelNavStyle}
      className="market-swipe-host--right"
    >
      <div className={`ceremony-right-slot${mountFill && mountMarket ? ' is-dual' : ''}`}>
        {mountFill && fillWager ? (
          <div
            className={`ceremony-right-layer${showWagerFill ? ' is-active' : ' is-dormant'}`}
            aria-hidden={!showWagerFill}
          >
            <WagerLiquidityPanel
              wager={fillWager}
              selectedOdds={wagerSelectedOdds}
              fillTarget={wagerFillTarget ?? undefined}
              fills={wagerFills}
              focusFillId={focusFillId}
              focusHandle={focusHandle}
              focusSide={focusSide}
              walletBalance={walletBalance}
              initialAmount={wagerFillAmount ?? undefined}
              activeMode={activeMode}
              compact={compact}
              suppressMountMotion
              onBack={onBack}
              onSelectSide={onSelectSide}
              onExecuteTrade={onExecuteTrade}
              shareTargets={shareTargets}
              onShareWager={onShareWager}
            />
          </div>
        ) : null}
        {mountMarket ? (
          <div
            className={`ceremony-right-layer${!showWagerFill ? ' is-active' : ' is-dormant'}`}
            aria-hidden={showWagerFill}
          >
            {marketPanel}
          </div>
        ) : null}
      </div>
    </MarketSwipeScope>
  )
}

export default CeremonyOrderbook
