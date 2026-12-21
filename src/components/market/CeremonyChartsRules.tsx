import { useEffect, useRef, type Dispatch, type SetStateAction } from 'react'
import type { ChartTimeWindow, DataPoint } from '../../types/chart'
import type { OpenBet, Wager, WagerFill } from '../../types/discovery'
import type { AuthIntent } from '../../types/session'
import type { MarketHolder } from '../../types/holders'
import type { Market } from '../../data/marketCatalog'
import type { ResolvedVirality } from '../../utils/viralityTrack'
import type { MarketViewData } from '../../utils/buildMarketViewData'
import { CURRENT_USER_HANDLE, executeTrade } from '../../data/appStore'
import { useSession } from '../../hooks/useSession'
import { applyWagerLiquidityBuy } from '../../data/discoveryStore'
import { triggerCollectionFly } from '../../utils/collectionFlyBus'
import ChartPanel from '../ChartPanel'
import RulesPanel from '../RulesPanel'
import WagerHeatmapPanel from '../WagerHeatmapPanel'
import { MarketSwipeScope } from '../MarketSwipeFrame'
import { CeremonySharedEyebrow } from './CeremonySharedEyebrow'
import { useWagerCeremony } from './WagerCeremonyProvider'
import './CeremonyLeftSlot.css'

type CeremonyChartsRulesProps = {
  selectedMarketId: string
  marketHopKey: string
  marketNavDir: -1 | 1
  panelNavStyle: 'swipe' | 'fade'
  isWagerMarket: boolean
  liveWager: Wager | undefined
  wagerSelectedOdds: number
  wagerFillTarget?: OpenBet | null
  wagerFills: WagerFill[]
  setWagerSelectedOdds: (odds: number) => void
  setWagerFillTarget: Dispatch<SetStateAction<OpenBet | undefined>>
  requireAuth: (intent: AuthIntent, action: () => void) => void
  liveChartDataByWindow: Record<ChartTimeWindow, DataPoint[]>
  effectiveMarket: Market
  selectedChartHolder: MarketHolder | null
  viralityTrack: ResolvedVirality | null
  marketData: MarketViewData
}

/**
 * Left column during a live bond. Heatmap + chart stay mounted for this market
 * id and only swap visibility — remounting the panel was the “click”.
 */
const CeremonyChartsRules = ({
  selectedMarketId,
  marketHopKey,
  marketNavDir,
  panelNavStyle,
  isWagerMarket,
  liveWager,
  wagerSelectedOdds,
  wagerFillTarget,
  wagerFills,
  setWagerSelectedOdds,
  setWagerFillTarget,
  requireAuth,
  liveChartDataByWindow,
  effectiveMarket,
  selectedChartHolder,
  viralityTrack,
  marketData
}: CeremonyChartsRulesProps) => {
  const ceremony = useWagerCeremony()
  const session = useSession()
  const youHandle = session.user?.handle ?? CURRENT_USER_HANDLE
  const lpBandLow = effectiveMarket.promotedFrom?.startOdds ?? Math.max(2, effectiveMarket.yesOdds - 2)
  const lpBandHigh = effectiveMarket.promotedFrom?.endOdds ?? Math.min(98, effectiveMarket.yesOdds + 2)
  const frozenWager = ceremony.subject?.wager
  const displayWager =
    liveWager ?? (ceremony.holdHeatmap || ceremony.holdWagerSides ? frozenWager : undefined)

  // Keep the last wager body around (hidden) after promote so Unbond→Bond
  // doesn't remount the heatmap panel.
  const wagerKeepAliveRef = useRef<Wager | null>(null)
  if (displayWager && displayWager.id === selectedMarketId) {
    wagerKeepAliveRef.current = displayWager
  }
  useEffect(() => {
    wagerKeepAliveRef.current = null
  }, [selectedMarketId])

  const keepaliveWager =
    wagerKeepAliveRef.current?.id === selectedMarketId ? wagerKeepAliveRef.current : null
  const heatmapWager = displayWager ?? keepaliveWager

  const showHeatmap =
    ((isWagerMarket && Boolean(liveWager)) || ceremony.holdHeatmap) && Boolean(heatmapWager)
  const showChart = !showHeatmap
  const rotating = ceremony.phase === 'ignite'

  // Prewarm ChartPanel under the heatmap as soon as the ceremony arms (or once
  // this market has shown a chart). Payoff / re-bond only toggles visibility —
  // never mount ChartPanel on the same frame the heatmap leaves.
  const chartMountedRef = useRef(false)
  const prewarmChart =
    ceremony.isRunning || ceremony.hasCommitted || ceremony.phase === 'payoff'
  if (showChart || prewarmChart) {
    chartMountedRef.current = true
  } else if (showHeatmap) {
    // Idle wager: drop the prewarmed chart on this render so it cannot snap
    // to the wager's generated series (that 74% then "clicked" to real odds).
    chartMountedRef.current = false
  }
  useEffect(() => {
    if (!showChart && !prewarmChart) chartMountedRef.current = false
  }, [selectedMarketId, showChart, prewarmChart])
  const mountChart = showChart || chartMountedRef.current
  const mountHeatmap = Boolean(heatmapWager)

  const showWagerRules = (isWagerMarket && Boolean(liveWager)) || ceremony.holdWagerSides
  const rulesWager = showWagerRules ? displayWager ?? keepaliveWager : undefined

  // Shared title above both layers — reel starts the instant payoff (chart
  // reveal) opens, not when the chart panel finishes rolling in.
  const sharedEyebrow = ceremony.isRunning
  const sharedEyebrowMode: 'wm' | 'reel' | 'mo' =
    ceremony.phase === 'payoff' && !ceremony.reducedMotion
      ? 'reel'
      : ceremony.phase === 'payoff' || showChart
        ? 'mo'
        : 'wm'

  return (
    <MarketSwipeScope
      marketId={selectedMarketId}
      hopKey={marketHopKey}
      dir={marketNavDir}
      style={panelNavStyle}
    >
      <div
        className={`ceremony-left-slot${mountHeatmap && mountChart ? ' is-dual' : ''}${ceremony.isRunning ? ' is-ceremony-running' : ''}${sharedEyebrow ? ' is-shared-eyebrow' : ''}`}
      >
        {sharedEyebrow ? <CeremonySharedEyebrow mode={sharedEyebrowMode} /> : null}
        {mountHeatmap && heatmapWager ? (
          <div
            className={`ceremony-slot-layer${showHeatmap ? ' is-active' : ' is-dormant'}`}
            aria-hidden={!showHeatmap}
          >
            <WagerHeatmapPanel
              wager={heatmapWager}
              selectedOdds={wagerSelectedOdds}
              fillTarget={wagerFillTarget ?? undefined}
              fills={wagerFills}
              suppressMountMotion
              ceremonyActive={ceremony.isRunning && ceremony.subject?.wagerId === heatmapWager.id}
              ceremonyRotating={rotating}
              onSelectOdds={(odds: number, fillTarget?: OpenBet) => {
                if (ceremony.isLocked || !showHeatmap) return
                setWagerSelectedOdds(odds)
                setWagerFillTarget(fillTarget)
              }}
              onFillSide={(
                side: 'YES' | 'NO',
                amount: number,
                yesOdds: number,
                matchFillId?: string
              ) => {
                if (ceremony.isLocked || !showHeatmap) return
                const mode = side === 'YES' ? 'long' : 'short'
                requireAuth({ kind: 'trade', mode, marketId: heatmapWager.id }, () => {
                  const sidePrice = side === 'YES' ? yesOdds : 100 - yesOdds
                  const result = executeTrade({
                    marketId: heatmapWager.id,
                    marketName: heatmapWager.name,
                    side: mode,
                    action: 'buy',
                    usdAmount: amount,
                    price: sidePrice / 100,
                    source: 'wager'
                  })
                  if (result.ok) {
                    applyWagerLiquidityBuy(heatmapWager.id, yesOdds, amount, side, {
                      matchFillId,
                      fillId: result.tradeId
                    })
                    triggerCollectionFly(
                      heatmapWager.previews.map((preview) => preview.thumbnailUrl).filter(Boolean)
                    )
                  }
                })
              }}
            />
          </div>
        ) : null}

        {mountChart ? (
          <div
            className={`ceremony-slot-layer${showChart ? ' is-active' : ' is-dormant'}`}
            aria-hidden={!showChart}
          >
            <ChartPanel
              dataByWindow={liveChartDataByWindow}
              timeLeftLabel={effectiveMarket.timeLeftLabel}
              resolutionTimestamp={effectiveMarket.resolutionTimestamp}
              volume24h={effectiveMarket.volume24h}
              suppressMountMotion
              panelActive={showChart}
              ceremonyReveal={
                ceremony.phase === 'payoff' && !ceremony.reducedMotion
              }
              selectedHolder={selectedChartHolder}
              virality={viralityTrack}
            />
          </div>
        ) : null}
      </div>

      <div className="ceremony-rules-wrap">
        <RulesPanel
          variant={showWagerRules ? 'wager' : 'market'}
          rules={marketData.rules}
          lpPositions={marketData.lpPositions}
          openBets={rulesWager?.openBets}
          wagerFills={wagerFills}
          poolTotal={rulesWager?.pool}
          marketId={showWagerRules ? undefined : effectiveMarket.id}
          marketName={effectiveMarket.name}
          bandLow={lpBandLow}
          bandHigh={lpBandHigh}
          youHandle={youHandle}
          suppressMountMotion
        />
      </div>
    </MarketSwipeScope>
  )
}

export default CeremonyChartsRules
