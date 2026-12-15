import { useCallback, useEffect, useMemo, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import ChartPanel from '../ChartPanel'
import RulesPanel from '../RulesPanel'
import WagerHeatmapPanel from '../WagerHeatmapPanel'
import WagerLiquidityPanel from '../WagerLiquidityPanel'
import OrderbookPanel from '../OrderbookPanel'
import BottomBar from '../BottomBar'
import HeatmapConvergeStage from './HeatmapConvergeStage'
import PreviewVideoStage from './PreviewVideoStage'
import {
  DEMO_POOL_NEAR,
  DEMO_PROMOTION_THRESHOLD,
  DEMO_WAGER_OPEN_BETS,
  buildDemoMarket,
  buildDemoWager,
  buildNewbornMarketSeries,
  winningOddsFromBets
} from '../../utils/wagerMarketTransition'
import '../Layout.css'
import '../Panel.css'
import './WagerMarketTransitionPreview.css'

export type TransitionPhase =
  | 'idle'
  | 'pooling'
  | 'converging'
  | 'holding'
  | 'market'
type DeviceMode = 'desktop' | 'phone'

type WagerMarketTransitionPreviewProps = {
  onBack: () => void
}

const EASE = [0.22, 1, 0.36, 1] as const

const PHASE_LABEL: Record<TransitionPhase, string> = {
  idle: 'Wager on main page',
  pooling: 'Pool hits threshold',
  converging: 'Bars unite at open odds',
  holding: 'Open price locks',
  market: 'Market live on main page'
}

const TIMING = {
  poolingMs: 480,
  convergingMs: 780,
  holdingMs: 320
}

const WagerMarketTransitionPreview = ({ onBack }: WagerMarketTransitionPreviewProps) => {
  const [device, setDevice] = useState<DeviceMode>('desktop')
  const [playKey, setPlayKey] = useState(0)
  const [phase, setPhase] = useState<TransitionPhase>('idle')
  const [pool, setPool] = useState(DEMO_POOL_NEAR)
  const [selectedOdds, setSelectedOdds] = useState(() => winningOddsFromBets(DEMO_WAGER_OPEN_BETS))

  const openOdds = useMemo(() => winningOddsFromBets(DEMO_WAGER_OPEN_BETS), [])
  const wager = useMemo(() => buildDemoWager(pool), [pool])
  const market = useMemo(() => buildDemoMarket(openOdds), [openOdds])
  const chartSeries = useMemo(() => buildNewbornMarketSeries({ openOdds }), [openOdds])
  const isMarket = phase === 'market'
  const showConverge = phase === 'converging' || phase === 'holding'
  const livePrice = isMarket ? openOdds : selectedOdds
  const mode = isMarket ? 'market' : 'wager'

  const play = useCallback(() => {
    setPlayKey((k) => k + 1)
  }, [])

  useEffect(() => {
    setPhase('idle')
    setPool(DEMO_POOL_NEAR)
    setSelectedOdds(openOdds)
    if (playKey <= 0) return

    const timers: number[] = []
    const go = (next: TransitionPhase, delay: number, fn?: () => void) => {
      timers.push(
        window.setTimeout(() => {
          fn?.()
          setPhase(next)
        }, delay)
      )
    }

    go('pooling', 40, () => setPool(DEMO_PROMOTION_THRESHOLD))
    go('converging', TIMING.poolingMs)
    go('holding', TIMING.poolingMs + TIMING.convergingMs)
    go('market', TIMING.poolingMs + TIMING.convergingMs + TIMING.holdingMs)

    return () => timers.forEach((t) => window.clearTimeout(t))
  }, [playKey, openOdds])

  const poolFillPct = Math.min(100, (pool / DEMO_PROMOTION_THRESHOLD) * 100)
  const poolLabel =
    phase === 'idle'
      ? `$${Math.round(pool).toLocaleString()} / $${DEMO_PROMOTION_THRESHOLD.toLocaleString()}`
      : 'Threshold hit — promoting'

  const leftColumn = (
    <div className="w2m-home-left-stack">
      <AnimatePresence mode="wait" initial={false}>
        {isMarket ? (
          <motion.div
            key="chart"
            className="w2m-home-left-primary"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.28, ease: EASE }}
          >
            <ChartPanel
              data={chartSeries}
              dataByWindow={{ '1D': chartSeries, MAX: chartSeries }}
              timeLeftLabel={market.timeLeftLabel}
              resolutionTimestamp={market.resolutionTimestamp}
              volume24h={market.volume24h}
            />
          </motion.div>
        ) : showConverge ? (
          <motion.div
            key="converge"
            className="w2m-home-left-primary"
            initial={{ opacity: 0.85 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
          >
            <HeatmapConvergeStage
              openBets={DEMO_WAGER_OPEN_BETS}
              converging
              poolLabel={poolLabel}
              poolFillPct={poolFillPct}
            />
          </motion.div>
        ) : (
          <motion.div
            key="heatmap"
            className="w2m-home-left-primary"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
          >
            <WagerHeatmapPanel
              wager={wager}
              selectedOdds={selectedOdds}
              fills={[]}
              onSelectOdds={(odds) => setSelectedOdds(odds)}
            />
          </motion.div>
        )}
      </AnimatePresence>

      <RulesPanel
        variant={isMarket ? 'market' : 'wager'}
        openBets={isMarket ? undefined : wager.openBets}
        wagerFills={[]}
        poolTotal={wager.pool}
      />
    </div>
  )

  const rightColumn = (
    <AnimatePresence mode="wait" initial={false}>
      {isMarket ? (
        <motion.div
          key="orderbook"
          className="w2m-home-right"
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -8 }}
          transition={{ duration: 0.3, ease: EASE }}
        >
          <OrderbookPanel
            activeMode="orderbook"
            currentPrice={openOdds}
            marketTitle={market.name}
            liquidityUsd={market.volume}
            walletBalance={2500}
            compact={device === 'phone'}
          />
        </motion.div>
      ) : (
        <motion.div
          key="liquidity"
          className="w2m-home-right"
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -8 }}
          transition={{ duration: 0.3, ease: EASE }}
        >
          <WagerLiquidityPanel
            wager={wager}
            selectedOdds={selectedOdds}
            fills={[]}
            walletBalance={2500}
            activeMode="long"
            compact={device === 'phone'}
            onBack={() => undefined}
            onExecuteTrade={() => undefined}
          />
        </motion.div>
      )}
    </AnimatePresence>
  )

  const video = (
    <div className="video-stage">
      <div className="panel video-panel">
        <PreviewVideoStage
          mode={mode}
          livePrice={livePrice}
          timeLeftLabel={wager.timeLeftLabel}
          title={wager.question}
          creatorHandle={wager.creatorHandle}
          thumbnailUrl="/Stems/BetskiPEFFPEE.png"
          compact={device === 'phone'}
        />
      </div>
    </div>
  )

  return (
    <div className="w2m-preview">
      <header className="w2m-preview-top">
        <button type="button" className="w2m-preview-back" onClick={onBack}>
          ← Back
        </button>
        <div className="w2m-preview-heading">
          <h1>Wager → Market</h1>
          <p>Full main-page conditions — what the user sees when a wager promotes.</p>
        </div>
        <div className="w2m-preview-device" role="tablist" aria-label="Preview device">
          <button
            type="button"
            role="tab"
            aria-selected={device === 'desktop'}
            className={device === 'desktop' ? 'is-active' : undefined}
            onClick={() => setDevice('desktop')}
          >
            Desktop
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={device === 'phone'}
            className={device === 'phone' ? 'is-active' : undefined}
            onClick={() => setDevice('phone')}
          >
            Phone
          </button>
        </div>
      </header>

      <div className="w2m-preview-toolbar">
        <div className="w2m-preview-phase-block">
          <span className="w2m-preview-phase-label">Phase</span>
          <strong>{PHASE_LABEL[phase]}</strong>
          <div className="w2m-preview-phase-dots" aria-hidden>
            {(Object.keys(PHASE_LABEL) as TransitionPhase[]).map((p) => (
              <span key={p} className={phase === p ? 'is-active' : undefined} />
            ))}
          </div>
        </div>
        <button type="button" className="w2m-preview-play" onClick={play}>
          {playKey === 0 ? 'Play transition' : 'Replay'}
        </button>
        <p className="w2m-preview-hint">
          Phone: open <code>?preview=wager-market</code> on your LAN URL
        </p>
      </div>

      <div className={`w2m-home-shell is-${device}`}>
        {device === 'desktop' ? (
          <div className="layout w2m-home-layout">
            <div className="layout-left">{leftColumn}</div>
            <div className="layout-center">{video}</div>
            <div className="layout-right">{rightColumn}</div>
            <BottomBar currentTab="tab1" />
          </div>
        ) : (
          <div className="w2m-phone-frame">
            <div className="w2m-phone-notch" aria-hidden />
            <div className="w2m-phone-screen layout--mobile layout--mobile-main">
              <div className="w2m-phone-video">{video}</div>
              <div className="w2m-phone-sheet">
                {showConverge || phase === 'pooling' ? (
                  <HeatmapConvergeStage
                    openBets={DEMO_WAGER_OPEN_BETS}
                    converging={showConverge}
                    poolLabel={poolLabel}
                    poolFillPct={poolFillPct}
                  />
                ) : isMarket ? (
                  <ChartPanel
                    data={chartSeries}
                    dataByWindow={{ '1D': chartSeries }}
                    timeLeftLabel={market.timeLeftLabel}
                    volume24h={market.volume24h}
                  />
                ) : (
                  <WagerHeatmapPanel
                    wager={wager}
                    selectedOdds={selectedOdds}
                    fills={[]}
                    onSelectOdds={(odds) => setSelectedOdds(odds)}
                  />
                )}
              </div>
              <BottomBar currentTab="tab1" />
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

export default WagerMarketTransitionPreview
