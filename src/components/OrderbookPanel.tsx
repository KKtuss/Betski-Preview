import { memo, useEffect, useState } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import ShareForm from './shared/ShareForm'
import TradingForm from './orderbook/TradingForm'
import HoldersTab from './HoldersTab'
import RecentTradesTab from './RecentTradesTab'
import type { OrderbookPanelProps } from '../types/orderbook'
import { useLiveTrades } from '../hooks/useLiveTape'
import './Panel.css'
import './HoldersTab.css'

const OrderbookPanel = ({
  activeMode = 'orderbook',
  onBack = () => {},
  recentTrades: externalTrades,
  holdersYes = [],
  holdersNo = [],
  selectedHolderId = null,
  onSelectHolder,
  focusSide = null,
  pinnedHolder = null,
  onViewProfile,
  chartSeries,
  walletBalance = 0,
  holdingShares = 0,
  currentPrice = 68.5,
  marketTitle,
  liquidityUsd,
  priceChange24h,
  avgEntry,
  onTradeExecuted,
  shareTargets,
  onShareToChat,
  compact = false,
  suppressMountMotion = false,
  onToggleSide
}: OrderbookPanelProps) => {
  const [panelTab, setPanelTab] = useState<'trades' | 'holders'>('holders')
  const [showYes, setShowYes] = useState(true)
  const [showNo, setShowNo] = useState(false)
  const liveTrades = useLiveTrades()
  const recentTrades = externalTrades ?? liveTrades
  const visibleTrades = compact ? recentTrades.slice(0, 8) : recentTrades

  useEffect(() => {
    if (!focusSide) return
    setPanelTab('holders')
    if (focusSide === 'NO') {
      setShowNo(true)
      setShowYes(false)
    } else {
      setShowYes(true)
      setShowNo(false)
    }
  }, [focusSide])

  const toggleYes = () => {
    setShowYes((prev) => {
      if (prev && !showNo) return prev
      return !prev
    })
  }
  const toggleNo = () => {
    setShowNo((prev) => {
      if (prev && !showYes) return prev
      return !prev
    })
  }

  return (
    <AnimatePresence mode="wait">
      {activeMode === 'long' || activeMode === 'short' ? (
        <motion.div
          key={activeMode}
          className="panel orderbook-panel"
          initial={{ opacity: 0, scale: 0.98, y: 12 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.98, y: 12 }}
          transition={{ duration: 0.25 }}
        >
          <TradingForm
            mode={activeMode}
            onBack={onBack}
            walletBalance={walletBalance}
            holdingShares={holdingShares}
            currentPrice={currentPrice}
            marketTitle={marketTitle}
            liquidityUsd={liquidityUsd}
            priceChange24h={priceChange24h}
            avgEntry={avgEntry}
            onTradeExecuted={onTradeExecuted}
            compact={compact}
            onToggleSide={onToggleSide}
          />
        </motion.div>
      ) : activeMode === 'share' ? (
        <motion.div
          key="share"
          className="panel orderbook-panel"
          initial={{ opacity: 0, scale: 0.98, y: 12 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.98, y: 12 }}
          transition={{ duration: 0.25 }}
        >
          <ShareForm onBack={onBack} shareTargets={shareTargets} onShareToChat={onShareToChat} />
        </motion.div>
      ) : (
        <motion.div
          key="orderbook"
          className={`panel orderbook-panel${compact ? ' orderbook-panel--compact' : ''}`}
          initial={suppressMountMotion ? false : { opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: suppressMountMotion ? 0 : 0.2 }}
          whileHover={{ scale: 1 }}
        >
          <div
            className="panel-header orderbook-header"
          >
            <div className="panel-tabs">
              <button
                type="button"
                className={`panel-tab${panelTab === 'holders' ? ' active' : ''}`}
                onClick={() => setPanelTab('holders')}
              >
                HOLDERS
              </button>
              <button
                type="button"
                className={`panel-tab${panelTab === 'trades' ? ' active' : ''}`}
                onClick={() => setPanelTab('trades')}
              >
                RECENT TRADES
              </button>
            </div>

            <div
              className="holders-side-slider holders-side-slider--header"
              role="group"
              aria-label="Outcome sides"
            >
                <motion.div
                  className="holders-side-thumb"
                  initial={false}
                  animate={
                    showYes && showNo
                      ? { left: 2, width: 'calc(100% - 4px)' }
                      : showYes
                        ? { left: 2, width: 'calc(50% - 2px)' }
                        : { left: '50%', width: 'calc(50% - 2px)' }
                  }
                  transition={{ type: 'spring', stiffness: 380, damping: 32 }}
                />
                <button
                  type="button"
                  aria-pressed={showYes}
                  className={`holders-side-option${showYes ? ' is-active' : ''}`}
                  onClick={toggleYes}
                >
                  YES
                </button>
                <button
                  type="button"
                  aria-pressed={showNo}
                  className={`holders-side-option${showNo ? ' is-active' : ''}`}
                  onClick={toggleNo}
                >
                  NO
                </button>
              </div>
          </div>
          <div className="panel-content orderbook-content" style={{ padding: 0, width: '100%' }}>
            {panelTab === 'holders' ? (
              <HoldersTab
                yesHolders={holdersYes}
                noHolders={holdersNo}
                showYes={showYes}
                showNo={showNo}
                onViewProfile={onViewProfile}
                compact={compact}
                currentPrice={currentPrice}
                selectedHolderId={selectedHolderId}
                onSelectHolder={onSelectHolder}
                pinnedHolder={pinnedHolder}
                chartSeries={chartSeries}
              />
            ) : (
              <RecentTradesTab
                trades={visibleTrades}
                showYes={showYes}
                showNo={showNo}
                onViewProfile={onViewProfile}
                compact={compact}
              />
            )}
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  )
}

export default memo(OrderbookPanel)
